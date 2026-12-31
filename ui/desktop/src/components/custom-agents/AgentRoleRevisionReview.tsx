import type { AgentEffort, AgentProfile } from './agentApi';
import { buttonVariants } from '../ui/button';
import { AgentAvatar } from './AgentAvatar';
import { useIntl } from '../../i18n';
import { agentEffortMessages, useAgentText } from './agentMessages';
import { useTeamText } from './teamMessages';

function configurationRows(
  profile: AgentProfile,
  t: ReturnType<typeof useAgentText>,
  effortName: (effort: AgentEffort) => string
) {
  const mode = (key: 'skills' | 'tools' | 'mcpServers') =>
    (profile.capabilityModes?.[key] ?? profile.capabilities ?? 'selected') === 'inherit'
      ? t('inheritCaller')
      : t('selectedScope');
  const list = (items: string[] | undefined) =>
    items === undefined ? t('unspecified') : items.length ? items.join('\n') : t('emptyList');
  const model = profile.inference?.model,
    effort = profile.inference?.thinkingEffort;
  return {
    name: profile.name,
    avatar: profile.avatar,
    prompt: profile.prompt,
    tags: list(profile.tags),
    inference: t(profile.inference === undefined ? 'inferenceDisabled' : 'inferenceEnabled'),
    model:
      model === undefined
        ? t('unspecified')
        : model === null
          ? t('inheritCaller')
          : `${model.providerId} / ${model.modelId}`,
    thinking:
      effort === undefined
        ? t('unspecified')
        : effort === null
          ? t('inheritCaller')
          : effortName(effort),
    skills: [mode('skills'), list(profile.skills), profile.disabledSkills?.length
      ? t('disabledSkills') + ' · ' + list(profile.disabledSkills) : ''].filter(Boolean).join('\n'),
    tools: `${mode('tools')}\n${list(profile.tools)}`,
    mcpServers: `${mode('mcpServers')}\n${list(profile.mcpServers)}`,
    mcpTools: list(profile.mcpTools),
    delegation: t(
      profile.delegation === undefined
        ? 'defaultPolicy'
        : profile.delegation
          ? 'delegationAllowed'
          : 'off'
    ),
  };
}

/** A comparison of saved role definitions, not a preview of runtime authority. */
export function AgentRoleRevisionReview({
  adopted,
  latest,
  busy,
  onAdopt,
}: {
  adopted: AgentProfile;
  latest: AgentProfile;
  busy: boolean;
  onAdopt: () => void;
}) {
  const t = useAgentText(),
    teamText = useTeamText(),
    intl = useIntl();
  const effortName = (effort: AgentEffort) => intl.formatMessage(agentEffortMessages[effort]);
  const before = configurationRows(adopted, t, effortName),
    after = configurationRows(latest, t, effortName);
  const changed = (Object.keys(before) as (keyof typeof before)[]).filter(
    (key) => before[key] !== after[key]
  );
  const labels: Record<keyof typeof before, string> = {
    name: t('name'),
    avatar: teamText('avatar'),
    prompt: teamText('prompt'),
    tags: t('tagsLabel'),
    inference: t('independentInference'),
    model: teamText('model'),
    thinking: t('thinkingLevel'),
    skills: t('scopeLabel', { kind: teamText('skills') }),
    tools: t('scopeLabel', { kind: teamText('tools') }),
    mcpServers: t('scopeLabel', { kind: teamText('mcpServers') }),
    mcpTools: t('mcpToolList'),
    delegation: teamText('delegation'),
  };
  return (
    <details className="rounded-lg border border-border-primary bg-background-secondary/30 p-3">
      <summary className="cursor-pointer text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-4">
        {t('versionChanges', { from: adopted.revision ?? '—', to: latest.revision ?? '—' })}
      </summary>
      <div
        className="mt-4 space-y-4"
        role="region"
        aria-label={t('versionRegion', { name: adopted.name })}
      >
        <p className="text-xs leading-5 text-text-primary/80">{t('versionHint')}</p>
        {changed.length ? (
          <dl className="space-y-4">
            {changed.map((key) => (
              <div key={key} className="min-w-0">
                <dt className="mb-2 text-sm font-medium">{labels[key]}</dt>
                <dd className="grid min-w-0 gap-2 sm:grid-cols-2">
                  {[
                    {
                      label: t('adoptedVersion', { version: adopted.revision ?? '—' }),
                      identity: adopted.id, value: before[key],
                    },
                    {
                      label: t('newVersion', { version: latest.revision ?? '—' }),
                      identity: latest.id, value: after[key],
                    },
                  ].map((item) => (
                    <div
                      key={item.label}
                      className="min-w-0 rounded-md border border-border-primary bg-background-primary p-3"
                    >
                      <p className="mb-2 text-xs text-text-primary/70">{item.label}</p>
                      {key === 'avatar' ? (
                        <AgentAvatar identity={item.identity} avatar={item.value} className="size-10" />
                      ) : (
                        <p className="max-h-48 overflow-y-auto whitespace-pre-wrap break-words text-sm leading-6 [overflow-wrap:anywhere]">
                          {item.value}
                        </p>
                      )}
                    </div>
                  ))}
                </dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="text-sm text-text-primary/80">{t('unchangedVersion')}</p>
        )}
        <button
          type="button"
          className={buttonVariants({ variant: 'outline', size: 'sm' })}
          disabled={busy}
          onClick={onAdopt}
        >
          {t('adoptVersion', { version: latest.revision ?? '—' })}
        </button>
      </div>
    </details>
  );
}
