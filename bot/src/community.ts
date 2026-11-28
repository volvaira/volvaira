// Community chat behaviour (group guide §0 + §3):
//  - the agent speaks only when mentioned, replied to, asked a direct question about Volvaira, asked "dev active?", or given
//    feedback; small talk ("gm", "lol") is left to the humans. 1 reply per member per 20 s, at most 40 per hour.
//  - one-word link requests (X, CA, web, chart, links, tg) get the official link at once, no LLM
//  - "dev active?" and "are you a bot?" are answered by code with LIVE proof (latest Spin log tick + latest live item)
//  - ideas, bugs and complaints → feedback.jsonl + "logged for the dev" + forwarded to the owners (the agent never changes code)
//  - everything else → the LLM with live facts + tools, through guard(); unsafe or failed → a fixed honest fallback
import type { Bot, Context } from 'grammy';
import { cfg, log, X_URL, TG_URL, CHART_URL } from './config.js';
import { ago, code, esc, link } from './format.js';
import { chatWithTools, COMMUNITY, currentFacts, guard, liveTools } from './llm.js';
import { agendaText, loadAgenda } from './agenda.js';
import { appendJsonl } from './store.js';
import { caMsg, linksMsg } from './commands.js';
import { getSpinlog, actionText } from './api.js';
import { latestLive, type SpinItem } from './spinning.js';
import { isAdmin, isGroup } from './moderate.js';

const opts = { parse_mode: 'HTML' as const, link_preview_options: { is_disabled: true } };

export const FEEDBACK = /\b(bug|bugs|broken|error|errors|doesn'?t work|not working|isn'?t working|fix|issue|problem|slow|laggy|wrong|crash(es|ed)?|fail(s|ed|ing)?|should (add|have|be|support)|please add|add support|feature request|suggest(ion)?|idea|would be (nice|great|cool)|can you add|complain(t)?|simplif(y|ied)|simpler|complicated|confus(ing|ed)|hard to (understand|use|follow)|(don'?t|do not|can'?t) understand|no idea what|too technical|too complex|feedback)\b|\b(saran|usul|usulan|lemot|lambat|ga bisa|gak bisa|nggak bisa|ngga bisa|tidak bisa|masukan|keluhan|rusak|gagal|ribet|bingung|susah|rumit|ga ngerti|gak ngerti|nggak ngerti|ngga ngerti|tidak mengerti|kurang jelas)\b/i;

export const DEV_ACTIVE = /\b(dev|devs|devnya|developer|developers|team|tim|timnya)\b.{0,25}\b(active|alive|here|around|working|still|building|aktif|masih|ada|kerja)\b|\b(is|are)\b.{0,10}\b(the )?(dev|devs|team)\b.{0,10}\b(active|alive|here|around|gone|dead)\b|\b(dev|team) (gone|dead|left|rugged|ngilang|kabur)\b|\b(any|ada) (dev|devs)\b|\bproject (dead|mati|abandoned)\b|\bis (this|it|the project) dead\b/i;

const ID_WORDS = /\b(aku|saya|gw|gue|kamu|gak|ga|nggak|ngga|enggak|yang|apa|apakah|kapan|gimana|bagaimana|bisa|ini|itu|dong|nih|aja|udah|sudah|masih|kok|sih|banget|tolong|kenapa|mau|dan|atau|devnya|tidak|belum)\b/i;
export const isIndonesian = (t: string) => ID_WORDS.test(t);
type Lang = 'en' | 'id';

/** "are you a bot / AI / real person?" */
export const BOT_Q = /\b(are|r) (you|u) (a |an )?(bot|ai|robot|real|human|person)\b|\b(kamu|lu|lo|elu) (itu )?(bot|ai|robot|manusia|orang)\b|\bis this (a )?bot\b|\b(u|you) a bot\b/i;

// ---------------------------------------------------------------- live proof for "dev active?"
export interface Proof { tickAt: string; spinner: string; action: string; roundId: string }
export type ProofFn = () => Promise<Proof | null>;
export const liveProof: ProofFn = async () => {
  const d = await getSpinlog(undefined, 1);
  const e = d?.entries?.[0];
  return e ? { tickAt: e.at, spinner: e.spinner, action: e.action, roundId: e.roundId } : null;
};

