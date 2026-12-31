import type { ReactElement } from 'react';
import { IntlProvider } from 'react-intl';
import zh from '../../i18n/messages/zh-CN.json';
const render = (ui: ReactElement) => baseRender(ui, { wrapper: ({children}) => <IntlProvider locale="zh-CN" messages={Object.fromEntries(Object.entries(zh).map(([id,m])=>[id,m.defaultMessage]))}>{children}</IntlProvider> });
import { act, fireEvent, render as baseRender, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { AgentSelector } from './AgentSelector';
import { getNextChatAgent, setNextChatAgent } from '../../utils/nextChatAgent';
import { AppEvents } from '../../constants/events';
import { readThinkingDraft, stageThinkingEffort } from '../../acp/providers';

const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('../../acp/acpConnection', () => ({ getAcpControlClient: async () => ({ extMethod: request }) }));
const profile = { id: 'backend', revision: 1, name: '后端助手', avatar: '🤖', providerId: '', modelId: '', prompt: '检查实际结果', skills: [], tools: [], mcpServers: [] };

it('removes a completed team in the same chat without starting a new conversation', async () => {
  const team = {id:'finished-team',revision:1,name:'已结束团队',avatar:'🤖',members:[],main:{id:'lead',profile,duty:'',overrides:{}}};
  let selection = {revision:1,profile,legacy:false,configuration:{kind:'team',key:'team',sourceKey:'team',team,collaboration:'workgroup'}} as unknown;
  request.mockImplementation(async (method:string,input) => {
    if (method.endsWith('/list')) return {profiles:[profile],teams:[team]};
    if (method.endsWith('/current')) return {selection};
    if (method.endsWith('/agents/select')) {
      expect(input).toEqual({sessionId:'existing-chat',id:null,expectedRevision:1});
      selection = {revision:2,profile:null,legacy:false,configuration:{kind:'agent',key:'default',sourceKey:'default',profile:null}};
      return {selection,pending:true};
    }
    return {state:null};
  });
  const newTask = vi.fn();
  render(<AgentSelector sessionId="existing-chat" busy={false} onNewTask={newTask} />);
  fireEvent.click(await screen.findByRole('button',{name:'移除已结束团队'}));
  await waitFor(()=>expect(screen.queryByRole('button',{name:'移除已结束团队'})).not.toBeInTheDocument());
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(newTask).not.toHaveBeenCalled();
  expect(getNextChatAgent()).toBeNull();
});

it('preserves workgroup mode when reselecting a team and stages a new task only after the user chooses it', async () => {
  const team = { id:'team-one',revision:1,name:'测试团队',avatar:'🤖',members:[],main:{id:'lead',profile,duty:'',overrides:{}} };
  const configuration={kind:'team',key:'adopted',sourceKey:'team:team-one:1',team,collaboration:'workgroup'};
  const selection={revision:1,profile,legacy:false,configuration};
  const newTask=vi.fn(); let allow=false;
  request.mockImplementation(async (method:string,input) => {
    if (method.endsWith('/list')) return {profiles:[profile],teams:[team]};
    if (method.endsWith('/current')) return {selection};
    if (method.endsWith('/teams/select')) { expect(input.collaboration).toBe('workgroup'); return {selection,pending:false}; }
    if (method.endsWith('/agents/select')) throw Object.assign(new Error(allow?'旧记录保留':'当前团队仍在执行'),{data:{reason:'team_task_boundary',canStartNewTask:allow}});
    return {state:null};
  });
  const view = render(<AgentSelector sessionId="team-chat" busy={false} openRequest={1} onNewTask={newTask} />);
  fireEvent.click(await screen.findByRole('menuitemradio',{name:'测试团队'}));
  await waitFor(()=>expect(request).toHaveBeenCalledWith('_codebuddy/teams/select',expect.objectContaining({collaboration:'workgroup'})));
  view.rerender(<AgentSelector sessionId="team-chat" busy={false} openRequest={2} onNewTask={newTask} />);
  fireEvent.click(await screen.findByRole('menuitemradio',{name:'后端助手'}));
  expect(await screen.findByRole('alert')).toHaveTextContent('当前团队仍在执行');
  expect(screen.queryByRole('button',{name:'重新加载'})).not.toBeInTheDocument();
  expect(screen.queryByRole('button',{name:'使用所选配置开始新任务'})).not.toBeInTheDocument();
  allow=true; fireEvent.click(screen.getByRole('button',{name:'检查任务状态'}));
  const start=await screen.findByRole('button',{name:'使用所选配置开始新任务'});
  expect(newTask).not.toHaveBeenCalled(); expect(getNextChatAgent()).toBeNull();
  fireEvent.click(start);
  expect(newTask).toHaveBeenCalledOnce(); expect(getNextChatAgent()).toBe('backend');
});

it('resets a draft position model without turning its compound menu key into a role ID', async () => {
  const team = { id: 'd', revision: 2, avatar: '🤖', name: '排查', main: { id: 'lead', profile, overrides: {} },
    members: [{ id: 'review', profile, overrides: { name: '反证审查员' } }] };
  const token = { kind: 'team' as const, id: team.id, revision: team.revision, slotId: 'review' };
  setNextChatAgent({ ...token, mainOverride: { thinkingEffort: 'none' } });
  request.mockResolvedValue({ profiles: [], teams: [team] });
  render(<AgentSelector sessionId={null} busy={false} openRequest={1} />);
  fireEvent.click(await screen.findByRole('menuitem', { name: '恢复配置中的模型与思考' }));
  await waitFor(() => expect(getNextChatAgent()).toEqual(token));
  expect(await screen.findByLabelText('自定义智能体')).toHaveTextContent('反证审查员 · 排查');
});

it('keeps collaboration on a new-task draft when choosing that team again', async () => {
  const team={id:'team-one',revision:1,name:'测试团队',avatar:'🤖'};
  setNextChatAgent({kind:'team',id:team.id,revision:1,collaboration:'workgroup'});
  request.mockResolvedValue({profiles:[],teams:[team]});
  render(<AgentSelector sessionId={null} busy={false} openRequest={1} />);
  fireEvent.click(await screen.findByRole('menuitemradio',{name:'测试团队'}));
  expect(getNextChatAgent()).toEqual({kind:'team',id:team.id,revision:1,collaboration:'workgroup'});
});

it('does not carry a previous team’s mode or model into a different quick selection', async () => {
  const team = { id: 'team-two', revision: 1, name: '另一个团队', avatar: '🤖' };
  setNextChatAgent({ kind: 'team', id: 'team-one', revision: 1,
    mainOverride: { thinkingEffort: 'high' } });
  request.mockResolvedValue({ profiles: [], teams: [team] });
  render(<AgentSelector sessionId={null} busy={false} openRequest={1} />);
  fireEvent.click(await screen.findByRole('menuitemradio', { name: team.name }));
  expect(getNextChatAgent()).toEqual({ kind: 'team', id: team.id, revision: 1, collaboration: 'workgroup' });
});

it('keeps the selected team configuration without a duplicate composer mode picker', async () => {
  const team={id:'team-one',revision:1,name:'测试团队',avatar:'🤖'};
  const mainOverride={thinkingEffort:'high' as const};
  const draft={kind:'team' as const,id:team.id,revision:1,mainOverride,collaboration:'workgroup' as const};
  setNextChatAgent(draft);
  request.mockResolvedValue({profiles:[],teams:[team]});
  render(<AgentSelector sessionId={null} busy={false} />);
  expect(await screen.findByRole('button',{name:'移除测试团队'})).toBeInTheDocument();
  expect(screen.queryByLabelText('使用方式')).not.toBeInTheDocument();
  expect(screen.queryByRole('combobox',{name:'测试团队 的使用方式',hidden:true})).not.toBeInTheDocument();
  expect(getNextChatAgent()).toEqual(draft);
  expect(request.mock.calls.some(([method])=>method.endsWith('/select'))).toBe(false);
});

it('consumes a confirmed reset for its source chat even after navigation discards that menu view', async () => {
  const sourceKey = 'backend:1', draftScope = JSON.stringify(['source-chat', sourceKey]);
  const configured = { ...profile, inference: { thinkingEffort: 'low' } };
  const configuration = { kind: 'agent', profile: configured, key: 'adopted', sourceKey, mainOverride: { thinkingEffort: 'low' } };
  let finish!: (value: unknown) => void;
  request.mockImplementation(async (method: string, input) => {
    if (method.endsWith('/list')) return { profiles: [configured] };
    if (method.endsWith('/select')) return new Promise(resolve => { finish = resolve; });
    return { selection: input.sessionId === 'source-chat' ? { revision: 3, profile: configured, legacy: false, configuration } : { revision: 0, profile: null, legacy: false } };
  });
  stageThinkingEffort('p', 'm', 'high', draftScope);
  const view = render(<AgentSelector sessionId="source-chat" busy={false} openRequest={1} />);
  fireEvent.click(await screen.findByRole('menuitem', { name: '恢复配置中的模型与思考' }));
  await waitFor(() => expect(finish).toBeTypeOf('function'));
  view.rerender(<AgentSelector sessionId="other-chat" busy={false} />);
  await waitFor(() => expect(request).toHaveBeenCalledWith('_codebuddy/agents/current', { sessionId: 'other-chat' }));
  finish({ selection: { revision: 4, profile: configured, legacy: false, configuration: { ...configuration, mainOverride: undefined } }, pending: true });
  await waitFor(() => expect(readThinkingDraft('p', 'm', draftScope)).toBeUndefined());
  expect(request).toHaveBeenCalledWith('_codebuddy/agents/select', { sessionId: 'source-chat', id: 'backend', expectedRevision: 3, resetMainOverride: true });
  expect(screen.queryByRole('button', { name: '自定义智能体' })).not.toBeInTheDocument();
});
beforeEach(() => {
  request.mockReset(); localStorage.removeItem('codebuddy:recent-agents'); setNextChatAgent(null);
  request.mockImplementation(async (method: string) => method.endsWith('/list') ? { profiles: [profile] }
    : { selection: { revision: 0, profile: null, legacy: false } });
});

it('renders a selected team as one non-expanding chip and clears only its new-chat draft', async () => {
  const team = { id: 'draft-team', revision: 1, name: '跨端项目开发团队', avatar: '🤝', members: [], main: { id: 'lead', profile, duty: '', overrides: {} } };
  request.mockResolvedValue({ profiles: [profile], teams: [team] });
  setNextChatAgent({ kind: 'team', id: team.id, revision: team.revision, collaboration: 'workgroup' });
  render(<AgentSelector sessionId={null} busy={false} />);
  const chip = await screen.findByLabelText('自定义智能体');
  expect(chip).toHaveTextContent(team.name);
  expect(chip).not.toHaveTextContent('团队协作');
  expect(chip).toHaveAttribute('title', team.name + ' · 团队协作');
  expect(chip).not.toHaveAttribute('aria-haspopup');
  fireEvent.click(chip);
  expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: `移除${team.name}` }));
  expect(getNextChatAgent()).toBeNull();
  expect(screen.queryByLabelText('自定义智能体')).not.toBeInTheDocument();
  expect(request.mock.calls.every(([method]) => method.endsWith('/list'))).toBe(true);
});

