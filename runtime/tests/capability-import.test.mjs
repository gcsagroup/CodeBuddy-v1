import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { CapabilityImport, mapImportedMcp } from '../capability-import.mjs';
import { LibraryService } from '../library.mjs';
import { RuntimeSettings } from '../settings.mjs';
import { openStore } from '../store.mjs';
import { createCompatServer } from '../server.mjs';
import { exportCapabilities } from '../capability-export.mjs';
import { createRequire } from 'node:module';
const { unzipSync } = createRequire(new URL('../harness/package.json', import.meta.url))('fflate');

async function fixture(t) {
  const root = await mkdtemp(path.join(tmpdir(), 'codebuddy-import-'));
  const store = await openStore(path.join(root, 'data'));
  const library = new LibraryService(store);
  const settings = new RuntimeSettings(store);
  const importer = new CapabilityImport({ library, settings, home: root, environment: {} });
  const connection = {};
  async function put(file, text) { const target = path.join(root, file); await mkdir(path.dirname(target), { recursive: true }); await writeFile(target, text); return target; }
  t.after(async () => { await library.close(); await store.flush(); assert.equal(path.dirname(root), tmpdir()); await rm(root, { recursive: true, force: true }); });
  return { root, store, library, settings, importer, connection, put };
}
const skill = (name, content = 'Read the project.') => `---\nname: ${name}\ndescription: An import fixture\n---\n${content}\n`;

test('fresh scans recognize copies even after enabling, but preserve real conflicts', async t => {
  const { put, importer, connection, library } = await fixture(t);
  const file = await put('.codex/skills/demo/SKILL.md', skill('demo'));
  const guide = await put('.codex/skills/demo/references/guide.md', 'original');
  const scan = await importer.scan({}, connection);
  const result = await importer.apply({ token: scan.token, items: [{ id: scan.items[0].id, mode: 'copy' }] }, connection);
  assert.equal(result.results[0].status, 'imported');
  const status = async () => (await importer.scan({}, connection)).items[0].status;
  assert.equal(await status(), 'registered');
  const managed = (await library.skillRequest('list', {}, connection)).skills.find(s => s.name === 'demo');
  const approving = { ask: async (_, request) => ({ decision: 'confirm', nonce: request.nonce }) };
  const preview = await library.preview({ change: { operation: 'set_enabled', source: managed.source, expectedVersion: managed.version, enabled: true } }, approving);
  await library.apply(preview.previewToken, approving);
  assert.equal(await status(), 'registered');
  await writeFile(guide, 'changed');
  assert.equal(await status(), 'conflict');
  await writeFile(guide, 'original');
  await writeFile(file, skill('demo', 'Different instructions.'));
  assert.equal(await status(), 'conflict');
});

test('Codex and Claude scans are inert, redact secrets, and copy skill resources disabled', async t => {
  const { root, put, importer, connection, library, store } = await fixture(t);
  const original = skill('copy-me');
  const file = await put('.codex/skills/copy-me/SKILL.md', original);
  await put('.codex/skills/copy-me/references/guide.md', 'Relative resource');
  await put('.claude/skills/share-me/SKILL.md', skill('share-me'));
  await put('.codex/config.toml', '[mcp_servers.local]\ncommand="never-execute-fixture"\nargs=[]\n[mcp_servers.local.env]\nAPI_KEY="private-fixture-token"\n');
  await put('.claude.json', JSON.stringify({ mcpServers: { cloud: { type: 'http', url: 'https://fixture.invalid/mcp', headers: { Authorization: 'secret-fixture' } } } }));
  const scan = await importer.scan({}, connection);
  assert.equal(scan.items.filter(i => i.kind === 'mcp').length, 2);
  assert.equal(scan.items.filter(i => i.kind === 'skill').length, 2);
  assert.doesNotMatch(JSON.stringify(scan), /private-fixture-token|secret-fixture|never-execute-fixture/);
  assert.equal(store.read(['extensions']).extensions.length, 0);
  const item = scan.items.find(i => i.name === 'copy-me');
  const result = await importer.apply({ token: scan.token, items: [{ id: item.id, mode: 'copy' }] }, connection);
  assert.equal(result.results[0].status, 'imported');
  const managed = (await library.skillRequest('list', {}, connection)).skills.find(s => s.name === 'copy-me');
  assert.equal(managed.enabled, false);
  assert.match(await readFile(path.join(managed.displayPath, 'SKILL.md'), 'utf8'), /user-invocable: false/);
  assert.equal(await readFile(path.join(managed.displayPath, 'references', 'guide.md'), 'utf8'), 'Relative resource');
  assert.equal(await readFile(file, 'utf8'), original);
  assert.equal((await importer.apply({ token: scan.token, items: [{ id: item.id, mode: 'copy' }] }, connection)).results[0].status, 'skipped');
  assert.ok(managed.displayPath.startsWith(root));
  const rescanned = await importer.scan({}, connection);
  assert.equal(rescanned.items.find(i => i.name === 'copy-me').status, 'registered');
});

