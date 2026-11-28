// New members: muted on join, one button ("I'm human") to unlock within 5 min, then a short welcome that deletes itself.
// No tap in time → removed (they can rejoin). Names posing as Volvaira or its staff, or selling promo, are banned at the door.
// Pending checks survive restarts (data/join-pending.json). Needs admin rights: Ban users + Delete messages.
import type { Bot, Context } from 'grammy';
import type { ChatPermissions } from 'grammy/types';
import { cfg, log } from './config.js';
import { esc, link } from './format.js';
import { appendJsonl, readJson, writeJson } from './store.js';
import { claimsStaff, impersonates, isGroup, promoName, unglyph } from './moderate.js';

export interface Pending { user: number; chat: number; prompt: number; until: number; name: string }

const MUTED: ChatPermissions = {
  can_send_messages: false, can_send_audios: false, can_send_documents: false, can_send_photos: false, can_send_videos: false,
  can_send_video_notes: false, can_send_voice_notes: false, can_send_polls: false, can_send_other_messages: false, can_add_web_page_previews: false,
};

export const mention = (id: number, name: string) => `<a href="tg://user?id=${id}">${esc(name.slice(0, 40) || 'there')}</a>`;

export function welcomeHtml(id: number, name: string, pinned: number | null): string {
  return [
    `Welcome aboard the Wheel, ${mention(id, name)}.`,
    `Volvaira runs paper wheel-strategy spinners on Robinhood Chain stock tokens, priced from Chainlink feeds. Watch the house spinners or build your own on the ${link(cfg.site + '/desk', 'Spin desk')}.`,
    pinned ? `Start with the ${link(`https://t.me/${cfg.groupUsername}/${pinned}`, 'pinned post')}, then /rules.` : 'Quick read: /rules.',
    'Ask anything here. We never DM first and never ask for keys.',
  ].join('\n');
}

export const promptHtml = (id: number, name: string, sec: number) =>
  `Hi ${mention(id, name)}, tap the button within ${Math.round(sec / 60)} min to unlock the chat. It keeps spam accounts out.`;
export const HUMAN_BUTTON = "I'm human, let me in";

/** a joining account whose name poses as Volvaira or its staff, or advertises promo services */
export const joinBlocked = (display: string, username = '') => {
  const who = unglyph(`${display} ${username}`);
  return impersonates(who) || claimsStaff(display) || promoName(display) || promoName(username.replace(/_/g, ' '));
};

/** split pending checks into expired and still waiting (pure) */
export function sweep(list: Pending[], now = Date.now()): { expired: Pending[]; keep: Pending[] } {
  return { expired: list.filter((p) => p.until <= now), keep: list.filter((p) => p.until > now) };
}

