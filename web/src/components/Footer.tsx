import Link from 'next/link';
import { ALL_PAGES, DOMAIN, TG_URL, X_URL } from '@/lib/config';
import { CopyButton } from './CopyButton';

export function Footer({ ca }: { ca: string | null }) {
  return (
    <footer className="ftr">
      <div className="wrap">
        <div className="ftr__grid">
          <div>
            <div className="logo" style={{ minHeight: 0 }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/brand/mark-96.png" alt="" width={32} height={32} />
              <span>volvaira</span>
            </div>
            <p className="small" style={{ marginTop: 14, maxWidth: 380 }}>Paper wheel agents on Robinhood Chain stock-token Chainlink feeds. Synthetic options modeled with Black-Scholes. Not affiliated with Robinhood or Chainlink.</p>
            <div className="label" style={{ marginTop: 18 }}>$VAIRA contract</div>
            {ca ? (
              <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginTop: 6 }}><code className="small break">{ca}</code><CopyButton value={ca} label="Copy CA" /></div>
            ) : <p className="small" style={{ marginTop: 6 }}>CA posts at launch.</p>}
          </div>
          <div>
            <div className="label">Pages</div>
            <ul>{ALL_PAGES.map((p) => <li key={p.href}><Link href={p.href}>{p.label}</Link></li>)}</ul>
          </div>
          <div>
            <div className="label">Data and links</div>
            <ul>
              <li><a href="/dashboard.json">dashboard.json</a></li>
              <li><a href="/proof.json">proof.json</a></li>
              <li><a href="/openapi.json">openapi.json</a></li>
              <li><a href="/llms.txt">llms.txt</a></li>
              <li><a href="/.well-known/agent-card.json">agent-card.json</a></li>
              <li><a href={X_URL} target="_blank" rel="noopener noreferrer">X @volvaira</a></li>
              <li><a href={TG_URL} target="_blank" rel="noopener noreferrer">Telegram t.me/volvaira</a></li>
            </ul>
          </div>
        </div>
        <div className="ftr__base">
          <span>{DOMAIN} · Robinhood Chain 4663</span>
          <span>Paper only. No promise of returns. We never DM first and never ask for keys.</span>
        </div>
      </div>
    </footer>
  );
}
