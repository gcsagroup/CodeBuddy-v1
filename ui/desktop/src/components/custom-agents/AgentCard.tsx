import { AgentAvatar } from './AgentAvatar';
import type { AgentProfile } from './agentApi';
import { useAgentText } from './agentMessages';
import type { Ref } from 'react';

export function AgentCard({
  profile,
  description,
  tags,
  activeTag,
  applyLabel,
  disabled,
  onApply,
  onView,
  viewRef,
}: {
  profile: AgentProfile;
  description: string;
  tags: string[];
  activeTag?: string;
  applyLabel: string;
  disabled: boolean;
  onApply: () => void;
  onView: () => void;
  viewRef?: Ref<HTMLButtonElement>;
}) {
  const t = useAgentText();
  const visibleTags = activeTag && tags.includes(activeTag)
    ? [activeTag, ...tags.filter((tag) => tag !== activeTag)]
    : tags;
  return (
    <article className="agent-team-library-card agent-person-card">
      <button
        ref={viewRef}
        type="button"
        className="agent-team-card-view"
        aria-label={t('viewAgent', { name: profile.name })}
        onClick={onView}
      >
        <span className="agent-library-card-identity">
          <span className="agent-team-card-avatar">
            <AgentAvatar identity={profile.id} avatar={profile.avatar} className="size-12" />
          </span>
          <span
            role="heading"
            aria-level={3}
            title={profile.name}
            className="min-w-0 line-clamp-2 [overflow-wrap:anywhere] text-base font-semibold leading-6"
          >
            {profile.name}
          </span>
        </span>
        <span className="agent-person-description line-clamp-3 w-full break-words text-sm text-text-secondary">
          {description}
        </span>
      </button>
      <div className="agent-team-card-footer">
        <span className="flex min-w-0 flex-1 flex-wrap gap-1.5" title={tags.join(' · ')}>
          {visibleTags.slice(0, 2).map((tag) => (
            <span key={tag} className="agent-person-tag max-w-full whitespace-normal [overflow-wrap:anywhere]" data-active={tag === activeTag}>
              {tag}
            </span>
          ))}
        </span>
        <button
          type="button"
          disabled={disabled}
          aria-label={`${applyLabel} ${profile.name}`}
          title={applyLabel}
          onClick={onApply}
          className="agent-library-apply"
        >
          {t('applyShort')}
        </button>
      </div>
    </article>
  );
}
