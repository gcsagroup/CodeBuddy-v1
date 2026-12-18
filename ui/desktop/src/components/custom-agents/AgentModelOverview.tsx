import { useIntl } from '../../i18n';
import { useObservedSubagentModels } from '../../workspace-panel/WorkspaceSubagents';
import type { InferenceMetadata } from '../../types/message';
import type { AgentModelScope } from './agentModelScope';
import type { TeamSlot } from './agentApi';
import { positionName, presetName } from './presetDisplay';

export function AgentModelOverview({ sessionId, scope, latestInference }: {
  sessionId: string | null; scope: AgentModelScope; latestInference?: InferenceMetadata | null;
}) {
  const intl = useIntl();
  const observed = useObservedSubagentModels(sessionId);
  const current = scope.current, adopted = current?.effectiveConfiguration;
  if (!scope.scoped && !observed?.length && !latestInference) return null;
  const origins = { slot: intl.formatMessage({ id: 'agentModelOverview.teamSetting', defaultMessage: 'Team setting' }), role: intl.formatMessage({ id: 'agentModelOverview.roleSetting', defaultMessage: 'Role setting' }),
    caller: intl.formatMessage({ id: 'agentModelOverview.inheritedFromTheCaller', defaultMessage: 'Inherited from the caller' }), unknown: intl.formatMessage({ id: 'agentModelOverview.sourceUnavailable', defaultMessage: 'Source unavailable' }) };
  const configuredModel = (slot: TeamSlot) => {
    const override = slot.overrides.inference;
    const model = { ...slot.profile.inference, ...override }.model;
    const origin = Object.prototype.hasOwnProperty.call(override ?? {}, 'model') ? model ? 'slot' : 'caller' : slot.profile.inference?.model ? 'role' : 'caller';
    return model ? <>{model.modelId} · {origins[origin]}</> : origins.caller;
  };
  const identity = adopted?.kind === 'team' || adopted?.kind === 'team-member' ? adopted.team : adopted?.profile;
  const name = adopted?.kind === 'team-member' ? positionName(adopted.team, adopted.slot, intl)
    : identity && presetName(identity, intl);
  const delegated = adopted?.kind === 'team' && !adopted.collaboration ? adopted : undefined;
  const participants = new Set(observed?.filter(child =>
    delegated && child.turnObserved && !child.stale && child.memberSource?.sourceKey === delegated.sourceKey &&
    delegated.team.members.some(slot => slot.id === child.memberSource?.slotId)
  ).map(child => child.id));
  const incomplete = !observed || observed.some(child => child.pending || child.stale ||
    (child.turnObserved && !child.memberSource?.sourceKey));
  const turnLabels = {
    running: intl.formatMessage({ id: 'agentModelOverview.working', defaultMessage: 'Working' }), completed: intl.formatMessage({ id: 'agentModelOverview.turnEnded', defaultMessage: 'Turn ended' }),
    failed: intl.formatMessage({ id: 'agentModelOverview.failed', defaultMessage: 'Failed' }), interrupted: intl.formatMessage({ id: 'agentModelOverview.interrupted', defaultMessage: 'Interrupted' }),
    blocked: intl.formatMessage({ id: 'agentModelOverview.blocked', defaultMessage: 'Blocked' }), limited: intl.formatMessage({ id: 'agentModelOverview.limitReached', defaultMessage: 'Limit reached' }),
  };
  const selectedTeam = scope.team;
  return <details className="mx-1 mb-1 border-b border-border-primary pb-2 text-[11px] leading-5">
    <summary className="cursor-pointer rounded px-1.5 py-1 font-medium focus-visible:outline-2 focus-visible:outline-text-primary">
      {intl.formatMessage({ id: 'agentModelOverview.agentModelsAndSources', defaultMessage: 'Agent models and sources' })}
    </summary>
    <div className="mt-1 max-h-[min(18rem,36vh)] space-y-3 overflow-y-auto overscroll-contain px-1.5 pb-1 [overflow-wrap:anywhere]">
      {scope.scoped && <p className="text-text-primary/80">{intl.formatMessage({ id: 'agentModelOverview.changesHereAffectTheMainAgentMembers', defaultMessage: 'Changes here affect the main agent. Members keep their independent model settings.' })}</p>}
      {current && <div>
        <p className="font-medium">{intl.formatMessage({ id: 'agentModelOverview.adoptedMainConfiguration', defaultMessage: 'Adopted main configuration' })}{name && ` · ${name}`}</p>
        <p>{adopted?.mainRequest?.model?.modelId ?? intl.formatMessage({ id: 'agentModelOverview.noAdoptedModelSnapshotIsAvailable', defaultMessage: 'No adopted model snapshot is available.' })}</p>
        {current.pending && <p className="text-text-primary/80">{intl.formatMessage({ id: 'agentModelOverview.aNewSelectionIsWaitingForThe', defaultMessage: 'A new selection is waiting for the next input; this adopted configuration belongs to the earlier task.' })}</p>}
      </div>}
      {delegated && <div>
        <p className="font-medium">{intl.formatMessage({ id: 'agentModelOverview.delegationInThisConversation', defaultMessage: 'Delegation in this conversation' })} · {name} v{delegated.team.revision}</p>
        <p>{intl.formatMessage({ id: 'agentModelOverview.configuredIncludingLeadCount', defaultMessage: 'Configured including lead: {count}' }, { count: delegated.team.members.length + 1 })}</p>
        {(!incomplete || participants.size > 0) && <p>{intl.formatMessage({ id: 'agentModelOverview.membersWithObservedTurnsExcludingLeadCount', defaultMessage: 'Members with observed turns, excluding lead: {count}' }, { count: participants.size })}</p>}
        {incomplete && <p>{intl.formatMessage({ id: 'agentModelOverview.participationRecordsAreIncomplete', defaultMessage: 'Participation records are incomplete.' })}</p>}
      </div>}
      {selectedTeam && <div>
        <p className="font-medium">{intl.formatMessage({ id: 'agentModelOverview.selectedTeamMemberSettings', defaultMessage: 'Selected team member settings' })}</p>
        <ul className="mt-1 space-y-1">{selectedTeam.members.map(slot => <li key={slot.id}>
          <span className="font-medium">{positionName(selectedTeam, slot, intl)}</span><span className="block text-text-primary/80">{configuredModel(slot)}</span>
        </li>)}</ul>
      </div>}
      {!!observed?.length && <div>
        <p className="font-medium">{intl.formatMessage({ id: 'agentModelOverview.nativeMemberRequestConfiguration', defaultMessage: 'Native member request configuration' })}</p>
        <p className="text-text-primary/80">{intl.formatMessage({ id: 'agentModelOverview.recordedBeforeDispatchThisDoesNotConfirm', defaultMessage: 'Recorded before dispatch; this does not confirm a sent or successful request.' })}</p>
        <ul className="mt-1 space-y-2">{observed.map(child => <li key={child.id}>
          <p className="font-medium">{child.memberSource?.memberName ?? child.label}</p>
          {!child.stale && child.turnStatus && <p>{turnLabels[child.turnStatus]}</p>}
          <p title={child.requestModel?.provider}>{child.requestModel?.model ?? intl.formatMessage({ id: 'agentModelOverview.noNativeRequestConfigurationReadYet', defaultMessage: 'No native request configuration read yet.' })}</p>
          {child.memberSource && <p className="text-text-primary/80">{child.memberSource.profileName} · v{child.memberSource.profileRevision} · {origins[child.memberSource.modelSource]}</p>}
          {child.stale && <p className="text-text-primary/80">{intl.formatMessage({ id: 'agentModelOverview.refreshUnavailableLastReadableConfigurationShown', defaultMessage: 'Refresh unavailable; last readable configuration shown.' })}</p>}
        </li>)}</ul>
      </div>}
      {latestInference && <div><p className="font-medium">{intl.formatMessage({ id: 'agentModelOverview.latestMessageModelRecord', defaultMessage: 'Latest message model record' })}</p><p>{latestInference.resolvedModel ?? latestInference.requestedModel}</p></div>}
    </div>
  </details>;
}
