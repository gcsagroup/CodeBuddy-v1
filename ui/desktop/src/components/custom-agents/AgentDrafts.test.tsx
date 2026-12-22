import es from '../../i18n/messages/es.json';
import type { ReactElement } from 'react';
import { IntlProvider } from 'react-intl';
import zh from '../../i18n/messages/zh-CN.json';
import { fireEvent, render as baseRender, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { AgentDrafts } from './AgentDrafts';
import type { AgentConfigurationDraft, AgentProfile } from './agentApi';

const messages = Object.fromEntries(Object.entries(zh).map(([id, message]) => [id, message.defaultMessage]));
const render = (ui: ReactElement) => baseRender(ui, { wrapper: ({ children }) => <IntlProvider locale="zh-CN" messages={messages}>{children}</IntlProvider> });

const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('../../acp/acpConnection', () => ({ getAcpControlClient: async () => ({ extMethod: request }) }));
vi.mock('../../acp/providers', () => ({ acpReadModelThinkingSettings: async () => ({ options: ['low'], value: 'low' }) }));
vi.mock('../recipes/shared/RecipeModelSelector', () => ({ RecipeModelSelector: () => <span>模型目录</span> }));
const role: AgentProfile = { id: 'existing-role', revision: 2, name: '已有审查角色', avatar: 'app-logo', prompt: '只读核对', skills: [], tools: ['read'], mcpServers: [], capabilities: 'selected' };
const catalog = { skills: [], tools: [{ name: 'read' }, { name: 'write' }], mcpServers: [] };
function fixture(withTeam = false) {
  const id = crypto.randomUUID(), profile = { ...role, id: crypto.randomUUID(), revision: 0, name: '候选成员' };
  const draft: AgentConfigurationDraft = { id, revision: 1, status: 'pending', createdAt: new Date().toISOString(), profiles: [profile], teams: withTeam ? [{
    id: crypto.randomUUID(), revision: 0, name: '候选团队', avatar: 'app-logo', description: '', instructions: '合作核对', tags: [], examples: [],
    main: { id: 'main', role: { id: profile.id, revision: 1 }, duty: '协调', overrides: {} },
    members: [{ id: 'review', role: { id: role.id!, revision: 1 }, duty: '审查', overrides: {} }],
  }] : [] };
  request.mockImplementation(async method => method.endsWith('/drafts') ? { drafts: [draft] } : method.endsWith('/draft') ? { draft } : {});
  const props = { active: true, catalog, profiles: [role], avatars: ['app-logo', '🔬'], onSaved: vi.fn() };
  const mount = () => render(<AgentDrafts {...props} />);
  return { draft, props, mount };
}
beforeEach(() => { request.mockReset(); });

it('human confirmation uses the stable assigned identities, saves only and never selects or runs', async () => {
  const f = fixture(true); f.mount();
  await screen.findByText('候选团队'); fireEvent.click(screen.getByRole('button', { name: '检查草稿' }));
  await screen.findByLabelText('团队名称');
  expect(screen.queryByText('智能体配置')).toBeNull();
  expect(screen.queryByLabelText('角色指令')).toBeNull();
  fireEvent.change(screen.getByLabelText('团队名称'), { target: { value: '人工修正的团队' } });
  fireEvent.change(screen.getByLabelText('成员名称'), { target: { value: '本队策划' } });
  const tags = screen.getByLabelText('标签');
  fireEvent.change(tags, { target: { value: '横版2D' } });
  fireEvent.blur(tags);
  fireEvent.click(screen.getByRole('button', { name: '添加' }));
  fireEvent.change(screen.getByLabelText('示例任务 1'), { target: { value: '测试跳跃手感' } });
  const settings = screen.getByRole('button', { name: '成员设置' });
  expect(screen.queryByLabelText('成员指令')).toBeNull();
  fireEvent.click(settings);
  fireEvent.change(screen.getByLabelText('成员指令'), { target: { value: '不要保留' } });
  fireEvent.click(screen.getByRole('button', { name: '取消' }));
  fireEvent.click(screen.getByRole('button', { name: '放弃修改' }));
  fireEvent.click(settings);
  expect(screen.getByLabelText('成员指令')).toHaveValue(f.draft.profiles[0].prompt);
  fireEvent.change(screen.getByLabelText('成员指令'), { target: { value: '只做关卡规划' } });
  fireEvent.click(screen.getByRole('button', { name: '确定' }));
  expect(f.props.onSaved).not.toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: '恢复角色设置' })).toBeNull();
  let received: Record<string, unknown> | undefined;
  request.mockImplementation(async (method, input) => {
    if (method.endsWith('/apply-draft')) { received = structuredClone(input); return { profiles: [{ ...f.draft.profiles[0], revision: 1 }], teams: [{ ...f.draft.teams[0], name: '人工修正的团队', revision: 1 }] }; }
    return {};
  });
  fireEvent.click(screen.getByRole('button', { name: '确认保存' }));
  await waitFor(() => expect(f.props.onSaved).toHaveBeenCalledOnce());
  expect(received).toMatchObject({ teams: [{ tags: ['横版2D'], examples: ['测试跳跃手感'] }] });
  expect(received).toMatchObject({ id: f.draft.id, expectedRevision: 1, profiles: [f.draft.profiles[0]], teams: [{ id: f.draft.teams[0].id, revision: 0, main: { role: f.draft.teams[0].main.role, overrides: { name: '本队策划', prompt: '只做关卡规划' } } }] });
  expect(request.mock.calls.every(([method]) => !/select|prompt|session\/new/.test(method))).toBe(true);
  expect(screen.getByRole('status')).toHaveTextContent('没有启动任务');
});

