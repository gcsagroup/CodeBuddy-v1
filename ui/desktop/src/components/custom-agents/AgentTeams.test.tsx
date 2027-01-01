import type { ReactElement } from 'react';
import { IntlProvider } from 'react-intl';
import zh from '../../i18n/messages/zh-CN.json';
import { fireEvent, render as baseRender, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AgentTeams } from './AgentTeams';
import { AgentRoleRevisionReview } from './AgentRoleRevisionReview';
import { getNextChatAgent, setNextChatAgent } from '../../utils/nextChatAgent';
import type { AgentPreset, AgentProfile, AgentTeam } from './agentApi';

const messages = Object.fromEntries(
  Object.entries(zh).map(([id, message]) => [id, message.defaultMessage])
);
const render = (ui: ReactElement) =>
  baseRender(ui, {
    wrapper: ({ children }) => (
      <IntlProvider locale="zh-CN" messages={messages}>
        {children}
      </IntlProvider>
    ),
  });
const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('../../acp/acpConnection', () => ({
  getAcpControlClient: async () => ({ extMethod: request }),
}));
vi.mock('../../acp/providers', () => ({
  acpReadModelThinkingSettings: async () => ({
    options: ['low', 'high'],
    value: 'low',
    toggle: false,
  }),
  discardScopedThinkingDrafts: vi.fn(),
}));
vi.mock('../recipes/shared/RecipeModelSelector', () => ({
  RecipeModelSelector: () => <span>模型目录</span>,
}));

const role: AgentProfile = {
  id: 'role-one',
  revision: 1,
  name: '开发角色',
  avatar: 'app-logo',
  prompt: '依据项目证据工作。',
  skills: [],
  tools: ['read'],
  mcpServers: [],
  capabilities: 'inherit',
};
const team: AgentTeam = {
  id: 'team-one',
  revision: 1,
  name: '测试团队',
  avatar: 'app-logo',
  description: '配合完成任务',
  instructions: '各自报告证据。',
  tags: [],
  examples: [],
  main: { id: 'main', profile: role, duty: '协调', overrides: {} },
  members: [{ id: 'review', profile: role, duty: '审查', overrides: {} }],
};
const catalog = { skills: [], tools: [{ name: 'read' }, { name: 'write' }], mcpServers: [] };
let sequence = 0;
function mount(
  value = team,
  sessionId: string | null = `team-editor-${++sequence}`,
  profiles = [value.main.profile],
  presets: AgentPreset[] = []
) {
  const props = {
    active: true,
    profiles,
    avatars: ['app-logo'],
    catalog: { ...catalog, presets },
    sessionId,
    target: { revision: 0, profile: null, legacy: false },
    onReturn: vi.fn(),
    onSingleUse: vi.fn(),
    onCopyRole: vi.fn(),
  };
  return {
    ...render(<AgentTeams {...props} />),
    props,
    remount: () => render(<AgentTeams {...props} />),
  };
}
beforeEach(() => {
  request.mockReset();
  setNextChatAgent(null);
  request.mockImplementation(async (method) =>
    method.endsWith('/list') ? { teams: [team], presets: [] } : {}
  );
});
afterEach(() => setNextChatAgent(null));

it('applies collaboration directly without a mode picker', async () => {
  mount(team, null);
  await screen.findByRole('button', { name: '查看团队 测试团队' });
  expect(screen.queryByRole('radio')).not.toBeInTheDocument();
  fireEvent.click(await screen.findByRole('button', { name: '选用团队 测试团队' }));
  await waitFor(() => expect(getNextChatAgent()).toEqual({ kind: 'team', id: team.id, revision: 1, collaboration: 'workgroup' }));
});

it('distinguishes the personal copy from its namesake template', async () => {
  request.mockResolvedValue({ teams: [team], presets: [{ ...team, id: 'template' }] });
  mount();
  await screen.findByRole('button', { name: '查看团队 测试团队 · 我的团队' });
  expect(screen.getByRole('button', { name: '查看团队 测试团队 · 默认团队' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: /我的团队\s*1$/ }));
  expect(screen.getByRole('button', { name: '查看团队 测试团队' })).toBeVisible();
});

it('filters by the member name used by the team, then pages only through those results', async () => {
  const matching = (id: string, name: string): AgentTeam => ({
    ...team, id, name,
    members: [{ ...team.members[0], overrides: { name: '交互评审' } }],
  });
  request.mockResolvedValue({ teams: [matching('a', '第一队'), team, matching('b', '第三队')], presets: [] });
  mount();
  await screen.findByRole('button', { name: '查看团队 测试团队' });
  const search = { name: '搜索团队' };
  fireEvent.change(screen.getByRole('searchbox', search), { target: { value: '交互评审' } });
  expect(screen.getAllByRole('article')).toHaveLength(2);
  expect(screen.getByRole('button', { name: /全部团队\s*2$/ })).toBeVisible();
  expect(screen.getByRole('button', { name: /我的团队\s*2$/ })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '查看团队 第一队' }));
  expect(screen.getByRole('button', { name: '上一个团队' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: '下一个团队' }));
  expect(screen.getByRole('heading', { name: '第三队' })).toHaveFocus();
  expect(screen.getByRole('button', { name: '下一个团队' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: '返回团队列表' }));
  expect(screen.getByRole('button', { name: '查看团队 第三队' })).toHaveFocus();
  expect(screen.getByRole('searchbox', search)).toHaveValue('交互评审');
  expect(request.mock.calls.every(([method]) => method.endsWith('/list'))).toBe(true);
});

