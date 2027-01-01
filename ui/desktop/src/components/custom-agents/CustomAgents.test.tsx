import type { ReactElement } from 'react';
import { mockAgentRecoveryStorage } from '../../test/agentRecoveryStorage';
import { IntlProvider } from 'react-intl';
import zh from '../../i18n/messages/zh-CN.json';
import de from '../../i18n/messages/de.json';
import { AppEvents } from '../../constants/events';
import { act, fireEvent, render as baseRender, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import { CustomAgents } from './CustomAgents';
import { getNextChatAgent, setNextChatAgent } from '../../utils/nextChatAgent';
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
const { request, navigate, route } = vi.hoisted(() => ({
  request: vi.fn(),
  navigate: vi.fn(),
  route: { pathname: '/codepro/custom-agents', search: '', state: null as unknown },
}));
vi.mock('../../acp/acpConnection', () => ({
  getAcpControlClient: async () => ({ extMethod: request }),
  getAcpClient: async () => ({ goose: { providersList_unstable: async () => ({ entries: [] }) } }),
}));
vi.mock('react-router-dom', () => ({ useNavigate: () => navigate, useLocation: () => route }));
const { startAgentSession } = vi.hoisted(() => ({ startAgentSession: vi.fn() }));
vi.mock('../../codepro/startCodeProSession', () => ({ startCodeProSession: startAgentSession }));
vi.mock('../SessionPermissionSummary', () => ({ useInitialPermissionPreset: () => ['workspace-write'] }));
const profile = {
  id: 'saved',
  revision: 1,
  name: '写作搭档',
  avatar: '📚',
  prompt: '简明、严谨。',
  skills: ['writing'],
  tools: ['read'],
  mcpServers: ['research'],
};
const catalog = {
  skills: [{ name: 'writing', roleOnly: true }],
  tools: [{ name: 'read' }, { name: 'write' }],
  mcpServers: [{ name: 'research' }],
};
const preset = {
  key: 'frontend-developer',
  description: '实现页面与组件。',
  tags: ['组件开发', '交互实现'],
  profile: {
    id: 'builtin-frontend',
    revision: 1,
    name: '前端开发工程师',
    avatar: '🦊',
    prompt: '按项目规范实现界面。',
    capabilities: 'inherit',
    skills: ['codebuddy-frontend-design'],
    tools: [],
    mcpServers: [],
  },
};
async function openAgentMenu(name: string) {
  fireEvent.click(await screen.findByRole('button', { name: `查看智能体 ${name}` }));
  fireEvent.pointerDown(await screen.findByRole('button', { name: `${name} 的更多操作` }), {
    button: 0,
    ctrlKey: false,
  });
}
beforeEach(() => {
  mockAgentRecoveryStorage();
  navigate.mockReset();
  request.mockReset();
  route.pathname = '/codepro/custom-agents';
  route.search = '';
  route.state = null;
  setNextChatAgent(null);
  request.mockImplementation(async (method: string) =>
    method.endsWith('/list')
      ? { profiles: [], avatars: ['🤖', '📚'] }
      : method.endsWith('/catalog')
        ? catalog
        : {}
  );
});
async function openEditableCopy() {
  const original = { ...profile, name: '原始角色', avatar: 'app-logo', skills: [], tools: [], mcpServers: [], capabilities: 'inherit' };
  request.mockResolvedValueOnce({ profiles: [original], avatars: ['🤖', '📚'] });
  render(<CustomAgents />);
  await openAgentMenu('原始角色');
  fireEvent.click(await screen.findByRole('menuitem', { name: '复制智能体' }));
  await screen.findByLabelText('名称');
}
it('distinguishes namesakes in the directory and opens the original identities', async () => {
  const personal = { ...profile, name: preset.profile.name };
  request.mockImplementation(async (method: string) =>
    method.endsWith('/list') ? { profiles: [personal], avatars: ['🤖'] }
      : method.endsWith('/catalog') ? { ...catalog, presets: [preset] } : {}
  );
  render(<CustomAgents />);
  const mine = await screen.findByRole('button', { name: '查看智能体 前端开发工程师 · 我的' });
  expect(screen.getByRole('button', { name: '查看智能体 前端开发工程师 · 默认' })).toBeVisible();
  fireEvent.click(mine);
  expect(await screen.findByRole('heading', { name: personal.name })).toBeVisible();
  expect(screen.getByRole('button', { name: '查看智能体 前端开发工程师 · 默认' })).toBeVisible();
});

it('filters only templates by category, combines search and allows clearing a zero-match category', async () => {
  const meeting = {
    ...preset, key: 'meeting-notes-specialist', tags: ['决议'],
    profile: { ...preset.profile, name: '会议纪要助手', id: 'builtin-notes' },
  };
  const design = { ...preset, key: 'ui-designer', profile: { ...preset.profile, id: 'builtin-design', name: '设计师' } };
  request.mockImplementation(async (method: string) =>
    method.endsWith('/list') ? { profiles: [profile], avatars: ['🤖'] }
      : method.endsWith('/catalog') ? { ...catalog, presets: [preset, meeting, design] } : {}
  );
  render(<CustomAgents />);
  const group = within(await screen.findByRole('group', { name: '模板分类' }));
  expect(screen.getByRole('heading', { name: '从任务开始' })).toBeVisible();
  const development = group.getByRole('button', { name: '软件开发' });
  fireEvent.click(development);
  expect(development).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('heading', { name: '写作搭档' })).toBeVisible();
  expect(screen.queryByRole('heading', { name: '会议纪要助手' })).toBeNull();
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: '决议' } });
  expect(screen.queryByRole('heading', { name: '从任务开始' })).toBeNull();
  expect(screen.queryAllByRole('article')).toHaveLength(0);
  fireEvent.click(group.getByRole('button', { name: '全部' }));
  expect(screen.getByRole('heading', { name: '会议纪要助手' })).toBeVisible();
  expect(screen.getAllByRole('article')).toHaveLength(1);
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: '' } });
  expect(screen.getByRole('heading', { name: '从任务开始' })).toBeVisible();
  expect(getNextChatAgent()).toBeNull();
});

it('saves persona, avatar and capability lists without binding a model', async () => {
  await openEditableCopy();
  const footer = screen.getByRole('button', { name: '保存' }).parentElement!;
  expect(footer.querySelectorAll('button')).toHaveLength(2);
  expect(screen.getByRole('button', { name: '取消' })).toHaveClass('border');
  expect(screen.getByRole('button', { name: '保存' })).toHaveClass('border');
  fireEvent.change(screen.getByLabelText('名称'), { target: { value: '写作搭档' } });
  expect(screen.queryByLabelText('模型')).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('人设提示词'), { target: { value: '简明、严谨。' } });
  expect(screen.queryByLabelText('能力配置')).not.toBeInTheDocument();
  expect(screen.queryByRole('group', { name: /可用工具/ })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '选择头像' }));
  const gallery = screen.getByRole('dialog', { name: '选择头像' });
  fireEvent.click(within(gallery).getByText('专业图标').closest('button')!);
  expect(gallery.querySelector('button[aria-label="调试"]')).toBeVisible();
  fireEvent.click(within(gallery).getByText('全部').closest('button')!);
  fireEvent.click(within(gallery).getByText('📚'));
  fireEvent.click(within(gallery).getByText('使用此头像').closest('button')!);
  fireEvent.click(screen.getByText('技能', { selector: 'summary span' }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'writing' }));
  const changed = vi.fn();
  window.addEventListener(AppEvents.AGENT_PROFILES_CHANGED, changed, { once: true });
  request.mockResolvedValueOnce({ profile });
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  await waitFor(() =>
    expect(request).toHaveBeenCalledWith('_codebuddy/agents/save', {
      profile: {
        name: '写作搭档',
        avatar: '📚',
        prompt: '简明、严谨。',
        skills: ['writing'],
        tools: [],
        mcpServers: [],
        capabilities: 'inherit',
      },
    })
  );
  expect(await screen.findByRole('heading', { name: '写作搭档' })).toBeVisible();
  expect(changed).toHaveBeenCalledOnce();
});
it('selects a role for a new task without creating a workspace or a conversation', async () => {
  request.mockImplementation(async (method: string) =>
    method.endsWith('/list')
      ? { profiles: [profile], avatars: ['📚'] }
      : method.endsWith('/catalog')
        ? catalog
        : { sessionId: 'new-session' }
  );
  render(<CustomAgents />);
  fireEvent.click(await screen.findByRole('button', { name: '立即使用 写作搭档' }));
  await waitFor(() => expect(navigate).toHaveBeenCalledWith('/codepro'));
  expect(navigate).toHaveBeenCalledWith('/codepro');
  expect(getNextChatAgent()).toBe('saved');
  expect(request).not.toHaveBeenCalledWith('_codebuddy/agents/create-workspace', expect.anything());
});

it('reselecting the same role in the library preserves the unsent model override', async () => {
  const choice = { kind: 'agent' as const, id: profile.id, revision: profile.revision,
    mainOverride: { thinkingEffort: 'none' as const, model: { providerId: 'isolated', modelId: 'chosen' } } };
  setNextChatAgent(choice);
  request.mockImplementation(async (method: string) => method.endsWith('/list')
    ? { profiles: [profile], avatars: ['📚'] } : catalog);
  render(<CustomAgents />);
  fireEvent.click(await screen.findByRole('button', { name: '立即使用 写作搭档' }));
  await waitFor(() => expect(navigate).toHaveBeenCalledWith('/codepro'));
  expect(getNextChatAgent()).toEqual(choice);
});

