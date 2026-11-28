// X → Telegram mirror: every post scheduled on X (@volvaira) is also queued in tg-schedule.json with the same text, the same
// image or video and the same UTC minute; the agent posts it in the group. More than 30 min late = skipped (never a stale post).
// The file is re-read every 20 s, so a stale item can be removed before its time.
// Queue: [{ "id": "p3", "at": "2026-12-01T14:00Z" | unix seconds, "text": "…", "img": "media/p3.png", "video": "media/p3.mp4" }]
// Relative media paths resolve against the queue file's folder. Posted / skipped ids are kept in <queue>.posted.json.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, isAbsolute, join } from 'node:path';
import { InputFile, type Bot } from 'grammy';
import { cfg, log, topic } from './config.js';
import { esc } from './format.js';
import { readJson, writeJson } from './store.js';

export interface TgItem { id: string; at: number | string; text: string; img?: string; video?: string }
export const atSec = (at: number | string) => (typeof at === 'number' ? (at > 1e12 ? Math.floor(at / 1000) : at) : Math.floor(Date.parse(at) / 1000));

/** which items to post now / skip now (pure) */
export function due(items: TgItem[], done: Set<string>, now: number): { post: TgItem[]; skip: TgItem[] } {
  const post: TgItem[] = []; const skip: TgItem[] = [];
  for (const it of [...items].filter(Boolean).sort((a, b) => atSec(a.at) - atSec(b.at))) {
    const t = atSec(it.at);
    if (!it?.id || !Number.isFinite(t) || done.has(it.id) || t > now) continue;
    (now - t > 30 * 60 ? skip : post).push(it);
  }
  return { post, skip };
}

export function startTgPosts(bot: Bot) {
  const file = cfg.tgScheduleFile;
  const stFile = file.replace(/\.json$/, '') + '.posted.json';
  const done = new Set<string>(readJson<string[]>(stFile, []));
  const save = () => writeJson(stFile, [...done]);
  const media = (p?: string) => (p ? (isAbsolute(p) ? p : join(dirname(file), p)) : '');
  const opts = { parse_mode: 'HTML' as const };
  void (async () => {
    for (;;) {
      try {
        const items: TgItem[] = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : [];
        const { post, skip } = due(Array.isArray(items) ? items : [], done, Math.floor(Date.now() / 1000));
        for (const it of skip) { done.add(it.id); save(); log(`tg post ${it.id} skipped: more than 30 min late`); }
        for (const it of post) {
          done.add(it.id); save(); // mark first: a crash never double-posts
          const text = String(it.text || '');
          const fits = text.length <= 1024;
          const img = media(it.img); const vid = media(it.video);
          const hasVid = !!vid && existsSync(vid); const hasImg = !!img && existsSync(img);
          try {
            if (hasVid) await bot.api.sendVideo(cfg.group, new InputFile(vid), { ...opts, ...topic('announce'), caption: fits ? esc(text) : undefined, supports_streaming: true });
            else if (hasImg) await bot.api.sendPhoto(cfg.group, new InputFile(img), { ...opts, ...topic('announce'), caption: fits ? esc(text) : undefined });
            else if (it.img || it.video) log(`tg post ${it.id}: media file missing, posting text only`);
            if (!(hasVid || hasImg) || !fits) await bot.api.sendMessage(cfg.group, esc(text), { ...opts, ...topic('announce'), link_preview_options: { is_disabled: true } });
            log(`tg post ${it.id} sent`);
          } catch (e) { log('tg post failed', it.id, (e as Error).message); }
        }
      } catch (e) { log('tg posts loop', (e as Error).message); }
      await new Promise((r) => setTimeout(r, 20_000));
    }
  })();
}
