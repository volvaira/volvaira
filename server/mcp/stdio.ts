// Volvaira MCP over stdio (read-only): feeds, rimtest, spinners, spinlog, stake, compose.
// Built as ONE file with every dependency inside: dist/volvaira-mcp.mjs (+ .sha256). It reads the public
// Volvaira API (VOLVAIRA_URL, default https://volvaira.xyz); no keys, nothing is signed.
//
//   { "mcpServers": { "volvaira": { "command": "node", "args": ["/path/to/volvaira-mcp.mjs"] } } }
//
// Logs go to stderr (stdout is the protocol).
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { createMcpServer, type McpSource } from '../src/mcp.ts'

const base = (process.env.VOLVAIRA_URL || 'https://volvaira.xyz').replace(/\/$/, '')
const call = async (path: string, init?: RequestInit) => {
  const r = await fetch(`${base}${path}`, { ...init, headers: { accept: 'application/json', 'content-type': 'application/json' }, signal: AbortSignal.timeout(30_000) })
  const j = await r.json().catch(() => null)
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status} ${j ? JSON.stringify(j) : ''}`)
  return j
}
const src: McpSource = {
  feeds: () => call('/api/feeds'),
  rimtest: (a) => call('/api/rimtest', { method: 'POST', body: JSON.stringify(a) }),
  spinners: () => call('/api/spinners'),
  spinlog: (id, limit) => call(`/api/spinlog?spinner=${encodeURIComponent(id)}&limit=${limit}`),
  stake: (a) => call(a ? `/api/stake/${encodeURIComponent(a)}` : '/api/stake'),
  compose: (text) => call('/api/compose', { method: 'POST', body: JSON.stringify({ text }) }),
}
await createMcpServer(src).connect(new StdioServerTransport())
console.error(`volvaira MCP (stdio, read-only) → ${base}`)
