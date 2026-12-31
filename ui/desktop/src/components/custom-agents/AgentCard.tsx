import { AgentAvatar } from './AgentAvatar';
import { ArrowUpRight } from 'lucide-react';
import type { AgentProfile } from './agentApi';
import { useAgentText } from './agentMessages';
import type { Ref } from 'react';

export function AgentCard({
  profile,
  displayName,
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
  displayName: string;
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
  return (
    <article className="agent-team-library-card agent-person-card">
      <button
        ref={viewRef}
        type="button"
        className="agent-team-card-view"
        aria-label={t('viewAgent', { name: displayName })}
        onClick={onView}
      >
        <span className="agent-team-card-avatar">
          <AgentAvatar identity={profile.id} avatar={profile.avatar} className="size-12"/>
        </span>
        <span className="studio-card-text" title={[description, tags.join(' · ')].filter(Boolean).join('\n')}>
          <span role="heading" aria-level={3} title={displayName}>{displayName}</span>
          <span className="agent-person-description">{activeTag && <span className="studio-match">{activeTag}</span>}{description}</span>
        </span>
      </button>
      <button
          type="button"
          disabled={disabled}
          aria-label={`${applyLabel} ${displayName}`}
          title={applyLabel}
          onClick={onApply}
          className="agent-library-apply"
        >
          <span className="sr-only">{t('applyShort')}</span>
          <ArrowUpRight size={16} aria-hidden="true" />
        </button>
    </article>
  );
}
