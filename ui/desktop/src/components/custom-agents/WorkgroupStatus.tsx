import { useEffect, useId, useState } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { Users, ListChecks, MessageSquare, X, ChevronDown } from 'lucide-react';
import { teamRequest } from './agentApi';

interface WorkgroupState {
  members: { id: string; name: string; displayName?: string; status: string; model?: string }[];
  tasks: { id: string; revision: number; subject: string; status: string; ownerName?: string; submission: unknown; acceptance: unknown; acceptanceCurrent?: boolean; reviewActivity?: unknown; reviewSettlementCurrent?: boolean; blockedBy: string[] }[];
  messages: { id: string; from: string; to: string; text: string }[];
}
const statuses: Record<string, string> = { idle: '空闲', inactive: '已结束本轮', busy: '执行中', running: '执行中', provisioning: '启动中', failed: '执行失败', pending: '待领取', in_progress: '进行中', completed: '已验收' };

export function WorkgroupStatus({ sessionId }: { sessionId: string }) {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<WorkgroupState | null>(null);
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [tab, setTab] = useState<'tasks' | 'messages'>('tasks');
  const panelId = useId();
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
        if (active) { setState(result.state); setLoaded(true); setError(''); }
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : '无法读取协作状态');
      } finally { if (active) timer = setTimeout(() => void refresh(), 2000); }
    };
    void refresh();
    return () => { active = false; clearTimeout(timer); };
  }, [open, sessionId]);
  const name = (id: string) => {
    const member = state?.members.find(member => member.id === id || member.name === id);
    return member?.displayName ?? (member?.name === 'lead' ? '主 Agent' : member?.name) ?? id;
  };
  const taskStatus = (task: WorkgroupState['tasks'][number]) => task.reviewActivity
    ? task.reviewSettlementCurrent === true ? '审查活动已结束' : task.status === 'completed' ? '源任务验收已失效，需要复验' : '审查活动进行中'
    : task.acceptanceCurrent === false ? '验收已失效，需要复验' : task.acceptance ? '已验收' : task.submission ? '已提交，待验收' : task.status === 'completed' ? '缺少验收记录' : statuses[task.status] ?? task.status;
  const delivered = state?.tasks.filter(task => !task.reviewActivity && task.acceptance && task.acceptanceCurrent !== false).length ?? 0;
  const deliverables = state?.tasks.filter(task => !task.reviewActivity).length ?? 0;
  return <Popover.Root open={open} onOpenChange={setOpen}>
    <Popover.Trigger asChild><button type="button" className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg px-2 text-text-secondary transition-colors hover:bg-background-secondary hover:text-text-primary"><Users size={15} aria-hidden />协作进度</button></Popover.Trigger>
    <Popover.Portal><Popover.Content side="top" align="end" sideOffset={8} collisionPadding={12} asChild>
    <section aria-label="团队协作进度" className="z-50 flex max-h-[min(70vh,var(--radix-popover-content-available-height))] w-[min(30rem,calc(100vw-24px))] flex-col overflow-hidden rounded-2xl border border-border bg-background-primary text-sm text-text-primary shadow-xl">
      <header className="flex shrink-0 items-center justify-between border-b border-border px-4 py-3">
        <div><h2 className="font-semibold">团队协作</h2><p className="mt-0.5 text-xs text-text-secondary">查看分工、验收与成员消息</p></div>
        <button type="button" aria-label="关闭" className="rounded-lg p-1.5 text-text-secondary hover:bg-background-secondary" onClick={() => setOpen(false)}><X size={17} aria-hidden /></button>
      </header>
      {error && <p role="alert" className="shrink-0 break-words px-4 py-3 text-red-600">{error}</p>}
      {!state && !error && <p role="status" className="px-4 py-8 text-center text-text-secondary">{loaded ? '主 Agent 正在准备协作，尚未建立成员和任务记录。' : '正在读取实际执行记录…'}</p>}
      {state && <>
        <div className="shrink-0 px-4 pt-3">
          <div className="mb-3 flex items-center justify-between text-xs text-text-secondary"><span>{state.members.length} 位成员</span><span>{delivered} / {deliverables} 项任务已验收</span></div>
          <div role="tablist" aria-label="协作内容" className="flex gap-1 rounded-lg bg-background-secondary p-1" onKeyDown={event => {
            if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
            event.preventDefault();
            const next = event.key === 'Home' ? 'tasks' : event.key === 'End' ? 'messages' : tab === 'tasks' ? 'messages' : 'tasks';
            setTab(next);
            event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next === 'tasks' ? 0 : 1]?.focus();
          }}>
            {([{ key: 'tasks', label: '分工与任务', icon: ListChecks }, { key: 'messages', label: '成员消息', icon: MessageSquare }] as const).map(({key, label, icon: Icon}) => <button key={key} type="button" role="tab" id={`${panelId}-${key}`} aria-controls={panelId} tabIndex={tab === key ? 0 : -1} aria-selected={tab === key} onClick={() => setTab(key)} className={`flex flex-1 items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs ${tab === key ? 'bg-background-primary font-medium text-text-primary shadow-sm' : 'text-text-secondary hover:text-text-primary'}`}><Icon size={14} aria-hidden />{label}{key === 'messages' && <span className="tabular-nums">{state.messages.length}</span>}</button>)}
          </div>
        </div>
        <div key={tab} role="tabpanel" id={panelId} aria-labelledby={`${panelId}-${tab}`} aria-label={tab === 'tasks' ? '分工与任务' : '成员消息'} className="min-h-0 overflow-y-auto overscroll-contain px-4 py-3 [overflow-wrap:anywhere]">
          {tab === 'tasks' ? <>
            <ul aria-label="团队成员" className="mb-4 grid grid-cols-2 gap-2">{state.members.map(member => <li key={member.id} className="min-w-0 rounded-lg border border-border p-2.5"><div className="flex items-center gap-1.5"><span aria-hidden className={`h-1.5 w-1.5 shrink-0 rounded-full ${['busy', 'running'].includes(member.status) ? 'bg-blue-500' : member.status === 'failed' ? 'bg-red-500' : 'bg-gray-400'}`} /><span className="truncate font-medium" title={name(member.id)}>{name(member.id)}</span></div><div className="mt-1 text-xs text-text-secondary">{statuses[member.status] ?? member.status}</div>{member.model && <div className="mt-1 truncate text-[11px] text-text-secondary" title={member.model}>{member.model}</div>}</li>)}</ul>
            <h3 className="mb-2 text-xs font-medium text-text-secondary">任务与验收</h3>
            {!state.tasks.length && <p className="py-6 text-center text-text-secondary">主 Agent 尚未派发任务。</p>}
            <ul className="space-y-2">{state.tasks.map(task => <li key={task.id} className="rounded-lg border border-border p-3">
              <span className="font-medium">{task.subject} · {taskStatus(task)}</span>
              {task.ownerName && <span className="mt-1 block text-xs text-text-secondary">负责人：{name(task.ownerName)}</span>}
              {!!task.blockedBy.length && <span className="mt-1 block text-xs text-text-secondary">等待：{task.blockedBy.map(id => state.tasks.find(item => item.id === id)?.subject ?? id).join('、')}</span>}
            </li>)}</ul>
          </> : <>
            {!state.messages.length && <p className="py-8 text-center text-text-secondary">暂无已送达的成员消息。</p>}
            <ol className="space-y-2">{[...state.messages].reverse().map(message => <li key={message.id} className="rounded-lg border border-border p-3">
              <div className="mb-1.5 text-xs font-medium text-text-secondary">{name(message.from)} → {name(message.to)}</div>
              <details className="group"><summary className="cursor-pointer list-none"><span className="line-clamp-2 whitespace-pre-wrap text-[13px] leading-5 group-open:hidden">{message.text.replace(/^Team message from [^:\r\n]+:\s*/, '')}</span><span className="mt-1 inline-flex items-center gap-1 text-xs text-text-secondary"><span className="group-open:hidden">展开原文</span><span className="hidden group-open:inline">收起原文</span><ChevronDown size={12} className="group-open:rotate-180" aria-hidden /></span></summary><p className="mt-2 whitespace-pre-wrap text-[13px] leading-6">{message.text}</p></details>
            </li>)}</ol>
          </>}
        </div>
        <footer className="shrink-0 border-t border-border px-4 py-2 text-[11px] text-text-secondary">成员结束本轮不等于交付验收通过 · 按当前配置使用模型</footer>
      </>}
    </section></Popover.Content></Popover.Portal>
  </Popover.Root>;
}
