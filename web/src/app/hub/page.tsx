import Link from 'next/link';
import { api } from '@/lib/api';
import { meta } from '@/lib/meta';
import type { Dashboard, Feeds } from '@/lib/types';
import { utc } from '@/lib/format';
import { LiveStrip, Offline } from '@/components/Blocks';

export const dynamic = 'force-dynamic';
export const metadata = meta('Hub', 'Every Volvaira feature, with its proof: a sample run, the JSON behind it and a link to try it. Built from /dashboard.json.', '/hub');

const isPost = (j: string) => j.startsWith('POST');

export default async function Hub() {
  const [d, feeds] = await Promise.all([api<Dashboard>('/dashboard.json'), api<Feeds>('/api/feeds')]);
  const nvda = feeds?.feeds.find((f) => f.id === 'NVDA-247') ?? null;
  return (
    <>
      <section className="phead">
        <div className="wrap">
          <div className="label">Hub · every feature, with its proof</div>
          <h1>Every feature, with its proof.</h1>
          <p>One row per feature: whether it runs, a sample taken from the live API, the JSON to check it and a place to try it. This page is rendered from <a href="/dashboard.json">/dashboard.json</a>{d ? `, generated ${utc(d.generatedAt)}` : ''}.</p>
        </div>
      </section>
      {d && <LiveStrip stats={d.stats} nvda={nvda ? { price: nvda.price, id: nvda.id } : null} />}
      <section className="sec--tight">
        <div className="wrap spin">
          {!d ? <Offline what="dashboard.json" /> : d.features.map((f, i) => (
            <article key={f.id} className="frame pad rv" id={f.id}>
              <div className="lc__top" style={{ flexWrap: 'wrap' }}>
                <h2 style={{ fontSize: 'clamp(22px,2.4vw,30px)' }}><span className="accent mono" style={{ fontSize: 14, marginRight: 10 }}>{String(i + 1).padStart(2, '0')}</span>{f.feature}</h2>
                <span className={`tag ${f.status === 'live' ? 'tag--on' : ''}`}>{f.status}</span>
              </div>
              <details>
                <summary className="label" style={{ cursor: 'pointer', minHeight: 44, display: 'flex', alignItems: 'center' }}>Sample run (live JSON)</summary>
                <pre className="code" style={{ maxHeight: 360, whiteSpace: 'pre' }}>{JSON.stringify(f.proof, null, 2).slice(0, 6000)}</pre>
              </details>
              <div className="btn-row" style={{ marginTop: 12 }}>
                {isPost(f.json) ? <Link className="btn btn--sm" href="/docs#api">{f.json}</Link> : <a className="btn btn--sm" href={f.json}>{f.json}</a>}
                <Link className="btn btn--sm btn--primary" href={f.try}>Try it</Link>
              </div>
            </article>
          ))}
        </div>
      </section>
    </>
  );
}
