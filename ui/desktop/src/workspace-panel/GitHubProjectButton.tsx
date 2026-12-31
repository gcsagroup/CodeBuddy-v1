import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { FolderGit2, ArrowLeft, ChevronRight, CircleAlert, CircleCheck, Folder, Download, Github, Link2, LoaderCircle, LockKeyhole, X } from 'lucide-react';
import { Button } from '../components/ui/button';
import { getWorkspaceModeFromPath, withWorkspaceMode } from '../utils/navigationUtils';
import { setSidebarProjectVisible } from '../utils/sidebarProjects';
import { useReviewText } from './ReviewRange';
import { isDiskFull } from './gitErrors';
import type { GitDraft, ProjectDraft } from './workspacePanelStore';
import type { PanelReply, PanelScope } from './workspacePanelTypes';

export const OPEN_PROJECT_CLONE = 'codebuddy-open-project-clone';

type Link = NonNullable<PanelReply['githubLink']>;
type Page = ProjectDraft['page'] | 'retry';
type Clone = { source: string; owner?: ProjectDraft; cwd?: string; failure?: Link['failure'] };

// One outstanding clone per window. The IPC promise outlives the invoking panel and chat.
let clone: Clone | undefined;
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
function updateClone(next?: Clone) {
  clone = next;
  listeners.forEach(fn => fn());
}
async function startClone(source: string, owner?: ProjectDraft) {
  if (clone && !clone.failure) return;
  const job = { source, owner };
  updateClone(job);
  try {
    updateClone({ ...job, cwd: await window.electron.githubClone(source) });
  } catch (error) {
    updateClone({ ...job, failure: isDiskFull(error) ? 'disk' : 'request' });
  }
}

type CloneActions = {
  onOpen?: (cwd: string) => void;
  retry?: () => void;
  onFinish?: (opened: boolean) => void;
};
export function CloneStatus(props: CloneActions) {
  const job = useSyncExternalStore(subscribe, () => clone);
  return job ? <CloneResult job={job} {...props} /> : null;
}

function useOpenProject(onOpen?: (cwd: string) => void) {
  const navigate = useNavigate();
  const location = useLocation();
  return (cwd: string) => {
    setSidebarProjectVisible(cwd, true);
    window.dispatchEvent(new Event('codebuddy-project-folders-changed'));
    if (onOpen) onOpen(cwd);
    else navigate(withWorkspaceMode('/pair', getWorkspaceModeFromPath(location.pathname)), {
      state: { draftOnly: true, workingDir: cwd },
    });
  };
}

function CloneResult({ job, onOpen, retry, onFinish }: CloneActions & { job: Clone }) {
  const t = useReviewText();
  const openProject = useOpenProject(onOpen);
  const { cwd, source, failure } = job;
  function open() {
    if (!cwd) return;
    updateClone();
    onFinish?.(true);
    openProject(cwd);
  }
  const name = cwd?.split(/[\\/]/).pop() || source;
  // Keep the local copy suffix visible even in a narrow panel.
  const suffix = name.length > 18 ? name.slice(-10) : '';
  return (
    <div className="wb-clone-status w-full min-w-0 shrink-0 border-b border-border-primary py-2 text-left text-sm" role="status">
      <div className="flex items-center gap-2 text-xs text-text-secondary">
        {cwd ? <CircleCheck size={15} className="text-emerald-600" /> : failure
          ? <CircleAlert size={15} /> : <LoaderCircle className="motion-safe:animate-spin" size={15} />}
        <span className="mr-auto">{cwd ? t('Cloned', '已克隆', '已複製') : failure
          ? t('Clone failed', '克隆失败', '複製失敗') : t('Cloning…', '正在克隆…', '正在複製…')}</span>
        {cwd && <button className="inline-flex items-center gap-0.5 py-1 text-action hover:underline" type="button" onClick={open}>
          {t('Open project', '打开项目', '開啟專案')}<ChevronRight size={14} />
        </button>}
        {failure && retry && <button className="py-1 text-action hover:underline" type="button" onClick={retry}>{t('Retry', '重试', '重試')}</button>}
        {(cwd || (failure && retry)) && <button className="rounded-md p-1 hover:bg-background-secondary" type="button"
          onClick={() => { updateClone(); onFinish?.(false); }} aria-label={t('Dismiss', '关闭提示', '關閉提示')}><X size={15} /></button>}
      </div>
      <div className="mt-1 flex min-w-0 items-center text-text-primary" title={cwd ? source + '\n' + cwd : source}>
        <Folder size={15} className="mr-2 shrink-0 text-text-secondary" />
        <span className="truncate">{name.slice(0, name.length - suffix.length)}</span>
        {suffix && <span className="shrink-0">{suffix}</span>}
      </div>
    </div>
  );
}

