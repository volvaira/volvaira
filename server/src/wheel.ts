// The wheel engine (pure, deterministic). Paper only: options are synthetic, premiums are Black-Scholes (r = 0)
// with realized volatility from the Chainlink feed history. No order is ever placed anywhere.
//
//   CASH ──sell put──▶ SHORT_PUT ──expiry, settle < strike──▶ SHARES (assigned) ──sell call──▶ SHORT_CALL
//     ▲                   │ settle >= strike: expired, keep premium               │ settle > strike: called away
//     └───────────────────┴───────────────────────────────────────────────────────┘ (back to CASH)
//
// Rules: put strike % below spot, call strike % above spot, tenor in days, size (starting notional USD, all cash
// secured), breaker (max drawdown % from the equity peak: the spinner stops selling new options), vol window days.
// Expiry settles at the first feed round whose updatedAt is at or after the expiry time.
// While a 24/5 feed is paused (outside its window), or its last round is older than STALE_SEC, no new option is sold.
import { bsPrice, indexAt, indexAtOrAfter, realizedVol, YEAR_SEC, type Point } from './bs.ts'
import { isPaused, pauseReason } from './session.ts'

export interface Rules {
  putOtmPct: number
  callOtmPct: number
  tenorDays: number
  sizeUsd: number
  breakerPct: number
  volDays: number
}

export const RULE_LIMITS: Record<keyof Rules, { min: number; max: number; def: number; label: string }> = {
  putOtmPct: { min: 0, max: 50, def: 5, label: 'Put strike, % below spot' },
  callOtmPct: { min: 0, max: 50, def: 5, label: 'Call strike, % above spot' },
  tenorDays: { min: 1, max: 60, def: 7, label: 'Tenor, days' },
  sizeUsd: { min: 100, max: 10_000_000, def: 10_000, label: 'Size, notional USD (cash secured)' },
  breakerPct: { min: 1, max: 90, def: 20, label: 'Breaker, max drawdown %' },
  volDays: { min: 5, max: 120, def: 20, label: 'Volatility window, days' },
}

/** Validate and clamp-free check of user rules. Returns the rules or a list of errors. */
export function parseRules(input: unknown): { ok: true; rules: Rules } | { ok: false; errors: string[] } {
  const src = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
  const errors: string[] = []
  const out = {} as Rules
  for (const k of Object.keys(RULE_LIMITS) as (keyof Rules)[]) {
    const lim = RULE_LIMITS[k]
    const v = src[k] == null || src[k] === '' ? lim.def : Number(src[k])
    if (!Number.isFinite(v) || v < lim.min || v > lim.max) errors.push(`${k} must be a number from ${lim.min} to ${lim.max}`)
    else out[k] = k === 'tenorDays' || k === 'volDays' ? Math.round(v) : v
  }
  return errors.length ? { ok: false, errors } : { ok: true, rules: out }
}

export const STALE_SEC = 36 * 3600

export interface Series { id: string; feed: string; hours: '24/5' | '24/7'; points: Point[] }

export interface Option {
  kind: 'put' | 'call'
  strike: number
  qty: number
  premium: number // per share, USD
  openedAt: number
  expiry: number
  vol: number
}

export interface State {
  size: number
  cash: number
  shares: number
  costBasis: number | null
  option: Option | null
  peak: number
  stopped: boolean
  lastSkip: string | null
  premiums: number
  assignments: number
  calledAway: number
  expired: number
  maxDrawdown: number
}

export type Action = 'sell_put' | 'sell_call' | 'assigned' | 'expired' | 'called_away' | 'skip' | 'breaker'

export interface Decision {
  t: number
  at: string
  action: Action
  phase: Phase
  feed: string
  roundId: string | null
  roundAt: string | null
  price: number | null
  strike?: number
  premium?: number
  premiumTotal?: number
  qty?: number
  vol?: number
  expiry?: string
  reason: string
  cash: number
  shares: number
  equity: number | null
}

export type Phase = 'CASH' | 'SHORT_PUT' | 'SHARES' | 'SHORT_CALL'

export function phaseOf(s: State): Phase {
  if (s.option) return s.option.kind === 'put' ? 'SHORT_PUT' : 'SHORT_CALL'
  return s.shares > 1e-12 ? 'SHARES' : 'CASH'
}

export function newState(sizeUsd: number): State {
  return { size: sizeUsd, cash: sizeUsd, shares: 0, costBasis: null, option: null, peak: sizeUsd, stopped: false, lastSkip: null, premiums: 0, assignments: 0, calledAway: 0, expired: 0, maxDrawdown: 0 }
}

