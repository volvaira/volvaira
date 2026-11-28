import { meta } from '@/lib/meta';

export const metadata = meta('Shipped', 'What has shipped in Volvaira, in order. Each line can be checked on the site or through the API.', '/shipped');

const ITEMS = [
  { t: 'Chainlink feed reader', d: '29 feeds (25 stock tokens, 24/5 and 24/7), latestRoundData and getRoundData history cached per feed.', p: '/api/feeds' },
  { t: 'Wheel engine', d: 'CASH → short put → assigned → shares → covered call → called away, Black-Scholes premiums from realized vol, 24/5 pauses, breaker. Unit-tested.', p: '/docs#wheel' },
  { t: 'Rim test', d: 'Deterministic hourly replay with the roundId of every decision.', p: '/desk' },
  { t: 'House spinners + Spin log', d: 'NVDA conservative, TSLA aggressive, SPY steady; hourly ticks on live data.', p: '/api/spinners' },
  { t: 'Paper spinners from the Spin desk', d: 'No login, rate-limited, stored by id.', p: '/desk' },
  { t: 'Describe your wheel (AI)', d: 'Plain English → rule fields, validated and clamped by the server.', p: '/docs#ai' },
  { t: 'Spin log reasons (AI)', d: '1–2 sentences from the logged numbers only; numbers not in the entry are rejected.', p: '/docs#ai' },
  { t: 'Staking page and reader', d: 'Reads VairaStake once deployed; honest closed state before.', p: '/stake' },
  { t: 'Public API, MCP, llms.txt, agent card', d: 'No key; MCP with six read-only tools.', p: '/openapi.json' },
];

export default function Shipped() {
  return (
    <>
      <section className="phead">
        <div className="wrap">
          <div className="label">Shipped</div>
          <h1>What has shipped.</h1>
          <p>In build order. Each line links to where you can check it.</p>
        </div>
      </section>
      <section className="sec--tight">
        <div className="wrap">
          <ol className="ticks" style={{ listStyle: 'none' }}>
            {ITEMS.map((x) => <li key={x.t}><strong style={{ color: 'var(--ink)' }}>{x.t}</strong>. {x.d} <a href={x.p}>{x.p}</a></li>)}
          </ol>
        </div>
      </section>
    </>
  );
}