type Options = {
  draft?: GitDraft;
  scope?: PanelScope;
  disabled?: boolean;
  revision?: number;
  linking?: boolean;
  beginLocal?: () => (() => Promise<void>) | undefined;
  beginLink?: () => (() => Promise<void>) | undefined;
  empty?: boolean;
  onOpen?: (cwd: string) => void;
  onDismiss?: () => void;
  onBack?: () => void;
};

function LocalRepository({ scope, disabled, beginLocal }: Options & { scope: PanelScope }) {
  const t = useReviewText();
  const open = useOpenProject();
  const [problem, setProblem] = useState('');
  const selection = useRef(0);
  const choose = async (button: HTMLButtonElement) => {
    const current = ++selection.current;
    setProblem('');
    try {
      const result = await window.electron.directoryChooser();
      const root = result.filePaths[0];
      if (result.canceled || !root || current !== selection.current || !button.isConnected) return;
      const reply = await window.electron.workspacePanel({
        action: 'review-git', scope: { sessionId: '', root }, overview: 'project',
      });
      if (!button.isConnected || current !== selection.current) return;
      if (reply.repository) open(root);
      else setProblem(t('Choose a Git repository root.', '请选择包含 .git 的仓库根目录。', '請選擇包含 .git 的儲存庫根目錄。'));
    } catch {
      if (current !== selection.current || !button.isConnected) return;
      setProblem(t('Could not open the repository.', '无法打开所选仓库。', '無法開啟所選儲存庫。'));
    }
  };
  const initialize = async () => {
    const finish = beginLocal?.();
    if (!finish) return;
    selection.current++;
    setProblem('');
    try {
      const result = await window.electron.workspacePanel({ scope, action: 'github-publish', mode: 'local', slug: '' });
      if (!result.githubLink?.linked) throw Error('Git initialization failed');
    } catch {
      setProblem(t('Could not initialize Git. Refresh the folder.', '初始化未完成，请刷新当前目录。', '初始化未完成，請重新整理目前目錄。'));
    } finally {
      await finish();
    }
  };
  return <>
    <button className="wg-setup-action" disabled={disabled} onClick={e => void choose(e.currentTarget)}>
      <Folder size={17} /><span>{t('Open local repository', '打开本地仓库', '開啟本機儲存庫')}
      <small>{t('In a subfolder? Choose the repository root.', '如果当前是子目录，请选择仓库根目录', '若目前為子目錄，請選擇儲存庫根目錄')}</small></span><ChevronRight size={15} />
    </button>
    <button className="wg-setup-action" disabled={disabled} onClick={initialize}
      data-github-request={JSON.stringify([scope.sessionId, scope.root, 'local', ''])}>
      <FolderGit2 size={17} /><span>{t('Initialize local Git repository', '初始化本地 Git 仓库', '初始化本機 Git 儲存庫')}
      <small>{t('Create .git here without uploading files', '仅在当前目录创建 .git，不上传文件', '僅在目前目錄建立 .git，不上傳檔案')}</small></span><ChevronRight size={15} />
    </button>
    {problem && <p role="alert" className="wg-error">{problem}</p>}
  </>;
}

