import { chatTitle } from '../../i18n/chatTitle';
import { acpListSessions } from '../../acp/sessions';
import { listSidebarProjects, notifySidebarPlacement, setSidebarProjectVisible } from '../../utils/sidebarProjects';
import { ProjectEditor, projectEditorMessages } from './ProjectEditor';
import { ProjectFolderSummary } from './ProjectFolderSummary';
import { ProjectHoverCard } from './ProjectHoverCard';
import { ProjectCreator } from './ProjectCreator';
import { MainConversationRow } from './MainConversationRow';
import { AgentAvatar } from '../custom-agents/AgentAvatar';
import { getAcpControlClient } from '../../acp/acpConnection';

import { useNativeSchedules } from '../../acp/nativeSchedules';
import { sessionHasPendingPermission, subscribeAcpPermissionRequests } from '../../acp/permissionRequests';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Archive, MoreHorizontal, Pin, MessagesSquare, Clock3, ChevronRight, Folder, FolderOpen, Pencil, Settings, MessageCirclePlus, FolderMinus } from 'lucide-react';
import { toast } from 'react-toastify';
import { motion, useReducedMotion } from 'framer-motion';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../ui/collapsible';
import { useNavigationContext } from './NavigationContext';
import { useNavigationSessions } from '../../hooks/useNavigationSessions';
import {
  NAV_ITEMS,
  SETTINGS_NAV_ITEM,
  getNavItemLabel,
  type NavItem,
} from '../../hooks/useNavigationItems';
import { AppEvents } from '../../constants/events';
import { SessionIndicators } from '../SessionIndicators';
import type { PetSnapshot, PetTask } from '../../pets/petTypes';
import { acpArchiveSession, type SessionListItem } from '../../acp/sessions';
import { errorMessage } from '../../utils/conversionUtils';
import { cn } from '../../utils';
import type { ProjectGroup } from '../../utils/projectSessions';
import {
  getProjectAlias,
  saveProjectAlias,
  PROJECT_ALIAS_MAX_LENGTH,
} from '../../utils/projectAliases';
import { defineMessages, useIntl } from '../../i18n';
import type { WorkspaceMode } from '../../utils/navigationUtils';
import { withWorkspaceMode } from '../../utils/navigationUtils';
import { SidebarUpdateAction } from './SidebarUpdateAction';
import { UpdatePanel } from '../settings/app/UpdatePanel';
import { setSessionPinned, useSessionPins } from '../../utils/sessionPins';
import { setProjectPinned, useProjectPins } from '../../utils/projectPins';
import { workspaceLabel, projectPathIdentity } from '../../utils/projectSessions';
import { ConfirmationModal } from '../ui/ConfirmationModal';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
  DropdownMenuSeparator, DropdownMenuPortal, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger } from '../ui/dropdown-menu';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '../ui/dialog';
import { InlineEditText } from '../common/InlineEditText';
import { SessionActionsContextMenu } from '../SessionActionsHeader';
import { ConversationTitle } from '../ConversationTitle';
import { Tooltip, TooltipTrigger, TooltipContent } from '../ui/Tooltip';

type StreamState = 'idle' | 'loading' | 'streaming' | 'error';

interface SessionStatus {
  streamState: StreamState;
  hasUnreadActivity: boolean;
}

const i18n = defineMessages({
  pinSession: { id: 'sessionActions.pin', defaultMessage: 'Pin session' },
  unpinSession: { id: 'sessionActions.unpin', defaultMessage: 'Unpin session' },
  chatCount: { id: 'sessions.history.count', defaultMessage: '{count} conversations' },
  workspaceChats: { id: 'navigationPanel.workspaceChats', defaultMessage: '{count, plural, one {# recent conversation} other {# recent conversations}} · {active} running' },
  newWorkspaceChat: { id: 'navigationPanel.newWorkspaceChat', defaultMessage: 'Choose a workspace and start a conversation' },
  newTaskChat: { id: 'navigationPanel.newTaskChat', defaultMessage: 'New task conversation' },
  sectionActions: { id: 'navigationPanel.sectionActions', defaultMessage: '{section} options' },
  collapseGroup: { id: 'navigationPanel.collapseGroup', defaultMessage: 'Collapse group' },
  expandGroup: { id: 'navigationPanel.expandGroup', defaultMessage: 'Expand group' },
  pinProject: { id: 'navigationPanel.pinProject', defaultMessage: 'Pin project' },
  unpinProject: { id: 'navigationPanel.unpinProject', defaultMessage: 'Unpin project' },
  pinned: { id: 'navigationPanel.pinned', defaultMessage: 'Pinned' },
  actions: { id: 'sessionActionsHeader.actionsLabel', defaultMessage: 'Session actions' },
  chats: {
    id: 'navigationPanel.chats',
    defaultMessage: 'Tasks',
  },
  noChats: {
    id: 'navigationPanel.noChats',
    defaultMessage: 'No recent tasks',
  },
  workspaces: { id: 'navigationPanel.workspaces', defaultMessage: 'Workspaces' },
  untitledSession: {
    id: 'navigationPanel.untitledSession',
    defaultMessage: 'Untitled session',
  },
});

const sidebarCardClass = 'w-80 max-w-[calc(100vw-24px)] max-h-[var(--radix-tooltip-content-available-height)] overflow-y-auto rounded-xl border border-border-primary bg-background-primary p-3 text-text-primary text-left text-wrap shadow-lg animate-none data-[state=closed]:animate-none';

function SidebarTooltip({ children, onOpen }: { children: React.ReactNode; onOpen?: () => void }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const dismiss = () => setOpen(false);
    window.addEventListener('blur', dismiss);
    return () => window.removeEventListener('blur', dismiss);
  }, [open]);
  return <Tooltip delayDuration={240} skipDelayDuration={0} disableHoverableContent open={open} onOpenChange={value => {
    setOpen(value);
    if (value) onOpen?.();
  }}>{children}</Tooltip>;
}

export const projectGroupLabelClassName =
  'min-h-7 rounded-[10px] px-2 text-sm font-medium text-text-primary transition-colors hover:bg-background-tertiary';

interface NavRowProps {
  item: NavItem;
  active: boolean;
  onClick: () => void;
}

