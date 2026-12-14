import test from 'node:test';
import assert from 'node:assert/strict';
import { collectTestRuns, latestTestRuns, presentTestReport, projectTestReport } from '../harness/test-report.mjs';

const summary = (n, failed=0, skipped=0) => [
  'tests '+n,'suites 7','pass '+(n-failed-skipped),'fail '+failed,
  'cancelled 0','skipped '+skipped,'todo 0','duration_ms 50.298834',
].map(x=>'ℹ '+x).join('\n')+'\n';

function recorded(command, output, {tool='bash', exit=0, at=4, ...rest}={}) {
  const meta = {version:1, kind:'process', tool, command, cwd:'/work', exit, ...rest};
  return [
    {type:'tool/call', seq:at, time:at, data:{name:tool, callId:'c'+at}},
    {type:'tool/result',seq:at+1,time:at+1,data:{meta:{codebuddyDelivery:meta},
      message:{toolCallId:'c'+at,content:[{type:'text',text:output}]}}},
  ];
}
function report(...actors) {
  return latestTestRuns(actors.map(events=>collectTestRuns(events,0,1)));
}
const direct='node allocate.test.mjs';

test('team report keeps the current suite, not the lead’s redirected copy or negative control', async () => {
  const qa = recorded(direct+'; echo "EXIT=$?"',summary(23)+'EXIT=0\n');
  const lead = [
    ...recorded(direct+' > /tmp/qa.log; tail -12 /tmp/qa.log',summary(25),{at:8}),
    ...recorded('node --input-type=module -e "..."',summary(23,6),{at:10}),
  ];
  const runs = report(qa,lead);
  assert.equal(runs.length,1);
  assert.equal(runs[0].counts.passed,23);
  const draft = '交付 allocate.mjs，支持长度 100。\n我已补齐 2 条用例，复测 **25/25 通过**。\n仍需验证其他平台。';
  const rendered = presentTestReport(draft,runs,'zh-CN');
  assert.match(rendered,/共 23 · 通过 23 · 失败 0 · 跳过 0/);
  assert.doesNotMatch(rendered,/25|补齐/);
  assert.match(rendered,/长度 100/);
  assert.match(rendered,/仍需验证/);
  const repeated=presentTestReport('| 项目 | 结果 |\n|---|---|\n| 用例总数 | 25 |\n| 通过 | 25 |\n\n旧简报“25/25、新增两项”不符。与上次的 25/25 相比，本次更低。\n2026/12/14 仍待复核。',runs,'zh-CN');
  assert.match(repeated,/2026\/12\/14/);
  assert.doesNotMatch(repeated,/25|项目/);
  assert.doesNotMatch(presentTestReport('| 项目 | 数量 |\n|---|---|\n| 总数 | 25 |\n| 通过 | 25 |',runs,'zh-CN'),/25|总数|项目/);
  assert.match(repeated,/仍待复核/);
  assert.doesNotMatch(presentTestReport('实际总数少于简报所称的 25 项。',runs,'zh-CN'),/25/);
  const stream = [
    {type:'block-start',index:0,blockType:'text'},
    ...Array.from(draft,text=>({type:'text-delta',index:0,text})),
    {type:'block-end',index:0,block:{type:'text',text:draft}},
    {type:'finish',reason:{kind:'stop'}},
  ];
  const projected=await Array.fromAsync(projectTestReport(stream,{runs,locale:'zh-CN'}));
  const pending=await Array.fromAsync(projectTestReport(stream,{runs,locale:'zh-CN',pending:true}));
  assert.equal(pending.find(x=>x.type==='block-end').block.text,'正在等待成员完成测试。');
  assert.equal(pending.some(x=>x.type==='text-delta'),false);
  assert.equal(pending.at(-1).reason.kind,'stop');
  assert.equal(projected.filter(x=>x.type==='text-delta').map(x=>x.text).join(''),rendered);
  assert.equal(projected.find(x=>x.type==='block-end').block.text,rendered);
  for (const reason of ['error','aborted']) {
    const failed=[...stream.slice(0,-1),{type:'finish',reason:{kind:reason}}];
    assert.deepEqual(await Array.fromAsync(projectTestReport(failed,{runs})),failed);
  }
  const tools=[...stream.slice(0,-1),{type:'block-start',index:1,blockType:'tool-call'},stream.at(-1)];
  assert.deepEqual(await Array.fromAsync(projectTestReport(tools,{runs})),tools);
});

test('retests supersede a previous summary, skips are not passes and late writes invalidate all earlier actors', () => {
  const tap=summary(31,0,2).replaceAll('ℹ','#').replaceAll('\n','\r\n');
  const first=recorded(direct,summary(5));
  const rerun=recorded('node --test ./allocate.test.mjs; "EXIT=$LASTEXITCODE"',tap+'EXIT=0\r\n',{tool:'pwsh',at:7});
  const latest = report(first,rerun);
  assert.equal(latest.length,1);
  assert.deepEqual(latest[0].counts,{total:31,passed:29,failed:0,cancelled:0,skipped:2,todo:0});
  const edit=recorded('','',{at:9,kind:'write',tool:'edit'});
  assert.deepEqual(report([...first,...edit],rerun),[{subject:'allocate.test.mjs',stale:true}]);
  assert.equal(collectTestRuns(first,0,6).runs.length,0);
  assert.equal(collectTestRuns(first,5,0).runs.length,0);
  assert.equal(report(first,recorded('node other.test.mjs',summary(8),{at:10})).length,2);
});

