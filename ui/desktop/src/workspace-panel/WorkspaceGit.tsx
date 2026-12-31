import { useCommitDraft } from './useCommitDraft';
import { GitActivity, activityPreviewSize, indexPaths, useGitSelection } from './GitActivity';
import { GitFileRows } from './GitFileRows';
import * as Popover from '@radix-ui/react-popover';
import { memo, useState, useEffect, useLayoutEffect, useRef, useCallback, useSyncExternalStore, type ReactNode } from 'react';
import {
  Search,
  ListFilter,
  Sparkles,
  Ellipsis,
  ChevronRight,
  ChevronLeft,
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  CheckCircle2,
  Files,
  FileText,
  Pencil,
  ArrowRightLeft,
  ChevronDown,
  Clock3,
  CloudDownload,
  CloudUpload,
  CircleDot,
  GitPullRequest,
  History,
  ArrowRight,
  LoaderCircle,
  GitBranch,
  Github,
  ArrowLeft,
  RefreshCw,
  X,
  Plus,
  Minus,
  GitCompare,
  AlertCircle,
} from 'lucide-react';
import * as git from '../acp/git';
import { findPanelGitPermission, subscribeAcpPermissionRequests } from '../acp/permissionRequests';
import { Tooltip, TooltipContent, TooltipTrigger } from '../components/ui/Tooltip';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../components/ui/collapsible';
import type { Message } from '../types/message';
import { openWorkspaceFile } from './workspaceFilePanel';
import { openConversationChange } from './conversationChangePanel';
import type { GitPage, GitDraft } from './workspacePanelStore';
import type { GitRange, PanelScope, PanelReply } from './workspacePanelTypes';
import { branchRelation, useGitOperation, useGitOverview } from './useGitOverview';
import { useReviewText } from './ReviewRange';
import { ReviewLoading } from './ReviewGit';
import './workspaceGit.css';
import { CommitDetail, GitTimeline } from './GitTimeline';
import { useGitHubProject } from './GitHubProjectButton';
import { gitFailure, gitRecovery, isDiskFull } from './gitErrors';

type Props = {
  picker?: (name: ReactNode) => ReactNode;
  openChat?: ReactNode;
  draftRef?: GitDraft;
  initialPage?: GitPage;
  onPageChange?: (page: GitPage) => void;
  unsaved?: boolean;
  wide: boolean;
  scope: PanelScope;
  active: boolean;
  running: boolean;
  messages: Message[];
};
type Decision = {
  destination?: ReactNode;
  trigger: HTMLButtonElement;
  title: string;
  body: ReactNode;
  action: string;
  progress?: string;
  invalidateRemote?: boolean;
  pushHead?: string | null;
  run: () => Promise<unknown>;
  version: string;
};
const branchPath = (branch: string) => branch.split('/').map(encodeURIComponent).join('/');
type CommitSuggestion = { snapshot: string; pending?: boolean; message?: string; error?: string };

function ActionHint({ reason, children, side = 'top' }: {
  reason?: string;
  children: ReactNode;
  side?: 'top' | 'bottom';
}) {
  return (
    <Tooltip delayDuration={500} disableHoverableContent>
      <TooltipTrigger asChild>
        <span className="inline-flex shrink-0" tabIndex={reason ? 0 : undefined} aria-label={reason}>
          {children}
        </span>
      </TooltipTrigger>
      {reason && (
        <TooltipContent
          side={side}
          sideOffset={2}
          collisionPadding={10}
          arrowClassName="invisible"
          className="max-w-56 rounded-lg border border-border-primary bg-background-primary px-2.5 py-1.5 text-xs text-text-secondary shadow-sm"
        >
          {reason}
        </TooltipContent>
      )}
    </Tooltip>
  );
}

function PushScope({ preview }: { preview: git.GitPushPreview }) {
  const t = useReviewText();
  const groups = preview.firstPush;
  const list = (commits: git.GitPushPreview['outgoingCommits'], paths: string[], count: number, more: boolean) => (
    <div className="wg-push-list">
      {commits.map(item => (
        <div key={item.id}>
          <code title={item.id}>{item.id.slice(0, 7)}</code>
          <span dir="auto">{item.subject}</span>
        </div>
      ))}
      {commits.length < count && <small>{t('More commits…', '还有更多提交…', '還有更多提交…')}</small>}
      {count > 1 && paths.length > 0 && (
        <small>{t('Files touched across these commits', '这些提交涉及的文件（含已改回的文件）', '這些提交涉及的檔案（含已改回的檔案）')}</small>
      )}
      {paths.map(file => (
        <div key={`file:${file}`}>
          <FileText size={14} aria-hidden />
          <span dir="ltr">{file}</span>
        </div>
      ))}
      {more && <small>{t('More files…', '还有更多文件…', '還有更多檔案…')}</small>}
    </div>
  );
  if (!groups) return list(preview.outgoingCommits, preview.changedPaths,
    preview.outgoingCommitCount, preview.pathsTruncated);
  const { fresh, inherited } = groups;
  return (
    <div className="wg-publish">
      <strong>{fresh.count
        ? t(`New · ${fresh.count} commits · ${fresh.pathCount} files`,
            `本次新增 ${fresh.count} 个提交 · ${fresh.pathCount} 个文件`,
            `本次新增 ${fresh.count} 個提交 · ${fresh.pathCount} 個檔案`)
        : t('Publish branch only · No new commits', '仅发布分支，没有新提交', '僅發佈分支，沒有新提交')}</strong>
      {list(fresh.commits, fresh.paths, fresh.count, fresh.paths.length < fresh.pathCount)}
      <details className="codepro-disclosure">
        <summary>
          {t(`Already on remote · ${inherited.count} commits`,
            `远端已有历史 · ${inherited.count} 个提交`, `遠端已有歷史 · ${inherited.count} 個提交`)}
          <ChevronDown size={14} aria-hidden />
        </summary>
        {list(inherited.commits, inherited.paths, inherited.count, inherited.paths.length < inherited.pathCount)}
      </details>
    </div>
  );
}