const iso = (sec: number) => new Date(sec * 1000).toISOString()
const r2 = (x: number) => Math.round(x * 100) / 100
const r4 = (x: number) => Math.round(x * 1e4) / 1e4
const r6 = (x: number) => Math.round(x * 1e6) / 1e6

export function volAt(series: Series, t: number, days: number): number | null {
  const keep = series.hours === '24/5' ? (ts: number) => !isPaused('24/5', ts * 1000) : () => true
  return realizedVol(series.points, t, days, keep, series.hours === '24/5' ? 252 : 365)
}

/** Mark-to-model equity: cash + shares at the feed price − the short option at Black-Scholes (vol fixed at entry). */
export function equityAt(s: State, price: number, t: number): number {
  let eq = s.cash + s.shares * price
  if (s.option) {
    const years = Math.max(0, s.option.expiry - t) / YEAR_SEC
    eq -= bsPrice(s.option.kind, price, s.option.strike, years, s.option.vol) * s.option.qty
  }
  return eq
}

/**
 * Advance the spinner to time t (seconds). Mutates `s`, returns the decisions taken at t (possibly none).
 * Only feed rounds with updatedAt <= t are used, so a replay and a live tick at the same t decide the same way.
 */
export function step(s: State, series: Series, t: number, rules: Rules): Decision[] {
  const out: Decision[] = []
  const i = indexAt(series.points, t)
  if (i < 0) return out
  const p = series.points[i]
  const mk = (action: Action, pt: Point | null, reason: string, extra: Partial<Decision> = {}): Decision => {
    const d: Decision = {
      t, at: iso(t), action, phase: phaseOf(s), feed: series.feed,
      roundId: pt ? pt.roundId : null, roundAt: pt ? iso(pt.t) : null, price: pt ? pt.price : null,
      ...extra, reason, cash: r2(s.cash), shares: r6(s.shares), equity: r2(equityAt(s, p.price, t)),
    }
    if (action !== 'skip') s.lastSkip = null
    return d
  }

  // 1) expiry: settle at the first round at/after expiry (must already exist at t)
  if (s.option && t >= s.option.expiry) {
    const j = indexAtOrAfter(series.points, s.option.expiry)
    if (j >= 0 && series.points[j].t <= t) {
      const sp = series.points[j]
      const o = s.option
      s.option = null
      if (o.kind === 'put') {
        if (sp.price < o.strike) {
          s.cash -= o.strike * o.qty
          s.shares += o.qty
          s.costBasis = o.strike - o.premium
          s.assignments++
          out.push(mk('assigned', sp, `put settled at ${r4(sp.price)} < strike ${r4(o.strike)}: bought ${r6(o.qty)} shares at the strike`, { strike: r4(o.strike), qty: r6(o.qty) }))
        } else {
          s.expired++
          out.push(mk('expired', sp, `put settled at ${r4(sp.price)} >= strike ${r4(o.strike)}: expired, premium kept`, { strike: r4(o.strike), qty: r6(o.qty) }))
        }
      } else {
        if (sp.price > o.strike) {
          s.cash += o.strike * o.qty
          s.shares = Math.max(0, s.shares - o.qty)
          if (s.shares < 1e-12) { s.shares = 0; s.costBasis = null }
          s.calledAway++
          out.push(mk('called_away', sp, `call settled at ${r4(sp.price)} > strike ${r4(o.strike)}: shares sold at the strike`, { strike: r4(o.strike), qty: r6(o.qty) }))
        } else {
          s.expired++
          out.push(mk('expired', sp, `call settled at ${r4(sp.price)} <= strike ${r4(o.strike)}: expired, shares kept`, { strike: r4(o.strike), qty: r6(o.qty) }))
        }
      }
    }
  }

  // 2) breaker on mark-to-model equity
  const eq = equityAt(s, p.price, t)
  if (eq > s.peak) s.peak = eq
  const dd = s.peak > 0 ? (1 - eq / s.peak) * 100 : 0
  if (dd > s.maxDrawdown) s.maxDrawdown = dd
  if (!s.stopped && dd >= rules.breakerPct) {
    s.stopped = true
    out.push(mk('breaker', p, `drawdown ${r2(dd)}% >= breaker ${rules.breakerPct}%: no new options are sold`))
  }

  // 3) new entry
  if (!s.option && !s.stopped) {
    const skip = (reason: string) => {
      if (s.lastSkip === reason) return
      out.push(mk('skip', p, reason))
      s.lastSkip = reason
    }
    const paused = series.hours === '24/5' ? pauseReason(t * 1000) : null
    if (paused) { skip(paused); return out }
    if (t - p.t > STALE_SEC) { skip(`no feed round in the last ${STALE_SEC / 3600} h`); return out }
    const vol = volAt(series, t, rules.volDays)
    if (vol == null || !(vol > 0)) { skip('not enough feed history for realized volatility'); return out }
    const years = (rules.tenorDays * 86_400) / YEAR_SEC
    const expiry = t + rules.tenorDays * 86_400
    if (s.shares <= 1e-12) {
      const strike = p.price * (1 - rules.putOtmPct / 100)
      const qty = s.cash / strike
      const prem = bsPrice('put', p.price, strike, years, vol)
      if (!(qty > 0) || prem * qty < 0.01) { skip('premium below $0.01'); return out }
      s.cash += prem * qty
      s.premiums += prem * qty
      s.option = { kind: 'put', strike, qty, premium: prem, openedAt: t, expiry, vol }
      out.push(mk('sell_put', p, `sold a ${rules.tenorDays}-day put ${rules.putOtmPct}% below spot, cash secured`, { strike: r4(strike), premium: r4(prem), premiumTotal: r2(prem * qty), qty: r6(qty), vol: r4(vol), expiry: iso(expiry) }))
    } else {
      const strike = p.price * (1 + rules.callOtmPct / 100)
      const qty = s.shares
      const prem = bsPrice('call', p.price, strike, years, vol)
      if (prem * qty < 0.01) { skip('premium below $0.01'); return out }
      s.cash += prem * qty
      s.premiums += prem * qty
      s.option = { kind: 'call', strike, qty, premium: prem, openedAt: t, expiry, vol }
      out.push(mk('sell_call', p, `sold a ${rules.tenorDays}-day covered call ${rules.callOtmPct}% above spot`, { strike: r4(strike), premium: r4(prem), premiumTotal: r2(prem * qty), qty: r6(qty), vol: r4(vol), expiry: iso(expiry) }))
    }
  }
  return out
}