const NavRow: React.FC<NavRowProps> = ({ item, active, onClick }) => {
  const intl = useIntl();
  const Icon = item.icon;
  return (
    <button onClick={onClick} className="app-nav-link no-drag min-h-8 w-full py-1.5" aria-current={active ? 'page' : undefined}>
      <Icon className="size-4 shrink-0" />
      <span className="text-left flex-1 truncate">{getNavItemLabel(item, intl)}</span>
      {item.getTag && (
        <span className="text-xs font-mono text-text-secondary">{item.getTag()}</span>
      )}
    </button>
  );
};

function canMoveSession(session: SessionListItem) {
  return !session.globalConversation && !session.readonlyHistory && !session.agentProfile && !session.archivedAt;
}

async function moveSession(sessionId: string, workingDir?: string) {
  const client = await getAcpControlClient();
  const destination = workingDir ? 'project' : 'tasks';
  const result = await client.extMethod('_goose/unstable/session/navigation/move', {
    sessionId, destination, workingDir,
  }) as { sidebarProjectDir?: string };
  notifySidebarPlacement(sessionId, destination, workingDir, result?.sidebarProjectDir);
}

interface SessionRowProps {
  awaitingReply?: boolean;
  nested?: boolean;
  hasSchedule?: boolean;
  session: SessionListItem;
  active: boolean;
  streamState?: StreamState;
  isStopping?: boolean;
  hasUnreadActivity?: boolean;
  onClick: (id: string) => void;
  onRenamed: () => void;
  onForked?: (id: string) => void;
  hasProject?: boolean;
  projectMenu?: (session: SessionListItem) => React.ReactNode;
}

export const SessionRow = React.memo(function SessionRow({
  awaitingReply,
  nested = true,
  hasSchedule = false,
  session,
  active,
  streamState,
  isStopping,
  hasUnreadActivity: hasUnread = false,
  onClick: selectSession,
  onRenamed,
  onForked,
  hasProject,
  projectMenu,
}: SessionRowProps) {
  const onClick = () => selectSession(session.id);
  const intl = useIntl();
  const [isArchiving, setIsArchiving] = useState(false);
  const archiving = useRef(false);
  const pinned = useSessionPins().includes(session.id);
  const pendingPermission = React.useSyncExternalStore(
    subscribeAcpPermissionRequests, () => sessionHasPendingPermission(session.id)
  );
  // Older versions embedded the role avatar in the generated title itself.
  const role = session.agentProfile;
  const displayName = role && session.name === role.avatar + ' ' + role.name ? role.name : chatTitle(intl, session.name, session.userSetName);
  const isStreaming = streamState === 'streaming';
  const hasError = streamState === 'error';
  const archiveLabel = intl.formatMessage({
    id: 'sessions.action.archive',
    defaultMessage: 'Archive session',
  });
  const isBusy = isStreaming || streamState === 'loading';
  const fullTitle = displayName || intl.formatMessage(i18n.untitledSession);
  const [cardOpenedAt, setCardOpenedAt] = useState(Date.now);
  const updated = [session.updatedAt, session.lastMessageAt, session.createdAt]
    .map(value => new Date(value ?? '')).find(date => Number.isFinite(date.getTime()));
  const elapsedSeconds = updated ? (updated.getTime() - cardOpenedAt) / 1000 : 0;
  const relativeUnit = Math.abs(elapsedSeconds) >= 86400 ? 'day' : Math.abs(elapsedSeconds) >= 3600 ? 'hour' : Math.abs(elapsedSeconds) >= 60 ? 'minute' : 'second';
  const relativeDivisor = relativeUnit === 'day' ? 86400 : relativeUnit === 'hour' ? 3600 : relativeUnit === 'minute' ? 60 : 1;
  const workspace = session.workingDir
    ? getProjectAlias(session.workingDir, workspaceLabel(session.workingDir, session.workspaceOrigin, fullTitle, role?.name))
    : intl.formatMessage({ id: 'navigationPanel.noWorkspace', defaultMessage: 'No workspace' });

  const handleArchive = async () => {
    if (archiving.current || isBusy) return;
    archiving.current = true;
    setIsArchiving(true);
    try {
      await acpArchiveSession(session.id);
      toast.success(intl.formatMessage({
        id: 'sessions.toast.archived', defaultMessage: 'Session archived',
      }));
    } catch (error) {
      toast.error(intl.formatMessage({
        id: 'sessions.toast.archiveFailed',
        defaultMessage: 'Failed to update session archive: {error}',
      }, { error: errorMessage(error) }));
    } finally {
      archiving.current = false;
      setIsArchiving(false);
    }
  };

  return (
    <SessionActionsContextMenu session={session} onSessionRenamed={onRenamed} onSessionForked={onForked}
      placement={canMoveSession(session) ? {
        inProject: nested,
        hasProject,
        projectMenu: () => projectMenu?.(session),
        toggle: !nested && !session.workingDir ? undefined : () => void moveSession(session.id, nested ? undefined : session.workingDir)
          .catch(error => toast.error(errorMessage(error))),
      } : undefined}>
      <SidebarTooltip onOpen={() => setCardOpenedAt(Date.now())}>
        <TooltipTrigger asChild>
          <div
            data-session-row
            data-move-session={canMoveSession(session) ? session.id : undefined}
            onPointerDown={event => event.stopPropagation()}
            onKeyDown={event => {
              // Radix's surrounding menu trigger consumes Enter/Space. Let each
              // nested button receive its native keyboard activation instead.
              if ((event.key === 'Enter' || event.key === ' ') &&
                  (event.target as HTMLElement).closest('button')) event.stopPropagation();
            }}
            onClick={(event) => {
              if ((event.target as HTMLElement).closest('button')) return;
              onClick();
            }}
            className={cn(
              'group/session-row relative flex min-h-7 items-center gap-1.5 py-0.5 rounded-[10px] cursor-default text-sm font-normal',
              nested ? '-ml-3 mr-0 pl-6 pr-2' : 'ml-1 mr-0 min-h-8 px-3',
              !nested && hasSchedule && 'pl-7',
              'transition-colors',
              active && 'bg-background-tertiary'
            )}
          >
            {hasSchedule && (
              <Clock3
                aria-label={intl.formatMessage({
                  id: 'nativeSchedule.title',
                  defaultMessage: 'Automation tasks',
                })}
                className="absolute left-1 top-1/2 -translate-y-1/2 size-3.5 text-text-secondary"
              />
            )}

            <button type="button" onClick={onClick} aria-current={active ? 'page' : undefined}
              className="flex min-w-0 flex-1 items-center gap-1 rounded-sm text-left text-text-primary focus-visible:outline focus-visible:outline-2">
              <ConversationTitle>{fullTitle}</ConversationTitle>
              {(pendingPermission || awaitingReply) && (
                <SessionIndicators isStopping={isStopping} pendingPermission={pendingPermission} awaitingReply={awaitingReply}
                  isStreaming={isStreaming} hasUnread={hasUnread} hasError={hasError} />
              )}
            </button>

            <button
              type="button"
              aria-label={intl.formatMessage(pinned ? i18n.unpinSession : i18n.pinSession)}
              aria-pressed={pinned}
              onClick={(event) => {
                event.stopPropagation();
                try { setSessionPinned(session.id, !pinned); }
                catch (error) { toast.error(errorMessage(error)); }
              }}
              className="hidden size-6 shrink-0 items-center justify-center rounded-md text-text-secondary group-hover/session-row:flex group-focus-within/session-row:flex hover:bg-background-secondary"
            >
              <Pin className={cn('size-3.5', pinned && 'fill-current')} />
            </button>
            <button
              type="button"
              aria-label={archiveLabel}
              title={archiveLabel}
              disabled={isBusy || isArchiving}
              aria-busy={isArchiving}
              onClick={(event) => {
                event.stopPropagation();
                void handleArchive();
              }}
              className="hidden size-6 shrink-0 items-center justify-center rounded-md text-text-secondary group-hover/session-row:flex group-focus-within/session-row:flex hover:bg-background-secondary hover:text-text-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-border-primary disabled:cursor-not-allowed disabled:opacity-30"
            >
              <Archive className="size-3.5" aria-hidden="true" />
            </button>
            {!pendingPermission && !awaitingReply && (
              <SessionIndicators isStopping={isStopping} isStreaming={isStreaming} hasUnread={hasUnread} hasError={hasError} />
            )}
          </div>
        </TooltipTrigger>
        <TooltipContent side="right" align="start" sideOffset={8} collisionPadding={12}
          arrowClassName="invisible pointer-events-none"
          className={cn(sidebarCardClass, 'px-2.5 py-2 shadow-sm')}>
          <div className="flex items-baseline justify-between gap-3">
            <span className="min-w-0 text-sm font-semibold leading-5 [overflow-wrap:anywhere]">{fullTitle}</span>
            <span className="shrink-0 text-xs text-text-secondary">
              {updated ? (
                <time dateTime={updated.toISOString()}>
                  {Math.abs(elapsedSeconds) < 60
                    ? intl.formatMessage({ id: 'navigationPanel.justNow', defaultMessage: 'Just now' })
                    : intl.formatRelativeTime(Math.round(elapsedSeconds / relativeDivisor), relativeUnit, { numeric: 'auto' })}
                </time>
              ) : intl.formatMessage({ id: 'navigationPanel.unknownTime', defaultMessage: 'Time unavailable' })}
            </span>
          </div>
          <div className="mt-1.5 flex items-center gap-1.5 text-xs text-text-secondary">
            <Folder className="size-3.5 shrink-0" aria-hidden="true" />
            <span className="min-w-0 truncate" title={session.workingDir}>{workspace}</span>
          </div>
        </TooltipContent>

      </SidebarTooltip>
    </SessionActionsContextMenu>
  );
});

