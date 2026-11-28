// Volvaira HTTP API (Hono): /api/*, MCP at /mcp, dashboard/proof/meta documents.
import { Hono, type Context } from 'hono'
import { cors } from 'hono/cors'
import { getConnInfo } from '@hono/node-server/conninfo'
import { readFile } from 'node:fs/promises'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import type { Config } from './config.ts'
import { RateLimiter } from './ratelimit.ts'
import { createMcpServer, MCP_TOOLS, type McpSource } from './mcp.ts'
import { agentCard, llmsTxt, openapi, PAPER, STAKE_LINE, TAGLINE } from './meta.ts'
import { InputError, runRimtest, type Feeds } from './feeds.ts'
import { SYMBOLS, symbolById, type Rounds } from './rounds.ts'
import { HOUSE, type Spinners } from './spinners.ts'
import { parseRules } from './wheel.ts'
import { AI_OFF, AiUnavailable, MAX_TEXT, type Ai } from './ai.ts'
import { NOT_OPEN, type Stake } from './stake.ts'

export interface AppDeps { cfg: Config; feeds: Feeds; rounds: Rounds; spinners: Spinners; stake: Stake; ai: Ai; fees?: { stats(): Promise<unknown> }; now?: () => number }

const json = (v: unknown) => JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? x.toString() : x))
const RPC_PUBLIC = 'https://robinhood-rpc.publicnode.com'

