// "Now spinning": config/spinning.json lists what Volvaira ships. Items with status "live" are announced once in the group
// ("Now spinning: …", "Check it yourself: …") and serve as proof in the dev-active answer. The first run seeds silently.
// Pending items are never announced and never called live.
import { existsSync, readFileSync } from 'node:fs';
import type { Bot } from 'grammy';
import { cfg, log, topic } from './config.js';
import { esc, link } from './format.js';
import { readJson, writeJson } from './store.js';

export interface SpinItem { id: string; title: string; text?: string; check?: string; status?: 'live' | 'pending' }
export interface SpinState { seeded: boolean; seen: string[] }

export function loadSpinning(file = cfg.spinningFile): SpinItem[] {
  try { const j = JSON.parse(readFileSync(file, 'utf8')); return Array.isArray(j?.items) ? j.items : []; } catch { return []; }
}
const valid = (i: SpinItem) => !!i && typeof i.id === 'string' && typeof i.title === 'string';
export const liveSpinning = (items = loadSpinning()) => items.filter((i) => valid(i) && (i.status ?? 'live') === 'live');
/** newest live item (last in the list) */
export const latestLive = (items = loadSpinning()): SpinItem | null => liveSpinning(items).at(-1) ?? null;

export function spinningHtml(it: SpinItem): string {
  return [`<b>Now spinning: ${esc(it.title)}</b>`, it.text ? esc(it.text) : '', it.check ? `Check it yourself: ${link(it.check, it.check.replace(/^https?:\/\//, ''))}` : '',
    '<i>Built, tested and live.</i>'].filter(Boolean).join('\n\n');
}

/** one pass: returns live items to announce (and marks them seen). First run seeds silently. Pure. */
export function spinningPass(items: SpinItem[], st: SpinState): SpinItem[] {
  const live = liveSpinning(items);
  if (!st.seeded) { st.seen = live.map((i) => i.id); st.seeded = true; return []; }
  const out = live.filter((i) => !st.seen.includes(i.id));
  st.seen.push(...out.map((i) => i.id));
  return out;
}

export function startSpinningLoop(bot: Bot) {
  const st = readJson<SpinState>(cfg.spinningStateFile, { seeded: false, seen: [] });
  const save = () => { try { writeJson(cfg.spinningStateFile, st); } catch (e) { log('spinning state save failed', (e as Error).message); } };
  void (async () => {
    for (;;) {
      try {
        const items = existsSync(cfg.spinningFile) ? loadSpinning() : [];
        const wasSeeded = st.seeded;
        const fresh = spinningPass(items, st);
        if (!wasSeeded) { save(); log(`now spinning: seeded ${st.seen.length} live item(s) without posting`); }
        for (const it of fresh) {
          save(); // mark first: never post the same item twice
          await bot.api.sendMessage(cfg.group, spinningHtml(it), { ...topic('announce'), parse_mode: 'HTML', link_preview_options: { is_disabled: true } })
            .then(() => log(`now spinning: announced ${it.id}`)).catch((e) => log('now spinning post failed', e.message));
        }
      } catch (e) { log('now spinning loop', (e as Error).message); }
      await new Promise((res) => setTimeout(res, 60_000));
    }
  })();
}
