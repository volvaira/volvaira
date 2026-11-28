import { api } from '@/lib/api';
import { meta } from '@/lib/meta';
import type { Feeds, SpinLog, StakeStats } from '@/lib/types';
import { usd, utc } from '@/lib/format';
import { Code } from '@/components/Code';
import { Offline } from '@/components/Blocks';
import { RPC_URL } from '@/lib/config';

export const dynamic = 'force-dynamic';
export const metadata = meta('Verify', 'Check Volvaira yourself: the VairaStake contract on Blockscout and Sourcify, every Chainlink feed, and how to verify a Spin log entry against Chainlink with cast.', '/verify');

export default async function Verify() {
  const [stake, feeds, log] = await Promise.all([api<StakeStats>('/api/stake'), api<Feeds>('/api/feeds'), api<SpinLog>('/api/spinlog?limit=20')]);
  const e = log?.entries.find((x) => x.roundId && x.action !== 'skip') ?? log?.entries.find((x) => x.roundId) ?? null;
  return (
    <>
      <section className="phead">
        <div className="wrap">
          <div className="label">Verify</div>
          <h1>Check it yourself.</h1>
          <p>Volvaira reads public data and writes its decisions with the source attached. Below: the contract, the feeds, and the exact command to check one logged decision against Chainlink. You need nothing from us to run it.</p>
        </div>
      </section>
      <section className="sec--tight">
        <div className="wrap spin">
          <h2 style={{ fontSize: 'clamp(26px,3vw,36px)' }}>1. VairaStake</h2>
          {!stake ? <Offline what="VairaStake" /> : stake.deployed ? (
            <div className="frame pad">
              <dl className="kv">
                <dt>Address</dt><dd className="break">{stake.address}</dd>
                <dt>Token (immutable)</dt><dd className="break">{stake.token.address}</dd>
                <dt>Chain</dt><dd>Robinhood Chain 4663</dd>
              </dl>
              <div className="btn-row" style={{ marginTop: 14 }}>
                <a className="btn btn--sm" href={stake.links.blockscout} target="_blank" rel="noopener noreferrer">Blockscout ↗</a>
                <a className="btn btn--sm" href={stake.links.sourcify} target="_blank" rel="noopener noreferrer">Sourcify ↗</a>
                <a className="btn btn--sm" href={stake.links.source} target="_blank" rel="noopener noreferrer">Source code ↗</a>
              </div>
              <p className="small muted" style={{ marginTop: 12, marginBottom: 0 }}>No owner, no admin, no pause, no upgrade. ETH enters only through fund() or a plain transfer.</p>
            </div>
          ) : <div className="frame pad"><p style={{ margin: 0 }}>{stake.message} The address, Blockscout and Sourcify links will be listed here.</p></div>}

          <h2 style={{ fontSize: 'clamp(26px,3vw,36px)', marginTop: 32 }}>2. A Spin log entry against Chainlink</h2>
          {e ? (
            <div className="frame pad">
              <p>Latest logged decision: <strong>{e.action}</strong> by <span className="mono">{e.spinner}</span> at {utc(e.at)}, price {usd(e.price)} from round <span className="mono">{e.roundId}</span> of feed <span className="mono break">{e.feed}</span>.</p>
              <Code>{`cast call ${e.feed} "getRoundData(uint80)(uint80,int256,uint256,uint256,uint80)" ${e.roundId} --rpc-url ${RPC_URL}`}</Code>
              <p className="small" style={{ marginTop: 10, marginBottom: 0 }}>The second value ÷ 10<sup>8</sup> is the price in the entry ({e.price}); the fourth is updatedAt as unix seconds ({e.roundAt ? Math.floor(Date.parse(e.roundAt) / 1000) : '—'} = {utc(e.roundAt)}). Settlements use the first round at or after expiry: check that the round before it is older than the expiry time.</p>
            </div>
          ) : <Offline what="the Spin log" />}

          <h2 style={{ fontSize: 'clamp(26px,3vw,36px)', marginTop: 32 }}>3. The feeds</h2>
          {feeds ? (
            <div className="tbl-wrap">
              <table>
                <thead><tr><th scope="col">Id</th><th scope="col">Feed proxy</th><th scope="col">Hours</th><th scope="col">Latest round</th><th scope="col">Updated</th></tr></thead>
                <tbody>{feeds.feeds.map((f) => <tr key={f.id}><td className="num">{f.id}</td><td className="num small"><a href={f.link} target="_blank" rel="noopener noreferrer">{f.feed}</a></td><td className="num">{f.hours}</td><td className="num small">{f.roundId}</td><td className="num small">{utc(f.updatedAt)}</td></tr>)}</tbody>
              </table>
            </div>
          ) : <Offline what="the feeds" />}

          <h2 style={{ fontSize: 'clamp(26px,3vw,36px)', marginTop: 32 }}>4. What this page does not say</h2>
          <ul className="ticks">
            <li>It does not say any option was traded. Spinners are paper only; premiums are a Black-Scholes model.</li>
            <li>It does not say a Rim test predicts anything. It replays past rounds.</li>
            <li>It does not say stakers will earn a set amount. ETH is funded by hand from creator fees, with no fixed amount or schedule.</li>
            <li>It does not say VairaStake was audited by a third party. It was not.</li>
            <li>It does not say the AI decides or predicts. The engine decides; the model only fills a form and explains logged numbers.</li>
          </ul>
          <p className="small" style={{ marginTop: 16 }}>Machine-readable: <a href="/proof.json">/proof.json</a></p>
        </div>
      </section>
    </>
  );
}
