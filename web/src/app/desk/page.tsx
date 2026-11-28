import { api } from '@/lib/api';
import { meta } from '@/lib/meta';
import type { Feeds, Spinners } from '@/lib/types';
import { DeskApp, type DeskFeed } from '@/components/DeskApp';
import { Offline } from '@/components/Blocks';
import { usd } from '@/lib/format';

export const dynamic = 'force-dynamic';
export const metadata = meta('Spin desk', 'Pick a Robinhood Chain stock-token feed, set wheel rules, run a Rim test over real Chainlink rounds and launch a paper spinner. No login. Paper only.', '/desk');

export default async function Desk() {
  const [feeds, spinners] = await Promise.all([api<Feeds>('/api/feeds'), api<Spinners>('/api/spinners')]);
  const list: DeskFeed[] = (feeds?.feeds ?? []).map((f) => ({ id: f.id, symbol: f.symbol, name: f.name, hours: f.hours, price: f.price, historyFrom: f.historyFrom, paused: f.paused }));
  return (
    <>
      <section className="phead">
        <div className="wrap">
          <div className="label">Spin desk · paper only</div>
          <h1>Set the rules. Replay them on real rounds.</h1>
          <p>Choose a feed, five rules and a size. A Rim test replays them hour by hour over the Chainlink history and compares the wheel with holding the token and with cash. Launch it as a paper spinner and it keeps turning on live data, once an hour.</p>
        </div>
      </section>
      <section className="sec--tight" style={{ paddingTop: 0 }}>
        <div className="wrap">
          {list.length ? <DeskApp feeds={list} initial="NVDA" houseIds={(spinners?.house ?? []).map((s) => s.id)} /> : <Offline what="the feed list" />}
        </div>
      </section>
      <section className="sec">
        <div className="wrap cols2">
          <div>
            <h2 style={{ fontSize: 'clamp(26px,3vw,36px)', marginBottom: 14 }}>How the desk decides</h2>
            <ul className="ticks">
              <li>Every hour: if an option has reached expiry, it settles at the first Chainlink round at or after the expiry time.</li>
              <li>Short put settles below the strike → assigned: shares bought at the strike. Short call settles above → called away.</li>
              <li>With no open option: holding cash → sell a put; holding shares → sell a covered call. Size is all cash secured.</li>
              <li>Premium = Black-Scholes, r = 0, volatility = realized volatility of daily feed samples over the window.</li>
              <li>No new option while a 24/5 feed is outside its window, when the last round is older than 36 h, or after the breaker trips.</li>
            </ul>
          </div>
          <div>
            <h2 style={{ fontSize: 'clamp(26px,3vw,36px)', marginBottom: 14 }}>Feeds on the desk</h2>
            <div className="tbl-wrap">
              <table>
                <thead><tr><th scope="col">Feed</th><th scope="col">Hours</th><th scope="col">Price</th><th scope="col">Vol 20d</th><th scope="col">State</th></tr></thead>
                <tbody>
                  {(feeds?.feeds ?? []).map((f) => (
                    <tr key={f.id}><td className="num"><a href={f.link} target="_blank" rel="noopener noreferrer">{f.id}</a></td><td className="num">{f.hours}</td><td className="num live">{usd(f.price)}</td><td className="num">{f.vol20d == null ? '—' : `${(f.vol20d * 100).toFixed(1)}%`}</td><td>{f.paused ? <span className="tag">paused</span> : <span className="tag tag--on">live</span>}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
