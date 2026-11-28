// Group moderation (group guide §3), decided in code, never by the LLM.
// Text and names are normalized first (NFKC, look-alike letters, invisible characters, "re.launching t0kens").
//   promo / listing / "DM me" / vote and trending sellers / shilling other coins / links outside the official places / forwards
//     → delete + a warning that deletes itself after 60 s; a second offence within 24 h = ban
//   scam (keys, seed phrase, "validate your wallet", fake airdrop / migration / redeploy, private holders group) → instant ban
//   account name posing as Volvaira or its staff (Dev, Admin, Owner, CEO, Support…) → message removed + ban
// Admin messages, anonymous-admin messages, the agent's own messages, plain addresses and real commands are never touched.
import type { Bot, Context } from 'grammy';
import { cfg, log } from './config.js';
import { appendJsonl, readJson, writeJson } from './store.js';

const R = String.raw;

/** undo look-alike tricks before matching: "𝖥𝖺𝗇𝖼𝗒" → "Fancy", "hoIders" (capital I) → "holders", zero-width characters dropped */
export const unglyph = (t: string) => t.normalize('NFKC')
  .replace(/[​-‏⁠-⁤﻿­]/g, '')
  .replace(/[аеорсухі]/g, (c) => ({ 'а': 'a', 'е': 'e', 'о': 'o', 'р': 'p', 'с': 'c', 'у': 'y', 'х': 'x', 'і': 'i' } as Record<string, string>)[c] ?? c) // Cyrillic look-alikes
  .replace(/(?<=[a-z])I(?=[a-z])/g, 'l');

/** copy used only for scam/promo matching: "re.launching t0kens" → "relaunching tokens", "air.drop" → "airdrop" */
export const squash = (t: string) => t.replace(/(?<=\p{L})[.\-_*](?=\p{L})/gu, '').replace(/(?<=\p{L})0(?=\p{L})|(?<=\b[a-z]{1,3})0(?=[a-z]{2})/giu, 'o');

// promo words that are fine inside a member's own question ("what's the marketing plan?", "any listing news?")
const PROMO_SOFT = new RegExp([
  R`\bpromot(e|es|ed|ion|ions|ing|er)\b`, R`\bpromosi(kan)?\b`, R`\bmarketing\b`, R`\bmarketer\b`, R`\bpartnerships?\b`,
  R`\bcollab(oration|orate|s)?\b`, R`\bkerja ?sama\b`, R`\bkols?\b`, R`\blisting services?\b`,
].join('|'), 'i');

