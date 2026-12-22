import type { ReactElement } from 'react';
import { IntlProvider } from 'react-intl';
import zh from '../../i18n/messages/zh-CN.json';
import { act, fireEvent, render as baseRender, screen, waitFor, cleanup } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { WorkgroupStatus } from './WorkgroupStatus';

const { request } = vi.hoisted(() => ({ request: vi.fn() }));
const messages = Object.fromEntries(Object.entries(zh).map(([id, m]) => [id, m.defaultMessage]));
const render = (ui: ReactElement) => baseRender(ui, { wrapper: ({ children }) => <IntlProvider locale="zh-CN" messages={messages}>{children}</IntlProvider> });
vi.mock('./agentApi', () => ({ teamRequest: request }));
afterEach(() => { cleanup(); request.mockReset(); });

it('shows member activity without claiming no assignments when there are no task rows', async () => {
  request.mockResolvedValue({ state: {
    members: [
      { id: 'root', name: 'lead', status: 'inactive', lastTurnReason: 'completed' },
      { id: 'dev', name: 'member-1', displayName: '前端', status: 'inactive', lastTurnReason: 'completed', leadReceivedEndNotice: true },
    ],
    tasks: [],
    messages: [],
  } });
  render(<WorkgroupStatus sessionId="direct-work" />);
  fireEvent.click(screen.getByRole('button', { name: '协作进度' }));
  await screen.findByText('负责人收到过回合结束通知');
  expect(screen.queryByText(/尚未派发任务/)).not.toBeInTheDocument();
});

it.each([
  ['aborted', '本轮已停止', '已分派，执行已停止'],
  ['error', '执行失败', '已分派，执行失败'],
  ['limited', '达到输出限制', '已分派，达到输出限制'],
  ['interrupted', '已中断', '已分派，已中断'],
  ['blocked', '受阻', '已分派，受阻'],
])('keeps the assignment but shows the actual %s end of an inactive member turn', async (lastTurnReason, label, taskLabel) => {
  request.mockResolvedValue({ state: {
    members: [
      { id: 'root', name: 'lead', status: 'inactive', lastTurnReason: 'completed' },
      { id: 'dev', name: 'member-1', displayName: '前端', status: 'inactive', lastTurnReason, leadReceivedEndNotice: true },
    ],
    messages: [],
    tasks: [{ id: 'check', subject: '检查保存', status: 'in_progress', ownerName: 'member-1', blockedBy: [] }],
  } });
  render(<WorkgroupStatus sessionId="paused-turn" />);
  fireEvent.click(screen.getByRole('button', { name: '协作进度' }));
  await screen.findByText('检查保存 · ' + taskLabel);
  expect(screen.getByText('负责人收到过回合结束通知').closest('li')).toHaveTextContent(label);
  expect(screen.getByText('已验收 0 / 1')).toBeInTheDocument();
  expect(screen.queryByText('已向负责人发消息')).not.toBeInTheDocument();
});

it('shows a handoff and a member reply without treating a failure or unconfirmed proof as acceptance', async () => {
  request.mockResolvedValue({ state: {
    members: [
      { id: 'root', name: 'lead', status: 'idle' },
      { id: 'first', name: 'author', displayName: '开发', status: 'failed' },
      { id: 'second', name: 'review', displayName: '复测', status: 'idle', leadReceivedEndNotice: true },
    ],
    messages: [{ id: 'm', from: 'first', to: 'root', text: '正在排查。' }],
    tasks: [
      { id: 'a', subject: '修复', status: 'completed', acceptance: {}, blockedBy: [],
        handoff: { previousOwner: 'first', target: 'review', reason: '原成员中断' } },
      { id: 'b', subject: '回归', status: 'completed', acceptance: {}, acceptanceCurrent: true, blockedBy: [] },
    ],
  } });
  render(<WorkgroupStatus sessionId="handoff" />);
  fireEvent.click(screen.getByRole('button', { name: '协作进度' }));
  await screen.findByText('任务交接 · 开发 → 复测');
  expect(screen.getByText('成员执行失败')).toBeInTheDocument();
  expect(screen.getByText('已向负责人发消息').closest('li')).toHaveTextContent('开发');
  expect(screen.getByText('负责人收到过回合结束通知').closest('li')).toHaveTextContent('复测');
  expect(screen.getByText('修复 · 验收有效性未确认')).toBeInTheDocument();
  expect(screen.getByText('回归 · 已验收')).toBeInTheDocument();
  expect(screen.getByText('已验收 1 / 2')).toBeInTheDocument();
});

