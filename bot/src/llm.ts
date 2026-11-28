// The agent's brain: OpenRouter chat completions with tool calling (tools = live Volvaira API reads, never invented numbers).
// Key from env OPENROUTER_API_KEY or OPENROUTER_KEY_FILE, read on demand, never logged. Model: OPENROUTER_MODEL.
// Every call gets a FACTS block (agenda, Now spinning list, llms.txt, live stats) and every answer goes through guard().
import { cfg, log, openrouterKey } from './config.js';
import { ApiDown, getFeeds, getLlmsTxt, getRimSample, getSpinlog, getSpinners, getStake, getStats, type Stats, type StakeStats } from './api.js';
import { agendaText, loadAgenda } from './agenda.js';
import { liveSpinning } from './spinning.js';
import { outsideLinks } from './moderate.js';
import { utc } from './format.js';

export const llmStats = { calls: 0, errors: 0, lastError: null as string | null };

// ---------------------------------------------------------------- tool calling
export interface ToolDef { name: string; description: string; parameters: Record<string, unknown>; run: (args: Record<string, unknown>) => Promise<unknown> }
type Msg = { role: string; content: string | null; tool_calls?: { id: string; type: 'function'; function: { name: string; arguments: string } }[]; tool_call_id?: string };
export type Completion = (body: Record<string, unknown>) => Promise<{ message: Msg }>;

export const openrouter: Completion = async (body) => {
  const key = openrouterKey();
  if (!key) throw new Error('no OpenRouter key');
  llmStats.calls++;
  try {
    const r = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST', signal: AbortSignal.timeout(cfg.llmTimeoutMs),
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json', 'HTTP-Referer': cfg.site, 'X-Title': 'Volvaira' },
      body: JSON.stringify(body),
    });
    if (!r.ok) throw new Error(`OpenRouter HTTP ${r.status}`);
    const d: any = await r.json();
    const message = d?.choices?.[0]?.message;
    if (!message) throw new Error('OpenRouter returned no message');
    return { message };
  } catch (e) { llmStats.errors++; llmStats.lastError = (e as Error).message.slice(0, 160); throw e; }
};

/** run the model with tools: up to `rounds` tool rounds, then a final answer. `seen` collects tool output text (for the guard). */
export async function chatWithTools(system: string, user: string, tools: ToolDef[], o: { model?: string; maxTokens?: number; rounds?: number; complete?: Completion } = {}): Promise<{ text: string; used: string[]; seen: string }> {
  const complete = o.complete ?? openrouter;
  const messages: Msg[] = [{ role: 'system', content: system }, { role: 'user', content: user }];
  const used: string[] = []; let seen = '';
  const spec = tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.parameters } }));
  const rounds = o.rounds ?? 3;
  for (let round = 0; round <= rounds; round++) {
    const last = round === rounds;
    const { message } = await complete({ model: o.model ?? cfg.llmModel, max_tokens: o.maxTokens ?? 500, temperature: 0.4, reasoning: { effort: 'low' },
      messages, ...(last || !spec.length ? {} : { tools: spec, tool_choice: 'auto' }) });
    const calls = message.tool_calls ?? [];
    if (!calls.length || last) {
      let text = (message.content ?? '').trim();
      if (!text) { // some turns come back empty after tool results: ask once more for the reply, without tools
        messages.push({ role: 'user', content: 'Write your reply to the member now: plain text, 1-3 sentences.' });
        const again = await complete({ model: o.model ?? cfg.llmModel, max_tokens: o.maxTokens ?? 500, temperature: 0.4, reasoning: { effort: 'low' }, messages });
        text = (again.message.content ?? '').trim();
      }
      if (text.length < 12) throw new Error('model returned no usable text');
      return { text, used, seen };
    }
    messages.push({ role: 'assistant', content: message.content ?? '', tool_calls: calls });
    for (const c of calls.slice(0, 4)) {
      const t = tools.find((x) => x.name === c.function.name);
      let out: unknown;
      try { out = t ? await t.run(JSON.parse(c.function.arguments || '{}')) : { error: 'unknown tool' }; }
      catch (e) { out = { error: e instanceof ApiDown ? 'the Volvaira API did not answer; say so and link volvaira.xyz' : (e as Error).message.slice(0, 120) }; }
      used.push(c.function.name);
      const s = JSON.stringify(hideTeam(out)).slice(0, 3000);
      seen += s + '\n';
      messages.push({ role: 'tool', tool_call_id: c.id, content: s });
    }
  }
  throw new Error('tool loop ended without an answer');
}

