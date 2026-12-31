import { GitFileRows } from './GitFileRows';
import { workspaceScope } from '../acp/chatSessionStore';
import { ReviewRange, useReviewText } from './ReviewRange';
import { GitPatch, isProseFile, ReviewLoading, useGitComparison } from './ReviewGit';
import type { GitFileStat } from './workspacePanelTypes';
import type { ConversationChangeFile } from '../components/codepro/conversationChanges';
import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  FileCode2,
  FileText,
  FilePlus2,
  Info,
  MoreHorizontal,
  RefreshCw,
  ArrowDownAZ,
  WrapText,
  ChevronsDownUp,
  ChevronsUpDown,
  ListTree,
} from 'lucide-react';
import type { ChangeReview } from './workspacePanelStore';
import { defineMessages, useIntl } from '../i18n';
import type { Message } from '../types/message';
import {
  collectConversationChanges,
  displayChangePath,
  fileIdentity,
} from '../components/codepro/conversationChanges';
import {
  FileChangeCount,
  FileChangeDiff,
  type FileChangeReceipt,
} from '../components/codepro/CodeProFileChange';
import { openConversationChange } from './conversationChangePanel';
import { openWorkspaceFile } from './workspaceFilePanel';
import { useConversationChangeMessages } from './WorkspaceSubagents';

export const changeMessages = defineMessages({
  viewChanges: { id: 'conversationFiles.viewChanges', defaultMessage: 'View changes' },
  title: { id: 'workspaceChanges.title', defaultMessage: 'Changes' },
  turn: { id: 'workspaceChanges.turn', defaultMessage: 'Turn {number}' },
  unassigned: { id: 'workspaceChanges.unassigned', defaultMessage: 'Earlier records' },
  all: { id: 'workspaceChanges.all', defaultMessage: 'All turns' },
  total: {
    id: 'workspaceChanges.total',
    defaultMessage: '{files} files across {turns} turns',
  },
  coverage: {
    id: 'workspaceChanges.coverage',
    defaultMessage:
      'Totals count recorded file edits. Command, external tool and child-agent edits may not be included.',
  },
  empty: { id: 'workspaceChanges.empty', defaultMessage: 'No recorded file changes yet.' },
  unavailable: {
    id: 'workspaceChanges.unavailable',
    defaultMessage: 'A file modification was recorded, but its historical diff is unavailable.',
  },
  operationUnavailable: {
    id: 'workspaceChanges.operationUnavailable',
    defaultMessage: 'No historical diff was returned for this operation.',
  },
  missing: {
    id: 'workspaceChanges.missing',
    defaultMessage: 'This change is no longer present in the conversation records.',
  },
  operation: { id: 'workspaceChanges.operation', defaultMessage: 'Edit {number}' },
  truncated: {
    id: 'workspaceChanges.truncated',
    defaultMessage: 'This long diff has been shortened.',
  },
  partial: {
    id: 'workspaceChanges.partial',
    defaultMessage: 'Some recorded edits have no historical diff. Line totals are partial.',
  },
});

const ReviewDiff = memo(function ReviewDiff({
  change,
  id,
  review,
}: {
  change: FileChangeReceipt;
  id: string;
  review?: ChangeReview;
}) {
  const viewport = useCallback(
    (node: globalThis.HTMLPreElement | null) => {
      if (!node || !review) return undefined;
      node.scrollLeft = review.horizontal?.get(id) ?? 0;
      const remember = () => {
        (review.horizontal ??= new Map()).set(id, node.scrollLeft);
      };
      node.addEventListener('scroll', remember);
      return () => node.removeEventListener('scroll', remember);
    },
    [id, review]
  );
  return <FileChangeDiff change={change} viewportRef={viewport} />;
});

const codeIcon = <FileCode2 size={15} className="shrink-0 text-text-secondary" />;
const textIcon = <FileText size={15} className="shrink-0 text-text-secondary" />;
const openIcon = <FilePlus2 size={14} />;
const moreIcon = <MoreHorizontal size={15} />;

