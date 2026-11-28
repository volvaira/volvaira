// Server-side reads from the Volvaira API (VOLVAIRA_API). Every number on the site comes through here.
// When the API is unreachable callers get null and render an honest "API offline" state.
import 'server-only';
import type { Stats } from './types';

export const API_BASE = (process.env.VOLVAIRA_API || 'http://127.0.0.1:4276').replace(/\/$/, '');

export async function api<T>(path: string, init?: RequestInit): Promise<T | null> {
  try {
    const r = await fetch(`${API_BASE}${path}`, { cache: 'no-store', signal: AbortSignal.timeout(6000), ...init });
    if (!r.ok) return null;
    return (await r.json()) as T;
  } catch {
    return null;
  }
}

/** The token CA: the API's TOKEN_ADDRESS first, VAIRA_CA in the web env as a fallback. null before launch. */
export async function getCa(stats?: Stats | null): Promise<string | null> {
  const s = stats === undefined ? await api<Stats>('/api/stats') : stats;
  const ca = s?.ca || process.env.VAIRA_CA || '';
  return /^0x[0-9a-fA-F]{40}$/.test(ca) ? ca : null;
}