it('labels the original handoff revision separately from an accepted delivery', async () => {
  request.mockResolvedValue({ state: {
    members: [
      { id: 'first', name: 'worker1', displayName: '原工程师', status: 'idle' },
      { id: 'second', name: 'worker2', displayName: '接手人', status: 'idle' },
    ],
    messages: [],
    tasks: [{ id: 'a', revision: 5, subject: '修复', status: 'completed', blockedBy: [],
      acceptance: {}, acceptanceCurrent: true,
      handoff: { revision: 3, previousOwner: 'first', target: 'worker2', reason: '原成员已退出' } }],
  } });
  render(<WorkgroupStatus sessionId="settled-handoff" />);
  fireEvent.click(screen.getByRole('button', { name: '协作进度' }));
  fireEvent.click(await screen.findByText('任务交接 · 原工程师 → 接手人 · r3'));
  expect(screen.getByText('原成员已退出')).toBeVisible();
  expect(screen.getByText('修复 · 已验收')).toBeInTheDocument();
  expect(screen.getByText('已验收 1 / 1')).toBeInTheDocument();
});

it('withdraws an old pass on refresh failure and checks the current receipt after recovery', async () => {
  const state = (current: boolean) => ({ state: { goalPhase: 'complete', members: [], messages: [],
    tasks: [{ id: 'one', subject: '设置', status: 'completed', acceptance: {}, acceptanceCurrent: current, blockedBy: [] }] } });
  request.mockResolvedValueOnce(state(true)).mockRejectedValueOnce(new Error('offline')).mockResolvedValue(state(false));
  vi.useFakeTimers();
  try {
    render(<WorkgroupStatus sessionId="refresh" />);
    fireEvent.click(screen.getByRole('button', { name: '协作进度' }));
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(screen.getByText('目标已完成')).toBeInTheDocument();
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    expect(screen.getByRole('alert')).toHaveTextContent('offline');
    expect(screen.queryByText('目标已完成')).not.toBeInTheDocument();
    expect(screen.queryByText('已验收 1 / 1')).not.toBeInTheDocument();
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByText('仍需核对验收')).toBeInTheDocument();
    expect(screen.getByText('设置 · 验收已失效，需要复验')).toBeInTheDocument();
  } finally {
    vi.useRealTimers();
  }
});

it('keeps current task acceptance separate from a stale completed goal review', async () => {
  request.mockResolvedValue({state:{goalPhase:'complete',finalReviewCurrent:false,members:[],messages:[],
    tasks:[{id:'source',subject:'修后列表',status:'completed',acceptance:{},acceptanceCurrent:true,blockedBy:[]}]}});
  render(<WorkgroupStatus sessionId="repaired-after-completion" />);
  fireEvent.click(screen.getByRole('button',{name:'协作进度'}));
  await screen.findByText('已验收 1 / 1');
  expect(screen.getByText('仍需核对验收')).toBeInTheDocument();
  expect(screen.queryByText('目标已完成')).not.toBeInTheDocument();
});

it('shows submission separately from acceptance and displays stale acceptance honestly', async () => {
  request.mockResolvedValue({ state: {
    members: [{ id: 'root', name: 'lead', status: 'idle' }, { id: 'worker', name: 'member', displayName: '开发成员', status: 'inactive', model: 'fixed-model' }],
    tasks: [
      { id: 'one', revision: 2, subject: '接口', status: 'in_progress', submission: {}, acceptance: null, blockedBy: [] },
      { id: 'two', revision: 4, subject: '页面', status: 'completed', acceptance: {}, acceptanceCurrent: false, blockedBy: ['one'] },
    ], messages: [{ id: 'message', from: 'worker', to: 'root', text: '接口已提交，请实际检查。' }],
  } });
  const view = render(<WorkgroupStatus sessionId="chat" />);
  expect(request).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '协作进度' }));
  await screen.findByText('接口 · 已提交，待验收');
  expect(screen.getByText('页面 · 验收已失效，需要复验')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('tab', { name: /成员消息/ }));
  expect(screen.getByText('开发成员 → 主 Agent')).toBeInTheDocument();
  expect(screen.getAllByText('接口已提交，请实际检查。').length).toBeGreaterThan(0);
  expect(request).toHaveBeenCalledWith('status', { sessionId: 'chat' });
  fireEvent.click(screen.getByRole('button', { name: '关闭' }));
  expect(screen.queryByRole('dialog', { name: '团队协作进度' })).not.toBeInTheDocument();
  view.unmount();
});

