import { ArrowUpRight } from 'lucide-react';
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
          <span className="min-w-0 flex-1">
            <span
              role="heading"
              aria-level={3}
              title={profile.name}
              className="block truncate text-base font-semibold leading-6"
            >
              {profile.name}
            </span>
            {tags[0] && (
              <span className="mt-1 flex min-w-0 items-center gap-1" title={tags.join(' · ')}>
                {visibleTags.slice(0, 2).map((tag) => (
                  <span
                    key={tag}
                    className="min-w-0 truncate rounded-full bg-background-secondary px-2 py-0.5 text-xs text-text-secondary"
                  >
                    {tag}
                  </span>
                ))}
              </span>
            )}
          </span>
        </span>
        <span className="mt-3 line-clamp-2 min-h-[2lh] w-full break-words text-sm leading-6 text-text-secondary">
          {description}
        </span>
      </button>
      <div className="agent-team-card-footer">
        <button
          type="button"
          disabled={disabled}
          aria-label={`${applyLabel} ${profile.name}`}
          onClick={onApply}
          className="agent-library-apply"
        >
          {applyLabel}
          <ArrowUpRight aria-hidden="true" size={15} />
        </button>
      </div>
    </article>
  );
}