it('keeps the unsent team mode and model through search, member preview and re-selection', async () => {
  const choice = { kind: 'team' as const, id: team.id, revision: team.revision,
    collaboration: 'workgroup' as const, mainOverride: { thinkingEffort: 'none' as const,
      model: { providerId: 'fixture', modelId: 'selected' } } };
  setNextChatAgent(choice);
  const { props } = mount(team, null);
  const view = await screen.findByRole('button', { name: '查看团队 测试团队' });
  const search = screen.getByRole('searchbox', { name: '搜索团队' });
  fireEvent.change(search, { target: { value: '无匹配' } });
  expect(view).not.toBeInTheDocument();
  fireEvent.change(search, { target: { value: '' } });
  const restored = screen.getByRole('button', { name: '查看团队 测试团队' });
  expect(screen.queryByRole('button', { name: '分工图' })).toBeNull();
  fireEvent.click(restored);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByRole('button', { name: '查看团队 测试团队' })).toBeNull();
  const detail = screen.getByRole('region', { name: '测试团队' });
  expect(within(detail).queryByRole('radio')).not.toBeInTheDocument();
  fireEvent.click(within(detail).getAllByRole('button', { name: '查看成员 开发角色' })[1]);
  fireEvent.keyDown(detail, { key: 'Escape' });
  await waitFor(() => expect(screen.getAllByRole('button', { name: '查看成员 开发角色' })[1]).toHaveFocus());
  fireEvent.keyDown(detail, { key: 'Escape' });
  expect(screen.getByRole('button', { name: '查看团队 测试团队' })).toHaveFocus();
  expect(screen.queryByRole('button', { name: '分工图' })).toBeNull();
  expect(props.onReturn).not.toHaveBeenCalled();
  expect(getNextChatAgent()).toEqual(choice);
  fireEvent.click(screen.getByRole('button', { name: '选用团队 测试团队' }));
  await waitFor(() => expect(props.onReturn).toHaveBeenCalledOnce());
  expect(getNextChatAgent()).toEqual(choice);
  expect(request.mock.calls.every(([method]) => method.endsWith('/list'))).toBe(true);
});

it('preserves an existing delegation selection when reselecting the same team', async () => {
  const choice = { kind: 'team' as const, id: team.id, revision: 1 };
  setNextChatAgent(choice);
  const view = mount(team, null);
  fireEvent.click(await screen.findByRole('button', { name: '选用团队 测试团队' }));
  await waitFor(() => expect(view.props.onReturn).toHaveBeenCalled());
  expect(getNextChatAgent()).toEqual(choice);
});

it('offers an explicit new task for a completed team boundary without changing the old selection', async () => {
  request.mockImplementation(async (method) => {
    if (method.endsWith('/list')) return {teams:[team],presets:[]};
    if (method.endsWith('/select')) throw Object.assign(new Error('当前记录保留'),{data:{reason:'team_task_boundary',canStartNewTask:true}});
    return {};
  });
  const view=mount();
  fireEvent.click(await screen.findByRole('button',{name:'选用团队 测试团队'}));
  const start=await screen.findByRole('button',{name:'使用所选配置开始新任务'});
  expect(getNextChatAgent()).toBeNull(); expect(view.props.onReturn).not.toHaveBeenCalled();
  fireEvent.click(start);
  expect(getNextChatAgent()).toEqual({kind:'team',id:team.id,revision:team.revision,collaboration:'workgroup'});
  expect(view.props.onSingleUse).toHaveBeenCalledOnce();
});

it('keeps a permitted new task action inside the team page until the user confirms', async () => {
  request.mockImplementation(async (method) => {
    if (method.endsWith('/list')) return { teams: [team], presets: [] };
    if (method.endsWith('/current')) return { selection: { revision: 0, profile: null, legacy: false } };
    if (method.endsWith('/select')) throw Object.assign(new Error('当前记录保留'), {
      data: { reason: 'team_task_boundary', canStartNewTask: true },
    });
    return {};
  });
  const view = mount();
  fireEvent.click(await screen.findByRole('button', { name: '查看团队 测试团队' }));
  const detail = within(await screen.findByRole('region', { name: '测试团队' }));
  const start = { name: '使用所选配置开始新任务' };
  fireEvent.click(detail.getByRole('button', { name: '选用团队' }));
  const offer = await detail.findByRole('button', start);
  await waitFor(() => expect(offer).toHaveFocus());
  expect(getNextChatAgent()).toBeNull();
  expect(view.props.onSingleUse).not.toHaveBeenCalled();
  fireEvent.keyDown(offer, { key: 'Escape' });
  expect(screen.getByRole('button', { name: '查看团队 测试团队' })).toHaveFocus();
  expect(screen.queryByRole('button', start)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '查看团队 测试团队' }));
  fireEvent.click(screen.getByRole('button', { name: '选用团队' }));
  fireEvent.click(await screen.findByRole('button', start));
  expect(getNextChatAgent()).toEqual({ kind: 'team', id: team.id, revision: 1, collaboration: 'workgroup' });
  expect(view.props.onSingleUse).toHaveBeenCalledOnce();
  expect(view.props.onReturn).not.toHaveBeenCalled();
});

it('keeps an unfinished team in its conversation without offering a new task', async () => {
  request.mockImplementation(async (method) => {
    if (method.endsWith('/list')) return { teams: [team], presets: [] };
    throw Object.assign(new Error('仍有任务未验收'), {
      data: { reason: 'team_task_boundary', canStartNewTask: false },
    });
  });
  const view = mount();
  fireEvent.click(await screen.findByRole('button', { name: '查看团队 测试团队' }));
  const detail = within(await screen.findByRole('region', { name: '测试团队' }));
  fireEvent.click(detail.getByRole('button', { name: '选用团队' }));
  expect(await detail.findByRole('alert')).toHaveTextContent('仍有任务未验收');
  expect(screen.queryByText('使用所选配置开始新任务')).not.toBeInTheDocument();
  expect(getNextChatAgent()).toBeNull();
  expect(view.props.onSingleUse).not.toHaveBeenCalled();
});

function memberRow(id: string) {
  return document.querySelectorAll<globalThis.HTMLDetailsElement>('details.draft-member')[id === 'main' ? 0 : 1];
}
function selectPosition(id: string) {
  const row = memberRow(id);
  if (!row.open) fireEvent.click(row.querySelector('summary')!);
}
function openMemberMenu() {
  fireEvent.click(screen.getAllByRole('button', { name: '查看成员 开发角色' })[1]);
  const trigger = screen.getByRole('button', { name: '开发角色 的更多操作' });
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
}