it('saves user tags on blur, removes duplicates and searches them without a generic custom badge', async () => {
  const user = userEvent.setup();
  request.mockImplementation(async (method, input) =>
    method.endsWith('/list')
      ? { profiles: [profile], avatars: ['📚'] }
      : method.endsWith('/catalog')
        ? catalog
        : { profile: { ...input.profile, revision: 2 } }
  );
  render(<CustomAgents />);
  expect(await screen.findByRole('heading', { name: profile.name })).toBeVisible();
  expect(screen.queryByText('自定义智能体')).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: `查看智能体 ${profile.name}` }));
  await user.click(screen.getByRole('button', { name: '编辑' }));
  const tags = screen.getByRole('combobox', { name: '标签' });
  await user.type(tags, '文案校对{Enter}文案校对{Enter}待删除{Enter}');
  await user.click(screen.getByRole('button', { name: '删除标签 待删除' }));
  await user.type(tags, '事实核验');
  await user.click(screen.getByRole('button', { name: '保存' }));
  await waitFor(() =>
    expect(request).toHaveBeenCalledWith('_codebuddy/agents/save', {
      profile: { ...profile, tags: ['文案校对', '事实核验'] },
    })
  );
  await user.type(screen.getByRole('searchbox', { name: '搜索智能体' }), '事实核验');
  expect(screen.getByRole('heading', { name: profile.name })).toBeVisible();
  expect(screen.getByText('事实核验')).toBeVisible();
  expect(navigate).not.toHaveBeenCalled();
});

it('keeps preset tags in a saved copy and lets IME confirm text before committing a tag', async () => {
  const user = userEvent.setup();
  request.mockImplementation(async (method, input) =>
    method.endsWith('/list')
      ? { profiles: [], avatars: ['🦊'] }
      : method.endsWith('/catalog')
        ? { ...catalog, presets: [preset] }
        : { profile: { ...input.profile, id: 'preset-copy', revision: 1 } }
  );
  render(<CustomAgents />);
  await user.click(
    await screen.findByRole('button', { name: `查看智能体 ${preset.profile.name}` })
  );
  await user.click(screen.getByRole('button', { name: '编辑' }));
  const tags = screen.getByRole('combobox', { name: '标签' });
  await user.type(tags, '无障碍');
  fireEvent.compositionStart(tags);
  expect(fireEvent.keyDown(tags, { key: 'Enter', isComposing: true })).toBe(true);
  expect(tags).toHaveValue('无障碍');
  expect(screen.queryByRole('button', { name: '删除标签 无障碍' })).toBeNull();
  expect(request.mock.calls.some(([method]) => method.endsWith('/save'))).toBe(false);
  fireEvent.compositionEnd(tags);
  fireEvent.keyDown(tags, { key: 'Enter', keyCode: 229 });
  expect(tags).toHaveValue('无障碍');
  expect(screen.queryByRole('button', { name: '删除标签 无障碍' })).toBeNull();
  await user.keyboard('{Enter}');
  await user.click(screen.getByRole('button', { name: '保存' }));
  await waitFor(() =>
    expect(request).toHaveBeenCalledWith('_codebuddy/agents/save', {
      profile: expect.objectContaining({ tags: ['组件开发', '交互实现', '无障碍'] }),
    })
  );
  expect(preset.tags).toEqual(['组件开发', '交互实现']);
});

it('selects a common tag alongside saved user tags, then commits a new tag when saving without Enter', async () => {
  const user = userEvent.setup();
  request.mockImplementation(async (method, input) =>
    method.endsWith('/list')
      ? { profiles: [{ ...profile, tags: ['接口契约'] }], avatars: ['📚'] }
      : method.endsWith('/catalog')
        ? catalog
        : { profile: { ...input.profile, revision: 2 } }
  );
  render(<CustomAgents />);
  await user.click(await screen.findByRole('button', { name: `查看智能体 ${profile.name}` }));
  await user.click(screen.getByRole('button', { name: '编辑' }));
  const tags = screen.getByRole('combobox', { name: '标签' });
  await user.click(tags);
  await user.click(screen.getByRole('option', { name: '代码审查' }));
  expect(request.mock.calls.some(([method]) => method.endsWith('/save'))).toBe(false);
  await user.type(tags, '可访问性');
  await user.click(screen.getByRole('button', { name: '保存' }));
  await waitFor(() =>
    expect(request).toHaveBeenCalledWith('_codebuddy/agents/save', {
      profile: { ...profile, tags: ['接口契约', '代码审查', '可访问性'] },
    })
  );
});

it('saves an explicit empty tag list after removing the last user tag', async () => {
  const user = userEvent.setup();
  request.mockImplementation(async (method, input) =>
    method.endsWith('/list')
      ? { profiles: [{ ...profile, tags: ['待移除'] }], avatars: ['📚'] }
      : method.endsWith('/catalog')
        ? catalog
        : { profile: { ...input.profile, revision: 2 } }
  );
  render(<CustomAgents />);
  await user.click(await screen.findByRole('button', { name: `查看智能体 ${profile.name}` }));
  await user.click(screen.getByRole('button', { name: '编辑' }));
  await user.click(screen.getByRole('button', { name: '删除标签 待移除' }));
  await user.click(screen.getByRole('button', { name: '保存' }));
  await waitFor(() =>
    expect(request).toHaveBeenCalledWith('_codebuddy/agents/save', {
      profile: { ...profile, tags: [] },
    })
  );
});

it('locks user tags while saving and retains the submitted values after the acknowledgement', async () => {
  const user = userEvent.setup();
  let finish!: (value: unknown) => void;
  request.mockImplementation(async (method) =>
    method.endsWith('/list')
      ? { profiles: [{ ...profile, tags: ['接口契约'] }], avatars: ['📚'] }
      : method.endsWith('/catalog')
        ? catalog
        : new Promise((resolve) => {
            finish = resolve;
          })
  );
  render(<CustomAgents />);
  await user.click(await screen.findByRole('button', { name: `查看智能体 ${profile.name}` }));
  await user.click(screen.getByRole('button', { name: '编辑' }));
  const tags = screen.getByRole('combobox', { name: '标签' });
  await user.type(tags, '事实核验{Enter}');
  await user.click(screen.getByRole('button', { name: '保存' }));
  await waitFor(() => expect(finish).toBeTypeOf('function'));
  const submitted = request.mock.calls.find(([method]) => method.endsWith('/save'))![1].profile;
  expect(submitted.tags).toEqual(['接口契约', '事实核验']);
  fireEvent.click(screen.getByRole('button', { name: '删除标签 接口契约' }));
  expect(screen.getByRole('button', { name: '删除标签 接口契约' })).toBeVisible();
  await expect(user.click(tags)).rejects.toThrow('pointer-events: none');
  fireEvent.change(tags, { target: { value: '保存期间不应新增' } });
  fireEvent.blur(tags);
  expect(tags).toBeDisabled();
  expect(tags).toHaveValue('');
  expect(screen.queryByRole('option', { name: '代码审查' })).toBeNull();
  expect(screen.queryByRole('button', { name: '删除标签 保存期间不应新增' })).toBeNull();
  await act(async () => finish({ profile: { ...submitted, revision: 2 } }));
  await user.click(await screen.findByRole('button', { name: `查看智能体 ${profile.name}` }));
  await user.click(screen.getByRole('button', { name: '编辑' }));
  expect(screen.getByRole('button', { name: '删除标签 接口契约' })).toBeVisible();
  expect(screen.getByRole('button', { name: '删除标签 事实核验' })).toBeVisible();
});

it('keeps the user tag limit while allowing removal and replacement without an accidental save', async () => {
  const user = userEvent.setup();
  const originalTags = Array.from({ length: 16 }, (_, index) => `领域-${index}`);
  request.mockImplementation(async (method, input) =>
    method.endsWith('/list')
      ? { profiles: [{ ...profile, tags: originalTags }], avatars: ['📚'] }
      : method.endsWith('/catalog')
        ? catalog
        : { profile: { ...input.profile, revision: 2 } }
  );
  render(<CustomAgents />);
  await user.click(await screen.findByRole('button', { name: `查看智能体 ${profile.name}` }));
  await user.click(screen.getByRole('button', { name: '编辑' }));
  const tags = screen.getByRole('combobox', { name: '标签' });
  await user.type(tags, '第十七个{Enter}');
  expect(screen.queryByRole('button', { name: '删除标签 第十七个' })).toBeNull();
  expect(request.mock.calls.some(([method]) => method.endsWith('/save'))).toBe(false);
  await user.clear(tags);
  await user.click(screen.getByRole('button', { name: '删除标签 领域-0' }));
  await user.click(tags);
  await user.click(screen.getByRole('option', { name: '代码审查' }));
  await user.click(screen.getByRole('button', { name: '保存' }));
  await waitFor(() =>
    expect(request).toHaveBeenCalledWith('_codebuddy/agents/save', {
      profile: { ...profile, tags: [...originalTags.slice(1), '代码审查'] },
    })
  );
});

it('applies an unchanged preset with tags without saving a copy', async () => {
  const user = userEvent.setup();
  request.mockImplementation(async (method) =>
    method.endsWith('/list') ? { profiles: [], avatars: ['🦊'] } : { ...catalog, presets: [preset] }
  );
  render(<CustomAgents />);
  await user.click(
    await screen.findByRole('button', { name: `查看智能体 ${preset.profile.name}` })
  );
  await user.click(screen.getByRole('button', { name: '编辑' }));
  await user.click(screen.getByRole('button', { name: '概览' }));
  await user.click(screen.getByRole('button', { name: '立即使用' }));
  await waitFor(() => expect(getNextChatAgent()).toBe(preset.profile.id));
  expect(request.mock.calls.some(([method]) => method.endsWith('/save'))).toBe(false);
  expect(preset.tags).toEqual(['组件开发', '交互实现']);
});