it('an unknown ACK preserves edited content and the exact save command across close and remount', async () => {
  const f = fixture(), first = f.mount();
  fireEvent.click(await screen.findByRole('button', { name: '检查草稿' }));
  fireEvent.change(await screen.findByLabelText('名称'), { target: { value: '保留人工内容' } });
  let savedInput: Record<string, unknown> | undefined;
  request.mockImplementation(async (method, input) => {
    if (method.endsWith('/apply-draft')) { savedInput = structuredClone(input); throw Error('ACK lost'); }
    return method.endsWith('/drafts') ? { drafts: [f.draft] } : { draft: f.draft };
  });
  fireEvent.click(screen.getByRole('button', { name: '确认保存' }));
  await screen.findByText('ACK lost'); expect(screen.getByLabelText('名称')).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: '关闭并保留' })); first.unmount(); f.mount();
  fireEvent.click(await screen.findByRole('button', { name: '检查草稿' }));
  expect(await screen.findByLabelText('名称')).toHaveValue('保留人工内容');
  request.mockImplementation(async (method, input) => {
    expect(method).toBe('_codebuddy/teams/apply-draft'); expect(input).toEqual(savedInput);
    return { profiles: [{ ...f.draft.profiles[0], name: '保留人工内容', revision: 1 }], teams: [] };
  });
  fireEvent.click(screen.getByRole('button', { name: '重试确认保存' }));
  await waitFor(() => expect(f.props.onSaved).toHaveBeenCalledOnce());
});

it('changed source revisions require an explicit adoption, and a known rejection keeps the form editable', async () => {
  const f = fixture(true); f.mount(); fireEvent.click(await screen.findByRole('button', { name: '检查草稿' }));
  const adopt = await screen.findByRole('button', { name: '来源已变化，确认采用版本 2' });
  request.mockRejectedValueOnce(Object.assign(Error('Source changed'), { code: -32602 }));
  fireEvent.click(screen.getByRole('button', { name: '确认保存' })); await screen.findByText('Source changed');
  const first = request.mock.calls.find(([method]) => method.endsWith('/apply-draft'))![1];
  expect(first.teams[0].members[0].role.revision).toBe(1);
  expect(screen.getByLabelText('团队名称')).not.toBeDisabled(); fireEvent.click(adopt);
  request.mockImplementation(async (_method, input) => {
    expect(input.teams[0].members[0].role.revision).toBe(2); expect(input.operationId).not.toBe(first.operationId);
    return { profiles: [], teams: [{ ...f.draft.teams[0], revision: 1 }] };
  });
  fireEvent.click(screen.getByRole('button', { name: '确认保存' })); await waitFor(() => expect(f.props.onSaved).toHaveBeenCalledOnce());
});

it('closing keeps a candidate and explicit discard reports a concurrent successful save truthfully', async () => {
  const f = fixture(); f.mount(); fireEvent.click(await screen.findByRole('button', { name: '检查草稿' }));
  fireEvent.click(await screen.findByRole('button', { name: '关闭并保留' }));
  expect(request.mock.calls.some(([method]) => method.endsWith('/discard-draft'))).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: '检查草稿' })); await screen.findByLabelText('名称');
  fireEvent.click(screen.getByRole('button', { name: '丢弃草稿' }));
  request.mockImplementation(async (method, input) => {
    expect(method).toBe('_codebuddy/teams/discard-draft'); expect(input).toEqual({ id: f.draft.id, expectedRevision: 1 });
    return { draft: { ...f.draft, revision: 2, status: 'applied' } };
  });
  fireEvent.click(screen.getByRole('button', { name: '确认丢弃' }));
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('已经保存，未删除公共配置'));
  expect(f.props.onSaved).toHaveBeenCalledOnce();
});

