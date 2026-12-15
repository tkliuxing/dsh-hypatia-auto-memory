/**
 * Typed wrapper over the `hypatia` CLI via the DSH subprocess service.
 *
 * Every invocation uses an argv array with NO shell interpretation, so the
 * plugin never needs sandbox escalation and never parses shell syntax — the
 * auto-approve layer that dsh-hypatia needs for bash-string calls simply does
 * not exist here.
 *
 * @module dsh-hypatia-auto-memory/hypatia-cli
 */

import { homedir } from 'node:os'

import { DEFAULT_SHELF, parseShelfList } from './shelf.js'

/** Per-call ceiling for one hypatia CLI invocation. */
const DEFAULT_TIMEOUT_MS = 30_000
const GRACE_MS = 3000
const STDOUT_MAX_BYTES = 512 * 1024
const STDERR_MAX_BYTES = 64 * 1024

/**
 * Byte ceiling for one `--data=` argument.
 *
 * Content travels as a single argv element. Linux rejects any one argument over
 * 128 KiB (`MAX_ARG_STRLEN`) with E2BIG, and macOS caps the whole argv near
 * 1 MiB — so an unbounded payload (a pasted log, a huge tool result folded into
 * a message) failed the spawn outright, retried, and ended as a failed task.
 * 96 KiB leaves headroom for the rest of the command line.
 */
export const MAX_DATA_BYTES = 96 * 1024

/**
 * Oldest hypatia whose CLI/MCP surface this plugin relies on.
 *
 * All of the features the plugin uses landed together in hypatia 4.1.0:
 * `hypatia mcp` (#20), `knowledge-update` (#20), `knowledge-delete` (#20),
 * idempotent `statement-create` (#20), `--no-embed` (#26) and
 * `similar --exclude-tags` (#35). There is no older-binary degradation path;
 * a binary below this floor is refused with an explicit error.
 */
export const MIN_HYPATIA_VERSION = '4.1.0'

/**
 * Parse `hypatia <major>.<minor>.<patch>` from `hypatia --version` output.
 * @param {string} text
 * @returns {{major: number, minor: number, patch: number} | undefined}
 */
export function parseHypatiaVersion(text) {
  const match = /(?:^|\s)hypatia\s+(\d+)\.(\d+)\.(\d+)(?:[-+][0-9A-Za-z.-]+)?/i.exec(String(text ?? '').trim())
    ?? /(\d+)\.(\d+)\.(\d+)/.exec(String(text ?? ''))
  if (match === null) return undefined
  return { major: Number(match[1]), minor: Number(match[2]), patch: Number(match[3]) }
}

/**
 * Whether `found` meets or exceeds `minimum` (semantic version tuple).
 * @param {{major: number, minor: number, patch: number}} found
 * @param {{major: number, minor: number, patch: number}} minimum
 * @returns {boolean}
 */
export function versionAtLeast(found, minimum) {
  if (found.major !== minimum.major) return found.major > minimum.major
  if (found.minor !== minimum.minor) return found.minor > minimum.minor
  return found.patch >= minimum.patch
}

/**
 * Trim `data` to fit one argv element, cutting on a UTF-8 boundary and saying
 * so. Returns the input unchanged when it already fits.
 * @param {string} data
 * @returns {string}
 */
export function fitDataArgument(data) {
  const bytes = Buffer.byteLength(data, 'utf8')
  if (bytes <= MAX_DATA_BYTES) return data
  const marker = `\n\n[...truncated ${bytes - MAX_DATA_BYTES} bytes to fit the command line]`
  const budget = MAX_DATA_BYTES - Buffer.byteLength(marker, 'utf8')
  // Decoding a prefix that ends mid-character yields U+FFFD; drop it rather
  // than store a mangled final character.
  const head = Buffer.from(data, 'utf8').subarray(0, budget).toString('utf8').replace(/\uFFFD+$/, '')
  return head + marker
}

export class HypatiaCliError extends Error {
  /**
   * @param {string} message
   * @param {{code?: string, stderr?: string, exitCode?: number|null}} [facts]
   */
  constructor(message, facts = {}) {
    super(message)
    this.name = 'HypatiaCliError'
    this.code = facts.code ?? 'HYPATIA_CLI'
    this.stderr = facts.stderr
    this.exitCode = facts.exitCode ?? null
  }
}

/**
 * Create the CLI runner bound to one subprocess service and config source.
 *
 * @param {import('@deepseek-ai/cordis').Context} ctx - context injecting `subprocess`.
 * @param {{binaries: string[], shelf?: string, timeoutMs?: number}} config -
 *   `shelf` is where every call goes unless the call names another.
 */
