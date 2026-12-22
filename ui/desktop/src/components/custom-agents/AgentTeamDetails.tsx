import { useRevealDisclosure } from './revealAgentSection';
import { AgentInstructions } from './AgentInstructions';
import { useTopicExamples } from './AgentEditorFields';
import { useLayoutEffect, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { ArrowLeft, ArrowUpRight, ChevronRight, ChevronUp } from 'lucide-react';
import { buttonVariants } from '../ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../ui/dialog';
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

function MemberSkills({ label, names, skills }: {
  label: string;
  names: string[];
  skills: AgentChoice[];
}) {
  const t = useTeamText();
  const list = useRef<HTMLUListElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [overflow, setOverflow] = useState(false);
  useLayoutEffect(() => {
    const node = list.current;
    if (!node || expanded) return;
    const measure = () => {
      const rows = new Set(Array.from(node.children, item => item.getBoundingClientRect().top));
      setOverflow(rows.size > 2 ||
        Array.from(node.children).some(item => item.scrollWidth > item.clientWidth + 1));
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
          <button type="button" aria-expanded={expanded}
            className="ml-auto flex items-center gap-1 text-xs text-text-secondary hover:text-text-primary"
            onClick={() => setExpanded(!expanded)}
          >
            {t(expanded ? 'collapseList' : 'showAll')}
            <ChevronUp aria-hidden className={`size-3.5 motion-safe:transition-transform ${expanded ? '' : 'rotate-180'}`} />
          </button>
        )}
      </dt>
      <dd>
        <ul ref={list} className={expanded ? '' : 'is-preview'}>
          {names.map(name => (
            <li key={name} title={name}>
              {skills.find(skill => skill.name === name)?.title?.trim() || name}
            </li>
          ))}
        </ul>
      </dd>
    </div>
  );
}

export function AgentTeamDetails({
  team,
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
  const suggestions = useTopicExamples(team.tags,team.name);
  const examples = team.examples.length ? team.examples : suggestions;
  const [allExamples, setAllExamples] = useState(false);
  useEffect(() => {
    if (!active) return;
    const origin = !slotId && lastSlot.current ? memberButtons.current.get(lastSlot.current) : null;
    (origin ?? heading.current)?.focus();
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
    ) : scopeRow(label, names);
  const scopeRow = (label: string, items?: string[]) => (
    <div key={label}>
      <dt>{label}</dt>
      <dd>
        {items === undefined ? t('inheritedScope') : items.length === 0 ? t('noneSelected') : (
          <ul className="flex flex-wrap gap-1.5">
            {items.map(item => (
              <li className="min-w-0 rounded-md bg-background-secondary px-2 py-0.5 text-text-primary" key={item}>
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
    return (
      <button
        key={item.id}
        ref={button => {
          if (button) memberButtons.current.set(item.id, button);
          else memberButtons.current.delete(item.id);
        }}
        type="button"
        className="agent-team-member-row"
        aria-label={t('viewMember', { name: effective.name })}
        onClick={() => onViewSlot(item.id)}
      >
        <span className="agent-team-avatar">
          <AgentAvatar identity={item.profile.id} avatar={effective.avatar} />
        </span>
        <span className="min-w-0 flex-1">
          <strong>{effective.name}</strong>
          <span className="agent-team-member-duty">{item.duty || t('noDuty')}</span>
          {!allFollowChat && (
            <span className="agent-team-member-model">
              {effective.inference?.model?.modelId ?? t('inheritedModel')}
              {effective.inference?.thinkingEffort
                ? ' · ' + (effective.inference.thinkingEffort === 'none' ? intl.formatMessage(effortMessages.offStatus) : t('thinking') + ' ' + intl.formatMessage(effortMessages[effective.inference.thinkingEffort]))
                : ''}
            </span>
          )}
        </span>
        <ChevronRight className="size-3.5 shrink-0 text-text-secondary" aria-hidden="true" />
      </button>
    );
  };
  return (
    <Dialog
      open={active}
      onOpenChange={(open) => {
        if (!open) onBack();
      }}
    >
      <DialogContent
        className={'agent-team-dialog' + (profile ? ' agent-team-member-dialog' : '')}
        style={{ height: profile ? expandedHeight : undefined }}
        overlayClassName="bg-black/30"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          heading.current?.focus();
        }}
        onCloseAutoFocus={(event) => event.preventDefault()}
        onEscapeKeyDown={event => {
          if (profile) {
            event.preventDefault();
            onViewSlot(undefined);
          }
        }}
      >
        <header className="agent-team-detail-header">
          <button
            type="button"
            className="agent-team-back"
            onClick={() => (profile ? onViewSlot(undefined) : onBack())}
          >
            <ArrowLeft className="size-3.5" />
            <span className="min-w-0 truncate">{profile ? team.name : fromChat ? agentText('backChat') : t('backList')}</span>
          </button>
          <div className="agent-team-identity">
            <span className="agent-team-avatar agent-team-avatar-large">
              <AgentAvatar identity={slot ? slot.profile.id : team.id} avatar={profile?.avatar ?? team.avatar} className="size-10" />
            </span>
            <div className="min-w-0 flex-1">
              <DialogTitle asChild>
                <h2
                  ref={heading}
                  tabIndex={-1}
                  className="agent-team-detail-title"
                  title={profile?.name ?? team.name}
                >
                  {profile?.name ?? team.name}
                </h2>
              </DialogTitle>
              {profile && (
                <p className="agent-team-detail-description">
                  {slot?.id === team.main.id ? t('leader') : t('members')}
                </p>
              )}
              {!profile && allFollowChat && (
                <p className="agent-team-detail-description text-text-secondary">{t('inheritedModel')}</p>
              )}
              <DialogDescription className="sr-only">
                {profile
                  ? (slot?.id === team.main.id ? t('leader') : t('members')) +
                    ' · ' +
                    (slot?.duty || t('noDuty'))
                  : team.description}
              </DialogDescription>
            </div>
          </div>
        </header>
        <section className="agent-team-detail-body" aria-label={t('details', { name: team.name })}>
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
                <details className="agent-team-summary codepro-disclosure" onToggle={revealCapabilities}>
                  <summary>
                    <span>{t('capabilities')}</span>
                    <span className="agent-team-summary-value">
                      {profile.mcpTools === undefined && !profile.disabledSkills?.length &&
                      !profile.skills.length && scopes.every(key => scopeMode(profile, key) === 'inherit')
                        ? t('inheritedScope')
                        : scopes.every(key => scopeMode(profile, key) === 'selected' && !profile[key].length)
                          && !profile.mcpTools?.length
                          ? t('noneSelected')
                          : agentText('customize')}
                    </span>
                    <ChevronRight aria-hidden="true" />
                  </summary>
                  <dl className="agent-team-config-facts">
                    {skillRow(t('skills'), inheritsSkills ? undefined : profile.skills)}
                    {inheritsSkills && profile.skills.length > 0 &&
                      skillRow(agentText('supportingSkills'), profile.skills)}
                    {inheritsSkills && !!profile.disabledSkills?.length &&
                      skillRow(agentText('disabledSkills'), profile.disabledSkills)}
                    {scopeRow(t('tools'), scopeMode(profile, 'tools') === 'inherit' ? undefined : profile.tools)}
                    {scopeRow(t('mcpServers'), scopeMode(profile, 'mcpServers') === 'inherit' ? undefined : profile.mcpServers)}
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
              {!!team.description && <p className="agent-team-purpose">{team.description}</p>}
              <section className="agent-team-section">
                <h3>{t('leader')}</h3>
                {member(team.main)}
              </section>
              {!!team.members.length && (
                <section className="agent-team-section">
                  <h3>
                    {t('members')} <span>{team.members.length}</span>
                  </h3>
                  <div className="agent-team-member-grid">{team.members.map(member)}</div>
                </section>
              )}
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
                      {allExamples ? t('fewerExamples') : t('moreExamples', { count: examples.length - previewCount })}
                    </button>
                  )}
                </section>
              )}
              {!!team.instructions && (
                <section className="agent-team-section">
                  <h3>{t('collaboration')}</h3>
                  <p className="agent-team-collaboration">{team.instructions}</p>
                </section>
              )}
            </>
          )}
        </section>
        <footer className="agent-team-detail-footer">
          {((slot && profile) || !preset) && (
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  disabled={busy}
                  className={buttonVariants({ variant: 'ghost', size: 'sm', className: 'agent-more-trigger' })}
                  aria-label={t('more', { name: profile?.name ?? team.name })}
                >
                  {t('moreButton')} <ChevronUp className="size-3.5" aria-hidden />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                side="top" align="start"
                onCloseAutoFocus={(event) => {
                  if (menuNavigation.current) {
                    event.preventDefault();
                    menuNavigation.current = false;
                  }
                }}
              >
                {!profile && (
                  <>
                    <DropdownMenuItem disabled={busy} onSelect={onCopy}>
                      {t('copy')}
                    </DropdownMenuItem>
                    <DropdownMenuItem disabled={busy} onSelect={onDelete}>
                      {t('delete')}
                    </DropdownMenuItem>
                  </>
                )}
                {slot && profile && (
                  <>
                    <DropdownMenuItem
                      disabled={!canApply}
                      onSelect={() => {
                        menuNavigation.current = true;
                        onSingleUse(slot.id);
                      }}
                    >
                      {t('singleUse')}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      disabled={busy}
                      onSelect={() => {
                        menuNavigation.current = true;
                        onCopyRole(slot.id);
                      }}
                    >
                      {t('saveAgent')}
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          {!profile && (
            <p>{preset ? t('defaultHint') : t('memberCount', { count: team.members.length + 1 })}</p>
          )}
          {profile && slot ? (
            <button
              type="button"
              disabled={busy}
              className={buttonVariants({ variant: 'outline', size: 'sm' })}
              onClick={() => onEditSlot(slot.id)}
            >
              {preset ? agentText('customize') : t('editMemberAction')}
            </button>
          ) : (
            <>
              <button
                type="button"
                disabled={busy}
                className={buttonVariants({ variant: 'outline', size: 'sm' })}
                onClick={onEdit}
              >
                {preset ? agentText('customize') : t('edit')}
              </button>
              <button
                type="button"
                disabled={!canApply}
                className={buttonVariants({ variant: 'outline', size: 'sm' })}
                onClick={onUse}
              >
                {t('use')}
              </button>
            </>
          )}
        </footer>
      </DialogContent>
    </Dialog>
  );
}
