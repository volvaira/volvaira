// Machine-readable descriptions: OpenAPI, llms.txt, A2A agent card. Text matches what the code does.
import type { Config } from './config.ts'
import { MCP_TOOLS } from './mcp.ts'
import { RULE_LIMITS } from './wheel.ts'

export const TAGLINE = 'Wheel agents for stock tokens. Every turn on the record.'
export const PAPER = 'Paper only: options are synthetic, premiums are modeled with Black-Scholes (r = 0) from the realized volatility of the Chainlink feed. No order is placed anywhere.'
export const STAKE_LINE = 'Stake $VAIRA in VairaStake. Stakers are paid in ETH funded by hand from creator fees (target 10%). Each funding is streamed over about one hour once at least 1,000,000 $VAIRA is staked; ETH funded below that waits in a queue. No admin, no lock, no fixed amount or schedule. VairaStake is deployed about one hour after launch.'

const rulesSchema = {
  type: 'object',
  properties: Object.fromEntries(Object.entries(RULE_LIMITS).map(([k, v]) => [k, { type: 'number', minimum: v.min, maximum: v.max, default: v.def, description: v.label }])),
}

export function openapi(cfg: Config) {
  const get = (summary: string, params: unknown[] = []) => ({ get: { summary, parameters: params, responses: { 200: { description: 'JSON' } } } })
  const q = (name: string, description: string, required = false) => ({ name, in: 'query', required, schema: { type: 'string' }, description })
  return {
    openapi: '3.1.0',
    info: { title: 'Volvaira API', version: '0.1.0', description: `${TAGLINE} ${PAPER} Read-only except POST /api/rimtest (a replay) and POST /api/spinners (creates a paper spinner). No key.` },
    servers: [{ url: cfg.publicUrl }],
    paths: {
      '/health': get('Liveness'),
      '/api/feeds': get('Every stock-token Chainlink feed: price, roundId, updatedAt, 24/5 paused flag, 20-day realized vol'),
      '/api/history': get('Feed history (downsampled) for one symbol', [q('symbol', 'feed id, e.g. NVDA-247', true), q('days', '1–180, default 30')]),
      '/api/rimtest': { post: { summary: 'Rim test: replay wheel rules over real Chainlink rounds', requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['symbol'], properties: { symbol: { type: 'string' }, days: { type: 'integer', minimum: 3, maximum: 180, default: 30 }, end: { type: 'string', description: 'ISO end time (default: last round, floored to the hour)' }, rules: rulesSchema } } } } }, responses: { 200: { description: 'equity curve vs hold vs cash, decisions with roundIds' }, 400: { description: 'invalid input' } } } },
      '/api/spinners': {
        get: { summary: 'House spinners (add ?all=1 for paper spinners too)', responses: { 200: { description: 'JSON' } } },
        post: { summary: 'Launch a paper spinner (no login, rate-limited)', requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['symbol'], properties: { symbol: { type: 'string' }, name: { type: 'string' }, rules: rulesSchema } } } } }, responses: { 201: { description: 'created' }, 429: { description: 'rate limited' } } },
      },
      '/api/spinners/{id}': get('One spinner', [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }]),
      '/api/spinlog': get('Spin log, newest first', [q('spinner', 'spinner id; omit for all house spinners'), q('limit', '1–500, default 50'), q('before', 'seq cursor')]),
      '/api/compose': { post: { summary: 'Describe your wheel: plain English (max 400 chars) → rules. A model (OpenRouter) fills the fields, the server validates and clamps them. 503 "AI is off" without a key; 20/hour per IP; daily cap.', requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['text'], properties: { text: { type: 'string', maxLength: 400 } } } } } }, responses: { 200: { description: 'symbol, rules, summary, unmapped, notes, model' }, 503: { description: 'AI is off or daily limit reached' } } } },
      '/api/spinlog/reason': { post: { summary: 'AI reason for one Spin log entry of a paper spinner, written from the logged numbers only (cached). House entries carry theirs inline.', requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['spinner', 'seq'], properties: { spinner: { type: 'string' }, seq: { type: 'integer' } } } } } }, responses: { 200: { description: 'reason, reasonModel' }, 503: { description: 'AI is off or daily limit reached' } } } },
      '/api/ai': get('AI helper status: on/off, model, calls today, daily cap'),
      '/api/stake': get('VairaStake live numbers'),
      '/api/stake/{address}': get('A wallet\'s stake and earned ETH', [{ name: 'address', in: 'path', required: true, schema: { type: 'string' } }]),
      '/api/stats': get('Summary counts'),
      '/dashboard.json': get('Every feature, with its proof'),
      '/proof.json': get('Addresses, feeds, latest decisions and how to check them'),
      '/llms.txt': get('Plain-text guide for agents'),
      '/.well-known/agent-card.json': get('A2A agent card'),
      '/mcp': { post: { summary: `MCP (streamable HTTP, read-only): ${MCP_TOOLS.join(', ')}`, responses: { 200: { description: 'MCP' } } } },
      '/mcp/volvaira-mcp.mjs': get('Single-file stdio MCP server (sha256 at /mcp/volvaira-mcp.mjs.sha256)'),
    },
  }
}

