import { useId, useRef, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { buttonVariants } from '../ui/button';
import { AgentConfigurationFields, agentFieldClass } from './AgentConfigurationFields';
import { AgentRoleRevisionReview } from './AgentRoleRevisionReview';
import { AgentTeamAvatarEditor } from './AgentTeamAvatarEditor';
import type { AgentCatalog, AgentOverrides, AgentProfile, TeamSlotDraft } from './agentApi';
import { useTeamText } from './teamMessages';
import { useAgentText } from './agentMessages';

export function AgentTeamSlotEditor({
  slot,
  source,
  effective,
  profiles,
  avatars,
  catalog,
  main,
  busy,
  onUpdate,
  onReplace,
  onAdopt,
  onUpload,
  onRemove,
}: {
  slot: TeamSlotDraft;
  source: AgentProfile;
  effective: AgentProfile;
  profiles: AgentProfile[];
  avatars: string[];
  catalog: AgentCatalog;
  main: boolean;
  busy: boolean;
  onUpdate: (change: Partial<TeamSlotDraft>) => void;
  onReplace: (profile: AgentProfile) => void;
  onAdopt: (profile: AgentProfile) => void;
  onUpload: (file: File) => void;
  onRemove: () => void;
}) {
  const t = useTeamText();
  const agentText = useAgentText();
  const promptHintId = useId();
  const sourceDetails = useRef<globalThis.HTMLDetailsElement>(null);
  const [replacement, setReplacement] = useState<AgentProfile>();
  const latest = profiles.find((profile) => profile.id === slot.role.id);
  const changed = Object.keys(slot.overrides).length > 0;
  const updateOverrides = (change: Partial<AgentProfile>) => {
    const overrides = {
      ...slot.overrides,
      ...change,
      ...(change.inference
        ? { inference: { ...slot.overrides.inference, ...change.inference } }
        : {}),
      ...(change.capabilityModes
        ? { capabilityModes: { ...slot.overrides.capabilityModes, ...change.capabilityModes } }
        : {}),
    };
    // Removing a team override is different from explicit caller inheritance.
    if (Object.prototype.hasOwnProperty.call(change, 'inference') && change.inference === undefined)
      delete overrides.inference;
    if (Object.prototype.hasOwnProperty.call(change, 'mcpTools') && change.mcpTools === undefined)
      delete overrides.mcpTools;
    onUpdate({ overrides });
  };
  const restore = (key: keyof AgentOverrides) => {
    const overrides = { ...slot.overrides };
    delete overrides[key];
    if (key === 'skills' || key === 'tools' || key === 'mcpServers') {
      const modes = { ...overrides.capabilityModes };
      delete modes[key];
      if (Object.keys(modes).length) overrides.capabilityModes = modes;
      else delete overrides.capabilityModes;
      if (key === 'mcpServers') delete overrides.mcpTools;
    }
    onUpdate({ overrides });
  };
  const changedFields = [
    ...new Set([
      ...Object.keys(slot.overrides).filter((key) => key !== 'capabilityModes'),
      ...Object.keys(slot.overrides.capabilityModes ?? {}),
    ]),
  ] as (keyof AgentOverrides)[];
  const fieldNames: Partial<Record<keyof AgentOverrides, string>> = {
    name: t('memberName'),
    avatar: t('avatar'),
    prompt: t('prompt'),
    inference: t('models'),
    skills: t('skills'),
    tools: t('tools'),
    mcpServers: t('mcpServers'),
    mcpTools: t('mcpTools'),
    capabilities: t('capabilities'),
    capabilityModes: t('capabilities'),
    delegation: t('delegation'),
  };
  return (
    <section
      className="space-y-6"
      aria-label={t(main ? 'editLead' : 'editMember', { name: effective.name })}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="break-words text-lg font-semibold" tabIndex={-1} data-editor-heading>
            {effective.name}
          </h3>
          <p className="mt-1 text-sm text-text-secondary">
            {main
              ? `${t('leader')} · ${t('mainAgent')}`
              : t(changed ? 'customized' : 'roleSettings')}
          </p>
        </div>
        <button
          type="button"
          className={buttonVariants({ variant: 'ghost', size: 'sm' })}
          onClick={() => {
            if (sourceDetails.current) sourceDetails.current.open = true;
            sourceDetails.current?.querySelector('summary')?.focus();
          }}
        >
          {t('source')}
        </button>
      </div>
      {!latest && (
        <p role="alert" className="text-sm text-text-danger">
          {t('sourceDeleted')}
        </p>
      )}
      {latest && latest.revision !== slot.role.revision && (
        <p className="text-sm text-text-secondary">
          {t('newVersion')}{' '}
          <button
            type="button"
            className="underline underline-offset-4"
            onClick={() => {
              if (sourceDetails.current) sourceDetails.current.open = true;
              sourceDetails.current?.querySelector('summary')?.focus();
            }}
          >
            {t('reviewSource')}
          </button>
        </p>
      )}
      <AgentTeamAvatarEditor
        value={effective.avatar}
        avatars={avatars}
        onChange={(avatar) => updateOverrides({ avatar })}
        onUpload={onUpload}
      />
      <label className="block space-y-2 text-sm font-medium">
        {t('memberName')}
        <input
          required
          maxLength={80}
          data-focus-field="name"
          className={agentFieldClass}
          value={effective.name}
          onChange={(event) => updateOverrides({ name: event.target.value })}
        />
      </label>
      <label className="block space-y-2 text-sm font-medium">
        {t('duty')}
        <textarea
          rows={2}
          maxLength={4000}
          className={agentFieldClass}
          value={slot.duty}
          placeholder={t('dutyHint')}
          onChange={(event) => onUpdate({ duty: event.target.value })}
        />
      </label>
      <label className="block space-y-2 text-sm font-medium">
        {t('prompt')}
        <textarea
          required
          rows={7}
          maxLength={32000}
          data-focus-field="prompt"
          aria-label={t('prompt')}
          aria-describedby={promptHintId}
          className={`${agentFieldClass} resize-y leading-6`}
          value={effective.prompt}
          onChange={(event) => updateOverrides({ prompt: event.target.value })}
        />
        <span id={promptHintId} className="block text-xs font-normal leading-5 text-text-secondary">
          {t('promptHint')}
        </span>
      </label>
      <AgentConfigurationFields
        key={slot.id}
        catalog={catalog}
        profile={effective}
        member={!main}
        teamPosition
        onChange={updateOverrides}
      />
      <details
        ref={sourceDetails}
        className="codepro-disclosure border-t border-border-primary pt-4"
        open={!latest || undefined}
      >
        <summary className="cursor-pointer rounded text-sm font-medium focus-visible:outline-2 focus-visible:outline-text-primary">
          {t('source')}
        </summary>
        <div className="mt-4 space-y-4">
          <label className="block space-y-2 text-sm">
            {t('sourceRole')}
            <select
              className={agentFieldClass}
              value={slot.role.id}
              onChange={(event) => {
                const next = profiles.find((profile) => profile.id === event.target.value);
                if (!next || next.id === slot.role.id) return;
                if (changed) setReplacement(next);
                else onReplace(next);
              }}
            >
              {!latest && <option value={slot.role.id}>{source.name}</option>}
              {profiles.map((profile) => (
                <option key={profile.id} value={profile.id}>
                  {profile.name}
                </option>
              ))}
            </select>
          </label>
          <p className="text-xs leading-5 text-text-secondary">{t('sourceChangeHint')}</p>
          {replacement && (
            <div
              className="space-y-3 rounded-lg bg-background-secondary p-3"
              role="group"
              aria-label={t('replaceRole')}
            >
              <p className="text-sm">{t('replaceRoleHint', { name: replacement.name })}</p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className={buttonVariants({ variant: 'outline', size: 'sm' })}
                  onClick={() => {
                    onReplace(replacement);
                    setReplacement(undefined);
                  }}
                >
                  {t('replaceRole')}
                </button>
                <button
                  type="button"
                  className={buttonVariants({ variant: 'ghost', size: 'sm' })}
                  onClick={() => setReplacement(undefined)}
                >
                  {t('cancel')}
                </button>
              </div>
            </div>
          )}
          <p className="text-xs text-text-secondary">
            {t('roleVersion', { version: slot.role.revision })}
          </p>
          {latest && latest.revision !== slot.role.revision && (
            <AgentRoleRevisionReview
              adopted={source}
              latest={latest}
              busy={busy}
              onAdopt={() => onAdopt(latest)}
            />
          )}
          {changed && (
            <div className="space-y-3 border-t border-border-primary pt-4">
              <p className="text-xs text-text-secondary">{t('customized')}</p>
              <div className="flex flex-wrap gap-x-4 gap-y-2 text-xs">
                {changedFields.map((key) => (
                  <button
                    key={key}
                    type="button"
                    className="underline underline-offset-4"
                    onClick={() => restore(key)}
                  >
                    {key === 'mcpServers'
                      ? agentText('restoreMcpScope')
                      : t('restoreField', { field: fieldNames[key] ?? t('roleChanged') })}
                  </button>
                ))}
              </div>
              {slot.overrides.inference && (
                <div className="flex flex-wrap gap-4 text-xs">
                  {(['model', 'thinkingEffort'] as const)
                    .filter((key) =>
                      Object.prototype.hasOwnProperty.call(slot.overrides.inference, key)
                    )
                    .map((key) => (
                      <button
                        type="button"
                        key={key}
                        className="underline underline-offset-4"
                        onClick={() => {
                          const inference = { ...slot.overrides.inference };
                          delete inference[key];
                          onUpdate({ overrides: { ...slot.overrides, inference } });
                        }}
                      >
                        {t('restoreField', { field: t(key === 'model' ? 'model' : 'thinking') })}
                      </button>
                    ))}
                </div>
              )}
              <button
                type="button"
                className={buttonVariants({ variant: 'outline', size: 'sm' })}
                onClick={() => onUpdate({ overrides: {} })}
              >
                {t('restoreAll')}
              </button>
            </div>
          )}
        </div>
      </details>
      {!main && (
        <div className="space-y-2 border-t border-border-primary pt-5">
          <button
            type="button"
            className={buttonVariants({ variant: 'ghost', size: 'sm' })}
            onClick={onRemove}
          >
            <Trash2 className="size-4" />
            {t('removeMember')}
          </button>
          <p className="text-xs leading-5 text-text-secondary">{t('removeHint')}</p>
        </div>
      )}
    </section>
  );
}
