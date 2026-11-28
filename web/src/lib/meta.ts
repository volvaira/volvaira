import type { Metadata } from 'next';

/** Per-page metadata: unique title + description, canonical, and OG/Twitter tags for the page. */
export function meta(title: string, description: string, path: string): Metadata {
  const t = `${title} · Volvaira`;
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: { title: t, description, url: path, type: 'website', siteName: 'Volvaira', images: [{ url: '/og.jpg', width: 1200, height: 630, alt: 'Volvaira: an orbital station wheel with signal-orange running lights above a dark planet' }] },
    twitter: { card: 'summary_large_image', site: '@volvaira', title: t, description, images: ['/og.jpg'] },
  };
}
