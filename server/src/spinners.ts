// Spinners: paper wheel agents that tick once an hour on live Chainlink data and append every decision to a
// Spin log (JSONL on disk, one file per spinner). House spinners are fixed presets; anyone can launch a paper
// spinner from the Spin desk (no login, rate-limited). Paper only: nothing is ever traded.
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { symbolById, type Rounds, type SymbolInfo } from './rounds.ts'
import { seriesFor } from './feeds.ts'
import { equityAt, newState, phaseOf, step, type Decision, type Rules, type State } from './wheel.ts'
import type { Ai } from './ai.ts'

export interface SpinnerRecord {
  id: string
  name: string
  kind: 'house' | 'paper'
  symbol: string
  rules: Rules
  note?: string
  createdAt: string
  lastTick: string | null
  ticks: number
  seq: number
  state: State
}

/** reason: the AI explanation when one was written (reasonModel = the model id), else the engine's own note. note: the engine's note, always. */
export interface LogEntry extends Decision { seq: number; spinner: string; symbol: string; ticker: string; hours: string; note?: string; reasonModel?: string | null }

export const HOUSE: { id: string; name: string; symbol: string; rules: Rules; note: string }[] = [
  { id: 'nvda-conservative', name: 'NVDA conservative', symbol: 'NVDA-247', note: 'Wide strikes, weekly tenor, tight breaker. Runs on the 24/7 NVDA feed.',
    rules: { putOtmPct: 8, callOtmPct: 8, tenorDays: 7, sizeUsd: 10_000, breakerPct: 20, volDays: 14 } },
  { id: 'tsla-aggressive', name: 'TSLA aggressive', symbol: 'TSLA-247', note: 'Near strikes, 3-day tenor, loose breaker. Runs on the 24/7 TSLA feed.',
    rules: { putOtmPct: 3, callOtmPct: 3, tenorDays: 3, sizeUsd: 10_000, breakerPct: 35, volDays: 14 } },
  { id: 'spy-steady', name: 'SPY steady', symbol: 'SPY', note: 'Index wheel, two-week tenor. Runs on the 24/5 SPY feed and pauses outside its window.',
    rules: { putOtmPct: 3, callOtmPct: 3, tenorDays: 14, sizeUsd: 10_000, breakerPct: 15, volDays: 30 } },
]

const iso = (ms: number) => new Date(ms).toISOString()
const r2 = (x: number) => Math.round(x * 100) / 100

