/**
 * Session-level memory mode: the durable `{ enabled }` plugin record folded
 * from a session log, and the pure helpers every gated surface shares.
 *
 * The source of truth is one ignorable plugin record in the session log:
 *
 *   plugin:dsh-hypatia-auto-memory/memory-mode   { enabled: boolean }
 *
 * The last valid record wins; no record means the default (on). Records are
 * absolute booleans, not deltas, so a later change to the deployment default
 * never reinterprets an explicit off. Invalid payloads are ignored rather than
 * guessed at. Because the record lives in the log, resume and fork inherit it
 * with the rest of the history.
 *
 * `loggableRanges` is the other half of the same fold: off intervals must never
 * be filled in later by a backfill, so the collector queues only the on
 * intersections of a candidate range. Both functions are pure and tested
 * without a host.
 *
 * @module dsh-hypatia-auto-memory/memory-mode
 */

/** The plugin record type this plugin owns for the session memory switch. */
export const MEMORY_MODE_RECORD = 'plugin:dsh-hypatia-auto-memory/memory-mode'

/** Default when a session has no valid record: memory is on. */
export const MEMORY_MODE_DEFAULT = true

/**
 * Whether one payload is a shape this plugin accepts: an object whose `enabled`
 * is a boolean. Other fields, if a future/foreign writer adds them, are ignored.
 * @param {unknown} value
 * @returns {boolean}
 */
export function isValidModeData(value) {
  return typeof value === 'object' && value !== null && typeof value.enabled === 'boolean'
}

/**
 * Fold the last valid memory-mode record out of an event sequence.
 * @param {readonly any[]} events
 * @returns {any | undefined} the event carrying the last valid record, if any
 */
export function lastModeRecord(events) {
  let found
  for (const event of events ?? []) {
    if (event?.type === MEMORY_MODE_RECORD && isValidModeData(event.data)) found = event
  }
  return found
}

/**
 * The mode encoded by an event sequence, or `fallback` when no valid record is
 * present. Invalid records are skipped, not treated as off or as reset.
 * @param {readonly any[]} events
 * @param {boolean} [fallback]
 * @returns {boolean}
 */
export function modeFromEvents(events, fallback = MEMORY_MODE_DEFAULT) {
  const record = lastModeRecord(events)
  return record === undefined ? fallback : record.data.enabled
}

/**
 * Split a seq range into the sub-ranges whose effective memory mode is on.
 *
 * `events` must cover the mode records before `fromSeq` as well as the records
 * inside `[fromSeq, toSeq)` — pass the whole log (or a prefix covering it). A
 * record at seq S changes the mode starting at S: an off record closes the
 * current range at S, an on record opens a range at S. Ranges are returned in
 * ascending order as `[fromSeq, toSeq)` pairs with `fromSeq < toSeq`; an empty
 * or all-off range returns `[]`.
 *
 * @param {readonly any[]} events - the log prefix, ascending seq order not assumed
 * @param {number} fromSeq - inclusive lower bound
 * @param {number} toSeq - exclusive upper bound
 * @returns {Array<[number, number]>}
 */
export function loggableRanges(events, fromSeq, toSeq) {
  /** @type {Array<[number, number]>} */
  const ranges = []
  if (!(Number.isFinite(fromSeq) && Number.isFinite(toSeq)) || toSeq <= fromSeq) return ranges
  const sorted = [...(events ?? [])].sort((a, b) => (a?.seq ?? 0) - (b?.seq ?? 0))
  let enabled = MEMORY_MODE_DEFAULT
  let start = fromSeq
  for (const event of sorted) {
    const seq = event?.seq
    if (typeof seq !== 'number' || !Number.isFinite(seq)) continue
    if (seq < fromSeq) {
      if (event.type === MEMORY_MODE_RECORD && isValidModeData(event.data)) enabled = event.data.enabled
      continue
    }
    if (seq >= toSeq) break
    if (event.type !== MEMORY_MODE_RECORD || !isValidModeData(event.data)) continue
    const next = event.data.enabled
    if (next === enabled) continue
    if (enabled && seq > start) ranges.push([start, seq])
    enabled = next
    start = seq
  }
  if (enabled && toSeq > start) ranges.push([start, toSeq])
  return ranges
}

/**
 * Keep only the events whose seq lies inside one of the given `[from, to)`
 * ranges (as {@link loggableRanges} returns them). Events without a numeric
 * seq are dropped.
 * @param {readonly any[]} events
 * @param {ReadonlyArray<readonly [number, number]>} ranges
 * @returns {any[]}
 */
