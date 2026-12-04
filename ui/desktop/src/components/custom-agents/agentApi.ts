import { getAcpControlClient } from '../../acp/acpConnection';

export interface AgentProfile {
  id?: string; revision?: number; name: string; avatar: string;
  prompt: string; skills: string[]; tools: string[]; mcpServers: string[]; capabilities?: 'inherit' | 'selected';
  inference?: AgentInference;
  capabilityModes?: Partial<Record<'skills' | 'tools' | 'mcpServers', 'inherit' | 'selected'>>;
  mcpTools?: string[];
  delegation?: boolean;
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
}
export type AgentConfiguration = {
  key: string; sourceKey: string; mainOverride?: AgentInference; mainRequest?: AgentInference;
} & ({ kind: 'agent'; profile: AgentProfile | null } | { kind: 'team'; team: AgentTeam } | {
  kind: 'team-member'; team: Pick<AgentTeam, 'id' | 'revision' | 'name' | 'avatar'>; slot: TeamSlot;
});
export interface AgentSelection { revision: number; profile: AgentProfile | null; legacy: boolean; configuration?: AgentConfiguration }
export interface AgentCurrent { selection: AgentSelection; effective?: AgentProfile | null; effectiveConfiguration?: AgentConfiguration; pending: boolean; unavailable?: string[] }
export interface AgentPreset { key: string; description: string; tags: string[]; profile: AgentProfile }
export interface AgentChoice { name: string; description?: string; title?: string; roleOnly?: boolean }
export interface AgentCatalog { skills: AgentChoice[]; tools: AgentChoice[]; mcpServers: AgentChoice[]; presets?: AgentPreset[] }

export async function agentRequest<T>(action: string, data: Record<string, unknown> = {}): Promise<T> {
  const client = await getAcpControlClient();
  return await client.extMethod(`_codebuddy/agents/${action}`, data) as unknown as T;
}
export async function teamRequest<T>(action: string, data: Record<string, unknown> = {}): Promise<T> {
  const client = await getAcpControlClient();
  return await client.extMethod(`_codebuddy/teams/${action}`, data) as unknown as T;
}
