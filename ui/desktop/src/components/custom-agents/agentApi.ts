import { getAcpControlClient } from '../../acp/acpConnection';

export interface AgentProfile {
  id?: string; revision?: number; name: string; avatar: string;
  prompt: string; skills: string[]; tools: string[]; mcpServers: string[]; capabilities?: 'inherit' | 'selected';
  inference?: AgentInference;
  capabilityModes?: Partial<Record<'skills' | 'tools' | 'mcpServers', 'inherit' | 'selected'>>;
  disabledSkills?: string[];
  mcpTools?: string[];
  delegation?: boolean;
  description?: string;
  tags?: string[];
}
export type AgentEffort = 'default' | 'none' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max';
export interface AgentInference { model?: { providerId: string; modelId: string } | null; thinkingEffort?: AgentEffort | null }
export type AgentOverrides = Partial<Omit<AgentProfile, 'id' | 'revision'>>;
export interface TeamSlot { id: string; profile: AgentProfile; duty: string; overrides: AgentOverrides }
export interface AgentTeam {
  id: string; revision: number; name: string; avatar: string; description: string; instructions: string;
  tags: string[]; examples: string[]; main: TeamSlot; members: TeamSlot[];
}
export interface TeamSlotDraft {
  id: string; role: { id: string; revision: number }; duty: string; overrides: AgentOverrides;
  copyFrom?: { teamId: string; revision: number; slotId: string };
}
export interface AgentTeamDraft extends Omit<AgentTeam, 'main' | 'members'> { main: TeamSlotDraft; members: TeamSlotDraft[] }
export interface AgentConfigurationDraft {
  id: string; revision: number; status: 'pending' | 'applied' | 'discarded'; createdAt: string;
  profiles: AgentProfile[]; teams: AgentTeamDraft[];
  sessionId?: string;
  origin?: { callId: string };
  operationId?: string;
}
export interface AgentDraftSource {
  sessionId: string;
  callId: string;
}
export interface AgentDraftReference {
  id: string;
  source: AgentDraftSource;
}
export interface AgentDraftUpdateReceipt {
  candidateId: string;
  revision: number;
  status: 'pending';
  source: AgentDraftSource;
  name?: string;
  changedFields: string[];
}
export interface AgentDraftSaveResult {
  profiles: AgentProfile[];
  teams: Array<Pick<AgentTeam, 'id' | 'revision' | 'name'> & Partial<Pick<AgentTeam, 'avatar' | 'main' | 'members'>>>;
}
export type AgentConfiguration = {
  key: string; sourceKey: string; mainOverride?: AgentInference; mainRequest?: AgentInference;
} & ({ kind: 'agent'; profile: AgentProfile | null } | { kind: 'team'; team: AgentTeam; collaboration?: 'workgroup' } | {
  kind: 'team-member'; team: Pick<AgentTeam, 'id' | 'revision' | 'name' | 'avatar'>; slot: TeamSlot;
});
export interface AgentSelection { revision: number; profile: AgentProfile | null; legacy: boolean; configuration?: AgentConfiguration }
export interface AgentCurrent { thinkingEffort?: AgentEffort; selection: AgentSelection; effective?: AgentProfile | null; effectiveConfiguration?: AgentConfiguration; pending: boolean; unavailable?: string[] }
export interface AgentPreset { key: string; description: string; tags: string[]; profile: AgentProfile }
export interface AgentChoice {
  name: string; description?: string; title?: string; roleOnly?: boolean;
  source?: 'toolbox' | 'builtin' | 'bundled-role';
  availability?: 'enabled' | 'disabled' | 'configured' | 'bundled';
  disabled?: boolean;
}
export interface AgentCatalog { skills: AgentChoice[]; tools: AgentChoice[]; mcpServers: AgentChoice[]; presets?: AgentPreset[] }

export function teamTaskBoundary(error: unknown): { canStartNewTask: boolean } | undefined {
  if (!error || typeof error !== 'object') return;
  const candidate = 'error' in error && error.error && typeof error.error === 'object' ? error.error : error;
  if (!('data' in candidate)) return;
  const data = candidate.data;
  if (data && typeof data === 'object' && 'reason' in data && data.reason === 'team_task_boundary' &&
      'canStartNewTask' in data && typeof data.canStartNewTask === 'boolean')
    return { canStartNewTask: data.canStartNewTask };
  return undefined;
}

export async function agentRequest<T>(action: string, data: Record<string, unknown> = {}): Promise<T> {
  const client = await getAcpControlClient();
  return await client.extMethod(`_codebuddy/agents/${action}`, data) as unknown as T;
}
export async function teamRequest<T>(action: string, data: Record<string, unknown> = {}): Promise<T> {
  const client = await getAcpControlClient();
  return await client.extMethod(`_codebuddy/teams/${action}`, data) as unknown as T;
}
