import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeFunctionData } from 'viem';
import {
  createVolvairaModule,
  createVolvairaTools,
  prepareStake,
  prepareWithdraw,
  prepareClaim,
  prepareExit,
  runVolvairaTool,
  vairaStakeAbi,
  erc20Abi,
  VAIRA_STAKE,
  VAIRA_TOKEN,
  CHAIN_ID,
} from '../dist/index.js';

const ONE = 10n ** 18n;
const USER = '0x00000000000000000000000000000000000000aa';
const USER_CS = '0x00000000000000000000000000000000000000AA';

/** fetch mock: records calls, answers from a route table. */
function mockFetch(routes) {
  const calls = [];
  const fn = async (url, init = {}) => {
    calls.push({ url, method: init.method ?? 'GET', body: init.body ? JSON.parse(init.body) : undefined });
    const path = url.replace('https://volvaira.xyz', '');
    const hit = Object.entries(routes).find(([k]) => path === k || path.startsWith(k + '?'));
    if (!hit) return new Response(JSON.stringify({ error: 'not_found' }), { status: 404 });
    const v = typeof hit[1] === 'function' ? hit[1](path, init) : hit[1];
    return new Response(JSON.stringify(v), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  fn.calls = calls;
  return fn;
}

test('module exposes 11 tools with unique names and JSON schemas', () => {
  const mod = createVolvairaModule();
  assert.equal(mod.name, 'volvaira');
  const names = mod.tools.map((t) => t.name);
  assert.deepEqual(names, [
    'volvaira_spinners', 'volvaira_spinlog', 'volvaira_feeds', 'volvaira_rimtest', 'volvaira_stake_stats', 'volvaira_staker', 'volvaira_fees',
    'volvaira_stake', 'volvaira_withdraw', 'volvaira_claim', 'volvaira_exit',
  ]);
  for (const t of mod.tools) {
    assert.equal(t.inputSchema.type, 'object');
    assert.equal(typeof t.description, 'string');
    assert.equal(typeof t.execute, 'function');
  }
  assert.equal(mod.tools.filter((t) => t.readOnly).length, 7);
});

test('read tools hit the right endpoints (mocked fetch)', async () => {
  const http = mockFetch({
    '/api/spinners': { paper: true, house: [] },
    '/api/spinlog': { spinner: 'nvda-conservative', entries: [] },
    '/api/feeds': { chainId: 4663, feeds: [] },
    '/api/rimtest': (_p, init) => ({ kind: 'rimtest', echo: JSON.parse(init.body) }),
    '/api/stake': { deployed: true },
    [`/api/stake/${USER_CS}`]: { user: USER_CS, stakedRaw: '0' },
    '/api/fees': { split: { stakePct: 10 } },
  });
  const opts = { http };
  const s = await runVolvairaTool('volvaira_spinners', {}, opts);
  assert.match(s.notice, /Paper only/);
  assert.equal(s.data.paper, true);
  await runVolvairaTool('volvaira_spinlog', { spinner: 'nvda-conservative', limit: 5 }, opts);
  assert.equal(http.calls.at(-1).url, 'https://volvaira.xyz/api/spinlog?spinner=nvda-conservative&limit=5');
  assert.equal((await runVolvairaTool('volvaira_feeds', {}, opts)).chainId, 4663);
  const rim = await runVolvairaTool('volvaira_rimtest', { symbol: 'TSLA', days: 30, rules: { putOtmPct: 10, tenorDays: 7 } }, opts);
  assert.deepEqual(rim.data.echo, { symbol: 'TSLA', days: 30, rules: { putOtmPct: 10, tenorDays: 7 } });
  assert.equal(http.calls.at(-1).method, 'POST');
  assert.equal((await runVolvairaTool('volvaira_stake_stats', {}, opts)).deployed, true);
  assert.equal((await runVolvairaTool('volvaira_staker', { address: USER }, opts)).user, USER_CS);
  assert.equal((await runVolvairaTool('volvaira_fees', {}, opts)).split.stakePct, 10);
});

test('read tools reject bad arguments before any request', async () => {
  const http = mockFetch({});
  await assert.rejects(runVolvairaTool('volvaira_rimtest', { symbol: 'TSLA', rules: { putOtmPct: 99 } }, { http }), /putOtmPct/);
  await assert.rejects(runVolvairaTool('volvaira_rimtest', { symbol: 'TSLA', rules: { leverage: 5 } }, { http }), /Unknown rule/);
  await assert.rejects(runVolvairaTool('volvaira_spinlog', { limit: 0 }, { http }), /limit/);
  await assert.rejects(runVolvairaTool('volvaira_staker', { address: '0x123' }, { http }), /address/);
  assert.equal(http.calls.length, 0);
});

test('API errors surface as plain errors', async () => {
  const http = mockFetch({});
  await assert.rejects(runVolvairaTool('volvaira_spinlog', { spinner: 'nope' }, { http }), /not_found/);
});

test('prepareStake: exact approve then stake, both to the right contracts', () => {
  const p = prepareStake('2500000000000000000');
  assert.equal(p.kind, 'prepared');
  assert.equal(p.signed, false);
  assert.equal(p.approvalRequired, true);
  assert.equal(p.transactions.length, 2);
  const [approve, stake] = p.transactions;
  assert.equal(approve.to, VAIRA_TOKEN);
  assert.equal(approve.data.slice(0, 10), '0x095ea7b3');
  const a = decodeFunctionData({ abi: erc20Abi, data: approve.data });
  assert.deepEqual(a.args, [VAIRA_STAKE, 2500000000000000000n]);
  assert.equal(stake.to, VAIRA_STAKE);
  assert.equal(stake.data.slice(0, 10), '0xa694fc3a');
  assert.deepEqual(decodeFunctionData({ abi: vairaStakeAbi, data: stake.data }).args, [2500000000000000000n]);
  for (const t of p.transactions) {
    assert.equal(t.value, '0');
    assert.equal(t.chainId, CHAIN_ID);
  }
  assert.match(p.summary, /2\.5 VAIRA/);
  assert.match(p.notice, /nothing was signed or sent/);
});

test('prepareStake skips approve when allowance already covers the amount', () => {
  const p = prepareStake(ONE, { currentAllowance: ONE });
  assert.equal(p.transactions.length, 1);
  assert.equal(p.approvalRequired, false);
  assert.equal(prepareStake(ONE, { currentAllowance: ONE - 1n }).transactions.length, 2);
});

test('prepareWithdraw / prepareClaim / prepareExit calldata', () => {
  const w = prepareWithdraw('1000');
  assert.equal(w.transactions[0].data, '0x2e1a7d4d' + (1000).toString(16).padStart(64, '0'));
  assert.equal(prepareClaim().transactions[0].data, '0x4e71d92d');
  assert.equal(prepareExit().transactions[0].data, '0xe9fad8ee');
  for (const p of [w, prepareClaim(), prepareExit()]) {
    assert.equal(p.transactions[0].to, VAIRA_STAKE);
    assert.equal(p.approvalRequired, false);
  }
});

test('amounts must be positive decimal base-unit strings', () => {
  assert.throws(() => prepareStake('1.5'), /base-unit/);
  assert.throws(() => prepareStake('0'), /greater than zero/);
  assert.throws(() => prepareStake(1), /base-unit/);
  assert.throws(() => prepareWithdraw('-1'), /base-unit/);
  assert.throws(() => prepareStake((2n ** 256n).toString()), /uint256/);
});

test('volvaira_stake tool reads allowance + balance for the wallet (mocked)', async () => {
  const http = mockFetch({ [`/api/stake/${USER_CS}`]: { allowanceRaw: (5n * ONE).toString(), walletBalanceRaw: ONE.toString(), stakedRaw: '0', earnedRaw: '0' } });
  const tools = createVolvairaTools({ http });
  const stake = tools.find((t) => t.name === 'volvaira_stake');
  const p = await stake.execute({ amount: (2n * ONE).toString() }, USER);
  assert.equal(p.transactions.length, 1, 'allowance covers it');
  assert.ok(p.warnings.some((w) => /would revert/.test(w)), 'balance too low is flagged');
  const noWallet = await stake.execute({ amount: ONE.toString() });
  assert.equal(noWallet.transactions.length, 2);
  assert.ok(noWallet.warnings.some((w) => /not checked/.test(w)));
});

test('volvaira_withdraw refuses more than staked; claim/exit add live numbers', async () => {
  const http = mockFetch({ [`/api/stake/${USER_CS}`]: { stakedRaw: ONE.toString(), earnedRaw: '1000000000000000', walletBalanceRaw: '0', allowanceRaw: '0' } });
  const opts = { http, wallet: USER };
  await assert.rejects(runVolvairaTool('volvaira_withdraw', { amount: (2n * ONE).toString() }, opts), /would revert/);
  const w = await runVolvairaTool('volvaira_withdraw', { amount: ONE.toString() }, opts);
  assert.equal(w.transactions.length, 1);
  const c = await runVolvairaTool('volvaira_claim', {}, opts);
  assert.match(c.summary, /0\.001 ETH/);
  const e = await runVolvairaTool('volvaira_exit', {}, opts);
  assert.match(e.summary, /1 VAIRA/);
});

test('write tools still prepare when the API is down', async () => {
  const http = async () => { throw new Error('offline'); };
  const p = await runVolvairaTool('volvaira_stake', { amount: ONE.toString() }, { http, wallet: USER });
  assert.equal(p.transactions.length, 2);
  assert.ok(p.warnings.some((w) => /Could not read/.test(w)));
});
