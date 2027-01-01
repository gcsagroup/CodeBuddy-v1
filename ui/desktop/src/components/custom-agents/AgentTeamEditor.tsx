import { useEditorEscape } from './useEditorEscape';
import { useIntl } from '../../i18n';
import { useState, type PointerEvent, type RefObject } from 'react';
import { ArrowLeft, ChevronRight, Plus } from 'lucide-react';
import { buttonVariants } from '../ui/button';
import { StudioLive } from './StudioLibrary';
import { AgentAvatar } from './AgentAvatar';
import { mergeAgentProfileChange } from './AgentConfigurationFields';
import { revealOpenSection } from './revealAgentSection';
import { EditorIdentity, TeamInstructions } from './AgentEditorFields';
import { AgentTeamSlotEditor } from './AgentTeamSlotEditor';
import type { AgentCatalog, AgentProfile, AgentTeamDraft, TeamSlotDraft } from './agentApi';
import { useTeamText } from './teamMessages';

export type TeamEditorTarget = { kind: 'team' } | { kind: 'slot'; id: string };
export const teamEditorTargetKey = (target: TeamEditorTarget) =>
  target.kind === 'team' ? 'team' : `slot:${target.id}`;

export function AgentTeamEditor({
  draft,
  displayRole,
  originId,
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
  backLabel,
  onCancel,
  onSave,
}: {
  draft: AgentTeamDraft;
  displayRole: (profile: AgentProfile) => string;
  originId?: string;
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
  backLabel: string;
  onCancel: () => void;
  onSave: () => void;
}) {
  useEditorEscape(formRef, !busy && !frozen, onCancel);
  const t = useTeamText();
  const intl = useIntl();
  const [hovered, setHovered] = useState<string>();
  const [focused, setFocused] = useState<string>();
  const highlighted = hovered ?? focused;
  const highlight = (id: string) => ({
    'data-highlighted': highlighted === id || undefined,
    onPointerEnter: (event: PointerEvent) => {
      if (event.pointerType !== 'touch') setHovered(id);
    },
    onPointerLeave: () => setHovered(undefined),
    onPointerCancel: () => setHovered(undefined),
  });
  const slots = [draft.main, ...draft.members];
  const effective = (slot: TeamSlotDraft) =>
    sources[slot.id] && mergeAgentProfileChange(sources[slot.id], slot.overrides);
  const activeSlot =
    target.kind === 'slot' ? slots.find((slot) => slot.id === target.id) : undefined;
  const activeProfile = activeSlot && effective(activeSlot);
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
    <div className="studio-edit">
      <form
        ref={formRef}
        noValidate
        className="agent-team-product-editor draft-review"
        onSubmit={(event) => {
          event.preventDefault();
          onSave();
        }}
      >
        <header className="space-y-4">
          <button type="button" disabled={busy} className="draft-link max-w-full" onClick={onBack}>
            <ArrowLeft size={14} />
            <span className="min-w-0 truncate">{backLabel}</span>
          </button>
        </header>
        <fieldset className="min-w-0 agent-team-editor-content" disabled={busy || frozen}>
          <h2 tabIndex={-1} className="mb-5 text-xl font-semibold outline-none" data-editor-heading>
            {t(draft.revision ? 'editTitle' : 'createTitle')}
          </h2>
          <section aria-label={t('teamInfo')}>
            <EditorIdentity
              identity={originId ?? draft.id}
              team
              value={draft}
              locked={busy || frozen}
              avatars={avatars}
              suggestions={profiles.flatMap((profile) => profile.tags ?? [])}
              onAvatar={(value) =>
                typeof value === 'string' ? onMetadata({ avatar: value }) : onUpload(value)
              }
              onName={(name) => onMetadata({ name })}
              onDescription={(description) => onMetadata({ description })}
              onTags={(tags) => onMetadata({ tags })}
            />
            <div className="mt-6 mb-1 flex items-center justify-between gap-3">
              <h3 className="text-base font-semibold">{t('members')}</h3>
              <button
                type="button"
                disabled={!profiles.length || draft.members.length >= 32}
                className={buttonVariants({ variant: 'ghost', size: 'sm' })}
                onClick={onAddMember}
              >
                <Plus className="studio-add-member size-4" />
                {t('addMember')}
              </button>
            </div>
            {slots.map((slot) => {
              const profile = effective(slot);
              const open = activeSlot?.id === slot.id;
              return (
                <details
                  key={slot.id}
                  className="draft-fold draft-member relative"
                  open={open}
                  onToggle={revealOpenSection}
                >
                  <summary
                    {...highlight(slot.id)}
                    aria-expanded={open}
                    onFocus={(event) => {
                      if (event.currentTarget.matches(':focus-visible')) setFocused(slot.id);
                    }}
                    onBlur={() => setFocused(undefined)}
                    onClick={(event) => {
                      event.preventDefault();
                      onTarget(open ? { kind: 'team' } : { kind: 'slot', id: slot.id });
                    }}
                  >
                    {open && activeProfile ? (
                      <span className="size-8 shrink-0" aria-hidden="true" />
                    ) : (
                      <AgentAvatar
                        avatar={profile?.avatar ?? draft.avatar}
                        identity={profile?.id}
                        teamId={originId ?? draft.id}
                        slotId={slot.id}
                        className="size-8 shrink-0 text-xl"
                      />
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-baseline gap-x-2">
                        <strong className="font-semibold">
                          {profile?.name ? displayRole(profile) : t('missingSource')}
                        </strong>
                        <span className="text-xs text-text-muted">
                          {slot.id === draft.main.id
                            ? t('leader')
                            : intl.formatMessage({
                                id: 'agentDrafts.member',
                                defaultMessage: 'Member',
                              })}
                        </span>
                      </span>
                      {slot.duty && (
                        <span className="draft-duty mt-1 line-clamp-2 text-xs leading-relaxed text-text-secondary">
                          {slot.duty}
                        </span>
                      )}
                    </span>
                    <ChevronRight />
                  </summary>
                  {open &&
                    (activeSlot && activeProfile ? (
                      <AgentTeamSlotEditor
                        displayRole={displayRole}
                        teamId={originId ?? draft.id}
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
                    ))}
                </details>
              );
            })}
            <TeamInstructions team={draft} onChange={onMetadata} />
          </section>
          <footer className="draft-actions flex flex-wrap items-center justify-end gap-2">
            {dirty && <span className="mr-auto text-xs text-text-secondary">{t('unsaved')}</span>}
            <button
              type="button"
              className={buttonVariants({ variant: 'outline', size: 'sm' })}
              onClick={onCancel}
            >
              {t('cancel')}
            </button>
            <button type="submit" className={buttonVariants({ size: 'sm' })}>
              {t('save')}
            </button>
          </footer>
        </fieldset>
      </form>
      <StudioLive value={draft} identity={originId ?? draft.id}>
        <h4>{t('members')}</h4>
        <ol className="studio-live-team">
          {slots.map((slot) => {
            const person = effective(slot);
            return (
              <li
                key={slot.id}
                {...highlight(slot.id)}
                data-editing={(!highlighted && activeSlot?.id === slot.id) || undefined}
              >
                {person && (
                  <AgentAvatar
                    avatar={person.avatar}
                    identity={person.id}
                    teamId={originId ?? draft.id}
                    slotId={slot.id}
                    className="size-10 shrink-0 text-2xl"
                  />
                )}
                <span>
                  <b>{person?.name ? displayRole(person) : t('missingSource')}</b>
                  <small>
                    {slot.id === draft.main.id ? t('leader') : slot.duty || t('noDuty')}
                  </small>
                </span>
              </li>
            );
          })}
        </ol>
      </StudioLive>
    </div>
  );
}
