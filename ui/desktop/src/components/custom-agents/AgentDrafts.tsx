import { useIntl } from '../../i18n';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, Loader2, ChevronRight, Sparkles, Trash2 } from 'lucide-react';
import { buttonVariants } from '../ui/button';
import { MemberRolePicker, MemberSettings } from './MemberSettings';
import { agentDisplayName } from './presetDisplay';
import { revealOpenSection } from './revealAgentSection';
import { ProfileEditorFields, EditorIdentity, TeamInstructions } from './AgentEditorFields';
import { useTeamText } from './teamMessages';
import './agentDrafts.css';
import { AgentAvatar, readAvatar } from './AgentAvatar';
import { agentFieldClass, mergeAgentProfileChange } from './AgentConfigurationFields';
import {
  teamRequest,
  type AgentCatalog,
  type AgentConfigurationDraft,
  type AgentProfile,
  type AgentTeamDraft,
  type TeamSlotDraft,
} from './agentApi';
import { useAgentText } from './agentMessages';
import { AppEvents } from '../../constants/events';

type SaveResult = {
  profiles: AgentProfile[];
  teams: Array<{ id: string; revision: number; name: string }>;
};
type Review = {
  source: AgentConfigurationDraft;
  profiles: AgentProfile[];
  teams: AgentTeamDraft[];
  operation?: {
    sync?: boolean;
    id: string;
    content: string;
    profiles: AgentProfile[];
    teams: AgentTeamDraft[];
  };
  result?: SaveResult;
};
// Unsent form edits and an unknown save ACK survive navigation in this window.
// Durable candidates and successful receipts remain owned by the Host Store.
const reviews = new Map<string, Review>();
const buttonClass = buttonVariants({ variant: 'outline', size: 'sm' });

