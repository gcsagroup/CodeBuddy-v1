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
    } catch (cause) { if (current === generation.current && request === listGeneration.current) setError(cause instanceof Error ? cause.message : '草稿读取失败。'); }
  }, []);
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
    catch (cause) { if (current === generation.current) setError(cause instanceof Error ? cause.message : '操作失败，请重试。'); }
    finally { pending.current = false; listGeneration.current++; if (current === generation.current) setBusy(false); }
  }
  async function open(source: AgentConfigurationDraft) {
    await run(async current => {
      const latest = await teamRequest<{ draft: AgentConfigurationDraft; result?: SaveResult }>('draft', { id: source.id });
      if (current !== generation.current) return;
      if (latest.draft.status !== 'pending') {
        reviews.delete(source.id);
        if (latest.draft.status === 'applied') { window.dispatchEvent(new Event(AppEvents.AGENT_PROFILES_CHANGED)); onSaved(); }
        setNotice(latest.draft.status === 'applied' ? `此草稿已保存：${[...(latest.result?.profiles ?? []), ...(latest.result?.teams ?? [])].map(item => item.name).join('、')}。尚未自动选用。` : '此草稿已丢弃。');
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
      if (captured.operation.content !== content) throw new Error('请先确认上一次保存，不能用同一操作提交不同内容。');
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
      setNotice(`已保存${result.profiles.length ? ` ${result.profiles.length} 个智能体` : ''}${result.teams.length ? `、${result.teams.length} 个团队` : ''}，可在“智能体”或“团队”中单独选用；没有启动任务。`);
    });
  }
  const sources = [...profiles, ...(review?.profiles ?? []).map(profile => ({ ...profile, revision: 1 }))];
  const roleLabel = (profile: AgentProfile) => profile.name + (review?.profiles.some(item => item.id === profile.id) ? '（本次新增）' : '（已有角色）');
  const avatarLabel = (avatar: string) => avatar === 'app-logo' ? '应用图标' : avatar.startsWith('data:') ? '自定义图片' : avatar;
  function position(team: AgentTeamDraft, slot: TeamSlotDraft, main: boolean) {
    const latest = sources.find(profile => profile.id === slot.role.id);
    const source = latest?.revision === slot.role.revision ? latest : undefined;
    const effective = source ? mergeAgentProfileChange(source, slot.overrides) : undefined;
    const patch = (change: Partial<TeamSlotDraft>) => update({ teams: [{ ...team,
      main: team.main.id === slot.id ? { ...team.main, ...change } : team.main,
      members: team.members.map(item => item.id === slot.id ? { ...item, ...change } : item) }] });
    return <section key={slot.id} className="space-y-3 border-t border-border-primary pt-4">
      <label className="block space-y-2 text-sm">{main ? '主智能体' : '成员'}<select className={agentFieldClass} value={slot.role.id} onChange={event => {
        const next = sources.find(profile => profile.id === event.target.value);
        if (next?.id && next.revision) patch({ role: { id: next.id, revision: next.revision }, overrides: {} });
      }}><option value={slot.role.id}>{source ? roleLabel(source) : latest ? `${latest.name}（来源已变化）` : '来源已删除，请替换'} · 已选版本 {slot.role.revision}</option>
        {sources.filter(profile => profile.id !== slot.role.id).map(profile => <option key={profile.id} value={profile.id}>{roleLabel(profile)}</option>)}
      </select></label>
      {latest && latest.revision !== slot.role.revision && <div className="space-y-2 text-xs text-text-secondary"><p>已选旧版本无法在当前目录中预览；未确认前，不会把最新设置当作本队已采用的配置。</p><button type="button" className="underline" onClick={() => patch({ role: { id: latest.id!, revision: latest.revision! } })}>来源已变化，确认采用版本 {latest.revision}</button></div>}
      <label className="block space-y-2 text-sm">本队分工<textarea className={agentFieldClass} rows={2} maxLength={4000} value={slot.duty} onChange={event => patch({ duty: event.target.value })} /></label>
      {effective && <details><summary className="cursor-pointer text-sm">本队设置 · 不修改公共角色</summary><div className="mt-3 space-y-4 pl-3">
        <button type="button" className="text-xs underline" onClick={() => patch({ overrides: {} })}>恢复角色设置</button>
        <label className="block space-y-2 text-sm">本队角色指令<textarea required className={agentFieldClass} rows={4} maxLength={32000} value={effective.prompt} onChange={event => patch({ overrides: { ...slot.overrides, prompt: event.target.value } })} /></label>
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
    {busy && <p role="status" className="flex gap-2 text-sm"><Loader2 size={16} className="animate-spin" />正在处理…</p>}
    {review ? <form ref={form} className="space-y-5 rounded-xl border border-border-primary p-5" onSubmit={event => { event.preventDefault(); void save(); }}>
      <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-base font-medium">检查候选草稿</h2><button type="button" disabled={busy} className={buttonClass} onClick={() => { setReview(undefined); setDiscard(false); }}><ArrowLeft size={14} />关闭并保留</button></div>
      <p className="text-sm text-text-secondary">将新增 {review.profiles.length} 个智能体、{review.teams.length} 个团队。确认只保存配置，不选用、不启动，也不安装技能或工具。</p>
      <fieldset disabled={busy || unknownAck} className="space-y-5">
        {review.profiles.map((profile, index) => <details key={profile.id} open className="rounded-lg border border-border-primary p-4">
          <summary className="cursor-pointer text-sm font-medium">新智能体：{profile.name}</summary><div className="mt-3 space-y-4">
            <div className="flex items-center gap-3"><AgentAvatar avatar={profile.avatar} /><select aria-label={`新智能体 ${index + 1} 头像`} className={agentFieldClass} value={profile.avatar} onChange={event => update({ profiles: review.profiles.map((item, i) => i === index ? { ...item, avatar: event.target.value } : item) })}>
              {[...new Set([profile.avatar, ...avatars])].map(avatar => <option key={avatar} value={avatar}>{avatarLabel(avatar)}</option>)}
            </select></div>
            <label className="block space-y-2 text-sm">名称<input required className={agentFieldClass} maxLength={80} value={profile.name} onChange={event => update({ profiles: review.profiles.map((item, i) => i === index ? { ...item, name: event.target.value } : item) })} /></label>
            <label className="block space-y-2 text-sm">角色指令<textarea required className={agentFieldClass} rows={5} maxLength={32000} value={profile.prompt} onChange={event => update({ profiles: review.profiles.map((item, i) => i === index ? { ...item, prompt: event.target.value } : item) })} /></label>
            <AgentConfigurationFields profile={profile} catalog={catalog} onChange={change => update({ profiles: review.profiles.map((item, i) => i === index ? mergeAgentProfileChange(item, change) : item) })} />
          </div></details>)}
        {review.teams.map(team => <section key={team.id} className="space-y-4">
          <h3 className="text-base font-medium">新团队</h3>
          <label className="flex items-center gap-3 text-sm"><AgentAvatar avatar={team.avatar} />团队头像<select className={agentFieldClass} value={team.avatar} onChange={event => update({ teams: [{ ...team, avatar: event.target.value }] })}>{[...new Set([team.avatar, ...avatars])].map(avatar => <option key={avatar} value={avatar}>{avatarLabel(avatar)}</option>)}</select></label>
          <label className="block space-y-2 text-sm">团队名称<input required className={agentFieldClass} maxLength={80} value={team.name} onChange={event => update({ teams: [{ ...team, name: event.target.value }] })} /></label>
          <label className="block space-y-2 text-sm">团队说明<textarea className={agentFieldClass} rows={2} maxLength={512} value={team.description} onChange={event => update({ teams: [{ ...team, description: event.target.value }] })} /></label>
          <label className="block space-y-2 text-sm">协作指令<textarea className={agentFieldClass} rows={4} maxLength={16000} value={team.instructions} onChange={event => update({ teams: [{ ...team, instructions: event.target.value }] })} /></label>
          <details><summary className="cursor-pointer text-sm">标签与示例任务</summary><div className="mt-3 space-y-3"><AgentStringList label="团队标签" value={team.tags} onChange={tags => update({ teams: [{ ...team, tags }] })} /><AgentStringList label="团队示例任务" value={team.examples} onChange={examples => update({ teams: [{ ...team, examples }] })} /></div></details>
          {position(team, team.main, true)}{team.members.map(slot => position(team, slot, false))}
        </section>)}
      </fieldset>
      {unknownAck && <p className="text-xs text-text-secondary">上次保存结果尚未确认。请重试原操作，确认前保留当前内容。</p>}
      <div className="flex flex-wrap items-center justify-end gap-3 border-t border-border-primary pt-4">
        <button type="button" disabled={busy || unknownAck} className={buttonClass} onClick={() => setDiscard(value => !value)}>丢弃草稿</button>
        <button type="submit" disabled={busy} className={buttonClass}>{unknownAck ? '重试确认保存' : '确认保存'}</button>
      </div>
      {discard && <div className="flex flex-wrap items-center gap-3 text-sm"><p>确认丢弃此候选？不会删除已有智能体或团队。</p><button type="button" disabled={busy} className={buttonClass} onClick={() => void run(async current => {
        const result = await teamRequest<{ draft: AgentConfigurationDraft }>('discard-draft', { id: review.source.id, expectedRevision: review.source.revision });
        if (current !== generation.current) return;
        if (result.draft.status === 'applied') { window.dispatchEvent(new Event(AppEvents.AGENT_PROFILES_CHANGED)); onSaved(); }
        setDrafts(items => items.filter(item => item.id !== review.source.id)); reviews.delete(review.source.id); setReview(undefined); setDiscard(false);
        setNotice(result.draft.status === 'applied' ? '此草稿已经保存，未删除公共配置。' : '草稿已丢弃。');
      })}>确认丢弃</button><button type="button" className={buttonClass} onClick={() => setDiscard(false)}>保留</button></div>}
    </form> : <>
      <div className="flex items-center justify-between gap-3"><p className="text-sm text-text-secondary">在聊天中描述需要的智能体或团队，生成候选后到这里检查和保存。</p><button type="button" disabled={busy} className={buttonClass} onClick={() => { void load(); void onRefresh?.(); }}>刷新</button></div>
      {!drafts.length && <p className="py-10 text-center text-sm text-text-secondary">暂无待确认草稿。候选不会自动发布或开始执行。</p>}
      {drafts.map(draft => <article key={draft.id} className="flex items-center justify-between gap-3 rounded-xl border border-border-primary p-4"><div className="min-w-0"><h3 className="truncate text-sm font-medium">{draft.teams[0]?.name ?? draft.profiles[0]?.name}</h3><p className="mt-1 text-xs text-text-secondary">{draft.profiles.length} 个新智能体 · {draft.teams.length} 个新团队 · 待确认</p></div><button type="button" disabled={busy} className={buttonClass} onClick={() => void open(draft)}>检查草稿</button></article>)}
    </>}
  </section>;
}
