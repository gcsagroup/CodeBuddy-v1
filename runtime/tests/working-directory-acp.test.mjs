import { replyToNoActionReview } from '../harness/test/review-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, mkdir, writeFile, readFile, access, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createCompatServer } from '../server.mjs';
import { workspaceIdentity } from '../workspaces.mjs';
import { zUpdateWorkingDirRequest_unstable } from '../../ui/sdk/src/generated/zod.gen.ts';

const secret = 'directory-controlled-acp', ext = name => `_goose/unstable/${name}`;
async function connect(url) {
  const ws = new WebSocket(`${url.replace('http:', 'ws:')}/acp?token=${secret}`), pending = new Map(); let seq = 0;
  await new Promise((resolve, reject) => { ws.addEventListener('open', resolve, { once: true }); ws.addEventListener('error', reject, { once: true }); });
  ws.addEventListener('message', ({ data }) => {
    const message = JSON.parse(String(data)), item = pending.get(message.id);
    if (!item) { if (message.method === 'session/request_permission') ws.send(JSON.stringify({ jsonrpc: '2.0', id: message.id, result: { outcome: { outcome: 'selected', optionId: 'allow_once' } } })); return; }
    pending.delete(message.id); clearTimeout(item.timer); message.error ? item.reject(Error(message.error.message)) : item.resolve(message.result);
  });
  return { close: () => ws.close(), request(method, params = {}) { return new Promise((resolve, reject) => {
    const id = ++seq, timer = setTimeout(() => { pending.delete(id); reject(Error(`RPC timeout ${method}`)); }, 20_000);
    pending.set(id, { resolve, reject, timer }); ws.send(JSON.stringify({ jsonrpc: '2.0', id, method, params }));
  }); } };
}

