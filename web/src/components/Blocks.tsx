// Server-rendered blocks shared by several pages. Every number comes from the API.
import Link from 'next/link';
import type { Spinner, StakeStats, Stats } from '@/lib/types';
import { ago, eth, pct, tokens, usd, utc, ACTION_LABEL } from '@/lib/format';
import { fmtRules } from './DecisionTable';

export function SecHead({ n, label, title, children, id }: { n: string; label: string; title: React.ReactNode; children?: React.ReactNode; id?: string }) {
  return (
    <div className="sec__head rv">
      <div className="label"><span className="accent">{n}</span> / {label}</div>
      <div>
        <h2 id={id}>{title}</h2>
        {children && <p>{children}</p>}
      </div>
    </div>
  );
}

export function Offline({ what }: { what: string }) {
  return <p className="muted small">API offline: {what} could not be read just now. Nothing is shown in its place.</p>;
}

export function LiveStrip({ stats, nvda }: { stats: Stats | null; nvda: { price: number; id: string } | null }) {
  if (!stats) return <div className="strip"><div className="wrap" style={{ padding: '20px var(--gutter)' }}><Offline what="live numbers" /></div></div>;
  const cells = [
    { k: 'Chainlink feeds read', v: `${stats.feeds.total}`, sub: `${stats.feeds.live} live · ${stats.feeds.paused} paused`, src: '/api/feeds' },
    { k: 'NVDA 24/7 feed', v: nvda ? usd(nvda.price) : '—', sub: 'latestRoundData', src: '/api/feeds' },
    { k: 'Spin log entries', v: `${stats.spinners.spinLogEntries}`, sub: `${stats.spinners.house} house · ${stats.spinners.paper} paper spinners`, src: '/api/spinlog' },
    { k: 'Rim tests run', v: `${stats.rimtests}`, sub: 'replays over real rounds', src: '/api/stats' },
    stats.stake.deployed
      ? { k: '$VAIRA staked', v: tokens(stats.stake.totalStaked), sub: `${eth(stats.stake.totalFundedEth)} funded`, src: '/api/stake' }
      : { k: 'VairaStake', v: 'Not open', sub: 'opens ~1 h after launch', src: '/api/stake' },
  ];
  return (
    <section className="strip" aria-label="Live numbers">
      <div className="wrap strip__in">
        {cells.map((c) => (
          <div className="strip__cell" key={c.k}>
            <div className="label">{c.k}</div>
            <div className="strip__val">{c.v}</div>
            <div className="small muted">{c.sub} · <a className="strip__src" href={c.src}>{c.src}</a></div>
          </div>
        ))}
      </div>
    </section>
  );
}

export function SpinnerCard({ s }: { s: Spinner }) {
  const d = s.lastDecision;
  return (
    <article className="frame pad spin rv">
      <div className="spin__head">
        <h3>{s.name}</h3>
        <span className={`tag ${s.status === 'running' ? 'tag--on' : 'tag--acc'}`}>{s.status}</span>
      </div>
      <div className="spin__rules">{s.ticker} · {s.hours} feed · {fmtRules(s.rules)}</div>
      <dl className="kv">
        <dt>Phase</dt><dd>{s.phase}</dd>
        <dt>Equity (mark to model)</dt><dd className="live">{usd(s.equity)}</dd>
        <dt>P&amp;L since start</dt><dd className="live">{usd(s.pnl)} ({pct(s.pnlPct)})</dd>
        <dt>Premiums collected</dt><dd className="live">{usd(s.premiumsCollected)}</dd>
        <dt>Open option</dt><dd>{s.openOption ? `${s.openOption.kind} ${usd(s.openOption.strike)} · exp ${s.openOption.expiry.slice(5, 16).replace('T', ' ')}` : 'none'}</dd>
        <dt>Ticks · last</dt><dd>{s.ticks} · {ago(s.lastTick)}</dd>
      </dl>
      {d && <p className="lc__reason"><span className="accent">{ACTION_LABEL[d.action] ?? d.action}</span> · {d.reason}. Round <span className="mono">{d.roundId}</span> ({utc(d.roundAt)}).</p>}
      <Link className="btn btn--sm" href={`/api/spinlog?spinner=${s.id}`} prefetch={false}>Spin log JSON</Link>
    </article>
  );
}

export function StakeNumbers({ s }: { s: StakeStats | null }) {
  if (!s) return <Offline what="VairaStake" />;
  if (!s.deployed) {
    return (
      <div className="frame pad">
        <div className="label">VairaStake</div>
        <p style={{ marginTop: 8 }}>{s.message}</p>
        <p className="small muted" style={{ marginBottom: 0 }}>Until then this panel shows no numbers. <a href="/api/stake">/api/stake</a> says the same.</p>
      </div>
    );
  }
  return (
    <div className="frame pad">
      <div className="lc__top"><span className="label">VairaStake · live contract</span><a className="small" href={s.links.blockscout} target="_blank" rel="noopener noreferrer">Blockscout ↗</a></div>
      <dl className="kv">
        <dt>Total staked</dt><dd className="live">{tokens(s.totalStaked)} $VAIRA</dd>
        <dt>Stream threshold</dt><dd>{tokens(s.minTotalStake)} $VAIRA {s.thresholdMet ? '· met' : '· not met'}</dd>
        <dt>Total funded</dt><dd className="live">{eth(s.totalFundedEth)}</dd>
        <dt>Fundings</dt><dd className="live">{s.fundings}</dd>
        <dt>Last funding</dt><dd>{utc(s.lastFundedAt)}</dd>
        <dt>Paid to stakers</dt><dd className="live">{eth(s.totalPaidToStakersEth)}</dd>
        <dt>Waiting in queue</dt><dd className="live">{eth(s.queuedEth)}</dd>
        <dt>Stream now</dt><dd className="live">{s.stream.active ? `${eth(s.stream.ethPerHour, 8)}/h until ${utc(s.stream.periodFinish).slice(11)}` : 'none'}</dd>
      </dl>
      <p className="small muted" style={{ marginTop: 12, marginBottom: 0 }}>Block {s.block} · read {utc(s.readAt)} · <a href="/api/stake">/api/stake</a></p>
    </div>
  );
}
