import { ArrowLeft, Copy, MessageSquarePlus, Pencil } from 'lucide-react';
import { buttonVariants } from '../ui/button';
import { AgentAvatar } from './AgentAvatar';
import type { AgentProfile, AgentTeam, TeamSlot } from './agentApi';
import { useEffect, useRef } from 'react';

const actionClass = buttonVariants({ variant: 'outline', size: 'sm' });
function effectiveProfile(slot: TeamSlot): AgentProfile {
  return { ...slot.profile, ...slot.overrides,
    inference: { ...slot.profile.inference, ...slot.overrides.inference } };
}

export function AgentTeamDetails({ team, preset, busy, canApply, onBack, onUse, onUseExample, onEdit, onSingleUse, onCopyRole }: {
  team: AgentTeam; preset: boolean; busy: boolean; canApply: boolean;
  onBack: () => void; onUse: () => void; onEdit: () => void;
  onUseExample: (text: string) => void;
  onSingleUse: (slotId: string) => void; onCopyRole: (slotId: string) => void;
}) {
  const heading = useRef<globalThis.HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, [team.id]);
  return <section className="space-y-6" aria-label={`团队详情 ${team.name}`}>
    <button type="button" className={buttonVariants({ variant: 'ghost', size: 'sm' })} onClick={onBack}><ArrowLeft className="size-4" />返回团队列表</button>
    <header className="flex flex-wrap items-start gap-4">
      <span className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-background-secondary"><AgentAvatar avatar={team.avatar} className="size-8" /></span>
      <div className="min-w-0 flex-1"><h2 ref={heading} tabIndex={-1} className="break-words text-xl font-semibold outline-none">{team.name}</h2><p className="mt-2 max-w-2xl break-words text-sm leading-6 text-text-primary/75">{team.description}</p><p className="mt-2 text-xs text-text-primary/80">{preset ? '默认团队，复制后可编辑。' : `我的团队，版本 ${team.revision}。`}</p></div>
      <div className="flex flex-wrap gap-2"><button type="button" className={actionClass} disabled={busy} onClick={onEdit}>{preset ? <Copy className="size-4" /> : <Pencil className="size-4" />}{preset ? '复制并自定义' : '编辑团队'}</button><button type="button" className={buttonVariants({ size: 'sm' })} disabled={!canApply} onClick={onUse}>使用团队</button></div>
    </header>
    <section className="space-y-3" aria-label="成员与分工"><div><h3 className="text-base font-semibold">成员与分工</h3><p className="mt-1 text-sm text-text-primary/80">主智能体按任务需要安排成员，也可以直接完成。</p></div>
      <div className="grid gap-x-6 sm:grid-cols-2">{[team.main, ...team.members].map(slot => {
        const profile = effectiveProfile(slot), main = slot.id === team.main.id;
        const model = profile.inference?.model;
        const modelSource = Object.prototype.hasOwnProperty.call(slot.overrides.inference ?? {}, 'model') ? '本队设置' : slot.profile.inference?.model ? '角色设置' : '调用方';
        return <article key={slot.id} className={`border-b border-border-primary py-4 ${main ? 'sm:col-span-2' : ''}`}>
          <div className="flex flex-wrap items-start gap-3"><span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-background-secondary"><AgentAvatar avatar={profile.avatar} /></span>
            <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><h4 className="break-words text-sm font-semibold">{profile.name}</h4>{main && <span className="rounded-md bg-background-secondary px-1.5 py-0.5 text-xs">主智能体</span>}</div><p className="mt-1 text-xs text-text-primary/80">采用角色版本 {slot.profile.revision}{Object.keys(slot.overrides).length ? '，有本队设置' : '，使用角色设置'}</p></div>
            <div className="flex flex-wrap gap-2"><button type="button" className={actionClass} disabled={!canApply} onClick={() => onSingleUse(slot.id)}>单独使用</button><button type="button" className={buttonVariants({ variant: 'ghost', size: 'sm' })} disabled={busy} onClick={() => onCopyRole(slot.id)}>另存智能体</button></div>
          </div>
          <div className="mt-3 space-y-2 sm:pl-12"><p className="max-h-40 overflow-y-auto whitespace-pre-wrap break-words text-sm leading-6 text-text-primary/80">{slot.duty || '未设置额外分工。'}</p><p className="break-words text-xs text-text-primary/80">配置模型：{model?.modelId ?? '沿用调用方模型'} · 来源：{modelSource}</p></div>
        </article>;
      })}</div>
    </section>
    {team.examples.length > 0 && <details className="codepro-disclosure border-t border-border-primary pt-4"><summary className="cursor-pointer text-sm font-medium">示例任务（{team.examples.length}）</summary><p className="mt-3 text-xs text-text-primary/80">填入后可编辑，不会自动发送。</p><ul className="mt-3 space-y-2">{team.examples.map((example, index) => <li key={index}><button type="button" className="flex w-full items-start gap-3 rounded-lg bg-background-secondary/70 px-4 py-3 text-left text-sm leading-6 hover:bg-background-secondary focus-visible:outline-2 focus-visible:outline-text-primary disabled:opacity-50" aria-label={`使用团队并填入示例：${example}`} title="使用此团队并填入草稿，不会自动发送" disabled={!canApply} onClick={() => onUseExample(example)}><span className="min-w-0 flex-1 break-words"><span className="block">{example}</span><span className="mt-1 block text-xs text-text-primary/80">使用团队并填入草稿</span></span><MessageSquarePlus className="mt-1 size-4 shrink-0" aria-hidden="true" /></button></li>)}</ul></details>}
    <details className="border-t border-border-primary pt-4"><summary className="cursor-pointer text-sm font-medium">协作指令</summary><p className="mt-3 max-h-64 overflow-y-auto whitespace-pre-wrap break-words text-sm leading-6 text-text-primary/75">{team.instructions || '未设置额外协作指令。'}</p></details>
  </section>;
}