it('folds groups independently and reveals matches without losing the original folds', async () => {
  const user = userEvent.setup();
  request.mockImplementation(async (method) =>
    method.endsWith('/list')
      ? { profiles: [{ ...profile, tags: ['A', 'B', '文案'] }], avatars: ['📚'] }
      : { ...catalog, presets: [preset] }
  );
  render(<CustomAgents />);
  const mine = await screen.findByRole('button', { name: /我的智能体.*1/ });
  expect(screen.getAllByRole('button', { name: /^我的智能体/ })).toEqual([mine]);
  const defaults = screen.getByRole('button', { name: /默认模板.*1/ });
  await user.click(mine);
  expect(mine).toHaveAttribute('aria-expanded', 'false');
  expect(screen.getByText(profile.name)).not.toBeVisible();
  expect(screen.getByText(preset.profile.name)).toBeVisible();
  const search = screen.getByRole('searchbox', { name: '搜索智能体' });
  fireEvent.change(search, { target: { value: '写作' } });
  expect(screen.getByText(profile.name)).toBeVisible();
  fireEvent.change(search, { target: { value: '' } });
  expect(screen.getByText(profile.name)).not.toBeVisible();
  expect(screen.queryByRole('button', { name: '标签' })).toBeNull();
  fireEvent.change(search, { target: { value: '文案' } });
  expect(screen.getByText(profile.name)).toBeVisible();
  expect(screen.queryByText(preset.profile.name)).not.toBeInTheDocument();
  fireEvent.change(search, { target: { value: '' } });
  expect(screen.getByText(profile.name)).not.toBeVisible();
  expect(screen.getByText(preset.profile.name)).toBeVisible();
  expect(defaults).toHaveAttribute('aria-expanded', 'true');
});

it('searches both saved agents and preset tags without changing selection, and retains its filter after editing', async () => {
  request.mockImplementation(async (method) =>
    method.endsWith('/list')
      ? { profiles: [profile], avatars: ['📚'] }
      : method.endsWith('/catalog')
        ? { ...catalog, presets: [preset] }
        : {}
  );
  render(<CustomAgents />);
  expect(await screen.findByRole('heading', { name: '写作搭档' })).toBeVisible();
  const search = screen.getByRole('searchbox', { name: '搜索智能体' });
  fireEvent.change(search, { target: { value: '交互实现' } });
  expect(screen.getByRole('heading', { name: '前端开发工程师' })).toBeVisible();
  expect(screen.queryByRole('heading', { name: '写作搭档' })).toBeNull();
  fireEvent.change(search, { target: { value: '写作' } });
  fireEvent.click(await screen.findByRole('button', { name: '查看智能体 写作搭档' }));
  fireEvent.click(screen.getByRole('button', { name: '关闭' }));
  expect(screen.getByRole('searchbox', { name: '搜索智能体' })).toHaveValue('写作');
  expect(screen.getByRole('heading', { name: '写作搭档' })).toBeVisible();
  fireEvent.change(screen.getByRole('searchbox', { name: '搜索智能体' }), {
    target: { value: '无匹配项' },
  });
  expect(screen.getByRole('status')).toHaveTextContent('没有匹配的智能体');
  expect(
    request.mock.calls.every(([method]) =>
      ['_codebuddy/agents/list', '_codebuddy/agents/catalog'].includes(method)
    )
  ).toBe(true);
  expect(getNextChatAgent()).toBeNull();
});

it.each([null, 'source-chat'])(
  'opens an editable team example in a fresh chat from %s without sending it',
  async (sessionId) => {
    route.search = sessionId ? `?sessionId=${sessionId}` : '';
    const team = {
      id: 'example-team',
      revision: 1,
      name: '示例团队',
      avatar: 'app-logo',
      description: '配合核对',
      instructions: '',
      tags: [],
      examples: ['核对当前项目。'],
      main: { id: 'main', profile, duty: '协调', overrides: {} },
      members: [],
    };
    request.mockImplementation(async (method) =>
      method === '_codebuddy/teams/list'
        ? { teams: [team], presets: [] }
        : method.endsWith('/list')
          ? { profiles: [], avatars: ['📚'] }
          : method.endsWith('/catalog')
            ? catalog
            : { selection: { revision: 1, profile: null, legacy: false } }
    );
    render(<CustomAgents />);
    fireEvent.click(await screen.findByRole('button', { name: '智能体团队' }));
    fireEvent.click(await screen.findByRole('button', { name: /^查看团队 / }));
    fireEvent.click(screen.getByRole('button', { name: '选用团队并填入示例：核对当前项目。' }));
    await waitFor(() =>
      expect(navigate).toHaveBeenCalledWith(
        '/codepro/pair',
        {
          state: {
            initialMessage: { msg: '核对当前项目。', images: [] },
            draftOnly: true,
            noAutoSubmit: true,
          },
        }
      )
    );
    expect(
      request.mock.calls.some(([method]) => method === 'session/new' || method.endsWith('/save'))
    ).toBe(false);
  }
);
it('fills a new draft from a custom agent tag without saving or sending', async () => {
  request.mockImplementation(async method => method.endsWith('/list')
    ? { profiles: [{ ...profile, tags: ['文案校对'] }], avatars: ['📚'] }
    : catalog);
  render(<CustomAgents />);
  fireEvent.click(await screen.findByRole('button', { name: '查看智能体 写作搭档' }));
  const msg = '帮我规划一下「文案校对」，列出第一步和验收标准。';
  fireEvent.click(screen.getByText(msg));
  expect(getNextChatAgent()).toBe(profile.id);
  expect(navigate).toHaveBeenCalledWith('/codepro/pair', {
    state: { initialMessage: { msg, images: [] }, draftOnly: true, noAutoSubmit: true },
  });
  expect(request.mock.calls.every(([method]) => /\/(list|catalog)$/.test(method))).toBe(true);
});

let finishedTeamSession = 0;
function renderFinishedTeamLibrary(selectWait?: Promise<void>, failures = 0) {
  route.search = `?sessionId=old-team-${++finishedTeamSession}`;
  const team = {
    id: 'team-2', revision: 3, name: '示例团队', avatar: 'app-logo', description: '配合核对',
    instructions: '', tags: [], examples: ['核对当前项目。'],
    main: { id: 'main', profile, duty: '协调', overrides: {} }, members: [],
  };
  request.mockImplementation(async (method: string, input) => {
    if (method.endsWith('/teams/list')) return { teams: [team], presets: [] };
    if (method.endsWith('/list')) return { profiles: [], avatars: ['🦊'] };
    if (method.endsWith('/catalog')) return { ...catalog, presets: [preset] };
    if (method.endsWith('/current')) return { selection: { revision: 4, profile: null, legacy: false } };
    if (method.endsWith('/save')) return { profile: { ...input.profile, id: 'saved-copy', revision: 1 } };
    if (method.endsWith('/select')) {
      if (selectWait) await selectWait;
      if (failures > 0) {
        failures--;
        throw new Error('应用回执暂时不可用');
      }
      throw Object.assign(new Error('当前对话保留'), {
        data: { reason: 'team_task_boundary', canStartNewTask: true },
      });
    }
    throw new Error('Unexpected request: ' + method);
  });
  render(<CustomAgents />);
  return team;
}

async function offerExample(kind: string, useExample = true) {
  const team = renderFinishedTeamLibrary();
  if (kind === 'team') {
    fireEvent.click(await screen.findByRole('button', { name: '智能体团队' }));
    fireEvent.click(await screen.findByRole('button', { name: '查看团队 示例团队' }));
  } else {
    fireEvent.click(await screen.findByRole('button', { name: '查看智能体 前端开发工程师' }));
  }
  const msg = kind === 'team' ? team.examples[0] : '帮我用项目现有组件实现这个页面。';
  if (useExample) {
    fireEvent.click(screen.getByText(msg));
  } else {
    const detail = kind === 'team' ? screen.getByRole('region', { name: '示例团队' }) : screen.getByRole('dialog');
    fireEvent.click(within(detail).getByRole('button', {
      name: kind === 'team' ? '选用团队' : '应用到当前对话',
    }));
    await screen.findByRole('button', { name: '使用所选配置开始新任务' });
  }
  return { msg, team };
}

it.each(['team', 'agent'])('opens the %s example directly without changing the original chat', async (kind) => {
  const { msg, team } = await offerExample(kind);
  expect(request.mock.calls.some(([method]) => method.endsWith('/select'))).toBe(false);
  expect(getNextChatAgent()).toEqual(kind === 'team'
    ? { kind, id: team.id, revision: team.revision, collaboration: 'workgroup' }
    : preset.profile.id);
  expect(navigate).toHaveBeenCalledOnce();
  expect(navigate).toHaveBeenCalledWith('/codepro/pair', {
    state: { initialMessage: { msg, images: [] }, draftOnly: true, noAutoSubmit: true },
  });
  expect(request.mock.calls.some(([method]) => method === 'session/new' || method.endsWith('/save'))).toBe(false);
});

it.each(['team', 'agent'])('drops the old %s offer when customizing the selection', async (kind) => {
  await offerExample(kind, false);
  if (kind === 'team') {
    fireEvent.click(screen.getByRole('button', { name: '编辑团队' }));
    fireEvent.click(await screen.findByRole('button', { name: '返回团队详情' }));
    expect(await screen.findByRole('button', { name: '编辑团队' })).toBeVisible();
  } else {
    fireEvent.click(screen.getByRole('button', { name: '编辑' }));
    fireEvent.change(screen.getByLabelText('名称'), { target: { value: '修改中的角色' } });
    expect(screen.getByRole('button', { name: '保存' })).toBeEnabled();
  }
  expect(screen.queryByRole('button', { name: '使用所选配置开始新任务' })).not.toBeInTheDocument();
  expect(getNextChatAgent()).toBeNull();
  expect(navigate).not.toHaveBeenCalled();
});

it.each([
  ['智能体', '应用到当前对话 前端开发工程师'],
  ['智能体团队', '选用团队 示例团队'],
])('ignores a late %s offer after searching for another entry', async (tab, label) => {
  let finish!: () => void;
  renderFinishedTeamLibrary(new Promise<void>((resolve) => { finish = resolve; }));
  fireEvent.click(await screen.findByRole('button', { name: tab }));
  fireEvent.click(await screen.findByRole('button', { name: label }));
  await waitFor(() => expect(request.mock.calls.some(([method]) => method.endsWith('/select'))).toBe(true));
  const search = screen.getByRole('searchbox');
  fireEvent.change(search, { target: { value: '其他配置' } });
  expect(screen.queryByRole('button', { name: label })).not.toBeInTheDocument();
  await act(async () => finish());
  fireEvent.change(search, { target: { value: '' } });
  expect(await screen.findByRole('button', { name: label })).toBeEnabled();
  expect(screen.queryByRole('button', { name: '使用所选配置开始新任务' })).not.toBeInTheDocument();
  expect(getNextChatAgent()).toBeNull();
  expect(navigate).not.toHaveBeenCalled();
});

