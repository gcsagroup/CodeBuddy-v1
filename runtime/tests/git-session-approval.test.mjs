import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fixture } from './fixtures/agent-member-harness.mjs';
import { gitTools } from '../git-extension.mjs';
import { checkGitShell, isGitInspection } from '../harness/git-shell.mjs';

test('Git local approval requires a fresh choice per chat and excludes remote and discard operations', {timeout:90000}, async t => {
  const f = await fixture(t);
  const git = (...args) => execFileSync('git', args, { cwd: f.root, windowsHide: true, encoding: 'utf8' }).trim();
  git('init','-q');
  git('config','user.email','qa@example.invalid');
  git('config','user.name','QA');
  git('config','commit.gpgsign','false');
  await writeFile(join(f.root,'sample.txt'), 'one');
  const asks = [];
  let optionId = 'allow_business_session';
  f.connection.ask = async (method, params) => {
    assert.equal(method, 'session/request_permission');
    asks.push(params);
    return {outcome:{outcome:'selected',optionId}};
  };
  await f.request('initialize',{clientCapabilities:{_meta:{goose:{businessSessionApproval:1,extensibleBusinessApproval:1}}}});
  const start = async () => {
    const {sessionId} = await f.request('session/new',{cwd:f.root,mcpServers:[]});
    await f.request('session/set_mode',{sessionId,modeId:'read-only'});
    return sessionId;
  };
  const id = await start();
  const stage = {name:'git_stage',arguments:{paths:['sample.txt']}};
  const unstage = {...stage,name:'git_unstage'};
  const discover = {name:'search_mcp_tools',arguments:{names:['git_status','git_stage','git_unstage','git_commit','git_push','git_restore']}};
  await f.prompt(id,f.plan([discover,stage,unstage,stage]));
  assert.deepEqual(asks.map(a=>a.toolCall.title), ['git_stage']);
  assert.deepEqual(asks[0]._meta.codepro.businessApproval.tools,['git_stage','git_unstage','git_commit']);
  assert.equal(git('diff','--cached','--name-only'),'sample.txt');
  optionId = 'reject_once';
  await f.prompt(id,f.plan([discover,unstage]));
  assert.equal(git('diff','--cached','--name-only'),'');
  assert.equal(asks.length,1);
  if (process.platform === 'win32') {
    await f.prompt(id,f.plan([{name:'pwsh', arguments:{command:'git init separate',description:'Initialize another repo'}}]));
    assert.equal(asks.at(-1).toolCall.title,'pwsh');
    assert.ok(!asks.at(-1).options.some(o=>o.kind==='allow_always'));
    await assert.rejects(readFile(join(f.root,'separate','.git','HEAD')),{code:'ENOENT'});
  }
  await f.request('session/set_mode',{sessionId:id,modeId:'workspace-write'});
  const beforePolicy = asks.length;
  await f.store.update(state => { state.toolPermissions = {git_stage:'ask_before'}; });
  await f.prompt(id,f.plan([discover,stage]));
  assert.equal(asks.length,beforePolicy+1);
  assert.ok(!asks.at(-1).options.some(o=>o.kind==='allow_always'));
  assert.equal(git('diff','--cached','--name-only'),'');
  await f.store.update(state => { state.toolPermissions = {git_stage:'never_allow'}; });
  await f.prompt(id,f.plan([discover,stage]));
  assert.equal(asks.length,beforePolicy+1);
  assert.equal(git('diff','--cached','--name-only'),'');
  await f.store.update(state => { state.toolPermissions = {}; });
  await f.prompt(id,f.plan([discover,{name:'git_restore',arguments:{paths:['sample.txt'],preflight_id:'0'.repeat(64)}}]));
  assert.equal(asks.length,beforePolicy+1,'bad restore preview cannot prompt');
  await f.prompt(id,f.plan([discover,{name:'git_push',arguments:{remote:'origin',branch:'main',preflight_id:'0'.repeat(64)}}]));
  assert.equal(asks.length,beforePolicy+1,'bad push preview cannot prompt');
  git('add','sample.txt');
  git('commit','-qm','baseline');
  git('init','--bare','-q',join(f.root,'.git','lab.git'));
  git('remote','add','origin',join(f.root,'.git','lab.git'));
  await writeFile(join(f.root,'sample.txt'), 'two');
  const tools = gitTools(f.root);
  for (const [name,args] of [['git_restore',{paths:['sample.txt']}],['git_push',{remote:'origin',branch:'main'}]]) {
    const preview = await tools.find(t=>t.name===name+'_preview').execute(args);
    const before = asks.length;
    await f.prompt(id,f.plan([discover,{name,arguments:{...args,preflight_id:preview.preflight_id}}]));
    assert.equal(asks.length,before+1);
    assert.equal(asks.at(-1).toolCall.title,name);
    assert.ok(!asks.at(-1).options.some(o=>o.kind==='allow_always'));
  }
  await f.prompt(await start(),f.plan([discover,stage]));
  assert.equal(asks.at(-1).toolCall.title,'git_stage');
  assert.equal(git('diff','--cached','--name-only'),'');
  await f.request('session/set_mode',{sessionId:id,modeId:'read-only'});
  const count = asks.length;
  git('branch','other','HEAD');
  git('symbolic-ref','HEAD','refs/heads/other');
  await f.prompt(id,f.plan([discover,stage]));
  assert.equal(git('diff','--cached','--name-only'),'');
  assert.equal(asks.length,count+1,'switching branches needs a fresh decision');
  await f.request('initialize',{clientCapabilities:{}});
  await f.prompt(await start(),f.plan([discover,stage]));
  assert.equal(asks.length,count+2);
  assert.ok(!asks.at(-1).options.some(o=>o.kind==='allow_always'));
  assert.equal(git('diff','--cached','--name-only'),'');
});

