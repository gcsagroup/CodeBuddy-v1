import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtemp, mkdtempDisposable, writeFile, access, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createHarnessDriver } from '../index.mjs';

test('stdio MCP isolates inherited Git options and preserves explicit service settings', async t => {
  const directory = await mkdtempDisposable(path.join(tmpdir(), 'harness-mcp-git-'));
  const root = directory.path;
  let driver;
  t.after(async () => {
    try { await driver?.close(); } finally { await directory.remove(); }
  });
  const script = path.join(root, 'git-probe.mjs');
  await writeFile(script, `import {createInterface} from 'node:readline';
import {spawnSync} from 'node:child_process';
import {writeFileSync} from 'node:fs';
for await (const line of createInterface({input:process.stdin})) {
  const m=JSON.parse(line); if(!('id' in m))continue;
  if (m.method==='initialize') {
    const git=spawnSync('git',['-c','qa.probe=ok','config','--get','qa.probe'],{encoding:'utf8'});
    writeFileSync(process.argv[2], JSON.stringify({
      exit: git.status, missingKey: git.stderr?.includes('missing config key'),
      count: process.env.GIT_CONFIG_COUNT ?? null, legacy: !!process.env.GIT_CONFIG_PARAMETERS,
      hasValue: !!process.env.GIT_CONFIG_VALUE_0, sentinel: !!process.env.FIXTURE_SECRET,
    }));
  }
  const result=m.method==='initialize'?{protocolVersion:'2025-03-26',capabilities:{tools:{}},serverInfo:{name:'local',version:'1'}}:{tools:[]};
  console.log(JSON.stringify({jsonrpc:'2.0',id:m.id,result}));
}`);
  const config = { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'qa.marker', GIT_CONFIG_VALUE_0: 'child' };
  const inherited = { ...config, GIT_CONFIG_VALUE_0: 'parent', GIT_CONFIG_PARAMETERS: "'qa.old=parent'", FIXTURE_SECRET: 'test' };
  for (const [key, value] of Object.entries(inherited)) {
    const previous = process.env[key];
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
    process.env[key] = value;
  }
  driver = await createHarnessDriver({ dataDir: path.join(root, 'data'), cwd: root });
  const provider = { id: 'fixture', protocol: 'openai-completions', baseUrl: 'http://127.0.0.1:1/v1', apiKey: 'unused' };
  const servers = ['inherited', 'explicit'].map(serverName => ({
    serverName, transport: 'stdio', command: process.execPath, args: [script, path.join(root, serverName)],
    ...(serverName === 'explicit' ? { env: config } : {}),
  }));
  await driver.createSession({ cwd: root, provider, model: 'fixture', options: { mcpServers: servers } });
  const read = async name => JSON.parse(await readFile(path.join(root, name), 'utf8'));
  const expected = { exit: 0, missingKey: false, count: null, legacy: false, hasValue: false, sentinel: false };
  assert.deepEqual(await read('inherited'), expected);
  assert.deepEqual(await read('explicit'), { ...expected, count: '1', hasValue: true });
  assert.equal(process.env.GIT_CONFIG_VALUE_0, 'parent');
});

test('remote MCP preparation does not serialize independent session-local MCP startup', { timeout: 15000 }, async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'harness-parallel-mcp-'));
  const marker = path.join(root, 'local-ready');
  const script = path.join(root, 'stdio.mjs');
  await writeFile(script, `import {createInterface} from 'node:readline';
import {writeFile} from 'node:fs/promises';
for await(const line of createInterface({input:process.stdin})) {
 const m=JSON.parse(line); if(!('id' in m))continue;
 if(m.method==='initialize')await writeFile(process.argv[2],'ready');
 const result=m.method==='initialize'?{protocolVersion:'2025-03-26',capabilities:{tools:{}},serverInfo:{name:'local',version:'1'}}:{tools:[]};
 console.log(JSON.stringify({jsonrpc:'2.0',id:m.id,result}));
}`);
  let overlapping = false, initializations = 0;
  const server = http.createServer(async (req, res) => {
    let body=''; for await(const part of req) body+=part;
    if(!body){res.writeHead(405).end();return;}
    const m=JSON.parse(body);
    if(!('id' in m)){res.writeHead(202).end();return;}
    if(m.method==='initialize'){
      initializations++;
      const deadline=Date.now()+3000;
      while(Date.now()<deadline){
        if(await access(marker).then(()=>true,()=>false)){overlapping=true;break;}
        await delay(10);
      }
    }
    const result=m.method==='initialize'?{protocolVersion:'2025-03-26',capabilities:{tools:{}},serverInfo:{name:'remote',version:'1'}}:{tools:[]};
    res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify({jsonrpc:'2.0',id:m.id,result}));
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  t.after(()=>new Promise(r=>server.close(r)));
  const driver=await createHarnessDriver({dataDir:path.join(root,'harness'),cwd:root});
  t.after(()=>driver.close());
  const provider={id:'fixture',protocol:'openai-completions',baseUrl:'http://127.0.0.1:1/v1',apiKey:'unused'};
  const options={mcpServers:[
    {serverName:'remote',transport:'streamable-http',url:`http://127.0.0.1:${server.address().port}/mcp`},
    {serverName:'local',transport:'stdio',command:process.execPath,args:[script,marker]},
  ]};
  await driver.createSession({cwd:root,provider,model:'fixture',options});
  assert.equal(overlapping,true,'stdio must connect while the remote server is still initializing');
  await driver.createSession({cwd:root,provider,model:'fixture',options});
  assert.equal(initializations,1,'the second session leases the original Harness remote scope');
});

test('failed subprocess diagnostics reach status; cooldown avoids repeated spawn and explicit retry clears it', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'harness-mcp-failure-'));
  const script = path.join(root, 'fail.mjs'), marker = path.join(root, 'attempts');
  await writeFile(script, `import {appendFileSync} from 'node:fs';
appendFileSync(process.argv[2], 'attempt\\n');
console.error("ImportError: cannot import ModelWrapValidatorHandler from pydantic; token=" + process.env.FIXTURE_SECRET);
process.exit(1);`);
  const driver = await createHarnessDriver({ dataDir: path.join(root, 'data'), cwd: root });
  t.after(() => driver.close());
  const provider = { id: 'fixture', protocol: 'openai-completions', baseUrl: 'http://127.0.0.1:1/v1', apiKey: 'unused' };
  const options = { mcpServers: [{ serverName: 'broken', transport: 'stdio', command: process.execPath, args: [script, marker], env: { FIXTURE_SECRET: 'fixture-only-secret' } }] };
  const first = await driver.createSession({ cwd: root, provider, model: 'fixture', options });
  const status = driver.extensionStatus(first.sessionId)[0];
  assert.equal(status.status, 'error');
  assert.match(status.error, /ModelWrapValidatorHandler/);
  assert.ok(!status.error.includes('fixture-only-secret'));
  const attempts = (await readFile(marker, 'utf8')).trim().split('\n').length;
  await driver.createSession({ cwd: root, provider, model: 'fixture', options });
  assert.equal((await readFile(marker, 'utf8')).trim().split('\n').length, attempts);
  await driver.invalidateMcpServers(['broken']);
  await driver.createSession({ cwd: root, provider, model: 'fixture', options });
  assert.ok((await readFile(marker, 'utf8')).trim().split('\n').length > attempts);
});
