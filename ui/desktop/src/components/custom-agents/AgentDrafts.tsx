import { useIntl } from '../../i18n';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, Loader2 } from 'lucide-react';
import { buttonVariants } from '../ui/button';
import { AgentAvatar } from './AgentAvatar';
import { AgentConfigurationFields, AgentStringList, agentFieldClass, mergeAgentProfileChange } from './AgentConfigurationFields';
import { teamRequest, type AgentCatalog, type AgentConfigurationDraft, type AgentProfile, type AgentTeamDraft, type TeamSlotDraft } from './agentApi';
import { AppEvents } from '../../constants/events';

type SaveResult = { profiles: AgentProfile[]; teams: Array<{ id: string; revision: number; name: string }> };
type Review = { source: AgentConfigurationDraft; profiles: AgentProfile[]; teams: AgentTeamDraft[];
  operation?: { id: string; content: string; profiles: AgentProfile[]; teams: AgentTeamDraft[] }; result?: SaveResult };
// Unsent form edits and an unknown save ACK survive navigation in this window.
// Durable candidates and successful receipts remain owned by the Host Store.
const reviews = new Map<string, Review>();
const buttonClass = buttonVariants({ variant: 'outline', size: 'sm' });

export function AgentDrafts({ active, catalog, profiles, avatars, onSaved, onRefresh }: {
  active: boolean; catalog: AgentCatalog; profiles: AgentProfile[]; avatars: string[]; onSaved: () => void; onRefresh?: () => Promise<void>;
}) {
  const intl = useIntl();
  const [drafts, setDrafts] = useState<AgentConfigurationDraft[]>([]), [review, setReview] = useState<Review>();
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [discard, setDiscard] = useState(false);
  const generation = useRef(0), pending = useRef(false), form = useRef<globalThis.HTMLFormElement>(null);
  const listGeneration = useRef(0);
  const load = useCallback(async () => {
    const current = generation.current, request = ++listGeneration.current;
    try {
      const result = await teamRequest<{ drafts: AgentConfigurationDraft[] }>('drafts');
      if (current === generation.current && request === listGeneration.current) { setDrafts(result.drafts); setError(''); }
    } catch (cause) { if (current === generation.current && request === listGeneration.current) setError(cause instanceof Error ? cause.message : intl.formatMessage({ id: 'agentDrafts.couldNotLoadDrafts', defaultMessage: 'Could not load drafts.' })); }
  }, [intl]);
  useEffect(() => { if (active) void load(); }, [active, load]);
  useEffect(() => () => { generation.current++; }, []);
  const update = (change: Partial<Review>) => {
    if (!review || pending.current || review.operation && !review.result) return;
    const next = { ...review, ...change, operation: undefined, result: undefined };
    reviews.set(next.source.id, next); setReview(next);
  };
  async function run(action: (current: number) => Promise<void>) {
    if (pending.current) return;
    pending.current = true; listGeneration.current++; const current = generation.current; setBusy(true); setError(''); setNotice('');
    try { await action(current); }
    catch (cause) { if (current === generation.current) setError(cause instanceof Error ? cause.message : intl.formatMessage({ id: 'agentDrafts.actionFailedTryAgain', defaultMessage: 'Action failed. Try again.' })); }
    finally { pending.current = false; listGeneration.current++; if (current === generation.current) setBusy(false); }
  }
  async function open(source: AgentConfigurationDraft) {
    await run(async current => {
      const latest = await teamRequest<{ draft: AgentConfigurationDraft; result?: SaveResult }>('draft', { id: source.id });
      if (current !== generation.current) return;
      if (latest.draft.status !== 'pending') {
        reviews.delete(source.id);
        if (latest.draft.status === 'applied') { window.dispatchEvent(new Event(AppEvents.AGENT_PROFILES_CHANGED)); onSaved(); }
        setNotice(latest.draft.status === 'applied' ? intl.formatMessage({ id: 'agentDrafts.draftSavedNamesNotAutomaticallySelected', defaultMessage: 'Draft saved: {names}. Not automatically selected.' }, { names: [...(latest.result?.profiles ?? []), ...(latest.result?.teams ?? [])].map(item => item.name).join(', ') }) : intl.formatMessage({ id: 'agentDrafts.draftAlreadyDiscarded', defaultMessage: 'Draft already discarded.' }));
        setDrafts(items => items.filter(item => item.id !== source.id)); return;
      }
      const cached = reviews.get(source.id);
      const next = cached?.source.revision === latest.draft.revision ? cached : {
        source: latest.draft, profiles: structuredClone(latest.draft.profiles), teams: structuredClone(latest.draft.teams),
      };
      reviews.set(source.id, next); setReview(next); setDiscard(false);
    });
  }
  async function save() {
    if (!review || !form.current?.reportValidity()) return;
    const captured = review;
    await run(async current => {
      const content = JSON.stringify({ profiles: captured.profiles, teams: captured.teams });
      if (!captured.operation) captured.operation = { id: crypto.randomUUID(), content, profiles: structuredClone(captured.profiles), teams: structuredClone(captured.teams) };
      if (captured.operation.content !== content) throw new Error(intl.formatMessage({ id: 'agentDrafts.confirmTheLastSaveBeforeSubmittingDifferent', defaultMessage: 'Confirm the last save before submitting different content.' }));
      let result = captured.result;
      if (!result) {
        try {
          result = await teamRequest<SaveResult>('apply-draft', { id: captured.source.id, expectedRevision: captured.source.revision,
            operationId: captured.operation.id, profiles: captured.operation.profiles, teams: captured.operation.teams });
          captured.result = result;
        } catch (cause) {
          if (cause && typeof cause === 'object' && 'code' in cause && cause.code === -32602) captured.operation = undefined;
          throw cause;
        } finally { reviews.set(captured.source.id, captured); }
      }
      window.dispatchEvent(new Event(AppEvents.AGENT_PROFILES_CHANGED)); onSaved();
      if (current !== generation.current) return;
      setDrafts(items => items.filter(item => item.id !== captured.source.id)); setReview(undefined); reviews.delete(captured.source.id);
      setNotice(intl.formatMessage({ id: 'agentDrafts.savedAgentsAgentsTeamsTeamsSelectThem', defaultMessage: 'Saved agents: {agents} · Teams: {teams}. Select them separately in Agents or Teams. No task started.' }, { agents: result.profiles.length, teams: result.teams.length }));
    });
  }
  const sources = [...profiles, ...(review?.profiles ?? []).map(profile => ({ ...profile, revision: 1 }))];
  const roleLabel = (profile: AgentProfile) => profile.name + (review?.profiles.some(item => item.id === profile.id) ? intl.formatMessage({ id: 'agentDrafts.new', defaultMessage: ' (new)' }) : intl.formatMessage({ id: 'agentDrafts.existing', defaultMessage: ' (existing)' }));
  const avatarLabel = (avatar: string) => avatar === 'app-logo' ? intl.formatMessage({ id: 'agentDrafts.appIcon', defaultMessage: 'App icon' }) : avatar.startsWith('data:') ? intl.formatMessage({ id: 'agentDrafts.customImage', defaultMessage: 'Custom image' }) : avatar;
  function position(team: AgentTeamDraft, slot: TeamSlotDraft, main: boolean) {
    const latest = sources.find(profile => profile.id === slot.role.id);
    const source = latest?.revision === slot.role.revision ? latest : undefined;
    const effective = source ? mergeAgentProfileChange(source, slot.overrides) : undefined;
    const patch = (change: Partial<TeamSlotDraft>) => update({ teams: [{ ...team,
      main: team.main.id === slot.id ? { ...team.main, ...change } : team.main,
      members: team.members.map(item => item.id === slot.id ? { ...item, ...change } : item) }] });
    return <section key={slot.id} className="space-y-3 border-t border-border-primary pt-4">
      <label className="block space-y-2 text-sm">{main ? intl.formatMessage({ id: 'agentDrafts.leadAgent', defaultMessage: 'Lead agent' }) : intl.formatMessage({ id: 'agentDrafts.member', defaultMessage: 'Member' })}<select className={agentFieldClass} value={slot.role.id} onChange={event => {
        const next = sources.find(profile => profile.id === event.target.value);
        if (next?.id && next.revision) patch({ role: { id: next.id, revision: next.revision }, overrides: {} });
      }}><option value={slot.role.id}>{source ? roleLabel(source) : latest ? intl.formatMessage({ id: 'agentDrafts.nameSourceChanged', defaultMessage: '{name} (source changed)' }, { name: latest.name }) : intl.formatMessage({ id: 'agentDrafts.sourceDeletedChooseAReplacement', defaultMessage: 'Source deleted. Choose a replacement.' })} · {intl.formatMessage({ id: 'agentDrafts.selectedVersionVersion', defaultMessage: 'Selected version {version}' }, { version: slot.role.revision })}</option>
        {sources.filter(profile => profile.id !== slot.role.id).map(profile => <option key={profile.id} value={profile.id}>{roleLabel(profile)}</option>)}
      </select></label>
      {latest && latest.revision !== slot.role.revision && <div className="space-y-2 text-xs text-text-secondary"><p>{intl.formatMessage({ id: 'agentDrafts.theSelectedVersionCannotBePreviewedHere', defaultMessage: 'The selected version cannot be previewed here. The team will only use the latest settings after you confirm.' })}</p><button type="button" className="underline" onClick={() => patch({ role: { id: latest.id!, revision: latest.revision! } })}>{intl.formatMessage({ id: 'agentDrafts.sourceChangedConfirmVersionVersion', defaultMessage: 'Source changed. Confirm version {version}' }, { version: latest.revision })}</button></div>}
      <label className="block space-y-2 text-sm">{intl.formatMessage({ id: 'agentDrafts.teamResponsibilities', defaultMessage: 'Team responsibilities' })}<textarea className={agentFieldClass} rows={2} maxLength={4000} value={slot.duty} onChange={event => patch({ duty: event.target.value })} /></label>
      {effective && <details><summary className="cursor-pointer text-sm">{intl.formatMessage({ id: 'agentDrafts.teamSettingsSharedRolesStayUnchanged', defaultMessage: 'Team settings · Shared roles stay unchanged' })}</summary><div className="mt-3 space-y-4 pl-3">
        <button type="button" className="text-xs underline" onClick={() => patch({ overrides: {} })}>{intl.formatMessage({ id: 'agentDrafts.restoreRoleSettings', defaultMessage: 'Restore role settings' })}</button>
        <label className="block space-y-2 text-sm">{intl.formatMessage({ id: 'agentDrafts.roleInstructionsForThisTeam', defaultMessage: 'Role instructions for this team' })}<textarea required className={agentFieldClass} rows={4} maxLength={32000} value={effective.prompt} onChange={event => patch({ overrides: { ...slot.overrides, prompt: event.target.value } })} /></label>
        <AgentConfigurationFields profile={effective} catalog={catalog} member={!main} teamPosition onChange={change => {
          const overrides = mergeAgentProfileChange(slot.overrides as AgentProfile, change);
          if (Object.prototype.hasOwnProperty.call(change, 'inference') && change.inference === undefined) delete overrides.inference;
          patch({ overrides });
        }} />
      </div></details>}
    </section>;
  }
  const unknownAck = Boolean(review?.operation && !review.result);
  return <section className="space-y-4">
    {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
    {notice && <p role="status" className="flex gap-2 text-sm"><Check size={16} />{notice}</p>}
    {busy && <p role="status" className="flex gap-2 text-sm"><Loader2 size={16} className="animate-spin" />{intl.formatMessage({ id: 'agentDrafts.processing', defaultMessage: 'Processing…' })}</p>}
    {review ? <form ref={form} className="space-y-5 rounded-xl border border-border-primary p-5" onSubmit={event => { event.preventDefault(); void save(); }}>
      <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-base font-medium">{intl.formatMessage({ id: 'agentDrafts.reviewProposedDraft', defaultMessage: 'Review proposed draft' })}</h2><button type="button" disabled={busy} className={buttonClass} onClick={() => { setReview(undefined); setDiscard(false); }}><ArrowLeft size={14} />{intl.formatMessage({ id: 'agentDrafts.closeAndKeepDraft', defaultMessage: 'Close and keep draft' })}</button></div>
      <p className="text-sm text-text-secondary">{intl.formatMessage({ id: 'agentDrafts.newAgentsAgentsNewTeamsTeamsSaving', defaultMessage: 'New agents: {agents} · New teams: {teams}. Saving does not select or run them or install skills or tools.' }, { agents: review.profiles.length, teams: review.teams.length })}</p>
      <fieldset disabled={busy || unknownAck} className="space-y-5">
        {review.profiles.map((profile, index) => <details key={profile.id} open className="rounded-lg border border-border-primary p-4">
          <summary className="cursor-pointer text-sm font-medium">{intl.formatMessage({ id: 'agentDrafts.newAgentName', defaultMessage: 'New agent: {name}' }, { name: profile.name })}</summary><div className="mt-3 space-y-4">
            <div className="flex items-center gap-3"><AgentAvatar avatar={profile.avatar} /><select aria-label={intl.formatMessage({ id: 'agentDrafts.avatarForNewAgentNumber', defaultMessage: 'Avatar for new agent {number}' }, { number: index + 1 })} className={agentFieldClass} value={profile.avatar} onChange={event => update({ profiles: review.profiles.map((item, i) => i === index ? { ...item, avatar: event.target.value } : item) })}>
              {[...new Set([profile.avatar, ...avatars])].map(avatar => <option key={avatar} value={avatar}>{avatarLabel(avatar)}</option>)}
            </select></div>
            <label className="block space-y-2 text-sm">{intl.formatMessage({ id: 'agentDrafts.name', defaultMessage: 'Name' })}<input required className={agentFieldClass} maxLength={80} value={profile.name} onChange={event => update({ profiles: review.profiles.map((item, i) => i === index ? { ...item, name: event.target.value } : item) })} /></label>
            <label className="block space-y-2 text-sm">{intl.formatMessage({ id: 'agentDrafts.roleInstructions', defaultMessage: 'Role instructions' })}<textarea required className={agentFieldClass} rows={5} maxLength={32000} value={profile.prompt} onChange={event => update({ profiles: review.profiles.map((item, i) => i === index ? { ...item, prompt: event.target.value } : item) })} /></label>
            <AgentConfigurationFields profile={profile} catalog={catalog} onChange={change => update({ profiles: review.profiles.map((item, i) => i === index ? mergeAgentProfileChange(item, change) : item) })} />
          </div></details>)}
        {review.teams.map(team => <section key={team.id} className="space-y-4">
          <h3 className="text-base font-medium">{intl.formatMessage({ id: 'agentDrafts.newTeam', defaultMessage: 'New team' })}</h3>
          <label className="flex items-center gap-3 text-sm"><AgentAvatar avatar={team.avatar} />{intl.formatMessage({ id: 'agentDrafts.teamAvatar', defaultMessage: 'Team avatar' })}<select className={agentFieldClass} value={team.avatar} onChange={event => update({ teams: [{ ...team, avatar: event.target.value }] })}>{[...new Set([team.avatar, ...avatars])].map(avatar => <option key={avatar} value={avatar}>{avatarLabel(avatar)}</option>)}</select></label>
          <label className="block space-y-2 text-sm">{intl.formatMessage({ id: 'agentDrafts.teamName', defaultMessage: 'Team name' })}<input required className={agentFieldClass} maxLength={80} value={team.name} onChange={event => update({ teams: [{ ...team, name: event.target.value }] })} /></label>
          <label className="block space-y-2 text-sm">{intl.formatMessage({ id: 'agentDrafts.teamDescription', defaultMessage: 'Team description' })}<textarea className={agentFieldClass} rows={2} maxLength={512} value={team.description} onChange={event => update({ teams: [{ ...team, description: event.target.value }] })} /></label>
          <label className="block space-y-2 text-sm">{intl.formatMessage({ id: 'agentDrafts.collaborationInstructions', defaultMessage: 'Collaboration instructions' })}<textarea className={agentFieldClass} rows={4} maxLength={16000} value={team.instructions} onChange={event => update({ teams: [{ ...team, instructions: event.target.value }] })} /></label>
          <details><summary className="cursor-pointer text-sm">{intl.formatMessage({ id: 'agentDrafts.tagsAndExampleTasks', defaultMessage: 'Tags and example tasks' })}</summary><div className="mt-3 space-y-3"><AgentStringList label={intl.formatMessage({ id: 'agentDrafts.teamTags', defaultMessage: 'Team tags' })} value={team.tags} onChange={tags => update({ teams: [{ ...team, tags }] })} /><AgentStringList label={intl.formatMessage({ id: 'agentDrafts.exampleTeamTasks', defaultMessage: 'Example team tasks' })} value={team.examples} onChange={examples => update({ teams: [{ ...team, examples }] })} /></div></details>
          {position(team, team.main, true)}{team.members.map(slot => position(team, slot, false))}
        </section>)}
      </fieldset>
      {unknownAck && <p className="text-xs text-text-secondary">{intl.formatMessage({ id: 'agentDrafts.lastSaveUnconfirmedRetryTheOriginalAction', defaultMessage: 'Last save unconfirmed. Retry the original action and keep this content until confirmed.' })}</p>}
      <div className="flex flex-wrap items-center justify-end gap-3 border-t border-border-primary pt-4">
        <button type="button" disabled={busy || unknownAck} className={buttonClass} onClick={() => setDiscard(value => !value)}>{intl.formatMessage({ id: 'agentDrafts.discardDraft', defaultMessage: 'Discard draft' })}</button>
        <button type="submit" disabled={busy} className={buttonClass}>{unknownAck ? intl.formatMessage({ id: 'agentDrafts.retrySaveConfirmation', defaultMessage: 'Retry save confirmation' }) : intl.formatMessage({ id: 'agentDrafts.confirmSave', defaultMessage: 'Confirm save' })}</button>
      </div>
      {discard && <div className="flex flex-wrap items-center gap-3 text-sm"><p>{intl.formatMessage({ id: 'agentDrafts.discardThisDraftExistingAgentsAndTeams', defaultMessage: 'Discard this draft? Existing agents and teams will be kept.' })}</p><button type="button" disabled={busy} className={buttonClass} onClick={() => void run(async current => {
        const result = await teamRequest<{ draft: AgentConfigurationDraft }>('discard-draft', { id: review.source.id, expectedRevision: review.source.revision });
        if (current !== generation.current) return;
        if (result.draft.status === 'applied') { window.dispatchEvent(new Event(AppEvents.AGENT_PROFILES_CHANGED)); onSaved(); }
        setDrafts(items => items.filter(item => item.id !== review.source.id)); reviews.delete(review.source.id); setReview(undefined); setDiscard(false);
        setNotice(result.draft.status === 'applied' ? intl.formatMessage({ id: 'agentDrafts.draftAlreadySavedSharedSettingsWereKept', defaultMessage: 'Draft already saved. Shared settings were kept.' }) : intl.formatMessage({ id: 'agentDrafts.draftDiscarded', defaultMessage: 'Draft discarded.' }));
      })}>{intl.formatMessage({ id: 'agentDrafts.confirmDiscard', defaultMessage: 'Confirm discard' })}</button><button type="button" className={buttonClass} onClick={() => setDiscard(false)}>{intl.formatMessage({ id: 'agentDrafts.keep', defaultMessage: 'Keep' })}</button></div>}
    </form> : <>
      <div className="flex items-center justify-between gap-3"><p className="text-sm text-text-secondary">{intl.formatMessage({ id: 'agentDrafts.describeTheAgentOrTeamInChat', defaultMessage: 'Describe the agent or team in chat, then review and save the draft here.' })}</p><button type="button" disabled={busy} className={buttonClass} onClick={() => { void load(); void onRefresh?.(); }}>{intl.formatMessage({ id: 'agentDrafts.refresh', defaultMessage: 'Refresh' })}</button></div>
      {!drafts.length && <p className="py-10 text-center text-sm text-text-secondary">{intl.formatMessage({ id: 'agentDrafts.noPendingDraftsDraftsAreNeverPublished', defaultMessage: 'No pending drafts. Drafts are never published or run automatically.' })}</p>}
      {drafts.map(draft => <article key={draft.id} className="flex items-center justify-between gap-3 rounded-xl border border-border-primary p-4"><div className="min-w-0"><h3 className="truncate text-sm font-medium">{draft.teams[0]?.name ?? draft.profiles[0]?.name}</h3><p className="mt-1 text-xs text-text-secondary">{intl.formatMessage({ id: 'agentDrafts.newAgentsAgentsNewTeamsTeamsPending', defaultMessage: 'New agents: {agents} · New teams: {teams} · Pending' }, { agents: draft.profiles.length, teams: draft.teams.length })}</p></div><button type="button" disabled={busy} className={buttonClass} onClick={() => void open(draft)}>{intl.formatMessage({ id: 'agentDrafts.reviewDraft', defaultMessage: 'Review draft' })}</button></article>)}
    </>}
  </section>;
}