it('does not offer a model binding in the property form and preserves drafts on failure', async () => {
  await openEditableCopy();
  fireEvent.change(screen.getByLabelText('名称'), { target: { value: '后端助手' } });
  fireEvent.change(screen.getByLabelText('人设提示词'), {
    target: { value: '只依据实际执行结果报告。' },
  });
  expect(screen.queryByLabelText('模型')).not.toBeInTheDocument();
  request.mockRejectedValueOnce(new Error('Save unavailable'));
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Save unavailable');
  expect(screen.getByLabelText('名称')).toHaveValue('后端助手');
  expect(navigate).not.toHaveBeenCalled();
});
it('confirms deletion without deleting the existing conversation configuration', async () => {
  request.mockImplementation(async (method: string) =>
    method.endsWith('/list')
      ? { profiles: [profile], avatars: ['📚'] }
      : method.endsWith('/catalog')
        ? catalog
        : Promise.reject(new Error('Model unavailable'))
  );
  render(<CustomAgents />);
  await openAgentMenu('写作搭档');
  fireEvent.click(screen.getByRole('menuitem', { name: '删除 写作搭档' }));
  expect(request).not.toHaveBeenCalledWith('_codebuddy/agents/delete', expect.anything());
  request.mockResolvedValueOnce({});
  fireEvent.click(screen.getByRole('button', { name: '确认删除' }));
  await waitFor(() =>
    expect(screen.queryByRole('heading', { name: '写作搭档' })).not.toBeInTheDocument()
  );
});
it('uses a built-in agent for a new conversation without saving copies or starting a conversation', async () => {
  request.mockImplementation(async (method: string, input) =>
    method.endsWith('/list')
      ? { profiles: [profile], avatars: ['🦊'] }
      : method.endsWith('/catalog')
        ? {
            ...catalog,
            presets: [preset],
            skills: [{ name: 'codebuddy-frontend-design', title: '界面设计' }],
          }
        : { profile: { ...input.profile, id: 'added-template', revision: 1 } }
  );
  render(<CustomAgents />);
  expect(await screen.findByRole('button', { name: '立即使用 前端开发工程师' })).toBeVisible();
  expect(request.mock.calls.some(([method]) => method.endsWith('/save'))).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: '立即使用 前端开发工程师' }));
  await waitFor(() => expect(navigate).toHaveBeenCalledWith('/codepro'));
  expect(request.mock.calls.some(([method]) => method.endsWith('/save'))).toBe(false);
  expect(screen.getByRole('heading', { name: '写作搭档' })).toBeVisible();
  expect(getNextChatAgent()).toBe('builtin-frontend');
  expect(
    request.mock.calls.every(([method]) =>
      ['_codebuddy/agents/list', '_codebuddy/agents/catalog'].includes(method)
    )
  ).toBe(true);
});
it('opens a template in the existing editor and preserves the draft when adding fails', async () => {
  request.mockImplementation(async (method: string) =>
    method.endsWith('/list')
      ? { profiles: [], avatars: ['🦊'] }
      : method.endsWith('/catalog')
        ? { ...catalog, presets: [preset] }
        : Promise.reject(new Error('保存失败'))
  );
  render(<CustomAgents />);
  fireEvent.click(await screen.findByRole('button', { name: '查看智能体 前端开发工程师' }));
  fireEvent.click(screen.getByRole('button', { name: '编辑' }));
  expect(screen.getByLabelText('名称')).toHaveValue('前端开发工程师');
  expect(screen.queryByLabelText('模型')).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('名称'), { target: { value: '我的前端助手' } });
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('保存失败');
  expect(screen.getByLabelText('名称')).toHaveValue('我的前端助手');
  expect(preset.profile.name).toBe('前端开发工程师');
  expect(navigate).not.toHaveBeenCalled();
});

it('applies directly to its source chat and returns there without creating a copy', async () => {
  route.search = '?sessionId=source-chat';
  request.mockImplementation(async (method: string) =>
    method.endsWith('/list')
      ? { profiles: [], avatars: ['🦊'] }
      : method.endsWith('/catalog')
        ? { ...catalog, presets: [preset] }
        : { selection: { revision: 3, profile: null, legacy: false } }
  );
  render(<CustomAgents />);
  fireEvent.click(await screen.findByRole('button', { name: '应用到当前对话 前端开发工程师' }));
  await waitFor(() =>
    expect(navigate).toHaveBeenCalledWith('/codepro/pair?resumeSessionId=source-chat')
  );
  expect(request).toHaveBeenCalledWith('_codebuddy/agents/select', {
    sessionId: 'source-chat',
    id: 'builtin-frontend',
    expectedRevision: 3,
  });
  expect(
    request.mock.calls.some(([method]) => method.endsWith('/save') || method === 'session/new')
  ).toBe(false);
  expect(getNextChatAgent()).toBeNull();
});

it('saves without applying and retries a later card application without duplicating the profile', async () => {
  route.search = '?sessionId=source-chat';
  request.mockImplementation(async (method: string) =>
    method.endsWith('/list')
      ? { profiles: [], avatars: ['📚'] }
      : method.endsWith('/catalog')
        ? catalog
        : method.endsWith('/current')
          ? { selection: { revision: 3, profile: null, legacy: false } }
          : method.endsWith('/save')
            ? { profile }
            : Promise.reject(Error('Source chat changed'))
  );
  await openEditableCopy();
  fireEvent.change(screen.getByLabelText('名称'), { target: { value: '写作搭档' } });
  fireEvent.change(screen.getByLabelText('人设提示词'), { target: { value: '简明、严谨。' } });
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  await screen.findByText('智能体已保存，可在聊天中选用。');
  expect(request.mock.calls.some(([method]) => method.endsWith('/select'))).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: '应用到当前对话 写作搭档' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Source chat changed');
  expect(navigate).not.toHaveBeenCalled();
  request
    .mockResolvedValueOnce({ selection: { revision: 3, profile: null, legacy: false } })
    .mockResolvedValueOnce({ selection: { revision: 4, profile, legacy: false } });
  fireEvent.click(screen.getByRole('button', { name: '应用到当前对话 写作搭档' }));
  await waitFor(() =>
    expect(navigate).toHaveBeenCalledWith('/codepro/pair?resumeSessionId=source-chat')
  );
  const saves = request.mock.calls.filter(([method]) => method.endsWith('/save'));
  expect(saves).toHaveLength(1);
});

it('does not redirect to an old target after leaving the manager while apply is pending', async () => {
  route.search = '?sessionId=source-chat';
  let finish!: (value: unknown) => void;
  request.mockImplementation(async (method: string) =>
    method.endsWith('/list')
      ? { profiles: [profile], avatars: ['📚'] }
      : method.endsWith('/catalog')
        ? catalog
        : method.endsWith('/current')
          ? { selection: { revision: 3, profile: null, legacy: false } }
          : new Promise((resolve) => {
              finish = resolve;
            })
  );
  const view = render(<CustomAgents />);
  fireEvent.click(await screen.findByRole('button', { name: '应用到当前对话 写作搭档' }));
  await waitFor(() => expect(finish).toBeTypeOf('function'));
  view.unmount();
  const changed = vi.fn();
  window.addEventListener(AppEvents.AGENT_PROFILES_CHANGED, changed, { once: true });
  await act(async () => {
    finish({ selection: { revision: 4, profile, legacy: false } });
  });
  expect(changed).toHaveBeenCalledOnce();
  expect(navigate).not.toHaveBeenCalled();
});

it('copies a long localized name within the save limit without splitting an emoji', async () => {
  const name = `${'A'.repeat(67)}👩🏽‍💻Dev`;
  const original = { ...profile, name };
  request.mockImplementation(async (method: string, input) =>
    method.endsWith('/list')
      ? { profiles: [original], avatars: ['📚'] }
      : method.endsWith('/catalog')
        ? catalog
        : { profile: { ...input.profile, id: 'copied', revision: 1 } }
  );
  const germanMessages = Object.fromEntries(
    Object.entries(de).map(([id, message]) => [id, message.defaultMessage])
  );
  baseRender(
    <IntlProvider locale="de" messages={germanMessages}>
      <CustomAgents />
    </IntlProvider>
  );
  fireEvent.click(await screen.findByRole('button', { name: `Agent ${name} ansehen` }));
  fireEvent.pointerDown(
    await screen.findByRole('button', { name: `Weitere Aktionen für ${name}` }),
    {
      button: 0,
      ctrlKey: false,
    }
  );
  fireEvent.click(screen.getByRole('menuitem', { name: 'Agenten duplizieren' }));
  const input = screen.getByRole('textbox', { name: 'Name' }) as HTMLInputElement;
  // The translated prefix leaves 70 UTF-16 units: this entire emoji cannot fit.
  expect(input.value).toBe(`Kopie von ${'A'.repeat(67)}`);
  expect(input.value.length).toBeLessThanOrEqual(80);
  fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
  await waitFor(() =>
    expect(request).toHaveBeenCalledWith('_codebuddy/agents/save', {
      profile: expect.objectContaining({ name: input.value, id: undefined, revision: undefined }),
    })
  );
});