it('keeps the confirmed chip while removal is pending or rejected by the host', async () => {
  let reject!: (error: Error) => void;
  request.mockImplementation(async (method: string) => {
    if (method.endsWith('/list')) return { profiles: [profile] };
    if (method.endsWith('/select')) return new Promise((_, fail) => { reject = fail; });
    return { selection: { revision: 5, profile, legacy: false } };
  });
  render(<AgentSelector sessionId="confirmed-chat" busy={false} />);
  fireEvent.click(await screen.findByRole('button', { name: '移除后端助手' }));
  expect(screen.getByLabelText('自定义智能体')).toHaveTextContent('后端助手');
  expect(screen.getByRole('button', { name: '移除后端助手' })).toBeDisabled();
  await waitFor(() => expect(request).toHaveBeenCalledWith('_codebuddy/agents/select', { sessionId: 'confirmed-chat', id: null, expectedRevision: 5 }));
  await act(async () => reject(new Error('请等待当前任务结束')));
  expect(screen.getByRole('alert')).toHaveTextContent('请等待当前任务结束');
  expect(screen.getByLabelText('自定义智能体')).toHaveTextContent('后端助手');
});

it('distinguishes matching agent and team names without changing which ID is selected', async () => {
  const team = { id: 'custom', name: '后端组', avatar: '🤖', revision: 1, members: [], main: { id: 'lead', profile, duty: '', overrides: {} } };
  request.mockResolvedValue({
    profiles: [profile], presets: [{ key: 'builtin', profile: { ...profile, id: 'builtin' } }],
    teams: [team], teamPresets: [{ ...team, id: 'template' }],
  });
  render(<AgentSelector sessionId={null} busy={false} openRequest={1} />);
  await screen.findByRole('menuitemradio', { name: '后端组 · 我的团队' });
  expect(screen.getByRole('menuitemradio', { name: '后端组 · 默认团队' })).toBeVisible();
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: '后端助手' } });
  expect(screen.getByRole('menuitemradio', { name: '后端助手 · 默认' })).toBeVisible();
  fireEvent.click(screen.getByRole('menuitemradio', { name: '后端助手 · 我的' }));
  expect(getNextChatAgent()).toBe(profile.id);
});

