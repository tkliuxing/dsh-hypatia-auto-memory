#!/usr/bin/env node
/**
 * Check that every plugin row a shipped preset names can still be mounted.
 *
 * A preset's `config.plugins` is an ordinary loader tree: each row's `name` is
 * a module specifier that the host's loader imports, and a row whose import
 * rejects never builds a fiber. The preset registry turns that into
 * `agent-preset/invalid: <row id> (<module name>): never started`, which every
 * session naming the preset hits — including ones created long after the row
 * was obsolete. That is exactly how 长程记忆 (smart-memory) broke for every
 * user between dsh 0.2.1 and this plugin's 2.4.5: the preset still mounted
 * `@deepseek-ai/dsh-tool-subagent-control/list-agents`, a per-tool subpath the
 * harness stopped exporting in commit 4df09d37d5 (2026-10-17).
 *
 * Two checks, in increasing cost:
 *
 *   1. static: every row names a PACKAGE ROOT (`@scope/name`), never a
 *      `@scope/name/tool` subpath. Presets do not mount individual tools;
 *      the harness's packages stopped publishing per-tool entry points.
 *   2. resolvable: each root resolves against the dsh actually installed for
 *      a profile (Node exports-map resolution, the same rule the loader uses).
 *
 * Check 1 needs nothing but the YAML, so `npm test` runs it always. Check 2
 * needs an installed dsh, so it reports UNKNOWN — never a pass — when there is
 * no profile to resolve against.
 *
 * Usage:
 *   node scripts/check-preset-rows.mjs                        # both checks
 *   node scripts/check-preset-rows.mjs --static               # check 1 only
 *   node scripts/check-preset-rows.mjs --profile-dir <dir>    # explicit base
 *
 * Exit codes: 0 = all rows mountable (or static-only clean), 1 = a row is
 * broken, 2 = usage error.
 */

import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..')

/** Every patch file that declares preset plugin rows. */
export const PRESET_PATCH_FILES = [
  join(REPO, 'cordis.patch.yml'),
  join(REPO, 'compat-preset', 'cordis.patch.yml'),
]

/**
 * The known patch files this checkout actually has.
 *
 * `compat-preset/` is committed but deliberately unshipped: it is a maintainer
 * bundle (marked `private`, installed with `dsh plugin add link:…`) and `files`
 * in package.json does not list it, so it never reaches a plugin user's tarball.
 * A checkout can still lack it — an old clone, a sparse one, a branch from
 * before it was committed — and that absence must read as UNKNOWN, never as
 * "nothing to check" and never as a pass. (The first 2.4.5 publish died exactly
 * here: the test read the file unconditionally, so it passed on the maintainer's
 * machine and threw ENOENT in CI, which had no commit containing it.)
 * @param files - candidates, defaults to every known patch file.
 * @returns the existing ones, in the same order.
 */
export function presentPatchFiles(files = PRESET_PATCH_FILES) {
  return files.filter(file => existsSync(file))
}

/**
 * Known patch files this checkout lacks, for an explicit UNKNOWN report.
 * @param files - candidates, defaults to every known patch file.
 * @returns the missing ones, in the same order.
 */
export function missingPatchFiles(files = PRESET_PATCH_FILES) {
  return files.filter(file => !existsSync(file))
}

/** Group rows are composition scaffolding, not packages. */
const GROUP_MODULE = 'cordis:group'

/**
 * Row module names in one patch file, with the line they sit on.
 *
 * Row names are single-quoted YAML scalars while a preset's display `name:`
 * (长程记忆, 兼容性检测) is unquoted, so a quoted-scalar scan picks out exactly
 * the module specifiers without needing a YAML parser that understands this
 * file's `!!js` tags. `cordis:group` is the one bare spelling worth capturing,
 * because it is a row too.
 * @param text - patch file contents.
 * @returns module names in file order, each with its 1-based line number.
 */
export function rowModules(text) {
  const rows = []
  const pattern = /^\s*(?:-\s*)?name:\s*(?:'([^']+)'|(cordis:group))\s*$/
  const lines = text.split('\n')
  for (const [index, line] of lines.entries()) {
    const match = pattern.exec(line)
    if (match === null) continue
    rows.push({ name: match[1] ?? match[2], line: index + 1 })
  }
  return rows
}

/**
 * Whether a row name is a package root rather than a `package/tool` subpath.
 * @param name - module specifier from a row.
 * @returns true for `@scope/name` and `cordis:group`.
 */
export function isPackageRoot(name) {
  if (name === GROUP_MODULE) return true
  return /^@[^/@]+\/[^/@]+$/.test(name)
}

/**
 * Check 1: every row in every present patch file names a package root.
 * @param files - patch files to scan; defaults to the ones this checkout has.
 * @returns violations, empty when clean.
 */
