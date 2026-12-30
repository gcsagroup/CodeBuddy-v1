import type { DroppedFile } from '../hooks/useFileDrop';

export type NewTaskDraftKey = 'code' | 'codepro' | `session:${string}` | `agent-review:${string}` | `git-commit:${string}`;
export type DraftImage = { id: string; dataUrl: string; isLoading: boolean; error?: string };
export type NewTaskDraft = {
  permissionPreset?: 'read-only' | 'workspace-write' | 'danger-full-access' | null;
  text?: string;
  inlineSkills?: import('../types/message').InlineSkill[];
  inlineFiles?: { token: string; directory: boolean }[];
  workingDir?: string;
  images?: DraftImage[];
  files?: DroppedFile[];
};
export type DraftRequest =
  | { action: 'read'; key?: NewTaskDraftKey }
  | { action: 'update'; key: NewTaskDraftKey; patch: NewTaskDraft; expectedText?: string }
  | { action: 'clear'; key: NewTaskDraftKey };
export type DraftSnapshot = Partial<Record<NewTaskDraftKey, NewTaskDraft>>;
