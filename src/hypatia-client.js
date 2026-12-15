/**
 * The hypatia client the plugin uses: MCP by default, or the CLI explicitly.
 *
 * `hypatia-auto-memory.transport` picks the transport and is read on every
 * call. There is no silent MCP→CLI fallback: at the 4.1.0 floor every supported
 * binary serves `hypatia mcp` with the tools this plugin calls, so an MCP
 * failure is the call's own error and is shown as such. `transport: 'cli'` is
 * the explicit troubleshooting choice (argv arrays, one process per call).
 *
 * Every call first checks `hypatia --version` against the 4.1.0 floor, once per
 * client; an older or unreadable binary gets a clear `VERSION_TOO_OLD` /
 * `VERSION_UNREADABLE` error instead of failing later on flags it does not have.
 *
 * The shelf listing always comes from the CLI. `hypatia mcp` reads the
 * registry once, at start, so a shelf connected while it runs would stay
 * missing from the settings card; the listing is the one call whose point is
 * to notice that.
 *
 * @module dsh-hypatia-auto-memory/hypatia-client
 */

import { HypatiaCliError, MIN_HYPATIA_VERSION, createHypatiaCli } from './hypatia-cli.js'
import { createHypatiaMcp, createMcpConnection } from './hypatia-mcp.js'

/**
 * @param {import('@deepseek-ai/cordis').Context} ctx - context injecting `subprocess`.
 * @param {{binaries: string[], transport?: 'mcp' | 'cli', shelf?: string}} config -
 *   read live; `shelf` is where every call goes unless the call names another.
 * @param {{status: {warn: (message: string) => void, info?: (message: string) => void}, connection?: ReturnType<typeof createMcpConnection>}} deps -
 *   `connection` is for tests.
 */
export function createHypatiaClient(ctx, config, { status, connection }) {
  const cli = createHypatiaCli(ctx, config)
  const conn = connection ?? createMcpConnection(ctx, { binary: () => config.binaries[0] })
  const mcp = createHypatiaMcp(conn, config)
  /** One version check per client; a failed check is retried on the next call. */
  let versionCheck

  const ensureVersion = () => {
    if (versionCheck === undefined) {
      versionCheck = cli.checkVersion().catch((error) => {
        versionCheck = undefined
        throw error
      })
    }
    return versionCheck
  }

  const usesMcp = () => (config.transport ?? 'mcp') === 'mcp'

  async function via(method, args) {
    await ensureVersion()
    if (!usesMcp()) return cli[method](...args)
    try {
      return await mcp[method](...args)
    } catch (error) {
      if (error instanceof HypatiaCliError && error.code === 'MCP_UNAVAILABLE') {
        // No silent fallback: name the requirement and the explicit way out.
        throw new HypatiaCliError(
          `${error.message}; hypatia ${MIN_HYPATIA_VERSION} or newer is required, or set hypatia-auto-memory.transport: cli to use the CLI`,
          { code: error.code, stderr: error.stderr, exitCode: error.exitCode },
        )
      }
      throw error
    }
  }

  return {
    /** Run the version check now; resolves to the version string. */
    async checkVersion() {
      const version = await ensureVersion()
      status.info?.(`hypatia ${version} (minimum ${MIN_HYPATIA_VERSION}) over ${usesMcp() ? 'mcp' : 'cli'}`)
      return version
    },
    knowledgeGet: (...args) => via('knowledgeGet', args),
    knowledgeCreate: (...args) => via('knowledgeCreate', args),
    knowledgeUpdate: (...args) => via('knowledgeUpdate', args),
    knowledgeDelete: (...args) => via('knowledgeDelete', args),
    statementCreate: (...args) => via('statementCreate', args),
    search: (...args) => via('search', args),
    similar: (...args) => via('similar', args),
    query: (...args) => via('query', args),
    listShelves: async () => {
      await ensureVersion()
      return cli.listShelves()
    },

    /** The transport the next call will use. */
    transport: () => (usesMcp() ? 'mcp' : 'cli'),

    /** Close the MCP process, if one is running. */
    dispose: () => conn.dispose(),
  }
}
