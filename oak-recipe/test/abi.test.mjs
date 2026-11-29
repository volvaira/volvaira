import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { decodeFunctionData, getAddress, toFunctionSelector, toFunctionSignature } from 'viem';
import { vairaStakeAbi, erc20Abi, VAIRA_STAKE, VAIRA_TOKEN } from '../dist/index.js';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const verified = JSON.parse(readFileSync(here('./fixtures/VairaStake.sourcify.json'), 'utf8'));
const verifiedFns = new Map(verified.abi.filter((e) => e.type === 'function').map((e) => [e.name, e]));

// Selectors computed independently with Foundry `cast sig` (keccak256 of the signature, first 4 bytes).
const EXPECTED = {
  stake: { sig: 'stake(uint256)', selector: '0xa694fc3a' },
  withdraw: { sig: 'withdraw(uint256)', selector: '0x2e1a7d4d' },
  claim: { sig: 'claim()', selector: '0x4e71d92d' },
  exit: { sig: 'exit()', selector: '0xe9fad8ee' },
  earned: { sig: 'earned(address)', selector: '0x008cc262' },
  stakedOf: { sig: 'stakedOf(address)', selector: '0xaf500ba3' },
  totalStaked: { sig: 'totalStaked()', selector: '0x817b1cd2' },
  streaming: { sig: 'streaming()', selector: '0x9172bab3' },
};

test('verified fixture is the Sourcify exact match for VairaStake on 4663', () => {
  assert.equal(verified.match, 'exact_match');
  assert.match(verified.source, /4663\/0x69c880761DCF6d21111E50f47fB9f5DFaeD1Da14/);
});

test('every function in the package ABI exists in the verified ABI with the same signature and mutability', () => {
  for (const fn of vairaStakeAbi) {
    const v = verifiedFns.get(fn.name);
    assert.ok(v, `${fn.name} missing from verified ABI`);
    assert.equal(toFunctionSignature(fn), toFunctionSignature(v), fn.name);
    assert.equal(toFunctionSelector(fn), toFunctionSelector(v), fn.name);
    assert.equal(fn.stateMutability, v.stateMutability, fn.name);
    assert.deepEqual(fn.outputs.map((o) => o.type), v.outputs.map((o) => o.type), fn.name);
  }
});

test('selectors match the expected values', () => {
  for (const [name, { sig, selector }] of Object.entries(EXPECTED)) {
    const fn = vairaStakeAbi.find((f) => f.name === name);
    assert.equal(toFunctionSignature(fn), sig);
    assert.equal(toFunctionSelector(fn), selector, name);
    assert.equal(toFunctionSelector(verifiedFns.get(name)), selector, `${name} (verified)`);
  }
  assert.equal(toFunctionSelector(erc20Abi[0]), '0x095ea7b3'); // approve(address,uint256)
});

test('addresses are EIP-55 checksummed', () => {
  assert.equal(getAddress(VAIRA_STAKE), VAIRA_STAKE);
  assert.equal(getAddress(VAIRA_TOKEN), VAIRA_TOKEN);
});

test('every oak-recipe/v1 function matches the verified ABI and encodes with it', () => {
  const dir = here('../recipes/');
  const files = readdirSync(dir).filter((f) => f.endsWith('.recipe.json'));
  assert.equal(files.length, 8);
  for (const f of files) {
    const r = JSON.parse(readFileSync(dir + f, 'utf8'));
    const v = verifiedFns.get(r.function.name);
    assert.ok(v, `${f}: ${r.function.name} not in verified ABI`);
    assert.equal(toFunctionSignature(r.function), toFunctionSignature(v), f);
    assert.equal(r.function.stateMutability, v.stateMutability, f);
    assert.equal(r.kind, v.stateMutability === 'view' ? 'read' : 'tx', f);
    assert.equal(r.contract, VAIRA_STAKE, f);
    // round-trip through decodeFunctionData with the verified ABI
    const selector = toFunctionSelector(v);
    const args = r.inputs.map((i) => (i.type === 'address' ? VAIRA_TOKEN : 1n));
    const data = selector + args.map((a) => (typeof a === 'bigint' ? a.toString(16) : a.slice(2).toLowerCase()).padStart(64, '0')).join('');
    const decoded = decodeFunctionData({ abi: verified.abi, data });
    assert.equal(decoded.functionName, r.function.name, f);
  }
});
