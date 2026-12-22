import type { Ref } from 'react';
import { mergeAgentProfileChange } from './AgentConfigurationFields';
import { AgentAvatar } from './AgentAvatar';
import type { AgentTeam } from './agentApi';
import { useTeamText } from './teamMessages';

export function AgentTeamCard({
  team,
  canApply,
  onUse,
  onView,
  viewRef,
}: {
  team: AgentTeam;
  canApply: boolean;
  onUse: () => void;
  onView: () => void;
  viewRef?: Ref<HTMLButtonElement>;
}) {
  const t = useTeamText();
  const people = [team.main, ...team.members].map(slot =>
    mergeAgentProfileChange(slot.profile, slot.overrides)
  );
  const labels = people.map((person, index) =>
    index === 0 ? t('leaderNamed', { name: person.name }) : person.name
  );
  const roster = labels.join(' · ');
  return (
    <article className="agent-team-library-card agent-roster-card">
      <button
        ref={viewRef}
        type="button"
        aria-label={t('view', { name: team.name })}
        aria-description={roster}
        onClick={onView}
        className="agent-team-card-view"
      >
        <span className="agent-library-card-identity">
          <span className="agent-team-card-avatar">
            <AgentAvatar identity={team.id} avatar={team.avatar} className="size-10" />
          </span>
          <span className="min-w-0 flex-1">
            <strong className="block truncate text-base font-semibold leading-6">
              {team.name}
            </strong>
            <span aria-hidden="true" className="agent-roster-strip">
              {people.slice(0, 6).map((person, index) => (
                <span key={index} className="inline-flex">
                  <AgentAvatar identity={person.id} avatar={person.avatar} className="size-5" />
                </span>
              ))}
            </span>
          </span>
        </span>
        {team.description && <span className="mt-2 line-clamp-2 break-words text-sm leading-5 text-text-secondary">{team.description}</span>}
      </button>
      <div className="agent-team-card-footer">
        <span className="flex min-w-0 flex-1 flex-wrap gap-1.5">
          {team.tags.slice(0, 2).map(tag => (
            <span key={tag} className="agent-person-tag max-w-full truncate">{tag}</span>
          ))}
        </span>
        <button
          type="button"
          disabled={!canApply}
          aria-label={`${t('use')} ${team.name}`}
          onClick={onUse}
          className="agent-library-apply"
        >
          {t('use')}
        </button>
      </div>
    </article>
  );
}