// promo shapes that are promo even as a question
export const PROMO = new RegExp([
  R`\bshill(er|ers|ing)?\b`, R`\bvolume bots?\b`, R`\binstant (chart )?volume\b`, R`\bchart volume\b`,
  R`\b(get|got|put|make|getting)\b.{0,25}\btrending\b`, R`\bdex ?screener (trend|boost)`, R`\bcoingecko listing\b`,
  R`\b(dm|inbox|pm|message|chat|text) me\b`, R`\bcheck (my |your )?(dm|inbox|pm)s?\b`, R`\bcontact me\b`, R`\bhire me\b`,
  R`\b(dm|pm|chat) (aku|saya|gw|gue)\b`, R`\bjapri\b`, R`\bhubungi (aku|saya|kami)\b`, R`\bcek (dm|inbox)\b`, R`\bdm for\b`,
  R`\bgrow(th)? (your|the) (project|community)\b`, R`\bboost (your|the)\b`, R`\bjasa (promo|promosi|marketing|trending|listing)\b`,
  R`\b(give|giving|gave)\b.{0,10}\b(your|the|this) (project|token|coin)\b.{0,20}\b(push|boost|pump)\b`, R`\b(solid|real|massive|big) push\b`,
  R`\bjoin\b.{0,20}@(?!${cfg.groupUsername}\b|${cfg.agentUsername}\b)\w{4,}`, R`\bhit me up\b`, R`\bsend me a (message|dm|pm)\b`,
  // vote / trending sellers
  R`\b(rocket|fire|bullish)?\s*votes?\b.{0,40}\b(project|token|coin|pay|paid|payment|before|start|real)\b`,
  R`\b(add|get|bring|deliver|take|boost)\b.{0,30}\b\d{2,5}\b.{0,15}\bvotes?\b`,
  R`\breal (people|users|holders|engagement|members|buyers)\b`, R`\bmore eyes on\b`, R`\bbefore (you )?pay(ment)?\b`,
  R`\b(feature[ds]?|listed|trending|spotlight)\b.{0,25}\b(coin ?trending|cointrending|coinsniper|coinvote|coinmooner|dextools|top100token|gemfinder)\b`,
  R`\bcoin ?trending\b`, R`@\w*(trending|promo|calls|listing|marketing|shill|votes?)\w*`,
  R`\bcalls? (channel|group|chat)s?\b`, R`\bfollow ?(back|4 ?follow|for ?follow)\b`, R`\bf4f\b`, R`\bsub4sub\b`,
  R`\b(i|we) can (bring|get|give) (you )?(more |real |active )?(holders|buyers|volume|members|investors)\b`,
  R`\bpaid (promo|promotion|post|posts|call|calls|ads?)\b`, R`\bpro\s+motion\b`, R`\bmarketing (manager|team|agency|head|lead)\b`, R`\b(need|want)\b.{0,15}\b(project )?(promo|promotion|pro\s+motion|marketing)\b`, R`\b(pump|raid) (group|team|service)\b`, R`\d+\+? ?(telegram )?kols\b`,
  // CTO-group spam, signal shills, other coins' tools
  R`@\w*cto\b`, R`\bcommunity take ?over\b`, R`(^|\s)cto\s*$`,
  R`\b(follow|join)\b.{0,15}\b(him|her|them|this guy|my guy)\b`, R`\b(gives?|shares?|drops?|posts?)\b.{0,20}\b(good |quality |great |early |best )?(signals?|calls|alpha|plays)\b`,
  R`\b(early plays|catching early|he'?s legit|his legit|she'?s legit)\b`,
  R`\bape\b.{0,25}\balready\b`, R`@(?!${cfg.agentUsername}\b)\w+bot\b`, R`\badd\b.{0,25}\bbot\b.{0,40}\b(buy|vote|voted|trend\w*|multi)\b`,
  R`\b(check|chek|cek)\s+(out\s+)?(your|ur|my)\s+(dm|dms|inbox|pm)\b`, R`\bi('?ll| will)? send (you|u) something\b`,
  R`\b(gem ?pump|diamond ?trend\w*|dexvra|fourtis\w*|coin ?hunt|coinscope|coinboom|coin ?moon|freshcoins|coinalpha|cmc ?trend\w*)\b`,
  R`\b(should|must|need to|needs to|gotta|pls|please|gonna|will)\b.{0,20}\b(be )?(listed|list it)\b.{0,20}\b(on|in)\b`,
  R`\b(list|listing|listed)\b.{0,15}\b(on|in)\b.{0,15}\b(coinmarketcap|coingecko|cmc|cg|trending|cointrending)\b`,
  R`\b(read|check|see)\s+(my\s+)?bio\b`, R`\bincrease (your|ur) portfolio\b`, R`\$\s?\d[\d,.]*k?\s*(→|->|=>|to)\s*\$\s?\d`,
  R`\b\d{2,5}\s?(x\b|❎).{0,40}\b(profit|done|printed|entry|gains?|plays?)\b`,
].join('|'), 'iu');

/** a handle that sells calls/promo (@Crypto_KingCall) or a push to contact "big investors" */
const HANDLE_PROMO = /@\w*(calls?|caller|trending|promo|listing|shill|signals?|pumps?)\w*|\b(call|contact|dm|ping|message)\s+(the\s+)?(big\s+)?(investors|whales|kols?|callers)\b/iu;

