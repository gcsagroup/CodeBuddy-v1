import type { DraftRequest, NewTaskDraft, NewTaskDraftKey } from '../drafts/types';
export type { NewTaskDraftKey } from '../drafts/types';
const drafts = new Map<NewTaskDraftKey, NewTaskDraft>();
type SessionDraftKey = `session:${string}`;
type SessionDraftUse = { holders: number; writes: number; load?: Promise<void> };
const sessionUse = new Map<SessionDraftKey, SessionDraftUse>();
const idleDrafts = new Map<SessionDraftKey, number>();
const draftFields = ['text', 'inlineFiles', 'inlineSkills', 'workingDir', 'images', 'files', 'permissionPreset'];
const maxIdleDrafts = 8;
const maxIdleCharacters = 4 * 1024 * 1024;
let idleCharacters = 0;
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

function markDraftInUse(key: SessionDraftKey): SessionDraftUse {
  const size = idleDrafts.get(key);
  if (size !== undefined) {
    idleDrafts.delete(key);
    idleCharacters -= size;
  }
  let use = sessionUse.get(key);
  if (!use) {
    use = { holders: 0, writes: 0 };
    sessionUse.set(key, use);
  }
  return use;
}

function forgetDraft(key: SessionDraftKey) {
  drafts.delete(key);
  textWrites.delete(key);
  sessionUse.delete(key);
  draftRevisions.delete(key);
  for (const field of draftFields) versions.delete(`${key}:${field}`);
}

function parkDraft(key: SessionDraftKey, use: SessionDraftUse): void {
  if (use.holders || use.writes || use.load ||
      draftFields.some(field => failedFields.has(`${key}:${field}`))) return;
  const draft = drafts.get(key);
  if (!draft && !draftRevisions.has(key)) {
    sessionUse.delete(key);
    return;
  }
  let size = (draft?.text?.length ?? 0) + (draft?.workingDir?.length ?? 0);
  for (const skill of draft?.inlineSkills ?? []) size += skill.token.length + skill.name.length + skill.label.length;
  for (const file of draft?.inlineFiles ?? []) size += file.token.length;
  for (const image of draft?.images ?? []) size += image.dataUrl.length;
  for (const file of draft?.files ?? []) {
    size += file.path.length + (file.dataUrl?.length ?? 0);
    for (const frame of file.frameDataUrls ?? []) size += frame.length;
  }
  if (size > maxIdleCharacters) {
    forgetDraft(key);
    return;
  }
  idleDrafts.set(key, size);
  idleCharacters += size;
  // A closed composer can restore from DraftStore. Mounted composers, pending
  // submissions and unacknowledged writes keep their data and revision here.
  for (const [oldest, weight] of idleDrafts) {
    if (idleDrafts.size <= maxIdleDrafts && idleCharacters <= maxIdleCharacters) break;
    idleDrafts.delete(oldest);
    idleCharacters -= weight;
    forgetDraft(oldest);
  }
}

export function retainSessionDraft(key?: NewTaskDraftKey): () => void {
  if (!key?.startsWith('session:')) return () => {};
  const sessionKey = key as SessionDraftKey;
  const use = markDraftInUse(sessionKey);
  use.holders++;
  return () => { use.holders--; parkDraft(sessionKey, use); };
}

// Only live requests own review text. Session attachments and idle-draft
// eviction must not discard a reply that cannot be recovered from disk.
const reviewDrafts = new WeakMap<object, string>();
export const readReviewDraft = (request: object) => reviewDrafts.get(request) ?? '';
export function updateReviewDraft(request: object, text: string) {
  if (text) reviewDrafts.set(request, text);
  else reviewDrafts.delete(request);
}

export async function initializeNewTaskDrafts() {
  textWrites.clear();
  if (!window.electron?.newTaskDraft) return;
  try {
    const snapshot = await window.electron.newTaskDraft({ action: 'read' });
    for (const key of ['code', 'codepro'] as const) {
      if (snapshot[key]) drafts.set(key, snapshot[key]);
      else drafts.delete(key);
    }
    restoreFailed = false;
    for (const key of ['code', 'codepro'] as const)
      for (const field of draftFields) failedFields.delete(`${key}:${field}`);
    reportError(failedFields.size > 0);
  } catch {
    restoreFailed = true;
    reportError(true);
  }
}

function persist(request: Exclude<DraftRequest, { action: 'read' }>) {
  const sessionKey = request.key.startsWith('session:') ? request.key as SessionDraftKey : undefined;
  const storage = window.electron?.newTaskDraft;
  const writesText = request.action === 'clear' || Object.prototype.hasOwnProperty.call(request.patch, 'text');
  if (writesText) textWrites.delete(request.key);
  if (!sessionKey && (restoreFailed || !storage)) return;
  const fields =
    request.action === 'update'
      ? Object.keys(request.patch).map((field) => `${request.key}:${field}`)
      : draftFields.map((field) => `${request.key}:${field}`);
  const revisions = fields.map((field) => {
    const version = (versions.get(field) ?? 0) + 1;
    versions.set(field, version);
    return [field, version] as const;
  });
  const use = sessionKey ? markDraftInUse(sessionKey) : undefined;
  if (restoreFailed || !storage) {
    // Unsent edits still belong to this renderer after storage comes back.
    for (const field of fields) failedFields.add(field);
    reportError(true);
    return;
  }
  if (use) use.writes++;
  const settled = () => {
    if (sessionKey && use) { use.writes--; parkDraft(sessionKey, use); }
    reportError(failedFields.size > 0);
  };
  const operation = storage(request).then(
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
      settled();
      return true;
    },
    () => {
      revisions.forEach(([field, version]) => {
        if (versions.get(field) === version) failedFields.add(field);
      });
      settled();
      return false;
    }
  );
  if (writesText) textWrites.set(request.key, operation);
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
export const isSessionDraftLoaded = (key: SessionDraftKey) => drafts.has(key);
export async function loadSessionDraft(key: SessionDraftKey) {
  if (drafts.has(key)) return;
  if (!window.electron?.newTaskDraft) return;
  const use = markDraftInUse(key);
  use.load ??= window.electron.newTaskDraft({ action: 'read', key }).then(snapshot => {
    // A component cannot edit until hydration succeeds. Do not cache failures.
    drafts.set(key, snapshot[key] ?? {});
  }).finally(() => {
    use.load = undefined;
    parkDraft(key, use);
  });
  await use.load;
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