it('shows five recommendations, searches all profiles and keeps creation at the bottom', async () => {
  const presets = Array.from({ length: 7 }, (_, i) => ({ key: `preset-${i}`, profile: { ...profile, id: `preset-${i}`, name: `推荐助手${i}` } }));
  request.mockResolvedValue({ profiles: [], presets });
  const manage = vi.fn();
  const view = render(<AgentSelector sessionId={null} busy={false} openRequest={1} onManage={manage} />);
  await screen.findByRole('menuitemradio', { name: '推荐助手0' });
  expect(screen.getAllByRole('menuitemradio')).toHaveLength(6);
  expect(screen.queryByRole('menuitemradio', { name: '推荐助手6' })).not.toBeInTheDocument();
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: '推荐助手6' } });
  fireEvent.click(screen.getByRole('menuitemradio', { name: '推荐助手6' }));
  expect(JSON.parse(localStorage.getItem('codebuddy:recent-agents')!)).toEqual(['preset-6']);
  expect(getNextChatAgent()).toBe('preset-6');
  fireEvent.click(screen.getByLabelText('自定义智能体'));
  expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  view.rerender(<AgentSelector sessionId={null} busy={false} openRequest={2} onManage={manage} />);
  await screen.findByRole('menuitemradio', { name: '推荐助手0' });
  expect(screen.getByRole('menuitemradio', { name: '推荐助手6' })).toHaveAttribute('data-state', 'checked');
  expect(screen.getAllByRole('menuitemradio')).toHaveLength(7);
});

