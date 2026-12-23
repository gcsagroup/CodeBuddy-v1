import { ProgressAction } from './ProgressAction';
import * as Popover from '@radix-ui/react-popover';
import { chatTitle } from '../i18n/chatTitle';
import { useState, useEffect, useMemo, useRef, useLayoutEffect } from 'react';
import { ChevronRight, ArrowDown, History, X } from 'lucide-react';
import { useIntl } from '../i18n';
import type { AcpChatSessionSnapshot } from '../acp/chatSessionStore';
import { ChatState } from '../types/chatState';
import { parseSubagentLifecycle } from '../types/subagentLifecycle';
import { isConversationTurnStart, type Message } from '../types/message';
import { selectNativeText } from '../utils/nativeLocalization';
import { duration, elapsed, stages, timeline, type Turn } from './progressTimeline';
import './workspaceProgress.css';

export const progressLabel = (locale: string) =>
  selectNativeText(locale, 'Task progress', '任务进度', '任務進度');

export type ProgressReading = {
  grouped: boolean;
  details: boolean;
  overrides: Record<string, boolean>;
  scrollTop: number;
  follow: boolean;
};
type ProgressProps = {
  assistants?: ReturnType<typeof currentAssistantActivity>;
  stopping?: boolean;
  pendingProgress?: { current: string | null };
  sessionId?: string;
  reading?: { current: ProgressReading | null };
  messages: Message[];
  snapshot?: Partial<AcpChatSessionSnapshot>;
};

function isRunning(state?: ChatState) {
  return (
    state === ChatState.Thinking ||
    state === ChatState.Streaming ||
    state === ChatState.WaitingForUserInput ||
    state === ChatState.Compacting
  );
}

function liveStatus({ snapshot, stopping, assistants }: Pick<ProgressProps, 'snapshot' | 'stopping' | 'assistants'>, locale: string, action?: string) {
  const t = (en: string, zh: string, tw: string) => selectNativeText(locale, en, zh, tw);
  const activity = snapshot?.promptActivity;
  if (stopping) return t('Stopping…', '正在停止…', '正在停止…');
  if (snapshot?.chatState === ChatState.WaitingForUserInput)
    return t('Waiting for you', '等待你确认', '等待你確認');
  if (snapshot?.chatState === ChatState.Compacting)
    return t('Organizing context', '整理上下文', '整理上下文');
  if (action) return action;
  if (assistants ? assistants.active > 0 : activity?.execution?.phase === 'children')
    return t('Working with assistants', '协作中', '協作中');
  if (activity?.kind === 'text') return t('Writing reply', '正在回复', '正在回覆');
  if (activity?.kind === 'tool') return t('Using tools', '调用工具', '呼叫工具');
  if (activity?.kind === 'thought' || snapshot?.chatState === ChatState.Thinking)
    return t('Thinking', '正在思考', '正在思考');
  return t('In progress', '进行中', '進行中');
}

function ProgressRing({ percent }: { percent: number }) {
  return (
    <svg
      className="wp-ring"
      aria-hidden="true"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.25"
    >
      <circle cx="10" cy="10" r="8" opacity="0.16" />
      <circle
        cx="10"
        cy="10"
        r="8"
        pathLength="100"
        strokeDasharray={`${percent} 100`}
        strokeLinecap={percent === 0 ? 'butt' : 'round'}
        transform="rotate(-90 10 10)"
      />
    </svg>
  );
}

const edges = ['n', 'e', 's', 'w', 'ne', 'nw', 'se', 'sw'] as const;
type Edge = (typeof edges)[number];
type PanelSize = { width: number; height: number; alignOffset: number; sideOffset: number };
const inset = 10;

