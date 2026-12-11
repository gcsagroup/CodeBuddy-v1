import type { Ref, ReactNode } from 'react';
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
  return (
    <article className="agent-team-library-card">
      <button
        ref={viewRef}
        type="button"
        aria-label={t('view', { name: team.name })}
        onClick={onView}
        className="agent-team-card-view"
      >
        <span className="agent-library-card-identity">
          <span className="agent-team-card-avatar">
            <AgentAvatar avatar={team.avatar} className="size-12" />
          </span>
          <span className="min-w-0 flex-1">
            <strong className="line-clamp-2 break-words text-base font-semibold leading-6">
              {team.name}
            </strong>
            {team.tags[0] && (
              <span className="mt-1 inline-block max-w-full truncate rounded-full bg-background-secondary px-2 py-0.5 text-xs text-text-secondary">
                {team.tags[0]}
              </span>
            )}
          </span>
        </span>
        <span className="mt-3 line-clamp-2 w-full break-words text-sm leading-6 text-text-secondary">
          {team.description || t('libraryHint')}
        </span>
      </button>
      <div className="agent-team-card-footer flex-wrap gap-3">
        <div className="w-full">{modePicker}</div>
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