interface ProjectSessionGroupProps {
  avatars?: Record<string, string>;
  onNewChat?: (path: string) => void;
  onOpenGit?: (group: ProjectGroup) => void;
  group: ProjectGroup;
  activeCount?: number;
  renderSession: (session: SessionListItem) => React.ReactNode;
}

// The rows follow selection and task updates. Keep those updates out of the
// project header, menus and dialogs while preserving their local state.
const ProjectRowRenderer = React.createContext<ProjectSessionGroupProps['renderSession']>(() => null);

export const ProjectSessionGroup: React.FC<ProjectSessionGroupProps> = ({ renderSession, ...props }) => (
  <ProjectRowRenderer.Provider value={renderSession}>
    <ProjectGroupView {...props} />
  </ProjectRowRenderer.Provider>
);

const ProjectGroupView = React.memo(function ProjectGroupView({
  group,
  activeCount = 0,
  onNewChat,
  onOpenGit,
  avatars = {},
}: Omit<ProjectSessionGroupProps, 'renderSession'>) {
  const intl = useIntl();
  const [expanded, setExpanded] = useState(true);
  const agent = group.sessions.find(session => session.agentProfile)?.agentProfile;
  const projectIcon = agent ? (
    <AgentAvatar
      snapshotName={agent.name}
      identity={agent.id}
      avatar={avatars[agent.id] ?? agent.avatar}
      className="size-4 shrink-0"
    />
  ) : expanded ? (
    <FolderOpen className="size-4 shrink-0" aria-hidden="true" />
  ) : (
    <Folder className="size-4 shrink-0" aria-hidden="true" />
  );
  const [displayName, setDisplayName] = useState(() => getProjectAlias(group.path, group.label));
  const [isRenaming, setIsRenaming] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const projectPins = useProjectPins();
  const pinned = projectPins.includes(projectPathIdentity(group.path));
  const togglePin = () => {
    try { setProjectPinned(group.path, !pinned); } catch (error) { toast.error(errorMessage(error)); }
  };
  const [menuOpen, setMenuOpen] = useState(false);
  const [archiveIds, setArchiveIds] = useState<string[] | null>(null);
  const [archiveBusy, setArchiveBusy] = useState(false);
  const archiveInFlight = useRef(false);
  const openProjectFolder = async () => {
    try {
      if (!(await window.electron.openDirectoryInExplorer(group.path))) {
        throw new Error(group.path);
      }
    } catch (error) {
      toast.error(intl.formatMessage({
        id: 'sessionActionsHeader.openFolderFailed',
        defaultMessage: 'Unable to open the session folder: {error}',
      }, { error: errorMessage(error) }));
    }
  };
  const prepareArchive = async () => {
    if (archiveInFlight.current) return;
    archiveInFlight.current = true;
    setArchiveBusy(true);
    try {
      const groups = await listSidebarProjects(acpListSessions);
      const target = groups.find(item => projectPathIdentity(item.path) === projectPathIdentity(group.path));
      setArchiveIds([...new Set(target?.sessions.map(s => s.id))]);
    } catch (error) { toast.error(errorMessage(error)); }
    finally { archiveInFlight.current = false; setArchiveBusy(false); }
  };
  const confirmArchive = async () => {
    if (!archiveIds || archiveInFlight.current) return;
    archiveInFlight.current = true;
    setArchiveBusy(true);
    const remaining = [...archiveIds];
    try {
      for (const id of archiveIds) {
        await acpArchiveSession(id);
        remaining.shift();
      }
      setArchiveIds(null);
    } catch (error) {
      setArchiveIds(remaining);
      toast.error(errorMessage(error));
    } finally { archiveInFlight.current = false; setArchiveBusy(false); }
  };

  useEffect(() => {
    const persistedName = getProjectAlias(group.path, group.label);
    setDisplayName(persistedName);
    setIsEditing(false);
  }, [group.label, group.path]);

  return (
    <Collapsible open={expanded} onOpenChange={setExpanded} className="mb-1.5">
      {isRenaming ? (
        <div className="flex min-h-7 items-center gap-2 px-2">
          {projectIcon}
          <InlineEditText initiallyEditing value={displayName} maxLength={PROJECT_ALIAS_MAX_LENGTH}
            editButtonLabel={intl.formatMessage({ id: 'navigationPanel.projectName', defaultMessage: 'Project name' })}
            placeholder={group.label} allowEmpty
            onSave={name => setDisplayName(saveProjectAlias(group.path, name, group.label))}
            onEditEnd={() => setIsRenaming(false)} />
        </div>
      ) : <div
        data-workspace-row
        onContextMenu={event => { event.preventDefault(); setMenuOpen(true); }}
        className={cn(
          projectGroupLabelClassName,
          'group/project-row relative flex w-full items-center gap-1.5'
        )}
      >
        <ProjectHoverCard label={displayName} disabled={menuOpen || isEditing} className={cn(sidebarCardClass, 'px-2.5 py-2 shadow-sm')} trigger={
            <CollapsibleTrigger type="button" aria-label={displayName}
              className="flex w-full min-h-7 min-w-0 flex-1 items-center gap-2 rounded-md text-left group-hover/project-row:pr-14 group-focus-within/project-row:pr-14 [@media(hover:none)]:pr-14 focus-visible:ring-2 focus-visible:ring-ring">
              {projectIcon}
              <ConversationTitle>{displayName}</ConversationTitle>
            </CollapsibleTrigger>
          }>
            <div className="flex items-center gap-2 text-sm font-semibold leading-5">
              {projectIcon}
              <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{displayName}</span>
              <button type="button" onClick={togglePin} aria-label={intl.formatMessage(pinned ? i18n.unpinProject : i18n.pinProject)}
                className="flex size-6 shrink-0 items-center justify-center rounded-md text-text-secondary hover:bg-background-secondary hover:text-text-primary focus-visible:ring-2 focus-visible:ring-ring">
                <Pin className={cn('size-3.5', pinned && 'fill-current')} />
              </button>
            </div>
            <div className="mt-1 flex items-center gap-2 text-xs text-text-secondary">
              <MessagesSquare className="size-4 shrink-0" aria-hidden="true" />
              {intl.formatMessage(activeCount ? i18n.workspaceChats : i18n.chatCount, { count: group.sessions.length, active: activeCount })}
            </div>
            <ProjectFolderSummary cwd={group.path} onEdit={() => setIsEditing(true)}
              onOpenGit={onOpenGit && (() => onOpenGit(group))} />
        </ProjectHoverCard>

        <div className="absolute right-2 flex items-center gap-1">
          <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
            <DropdownMenuTrigger asChild>
              <button type="button" aria-label={intl.formatMessage({ id: 'navigationPanel.projectActions', defaultMessage: 'Project actions' })}
                className="project-row-action">
                <MoreHorizontal className="size-3.5" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuItem onSelect={() => void openProjectFolder()}>
                <FolderOpen className="size-4" />
                {intl.formatMessage({ id: 'sessionActionsHeader.openFolder', defaultMessage: 'Open folder' })}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={togglePin}><Pin className="size-4" />{intl.formatMessage(pinned ? i18n.unpinProject : i18n.pinProject)}</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => setIsRenaming(true)}>
                <Pencil className="size-4" />{intl.formatMessage({ id: 'navigationPanel.renameProject', defaultMessage: 'Rename project' })}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setIsEditing(true)}>
                <Settings className="size-4" />{intl.formatMessage(projectEditorMessages.edit)}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem disabled={archiveBusy} onSelect={() => void prepareArchive()}>
                <Archive className="size-4" />{intl.formatMessage({ id: 'navigationPanel.archiveProjectChats', defaultMessage: 'Archive conversations in project' })}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => {
                try { setSidebarProjectVisible(group.path, false); } catch (error) { toast.error(errorMessage(error)); }
              }}>
                <FolderMinus className="size-4" aria-hidden="true" />{intl.formatMessage({ id: 'navigationPanel.removeProject', defaultMessage: 'Remove project' })}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <button
            type="button"
            aria-label={intl.formatMessage({ id: 'navigationPanel.newProjectChat', defaultMessage: 'New conversation in project' })}
            title={intl.formatMessage({ id: 'navigationPanel.newProjectChat', defaultMessage: 'New conversation in project' })}
            onClick={() => onNewChat?.(group.path)}
            className="project-row-action"
          >
            <MessageCirclePlus className="size-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>}
      <CollapsibleContent className="codepro-disclosure-content project-chats">
        <div className="ml-3 pl-2.5 pt-1">
          {group.sessions.length === 0 ? (
            <div className="flex min-h-7 items-center pl-3 text-sm text-text-secondary">
              {intl.formatMessage({ id: 'navigationPanel.emptyProject', defaultMessage: 'No chats yet' })}
            </div>
          ) : (
            <ProjectRowRenderer.Consumer>
              {render => group.sessions.map(session => render(session))}
            </ProjectRowRenderer.Consumer>
          )}
        </div>
      </CollapsibleContent>
      {isEditing && <ProjectEditor cwd={group.path} onClose={() => setIsEditing(false)} />}
      <Dialog open={archiveIds !== null} onOpenChange={open => { if (!open && !archiveBusy) setArchiveIds(null); }}>
        <DialogContent><DialogHeader>
          <DialogTitle>{intl.formatMessage({ id: 'navigationPanel.archiveProjectChats', defaultMessage: 'Archive conversations in project' })}</DialogTitle>
          <DialogDescription>{intl.formatMessage({ id: 'navigationPanel.archiveProjectConfirm', defaultMessage: 'Archive {count} conversations in {name}? Project files stay unchanged. Conversations can be restored in Settings → Archived chats.' }, { count: archiveIds?.length ?? 0, name: displayName })}</DialogDescription>
        </DialogHeader><DialogFooter>
          <button disabled={archiveBusy} onClick={() => setArchiveIds(null)}>{intl.formatMessage({ id: 'common.cancel', defaultMessage: 'Cancel' })}</button>
          <button disabled={archiveBusy || !archiveIds?.length} onClick={() => void confirmArchive()}>{intl.formatMessage({ id: 'sessions.action.archive', defaultMessage: 'Archive session' })}</button>
        </DialogFooter></DialogContent>
      </Dialog>
    </Collapsible>
  );
});

