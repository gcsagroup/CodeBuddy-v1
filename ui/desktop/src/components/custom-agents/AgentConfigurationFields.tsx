import { useEffect, useRef, useState } from 'react';
import { RecipeModelSelector } from '../recipes/shared/RecipeModelSelector';
import type { AgentProfile, AgentCatalog, AgentChoice, AgentEffort } from './agentApi';
import { acpReadModelThinkingSettings } from '../../acp/providers';
import { Brain, ChevronDown, Search, SlidersHorizontal } from 'lucide-react';
import '../ui/disclosure.css';

export const agentFieldClass = 'w-full min-w-0 rounded-lg border border-border-primary bg-background-primary px-3 py-2 text-sm text-text-primary placeholder:text-text-primary/70 focus:outline-none focus:ring-2 focus:ring-border-tertiary disabled:cursor-not-allowed disabled:opacity-50';

export function AgentStringList({ value, onChange, label, maxLength = 20000 }: { value: string[]; onChange: (value: string[]) => void; label: string; maxLength?: number }) {
  const [text, setText] = useState(value.join('\n'));
  const last = useRef(JSON.stringify(value));
  useEffect(() => {
    const next = JSON.stringify(value);
    if (next !== last.current) { last.current = next; setText(value.join('\n')); }
  }, [value]);
  return <textarea aria-label={label} maxLength={maxLength} rows={3} className={agentFieldClass} value={text} onChange={event => {
    setText(event.target.value);
    const parsed = event.target.value.split('\n').map(name => name.trim()).filter(Boolean);
    last.current = JSON.stringify(parsed); onChange(parsed);
  }} />;
}

export function mergeAgentProfileChange(profile: AgentProfile, change: Partial<AgentProfile>): AgentProfile {
  return { ...profile, ...change,
    ...(change.inference ? { inference: { ...profile.inference, ...change.inference } } : {}),
    ...(change.capabilityModes ? { capabilityModes: { ...profile.capabilityModes, ...change.capabilityModes } } : {}) };
}

