import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type SetStateAction,
} from 'react';
import { Info, Loader2, Pencil, Plus, Search, Users } from 'lucide-react';
import { buttonVariants } from '../ui/button';
import { ConfirmationModal } from '../ui/ConfirmationModal';
import { artworkFor, copyAvatar, portraitPNG } from './PresetArtwork';
import { readAvatar } from './AgentAvatar';
import { useAgentText } from './agentMessages';
import { agentFieldClass, agentNamePrefix, mergeAgentProfileChange } from './AgentConfigurationFields';
import {
  teamRequest,
  teamTaskBoundary,
  agentRequest,
  type AgentCatalog,
  type AgentProfile,
  type AgentSelection,
  type AgentTeam,
  type AgentTeamDraft,
  type TeamSlot,
  type TeamSlotDraft,
} from './agentApi';
import { matchingAgentDraft, setNextChatAgent, teamSelectionMode } from '../../utils/nextChatAgent';
import { NewTaskOffer, type PendingSelection } from './NewTaskOffer';
import { agentDisplayName, librarySources, presentTeam } from './presetDisplay';
import { AppEvents } from '../../constants/events';
import { notifyAgentSelectionReceipt } from './agentSelectionReceipt';
import { AgentTeamCard } from './AgentTeamCard';
import { AgentTeamDetails } from './AgentTeamDetails';
import { AgentTeamEditor, teamEditorTargetKey, type TeamEditorTarget } from './AgentTeamEditor';
import { AgentRolePicker } from './AgentRolePicker';
import { useIntl } from '../../i18n';
import { selectNativeText } from '../../utils/nativeLocalization';
import { useTeamText } from './teamMessages';
import './agentTeams.css';
import './agentStudio.css';

type Editor = {
  draft: AgentTeamDraft;
  sources: Record<string, AgentProfile>;
  initialContent: string;
  originId?: string;
};
type SaveOperation = { content: string; id: string; draft: AgentTeamDraft; confirmed?: AgentTeam };
// Window-local drafts and save receipts survive route changes, never representing an executing team.
const editorDrafts = new Map<string, Editor>();
const saveOperations = new Map<string, SaveOperation>();
const roleReference = (profile: AgentProfile) => {
  if (!profile.id || !profile.revision)
    throw new Error('Role must be saved before joining a team.');
  return { id: profile.id, revision: profile.revision };
};
function teamEditor(team: AgentTeam, copy = false): Editor {
  const slots = [team.main, ...team.members];
  const position = (slot: TeamSlot): TeamSlotDraft => ({
    id: slot.id,
    role: roleReference(slot.profile),
    duty: slot.duty,
    overrides: structuredClone(slot.overrides),
    ...(copy ? { copyFrom: { teamId: team.id, revision: team.revision, slotId: slot.id } } : {}),
  });
  const draft = {
    ...structuredClone(team),
    id: copy ? crypto.randomUUID() : team.id,
    revision: copy ? 0 : team.revision,
    main: position(team.main),
    members: team.members.map(position),
  };
  return {
    draft,
    initialContent: JSON.stringify(draft),
    originId: team.id,
    sources: Object.fromEntries(slots.map((slot) => [slot.id, structuredClone(slot.profile)])),
  };
}

function confirmedSave(operation: SaveOperation | undefined, draft: AgentTeamDraft) {
  if (!operation?.confirmed) return undefined;
  const content = JSON.stringify(draft);
  return operation.content === content ||
    JSON.stringify(teamEditor(operation.confirmed).draft) === content
    ? operation.confirmed
    : undefined;
}

