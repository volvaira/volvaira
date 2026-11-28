import Link from 'next/link';
import { api, getCa } from '@/lib/api';
import type { Dashboard, Feeds, SpinLog, Spinners, StakeStats, Stats } from '@/lib/types';
import { ACTION_LABEL, usd, utc } from '@/lib/format';
import { STAKE_COPY } from '@/lib/config';
import { HeroWheel } from '@/components/HeroWheel';
import { CopyButton } from '@/components/CopyButton';
import { Code } from '@/components/Code';
import { WheelExplainer } from '@/components/WheelExplainer';
import { DeskApp, type DeskFeed } from '@/components/DeskApp';
import { StakePanel } from '@/components/StakePanel';
import { DecisionTable } from '@/components/DecisionTable';
import { LiveStrip, Offline, SecHead, SpinnerCard, StakeNumbers } from '@/components/Blocks';

export const dynamic = 'force-dynamic';

const FAQ = [
  { q: 'Does Volvaira trade real options?', a: 'No. Spinners are paper only. There is no options venue on Robinhood Chain that Volvaira uses; options are synthetic and their premiums are modeled with Black-Scholes (r = 0) from the realized volatility of the Chainlink feed. No order is placed anywhere.' },
  { q: 'Where do the prices come from?', a: 'From the Chainlink USD feeds for Robinhood Chain stock tokens, read on chain 4663 with latestRoundData and, for history, getRoundData walking back round by round. Every decision stores the feed address and the roundId it used.' },
  { q: 'What does a Rim test prove?', a: 'That a set of rules would have produced a given equity curve on the real feed history, under the model. It is a replay, not a forecast, and the premium model is not a market quote.' },
  { q: 'What happens on weekends?', a: 'Most stock feeds are 24/5. Outside Sunday 20:00 – Friday 20:00 New York time, and on NYSE holidays, a 24/5 spinner sells no new option and logs one skip. An open option settles at the first round at or after its expiry. NVDA, TSLA, GOOGL and SNDK also have 24/7 feeds.' },
  { q: 'What do stakers get?', a: STAKE_COPY },
  { q: 'Is VairaStake audited?', a: 'It had an internal review, not a third-party audit. It has no admin, no pause and no upgrade path. Read it on /verify.' },
  { q: 'Do I need an account?', a: 'No. Rim tests and paper spinners need no login. A launched spinner gets an id; keep it to read its Spin log later. Staking needs a wallet on Robinhood Chain.' },
];

