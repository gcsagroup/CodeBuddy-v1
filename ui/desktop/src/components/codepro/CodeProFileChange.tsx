import { Suspense } from 'react';
import type { SyntaxHighlighterProps } from 'react-syntax-highlighter';
import renderToken from 'react-syntax-highlighter/dist/esm/create-element';
import { SyntaxHighlighter, workspaceCodeLanguage } from '../../workspace-panel/WorkspaceCodePreview';
import { structuredPatch } from 'diff';
import type { ToolRequestMessageContent, ToolResponseMessageContent } from '../../types/message';
import { parseToolAuditReceipt } from '../../acp/adapter/toolAudit';

export interface FileChangeReceipt {
  path: string;
  added: number;
  removed: number;
  diff: string;
  diff_truncated: boolean;
}

export function fileChangeReceipt(
  response?: ToolResponseMessageContent,
  request?: ToolRequestMessageContent
): FileChangeReceipt | undefined {
  const audit = parseToolAuditReceipt(response?.metadata?.toolAudit);
  const result = response?.toolResult;
  if (result?.status !== 'success' || !result.value || typeof result.value !== 'object') return;
  const receipt = result.value as Record<string, unknown>;
  if (receipt.isError === true) return;
  const raw = receipt.structuredContent ?? response?.metadata?.rawOutput;
  if (!raw || typeof raw !== 'object') return;
  const call = request?.toolCall.status === 'success' ? request.toolCall.value : request?.toolCall;
  if (
    request?.metadata?.extensionName === 'harness' &&
    call &&
    typeof call === 'object' &&
    'name' in call &&
    ['write', 'edit'].includes(String(call.name))
  ) {
    return nativeFileChange(
      raw as Record<string, unknown>,
      'arguments' in call ? call.arguments : undefined
    );
  }
  if (
    !audit ||
    audit.outcome !== 'success' ||
    !['platform', 'builtin'].includes(audit.extensionSource)
  )
    return;
  const change = (raw as Record<string, unknown>).file_change;
  if (!change || typeof change !== 'object') return;
  const entry = change as Record<string, unknown>;
  if (
    entry.schema_version !== 1 ||
    typeof entry.path !== 'string' ||
    typeof entry.added !== 'number' ||
    !Number.isSafeInteger(entry.added) ||
    entry.added < 0 ||
    typeof entry.removed !== 'number' ||
    !Number.isSafeInteger(entry.removed) ||
    entry.removed < 0 ||
    typeof entry.diff !== 'string' ||
    typeof entry.diff_truncated !== 'boolean'
  )
    return;
  return entry as unknown as FileChangeReceipt;
}

const nativeChanges = new WeakMap<object, { after: unknown; change?: FileChangeReceipt }>();
function nativeFileChange(
  raw: Record<string, unknown>,
  args?: unknown
): FileChangeReceipt | undefined {
  // A missing basis on an update can mean an existing large file. Only an
  // explicit create receipt permits treating the previous file as empty.
  const input = args && typeof args === 'object' ? (args as Record<string, unknown>) : {};
  const created = raw.operation === 'create';
  const before = created && (raw.before === null || raw.before === undefined) ? '' : raw.before;
  const after = typeof raw.after === 'string' ? raw.after : created ? input.content : undefined;
  // A cold create receipt can arrive before the complete invocation. Its cached
  // diff must follow that invocation's content when the request is filled in.
  const cached = nativeChanges.get(raw);
  if (cached && cached.after === after) return cached.change;
  nativeChanges.set(raw, { after });
  // Cold history stores exact replacement fragments, not whole-file snapshots.
  // Keep their diff positions unspecified rather than inventing source line numbers.
  if (typeof raw.path === 'string' && Array.isArray(raw.diffs) && raw.diffs.length > 0) {
    const lines: string[] = [];
    let added = 0,
      removed = 0;
    for (const diff of raw.diffs) {
      if (
        !diff ||
        typeof diff.oldText !== 'string' ||
        typeof diff.newText !== 'string' ||
        diff.oldText.length + diff.newText.length > 1_000_000
      )
        return;
      const patch = structuredPatch(raw.path, raw.path, diff.oldText, diff.newText, '', '', {
        context: 3,
        timeout: 40,
        maxEditLength: 20_000,
      });
      if (!patch) return;
      for (const hunk of patch.hunks) {
        lines.push('@@', ...hunk.lines);
        added += hunk.lines.filter((line) => line.startsWith('+')).length;
        removed += hunk.lines.filter((line) => line.startsWith('-')).length;
      }
    }
    const change = {
      path: raw.path,
      added,
      removed,
      diff: lines.slice(0, 400).join('\n'),
      diff_truncated: lines.length > 400,
    };
    nativeChanges.set(raw, { after, change });
    return change;
  }
  if (
    typeof raw.path !== 'string' ||
    typeof before !== 'string' ||
    typeof after !== 'string' ||
    raw.diffUnavailable === true ||
    before.length + after.length > 1_000_000
  )
    return;
  const patch = structuredPatch(raw.path, raw.path, before, after, '', '', {
    context: 3,
    timeout: 40,
    maxEditLength: 20_000,
  });
  if (!patch) return;
  const lines = patch.hunks.flatMap((hunk) => [
    `@@ -${hunk.oldStart},${hunk.oldLines} +${hunk.newStart},${hunk.newLines} @@`,
    ...hunk.lines,
  ]);
  const change: FileChangeReceipt = {
    path: raw.path,
    added: patch.hunks.reduce(
      (sum, hunk) => sum + hunk.lines.filter((line) => line.startsWith('+')).length,
      0
    ),
    removed: patch.hunks.reduce(
      (sum, hunk) => sum + hunk.lines.filter((line) => line.startsWith('-')).length,
      0
    ),
    diff: lines.slice(0, 400).join('\n'),
    diff_truncated: lines.length > 400,
  };
  nativeChanges.set(raw, { after, change });
  return change;
}