async function openEditor() {
  fireEvent.click(await screen.findByRole('button', { name: /^查看团队 / }));
  fireEvent.click(screen.getByRole('button', { name: '编辑团队' }));
}

it('keeps the source of same-name roles visible without changing editable member names', async () => {
  const mine = { ...role, id: 'my-role' };
  const preset = { key: 'developer', description: '', tags: [], profile: role };
  const saved = {
    ...team,
    members: [{ ...team.members[0], profile: mine, overrides: { name: '开发角色 2' } }],
  };
  request.mockResolvedValue({ teams: [saved], presets: [] });
  const { container } = mount(saved, undefined, [mine, role], [preset]);
  const card = await screen.findByRole('button', { name: '查看团队 测试团队' });
  expect(card).toHaveAccessibleDescription(/开发角色 · 默认.*开发角色 2 · 我的/);
  fireEvent.click(card);
  expect(screen.getByRole('button', { name: '查看成员 开发角色 · 默认' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '查看成员 开发角色 2 · 我的' }));
  expect(screen.getByRole('heading', { name: '开发角色 2 · 我的' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '查看成员 开发角色 2 · 我的' }));
  fireEvent.click(screen.getByRole('button', { name: '编辑团队' }));
  const previews = container.querySelectorAll('.studio-live-team li');
  for (const [i, id, suffix] of [[0, 'main', '默认'], [1, 'review', '我的']] as const) {
    const name = i === 0 ? '开发角色' : '开发角色 2';
    expect(memberRow(id).querySelector('summary')).toHaveTextContent(`${name} · ${suffix}`);
    expect(previews[i]).toHaveTextContent(`${name} · ${suffix}`);
    selectPosition(id);
    expect(screen.getByText(`来源智能体 开发角色 · ${suffix}`)).toBeVisible();
    expect(screen.getByRole('textbox', { name: '成员名称' })).toHaveValue(name);
  }
  fireEvent.change(screen.getByRole('textbox', { name: '成员名称' }), { target: { value: '值班开发' } });
  expect(previews[1]).toHaveTextContent('值班开发 · 我的');
  expect(screen.getByRole('textbox', { name: '成员名称' })).toHaveValue('值班开发');
});

it('links editor rows to the matching preview without changing the draft or adding cover controls', async () => {
  const { container } = mount();
  await openEditor();
  const rows = container.querySelectorAll('.draft-member > summary');
  const preview = container.querySelectorAll('.studio-live-team li');
  expect(rows.length).toBeGreaterThan(1);
  expect(preview).toHaveLength(rows.length);
  expect(container.querySelector('.studio-cover button')).toBeNull();
  const name = screen.getByRole('textbox', { name: '团队名称' });
  fireEvent.change(name, { target: { value: '预览中的团队' } });
  fireEvent.pointerEnter(rows[1]);
  expect(preview[1]).toHaveAttribute('data-highlighted');
  expect(preview[0]).not.toHaveAttribute('data-highlighted');
  fireEvent.pointerLeave(rows[1]);
  expect(preview[1]).not.toHaveAttribute('data-highlighted');
  expect(rows[1]).toHaveAttribute('aria-expanded', 'false');
  expect(name).toHaveValue('预览中的团队');
  expect(request.mock.calls.every(([method]) => method.endsWith('/list'))).toBe(true);
});

it('shows a scope widening and explicit inference opt-in even when all role lists are unchanged', () => {
  const old = { ...role, capabilities: undefined };
  render(
    <AgentRoleRevisionReview
      adopted={old}
      latest={{ ...old, revision: 2, capabilities: 'inherit', inference: {} }}
      busy={false}
      onAdopt={vi.fn()}
    />
  );
  fireEvent.click(screen.getByText('查看版本 1 → 2 的变更'));
  const comparison = screen.getByRole('region', { name: '角色版本差异 开发角色' });
  expect(comparison).toHaveTextContent('仅所选范围');
  expect(comparison).toHaveTextContent('跟随上级智能体');
  expect(comparison).toHaveTextContent('未启用独立设置');
  expect(comparison).toHaveTextContent('已启用独立设置');
  expect(comparison).not.toHaveTextContent('可见配置没有变化');
});

it('reviews a role revision before adopting it and preserves this position’s overrides until the team is saved', async () => {
  const latest = {
    ...role,
    revision: 2,
    prompt: '新版公共指令',
    skills: ['new-skill'],
    inference: { model: { providerId: 'provider', modelId: 'new-model' } },
  };
  const value = {
    ...team,
    main: {
      ...team.main,
      overrides: { prompt: '本队固定指令', inference: { thinkingEffort: 'low' as const } },
    },
  };
  request.mockImplementation(async (method) =>
    method.endsWith('/list')
      ? { teams: [value], presets: [] }
      : { teams: [{ ...value, revision: 2 }] }
  );
  mount(value, undefined, [latest]);
  await openEditor();
  selectPosition('main');
  const main = screen.getByRole('region', { name: '编辑负责人 开发角色' });
  expect(within(main).queryByRole('button', { name: '来源与版本' })).toBeNull();
  expect(
    within(main).getByRole('button', { name: '采用版本 2' }).closest('details')
  ).not.toHaveAttribute('open');
  fireEvent.click(within(main).getByText('查看版本 1 → 2 的变更'));
  const comparison = within(main).getByRole('region', { name: '角色版本差异 开发角色' });
  expect(comparison).toHaveTextContent(role.prompt);
  expect(comparison).toHaveTextContent(latest.prompt);
  expect(comparison).toHaveTextContent('provider / new-model');
  expect(comparison).toHaveTextContent('new-skill');
  expect(comparison).toHaveTextContent('本队设置会保留');
  expect(request.mock.calls.some(([method]) => method.endsWith('/save-batch'))).toBe(false);
  fireEvent.click(within(comparison).getByRole('button', { name: '采用版本 2' }));
  expect(within(main).queryByText('查看版本 1 → 2 的变更')).toBeNull();
  expect(request.mock.calls.some(([method]) => method.endsWith('/save-batch'))).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  await waitFor(() =>
    expect(request.mock.calls.some(([method]) => method.endsWith('/save-batch'))).toBe(true)
  );
  const saved = request.mock.calls.find(([method]) => method.endsWith('/save-batch'))![1].teams[0];
  expect(saved.main.role).toEqual({ id: role.id, revision: 2 });
  expect(saved.main.overrides).toEqual(value.main.overrides);
  expect(saved.members[0].role).toEqual({ id: role.id, revision: 1 });
});

