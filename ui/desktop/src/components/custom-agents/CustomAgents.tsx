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
  ImagePlus,
  Search,
  MoreHorizontal,
  ChevronDown,
  ArrowUpRight,
  Settings2,
} from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import { setNextChatAgent } from '../../utils/nextChatAgent';
import {
  getWorkspaceModeFromPath,
  withWorkspaceMode,
  type ViewOptions,
} from '../../utils/navigationUtils';
import {
  agentRequest as request,
  type AgentProfile as Profile,
  type AgentPreset,
  type AgentSelection,
} from './agentApi';

import { AgentAvatar, readAvatar } from './AgentAvatar';
import { AgentConfigurationFields, mergeAgentProfileChange } from './AgentConfigurationFields';
import { AgentTeams } from './AgentTeams';
import { AgentCard } from './AgentCard';
import { AgentTagsInput } from './AgentTagsInput';
import { useTeamText } from './teamMessages';
import { useAgentText } from './agentMessages';
import { notifyAgentSelectionReceipt } from './agentSelectionReceipt';
import { AcpTransportError } from '../../acp/createWebSocketStream';
import { useIntl } from '../../i18n';
import { agentStarterKeys, agentStarterMessages } from './agentPresetPresentation';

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
const fieldClass =
  'w-full rounded-lg border border-border-primary bg-background-primary px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-text-secondary';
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
  const [showAllAvatars, setShowAllAvatars] = useState(false);
  const [catalog, setCatalog] = useState<Catalog>();
  const [draft, setDraft] = useState<Profile | undefined>(() =>
    (location.state as ViewOptions | null)?.section === 'create' ? blank() : undefined
  );
  const [saveState, setSaveState] = useState<
    { status: 'unknown' } | { status: 'confirmed'; profile: Profile }
  >();
  const saving = useRef(false);
  const draftBaseline = useRef<Profile | undefined>(undefined);
  const [basicOpen, setBasicOpen] = useState(Boolean(draft && !draft.name));
  const [instructionsOpen, setInstructionsOpen] = useState(Boolean(draft && !draft.prompt));
  const [customizing, setCustomizing] = useState(Boolean(draft));
  const [fullInstructions, setFullInstructions] = useState(false);
  const [recoveryLibrary, setRecoveryLibrary] = useState(false);
  function beginDraft(profile?: Profile, originId = profile?.id) {
    navigationIntent.current++;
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
      else editorForm.current?.querySelector<HTMLInputElement>('input[name="agent-name"]')?.focus();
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
  const visibleAvatars = showAllAvatars ? avatars : avatars.slice(0, 10);
  const avatarChoices =
    draft && !visibleAvatars.includes(draft.avatar)
      ? [...visibleAvatars, draft.avatar]
      : visibleAvatars;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message?: string; operation: 'load' | 'action' }>();
  const [notice, setNotice] = useState<'savedHint' | 'savedNotApplied' | 'copyScopeHint'>();
  const [agentQuery, setAgentQuery] = useState('');
  const [deleteId, setDeleteId] = useState<string>();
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
  async function applyProfile(profile: Profile, current: number, example?: string) {
    if (!profile.id || current !== scope.current) return;
    const intent = navigationIntent.current;
    if (sessionId) {
      if (target?.sessionId !== sessionId) throw Error(agentText('noTarget'));
      // A previous select may have committed even when its reply was lost.
      const fresh = await request<{ selection: AgentSelection }>('current', { sessionId });
      if (current !== scope.current) return;
      acceptSelection(fresh.selection);
      const result = await request<{ selection: AgentSelection }>('select', {
        sessionId,
        id: profile.id,
        expectedRevision: fresh.selection.revision,
      });
      notifyAgentSelectionReceipt(sessionId, fresh.selection, result.selection);
      if (current === scope.current) acceptSelection(result.selection);
    } else setNextChatAgent(profile.id);
    if (current === scope.current && intent === navigationIntent.current) {
      if (example === undefined) navigate(returnPath);
      else
        navigate(
          withWorkspaceMode(
            `/pair${sessionId ? `?resumeSessionId=${encodeURIComponent(sessionId)}` : ''}`,
            getWorkspaceModeFromPath(location.pathname)
          ),
          {
            state: {
              initialMessage: { msg: example, images: [] },
              draftOnly: true,
              noAutoSubmit: true,
            },
          }
        );
    }
  }
  async function saveDraft(apply: boolean, example?: string) {
    if (!draft || busy || saving.current || saveState?.status === 'unknown') return;
    if (!validateDraft()) return;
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
        let saved =
          saveState?.status === 'confirmed' &&
          JSON.stringify(draft) === JSON.stringify(saveState.profile)
            ? saveState.profile
            : undefined;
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
  const matches = (profile: Profile, description = profile.prompt, tags = profile.tags ?? []) =>
    `${profile.name} ${description} ${tags.join(' ')}`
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
  const starters = detailPreset
    ? (agentStarterKeys[detailPreset.key] ?? []).map((key) =>
        intl.formatMessage(agentStarterMessages[key])
      )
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
      {error && (
        <div role="alert" className="rounded-xl border border-red-400/40 p-4 text-sm">
          {error.message || agentText(error.operation === 'load' ? 'loadFailed' : 'actionFailed')}{' '}
          <button className="ml-3 underline" onClick={() => void load()} disabled={busy}>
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
    <main className="h-full overflow-y-auto bg-background-primary text-text-primary">
      <div className="mx-auto max-w-6xl space-y-5 px-4 py-6 sm:px-8">
        <header className="flex flex-wrap items-start justify-between gap-3 border-b border-border-primary pb-4">
          <WorkspacePageTitle icon={Bot} description={agentText('description')}>
            {agentText('title')}
          </WorkspacePageTitle>
          <div className="flex flex-wrap gap-2">
            <button className={buttonClass} onClick={() => navigate(returnPath)}>
              <ArrowLeft size={16} />
              {agentText(sessionId ? 'backChat' : 'backNewChat')}
            </button>
            {tab === 'agents' && !draft && (
              <button
                ref={createButton}
                className={buttonClass}
                disabled={!catalog || busy}
                onClick={() => {
                  beginDraft(blank());
                  setNotice(undefined);
                  setError(undefined);
                }}
              >
                <Plus size={16} />
                {agentText('createAgent')}
              </button>
            )}
          </div>
        </header>
        {!draft && (
          <div
            className="flex gap-1 border-b border-border-primary"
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
                  if (value !== tab) navigationIntent.current++;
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
        {catalog && (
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
              onReturn={(example) => {
                if (example === undefined) navigate(returnPath);
                else
                  navigate(
                    withWorkspaceMode(
                      `/pair${sessionId ? `?resumeSessionId=${encodeURIComponent(sessionId)}` : ''}`,
                      getWorkspaceModeFromPath(location.pathname)
                    ),
                    {
                      state: {
                        initialMessage: { msg: example, images: [] },
                        draftOnly: true,
                        noAutoSubmit: true,
                      },
                    }
                  );
              }}
              onSingleUse={() =>
                navigate(withWorkspaceMode('/', getWorkspaceModeFromPath(location.pathname)))
              }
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
                if (saveState?.status === 'unknown') setRecoveryLibrary(true);
                else beginDraft();
              }
            }}
          >
            <DialogContent
              className="agent-configuration-dialog"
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
                    ?.querySelector<HTMLInputElement>('input[name="agent-name"]')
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
              <DialogTitle asChild>
                <div className="agent-configuration-header"><span>{agentText('editorHeading')}</span><strong>{draft.name || agentText('createTitle')}</strong></div>
              </DialogTitle>
              <DialogDescription className="sr-only">{agentText('saveHint')}</DialogDescription>
              <form
                ref={editorForm}
                noValidate
                onSubmit={(e) => {
                  e.preventDefault();
                  void saveDraft(!customizing);
                }}
                className="agent-configuration-form"
              >
                <fieldset disabled={busy} className="contents">
                  <div className="agent-configuration-body space-y-6">
                    <div className="flex items-start justify-between gap-3 pr-6">
                      <div className="flex min-w-0 items-center gap-4">
                        <AgentAvatar
                          avatar={draft.avatar}
                          className="size-16 shrink-0 rounded-2xl bg-background-secondary text-4xl"
                        />
                        <div className="min-w-0 space-y-2">
                          <h2
                            ref={detailsHeading}
                            tabIndex={-1}
                            className="break-words text-xl font-semibold outline-none"
                          >
                            {draft.name || agentText('createTitle')}
                          </h2>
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
                      {draft.id && (
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <button
                              type="button"
                              className={buttonClass}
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
                    {detailPreset && (
                      <p className="text-sm leading-6 text-text-secondary">
                        {detailPreset.description}
                      </p>
                    )}
                    {hasOriginal && (
                      <div className="flex items-center justify-between border-b border-border-primary pb-3">
                        <span className="text-sm font-medium">
                          {agentText(customizing ? 'customize' : 'overview')}
                        </span>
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
                      </div>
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
                                window.dispatchEvent(new Event(AppEvents.AGENT_PROFILES_CHANGED));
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
                    {!customizing && (
                      <div className="space-y-6">
                        {starters.length > 0 && (
                          <section className="space-y-3">
                            <h3 className="text-sm font-semibold">{agentText('starterTitle')}</h3>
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
                                    aria-label={agentText('useExample', { example })}
                                    onClick={() => void saveDraft(true, example)}
                                  >
                                    <span>{example}</span>
                                    <ArrowUpRight className="size-4 shrink-0" aria-hidden="true" />
                                  </button>
                                </li>
                              ))}
                            </ul>
                          </section>
                        )}
                        <section className="space-y-3">
                          <h3 className="text-sm font-semibold">{agentText('workingStyle')}</h3>
                          <p
                            className={`agent-detail-instructions ${fullInstructions ? '' : 'line-clamp-6'}`}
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
                    <div hidden={!customizing} className="space-y-5">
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
                                <AgentAvatar avatar={draft.avatar} className="size-10" />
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
                                      if (file)
                                        void run(async () => {
                                          update(
                                            'avatar',
                                            await readAvatar(file, {
                                              invalid: agentText('avatarHint'),
                                              processing: agentText('actionFailed'),
                                            })
                                          );
                                        });
                                    }}
                                  />
                                </div>
                                <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
                                  {avatars.length > 10 && (
                                    <button
                                      type="button"
                                      aria-expanded={showAllAvatars}
                                      aria-controls="custom-agent-avatars"
                                      className="text-xs text-text-secondary underline underline-offset-2 hover:text-text-primary"
                                      onClick={() => setShowAllAvatars((value) => !value)}
                                    >
                                      {agentText(
                                        showAllAvatars ? 'collapseAvatars' : 'moreAvatars',
                                        {
                                          count: avatars.length,
                                        }
                                      )}
                                    </button>
                                  )}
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
                      </div>
                      <AgentConfigurationFields
                        profile={draft}
                        catalog={catalog}
                        onChange={(change) =>
                          setDraft((previous) =>
                            previous ? mergeAgentProfileChange(previous, change) : previous
                          )
                        }
                      />
                    </div>
                  </div>
                  <div className="agent-configuration-footer">
                    <button type="button" className={buttonClass} onClick={() => beginDraft()}>
                      {t('cancel')}
                    </button>
                    {customizing ? (
                      <button
                        type="submit"
                        disabled={pristine || saveState?.status === 'unknown'}
                        className={buttonClass}
                      >
                        {agentText('saveOnly')}
                      </button>
                    ) : (
                      <button
                        type="submit"
                        disabled={!targetReady || legacy || saveState?.status === 'unknown'}
                        className={buttonClass}
                      >
                        {pristine
                          ? applyLabel
                          : agentText(
                              saveState?.status === 'confirmed' &&
                                JSON.stringify(draft) === JSON.stringify(saveState.profile)
                                ? 'retryApply'
                                : 'saveApply'
                            )}
                      </button>
                    )}
                  </div>
                </fieldset>
              </form>
            </DialogContent>
          </Dialog>
        ) : (
          <>
            <label className="relative block">
              <span className="sr-only">{agentText('searchAgents')}</span>
              <Search
                className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-text-primary/80"
                aria-hidden="true"
              />
              <input
                type="search"
                ref={searchInput}
                value={agentQuery}
                onChange={(event) => setAgentQuery(event.target.value)}
                placeholder={agentText('searchHint')}
                className={`${fieldClass} pl-9`}
              />
            </label>
            {!!visiblePresets.length && (
              <section aria-labelledby="agent-presets-heading" className="space-y-4">
                <div>
                  <h2 id="agent-presets-heading" className="text-base font-medium">
                    {agentText('templates')}
                  </h2>
                  <p className="mt-1 text-sm text-text-secondary">{agentText('templatesHint')}</p>
                </div>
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
            {!!visibleProfiles.length && (
              <h2 className="pt-2 text-base font-medium">{agentText('myAgents')}</h2>
            )}
            <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,18rem),1fr))] gap-3">
              {visibleProfiles.map((profile) => (
                <AgentCard
                  key={profile.id}
                  profile={profile}
                  viewRef={(button) => {
                    if (button) agentViewButtons.current.set(profile.id!, button);
                    else agentViewButtons.current.delete(profile.id!);
                  }}
                  description={profile.prompt}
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
          </>
        )}
      </div>
    </main>
  );
}
