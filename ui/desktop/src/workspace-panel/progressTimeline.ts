import { resolveToolLoadingStatus } from '../components/ToolCallWithResponse';
import { computerActionTargets, type BrowserTarget } from '../components/computerActionTargets';
import { parseToolAuditReceipt } from '../acp/adapter/toolAudit';
import type { IntlShape } from 'react-intl';
import { presentedToolCall } from '../components/codepro/CodeProToolContent';
import { formatToolAction, toolFilePath } from '../components/toolActionPresentation';
import {
  getToolRequests,
  getToolResponses,
  isConversationTurnStart,
  isToolCallInProgress,
  type Message,
} from '../types/message';
import { getTurnTerminalRecord, type TurnTerminalStatus } from '../types/turnTerminal';
import { selectNativeText } from '../utils/nativeLocalization';

import { parseSubagentLifecycle, type SubagentLifecycle } from '../types/subagentLifecycle';

export type Action = {
  request: ReturnType<typeof getToolRequests>[number];
  response?: ReturnType<typeof getToolResponses>[number];
  page?: BrowserTarget;
  name: string;
  args: Record<string, unknown>;
  id: string;
  label: string;
  group: string;
  start: number;
  end?: number;
  state: 'done' | 'running' | 'failed' | 'unknown';
};
export type Turn = {
  start: number;
  end: number;
  actions: Action[];
  assistants: Map<string, SubagentLifecycle>;
  terminal?: TurnTerminalStatus;
  live: boolean;
  reply: boolean;
};

