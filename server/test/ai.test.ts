import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createAi, numbersGrounded, AiUnavailable } from '../src/ai.ts'

// OpenRouter is mocked: fetch returns canned chat-completion bodies. No network, no key.
const dir = mkdtempSync(join(tmpdir(), 'volvaira-ai-'))
test.after(() => rmSync(dir, { recursive: true, force: true }))
const SYMS = [{ id: 'NVDA', symbol: 'NVDA', hours: '24/5' }, { id: 'NVDA-247', symbol: 'NVDA', hours: '24/7' }, { id: 'SPY', symbol: 'SPY', hours: '24/5' }]
type Call = { url: string; body: Record<string, unknown>; headers: Record<string, string> }
function mock(reply: unknown, calls: Call[] = []) {
  return (async (url: string, init: RequestInit) => {
    calls.push({ url, body: JSON.parse(String(init.body)), headers: init.headers as Record<string, string> })
    return new Response(JSON.stringify(reply), { status: 200, headers: { 'content-type': 'application/json' } })
  }) as unknown as typeof fetch
}
const toolReply = (args: unknown) => ({ model: 'anthropic/claude-haiku-5.5', choices: [{ message: { content: null, tool_calls: [{ type: 'function', function: { name: 'set_wheel_rules', arguments: JSON.stringify(args) } }] } }] })

test('compose: function call → validated, clamped rules; unknown symbol reported; key sent as bearer only', async () => {
  const calls: Call[] = []
  const ai = createAi({ apiKey: 'sk-test', model: 'anthropic/claude-haiku-5.5', dailyCap: 10, dataDir: dir }, mock(toolReply({ symbol: 'nvda-247', putOtmPct: 6, callOtmPct: 80, tenorDays: 7.4, sizeUsd: 5000, breakerPct: null, summary: 'NVDA 24/7, puts 6% below, calls capped, weekly, $5,000.', unmapped: ['buy real shares'] }), calls))
  const r = await ai.compose('Wheel NVDA 24/7, puts 6% below, calls 80% above, weekly, $5k, and buy real shares', SYMS)
  assert.equal(r.symbol, 'NVDA-247')
  assert.deepEqual(r.rules, { putOtmPct: 6, callOtmPct: 50, tenorDays: 7, sizeUsd: 5000 })
  assert.ok(r.notes.some((n) => /callOtmPct 80 clamped to 50/.test(n)))
  assert.deepEqual(r.unmapped, ['buy real shares'])
  assert.equal(r.model, 'anthropic/claude-haiku-5.5')
  assert.equal(calls[0].url, 'https://openrouter.ai/api/v1/chat/completions')
  assert.equal(calls[0].headers.authorization, 'Bearer sk-test')
  assert.equal(calls[0].headers['X-Title'], 'Volvaira')
  assert.deepEqual(calls[0].body.tool_choice, { type: 'function', function: { name: 'set_wheel_rules' } })
  const r2 = await createAi({ apiKey: 'k', model: 'm', dailyCap: 10, dataDir: dir }, mock(toolReply({ symbol: 'DOGE', summary: '', unmapped: [] }))).compose('wheel DOGE', SYMS)
  assert.equal(r2.symbol, null)
  assert.ok(r2.notes.some((n) => /DOGE is not a supported feed/.test(n)))
})

test('compose rejects malformed model output', async () => {
  const bad = createAi({ apiKey: 'k', model: 'm', dailyCap: 10, dataDir: dir }, mock(toolReply({ putOtmPct: 'five' })))
  await assert.rejects(bad.compose('x', SYMS), AiUnavailable)
  const none = createAi({ apiKey: 'k', model: 'm', dailyCap: 10, dataDir: dir }, mock({ model: 'm', choices: [{ message: { content: 'hi' } }] }))
  await assert.rejects(none.compose('x', SYMS), /did not return rules/)
})

test('off without a key; daily cap', async () => {
  await assert.rejects(createAi({ apiKey: null, model: 'm', dailyCap: 10, dataDir: dir }).compose('x', SYMS), /AI is off/)
  const d2 = mkdtempSync(join(tmpdir(), 'volvaira-cap-'))
  const capped = createAi({ apiKey: 'k', model: 'm', dailyCap: 1, dataDir: d2 }, mock(toolReply({ summary: '', unmapped: [] })))
  await capped.compose('x', SYMS)
  await assert.rejects(capped.compose('x', SYMS), /daily AI limit reached/)
  rmSync(d2, { recursive: true, force: true })
})

const entry = { action: 'sell_put', phase: 'SHORT_PUT', price: 148.7779, strike: 136.8757, premium: 5.5267, premiumTotal: 403.77, qty: 73.058979, vol: 1.3223, expiry: '2026-12-05T06:32:45.000Z', cash: 10403.77, shares: 0, equity: 10000, reason: 'sold a 7-day put 8% below spot, cash secured' }
const ctx = { rules: { putOtmPct: 8, callOtmPct: 8, tenorDays: 7, sizeUsd: 10000, breakerPct: 20, volDays: 14 }, ticker: 'NVDA', hours: '24/7' }
const textReply = (t: string) => ({ model: 'anthropic/claude-haiku-5.5', choices: [{ message: { content: t } }] })

test('reason: keeps text that only uses logged numbers, rejects invented numbers', async () => {
  const good = createAi({ apiKey: 'k', model: 'm', dailyCap: 10, dataDir: dir }, mock(textReply('NVDA was at $148.78, so the spinner sold a 7-day put at $136.88, 8% below spot, for $403.77 in premium. Realized vol of 132.2% made the premium large.')))
  const r = await good.reason(entry, ctx)
  assert.match(r.text, /\$136\.88/)
  assert.equal(r.model, 'anthropic/claude-haiku-5.5')
  const bad = createAi({ apiKey: 'k', model: 'm', dailyCap: 10, dataDir: dir }, mock(textReply('NVDA should reach $175 next week.')))
  await assert.rejects(bad.reason(entry, ctx), /numbers not in the log/)
})

test('numbersGrounded handles commas, percents and roundings', () => {
  assert.ok(numbersGrounded('Equity $10,403.77, vol 132.2%', [10403.77, 1.3223]).ok)
  assert.deepEqual(numbersGrounded('target 999', [1, 2]).stray, ['999'])
})