// Allow cumulative native Keychain latency across directory changes and restart;
// individual ACP request deadlines remain unchanged.
test('ordinary ACP directory switch rebinds tools, project memory and stdio MCP, preserves history after restart and requires confirmed leases for CodePro moves', { timeout: process.platform === 'darwin' ? 180_000 : 60_000 }, async t => {
  const root = await realpath(await mkdtemp(path.join(tmpdir(), 'codebuddy-directory-acp-'))), dirA = path.join(root, 'a'), dirB = path.join(root, 'b');
  await mkdir(dirA); await mkdir(dirB);
  const script = path.join(root, 'mcp.mjs');
  await writeFile(script, String.raw`import {writeFileSync} from 'node:fs'; import {join} from 'node:path'; import {createInterface} from 'node:readline';
writeFileSync(join(process.cwd(),'mcp-pid.json'),JSON.stringify({pid:process.pid,cwd:process.cwd()}));
createInterface({input:process.stdin}).on('line',line=>{const m=JSON.parse(line);if(!('id'in m))return;let result;
if(m.method==='initialize')result={protocolVersion:'2025-03-26',capabilities:{tools:{}},serverInfo:{name:'cwd-fixture',version:'1'}};
else if(m.method==='tools/list')result={tools:[{name:'where',description:'Report actual process directory',inputSchema:{type:'object',properties:{}}}]};
else if(m.method==='tools/call')result={content:[{type:'text',text:process.cwd()}],structuredContent:{cwd:process.cwd(),pid:process.pid}};
else {process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:m.id,error:{code:-32601,message:'Unknown method'}})+'\n');return;}
process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:m.id,result})+'\n');});`);
  const requests = [], slow = Promise.withResolvers();
  const model = createServer(async (req, res) => {
    if (req.method === 'GET' && req.url.endsWith('/openapi.json')) { res.writeHead(404).end(); return; }
    if (req.url.endsWith('/models')) { res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ data: [{ id: 'fixture' }] })); return; }
    let raw = ''; for await (const part of req) raw += part; const body = JSON.parse(raw);
    if (replyToNoActionReview(body, res)) return;
    if (!body.stream) { res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'OK' } }] })); return; }
    requests.push(body); res.writeHead(200, { 'content-type': 'text/event-stream' });
    const emit = (delta, finish_reason = null) => res.write(`data: ${JSON.stringify({ id: 'cwd-acp', object: 'chat.completion.chunk', model: body.model, choices: [{ index: 0, delta, finish_reason }] })}\n\n`);
    if (JSON.stringify(body.messages).includes('SLOW_DIRECTORY_TURN')) { emit({ role: 'assistant', content: 'waiting' }); slow.resolve(); return; }
    emit({ role: 'assistant', content: 'Directory fixture answer' }); emit({}, 'stop'); res.end('data: [DONE]\n\n');
  });
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve));
  let app = await createCompatServer({ dataDir: path.join(root, 'data'), secret }), client = await connect(await app.listen());
  t.after(async () => { client.close(); await app.close(); model.closeAllConnections(); await new Promise(resolve => model.close(resolve)); });
  await client.request('initialize', { protocolVersion: 1, clientCapabilities: {} });
  const { providerId } = await client.request(ext('providers/custom/create'), { engine: 'openai_compatible', displayName: 'Directory fixture', apiUrl: `http://127.0.0.1:${model.address().port}`, requiresAuth: false, models: ['fixture'], headers: {}, supportsStreaming: true });
  await client.request(ext('defaults/save'), { providerId, modelId: 'fixture' });
  const { sessionId } = await client.request('session/new', { cwd: dirA, mcpServers: [{ name: 'probe', command: process.execPath, args: [script], env: [] }], _meta: { enabledExtensions: ['developer', 'projectmemory', 'probe'] } });
  const tool = async (name, args) => client.request(ext('tools/call'), { sessionId, name, arguments: args });
  const move = async workingDir => client.request(ext('session/working-dir/update'), zUpdateWorkingDirRequest_unstable.parse({ sessionId, workingDir }));
  const place = (destination, workingDir) => client.request(ext('session/navigation/move'), {sessionId, destination, workingDir});
  await assert.rejects(place('invalid'), /Invalid sidebar/);
  await place('project', dirA);
  const grouped = (await client.request('session/list', {})).sessions.find(s => s.sessionId === sessionId);
  assert.equal(grouped.cwd, dirA);
  assert.equal(grouped._meta.sidebarPlacement, 'project');
  assert.equal(grouped._meta.workspaceSessionId, undefined);
  await place('tasks');
  assert.equal((await client.request('session/list', {})).sessions.find(s => s.sessionId === sessionId).cwd, dirA);
  assert.equal((await client.request('session/list', {})).sessions.find(s => s.sessionId === sessionId)._meta.sidebarPlacement, 'tasks');
  await client.request('session/prompt', { sessionId, prompt: [{ type: 'text', text: 'ORIGINAL_DIRECTORY_HISTORY' }] });
  const first = JSON.parse(await readFile(path.join(dirA, 'mcp-pid.json'), 'utf8'));
  const retained = await tool('projectmemory__project_memory', { action: 'retain', subject: 'A only', content: 'A_PRIVATE_PROJECT_MEMORY' }); assert.equal(retained.isError, false);
  const record = retained.structuredContent.record;
  await client.request(ext('codepro/memory/status'), { schemaVersion: 1, workingDir: dirA, id: record.id, actionId: 'approve-a', targetStatus: 'active', expectedStatus: record.status, expectedUpdatedAt: record.updatedAt, reviewFingerprint: record.reviewFingerprint });
  assert.equal((await tool('projectmemory__project_memory', { action: 'recall' })).structuredContent.records.length, 1);
  await place('project', dirB);
  const groupedB = (await client.request(ext('session/info'), { sessionId })).session;
  assert.equal(groupedB.cwd, dirA);
  assert.equal(groupedB._meta.sidebarProjectDir, dirB);
  assert.equal(groupedB._meta.workspaceSessionId, undefined);
  assert.equal((await tool('probe__where', {})).structuredContent.pid, first.pid);
  await place('tasks');
  assert.equal((await client.request(ext('session/info'), { sessionId })).session._meta.sidebarProjectDir, undefined);
  await place('project', dirA);
  await move(dirB); assert.throws(() => process.kill(first.pid, 0), /ESRCH/, 'retired native MCP process must stop');
  const moved = (await client.request(ext('session/info'), { sessionId })).session;
  assert.equal(moved.sessionId, sessionId);
  assert.equal(moved.cwd, dirB);
  assert.ok(moved._meta.workspaceSessionId && moved._meta.workspaceSessionId !== sessionId);
  assert.equal((await tool('developer__write', { file_path: 'new.txt', content: 'B workspace' })).isError, false);
  assert.equal(await readFile(path.join(dirB, 'new.txt'), 'utf8'), 'B workspace'); await assert.rejects(access(path.join(dirA, 'new.txt')));
  assert.equal((await tool('projectmemory__project_memory', { action: 'recall' })).structuredContent.records.length, 0, 'new directory must not recall A project memory');
  const where = await tool('probe__where', {}); assert.equal(where.isError, false); assert.equal(where.structuredContent.cwd, dirB);
  assert.notEqual(where.structuredContent.pid, first.pid);
  await client.request('session/prompt', { sessionId, prompt: [{ type: 'text', text: 'AFTER_DIRECTORY_CHANGE' }] });
  assert.match(JSON.stringify(requests.at(-1).messages), /ORIGINAL_DIRECTORY_HISTORY/);
  assert.doesNotMatch(JSON.stringify(requests.at(-1).messages.filter(message => message.role === 'system')), /A_PRIVATE_PROJECT_MEMORY/);
  client.close(); await app.close(); app = await createCompatServer({ dataDir: path.join(root, 'data'), secret }); client = await connect(await app.listen());
  await client.request('initialize', { protocolVersion: 1, clientCapabilities: {} });
  assert.equal((await tool('developer__write', { file_path: 'restart.txt', content: 'B after restart' })).isError, false);
  assert.equal(await readFile(path.join(dirB, 'restart.txt'), 'utf8'), 'B after restart');
  assert.equal((await client.request('session/list', {})).sessions.find(s => s.sessionId === sessionId)._meta.sidebarPlacement, 'project');
  const exported = JSON.parse((await client.request(ext('session/export'), { sessionId })).data); assert.equal(exported.working_dir, dirB); assert.match(JSON.stringify(exported.conversation), /ORIGINAL_DIRECTORY_HISTORY/);
  const missing = path.join(root, 'does-not-exist'); await assert.rejects(move(missing), /existing directory/); await assert.rejects(access(missing));
  const imported = await client.request(ext('session/import'), { source: 'json', input: JSON.stringify({ name: 'Read only', conversation: [], working_dir: dirA }) });
  await assert.rejects(client.request(ext('session/working-dir/update'), { sessionId: imported.sessionId, workingDir: dirB }), /read-only/);
  const codeDir = path.join(root, 'codepro'); const lease = await client.request(ext('workspace/lease/acquire'), { requestedPath: codeDir, expectedState: 'missing', expectedIdentity: workspaceIdentity(codeDir) });
  const code = await client.request('session/new', { cwd: codeDir, mcpServers: [], _meta: { workspaceMode: 'codepro', workspaceLeaseId: lease.leaseId } });
  await assert.rejects(client.request(ext('session/working-dir/update'), { sessionId: code.sessionId, workingDir: dirB }), /CodePro workspaces remain bound/);
  await client.request(ext('session/navigation/move'), { sessionId: code.sessionId, destination: 'project', workingDir: dirB });
  const switchedCode = JSON.parse((await client.request(ext('session/export'), { sessionId: code.sessionId })).data);
  assert.equal(switchedCode.working_dir, codeDir);
  await assert.rejects(client.request(ext('session/navigation/move'), { sessionId: code.sessionId, destination: 'project', workingDir: missing }), /existing absolute/);
  await assert.rejects(client.request(ext('session/working-dir/update'), { sessionId: code.sessionId, workingDir: dirB }), /remain bound/);
  await client.request('session/prompt', { sessionId: code.sessionId, prompt: [{ type: 'text', text: 'AFTER_CODEPRO_DIRECTORY_CHANGE' }] });
  const target = await client.request(ext('workspace/lease/acquire'), {
    requestedPath: dirB, expectedState: 'non-empty-directory', expectedIdentity: workspaceIdentity(dirB),
  });
  const switchProject = overrides => client.request(ext('session/navigation/move'), {
    sessionId: code.sessionId, destination: 'project', workingDir: dirB, previousCwd: codeDir,
    workspaceLeaseId: target.leaseId, folderVersion: '', ...overrides,
  });
  await assert.rejects(switchProject({ previousCwd: dirA }), /chat workspace changed/);
  await assert.rejects(switchProject({ folderVersion: 'stale' }), /Project settings changed/);
  await assert.rejects(switchProject({ workingDir: dirA }), /does not match its lease/);
  await client.request('session/prompt', { sessionId: code.sessionId, prompt: [{ type: 'text', text: 'OLD_LEASE_STILL_VALID' }] });
  const { session: changed } = await switchProject();
  assert.equal(changed.cwd, dirB);
  assert.equal(changed._meta.sidebarPlacement, 'project');
  assert.equal(changed._meta.sidebarProjectDir, undefined);
  assert.ok(changed._meta.workspaceSessionId);
  await assert.rejects(switchProject(), /chat workspace changed/);
  await client.request(ext('session/navigation/move'), { sessionId: code.sessionId, destination: 'tasks' });
  await client.request('session/prompt', { sessionId: code.sessionId, prompt: [{ type: 'text', text: 'NEW_DIRECTORY_TURN' }] });
  assert.match(JSON.stringify(requests.at(-1).messages), /OLD_LEASE_STILL_VALID/);
  const write = await client.request(ext('tools/call'), { sessionId: code.sessionId, name: 'developer__write',
    arguments: { file_path: 'moved.txt', content: 'in project B' } });
  assert.equal(write.isError, false);
  assert.equal(await readFile(path.join(dirB, 'moved.txt'), 'utf8'), 'in project B');
  await assert.rejects(access(path.join(codeDir, 'moved.txt')));
  const config = await client.request('_codebuddy/project-folders/save', {
    cwd: dirA, version: '', folders: [{ path: codeDir, access: 'reference' }],
  });
  const second = await client.request(ext('workspace/lease/acquire'), {
    requestedPath: dirA, expectedState: 'non-empty-directory', expectedIdentity: workspaceIdentity(dirA),
  });
  const back = {
    previousCwd: dirB, previousWorkspaceSessionId: changed._meta.workspaceSessionId,
    workingDir: dirA, workspaceLeaseId: second.leaseId, folderVersion: config.version,
  };
  await assert.rejects(switchProject({ ...back, previousWorkspaceSessionId: 'obsolete' }), /chat workspace changed/);
  const { session: movedBack } = await switchProject(back);
  assert.equal(movedBack.cwd, dirA);
  const bound = await client.request('_codebuddy/project-folders/get', { cwd: dirA, sessionId: code.sessionId });
  assert.deepEqual(bound.folders, config.folders);
  await assert.rejects(client.request('session/set_mode', { sessionId: code.sessionId, modeId: 'danger-full-access' }), /reference-only/);
  await client.request('session/prompt', { sessionId: code.sessionId, prompt: [{ type: 'text', text: 'AFTER_SECOND_MOVE' }] });
  assert.match(JSON.stringify(requests.at(-1).messages), /NEW_DIRECTORY_TURN/);
  const running = client.request('session/prompt', { sessionId, prompt: [{ type: 'text', text: 'SLOW_DIRECTORY_TURN' }] }); await slow.promise;
  await place('tasks');
  await place('project', dirB);
  await assert.rejects(place('project', dirA), /Stop the current turn/); await client.request('session/cancel', { sessionId }); assert.equal((await running).stopReason, 'cancelled');
});