export function llmsTxt(cfg: Config) {
  const u = cfg.publicUrl
  return `# Volvaira

> ${TAGLINE}

Volvaira runs no-code wheel-strategy agents ("spinners") on Robinhood Chain stock tokens that have a Chainlink feed.
${PAPER}

The wheel: sell a cash-secured put below spot → if settled below the strike, buy the shares at the strike (assigned) →
sell a covered call above spot → if settled above the strike, the shares are sold (called away) → back to cash.
Expiry settles at the first Chainlink round at or after the expiry time. 24/5 feeds pause outside their window
(Sun 20:00 – Fri 20:00 New York, NYSE holidays closed); no new option is sold while paused.

${STAKE_LINE}

## Read
- ${u}/api/feeds: every feed, price, roundId, paused flag, realized vol
- ${u}/api/spinners: house spinners and their state
- ${u}/api/spinlog?spinner=nvda-conservative: decisions with feed + roundId
- ${u}/api/stake: VairaStake numbers (or "not open yet" before it is deployed); ${u}/api/stake/<address>
- ${u}/api/stats, ${u}/dashboard.json (every feature, with its proof), ${u}/proof.json
- ${u}/openapi.json

## Run
- POST ${u}/api/rimtest {"symbol":"NVDA-247","days":14,"rules":{"putOtmPct":5,"callOtmPct":5,"tenorDays":7,"sizeUsd":10000,"breakerPct":20,"volDays":10}}
- POST ${u}/api/spinners {"symbol":"SPY","rules":{...}} creates a paper spinner that ticks hourly

## AI helpers (only when the server has a model key; otherwise they answer "AI is off")
- POST ${u}/api/compose {"text":"wheel TSLA weekly, puts 5% below, $10k, stop at 25% drawdown"} → rules for the Spin desk.
  A model fills the fields; the server validates and clamps them to the desk limits and lists what it could not map.
- Spin log entries of house spinners carry a 1–2 sentence reason written by the model from the logged numbers
  only (field reason, reasonModel = model id; note = the engine's own text). Paper spinners: POST ${u}/api/spinlog/reason {"spinner","seq"}.
- The model never trades, decides or predicts prices. The wheel engine decides.

## MCP (read-only)
- Streamable HTTP: ${u}/mcp  tools: ${MCP_TOOLS.join(', ')}
- stdio single file: ${u}/mcp/volvaira-mcp.mjs (+ .sha256)

## Verify a Spin log entry
cast call <feed> "getRoundData(uint80)(uint80,int256,uint256,uint256,uint80)" <roundId> --rpc-url https://robinhood-rpc.publicnode.com
answer / 1e8 = the price in the entry; updatedAt = roundAt.

## Limits
Paper only. Synthetic options. VairaStake has no third-party audit. Staker funding is sent by hand; amounts and timing are not fixed.
## Official links
- Site: https://volvaira.xyz
- X: https://x.com/volvaira
- Telegram: https://t.me/volvaira
We never DM first and never ask for keys.

Not affiliated with Robinhood or Chainlink.
`
}

export function agentCard(cfg: Config) {
  return {
    name: 'Volvaira',
    description: `${TAGLINE} ${PAPER}`,
    url: cfg.publicUrl,
    version: '0.1.0',
    provider: { organization: 'Volvaira', url: `https://${cfg.site}` },
    links: { site: `https://${cfg.site}`, x: 'https://x.com/volvaira', telegram: 'https://t.me/volvaira' },
    capabilities: { streaming: false, pushNotifications: false },
    defaultInputModes: ['application/json'],
    defaultOutputModes: ['application/json'],
    skills: [
      { id: 'feeds', name: 'Stock-token feeds', description: 'Chainlink feed readings for Robinhood Chain stock tokens', tags: ['chainlink', 'robinhood-chain'] },
      { id: 'rimtest', name: 'Rim test', description: 'Paper wheel backtest over real Chainlink rounds', tags: ['options', 'backtest', 'paper'] },
      { id: 'spinners', name: 'House spinners', description: 'Live paper wheel agents and their Spin log', tags: ['agents', 'paper'] },
      { id: 'stake', name: 'VairaStake', description: 'Staking numbers read from the contract', tags: ['staking', 'eth'] },
    ],
    mcp: { url: `${cfg.publicUrl}/mcp`, transport: 'streamable-http', tools: MCP_TOOLS },
    openapi: `${cfg.publicUrl}/openapi.json`,
  }
}