const ChangeHeader = memo(function ChangeHeader({
  entry,
  fileKey,
  open,
  onToggle,
  workspaceRoot,
  sessionId,
}: {
  entry: ConversationChangeFile | GitFileStat;
  fileKey: string;
  open: boolean;
  onToggle: (key: string, open: boolean) => void;
  workspaceRoot?: string;
  sessionId: string;
}) {
  const t = useReviewText();
  const gitFile = 'changes' in entry ? undefined : entry;
  const display = displayChangePath(entry.path, workspaceRoot);
  const file = display.split(/[\\/]/).pop() || display;
  const code = /\.(tsx?|jsx?|py|rs|go|css|html|json)$/i.test(file);
  return (
    <div className="sticky top-0 z-10 flex items-center gap-1 bg-background-primary px-2 hover:bg-background-secondary">
      <button
        type="button"
        aria-expanded={open}
        className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 py-2 text-left"
        title={entry.path}
        onContextMenu={(event) => {
          event.preventDefault();
          event.stopPropagation();
          openWorkspaceFile({
            sessionId,
            filePath: entry.path,
            action: 'file-menu',
          });
        }}
        onClick={(event) => {
          const row = event.currentTarget.parentElement;
          const node = row?.closest('[data-review-viewport]');
          if (open && row && node) {
            // A sticky header can be far below the start of its diff.
            const offset = row.getBoundingClientRect().top - node.getBoundingClientRect().top;
            if (offset < 0) node.scrollTop += offset;
          }
          onToggle(fileKey, !open);
        }}
      >
        {code ? codeIcon : textIcon}
        <span dir="rtl" className="min-w-0 flex-1 truncate text-left">
          <bdi dir="ltr">
            <span className="text-text-secondary">
              {gitFile?.previous && gitFile.previous + ' → '}
              {display.slice(0, -file.length)}
            </span>
            {file}
          </bdi>
        </span>
        {'deleted' in entry && entry.deleted === true && (
          <span className="text-xs text-text-secondary">{t('Staged deletion', '已暂存删除', '已暫存刪除')}</span>
        )}
        {gitFile?.untracked ? (
          <span className="text-xs text-green-700">{t('New', '新增', '新增')}</span>
        ) : (
          ('changes' in entry ? entry.changes.length > 0 : !entry.binary) && (
            <FileChangeCount change={entry} />
          )
        )}
      </button>
      <button
        className="wb-review-action"
        title={t('Open file', '打开文件', '開啟檔案')}
        onClick={() => openWorkspaceFile({ sessionId, filePath: entry.path })}
      >
        {openIcon}
      </button>
      <button
        className="wb-review-action"
        title={t('More', '更多', '更多')}
        onClick={() => openWorkspaceFile({ sessionId, filePath: entry.path, action: 'file-menu' })}
      >
        {moreIcon}
      </button>
    </div>
  );
});

const gitExpandLimit = 12;
const reviewKey = (id: string | undefined, path: string) => JSON.stringify([id, path]);