it('keeps browsing read-only and restores focus to the same filtered team after editing', async () => {
  mount();
  const viewButton = await screen.findByRole('button', { name: /^查看团队 / });
  fireEvent.change(screen.getByRole('searchbox', { name: '搜索团队' }), {
    target: { value: '测试' },
  });
  fireEvent.click(viewButton);
  expect(screen.getByRole('heading', { name: '测试团队' })).toHaveFocus();
  fireEvent.click(screen.getByRole('button', { name: '编辑团队' }));
  await waitFor(() => expect(screen.getByRole('heading', { name: '编辑团队' })).toHaveFocus());
  fireEvent.click(screen.getByRole('button', { name: '取消' }));
  fireEvent.click(screen.getByRole('button', { name: '返回团队列表' }));
  await waitFor(() => expect(screen.getByRole('button', { name: /^查看团队 / })).toHaveFocus());
  expect(screen.getByRole('searchbox', { name: '搜索团队' })).toHaveValue('测试');
  expect(request.mock.calls.some(([method]) => /save-batch|\/select|\/position/.test(method))).toBe(
    false
  );
});

it('preserves a model override only when reselecting the same position in a draft', async () => {
  const choice = { kind: 'team' as const, id: team.id, revision: team.revision, slotId: 'review',
    mainOverride: { thinkingEffort: 'none' as const } };
  setNextChatAgent(choice);
  const view = mount(team, null);
  fireEvent.click(await screen.findByRole('button', { name: /^查看团队 / }));
  openMemberMenu();
  fireEvent.click(screen.getByRole('menuitem', { name: '单独使用' }));
  await waitFor(() => expect(view.props.onSingleUse).toHaveBeenCalledOnce());
  expect(getNextChatAgent()).toEqual(choice);
});

it('opens a team member in a new chat without changing the source conversation', async () => {
  const view = mount();
  view.props.onSingleUse.mockImplementation(() => view.rerender(<button>新任务</button>));
  fireEvent.click(await screen.findByRole('button', { name: /^查看团队 / }));
  openMemberMenu();
  fireEvent.click(screen.getByRole('menuitem', { name: '单独使用' }));
  await waitFor(() => expect(view.props.onSingleUse).toHaveBeenCalledOnce());
  await waitFor(() => expect(document.body.style.pointerEvents).not.toBe('none'));
  expect(getNextChatAgent()).toEqual({ kind: 'team', id: team.id, revision: 1, slotId: 'review' });
  expect(
    request.mock.calls.some(([method]) => method.endsWith('/select') || method === 'session/new')
  ).toBe(false);
  expect(view.props.onReturn).not.toHaveBeenCalled();
});

it('shows the effective member settings read-only and edits that same team position', async () => {
  const value: AgentTeam = {
    ...team,
    members: [
      {
        ...team.members[0],
        overrides: {
          name: '本队审查员',
          prompt: '只报告有证据的问题。',
          inference: {
            model: { providerId: 'provider-a', modelId: 'review-model' },
            thinkingEffort: 'high',
          },
          capabilityModes: { skills: 'selected', tools: 'selected', mcpServers: 'selected' },
          skills: [],
          tools: [],
          mcpServers: [],
        },
      },
    ],
  };
  request.mockResolvedValue({ teams: [value], presets: [] });
  mount(value);
  fireEvent.click(await screen.findByRole('button', { name: /^查看团队 / }));
  fireEvent.click(screen.getByRole('button', { name: '查看成员 本队审查员' }));
  expect(screen.getByRole('heading', { name: '本队审查员' })).toBeVisible();
  expect(screen.getByText('只报告有证据的问题。')).toBeVisible();
  expect(screen.getByText('模型', { selector: 'dt' })).toBeVisible();
  expect(screen.getByText('思考', { selector: 'dt' })).toBeVisible();
  expect(screen.queryByText('来源与版本')).toBeNull();
  expect(screen.getByText('review-model')).toBeVisible();
  expect(screen.getByText('review-model').closest('details')).toBeNull();
  expect(screen.getByText('高')).toBeVisible();
  expect(screen.getByText('不使用', { selector: 'summary > span' })).toBeVisible();
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  expect(request.mock.calls.every(([method]) => method.endsWith('/list'))).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: '编辑成员' }));
  expect(memberRow('review').open).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: '成员设置' }));
  expect(screen.getByRole('textbox', { name: '成员指令' })).toHaveValue('只报告有证据的问题。');
  fireEvent.change(screen.getByRole('textbox', { name: '成员指令' }), {
    target: { value: '保留的成员草稿' },
  });
  fireEvent.click(screen.getByRole('button', { name: '确定' }));
  selectPosition('main');
  fireEvent.click(screen.getByRole('button', { name: '本队审查员' }));
  expect(screen.getByRole('heading', { name: '本队审查员' })).toBeVisible();
  expect(screen.getByText('当前显示已保存的设置，未保存的草稿已保留。')).toBeVisible();
  expect(screen.getByText('只报告有证据的问题。')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '继续编辑' }));
  fireEvent.click(screen.getByRole('button', { name: '成员设置' }));
  expect(screen.getByRole('textbox', { name: '成员指令' })).toHaveValue('保留的成员草稿');
});