export function useGitHubProject({ draft, scope, disabled, revision, linking, beginLocal, beginLink, empty, onOpen, onDismiss, onBack }: Options) {
  const t = useReviewText();
  const [project, setProject] = useState(() => draft?.project);
  const page = project?.page;
  function setPage(next?: ProjectDraft['page']) {
    const entry = next ? { page: next, input: { current: '' } } : undefined;
    if (draft && (next || draft.project === project)) draft.project = entry;
    setProject(entry);
  }
  const triggers = useRef<Partial<Record<Page, HTMLButtonElement | null>>>({});
  const backTo = useRef<Page | undefined>(undefined);
  useLayoutEffect(() => {
    if (!page && backTo.current) {
      triggers.current[backTo.current]?.focus({ preventScroll: true });
      backTo.current = undefined;
    }
  }, [page]);
  const [receipt, setReceipt] = useState<{ pending?: string; failed?: boolean; revision?: number }>();
  const pending = receipt?.pending;
  const checking = !receipt || receipt.revision !== revision;
  const setPending = (slug?: string) => setReceipt({ pending: slug, revision });
  const job = useSyncExternalStore(subscribe, () => clone);
  useEffect(() => {
    if (!scope?.sessionId || !scope.root) { setReceipt(undefined); return; }
    let current = true;
    void window.electron.workspacePanel({ action: 'github-link-status', scope })
      .then(reply => { if (current) setReceipt({ pending: reply.githubLink?.pending, revision }); },
        () => { if (current) setReceipt({ failed: true, revision }); });
    return () => { current = false; };
  }, [revision, scope]);
  const cloneTitle = t('Clone from GitHub', '从 GitHub 克隆', '從 GitHub 複製');
  function action(page: 'clone' | 'create' | 'link', Icon: typeof Download, label: string, hint: string) {
    const trigger = (button: HTMLButtonElement | null) => { triggers.current[page] = button; };
    const cloneAction = page === 'clone';
    const blocked = (!cloneAction && checking) || (disabled && (!cloneAction || !!onOpen));
    function select() {
      // Only an explicit action can request access. Restoring a form cannot.
      // The main process saves the choice synchronously, before the form reads it.
      void window.electron.requestNetworkAccess().catch(() => false);
      if (cloneAction && onDismiss && !window.dispatchEvent(
        new CustomEvent(OPEN_PROJECT_CLONE, { cancelable: true, detail: onBack })
      )) onDismiss();
      else setPage(page);
    }
    if (empty) return (
      <button ref={trigger} type="button" className="wg-setup-action" disabled={blocked} onClick={select}
        aria-label={label} aria-description={hint}>
        <Icon size={17} />
        <span>{label}<small>{hint}</small></span>
        <ChevronRight size={15} />
      </button>
    );
    return (
      <Button ref={trigger} type="button" variant="ghost" size="sm" disabled={blocked} onClick={select}
        title={cloneAction ? label : undefined} aria-label={label}>
        <Icon />{cloneAction && !onOpen ? t('Clone', '克隆', '複製') : label}
      </Button>
    );
  }
  const cloneButton = !job && action('clone', Download, cloneTitle,
    t('Download code into a new folder', '将代码下载到新文件夹', '將程式碼下載到新資料夾'));
  const status = <CloneStatus onOpen={onOpen} retry={() => {
    void window.electron.requestNetworkAccess().catch(() => false);
    setPage('clone');
  }} />;
  // An initialized checkout already shows the operation in its status row.
  const linkButtons = scope && (pending || empty || !linking) && (
    <div className={empty ? "contents" : "wg-connect"}>
      {pending ? (
        <ProjectForm page="retry" pending={pending} scope={scope} disabled={disabled || checking}
          linking={linking} beginLink={beginLink} onPending={setPending} />
      ) : linking || !receipt ? (
        <div role="status" className="flex items-center gap-2 p-2 text-sm text-text-secondary">
          <LoaderCircle size={15} className="motion-safe:animate-spin" />
          {linking ? t('Connecting repository…', '正在处理仓库关联…', '正在處理儲存庫關聯…')
            : t('Checking repository…', '正在检查仓库…', '正在檢查儲存庫…')}
        </div>
      ) : receipt.failed ? (
        <p role="alert" className="p-2 text-sm">{t('Could not check the link. Refresh to retry.', '无法读取关联状态，请刷新重试。', '無法讀取關聯狀態，請重新整理。')}</p>
      ) : <>
        {empty && <LocalRepository scope={scope} disabled={disabled || checking} beginLocal={beginLocal} />}
        {action('create', LockKeyhole, t('Create private repository', '创建私有仓库', '建立私有倉庫'),
          t('Create an empty repository for this project', '为当前项目新建空仓库', '為目前專案建立空儲存庫'))}
        {action('link', Link2, t('Link existing repository', '关联已有仓库', '關聯現有儲存庫'),
          t('Connect this folder without downloading files', '连接当前文件夹，不下载文件', '連接目前資料夾，不下載檔案'))}
      </>}
    </div>
  );
  const form = page && (page === 'clone' || (scope && receipt && !receipt.failed)) && (
    <ProjectForm key={page} page={page} project={project} draft={draft} scope={scope} disabled={page === 'clone' && !onOpen ? false : disabled} pending={pending}
      linking={linking} beginLink={beginLink} onOpen={onOpen} onPending={setPending} close={() => setPage(undefined)}
      onBack={() => { backTo.current = page; }} />
  );
  return { form, cloneButton, linkButtons, pending, status, checking: !!scope && checking, linkError: receipt?.failed };
}

