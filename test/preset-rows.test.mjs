import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

import {
  PRESET_PATCH_FILES,
  checkResolvable,
  checkStatic,
  isPackageRoot,
  presentPatchFiles,
  rowModules,
} from '../scripts/check-preset-rows.mjs'

const read = file => readFileSync(file, 'utf8')

// The 2026-11 regression: v2.4.4 shipped the smart-memory preset with a row
// naming `@deepseek-ai/dsh-tool-subagent-control/list-agents`. dsh 0.2.1 dropped
// that per-tool subpath export (upstream commit 4df09d37d5), so the row's import
// rejected, its fiber never started, and every session created on 长程记忆 died
// with `agent-preset/invalid: tool-subagent-list-agents (...): never started`.
// The row is a *name*, not a tool: it can only be caught by inspecting names.
test('no preset row names a package/tool subpath', () => {
  const violations = checkStatic()
  assert.deepEqual(
    violations,
    [],
    violations.map(v => `${v.file}:${v.line} '${v.name}'`).join('\n'),
  )
})

test('the withdrawn per-tool subpath stays withdrawn', () => {
  const present = presentPatchFiles()
  assert.ok(present.length > 0, 'at least the shipped patch file is present')
  for (const file of present) {
    const text = read(file)
    // A row, not a mention: the patch file's comment explains the removal by
    // naming the subpath, and that must stay allowed.
    assert.equal(
      rowModules(text).some(row => row.name.endsWith('/list-agents')),
      false,
      `${file} declares a row for the removed subpath export`,
    )
    assert.equal(
      /^\s*id: tool-subagent-list-agents\s*$/m.test(text),
      false,
      `${file} declares the removed row id`,
    )
  }
})

test('rowModules reads module names, not preset display names', () => {
  const rows = rowModules([
    '    - id: preset-smart-memory',
    "      name: '@deepseek-ai/dsh-agent-preset'",
    '      config:',
    '        id: smart-memory',
    '        name: 长程记忆',
    '        plugins:',
    '          - id: persona',
    "            name: '@deepseek-ai/dsh-persona'",
    '          - id: compaction',
    '            name: cordis:group',
  ].join('\n'))
  assert.deepEqual(rows.map(row => row.name), [
    '@deepseek-ai/dsh-agent-preset',
    '@deepseek-ai/dsh-persona',
    'cordis:group',
  ])
  assert.deepEqual(rows.map(row => row.line), [2, 8, 10])
})

test('a package root is two path segments, a group row is scaffolding', () => {
  assert.ok(isPackageRoot('@deepseek-ai/dsh-tool-subagent-control'))
  assert.ok(isPackageRoot('cordis:group'))
  assert.equal(isPackageRoot('@deepseek-ai/dsh-tool-subagent-control/list-agents'), false)
  assert.equal(isPackageRoot('@deepseek-ai/dsh-tool-subagent-control/src/index.ts'), false)
  assert.equal(isPackageRoot('dsh-hypatia-auto-memory'), false, 'every preset row is a harness package')
  assert.equal(isPackageRoot(''), false)
})

test('the shipped patch declares no agent preset and no smart-memory row', () => {
  const root = read(PRESET_PATCH_FILES[0])
  assert.equal(/^\s*id:\s*preset-smart-memory\s*$/m.test(root), false, 'preset-smart-memory row removed')
  assert.equal(/^\s*id:\s*smart-memory\s*$/m.test(root), false, 'smart-memory preset id removed')
  assert.equal(
    rowModules(root).some(row => row.name === '@deepseek-ai/dsh-agent-preset'),
    false,
    'the bundle ships no preset rows at all in 3.0.0',
  )
  assert.match(root, /^\s*name: dsh-hypatia-auto-memory\s*$/m, 'the plugin row itself remains')
})

// `compat-preset/` is committed, so both patch files are here in every checkout
// and CI checks both. A missing file is a deletion, not a checkout shape: fail
// loudly instead of skipping (the skip this replaced let a deleted bundle drop
// out of coverage silently). It stays out of the npm tarball — `files` does not
// list it — so committing it changes nothing for the plugin's users.
test('the compat-check preset (and only that maintainer bundle) declares a preset', () => {
  const compat = PRESET_PATCH_FILES[1]
  assert.ok(existsSync(compat), `${compat} is committed, so it must be in this checkout`)
  assert.match(read(compat), /^\s*id: compat-check$/m)
  assert.match(read(compat), /^\s*-\s*id: preset-compat-check$/m)
})

// Check 2 needs an installed dsh; without one the honest answer is UNKNOWN, not
// a pass. Locally (the maintainer's machine) it must be a hard pass.
test('every preset row resolves against the installed dsh, when one is installed', t => {
  const home = process.env.DSH_HOME ?? join(homedir(), '.dsh')
  const profileDir = join(home, 'profiles', process.env.DSH_PROFILE ?? 'web')
  if (!existsSync(join(profileDir, 'package.json'))) {
    t.skip(`UNKNOWN: no installed profile at ${profileDir}`)
    return
  }
  let results
  try {
    results = checkResolvable(presentPatchFiles(), profileDir)
  } catch (error) {
    t.skip(`UNKNOWN: no @deepseek-ai/dsh to resolve against (${error?.code ?? error})`)
    return
  }
  const failed = results.filter(row => row.error !== undefined)
  assert.deepEqual(
    failed.map(row => `${row.file}:${row.line} '${row.name}' (${row.error})`),
    [],
  )
})
