import type { MetadataRoute } from 'next';
import { ALL_PAGES, SITE_URL } from '@/lib/config';

export default function sitemap(): MetadataRoute.Sitemap {
  return ALL_PAGES.map((p) => ({ url: `${SITE_URL}${p.href === '/' ? '' : p.href}`, changeFrequency: p.href === '/' || p.href === '/hub' ? 'hourly' : 'weekly', priority: p.href === '/' ? 1 : 0.7 }));
}
