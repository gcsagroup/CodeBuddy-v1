import { memo, useEffect, useState } from 'react';
import type { GitFileStat, GitRange, PanelReply, PanelScope } from './workspacePanelTypes';
import { useReviewText } from './ReviewRange';
import { FileChangeDiff } from '../components/codepro/CodeProFileChange';
import { openWorkspaceFile } from './workspaceFilePanel';
import { Skeleton } from '../components/ui/skeleton';

export function ReviewLoading({ patch = false }: { patch?: boolean }) {
  const t = useReviewText();
  const label = patch
    ? t('Loading diff', '正在读取文件差异', '正在讀取檔案差異')
    : t('Loading changes', '正在读取变更', '正在讀取變更');
  const widths = patch ? ['62%', '78%', '45%'] : ['63%', '78%', '52%', '71%', '59%', '42%'];
  return (
    <div role="status" aria-label={label} data-patch-loading={patch || undefined}
      className={patch ? 'wb-review-loading py-2' : 'wb-review-loading'}>
      {widths.map((width) => (
        <div key={width} aria-hidden="true" className={patch
          ? 'flex h-5 items-center gap-3 px-3'
          : 'flex h-10 items-center gap-2 border-b border-border-subtle px-3'}>
          <Skeleton className="size-3.5 shrink-0 rounded-sm motion-reduce:animate-none" />
          <Skeleton className="h-2.5 rounded-sm motion-reduce:animate-none" style={{ width }} />
          {!patch && <Skeleton className="ml-auto h-2.5 w-10 shrink-0 rounded-sm motion-reduce:animate-none" />}
        </div>
      ))}
    </div>
  );
}

export function useGitComparison(
  scope: PanelScope,
  range: GitRange | undefined,
  revision: number,
  { file, groupUntracked }: { file?: GitFileStat; groupUntracked?: boolean } = {}
) {
  const [result, setResult] = useState<{ key: string; reply?: PanelReply; failed?: boolean }>();
  const key = JSON.stringify([scope, range, revision, file?.path, file?.previous, file?.untracked, groupUntracked]);
  useEffect(() => {
    if (!range) return;
    let canceled = false;
    const request = file?.untracked
      ? window.electron.workspacePanel({ scope, action: 'read', path: file.path })
      : window.electron.workspacePanel({
        action: 'review-git',
        scope,
        range,
        file: file?.path,
        previous: file?.previous,
        groupUntracked,
      });
    request.then(
      (reply) => {
        if (!canceled) setResult({ key, reply });
      },
      () => {
        if (!canceled) setResult({ key, failed: true });
      }
    );
    return () => {
      canceled = true;
    };
  }, [scope, range, revision, key, file?.path, file?.previous, file?.untracked, groupUntracked]);
  return result?.key === key ? result : undefined;
}

export const GitPatch = memo(function GitPatch({
  scope,
  range,
  file,
  revision,
}: {
  scope: PanelScope;
  range: GitRange;
  file: GitFileStat;
  revision: number;
}) {
  const t = useReviewText();
  const result = useGitComparison(
    scope,
    file.binary ? undefined : range,
    revision,
    { file }
  );
  if (!file.binary && !result) return <ReviewLoading patch />;
  const doc = result?.reply?.document;
  if (file.binary || (file.untracked && (!doc || doc.binary || doc.media)))
    return (
      <button
        className="m-3 hover:underline"
        onClick={() => openWorkspaceFile({ sessionId: scope.sessionId, filePath: file.path })}
      >
        {!file.binary && !doc?.binary
          ? t('New file · Open', '新文件 · 打开', '新檔案 · 開啟')
          : t('Binary file · Open', '二进制文件 · 打开', '二進位檔案 · 開啟')}
      </button>
    );
  let patch = result?.reply?.data;
  let truncated = !!result?.reply?.truncated;
  if (file.untracked && doc) {
    if (!doc.content) return <p className="p-3 text-text-secondary">{t('Empty file', '空文件', '空檔案')}</p>;
    const lines = doc.content.slice(0, 131072).replace(/\r?\n$/, '').split(/\r?\n/, 1201);
    truncated = lines.length > 1200 || doc.content.length > 131072;
    const added = lines.slice(0, 1200);
    patch = `@@ -0,0 +1,${added.length} @@\n` + added.map(line => '+' + line).join('\n');
  }
  if (!patch)
    return (
      <p className="p-3 text-text-secondary">
        {t('Diff unavailable. Refresh to retry.', '暂无差异，请刷新重试', '暫無差異，請重新整理')}
      </p>
    );
  const start = patch.indexOf('\n@@ ');
  return (
    <>
      <FileChangeDiff
        change={{
          ...file,
          diff: start < 0 ? patch : patch.slice(start + 1),
          diff_truncated: truncated,
        }}
      />
      {truncated && (
        <p className="p-2">{t('Diff shortened', '仅显示部分差异', '僅顯示部分差異')}</p>
      )}
    </>
  );
});