// The workspace creator already has its own surface. Never stack another dialog over it.
export function GitHubProjectButton(props: Options) {
  const { form, cloneButton, status } = useGitHubProject(props);
  return form || <>{cloneButton}{status}</>;
}

export function ProjectForm({ page, project, draft, scope, disabled, linking, beginLink, pending, close, onOpen, onPending, onOpened, onBack }: Options & {
  page: Page;
  project?: ProjectDraft;
  pending?: string;
  close?: () => void;
  onOpened?: () => void;
  onPending?: (slug?: string) => void;
}) {
  const t = useReviewText();
  const job = useSyncExternalStore(subscribe, () => clone);
  const cloning = page === 'clone';
  const [value, setInput] = useState(() => project?.input.current || (cloning ? job?.source || '' : ''));
  function setValue(text: string) {
    if (project) {
      project.input.current = text;
      if (draft) draft.project = project;
    }
    setInput(text);
  }
  const [login, setLogin] = useState('');
  const [repos, setRepos] = useState<string[]>([]);
  const [index, setIndex] = useState(1);
  const [accountRevision, setAccountRevision] = useState(0);
  const owner = useRef('');
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(!pending || cloning);
  const busy = !cloning && !!linking;
  const [error, setError] = useState<Link['failure'] | 'blocked'>();
  const retry = !cloning && !!pending;
  const create = !retry && page === 'create';
  const title = cloning ? t('Clone from GitHub', '从 GitHub 克隆', '從 GitHub 複製')
    : create ? t('Create private repository', '创建私有仓库', '建立私有倉庫')
    : retry ? t('Link repository', '关联仓库', '關聯儲存庫')
    : t('Link existing repository', '关联已有仓库', '關聯現有儲存庫');
  useEffect(() => {
    const off = window.electron.on?.('github-account-changed', () => {
      setIndex(1);
      setLogin('');
      setRepos([]);
      setMore(false);
      setError(undefined);
      setAccountRevision(n => n + 1);
    });
    return () => { off?.(); };
  }, []);
  useEffect(() => {
    if (retry) { setLoading(false); return; }
    let current = true;
    setLoading(true);
    const request = window.electron.getSetting('networkAccessAllowed').then(async allowed => {
      if (!current) return;
      if (allowed !== true) {
        setError('blocked');
        return;
      }
      if (!create) return window.electron.githubProjects(index);
      const status = await window.electron.githubCliStatus();
      if (status.state !== 'connected' || !status.login) throw Error('GitHub login required');
      return { login: status.login, repos: [] };
    });
    void request.then(data => {
      if (!current || !data) return;
      if (index > 1 && owner.current !== data.login) {
        setLogin('');
        setRepos([]);
        setMore(false);
        setIndex(1);
        return;
      }
      owner.current = data.login;
      setLogin(data.login);
      setRepos(old => [...new Set(index === 1 ? data.repos : old.concat(data.repos))]);
      setMore(data.repos.length === 50);
    }, () => { if (current) setError('request'); }).finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [index, create, retry, accountRevision]);

  const input = value.trim();
  const slug = retry ? pending! : create ? login + '/' + input :
    input.replace(/^(?:https:\/\/github\.com\/|ssh:\/\/git@github\.com\/|git@github\.com:)/i, '').replace(/\/$/, '').replace(/\.git$/i, '');
  const mode = retry ? 'retry' : create ? 'create' : 'link';
  const ready = (retry || login) && /^[\w-]+\/[\w.-]{1,100}$/.test(slug) && !/(?:\.|\.git)$/i.test(slug);
  const failure = error || (cloning && job?.failure);
  const query = slug.toLowerCase();
  const matches = repos.filter(repo => repo.toLowerCase().includes(query));
  const selected = matches.find(repo => repo.toLowerCase() === query);
  async function submit(discard = false) {
    if (busy || !ready || disabled) return;
    const finish = !cloning && scope ? beginLink?.() : undefined;
    if (!cloning && !finish) return;
    setError(undefined);
    // A reopened form must not replay input already handed to the host.
    if (project) project.input.current = '';
    if (draft && draft.project === project) draft.project = undefined;
    if (cloning) {
      void startClone(slug, project);
      return;
    }
    if (!scope || !finish) return;
    try {
      const { githubLink } = await window.electron.workspacePanel({ scope, action: 'github-publish', mode: discard ? 'discard' : mode, slug });
      if (githubLink?.linked || githubLink?.discarded) {
        onPending?.(undefined);
        close?.();
      } else {
        if (githubLink?.pending) onPending?.(githubLink.pending);
        setError(githubLink?.failure || 'request');
      }
    } catch (reason) {
      setError(isDiskFull(reason) ? 'disk' : 'request');
    } finally {
      await finish();
    }
  }
  function back() {
    close?.();
    if (!job) onBack?.();
  }
  const search = !create && !retry;
  const submitButton = (
    <Button type="submit" size={close ? 'default' : 'sm'} variant="default"
      className={search ? 'relative h-10 px-3' : undefined}
      aria-busy={busy} disabled={!ready || busy || disabled}
      data-github-request={!cloning && scope ? JSON.stringify([scope.sessionId, scope.root, mode, slug]) : undefined}>
      {busy && <LoaderCircle className={search ? 'absolute motion-safe:animate-spin' : 'motion-safe:animate-spin'} />}
      <span className={busy && search ? 'opacity-0' : undefined}>
        {cloning ? t('Clone', '克隆', '複製') : create ? t('Create and link', '创建并关联', '建立並關聯')
          : retry ? t('Retry linking', '重试关联', '重試關聯') : t('Link repository', '关联仓库', '關聯儲存庫')}
      </span>
    </Button>
  );
  return (
    <div className="mx-auto flex min-h-0 w-full max-w-xl flex-col gap-3 text-left text-sm" onKeyDown={event => {
      if (close && event.key === 'Escape' && !busy) { event.stopPropagation(); back(); }
    }}>
      {close && <div className="flex items-center gap-1">
        <Button size="sm" variant="ghost" type="button" aria-label={t('Back', '返回', '返回')} onClick={back} disabled={busy}><ArrowLeft /></Button>
        <strong>{title}</strong>
      </div>}
      {cloning && job && <CloneStatus onOpen={onOpen} onFinish={opened => {
        // The result is shared across chats. Only retire the form that submitted it.
        if (job.owner === project) close?.();
        if (opened) onOpened?.();
      }} />}
      {(!cloning || !job || job.failure) && (
        <form className="flex min-h-0 flex-col gap-3" onSubmit={event => { event.preventDefault(); void submit(); }}>
          {!close ? <div className="wg-disconnected">
            <strong>{t('Repository created', '私有仓库已创建', '私人儲存庫已建立')}</strong>
            <span dir="auto">{pending}</span>
            <small>{t('This folder is not linked yet.', '尚未关联到当前文件夹', '尚未關聯至目前資料夾')}</small>
            {submitButton}
          </div> : cloning ? <p className="text-text-secondary">{t('Clone into a new workspace folder.', '将克隆到默认工作区的新文件夹。', '將複製到預設工作區的新資料夾。')}</p>
            : <p className="wg-project-target" title={scope?.root}>
                {t('Current folder','当前文件夹','目前資料夾')}<span dir="auto">{scope?.root}</span>
              </p>}
          {close && (retry ? <p className="[overflow-wrap:anywhere]">{pending} · {t('Created, not linked yet', '已创建，尚未关联', '已建立，尚未關聯')}</p> :
            <div className="flex shrink-0 gap-2">
              <label className="cbd-field flex h-10 min-w-0 flex-1 items-center gap-1" aria-busy={loading}>
                {create && (loading || login) && (
                  <span className="flex w-[6em] max-w-[42%] shrink-0 items-center justify-end text-text-secondary" title={login}>
                    {loading ? <span className="mr-1 h-3 w-full rounded bg-background-tertiary motion-safe:animate-pulse" />
                      : <span className="truncate">{login}</span>}/
                  </span>
                )}
                <input disabled={busy} autoFocus className="h-full min-w-0 flex-1 text-ellipsis bg-transparent outline-none focus:text-clip"
                  value={value}
                  aria-label={create ? t('Repository name', '仓库名称', '倉庫名稱')
                    : t('Search or paste a GitHub URL', '搜索仓库或粘贴 GitHub 链接', '搜尋儲存庫或貼上 GitHub 連結')}
                  placeholder={create ? t('Repository name', '仓库名称', '倉庫名稱')
                    : t('Search or paste URL', '搜索或粘贴链接', '搜尋或貼上連結')}
                  onChange={event => { setError(undefined); setValue(event.target.value); }} />
              </label>
              {search && submitButton}
            </div>)}
          {close && !cloning && !retry && <small className="text-text-secondary">{t('No files will be uploaded.', '仅关联当前目录，不上传文件。', '僅關聯目前目錄，不上傳檔案。')}</small>}
          {search && (
            <div className="wg-project-list max-h-[42vh] overflow-y-auto">
              {!loading && !failure && !ready && !matches.length && <p className="text-xs text-text-secondary">{t('No matches. Paste a repository URL.', '当前列表无匹配项，可粘贴仓库链接。', '目前沒有相符項目，可貼上儲存庫連結。')}</p>}
              {ready && !selected && <p className="px-2 py-1 [overflow-wrap:anywhere]">
                {t('Target', '目标仓库', '目標儲存庫')} · {slug}
              </p>}
              {matches.map(repo => (
                <button type="button" key={repo} aria-label={repo} title={repo} disabled={busy}
                  className="flex w-full items-center gap-2 rounded-lg p-2 text-left hover:bg-background-secondary aria-pressed:bg-background-secondary"
                  aria-pressed={selected === repo} onClick={() => setValue(repo)}>
                  <Github size={15} className="shrink-0" />
                  <span className={selected === repo ? 'min-w-0 [overflow-wrap:anywhere]' : 'truncate'}><span className="text-text-secondary">{repo.split('/')[0]} / </span><strong>{repo.split('/')[1]}</strong></span>
                </button>
              ))}
              {more && !loading && <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => setIndex(index + 1)}>
                {t('Load more', '加载更多', '載入更多')}
              </Button>}
              {loading && <LoaderCircle className="m-2 text-text-secondary motion-safe:animate-spin" size={16} />}
            </div>
          )}
          {failure && <p role="alert" className="text-text-secondary">
            {failure === 'blocked' ? t('Network access is off. Enable it in Settings.', '联网已关闭，请在设置中开启。', '連網已關閉，請在設定中開啟。')
              : failure === 'disk' ? t('Disk full. Free up space and try again.', '磁盘空间不足，请释放空间后重试。', '磁碟空間不足，請釋出空間後重試。')
              : failure === 'busy' ? t('Git configuration is locked. Retry when it is available.', 'Git 配置被占用，释放后可重试。', 'Git 設定被佔用，釋放後可重試。')
              : failure === 'changed' ? t('Check the account, folder and repository.', '账号、目录或仓库已变化，请核对后重试。', '帳號、目錄或儲存庫已變更，請核對後重試。')
              : !login && !retry ? t('Check your GitHub connection in Settings.', '请在设置中检查 GitHub 连接。', '請在設定中檢查 GitHub 連線。')
              : create ? t('Check for a name conflict or use Link existing repository.', '请检查仓库名称，已有仓库可直接关联。', '請檢查名稱，已有儲存庫可直接關聯。')
              : t('Check the address, connection and access.', '请检查仓库地址、网络和访问权限。', '請檢查儲存庫位址、網路和存取權限。')}
          </p>}
          {retry && scope && (
            <div className="wg-discard">
              <button type="button" className="hover:underline" disabled={disabled || busy}
                data-github-request={JSON.stringify([scope.sessionId, scope.root, 'discard', slug])}
                onClick={() => void submit(true)}>
                {t('Discard pending link', '放弃本次关联', '放棄本次關聯')}
              </button>
              <span>{t('Keeps the repository and local files.', '保留远端仓库和本地文件', '保留遠端儲存庫和本機檔案')}</span>
            </div>
          )}
          {close && !search && submitButton}
        </form>
      )}
    </div>
  );
}
