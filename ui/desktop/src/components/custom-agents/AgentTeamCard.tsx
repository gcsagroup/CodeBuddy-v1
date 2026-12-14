import type { Ref, ReactNode } from 'react';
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
  modePicker,
}: {
  team: AgentTeam;
  canApply: boolean;
  onUse: () => void;
  onView: () => void;
  viewRef?: Ref<HTMLButtonElement>;
  modePicker?: ReactNode;
}) {
  const t = useTeamText();
  const [lead, ...members] = [team.main, ...team.members].map(slot =>
    mergeAgentProfileChange(slot.profile, slot.overrides)
  );
  const counts = new Map<string, number>();
  for (const member of members) counts.set(member.name, (counts.get(member.name) ?? 0) + 1);
  const roster = [...counts].map(([name, count]) => count > 1 ? name + ' × ' + count : name).join(' · ');
  return (
    <article className="agent-team-library-card agent-roster-card">
      <button
        ref={viewRef}
        type="button"
        aria-label={t('view', { name: team.name })}
        onClick={onView}
        className="agent-team-card-view"
      >
        <span className="agent-library-card-identity">
          <span className="agent-team-card-avatar">
            <AgentAvatar identity={team.id} avatar={team.avatar} className="size-12" />
          </span>
          <span className="min-w-0 flex-1">
            <strong className="line-clamp-2 break-words text-base font-semibold leading-6">
              {team.name}
            </strong>
            <span className="mt-1 block truncate text-xs text-text-secondary">
              {t('memberCount', { count: members.length + 1 })}
            </span>
          </span>
        </span>
        {team.description && <span className="mt-2 line-clamp-2 break-words text-sm leading-5">{team.description}</span>}
        <span className="mt-auto block w-full pt-3 text-xs text-text-secondary">
          <span className="block truncate">
            {t('leader')} · {lead.name} · {lead.inference?.model?.modelId ?? t('inheritedModel')}
          </span>
          <span aria-hidden="true" className="agent-roster-strip">
            {[lead, ...members].slice(0, 5).map((person, index) => (
              <AgentAvatar key={index} identity={person.id} avatar={person.avatar} className="size-7" />
            ))}
          </span>
          {roster && <span title={roster} className="mt-1 block truncate">{roster}</span>}
        </span>
      </button>
      <div className="agent-team-card-footer">
        <div className="w-full">{modePicker}</div>
        <button
          type="button"
          disabled={!canApply}
          aria-label={`${t('use')} ${team.name}`}
          onClick={onUse}
          className="agent-library-apply w-full"
        >
          {t('use')}
        </button>
      </div>
    </article>
  );
}
