/// <reference lib="es2022.intl" />

import { WorkspacePageTitle } from '../Layout/WorkspacePageTitle';
import { buttonVariants } from '../ui/button';
import { AppEvents } from '../../constants/events';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useInitialPermissionPreset } from '../SessionPermissionSummary';
import { inspectLaunchWorkspace } from '../../codepro/inspectLaunchWorkspace';
import { startCodeProSession } from '../../codepro/startCodeProSession';
import { createSession } from '../../sessions';
import { chooseOrdinaryWorkingDir, getInitialWorkingDir } from '../../utils/workingDir';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Bot,
  Tags,
  Plus,
  ArrowLeft,
  MessageSquare,
  Check,
  Loader2,
  ImagePlus,
  Search,
  MoreHorizontal,
  ChevronDown,
  ArrowUpRight,
  Settings2,
} from 'lucide-react';
import { Dialog, DialogTrigger, DialogContent, DialogDescription, DialogTitle } from '../ui/dialog';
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

import { AgentProfilePreview } from './AgentProfilePreview';
import { AgentAvatarPicker, agentAvatarMessages } from './AgentAvatarPicker';
import { AgentAvatar, readAvatar } from './AgentAvatar';
import { AgentConfigurationFields, mergeAgentProfileChange } from './AgentConfigurationFields';
import { AgentTeams } from './AgentTeams';
import { NewTaskOffer, type PendingSelection } from './NewTaskOffer';
import { AgentCard } from './AgentCard';
import { AgentTagsInput } from './AgentTagsInput';
import { draftReference } from './agentDraftReview';
import { useAgentDraftReview } from './useAgentDraftReview';
import { useTeamText } from './teamMessages';
import { useAgentText } from './agentMessages';
import { notifyAgentSelectionReceipt } from './agentSelectionReceipt';
import { AcpTransportError } from '../../acp/createWebSocketStream';
import { useIntl } from '../../i18n';
import { selectNativeText } from '../../utils/nativeLocalization';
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
const blank = (): Profile => ({
  name: '',
  avatar: 'app-logo',
  prompt: '',
  skills: [],
  tools: [],
  mcpServers: [],
  capabilities: 'inherit',
});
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
  const avatarInput = useRef<HTMLInputElement>(null);
  const createButton = useRef<HTMLButtonElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const agentViewButtons = useRef(new Map<string, HTMLButtonElement>());
  const lastViewedAgent = useRef<string | undefined>(undefined);
  const editorForm = useRef<globalThis.HTMLFormElement>(null);
  const detailsHeading = useRef<globalThis.HTMLHeadingElement>(null);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [tab, setTab] = useState<'agents' | 'teams'>('agents');
  const [avatars, setAvatars] = useState<string[]>([]);
  const [avatarPickerOpen, setAvatarPickerOpen] = useState(false);
  const [sourceCatalog, setCatalog] = useState<Catalog>();
  const catalog = sourceCatalog && {
    ...sourceCatalog,
    presets: sourceCatalog.presets?.map(preset => presentPreset(preset, intl.locale)),
  };
  const [draft, setDraft] = useState<Profile | undefined>(() =>
    (location.state as ViewOptions | null)?.section === 'create' ? blank() : undefined
  );
  const [creationMode, setCreationMode] = useState<'text' | 'manual' | null>(draft ? 'text' : null);
  const [description, setDescription] = useState('');
  const [previewOpen, setPreviewOpen] = useState(false);
  const [template, setTemplate] = useState(true);
  const [role, setRole] = useState('');
  const [specialty, setSpecialty] = useState('');
  const textCreation = creationMode === 'text' && !candidateReference;
  function openCreation() {
    beginDraft(blank());
    setCreationMode('text');
    setNotice(undefined);
    setError(undefined);
  }
  const [initialPermissionPreset] = useInitialPermissionPreset();
  const launching = useRef(false);
  const requestText = [
    template && role.trim() && agentText('templateRole') + ' · ' + role.trim(),
    template && specialty.trim() && agentText('specialty') + ' · ' + specialty.trim(),
    description.trim(),
  ].filter(Boolean).join('\n');

  async function describeInChat() {
    if (!requestText || launching.current || busy) return;
    launching.current = true;
    let dispatched = false;
    try {
      await run(async (current) => {
        if (!(await window.electron.requestNetworkAccess()) || current !== scope.current) return;
        const workspaceMode = getWorkspaceModeFromPath(location.pathname);
        const initialMessage = { msg: agentText('createChatPrompt') + requestText, images: [] };
        // Launch separately so the home composer's text, files and pending role stay intact.
        const options = { initialPermissionPreset, skipNextChatAgent: true };
        let session;
        if (workspaceMode === 'codepro') {
          const candidates = await inspectLaunchWorkspace();
          if (current !== scope.current) return;
          ({ session } = await startCodeProSession({
            ...options,
            candidate: candidates.find((item) => item.source === 'selected') ?? candidates[0],
            workspaceOrigin: 'default',
            initialMessage,
            allExtensions: [],
          }));
        } else {
          const directory = await chooseOrdinaryWorkingDir(getInitialWorkingDir());
          if (!directory || current !== scope.current) return;
          session = await createSession(directory, { ...options, workspaceMode });
        }
        if (current !== scope.current) return;
        dispatched = true;
        window.dispatchEvent(new CustomEvent(AppEvents.SESSION_CREATED, { detail: { session } }));
        window.dispatchEvent(new CustomEvent(AppEvents.ADD_ACTIVE_SESSION, {
          detail: { sessionId: session.id, initialMessage, workspaceMode },
        }));
        navigate(withWorkspaceMode(
          '/pair?resumeSessionId=' + encodeURIComponent(session.id), workspaceMode
        ));
      });
    } finally {
      if (!dispatched) launching.current = false;
    }
  }
  const [saveState, setSaveState] = useState<
    { status: 'unknown' } | { status: 'confirmed'; profile: Profile }
  >();
  const confirmedDraft = saveState?.status === 'confirmed' &&
    JSON.stringify(draft) === JSON.stringify(saveState.profile) ? saveState.profile : undefined;
  const [pendingExample, setPendingExample] = useState<string>();
  const saving = useRef(false);
  const draftBaseline = useRef<Profile | undefined>(undefined);
  const [basicOpen, setBasicOpen] = useState(Boolean(draft && !draft.name));
  const [instructionsOpen, setInstructionsOpen] = useState(Boolean(draft && !draft.prompt));
  const [customizing, setCustomizing] = useState(Boolean(draft));
  const [fullInstructions, setFullInstructions] = useState(false);
  const [recoveryLibrary, setRecoveryLibrary] = useState(false);
  function beginDraft(profile?: Profile, originId = profile?.id) {
    navigationIntent.current++;
    setError(previous => previous?.nextTask ? undefined : previous);
    setPendingExample(undefined);
    setAvatarPickerOpen(false);
    setCreationMode(null);
    setDescription('');
    setPreviewOpen(false);
    setTemplate(true);
    setRole('');
    setSpecialty('');
    if (profile) lastViewedAgent.current = originId;
    draftBaseline.current = profile ? structuredClone(profile) : undefined;
    setBasicOpen(Boolean(profile && (!originId || !profile.name)));
    setInstructionsOpen(Boolean(profile && !profile.prompt));
    setCustomizing(Boolean(profile && !originId));
    setFullInstructions(false);
    setDraft(profile);
    setSaveState(undefined);
    setRecoveryLibrary(false);
    setDeleteId(undefined);
  }
  const editorVisible = Boolean(draft && catalog && tab === 'agents' && !recoveryLibrary);
  useLayoutEffect(() => {
    if (editorVisible) {
      if (draft?.name) detailsHeading.current?.focus();
      else
        editorForm.current
          ?.querySelector<HTMLInputElement>('[name="agent-description"], input[name="agent-name"]')
          ?.focus();
    }
    // Focus once when the detail opens, not while the user is typing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editorVisible]);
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
  const visibleAvatars = sortedAvatars.slice(0, 6);
  const avatarChoices =
    draft && !visibleAvatars.includes(draft.avatar)
      ? [...visibleAvatars, draft.avatar]
      : visibleAvatars;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{
    message?: string;
    operation: 'load' | 'action';
    nextTask?: PendingSelection;
  }>();
  const [notice, setNotice] = useState<'savedHint' | 'savedNotApplied' | 'copyScopeHint'>();
  const [agentQuery, setAgentQuery] = useState('');
  const [tagFilter, setTagFilter] = useState('');
  const [collapsed, setCollapsed] = useState({ mine: false, presets: false });
  const [filteredCollapsed, setFilteredCollapsed] = useState({ mine: false, presets: false });
  const [deleteId, setDeleteId] = useState<string>();
  // A confirmation belongs to the view that requested it, including replies still in flight.
  useLayoutEffect(() => {
    navigationIntent.current++;
    setError(previous => previous?.nextTask ? undefined : previous);
    setPendingExample(undefined);
  }, [tab, customizing, deleteId, agentQuery, tagFilter, collapsed, filteredCollapsed]);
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
      setBasicOpen(true);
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
  const candidateMode = Boolean(candidateReference);
  async function closeEditor() {
    if (busy || candidateReview.busy) return;
    if (candidateMode && !(await candidateReview.cancel())) return;
    beginDraft();
    if (candidateMode) navigate(returnPath, { replace: true });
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
        setError({ message: e instanceof Error ? e.message : undefined, operation: 'action' });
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
    } else if (!matchingAgentDraft('agent', profile)) setNextChatAgent(profile.id);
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
            saved = await saveProfile(draft, current);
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
          beginDraft();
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
  function copyName(name: string) {
    // Leave room for the translated affix without splitting an emoji or combining mark.
    const budget = 80 - agentText('copyName', { name: '' }).length;
    let prefix = '';
    for (const { segment } of nameSegments.segment(name)) {
      if (prefix.length + segment.length > budget) break;
      prefix += segment;
    }
    return agentText('copyName', { name: prefix });
  }
  const tags = [...new Set([
    ...profiles.flatMap((profile) => profile.tags ?? []),
    ...(catalog?.presets ?? []).flatMap((preset) => preset.tags),
  ])].sort((a, b) => a.localeCompare(b));
  const activeTag = tags.includes(tagFilter) ? tagFilter : '';
  const filtering = Boolean(agentQuery.trim() || activeTag);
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
    (!activeTag || labels.includes(activeTag)) &&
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
  function chooseExample(example: string) {
    if (!needsSave) {
      void saveDraft(true, example);
      return;
    }
    // Browsing examples cannot create a copy. Only the explicit form submission may save edits.
    if (validateDraft()) setPendingExample(previous => previous === example ? undefined : example);
  }
  const starters = detailPreset
    ? [
        ...presetExamples(detailPreset.key, intl.locale),
        ...(agentStarterKeys[detailPreset.key] ?? []).map(key => intl.formatMessage(agentStarterMessages[key])),
      ]
    : [];
  function validateDraft() {
    const invalid = editorForm.current?.querySelector<HTMLInputElement | HTMLTextAreaElement>(
      'input:invalid, textarea:invalid'
    );
    if (!invalid) return true;
    setCustomizing(true);
    if (invalid.name === 'agent-name') setBasicOpen(true);
    else setInstructionsOpen(true);
    requestAnimationFrame(() => {
      invalid.focus();
      invalid.reportValidity();
    });
    return false;
  }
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
      {candidateReview.review && candidateReview.review.draft.status !== 'pending' && (
        <p role="status">
          {agentText(
            candidateReview.review.draft.status === 'applied' ? 'draftApplied' : 'draftDiscarded'
          )}
        </p>
      )}
      {candidateReview.review && candidateReview.review.draft.teams.length > 0 && (
        <p role="status">{agentText('draftTeamReadOnly')}</p>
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
  return (
    <main className="agent-studio h-full overflow-y-auto [scrollbar-gutter:stable] bg-background-primary text-text-primary">
      <div className="mx-auto max-w-6xl space-y-4 px-4 py-5 sm:px-8">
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
            {tab === 'agents' && !draft && !candidateMode && (
              <button
                ref={createButton}
                className="agent-library-apply inline-flex items-center gap-2"
                disabled={!catalog || busy}
                onClick={openCreation}
              >
                <Plus size={16} />
                {agentText('createAgent')}
              </button>
            )}
          </div>
        </header>
        {!draft && !candidateMode && (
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
                onClick={() => setTab(value)}
              >
                {value === 'agents' ? agentText('agents') : t('title')}
              </button>
            ))}
          </div>
        )}
        {!editorVisible && feedback}
        {legacy && <p className="text-sm text-text-secondary">{agentText('legacyHint')}</p>}
        {catalog && !candidateMode && (
          <div hidden={tab !== 'teams'}>
            <AgentTeams
              key={sessionId ?? 'new-chat'}
              active={tab === 'teams'}
              catalog={catalog}
              profiles={[...profiles, ...(catalog.presets ?? []).map((p) => p.profile)]}
              avatars={avatars}
              sessionId={sessionId}
              target={target?.sessionId === sessionId ? target.selection : undefined}
              onSelectionConfirmed={acceptSelection}
              onReturn={returnToComposer}
              onSingleUse={startNewTask}
              onCopyRole={(profile) => {
                beginDraft({ ...profile, id: undefined, revision: undefined });
                setTab('agents');
                setNotice('copyScopeHint');
              }}
            />
          </div>
        )}
        {tab !== 'agents' ? null : draft && catalog && !recoveryLibrary ? (
          <Dialog
            open
            onOpenChange={(open) => {
              if (!open && !busy) {
                if (candidateMode) {
                  if (
                    !candidateReview.busy &&
                    candidateReview.localState !== 'saving' &&
                    candidateReview.localState !== 'error'
                  )
                    navigate(returnPath, { replace: true });
                } else if (saveState?.status === 'unknown') setRecoveryLibrary(true);
                else beginDraft();
              }
            }}
          >
            <DialogContent
              className={
                textCreation
                  ? 'agent-configuration-dialog agent-description-dialog'
                  : !customizing && !candidateMode
                    ? 'agent-configuration-dialog agent-overview-dialog'
                    : 'agent-configuration-dialog'
              }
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
                      '[name="agent-description"], input[name="agent-name"]'
                    )
                    ?.focus();
              }}
              onCloseAutoFocus={(e) => {
                e.preventDefault();
                const current = scope.current;
                requestAnimationFrame(() => {
                  if (current !== scope.current) return;
                  const card =
                    lastViewedAgent.current &&
                    agentViewButtons.current.get(lastViewedAgent.current);
                  (card || createButton.current || searchInput.current)?.focus();
                });
              }}
            >
              {creationMode && (
                <DialogTitle className="agent-configuration-header">
                  {agentText('createTitle')}
                </DialogTitle>
              )}
              <DialogDescription className="sr-only">
                {agentText(candidateMode ? 'draftEditorHint' : 'saveHint')}
              </DialogDescription>
              <form
                ref={editorForm}
                noValidate
                onSubmit={(e) => {
                  e.preventDefault();
                  if (textCreation) void describeInChat();
                  else if (candidateMode) void candidateAction(false);
                  else void saveDraft(!customizing, customizing ? undefined : pendingExample);
                }}
                className="agent-configuration-form"
              >
                <fieldset disabled={busy || candidateReview.busy} className="contents">
                  <div className="agent-configuration-body space-y-4">
                    {creationMode && !candidateMode && (
                      <div
                        role="group"
                        aria-label={agentText('createTitle')}
                        className="inline-flex rounded-xl bg-background-secondary p-1"
                      >
                        {(['text', 'manual'] as const).map((mode) => (
                          <button
                            key={mode}
                            type="button"
                            aria-pressed={mode === creationMode}
                            disabled={saveState?.status === 'unknown'}
                            className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-text-secondary hover:text-text-primary aria-pressed:bg-background-primary aria-pressed:text-text-primary aria-pressed:shadow-sm"
                            onClick={() => setCreationMode(mode)}
                          >
                            {mode === 'text' ? (
                              <MessageSquare size={16} />
                            ) : (
                              <Settings2 size={16} />
                            )}
                            {agentText(mode === 'text' ? 'createThroughChat' : 'manualSetup')}
                          </button>
                        ))}
                      </div>
                    )}
                    {textCreation ? (
                      <div className="space-y-3">
                        <button
                          type="button"
                          aria-expanded={template}
                          onClick={() => setTemplate(!template)}
                          className="-ml-2 flex items-center gap-2 rounded-lg px-2 py-1 text-sm font-medium hover:bg-background-secondary"
                        >
                          {agentText('useForm')}{' '}
                          <ChevronDown
                            aria-hidden="true"
                            className={`size-4 transition-transform motion-reduce:transition-none ${template ? 'rotate-180' : ''}`}
                          />
                        </button>
                        {template && (
                          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,12rem),1fr))] gap-3">
                            <label className="space-y-2 text-sm font-medium">
                              <span>{agentText('templateRole')}</span>
                              <input
                                className={fieldClass}
                                maxLength={80}
                                value={role}
                                onChange={(e) => setRole(e.target.value)}
                                placeholder={agentText('roleExample')}
                              />
                            </label>
                            <label className="space-y-2 text-sm font-medium">
                              <span>{agentText('specialty')}</span>
                              <input
                                className={fieldClass}
                                maxLength={180}
                                value={specialty}
                                onChange={(e) => setSpecialty(e.target.value)}
                                placeholder={agentText('specialtyExample')}
                              />
                            </label>
                          </div>
                        )}
                        <label htmlFor="agent-description" className="block text-sm font-medium">
                          {agentText('descriptionLabel')}
                        </label>
                        <textarea
                          id="agent-description"
                          name="agent-description"
                          rows={5}
                          value={description}
                          onChange={(event) => setDescription(event.target.value)}
                          placeholder={agentText('descriptionExample')}
                          className="block w-full resize-y rounded-xl border border-border-primary p-3 text-sm leading-6 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-200/50"
                        />
                        <p className="text-sm leading-6 text-text-secondary">
                          {agentText('descriptionHelp')}
                        </p>
                        {error && <p role="alert" className="text-sm text-red-600">{agentText('actionFailed')}</p>}
                      </div>
                    ) : (
                      <>
                        {!creationMode && (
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
                            {hasOriginal && !candidateMode && (
                              <button
                                type="button"
                                className={buttonClass}
                                onClick={() => {
                                  setCustomizing(!customizing);
                                  if (!customizing) setBasicOpen(true);
                                }}
                              >
                                <Settings2 className="size-4" />
                                {agentText(customizing ? 'overview' : 'customize')}
                              </button>
                            )}
                            {draft.id && !candidateMode && (
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <button
                                    type="button"
                                    className={buttonVariants({ variant: 'ghost', size: 'sm' })}
                                    aria-label={t('more', { name: draft.name })}
                                  >
                                    <MoreHorizontal className="size-4" />
                                  </button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end">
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
                                  {agentText('starterTitle')}
                                </h3>
                                {needsSave && (
                                  <p id="agent-example-hint" role="status" className="text-sm text-text-secondary">
                                    {pendingExample
                                      ? selectNativeText(intl.locale,
                                          'Example selected. “Save and apply” saves a copy even if you later cancel the new task.',
                                          '已选示例。点击「保存并应用」会保存副本，即使之后取消新任务，副本也会保留。',
                                          '已選取範例。點選「儲存並套用」會儲存副本，即使之後取消新任務，副本也會保留。')
                                      : selectNativeText(intl.locale,
                                          'Choose an example, then select “Save and apply” to save a copy and fill the draft.',
                                          '选择示例后，点击「保存并应用」才会保存副本并填入草稿。',
                                          '選取範例後，點選「儲存並套用」才會儲存副本並填入草稿。')}
                                  </p>
                                )}
                                <ul className="agent-detail-starters">
                                  {starters.map((example) => (
                                    <li key={example}>
                                      <button
                                        type="button"
                                        disabled={
                                          busy ||
                                          !targetReady ||
                                          legacy ||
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
                            <section className="space-y-3">
                              <h3 className="text-sm font-semibold">{agentText('workingStyle')}</h3>
                              <p
                                className={`agent-detail-instructions ${fullInstructions || draft.prompt.length <= 240 ? '' : 'line-clamp-6'}`}
                              >
                                {draft.prompt}
                              </p>
                              {draft.prompt.length > 240 && (
                                <button
                                  type="button"
                                  className="mx-auto flex items-center justify-center gap-1.5 rounded-md px-3 py-2 text-sm font-medium text-text-secondary hover:bg-background-secondary hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-primary"
                                  aria-expanded={fullInstructions}
                                  onClick={() => setFullInstructions(!fullInstructions)}
                                >
                                  {agentText(
                                    fullInstructions ? 'lessInstructions' : 'moreInstructions'
                                  )}
                                  <ChevronDown
                                    className={`size-3.5 transition-transform duration-200 motion-reduce:transition-none ${fullInstructions ? 'rotate-180' : ''}`}
                                    aria-hidden="true"
                                  />
                                </button>
                              )}
                            </section>
                            <p className="text-xs leading-5 text-text-secondary">
                              {agentText('capabilityHint')}
                            </p>
                          </div>
                        )}
                        <div
                          hidden={!customizing && !candidateMode}
                          className="space-y-5"
                          aria-disabled={candidateReview.unknown || undefined}
                        >
                          <details
                            open={previewOpen}
                            onToggle={(e) => setPreviewOpen(e.currentTarget.open)}
                            className="codepro-disclosure rounded-xl border border-border-primary px-4"
                          >
                            <summary className="agent-config-row">
                              <span>{agentText('profilePreview')}</span>
                              <ChevronDown className="size-4" aria-hidden="true" />
                            </summary>
                            <div className="pb-4">
                              {previewOpen && <AgentProfilePreview profile={draft} />}
                            </div>
                          </details>
                          <fieldset disabled={candidateReview.readOnly} className="contents">
                            <div className="agent-config-group">
                              <details
                                className="codepro-disclosure"
                                open={basicOpen}
                                onToggle={(e) => setBasicOpen(e.currentTarget.open)}
                              >
                                <summary className="agent-config-row">
                                  <span>{agentText('basicInfo')}</span>
                                  <span className="agent-config-value" />
                                  <ChevronDown
                                    className="size-4 shrink-0 text-text-secondary"
                                    aria-hidden="true"
                                  />
                                </summary>
                                <div className="agent-config-body space-y-4">
                                  <details className="codepro-disclosure">
                                    <summary className="flex cursor-pointer items-center gap-3 text-sm">
                                      <AgentAvatar identity={draft.id} avatar={draft.avatar} className="size-10" />
                                      {t('avatar')}
                                      <ChevronDown
                                        className="ml-auto size-4 text-text-secondary"
                                        aria-hidden="true"
                                      />
                                    </summary>
                                    <div className="mt-3">
                                      <p className="mb-2 text-sm font-medium">{t('avatar')}</p>
                                      <div
                                        id="custom-agent-avatars"
                                        className="flex flex-wrap gap-2"
                                        role="group"
                                        aria-label={t('avatar')}
                                      >
                                        {avatarChoices.map((avatar) => (
                                          <button
                                            key={avatar}
                                            type="button"
                                            aria-label={agentText('avatarLabel', {
                                              name:
                                                avatar === 'app-logo'
                                                  ? agentText('appLogo')
                                                  : avatar.startsWith('data:')
                                                    ? agentText('customImage')
                                                    : avatar,
                                            })}
                                            aria-pressed={draft.avatar === avatar}
                                            onClick={() => update('avatar', avatar)}
                                            className={
                                              'flex size-14 items-center justify-center rounded-xl border text-2xl ' +
                                              (draft.avatar === avatar
                                                ? 'border-text-primary bg-background-secondary'
                                                : 'border-border-primary')
                                            }
                                          >
                                            <AgentAvatar avatar={avatar} />
                                          </button>
                                        ))}
                                        <button
                                          type="button"
                                          aria-label={t('uploadAvatar')}
                                          className="flex h-14 items-center justify-center gap-2 rounded-xl border border-dashed border-border-primary px-3 text-sm text-text-secondary hover:bg-background-secondary"
                                          onClick={() => avatarInput.current?.click()}
                                        >
                                          <ImagePlus size={20} />
                                          {t('uploadAvatar')}
                                        </button>
                                        <input
                                          ref={avatarInput}
                                          type="file"
                                          aria-label={t('avatarFile')}
                                          className="hidden"
                                          accept="image/png,image/jpeg,image/webp"
                                          onChange={(event) => {
                                            const file = event.target.files?.[0];
                                            event.target.value = '';
                                            if (file) uploadProfileAvatar(file);
                                          }}
                                        />
                                      </div>
                                      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
                                        <Dialog open={avatarPickerOpen} onOpenChange={setAvatarPickerOpen}>
                                          <DialogTrigger
                                            type="button"
                                            className="rounded-lg border border-border-primary px-3 py-2 text-sm hover:bg-background-secondary"
                                          >
                                            {intl.formatMessage(agentAvatarMessages.title)}
                                          </DialogTrigger>
                                          {avatarPickerOpen && (
                                            <AgentAvatarPicker
                                              value={draft.avatar}
                                              avatars={sortedAvatars}
                                              onChange={(avatar) => update('avatar', avatar)}
                                              onUpload={uploadProfileAvatar}
                                              onClose={() => setAvatarPickerOpen(false)}
                                            />
                                          )}
                                        </Dialog>
                                        <p className="text-xs text-text-secondary">
                                          {agentText('avatarHint')}
                                        </p>
                                      </div>
                                    </div>
                                  </details>
                                  <label className="block space-y-2 text-sm">
                                    {agentText('name')}
                                    <input
                                      name="agent-name"
                                      required
                                      maxLength={80}
                                      className={fieldClass}
                                      value={draft.name}
                                      onChange={(e) => update('name', e.target.value)}
                                      placeholder={agentText('nameHint')}
                                    />
                                  </label>
                                  <label className="block space-y-2 text-sm">
                                    <span>{agentText('abilitySummary')}</span>
                                    <textarea
                                      className={fieldClass + ' resize-y'}
                                      rows={2}
                                      maxLength={180}
                                      value={draft.description ?? ''}
                                      onChange={(e) => update('description', e.target.value)}
                                      placeholder={agentText('abilityHint')}
                                    />
                                  </label>
                                  <AgentTagsInput
                                    value={draft.tags ?? []}
                                    disabled={busy}
                                    suggestions={[
                                      ...profiles.flatMap((profile) => profile.tags ?? []),
                                      ...(catalog.presets ?? []).flatMap((preset) => preset.tags),
                                    ]}
                                    onChange={(tags) => update('tags', tags)}
                                  />
                                </div>
                              </details>
                              <details
                                className="codepro-disclosure"
                                open={instructionsOpen}
                                onToggle={(e) => setInstructionsOpen(e.currentTarget.open)}
                              >
                                <summary className="agent-config-row">
                                  <span>{agentText('personaPrompt')}</span>
                                  <span className="agent-config-value" />
                                  <ChevronDown
                                    className="size-4 shrink-0 text-text-secondary"
                                    aria-hidden="true"
                                  />
                                </summary>
                                <div className="agent-config-body">
                                  <label className="block space-y-2 text-sm">
                                    <span className="sr-only">{agentText('personaPrompt')}</span>
                                    <textarea
                                      required
                                      maxLength={32000}
                                      rows={6}
                                      className={fieldClass}
                                      value={draft.prompt}
                                      onChange={(e) => update('prompt', e.target.value)}
                                      placeholder={agentText('promptHint')}
                                    />
                                  </label>
                                </div>
                              </details>
                              <AgentConfigurationFields
                                embedded
                                profile={draft}
                                catalog={catalog}
                                publicOnly={candidateMode}
                                onChange={(change) =>
                                  setDraft((previous) =>
                                    previous ? mergeAgentProfileChange(previous, change) : previous
                                  )
                                }
                              />
                            </div>
                          </fieldset>
                        </div>
                      </>
                    )}
                  </div>
                  <div className="agent-configuration-footer">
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
                    <button type="button" className={buttonClass} onClick={closeEditor}>
                      {candidateReview.unknown ? agentText('backChat') : t('cancel')}
                    </button>
                    {textCreation ? (
                      <button
                        type="submit"
                        disabled={!requestText || busy}
                        className="agent-library-apply inline-flex items-center gap-2"
                      >
                        {busy && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
                        {agentText('generateDraft')}
                      </button>
                    ) : candidateMode ? (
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
                        className="agent-library-apply border"
                      >
                        {agentText('saveOnly')}
                      </button>
                    ) : (
                      <button
                        type="submit"
                        disabled={!targetReady || legacy || saveState?.status === 'unknown'}
                        className="agent-library-apply"
                      >
                        {pristine ? applyLabel : agentText(confirmedDraft ? 'retryApply' : 'saveApply')}
                      </button>
                    )}
                  </div>
                </fieldset>
              </form>
            </DialogContent>
          </Dialog>
        ) : candidateMode ? null : (
          <>
            <div className="flex items-stretch gap-2">
              <label className="relative block min-w-0 flex-1">
                <span className="sr-only">{agentText('searchAgents')}</span>
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-text-primary/80"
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
              {tags.length > 0 && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      className={`flex max-w-[42%] items-center gap-2 rounded-lg border px-3 text-sm hover:bg-background-secondary ${activeTag ? 'agent-library-apply' : 'border-border-primary'}`}
                    >
                      <Tags aria-hidden="true" className="size-4 shrink-0" />
                      <span className="truncate">{activeTag || agentText('tagsLabel')}</span>
                      <ChevronDown aria-hidden="true" className="size-4 shrink-0" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="max-h-72 min-w-44 overflow-y-auto">
                    {activeTag && (
                      <DropdownMenuItem onSelect={() => {
                        setTagFilter('');
                        setFilteredCollapsed({ mine: false, presets: false });
                      }}>
                        {agentText('clear')}
                      </DropdownMenuItem>
                    )}
                    {tags.map((tag) => (
                      <DropdownMenuItem
                        key={tag}
                        onSelect={() => {
                          setTagFilter(tag === activeTag ? '' : tag);
                          setFilteredCollapsed({ mine: false, presets: false });
                        }}
                      >
                        {tag}
                        {tag === activeTag && <Check className="ml-auto size-4" aria-hidden="true" />}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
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
                        activeTag={activeTag}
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
                        activeTag={activeTag}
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