export interface CurvePoint { t: number; at: string; wheel: number; hold: number; cash: number; price: number }

export interface ReplayResult {
  start: number
  end: number
  ticks: number
  decisions: Decision[]
  curve: CurvePoint[]
  state: State
  summary: {
    startPrice: number
    endPrice: number
    wheel: { equity: number; returnPct: number; maxDrawdownPct: number }
    hold: { equity: number; returnPct: number; maxDrawdownPct: number }
    cash: { equity: number; returnPct: number }
    premiumsCollected: number
    sold: { puts: number; calls: number }
    assignments: number
    calledAway: number
    expiredWorthless: number
    skips: number
    breakerHit: boolean
    endPhase: Phase
  }
}

/** Replay hourly from start to end (seconds, aligned to the hour). Deterministic for a given series and inputs. */
export function replay(series: Series, rules: Rules, start: number, end: number, maxCurve = 600): ReplayResult | null {
  const i0 = indexAt(series.points, start)
  if (i0 < 0) return null
  const s = newState(rules.sizeUsd)
  const p0 = series.points[i0].price
  const holdQty = rules.sizeUsd / p0
  const decisions: Decision[] = []
  const full: CurvePoint[] = []
  let holdPeak = rules.sizeUsd, holdDd = 0
  let ticks = 0
  for (let t = start; t <= end; t += 3600) {
    ticks++
    decisions.push(...step(s, series, t, rules))
    const price = series.points[indexAt(series.points, t)].price
    const hold = holdQty * price
    if (hold > holdPeak) holdPeak = hold
    holdDd = Math.max(holdDd, (1 - hold / holdPeak) * 100)
    full.push({ t, at: iso(t), wheel: r2(equityAt(s, price, t)), hold: r2(hold), cash: rules.sizeUsd, price: r4(price) })
  }
  const every = Math.max(1, Math.ceil(full.length / maxCurve))
  const curve = full.filter((_, k) => k % every === 0 || k === full.length - 1)
  const last = full[full.length - 1]
  const pct = (x: number) => r2((x / rules.sizeUsd - 1) * 100)
  return {
    start, end, ticks, decisions, curve, state: s,
    summary: {
      startPrice: r4(p0), endPrice: last.price,
      wheel: { equity: last.wheel, returnPct: pct(last.wheel), maxDrawdownPct: r2(s.maxDrawdown) },
      hold: { equity: last.hold, returnPct: pct(last.hold), maxDrawdownPct: r2(holdDd) },
      cash: { equity: rules.sizeUsd, returnPct: 0 },
      premiumsCollected: r2(s.premiums),
      sold: { puts: decisions.filter((d) => d.action === 'sell_put').length, calls: decisions.filter((d) => d.action === 'sell_call').length },
      assignments: s.assignments, calledAway: s.calledAway, expiredWorthless: s.expired,
      skips: decisions.filter((d) => d.action === 'skip').length,
      breakerHit: s.stopped, endPhase: phaseOf(s),
    },
  }
}
