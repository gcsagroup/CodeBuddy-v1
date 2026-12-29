import type {
  PanelDocument,
  PanelFileInfo,
  PanelScope,
  PanelLocalSelection,
} from './workspacePanelTypes';
import type { LongTermGoal } from '../acp/goals';
import type { DocumentView } from './dshDocumentRenderer';
import type { ConversationChangeTarget } from './conversationChangePanel';
type ScrollPosition = { top: number; left: number };
// Ephemeral viewport state lives exactly as long as the open tab.
type ReadingPositions = { preview?: ScrollPosition; editor?: ScrollPosition };
export type WorkbenchTab =
  | { id: string; kind: 'local-files'; title: string; selection: PanelLocalSelection }
  | { id: string; kind: 'reference'; title: string; path: string; content: string; line?: number; reading: ReadingPositions }
  | { id: string; kind: 'goal'; title: string; goal: LongTermGoal; draft: string }
  | {
      id: string;
      kind: 'file';
      reading: ReadingPositions;
      title: string;
      document: PanelDocument;
      readError?: string;
      draft: string;
      preview: boolean;
      line?: number;
    }
  | { id: string; kind: 'file-info'; title: string; file: PanelFileInfo; view?: DocumentView }
  | { id: string; kind: 'terminal' | 'browser'; title: string }
  | {
      id: string;
      kind: 'subagent';
      title: string;
      parentSessionId: string;
      childSessionId: string;
      ancestorSessionIds?: string[];
    };
export type CommitDraft = { branch: string; head?: string; text: string };
export type ProjectDraft = { page: 'clone' | 'create' | 'link'; input: { current: string } };
export type GitDraft = { current: CommitDraft | null; project?: ProjectDraft };
export type GitPage = 'work' | 'history' | 'pr' | 'issues';
export interface WorkbenchState {
  gitOpen?: boolean;
  gitPage?: GitPage;
  gitDraft?: GitDraft;
  review?: ChangeReview;
  tabs: WorkbenchTab[];
  active: string;
  recentTabs?: string[];
  mediaHidden?: boolean;
  filesOpen?: boolean;
}
export interface ChangeReview {
  sort?: boolean;
  wrap?: boolean;
  selection?: Omit<ConversationChangeTarget, 'sessionId'>;
  expanded: Map<string, boolean>;
  horizontal?: Map<string, number>;
  top?: number;
}
const sessions = new Map<string, WorkbenchState>();
export const scopeKey = (scope: PanelScope) => JSON.stringify([scope.workspaceSessionId ?? scope.sessionId, scope.root]);
export function readWorkbench(key: string): WorkbenchState {
  const state = sessions.get(key) ?? { tabs: [], active: 'start' };
  return state.active === 'voice-call' ? { ...state, active: 'start' } : state;
}
export function saveWorkbench(key: string, state: WorkbenchState) {
  sessions.set(key, state);
}
export function hasUnsavedWorkbenchFiles() {
  return [...sessions.values()].some((s) =>
    s.tabs.some(
      (t) =>
        (t.kind === 'file' && t.draft !== t.document.content) ||
        (t.kind === 'goal' && t.draft !== t.goal.objective)
    )
  );
}