export const WorkspaceGit = memo(function WorkspaceGit({ picker, openChat, wide, scope, active, running, messages, unsaved, draftRef, initialPage, onPageChange }: Props) {
  const t = useReviewText();
  const id = scope.sessionId;
  const pullReview = useRef<AbortController | null>(null);
  useLayoutEffect(() => () => pullReview.current?.abort(), [active, id, scope.root]);
  const [tab, setPage] = useState<GitPage>(initialPage ?? 'history');
  const [preparingKey, setPreparingKey] = useState<string>();
  const setTab = (page: GitPage) => {
    if (tab === page) return;
    resetList();
    setPreparingKey(undefined);
    setPage(page);
    onPageChange?.(page);
  };
  const { local, cloud, error, pending, refresh, localRevision } = useGitOverview(
    scope,
    active,
    messages,
    running,
    tab === 'work' || !!preparingKey
  );
  const [preview, setPreview] = useState<string>();
  const [selection, select] = useState<{ id: string; path?: string }>();
  const [drill, setDrill] = useState(false);
  const timeline = tab === 'history';
  const split = timeline && wide;
  const back = () => {
    setDrill(false);
    requestAnimationFrame(() =>
      pane.current?.querySelector<HTMLButtonElement>('button[aria-current="true"]')?.focus({ preventScroll: true })
    );
  };
  const browseBranch = (name?: string) => {
    setPreview(name);
    select(undefined);
    setDrill(false);
    setTab('history');
    setBranches(false);
  };
  const [history, setHistory] = useState<{
    key: string;
    base?: string;
    result: PanelReply | null;
  }>();
  const [branches, setBranches] = useState(false);
  const [name, setName] = useState('');
  const [branchSearch, setBranchSearch] = useState('');
  const [creatingBranch, setCreatingBranch] = useState(false);
  const [verifiedPush, setVerifiedPush] = useState<{ version: string; target: string }>();
  useEffect(() => {
    if (!verifiedPush) return;
    const timer = window.setTimeout(() => setVerifiedPush(undefined), 6000);
    return () => window.clearTimeout(timer);
  }, [verifiedPush]);
  const [recheck, setRecheck] = useState(0);
  const afterAction = useCallback((invalidateRemote: boolean, indexOnly: boolean) => {
    if (!indexOnly) setRecheck(n => n + 1);
    return refresh(invalidateRemote, indexOnly);
  }, [refresh]);
  const { action, linking, begin, indexOnly } = useGitOperation(scope.root, afterAction);
  const awaitingReview = useSyncExternalStore(subscribeAcpPermissionRequests, () =>
    !!action && !!findPanelGitPermission(id)
  );
  const [problem, setProblem] = useState('');
  const [recovery, setRecovery] = useState<ReturnType<typeof gitRecovery>>();
  const [byStage, setByStage] = useState(false);
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [itemNumber, setItemNumber] = useState<number>();
  const resetList = () => {
    setByStage(false);
    setQuery('');
    setSearching(false);
    setItemNumber(undefined);
  };
  const [decision, setDecision] = useState<Decision>();
  const [accountRevision, setAccountRevision] = useState(0);
  useEffect(() => {
    const off = window.electron.on?.('github-account-changed', () => {
      setAccountRevision(n => n + 1);
      setDecision(undefined);
      setBranches(false);
      setPreview(undefined);
      void refresh(true);
    });
    return () => { off?.(); };
  }, [refresh]);

  const [pointerOpen, setPointerOpen] = useState(false);
  const cancelDecision = () => {
    setDecision(undefined);
    decision?.trigger.focus({ preventScroll: true });
  };
  const checkout = local?.checkout,
    status = local?.status;
  const head = checkout?.head,
    branch = status?.branch;
  const project = useGitHubProject({
    draft: draftRef,
    scope: id && !error && (local === null || local?.checkout.noRemotes) ? scope : undefined,
    disabled: running || !!action,
    revision: recheck,
    linking,
    beginLocal: () => begin(t('Initializing Git…', '正在初始化 Git…', '正在初始化 Git…'), false),
    beginLink: () => begin(t('Connecting repository…', '正在处理仓库关联…', '正在處理儲存庫關聯…'), true),
    empty: !local,
  });
  const [remoteList, setRemoteList] = useState<PanelReply['remoteBranches'] | null>();
  const slug = checkout?.slug, remoteName = checkout?.remote;
  useEffect(() => {
    setRemoteList(undefined);
    if (!active || !branches || !slug || !cloud || cloud.blocked) return;
    let cancelled = false;
    window.electron.workspacePanel({ scope, action: 'review-git', overview: 'branches' })
      .then(({ remoteBranches: list }) => {
        if (!cancelled) setRemoteList(list?.slug === slug && list.remote === remoteName ? list : null);
      }, () => { if (!cancelled) setRemoteList(null); });
    return () => { cancelled = true; };
  }, [scope, active, branches, slug, remoteName, recheck, cloud]);
  // A single review returns both branches and commits. Keep the last successful
  // response visible during a refresh only while the checkout is unchanged.
  const historyBase =
    !preview && status?.ahead && checkout?.tracking ? checkout.tracking : undefined;
  const historyKey = JSON.stringify([branch, head, preview]);
  const metadata = history?.key === historyKey ? history.result : undefined;
  const pane = useRef<HTMLDivElement>(null);
  const positions = useRef({ history: { key: '', top: 0 }, work: { key: '', top: 0 } });
  const chosen = metadata?.commits?.find((item) => item.id === selection?.id);
  const detailOnly = timeline && !split && drill && !!chosen;
  const showTimeline = timeline && active && !project.form && !!metadata && !detailOnly;
  const position = showTimeline ? positions.current.history
    : tab === 'work' && active && !project.form && local ? positions.current.work : undefined;
  const positionKey = timeline ? historyKey : JSON.stringify([scope.root, branch, head]);
  useLayoutEffect(() => {
    if (position && pane.current) {
      const viewport = !timeline && pane.current.querySelector('[data-review-viewport]');
      (viewport || pane.current).scrollTop = position.key === positionKey ? position.top : 0;
    }
  }, [position, positionKey, timeline]);
  const needsHistory = active && !error && local !== null && (branches || timeline);
  const initialHistory = useRef<Promise<PanelReply | null> | undefined>(undefined);
  useEffect(() => {
    if (!needsHistory) {
      initialHistory.current = undefined;
      return;
    }
    const readHistory = () => window.electron
      .workspacePanel({ scope, action: 'review-git', historyBranch: preview, historyBase })
      .catch(() => null);
    // Start the first log alongside status, but only display it for the verified HEAD.
    if (head === undefined) {
      initialHistory.current ??= readHistory();
      return;
    }
    let gone = false;
    const pending = !historyBase && !preview ? initialHistory.current : undefined;
    initialHistory.current = undefined;
    const stale = (r: PanelReply | null) => r && !preview && (r.commits?.[0]?.id ?? '') !== head;
    const load = async () => {
      let result = await (pending ?? readHistory());
      if (!gone && pending && stale(result)) result = await readHistory();
      if (gone) return;
      if (stale(result)) {
        refresh();
        result = null;
      }
      setHistory({ key: historyKey, base: historyBase, result });
    };
    void load();
    return () => {
      gone = true;
    };
  }, [scope, needsHistory, historyKey, recheck, head, preview, historyBase, refresh]);
  useEffect(() => {
    if (!active) {
      setBranches(false);
      setDecision(undefined);
    }
  }, [active]);
  useEffect(() => {
    setDecision(undefined);
    setName('');
    resetList();
    setProblem('');
    setPreview(undefined);
    select(undefined);
    setDrill(false);
    setBranches(false);
    setRepoDetails(false);
  }, [branch]);
  const draft = useCommitDraft(id, status, head);
  const { recoverable, editMessage } = draft;
  const [suggestion, setSuggestion] = useState<CommitSuggestion>();
  const snapshot = status?.commitPreflightId;
  useLayoutEffect(() => {
    setSuggestion(undefined);
  }, [id, snapshot, active, tab, preparingKey, indexOnly, draft.message, recoverable, draft.unreadable]);
  const [repoDetails, setRepoDetails] = useState(false);
  // GitHub CLI auth never supplies cookies to the embedded webview. Follow the
  // existing PR/Issues panels and open GitHub in the user's browser.
  const web = (url: string) => {
    void window.electron
      .openExternal(url)
      .catch(() => setProblem(t('Could not open GitHub', '无法打开 GitHub', '無法開啟 GitHub')));
  };
  const browse = (
    <button className="wg-link" onClick={() => web('https://github.com/')}>
      GitHub <ArrowUpRight size={14} />
    </button>
  );
  const [manualCheck, setManualCheck] = useState(false);
  const checking = pending || project.checking;
  useEffect(() => {
    if (!manualCheck || checking) return;
    const timer = window.setTimeout(() => setManualCheck(false), 2200);
    return () => window.clearTimeout(timer);
  }, [manualCheck, checking, recheck]);
  const reload = async () => {
    setVerifiedPush(undefined);
    setManualCheck(!local);
    if (slug) await window.electron.requestNetworkAccess().catch(() => false);
    setProblem('');
    refresh();
    setRecheck((n) => n + 1);
  };

  const run = async (
    label: string, op: () => Promise<unknown>,
    { invalidateRemote, staging }: { invalidateRemote?: boolean; staging?: boolean } = {}
  ) => {
    if (!id || running) return false;
    const finish = begin(label, false, staging);
    if (!finish) return false;
    setVerifiedPush(undefined);
    setProblem('');
    setRecovery(undefined);
    try {
      await op();
      return true;
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      // Cancelling a panel confirmation is a normal dismissal.
      if (/^(?:Error: )?Direct tool approval was declined\.$/.test(message)) return false;
      setRecovery(gitRecovery(message));
      setProblem(
        isDiskFull(e)
          ? t(
              'Disk full. Free up space, then refresh the repository to check the result.',
              '磁盘空间不足。请释放空间后刷新仓库，确认操作结果。',
              '磁碟空間不足。請釋出空間後重新整理儲存庫，確認操作結果。'
            )
          : gitFailure(message, t) ?? message
      );
      return false;
    } finally {
      await finish(invalidateRemote);
    }
  };
  const statusEntries = status?.entries ?? [];
  const unresolved = new Set(local?.conflicts.conflicts.map(f => f.path));
  const changed = statusEntries.filter((f) => f.worktreeStatus !== ' ');
  const staged = statusEntries.filter((f) => !unresolved.has(f.path) && ![' ', '?'].includes(f.indexStatus));
  // A staged deletion and a new file at the same path can be separate rows.
  const stagedPaths = new Set(staged.map(f => f.path));
  const blocked = !id || !!action || running;
  const [reviewPending, setReviewPending] = useState(false);
  const selectionQueue = useGitSelection(JSON.stringify([id, scope.root, branch, head]), statusEntries, stagedPaths,
    blocked || !local || local.conflicts.operation !== 'none', (paths, add) => run(
        add ? t('Staging', '正在暂存', '正在暫存') : t('Unstaging', '正在取消暂存', '正在取消暫存'),
        () => add ? git.stageGitPaths(id, paths) : git.unstageGitPaths(id, paths),
        { staging: true }
      ));
  if (!active) return null;
  const folder = scope.root.split(/[\\/]/).filter(Boolean).pop();
  if (project.form) return <section className="wg wg-panel" aria-label="GitHub">{project.form}</section>;
  if (local === undefined && !error) {
    return (
      <section className="wg wg-panel" aria-label="GitHub" aria-busy="true" data-wide={wide}>
        <div className="wg-context">
          <div className="wg-row wg-repo"><Github size={16} />{picker ? picker(<strong className="truncate">{folder}</strong>) : <strong className="truncate">{folder}</strong>}</div>
          <div className="wg-row wg-toolbar wg-muted">
            <RefreshCw className="motion-safe:animate-spin" size={14} />
            {t('Reading repository…', '正在读取仓库…', '正在讀取倉庫…')}
          </div>
        </div>
        {project.status}
        <ReviewLoading />
      </section>
    );
  }
  if (!local)
    return (
      <section className="wg wg-panel" aria-label="GitHub">
        {project.status}
        {picker && <div className="wg-row wg-repo"><Github size={16} />{picker(<strong className="truncate">{folder}</strong>)}</div>}
        <div className="wg-setup">
          <div className="wg-row justify-between" data-pending={!!project.pending && !manualCheck && !error}>
            <h3 className="wg-muted pl-2" aria-live="polite">{manualCheck && checking
              ? t('Checking folder…', '正在检查当前目录…', '正在檢查當前目錄…')
              : error ? t('Cannot read this repository', '仓库暂时无法读取', '倉庫暫時無法讀取')
              : project.pending ? null
              : manualCheck && !project.linkError ? t('Checked · No Git repository', '已刷新，未发现 Git 仓库', '已重新整理，未發現 Git 倉庫')
              : t('No Git repository in this workspace', '当前工作区没有 Git 仓库', '目前工作區沒有 Git 倉庫')}</h3>
            <button type="button" className="wb-icon" disabled={checking || linking} onClick={reload}
              title={t('Check this folder for a Git repository', '重新检查当前目录的 Git 仓库', '重新檢查當前目錄的 Git 倉庫')} aria-label={t('Refresh', '刷新', '重新整理')}>
              <RefreshCw size={15} className={checking ? 'motion-safe:animate-spin' : ''} />
            </button>
          </div>
          {!project.pending && project.cloneButton}
          {project.linkButtons}
          {project.pending && project.cloneButton}
        </div>
      </section>
    );
  const { checkout: c, status: s, conflicts } = local;
  const remote = cloud?.data;
  const relation = remote ? branchRelation(c, remote) : undefined;
  const partial = changed.filter(f => stagedPaths.has(f.path));
  const conflict = conflicts.operation !== 'none';
  const resolutions = new Set<string>(Array.isArray(c.conflicts.resolution_paths) ? c.conflicts.resolution_paths : []);
  const protectedPaths = new Set(conflict ? partial.map(file => file.path) : []);
  const restageable = new Set(partial.filter(f => conflict && resolutions.has(f.path) &&
    f.worktreeStatus !== 'D' && f.worktreeStatus !== '?').map(f => f.path));
  const restage = t('Update staged file', '更新暂存', '更新暫存');
  // Only offer a shortcut for an exact, single path in the current index. Never split a list of file names.
  const extraFile = conflict && recovery?.page === 'work' && !recovery.path.includes(', ')
    ? staged.find(file => file.path === recovery.path && file.worktreeStatus === ' ' &&
        (file.indexStatus === 'A' || file.indexStatus === 'M') && !changed.some(other => other.path === file.path)) : undefined;

  const folders = changed.filter(f => f.indexStatus === '?' && f.path.endsWith('/')).length;
  const grouped = folders > 0;
  const visible = chosen ?? (split ? metadata?.commits?.[0] : undefined);
  const detail = visible && (split || drill) && (
    <CommitDetail
      key={visible.id}
      hidden={!timeline}
      scope={scope}
      item={visible}
      path={chosen && selection?.path}
      onPath={(path) => {
        select({ id: visible.id, path });
        setDrill(true);
      }}
      back={split ? undefined : back}
    />
  );
  const version = JSON.stringify([
    accountRevision,
    branch,
    head,
    c.remote,
    c.branch,
    c.slug,
    c.separatePushTarget,
    s.commitPreflightId,
    conflicts.operation,
  ]);
  const review = (range: GitRange, filePath?: string) =>
    openConversationChange({
      sessionId: id, range, filePath,
      groupUntracked: grouped && (range.kind === 'unstaged' || range.kind === 'uncommitted'),
    });
  const origin = 'https://github.com/' + c.slug;
  const target = { remote: c.remote, branch: c.branch };
  const push = t('Push', '推送', '推送'),
    pull = t('Pull', '拉取', '拉取'),
    undo = t('Revert', '撤销提交', '復原提交');
  const pushPreview = (trigger: HTMLButtonElement) =>
    run(t('Checking remote', '核对远端', '核對遠端'), async () => {
      const v = await git.previewGitPush(id, target);
      if (v.blockedReasons.length) throw Error(v.blockedReasons.join(' · '));
      if (!trigger.isConnected) return;
      const repository = v.remoteDestination.replace(/^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\.git$/, 'github.com/$1');
      if (v.head && v.head === v.remoteHead) {
        // A push URL can point at a fork. Never substitute it for the fetched ref.
        setVerifiedPush({ version, target: repository + ' · ' + v.branch });
        return;
      }
      setDecision({
        trigger,
        title: v.firstPush ? t('Publish a new branch', '发布新分支', '發佈新分支') : t('Review push', '确认推送', '確認推送'),
        version,
        action: v.firstPush ? t('Publish branch', '发布分支', '發佈分支') : push,
        progress: t('Pushing…', '正在推送…', '正在推送…'),
        invalidateRemote: true,
        pushHead: c.separatePushTarget ? undefined : v.remoteHead || null,
        destination: (
          <dl className="wg-destination">
            <dt>{t('Repository', '目标仓库', '目標儲存庫')}</dt>
            <dd dir="ltr" title={v.remoteDestination}>{repository}</dd>
            <dt>{t('Branch', '目标分支', '目標分支')}</dt>
            <dd dir="ltr"><GitBranch size={13} aria-hidden />{v.branch}</dd>
          </dl>
        ),
        body: (
          <>
            {!!s.entries.length && (
              <p>
                {t(
                  'Uncommitted changes are excluded.',
                  '不包含未提交的修改。',
                  '不包含未提交的修改。'
                )}
              </p>
            )}
            <PushScope preview={v} />
          </>
        ),
        run: () => git.pushGitBranch(id, { ...target, preflightId: v.preflightId }),
      });
    });
  const revert = (commit: string, trigger: HTMLButtonElement) =>
    run(t('Checking commit', '核对提交', '核對提交'), async () => {
      const v = await git.previewGitRevert(id, commit);
      if (v.blockedReasons.length) throw Error(v.blockedReasons.join(' · '));
      if (!trigger.isConnected) return;
      setDecision({
        trigger,
        title: undo + ' · ' + commit.slice(0, 7),
        action: undo,
        destination: <div className="wg-row wg-undo-target"><GitBranch size={14} />{branch}</div>,
        version,
        body: (
          <>
            <p>{v.subject}</p>
            <p>
              {t(
                'Adds a reverse commit and keeps history.',
                '会新增一条反向提交，保留原历史。',
                '會新增反向提交，保留原歷史。'
              )}
            </p>
            <div className="wg-paths">
              {v.paths.map(path => <div key={path} dir="auto">{path}</div>)}
            </div>
          </>
        ),
        run: () => git.revertGitCommit(id, v.commit, v.preflightId),
      });
    });
  const nextConflict = conflicts.conflicts[0]?.path;
  const remoteHead = remote?.ref?.target.oid;
  const mergeUpstream = relation === 'diverged' && !!remoteHead && c.tracking === remoteHead &&
    s.upstream === `${c.remote}/${c.branch}`;
  const decisionStale = decision && (version !== decision.version ||
    (decision.pushHead !== undefined && remote && (remoteHead ?? null) !== decision.pushHead));
  // A changed tracking tip needs a pull before we can use the local ahead/behind
  // counts. A fork push URL or a branch without an upstream has its own preflight.
  const needsPull = relation === 'changed' && !!s.upstream && !c.separatePushTarget;
  const pullUpstream = async () => {
    const review = new AbortController();
    pullReview.current = review;
    try {
      await git.pullGitBranch(id, {
        ...target, expected_head: remoteHead, ...(mergeUpstream && { strategy: 'merge' as const }),
      }, review.signal);
    } finally {
      if (pullReview.current === review) pullReview.current = null;
    }
  };
  const initialTip = !head && !s.detached && !s.upstream && branch === c.branch ? remoteHead : undefined;
  const relationLabel = cloud?.blocked === 'disabled'
    ? t('Network off · local only', '联网已关闭，仅显示本地', '連網已關閉，僅顯示本機')
    : cloud?.blocked
    ? t('Local only · refresh to check GitHub', '仅显示本地，刷新以核对 GitHub', '僅顯示本機，重新整理以核對 GitHub')
    : initialTip
    ? t('Remote ready · no local commits yet', '远端已有代码，本地尚未获取', '遠端已有程式碼，本機尚未取得')
    : relation === 'same'
      ? t('Commits match', '本地与远端提交一致', '本機與遠端提交一致')
      : relation === 'ahead'
        ? t('To push · ' + s.ahead, s.ahead + ' 个提交待推送', s.ahead + ' 個提交待推送')
        : relation === 'behind'
          ? t('To pull · ' + s.behind, s.behind + ' 个提交待拉取', s.behind + ' 個提交待拉取')
          : relation === 'diverged'
            ? t('Local +' + s.ahead + ' · Remote +' + s.behind, '本地 +' + s.ahead + ' · 远端 +' + s.behind, '本機 +' + s.ahead + ' · 遠端 +' + s.behind)
            : relation === 'changed'
              ? needsPull ? t('Remote differs · pull first', '远端有更新，先拉取', '遠端有更新，先拉取')
                : t('Remote differs · compare first', '远端有变化，先对比', '遠端有變化，先比較')
              : relation === 'unpublished'
                ? t('Branch not published', '分支尚未发布', '分支尚未發布')
                : s.detached
                  ? t('Detached HEAD', '未检出分支', '未簽出分支')
                  : !c.slug
                    ? t('Local repository', '本地仓库', '本機倉庫')
                    : cloud
                      ? t(
                          'GitHub unavailable',
                          '暂时无法核对远端',
                          '暫時無法核對遠端'
                        )
                      : t('Checking GitHub…', '正在核对 GitHub…', '正在核對 GitHub…');
  const offline = cloud?.blocked ? <small className="wg-muted">
    {cloud.blocked === 'disabled' ? relationLabel :
      <button className="wg-link" onClick={reload}>{relationLabel}</button>}
  </small> : null;
  const busyReason = !id ? t('Read-only preview', '只读预览', '唯讀預覽')
    : action ? t('Wait for the current operation', '请等待当前操作完成', '請等待目前操作完成')
    : running ? t('Wait for the task to finish', '请等待当前任务结束', '請等待目前任務結束')
    : conflict ? t('Finish the current Git operation first', '请先完成当前 Git 操作', '請先完成目前 Git 操作')
    : undefined;
  const syncReason = busyReason || (s.detached ? t('Switch to a branch first', '请先切换到分支', '請先切換到分支')
    : timeline && preview ? t('Return to the current branch first', '请先返回当前分支', '請先返回目前分支')
    : c.slug && (!cloud || cloud.blocked) ? relationLabel
    : c.noRemotes ? t('Connect a remote first', '请先关联远端仓库', '請先關聯遠端儲存庫')
    : undefined);
  // The status row already explains why both sync buttons are disabled.
  const upToDate = !syncReason && relation === 'same';
  const saveReason = unsaved ? t('Save open files first', '请先保存编辑中的文件', '請先儲存編輯中的檔案')
    : s.entries.length || s.truncated ? t('Commit or restore local changes first', '请先提交或还原本地修改', '請先提交或還原本機修改')
    : undefined;
  const pullReason = syncReason || (initialTip ? saveReason : !s.upstream ? t('No upstream branch configured', '当前分支还没有关联远端分支', '目前分支還沒有關聯遠端分支')
    : relation === 'ahead' ? t('Nothing to pull', '远端没有新提交', '遠端沒有新提交')
    : relation === 'unpublished' ? t('Remote branch not found', '远端没有这个分支', '遠端沒有這個分支')
    : saveReason);
  const pushUpToDate = upToDate && !c.separatePushTarget;
  const pushReason = syncReason || (!head ? t('Make the first commit first', '请先创建首次提交', '請先建立首次提交')
    : c.separatePushTarget ? undefined
    : relation === 'diverged' ? t('Resolve diverging changes first', '请先合并双方的修改', '請先合併雙方的修改')
    : relation === 'behind' || needsPull ? t('Pull remote changes first', '请先拉取远端更新', '請先拉取遠端更新')
    : undefined);
  const base = remote?.defaultBranchRef?.name;
  const compareBranch =
    remote?.ref && base && base !== c.branch
      ? origin + '/compare/' + branchPath(base) + '...' + branchPath(c.branch)
      : undefined;
  const hasCurrentPR = remote?.pullRequests.nodes.some(
    (pr) => pr.headRefName === c.branch && pr.headRefOid === remoteHead && pr.baseRefName === base
  );
  const compareUrl =
    remoteHead && head && head !== remoteHead
      ? head === c.tracking
        ? origin + '/compare/' + head + '...' + remoteHead
        : undefined
      : compareBranch;
  const synced = relation === 'same';
  // Matching commits say nothing about edits in the index or worktree.
  const count = stagedPaths.size + changed.length - partial.length;
  const showLocalChanges = synced && (count > 0 || s.truncated || conflict || unresolved.size > 0);
  const localLabel = conflict || unresolved.size
    ? t('Git operation in progress', 'Git 操作待处理', 'Git 操作待處理')
    : grouped || s.truncated
      ? t('Uncommitted changes', '有未提交的修改', '有未提交的修改')
      : partial.length > 0 && partial.length === count
        ? t(count === 1 ? '1 file partially staged' : count + ' files partially staged', count + ' 个文件仅部分暂存', count + ' 個檔案僅部分暫存')
        : changed.length
          ? t(count === 1 ? '1 file changed' : count + ' files changed', count + ' 个文件有改动', count + ' 個檔案有變更')
          : t(count === 1 ? '1 file to commit' : count + ' files to commit', count + ' 个文件待提交', count + ' 個檔案待提交');
  const StatusIcon = showLocalChanges ? Pencil
    : initialTip || relation === 'behind' ? CloudDownload
    : relation === 'ahead' || relation === 'unpublished' ? CloudUpload
    : synced ? CheckCircle2
    : relation ? GitCompare
    : !s.detached && c.slug ? AlertCircle : GitBranch;
  const canPrepare = !!id && !conflict && !s.detached && count > 0;
  // A staged deletion plus a new file at the same path must stay separate.
  const unified = canPrepare && !grouped && !s.truncated && count === s.entries.length &&
    !conflicts.truncated && !unresolved.size;
  const workSelection = tab === 'work' && unified && !byStage;
  const preparing = unified && tab === 'history' && preparingKey === historyKey && !preview;
  const showComposer = !!id && staged.length > 0 && !conflict && !s.detached;
  const title = c.slug || folder;
  const detailsLabel = t('Repository details and clone', '仓库详情与克隆', '儲存庫詳情與複製');
  const workspaceLabel = t('Workspace', '工作区', '工作區');
  const branchQuery = branchSearch.trim().toLowerCase();
  const matchesBranch = (b: string) => b.toLowerCase().includes(branchQuery);
  const localMatches = metadata?.branches?.filter(b => b !== branch && matchesBranch(b)) ?? [];
  const remoteMatches = remoteList?.tips.filter(tip => matchesBranch(tip.name)) ?? [];
  const currentMatches = matchesBranch(s.branch);
  const timelineLabel = t('Timeline', '时间线', '時間線');
  const compare = compareUrl && (
    <button className="wg-link" onClick={() => web(compareUrl)}
      aria-label={t('Compare on GitHub', '在 GitHub 对比', '在 GitHub 比較')}>
      {synced && <GitCompare size={15} aria-hidden />}
      {synced ? t('Compare on GitHub', '在 GitHub 对比', '在 GitHub 比較') : t('Compare', '对比', '比較')}
      <ArrowUpRight size={14} aria-hidden />
    </button>
  );
  // The timeline already lists these edits. Never hide a different push destination or a warning.
  const checkingRemote = !!c.slug && !s.detached && !cloud;
  const compactStatus = !wide && !c.separatePushTarget && !conflict && !preview && !decision && (
    (timeline && count > 0 && (synced || checkingRemote) && (!partial.length || (preparing && unified)) && !grouped && !s.truncated) ||
    (synced && (workSelection || tab === 'issues' || tab === 'pr') && !partial.length && (!action || indexOnly))
  );
  const repoName = (
    <span className="wg-slug" title={title}>
      {c.slug && <small className="truncate">{c.slug.split('/')[0]} /</small>}
      <strong className="truncate">{c.slug ? c.slug.split('/')[1] : title}</strong>
    </span>
  );
  const filter = query.trim().toLowerCase();
  const hiddenStaged = !filter ? 0 : staged.filter(file => !file.path.toLowerCase().includes(filter)).length;
  const revealStaged = t('Show all staged files', '查看全部已暂存文件', '檢視全部已暫存檔案');
  // Only edits go into draft storage. A generated subject belongs to one verified index.
  const suggested = suggestion?.snapshot === snapshot ? suggestion : undefined;
  const message = draft.message || suggested?.message || '';
  const generating = t('Generating commit message…', '正在生成提交说明…', '正在產生提交說明…');
  const generate = async () => {
    if (!snapshot || draft.message || suggested?.pending) return;
    const request = { snapshot, pending: true, message: suggested?.message };
    setSuggestion(request);
    try {
      const result = await git.generateCommitMessage(id, snapshot, t('en', 'zh-CN', 'zh-TW'));
      // Typing (even followed by clearing), switching chats or staging invalidates this request.
      setSuggestion(current => current === request ? { snapshot, message: result.message ?? request.message, error: result.error } : current);
      if (result.error === 'stale') void refresh(false);
    } catch {
      setSuggestion(current => current === request ? { ...request, pending: false, error: 'failed' } : current);
    }
  };
  const generateLabel = suggested?.pending ? generating : suggested?.message
    ? t('Regenerate commit message', '重新生成提交说明', '重新產生提交說明')
    : t('Generate commit message', '生成提交说明', '產生提交說明');
  const generationError = suggested?.error === 'too_large'
    ? t('Staged diff too large. Write a message manually.', '暂存差异过大，请手动填写。', '暫存差異過大，請手動填寫。')
    : suggested?.error === 'no_text'
      ? t('No staged text changes to summarize.', '暂存内容中没有可概括的文本改动。', '暫存內容中沒有可摘要的文字變更。')
      : suggested?.error === 'stale'
        ? t('Changes or model changed. Try again.', '暂存内容或模型已变化，请重新生成。', '暫存內容或模型已變更，請重新產生。')
        : suggested?.error === 'unavailable'
          ? t('Check Git and network permissions.', '请检查 Git 和网络权限。', '請檢查 Git 和網路權限。')
          : t('Could not generate. Retry or type a message.', '生成失败，请重试或手动填写。', '產生失敗，請重試或手動填寫。');
  const stagingReason = busyReason || (hiddenStaged ? revealStaged :
    draft.unreadable ? t('Could not restore the draft', '无法恢复提交说明', '無法恢復提交說明')
    : recoverable ? t('Restore or discard the draft first', '请先恢复或丢弃草稿', '請先復原或捨棄草稿')
    : draft.loading ? t('Loading…', '加载中…', '載入中…')
    : s.truncated ? t('Refresh to load all changes', '请刷新并加载完整变更', '請重新整理並載入完整變更')
    : !staged.length ? t('Stage files to commit first', '请先暂存要提交的文件', '請先暫存要提交的檔案')
    : !s.commitPreflightId ? t('Refresh to verify staged changes', '请刷新以核对暂存内容', '請重新整理以核對暫存內容')
    : undefined
  );
  const commitReason = stagingReason || (reviewPending ? t('Check the staged diff first', '请先核对已暂存差异', '請先核對已暫存差異')
    : suggested?.pending ? generating
    : !message.trim() ? t('Enter a commit message', '请填写提交说明', '請填寫提交說明') : undefined);
  const reviewAll = (
    <button className="wg-link wg-review-all" disabled={!id} title={t('All changes', '查看全部变更', '檢視所有變更')} onClick={() => review({ kind: 'uncommitted' })}>
      <GitCompare size={14} />
      <span>{t('All changes', '查看全部变更', '檢視所有變更')}</span>
    </button>
  );
  const committingLabel = t('Committing', '正在提交', '正在提交');
  const committing = action === committingLabel;
  const composerOpen = preparing || (tab === 'work' && (showComposer || (workSelection && s.entries.length > 8)));
  const notice = problem && !branches && (
    <div className={recovery?.diverged ? 'wg-muted text-xs' : 'wg-error'} role={recovery?.diverged ? 'status' : 'alert'}>
      <button
        className="wb-icon float-right"
        aria-label={t('Dismiss', '关闭提示', '關閉提示')}
        onClick={() => setProblem('')}
      >
        <X size={14} />
      </button>
      {problem}
      {extraFile ? (
        <button className="wg-link wg-blue" disabled={blocked}
          onClick={() => void run(t('Unstage','取消暂存','取消暫存'), () => git.unstageGitPaths(id, [extraFile.path]))}>
          {t('Unstage','取消暂存','取消暫存')} <span className="truncate">{extraFile.path}</span>
        </button>
      ) : recovery && <button className="wg-link wg-blue" onClick={() => {
        resetList();
        setProblem('');
        if (recovery.page === 'history') browseBranch();
        else setTab('work');
        if (pane.current) pane.current.scrollTop = 0;
      }}>{recovery.page === 'work' ? t('Review staged files','核对已暂存文件','核對已暫存檔案') : t('View timeline','查看时间线','檢視時間軸')} <ChevronRight size={13} /></button>}
    </div>
  );
  const composer = (selectedCount: number) => (
    <Collapsible className="wg-compose-slot" open={composerOpen}>
      <CollapsibleContent className="codepro-disclosure-content wg-compose-reveal" inert={!composerOpen}>
        {draft.unreadable ? (
          <div role="alert" className="wg-row text-xs">
            {t('Could not restore the draft', '无法恢复提交说明', '無法恢復提交說明')}
            {draft.corrupt
              ? <button className="wg-link" onClick={() => editMessage('')}>{t('Discard', '丢弃', '捨棄')}</button>
              : <button className="wg-link wg-blue" onClick={draft.retry}>{t('Retry', '重试', '重試')}</button>}
          </div>
        ) : draft.unsaved && (
          <div role="alert" className="text-xs">
            {t('Draft not saved. Edit to retry.', '提交说明未保存，修改后会重试。', '提交說明未儲存，修改後會重試。')}
          </div>
        )}
        {recoverable && (
          <div className="wg-row flex-wrap gap-y-0 text-xs">
            <span className="wg-muted">{t('Branch updated', '分支已更新', '分支已更新')}</span>
            <div className="wg-row ml-auto shrink-0">
              <button className="wg-link wg-blue" onClick={() => editMessage(recoverable)}>{t('Restore draft', '恢复草稿', '復原草稿')}</button>
              <button className="wg-link" onClick={() => editMessage('')}>{t('Discard', '丢弃', '捨棄')}</button>
            </div>
          </div>
        )}
        <div className="wg-composer">
          <div className="wg-row wg-scope-links">
            <button
              className="wg-link wg-blue"
              disabled={indexOnly}
              onClick={() => staged.length ? review({ kind: 'staged' }, staged.length === 1 ? staged[0].path : undefined) : review({ kind: 'uncommitted' })}
            >
              <GitCompare size={14} aria-hidden />
              {selectedCount ? t('Review commit', '查看本次提交', '檢視本次提交') : t('All changes', '查看全部变更', '檢視所有變更')}
              {!!selectedCount && !s.truncated && <span>· {t(
                selectedCount === 1 ? '1 file' : selectedCount + ' files',
                selectedCount + ' 个文件',
                selectedCount + ' 個檔案'
              )}</span>}
            </button>
            {workSelection && selectedCount > 0 && reviewAll}
          </div>
          <div className="wg-message-field">
            <textarea
              value={selectedCount ? message : draft.message}
              readOnly={(!!action && !indexOnly) || draft.loading || draft.unreadable || !!recoverable}
              aria-label={t('Commit message', '提交说明', '提交說明')}
              rows={1}
              onChange={(e) => {
                if (e.currentTarget.readOnly) return;
                setSuggestion(undefined);
                editMessage(e.target.value);
              }}
              placeholder={suggested?.pending ? generating : t('Commit message', '简述这次改动', '簡述本次變更')}
            />
            {!draft.message && !recoverable && !draft.unreadable && (
              <button type="button" className="wb-icon wg-generate" aria-label={generateLabel}
                title={stagingReason || (suggested?.pending ? generating :
                  t('Summarize staged changes with the current model', '用当前模型概括已暂存的改动', '用目前模型摘要已暫存的變更'))}
                disabled={!!stagingReason || !selectedCount || suggested?.pending}
                aria-busy={!!suggested?.pending} onClick={() => void generate()}>
                {suggested?.pending ? <LoaderCircle size={16} className="motion-safe:animate-spin" /> : <Sparkles size={16} />}
              </button>
            )}
          </div>
          {suggested?.error && <small className="wg-generate-error" role="status">{generationError}</small>}
          <div className="wg-row">
            <button className="wg-link wg-cancel" disabled={!!action}
              onClick={() => { resetList(); if (preparing) setPreparingKey(undefined); else setTab('history'); }}>
              {t('Cancel', '取消', '取消')}
            </button>
            <ActionHint reason={committing ? undefined : commitReason}>
              <button
                className="wg-btn wg-primary"
                disabled={!!commitReason}
                aria-busy={committing}
                onClick={() =>
                  void run(committingLabel, async () => {
                    await git.commitStagedGitChanges(id, message, s.commitPreflightId!);
                    setSuggestion(undefined);
                    if (draft.message) draft.committed();
                    setPreparingKey(undefined);
                  })
                }
              >
                {committing ? <>
                  <LoaderCircle size={14} className="motion-safe:animate-spin" aria-hidden />
                  {t('Committing', '提交中', '提交中')}
                </> : t('Commit locally', '提交到本地', '提交到本機')}
              </button>
            </ActionHint>
          </div>
          {showComposer && partial.length > 0 && !preparing && (
            <div className="wg-partial">
              <AlertCircle size={14} className="wg-edited" aria-hidden />
              <span>{t(
                partial.length === 1 ? '1 staged file has other edits' : partial.length + ' staged files have other edits',
                partial.length === 1 ? partial[0].path.split('/').pop() + ' 仅提交已暂存部分' : partial.length + ' 个文件仅提交已暂存部分',
                partial.length === 1 ? partial[0].path.split('/').pop() + ' 僅提交已暫存部分' : partial.length + ' 個檔案僅提交已暫存部分'
              )}</span>
              <button className="wg-link wg-blue" onClick={() => review({ kind: 'unstaged' }, partial[0].path)}>
                {t('View diff', '查看差异', '檢視差異')}
              </button>
            </div>
          )}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
  const files = (list: git.GitStatusEntry[], index: boolean) => {
    const label = index ? t('Staged', '已暂存', '已暫存') : t('Unstaged', '未暂存', '未暫存');
    const button = index ? t('Unstage', '取消暂存', '取消暫存') : t('Stage', '暂存', '暫存');
    const update = index ? git.unstageGitPaths : git.stageGitPaths;
    const matches = list.filter(f => f.path.toLowerCase().includes(filter));
    const batch = matches.filter(f => !unresolved.has(f.path));
    const protectedBatch = batch.some(f => protectedPaths.has(f.path));
    const paths = index ? indexPaths(batch) : batch.map(f => f.path);
    return (
      matches.length > 0 && (
        <Collapsible defaultOpen className="wg-files">
          <div className="wg-row wg-files-heading">
            <CollapsibleTrigger className="wg-link">
              <ChevronDown size={14} aria-hidden />
              {label}
              <span className="wg-count">{matches.length}</span>
            </CollapsibleTrigger>
            {batch.length > 0 && !protectedBatch && <button
              disabled={blocked || s.truncated || conflicts.truncated || (!index && grouped) || paths.length > 100}
              className="wg-link ml-auto"
              onClick={() => void run(button, () => update(id, paths))}
            >
              {batch.length !== matches.length
                ? t('Stage non-conflicting files', '仅暂存无冲突文件', '僅暫存無衝突檔案')
                : query.trim() ? (index ? t('Unstage','取消暂存','取消暫存') : t('Stage','暂存','暫存')) + ' · ' + batch.length
                : index
                ? t('Unstage all', '取消全部暂存', '取消全部暫存')
                : t('Stage all', '暂存全部', '暫存全部')}
            </button>}
          </div>
          <CollapsibleContent className="codepro-disclosure-content">
            <GitFileRows items={matches}>{(f) => {
              if (f.indexStatus === '?' && f.path.endsWith('/')) return (
                <div key={f.path} className="wg-row wg-file">
                  <span className="truncate" title={f.path}>{f.path}</span>
                  <small className="wg-muted shrink-0">{t('New folder', '新增文件夹', '新增資料夾')}</small>
                </div>
              );
              const code = index ? f.indexStatus : f.worktreeStatus;
              const [StatusIcon, status, color] =
                unresolved.has(f.path) ? [AlertCircle, t('Conflict', '冲突', '衝突'), 'wg-danger'] as const
                : code === 'D' ? [Minus, t('Deleted', '删除', '刪除'), 'wg-danger'] as const
                : code === '?' || code === 'A' ? [Plus, t('Added', '新增', '新增'), 'wg-ok'] as const
                : code === 'R' ? [ArrowRightLeft, t('Renamed', '重命名', '重新命名'), 'wg-blue'] as const
                : [Pencil, t('Edited', '修改', '修改'), 'wg-edited'] as const;
              const fileAction = !index && stagedPaths.has(f.path) ? restage : button;
              const protectedVersion = protectedPaths.has(f.path) && (index || !restageable.has(f.path));
              const filenameStart = f.path.lastIndexOf('/') + 1;
              return (
                <div className="wg-row wg-file" key={f.path}>
                  <span className={`wg-change-kind ${color}`} role="img" aria-label={status} title={status}>
                    <StatusIcon size={StatusIcon === Pencil ? 12 : 15} strokeWidth={2.6} aria-hidden />
                  </span>
                  <button
                    className="wg-main"
                    title={f.path}
                    disabled={!id}
                    onClick={() => review({ kind: index ? 'staged' : 'unstaged' }, f.path)}
                  >
                    <span dir="rtl" className="min-w-0 flex-1 truncate text-left">
                      <bdi dir="ltr">
                        <span className="text-text-secondary">{f.path.slice(0, filenameStart)}</span>
                        {f.path.slice(filenameStart)}
                      </bdi>
                    </span>
                  </button>
                  {unresolved.has(f.path) ? conflictActions(f.path) : protectedVersion ? (
                    index && <button className="wg-link wg-blue shrink-0" disabled={!id}
                      onClick={() => review({ kind: 'staged' }, f.path)}>
                      {t('Review staged', '查看暂存版', '檢視暫存版')}
                    </button>
                  ) : <button
                    className={index ? 'wg-file-action' : 'wg-file-action wg-primary'}
                    disabled={blocked || (!index && conflict && unsaved)}
                    aria-label={fileAction + ' ' + f.path}
                    onClick={() => void run(fileAction, () => update(id, index ? indexPaths([f]) : [f.path]))}
                  >
                    {fileAction}
                  </button>}
                </div>
              );
            }}</GitFileRows>
          </CollapsibleContent>
        </Collapsible>
      )
    );
  };
  const groupLabel = t('Group by stage','按暂存状态分组','按暫存狀態分組');
  const groupControl = workSelection && (
    <button className="wb-icon" disabled={!!action} title={groupLabel} aria-label={groupLabel}
      onClick={() => setByStage(true)}><ListFilter size={16} /></button>
  );
  const fileTools = (
    <>
      {(s.entries.length > 8 || query) && <div className="wg-row wg-filter-row">
        <div className="wg-search">
          <Search size={15} />
          <input value={query} onChange={e=>setQuery(e.target.value)} placeholder={t('Filter files or paths','筛选文件或路径','篩選檔案或路徑')} />
          {query && <button className="wb-icon" aria-label={t('Clear','清除','清除')} onClick={()=>setQuery('')}><X size={14}/></button>}
        </div>
        {groupControl}
      </div>}
      {query && !s.entries.some(f=>f.path.toLowerCase().includes(filter)) &&
        <p className="wg-muted">{t('No matching files','没有匹配的文件','沒有相符的檔案')}</p>}
      {hiddenStaged > 0 && (
        <button className="wg-link wg-blue" onClick={() => setQuery('')}>
          {t(
            hiddenStaged + ' staged outside filter · Show all',
            '另有 ' + hiddenStaged + ' 项已暂存 · 清除筛选',
            '另有 ' + hiddenStaged + ' 項已暫存 · 清除篩選'
          )}
        </button>
      )}
    </>
  );
  const conflictActions = (path: string) => id && (unresolved.has(path) || restageable.has(path)) && (
    <>
      {unresolved.has(path) && <button className="wg-link wg-blue shrink-0" aria-label={t('Open file', '打开文件', '開啟檔案') + ' ' + path}
        title={t('Open file', '打开文件', '開啟檔案')}
        onClick={() => openWorkspaceFile({ sessionId: id, filePath: path })}>
        {t('Open', '打开', '開啟')}
      </button>}
      <button className="wg-btn" disabled={blocked || unsaved}
        title={unsaved ? saveReason : undefined}
        onClick={() => void run(t('Staging','正在暂存','正在暫存'),
          () => git.stageGitPaths(id, [path]), { staging: true })}>
        {unresolved.has(path) ? t('Stage', '暂存', '暫存') : restage}
      </button>
    </>
  );
  const conflictInList = nextConflict && !detailOnly && (
    (timeline && !preview && s.entries.slice(0, activityPreviewSize).some(file => file.path === nextConflict)) ||
    (tab === 'work' && nextConflict.toLowerCase().includes(filter) && changed.some(file => file.path === nextConflict))
  );
  const activity = (
    <GitActivity key={historyKey} scope={scope} entries={s.entries}
      conflicts={unresolved} conflictActions={conflictActions} staged={stagedPaths} truncated={s.truncated} review={review}
      revision={localRevision} onWork={() => setTab('work')}
      preparing={preparing || workSelection} composer={composer}
      workspace={workSelection} filter={preparing || workSelection ? filter : ''}
      tools={(preparing || workSelection) && fileTools}
      groupControl={s.entries.length <= 8 && !query && groupControl}
      onPrepare={canPrepare ? () => unified ? setPreparingKey(historyKey) : setTab('work') : undefined}
      queue={selectionQueue} snapshot={snapshot} recheck={recheck} onReviewPending={setReviewPending}>
      {preparing && notice}
    </GitActivity>
  );
  const historyNotice =
    metadata === null ? (
      <div className="wg-row wg-error" role="alert">
        {t('Cannot load repository history', '未能加载分支和提交记录', '未能載入分支和提交紀錄')}
        <button className="wg-link ml-auto" onClick={() => setRecheck((n) => n + 1)}>
          {t('Retry', '重试', '重試')}
        </button>
      </div>
    ) : !metadata ? (
      <ReviewLoading />
    ) : null;
  const ci = remote?.ref?.target.statusCheckRollup?.state;
  const isPR = tab === 'pr';
  const entries = isPR
    ? remote?.pullRequests.nodes.map((pr) => ({ item: pr, pr }))
    : remote?.issues.nodes.map((item) => ({ item, pr: undefined }));
  const emptyList = entries?.length === 0;
  const resultList = entries?.filter(({ item, pr }) =>
    [item.title, '#' + item.number, pr?.headRefName, item.author?.login].some(value =>
      value?.toLowerCase().includes(filter)));
  const selectedItem = entries?.find(({item}) => item.number === itemNumber);
  const itemUrl = (number: number) => origin + (isPR ? '/pull/' : '/issues/') + number;
  const itemMeta = (item: NonNullable<typeof entries>[number]['item']) =>
    [item.author?.login, item.updatedAt && new Date(item.updatedAt).toLocaleDateString(),
      item.comments && t(item.comments.totalCount + ' comments', item.comments.totalCount + ' 条评论', item.comments.totalCount + ' 則留言')]
      .filter(Boolean).join(' · ');
  const checkPR = remote?.pullRequests.nodes.find(pr => pr.headRefOid === remoteHead && pr.headRefName === c.branch);
  const ListIcon = isPR ? GitPullRequest : CircleDot;
  const check =
    ci === 'SUCCESS'
      ? { icon: CheckCircle2, tone: 'wg-ok', label: t('Checks passed', '检查通过', '檢查通過') }
      : ci === 'PENDING' || ci === 'EXPECTED'
        ? { icon: Clock3, tone: 'wg-blue', label: t('Pending', '等待检查', '等待檢查') }
        : ci === 'FAILURE' || ci === 'ERROR'
          ? { icon: AlertCircle, tone: 'wg-danger', label: t('Checks failed', '检查未通过', '檢查未通過') }
          : null;
  const checks = isPR && check && remoteHead && (!selectedItem || selectedItem.pr === checkPR) &&
    (!query || resultList?.some(entry => entry.pr === checkPR)) && (
    <div className="wg-row wg-checks wg-muted">
      <check.icon size={15} className={check.tone} aria-hidden />
      <span title={c.branch} className={check.tone}>{check.label}</span>
      <small title={remoteHead}>{checkPR && '#' + checkPR.number + ' · '}{remoteHead.slice(0, 7)}</small>
      <button className="wg-link ml-auto" onClick={() => web(`${origin}/commit/${remoteHead}/checks`)}>
        {t('View details', '查看详情', '檢視詳情')} <ArrowUpRight size={14} aria-hidden />
      </button>
    </div>
  );
  const viewAll = (
    <button
      className="wg-link wg-muted mt-2"
      onClick={() => web(origin + (isPR ? '/pulls' : '/issues'))}
    >
      {isPR ? t('All pull requests', '全部 PR', '全部 PR') : t('All issues', '全部 Issue', '全部 Issue')}
      <ArrowUpRight size={14} aria-hidden />
    </button>
  );
  const createUrl = isPR
    ? compareBranch && !hasCurrentPR && compareBranch + '?expand=1'
    : origin + '/issues/new';
  const createItem = createUrl && (
    <button
      className={emptyList ? 'wg-btn' : 'wg-link wg-blue ml-auto max-w-[60%]'}
      title={isPR ? base : undefined}
      onClick={() => web(createUrl)}
    >
      <Plus size={14} aria-hidden />
      <span className="truncate">
        {isPR
          ? t('Create PR to ' + base, '创建 PR 到 ' + base, '建立 PR 到 ' + base)
          : t('New issue', '新建 Issue', '新增 Issue')}
      </span>
    </button>
  );
  return (
    <section
      className="wg wg-panel"
      data-wide={wide}
      aria-label="GitHub"
      onClick={(event) => setPointerOpen(event.detail > 0)}
    >
      {project.status}
      <div className="wg-context">
        <div className="wg-row wg-repo">
          {picker ? <>
            <button className="wb-icon" disabled={!c.slug} onClick={() => web(origin)} title={title} aria-label={title}>
              <Github size={16} />
            </button>
            {picker(repoName)}
          </> : (
            <button className="wg-main" disabled={!c.slug} onClick={() => web(origin)} title={title} aria-label={title}>
              <Github size={16} />
              {repoName}
              {c.slug && <ArrowUpRight size={14} />}
            </button>
          )}
          <button
            className="wb-icon"
            title={t('Refresh', '刷新仓库', '重新整理倉庫')}
            onClick={reload}
            disabled={pending}
          >
            {compactStatus && ((action && !indexOnly) || checkingRemote)
              ? <LoaderCircle size={15} className="wg-progress motion-safe:animate-spin" aria-label={action || relationLabel} />
              : <RefreshCw size={15} className={pending ? 'motion-safe:animate-spin' : ''} />}
          </button>
          <Popover.Root open={repoDetails} onOpenChange={setRepoDetails}>
            <Popover.Trigger className="wb-icon" title={detailsLabel} aria-label={detailsLabel}>
              <Ellipsis size={17} />
            </Popover.Trigger>
            <Popover.Portal>
              <Popover.Content className="wg wg-float wg-repo-details no-drag" align="end"
                sideOffset={5} collisionPadding={10} aria-label={detailsLabel} data-pointer={pointerOpen || undefined}>
                <strong dir="auto">{title}</strong>
                {synced && <div className="wg-row">
                  <small>{t('Commits match', '提交已同步', '提交已同步')} · {head?.slice(0, 7)}</small>
                  {cloud?.data && <small className="ml-auto">{new Date(cloud.time).toLocaleTimeString([], { hour12: false })}</small>}
                </div>}
                {project.cloneButton}
                {c.noRemotes && browse}
                <button className="wg-link" aria-pressed={tab === 'work'} onClick={() => {
                  setRepoDetails(false);
                  setTab('work');
                }}>
                  <Files size={15} /> {workspaceLabel}
                  {!!count && <small>{count}{(grouped || s.truncated) && '+'}</small>}
                </button>
                {synced && compare}
              </Popover.Content>
            </Popover.Portal>
          </Popover.Root>
        </div>
        {openChat}
        {project.linkButtons}
        <Popover.Root open={branches} onOpenChange={open => {
          if (open) { setBranchSearch(''); setCreatingBranch(false); }
          setBranches(open);
        }}>
          <Popover.Anchor asChild>
            <div className="wg-row wg-toolbar" data-home={timeline}>
              <Popover.Trigger
                className="wg-main wg-branch"
                title={
                  t('Switch or create branch', '切换或新建分支', '切換或新增分支') + ' · ' + branch
                }
              >
                <GitBranch size={15} />
                <span className="truncate">{branch}</span>
                <ChevronDown size={14} />
              </Popover.Trigger>
              <div className="wg-nav">
                {([
                  ['history', timelineLabel, ChevronLeft, t('Timeline', '动态', '動態')],
                  ['pr', t('PR & checks','PR 与检查','PR 與檢查'), GitPullRequest, 'PR'],
                  ['issues', 'Issues', CircleDot, 'Issues'],
                ] as const).map(([page,label,Icon,caption]) => (page === 'history' ? timeline : c.noRemotes) ? null : (
                  <button key={page} title={label} aria-label={label} aria-pressed={tab === page}
                    onClick={() => { if (page === tab && itemNumber) setItemNumber(undefined); else setTab(page); }}>
                    <Icon size={15} aria-hidden />{caption}
                  </button>
                ))}
              </div>
            </div>
          </Popover.Anchor>
          <Popover.Portal>
            <Popover.Content
              className="wg wg-float wg-picker no-drag"
              data-pointer={pointerOpen || undefined}
              aria-label={t('Branches', '分支', '分支')}
              align="start"
              sideOffset={6}
              collisionPadding={10}
            >
              {creatingBranch ? (
                <form className="wg-new-branch" onSubmit={event => {
                  event.preventDefault();
                  if (name.trim() && !blocked && !conflict && !unsaved)
                    void run(t('Creating branch', '新建分支', '新增分支'), async () => {
                      await git.createGitBranch(id, name.trim());
                      setBranches(false);
                    });
                }}>
                  <div className="wg-row">
                    <button type="button" className="wb-icon" aria-label={t('Back','返回','返回')}
                      onClick={() => { setName(''); setCreatingBranch(false); }}>
                      <ArrowLeft size={15} />
                    </button>
                    <strong>{t('New branch','新建分支','新增分支')}</strong>
                  </div>
                  <input autoFocus value={name}
                    aria-label={t('New branch name', '新分支名称', '新分支名稱')}
                    placeholder={t('New branch name', '新分支名称', '新分支名稱')}
                    onChange={e => { setName(e.target.value); if (problem) setProblem(''); }} />
                  <div className="wg-row">
                    <small className="truncate" title={branch}>{t('From','基于','基於')} {branch}</small>
                    <button className="wg-btn wg-primary ml-auto" disabled={!name.trim() || blocked || conflict || unsaved}>
                      {t('Create and switch', '新建并切换', '新增並切換')}
                    </button>
                  </div>
                </form>
              ) : (
                <div className="wg-row wg-branch-tools">
                  <div className="wg-search">
                    <Search size={15} />
                    <input value={branchSearch} placeholder={t('Search branches', '搜索分支', '搜尋分支')}
                      aria-label={t('Search branches', '搜索分支', '搜尋分支')}
                      onChange={event => setBranchSearch(event.target.value)} />
                    {branchSearch && <button className="wb-icon" onClick={() => setBranchSearch('')}
                      aria-label={t('Clear','清除','清除')}><X size={14} /></button>}
                  </div>
                  <button className="wg-link wg-blue" disabled={blocked || conflict || unsaved}
                    onClick={() => { setName(''); setCreatingBranch(true); }}>
                    <Plus size={14} />{t('New branch','新建分支','新增分支')}
                  </button>
                </div>
              )}
              {problem && <div className="wg-error" role="alert">{problem}</div>}
              {historyNotice}
              {unsaved && <small>{t('Save open files before switching branches.', '请先保存编辑中的文件，再切换分支。', '請先儲存編輯中的檔案，再切換分支。')}</small>}
              {!creatingBranch && <div key={branchQuery} className="wg-branch-list">
                {(currentMatches || !!localMatches.length) && <strong className="wg-section">{t('Local branches', '本地分支', '本機分支')}</strong>}
                {currentMatches && <div className="wg-row wg-file wg-current">
                  <button className="wg-main" onClick={() => browseBranch()}>
                    {branch}
                  </button>
                  <small>{head ? t('Current', '当前', '目前') : t('No commits', '暂无提交', '暫無提交')}</small>
                </div>}
                {localMatches.map((b) => (
                    <div className="wg-row wg-file" key={b}>
                      <button
                        className="wg-main truncate"
                        title={t('Preview', '预览', '預覽') + ' · ' + b}
                        onClick={() => browseBranch(b)}
                      >
                        {b}
                      </button>
                      <button
                        className="wg-link"
                        disabled={!id}
                        onClick={() => {
                          setBranches(false);
                          review({ kind: 'branch', ref: b });
                        }}
                      >
                        {t('Compare', '对比', '比較')}
                      </button>
                      <button
                        className="wg-link"
                        disabled={blocked || conflict || unsaved}
                        onClick={() => {
                          setBranches(false);
                          void run(t('Switch', '切换', '切換'), () => git.switchGitBranch(id, b));
                        }}
                      >
                        {t('Switch', '切换', '切換')}
                      </button>
                    </div>
                  ))}
                {!currentMatches && !localMatches.length && !remoteMatches.length && metadata && (!c.slug || remoteList) &&
                  <p className="wg-muted p-2">{t('No matching branches', '没有匹配的分支', '沒有相符的分支')}</p>}
                {c.slug && (!remoteList || !branchQuery || !!remoteMatches.length) && <>
                  <strong className="wg-section">{t('Remote branches', '远端分支', '遠端分支')} · {c.remote}</strong>
                  {offline ?? (remoteList === undefined ? (
                    <small className="wg-row wg-progress"><LoaderCircle size={14} className="motion-safe:animate-spin" />
                      {t('Checking GitHub…', '正在核对 GitHub…', '正在核對 GitHub…')}</small>
                  ) : !remoteList ? (
                    <button className="wg-link" onClick={() => setRecheck(n => n + 1)}>
                      <RefreshCw size={14} />{t('Could not load branches · Retry', '读取远端分支失败 · 重试', '讀取遠端分支失敗 · 重試')}
                    </button>
                  ) : remoteList.tips.length === 0 ? (
                    <small>{t('No remote branches', '暂无远端分支', '暫無遠端分支')}</small>
                  ) : remoteMatches.map(({ name: b, head: tip }) => {
                    const existing = (head && b === branch) || metadata?.branches?.includes(b);
                    return (
                      <div className="wg-row wg-file" key={c.remote + '/' + b}>
                        <button className="wg-main wg-remote-name" title={c.remote + '/' + b + ' · ' + tip.slice(0, 7)}
                          onClick={() => web(origin + '/tree/' + branchPath(b))}>
                          <span className="truncate">{b}</span>
                          <ArrowUpRight size={12} />
                        </button>
                        {existing ? <small>{t('Local copy', '本地已有', '本機已有')}</small> : (
                          <ActionHint reason={busyReason || saveReason || (!metadata
                            ? t('Refresh the local branch list first', '请先刷新本地分支列表', '請先重新整理本機分支清單') : undefined)}>
                            <button className="wg-link" disabled={!!busyReason || !!saveReason || !metadata}
                              onClick={() => {
                                setBranches(false);
                                void run(t('Fetching branch', '正在获取分支', '正在取得分支'),
                                  () => git.switchGitBranch(id, b, { remote: c.remote, head: tip }));
                              }}>
                              {t('Track & switch', '跟踪并切换', '追蹤並切換')}
                            </button>
                          </ActionHint>
                        )}
                      </div>
                    );
                  }))}
                </>}
              </div>}
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
        <Popover.Root
          open={!!decision}
          onOpenChange={(open) => {
            if (!open) setDecision(undefined);
          }}
        >
          <Popover.Anchor asChild>
            <div className="wg-status" role="status" data-quiet={(conflict || c.noRemotes) && (!action || indexOnly) && !c.separatePushTarget && !s.detached} hidden={compactStatus}>
              <div
                className={
                  'wg-row ' +
                  (action || checkingRemote ? 'wg-progress' : showLocalChanges ? 'wg-blue' : synced ? 'wg-ok' : relation ? 'wg-blue' : '')
                }
              >
                {awaitingReview ? <Clock3 size={15} aria-hidden /> : action || checkingRemote ? (
                  <LoaderCircle size={15} className="shrink-0 motion-safe:animate-spin" aria-hidden />
                ) : (
                  <StatusIcon size={15} aria-hidden />
                )}
                <strong title={relationLabel}>
                  {awaitingReview ? t('Awaiting confirmation', '等待确认', '等待確認')
                    : action || (showLocalChanges ? localLabel : synced ? t('Commits match', '提交已同步', '提交已同步') : relationLabel)}
                </strong>
                {!conflict && !c.noRemotes && (!synced || c.separatePushTarget) && <div className="wg-row wg-sync ml-auto">
              <ActionHint side="bottom" reason={upToDate ? undefined : pullReason}>
                <button
                  className={initialTip || relation === 'behind' || needsPull || mergeUpstream ? 'wg-btn wg-blue' : 'wg-btn'}
                  disabled={upToDate || !!pullReason}
                  onClick={() => initialTip
                    ? void run(t('Fetching branch', '正在获取分支', '正在取得分支'),
                        () => git.switchGitBranch(id, c.branch, { remote: c.remote, head: initialTip }))
                    : void run(mergeUpstream ? t('Merging', '正在合并', '正在合併')
                        : t('Pulling', '正在拉取', '正在拉取'), pullUpstream, { invalidateRemote: true })}
                >
                  <ArrowDown size={14} />
                  {initialTip ? t('Get code', '获取代码', '取得程式碼')
                    : mergeUpstream ? t('Merge', '合并', '合併') : pull}
                </button>
              </ActionHint>
              <ActionHint side="bottom" reason={pushUpToDate ? undefined : pushReason}>
                <button
                  className={
                    relation === 'ahead' || relation === 'unpublished'
                      ? 'wg-btn wg-blue'
                      : 'wg-btn'
                  }
                  disabled={pushUpToDate || !!pushReason}
                  onClick={(e) => void pushPreview(e.currentTarget)}
                >
                  <ArrowUp size={14} />
                  {push}
                </button>
              </ActionHint>
                </div>}
              </div>
              {!synced && !c.noRemotes && !conflict && <div className="wg-row wg-refs">
                {cloud?.data && (
                  <small className="wg-time">
                    {new Date(cloud.time).toLocaleTimeString([], { hour12: false })}
                  </small>
                )}

                <small>
                  {t('Local', '本地', '本機')} {head?.slice(0, 7) || '—'}
                </small>
                <small>
                  {!c.slug && c.tracking
                    ? t('Last fetched', '上次获取', '上次取得') + ' ' + c.tracking.slice(0, 7)
                    : t('Remote', '远端', '遠端') + ' ' + (remoteHead?.slice(0, 7) ||
                    (c.slug && !s.detached && !cloud ? t('Checking…', '核对中', '核對中') : '—'))}
                </small>
                {compare}
              </div>}
            </div>
          </Popover.Anchor>
          <Popover.Portal>
            <Popover.Content
              className="wg wg-float no-drag"
              align="start"
              sideOffset={6}
              collisionPadding={10}
              aria-label={decision?.title}
              data-pointer={pointerOpen || undefined}
              onEscapeKeyDown={(event) => {
                event.preventDefault();
                cancelDecision();
              }}
            >
              {decision && (
                <div className="wg-confirm" role="group" aria-label={decision.title}>
                  <strong>{decision.title}</strong>
                  {decision.destination}
                  <div className="wg-decision">{decision.body}</div>
                  {decisionStale && (
                    <div className="wg-error">
                      {t(
                        'Review changes again',
                        '状态已变化，请重新核对',
                        '狀態已變化，請重新核對'
                      )}
                    </div>
                  )}
                  <div className="wg-row justify-end">
                    <button className="wg-btn" onClick={cancelDecision}>
                      {t('Cancel', '取消', '取消')}
                    </button>
                    <button
                      className="wg-btn wg-primary"
                      disabled={blocked || !!decisionStale}
                      onClick={() => {
                        setDecision(undefined);
                        void run(decision.progress ?? decision.action, decision.run, { invalidateRemote: decision.invalidateRemote });
                      }}
                    >
                      {decision.action}
                    </button>
                  </div>
                </div>
              )}
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
      </div>
        {verifiedPush?.version === version && (!synced || c.separatePushTarget) && (
          <small className="wg-muted break-all">
            {t('Push target up to date', '推送目标已是最新', '推送目標已是最新')} · {verifiedPush.target}
          </small>
        )}
        {!preparing && notice}
        {conflict && (
          <div className="wg-recovery" data-unresolved={conflicts.hasConflicts}>
            <div className="wg-row">
              <AlertCircle size={15} />
              {conflicts.hasConflicts
                ? t('Resolve conflicts', '处理冲突', '處理衝突') + ' · ' + conflicts.totalConflicts
                : <button className="wg-link wg-blue" onClick={() => review({ kind: 'staged' })}>
                    {t('Review staged content before continuing', '继续前请核对暂存内容', '繼續前請核對暫存內容')}
                  </button>}
            </div>
            {conflicts.hasConflicts && <>
              <small>{t('Resolve the conflict, save, then stage the file.', '先解决冲突并保存，再暂存文件。', '先解決衝突並儲存，再暫存檔案。')}</small>
              {nextConflict && id && !conflictInList && (
                <div className="wg-row">
                  <span className="truncate flex-1" title={nextConflict}>{nextConflict}</span>
                  {conflictActions(nextConflict)}
                </div>
              )}
            </>}
            {git.GIT_CONFLICT_OPERATIONS.map(
              (op) =>
                op === conflicts.operation && (
                  <div className="wg-row wg-recovery-actions" key={op}>
                    {!conflicts.hasConflicts && <button
                      disabled={blocked || unsaved}
                      className="wg-btn wg-primary"
                      onClick={() => void run(t('Continuing…', '正在继续…', '正在繼續…'), () => git.continueGitConflict(id, op))}
                    >
                      {t('Continue', '继续', '繼續')}
                    </button>}
                    <button
                      disabled={blocked || unsaved}
                      className="wg-link"
                      onClick={(event) => {
                        const trigger = event.currentTarget;
                        void run(op, async () => {
                          const v = await git.previewGitConflictAbort(id);
                          if (v.blockedReasons.length) throw Error(v.blockedReasons.join(' · '));
                          if (!trigger.isConnected) return;
                          setDecision({
                            trigger,
                            title: t('Abort operation', '中止当前操作', '中止目前操作'),
                            version,
                            body: (
                              <>
                                <p>{t('This can discard your conflict resolutions.', '中止后，已做的冲突处理可能丢失。', '中止後，已做的衝突處理可能遺失。')}</p>
                                <div className="wg-paths">
                                  {v.changedPaths.map(path => <div key={path} dir="auto">{path}</div>)}
                                </div>
                                {[[t('Working tree', '工作区差异', '工作區差異'), v.workingDiff, v.workingDiffTruncated],
                                  [t('Staged', '暂存区差异', '暫存區差異'), v.stagedDiff, v.stagedDiffTruncated]
                                ].map(([label, diff, clipped]) => (diff || clipped) && (
                                  <details key={String(label)} className="wg-diff-preview">
                                    <summary>{label}<ChevronRight size={14} /></summary>
                                    {clipped && <small>{t('Partial diff', '仅显示部分差异', '僅顯示部分差異')}</small>}
                                    <pre>{diff}</pre>
                                  </details>
                                ))}
                              </>
                            ),
                            action: t('Abort', '中止', '中止'),
                            run: () => git.abortGitConflict(id, v),
                          });
                        });
                      }}
                    >
                      {t('Abort', '中止', '中止')}
                    </button>
                  </div>
                )
            )}
          </div>
        )}

      <div className="wg-layout" data-split={split}>
        <div
          key={tab + JSON.stringify([branch, preview, isPR ? itemNumber : undefined])}
          ref={pane}
          className="wg-pane"
          data-editing={preparing || workSelection || (tab === 'work' && showComposer)}
          role="region"
          aria-label={timeline ? timelineLabel : tab === 'work' ? workspaceLabel : isPR ? t('PR & checks', 'PR 与检查', 'PR 與檢查') : 'Issues'}
          onScrollCapture={position ? (event) => {
            const viewport = event.target;
            if (!event.currentTarget.hidden && viewport instanceof HTMLElement &&
              (viewport === event.currentTarget || (!timeline && viewport.hasAttribute('data-review-viewport')))) {
              position.key = positionKey;
              position.top = viewport.scrollTop;
            }
          } : undefined}
          hidden={detailOnly}
        >
          {tab === 'work' ? (
            <>
              {!workSelection && <div className="wg-row wg-work-intro">
                <strong>{workspaceLabel}</strong>
                {unified && <button type="button" className="wg-link ml-auto" disabled={!!action}
                  onClick={() => setByStage(false)}>
                  {t('Select files','勾选文件','勾選檔案')}
                </button>}
              </div>}
              {grouped && <div className="wg-muted">
                {t('New folders are grouped. Refresh to retry listing individual files.', '新增文件夹已合并显示。可刷新重试读取完整列表。', '新增資料夾已合併顯示。可重新整理以重試讀取完整清單。')}
              </div>}
              {s.truncated && (
                <div className="wg-error">
                  {t('Showing first 2000 files', '只显示前 2000 个文件', '只顯示前 2000 個檔案')}
                </div>
              )}
              {workSelection ? activity : <>
                {fileTools}
                <div className="wg-group-list" data-review-viewport={showComposer || undefined}>
                  {protectedPaths.size > restageable.size && (
                    <p className="wg-muted">{t('Keep a copy of your working changes, then restore the staged version before unstaging.',
                      '暂存版与工作区不同。请先另存工作区改动，再将文件恢复为暂存版后取消暂存。',
                      '暫存版與工作區不同。請先另存工作區變更，再將檔案復原為暫存版後取消暫存。')}</p>
                  )}
                  {files(staged, true)}
                  {files(changed, false)}
                </div>
                {composer(staged.length)}
              </>}
              {!s.entries.length && !s.truncated && !conflict && (
                <div className="wg-clean">
                  <Files size={22} aria-hidden />
                  <span>{t('No local changes', '没有未提交的修改', '沒有未提交的修改')}</span>
                  {relation === 'behind' && (
                    <p className="wg-muted">
                      {t('Pull to update this branch.', '点「拉取」更新当前分支。', '點「拉取」更新目前分支。')}
                    </p>
                  )}
                  {head && (
                    <button className="wg-btn" onClick={() => setTab('history')}>
                      <History size={14} aria-hidden />
                      {t('View commit history', '查看提交记录', '檢視提交紀錄')}
                    </button>
                  )}
                </div>
              )}
              {!!s.entries.length && (!workSelection || !composerOpen) && reviewAll}
            </>
          ) : tab === 'history' ? (
            <>
              {preview && (
                <button className="wg-link wg-preview" onClick={() => browseBranch()}>
                  <ArrowLeft size={14} />
                  {t('Back to current', '回到当前', '回到目前')}{' '}
                  <span className="truncate">
                    {t('Preview', '预览', '預覽')} · {preview}
                  </span>
                </button>
              )}
              {!preview && activity}
              {!preparing && <>
                {historyNotice}
                <GitTimeline
                  data={metadata}
                  relation={
                    preview || (historyBase && history?.base !== historyBase) ? undefined : relation
                  }
                  current={!preview}
                  selected={visible?.id}
                  blocked={blocked || conflict || s.detached}
                  onSelect={(item) => {
                    select({ id: item.id });
                    setDrill(true);
                  }}
                  onUndo={(commit, trigger) => void revert(commit, trigger)}
                />
              </>}
            </>
          ) : !c.slug ? (
            browse
          ) : !entries ? (
            !cloud && !s.detached ? <ReviewLoading /> :
              <div className="wg-clean">
                <ListIcon size={22} aria-hidden />
                <span>{isPR ? t('Could not load PRs', 'PR 暂时无法加载', '暫時無法載入 PR') :
                  t('Could not load issues', 'Issue 暂时无法加载', '暫時無法載入 Issue')}</span>
                {offline ?? <button className="wg-btn" disabled={pending} onClick={reload}>
                  <RefreshCw size={14}/>{t('Retry','重新加载','重新載入')}
                </button>}
                {viewAll}
              </div>
          ) : (
            selectedItem?.pr ? (
              <div className="wg-topic">
                <div className="wg-row">
                  <button className="wg-link" onClick={() => setItemNumber(undefined)}>
                    <ArrowLeft size={14} />{t('Back','返回','返回')}
                  </button>
                  <small className="ml-auto">#{selectedItem.item.number}</small>
                </div>
                <h3 dir="auto">{selectedItem.item.title}</h3>
                <small>{itemMeta(selectedItem.item)}</small>
                <div className="wg-row"><GitBranch size={14}/><span>{selectedItem.pr.headRefName} → {selectedItem.pr.baseRefName}</span></div>
                {checks}
                <button className="wg-row wg-topic-files" onClick={()=>web(itemUrl(selectedItem.item.number) + '/files')}>
                  {selectedItem.pr.changedFiles} {t('Changed files','个文件改动','個檔案變更')}
                  <span className="wg-ok ml-auto">+{selectedItem.pr.additions}</span>
                  <span className="wg-danger">−{selectedItem.pr.deletions}</span><ArrowUpRight size={14}/>
                </button>
                <button className="wg-btn" onClick={() => web(itemUrl(selectedItem.item.number))}>
                  {t('Review on GitHub','在 GitHub 审查','在 GitHub 審查')} <ArrowUpRight size={14}/>
                </button>
              </div>
            ) : <>
              {isPR && createUrl && (relation === 'ahead' || relation === 'diverged') && <p className="wg-muted">
                {t('This PR excludes local commits until pushed.', '尚未推送的 ' + s.ahead + ' 个提交不会包含在此 PR 中。', '尚未推送的 ' + s.ahead + ' 個提交不會包含在此 PR 中。')}
              </p>}
              {emptyList ? (
                <>
                  <div className="wg-clean">
                    <ListIcon size={22} aria-hidden />
                    <span>
                      {isPR
                        ? t('No open pull requests', '暂无待处理的 PR', '暫無待處理的 PR')
                        : t('No open issues', '暂无待处理的 Issue', '暫無待處理的 Issue')}
                    </span>
                    {createItem}
                    {viewAll}
                  </div>
                  {checks}
                </>
              ) : (
                <>
                  <div className="wg-row wg-list-head">
                    <strong>{t('Open', '进行中', '進行中')}</strong>
                    {viewAll}
                    <button className="wb-icon ml-auto" aria-label={t('Search','搜索','搜尋')} aria-expanded={searching}
                      onClick={()=>{setSearching(!searching);setQuery('')}}>
                      {searching ? <X size={15}/> : <Search size={15}/>}
                    </button>
                    {createItem}
                  </div>
                  {searching && <div className="wg-search">
                    <input autoFocus value={query} placeholder={t('Filter recent items','筛选最近 10 项','篩選最近 10 項')}
                      onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{
                        if(e.key==='Escape'){e.stopPropagation();resetList()}
                      }} />
                  </div>}
                  {checks}
                  {query && !resultList?.length && <p className="wg-muted">{t('No matches','没有匹配项','沒有相符項目')}</p>}

                </>
              )}
              {resultList?.map(({ item, pr }) => {
                const name = '#' + item.number + ' ' + item.title;
                return (
                  <div key={item.number}>
                    <button
                      aria-expanded={pr ? undefined : selectedItem?.item.number === item.number}
                      className="wg-main wg-entry wg-discussion"
                      title={pr
                        ? `${name}\n${pr.headRefName} → ${pr.baseRefName} · ${pr.headRefOid.slice(0, 7)}`
                        : name
                      }
                      onClick={() => setItemNumber(itemNumber === item.number ? undefined : item.number)}
                    >
                      <ListIcon size={16} className="wg-ok" aria-hidden />
                      <span className="min-w-0 flex-1">
                        <span className="wg-title" dir="auto">{item.title}</span>
                        <small className="wg-meta">
                          <span>#{item.number}</span>
                          {pr && (
                            <>
                              <span className="truncate">{pr.headRefName}</span>
                              <ArrowRight size={12} />
                              <span className="truncate">{pr.baseRefName}</span>
                            </>
                          )}
                          {!pr && <span className="truncate">{itemMeta(item)}</span>}
                          <ChevronRight size={14} className="ml-auto" />
                        </small>
                      </span>
                    </button>
                    {!pr && selectedItem?.item.number === item.number && (
                      <button className="wg-link wg-blue wg-reply" onClick={() => web(itemUrl(item.number))}>
                        {t('Discuss on GitHub','在 GitHub 查看和回复','在 GitHub 檢視及回覆')} <ArrowUpRight size={14}/>
                      </button>
                    )}
                  </div>
                );
              })}

            </>
          )}
        </div>
        {detail || (split && <div className="wg wg-detail" />)}
      </div>
    </section>
  );
});
