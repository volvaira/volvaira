// Read-only MCP server "volvaira": feeds, rimtest, spinners, spinlog, stake. Served in-process at /mcp
// (streamable HTTP) and over stdio by the single-file build (mcp/stdio.ts → dist/volvaira-mcp.mjs), which reads
// the public API. Nothing here signs or sends a transaction. A Rim test is a paper replay.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'

export interface McpSource {
  feeds(): Promise<unknown>
  rimtest(input: { symbol: string; rules?: Record<string, number>; days?: number; end?: string }): Promise<unknown>
  spinners(): Promise<unknown>
  spinlog(spinner: string, limit: number): Promise<unknown>
  stake(address?: string): Promise<unknown>
  compose(text: string): Promise<unknown>
}

const text = (v: unknown) => ({ type: 'text' as const, text: JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? x.toString() : x), 2) })
const ok = (v: unknown) => ({ content: [text(v)] })
const fail = (e: unknown) => ({ content: [text({ error: (e as Error).message ?? String(e) })], isError: true })
const RO = { readOnlyHint: true, openWorldHint: true } as const

export const MCP_TOOLS = ['feeds', 'rimtest', 'spinners', 'spinlog', 'stake', 'compose'] as const

export function createMcpServer(src: McpSource) {
  const server = new McpServer({ name: 'volvaira', version: '0.1.0' })
  server.registerTool('feeds', {
    title: 'Chainlink stock-token feeds',
    description: 'Every Robinhood Chain stock-token Chainlink USD feed Volvaira uses: price, roundId, updatedAt, 24/5 paused flag, 20-day realized volatility. Read from chain 4663.',
    inputSchema: {}, annotations: RO,
  }, async () => { try { return ok(await src.feeds()) } catch (e) { return fail(e) } })
  server.registerTool('rimtest', {
    title: 'Rim test (paper wheel backtest)',
    description: 'Replay a wheel strategy hourly over real Chainlink rounds: CASH → short put → assigned → shares → covered call → called away. Synthetic options priced with Black-Scholes (r = 0) from realized volatility. Returns the equity curve vs hold vs cash and every decision with its roundId. Paper only. Deterministic when `end` is given.',
    inputSchema: {
      symbol: z.string().describe('Feed id, e.g. NVDA-247, TSLA-247, SPY, AAPL (see the feeds tool)'),
      days: z.number().int().min(3).max(180).optional().describe('Replay length in days (default 30)'),
      end: z.string().optional().describe('End time, ISO (default: the last round, floored to the hour)'),
      rules: z.object({
        putOtmPct: z.number().optional(), callOtmPct: z.number().optional(), tenorDays: z.number().optional(),
        sizeUsd: z.number().optional(), breakerPct: z.number().optional(), volDays: z.number().optional(),
      }).optional().describe('Wheel rules; missing fields use defaults'),
    },
    annotations: RO,
  }, async (a) => { try { return ok(await src.rimtest(a as never)) } catch (e) { return fail(e) } })
  server.registerTool('spinners', {
    title: 'House spinners',
    description: 'The house paper spinners: rules, phase (CASH / SHORT_PUT / SHARES / SHORT_CALL), open option, mark-to-model equity and the last decision. Ticks hourly on live Chainlink data.',
    inputSchema: {}, annotations: RO,
  }, async () => { try { return ok(await src.spinners()) } catch (e) { return fail(e) } })
  server.registerTool('spinlog', {
    title: 'Spin log',
    description: 'Decisions of one spinner, newest first. Each entry carries the Chainlink feed address and roundId it used, so it can be checked with getRoundData.',
    inputSchema: { spinner: z.string().describe('Spinner id, e.g. nvda-conservative'), limit: z.number().int().min(1).max(200).optional() },
    annotations: RO,
  }, async ({ spinner, limit }) => { try { return ok(await src.spinlog(spinner, limit ?? 20)) } catch (e) { return fail(e) } })
  server.registerTool('stake', {
    title: 'VairaStake',
    description: 'Live VairaStake numbers (total staked, total funded, fundings, last funding, paid to stakers, stream). With `address`: that wallet\'s stake and earned ETH. Stakers are paid in ETH funded by hand from creator fees (target 10%), each funding streamed over one hour. Before deployment it answers that staking is not open yet.',
    inputSchema: { address: z.string().optional().describe('0x wallet to look up') }, annotations: RO,
  }, async ({ address }) => { try { return ok(await src.stake(address)) } catch (e) { return fail(e) } })
  server.registerTool('compose', {
    title: 'Describe your wheel',
    description: 'Plain English (max 400 characters) → wheel rules for the Spin desk: symbol, put/call strike %, tenor, size, breaker. A model fills the fields; the server validates and clamps them and lists what it could not map. It does not run, trade or predict anything. Answers "AI is off" when the server has no model key.',
    inputSchema: { text: z.string().max(400) }, annotations: RO,
  }, async ({ text }) => { try { return ok(await src.compose(text)) } catch (e) { return fail(e) } })
  return server
}
