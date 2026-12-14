import { AgentAvatar } from './AgentAvatar';
import { useIntl } from '../../i18n';
import { agentEffortMessages, useAgentText } from './agentMessages';
import type { AgentProfile } from './agentApi';

export function AgentProfilePreview({ profile }: { profile: AgentProfile }) {
  const text = useAgentText();
  const intl = useIntl();
  return (
    <div className="flex min-w-0 items-start gap-3 text-sm">
      <div className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-background-secondary text-2xl">
        <AgentAvatar identity={profile.id} avatar={profile.avatar || 'app-logo'} />
      </div>
      <div className="min-w-0 flex-1 space-y-2 [overflow-wrap:anywhere]">
        <div className="font-semibold">{profile.name.trim() || text('createTitle')}</div>
        <p className="line-clamp-3 whitespace-pre-line leading-6">
          {profile.description?.trim() || profile.prompt.trim().slice(0, 180)}
        </p>
        {!!profile.tags?.length && (
          <div className="flex flex-wrap gap-1.5">
            {profile.tags.map((tag) => (
              <span
                key={tag}
                className="max-w-full truncate rounded-md bg-background-secondary px-2 py-1 text-xs"
              >
                {tag}
              </span>
            ))}
          </div>
        )}
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs leading-5 text-text-secondary">
          <span>
            {text('modelThinking')} ·{' '}
            {profile.inference?.model?.modelId || text('inheritConversation')}
            {profile.inference?.thinkingEffort &&
              ' · ' + intl.formatMessage(agentEffortMessages[profile.inference.thinkingEffort])}
          </span>
          <span>
            {text('supportingSkills')} · {profile.skills.length}
          </span>
        </div>
      </div>
    </div>
  );
}
