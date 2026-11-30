import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AgentTeams } from './AgentTeams';
import { AgentRoleRevisionReview } from './AgentRoleRevisionReview';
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
function mount(value = team, sessionId: string | null = `team-editor-${++sequence}`, profiles = [value.main.profile]) {
  const props = { active: true, profiles, avatars: ['app-logo'], catalog, sessionId,
    target: { revision: 0, profile: null, legacy: false }, onReturn: vi.fn(), onSingleUse: vi.fn(), onCopyRole: vi.fn() };
  return { ...render(<AgentTeams {...props} />), props, remount: () => render(<AgentTeams {...props} />) };
}
beforeEach(() => {
  request.mockReset(); setNextChatAgent(null);
  request.mockImplementation(async method => method.endsWith('/list') ? { teams: [team], presets: [] } : {});
});
afterEach(() => setNextChatAgent(null));

async function openEditor() {
  fireEvent.click(await screen.findByRole('button', { name: /^查看团队 / }));
  fireEvent.click(screen.getByRole('button', { name: '编辑团队' }));
}

it('shows a scope widening and explicit inference opt-in even when all role lists are unchanged', () => {
  const old = { ...role, capabilities: undefined };
  render(<AgentRoleRevisionReview adopted={old} latest={{ ...old, revision: 2, capabilities: 'inherit', inference: {} }} busy={false} onAdopt={vi.fn()} />);
  fireEvent.click(screen.getByText('查看版本 1 → 2 的变更'));
  const comparison = screen.getByRole('region', { name: '角色版本差异 开发角色' });
  expect(comparison).toHaveTextContent('仅所选范围');
  expect(comparison).toHaveTextContent('沿用调用方');
  expect(comparison).toHaveTextContent('未启用独立设置');
  expect(comparison).toHaveTextContent('已启用独立设置');
  expect(comparison).not.toHaveTextContent('可见配置没有变化');
});

it('reviews a role revision before adopting it and preserves this position’s overrides until the team is saved', async () => {
  const latest = { ...role, revision: 2, prompt: '新版公共指令', skills: ['new-skill'], inference: { model: { providerId: 'provider', modelId: 'new-model' } } };
  const value = { ...team, main: { ...team.main, overrides: { prompt: '本队固定指令', inference: { thinkingEffort: 'low' as const } } } };
  request.mockImplementation(async method => method.endsWith('/list') ? { teams: [value], presets: [] } : { teams: [{ ...value, revision: 2 }] });
  mount(value, undefined, [latest]);
  await openEditor();
  const main = screen.getByRole('group', { name: '主智能体位置' });
  expect(within(main).getByRole('button', { name: '采用版本 2' }).closest('details')).not.toHaveAttribute('open');
  fireEvent.click(within(main).getByText('查看版本 1 → 2 的变更'));
  const comparison = within(main).getByRole('region', { name: '角色版本差异 开发角色' });
  expect(comparison).toHaveTextContent(role.prompt);
  expect(comparison).toHaveTextContent(latest.prompt);
  expect(comparison).toHaveTextContent('provider / new-model');
  expect(comparison).toHaveTextContent('new-skill');
  expect(comparison).toHaveTextContent('本队设置会保留');
  expect(request.mock.calls.some(([method]) => method.endsWith('/save-batch'))).toBe(false);
  fireEvent.click(within(comparison).getByRole('button', { name: '采用版本 2' }));
  expect(within(main).getByText('已采用角色版本 2')).toBeVisible();
  expect(request.mock.calls.some(([method]) => method.endsWith('/save-batch'))).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: '仅保存' }));
  await waitFor(() => expect(request.mock.calls.some(([method]) => method.endsWith('/save-batch'))).toBe(true));
  const saved = request.mock.calls.find(([method]) => method.endsWith('/save-batch'))![1].teams[0];
  expect(saved.main.role).toEqual({ id: role.id, revision: 2 });
  expect(saved.main.overrides).toEqual(value.main.overrides);
  expect(saved.members[0].role).toEqual({ id: role.id, revision: 1 });
});

it('keeps browsing read-only and restores focus to the same filtered team after editing', async () => {
  mount();
  const viewButton = await screen.findByRole('button', { name: /^查看团队 / });
  fireEvent.change(screen.getByRole('searchbox', { name: '搜索团队' }), { target: { value: '测试' } });
  fireEvent.click(viewButton);
  expect(screen.getByRole('heading', { name: '测试团队' })).toHaveFocus();
  fireEvent.click(screen.getByRole('button', { name: '编辑团队' }));
  expect(screen.getByRole('heading', { name: '编辑团队' })).toHaveFocus();
  fireEvent.click(screen.getByRole('button', { name: '取消编辑' }));
  await waitFor(() => expect(screen.getByRole('button', { name: /^查看团队 / })).toHaveFocus());
  expect(screen.getByRole('searchbox', { name: '搜索团队' })).toHaveValue('测试');
  expect(request.mock.calls.some(([method]) => /save-batch|\/select|\/position/.test(method))).toBe(false);
});

it('opens a team member in a new chat without changing the source conversation', async () => {
  const view = mount();
  fireEvent.click(await screen.findByRole('button', { name: /^查看团队 / }));
  fireEvent.click(screen.getAllByRole('button', { name: '单独使用' })[1]);
  await waitFor(() => expect(view.props.onSingleUse).toHaveBeenCalledOnce());
  expect(getNextChatAgent()).toEqual({ kind: 'team', id: team.id, revision: 1, slotId: 'review' });
  expect(request.mock.calls.some(([method]) => method.endsWith('/select') || method === 'session/new')).toBe(false);
  expect(view.props.onReturn).not.toHaveBeenCalled();
});

