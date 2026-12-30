import type { SessionInfo } from '@agentclientprotocol/sdk';
import { inspectLaunchWorkspace } from '../codepro/inspectLaunchWorkspace';
import { resumeCodeProSession } from '../codepro/resumeCodeProSession';
import { projectPathIdentity } from '../utils/projectSessions';
import { AppEvents } from '../constants/events';
import { getAcpClient } from './acpConnection';
import { acpChatSessionActions, acpChatSessionStore } from './chatSessionStore';
import { sessionInfoToSession, type SessionListItem } from './sessions';
import { acquireWorkspaceLease, releaseWorkspaceLease } from './workspaceLease';

export async function moveChatWorkspace(source: SessionListItem, path: string, folderVersion: string) {
  const candidates = await inspectLaunchWorkspace(path);
  const candidate = candidates.find(item => item.source === 'selected') ?? candidates[0];
  if (projectPathIdentity(candidate.normalizedPath) !== projectPathIdentity(path))
    throw new Error('The selected project folder changed');
  await resumeCodeProSession({ sessionId: source.id, candidate }, {
    acquireWorkspaceLease,
    releaseWorkspaceLease,
    confirmWorkspace: input => window.electron.confirmCodeProWorkspace(input),
    loadSession: async (sessionId, { cwd, workspaceLeaseId }) => {
      const client = await getAcpClient();
      const result = await client.extMethod('_goose/unstable/session/navigation/move', {
        sessionId, destination: 'project', workingDir: cwd, workspaceLeaseId, folderVersion,
        previousCwd: source.workingDir, previousWorkspaceSessionId: source.workspaceSessionId,
      }) as { session?: SessionInfo };
      if (!result.session) throw new Error('Workspace switch was not confirmed');
      const saved = sessionInfoToSession(result.session);
      const current = acpChatSessionStore.getSnapshot(sessionId)?.session;
      if (current) {
        acpChatSessionActions.setSessionMetadata(sessionId, {
          ...current, working_dir: saved.working_dir, project_id: saved.project_id,
          extension_data: { ...current.extension_data, sidebarProjectDir: undefined, ...saved.extension_data },
        });
      }
      // Refresh cwd and placement together. Publishing placement alone would
      // persist the old task directory as a new empty project.
      window.dispatchEvent(new CustomEvent(AppEvents.SESSION_CONVERSATION_CHANGED, { detail: { sessionId } }));
    },
  });
}
