import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isPaused, open245, sessionDay } from '../src/session.ts'

const at = (s: string) => Date.parse(s)

test('24/5 window: Sunday 20:00 New York opens, Friday 20:00 closes', () => {
  // 2026-11-29 is a Sunday; EST (UTC−5): 20:00 NY = 01:00 UTC Monday
  assert.equal(open245(at('2026-11-30T00:59:00Z')), false)
  assert.equal(open245(at('2026-11-30T01:00:00Z')), true)
  assert.equal(sessionDay(at('2026-11-30T01:00:00Z')), '2026-11-30')
  // Friday 2026-12-04 19:59 NY open, 20:00 closed
  assert.equal(open245(at('2026-12-05T00:59:00Z')), true)
  assert.equal(open245(at('2026-12-05T01:00:00Z')), false)
  // Saturday
  assert.equal(open245(at('2026-11-28T12:00:00Z')), false)
})

test('holidays and DST', () => {
  // Thanksgiving 2026-11-26: closed from 2026-11-25 20:00 NY (01:00 UTC 26th) to 2026-11-26 20:00 NY
  assert.equal(open245(at('2026-11-26T12:00:00Z')), false)
  assert.equal(open245(at('2026-11-27T02:00:00Z')), true)
  // summer (EDT, UTC−4): Sunday 2026-06-21 20:00 NY = 00:00 UTC Monday
  assert.equal(open245(at('2026-06-21T23:59:00Z')), false)
  assert.equal(open245(at('2026-06-22T00:00:00Z')), true)
})

test('24/7 feeds never pause', () => {
  assert.equal(isPaused('24/7', at('2026-11-28T12:00:00Z')), false)
  assert.equal(isPaused('24/5', at('2026-11-28T12:00:00Z')), true)
})