// scams: keys, fake support, wallet "validation", fake airdrops / migrations / redeploys, private holders groups → ban on sight
export const SCAM = new RegExp([
  R`\b(send|share|enter|give|drop|paste|import|type|submit|kirim)\b.{0,25}\b(seed|private key|recovery phrase|secret phrase|mnemonic|12 words|24 words)\b`,
  R`\b(validate|rectify|synchroni[sz]e|restore|unlock)\b.{0,6}\b(your|ur) wallets?\b`,
  R`\bwallet ?connect\b.{0,30}\b(fix|sync|issue|support|validate)\b`,
  R`\bclaim (your|free|ur)\b.{0,20}\b(airdrop|reward|rewards|allocation|giveaway)\b`,
  R`\b(support|help) ?(desk|ticket|team)\b.{0,30}\b(dm|inbox|contact|message|link)\b`,
  R`\b(double|2x) your (eth|crypto|tokens)\b`,
  R`\bre-?deploy(ing|ed|ment)?\b.{0,30}\b(ca|contract|token)\b`,
  R`\b(migrat(e|ion|ing)|relaunch(ing)?|new ca|v2 token)\b.{0,60}\b(airdrop\w*|snapshot|holders?|regist\w*|claim)\b`,
  R`\b(to )?regist(er|ration)\b.{0,40}\b(airdrop|wallet|holders?)\b`,
  R`\bprivate\b.{0,15}\b(holders?|whales?|vip|alpha|investors?|stakers?)\b.{0,10}\b(group|chat|channel)\b`,
  R`\bwhales? (chat|group|channel)\b`,
  R`\b(send|dm|message|text|pm)\b.{0,4}\bme\b.{0,40}\b(add(ed)?|invite)\b`,
  R`\bclean ca\b`, R`\b(swap|exchange|migrate|convert)\b.{0,30}\bold\b.{0,15}\btokens?\b`,
  R`\b(relaunch\w*|v2 tokens?)\b.{0,120}\b(airdrop\w*|swap|holding)\b`,
  R`\b(giv(e|ing)\s*(away|out)|free)\b.{0,40}\b(sol|eth|btc|usdt|usdc|usdg|crypto|tokens?|coins?|airdrop)\b.{0,60}\b(first|private|dm|pm|inbox|message|text|contact)\b`,
  R`\b(private|dm|pm|inbox|message|text)\s+me\b.{0,40}\b(free|giv(e|ing)|send|reward|bonus)\b`,
  R`\b(birthday|bday)\b.{0,60}\b(giv(e|ing)|free|send)\b`,
  R`\b(i can|i will|i'?ll|let me)\s+(teach|show|help|mentor|coach)\s+(you|u)\b.{0,60}\b(dm|pm|inbox|message|text|contact)\b`,
  R`\b(made|make|earn(ed)?|profit(ed)?)\b.{0,20}\$?\d+[\d,.]*\s*k?\b.{0,60}\b(dm|pm|inbox)\s*(me|now)?\b`,
  R`\b(learn|teach)\w*\b.{0,30}\b(rug ?pull|rugging|scam|drain)\w*\b`,
  // staking bait specific to a staking project: "stake here for 5x", "staking portal, connect wallet"
  R`\b(staking|stake|reward) (portal|dapp|site|link)\b.{0,40}\b(connect|claim|validate|here|dm)\b`,
].join('|'), 'iu');

