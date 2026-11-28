// Group tools for members and admins:
//   /rules      the Wheel code (rules.txt)
//   /hazards    risks and staying safe
//   /flag       reply to a message: 2 member flags or 1 admin flag → delete + strike (2nd strike in 24 h = ban)
//   /ban        admins, reply to a message: delete + ban
//   /id         your Telegram user id (private chat), for VOLVAIRA_OWNER_IDS
//   owner inbox private messages from VOLVAIRA_OWNER_IDS → data/owner-inbox.jsonl (never answered by the LLM)
import { readFileSync } from 'node:fs';
import type { Bot, Context } from 'grammy';
import { cfg, log } from './config.js';
import { esc } from './format.js';
import { HAZARDS } from './commands.js';
import { enforce, isAdmin, isGroup } from './moderate.js';
import { appendJsonl } from './store.js';

const opts = { parse_mode: 'HTML' as const, link_preview_options: { is_disabled: true } };
const rp = (ctx: Context) => (ctx.msg ? { message_id: ctx.msg.message_id, allow_sending_without_reply: true } : undefined);
const autoDelete = (bot: Bot, chat: number, id: number, ms = 60_000) => setTimeout(() => { void bot.api.deleteMessage(chat, id).catch(() => {}); }, ms);

export function rulesText(file = cfg.rulesFile): string {
  try { return readFileSync(file, 'utf8').trim(); } catch { return 'Talk about Volvaira. No promo, no outside links, no "DM me". Admins never DM first and never ask for keys.'; }
}

/** 2 member flags or 1 admin flag act on a message (pure part tested) */
export class Flags {
  private m = new Map<string, { at: number; by: Set<number> }>();
  add(chat: number, msg: number, flagger: number, flaggerIsAdmin: boolean, now = Date.now()): boolean {
    for (const [k, v] of this.m) if (v.at < now - 24 * 3600_000) this.m.delete(k);
    const k = `${chat}:${msg}`;
    const e = this.m.get(k) ?? { at: now, by: new Set<number>() };
    e.by.add(flagger); this.m.set(k, e);
    return flaggerIsAdmin || e.by.size >= 2;
  }
}

export function installAdmin(bot: Bot) {
  const flags = new Flags();

  bot.command('rules', (ctx) => ctx.reply(esc(rulesText()), { ...opts, reply_parameters: rp(ctx) }));
  bot.command('hazards', (ctx) => ctx.reply(HAZARDS, { ...opts, reply_parameters: rp(ctx) }));
  bot.command('id', (ctx) => {
    if (ctx.chat?.type !== 'private') return;
    return ctx.reply(`Your Telegram user id: <code>${esc(ctx.from?.id)}</code>\nPut it in VOLVAIRA_OWNER_IDS to get nudges and complaints here.`, opts);
  });

  bot.command('flag', async (ctx) => {
    const c = ctx.chat; const from = ctx.from; const m = ctx.msg;
    if (!c || !from || !m || !isGroup(c)) return;
    await bot.api.deleteMessage(c.id, m.message_id).catch(() => {});
    const target = m.reply_to_message;
    if (!target?.from || target.from.is_bot) {
      const w = await ctx.reply('Reply to the message you want to flag, then send /flag.').catch(() => null);
      if (w) autoDelete(bot, c.id, w.message_id, 20_000);
      return;
    }
    if (await isAdmin(bot, c.id, target.from.id)) return;
    const admin = await isAdmin(bot, c.id, from.id);
    appendJsonl(cfg.flagsFile, { chat: c.id, msg: target.message_id, target: target.from.id, by: from.id, admin, text: (target.text ?? target.caption ?? '').slice(0, 500) });
    if (flags.add(c.id, target.message_id, from.id, admin)) {
      if (admin) await enforce(bot, c.id, target.message_id, target.from, 'flagged', 'admin flag');
      else {
        await bot.api.deleteMessage(c.id, target.message_id).catch(() => {});
        appendJsonl(cfg.chatLogFile, { dir: 'act', action: 'delete', verdict: 'flagged', why: '2 member flags', chat: c.id, user: target.from.id, username: target.from.username ?? null, msg: target.message_id });
      }
    } else {
      const w = await ctx.reply('Thanks, flag noted. One more flag (or an admin) removes it.').catch(() => null);
      if (w) autoDelete(bot, c.id, w.message_id, 20_000);
    }
  });

  bot.command('ban', async (ctx) => {
    const c = ctx.chat; const from = ctx.from; const m = ctx.msg;
    if (!c || !from || !m || !isGroup(c) || !(await isAdmin(bot, c.id, from.id))) return;
    const target = m.reply_to_message?.from;
    await bot.api.deleteMessage(c.id, m.message_id).catch(() => {});
    if (!target || target.id === ctx.me.id || await isAdmin(bot, c.id, target.id)) return;
    await enforce(bot, c.id, m.reply_to_message!.message_id, target, 'admin', `/ban by ${from.id}`);
  });

  // owner inbox: before the community handler; never answered by the LLM
  bot.on('message', async (ctx: Context, next) => {
    const c = ctx.chat; const from = ctx.from; const m = ctx.msg;
    if (!c || !from || !m) return next();
    const text = m.text ?? m.caption ?? '';
    if (text.startsWith('/') || c.type !== 'private' || !cfg.ownerIds.has(String(from.id))) return next();
    appendJsonl(cfg.inboxFile, { chat: c.id, from: from.id, username: from.username ?? null, msg: m.message_id, text: text.slice(0, 4000), media: !!(m.photo || m.video || m.document) });
    log(`inbox: saved msg ${m.message_id} from ${from.id}`);
    await ctx.reply('Saved to the owner inbox.', { reply_parameters: rp(ctx) }).catch(() => {});
  });
}
