// $VAIRA buy alerts for the group. OFF until VOLVAIRA_CA is set (the CA only exists at launch).
// Source: Pons API trade feed + the launch row (price, market cap, quote USD). Every buy ≥ VOLVAIRA_BUY_MIN_USD posts
// Spent / Got / Wallet · new holder / Price · MC / Venue / tx + buttons. Team wallets (VOLVAIRA_HIDE_WALLETS + the launch
// deployer + the creator-fee recipient) never get an alert and are never shown. The first run only remembers what exists.
import { cfg, log, ADDR_URL, CHART_URL, PONS_BUY, TX_URL } from './config.js';
import { compact, esc, ethAmt, short, usd } from './format.js';
import { readJson, writeJson } from './store.js';

export interface PonsTrade { id: string; side: 'buy' | 'sell'; trader: string; quoteAmount: number; tokenAmount: number; price: number; timestamp: number; txHash: string; venue: string }
export interface PonsLaunch { address: string; symbol: string; stage: string; deployer?: string; priceQuote: number | null; priceUsd?: number | null; marketCapUsd?: number | null;
  quote?: { symbol: string }; fees?: { creatorRecipient?: string | null } }
export interface BuyState { seeded: boolean; seen: string[]; holders: string[] }
export type Buttons = { text: string; url: string }[][];
export type BuySender = (html: string, buttons: Buttons) => Promise<void>;

export const loadBuyState = (file: string): BuyState => { const j = readJson<Partial<BuyState>>(file, {}); return { seeded: !!j.seeded, seen: j.seen || [], holders: j.holders || [] }; };
export const saveBuyState = (file: string, st: BuyState) => writeJson(file, { seeded: st.seeded, seen: st.seen.slice(-1000), holders: st.holders });

const quoteUsd = (L: PonsLaunch) => (L.priceUsd && L.priceQuote ? L.priceUsd / L.priceQuote : null);
const venueName = (v: string, stage: string) => (/pool|v4|uni/i.test(v || '') || stage === 'graduated' ? 'Uniswap v4' : 'Pons curve');

export function buyMsg(t: PonsTrade, L: PonsLaunch, newHolder: boolean, minUsd = cfg.buyMinUsd): { html: string; buttons: Buttons } {
  const q = quoteUsd(L);
  const spentUsd = q ? t.quoteAmount * q : null;
  const sym = L.symbol || 'VAIRA';
  const bars = '🟧'.repeat(Math.max(1, Math.min(20, Math.round((spentUsd ?? minUsd) / minUsd))));
  const heavy = spentUsd !== null && spentUsd >= minUsd * 10;
  const lines = [
    heavy ? `<b>$${esc(sym)} heavy buy</b>` : `<b>$${esc(sym)} buy</b>`,
    bars,
    '',
    `Spent: <b>${esc(ethAmt(t.quoteAmount))} ${esc(L.quote?.symbol || 'ETH')}</b>${spentUsd !== null ? ` (${esc(usd(spentUsd))})` : ''}`,
    `Got: <b>${esc(compact(t.tokenAmount))} ${esc(sym)}</b>`,
    `Wallet: <a href="${esc(ADDR_URL(t.trader))}">${esc(short(t.trader))}</a>${newHolder ? ' · new holder' : ''}`,
    `Price: ${esc(usd(L.priceUsd ?? null))}${L.marketCapUsd ? ` · MC ${esc(usd(L.marketCapUsd))}` : ''}`,
    `Venue: ${venueName(t.venue, L.stage)}`,
    t.txHash ? `<a href="${esc(TX_URL(t.txHash))}">View transaction</a>` : '',
  ].filter((l, i, a) => l !== '' || (i > 0 && a[i - 1] !== ''));
  const ca = L.address.toLowerCase();
  const buttons: Buttons = [
    [{ text: 'Buy on Pons', url: PONS_BUY(ca) }, { text: 'Chart', url: CHART_URL(ca) }],
    [{ text: 'Stake $VAIRA', url: `${cfg.site}/stake` }, { text: 'Check the tx', url: TX_URL(t.txHash) }],
  ];
  return { html: lines.join('\n').trim(), buttons };
}

/** one pass over the newest trades; returns the number of alerts sent */
export async function buyPass(trades: PonsTrade[], L: PonsLaunch, st: BuyState, send: BuySender, persist: () => void, minUsd = cfg.buyMinUsd): Promise<number> {
  const team = new Set([...cfg.hideWallets, (L.deployer || '').toLowerCase(), (L.fees?.creatorRecipient || '').toLowerCase()].filter(Boolean));
  const holders = new Set(st.holders);
  if (!st.seeded) {
    st.seen = trades.map((t) => t.id); st.seeded = true;
    for (const t of trades) if (t.side === 'buy') holders.add(t.trader.toLowerCase());
    st.holders = [...holders]; persist();
    log(`buy alerts seeded with ${trades.length} existing trade(s), nothing posted`);
    return 0;
  }
  const seen = new Set(st.seen);
  const q = quoteUsd(L);
  let sent = 0;
  for (const t of [...trades].sort((a, b) => a.timestamp - b.timestamp)) {
    if (seen.has(t.id)) continue;
    seen.add(t.id); st.seen.push(t.id);
    if (t.side !== 'buy') continue;
    const w = t.trader.toLowerCase();
    const newHolder = !holders.has(w);
    holders.add(w);
    if (team.has(w)) continue; // team wallets never appear
    const spentUsd = q ? t.quoteAmount * q : null;
    if (spentUsd === null || spentUsd < minUsd || sent >= 5) continue; // unknown USD price → no alert rather than a wrong one
    const m = buyMsg(t, L, newHolder, minUsd);
    try { await send(m.html, m.buttons); sent++; } catch (e: any) { log('buy alert send failed', e?.description ?? e?.message ?? e); }
  }
  st.holders = [...holders];
  persist();
  return sent;
}

async function pons<T>(path: string): Promise<T | null> {
  const r = await fetch(cfg.ponsApi + path, { headers: { accept: 'application/json', 'user-agent': 'Mozilla/5.0 (volvaira-agent)' }, signal: AbortSignal.timeout(15_000) });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`Pons API ${r.status}`);
  return (await r.json()) as T;
}

export function startBuyAlerts(send: BuySender) {
  if (!cfg.ca) { log('buy alerts off: VOLVAIRA_CA not set (the CA exists only at launch)'); return; }
  const st = loadBuyState(cfg.buyStateFile);
  const persist = () => saveBuyState(cfg.buyStateFile, st);
  log(`buy alerts on: $VAIRA ${cfg.ca} → group (>= $${cfg.buyMinUsd}, every ${cfg.buyPollSec} s)`);
  void (async () => {
    for (;;) {
      try {
        const d = await pons<any>(`/launches/${cfg.ca}`);
        const L: PonsLaunch | null = d?.launch ?? (d?.address ? d : null);
        if (!L) log('buy alerts: launch not found on Pons yet');
        else {
          const tr = await pons<{ items: PonsTrade[] }>(`/launches/${cfg.ca}?view=trades&limit=50`);
          const n = await buyPass(tr?.items || [], L, st, send, persist);
          if (n) log(`posted ${n} buy alert(s)`);
        }
      } catch (e) { log('buy loop', (e as Error).message); }
      await new Promise((res) => setTimeout(res, cfg.buyPollSec * 1000));
    }
  })();
}
