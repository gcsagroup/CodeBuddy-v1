import { useEditorEscape } from './useEditorEscape';
import { AgentInstructions } from './AgentInstructions';
/// <reference lib="es2022.intl" />

import { StudioAgentBody, StudioCover, StudioLive, StudioRail, StudioTasks, directoryOrder } from './StudioLibrary';
import { buttonVariants } from '../ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/Tooltip';
import { AppEvents } from '../../constants/events';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  UsersRound,
  FolderOpen,
  Plus,
  ArrowLeft,
  Check,
  Loader2,
  Search,
  Info,
  RefreshCw,
  ChevronUp,
  ChevronDown,
  ArrowUpRight,
} from 'lucide-react';
import { ConfirmationModal } from '../ui/ConfirmationModal';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import { matchingAgentDraft, setNextChatAgent } from '../../utils/nextChatAgent';
import {
  getWorkspaceModeFromPath,
  withWorkspaceMode,
  type ViewOptions,
} from '../../utils/navigationUtils';
import {
  agentRequest as request,
  teamTaskBoundary,
  type AgentProfile as Profile,
  type AgentPreset,
  type AgentTeam,
  type AgentSelection,
} from './agentApi';

import { ProfileEditorFields, useTopicExamples } from './AgentEditorFields';
import { AnimatedPortraits, copyAvatar } from './PresetArtwork';
import { readAvatar } from './AgentAvatar';
import { mergeAgentProfileChange } from './AgentConfigurationFields';
import { AgentDrafts } from './AgentDrafts';
import { AgentTeams } from './AgentTeams';
import { NewTaskOffer, type PendingSelection } from './NewTaskOffer';
import { AgentCard } from './AgentCard';
import { draftReference } from './agentDraftReview';
import { useAgentDraftReview } from './useAgentDraftReview';
import { useTeamText } from './teamMessages';
import { useAgentText } from './agentMessages';
import { notifyAgentSelectionReceipt } from './agentSelectionReceipt';
import { AcpTransportError } from '../../acp/createWebSocketStream';
import { useIntl } from '../../i18n';
import { agentStarterKeys, agentStarterMessages, presetCategories } from './agentPresetPresentation';
import { presentPreset, presetBrief, presetExamples } from './presetDisplay';
import { selectNativeText } from '../../utils/nativeLocalization';

interface Choice {
  name: string;
  description?: string;
  title?: string;
  roleOnly?: boolean;
}
interface Catalog {
  skills: Choice[];
  tools: Choice[];
  mcpServers: Choice[];
  presets?: AgentPreset[];
}
const fieldClass = 'w-full cbd-field';
const buttonClass = buttonVariants({ variant: 'outline', size: 'sm' });
type SelectionTarget = { sessionId: string; selection: AgentSelection };
const mergeSelectionTarget = (
  current: SelectionTarget | null,
  sessionId: string,
  selection: AgentSelection
): SelectionTarget =>
  current?.sessionId === sessionId && current.selection.revision > selection.revision
    ? current
    : { sessionId, selection };
const nameSegments = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

