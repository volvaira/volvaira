import { getCa } from '@/lib/api';
import { meta } from '@/lib/meta';
import { DOMAIN, TG_URL, X_URL } from '@/lib/config';
import { CopyButton } from '@/components/CopyButton';

export const dynamic = 'force-dynamic';
export const metadata = meta('Community', 'Official Volvaira links: X @volvaira, Telegram t.me/volvaira and volvaira.xyz. One contract address. We never DM first and never ask for keys.', '/community');

export default async function Community() {
  const ca = await getCa();
  return (
    <>
      <section className="phead">
        <div className="wrap">
          <div className="label">Community</div>
          <h1>Official links. Only these.</h1>
          <p>If a link is not on this page, it is not ours.</p>
        </div>
      </section>
      <section className="sec--tight">
        <div className="wrap cols2">
          <div className="frame pad">
            <dl className="kv">
              <dt>X</dt><dd><a href={X_URL} target="_blank" rel="noopener noreferrer">@volvaira</a></dd>
              <dt>Telegram</dt><dd><a href={TG_URL} target="_blank" rel="noopener noreferrer">t.me/volvaira</a></dd>
              <dt>Site</dt><dd><a href={`https://${DOMAIN}`}>{DOMAIN}</a></dd>
              <dt>$VAIRA CA</dt><dd className="break">{ca ?? 'posts at launch'}</dd>
            </dl>
            {ca && <div style={{ marginTop: 12 }}><CopyButton value={ca} label="Copy CA" /></div>}
          </div>
          <ul className="ticks">
            <li>We never DM first, on X or on Telegram. Admins do not message you privately.</li>
            <li>We never ask for a seed phrase, private key or signature to &quot;verify&quot; anything.</li>
            <li>There is one contract address. It is the same here, in the header and on X.</li>
            <li>No support team will ask you to move funds.</li>
          </ul>
        </div>
      </section>
    </>
  );
}
