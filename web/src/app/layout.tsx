import type { Metadata, Viewport } from 'next';
import { Header } from '@/components/Header';
import { Footer } from '@/components/Footer';
import { Reveal } from '@/components/Reveal';
import { getCa } from '@/lib/api';
import { DESCRIPTION, SITE_URL, TAGLINE } from '@/lib/config';
import { display, mono, text } from './fonts';
import './globals.css';

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: `Volvaira · ${TAGLINE}`, template: '%s · Volvaira' },
  description: DESCRIPTION,
  alternates: { canonical: '/' },
  openGraph: { type: 'website', siteName: 'Volvaira', url: '/', images: [{ url: '/og.jpg', width: 1200, height: 630, alt: 'Volvaira: an orbital station wheel with signal-orange running lights above a dark planet' }] },
  twitter: { card: 'summary_large_image', site: '@volvaira' },
  icons: { icon: [{ url: '/favicon.ico' }, { url: '/favicon-32.png', sizes: '32x32', type: 'image/png' }, { url: '/icon-192.png', sizes: '192x192', type: 'image/png' }], apple: '/apple-icon.png' },
};

export const viewport: Viewport = { themeColor: '#0B0C0E', colorScheme: 'dark' };

const flags = `document.documentElement.classList.add('js');if(!matchMedia('(prefers-reduced-motion: reduce)').matches&&!sessionStorage.getItem('vl'))document.documentElement.classList.add('motion');try{sessionStorage.setItem('vl','1')}catch(e){}`;
const motionFlag = `if(!matchMedia('(prefers-reduced-motion: reduce)').matches)document.documentElement.classList.add('motion-ok')`;

const jsonLd = { '@context': 'https://schema.org', '@type': 'SoftwareApplication', name: 'Volvaira', applicationCategory: 'FinanceApplication', operatingSystem: 'Web', description: DESCRIPTION, url: SITE_URL };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const ca = await getCa();
  return (
    <html lang="en" className={`${display.variable} ${text.variable} ${mono.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: flags + ';' + motionFlag }} />
      </head>
      <body>
        <a className="skip-link" href="#main">Skip to content</a>
        <div id="loader" aria-hidden="true"><div className="ring" /></div>
        <Header ca={ca} />
        <main id="main" tabIndex={-1}>{children}</main>
        <Footer ca={ca} />
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }} />
        <Reveal />
      </body>
    </html>
  );
}