it('switches manager language without losing an edited draft or reloading its source conversation', async () => {
  request.mockImplementation(async (method: string) =>
    method === '_codebuddy/teams/list'
      ? { teams: [], presets: [] }
      : method.endsWith('/list')
        ? { profiles: [profile], avatars: ['📚'] }
        : method.endsWith('/catalog')
          ? catalog
          : {}
  );
  const view = baseRender(
    <IntlProvider locale="en" messages={{}}>
      <CustomAgents />
    </IntlProvider>
  );
  fireEvent.click(await screen.findByRole('button', { name: 'View agent 写作搭档' }));
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), {
    target: { value: 'Draft name' },
  });
  fireEvent.change(screen.getByRole('textbox', { name: 'Agent instructions' }), {
    target: { value: 'Keep this draft.' },
  });
  view.rerender(
    <IntlProvider locale="zh-CN" messages={messages}>
      <CustomAgents />
    </IntlProvider>
  );
  expect(screen.getByRole('textbox', { name: '名称' })).toHaveValue('Draft name');
  expect(screen.getByRole('textbox', { name: '人设提示词' })).toHaveValue('Keep this draft.');
  expect(request.mock.calls.filter(([method]) => method === '_codebuddy/agents/list')).toHaveLength(
    1
  );
  expect(
    request.mock.calls.some(([method]) => method.endsWith('/save') || method.endsWith('/select'))
  ).toBe(false);
});

it('searches capability choices with Enter without saving or applying the agent', async () => {
  const user = userEvent.setup();
  request.mockImplementation(async (method: string) =>
    method.endsWith('/list')
      ? { profiles: [profile], avatars: ['📚'] }
      : method.endsWith('/catalog')
        ? {
            ...catalog,
            skills: [
              ...catalog.skills,
              ...Array.from({ length: 8 }, (_, i) => ({ name: `skill-${i}` })),
            ],
          }
        : { profile }
  );
  render(<CustomAgents />);
  await user.click(await screen.findByRole('button', { name: `查看智能体 ${profile.name}` }));
  await user.click(screen.getByRole('button', { name: '编辑' }));
  await user.click(screen.getByText('技能', { selector: 'summary span' }));
  await user.type(screen.getByRole('searchbox', { name: '搜索技能' }), 'writing{Enter}');
  expect(
    request.mock.calls.some(([method]) => method.endsWith('/save') || method.endsWith('/select'))
  ).toBe(false);
  expect(screen.getByRole('textbox', { name: '名称' })).toHaveValue(profile.name);
  expect(navigate).not.toHaveBeenCalled();
});

it('shows useful template details before configuration and fills an example without sending it or saving a copy', async () => {
  request.mockImplementation(async (method) =>
    method.endsWith('/list') ? { profiles: [], avatars: ['🦊'] } : { ...catalog, presets: [preset] }
  );
  render(<CustomAgents />);
  fireEvent.click(await screen.findByRole('button', { name: '查看智能体 前端开发工程师' }));
  expect(screen.getByText(preset.description, {selector:'p'})).toBeVisible();
  expect(screen.getByText(preset.profile.prompt, { selector: 'p' })).toBeVisible();
  expect(screen.queryByRole('textbox', { name: '名称' })).not.toBeInTheDocument();
  expect(
    request.mock.calls.every(([method]) => method.endsWith('/list') || method.endsWith('/catalog'))
  ).toBe(true);
  fireEvent.click(
    screen.getByRole('button', { name: /应用智能体并填入草稿：帮我用项目现有组件实现这个页面/ })
  );
  await waitFor(() =>
    expect(navigate).toHaveBeenCalledWith('/codepro/pair', {
      state: {
        initialMessage: { msg: '帮我用项目现有组件实现这个页面。', images: [] },
        draftOnly: true,
        noAutoSubmit: true,
      },
    })
  );
  expect(getNextChatAgent()).toBe(preset.profile.id);
  expect(
    request.mock.calls.some(([method]) => method.endsWith('/save') || method === 'session/new')
  ).toBe(false);
});

it.each([
  {},
  { inference: {} },
  {
    capabilities: 'selected' as const,
    capabilityModes: { skills: 'inherit' as const },
    inference: { model: null, thinkingEffort: 'default' as const },
    mcpTools: [],
  },
])(
  'keeps legacy field presence and unknown scopes when only the name changes: %j',
  async (optional) => {
    const original = {
      ...profile,
      skills: ['writing', 'unknown-skill'],
      tools: ['unknown-tool'],
      mcpServers: ['missing-service'],
      ...optional,
    };
    request.mockImplementation(async (method, input) =>
      method.endsWith('/list')
        ? { profiles: [original], avatars: ['📚'] }
        : method.endsWith('/catalog')
          ? catalog
          : { profile: { ...input.profile, revision: 2 } }
    );
    render(<CustomAgents />);
    fireEvent.click(await screen.findByRole('button', { name: `查看智能体 ${profile.name}` }));
    fireEvent.click(screen.getByRole('button', { name: '编辑' }));
    fireEvent.change(screen.getByRole('textbox', { name: '名称' }), {
      target: { value: '新名称' },
    });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await waitFor(() =>
      expect(request.mock.calls.some(([method]) => method.endsWith('/save'))).toBe(true)
    );
    expect(
      request.mock.calls.find(([method]) => method.endsWith('/save'))![1].profile
    ).toStrictEqual({
      ...original,
      name: '新名称',
    });
  }
);

it('keeps an unknown save acknowledgement across overview and library checks and prevents duplicate saves', async () => {
  request.mockImplementation(async (method) =>
    method.endsWith('/list')
      ? { profiles: [], avatars: ['📚'] }
      : method.endsWith('/catalog')
        ? catalog
        : Promise.reject(Error('Reply lost'))
  );
  await openEditableCopy();
  fireEvent.change(screen.getByLabelText('名称'), { target: { value: '未确认草稿' } });
  fireEvent.change(screen.getByLabelText('人设提示词'), {
    target: { value: '保留这些工作要求。' },
  });
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  await screen.findByText(/保存结果尚未确认/);
  expect(screen.getByRole('button', { name: '保存' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: '查看智能体列表' }));
  fireEvent.click(await screen.findByRole('button', { name: '返回草稿' }));
  expect(screen.getByLabelText('名称')).toHaveValue('未确认草稿');
  expect(screen.getByRole('button', { name: '保存' })).toBeDisabled();
  expect(request.mock.calls.filter(([method]) => method.endsWith('/save'))).toHaveLength(1);
});

it('does not navigate away from newer details when an earlier apply completes', async () => {
  route.search = '?sessionId=source-chat';
  let finish!: (value: unknown) => void;
  request.mockImplementation(async (method) =>
    method.endsWith('/list')
      ? { profiles: [profile, { ...profile, id: 'other', name: '另一位助手' }], avatars: ['📚'] }
      : method.endsWith('/catalog')
        ? catalog
        : method.endsWith('/current')
          ? { selection: { revision: 1, profile: null, legacy: false } }
          : new Promise((resolve) => {
              finish = resolve;
            })
  );
  render(<CustomAgents />);
  fireEvent.click(await screen.findByRole('button', { name: '应用到当前对话 写作搭档' }));
  await waitFor(() => expect(finish).toBeTypeOf('function'));
  fireEvent.click(screen.getByRole('button', { name: '查看智能体 另一位助手' }));
  expect(screen.getByRole('heading', { name: '另一位助手' })).toHaveFocus();
  await act(async () => finish({ selection: { revision: 2, profile, legacy: false } }));
  expect(screen.getByRole('heading', { name: '另一位助手' })).toBeVisible();
  expect(navigate).not.toHaveBeenCalled();
});

it('returns to the invalid field when applying an edited draft from overview', async () => {
  request.mockImplementation(async (method) =>
    method.endsWith('/list') ? { profiles: [profile], avatars: ['📚'] } : catalog
  );
  render(<CustomAgents />);
  fireEvent.click(await screen.findByRole('button', { name: `查看智能体 ${profile.name}` }));
  fireEvent.click(screen.getByRole('button', { name: '编辑' }));
  fireEvent.change(screen.getByRole('textbox', { name: '名称' }), { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: '概览' }));
  fireEvent.click(screen.getByRole('button', { name: '保存并应用' }));
  await waitFor(() => expect(screen.getByRole('textbox', { name: '名称' })).toHaveFocus());
  expect(
    request.mock.calls.some(([method]) => method.endsWith('/save') || method.endsWith('/select'))
  ).toBe(false);
});

it('stages an example on a modified template until explicit save and applies it only once', async () => {
  renderFinishedTeamLibrary();
  fireEvent.click(await screen.findByRole('button', { name: '查看智能体 前端开发工程师' }));
  fireEvent.click(screen.getByRole('button', { name: '编辑' }));
  fireEvent.change(screen.getByRole('textbox', { name: '名称' }), { target: { value: '等待保存的副本' } });
  fireEvent.click(screen.getByRole('button', { name: '概览' }));
  const example = '帮我用项目现有组件实现这个页面。';
  const choose = screen.getByRole('button', { name: /帮我用项目现有组件/ });
  const writes = () => request.mock.calls.filter(([method]) => method.endsWith('/save') || method.endsWith('/select'));
  await act(async () => { fireEvent.click(choose); });
  expect(writes()).toHaveLength(0);
  expect(choose).toHaveAttribute('aria-pressed', 'true');
  expect(getNextChatAgent()).toBeNull();
  fireEvent.click(choose);
  expect(choose).toHaveAttribute('aria-pressed', 'false');
  fireEvent.click(choose);
  expect(writes()).toHaveLength(0);
  fireEvent.click(screen.getByRole('button', { name: '保存并应用' }));
  const start = await screen.findByRole('button', { name: '使用所选配置开始新任务' });
  expect(writes().map(([method]) => method.split('/').pop())).toEqual(['save', 'select']);
  expect(writes()[0][1].profile.name).toBe('等待保存的副本');
  expect(writes()[1][1].id).toBe('saved-copy');
  expect(navigate).not.toHaveBeenCalled();
  fireEvent.click(start);
  expect(getNextChatAgent()).toBe('saved-copy');
  expect(navigate).toHaveBeenCalledOnce();
  expect(navigate).toHaveBeenCalledWith('/codepro/pair', {
    state: { initialMessage: { msg: example, images: [] }, draftOnly: true, noAutoSubmit: true },
  });
});

