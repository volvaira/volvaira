import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = { title: 'Not found', robots: { index: false } };

export default function NotFound() {
  return (
    <section className="phead">
      <div className="wrap">
        <div className="label">404</div>
        <h1>Off the rim.</h1>
        <p>This page does not exist. The wheel is still turning elsewhere.</p>
        <div className="btn-row" style={{ marginTop: 24 }}><Link className="btn btn--primary" href="/">Back home</Link><Link className="btn" href="/desk">Open Spin desk</Link></div>
      </div>
    </section>
  );
}