export function CustomAgents() {
  const t = useTeamText();
  const agentText = useAgentText();
  const intl = useIntl();
  const navigate = useNavigate();
  const location = useLocation();
  const sessionId = new URLSearchParams(location.search).get('sessionId');
  const candidateReference = draftReference(location.search);
  const candidateKey = candidateReference ? JSON.stringify(candidateReference) : '';
  const previousCandidateKey = useRef('');
  const returnPath = withWorkspaceMode(
    sessionId ? `/pair?resumeSessionId=${encodeURIComponent(sessionId)}` : '/',
    getWorkspaceModeFromPath(location.pathname)
  );
  const applyLabel = agentText(sessionId ? 'applyCurrent' : 'applyNow');
  const scope = useRef(0);
  const navigationIntent = useRef(0);
  const invalidate = useCallback(() => {
    scope.current++;
  }, []);
  const createButton = useRef<HTMLButtonElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const agentViewButtons = useRef(new Map<string, HTMLButtonElement>());
  const lastViewedAgent = useRef<string | undefined>(undefined);
  const editorForm = useRef<globalThis.HTMLFormElement | null>(null);
  const [editorPortal, setEditorPortal] = useState<HTMLElement>();
  const bindEditor = useCallback((node: globalThis.HTMLFormElement | null) => {
    editorForm.current = node;
    setEditorPortal(node?.parentElement ?? undefined);
  }, []);
  const detailsHeading = useRef<globalThis.HTMLHeadingElement>(null);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [tab, setTab] = useState<'agents' | 'teams'>('agents');
  const [teamPresets, setTeamPresets] = useState<AgentTeam[]>([]);
  const [teamCount, setTeamCount] = useState<number>();
  const [highlightTeam, setHighlightTeam] = useState<string>();
  const [avatars, setAvatars] = useState<string[]>([]);
  const [sourceCatalog, setCatalog] = useState<Catalog>();
  const catalog = useMemo(() => sourceCatalog && {
    ...sourceCatalog,
    presets: sourceCatalog.presets?.map(preset => presentPreset(preset, intl)),
  }, [sourceCatalog, intl]);
  const [draft, setDraft] = useState<Profile>();
  function createInChat(team: boolean) {
    setNextChatAgent(null);
    setError(undefined);
    navigate(withWorkspaceMode('/pair', getWorkspaceModeFromPath(location.pathname)), {
      state: { draftOnly: true, noAutoSubmit: true, creationKind: team ? 'team' : 'agent' },
    });
  }
  const directCreate = (location.state as ViewOptions | null)?.section === 'create';
  const redirected = useRef(false);
  useLayoutEffect(() => {
    if (directCreate && !redirected.current && !candidateReference) {
      redirected.current = true;
      createInChat(false);
    }
  });
  const [saveState, setSaveState] = useState<
    { status: 'unknown' } | { status: 'confirmed'; profile: Profile }
  >();
  const confirmedDraft = saveState?.status === 'confirmed' &&
    JSON.stringify(draft) === JSON.stringify(saveState.profile) ? saveState.profile : undefined;
  const [pendingExample, setPendingExample] = useState<string>();
  const saving = useRef(false);
  const draftBaseline = useRef<Profile | undefined>(undefined);
  const [instructionsOpen, setInstructionsOpen] = useState(true);
  const [discardAgent,setDiscardAgent] = useState(false);
  const [copiedFromTeam,setCopiedFromTeam] = useState(false);
  const [customizing, setCustomizing] = useState(Boolean(draft));
  const [expandedHeight, setExpandedHeight] = useState<number>();
  const [recoveryLibrary, setRecoveryLibrary] = useState(false);
  const beginDraft = useCallback((profile?: Profile, originId = profile?.id) => {
    navigationIntent.current++;
    setError(previous => previous?.nextTask ? undefined : previous);
    setPendingExample(undefined);
    setDiscardAgent(false);
    setCopiedFromTeam(false);
    if (profile) lastViewedAgent.current = originId;
    draftBaseline.current = profile ? structuredClone(profile) : undefined;
    setInstructionsOpen(true);
    setCustomizing(Boolean(profile && !originId));
    setExpandedHeight(undefined);
    setDraft(profile);
    setSaveState(undefined);
    setRecoveryLibrary(false);
    setDeleteId(undefined);
  }, []);
  const editorVisible = Boolean(draft && catalog && tab === 'agents' && !recoveryLibrary);
  useLayoutEffect(() => {
    if (editorVisible) {
      editorForm.current?.closest('.agent-studio')?.scrollTo?.(0, 0);
      if (draft?.name && !customizing) detailsHeading.current?.focus();
      else
        editorForm.current
          ?.querySelector<HTMLInputElement>('input[name="agent-name"]')
          ?.focus();
    }
    // Focus once when the detail opens, not while the user is typing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editorVisible, customizing]);
  const [target, setTarget] = useState<SelectionTarget | null>(null);
  const acceptSelection = useCallback(
    (selection: AgentSelection) => {
      if (!sessionId) return;
      setTarget((current) =>
        current?.sessionId === sessionId
          ? mergeSelectionTarget(current, sessionId, selection)
          : current
      );
    },
    [sessionId]
  );
  const usedAvatars = new Set(profiles.map((profile) => profile.avatar));
  const sortedAvatars = [...avatars].sort((a, b) => Number(usedAvatars.has(a)) - Number(usedAvatars.has(b)));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{
    message?: string;
    operation: 'load' | 'action' | 'teamBoundary';
    nextTask?: PendingSelection;
  }>();
  const [notice, setNotice] = useState<'savedHint' | 'savedNotApplied' | 'copyScopeHint'>();
  const [agentQuery, setAgentQuery] = useState('');
  const [categoryId, setCategoryId] = useState('all');
  const [tasksExpanded, setTasksExpanded] = useState(true);
  const [directoryHeight, setDirectoryHeight] = useState<number>();
  const [collapsed, setCollapsed] = useState({ mine: false, presets: false });
  const [filteredCollapsed, setFilteredCollapsed] = useState({ mine: false, presets: false });
  const [deleteId, setDeleteId] = useState<string>();
  // A confirmation belongs to the view that requested it, including replies still in flight.
  useLayoutEffect(() => {
    navigationIntent.current++;
    setError(previous => previous?.nextTask ? undefined : previous);
    setPendingExample(undefined);
  }, [tab, customizing, deleteId, agentQuery, categoryId, collapsed, filteredCollapsed]);
  const targetReady = !sessionId || target?.sessionId === sessionId;
  const legacy = Boolean(sessionId && target?.sessionId === sessionId && target.selection.legacy);
  const load = useCallback(async () => {
    const current = scope.current;
    setError(undefined);
    setBusy(true);
    try {
      const [list, available, currentRole] = await Promise.all([
        request<{ profiles: Profile[]; avatars: string[]; teams?: AgentTeam[]; teamPresets?: AgentTeam[] }>('list'),
        request<Catalog>('catalog'),
        sessionId ? request<{ selection: AgentSelection }>('current', { sessionId }) : null,
      ]);
      if (current !== scope.current) return;
      setProfiles(list.profiles);
      setTeamPresets(list.teamPresets ?? []);
      if (list.teamPresets) setTeamCount(list.teamPresets.length + (list.teams?.length ?? 0));
      setAvatars(['app-logo', ...list.avatars.filter((avatar) => avatar !== 'app-logo')]);
      setCatalog(available);
      setTarget((previous) =>
        sessionId && currentRole
          ? mergeSelectionTarget(previous, sessionId, currentRole.selection)
          : null
      );
    } catch (e) {
      if (current === scope.current)
        setError({ message: e instanceof Error ? e.message : undefined, operation: 'load' });
    } finally {
      if (current === scope.current) setBusy(false);
    }
  }, [sessionId]);
  useEffect(() => {
    invalidate();
    setTarget(null);
    void load();
    return invalidate;
  }, [load, invalidate]);
  const candidateReview = useAgentDraftReview(
    candidateReference,
    (profile) => {
      beginDraft(profile);
      setCustomizing(true);
      setTab('agents');
    },
    () => {
      void load();
    },
    draft
  );
  useEffect(() => {
    if (candidateKey || previousCandidateKey.current) {
      setDraft(undefined);
      setSaveState(undefined);
    }
    previousCandidateKey.current = candidateKey;
  }, [candidateKey]);
  const savedEntry = candidateReference && !candidateReview.unknown &&
    candidateReview.review?.draft.id === candidateReference.id &&
    candidateReview.review.draft.status === 'applied' ? candidateReview.review : undefined;
  const savedAgentId = savedEntry && !savedEntry.draft.teams.length && savedEntry.draft.profiles.length === 1
    ? savedEntry.result?.profiles[0]?.id ?? savedEntry.draft.profiles[0].id : undefined;
  const savedAgent = savedAgentId ? profiles.find(profile => profile.id === savedAgentId) : undefined;
  // A chat receipt identifies the agent. Only the library owns its current revision.
  useEffect(() => {
    if (!savedAgent || busy || candidateReview.busy || draft) return;
    beginDraft(structuredClone(savedAgent));
    setTab('agents');
  }, [savedAgent, busy, candidateReview.busy, draft, beginDraft]);
  const candidateMode = Boolean(candidateReference) && !copiedFromTeam && !savedAgentId;
  const savedTeam = candidateReview.review?.draft.status === 'applied'
    ? candidateReview.review.draft.teams[0] : undefined;
  async function closeEditor() {
    if (busy || candidateReview.busy) return;
    if (candidateMode && !(await candidateReview.cancel())) return;
    if (copiedFromTeam) setTab('teams');
    beginDraft();
    if (candidateMode || savedAgentId) navigate(returnPath, { replace: true });
  }
  async function candidateAction(continueChat: boolean, profile = draft) {
    if (!profile || !candidateReference || (!candidateReview.unknown && !validateDraft())) return;
    const action = await candidateReview.submit(
      continueChat ? 'update-draft' : 'apply-draft',
      profile
    );
    if (action === 'update-draft')
      navigate(returnPath, {
        state: {
          initialMessage: {
            msg: agentText('continueDraftPrompt', { id: candidateReference.id }),
            images: [],
          },
          draftOnly: true,
          draftTextMode: 'seed-if-empty',
          noAutoSubmit: true,
        },
      });
    else if (action === 'apply-draft') {
      beginDraft();
      navigate(returnPath, { replace: true });
    }
  }
  async function run(action: (current: number) => Promise<void>) {
    const current = scope.current;
    const intent = navigationIntent.current;
    setBusy(true);
    setError(undefined);
    setNotice(undefined);
    try {
      await action(current);
    } catch (e) {
      if (current === scope.current && intent === navigationIntent.current)
        setError({
          message: e instanceof Error ? e.message : undefined,
          operation: teamTaskBoundary(e) ? 'teamBoundary' : 'action',
        });
    } finally {
      if (current === scope.current) setBusy(false);
    }
  }
  async function saveProfile(draft: Profile, current: number) {
    const { profile } = await request<{ profile: Profile }>('save', { profile: draft });
    window.dispatchEvent(new Event(AppEvents.AGENT_PROFILES_CHANGED));
    if (current === scope.current)
      setProfiles((items) => [...items.filter((p) => p.id !== profile.id), profile]);
    return profile;
  }
  function returnToComposer(example?: string, destination: string | null = sessionId) {
    const mode = getWorkspaceModeFromPath(location.pathname);
    if (example === undefined) {
      navigate(destination ? returnPath : withWorkspaceMode('/', mode));
      return;
    }
    const query = destination ? `?resumeSessionId=${encodeURIComponent(destination)}` : '';
    navigate(withWorkspaceMode(`/pair${query}`, mode), {
      state: {
        initialMessage: { msg: example, images: [] },
        draftOnly: true,
        noAutoSubmit: true,
      },
    });
  }
  function startNewTask(example?: string) {
    setError(undefined);
    returnToComposer(example, null);
  }
  async function applyProfile(profile: Profile, current: number, example?: string) {
    if (!profile.id || current !== scope.current) return;
    const intent = navigationIntent.current;
    if (sessionId) {
      if (target?.sessionId !== sessionId) throw Error(agentText('noTarget'));
      // A previous select may have committed even when its reply was lost.
      const fresh = await request<{ selection: AgentSelection }>('current', { sessionId });
      if (current !== scope.current) return;
      acceptSelection(fresh.selection);
      let result: { selection: AgentSelection };
      try {
        result = await request('select', {
          sessionId,
          id: profile.id,
          expectedRevision: fresh.selection.revision,
        });
      } catch (cause) {
        if (!teamTaskBoundary(cause)?.canStartNewTask) throw cause;
        if (current === scope.current && intent === navigationIntent.current) {
          setError({ operation: 'action', nextTask: { choice: profile.id, name: profile.name, example } });
        }
        return;
      }
      notifyAgentSelectionReceipt(sessionId, fresh.selection, result.selection);
      if (current === scope.current) acceptSelection(result.selection);
    } else if (!matchingAgentDraft('agent', profile)) setNextChatAgent(profile.id, profile.name);
    if (current === scope.current && intent === navigationIntent.current) returnToComposer(example);
  }
  async function saveDraft(apply: boolean, example?: string) {
    if (!draft || busy || saving.current || saveState?.status === 'unknown') return;
    if (!validateDraft()) return;
    // A save receipt confirms the copy, not the selection. Keep the last example for retry.
    if (apply && !pristine) setPendingExample(example);
    saving.current = true;
    try {
      await run(async (current) => {
        const original =
          profiles.find((p) => p.id === lastViewedAgent.current) ??
          catalog?.presets?.find((p) => p.profile.id === lastViewedAgent.current)?.profile;
        if (apply && original && JSON.stringify(draft) === JSON.stringify(draftBaseline.current)) {
          await applyProfile(original, current, example);
          return;
        }
        let saved = confirmedDraft;
        if (!saved) {
          const avatar = detailPreset && !draft.id
            ? await copyAvatar(detailPreset.profile.id, draft.avatar) : draft.avatar;
          if (current !== scope.current) return;
          try {
            // Built-in templates have no writable id. Give an unchanged name
            // a distinct copy label and keep the returned identity for later edits.
            let profile = draft;
            if (detailPreset && !draft.id && draft.name.trim() === draftBaseline.current?.name) {
              let name = copyName(draft.name);
              const names = new Set(profiles.map(p => p.name));
              for (let n = 2; names.has(name); n++) name = copyName(draft.name, ` ${n}`);
              profile = { ...draft, name };
            }
            saved = await saveProfile({ ...profile, avatar }, current);
          } catch (cause) {
            const rejected =
              cause && typeof cause === 'object' && 'code' in cause && cause.code === -32602;
            const notSent =
              cause instanceof AcpTransportError && cause.dispatchState === 'not_sent';
            if (!rejected && !notSent && current === scope.current)
              setSaveState({ status: 'unknown' });
            throw cause;
          }
        }
        if (current !== scope.current) return;
        setSaveState({ status: 'confirmed', profile: saved });
        setDraft(saved);
        if (apply) {
          try {
            await applyProfile(saved, current, example);
          } catch (e) {
            if (current === scope.current) setNotice('savedNotApplied');
            throw e;
          }
        } else {
          lastViewedAgent.current = saved.id;
          if (copiedFromTeam) setTab('teams');
          if ((detailPreset || savedAgentId) && !copiedFromTeam) {
            setClosed(previous => ({ ...previous, mine: false }));
            beginDraft(structuredClone(saved));
          } else beginDraft();
          setNotice('savedHint');
        }
      });
    } finally {
      saving.current = false;
    }
  }
  function update<K extends keyof Profile>(key: K, value: Profile[K]) {
    setDraft((d) => (d ? { ...d, [key]: value } : d));
  }
  function uploadProfileAvatar(file: File) {
    const intent = navigationIntent.current;
    void run(async (current) => {
      const avatar = await readAvatar(file, {
        invalid: agentText('avatarHint'),
        processing: agentText('actionFailed'),
      });
      if (current === scope.current && intent === navigationIntent.current) update('avatar', avatar);
    });
  }
  function copyName(name: string, suffix = '') {
    // Leave room for the translated affix without splitting an emoji or combining mark.
    const budget = 80 - agentText('copyName', { name: '' }).length - suffix.length;
    let prefix = '';
    for (const { segment } of nameSegments.segment(name)) {
      if (prefix.length + segment.length > budget) break;
      prefix += segment;
    }
    return agentText('copyName', { name: prefix }) + suffix;
  }
  const filtering = Boolean(agentQuery.trim());
  const closed = filtering ? filteredCollapsed : collapsed;
  const setClosed = filtering ? setFilteredCollapsed : setCollapsed;
  const groupHeading = (group: keyof typeof closed, title: string, count: number) => (
    <h2 id={`agent-${group}-heading`} className="agent-section-heading text-base font-semibold">
      <button
        type="button"
        aria-label={title + ' ' + count}
        aria-expanded={!closed[group]}
        aria-controls={`agent-${group}-cards`}
        onClick={() => setClosed((current) => ({ ...current, [group]: !current[group] }))}
        className="group flex min-h-9 w-full items-center gap-2 rounded-lg text-left focus-visible:ring-2 focus-visible:ring-text-secondary"
      >
{group === 'presets' ? selectNativeText(intl.locale, 'Role directory', '角色目录', '角色目錄') : title}
        <span className="agent-section-count tabular-nums">{count}</span>
        <ChevronDown
          aria-hidden="true"
          className={`size-4 text-text-secondary transition-transform group-hover:text-text-primary motion-reduce:transition-none ${closed[group] ? '-rotate-90' : ''}`}
        />
      </button>
    </h2>
  );
  const matches = (profile: Profile, description = profile.prompt, labels = profile.tags ?? []) =>
    `${profile.name} ${profile.description ?? ''} ${description} ${labels.join(' ')}`
      .toLocaleLowerCase()
      .includes(agentQuery.trim().toLocaleLowerCase());
  const matchingTag = (tags?:string[]) => filtering
    ? tags?.find(tag=>tag.toLocaleLowerCase().includes(agentQuery.trim().toLocaleLowerCase()))
    : undefined;
  const matchingPresets = directoryOrder(catalog?.presets ?? []).filter((preset) =>
    !filtering || matches(preset.profile, preset.description + ' ' + presetBrief(preset, intl.locale), preset.tags)
  );
  const categories = [
    { id: 'all', title: selectNativeText(intl.locale, 'All', '全部', '全部'), presets: matchingPresets },
    ...presetCategories.map(({ id, title, roles }) => ({
      id, title: selectNativeText(intl.locale, ...title),
      presets: matchingPresets.filter(preset => roles.includes(preset.key)),
    })),
  ];
  const visiblePresets = categories.find(category => category.id === categoryId)?.presets ?? matchingPresets;
  const visibleProfiles = filtering ? profiles.filter((profile) => matches(profile)) : profiles;
  const detailPreset = catalog?.presets?.find((p) => p.profile.id === lastViewedAgent.current);
  function viewPreset(preset: AgentPreset) {
    beginDraft({
      ...structuredClone(preset.profile),
      description: preset.description.slice(0, 180),
      tags: [...preset.tags],
      id: undefined,
      revision: undefined,
    }, preset.profile.id);
    setNotice(undefined);
    setError(undefined);
  }
  function viewSaved(profile: Profile) {
    beginDraft(structuredClone(profile));
    setError(undefined);
  }
  const hasOriginal = Boolean(
    draftBaseline.current &&
    lastViewedAgent.current &&
    (profiles.some((p) => p.id === lastViewedAgent.current) || detailPreset)
  );
  const pristine = hasOriginal && JSON.stringify(draft) === JSON.stringify(draftBaseline.current);
  const needsSave = !pristine && !confirmedDraft;
  function discardEdits() {
    setDiscardAgent(false);
    if (customizing && hasOriginal && !candidateMode && draftBaseline.current && !saveState) {
      setDraft(structuredClone(draftBaseline.current));
      setPendingExample(undefined);
      setCustomizing(false);
    } else void closeEditor();
  }
  function cancelEdits() {
    if (saveState?.status === 'unknown') return setRecoveryLibrary(true);
    if (!saveState && draftBaseline.current &&
      JSON.stringify(draft) !== JSON.stringify(candidateMode ? candidateReview.review?.draft.profiles[0] ?? draftBaseline.current : draftBaseline.current)) {
      setDiscardAgent(true);
    } else discardEdits();
  }
  function backFromAgent() {
    if (busy || candidateReview.busy) return;
    if (candidateMode) {
      if (candidateReview.localState !== 'saving' && candidateReview.localState !== 'error')
        navigate(returnPath, {replace:true});
      return;
    }
    if (customizing && hasOriginal) setCustomizing(false);
    else cancelEdits();
  }
  function startWithAgent(original: Profile, example?: string) {
    if (!original.id) return;
    if (!matchingAgentDraft('agent', original)) setNextChatAgent(original.id, original.name);
    startNewTask(example);
  }
  function chooseExample(example: string) {
    if (pristine && !confirmedDraft) {
      const original = profiles.find(p => p.id === lastViewedAgent.current) ?? detailPreset?.profile;
      if (original) startWithAgent(original, example);
      return;
    }
    if (!needsSave) {
      void saveDraft(true, example);
      return;
    }
    // Browsing examples cannot create a copy. Only the explicit form submission may save edits.
    if (validateDraft()) setPendingExample(previous => previous === example ? undefined : example);
  }
  const topicExamples = useTopicExamples(draft?.tags ?? []);
  const starters = detailPreset
    ? [
        ...presetExamples(detailPreset.key, intl.locale),
        ...(agentStarterKeys[detailPreset.key] ?? []).map(key => intl.formatMessage(agentStarterMessages[key])),
      ]
    : topicExamples;
  function validateDraft() {
    const invalid = editorForm.current?.querySelector<HTMLInputElement | HTMLTextAreaElement>(
      'input:invalid, textarea:invalid'
    );
    if (!invalid) return true;
    setCustomizing(true);
    if (invalid.name !== 'agent-name') setInstructionsOpen(true);
    requestAnimationFrame(() => {
      invalid.focus();
      invalid.reportValidity();
    });
    return false;
  }
  const [editingTeam, setEditingTeam] = useState(false);
  const studio = useRef<HTMLElement>(null);
  useEffect(() => {
    if (draft || candidateMode || editingTeam) return;
    const shortcut = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'k' ||
          event.altKey || event.shiftKey || event.isComposing || event.defaultPrevented ||
          document.querySelector('[role="dialog"]')) return;
      const input = tab === 'agents' ? searchInput.current :
        studio.current?.querySelector<HTMLInputElement>('.agent-team-surface input[type=search]');
      if (!input) return;
      event.preventDefault();
      input.focus();
      input.select();
    };
    document.addEventListener('keydown', shortcut);
    return () => document.removeEventListener('keydown', shortcut);
  }, [draft, candidateMode, editingTeam, tab]);
  const teamReview = editingTeam || Boolean(catalog && candidateReference && candidateReview.review?.draft.status === 'pending' && candidateReview.review.draft.teams[0]?.main);
  const feedback = (
    <>
      {candidateReview.error && (
        <div role="alert" className="text-sm text-red-600">
          {candidateReview.error}
          <button
            type="button"
            className={buttonClass}
            disabled={candidateReview.busy}
            onClick={candidateReview.refresh}
          >
            {agentText('draftReadRetry')}
          </button>
        </div>
      )}
      {candidateReview.localState === 'error' && (
        <p role="alert" className="text-sm text-red-600">
          {agentText('draftRecoveryFailed')}
        </p>
      )}
      {candidateReview.review?.recovered &&
        candidateReview.review.local &&
        !candidateReview.unknown && (
          <p role="status" className="text-sm text-text-secondary">
            {agentText('draftRecovered')}
          </p>
        )}
      {candidateReview.review?.cleanupFailed && (
        <p role="status" className="text-sm">
          {agentText('draftCleanupFailed')}
        </p>
      )}
      {candidateReview.busy && (
        <p role="status" className="text-sm">
          {agentText('draftLoading')}
        </p>
      )}
      {savedAgentId && !savedAgent && !busy && !candidateReview.busy && <p role="status">{t('missingSource')}</p>}
      {candidateReview.review && !savedTeam && !savedAgentId && candidateReview.review.draft.status !== 'pending' && (
        <p role="status">
          {agentText(
            candidateReview.review.draft.status === 'applied' ? 'draftApplied' : 'draftDiscarded'
          )}
        </p>
      )}
      {catalog && candidateReference && candidateReview.review?.draft.status === 'pending' && candidateReview.review.draft.teams.length > 0 && (
        !candidateReview.review.draft.teams[0].main ? <p role="status">{agentText('draftTeamReadOnly')}</p> :
        <AgentDrafts key={candidateKey} active catalog={catalog}
          profiles={[...profiles, ...(catalog.presets ?? []).map(p => p.profile)]}
          avatars={avatars} initialDraft={candidateReview.review.draft}
          onSaved={() => void load()} onRefresh={async () => { candidateReview.refresh(); await load(); }} onClose={() => navigate(returnPath, { replace: true })}
          onAdjust={() => navigate(returnPath, { state: {
            initialMessage: { msg: intl.formatMessage({ id: 'teamCreation.adjust', defaultMessage: 'Read the latest team draft {id} and adjust it: ' }, { id: candidateReference.id }), images: [] },
            draftOnly: true, draftTextMode: 'seed-if-empty', noAutoSubmit: true,
          } })}
        />
      )}
      {candidateReview.unknown && (
        <p role="status">
          {agentText(candidateReview.terminalUnknown ? 'draftTerminalUnknown' : 'draftUnknown')}
        </p>
      )}
      {candidateReview.unknown &&
        !candidateReview.terminalUnknown &&
        !draft &&
        candidateReview.review?.operation && (
          <button
            type="button"
            className={buttonClass}
            disabled={candidateReview.busy}
            onClick={() => void candidateAction(false, candidateReview.review?.operation?.profile)}
          >
            {agentText('draftRetry')}
          </button>
        )}
      {candidateReview.review?.operation?.action === 'update-draft' &&
        candidateReview.review.operation.result && (
          <p role="status">
            {agentText('draftUpdateConfirmed', {
              revision:
                'revision' in candidateReview.review.operation.result
                  ? candidateReview.review.operation.result.revision
                  : '',
            })}
          </p>
        )}
      {error?.nextTask ? (
        <NewTaskOffer selection={error.nextTask} busy={busy} onStart={startNewTask} />
      ) : error?.operation === 'teamBoundary' ? (
        <div role="status" className="flex items-center gap-2.5 rounded-lg bg-choice px-3 py-2 text-xs leading-5">
          <Info size={15} className="shrink-0 text-choice-text" aria-hidden />
          <span className="min-w-0 flex-1 text-text-primary [overflow-wrap:anywhere]">
            {error.message || agentText('actionFailed')}
          </span>
          <button
            type="button"
            className="inline-flex min-h-7 shrink-0 items-center gap-1.5 rounded-md px-2 font-medium text-choice-text transition-colors hover:bg-current/5 active:bg-current/10"
            onClick={() => void load()}
            disabled={busy}
          >
            <RefreshCw size={13} aria-hidden />
            {intl.formatMessage({ id: 'agentDrafts.refresh', defaultMessage: 'Refresh' })}
          </button>
        </div>
      ) : error && (
        <div role="alert" className="rounded-xl border border-red-400/40 p-4 text-sm">
          {error.message || agentText(error.operation === 'load' ? 'loadFailed' : 'actionFailed')}{' '}
          <button type="button" className="ml-3 underline" onClick={() => void load()} disabled={busy}>
            {agentText('reload')}
          </button>
        </div>
      )}
      {notice && (
        <p role="status" className="flex items-center gap-2 text-sm">
          <Check size={16} />
          {agentText(notice)}
        </p>
      )}
      {saveState?.status === 'unknown' && (
        <div
          role="status"
          className="space-y-2 rounded-xl border border-border-primary p-4 text-sm"
        >
          <p>{agentText('saveUnknown')}</p>
          <button
            type="button"
            className="underline"
            disabled={busy}
            onClick={() => {
              setRecoveryLibrary(!recoveryLibrary);
              if (!recoveryLibrary) void load();
            }}
          >
            {agentText(recoveryLibrary ? 'returnDraft' : 'checkLibrary')}
          </button>
        </div>
      )}
      {busy && (
        <p role="status" className="flex items-center gap-2 text-sm text-text-secondary">
          <Loader2 size={16} className="animate-spin" />
          {t('loading')}
        </p>
      )}
    </>
  );
  const editingAgent = editorVisible && (customizing || candidateMode);
  useEditorEscape(editorForm, editingAgent && !busy && !candidateReview.busy && !discardAgent,
    candidateMode ? backFromAgent : cancelEdits);
  const agentForm = draft && catalog && editorVisible ? (
    <>
      <form
        key={lastViewedAgent.current}
        ref={bindEditor}
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (candidateMode) void candidateAction(false);
          else if (savedAgent && pristine && !customizing) startWithAgent(savedAgent);
          else void saveDraft(!customizing, customizing ? undefined : pendingExample);
        }}
        className="agent-configuration-form"
      >
        <fieldset disabled={busy || candidateReview.busy} className="contents">
          <StudioAgentBody editing={Boolean(customizing || candidateMode)}>
                {customizing || candidateMode ? (
                  <div className="space-y-5">
                    <button type="button" className="draft-link"
                      disabled={busy || (candidateMode && (candidateReview.busy || candidateReview.localState === 'saving' || candidateReview.localState === 'error'))}
                      onClick={backFromAgent}>
                      <ArrowLeft size={14} />
                      {hasOriginal && !candidateMode ? agentText('overview') : candidateMode ? agentText('backChat') : copiedFromTeam ? t('backDetails') : agentText('agents')}
                    </button>
                    <h2 ref={detailsHeading} tabIndex={-1} className="text-xl font-semibold outline-none">
                      {agentText('editorHeading')}
                    </h2>
                  </div>
                ) : (
                  <div className="studio-identity">
                    <StudioCover profile={draft} identity={draft.id ?? detailPreset?.profile.id}/>
                    <div className="studio-person-title">
                      <div className="min-w-0 space-y-2">
                        <DialogTitle
                          ref={detailsHeading}
                          tabIndex={-1}
                          className="break-words text-xl font-semibold outline-none"
                        >
                          {draft.name || agentText('createTitle')}
                        </DialogTitle>
                        {Boolean(draft.tags?.length) && (
                          <div className="flex flex-wrap gap-1.5">
                            {draft.tags?.map((tag) => (
                              <span
                                key={tag}
                                className="max-w-full truncate rounded-md bg-background-secondary px-2 py-0.5 text-xs text-text-secondary"
                                title={tag}
                              >
                                {tag}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )}
                {!customizing && (draft.description || detailPreset) && (
                  <p className="text-sm leading-6 text-text-secondary">
                    {draft.description || detailPreset?.description}
                  </p>
                )}
                {feedback}
                {deleteId === draft.id && draft.id && (
                  <div
                    role="alert"
                    className="space-y-3 rounded-lg border border-border-primary p-3 text-sm"
                  >
                    <p>{agentText('deleteHint')}</p>
                    <div className="flex gap-4">
                      <button
                        type="button"
                        onClick={() =>
                          void run(async (current) => {
                            const id = draft.id;
                            await request('delete', { id });
                            window.dispatchEvent(
                              new Event(AppEvents.AGENT_PROFILES_CHANGED)
                            );
                            if (current !== scope.current) return;
                            setProfiles((items) => items.filter((p) => p.id !== id));
                            beginDraft();
                            if (savedAgentId) navigate(returnPath, { replace: true });
                          })
                        }
                      >
                        {agentText('confirmDelete')}
                      </button>
                      <button type="button" onClick={() => setDeleteId(undefined)}>
                        {agentText('cancelDelete')}
                      </button>
                    </div>
                  </div>
                )}
                {!customizing && !candidateMode && (
                  <div className="space-y-6">
                    {starters.length > 0 && (
                      <section className="space-y-3">
                        <h3 className="text-sm font-semibold">
                          {detailPreset ? agentText('starterTitle') : t('examples')}
                        </h3>
                        {needsSave && (
                          <p id="agent-example-hint" role="status" className="text-sm text-text-secondary">
                            {pendingExample
                              ? intl.formatMessage({ id: 'customAgents.exampleSelectedSaveAndApplySavesA', defaultMessage: 'Example selected. “Save and apply” saves a copy even if you later cancel the new task.' })
                              : intl.formatMessage({ id: 'customAgents.chooseAnExampleThenSelectSaveAnd', defaultMessage: 'Choose an example, then select “Save and apply” to save a copy and fill the draft.' })}
                          </p>
                        )}
                        <ul className="agent-detail-starters">
                          {starters.map((example) => (
                            <li key={example}>
                              <button
                                type="button"
                                disabled={
                                  busy ||
                                  (!pristine && (!targetReady || legacy)) ||
                                  saveState?.status === 'unknown'
                                }
                                aria-label={needsSave ? example : agentText('useExample', { example })}
                                aria-describedby={needsSave ? 'agent-example-hint' : undefined}
                                aria-pressed={needsSave ? pendingExample === example : undefined}
                                aria-current={!needsSave && pendingExample === example ? 'true' : undefined}
                                onClick={() => chooseExample(example)}
                              >
                                <span>{example}</span>
                                {pendingExample === example ? (
                                  <Check className="size-4 shrink-0" aria-hidden="true" />
                                ) : (
                                  !needsSave && <ArrowUpRight className="size-4 shrink-0" aria-hidden="true" />
                                )}
                              </button>
                            </li>
                          ))}
                        </ul>
                      </section>
                    )}
                    {Boolean(draft.skills.length) && (
                      <section className="studio-skill-list">
                        <h3>{agentText('supportingSkills')}</h3>
                        <ul>
                          {draft.skills.map(name => <li key={name}>{catalog.skills.find(skill=>skill.name===name)?.title || name}</li>)}
                        </ul>
                      </section>
                    )}
                    <AgentInstructions
                      title={agentText('workingStyle')}
                      prompt={draft.prompt}
                      expandedHeight={expandedHeight}
                      setExpandedHeight={setExpandedHeight}
                    />
                  </div>
                )}
                <div
                  hidden={!customizing && !candidateMode}
                  className="space-y-5"
                  aria-disabled={candidateReview.unknown || undefined}
                >
                  <fieldset disabled={candidateMode && candidateReview.readOnly} className="contents">
                    <ProfileEditorFields
                      identity={draft.id ?? detailPreset?.profile.id}
                      profile={draft}
                      catalog={catalog}
                      publicOnly={candidateMode}
                      menuTarget={editorPortal}
                      instructionsOpen={instructionsOpen}
                      onToggle={setInstructionsOpen}
                      locked={busy || (candidateMode && candidateReview.readOnly)}
                      avatars={sortedAvatars}
                      suggestions={[...profiles.flatMap(profile=>profile.tags??[]),...(catalog.presets??[]).flatMap(preset=>preset.tags)]}
                      onAvatar={value=>typeof value==='string'?update('avatar',value):uploadProfileAvatar(value)}
                      onChange={change=>setDraft(previous=>previous ? mergeAgentProfileChange(previous,change) : previous)}
                    />
                  </fieldset>
                </div>
          </StudioAgentBody>
          <div className={customizing || candidateMode ? "agent-configuration-footer draft-actions" : "agent-configuration-footer"}>
            {draft.id && !customizing && !candidateMode && (
              <DropdownMenu modal={false}>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className={buttonVariants({ variant: 'ghost', size: 'sm', className: 'agent-more-trigger' })}
                    aria-label={t('more', { name: draft.name })}
                  >
                    {t('moreButton')} <ChevronUp className="size-3.5" aria-hidden />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent side="top" align="start">
                  <DropdownMenuItem
                    onSelect={() =>
                      beginDraft({
                        ...structuredClone(draft),
                        id: undefined,
                        revision: undefined,
                        name: copyName(draft.name),
                      })
                    }
                  >
                    {agentText('copyAgent')}
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setDeleteId(draft.id)}>
                    {agentText('deleteNamed', { name: draft.name })}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            {candidateMode &&
              candidateReview.localState &&
              candidateReview.localState !== 'error' && (
                <span role="status" className="mr-auto text-xs text-text-secondary">
                  {agentText(
                    candidateReview.localState === 'saving'
                      ? 'draftPreserving'
                      : 'draftPreserved'
                  )}
                </span>
              )}
            {hasOriginal && !candidateMode && !customizing && needsSave && (
              <span role="status" className="text-xs text-text-secondary">{t('unsaved')}</span>
            )}
            {hasOriginal && !candidateMode ? (
              <button type="button" className={buttonClass} onClick={customizing ? cancelEdits : () => setCustomizing(true)}>
                {customizing ? t('cancel') : needsSave ? t('keepEditing') : t('editItem')}
              </button>
            ) : (
              <button type="button" className={buttonClass} onClick={cancelEdits}>
                {candidateReview.unknown ? agentText('backChat') : t('cancel')}
              </button>
            )}
            {candidateMode ? (
              !candidateReview.terminalUnknown &&
              (!candidateReview.readOnly || candidateReview.unknown) && (
                <>
                  <button
                    type="button"
                    className={buttonClass}
                    disabled={candidateReview.unknown}
                    onClick={() => void candidateAction(true)}
                  >
                    {agentText('continueInChat')}
                  </button>
                  <button type="submit" className="agent-library-apply">
                    {agentText(candidateReview.unknown ? 'draftRetry' : 'saveDraft')}
                  </button>
                </>
              )
            ) : customizing ? (
              <button
                type="submit"
                disabled={pristine || saveState?.status === 'unknown'}
                className={buttonVariants({size:"sm", className:"border"})}
              >
                {agentText(detailPreset && !draft.id ? 'saveAsCopy' : 'saveOnly')}
              </button>
            ) : (
              <button
                type="submit"
                disabled={(!(savedAgent && pristine) && (!targetReady || legacy)) || saveState?.status === 'unknown'}
                className="agent-library-apply"
              >
                {pristine ? (savedAgent ? agentText('applyNow') : applyLabel) : agentText(confirmedDraft ? 'retryApply' : 'saveApply')}
              </button>
            )}
          </div>
        </fieldset>
      </form>
      <ConfirmationModal
        isOpen={discardAgent}
        title={t('discardTitle')}
        message={draft.name || agentText('editorHeading')}
        confirmLabel={t('discard')}
        cancelLabel={t('keepEditing')}
        onCancel={() => {
          setDiscardAgent(false);
          if (!customizing && hasOriginal && !candidateMode) setCustomizing(true);
        }}
        onConfirm={discardEdits}
      />
    </>
  ) : null;
  return (
    <AnimatedPortraits.Provider value>
    <main ref={studio} className="agent-studio h-full overflow-y-auto [scrollbar-gutter:stable] bg-background-primary text-text-primary">
      <div className={teamReview && !editingTeam ? "mx-auto max-w-[52rem] px-4 pt-5 sm:px-8" : "studio-page"}>
        {!teamReview && !editingAgent && (
        <header className="agent-studio-heading">
          <h1>{agentText('title')}</h1>
          <div className="flex flex-wrap gap-2">
            {candidateMode && (
              <button
                className={buttonClass}
                disabled={busy || candidateReview.busy}
                onClick={closeEditor}
              >
                {agentText('checkLibrary')}
              </button>
            )}
            <button
              className={`${buttonClass} agent-back-button`}
              aria-label={agentText(sessionId ? 'backChat' : 'backNewChat')}
              disabled={candidateReview.busy}
              onClick={() => navigate(returnPath)}
            >
              <ArrowLeft size={16} />
              <span>{agentText(sessionId ? 'backChat' : 'backNewChat')}</span>
            </button>
          </div>
        </header>)}
        {!editingTeam && !editorVisible && !candidateMode && (
          <div className="agent-studio-toolbar">
            {!draft && (
              <div
                className="agent-studio-tabs flex gap-1"
                role="group"
                aria-label={agentText('categories')}
              >
                {(['agents', 'teams'] as const).map((value) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={tab === value}
                    className={
                      'px-4 py-2.5 text-sm ' +
                      (tab === value
                        ? 'border-b-2 border-text-primary font-medium'
                        : 'text-text-secondary hover:text-text-primary')
                    }
                    onClick={() => {
                      if (value !== tab && notice === 'savedHint') setNotice(undefined);
                      setTab(value);
                    }}
                  >
                    {value === 'agents' ? agentText('agents') : t('title')}
                    <span aria-hidden="true" className="agent-section-count">
                      {value === 'agents' ? catalog && (profiles.length + (catalog.presets?.length ?? 0)) : teamCount}
                    </span>
                  </button>
                ))}
              </div>
            )}
            {tab === 'agents' && profiles.length > 0 && (
              <button type="button" className="studio-mine" onClick={()=>{
                setClosed(state=>({...state,mine:false}));
                if (!visibleProfiles.length) {
                  setAgentQuery('');
                  setCollapsed(state=>({...state,mine:false}));
                }
                requestAnimationFrame(()=>studio.current?.querySelector<HTMLButtonElement>('#agent-mine-heading button')?.focus());
              }}>
                <FolderOpen size={16}/>{agentText('myAgents')}
              </button>
            )}
            {tab === 'agents' && (
              <div className="agent-library-search flex flex-wrap items-center gap-2.5">
                <label className="relative min-w-0 flex-[1_1_12rem]">
                  <span className="sr-only">{agentText('searchAgents')}</span>
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-text-secondary"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    ref={searchInput}
                    value={agentQuery}
                    onChange={(event) => {
                      setAgentQuery(event.target.value);
                      setFilteredCollapsed({ mine: false, presets: false });
                    }}
                    placeholder={agentText('searchHint')} aria-keyshortcuts="Control+K Meta+K"
                    className={`${fieldClass} pl-9`}
                  />
                  {!agentQuery && <kbd aria-hidden="true">Ctrl K</kbd>}
                </label>
                <button
                  ref={createButton}
                  type="button"
                  className={buttonVariants({ size: 'sm', className: 'agent-create-button' })}
                  disabled={!catalog || busy}
                  onClick={() => createInChat(false)}
                >
                  <Plus className="size-4" />
                  {agentText('createTitle')}
                </button>
              </div>
            )}
          </div>
        )}
        {!editorVisible && feedback}
        {legacy && <p className="text-sm text-text-secondary">{agentText('legacyHint')}</p>}
        {catalog && (!candidateMode || savedTeam) && (
          <div hidden={!savedTeam && tab !== 'teams'}>
            <AgentTeams
              key={sessionId ?? 'new-chat'}
              active={!draft && (Boolean(savedTeam) || tab === 'teams')}
              initialTeamId={savedTeam?.id}
              highlightTeam={highlightTeam}
              onHighlightHandled={setHighlightTeam}
              onCount={setTeamCount}
              onEditingChange={setEditingTeam}
              onDescribe={() => createInChat(true)}
              launching={busy}
              catalog={catalog}
              profiles={[...profiles, ...(catalog.presets ?? []).map((p) => p.profile)]}
              avatars={avatars}
              sessionId={sessionId}
              target={target?.sessionId === sessionId ? target.selection : undefined}
              onSelectionConfirmed={acceptSelection}
              onReturn={savedTeam ? () => navigate(returnPath, {replace:true}) : returnToComposer}
              onSingleUse={startNewTask}
              onCopyRole={(profile) => {
                beginDraft({ ...profile, id: undefined, revision: undefined });
                setCopiedFromTeam(true);
                setTab('agents');
                setNotice('copyScopeHint');
              }}
            />
          </div>
        )}
        {tab !== 'agents' ? null : draft && catalog && !recoveryLibrary ? (
          editingAgent ? (
            <section className="agent-edit-page draft-review studio-edit" aria-label={agentText('editorHeading')}>
              {agentForm}
              <StudioLive value={draft} identity={draft.id ?? detailPreset?.profile.id}>
                    <h4>{t('model')}</h4>
                    <p>{draft.inference?.model?.modelId || t('inheritedModel')}</p>
                    <h4>{agentText('supportingSkills')}</h4>
                    <ul>{draft.skills.map(name=><li key={name}>{catalog.skills.find(skill=>skill.name===name)?.title || name}</li>)}</ul>
              </StudioLive>
            </section>
          ) : (
          <Dialog
            open
            onOpenChange={open => { if (!open) backFromAgent(); }}
          >
            <DialogContent
              style={{ height: expandedHeight }}
              className="agent-configuration-dialog agent-overview-dialog studio-detail"
              onEscapeKeyDown={(event) => {
                // Radix captures Escape before react-select can close its own menu.
                if (
                  event.target instanceof globalThis.Element &&
                  event.target.matches('input[role="combobox"][aria-expanded="true"]')
                )
                  event.preventDefault();
              }}
              onOpenAutoFocus={(e) => {
                e.preventDefault();
                if (busy || draft.name) detailsHeading.current?.focus();
                else
                  editorForm.current
                    ?.querySelector<HTMLElement>(
                      'input[name="agent-name"]'
                    )
                    ?.focus();
              }}
              onCloseAutoFocus={(e) => {
                e.preventDefault();
                const current = scope.current;
                requestAnimationFrame(() => {
                  if (current !== scope.current || editorForm.current) return;
                  // The user may already have focused search while the dialog was closing.
                  if (document.activeElement && document.activeElement !== document.body) return;
                  const card =
                    lastViewedAgent.current &&
                    agentViewButtons.current.get(lastViewedAgent.current);
                  (card || createButton.current || searchInput.current)?.focus();
                });
              }}
            >
              <DialogDescription className="sr-only">
                {agentText(candidateMode ? 'draftEditorHint' : 'saveHint')}
              </DialogDescription>
                {!savedAgentId && (visibleProfiles.length + visiblePresets.length > 1) && (
                  <StudioRail
                    profiles={[...visibleProfiles, ...visiblePresets.map(p=>({...p.profile,description:presetBrief(p,intl.locale)}))]}
                    current={lastViewedAgent.current}
                    disabled={busy || needsSave || Boolean(saveState) || Boolean(deleteId)}
                    onBack={backFromAgent}
                    onView={profile=>{
                      if (lastViewedAgent.current === profile.id) return;
                      const preset = visiblePresets.find(p=>p.profile.id===profile.id);
                      if (preset) viewPreset(preset);
                      else viewSaved(profile);
                      requestAnimationFrame(()=>{
                        editorForm.current?.querySelector('.agent-configuration-body')?.scrollTo?.(0,0);
                        detailsHeading.current?.focus();
                      });
                    }}
                  />
                )}
                {agentForm}
            </DialogContent>
          </Dialog>
          )
        ) : candidateMode ? null : (
          <>
            <StudioTasks
              presets={catalog?.presets ?? []}
              teams={teamPresets}
              expanded={tasksExpanded}
              onToggle={() => {
                setDirectoryHeight(undefined);
                setTasksExpanded(value => !value);
              }}
              onView={viewPreset}
              onTeam={id => {
                setHighlightTeam(id);
                setTab('teams');
              }}
            />
            {!!visibleProfiles.length && (
              <section aria-labelledby="agent-mine-heading" className="space-y-2">
                {groupHeading('mine', agentText('myAgents'), visibleProfiles.length)}
                <div id="agent-mine-cards" hidden={closed.mine}>
                  <div className="agent-library-grid">
                    {visibleProfiles.map((profile) => (
                      <AgentCard
                        key={profile.id}
                        profile={profile}
                        viewRef={(button) => {
                          if (button) agentViewButtons.current.set(profile.id!, button);
                          else agentViewButtons.current.delete(profile.id!);
                        }}
                        description={profile.description || profile.prompt.split(/\n\s*\n/)[0]}
                        tags={profile.tags ?? []}
                      activeTag={matchingTag(profile.tags)}
                        applyLabel={applyLabel}
                        disabled={busy || !targetReady || legacy}
                        onApply={() => void run((current) => applyProfile(profile, current))}
                        onView={() => viewSaved(profile)}
                      />
                    ))}
                  </div>
                </div>
              </section>
            )}
            {!!catalog?.presets?.length && (matchingPresets.length > 0 || categoryId !== 'all') && (
              <section
                aria-labelledby="agent-presets-heading"
                className="studio-directory"
                style={{ minHeight: closed.presets || filtering ? undefined : directoryHeight }}
              >
                <div className="flex items-center gap-1.5">
                  {groupHeading('presets', agentText('templates'), visiblePresets.length)}
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button type="button" className="rounded p-1 text-text-secondary" aria-label={agentText('templatesHint')}>
                        <Info size={15} />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent className="max-w-xs" sideOffset={6}>{agentText('templatesHint')}</TooltipContent>
                  </Tooltip>
                </div>
                <div id="agent-presets-cards" hidden={closed.presets}>
                  <div
                    role="group"
                    aria-label={selectNativeText(intl.locale, 'Template categories', '模板分类', '範本分類')}
                    className="agent-template-categories"
                  >
                    {categories.map(({ id, title, presets }) => (
                      <button
                        key={id}
                        type="button"
                        aria-pressed={categoryId === id}
                        onClick={event => {
                          // Keep the buttons under the pointer when a short result would clamp scrollTop.
                          const root = studio.current;
                          const section = event.currentTarget.closest('section');
                          setDirectoryHeight(root?.scrollTop && section
                            ? Math.max(0, root.getBoundingClientRect().bottom - section.getBoundingClientRect().top)
                            : undefined);
                          setCategoryId(id);
                        }}
                        className="inline-flex min-h-8 items-center gap-1.5 rounded-lg px-3 text-sm"
                      >
                        {title}
                        <span aria-hidden="true" className="text-xs tabular-nums">{presets.length}</span>
                      </button>
                    ))}
                  </div>
                  {!visiblePresets.length && (
                    <p role="status" className="py-6 text-center text-sm text-text-secondary">
                      {agentText('emptySearch')}
                    </p>
                  )}
                  <div className="agent-library-grid">
                    {visiblePresets.map((preset) => (
                      <AgentCard
                        key={preset.key}
                        profile={preset.profile}
                        viewRef={(button) => {
                          if (button) agentViewButtons.current.set(preset.profile.id!, button);
                          else agentViewButtons.current.delete(preset.profile.id!);
                        }}
                        description={presetBrief(preset,intl.locale)}
                        tags={preset.tags}
                      activeTag={matchingTag(preset.tags)}
                        applyLabel={applyLabel}
                        disabled={busy || !targetReady || legacy}
                        onApply={() => void run((current) => applyProfile(preset.profile, current))}
                        onView={() => viewPreset(preset)}
                      />
                    ))}
                  </div>
                </div>
              </section>
            )}
            {!busy && catalog && !profiles.length && !catalog.presets?.length && (
              <div className="rounded-2xl border border-dashed border-border-primary px-6 py-16 text-center">
                <UsersRound className="mx-auto mb-4 text-text-secondary" size={40} />
                <h2 className="text-lg font-medium">{agentText('emptyTitle')}</h2>
                <p className="mt-2 text-sm text-text-secondary">{agentText('emptyHint')}</p>
              </div>
            )}
            {!busy &&
              catalog &&
              Boolean(profiles.length || catalog.presets?.length) &&
              !matchingPresets.length && categoryId === 'all' &&
              !visibleProfiles.length && (
                <p role="status" className="py-12 text-center text-sm text-text-primary/80">
                  {agentText('emptySearch')}
                </p>
              )}
          </>
        )}
      </div>
    </main>
    </AnimatedPortraits.Provider>
  );
}
