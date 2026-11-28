import localFont from 'next/font/local';

// Self-hosted IBM Plex woff2, Latin subset only (from @fontsource). Total ~100 KB.
export const display = localFont({ src: [{ path: '../fonts/condensed-600.woff2', weight: '600', style: 'normal' }], variable: '--font-display', display: 'swap' });
export const text = localFont({ src: [{ path: '../fonts/sans-400.woff2', weight: '400', style: 'normal' }, { path: '../fonts/sans-500.woff2', weight: '500', style: 'normal' }], variable: '--font-text', display: 'swap' });
export const mono = localFont({ src: [{ path: '../fonts/mono-400.woff2', weight: '400', style: 'normal' }, { path: '../fonts/mono-500.woff2', weight: '500', style: 'normal' }], variable: '--font-mono', display: 'swap', preload: false });