test('sharing registers only selected skills, survives restart, and requires existing enable flow', async t => {
  const { root, put, importer, connection, library } = await fixture(t);
  const file = await put('.claude/skills/shared-demo/SKILL.md', skill('shared-demo'));
  await put('.claude/skills/not-selected/SKILL.md', skill('not-selected'));
  const scan = await importer.scan({}, connection);
  const item = scan.items.find(i => i.name === 'shared-demo');
  assert.equal((await importer.apply({ token: scan.token, items: [{ id: item.id, mode: 'share' }] }, connection)).results[0].status, 'imported');
  let managed = (await library.skillRequest('list', {}, connection)).skills;
  assert.ok(!managed.some(s => s.name === 'not-selected'));
  const shared = managed.find(s => s.name === 'shared-demo');
  assert.equal(shared.enabled, false); assert.equal(shared.readOnly, true);
  assert.equal(shared.displayPath, file);
  const approving = { ask: async (_, request) => ({ decision: 'confirm', nonce: request.nonce }) };
  const preview = await library.preview({ change: { operation: 'set_enabled', source: shared.source, expectedVersion: shared.version, enabled: true } }, approving);
  await library.apply(preview.previewToken, approving);
  assert.equal((await library.fallbackCatalog.list({}))[0].name, 'shared-demo');
  await writeFile(file, skill('shared-demo', 'Updated source instructions.'));
  const candidates = await library.fallbackCatalog.list({});
  assert.match((await library.fallbackCatalog.get(candidates[0])).content, /Updated source/);
  const reopened = new LibraryService(library.store);
  t.after(() => reopened.close());
  managed = (await reopened.skillRequest('list', {}, connection)).skills;
  assert.equal(managed.find(s => s.name === 'shared-demo').enabled, true);
  assert.ok(file.startsWith(root));
});

test('MCP imports stay disabled, encrypt values and cannot overwrite an existing configuration', async t => {
  const { put, importer, connection, settings, store } = await fixture(t);
  await put('.claude.json', JSON.stringify({ mcpServers: { local: { command: 'fixture-command', args: ['fixture'], env: { TOKEN: 'never-log-this-value' } } } }));
  const scan = await importer.scan({}, connection);
  const item = scan.items.find(i => i.kind === 'mcp');
  const response = await importer.apply({ token: scan.token, items: [{ id: item.id }] }, connection);
  assert.equal(response.results[0].status, 'imported');
  const entries = await settings.extensions();
  assert.equal(entries.length, 1); assert.equal(entries[0].enabled, false);
  assert.equal(entries[0].extension.server.env[0].value, 'never-log-this-value');
  assert.doesNotMatch(await readFile(path.join(store.directory, 'state.json'), 'utf8'), /never-log-this-value/);
  await assert.rejects(settings.saveExtension({ extension: entries[0].extension, enabled: true }, false, { requireNew: true }), /already exists/);
  assert.equal((await settings.extensions())[0].enabled, false);
});

test('changed sources, wrong connection, conflicts and host-specific features are not imported', async t => {
  const { put, importer, connection, library } = await fixture(t);
  const file = await put('.codex/skills/stale/SKILL.md', skill('stale'));
  await put('.claude/skills/special/SKILL.md', '---\nname: special\ndescription: fixture\ncontext: fork\n---\nDo work');
  await put('.claude.json', JSON.stringify({ mcpServers: { restricted: { command: 'fixture', args: [], disabled_tools: ['write'] } } }));
  const scan = await importer.scan({}, connection);
  assert.equal(scan.items.filter(i => i.status === 'unsupported').length, 2);
  const item = scan.items.find(i => i.name === 'stale');
  await assert.rejects(importer.apply({ token: scan.token, items: [{ id: item.id, mode: 'copy' }] }, {}), /expired/);
  await writeFile(file, skill('stale', 'changed'));
  assert.equal((await importer.apply({ token: scan.token, items: [{ id: item.id, mode: 'copy' }] }, connection)).results[0].status, 'failed');
  assert.equal((await library.skillRequest('list', {}, connection)).skills.length, 0);
});