const page = (path: string) => link(cfg.site + path, 'volvaira.xyz' + path);
function latestLine(it: SpinItem | null, lang: Lang): string {
  if (!it) return '';
  return (lang === 'id' ? 'Terbaru di Wheel: ' : 'Latest on the Wheel: ') + esc(it.title) + (it.check ? ` · ${link(it.check, it.check.replace(/^https?:\/\//, ''))}` : '');
}
function proofLine(p: Proof | null, lang: Lang, now = Date.now()): string {
  if (!p) return lang === 'id' ? `Angka live: ${page('/hub')}` : `Live numbers: ${page('/hub')}`;
  const what = `${esc(p.spinner)} ${esc(actionText(p.action))}, Chainlink round ${code(p.roundId)}`;
  return lang === 'id'
    ? `Bukti barusan: house spinner terakhir jalan ${esc(ago(p.tickAt, now, 'id'))} (${what}). Cek sendiri: ${page('/verify')}`
    : `Proof from just now: the house spinners last ticked ${esc(ago(p.tickAt, now))} (${what}). Check it yourself: ${page('/verify')}`;
}

export function devAnswerHtml(lang: Lang, p: Proof | null, latest: SpinItem | null, now = Date.now()): string {
  const head = lang === 'id'
    ? 'Iya, dev aktif dan membaca setiap ide dan keluhan di sini.'
    : 'Yes, the dev is active and reads every idea and complaint here.';
  return [head, proofLine(p, lang, now), latestLine(latest, lang)].filter(Boolean).join('\n');
}
export function agentAnswerHtml(lang: Lang, p: Proof | null, latest: SpinItem | null, now = Date.now()): string {
  const head = lang === 'id'
    ? `Aku agent Volvaira, AI agent yang dijalankan tim. Dev-nya aktif dan terus membangun.`
    : `I'm the Volvaira agent, an AI agent run by the team. The dev is active and building.`;
  return [head, proofLine(p, lang, now), latestLine(latest, lang)].filter(Boolean).join('\n');
}

export const FEEDBACK_ANSWER: Record<Lang, string> = {
  en: 'Thanks, logged for the dev. Every idea and complaint here gets read.',
  id: 'Makasih, sudah dicatat untuk dev. Setiap ide dan keluhan di sini dibaca.',
};
export const SAFE_FALLBACK: Record<Lang, string> = {
  en: 'Facts first: everything on Volvaira is paper (no real orders), the contracts are not audited, and the CA only comes from the pinned post and volvaira.xyz. We never DM first and never ask for keys. More: /hazards',
  id: 'Faktanya: semua di Volvaira itu paper (tidak ada order asli), kontraknya belum diaudit, dan CA hanya dari pesan pin dan volvaira.xyz. Kami nggak pernah DM duluan dan nggak pernah minta key. Info: /hazards',
};
export const PRICE_FALLBACK: Record<Lang, string> = {
  en: "Nobody can tell you where a price or a payout goes, and we won't guess. What's live you can check yourself: /hub, /stake and the Spin log on volvaira.xyz/verify.",
  id: 'Soal harga atau hasil ke depan nggak ada yang tahu, dan kami nggak nebak. Yang live bisa dicek sendiri: /hub, /stake dan Spin log di volvaira.xyz/verify.',
};
export const CHAT_FALLBACK: Record<Lang, string> = {
  en: "Here and reading. I couldn't pull a good answer just now; try /spin, /rimtest or /hub, or look at volvaira.xyz.",
  id: 'Ada di sini. Barusan aku belum dapat jawaban yang pas; coba /spin, /rimtest atau /hub, atau buka volvaira.xyz.',
};
const SAFETY_Q = /\b(scam|scammer|rug|safe|aman|seed|private key|dm|dmed|support|admin|phish\w*|hack\w*|drain\w*|legit|audit\w*)\b/i;
const PRICE_Q = /\b(moon|pump|\d{2,4}x|price|harga|naik|turun|dump|ath|target|prediction|prediksi|apy|apr|yield|return|profit|cuan)\b/i;

