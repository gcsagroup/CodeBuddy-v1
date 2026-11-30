import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AgentTeams } from './AgentTeams';
import { getNextChatAgent, setNextChatAgent } from '../../utils/nextChatAgent';
import type { AgentProfile, AgentTeam } from './agentApi';

const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('../../acp/acpConnection', () => ({ getAcpControlClient: async () => ({ extMethod: request }) }));
vi.mock('../../acp/providers', () => ({
  acpReadModelThinkingSettings: async () => ({ options: ['low', 'high'], value: 'low', toggle: false }),
  discardScopedThinkingDrafts: vi.fn(),
}));
vi.mock('../recipes/shared/RecipeModelSelector', () => ({ RecipeModelSelector: () => <span>模型目录</span> }));

const role: AgentProfile = { id: 'role-one', revision: 1, name: '开发角色', avatar: 'app-logo', prompt: '依据项目证据工作。', skills: [], tools: ['read'], mcpServers: [], capabilities: 'inherit' };
const team: AgentTeam = { id: 'team-one', revision: 1, name: '测试团队', avatar: 'app-logo', description: '配合完成任务', instructions: '各自报告证据。', tags: [], examples: [],
  main: { id: 'main', profile: role, duty: '协调', overrides: {} }, members: [{ id: 'review', profile: role, duty: '审查', overrides: {} }] };
const catalog = { skills: [], tools: [{ name: 'read' }, { name: 'write' }], mcpServers: [] };
let sequence = 0;
function mount(value = team, sessionId = `team-editor-${++sequence}`) {
  const props = { active: true, profiles: [value.main.profile], avatars: ['app-logo'], catalog, sessionId,
    target: { revision: 0, profile: null, legacy: false }, onReturn: vi.fn(), onSingleUse: vi.fn(), onCopyRole: vi.fn() };
  return { ...render(<AgentTeams {...props} />), props, remount: () => render(<AgentTeams {...props} />) };
}
beforeEach(() => {
  request.mockReset(); setNextChatAgent(null);
  request.mockImplementation(async method => method.endsWith('/list') ? { teams: [team], presets: [] } : {});
});
afterEach(() => setNextChatAgent(null));

it('opens a team member in a new chat without changing the source conversation', async () => {
  const view = mount();
  fireEvent.click(await screen.findByText('查看成员与分工'));
  fireEvent.click(screen.getAllByRole('button', { name: '单独使用' })[1]);
  await waitFor(() => expect(view.props.onSingleUse).toHaveBeenCalledOnce());
  expect(getNextChatAgent()).toEqual({ kind: 'team', id: team.id, revision: 1, slotId: 'review' });
  expect(request.mock.calls.some(([method]) => method.endsWith('/select') || method === 'session/new')).toBe(false);
  expect(view.props.onReturn).not.toHaveBeenCalled();
});

it('changes only the edited inference field and restores a capability category with its mode', async () => {
  const value: AgentTeam = { ...team, main: { ...team.main,
    profile: { ...role, inference: { model: { providerId: 'provider-a', modelId: 'model-a' }, thinkingEffort: 'high' } } } };
  request.mockImplementation(async method => method.endsWith('/list') ? { teams: [value], presets: [] } : { teams: [{ ...value, revision: 2 }] });
  mount(value);
  fireEvent.click(await screen.findByRole('button', { name: '编辑团队' }));
  fireEvent.click(screen.getAllByText(/本队设置/)[0]);
  fireEvent.click(screen.getAllByText(/模型与思考 ·/)[0]);
  await waitFor(() => expect(screen.getAllByRole('combobox', { name: '思考强度' })[0]).toHaveValue('high'));
  fireEvent.change(screen.getAllByRole('combobox', { name: '思考强度' })[0], { target: { value: 'low' } });
  fireEvent.click(screen.getAllByText('技能与工具范围')[0]);
  fireEvent.change(screen.getAllByRole('combobox', { name: '技能范围' })[0], { target: { value: 'selected' } });
  fireEvent.click(screen.getByRole('button', { name: '恢复技能' }));
  fireEvent.click(screen.getByRole('button', { name: '仅保存' }));
  await waitFor(() => expect(request.mock.calls.some(([method]) => method.endsWith('/save-batch'))).toBe(true));
  const payload = request.mock.calls.find(([method]) => method.endsWith('/save-batch'))![1];
  expect(payload.teams[0].main.overrides).toEqual({ inference: { thinkingEffort: 'low' } });
  expect(payload.teams[0].main.role).toEqual({ id: role.id, revision: 1 });
});

