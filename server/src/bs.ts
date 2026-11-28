// Black-Scholes with r = 0 and realized volatility from a Chainlink price series. Pure functions.

/** Standard normal CDF (Abramowitz & Stegun 26.2.17, |error| < 7.5e-8). */
export function normCdf(x: number): number {
  if (x < -10) return 0
  if (x > 10) return 1
  const t = 1 / (1 + 0.2316419 * Math.abs(x))
  const d = 0.3989422804014327 * Math.exp(-x * x / 2)
  const p = d * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))))
  return x > 0 ? 1 - p : p
}

/** Price per share of a European option. spot, strike > 0; years = time to expiry; vol = annualized sigma. r = 0. */
export function bsPrice(kind: 'put' | 'call', spot: number, strike: number, years: number, vol: number): number {
  const intrinsic = kind === 'put' ? Math.max(0, strike - spot) : Math.max(0, spot - strike)
  if (!(years > 0) || !(vol > 0)) return intrinsic
  const sq = vol * Math.sqrt(years)
  const d1 = (Math.log(spot / strike) + (vol * vol * years) / 2) / sq
  const d2 = d1 - sq
  const v = kind === 'call' ? spot * normCdf(d1) - strike * normCdf(d2) : strike * normCdf(-d2) - spot * normCdf(-d1)
  return Math.max(intrinsic, v)
}

export const YEAR_SEC = 365 * 86_400

export interface Point { t: number; price: number; roundId: string }

/** Index of the last point with t <= at, or -1. points must be sorted by t ascending. */
export function indexAt(points: Point[], at: number): number {
  let lo = 0, hi = points.length - 1, ans = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (points[mid].t <= at) { ans = mid; lo = mid + 1 } else hi = mid - 1
  }
  return ans
}

/** Index of the first point with t >= at, or -1. */
export function indexAtOrAfter(points: Point[], at: number): number {
  const i = indexAt(points, at)
  if (i >= 0 && points[i].t === at) {
    let j = i
    while (j > 0 && points[j - 1].t === at) j--
    return j
  }
  return i + 1 < points.length ? i + 1 : -1
}

/**
 * Annualized realized volatility at `at` (seconds) from daily samples over `days`.
 * Samples are taken every 24 h back from `at` (the feed's answer at that instant). For a 24/5 feed, samples that fall
 * outside the 24/5 window are dropped and returns are annualized with 252 sessions; a 24/7 feed uses 365 days.
 * Returns null with fewer than 5 returns.
 */
export function realizedVol(points: Point[], at: number, days: number, keep: (tSec: number) => boolean, perYear: number): number | null {
  const prices: number[] = []
  for (let k = days; k >= 0; k--) {
    const ts = at - k * 86_400
    if (!keep(ts)) continue
    const i = indexAt(points, ts)
    if (i < 0) continue
    prices.push(points[i].price)
  }
  if (prices.length < 6) return null
  const r: number[] = []
  for (let i = 1; i < prices.length; i++) r.push(Math.log(prices[i] / prices[i - 1]))
  const mean = r.reduce((a, b) => a + b, 0) / r.length
  const varr = r.reduce((a, b) => a + (b - mean) ** 2, 0) / (r.length - 1)
  return Math.sqrt(varr * perYear)
}
