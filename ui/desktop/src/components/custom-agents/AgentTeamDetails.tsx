import { useRevealDisclosure } from './revealAgentSection';
import { AgentInstructions } from './AgentInstructions';
import { useTopicExamples } from './AgentEditorFields';
import {
  useLayoutEffect,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import { selectNativeText } from '../../utils/nativeLocalization';
import {
  ArrowLeft,
  ArrowRight,
  Copy,
  Pencil,
  Layers,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ChevronDown,
  Network,
  List,
} from 'lucide-react';
import { buttonVariants } from '../ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import { defineMessages, useIntl } from '../../i18n';
import { AgentAvatar } from './AgentAvatar';
import { mergeAgentProfileChange } from './AgentConfigurationFields';
import type { AgentChoice, AgentProfile, AgentTeam, TeamSlot } from './agentApi';
import { useTeamText } from './teamMessages';
import { useAgentText } from './agentMessages';

const effortMessages = defineMessages({
  default: { id: 'thinkingEffortPicker.default', defaultMessage: 'Service default' },
  none: { id: 'thinkingEffortPicker.off', defaultMessage: 'Off' },
  offStatus: { id: 'thinkingEffortPicker.offStatus', defaultMessage: 'Thinking off' },
  minimal: { id: 'thinkingEffortPicker.minimal', defaultMessage: 'Minimal' },
  low: { id: 'thinkingEffortPicker.low', defaultMessage: 'Low' },
  medium: { id: 'thinkingEffortPicker.medium', defaultMessage: 'Medium' },
  high: { id: 'thinkingEffortPicker.high', defaultMessage: 'High' },
  xhigh: { id: 'thinkingEffortPicker.xhigh', defaultMessage: 'Extra high' },
  max: { id: 'thinkingEffortPicker.max', defaultMessage: 'Maximum' },
});

function MemberSkills({
  label,
  names,
  skills,
}: {
  label: string;
  names: string[];
  skills: AgentChoice[];
}) {
  const t = useTeamText();
  const list = useRef<globalThis.HTMLUListElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [overflow, setOverflow] = useState(false);
  useLayoutEffect(() => {
    const node = list.current;
    if (!node || expanded) return;
    const measure = () => {
      const rows = new Set(Array.from(node.children, (item) => item.getBoundingClientRect().top));
      setOverflow(
        rows.size > 2 ||
          Array.from(node.children).some((item) => item.scrollWidth > item.clientWidth + 1)
      );
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [names, skills, expanded]);

  return (
    <div className="agent-member-skills">
      <dt>
        {label} <span className="text-xs text-text-secondary">{names.length}</span>
        {overflow && (
          <button
            type="button"
            aria-expanded={expanded}
            className="ml-auto flex items-center gap-1 text-xs text-text-secondary hover:text-text-primary"
            onClick={() => setExpanded(!expanded)}
          >
            {t(expanded ? 'collapseList' : 'showAll')}
            <ChevronUp
              aria-hidden
              className={`size-3.5 motion-safe:transition-transform ${expanded ? '' : 'rotate-180'}`}
            />
          </button>
        )}
      </dt>
      <dd>
        <ul ref={list} className={expanded ? '' : 'is-preview'}>
          {names.map((name) => (
            <li key={name} title={name}>
              {skills.find((skill) => skill.name === name)?.title?.trim() || name}
            </li>
          ))}
        </ul>
      </dd>
    </div>
  );
}

export function AgentTeamDetails({
  navigation,
  team,
  displayRole,
  skills,
  profiles,
  preset,
  busy,
  canApply,
  active = true,
  slotId,
  feedback,
  hasDraft,
  onBack,
  fromChat,
  onUse,
  onUseExample,
  onEdit,
  onEditSlot,
  onSingleUse,
  onCopyRole,
  onViewSlot,
  onResume,
  onCopy,
  onDelete,
  headingRef,
}: {
  team: AgentTeam;
  displayRole: (profile: AgentProfile) => string;
  navigation?: { index: number; count: number; move: (offset: number) => void };
  skills: AgentChoice[];
  profiles: AgentProfile[];
  preset: boolean;
  busy: boolean;
  canApply: boolean;
  active?: boolean;
  slotId?: string;
  feedback?: ReactNode;
  hasDraft?: boolean;
  onBack: () => void;
  fromChat: boolean;
  onUse: () => void;
  onEdit: () => void;
  onEditSlot: (slotId: string) => void;
  onUseExample: (text: string) => void;
  onSingleUse: (slotId: string) => void;
  onCopyRole: (slotId: string) => void;
  onViewSlot: (slotId?: string) => void;
  onResume: () => void;
  onCopy: () => void;
  onDelete: () => void;
  headingRef?: RefObject<globalThis.HTMLHeadingElement | null>;
}) {
  const t = useTeamText(),
    agentText = useAgentText(),
    intl = useIntl(),
    localHeading = useRef<globalThis.HTMLHeadingElement>(null);
  const heading = headingRef ?? localHeading;
  const menuNavigation = useRef(false);
  const memberButtons = useRef(new Map<string, HTMLButtonElement>());
  const lastSlot = useRef<string | undefined>(undefined);
  const [expandedHeight, setExpandedHeight] = useState<number>();
  useEffect(() => setExpandedHeight(undefined), [team.id, slotId, active]);
  const revealCapabilities = useRevealDisclosure();
  const previewCount = 2;
  const suggestions = useTopicExamples(team.tags, team.name);
  const examples = team.examples.length ? team.examples : suggestions;
  const [list, setList] = useState(false);
  const [allExamples, setAllExamples] = useState(false);
  const memberHeading = useRef<globalThis.HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    if (!active) return;
    const origin = !slotId && lastSlot.current ? memberButtons.current.get(lastSlot.current) : null;
    const target = memberHeading.current ?? origin ?? heading.current;
    target?.focus({ preventScroll: true });
    if (slotId || origin) target?.scrollIntoView?.({ block: 'nearest' });
    lastSlot.current = slotId;
  }, [active, team.id, slotId, heading]);
  const slot = [team.main, ...team.members].find((item) => item.id === slotId);
  const profile = slot && mergeAgentProfileChange(slot.profile, slot.overrides);
  const model = profile?.inference?.model,
    effort = profile?.inference?.thinkingEffort;
  const effortName = effort ? intl.formatMessage(effortMessages[effort]) : t('inheritedThinking');
  const scopeMode = (value: AgentProfile, key: 'skills' | 'tools' | 'mcpServers') =>
    value.capabilityModes?.[key] ?? (value.capabilities === 'inherit' ? 'inherit' : 'selected');
  const scopes = ['skills', 'tools', 'mcpServers'] as const;
  const inheritsSkills = profile && scopeMode(profile, 'skills') === 'inherit';
  const skillRow = (label: string, names?: string[]) =>
    names?.length ? (
      <MemberSkills key={label} label={label} names={names} skills={skills} />
    ) : (
      scopeRow(label, names)
    );
  const scopeRow = (label: string, items?: string[]) => (
    <div key={label}>
      <dt>{label}</dt>
      <dd>
        {items === undefined ? (
          t('inheritedScope')
        ) : items.length === 0 ? (
          t('noneSelected')
        ) : (
          <ul className="flex flex-wrap gap-1.5">
            {items.map((item) => (
              <li
                className="min-w-0 rounded-md bg-background-secondary px-2 py-0.5 text-text-primary"
                key={item}
              >
                {item}
              </li>
            ))}
          </ul>
        )}
      </dd>
    </div>
  );
  const allFollowChat = [team.main, ...team.members].every((item) => {
    const { inference } = mergeAgentProfileChange(item.profile, item.overrides);
    return !inference?.model?.modelId && !inference?.thinkingEffort;
  });
  const member = (item: TeamSlot) => {
    const effective = mergeAgentProfileChange(item.profile, item.overrides);
    const name = displayRole(effective);
    return (
      <button
        key={item.id}
        ref={(button) => {
          if (button) memberButtons.current.set(item.id, button);
          else memberButtons.current.delete(item.id);
        }}
        type="button"
        className="agent-team-member-row"
        title={item.duty || t('noDuty')}
        aria-label={t('viewMember', { name })}
        aria-pressed={slotId === item.id}
        onClick={() => onViewSlot(slotId === item.id ? undefined : item.id)}
      >
        <span className="agent-team-avatar">
          <AgentAvatar
            identity={item.profile.id}
            teamId={team.id}
            slotId={item.id}
            avatar={effective.avatar}
          />
        </span>
        <span className="min-w-0 flex-1">
          <strong>{name}</strong>
          <small className="studio-position">
            {item.id === team.main.id
              ? t('leader')
              : selectNativeText(intl.locale, 'On demand', '按需参与', '按需參與')}
          </small>
          <span className="agent-team-member-duty">{item.duty || t('noDuty')}</span>
          {!allFollowChat && (
            <span className="agent-team-member-model">
              {effective.inference?.model?.modelId ?? t('inheritedModel')}
              {effective.inference?.thinkingEffort
                ? ' · ' +
                  (effective.inference.thinkingEffort === 'none'
                    ? intl.formatMessage(effortMessages.offStatus)
                    : t('thinking') +
                      ' ' +
                      intl.formatMessage(effortMessages[effective.inference.thinkingEffort]))
                : ''}
            </span>
          )}
        </span>
        <ChevronRight className="size-3.5 shrink-0 text-text-secondary" aria-hidden="true" />
      </button>
    );
  };
  const actions = (position?: TeamSlot) => (
    <div className="agent-team-detail-footer">
      {(position || !preset) && (
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              disabled={busy}
              className={buttonVariants({
                variant: 'ghost',
                size: 'sm',
                className: 'agent-more-trigger',
              })}
              aria-label={t('more', {
                name: position ? displayRole(profile ?? position.profile) : team.name,
              })}
            >
              {t('moreButton')} <ChevronDown className="size-3.5" aria-hidden />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            side="bottom"
            align="start"
            onCloseAutoFocus={(event) => {
              if (menuNavigation.current) {
                event.preventDefault();
                menuNavigation.current = false;
              }
            }}
          >
            {!position && (
              <>
                <DropdownMenuItem disabled={busy} onSelect={onCopy}>
                  {t('copy')}
                </DropdownMenuItem>
                <DropdownMenuItem disabled={busy} onSelect={onDelete}>
                  {t('delete')}
                </DropdownMenuItem>
              </>
            )}
            {position && (
              <>
                <DropdownMenuItem
                  disabled={!canApply}
                  onSelect={() => {
                    menuNavigation.current = true;
                    onSingleUse(position.id);
                  }}
                >
                  {t('singleUse')}
                </DropdownMenuItem>
                <DropdownMenuItem
                  disabled={busy}
                  onSelect={() => {
                    menuNavigation.current = true;
                    onCopyRole(position.id);
                  }}
                >
                  {t('saveAgent')}
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {position ? (
        <button
          type="button"
          disabled={busy}
          className={buttonVariants({ variant: 'outline', size: 'sm' })}
          onClick={() => onEditSlot(position.id)}
        >
          {preset
            ? selectNativeText(intl.locale, 'Customize member', '自定义成员', '自訂成員')
            : t('editMemberAction')}
        </button>
      ) : (
        <>
          <button
            type="button"
            disabled={busy}
            className={buttonVariants({ variant: 'outline', size: 'sm' })}
            onClick={onEdit}
          >
            {preset ? <Copy size={14} aria-hidden /> : <Pencil size={14} aria-hidden />}
            {preset ? agentText('customize') : t('edit')}
          </button>
          <button
            type="button"
            disabled={!canApply}
            className={buttonVariants({ variant: 'outline', size: 'sm' })}
            onClick={onUse}
          >
            {t('use')} <ArrowRight size={15} aria-hidden />
          </button>
        </>
      )}
    </div>
  );
  return (
    <section
      className="studio-team-detail"
      aria-label={team.name}
      onKeyDown={(event) => {
        if (
          event.defaultPrevented ||
          event.nativeEvent.isComposing ||
          event.altKey ||
          event.ctrlKey ||
          event.metaKey ||
          event.shiftKey ||
          !event.currentTarget.contains(event.target as globalThis.Node)
        )
          return;
        if (event.key === 'Escape') {
          event.preventDefault();
          if (slot) onViewSlot(undefined);
          else onBack();
        } else if (
          navigation &&
          !busy &&
          !slot &&
          (event.key === 'ArrowLeft' || event.key === 'ArrowRight')
        ) {
          event.preventDefault();
          navigation.move(event.key === 'ArrowLeft' ? -1 : 1);
        }
      }}
    >
      <nav className="studio-team-nav">
        <button type="button" className="agent-team-back" onClick={onBack}>
          <ArrowLeft size={16} />
          {fromChat ? agentText('backChat') : t('backList')}
        </button>
        {navigation && (
          <div className="studio-team-pager">
            <span aria-live="polite">
              {navigation.index + 1} / {navigation.count}
            </span>
            <button
              type="button"
              aria-label={selectNativeText(
                intl.locale,
                'Previous team',
                '上一个团队',
                '上一個團隊'
              )}
              disabled={busy || navigation.index === 0}
              onClick={() => navigation.move(-1)}
            >
              <ChevronLeft size={16} />
            </button>
            <button
              type="button"
              aria-label={selectNativeText(intl.locale, 'Next team', '下一个团队', '下一個團隊')}
              disabled={busy || navigation.index === navigation.count - 1}
              onClick={() => navigation.move(1)}
            >
              <ChevronRight size={16} />
            </button>
          </div>
        )}
      </nav>
      <div className="studio-team-board">
        <header className="agent-team-detail-header">
          <div className="agent-team-identity">
            <span className="agent-team-avatar agent-team-avatar-large">
              <AgentAvatar
                teamId={team.id}
                identity={team.id}
                avatar={team.avatar}
                className="size-10"
              />
            </span>
            <div className="min-w-0 flex-1">
              <h2 tabIndex={-1} ref={heading} className="agent-team-detail-title">
                {team.name}
              </h2>
              {team.description && (
                <p className="agent-team-detail-description">{team.description}</p>
              )}
            </div>
          </div>
          {actions()}
        </header>
        <div className={'studio-roster' + (list ? ' as-list' : '')}>
          <div className="studio-roster-heading">
            <section>
              <h3>{selectNativeText(intl.locale, 'Team roles', '团队分工', '團隊分工')}</h3>
              <p>
                {selectNativeText(
                  intl.locale,
                  'Select a member to see responsibilities',
                  '选择成员查看职责',
                  '選擇成員查看職責'
                )}
              </p>
            </section>
            <div>
              <button
                type="button"
                aria-pressed={!list}
                onClick={() => setList(false)}
                aria-label={selectNativeText(intl.locale, 'Show diagram', '分工图', '分工圖')}
              >
                <Network size={16} />
              </button>
              <button
                type="button"
                aria-pressed={list}
                onClick={() => setList(true)}
                aria-label={selectNativeText(intl.locale, 'Show list', '成员列表', '成員清單')}
              >
                <List size={16} />
              </button>
            </div>
          </div>
          <div
            className="studio-network"
            data-members={team.members.length}
            data-grouped={team.members.length > 2 || undefined}
          >
            <div className="studio-lead">{member(team.main)}</div>
            {team.members.length > 0 && (
              <>
                <svg
                  className="studio-links"
                  viewBox="0 0 400 116"
                  preserveAspectRatio="none"
                  aria-hidden="true"
                >
                  {(team.members.length === 2 ? [96, 304] : [200]).map((end) => {
                    const connection = `M200 0 V22 C200 76 ${end} 40 ${end} 98 V116`;
                    return (
                      <g key={end} fill="none" stroke="currentColor">
                        <path d={connection} vectorEffect="non-scaling-stroke" strokeWidth="1.4" />
                        <path className="studio-link-highlight" d={connection} pathLength="100" />
                      </g>
                    );
                  })}
                </svg>
                <div className="studio-members">{team.members.map(member)}</div>
              </>
            )}
          </div>
          <div className="studio-roster-legend">
            <span>{t('leader')}</span>
            <span>{selectNativeText(intl.locale, 'On demand', '按需参与', '按需參與')}</span>
            <span>{t('memberCount', { count: team.members.length + 1 })}</span>
          </div>
        </div>
        <div className="studio-team-info">
          <section
            key={slot?.id ?? team.id}
            className="agent-team-detail-body"
            aria-label={t('details', { name: team.name })}
          >
            {feedback}
            {hasDraft && (
              <div className="agent-team-draft-note">
                <p>{t('viewSavedDraft')}</p>
                <button
                  type="button"
                  className={buttonVariants({ variant: 'outline', size: 'sm' })}
                  disabled={busy}
                  onClick={onResume}
                >
                  {t('resumeDraft')}
                </button>
              </div>
            )}
            {profile && slot ? (
              <>
                <button
                  type="button"
                  className="agent-team-back"
                  onClick={() => onViewSlot(undefined)}
                >
                  <ArrowLeft className="size-3.5" />
                  <span className="min-w-0 truncate">{team.name}</span>
                </button>
                <div className="agent-team-identity">
                  <span className="agent-team-avatar agent-team-avatar-large">
                    <AgentAvatar
                      teamId={team.id}
                      slotId={slot.id}
                      identity={slot.profile.id}
                      avatar={profile.avatar}
                      className="size-10"
                    />
                  </span>
                  <div className="min-w-0 flex-1">
                    <h3 tabIndex={-1} ref={memberHeading} className="agent-team-detail-title">
                      {displayRole(profile)}
                    </h3>
                    <p className="agent-team-detail-description">
                      {slot.id === team.main.id ? t('leader') : t('members')}
                    </p>
                  </div>
                </div>
                {actions(slot)}
                {!!slot.duty && (
                  <section className="agent-team-duty">
                    <h3>{t('duty')}</h3>
                    <p>{slot.duty}</p>
                  </section>
                )}
                <AgentInstructions
                  title={t('prompt')}
                  prompt={profile.prompt}
                  expandedHeight={expandedHeight}
                  setExpandedHeight={setExpandedHeight}
                />
                <div className="agent-team-settings-group">
                  <dl className="agent-team-config-facts">
                    <div>
                      <dt>{t('model')}</dt>
                      <dd>{model?.modelId ?? t('inheritedModel')}</dd>
                    </div>
                    <div>
                      <dt>{t('thinking')}</dt>
                      <dd>{effortName}</dd>
                    </div>
                  </dl>
                  <details
                    className="agent-team-summary codepro-disclosure"
                    onToggle={revealCapabilities}
                  >
                    <summary>
                      <span>{t('capabilities')}</span>
                      <span className="agent-team-summary-value">
                        {profile.mcpTools === undefined &&
                        !profile.disabledSkills?.length &&
                        !profile.skills.length &&
                        scopes.every((key) => scopeMode(profile, key) === 'inherit')
                          ? t('inheritedScope')
                          : scopes.every(
                                (key) =>
                                  scopeMode(profile, key) === 'selected' && !profile[key].length
                              ) && !profile.mcpTools?.length
                            ? t('noneSelected')
                            : agentText('customize')}
                      </span>
                      <ChevronRight aria-hidden="true" />
                    </summary>
                    <dl className="agent-team-config-facts">
                      {skillRow(t('skills'), inheritsSkills ? undefined : profile.skills)}
                      {inheritsSkills &&
                        profile.skills.length > 0 &&
                        skillRow(agentText('supportingSkills'), profile.skills)}
                      {inheritsSkills &&
                        !!profile.disabledSkills?.length &&
                        skillRow(agentText('disabledSkills'), profile.disabledSkills)}
                      {scopeRow(
                        t('tools'),
                        scopeMode(profile, 'tools') === 'inherit' ? undefined : profile.tools
                      )}
                      {scopeRow(
                        t('mcpServers'),
                        scopeMode(profile, 'mcpServers') === 'inherit'
                          ? undefined
                          : profile.mcpServers
                      )}
                      {profile.mcpTools !== undefined && scopeRow(t('mcpTools'), profile.mcpTools)}
                    </dl>
                  </details>
                </div>
                {!profiles.some((item) => item.id === slot.profile.id) && (
                  <p className="mt-2 text-sm text-text-danger">{t('sourceDeleted')}</p>
                )}
              </>
            ) : (
              <>
                {!!examples.length && (
                  <section className="agent-team-section">
                    <h3>{t('examples')}</h3>
                    <ul className="agent-team-examples">
                      {(allExamples ? examples : examples.slice(0, previewCount)).map(
                        (example, index) => (
                          <li key={index}>
                            <button
                              type="button"
                              disabled={busy}
                              title={t('useExample', { example })}
                              aria-label={t('useExample', { example })}
                              onClick={() => onUseExample(example)}
                            >
                              <span>{example}</span>
                              <ArrowUpRight className="size-4 shrink-0" aria-hidden="true" />
                            </button>
                          </li>
                        )
                      )}
                    </ul>
                    {examples.length > previewCount && (
                      <button
                        type="button"
                        className={buttonVariants({ variant: 'ghost', size: 'sm' })}
                        aria-expanded={allExamples}
                        onClick={() => setAllExamples(!allExamples)}
                      >
                        <ChevronRight aria-hidden className={allExamples ? 'rotate-90' : ''} />
                        {allExamples
                          ? t('fewerExamples')
                          : t('moreExamples', { count: examples.length - previewCount })}
                      </button>
                    )}
                  </section>
                )}
                {!!team.instructions && (
                  <div className="agent-team-section">
                    <AgentInstructions
                      title={t('collaboration')}
                      prompt={team.instructions}
                      expandedHeight={expandedHeight}
                      setExpandedHeight={setExpandedHeight}
                    />
                  </div>
                )}
                {(preset || allFollowChat) && (
                  <p className="studio-team-meta">
                    <Layers size={14} aria-hidden />
                    {preset && t('defaultHint')}
                    {preset && allFollowChat && ' · '}
                    {allFollowChat && t('inheritedModel')}
                  </p>
                )}
              </>
            )}
          </section>
        </div>
      </div>
    </section>
  );
}