it('hides the details while its route is inactive and preserves the selected member', async () => {
  const view = mount();
  fireEvent.click(await screen.findByRole('button', { name: /^查看团队 / }));
  fireEvent.click(screen.getAllByRole('button', { name: '查看成员 开发角色' })[1]);
  view.rerender(<AgentTeams {...view.props} active={false} />);
  expect(screen.queryByRole('heading', { name: '开发角色' })).toBeNull();
  view.rerender(<AgentTeams {...view.props} active />);
  expect(screen.getByRole('heading', { name: '开发角色' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '编辑成员' }));
  expect(memberRow('review').open).toBe(true);
  expect(request.mock.calls.every(([method]) => method.endsWith('/list'))).toBe(true);
});

it('shows an explicit empty MCP allowlist instead of summarizing it as inherited access', async () => {
  const value: AgentTeam = { ...team, main: { ...team.main, overrides: { mcpTools: [] } } };
  request.mockResolvedValue({ teams: [value], presets: [] });
  mount(value);
  fireEvent.click(await screen.findByRole('button', { name: /^查看团队 / }));
  fireEvent.click(screen.getAllByRole('button', { name: '查看成员 开发角色' })[0]);
  const title = screen.getByText('技能与工具', { selector: 'summary > span' });
  const details = title.closest('details')!;
  expect(within(title.parentElement!).queryByText('跟随当前对话')).not.toBeInTheDocument();
  fireEvent.click(title);
  expect(within(details).getByText('MCP 工具')).toBeVisible();
  expect(within(details).getByText('不使用')).toBeVisible();
});

it('preserves the deletion revision and reports a conflict inside its confirmation dialog', async () => {
  request.mockImplementation(async (method) => {
    if (method.endsWith('/list')) return { teams: [team], presets: [] };
    if (method.endsWith('/delete')) throw new Error('Team changed; refresh before deleting');
    return {};
  });
  mount();
  fireEvent.click(await screen.findByRole('button', { name: /^查看团队 / }));
  const more = await screen.findByRole('button', { name: '测试团队 的更多操作' });
  fireEvent.pointerDown(more, { button: 0, ctrlKey: false });
  fireEvent.click(screen.getByRole('menuitem', { name: '删除团队' }));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '删除团队' }));
  expect(await within(screen.getByRole('dialog')).findByRole('alert')).toHaveTextContent(
    'Team changed; refresh before deleting'
  );
  expect(request.mock.calls.find(([method]) => method.endsWith('/delete'))![1]).toEqual({
    id: team.id,
    expectedRevision: team.revision,
  });
  expect(request.mock.calls.filter(([method]) => method.endsWith('/delete'))).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: '取消' }));
  await waitFor(() => expect(screen.getByRole('heading', { name: '测试团队' })).toHaveFocus());
});

it('closes an untouched preset without asking to discard a generated copy', async () => {
  request.mockResolvedValue({ teams: [], presets: [team] });
  mount();
  fireEvent.click(await screen.findByRole('button', { name: /^查看团队 / }));
  fireEvent.click(screen.getByRole('button', { name: '自定义' }));
  selectPosition('main');
  fireEvent.click(screen.getByRole('button', { name: '取消' }));
  expect(screen.queryByText('放弃未保存的修改？')).toBeNull();
  expect(screen.getByRole('region', { name: '团队详情 测试团队' })).toBeVisible();
  expect(screen.getByRole('button', { name: '自定义' })).toBeVisible();
  expect(request.mock.calls.every(([method]) => method.endsWith('/list'))).toBe(true);
});

it('shows the confirmed saved copy instead of returning to its source preset', async () => {
  request.mockImplementation(async (method, payload) =>
    method.endsWith('/list')
      ? { teams: [], presets: [team] }
      : { teams: [{ ...team, id: payload.teams[0].id, name: payload.teams[0].name }] }
  );
  const view = mount();
  fireEvent.click(await screen.findByRole('button', { name: /^查看团队 / }));
  fireEvent.click(screen.getByRole('button', { name: '自定义' }));
  expect(screen.getByRole('textbox', { name: '团队名称' })).toHaveValue(team.name);
  fireEvent.change(screen.getByRole('textbox', { name: '团队名称' }), {
    target: { value: '已保存的副本' },
  });
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  expect(await screen.findByRole('region', { name: '团队详情 已保存的副本' })).toBeVisible();
  expect(screen.getByRole('button', { name: '编辑团队' })).toBeEnabled();
  expect(request.mock.calls.filter(([method]) => method.endsWith('/save-batch'))).toHaveLength(1);
  expect(
    request.mock.calls.some(([method]) => method.endsWith('/select') || method === 'session/new')
  ).toBe(false);
  expect(view.props.onReturn).not.toHaveBeenCalled();
});

it('selects the team for an example draft without creating or submitting a conversation', async () => {
  const value = { ...team, examples: ['核对当前项目的边界。', '检查构建', '分析依赖'] };
  request.mockResolvedValue({ teams: [value], presets: [] });
  const view = mount(value, null);
  fireEvent.click(await screen.findByRole('button', { name: /^查看团队 / }));
  fireEvent.click(screen.getByRole('button', { name: '再看 1 条示例' }));
  expect(screen.getByText('分析依赖')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '收起示例' }));
  expect(screen.queryByText('分析依赖')).toBeNull();
  expect(view.props.onReturn).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '选用团队并填入示例：核对当前项目的边界。' }));
  await waitFor(() => expect(view.props.onSingleUse).toHaveBeenCalledWith(value.examples[0]));
  expect(getNextChatAgent()).toEqual({ kind: 'team', id: team.id, revision: 1, collaboration: 'workgroup' });
  expect(request.mock.calls.every(([method]) => method.endsWith('/list'))).toBe(true);
});

it('opens an example in a fresh chat without changing the source selection', async () => {
  const value = { ...team, examples: ['核对项目'] };
  request.mockResolvedValue({ teams: [value], presets: [] });
  const view = mount(value);
  fireEvent.click(await screen.findByRole('button', { name: /^查看团队 / }));
  fireEvent.click(screen.getByText(value.examples[0]));
  await waitFor(() => expect(view.props.onSingleUse).toHaveBeenCalledWith(value.examples[0]));
  expect(view.props.onReturn).not.toHaveBeenCalled();
  expect(getNextChatAgent()).toEqual({ kind: 'team', id: team.id, revision: 1, collaboration: 'workgroup' });
  expect(request.mock.calls.every(([method]) => method.endsWith('/list'))).toBe(true);
});

