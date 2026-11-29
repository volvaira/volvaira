import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import Ajv from 'ajv';
import { getAddress, isAddress } from 'viem';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
// oak-recipe/v1 JSON schema, MIT, copied from @oakagentkit/addon 0.4.4 build/dist/schema/recipe.schema.json
const schema = JSON.parse(readFileSync(here('./fixtures/oak-recipe-v1.schema.json'), 'utf8'));
const ajv = new Ajv({ strict: true, allErrors: true });
ajv.addFormat('eip55', (s) => isAddress(s, { strict: false }) && getAddress(s) === s);
const validate = ajv.compile(schema);
const pkg = JSON.parse(readFileSync(here('../package.json'), 'utf8'));

const dir = here('../recipes/');
const files = readdirSync(dir).filter((f) => f.endsWith('.recipe.json'));

test('package declares oakProject "volvaira"', () => {
  assert.equal(pkg.oakProject, 'volvaira');
});

for (const f of files) {
  test(`${f} follows oak-recipe/v1 and Oak package rules`, () => {
    assert.ok(statSync(dir + f).size <= 64 * 1024);
    const r = JSON.parse(readFileSync(dir + f, 'utf8'));
    assert.ok(validate(r), JSON.stringify(validate.errors));
    assert.equal(`${r.name}.recipe.json`, f, 'filename matches name');
    assert.equal(r.project, pkg.oakProject);
    assert.equal(r.inputs.length, r.function.inputs.length);
    r.inputs.forEach((inp, i) => assert.equal(inp.type, r.function.inputs[i].type));
    if (r.approve) {
      assert.equal(r.kind, 'tx');
      assert.ok(r.inputs.some((i) => i.name === r.approve.amountFromInput && /^uint\d*$/.test(i.type)));
    }
  });
}

test('stake recipe approves $VAIRA by the exact input amount', () => {
  const r = JSON.parse(readFileSync(dir + 'stake.recipe.json', 'utf8'));
  assert.deepEqual(r.approve, { token: '0x21d11580aAD2d5E1f5456085894621a6f564d86c', amountFromInput: 'amount' });
});
