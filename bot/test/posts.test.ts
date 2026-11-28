import { test } from 'node:test';
import assert from 'node:assert/strict';
import { due } from '../src/tgposts.js';
import { spinningPass, liveSpinning, loadSpinning, latestLive } from '../src/spinning.js';
import { buyPass, buyMsg, type PonsLaunch, type PonsTrade } from '../src/buys.js';
import { fakeResult, isWrite } from '../src/chatlog.js';
import { cfg, topic, topicFrom } from '../src/config.js';
import { resolveSpinner, rimtestHtml, stakeHtml } from '../src/commands.js';

test('X → TG queue: due now posts, >30 min late skips, future waits, done never repeats', () => {
  const now = 1_800_000_000;
  const items = [{ id: 'a', at: now - 60, text: 'a' }, { id: 'b', at: now - 31 * 60, text: 'b' }, { id: 'c', at: now + 60, text: 'c' }, { id: 'd', at: '2027-06-01T00:00:00Z', text: 'd' }, { id: 'e', at: now - 10, text: 'e' }];
  const r = due(items, new Set(['e']), now);
  assert.deepEqual(r.post.map((i) => i.id), ['a']); assert.deepEqual(r.skip.map((i) => i.id), ['b']);
});

test('Now spinning: first run seeds silently; only new LIVE items are announced; pending never', () => {
  const st = { seeded: false, seen: [] as string[] };
  const items = [{ id: 'a', title: 'A', status: 'live' as const }, { id: 'p', title: 'P', status: 'pending' as const }];
  assert.deepEqual(spinningPass(items, st), []); assert.deepEqual(st.seen, ['a']);
  const more = [...items, { id: 'b', title: 'B', status: 'live' as const }, { id: 'p2', title: 'P2', status: 'pending' as const }];
  assert.deepEqual(spinningPass(more, st).map((i) => i.id), ['b']);
  assert.deepEqual(spinningPass(more, st), []);
});

test('config/spinning.json: every item has id/title/status/check; staking and AI reasons stay pending until confirmed', () => {
  const items = loadSpinning();
  assert.ok(items.length >= 8);
  for (const i of items) { assert.ok(i.id && i.title && i.check, i.id); assert.ok(['live', 'pending'].includes(i.status!), i.id); assert.match(i.check!, /^https:\/\/volvaira\.xyz\//); }
  assert.equal(items.find((i) => i.id === 'vairastake')?.status, 'pending');
  assert.ok(!liveSpinning(items).some((i) => i.id === 'vairastake'));
  assert.ok(latestLive(items));
});

const L: PonsLaunch = { address: '0x' + '1'.repeat(40), symbol: 'VAIRA', stage: 'curve', deployer: '0x' + 'd'.repeat(40), priceQuote: 1e-9, priceUsd: 3e-6, marketCapUsd: 3000, fees: { creatorRecipient: '0x' + 'f'.repeat(40) } };
const tr = (id: string, trader: string, eth: number, ts = 1): PonsTrade => ({ id, side: 'buy', trader, quoteAmount: eth, tokenAmount: 1e6, price: 0, timestamp: ts, txHash: '0x' + id.repeat(64).slice(0, 64), venue: 'curve' });

test('buy alerts: seed silently, then alert; team wallets (hide list, deployer, fee recipient) never appear', async () => {
  cfg.hideWallets.add('0x' + 'e'.repeat(40));
  const st = { seeded: false, seen: [] as string[], holders: [] as string[] };
  const sent: string[] = [];
  const send = async (h: string) => { sent.push(h); };
  assert.equal(await buyPass([tr('1', '0x' + '9'.repeat(40), 0.02)], L, st, send, () => {}, 25), 0);
  const n = await buyPass([tr('2', '0x' + 'e'.repeat(40), 1, 2), tr('3', '0x' + 'd'.repeat(40), 1, 3), tr('4', '0x' + 'f'.repeat(40), 1, 4), tr('5', '0x' + '7'.repeat(40), 0.02, 5), tr('6', '0x' + '8'.repeat(40), 0.001, 6)], L, st, send, () => {}, 25);
  assert.equal(n, 1);
  assert.match(sent[0], /0x7777…7777/); assert.match(sent[0], /new holder/);
  for (const w of ['e', 'd', 'f']) assert.ok(!sent.join('\n').includes(w.repeat(4)), w);
  cfg.hideWallets.delete('0x' + 'e'.repeat(40));
});
test('buy alert message: spent in ETH and USD, heavy buy at 10× minimum', () => {
  const m = buyMsg(tr('9', '0x' + '7'.repeat(40), 0.3), L, false, 25);
  assert.match(m.html, /heavy buy/); assert.match(m.html, /Spent: <b>0\.3 ETH<\/b> \(\$900\.00\)/);
  assert.equal(m.buttons.flat().length, 4);
});
test('buy alerts are off without VOLVAIRA_CA', () => { assert.equal(cfg.ca, ''); });

test('dry run: every non-read method is a write and gets a fake result', () => {
  for (const m of ['sendMessage', 'deleteMessage', 'banChatMember', 'restrictChatMember', 'pinChatMessage', 'setMyCommands', 'setMyProfilePhoto', 'banChatSenderChat']) assert.ok(isWrite(m), m);
  for (const m of ['getMe', 'getChatMember', 'getChat']) assert.ok(!isWrite(m), m);
  const r = fakeResult('sendMessage', { chat_id: -100, text: 'hi' }) as any;
  assert.ok(r.message_id < 0); assert.equal(r.text, 'hi'); assert.equal(fakeResult('banChatMember', {}), true);
  assert.equal(cfg.dryRun, true); // default
});

test('commands: spinner names resolve; Rim test and stake replies stay honest', () => {
  const house = [{ id: 'nvda-conservative', symbol: 'NVDA-247' }, { id: 'tsla-aggressive', symbol: 'TSLA-247' }, { id: 'spy-steady', symbol: 'SPY' }];
  assert.equal(resolveSpinner('nvda', house), 'nvda-conservative'); assert.equal(resolveSpinner('SPY', house), 'spy-steady');
  assert.equal(resolveSpinner('p-abc123', house), 'p-abc123'); assert.equal(resolveSpinner('<script>', house), null);
  const r = rimtestHtml({ request: { symbol: 'NVDA', days: 30, rules: { putOtmPct: 5, callOtmPct: 5, tenorDays: 7 }, end: '' }, summary: { wheel: { returnPct: -26.29, maxDrawdownPct: 37.89 }, hold: { returnPct: -31.48, maxDrawdownPct: 42.43 }, premiumsCollected: 158.78, assignments: 1, calledAway: 0, breakerHit: true } });
  assert.match(r, /Wheel -26\.29%/); assert.match(r, /not a forecast/); assert.match(r, /volvaira\.xyz\/desk/);
  assert.match(stakeHtml({ deployed: false }), /about one hour after launch/);
});

test('forum topics: ids from topics.json, anything missing or bad falls back to General', () => {
  assert.deepEqual(topicFrom({ announce: 12, alerts: 13 }, 'announce'), { message_thread_id: 12 });
  assert.deepEqual(topicFrom({ announce: 12, alerts: '13' }, 'alerts'), { message_thread_id: 13 });
  assert.deepEqual(topicFrom({ announce: 1 }, 'announce'), {});
  assert.deepEqual(topicFrom({ announce: 'x' }, 'announce'), {});
  assert.deepEqual(topicFrom({}, 'alerts'), {});
  assert.deepEqual(topic('alerts'), {}); // no data-test/topics.json → General
});
