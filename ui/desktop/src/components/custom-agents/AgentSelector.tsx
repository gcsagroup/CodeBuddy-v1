import { useCallback, useEffect, useRef, useState } from 'react';
import { Bot, Search, X } from 'lucide-react';
import { AppEvents } from '../../constants/events';
import { useIntl } from '../../i18n';
import { selectNativeText } from '../../utils/nativeLocalization';
import { positionName, presetName, presentPreset, presentTeam } from './presetDisplay';
import {
  getNextChatAgent,
  matchingAgentDraft,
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
  const { locale } = useIntl();
  const t = (en: string, cn: string, tw: string) => selectNativeText(locale, en, cn, tw);
  const loadFailure = t('Could not load agents and teams', '无法加载自定义智能体', '無法載入自訂智慧體');
  const [profiles, setProfiles] = useState<AgentProfile[]>([]);
  const [sourcePresets, setPresets] = useState<AgentPreset[]>([]);
  const [sourceTeams, setTeams] = useState<AgentTeam[]>([]);
  const presets = sourcePresets.map(preset => presentPreset(preset, locale));
  const teams = sourceTeams.map(team => ({ ...team, name: presetName(team, locale) }));
  const [pending, setPending] = useState(false);
  const [effective, setEffective] = useState<Pick<AgentProfile, 'id' | 'name' | 'revision'>>();
  const effectiveName = effective && presetName(effective, locale);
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
  const [transition, setTransition] = useState<{ choice: NextChatAgent | null; canStartNewTask: boolean; retry: () => void }>();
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
      setTeams([...(list.teams ?? []), ...(list.teamPresets ?? [])]);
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
    const collaboration = !slotId && currentChoice && typeof currentChoice === 'object' &&
      currentChoice.kind === 'team' && teamChoice?.id === ('team' in currentChoice ? currentChoice.team.id : currentChoice.id)
      ? currentChoice.collaboration : undefined;
    const next: NextChatAgent | null = teamChoice
      ? { kind: 'team', id: teamChoice.id, revision: teamChoice.revision, ...(slotId ? { slotId } : {}), ...(collaboration ? { collaboration } : {}) } : id;
    if (!sessionId) {
      const profile = allProfiles.find(item => item.id === id);
      const same = teamChoice ? matchingAgentDraft('team', teamChoice, slotId)
        : profile && matchingAgentDraft('agent', profile);
      if (!same) setNextChatAgent(next);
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
        setError(cause instanceof Error ? cause.message : t('Could not change agents', '切换智能体失败', '切換智慧體失敗'));
        const boundary = teamTaskBoundary(cause);
        if (boundary) setTransition({ ...boundary, choice: next, retry: () => void choose(id, action, slotId, resetMainOverride) });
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
    ? { ...configuration.team, name: presetName(configuration.team, locale) } : null;
  const draftTeam = !sessionId && draftId && typeof draftId === 'object' && draftId.kind === 'team' ? teams.find(team => team.id === draftId.id && team.revision === draftId.revision) : null;
  const draftSlot = draftTeam && typeof draftId === 'object' && draftId?.slotId ? [draftTeam.main, ...draftTeam.members].find(slot => slot.id === draftId.slotId) : undefined;
  const selectedSlot = configuration?.kind === 'team-member' ? configuration.slot : draftSlot;
  const positionTeam = selectedTeam ?? draftTeam;
  const selected = selectedSlot && positionTeam ? {
    name: `${positionName(positionTeam, selectedSlot, locale)} · ${positionTeam.name}`,
    avatar: selectedSlot.overrides.avatar ?? selectedSlot.profile.avatar,
  } : selectedTeam ? selectedTeam
    : sessionId ? selection.profile && { ...selection.profile, name: presetName(selection.profile, locale) }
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
  const selectedMode = sessionId
    ? configuration?.kind === 'team' ? configuration.collaboration : null
    : draftTeam && typeof draftId === 'object' && draftId?.kind === 'team' && !draftId.slotId ? draftId.collaboration : null;
  const modeLabel = selectedMode === null ? '' : teamText(selectedMode === 'workgroup' ? 'workgroupMode' : 'delegationMode');
  const roleSummary = [selected?.name, modeLabel].filter(Boolean).join(' · ');
  const unavailableLabel = t('Agent unavailable', '智能体不可用', '智慧體無法使用');
  const defaultLabel = t('Default assistant', '默认助手', '預設助手');
  const searchLabel = t('Search agents and teams', '搜索智能体', '搜尋智慧體與團隊');
  return (
    <div className="composer-agent relative flex min-w-0 items-center gap-1 text-xs text-text-secondary"
      data-team={modeLabel ? 'true' : undefined}>
      {showSelection && (
        <div
          role="group"
          aria-label={t('Custom agent', '自定义智能体', '自訂智慧體')}
          title={roleSummary || unavailableLabel}
          className="codepro-selected-agent inline-flex h-8 min-w-0 max-w-64 items-center gap-1.5 rounded-full px-2 transition-colors hover:bg-background-secondary focus-within:bg-background-secondary"
        >
          <span className="relative flex size-5 shrink-0 items-center justify-center">
            <span className="codepro-selected-agent-avatar flex items-center justify-center" aria-hidden="true">
              {selected ? <AgentAvatar identity={selectedSlot?.profile.id ?? selectedTeam?.id ?? draftTeam?.id ?? selectedId} avatar={selected.avatar} className="size-4" /> : <Bot size={16} />}
            </span>
            <button
              type="button"
              aria-label={t('Remove ', '移除', '移除') + (selected?.name ?? t('unavailable agent', '不可用的智能体', '無法使用的智慧體'))}
              title={t('Remove selection', '移除当前选择', '移除目前選擇')}
              disabled={saving || !loaded}
              className="codepro-selected-agent-remove absolute inset-0 inline-flex items-center justify-center rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-wait"
              onClick={() => void choose(null)}
            >
              <X size={15} aria-hidden="true" />
            </button>
          </span>
          <span className="min-w-0 truncate">{selected?.name ?? unavailableLabel}</span>
          {modeLabel && <span className="max-w-24 shrink-0 truncate text-xs text-text-secondary">· {modeLabel}</span>}
        </div>
      )}
      <DropdownMenu open={open} onOpenChange={setOpen}>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label={t('Select agent', '选择智能体', '選擇智慧體')}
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
              {t('Your selection is unavailable. Choose again or use the default assistant.', '所选智能体已删除，请重新选择或恢复默认助手。', '所選智慧體已無法使用，請重新選擇或恢復預設助手。')}
            </p>
          )}
          {selection.legacy && (
            <>
              <div className="space-y-1 px-2 py-2 text-xs text-text-secondary">
                <p className="font-medium">旧工作区角色</p>
                <p>转换后可在本对话切换或撤销智能体；原有工具、服务及权限限制继续保留。</p>
              </div>
              <DropdownMenuItem disabled={saving} onSelect={() => void choose(null, 'convert')}>
                转换为可切换智能体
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
                ? t('Results', '搜索结果', '搜尋結果')
                : recentProfiles.length
                  ? t('Recent and built-in agents', '最近使用与默认模板', '最近使用與預設範本')
                  : t('Built-in agents', '默认模板', '預設範本')}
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
                <span className="min-w-0 truncate">{profile.name}</span>
              </DropdownMenuRadioItem>
            ))}
            {teams.length > 0 && <DropdownMenuLabel className="text-[11px] font-normal text-text-secondary">{t('Teams', '团队', '團隊')}</DropdownMenuLabel>}
            {teams.filter(team => !query.trim() || team.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())).slice(0, query.trim() ? undefined : 5).map(team => <DropdownMenuRadioItem key={team.id} value={teamKey(team.id)} indicator="none" disabled={saving || !loaded || selection.legacy} className="h-9 gap-2 rounded-lg py-2 text-xs leading-5"><AgentAvatar identity={team.id} avatar={team.avatar} className="size-4 shrink-0" /><span className="min-w-0 truncate">{team.name}</span></DropdownMenuRadioItem>)}
            {configuration?.kind === 'team-member' && <DropdownMenuRadioItem value={selectedId} disabled className="h-9 gap-2 rounded-lg py-2 text-xs leading-5">{selected?.name}</DropdownMenuRadioItem>}
            {query.trim() && !visibleProfiles.length && !teams.some(team => team.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())) && (
              <p className="px-2 py-3 text-xs text-text-secondary">{t('No matching agents or teams', '没有匹配的智能体', '找不到相符的智慧體或團隊')}</p>
            )}
          </DropdownMenuRadioGroup>
          {updateAvailable && (
            <DropdownMenuItem disabled={saving} onSelect={() => void choose(newerTeam ? teamKey(newerTeam.id) : selection.profile?.id ?? null, 'select', configuration?.kind === 'team-member' ? configuration.slot.id : undefined)}>
              {t('Apply update', '应用更新', '套用更新')}
            </DropdownMenuItem>
          )}
          {pending && <p role="status" className="px-2 py-2 text-xs text-text-secondary">
            {t(`Next task uses ${selected?.name ?? defaultLabel}. Current selection is still ${effectiveName ?? defaultLabel}.`,
              `已选${selected?.name ? '：' + selected.name : defaultLabel}。等待下一条新任务采用；当前仍为${effectiveName ?? defaultLabel}。`,
              `下個任務將使用${selected?.name ?? defaultLabel}。目前仍為${effectiveName ?? defaultLabel}。`)}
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
            }}>{t('Restore configured model and thinking', '恢复配置中的模型与思考', '還原設定中的模型與思考')}</DropdownMenuItem>
          )}
          {unavailable.length > 0 && (
            <p role="status" className="px-2 py-2 text-xs text-text-secondary">
              {t(`Unavailable resources: ${unavailable.join(', ')}. Disabled services stay off.`,
                `资源提示：${unavailable.join('、')}。未启用的服务不会自动开启。`,
                `資源提示：${unavailable.join('、')}。未啟用的服務不會自動開啟。`)}
            </p>
          )}
          {onManage && (
            <div className="shrink-0">
              <DropdownMenuSeparator />
              <DropdownMenuItem className="h-9 rounded-lg text-xs" onSelect={() => onManage()}>
                {t('Manage agents and teams', '管理自定义智能体', '管理自訂智慧體與團隊')}
              </DropdownMenuItem>
            </div>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {sessionId && configuration?.kind === 'team' && configuration.collaboration === 'workgroup' && <WorkgroupStatus key={sessionId} sessionId={sessionId} team={presentTeam(configuration.team, locale)} />}
      {error && (
        <div
          role="alert"
          className={`absolute bottom-full left-0 z-20 mb-2 w-80 max-w-[calc(100vw-24px)] rounded-xl border border-border bg-background-primary p-4 text-xs shadow-lg ${transition ? 'text-text-primary' : 'text-red-600'}`}
        >
          <p className="leading-5">{error}</p>
          <div className="mt-3 flex flex-wrap gap-3">
            {transition?.canStartNewTask && onNewTask && <button type="button" className="font-medium underline" onClick={() => { setNextChatAgent(transition.choice); setError(''); setTransition(undefined); onNewTask(); }}>{t('Start a new task with this selection', '使用所选配置开始新任务', '使用所選設定開始新任務')}</button>}
            {transition && !transition.canStartNewTask && <button type="button" disabled={saving} className="underline" onClick={transition.retry}>{t('Check task status', '检查任务状态', '檢查任務狀態')}</button>}
            {!transition && <button type="button" className="underline" onClick={() => void load()}>{t('Reload', '重新加载', '重新載入')}</button>}
            <button type="button" className="text-text-secondary" onClick={() => { setError(''); setTransition(undefined); }}>{t('Close', '关闭', '關閉')}</button>
          </div>
        </div>
      )}
    </div>
  );
}
