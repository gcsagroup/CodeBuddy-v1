import type { AgentProfile } from './agentApi';
import { buttonVariants } from '../ui/button';
import { AgentAvatar } from './AgentAvatar';

function configurationRows(profile: AgentProfile): Record<string, string> {
  const mode = (key: 'skills' | 'tools' | 'mcpServers') =>
    (profile.capabilityModes?.[key] ?? profile.capabilities ?? 'selected') === 'inherit' ? '沿用调用方' : '仅所选范围';
  const list = (items: string[] | undefined) => items === undefined ? '未单独指定' : items.length ? items.join('\n') : '空清单';
  const model = profile.inference?.model, effort = profile.inference?.thinkingEffort;
  const efforts = { default: '模型默认', none: '关闭思考', minimal: '最低', low: '低', medium: '中', high: '高', xhigh: '更高', max: '最高' };
  return {
    名称: profile.name, 头像: profile.avatar, 角色指令: profile.prompt,
    独立模型与思考: profile.inference === undefined ? '未启用独立设置' : '已启用独立设置',
    模型: model === undefined ? '未单独指定' : model === null ? '沿用调用方' : `${model.providerId} / ${model.modelId}`,
    思考强度: effort === undefined ? '未单独指定' : effort === null ? '沿用调用方' : efforts[effort],
    技能范围: `${mode('skills')}\n${list(profile.skills)}`,
    内置工具范围: `${mode('tools')}\n${list(profile.tools)}`,
    MCP服务范围: `${mode('mcpServers')}\n${list(profile.mcpServers)}`,
    MCP工具清单: list(profile.mcpTools),
    委派能力: profile.delegation === undefined ? '使用默认策略' : profile.delegation ? '允许，仍受会话约束' : '关闭',
  };
}

/** A comparison of saved role definitions, not a preview of runtime authority. */
export function AgentRoleRevisionReview({ adopted, latest, busy, onAdopt }: {
  adopted: AgentProfile; latest: AgentProfile; busy: boolean; onAdopt: () => void;
}) {
  const before = configurationRows(adopted), after = configurationRows(latest);
  const changed = Object.keys(before).filter(key => before[key] !== after[key]);
  return <details className="rounded-lg border border-border-primary bg-background-secondary/30 p-3">
    <summary className="cursor-pointer text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-4">
      查看版本 {adopted.revision} → {latest.revision} 的变更
    </summary>
    <div className="mt-4 space-y-4" role="region" aria-label={`角色版本差异 ${adopted.name}`}>
      <p className="text-xs leading-5 text-text-primary/80">这里只比较公共角色版本；本队设置会保留，并优先于角色设置。采用后还需保存团队才会生效。</p>
      {changed.length ? <dl className="space-y-4">{changed.map(key => <div key={key} className="min-w-0">
        <dt className="mb-2 text-sm font-medium">{key}</dt>
        <dd className="grid min-w-0 gap-2 sm:grid-cols-2">
          {[{ label: `已采用版本 ${adopted.revision}`, value: before[key] }, { label: `新版本 ${latest.revision}`, value: after[key] }].map(item =>
            <div key={item.label} className="min-w-0 rounded-md border border-border-primary bg-background-primary p-3">
              <p className="mb-2 text-xs text-text-primary/70">{item.label}</p>
              {key === '头像' ? <AgentAvatar avatar={item.value} className="size-10" /> : <p className="max-h-48 overflow-y-auto whitespace-pre-wrap break-words text-sm leading-6 [overflow-wrap:anywhere]">{item.value}</p>}
            </div>)}
        </dd>
      </div>)}</dl> : <p className="text-sm text-text-primary/80">角色版本已更新，可见配置没有变化。</p>}
      <button type="button" className={buttonVariants({ variant: 'outline', size: 'sm' })} disabled={busy} onClick={onAdopt}>采用版本 {latest.revision}</button>
    </div>
  </details>;
}
