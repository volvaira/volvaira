export const usd = (x: number | null | undefined, d = 2) => (x == null || !Number.isFinite(x) ? '—' : `$${x.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d })}`);
export const num = (x: number | null | undefined, d = 2) => (x == null || !Number.isFinite(x) ? '—' : x.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }));
export const pct = (x: number | null | undefined, d = 2) => (x == null || !Number.isFinite(x) ? '—' : `${x > 0 ? '+' : ''}${x.toFixed(d)}%`);
export const short = (a: string | null | undefined, n = 4) => (!a ? '—' : `${a.slice(0, 2 + n)}…${a.slice(-n)}`);
export const utc = (iso: string | null | undefined) => (!iso ? '—' : `${iso.slice(0, 16).replace('T', ' ')} UTC`);
export const eth = (s: string | null | undefined, d = 6) => {
  if (s == null) return '—';
  const n = Number(s);
  return Number.isFinite(n) ? `${n.toLocaleString('en-US', { maximumFractionDigits: d })} ETH` : `${s} ETH`;
};
export const tokens = (s: string | null | undefined) => {
  if (s == null) return '—';
  const n = Number(s);
  return Number.isFinite(n) ? n.toLocaleString('en-US', { maximumFractionDigits: 0 }) : s;
};
export function ago(iso: string | null | undefined, now = Date.now()) {
  if (!iso) return '—';
  const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (s < 90) return `${s}s ago`;
  if (s < 5400) return `${Math.round(s / 60)}m ago`;
  if (s < 172800) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
}
export const ACTION_LABEL: Record<string, string> = {
  sell_put: 'Sold put', sell_call: 'Sold call', assigned: 'Assigned', expired: 'Expired', called_away: 'Called away', skip: 'Skipped', breaker: 'Breaker',
};
