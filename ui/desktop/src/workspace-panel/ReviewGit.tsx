import { memo, useEffect, useState } from 'react';
import type { GitFileStat, GitRange, PanelReply, PanelScope } from './workspacePanelTypes';
import { useReviewText } from './ReviewRange';
import { FileChangeDiff } from '../components/codepro/CodeProFileChange';
import { openWorkspaceFile } from './workspaceFilePanel';

export function useGitComparison(
  scope: PanelScope,
  range: GitRange | undefined,
  revision: number,
  file?: GitFileStat
) {
  const [result, setResult] = useState<{ key: string; reply?: PanelReply; failed?: boolean }>();
  const key = JSON.stringify([scope, range, revision, file?.path, file?.previous]);
  useEffect(() => {
    if (!range) return;
    let canceled = false;
    window.electron
      .workspacePanel({
        action: 'review-git',
        scope,
        range,
        file: file?.path,
        previous: file?.previous,
      })
      .then(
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
  }, [scope, range, revision, key, file?.path, file?.previous]);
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
    file.untracked || file.binary ? undefined : range,
    revision,
    file
  );
  if (file.untracked || file.binary)
    return (
      <button
        className="m-3 hover:underline"
        onClick={() => openWorkspaceFile({ sessionId: scope.sessionId, filePath: file.path })}
      >
        {file.untracked
          ? t('New file · Open', '新文件 · 打开', '新檔案 · 開啟')
          : t('Binary file · Open', '二进制文件 · 打开', '二進位檔案 · 開啟')}
      </button>
    );
  const patch = result?.reply?.data;
  if (!patch)
    return (
      <p data-patch-loading={!result || undefined} className="p-3 text-text-secondary">
        {!result
          ? t('Loading…', '加载中…', '載入中…')
          : t(
              'Diff unavailable. Refresh to retry.',
              '暂无差异，请刷新重试',
              '暫無差異，請重新整理'
            )}
      </p>
    );
  const start = patch.indexOf('\n@@ ');
  return (
    <>
      <FileChangeDiff
        change={{
          ...file,
          diff: start < 0 ? patch : patch.slice(start + 1),
          diff_truncated: !!result.reply?.truncated,
        }}
      />
      {result.reply?.truncated && (
        <p className="p-2">{t('Diff shortened', '仅显示部分差异', '僅顯示部分差異')}</p>
      )}
    </>
  );
});
