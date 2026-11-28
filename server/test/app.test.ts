import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createPublicClient, http, type PublicClient } from 'viem'
import { loadConfig } from '../src/config.ts'
import { createRounds, symbolById } from '../src/rounds.ts'
import { createFeeds } from '../src/feeds.ts'
import { createSpinners } from '../src/spinners.ts'
import { createStake } from '../src/stake.ts'
import { createApp } from '../src/app.ts'
import { createAi } from '../src/ai.ts'

// No network: the RPC points at a closed port; feed history comes from a preloaded disk cache.
const dir = mkdtempSync(join(tmpdir(), 'volvaira-'))
after(() => rmSync(dir, { recursive: true, force: true }))
const NOW = Date.parse('2026-11-25T15:00:00Z') // a Wednesday, 24/5 window open
const sym = symbolById('SPY')!
mkdirSync(join(dir, 'rounds'), { recursive: true })
const rows: [number, number, number][] = []
for (let i = 0; i < 24 * 80; i++) rows.push([i + 1, 700 + 20 * Math.sin(i / 30), Math.floor(NOW / 1000) - (24 * 80 - i) * 3600])
writeFileSync(join(dir, 'rounds', `${sym.feed.toLowerCase()}.json`), JSON.stringify({ feed: sym.feed, phase: 1, lastAggRound: rows.length, refreshedAt: NOW, rows }))

const cfg = loadConfig({ RPC_URL: 'http://127.0.0.1:9', DATA_DIR: dir, CACHE_MS: '0', RATE_SPINNERS_PER_HOUR: '2' })
const pub = createPublicClient({ transport: http('http://127.0.0.1:9', { retryCount: 0, timeout: 500 }) }) as PublicClient
const now = () => NOW
const rounds = createRounds({ pub, dataDir: dir, maxAgeMs: 1e12, now })
const feeds = createFeeds({ cfg, pub, rounds, now })
const spinners = createSpinners({ dataDir: dir, rounds, now })
const stake = createStake({ cfg, pub, now })
const ai = createAi({ apiKey: null, model: 'test/model', dailyCap: 5, dataDir: dir }, undefined, now)
const app = createApp({ cfg, feeds, rounds, spinners, stake, ai, now })
const req = async (p: string, body?: unknown) => {
  const r = await app.request(p, body === undefined ? undefined : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const text = await r.text()
  let j: Record<string, unknown> = {}
  try { j = JSON.parse(text) } catch { /* text */ }
  return { status: r.status, body: j, text }
}

test('stake before deployment answers honestly, no team wallet fields', async () => {
  const r = await req('/api/stake')
  assert.equal(r.status, 200)
  assert.equal(r.body.deployed, false)
  assert.match(String(r.body.message), /about one hour after launch/)
  assert.doesNotMatch(r.text, /\bops\b|deployer|team wallet/i)
  const u = await req('/api/stake/0x000000000000000000000000000000000000dEaD')
  assert.equal(u.body.deployed, false)
  assert.equal((await req('/api/stake/nope')).status, 400)
})

test('rim test over cached Chainlink rounds: validated, deterministic, every decision has a roundId', async () => {
  assert.equal((await req('/api/rimtest', { symbol: 'NOPE' })).status, 400)
  assert.equal((await req('/api/rimtest', { symbol: 'SPY', rules: { tenorDays: 999 } })).status, 400)
  const body = { symbol: 'SPY', days: 30, rules: { putOtmPct: 2, callOtmPct: 2, tenorDays: 5, volDays: 20 } }
  const a = await req('/api/rimtest', body), b = await req('/api/rimtest', body)
  assert.equal(a.status, 200)
  assert.equal(a.text, b.text)
  const ds = a.body.decisions as { roundId: string; feed: string; action: string }[]
  assert.ok(ds.some((d) => d.action === 'sell_put'))
  assert.ok(ds.every((d) => d.roundId && d.feed === sym.feed))
  const sum = a.body.summary as { cash: { equity: number } }
  assert.equal(sum.cash.equity, 10_000)
  assert.equal((await req('/api/rimtest', { symbol: 'SPY', days: 170 })).status, 400) // longer than history
})

test('paper spinner: created without login, ticks once, logs with feed + roundId, rate-limited', async () => {
  const r = await req('/api/spinners', { symbol: 'SPY', name: 'mine <b>', rules: { putOtmPct: 4 } })
  assert.equal(r.status, 201)
  const sp = r.body.spinner as { id: string; name: string; ticks: number; phase: string }
  assert.equal(sp.ticks, 1)
  assert.equal(sp.name, 'mine b')
  const log = await req(`/api/spinlog?spinner=${sp.id}`)
  const e = (log.body.entries as { action: string; roundId: string; feed: string }[])[0]
  assert.equal(e.action, 'sell_put')
  assert.ok(e.roundId && e.feed === sym.feed)
  await req('/api/spinners', { symbol: 'SPY' })
  assert.equal((await req('/api/spinners', { symbol: 'SPY' })).status, 429)
  assert.equal((await req('/api/spinlog?spinner=nope')).status, 404)
})

test('meta documents', async () => {
  for (const p of ['/health', '/openapi.json', '/llms.txt', '/.well-known/agent-card.json']) assert.equal((await req(p)).status, 200, p)
  const l = await req('/llms.txt')
  assert.match(l.text, /Paper only/)
  assert.doesNotMatch(l.text, new RegExp('\\b' + 'W' + 'IB' + '\\b|real trades', 'i'))
})

test('AI off without a key: honest 503, everything else unaffected', async () => {
  const r = await req('/api/compose', { text: 'wheel SPY weekly' })
  assert.equal(r.status, 503)
  assert.match(String(r.body.message), /AI is off/)
  assert.equal((await req('/api/compose', { text: 'x'.repeat(401) })).status, 400)
  const s = await req('/api/ai')
  assert.equal(s.body.active, false)
  assert.equal((await req('/api/stats')).status, 200)
})