export function AgentTeams({
  active,
  reloadToken = 0,
  initialTeamId,
  highlightTeam,
  onHighlightHandled,
  onCount,
  onEditingChange,
  onDescribe,
  launching,
  catalog,
  profiles,
  avatars,
  sessionId,
  target,
  onReturn,
  onSingleUse,
  onCopyRole,
  onSelectionConfirmed,
}: {
  active: boolean;
  reloadToken?: number;
  initialTeamId?: string;
  highlightTeam?: string;
  onHighlightHandled?: (value: undefined) => void;
  onCount?: (count: number) => void;
  onEditingChange?: (editing: boolean) => void;
  onDescribe?: () => void;
  launching?: boolean;
  avatars: string[];
  catalog: AgentCatalog;
  profiles: AgentProfile[];
  sessionId: string | null;
  target?: AgentSelection;
  onReturn: (example?: string) => void;
  onSingleUse: (example?: string) => void;
  onCopyRole: (profile: AgentProfile) => void;
  onSelectionConfirmed?: (selection: AgentSelection) => void;
}) {
  const t = useTeamText();
  const intl = useIntl();
  const agentText = useAgentText();
  const [nextTaskChoice, setNextTaskChoice] = useState<PendingSelection>();
  const generation = useRef(0),
    inFlight = useRef(false),
    form = useRef<globalThis.HTMLFormElement>(null);
  const loadedToken = useRef(reloadToken),
    draftScope = sessionId ?? 'new-chat';
  const operation = useRef<SaveOperation | undefined>(saveOperations.get(draftScope));
  const [teams, setTeams] = useState<AgentTeam[]>([]),
    [presets, setPresets] = useState<AgentTeam[]>([]);
  const [editor, setEditorState] = useState<Editor | undefined>(() => editorDrafts.get(draftScope));
  const editorRef = useRef(editor);
  const setEditor = (update: SetStateAction<Editor | undefined>) => {
    const next = typeof update === 'function' ? update(editorRef.current) : update;
    editorRef.current = next;
    if (next) editorDrafts.set(draftScope, next);
    else {
      editorDrafts.delete(draftScope);
      saveOperations.delete(draftScope);
      operation.current = undefined;
    }
    setEditorState(next);
  };
  const [editing, setEditing] = useState(Boolean(editor)),
    editingRef = useRef(editing);
  const visibleEditor = active && editing && Boolean(editor);
  useLayoutEffect(() => {
    onEditingChange?.(visibleEditor);
    return () => onEditingChange?.(false);
  }, [visibleEditor, onEditingChange]);
  const showEditor = (value: boolean) => {
    editingRef.current = value;
    setEditing(value);
  };
  const [editTarget, setEditTarget] = useState<TeamEditorTarget>({ kind: 'team' });
  const focusField = useRef<'name' | 'prompt' | undefined>(undefined);
  const [picker, setPicker] = useState<'lead' | 'member'>();
  const pickerOrigin = useRef<
    { element: HTMLElement | null; view: typeof view; editor?: Editor } | undefined
  >(undefined);
  const [discardAction, setDiscardAction] = useState<() => void>();
  const [query, setQuery] = useState(''),
    [busy, setBusy] = useState(false),
    [loaded, setLoaded] = useState(false);
  const [sourceFilter, setSourceFilter] = useState<'all' | 'mine' | 'preset'>('all');
  const [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [deleteTarget, setDeleteTarget] = useState<Pick<AgentTeam, 'id' | 'revision'>>();
  const [view, setViewState] = useState<{ id: string; slotId?: string } | undefined>(
    initialTeamId ? { id: initialTeamId } : undefined
  );
  const setView = useCallback((next: typeof view) => {
    // Clear the old offer in the same render. Remounting it on the destination steals focus.
    setNextTaskChoice(undefined);
    setViewState(next);
  }, []);
  useEffect(() => {
    if (loaded) onCount?.(teams.length + presets.length);
  }, [loaded, onCount, teams.length, presets.length]);
  useEffect(() => {
    if (!active || !highlightTeam || !loaded || editing) return;
    if (presets.some(team => team.id === highlightTeam)) {
      directoryTop.current = 0;
      setView({id:highlightTeam});
      setQuery('');
      setSourceFilter('all');
    }
    onHighlightHandled?.(undefined);
  }, [active, editing, highlightTeam, loaded, presets, onHighlightHandled, setView]);
  const viewRef = useRef(view),
    activeRef = useRef(active);
  const choiceIntent = useRef(0);
  useLayoutEffect(() => {
    viewRef.current = active ? view : undefined;
    activeRef.current = active;
    // Returning to the same details after editing must not revive an earlier choice.
    choiceIntent.current++;
    setNextTaskChoice(undefined);
  }, [active, view, editing, picker, deleteTarget, query, sourceFilter]);
  useEffect(() => {
    if (!active) {
      setPicker(undefined);
      setDiscardAction(undefined);
      setDeleteTarget(undefined);
    }
  }, [active]);
  const surface = useRef<HTMLElement>(null);
  const directoryTop = useRef(0);
  const restore = useRef<{ id?: string } | undefined>(undefined);
  const viewButtons = useRef(new Map<string, HTMLButtonElement>()),
    detailHeading = useRef<globalThis.HTMLHeadingElement>(null),
    selectNeedsRefresh = useRef(false),
    searchInput = useRef<HTMLInputElement>(null);
  const editorId = editor?.draft.id,
    targetKey = teamEditorTargetKey(editTarget);
  useEffect(() => {
    if (!active || !editing) return;
    const frame = requestAnimationFrame(() => {
      const field = focusField.current;
      focusField.current = undefined;
      const element = field
        ? form.current?.querySelector<HTMLElement>(`[data-focus-field="${field}"]`)
        : form.current?.querySelector<HTMLElement>(
            editTarget.kind === 'slot' ? '.draft-member[open] > summary' : '.agent-team-editor-content [data-editor-heading]'
          );
      if (!field && form.current?.contains(document.activeElement)) return;
      element?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [active, editing, editorId, targetKey, editTarget.kind]);
  const load = useCallback(async () => {
    const current = ++generation.current;
    setBusy(true);
    setError('');
    setNextTaskChoice(undefined);
    try {
      const result = await teamRequest<{ teams: AgentTeam[]; presets: AgentTeam[] }>('list');
      if (current === generation.current) {
        setTeams(result.teams);
        setPresets(result.presets);
        setLoaded(true);
      }
    } catch (cause) {
      if (current === generation.current)
        setError(cause instanceof Error ? cause.message : t('loadFailed'));
    } finally {
      if (current === generation.current) setBusy(false);
    }
  }, [t]);
  useEffect(() => {
    if (active && (!loaded || loadedToken.current !== reloadToken)) {
      loadedToken.current = reloadToken;
      void load();
    }
  }, [active, loaded, load, reloadToken]);
  useEffect(
    () => () => {
      generation.current++;
    },
    []
  );
  async function run(action: (current: number) => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true;
    const current = generation.current;
    setBusy(true);
    setError('');
    setNotice('');
    setNextTaskChoice(undefined);
    try {
      await action(current);
    } catch (cause) {
      if (current === generation.current)
        setError(cause instanceof Error ? cause.message : t('actionFailed'));
    } finally {
      inFlight.current = false;
      if (current === generation.current) setBusy(false);
    }
  }
  async function apply(team: AgentTeam, current: number, slotId?: string, example?: string) {
    const workgroup = teamSelectionMode(
      team.id, sessionId ? target?.configuration : matchingAgentDraft('team', team)
    ) === 'workgroup';
    if (current !== generation.current) return;
    const intent = choiceIntent.current;
    const originView = viewRef.current,
      originEditor = editorRef.current,
      originEditing = editingRef.current;
    const stillHere = () => current === generation.current && activeRef.current &&
      viewRef.current === originView && editorRef.current === originEditor &&
      editingRef.current === originEditing;
    if (slotId) {
      if (sessionId || !matchingAgentDraft('team', team, slotId)) {
        setNextChatAgent({ kind: 'team', id: team.id, revision: team.revision, slotId }, team.name);
      }
      onSingleUse();
      return;
    }
    if (sessionId && example === undefined) {
      if (!target || target.legacy) throw new Error(t('readChat'));
      let selection = target;
      if (selectNeedsRefresh.current) {
        const fresh = await agentRequest<{ selection: AgentSelection }>('current', { sessionId });
        if (current !== generation.current) return;
        selection = fresh.selection;
        onSelectionConfirmed?.(selection);
        if (selection.legacy) throw new Error(t('readChat'));
      }
      let result: { selection: AgentSelection };
      try {
        result = await teamRequest('select', {
          sessionId,
          id: team.id,
          revision: team.revision,
          expectedRevision: selection.revision,
          ...(workgroup ? { collaboration: 'workgroup' } : {}),
        });
      } catch (cause) {
        selectNeedsRefresh.current = true;
        if (!teamTaskBoundary(cause)?.canStartNewTask) throw cause;
        if (!stillHere() || intent !== choiceIntent.current) return;
        const choice = { kind: 'team' as const, id: team.id, revision: team.revision,
          ...(workgroup ? { collaboration: 'workgroup' as const } : {}) };
        setNextTaskChoice({ choice, name: team.name });
        return;
      }
      selectNeedsRefresh.current = false;
      notifyAgentSelectionReceipt(sessionId, selection, result.selection);
      onSelectionConfirmed?.(result.selection);
    } else {
      const mainOverride = matchingAgentDraft('team', team)?.mainOverride;
      setNextChatAgent({ kind: 'team', id: team.id, revision: team.revision,
        ...(mainOverride ? { mainOverride } : {}), ...(workgroup ? { collaboration: 'workgroup' } : {}) }, team.name);
    }
    if (stillHere()) {
      if (example === undefined) onReturn();
      else onSingleUse(example);
    }
  }
  function validateDraft(pending: Editor) {
    let invalid: { target: TeamEditorTarget; field?: 'name' | 'prompt' } | undefined;
    if (!pending.draft.name.trim()) invalid = { target: { kind: 'team' }, field: 'name' };
    for (const slot of [pending.draft.main, ...pending.draft.members]) {
      if (invalid) break;
      const source = pending.sources[slot.id];
      if (!source) invalid = { target: { kind: 'slot', id: slot.id } };
      else {
        const profile = mergeAgentProfileChange(source, slot.overrides);
        if (!profile.name.trim())
          invalid = { target: { kind: 'slot', id: slot.id }, field: 'name' };
        else if (!profile.prompt.trim())
          invalid = { target: { kind: 'slot', id: slot.id }, field: 'prompt' };
      }
    }
    if (!invalid) return true;
    setError(t(invalid.field ? 'required' : 'missingSource'));
    focusField.current = invalid.field;
    setEditTarget(invalid.target);
    if (teamEditorTargetKey(invalid.target) === targetKey)
      form.current?.querySelector<HTMLElement>(`[data-focus-field="${invalid.field}"]`)?.focus();
    return false;
  }
  async function save(alsoApply: boolean) {
    const pending = editorRef.current;
    if (!pending || !validateDraft(pending)) return;
    const originView = viewRef.current,
      originEditing = editingRef.current;
    await run(async (current) => {
      const content = JSON.stringify(pending.draft),
        prior = operation.current;
      let saved = confirmedSave(prior, pending.draft);
      if (!saved) {
        if (prior && !prior.confirmed && prior.content !== content)
          throw new Error(t('saveFrozen'));
        if (!prior || prior.confirmed || prior.content !== content) {
          const draft = structuredClone(pending.draft);
          if (!draft.revision && pending.originId) {
            draft.avatar = await copyAvatar(pending.originId, draft.avatar);
            for (const slot of [draft.main, ...draft.members]) {
              if (slot.overrides.avatar) {
                slot.overrides.avatar = await copyAvatar(slot.role.id, slot.overrides.avatar, pending.originId, slot.id);
              }
            }
            if (current !== generation.current || editorRef.current !== pending) return;
          }
          operation.current = {
            content,
            id: crypto.randomUUID(),
            draft,
          };
          saveOperations.set(draftScope, operation.current);
        }
        const saveOperation = operation.current!;
        try {
          const result = await teamRequest<{ teams: AgentTeam[] }>('save-batch', {
            operationId: saveOperation.id,
            profiles: [],
            teams: [saveOperation.draft],
          });
          saved = result.teams[0];
          saveOperation.confirmed = saved;
        } catch (cause) {
          const rejected =
            cause && typeof cause === 'object' && 'code' in cause && cause.code === -32602;
          if (rejected) {
            operation.current = undefined;
            saveOperations.delete(draftScope);
          }
          throw cause;
        }
      }
      window.dispatchEvent(new Event(AppEvents.AGENT_PROFILES_CHANGED));
      if (current !== generation.current) return;
      setTeams((items) =>
        items.some((team) => team.id === saved.id)
          ? items.map((team) => (team.id === saved.id ? saved : team))
          : [saved, ...items]
      );
      // Settle the receipt even when hidden, but never redirect a different view.
      if (editorRef.current !== pending) return;
      const unchangedView = viewRef.current === originView && editingRef.current === originEditing;
      setEditor(teamEditor(saved));
      if (alsoApply && unchangedView && activeRef.current) {
        try {
          await apply(saved, current);
        } catch (cause) {
          if (current === generation.current) setNotice(t('savedNotSelected'));
          throw cause;
        }
      } else if (!alsoApply && unchangedView && activeRef.current) {
        setView({ id: saved.id });
        showEditor(false);
        setEditor(undefined);
        setNotice(t('saved'));
      }
    });
  }
  const canApply = !busy && (!sessionId || Boolean(target && !target.legacy));
  const frozen = Boolean(operation.current && !operation.current.confirmed);
  const dirty = Boolean(
    editor && JSON.stringify(editor.draft) !== editor.initialContent
  );
  function updateMetadata(change: Partial<AgentTeamDraft>) {
    setEditor((value) => (value ? { ...value, draft: { ...value.draft, ...change } } : value));
  }
  function updateSlot(id: string, change: Partial<TeamSlotDraft>, source?: AgentProfile) {
    setEditor((value) => {
      if (!value) return value;
      const patch = (slot: TeamSlotDraft) => (slot.id === id ? { ...slot, ...change } : slot);
      return {
        ...value,
        sources: source ? { ...value.sources, [id]: structuredClone(source) } : value.sources,
        draft: {
          ...value.draft,
          main: patch(value.draft.main),
          members: value.draft.members.map(patch),
        },
      };
    });
  }
  function replaceDraft(action: () => void) {
    if (frozen) {
      setError(t('saveFrozen'));
      return;
    }
    if (editor && dirty) {
      setDiscardAction(() => action);
      return;
    }
    setEditor(undefined);
    action();
  }
  function startEditor(team: AgentTeam, copy = false, slotId?: string) {
    const open = () => {
      const next = teamEditor(team, copy);
      if (copy && !presets.some((preset) => preset.id === team.id))
        next.draft.name = t('savedCopy', { name: team.name.slice(0, 72) });
      next.initialContent = JSON.stringify(next.draft);
      setEditor(next);
      setEditTarget(slotId ? { kind: 'slot', id: slotId } : { kind: 'team' });
      showEditor(true);
      setError('');
      setNotice('');
    };
    if (!copy && editor?.draft.id === team.id) {
      setEditTarget(slotId ? { kind: 'slot', id: slotId } : { kind: 'team' });
      showEditor(true);
    } else replaceDraft(open);
  }
  function returnToList(id?: string) {
    showEditor(false);
    restore.current = { id };
    setView(undefined);
  }
  function returnFromEditor() {
    // Keep the entry page independent of the last expanded member.
    if (!view || view.id !== editor?.originId) return returnToList(editor?.originId);
    showEditor(false);
  }
  function backFromEditor() {
    if (!dirty && !frozen) setEditor(undefined);
    returnFromEditor();
  }
  function cancelEditor() {
    replaceDraft(returnFromEditor);
  }
  function chooseRole(source: AgentProfile) {
    const owner = editorRef.current;
    const art = artworkFor(source.id, source.avatar);
    const slots = owner ? [owner.draft.main, ...owner.draft.members] : [];
    const used = new Set<string>();
    let repeated = false;
    if (owner && picker === 'member') {
      for (const slot of slots) {
        const avatar = slot.overrides?.avatar ?? owner.sources[slot.id]?.avatar;
        if (!avatar) continue;
        used.add(avatar);
        const other = artworkFor(slot.role.id, avatar, owner.originId, slot.id);
        if (art && other?.icon === art.icon) repeated = true;
      }
    }
    // Compare the actual portraits. Distinct presets can share the same old emoji.
    if (art && (picker === 'lead' || repeated)) {
      const intent = choiceIntent.current;
      void run(async current => {
        const portrait = await portraitPNG(art.icon, repeated ? used : undefined);
        if (current !== generation.current || owner !== editorRef.current ||
            intent !== choiceIntent.current || !activeRef.current) return;
        insertRole(source, portrait);
      });
      return;
    }
    const alternate = !art && used.has(source.avatar)
      ? avatars.find(item => item !== 'app-logo' && !used.has(item))
      : undefined;
    insertRole(source, alternate);
  }
  function insertRole(source: AgentProfile, avatar?: string) {
    if (picker === 'lead') {
      const draft: AgentTeamDraft = {
        id: crypto.randomUUID(),
        revision: 0,
        name: '',
        avatar: avatar ?? source.avatar,
        description: '',
        instructions: '',
        tags: [],
        examples: [],
        main: { id: 'main', role: roleReference(source), duty: '', overrides: {} },
        members: [],
      };
      setEditor({
        draft,
        initialContent: JSON.stringify(draft),
        sources: { main: structuredClone(source) },
      });
      setEditTarget({ kind: 'team' });
      showEditor(true);
    } else {
      const owner = editorRef.current;
      if (!owner) return;
      const names = new Set([owner.draft.main, ...owner.draft.members].map(
        slot => slot.overrides.name ?? owner.sources[slot.id]?.name
      ));
      const overrides: TeamSlotDraft['overrides'] = avatar ? { avatar } : {};
      for (let n = 2; names.has(overrides.name ?? source.name); n++) {
        const suffix = ` ${n}`;
        overrides.name = agentNamePrefix(source.name, suffix.length).trimEnd() + suffix;
      }
      const id = crypto.randomUUID();
      setEditor((value) =>
        value
          ? {
              ...value,
              draft: {
                ...value.draft,
                members: [
                  ...value.draft.members,
                  { id, role: roleReference(source), duty: '', overrides },
                ],
              },
              sources: { ...value.sources, [id]: structuredClone(source) },
            }
          : value
      );
      setEditTarget({ kind: 'slot', id });
    }
    setPicker(undefined);
  }
  function openPicker(kind: 'lead' | 'member', element = document.activeElement) {
    pickerOrigin.current = {
      element: element instanceof HTMLElement ? element : null,
      view: viewRef.current,
      editor: editorRef.current,
    };
    setPicker(kind);
  }
  function closePicker() {
    const owner = pickerOrigin.current;
    setPicker(undefined);
    requestAnimationFrame(() => {
      if (
        owner?.element?.isConnected &&
        activeRef.current &&
        owner.view === viewRef.current &&
        owner.editor === editorRef.current
      )
        owner.element.focus();
    });
  }
  function uploadAvatar(file: File, slotId?: string) {
    const owner = editorRef.current;
    void run(async (current) => {
      const avatar = await readAvatar(file, {
        invalid: agentText('avatarHint'),
        processing: agentText('actionFailed'),
      });
      if (current !== generation.current || editorRef.current !== owner || !owner) return;
      if (slotId) {
        const slot = [owner.draft.main, ...owner.draft.members].find((item) => item.id === slotId);
        if (slot) updateSlot(slotId, { overrides: { ...slot.overrides, avatar } });
      } else updateMetadata({ avatar });
    });
  }
  function copyRole(team: AgentTeam, slotId: string) {
    const owner = viewRef.current;
    if (!owner || owner.id !== team.id) return;
    void run(async (current) => {
      const result = await teamRequest<{ profile: AgentProfile }>('position', {
        id: team.id,
        revision: team.revision,
        slotId,
      });
      const slot = [team.main, ...team.members].find(item => item.id === slotId);
      const avatar = await copyAvatar(slot?.profile.id, result.profile.avatar, team.id, slotId);
      if (
        current === generation.current &&
        viewRef.current === owner &&
        !editingRef.current &&
        activeRef.current
      )
        onCopyRole({ ...result.profile, avatar });
    });
  }
  const search = query.trim().toLocaleLowerCase();
  const matches = (team: AgentTeam) => {
    if (!search) return true;
    const names = [team.main, ...team.members].map((slot) => slot.overrides?.name || slot.profile.name);
    return [team.name, team.description, ...team.tags, ...names]
      .some((text) => text?.toLocaleLowerCase().includes(search));
  };
  const mine = teams.filter(matches);
  const defaults = presets.map(team => presentTeam(team, intl)).filter(matches);
  const visibleTeams = sourceFilter === 'mine' ? mine
    : sourceFilter === 'preset' ? defaults : [...mine, ...defaults];
  const teamSources = librarySources(visibleTeams, defaults, t('mine'), t('defaults'));
  const displayRole = agentDisplayName(profiles, catalog.presets, intl.locale);
  const sourceTeam = view && [...teams, ...presets].find((team) => team.id === view.id);
  const viewed = sourceTeam && presentTeam(sourceTeam, intl);
  const index = visibleTeams.findIndex((team) => team.id === viewed?.id);
  const navigation = !initialTeamId && index >= 0 && visibleTeams.length > 1
    ? {
        index,
        count: visibleTeams.length,
        move(offset: number) {
          const next = visibleTeams[index + offset];
          if (next && !busy) {
            setNotice('');
            setError('');
            setView({ id: next.id });
          }
        },
      }
    : undefined;
  useLayoutEffect(() => {
    if (!active || editing) return;
    const scroller = surface.current?.closest('.agent-studio');
    if (viewed?.id) {
      if (scroller) scroller.scrollTop = 0;
      return;
    }
    if (!restore.current) return;
    const { id } = restore.current;
    restore.current = undefined;
    if (scroller) scroller.scrollTop = directoryTop.current;
    const card = id && viewButtons.current.get(id);
    (card || searchInput.current)?.focus({ preventScroll: true });
    if (card && scroller) {
      // Preserve partially visible cards. Only reveal a destination outside the old viewport.
      const frame = scroller.getBoundingClientRect();
      const bounds = card.getBoundingClientRect();
      if (bounds.top >= frame.bottom || bounds.bottom <= frame.top) {
        card.scrollIntoView?.({ block: 'nearest' });
      }
    }
  }, [active, editing, viewed?.id]);
  const originMember = viewed && view?.slotId && view.id === editor?.originId
    ? [viewed.main, ...viewed.members].find(slot=>slot.id === view.slotId)
    : undefined;
  const detailOpen = active && !editing && Boolean(viewed);
  const startNewTask = active && nextTaskChoice && (
    <NewTaskOffer
      selection={nextTaskChoice}
      busy={busy}
      onStart={example => {
        setNextTaskChoice(undefined);
        onSingleUse(example);
      }}
    />
  );
  return (
    <section
      ref={surface}
      hidden={!active}
      className="agent-team-surface min-w-0 space-y-5"
      aria-label={t('title')}
    >
      {error && !detailOpen && !deleteTarget && (
        <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-text-danger">
          <span>{error}</span>
          {!loaded && (
            <button type="button" disabled={busy} className="underline" onClick={() => void load()}>
              {t('retry')}
            </button>
          )}
        </div>
      )}
      {notice && !detailOpen && (
        <p role="status" className="text-sm text-text-secondary">
          {notice}
        </p>
      )}
      {!detailOpen && !editing && !deleteTarget && startNewTask}
      {busy && !detailOpen && editing && (
        <p role="status" className="flex items-center gap-2 text-sm text-text-secondary">
          <Loader2 className="size-4 animate-spin motion-reduce:animate-none" />
          {t('loading')}
        </p>
      )}
      {frozen && (
        <div className="space-y-2 rounded-lg border border-border-primary p-3">
          <p className="text-sm">{t('unknownSave')}</p>
          <button
            type="button"
            disabled={busy}
            className={buttonVariants({ variant: 'outline', size: 'sm' })}
            onClick={() => void save(false)}
          >
            {t('retrySave')}
          </button>
        </div>
      )}
      {editing && editor ? (
        <AgentTeamEditor
          displayRole={displayRole}
          originId={editor.originId}
          draft={editor.draft}
          sources={editor.sources}
          target={editTarget}
          profiles={profiles}
          avatars={avatars}
          catalog={catalog}
          formRef={form}
          busy={busy}
          frozen={frozen}
          dirty={dirty}
          onTarget={setEditTarget}
          onMetadata={updateMetadata}
          onSlot={updateSlot}
          onUpload={uploadAvatar}
          onAddMember={() => openPicker('member')}
          onRemoveMember={(id) => {
            updateMetadata({ members: editor.draft.members.filter((member) => member.id !== id) });
            setEditTarget({ kind: 'team' });
          }}
          onBack={backFromEditor}
          backLabel={originMember
            ? displayRole(mergeAgentProfileChange(originMember.profile, originMember.overrides))
            : view && view.id === editor.originId ? t('backDetails') : t('backList')}
          onCancel={cancelEditor}
          onSave={() => void save(false)}
        />
      ) : viewed && sourceTeam ? (
        <AgentTeamDetails
          key={viewed.id}
          displayRole={displayRole}
          navigation={navigation}
          team={viewed}
          skills={catalog.skills}
          headingRef={detailHeading}
          profiles={profiles}
          preset={presets.some((team) => team.id === viewed.id)}
          busy={busy}
          canApply={canApply}
          active={active}
          slotId={view?.slotId}
          hasDraft={editor?.originId === viewed.id}
          onResume={() => {
            const slotId = view?.slotId;
            if (slotId && editor) {
              const exists = [editor.draft.main, ...editor.draft.members].some(
                (slot) => slot.id === slotId
              );
              setEditTarget(exists ? { kind: 'slot', id: slotId } : { kind: 'team' });
            }
            showEditor(true);
          }}
          onViewSlot={(slotId) => setView({ id: viewed.id, slotId })}
          feedback={
            <>
              {error && (
                <p role="alert" className="mb-4 text-sm text-text-danger">
                  {error}
                </p>
              )}
              {startNewTask}
              {notice && (
                <p role="status" className="mb-4 text-sm text-text-secondary">
                  {notice}
                </p>
              )}
              {busy && (
                <p role="status" className="mb-4 text-sm text-text-secondary">
                  {t('loading')}
                </p>
              )}
              {frozen && <p className="mb-4 text-sm text-text-secondary">{t('unknownSave')}</p>}
            </>
          }
          onBack={() => initialTeamId ? onReturn() : returnToList(viewed.id)}
          fromChat={Boolean(initialTeamId)}
          onUse={() => void run((current) => apply(viewed, current))}
          onCopy={() => startEditor(sourceTeam, true)}
          onDelete={() => {
            setError('');
            setDeleteTarget({ id: viewed.id, revision: viewed.revision });
          }}
          onUseExample={(example) =>
            void run((current) => apply(viewed, current, undefined, example))
          }
          onEdit={() =>
            startEditor(
              sourceTeam,
              presets.some((team) => team.id === viewed.id)
            )
          }
          onEditSlot={(slotId) =>
            startEditor(
              sourceTeam,
              presets.some((team) => team.id === viewed.id),
              slotId
            )
          }
          onSingleUse={(slotId) => void run((current) => apply(viewed, current, slotId))}
          onCopyRole={(slotId) => copyRole(sourceTeam, slotId)}
        />
      ) : (
        <>
          <div className="agent-library-search studio-team-search flex flex-wrap items-center justify-between gap-3">
            <label className="relative min-w-0 flex-[1_1_12rem]">
              <span className="sr-only">{t('search')}</span>
              {busy && loaded && !detailOpen ? (
                <span role="status" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2">
                  <Loader2 className="size-4 animate-spin text-text-secondary motion-reduce:animate-none" />
                  <span className="sr-only">{t('loading')}</span>
                </span>
              ) : (
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-text-secondary"
                  aria-hidden="true"
                />
              )}
              <input
                ref={searchInput}
                type="search"
                placeholder={selectNativeText(intl.locale, 'Search teams, purposes or members', '搜索团队、用途或成员', '搜尋團隊、用途或成員')}
                className={`${agentFieldClass} pl-9`}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
              {!query && <kbd aria-hidden="true">Ctrl K</kbd>}
            </label>
            <button
              type="button"
              className={buttonVariants({ size: 'sm', className: 'agent-create-button' })}
              disabled={!loaded || busy || launching || (!onDescribe && !profiles.length)}
              onClick={() => {
                if (editor && (dirty || frozen)) {
                  showEditor(true);
                  return;
                }
                const trigger = document.activeElement;
                replaceDraft(() => onDescribe ? onDescribe() : openPicker('lead', trigger));
              }}
            >
              {editor && (dirty || frozen) ? (
                <Pencil className="size-4" />
              ) : (
                <Plus className="size-4" />
              )}
              {t(editor && (dirty || frozen) ? 'resumeDraft' : 'create')}
            </button>
          </div>
          <div className="studio-team-filter flex flex-wrap gap-1" role="group" aria-label={t('sourceFilter')}>
            {(
              [
                ['all', 'all', mine.length + defaults.length],
                ['mine', 'mine', mine.length],
                ['preset', 'defaults', defaults.length],
              ] as const
            ).map(([value, label, count]) => (
              <button
                key={value}
                type="button"
                aria-pressed={sourceFilter === value}
                className={`rounded-lg px-3 py-1.5 text-sm focus-visible:outline-2 focus-visible:outline-text-primary ${sourceFilter === value ? 'bg-background-secondary font-medium' : 'text-text-secondary hover:bg-background-secondary/60'}`}
                onClick={() => setSourceFilter(value)}
              >
                {t(label)}
                <span
                  className="ml-1.5 text-xs tabular-nums text-text-secondary"
                  style={{ visibility: loaded ? 'visible' : 'hidden' }}
                >
                  {count}
                </span>
              </button>
            ))}
            <span className="studio-team-guide">
              <Info size={14} aria-hidden />
              {selectNativeText(intl.locale, 'Open a card to see roles. Back keeps your place.', '点卡片查看分工，返回时保留位置', '點卡片查看分工，返回時保留位置')}
            </span>
          </div>
          <div className="studio-team-grid">
            {busy && !detailOpen && !loaded && (
              <p
                role="status"
                className="agent-team-list-loading pointer-events-none absolute inset-x-0 top-0 flex items-center justify-center gap-2 text-sm text-text-secondary"
              >
                <Loader2 className="size-4 animate-spin motion-reduce:animate-none" />
                {t('loading')}
              </p>
            )}
            {visibleTeams.map((team) => (
              <AgentTeamCard
                key={team.id}
                team={team}
                displayRole={displayRole}
                sourceLabel={teamSources.get(team.id)}
                canApply={canApply}
                viewRef={(button) => {
                  if (button) viewButtons.current.set(team.id, button);
                  else viewButtons.current.delete(team.id);
                }}
                onView={() => {
                  directoryTop.current = surface.current?.closest('.agent-studio')?.scrollTop ?? 0;
                  setView({ id: team.id });
                }}
                onUse={() => void run((current) => apply(team, current))}
              />
            ))}
          </div>
          {loaded && !visibleTeams.length && (
            <div className="py-12 text-center text-text-secondary">
              <Users className="mx-auto mb-3 size-7" />
              <p className="text-sm">
                {t(query ? 'emptySearch' : sourceFilter === 'mine' ? 'emptyMine' : 'empty')}
              </p>
            </div>
          )}
        </>
      )}
      {active && picker && (
        <AgentRolePicker
          kind={picker}
          profiles={profiles}
          displayName={displayRole}
          memberIds={picker === 'member' && editor
            ? new Set([editor.draft.main, ...editor.draft.members].map(slot => slot.role.id))
            : undefined}
          onChoose={chooseRole}
          onClose={closePicker}
        />
      )}
      <ConfirmationModal
        isOpen={active && Boolean(discardAction)}
        title={t('discardTitle')}
        message={t('discardHint')}
        confirmLabel={t('discard')}
        cancelLabel={t('keepEditing')}
        onCancel={() => setDiscardAction(undefined)}
        onConfirm={() => {
          const action = discardAction;
          setDiscardAction(undefined);
          if (!frozen) {
            setEditor(undefined);
            action?.();
          }
        }}
      />
      <ConfirmationModal
        isOpen={active && Boolean(deleteTarget)}
        title={t('confirmDelete')}
        message={t('deleteHint')}
        confirmLabel={t('delete')}
        cancelLabel={t('cancel')}
        isSubmitting={busy}
        confirmVariant="destructive"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (!activeRef.current) return;
          if (viewRef.current) detailHeading.current?.focus();
          else
            (
              (deleteTarget?.id && viewButtons.current.get(deleteTarget.id)) ||
              searchInput.current
            )?.focus();
        }}
        detail={
          error ? (
            <p role="alert" className="text-text-danger">
              {error}
            </p>
          ) : undefined
        }
        onCancel={() => {
          const id = deleteTarget?.id;
          setDeleteTarget(undefined);
          requestAnimationFrame(() => {
            if (activeRef.current && !viewRef.current && !editingRef.current)
              ((id && viewButtons.current.get(id)) || searchInput.current)?.focus();
          });
        }}
        onConfirm={() => {
          const pending = deleteTarget;
          if (!pending) return;
          void run(async (current) => {
            await teamRequest('delete', { id: pending.id, expectedRevision: pending.revision });
            if (current === generation.current) {
              setTeams((items) => items.filter((team) => team.id !== pending.id));
              if (viewRef.current?.id === pending.id) setView(undefined);
              setDeleteTarget(undefined);
              requestAnimationFrame(() => {
                if (activeRef.current && !viewRef.current && !editingRef.current)
                  searchInput.current?.focus();
              });
            }
            window.dispatchEvent(new Event(AppEvents.AGENT_PROFILES_CHANGED));
          });
        }}
      />
    </section>
  );
}
