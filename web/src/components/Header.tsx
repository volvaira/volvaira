'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { NAV, TG_URL, X_URL, dexUrl, ponsUrl } from '@/lib/config';
import { CopyButton } from './CopyButton';
import { MenuIcon, TgIcon, XIcon } from './Icons';

export function Header({ ca }: { ca: string | null }) {
  const path = usePathname();
  const [menu, setMenu] = useState(false);
  const [buy, setBuy] = useState(false);
  const buyRef = useRef<HTMLDivElement>(null);
  useEffect(() => { setMenu(false); setBuy(false); }, [path]);
  useEffect(() => {
    const close = (e: MouseEvent) => { if (buyRef.current && !buyRef.current.contains(e.target as Node)) setBuy(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { setBuy(false); setMenu(false); } };
    document.addEventListener('click', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('click', close); document.removeEventListener('keydown', esc); };
  }, []);
  const cur = (href: string) => (path === href ? 'page' : undefined);
  return (
    <header className="hdr">
      <div className="wrap hdr__in">
        <Link href="/" className="logo" aria-label="Volvaira home">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/mark-96.png" alt="" width={32} height={32} />
          <span>volvaira</span>
        </Link>
        <nav className="nav" aria-label="Main">
          {NAV.map((n) => <Link key={n.href} href={n.href} aria-current={cur(n.href)}>{n.label}</Link>)}
        </nav>
        <div className="hdr__right">
          <a className="iconbtn hdr__x" href={X_URL} target="_blank" rel="noopener noreferrer" aria-label="Volvaira on X (@volvaira)"><XIcon /></a>
          <a className="iconbtn hdr__x" href={TG_URL} target="_blank" rel="noopener noreferrer" aria-label="Volvaira Telegram group"><TgIcon /></a>
          <div className="buy" ref={buyRef} data-open={buy}>
            <button type="button" className="btn btn--sm" aria-expanded={buy} aria-haspopup="true" onClick={() => setBuy((v) => !v)}>Buy $VAIRA ▾</button>
            <div className="buy__menu frame" role="menu">
              {ca ? (
                <>
                  <a role="menuitem" href={ponsUrl(ca)} target="_blank" rel="noopener noreferrer">Pons launchpad <span aria-hidden="true">↗</span></a>
                  <a role="menuitem" href={dexUrl(ca)} target="_blank" rel="noopener noreferrer">DexScreener <span aria-hidden="true">↗</span></a>
                  <div className="buy__ca">
                    <div className="label">Contract address</div>
                    <code className="small break">{ca}</code>
                    <div style={{ marginTop: 8 }}><CopyButton value={ca} label="Copy CA" /></div>
                  </div>
                </>
              ) : (
                <>
                  <span className="buy__item muted" aria-disabled="true">Pons launchpad</span>
                  <span className="buy__item muted" aria-disabled="true">DexScreener</span>
                  <div className="buy__ca"><div className="label">Contract address</div><p className="small" style={{ margin: '6px 0 0' }}>CA posts at launch. One address, on this site and on X.</p></div>
                </>
              )}
            </div>
          </div>
          <Link href="/desk" className="btn btn--sm btn--primary hdr__app">Open app</Link>
          <button type="button" className="iconbtn burger" aria-label={menu ? 'Close menu' : 'Open menu'} aria-expanded={menu} aria-controls="mnav" onClick={() => setMenu((v) => !v)}><MenuIcon /></button>
        </div>
      </div>
      <nav id="mnav" className="mnav" data-open={menu} aria-label="Mobile">
        <Link href="/" aria-current={cur('/')}>Home</Link>
        {NAV.map((n) => <Link key={n.href} href={n.href} aria-current={cur(n.href)}>{n.label}</Link>)}
        <Link href="/token">Token</Link>
        <a href={X_URL} target="_blank" rel="noopener noreferrer">X @volvaira</a>
        <a href={TG_URL} target="_blank" rel="noopener noreferrer">Telegram</a>
      </nav>
    </header>
  );
}