it.each([false, true])('retains the last example on retry without saving twice (reselected: %s)', async (reselect) => {
  renderFinishedTeamLibrary(undefined, reselect ? 2 : 1);
  fireEvent.click(await screen.findByRole('button', { name: '查看智能体 前端开发工程师' }));
  fireEvent.click(screen.getByRole('button', { name: '编辑' }));
  fireEvent.change(screen.getByRole('textbox', { name: '名称' }), { target: { value: '重试副本' } });
  fireEvent.click(screen.getByRole('button', { name: '概览' }));
  const first = '帮我用项目现有组件实现这个页面。';
  const second = '这个交互用着不顺，帮我改进一下。';
  fireEvent.click(screen.getByText(first));
  fireEvent.click(screen.getByRole('button', { name: '保存并应用' }));
  expect(await screen.findByText('智能体已保存，尚未应用。')).toBeVisible();
  if (reselect) {
    await act(async () => { fireEvent.click(screen.getByText(second)); });
    expect(screen.getByText('智能体已保存，尚未应用。')).toBeVisible();
  }
  const reload = screen.getByRole('button', { name: '重新加载' });
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: '应用已保存的智能体' }));
  });
  fireEvent.click(await screen.findByRole('button', { name: '使用所选配置开始新任务' }));
  expect(request.mock.calls.filter(([method]) => method.endsWith('/save'))).toHaveLength(1);
  const selections = request.mock.calls.filter(([method]) => method.endsWith('/select'));
  expect(selections.map(([, args]) => args.id)).toEqual(Array(reselect ? 3 : 2).fill('saved-copy'));
  expect(getNextChatAgent()).toBe('saved-copy');
  expect(navigate).toHaveBeenCalledOnce();
  expect(navigate).toHaveBeenCalledWith('/codepro/pair', {
    state: { initialMessage: { msg: reselect ? second : first, images: [] }, draftOnly: true, noAutoSubmit: true },
  });
  expect(reload).toHaveAttribute('type', 'button');
});

it('validates edited template fields before applying a starter request', async () => {
  request.mockImplementation(async (method) =>
    method.endsWith('/list') ? { profiles: [], avatars: ['🦊'] } : { ...catalog, presets: [preset] }
  );
  render(<CustomAgents />);
  fireEvent.click(await screen.findByRole('button', { name: '查看智能体 前端开发工程师' }));
  fireEvent.click(screen.getByRole('button', { name: '编辑' }));
  fireEvent.change(screen.getByRole('textbox', { name: '名称' }), { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: '概览' }));
  fireEvent.click(screen.getByRole('button', { name: /帮我用项目现有组件/ }));
  await waitFor(() => expect(screen.getByRole('textbox', { name: '名称' })).toHaveFocus());
  expect(getNextChatAgent()).toBeNull();
  expect(
    request.mock.calls.some(([method]) => method.endsWith('/save') || method.endsWith('/select'))
  ).toBe(false);
});

it('closes the model menu on the first Escape while keeping the edited detail open', async () => {
  const user = userEvent.setup();
  request.mockImplementation(async (method) =>
    method.endsWith('/list') ? { profiles: [profile], avatars: ['📚'] } : catalog
  );
  render(<CustomAgents />);
  await user.click(await screen.findByRole('button', { name: `查看智能体 ${profile.name}` }));
  await user.click(screen.getByRole('button', { name: '编辑' }));
  await user.clear(screen.getByRole('textbox', { name: '名称' }));
  await user.type(screen.getByRole('textbox', { name: '名称' }), '保留草稿');
  await user.click(screen.getByText('模型与思考', { selector: 'summary span' }));
  const model = await screen.findByRole('combobox', { name: '模型' });
  expect(screen.queryByRole('combobox', { name: '思考强度' })).toBeNull();
  await user.click(model);
  await screen.findByRole('listbox');
  await user.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('listbox')).not.toBeInTheDocument());
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(within(screen.getByRole('main')).getByRole('textbox', { name: '名称' })).toHaveValue('保留草稿');
  await user.keyboard('{Escape}');
  await user.click(await screen.findByRole('button', {name:'继续编辑'}));
  await user.click(screen.getByRole('button', {name:'概览'}));
  expect(await screen.findByRole('heading', {name:'保留草稿'})).toBeVisible();
  expect(screen.getByText('有未保存的修改')).toBeVisible();
  await user.keyboard('{Escape}');
  const confirm = await screen.findByRole('dialog', {name:'放弃未保存的修改？'});
  await user.click(within(confirm).getByRole('button', {name:'继续编辑'}));
  expect(await screen.findByRole('textbox', {name:'名称'})).toHaveValue('保留草稿');
  await user.keyboard('{Escape}');
  await user.click(await screen.findByRole('button', {name:'放弃修改'}));
  await user.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(
    request.mock.calls.some(([method]) => method.endsWith('/save') || method.endsWith('/select'))
  ).toBe(false);
}, process.platform === 'win32' ? 45_000 : undefined);

it('moves focus into the editor once without stealing it during typing', async () => {
  const user = userEvent.setup();
  request.mockImplementation(async (method: string) =>
    method.endsWith('/list')
      ? { profiles: [profile], avatars: ['📚'] }
      : method.endsWith('/catalog')
        ? catalog
        : {}
  );
  render(<CustomAgents />);
  await user.click(await screen.findByRole('button', { name: `查看智能体 ${profile.name}` }));
  await waitFor(() => expect(screen.getByRole('heading', { name: profile.name })).toHaveFocus());
  await user.click(screen.getByRole('button', { name: '编辑' }));
  expect(screen.getByText('人设提示词', { selector: 'summary span' }).closest('details')).toHaveAttribute('open');
  const prompt = screen.getByRole('textbox', { name: '人设提示词' });
  await user.click(prompt);
  await user.type(prompt, '新增说明');
  expect(prompt).toHaveFocus();
});

it.each(['agent', 'team', 'shortcut'])('opens the %s creation guide without injecting draft text', async kind => {
  if (kind === 'shortcut') route.state = { section: 'create' };
  request.mockImplementation(async method => method.endsWith('/teams/list')
    ? { teams: [], presets: [] }
    : method.endsWith('/list') ? { profiles: [], avatars: [] } : catalog);
  setNextChatAgent('old');
  render(<CustomAgents />);
  if (kind === 'team') fireEvent.click(await screen.findByRole('button', { name: '智能体团队' }));
  if (kind !== 'shortcut') {
    fireEvent.click(await screen.findByRole('button', { name: kind === 'team' ? '创建团队' : '创建智能体' }));
  }
  await waitFor(() => expect(navigate).toHaveBeenCalledWith('/codepro/pair', {
    state: {
      creationKind: kind === 'team' ? 'team' : 'agent',
      draftOnly: true, noAutoSubmit: true,
    },
  }));
  expect(getNextChatAgent()).toBeNull();
  expect(startAgentSession).not.toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: '手动配置' })).toBeNull();
});

it('keeps a late selection receipt without navigating away from the team view or reusing its old revision', async () => {
  route.search = '?sessionId=source-chat';
  let finish!: (value: unknown) => void;
  const team = {
    id: 'selected-team',
    revision: 1,
    name: '协作团队',
    avatar: 'app-logo',
    description: '',
    instructions: '',
    tags: [],
    examples: [],
    main: { id: 'main', profile, duty: '', overrides: {} },
    members: [],
  };
  request.mockImplementation(async (method: string) =>
    method === '_codebuddy/teams/list'
      ? { teams: [team], presets: [] }
      : method === '_codebuddy/agents/list'
        ? { profiles: [profile], avatars: ['📚'] }
        : method.endsWith('/catalog')
          ? catalog
          : method.endsWith('/current')
            ? { selection: { revision: 3, profile: null, legacy: false } }
            : method === '_codebuddy/agents/select'
              ? new Promise((resolve) => {
                  finish = resolve;
                })
              : { selection: { revision: 5, profile: null, legacy: false } }
  );
  render(<CustomAgents />);
  fireEvent.click(await screen.findByRole('button', { name: '应用到当前对话 写作搭档' }));
  await waitFor(() => expect(finish).toBeTypeOf('function'));
  fireEvent.click(screen.getByRole('button', { name: '智能体团队' }));
  const changed = vi.fn();
  window.addEventListener(AppEvents.AGENT_PROFILES_CHANGED, changed, { once: true });
  await act(async () => {
    finish({ selection: { revision: 4, profile, legacy: false } });
  });
  expect(changed).toHaveBeenCalledOnce();
  expect(navigate).not.toHaveBeenCalled();
  fireEvent.click(await screen.findByRole('button', { name: '查看团队 协作团队' }));
  fireEvent.click(screen.getByRole('button', { name: '选用团队' }));
  await waitFor(() =>
    expect(request).toHaveBeenCalledWith('_codebuddy/teams/select', {
      sessionId: 'source-chat',
      id: team.id,
      revision: 1,
      collaboration: 'workgroup',
      expectedRevision: 4,
    })
  );
});

