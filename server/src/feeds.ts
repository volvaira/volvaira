// Live feed readings (latestRoundData for every listed Chainlink feed in one multicall) and the Rim test runner.
import { getAddress, type PublicClient } from 'viem'
import { AGGREGATOR } from './abi.ts'
import { MULTICALL3 } from './chain.ts'
import { isPaused, pauseReason } from './session.ts'
import { SYMBOLS, symbolById, type Rounds, type SymbolInfo } from './rounds.ts'
import { parseRules, replay, volAt, type Rules, type Series } from './wheel.ts'
import type { Config } from './config.ts'

export interface FeedReading {
  id: string; symbol: string; name: string; token: string; hours: '24/5' | '24/7'
  feed: string; feedName: string; price: number; roundId: string; updatedAt: string; ageSec: number
  paused: boolean; pauseReason: string | null; vol20d: number | null; historyFrom: string | null; rounds: number | null
  link: string
}

const iso = (sec: number) => new Date(sec * 1000).toISOString()

export function seriesFor(sym: SymbolInfo, points: Series['points']): Series {
  return { id: sym.id, feed: sym.feed, hours: sym.hours, points }
}

export function createFeeds(d: { cfg: Config; pub: PublicClient; rounds: Rounds; now?: () => number }) {
  const now = d.now || Date.now
  let cache: { at: number; v: FeedReading[] } | null = null
  let inflight: Promise<FeedReading[]> | null = null

  async function load(): Promise<FeedReading[]> {
    const res = await d.pub.multicall({ allowFailure: true, multicallAddress: MULTICALL3, contracts: SYMBOLS.map((s) => ({ address: getAddress(s.feed), abi: AGGREGATOR, functionName: 'latestRoundData' as const })) })
    const t = now()
    const out: FeedReading[] = []
    SYMBOLS.forEach((s, i) => {
      const r = res[i]
      if (r.status !== 'success') return
      const [rid, answer, , updatedAt] = r.result as readonly [bigint, bigint, bigint, bigint, bigint]
      if (answer <= 0n) return
      const h = d.rounds.cached(s.feed)
      const vol = h && h.points.length ? volAt(seriesFor(s, h.points), Math.floor(t / 1000), 20) : null
      out.push({
        id: s.id, symbol: s.symbol, name: s.name, token: s.token, hours: s.hours, feed: s.feed, feedName: s.feedName,
        price: Number(answer) / 10 ** s.decimals, roundId: rid.toString(), updatedAt: iso(Number(updatedAt)),
        ageSec: Math.max(0, Math.round(t / 1000 - Number(updatedAt))),
        paused: isPaused(s.hours, t), pauseReason: s.hours === '24/5' ? pauseReason(t) : null,
        vol20d: vol == null ? null : Math.round(vol * 1e4) / 1e4,
        historyFrom: h && h.points.length ? iso(h.points[0].t) : null, rounds: h ? h.points.length : null,
        link: `${d.cfg.explorer}/address/${s.feed}`,
      })
    })
    return out
  }

  async function all(): Promise<FeedReading[]> {
    if (cache && now() - cache.at < d.cfg.cacheMs) return cache.v
    if (!inflight) inflight = load().then((v) => { cache = { at: now(), v }; return v }).finally(() => { inflight = null })
    return inflight
  }

  return { all }
}
export type Feeds = ReturnType<typeof createFeeds>

export class InputError extends Error { errors: string[]; constructor(errors: string[]) { super(errors.join('; ')); this.errors = errors } }

export interface RimtestInput { symbol: string; rules?: unknown; days?: unknown; end?: unknown }

/** Rim test: replay the rules hourly over real Chainlink rounds. Same input (with `end`) → same output. */
export async function runRimtest(rounds: Rounds, input: RimtestInput, nowMs: number = Date.now()) {
  const sym = symbolById(input?.symbol)
  const errors: string[] = []
  if (!sym) errors.push(`symbol must be one of: ${SYMBOLS.map((s) => s.id).join(', ')}`)
  const pr = parseRules(input?.rules)
  if (!pr.ok) errors.push(...pr.errors)
  const days = input?.days == null ? 30 : Number(input.days)
  if (!Number.isInteger(days) || days < 3 || days > 180) errors.push('days must be an integer from 3 to 180')
  if (errors.length || !sym || !pr.ok) throw new InputError(errors)
  const rules: Rules = pr.rules
  const h = await rounds.history(sym.feed, sym.decimals)
  if (!h.points.length) throw new InputError(['no feed history'])
  const latest = h.points[h.points.length - 1]
  const lastHour = Math.floor(latest.t / 3600) * 3600
  let end = lastHour
  if (input?.end != null && input.end !== '') {
    const e = typeof input.end === 'number' ? input.end : Math.floor(Date.parse(String(input.end)) / 1000)
    if (!Number.isFinite(e)) throw new InputError(['end must be an ISO time or unix seconds'])
    end = Math.min(lastHour, Math.floor(e / 3600) * 3600)
  }
  end = Math.min(end, Math.floor(nowMs / 1000 / 3600) * 3600)
  const start = end - days * 86_400
  const first = h.points[0].t
  if (start < first) throw new InputError([`${sym.id} feed history starts ${iso(first)}; choose at most ${Math.floor((end - first) / 86_400)} days`])
  const series = seriesFor(sym, h.points)
  const r = replay(series, rules, start, end)
  if (!r) throw new InputError(['no feed round before the start'])
  const used = h.points.filter((p) => p.t <= end)
  return {
    kind: 'rimtest',
    paper: true,
    model: 'synthetic European options, Black-Scholes with r = 0, realized volatility from daily samples of the Chainlink feed',
    symbol: sym.id, ticker: sym.symbol, name: sym.name, feed: sym.feed, feedName: sym.feedName, hours: sym.hours,
    rules, days, start: iso(start), end: iso(end), ticks: r.ticks,
    asOf: { roundId: used[used.length - 1].roundId, updatedAt: iso(used[used.length - 1].t), roundsInWindow: used.filter((p) => p.t >= start).length },
    summary: r.summary,
    curve: r.curve,
    decisions: r.decisions,
    verify: `cast call ${sym.feed} "getRoundData(uint80)(uint80,int256,uint256,uint256,uint80)" <roundId> --rpc-url https://robinhood-rpc.publicnode.com`,
    rerun: { symbol: sym.id, rules, days, end: iso(end) },
  }
}