function resizePanel(box: DOMRect, anchor: DOMRect, edge: Edge, dx: number, dy: number): PanelSize {
  const minWidth = Math.min(box.width, 300);
  const minHeight = Math.min(box.height, 340);
  const left = edge.includes('w')
    ? Math.max(inset, Math.min(box.right - minWidth, box.left + dx))
    : box.left;
  const right = edge.includes('e')
    ? Math.min(window.innerWidth - inset, Math.max(box.left + minWidth, box.right + dx))
    : box.right;
  const top = edge.includes('n')
    ? Math.max(inset, Math.min(box.bottom - minHeight, box.top + dy))
    : box.top;
  const bottom = edge.includes('s')
    ? Math.min(window.innerHeight - inset, Math.max(box.top + minHeight, box.bottom + dy))
    : box.bottom;
  return {
    width: right - left,
    height: bottom - top,
    alignOffset: anchor.right - right,
    sideOffset: top - anchor.bottom,
  };
}

// A tool estimate does not measure parallel assistant work. Use the host's
// live count and retain the activity view through the parent's final reply.
export function currentAssistantActivity(
  messages: Message[], sessionId?: string,
  observations?: readonly { id: string; stale: boolean; endedAt?: number }[]
) {
  const seen = new Set<string>();
  const ended = new Set<string>();
  let laterTool = false;
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i];
    if (message.metadata.pendingDelivery) continue;
    if (isConversationTurnStart(message) || message.metadata.presentation?.continuation) break;
    for (const part of message.content) {
      if (part.type === 'toolRequest' && !seen.size) laterTool = true;
      if (part.type !== 'systemNotification') continue;
      const event = parseSubagentLifecycle(part.data);
      if (!event || (sessionId && event.session_id !== sessionId) || seen.has(event.activation_id)) continue;
      seen.add(event.activation_id);
      // The sidebar can receive turn/end before the parent receives its result.
      const child = observations?.find(item => item.id === event.child_session_id);
      if (event.phase === 'end' || (child && !child.stale && child.endedAt !== undefined &&
        child.endedAt >= event.created_at * 1000)) ended.add(event.activation_id);
    }
  }
  return seen.size ? { active: seen.size - ended.size, ended, laterTool } : undefined;
}

function collaborationLabel({ messages, snapshot, assistants, sessionId }: ProgressProps, locale: string) {
  if (!isRunning(snapshot?.chatState)) return;
  const execution = snapshot?.promptActivity?.execution;
  const group = assistants ?? currentAssistantActivity(messages, sessionId);
  const n = group?.active ?? execution?.childCount ?? 0;
  if (n > 0) return selectNativeText(locale, n === 1 ? '1 assistant' : n + ' assistants', n + ' 个助手', n + ' 個助手');
  if (execution?.estimatedPercent && group)
    return selectNativeText(locale, 'Progress', '进度', '進度');
  return undefined;
}

