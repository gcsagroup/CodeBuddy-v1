import { useCallback, useEffect, useRef, useState } from 'react';
import { AgentProfilePreview } from './AgentProfilePreview';
import { useIntl } from '../../i18n';
import { UserRound, UsersRound } from 'lucide-react';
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
  const [current, setCurrent] = useState<DraftQuery>(),
    [checking, setChecking] = useState(true),
    [unavailable, setUnavailable] = useState(false);
  const generation = useRef(0);
  const key = draftReferenceKey(receipt.reference);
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
      setCurrent(value);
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
    setCurrent(undefined);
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
    <section className="my-3 space-y-2 rounded-xl border border-border-primary bg-background-secondary/40 p-4">
      {preview ? (
        <AgentProfilePreview profile={preview} />
      ) : (
        <div className="flex items-center gap-2">
          {teamAvatar ? (
            <AgentAvatar identity={savedTeam?.id ?? draftTeam?.id} avatar={teamAvatar} className="size-8 shrink-0 text-2xl" />
          ) : receipt.teams ? <UsersRound size={18} aria-hidden /> : <UserRound size={18} aria-hidden />}
          <span className={draftTeam ? 'min-w-0 flex-1 truncate text-base font-semibold' : 'min-w-0 flex-1 truncate text-sm font-medium'}>{name}</span>
        </div>
      )}
      {!unavailable && current?.draft.teams.map(team => (
        <div key={team.id} className="space-y-2 text-sm [overflow-wrap:anywhere]">
          {[team.main, ...team.members].map((slot, index) => {
            const fresh = current.draft.profiles.find(profile => profile.id === slot.role.id);
            const savedSlot = index === 0 ? savedTeam?.main : savedTeam?.members?.find(item => item.id === slot.id);
            const profile = savedSlot?.profile ?? fresh;
            const overrides = savedSlot?.overrides ?? slot.overrides;
            const label = overrides?.name || profile?.name || current.roleNames?.[slot.role.id];
            const avatar = overrides?.avatar || profile?.avatar;
            const duty = savedSlot?.duty ?? slot.duty;
            return (
              <div key={slot.id} className="flex items-start gap-2 py-0.5">
                <div className="flex w-8 shrink-0 justify-center">
                  {avatar ? (
                    <AgentAvatar teamId={savedTeam?.id ?? draftTeam?.id} slotId={slot.id} identity={profile?.id ?? slot.role.id} avatar={avatar} className="size-6 text-lg" />
                  ) : (
                    <UserRound size={16} aria-hidden className="mt-0.5 text-text-secondary" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-baseline gap-x-2">
                    <span className="font-medium">{label ?? slot.id}</span>
                    <span className="text-xs text-text-secondary">
                      {index === 0
                        ? intl.formatMessage({ id: 'agentDrafts.leadAgent', defaultMessage: 'Lead agent' })
                        : intl.formatMessage({ id: 'agentDrafts.member', defaultMessage: 'Member' })}
                      {status === 'pending' && fresh && intl.formatMessage({ id: 'agentDrafts.new', defaultMessage: ' (new)' })}
                    </span>
                  </div>
                  {duty && <p className="mt-0.5 line-clamp-2 text-xs text-text-secondary">{duty}</p>}
                </div>
              </div>
            );
          })}
          {status === 'pending' && current.draft.profiles.length > 0 && <p className="text-xs text-text-secondary">
            {intl.formatMessage({ id: 'teamCreation.added', defaultMessage: 'New agents added to your library on save: {count}' }, { count: current.draft.profiles.length })}
          </p>}
        </div>
      ))}
      <p role="status" className="text-xs text-text-secondary">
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
      {(status !== 'discarded' || unavailable) && <div className="flex gap-2">
        <button
          type="button"
          disabled={readOnly || busy}
          className="rounded-lg border border-border-primary px-3 py-1.5 text-xs"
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
            className="rounded-lg border border-border-primary px-3 py-1.5 text-xs"
            onClick={() => void refresh()}
          >
            {text('refreshDraftStatus')}
          </button>
        )}
        {!unavailable && status === 'pending' && !receipt.teams && (
          <button
            type="button"
            disabled={readOnly || busy}
            className="rounded-lg border border-border-primary px-3 py-1.5 text-xs"
            onClick={() => void save()}
          >
            {text('saveDraft')}
          </button>
        )}
      </div>}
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