it('uses a late team selection revision when selecting an agent after returning to the agent list', async () => {
  route.search = '?sessionId=source-chat';
  let finish!: (value: unknown) => void;
  let ownerRevision = 3;
  const team = {
    id: 'late-team',
    revision: 1,
    name: '延迟团队',
    avatar: 'app-logo',
    description: '',
    instructions: '',
    tags: [],
    examples: [],
    main: { id: 'main', profile, duty: '', overrides: {} },
    members: [],
  };
  request.mockImplementation(async (method: string) =>
    method === '_codebuddy/teams/list'
      ? { teams: [team], presets: [] }
      : method === '_codebuddy/agents/list'
        ? { profiles: [profile], avatars: ['📚'] }
        : method.endsWith('/catalog')
          ? catalog
          : method.endsWith('/current')
            ? { selection: { revision: ownerRevision, profile: null, legacy: false } }
            : method === '_codebuddy/teams/select'
              ? new Promise((resolve) => {
                  finish = resolve;
                })
              : { selection: { revision: 5, profile, legacy: false } }
  );
  render(<CustomAgents />);
  fireEvent.click(await screen.findByRole('button', { name: '智能体团队' }));
  fireEvent.click(await screen.findByRole('button', { name: '查看团队 延迟团队' }));
  fireEvent.click(screen.getByRole('button', { name: '选用团队' }));
  await waitFor(() => expect(finish).toBeTypeOf('function'));
  fireEvent.click(screen.getByRole('button', { name: '返回团队列表' }));
  fireEvent.click(screen.getByRole('button', { name: '智能体' }));
  ownerRevision = 4;
  await act(async () => {
    finish({ selection: { revision: 4, profile: null, legacy: false } });
  });
  expect(navigate).not.toHaveBeenCalled();
  fireEvent.click(await screen.findByRole('button', { name: '应用到当前对话 写作搭档' }));
  await waitFor(() =>
    expect(request).toHaveBeenCalledWith('_codebuddy/agents/select', {
      sessionId: 'source-chat',
      id: profile.id,
      expectedRevision: 4,
    })
  );
});

it('does not let an older reload overwrite a selection confirmed while that reload was pending', async () => {
  route.search = '?sessionId=source-chat';
  let catalogReads = 0,
    agentSelections = 0;
  let ownerRevision = 3;
  let finishCatalog!: (value: unknown) => void, finishSelection!: (value: unknown) => void;
  const team = {
    id: 'reload-team',
    revision: 1,
    name: '刷新团队',
    avatar: 'app-logo',
    description: '',
    instructions: '',
    tags: [],
    examples: [],
    main: { id: 'main', profile, duty: '', overrides: {} },
    members: [],
  };
  request.mockImplementation(async (method: string) => {
    if (method === '_codebuddy/teams/list') return { teams: [team], presets: [] };
    if (method === '_codebuddy/agents/list') return { profiles: [profile], avatars: ['📚'] };
    if (method.endsWith('/catalog'))
      return ++catalogReads === 1
        ? catalog
        : new Promise((resolve) => {
            finishCatalog = resolve;
          });
    if (method.endsWith('/current'))
      return { selection: { revision: ownerRevision, profile: null, legacy: false } };
    if (method === '_codebuddy/teams/select')
      return new Promise((resolve) => {
        finishSelection = resolve;
      });
    if (++agentSelections === 1) throw new Error('Temporary selection failure');
    return { selection: { revision: 5, profile, legacy: false } };
  });
  render(<CustomAgents />);
  fireEvent.click(await screen.findByRole('button', { name: '应用到当前对话 写作搭档' }));
  await screen.findByRole('alert');
  fireEvent.click(screen.getByRole('button', { name: '重新加载' }));
  await waitFor(() => expect(finishCatalog).toBeTypeOf('function'));
  fireEvent.click(screen.getByRole('button', { name: '智能体团队' }));
  fireEvent.click(await screen.findByRole('button', { name: '查看团队 刷新团队' }));
  fireEvent.click(screen.getByRole('button', { name: '选用团队' }));
  await waitFor(() => expect(finishSelection).toBeTypeOf('function'));
  fireEvent.click(screen.getByRole('button', { name: '返回团队列表' }));
  ownerRevision = 4;
  await act(async () => {
    finishSelection({ selection: { revision: 4, profile: null, legacy: false } });
  });
  await act(async () => {
    finishCatalog(catalog);
  });
  expect(navigate).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '智能体' }));
  fireEvent.click(screen.getByRole('button', { name: '应用到当前对话 写作搭档' }));
  await waitFor(() =>
    expect(request).toHaveBeenLastCalledWith('_codebuddy/agents/select', {
      sessionId: 'source-chat',
      id: profile.id,
      expectedRevision: 4,
    })
  );
});

const candidateSource = { sessionId: 'candidate-chat', callId: 'native-create-1' };
const candidate = {
  id: 'candidate-1',
  revision: 1,
  status: 'pending',
  sessionId: candidateSource.sessionId,
  origin: { callId: candidateSource.callId },
  createdAt: '2026-12-11',
  teams: [],
  profiles: [{ ...preset.profile, id: 'candidate-role-1', revision: 0, name: '候选审查员' }],
};
function candidateRoute() {
  route.search =
    '?sessionId=candidate-chat&candidateId=candidate-1&candidateCallId=native-create-1';
  request.mockImplementation(async (method: string, input) =>
    method.endsWith('/draft')
      ? { draft: candidate }
      : method.endsWith('/current')
        ? { selection: { revision: 0, profile: null, legacy: false } }
        : method.endsWith('/list')
          ? { profiles: [], avatars: ['🤖'] }
          : method.endsWith('/catalog')
            ? catalog
            : method.endsWith('/apply-draft')
              ? { profiles: [{ ...input.profiles[0], revision: 1 }], teams: [] }
              : method.endsWith('/update-draft')
                ? {
                    candidateId: candidate.id,
                    revision: 2,
                    status: 'pending',
                    source: candidateSource,
                    changedFields: ['name'],
                  }
                : {}
  );
}
it('opens the latest saved agent from a chat receipt and returns to that chat', async () => {
  candidateRoute();
  route.search = route.search.replace('candidate-1', 'saved-agent-link');
  const base = request.getMockImplementation()!;
  const current = { ...profile, revision: 2, name: '改名后的写作搭档' };
  request.mockImplementation(async (method: string, input) => {
    if (method.endsWith('/draft')) return {
      draft: { ...candidate, id: 'saved-agent-link', status: 'applied', profiles: [profile] },
      result: { profiles: [profile], teams: [] },
    };
    if (method.endsWith('/list')) return { profiles: [current], avatars: ['📚'] };
    return base(method, input);
  });
  render(<CustomAgents />);
  const dialog = await screen.findByRole('dialog');
  expect(within(dialog).getByText(current.name)).toBeVisible();
  expect(within(dialog).getByRole('button', { name: '立即使用' })).toBeEnabled();
  fireEvent.click(within(dialog).getByRole('button', { name: '编辑' }));
  expect(await screen.findByDisplayValue(current.name)).toBeEnabled();
  fireEvent.click(screen.getByRole('button', { name: '取消' }));
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: '关闭' }));
  expect(navigate).toHaveBeenCalledWith('/codepro/pair?resumeSessionId=candidate-chat', { replace: true });
});

it('returns from a saved team through its details to the originating conversation', async () => {
  candidateRoute();
  route.search = route.search.replace('candidate-1','saved-team-link');
  const team = {
    id:'saved-team', revision:1, name:'小说创作组', avatar:'app-logo', description:'协作创作',
    instructions:'先规划', tags:['角色塑造','叙事节奏'], examples:[],
    main:{id:'main',profile,duty:'协调',overrides:{}}, members:[],
  };
  const base = request.getMockImplementation()!;
  request.mockImplementation(async (method:string,input) => {
    if (method.endsWith('/draft')) return {
      draft:{...candidate,id:'saved-team-link',status:'applied',profiles:[],teams:[team]},
    };
    if (method.endsWith('/teams/list')) return {teams:[team],presets:[]};
    return base(method,input);
  });
  render(<CustomAgents />);
  const dialog = await screen.findByRole('region',{name:'小说创作组'});
  fireEvent.click(within(dialog).getByRole('button',{name:'编辑团队'}));
  expect(await screen.findByRole('textbox',{name:'团队名称'})).toHaveValue('小说创作组');
  fireEvent.click(screen.getByRole('button',{name:'返回团队详情'}));
  const detail = await screen.findByRole('region',{name:'小说创作组'});
  expect(navigate).not.toHaveBeenCalled();
  fireEvent.click(within(detail).getByRole('button',{name:'返回对话'}));
  expect(navigate).toHaveBeenCalledWith('/codepro/pair?resumeSessionId=candidate-chat',{replace:true});
});

it('opens a native candidate in the existing form and saves unchanged without public save or application', async () => {
  candidateRoute();
  render(<CustomAgents />);
  expect(await screen.findByRole('textbox', { name: '名称' })).toHaveValue('候选审查员');
  expect(screen.queryByRole('button', { name: /候选审查员 的更多操作/ })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /保存智能体|Save agent draft/ }));
  await waitFor(() =>
    expect(request).toHaveBeenCalledWith(
      '_codebuddy/teams/apply-draft',
      expect.objectContaining({
        id: 'candidate-1',
        expectedRevision: 1,
        source: candidateSource,
        profiles: [candidate.profiles[0]],
        teams: [],
      })
    )
  );
  expect(
    request.mock.calls.some(
      ([method]) => method === '_codebuddy/agents/save' || method.endsWith('/select')
    )
  ).toBe(false);
  await waitFor(() => expect(navigate).toHaveBeenCalledWith(
    '/codepro/pair?resumeSessionId=candidate-chat', { replace: true }
  ));
});
it('cancels candidate form edits back to the source chat without saving or discarding the draft', async () => {
  candidateRoute();
  render(<CustomAgents />);
  fireEvent.change(await screen.findByRole('textbox', { name: '名称' }), { target: { value: 'Do not persist this edit' } });
  fireEvent.click(screen.getByRole('button', { name: '取消' }));
  fireEvent.click(screen.getByRole('button', { name: '放弃修改' }));
  await waitFor(() => expect(navigate).toHaveBeenCalledWith('/codepro/pair?resumeSessionId=candidate-chat', { replace: true }));
  expect(request.mock.calls.some(([method]) => /\/(apply-draft|update-draft|discard-draft|save)$/.test(method))).toBe(false);
});
it('persists manual candidate changes before returning an unsent target reference to its source chat', async () => {
  candidateRoute();
  render(<CustomAgents />);
  fireEvent.change(await screen.findByRole('textbox', { name: '名称' }), {
    target: { value: '改名审查员' },
  });
  fireEvent.click(screen.getByRole('button', { name: /AI调整|Continue in chat/ }));
  await waitFor(() =>
    expect(request).toHaveBeenCalledWith(
      '_codebuddy/teams/update-draft',
      expect.objectContaining({
        id: 'candidate-1',
        expectedRevision: 1,
        changes: { name: '改名审查员' },
        source: candidateSource,
      })
    )
  );
  await waitFor(() =>
    expect(navigate).toHaveBeenCalledWith(
      '/codepro/pair?resumeSessionId=candidate-chat',
      expect.objectContaining({
        state: expect.objectContaining({
          draftOnly: true,
          draftTextMode: 'seed-if-empty',
          noAutoSubmit: true,
          initialMessage: expect.objectContaining({ msg: expect.stringContaining('candidate-1') }),
        }),
      })
    )
  );
  expect(
    request.mock.calls.some(
      ([method]) => method === '_codebuddy/agents/save' || method.endsWith('/apply-draft')
    )
  ).toBe(false);
});