it('does not open a late member copy after leaving its team detail', async () => {
  let finish!: (value: { profile: AgentProfile }) => void;
  request.mockImplementation(async (method) =>
    method.endsWith('/list')
      ? { teams: [team], presets: [] }
      : new Promise((resolve) => {
          finish = resolve;
        })
  );
  const view = mount();
  fireEvent.click(await screen.findByRole('button', { name: /^查看团队 / }));
  openMemberMenu();
  fireEvent.click(screen.getByRole('menuitem', { name: '另存为智能体' }));
  await waitFor(() => expect(finish).toBeTypeOf('function'));
  fireEvent.click(screen.getByRole('button', { name: '测试团队' }));
  fireEvent.click(screen.getByRole('button', { name: '返回团队列表' }));
  finish({ profile: role });
  await waitFor(() => expect(screen.queryByText('正在处理…')).not.toBeInTheDocument());
  expect(view.props.onCopyRole).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: /^查看团队 / })).toBeVisible();
});

it('keeps a confirmed selection but does not redirect a different team view when its reply arrives', async () => {
  let finish!: (value: {
    selection: { revision: number; profile: AgentProfile; legacy: boolean };
  }) => void;
  request.mockImplementation(async (method) =>
    method.endsWith('/list')
      ? { teams: [team], presets: [] }
      : new Promise((resolve) => {
          finish = resolve;
        })
  );
  const view = mount();
  fireEvent.click(await screen.findByRole('button', { name: '选用团队 测试团队' }));
  await waitFor(() => expect(finish).toBeTypeOf('function'));
  fireEvent.click(screen.getByRole('button', { name: /^查看团队 / }));
  finish({ selection: { revision: 1, profile: role, legacy: false } });
  await waitFor(() => expect(screen.queryByText('正在处理…')).not.toBeInTheDocument());
  expect(view.props.onReturn).not.toHaveBeenCalled();
  expect(request.mock.calls.filter(([method]) => method.endsWith('/select'))).toHaveLength(1);
  expect(screen.getByRole('region', { name: '团队详情 测试团队' })).toBeVisible();
});

it('changes only the edited inference field without showing reset links', async () => {
  const value: AgentTeam = {
    ...team,
    main: {
      ...team.main,
      profile: {
        ...role,
        inference: {
          model: { providerId: 'provider-a', modelId: 'model-a' },
          thinkingEffort: 'high',
        },
      },
    },
  };
  request.mockImplementation(async (method) =>
    method.endsWith('/list')
      ? { teams: [value], presets: [] }
      : { teams: [{ ...value, revision: 2 }] }
  );
  mount(value);
  await openEditor();
  selectPosition('main');
  expect(screen.queryByRole('button', { name: '来源与版本' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '成员设置' }));
  fireEvent.click(screen.getByText('模型与思考', { selector: 'summary span' }));
  const effort = await screen.findByRole('combobox', { name: '思考强度' });
  fireEvent.keyDown(effort, {key:'ArrowDown'});
  await screen.findByRole('option', { name: '低' });
  fireEvent.keyDown(effort, {key:'Escape'});
  await waitFor(() => expect(effort).toHaveAttribute('aria-expanded', 'false'));
  expect(screen.getByRole('button', { name: '确定' })).toBeVisible();
  fireEvent.keyDown(effort, {key:'ArrowDown'});
  fireEvent.click(await screen.findByRole('option',{name:'低'}));
  expect(screen.queryByText('本队已修改')).toBeNull();
  expect(screen.queryByText('恢复模型与思考')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '确定' }));
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  await waitFor(() =>
    expect(request.mock.calls.some(([method]) => method.endsWith('/save-batch'))).toBe(true)
  );
  const payload = request.mock.calls.find(([method]) => method.endsWith('/save-batch'))![1];
  expect(payload.teams[0].main.overrides).toEqual({ inference: { thinkingEffort: 'low' } });
  expect(payload.teams[0].main.role).toEqual({ id: role.id, revision: 1 });
});

it('retries an unknown save acknowledgement with the original payload even after the editor remounts', async () => {
  let first: unknown;
  request.mockImplementation(async (method, payload) => {
    if (method.endsWith('/list')) return { teams: [team], presets: [] };
    if (method.endsWith('/save-batch')) {
      if (!first) {
        first = structuredClone(payload);
        throw Error('Connection closed before acknowledgement');
      }
      expect(payload).toEqual(first);
      return { teams: [{ ...team, name: '已修改', revision: 2 }] };
    }
    return {};
  });
  const view = mount();
  await openEditor();
  fireEvent.change(screen.getByRole('textbox', { name: '团队名称' }), {
    target: { value: '已修改' },
  });
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  expect(await screen.findByRole('button', { name: '重试同一保存' })).toBeEnabled();
  expect(screen.getByRole('textbox', { name: '团队名称' })).toBeDisabled();
  view.unmount();
  view.remount();
  fireEvent.click(await screen.findByRole('button', { name: '重试同一保存' }));
  await screen.findByText('团队已保存，可在聊天中选用。');
  expect(request.mock.calls.filter(([method]) => method.endsWith('/save-batch'))).toHaveLength(2);
});

it('retries applying a confirmed save without creating a second team revision', async () => {
  let selections = 0;
  request.mockImplementation(async (method) => {
    if (method.endsWith('/list')) return { teams: [team], presets: [] };
    if (method.endsWith('/save-batch')) return { teams: [{ ...team, revision: 2 }] };
    if (method === '_codebuddy/agents/current')
      return { selection: { revision: 1, profile: role, legacy: false } };
    if (method.endsWith('/select')) {
      if (++selections === 1) throw Error('Selection unavailable');
      return { selection: { revision: 1, profile: role, legacy: false } };
    }
    return {};
  });
  const view = mount();
  await openEditor();
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  await screen.findByText('团队已保存，可在聊天中选用。');
  expect(selections).toBe(0);
  fireEvent.click(screen.getByRole('button', { name: '选用团队' }));
  await screen.findByText('Selection unavailable');
  fireEvent.click(screen.getByRole('button', { name: '选用团队' }));
  await waitFor(() => expect(view.props.onReturn).toHaveBeenCalledOnce());
  expect(request.mock.calls.filter(([method]) => method.endsWith('/save-batch'))).toHaveLength(1);
  expect(selections).toBe(2);
  expect(
    request.mock.calls.filter(([method]) => method.endsWith('/select'))[1][1].expectedRevision
  ).toBe(1);
});