export function createHypatiaCli(ctx, config) {
  const timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const shelfOf = () => config.shelf ?? DEFAULT_SHELF

  /**
   * Run one argv, collect bounded output, enforce the deadline.
   * @param {string[]} argv
   * @returns {Promise<{exitCode: number|null, stdout: string, stderr: string}>}
   */
  async function run(argv) {
    const binary = config.binaries[0]
    if (binary === undefined || binary === '') {
      throw new HypatiaCliError('no hypatia binary configured', { code: 'NO_BINARY' })
    }
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    let handle
    try {
      handle = ctx.subprocess.spawn({
        argv: [binary, ...argv],
        cwd: homedir(),
        stdio: {
          stdin: 'ignore',
          stdout: { maxBytes: STDOUT_MAX_BYTES },
          stderr: { maxBytes: STDERR_MAX_BYTES },
        },
        graceMs: GRACE_MS,
        signal: controller.signal,
      })
    } catch (error) {
      clearTimeout(timer)
      throw new HypatiaCliError(`failed to spawn hypatia: ${String(error)}`, { code: 'SPAWN_FAILED' })
    }
    let outcome
    try {
      outcome = await handle.done
    } catch (error) {
      clearTimeout(timer)
      throw new HypatiaCliError(`hypatia process failed: ${String(error)}`, { code: 'PROCESS_FAILED' })
    } finally {
      clearTimeout(timer)
    }
    const stdout = handle.collected.stdout?.readFrom(0).text ?? ''
    const stderr = handle.collected.stderr?.readFrom(0).text ?? ''
    if (controller.signal.aborted) {
      throw new HypatiaCliError(`hypatia timed out after ${timeoutMs}ms: ${argv.join(' ')}`, {
        code: 'TIMEOUT',
        stderr,
        exitCode: outcome.exitCode,
      })
    }
    return { exitCode: outcome.exitCode, stdout, stderr }
  }

  /**
   * Run and require exit 0; throw with stderr context otherwise.
   *
   * A primary-key collision gets its own `DUPLICATE` code so the write helpers
   * can treat it as an idempotent no-op. `knowledge-create` has no upsert and
   * no `--if-not-exists` — a plain `INSERT` with no `ON CONFLICT`
   * (`src/storage/sqlite_store.rs`) — so recognising the error text is the only
   * way a replay can finish a half-written multi-step graph write.
   * `statement-create` became idempotent in hypatia #20 (a repeat exits 0 with
   * `Statement already exists`), but older binaries still reject a duplicate
   * triple the same way, so this classification serves both. Matching on a
   * message is unlovely; it is confined to this one function so that a
   * knowledge upsert upstream is a single deletion here. Both backends are
   * covered: SQLite reports `UNIQUE constraint failed:`, PostgreSQL
   * `duplicate key`.
   *
   * @param {string[]} argv
   */
  async function runOk(argv) {
    const result = await run(argv)
    if (result.exitCode !== 0) {
      const stderr = result.stderr.trim().slice(0, 500)
      const duplicate = /UNIQUE constraint failed:|duplicate key/i.test(stderr)
      throw new HypatiaCliError(`hypatia exited ${result.exitCode}: ${argv.join(' ')}`, {
        code: duplicate ? 'DUPLICATE' : 'NONZERO_EXIT',
        stderr,
        exitCode: result.exitCode,
      })
    }
    return result
  }

  /**
   * Run a create that is expected to be replayed: a collision means the row is
   * already there, which is success for our purposes.
   * @returns {Promise<boolean>} true when this call created the row. Since
   *   hypatia #20 a repeated `statement-create` also exits 0, so for a
   *   statement `true` only means the triple exists now; no caller relies on
   *   the difference.
   */
  async function runCreate(argv) {
    try {
      await runOk(argv)
      return true
    } catch (error) {
      if (error instanceof HypatiaCliError && error.code === 'DUPLICATE') return false
      throw error
    }
  }

  /** The version check's promise, kept for the life of the client; a failed check is asked again. */
  let versionCheck

  /**
   * Refuse a binary below {@link MIN_HYPATIA_VERSION} before any real call, so
   * the first failure names the requirement instead of surfacing as an unknown
   * subcommand or an unexpected argument.
   * @returns {Promise<string>} the version string (for example `4.2.2`).
   */
  function checkVersion() {
    if (versionCheck === undefined) {
      versionCheck = (async () => {
        const result = await run(['--version'])
        const text = `${result.stdout}${result.stderr}`.trim()
        if (result.exitCode !== 0) {
          throw new HypatiaCliError(`hypatia --version exited ${result.exitCode}`, {
            code: 'NONZERO_EXIT',
            stderr: text.slice(0, 500),
            exitCode: result.exitCode,
          })
        }
        const found = parseHypatiaVersion(text)
        if (found === undefined) {
          throw new HypatiaCliError(
            `hypatia ${MIN_HYPATIA_VERSION} or newer is required; could not parse the version from: ${text.slice(0, 200)}`,
            { code: 'VERSION_UNREADABLE' },
          )
        }
        const minimum = parseHypatiaVersion(`hypatia ${MIN_HYPATIA_VERSION}`)
        if (!versionAtLeast(found, minimum)) {
          throw new HypatiaCliError(
            `hypatia ${MIN_HYPATIA_VERSION} or newer is required (found ${found.major}.${found.minor}.${found.patch})`,
            { code: 'VERSION_TOO_OLD' },
          )
        }
        return `${found.major}.${found.minor}.${found.patch}`
      })().catch((error) => {
        versionCheck = undefined
        throw error
      })
    }
    return versionCheck
  }

  /**
   * Whether stdout is hypatia's empty-result sentinel.
   *
   * The sentinel must be the WHOLE output. Testing for the phrase anywhere
   * discarded entire result sets whenever one returned entry merely contained
   * it — and stored tool output did: a logged search that found nothing reads
   * "No results found." in the middle of an otherwise normal row.
   */
  function isEmptyResult(stdout) {
    return stdout.trim() === 'No results found.'
  }

  /** Parse a pretty-JSON stdout payload, tolerating trailing whitespace. */
  function parseJson(stdout, what) {
    try {
      return JSON.parse(stdout)
    } catch {
      throw new HypatiaCliError(`unparseable ${what} output: ${stdout.slice(0, 200)}`, { code: 'BAD_JSON' })
    }
  }

  return {
    run,
    runOk,
    checkVersion,

    /**
     * Read one knowledge entry. Missing entries are a normal result, not an
     * error: the CLI prints `Knowledge '<name>' not found.` with exit 0.
     * @returns {Promise<{found: true, name: string, content: any} | {found: false}>}
     */
    async knowledgeGet(name, shelf = shelfOf()) {
      const { stdout } = await runOk(['knowledge-get', name, '--shelf', shelf])
      const trimmed = stdout.trim()
      if (/^Knowledge '.*' not found\.$/.test(trimmed)) return { found: false }
      const parsed = parseJson(trimmed, 'knowledge-get')
      return { found: true, name: parsed.name, content: parsed.content }
    },

    /**
     * `embed: false` keeps the entry out of the vector index (always supported
     * at the 4.1.0 floor).
     *
     * @param {{data: string, tags?: string[], scopes?: string[], embed?: boolean, shelf?: string}} entry
     * @returns {Promise<boolean>} true when this call created the entry.
     */
    async knowledgeCreate(name, entry) {
      const argv = ['knowledge-create', name, '--shelf', entry.shelf ?? shelfOf()]
      // Use the `--data=<value>` form: consolidated content routinely begins
      // with a markdown bullet (`- …`), and a space-separated `-d <value>`
      // makes clap parse the leading `-` as a new flag (exit 2).
      if (entry.data) argv.push(`--data=${fitDataArgument(entry.data)}`)
      if (entry.tags && entry.tags.length > 0) argv.push('--tags', entry.tags.join(','))
      if (entry.scopes && entry.scopes.length > 0) argv.push('--scopes', entry.scopes.join(','))
      if (entry.embed === false) argv.push('--no-embed')
      return runCreate(argv)
    },

    /**
     * Update fields of an existing knowledge entry in place. Omitted fields
     * keep their stored values and `created_at` is preserved; only pass `data`
     * for a title refresh so tags and scopes stay untouched. The writer's
     * non-blank guard lives before this call.
     *
     * @param {string} name
     * @param {{data?: string, tags?: string[], scopes?: string[], embed?: boolean, shelf?: string}} [entry]
     * @returns {Promise<{name: string, changed: boolean}>}
     */
    async knowledgeUpdate(name, entry = {}) {
      if (entry.data === undefined && entry.tags === undefined && entry.scopes === undefined && entry.embed === undefined) {
        throw new HypatiaCliError('knowledgeUpdate needs at least one field to change', { code: 'INVALID_ARGUMENT' })
      }
      const argv = ['knowledge-update', name, '--shelf', entry.shelf ?? shelfOf()]
      if (entry.data !== undefined) argv.push(`--data=${fitDataArgument(entry.data)}`)
      if (entry.tags !== undefined) argv.push('--tags', entry.tags.join(','))
      if (entry.scopes !== undefined) argv.push('--scopes', entry.scopes.join(','))
      if (entry.embed === false) argv.push('--no-embed')
      else if (entry.embed === true) argv.push('--embed')
      const { stdout } = await runOk(argv)
      const changed = !/^Knowledge unchanged:/m.test(stdout)
      return { name, changed }
    },

    /**
     * Remove one knowledge entry.
     *
     * Deleting a name that is already gone exits 1 with `Error: not found:
     * knowledge '<name>'` — a normal outcome for a caller whose retraction may
     * be replayed, so it is reported as `false` instead of thrown. Statements
     * mentioning the name are deliberately kept by hypatia
     * (`wu-knowledge-delete-retains-statements-7487bf50`), which is why a
     * withdrawal leaves `belongTo` / `summary` edges behind and nothing here
     * tries to remove them.
     *
     * @returns {Promise<boolean>} true when this call removed an entry.
     */
    async knowledgeDelete(name, shelf = shelfOf()) {
      const result = await run(['knowledge-delete', name, '--shelf', shelf])
      if (result.exitCode === 0) return true
      const stderr = result.stderr.trim()
      if (/^Error: not found:/.test(stderr)) return false
      throw new HypatiaCliError(`hypatia exited ${result.exitCode}: knowledge-delete ${name}`, {
        code: 'NONZERO_EXIT',
        stderr: stderr.slice(0, 500),
        exitCode: result.exitCode,
      })
    },

    /**
     * `embed: false` as on `knowledgeCreate`. A statement has no update
     * command, so the choice is made once, here.
     *
     * @param {{data?: string, scopes?: string[], embed?: boolean, shelf?: string}} [entry]
     * @returns {Promise<boolean>} true when this call created the triple.
     */
    async statementCreate(head, relation, tail, entry = {}) {
      const argv = [
        'statement-create', head, relation, tail,
        '--shelf', entry.shelf ?? shelfOf(),
      ]
      // Same `--data=` rationale as knowledgeCreate: statement payloads can
      // start with `-` (markdown bullets) which a space-separated value would
      // expose to clap's flag parsing.
      if (entry.data) argv.push(`--data=${fitDataArgument(entry.data)}`)
      if (entry.scopes && entry.scopes.length > 0) argv.push('--scopes', entry.scopes.join(','))
      if (entry.embed === false) argv.push('--no-embed')
      return runCreate(argv)
    },

    /**
     * Keyword search. Returns the raw row array (shape owned by hypatia —
     * rows carry `key`, not `name`); callers filter defensively. An empty
     * result prints `No results found.` on stdout with exit 0.
     * @returns {Promise<any[]>}
     */
    async search(query, { catalog = 'knowledge', limit = 5, shelf = shelfOf() } = {}) {
      const { stdout } = await runOk(['search', query, '-c', catalog, '--limit', String(limit), '--shelf', shelf])
      if (isEmptyResult(stdout)) return []
      const parsed = parseJson(stdout, 'search')
      return Array.isArray(parsed) ? parsed : []
    },

    /**
     * Vector-similarity search — the recall path's primary ranking tool.
     * NOTE the flag is `-t/--target` (unlike keyword search's `-c`).
     *
     * `excludeTags` leaves entries carrying any of those tags out BEFORE the
     * ranking, so `limit` rows come back whenever that many qualify.
     *
     * @returns {Promise<any[]>}
     */
    async similar(query, { target = 'knowledge', limit = 5, shelf = shelfOf(), excludeTags = [] } = {}) {
      const argv = ['similar', query, '-t', target, '--limit', String(limit), '--shelf', shelf]
      if (excludeTags.length > 0) argv.push('--exclude-tags', excludeTags.join(','))
      const { stdout } = await runOk(argv)
      if (isEmptyResult(stdout)) return []
      const parsed = parseJson(stdout, 'similar')
      return Array.isArray(parsed) ? parsed : []
    },

    /**
     * Raw JSE query (rules/taboos preload, not-summarized checks).
     * @returns {Promise<any[]>} result rows.
     */
    async query(jse, { shelf = shelfOf() } = {}) {
      const { stdout } = await runOk(['query', jse, '--shelf', shelf])
      // An empty query prints the same sentinel as search; without this check it
      // surfaced as an "unparseable query output" error.
      if (isEmptyResult(stdout)) return []
      const parsed = parseJson(stdout, 'query')
      if (Array.isArray(parsed)) return parsed
      if (Array.isArray(parsed?.rows)) return parsed.rows
      return []
    },

    /**
     * Registered shelves, as `hypatia list` reports them.
     * @returns {Promise<{name: string, path: string, connected: boolean}[]>}
     */
    async listShelves() {
      const { stdout } = await runOk(['list'])
      return parseShelfList(stdout)
    },
  }
}
