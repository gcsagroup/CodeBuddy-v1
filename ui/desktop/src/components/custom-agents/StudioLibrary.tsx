import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { ArrowLeft, ArrowUpRight, ChevronDown, ChevronRight } from 'lucide-react';
import * as ScrollArea from '@radix-ui/react-scroll-area';
import { ScrollBar } from '../ui/scroll-area';
import { useIntl } from '../../i18n';
import { selectNativeText } from '../../utils/nativeLocalization';
import type { AgentPreset, AgentProfile, AgentTeam } from './agentApi';
import { StudioWave } from './StudioWave';
import { AgentAvatar } from './AgentAvatar';
import { useAgentText } from './agentMessages';
import { presetName } from './presetDisplay';

// Presentation order only. The runtime catalog and its pagination keep their original order.
const order = [
  'ui-designer',
  'frontend-developer',
  'code-reviewer',
  'data-analyst',
  'meeting-notes-specialist',
  'product-manager',
  'senior-developer',
  'qa-engineer',
  'data-visualization-engineer',
  'document-generator',
  'prompt-engineer',
  'mcp-builder',
  'delivery-coordinator',
  'technical-writer',
  'image-prompt-engineer',
  'ux-researcher',
];
const rank = new Map(order.map((key, i) => [key, i]));
export function directoryOrder(items: AgentPreset[]) {
  return [...items].sort(
    (a, b) => (rank.get(a.key) ?? order.length) - (rank.get(b.key) ?? order.length)
  );
}

export function StudioTasks({
  presets,
  teams,
  onView,
  onTeam,
  expanded,
  onToggle,
}: {
  presets: AgentPreset[];
  teams: AgentTeam[];
  onView: (preset: AgentPreset) => void;
  onTeam: (id: string) => void;
  expanded: boolean;
  onToggle: () => void;
}) {
  const intl = useIntl();
  const text = (en: string, cn: string, tw: string) => selectNativeText(intl.locale, en, cn, tw);
  const designer = presets.find((p) => p.key === 'ui-designer');
  const notes = presets.find((p) => p.key === 'meeting-notes-specialist');
  const debug = teams.find((t) => t.id === '842317d0-686a-4aae-969d-606d22000002');
  if (!designer || !notes) return null;
  const actions = [
    {
      id: 'design',
      title: text('Improve the UI', '优化产品界面', '優化產品介面'),
      name: designer.profile.name,
      open: () => onView(designer),
    },
    {
      id: 'notes',
      title: text('Meeting notes', '整理会议纪要', '整理會議紀要'),
      name: notes.profile.name,
      open: () => onView(notes),
    },
    ...(debug
      ? [
          {
            id: 'debug',
            title: text('Debug code', '排查代码问题', '排查程式碼問題'),
            name: presetName(debug, intl),
            open: () => onTeam(debug.id),
          },
        ]
      : []),
  ];
  return (
    <section className="studio-tasks" aria-labelledby="studio-tasks-title">
      <div className="studio-task-heading">
        <h2 id="studio-tasks-title">{text('Start with a task', '从任务开始', '從任務開始')}</h2>
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls="studio-actions"
          aria-label={
            expanded
              ? text('Collapse tasks', '收起任务入口', '收起任務入口')
              : text('Show tasks', '展开任务入口', '展開任務入口')
          }
          onClick={onToggle}
        >
          {expanded ? text('Collapse', '收起', '收起') : text('Expand', '展开', '展開')}
          <ChevronDown size={14} aria-hidden className={expanded ? 'rotate-180' : ''} />
        </button>
      </div>
      <div id="studio-actions" className="studio-actions" hidden={!expanded}>
        {actions.map((item) => (
          <button type="button" key={item.id} data-topic={item.id} onClick={item.open}>
            <small>{item.name}</small>
            <strong>{item.title}</strong>
            <span aria-hidden="true">
              <ArrowUpRight size={16} />
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}

export function StudioCover({
  profile,
  identity,
}: {
  profile: Pick<AgentProfile, 'avatar'>;
  identity?: string;
}) {
  return (
    <div className="studio-cover">
      <StudioWave />
      <span aria-hidden="true">
        <AgentAvatar avatar={profile.avatar} identity={identity} className="size-16 text-4xl" />
      </span>
    </div>
  );
}

// Radix overlays its thumb on the native scrolling viewport. A reserved
// scrollbar gutter would cut a strip out of the cover on Windows.
function StudioScroll({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <ScrollArea.Root className="studio-scroll" type="scroll">
      <ScrollArea.Viewport className={`[&>div]:!block ${className}`}>
        {children}
      </ScrollArea.Viewport>
      {/* Keep the edge draggable even before the first wheel or keyboard scroll. */}
      <ScrollBar forceMount className="studio-scrollbar" />
    </ScrollArea.Root>
  );
}

export function StudioAgentBody({ editing, children }: { editing: boolean; children: ReactNode }) {
  if (editing) return <div className="agent-configuration-body space-y-4">{children}</div>;
  return (
    <StudioScroll className="agent-configuration-body">
      <div className="space-y-4">{children}</div>
    </StudioScroll>
  );
}

export function StudioLive({
  value,
  identity,
  children,
}: {
  value: Pick<AgentProfile, 'avatar' | 'name' | 'description' | 'tags'>;
  identity?: string;
  children: ReactNode;
}) {
  const { locale } = useIntl();
  const label = selectNativeText(locale, 'Live preview', '实时预览', '即時預覽');
  return (
    <aside className="studio-live" aria-label={label}>
      <h3>{label}</h3>
      <StudioScroll>
        <StudioCover profile={value} identity={identity} />
        <div className="studio-live-info">
          <strong>{value.name}</strong>
          {value.description && <p>{value.description}</p>}
          {!!value.tags?.length && (
            <ul>
              {value.tags.map((tag) => (
                <li key={tag}>{tag}</li>
              ))}
            </ul>
          )}
          {children}
        </div>
      </StudioScroll>
    </aside>
  );
}

export function StudioRail({
  profiles,
  displayName,
  current,
  onView,
  onBack,
  disabled,
}: {
  profiles: AgentProfile[];
  displayName: (profile: AgentProfile) => string;
  current?: string;
  onView: (profile: AgentProfile) => void;
  onBack: () => void;
  disabled: boolean;
}) {
  const { locale } = useIntl();
  const t = useAgentText();
  const currentButton = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    currentButton.current?.scrollIntoView?.({ block: 'nearest' });
  }, [current]);
  return (
    <aside
      className="studio-rail"
      aria-label={selectNativeText(locale, 'Role directory', '角色目录', '角色目錄')}
    >
      <button type="button" className="studio-back" onClick={onBack}>
        <ArrowLeft size={16} />
        {selectNativeText(locale, 'Back to directory', '返回目录', '返回目錄')}
      </button>
      <div>
        {profiles.map((p) => (
          <button
            key={p.id}
            type="button"
            disabled={disabled}
            aria-current={p.id === current ? 'true' : undefined}
            aria-label={t('viewAgent', { name: displayName(p) })}
            onClick={() => onView(p)}
            ref={p.id === current ? currentButton : undefined}
          >
            <AgentAvatar
              identity={p.id}
              avatar={p.avatar}
              className="studio-rail-avatar size-11 shrink-0 text-3xl"
            />
            <span>
              <strong title={displayName(p)}>{displayName(p)}</strong>
              <small>{p.description}</small>
            </span>
            {p.id === current && <ChevronRight size={15} className="shrink-0" />}
          </button>
        ))}
      </div>
    </aside>
  );
}