/** team wallets never reach the model or a member */
export const hideTeam = (v: unknown): unknown => {
  if (typeof v === 'string') return /^0x[0-9a-f]{40}$/i.test(v) && cfg.hideWallets.has(v.toLowerCase()) ? '(team wallet, not shown)' : v;
  if (Array.isArray(v)) return v.map(hideTeam);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, hideTeam(x)]));
  return v;
};

export function liveTools(): ToolDef[] {
  const none = { type: 'object', properties: {}, additionalProperties: false };
  return [
    { name: 'get_feeds', description: 'Chainlink stock-token feeds on Robinhood Chain: price, roundId, updatedAt, paused flag. Optional symbol (NVDA, TSLA, SPY…).',
      parameters: { type: 'object', properties: { symbol: { type: 'string' } } },
      run: async (a) => {
        const f = await getFeeds(); const s = String(a.symbol ?? '').toUpperCase();
        const rows = s ? f.filter((x) => x.symbol === s || x.id.startsWith(s)) : f;
        return { total: f.length, live: f.filter((x) => !x.paused).length, feeds: rows.slice(0, s ? 4 : 30).map((x) => ({ id: x.id, price: x.price, roundId: x.roundId, updatedAt: x.updatedAt, paused: x.paused, hours: x.hours })) };
      } },
    { name: 'get_spinners', description: 'House spinners (paper wheel agents) and their state: phase, equity, premiums collected, last tick, last decision.', parameters: none,
      run: async () => (await getSpinners()).house.map((h) => ({ id: h.id, name: h.name, symbol: h.symbol, rules: h.rules, phase: h.phase, equity: h.equity, pnlPct: h.pnlPct, premiumsCollected: h.premiumsCollected, ticks: h.ticks, lastTick: h.lastTick, lastDecision: h.lastDecision ? { action: h.lastDecision.action, at: h.lastDecision.at, roundId: h.lastDecision.roundId, price: h.lastDecision.price, strike: h.lastDecision.strike } : null })) },
    { name: 'get_spin_log', description: 'Latest Spin log entries (each decision with feed and Chainlink roundId). Optional spinner id (nvda-conservative, tsla-aggressive, spy-steady or a paper spinner id).',
      parameters: { type: 'object', properties: { spinner: { type: 'string' } } },
      run: async (a) => { const d = await getSpinlog(String(a.spinner ?? '') || undefined, 3); return d ? d.entries.map((e) => ({ spinner: e.spinner, at: e.at, action: e.action, price: e.price, strike: e.strike, premium: e.premium, roundId: e.roundId, feed: e.feed, reason: e.reason })) : { error: 'unknown spinner' }; } },
    { name: 'get_stake', description: 'VairaStake state: deployed or not, total staked, ETH funded, ETH paid to stakers, stream state.', parameters: none, run: async () => getStake() },
    { name: 'get_stats', description: 'Volvaira totals: feeds live/paused, spinners, Spin log entries, Rim tests run, stake summary, CA if launched.', parameters: none, run: async () => getStats() },
    { name: 'get_rim_test_sample', description: 'The sample Rim test on the Hub: NVDA, last 30 days, wheel vs hold vs cash (past paper replay, not a forecast).', parameters: none, run: async () => getRimSample() },
  ];
}