it('a list refresh after switching tabs does not strand an in-flight confirmation in busy state', async () => {
  const f = fixture();
  let finish!: (result: { profiles: AgentProfile[]; teams: [] }) => void;
  const gate = new Promise<{ profiles: AgentProfile[]; teams: [] }>(resolve => { finish = resolve; });
  const view = f.mount(); fireEvent.click(await screen.findByRole('button', { name: '检查草稿' })); await screen.findByLabelText('名称');
  request.mockImplementation(async method => method.endsWith('/apply-draft') ? gate : { drafts: [f.draft] });
  fireEvent.click(screen.getByRole('button', { name: '确认保存' }));
  view.rerender(<AgentDrafts {...f.props} active={false} />); view.rerender(<AgentDrafts {...f.props} active />);
  finish({ profiles: [{ ...f.draft.profiles[0], revision: 1 }], teams: [] });
  await waitFor(() => expect(f.props.onSaved).toHaveBeenCalledOnce());
  expect(screen.getByRole('button', { name: '刷新' })).toBeEnabled();
  expect(screen.queryByText('正在处理…')).toBeNull();
});

it('a recovered applied receipt refreshes the public library and never resaves the old candidate', async () => {
  const f = fixture(); f.mount(); await screen.findByRole('button', { name: '检查草稿' });
  request.mockImplementation(async method => method.endsWith('/draft') ? { draft: { ...f.draft, status: 'applied', revision: 2 },
    result: { profiles: [{ ...f.draft.profiles[0], name: '真正保存的名称', revision: 1 }], teams: [] } } : {});
  fireEvent.click(screen.getByRole('button', { name: '检查草稿' }));
  await waitFor(() => expect(f.props.onSaved).toHaveBeenCalledOnce());
  expect(screen.getByRole('status')).toHaveTextContent('真正保存的名称');
  expect(request.mock.calls.some(([method]) => method.endsWith('/apply-draft'))).toBe(false);
});

it('localizes draft actions while preserving the author’s agent name and instructions', async () => {
  const { props, draft } = fixture();
  draft.profiles[0].name = 'Build Kit · QA';
  const spanish = Object.fromEntries(Object.entries(es).map(([id, m]) => [id, m.defaultMessage]));
  baseRender(
    <IntlProvider locale="es" messages={spanish}>
      <AgentDrafts {...props} />
    </IntlProvider>
  );
  await screen.findByText('Build Kit · QA');
  fireEvent.click(screen.getByRole('button', { name: 'Revisar borrador' }));
  expect(await screen.findByDisplayValue('Build Kit · QA')).toBeVisible();
  expect(screen.getByDisplayValue('只读核对')).toBeVisible();
});

it('syncs manual edits to the same team and reconciles a lost update receipt before allowing a save', async () => {
  const f = fixture(true), onAdjust = vi.fn();
  const initialDraft = { ...f.draft, sessionId: 'chat', origin: { callId: 'call' } };
  const first = render(<AgentDrafts {...f.props} initialDraft={initialDraft} onAdjust={onAdjust} />);
  fireEvent.change(screen.getByLabelText('团队名称'), { target: { value: '声音团队' } });
  request.mockRejectedValueOnce(new Error('offline'));
  fireEvent.click(screen.getByRole('button', { name: 'AI调整' }));
  await screen.findByText('offline');
  const op = request.mock.calls[0][1];
  expect(op).toMatchObject({ id: initialDraft.id, expectedRevision: 1, source: { sessionId: 'chat', callId: 'call' },
    changes: { teams: [{ name: '声音团队' }] } });
  expect(onAdjust).not.toHaveBeenCalled();
  first.unmount();
  request.mockResolvedValueOnce({ updateResult: { candidateId: initialDraft.id, revision: 2 } });
  render(<AgentDrafts {...f.props} initialDraft={{ ...initialDraft, revision: 2, teams: op.changes.teams }} onAdjust={onAdjust} />);
  await waitFor(() => expect(screen.getByLabelText('团队名称')).toBeEnabled());
  expect(request.mock.calls[1][1].operationId).toBe(op.operationId);
  expect(request).toHaveBeenCalledTimes(2);
});
