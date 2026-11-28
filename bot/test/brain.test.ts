import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chatWithTools, factSheet, guard, hideTeam, noBotWord, type Completion } from '../src/llm.js';
import { activeAgenda, agendaText } from '../src/agenda.js';
import { cfg } from '../src/config.js';

const FEED = '0x321A36e441DfBadA01Aa6f9884F14a344E133D1F';

test('guard: no price, return or staking promises', () => {
  for (const a of ['Price will reach $1 soon.', 'Stakers get 40% APY.', 'You will earn 0.5 ETH a week by staking.', 'Expect 2% a day from staking.',
    'This is guaranteed to pump.', "It's passive income for holders.", 'VAIRA will go up after launch.', 'Next 100x for sure.']) assert.equal(guard(a), null, a);
  assert.ok(guard('Stakers are paid in ETH that the team sends by hand from creator fees, target 10%; it can be zero.'));
});
test('guard: no dates for launch or listings; UTC numbers from the Spin log are fine', () => {
  for (const a of ['Launch is tomorrow.', 'We launch next week.', 'The token launches on Dec 5.', 'Listing on CoinGecko in 3 days.', 'Dex Paid is coming.']) assert.equal(guard(a), null, a);
  assert.ok(guard('The NVDA spinner sold a put at 06:32 UTC, Chainlink round 18446744073709552737.'));
});
test('guard: no "DM me", no tax talk, no outside links, no airdrop/claim unless on the agenda or denied', () => {
  for (const a of ['DM me and I will help.', 'Message us for support.', 'There is a 5% tax on buys.', 'Check volvaira-claim.com for rewards.', 'Yes, there is an airdrop, register your wallet.']) assert.equal(guard(a), null, a);
  assert.ok(guard('There is no airdrop, and we never ask you to connect your wallet anywhere.'));
  assert.ok(guard('Everything is on volvaira.xyz/desk.'));
});
test('guard: no team wallets; only the CA and addresses from facts/tools', () => {
  cfg.hideWallets.add('0x' + 'a'.repeat(40));
  assert.equal(guard(`The team wallet is 0x${'a'.repeat(40)}.`, { seen: '0x' + 'a'.repeat(40) }), null);
  assert.equal(guard(`Send to 0x${'b'.repeat(40)}.`), null);
  assert.ok(guard(`The NVDA feed is ${FEED}.`, { seen: `feed ${FEED.toLowerCase()}` }));
  assert.ok(guard(`CA is 0x${'c'.repeat(40)}.`, { ca: '0x' + 'c'.repeat(40) }));
  assert.equal((hideTeam({ w: '0x' + 'a'.repeat(40) }) as { w: string }).w, '(team wallet, not shown)');
  cfg.hideWallets.delete('0x' + 'a'.repeat(40));
});
test('guard: never claims to be human; "bot" becomes "agent" (handle kept)', () => {
  assert.equal(guard("I'm a real person on the team."), null);
  assert.equal(guard("I'm a bot that answers here."), "I'm an agent that answers here.");
  assert.equal(noBotWord('Ask @volvairabot, the bot. Spam bots get removed.'), 'Ask @volvairabot, the agent. Spam agents get removed.');
});
test('guard: markdown stripped, at most 3 sentences', () => {
  assert.equal(guard('**Yes.** One. Two. Three. Four.'), 'Yes. One. Two.');
});

test('agenda: only active items, newest first', () => {
  const now = Date.parse('2026-11-30T12:00Z');
  const a = activeAgenda([{ from: '2026-11-20T00:00Z', until: '2026-11-22T00:00Z', text: 'old' }, { from: '2026-11-28T00:00Z', text: 'CA at launch' }, { text: 'open' }, { from: '2026-12-24T00:00Z', text: 'future' }, null, 5], now);
  assert.deepEqual(a.map((i) => i.text), ['CA at launch', 'open']);
  assert.equal(agendaText(a), '- CA at launch\n- open');
});
test('facts: agenda first, Now spinning, CA status, own posts, UTC time', () => {
  const f = factSheet({ agenda: '- CA at launch', spinning: '- Rim test', ca: '', stake: { deployed: false }, now: new Date('2026-11-28T12:00Z') });
  assert.ok(f.indexOf('AGENDA') < f.indexOf('NOW SPINNING'));
  assert.match(f, /not launched yet/); assert.match(f, /OUR OWN AUTOMATED POSTS/); assert.match(f, /12:00 UTC/);
  assert.match(f, /VAIRASTAKE: not deployed yet/);
});

test('tool loop: runs the tool, feeds the result back, collects what it saw', async () => {
  const complete: Completion = async (body) => {
    const msgs = body.messages as any[];
    if (!msgs.some((m) => m.role === 'tool')) return { message: { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'get_stake', arguments: '{}' } }] } };
    const out = JSON.parse(msgs.find((m) => m.role === 'tool').content);
    return { message: { role: 'assistant', content: `Deployed: ${out.deployed}.` } };
  };
  const r = await chatWithTools('sys', 'stake?', [{ name: 'get_stake', description: 's', parameters: { type: 'object', properties: {} }, run: async () => ({ deployed: false }) }], { complete });
  assert.equal(r.text, 'Deployed: false.'); assert.deepEqual(r.used, ['get_stake']); assert.match(r.seen, /deployed/);
});

test('guard: made-up site paths become the site root; real pages stay', () => {
  assert.equal(guard('See volvaira.xyz/hazards for the scams.'), 'See volvaira.xyz for the scams.');
  assert.equal(guard('Run it on https://volvaira.xyz/desk and check volvaira.xyz/verify.'), 'Run it on https://volvaira.xyz/desk and check volvaira.xyz/verify.');
});
