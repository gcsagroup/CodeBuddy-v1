import { useCallback, useEffect, useRef, useState, type SetStateAction } from 'react';
import { ArrowLeft, Check, ImagePlus, Loader2, Plus, Trash2, Users } from 'lucide-react';
import { buttonVariants } from '../ui/button';
import { AgentAvatar, readAvatar } from './AgentAvatar';
import { AgentConfigurationFields, AgentStringList, agentFieldClass } from './AgentConfigurationFields';
import { teamRequest, type AgentCatalog, type AgentProfile, type AgentSelection, type AgentTeam, type AgentTeamDraft, type TeamSlot, type TeamSlotDraft } from './agentApi';
import { setNextChatAgent } from '../../utils/nextChatAgent';
import { AppEvents } from '../../constants/events';
import { notifyAgentSelectionReceipt } from './agentSelectionReceipt';

const buttonClass = buttonVariants({ variant: 'outline', size: 'sm' });
type Editor = { draft: AgentTeamDraft; sources: Record<string, AgentProfile> };
type SaveOperation = { content: string; id: string; draft: AgentTeamDraft; confirmed?: AgentTeam };
// Unsent window-local edits survive tab/route changes, including a lost ACK.
// These are drafts and save receipts, never an adopted or executing team.
const editorDrafts = new Map<string, Editor>();
const saveOperations = new Map<string, SaveOperation>();
const roleReference = (profile: AgentProfile) => {
  if (!profile.id || !profile.revision) throw new Error('角色尚未保存，请先保存角色。');
  return { id: profile.id, revision: profile.revision };
};
function teamEditor(team: AgentTeam, copy = false): Editor {
  const slots = [team.main, ...team.members];
  const position = (slot: TeamSlot): TeamSlotDraft => ({ id: slot.id, role: roleReference(slot.profile), duty: slot.duty,
    overrides: structuredClone(slot.overrides), ...(copy ? { copyFrom: { teamId: team.id, revision: team.revision, slotId: slot.id } } : {}) });
  return { draft: { ...structuredClone(team), id: copy ? crypto.randomUUID() : team.id, revision: copy ? 0 : team.revision,
    name: copy ? `${team.name.slice(0, 76)} 副本` : team.name, main: position(team.main), members: team.members.map(position) },
    sources: Object.fromEntries(slots.map(slot => [slot.id, structuredClone(slot.profile)])) };
}
function slotPreview(source: AgentProfile, slot: TeamSlotDraft): AgentProfile {
  // This is an editor preview only. Host derives and validates the saved value.
  return { ...source, ...slot.overrides,
    ...(slot.overrides.inference ? { inference: { ...source.inference, ...slot.overrides.inference } } : {}),
    ...(slot.overrides.capabilityModes ? { capabilityModes: { ...source.capabilityModes, ...slot.overrides.capabilityModes } } : {}) };
}

