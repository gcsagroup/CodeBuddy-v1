import { useCommitDraft } from './useCommitDraft';
import { GitFileRows } from './GitFileRows';
import * as Popover from '@radix-ui/react-popover';
import { memo, useState, useEffect, useLayoutEffect, useRef, useCallback, type ReactNode } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  CheckCircle2,
  Check,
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
import { Tooltip, TooltipContent, TooltipTrigger } from '../components/ui/Tooltip';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../components/ui/collapsible';
import type { Message } from '../types/message';
import { openConversationChange } from './conversationChangePanel';
import type { GitPage, GitDraft } from './workspacePanelStore';
import type { GitRange, PanelScope, PanelReply } from './workspacePanelTypes';
import { branchRelation, useGitOperation, useGitOverview } from './useGitOverview';
import { useReviewText } from './ReviewRange';
import { ReviewLoading } from './ReviewGit';
import './workspaceGit.css';
import { CommitDetail, GitTimeline } from './GitTimeline';
import { useGitHubProject } from './GitHubProjectButton';
import { gitFailure, isDiskFull } from './gitErrors';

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
  invalidateRemote?: boolean;
  run: () => Promise<unknown>;
  version: string;
};
const branchPath = (branch: string) => branch.split('/').map(encodeURIComponent).join('/');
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
  const [tab, setPage] = useState<GitPage>(initialPage ?? 'history');
  const setTab = (page: GitPage) => {
    if (tab === page) return;
    setPage(page);
    onPageChange?.(page);
  };
  const { local, cloud, error, pending, refresh } = useGitOverview(
    scope,
    active,
    messages,
    running,
    tab === 'work'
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
  const [verifiedPush, setVerifiedPush] = useState<{ version: string; target: string }>();
  useEffect(() => {
    if (!verifiedPush) return;
    const timer = window.setTimeout(() => setVerifiedPush(undefined), 6000);
    return () => window.clearTimeout(timer);
  }, [verifiedPush]);
  const [recheck, setRecheck] = useState(0);
  const afterAction = useCallback((invalidateRemote: boolean) => {
    setRecheck(n => n + 1);
    return refresh(invalidateRemote);
  }, [refresh]);
  const { action, linking, begin } = useGitOperation(scope.root, afterAction);
  const [problem, setProblem] = useState('');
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
      pane.current.scrollTop = position.key === positionKey ? position.top : 0;
    }
  }, [position, positionKey]);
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
    setPreview(undefined);
    select(undefined);
    setDrill(false);
    setBranches(false);
  }, [branch]);
  const draft = useCommitDraft(id, status, head);
  const { message, recoverable, editMessage } = draft;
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
          <div className="wg-row justify-between">
            <h3 className="wg-muted pl-2" aria-live="polite">{manualCheck && checking
              ? t('Checking folder…', '正在检查当前目录…', '正在檢查當前目錄…')
              : error ? t('Cannot read this repository', '仓库暂时无法读取', '倉庫暫時無法讀取')
              : manualCheck && !project.linkError ? t('Checked · No Git repository', '已刷新，未发现 Git 仓库', '已重新整理，未發現 Git 倉庫')
              : t('No Git repository in this workspace', '当前工作区没有 Git 仓库', '目前工作區沒有 Git 倉庫')}</h3>
            <button type="button" className="wb-icon" disabled={checking || linking} onClick={reload}
              title={t('Check this folder for a Git repository', '重新检查当前目录的 Git 仓库', '重新檢查當前目錄的 Git 倉庫')} aria-label={t('Refresh', '刷新', '重新整理')}>
              <RefreshCw size={15} className={checking ? 'motion-safe:animate-spin' : ''} />
            </button>
          </div>
          {project.cloneButton}
          {project.linkButtons}
        </div>
      </section>
    );
  const { checkout: c, status: s, conflicts } = local;
  const remote = cloud?.data;
  const relation = remote ? branchRelation(c, remote) : undefined;
  const unresolved = new Set(conflicts.conflicts.map(f => f.path));
  const changed = s.entries.filter((f) => f.worktreeStatus !== ' ');
  const staged = s.entries.filter((f) => !unresolved.has(f.path) && ![' ', '?'].includes(f.indexStatus));
  const conflict = conflicts.operation !== 'none';
  const blocked = !id || !!action || running;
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
  const run = async (label: string, op: () => Promise<unknown>, invalidateRemote = false) => {
    if (!id || running) return;
    const finish = begin(label);
    if (!finish) return;
    setVerifiedPush(undefined);
    setProblem('');
    try {
      await op();
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      // Cancelling a panel confirmation is a normal dismissal.
      if (/^(?:Error: )?Direct tool approval was declined\.$/.test(message)) return;
      setProblem(
        isDiskFull(e)
          ? t(
              'Disk full. Free up space, then refresh the repository to check the result.',
              '磁盘空间不足。请释放空间后刷新仓库，确认操作结果。',
              '磁碟空間不足。請釋出空間後重新整理儲存庫，確認操作結果。'
            )
          : gitFailure(message, t) ?? message
      );
    } finally {
      await finish(invalidateRemote);
    }
  };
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
        invalidateRemote: true,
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
            {v.paths.map((path) => (
              <small key={path}>{path}</small>
            ))}
          </>
        ),
        run: () => git.revertGitCommit(id, v.commit, v.preflightId),
      });
    });
  const remoteHead = remote?.ref?.target.oid;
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
        ? t('To push', '待推送', '待推送') + ' · ' + s.ahead
        : relation === 'behind'
          ? t('To pull', '待拉取', '待拉取') + ' · ' + s.behind
          : relation === 'diverged'
            ? t('Branches diverged', '双方都有新提交', '雙方都有新提交')
            : relation === 'changed'
              ? t('Remote differs · compare first', '远端有变化，先对比', '遠端有變化，先比較')
              : relation === 'unpublished'
                ? t('Branch not published', '分支尚未发布', '分支尚未發布')
                : s.detached
                  ? t('Detached HEAD', '未检出分支', '未簽出分支')
                  : !c.slug
                    ? t('Local repository', '本地仓库', '本機倉庫')
                    : cloud
                      ? t(
                          'GitHub unavailable · check login',
                          '远端未核实，检查 GitHub 登录',
                          '遠端未核實，檢查 GitHub 登入'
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
    : relation === 'behind' ? t('Pull remote changes first', '请先拉取远端更新', '請先拉取遠端更新')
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
  const StatusIcon = initialTip || relation === 'behind' ? CloudDownload
    : relation === 'ahead' || relation === 'unpublished' ? CloudUpload
    : synced ? CheckCircle2
    : relation ? GitCompare
    : !s.detached && c.slug ? AlertCircle : GitBranch;
  const showComposer = !!id && staged.length > 0 && !conflict && !s.detached;
  const title = c.slug || folder;
  const repoName = (
    <span className="min-w-0">
      <strong className="block truncate">{c.slug ? c.slug.split('/')[1] : title}</strong>
      {c.slug && <small className="truncate">{c.slug.split('/')[0]}</small>}
    </span>
  );
  const commitReason = busyReason || (
    draft.unreadable ? t('Could not restore the draft', '无法恢复提交说明', '無法恢復提交說明')
    : draft.loading ? t('Loading…', '加载中…', '載入中…')
    : s.truncated ? t('Refresh to load all changes', '请刷新并加载完整变更', '請重新整理並載入完整變更')
    : !staged.length ? t('Stage files to commit first', '请先暂存要提交的文件', '請先暫存要提交的檔案')
    : !message.trim() ? t('Enter a commit message', '请填写提交说明', '請填寫提交說明')
    : !s.commitPreflightId ? t('Refresh to verify staged changes', '请刷新以核对暂存内容', '請重新整理以核對暫存內容')
    : undefined
  );
  const reviewAll = (
    <button className="wg-link wg-review-all" disabled={!id} onClick={() => review({ kind: 'uncommitted' })}>
      <GitCompare size={14} />
      {t('All changes', '查看全部变更', '檢視所有變更')}
    </button>
  );
  const files = (list: git.GitStatusEntry[], index: boolean) => {
    const label = index ? t('Staged', '已暂存', '已暫存') : t('Unstaged', '未暂存', '未暫存');
    const button = index ? t('Unstage', '取消暂存', '取消暫存') : t('Stage', '暂存', '暫存');
    const update = index ? git.unstageGitPaths : git.stageGitPaths;
    const batch = list.filter(f => !unresolved.has(f.path));
    return (
      list.length > 0 && (
        <Collapsible defaultOpen className="wg-files">
          <div className="wg-row wg-files-heading">
            <CollapsibleTrigger className="wg-link">
              <ChevronDown size={14} aria-hidden />
              {label}
              <span className="wg-count">{list.length}</span>
            </CollapsibleTrigger>
            <button
              disabled={blocked || s.truncated || conflicts.truncated || (!index && grouped) || !batch.length || batch.length > 100}
              className="wg-link ml-auto"
              onClick={() => void run(button, () => update(id, batch.map((f) => f.path)))}
            >
              {index
                ? t('Unstage all', '取消全部暂存', '取消全部暫存')
                : t('Stage all', '暂存全部', '暫存全部')}
            </button>
          </div>
          <CollapsibleContent>
            <GitFileRows items={list}>{(f) => {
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
                  <button
                    className={index ? 'wg-file-action' : 'wg-file-action wg-primary'}
                    disabled={blocked}
                    aria-label={button + ' ' + f.path}
                    onClick={() => void run(button, () => update(id, [f.path]))}
                  >
                    {button}
                  </button>
                </div>
              );
            }}</GitFileRows>
          </CollapsibleContent>
        </Collapsible>
      )
    );
  };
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
  const ListIcon = isPR ? GitPullRequest : CircleDot;
  const check =
    ci === 'SUCCESS'
      ? { icon: CheckCircle2, tone: 'wg-ok', label: t('Checks passed', '检查通过', '檢查通過') }
      : ci === 'PENDING' || ci === 'EXPECTED'
        ? { icon: Clock3, tone: 'wg-blue', label: t('Pending', '等待检查', '等待檢查') }
        : ci === 'FAILURE' || ci === 'ERROR'
          ? { icon: AlertCircle, tone: 'wg-danger', label: t('Checks failed', '检查未通过', '檢查未通過') }
          : null;
  const checks = isPR && check && remoteHead && (
    <div className="wg-row wg-checks wg-muted">
      <check.icon size={15} className={check.tone} aria-hidden />
      <span title={c.branch} className={check.tone}>{check.label}</span>
      <small title={remoteHead}>{remoteHead.slice(0, 7)}</small>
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
      onClickCapture={(event) => setPointerOpen(event.detail > 0)}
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
          {project.cloneButton}
          <button
            className="wb-icon"
            title={t('Refresh', '刷新仓库', '重新整理倉庫')}
            onClick={reload}
            disabled={pending}
          >
            <RefreshCw size={15} className={pending ? 'animate-spin' : ''} />
          </button>
        </div>
        {openChat}
        {project.linkButtons}
        <Popover.Root open={branches} onOpenChange={setBranches}>
          <Popover.Anchor asChild>
            <div className="wg-row wg-toolbar">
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
              <ActionHint side="bottom" reason={upToDate ? undefined : pullReason}>
                <button
                  className={initialTip || relation === 'behind' ? 'wg-btn wg-blue' : 'wg-btn'}
                  disabled={upToDate || !!pullReason}
                  onClick={() => initialTip
                    ? void run(t('Fetching branch', '正在获取分支', '正在取得分支'),
                        () => git.switchGitBranch(id, c.branch, { remote: c.remote, head: initialTip }))
                    : void run(pull, () => git.pullGitBranch(id, { ...target, expected_head: remoteHead }))}
                >
                  <ArrowDown size={14} />
                  {initialTip ? t('Get code', '获取代码', '取得程式碼') : pull}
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
              <form
                className="wg-row"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (name.trim() && !blocked && !conflict && !unsaved)
                    void run(t('Creating branch', '新建分支', '新增分支'), async () => {
                      await git.createGitBranch(id, name);
                      setBranches(false);
                    });
                }}
              >
                <input
                  value={name}
                  aria-label={t('New branch name', '新分支名称', '新分支名稱')}
                  placeholder={t('New branch name', '新分支名称', '新分支名稱')}
                  onChange={(e) => {
                    setName(e.target.value);
                    if (problem) setProblem('');
                  }}
                />
                <button className="wg-btn" disabled={!name.trim() || blocked || conflict || unsaved}>
                  {t('Create and switch', '新建并切换', '新增並切換')}
                </button>
              </form>
              {problem && <div className="wg-error" role="alert">{problem}</div>}
              {historyNotice}
              <small>
                {unsaved
                  ? t('Save open files before switching branches.', '请先保存编辑中的文件，再切换分支。', '請先儲存編輯中的檔案，再切換分支。')
                  : t('Select a local branch to preview its history', '点击本地分支名预览提交记录', '點擊本機分支名預覽提交紀錄')}
              </small>
              <div className="wg-branch-list">
                <strong className="wg-section">{t('Local branches', '本地分支', '本機分支')}</strong>
                <div className="wg-row wg-file wg-current">
                  <Check size={14} aria-hidden />
                  <button className="wg-main" onClick={() => browseBranch()}>
                    {branch}
                  </button>
                  <small>{head ? t('Current', '当前', '目前') : t('No commits', '暂无提交', '暫無提交')}</small>
                </div>
                {metadata?.branches
                  ?.filter((b) => b !== branch)
                  .map((b) => (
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
                {c.slug && <>
                  <strong className="wg-section">{t('Remote branches', '远端分支', '遠端分支')} · {c.remote}</strong>
                  {offline ?? (remoteList === undefined ? (
                    <small className="wg-row"><LoaderCircle size={14} className="motion-safe:animate-spin" />
                      {t('Checking GitHub…', '正在核对 GitHub…', '正在核對 GitHub…')}</small>
                  ) : !remoteList ? (
                    <button className="wg-link" onClick={() => setRecheck(n => n + 1)}>
                      <RefreshCw size={14} />{t('Could not load branches · Retry', '读取远端分支失败 · 重试', '讀取遠端分支失敗 · 重試')}
                    </button>
                  ) : remoteList.tips.length === 0 ? (
                    <small>{t('No remote branches', '暂无远端分支', '暫無遠端分支')}</small>
                  ) : remoteList.tips.map(({ name: b, head: tip }) => {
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
              </div>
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
            <div className="wg-status" role="status">
              <div
                className={
                  'wg-row ' +
                  (action ? 'wg-blue' : relation === 'same' ? 'wg-ok' : relation ? 'wg-blue' : '')
                }
              >
                {action || (c.slug && !s.detached && !cloud) ? (
                  <LoaderCircle size={15} className="shrink-0 motion-safe:animate-spin" aria-hidden />
                ) : (
                  <StatusIcon size={15} aria-hidden />
                )}
                <strong title={relationLabel}>
                  {action || (synced ? t('Commits match', '提交已同步', '提交已同步') : relationLabel)}
                </strong>
                {cloud?.data && (
                  <small className="ml-auto">
                    {new Date(cloud.time).toLocaleTimeString([], { hour12: false })}
                  </small>
                )}
              </div>
              <div className="wg-row wg-refs">
                <small>
                  {t('Local', '本地', '本機')} {head?.slice(0, 7) || '—'}
                </small>
                <small>
                  {!c.slug && c.tracking
                    ? t('Last fetched', '上次获取', '上次取得') + ' ' + c.tracking.slice(0, 7)
                    : t('Remote', '远端', '遠端') + ' ' + (remoteHead?.slice(0, 7) ||
                    (c.slug && !s.detached && !cloud ? t('Checking…', '核对中', '核對中') : '—'))}
                </small>
                {compareUrl && (
                  <button
                    className="wg-link ml-auto"
                    onClick={() => web(compareUrl)}
                    aria-label={t('Compare on GitHub', '在 GitHub 对比', '在 GitHub 比較')}
                    title={t('Compare on GitHub', '在 GitHub 对比', '在 GitHub 比較')}
                  >
                    {t('Compare', '对比', '比較')}
                    <ArrowUpRight size={14} aria-hidden />
                  </button>
                )}
              </div>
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
                  {version !== decision.version && (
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
                      disabled={blocked || version !== decision.version}
                      onClick={() => {
                        setDecision(undefined);
                        void run(decision.action, decision.run, decision.invalidateRemote);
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
        {problem && !branches && (
          <div className="wg-error" role="alert">
            <button
              className="wb-icon float-right"
              aria-label={t('Dismiss', '关闭提示', '關閉提示')}
              onClick={() => setProblem('')}
            >
              <X size={14} />
            </button>
            {problem}
          </div>
        )}
        {conflict && (
          <div className="wg-group">
            <div className="wg-row">
              <AlertCircle size={15} />
              {conflicts.hasConflicts
                ? t('Resolve conflicts', '处理冲突', '處理衝突') + ' · ' + conflicts.totalConflicts
                : <button className="wg-link wg-blue" onClick={() => review({ kind: 'staged' })}>
                    {t('Review staged content before continuing', '继续前请核对暂存内容', '繼續前請核對暫存內容')}
                  </button>}
            </div>
            {conflicts.hasConflicts && <small className="wg-muted">
              {t('Stage resolved files individually. Stage all skips conflicts.', '处理后请逐个暂存冲突文件，暂存全部会跳过它们。', '處理後請逐個暫存衝突檔案，全部暫存會跳過它們。')}
            </small>}
            {git.GIT_CONFLICT_OPERATIONS.map(
              (op) =>
                op === conflicts.operation && (
                  <div className="wg-row" key={op}>
                    <button
                      disabled={blocked || conflicts.hasConflicts}
                      className="wg-btn"
                      onClick={() => void run(t('Continuing…', '正在继续…', '正在繼續…'), () => git.continueGitConflict(id, op))}
                    >
                      {t('Continue', '继续', '繼續')}
                    </button>
                    <button
                      disabled={blocked}
                      className="wg-btn"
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
                              <pre>
                                {v.workingDiff}\n{v.stagedDiff}
                              </pre>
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
        <div className="wg-nav">
          {(
            [
              [
                'work',
                t('Workspace', '工作区', '工作區') + (grouped ? ' •' : s.entries.length ? ' ' + s.entries.length + (s.truncated ? '+' : '') : ''),
              ],
              ['history', t('Timeline', '时间线', '時間線')],
              ['pr', t('PR & checks', 'PR 与检查', 'PR 與檢查')],
              ['issues', 'Issues'],
            ] as const
          ).map(([k, l]) => (
            <button
              aria-pressed={k === tab}
              key={k}
              onClick={() => setTab(k)}
            >
              {l}
            </button>
          ))}
        </div>
      <div className="wg-layout" data-split={split}>
        <div
          key={tab + JSON.stringify([branch, preview])}
          ref={pane}
          className="wg-pane"
          onScroll={position ? (event) => {
            if (!event.currentTarget.hidden) {
              position.key = positionKey;
              position.top = event.currentTarget.scrollTop;
            }
          } : undefined}
          hidden={detailOnly}
        >
          {tab === 'work' ? (
            <>
              {grouped && <div className="wg-muted">
                {t('New folders are grouped. Refresh to retry listing individual files.', '新增文件夹已合并显示。可刷新重试读取完整列表。', '新增資料夾已合併顯示。可重新整理以重試讀取完整清單。')}
              </div>}
              {s.truncated && (
                <div className="wg-error">
                  {t('Showing first 2000 files', '只显示前 2000 个文件', '只顯示前 2000 個檔案')}
                </div>
              )}
              <Collapsible open={showComposer}>
                <CollapsibleContent className="codepro-disclosure-content" inert={!showComposer}>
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
                    <textarea
                      value={message}
                      readOnly={!!action || draft.loading || draft.unreadable || !!recoverable}
                      aria-label={t('Commit message', '提交说明', '提交說明')}
                      rows={1}
                      onChange={(e) => { if (!e.currentTarget.readOnly) editMessage(e.target.value); }}
                      placeholder={t('Commit message', '简述这次改动', '簡述本次變更')}
                    />
                    <div className="wg-row">
                      {reviewAll}
                      <button className="wg-link ml-auto" disabled={!id} onClick={() => review({ kind: 'staged' })}>
                        {t(`${staged.length} staged`, `已暂存 ${staged.length} 个文件`, `已暫存 ${staged.length} 個檔案`)}
                      </button>
                      <ActionHint reason={commitReason}>
                        <button
                          className="wg-btn wg-primary"
                          disabled={!!commitReason}
                          onClick={() =>
                            void run(t('Committing', '正在提交', '正在提交'), async () => {
                              await git.commitStagedGitChanges(id, message, s.commitPreflightId!);
                              draft.committed();
                            })
                          }
                        >
                          {t('Commit', '提交', '提交')}
                        </button>
                      </ActionHint>
                    </div>
                  </div>
                </CollapsibleContent>
              </Collapsible>
              {files(staged, true)}
              {files(changed, false)}
              {!s.entries.length && !conflict && (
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
              {!!s.entries.length && !showComposer && reviewAll}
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
              {historyNotice}
              <GitTimeline
                data={metadata}
                relation={
                  preview || (historyBase && history?.base !== historyBase) ? undefined : relation
                }
                current={!preview}
                selected={visible?.id}
                total={s.entries.length}
                folders={folders}
                truncated={s.truncated}
                blocked={blocked || conflict || s.detached}
                onWork={() => setTab('work')}
                onSelect={(item) => {
                  select({ id: item.id });
                  setDrill(true);
                }}
                onUndo={(commit, trigger) => void revert(commit, trigger)}
              />
            </>
          ) : !c.slug ? (
            browse
          ) : offline ?? (
            <>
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
                  {checks}
                  <div className="wg-row wg-list-head">
                    <strong className="truncate">
                      {isPR
                        ? t('Open PRs', '待处理的 PR', '待處理的 PR')
                        : t('Open issues', '待处理的 Issue', '待處理的 Issue')}
                    </strong>
                    {createItem}
                  </div>
                  {!entries && !cloud && !s.detached && <ReviewLoading />}
                </>
              )}
              {entries?.map(({ item, pr }) => {
                const name = '#' + item.number + ' ' + item.title;
                return (
                  <button
                    key={item.number}
                    className="wg-main wg-entry wg-discussion"
                    title={pr
                      ? `${name}\n${pr.headRefName} → ${pr.baseRefName} · ${pr.headRefOid.slice(0, 7)}`
                      : name
                    }
                    onClick={() => web(origin + (pr ? '/pull/' : '/issues/') + item.number)}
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
                        <ArrowUpRight size={14} className="ml-auto" />
                      </small>
                    </span>
                  </button>
                );
              })}
              {!emptyList && viewAll}
            </>
          )}
        </div>
        {detail || (split && <div className="wg wg-detail" />)}
      </div>
    </section>
  );
});