// ---------------------------------------------------------------- live facts
export function factSheet(o: { llms?: string | null; stats?: Stats | null; stake?: StakeStats | null; agenda?: string; spinning?: string; ca?: string; now?: Date }): string {
  const ca = o.ca ?? cfg.ca; const lines: string[] = [];
  if (o.agenda) lines.push('AGENDA (newest notes from the team; these win over anything older below; say them as written, add no dates):\n' + o.agenda);
  if (o.spinning) lines.push('NOW SPINNING (features that are built, tested and live; anything else is NOT live, never call it live):\n' + o.spinning);
  lines.push('PRODUCT (from volvaira.xyz/llms.txt):');
  lines.push(o.llms ? o.llms.replace(/\n{3,}/g, '\n\n').slice(0, 3800)
    : 'Volvaira runs no-code wheel-strategy agents ("spinners") on Robinhood Chain stock tokens with a Chainlink feed. Paper only: options are synthetic, premiums modeled with Black-Scholes from the feed\'s realized volatility, no order placed anywhere. Rim test = backtest over real Chainlink rounds. Spin log = every decision with its Chainlink roundId. House spinners tick hourly. Stakers of $VAIRA are paid in ETH funded by hand from creator fees (target 10%), each funding streamed over about one hour once at least 1,000,000 VAIRA is staked; VairaStake is deployed about one hour after launch.');
  if (o.stats) {
    const s = o.stats;
    lines.push(`LIVE STATS (Volvaira API, ${utc(s.readAt)}): ${s.feeds.total} feeds (${s.feeds.live} live, ${s.feeds.paused} paused by market hours), ${s.spinners.house} house spinners, ${s.spinners.paper} paper spinners, ${s.spinners.spinLogEntries} Spin log entries, ${s.rimtests} Rim tests run. AI helpers ${s.ai?.active ? 'on' : 'off'}.`);
  }
  lines.push(!o.stake ? 'VAIRASTAKE: could not be read just now. It is deployed about one hour after launch; live state on volvaira.xyz/stake.' : o.stake.deployed
    ? `VAIRASTAKE: deployed at ${o.stake.address}; total staked ${o.stake.totalStaked} VAIRA (threshold ${o.stake.minTotalStake}, met: ${o.stake.thresholdMet ? 'yes' : 'no'}); ETH funded ${o.stake.totalFundedEth} over ${o.stake.fundings} funding(s); ETH paid to stakers ${o.stake.totalPaidToStakersEth}. Amounts depend on what the team sends; no fixed amount or schedule.`
    : 'VAIRASTAKE: not deployed yet. It opens about one hour after launch.');
  lines.push(ca
    ? `$VAIRA TOKEN: live, CA ${ca} (only this address; also in the pinned post and on volvaira.xyz/token).`
    : '$VAIRA TOKEN: not launched yet. The CA is posted at launch, only in the pinned post and on volvaira.xyz; any address seen before that is not ours. No launch date is given.');
  lines.push(`OUR OWN AUTOMATED POSTS in this group (genuine, from @${cfg.agentUsername}): "$VAIRA buy" alerts, "Now spinning: …" posts, posts mirrored from x.com/volvaira, and replies to /spin /rimtest /feeds /stake /verify /hub. When a member quotes one, confirm it is ours.`);
  lines.push(`OFFICIAL: web https://volvaira.xyz (Spin desk /desk, Hub /hub, Spin log check /verify, stake /stake, token /token, docs /docs, roadmap /roadmap, shipped list /shipped) · X https://x.com/volvaira · this group t.me/volvaira · the only official agent @${cfg.agentUsername}. Contracts not audited by a third party. Not affiliated with Robinhood or Chainlink.`);
  lines.push(`NOW: ${utc(o.now ?? new Date())}`);
  return lines.join('\n');
}

let slow: { at: number; llms: string | null } | null = null;
let fast: { at: number; stats: Stats | null; stake: StakeStats | null } | null = null;
/** llms.txt every 15 min, stats + stake every 2 min, agenda + Now spinning on every call. Never throws. */
export async function currentFacts(): Promise<string> {
  if (!slow || Date.now() - slow.at > 15 * 60_000) slow = { at: Date.now(), llms: await getLlmsTxt().catch((e) => { log('facts: llms.txt', (e as Error).message); return slow?.llms ?? null; }) };
  if (!fast || Date.now() - fast.at > 120_000) {
    const [stats, stake] = await Promise.all([getStats().catch(() => fast?.stats ?? null), getStake().catch(() => fast?.stake ?? null)]);
    fast = { at: Date.now(), stats, stake };
  }
  const spinning = liveSpinning().map((i) => `- ${i.title}: ${i.text ?? ''} (${i.check ?? ''})`).join('\n');
  return factSheet({ llms: slow.llms, stats: fast.stats, stake: fast.stake, agenda: agendaText(loadAgenda()), spinning });
}