export function timeline(
  messages: Message[],
  running: boolean,
  activeIds: string[] | undefined,
  intl: IntlShape
) {
  const turns: Turn[] = [];
  const t = (en: string, zh: string, tw: string) => selectNativeText(intl.locale, en, zh, tw);
  const groups: Record<string, string> = {};
  for (const [title, names] of [
    [t('Review files', '查阅文件', '查閱檔案'), 'read read_document read_image tree glob grep'],
    [t('Write and edit', '编写与修改', '編寫與修改'), 'write edit'],
    [
      t('Teamwork', '团队协作', '團隊協作'),
      'spawn_agent wait_agent resume_agent close_agent team_task_review team_task_create team_task_update team_task_list team_task_get send_message delegate delegate_readonly subagent list_agents',
    ],
    [t('Run commands', '运行命令', '執行命令'), 'shell pwsh bash'],
  ])
    for (const name of names.split(' ')) groups[name] = title;
  const labels: Record<string, string> = {
    spawn_agent: t('Assign work', '分派任务', '指派任務'),
    wait_agent: t('Wait for members', '等待成员回复', '等待成員回覆'),
    resume_agent: t('Resume work', '继续协作', '繼續協作'),
    close_agent: t('End collaboration', '结束协作', '結束協作'),
    team_task_review: t('Review work', '验收任务', '驗收任務'),
    team_task_create: t('Create task', '创建任务', '建立任務'),
    team_task_update: t('Update task', '更新任务', '更新任務'),
    team_task_get: t('Review task', '查看任务', '查看任務'),
    team_task_list: t('List tasks', '查看任务列表', '查看任務清單'),
  };
  const pages = new Map<string, BrowserTarget>();
  computerActionTargets(messages, pages);
  const pending = new Map<string, Action>();
  const sources = new Map<string, Turn>();
  let currentSource: string | undefined;
  for (const msg of messages) {
    if (msg.metadata.pendingDelivery) continue;
    if (isConversationTurnStart(msg)) {
      pending.clear();
      currentSource = msg.id ?? undefined;
      turns.push({ start: msg.created, end: msg.created, actions: [], assistants: new Map(), live: false, reply: false });
    }
    const turn = turns[turns.length - 1];
    if (!turn) continue;
    // A continuation reuses the displayed turn, but starts a new execution.
    if (msg.role === 'user' && msg.metadata.presentation?.continuation) {
      if (currentSource) sources.delete(currentSource);
      currentSource = msg.id ?? undefined;
      turn.terminal = undefined;
    }
    if (msg.id && currentSource === msg.id) sources.set(currentSource, turn);
    for (const part of msg.content) {
      if (part.type !== 'systemNotification') continue;
      const receipt = parseSubagentLifecycle(part.data);
      if (receipt) turn.assistants.set(receipt.activation_id, receipt);
    }
    const record = getTurnTerminalRecord(msg);
    // Replay can append receipts after later turns and stamp synthetic rows
    // with the load time. Only the matching execution owns the finish time.
    if (record) {
      const owner = sources.get(record.source_user_message_id);
      if (owner) {
        owner.terminal = record.status;
        const finished = Date.parse(record.finished_at) / 1000;
        if (Number.isFinite(finished)) owner.end = Math.max(owner.start, finished);
      }
    } else if (!turn.terminal && msg.content.length) {
      turn.end = Math.max(turn.end, msg.created);
    }
    if (
      msg.role === 'assistant' &&
      msg.metadata.userVisible &&
      msg.content.some((c) => c.type === 'text' && c.text.trim())
    )
      turn.reply = true;
    for (const request of getToolRequests(msg)) {
      const call = presentedToolCall(request);
      if (!call || pending.has(request.id)) continue;
      const name = call.name.split(/__|::/).pop()!;
      const verb = Object.prototype.hasOwnProperty.call(labels, name)
        ? labels[name]
        : formatToolAction(
            intl,
            call.name,
            call.arguments,
            undefined,
            'name',
            t('Use tool', '调用工具', '使用工具')
          );
      const file = toolFilePath(call.name, call.arguments)?.split(/[\\/]/).pop();
      const action: Action = {
        id: request.id,
        request,
        name,
        args: call.arguments,
        page: pages.get(request.id),
        label: file ? verb + ' ' + file : verb,
        group: Object.prototype.hasOwnProperty.call(groups, name) ? groups[name] : verb,
        start: msg.created,
        state: isToolCallInProgress(request, running, activeIds ?? []) ? 'running' : 'unknown',
      };
      turn.actions.push(action);
      pending.set(request.id, action);
    }
    for (const response of getToolResponses(msg)) {
      const action = pending.get(response.id);
      if (!action) continue;
      action.response = response;
      const result = response.toolResult;
      const failed = (result.value as { isError?: boolean } | undefined)?.isError;
      const receipt = parseToolAuditReceipt(response.metadata?.toolAudit);
      if (receipt) {
        action.start = Date.parse(receipt.startedAt) / 1000;
        action.end = action.start + receipt.durationMs / 1000;
      } else {
        action.end = Math.max(action.start, msg.created);
      }
      action.state =
        resolveToolLoadingStatus(response, false, action.request) === 'error'
          ? 'failed'
          : result.status === 'success' && failed === false
            ? 'done'
            : 'unknown';
    }
  }
  for (const turn of turns) {
    turn.live = running && turn === turns[turns.length - 1];
    if (!turn.live)
      for (const action of turn.actions) if (action.state === 'running') action.state = 'unknown';
  }
  return turns;
}

// Merge overlapping intervals as in dsh-watcher's unionDuration (MIT, see dsh-watcher.LICENSE).
export function duration(ranges: { start: number; end?: number }[], now: number) {
  let total = 0,
    until = 0;
  for (const range of [...ranges].sort((a, b) => a.start - b.start)) {
    const end = range.end ?? now;
    total += Math.max(0, end - Math.max(until, range.start));
    until = Math.max(until, end);
  }
  return total;
}
export function elapsed(seconds: number) {
  const s = Math.floor(seconds);
  if (s < 1) return '<1s';
  if (s < 60) return s + 's';
  const m = Math.floor(s / 60);
  return m < 60 ? m + 'm ' + (s % 60) + 's' : Math.floor(m / 60) + 'h ' + (m % 60) + 'm';
}
export function stages(turn: Turn, grouped: boolean) {
  const rows: { title: string; actions: Action[] }[] = [];
  const byName = new Map<string, (typeof rows)[number]>();
  for (const action of turn.actions) {
    const row = grouped ? byName.get(action.group) : rows[rows.length - 1];
    if (row?.title === action.group) row.actions.push(action);
    else {
      const next = { title: action.group, actions: [action] };
      rows.push(next);
      byName.set(action.group, next);
    }
  }
  return rows;
}
