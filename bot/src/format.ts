// Telegram HTML helpers. Every dynamic value goes through esc().
export function esc(s: unknown): string {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
export const link = (href: string, text: string) => `<a href="${esc(href)}">${esc(text)}</a>`;
export const code = (s: string) => `<code>${esc(s)}</code>`;
export const short = (a: string) => (a && a.length > 12 ? `${a.slice(0, 6)}…${a.slice(-4)}` : a);
export const isAddr = (s: string) => /^0x[0-9a-fA-F]{40}$/.test(s);
/** html → plain text (for logs, samples and the word scan) */
export const plain = (html: string) => html.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const p2 = (n: number) => String(n).padStart(2, '0');
/** "28 Nov 2026 06:32 UTC" (input: unix seconds, ms, ISO or Date) */
export function utc(t: string | number | Date): string {
  const d = typeof t === 'number' ? new Date(t < 1e12 ? t * 1000 : t) : new Date(t);
  if (Number.isNaN(d.getTime())) return '—';
  return `${d.getUTCDate()} ${MON[d.getUTCMonth()]} ${d.getUTCFullYear()} ${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())} UTC`;
}
/** "12 min ago", "3 h ago", "2 days ago" */
export function ago(t: string | number | Date, now = Date.now(), lang: 'en' | 'id' = 'en'): string {
  const d = typeof t === 'number' ? (t < 1e12 ? t * 1000 : t) : new Date(t).getTime();
  if (!Number.isFinite(d)) return '—';
  const s = Math.max(0, Math.round((now - d) / 1000));
  const id = lang === 'id';
  if (s < 90) return id ? 'barusan' : 'just now';
  if (s < 5400) return id ? `${Math.round(s / 60)} menit lalu` : `${Math.round(s / 60)} min ago`;
  if (s < 172800) return id ? `${Math.round(s / 3600)} jam lalu` : `${Math.round(s / 3600)} h ago`;
  return id ? `${Math.round(s / 86400)} hari lalu` : `${Math.round(s / 86400)} days ago`;
}
export const usd = (n: number | null | undefined) =>
  n === null || n === undefined || !Number.isFinite(n) ? '—'
    : n >= 1000 ? `$${Math.round(n).toLocaleString('en-US')}` : n >= 1 ? `$${n.toFixed(2)}` : `$${n.toPrecision(3)}`;
export const compact = (n: number) => n >= 1e9 ? `${(n / 1e9).toFixed(2)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}K` : n.toFixed(n < 10 ? 2 : 0);
export const ethAmt = (n: number) => (n >= 1 ? n.toFixed(3) : n >= 0.01 ? n.toFixed(4) : n.toPrecision(3)).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
