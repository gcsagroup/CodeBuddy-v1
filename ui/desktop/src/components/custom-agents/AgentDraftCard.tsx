import { useCallback, useEffect, useRef, useState } from 'react';
import { AgentProfilePreview } from './AgentProfilePreview';
import { useIntl } from '../../i18n';
import { ChevronRight, UserRound, UsersRound } from 'lucide-react';
import { presetArtwork } from './PresetArtwork';
import '../ui/disclosure.css';
import './agentDraftCard.css';
import { AgentAvatar } from './AgentAvatar';
import { useNavigation } from '../../hooks/useNavigation';
import type {
  Message,
  ToolRequestMessageContent,
  ToolResponseMessageContent,
} from '../../types/message';
import { getToolRequests, getToolResponses } from '../../types/message';
import { teamRequest, type AgentDraftReference } from './agentApi';
import {
  DraftReviewError,
  assertDraftSource,
  draftReferenceKey,
  draftOperationUnknown,
  readDraftReview,
  submitDraftReview,
  type DraftQuery,
} from './agentDraftReview';
import { AppEvents } from '../../constants/events';
import { useTeamText } from './teamMessages';
import { useAgentText } from './agentMessages';
import { AgentDraftRecoveryError } from './agentDraftRecoveryStorage';
import { AcpTransportError } from '../../acp/createWebSocketStream';