it('preserves the exact unresolved update across navigation when a newer draft exists', async () => {
  candidateRoute();
  const realTransport = request.getMockImplementation()!;
  let sent: Record<string, unknown> | undefined;
  request.mockImplementation(async (method: string, input) => {
    if (method.endsWith('/update-draft')) {
      sent ??= structuredClone(input);
      throw Error('ACK lost');
    }
    return realTransport(method, input);
  });
  let view = render(<CustomAgents />);
  fireEvent.change(await screen.findByRole('textbox', { name: '名称' }), {
    target: { value: '暂存名称' },
  });
  fireEvent.click(screen.getByRole('button', { name: /AI调整|Continue in chat/ }));
  expect(await screen.findByRole('alert')).toHaveTextContent('ACK lost');
  expect(navigate).not.toHaveBeenCalled();
  view.unmount();
  request.mockImplementation(async (method: string, input) => {
    if (method.endsWith('/draft'))
      return {
        draft: {
          ...candidate,
          revision: 3,
          profiles: [{ ...candidate.profiles[0], name: '另一轮最新名称' }],
        },
      };
    if (method.endsWith('/update-draft')) {
      expect(input).toEqual(sent);
      return {
        candidateId: candidate.id,
        revision: 2,
        status: 'pending',
        source: candidateSource,
        changedFields: ['name'],
      };
    }
    return realTransport(method, input);
  });
  view = render(<CustomAgents />);
  expect(await screen.findByRole('textbox', { name: '名称' })).toHaveValue('暂存名称');
  expect(screen.getByRole('textbox', { name: '名称' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: /重新确认保存结果|Confirm original operation/ }));
  await waitFor(() =>
    expect(navigate).toHaveBeenCalledWith(
      '/codepro/pair?resumeSessionId=candidate-chat',
      expect.anything()
    )
  );
});

it('separates a recovered update receipt from the latest draft without replaying the old update', async () => {
  candidateRoute();
  const realTransport = request.getMockImplementation()!;
  request.mockImplementation(async (method: string, input) => {
    if (method.endsWith('/update-draft')) throw Error('Update ACK lost');
    return realTransport(method, input);
  });
  const first = render(<CustomAgents />);
  fireEvent.change(await screen.findByRole('textbox', { name: '名称' }), {
    target: { value: '已提交名称' },
  });
  fireEvent.click(screen.getByRole('button', { name: /AI调整|Continue in chat/ }));
  await screen.findByRole('alert');
  first.unmount();
  const operationId = request.mock.calls.find(([method]) => method.endsWith('/update-draft'))![1]
    .operationId;
  request.mockClear();
  request.mockImplementation(async (method: string, input) => {
    if (method.endsWith('/draft'))
      return {
        draft: {
          ...candidate,
          revision: 4,
          profiles: [{ ...candidate.profiles[0], name: '最新名称' }],
        },
        updateResult: {
          candidateId: candidate.id,
          revision: 3,
          status: 'pending',
          source: candidateSource,
          changedFields: ['name'],
        },
      };
    return realTransport(method, input);
  });
  render(<CustomAgents />);
  expect(await screen.findByRole('textbox', { name: '名称' })).toHaveValue('最新名称');
  expect(screen.getByRole('textbox', { name: '名称' })).toBeEnabled();
  expect(screen.getByText(/草稿版本 3|draft revision 3/)).toBeInTheDocument();
  expect(request).toHaveBeenCalledWith('_codebuddy/teams/draft', {
    id: candidate.id,
    source: candidateSource,
    operationId,
  });
  expect(request.mock.calls.some(([method]) => method.endsWith('/update-draft'))).toBe(false);
});

it('cancels only local candidate edits and rejects an unrelated Host source', async () => {
  candidateRoute();
  const realTransport = request.getMockImplementation()!;
  const first = render(<CustomAgents />);
  fireEvent.change(await screen.findByRole('textbox', { name: '名称' }), {
    target: { value: '本地未提交名称' },
  });
  fireEvent.click(screen.getByRole('button', { name: '取消' }));
  fireEvent.click(screen.getByRole('button', { name: '放弃修改' }));
  expect(
    request.mock.calls.some(([method]) =>
      /\/(?:discard-draft|update-draft|apply-draft)$/.test(method)
    )
  ).toBe(false);
  await waitFor(() => expect(navigate).toHaveBeenCalledWith('/codepro/pair?resumeSessionId=candidate-chat', {
    replace: true,
  }));
  first.unmount();
  request.mockImplementation(async (method: string, input) =>
    method.endsWith('/draft')
      ? { draft: { ...candidate, sessionId: 'unrelated-chat' } }
      : realTransport(method, input)
  );
  render(<CustomAgents />);
  expect(await screen.findByRole('alert')).toHaveTextContent(/来源对话|source conversation/);
  expect(screen.queryByRole('textbox', { name: '名称' })).not.toBeInTheDocument();
});

it('does not let a late candidate read overwrite a different candidate', async () => {
  candidateRoute();
  const realTransport = request.getMockImplementation()!;
  let finish!: (value: unknown) => void;
  request.mockImplementation(async (method: string, input) =>
    method.endsWith('/draft') && input.id === candidate.id
      ? new Promise((resolve) => {
          finish = resolve;
        })
      : method.endsWith('/draft')
        ? {
            draft: {
              ...candidate,
              id: 'candidate-b',
              profiles: [{ ...candidate.profiles[0], id: 'role-b', name: '候选 B' }],
            },
          }
        : realTransport(method, input)
  );
  const view = render(<CustomAgents />);
  await waitFor(() => expect(finish).toBeTypeOf('function'));
  route.search = route.search.replace('candidateId=candidate-1', 'candidateId=candidate-b');
  view.rerender(<CustomAgents />);
  expect(await screen.findByRole('textbox', { name: '名称' })).toHaveValue('候选 B');
  await act(async () => {
    finish({ draft: candidate });
  });
  expect(screen.getByRole('textbox', { name: '名称' })).toHaveValue('候选 B');
});

it('keeps an earlier team candidate read-only rather than saving its member as a role', async () => {
  candidateRoute();
  const realTransport = request.getMockImplementation()!;
  request.mockImplementation(async (method: string, input) =>
    method.endsWith('/draft')
      ? { draft: { ...candidate, teams: [{ id: 'team-candidate' }] } }
      : realTransport(method, input)
  );
  render(<CustomAgents />);
  expect(
    await screen.findByText(/成员不能单独保存|members cannot be saved separately/)
  ).toBeInTheDocument();
  expect(screen.queryByRole('textbox', { name: '名称' })).not.toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: /保存智能体|Save agent draft/ })
  ).not.toBeInTheDocument();
});

it('keeps original local edits read-only after another window saves the candidate, without claiming or retrying its receipt', async () => {
  candidateRoute();
  route.search = route.search.replace('candidateId=candidate-1', 'candidateId=cross-window-ui');
  const base = { ...candidate, id: 'cross-window-ui' },
    realTransport = request.getMockImplementation()!;
  request.mockImplementation(async (method: string, input) => {
    if (method.endsWith('/draft')) return { draft: base };
    if (method.endsWith('/apply-draft')) throw Error('Save ACK lost');
    return realTransport(method, input);
  });
  const first = render(<CustomAgents />);
  fireEvent.change(await screen.findByRole('textbox', { name: '名称' }), {
    target: { value: '窗口 A 的原提交' },
  });
  fireEvent.click(screen.getByRole('button', { name: /保存智能体|Save agent draft/ }));
  await screen.findByRole('alert');
  const operationId = request.mock.calls.find(([method]) => method.endsWith('/apply-draft'))![1]
    .operationId;
  first.unmount();
  request.mockClear();
  request.mockImplementation(async (method: string, input) =>
    method.endsWith('/draft')
      ? {
          draft: {
            ...base,
            revision: 2,
            status: 'applied',
            operationId: 'window-b-operation',
            profiles: [{ ...base.profiles[0], name: '窗口 B 的真实保存' }],
          },
          result: {
            profiles: [{ ...base.profiles[0], name: '窗口 B 的真实保存', revision: 1 }],
            teams: [],
          },
        }
      : realTransport(method, input)
  );
  render(<CustomAgents />);
  expect(await screen.findByRole('textbox', { name: '名称' })).toHaveValue('窗口 A 的原提交');
  expect(screen.getByRole('textbox', { name: '名称' })).toBeDisabled();
  expect(
    screen.getByText(/原操作没有匹配的回执|no matching receipt for your original operation/)
  ).toBeInTheDocument();
  expect(
    screen.queryByRole('button', {
      name: /重新确认保存结果|Confirm original operation|保存智能体|Save agent draft|AI调整|Continue in chat/,
    })
  ).not.toBeInTheDocument();
  expect(request).toHaveBeenCalledWith('_codebuddy/teams/draft', {
    id: base.id,
    source: candidateSource,
    operationId,
  });
  expect(
    request.mock.calls.some(
      ([method]) => method.endsWith('/apply-draft') || method.endsWith('/update-draft')
    )
  ).toBe(false);
});
