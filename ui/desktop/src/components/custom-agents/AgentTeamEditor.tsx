import type { RefObject } from 'react';
import { ArrowLeft, Plus } from 'lucide-react';
import { buttonVariants } from '../ui/button';
import { AgentAvatar } from './AgentAvatar';
import {
  AgentStringList,
  agentFieldClass,
  mergeAgentProfileChange,
} from './AgentConfigurationFields';
import { AgentTeamAvatarEditor } from './AgentTeamAvatarEditor';
import { AgentTeamSlotEditor } from './AgentTeamSlotEditor';
import type { AgentCatalog, AgentProfile, AgentTeamDraft, TeamSlotDraft } from './agentApi';
import { useTeamText } from './teamMessages';

export type TeamEditorTarget = { kind: 'team' } | { kind: 'slot'; id: string };
export const teamEditorTargetKey = (target: TeamEditorTarget) =>
  target.kind === 'team' ? 'team' : `slot:${target.id}`;

export function AgentTeamEditor({
  draft,
  sources,
  target,
  profiles,
  avatars,
  catalog,
  formRef,
  busy,
  frozen,
  dirty,
  onTarget,
  onMetadata,
  onSlot,
  onUpload,
  onAddMember,
  onRemoveMember,
  onBack,
  onCancel,
  onSave,
}: {
  draft: AgentTeamDraft;
  sources: Record<string, AgentProfile>;
  target: TeamEditorTarget;
  profiles: AgentProfile[];
  avatars: string[];
  catalog: AgentCatalog;
  formRef: RefObject<globalThis.HTMLFormElement | null>;
  busy: boolean;
  frozen: boolean;
  dirty: boolean;
  onTarget: (target: TeamEditorTarget) => void;
  onMetadata: (change: Partial<AgentTeamDraft>) => void;
  onSlot: (id: string, change: Partial<TeamSlotDraft>, source?: AgentProfile) => void;
  onUpload: (file: File, slotId?: string) => void;
  onAddMember: () => void;
  onRemoveMember: (id: string) => void;
  onBack: () => void;
  onCancel: () => void;
  onSave: () => void;
}) {
  const t = useTeamText();
  const slots = [draft.main, ...draft.members];
  const effective = (slot: TeamSlotDraft) =>
    sources[slot.id] && mergeAgentProfileChange(sources[slot.id], slot.overrides);
  const activeSlot =
    target.kind === 'slot' ? slots.find((slot) => slot.id === target.id) : undefined;
  const activeProfile = activeSlot && effective(activeSlot);
  const options: {
    target: TeamEditorTarget;
    label: string;
    profile?: AgentProfile;
    main?: boolean;
  }[] = [
    { target: { kind: 'team' }, label: t('teamInfo') },
    ...slots.map((slot) => ({
      target: { kind: 'slot' as const, id: slot.id },
      label: effective(slot)?.name ?? t('missingSource'),
      profile: effective(slot),
      main: slot.id === draft.main.id,
    })),
  ];
  const replaceSource = (slot: TeamSlotDraft, profile: AgentProfile, keepOverrides: boolean) => {
    if (!profile.id || !profile.revision) return;
    onSlot(
      slot.id,
      {
        role: { id: profile.id, revision: profile.revision },
        copyFrom: undefined,
        ...(keepOverrides ? {} : { overrides: {} }),
      },
      profile
    );
  };
  return (
    <form
      ref={formRef}
      noValidate
      className="agent-team-product-editor space-y-6"
      onSubmit={(event) => {
        event.preventDefault();
        onSave();
      }}
    >
      <header className="space-y-4">
        <button
          type="button"
          disabled={busy}
          className={buttonVariants({ variant: 'ghost', size: 'sm' })}
          onClick={onBack}
        >
          <ArrowLeft className="size-4" />
          {t('backDetails')}
        </button>
        <div>
          <h2
            tabIndex={-1}
            className="break-words text-xl font-semibold outline-none"
            data-editor-heading
          >
            {t(draft.revision ? 'editTitle' : 'createTitle')}
            {draft.name && <span className="font-normal text-text-secondary"> · {draft.name}</span>}
          </h2>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-text-secondary">{t('editScope')}</p>
        </div>
      </header>
      <fieldset className="min-w-0" disabled={busy || frozen}>
        <div className="agent-team-editor-compact">
          <label className="block space-y-2 text-sm font-medium">
            {t('editTarget')}
            <select
              className={agentFieldClass}
              value={teamEditorTargetKey(target)}
              onChange={(event) =>
                onTarget(
                  event.target.value === 'team'
                    ? { kind: 'team' }
                    : { kind: 'slot', id: event.target.value.slice(5) }
                )
              }
            >
              {options.map((option) => (
                <option
                  key={teamEditorTargetKey(option.target)}
                  value={teamEditorTargetKey(option.target)}
                >
                  {option.main ? `${t('leader')} · ` : ''}
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="agent-team-editor-layout">
          <nav className="agent-team-editor-nav space-y-1" aria-label={t('editTarget')}>
            {options.map((option, index) => (
              <div key={teamEditorTargetKey(option.target)}>
                {index === 2 && (
                  <p className="px-3 pb-2 pt-5 text-xs font-medium text-text-secondary">
                    {t('members')}
                  </p>
                )}
                <button
                  type="button"
                  aria-current={
                    teamEditorTargetKey(option.target) === teamEditorTargetKey(target)
                      ? 'page'
                      : undefined
                  }
                  className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-sm focus-visible:outline-2 focus-visible:outline-text-primary ${teamEditorTargetKey(option.target) === teamEditorTargetKey(target) ? 'bg-background-secondary font-medium' : 'text-text-secondary hover:bg-background-secondary/60'}`}
                  onClick={() => onTarget(option.target)}
                >
                  {option.profile && (
                    <AgentAvatar identity={option.profile.id} avatar={option.profile.avatar} className="size-4 shrink-0" />
                  )}
                  <span className="min-w-0 break-words">
                    {option.main && (
                      <span className="mb-0.5 block text-xs font-normal text-text-secondary">
                        {t('leader')}
                      </span>
                    )}
                    {option.label}
                  </span>
                </button>
              </div>
            ))}
            <button
              type="button"
              disabled={!profiles.length || draft.members.length >= 32}
              className={`${buttonVariants({ variant: 'ghost', size: 'sm' })} mt-3 w-full justify-start`}
              onClick={onAddMember}
            >
              <Plus className="size-4" />
              {t('addMember')}
            </button>
          </nav>
          <div className="agent-team-editor-content">
            {target.kind === 'team' ? (
              <section className="max-w-2xl space-y-6" aria-label={t('teamInfo')}>
                <h3
                  tabIndex={-1}
                  className="text-lg font-semibold outline-none"
                  data-editor-heading
                >
                  {t('teamInfo')}
                </h3>
                <AgentTeamAvatarEditor
                  value={draft.avatar}
                  avatars={avatars}
                  onChange={(avatar) => onMetadata({ avatar })}
                  onUpload={(file) => onUpload(file)}
                />
                <label className="block space-y-2 text-sm font-medium">
                  {t('teamName')}
                  <input
                    required
                    maxLength={80}
                    data-focus-field="name"
                    className={agentFieldClass}
                    value={draft.name}
                    onChange={(event) => onMetadata({ name: event.target.value })}
                  />
                </label>
                <label className="block space-y-2 text-sm font-medium">
                  {t('description')}
                  <textarea
                    rows={3}
                    maxLength={512}
                    className={`${agentFieldClass} leading-6`}
                    placeholder={t('descriptionHint')}
                    value={draft.description}
                    onChange={(event) => onMetadata({ description: event.target.value })}
                  />
                </label>
                <div className="border-t border-border-primary pt-5">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                    <h4 className="text-sm font-medium">
                      {t('members')} · {draft.members.length}
                    </h4>
                    <button
                      type="button"
                      disabled={!profiles.length || draft.members.length >= 32}
                      className={buttonVariants({ variant: 'outline', size: 'sm' })}
                      onClick={onAddMember}
                    >
                      <Plus className="size-4" />
                      {t('addMember')}
                    </button>
                  </div>
                  <div className="divide-y divide-border-primary">
                    {slots.map((slot) => (
                      <button
                        key={slot.id}
                        type="button"
                        className="flex w-full items-center gap-3 py-3 text-left focus-visible:outline-2 focus-visible:outline-text-primary"
                        onClick={() => onTarget({ kind: 'slot', id: slot.id })}
                      >
                        <AgentAvatar
                          avatar={effective(slot)?.avatar ?? draft.avatar}
                          className="size-6 shrink-0"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block break-words text-sm font-medium">
                            {effective(slot)?.name}
                          </span>
                          <span className="mt-1 line-clamp-2 text-xs text-text-secondary">
                            {slot.id === draft.main.id ? t('leader') : slot.duty || t('noDuty')}
                          </span>
                        </span>
                        <span className="text-xs text-text-secondary">{t('editItem')}</span>
                      </button>
                    ))}
                  </div>
                </div>
                <details className="codepro-disclosure border-t border-border-primary pt-5">
                  <summary className="cursor-pointer text-sm font-medium">
                    {t('moreTeamSettings')}
                  </summary>
                  <div className="mt-4 space-y-5">
                    <label className="block space-y-2 text-sm">
                      {t('collaboration')}
                      <textarea
                        rows={4}
                        maxLength={16000}
                        className={`${agentFieldClass} leading-6`}
                        placeholder={t('collaborationHint')}
                        value={draft.instructions}
                        onChange={(event) => onMetadata({ instructions: event.target.value })}
                      />
                    </label>
                    <label className="block space-y-2 text-sm">
                      {t('tags')}
                      <AgentStringList
                        label={t('tagsLabel')}
                        value={draft.tags}
                        onChange={(tags) => onMetadata({ tags })}
                      />
                    </label>
                    <label className="block space-y-2 text-sm">
                      {t('examplesLabel')}
                      <AgentStringList
                        label={t('examplesList')}
                        value={draft.examples}
                        onChange={(examples) => onMetadata({ examples })}
                      />
                    </label>
                  </div>
                </details>
              </section>
            ) : activeSlot && activeProfile ? (
              <AgentTeamSlotEditor
                key={activeSlot.id}
                slot={activeSlot}
                source={sources[activeSlot.id]}
                effective={activeProfile}
                profiles={profiles}
                avatars={avatars}
                catalog={catalog}
                main={activeSlot.id === draft.main.id}
                busy={busy}
                onUpdate={(change) => onSlot(activeSlot.id, change)}
                onReplace={(profile) => replaceSource(activeSlot, profile, false)}
                onAdopt={(profile) => replaceSource(activeSlot, profile, true)}
                onUpload={(file) => onUpload(file, activeSlot.id)}
                onRemove={() => onRemoveMember(activeSlot.id)}
              />
            ) : (
              <p role="alert">{t('missingSource')}</p>
            )}
          </div>
        </div>
        <footer className="agent-team-save-bar">
          <p className="agent-team-save-status mr-auto text-xs leading-5 text-text-secondary">
            {t('onlyTeam')} · {dirty ? t('unsaved') : t('saveHint')}
          </p>
          <button
            type="button"
            className={buttonVariants({ variant: 'outline', size: 'sm' })}
            onClick={onCancel}
          >
            {t('cancel')}
          </button>
          <button type="submit" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
            {t('save')}
          </button>
        </footer>
      </fieldset>
    </form>
  );
}
