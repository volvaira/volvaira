import Link from 'next/link';
import { api } from '@/lib/api';
import { meta } from '@/lib/meta';

export const dynamic = 'force-dynamic';
export const metadata = meta('Fees', 'Where $VAIRA creator fees go: VairaFeeSplitter sends 10% to stakers and 90% to the project on every harvest. Live totals read from the contract.', '/fees');

interface Fees {
  splitter: string; stake: string; split: { stakePct: number; ownerPct: number };
  totalHarvestedEth: string; toStakersEth: string; toOwnerEth: string; waitingEth: string;
  harvest: string; block: number; readAt: string; links: { splitter: string; sourcify: string };
}
const fmt = (x?: string) => (x == null ? '—' : Number(x).toLocaleString('en-US', { maximumFractionDigits: 6 }) + ' ETH');

export default async function FeesPage() {
  const f = await api<Fees>('/api/fees');
  const rows: [string, string][] = [
    ['Creator fees harvested', fmt(f?.totalHarvestedEth)],
    ['To stakers (10%)', fmt(f?.toStakersEth)],
    ['To the project (90%)', fmt(f?.toOwnerEth)],
    ['Waiting for the next harvest', fmt(f?.waitingEth)],
  ];
  return (
    <>
      <section className="phead">
        <div className="wrap">
          <div className="label">Fees · VairaFeeSplitter</div>
          <h1>Every creator fee, split on chain.</h1>
          <p>The coin&apos;s creator fees go to VairaFeeSplitter. Each harvest sends 10% to VairaStake for stakers and 90% to the project. The split is fixed in the contract: no admin, no upgrade.</p>
        </div>
      </section>
      <section className="sec--tight" style={{ paddingTop: 0 }}>
        <div className="wrap">
          <div className="card" style={{ maxWidth: 640 }}>
            <div className="label" style={{ marginBottom: 14 }}>VairaFeeSplitter · live contract</div>
            <dl className="kv">
              {rows.map(([k, v]) => (<div key={k} style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0', borderBottom: '1px solid rgba(255,255,255,.06)' }}><dt>{k}</dt><dd style={{ margin: 0, fontFamily: 'var(--mono, monospace)' }}>{v}</dd></div>))}
            </dl>
            <p style={{ fontSize: 13, opacity: 0.7, marginTop: 14 }}>{f ? `Block ${f.block} · read ${f.readAt.replace('T', ' ').slice(0, 16)} UTC · ` : 'Contract read unavailable right now · '}<a href="/api/fees">/api/fees</a></p>
          </div>
        </div>
      </section>
      <section className="sec">
        <div className="wrap prose">
          <h2>How it works</h2>
          <ul>
            <li>Pons sends $VAIRA creator fees to VairaFeeSplitter, the fee recipient on the token&apos;s launch record.</li>
            <li><code>harvest()</code> sweeps the fees, then pays 10% to VairaStake through <code>fund()</code> and 90% to the project. {f?.harvest}</li>
            <li>Stakers receive their 10% streamed over about one hour. <Link href="/stake">Stake $VAIRA</Link>.</li>
          </ul>
          {f && <p>Contract: <a href={f.links.splitter}>{f.splitter}</a> · <a href={f.links.sourcify}>source on Sourcify</a></p>}
        </div>
      </section>
    </>
  );
}
