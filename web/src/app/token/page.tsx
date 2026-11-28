import Link from 'next/link';
import { api, getCa } from '@/lib/api';
import { meta } from '@/lib/meta';
import type { StakeStats } from '@/lib/types';
import { STAKE_COPY, dexUrl, ponsUrl } from '@/lib/config';
import { CopyButton } from '@/components/CopyButton';

export const dynamic = 'force-dynamic';
export const metadata = meta('Token', 'What $VAIRA does: stake it in VairaStake for ETH funded by hand from creator fees, streamed over about one hour. No promise of returns.', '/token');

export default async function Token() {
  const [ca, stake] = await Promise.all([getCa(), api<StakeStats>('/api/stake')]);
  return (
    <>
      <section className="phead">
        <div className="wrap">
          <div className="label">$VAIRA</div>
          <h1>What $VAIRA does.</h1>
          <p>One thing: it is the stake in VairaStake. {STAKE_COPY}</p>
        </div>
      </section>
      <section className="sec--tight">
        <div className="wrap cols2">
          <div className="frame pad">
            <div className="label">Contract address</div>
            {ca ? (
              <>
                <p className="mono break" style={{ margin: '10px 0', color: 'var(--ink)' }}>{ca}</p>
                <div className="btn-row"><CopyButton value={ca} label="Copy CA" /><a className="btn btn--sm" href={ponsUrl(ca)} target="_blank" rel="noopener noreferrer">Pons ↗</a><a className="btn btn--sm" href={dexUrl(ca)} target="_blank" rel="noopener noreferrer">DexScreener ↗</a></div>
              </>
            ) : <p style={{ marginTop: 10 }}>CA posts at launch. It will be the same address here, in the header and on X @volvaira.</p>}
            <div className="label" style={{ marginTop: 20 }}>VairaStake</div>
            <p style={{ marginTop: 8, marginBottom: 0 }}>{stake?.deployed ? <span className="mono break">{stake.address}</span> : 'Deployed about one hour after launch.'}</p>
          </div>
          <div className="prose">
            <ul className="ticks">
              <li>Stake $VAIRA in VairaStake, withdraw any time. No lock.</li>
              <li>ETH funded to the contract is streamed to stakers over about one hour, pro rata, once at least 1,000,000 $VAIRA is staked.</li>
              <li>The amount depends on creator fees that actually come in and on what is sent. It can be zero.</li>
              <li>No promise of returns. No fixed amount, no schedule.</li>
              <li>$VAIRA is not needed to use the Spin desk, Rim tests or the API.</li>
              <li>No team wallets are listed on this site.</li>
            </ul>
            <p style={{ marginTop: 16 }}><Link href="/stake">Stake</Link> · <Link href="/verify">Verify</Link> · <Link href="/docs#hazards">Hazards</Link></p>
          </div>
        </div>
      </section>
    </>
  );
}
