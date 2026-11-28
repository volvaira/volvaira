// Chainlink feed history: walk back getRoundData from the latest round to round 1 of the current phase,
// batched through Multicall3 (eth_call at the latest block; no archive node or getLogs needed), cached to disk
// per feed and topped up with only the new rounds afterwards.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { getAddress, type Address, type PublicClient } from 'viem'
import { AGGREGATOR } from './abi.ts'
import { MULTICALL3 } from './chain.ts'
import type { Point } from './bs.ts'
import symbolsFile from '../symbols.json' with { type: 'json' }

export interface SymbolInfo { id: string; symbol: string; name: string; token: string; feed: string; feedName: string; hours: '24/5' | '24/7'; decimals: number }
export const SYMBOLS: SymbolInfo[] = (symbolsFile as { symbols: SymbolInfo[] }).symbols
export const symbolById = (id: string) => SYMBOLS.find((s) => s.id.toLowerCase() === String(id || '').toLowerCase()) ?? null

export interface FeedHistory { feed: string; phase: number; lastAggRound: number; points: Point[]; refreshedAt: number }

const BATCH = 800
const PHASE_SHIFT = 64n

export function proxyRoundId(phase: number, aggRound: number): bigint {
  return (BigInt(phase) << PHASE_SHIFT) | BigInt(aggRound)
}

export function createRounds(d: { pub: PublicClient; dataDir: string; maxAgeMs: number; now?: () => number; log?: (m: string) => void }) {
  const now = d.now || Date.now
  const log = d.log || (() => {})
  const dir = join(d.dataDir, 'rounds')
  mkdirSync(dir, { recursive: true })
  const mem = new Map<string, FeedHistory>()
  const inflight = new Map<string, Promise<FeedHistory>>()

  const file = (feed: string) => join(dir, `${feed.toLowerCase()}.json`)

  function loadDisk(feed: string): FeedHistory | null {
    const f = file(feed)
    if (!existsSync(f)) return null
    try {
      const j = JSON.parse(readFileSync(f, 'utf8')) as { feed: string; phase: number; lastAggRound: number; rows: [number, number, number][]; refreshedAt: number }
      return { feed: j.feed, phase: j.phase, lastAggRound: j.lastAggRound, refreshedAt: j.refreshedAt, points: j.rows.map(([agg, price, t]) => ({ t, price, roundId: proxyRoundId(j.phase, agg).toString() })) }
    } catch { return null }
  }

  function saveDisk(h: FeedHistory) {
    const rows = h.points.map((p) => [Number(BigInt(p.roundId) & ((1n << PHASE_SHIFT) - 1n)), p.price, p.t])
    const tmp = `${file(h.feed)}.tmp`
    writeFileSync(tmp, JSON.stringify({ feed: h.feed, phase: h.phase, lastAggRound: h.lastAggRound, refreshedAt: h.refreshedAt, rows }))
    renameSync(tmp, file(h.feed))
  }

  async function fetchRange(feed: Address, phase: number, from: number, to: number, decimals: number): Promise<Point[]> {
    const out: Point[] = []
    for (let hi = to; hi >= from; hi -= BATCH) {
      const lo = Math.max(from, hi - BATCH + 1)
      const ids: bigint[] = []
      for (let r = lo; r <= hi; r++) ids.push(proxyRoundId(phase, r))
      const res = await d.pub.multicall({ allowFailure: true, multicallAddress: MULTICALL3, contracts: ids.map((id) => ({ address: feed, abi: AGGREGATOR, functionName: 'getRoundData' as const, args: [id] })) })
      res.forEach((x, k) => {
        if (x.status !== 'success') return
        const [rid, answer, , updatedAt] = x.result as readonly [bigint, bigint, bigint, bigint, bigint]
        if (answer <= 0n || updatedAt === 0n) return
        out.push({ t: Number(updatedAt), price: Number(answer) / 10 ** decimals, roundId: (rid || ids[k]).toString() })
      })
    }
    return out
  }

  async function refresh(feedIn: string, decimals = 8): Promise<FeedHistory> {
    const feed = getAddress(feedIn)
    const prev = mem.get(feed) ?? loadDisk(feed)
    const [latest, phaseRaw] = await Promise.all([
      d.pub.readContract({ address: feed, abi: AGGREGATOR, functionName: 'latestRoundData' }),
      d.pub.readContract({ address: feed, abi: AGGREGATOR, functionName: 'phaseId' }),
    ])
    const phase = Number(phaseRaw)
    const lastAgg = Number(latest[0] & ((1n << PHASE_SHIFT) - 1n))
    let h: FeedHistory
    if (prev && prev.phase === phase && prev.lastAggRound <= lastAgg) {
      const fresh = prev.lastAggRound < lastAgg ? await fetchRange(feed, phase, prev.lastAggRound + 1, lastAgg, decimals) : []
      h = { feed, phase, lastAggRound: lastAgg, refreshedAt: now(), points: [...prev.points, ...fresh] }
    } else {
      const t0 = now()
      const pts = await fetchRange(feed, phase, 1, lastAgg, decimals)
      h = { feed, phase, lastAggRound: lastAgg, refreshedAt: now(), points: pts }
      log(`history ${feed}: ${pts.length} rounds (phase ${phase}) in ${now() - t0} ms`)
    }
    h.points.sort((a, b) => a.t - b.t || (BigInt(a.roundId) < BigInt(b.roundId) ? -1 : 1))
    mem.set(feed, h)
    saveDisk(h)
    return h
  }

  /** History for a feed, refreshed when older than maxAgeMs. Concurrent callers share one refresh. */
  async function history(feedIn: string, decimals = 8): Promise<FeedHistory> {
    const feed = getAddress(feedIn)
    const cur = mem.get(feed) ?? loadDisk(feed)
    if (cur && !mem.has(feed)) mem.set(feed, cur)
    if (cur && now() - cur.refreshedAt < d.maxAgeMs) return cur
    let p = inflight.get(feed)
    if (!p) {
      p = refresh(feed, decimals).finally(() => inflight.delete(feed))
      inflight.set(feed, p)
    }
    try { return await p } catch (e) { if (cur) return cur; throw e }
  }

  /** Cached history without any network call (null when never loaded). */
  function cached(feedIn: string): FeedHistory | null {
    const feed = getAddress(feedIn)
    const cur = mem.get(feed) ?? loadDisk(feed)
    if (cur && !mem.has(feed)) mem.set(feed, cur)
    return cur
  }

  return { history, cached, refresh }
}
export type Rounds = ReturnType<typeof createRounds>