const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
export interface AgentDraftReceipt {
  reference: AgentDraftReference;
  revision: number;
  name: string;
  status: 'pending' | 'applied' | 'discarded';
  teams: number;
}
export function agentDraftReceipt(
  request: ToolRequestMessageContent,
  response: ToolResponseMessageContent | undefined,
  sessionId: string
): AgentDraftReceipt | undefined {
  const call = request.toolCall.status === 'success' ? request.toolCall.value : undefined;
  if (
    !object(call) ||
    !['propose_custom_agent', 'propose_agent_configuration', 'update_agent_draft'].includes(
      String(call.name)
    ) ||
    request.metadata?.extensionName !== 'harness' ||
    response?.id !== request.id ||
    response.toolResult.status !== 'success'
  )
    return;
  const value = response.toolResult.value;
  if (!object(value) || value.isError === true) return;
  const receipt = value.structuredContent;
  if (
    !object(receipt) ||
    typeof receipt.candidateId !== 'string' ||
    !receipt.candidateId ||
    !Number.isSafeInteger(receipt.revision) ||
    Number(receipt.revision) < 1 ||
    !['pending', 'applied', 'discarded'].includes(String(receipt.status)) ||
    typeof receipt.name !== 'string' ||
    !Number.isSafeInteger(receipt.newAgents) ||
    Number(receipt.newAgents) < 0 ||
    !Number.isSafeInteger(receipt.newTeams) ||
    Number(receipt.newTeams) < 0
  )
    return;
  // Historical native proposals had no display marker. Their real invocation is
  // only a reference; the Host must still verify the candidate's stored origin.
  const legacy =
    call.name === 'propose_agent_configuration' &&
    receipt.kind === undefined &&
    receipt.version === undefined &&
    receipt.source === undefined;
  const source = legacy ? { sessionId, callId: request.id } : receipt.source;
  if (
    (!legacy && (receipt.kind !== 'agent_configuration_draft' || receipt.version !== 1)) ||
    !object(source) ||
    source.sessionId !== sessionId ||
    typeof source.callId !== 'string' ||
    !source.callId ||
    (call.name !== 'update_agent_draft' && source.callId !== request.id)
  )
    return;
  return {
    reference: { id: receipt.candidateId, source: { sessionId, callId: source.callId } },
    revision: Number(receipt.revision),
    name: receipt.name,
    status: receipt.status as AgentDraftReceipt['status'],
    teams: Number(receipt.newTeams),
  };
}
export function AgentDraftCard({
  receipt,
  readOnly = false,
}: {
  receipt: AgentDraftReceipt;
  readOnly?: boolean;
}) {
  const intl = useIntl();
  const teamText = useTeamText();
  const text = useAgentText(),
    setView = useNavigation();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const [loaded, setLoaded] = useState<{ key: string; value: DraftQuery }>(),
    [checking, setChecking] = useState(true),
    [unavailable, setUnavailable] = useState(false);
  const generation = useRef(0);
  const key = draftReferenceKey(receipt.reference);
  // React Activity re-runs the lookup on reveal. Keep the same draft mounted while it refreshes.
  const current = loaded?.key === key && loaded.value.draft.revision >= receipt.revision ? loaded.value : undefined;
  const refresh = useCallback(async () => {
    const requestGeneration = ++generation.current;
    setChecking(true);
    try {
      const value = await teamRequest<DraftQuery>('draft', {
        id: receipt.reference.id,
        source: receipt.reference.source,
      });
      assertDraftSource(receipt.reference, value.draft);
      if (requestGeneration !== generation.current) return;
      setLoaded({ key, value });
      setUnavailable(false);
    } catch {
      if (requestGeneration === generation.current) setUnavailable(true);
    } finally {
      if (requestGeneration === generation.current) setChecking(false);
    }
    // The source key, not a receipt object's render identity, owns the lookup.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  useEffect(() => {
    void refresh();
    const update = () => {
      void refresh();
    };
    window.addEventListener(AppEvents.AGENT_PROFILES_CHANGED, update);
    window.addEventListener('focus', update);
    return () => {
      // This ref counts requests; cleanup invalidates every outstanding lookup.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      generation.current++;
      window.removeEventListener(AppEvents.AGENT_PROFILES_CHANGED, update);
      window.removeEventListener('focus', update);
    };
  }, [refresh, receipt.revision]);
  const status = current?.draft.status;
  const preview =
    !unavailable &&
    current &&
    !current.draft.teams.length &&
    current.draft.profiles.length === 1 &&
    current.draft.id === receipt.reference.id &&
    current.draft.revision >= receipt.revision
      ? status === 'applied'
        ? current.result?.profiles[0]
        : status === 'pending'
          ? current.draft.profiles[0]
          : undefined
      : undefined;
  const draftTeam = !unavailable ? current?.draft.teams[0] : undefined;
  const savedTeam = status === 'applied' && draftTeam
    ? current?.result?.teams.find(team => team.id === draftTeam.id)
    : undefined;
  const teamAvatar = savedTeam?.avatar || draftTeam?.avatar;
  const name =
    (status === 'applied' ? current?.result?.teams[0]?.name ?? current?.result?.profiles[0]?.name : undefined) ??
    current?.draft.teams[0]?.name ??
    current?.draft.profiles[0]?.name ??
    receipt.name;
  async function save() {
    if (busy || readOnly) return;
    setBusy(true);
    setError('');
    try {
      const entry = await readDraftReview(receipt.reference);
      if (entry.draft.status === 'applied') {
        await refresh();
        return;
      }
      if (entry.draft.status === 'discarded') throw new Error(text('draftDiscarded'));
      if (
        entry.draft.status !== 'pending' ||
        entry.draft.teams.length ||
        entry.draft.profiles.length !== 1
      )
        throw new Error(text('draftTeamReadOnly'));
      if (draftOperationUnknown(entry) && entry.operation?.action === 'update-draft')
        throw new Error(text('draftUnknown'));
      if (entry.local && !draftOperationUnknown(entry)) {
        setView('custom-agents', {
          resumeSessionId: receipt.reference.source.sessionId,
          agentDraft: receipt.reference,
        });
        return;
      }
      const operation = await submitDraftReview(
        receipt.reference,
        entry,
        'apply-draft',
        entry.draft.profiles[0]
      );
      if (operation.action === 'apply-draft') {
        window.dispatchEvent(new Event(AppEvents.AGENT_PROFILES_CHANGED));
      }
    } catch (cause) {
      setError(
        cause instanceof AgentDraftRecoveryError ||
          (cause instanceof DraftReviewError && cause.reason === 'recovery')
          ? text('draftRecoveryFailed')
          : cause instanceof AcpTransportError
            ? text('draftStatusUnavailable')
            : cause instanceof DraftReviewError
              ? text(cause.reason === 'source' ? 'draftSourceMismatch' : 'draftUnavailable')
              : cause instanceof Error
                ? cause.message
                : String(cause)
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="agent-draft-card my-3 min-w-0 space-y-3 rounded-2xl border border-border-primary bg-background-primary p-4">
      {preview ? (
        <AgentProfilePreview profile={preview} />
      ) : (
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          {teamAvatar ? (
            <AgentAvatar identity={savedTeam?.id ?? draftTeam?.id} avatar={teamAvatar} className="size-8 shrink-0 text-2xl" />
          ) : receipt.teams ? <UsersRound size={18} aria-hidden /> : <UserRound size={18} aria-hidden />}
          <span className="min-w-0 flex-auto basis-1/2 text-base font-semibold [overflow-wrap:anywhere]">{name}</span>
          {draftTeam && (
            <span className="text-xs text-text-secondary">
              {teamText('memberCount', { count: draftTeam.members.length + 1 })}
            </span>
          )}
        </div>
      )}
      {!unavailable && current?.draft.teams.map(team => {
        const saved = status === 'applied'
          ? current.result?.teams.find(item => item.id === team.id)
          : undefined;
        return (
          <div key={team.id} className="draft-roster">
            {[team.main, ...team.members].map((slot, index) => {
              const fresh = current.draft.profiles.find(profile => profile.id === slot.role.id);
              const savedSlot = index === 0 ? saved?.main : saved?.members?.find(item => item.id === slot.id);
              const profile = savedSlot?.profile ?? fresh;
              const overrides = savedSlot?.overrides ?? slot.overrides;
              const label = overrides?.name || profile?.name || current.roleNames?.[slot.role.id] || slot.id;
              // References to existing roles may carry just an id and name.
              const avatar = overrides?.avatar || profile?.avatar || presetArtwork.get(slot.role.id)?.avatar;
              const duty = savedSlot?.duty ?? slot.duty;
              const row = (
                <>
                  {avatar ? (
                    <AgentAvatar teamId={saved?.id ?? team.id} slotId={slot.id} identity={profile?.id ?? slot.role.id} avatar={avatar} className="size-7 shrink-0 text-xl" />
                  ) : (
                    <span aria-hidden className="grid size-7 shrink-0 place-items-center rounded-lg bg-background-secondary text-xs font-semibold">
                      {Array.from(label.trim())[0]}
                    </span>
                  )}
                  <span className="draft-roster-name">
                    <span>{label}</span>
                    {index === 0 && (
                      <span className="rounded-md bg-choice px-1.5 py-0.5 text-xs text-choice-text">
                        {intl.formatMessage({ id: 'agentDrafts.leadAgent', defaultMessage: 'Lead agent' })}
                      </span>
                    )}
                    {status === 'pending' && fresh && (
                      <span className="text-xs font-normal text-text-secondary">
                        {intl.formatMessage({ id: 'agentDrafts.new', defaultMessage: ' (new)' })}
                      </span>
                    )}
                  </span>
                </>
              );
              return duty ? (
                <details key={slot.id} className="codepro-disclosure draft-roster-role">
                  <summary className="draft-roster-row">
                    {row}
                    <span className="draft-roster-preview truncate text-text-secondary" aria-hidden>{duty}</span>
                    <ChevronRight size={15} aria-hidden className="shrink-0 text-text-secondary" />
                  </summary>
                  <p className="draft-roster-duty">{duty}</p>
                </details>
              ) : (
                <div key={slot.id} className="draft-roster-row">{row}</div>
              );
            })}
          </div>
        );
      })}
      {draftTeam && status === 'pending' && !!current?.draft.profiles.length && (
        <p className="text-xs text-text-secondary">
          {intl.formatMessage({ id: 'teamCreation.added', defaultMessage: 'New agents added to your library on save: {count}' }, { count: current.draft.profiles.length })}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p role="status" className="flex items-center gap-2 text-xs text-text-secondary">
          {!unavailable && status === 'pending' && <span className="size-1.5 shrink-0 rounded-full bg-amber-500" aria-hidden />}
          {!unavailable && status === 'applied' && current?.draft.teams.length ? teamText('saved') : text(
            unavailable
              ? 'draftStatusUnavailable'
              : checking && !current
                ? 'draftLoading'
                : status === 'applied'
                  ? 'draftApplied'
                  : status === 'discarded'
                    ? 'draftDiscarded'
                    : 'draftPending'
          )}
        </p>
        {error && (
          <p role="alert" className="text-xs text-red-600">
            {error}
          </p>
        )}
        {(status !== 'discarded' || unavailable) && <div className="ms-auto flex flex-wrap gap-2">
          <button
            type="button"
            disabled={readOnly || busy || checking}
            className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-colors disabled:opacity-50 ${
              draftTeam && status === 'pending'
                ? 'bg-action text-on-action enabled:hover:bg-action-hover'
                : 'border border-border-primary enabled:hover:bg-background-secondary'
            }`}
            onClick={() =>
              setView('custom-agents', {
                resumeSessionId: receipt.reference.source.sessionId,
                agentDraft: receipt.reference,
              })
            }
          >
            {text(status === 'applied' ? 'viewSavedDraft' : 'viewDraft')}
          </button>
          {unavailable && (
            <button
              type="button"
              disabled={checking}
              className="rounded-lg border border-border-primary px-3 py-1.5 text-sm transition-colors enabled:hover:bg-background-secondary"
              onClick={() => void refresh()}
            >
              {text('refreshDraftStatus')}
            </button>
          )}
          {!unavailable && status === 'pending' && !receipt.teams && (
            <button
              type="button"
              disabled={readOnly || busy || checking}
              className="rounded-lg bg-action px-3 py-1.5 text-sm font-medium text-on-action transition-colors enabled:hover:bg-action-hover disabled:opacity-50"
              onClick={() => void save()}
            >
              {text('saveDraft')}
            </button>
          )}
        </div>}
      </div>
    </section>
  );
}
export function AgentDraftCards({
  messages,
  sessionId,
  readOnly,
}: {
  messages: Message[];
  sessionId: string;
  readOnly: boolean;
}) {
  const responses = new Map(
    messages.flatMap(getToolResponses).map((response) => [response.id, response])
  );
  const receipts = new Map<string, AgentDraftReceipt>();
  for (const request of messages.flatMap(getToolRequests)) {
    const receipt = agentDraftReceipt(request, responses.get(request.id), sessionId);
    if (receipt) receipts.set(receipt.reference.id, receipt);
  }
  return (
    <>
      {[...receipts.values()].map((receipt) => (
        <AgentDraftCard key={receipt.reference.id} receipt={receipt} readOnly={readOnly} />
      ))}
    </>
  );
}
