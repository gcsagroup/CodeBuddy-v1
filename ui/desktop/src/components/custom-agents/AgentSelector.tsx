import { useCallback, useEffect, useRef, useState } from 'react';
import { Search, UsersRound, X } from 'lucide-react';
import { AppEvents } from '../../constants/events';
import { useIntl } from '../../i18n';
import { agentDisplayName, librarySources, positionName, presetName, presentPreset, presentTeam } from './presetDisplay';
import {
  getNextChatAgent,
  matchingAgentDraft,
  teamSelectionMode,
  NEXT_CHAT_AGENT_CHANGED,
  setNextChatAgent,
  type NextChatAgent,
} from '../../utils/nextChatAgent';
import { agentRequest, teamRequest, teamTaskBoundary, type AgentPreset, type AgentProfile, type AgentSelection, type AgentTeam } from './agentApi';
import { AgentAvatar } from './AgentAvatar';
import { useTeamText } from './teamMessages';
import { WorkgroupStatus } from './WorkgroupStatus';
import { notifyAgentSelectionReceipt } from './agentSelectionReceipt';
import './AgentSelector.css';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';

export function AgentSelector({
  sessionId,
  busy,
  openRequest = 0,
  onManage,
  onNewTask,
}: {
  sessionId: string | null;
  busy: boolean;
  openRequest?: number;
  onManage?: (create?: boolean) => void;
  onNewTask?: () => void;
}) {
  const intl = useIntl();
  const loadFailure = intl.formatMessage({ id: 'agentSelector.couldNotLoadAgentsAndTeams', defaultMessage: 'Could not load agents and teams' });
  const [profiles, setProfiles] = useState<AgentProfile[]>([]);
  const [sourcePresets, setPresets] = useState<AgentPreset[]>([]);
  const [sourceTeams, setTeams] = useState<{ mine: AgentTeam[]; defaults: AgentTeam[] }>({ mine: [], defaults: [] });
  const presets = sourcePresets.map(preset => presentPreset(preset, intl));
  const teams = [...sourceTeams.mine, ...sourceTeams.defaults].map(team => ({ ...team, name: presetName(team, intl) }));
  const [pending, setPending] = useState(false);
  const [effective, setEffective] = useState<Pick<AgentProfile, 'id' | 'name' | 'revision'>>();
  const effectiveName = effective && presetName(effective, intl);
  const [loaded, setLoaded] = useState(false);
  const [selection, setSelection] = useState<AgentSelection>({
    revision: 0,
    profile: null,
    legacy: false,
  });
  const [draftId, setDraftId] = useState(getNextChatAgent);
  const [saving, setSaving] = useState(false);
  const [unavailable, setUnavailable] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [transition, setTransition] = useState<{ choice: NextChatAgent | null; canStartNewTask: boolean; name?: string; retry: () => void }>();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  const [recent, setRecent] = useState<string[]>(() => {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem('codebuddy:recent-agents') ?? '[]');
      return Array.isArray(saved)
        ? saved.filter((id): id is string => typeof id === 'string').slice(0, 5)
        : [];
    } catch {
      return [];
    }
  });
  const remember = (id: string | null) => {
    if (!id) return;
    setRecent((previous) => {
      const next = [id, ...previous.filter((item) => item !== id)].slice(0, 5);
      try {
        localStorage.setItem('codebuddy:recent-agents', JSON.stringify(next));
      } catch {
        /* The display preference must not block role selection. */
      }
      return next;
    });
  };
  useEffect(() => {
    if (!open) setQuery('');
  }, [open]);
  const generation = useRef(0);
  const saveOperation = useRef<{ sessionId: string; reload: boolean } | null>(null);
  const latestLoad = useRef<(() => Promise<void>) | null>(null);
  const invalidate = useCallback(() => {
    generation.current++;
  }, []);
  const load = useCallback(async () => {
    if (sessionId && saveOperation.current?.sessionId === sessionId) {
      saveOperation.current.reload = true;
      return;
    }
    const current = ++generation.current;
    try {
      const [list, chosen] = await Promise.all([
        agentRequest<{ profiles: AgentProfile[]; presets?: AgentPreset[]; teams?: AgentTeam[]; teamPresets?: AgentTeam[] }>('list'),
        sessionId
          ? agentRequest<{
              selection: AgentSelection;
              effective?: AgentProfile | null;
              pending?: boolean;
              unavailable?: string[];
              effectiveConfiguration?: AgentSelection['configuration'];
            }>('current', { sessionId })
          : null,
      ]);
      if (current !== generation.current) return;
      setProfiles(list.profiles);
      setPresets(list.presets ?? []);
      setTeams({ mine: list.teams ?? [], defaults: list.teamPresets ?? [] });
      setLoaded(true);
      setSelection(chosen?.selection ?? { revision: 0, profile: null, legacy: false });
      setUnavailable(chosen?.unavailable ?? []);
      setPending(chosen?.pending ?? false);
      setEffective(chosen?.effectiveConfiguration?.kind === 'team' ? chosen.effectiveConfiguration.team : chosen?.effective ?? undefined);
      setError('');
      setTransition(undefined);
    } catch (cause) {
      if (current === generation.current)
        setError(cause instanceof Error ? cause.message : loadFailure);
    }
  }, [sessionId, loadFailure]);
  useEffect(() => {
    latestLoad.current = load;
    setSaving(false);
    setLoaded(false);
    setSelection({ revision: 0, profile: null, legacy: false });
    setUnavailable([]);
    setPending(false); setEffective(undefined);
    setError('');
    setTransition(undefined);
    const draftChanged = () => setDraftId(getNextChatAgent());
    const refresh = () => void load();
    const admitted = (event: Event) => {
      if ((event as CustomEvent<{ sessionId: string }>).detail?.sessionId === sessionId)
        void load();
    };
    window.addEventListener(AppEvents.AGENT_PROFILES_CHANGED, refresh);
    window.addEventListener(AppEvents.AGENT_INPUT_ADMITTED, admitted);
    window.addEventListener('focus', refresh);
    window.addEventListener(NEXT_CHAT_AGENT_CHANGED, draftChanged);
    return () => {
      invalidate();
      latestLoad.current = null;
      window.removeEventListener(AppEvents.AGENT_PROFILES_CHANGED, refresh);
      window.removeEventListener(AppEvents.AGENT_INPUT_ADMITTED, admitted);
      window.removeEventListener('focus', refresh);
      window.removeEventListener(NEXT_CHAT_AGENT_CHANGED, draftChanged);
    };
  }, [load, invalidate, sessionId]);
  // A turn ending refreshes native adoption; it does not invalidate the
  // in-flight selection write. Its receipt still belongs to this conversation.
  useEffect(() => {
    void load();
  }, [load, busy]);
  useEffect(() => {
    if (openRequest > 0) setOpen(true);
  }, [openRequest]);
  const choose = async (id: string | null, action: 'select' | 'convert' = 'select', slotId?: string, resetMainOverride = false) => {
    if (sessionId && saveOperation.current?.sessionId === sessionId) return;
    const teamChoice = options.find(option => option.key === id)?.team;
    const currentChoice = sessionId ? selection.configuration : getNextChatAgent();
    const collaboration = teamChoice && !slotId ? teamSelectionMode(teamChoice.id, currentChoice) : undefined;
    const next: NextChatAgent | null = teamChoice
      ? { kind: 'team', id: teamChoice.id, revision: teamChoice.revision, ...(slotId ? { slotId } : {}), ...(collaboration ? { collaboration } : {}) } : id;
    if (!sessionId) {
      const profile = allProfiles.find(item => item.id === id);
      const same = teamChoice ? matchingAgentDraft('team', teamChoice, slotId)
        : profile && matchingAgentDraft('agent', profile);
      if (!same) setNextChatAgent(next, teamChoice?.name ?? profile?.name);
      remember(id);
      return;
    }
    const current = ++generation.current;
    const operation = { sessionId, reload: false };
    saveOperation.current = operation;
    setSaving(true);
    setError('');
    setTransition(undefined);
    try {
      type SelectionResult = {
        selection: AgentSelection;
        pending: boolean;
        effectiveConfiguration?: AgentSelection['configuration'];
        effective?: AgentProfile | null;
        unavailable?: string[];
      };
      const input = {
        sessionId,
        ...(action === 'select' ? { id } : {}),
        expectedRevision: selection.revision,
        ...(resetMainOverride ? { resetMainOverride: true } : {}),
      };
      const result = teamChoice && action === 'select'
        ? await teamRequest<SelectionResult>('select', { ...input, id: teamChoice.id, revision: teamChoice.revision, ...(slotId ? { slotId } : {}), ...(collaboration ? { collaboration } : {}) })
        : await agentRequest<SelectionResult>(action, input);
      notifyAgentSelectionReceipt(sessionId, selection, result.selection, resetMainOverride);
      if (current !== generation.current) return;
      setSelection(result.selection);
      remember(teamChoice ? `team:${teamChoice.id}` : result.selection.profile?.id ?? null);
      setPending(result.pending);
      setEffective(result.effectiveConfiguration?.kind === 'team' ? result.effectiveConfiguration.team : result.effective ?? undefined);
      setUnavailable(result.unavailable ?? []);
    } catch (cause) {
      if (current === generation.current) {
        setError(cause instanceof Error ? cause.message : intl.formatMessage({ id: 'agentSelector.couldNotChangeAgents', defaultMessage: 'Could not change agents' }));
        const boundary = teamTaskBoundary(cause);
        if (boundary) setTransition({ ...boundary, choice: next, name: options.find(option => option.key === id)?.name, retry: () => void choose(id, action, slotId, resetMainOverride) });
      }
    } finally {
      if (saveOperation.current === operation) {
        saveOperation.current = null;
        if (latestLoad.current) {
          setSaving(false);
          if (operation.reload) void latestLoad.current();
        }
      }
    }
  };
  const configuration = selection.configuration;
  const teamKey = (id: string, slotId?: string) => `team:${id}${slotId ? `:slot:${slotId}` : ''}`;
  const selectedId = sessionId ? (configuration && configuration.kind !== 'agent' ? teamKey(configuration.team.id, configuration.kind === 'team-member' ? configuration.slot.id : undefined) : selection.profile?.id ?? '')
    : typeof draftId === 'string' ? draftId : draftId ? draftId.kind === 'agent' ? draftId.id : teamKey(draftId.id, draftId.slotId) : '';
  const allProfiles = [...profiles, ...presets.map((preset) => preset.profile)];
  const entries =
    (!configuration || configuration.kind === 'agent') && selection.profile && !allProfiles.some((profile) => profile.id === selection.profile?.id)
      ? [selection.profile, ...profiles]
      : profiles;
  const uniqueProfiles = [
    ...new Map(
      [...entries, ...presets.map((preset) => preset.profile)].map((profile) => [
        profile.id,
        profile,
      ])
    ).values(),
  ];
  const recentProfiles = recent
    .map((id) => uniqueProfiles.find((profile) => profile.id === id))
    .filter((profile): profile is AgentProfile => Boolean(profile));
  const defaults = (presets.length ? presets.map((preset) => preset.profile) : entries).slice(0, 5);
  const currentProfile = uniqueProfiles.find((profile) => profile.id === selectedId);
  const recommended = [
    ...new Map(
      [...(currentProfile ? [currentProfile] : []), ...recentProfiles, ...defaults].map(
        (profile) => [profile.id, profile]
      )
    ).values(),
  ];
  const visibleProfiles = query.trim()
    ? uniqueProfiles.filter((profile) =>
        profile.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())
      )
    : recommended;
  type Option = { key: string; name: string; avatar: string; team?: AgentTeam };
  const options: Option[] = [...uniqueProfiles.map(profile => ({ key: profile.id ?? '', name: profile.name, avatar: profile.avatar })),
    ...teams.map(team => ({ key: teamKey(team.id), name: team.name, avatar: team.avatar, team }))];
  const selectedTeam = sessionId && configuration && configuration.kind !== 'agent'
    ? { ...configuration.team, name: presetName(configuration.team, intl) } : null;
  const draftTeam = !sessionId && draftId && typeof draftId === 'object' && draftId.kind === 'team' ? teams.find(team => team.id === draftId.id && team.revision === draftId.revision) : null;
  const draftSlot = draftTeam && typeof draftId === 'object' && draftId?.slotId ? [draftTeam.main, ...draftTeam.members].find(slot => slot.id === draftId.slotId) : undefined;
  const selectedSlot = configuration?.kind === 'team-member' ? configuration.slot : draftSlot;
  const positionTeam = selectedTeam ?? draftTeam;
  const selected = selectedSlot && positionTeam ? {
    name: `${positionName(positionTeam, selectedSlot, intl)} · ${positionTeam.name}`,
    avatar: selectedSlot.overrides.avatar ?? selectedSlot.profile.avatar,
  } : selectedTeam ? selectedTeam
    : sessionId ? selection.profile && { ...selection.profile, name: presetName(selection.profile, intl) }
      : typeof draftId === 'object' && draftId?.kind === 'team' ? draftId.slotId ? null : draftTeam
        : typeof draftId === 'object' && draftId?.kind === 'agent' ? allProfiles.find(profile => profile.id === draftId.id && profile.revision === draftId.revision) : options.find(option => option.key === selectedId);
  const missingDraft = !sessionId && draftId && loaded && !selected;
  const showSelection = Boolean(selected || missingDraft);
  const newerTeam = selectedTeam && teams.find(team => team.id === selectedTeam.id && team.revision > selectedTeam.revision);
  const updateAvailable = newerTeam || (
    sessionId &&
    !selection.legacy &&
    selection.profile &&
    configuration?.kind !== 'team-member' && configuration?.kind !== 'team' && allProfiles.some(
      (profile) => profile.id === selection.profile?.id && (profile.revision ?? 0) > (selection.profile?.revision ?? 0)
    ));
  const teamText = useTeamText();
  const displayName = agentDisplayName(uniqueProfiles, presets, intl.locale);
  const teamSources = librarySources(teams, sourceTeams.defaults, teamText('mine'), teamText('defaults'));
  const displayTeam = (team: Pick<AgentTeam, 'id' | 'name'>) => {
    const source = teamSources.get(team.id);
    return source ? `${team.name} · ${source}` : team.name;
  };
  const selectionName = selectedSlot ? selected?.name : positionTeam ? displayTeam(positionTeam)
    : selected && displayName({ id: selectedId, name: selected.name });
  const selectedMode = sessionId
    ? configuration?.kind === 'team' ? configuration.collaboration : null
    : draftTeam && typeof draftId === 'object' && draftId?.kind === 'team' && !draftId.slotId ? draftId.collaboration : null;
  const modeLabel = selectedMode === null ? '' : teamText(selectedMode === 'workgroup' ? 'workgroupMode' : 'delegationMode');
  const roleSummary = [selectionName, modeLabel].filter(Boolean).join(' · ');
  const unavailableLabel = intl.formatMessage({ id: 'agentSelector.agentUnavailable', defaultMessage: 'Agent unavailable' });
  const defaultLabel = intl.formatMessage({ id: 'agentSelector.defaultAssistant', defaultMessage: 'Default assistant' });
  const searchLabel = intl.formatMessage({ id: 'agentSelector.searchAgentsAndTeams', defaultMessage: 'Search agents and teams' });
  return (
    <div className="composer-agent relative flex min-w-0 items-center gap-1 text-xs text-text-secondary"
      data-team={modeLabel ? 'true' : undefined}>
      {showSelection && (
        <div
          role="group"
          aria-label={intl.formatMessage({ id: 'agentSelector.customAgent', defaultMessage: 'Custom agent' })}
          title={roleSummary || unavailableLabel}
          className="codepro-selected-agent inline-flex h-8 min-w-0 max-w-64 items-center gap-1.5 rounded-full px-2 transition-colors hover:bg-background-secondary focus-within:bg-background-secondary"
        >
          <span className="relative flex size-5 shrink-0 items-center justify-center">
            <span className="codepro-selected-agent-avatar flex items-center justify-center" aria-hidden="true">
              {selected ? <AgentAvatar teamId={positionTeam?.id} slotId={selectedSlot?.id} identity={selectedSlot?.profile.id ?? selectedTeam?.id ?? draftTeam?.id ?? selectedId} avatar={selected.avatar} className="size-4" /> : <UsersRound size={16} />}
            </span>
            <button
              type="button"
              aria-label={intl.formatMessage({ id: 'agentSelector.remove', defaultMessage: 'Remove ' }) + (selectionName ?? intl.formatMessage({ id: 'agentSelector.unavailableAgent', defaultMessage: 'unavailable agent' }))}
              title={intl.formatMessage({ id: 'agentSelector.removeSelection', defaultMessage: 'Remove selection' })}
              disabled={saving || !loaded}
              className="codepro-selected-agent-remove absolute inset-0 inline-flex items-center justify-center rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-wait"
              onClick={() => void choose(null)}
            >
              <X size={15} aria-hidden="true" />
            </button>
          </span>
          <span className="min-w-0 truncate">{selectionName ?? unavailableLabel}</span>
        </div>
      )}
      <DropdownMenu open={open} onOpenChange={setOpen}>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label={intl.formatMessage({ id: 'agentSelector.selectAgent', defaultMessage: 'Select agent' })}
            aria-hidden="true"
            tabIndex={-1}
            disabled={saving}
            className="pointer-events-none absolute size-px opacity-0"
          />
        </DropdownMenuTrigger>
        <DropdownMenuContent
          side="top"
          align="start"
          className="flex w-60 max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-xl p-1.5"
          style={{ maxHeight: 'min(26rem, var(--radix-dropdown-menu-content-available-height))' }}
        >
          <label className="mb-1 flex shrink-0 items-center gap-2 rounded-lg bg-background-secondary px-2.5 py-2 text-text-secondary">
            <Search size={14} className="shrink-0" />
            <input
              ref={searchRef}
              type="search"
              aria-label={searchLabel}
              placeholder={searchLabel}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== 'Escape') event.stopPropagation();
              }}
              className="min-w-0 w-full border-0 bg-transparent text-xs outline-none"
            />
          </label>
          {missingDraft && (
            <p role="status" className="px-2 py-2 text-xs text-text-secondary">
              {intl.formatMessage({ id: 'agentSelector.yourSelectionIsUnavailableChooseAgainOr', defaultMessage: 'Your selection is unavailable. Choose again or use the default assistant.' })}
            </p>
          )}
          {selection.legacy && (
            <>
              <div className="space-y-1 px-2 py-2 text-xs text-text-secondary">
                <p className="font-medium">{intl.formatMessage({ id: 'agentSelector.legacyRole', defaultMessage: 'Legacy workspace role' })}</p>
                <p>{intl.formatMessage({ id: 'agentSelector.legacyHint', defaultMessage: 'Conversion lets you switch or remove agents in this conversation. Existing tool, service and permission restrictions remain in place.' })}</p>
              </div>
              <DropdownMenuItem disabled={saving} onSelect={() => void choose(null, 'convert')}>
                {intl.formatMessage({ id: 'agentSelector.convert', defaultMessage: 'Convert to a switchable agent' })}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
            </>
          )}
          <DropdownMenuRadioGroup
            value={selectedId}
            onValueChange={(id) => void choose(id || null)}
            className="min-h-0 overflow-y-auto"
            style={{ maxHeight: '18rem', scrollbarGutter: 'stable' }}
          >
            <DropdownMenuRadioItem
              indicator="none"
              className="h-9 rounded-lg py-2 text-xs leading-5"
              value=""
              disabled={saving || !loaded || selection.legacy}
            >
              {defaultLabel}
            </DropdownMenuRadioItem>
            <DropdownMenuLabel className="text-[11px] font-normal text-text-secondary">
              {query.trim()
                ? intl.formatMessage({ id: 'agentSelector.results', defaultMessage: 'Results' })
                : recentProfiles.length
                  ? intl.formatMessage({ id: 'agentSelector.recentAndBuiltInAgents', defaultMessage: 'Recent and built-in agents' })
                  : intl.formatMessage({ id: 'agentSelector.builtInAgents', defaultMessage: 'Built-in agents' })}
            </DropdownMenuLabel>
            {visibleProfiles.map((profile) => (
              <DropdownMenuRadioItem
                indicator="none"
                key={profile.id}
                value={profile.id ?? ''}
                disabled={saving || !loaded || selection.legacy}
                className="h-9 gap-2 rounded-lg py-2 text-xs leading-5"
              >
                <AgentAvatar identity={profile.id} avatar={profile.avatar} className="size-4 shrink-0" />
                <span className="min-w-0 truncate">{displayName(profile)}</span>
              </DropdownMenuRadioItem>
            ))}
            {teams.length > 0 && <DropdownMenuLabel className="text-[11px] font-normal text-text-secondary">{intl.formatMessage({ id: 'agentSelector.teams', defaultMessage: 'Teams' })}</DropdownMenuLabel>}
            {teams.filter(team => !query.trim() || team.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())).slice(0, query.trim() ? undefined : 5).map(team => <DropdownMenuRadioItem key={team.id} value={teamKey(team.id)} indicator="none" disabled={saving || !loaded || selection.legacy} className="h-9 gap-2 rounded-lg py-2 text-xs leading-5"><AgentAvatar identity={team.id} avatar={team.avatar} className="size-4 shrink-0" /><span className="min-w-0 truncate">{displayTeam(team)}</span></DropdownMenuRadioItem>)}
            {configuration?.kind === 'team-member' && <DropdownMenuRadioItem value={selectedId} disabled className="h-9 gap-2 rounded-lg py-2 text-xs leading-5">{selectionName}</DropdownMenuRadioItem>}
            {query.trim() && !visibleProfiles.length && !teams.some(team => team.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())) && (
              <p className="px-2 py-3 text-xs text-text-secondary">{intl.formatMessage({ id: 'agentSelector.noMatchingAgentsOrTeams', defaultMessage: 'No matching agents or teams' })}</p>
            )}
          </DropdownMenuRadioGroup>
          {updateAvailable && (
            <DropdownMenuItem disabled={saving} onSelect={() => void choose(newerTeam ? teamKey(newerTeam.id) : selection.profile?.id ?? null, 'select', configuration?.kind === 'team-member' ? configuration.slot.id : undefined)}>
              {intl.formatMessage({ id: 'agentSelector.applyUpdate', defaultMessage: 'Apply update' })}
            </DropdownMenuItem>
          )}
          {pending && <p role="status" className="px-2 py-2 text-xs text-text-secondary">
            {intl.formatMessage({ id: 'agentSelector.nextTaskUsesNextCurrentSelectionIs', defaultMessage: 'Next task uses {next}. Current selection is still {current}.' }, { next: selectionName ?? defaultLabel, current: effectiveName ?? defaultLabel })}
          </p>}
          {(configuration?.mainOverride || !sessionId && typeof draftId === 'object' && draftId?.mainOverride) && (
            <DropdownMenuItem disabled={saving} onSelect={() => {
              if (!sessionId) {
                if (draftId && typeof draftId === 'object' && getNextChatAgent() === draftId)
                  setNextChatAgent({ ...draftId, mainOverride: undefined });
                return;
              }
              void choose(configuration && configuration.kind !== 'agent' ? teamKey(configuration.team.id) : selectedId,
                'select', configuration?.kind === 'team-member' ? configuration.slot.id : undefined, true);
            }}>{intl.formatMessage({ id: 'agentSelector.restoreConfiguredModelAndThinking', defaultMessage: 'Restore configured model and thinking' })}</DropdownMenuItem>
          )}
          {unavailable.length > 0 && (
            <p role="status" className="px-2 py-2 text-xs text-text-secondary">
              {intl.formatMessage({ id: 'agentSelector.unavailableResourcesResourcesDisabledServicesStayOff', defaultMessage: 'Unavailable resources: {resources}. Disabled services stay off.' }, { resources: unavailable.join(', ') })}
            </p>
          )}
          {onManage && (
            <div className="shrink-0">
              <DropdownMenuSeparator />
              <DropdownMenuItem className="h-9 rounded-lg text-xs" onSelect={() => onManage()}>
                {intl.formatMessage({ id: 'agentSelector.manageAgentsAndTeams', defaultMessage: 'Manage agents and teams' })}
              </DropdownMenuItem>
            </div>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {sessionId && configuration?.kind === 'team' && configuration.collaboration === 'workgroup' && <WorkgroupStatus key={sessionId} sessionId={sessionId} team={presentTeam(configuration.team, intl)} />}
      {error && (
        <div
          role="alert"
          className={`absolute bottom-full left-0 z-20 mb-2 w-80 max-w-[calc(100vw-24px)] rounded-xl border border-border bg-background-primary p-4 text-xs shadow-lg ${transition ? 'text-text-primary' : 'text-red-600'}`}
        >
          <p className="leading-5">{error}</p>
          <div className="mt-3 flex flex-wrap gap-3">
            {transition?.canStartNewTask && onNewTask && <button type="button" className="font-medium underline" onClick={() => { setNextChatAgent(transition.choice, transition.name); setError(''); setTransition(undefined); onNewTask(); }}>{intl.formatMessage({ id: 'agentSelector.startANewTaskWithThisSelection', defaultMessage: 'Start a new task with this selection' })}</button>}
            {transition && !transition.canStartNewTask && <button type="button" disabled={saving} className="underline" onClick={transition.retry}>{intl.formatMessage({ id: 'agentSelector.checkTaskStatus', defaultMessage: 'Check task status' })}</button>}
            {!transition && <button type="button" className="underline" onClick={() => void load()}>{intl.formatMessage({ id: 'agentSelector.reload', defaultMessage: 'Reload' })}</button>}
            <button type="button" className="text-text-secondary" onClick={() => { setError(''); setTransition(undefined); }}>{intl.formatMessage({ id: 'agentSelector.close', defaultMessage: 'Close' })}</button>
          </div>
        </div>
      )}
    </div>
  );
}