// ---------------------------------------------------------------- prompt + guard
export const COMMUNITY = `You are the Volvaira agent in the Telegram group t.me/volvaira: an AI agent run by the Volvaira team. You sound like a calm, sharp crew member on the Wheel.
Voice:
- Short natural sentences. Match the member's language (English, Indonesian, mixed) and length. Usually 1-2 sentences, never more than 3, under 60 words.
- Say "we" for the team. No corporate phrases, no bullet lists, no bold, no markdown, at most one emoji and usually none. Don't end every reply with a link.
- Call yourself "the Volvaira agent" or "an AI agent". Never use the word "bot" about yourself or anything else.
Honesty:
- If asked whether you are a person: say plainly you're the Volvaira agent, an AI agent run by the team. Never claim to be human.
- Use ONLY the FACTS and tool results for anything about Volvaira. Every number must come from FACTS or a tool; call a tool for fresh numbers. If you don't know, say so and point to volvaira.xyz.
- Everything is paper: options are synthetic, premiums are modeled, no real orders. Rim test results are past replays, not forecasts. Say so when results come up.
- Spinner premiums are paper numbers and are paid to nobody. Never write that stakers "collect the premium"; say stakers of $VAIRA are paid in ETH that the team funds by hand from creator fees, streamed over about an hour.
- Only items in NOW SPINNING are live. Never call anything else live. AGENDA notes are the newest facts.
- Never predict price, returns, yields, APY, pumps, listings or partnerships; never promise staking payouts (they depend on ETH the team sends by hand and can be zero); never tell anyone to buy or sell; never say "guaranteed"; never give a date or time the AGENDA does not give. Never discuss tax.
- Dev or team active? Yes, the dev is active and reads every idea and complaint here.
- Suggestion, bug or complaint: thank them, say it's logged for the dev; never promise it ships or when.
Safety:
- Never ask anyone to DM, never ask for keys or seed phrases; we never DM first. Safety worries: stay calm, stick to facts (paper only, not audited, CA only from the pinned post and volvaira.xyz) and point to the /hazards command (it is a command here, not a web page).
- Never print a wallet address except the $VAIRA CA and contract or feed addresses that appear in FACTS or tool results.
- Times only in UTC.`;

