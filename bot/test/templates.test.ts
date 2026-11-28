// §0: the word "bot" is never used in public text, except the handle @volvairabot. Every outgoing template is scanned.
// Also: no names borrowed from other projects in the command menu.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as commands from '../src/commands.js';
import * as community from '../src/community.js';
import { warning } from '../src/moderate.js';
import { welcomeHtml, promptHtml, HUMAN_BUTTON } from '../src/join.js';
import { spinningHtml, loadSpinning } from '../src/spinning.js';
import { buyMsg } from '../src/buys.js';
import { rulesText } from '../src/admin.js';
import { plain } from '../src/format.js';
import { PROFILE } from '../scripts/profile.js';

const BOT = /\bbot\b/i;
const scan = (label: string, s: string) => assert.ok(!BOT.test(s.replace(/@volvairabot\b/gi, '').replace(/t\.me\/volvairabot\b/gi, '')), `${label}: ${s}`);

test('no "bot" in any outgoing template (handle excepted)', async () => {
  const now = Date.now();
  const proof = { tickAt: new Date(now - 600_000).toISOString(), spinner: 'nvda-conservative', action: 'sell_put', roundId: '1' };
  const latest = loadSpinning()[0];
  const texts: [string, string][] = [
    ['help', commands.HELP], ['hazards', commands.HAZARDS], ['verify', commands.VERIFY], ['ca-pre', commands.caMsg('')], ['ca-live', commands.caMsg('0x' + '1'.repeat(40))],
    ['links', commands.linksMsg('')], ['links-live', commands.linksMsg('0x' + '1'.repeat(40))], ['down', commands.down('/hub', 'x')],
    ['rimtest-null', commands.rimtestHtml(null)],
    ['stake-closed', commands.stakeHtml({ deployed: false })],
    ['stake-open', commands.stakeHtml({ deployed: true, address: '0x' + '2'.repeat(40), totalStaked: '1', minTotalStake: '1000000', thresholdMet: false, totalFundedEth: '0', fundings: 0, totalPaidToStakersEth: '0' })],
    ['feeds', commands.feedsHtml([{ id: 'NVDA-247', symbol: 'NVDA', hours: '24/7', price: 148.7, roundId: '1', updatedAt: new Date().toISOString(), paused: false, feed: '0x' + '3'.repeat(40) }])],
    ['entry', commands.entryHtml({ seq: 1, spinner: 'nvda-conservative', symbol: 'NVDA-247', at: new Date().toISOString(), action: 'sell_put', feed: '0x' + '3'.repeat(40), roundId: '1', price: 1, reason: 'r' })],
    ['welcome', welcomeHtml(1, 'A', 5)], ['prompt', promptHtml(1, 'A', 300)], ['button', HUMAN_BUTTON], ['rules', rulesText()],
    ['greeting', readFileSync('greeting.txt', 'utf8')],
    ['spinning', spinningHtml(latest)],
    ['buy', buyMsg({ id: '1', side: 'buy', trader: '0x' + '4'.repeat(40), quoteAmount: 0.02, tokenAmount: 1e6, price: 0, timestamp: 0, txHash: '0x' + '5'.repeat(64), venue: 'curve' },
      { address: '0x' + '1'.repeat(40), symbol: 'VAIRA', stage: 'curve', priceQuote: 1e-9, priceUsd: 3e-6, marketCapUsd: 3000 }, true).html],
    ...(['scam', 'impersonation', 'forward', 'link', 'promo'] as const).map((v) => [`warn-${v}`, warning(v, '@x')] as [string, string]),
    ...(['en', 'id'] as const).flatMap((l) => [
      [`dev-${l}`, community.devAnswerHtml(l, proof, latest, now)], [`dev-down-${l}`, community.devAnswerHtml(l, null, latest, now)],
      [`agent-${l}`, community.agentAnswerHtml(l, proof, latest, now)], [`fb-${l}`, community.FEEDBACK_ANSWER[l]], [`safe-${l}`, community.SAFE_FALLBACK[l]],
      [`price-${l}`, community.PRICE_FALLBACK[l]], [`chat-${l}`, community.CHAT_FALLBACK[l]]] as [string, string][]),
    ...['x', 'ca', 'web', 'chart', 'links', 'tg'].map((k) => [`quick-${k}`, community.quickReply(k, '') ?? ''] as [string, string]),
    ...commands.MENU.map((c) => [`menu-${c.command}`, c.description] as [string, string]),
    ['profile-short', PROFILE.short], ['profile-long', PROFILE.long],
  ];
  for (const [label, s] of texts) { assert.ok(s.length > 0, label); scan(label, plain(s)); }
});

test('command menu uses Volvaira names, not defaults or other projects\' labels', () => {
  const names = commands.MENU.map((c) => c.command);
  for (const banned of ['idea', 'report', 'shipped', 'radar', 'receipt', 'raid', 'signal', 'mayday', 'telemetry']) assert.ok(!names.includes(banned), banned);
  for (const want of ['spin', 'rimtest', 'feeds', 'stake', 'verify', 'nudge', 'hazards', 'ca', 'links', 'rules', 'help']) assert.ok(names.includes(want), want);
});
