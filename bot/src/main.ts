// Volvaira group agent (@volvairabot) for t.me/volvaira. Long polling.
// Order: chat log (+ DRY RUN guard) → join check → moderation → commands → community replies.
// Background: Now spinning posts, X → TG mirror queue, $VAIRA buy alerts (off until VOLVAIRA_CA is set).
import { autoRetry } from '@grammyjs/auto-retry';
import { Bot, type Context } from 'grammy';
import { cfg, loadToken, log, openrouterKey, topic } from './config.js';
import { installChatLog } from './chatlog.js';
import { installJoin } from './join.js';
import { installModeration } from './moderate.js';
import { installAdmin } from './admin.js';
import { installCommunity } from './community.js';
import { HELP, MENU, VERIFY, caMsg, feedsMsg, hubMsg, linksMsg, rimtestMsg, spinMsg, stakeMsg } from './commands.js';
import { startSpinningLoop } from './spinning.js';
import { startTgPosts } from './tgposts.js';
import { startBuyAlerts } from './buys.js';

const bot = new Bot(loadToken());
bot.api.config.use(autoRetry({ maxRetryAttempts: 2, maxDelaySeconds: 30 }));
installChatLog(bot); // every message in, every write out → chat-log.jsonl (DRY RUN: writes are logged, not sent)
installJoin(bot);
installModeration(bot);

const opts = { parse_mode: 'HTML' as const, link_preview_options: { is_disabled: true } };
const reply = (ctx: Context, html: string) => ctx.reply(html, { ...opts, reply_parameters: ctx.msg ? { message_id: ctx.msg.message_id, allow_sending_without_reply: true } : undefined });

// light per-member command limit (6 a minute) so nobody can make the agent flood the group
const cmdHits = new Map<number, number[]>();
bot.use(async (ctx, next) => {
  const t = ctx.msg?.text ?? '';
  if (!t.startsWith('/') || !ctx.from) return next();
  const now = Date.now(); const h = (cmdHits.get(ctx.from.id) || []).filter((x) => x > now - 60_000);
  if (h.length >= 6) return; h.push(now); cmdHits.set(ctx.from.id, h);
  return next();
});

bot.command(['start', 'help'], (ctx) => reply(ctx, HELP));
bot.command('spin', async (ctx) => reply(ctx, await spinMsg(String(ctx.match ?? ''))));
bot.command('rimtest', async (ctx) => reply(ctx, await rimtestMsg()));
bot.command('feeds', async (ctx) => reply(ctx, await feedsMsg()));
bot.command('stake', async (ctx) => reply(ctx, await stakeMsg()));
bot.command('verify', (ctx) => reply(ctx, VERIFY));
bot.command('hub', async (ctx) => reply(ctx, await hubMsg()));
bot.command('ca', (ctx) => reply(ctx, caMsg()));
bot.command('links', (ctx) => reply(ctx, linksMsg()));
installAdmin(bot);     // /rules /hazards /flag /ban /id + owner inbox
installCommunity(bot); // /nudge + member replies in the group
bot.on('message:text', async (ctx) => {
  if (ctx.chat.type === 'private' && !ctx.msg.text.startsWith('/')) return reply(ctx, 'Ask in the group t.me/volvaira, or send /help for the commands.');
});

bot.catch((e) => log('handler error', e.error instanceof Error ? e.error.message : String(e.error)));

const me = await bot.api.getMe();
if (me.username?.toLowerCase() !== cfg.agentUsername) log(`warning: token belongs to @${me.username}, expected @${cfg.agentUsername}`);
log(`@${me.username} ok · group ${cfg.group} · API ${cfg.api} · LLM ${openrouterKey() ? `${cfg.llmModel} (OpenRouter)` : 'off (no key): fixed replies'} · ` +
  `CA ${cfg.ca || 'not set (buy alerts off)'} · join check ${cfg.joinVerify ? 'on' : 'off'} · can read all group messages: ${me.can_read_all_group_messages ? 'yes' : 'no (make the agent admin or /setprivacy Disable)'}` +
  `${cfg.dryRun ? ' · DRY RUN: nothing is sent' : ''}`);
await bot.api.setMyCommands(MENU).catch((e) => log('setMyCommands failed', e.message));

startSpinningLoop(bot);
startTgPosts(bot);
startBuyAlerts(async (html, buttons) => { await bot.api.sendMessage(cfg.group, html, { ...opts, ...topic('alerts'), reply_markup: { inline_keyboard: buttons } }); });

const stop = () => { void bot.stop(); setTimeout(() => process.exit(0), 1500); };
process.once('SIGINT', stop); process.once('SIGTERM', stop);
let first = true;
for (;;) {
  try {
    await bot.start({ allowed_updates: ['message', 'edited_message', 'callback_query'], drop_pending_updates: first && !cfg.dryRun, onStart: () => log('polling') });
    break;
  } catch (e) { first = false; log('polling stopped:', (e as Error).message, '- retry in 15 s'); await new Promise((r) => setTimeout(r, 15_000)); }
}
