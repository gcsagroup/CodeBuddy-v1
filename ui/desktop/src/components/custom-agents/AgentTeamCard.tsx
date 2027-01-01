import { useIntl } from '../../i18n';
import { selectNativeText } from '../../utils/nativeLocalization';
import { ArrowRight, ArrowUpRight } from 'lucide-react';
import type { Ref } from 'react';
import { mergeAgentProfileChange } from './AgentConfigurationFields';
import { AgentAvatar } from './AgentAvatar';
import type { AgentProfile, AgentTeam } from './agentApi';
import { useTeamText } from './teamMessages';

export function AgentTeamCard({
  team,
  displayRole,
  sourceLabel,
  canApply,
  onUse,
  onView,
  viewRef,
}: {
  team: AgentTeam;
  displayRole: (profile: AgentProfile) => string;
  sourceLabel?: string;
  canApply: boolean;
  onUse: () => void;
  onView: () => void;
  viewRef?: Ref<HTMLButtonElement>;
}) {
  const t = useTeamText();
  const { locale } = useIntl();
  const people = [team.main, ...team.members].map((slot) =>
    mergeAgentProfileChange(slot.profile, slot.overrides)
  );
  const labels = people.map((person, index) =>
    index === 0 ? t('leaderNamed', { name: displayRole(person) }) : displayRole(person)
  );
  const roster = labels.join(' · ');
  const name = sourceLabel ? `${team.name} · ${sourceLabel}` : team.name;
  return (
    <article className="agent-team-library-card agent-roster-card">
      <button
        ref={viewRef}
        type="button"
        aria-label={t('view', { name })}
        aria-description={roster}
        onClick={onView}
        className="agent-team-card-view"
      >
        <span className="team-card-title">
          <span className="agent-team-card-avatar">
            <AgentAvatar identity={team.id} avatar={team.avatar} className="size-10" />
          </span>
          <strong title={team.name}>{team.name}</strong>
          {sourceLabel && <span className="shrink-0 text-xs text-text-secondary">{sourceLabel}</span>}
        </span>
        <span className="team-card-description">{team.description || roster}</span>
        <span className="team-card-summary" title={roster}>
          <span className="team-card-people" aria-hidden="true">
            {people.slice(0, 4).map((person, i) => (
              <span key={i}>
                <AgentAvatar
                  identity={person.id}
                  teamId={team.id}
                  slotId={i === 0 ? team.main.id : team.members[i - 1].id}
                  avatar={person.avatar}
                  className="size-5"
                />
              </span>
            ))}
          </span>
          <small aria-label={t('memberCount', { count: people.length })}>
            {people.length}{' '}
            {selectNativeText(locale, people.length === 1 ? 'member' : 'members', '人', '人')}
          </small>
          <span className="team-card-open">
            {selectNativeText(locale, 'View roles', '查看分工', '查看分工')}
            <ArrowRight size={14} aria-hidden />
          </span>
        </span>
      </button>
      <button
        type="button"
        disabled={!canApply}
        aria-label={`${t('use')} ${name}`}
        onClick={onUse}
        title={t('use')}
        className="agent-library-apply"
      >
        <ArrowUpRight size={16} aria-hidden="true" />
      </button>
    </article>
  );
}
