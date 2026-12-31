import { AgentAvatar } from './AgentAvatar';
import { useEffect, useId, useState } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { Users, ListChecks, MessageSquare, X, ChevronDown } from 'lucide-react';
import { useIntl } from 'react-intl';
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
  const intl = useIntl();
  const statuses: Record<string, string> = {
    idle: intl.formatMessage({ id: 'workgroupStatus.idle', defaultMessage: 'Idle' }),
    inactive: intl.formatMessage({ id: 'workgroupStatus.turnEnded', defaultMessage: 'Turn ended' }),
    busy: intl.formatMessage({ id: 'workgroupStatus.working', defaultMessage: 'Working' }),
    running: intl.formatMessage({ id: 'workgroupStatus.working', defaultMessage: 'Working' }),
    provisioning: intl.formatMessage({ id: 'workgroupStatus.starting', defaultMessage: 'Starting' }),
    failed: intl.formatMessage({ id: 'workgroupStatus.failed', defaultMessage: 'Failed' }),
    aborted: intl.formatMessage({ id: 'workgroupStatus.turnStopped', defaultMessage: 'Turn stopped' }),
    interrupted: intl.formatMessage({ id: 'workgroupStatus.interrupted', defaultMessage: 'Interrupted' }),
    blocked: intl.formatMessage({ id: 'workgroupStatus.blocked', defaultMessage: 'Blocked' }),
    limited: intl.formatMessage({ id: 'workgroupStatus.outputLimitReached', defaultMessage: 'Output limit reached' }),
    pending: intl.formatMessage({ id: 'workgroupStatus.unassigned', defaultMessage: 'Unassigned' }),
    in_progress: intl.formatMessage({ id: 'workgroupStatus.inProgress', defaultMessage: 'In progress' }),
  };
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<WorkgroupState | null>(null);
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [tab, setTab] = useState<'tasks' | 'messages'>('tasks');
  const panelId = useId();
  const unavailableMessage = intl.formatMessage({ id: 'workgroupStatus.statusUnavailable', defaultMessage: 'Status unavailable' });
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
  const memberAvatar = (member: WorkgroupState['members'][number]) => {
    const slot = member.name === 'lead' ? team?.main :
      team?.members.find(item => item.id === member.slotId);
    return slot && <AgentAvatar identity={slot.profile.id} avatar={slot.overrides.avatar ?? slot.profile.avatar}
      teamId={team?.id} slotId={slot.id} className="size-5 shrink-0" />;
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
          intl.formatMessage({ id: 'workgroupStatus.mainAgent', defaultMessage: 'Main agent' }))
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
  const hasMemberActivity = members.some(member => member.name !== 'lead') || Boolean(state?.messages.length);
  const sentMessages = new Set(state?.messages.filter(message => message.to === lead?.id).map(message => message.from));
  const activeMembers = members.filter((member) =>
    ['busy', 'running', 'provisioning'].includes(member.status)
  );
  function stageLabel() {
    if (!activeMembers.length && lead && memberStatus(lead) === 'aborted')
      return intl.formatMessage({ id: 'workgroupStatus.teamTurnStopped', defaultMessage: 'Team turn stopped' });
    if (members.some(member => memberStatus(member) === 'failed'))
      return intl.formatMessage({ id: 'workgroupStatus.memberFailed', defaultMessage: 'Member failed' });
    if (state?.goalPhase === 'paused') return intl.formatMessage({ id: 'workgroupStatus.paused', defaultMessage: 'Paused' });
    if (state?.goalPhase === 'complete') {
      if (state.finalReviewCurrent === false || tasks.some(task => !settled(task)))
        return intl.formatMessage({ id: 'workgroupStatus.verificationNeeded', defaultMessage: 'Verification needed' });
      if (!activeMembers.length) return intl.formatMessage({ id: 'workgroupStatus.goalComplete', defaultMessage: 'Goal complete' });
    }
    if (allAccepted && state?.goalPhase === 'active') {
      return state.finalReviewCurrent
        ? intl.formatMessage({ id: 'workgroupStatus.finishing', defaultMessage: 'Finishing' })
        : intl.formatMessage({ id: 'workgroupStatus.finalVerification', defaultMessage: 'Final verification' });
    }
    return activeMembers.length
      ? activeMembers.map(member => name(member.id)).join(' · ') + ' ' + statuses.running
      : intl.formatMessage({ id: 'workgroupStatus.teamActivity', defaultMessage: 'Team activity' });
  }
  const stage = stageLabel();
  const taskStatus = (task: WorkgroupState['tasks'][number]) => {
    if (task.status === 'in_progress' && task.ownerName && !task.submission && !task.acceptance) {
      const owner = memberById(task.ownerName);
      const status = owner && memberStatus(owner);
      if (status === 'aborted')
        return intl.formatMessage({ id: 'workgroupStatus.assignedExecutionStopped', defaultMessage: 'Assigned, execution stopped' });
      if (status === 'failed')
        return intl.formatMessage({ id: 'workgroupStatus.assignedExecutionFailed', defaultMessage: 'Assigned, execution failed' });
      if (status && ['interrupted', 'blocked', 'limited'].includes(status))
        return intl.formatMessage({ id: 'workgroupStatus.assigned', defaultMessage: 'Assigned, ' }) + statuses[status];
    }
    if (task.reviewActivity)
      return settled(task)
        ? intl.formatMessage({ id: 'workgroupStatus.reviewEnded', defaultMessage: 'Review ended' })
        : task.status === 'completed'
          ? intl.formatMessage({ id: 'workgroupStatus.sourceNeedsRecheck', defaultMessage: 'Source needs recheck' })
          : intl.formatMessage({ id: 'workgroupStatus.reviewing', defaultMessage: 'Reviewing' });
    if (task.acceptanceCurrent === false)
      return intl.formatMessage({ id: 'workgroupStatus.recheckNeeded', defaultMessage: 'Recheck needed' });
    if (task.acceptance) return settled(task)
      ? intl.formatMessage({ id: 'workgroupStatus.accepted', defaultMessage: 'Accepted' })
      : intl.formatMessage({ id: 'workgroupStatus.acceptanceUnconfirmed', defaultMessage: 'Acceptance unconfirmed' });
    if (task.submissionCurrent === false)
      return intl.formatMessage({ id: 'workgroupStatus.submissionChanged', defaultMessage: 'Submission changed' });
    if (task.submission) return intl.formatMessage({ id: 'workgroupStatus.awaitingAcceptance', defaultMessage: 'Awaiting acceptance' });
    return task.status === 'completed'
      ? intl.formatMessage({ id: 'workgroupStatus.noAcceptanceRecord', defaultMessage: 'No acceptance record' })
      : (statuses[task.status] ?? task.status);
  };
  const toolLabels: Record<string, string> = {
    pwsh: intl.formatMessage({ id: 'workgroupStatus.command', defaultMessage: 'Command' }),
    bash: intl.formatMessage({ id: 'workgroupStatus.command', defaultMessage: 'Command' }),
    read: intl.formatMessage({ id: 'workgroupStatus.readFile', defaultMessage: 'Read file' }),
    team_task_cancel: intl.formatMessage({ id: 'workgroupStatus.cancelTask', defaultMessage: 'Cancel task' }),
    team_task_verify: intl.formatMessage({ id: 'workgroupStatus.verifyTask', defaultMessage: 'Verify task' }),
    team_task_review: intl.formatMessage({ id: 'workgroupStatus.assignReview', defaultMessage: 'Assign review' }),
    team_task_accept: intl.formatMessage({ id: 'workgroupStatus.acceptTask', defaultMessage: 'Accept task' }),
    team_goal_verify: intl.formatMessage({ id: 'workgroupStatus.finalReview', defaultMessage: 'Final review' }),
    update_goal: intl.formatMessage({ id: 'workgroupStatus.updateGoal', defaultMessage: 'Update goal' }),
  };
  const taskTitle = (task: WorkgroupState['tasks'][number]) => {
    // Translate only the built-in title. Keep custom review titles intact.
    if (!task.reviewActivity?.sources?.length || task.subject !== 'Independent review')
      return task.subject;
    const sources = task.reviewActivity.sources.map(
      ({ taskId }) => state?.tasks.find((item) => item.id === taskId)?.subject
    );
    return sources.every(Boolean)
      ? intl.formatMessage({ id: 'workgroupStatus.independentReview', defaultMessage: 'Independent review' }) + ' · ' + sources.join(' / ')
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
          {intl.formatMessage({ id: 'workgroupStatus.progress', defaultMessage: 'Progress' })}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content side="top" align="end" sideOffset={8} collisionPadding={12} asChild>
          <section
            aria-label={intl.formatMessage({ id: 'workgroupStatus.teamProgress', defaultMessage: 'Team progress' })}
            className="codepro-team-progress z-[calc(var(--toastify-z-index,9999)+1)] flex h-[min(34rem,70vh,var(--radix-popover-content-available-height))] w-[min(29rem,calc(100vw-24px))] flex-col overflow-y-auto overscroll-contain rounded-2xl border border-border bg-background-primary text-sm text-text-primary shadow-xl"
          >
            <header className="sticky top-0 z-10 flex shrink-0 items-center justify-between gap-3 bg-background-primary px-4 pt-3">
              <h2 className="truncate font-semibold">
                {team?.name || intl.formatMessage({ id: 'workgroupStatus.teamCollaboration', defaultMessage: 'Team collaboration' })}
              </h2>
              <button
                type="button"
                aria-label={intl.formatMessage({ id: 'workgroupStatus.close', defaultMessage: 'Close' })}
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
                  ? intl.formatMessage({ id: 'workgroupStatus.preparingTheTeam', defaultMessage: 'Preparing the team' })
                  : intl.formatMessage({ id: 'workgroupStatus.loading', defaultMessage: 'Loading…' })}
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
                        ? intl.formatMessage({ id: 'workgroupStatus.accepted', defaultMessage: 'Accepted' }) +
                          ' ' +
                          accepted +
                          ' / ' +
                          deliveries.length
                        : hasMemberActivity || tasks.length ? null : intl.formatMessage({ id: 'workgroupStatus.noTasksYet', defaultMessage: 'No tasks yet' })}
                    </span>
                  </div>
                  {deliveries.length > 0 ? <div
                    className="mb-3 mt-2 h-1 overflow-hidden rounded-full bg-background-secondary"
                    aria-hidden
                  >
                    <div
                      className="h-full rounded-full bg-text-primary"
                      style={{
                        width: (accepted / deliveries.length) * 100 + '%',
                      }}
                    />
                  </div> : <div className="mb-3" />}
                  {latest && (
                    <div className="mb-2 flex items-center justify-between gap-2 text-xs text-text-secondary">
                      <span className="truncate">
                        {intl.formatMessage({ id: 'workgroupStatus.lastException', defaultMessage: 'Last exception' })} · {name(latest.member.id)} ·{' '}
                        {new Date(latest.time).toLocaleTimeString()}
                      </span>
                      <span className="truncate" title={latest.tool ?? latest.code}>
                        {latest.code === 'TOOL_CALL_REPETITION'
                          ? intl.formatMessage({ id: 'workgroupStatus.duplicateBatchBlocked', defaultMessage: 'Duplicate batch blocked' })
                          : (toolLabels[latest.tool ?? ''] ?? latest.tool ?? latest.code)}
                      </span>
                    </div>
                  )}
                  <div
                    role="tablist"
                    aria-label={intl.formatMessage({ id: 'workgroupStatus.teamActivity', defaultMessage: 'Team activity' })}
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
                          label: intl.formatMessage({ id: 'workgroupStatus.tasks', defaultMessage: 'Tasks' }),
                          icon: ListChecks,
                        },
                        {
                          key: 'messages',
                          label: intl.formatMessage({ id: 'workgroupStatus.messages', defaultMessage: 'Messages' }),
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
                      {!tasks.length && !hasMemberActivity && (
                        <p className="py-4 text-center text-text-secondary">
                          {intl.formatMessage({ id: 'workgroupStatus.theLeadHasNotAssignedTasksYet', defaultMessage: 'The lead has not assigned tasks yet.' })}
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
                                      {intl.formatMessage({ id: 'workgroupStatus.handoff', defaultMessage: 'Handoff' })} ·{' '}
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
                                      {intl.formatMessage({ id: 'workgroupStatus.files', defaultMessage: 'Files' })} · {files.length}
                                    </summary>
                                    {!!task.writeScopes?.length && (
                                      <p>
                                        {intl.formatMessage({ id: 'workgroupStatus.declaredScope', defaultMessage: 'Declared scope' })} ·{' '}
                                        {task.writeScopes.join(' · ')}
                                      </p>
                                    )}
                                    {files.map((file) => (
                                      <p key={file.path}>{file.path}</p>
                                    ))}
                                    {task.acceptance?.checks?.map((check) => (
                                      <p key={check.sessionId + check.callId}>
                                        {intl.formatMessage({ id: 'workgroupStatus.evidence', defaultMessage: 'Evidence' })} ·{' '}
                                        {name(check.sessionId)} · {check.callId}
                                      </p>
                                    ))}
                                  </details>
                                )}
                                {!!waiting.length && (
                                  <p className="text-xs text-text-secondary">
                                    {intl.formatMessage({ id: 'workgroupStatus.waitingFor', defaultMessage: 'Waiting for ' })}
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
                            {intl.formatMessage({ id: 'workgroupStatus.configuredCount', defaultMessage: 'Configured: {count}' }, { count: team.members.length + 1 })} ·{' '}
                          </>
                        )}
                        {intl.formatMessage({ id: 'workgroupStatus.startedCount', defaultMessage: 'Started: {count}' }, { count: members.length })}
                      </h3>
                      <ul aria-label={intl.formatMessage({ id: 'workgroupStatus.members', defaultMessage: 'Members' })} className="space-y-1.5">
                        {members.map((member) => (
                          <li
                            key={member.id}
                            className="flex min-w-0 flex-wrap items-center justify-between gap-2 text-xs"
                          >
                            {memberAvatar(member)}
                            <span className="min-w-0 max-w-full truncate" title={name(member.id)}>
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
                              <span>{intl.formatMessage({ id: 'workgroupStatus.messagedTheLead', defaultMessage: 'Messaged the lead' })}</span>
                            )}
                            {member !== lead && member.leadReceivedEndNotice && (
                              <span>{intl.formatMessage({ id: 'workgroupStatus.leadReceivedATurnEndNotice', defaultMessage: 'Lead received a turn-end notice' })}</span>
                            )}
                          </li>
                        ))}
                      </ul>
                      {state.activity && state.activity.repeatCount > 0 && (
                        <details className="mt-3 rounded-lg bg-background-secondary px-3 py-2 text-xs text-text-secondary">
                          <summary className="cursor-pointer">
                            {intl.formatMessage({ id: 'workgroupStatus.repeatedCommands', defaultMessage: 'Repeated commands' })} ·{' '}
                            {state.activity.repeatCount}
                          </summary>
                          <p className="my-2">
                            {intl.formatMessage({ id: 'workgroupStatus.latestFiveInTheSameDirectoryChanges', defaultMessage: 'Latest five in the same directory. Changes outside recorded writes are unknown.' })}
                          </p>
                          {state.activity.recent.map((run, index) => (
                            <p key={index} className="mt-1">
                              {new Date(run.time).toLocaleTimeString()} · {name(run.memberId)}
                              {run.memberChanged &&
                                intl.formatMessage({ id: 'workgroupStatus.differentMember', defaultMessage: ' · Different member' })}
                              {run.writeObserved &&
                                intl.formatMessage({ id: 'workgroupStatus.writeRecorded', defaultMessage: ' · Write recorded' })}
                              {run.previousExit != null &&
                                intl.formatMessage({ id: 'workgroupStatus.lastExit', defaultMessage: ' · Last exit ' }) +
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
                          {intl.formatMessage({ id: 'workgroupStatus.noMessagesYet', defaultMessage: 'No messages yet' })}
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
                                    {intl.formatMessage({ id: 'workgroupStatus.expand', defaultMessage: 'Expand' })}
                                  </span>
                                  <span className="hidden group-open:inline">
                                    {intl.formatMessage({ id: 'workgroupStatus.collapse', defaultMessage: 'Collapse' })}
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
                      {intl.formatMessage({ id: 'workgroupStatus.sessionTokens', defaultMessage: 'Session tokens' })} ·{' '}
                      {intl.formatMessage({ id: 'workgroupStatus.lead', defaultMessage: 'Lead' })} {lead.usage.missing > 0 && '≥'}
                      {lead.usage.tokens.toLocaleString()} ·{' '}
                      {intl.formatMessage({ id: 'workgroupStatus.teamInclLead', defaultMessage: 'Team incl. lead' })} {incomplete && '≥'}
                      {total.toLocaleString()}
                    </>
                  ) : (
                    intl.formatMessage({ id: 'workgroupStatus.usagePending', defaultMessage: 'Usage pending' })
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