it('retries an unknown save acknowledgement with the original payload even after the editor remounts', async () => {
  let first: unknown;
  request.mockImplementation(async (method, payload) => {
    if (method.endsWith('/list')) return { teams: [team], presets: [] };
    if (method.endsWith('/save-batch')) {
      if (!first) { first = structuredClone(payload); throw Error('Connection closed before acknowledgement'); }
      expect(payload).toEqual(first);
      return { teams: [{ ...team, name: '已修改', revision: 2 }] };
    }
    return {};
  });
  const view = mount();
  fireEvent.click(await screen.findByRole('button', { name: '编辑团队' }));
  fireEvent.change(screen.getByRole('textbox', { name: '团队名称' }), { target: { value: '已修改' } });
  fireEvent.click(screen.getByRole('button', { name: '仅保存' }));
  expect(await screen.findByRole('button', { name: '重试同一保存' })).toBeEnabled();
  expect(screen.getByRole('textbox', { name: '团队名称' })).toBeDisabled();
  view.unmount(); view.remount();
  fireEvent.click(await screen.findByRole('button', { name: '重试同一保存' }));
  await screen.findByText('团队已保存，可在聊天中选用。');
  expect(request.mock.calls.filter(([method]) => method.endsWith('/save-batch'))).toHaveLength(2);
});

it('retries applying a confirmed save without creating a second team revision', async () => {
  let selections = 0;
  request.mockImplementation(async method => {
    if (method.endsWith('/list')) return { teams: [team], presets: [] };
    if (method.endsWith('/save-batch')) return { teams: [{ ...team, revision: 2 }] };
    if (method.endsWith('/select')) { if (++selections === 1) throw Error('Selection unavailable'); return { selection: { revision: 1, profile: role, legacy: false } }; }
    return {};
  });
  const view = mount();
  fireEvent.click(await screen.findByRole('button', { name: '编辑团队' }));
  fireEvent.click(screen.getByRole('button', { name: '保存并应用' }));
  await screen.findByText('团队已保存，尚未应用。');
  fireEvent.click(screen.getByRole('button', { name: '保存并应用' }));
  await waitFor(() => expect(view.props.onReturn).toHaveBeenCalledOnce());
  expect(request.mock.calls.filter(([method]) => method.endsWith('/save-batch'))).toHaveLength(1);
  expect(selections).toBe(2);
});

it('settles a successful save that arrives after navigation without resubmitting its stale revision', async () => {
  let finish!: (value: { teams: AgentTeam[] }) => void;
  request.mockImplementation(async method => method.endsWith('/list') ? { teams: [team], presets: [] }
    : new Promise(resolve => { finish = resolve; }));
  const view = mount();
  fireEvent.click(await screen.findByRole('button', { name: '编辑团队' }));
  fireEvent.change(screen.getByRole('textbox', { name: '团队名称' }), { target: { value: '已确认的团队' } });
  fireEvent.click(screen.getByRole('button', { name: '仅保存' }));
  await waitFor(() => expect(finish).toBeTypeOf('function'));
  view.unmount();
  finish({ teams: [{ ...team, revision: 2, name: '已确认的团队' }] });
  await Promise.resolve(); await Promise.resolve();
  view.remount();
  await waitFor(() => expect(screen.getByRole('button', { name: '仅保存' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: '仅保存' }));
  await screen.findByText('团队已保存，可在聊天中选用。');
  expect(request.mock.calls.filter(([method]) => method.endsWith('/save-batch'))).toHaveLength(1);
});

it('restores only one capability category when different mode-only overrides coexist', async () => {
  const value = { ...team, main: { ...team.main, overrides: { capabilityModes: { skills: 'selected' as const, tools: 'selected' as const } } } };
  request.mockImplementation(async method => method.endsWith('/list') ? { teams: [value], presets: [] } : { teams: [{ ...value, revision: 2 }] });
  mount(value);
  fireEvent.click(await screen.findByRole('button', { name: '编辑团队' }));
  fireEvent.click(screen.getAllByText(/本队设置/)[0]);
  fireEvent.click(screen.getByRole('button', { name: '恢复技能' }));
  fireEvent.click(screen.getByRole('button', { name: '仅保存' }));
  await waitFor(() => expect(request.mock.calls.some(([method]) => method.endsWith('/save-batch'))).toBe(true));
  const payload = request.mock.calls.find(([method]) => method.endsWith('/save-batch'))![1];
  expect(payload.teams[0].main.overrides).toEqual({ capabilityModes: { tools: 'selected' } });
});