export function createSpinners(d: { dataDir: string; rounds: Rounds; ai?: Ai | null; now?: () => number; log?: (m: string) => void }) {
  const now = d.now || Date.now
  const log = d.log || (() => {})
  const sdir = join(d.dataDir, 'spinners')
  const ldir = join(d.dataDir, 'spinlog')
  mkdirSync(sdir, { recursive: true })
  const rdir = join(d.dataDir, 'reasons')
  mkdirSync(ldir, { recursive: true })
  mkdirSync(rdir, { recursive: true })
  const all = new Map<string, SpinnerRecord>()

  const save = (r: SpinnerRecord) => {
    const f = join(sdir, `${r.id}.json`)
    writeFileSync(`${f}.tmp`, JSON.stringify(r))
    renameSync(`${f}.tmp`, f)
  }

  for (const f of readdirSync(sdir)) {
    if (!f.endsWith('.json')) continue
    try { const r = JSON.parse(readFileSync(join(sdir, f), 'utf8')) as SpinnerRecord; all.set(r.id, r) } catch { /* skip broken file */ }
  }
  for (const h of HOUSE) {
    if (all.has(h.id)) continue
    const r: SpinnerRecord = { id: h.id, name: h.name, kind: 'house', symbol: h.symbol, rules: h.rules, note: h.note, createdAt: iso(now()), lastTick: null, ticks: 0, seq: 0, state: newState(h.rules.sizeUsd) }
    all.set(r.id, r)
    save(r)
  }

  async function append(r: SpinnerRecord, sym: SymbolInfo, ds: Decision[]) {
    if (!ds.length) return
    const entries: LogEntry[] = ds.map((x) => ({ seq: ++r.seq, spinner: r.id, symbol: sym.id, ticker: sym.symbol, hours: sym.hours, ...x, note: x.reason, reasonModel: null }))
    // House spinners: an AI explanation written right after the tick from the logged numbers (when AI is on).
    if (r.kind === 'house' && d.ai?.active) {
      for (const e of entries) {
        try { const g = await d.ai.reason(e as unknown as Record<string, unknown>, { rules: r.rules, ticker: sym.symbol, hours: sym.hours }); e.reason = g.text; e.reasonModel = g.model } catch (err) { log(`reason ${r.id}#${e.seq}: ${(err as Error).message}`) }
      }
    }
    appendFileSync(join(ldir, `${r.id}.jsonl`), entries.map((e) => JSON.stringify(e)).join('\n') + '\n')
  }

  const reasonsFile = (id: string) => join(rdir, `${id}.json`)
  const readReasons = (id: string): Record<string, { reason: string; reasonModel: string }> => { try { return JSON.parse(readFileSync(reasonsFile(id), 'utf8')) } catch { return {} } }

  /** On-demand AI reason for one entry of a paper spinner (cached; house entries carry theirs inline). */
  async function explain(id: string, seq: number) {
    const r = all.get(id)
    if (!r) return null
    const e = readLog(id, 100_000).find((x) => x.seq === seq)
    if (!e) return null
    if (e.reasonModel) return { spinner: id, seq, reason: e.reason, reasonModel: e.reasonModel, cached: true }
    if (!d.ai) throw new Error('AI is off')
    const sym = symbolById(r.symbol)!
    const g = await d.ai.reason({ ...e, reason: e.note ?? e.reason } as unknown as Record<string, unknown>, { rules: r.rules, ticker: sym.symbol, hours: sym.hours })
    const cache = readReasons(id)
    cache[String(seq)] = { reason: g.text, reasonModel: g.model }
    writeFileSync(reasonsFile(id), JSON.stringify(cache))
    return { spinner: id, seq, reason: g.text, reasonModel: g.model, cached: false }
  }

  /** One live tick for one spinner at the current time. */
  async function tickOne(r: SpinnerRecord): Promise<Decision[]> {
    const sym = symbolById(r.symbol)
    if (!sym) return []
    const h = await d.rounds.history(sym.feed, sym.decimals)
    const t = Math.floor(now() / 1000)
    const ds = step(r.state, seriesFor(sym, h.points), t, r.rules)
    r.ticks++
    r.lastTick = iso(t * 1000)
    await append(r, sym, ds)
    save(r)
    return ds
  }

  const hourKey = (ms: number) => Math.floor(ms / 3_600_000)

  /** Tick every spinner that has not ticked in the current hour. */
  async function tickDue(): Promise<number> {
    const hk = hourKey(now())
    let n = 0
    for (const r of all.values()) {
      if (r.lastTick && hourKey(Date.parse(r.lastTick)) >= hk) continue
      try { const ds = await tickOne(r); n++; if (ds.length) log(`spin ${r.id}: ${ds.map((x) => x.action).join(', ')}`) } catch (e) { log(`spin ${r.id} error: ${(e as Error).message}`) }
    }
    return n
  }

  let timer: NodeJS.Timeout | null = null
  function start() {
    const run = () => { tickDue().catch(() => {}) }
    run()
    timer = setInterval(run, 60_000)
    timer.unref?.()
  }
  function stop() { if (timer) clearInterval(timer); timer = null }

  function readLog(id: string, limit = 50, before?: number): LogEntry[] {
    const f = join(ldir, `${id}.jsonl`)
    if (!existsSync(f)) return []
    const lines = readFileSync(f, 'utf8').split('\n').filter(Boolean)
    const cache = existsSync(reasonsFile(id)) ? readReasons(id) : null
    const out: LogEntry[] = []
    for (let i = lines.length - 1; i >= 0 && out.length < limit; i--) {
      try {
        const e = JSON.parse(lines[i]) as LogEntry
        if (e.note == null) e.note = e.reason
        if (e.reasonModel === undefined) e.reasonModel = null
        const c = cache?.[String(e.seq)]
        if (c && !e.reasonModel) { e.reason = c.reason; e.reasonModel = c.reasonModel }
        if (before == null || e.seq < before) out.push(e)
      } catch { /* skip */ }
    }
    return out
  }

  /** Latest entries across all house spinners, newest first. */
  function houseLog(limit = 30): LogEntry[] {
    return HOUSE.flatMap((h) => readLog(h.id, limit)).sort((a, b) => b.t - a.t || b.seq - a.seq).slice(0, limit)
  }

  async function view(r: SpinnerRecord, priceOf?: (sym: SymbolInfo) => Promise<number | null>) {
    const sym = symbolById(r.symbol)
    const price = sym && priceOf ? await priceOf(sym).catch(() => null) : null
    const t = Math.floor(now() / 1000)
    const eq = price != null ? equityAt(r.state, price, t) : null
    const o = r.state.option
    return {
      id: r.id, name: r.name, kind: r.kind, symbol: r.symbol, ticker: sym?.symbol ?? null, hours: sym?.hours ?? null, feed: sym?.feed ?? null,
      rules: r.rules, note: r.note ?? null, createdAt: r.createdAt, lastTick: r.lastTick, ticks: r.ticks, decisions: r.seq,
      status: r.state.stopped ? 'stopped by breaker' : 'running', phase: phaseOf(r.state),
      cash: r2(r.state.cash), shares: Math.round(r.state.shares * 1e6) / 1e6, costBasis: r.state.costBasis == null ? null : r2(r.state.costBasis),
      openOption: o ? { kind: o.kind, strike: r2(o.strike), qty: Math.round(o.qty * 1e6) / 1e6, premium: Math.round(o.premium * 1e4) / 1e4, expiry: iso(o.expiry * 1000), vol: Math.round(o.vol * 1e4) / 1e4 } : null,
      markPrice: price, equity: eq == null ? null : r2(eq), pnl: eq == null ? null : r2(eq - r.state.size), pnlPct: eq == null ? null : r2((eq / r.state.size - 1) * 100),
      premiumsCollected: r2(r.state.premiums), assignments: r.state.assignments, calledAway: r.state.calledAway, expiredWorthless: r.state.expired,
      maxDrawdownPct: r2(r.state.maxDrawdown),
      lastDecision: readLog(r.id, 1)[0] ?? null,
      log: `/api/spinlog?spinner=${r.id}`,
    }
  }

  function create(input: { symbol: string; rules: Rules; name?: string }): SpinnerRecord {
    const id = `p-${randomBytes(5).toString('hex')}`
    const name = String(input.name || '').replace(/[^\w .\-+%/]/g, '').trim().slice(0, 40) || `Paper ${input.symbol}`
    const r: SpinnerRecord = { id, name, kind: 'paper', symbol: input.symbol, rules: input.rules, createdAt: iso(now()), lastTick: null, ticks: 0, seq: 0, state: newState(input.rules.sizeUsd) }
    all.set(id, r)
    save(r)
    return r
  }

  function counts() {
    let house = 0, paper = 0, entries = 0
    for (const r of all.values()) { if (r.kind === 'house') house++; else paper++; entries += r.seq }
    return { house, paper, entries }
  }

  return { all, get: (id: string) => all.get(id) ?? null, explain, tickOne, tickDue, start, stop, readLog, houseLog, view, create, counts }
}
export type Spinners = ReturnType<typeof createSpinners>