export function AgentDrafts({
  active,
  catalog,
  profiles,
  avatars,
  onSaved,
  onRefresh,
  initialDraft,
  onClose,
  onAdjust,
}: {
  initialDraft?: AgentConfigurationDraft;
  onClose?: () => void;
  onAdjust?: () => void;
  active: boolean;
  catalog: AgentCatalog;
  profiles: AgentProfile[];
  avatars: string[];
  onSaved: () => void;
  onRefresh?: () => Promise<void>;
}) {
  const intl = useIntl();
  const [drafts, setDrafts] = useState<AgentConfigurationDraft[]>([]),
    [review, setReview] = useState<Review | undefined>(
      () => initialDraft && (reviews.get(initialDraft.id) ?? fromSource(initialDraft))
    );
  const text = useAgentText();
  const t = useTeamText();
  function fromSource(source: AgentConfigurationDraft): Review {
    return {
      source,
      profiles: structuredClone(source.profiles),
      teams: structuredClone(source.teams),
    };
  }
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  const [discard, setDiscard] = useState(false);
  const generation = useRef(0),
    pending = useRef(false),
    form = useRef<globalThis.HTMLFormElement>(null);
  const listGeneration = useRef(0);
  const load = useCallback(async () => {
    const current = generation.current,
      request = ++listGeneration.current;
    try {
      const result = await teamRequest<{ drafts: AgentConfigurationDraft[] }>('drafts');
      if (current === generation.current && request === listGeneration.current) {
        setDrafts(result.drafts);
        setError('');
      }
    } catch (cause) {
      if (current === generation.current && request === listGeneration.current)
        setError(
          cause instanceof Error
            ? cause.message
            : intl.formatMessage({
                id: 'agentDrafts.couldNotLoadDrafts',
                defaultMessage: 'Could not load drafts.',
              })
        );
    }
  }, [intl]);
  useEffect(() => {
    if (active && !initialDraft) void load();
  }, [active, load, initialDraft]);
  useEffect(
    () => () => {
      generation.current++;
    },
    []
  );
  useEffect(() => {
    const operation = initialDraft && reviews.get(initialDraft.id)?.operation;
    if (!initialDraft?.origin || !operation?.sync) return;
    let ignore = false;
    void teamRequest<{ updateResult?: { candidateId: string; revision: number } }>('draft', {
      id: initialDraft.id,
      source: { sessionId: initialDraft.sessionId, callId: initialDraft.origin.callId },
      operationId: operation.id,
    })
      .then(({ updateResult }) => {
        if (
          ignore ||
          pending.current ||
          updateResult?.candidateId !== initialDraft.id ||
          updateResult.revision > initialDraft.revision ||
          reviews.get(initialDraft.id)?.operation !== operation
        )
          return;
        reviews.delete(initialDraft.id);
        setReview(fromSource(initialDraft));
      })
      .catch(() => {
        /* Keep the original operation for an explicit retry. */
      });
    return () => {
      ignore = true;
    };
  }, [initialDraft]);
  const update = (change: Partial<Review>) => {
    if (!review || pending.current || (review.operation && !review.result)) return;
    commitEdit(review, change);
  };
  function commitEdit(current: Review, change: Partial<Review>) {
    const next = { ...current, ...change, operation: undefined, result: undefined };
    reviews.set(next.source.id, next);
    setReview(next);
  }
  async function run(action: (current: number) => Promise<void>) {
    if (pending.current) return;
    pending.current = true;
    listGeneration.current++;
    const current = generation.current;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await action(current);
    } catch (cause) {
      if (current === generation.current)
        setError(
          cause instanceof Error
            ? cause.message
            : intl.formatMessage({
                id: 'agentDrafts.actionFailedTryAgain',
                defaultMessage: 'Action failed. Try again.',
              })
        );
    } finally {
      pending.current = false;
      listGeneration.current++;
      if (current === generation.current) setBusy(false);
    }
  }
  async function open(source: AgentConfigurationDraft) {
    await run(async (current) => {
      const latest = await teamRequest<{ draft: AgentConfigurationDraft; result?: SaveResult }>(
        'draft',
        { id: source.id }
      );
      if (current !== generation.current) return;
      if (latest.draft.status !== 'pending') {
        reviews.delete(source.id);
        if (latest.draft.status === 'applied') {
          window.dispatchEvent(new Event(AppEvents.AGENT_PROFILES_CHANGED));
          onSaved();
        }
        setNotice(
          latest.draft.status === 'applied'
            ? intl.formatMessage(
                {
                  id: 'agentDrafts.draftSavedNamesNotAutomaticallySelected',
                  defaultMessage: 'Draft saved: {names}. Not automatically selected.',
                },
                {
                  names: [...(latest.result?.profiles ?? []), ...(latest.result?.teams ?? [])]
                    .map((item) => item.name)
                    .join(', '),
                }
              )
            : intl.formatMessage({
                id: 'agentDrafts.draftAlreadyDiscarded',
                defaultMessage: 'Draft already discarded.',
              })
        );
        setDrafts((items) => items.filter((item) => item.id !== source.id));
        return;
      }
      const cached = reviews.get(source.id);
      const next =
        cached?.source.revision === latest.draft.revision
          ? cached
          : {
              source: latest.draft,
              profiles: structuredClone(latest.draft.profiles),
              teams: structuredClone(latest.draft.teams),
            };
      reviews.set(source.id, next);
      setReview(next);
      setDiscard(false);
    });
  }
  async function save(sync = false) {
    if (!review || !form.current?.reportValidity()) return;
    const captured = review;
    if (sync && !captured.operation && !reviews.has(captured.source.id)) {
      onAdjust?.();
      return;
    }
    const source =
      captured.source.sessionId && captured.source.origin
        ? { sessionId: captured.source.sessionId, callId: captured.source.origin.callId }
        : undefined;
    await run(async (current) => {
      const content = JSON.stringify({ profiles: captured.profiles, teams: captured.teams });
      if (!captured.operation)
        captured.operation = {
          sync,
          id: crypto.randomUUID(),
          content,
          profiles: structuredClone(captured.profiles),
          teams: structuredClone(captured.teams),
        };
      if (captured.operation.content !== content)
        throw new Error(
          intl.formatMessage({
            id: 'agentDrafts.confirmTheLastSaveBeforeSubmittingDifferent',
            defaultMessage: 'Confirm the last save before submitting different content.',
          })
        );
      let result = captured.result;
      if (!result) {
        try {
          if (captured.operation.sync) {
            await teamRequest('update-draft', {
              source,
              id: captured.source.id,
              expectedRevision: captured.source.revision,
              operationId: captured.operation.id,
              changes: { profiles: captured.operation.profiles, teams: captured.operation.teams },
            });
            reviews.delete(captured.source.id);
            if (current === generation.current) onAdjust?.();
            return;
          }
          result = await teamRequest<SaveResult>('apply-draft', {
            ...(source && { source }),
            id: captured.source.id,
            expectedRevision: captured.source.revision,
            operationId: captured.operation.id,
            profiles: captured.operation.profiles,
            teams: captured.operation.teams,
          });
          captured.result = result;
        } catch (cause) {
          if (cause && typeof cause === 'object' && 'code' in cause && cause.code === -32602)
            captured.operation = undefined;
          throw cause;
        } finally {
          if (!captured.operation?.sync || reviews.has(captured.source.id))
            reviews.set(captured.source.id, captured);
        }
      }
      window.dispatchEvent(new Event(AppEvents.AGENT_PROFILES_CHANGED));
      onSaved();
      if (current !== generation.current) return;
      setDrafts((items) => items.filter((item) => item.id !== captured.source.id));
      setReview(undefined);
      reviews.delete(captured.source.id);
      onClose?.();
      setNotice(
        intl.formatMessage(
          {
            id: 'agentDrafts.savedAgentsAgentsTeamsTeamsSelectThem',
            defaultMessage:
              'Saved agents: {agents} · Teams: {teams}. Select them separately in Agents or Teams. No task started.',
          },
          { agents: result.profiles.length, teams: result.teams.length }
        )
      );
    });
  }
  const sources = [
    ...profiles,
    ...(review?.profiles ?? []).map((profile) => ({ ...profile, revision: 1 })),
  ];
  const displayRole = agentDisplayName(sources, catalog.presets, intl.locale);
  function changeAvatar(value: string | File, change: (avatar: string) => Partial<Review>) {
    if (!review || locked) return;
    if (typeof value === 'string') return update(change(value));
    void run(async (current) => {
      const avatar = await readAvatar(value, {
        invalid: text('avatarHint'),
        processing: text('actionFailed'),
      });
      if (current === generation.current) commitEdit(review, change(avatar));
    });
  }
  function position(team: AgentTeamDraft, slot: TeamSlotDraft, main: boolean) {
    const latest = sources.find((profile) => profile.id === slot.role.id);
    const source = latest?.revision === slot.role.revision ? latest : undefined;
    const effective = source ? mergeAgentProfileChange(source, slot.overrides) : undefined;
    const patch = (change: Partial<TeamSlotDraft>) =>
      update({
        teams: [
          {
            ...team,
            main: team.main.id === slot.id ? { ...team.main, ...change } : team.main,
            members: team.members.map((item) =>
              item.id === slot.id ? { ...item, ...change } : item
            ),
          },
        ],
      });
    const label = main
      ? t('leader')
      : intl.formatMessage({ id: 'agentDrafts.member', defaultMessage: 'Member' });
    const name = source
      ? source.name
      : latest
        ? intl.formatMessage(
            { id: 'agentDrafts.nameSourceChanged', defaultMessage: '{name} (source changed)' },
            { name: latest.name }
          )
        : intl.formatMessage({
            id: 'agentDrafts.sourceDeletedChooseAReplacement',
            defaultMessage: 'Source deleted. Choose a replacement.',
          });
    return (
      <details
        key={slot.id}
        open={!initialDraft || !source}
        className="draft-fold draft-member"
        onToggle={event => {
          if (event.currentTarget.firstElementChild === document.activeElement)
            revealOpenSection(event);
        }}
      >
        <summary>
          <AgentAvatar
            avatar={effective?.avatar || latest?.avatar || 'app-logo'}
            identity={source?.id ?? latest?.id} teamId={team.id} slotId={slot.id}
            className="size-8 shrink-0 text-xl"
          />
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-baseline gap-x-2">
              <strong className="font-semibold">{effective?.name ? displayRole(effective) : name}</strong>
              <span className="text-xs text-text-muted">{label}</span>
            </span>
            {slot.duty && (
              <span className="draft-duty mt-1 line-clamp-2 text-xs leading-relaxed text-text-secondary">
                {slot.duty}
              </span>
            )}
          </span>
          <ChevronRight />
        </summary>
        <div className="space-y-3 pb-4">
          <div className="draft-source grid min-w-0 flex-1 items-end gap-3 text-sm">
            {effective && (
              <label className="flex-1 min-w-0">
                {intl.formatMessage({
                  id: 'agentDrafts.memberName',
                  defaultMessage: 'Member name',
                })}
                {source && effective.name !== displayRole(source) && (
                  <span className="ml-2 text-xs font-normal text-text-muted [overflow-wrap:anywhere]">
                    {t('sourceRole')} {displayRole(source)}
                  </span>
                )}
                <input
                  aria-label={intl.formatMessage({ id: 'agentDrafts.memberName', defaultMessage: 'Member name' })}
                  className={agentFieldClass}
                  required
                  maxLength={80}
                  pattern=".*\S.*"
                  value={effective.name}
                  onChange={(event) => {
                    const overrides: TeamSlotDraft['overrides'] = {
                      ...slot.overrides,
                      name: event.target.value,
                    };
                    if (overrides.name === source?.name) delete overrides.name;
                    patch({ overrides });
                  }}
                />
              </label>
            )}
            <MemberRolePicker
              slot={slot}
              catalog={catalog}
              profiles={sources}
              currentName={name}
              disabled={locked}
              confirmChange={Object.keys(slot.overrides).some(key => key !== 'name')}
              onReplace={(next) => {
                if (!next.id || !next.revision) return;
                patch({
                  role: { id: next.id, revision: next.revision },
                  overrides: slot.overrides.name !== undefined ? { name: slot.overrides.name } : {},
                });
              }}
            />
          </div>
          {latest && latest.revision !== slot.role.revision && (
            <div className="space-y-2 text-xs text-text-secondary">
              <p>
                {intl.formatMessage({
                  id: 'agentDrafts.theSelectedVersionCannotBePreviewedHere',
                  defaultMessage:
                    'The selected version cannot be previewed here. The team will only use the latest settings after you confirm.',
                })}
              </p>
              <button
                type="button"
                className="underline"
                onClick={() => patch({ role: { id: latest.id!, revision: latest.revision! } })}
              >
                {intl.formatMessage(
                  {
                    id: 'agentDrafts.sourceChangedConfirmVersionVersion',
                    defaultMessage: 'Source changed. Confirm version {version}',
                  },
                  { version: latest.revision }
                )}
              </button>
            </div>
          )}
          <label className="block space-y-2 text-sm">
            {intl.formatMessage({
              id: 'agentDrafts.teamResponsibilities',
              defaultMessage: 'Team responsibilities',
            })}
            <textarea
              className={agentFieldClass}
              rows={2}
              maxLength={4000}
              value={slot.duty}
              onChange={(event) => patch({ duty: event.target.value })}
            />
          </label>
          {source && (
            <MemberSettings
              source={source}
              slot={slot}
              catalog={catalog}
              main={main}
              disabled={locked}
              onConfirm={(overrides) => patch({ overrides })}
            />
          )}
        </div>
      </details>
    );
  }
  function closeAndKeep() {
    if (busy) return;
    setReview(undefined);
    setDiscard(false);
    onClose?.();
  }
  const unknownAck = Boolean(review?.operation && !review.result);
  const conflict =
    initialDraft && review && !unknownAck && review.source.revision !== initialDraft.revision;
  const locked = busy || unknownAck || Boolean(conflict);
  const included = new Set(
    review?.teams.flatMap((team) => [team.main, ...team.members].map((slot) => slot.role.id))
  );
  const standaloneProfiles = review && !review.teams.length ? review.profiles : [];
  return (
    <section className="space-y-4">
      {initialDraft && (conflict || (error && !unknownAck)) && (
        <div role="alert" className="space-y-2">
          {conflict && <p>{text('draftUnavailable')}</p>}
          <button
            type="button"
            className={buttonClass}
            disabled={busy}
            onClick={() => {
              reviews.delete(initialDraft.id);
              setReview(fromSource(initialDraft));
              setError('');
              setDiscard(false);
              void onRefresh?.();
            }}
          >
            {intl.formatMessage({
              id: 'teamCreation.reload',
              defaultMessage: 'Discard local edits and reload',
            })}
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="flex gap-2 text-sm">
          <Check size={16} />
          {notice}
        </p>
      )}
      {busy && (
        <p role="status" className="flex gap-2 text-sm">
          <Loader2 size={16} className="animate-spin" />
          {intl.formatMessage({ id: 'agentDrafts.processing', defaultMessage: 'Processing…' })}
        </p>
      )}
      {review ? (
        <form
          ref={form}
          className="draft-review"
          onKeyDown={(event) => {
            if (
              event.key !== 'Escape' ||
              event.defaultPrevented ||
              event.nativeEvent.isComposing ||
              !event.currentTarget.contains(event.target as Node) ||
              event.currentTarget.querySelector('[aria-expanded="true"][role="combobox"]')
            )
              return;
            event.preventDefault();
            if (discard) setDiscard(false);
            else closeAndKeep();
          }}
          onInvalid={(event) => {
            if (!(event.target instanceof globalThis.Element)) return;
            let panel = event.target.closest('details');
            while (panel) {
              panel.open = true;
              panel = panel.parentElement?.closest('details') ?? null;
            }
          }}
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button type="button" disabled={busy} className="draft-link" onClick={closeAndKeep}>
              <ArrowLeft size={14} />
              {intl.formatMessage({
                id: 'agentDrafts.closeAndKeepDraft',
                defaultMessage: 'Close and keep draft',
              })}
            </button>
          </div>
          <h2 className="mt-5 text-xl font-semibold">
            {intl.formatMessage({
              id: 'agentDrafts.reviewProposedDraft',
              defaultMessage: 'Review proposed draft',
            })}
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-text-muted">
            {intl.formatMessage(
              {
                id: 'agentDrafts.newAgentsAgentsNewTeamsTeamsSaving',
                defaultMessage:
                  'New agents: {agents} · New teams: {teams}. Saving does not select or run them or install skills or tools.',
              },
              {
                agents: review.profiles.filter(
                  (profile) => !review.teams.length || included.has(profile.id!)
                ).length,
                teams: review.teams.length,
              }
            )}
          </p>
          <fieldset disabled={locked} className="mt-6 min-w-0">
            {review.teams.map((team) => (
              <section key={team.id}>
                <EditorIdentity
                  team
                  value={team}
                  locked={locked}
                  avatars={avatars}
                  suggestions={profiles.flatMap((p) => p.tags ?? [])}
                  onAvatar={(value) =>
                    changeAvatar(value, (avatar) => ({ teams: [{ ...team, avatar }] }))
                  }
                  onName={(name) => update({ teams: [{ ...team, name }] })}
                  onDescription={(description) => update({ teams: [{ ...team, description }] })}
                  onTags={(tags) => update({ teams: [{ ...team, tags }] })}
                />
                <h3 className="mt-6 mb-1 text-base font-semibold">{t('members')}</h3>
                {position(team, team.main, true)}
                {team.members.map((slot) => position(team, slot, false))}
                <TeamInstructions
                  team={team}
                  onChange={(change) => update({ teams: [{ ...team, ...change }] })}
                />
              </section>
            ))}
            {standaloneProfiles.length > 0 && (
              <h3 className="mt-6 mb-1 text-base font-semibold">{text('editorHeading')}</h3>
            )}
            {standaloneProfiles.map((profile, index) => (
              <details key={profile.id} open={!initialDraft} className="draft-fold">
                <summary>
                  <AgentAvatar identity={profile.id} avatar={profile.avatar} className="size-8 text-xl" />
                  <span>
                    {intl.formatMessage(
                      { id: 'agentDrafts.newAgentName', defaultMessage: 'New agent: {name}' },
                      { name: profile.name }
                    )}
                  </span>
                  <ChevronRight />
                </summary>
                <div className="space-y-4 pb-4">
                  <ProfileEditorFields
                    profile={profile}
                    catalog={catalog}
                    locked={locked}
                    avatars={avatars}
                    menuTarget={document.body}
                    suggestions={profiles.flatMap((item) => item.tags ?? [])}
                    onAvatar={(value) =>
                      changeAvatar(value, (avatar) => ({
                        profiles: review.profiles.map((item, i) =>
                          i === index ? { ...item, avatar } : item
                        ),
                      }))
                    }
                    onChange={(change) =>
                      update({
                        profiles: review.profiles.map((item, i) =>
                          i === index ? mergeAgentProfileChange(item, change) : item
                        ),
                      })
                    }
                  />
                </div>
              </details>
            ))}
          </fieldset>
          {unknownAck && (
            <p className="text-xs text-text-secondary">
              {review.operation?.sync
                ? text('draftUnknown')
                : intl.formatMessage({
                    id: 'agentDrafts.lastSaveUnconfirmedRetryTheOriginalAction',
                    defaultMessage:
                      'Last save unconfirmed. Retry the original action and keep this content until confirmed.',
                  })}
            </p>
          )}
          <div className="draft-actions">
            {discard ? null : (
              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={busy || unknownAck || Boolean(conflict)}
                  className={buttonVariants({
                    variant: 'ghost',
                    size: 'sm',
                    className: 'draft-discard mr-auto text-text-secondary',
                  })}
                  onClick={() => setDiscard((value) => !value)}
                >
                  <Trash2 aria-hidden />
                  {intl.formatMessage({
                    id: 'agentDrafts.discardDraft',
                    defaultMessage: 'Discard draft',
                  })}
                </button>
                {onAdjust && !unknownAck && (
                  <button
                    type="button"
                    disabled={busy || Boolean(conflict)}
                    className={buttonClass}
                    onClick={() => void save(true)}
                  >
                    <Sparkles aria-hidden />
                    {text('continueInChat')}
                  </button>
                )}
                <button
                  type="submit"
                  disabled={busy || Boolean(conflict)}
                  className={buttonVariants({ size: 'sm' })}
                >
                  {unknownAck
                    ? review.operation?.sync
                      ? text('draftRetry')
                      : intl.formatMessage({
                          id: 'agentDrafts.retrySaveConfirmation',
                          defaultMessage: 'Retry save confirmation',
                        })
                    : intl.formatMessage({
                        id: 'agentDrafts.confirmSave',
                        defaultMessage: 'Confirm save',
                      })}
                </button>
              </div>
            )}
            {discard && (
              <div className="flex flex-wrap items-center justify-end gap-2 text-sm">
                <p className="mr-auto">
                  {intl.formatMessage({
                    id: 'agentDrafts.discardThisDraftExistingAgentsAndTeams',
                    defaultMessage: 'Discard this draft? Existing agents and teams will be kept.',
                  })}
                </p>
                <button
                  type="button"
                  disabled={busy}
                  className={buttonVariants({
                    variant: 'ghost',
                    size: 'sm',
                    className: 'text-text-danger',
                  })}
                  onClick={() =>
                    void run(async (current) => {
                      const result = await teamRequest<{ draft: AgentConfigurationDraft }>(
                        'discard-draft',
                        { id: review.source.id, expectedRevision: review.source.revision }
                      );
                      if (current !== generation.current) return;
                      if (result.draft.status === 'applied') {
                        window.dispatchEvent(new Event(AppEvents.AGENT_PROFILES_CHANGED));
                        onSaved();
                      }
                      setDrafts((items) => items.filter((item) => item.id !== review.source.id));
                      reviews.delete(review.source.id);
                      setReview(undefined);
                      setDiscard(false);
                      onClose?.();
                      setNotice(
                        result.draft.status === 'applied'
                          ? intl.formatMessage({
                              id: 'agentDrafts.draftAlreadySavedSharedSettingsWereKept',
                              defaultMessage: 'Draft already saved. Shared settings were kept.',
                            })
                          : intl.formatMessage({
                              id: 'agentDrafts.draftDiscarded',
                              defaultMessage: 'Draft discarded.',
                            })
                      );
                    })
                  }
                >
                  {intl.formatMessage({
                    id: 'agentDrafts.confirmDiscard',
                    defaultMessage: 'Confirm discard',
                  })}
                </button>
                <button type="button" className={buttonClass} onClick={() => setDiscard(false)}>
                  {intl.formatMessage({ id: 'agentDrafts.keep', defaultMessage: 'Keep' })}
                </button>
              </div>
            )}
          </div>
        </form>
      ) : initialDraft ? null : (
        <>
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm text-text-secondary">
              {intl.formatMessage({
                id: 'agentDrafts.describeTheAgentOrTeamInChat',
                defaultMessage:
                  'Describe the agent or team in chat, then review and save the draft here.',
              })}
            </p>
            <button
              type="button"
              disabled={busy}
              className={buttonClass}
              onClick={() => {
                void load();
                void onRefresh?.();
              }}
            >
              {intl.formatMessage({ id: 'agentDrafts.refresh', defaultMessage: 'Refresh' })}
            </button>
          </div>
          {!drafts.length && (
            <p className="py-10 text-center text-sm text-text-secondary">
              {intl.formatMessage({
                id: 'agentDrafts.noPendingDraftsDraftsAreNeverPublished',
                defaultMessage:
                  'No pending drafts. Drafts are never published or run automatically.',
              })}
            </p>
          )}
          {drafts.map((draft) => (
            <article
              key={draft.id}
              className="flex items-center justify-between gap-3 rounded-xl border border-border-primary p-4"
            >
              <div className="min-w-0">
                <h3 className="truncate text-sm font-medium">
                  {draft.teams[0]?.name ?? draft.profiles[0]?.name}
                </h3>
                <p className="mt-1 text-xs text-text-secondary">
                  {intl.formatMessage(
                    {
                      id: 'agentDrafts.newAgentsAgentsNewTeamsTeamsPending',
                      defaultMessage: 'New agents: {agents} · New teams: {teams} · Pending',
                    },
                    { agents: draft.profiles.length, teams: draft.teams.length }
                  )}
                </p>
              </div>
              <button
                type="button"
                disabled={busy}
                className={buttonClass}
                onClick={() => void open(draft)}
              >
                {intl.formatMessage({
                  id: 'agentDrafts.reviewDraft',
                  defaultMessage: 'Review draft',
                })}
              </button>
            </article>
          ))}
        </>
      )}
    </section>
  );
}
