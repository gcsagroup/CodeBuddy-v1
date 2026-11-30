import { useEffect, useRef, useState } from 'react';
import { RecipeModelSelector } from '../recipes/shared/RecipeModelSelector';
import type { AgentProfile, AgentCatalog, AgentChoice, AgentEffort } from './agentApi';
import { acpReadModelThinkingSettings } from '../../acp/providers';

export const agentFieldClass = 'w-full rounded-lg border border-border-primary bg-background-primary px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-text-secondary';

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
  const entries: AgentChoice[] = [...choices, ...selected.filter(name => !choices.some(c => c.name === name)).map(name => ({ name, description: '当前不可用；保留配置，不会自动替换' }))];
  return <fieldset className="space-y-2 rounded-lg border border-border-primary p-3">
    <legend className="px-1 text-sm font-medium">{title}（{selected.length}）</legend>
    <div className="flex gap-4 text-xs"><button type="button" onClick={() => onChange(choices.map(c => c.name))}>全选</button><button type="button" onClick={() => onChange([])}>清空</button></div>
    <div className="max-h-48 space-y-1 overflow-y-auto">
      {!entries.length && <p className="text-sm text-text-secondary">暂无可用项，请先在工具箱中配置。</p>}
      {entries.map(c => <label key={c.name} className="flex cursor-pointer items-start gap-2 rounded-md p-2 hover:bg-background-secondary">
        <input type="checkbox" className="mt-1 shrink-0" checked={selected.includes(c.name)} onChange={e => onChange(e.target.checked ? [...selected, c.name] : selected.filter(n => n !== c.name))} />
        <span className="min-w-0"><span className="block break-words text-sm">{c.title ?? c.name}</span>{!c.title && <span className="line-clamp-2 block text-xs text-text-secondary" title={c.description}>{c.description}</span>}</span>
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
    <details className="border-t border-border-primary pt-4">
      <summary className="cursor-pointer text-sm font-medium">模型与思考{inference ? ' · 已单独配置' : ' · 沿用当前对话'}</summary>
      <div className="mt-3 space-y-4">
        {(!teamPosition || !inference) && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={inference !== undefined} onChange={e => onChange({ inference: e.target.checked ? { model: null, thinkingEffort: null } : undefined })} />单独配置模型与思考</label>}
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
    <details className="border-t border-border-primary pt-4">
      <summary className="cursor-pointer text-sm font-medium">技能与工具范围</summary>
      <p className="mt-3 text-xs text-text-secondary">只能使用父对话已允许的能力。选择清单不会开启服务，也不会绕过审批；限定范围后，未勾选的项目不可用。</p>
      <div className="mt-4 space-y-4">{(['skills', 'tools', 'mcpServers'] as const).map(key => {
        const title = { skills: '技能', tools: '内置工具', mcpServers: 'MCP 服务' }[key];
        const mode = profile.capabilityModes?.[key] ?? (profile.capabilities === 'inherit' ? 'inherit' : 'selected');
        return <div key={key} className="space-y-2">
          <label className="flex flex-wrap items-center justify-between gap-2 text-sm">{title}范围<select aria-label={`${title}范围`} className="rounded-md border border-border-primary bg-background-primary px-2 py-1.5 text-sm" value={mode} onChange={e => onChange({ capabilityModes: { [key]: e.target.value as 'inherit' | 'selected' } })}><option value="inherit">沿用父对话</option><option value="selected">仅限所选</option></select></label>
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
