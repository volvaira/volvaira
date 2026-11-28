// Runtime config from env. Secrets (Telegram token, OpenRouter key) come from env or a file; they are never printed or logged.
import { readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const env = process.env;
const dataDir = env.VOLVAIRA_BOT_DATA || './data';
const list = (s: string | undefined) => (s || '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
const flag = (v: string | undefined, d: boolean) => (v == null || v === '' ? d : /^(1|true|yes|on)$/i.test(v));

export const cfg = {
  /** Volvaira server API (feeds, spinners, Spin log, stake, stats, llms.txt) */
  api: (env.VOLVAIRA_API || 'http://127.0.0.1:4276').replace(/\/+$/, ''),
  site: (env.VOLVAIRA_SITE || 'https://volvaira.xyz').replace(/\/+$/, ''),
  /** the group: numeric id (-100…) or @username. Forum group: posts go to topics from data/topics.json (see topic()). */
  group: (env.VOLVAIRA_TG_GROUP || '@volvaira').trim(),
  groupUsername: 'volvaira',
  agentUsername: 'volvairabot',
  xHandle: 'volvaira',
  tokenFile: (env.VOLVAIRA_TG_TOKEN_FILE || join(homedir(), '.volvaira', 'telegram-bot.token')).trim(),
  openrouterKeyFile: (env.OPENROUTER_KEY_FILE || '').trim(),
  llmModel: env.OPENROUTER_MODEL || 'anthropic/claude-haiku-5.5',
  llmTimeoutMs: Number(env.VOLVAIRA_LLM_TIMEOUT_MS) || 30_000,
  /** DRY RUN is the default: every Telegram write is logged, not sent. Set DRY_RUN=0 to go live. */
  dryRun: flag(env.DRY_RUN, true),
  joinVerify: flag(env.VOLVAIRA_JOIN_VERIFY, true),
  joinTimeoutSec: Number(env.VOLVAIRA_JOIN_TIMEOUT_SEC) || 300,
  /** owners: ideas and complaints are forwarded to them in private; their DMs go to the owner inbox */
  ownerIds: new Set(list(env.VOLVAIRA_OWNER_IDS)),
  /** $VAIRA contract: empty until launch → /ca says "at launch", buy alerts idle */
  ca: (env.VOLVAIRA_CA || '').trim().toLowerCase(),
  ponsApi: (env.PONS_API || 'https://ponsfamily.com/api').replace(/\/+$/, ''),
  buyMinUsd: Number(env.VOLVAIRA_BUY_MIN_USD) || 25,
  buyPollSec: Number(env.VOLVAIRA_BUY_POLL_SEC) || 20,
  /** team wallets: never shown in any message, never get a buy alert */
  hideWallets: new Set(list(env.VOLVAIRA_HIDE_WALLETS)),
  dataDir,
  feedbackFile: join(dataDir, 'feedback.jsonl'),
  chatLogFile: join(dataDir, 'chat-log.jsonl'),
  inboxFile: join(dataDir, 'owner-inbox.jsonl'),
  flagsFile: join(dataDir, 'flags.jsonl'),
  strikesFile: join(dataDir, 'strikes.json'),
  joinPendingFile: join(dataDir, 'join-pending.json'),
  buyStateFile: join(dataDir, 'buy-state.json'),
  spinningStateFile: join(dataDir, 'spinning-state.json'),
  tgScheduleFile: env.VOLVAIRA_TG_SCHEDULE || join(dataDir, 'tg-schedule.json'),
  agendaFile: env.VOLVAIRA_AGENDA_FILE || './config/agenda.json',
  spinningFile: env.VOLVAIRA_SPINNING_FILE || './config/spinning.json',
  rulesFile: env.VOLVAIRA_RULES_FILE || './rules.txt',
};

export const PONS_BUY = (ca: string) => `https://ponsfamily.com/launchpad/${ca}`;
export const CHART_URL = (ca: string) => `https://dexscreener.com/robinhood/${ca}`;
export const TX_URL = (h: string) => `https://robinhoodchain.blockscout.com/tx/${h}`;
export const ADDR_URL = (a: string) => `https://robinhoodchain.blockscout.com/address/${a}`;
export const X_URL = 'https://x.com/volvaira';
export const TG_URL = 'https://t.me/volvaira';

export const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(0, 19) + 'Z', ...a);

/** Telegram token: env VOLVAIRA_TG_TOKEN, else the token file. Exits with a clear message; the token is never printed. */
export function loadToken(): string {
  const die = (m: string): never => { console.error(`volvaira-agent: ${m}`); process.exit(1); };
  let tok = (env.VOLVAIRA_TG_TOKEN || '').trim();
  if (!tok) {
    const f = cfg.tokenFile;
    try { tok = readFileSync(f, 'utf8').trim(); } catch (e) { die(`no VOLVAIRA_TG_TOKEN and cannot read ${f}: ${(e as NodeJS.ErrnoException).code ?? 'error'}`); }
    try { if (statSync(f).mode & 0o077) console.warn(`volvaira-agent: warning: ${f} is readable by group/others, run chmod 600`); } catch { /* ignore */ }
  }
  if (!/^\d+:[\w-]{30,}$/.test(tok)) die('the Telegram token does not look like a BotFather token.');
  return tok;
}

/** OpenRouter key: env OPENROUTER_API_KEY, else OPENROUTER_KEY_FILE (bare key or OPENROUTER_API_KEY=… line). Null = fixed replies. */
export function openrouterKey(): string | null {
  const e = (env.OPENROUTER_API_KEY || '').trim();
  if (e) return e;
  if (!cfg.openrouterKeyFile) return null;
  try {
    const v = readFileSync(cfg.openrouterKeyFile, 'utf8').trim();
    const m = v.match(/sk-or-[A-Za-z0-9_-]+/);
    return m ? m[0] : v.replace(/^OPENROUTER_API_KEY=/, '').trim() || null;
  } catch { return null; }
}

/** Forum topics of the group (data/topics.json, e.g. {"announce": 12, "alerts": 13}); missing → General. Re-read every minute, no restart. */
export type TopicKind = 'announce' | 'alerts';
export function topicFrom(v: Record<string, unknown>, kind: TopicKind): { message_thread_id?: number } {
  const id = Number(v?.[kind]);
  return Number.isInteger(id) && id > 1 ? { message_thread_id: id } : {};
}
let topicsCache: { at: number; v: Record<string, unknown> } = { at: 0, v: {} };
export function topic(kind: TopicKind): { message_thread_id?: number } {
  if (Date.now() - topicsCache.at > 60_000) {
    try { topicsCache = { at: Date.now(), v: JSON.parse(readFileSync(join(dataDir, 'topics.json'), 'utf8')) }; } catch { topicsCache = { at: Date.now(), v: {} }; }
  }
  return topicFrom(topicsCache.v, kind);
}
