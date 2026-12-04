import type { ReactElement } from 'react';
import { IntlProvider } from 'react-intl';
import zh from '../../i18n/messages/zh-CN.json';
import de from '../../i18n/messages/de.json';
import { AppEvents } from '../../constants/events';
import { act, fireEvent, render as baseRender, screen, waitFor } from '@testing-library/react';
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
it('saves persona, avatar and capability lists without binding a model', async () => {
  render(<CustomAgents />);
  await waitFor(() => expect(screen.getByRole('button', { name: '新建智能体' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: '新建智能体' }));
  const footer = screen.getByRole('button', { name: '保存' }).parentElement!;
  expect(footer.querySelectorAll('button')).toHaveLength(2);
  expect(screen.getByRole('button', { name: '取消' })).toHaveClass('border');
  expect(screen.getByRole('button', { name: '保存' })).toHaveClass('border');
  fireEvent.change(screen.getByLabelText('名称'), { target: { value: '写作搭档' } });
  expect(screen.queryByLabelText('模型')).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('人设提示词'), { target: { value: '简明、严谨。' } });
  expect(screen.queryByLabelText('能力配置')).not.toBeInTheDocument();
  expect(screen.queryByRole('group', { name: /可用工具/ })).not.toBeInTheDocument();
  fireEvent.click(screen.getByText('头像', { selector: 'summary' }));
  fireEvent.click(screen.getByRole('button', { name: '头像 📚' }));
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
  await user.click(screen.getByRole('button', { name: '自定义' }));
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
  await user.click(screen.getByRole('button', { name: '自定义' }));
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
  await user.click(screen.getByRole('button', { name: '自定义' }));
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
  await user.click(screen.getByRole('button', { name: '自定义' }));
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
  await user.click(screen.getByRole('button', { name: '自定义' }));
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
  await user.click(screen.getByRole('button', { name: '自定义' }));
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
  await user.click(screen.getByRole('button', { name: '自定义' }));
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
  await user.click(screen.getByRole('button', { name: '自定义' }));
  await user.click(screen.getByRole('button', { name: '概览' }));
  await user.click(screen.getByRole('button', { name: '立即使用' }));
  await waitFor(() => expect(getNextChatAgent()).toBe(preset.profile.id));
  expect(request.mock.calls.some(([method]) => method.endsWith('/save'))).toBe(false);
  expect(preset.tags).toEqual(['组件开发', '交互实现']);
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
  fireEvent.click(screen.getByRole('button', { name: '取消' }));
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
  'returns a team example as an editable draft to its target %s without sending it',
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
        `/codepro/pair${sessionId ? `?resumeSessionId=${sessionId}` : ''}`,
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
it('does not offer a model binding in the property form and preserves drafts on failure', async () => {
  render(<CustomAgents />);
  fireEvent.click(await screen.findByRole('button', { name: '新建智能体' }));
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
  fireEvent.click(screen.getByRole('button', { name: '自定义' }));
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
  render(<CustomAgents />);
  fireEvent.click(await screen.findByRole('button', { name: '新建智能体' }));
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
        ? { profiles: [], avatars: ['📚'] }
        : method.endsWith('/catalog')
          ? catalog
          : {}
  );
  const view = baseRender(
    <IntlProvider locale="en" messages={{}}>
      <CustomAgents />
    </IntlProvider>
  );
  fireEvent.click(await screen.findByRole('button', { name: 'New agent' }));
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
  await user.click(screen.getByRole('button', { name: '自定义' }));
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
  expect(screen.getByText(preset.description)).toBeVisible();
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
    fireEvent.click(screen.getByRole('button', { name: '自定义' }));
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
  render(<CustomAgents />);
  fireEvent.click(await screen.findByRole('button', { name: '新建智能体' }));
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
  fireEvent.click(screen.getByRole('button', { name: '自定义' }));
  fireEvent.change(screen.getByRole('textbox', { name: '名称' }), { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: '概览' }));
  fireEvent.click(screen.getByRole('button', { name: '保存并应用' }));
  await waitFor(() => expect(screen.getByRole('textbox', { name: '名称' })).toHaveFocus());
  expect(
    request.mock.calls.some(([method]) => method.endsWith('/save') || method.endsWith('/select'))
  ).toBe(false);
});

it('validates edited template fields before applying a starter request', async () => {
  request.mockImplementation(async (method) =>
    method.endsWith('/list') ? { profiles: [], avatars: ['🦊'] } : { ...catalog, presets: [preset] }
  );
  render(<CustomAgents />);
  fireEvent.click(await screen.findByRole('button', { name: '查看智能体 前端开发工程师' }));
  fireEvent.click(screen.getByRole('button', { name: '自定义' }));
  fireEvent.change(screen.getByRole('textbox', { name: '名称' }), { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: '概览' }));
  fireEvent.click(screen.getByRole('button', { name: /应用智能体并填入草稿：帮我用项目现有组件/ }));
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
  await user.click(screen.getByRole('button', { name: '自定义' }));
  await user.clear(screen.getByRole('textbox', { name: '名称' }));
  await user.type(screen.getByRole('textbox', { name: '名称' }), '保留草稿');
  await user.click(screen.getByText('模型与思考', { selector: 'summary span' }));
  const provider = await screen.findByRole('combobox', { name: '提供商（可选）' });
  await user.click(provider);
  await screen.findByRole('listbox');
  await user.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('listbox')).not.toBeInTheDocument());
  expect(screen.getByRole('dialog')).toBeVisible();
  expect(screen.getByRole('textbox', { name: '名称' })).toHaveValue('保留草稿');
  await user.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(
    request.mock.calls.some(([method]) => method.endsWith('/save') || method.endsWith('/select'))
  ).toBe(false);
});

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
  await user.click(screen.getByRole('button', { name: '自定义' }));
  await user.click(screen.getByText('人设提示词', { selector: 'summary span' }));
  const prompt = screen.getByRole('textbox', { name: '人设提示词' });
  await user.click(prompt);
  await user.type(prompt, '新增说明');
  expect(prompt).toHaveFocus();
});

it('focuses a directly opened create form after its catalog finishes loading', async () => {
  route.state = { section: 'create' };
  let finish!: (value: unknown) => void;
  request.mockImplementation(async (method: string) =>
    method.endsWith('/catalog')
      ? new Promise((resolve) => {
          finish = resolve;
        })
      : { profiles: [], avatars: ['📚'] }
  );
  render(<CustomAgents />);
  await waitFor(() => expect(finish).toBeTypeOf('function'));
  await act(async () => {
    finish(catalog);
  });
  await waitFor(() => expect(screen.getByRole('textbox', { name: '名称' })).toHaveFocus());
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
