import { beforeEach, expect, it, vi } from 'vitest';
import { readAgentModelScope, updateAgentModelDraft } from './agentModelScope';
import { getNextChatAgent, setNextChatAgent } from '../../utils/nextChatAgent';
import { applySessionThinkingDraft, readThinkingDraft, stageThinkingEffort, acpSetSessionProviderModel } from '../../acp/providers';
import { notifyAgentSelectionReceipt } from './agentSelectionReceipt';
import { acpChatSessionActions, acpChatSessionStore } from '../../acp/chatSessionStore';
import type { AgentCurrent, AgentProfile, AgentTeam } from './agentApi';
import type { Session } from '../../types/session';

const { control, setConfig, saveGlobal } = vi.hoisted(() => ({ control: vi.fn(), setConfig: vi.fn(), saveGlobal: vi.fn() }));
vi.mock('../../acp/acpConnection', () => ({
  getAcpControlClient: async () => ({ extMethod: control }),
  getAcpClient: async () => ({ setSessionConfigOption: setConfig, goose: { providersConfigSave_unstable: saveGlobal } }),
}));
const profile: AgentProfile = { id: 'source-role', revision: 1, name: '角色', avatar: 'app-logo', prompt: '做事', skills: [], tools: [], mcpServers: [],
  inference: { model: { providerId: 'b', modelId: 'b-model' }, thinkingEffort: 'high' } };
const team: AgentTeam = { id: 'a-team', revision: 1, name: '团队', avatar: 'app-logo', description: '', instructions: '', tags: [], examples: [],
  main: { id: 'main', profile, duty: '', overrides: {} }, members: [] };
const chosen = (revision = 1, sourceKey = 'team:a-team:1'): AgentCurrent => ({ pending: true, selection: {
  revision, profile, legacy: false, configuration: { key: `${sourceKey}:adopt`, sourceKey, kind: 'team', team },
} });
beforeEach(() => {
  vi.clearAllMocks(); setNextChatAgent(null);
  control.mockImplementation(async method => method.endsWith('/current') ? chosen() : { teams: [team], presets: [] });
  setConfig.mockResolvedValue({ configOptions: [{ id: 'provider', type: 'select', currentValue: 'b' }, { id: 'model', type: 'select', currentValue: 'b-model' }] });
});

it('keeps new-chat preferences in the same immutable choice and rejects a late edit after another choice', async () => {
  setNextChatAgent({ kind: 'team', id: team.id, revision: 1 });
  const scope = await readAgentModelScope(null);
  expect(scope.inference?.model?.modelId).toBe('b-model');
  updateAgentModelDraft(scope, { thinkingEffort: 'low' });
  expect(getNextChatAgent()).toEqual({ kind: 'team', id: team.id, revision: 1, mainOverride: { thinkingEffort: 'low' } });
  expect((await readAgentModelScope(null)).inference?.thinkingEffort).toBe('low');
  setNextChatAgent('another-role');
  expect(() => updateAgentModelDraft(scope, { thinkingEffort: 'high' })).toThrow('选择已改变');
  expect(saveGlobal).not.toHaveBeenCalled(); expect(setConfig).not.toHaveBeenCalled();
});

it('retains an unsent effort through same-source revisions, but never revives it after leaving or resetting', async () => {
  const id = 'draft-lifetime', scope = await readAgentModelScope(id);
  stageThinkingEffort('b', 'b-model', 'high', scope.draftKey);
  control.mockResolvedValue(chosen(2));
  const later = await readAgentModelScope(id);
  expect(later.key).not.toBe(scope.key); expect(later.draftKey).toBe(scope.draftKey);
  notifyAgentSelectionReceipt(id, chosen().selection, chosen(2).selection);
  expect(readThinkingDraft('b', 'b-model', later.draftKey)).toBe('high');
  notifyAgentSelectionReceipt(id, chosen(2).selection, chosen(3, 'team:other:1').selection);
  expect(readThinkingDraft('b', 'b-model', later.draftKey)).toBeUndefined();
  stageThinkingEffort('b', 'b-model', 'low', later.draftKey);
  notifyAgentSelectionReceipt(id, chosen(2).selection, chosen(3).selection, true);
  expect(readThinkingDraft('b', 'b-model', later.draftKey)).toBeUndefined();
});

it('applies the pending team effort to its own model, refreshes the original session view and preserves protocol distinctions', async () => {
  const id = 'scoped-effort-receipt', scope = await readAgentModelScope(id);
  acpChatSessionActions.setSessionMetadata(id, { id, provider_name: 'a', model_config: { model_name: 'a-model' } } as Session);
  stageThinkingEffort('b', 'b-model', 'low', scope.draftKey);
  await applySessionThinkingDraft(id, 'a', 'a-model');
  const sent = JSON.parse(setConfig.mock.calls[0][0].value);
  expect(sent).toEqual({ providerId: 'b', modelId: 'b-model', thinkingEffort: 'low', expectedAgentSelection: { revision: 1, sourceKey: 'team:a-team:1' } });
  expect(acpChatSessionStore.getSnapshot(id)?.session?.model_config?.model_name).toBe('b-model');
  expect(saveGlobal).not.toHaveBeenCalled();
  expect(readThinkingDraft('b', 'b-model', scope.draftKey)).toBeUndefined();
  await acpSetSessionProviderModel(id, 'b', 'b-model');
  expect(JSON.parse(setConfig.mock.calls[1][0].value)).not.toHaveProperty('thinkingEffort');
  await acpSetSessionProviderModel(id, 'b', 'b-model', null);
  expect(JSON.parse(setConfig.mock.calls[2][0].value).thinkingEffort).toBeNull();
  await acpSetSessionProviderModel(id, 'b', 'b-model', 'off');
  expect(JSON.parse(setConfig.mock.calls[3][0].value).thinkingEffort).toBe('none');
  acpChatSessionActions.deleteSnapshot(id);
});
