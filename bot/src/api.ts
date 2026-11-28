// Volvaira server API (read-only, no keys). Every call is defensive: a missing or unreachable endpoint throws ApiDown,
// and callers answer honestly ("couldn't read it right now") with a link to the web page instead.
import { cfg } from './config.js';

export class ApiDown extends Error {}

export interface Feed { id: string; symbol: string; name?: string; hours: string; price: number; roundId: string; updatedAt: string; paused: boolean; pauseReason?: string; vol20d?: number; feed: string }
export interface SpinEntry { seq: number; spinner: string; symbol: string; ticker?: string; at: string; action: string; phase?: string; feed: string; roundId: string; roundAt?: string;
  price: number; strike?: number; premium?: number; premiumTotal?: number; expiry?: string; reason?: string; note?: string; reasonModel?: string | null; equity?: number }
export interface Spinner { id: string; name: string; kind: string; symbol: string; ticker?: string; hours?: string; rules?: Record<string, number>; note?: string;
  lastTick?: string; ticks?: number; status?: string; phase?: string; equity?: number; pnl?: number; pnlPct?: number; premiumsCollected?: number; lastDecision?: SpinEntry | null }
export interface StakeStats { deployed: boolean; address?: string | null; message?: string; mechanic?: string; totalStaked?: string; minTotalStake?: string; thresholdMet?: boolean;
  totalFundedEth?: string; fundings?: number; lastFundedAt?: string | null; totalPaidToStakersEth?: string; queuedEth?: string; stream?: { active: boolean; ethPerHour: string; periodFinish: string } }
export interface Stats { tagline?: string; ca: string | null; feeds: { total: number; live: number; paused: number }; spinners: { house: number; paper: number; spinLogEntries: number };
  rimtests: number; stake: StakeStats; ai: { active: boolean }; readAt: string }
export interface RimSample { request: { symbol: string; days: number; rules: Record<string, number>; end: string };
  summary: { wheel: { returnPct: number; maxDrawdownPct: number }; hold: { returnPct: number; maxDrawdownPct: number }; premiumsCollected: number; assignments: number; calledAway: number; breakerHit?: boolean }; asOf?: { roundsInWindow?: number } }

const UA = { 'user-agent': 'volvaira-agent/0.1 (+https://volvaira.xyz)', accept: 'application/json' };

export async function getJson<T>(path: string, timeoutMs = 10_000, base = cfg.api): Promise<T> {
  let r: Response;
  try { r = await fetch(base + path, { headers: UA, signal: AbortSignal.timeout(timeoutMs) }); }
  catch (e) { throw new ApiDown(`${path}: ${(e as Error).message}`); }
  if (r.status === 404) throw new ApiDown(`${path}: 404`);
  if (!r.ok) throw new ApiDown(`${path}: HTTP ${r.status}`);
  try { return (await r.json()) as T; } catch { throw new ApiDown(`${path}: not JSON`); }
}

export const getFeeds = () => getJson<{ feeds: Feed[] }>('/api/feeds').then((d) => d.feeds ?? []);
export const getSpinners = () => getJson<{ house: Spinner[]; model?: string }>('/api/spinners');
export const getSpinlog = (spinner?: string, limit = 5) =>
  getJson<{ spinner: string | null; name?: string; entries: SpinEntry[] } | null>(`/api/spinlog?${spinner ? `spinner=${encodeURIComponent(spinner)}&` : ''}limit=${limit}`);
export const getStake = () => getJson<StakeStats>('/api/stake');
export const getStats = () => getJson<Stats>('/api/stats');
export async function getRimSample(): Promise<RimSample | null> {
  const d = await getJson<{ features?: { id: string; proof?: unknown }[] }>('/dashboard.json', 20_000);
  const p = d.features?.find((f) => f.id === 'rimtest')?.proof as RimSample | undefined;
  return p && p.summary ? p : null;
}
export async function getLlmsTxt(): Promise<string> {
  let r: Response;
  try { r = await fetch(cfg.api + '/llms.txt', { headers: { 'user-agent': UA['user-agent'] }, signal: AbortSignal.timeout(10_000) }); }
  catch (e) { throw new ApiDown(`llms.txt: ${(e as Error).message}`); }
  if (!r.ok) throw new ApiDown(`llms.txt: HTTP ${r.status}`);
  // the API may run on a local base URL: always show the public site to members
  return (await r.text()).split(cfg.api).join(cfg.site).replace(/https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?/g, cfg.site);
}

/** human name for a Spin log action */
export const ACTION: Record<string, string> = {
  sell_put: 'sold a put', assigned: 'assigned (bought the shares at the strike)', sell_call: 'sold a covered call', called_away: 'called away (shares sold at the strike)',
  expired: 'option expired worthless', expired_worthless: 'option expired worthless', skip: 'skipped', breaker: 'breaker hit, stopped', paused: 'paused (feed window closed)',
};
export const actionText = (a: string) => ACTION[a] ?? a.replace(/_/g, ' ');
