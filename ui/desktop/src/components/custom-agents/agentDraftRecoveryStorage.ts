import { z } from 'zod';
import type { AgentConfigurationDraft, AgentDraftReference, AgentProfile } from './agentApi';
import type { DraftOperation } from './agentDraftReview';

export interface AgentDraftRecovery {
  version: 1;
  reference: AgentDraftReference;
  draft: AgentConfigurationDraft;
  profile: AgentProfile;
  operation?: DraftOperation;
}
const source = z.object({ sessionId: z.string().min(1), callId: z.string().min(1) });
const strings = z.array(z.string());
const mode = z.enum(['inherit', 'selected']);
const profile = z
  .object({
    id: z.string().optional(),
    revision: z.number().int().nonnegative().optional(),
    name: z.string(),
    avatar: z.string(),
    description: z.string().max(180).optional(),
    prompt: z.string(),
    skills: strings,
    disabledSkills: strings.optional(),
    tools: strings,
    mcpServers: strings,
    mcpTools: strings.optional(),
    tags: strings.optional(),
    capabilities: mode.optional(),
    delegation: z.boolean().optional(),
    capabilityModes: z
      .object({ skills: mode.optional(), tools: mode.optional(), mcpServers: mode.optional() })
      .optional(),
    inference: z
      .object({
        model: z.object({ providerId: z.string(), modelId: z.string() }).nullable().optional(),
        thinkingEffort: z
          .enum(['default', 'none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'])
          .nullable()
          .optional(),
      })
      .optional(),
  })
  .passthrough();
const draft = z
  .object({
    id: z.string().min(1),
    revision: z.number().int().positive(),
    status: z.enum(['pending', 'applied', 'discarded']),
    createdAt: z.string().optional(),
    sessionId: z.string(),
    origin: z.object({ callId: z.string() }).passthrough(),
    profiles: z.array(profile).length(1),
    teams: z.array(z.unknown()).length(0),
  })
  .passthrough();
const command = z
  .object({
    id: z.string().min(1),
    source,
    expectedRevision: z.number().int().positive(),
    operationId: z.string().min(1),
  })
  .passthrough();
const recovery = z.object({
  version: z.literal(1),
  reference: z.object({ id: z.string().min(1), source }),
  draft,
  profile,
  operation: z
    .object({ action: z.enum(['apply-draft', 'update-draft']), body: command, profile })
    .optional(),
});
export class AgentDraftRecoveryError extends Error {
  readonly cause: unknown;
  constructor(message: string, options?: { cause: unknown }) {
    super(message);
    this.cause = options?.cause;
  }
}
const keyFor = (ref: AgentDraftReference) => `agent-review:${ref.id}` as const;
const sameSource = (a: AgentDraftReference['source'], b: AgentDraftReference['source']) =>
  a.sessionId === b.sessionId && a.callId === b.callId;

export async function readAgentDraftRecovery(
  ref: AgentDraftReference
): Promise<AgentDraftRecovery | undefined> {
  try {
    if (!window.electron?.newTaskDraft) throw Error('Recovery writer unavailable');
    const key = keyFor(ref),
      snapshot = await window.electron.newTaskDraft({ action: 'read', key });
    const text = snapshot[key]?.text;
    if (!text) return;
    if (text.length > 4 * 1024 * 1024) throw Error('Recovery record exceeds limit');
    const value = recovery.parse(JSON.parse(text));
    if (
      value.reference.id !== ref.id ||
      !sameSource(value.reference.source, ref.source) ||
      value.draft.id !== ref.id ||
      value.draft.sessionId !== ref.source.sessionId ||
      value.draft.origin.callId !== ref.source.callId ||
      value.profile.id !== value.draft.profiles[0].id
    )
      throw Error('Recovery source mismatch');
    if (value.operation) {
      const { body, profile: frozen } = value.operation;
      if (
        body.id !== ref.id ||
        !sameSource(body.source, ref.source) ||
        body.expectedRevision !== value.draft.revision ||
        frozen.id !== value.profile.id
      )
        throw Error('Recovery operation mismatch');
      if (value.operation.action === 'apply-draft') {
        if (
          JSON.stringify(body.profiles) !== JSON.stringify([frozen]) ||
          JSON.stringify(body.teams) !== '[]'
        )
          throw Error('Recovery save content mismatch');
      } else if (!body.changes || typeof body.changes !== 'object' || Array.isArray(body.changes)) {
        throw Error('Recovery update content missing');
      }
    }
    return value as AgentDraftRecovery;
  } catch (cause) {
    throw new AgentDraftRecoveryError('Could not restore local agent changes', { cause });
  }
}

export async function writeAgentDraftRecovery(value: AgentDraftRecovery): Promise<void> {
  try {
    if (!window.electron?.newTaskDraft) throw Error('Recovery writer unavailable');
    const text = JSON.stringify({
      ...value,
      operation: value.operation && {
        action: value.operation.action,
        body: value.operation.body,
        profile: value.operation.profile,
      },
    });
    if (text.length > 4 * 1024 * 1024) throw Error('Recovery record exceeds limit');
    await window.electron.newTaskDraft({
      action: 'update',
      key: keyFor(value.reference),
      patch: { text },
    });
  } catch (cause) {
    throw new AgentDraftRecoveryError('Could not preserve local agent changes', { cause });
  }
}
export async function clearAgentDraftRecovery(ref: AgentDraftReference): Promise<void> {
  try {
    if (!window.electron?.newTaskDraft) throw Error('Recovery writer unavailable');
    await window.electron.newTaskDraft({ action: 'clear', key: keyFor(ref) });
  } catch (cause) {
    throw new AgentDraftRecoveryError('Could not clear local agent changes', { cause });
  }
}