it('settles a successful save that arrives after navigation without resubmitting its stale revision', async () => {
  let finish!: (value: { teams: AgentTeam[] }) => void;
  request.mockImplementation(async (method) =>
    method.endsWith('/list')
      ? { teams: [team], presets: [] }
      : new Promise((resolve) => {
          finish = resolve;
        })
  );
  const view = mount();
  await openEditor();
  fireEvent.change(screen.getByRole('textbox', { name: '团队名称' }), {
    target: { value: '已确认的团队' },
  });
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  await waitFor(() => expect(finish).toBeTypeOf('function'));
  view.unmount();
  finish({ teams: [{ ...team, revision: 2, name: '已确认的团队' }] });
  await Promise.resolve();
  await Promise.resolve();
  view.remount();
  await waitFor(() => expect(screen.getByRole('button', { name: '保存' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  await screen.findByText('团队已保存，可在聊天中选用。');
  expect(request.mock.calls.filter(([method]) => method.endsWith('/save-batch'))).toHaveLength(1);
});

it('preserves existing capability modes when editing member instructions', async () => {
  const value = {
    ...team,
    main: {
      ...team.main,
      overrides: { capabilityModes: { skills: 'selected' as const, tools: 'selected' as const } },
    },
  };
  request.mockImplementation(async (method) =>
    method.endsWith('/list')
      ? { teams: [value], presets: [] }
      : { teams: [{ ...value, revision: 2 }] }
  );
  mount(value);
  await openEditor();
  selectPosition('main');
  expect(screen.queryByRole('button', { name: '来源与版本' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '成员设置' }));
  expect(screen.queryByText('恢复技能')).toBeNull();
  fireEvent.change(within(screen.getByRole('dialog', { name: '成员设置' })).getByRole('textbox'), {
    target: { value: '独立复核结果' },
  });
  fireEvent.click(screen.getByRole('button', { name: '确定' }));
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  await waitFor(() =>
    expect(request.mock.calls.some(([method]) => method.endsWith('/save-batch'))).toBe(true)
  );
  const payload = request.mock.calls.find(([method]) => method.endsWith('/save-batch'))![1];
  expect(payload.teams[0].main.overrides).toEqual({
    ...value.main.overrides,
    prompt: '独立复核结果',
  });
});
it('keeps independent edits while switching members and saves the whole team without selecting it', async () => {
  request.mockImplementation(async (method) =>
    method.endsWith('/list')
      ? { teams: [team], presets: [] }
      : { teams: [{ ...team, revision: 2 }] }
  );
  const view = mount();
  await openEditor();
  selectPosition('main');
  fireEvent.change(screen.getByRole('textbox', { name: '成员名称' }), {
    target: { value: '本队负责人' },
  });
  selectPosition('review');
  fireEvent.click(screen.getByRole('button', { name: '成员设置' }));
  expect(screen.getAllByRole('textbox', { name: '成员指令' })).toHaveLength(1);
  fireEvent.change(screen.getByRole('textbox', { name: '成员指令' }), {
    target: { value: '只读核对证据' },
  });
  fireEvent.click(screen.getByRole('button', { name: '确定' }));
  selectPosition('main');
  expect(screen.getByRole('textbox', { name: '成员名称' })).toHaveValue('本队负责人');
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  await screen.findByText('团队已保存，可在聊天中选用。');
  const saved = request.mock.calls.find(([method]) => method.endsWith('/save-batch'))![1].teams[0];
  expect(saved.main.overrides).toEqual({ name: '本队负责人' });
  expect(saved.members[0].overrides).toEqual({ prompt: '只读核对证据' });
  expect(saved.main.role).toEqual(saved.members[0].role);
  expect(request.mock.calls.some(([method]) => method.endsWith('/select'))).toBe(false);
  expect(view.props.onReturn).not.toHaveBeenCalled();
});

it('prevents a blank member prompt from reaching the team draft', async () => {
  mount();
  await openEditor();
  selectPosition('main');
  fireEvent.click(screen.getByRole('button', { name: '成员设置' }));
  fireEvent.change(screen.getByLabelText('成员指令'), { target: { value: '  ' } });
  expect(screen.getByRole('button', {name:'确定'})).toBeDisabled();
  fireEvent.keyDown(screen.getByLabelText('成员指令'), { key: 'Escape' });
  fireEvent.click(screen.getByRole('button', { name: '继续编辑' }));
  expect(screen.getByLabelText('成员指令')).toHaveValue('  ');
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button',{name:'取消'}));
  fireEvent.click(screen.getByRole('button', { name: '放弃修改' }));
  fireEvent.click(screen.getByRole('button', { name: '成员设置' }));
  expect(screen.getByLabelText('成员指令')).toHaveValue(role.prompt);
  expect(request.mock.calls.every(([method]) => method.endsWith('/list'))).toBe(true);
});

it('keeps a draft on return and only discards it after explicit confirmation', async () => {
  mount();
  await openEditor();
  fireEvent.change(screen.getByRole('textbox', { name: '团队名称' }), {
    target: { value: '未保存团队' },
  });
  selectPosition('review');
  fireEvent.keyDown(document.body, { key: 'Escape' });
  fireEvent.click(screen.getByRole('button', { name: '继续编辑' }));
  fireEvent.click(screen.getByRole('button', { name: '返回团队详情' }));
  expect(screen.getByRole('region', { name: '团队详情 测试团队' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '返回团队列表' }));
  expect(screen.queryByText(/本窗口还有一份团队草稿/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '继续编辑' }));
  expect(screen.getByRole('textbox', { name: '团队名称' })).toHaveValue('未保存团队');
  fireEvent.click(screen.getByRole('button', { name: '取消' }));
  const modal = screen.getByRole('dialog');
  fireEvent.click(within(modal).getByRole('button', { name: '继续编辑' }));
  expect(screen.getByRole('textbox', { name: '团队名称' })).toHaveValue('未保存团队');
  fireEvent.click(screen.getByRole('button', { name: '取消' }));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '放弃修改' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  await openEditor();
  expect(screen.getByRole('textbox', { name: '团队名称' })).toHaveValue('测试团队');
  expect(request.mock.calls.every(([method]) => method.endsWith('/list'))).toBe(true);
});

it('marks existing roles and gives reused members distinct names and avatars without changing the source', async () => {
  const view = mount();
  view.props.avatars.push('🤖', '🎨');
  view.rerender(<AgentTeams {...view.props} />);
  fireEvent.click(await screen.findByRole('button', { name: '创建团队' }));
  fireEvent.click(screen.getByRole('button', { name: '选择 开发角色' }));
  for (const [index, avatar] of ['🤖', '🎨'].entries()) {
    fireEvent.click(screen.getAllByRole('button', { name: '添加成员' })[0]);
    expect(screen.getByText('已在团队，可再次添加')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: '选择 开发角色' }));
    expect(screen.getByDisplayValue(`开发角色 ${index + 2}`)).toBeVisible();
    expect(screen.getAllByText(avatar).length).toBeGreaterThan(0);
  }
  expect(role.name).toBe('开发角色');
  expect(role.avatar).toBe('app-logo');
});

it('requires choosing a lead and does not create or save a team when the picker is dismissed', async () => {
  mount();
  const create = await screen.findByRole('button', { name: '创建团队' });
  create.focus();
  fireEvent.click(create);
  expect(screen.getByRole('dialog', { name: '选择负责人' })).toBeVisible();
  expect(screen.queryByRole('textbox', { name: '团队名称' })).not.toBeInTheDocument();
  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape', code: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  await waitFor(() => expect(screen.getByRole('button', { name: '创建团队' })).toHaveFocus());
  expect(request.mock.calls.every(([method]) => method.endsWith('/list'))).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: '创建团队' }));
  fireEvent.click(screen.getByRole('button', { name: '选择 开发角色' }));
  expect(screen.getByRole('textbox', { name: '团队名称' })).toHaveValue('');
  selectPosition('main');
  fireEvent.click(screen.getByRole('button', { name: '成员设置' }));
  expect(screen.getByRole('textbox', { name: '成员指令' })).toHaveValue(role.prompt);
});

