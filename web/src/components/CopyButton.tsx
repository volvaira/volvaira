'use client';
import { useState } from 'react';

export function CopyButton({ value, label = 'Copy', className = 'btn btn--sm' }: { value: string; label?: string; className?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className={`${className} copy`}
      aria-label={`${label}: ${value.length > 48 ? value.slice(0, 48) + '…' : value}`}
      onClick={async () => {
        try { await navigator.clipboard.writeText(value); setDone(true); setTimeout(() => setDone(false), 1400); } catch { /* clipboard blocked */ }
      }}
    >
      {done ? 'Copied' : label}
    </button>
  );
}