export function createApp({ cfg, feeds, rounds, spinners, stake, ai, fees, now = Date.now }: AppDeps) {
  const app = new Hono()
  app.use('*', cors({ origin: '*', allowHeaders: ['Content-Type', 'mcp-protocol-version', 'mcp-session-id'], allowMethods: ['GET', 'POST', 'OPTIONS'] }))

  const ip = (c: Context) => {
    if (cfg.trustProxy) { const r = c.req.header('x-real-ip')?.trim(); if (r) return r }
    try { return getConnInfo(c).remote.address || 'unknown' } catch { return 'unknown' }
  }
  // The web server renders pages by calling this API over loopback without X-Real-IP (nginx always sets it for
  // outside traffic), so those calls are the site itself, not one visitor, and skip the read limit.
  const internal = (c: Context) => {
    if (c.req.header('x-real-ip')) return false
    try { const a = getConnInfo(c).remote.address || ''; return a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1' } catch { return false }
  }
  const apiLimit0 = new RateLimiter(cfg.apiPerMinute, 60_000)
  const apiLimit = { take: (key: string, c?: Context) => (c && internal(c) ? { ok: true, remaining: cfg.apiPerMinute, retryAfter: 0 } : apiLimit0.take(key)) }
  const rimLimit = new RateLimiter(cfg.rimtestPerMinute, 60_000)
  const spinLimit = new RateLimiter(cfg.spinnersPerHour, 3_600_000)
  const aiLimit = new RateLimiter(cfg.aiPerHour, 3_600_000)
  const limited = (c: Context, retryAfter: number) => { c.header('Retry-After', String(retryAfter)); return c.json({ error: 'rate_limited', retryAfter }, 429) }

  // persisted counter of Rim tests run (shown in /api/stats)
  const counterFile = join(cfg.dataDir, 'counters.json')
  const counters: { rimtests: number } = existsSync(counterFile) ? { rimtests: 0, ...JSON.parse(readFileSync(counterFile, 'utf8')) } : { rimtests: 0 }
  const bump = () => { counters.rimtests++; try { writeFileSync(counterFile, JSON.stringify(counters)) } catch { /* ignore */ } }

  const send = (c: Context, v: unknown, status = 200, maxAge = 5) => {
    c.header('Cache-Control', `public, max-age=${maxAge}`)
    return c.body(json(v), status as 200, { 'content-type': 'application/json; charset=utf-8' })
  }
  const guard = (fn: (c: Context) => Promise<unknown> | unknown, maxAge = 5) => async (c: Context) => {
    const hit = apiLimit.take(ip(c), c)
    if (!hit.ok) return limited(c, hit.retryAfter)
    try {
      const v = await fn(c)
      if (v == null) return c.json({ error: 'not_found' }, 404)
      return send(c, v, 200, maxAge)
    } catch (e) {
      if (e instanceof InputError) return c.json({ error: 'bad_request', errors: e.errors }, 400)
      console.error(`${c.req.path}:`, (e as Error).message)
      return c.json({ error: 'upstream_error', message: 'chain read failed, try again shortly' }, 502)
    }
  }
  const intQ = (v: string | undefined, d: number, max: number) => { const n = Number(v); return Number.isInteger(n) && n > 0 ? Math.min(n, max) : d }

  const priceOf = async (sym: { id: string }) => (await feeds.all()).find((f) => f.id === sym.id)?.price ?? null
  const houseViews = async () => Promise.all(HOUSE.map((h) => spinners.view(spinners.get(h.id)!, priceOf)))

  async function rimtest(input: unknown) {
    const r = await runRimtest(rounds, (input || {}) as never, now())
    bump()
    return r
  }

  // sample Rim test for the dashboard, recomputed at most once an hour
  let sample: { hour: number; v: unknown } | null = null
  async function sampleRimtest() {
    const hour = Math.floor(now() / 3_600_000)
    if (sample && sample.hour === hour) return sample.v
    const r = await runRimtest(rounds, { symbol: 'NVDA', days: 30, rules: {} }, now())
    const v = { request: { symbol: 'NVDA', days: 30, rules: r.rules, end: r.end }, summary: r.summary, asOf: r.asOf, firstDecisions: r.decisions.slice(0, 3) }
    sample = { hour, v }
    return v
  }

  // sample compose run for the dashboard: one real model call per UTC day at most (only when AI is on)
  const SAMPLE_TEXT = 'Wheel NVDA on the 24/7 feed: puts 6% below, calls 6% above, weekly, $5k, stop after a 15% drawdown.'
  let composeSample: { day: string; v: unknown } | null = null
  async function sampleCompose() {
    if (!ai.active) return { ai: false, message: AI_OFF }
    const day = new Date(now()).toISOString().slice(0, 10)
    if (composeSample && composeSample.day === day) return composeSample.v
    try { const v = { request: { text: SAMPLE_TEXT }, response: await compose(SAMPLE_TEXT), ranAt: new Date(now()).toISOString() }; composeSample = { day, v }; return v } catch (e) { return { ai: true, error: (e as Error).message } }
  }

  async function stats() {
    const [f, s] = await Promise.all([feeds.all(), stake.stats().catch(() => null)])
    const counts = spinners.counts()
    const st = s as { deployed: boolean; totalStaked?: string; totalFundedEth?: string; fundings?: number; lastFundedAt?: string | null; totalPaidToStakersEth?: string; message?: string } | null
    const live = f.filter((x) => !x.paused).length
    return {
      tagline: TAGLINE, paper: true, chainId: cfg.chainId, ca: cfg.tokenAddress,
      feeds: { total: f.length, live, paused: f.length - live },
      spinners: { house: counts.house, paper: counts.paper, spinLogEntries: counts.entries },
      rimtests: counters.rimtests,
      stake: st && st.deployed ? { deployed: true, address: cfg.stakeAddress, totalStaked: st.totalStaked, totalFundedEth: st.totalFundedEth, fundings: st.fundings, lastFundedAt: st.lastFundedAt, totalPaidToStakersEth: st.totalPaidToStakersEth } : { deployed: false, address: null, message: NOT_OPEN },
      ai: { active: ai.active, model: ai.active ? ai.model : null },
      readAt: new Date(now()).toISOString(),
    }
  }

  /* ── health + feeds ─────────────────────────────────────────────── */
  app.get('/health', (c) => c.json({ ok: true, chainId: cfg.chainId, time: new Date(now()).toISOString() }))
  app.get('/api/feeds', guard(async () => {
    const rows = await feeds.all()
    return { chainId: cfg.chainId, count: rows.length, source: 'eth_call latestRoundData on each Chainlink proxy (Multicall3)', pausedRule: '24/5 feeds are paused outside Sun 20:00 – Fri 20:00 New York and on NYSE holidays', feeds: rows, readAt: new Date(now()).toISOString() }
  }))
  app.get('/api/symbols', guard(() => ({ symbols: SYMBOLS })))
  app.get('/api/history', guard(async (c) => {
    const sym = symbolById(c.req.query('symbol') || '')
    if (!sym) throw new InputError([`symbol must be one of: ${SYMBOLS.map((s) => s.id).join(', ')}`])
    const days = intQ(c.req.query('days'), 30, 180)
    const h = await rounds.history(sym.feed, sym.decimals)
    const from = Math.floor(now() / 1000) - days * 86_400
    const pts = h.points.filter((p) => p.t >= from)
    const every = Math.max(1, Math.ceil(pts.length / 400))
    return { symbol: sym.id, feed: sym.feed, hours: sym.hours, days, rounds: pts.length, points: pts.filter((_, i) => i % every === 0 || i === pts.length - 1).map((p) => ({ t: p.t, price: p.price, roundId: p.roundId })) }
  }, 30))

  /* ── rim test ───────────────────────────────────────────────────── */
  app.post('/api/rimtest', async (c) => {
    const hit = rimLimit.take(ip(c))
    if (!hit.ok) return limited(c, hit.retryAfter)
    let body: unknown
    try { body = JSON.parse((await c.req.text()).slice(0, 8192)) } catch { return c.json({ error: 'bad_request', errors: ['body must be JSON'] }, 400) }
    try { return send(c, await rimtest(body), 200, 0) } catch (e) {
      if (e instanceof InputError) return c.json({ error: 'bad_request', errors: e.errors }, 400)
      console.error('rimtest:', (e as Error).message)
      return c.json({ error: 'upstream_error', message: 'feed history read failed, try again shortly' }, 502)
    }
  })

  /* ── spinners + spin log ────────────────────────────────────────── */
  app.get('/api/spinners', guard(async (c) => {
    const house = await houseViews()
    const out: Record<string, unknown> = { paper: true, model: PAPER, tick: 'hourly', house }
    if (c.req.query('all') === '1') {
      const paper = [...spinners.all.values()].filter((r) => r.kind === 'paper').sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 50)
      out.paperSpinners = await Promise.all(paper.map((r) => spinners.view(r, priceOf)))
    }
    return out
  }))
  app.get('/api/spinners/:id', guard(async (c) => {
    const r = spinners.get(c.req.param('id') || '')
    return r ? spinners.view(r, priceOf) : null
  }))
  app.post('/api/spinners', async (c) => {
    let body: { symbol?: string; rules?: unknown; name?: string }
    try { body = JSON.parse((await c.req.text()).slice(0, 4096)) } catch { return c.json({ error: 'bad_request', errors: ['body must be JSON'] }, 400) }
    const sym = symbolById(body?.symbol || '')
    const pr = parseRules(body?.rules)
    const errors = [...(sym ? [] : ['unknown symbol']), ...(pr.ok ? [] : pr.errors)]
    if (errors.length || !sym || !pr.ok) return c.json({ error: 'bad_request', errors }, 400)
    if (spinners.counts().paper >= cfg.maxUserSpinners) return c.json({ error: 'full', message: 'The paper spinner limit is reached. Rim tests still work.' }, 503)
    const hit = spinLimit.take(ip(c))
    if (!hit.ok) return limited(c, hit.retryAfter)
    const r = spinners.create({ symbol: sym.id, rules: pr.rules, name: body.name })
    try { await spinners.tickOne(r) } catch { /* first tick retried by the hourly loop */ }
    return send(c, { created: true, spinner: await spinners.view(r, priceOf) }, 201, 0)
  })
  app.get('/api/spinlog', guard((c) => {
    const id = c.req.query('spinner')
    const limit = intQ(c.req.query('limit'), 50, 500)
    const before = c.req.query('before') ? Number(c.req.query('before')) : undefined
    if (!id) return { spinner: null, scope: 'house', entries: spinners.houseLog(limit) }
    const r = spinners.get(id)
    if (!r) return null
    const entries = spinners.readLog(id, limit, before)
    return { spinner: id, name: r.name, kind: r.kind, total: r.seq, entries, next: entries.length === limit ? entries[entries.length - 1].seq : null, verify: `cast call <feed> "getRoundData(uint80)(uint80,int256,uint256,uint256,uint80)" <roundId> --rpc-url ${RPC_PUBLIC}` }
  }))


  /* ── AI helpers (OpenRouter; off without a key) ─────────────────── */
  const aiError = (c: Context, e: unknown) => {
    if (e instanceof AiUnavailable) return c.json({ ai: false, error: e.code === 'off' ? 'ai_off' : e.code === 'cap' ? 'ai_daily_limit' : 'ai_upstream', message: e.message }, e.code === 'upstream' ? 502 : 503)
    console.error('ai:', (e as Error).message)
    return c.json({ ai: false, error: 'ai_error', message: 'the model request failed' }, 502)
  }
  async function compose(text: string) {
    const f = await feeds.all().catch(() => [])
    return ai.compose(text, (f.length ? f : SYMBOLS).map((x) => ({ id: x.id, symbol: x.symbol, hours: x.hours })))
  }
  app.get('/api/ai', (c) => send(c, { ...ai.usage(), features: ['compose', 'reasons'], note: ai.active ? 'Rules are filled by the model and checked by the server; reasons are written by the model from the logged numbers only. The model does not trade or predict.' : AI_OFF }, 200, 10))
  app.post('/api/compose', async (c) => {
    let body: { text?: unknown }
    try { body = JSON.parse((await c.req.text()).slice(0, 4096)) } catch { return c.json({ error: 'bad_request', errors: ['body must be JSON'] }, 400) }
    const text = typeof body?.text === 'string' ? body.text.trim() : ''
    if (!text) return c.json({ error: 'bad_request', errors: ['text is required'] }, 400)
    if (text.length > MAX_TEXT) return c.json({ error: 'bad_request', errors: [`text must be at most ${MAX_TEXT} characters`] }, 400)
    if (!ai.active) return c.json({ ai: false, error: 'ai_off', message: AI_OFF }, 503)
    const hit = aiLimit.take(ip(c))
    if (!hit.ok) return limited(c, hit.retryAfter)
    try { return send(c, await compose(text), 200, 0) } catch (e) { return aiError(c, e) }
  })
  app.post('/api/spinlog/reason', async (c) => {
    let body: { spinner?: unknown; seq?: unknown }
    try { body = JSON.parse((await c.req.text()).slice(0, 1024)) } catch { return c.json({ error: 'bad_request', errors: ['body must be JSON'] }, 400) }
    const id = String(body?.spinner || ''), seq = Number(body?.seq)
    if (!spinners.get(id) || !Number.isInteger(seq)) return c.json({ error: 'not_found' }, 404)
    const cached = spinners.readLog(id, 100_000).find((e) => e.seq === seq)
    if (!cached) return c.json({ error: 'not_found' }, 404)
    if (cached.reasonModel) return send(c, { spinner: id, seq, reason: cached.reason, reasonModel: cached.reasonModel, cached: true }, 200, 0)
    if (!ai.active) return c.json({ ai: false, error: 'ai_off', message: AI_OFF }, 503)
    const hit = aiLimit.take(ip(c))
    if (!hit.ok) return limited(c, hit.retryAfter)
    try { return send(c, await spinners.explain(id, seq), 200, 0) } catch (e) { return aiError(c, e) }
  })

  /* ── stake ──────────────────────────────────────────────────────── */
  app.get('/api/stake', guard(() => stake.stats()))
  app.get('/api/fees', guard(() => (fees ? fees.stats() : Promise.reject(new Error('fees not configured')))))
  app.get('/api/stake/:address', guard(async (c) => {
    const v = await stake.of(c.req.param('address') || '')
    if ((v as { error?: string }).error) throw new InputError(['address must be a 0x address'])
    return v
  }, 2))

  /* ── summary documents ──────────────────────────────────────────── */
  app.get('/api/stats', guard(stats, 10))
  app.get('/dashboard.json', guard(async () => {
    const [st, f, house, rim, sk, comp] = await Promise.all([stats(), feeds.all(), houseViews(), sampleRimtest().catch((e) => ({ error: (e as Error).message })), stake.stats().catch((e) => ({ error: (e as Error).message })), sampleCompose()])
    const aiReason = HOUSE.flatMap((h) => spinners.readLog(h.id, 50)).filter((e) => e.reasonModel).sort((a, b) => b.t - a.t)[0] ?? null
    const nvda = f.find((x) => x.id === 'NVDA-247') ?? f[0]
    const lastEntry = spinners.houseLog(1)[0] ?? null
    const counts = spinners.counts()
    const skd = sk as { deployed?: boolean }
    let mcpSha: string | null = null
    try { mcpSha = (await readFile(new URL('../dist/volvaira-mcp.mjs.sha256', import.meta.url), 'utf8')).split(' ')[0] } catch { /* not built */ }
    return {
      title: 'Every feature, with its proof',
      generatedAt: new Date(now()).toISOString(), chainId: cfg.chainId, ca: cfg.tokenAddress, paper: true,
      features: [
        { id: 'feeds', feature: 'Chainlink stock-token feeds', status: 'live', proof: { feeds: f.length, sample: nvda ? { id: nvda.id, price: nvda.price, roundId: nvda.roundId, updatedAt: nvda.updatedAt, feed: nvda.feed } : null }, json: '/api/feeds', try: '/desk' },
        { id: 'rimtest', feature: 'Rim test (paper backtest over real Chainlink rounds)', status: 'live', proof: rim, json: 'POST /api/rimtest', try: '/desk' },
        { id: 'house-spinners', feature: 'House spinners (hourly, paper)', status: 'live', proof: house.map((h) => ({ id: h.id, phase: h.phase, equity: h.equity, ticks: h.ticks, lastTick: h.lastTick })), json: '/api/spinners', try: '/#spinners' },
        { id: 'spinlog', feature: 'Spin log with feed + roundId per decision', status: 'live', proof: lastEntry, json: lastEntry ? `/api/spinlog?spinner=${lastEntry.spinner}` : '/api/spinlog', try: '/verify' },
        { id: 'paper-spinners', feature: 'Launch your own paper spinner (no login)', status: 'live', proof: { paperSpinners: counts.paper }, json: '/api/spinners?all=1', try: '/desk' },
        { id: 'stake', feature: 'VairaStake: stake $VAIRA, ETH funded from creator fees streamed to stakers', status: skd.deployed ? 'live' : 'not deployed yet (opens about one hour after launch)', proof: sk, json: '/api/stake', try: '/stake' },
        { id: 'ai-compose', feature: 'Describe your wheel: plain English → rules (AI fills the form, the server validates)', status: ai.active ? 'live' : 'off (no model key on this server)', proof: comp, json: 'POST /api/compose', try: '/desk' },
        { id: 'ai-reasons', feature: 'Spin log reasons written by AI from the logged numbers', status: ai.active ? 'live' : 'off (no model key on this server)', proof: aiReason ?? { message: ai.active ? 'no AI-written reason logged yet' : AI_OFF }, json: '/api/spinlog', try: '/desk' },
        { id: 'mcp', feature: 'MCP server (read-only)', status: 'live', proof: { tools: MCP_TOOLS, http: '/mcp', stdio: '/mcp/volvaira-mcp.mjs', sha256: mcpSha }, json: '/.well-known/agent-card.json', try: '/docs#mcp' },
        { id: 'api', feature: 'Public API, no key', status: 'live', proof: { endpoints: Object.keys(openapi(cfg).paths).length }, json: '/openapi.json', try: '/docs#api' },
      ],
      stats: st,
    }
  }, 15))
  app.get('/proof.json', guard(async () => {
    const sk = await stake.stats().catch((e) => ({ error: (e as Error).message }))
    const entries = HOUSE.map((h) => spinners.readLog(h.id, 1)[0]).filter(Boolean)
    return {
      chainId: cfg.chainId, rpc: RPC_PUBLIC, explorer: cfg.explorer,
      token: cfg.tokenAddress ? { address: cfg.tokenAddress, link: `${cfg.explorer}/token/${cfg.tokenAddress}` } : null, ca: cfg.tokenAddress,
      contracts: cfg.stakeAddress ? [{ name: 'VairaStake', address: cfg.stakeAddress, blockscout: `${cfg.explorer}/address/${cfg.stakeAddress}`, sourcify: `https://sourcify.dev/server/repo-ui/${cfg.chainId}/${cfg.stakeAddress}` }] : [],
      stake: sk,
      feeds: SYMBOLS.map((s) => ({ id: s.id, feed: s.feed, name: s.feedName, hours: s.hours, link: `${cfg.explorer}/address/${s.feed}` })),
      latestDecisions: entries.map((e) => ({ ...e, check: e.roundId ? `cast call ${e.feed} "getRoundData(uint80)(uint80,int256,uint256,uint256,uint80)" ${e.roundId} --rpc-url ${RPC_PUBLIC}` : null })),
      notSaid: [
        'No real option is bought or sold. Spinners are paper only; premiums are a Black-Scholes model, not quotes.',
        'A Rim test is a replay of past Chainlink rounds, not a forecast.',
        'Staker ETH is sent by hand from creator fees (target 10%). No fixed amount, no schedule, no return is promised.',
        'VairaStake has had an internal review, not a third-party audit.',
        'ETH funded while less than 1,000,000 $VAIRA is staked waits in a queue; it stays in the contract if total stake never reaches that again. No admin can move it.',
      ],
      method: { paper: PAPER, stake: STAKE_LINE },
    }
  }, 15))

  /* ── MCP ────────────────────────────────────────────────────────── */
  const mcpSource: McpSource = {
    feeds: async () => ({ feeds: await feeds.all() }),
    rimtest: (a) => rimtest(a),
    spinners: async () => ({ house: await houseViews() }),
    compose: (text) => compose(text),
    spinlog: async (id, limit) => { if (!spinners.get(id)) throw new Error('unknown spinner'); return { spinner: id, entries: spinners.readLog(id, limit) } },
    stake: (a) => (a ? stake.of(a) : stake.stats()),
  }
  app.all('/mcp', async (c) => {
    const hit = apiLimit.take(ip(c), c)
    if (!hit.ok) return c.json({ jsonrpc: '2.0', id: null, error: { code: -32000, message: 'rate limited' } }, 429)
    if (c.req.method !== 'POST') return c.json({ jsonrpc: '2.0', id: null, error: { code: -32000, message: 'stateless server: POST only' } }, 405)
    const server = createMcpServer(mcpSource)
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
    await server.connect(transport)
    try { return await transport.handleRequest(c.req.raw) } finally { void server.close() }
  })
  app.get('/mcp/volvaira-mcp.mjs', async (c) => {
    try { return c.body(await readFile(new URL('../dist/volvaira-mcp.mjs', import.meta.url)), 200, { 'content-type': 'text/javascript; charset=utf-8', 'content-disposition': 'attachment; filename="volvaira-mcp.mjs"' }) } catch { return c.json({ error: 'not_built' }, 404) }
  })
  app.get('/mcp/volvaira-mcp.mjs.sha256', async (c) => {
    try { return c.text(await readFile(new URL('../dist/volvaira-mcp.mjs.sha256', import.meta.url), 'utf8')) } catch { return c.json({ error: 'not_built' }, 404) }
  })

  /* ── meta ───────────────────────────────────────────────────────── */
  app.get('/openapi.json', (c) => c.json(openapi(cfg)))
  app.get('/llms.txt', (c) => c.text(llmsTxt(cfg)))
  app.get('/.well-known/agent-card.json', (c) => c.json(agentCard(cfg)))
  app.notFound((c) => c.json({ error: 'not_found' }, 404))
  return app
}