it('retains local overrides until replacing a source role is explicitly confirmed', async () => {
  const other = { ...role, id: 'other', name: '其他角色', prompt: '其他指令' };
  const value = { ...team, main: { ...team.main, overrides: { name: '本队角色' } } };
  let saved: AgentTeam = value;
  request.mockImplementation(async (method, input) => {
    if (method.endsWith('/list')) return { teams: [saved], presets: [] };
    if (!method.endsWith('/save-batch')) throw new Error(method);
    const main = input.teams[0].main;
    const profile = [role, other].find(item => item.id === main.role.id)!;
    saved = { ...value, revision: 2, main: { ...main, profile } };
    return { teams: [saved] };
  });
  const view = mount(value, undefined, [role, other]);
  await openEditor();
  selectPosition('main');
  expect(screen.queryByRole('button', { name: '来源与版本' })).toBeNull();
  const source = screen.getByRole('combobox', { name: '来源智能体' });
  fireEvent.keyDown(source, {key:'ArrowDown'});
  fireEvent.click(await screen.findByRole('option',{name:other.name}));
  const confirm = await screen.findByRole('dialog', { name: '更换角色' });
  expect(confirm).toHaveTextContent(other.name);
  fireEvent.click(within(confirm).getByRole('button', { name: '取消' }));
  await waitFor(() => expect(source).toHaveFocus());
  expect(screen.getByRole('textbox', { name: '成员名称' })).toHaveValue('本队角色');
  expect(screen.getByText('来源智能体 ' + role.name)).toBeVisible();
  fireEvent.keyDown(source, {key:'ArrowDown'});
  fireEvent.click(await screen.findByRole('option',{name:other.name}));
  fireEvent.click(
    within(await screen.findByRole('dialog', { name: '更换角色' })).getByRole('button', {
      name: '更换角色',
    })
  );
  expect(await screen.findByRole('textbox', { name: '成员名称' })).toHaveValue(other.name);
  selectPosition('review');
  expect(screen.getByRole('textbox', { name: '成员名称' })).toHaveValue(role.name);
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  await waitFor(() => expect(saved.main).toMatchObject({ profile: other, overrides: {}, duty: team.main.duty }));
  view.unmount();
  view.remount();
  await openEditor();
  selectPosition('main');
  expect(screen.getByRole('textbox', { name: '成员名称' })).toHaveValue(other.name);
});

it('labels changed content as a new save after a confirmed save failed to select', async () => {
  request.mockImplementation(async (method) =>
    method.endsWith('/list')
      ? { teams: [team], presets: [] }
      : method.endsWith('/save-batch')
        ? { teams: [{ ...team, revision: 2 }] }
        : Promise.reject(Error('Selection unavailable'))
  );
  mount();
  await openEditor();
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  await screen.findByText('团队已保存，可在聊天中选用。');
  fireEvent.click(screen.getByRole('button', { name: '选用团队' }));
  await screen.findByText('Selection unavailable');
  fireEvent.click(screen.getByRole('button', { name: '编辑团队' }));
  fireEvent.change(screen.getByRole('textbox', { name: '团队名称' }), {
    target: { value: '修改后的团队' },
  });
  expect(screen.getByRole('button', { name: '保存' })).toBeEnabled();
  expect(screen.queryByRole('button', { name: '重试选用' })).not.toBeInTheDocument();
});
