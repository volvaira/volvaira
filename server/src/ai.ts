// AI helpers through OpenRouter (OpenAI-compatible chat completions, plain fetch):
//   compose(text) → wheel rules from plain English (function calling, zod-validated, clamped to RULE_LIMITS)
//   reason(entry) → a 1–2 sentence explanation of one Spin log decision, written only from the logged numbers
// Without OPENROUTER_API_KEY every call answers "AI is off" and nothing else changes. A daily global cap
// (AI_DAILY_CAP) bounds spend. The key is read from the environment only and never logged or returned.
// The AI does not trade, decide, or predict: the wheel engine decides; the model only maps text and explains.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import { RULE_LIMITS, type Rules } from './wheel.ts'

export const AI_OFF = 'AI is off: no model key is configured on this server. Everything else works without it.'
export const AI_CAP = 'daily AI limit reached. It resets at 00:00 UTC. Everything else works without it.'
export const MAX_TEXT = 400

export class AiUnavailable extends Error { code: 'off' | 'cap' | 'upstream'; constructor(code: 'off' | 'cap' | 'upstream', msg: string) { super(msg); this.code = code } }

export interface AiConfig { apiKey: string | null; model: string; dailyCap: number; dataDir: string; url?: string; referer?: string; title?: string; timeoutMs?: number }

const ComposeArgs = z.object({
  symbol: z.string().nullable().optional(),
  putOtmPct: z.number().nullable().optional(),
  callOtmPct: z.number().nullable().optional(),
  tenorDays: z.number().nullable().optional(),
  sizeUsd: z.number().nullable().optional(),
  breakerPct: z.number().nullable().optional(),
  summary: z.string().max(400).optional(),
  unmapped: z.array(z.string().max(200)).max(10).optional(),
})

type ChatMsg = { role: 'system' | 'user' | 'assistant'; content: string }

/** Every number in `text` must come from `allowed` (any rounding to 0–4 decimals, or as a percent of a fraction). */
export function numbersGrounded(text: string, allowed: number[]): { ok: boolean; stray: string[] } {
  const ok = new Set<string>()
  const add = (x: number) => { for (let d = 0; d <= 4; d++) { ok.add(x.toFixed(d)); ok.add(Number(x.toFixed(d)).toString()) } }
  for (const a of allowed) { if (!Number.isFinite(a)) continue; ok.add(String(a)); add(a); add(Math.abs(a)); if (Math.abs(a) < 5) add(a * 100) }
  for (let i = 0; i <= 10; i++) add(i)
  const stray: string[] = []
  for (const m of text.replace(/(\d),(?=\d{3})/g, '$1').matchAll(/\d+(?:\.\d+)?/g)) if (!ok.has(m[0]) && !ok.has(Number(m[0]).toString())) stray.push(m[0])
  return { ok: stray.length === 0, stray }
}

