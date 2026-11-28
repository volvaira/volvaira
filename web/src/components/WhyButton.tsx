'use client';
import { useState } from 'react';

// On-demand AI reason for a paper spinner's Spin log entry (cached server-side after the first call).
export function WhyButton({ spinner, seq }: { spinner: string; seq: number }) {
  const [state, setState] = useState<{ text: string; model?: string; err?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  if (state && !state.err) return <div className="small" style={{ marginTop: 6 }}><span className="ai-tag">Reason written by AI from the logged numbers · {state.model}</span><div>{state.text}</div></div>;
  return (
    <div style={{ marginTop: 6 }}>
      <button type="button" className="btn btn--sm" disabled={busy} onClick={async () => {
        setBusy(true);
        try {
          const r = await fetch('/api/spinlog/reason', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ spinner, seq }) });
          const j = await r.json();
          setState(r.ok ? { text: j.reason, model: j.reasonModel } : { text: j.message || `HTTP ${r.status}`, err: true });
        } catch { setState({ text: 'The request failed.', err: true }); } finally { setBusy(false); }
      }}>{busy ? 'Writing…' : 'Why?'}</button>
      {state?.err && <div className="small muted" role="status">{state.text}</div>}
    </div>
  );
}
