import { fireEvent, render, screen, waitFor, cleanup } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { WorkgroupStatus } from './WorkgroupStatus';

const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('react-intl', () => ({ useIntl: () => ({ locale: 'zh-CN' }) }));
vi.mock('./agentApi', () => ({ teamRequest: request }));
afterEach(() => { cleanup(); request.mockReset(); });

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
  await screen.findByText('主 Agent 尚未派发任务。');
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
