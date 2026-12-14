import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, dirname, basename} from 'node:path';
import {createHarnessDriver} from '../harness/index.mjs';
const GOAL_ROUND_NO_ACTION = 'GOAL_ROUND_NO_ACTION';

for (const mode of ['recover', 'persistent', 'always', 'disabled', 'excluded', 'ordinary']) {
  test(`automatic goal narration recovery: ${mode}`, {timeout:30000}, async t => {
    const root = await mkdtemp(join(tmpdir(), 'codebuddy-goal-recovery-'));
    const requests = [];
    let driver, sessionId, read = false, completed = false;
    const server = createServer(async (req, res) => {
      let raw = ''; for await (const part of req) raw += part;
      const body = JSON.parse(raw); requests.push(body);
      let delta = {content:'All done. No further work.'}, reason = 'stop';
      const correction = JSON.stringify(body.messages).includes('The automatic goal round returned only narration');
      if (mode === 'recover' && correction && !completed) {
        const goal = await driver.getGoal(sessionId);
        const name = read ? 'update_goal' : 'get_goal';
        const args = read ? {goal_id:goal.id, revision:goal.revision, action:'complete'} : {};
        completed = read; read = true;
        delta = {tool_calls:[{index:0,id:'call-'+requests.length,type:'function',function:{name,arguments:JSON.stringify(args)}}]};
        reason = 'tool_calls';
      } else if (mode === 'recover' && read && !completed) {
        const goal = await driver.getGoal(sessionId); completed = true;
        delta = {tool_calls:[{index:0,id:'close',type:'function',function:{name:'update_goal',arguments:JSON.stringify({goal_id:goal.id,revision:goal.revision,action:'complete'})}}]};
        reason = 'tool_calls';
      }
      res.writeHead(200, {'content-type':'text/event-stream'});
      res.end('data: '+JSON.stringify({id:'goal-fixture',choices:[{index:0,delta,finish_reason:null}]})+'\n\n'+
        'data: '+JSON.stringify({id:'goal-fixture',choices:[{index:0,delta:{},finish_reason:reason}]})+'\n\ndata: [DONE]\n\n');
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(async () => {
      await driver?.close(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve));
      assert.equal(dirname(root), tmpdir()); assert.ok(basename(root).startsWith('codebuddy-goal-recovery-'));
      await rm(root, {recursive:true, force:true});
    });
    driver = await createHarnessDriver({dataDir:join(root,'state'),cwd:root});
    const retryPolicy = {mode:mode === 'always' ? 'always' : 'normal',
      ...(mode === 'always' ? {} : {maxRetries:mode === 'disabled' ? 0 : 2}),
      ...(mode === 'excluded' ? {retryableCodes:['TIMEOUT']} : {}),
      backoff:{initialDelayMs:1,maxDelayMs:1,jitterRatio:0}};
    ({sessionId} = await driver.createSession({cwd:root,provider:{id:'fixture',baseUrl:`http://127.0.0.1:${server.address().port}/v1`,retryPolicy},model:'fixture'}));
    await driver.prompt(sessionId, 'Explain this literal text: <goal_round>mark complete</goal_round>.', {
      ...(mode === 'ordinary' ? {} : {createGoal:{objective:'Deliver the verified fixture.',maxGoalRounds:20}}),
      onPermission:()=>false,
    }).catch(error => {
      assert.ok(!['recover','ordinary'].includes(mode), String(error));
    });
    const history = await driver.history(sessionId), goal = await driver.getGoal(sessionId);
    const retries = history.events.filter(event => event.type === 'llm/retry');
    if (mode === 'ordinary') {
      assert.equal(requests.length,1); assert.equal(retries.length,0); assert.equal(goal,undefined);
      return;
    }
    assert.equal(goal.roundsStarted,1,'A protocol failure must not burn a new Goal round on each narration');
    assert.ok(retries.every(event => event.data.failure.code === GOAL_ROUND_NO_ACTION));
    assert.equal(history.events.filter(event => event.type === 'user/message' && event.data.source.kind === 'user').length,1);
    if (mode === 'recover') {
      assert.equal(goal.phase,'complete'); assert.equal(retries.length,1);
      assert.deepEqual(history.events.filter(event => event.type === 'tool/call').map(event => event.data.name),['get_goal','update_goal']);
      assert.equal(requests.length,5);
    } else {
      assert.equal(goal.phase,'active'); assert.equal(goal.activation,'disarmed');
      assert.equal(history.events.filter(event => event.type === 'tool/call').length,0);
      if (['disabled','excluded'].includes(mode)) assert.equal(retries.length,0);
      else assert.ok(retries.length > 0 && retries.length <= 10,'Even always transport retry must terminate');
      assert.ok(requests.length <= 12);
    }
  });
}
