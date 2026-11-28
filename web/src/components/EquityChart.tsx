// Equity curve: wheel (orange) vs hold (blue) vs cash (grey dashed). Pure SVG, server- or client-rendered.
type P = { t: number; wheel: number; hold: number; cash: number };

export function EquityChart({ curve, height = 260, label }: { curve: P[]; height?: number; label: string }) {
  if (!curve.length) return null;
  const W = 800, H = height, padL = 56, padR = 12, padT = 12, padB = 26;
  const ys = curve.flatMap((p) => [p.wheel, p.hold, p.cash]);
  let lo = Math.min(...ys), hi = Math.max(...ys);
  const span = hi - lo || 1; lo -= span * 0.06; hi += span * 0.06;
  const t0 = curve[0].t, t1 = curve[curve.length - 1].t || t0 + 1;
  const x = (t: number) => padL + ((t - t0) / Math.max(1, t1 - t0)) * (W - padL - padR);
  const y = (v: number) => padT + (1 - (v - lo) / (hi - lo)) * (H - padT - padB);
  const path = (k: 'wheel' | 'hold' | 'cash') => curve.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p[k]).toFixed(1)}`).join('');
  const ticks = [0, 0.5, 1].map((f) => lo + (hi - lo) * f);
  const dates = [t0, (t0 + t1) / 2, t1].map((t) => new Date(t * 1000).toISOString().slice(5, 10));
  return (
    <figure style={{ margin: 0 }}>
      <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
        {ticks.map((v) => (
          <g key={v}>
            <line x1={padL} x2={W - padR} y1={y(v)} y2={y(v)} stroke="rgba(243,244,246,0.08)" />
            <text x={padL - 8} y={y(v) + 4} textAnchor="end" fontSize="11" fill="#8A909A" fontFamily="var(--mono)">{Math.round(v).toLocaleString('en-US')}</text>
          </g>
        ))}
        {dates.map((d, i) => <text key={i} x={[padL, (padL + W - padR) / 2, W - padR][i]} y={H - 6} textAnchor={['start', 'middle', 'end'][i] as 'start'} fontSize="11" fill="#8A909A" fontFamily="var(--mono)">{d}</text>)}
        <path d={path('cash')} fill="none" stroke="#8A909A" strokeWidth="1.2" strokeDasharray="4 4" />
        <path d={path('hold')} fill="none" stroke="#4AA8FF" strokeWidth="1.6" />
        <path d={path('wheel')} fill="none" stroke="#FF5A1F" strokeWidth="2.2" />
      </svg>
      <figcaption className="legend" style={{ marginTop: 8 }}>
        <span><i style={{ background: '#FF5A1F' }} />Wheel</span>
        <span><i style={{ background: '#4AA8FF' }} />Hold the stock token</span>
        <span><i style={{ background: '#8A909A' }} />Cash</span>
      </figcaption>
    </figure>
  );
}