interface NavigationProps {
  className?: string;
  workspaceMode: WorkspaceMode;
  needsTrafficLightInset?: boolean;
}

interface NavigationSectionProps {
  children: React.ReactNode;
  title?: string;
  newChat?: { label: string; open: () => void };
  menuItems?: React.ReactNode;
}

// Keep the disclosure and Radix menu mounted independently of changing chat rows.
// The slots still receive the current route's actions, including while a menu is open.
const SectionSlots = React.createContext<NavigationSectionProps>({ children: null });

export function NavigationChatsSection(props: NavigationSectionProps) {
  return (
    <SectionSlots.Provider value={props}>
      <NavigationSectionView title={props.title} hasActions={!!props.newChat} />
    </SectionSlots.Provider>
  );
}

const NavigationSectionView = React.memo(function NavigationSectionView({
  title,
  hasActions,
}: { title?: string; hasActions: boolean }) {
  const intl = useIntl();
  const [expanded, setExpanded] = useState(true);
  const section = title ?? intl.formatMessage(i18n.chats);
  const more = intl.formatMessage(i18n.sectionActions, { section });
  const actionClass = 'grid size-7 shrink-0 place-items-center rounded-md text-text-secondary hover:bg-background-secondary hover:text-text-primary focus-visible:ring-1 opacity-0 pointer-events-none group-hover/heading:opacity-100 group-hover/heading:pointer-events-auto group-has-[:focus-visible]/heading:opacity-100 data-[state=open]:opacity-100 [@media(hover:none)]:opacity-100 [@media(hover:none)]:pointer-events-auto';
  return (
    <Collapsible open={expanded} onOpenChange={setExpanded} className="min-h-0 shrink-0 flex flex-col mt-2.5">
      <div className="group/heading flex min-w-0 items-center pl-4 pr-2">
        <CollapsibleTrigger className="flex min-w-0 flex-1 items-center gap-1 py-1 text-xs font-medium text-text-secondary hover:text-text-primary">
          <ChevronRight
            className={cn(
              'w-3 h-3 transition-transform motion-reduce:transition-none',
              expanded && 'rotate-90'
            )}
          />
          <span className="truncate">{section}</span>
        </CollapsibleTrigger>
        {hasActions && <>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" className={actionClass} aria-label={more} title={more}><MoreHorizontal size={15} /></button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <SectionSlots.Consumer>{({ menuItems }) => menuItems}</SectionSlots.Consumer>
              <DropdownMenuItem onSelect={() => setExpanded(!expanded)}>
                {intl.formatMessage(expanded ? i18n.collapseGroup : i18n.expandGroup)}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <SectionSlots.Consumer>
            {({ newChat }) => newChat && (
              <button type="button" className={actionClass} onClick={newChat.open} title={newChat.label} aria-label={newChat.label}>
                <MessageCirclePlus size={15} />
              </button>
            )}
          </SectionSlots.Consumer>
        </>}
      </div>
      <CollapsibleContent className="codepro-disclosure-content min-h-0">
        <div className="pl-2 pr-1 pb-2 pt-1">
          <SectionSlots.Consumer>{({ children }) => children}</SectionSlots.Consumer>
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
});

interface NavigationHeaderSlotProps {
  onNewChat: () => void;
  needsTrafficLightInset?: boolean;
}

export const NavigationHeaderSlot: React.FC<NavigationHeaderSlotProps> = ({
  onNewChat,
  needsTrafficLightInset = false,
}) => {
  const intl = useIntl();
  return (
    <div
      data-testid="navigation-header-slot"
      className="relative z-30 flex shrink-0 flex-col px-3"
    >
      <div className={cn('flex h-10 min-w-0 items-center', !needsTrafficLightInset && 'pr-[76px]')}>
        <button
          type="button"
          onClick={onNewChat}
          title={intl.formatMessage({
            id: 'keyboardShortcuts.newChatLabel',
            defaultMessage: 'New Chat',
          })}
          className="no-drag min-w-0 truncate rounded-lg pl-2 pr-1 py-1 text-[15px] font-semibold tracking-tight text-text-primary transition-colors hover:text-neutral-950 dark:hover:text-neutral-50 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-border-primary"
        >
          CodeBuddy
        </button>
      </div>
    </div>
  );
};

export const Navigation: React.FC<NavigationProps> = ({
  className,
  workspaceMode,
  needsTrafficLightInset,
}) => {
  const [agentAvatars, setAgentAvatars] = useState<Record<string, string>>({});
  useEffect(() => {
    let disposed = false;
    let version = 0;
    const refresh = async () => {
      const current = ++version;
      try {
        const client = await getAcpControlClient();
        const result = await client.extMethod('_codebuddy/agents/list', {}) as unknown as { profiles: { id: string; avatar: string }[] };
        if (!disposed && current === version) setAgentAvatars(Object.fromEntries(result.profiles.map(profile => [profile.id, profile.avatar])));
      } catch { /* Keep the last known display; workspace snapshots remain the fallback. */ }
    };
    void refresh();
    window.addEventListener(AppEvents.AGENT_PROFILES_CHANGED, refresh);
    window.addEventListener('focus', refresh);
    return () => { disposed = true; window.removeEventListener(AppEvents.AGENT_PROFILES_CHANGED, refresh); window.removeEventListener('focus', refresh); };
  }, []);

  const intl = useIntl();
  const nativeTasks = useNativeSchedules();
  const [updateOpen, setUpdateOpen] = useState(false);
  const scheduledSessions = useMemo(
    () => new Set<string>(nativeTasks.records.map((task) => task.sessionId)),
    [nativeTasks.records]
  );
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const reducedMotion = useReducedMotion();
  const { isNavExpanded } = useNavigationContext();
  const location = useLocation();

  const visibleItems = useMemo<NavItem[]>(() => NAV_ITEMS, []);

  const isActive = useCallback(
    (path: string) => location.pathname === withWorkspaceMode(path, workspaceMode),
    [location.pathname, workspaceMode]
  );

  const {
    recentSessions,
    recentTaskSessions,
    recentSessionsByProject,
    activeSessionId,
    fetchSessions,
    handleNavClick,
    handleSessionClick,
  } = useNavigationSessions();
  const navigate = useNavigate();
  const openDraft = useCallback((workingDir: string) => {
    if (workingDir) setSidebarProjectVisible(workingDir, true);
    navigate(withWorkspaceMode('/pair', workspaceMode), { state: { draftOnly: true, workingDir } });
  }, [navigate, workspaceMode]);
  const [workspaceName, setWorkspaceName] = useState<string>();
  const chooseWorkspace = () => setWorkspaceName('');
  const pinnedProjects = useProjectPins();
  const sortedProjects = [...recentSessionsByProject].sort((a, b) => {
    const rank = (path: string) => {
      const index = pinnedProjects.indexOf(projectPathIdentity(path));
      return index < 0 ? Infinity : index;
    };
    return rank(a.path) - rank(b.path) || 0;
  });

  const [sessionStatuses, setSessionStatuses] = useState<Map<string, SessionStatus>>(new Map());
  const [petTasks, setPetTasks] = useState<PetTask[] | null>(null);
  const taskStates = useMemo(() => petTasks && new Map(
    petTasks.map(task => [task.sessionId, task] as const)
  ), [petTasks]);
  useEffect(() => {
    if (!window.electron?.desktopPet) return;
    let waitingForInitial = true;
    const receive = (_event: unknown, value: unknown) => {
      waitingForInitial = false;
      setPetTasks((value as PetSnapshot).tasks ?? []);
    };
    const unsubscribePet = window.electron.on('pet-changed', receive);
    void window.electron.desktopPet({ action: 'get' }).then(value => {
      if (waitingForInitial) receive(null, value);
    }).catch(error => {
      // The packaged window can open before the optional pet registry. Keep
      // local session status until its existing pet-changed event arrives.
      console.warn('Initial pet task snapshot unavailable', error);
    });
    return () => {
      waitingForInitial = false;
      unsubscribePet?.();
    };
  }, []);

  const registryReady = taskStates !== null;
  useEffect(() => {
    const handleStatusUpdate = (event: Event) => {
      const { sessionId, streamState } = (event as CustomEvent).detail;
      setSessionStatuses((prev) => {
        const existing = prev.get(sessionId);
        // Opening history is a view transition. Only the reconciled session
        // state can conclude a turn that this window has already observed.
        if (streamState === 'loading' && existing?.streamState === 'streaming') return prev;
        if (existing?.streamState === streamState) return prev;
        // Once the task registry is ready it owns unread badges. Idle is the lookup default.
        const hasUnreadActivity = !registryReady && (!!existing?.hasUnreadActivity ||
          (existing?.streamState === 'streaming' && streamState === 'idle'));
        if (!existing && streamState === 'idle') return prev;
        const next = new Map(prev);
        if (streamState === 'idle' && !hasUnreadActivity) next.delete(sessionId);
        else next.set(sessionId, { streamState, hasUnreadActivity });
        return next;
      });
    };

    window.addEventListener(AppEvents.SESSION_STATUS_UPDATE, handleStatusUpdate);
    return () => window.removeEventListener(AppEvents.SESSION_STATUS_UPDATE, handleStatusUpdate);
  }, [registryReady]);

  const clearUnread = useCallback((sessionId: string) => {
    setSessionStatuses((prev) => {
      const status = prev.get(sessionId);
      if (status?.hasUnreadActivity) {
        const next = new Map(prev);
        if (status.streamState === 'idle') next.delete(sessionId);
        else next.set(sessionId, { ...status, hasUnreadActivity: false });
        return next;
      }
      return prev;
    });
  }, []);

  const navFocusRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (isNavExpanded) {
      fetchSessions();
      requestAnimationFrame(() => navFocusRef.current?.focus());
    }
  }, [isNavExpanded, fetchSessions]);

  const streamStateFor = (id: string): StreamState => {
    const task = taskStates?.get(id)?.state;
    if (task === 'working') return 'streaming';
    if (task === 'blocked') return 'error';
    if (task === 'completed' || task === 'input') return 'idle';
    return sessionStatuses.get(id)?.streamState ?? 'idle';
  };

  const mainTask = petTasks?.find(task => task.globalConversation);
  const mainId = mainTask?.sessionId ?? recentSessions.find(session => session.globalConversation)?.id;
  const mainPendingPermission = React.useSyncExternalStore(
    subscribeAcpPermissionRequests, () => !!mainId && sessionHasPendingPermission(mainId)
  );
  const mainActive = !!mainId && activeSessionId === mainId;
  const mainState = taskStates?.get(mainId ?? '')?.state ??
    (mainId && sessionStatuses.get(mainId)?.streamState === 'streaming' ? 'working' : undefined);

  const openProjectGit = useCallback((group: ProjectGroup) => {
    const chats = group.sessions.filter(chat => projectPathIdentity(chat.workingDir) === projectPathIdentity(group.path) &&
      (!chat.workspaceBinding || chat.workspaceBinding === 'writable_project'));
    const target = chats.find(chat => chat.id === activeSessionId) ?? chats[0];
    if (target) {
      clearUnread(target.id);
      handleSessionClick(target.id, group.path);
    } else {
      navigate('/codepro/pair', { state: { draftOnly: true, workingDir: group.path, projectGitRoot: group.path } });
    }
  }, [activeSessionId, navigate, handleSessionClick, clearUnread]);
  const selectSession = useCallback((id: string) => {
    clearUnread(id);
    handleSessionClick(id);
  }, [clearUnread, handleSessionClick]);

  const [moveTarget, setMoveTarget] = useState<{
    session: SessionListItem; path: string; label?: string; switchFolder: boolean;
  }>();
  const [folderConfig, setFolderConfig] = useState<{
    version: string; folders: { path: string; access: 'write' | 'reference' }[];
  }>();
  const movePath = moveTarget?.path;
  useEffect(() => {
    if (!movePath) return;
    let live = true;
    void getAcpControlClient().then(client => client.extMethod('_codebuddy/project-folders/get', { cwd: movePath }))
      .then(config => { if (live) setFolderConfig(config as typeof folderConfig); })
      .catch(error => { if (live) { setMoveTarget(undefined); toast.error(errorMessage(error)); } });
    return () => { live = false; };
  }, [movePath]);
  const [moving, setMoving] = useState(false);
  const requestMove = (session: SessionListItem, path?: string) => {
    if (!canMoveSession(session)) return;
    if (!path || (!session.workingDir && !session.workspaceBinding) ||
        projectPathIdentity(session.workingDir) === projectPathIdentity(path)) {
      void moveSession(session.id, path).catch(error => toast.error(errorMessage(error)));
      return;
    }
    if (['loading', 'streaming'].includes(streamStateFor(session.id))) {
      toast.info(intl.formatMessage({ id: 'navigationPanel.stopBeforeMove', defaultMessage: 'Stop the current task before changing its workspace.' }));
      return;
    }
    const target = sortedProjects.find(group => projectPathIdentity(group.path) === projectPathIdentity(path));
    if (!target || target.sessions.some(item => item.agentProfile)) return;
    if (session.sessionType === 'scheduled' || session.workspaceBinding === 'root_container' ||
        session.workspaceBinding === 'project_container') {
      void moveSession(session.id, path).catch(error => toast.error(errorMessage(error)));
      return;
    }
    setFolderConfig(undefined);
    setMoveTarget({ session, path, label: getProjectAlias(target.path, target.label),
      switchFolder: session.workspaceOrigin === 'default' || !session.workingDir });
  };
  // As with chat image drags, keep internal moves in the renderer. Windows
  // can finish a short native drag before Chromium delivers its first dragover.
  const dragged = useRef(false);
  const startMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!event.isPrimary) return;
    dragged.current = false;
    if (event.button !== 0 || event.pointerType === 'touch') return;
    const origin = event.target as HTMLElement;
    const row = origin.closest<HTMLElement>('[data-move-session]');
    if (!row || origin.closest('button[aria-label]')) return;
    const { currentTarget: list, pointerId, clientX, clientY } = event;
    const controller = new AbortController();
    const options = { signal: controller.signal, capture: true };
    const clear = () => {
      controller.abort();
      setDropTarget(null);
    };
    const targetAt = (e: globalThis.PointerEvent) => {
      const zone = document.elementFromPoint(e.clientX, e.clientY)
        ?.closest<HTMLElement>('[data-project-drop], [data-task-drop]');
      if (!zone || !list.contains(zone) || zone.contains(row)) return null;
      return zone.dataset.projectDrop ?? 'tasks';
    };
    window.addEventListener('pointermove', e => {
      if (e.pointerId !== pointerId) return;
      if (!row.isConnected || !(e.buttons & 1)) return clear();
      if (!dragged.current) {
        if (Math.hypot(e.clientX - clientX, e.clientY - clientY) < 5) return;
        dragged.current = true;
        list.setPointerCapture(pointerId);
      }
      const bounds = list.getBoundingClientRect();
      if (e.clientY < bounds.top + 20) list.scrollBy(0, -12);
      if (e.clientY > bounds.bottom - 20) list.scrollBy(0, 12);
      setDropTarget(targetAt(e));
    }, options);
    list.addEventListener('lostpointercapture', clear, options);
    window.addEventListener('pointercancel', clear, options);
    window.addEventListener('blur', clear, { signal: controller.signal });
    window.addEventListener('keydown', e => { if (e.key === 'Escape') clear(); }, options);
    window.addEventListener('pointerup', e => {
      if (e.pointerId !== pointerId) return;
      clear();
      if (!dragged.current || !row.isConnected) return;
      const target = targetAt(e);
      const source = recentTaskSessions.find(s => s.id === row.dataset.moveSession)
        ?? sortedProjects.flatMap(group => group.sessions).find(s => s.id === row.dataset.moveSession);
      if (target && source) requestMove(source, target === 'tasks' ? undefined : target);
    }, options);
  };
  const projectMenu = (session: SessionListItem) => {
    const targets = sortedProjects.filter(group => projectPathIdentity(group.path) !== projectPathIdentity(session.sidebarProjectDir ?? session.workingDir)
      && !group.sessions.some(item => item.agentProfile));
    if (!targets.length) return null;
    return (
      <DropdownMenuSub>
        <DropdownMenuSubTrigger className="gap-2">
          <FolderOpen className="size-4" />
          {intl.formatMessage({ id: 'navigationPanel.moveToProject', defaultMessage: 'Move to project' })}
        </DropdownMenuSubTrigger>
        <DropdownMenuPortal>
          <DropdownMenuSubContent className="max-h-[min(50vh,24rem)] max-w-72 overflow-y-auto">
            {targets.map(group => (
              <DropdownMenuItem key={group.path} title={group.path} onSelect={() => requestMove(session, group.path)}>
                <span className="truncate">{getProjectAlias(group.path, group.label)}</span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuSubContent>
        </DropdownMenuPortal>
      </DropdownMenuSub>
    );
  };
  const renderSession = (session: SessionListItem, nested = true) => {
    const task = taskStates?.get(session.id);
    const local = sessionStatuses.get(session.id);
    return (
      <SessionRow
        key={session.id}
        session={session}
        nested={nested}
        hasSchedule={scheduledSessions.has(session.id)}
        active={session.id === activeSessionId}
        streamState={streamStateFor(session.id)}
        isStopping={task?.state === 'working' && task.activity?.kind === 'stopping'}
        hasUnreadActivity={taskStates ? task?.state === 'completed' : local?.hasUnreadActivity ?? false}
        onClick={selectSession}
        onRenamed={fetchSessions}
        awaitingReply={Boolean(task?.questions?.length)}
        onForked={handleSessionClick}
        hasProject={!nested && sortedProjects.some(group => projectPathIdentity(group.path) === projectPathIdentity(session.workingDir))}
        projectMenu={projectMenu}
      />
    );
  };

  return (
    <motion.div
      ref={navFocusRef}
      tabIndex={-1}
      initial={false}
      animate={{ opacity: isNavExpanded ? 1 : 0 }}
      transition={{ duration: reducedMotion ? 0 : 0.18 }}
      className={cn(
        'shell-navigation bg-background-primary outline-none flex flex-col h-full',
        // Keep the native controls outside the scrollport, even when zoom
        // makes the entire sidebar scroll. The border retains the shell background.
        needsTrafficLightInset && 'border-t-[2.5rem] border-t-transparent',
        className
      )}
    >
      {workspaceName !== undefined && <ProjectCreator initialName={workspaceName}
        onReturn={setWorkspaceName} onClose={() => setWorkspaceName(undefined)} onCreated={openDraft} />}
      <NavigationHeaderSlot
        onNewChat={() => handleNavClick('/')}
        needsTrafficLightInset={needsTrafficLightInset}
      />

      <div className="px-2 flex flex-col">
        {visibleItems.map((item) => (
          <NavRow
            key={item.id}
            item={item}
            active={isActive(item.path)}
            onClick={() => handleNavClick(item.path)}
          />
        ))}
      </div>

      <MainConversationRow
        onOpen={handleSessionClick}
        onConfigure={() => navigate(withWorkspaceMode('/settings', workspaceMode), { state: { section: 'models' } })}
        active={mainActive}
        taskState={mainState}
        pendingPermission={mainPendingPermission}
        awaitingReply={Boolean(mainTask?.questions?.length)}
      />
      <div onPointerDownCapture={startMove}
        onClickCapture={event => {
          if (dragged.current && event.detail) {
            event.preventDefault();
            event.stopPropagation();
          }
        }} className="sidebar-scrollbar flex min-h-0 flex-1 select-none flex-col overflow-y-auto overflow-x-hidden pb-2">
        {sortedProjects.length > 0 && (
          <NavigationChatsSection title={intl.formatMessage(i18n.workspaces)}
            newChat={{ label: intl.formatMessage(i18n.newWorkspaceChat), open: chooseWorkspace }}
            menuItems={<DropdownMenuItem onSelect={chooseWorkspace}>{intl.formatMessage(i18n.newWorkspaceChat)}</DropdownMenuItem>}>
            {sortedProjects.map((group: ProjectGroup) => (
              <div key={group.path} data-project-drop={group.sessions.some(item => item.agentProfile) ? undefined : group.path}
                data-drop-active={dropTarget === group.path || undefined}
                className={cn('min-h-14 rounded-lg pb-3 transition-colors', dropTarget === group.path && 'bg-background-tertiary ring-1 ring-inset ring-blue-400')}><ProjectSessionGroup group={group}
                activeCount={group.sessions.filter(s => streamStateFor(s.id) === 'streaming').length} avatars={agentAvatars} renderSession={renderSession} onNewChat={openDraft} onOpenGit={workspaceMode === 'codepro' ? openProjectGit : undefined} /></div>
            ))}
          </NavigationChatsSection>
        )}
        <div data-task-drop data-drop-active={dropTarget === 'tasks' || undefined}
          className={cn('min-h-32 flex-auto shrink-0 rounded-lg transition-colors', dropTarget === 'tasks' && 'bg-background-tertiary ring-1 ring-inset ring-blue-400')}><NavigationChatsSection newChat={{ label: intl.formatMessage(i18n.newTaskChat), open: () => openDraft('') }}
          menuItems={<DropdownMenuItem onSelect={() => handleNavClick('/sessions')}>
            {intl.formatMessage({ id: 'navigation.manageChats', defaultMessage: 'Manage chats' })}
          </DropdownMenuItem>}>
          {recentTaskSessions.length === 0 ? (
            <div className="px-3 py-2 text-xs text-text-secondary">
              {intl.formatMessage(i18n.noChats)}
            </div>
          ) : (
            recentTaskSessions.map((session) => renderSession(session, false))
          )}
        </NavigationChatsSection></div>

      </div>

      <div className="flex items-center gap-1 px-2 py-2">
        <NavRow item={SETTINGS_NAV_ITEM}
          active={isActive(SETTINGS_NAV_ITEM.path)}
          onClick={() => handleNavClick(SETTINGS_NAV_ITEM.path)}
        />
        <SidebarUpdateAction openUpdate={() => setUpdateOpen(true)} />
        <UpdatePanel open={updateOpen} onOpenChange={setUpdateOpen} />
      </div>
      {moveTarget && (
        <ConfirmationModal isOpen
          title={intl.formatMessage({ id: 'navigationPanel.moveToProject', defaultMessage: 'Move to project' })}
          message={moveTarget.switchFolder
            ? intl.formatMessage({ id: 'navigationPanel.moveWorkspaceSwitch', defaultMessage: 'This chat will work in the project folder. Files stay where they are.' })
            : intl.formatMessage({ id: 'navigationPanel.moveWorkspaceNote', defaultMessage: 'This chat will keep using its original folder and Git repository.' })}
          detail={<div className="grid gap-2">
            <strong className="text-text-default">{moveTarget.label}</strong>
            <div>{moveTarget.path}</div>
            {moveTarget.switchFolder && folderConfig?.folders.map(folder => (
              <div key={folder.path}>{intl.formatMessage(projectEditorMessages[folder.access])} · {folder.path}</div>
            ))}
            {moveTarget.session.workingDir && (
              <label className="flex items-center gap-2 text-text-default">
                <input type="checkbox" checked={moveTarget.switchFolder} disabled={moving}
                  onChange={event => setMoveTarget({ ...moveTarget, switchFolder: event.target.checked })} />
                {intl.formatMessage({ id: 'navigationPanel.useTargetFolder', defaultMessage: 'Use this project’s folders' })}
              </label>
            )}
          </div>}
          cancelLabel={intl.formatMessage({ id: 'common.cancel', defaultMessage: 'Cancel' })}
          confirmLabel={intl.formatMessage({ id: 'navigationPanel.confirmMove', defaultMessage: 'Move chat' })}
          isSubmitting={moving || (moveTarget.switchFolder && !folderConfig)}
          onCancel={() => { if (!moving) setMoveTarget(undefined); }}
          onConfirm={async () => {
            if (moving) return;
            setMoving(true);
            try {
              if (moveTarget.switchFolder) {
                if (!folderConfig) return;
                const { moveChatWorkspace } = await import('../../acp/moveChatWorkspace');
                await moveChatWorkspace(moveTarget.session, moveTarget.path, folderConfig.version);
              } else {
                await moveSession(moveTarget.session.id, moveTarget.path);
              }
              setMoveTarget(undefined);
            } catch (error) { toast.error(errorMessage(error)); }
            finally { setMoving(false); }
          }}
        />
      )}
    </motion.div>
  );
};