const WARNING_WORDS = /\b(never|don'?t|do not|dont|jangan|no one|nobody|beware|hati[- ]hati|is this a scam|scam\?)/i;

/** display names / usernames of promo sellers: "Rubi Promo Owner", "Marketing Manager", "KOLs & Influencer", "AltDeck Sales 1" */
export const PROMO_NAME = /\b(promo(s|tion|ter)?|marketing|marketer|kols?|influencers?|influence|shill(er|ers)?|listings?|trending|votes?|callers?|read ?bio|\d{2,5} ?x)\b|caller\b|readbio|\b\w+ sales \d+\b|\bsales (team|manager|rep)\b/i;
export const promoName = (who: string) => PROMO_NAME.test(unglyph(who).replace(/[|_·•()&]+/g, ' '));

/** name / username claims to be Volvaira (0→o, 1/!/|→l, separators ignored) */
export function impersonates(who: string): boolean {
  const n = unglyph(who).toLowerCase().replace(/0/g, 'o').replace(/[1!|]/g, 'l');
  return n.replace(/[^a-z]/g, '').includes('volvaira') || /(^|[^a-z])vaira([^a-z]|$)/.test(n);
}

/** name poses as Volvaira staff (Volvaira + admin/support/dev/team/official…) */
export function impersonatesStaff(who: string): boolean {
  return impersonates(who) && /admin|support|help|dev|team|official|mod|staff|care|service|ceo|founder|owner/i.test(unglyph(who).replace(/volvaira|vaira/ig, ''));
}

/** a non-admin whose display name claims a staff role ("Dev", "Mesh || Co-Founder ||", "Hania_CEO"); "Dev Patel", "Team Rocket" pass */
const STAFF_SEGMENT = /^(the |official |project )?(owner|admin|administrator|dev|developer|founder|co-?founder|ceo|cto|coo|support|moderator|mod|team|official)( team| official)?$/i;
export const claimsStaff = (display: string) => {
  const name = unglyph(display).replace(/[\p{Extended_Pictographic}\u{FE0F}]/gu, ' ').trim();
  const segs = name.split(/\s*(?:[|•·()\[\]{}\/_]+|\s[-–—]\s)\s*/).map((s) => s.replace(/[^\p{L}\p{N}\s-]/gu, '').replace(/\s+/g, ' ').trim()).filter(Boolean);
  if (segs.some((s) => STAFF_SEGMENT.test(s))) return true;
  return /\s(admin|administrator|support|moderator|official)$/i.test(name);
};

// shilling another coin: a cashtag that is not $VAIRA, a base asset or a stock ticker we wheel, next to buy / gem / moon talk
const STOCKS = 'aapl|amd|amzn|crcl|crwv|dell|gme|googl|intc|meta|msft|mstr|mu|nbis|nvda|orcl|pltr|qqq|sgov|slv|sndk|spy|tsla|tsm|uso|hood';
const OTHER_TAG = new RegExp(R`\$(?!(?:vaira|eth|weth|usd|usdc|usdg|btc|${STOCKS})\b)[a-z][a-z0-9]{1,9}\b`, 'i');
const SHILL_WORDS = /\b(buy|buying|ape|aped|aping|gem|moon|mooning|pump|pumping|presale|stealth|launching|next \d+x|\d{2,4}x|send it|lfg|don'?t miss)\b/i;

// anything that looks like a link
const LINK = /\b(?:https?:\/\/[^\s<>"]+|www\.[^\s<>"]+|(?:t|telegram)\.me\/[^\s<>"]*|(?:[a-z0-9-]+\.)+(?:com|io|xyz|net|org|app|gg|fun|me|co|ai|dev|finance|live|pro|site|online|club|info|link|vip|cc|tv|to|ly|biz|money|exchange|trade)(?:\/[^\s<>"]*)?)/gi;

/** official places: volvaira.xyz, x.com/volvaira, t.me/volvaira(bot), Blockscout, Sourcify, Chainlink docs; Pons/DexScreener for the CA */
export function officialLink(raw: string, ca = cfg.ca): boolean {
  let s = raw.trim().replace(/[).,!?;:'"\]]+$/, '');
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
  let u: URL;
  try { u = new URL(s); } catch { return false; }
  const host = u.hostname.toLowerCase().replace(/^www\./, '');
  const seg = (u.pathname.split('/')[1] || '').toLowerCase();
  if (host === 'volvaira.xyz') return true;
  if (host === 'robinhoodchain.blockscout.com') return true;
  if (host === 'sourcify.dev' || host.endsWith('.sourcify.dev')) return true;
  if (host === 'docs.chain.link' || host === 'data.chain.link') return true;
  if ((host === 'x.com' || host === 'twitter.com') && seg === cfg.xHandle) return true;
  if ((host === 't.me' || host === 'telegram.me') && (seg === cfg.groupUsername || seg === cfg.agentUsername)) return true;
  if (ca && (host === 'ponsfamily.com' || host === 'dexscreener.com') && u.pathname.toLowerCase().includes(ca)) return true;
  return false;
}
export const outsideLinks = (text: string, ca = cfg.ca) => (text.match(LINK) || []).filter((l) => !officialLink(l, ca));

export type Verdict = null | 'promo' | 'link' | 'forward' | 'impersonation' | 'scam';

/** commands the agent really has; anything else starting with "/" is plain text and gets checked */
export const COMMANDS = /^\/(start|help|spin|rimtest|feeds|stake|verify|hub|ca|links|rules|hazards|nudge|flag|ban|id)(@\w+)?(\s|$)/i;
const QUESTION = /\?\s*$|^(how|what|whats|what's|when|where|why|who|is|are|can|could|will|would|did|does|do|should|any|apa|apakah|kapan|gimana|bagaimana)\b/i;
const BAIT = /(https?:\/\/|www\.|t\.me\/|@\w{4,})|\b(dm|pm|inbox|message|text|send) me\b|\bhit me up\b/i;
const CMD_PROMO = /\bcoin ?trending\b|\bcmc\b|@\w*(trending|promo|calls|listing|marketing|shill|votes?)\w*|\b(dm|pm|inbox|text) me\b|\bjasa (promo|promosi|marketing|trending|listing)\b/iu;

function strangerAddress(text: string, ca: string): boolean {
  return (text.match(/0x[0-9a-fA-F]{40}\b/g) || []).some((a) => a.toLowerCase() !== ca);
}

/** Pure decision for one non-admin message. */
export function classify(m: { text?: string; caption?: string; forwarded?: boolean; who?: string; display?: string }, ca = cfg.ca): Verdict {
  const text = unglyph(`${m.text ?? ''}\n${m.caption ?? ''}`.trim());
  const sq = squash(text);
  const isCmd = COMMANDS.test(m.text ?? '');
  // a question about airdrops / migrations / whale chats is a member asking, not a scammer, unless it carries bait
  const asking = QUESTION.test(text.trim()) && !BAIT.test(text);
  const scam = !!text && !isCmd && !asking && SCAM.test(sq) && !WARNING_WORDS.test(text);
  const who = m.who ? unglyph(m.who) : '';
  if (who && impersonates(who)) return scam ? 'scam' : 'impersonation';
  if (claimsStaff(m.display ?? m.who ?? '') && !isCmd) return scam ? 'scam' : 'impersonation';
  if (who && promoName(who) && !isCmd) return scam ? 'scam' : 'promo';
  if (m.forwarded) return 'forward';
  if (!text) return null;
  if (isCmd) { // a real command: only the words after it are checked (/nudge list us on CoinTrending)
    const body = squash(unglyph((m.text ?? '').replace(COMMANDS, ' ').trim()));
    if (body && (PROMO.test(body) || CMD_PROMO.test(body))) return 'promo';
    if (outsideLinks(body, ca).length && /(t\.me|telegram\.(me|dog)|discord\.(gg|com\/invite))\/|pump\.fun|dexscreener|dextools/i.test(body)) return 'promo';
    return null;
  }
  if (scam) return 'scam';
  if (PROMO.test(sq) || HANDLE_PROMO.test(text)) return 'promo';
  if (!asking && PROMO_SOFT.test(sq)) return 'promo';
  if (SHILL_WORDS.test(text) && (OTHER_TAG.test(text) || strangerAddress(text, ca))) return 'promo';
  if (outsideLinks(text, ca).length) return 'link';
  return null;
}

export function warning(v: Exclude<Verdict, null>, name: string): string {
  if (v === 'scam') return `Removed and banned ${name}: that was a scam. We never ask for keys or seed phrases, and nobody needs to "validate" a wallet.`;
  if (v === 'impersonation') return `Removed ${name}: the account name poses as Volvaira or its staff. The only official agent is @${cfg.agentUsername}. Admins never DM first and never ask for keys.`;
  if (v === 'forward') return `Removed a forwarded message from ${name}: forwards from other chats are not allowed here.`;
  if (v === 'link') return `Removed a message from ${name}: links outside volvaira.xyz, x.com/volvaira and Blockscout are not allowed here.`;
  return `Removed a message from ${name}: promo, listing, vote and "DM me" offers are not allowed here. Admins never DM first.`;
}

export const isGroup = (chat: { id: number; username?: string } | undefined) =>
  !!chat && (String(chat.id) === cfg.group || ('@' + (chat.username || '').toLowerCase()) === cfg.group.toLowerCase());

const adminCache = new Map<number, { at: number; ok: boolean }>();
export async function isAdmin(bot: Bot, chatId: number, userId: number): Promise<boolean> {
  const hit = adminCache.get(userId);
  if (hit && Date.now() - hit.at < 10 * 60_000) return hit.ok;
  let ok = false;
  try { const m = await bot.api.getChatMember(chatId, userId); ok = m.status === 'creator' || m.status === 'administrator'; } catch { ok = false; }
  adminCache.set(userId, { at: Date.now(), ok });
  return ok;
}

/** the same long line 3+ times within 2 h from one member = flood */
export class Repeats {
  private m = new Map<number, { text: string; times: number[] }>();
  hit(user: number, text: string, now = Date.now()): number {
    const k = text.trim().toLowerCase().replace(/\s+/g, ' ');
    if (k.length < 4) return 0;
    const e = this.m.get(user);
    const times = e && e.text === k ? e.times.filter((t) => t > now - 2 * 3600_000) : [];
    times.push(now); this.m.set(user, { text: k, times });
    if (this.m.size > 5000) this.m.clear();
    return times.length;
  }
}
const repeats = new Repeats();

// ---------------------------------------------------------------- strikes (24 h window, persisted)
export class Strikes {
  private m: Record<string, number[]>;
  constructor(private file?: string) { this.m = file ? readJson<Record<string, number[]>>(file, {}) : {}; }
  /** add one strike; returns the number of strikes in the last 24 h (this one included) */
  add(user: number, now = Date.now()): number {
    const k = String(user);
    const list = (this.m[k] || []).filter((t) => t > now - 24 * 3600_000);
    list.push(now); this.m[k] = list;
    for (const [u, l] of Object.entries(this.m)) if (!l.some((t) => t > now - 24 * 3600_000)) delete this.m[u];
    if (this.file) { try { writeJson(this.file, this.m); } catch (e) { log('strikes save failed', (e as Error).message); } }
    return list.length;
  }
}

/** scam and fake staff/project names: ban at once. Everything else: warn first, ban on the 2nd strike within 24 h. */
export function decide(v: Exclude<Verdict, null>, strikes24h: number): 'warn' | 'ban' {
  if (v === 'scam' || v === 'impersonation') return 'ban';
  return strikes24h >= 2 ? 'ban' : 'warn';
}

export const strikes = new Strikes(cfg.strikesFile);

/** delete a message, add a strike, warn or ban. Used by auto-moderation, /flag and /ban. */
export async function enforce(bot: Bot, chatId: number, msgId: number | null, user: { id: number; username?: string; first_name?: string },
  v: Exclude<Verdict, null> | 'flagged' | 'admin', why: string): Promise<'warn' | 'ban'> {
  const name = user.username ? '@' + user.username : (user.first_name || 'that account');
  if (msgId) await bot.api.deleteMessage(chatId, msgId).catch((e) => log('delete failed', e.message));
  const n = strikes.add(user.id);
  const action = v === 'admin' ? 'ban' : v === 'flagged' ? (n >= 2 ? 'ban' : 'warn') : decide(v, n);
  if (action === 'ban') await bot.api.banChatMember(chatId, user.id).catch((e) => log('ban failed', e.message));
  appendJsonl(cfg.chatLogFile, { dir: 'act', action, verdict: v, why, chat: chatId, user: user.id, username: user.username ?? null, msg: msgId, strikes24h: n });
  log(`moderation: ${action} ${user.id} (${v}, strike ${n})`);
  const text = action === 'ban'
    ? (v === 'scam' || v === 'impersonation' ? warning(v, name) : `Removed ${name} from the chat (${v === 'admin' ? 'by an admin' : 'second offence within 24 h'}).`)
    : v === 'flagged' ? `Removed a message from ${name} after flags from the chat. Next one within 24 h is a ban.`
    : `${warning(v as Exclude<Verdict, null>, name)} Next one within 24 h is a ban.`;
  const w = await bot.api.sendMessage(chatId, text, { link_preview_options: { is_disabled: true } }).catch(() => null);
  if (w) setTimeout(() => { void bot.api.deleteMessage(chatId, w.message_id).catch(() => {}); }, 60_000);
  return action;
}

export function installModeration(bot: Bot) {
  bot.on(['message', 'edited_message'], async (ctx: Context, next) => {
    const m = ctx.msg; const chat = ctx.chat;
    if (!m || !chat || !isGroup(chat)) return next();
    const from = m.from;
    if (!from || from.id === ctx.me.id) return next();
    if (m.sender_chat?.id === chat.id || m.is_automatic_forward) return next(); // anonymous admin / linked channel
    const who = `${from.first_name ?? ''} ${from.last_name ?? ''} ${from.username ?? ''}`;
    const display = `${from.first_name ?? ''} ${from.last_name ?? ''}`.trim();
    // hidden links live in entities, not in the visible text
    const ents = [...(m.entities ?? []), ...(m.caption_entities ?? [])] as { type: string; url?: string }[];
    const hidden = ents.filter((e) => e.type === 'text_link' && e.url).map((e) => e.url).join(' ');
    const v = classify({ text: [m.text, hidden].filter(Boolean).join('\n'), caption: m.caption, forwarded: !!m.forward_origin, who, display });
    if (!v) {
      const t = (m.text ?? '').trim();
      if (t.length >= 20 && !COMMANDS.test(t) && repeats.hit(from.id, t) >= 3 && !(await isAdmin(bot, chat.id, from.id))) {
        await ctx.api.deleteMessage(chat.id, m.message_id).catch(() => {});
        appendJsonl(cfg.chatLogFile, { dir: 'act', action: 'delete', verdict: 'flood', why: 'same line 3 times in 2 h', chat: chat.id, user: from.id, username: from.username ?? null, msg: m.message_id });
        return;
      }
      return next();
    }
    if (await isAdmin(bot, chat.id, from.id)) return next();
    if (m.sender_chat) { // a channel posting in the group: remove the message; ban the channel for scam/promo
      await ctx.api.deleteMessage(chat.id, m.message_id).catch(() => {});
      if (v === 'scam' || v === 'promo') await ctx.api.banChatSenderChat(chat.id, m.sender_chat.id).catch(() => {});
      appendJsonl(cfg.chatLogFile, { dir: 'act', action: 'ban-channel', verdict: v, why: 'auto', chat: chat.id, user: m.sender_chat.id, msg: m.message_id });
      return;
    }
    try { await enforce(bot, chat.id, m.message_id, from, v, 'auto'); }
    catch (e) { log('moderation failed', (e as Error).message); }
  });
}
