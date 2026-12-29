import { useEffect, useMemo, useState, type ReactNode, type ComponentProps } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, ChevronDown, MessagesSquare } from 'lucide-react';
import { acpListSessions } from '../acp/sessions';
import { getAcpControlClient } from '../acp/acpConnection';
import { AppEvents } from '../constants/events';
import { getProjectLabel, projectPathIdentity } from '../utils/projectSessions';
import { listSidebarProjects } from '../utils/sidebarProjects';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../components/ui/dropdown-menu';
import { useReviewText } from './ReviewRange';
import { scopeKey } from './workspacePanelStore';
import { WorkspaceGit } from './WorkspaceGit';

type Repository = { root: string; label: string; chat?: string; reference?: boolean };

async function projectRepositories(id: string, root: string, signal: AbortSignal) {
  const projects = await listSidebarProjects(acpListSessions);
  const current = projectPathIdentity(root);
  const group = projects.find(g => g.sessions.some(s => s.id === id && projectPathIdentity(s.workingDir) === current));
  if (!group || signal.aborted) return [];
  const choices = new Map<string, Repository>();
  function add(path: string, chat?: string, reference = false) {
    const key = projectPathIdentity(path);
    if (key && !choices.has(key)) choices.set(key, { root: path, label: getProjectLabel(path), chat, reference });
  }
  add(root, id);
  for (const s of group.sessions) {
    if (!s.agentProfile && !s.readonlyHistory && (!s.workspaceBinding || s.workspaceBinding === 'writable_project'))
      add(s.workingDir, s.id);
  }
  add(group.path);
  const config = await getAcpControlClient().then(client =>
    client.extMethod('_codebuddy/project-folders/get', { cwd: group.path }) as Promise<{ folders: { path: string; access: string }[] }>
  ).catch(() => undefined);
  for (const folder of config?.folders ?? []) add(folder.path, undefined, folder.access !== 'write');
  if (choices.size < 2) return [];

  // Only inspect explicit project roots. No recursive discovery or network fetch.
  const result: Repository[] = [];
  for (const choice of choices.values()) {
    if (signal.aborted) return [];
    const reply = await window.electron.workspacePanel({
      scope: { sessionId: '', root: choice.root }, action: 'review-git', overview: 'project',
    }).catch(() => undefined);
    if (reply?.repository || choice.chat === id)
      result.push({ ...choice, label: reply?.projectGit?.slug ?? choice.label });
  }
  return result;
}

export function ProjectGit(props: ComponentProps<typeof WorkspaceGit>) {
  const { scope, active } = props;
  const t = useReviewText();
  const navigate = useNavigate();
  const [repositories, setRepositories] = useState<Repository[]>([]);
  const [selection, select] = useState<string>();
  useEffect(() => {
    if (!active || !scope.sessionId) return;
    let request: AbortController | undefined;
    const refresh = () => {
      request?.abort();
      request = new AbortController();
      const { signal } = request;
      void projectRepositories(scope.sessionId, scope.root, signal).catch(() => []).then(items => {
        if (signal.aborted) return;
        setRepositories(items);
        select(prev => items.some(item => item.root === prev) ? prev : undefined);
      });
    };
    const events = [AppEvents.SESSION_PLACEMENT_CHANGED, AppEvents.SESSION_ARCHIVED, AppEvents.SESSION_UNARCHIVED,
      AppEvents.SESSION_DELETED, AppEvents.SESSION_CREATED, 'codebuddy-project-folders-changed'];
    refresh();
    events.forEach(event => window.addEventListener(event, refresh));
    return () => {
      request?.abort();
      events.forEach(event => window.removeEventListener(event, refresh));
    };
  }, [active, scope.sessionId, scope.root]);

  const other = repositories.find(item => item.root === selection && item.root !== scope.root);
  // Never pair this chat's id, approval state, or draft with a different checkout.
  const previewRoot = other?.root;
  const preview = useMemo(() => previewRoot ? { sessionId: '', root: previewRoot } : undefined, [previewRoot]);
  const selected = other ?? repositories[0];
  const picker = repositories.length > 1 ? (name: ReactNode) => (
    <DropdownMenu>
      <DropdownMenuTrigger className="wg-main wg-switch rounded-md hover:bg-background-secondary"
        title={selected.root} aria-label={t('Switch repository', '切换仓库', '切換儲存庫')}>
        {name}
        <ChevronDown size={14} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" collisionPadding={8} className="max-h-[50vh] w-80 max-w-[85vw] overflow-y-auto">
        {repositories.map(item => (
          <DropdownMenuItem key={item.root} title={item.root} onSelect={() => select(item.root)}>
            <span className="min-w-0 flex-1 text-left">
              <span className="block truncate" dir="ltr">{item.label}</span>
              <span className="block truncate text-xs text-text-secondary" dir="ltr">
                {item.root === scope.root && t('This chat · ', '当前聊天 · ', '目前聊天 · ')}
                {item.root}
              </span>
            </span>
            <Check size={14} className={selected === item ? 'text-text-link' : 'invisible'} />
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  ) : undefined;
  if (!preview || !other) return <WorkspaceGit key={scopeKey(scope)} {...props} picker={picker} />;
  const openChat = !other.reference && (
    <button className="wg-link mb-1 text-text-link" onClick={() =>
      navigate(other.chat ? '/codepro/pair?resumeSessionId=' + encodeURIComponent(other.chat) : '/codepro/pair',
        { state: { projectGitRoot: other.root, ...(!other.chat && { draftOnly: true, workingDir: other.root }) } })
    }>
      <MessagesSquare size={14} />
      {other.chat ? t('Open chat', '打开对应聊天', '開啟對應聊天') : t('New chat', '新建聊天', '新增聊天')}
    </button>
  );
  return <WorkspaceGit key={scopeKey(preview)} scope={preview} active={active} wide={props.wide}
    messages={[]} running={false} initialPage={props.initialPage} picker={picker} openChat={openChat} />;
}
