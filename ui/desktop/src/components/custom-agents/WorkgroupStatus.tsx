import { useEffect, useId, useState } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { Users, ListChecks, MessageSquare, X, ChevronDown } from 'lucide-react';
import { useIntl } from 'react-intl';
import { selectNativeText } from '../../utils/nativeLocalization';
import { teamRequest, type AgentTeam } from './agentApi';

interface WorkgroupState {
  activity?: {
    repeatCount: number;
    recent: {
      memberId: string;
      time: number;
      previousExit?: number;
      memberChanged: boolean;
      writeObserved: boolean;
    }[];
  };
  goalPhase?: string;
  finalReviewCurrent?: boolean;
  members: {
    id: string;
    name: string;
    displayName?: string;
    slotId?: string;
    status: string;
    lastTurnReason?: string;
    model?: string;
    leadReceivedMessage?: boolean;
    leadReceivedEndNotice?: boolean;
    usage?: { tokens: number; missing: number };
    lastIssue?: { time: number; tool?: string; code?: string };
  }[];
  tasks: {
    id: string;
    revision: number;
    historical?: boolean;
    submissionCurrent?: boolean;
    subject: string;
    status: string;
    ownerName?: string;
    handoff?: { revision?: number; previousOwner: string | null; target: string; reason: string } | null;
    writeScopes?: string[];
    submission: { artifacts?: { path: string }[] } | null;
    acceptance: {
      artifacts?: { path: string }[];
      checks?: { sessionId: string; callId: string }[];
    } | null;
    acceptanceCurrent?: boolean;
    reviewActivity?: { sources?: { taskId: string }[] };
    reviewSettlementCurrent?: boolean;
    blockedBy: string[];
  }[];
  messages: { id: string; time?: number; from: string; to: string; text: string }[];
}
export function WorkgroupStatus({ sessionId, team }: { sessionId: string; team?: AgentTeam }) {
  const { locale } = useIntl();
  const t = (en: string, cn: string, tw: string) => selectNativeText(locale, en, cn, tw);
  const statuses: Record<string, string> = {
    idle: t('Idle', '空闲', '閒置'),
    inactive: t('Turn ended', '已结束本轮', '本輪結束'),
    busy: t('Working', '执行中', '執行中'),
    running: t('Working', '执行中', '執行中'),
    provisioning: t('Starting', '启动中', '啟動中'),
    failed: t('Failed', '执行失败', '執行失敗'),
    aborted: t('Turn stopped', '本轮已停止', '本輪已停止'),
    interrupted: t('Interrupted', '已中断', '已中斷'),
    blocked: t('Blocked', '受阻', '受阻'),
    limited: t('Output limit reached', '达到输出限制', '已達輸出限制'),
    pending: t('Unassigned', '待领取', '待領取'),
    in_progress: t('In progress', '进行中', '進行中'),
  };
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<WorkgroupState | null>(null);
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [tab, setTab] = useState<'tasks' | 'messages'>('tasks');
  const panelId = useId();
  const unavailableMessage = t('Status unavailable', '无法读取协作状态', '無法讀取協作狀態');
  useEffect(() => {
    if (!open) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    setState(null);
    setLoaded(false);
    setError('');
    const refresh = async () => {
      try {
        const result = await teamRequest<{ state: WorkgroupState | null }>('status', { sessionId });
        if (active) {
          setState(result.state);
          setLoaded(true);
          setError('');
        }
      } catch (cause) {
        if (active) {
          setState(null);
          setError(cause instanceof Error && cause.message ? `${unavailableMessage} · ${cause.message}` : unavailableMessage);
        }
      } finally {
        if (active) timer = setTimeout(() => void refresh(), 2000);
      }
    };
    void refresh();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [open, sessionId, unavailableMessage]);
  const memberById = (id: string) => state?.members.find(item => item.id === id || item.name === id);
  const memberStatus = (member: WorkgroupState['members'][number]) => {
    if (['inactive', 'idle', 'failed'].includes(member.status)) {
      if (member.lastTurnReason === 'error') return 'failed';
      if (member.lastTurnReason && ['aborted', 'interrupted', 'blocked', 'limited'].includes(member.lastTurnReason))
        return member.lastTurnReason;
    }
    return member.status;
  };
  const name = (id: string) => {
    const member = memberById(id);
    const slot = member?.slotId && team?.members.find(item => item.id === member.slotId);
    if (slot) return slot.overrides.name ?? slot.profile.name;
    return (
      member?.displayName ??
      (member?.name === 'lead'
        ? (team?.main?.overrides?.name ??
          team?.main?.profile?.name ??
          t('Lead', '主 Agent', '主 Agent'))
        : member?.name) ??
      id
    );
  };
  const members = state?.members ?? [];
  const tasks = (state?.tasks ?? []).filter((task) => !task.historical);
  const deliveries = tasks.filter((task) => !task.reviewActivity);
  // The native board validates the receipt against the current artifacts and reviewers.
  const settled = (task: WorkgroupState['tasks'][number]) =>
    task.status === 'completed' && (task.reviewActivity
      ? task.reviewSettlementCurrent === true
      : Boolean(task.acceptance && task.acceptanceCurrent === true));
  const accepted = deliveries.filter(settled).length;
  const allAccepted = deliveries.length > 0 && tasks.every(settled);
  const issues = members
    .flatMap((member) => (member.lastIssue ? [{ member, ...member.lastIssue }] : []))
    .sort((a, b) => b.time - a.time);
  const latest = issues[0];
  const total = members.reduce((sum, member) => sum + (member.usage?.tokens ?? 0), 0);
  const incomplete = members.some((member) => !member.usage || member.usage.missing > 0);
  const lead = members.find((member) => member.name === 'lead');
  const sentMessages = new Set(state?.messages.filter(message => message.to === lead?.id).map(message => message.from));
  const activeMembers = members.filter((member) =>
    ['busy', 'running', 'provisioning'].includes(member.status)
  );
  function stageLabel() {
    if (!activeMembers.length && lead && memberStatus(lead) === 'aborted')
      return t('Team turn stopped', '团队本轮已停止', '團隊本輪已停止');
    if (members.some(member => memberStatus(member) === 'failed'))
      return t('Member failed', '成员执行失败', '成員執行失敗');
    if (state?.goalPhase === 'paused') return t('Paused', '目标已暂停', '目標已暫停');
    if (state?.goalPhase === 'complete') {
      if (state.finalReviewCurrent === false || tasks.some(task => !settled(task)))
        return t('Verification needed', '仍需核对验收', '仍需核對驗收');
      if (!activeMembers.length) return t('Goal complete', '目标已完成', '目標已完成');
    }
    if (allAccepted && state?.goalPhase === 'active') {
      return state.finalReviewCurrent
        ? t('Finishing', '正在收尾', '正在收尾')
        : t('Final verification', '最终核对中', '最終核對中');
    }
    return activeMembers.length
      ? activeMembers.map(member => name(member.id)).join(' · ') + ' ' + statuses.running
      : t('Team activity', '协作记录', '協作記錄');
  }
  const stage = stageLabel();
  const taskStatus = (task: WorkgroupState['tasks'][number]) => {
    if (task.status === 'in_progress' && task.ownerName && !task.submission && !task.acceptance) {
      const owner = memberById(task.ownerName);
      const status = owner && memberStatus(owner);
      if (status === 'aborted')
        return t('Assigned, execution stopped', '已分派，执行已停止', '已分派，執行已停止');
      if (status === 'failed')
        return t('Assigned, execution failed', '已分派，执行失败', '已分派，執行失敗');
      if (status && ['interrupted', 'blocked', 'limited'].includes(status))
        return t('Assigned, ', '已分派，', '已分派，') + statuses[status];
    }
    if (task.reviewActivity)
      return settled(task)
        ? t('Review ended', '审查活动已结束', '審查活動已結束')
        : task.status === 'completed'
          ? t('Source needs recheck', '源任务验收已失效，需要复验', '來源任務驗收已失效，需要複驗')
          : t('Reviewing', '审查活动进行中', '審查活動進行中');
    if (task.acceptanceCurrent === false)
      return t('Recheck needed', '验收已失效，需要复验', '驗收已失效，需要複驗');
    if (task.acceptance) return settled(task)
      ? t('Accepted', '已验收', '已驗收')
      : t('Acceptance unconfirmed', '验收有效性未确认', '驗收有效性未確認');
    if (task.submissionCurrent === false)
      return t('Submission changed', '提交内容已变化', '提交內容已變更');
    if (task.submission) return t('Awaiting acceptance', '已提交，待验收', '已提交，待驗收');
    return task.status === 'completed'
      ? t('No acceptance record', '缺少验收记录', '缺少驗收記錄')
      : (statuses[task.status] ?? task.status);
  };
  const toolLabels: Record<string, string> = {
    pwsh: t('Command', '执行命令', '執行命令'),
    bash: t('Command', '执行命令', '執行命令'),
    read: t('Read file', '读取文件', '讀取檔案'),
    team_task_cancel: t('Cancel task', '撤销任务', '撤銷任務'),
    team_task_verify: t('Verify task', '任务复核', '任務複核'),
    team_task_review: t('Assign review', '分派复核', '分派複核'),
    team_task_accept: t('Accept task', '任务验收', '任務驗收'),
    team_goal_verify: t('Final review', '最终核对', '最終核對'),
    update_goal: t('Update goal', '更新目标', '更新目標'),
  };
  const taskTitle = (task: WorkgroupState['tasks'][number]) => {
    // Translate only the built-in title. Keep custom review titles intact.
    if (!task.reviewActivity?.sources?.length || task.subject !== 'Independent review')
      return task.subject;
    const sources = task.reviewActivity.sources.map(
      ({ taskId }) => state?.tasks.find((item) => item.id === taskId)?.subject
    );
    return sources.every(Boolean)
      ? t('Independent review', '独立复核', '獨立複核') + ' · ' + sources.join(' / ')
      : task.subject;
  };
  const taskRows = [...deliveries, ...tasks.filter((task) => task.reviewActivity)];
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button
          type="button"
          className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2 text-text-secondary transition-colors hover:bg-background-secondary hover:text-text-primary"
        >
          <Users size={15} aria-hidden />
          {t('Progress', '协作进度', '協作進度')}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content side="top" align="end" sideOffset={8} collisionPadding={12} asChild>
          <section
            aria-label={t('Team progress', '团队协作进度', '團隊協作進度')}
            className="codepro-team-progress z-[calc(var(--toastify-z-index,9999)+1)] flex h-[min(34rem,70vh,var(--radix-popover-content-available-height))] w-[min(29rem,calc(100vw-24px))] flex-col overflow-y-auto overscroll-contain rounded-2xl border border-border bg-background-primary text-sm text-text-primary shadow-xl"
          >
            <header className="sticky top-0 z-10 flex shrink-0 items-center justify-between gap-3 bg-background-primary px-4 pt-3">
              <h2 className="truncate font-semibold">
                {team?.name || t('Team collaboration', '团队协作', '團隊協作')}
              </h2>
              <button
                type="button"
                aria-label={t('Close', '关闭', '關閉')}
                className="rounded-lg p-1.5 text-text-secondary hover:bg-background-secondary"
                onClick={() => setOpen(false)}
              >
                <X size={17} aria-hidden />
              </button>
            </header>
            {error && (
              <p role="alert" className="shrink-0 break-words px-4 py-3 text-red-600">
                {error}
              </p>
            )}
            {!state && !error && (
              <p role="status" className="px-4 py-8 text-center text-text-secondary">
                {loaded
                  ? t('Preparing the team', '正在准备团队', '正在準備團隊')
                  : t('Loading…', '正在读取执行记录…', '正在讀取執行記錄…')}
              </p>
            )}
            {state && (
              <>
                <div className="codepro-team-overview shrink-0 px-4 pt-1">
                  <div className="flex items-center justify-between gap-2 text-xs text-text-secondary">
                    <span className="truncate font-medium text-text-primary" title={stage}>
                      {stage}
                    </span>
                    <span className="shrink-0 tabular-nums">
                      {deliveries.length
                        ? t('Accepted', '已验收', '已驗收') +
                          ' ' +
                          accepted +
                          ' / ' +
                          deliveries.length
                        : t('No tasks yet', '尚未派发任务', '尚未派發任務')}
                    </span>
                  </div>
                  <div
                    className="mb-3 mt-2 h-1 overflow-hidden rounded-full bg-background-secondary"
                    aria-hidden
                  >
                    <div
                      className="h-full rounded-full bg-text-primary"
                      style={{
                        width: (deliveries.length ? (accepted / deliveries.length) * 100 : 0) + '%',
                      }}
                    />
                  </div>
                  {latest && (
                    <div className="mb-2 flex items-center justify-between gap-2 text-xs text-text-secondary">
                      <span className="truncate">
                        {t('Last exception', '最近异常', '最近異常')} · {name(latest.member.id)} ·{' '}
                        {new Date(latest.time).toLocaleTimeString()}
                      </span>
                      <span className="truncate" title={latest.tool ?? latest.code}>
                        {latest.code === 'TOOL_CALL_REPETITION'
                          ? t('Duplicate batch blocked', '已拦截重复调用', '已攔截重複呼叫')
                          : (toolLabels[latest.tool ?? ''] ?? latest.tool ?? latest.code)}
                      </span>
                    </div>
                  )}
                  <div
                    role="tablist"
                    aria-label={t('Team activity', '协作内容', '協作內容')}
                    className="flex gap-1 rounded-lg bg-background-secondary p-1"
                    onKeyDown={(event) => {
                      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
                      event.preventDefault();
                      const next =
                        event.key === 'Home'
                          ? 'tasks'
                          : event.key === 'End'
                            ? 'messages'
                            : tab === 'tasks'
                              ? 'messages'
                              : 'tasks';
                      setTab(next);
                      const tabs = event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]');
                      tabs[next === 'tasks' ? 0 : 1]?.focus();
                    }}
                  >
                    {(
                      [
                        {
                          key: 'tasks',
                          label: t('Tasks', '分工与任务', '分工與任務'),
                          icon: ListChecks,
                        },
                        {
                          key: 'messages',
                          label: t('Messages', '成员消息', '成員訊息'),
                          icon: MessageSquare,
                        },
                      ] as const
                    ).map(({ key, label, icon: Icon }) => (
                      <button
                        key={key}
                        type="button"
                        role="tab"
                        id={`${panelId}-${key}`}
                        aria-controls={panelId}
                        tabIndex={tab === key ? 0 : -1}
                        aria-selected={tab === key}
                        onClick={() => setTab(key)}
                        className={`flex flex-1 items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs ${tab === key ? 'bg-background-primary font-medium text-text-primary shadow-sm' : 'text-text-secondary hover:text-text-primary'}`}
                      >
                        <Icon size={14} aria-hidden />
                        {label}
                        {key === 'messages' && (
                          <span className="tabular-nums">{state.messages.length}</span>
                        )}
                      </button>
                    ))}
                  </div>
                </div>
                <div
                  key={tab}
                  role="tabpanel"
                  tabIndex={0}
                  id={panelId}
                  aria-labelledby={`${panelId}-${tab}`}
                  className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3 [overflow-wrap:anywhere]"
                >
                  {tab === 'tasks' ? (
                    <>
                      {!tasks.length && (
                        <p className="py-4 text-center text-text-secondary">
                          {t(
                            'The lead has not assigned tasks yet.',
                            '主 Agent 尚未派发任务。',
                            '主 Agent 尚未派發任務。'
                          )}
                        </p>
                      )}
                      <ul className="divide-y divide-border">
                        {taskRows.map((task) => {
                          const waiting = task.blockedBy
                            .map((id) => state.tasks.find((item) => item.id === id))
                            .filter(
                              (item) =>
                                item && !settled(item)
                            );
                          const ok = settled(task);
                          const attention =
                            Boolean(task.acceptance && !ok) ||
                            task.submissionCurrent === false ||
                            waiting.length > 0;
                          const files = (task.submission ?? task.acceptance)?.artifacts ?? [];
                          return (
                            <li key={task.id} className="flex items-start gap-2 py-2.5 first:pt-0">
                              <span
                                aria-hidden
                                className={
                                  'mt-1.5 size-2 shrink-0 rounded-full ' +
                                  (ok
                                    ? 'bg-emerald-500'
                                    : attention
                                      ? 'bg-amber-500'
                                      : 'bg-blue-500')
                                }
                              />
                              <div className="min-w-0">
                                <span className="font-medium">
                                  {taskTitle(task)} · {taskStatus(task)}
                                </span>
                                {task.ownerName && (
                                  <div className="mt-1 text-xs text-text-secondary">
                                    {name(task.ownerName)}
                                  </div>
                                )}
                                {task.handoff && (
                                  <details className="mt-1 text-xs text-text-secondary">
                                    <summary className="cursor-pointer">
                                      {t('Handoff', '任务交接', '任務交接')} ·{' '}
                                      {task.handoff.previousOwner ? name(task.handoff.previousOwner) : statuses.pending}
                                      {' → '}{name(task.handoff.target)}
                                      {task.handoff.revision != null && ` · r${task.handoff.revision}`}
                                    </summary>
                                    <p>{task.handoff.reason}</p>
                                  </details>
                                )}
                                {files.length > 0 && (
                                  <details className="mt-1 text-xs text-text-secondary">
                                    <summary className="cursor-pointer">
                                      {t('Files', '交付文件', '交付檔案')} · {files.length}
                                    </summary>
                                    {!!task.writeScopes?.length && (
                                      <p>
                                        {t('Declared scope', '申报范围', '申報範圍')} ·{' '}
                                        {task.writeScopes.join(' · ')}
                                      </p>
                                    )}
                                    {files.map((file) => (
                                      <p key={file.path}>{file.path}</p>
                                    ))}
                                    {task.acceptance?.checks?.map((check) => (
                                      <p key={check.sessionId + check.callId}>
                                        {t('Evidence', '验收回执', '驗收回執')} ·{' '}
                                        {name(check.sessionId)} · {check.callId}
                                      </p>
                                    ))}
                                  </details>
                                )}
                                {!!waiting.length && (
                                  <p className="text-xs text-text-secondary">
                                    {t('Waiting for ', '等待 ', '等待 ')}
                                    {waiting.map((item) => item?.subject).join(' · ')}
                                  </p>
                                )}
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                      <h3 className="mt-2 border-t border-border py-2 text-xs text-text-secondary">
                        {team && (
                          <>
                            {t('Configured ', '团队共 ', '團隊共 ')}
                            {team.members.length + 1}
                            {t(' people', ' 人', ' 人')} ·{' '}
                          </>
                        )}
                        {t('Started ', '已启动 ', '已啟動 ')}
                        {members.length}
                        {t('', ' 人', ' 人')}
                      </h3>
                      <ul aria-label={t('Members', '团队成员', '團隊成員')} className="space-y-1.5">
                        {members.map((member) => (
                          <li
                            key={member.id}
                            className="flex min-w-0 flex-wrap items-center justify-between gap-2 text-xs"
                          >
                            <span className="truncate" title={name(member.id)}>
                              {name(member.id)}
                            </span>
                            <span
                              className="ml-auto truncate text-text-secondary"
                              title={member.model}
                            >
                              {member.model}
                            </span>
                            <span className="shrink-0">
                              {statuses[memberStatus(member)] ?? member.status}
                            </span>
                            {member !== lead && (member.leadReceivedMessage || sentMessages.has(member.id)) && (
                              <span>{t('Messaged the lead', '已向负责人发消息', '已向負責人傳訊息')}</span>
                            )}
                            {member !== lead && member.leadReceivedEndNotice && (
                              <span>{t('Lead received a turn-end notice', '负责人收到过回合结束通知', '負責人收到過回合結束通知')}</span>
                            )}
                          </li>
                        ))}
                      </ul>
                      {state.activity && state.activity.repeatCount > 0 && (
                        <details className="mt-3 rounded-lg bg-background-secondary px-3 py-2 text-xs text-text-secondary">
                          <summary className="cursor-pointer">
                            {t('Repeated commands', '相同命令再次执行', '相同命令再次執行')} ·{' '}
                            {state.activity.repeatCount}
                          </summary>
                          <p className="my-2">
                            {t(
                              'Latest five in the same directory. Changes outside recorded writes are unknown.',
                              '同一目录下最近五次。仅显示已记录的变化，其他变化未知。',
                              '同一目錄下最近五次。僅顯示已記錄的變化，其他變化未知。'
                            )}
                          </p>
                          {state.activity.recent.map((run, index) => (
                            <p key={index} className="mt-1">
                              {new Date(run.time).toLocaleTimeString()} · {name(run.memberId)}
                              {run.memberChanged &&
                                t(' · Different member', ' · 换人执行', ' · 換人執行')}
                              {run.writeObserved &&
                                t(' · Write recorded', ' · 期间有写入', ' · 期間有寫入')}
                              {run.previousExit != null &&
                                t(' · Last exit ', ' · 上次退出码 ', ' · 上次結束碼 ') +
                                  run.previousExit}
                            </p>
                          ))}
                        </details>
                      )}
                    </>
                  ) : (
                    <>
                      {!state.messages.length && (
                        <p className="py-8 text-center text-text-secondary">
                          {t('No messages yet', '暂无已送达的成员消息。', '暫無已送達的成員訊息。')}
                        </p>
                      )}
                      <ol className="divide-y divide-border">
                        {[...state.messages].reverse().map((message) => (
                          <li key={message.id} className="py-3 first:pt-0">
                            <div className="mb-1.5 flex justify-between gap-2 text-xs font-medium text-text-secondary">
                              <span>
                                {name(message.from)} → {name(message.to)}
                              </span>
                              {message.time && (
                                <time>{new Date(message.time).toLocaleTimeString()}</time>
                              )}
                            </div>
                            <details className="group">
                              <summary className="cursor-pointer list-none">
                                <span className="line-clamp-2 whitespace-pre-wrap text-[13px] leading-5 group-open:hidden">
                                  {message.text
                                    .replace(/^Team message from [^:\r\n]+:\s*/, '')
                                    .replace(
                                      /^Your task task-\d+ is already assigned\. Do not claim it again\. Read its current requirements and revision\. Implementation ownership of review sources stays unchanged\.\s+/,
                                      ''
                                    )
                                    .replace(/\s+/g, ' ')}
                                </span>
                                <span className="mt-1 inline-flex items-center gap-1 text-xs text-text-secondary">
                                  <span className="group-open:hidden">
                                    {t('Expand', '展开原文', '展開原文')}
                                  </span>
                                  <span className="hidden group-open:inline">
                                    {t('Collapse', '收起原文', '收起原文')}
                                  </span>
                                  <ChevronDown
                                    size={12}
                                    className="group-open:rotate-180"
                                    aria-hidden
                                  />
                                </span>
                              </summary>
                              <p className="mt-2 whitespace-pre-wrap text-[13px] leading-6">
                                {message.text}
                              </p>
                            </details>
                          </li>
                        ))}
                      </ol>
                    </>
                  )}
                </div>
                <footer className="shrink-0 border-t border-border px-4 py-2.5 text-xs tabular-nums text-text-secondary">
                  {lead?.usage ? (
                    <>
                      {t('Session tokens', '会话 Token', '對話 Token')} ·{' '}
                      {t('Lead', '负责人', '負責人')} {lead.usage.missing > 0 && '≥'}
                      {lead.usage.tokens.toLocaleString()} ·{' '}
                      {t('Team incl. lead', '全队含负责人', '全隊含負責人')} {incomplete && '≥'}
                      {total.toLocaleString()}
                    </>
                  ) : (
                    t('Usage pending', '等待用量回执', '等待用量回執')
                  )}
                </footer>
              </>
            )}
          </section>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
