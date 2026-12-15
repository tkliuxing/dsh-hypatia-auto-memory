import test from 'node:test'
import assert from 'node:assert/strict'

import {
  MAX_DATA_BYTES,
  MIN_HYPATIA_VERSION,
  createHypatiaCli,
  fitDataArgument,
  parseHypatiaVersion,
  versionAtLeast,
} from '../src/hypatia-cli.js'

/**
 * Minimal subprocess-service stub: captures argv, resolves done with a
 * successful outcome and empty collected streams.
 */
function makeSubprocess() {
  const calls = []
  const ctx = {
    subprocess: {
      spawn({ argv }) {
        calls.push(argv)
        return {
          done: Promise.resolve({ exitCode: 0 }),
          collected: {
            stdout: { readFrom: () => ({ text: '' }) },
            stderr: { readFrom: () => ({ text: '' }) },
          },
        }
      },
    },
  }
  return { ctx, calls }
}

test('knowledgeCreate passes content via --data= so markdown bullets survive clap parsing', async () => {
  const { ctx, calls } = makeSubprocess()
  const cli = createHypatiaCli(ctx, { binaries: ['hypatia'] })
  await cli.knowledgeCreate('sum-s1-0-9', {
    data: '- first bullet\n- second bullet',
    tags: ['summary'],
    scopes: ['demo'],
  })
  assert.equal(calls.length, 1)
  const argv = calls[0]
  const dataArg = argv.find((a) => a.startsWith('--data='))
  assert.ok(dataArg, 'content must be passed as a single --data=<value> argument')
  assert.equal(dataArg, '--data=- first bullet\n- second bullet')
  assert.ok(!argv.includes('-d'), 'space-separated -d must not be used')
})

test('statementCreate passes content via --data= for dash-leading payloads', async () => {
  const { ctx, calls } = makeSubprocess()
  const cli = createHypatiaCli(ctx, { binaries: ['hypatia'] })
  await cli.statementCreate('a', 'extends', 'b', { data: '- carried note' })
  const argv = calls[0]
  assert.ok(argv.includes('--data=- carried note'))
  assert.ok(!argv.includes('-d'))
})

test('fitDataArgument keeps one argv element under the byte ceiling', () => {
  // Content travels as a single argv element: Linux rejects any one argument
  // over 128 KiB with E2BIG, which used to fail the spawn and the task.
  const cjk = '中'.repeat(60_000) // 180,000 bytes of UTF-8
  const out = fitDataArgument(cjk)
  assert.ok(Buffer.byteLength(out, 'utf8') <= MAX_DATA_BYTES)
  assert.ok(!out.includes('\uFFFD'), 'cut on a character boundary')
  assert.match(out, /\[\.\.\.truncated \d+ bytes to fit the command line\]$/)
  assert.equal(fitDataArgument('small'), 'small')
})

/** A subprocess stub whose every call prints `stdout` and exits 0. */
function makeSubprocessPrinting(stdout) {
  return {
    subprocess: {
      spawn() {
        return {
          done: Promise.resolve({ exitCode: 0 }),
          collected: {
            stdout: { readFrom: () => ({ text: stdout }) },
            stderr: { readFrom: () => ({ text: '' }) },
          },
        }
      },
    },
  }
}

/**
 * A subprocess stub answering each argv through `answer(argv)`, which returns
 * `{stdout, stderr, exitCode}`; every spawn is recorded. A non-zero exit whose
 * answer names no stderr reads as clap's usage error, which is what most
 * "old binary" cases need.
 */
function makeSubprocessAnswering(answer) {
  const calls = []
  const ctx = {
    subprocess: {
      spawn({ argv }) {
        calls.push(argv.slice(1))
        const outcome = answer(argv.slice(1))
        const exitCode = outcome.exitCode ?? 0
        return {
          done: Promise.resolve({ exitCode }),
          collected: {
            stdout: { readFrom: () => ({ text: outcome.stdout ?? '' }) },
            stderr: {
              readFrom: () => ({ text: outcome.stderr ?? (exitCode === 0 ? '' : 'error: unexpected argument') }),
            },
          },
        }
      },
    },
  }
  return { ctx, calls }
}