export function installJoin(bot: Bot) {
  let pending: Pending[] = readJson<Pending[]>(cfg.joinPendingFile, []);
  const save = () => { try { writeJson(cfg.joinPendingFile, pending); } catch (e) { log('join save failed', (e as Error).message); } };
  let groupPerms: { at: number; p: ChatPermissions } | null = null;
  const defaults = async (chat: number): Promise<ChatPermissions> => {
    if (groupPerms && Date.now() - groupPerms.at < 10 * 60_000) return groupPerms.p;
    const c = await bot.api.getChat(chat);
    const p = ('permissions' in c && c.permissions) ? c.permissions : { can_send_messages: true };
    groupPerms = { at: Date.now(), p };
    return p;
  };
  const pinnedId = async (chat: number): Promise<number | null> => {
    try { const c = await bot.api.getChat(chat); return ('pinned_message' in c && c.pinned_message?.message_id) || null; } catch { return null; }
  };

  bot.on('message:new_chat_members', async (ctx: Context, next) => {
    const c = ctx.chat; const m = ctx.msg;
    if (!c || !m || !isGroup(c)) return next();
    await bot.api.deleteMessage(c.id, m.message_id).catch(() => {}); // "X joined" service message
    for (const u of m.new_chat_members ?? []) {
      if (u.is_bot) continue;
      const name = [u.first_name, u.last_name].filter(Boolean).join(' ');
      if (joinBlocked(name, u.username ?? '')) {
        await bot.api.banChatMember(c.id, u.id).catch((e) => log('join ban failed', e.message));
        appendJsonl(cfg.chatLogFile, { dir: 'act', action: 'ban', verdict: 'join-name', why: 'name poses as Volvaira/staff or sells promo', chat: c.id, user: u.id, username: u.username ?? null, name });
        log(`join: banned ${u.id} at the door (name: ${name.slice(0, 40)})`);
        continue;
      }
      appendJsonl(cfg.chatLogFile, { dir: 'join', chat: c.id, user: u.id, username: u.username ?? null, name });
      if (!cfg.joinVerify) {
        const w = await bot.api.sendMessage(c.id, welcomeHtml(u.id, name, await pinnedId(c.id)), { parse_mode: 'HTML', link_preview_options: { is_disabled: true } }).catch(() => null);
        if (w) setTimeout(() => { void bot.api.deleteMessage(c.id, w.message_id).catch(() => {}); }, 10 * 60_000);
        continue;
      }
      try {
        await bot.api.restrictChatMember(c.id, u.id, MUTED, { use_independent_chat_permissions: true });
        const p = await bot.api.sendMessage(c.id, promptHtml(u.id, name, cfg.joinTimeoutSec), {
          parse_mode: 'HTML', reply_markup: { inline_keyboard: [[{ text: HUMAN_BUTTON, callback_data: `v:${u.id}` }]] },
        });
        pending = pending.filter((x) => x.user !== u.id);
        pending.push({ user: u.id, chat: c.id, prompt: p.message_id, until: Date.now() + cfg.joinTimeoutSec * 1000, name });
        save();
        log(`join: ${u.id} muted until they tap`);
      } catch (e) { log('join verify failed', (e as Error).message); }
    }
  });

  bot.callbackQuery(/^v:(\d+)$/, async (ctx) => {
    const id = Number(ctx.match[1]);
    if (ctx.from.id !== id) return ctx.answerCallbackQuery({ text: 'This button is for the new member.' });
    const p = pending.find((x) => x.user === id);
    if (!p) return ctx.answerCallbackQuery({ text: 'Nothing to unlock here.' }); // never lift a mute an admin set
    const chat = p.chat;
    try {
      await bot.api.restrictChatMember(chat, id, await defaults(chat), { use_independent_chat_permissions: false });
      pending = pending.filter((x) => x.user !== id); save();
      await ctx.answerCallbackQuery({ text: 'Welcome in.' });
      const msgId = p.prompt ?? ctx.callbackQuery.message?.message_id;
      if (msgId) {
        await bot.api.editMessageText(chat, msgId, welcomeHtml(id, p.name || ctx.from.first_name || 'there', await pinnedId(chat)), { parse_mode: 'HTML', link_preview_options: { is_disabled: true } }).catch(() => {});
        setTimeout(() => { void bot.api.deleteMessage(chat, msgId).catch(() => {}); }, 10 * 60_000);
      }
      appendJsonl(cfg.chatLogFile, { dir: 'join-ok', chat, user: id });
      log(`join: ${id} verified`);
    } catch (e) { log('join unlock failed', (e as Error).message); await ctx.answerCallbackQuery({ text: 'Something went wrong, an admin will let you in.' }).catch(() => {}); }
  });

  setInterval(async () => {
    const { expired, keep } = sweep(pending);
    if (!expired.length) return;
    pending = keep; save();
    for (const p of expired) {
      await bot.api.banChatMember(p.chat, p.user, { until_date: Math.floor(Date.now() / 1000) + 60 }).catch(() => {});
      await bot.api.unbanChatMember(p.chat, p.user, { only_if_banned: true }).catch(() => {});
      await bot.api.deleteMessage(p.chat, p.prompt).catch(() => {});
      appendJsonl(cfg.chatLogFile, { dir: 'join-timeout', chat: p.chat, user: p.user });
      log(`join: ${p.user} removed (no tap in time)`);
    }
  }, 20_000).unref?.();
}
