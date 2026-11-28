import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BOT_Q, DEV_ACTIVE, FEEDBACK, isDirectQuestion, isIndonesian, quickReply, replyFor, shouldReply, Throttle, type Proof } from '../src/community.js';
import { plain } from '../src/format.js';

const proof = async (): Promise<Proof> => ({ tickAt: new Date(Date.now() - 12 * 60_000).toISOString(), spinner: 'nvda-conservative', action: 'sell_put', roundId: '18446744073709552737' });
const noProof = async () => { throw new Error('API down'); };
const BOTWORD = (s: string) => /\bbot\b/i.test(s.replace(/@volvairabot/gi, ''));

test('"is the dev active?" → fixed answer with live proof (tick time, roundId, latest live item), no LLM', async () => {
  let called = false;
  const r = await replyFor('is the dev active?', async () => { called = true; return 'x'; }, {}, proof);
  const t = plain(r.html);
  assert.equal(r.kind, 'dev'); assert.equal(r.source, 'fixed'); assert.equal(called, false); assert.equal(r.proofOk, true);
  assert.match(t, /dev is active/); assert.match(t, /12 min ago/); assert.match(t, /18446744073709552737/);
  assert.match(t, /Latest on the Wheel: /); assert.match(t, /volvaira\.xyz\/verify/);
  assert.ok(!BOTWORD(t));
  const id = await replyFor('dev masih aktif ga?', async () => 'x', {}, proof);
  assert.match(plain(id.html), /dev aktif/);
});

test('"dev active?" with the API down still says the dev is active, links the Hub, flags it for the owner', async () => {
  const r = await replyFor('project dead? any dev?', async () => 'x', {}, noProof);
  assert.equal(r.kind, 'dev'); assert.equal(r.proofOk, false);
  assert.match(plain(r.html), /dev is active/); assert.match(plain(r.html), /volvaira\.xyz\/hub/);
});

test('"are you a bot?" → "I\'m the Volvaira agent, an AI agent run by the team" + proof, never the word bot', async () => {
  for (const q of ['are you a bot?', 'r u a bot', 'are you human?', 'Lol u a bot', 'kamu bot ya?']) {
    const r = await replyFor(q, async () => 'x', {}, proof);
    const t = plain(r.html);
    assert.equal(r.kind, 'agent', q);
    assert.match(t, /Volvaira agent|agent Volvaira/, q); assert.match(t, /AI agent/, q);
    assert.ok(!BOTWORD(t), `${q} → ${t}`);
  }
});

test('a complaint is logged for the dev even if the model forgets to say so', async () => {
  const r = await replyFor('the Rim test is broken on mobile, it keeps failing', async () => 'Sorry about that, thanks for flagging it.', {}, proof);
  assert.equal(r.kind, 'feedback'); assert.match(r.html, /Logged for the dev/);
  const f = await replyFor('the spin desk is too complicated', async () => { throw new Error('down'); }, {}, proof);
  assert.equal(f.source, 'fallback'); assert.match(f.html, /logged for the dev/);
});

test('"X" and "CA" get the official link at once (no LLM); CA before launch says it posts at launch', () => {
  assert.match(quickReply('X')!, /x\.com\/volvaira/);
  assert.match(quickReply('twitter?')!, /x\.com\/volvaira/);
  const ca = plain(quickReply('CA', '')!);
  assert.match(ca, /CA posts at launch, only from the pinned post and volvaira\.xyz/);
  const live = plain(quickReply('ca', '0x6b99a880f35e93a6cb849fccc436b8c69d668816')!);
  assert.match(live, /0x6b99a880f35e93a6cb849fccc436b8c69d668816/);
  assert.match(quickReply('web')!, /volvaira\.xyz/);
  assert.match(plain(quickReply('chart', '')!), /at launch/);
  assert.match(quickReply('tg')!, /t\.me\/volvaira/);
  assert.match(quickReply('links')!, /x\.com\/volvaira/);
  assert.equal(quickReply('gm'), null); assert.equal(quickReply('what is x?'), null);
});

