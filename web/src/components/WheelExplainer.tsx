'use client';
import { useMemo, useState } from 'react';
import { bsPrice } from '@/lib/bs';
import { usd } from '@/lib/format';

// "The wheel, one turn": the four steps on one live feed. Spot and realized vol come from /api/feeds; strikes and
// premiums use the same Black-Scholes (r = 0) as the server engine. Drag the expiry price to see each outcome.
type Props = { ticker: string; feedId: string; spot: number; vol: number; roundId: string; updatedAt: string };

const STEPS = [
  { k: 'put', t: 'Sell a put', d: 'Cash-secured put 5% below spot, 7 days. The premium is paid now.' },
  { k: 'assigned', t: 'Assigned', d: 'Settles below the strike: the spinner buys the shares at the strike.' },
  { k: 'call', t: 'Sell a call', d: 'Covered call 5% above the cost, 7 days, on the shares it now holds.' },
  { k: 'away', t: 'Called away', d: 'Settles above the strike: the shares are sold. Back to cash, turn complete.' },
] as const;

export function WheelExplainer({ ticker, feedId, spot, vol, roundId, updatedAt }: Props) {
  const [step, setStep] = useState(0);
  const [move, setMove] = useState(2); // % move of the settlement price vs the strike's reference
  const size = 10_000;
  const yrs = 7 / 365;
  const m = useMemo(() => {
    const kPut = spot * 0.95;
    const qty = size / kPut;
    const pPut = bsPrice('put', spot, kPut, yrs, vol);
    const kCall = kPut * 1.05;
    const pCall = bsPrice('call', kPut, kCall, yrs, vol);
    return { kPut, qty, pPut, kCall, pCall };
  }, [spot, vol, yrs]);

  const isCall = step >= 2;
  const ref = isCall ? m.kPut : spot;
  const settle = ref * (1 + move / 100);
  // payoff per turn leg (USD) at the settlement price
  const legPnl = (s: number) => (isCall
    ? (Math.min(s, m.kCall) - m.kPut) * m.qty + m.pCall * m.qty
    : m.pPut * m.qty - Math.max(0, m.kPut - s) * m.qty);
  const pnl = legPnl(settle);
  const outcome = isCall
    ? settle > m.kCall ? `Settles at ${usd(settle)} > strike ${usd(m.kCall)}: called away at the strike.` : `Settles at ${usd(settle)} ≤ strike ${usd(m.kCall)}: call expires, shares kept, sell another call.`
    : settle < m.kPut ? `Settles at ${usd(settle)} < strike ${usd(m.kPut)}: assigned, ${m.qty.toFixed(3)} shares bought at the strike.` : `Settles at ${usd(settle)} ≥ strike ${usd(m.kPut)}: put expires, premium kept, sell another put.`;

  // payoff chart
  const W = 520, H = 220, pad = 36;
  const lo = ref * 0.82, hi = ref * 1.18;
  const xs = Array.from({ length: 61 }, (_, i) => lo + ((hi - lo) * i) / 60);
  const vals = xs.map(legPnl);
  const vmin = Math.min(...vals, 0), vmax = Math.max(...vals, 0);
  const X = (s: number) => pad + ((s - lo) / (hi - lo)) * (W - 2 * pad);
  const Y = (v: number) => 14 + (1 - (v - vmin) / (vmax - vmin || 1)) * (H - 44);
  const d = xs.map((s, i) => `${i ? 'L' : 'M'}${X(s).toFixed(1)},${Y(vals[i]).toFixed(1)}`).join('');
  const strike = isCall ? m.kCall : m.kPut;

  return (
    <div className="turn">
      <div className="steps" role="group" aria-label="Wheel steps">
        {STEPS.map((s, i) => (
          <button key={s.k} type="button" className="step" aria-pressed={step === i} onClick={() => { setStep(i); setMove(i === 0 ? 2 : i === 1 ? -8 : i === 2 ? -2 : 9); }}>
            <span className="step__n">0{i + 1}</span>
            <span><strong>{s.t}</strong><span className="small">{s.d}</span></span>
          </button>
        ))}
        <p className="small muted" style={{ marginTop: 8 }}>
          {ticker} spot <span className="live">{usd(spot)}</span> · realized vol <span className="live">{(vol * 100).toFixed(1)}%</span> · feed {feedId}, round <span className="mono">{roundId}</span>, {updatedAt.slice(0, 16).replace('T', ' ')} UTC. Paper only: synthetic options, Black-Scholes premiums.
        </p>
      </div>
      <div className="frame pad">
        <div className="lc__top"><span className="label">{isCall ? 'Covered call leg' : 'Short put leg'} · {usd(size, 0)} notional</span><span className="tag tag--acc">{STEPS[step].t}</span></div>
        <dl className="kv">
          <dt>{isCall ? 'Call strike' : 'Put strike'}</dt><dd>{usd(strike)}</dd>
          <dt>Premium collected</dt><dd className="live">{usd((isCall ? m.pCall : m.pPut) * m.qty)}</dd>
          <dt>Shares {isCall ? 'held' : 'if assigned'}</dt><dd>{m.qty.toFixed(4)}</dd>
          <dt>Price at expiry</dt><dd>{usd(settle)}</dd>
          <dt>Leg P&amp;L at that price</dt><dd style={{ color: pnl >= 0 ? 'var(--data)' : 'var(--accent)' }}>{usd(pnl)}</dd>
        </dl>
        <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Payoff of the ${isCall ? 'covered call' : 'short put'} leg at expiry`} style={{ marginTop: 14 }}>
          <line x1={pad} x2={W - pad} y1={Y(0)} y2={Y(0)} stroke="rgba(243,244,246,0.18)" />
          <line x1={X(strike)} x2={X(strike)} y1={10} y2={H - 26} stroke="rgba(255,90,31,0.5)" strokeDasharray="3 4" />
          <text x={X(strike) + 4} y={22} fontSize="11" fill="#FF5A1F" fontFamily="var(--mono)">strike</text>
          <path d={d} fill="none" stroke="#FF5A1F" strokeWidth="2.2" />
          <circle cx={X(settle)} cy={Y(pnl)} r="5" fill="#4AA8FF" />
          <text x={pad} y={H - 6} fontSize="11" fill="#8A909A" fontFamily="var(--mono)">{usd(lo, 0)}</text>
          <text x={W - pad} y={H - 6} textAnchor="end" fontSize="11" fill="#8A909A" fontFamily="var(--mono)">{usd(hi, 0)}</text>
        </svg>
        <label className="label" htmlFor="settle" style={{ display: 'block', marginTop: 10 }}>Price at expiry: {move > 0 ? '+' : ''}{move}% vs {isCall ? 'cost' : 'spot'}</label>
        <input id="settle" className="range" type="range" min={-18} max={18} step={1} value={move} onChange={(e) => setMove(Number(e.target.value))} />
        <p className="lc__reason" aria-live="polite">{outcome}</p>
      </div>
    </div>
  );
}
