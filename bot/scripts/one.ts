// Debug helper: one message through the live brain (1-2 LLM calls). node dist/scripts/one.js "text" [quoted-agent-post]
import { homedir } from 'node:os';
import { join } from 'node:path';
import { cfg } from '../src/config.js';
import { replyFor, liveAsk } from '../src/community.js';
import { plain } from '../src/format.js';
if (!process.env.OPENROUTER_API_KEY && !cfg.openrouterKeyFile) cfg.openrouterKeyFile = join(homedir(), '.config', 'openrouter', 'key');
const [q, quoted] = process.argv.slice(2);
const r = await replyFor(q || 'what is volvaira?', liveAsk, quoted ? { quoted, quotedFromAgent: true } : {});
console.log(`(${r.kind}, ${r.source})\n${plain(r.html)}`);
