import { chatImageDrag } from './chatImageDrag';
import { PanelResizeHandle } from './PanelResizeHandle';
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { permissionConfirmationData } from '../acp/adapter/permissions';
import { findPanelGitPermission, resolveAcpPermissionRequest, subscribeAcpPermissionRequests } from '../acp/permissionRequests';
import { Dialog, DialogContent, DialogTitle } from '../components/ui/dialog';
import { gitActionLabel } from '../acp/gitActions';
import { ApprovalText } from '../components/ToolCallConfirmation';
import ToolApprovalButtons from '../components/ToolApprovalButtons';
import BusinessApprovalScope from '../components/BusinessApprovalScope';
import { selectNativeText } from '../utils/nativeLocalization';
import { motion, useReducedMotion } from 'framer-motion';
import { useLocation, useSearchParams } from 'react-router-dom';
import { projectPathIdentity } from '../utils/projectSessions';
import {
  ChevronDown,
  ChevronRight,
  File,
  Folder,
  FolderOpen,
  Globe,
  Github,
  Compass,
  Maximize2,
  Minimize2,
  PanelLeft,
  WrapText,
  FileCode2,
  FileDiff,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  RefreshCw,
  Save,
  TerminalSquare,
  Bot,
  X,
  Target,
} from 'lucide-react';
import { useIntl } from '../i18n';
import { AppEvents } from '../constants/events';
import { formatShortcut } from '../utils/keyboardShortcuts';
import { useAcpChatSessionSnapshot } from '../acp/chatSessionStore';
import MarkdownContent from '../components/MarkdownContent';
import { WorkspaceMedia } from './WorkspaceMedia';
import { SubagentAvatar } from '../components/SubagentAvatar';
import { formatSubagentLabel } from '../components/toolActionPresentation';
import { ConfirmationModal } from '../components/ui/ConfirmationModal';
import { WorkspaceBrowser } from './WorkspaceBrowser';
import { WorkspaceLocalFiles } from './WorkspaceLocalFiles';
import { WorkspaceOpenMenu } from './WorkspaceOpenMenu';
import { WorkspaceDocument } from './WorkspaceDocument';
import { BROWSER_TAB_EVENT, controlWorkspaceBrowser } from './browserControlClient';
import { WorkspaceTerminal } from './WorkspaceTerminal';
import { WorkspaceSubagent } from './WorkspaceSubagent';
import {
  WorkspaceSubagents,
  SubagentCatalogProvider,
  subagentsMessages,
  useConversationChangeMessages,
  useSubagentCatalogState,
} from './WorkspaceSubagents';
import { ChatState } from '../types/chatState';
import { CloneStatus, OPEN_PROJECT_CLONE, ProjectForm } from './GitHubProjectButton';
import { ProjectGit } from './ProjectGit';
import { WorkspaceChanges, changeMessages } from './WorkspaceChanges';
import { OPEN_CONVERSATION_CHANGE, type ConversationChangeTarget } from './conversationChangePanel';
import {
  OPEN_WORKSPACE_FILE,
  openWorkspaceFile,
  ATTACH_WORKSPACE_IMAGE,
  OPEN_WORKSPACE_WEB,
  OPEN_GENERATION_JOB,
  type GenerationJobTarget,
  type WorkspaceFileTarget,
  type WorkspaceWebTarget,
} from './workspaceFilePanel';
import {
  successfulWritePath,
  fileIdentity,
  conversationFileOperation,
} from '../components/codepro/conversationChanges';
import { getToolRequests, getToolResponses, type Message } from '../types/message';
import {
  OPEN_SUBAGENT_CATALOG,
  OPEN_SUBAGENT_CONVERSATION,
  type SubagentConversationTarget,
  SubagentNavigation,
} from './subagentPanel';
import { panelMessages as m } from './workspacePanelMessages';
import type { PanelEntry, PanelScope } from './workspacePanelTypes';
import {
  hasUnsavedWorkbenchFiles,
  readWorkbench,
  saveWorkbench,
  type ProjectDraft,
  scopeKey,
  type GitPage,
  type WorkbenchState,
  type WorkbenchTab,
} from './workspacePanelStore';
import { WorkspaceCodePreview } from './WorkspaceCodePreview';
import {
  MediaJobsProvider,
  WorkspaceGeneration,
  useMediaJobs,
} from './WorkspaceGeneration';
import './workspacePanel.css';
import { OPEN_GOAL_EDITOR } from './goalPanel';
import { getSessionGoal } from '../acp/goals';
import { WorkspaceGoalEditor, goalEditorMessages } from './WorkspaceGoalEditor';

export const WORKSPACE_PANEL_GAP = 0;
export const WORKSPACE_PANEL_TRANSITION = {
  duration: 0.22,
  ease: [0.22, 1, 0.36, 1] as const,
};
export type WorkspacePanelLayout = 'inline' | 'overlay' | 'drawer';
type Props = {
  expanded: boolean;
  layout?: WorkspacePanelLayout;
  projectGit?: { key: string; root: string };
  onExpandedChange: (open: boolean) => void;
  width: number;
  resizing?: boolean;
  onWidthChange?: (width: number, commit?: boolean | 'cancel') => void;
  chatCollapsed?: boolean;
  onChatCollapsedChange?: (collapsed: boolean) => void;
  onResetWidth?: () => void;
};
const EMPTY_MESSAGES: Message[] = [];
function useWorkspaceScope() {
  const [params] = useSearchParams();
  const id = params.get('resumeSessionId') ?? '';
  // Workspace scope and file changes need tool and state updates, not streaming prose.
  const snapshot = useAcpChatSessionSnapshot(id, true);
  const binding = snapshot?.session?.extension_data.workspaceBinding;
  const isContainer =
    snapshot?.session?.extension_data.readonlyHistory === true ||
    binding === 'project_container' ||
    binding === 'root_container' ||
    binding === 'unbound';
  const workspaceSessionId = snapshot?.session?.extension_data.workspaceSessionId;
  const scope = useMemo(
    () => ({
      sessionId: id,
      ...(typeof workspaceSessionId === 'string' ? { workspaceSessionId } : {}),
      root: isContainer ? '' : (snapshot?.session?.working_dir ?? ''),
    }),
    [id, snapshot?.session?.working_dir, workspaceSessionId, isContainer]
  );
  return { scope, snapshot };
}

// Keep the live decision reachable even when the panel covers chat or changes tabs.
function PanelGitApproval({ sessionId }: { sessionId: string }) {
  const { locale } = useIntl();
  const request = useSyncExternalStore(subscribeAcpPermissionRequests, () =>
    findPanelGitPermission(sessionId)
  );
  if (!request) return null;
  const data = permissionConfirmationData(request);
  const action = gitActionLabel(locale, data.toolName, false, data.arguments) ?? data.toolName;
  return (
    <Dialog key={data.id} modal={false} open onOpenChange={open => {
      if (!open) resolveAcpPermissionRequest(sessionId, data.id, 'deny_once');
    }}>
      <DialogContent
        className="z-[81] top-16 right-3 left-auto w-[min(18rem,calc(100vw-1.5rem))] max-h-[calc(100vh-5rem)] translate-x-0 translate-y-0 overflow-y-auto gap-2 rounded-xl p-4 sm:max-w-none"
        aria-describedby={undefined}
        onInteractOutside={event => event.preventDefault()}
      >
        <DialogTitle className="pr-8 text-sm">
          {selectNativeText(locale, action, '是否允许' + action + '？', '是否允許' + action + '？')}
        </DialogTitle>
        {data.prompt && <ApprovalText text={data.prompt} />}
        {data.businessApproval && <BusinessApprovalScope approval={data.businessApproval} />}
        <ToolApprovalButtons data={{ ...data, sessionId, confirmLabel: action }} />
      </DialogContent>
    </Dialog>
  );
}

export function WorkspaceSubagentProvider({
  expanded,
  children,
}: {
  expanded: boolean;
  children: ReactNode;
}) {
  const { scope, snapshot } = useWorkspaceScope();
  return (
    <MediaJobsProvider sessionId={scope.root ? scope.sessionId : ''}>
      <SubagentCatalogProvider
        cacheKey={scopeKey(scope)}
        parentSessionId={scope.sessionId}
        enabled={
          !!snapshot?.session &&
          (!!scope.root || expanded) &&
          snapshot.chatState !== ChatState.LoadingConversation
        }
        active={
          !!scope.root && (expanded ||
          (!!snapshot &&
            ![ChatState.Idle, ChatState.LoadingConversation].includes(snapshot.chatState)))
        }
      >
        {children}
        <PanelGitApproval sessionId={scope.sessionId} />
      </SubagentCatalogProvider>
    </MediaJobsProvider>
  );
}