/** 1 reply per member per perUserMs, at most perHour replies per rolling hour */
export class Throttle {
  private last = new Map<number, number>();
  private sent: number[] = [];
  constructor(private perUserMs = 20_000, private perHour = 40) {}
  allow(user: number, now = Date.now()): boolean {
    if ((this.last.get(user) ?? -Infinity) > now - this.perUserMs) return false;
    while (this.sent.length && this.sent[0] <= now - 3600_000) this.sent.shift();
    if (this.sent.length >= this.perHour) return false;
    this.last.set(user, now); this.sent.push(now);
    return true;
  }
}

export function logFeedback(entry: Record<string, unknown>, file = cfg.feedbackFile) { appendJsonl(file, entry); }

// a direct question about the project: ends with "?" or starts with a question word, and talks about Volvaira things
const QWORD = /^(what|whats|what's|how|when|where|why|who|which|is|are|can|could|does|do|did|will|should|any|anyone|apa|apakah|kapan|gimana|bagaimana|berapa|dimana|di mana|kenapa|mengapa|siapa|bisa|ada|boleh|udah|sudah)\b/i;
const TOPIC = /\b(volvaira|vaira|\$vaira|wheel|spinner|spinners|spin|spins|spin ?log|rim ?test|backtest|spin ?desk|hub|premium|premiums|put|puts|call|calls|strike|strikes|tenor|breaker|option|options|black-?scholes|chainlink|feed|feeds|round ?id|paper|nvda|tsla|spy|stock|stocks|token|ca|contract|kontrak|price|harga|mc|market ?cap|chart|stake|staking|staker|stakers|vairastake|eth|fees?|creator fee|dev|devs|team|tim|launch|pons|holder|holders|agent|ai|safe|aman|rug|scam|audit|airdrop|dex|roadmap|revolution|docs|api|mcp|robinhood|project|proyek|website|web|site|app|fitur|feature|hazards?|alert|alerts|buy|sell)\b/i;
export const isDirectQuestion = (t: string) => (/\?\s*$/.test(t.trim()) || QWORD.test(t.trim())) && TOPIC.test(t);

/** should the agent answer this group message? */
export function shouldReply(text: string, o: { toAgent: boolean; senderIsAdmin: boolean }): boolean {
  if (o.toAgent) return true;
  if (o.senderIsAdmin) return false;
  return isDirectQuestion(text) || DEV_ACTIVE.test(text) || BOT_Q.test(text) || (FEEDBACK.test(text) && TOPIC.test(text));
}

export interface Extra { quoted?: string; quotedFromAgent?: boolean }
export type Ask = (sys: string, user: string) => Promise<string | { text: string; seen?: string }>;
export const liveAsk: Ask = async (sys, user) => { const r = await chatWithTools(sys, user, liveTools()); return { text: r.text, seen: r.seen }; };

export type ReplyKind = 'dev' | 'agent' | 'feedback' | 'chat';
/** decide the reply for one member message. ask = LLM call, proof = live proof read (both injected for tests). */
export async function replyFor(text: string, ask: Ask, extra: Extra = {}, proof: ProofFn = liveProof):
  Promise<{ html: string; kind: ReplyKind; source: 'fixed' | 'llm' | 'fallback'; proofOk?: boolean }> {
  const lang: Lang = isIndonesian(text) ? 'id' : 'en';
  if (DEV_ACTIVE.test(text) || BOT_Q.test(text)) {
    const p = await proof().catch((e) => { log('dev proof', (e as Error).message); return null; });
    const kind: ReplyKind = BOT_Q.test(text) ? 'agent' : 'dev';
    return { html: (kind === 'agent' ? agentAnswerHtml : devAnswerHtml)(lang, p, latestLive()), kind, source: 'fixed', proofOk: !!p };
  }
  const fb = FEEDBACK.test(text);
  const kind: ReplyKind = fb ? 'feedback' : 'chat';
  try {
    const facts = await currentFacts();
    const quoted = extra.quoted ? `\nTHEY ARE REPLYING TO ${extra.quotedFromAgent ? `A POST BY OUR OWN AGENT @${cfg.agentUsername} (genuine, ours)` : 'A MESSAGE FROM ANOTHER MEMBER'}: ${extra.quoted.slice(0, 700)}` : '';
    const r = await ask(COMMUNITY + '\n\nFACTS:\n' + facts,
      `MEMBER MESSAGE${fb ? ' (looks like a suggestion, bug or complaint; it has already been logged for the dev)' : ''}: ${text.slice(0, 600)}${quoted}`);
    const raw = typeof r === 'string' ? r : r.text; const seen = facts + '\n' + (typeof r === 'string' ? '' : r.seen ?? '');
    let a = guard(raw, { agenda: agendaText(loadAgenda()), seen });
    if (a) {
      if (fb && !/logged|dicatat|catat|noted|dev/i.test(a)) a += lang === 'id' ? ' Sudah dicatat untuk dev.' : ' Logged for the dev.';
      return { html: esc(a), kind, source: 'llm' };
    }
    log('guard rejected an answer:', raw.replace(/\s+/g, ' ').slice(0, 300));
    appendJsonl(cfg.chatLogFile, { dir: 'guard', text: text.slice(0, 300), rejected: raw.slice(0, 1000) });
  } catch (e) { log('community llm', (e as Error).message); }
  const fixed = fb ? FEEDBACK_ANSWER[lang] : SAFETY_Q.test(text) ? SAFE_FALLBACK[lang] : PRICE_Q.test(text) ? PRICE_FALLBACK[lang] : CHAT_FALLBACK[lang];
  return { html: esc(fixed), kind, source: 'fallback' };
}

/** one-word link requests get the official link straight away */
export function quickReply(text: string, ca = cfg.ca): string | null {
  const k = text.trim().toLowerCase().replace(/[?!.\s]+$/g, '').replace(/^(the |your |ur |pls |please )/, '');
  const WEB = link(cfg.site, 'volvaira.xyz');
  if (/^(x|twitter|x link|twitter link|link x|x acc|x account|socials?)$/.test(k)) return `Our X: ${link(X_URL, 'x.com/volvaira')}`;
  if (/^(ca|contract|contract address|address|token address)$/.test(k)) return caMsg(ca);
  if (/^(web|website|site|webs|link web|dapp|app)$/.test(k)) return `Website: ${WEB} · build a spinner on the ${link(cfg.site + '/desk', 'Spin desk')}.`;
  if (/^(chart|dex|dexscreener|ds|dexs)$/.test(k)) return ca ? `Chart: ${link(CHART_URL(ca), 'DexScreener')} · CA only from /ca or ${link(cfg.site + '/token', 'volvaira.xyz/token')}.` : 'The chart link comes with the CA at launch, from the pinned post and volvaira.xyz.';
  if (/^(tg|telegram|tg link|group|chat link)$/.test(k)) return `Telegram: ${link(TG_URL, 't.me/volvaira')} (you're in it). Official agent: @${cfg.agentUsername}.`;
  if (/^(links?|all links|official links?|info)$/.test(k)) return linksMsg(ca);
  return null;
}

/** every logged idea / complaint also goes to the owners in private (VOLVAIRA_OWNER_IDS; they must have pressed Start once) */
const forwarded = new Map<string, { day: string; n: number }>();
export async function forwardToOwners(bot: Bot, e: { kind: string; name?: string; from?: unknown; link?: string; text: string }) {
  const day = new Date().toISOString().slice(0, 10); const k = String(e.from ?? '?');
  const f = forwarded.get(k); const n = f && f.day === day ? f.n + 1 : 1; forwarded.set(k, { day, n });
  if (n > 5) return;
  const label = e.kind === 'nudge' ? 'Nudge' : e.kind === 'dev-check' ? 'Dev check (API unreachable)' : 'Feedback';
  for (const id of cfg.ownerIds) {
    await bot.api.sendMessage(Number(id), `<b>${label}</b> from ${esc(e.name || String(e.from ?? '?'))}${e.link ? ` · ${link(e.link, 'open')}` : ''}\n\n${esc(e.text.slice(0, 1500))}`, opts).catch((err) => log('owner forward failed', err.message));
  }
}

const msgLink = (m: { message_id: number }) => `https://t.me/${cfg.groupUsername}/${m.message_id}`;

export function installCommunity(bot: Bot) {
  bot.command('nudge', async (ctx) => {
    const t = String(ctx.match ?? '').trim();
    const rp = ctx.msg ? { message_id: ctx.msg.message_id, allow_sending_without_reply: true } : undefined;
    if (!isGroup(ctx.chat) && !cfg.ownerIds.has(String(ctx.from?.id))) return ctx.reply(`Send nudges in the group: t.me/${cfg.groupUsername}`, { reply_parameters: rp });
    if (!t) return ctx.reply('Send it like this: <code>/nudge let me pick a monthly tenor</code>', { ...opts, reply_parameters: rp });
    const e = { kind: 'nudge', chat: ctx.chat?.id, from: ctx.from?.username ?? ctx.from?.id, name: [ctx.from?.first_name, ctx.from?.last_name].filter(Boolean).join(' '), msg: ctx.msg?.message_id, link: ctx.msg ? msgLink(ctx.msg) : undefined, text: t.slice(0, 1000) };
    logFeedback(e); void forwardToOwners(bot, e);
    log(`feedback: nudge from ${ctx.from?.id}`);
    return ctx.reply(isIndonesian(t) ? 'Sudah dicatat untuk dev. Makasih, setiap masukan dibaca satu per satu.' : 'Logged for the dev. Thanks, every nudge is read one by one.', { ...opts, reply_parameters: rp });
  });

  const throttle = new Throttle(20_000, 40);
  bot.on('message:text', async (ctx: Context, next) => {
    const c = ctx.chat; const m = ctx.msg; const from = ctx.from;
    if (!c || !m || !from || !isGroup(c)) return next();
    const text = (m.text ?? '').trim();
    if (from.is_bot || text.startsWith('/') || m.sender_chat) return;
    const rpl = { message_id: m.message_id, allow_sending_without_reply: true };
    const quick = quickReply(text);
    if (quick) {
      if (!throttle.allow(from.id)) return;
      return void ctx.reply(quick, { ...opts, reply_parameters: rpl }).catch((e) => log('quick reply failed', e.message));
    }
    if (text.length < 2) return;
    const name = [from.first_name, from.last_name].filter(Boolean).join(' ');
    if (FEEDBACK.test(text)) {
      const entry = { kind: 'chat', chat: c.id, from: from.username ?? from.id, name, msg: m.message_id, link: msgLink(m), text: text.slice(0, 1000) };
      logFeedback(entry); log(`feedback: chat msg ${m.message_id}`);
      void forwardToOwners(bot, entry);
    }
    const rt = m.reply_to_message;
    const toAgent = rt?.from?.id === ctx.me.id || text.toLowerCase().includes('@' + cfg.agentUsername);
    const admin = toAgent ? false : await isAdmin(bot, c.id, from.id);
    if (!shouldReply(text, { toAgent, senderIsAdmin: admin })) return;
    if (!throttle.allow(from.id)) return;
    await ctx.replyWithChatAction('typing').catch(() => {});
    const quoted = rt ? (rt.text ?? rt.caption ?? '') : (m.quote?.text ?? '');
    const r = await replyFor(text, liveAsk, { quoted: quoted || undefined, quotedFromAgent: rt?.from?.id === ctx.me.id });
    if ((r.kind === 'dev' || r.kind === 'agent') && r.proofOk === false) void forwardToOwners(bot, { kind: 'dev-check', name, from: from.username ?? from.id, link: msgLink(m), text });
    appendJsonl(cfg.chatLogFile, { dir: 'reply', chat: c.id, to: m.message_id, kind: r.kind, source: r.source });
    await ctx.reply(r.html, { ...opts, reply_parameters: rpl })
      .then(() => log(`community: replied to ${m.message_id} (${r.kind}, ${r.source})`))
      .catch((e) => log('community reply failed', e.message));
  });
}