test('at the 4.1.0 floor writes always carry --no-embed when requested and similar carries --exclude-tags', async () => {
  const { ctx, calls } = makeSubprocessAnswering(() => ({ stdout: '[]' }))
  const cli = createHypatiaCli(ctx, { binaries: ['hypatia'] })

  await cli.knowledgeCreate('msg-s1-0', { data: 'x', tags: ['message'], embed: false })
  await cli.statementCreate('msg-s1-0', 'belongTo', 'session-s1', { embed: false })
  await cli.knowledgeCreate('wu-x-1', { data: 'x', tags: ['memory'] })
  await cli.similar('q', { limit: 5, excludeTags: ['message', 'summary'] })
  await cli.similar('q', { limit: 5 })

  assert.ok(calls[0].includes('--no-embed'), 'knowledge-create opted out')
  assert.ok(calls[1].includes('--no-embed'), 'statement-create opted out')
  assert.ok(!calls[2].includes('--no-embed'), 'an entry that said nothing is embedded')
  assert.deepEqual(calls[3].slice(-2), ['--exclude-tags', 'message,summary'])
  assert.ok(!calls[4].includes('--exclude-tags'))
  assert.equal(calls.filter((argv) => argv.includes('--help')).length, 0, 'no capability probing')
})

test('parseHypatiaVersion and versionAtLeast implement the version floor', () => {
  assert.deepEqual(parseHypatiaVersion('hypatia 4.2.2\n'), { major: 4, minor: 2, patch: 2 })
  assert.deepEqual(parseHypatiaVersion('hypatia 4.1.0'), { major: 4, minor: 1, patch: 0 })
  assert.equal(parseHypatiaVersion('no version here'), undefined)
  const floor = parseHypatiaVersion(`hypatia ${MIN_HYPATIA_VERSION}`)
  assert.equal(MIN_HYPATIA_VERSION, '4.1.0')
  assert.equal(versionAtLeast(parseHypatiaVersion('hypatia 4.1.0'), floor), true)
  assert.equal(versionAtLeast(parseHypatiaVersion('hypatia 4.2.2'), floor), true)
  assert.equal(versionAtLeast(parseHypatiaVersion('hypatia 4.0.0'), floor), false)
  assert.equal(versionAtLeast(parseHypatiaVersion('hypatia 3.9.9'), floor), false)
})

test('checkVersion accepts 4.1.0 and newer, and caches a successful check', async () => {
  const { ctx, calls } = makeSubprocessAnswering((argv) => (
    argv[0] === '--version' ? { stdout: 'hypatia 4.2.2\n' } : { stdout: '[]' }
  ))
  const cli = createHypatiaCli(ctx, { binaries: ['hypatia'] })
  assert.equal(await cli.checkVersion(), '4.2.2')
  assert.equal(await cli.checkVersion(), '4.2.2')
  assert.equal(calls.filter((argv) => argv[0] === '--version').length, 1, 'checked once')
  assert.equal(calls.filter((argv) => argv.includes('--help')).length, 0)
})

test('checkVersion rejects an older binary with a clear version error', async () => {
  const { ctx } = makeSubprocessAnswering((argv) => (
    argv[0] === '--version' ? { stdout: 'hypatia 4.0.0\n' } : { stdout: '[]' }
  ))
  const cli = createHypatiaCli(ctx, { binaries: ['hypatia'] })
  await assert.rejects(cli.checkVersion(), (error) => {
    assert.equal(error.code, 'VERSION_TOO_OLD')
    assert.match(error.message, /hypatia 4\.1\.0 or newer is required \(found 4\.0\.0\)/)
    return true
  })
  await assert.rejects(cli.checkVersion(), { code: 'VERSION_TOO_OLD' })
})

test('checkVersion refuses unparseable output and a failed --version', async () => {
  const unreadable = createHypatiaCli(
    makeSubprocessAnswering(() => ({ stdout: 'clap weirdness\n' })).ctx,
    { binaries: ['hypatia'] },
  )
  await assert.rejects(unreadable.checkVersion(), (error) => {
    assert.equal(error.code, 'VERSION_UNREADABLE')
    assert.match(error.message, /hypatia 4\.1\.0 or newer is required/)
    return true
  })

  const failed = createHypatiaCli(
    makeSubprocessAnswering(() => ({ exitCode: 2, stderr: 'boom' })).ctx,
    { binaries: ['hypatia'] },
  )
  await assert.rejects(failed.checkVersion(), { code: 'NONZERO_EXIT', exitCode: 2 })
})

