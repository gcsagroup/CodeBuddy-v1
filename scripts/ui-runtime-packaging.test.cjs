const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createRequire } = require('node:module');
const { copyUiRuntimeDependencies } = require('./stage-harness-distribution.cjs');

test('staged adapters resolve TOML, YAML and schema dependencies without the source UI tree', async t => {
  const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'cb-ui-runtime-'));
  t.after(() => fs.rmSync(stage, { recursive: true, force: true }));
  await copyUiRuntimeDependencies(path.resolve(__dirname, '..'), stage);
  const desktop = createRequire(path.join(stage, 'ui/desktop/package.json'));
  const sdk = createRequire(path.join(stage, 'ui/sdk/package.json'));
  const toml = desktop('smol-toml');
  const value = { mcp_servers: { local: { command: 'node', args: ['tool.mjs'] } } };
  assert.deepEqual(toml.parse(toml.stringify(value)), value);
  assert.deepEqual(desktop('yaml').parse('enabled: true'), { enabled: true });
  assert.equal(sdk('zod').z.string().parse('restored'), 'restored');
  for (const name of ['smol-toml', 'yaml']) assert.ok(desktop.resolve(name).startsWith(stage + path.sep));
  assert.ok(sdk.resolve('zod').startsWith(stage + path.sep));
});
