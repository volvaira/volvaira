'use client';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import type { Decision, Rules, Spinner } from '@/lib/types';
import { pct, usd, utc } from '@/lib/format';
import { EquityChart } from './EquityChart';
import { DecisionTable, fmtRules } from './DecisionTable';

// The Spin desk: pick a stock-token feed, set wheel rules, run a Rim test over real Chainlink rounds, launch a
// paper spinner (no login), read any Spin log. Everything goes through the public API.
export type DeskFeed = { id: string; symbol: string; name: string; hours: string; price: number; historyFrom: string | null; paused: boolean };

const RULES: { k: keyof Rules; label: string; min: number; max: number; step: number }[] = [
  { k: 'putOtmPct', label: 'Put strike, % below spot', min: 0, max: 50, step: 0.5 },
  { k: 'callOtmPct', label: 'Call strike, % above spot', min: 0, max: 50, step: 0.5 },
  { k: 'tenorDays', label: 'Tenor, days', min: 1, max: 60, step: 1 },
  { k: 'sizeUsd', label: 'Size, USD notional', min: 100, max: 10_000_000, step: 100 },
  { k: 'breakerPct', label: 'Breaker, max drawdown %', min: 1, max: 90, step: 1 },
  { k: 'volDays', label: 'Vol window, days', min: 5, max: 120, step: 1 },
];
const DEFAULT: Rules = { putOtmPct: 5, callOtmPct: 5, tenorDays: 7, sizeUsd: 10_000, breakerPct: 20, volDays: 14 };

type Rim = {
  symbol: string; ticker: string; feed: string; hours: string; start: string; end: string; ticks: number; days: number;
  asOf: { roundId: string; updatedAt: string; roundsInWindow: number };
  summary: { startPrice: number; endPrice: number; wheel: { equity: number; returnPct: number; maxDrawdownPct: number }; hold: { equity: number; returnPct: number; maxDrawdownPct: number }; cash: { equity: number; returnPct: number }; premiumsCollected: number; sold: { puts: number; calls: number }; assignments: number; calledAway: number; expiredWorthless: number; skips: number; breakerHit: boolean; endPhase: string };
  curve: { t: number; wheel: number; hold: number; cash: number }[];
  decisions: Decision[];
  rerun: unknown;
};

const MINE = 'volvaira.mySpinners';
const readMine = (): string[] => { try { return JSON.parse(localStorage.getItem(MINE) || '[]'); } catch { return []; } };