it('selects and cancels the main role in the same conversation using Host revisions', async () => {
  let selection = { revision: 0, profile: null as typeof profile | null, legacy: false };
  request.mockImplementation(async (method: string, input) => {
    if (method.endsWith('/list')) return { profiles: [profile] };
    if (method.endsWith('/select')) {
      expect(input.expectedRevision).toBe(selection.revision);
      selection = { revision: selection.revision + 1, profile: input.id ? profile : null, legacy: false };
    }
    return { selection, pending: true };
  });
  render(<AgentSelector sessionId="conversation-a" busy openRequest={1} />);
  await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
  expect(screen.queryByRole('button', { name: '自定义智能体' })).not.toBeInTheDocument();
  await screen.findByRole('menuitemradio', { name: '后端助手' });
  fireEvent.click(screen.getByRole('menuitemradio', { name: '后端助手' }));
  await waitFor(() => expect(screen.getByLabelText('自定义智能体')).toHaveTextContent('后端助手'));
  expect(request).toHaveBeenCalledWith('_codebuddy/agents/select', { sessionId: 'conversation-a', id: 'backend', expectedRevision: 0 });
  expect(screen.getByLabelText('自定义智能体')).toHaveAttribute('title', '后端助手');
  expect(screen.queryByText('下轮生效')).not.toBeInTheDocument();
  await act(async () => { window.dispatchEvent(new Event('focus')); });
  expect(screen.getByLabelText('自定义智能体')).toHaveTextContent('后端助手');
  fireEvent.click(screen.getByRole('button', { name: '移除后端助手' }));
  await waitFor(() => expect(screen.queryByLabelText('自定义智能体')).not.toBeInTheDocument());
  expect(request).toHaveBeenCalledWith('_codebuddy/agents/select', { sessionId: 'conversation-a', id: null, expectedRevision: 1 });
});

