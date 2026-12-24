import { useEditorEscape } from './useEditorEscape';
import { AgentInstructions } from './AgentInstructions';
/// <reference lib="es2022.intl" />

import { WorkspacePageTitle } from '../Layout/WorkspacePageTitle';
import { buttonVariants } from '../ui/button';
import { AppEvents } from '../../constants/events';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Bot,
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
  type AgentSelection,
} from './agentApi';

import { ProfileEditorFields, useTopicExamples } from './AgentEditorFields';
import { AgentAvatar, readAvatar } from './AgentAvatar';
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
import { agentStarterKeys, agentStarterMessages } from './agentPresetPresentation';
import { presentPreset, presetExamples } from './presetDisplay';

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
  const [avatars, setAvatars] = useState<string[]>([]);
  const [sourceCatalog, setCatalog] = useState<Catalog>();
  const catalog = sourceCatalog && {
    ...sourceCatalog,
    presets: sourceCatalog.presets?.map(preset => presentPreset(preset, intl)),
  };
  const [draft, setDraft] = useState<Profile>();
  function createInChat(team: boolean) {
    setNextChatAgent(null);
    startNewTask(agentText(team ? 'teamTemplate' : 'agentTemplate'));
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
  function beginDraft(profile?: Profile, originId = profile?.id) {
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
  }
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
  const [collapsed, setCollapsed] = useState({ mine: false, presets: false });
  const [filteredCollapsed, setFilteredCollapsed] = useState({ mine: false, presets: false });
  const [deleteId, setDeleteId] = useState<string>();
  // A confirmation belongs to the view that requested it, including replies still in flight.
  useLayoutEffect(() => {
    navigationIntent.current++;
    setError(previous => previous?.nextTask ? undefined : previous);
    setPendingExample(undefined);
  }, [tab, customizing, deleteId, agentQuery, collapsed, filteredCollapsed]);
  const targetReady = !sessionId || target?.sessionId === sessionId;
  const legacy = Boolean(sessionId && target?.sessionId === sessionId && target.selection.legacy);
  const load = useCallback(async () => {
    const current = scope.current;
    setError(undefined);
    setBusy(true);
    try {
      const [list, available, currentRole] = await Promise.all([
        request<{ profiles: Profile[]; avatars: string[] }>('list'),
        request<Catalog>('catalog'),
        sessionId ? request<{ selection: AgentSelection }>('current', { sessionId }) : null,
      ]);
      if (current !== scope.current) return;
      setProfiles(list.profiles);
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
  });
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
            saved = await saveProfile(profile, current);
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
    <h2 id={`agent-${group}-heading`} className="text-base font-medium">
      <button
        type="button"
        aria-expanded={!closed[group]}
        aria-controls={`agent-${group}-cards`}
        onClick={() => setClosed((current) => ({ ...current, [group]: !current[group] }))}
        className="group flex min-h-9 w-full items-center gap-2 rounded-lg text-left focus-visible:ring-2 focus-visible:ring-text-secondary"
      >
        {title}
        <span className="text-sm font-normal tabular-nums text-text-secondary">{count}</span>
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
  const visiblePresets = (catalog?.presets ?? []).filter((preset) =>
    matches(preset.profile, preset.description, preset.tags)
  );
  const visibleProfiles = profiles.filter((profile) => matches(profile));
  const detailPreset = catalog?.presets?.find((p) => p.profile.id === lastViewedAgent.current);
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
          <div className="agent-configuration-body space-y-4">
            <>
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
                  <div className="flex flex-wrap items-start gap-2 border-b border-border-primary pb-4 pr-9">
                    <div className="flex min-w-0 flex-1 basis-56 items-center gap-4">
                      <AgentAvatar
                        identity={draft.id ?? detailPreset?.profile.id}
                        avatar={draft.avatar}
                        className="size-16 shrink-0 rounded-2xl bg-background-secondary text-4xl"
                      />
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
            </>
          </div>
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
    <main className="agent-studio h-full overflow-y-auto [scrollbar-gutter:stable] bg-background-primary text-text-primary">
      <div className={teamReview || editingAgent ? "mx-auto max-w-[52rem] px-4 pt-5 sm:px-8" : "mx-auto max-w-6xl space-y-4 px-4 py-5 sm:px-8"}>
        {!teamReview && !editingAgent && (
        <header className="flex flex-wrap items-start justify-between gap-3 border-b border-border-primary pb-4">
          <WorkspacePageTitle icon={Bot} description={agentText('description')}>
            {agentText('title')}
          </WorkspacePageTitle>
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
              className={buttonClass}
              disabled={candidateReview.busy}
              onClick={() => navigate(returnPath)}
            >
              <ArrowLeft size={16} />
              {agentText(sessionId ? 'backChat' : 'backNewChat')}
            </button>
          </div>
        </header>)}
        {!editingTeam && !draft && !candidateMode && (
          <div
            className="agent-studio-tabs flex gap-1"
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
              </button>
            ))}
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
            <section className="agent-edit-page draft-review" aria-label={agentText('editorHeading')}>
              {agentForm}
            </section>
          ) : (
          <Dialog
            open
            onOpenChange={open => { if (!open) backFromAgent(); }}
          >
            <DialogContent
              style={{ height: expandedHeight }}
              className="agent-configuration-dialog agent-overview-dialog"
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
              {agentForm}
            </DialogContent>
          </Dialog>
          )
        ) : candidateMode ? null : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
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
                  placeholder={agentText('searchHint')}
                  className={`${fieldClass} pl-9`}
                />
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
            {!!visibleProfiles.length && (
              <section aria-labelledby="agent-mine-heading" className="space-y-2">
                {groupHeading('mine', agentText('myAgents'), visibleProfiles.length)}
                <div id="agent-mine-cards" hidden={closed.mine}>
                  <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,18rem),1fr))] gap-3">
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
                        applyLabel={applyLabel}
                        disabled={busy || !targetReady || legacy}
                        onApply={() => void run((current) => applyProfile(profile, current))}
                        onView={() => {
                          beginDraft(structuredClone(profile));
                          setError(undefined);
                        }}
                      />
                    ))}
                  </div>
                </div>
              </section>
            )}
            {!!visiblePresets.length && (
              <section aria-labelledby="agent-presets-heading" className="space-y-2">
                {groupHeading('presets', agentText('templates'), visiblePresets.length)}
                <div id="agent-presets-cards" hidden={closed.presets}>
                  <p className="mb-3 text-sm text-text-secondary">{agentText('templatesHint')}</p>
                  <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,18rem),1fr))] gap-3">
                    {visiblePresets.map((preset) => (
                      <AgentCard
                        key={preset.key}
                        profile={preset.profile}
                        viewRef={(button) => {
                          if (button) agentViewButtons.current.set(preset.profile.id!, button);
                          else agentViewButtons.current.delete(preset.profile.id!);
                        }}
                        description={preset.description}
                        tags={preset.tags}
                        applyLabel={applyLabel}
                        disabled={busy || !targetReady || legacy}
                        onApply={() => void run((current) => applyProfile(preset.profile, current))}
                        onView={() => {
                          beginDraft(
                            {
                              ...structuredClone(preset.profile),
                              description: preset.description.slice(0, 180),
                              tags: [...preset.tags],
                              id: undefined,
                              revision: undefined,
                            },
                            preset.profile.id
                          );
                          setNotice(undefined);
                          setError(undefined);
                        }}
                      />
                    ))}
                  </div>
                </div>
              </section>
            )}
            {!busy && catalog && !profiles.length && !catalog.presets?.length && (
              <div className="rounded-2xl border border-dashed border-border-primary px-6 py-16 text-center">
                <Bot className="mx-auto mb-4 text-text-secondary" size={40} />
                <h2 className="text-lg font-medium">{agentText('emptyTitle')}</h2>
                <p className="mt-2 text-sm text-text-secondary">{agentText('emptyHint')}</p>
              </div>
            )}
            {!busy &&
              catalog &&
              Boolean(profiles.length || catalog.presets?.length) &&
              !visiblePresets.length &&
              !visibleProfiles.length && (
                <p role="status" className="py-12 text-center text-sm text-text-primary/80">
                  {agentText('emptySearch')}
                </p>
              )}
          </>
        )}
      </div>
    </main>
  );
}