export function eventsInRanges(events, ranges) {
  const out = []
  if (!Array.isArray(events) || ranges.length === 0) return out
  for (const event of events) {
    const seq = event?.seq
    if (typeof seq !== 'number') continue
    for (const [from, to] of ranges) {
      if (seq >= from && seq < to) {
        out.push(event)
        break
      }
    }
  }
  return out
}

/**
 * Host-side cache and reader for session memory mode.
 *
 * `modeOf(session)` lazily scans the session's log on first use (so it also
 * works after a plugin reload or for a session that started before the plugin
 * attached), then follows the `session/event` feed through `observe`. Explicit
 * records belong to the session that carries them. A fresh subagent session
 * has no inherited prefix, so when it carries no record of its own it follows
 * its parent (`header.parentSession`, `header.origin === 'subagent'`) — the
 * caller supplies `resolveSession` for that lookup. In-process forks and side
 * conversations carry the parent's records in their inherited prefix and need
 * no lookup.
 *
 * @param {{
 *   resolveSession?: (sessionId: string) => any,
 *   defaultMode?: boolean,
 * }} [options]
 */
export function createMemoryMode({ resolveSession = () => undefined, defaultMode = MEMORY_MODE_DEFAULT } = {}) {
  /** @type {WeakMap<object, { explicit: boolean, mode: boolean }>} */
  const cache = new WeakMap()

  function own(session) {
    let entry = cache.get(session)
    if (entry !== undefined) return entry
    let events = []
    try {
      events = typeof session?.snapshotEvents === 'function' ? session.snapshotEvents() : []
    } catch {
      events = []
    }
    const record = lastModeRecord(events)
    entry = record === undefined
      ? { explicit: false, mode: defaultMode }
      : { explicit: true, mode: record.data.enabled }
    cache.set(session, entry)
    return entry
  }

  /**
   * Effective mode of one session: its own last explicit record wins; an
   * uncarried fresh subagent inherits from its parent; otherwise the default.
   * @param {any} session
   * @param {number} [depth]
   * @returns {boolean}
   */
  function modeOf(session, depth = 0) {
    if (session === undefined || session === null || depth > 16) return defaultMode
    const entry = own(session)
    if (entry.explicit) return entry.mode
    const header = session.header ?? {}
    if (header.origin === 'subagent' && header.parentSession !== undefined) {
      const parent = resolveSession(header.parentSession)
      if (parent !== undefined && parent !== session) return modeOf(parent, depth + 1)
    }
    return defaultMode
  }

  /** Whether the session carries its own explicit (valid) record. */
  function explicitModeOf(session) {
    const entry = own(session)
    return entry.explicit ? entry.mode : undefined
  }

  /** Follow one committed session event; only our own valid records matter. */
  function observe(session, event) {
    if (session === undefined || event === undefined) return
    if (event.type === MEMORY_MODE_RECORD && isValidModeData(event.data)) {
      cache.set(session, { explicit: true, mode: event.data.enabled })
    }
  }

  /** Drop a disposed session's cache entry (the WeakMap would collect it anyway). */
  function forget(session) {
    if (session !== undefined && session !== null) cache.delete(session)
  }

  return { modeOf, explicitModeOf, observe, forget }
}

/**
 * Whether a session was created fresh as a spawned subagent (not from an
 * inherited fork prefix). Such a child carries no parent records in its log,
 * so the host writes one inherited record at creation time; seeded forks
 * already carry the parent's records and must not get a second record.
 *
 * @param {any} session
 * @returns {boolean}
 */
export function isFreshSubagentSession(session) {
  const header = session?.header ?? {}
  if (header.origin !== 'subagent' || header.parentSession === undefined) return false
  if (header.isSeeded === true || (session?.inheritedEventCount ?? 0) > 0) return false
  return true
}

/**
 * The mode a freshly spawned subagent should persist into its own log: the
 * parent's effective mode at creation time. Returns undefined when this is not
 * a fresh subagent or the parent is not available to read.
 *
 * @param {any} session - the new child session
 * @param {any} parent - the resolved parent session, if any
 * @param {(session: any) => boolean} modeOf
 * @returns {boolean | undefined}
 */
export function freshChildInheritedMode(session, parent, modeOf) {
  if (!isFreshSubagentSession(session)) return undefined
  if (parent === undefined || parent === null) return undefined
  return modeOf(parent)
}
