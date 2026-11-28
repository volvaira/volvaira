import Link from 'next/link';
import { api } from '@/lib/api';
import { meta } from '@/lib/meta';
import type { StakeStats } from '@/lib/types';
import { STAKE_COPY } from '@/lib/config';
import { StakeNumbers } from '@/components/Blocks';
import { StakePanel } from '@/components/StakePanel';

export const dynamic = 'force-dynamic';
export const metadata = meta('Stake', 'Stake $VAIRA in VairaStake. Stakers are paid 10% of every creator fee in ETH, routed automatically and streamed over about one hour. No lock, no admin, no promised amount.', '/stake');

export default async function Stake() {
  const s = await api<StakeStats>('/api/stake');
  return (
    <>
      <section className="phead">
        <div className="wrap">
          <div className="label">Premium · VairaStake</div>
          <h1>Stake $VAIRA. Collect ETH as it is funded.</h1>
          <p>{STAKE_COPY}</p>
        </div>
      </section>
      <section className="sec--tight" style={{ paddingTop: 0 }}>
        <div className="wrap cols2">
          <StakeNumbers s={s} />
          <StakePanel stats={s} />
        </div>
      </section>
      <section className="sec">
        <div className="wrap prose">
          <h2>How the contract pays</h2>
          <ul>
            <li>The coin's creator fees go to VairaFeeSplitter. Each <code>harvest()</code> sends 10% to VairaStake through <code>fund()</code> and 90% to the project. A keeper calls it every hour; anyone can. <Link href="/fees">See every harvest total</Link>.</li>
            <li>Each funding is streamed to stakers over about one hour, pro rata to stake, once at least 1,000,000 $VAIRA is staked in total. Funding below that threshold waits in a queue and starts streaming when the threshold is reached.</li>
            <li>Stake, withdraw and claim any time. There is no lock and no admin key: nobody can pause the contract or move staked tokens.</li>
            <li>Queued ETH stays in the contract if total stake never reaches the threshold again. No admin can move it.</li>
                      </ul>
          <p>Every number on this page comes from <a href="/api/stake">/api/stake</a>, read from the contract at the latest block. <Link href="/verify">Verify the contract</Link>.</p>
        </div>
      </section>
    </>
  );
}