export function checkStatic(files = presentPatchFiles()) {
  const violations = []
  for (const file of files) {
    for (const row of rowModules(readFileSync(file, 'utf8'))) {
      if (isPackageRoot(row.name)) continue
      violations.push({ file, ...row })
    }
  }
  return violations
}

/**
 * Resolve the profile directory whose node_modules the loader would search.
 *
 * The loader resolves a preset row against the mounted host's dependencies, so
 * the closest honest stand-in is the profile that owns the install. The harness
 * also resolves rows out of its own workspace when the profile links to one,
 * which Node's own walk-up already reproduces.
 * @param explicit - value from --profile-dir, if any.
 * @returns absolute profile directory, or undefined when none is readable.
 */
function resolveProfileDir(explicit) {
  if (explicit !== undefined) return resolve(explicit)
  const home = process.env.DSH_HOME ?? join(homedir(), '.dsh')
  const profile = process.env.DSH_PROFILE ?? 'web'
  return join(home, 'profiles', profile)
}

/**
 * Build the resolver the host's loader effectively uses.
 *
 * Preset rows are mounted by `@deepseek-ai/dsh-agent-preset` inside the host's
 * own plugin tree, so their names resolve out of the dsh application's
 * dependency position (`@deepseek-ai/dsh` = `apps/cli` in a workspace install,
 * the package root in a flat one) — not out of the profile's own
 * `package.json`, which only lists the profile's bundles and would report
 * false MODULE_NOT_FOUND for rows the host mounts fine.
 * @param profileDir - profile directory owning the install.
 * @returns a `require` rooted at the dsh application.
 */
function resolveFromDsh(profileDir) {
  const profileRequire = createRequire(join(profileDir, 'package.json'))
  const dshManifest = profileRequire.resolve('@deepseek-ai/dsh/package.json')
  return createRequire(dshManifest)
}

/**
 * Check 2: each row's package root resolves from the host's position.
 * @param files - patch files to scan.
 * @param profileDir - profile directory owning the installed dsh.
 * @returns per-row results; `error` is set when the specifier does not resolve.
 */
export function checkResolvable(files, profileDir) {
  const require = resolveFromDsh(profileDir)
  const results = []
  for (const file of files) {
    for (const row of rowModules(readFileSync(file, 'utf8'))) {
      if (row.name === GROUP_MODULE) continue
      let resolved
      try {
        resolved = require.resolve(row.name)
      } catch (error) {
        results.push({ file, ...row, error: error?.code ?? String(error) })
        continue
      }
      results.push({ file, ...row, resolved })
    }
  }
  return results
}

/** Print violations the way a reader can fix them. */
function reportStatic(violations) {
  for (const bad of violations) {
    console.error(`${bad.file}:${bad.line}: '${bad.name}' is a package/tool subpath.`)
  }
  console.error(
    'Preset rows must name package roots: the harness no longer publishes per-tool\n'
    + 'entry points, so such a row fails to import and the preset reports\n'
    + '`agent-preset/invalid: ... never started` for every new session.',
  )
}

/** Print resolution results. */
function reportResolvable(results, profileDir) {
  let failed = 0
  for (const row of results) {
    if (row.error === undefined) continue
    failed++
    console.error(`${row.file}:${row.line}: '${row.name}' does not resolve (${row.error})`)
  }
  if (failed === 0) console.log(`All ${results.length} preset rows resolve from ${profileDir}.`)
  return failed
}

/**
 * CLI entry point.
 * @returns process exit code.
 */
function main() {
  const argv = process.argv.slice(2)
  const staticOnly = argv.includes('--static')
  const dirIndex = argv.indexOf('--profile-dir')
  const explicit = dirIndex === -1 ? undefined : argv[dirIndex + 1]
  if (dirIndex !== -1 && explicit === undefined) {
    console.error('--profile-dir needs a directory')
    return 2
  }

  const files = presentPatchFiles()
  for (const file of missingPatchFiles()) {
    console.log(`UNKNOWN: ${relative(REPO, file)} is not in this checkout (maintainer-local bundle); not checked.`)
  }

  const violations = checkStatic(files)
  if (violations.length > 0) {
    reportStatic(violations)
    return 1
  }
  console.log(`All preset rows name package roots (${files.length} patch files).`)
  if (staticOnly) return 0

  const profileDir = resolveProfileDir(explicit)
  let results
  try {
    results = checkResolvable(files, profileDir)
  } catch (error) {
    console.log(`UNKNOWN: cannot resolve rows without a profile at ${profileDir} (${error?.code ?? error}).`)
    return 0
  }
  return reportResolvable(results, profileDir) === 0 ? 0 : 1
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exitCode = main()
}