test('"is it safe?" → guarded LLM answer; an unsafe answer falls back to the fixed facts', async () => {
  const ok = await replyFor('is it safe?', async () => "It's paper only, so no real orders, and the contracts aren't audited. The CA only comes from the pinned post and volvaira.xyz.", {}, proof);
  assert.equal(ok.source, 'llm'); assert.match(ok.html, /paper only/);
  const bad = await replyFor('is it safe?', async () => 'Totally safe, DM me and I will help you stake for 40% APY.', {}, proof);
  assert.equal(bad.source, 'fallback'); assert.match(plain(bad.html), /paper/); assert.match(bad.html, /\/hazards/);
  const price = await replyFor('when moon? 100x soon?', async () => 'Price will reach $1 soon.', {}, proof);
  assert.equal(price.source, 'fallback'); assert.match(price.html, /won't guess/);
});

test('quoted agent post is passed to the model as our own', async () => {
  let prompt = '';
  await replyFor('is this real?', async (_s, u) => { prompt = u; return 'Yes, that alert is ours.'; }, { quoted: '$VAIRA buy\nSpent: 0.01 ETH', quotedFromAgent: true }, proof);
  assert.match(prompt, /OUR OWN AGENT @volvairabot/);
});

test('when to speak: mentioned, replied, project questions, dev-active, feedback; quiet on small talk', () => {
  for (const t of ['what is volvaira?', 'is it safe?', 'how does the rim test work?', 'when staking?', 'berapa spinner yang jalan?', 'any dev?']) assert.ok(shouldReply(t, { toAgent: false, senderIsAdmin: false }), t);
  for (const t of ['gm', 'lol', 'nice weather today?', 'I just woke up']) assert.ok(!shouldReply(t, { toAgent: false, senderIsAdmin: false }), t);
  assert.ok(shouldReply('gm', { toAgent: true, senderIsAdmin: false }));
  assert.ok(!shouldReply('what is volvaira?', { toAgent: false, senderIsAdmin: true }));
  assert.ok(shouldReply('the spin desk is broken', { toAgent: false, senderIsAdmin: false }));
  assert.ok(isDirectQuestion('how do spinners pick a strike?')); assert.ok(!isDirectQuestion('gm'));
});

test('detectors: dev-active, feedback, are-you-a-bot, language', () => {
  for (const t of ['is the dev active?', 'are devs still here', 'dev masih aktif?', 'any dev?', 'team gone?', 'is this project dead']) assert.ok(DEV_ACTIVE.test(t), t);
  for (const t of ['gm', 'what does the breaker do?']) assert.ok(!DEV_ACTIVE.test(t), t);
  for (const t of ['the rim test is broken', 'you should add a monthly tenor', 'webnya ribet, aku bingung', 'too technical for me']) assert.ok(FEEDBACK.test(t), t);
  for (const t of ['gm', 'nice project', 'how much is staked?']) assert.ok(!FEEDBACK.test(t), t);
  assert.ok(BOT_Q.test('are you a bot?')); assert.ok(!BOT_Q.test('the agent is great'));
  assert.ok(isIndonesian('dev masih aktif?')); assert.ok(!isIndonesian('is the dev active?'));
});

test('throttle: 1 per member per 20 s, 40 per hour', () => {
  const t = new Throttle(20_000, 40);
  assert.ok(t.allow(1, 0)); assert.ok(!t.allow(1, 19_999)); assert.ok(t.allow(1, 20_000));
  const h = new Throttle(20_000, 40);
  for (let i = 0; i < 40; i++) assert.ok(h.allow(100 + i, 1000 + i));
  assert.ok(!h.allow(999, 2000)); assert.ok(h.allow(999, 1000 + 3600_000));
});