export function FileChangeCount({
  change,
}: {
  change: Pick<FileChangeReceipt, 'added' | 'removed'>;
}) {
  return (
    <span className="inline-flex shrink-0 gap-1.5 font-mono text-xs tabular-nums">
      <span className="text-green-700 dark:text-green-400">+{change.added}</span>
      <span className="text-red-600 dark:text-red-400">−{change.removed}</span>
    </span>
  );
}

export function FileChangeDiff({ change, viewportRef }: {
  change: FileChangeReceipt;
  viewportRef?: React.RefCallback<globalThis.HTMLPreElement>;
}) {
  let oldLine: number | undefined;
  let newLine: number | undefined;
  let fragment = false;
  const lines = change.diff.split('\n').map((text) => {
    // Unified diff headers carry real file positions, including separate hunks.
    const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(text);
    if (hunk) {
      fragment = false;
      oldLine = Number(hunk[1]);
      newLine = Number(hunk[2]);
      return { text, kind: 'meta', number: undefined };
    }
    if (text === '@@') {
      fragment = true;
      oldLine = undefined;
      newLine = undefined;
      return { text, kind: 'meta', number: undefined };
    }
    if (oldLine !== undefined && newLine !== undefined) {
      if (text.startsWith('-')) return { text, kind: 'removed', number: oldLine++ };
      if (text.startsWith('+')) return { text, kind: 'added', number: newLine++ };
      if (text.startsWith(' ')) {
        oldLine++;
        return { text, kind: 'context', number: newLine++ };
      }
    }
    return {
      text,
      kind:
        fragment && text.startsWith('+')
          ? 'added'
          : fragment && text.startsWith('-')
            ? 'removed'
            : 'meta',
      number: undefined,
    };
  });
  const language = workspaceCodeLanguage(change.path);
  const highlight = language !== 'text' && change.diff.length <= 100_000;
  const renderRows = (tokens?: React.ReactNode[]) => lines.map((line, index) => (
    <span key={index} data-diff-kind={line.kind} className="flex">
      <span className="min-w-[4ch] shrink-0 select-none pr-3 text-right opacity-60" aria-hidden="true">
        {line.number ?? ' '}
      </span>
      <span className="pr-2">
        {line.kind === 'meta' || !tokens?.[index] ? line.text || ' ' : (
          <>{line.text[0]}{tokens[index]}</>
        )}
      </span>
    </span>
  ));
  return (
    <pre ref={viewportRef} className="wb-review-diff overflow-auto whitespace-pre font-mono text-text-primary" style={{ fontSize: 'var(--code-font-size, 12px)', lineHeight: 1.65 }}>
      <code className="block min-w-max">
        {highlight ? (
          <Suspense fallback={renderRows()}>
            <SyntaxHighlighter
              language={language}
              PreTag="span"
              CodeTag="span"
              className="wb-code"
              style={{}}
              customStyle={{margin: 0, padding: 0, font: 'inherit', background: 'transparent'}}
              useInlineStyles={false}
              wrapLines
              renderer={({ rows, stylesheet, useInlineStyles }: Parameters<NonNullable<SyntaxHighlighterProps['renderer']>>[0]) =>
                renderRows(rows.map((node, index) =>
                  renderToken({ node, stylesheet, useInlineStyles, key: index })
                ))
              }
            >
              {lines.map(line => line.kind === 'meta' ? '' : line.text.slice(1)).join('\n')}
            </SyntaxHighlighter>
          </Suspense>
        ) : renderRows()}
        {change.diff_truncated && <span>…</span>}
      </code>
    </pre>
  );
}
