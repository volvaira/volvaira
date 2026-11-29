import { DEFAULT_API_BASE } from './constants.js';
import type { ToolContext } from './types.js';

export class VolvairaApiError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'VolvairaApiError';
  }
}

export async function apiRequest(
  ctx: ToolContext,
  path: string,
  init?: { method?: 'GET' | 'POST'; body?: unknown },
): Promise<unknown> {
  const http = ctx.http ?? globalThis.fetch;
  if (typeof http !== 'function') throw new VolvairaApiError('No fetch implementation available.');
  const base = (ctx.apiBase ?? DEFAULT_API_BASE).replace(/\/+$/, '');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ctx.timeoutMs ?? 20_000);
  try {
    const res = await http(`${base}${path}`, {
      method: init?.method ?? 'GET',
      headers: init?.body === undefined ? { accept: 'application/json' } : { accept: 'application/json', 'content-type': 'application/json' },
      body: init?.body === undefined ? undefined : JSON.stringify(init.body),
      signal: controller.signal,
    });
    const text = await res.text();
    let json: unknown;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      throw new VolvairaApiError(`Volvaira API returned non-JSON (HTTP ${res.status}).`, res.status);
    }
    if (!res.ok) {
      const err = json && typeof json === 'object' && 'error' in json ? String((json as { error: unknown }).error) : `HTTP ${res.status}`;
      throw new VolvairaApiError(`Volvaira API error on ${path}: ${err}`, res.status);
    }
    return json;
  } catch (e) {
    if (e instanceof VolvairaApiError) throw e;
    if ((e as Error)?.name === 'AbortError') throw new VolvairaApiError(`Volvaira API timed out on ${path}.`);
    throw new VolvairaApiError(`Volvaira API request failed on ${path}: ${(e as Error)?.message ?? String(e)}`);
  } finally {
    clearTimeout(timer);
  }
}
