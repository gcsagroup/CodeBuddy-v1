// Presentation only. Never use a reporter's text as a permission, native
// process status, retry instruction or evidence that a goal is complete.
const nodeCommand = /^node(?:\.exe)?(?:\s+--test)?(?:\s+--test-reporter[= ](?:spec|tap))?(?:\s+((?:\.?[\\/])?[\p{L}\p{N}_./\\-]+\.[cm]?[jt]s))?$/u;
const nodeFooter = /^(?:ℹ|#) tests (\d+)\n(?:ℹ|#) suites (\d+)\n(?:ℹ|#) pass (\d+)\n(?:ℹ|#) fail (\d+)\n(?:ℹ|#) cancelled (\d+)\n(?:ℹ|#) skipped (\d+)\n(?:ℹ|#) todo (\d+)\n(?:ℹ|#) duration_ms \d+(?:\.\d+)?[ \t]*$/gm;

const packageTest = /^(?:(?:corepack )?(?:npm|pnpm|yarn)(?: run)? test|(?:(?:npx|pnpm exec) )?vitest(?: run)?|(?:python3? -m )?pytest)(?: [\w./*=:-]+)*$/;
const vitestFooter = /^\s*Tests +((?:\d+ (?:failed|passed|skipped|todo)(?: \| )?)+) +\((\d+)\)[ \t]*$/gm;
const pytestFooter = /^(?:=+ )?((?:\d+ (?:failed|passed|skipped)(?:, )?)+) in [\d.]+s(?: =+)?[ \t]*$/gm;

function runnerCounts(output) {
  const node = [...output.matchAll(nodeFooter)];
  const others = [...output.matchAll(vitestFooter), ...output.matchAll(pytestFooter)];
  if (node.length + others.length !== 1) return;
  if (node.length) {
    const [total, , passed, failed, cancelled, skipped, todo] = node[0].slice(1).map(Number);
    return {total, passed, failed, cancelled, skipped, todo};
  }
  const counts = {passed:0, failed:0, cancelled:0, skipped:0, todo:0};
  const seen = new Set();
  for (const [,n,key] of others[0][1].matchAll(/(\d+) (failed|passed|skipped|todo)/g)) {
    if (seen.has(key)) return;
    seen.add(key);
    counts[key] = Number(n);
  }
  const total = others[0][2] === undefined ? counts.passed + counts.failed + counts.skipped : Number(others[0][2]);
  return {total, ...counts};
}

// A literal label may surround the status on either side. Permit a
// quoted string or one bare word, never a second expansion or command.
function exitLabel(command, shell) {
  const match = shell === 'bash'
    ? /;\s*echo\s+(?:"([^"$\x60\\\r\n]{0,80})\$\?([^"$\x60\\\r\n]{0,80})"|([\w:=.-]{0,80})\$\?)$/.exec(command)
    : /;\s*(?:(?:echo|Write-Host|Write-Output)\s+)?(?:"([^"$\x60\\\r\n]{0,80})\$LASTEXITCODE(?!\w)([^"$\x60\\\r\n]{0,80})"|\$LASTEXITCODE)$/i.exec(command);
  if (!match) return;
  return {index:match.index, prefix:match[1] ?? match[3] ?? '', suffix:match[2]?.trimEnd() ?? ''};
}

function testRun(command, receipt, text) {
  // Recognize direct invocations only. A pipeline, a log dump or a
  // mutation script can have an entirely different exit and test subject.
  // The label is caller-selected. Match the shell variable and compare
  // the *same* literal prefix at the end of this command's actual output.
  const invocation = command.trim();
  const suffix = exitLabel(invocation, receipt.tool);
  const direct = suffix ? invocation.slice(0,suffix.index).trimEnd() : invocation;
  const match = nodeCommand.exec(direct);
  const suite = packageTest.test(direct) || /^node(?:\.exe)?\s+--test(?: [\w./*=:-]+)*$/.test(direct);
  if (!suite && !match?.[1]) return;
  const output = text.replaceAll('\r\n','\n').replace(/\x1b\[[\d;]*m/g,'');
  const counts = runnerCounts(output);
  if (!counts && !suite && !/(?:^|[ ./\\_-])(?:test|spec)\.[cm]?[jt]s$/i.test(direct)) return;
  const run = { subject: match?.[1]?.replaceAll('\\','/').replace(/^\.\//,'') ?? direct };
  if (!counts || !Number.isInteger(receipt.exit) || receipt.interrupted || receipt.timedOut ||
      receipt.runnerFailed || receipt.denied || receipt.signal) return run;
  const {total, passed, failed, cancelled, skipped, todo} = counts;
  if (!Object.values(counts).every(Number.isSafeInteger) || total !== passed + failed + cancelled + skipped + todo) return run;
  let status = receipt.exit;
  if (suffix) {
    const stdout = output.split('\n[stderr]\n',1)[0].trimEnd();
    const last = stdout.split('\n').at(-1);
    // PowerShell can stop at a failed native command before the label
    // runs. Its nonzero process receipt then stands on its own. A spec
    // reporter can put arbitrary failure diagnostics after the totals.
    const value = last.slice(suffix.prefix.length, last.length - suffix.suffix.length);
    if (last.startsWith(suffix.prefix) && last.endsWith(suffix.suffix) && /^\d+$/.test(value)) {
      status = Number(value);
      if (receipt.exit !== 0 && status !== receipt.exit) return run;
    } else if (receipt.tool !== 'pwsh' || receipt.exit <= 0 ||
        !output.includes('\n[stderr]\nNativeCommandExitException:')) return run;
  }
  if (!Number.isSafeInteger(status) || (failed || cancelled ? status === 0 : status !== 0 || receipt.exit !== 0)) return run;
  const footerStart = failed ? output.search(nodeFooter) : -1;
  if (footerStart >= 0) {
    // Use the reporter's failure lines, never a range inferred from the
    // count. Nested suites and repeated failure details can add extra lines.
    const listing = output.slice(0, footerStart);
    const names = [...listing.matchAll(/^[ \t]*(?:not ok \d+ - (.+)|✖ (.+) \([\d.]+ms\))[ \t]*$/gm)]
      .map(match => (match[1] ?? match[2]).trim());
    if (names.length === failed && names.every(name => name && name.length <= 120 && !/[\x00-\x1f\x60]/.test(name))) {
      run.failures = names.slice(0,3);
    }
  }
  return { ...run, counts };
}

// Use only owned, committed events from this input. An older success never
// replaces a later incomplete run. Keep separate suites separate.
export function collectTestRuns(events, inherited, since) {
  const calls = new Map(), runs = [];
  let lastWrite = -Infinity;
  for (let i = events.length - 1; i >= 0; i--) {
    const {seq, time, type, data} = events[i];
    if (seq < inherited) break;
    if (time < since) continue;
    if (type === 'tool/result') {
      const meta = data.meta?.codebuddyDelivery;
      if (meta?.version !== 1 || data.message.isError) continue;
      if (meta.kind === 'write') lastWrite = Math.max(lastWrite,time);
      if (meta.kind === 'process' && ['pwsh','bash'].includes(meta.tool) && typeof meta.command === 'string')
        calls.set(data.message.toolCallId, { time, meta, text:data.message.content?.[0]?.text ?? '' });
    }
    if (type !== 'tool/call') continue;
    const result = calls.get(data.callId);
    if (!result || result.meta.tool !== data.name) continue;
    const run = testRun(result.meta.command, result.meta, result.text);
    if (run) runs.push({...run, cwd:result.meta.cwd, started:time, time:result.time});
  }
  return {runs,lastWrite};
}

export function latestTestRuns(observations) {
  const lastWrite = Math.max(...observations.map(o => o.lastWrite));
  const latest = new Map();
  for (const run of observations.flatMap(o=>o.runs).sort((a,b)=>b.time-a.time)) {
    const key = JSON.stringify([run.cwd, run.subject]);
    if (latest.has(key)) continue;
    const stale = run.started <= lastWrite;
    latest.set(key, { subject:run.subject, ...(stale ? {stale} : {counts:run.counts, failures:run.failures}) });
  }
  return [...latest.values()];
}

function renderCounts(runs, locale) {
  const traditional = /^zh-(TW|HK|Hant)/i.test(locale);
  const english = locale && !/^zh/i.test(locale);
  return runs.map(({subject, stale, counts:n, failures}) => {
    const title = english ? 'Test output' : traditional ? '測試輸出' : '测试输出';
    const name = subject.startsWith('/') ? subject.split('/').at(-1) : subject;
    const detail = !n ? (english ? (stale ? 'Files changed. Counts unverified.' : 'Counts unverified.')
      : traditional ? (stale ? '檔案有變更，數量未核實。' : '數量未核實。')
      : stale ? '文件有变更，数量未核实。' : '数量未核实。')
      : english ? 'Total '+n.total+' · Passed '+n.passed+' · Failed '+n.failed+' · Skipped '+n.skipped+' · Cancelled '+n.cancelled+' · Todo '+n.todo
      : '共 '+n.total+' · 通过 '+n.passed+' · 失败 '+n.failed+' · 跳过 '+n.skipped+' · 取消 '+n.cancelled+' · 待办 '+n.todo;
    const failed = failures?.length ? '\n\n' + (english ? 'Failed cases' : traditional ? '失敗用例' : '失败用例') +
      ' ' + failures.map(value=>'\x60'+value+'\x60').join(' · ') + (failures.length<n.failed ? ' …' : '') : '';
    return '**'+title+'** '+ '\x60'+name+'\x60 '+(traditional ? detail.replace('通过','通過').replace('失败','失敗').replace('跳过','跳過').replace('待办','待辦') : detail) + failed;
  }).join('\n\n');
}

// The host owns quantitative test labels in the team report. Drop duplicate
// model-rendered count clauses, including additions and ratios. Never compare
// general numbers (versions, thresholds, issue IDs) with the reported totals.
const quantity = String.raw`(?:\d{1,12}(?:,\d{3}){0,4}|[零一二两兩三四五六七八九十百千万萬]{1,12})`;
const label = String.raw`(?:测试|測試|用例|案例|通[过過]|失[败敗]|跳[过過]|取消|待[办辦]|断言|斷言|tests?|cases?|passed|failed|skipped|cancelled|pass|fail|todo)`;
const formattedCount = new RegExp([
  String.raw`^\s*\|\s*(?:总数|總數|总计|總計|合计|合計|total)\s*\|\s*` + quantity + String.raw`\s*\|`,
  String.raw`(?:简报|簡報|报告|報告|总数|總數|测试|測試|用例|通過|通过|失敗|失败|跳过|跳過)[^。！？\n]{0,80}?` + quantity + String.raw`\s*(?:项|項|条|條)`,
  String.raw`(?:用例|案例|测试|測試|test cases?|tests?)\s*(?:名[称稱]?|[编編][号號]|序[号號]|names?|ids?|numbers?)\s*[^\d。！？\n]{0,80}\d+\s*(?:至|到|through|to\b|[-–—~])\s*[^\d。！？\n]{0,60}\d+`,
  quantity + String.raw`\s*(?:项|項|条|條|个|個|组|組)?\s*` + label,
  label + String.raw`[\s:=：|]*(?:共|共计|总计|合计|總計|合計|总数|總數|数量|數量|count|total)?[\s:=：|]*` + quantity,
  String.raw`(?:新增|补齐|補齊|新增了|追加|added)\s*` + quantity + String.raw`\s*(?:条|條|项|項|个|個)(?=\s*[,，。：:;；]|$)`,
  String.raw`(?:^|[^\d/.])\d+\s*/\s*\d+(?![\d/]|[.]\d)`,
  String.raw`(?:共|总计|總計|合计|合計)\s*` + quantity + String.raw`\s*(?:项|項|条|條|个|個)\s*(?:全|均)`,
].join('|'), 'iu');

export function presentTestReport(text, runs, locale) {
  const lines = text.split('\n');
  const result = [];
  let fence;
  for (const line of lines) {
    const marker = /^\s*(\x60{3,}|~{3,})/.exec(line)?.[1];
    if (marker) fence = !fence ? marker : marker === fence ? undefined : fence;
    if (marker || fence) { result.push(line); continue; }
    // Keep other statements on the same line, especially risk disclosures.
    const kept = line.split(/(?<=[。！？；;])|(?<=\.)\s+/u).filter(sentence =>
      !formattedCount.test(sentence.normalize('NFKC').replace(/[*_\x60~]/g,'')));
    if (kept.length) result.push(kept.join(' ').trimEnd());
  }
  const narrative = result.join('\n')
    .replace(/^\s*\|[^\n]+\|\n\|[ :|-]+\|(?=\n(?!\|)|$)/gm,'')
    .replace(/^\*\*[^*\n]+\*\*[ \t]*\n+(?=\*\*[^*\n]+\*\*[ \t]*(?:\n|$))/gm,'')
    .replace(/\n{3,}/g,'\n\n').trim();
  return [renderCounts(runs,locale),narrative].filter(Boolean).join('\n\n');
}

// Hold only the lead's candidate text. Once settled, stream and commit
// the same report even when a number spans multiple provider deltas.
export async function* projectTestReport(stream, report) {
  const held = [];
  let tool = false;
  for await (const chunk of stream) {
    if (chunk.type === 'tool-call-delta' || (chunk.type === 'block-start' && chunk.blockType === 'tool-call') ||
        (chunk.type === 'block-end' && chunk.block.type === 'tool-call')) {
      tool = true;
      yield* held.splice(0);
    }
    if (tool || (!held.length && chunk.type !== 'text-delta' &&
        !(chunk.type === 'block-end' && chunk.block.type === 'text'))) {
      yield chunk;
      continue;
    }
    if (chunk.type !== 'finish') {
      held.push(chunk);
      continue;
    }
    const texts = held.filter(c=>c.type==='block-end' && c.block.type==='text');
    if (chunk.reason.kind !== 'stop' || !texts.length || !texts.some(c=>c.block.text.trim())) {
      yield* held;
    } else {
      const rendered = report.pending
        ? (report.locale && !/^zh/i.test(report.locale) ? 'Waiting for the testing member to finish.'
          : /^zh-(TW|HK|Hant)/i.test(report.locale) ? '正在等待成員完成測試。' : '正在等待成员完成测试。')
        : presentTestReport(texts.map(c=>c.block.text).join(''), report.runs, report.locale);
      for (const item of held) {
        if (item.type === 'text-delta') continue;
        if (item.type !== 'block-end' || item.block.type !== 'text') { yield item; continue; }
        const text = item === texts[0] ? rendered : '';
        // The desktop already shows live member activity. Keep the synthetic
        // wait in the native block for continuation and nonempty validation,
        // without appending another chat message to the desktop transcript.
        if (text && !report.pending) yield {type:'text-delta', index:item.index, text};
        yield {...item,block:{...item.block,text}};
      }
    }
    held.length = 0;
    yield chunk;
  }
  yield* held;
}
