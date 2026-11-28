import { test } from 'node:test'
import assert from 'node:assert/strict'
import { newState, parseRules, phaseOf, replay, step, type Rules, type Series } from '../src/wheel.ts'

const DAY = 86400
// 24/7 series: 40 days of ±1% wiggle around 100 (vol history), then a scripted path
function series(path: number[], hours: '24/7' | '24/5' = '24/7'): Series {
  const pts = []
  let t = 1_790_000_000 - (1_790_000_000 % 3600)
  for (let i = 0; i < 40; i++) { pts.push({ t, price: i % 2 ? 101 : 100, roundId: String(pts.length + 1) }); t += DAY }
  for (const p of path) { pts.push({ t, price: p, roundId: String(pts.length + 1) }); t += DAY }
  return { id: 'X', feed: '0x0000000000000000000000000000000000000001', hours, points: pts }
}
const rules: Rules = { putOtmPct: 5, callOtmPct: 5, tenorDays: 3, sizeUsd: 10_000, breakerPct: 50, volDays: 20 }

test('rules: defaults, bounds', () => {
  const ok = parseRules({ putOtmPct: 7 })
  assert.ok(ok.ok && ok.rules.putOtmPct === 7 && ok.rules.tenorDays === 7)
  const bad = parseRules({ tenorDays: 0, sizeUsd: 'x' })
  assert.ok(!bad.ok && bad.errors.length === 2)
})

test('full wheel: put → assigned → call → called away, settled at the round at/after expiry', () => {
  const s = series([100, 100, 100, 90, 90, 90, 110, 110, 110, 110])
  const st = newState(10_000)
  const t0 = s.points[40].t
  // day 0: sell put at 100, strike 95
  let d = step(st, s, t0, rules)
  assert.equal(d[0].action, 'sell_put')
  assert.equal(d[0].strike, 95)
  assert.equal(d[0].roundId, '41')
  assert.ok(d[0].premiumTotal! > 0)
  assert.equal(phaseOf(st), 'SHORT_PUT')
  // day 3: expiry, settle 90 < 95 → assigned, then sell a call at 90 × 1.05
  d = step(st, s, t0 + 3 * DAY, rules)
  assert.deepEqual(d.map((x) => x.action), ['assigned', 'sell_call'])
  assert.equal(d[0].roundId, '44')
  assert.ok(Math.abs(st.option!.strike - 94.5) < 1e-9)
  assert.equal(phaseOf(st), 'SHORT_CALL')
  // day 6: settle 110 > 94.5 → called away, then a new put
  d = step(st, s, t0 + 6 * DAY, rules)
  assert.deepEqual(d.map((x) => x.action), ['called_away', 'sell_put'])
  assert.equal(st.shares, 0)
  assert.equal(st.assignments, 1)
  assert.equal(st.calledAway, 1)
})

test('expired put keeps the premium; cash only grows', () => {
  const s = series([100, 100, 100, 100, 100])
  const st = newState(10_000)
  const t0 = s.points[40].t
  step(st, s, t0, rules)
  const cash = st.cash
  const d = step(st, s, t0 + 3 * DAY, rules)
  assert.equal(d[0].action, 'expired')
  assert.ok(st.cash >= cash && cash > 10_000)
})

test('expiry waits for a round at or after the expiry time', () => {
  const s = series([100])
  const st = newState(10_000)
  const t0 = s.points[40].t
  step(st, s, t0, rules)
  const d = step(st, s, t0 + 3 * DAY + 3600, rules)
  assert.equal(d.length, 0) // no round after expiry yet: option stays open
  assert.equal(phaseOf(st), 'SHORT_PUT')
})

test('24/5 feed: no new entry while paused, skips are not repeated', () => {
  const s = series([100, 100, 100, 100, 100], '24/5')
  const st = newState(10_000)
  const sat = Math.floor(Date.parse('2026-11-28T12:00:00Z') / 1000)
  s.points = s.points.map((p, i) => ({ ...p, t: sat - (s.points.length - i) * 3600 }))
  const d1 = step(st, s, sat, rules)
  assert.equal(d1[0].action, 'skip')
  assert.match(d1[0].reason, /24\/5 window closed/)
  assert.equal(step(st, s, sat + 3600, rules).length, 0)
})

test('breaker stops new options after the drawdown limit', () => {
  const s = series([100, 100, 100, 50, 50, 50, 50, 50])
  const st = newState(10_000)
  const t0 = s.points[40].t
  const r: Rules = { ...rules, breakerPct: 20 }
  step(st, s, t0, r)
  const d = step(st, s, t0 + 3 * DAY, r)
  assert.ok(d.some((x) => x.action === 'breaker'))
  assert.ok(st.stopped)
  assert.equal(step(st, s, t0 + 4 * DAY, r).filter((x) => x.action.startsWith('sell')).length, 0)
})

test('replay is deterministic and compares with hold and cash', () => {
  const s = series([100, 98, 103, 97, 95, 99, 104, 108, 102, 100, 96, 101])
  const start = s.points[40].t, end = s.points[51].t
  const a = replay(s, rules, start, end)!, b = replay(s, rules, start, end)!
  assert.deepEqual(a, b)
  assert.equal(a.summary.cash.equity, 10_000)
  assert.equal(a.summary.hold.equity, 10_100) // 100 → 101
  assert.ok(a.decisions.every((x) => x.roundId && x.feed))
  assert.ok(a.curve.length > 0 && a.curve[a.curve.length - 1].t === end)
})
