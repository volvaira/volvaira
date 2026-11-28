// Spin log / Rim test decisions. Every row links the Chainlink feed and shows the roundId it used.
import type { Decision } from '@/lib/types';
import { ACTION_LABEL, num, usd, utc } from '@/lib/format';
import { EXPLORER } from '@/lib/config';
import { WhyButton } from './WhyButton';

export function DecisionTable({ rows, showSpinner = false, empty = 'No decisions yet.', why = false }: { rows: Decision[]; showSpinner?: boolean; empty?: string; why?: boolean }) {
  if (!rows.length) return <p className="muted small">{empty}</p>;
  return (
    <div className="tbl-wrap">
      <table>
        <thead>
          <tr>
            <th scope="col">Time</th>{showSpinner && <th scope="col">Spinner</th>}<th scope="col">Action</th><th scope="col">Price</th><th scope="col">Strike</th><th scope="col">Premium</th><th scope="col">Equity</th><th scope="col">Chainlink round</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((d, i) => (
            <tr key={`${d.seq ?? i}-${d.t}-${d.action}`}>
              <td className="num">{utc(d.at)}</td>
              {showSpinner && <td className="num">{d.spinner}</td>}
              <td><span className={`tag ${d.action === 'skip' ? '' : d.action === 'breaker' || d.action === 'assigned' ? 'tag--acc' : 'tag--on'}`} title={d.note ?? d.reason}>{ACTION_LABEL[d.action] ?? d.action}</span><div className="small" style={{ marginTop: 4, maxWidth: 340 }}>{d.reasonModel ? <><span className="ai-tag">Reason written by AI from the logged numbers · {d.reasonModel}</span><div>{d.reason}</div><div className="muted">Engine: {d.note}</div></> : <span className="muted">{d.note ?? d.reason}</span>}</div>{why && !d.reasonModel && d.spinner?.startsWith('p-') && d.seq != null && <WhyButton spinner={d.spinner} seq={d.seq} />}</td>
              <td className="num live">{d.price == null ? '—' : usd(d.price)}</td>
              <td className="num">{d.strike == null ? '—' : usd(d.strike)}</td>
              <td className="num">{d.premiumTotal == null ? '—' : usd(d.premiumTotal)}</td>
              <td className="num">{d.equity == null ? '—' : usd(d.equity)}</td>
              <td className="num small">{d.roundId ? <a href={`${EXPLORER}/address/${d.feed}?tab=read_proxy`} target="_blank" rel="noopener noreferrer" title={`feed ${d.feed}`}>{d.roundId}</a> : '—'}<div className="muted">{d.roundAt ? utc(d.roundAt) : ''}</div></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export const fmtRules = (r: { putOtmPct: number; callOtmPct: number; tenorDays: number; sizeUsd: number; breakerPct: number; volDays: number }) =>
  `put −${r.putOtmPct}% · call +${r.callOtmPct}% · ${r.tenorDays}d · ${usd(r.sizeUsd, 0)} · breaker ${r.breakerPct}% · vol ${r.volDays}d`;
export { num };
