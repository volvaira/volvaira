import Link from 'next/link';
import { meta } from '@/lib/meta';

export const metadata = meta('Roadmap', 'Volvaira Revolutions: what is live and can be tried today, and the one next step being built. No dates.', '/roadmap');

const LIVE = [
  { n: 1, t: 'Feeds', d: 'Every Robinhood Chain stock-token Chainlink feed, live and with history from getRoundData.', href: '/api/feeds' },
  { n: 2, t: 'Rim test', d: 'Hourly replay of wheel rules over real rounds, vs hold and cash.', href: '/desk' },
  { n: 3, t: 'House spinners and the Spin log', d: 'Three paper spinners ticking hourly; every decision with its roundId.', href: '/#spinners' },
  { n: 4, t: 'Paper spinners for anyone', d: 'Launch your own from the Spin desk, no login.', href: '/desk' },
  { n: 5, t: 'AI helpers', d: 'Describe your wheel in plain English; reasons in the Spin log written from the logged numbers. Off when the server has no model key.', href: '/docs#ai' },
  { n: 6, t: 'API and MCP', d: 'Public JSON for every number, and a read-only MCP server.', href: '/docs#api' },
  { n: 7, t: 'Staking, funded automatically', d: 'VairaStake is live and verified. Creator fees go to VairaFeeSplitter: every hourly harvest sends 10% to stakers, streamed over about one hour.', href: '/stake' },
];

export default function Roadmap() {
  return (
    <>
      <section className="phead">
        <div className="wrap">
          <div className="label">Roadmap · Revolutions</div>
          <h1>Live first. One next step.</h1>
          <p>A Revolution is marked Live only when you can try it now. The rest is labeled for what it is. No dates.</p>
        </div>
      </section>
      <section className="sec--tight">
        <div className="wrap spin">
          {LIVE.map((r) => (
            <div key={r.n} className="frame pad" style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) auto', gap: 16, alignItems: 'center' }}>
              <div><div className="label"><span className="accent">Revolution {r.n}</span> · <span className="live">Live</span></div><h2 style={{ fontSize: 'clamp(22px,2.4vw,30px)', margin: '6px 0' }}>{r.t}</h2><p style={{ margin: 0 }}>{r.d}</p></div>
              <Link className="btn btn--sm" href={r.href}>Try it</Link>
            </div>
          ))}
          <div className="frame pad">
            <div className="label"><span className="accent">Revolution 8</span> · <span className="muted">Building</span></div>
            <h2 style={{ fontSize: 'clamp(22px,2.4vw,30px)', margin: '6px 0' }}>Public code</h2>
            <p style={{ margin: 0 }}>The app&apos;s source is being cleaned up for a public repository, asked for by the community. It becomes Live on this page when the repo is public. Until then every number is checkable through the API and the verified contracts.</p>
          </div>
        </div>
      </section>
    </>
  );
}