test('project Claude config is selected explicitly and malformed sources do not hide valid results', async t => {
  const { root, put, importer, connection } = await fixture(t);
  const project = path.join(root, 'project');
  await put('.claude.json', JSON.stringify({ projects: { [project]: { mcpServers: { scoped: { command: 'fixture', args: [] } } }, [path.join(root, 'other')]: { mcpServers: { hidden: { command: 'fixture', args: [] } } } } }));
  await put('project/.mcp.json', '{invalid');
  await put('project/.claude/skills/project-skill/SKILL.md', skill('project-skill'));
  const scan = await importer.scan({ projectDir: project }, connection);
  assert.ok(scan.items.some(i => i.name === 'scoped'));
  assert.ok(scan.items.some(i => i.name === 'project-skill'));
  assert.ok(!scan.items.some(i => i.name === 'hidden'));
  assert.ok(scan.locations.some(l => l.path.endsWith('.mcp.json') && l.status === 'error'));
});

test('MCP mapping preserves supported restrictions and rejects unsupported transport semantics', () => {
  const ext = mapImportedMcp('codex', 'fixture', { url: 'https://fixture.invalid/mcp', bearer_token_env_var: 'TOKEN', enabled_tools: ['read'], tool_timeout_sec: 90 }, process.cwd());
  assert.deepEqual(ext.available_tools, ['read']); assert.equal(ext.timeout, 90);
  assert.equal(ext.server.type, 'http');
  assert.deepEqual(ext.envKeys, ['TOKEN']);
  assert.equal(ext.server.headers[0].value, 'Bearer ${TOKEN}');
  assert.throws(() => mapImportedMcp('codex', 'fixture', { command: 'fixture', disabled_tools: ['write'] }, process.cwd()), /Unsupported/);
  assert.throws(() => mapImportedMcp('claude', 'fixture', { type: 'sse', url: 'https://fixture.invalid' }, process.cwd()), /Only/);
  assert.throws(() => mapImportedMcp('claude', 'fixture', { command: 'fixture', args: ['${SECRET}'] }, process.cwd()), /substitutions/);
});

test('real ACP server forwards shared registration to the lazy Harness catalog', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'codebuddy-import-acp-'));
  const put = async (file, content) => { const target = path.join(root, file); await mkdir(path.dirname(target), { recursive: true }); await writeFile(target, content); };
  const directory = path.join(root, 'external');
  await put('external/acp-shared/SKILL.md', skill('acp-shared'));
  const secret = 'isolated-capability-acp-fixture';
  const server = await createCompatServer({ dataDir: path.join(root, 'acp-data'), secret });
  const url = await server.listen();
  const socket = new WebSocket(url.replace('http:', 'ws:') + '/acp?token=' + secret);
  t.after(async () => { socket.close(); await server.close(); assert.equal(path.dirname(root), tmpdir()); await rm(root, { recursive: true, force: true }); });
  await new Promise((resolve, reject) => { socket.addEventListener('open', resolve, { once: true }); socket.addEventListener('error', reject, { once: true }); });
  let next = 0;
  const pending = new Map();
  socket.addEventListener('message', ({ data }) => {
    const message = JSON.parse(String(data));
    if (!pending.has(message.id)) return;
    const { resolve, reject, timer } = pending.get(message.id); pending.delete(message.id); clearTimeout(timer);
    if (message.error) reject(Error(message.error.message)); else resolve(message.result);
  });
  const request = (method, params) => new Promise((resolve, reject) => {
    const id = ++next;
    const timer = setTimeout(() => { pending.delete(id); reject(Error('ACP request timed out')); }, 15000);
    pending.set(id, { resolve, reject, timer }); socket.send(JSON.stringify({ jsonrpc: '2.0', id, method, params }));
  });
  await request('initialize', { protocolVersion: 1, clientCapabilities: {}, clientInfo: { name: 'capability-import-test', version: '1' } });
  const scan = await request('_codebuddy/capabilities/scan', { codexHome: path.join(root, '.codex'), claudeHome: path.join(root, '.claude'), directories: [directory] });
  const item = scan.items.find(i => i.name === 'acp-shared');
  assert.ok(item);
  const result = await request('_codebuddy/capabilities/import', { token: scan.token, items: [{ id: item.id, mode: 'share' }] });
  assert.equal(result.results[0].status, 'imported', JSON.stringify(result));
  const listed = await request('_goose/unstable/skills/manage/list', {});
  const imported = listed.skills.find(s => s.name === 'acp-shared');
  assert.ok(imported); assert.equal(imported.enabled, false);
  const exported = await request('_codebuddy/capabilities/export', { skills: true, tools: false });
  const exportedFiles = unzipSync(Buffer.from(exported.data, 'base64'));
  const exportedManifest = JSON.parse(Buffer.from(exportedFiles['manifest.json']).toString());
  assert.ok(exportedManifest.skills.some(skill => skill.name === 'acp-shared'));
  assert.equal(exported.skills, exportedManifest.skills.length);
});

