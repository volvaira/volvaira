import type { NextConfig } from 'next';

// Same-origin API: in production nginx sends these paths straight to the API; locally (and as a fallback)
// Next proxies them to VOLVAIRA_API so every "source" link on the site opens a real JSON document.
const API = (process.env.VOLVAIRA_API || 'http://127.0.0.1:4276').replace(/\/$/, '');

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  async rewrites() {
    return [
      { source: '/api/:path*', destination: `${API}/api/:path*` },
      { source: '/dashboard.json', destination: `${API}/dashboard.json` },
      { source: '/proof.json', destination: `${API}/proof.json` },
      { source: '/openapi.json', destination: `${API}/openapi.json` },
      { source: '/llms.txt', destination: `${API}/llms.txt` },
      { source: '/health', destination: `${API}/health` },
      { source: '/.well-known/agent-card.json', destination: `${API}/.well-known/agent-card.json` },
      { source: '/mcp', destination: `${API}/mcp` },
      { source: '/mcp/:path*', destination: `${API}/mcp/:path*` },
    ];
  },
  async redirects() {
    return [{ source: '/dashboard', destination: '/hub', permanent: true }];
  },
  async headers() {
    return [{ source: '/media/:path*', headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }] }];
  },
};

export default nextConfig;