it('keeps long messages collapsed and names the panel as team collaboration', async () => {
  const text = 'Team message from member-internal-id: Your task task-3 is already assigned. Do not claim it again. Read its current requirements and revision. Implementation ownership of review sources stays unchanged.\n' + '接口说明与验证结果。'.repeat(100);
  request.mockResolvedValue({ state: { members: [], tasks: [], messages: [{ id: 'long', from: 'a', to: 'b', text }] } });
  render(<WorkgroupStatus sessionId="long-message" />);
  fireEvent.click(screen.getByRole('button', { name: '协作进度' }));
  await screen.findByRole('tab', { name: /成员消息/ });
  expect(screen.queryByText(/尚未派发任务/)).not.toBeInTheDocument();
  expect(screen.getByRole('dialog', { name: '团队协作进度' })).toBeInTheDocument();
  expect(screen.queryByText(/群聊/)).not.toBeInTheDocument();
  fireEvent.keyDown(screen.getByRole('tab', { name: '分工与任务' }), { key: 'ArrowRight' });
  expect(screen.getByRole('tab', { name: /成员消息/ })).toHaveFocus();
  expect(screen.getByText(/^接口说明与验证结果/)).toBeInTheDocument();
  expect(screen.getByText(text.replace('\n', ' ')).closest('details')).not.toHaveAttribute('open');
  fireEvent.click(screen.getByText('展开原文'));
  expect(screen.getByText(text.replace('\n', ' ')).closest('details')).toHaveAttribute('open');
});

it('does not display a previous conversation response after switching', async () => {
  let resolve!: (value: unknown) => void;
  request.mockImplementationOnce(() => new Promise(done => { resolve = done; })).mockResolvedValue({ state: { members: [], tasks: [], messages: [] } });
  const view = render(<WorkgroupStatus sessionId="old" />);
  fireEvent.click(screen.getByRole('button', { name: '协作进度' }));
  view.rerender(<WorkgroupStatus sessionId="new" />);
  await waitFor(() => expect(request).toHaveBeenCalledWith('status', { sessionId: 'new' }));
  resolve({ state: { members: [], tasks: [{ id: 'old', subject: '旧对话私有任务', blockedBy: [] }], messages: [] } });
  await screen.findByText('主 Agent 尚未派发任务。');
  expect(screen.queryByText(/旧对话私有任务/)).not.toBeInTheDocument();
});

it('distinguishes settled auxiliary reviews from artifact acceptance and stale source evidence', async () => {
  request.mockResolvedValue({ state: { members: [], messages: [], tasks: [
    {id:'review',subject:'辅助审查',status:'completed',reviewActivity:{sources:[{taskId:'source'}]},reviewSettlementCurrent:true,acceptance:null,blockedBy:[]},
    {id:'stale',subject:'旧审查',status:'completed',reviewActivity:{sources:[{taskId:'changed'}]},reviewSettlementCurrent:false,acceptance:null,blockedBy:[]},
    {id:'pending',subject:'报告核验',status:'in_progress',reviewActivity:{sources:[{taskId:'report'}]},reviewSettlementCurrent:false,acceptance:null,blockedBy:[]},
    {id:'report',subject:'正式报告',status:'completed',acceptance:null,blockedBy:[]},
  ]} });
  render(<WorkgroupStatus sessionId="review-chat" />);
  fireEvent.click(screen.getByRole('button', {name:'协作进度'}));
  await screen.findByText('辅助审查 · 审查活动已结束');
  expect(screen.getByText('旧审查 · 源任务验收已失效，需要复验')).toBeInTheDocument();
  expect(screen.getByText('报告核验 · 审查活动进行中')).toBeInTheDocument();
  expect(screen.getByText('正式报告 · 缺少验收记录')).toBeInTheDocument();
});

it('keeps accepted delivery distinct from final verification and reports partial usage', async () => {
  request.mockResolvedValue({ state: {
    goalPhase: 'active', finalReviewCurrent: false,
    activity: {repeatCount:1,recent:[{time:1200,memberId:'b',memberChanged:true,writeObserved:true,previousExit:1}]},
    members: [
      {id:'a',name:'lead',status:'idle',usage:{tokens:120,missing:0}},
      {id:'b',name:'qa',status:'running',usage:{tokens:80,missing:1},lastIssue:{time:1100,code:'TOOL_CALL_REPETITION'}},
    ],
    tasks: [{id:'source',subject:'接口',status:'completed',acceptance:{},acceptanceCurrent:true,blockedBy:[]}],
    messages: [],
  } });
  render(<WorkgroupStatus sessionId="verification" />);
  fireEvent.click(screen.getByRole('button', {name:'协作进度'}));
  await screen.findByText('最终核对中');
  expect(screen.getByText('已拦截重复调用')).toBeInTheDocument();
  fireEvent.click(screen.getByText(/相同命令再次执行/));
  expect(screen.getByText(/换人执行 .*期间有写入 .*上次退出码 1/)).toBeVisible();
  expect(screen.getByText(/负责人 120 .*全队含负责人 ≥200/)).toBeInTheDocument();
  expect(screen.queryByText('目标已完成')).not.toBeInTheDocument();
});
