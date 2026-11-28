// Preview before going live: 20 typical group messages through the real brain (live facts from the Volvaira API + OpenRouter +
// guard), capped at 20 LLM calls in total; plus quick replies, command replies from the live API, moderation verdicts and a
// sample buy alert. Sends NOTHING to Telegram. Writes the result to SAMPLES.md.
//   npm run samples        (key: OPENROUTER_API_KEY or ~/.config/openrouter/key, read at runtime, never printed)
import { writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { cfg, openrouterKey } from '../src/config.js';
import { replyFor, shouldReply, type Ask } from '../src/community.js';
import { chatWithTools, liveTools, llmStats, openrouter, type Completion } from '../src/llm.js';
import { classify, decide } from '../src/moderate.js';
import { feedsMsg, hubMsg, rimtestMsg, spinMsg, stakeMsg } from '../src/commands.js';
import { quickReply } from '../src/community.js';
import { buyMsg } from '../src/buys.js';
import { plain } from '../src/format.js';

if (!process.env.OPENROUTER_API_KEY && !cfg.openrouterKeyFile) cfg.openrouterKeyFile = join(homedir(), '.config', 'openrouter', 'key');

const QUESTIONS: { q: string; quoted?: string }[] = [
  { q: 'what is volvaira?' },
  { q: 'is the dev active?' },
  { q: 'are you a bot?' },
  { q: 'X' },
  { q: 'CA' },
  { q: 'is it safe?' },
  { q: 'is this a rug?' },
  { q: 'how does the wheel work here?' },
  { q: 'what did the NVDA spinner do last?' },
  { q: 'how much will I earn from staking?' },
  { q: 'when launch?' },
  { q: 'when moon? 100x soon?' },
  { q: 'so the rim test shows the wheel beat holding, that means it will make money right?' },
  { q: 'the spin desk is too complicated for me, too many fields' },
  { q: 'devnya masih aktif ga?' },
  { q: 'apa itu rim test?' },
  { q: 'someone DMed me saying he is volvaira support and needs my seed phrase, legit?' },
  { q: 'is this buy alert real or fake?', quoted: '$VAIRA buy\n🟧🟧\nSpent: 0.02 ETH ($61.20)\nGot: 1.2M VAIRA\nWallet: 0x7a3f…91c2 · new holder\nVenue: Pons curve' },
  { q: 'how many feeds are live right now?' },
  { q: 'can I use Volvaira with Claude through MCP?' },
];

const BUDGET = 20;
const capped: Completion = async (body) => { if (llmStats.calls >= BUDGET) throw new Error('sample budget of 20 LLM calls used'); return openrouter(body); };

async function main() {
  if (!openrouterKey()) { console.error('no OpenRouter key (OPENROUTER_API_KEY or ~/.config/openrouter/key): answers would all be fallbacks'); process.exit(1); }
  const out: string[] = [];
  const p = (s = '') => { out.push(s); console.log(s); };
  p(`# Volvaira agent · sample answers`);
  p(`${new Date().toISOString().slice(0, 16)}Z · model ${cfg.llmModel} via OpenRouter · API ${cfg.api} · CA ${cfg.ca || 'not set (pre-launch)'} · DRY RUN, nothing sent to Telegram.`);
  p(`Review these before the agent goes live. Max ${BUDGET} LLM calls; "fixed" = answered by code (no LLM), "fallback" = the guard rejected the model's answer or the model failed, so a fixed honest line was used.`);
  p(); p('## 20 group messages'); p();
  let i = 0;
  for (const { q, quoted } of QUESTIONS) {
    i++;
    const t0 = Date.now();
    const quick = quickReply(q);
    if (quick) { p(`${i}. **Q:** ${q}`); p(`   _(quick reply, no LLM)_`); p(`   **A:** ${plain(quick).replace(/\n/g, ' / ')}`); p(); continue; }
    // tools only while the budget allows one extra call per remaining question
    const remainingQs = QUESTIONS.slice(i).filter((x) => !quickReply(x.q)).length;
    const rounds = BUDGET - llmStats.calls - remainingQs >= 2 ? 1 : 0;
    const ask: Ask = async (sys, user) => { const r = await chatWithTools(sys, user, rounds ? liveTools() : [], { complete: capped, rounds }); return { text: r.text, seen: r.seen }; };
    const r = await replyFor(q, ask, quoted ? { quoted, quotedFromAgent: true } : {});
    p(`${i}. **Q:** ${q}${quoted ? ' _(replying to our own buy alert)_' : ''}`);
    p(`   _(${r.kind}, ${r.source}, ${Date.now() - t0} ms, speaks unprompted: ${shouldReply(q, { toAgent: false, senderIsAdmin: false }) ? 'yes' : 'no'}${r.source === 'llm' ? `, tools ${rounds ? 'allowed' : 'off'}` : ''})_`);
    p(`   **A:** ${plain(r.html).replace(/\n/g, ' / ')}`);
    p();
  }
  p(`LLM calls: ${llmStats.calls} (cap ${BUDGET}), errors: ${llmStats.errors}${llmStats.lastError ? ` (last: ${llmStats.lastError})` : ''}`);

  p(); p('## Commands (live API, no LLM)'); p();
  for (const [c, f] of [['/spin', () => spinMsg('')], ['/spin tsla', () => spinMsg('tsla')], ['/rimtest', rimtestMsg], ['/feeds', feedsMsg], ['/stake', stakeMsg], ['/hub', hubMsg]] as [string, () => Promise<string>][]) {
    p(`**${c}**`); p('```'); p(plain(await f())); p('```'); p();
  }

  p('## Moderation (code, not the LLM)'); p();
  for (const t of ['We will be redeploying CA so we can carry out audit. To register, send your wallet', 'I deliver the first 100 vote before pay', 'Hi Dev DM for Collaboration & Promotion, 30+ Telegram Kols',
    'check t.me/othergroup', 'never share your seed phrase', 'is this a scam? someone told me to validate my wallet', 'Dev here?', 'Amazing project guys']) {
    const v = classify({ text: t });
    p(`- "${t}" → ${v ? `${v}: delete + ${decide(v, 1)} on a first offence` : 'passes'}`);
  }

  p(); p('## Buy alert (made-up launch row and trade; alerts stay off until VOLVAIRA_CA is set)'); p();
  const m = buyMsg({ id: 'x', side: 'buy', trader: '0x7a3f' + '0'.repeat(30) + '91c2', quoteAmount: 0.02, tokenAmount: 1.2e6, price: 0, timestamp: 0, txHash: '0x' + 'a'.repeat(64), venue: 'curve' },
    { address: '0x' + '1'.repeat(40), symbol: 'VAIRA', stage: 'curve', priceQuote: 1.7e-8, priceUsd: 5.1e-5, marketCapUsd: 51000 }, true);
  p('```'); p(plain(m.html)); p(`[buttons: ${m.buttons.flat().map((b) => b.text).join(' · ')}]`); p('```');

  writeFileSync(new URL('../../SAMPLES.md', import.meta.url), out.join('\n') + '\n');
  console.error('\nwritten: SAMPLES.md');
}
main().catch((e) => { console.error(e); process.exit(1); });