it('shows the confirmed saved copy instead of returning to its source preset', async () => {
  request.mockImplementation(async (method, payload) => method.endsWith('/list') ? { teams: [], presets: [team] }
    : { teams: [{ ...team, id: payload.teams[0].id, name: payload.teams[0].name }] });
  const view = mount();
  fireEvent.click(await screen.findByRole('button', { name: /^查看团队 / }));
  fireEvent.click(screen.getByRole('button', { name: '复制并自定义' }));
  fireEvent.change(screen.getByRole('textbox', { name: '团队名称' }), { target: { value: '已保存的副本' } });
  fireEvent.click(screen.getByRole('button', { name: '仅保存' }));
  expect(await screen.findByRole('region', { name: '团队详情 已保存的副本' })).toBeVisible();
  expect(screen.getByRole('button', { name: '编辑团队' })).toBeEnabled();
  expect(request.mock.calls.filter(([method]) => method.endsWith('/save-batch'))).toHaveLength(1);
  expect(request.mock.calls.some(([method]) => method.endsWith('/select') || method === 'session/new')).toBe(false);
  expect(view.props.onReturn).not.toHaveBeenCalled();
});

it('selects the team for an example draft without creating or submitting a conversation', async () => {
  const value = { ...team, examples: ['核对当前项目的边界。'] };
  request.mockResolvedValue({ teams: [value], presets: [] });
  const view = mount(value, null);
  fireEvent.click(await screen.findByRole('button', { name: /^查看团队 / }));
  fireEvent.click(screen.getByText('示例任务（1）'));
  fireEvent.click(screen.getByRole('button', { name: '使用团队并填入示例：核对当前项目的边界。' }));
  await waitFor(() => expect(view.props.onReturn).toHaveBeenCalledWith(value.examples[0]));
  expect(getNextChatAgent()).toEqual({ kind: 'team', id: team.id, revision: 1 });
  expect(request.mock.calls.every(([method]) => method.endsWith('/list'))).toBe(true);
});

it('keeps an example in its detail when selecting the source chat fails', async () => {
  const value = { ...team, examples: ['只读检查。'] };
  request.mockImplementation(async method => method.endsWith('/list') ? { teams: [value], presets: [] } : Promise.reject(Error('Source chat changed')));
  const view = mount(value);
  fireEvent.click(await screen.findByRole('button', { name: /^查看团队 / }));
  fireEvent.click(screen.getByText('示例任务（1）'));
  fireEvent.click(screen.getByRole('button', { name: '使用团队并填入示例：只读检查。' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Source chat changed');
  expect(view.props.onReturn).not.toHaveBeenCalled();
  expect(screen.getByRole('region', { name: '团队详情 测试团队' })).toBeVisible();
  expect(getNextChatAgent()).toBeNull();
});

it('does not open a late member copy after leaving its team detail', async () => {
  let finish!: (value: { profile: AgentProfile }) => void;
  request.mockImplementation(async method => method.endsWith('/list') ? { teams: [team], presets: [] }
    : new Promise(resolve => { finish = resolve; }));
  const view = mount();
  fireEvent.click(await screen.findByRole('button', { name: /^查看团队 / }));
  fireEvent.click(screen.getAllByRole('button', { name: '另存智能体' })[1]);
  await waitFor(() => expect(finish).toBeTypeOf('function'));
  fireEvent.click(screen.getByRole('button', { name: '返回团队列表' }));
  finish({ profile: role });
  await waitFor(() => expect(screen.queryByText('正在处理…')).not.toBeInTheDocument());
  expect(view.props.onCopyRole).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: /^查看团队 / })).toBeVisible();
});

it('keeps a confirmed selection but does not redirect a different team view when its reply arrives', async () => {
  let finish!: (value: { selection: { revision: number; profile: AgentProfile; legacy: boolean } }) => void;
  request.mockImplementation(async method => method.endsWith('/list') ? { teams: [team], presets: [] }
    : new Promise(resolve => { finish = resolve; }));
  const view = mount();
  fireEvent.click(await screen.findByRole('button', { name: /^使用团队 / }));
  await waitFor(() => expect(finish).toBeTypeOf('function'));
  fireEvent.click(screen.getByRole('button', { name: /^查看团队 / }));
  finish({ selection: { revision: 1, profile: role, legacy: false } });
  await waitFor(() => expect(screen.queryByText('正在处理…')).not.toBeInTheDocument());
  expect(view.props.onReturn).not.toHaveBeenCalled();
  expect(request.mock.calls.filter(([method]) => method.endsWith('/select'))).toHaveLength(1);
  expect(screen.getByRole('region', { name: '团队详情 测试团队' })).toBeVisible();
});

it('changes only the edited inference field and restores a capability category with its mode', async () => {
  const value: AgentTeam = { ...team, main: { ...team.main,
    profile: { ...role, inference: { model: { providerId: 'provider-a', modelId: 'model-a' }, thinkingEffort: 'high' } } } };
  request.mockImplementation(async method => method.endsWith('/list') ? { teams: [value], presets: [] } : { teams: [{ ...value, revision: 2 }] });
  mount(value);
  await openEditor();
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
  await openEditor();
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
  await openEditor();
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
  await openEditor();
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
  await openEditor();
  fireEvent.click(screen.getAllByText(/本队设置/)[0]);
  fireEvent.click(screen.getByRole('button', { name: '恢复技能' }));
  fireEvent.click(screen.getByRole('button', { name: '仅保存' }));
  await waitFor(() => expect(request.mock.calls.some(([method]) => method.endsWith('/save-batch'))).toBe(true));
  const payload = request.mock.calls.find(([method]) => method.endsWith('/save-batch'))![1];
  expect(payload.teams[0].main.overrides).toEqual({ capabilityModes: { tools: 'selected' } });
});