export function createAi(cfg: AiConfig, fetchFn: typeof fetch = fetch, now: () => number = Date.now) {
  const url = cfg.url || 'https://openrouter.ai/api/v1/chat/completions'
  const usageFile = join(cfg.dataDir, 'ai-usage.json')
  mkdirSync(cfg.dataDir, { recursive: true })
  let usage: { day: string; calls: number; total: number } = existsSync(usageFile) ? JSON.parse(readFileSync(usageFile, 'utf8')) : { day: '', calls: 0, total: 0 }
  const today = () => new Date(now()).toISOString().slice(0, 10)

  function take() {
    if (!cfg.apiKey) throw new AiUnavailable('off', AI_OFF)
    if (usage.day !== today()) usage = { day: today(), calls: 0, total: usage.total }
    if (usage.calls >= cfg.dailyCap) throw new AiUnavailable('cap', AI_CAP)
    usage.calls++; usage.total++
    try { writeFileSync(usageFile, JSON.stringify(usage)) } catch { /* ignore */ }
  }

  async function chat(body: Record<string, unknown>): Promise<{ model: string; message: { content?: string | null; tool_calls?: { function: { name: string; arguments: string } }[] } }> {
    take()
    let r: Response
    try {
      r = await fetchFn(url, {
        method: 'POST',
        headers: { authorization: `Bearer ${cfg.apiKey}`, 'content-type': 'application/json', 'HTTP-Referer': cfg.referer || 'https://volvaira.xyz', 'X-Title': cfg.title || 'Volvaira' },
        // reasoning off: short, structured answers; thinking tokens would eat the small max_tokens budget
        body: JSON.stringify({ model: cfg.model, temperature: 0, reasoning: { enabled: false }, ...body }),
        signal: AbortSignal.timeout(cfg.timeoutMs ?? 20_000),
      })
    } catch (e) { throw new AiUnavailable('upstream', `model request failed: ${(e as Error).name === 'TimeoutError' ? 'timeout' : 'network error'}`) }
    if (!r.ok) throw new AiUnavailable('upstream', `model request failed: HTTP ${r.status}`)
    const j = await r.json() as { model?: string; choices?: { message: never }[] }
    const message = j.choices?.[0]?.message
    if (!message) throw new AiUnavailable('upstream', 'model returned no message')
    return { model: j.model || cfg.model, message }
  }

  /** Plain English → wheel rules. Unknown or out-of-range values are dropped or clamped and reported. */
  async function compose(textIn: string, symbols: { id: string; symbol: string; hours: string }[]) {
    const text = String(textIn || '').trim().slice(0, MAX_TEXT)
    if (!text) throw new Error('text is empty')
    const ids = symbols.map((s) => s.id)
    const lim = RULE_LIMITS
    const tool = {
      type: 'function',
      function: {
        name: 'set_wheel_rules',
        description: 'Set the rules of a paper wheel-strategy spinner. Leave a field null when the text does not say it.',
        parameters: {
          type: 'object', additionalProperties: false,
          properties: {
            symbol: { type: ['string', 'null'], enum: [...ids, null], description: 'Feed id. SYMBOL = 24/5 feed, SYMBOL-247 = 24/7 feed (only for NVDA, TSLA, GOOGL, SNDK).' },
            putOtmPct: { type: ['number', 'null'], description: `Put strike, % below spot (${lim.putOtmPct.min}–${lim.putOtmPct.max})` },
            callOtmPct: { type: ['number', 'null'], description: `Call strike, % above spot (${lim.callOtmPct.min}–${lim.callOtmPct.max})` },
            tenorDays: { type: ['number', 'null'], description: `Days to expiry (${lim.tenorDays.min}–${lim.tenorDays.max}); weekly = 7` },
            sizeUsd: { type: ['number', 'null'], description: `Notional USD (${lim.sizeUsd.min}–${lim.sizeUsd.max})` },
            breakerPct: { type: ['number', 'null'], description: `Stop selling after this max drawdown % (${lim.breakerPct.min}–${lim.breakerPct.max})` },
            summary: { type: 'string', description: 'One plain sentence restating the rules that were set.' },
            unmapped: { type: 'array', items: { type: 'string' }, description: 'Parts of the request that are not one of these rules (e.g. price targets, real trading, other assets).' },
          },
          required: ['symbol', 'putOtmPct', 'callOtmPct', 'tenorDays', 'sizeUsd', 'breakerPct', 'summary', 'unmapped'],
        },
      },
    }
    const messages: ChatMsg[] = [
      { role: 'system', content: 'You map a plain-English description of a wheel options strategy to rule fields by calling set_wheel_rules once. Only use values the user states or clearly implies (weekly = 7 days, monthly = 30 days, "10k" = 10000). Do not invent values: use null. Spinners are paper only; if the user asks for anything else (real-money orders, price predictions, other assets) list it in unmapped.' },
      { role: 'user', content: text },
    ]
    const { model, message } = await chat({ messages, tools: [tool], tool_choice: { type: 'function', function: { name: 'set_wheel_rules' } }, max_tokens: 400 })
    const call = message.tool_calls?.find((c) => c.function?.name === 'set_wheel_rules')
    if (!call) throw new AiUnavailable('upstream', 'model did not return rules')
    let raw: unknown
    try { raw = JSON.parse(call.function.arguments) } catch { throw new AiUnavailable('upstream', 'model returned invalid JSON') }
    const parsed = ComposeArgs.safeParse(raw)
    if (!parsed.success) throw new AiUnavailable('upstream', 'model returned rules that failed validation')
    const a = parsed.data
    const notes: string[] = []
    const rules: Partial<Rules> = {}
    for (const k of ['putOtmPct', 'callOtmPct', 'tenorDays', 'sizeUsd', 'breakerPct'] as const) {
      const v = a[k]
      if (v == null || !Number.isFinite(v)) continue
      const l = lim[k]
      let x = Math.min(l.max, Math.max(l.min, v))
      if (k === 'tenorDays') x = Math.round(x)
      if (x !== v) notes.push(`${k} ${v} clamped to ${x} (allowed ${l.min}–${l.max})`)
      rules[k] = x
    }
    let symbol: string | null = null
    if (a.symbol) {
      const hit = symbols.find((s) => s.id.toLowerCase() === a.symbol!.toLowerCase())
      if (hit) symbol = hit.id; else notes.push(`symbol ${a.symbol} is not a supported feed`)
    }
    return { ai: true, model, input: text, symbol, rules, summary: (a.summary || '').slice(0, 300), unmapped: a.unmapped ?? [], notes, review: 'Review the rules, run a Rim test, then launch. The model only fills the form.' }
  }

  /** 1–2 sentences from the logged numbers only. Returns null text when the model used a number it was not given. */
  async function reason(entry: Record<string, unknown>, ctx: { rules: Rules; ticker: string; hours: string }) {
    const facts: Record<string, unknown> = {
      action: entry.action, phase_after: entry.phase, ticker: ctx.ticker, feed_hours: ctx.hours,
      feed_price_usd: typeof entry.price === 'number' ? Math.round(entry.price * 1e4) / 1e4 : entry.price, strike_usd: entry.strike ?? null, premium_per_share_usd: entry.premium ?? null, premium_total_usd: entry.premiumTotal ?? null,
      quantity: entry.qty ?? null, realized_vol_annualized: entry.vol ?? null, expiry: entry.expiry ?? null,
      cash_usd: entry.cash, shares: entry.shares, equity_usd: entry.equity, engine_note: entry.reason,
      rules: { put_strike_pct_below: ctx.rules.putOtmPct, call_strike_pct_above: ctx.rules.callOtmPct, tenor_days: ctx.rules.tenorDays, size_usd: ctx.rules.sizeUsd, breaker_drawdown_pct: ctx.rules.breakerPct, vol_window_days: ctx.rules.volDays },
    }
    const { model, message } = await chat({
      max_tokens: 200,
      messages: [
        { role: 'system', content: 'Explain one decision of a paper wheel-strategy spinner in 1–2 short plain sentences. Use only the numbers in the JSON, copied as given or rounded; never compute or introduce any other number. No predictions, no advice, no promises. Do not say it traded real money.' },
        { role: 'user', content: JSON.stringify(facts) },
      ],
    })
    const text = String(message.content || '').replace(/\s+/g, ' ').trim().slice(0, 400)
    if (!text) throw new AiUnavailable('upstream', 'model returned no text')
    const nums: number[] = []
    const walk = (v: unknown) => { if (typeof v === 'number') nums.push(v); else if (v && typeof v === 'object') Object.values(v).forEach(walk); else if (typeof v === 'string') for (const m of v.matchAll(/\d+(?:\.\d+)?/g)) nums.push(Number(m[0])) }
    walk(facts)
    const g = numbersGrounded(text, nums)
    if (!g.ok) throw new AiUnavailable('upstream', `model text used numbers not in the log (${g.stray.slice(0, 3).join(', ')}); not stored`)
    return { text, model }
  }

  return { get active() { return !!cfg.apiKey }, model: cfg.model, compose, reason, usage: () => ({ day: usage.day === today() ? usage.day : today(), calls: usage.day === today() ? usage.calls : 0, cap: cfg.dailyCap, active: !!cfg.apiKey, model: cfg.model }) }
}
export type Ai = ReturnType<typeof createAi>
