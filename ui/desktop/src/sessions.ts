import { isDefaultChatTitle } from './i18n/chatTitle';
import type { Session } from './types/session';
import type { ExtensionConfig } from './types/extensions';
import { DEFAULT_CHAT_TITLE } from './contexts/ChatContext';
import type { setViewType } from './hooks/useNavigation';
import type { FixedExtensionEntry } from './components/ConfigContext';
import { AppEvents } from './constants/events';
import { acpChatSessionController } from './acp/chatSessionController';
import { getConfiguredGooseExtensions, gooseExtensionName } from './acp/extensions';
import { runWithOrdinaryWorkingDir } from './utils/workingDir';

export function getSessionDisplayName(session: Session): string {
  if (session.user_set_name) {
    return session.name;
  }
  if (session.recipe?.title) {
    return session.recipe.title;
  }
  if (shouldShowNewChatTitle(session)) {
    return DEFAULT_CHAT_TITLE;
  }
  return session.name;
}

export function shouldShowNewChatTitle(session: Session): boolean {
  // A running first turn can have a title before its messages are committed.
  return !session.user_set_name && session.message_count === 0 && !session.recipe?.title &&
    isDefaultChatTitle(session.name);
}

export function resumeSession(session: Session, setView: setViewType) {
  const eventDetail = {
    sessionId: session.id,
    initialMessage: undefined,
  };

  window.dispatchEvent(
    new CustomEvent(AppEvents.ADD_ACTIVE_SESSION, {
      detail: eventDetail,
    })
  );

  setView('pair', {
    disableAnimation: true,
    resumeSessionId: session.id,
  });
}

interface CreateSessionOptions {
  skipNextChatAgent?: boolean;
  nextChatAgent?: import('./utils/nextChatAgent').NextChatAgent | null;
  workspaceOrigin?: 'default' | 'selected';
  initialPermissionPreset?: Session['goose_mode'];
  recipeDeeplink?: string;
  recipeId?: string;
  extensionConfigs?: ExtensionConfig[];
  allExtensions?: FixedExtensionEntry[];
  workspaceMode?: 'code' | 'codepro';
  projectId?: string;
  workspaceLeaseId?: string;
  workspaceBinding?: 'unbound' | 'root_container' | 'writable_project';
  rootContainerPath?: string;
}

function selectedExtensionConfigs(options?: CreateSessionOptions): ExtensionConfig[] {
  if (options?.extensionConfigs && options.extensionConfigs.length > 0) {
    return options.extensionConfigs;
  }
  return [];
}

async function createAcpSession(
  workingDir: string,
  options?: CreateSessionOptions
): Promise<Session> {
  const selectedNames = new Set(selectedExtensionConfigs(options).map((config) => config.name));
  const gooseExtensions =
    selectedNames.size > 0
      ? (await getConfiguredGooseExtensions())
          .filter((entry) => selectedNames.has(gooseExtensionName(entry.extension)))
          .map((entry) => entry.extension)
      : [];
  const recipeOptions = {
    ...(options?.skipNextChatAgent ? { skipNextChatAgent: true } : {}),
    nextChatAgent: options?.nextChatAgent,
    ...(options?.extensionConfigs !== undefined ? { extensionSelection: 'custom' as const } : {}),
    ...(options?.workspaceOrigin ? { workspaceOrigin: options.workspaceOrigin } : {}),
    recipeId: options?.recipeId,
    recipeDeeplink: options?.recipeDeeplink,
    workspaceMode: options?.workspaceMode,
    projectId: options?.projectId,
    workspaceBinding: options?.workspaceBinding,
    rootContainerPath: options?.rootContainerPath,
    ...(options?.initialPermissionPreset
      ? { initialPermissionPreset: options.initialPermissionPreset }
      : {}),
    ...(options?.workspaceLeaseId ? { workspaceLeaseId: options.workspaceLeaseId } : {}),
  };
  return acpChatSessionController.createSession(workingDir, gooseExtensions, recipeOptions);
}

export async function createSession(
  workingDir: string,
  options?: CreateSessionOptions
): Promise<Session> {
  return createAcpSession(workingDir, options);
}

export async function startNewSession(
  initialText: string | undefined,
  setView: setViewType,
  workingDir: string,
  options?: {
    recipeDeeplink?: string;
    recipeId?: string;
    allExtensions?: FixedExtensionEntry[];
  }
): Promise<Session | null> {
  const launch = await runWithOrdinaryWorkingDir(workingDir, (selectedWorkingDir) =>
    createSession(selectedWorkingDir, options)
  );
  if (!launch) return null;
  const session = launch.value;
  window.dispatchEvent(new CustomEvent(AppEvents.SESSION_CREATED, { detail: { session } }));

  const initialMessage = initialText ? { msg: initialText, images: [] } : undefined;

  const eventDetail = {
    sessionId: session.id,
    initialMessage,
  };

  window.dispatchEvent(
    new CustomEvent(AppEvents.ADD_ACTIVE_SESSION, {
      detail: eventDetail,
    })
  );

  setView('pair', {
    disableAnimation: true,
    initialMessage,
    resumeSessionId: session.id,
  });
  return session;
}