export function WorkspacePanel(props: Props) {
  const { scope, snapshot } = useWorkspaceScope();
  const { state, key } = useLocation();
  const root = state?.projectGitRoot;
  const matches = typeof root === 'string' && root && (scope.sessionId
    ? projectPathIdentity(scope.root) === projectPathIdentity(root)
    : state.draftOnly && state.workingDir === root);
  return (
    <WorkspacePanelContent
      key={scopeKey(scope)}
      {...props}
      scope={scope}
      projectGit={matches ? { key, root } : undefined}
      messages={snapshot?.messages ?? EMPTY_MESSAGES}
      running={!!snapshot && snapshot.chatState !== ChatState.Idle}
      loadSubagentsOnOpen={!!snapshot?.session && !scope.root && snapshot.chatState !== ChatState.LoadingConversation}
    />
  );
}

function FileTree({
  scope,
  directory = '',
  depth = 0,
  refresh,
  onOpen,
  onError,
  activePath,
}: {
  scope: PanelScope;
  activePath?: string;
  directory?: string;
  depth?: number;
  refresh: number;
  onOpen: (e: PanelEntry) => void;
  onError: (e: unknown) => void;
}) {
  const [entries, setEntries] = useState<PanelEntry[]>([]),
    [expanded, setExpanded] = useState<Set<string>>(new Set());
  useEffect(() => {
    let alive = true;
    void window.electron
      .workspacePanel({ scope, action: 'list', path: directory })
      .then((r) => {
        if (alive) setEntries(r.entries ?? []);
      })
      .catch((e) => {
        if (alive) onError(e);
      });
    return () => {
      alive = false;
    };
  }, [scope, directory, refresh, onError]);
  return (
    <ul>
      {entries.map((e) => (
        <li key={e.path}>
          <button
            className={`wb-tree-entry ${activePath === e.path ? 'is-active' : ''}`}
            aria-current={activePath === e.path ? 'page' : undefined}
            style={{ paddingLeft: depth * 12 + 8 }}
            title={e.path}
            disabled={e.kind === 'link'}
            onContextMenu={
              e.kind === 'file'
                ? (event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    openWorkspaceFile({
                      sessionId: scope.sessionId,
                      filePath: e.path,
                      action: 'file-menu',
                    });
                  }
                : undefined
            }
            onClick={(event) =>
              e.kind === 'directory'
                ? setExpanded((old) => {
                    const next = new Set(old);
                    if (next.has(e.path)) next.delete(e.path);
                    else next.add(e.path);
                    return next;
                  })
                : event.ctrlKey || event.metaKey
                  ? openWorkspaceFile({
                      sessionId: scope.sessionId,
                      filePath: e.path,
                      action: 'open-external',
                    })
                  : onOpen(e)
            }
          >
            {e.kind === 'directory' ? (
              <>
                {expanded.has(e.path) ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                <Folder size={14} className="text-amber-500 shrink-0" />
              </>
            ) : (
              <File size={14} className="ml-3 shrink-0 text-text-secondary" />
            )}
            <span className="truncate">{e.name}</span>
          </button>
          {e.kind === 'directory' && expanded.has(e.path) && (
            <FileTree
              {...{ scope, refresh, onOpen, onError, activePath }}
              directory={e.path}
              depth={depth + 1}
            />
          )}
        </li>
      ))}
    </ul>
  );
}

// Keep only recently viewed transcripts alive, scoped to this workbench.
const RetainedSubagent = memo(WorkspaceSubagent);
const MAX_OPEN_TRANSCRIPTS = 3;

export function WorkspacePanelContent({
  scope,
  expanded,
  onExpandedChange,
  width,
  layout,
  projectGit,
  resizing = false,
  onWidthChange,
  chatCollapsed = false,
  onChatCollapsedChange,
  onResetWidth,
  messages = EMPTY_MESSAGES,
  running = false,
  loadSubagentsOnOpen = false,
}: Props & { scope: PanelScope; messages?: Message[]; running?: boolean; loadSubagentsOnOpen?: boolean }) {
  const intl = useIntl(),
    key = scopeKey(scope);
  const catalogState = useSubagentCatalogState(scope.sessionId);
  const changeSource = useConversationChangeMessages(scope.sessionId, messages);
  const expandPanel = useRef(onExpandedChange);
  expandPanel.current = onExpandedChange;
  const reducedMotion = useReducedMotion();
  const [contentMounted, setContentMounted] = useState(expanded);
  const [childReveal, setChildReveal] = useState<{ id: string; request: number }>();
  useEffect(() => {
    if (expanded) setContentMounted(true);
  }, [expanded]);
  const [state, setState] = useState(() => {
    const saved = readWorkbench(key);
    return saved.active === 'git' ? { ...saved, gitOpen: true } : saved;
  });
  const [recentChildren, setRecentChildren] = useState(() =>
    state.tabs.filter(tab => tab.kind === 'subagent' && tab.id === state.active).map(tab => tab.id)
  );
  const readingPositions = useRef(new Map<string, number>());
  useEffect(() => {
    if (childReveal && childReveal.id !== state.active) setChildReveal(undefined);
  }, [childReveal, state.active]);
  const [confirmation, setConfirmation] = useState<{
    message: string;
    resolve: (value: boolean) => void;
  }>();
  const pendingConfirmation = useRef<((value: boolean) => void) | undefined>(undefined);
  const confirm = useCallback((message: string) =>
    new Promise<boolean>((resolve) => {
      pendingConfirmation.current?.(false);
      pendingConfirmation.current = resolve;
      setConfirmation({ message, resolve });
    }), []);
  const resolveConfirmation = (value: boolean) => {
    pendingConfirmation.current?.(value);
    pendingConfirmation.current = undefined;
    setConfirmation(undefined);
  };
  useEffect(() => () => pendingConfirmation.current?.(false), []);
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const [treeOpen, setTreeOpen] = useState(false);
  const [conversationRevision, setConversationRevision] = useState(0);
  const [wrap, setWrap] = useState(false);
  const tabStrip = useRef<HTMLDivElement>(null);
  const [refresh, setRefresh] = useState(0);
  const alive = useRef(true),
    latest = useRef(state);
  const errorText = useCallback((e: unknown) => {
    const reason = (e instanceof Error ? e.message : String(e))
      .replace(/^Error invoking remote method '[^']+': /, '').replace(/^Error: /, '');
    const message = /ENOENT|ENOTDIR/.test(reason) ? m.fileMissing
      : /EACCES|EPERM/.test(reason) ? m.fileDenied
      : /outside the session workspace/.test(reason) ? m.fileOutside
      : /exceeds.*(?:limit|MB)|supports files up to/i.test(reason) ? m.fileTooLarge
      : /unsupported|not a supported|could not be loaded/i.test(reason) ? m.fileUnsupported
      : undefined;
    return message ? intl.formatMessage(message) : reason;
  }, [intl]);
  const fail = useCallback((e: unknown) => {
    if (alive.current) setError(errorText(e));
  }, [errorText]);
  const update = useCallback(
    (apply: (s: WorkbenchState) => WorkbenchState) => {
      const previous = latest.current;
      let next = apply(previous);
      if (previous.active !== next.active && next.active !== 'start') {
        const recent = next.recentTabs ?? [];
        next = { ...next, recentTabs: [next.active, ...recent.filter(id => id !== next.active)] };
      }
      latest.current = next;
      saveWorkbench(key, next);
      if (!alive.current) return;
      if (previous.active !== next.active || previous.tabs.length !== next.tabs.length) {
        setRecentChildren(ids => {
          const retained = ids.filter(id => next.tabs.some(tab => tab.id === id && tab.kind === 'subagent'));
          if (!next.tabs.some(tab => tab.id === next.active && tab.kind === 'subagent')) return retained;
          return [next.active, ...retained.filter(id => id !== next.active)].slice(0, MAX_OPEN_TRANSCRIPTS);
        });
      }
      setState(next);
    },
    [key]
  );
  useEffect(() => {
    const changed = (event: Event) => {
      if ((event as CustomEvent<{ sessionId: string }>).detail?.sessionId !== scope.sessionId)
        return;
      readingPositions.current.clear();
      // These native child addresses belong to the retired conversation.
      // Keep file tabs and unsaved drafts in the unchanged workspace.
      update((current) => ({
        ...current,
        review: undefined,
        recentTabs: undefined,
        tabs: current.tabs.filter((tab) => tab.kind !== 'subagent'),
        active: current.active === 'changes' ? 'start' : current.tabs.some((tab) => tab.id === current.active && tab.kind === 'subagent')
          ? 'subagents'
          : current.active,
      }));
      setConversationRevision((value) => value + 1);
    };
    window.addEventListener(AppEvents.SESSION_CONVERSATION_CHANGED, changed);
    return () => window.removeEventListener(AppEvents.SESSION_CONVERSATION_CHANGED, changed);
  }, [scope.sessionId, update]);
  const { jobs: mediaJobs, disconnected: mediaDisconnected } = useMediaJobs(scope.sessionId);
  const [previewJobId, setPreviewJobId] = useState<string>();
  useEffect(() => {
    const open = (event: Event) => {
      const target = (event as CustomEvent<GenerationJobTarget>).detail;
      if (!scope.root || target?.sessionId !== scope.sessionId || !target.jobId) return;
      setPreviewJobId(target.jobId);
      update(current => ({ ...current, active: 'media', mediaHidden: false }));
      expandPanel.current(true);
    };
    window.addEventListener(OPEN_GENERATION_JOB, open);
    return () => window.removeEventListener(OPEN_GENERATION_JOB, open);
  }, [scope.root, scope.sessionId, update]);
  // Inline cards show progress without taking over the user's current tab.
  // Generation history stays available in the tab strip; opening a result is explicit.
  const updateBrowserTitle = useCallback((id: string, title: string) => {
    if (!latest.current.tabs.some(tab => tab.id === id && tab.title !== title)) return;
    update(current => ({ ...current, tabs: current.tabs.map(tab => tab.id === id ? { ...tab, title } : tab) }));
  }, [update]);
  const selected = state.tabs.find((t) => t.id === state.active);
  const reading = selected && 'reading' in selected ? selected.reading : undefined;
  const mode = selected?.kind === 'file' && !selected.preview ? 'editor' : 'preview';
  const linkedLine = selected && 'line' in selected ? selected.line : undefined;
  // A link can point beyond the cached copy while the file is reloading.
  const linkedContent = linkedLine && selected?.kind === 'file' ? selected.document.content : undefined;
  const readingViewport = useCallback((node: HTMLElement | null) => {
    if (!node || !expanded || !reading) return undefined;
    const saved = reading[mode];
    node.scrollTop = saved?.top ?? 0;
    node.scrollLeft = saved?.left ?? 0;
    if (!saved && linkedLine && linkedContent !== '' && mode === 'preview') {
      node.querySelector(`[data-source-line="${linkedLine}"]`)?.scrollIntoView({ block: 'center' });
    }
    const remember = () => {
      reading[mode] = { top: node.scrollTop, left: node.scrollLeft };
    };
    node.addEventListener('scroll', remember);
    return () => node.removeEventListener('scroll', remember);
  }, [expanded, reading, mode, linkedLine, linkedContent]);
  useLayoutEffect(() => {
    if (!expanded) return;
    // Keep the close button visible too, including when the panel shrinks.
    tabStrip.current
      ?.querySelector('[aria-selected="true"]')
      ?.closest('.wb-tab')
      ?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [expanded, state.active, width]);
  const available = !!scope.root && !!scope.sessionId;
  const previewRoot = !scope.sessionId ? projectGit?.root : undefined;
  const gitScope = useMemo(() => previewRoot ? { sessionId: '', root: previewRoot } : scope, [scope, previewRoot]);
  const showSubagents = catalogState === 'available' || catalogState === 'error' ||
    (state.active === 'subagents' && catalogState === 'unknown');
  const hasMedia = mediaJobs.length > 0 || !!previewJobId;
  const canShowGit = available || !!previewRoot;
  const closeTab = useCallback((id: string) => {
    const current = latest.current;
    const tabs = current.tabs.filter(tab => tab.id !== id);
    const remaining = new Set(tabs.map(tab => tab.id));
    if (current.gitOpen && canShowGit) remaining.add('git');
    if (current.review) remaining.add('changes');
    if (showSubagents) remaining.add('subagents');
    if (current.filesOpen) remaining.add('files');
    if (hasMedia && !current.mediaHidden) remaining.add('media');
    remaining.delete(id);

    readingPositions.current.delete(id);
    const recentTabs = current.recentTabs?.filter(tab => tab !== id);
    const fallback = recentTabs?.find(tab => remaining.has(tab)) ?? remaining.values().next().value;
    update(s => ({
      ...s, tabs, recentTabs,
      active: s.active === id ? fallback ?? 'start' : s.active,
      ...(id === 'git' && { gitOpen: false, gitPage: undefined, gitDraft: undefined }),
      ...(id === 'changes' && { review: undefined }),
      ...(id === 'files' && { filesOpen: false }),
      ...(id === 'media' && { mediaHidden: true }),
    }));
    if (current.active === id && !fallback && alive.current) expandPanel.current(false);
  }, [canShowGit, showSubagents, hasMedia, update]);
  useEffect(() => {
    const changed = (event: Event) => {
      const detail = (event as CustomEvent).detail;
      if (
        detail?.scope?.sessionId !== scope.sessionId ||
        detail?.scope?.root !== scope.root ||
        typeof detail.id !== 'string'
      )
        return;
      if (detail.closed) {
        closeTab(detail.id);
        return;
      }
      const savedTab = readWorkbench(key).tabs.find(
        (tab) => tab.id === detail.id && tab.kind === 'browser'
      );
      update((s) => ({
        ...s,
        tabs: s.tabs.some((t) => t.id === detail.id)
          ? s.tabs.map(t => t.id === detail.id && savedTab ? savedTab : t)
          : [
              ...s.tabs,
              savedTab ?? {
                id: detail.id,
                kind: 'browser',
                title: intl.formatMessage(m.browser),
              },
            ],
        active: detail.id,
      }));
      onExpandedChange(true);
    };
    window.addEventListener(BROWSER_TAB_EVENT, changed);
    return () => window.removeEventListener(BROWSER_TAB_EVENT, changed);
  }, [scope, key, update, closeTab, intl, onExpandedChange]);
  useEffect(() => {
    let disposed = false;
    const open = (event: Event) => {
      if ((event as CustomEvent<{ sessionId: string }>).detail?.sessionId !== scope.sessionId)
        return;
      const id = 'goal-editor';
      expandPanel.current(true);
      if (latest.current.tabs.some((tab) => tab.id === id)) {
        update((s) => ({ ...s, active: id }));
        return;
      }
      void getSessionGoal(scope.sessionId)
        .then((goal) => {
          if (disposed || !alive.current) return;
          if (!goal) {
            setError(intl.formatMessage(goalEditorMessages.missing));
            return;
          }
          update((s) => ({
            ...s,
            tabs: s.tabs.some((tab) => tab.id === id)
              ? s.tabs
              : [
                  ...s.tabs,
                  {
                    id,
                    kind: 'goal',
                    title: intl.formatMessage(goalEditorMessages.title),
                    goal,
                    draft: goal.objective,
                  },
                ],
            active: id,
          }));
        })
        .catch(fail);
    };
    window.addEventListener(OPEN_GOAL_EDITOR, open);
    return () => {
      disposed = true;
      window.removeEventListener(OPEN_GOAL_EDITOR, open);
    };
  }, [scope.sessionId, update, intl, fail]);
  useEffect(() => {
    const open = (event: Event) => {
      const target = (event as CustomEvent<SubagentConversationTarget>).detail;
      if (!target || target.parentSessionId !== scope.sessionId || !target.childSessionId) return;
      const id = `subagent:${target.childSessionId}`;
      if (expanded && latest.current.active === id) return;
      const { revealLatest, ...conversation } = target;
      if (revealLatest) setChildReveal((previous) => ({ id, request: (previous?.request ?? 0) + 1 }));
      update((s) => ({
        ...s,
        tabs: s.tabs.some((tab) => tab.id === id)
          ? s.tabs
          : [...s.tabs, { id, kind: 'subagent', ...conversation }],
        active: id,
      }));
      if (!expanded) onExpandedChange(true);
    };
    window.addEventListener(OPEN_SUBAGENT_CONVERSATION, open);
    const openCatalog = (event: Event) => {
      const target = (event as CustomEvent<{ parentSessionId: string }>).detail;
      if (target?.parentSessionId !== scope.sessionId) return;
      update((current) => ({ ...current, active: 'subagents' }));
      onExpandedChange(true);
    };
    window.addEventListener(OPEN_SUBAGENT_CATALOG, openCatalog);
    return () => {
      window.removeEventListener(OPEN_SUBAGENT_CONVERSATION, open);
      window.removeEventListener(OPEN_SUBAGENT_CATALOG, openCatalog);
    };
  }, [scope.sessionId, update, onExpandedChange, expanded]);
  const fileView =
    state.active === 'files' || selected?.kind === 'file' || selected?.kind === 'file-info';
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(() => {
    // eslint-disable-next-line no-undef
    const check = (e: BeforeUnloadEvent) => {
      if (hasUnsavedWorkbenchFiles()) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', check);
    return () => window.removeEventListener('beforeunload', check);
  }, []);

  const activate = useCallback(
    (id: string) => {
      setError('');
      update((s) => ({
        ...s, active: id, gitOpen: id === 'git' ? true : s.gitOpen,
        gitDraft: id === 'git' ? s.gitDraft ?? {} : s.gitDraft,
        filesOpen: id === 'files' ? true : s.filesOpen,
        review: id === 'changes' && !s.review ? { expanded: new Map() } : s.review,
      }));
    },
    [update]
  );
  const revealClonedProject = () => {
    if (!scope.sessionId && (layout === 'drawer' || chatCollapsed)) expandPanel.current(false);
  };
  const [clonePage, setClonePage] = useState<{ back?: () => void; draft: ProjectDraft }>();
  useEffect(() => {
    const open = (event: Event) => {
      event.preventDefault();
      activate('start');
      const back = (event as CustomEvent<() => void>).detail;
      setClonePage({ draft: { page: 'clone', input: { current: '' } }, back: typeof back === 'function' ? back : undefined });
      expandPanel.current(true);
    };
    window.addEventListener(OPEN_PROJECT_CLONE, open);
    return () => window.removeEventListener(OPEN_PROJECT_CLONE, open);
  }, [activate]);
  const rememberGitPage = useCallback((gitPage: GitPage) => {
    update(current => ({ ...current, gitPage }));
  }, [update]);
  const openedGit = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!projectGit || openedGit.current === projectGit.key) return;
    openedGit.current = projectGit.key;
    activate('git');
    if (!expanded) expandPanel.current(true);
  }, [projectGit, activate, expanded]);
  useEffect(() => {
    if (state.active === 'subagents' && catalogState === 'empty') {
      update((current) => current.active === 'subagents' ? { ...current, active: 'start' } : current);
    }
  }, [catalogState, state.active, update]);
  type FileTab = Extract<WorkbenchTab, { kind: 'file' }>;
  const justOpened = useRef<FileTab['document'] | undefined>(undefined);
  const reload = useCallback(async (tab: FileTab, signal?: AbortSignal) => {
    if (tab.draft !== tab.document.content && !(await confirm(intl.formatMessage(m.discard))))
      return;
    const stillCurrent = (t: WorkbenchTab): t is FileTab =>
      t.kind === 'file' && t.id === tab.id && t.document === tab.document && t.draft === tab.draft;
    try {
      const { document } = await window.electron.workspacePanel({
        scope,
        action: tab.document.reference ? 'read-reference' : 'read',
        path: tab.document.path,
      });
      if (document && alive.current && !signal?.aborted) {
        if (signal && !tab.readError && document.version && document.version === tab.document.version &&
            document.content === tab.document.content) return;
        update((s) => ({
          ...s,
          tabs: s.tabs.map((t) =>
            stillCurrent(t)
              ? { ...t, document, draft: document.content, readError: undefined }
              : t
          ),
        }));
        if (!signal) setError('');
      }
    } catch (e) {
      if (!alive.current || signal?.aborted) return;
      if (tab.draft !== tab.document.content || tab.document.reference) return fail(e);
      update(s => ({
        ...s,
        tabs: s.tabs.map(t => stillCurrent(t) ? { ...t, readError: errorText(e) } : t),
      }));
    }
  }, [scope, update, intl, fail, confirm, errorText]);

  // A checkout can replace the file without a file-edit receipt.
  const path = selected?.kind === 'file' && !selected.document.reference && expanded
    ? selected.document.path : undefined;
  const revision = useMemo(() => {
    if (!path) return;
    const key = fileIdentity(path, scope.root);
    const requests = new Map(changeSource.flatMap(getToolRequests).map(call => [call.id, call]));
    const writes: string[] = [];
    for (const response of changeSource.flatMap(getToolResponses)) {
      const request = requests.get(response.id);
      const target = request && successfulWritePath(request, response);
      if (target && fileIdentity(target, scope.root) === key) writes.push(response.id);
    }
    return writes.length ? JSON.stringify(writes) : undefined;
  }, [changeSource, path, scope.root]);
  useEffect(() => {
    if (!path) return;
    let controller: AbortController | undefined;
    const revalidate = () => {
      const tab = latest.current.tabs.find(t => t.id === latest.current.active);
      if (tab?.kind !== 'file' || tab.document.path !== path || tab.draft !== tab.document.content) return;
      controller?.abort();
      controller = new AbortController();
      void reload(tab, controller.signal);
    };
    const current = latest.current.tabs.find(t => t.id === latest.current.active);
    if (current?.kind === 'file' && current.document !== justOpened.current) revalidate();
    justOpened.current = undefined;
    window.addEventListener('focus', revalidate);
    return () => {
      controller?.abort();
      window.removeEventListener('focus', revalidate);
    };
  }, [revision, path, state.active, reload]);

  const openFile = useCallback(
    async (entry: PanelEntry, newImageTab = false, referenceLink = false, line?: number) => {
      const existing =
        !newImageTab &&
        latest.current.tabs.find(
          (t) =>
            (t.kind === 'file' || t.kind === 'file-info' || t.kind === 'reference') &&
            fileIdentity(
              t.kind === 'file' ? t.document.path : t.kind === 'reference' ? t.path : t.file.path,
              scope.root
            ) === fileIdentity(entry.path, scope.root)
        );
      if (existing && existing.kind !== 'reference') {
        const alreadyActive = latest.current.active === existing.id;
        update((s) => ({
          ...s,
          active: existing.id,
          tabs: s.tabs.map((t) =>
            t.id === existing.id && (t.kind === 'file' || t.kind === 'reference')
              ? {
                  ...t, line,
                  reading: line || t.line ? { editor: t.reading.editor } : t.reading,
                  ...(t.kind === 'file' ? { preview: true } : {}),
                }
              : t
          ),
        }));
        if (existing.kind === 'file' && (alreadyActive || existing.document.reference) &&
            existing.draft === existing.document.content)
          await reload(existing);
        return;
      }
      const refreshingReferenceId = existing && existing.kind === 'reference' ? existing.id : undefined;
      setBusy(true);
      setError('');
      try {
        if (/\.(docx|xlsx|pptx|pdf)$/i.test(entry.path)) {
          const reply = await window.electron.workspacePanel({
            scope,
            action: 'inspect',
            path: entry.path,
            reference: referenceLink,
          });
          if (!alive.current) return;
          const file = reply?.file;
          if (!file) throw new Error(intl.formatMessage(m.restartDesktop));
          update((s) => {
            const existing = s.tabs.find(
              (t) =>
                t.kind === 'file-info' &&
                fileIdentity(t.file.path, scope.root) === fileIdentity(file.path, scope.root)
            );
            if (existing) return { ...s, active: existing.id };
            const id = globalThis.crypto.randomUUID();
            return {
              ...s,
              tabs: [...s.tabs, { id, kind: 'file-info', title: entry.name, file }],
              active: id,
            };
          });
          return;
        }
        const reply = await window.electron.workspacePanel({
          scope,
          action: referenceLink ? 'read-reference' : 'read',
          path: entry.path,
        });
        if (reply.reference && alive.current) {
          const reference = reply.reference;
          update((s) => {
            if (refreshingReferenceId && !s.tabs.some((t) => t.id === refreshingReferenceId))
              return s;
            const existing = s.tabs.find(
              (t) =>
                t.kind === 'reference' &&
                fileIdentity(t.path, scope.root) === fileIdentity(reference.path, scope.root)
            );
            const tab: WorkbenchTab = {
              id: existing?.id ?? globalThis.crypto.randomUUID(),
              kind: 'reference',
              reading: existing?.kind === 'reference' && !line && !existing.line ? existing.reading : {},
              title: entry.name,
              line,
              ...reference,
            };
            return {
              ...s,
              tabs: existing ? s.tabs.map((t) => (t.id === tab.id ? tab : t)) : [...s.tabs, tab],
              active: tab.id,
            };
          });
          return;
        }
        const { document } = reply;
        if (!document || !alive.current) return;
        if (newImageTab && document.media?.kind !== 'image')
          throw new Error('Not a supported image');
        update((s) => {
          const duplicate =
            !newImageTab &&
            s.tabs.find(
              (t) =>
                t.kind === 'file' &&
                fileIdentity(t.document.path, scope.root) === fileIdentity(entry.path, scope.root)
            );
          if (duplicate) return { ...s, active: duplicate.id };
          justOpened.current = document;
          const id = globalThis.crypto.randomUUID();
          return {
            ...s,
            tabs: [
              ...s.tabs,
              {
                id,
                kind: 'file',
                reading: {},
                title: entry.name,
                document,
                draft: document.content,
                preview: true,
                line,
              },
            ],
            active: id,
          };
        });
      } catch (e) {
        fail(e);
      } finally {
        if (alive.current) setBusy(false);
      }
    },
    [scope, update, fail, intl, reload]
  );
  useEffect(() => {
    const open = (event: Event) => {
      const target = (event as CustomEvent<WorkspaceFileTarget>).detail;
      if (!target || target.sessionId !== scope.sessionId || !target.filePath) return;
      if (!available) {
        onExpandedChange(true);
        setError(intl.formatMessage(m.noWorkspace));
        return;
      }
      const preview = (newImageTab = false) => {
        onExpandedChange(true);
        return openFile(
          {
            kind: 'file',
            path: target.filePath,
            name: target.filePath.replace(/\\/g, '/').split('/').pop() || target.filePath,
          },
          newImageTab,
          true,
          target.line
        );
      };
      if (target.action) {
        setError('');
        void (async () => {
          let action = target.action;
          if (!action) return;
          if (action === 'file-menu') {
            const reply = await window.electron.workspacePanel({
              scope,
              action,
              path: target.filePath,
              kind: target.menuKind ?? 'link',
              reference: true,
              ...(target.line ? { line: target.line } : {}),
              labels: {
                preview: intl.formatMessage(target.menuKind === 'video' ? m.playVideo : m.openFile),
                'image-tab': intl.formatMessage(m.openImageTab),
                'add-to-chat': intl.formatMessage(m.addToChat),
                'open-external': intl.formatMessage(m.openDocument),
                'open-with': intl.formatMessage(m.openWith),
                chooseApplication: intl.formatMessage(m.chooseApplication),
                codeEditor: intl.formatMessage(m.codeEditor),
                chooseCodeEditor: intl.formatMessage(m.chooseCodeEditor),
                reveal: intl.formatMessage(m.revealFile),
                'copy-path': intl.formatMessage(m.copyFilePath),
                'copy-image': intl.formatMessage(m.copyImage),
                'save-as': intl.formatMessage(
                  target.menuKind === 'image' ? m.downloadCopy : m.saveAs
                ),
                'copy-text': intl.formatMessage(m.copyFileContent),
              },
            });
            if (!alive.current) return;
            if (!reply || !('fileAction' in reply)) {
              setError(intl.formatMessage(m.restartDesktop));
              return;
            }
            if (!reply.fileAction) return;
            if (reply.fileAction === 'preview') return preview();
            action = reply.fileAction;
          }
          if (action === 'preview') return preview();
          if (action === 'image-tab') return preview(true);
          if (action === 'add-to-chat') {
            const reply = await window.electron.workspacePanel({
              scope,
              action: 'attach-image',
              path: target.filePath,
              reference: true,
            });
            if (!alive.current) return;
            if (!reply?.attachment) {
              setError(intl.formatMessage(m.restartDesktop));
              return;
            }
            window.dispatchEvent(
              new CustomEvent(ATTACH_WORKSPACE_IMAGE, {
                detail: { sessionId: scope.sessionId, ...reply.attachment },
              })
            );
            return;
          }
          const result = await window.electron.workspacePanel({
            scope,
            action,
            path: target.filePath,
            reference: true,
            ...(target.line ? { line: target.line } : {}),
          });
          if (alive.current && result?.fileAction === 'preview') return preview();
        })().catch((error) => {
          if (!alive.current) return;
          onExpandedChange(true);
          console.warn('Workspace file action failed:', error);
          fail(error);
        });
        return;
      }
      void preview();
    };
    window.addEventListener(OPEN_WORKSPACE_FILE, open);
    return () => window.removeEventListener(OPEN_WORKSPACE_FILE, open);
  }, [scope, available, openFile, onExpandedChange, intl, fail]);
  useEffect(() => {
    const open = (event: Event) => {
      const target = (event as CustomEvent<WorkspaceWebTarget>).detail;
      if (!target || target.sessionId !== scope.sessionId) return;
      onExpandedChange(true);
      if (!available) {
        setError(intl.formatMessage(m.noWorkspace));
        return;
      }
      setError('');
      void window.electron.workspacePanel({ scope, action: 'browser-create', url: target.url })
        .then(({ id }) => {
          if (!id) throw new Error(intl.formatMessage(m.linkFailed));
          const title = new URL(target.url).host;
          update(current => ({
            ...current,
            active: id,
            tabs: current.tabs.some(tab => tab.id === id) ? current.tabs
              : [...current.tabs, { id, kind: 'browser', title }],
          }));
        }).catch(fail);
    };
    window.addEventListener(OPEN_WORKSPACE_WEB, open);
    return () => window.removeEventListener(OPEN_WORKSPACE_WEB, open);
  }, [scope, available, update, onExpandedChange, intl, fail]);
  useEffect(() => {
    const open = (event: Event) => {
      const target = (event as CustomEvent<ConversationChangeTarget>).detail;
      if (!target || target.sessionId !== scope.sessionId) return;
      const operation = target.toolCallId
        ? conversationFileOperation(changeSource, target.toolCallId)
        : undefined;
      if (
        target.toolCallId &&
        (!operation ||
          !target.filePath ||
          fileIdentity(operation.path, scope.root) !== fileIdentity(target.filePath, scope.root))
      ) {
        setError(intl.formatMessage(changeMessages.missing));
        onExpandedChange(true);
        return;
      }
      if (operation) {
        if (available)
          void openFile(
            {
              kind: 'file',
              path: operation.path,
              name: operation.path.replace(/\\/g, '/').split('/').pop() || operation.path,
            },
            false,
            true
          );
        else setError(intl.formatMessage(m.noWorkspace));
      } else {
        setError('');
        update(current => ({
          ...current,
          active: 'changes',
          review: {
            selection: target,
            sort: current.review?.sort,
            wrap: current.review?.wrap,
            expanded: current.review?.expanded ?? new Map(),
            horizontal: current.review?.horizontal,
          },
        }));
      }
      onExpandedChange(true);
    };
    window.addEventListener(OPEN_CONVERSATION_CHANGE, open);
    return () => window.removeEventListener(OPEN_CONVERSATION_CHANGE, open);
  }, [
    scope.sessionId,
    scope.root,
    changeSource,
    intl,
    update,
    onExpandedChange,
    available,
    openFile,
  ]);
  const add = useCallback(
    async (kind: 'terminal' | 'browser') => {
      if (!available) return;
      onExpandedChange(true);
      setBusy(true);
      setError('');
      try {
        const { id } = await window.electron.workspacePanel({
          scope,
          action: kind === 'terminal' ? 'terminal-create' : 'browser-create',
        });
        if (id)
          update((s) => ({
            ...s,
            tabs: [
              ...s.tabs,
              {
                id,
                kind,
                title: `${intl.formatMessage(kind === 'terminal' ? m.terminal : m.browser)} ${s.tabs.filter((t) => t.kind === kind).length + 1}`,
              },
            ],
            active: id,
          }));
      } catch (e) {
        fail(e);
      } finally {
        if (alive.current) setBusy(false);
      }
    },
    [available, scope, onExpandedChange, intl, update, fail]
  );
  const save = useCallback(async () => {
    const tab = latest.current.tabs.find((t) => t.id === latest.current.active);
    if (
      tab?.kind !== 'file' ||
      tab.document.image ||
      tab.document.media ||
      tab.document.binary ||
      tab.draft === tab.document.content
    )
      return;
    setBusy(true);
    setError('');
    try {
      const { document } = await window.electron.workspacePanel({
        scope,
        action: 'save',
        path: tab.document.path,
        content: tab.draft,
        version: tab.document.version,
      });
      if (document)
        update((s) => ({
          ...s,
          tabs: s.tabs.map((t) => (t.id === tab.id && t.kind === 'file' ? { ...t, document } : t)),
        }));
    } catch (e) {
      fail(e);
    } finally {
      if (alive.current) setBusy(false);
    }
  }, [scope, update, fail]);
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (
        !(e.ctrlKey || e.metaKey) ||
        e.isComposing ||
        e.shiftKey ||
        document.querySelector('[role="dialog"]')
      )
        return;
      if (!e.altKey && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        onExpandedChange(true);
        activate('files');
      }
      // Option changes KeyboardEvent.key on macOS (for example B becomes ∫).
      if (e.altKey && (e.code === 'KeyB' || e.key.toLowerCase() === 'b')) {
        e.preventDefault();
        e.stopImmediatePropagation();
        void add('browser');
      }
      if (!e.altKey && e.code === 'Backquote') {
        e.preventDefault();
        void add('terminal');
      }
      if (
        !e.altKey &&
        e.key.toLowerCase() === 's' &&
        latest.current.tabs.find((t) => t.id === latest.current.active)?.kind === 'file'
      ) {
        e.preventDefault();
        void save();
      }
    };
    window.addEventListener('keydown', handler, true);
    return () => window.removeEventListener('keydown', handler, true);
  }, [activate, add, save, onExpandedChange]);
  const close = async (tab: WorkbenchTab) => {
    const current = latest.current.tabs.find((item) => item.id === tab.id);
    if (!current) return true;
    tab = current;
    if (
      ((tab.kind === 'file' && tab.draft !== tab.document.content) ||
        (tab.kind === 'goal' && tab.draft !== tab.goal.objective)) &&
      !(await confirm(intl.formatMessage(m.discard)))
    )
      return false;
    if (tab.kind === 'terminal' && !(await confirm(intl.formatMessage(m.closeTerminal))))
      return false;
    try {
      if (tab.kind === 'terminal' || tab.kind === 'browser')
        await window.electron.workspacePanel({
          scope,
          action: tab.kind === 'terminal' ? 'terminal-close' : 'browser-close',
          id: tab.id,
        });
      closeTab(tab.id);
      return true;
    } catch (e) {
      fail(e);
      return false;
    }
  };
  const showTabMenu = async (tab: WorkbenchTab) => {
    try {
      const snapshot = latest.current.tabs;
      const index = snapshot.findIndex((item) => item.id === tab.id);
      if (index < 0) return;
      const filePath =
        tab.kind === 'file'
          ? tab.document.path
          : tab.kind === 'reference'
            ? tab.path
            : tab.kind === 'file-info'
              ? tab.file.path
              : undefined;
      const reply = await window.electron.workspaceTabMenu({
        ...(filePath
          ? {
              scope,
              path: filePath,
              reference: tab.kind === 'reference' || (tab.kind === 'file' && tab.document.reference) || (tab.kind === 'file-info' && tab.file.reference),
              ...('line' in tab && tab.line ? { line: tab.line } : {}),
            }
          : {}),
        labels: {
          preview: intl.formatMessage(m.openFile),
          'image-tab': intl.formatMessage(m.openImageTab),
          'add-to-chat': intl.formatMessage(m.addToChat),
          'open-external': intl.formatMessage(m.openDocument),
          'open-with': intl.formatMessage(m.openWith),
          chooseApplication: intl.formatMessage(m.chooseApplication),
          codeEditor: intl.formatMessage(m.codeEditor),
          chooseCodeEditor: intl.formatMessage(m.chooseCodeEditor),
          reveal: intl.formatMessage(m.revealFile),
          'copy-path': intl.formatMessage(m.copyFilePath),
          'copy-image': intl.formatMessage(m.copyImage),
          'save-as': intl.formatMessage(m.saveAs),
          'copy-text': intl.formatMessage(m.copyFileContent),
        },
        tabs: {
          labels: {
            close: intl.formatMessage(m.close),
            'close-others': intl.formatMessage(m.closeOtherTabs),
            'close-right': intl.formatMessage(m.closeRightTabs),
          },
          others: snapshot.length > 1,
          right: index < snapshot.length - 1,
        },
      });
      if (!alive.current || !latest.current.tabs.some((item) => item.id === tab.id)) return;
      if (!reply) throw new Error(intl.formatMessage(m.restartDesktop));
      if (reply.fileAction && filePath) {
        openWorkspaceFile({
          sessionId: scope.sessionId,
          filePath,
          action: reply.fileAction,
          ...('line' in tab && tab.line ? { line: tab.line } : {}),
        });
        return;
      }
      const action = reply.tabAction;
      if (!action) return;
      const current = latest.current.tabs;
      const at = current.findIndex((item) => item.id === tab.id);
      const targets =
        action === 'close'
          ? [tab.id]
          : (action === 'close-right'
              ? current.slice(at + 1)
              : current.filter((item) => item.id !== tab.id)
            ).map((item) => item.id);
      for (const id of targets) {
        if (
          !alive.current ||
          (action !== 'close' && !latest.current.tabs.some((item) => item.id === tab.id))
        )
          break;
        const item = latest.current.tabs.find((item) => item.id === id);
        if (item && !(await close(item))) break;
      }
    } catch (error) {
      if (alive.current) fail(error);
    }
  };

  const panelContent = (expanded || contentMounted) && (
    <div className="workspace-panel flex h-full flex-col border-l border-border-primary bg-background-primary text-text-primary">
      <ConfirmationModal
        isOpen={!!confirmation}
        title={intl.formatMessage(m.panel)}
        message={confirmation?.message ?? ''}
        onConfirm={() => resolveConfirmation(true)}
        onCancel={() => resolveConfirmation(false)}
      />
      {layout !== 'drawer' && (
        <PanelResizeHandle
          width={width}
          resizing={resizing}
          chatCollapsed={chatCollapsed}
          onWidthChange={onWidthChange}
          onChatCollapsedChange={onChatCollapsedChange}
          onResetWidth={onResetWidth}
        />
      )}
      <header className="wb-header">
        <div
          ref={tabStrip}
          className="wb-tabs"
          onWheel={(event) => {
            if (event.ctrlKey || event.metaKey || event.shiftKey || event.deltaX || !event.deltaY) return;
            const strip = event.currentTarget;
            if (strip.scrollWidth <= strip.clientWidth) return;
            const unit = event.deltaMode === 1 ? strip.clientHeight : event.deltaMode === 2 ? strip.clientWidth : 1;
            strip.scrollLeft += event.deltaY * unit;
          }}
          role="tablist"
          aria-label={intl.formatMessage(m.panel)}
        >
          {state.gitOpen && canShowGit && (
            <div className={`wb-tab ${state.active === 'git' ? 'is-active' : ''}`}>
              <button role="tab" aria-selected={state.active === 'git'} aria-label="GitHub" className="wb-tab-label" onClick={() => activate('git')}>
                <Github size={14} /><span>GitHub</span>
              </button>
              <button className="wb-tab-close" aria-label={intl.formatMessage(m.close) + ' GitHub'}
                onClick={() => closeTab('git')}><X size={12}/></button>
            </div>
          )}
          {(state.review || state.active === 'changes') && (
            <div className={`wb-tab ${state.active === 'changes' ? 'is-active' : ''}`}>
              <button
                role="tab"
                aria-selected={state.active === 'changes'}
                aria-label={intl.formatMessage(changeMessages.title)}
                className="wb-tab-label"
                onClick={() => activate('changes')}
                title={intl.formatMessage(changeMessages.title)}
              >
                <FileDiff size={14} />
                <span>{intl.formatMessage(changeMessages.title)}</span>
              </button>
              <button
                className="wb-tab-close"
                aria-label={`${intl.formatMessage(m.close)} ${intl.formatMessage(changeMessages.title)}`}
                onClick={() => closeTab('changes')}
              >
                <X size={12} />
              </button>
            </div>
          )}
          {showSubagents && (
            <button
              role="tab"
              aria-selected={state.active === 'subagents'}
              aria-label={intl.formatMessage(subagentsMessages.title)}
              className="wb-tab"
              onClick={() => activate('subagents')}
              disabled={!scope.sessionId}
              title={intl.formatMessage(subagentsMessages.title)}
            >
              <Bot size={14} />
              <span className="wb-fixed-tab-label text-xs">
                {intl.formatMessage(subagentsMessages.title)}
              </span>
            </button>
          )}
          {(state.filesOpen || state.active === 'files') && (
            <div className={`wb-tab ${state.active === 'files' ? 'is-active' : ''}`}>
              <button
                role="tab"
                aria-selected={state.active === 'files'}
                className="wb-tab-label"
                title={intl.formatMessage(m.filesTab)}
                onClick={() => activate('files')}
              >
                <Folder size={14} />
                <span>{intl.formatMessage(m.filesTab)}</span>
              </button>
              <button
                className="wb-tab-close"
                aria-label={`${intl.formatMessage(m.close)} ${intl.formatMessage(m.filesTab)}`}
                onClick={() => {
                  setTreeOpen(false);
                  closeTab('files');
                }}
              >
                <X size={12} />
              </button>
            </div>
          )}
          {hasMedia && !state.mediaHidden && (
            <div className={`wb-tab ${state.active === 'media' ? 'is-active' : ''}`}>
              <button
                role="tab"
                aria-selected={state.active === 'media'}
                className="wb-tab-label"
                onClick={() => activate('media')}
              >
                {intl.formatMessage({ id: 'workspacePanel.generation', defaultMessage: 'Generation' })}
              </button>
              <button
                className="wb-tab-close"
                aria-label={`${intl.formatMessage(m.close)} ${intl.formatMessage({ id: 'workspacePanel.generation', defaultMessage: 'Generation' })}`}
                onClick={() => closeTab('media')}
              >
                <X size={12} />
              </button>
            </div>
          )}
          {state.tabs.map((t) => (
            <div
              key={t.id}
              className={`wb-tab ${t.id === state.active ? 'is-active' : ''}`}
              onContextMenu={(event) => {
                event.preventDefault();
                event.stopPropagation();
                void showTabMenu(t);
              }}
            >
              <button
                role="tab"
                aria-selected={t.id === state.active}
                className="wb-tab-label"
                title={
                  t.kind === 'file'
                    ? t.document.path
                    : t.kind === 'reference'
                      ? t.path
                      : t.kind === 'subagent'
                        ? formatSubagentLabel(intl, t.title)
                        : t.title
                }
                onClick={() => activate(t.id)}
              >
                {t.kind === 'goal' ? (
                  <Target size={13} />
                ) : t.kind === 'local-files' ? (
                  <FolderOpen size={14} />
                ) : t.kind === 'file' || t.kind === 'file-info' || t.kind === 'reference' ? (
                  <FileCode2 size={13} />
                ) : t.kind === 'terminal' ? (
                  <TerminalSquare size={13} />
                ) : t.kind === 'subagent' ? (
                  <SubagentAvatar sessionId={t.childSessionId} small />
                ) : (
                  <Globe size={13} />
                )}
                <span className="truncate">
                  {t.kind === 'subagent' ? formatSubagentLabel(intl, t.title) : t.title}
                </span>
                {t.kind === 'file' && t.draft !== t.document.content ? ' ●' : ''}
                {t.kind === 'goal' && t.draft !== t.goal.objective ? ' ●' : ''}
              </button>
              <button
                className="wb-tab-close"
                aria-label={`${intl.formatMessage(m.close)} ${t.kind === 'subagent' ? formatSubagentLabel(intl, t.title) : t.title}`}
                onClick={() => void close(t)}
              >
                <X size={12} />
              </button>
            </div>
          ))}
          {state.active === 'start' && (
            <button
              role="tab"
              aria-selected={state.active === 'start'}
              aria-label={intl.formatMessage(m.newTab)}
              className="wb-tab"
              title={intl.formatMessage(m.newTab)}
              onClick={() => activate('start')}
            >
              <Compass size={15} />
              <span className="wb-fixed-tab-label text-xs">{intl.formatMessage(m.newTab)}</span>
            </button>
          )}
        </div>
        <div className="wb-header-actions">
          {canShowGit && !state.gitOpen && (
            <button className="wb-icon" title="GitHub" aria-label="GitHub" onClick={() => activate('git')}>
              <Github size={16} />
            </button>
          )}
          <button
            className="wb-icon"
            title={intl.formatMessage(m.newTab)}
            onClick={() => activate('start')}
          >
            <Plus size={16} />
          </button>
          <button
            className="wb-icon"
            title={intl.formatMessage(m.maximize)}
            onClick={() => onChatCollapsedChange?.(!chatCollapsed)}
          >
            {chatCollapsed ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
          </button>
          <button
            className="wb-icon"
            title={intl.formatMessage(m.closePanel)}
            onClick={() => onExpandedChange(false)}
          >
            <PanelRightClose size={17} />
          </button>
        </div>
      </header>
      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 border-b border-red-200 bg-red-50 p-2 text-xs text-red-700"
        >
          <span className="min-w-0 flex-1 break-words">{error}</span>
          <button onClick={() => setError('')}>
            <X size={14} />
          </button>
        </div>
      )}
      {state.tabs.map(tab => {
        if (tab.kind !== 'subagent' || !recentChildren.includes(tab.id)) return null;
        const active = tab.id === state.active;
        return (
          <div key={tab.id} hidden={!active} className={active ? 'flex min-h-0 flex-1' : 'hidden'}>
            <SubagentNavigation.Provider value={tab}>
              <RetainedSubagent
                active={active && expanded}
                readingPositions={readingPositions.current}
                revealLatestRequest={childReveal?.id === tab.id ? childReveal.request : undefined}
                parentSessionId={tab.parentSessionId}
                childSessionId={tab.childSessionId}
                title={formatSubagentLabel(intl, tab.title)}
                ancestorSessionIds={tab.ancestorSessionIds}
              />
            </SubagentNavigation.Provider>
          </div>
        );
      })}
      {state.gitOpen && canShowGit && (
        <ProjectGit key={scopeKey(gitScope)} wide={width >= 710} scope={gitScope}
          draftRef={previewRoot ? undefined : state.gitDraft}
          initialPage={previewRoot ? undefined : state.gitPage}
          onPageChange={previewRoot ? undefined : rememberGitPage}
          active={expanded && state.active === 'git'} messages={messages} running={running}
          unsaved={state.tabs.some(tab => tab.kind === 'file' && tab.draft !== tab.document.content)} />
      )}
      {state.active === 'git' && (available || previewRoot) ? null : selected?.kind === 'subagent' ? null : selected?.kind === 'local-files' ? (
        <WorkspaceLocalFiles key={selected.id} selection={selected.selection} />
      ) : state.active === 'subagents' ? (
        <WorkspaceSubagents
          key={conversationRevision}
          parentSessionId={scope.sessionId}
          loadOnDemand={expanded && loadSubagentsOnOpen}
        />
      ) : state.active === 'media' ? (
        <WorkspaceGeneration scope={scope} jobs={mediaJobs} disconnected={mediaDisconnected}
          selectedJobId={previewJobId} onShowAll={() => setPreviewJobId(undefined)} />
      ) : state.active === 'changes' ? (
        <WorkspaceChanges
          key={conversationRevision}
          active={expanded}
          review={state.review}
          sessionId={scope.sessionId}
          workspaceRoot={scope.root}
          messages={messages}
        />
      ) : (!available && selected?.kind !== 'goal') ||
        state.active === 'start' ? (
        clonePage ? <section className="wg wg-panel" aria-label="GitHub">
          <ProjectForm page="clone" project={clonePage.draft} close={() => setClonePage(undefined)}
            onBack={clonePage.back} onOpened={revealClonedProject} />
        </section> :
        <>
          <CloneStatus retry={() => setClonePage({ draft: { page: 'clone', input: { current: '' } } })} onFinish={opened => { if (opened) revealClonedProject(); }} />
          <div className="wb-start">
          <Compass className="wb-start-mark" size={38} strokeWidth={1.3} aria-hidden="true" />
          {[
            {
              label: m.files,
              sub: m.filesHint,
              shortcut: formatShortcut('CommandOrControl+P'),
              icon: <FolderOpen size={20} className="text-amber-500" />,
              click: () => activate('files'),
            },
            {
              label: m.terminal,
              sub: m.terminalHint,
              shortcut: formatShortcut('CommandOrControl+`'),
              icon: <TerminalSquare size={20} className="text-blue-500" />,
              click: () => void add('terminal'),
            },
            {
              label: m.browser,
              sub: m.browserHint,
              shortcut: formatShortcut('CommandOrControl+Alt+B'),
              icon: <Globe size={20} className="text-blue-500" />,
              click: () => void add('browser'),
            },
            {
              label: {id: 'workspacePanel.github', defaultMessage: 'GitHub'},
              sub: m.gitHint,
              shortcut: '',
              icon: <Github size={20}/>,
              click: () => activate('git'),
            },
          ].map((card) => (
            <button
              key={card.label.id}
              disabled={busy || !available}
              className="wb-start-card"
              onClick={card.click}
            >
              {card.icon}
              <span className="flex-1">
                <span className="block text-sm">{intl.formatMessage(card.label)}</span>
                <span className="mt-1 block text-xs text-text-secondary">
                  {intl.formatMessage(card.sub)}
                </span>
              </span>
              {card.shortcut && <kbd className="text-[10px] text-text-secondary">{card.shortcut}</kbd>}
            </button>
          ))}
          {mediaJobs.length > 0 && state.mediaHidden && (
            <button
              className="wb-start-card"
              onClick={() =>
                update((current) => ({ ...current, active: 'media', mediaHidden: false }))
              }
            >
              {intl.formatMessage({ id: 'workspacePanel.generation', defaultMessage: 'Generation' })}
            </button>
          )}
          {!available && (
            <p className="mt-4 text-[11px] text-text-secondary">
              {intl.formatMessage(m.noWorkspace)}
            </p>
          )}
          </div>
        </>
      ) : (
        <div className="flex min-h-0 flex-1">
          {fileView && (state.active === 'files' || treeOpen) && (
            <section
              aria-label={intl.formatMessage(m.fileTree)}
              className={`wb-explorer ${selected?.kind === 'file' ? '' : 'wb-explorer-wide'}`}
            >
              <div className="wb-toolbar wb-location">
                <FolderOpen size={14} className="shrink-0 text-amber-500" />
                <span className="min-w-0 flex-1 truncate" title={scope.root}>
                  {scope.root}
                </span>
                <button
                  className="wb-icon"
                  title={intl.formatMessage(m.refresh)}
                  onClick={() => setRefresh((v) => v + 1)}
                >
                  <RefreshCw size={14} />
                </button>
                <WorkspaceOpenMenu scope={scope} path="" />
              </div>
              <div className="min-h-0 flex-1 overflow-auto">
                <FileTree
                  {...{ scope, refresh, onError: fail }}
                  activePath={selected?.kind === 'file' ? selected.document.path : undefined}
                  onOpen={(e) => void openFile(e)}
                />
              </div>
            </section>
          )}
          {selected?.kind === 'reference' ? (
            <section className="flex min-w-0 flex-1 flex-col" aria-label={selected.path}>
              <header className="wb-toolbar">
                <span className="min-w-0 flex-1 truncate" title={selected.path}>
                  {selected.path}
                </span>
                <WorkspaceOpenMenu
                  scope={scope}
                  path={selected.path}
                  reference
                  line={selected.line}
                />
                <button
                  className="wb-icon"
                  title={intl.formatMessage(m.wrap)}
                  aria-label={intl.formatMessage(m.wrap)}
                  aria-pressed={wrap}
                  onClick={() => setWrap((value) => !value)}
                >
                  <WrapText size={15} />
                </button>
              </header>
              <div className="wb-file-preview" ref={readingViewport}>
                {/\.(md|mdx|markdown)$/i.test(selected.path) && !selected.line ? (
                  <MarkdownContent sessionId={scope.sessionId} content={selected.content} />
                ) : <WorkspaceCodePreview
                  key={selected.id}
                  path={selected.path}
                  content={selected.content}
                  wrap={wrap}
                  line={selected.line}
                />}
              </div>
              <footer className="wb-statusbar">{intl.formatMessage(m.readOnlyReference)}</footer>
            </section>
          ) : selected?.kind === 'file-info' ? (
            <WorkspaceDocument
              key={selected.id}
              scope={scope}
              path={selected.file.path}
              reference={selected.file.reference}
              title={selected.title}
              view={selected.view}
              onViewChange={(view) =>
                update((s) => ({
                  ...s,
                  tabs: s.tabs.map((t) =>
                    t.id === selected.id && t.kind === 'file-info' ? { ...t, view } : t
                  ),
                }))
              }
            />
          ) : selected?.kind === 'file' && selected.readError ? (
            <div className="wb-empty">
              <p role="alert" className="break-words">{selected.readError}</p>
              <button className="mt-3 text-text-primary" onClick={() => void reload(selected)}>
                {intl.formatMessage(m.refresh)}
              </button>
            </div>
          ) : selected?.kind === 'file' ? (
            <section className="flex min-w-0 flex-1 flex-col">
              <div className="wb-toolbar">
                <button
                  className="wb-icon"
                  title={intl.formatMessage(m.fileTree)}
                  aria-label={intl.formatMessage(m.fileTree)}
                  aria-pressed={treeOpen}
                  onClick={() => setTreeOpen((value) => !value)}
                >
                  <PanelLeft size={15} />
                </button>
                <span className="min-w-0 flex-1 truncate" title={selected.document.path}>
                  {/^(?:[a-z]:[\\/]|\/)/i.test(selected.document.path)
                    ? selected.document.path
                    : `${scope.root.replace(/[\\/]$/, '')}/${selected.document.path}`}
                </span>
                {/\.html?$/i.test(selected.document.path) && (
                  <button
                    className="wb-icon"
                    title={intl.formatMessage(m.browser)}
                    aria-label={intl.formatMessage(m.browser)}
                    disabled={busy || selected.draft !== selected.document.content}
                    onClick={() =>
                      void controlWorkspaceBrowser({
                        scope,
                        action: 'browser-control',
                        operation: 'open',
                        htmlPath: selected.document.path,
                      }).catch(fail)
                    }
                  >
                    <Globe size={15} />
                  </button>
                )}
                <button
                  className="wb-icon"
                  title={intl.formatMessage(m.reload)}
                  onClick={() => void reload(selected)}
                >
                  <RefreshCw size={14} />
                </button>
                {!selected.document.image &&
                  !selected.document.media &&
                  !selected.document.binary && (
                    <>
                      <button
                        className="wb-icon"
                        title={intl.formatMessage(m.wrap)}
                        aria-label={intl.formatMessage(m.wrap)}
                        aria-pressed={wrap}
                        onClick={() => setWrap((value) => !value)}
                      >
                        <WrapText size={15} />
                      </button>
                      <button
                        className="px-2 py-1 rounded hover:bg-background-secondary"
                        onClick={() =>
                          update((s) => ({
                            ...s,
                            tabs: s.tabs.map((t) =>
                              t.id === selected.id && t.kind === 'file'
                                ? { ...t, preview: !t.preview }
                                : t
                            ),
                          }))
                        }
                      >
                        {intl.formatMessage(selected.preview ? m.edit : m.preview)}
                      </button>
                      <button
                        className="wb-icon"
                        title={intl.formatMessage(m.save, {
                          shortcut: formatShortcut('CommandOrControl+S'),
                        })}
                        aria-label={intl.formatMessage(m.save, {
                          shortcut: formatShortcut('CommandOrControl+S'),
                        })}
                        disabled={busy || selected.draft === selected.document.content}
                        onClick={() => void save()}
                      >
                        <Save size={15} />
                      </button>
                    </>
                  )}
                <WorkspaceOpenMenu
                  scope={scope}
                  path={selected.document.path}
                  line={selected.line}
                />
              </div>
              {selected.document.binary ? (
                <div role="status" className="p-4 text-sm text-text-secondary">
                  {intl.formatMessage(m.binaryFile, { name: selected.title })}
                </div>
              ) : selected.document.media ? (
                <div className="wb-media-preview">
                  <WorkspaceMedia
                    media={selected.document.media}
                    title={selected.title}
                    target={{ sessionId: scope.sessionId, filePath: selected.document.path }}
                  />
                </div>
              ) : selected.document.image ? (
                <div className="overflow-auto p-4">
                  <img {...chatImageDrag(selected.document.image)} src={selected.document.image} alt={selected.title} />
                </div>
              ) : selected.preview ? (
                <div className="wb-file-preview" ref={readingViewport}>
                  {/\.(md|mdx|markdown)$/i.test(selected.document.path) && !selected.line ? (
                    <MarkdownContent sessionId={scope.sessionId} content={selected.draft} />
                  ) : (
                    <WorkspaceCodePreview
                      path={selected.document.path}
                      content={selected.draft}
                      wrap={wrap}
                      line={selected.line}
                    />
                  )}
                </div>
              ) : (
                <textarea
                  ref={readingViewport}
                  aria-label={intl.formatMessage(m.editor)}
                  spellCheck={false}
                  className="wb-editor"
                  wrap={wrap ? 'soft' : 'off'}
                  value={selected.draft}
                  onChange={(e) => {
                    const draft = e.target.value;
                    update((s) => ({
                      ...s,
                      tabs: s.tabs.map((t) =>
                        t.id === selected.id && t.kind === 'file' ? { ...t, draft } : t
                      ),
                    }));
                  }}
                />
              )}
              <footer className="wb-statusbar">
                <span>{intl.formatMessage(selected.preview ? m.preview : m.edit)}</span>
                <span>
                  {selected.draft !== selected.document.content
                    ? intl.formatMessage(m.unsaved)
                    : (selected.document.media?.mimeType ?? 'UTF-8')}
                </span>
              </footer>
            </section>
          ) : selected?.kind === 'goal' ? (
            <WorkspaceGoalEditor
              key={selected.id}
              sessionId={scope.sessionId}
              goal={selected.goal}
              draft={selected.draft}
              onDraftChange={(draft) =>
                update((s) => ({
                  ...s,
                  tabs: s.tabs.map((t) =>
                    t.id === selected.id && t.kind === 'goal' ? { ...t, draft } : t
                  ),
                }))
              }
              onGoalChange={(goal, submittedDraft) =>
                update((s) => ({
                  ...s,
                  tabs: s.tabs.map((t) =>
                    t.id === selected.id && t.kind === 'goal'
                      ? {
                          ...t,
                          goal,
                          draft:
                            submittedDraft !== undefined && t.draft === submittedDraft
                              ? goal.objective
                              : t.draft,
                        }
                      : t
                  ),
                }))
              }
            />
          ) : selected?.kind === 'terminal' ? (
            <WorkspaceTerminal key={selected.id} scope={scope} id={selected.id} />
          ) : selected?.kind === 'browser' ? (
            <WorkspaceBrowser key={selected.id} scope={scope} id={selected.id} onTitle={updateBrowserTitle} />
          ) : state.active === 'files' ? null : (
            <p className="m-auto p-4 text-sm text-text-secondary">
              {intl.formatMessage(m.selectFile)}
            </p>
          )}
        </div>
      )}
    </div>
  );
  return (
    <>
      {!expanded && (
        <button
          className="absolute right-3 z-20 wb-icon bg-background-primary no-drag"
          style={{ top: 'calc(var(--workspace-panel-top, 32px) + 12px)' }}
          aria-label={intl.formatMessage(m.open)}
          onClick={() => onExpandedChange(true)}
        >
          <PanelRightOpen size={18} />
        </button>
      )}
      <motion.aside
        aria-label={intl.formatMessage(m.panel)}
        aria-hidden={!expanded}
        inert={!expanded}
        className="absolute right-0 bottom-0 z-20 overflow-hidden"
        style={{ top: 'var(--workspace-panel-top, 32px)', width: expanded ? width : 0 }}
        initial={false}
        animate={{ opacity: expanded ? 1 : 0 }}
        transition={{
          ...WORKSPACE_PANEL_TRANSITION,
          duration: resizing || reducedMotion ? 0 : WORKSPACE_PANEL_TRANSITION.duration,
        }}
        onAnimationComplete={() => {
          if (!expanded) setContentMounted(false);
        }}
      >
        {panelContent}
      </motion.aside>
    </>
  );
}