export default async function Home() {
  const [stats, feeds, spinners, log, stake, dash] = await Promise.all([
    api<Stats>('/api/stats'), api<Feeds>('/api/feeds'), api<Spinners>('/api/spinners'), api<SpinLog>('/api/spinlog?limit=8'), api<StakeStats>('/api/stake'), api<Dashboard>('/dashboard.json'),
  ]);
  const ca = await getCa(stats);
  const nvda = feeds?.feeds.find((f) => f.id === 'NVDA-247') ?? null;
  const lead = spinners?.house[0] ?? null;
  const ld = lead?.lastDecision ?? null;
  const deskFeeds: DeskFeed[] = (feeds?.feeds ?? []).map((f) => ({ id: f.id, symbol: f.symbol, name: f.name, hours: f.hours, price: f.price, historyFrom: f.historyFrom, paused: f.paused }));

  return (
    <>
      <section className="hero" aria-labelledby="hero-title">
        <HeroWheel />
        <div className="hero__shade" />
        <div className="wrap hero__grid">
          <div>
            <div className="label" style={{ marginBottom: 18 }}>The Wheel · Robinhood Chain · paper agents</div>
            <h1 id="hero-title">Wheel agents for stock tokens. <em>Every turn on the record.</em></h1>
            <p className="hero__sub">Set the rules once: put strike, call strike, tenor, size, breaker. A spinner sells synthetic puts and calls on Chainlink-priced stock tokens, hour by hour, and logs every decision with the round it used. Paper only.</p>
            <div className="btn-row">
              <Link className="btn btn--primary" href="/desk">Open Spin desk</Link>
              <a className="btn" href="#how">How it works</a>
            </div>
            <div className="hero__ca">
              <span className="label">$VAIRA CA</span>
              {ca ? <><code className="break">{ca}</code><CopyButton value={ca} /></> : <span>CA posts at launch</span>}
            </div>
          </div>
          <aside className="frame hero__card" aria-label="Live spinner">
            {lead ? (
              <>
                <div className="lc__top"><span className="label"><span className={`dot ${lead.status === 'running' ? '' : 'dot--off'}`} />{lead.name}</span><span className="tag">{lead.phase}</span></div>
                <dl className="kv">
                  <dt>{lead.ticker} feed ({lead.hours})</dt><dd className="live">{usd(lead.markPrice)}</dd>
                  <dt>Equity, mark to model</dt><dd className="live">{usd(lead.equity)}</dd>
                  <dt>Premiums collected</dt><dd className="live">{usd(lead.premiumsCollected)}</dd>
                  <dt>Open option</dt><dd>{lead.openOption ? `${lead.openOption.kind} @ ${usd(lead.openOption.strike)}` : 'none'}</dd>
                  <dt>Last tick</dt><dd>{utc(lead.lastTick)}</dd>
                </dl>
                {ld && <p className="lc__reason"><span className="accent">{ACTION_LABEL[ld.action] ?? ld.action}</span>: {ld.reason}. Chainlink round <span className="mono">{ld.roundId}</span>.</p>}
                <Link className="small" href="/desk">Open its Spin log →</Link>
              </>
            ) : <Offline what="the house spinners" />}
          </aside>
        </div>
      </section>

      <LiveStrip stats={stats} nvda={nvda ? { price: nvda.price, id: nvda.id } : null} />

      <section className="sec" id="how" aria-labelledby="how-t">
        <div className="wrap">
          <SecHead n="01" label="The wheel, one turn" id="how-t" title="Four steps, then it starts over.">
            Sell a put and get paid. If the stock falls through the strike, take the shares. Sell a call on them. If it rises through, they are sold. Each step below runs on the live {nvda ? `${nvda.symbol} 24/7` : ''} feed.
          </SecHead>
          {nvda && nvda.vol20d ? <WheelExplainer ticker={nvda.symbol} feedId={nvda.id} spot={nvda.price} vol={nvda.vol20d} roundId={nvda.roundId} updatedAt={nvda.updatedAt} /> : <Offline what="the NVDA feed" />}
        </div>
      </section>

      <section className="sec" aria-labelledby="desk-t">
        <div className="wrap">
          <SecHead n="02" label="Spin desk" id="desk-t" title="Rules in. A replay on real rounds out.">
            This is the app, not a picture of it. Pick a feed, set the rules, run a Rim test over the Chainlink history and compare the wheel with holding the token and with cash.
          </SecHead>
          {deskFeeds.length ? <DeskApp feeds={deskFeeds} compact initial="NVDA" /> : <Offline what="the feed list" />}
        </div>
      </section>

      <section className="sec" id="spinners" aria-labelledby="sp-t">
        <div className="wrap">
          <SecHead n="03" label="House spinners" id="sp-t" title="Three spinners. Watch them turn.">
            They tick once an hour on live feed data. Every entry in the Spin log names its Chainlink feed and roundId, so anyone can check it on chain.
          </SecHead>
          {spinners ? <div className="cols3">{spinners.house.map((s) => <SpinnerCard key={s.id} s={s} />)}</div> : <Offline what="the house spinners" />}
          <h3 style={{ margin: '40px 0 14px' }}>Spin log, latest</h3>
          {log ? <DecisionTable rows={log.entries} showSpinner /> : <Offline what="the Spin log" />}
          <p className="small" style={{ marginTop: 12 }}><a href="/api/spinlog">/api/spinlog</a> · <Link href="/verify">How to check an entry with cast</Link></p>
        </div>
      </section>

      <section className="sec" id="premium" aria-labelledby="pr-t">
        <div className="wrap">
          <SecHead n="04" label="Premium" id="pr-t" title="Stake $VAIRA. Collect ETH as it is funded.">
            {STAKE_COPY}
          </SecHead>
          <div className="cols2">
            <StakeNumbers s={stake} />
            <StakePanel stats={stake} />
          </div>
          <p className="small" style={{ marginTop: 16 }}><Link href="/stake">Stake page</Link> · <Link href="/token">What $VAIRA does</Link></p>
        </div>
      </section>

      <section className="sec" aria-labelledby="bnp-t">
        <div className="wrap">
          <SecHead n="05" label="Built, not promised" id="bnp-t" title="What runs today, and what does not.">
            Each line on the left links to the JSON that proves it. The right column lists what Volvaira does not do.
          </SecHead>
          <div className="cols2">
            <div className="frame pad">
              <div className="label">Live</div>
              {dash ? (
                <ul className="ticks" style={{ marginTop: 12 }}>
                  {dash.features.map((f) => <li key={f.id}><strong style={{ color: 'var(--ink)' }}>{f.feature}</strong> · <span className={f.status === 'live' ? 'live' : 'muted'}>{f.status}</span> · <a href={f.json.startsWith('POST') ? '/docs#api' : f.json}>{f.json}</a></li>)}
                </ul>
              ) : <Offline what="dashboard.json" />}
            </div>
            <div className="frame pad">
              <div className="label">Not built, not claimed</div>
              <ul className="ticks" style={{ marginTop: 12 }}>
                <li>Real options orders. Spinners are paper only.</li>
                <li>Market quotes for premiums. They are a Black-Scholes model.</li>
                <li>Moving anyone&apos;s stock tokens. A spinner holds nothing.</li>
                <li>A fixed staking yield or schedule. ETH is funded by hand.</li>
                <li>A third-party audit of VairaStake.</li>
              </ul>
            </div>
          </div>
          <p className="small" style={{ marginTop: 16 }}><Link href="/hub">Hub: every feature, with its proof</Link> · <Link href="/verify">Verify</Link></p>
        </div>
      </section>

      <section className="sec" aria-labelledby="api-t">
        <div className="wrap">
          <SecHead n="06" label="API and MCP" id="api-t" title="Read it from a terminal. Or from an agent.">
            No key. JSON for every number on this site, plus a read-only MCP server with five tools: feeds, rimtest, spinners, spinlog, stake.
          </SecHead>
          <div className="cols2">
            <div className="spin">
              <Code>{'curl -s https://volvaira.xyz/api/feeds'}</Code>
              <Code>{'curl -s "https://volvaira.xyz/api/spinlog?spinner=nvda-conservative&limit=5"'}</Code>
              <Code>{`curl -s -X POST https://volvaira.xyz/api/rimtest \\\n  -H 'content-type: application/json' \\\n  -d '{"symbol":"NVDA","days":30,"rules":{"putOtmPct":5,"callOtmPct":5,"tenorDays":7}}'`}</Code>
            </div>
            <div className="spin">
              <Code>{'{ "mcpServers": { "volvaira": { "url": "https://volvaira.xyz/mcp" } } }'}</Code>
              <p className="small">Or run it locally as one file: <a href="/mcp/volvaira-mcp.mjs">volvaira-mcp.mjs</a> (<a href="/mcp/volvaira-mcp.mjs.sha256">sha256</a>). Spec: <a href="/openapi.json">openapi.json</a> · <a href="/llms.txt">llms.txt</a> · <a href="/.well-known/agent-card.json">agent card</a>.</p>
            </div>
          </div>
        </div>
      </section>

      <section className="sec" aria-labelledby="faq-t">
        <div className="wrap">
          <SecHead n="07" label="FAQ" id="faq-t" title="Questions worth asking first." />
          <div className="faq">
            {FAQ.map((f) => <details key={f.q}><summary>{f.q}</summary><p>{f.a}</p></details>)}
          </div>
        </div>
      </section>

      <section className="sec cta" aria-labelledby="cta-t">
        <div className="wrap">
          <h2 id="cta-t">Set the rules. Let it turn.</h2>
          <div className="btn-row">
            <Link className="btn btn--primary" href="/desk">Open Spin desk</Link>
            <Link className="btn" href="/docs">Read the docs</Link>
          </div>
        </div>
      </section>
    </>
  );
}
