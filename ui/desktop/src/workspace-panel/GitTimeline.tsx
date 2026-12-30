import { useMemo } from 'react';
import {
  ArrowUp,
  CloudCheck,
  GitCommitHorizontal,
  Undo2,
  ChevronRight,
  Files,
  ArrowLeft,
  FileCode2,
} from 'lucide-react';
import { GitPatch, ReviewLoading, useGitComparison } from './ReviewGit';
import { useReviewText } from './ReviewRange';
import type { PanelReply, PanelScope, GitRange } from './workspacePanelTypes';
import type { branchRelation } from './useGitOverview';

export type Revision = NonNullable<PanelReply['commits']>[number];

function commitDate(time: NonNullable<Revision['time']>, compact = false) {
  const date = new Date(time);
  return date.toLocaleDateString(undefined, {
    year: compact && date.getFullYear() === new Date().getFullYear() ? undefined : 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function details(item: Revision) {
  return [
    item.author,
    item.time && commitDate(item.time),
    item.id.slice(0, 7),
  ]
    .filter(Boolean)
    .join(' · ');
}

export function GitTimeline({
  data,
  relation,
  current,
  selected,
  total,
  folders = 0,
  truncated,
  blocked,
  onWork,
  onSelect,
  onUndo,
}: {
  data?: PanelReply | null;
  relation?: ReturnType<typeof branchRelation>;
  current: boolean;
  selected?: string;
  total: number;
  folders?: number;
  truncated: boolean;
  blocked: boolean;
  onWork: () => void;
  onSelect: (item: Revision) => void;
  onUndo: (commit: string, trigger: HTMLButtonElement) => void;
}) {
  const t = useReviewText();
  const items = data?.commits ?? [];
  // A push from another client can update GitHub before the tracking ref changes.
  const hasOutgoing = relation === 'ahead' || relation === 'diverged';
  const pending = new Set(hasOutgoing ? data?.outgoing : undefined);
  const isLocal = (item: Revision) => pending.has(item.id);
  const verified =
    relation === 'same' ||
    relation === 'behind' ||
    (hasOutgoing && !!data?.outgoing && data.outgoing.length <= 50);
  const groups = verified
    ? [
        {
          tone: 'out',
          icon: ArrowUp,
          title: t('To push', '待推送', '待推送'),
          items: items.filter(isLocal),
        },
        {
          tone: 'shared',
          icon: CloudCheck,
          title: t('On GitHub', '已同步到 GitHub', '已同步到 GitHub'),
          items: items.filter((i) => !isLocal(i)),
        },
      ]
    : [
        {
          tone: 'local',
          icon: GitCommitHorizontal,
          title: t('Commit history', '提交记录', '提交紀錄'),
          items,
        },
      ];
  return (
    <>
      {current && total > 0 && (
        <button className="wg-main wg-draft" onClick={onWork}>
          <Files size={16} />
          <span className="flex-1">
            {folders ? t(`Uncommitted changes · ${folders} new folders`, `未提交的修改 · 含 ${folders} 个新目录`, `未提交的修改 · 含 ${folders} 個新目錄`)
              : total + (truncated ? '+ ' : ' ') + t(
                  total === 1 ? 'uncommitted file' : 'uncommitted files',
                  '个文件未提交',
                  '個檔案未提交'
                )}
          </span>
          <ChevronRight size={14} />
        </button>
      )}
      {groups.map(
        ({ tone, icon: Icon, title, items: rows }) =>
          rows.length > 0 && (
            <section className={'wg-series wg-' + tone} key={tone}>
              <div className="wg-row wg-caption">
                <Icon size={15} />
                {title}
              </div>
              {rows.map((item) => (
                <div className="wg-row wg-entry" data-selected={selected === item.id} key={item.id}>
                  <button
                    className="wg-main"
                    title={item.subject}
                    aria-current={selected === item.id || undefined}
                    onClick={() => onSelect(item)}
                  >
                    <span className="min-w-0">
                      <span className="block truncate" dir="auto">
                        {item.subject}
                      </span>
                      <small className="wg-meta" title={details(item)}>
                        {item.author && <span className="truncate">{item.author}</span>}
                        {item.time && <span>{commitDate(item.time, true)}</span>}
                        <span className="ml-auto font-mono">{item.id.slice(0, 7)}</span>
                      </small>
                    </span>
                  </button>
                  {current && (
                    <button
                      className="wg-link wg-undo"
                      title={t('Revert commit', '撤销提交', '復原提交')}
                      aria-label={t('Revert', '撤销提交', '復原提交') + ' ' + item.id.slice(0, 7)}
                      disabled={blocked}
                      onClick={(e) => onUndo(item.id, e.currentTarget)}
                    >
                      <Undo2 size={14} />
                    </button>
                  )}
                </div>
              ))}
            </section>
          )
      )}
      {data && !items.length && (
        <div className="wg-clean">
          <GitCommitHorizontal size={22} aria-hidden />
          <span>{t('No commits', '还没有提交', '尚無提交')}</span>
        </div>
      )}
      {items.length === 50 && (
        <p className="wg-muted py-2">
          {t('Latest 50 commits', '仅显示最近 50 条提交', '僅顯示最近 50 筆提交')}
        </p>
      )}
    </>
  );
}

export function CommitDetail({
  hidden,
  scope,
  item,
  path,
  onPath,
  back,
}: {
  hidden?: boolean;
  scope: PanelScope;
  item: Revision;
  path?: string;
  onPath: (path: string) => void;
  back?: () => void;
}) {
  const t = useReviewText();
  const range = useMemo<GitRange>(() => ({ kind: 'commit', ref: item.id }), [item.id]);
  const result = useGitComparison(scope, range, 0);
  const files = result?.reply?.gitFiles;
  const active = files?.find((f) => f.path === path) ?? files?.[0];
  return (
    <section hidden={hidden} className="wg wg-detail" aria-label={t('Commit details', '变更详情', '變更詳情')}>
      {back && (
        <button className="wg-link wg-blue" onClick={back}>
          <ArrowLeft size={14} />
          {t('Back to timeline', '返回时间线', '返回時間線')}
        </button>
      )}
      <small>{details(item)}</small>
      <strong dir="auto">{item.subject}</strong>
      {!result ? (
        <ReviewLoading />
      ) : !files ? (
        <p role="alert">{t('Cannot read changes', '无法读取变更', '無法讀取變更')}</p>
      ) : !files.length ? (
        <p className="wg-muted">{t('No changes', '没有文件变更', '沒有檔案變更')}</p>
      ) : (
        <>
          <div className="wg-paths">
            {files.map((f) => (
              <button
                key={f.path}
                className="wg-main wg-file"
                aria-pressed={active === f}
                onClick={() => onPath(f.path)}
                title={f.path}
              >
                <FileCode2 size={15} />
                <span dir="auto" className="truncate flex-1">
                  {f.path}
                </span>
                {!f.binary && (
                  <>
                    <span className="wg-ok">+{f.added}</span>
                    <span className="wg-danger">−{f.removed}</span>
                  </>
                )}
              </button>
            ))}
          </div>
          {active && (
            <div className="wg-patch" key={active.path}>
              {active.binary ? (
                <p className="wg-muted">{t('Binary file', '二进制文件', '二進位檔案')}</p>
              ) : (
                <GitPatch scope={scope} range={range} file={active} revision={0} />
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
