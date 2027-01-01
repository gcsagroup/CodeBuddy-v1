import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openStore } from '../store.mjs';
import { Compat } from '../compat.mjs';

async function searchDirectory(t, prefix) {
  // The legacy reader rejects symlink ancestors, including the macOS /var alias.
  const dir = await mkdtemp(join(await realpath(tmpdir()), prefix));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 3 }));
  return dir;
}

test('history search joins message chunks without joining separate messages and searches projects',async t=>{
 const store=await openStore(await searchDirectory(t, 'cb-history-search-'));
 const now=new Date().toISOString();
 await store.update(s=>{s.sessions=[{id:'split',title:'排查记录',cwd:'D:/projects/CodeBuddy',type:'user',createdAt:now,updatedAt:now,updates:[
 {sessionUpdate:'agent_message_chunk',messageId:'a',content:{type:'text',text:'修复历史'}},
 {sessionUpdate:'agent_message_chunk',messageId:'a',content:{type:'text',text:'记录搜索'}},
 {sessionUpdate:'user_message_chunk',messageId:'b',content:{type:'text',text:'边界甲'}},
 {sessionUpdate:'user_message_chunk',messageId:'c',content:{type:'text',text:'边界乙'}}]}];});
 const host=new Compat(store,{});
 const find=async query=>(await host.request('session/list',{_meta:{query}})).sessions.map(s=>s.sessionId);
 assert.deepEqual(await find('历史记录'),['split']);
 assert.deepEqual(await find('codebuddy'),['split']);
 assert.deepEqual(await find('甲边界乙'),[]);
 assert.deepEqual(await find('不存在'),[]);
});

test('search returns one bounded preview from the latest visible match, only during search', async t => {
  const store = await openStore(await searchDirectory(t, 'cb-search-preview-'));
  const now = new Date().toISOString();
  const chunk = (messageId, text) => ({ sessionUpdate: 'user_message_chunk', messageId, content: { type: 'text', text } });
  await store.update(s => {
    s.sessions = [{ id: 'one', title: 'Weekly Review', cwd: 'D:/Work/Books', type: 'user',
      createdAt: now, updatedAt: now, updates: [
        { ...chunk('reply', '⏵ 内部提示\n实际回复'), sessionUpdate: 'agent_message_chunk' },
        chunk('first', '早期换书券'), chunk('next', '前'.repeat(3000) + '后续换书券，最新换'),
        chunk('next', '书券  ＡＢＣ'), { ...chunk('hidden', '隐藏换书券'), _meta: { goose: { userVisible: false } } },
      ] }];
  });
  const host = new Compat(store, {});
  const preview = async query => {
    const { sessions } = await host.request('session/list', { _meta: { query } });
    assert.equal(sessions.length, 1);
    return sessions[0]._meta.searchPreview;
  };
  assert.equal(await preview(''), undefined);
  assert.equal((await preview('实际回复')).before, '');
  assert.equal((await preview('review')).hit, 'Review');
  assert.equal((await preview('books')).field, 'workspace');
  const result = await preview('换书券');
  assert.equal(result.field, 'message');
  assert.match(result.before, /^….*最新$/);
  assert.ok(result.before.length < 50);
  assert.equal(result.hit, '换书券');
  assert.equal(result.after, ' ＡＢＣ');
  assert.equal((await preview('abc')).hit, 'ＡＢＣ');
  host.active.set('one', { replay: { turnId: 'new', users: [chunk('live', '插话换书券')], updates: [], usageUpdates: [] } });
  assert.equal((await preview('换书券')).before, '插话');
  assert.equal(await preview(''), undefined);
});

test('search includes archived legacy bodies and current live text without modifying history',async t=>{
 const {DatabaseSync}=await import('node:sqlite');const {mkdir}=await import('node:fs/promises');
 const dir=await searchDirectory(t, 'cb-legacy-search-');const archiveId='legacy-'+ 'a'.repeat(24);
 await mkdir(join(dir,'legacy',archiveId),{recursive:true});const db=new DatabaseSync(join(dir,'legacy',archiveId,'sessions.db'));
 db.exec('CREATE TABLE sessions(id TEXT,session_type TEXT,name TEXT,working_dir TEXT,created_at TEXT,updated_at TEXT);CREATE TABLE messages(id INTEGER,message_id TEXT,session_id TEXT,role TEXT,content_json TEXT,created_timestamp INTEGER,metadata_json TEXT);');
 db.prepare('INSERT INTO sessions(id,session_type) VALUES(?,?)').run('old','user');db.prepare('INSERT INTO messages VALUES(?,?,?,?,?,?,?)').run(1,'m','old','user',JSON.stringify([{type:'text',text:'旧记录专属关键词'}]),1791950400,'{}');db.close();
 const store=await openStore(dir);const now=new Date().toISOString();
 await store.update(s=>{s.sessions=[{id:'legacy',type:'user',title:'Old',cwd:'',createdAt:now,updatedAt:now,archivedAt:now,updates:[],legacyHistory:{archiveId,sessionId:'old'}},{id:'live',type:'user',title:'Current',cwd:'',createdAt:now,updatedAt:now,updates:[]}];});
 const host=new Compat(store,{});host.active.set('live',{replay:{turnId:'t',users:[],usageUpdates:[],updates:[{sessionUpdate:'agent_message_chunk',messageId:'m',content:{type:'text',text:'实时'}},{sessionUpdate:'agent_message_chunk',messageId:'m',content:{type:'text',text:'正文'}}]}});
 const find=async(query,includeArchived=false)=>(await host.request('session/list',{_meta:{query,includeArchived}})).sessions.map(s=>s.sessionId);
 assert.deepEqual(await find('旧记录'),[]);assert.deepEqual(await find('旧记录',true),['legacy']);assert.deepEqual(await find('实时正文'),['live']);
 assert.deepEqual(store.readSession('live').updates,[]);
});

test('cached searches reuse only committed visible text and invalidate same-timestamp edits and deletes',async t=>{
 const store=await openStore(await searchDirectory(t, 'cb-search-cache-'));const now=new Date().toISOString();
 await store.update(s=>{s.sessions=[{id:'a',title:'record',cwd:'',type:'user',createdAt:now,updatedAt:now,updates:[{sessionUpdate:'user_message_chunk',messageId:'u',content:{type:'text',text:'ＡＢＣ 实收22'}},{sessionUpdate:'agent_thought_chunk',messageId:'t',content:{type:'text',text:'隐含干扰'}}]}];});
 let reads=0;const observed={...store,readSession(...args){reads++;return store.readSession(...args);}};const host=new Compat(observed,{});
 const find=async query=>(await host.request('session/list',{_meta:{query}})).sessions.map(s=>s.sessionId);
 assert.deepEqual(await find('abc'),['a']);assert.deepEqual(await find('实收22'),['a']);assert.deepEqual(await find('隐含干扰'),[]);assert.equal(reads,1);
 await store.updateSession('a',s=>{s.updates[0].content.text='修改后的正文';});assert.deepEqual(await find('实收22'),[]);assert.deepEqual(await find('修改后'),['a']);assert.equal(reads,2);
 await store.acceptSessionDeletion('a');assert.deepEqual(await find('修改后'),[]);assert.equal(host.history.searchCache.size,0);
});
