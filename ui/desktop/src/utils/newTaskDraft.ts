import type { DraftRequest, NewTaskDraft, NewTaskDraftKey } from '../drafts/types';
export type { NewTaskDraftKey } from '../drafts/types';
const drafts = new Map<NewTaskDraftKey, NewTaskDraft>();
let storageError = false;
let restoreFailed = false;
const failedFields = new Set<string>();
const versions = new Map<string, number>();
const draftRevisions = new Map<NewTaskDraftKey, number>();
const textWrites = new Map<NewTaskDraftKey, Promise<boolean>>();
export const getDraftRevision = (key: NewTaskDraftKey) => draftRevisions.get(key) ?? 0;
const listeners = new Set<() => void>();
export const subscribeDraftStorage = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
export const hasDraftStorageError = () => storageError;
function reportError(failed: boolean) {
  storageError = failed;
  listeners.forEach((listener) => listener());
}

export async function initializeNewTaskDrafts() {
  textWrites.clear();
  if (!window.electron?.newTaskDraft) return;
  try {
    const snapshot = await window.electron.newTaskDraft({ action: 'read' });
    drafts.clear();
    for (const key of ['code', 'codepro'] as const) {
      if (snapshot[key]) drafts.set(key, snapshot[key]);
    }
    restoreFailed = false;
    failedFields.clear();
    reportError(false);
  } catch {
    restoreFailed = true;
    reportError(true);
  }
}

function persist(request: DraftRequest) {
  if (restoreFailed || !window.electron?.newTaskDraft) return;
  const fields =
    request.action === 'update'
      ? Object.keys(request.patch).map((field) => `${request.key}:${field}`)
      : request.action === 'clear'
        ? ['text', 'workingDir', 'images', 'files', 'permissionPreset'].map((field) => `${request.key}:${field}`)
        : [];
  const revisions = fields.map((field) => {
    const version = (versions.get(field) ?? 0) + 1;
    versions.set(field, version);
    return [field, version] as const;
  });
  const operation = window.electron.newTaskDraft(request).then(
    (snapshot) => {
      revisions.forEach(([field, version]) => {
        if (versions.get(field) === version) failedFields.delete(field);
      });
      if (
        request.action === 'update' &&
        snapshot[request.key]?.files &&
        revisions.some(
          ([field, version]) => field === `${request.key}:files` && versions.get(field) === version
        )
      ) {
        drafts.set(request.key, {
          ...readNewTaskDraft(request.key),
          files: snapshot[request.key]!.files,
        });
      }
      reportError(failedFields.size > 0);
      return true;
    },
    () => {
      revisions.forEach(([field, version]) => {
        if (versions.get(field) === version) failedFields.add(field);
      });
      reportError(failedFields.size > 0);
      return false;
    }
  );
  if (request.action === 'clear' || request.action === 'update' && Object.prototype.hasOwnProperty.call(request.patch, 'text'))
    textWrites.set(request.key, operation);
}

// A route can discard its source text only after this writer's IPC receipt.
// Typing remains asynchronous; this is not a second durable delivery ledger.
export async function waitForDraftTextPersistence(key: NewTaskDraftKey): Promise<boolean> {
  if (restoreFailed || !window.electron?.newTaskDraft) return false;
  const operation = textWrites.get(key);
  return Boolean(operation && await operation) && textWrites.get(key) === operation &&
    Boolean(window.electron?.newTaskDraft) && !restoreFailed && !failedFields.has(`${key}:text`);
}

export const readNewTaskDraft = (key: NewTaskDraftKey): NewTaskDraft => drafts.get(key) ?? {};
export async function loadSessionDraft(key: `session:${string}`) {
  if (drafts.has(key)) return;
  if (!window.electron?.newTaskDraft) return;
  const snapshot = await window.electron.newTaskDraft({ action: 'read', key });
  // A component cannot edit until hydration succeeds. Do not cache failures.
  drafts.set(key, snapshot[key] ?? {});
}
export function updateNewTaskDraft(key: NewTaskDraftKey, update: NewTaskDraft) {
  const previous = readNewTaskDraft(key);
  if (
    Object.entries(update).every(
      ([field, value]) => {
        const before = previous[field as keyof NewTaskDraft];
        return !failedFields.has(`${key}:${field}`) && (before === value ||
          (Array.isArray(before) && Array.isArray(value) && before.length === value.length &&
            before.every((entry, index) => entry === value[index])));
      }
    )
  )
    return;
  drafts.set(key, { ...readNewTaskDraft(key), ...update });
  draftRevisions.set(key, getDraftRevision(key) + 1);
  persist({ action: 'update', key, patch: update });
}
export function clearNewTaskDraft(key: NewTaskDraftKey) {
  drafts.delete(key);
  draftRevisions.set(key, getDraftRevision(key) + 1);
  persist({ action: 'clear', key });
}