test('a failed version probe is retried on the next call', async () => {
  let works = false
  const { ctx, calls } = makeSubprocessAnswering((argv) => (
    argv[0] === '--version'
      ? (works ? { stdout: 'hypatia 4.1.0\n' } : { stdout: 'hypatia 4.0.0\n' })
      : { stdout: '[]' }
  ))
  const cli = createHypatiaCli(ctx, { binaries: ['hypatia'] })
  await assert.rejects(cli.checkVersion(), { code: 'VERSION_TOO_OLD' })
  works = true
  assert.equal(await cli.checkVersion(), '4.1.0')
  assert.equal(await cli.checkVersion(), '4.1.0')
  assert.equal(calls.filter((argv) => argv[0] === '--version').length, 2)
})

test('knowledgeUpdate passes only the fields it is given and learns whether it changed the entry', async () => {
  let stdout = 'Knowledge unchanged: session-s1\n'
  const { ctx, calls } = makeSubprocessAnswering(() => ({ stdout }))
  const cli = createHypatiaCli(ctx, { binaries: ['hypatia'] })

  assert.deepEqual(await cli.knowledgeUpdate('session-s1', { data: 'New title', embed: false }), { name: 'session-s1', changed: false })
  const argv = calls.at(-1)
  assert.ok(argv.includes('--data=New title'))
  assert.ok(argv.includes('--no-embed'))
  assert.ok(!argv.includes('--tags'))
  assert.ok(!argv.includes('--scopes'))

  stdout = 'Updated knowledge: session-s1\n'
  assert.deepEqual(await cli.knowledgeUpdate('session-s1', { data: 'New title' }), { name: 'session-s1', changed: true })
  assert.ok(!calls.at(-1).includes('--no-embed'), 'embed option omitted when not passed')

  await assert.rejects(cli.knowledgeUpdate('session-s1', {}), { code: 'INVALID_ARGUMENT' })
})

test('knowledgeDelete removes one entry, pinned to the shelf like every other call', async () => {
  const { ctx, calls } = makeSubprocessAnswering(() => ({ exitCode: 0 }))
  const cli = createHypatiaCli(ctx, { binaries: ['hypatia'] })

  assert.equal(await cli.knowledgeDelete('msg-s1-3'), true)
  assert.deepEqual(calls.at(-1), ['knowledge-delete', 'msg-s1-3', '--shelf', 'default'])
})

test('knowledgeDelete reports an already-missing name as false, not an error', async () => {
  // A retraction is replayed whenever a span is: the marker is still in the log,
  // so the entry being gone already is the ordinary second outcome.
  const { ctx } = makeSubprocessAnswering((argv) => (argv[0] === 'knowledge-delete'
    ? { exitCode: 1, stderr: "Error: not found: knowledge 'msg-s1-3'\n" }
    : { stdout: '[]' }))
  const cli = createHypatiaCli(ctx, { binaries: ['hypatia'] })

  assert.equal(await cli.knowledgeDelete('msg-s1-3'), false)
})

test('a delete that fails for any other reason still throws', async () => {
  const { ctx } = makeSubprocessAnswering((argv) => (argv[0] === 'knowledge-delete'
    ? { exitCode: 1, stderr: 'Error: database is locked\n' }
    : { stdout: '[]' }))
  const cli = createHypatiaCli(ctx, { binaries: ['hypatia'] })

  await assert.rejects(cli.knowledgeDelete('msg-s1-3'), { code: 'NONZERO_EXIT', exitCode: 1 })
})

test('a result row that merely contains the empty sentinel is not discarded', async () => {
  // Stored tool output reads "No results found." inside ordinary rows. Testing
  // for the phrase anywhere in stdout threw away the entire result set.
  const row = { name: 'msg-s-1', content: { data: '1. `grep` — ✅ No results found.' }, distance: 0.1 }
  const cli = createHypatiaCli(makeSubprocessPrinting(JSON.stringify([row], null, 2)), { binaries: ['hypatia'] })
  assert.equal((await cli.similar('grep')).length, 1)
  assert.equal((await cli.search('grep')).length, 1)
  assert.equal((await cli.query('["$knowledge"]')).length, 1)
})

test('only the bare sentinel means "no results", for query too', async () => {
  const cli = createHypatiaCli(makeSubprocessPrinting('No results found.\n'), { binaries: ['hypatia'] })
  assert.deepEqual(await cli.similar('x'), [])
  assert.deepEqual(await cli.search('x'), [])
  // `query` used to hand the sentinel to JSON.parse and throw BAD_JSON.
  assert.deepEqual(await cli.query('["$knowledge"]'), [])
})