export function DeskApp({ feeds, compact = false, initial = 'NVDA', houseIds = [] }: { feeds: DeskFeed[]; compact?: boolean; initial?: string; houseIds?: string[] }) {
  const [symbol, setSymbol] = useState(feeds.some((f) => f.id === initial) ? initial : feeds[0]?.id ?? 'NVDA');
  const [days, setDays] = useState(30);
  const [rules, setRules] = useState<Rules>(DEFAULT);
  const [rim, setRim] = useState<Rim | null>(null);
  const [busy, setBusy] = useState<'' | 'rim' | 'launch' | 'compose'>('');
  const [err, setErr] = useState<string | null>(null);
  const [mine, setMine] = useState<string[]>([]);
  const [launched, setLaunched] = useState<Spinner | null>(null);
  const [logId, setLogId] = useState<string>(houseIds[0] ?? '');
  const [log, setLog] = useState<{ entries: Decision[]; name?: string } | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [desc, setDesc] = useState('');
  const [composed, setComposed] = useState<{ summary: string; unmapped: string[]; notes: string[]; model: string; filled: string[] } | null>(null);
  const [aiMsg, setAiMsg] = useState<string | null>(null);
  const feed = feeds.find((f) => f.id === symbol);
  const maxDays = feed?.historyFrom ? Math.max(3, Math.min(180, Math.floor((Date.now() - Date.parse(feed.historyFrom)) / 86_400_000) - 2)) : 180;

  // a feed with a shorter history (or rules filled by the AI) must never leave the Rim test length above its max
  useEffect(() => { setDays((d) => Math.min(Math.max(3, d), maxDays)); }, [maxDays]);

  useEffect(() => { setMine(readMine()); }, []);

  const run = async () => {
    setBusy('rim'); setErr(null);
    try {
      const r = await fetch('/api/rimtest', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ symbol, days: Math.min(days, maxDays), rules }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.errors?.join('; ') || j.message || j.error || `HTTP ${r.status}`);
      setRim(j); setShowAll(false);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(''); }
  };

  const launch = async () => {
    setBusy('launch'); setErr(null);
    try {
      const r = await fetch('/api/spinners', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ symbol, rules, name: `Paper ${feed?.symbol ?? symbol}` }) });
      const j = await r.json();
      if (r.status === 429) throw new Error(`Rate limited: try again in ${j.retryAfter ?? 60} s. Rim tests still work.`);
      if (!r.ok) throw new Error(j.errors?.join('; ') || j.message || j.error || `HTTP ${r.status}`);
      const sp = j.spinner as Spinner;
      const next = [sp.id, ...readMine().filter((x) => x !== sp.id)].slice(0, 20);
      try { localStorage.setItem(MINE, JSON.stringify(next)); } catch { /* private mode */ }
      setMine(next); setLaunched(sp); setLogId(sp.id);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(''); }
  };

  const compose = async () => {
    setBusy('compose'); setAiMsg(null); setComposed(null);
    try {
      const r = await fetch('/api/compose', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: desc }) });
      const j = await r.json();
      if (r.status === 429) throw new Error(`Rate limited: try again in ${j.retryAfter ?? 60} s.`);
      if (!r.ok) throw new Error(j.message || j.errors?.join('; ') || `HTTP ${r.status}`);
      const filled: string[] = [];
      if (j.symbol && feeds.some((f) => f.id === j.symbol)) { setSymbol(j.symbol); filled.push('feed'); }
      const next = { ...rules };
      for (const [k, v] of Object.entries(j.rules || {})) { if (typeof v === 'number' && k in next) { (next as Record<string, number>)[k] = v; filled.push(k); } }
      setRules(next);
      setComposed({ summary: j.summary, unmapped: j.unmapped || [], notes: j.notes || [], model: j.model, filled });
    } catch (e) { setAiMsg((e as Error).message); } finally { setBusy(''); }
  };

  const loadLog = useCallback(async (id: string) => {
    if (!id) return;
    try {
      const r = await fetch(`/api/spinlog?spinner=${encodeURIComponent(id)}&limit=50`);
      setLog(r.ok ? await r.json() : { entries: [] });
    } catch { setLog({ entries: [] }); }
  }, []);
  useEffect(() => { if (!compact && logId) loadLog(logId); }, [logId, compact, loadLog]);

  const s = rim?.summary;
  const shown = rim ? (showAll ? rim.decisions : rim.decisions.filter((d) => d.action !== 'skip').slice(0, compact ? 6 : 40)) : [];

  return (
    <div className="spin">
      <form className="frame pad" onSubmit={(e) => { e.preventDefault(); run(); }} aria-label="Wheel rules">
        {!compact && (
          <div style={{ marginBottom: 20, paddingBottom: 20, borderBottom: '1px solid var(--line)' }}>
            <div className="field">
              <label htmlFor="desc">Describe your wheel (optional, plain English, max 400 characters)</label>
              <textarea id="desc" maxLength={400} value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="e.g. Wheel TSLA on the 24/7 feed, puts 4% below, calls 6% above, 5-day expiry, $20k, stop after a 25% drawdown" />
            </div>
            <div className="btn-row" style={{ marginTop: 10, alignItems: 'center' }}>
              <button className="btn btn--sm" type="button" onClick={compose} disabled={busy !== '' || !desc.trim()}>{busy === 'compose' ? 'Reading…' : 'Fill the rules'}</button>
              <span className="small muted">A model fills the fields below; the server checks every value. Review them, run a Rim test, then launch.</span>
            </div>
            {aiMsg && <p className="err" role="alert" style={{ marginTop: 8 }}>{aiMsg}</p>}
            {composed && (
              <div className="small" role="status" style={{ marginTop: 10 }}>
                <span className="ai-tag">Filled by AI · {composed.model}</span>
                <div>{composed.summary} Fields set: {composed.filled.length ? composed.filled.join(', ') : 'none'}.</div>
                {composed.notes.length > 0 && <div className="muted">Checked by the server: {composed.notes.join('; ')}.</div>}
                {composed.unmapped.length > 0 && <div className="muted">Not mapped: {composed.unmapped.join('; ')}.</div>}
              </div>
            )}
          </div>
        )}
        <div className="fields">
          <div className="field">
            <label htmlFor="sym">Stock token feed</label>
            <select id="sym" value={symbol} onChange={(e) => setSymbol(e.target.value)}>
              {feeds.map((f) => <option key={f.id} value={f.id}>{f.symbol} · {f.hours}{f.paused ? ' · paused' : ''} · {usd(f.price)}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="days">Rim test length, days (max {maxDays})</label>
            <input id="days" type="number" inputMode="numeric" min={3} max={maxDays} value={days} onChange={(e) => setDays(Number(e.target.value))} />
          </div>
          {RULES.map((r) => (
            <div className="field" key={r.k}>
              <label htmlFor={r.k}>{r.label}</label>
              <input id={r.k} type="number" inputMode="decimal" min={r.min} max={r.max} step={r.step} value={rules[r.k]} onChange={(e) => setRules({ ...rules, [r.k]: Number(e.target.value) })} />
            </div>
          ))}
        </div>
        <div className="btn-row" style={{ marginTop: 18 }}>
          <button className="btn btn--primary" type="submit" disabled={busy !== ''}>{busy === 'rim' ? 'Replaying rounds…' : 'Run Rim test'}</button>
          {compact ? <Link className="btn" href="/desk">Open the full Spin desk</Link> : (
            <button className="btn" type="button" onClick={launch} disabled={busy !== ''}>{busy === 'launch' ? 'Launching…' : 'Launch paper spinner'}</button>
          )}
        </div>
        <p className="small muted" style={{ marginTop: 12, marginBottom: 0 }}>Paper only. Replays real Chainlink rounds hourly; premiums are Black-Scholes from the feed&apos;s realized volatility. A replay is not a forecast.</p>
        {err && <p className="err" role="alert" style={{ marginTop: 10 }}>{err}</p>}
      </form>

      {launched && (
        <div className="frame pad" role="status">
          <div className="label">Paper spinner launched</div>
          <p style={{ margin: '8px 0' }}><strong className="mono">{launched.id}</strong> on {launched.ticker} · {fmtRules(launched.rules)}. First tick: {launched.lastDecision ? `${launched.lastDecision.action} at round ${launched.lastDecision.roundId}` : 'no decision yet'}. It ticks every hour; its log is below and at <a href={launched.log}>{launched.log}</a>.</p>
        </div>
      )}

      {rim && s && (
        <div className="frame pad" aria-live="polite">
          <div className="lc__top" style={{ flexWrap: 'wrap' }}>
            <span className="label">Rim test · {rim.ticker} ({rim.hours}) · {utc(rim.start)} → {utc(rim.end)}</span>
            <span className="tag">{rim.asOf.roundsInWindow} rounds · {rim.ticks} hourly ticks</span>
          </div>
          <div className="cols3" style={{ margin: '8px 0 18px', gap: 12 }}>
            <div><div className="label">Wheel</div><div className="live" style={{ fontSize: 24 }}>{usd(s.wheel.equity)}</div><div className="small muted">{pct(s.wheel.returnPct)} · max DD {s.wheel.maxDrawdownPct}%</div></div>
            <div><div className="label">Hold</div><div className="live" style={{ fontSize: 24 }}>{usd(s.hold.equity)}</div><div className="small muted">{pct(s.hold.returnPct)} · max DD {s.hold.maxDrawdownPct}%</div></div>
            <div><div className="label">Cash</div><div className="live" style={{ fontSize: 24 }}>{usd(s.cash.equity)}</div><div className="small muted">0.00%</div></div>
          </div>
          <EquityChart curve={rim.curve} label={`Rim test equity: wheel ${pct(s.wheel.returnPct)}, hold ${pct(s.hold.returnPct)}, cash 0%`} />
          <p className="small" style={{ marginTop: 14 }}>
            Premiums {usd(s.premiumsCollected)} · {s.sold.puts} puts, {s.sold.calls} calls sold · {s.assignments} assigned · {s.calledAway} called away · {s.expiredWorthless} expired · {s.skips} skips{s.breakerHit ? ' · breaker hit' : ''} · ends in {s.endPhase}. Last round used: <span className="mono">{rim.asOf.roundId}</span>.
          </p>
          <DecisionTable rows={shown} empty="No entries in this window." />
          {!compact && rim.decisions.length > shown.length && <button type="button" className="btn btn--sm" style={{ marginTop: 12 }} onClick={() => setShowAll(true)}>Show all {rim.decisions.length} decisions (with skips)</button>}
          {!compact && <details style={{ marginTop: 14 }}><summary className="label" style={{ cursor: 'pointer', minHeight: 44, display: 'flex', alignItems: 'center' }}>Rerun this exact test (curl)</summary><pre className="code">{`curl -s -X POST https://volvaira.xyz/api/rimtest -H 'content-type: application/json' -d '${JSON.stringify(rim.rerun)}'`}</pre></details>}
        </div>
      )}

      {!compact && (
        <div className="frame pad">
          <div className="lc__top" style={{ flexWrap: 'wrap' }}>
            <span className="label">Spin log</span>
            <div className="field" style={{ minWidth: 240 }}>
              <label htmlFor="logsel" className="sr-only">Spinner</label>
              <select id="logsel" value={logId} onChange={(e) => setLogId(e.target.value)}>
                {houseIds.map((h) => <option key={h} value={h}>House · {h}</option>)}
                {mine.map((m) => <option key={m} value={m}>Mine · {m}</option>)}
              </select>
            </div>
          </div>
          <DecisionTable rows={log?.entries ?? []} why empty="No decisions logged for this spinner yet. Spinners tick once an hour." />
        </div>
      )}
    </div>
  );
}