export function AgentTeams({ active, reloadToken = 0, catalog, profiles, avatars, sessionId, target, onReturn, onSingleUse, onCopyRole }: {
  active: boolean;
  reloadToken?: number;
  avatars: string[];
  catalog: AgentCatalog; profiles: AgentProfile[]; sessionId: string | null; target?: AgentSelection;
  onReturn: () => void; onSingleUse: () => void; onCopyRole: (profile: AgentProfile) => void;
}) {
  const generation = useRef(0), inFlight = useRef(false), form = useRef<globalThis.HTMLFormElement>(null);
  const loadedToken = useRef(reloadToken);
  const avatarInput = useRef<HTMLInputElement>(null);
  const draftScope = sessionId ?? 'new-chat';
  const operation = useRef<SaveOperation | undefined>(saveOperations.get(draftScope));
  const [teams, setTeams] = useState<AgentTeam[]>([]), [presets, setPresets] = useState<AgentTeam[]>([]);
  const [editor, setEditorState] = useState<Editor | undefined>(() => editorDrafts.get(draftScope));
  const editorRef = useRef(editor);
  const setEditor = (update: SetStateAction<Editor | undefined>) => {
    const next = typeof update === 'function' ? update(editorRef.current) : update;
    editorRef.current = next;
    if (next) editorDrafts.set(draftScope, next); else { editorDrafts.delete(draftScope); saveOperations.delete(draftScope); operation.current = undefined; }
    setEditorState(next);
  };
  const [query, setQuery] = useState(''), [busy, setBusy] = useState(false), [loaded, setLoaded] = useState(false);
  const [error, setError] = useState(''), [notice, setNotice] = useState(''), [deleteId, setDeleteId] = useState<string>();
  const load = useCallback(async () => {
    const current = ++generation.current;
    setBusy(true); setError('');
    try {
      const result = await teamRequest<{ teams: AgentTeam[]; presets: AgentTeam[] }>('list');
      if (current === generation.current) { setTeams(result.teams); setPresets(result.presets); setLoaded(true); }
    } catch (cause) { if (current === generation.current) setError(cause instanceof Error ? cause.message : '团队加载失败，请重试。'); }
    finally { if (current === generation.current) setBusy(false); }
  }, []);
  useEffect(() => { if (active && (!loaded || loadedToken.current !== reloadToken)) { loadedToken.current = reloadToken; void load(); } }, [active, loaded, load, reloadToken]);
  useEffect(() => () => { generation.current++; }, []);
  async function run(action: (current: number) => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true; const current = generation.current;
    setBusy(true); setError(''); setNotice('');
    try { await action(current); }
    catch (cause) { if (current === generation.current) setError(cause instanceof Error ? cause.message : '操作失败，请重试。'); }
    finally { inFlight.current = false; if (current === generation.current) setBusy(false); }
  }
  async function apply(team: AgentTeam, current: number, slotId?: string) {
    if (current !== generation.current) return;
    if (slotId) {
      setNextChatAgent({ kind: 'team', id: team.id, revision: team.revision, slotId });
      onSingleUse(); return;
    }
    if (sessionId) {
      if (!target || target.legacy) throw new Error('请先读取目标对话；旧工作区角色需要先转换。');
      const result = await teamRequest<{ selection: AgentSelection }>('select', { sessionId, id: team.id, revision: team.revision, expectedRevision: target.revision });
      notifyAgentSelectionReceipt(sessionId, target, result.selection);
    } else setNextChatAgent({ kind: 'team', id: team.id, revision: team.revision, ...(slotId ? { slotId } : {}) });
    if (current === generation.current) onReturn();
  }
  async function save(alsoApply: boolean) {
    if (!editor) return;
    const pending = editor;
    await run(async current => {
      const content = JSON.stringify(pending.draft), prior = operation.current;
      let saved = prior?.confirmed && (prior.content === content || JSON.stringify(teamEditor(prior.confirmed).draft) === content) ? prior.confirmed : undefined;
      if (!saved) {
        if (prior && !prior.confirmed && prior.content !== content) throw new Error('请先确认上一次保存，当前草稿不会另建对象。');
        if (!prior || prior.confirmed || prior.content !== content) {
          operation.current = { content, id: crypto.randomUUID(), draft: structuredClone(pending.draft) };
          saveOperations.set(draftScope, operation.current);
        }
        const saveOperation = operation.current!;
        try {
          const result = await teamRequest<{ teams: AgentTeam[] }>('save-batch', { operationId: saveOperation.id, profiles: [], teams: [saveOperation.draft] });
          saved = result.teams[0]; saveOperation.confirmed = saved;
        } catch (cause) {
          const rejected = cause && typeof cause === 'object' && 'code' in cause && cause.code === -32602;
          if (rejected) { operation.current = undefined; saveOperations.delete(draftScope); }
          throw cause;
        }
      }
      window.dispatchEvent(new Event(AppEvents.AGENT_PROFILES_CHANGED));
      if (current !== generation.current) return;
      setTeams(items => [...items.filter(team => team.id !== saved.id), saved]);
      setEditor(teamEditor(saved));
      if (alsoApply) {
        try { await apply(saved, current); }
        catch (cause) { if (current === generation.current) setNotice('团队已保存，尚未应用。'); throw cause; }
      } else { setEditor(undefined); setNotice('团队已保存，可在聊天中选用。'); }
    });
  }
  const canApply = !busy && (!sessionId || Boolean(target && !target.legacy));
  function updateMetadata(change: Partial<AgentTeamDraft>) { setEditor(value => value ? { ...value, draft: { ...value.draft, ...change } } : value); }
  function updateSlot(id: string, change: Partial<TeamSlotDraft>, source?: AgentProfile) {
    setEditor(value => {
      if (!value) return value;
      const patch = (slot: TeamSlotDraft) => slot.id === id ? { ...slot, ...change } : slot;
      return { sources: source ? { ...value.sources, [id]: source } : value.sources,
        draft: { ...value.draft, main: patch(value.draft.main), members: value.draft.members.map(patch) } };
    });
  }
  function renderSlot(slot: TeamSlotDraft, main: boolean) {
    const source = editor?.sources[slot.id];
    if (!source) return <p role="alert">角色来源缺失，请重新选择角色。</p>;
    const latest = profiles.find(profile => profile.id === slot.role.id), effective = slotPreview(source, slot);
    return <section key={slot.id} className="space-y-3 border-t border-border-primary py-4" aria-label={main ? '主智能体位置' : `成员位置 ${effective.name}`}>
      <div className="flex items-center justify-between gap-3"><h3 className="flex min-w-0 items-center gap-2 text-sm font-medium"><AgentAvatar avatar={effective.avatar} className="size-6 shrink-0" /><span className="truncate">{main ? '主智能体' : effective.name}</span></h3>
        {!main && <button type="button" className={buttonClass} aria-label={`移除成员 ${effective.name}`} onClick={() => updateMetadata({ members: editor!.draft.members.filter(member => member.id !== slot.id) })}><Trash2 size={14} />移除</button>}
      </div>
      <label className="block space-y-2 text-sm">{main ? '主智能体角色' : '成员角色'}<select className={agentFieldClass} value={slot.role.id} onChange={e => {
        const next = profiles.find(profile => profile.id === e.target.value);
        if (next) updateSlot(slot.id, { role: roleReference(next), overrides: {}, copyFrom: undefined }, next);
      }}>
        {!latest && <option value={slot.role.id}>{source.name}（已删除，需替换）</option>}
        {profiles.map(profile => <option key={profile.id} value={profile.id}>{profile.name}</option>)}
      </select></label>
      <div className="flex flex-wrap items-center gap-3 text-xs text-text-secondary"><span>已采用角色版本 {slot.role.revision}</span>{latest && latest.revision !== slot.role.revision && <button type="button" className="underline underline-offset-2" onClick={() => updateSlot(slot.id, { role: roleReference(latest), copyFrom: undefined }, latest)}>采用最新版本 {latest.revision}</button>}</div>
      <label className="block space-y-2 text-sm">本队分工<textarea className={agentFieldClass} maxLength={4000} rows={2} value={slot.duty} onChange={e => updateSlot(slot.id, { duty: e.target.value })} placeholder="说明这个位置负责什么，不会改变公共角色。" /></label>
      <details><summary className="cursor-pointer text-sm">本队设置{Object.keys(slot.overrides).length ? ' · 有覆盖' : ' · 使用角色设置'}</summary>
        <div className="mt-3 space-y-4 pl-3">
          <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs text-text-secondary">只影响本队这个位置，保存后才生效。</p><button type="button" disabled={!Object.keys(slot.overrides).length} className="text-xs underline underline-offset-2 disabled:opacity-50" onClick={() => updateSlot(slot.id, { overrides: {} })}>恢复全部角色设置</button></div>
          <label className="block space-y-2 text-sm">位置名称<input className={agentFieldClass} required maxLength={80} value={effective.name} onChange={e => updateSlot(slot.id, { overrides: { ...slot.overrides, name: e.target.value } })} /></label>
          <label className="block space-y-2 text-sm">本队角色指令<textarea required className={agentFieldClass} rows={4} maxLength={32000} value={effective.prompt} onChange={e => updateSlot(slot.id, { overrides: { ...slot.overrides, prompt: e.target.value } })} /></label>
          <AgentConfigurationFields catalog={catalog} profile={effective} member={!main} teamPosition onChange={change => {
            const overrides = { ...slot.overrides, ...change,
              ...(change.inference ? { inference: { ...slot.overrides.inference, ...change.inference } } : {}),
              ...(change.capabilityModes ? { capabilityModes: { ...slot.overrides.capabilityModes, ...change.capabilityModes } } : {}) };
            // Turning independent inference off restores this role's fields;
            // null inside inference remains explicit caller inheritance.
            if (Object.prototype.hasOwnProperty.call(change, 'inference') && change.inference === undefined) delete overrides.inference;
            updateSlot(slot.id, { overrides });
          }} />
          <div className="flex flex-wrap gap-3 text-xs">{[...new Set([...Object.keys(slot.overrides).filter(key => key !== 'capabilityModes'), ...Object.keys(slot.overrides.capabilityModes ?? {})])].map(key => <button key={key} type="button" className="underline underline-offset-2" onClick={() => {
            const overrides = { ...slot.overrides }; delete overrides[key as keyof typeof overrides];
            if (['skills', 'tools', 'mcpServers'].includes(key)) {
              const modes = { ...overrides.capabilityModes }; delete modes[key as keyof typeof modes];
              if (Object.keys(modes).length) overrides.capabilityModes = modes; else delete overrides.capabilityModes;
              if (key === 'mcpServers') delete overrides.mcpTools;
            }
            updateSlot(slot.id, { overrides });
          }}>恢复{({ inference: '模型与思考', capabilityModes: '能力范围', mcpTools: 'MCP 工具', prompt: '角色指令', name: '名称', skills: '技能', tools: '内置工具', mcpServers: '服务', delegation: '委派', avatar: '头像', capabilities: '能力设置' } as Record<string, string>)[key] ?? key}</button>)}</div>
          {slot.overrides.inference && <div className="flex gap-3 text-xs">{(['model', 'thinkingEffort'] as const).filter(key => Object.prototype.hasOwnProperty.call(slot.overrides.inference, key)).map(key => <button type="button" key={key} className="underline underline-offset-2" onClick={() => {
            const inference = { ...slot.overrides.inference }; delete inference[key];
            updateSlot(slot.id, { overrides: { ...slot.overrides, inference } });
          }}>{key === 'model' ? '恢复角色模型' : '恢复角色思考'}</button>)}</div>}
        </div>
      </details>
    </section>;
  }
  const matching = (values: AgentTeam[]) => values.filter(team => !query.trim() || `${team.name} ${team.description} ${team.tags.join(' ')}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  function renderTeams(values: AgentTeam[], preset: boolean) {
    return <div className="divide-y divide-border-primary rounded-xl border border-border-primary">{values.map(team => <article key={team.id} className="space-y-3 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-start gap-3"><span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-background-secondary"><AgentAvatar avatar={team.avatar} /></span><div className="min-w-0"><h3 className="break-words text-sm font-semibold">{team.name}</h3><p className="mt-1 line-clamp-2 text-sm text-text-secondary">{team.description}</p></div></div>
        <button type="button" className={buttonClass} disabled={!canApply} aria-label={`使用团队 ${team.name}`} onClick={() => void run(current => apply(team, current))}>使用团队</button>
      </div>
      <p className="text-xs text-text-secondary">主智能体：{team.main.overrides.name ?? team.main.profile.name} · {team.members.length} 位可用成员 · 按需参与</p>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs"><button type="button" disabled={busy} onClick={() => { setEditor(teamEditor(team, preset)); setError(''); setNotice(''); }}>{preset ? '复制并自定义' : '编辑团队'}</button>
        {!preset && <><button type="button" disabled={busy} onClick={() => setEditor(teamEditor(team, true))}>复制团队</button><button type="button" disabled={busy} aria-label={`删除团队 ${team.name}`} onClick={() => setDeleteId(team.id)}>删除</button></>}
      </div>
      <details><summary className="cursor-pointer text-xs text-text-secondary">查看成员与分工</summary><div className="mt-2 max-h-64 divide-y divide-border-primary overflow-y-auto">{[team.main, ...team.members].map(slot => <div key={slot.id} className="flex flex-wrap items-center gap-2 py-2 text-xs">
        <AgentAvatar avatar={slot.overrides.avatar ?? slot.profile.avatar} className="size-5 shrink-0" /><span className="min-w-0 flex-1 break-words">{slot.overrides.name ?? slot.profile.name}{slot.id === team.main.id ? '（主智能体）' : ''}<span className="mt-1 block text-text-secondary">{slot.duty}</span></span>
        <button type="button" disabled={!canApply} onClick={() => void run(current => apply(team, current, slot.id))}>单独使用</button><button type="button" disabled={busy} onClick={() => void run(async current => {
          const result = await teamRequest<{ profile: AgentProfile }>('position', { id: team.id, revision: team.revision, slotId: slot.id });
          if (current === generation.current) onCopyRole(result.profile);
        })}>另存智能体</button>
      </div>)}</div></details>
      {deleteId === team.id && <div className="space-y-2 text-sm"><p>删除团队？角色和已有对话保留，新任务将不能再调用此团队。</p><div className="flex gap-4"><button type="button" disabled={busy} onClick={() => void run(async current => {
        await teamRequest('delete', { id: team.id, expectedRevision: team.revision });
        window.dispatchEvent(new Event(AppEvents.AGENT_PROFILES_CHANGED));
        if (current === generation.current) { setTeams(items => items.filter(item => item.id !== team.id)); setDeleteId(undefined); }
      })}>确认删除</button><button type="button" onClick={() => setDeleteId(undefined)}>取消删除</button></div></div>}
    </article>)}</div>;
  }
  return <section className="space-y-4" aria-label="智能体团队">
    {error && <p role="alert" className="text-sm text-text-danger">{error} <button type="button" disabled={busy} className="underline" onClick={() => void load()}>重新加载</button></p>}
    {notice && <p role="status" className="text-sm">{notice}</p>}
    {operation.current && !operation.current.confirmed && !busy && <p role="status" className="text-sm">保存尚未确认，草稿已保留。<button type="button" className="ml-2 underline" onClick={() => void save(false)}>重试同一保存</button></p>}
    {busy && <p role="status" className="flex items-center gap-2 text-sm text-text-secondary"><Loader2 size={15} className="animate-spin" />正在处理…</p>}
    {editor ? <form ref={form} className="space-y-5" onSubmit={event => { event.preventDefault(); void save(true); }}>
      <fieldset disabled={busy || Boolean(operation.current && !operation.current.confirmed)} className="space-y-5">
        <div className="flex items-center justify-between"><h2 className="text-base font-medium">{editor.draft.revision ? '编辑团队' : '创建团队'}</h2><button type="button" className={buttonClass} onClick={() => setEditor(undefined)}><ArrowLeft size={14} />返回团队列表</button></div>
        <label className="block space-y-2 text-sm">团队名称<input required maxLength={80} className={agentFieldClass} value={editor.draft.name} onChange={e => updateMetadata({ name: e.target.value })} /></label>
        <div className="flex flex-wrap items-center gap-3"><AgentAvatar avatar={editor.draft.avatar} className="size-10 shrink-0" /><details><summary className="cursor-pointer text-sm">更换团队头像</summary><div className="mt-2 flex max-h-40 flex-wrap gap-2 overflow-y-auto" aria-label="团队头像">{avatars.map(avatar => <button key={avatar} type="button" aria-label={`团队头像 ${avatar.startsWith('data:') ? '自定义图片' : avatar}`} aria-pressed={editor.draft.avatar === avatar} className="flex size-10 items-center justify-center rounded-lg border border-border-primary hover:bg-background-secondary" onClick={() => updateMetadata({ avatar })}><AgentAvatar avatar={avatar} /></button>)}</div></details><button type="button" className={buttonClass} onClick={() => avatarInput.current?.click()}><ImagePlus size={15} />上传头像</button>
          <input ref={avatarInput} type="file" className="hidden" aria-label="团队头像图片文件" accept="image/png,image/jpeg,image/webp" onChange={event => {
            const file = event.target.files?.[0]; event.target.value = '';
            if (file) void run(async current => { const avatar = await readAvatar(file); if (current === generation.current) updateMetadata({ avatar }); });
          }} />
        </div>
        <label className="block space-y-2 text-sm">团队说明<textarea rows={2} maxLength={512} className={agentFieldClass} value={editor.draft.description} onChange={e => updateMetadata({ description: e.target.value })} /></label>
        <label className="block space-y-2 text-sm">协作指令<textarea rows={4} maxLength={16000} className={agentFieldClass} value={editor.draft.instructions} onChange={e => updateMetadata({ instructions: e.target.value })} placeholder="说明怎样分工、如何交接和检查结果。" /></label>
        <details><summary className="cursor-pointer text-sm">标签与示例任务</summary><div className="mt-3 grid gap-4 md:grid-cols-2"><label className="space-y-2 text-sm">标签（每行一个）<AgentStringList label="团队标签" value={editor.draft.tags} onChange={tags => updateMetadata({ tags })} /></label><label className="space-y-2 text-sm">示例任务（每行一个）<AgentStringList label="团队示例任务" value={editor.draft.examples} onChange={examples => updateMetadata({ examples })} /></label></div></details>
        {renderSlot(editor.draft.main, true)}
        <div className="flex items-center justify-between"><h2 className="text-base font-medium">团队成员（{editor.draft.members.length}）</h2><button type="button" disabled={!profiles.length || editor.draft.members.length >= 32} className={buttonClass} onClick={() => {
          const source = profiles[0], id = crypto.randomUUID();
          setEditor(value => value ? { draft: { ...value.draft, members: [...value.draft.members, { id, role: roleReference(source), duty: '', overrides: {} }] }, sources: { ...value.sources, [id]: source } } : value);
        }}><Plus size={14} />添加成员</button></div>
        {editor.draft.members.map(slot => renderSlot(slot, false))}
        <p className="text-xs text-text-secondary">成员只在需要时启动，使用父对话允许的权限。修改公共角色不会自动替换团队已采用的版本。</p>
        <div className="flex flex-wrap items-center justify-end gap-3 border-t border-border-primary pt-4"><button type="button" className={buttonClass} onClick={() => { if (form.current?.reportValidity()) void save(false); }}>仅保存</button><button type="submit" disabled={!canApply} className={buttonClass}><Check size={15} />保存并应用</button></div>
      </fieldset>
    </form> : <>
      <div className="flex flex-wrap items-center justify-between gap-3"><label className="min-w-48 flex-1"><span className="sr-only">搜索团队</span><input type="search" placeholder="搜索团队" className={agentFieldClass} value={query} onChange={e => setQuery(e.target.value)} /></label><button type="button" className={buttonClass} disabled={!loaded || busy || !profiles.length} onClick={() => {
        const source = profiles[0];
        setEditor({ draft: { id: crypto.randomUUID(), revision: 0, name: '', avatar: source.avatar, description: '', instructions: '', tags: [], examples: [], main: { id: 'main', role: roleReference(source), duty: '', overrides: {} }, members: [] }, sources: { main: source } });
      }}><Plus size={15} />新建团队</button></div>
      {matching(presets).length > 0 && <section className="space-y-3"><h2 className="text-base font-medium">默认团队</h2>{renderTeams(matching(presets), true)}</section>}
      {matching(teams).length > 0 && <section className="space-y-3"><h2 className="text-base font-medium">我的团队</h2>{renderTeams(matching(teams), false)}</section>}
      {loaded && !matching([...presets, ...teams]).length && <div className="py-12 text-center text-text-secondary"><Users size={28} className="mx-auto mb-3" /><p className="text-sm">{query ? '没有匹配的团队' : '选择已有智能体，组成你的第一个团队。'}</p></div>}
    </>}
  </section>;
}