test('exported ZIP round-trips skills with binary resources and disabled MCP restrictions without environment/header secrets', async t => {
  const f = await fixture(t);
  await f.put('.codex/skills/portable/SKILL.md', skill('portable'));
  await f.put('.codex/skills/portable/references/binary.bin', Buffer.from([0, 255, 13, 10, 128]));
  await f.put('.codex/config.toml', '[mcp_servers.local]\ncommand="fixture-do-not-run"\nargs=["--read-only"]\nenabled_tools=["read"]\ntool_timeout_sec=42\n[mcp_servers.local.env]\nTOKEN="private-value"\n[mcp_servers.cloud]\nurl="https://example.invalid/mcp?key=url-secret"\n[mcp_servers.cloud.http_headers]\nAuthorization="header-secret"\n');
  const scan = await f.importer.scan({}, f.connection);
  await f.importer.apply({ token: scan.token, items: scan.items.map(i => ({ id: i.id, mode: 'share' })) }, f.connection);
  const result = await exportCapabilities(f, { skills: true, tools: true });
  assert.equal(result.skills, 1); assert.equal(result.tools, 2);
  const contents = unzipSync(Buffer.from(result.data, 'base64'));
  const manifest = JSON.parse(Buffer.from(contents['manifest.json']).toString());
  assert.deepEqual(Buffer.from(contents[manifest.skills[0].directory + '/references/binary.bin']), Buffer.from([0, 255, 13, 10, 128]));
  const config = Buffer.from(contents['config.toml']).toString();
  assert.doesNotMatch(config, /private-value|header-secret|url-secret/);
  assert.match(config, /enabled_tools/); assert.match(config, /42/);
  assert.match(config, /REPLACE_ME/);
  assert.equal(manifest.requiredVariables.length, 2);
  for (const [name, data] of Object.entries(contents)) await f.put('exported/' + name, data);
  const imported = await f.importer.scan({ codexHome: path.join(f.root, 'exported'), claudeHome: path.join(f.root, 'absent') }, f.connection);
  assert.equal(imported.items.filter(i => i.kind === 'mcp' && i.status === 'ready').length, 2);
  assert.equal(imported.items.find(i => i.kind === 'skill').name, 'portable');
  const mcp = imported.items.filter(i => i.kind === 'mcp');
  const applied = await f.importer.apply({ token: imported.token, items: mcp.map(i => ({ id: i.id, mode: 'copy' })) }, f.connection);
  assert.ok(applied.results.every(r => r.status === 'imported'));
  assert.ok((await f.settings.extensions()).every(e => e.enabled === false));
});

test('export category selection excludes unselected data, rejects empty and oversized exports', async t => {
  const f = await fixture(t);
  await assert.rejects(exportCapabilities(f, { skills: false, tools: false }), /Select/);
  await assert.rejects(exportCapabilities(f, { skills: true, tools: true }), /No user skills/);
  await f.settings.saveExtension({ extension: { type: 'mcp', server: { name: 'only-tools', command: 'never-run', args: [] } }, enabled: false });
  const onlyTools = await exportCapabilities({ settings: f.settings }, { skills: false, tools: true });
  assert.equal(onlyTools.skills, 0); assert.equal(onlyTools.tools, 1);
  const fakeLibrary = {
    listSkills: async () => ({ skills: [{ name: 'oversize', source: { rootKind: 'global' } }] }),
    exportSkillFiles: async () => [{ relativePath: 'SKILL.md', buffer: Buffer.alloc(32 * 1024 * 1024 + 1) }],
  };
  await assert.rejects(exportCapabilities({ library: fakeLibrary }, { skills: true, tools: false }), /exceeds/);
  fakeLibrary.exportSkillFiles = async () => [{ relativePath: '../escape', buffer: Buffer.from('escape') }];
  await assert.rejects(exportCapabilities({ library: fakeLibrary }, { skills: true, tools: false }), /Invalid/);
});