test('Native metadata edits and direct Git writes cannot reuse workspace write access', {timeout:60000}, async t => {
  const f = await fixture(t);
  execFileSync('git',['init','-q'],{cwd:f.root,windowsHide:true});
  const {sessionId} = await f.request('session/new',{cwd:f.root,mcpServers:[]});
  const config = join(f.root,'.git','config');
  const before = await readFile(config,'utf8');
  await f.prompt(sessionId,f.plan([
    {name:'write',arguments:{file_path:'ordinary.txt',content:'ok'}},
    {name:'write',arguments:{file_path:'.git/probe',content:'stop'}},
    {name:'read',arguments:{file_path:config}},
    {name:'edit',arguments:{file_path:config,old_string:'[core]',new_string:'[bad]'}},
    ...(process.platform === 'win32' ? [{name:'pwsh',arguments:{command:'git add ordinary.txt',description:'Stage ordinary file'}}] : []),
  ]));
  assert.equal(await readFile(join(f.root,'ordinary.txt'),'utf8'),'ok');
  await assert.rejects(readFile(join(f.root,'.git','probe')),{code:'ENOENT'});
  assert.equal(await readFile(config,'utf8'),before);
  assert.equal(execFileSync('git',['ls-files'],{cwd:f.root,windowsHide:true,encoding:'utf8'}),'');
  assert.match(JSON.stringify(f.requests),/Direct edits to Git metadata/);
  if (process.platform === 'win32') assert.match(JSON.stringify(f.requests),/Use the built-in Git tools for repository changes/);
});

test('PowerShell Git routing inspects command nodes, not quoted examples', {skip:process.platform!=='win32'}, async () => {
  for(const command of ['git status; git --no-pager diff','echo "git push"; # git add .','git -C repo log -1',
    'git config user.name; git config user.email; git var GIT_COMMITTER_IDENT; git log --oneline -3'])
    assert.equal(await checkGitShell(command),undefined,command);
  for(const command of ['git add .','git status; git commit -m test','& "git.exe" -C repo push',
    'git reset --hard','gh auth token','git fetch; git push','git config user.name someone'])
    assert.equal((await checkGitShell(command))?.kind,'deny',command);
  assert.equal((await checkGitShell('git fetch origin'))?.kind,'ask');
});

test('ref listing accepts display flags and explicit filters but never ref writes', {skip:process.platform !== 'win32'}, async () => {
  for (const cmd of ['git branch --all --no-color', 'git branch --list qa/*', 'git tag --list', 'git tag -l "v*"',
    'git branch -avv', 'git branch --merged HEAD', 'git tag --list --sort=-version:refname']) {
    assert.equal(await checkGitShell(cmd), undefined, cmd);
    assert.equal(await isGitInspection(cmd), true, cmd);
  }
  for (const cmd of ['git branch topic', 'git branch --list -D main', 'git tag v2', 'git tag --delete v1', 'git branch --list $pattern']) {
    assert.equal((await checkGitShell(cmd))?.kind, 'deny', cmd);
    assert.equal(await isGitInspection(cmd), false, cmd);
  }
});

test('only narrow literal Git inspections, without shell or Git output redirection', {skip:process.platform !== 'win32'}, async () => {
  assert.equal(await isGitInspection('git log -1 --format="hash=%H%ncommit_date=%cI" origin/main'), true);
  assert.equal(await isGitInspection('git -C project --no-pager status'), true);
  for (const command of ['git log --output=result', 'git log > file', 'git log | Out-File log.txt',
    'git log $(Get-Date)', 'git status; git add file', 'git fetch', 'git commit -m test'])
    assert.equal(await isGitInspection(command), false, command);
});