export function TaskProgressMenu(props: ProgressProps) {
  const { locale } = useIntl();
  const label = progressLabel(locale);
  const localReading = useRef<ProgressReading | null>(null);
  const live = isRunning(props.snapshot?.chatState);
  const collaboration = collaborationLabel(props, locale);
  const percent = live && !collaboration && !props.stopping ? props.snapshot?.promptActivity?.execution?.estimatedPercent : undefined;
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const [panel, setPanel] = useState<HTMLDivElement | null>(null);
  const [size, setSize] = useState<PanelSize>();
  const drag = useRef<{
    id: number;
    x: number;
    y: number;
    box: DOMRect;
    anchor: DOMRect;
    before?: PanelSize;
  } | null>(null);
  useEffect(() => {
    if (!open) drag.current = null;
    // Re-anchor after a window resize so a short window never loses the controls.
    const resetOffsets = () =>
      setSize((prev) => prev && { ...prev, alignOffset: 0, sideOffset: inset });
    window.addEventListener('resize', resetOffsets);
    return () => window.removeEventListener('resize', resetOffsets);
  }, [open]);
  // The popover is portalled, so viewport units alone miss sidebar changes.
  useLayoutEffect(() => {
    const header = trigger.current?.parentElement;
    if (!header || !panel) return;
    const measure = () => panel.style.setProperty('--wp-chat-width', header.clientWidth + 'px');
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(header);
    return () => observer.disconnect();
  }, [panel]);
  const { pendingProgress, sessionId } = props;
  useLayoutEffect(() => {
    if (sessionId && pendingProgress?.current === sessionId) {
      pendingProgress.current = null;
      setOpen(true);
    }
  }, [pendingProgress, sessionId]);
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        ref={trigger}
        className="wp-trigger no-drag"
        data-testid="progress-trigger"
        onClick={(event) => {
          // HashRouter can update the URL before the next conversation has mounted.
          const route = new URLSearchParams(window.location.hash.split('?')[1]).get(
            'resumeSessionId'
          );
          if (route && props.sessionId && route !== props.sessionId) {
            event.preventDefault();
            if (props.pendingProgress) props.pendingProgress.current = route;
          }
        }}
        title={live && percent === undefined ? liveStatus(props, locale) : label}
        aria-label={percent === undefined ? label : `${label} ${percent}%`}
      >
        {percent !== undefined ? (
          <>
            <ProgressRing percent={percent} />
            <span data-testid="turn-estimate">{percent}%</span>
          </>
        ) : collaboration && !props.stopping ? (
          <span className="wp-live-status">{collaboration}</span>
        ) : (
          <History size={18} strokeWidth={1.75} />
        )}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          // The chat column can move after the window resize without resizing the trigger.
          updatePositionStrategy="always"
          align="end"
          ref={setPanel}
          sticky="always"
          alignOffset={size?.alignOffset}
          sideOffset={size?.sideOffset ?? inset}
          collisionPadding={inset}
          style={
            size && {
              width: `min(${size.width}px, var(--radix-popover-content-available-width))`,
              height: `min(${size.height}px, var(--radix-popover-content-available-height))`,
            }
          }
          aria-label={label}
          className="wp-float no-drag bg-background-primary"
        >
          <Popover.Close
            className="wp-close"
            aria-label={selectNativeText(locale, 'Close', '关闭', '關閉')}
          >
            <X size={16} />
          </Popover.Close>
          <WorkspaceProgress {...props} reading={props.reading ?? localReading} />
          {edges.map((edge) => (
            <div
              key={edge}
              className="wp-resize"
              data-edge={edge}
              style={{ cursor: `${edge}-resize` }}
              onDoubleClick={() => setSize(undefined)}
              onPointerDown={(e) => {
                if (e.button !== 0 || drag.current || !trigger.current || !panel) return;
                e.preventDefault();
                e.currentTarget.setPointerCapture(e.pointerId);
                drag.current = {
                  id: e.pointerId,
                  x: e.clientX,
                  y: e.clientY,
                  box: panel.getBoundingClientRect(),
                  anchor: trigger.current.getBoundingClientRect(),
                  before: size,
                };
              }}
              onPointerMove={(e) => {
                const start = drag.current;
                if (!start || start.id !== e.pointerId) return;
                setSize(
                  resizePanel(
                    start.box,
                    start.anchor,
                    edge,
                    e.clientX - start.x,
                    e.clientY - start.y
                  )
                );
              }}
              onPointerUp={(e) => {
                if (drag.current?.id === e.pointerId) drag.current = null;
              }}
              onLostPointerCapture={(e) => {
                if (drag.current?.id !== e.pointerId) return;
                setSize(drag.current.before);
                drag.current = null;
              }}
            />
          ))}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

export function WorkspaceProgress({ messages, snapshot, reading, stopping, assistants }: ProgressProps) {
  const intl = useIntl();
  const t = (en: string, zh: string, tw: string) => selectNativeText(intl.locale, en, zh, tw);
  const state = snapshot?.chatState ?? ChatState.Idle;
  const running = isRunning(state);
  const estimate = running && !stopping && !collaborationLabel({ messages, snapshot, assistants }, intl.locale) ? snapshot?.promptActivity?.execution?.estimatedPercent : undefined;
  const active = snapshot?.activeToolCallIds;
  const turns = useMemo(
    () => timeline(messages, running, active, intl),
    [messages, running, active, intl]
  );
  const [now, setNow] = useState(() => Date.now() / 1000);
  const [saved] = useState(() => (reading?.current ? { ...reading.current } : null));
  const [grouped, setGrouped] = useState(saved?.grouped ?? false);
  const [details, setDetails] = useState(saved?.details ?? false);
  const [overrides, setOverrides] = useState<Record<string, boolean>>(saved?.overrides ?? {});
  const [follow, setFollow] = useState(saved?.follow ?? running);
  const list = useRef<HTMLDivElement>(null);
  const last = turns[turns.length - 1];
  const live = !!last?.live;
  useEffect(() => {
    if (!live) return;
    setNow(Date.now() / 1000);
    const timer = setInterval(() => setNow(Date.now() / 1000), 1000);
    return () => clearInterval(timer);
  }, [live]);
  const hasTurns = !!last;
  useLayoutEffect(() => {
    const el = list.current;
    if (!el || !saved?.scrollTop || saved.follow) return;
    // Radix measures the portal before constraining its height.
    const frame = requestAnimationFrame(() => {
      el.scrollTop = saved.scrollTop;
      if (reading?.current) reading.current.scrollTop = el.scrollTop;
    });
    return () => cancelAnimationFrame(frame);
  }, [hasTurns, reading, saved]);
  useLayoutEffect(() => {
    if (reading && list.current)
      // Scroll events already track the position. Reading layout here forces the
      // whole incoming conversation to be measured before the portal is placed.
      reading.current = {
        grouped,
        details,
        overrides,
        follow,
        scrollTop: reading.current?.scrollTop ?? 0,
      };
  }, [reading, grouped, details, overrides, follow, hasTurns]);
  // Ending a visit adds a row in the timeline, but does not add another operation.
  const boundaryCount = useMemo(() => {
    if (grouped || !follow) return 0;
    let total = 0;
    for (const turn of turns)
      for (const visit of turn.assistants.values()) if (visit.start && visit.end) total++;
    return total;
  }, [turns, grouped, follow]);
  const count = turns.reduce((sum, turn) => sum + turn.actions.length + turn.assistants.size, 0);
  useLayoutEffect(() => {
    const el = list.current;
    if (!el || !follow) return;
    const frame = requestAnimationFrame(() => {
      el.scrollTop = el.scrollHeight;
      if (reading?.current) reading.current.scrollTop = el.scrollTop;
    });
    return () => cancelAnimationFrame(frame);
  }, [count, turns.length, follow, live, reading, boundaryCount]);
  if (!last)
    return (
      <div className="wp-empty">
        {state === ChatState.LoadingConversation
          ? t('Loading…', '加载中…', '載入中…')
          : t(
              'Progress will appear here when you start a task.',
              '开始任务后，可在这里查看进度。',
              '開始任務後，可在這裡查看進度。'
            )}
      </div>
    );
  const end = (turn: Turn) => (turn.live ? Math.max(now, turn.end) : turn.end);
  const intervals = (turn: Turn) => [
    ...turn.segments, { start: turn.segmentStart, end: Math.max(turn.segmentStart, end(turn)) },
  ];
  const ranges = turns.flatMap(intervals);
  const work = duration(ranges, now);
  const span = Math.max(...ranges.map((r) => r.end)) - Math.min(...ranges.map((r) => r.start));
  const operations = (n: number) =>
    t(n + (n === 1 ? ' action' : ' actions'), n + ' 项操作', n + ' 項操作');
  const failed = t('Unsuccessful', '未成功', '未成功');
  const pending = t('In progress', '进行中', '進行中');
  const title =
    snapshot?.session?.name &&
    chatTitle(intl, snapshot.session.name, snapshot.session.user_set_name);
  const status = (turn: Turn) => {
    if (turn.live || (turn === last && stopping)) {
      const action = turn.actions.find((item) => item.state === 'running');
      return liveStatus({ snapshot, stopping, assistants }, intl.locale, action?.label);
    }
    if (turn.terminal === 'failed') return failed;
    if (turn.terminal === 'cancelled' || turn.terminal === 'interrupted')
      return t('Stopped', '已停止', '已停止');
    if (turn.terminal === 'completed' || (turn === last && snapshot?.completedPromptAttemptId))
      return t('Completed', '已完成', '已完成');
    return turn.reply ? t('Replied', '已回复', '已回覆') : t('History', '历史记录', '歷史紀錄');
  };
  const toggle = (key: string, open: boolean, parent?: string) => {
    setFollow(false);
    setOverrides((prev) => ({ ...prev, ...(parent && { [parent]: true }), [key]: !open }));
  };
  return (
    <section className="wp-progress" aria-label={progressLabel(intl.locale)}>
      <header>
        <div data-state={live ? 'running' : last.terminal === 'completed' ? 'done' : 'unknown'}>
          {title ? status(last) : progressLabel(intl.locale)}
        </div>
        <h2>{title || status(last)}</h2>
        <small>
          {t(
            turns.length + (turns.length === 1 ? ' turn' : ' turns'),
            turns.length + ' 轮',
            turns.length + ' 輪'
          )}
          {count > 0 && ' · ' + operations(count)}
        </small>
        {live && estimate !== undefined && (
          <div className="wp-estimate">
            <span>{t('This turn', '本轮进度', '本輪進度')}</span>
            <ProgressRing percent={estimate} />
            <span>{estimate}%</span>
          </div>
        )}
      </header>
      <dl>
        {[
          [t('Total span', '会话总跨度', '對話總跨度'), elapsed(span)],
          [t('In turns', '轮次内耗时', '輪次內耗時'), elapsed(work)],
          [
            t('Between turns', '轮次间隔', '輪次間隔'),
            ranges.length === 1 ? '—' : span === work ? '0s' : elapsed(span - work),
          ],
        ].map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <div className="wp-controls">
        <div>
          {[t('Timeline', '按时间', '按時間'), t('Grouped', '按类别', '按類別')].map((label, i) => (
            <button
              key={label}
              aria-pressed={grouped === !!i}
              onClick={() => {
                if (grouped === !!i) return;
                const el = list.current;
                if (el && el.scrollHeight > el.clientHeight &&
                    el.scrollHeight - el.clientHeight - el.scrollTop <= 12)
                  requestAnimationFrame(() => { el.scrollTop = el.scrollHeight; });
                setGrouped(!!i);
              }}
            >
              {label}
            </button>
          ))}
        </div>
        {count > 0 && (
          <button
            onClick={() => {
              setDetails(!details);
              setOverrides({});
              setFollow(false);
            }}
          >
            {details
              ? t('Collapse details', '收起详情', '收起詳情')
              : t('Expand details', '展开详情', '展開詳情')}
          </button>
        )}
      </div>
      <div
        className="wp-scroll"
        ref={list}
        onScroll={(e) => {
          const el = e.currentTarget;
          if (reading?.current) reading.current.scrollTop = el.scrollTop;
          if (follow && el.scrollHeight - el.clientHeight - el.scrollTop > 12) setFollow(false);
        }}
      >
        {turns.map((turn, index) => {
          const key = 'turn' + index;
          const open = overrides[key] ?? (details || turn === last);
          const rows = open ? stages(turn, grouped) : [];
          return (
            <div key={key}>
              <button className="wp-row" aria-expanded={open} onClick={() => toggle(key, open)}>
                <ChevronRight size={14} />
                <span>
                  <strong>
                    {t(
                      'Turn ' + (index + 1),
                      '第 ' + (index + 1) + ' 轮',
                      '第 ' + (index + 1) + ' 輪'
                    )}
                  </strong>
                  <small>
                    {turn.actions.length + turn.assistants.size > 0
                      ? operations(turn.actions.length + turn.assistants.size)
                      : !open && status(turn)}
                  </small>
                </span>
                <time>{elapsed(duration(intervals(turn), now))}</time>
              </button>
              {open && (
                <div className="wp-line">
                  {rows.map((row) => {
                    if ('assistant' in row) {
                      const { assistant, count, startMarker } = row;
                      const finished = startMarker || assistant.phase === 'end' || assistants?.ended.has(assistant.activation_id);
                      const busy = !finished && turn.live && !stopping;
                      const ended = finished &&
                        (turn.live ? !stopping : turn.terminal === 'completed');
                      const state = busy ? 'running' : ended && !startMarker ? 'done' : 'unknown';
                      return (
                        <div key={grouped ? assistant.child_session_id : assistant.event_id} className="wp-row wp-assistant">
                          <i data-state={state} />
                          <span className={grouped ? undefined : 'wp-visit'}>
                            <strong className="block truncate" title={assistant.label}>{assistant.label}</strong>
                            <small data-state={state}>
                              {count > 1 && t(`${count} runs · `, `参与 ${count} 次 · `, `參與 ${count} 次 · `)}
                              {startMarker ? t('Started', '开始', '開始') : busy ? pending : finished
                                ? t('Ended', '已结束', '已結束')
                                : t('No result', '暂无结果', '暫無結果')}
                            </small>
                          </span>
                          {!grouped && <time>{new Date(assistant.created_at * 1000).toLocaleTimeString(intl.locale, { hour12: false })}</time>}
                        </div>
                      );
                    }
                    const { title, actions } = row;
                    const id = key + grouped + actions[0].id;
                    const busy = actions.some((a) => a.state === 'running');
                    const done = actions.every((a) => a.state === 'done');
                    const unsuccessful = actions.filter((a) => a.state === 'failed').length;
                    const expanded = overrides[id] ?? details;
                    const known = actions.every(
                      (a) => a.end !== undefined || a.state === 'running'
                    );
                    return (
                      <div key={id} className="wp-stage">
                        <button
                          className="wp-row"
                          aria-expanded={expanded}
                          onClick={() => toggle(id, expanded, key)}
                        >
                          <i data-state={busy ? 'running' : done ? 'done' : 'unknown'} />
                          <ChevronRight size={13} />
                          <span>
                            <strong>{title}</strong>
                            <small>
                              {operations(actions.length)}
                              {known && ' · ' + elapsed(duration(actions, now))}
                              {unsuccessful > 0 &&
                                ' · ' +
                                  (actions.length > 1 ? unsuccessful + t(' ', ' 项', ' 項') : '') +
                                  failed}
                            </small>
                          </span>
                        </button>
                        {expanded && (
                          <ol>
                            {actions.map((action) => (
                              <ProgressAction
                                key={action.id}
                                action={action}
                                sessionId={snapshot?.session?.id}
                                now={now}
                                open={!!overrides[key + ':action:' + action.id]}
                                onInspect={() => {
                                  const item = key + ':action:' + action.id;
                                  toggle(item, !!overrides[item], key);
                                }}
                              />
                            ))}
                          </ol>
                        )}
                      </div>
                    );
                  })}
                  <div className="wp-end">
                    <i
                      data-state={
                        turn.live ? 'running' : turn.terminal === 'completed' ? 'done' : 'unknown'
                      }
                    />
                    {status(turn)}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
      {live && !follow && (
        <button
          className="wp-follow"
          onClick={() => {
            setFollow(true);
            setOverrides((prev) => ({ ...prev, ['turn' + (turns.length - 1)]: true }));
          }}
        >
          <ArrowDown size={14} />
          {t('Latest', '回到最新', '回到最新')}
        </button>
      )}
    </section>
  );
}