export function AgentChoices({ title, choices, selected, onChange }: {
  title: string; choices: AgentChoice[]; selected: string[]; onChange: (values: string[]) => void;
}) {
  const [query, setQuery] = useState('');
  const entries: AgentChoice[] = [...choices, ...selected.filter(name => !choices.some(c => c.name === name)).map(name => ({ name, description: '当前不可用；保留配置，不会自动替换' }))];
  const visible = entries.filter(entry => `${entry.title ?? ''} ${entry.name} ${entry.description ?? ''}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  return <fieldset className="min-w-0 space-y-3 rounded-lg border border-border-primary p-3">
    <legend className="px-1 text-sm font-medium">{title}（{selected.length}）</legend>
    <div className="flex flex-wrap items-center gap-3"><label className="relative min-w-36 flex-1"><span className="sr-only">搜索{title}</span><Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-text-primary/80" aria-hidden="true" /><input type="search" className={`${agentFieldClass} py-1.5 pl-8`} placeholder={`搜索${title}`} value={query} onChange={event => setQuery(event.target.value)} /></label><div className="flex shrink-0 gap-3 text-xs"><button type="button" className="rounded px-1 py-1 hover:bg-background-secondary focus-visible:outline-2 focus-visible:outline-text-primary" onClick={() => onChange([...new Set([...selected, ...choices.map(c => c.name)])])}>全选</button><button type="button" className="rounded px-1 py-1 hover:bg-background-secondary focus-visible:outline-2 focus-visible:outline-text-primary" onClick={() => onChange([])}>清空</button></div></div>
    <div className="max-h-56 space-y-0.5 overflow-y-auto overscroll-contain">
      {!entries.length && <p className="text-sm text-text-secondary">暂无可用项，请先在工具箱中配置。</p>}
      {entries.length > 0 && !visible.length && <p className="px-2 py-4 text-sm text-text-primary/80">没有匹配项，已选内容仍保留。</p>}
      {visible.map(c => <label key={c.name} className="flex cursor-pointer items-start gap-2.5 rounded-md p-2 hover:bg-background-secondary focus-within:bg-background-secondary">
        <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-current" checked={selected.includes(c.name)} onChange={e => onChange(e.target.checked ? [...selected, c.name] : selected.filter(n => n !== c.name))} />
        <span className="min-w-0"><span className="block break-words text-sm">{c.title ?? c.name}</span>{!c.title && <span className="line-clamp-2 block text-xs leading-5 text-text-primary/80" title={c.description}>{c.description}</span>}</span>
      </label>)}
    </div>
  </fieldset>;
}

export function AgentConfigurationFields({ profile, catalog, onChange, member = false, teamPosition = false }: {
  profile: AgentProfile; catalog: AgentCatalog; onChange: (change: Partial<AgentProfile>) => void; member?: boolean; teamPosition?: boolean;
}) {
  const inference = profile.inference;
  const provider = inference?.model?.providerId, model = inference?.model?.modelId;
  const [thinking, setThinking] = useState<{ identity: string; options: AgentEffort[]; failed?: boolean }>();
  const modelIdentity = JSON.stringify([provider, model]);
  useEffect(() => {
    let active = true;
    if (provider && model) void acpReadModelThinkingSettings(provider, model).then(settings => {
      if (active) setThinking({ identity: modelIdentity, options: settings.options.map(option => option === 'off' ? 'none' : option) });
    }).catch(() => { if (active) setThinking({ identity: modelIdentity, options: [], failed: true }); });
    return () => { active = false; };
  }, [provider, model, modelIdentity]);
  const labels: Record<AgentEffort, string> = { default: '模型默认', none: '关闭思考', minimal: '最低', low: '低', medium: '中', high: '高', xhigh: '更高', max: '最高' };
  const options: AgentEffort[] = provider && model ? thinking?.identity === modelIdentity ? thinking.options : [] : Object.keys(labels) as AgentEffort[];
  const selected = inference?.thinkingEffort;
  return <div className="space-y-4">
    <details className="codepro-disclosure group/config border-t border-border-primary pt-4">
      <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-text-primary [&::-webkit-details-marker]:hidden"><Brain className="size-4 shrink-0 text-text-primary/80" aria-hidden="true" />模型与思考{inference ? ` · ${model || '沿用调用方'}` : ' · 沿用当前对话'}<ChevronDown className="ml-auto size-4 shrink-0 transition-transform duration-150 group-open/config:rotate-180 motion-reduce:transition-none" aria-hidden="true" /></summary>
      <div className="mt-4 space-y-4 rounded-lg bg-background-secondary/50 p-4">
        {(!teamPosition || !inference) && <label className="flex items-center justify-between gap-3 text-sm"><span>单独配置模型与思考</span><input type="checkbox" className="size-4 shrink-0 accent-current" checked={inference !== undefined} onChange={e => onChange({ inference: e.target.checked ? { model: null, thinkingEffort: null } : undefined })} /></label>}
        {inference && <>
          <p className="text-xs text-text-secondary">留空时沿用调用方；固定模型需同时选择连接和模型。配置不会授予额外权限，实际使用时会检查模型能力。</p>
          <RecipeModelSelector selectedProvider={inference.model?.providerId} selectedModel={inference.model?.modelId}
            onProviderChange={() => {}} onModelChange={model => onChange({ inference: { model: inference.model ? { ...inference.model, modelId: model ?? '' } : null } })}
            onSelectionChange={(provider, model) => onChange({ inference: { model: provider ? { providerId: provider, modelId: model ?? '' } : null } })} />
          <label className="block space-y-2 text-sm">思考强度<select className={agentFieldClass} value={selected === undefined ? 'automatic' : selected === null ? 'inherit' : selected} onChange={e => onChange({ inference: { thinkingEffort: e.target.value === 'inherit' ? null : e.target.value as AgentEffort } })}>
            {selected === undefined && <option value="automatic" disabled>自动（未单独指定）</option>}<option value="inherit">沿用调用方</option>
            {options.map(option => <option key={option} value={option}>{labels[option]}</option>)}
            {selected && !options.includes(selected) && <option value={selected} disabled>{labels[selected]}（当前不可用或尚未确认）</option>}
          </select></label>
          {provider && model && (thinking?.identity !== modelIdentity || thinking.failed || !options.length) && <p className="text-xs text-text-secondary">{thinking?.failed ? '暂时无法读取此模型的思考档位；保留已有配置，可先沿用调用方。' : '尚未确认此模型支持的思考档位；不会自动替换已保存的设置。'}</p>}
        </>}
      </div>
    </details>
    <details className="codepro-disclosure group/config border-t border-border-primary pt-4">
      <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-text-primary [&::-webkit-details-marker]:hidden"><SlidersHorizontal className="size-4 shrink-0 text-text-primary/80" aria-hidden="true" />技能与工具范围<ChevronDown className="ml-auto size-4 shrink-0 transition-transform duration-150 group-open/config:rotate-180 motion-reduce:transition-none" aria-hidden="true" /></summary>
      <p className="mt-3 max-w-2xl text-xs leading-5 text-text-primary/80">默认沿用{member ? '父对话' : '当前对话'}的可用能力，也可缩小到所选范围。选择清单不会开启服务或改变审批。</p>
      <div className="mt-4 divide-y divide-border-primary">{(['skills', 'tools', 'mcpServers'] as const).map(key => {
        const title = { skills: '技能', tools: '内置工具', mcpServers: 'MCP 服务' }[key];
        const mode = profile.capabilityModes?.[key] ?? (profile.capabilities === 'inherit' ? 'inherit' : 'selected');
        return <div key={key} className="space-y-3 py-4 first:pt-0">
          <label className="flex flex-wrap items-center justify-between gap-3 text-sm"><span className="font-medium">{title}范围</span><select aria-label={`${title}范围`} className="h-9 min-w-40 max-w-full rounded-lg border border-border-primary bg-background-primary px-3 text-sm focus:outline-none focus:ring-2 focus:ring-border-tertiary" value={mode} onChange={e => onChange({ capabilityModes: { [key]: e.target.value as 'inherit' | 'selected' } })}><option value="inherit">沿用{member ? '父对话' : '当前对话'}</option><option value="selected">仅限所选</option></select></label>
          {mode === 'selected' && <AgentChoices title={title} choices={catalog[key]} selected={profile[key]} onChange={values => onChange({ [key]: values })} />}
        </div>;
      })}</div>
      <details className="mt-4"><summary className="cursor-pointer text-xs text-text-secondary">进一步限制 MCP 服务内的工具</summary>
        <label className="mt-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={profile.mcpTools !== undefined} onChange={e => onChange({ mcpTools: e.target.checked ? [] : undefined })} />只允许列出的工具</label>
        {profile.mcpTools !== undefined && <label className="mt-2 block space-y-2 text-xs text-text-secondary">每行一个完整工具名；空清单表示不使用 MCP 工具。这里只接受已知工具名，不会启动服务查询。<AgentStringList label="MCP 工具清单" value={profile.mcpTools} onChange={values => onChange({ mcpTools: values })} /></label>}
      </details>
      {member ? <p className="mt-4 text-xs text-text-secondary">团队成员不再向下委派任务。</p> : <label className="mt-4 flex items-center gap-2 text-sm"><input type="checkbox" checked={profile.delegation !== false} onChange={e => onChange({ delegation: e.target.checked })} />允许委派成员任务</label>}
    </details>
  </div>;
}
