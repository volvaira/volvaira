import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bsPrice, indexAt, indexAtOrAfter, normCdf, realizedVol } from '../src/bs.ts'

test('normal CDF matches known values', () => {
  assert.ok(Math.abs(normCdf(0) - 0.5) < 1e-7)
  assert.ok(Math.abs(normCdf(1) - 0.8413447) < 1e-6)
  assert.ok(Math.abs(normCdf(-1.96) - 0.0249979) < 1e-6)
})

test('Black-Scholes r = 0: textbook value and put-call parity', () => {
  // S = K = 100, sigma 20%, 1 year, r = 0: call = put = 7.9656
  assert.ok(Math.abs(bsPrice('call', 100, 100, 1, 0.2) - 7.9656) < 1e-3)
  assert.ok(Math.abs(bsPrice('put', 100, 100, 1, 0.2) - 7.9656) < 1e-3)
  // parity with r = 0: C − P = S − K
  const c = bsPrice('call', 120, 100, 0.25, 0.5), p = bsPrice('put', 120, 100, 0.25, 0.5)
  assert.ok(Math.abs(c - p - 20) < 1e-6)
  // expiry / zero vol → intrinsic
  assert.equal(bsPrice('put', 90, 100, 0, 0.3), 10)
  assert.equal(bsPrice('call', 90, 100, 0.1, 0), 0)
})

test('index lookups', () => {
  const pts = [10, 20, 20, 30].map((t, i) => ({ t, price: i + 1, roundId: String(i) }))
  assert.equal(indexAt(pts, 5), -1)
  assert.equal(indexAt(pts, 20), 2)
  assert.equal(indexAtOrAfter(pts, 20), 1)
  assert.equal(indexAtOrAfter(pts, 21), 3)
  assert.equal(indexAtOrAfter(pts, 31), -1)
})

test('realized vol: constant price → 0, alternating ±1% → about 1% × sqrt(365)', () => {
  const flat = Array.from({ length: 40 }, (_, i) => ({ t: i * 86400, price: 100, roundId: String(i) }))
  assert.equal(realizedVol(flat, 39 * 86400, 30, () => true, 365), 0)
  const alt = Array.from({ length: 40 }, (_, i) => ({ t: i * 86400, price: i % 2 ? 101 : 100, roundId: String(i) }))
  const v = realizedVol(alt, 39 * 86400, 30, () => true, 365)!
  assert.ok(v > 0.18 && v < 0.2, String(v))
  assert.equal(realizedVol(flat.slice(0, 3), 2 * 86400, 30, () => true, 365), null)
})