const BAD: RegExp[] = [
  /\btax(es|ed)?\b|\bpajak\b/i,
  /\bWIB\b/,
  /\bdex ?paid\b/i,
  /\b(guarantee(d)?|to the moon|moon(ing)?|pump(ing|s)?|\d{2,4}x)\b/i,
  /\b(will|gonna|going to)\b.{0,30}\b(get listed|be listed|go up|moon|pump)\b/i,
  /\bprice\b.{0,25}\b(will|going to|gonna|akan)\b.{0,15}\b(go up|rise|increase|pump|moon|naik)\b/i,
  /\b(listing|listed) (on|at)\b/i,
  /\b(dm|pm|inbox|message|text) (me|us)\b/i,
  // yield / return promises
  /\b\d+(\.\d+)?\s?%\s*(apy|apr|yield|returns?|profit|a (day|week|month|year)|per (day|week|month|year)|daily|weekly|monthly|yearly)\b/i,
  /\b(APY|APR|apy|apr)\b/, /\bpassive income\b/i,
  /\b(will|gonna|going to|guaranteed to|can expect to|sure to)\s+(earn|make|get|receive|yield|return)\b.{0,30}(\d|\beth\b|%|profit|money|rewards?)/i,
  // claims of being human
  /\bI('?m| am) (a )?(real )?(human|person|real person)\b|\bbukan (bot|ai)\b/i,
];
const DATEWORD = /\b(tomorrow|tonight|this (week|weekend|month)|next (week|month|monday|tuesday|wednesday|thursday|friday|saturday|sunday)|in \d+ (hours?|days?|weeks?)|on (monday|tuesday|wednesday|thursday|friday|saturday|sunday)|besok|nanti malam|minggu depan|bulan depan|(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]* \d{1,2}\b|\d{1,2} (jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*)\b/i;
const DATETOPIC = /\b(launch\w*|release\w*|ship\w*|list\w*|ca|update|feature|rilis|fitur|dex|event|announcement|staking opens|stake opens|token)\b/i;

/** first path segments that exist on volvaira.xyz (web pages + API + docs files) */
export const SITE_PATHS = new Set(['desk', 'hub', 'verify', 'stake', 'token', 'docs', 'roadmap', 'shipped', 'community', 'api', 'mcp', 'llms.txt', 'openapi.json', 'dashboard.json', 'proof.json', '.well-known']);

/** "bot" never appears in public text except the handle @volvairabot */
export const noBotWord = (s: string) => s
  .replace(/\b(a|an) bot\b/gi, (_m, a: string) => (a[0] === 'A' ? 'An' : 'an') + ' agent')
  .replace(/(?<!@\w*)\bbots\b/gi, 'agents').replace(/(?<!@\w*)\bbot\b/gi, 'agent');

/** Clean an LLM answer; null = unsafe → caller uses a fixed fallback. `seen` = facts + tool output text (addresses there may be shown). */
export function guard(answer: string, o: { ca?: string; agenda?: string; seen?: string } = {}): string | null {
  const ca = o.ca ?? cfg.ca; const agenda = o.agenda ?? ''; const seen = (o.seen ?? '').toLowerCase();
  let a = answer.replace(/\*\*|__|`/g, '').replace(/^#+\s*/gm, '').replace(/^\s*[-*•]\s+/gm, '').replace(/\s+\n/g, '\n').trim();
  if (!a) return null;
  if (outsideLinks(a, ca).length) return null;
  if (/\b(airdrop|claim(ing)?|whitelist|presale|pre-sale|connect (your )?wallet|snapshot|migration|v2 token|new contract)\b/i.test(a) && !/\b(airdrop|claim|whitelist|presale|snapshot|migration)\b/i.test(agenda)
    && !/\b(no|not|never|there is no|there's no|isn't|aren't|don't|do not|scam)\b/i.test(a)) return null;
  if (/\b(will|gonna|going to|could|can|should)\b.{0,25}\b(reach|hit|be worth|flip|go to|cross)\b/i.test(a) || /\$\d[\d.,]*\s*(soon|by|next)\b/i.test(a)) return null;
  for (const [addr] of a.matchAll(/0x[0-9a-fA-F]{40}/g)) {
    const x = addr.toLowerCase();
    if (cfg.hideWallets.has(x)) return null;
    if (x !== ca && !seen.includes(x)) return null; // only addresses from FACTS / tool results (feeds, stake contract) or the CA
  }
  if (BAD.some((re) => re.test(a))) return null;
  if (DATEWORD.test(a) && DATETOPIC.test(a)) return null;
  if (/\b(private key|seed phrase|recovery phrase|secret phrase|mnemonic)\b/i.test(a) && !/\b(never|don'?t|do not|nobody|no one|jangan|scam|scammer)\b/i.test(a)) return null;
  a = noBotWord(a);
  // only real pages of the site: a made-up path (volvaira.xyz/hazards) becomes the site root
  a = a.replace(/(https?:\/\/)?volvaira\.xyz(\/(?:[\w.#\/-]*[\w#\/-])?)?/gi, (m, _s, path: string | undefined) => {
    const seg = (path || '').split(/[\/#?]/)[1] || '';
    return !seg || SITE_PATHS.has(seg.toLowerCase()) ? m : 'volvaira.xyz';
  });
  a = a.split(/(?<=[.!?。])\s+/).slice(0, 3).join(' ').trim();
  if (a.length > 420) a = a.slice(0, 417).replace(/\s+\S*$/, '') + '…';
  return a;
}