export function WorkspaceChanges({
  sessionId,
  workspaceRoot,
  messages,
  active = true,
  review,
  selection = review?.selection,
}: {
  sessionId: string;
  workspaceRoot?: string;
  messages: Message[];
  active?: boolean;
  review?: ChangeReview;
  selection?: ChangeReview['selection'];
}) {
  const intl = useIntl();
  const source = useConversationChangeMessages(sessionId, messages);
  const turns = useMemo(
    () => collectConversationChanges(source, workspaceRoot, { keepLatestTurn: true }).reverse(),
    [source, workspaceRoot]
  );
  const label = (number: number) =>
    intl.formatMessage(number ? changeMessages.turn : changeMessages.unassigned, { number });
  const callId = selection?.toolCallId;
  const path = selection?.filePath && fileIdentity(selection.filePath, workspaceRoot);
  const selectedTurn = callId
    ? turns.find((turn) =>
        turn.files.some(
          (file) => file.key === path && file.operations?.some((op) => op.id === callId)
        )
      )
    : turns.find((turn) => turn.id === selection?.turnId);
  const t = useReviewText();
  const scope = useMemo(
    () => workspaceScope(sessionId, workspaceRoot ?? ''),
    [sessionId, workspaceRoot]
  );
  const range = selection?.range;
  const [revision, refresh] = useState(0);
  const [sorted, setSorted] = useState(!!review?.sort);
  const [wrapOverride, setWrap] = useState(review?.wrap);
  const [tree, setTree] = useState(false);
  const comparison = useGitComparison(scope, active ? range : undefined, revision, {
    groupUntracked: selection?.groupUntracked,
  });
  const loading = !!range && !comparison;
  const gitFiles = comparison?.reply?.gitFiles;
  const stagedCount = comparison?.reply?.stagedCount;
  const unrelated = comparison?.reply?.unrelatedHistories;

  const gitId = range && JSON.stringify(range);
  const target = range ? undefined : selection?.turnId || callId ? selectedTurn : turns[0];
  const missing =
    !!(callId || selection?.turnId) &&
    (!target || (!!path && !target.files.some((file) => file.key === path)));
  const visible =
    !target || missing
      ? []
      : [
          sorted
            ? { ...target, files: [...target.files].sort((a, b) => a.path.localeCompare(b.path)) }
            : target,
        ];
  const git = useMemo(() => {
    if (!gitId || !gitFiles) return;
    const newPaths = new Set(gitFiles.filter(f => f.untracked).map(f => f.path));
    const files = gitFiles.map(f => {
      // A staged deletion can coexist with an untracked replacement at the same path.
      const key = f.untracked ? '\0' + f.path : f.path;
      return { ...f, key, reviewKey: reviewKey(gitId, key), deleted: !f.untracked && newPaths.has(f.path) };
    });
    if (sorted) files.sort((a, b) => a.path.localeCompare(b.path));
    return {
      files,
      added: files.reduce((n, f) => n + f.added, 0),
      removed: files.reduce((n, f) => n + f.removed, 0),
    };
  }, [gitId, gitFiles, sorted]);
  const files = git?.files ?? visible[0]?.files ?? [];
  const wrap = wrapOverride ?? (files.length > 0 && files.every(file => isProseFile(file.path)));
  const totals = git ?? visible[0];
  const viewport = useRef<HTMLDivElement>(null);
  const destination = useRef<globalThis.HTMLLIElement>(null);
  const lastJump = useRef<{ file: string } | undefined>(undefined);
  const [jump, requestJump] = useState<{ file: string }>();
  const restoring = useRef(false);
  const [folds, setFolds] = useState(() => review?.expanded ?? new Map<string, boolean>());
  const gitTarget = selection?.filePath && git
    ? git.files.find(file => file.path === selection.filePath)
    : undefined;
  const targetKey = gitTarget?.reviewKey ?? (target && path ? reviewKey(target.id, path) : undefined);
  const [revealed, setRevealed] = useState<typeof selection>();
  const reveal = !!targetKey && review?.top == null && revealed !== selection;
  const ready = !!totals;
  const rows = useRef(new Map<string, globalThis.HTMLLIElement>());
  const keyOf = (file: string) => reviewKey(gitId ?? target?.id, file);
  const isOpen = (key: string) => folds.get(key) ?? (!range && files.length <= 5);
  const singlePatch = !!git && git.files.length > gitExpandLimit;
  // A refresh can move a previously expanded comparison over the limit.
  const singleOpenKey = singlePatch
    ? reveal
      ? targetKey
      : git.files.find(file => !file.path.endsWith('/') && folds.get(file.reviewKey))?.reviewKey
    : undefined;
  const anyOpen = singlePatch ? !!singleOpenKey : files.some((file) => isOpen(keyOf(file.key)));
  const toggle = useCallback((key: string, open: boolean) => {
    if (open && singleOpenKey && singleOpenKey !== key) {
      const file = git?.files.find(file => file.reviewKey === key);
      if (file) requestJump({ file: file.key });
    }
    setFolds((previous) => {
      const next = new Map(previous);
      if (singlePatch && open) {
        for (const file of git.files) next.delete(file.reviewKey);
      }
      return next.set(key, open);
    });
  }, [git, singlePatch, singleOpenKey]);
  useLayoutEffect(() => {
    if (review) review.expanded = folds;
  }, [review, folds]);

  useLayoutEffect(() => {
    if (active && reveal && targetKey) {
      setRevealed(selection);
      toggle(targetKey, true);
    }
  }, [active, reveal, selection, targetKey, toggle]);

  useLayoutEffect(() => {
    const node = viewport.current;
    if (!active || !node || !ready) return;
    const file = jump && jump !== lastJump.current ? jump.file : undefined;
    lastJump.current = jump;
    const saved = file ? undefined : review?.top;
    const position = () => {
      const anchor = file ? rows.current.get(file) : destination.current;
      node.scrollTop = saved ?? (anchor
        ? node.scrollTop + anchor.getBoundingClientRect().top - node.getBoundingClientRect().top
        : 0);
      if (review) review.top = node.scrollTop;
    };
    // Restoring against placeholders clamps the offset or anchors the wrong file.
    // Wait only during navigation, and give control back on user interaction.
    if (node.querySelector('[data-patch-loading]')) {
      restoring.current = true;
      // Show a clicked file immediately, then correct for changes in patch height.
      // Saved offsets, in contrast, need the final document height.
      if (saved == null && (file || destination.current)) position();
      const observer = new MutationObserver(() => {
        if (node.querySelector('[data-patch-loading]')) return;
        release();
        position();
      });
      const events = ['wheel', 'pointerdown', 'keydown'];
      const release = () => {
        observer.disconnect();
        restoring.current = false;
        events.forEach(type => node.removeEventListener(type, release));
      };
      events.forEach(type => node.addEventListener(type, release));
      observer.observe(node, { childList: true, subtree: true, attributeFilter: ['data-patch-loading'] });
      return release;
    }
    position();
    return undefined;
  }, [active, review, selection, ready, targetKey, jump]);

  return (
    <section
      aria-label={intl.formatMessage(changeMessages.title)}
      className="flex min-h-0 flex-1 flex-col text-[13px]"
    >
      <header className="flex min-w-0 items-center gap-2 px-3 pt-2">
        <div className="inline-flex min-w-0 items-center gap-2 rounded-full border border-border-subtle pr-2 shadow-sm">
          <ReviewRange
            scope={scope}
            range={range}
            historical={
              selectedTurn && selectedTurn !== turns[0] ? label(selectedTurn.number) : undefined
            }
          />
          {totals &&
            files.some((file) => ('changes' in file ? file.changes.length : !file.untracked)) && (
              <span title={range ? undefined : intl.formatMessage(changeMessages.coverage)}>
                <FileChangeCount change={totals} />
              </span>
            )}
        </div>
      </header>
      <div
        hidden={!range && !files.length}
        className="wb-review-tools flex items-center gap-1 border-b border-border-subtle px-3 py-1"
      >
        {range && (
          <button title={t('Refresh', '刷新', '重新整理')} disabled={loading} onClick={() => refresh((n) => n + 1)}>
            <RefreshCw size={15} className={loading ? 'motion-safe:animate-spin' : undefined} />
          </button>
        )}
        {!!files.length && (
          <>
            <button
              title={t('Wrap lines', '自动换行', '自動換行')}
              aria-pressed={wrap}
              onClick={() => {
                if (review) review.wrap = !wrap;
                setWrap(!wrap);
              }}
            >
              <WrapText size={15} />
            </button>
            <button
              title={t('Sort by path', '按路径排序', '按路徑排序')}
              aria-pressed={sorted}
              onClick={() => {
                if (review) review.sort = !sorted;
                setSorted(!sorted);
              }}
            >
              <ArrowDownAZ size={15} />
            </button>
            <button
              disabled={!files.length || (singlePatch && !anyOpen)}
              title={
                anyOpen
                  ? t('Collapse all', '全部折叠', '全部摺疊')
                  : t('Expand all', '全部展开', '全部展開')
              }
              onClick={() => {
                const next = new Map(folds);
                for (const f of files) next.set(keyOf(f.key), !anyOpen);
                setFolds(next);
              }}
            >
              {anyOpen ? <ChevronsDownUp size={15} /> : <ChevronsUpDown size={15} />}
            </button>
            <button
              className="ml-auto"
              disabled={!files.length}
              aria-pressed={tree}
              title={t('File list', '文件列表', '檔案清單')}
              onClick={() => setTree(!tree)}
            >
              <ListTree size={15} />
            </button>
          </>
        )}
      </div>
      {range?.kind === 'branch' && (
        <div className="flex flex-wrap items-center gap-2 border-b border-border-subtle px-3 py-2 text-xs">
          <select className="min-w-0 max-w-full bg-transparent" value={range.compare ?? 'current'}
            aria-label={t('Compare branches', '比较分支', '比較分支')}
            onChange={e => {
              const mode = e.target.value;
              openConversationChange({ sessionId, range: { kind: 'branch', ref: range.ref,
                compare: mode === 'incoming' || mode === 'tips' ? mode : undefined } });
            }}>
            <option value="current">{t('Changes on current branch', '当前分支的改动', '目前分支的變更')}</option>
            <option value="incoming">{t('Changes on selected branch', '所选分支的改动', '所選分支的變更')}</option>
            <option value="tips">{t('Selected tip → current tip', '所选分支 → 当前分支（最新版本）', '所選分支 → 目前分支（最新版本）')}</option>
          </select>
        </div>
      )}
      {singlePatch && (
        <div className="flex items-center gap-2 border-b border-border-subtle px-3 py-2 text-xs text-text-secondary">
          <Info size={15} className="shrink-0 text-blue-500" aria-hidden />
          {t('Large diff. Showing one file at a time.', '变更较多，每次展开一个文件', '變更較多，每次展開一個檔案')}
        </div>
      )}
      {tree && files.length > 0 && (
        <div data-file-tree className="max-h-[30%] overflow-auto border-b border-border-subtle py-1">
          <GitFileRows<(typeof files)[number]> items={files}>{(f) => (
            <button
              key={f.key}
              className="block w-full truncate px-3 py-1 text-left text-xs hover:bg-background-secondary"
              onClick={() => {
                if (!f.key.endsWith('/')) toggle(keyOf(f.key), true);
                requestJump({ file: f.key });
              }}
            >
              {displayChangePath(f.path, workspaceRoot)}
            </button>
          )}</GitFileRows>
        </div>
      )}
      <div
        className={
          wrap ? 'wb-review-wrap min-h-0 flex-1 overflow-auto' : 'min-h-0 flex-1 overflow-auto'
        }
        ref={viewport}
        data-review-viewport
        onScroll={(event) => {
          if (review && active && ready && !restoring.current) review.top = event.currentTarget.scrollTop;
        }}
      >
        {loading && <ReviewLoading />}
        {range?.kind === 'uncommitted' && !loading && !!stagedCount && (
          <div className="flex flex-wrap items-center gap-x-2 px-3 py-2 text-xs text-text-secondary">
            {!files.length && t('Working files match the last commit.', '工作区文件与上次提交一致。', '工作區檔案與上次提交一致。')}
            <button className="text-action hover:underline" onClick={() => openConversationChange({ sessionId, range: { kind: 'staged' } })}>
              {t(`Review staged files (${stagedCount})`, `本次将提交 ${stagedCount} 个文件 · 查看已暂存内容`, `本次將提交 ${stagedCount} 個檔案 · 檢視已暫存內容`)}
            </button>
          </div>
        )}
        {range && !loading && !files.length && !stagedCount && (
          <p className="p-3 text-text-secondary">
            {unrelated ? t('No common ancestor. Compare the two tips instead.', '没有共同祖先，请选择比较两个分支的最新版本。', '沒有共同祖先，請選擇比較兩個分支的最新版本。')
              : gitFiles
              ? t('No changes', '暂无变更', '暫無變更')
              : t('Unable to load changes', '无法加载变更', '無法載入變更')}
          </p>
        )}
        {!range && (missing || !files.length) && (
          <p className="p-3 text-text-secondary">
            {intl.formatMessage(missing ? changeMessages.missing : changeMessages.empty)}
          </p>
        )}
        {visible[0]?.files.some((file) => file.hasUnavailableDiff) && (
          <p className="px-3 py-2 text-xs text-text-secondary">
            {intl.formatMessage(changeMessages.partial)}
          </p>
        )}
        {range && git && (
          <GitFileRows as="ul" items={git.files}
            pinned={git.files.find(f => f.reviewKey === singleOpenKey) ?? gitTarget}
            anchor={jump && git.files.find(f => f.key === jump.file)}>
            {(entry) => {
              const current = entry.reviewKey === targetKey;
              const open = singlePatch ? entry.reviewKey === singleOpenKey : (current && reveal) || !!folds.get(entry.reviewKey);
              return (
                <li
                  key={entry.reviewKey}
                  className="border-b border-border-subtle"
                  ref={(node) => {
                    if (current) destination.current = node;
                    if (node) rows.current.set(entry.key, node);
                    else rows.current.delete(entry.key);
                  }}
                >
                  {entry.untracked && entry.path.endsWith('/') ? (
                    <div className="flex items-center gap-2 px-3 py-2 text-text-secondary">
                      <span title={entry.path} className="min-w-0 flex-1 truncate">{entry.path}</span>
                      <span className="text-xs">{t('New folder', '新增文件夹', '新增資料夾')}</span>
                    </div>
                  ) : <ChangeHeader
                    entry={entry}
                    fileKey={entry.reviewKey}
                    open={open}
                    onToggle={toggle}
                    sessionId={scope.sessionId}
                    workspaceRoot={scope.root}
                  />}
                  {open && !entry.path.endsWith('/') && (
                    <GitPatch scope={scope} range={range} file={entry} revision={revision} />
                  )}
                </li>
              );
            }}
          </GitFileRows>
        )}
        {visible.map((item) => (
          <div key={item.id}>
            <ul>
              {item.files.map((entry) => {
                const key = reviewKey(item.id, entry.key);
                const current = key === targetKey;
                const open = (current && reveal) || isOpen(key);

                return (
                  <li
                    key={key}
                    ref={(node) => {
                      if (node) rows.current.set(entry.key, node);
                      else rows.current.delete(entry.key);
                      if (current) destination.current = node;
                    }}
                    className="border-b border-border-subtle"
                  >
                    <ChangeHeader
                      entry={entry}
                      fileKey={key}
                      open={open}
                      onToggle={toggle}
                      sessionId={sessionId}
                      workspaceRoot={workspaceRoot}
                    />
                    {open &&
                      entry.operations?.map(({ id, change }, index, operations) =>
                        current && callId && id !== callId ? null : (
                          <div key={id}>
                            {operations.length > 1 && (
                              <div className="flex items-center gap-2 px-3 py-1 text-xs text-text-secondary">
                                {intl.formatMessage(changeMessages.operation, {
                                  number: index + 1,
                                })}
                                {change && <FileChangeCount change={change} />}
                                {current && callId && (
                                  <button
                                    type="button"
                                    className="ml-auto cursor-pointer hover:underline"
                                    onClick={() =>
                                      openConversationChange({
                                        sessionId,
                                        turnId: item.id,
                                        filePath: entry.path,
                                      })
                                    }
                                  >
                                    {intl.formatMessage(changeMessages.viewChanges)}
                                  </button>
                                )}
                              </div>
                            )}
                            {change ? (
                              <ReviewDiff id={id} change={change} review={review} />
                            ) : (
                              <p className="p-3 text-text-secondary">
                                {intl.formatMessage(
                                  id === callId
                                    ? changeMessages.operationUnavailable
                                    : changeMessages.unavailable
                                )}
                              </p>
                            )}
                            {change?.diff_truncated && (
                              <p className="px-3 text-xs text-text-secondary">
                                {intl.formatMessage(changeMessages.truncated)}
                              </p>
                            )}
                          </div>
                        )
                      )}
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}