it('keeps the last confirmed selection when saving fails', async () => {
  render(<AgentSelector sessionId="conversation-a" busy={false} openRequest={1} />);
  await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
  await screen.findByRole('menuitemradio', { name: '后端助手' });
  request.mockRejectedValueOnce(new Error('Selection changed elsewhere'));
  fireEvent.click(screen.getByRole('menuitemradio', { name: '后端助手' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Selection changed elsewhere');
  expect(screen.queryByRole('button', { name: '自定义智能体' })).not.toBeInTheDocument();
});

it('keeps new-task selection as a draft instead of creating another conversation', async () => {
  render(<AgentSelector sessionId={null} busy={false} openRequest={1} />);
  await waitFor(() => expect(request).toHaveBeenCalledTimes(1));
  expect(screen.queryByRole('button', { name: '自定义智能体' })).not.toBeInTheDocument();
  fireEvent.click(await screen.findByRole('menuitemradio', { name: '后端助手' }));
  expect(getNextChatAgent()).toBe('backend');
  expect(request.mock.calls.every(([method]) => method === '_codebuddy/agents/list')).toBe(true);
});

it('offers built-ins and creation before any custom agent exists', async () => {
  const builtin = { ...profile, id: 'builtin-backend' };
  request.mockResolvedValue({ profiles: [], presets: [{ key: 'backend', profile: builtin }] });
  const manage = vi.fn();
  render(<AgentSelector sessionId={null} busy={false} openRequest={1} onManage={manage} />);
  expect(await screen.findByRole('menuitem', { name: '管理自定义智能体' })).toBeVisible();
  fireEvent.click(screen.getByRole('menuitemradio', { name: '后端助手' }));
  await waitFor(() => expect(screen.getByLabelText('自定义智能体')).toHaveTextContent('后端助手'));
  expect(getNextChatAgent()).toBe('builtin-backend');
  expect(request.mock.calls.every(([method]) => method.endsWith('/list'))).toBe(true);
});

it('applies an edited template only after the user explicitly requests its update', async () => {
  request.mockImplementation(async (method: string) => method.endsWith('/list') ? { profiles: [{ ...profile, revision: 2 }] }
    : { selection: { revision: 4, profile, legacy: false } });
  render(<AgentSelector sessionId="conversation-a" busy={false} openRequest={1} />);
  const update = await screen.findByRole('menuitem', { name: '应用更新' });
  expect(request.mock.calls.some(([method]) => method.endsWith('/select'))).toBe(false);
  request.mockResolvedValueOnce({ selection: { revision: 5, profile: { ...profile, revision: 2 }, legacy: false }, pending: false });
  fireEvent.click(update);
  await waitFor(() => expect(screen.queryByRole('menuitem', { name: '应用更新' })).not.toBeInTheDocument());
  expect(request).toHaveBeenCalledWith('_codebuddy/agents/select', { sessionId: 'conversation-a', id: 'backend', expectedRevision: 4 });
});

it('keeps a pending role visible after the previous turn ends until the Host confirms adoption', async () => {
  let adopted = false;
  request.mockImplementation(async (method: string) => method.endsWith('/list') ? { profiles: [profile] }
    : { selection: { revision: 2, profile, legacy: false }, effective: adopted ? profile : null, pending: !adopted });
  const view = render(<AgentSelector sessionId="conversation-a" busy />);
  expect(await screen.findByLabelText('自定义智能体')).toHaveAttribute('title', '后端助手');
  view.rerender(<AgentSelector sessionId="conversation-a" busy={false} />);
  await waitFor(() => expect(request.mock.calls.filter(([method]) => method.endsWith('/current'))).toHaveLength(2));
  expect(screen.getByLabelText('自定义智能体')).toHaveAttribute('title', '后端助手');
  adopted = true;
  fireEvent(window, new Event('focus'));
  await waitFor(() => expect(screen.getByLabelText('自定义智能体')).toHaveAttribute('title', '后端助手'));
});

it('refreshes on native admission while busy stays true, without accepting another conversation receipt', async () => {
  let adopted = false;
  request.mockImplementation(async (method: string) => method.endsWith('/list') ? { profiles: [profile] }
    : { selection: { revision: 2, profile, legacy: false }, effective: adopted ? profile : null, pending: !adopted });
  render(<AgentSelector sessionId="conversation-a" busy />);
  expect(await screen.findByLabelText('自定义智能体')).toHaveAttribute('title', '后端助手');
  const count = request.mock.calls.length;
  adopted = true;
  fireEvent(window, new CustomEvent(AppEvents.AGENT_INPUT_ADMITTED, { detail: { sessionId: 'conversation-b' } }));
  expect(request).toHaveBeenCalledTimes(count);
  expect(screen.getByLabelText('自定义智能体')).toHaveAttribute('title', '后端助手');
  fireEvent(window, new CustomEvent(AppEvents.AGENT_INPUT_ADMITTED, { detail: { sessionId: 'conversation-a' } }));
  await waitFor(() => expect(screen.getByLabelText('自定义智能体')).toHaveAttribute('title', '后端助手'));
  expect(request).toHaveBeenCalledWith('_codebuddy/agents/current', { sessionId: 'conversation-a' });
});

it('requires explicit conversion before switching a legacy workspace role', async () => {
  request.mockImplementation(async (method: string) => method.endsWith('/list') ? { profiles: [profile] }
    : { selection: { revision: 0, profile, legacy: true }, effective: profile, pending: false });
  render(<AgentSelector sessionId="conversation-a" busy={false} openRequest={1} />);
  expect(await screen.findByText('旧工作区角色')).toBeVisible();
  expect(screen.getByRole('menuitemradio', { name: '默认助手' })).toHaveAttribute('aria-disabled', 'true');
  expect(screen.getByRole('menuitemradio', { name: '后端助手' })).toHaveAttribute('aria-disabled', 'true');
  request.mockResolvedValueOnce({ selection: { revision: 1, profile, legacy: false }, effective: profile, pending: false });
  fireEvent.click(screen.getByRole('menuitem', { name: '转换为可切换智能体' }));
  await waitFor(() => expect(request).toHaveBeenCalledWith('_codebuddy/agents/convert', { sessionId: 'conversation-a', expectedRevision: 0 }));
  expect(request.mock.calls.some(([method]) => method.endsWith('/select'))).toBe(false);
  expect(screen.getByLabelText('自定义智能体')).toHaveTextContent('后端助手');
});

it('retains the selection receipt when the running turn finishes during the save', async () => {
  const next = { ...profile, id: 'next', name: 'AI 助手' };
  let selected = profile;
  let finish!: () => void;
  request.mockImplementation(async (method: string) => {
    if (method.endsWith('/list')) return { profiles: [profile, next] };
    if (method.endsWith('/select')) {
      await new Promise<void>(resolve => { finish = resolve; });
      selected = next;
    }
    return { selection: { revision: selected === next ? 2 : 1, profile: selected, legacy: false }, effective: profile, pending: selected === next };
  });
  const view = render(<AgentSelector sessionId="conversation-a" busy openRequest={1} />);
  fireEvent.click(await screen.findByRole('menuitemradio', { name: 'AI 助手' }));
  await waitFor(() => expect(finish).toBeTypeOf('function'));
  view.rerender(<AgentSelector sessionId="conversation-a" busy={false} openRequest={1} />);
  await act(async () => { finish(); });
  await waitFor(() => expect(screen.getByLabelText('自定义智能体')).toHaveTextContent('AI 助手'));
  expect(screen.getByLabelText('自定义智能体')).toHaveAttribute('title', 'AI 助手');
});

it('does not apply a delayed save receipt to another conversation', async () => {
  let finish!: () => void;
  request.mockImplementation(async (method: string, input) => {
    if (method.endsWith('/list')) return { profiles: [profile] };
    if (method.endsWith('/select')) {
      await new Promise<void>(resolve => { finish = resolve; });
      return { selection: { revision: 1, profile, legacy: false }, pending: true };
    }
    return { selection: { revision: 0, profile: null, legacy: false }, pending: false, session: input.sessionId };
  });
  const view = render(<AgentSelector sessionId="conversation-a" busy openRequest={1} />);
  fireEvent.click(await screen.findByRole('menuitemradio', { name: '后端助手' }));
  await waitFor(() => expect(finish).toBeTypeOf('function'));
  view.rerender(<AgentSelector sessionId="conversation-b" busy={false} openRequest={1} />);
  await waitFor(() => expect(request).toHaveBeenCalledWith('_codebuddy/agents/current', { sessionId: 'conversation-b' }));
  await act(async () => { finish(); });
  expect(screen.queryByRole('button', { name: '自定义智能体' })).not.toBeInTheDocument();
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
});

it('keeps a deleted draft visible and lets the user clear it before sending', async () => {
  setNextChatAgent('backend');
  const view = render(<AgentSelector sessionId={null} busy={false} />);
  await waitFor(() => expect(screen.getByLabelText('自定义智能体')).toHaveTextContent('后端助手'));
  request.mockResolvedValue({ profiles: [] });
  fireEvent(window, new Event(AppEvents.AGENT_PROFILES_CHANGED));
  await waitFor(() => expect(screen.getByLabelText('自定义智能体')).toHaveTextContent('智能体不可用'));
  expect(getNextChatAgent()).toBe('backend');
  view.rerender(<AgentSelector sessionId={null} busy={false} openRequest={1} />);
  expect(await screen.findByRole('status')).toHaveTextContent('所选智能体已删除');
  fireEvent.click(screen.getByRole('menuitemradio', { name: '默认助手' }));
  expect(getNextChatAgent()).toBeNull();
  expect(screen.queryByRole('button', { name: '自定义智能体' })).not.toBeInTheDocument();
});

it('never shows the previous conversation role when loading the new conversation fails', async () => {
  request.mockImplementation(async (method: string, input) => {
    if (method.endsWith('/list')) return { profiles: [profile] };
    if (input.sessionId === 'conversation-b') throw Error('Conversation B unavailable');
    return { selection: { revision: 5, profile, legacy: false }, effective: profile, pending: false };
  });
  const view = render(<AgentSelector sessionId="conversation-a" busy={false} />);
  expect(await screen.findByLabelText('自定义智能体')).toHaveTextContent('后端助手');
  view.rerender(<AgentSelector sessionId="conversation-b" busy={false} />);
  expect(await screen.findByRole('alert')).toHaveTextContent('Conversation B unavailable');
  expect(screen.queryByRole('button', { name: '自定义智能体' })).not.toBeInTheDocument();
  view.rerender(<AgentSelector sessionId="conversation-b" busy={false} openRequest={1} />);
  expect(screen.getByRole('menuitemradio', { name: '后端助手' })).toHaveAttribute('aria-disabled', 'true');
  fireEvent.click(screen.getByRole('menuitemradio', { name: '后端助手' }));
  expect(request.mock.calls.some(([method]) => method.endsWith('/select'))).toBe(false);
});