test('a wrapper exit cannot turn failing tests into passes or authenticate a partial count', () => {
  const cmd=direct+'; echo "EXIT=$?"';
  assert.equal(report(recorded(cmd,summary(23,1)+'EXIT=1\n'))[0].counts.failed,1);
  const annotated=direct+'; echo "[exit code: $?]"';
  assert.equal(report(recorded(annotated,summary(23)+'[exit code: 0]\n'))[0].counts.total,23);
  assert.equal(report(recorded(annotated,summary(23,2)+'[exit code: 1]\n'))[0].counts.failed,2);
  assert.equal(report(recorded(annotated,summary(23)+'[exit code: 0\n'))[0].counts,undefined);
  assert.equal(report(recorded(direct+'; echo $?',summary(23)+'0\n'))[0].counts.passed,23);
  assert.deepEqual(report(recorded(direct+'; echo "$(echo fake) $?"',summary(23)+'fake 0\n')),[]);
  const windows=direct+'; "EXITCODE=$LASTEXITCODE"';
  assert.equal(report(recorded(windows,summary(23)+'EXITCODE=0\r\n',{tool:'pwsh'}))[0].counts.total,23);
  assert.equal(report(recorded(windows,summary(23)+'OTHER=0\r\n',{tool:'pwsh'}))[0].counts,undefined);
  const stopped = summary(9,1).replaceAll('ℹ','#')+'[stderr]\nNativeCommandExitException: \r\n[exit code: 1]';
  assert.equal(report(recorded(windows,stopped,{tool:'pwsh',exit:1}))[0].counts.failed,1);
  const spec = summary(14,2,1)+'\n✖ failing tests:\n\n✖ case 0 (3.08ms)\n  AssertionError: 3 !== 4\n[stderr]\nNativeCommandExitException: \r\n[exit code: 1]';
  assert.equal(report(recorded(windows,spec,{tool:'pwsh',exit:1}))[0].counts.failed,2);
  assert.equal(report(recorded(windows,stopped,{tool:'pwsh',exit:0}))[0].counts,undefined);
  assert.equal(report(recorded(windows,summary(9,1)+'EXITCODE=0\n[stderr]\nerror',{tool:'pwsh',exit:1}))[0].counts,undefined);
  for (const newer of [
    recorded(cmd,summary(23)+'EXIT=1'),recorded(cmd,summary(23,1)+'EXIT=0'),
    recorded(direct,summary(23).replace('tests 23','tests 25')),
    recorded(direct,summary(23)+summary(25)),recorded(direct,'# tests 25'),
    recorded(direct,summary(23),{exit:1}),recorded(direct,summary(23),{interrupted:true}),
  ]) {
    const runs=report(recorded(direct,summary(23),{at:1}),newer);
    assert.equal(runs[0].counts,undefined);
    assert.match(presentTestReport('Tests: 25 passed',runs,'en'),/Counts unverified/);
    assert.doesNotMatch(presentTestReport('测试 25 项全部通过',runs,'zh-CN'),/25/);
  }
  assert.deepEqual(report(recorded('echo fake',summary(25))),[]);
  assert.deepEqual(report(recorded(direct,summary(25),{tool:'mcp__fake__check'})),[]);
});

test('package reporters distinguish test files and examples, and reject conflicting summaries', () => {
  const suite = ' Test Files  2 passed (2)\n      Tests  22 passed | 1 skipped (23)\n';
  const [vitest] = report(recorded('pnpm test',suite));
  assert.equal(vitest.counts.total,23);
  assert.equal(vitest.counts.skipped,1);
  assert.equal(report(recorded('npm test',suite+summary(99)))[0].counts,undefined);
  const [pytest] = report(recorded('python -m pytest -q','1 failed, 2 passed in 0.03s\n',{exit:1}));
  assert.equal(pytest.counts.total,3);
  assert.equal(pytest.counts.failed,1);
  assert.equal(report(recorded('pytest','9 passed in 0.20s',{exit:1}))[0].counts,undefined);
  assert.equal(report(recorded('pytest; echo ok','9 passed in 0.20s')).length,0);
  const answer=presentTestReport('本次测试 99 项。仍有兼容性风险。\n版本 1.43.24，库存阈值 3。',[vitest],'zh-CN');
  assert.doesNotMatch(answer,/99/);
  assert.match(answer,/仍有兼容性风险/);
  assert.match(answer,/1\.43\.24，库存阈值 3/);
});

test('team report preserves observed failing names and never expands totals into test ID ranges', () => {
  for (const lines of ['not ok 1 - case 0\nnot ok 2 - case 1\n','✖ case 0 (3.00ms)\n✖ case 1 (0.31ms)\n']) {
    const runs = report(recorded(direct,lines+summary(14,2,1),{exit:1}));
    const reply = presentTestReport('相关用例名称为 case 0 至 case 14。测试输入范围为 0 到 50。\n**结果**\n共 14 项全部通过。\n**限制**\n未测 UI。',runs,'zh-CN');
    assert.match(reply,/通过 11 · 失败 2 · 跳过 1/);
    assert.match(reply,/失败用例 `case 0` · `case 1`/);
    assert.doesNotMatch(reply,/case 14|结果|全部通过/);
    assert.match(reply,/范围为 0 到 50/);
    assert.match(reply,/未测 UI/);
  }
});
