import { useRef, type ReactNode, type Ref } from 'react';
import { Copy, MoreHorizontal, Pencil, Trash2, Users } from 'lucide-react';
import { buttonVariants } from '../ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { AgentAvatar } from './AgentAvatar';
import type { AgentTeam } from './agentApi';

const actionClass = buttonVariants({ variant: 'outline', size: 'sm' });

export function AgentTeamCard({ team, preset, busy, canApply, onUse, onView, onEdit, onCopy, onDelete, confirmation, viewRef }: {
  team: AgentTeam; preset: boolean; busy: boolean; canApply: boolean;
  onUse: () => void; onView: () => void; onEdit: () => void; onCopy: () => void; onDelete: () => void;
  confirmation?: ReactNode;
  viewRef?: Ref<HTMLButtonElement>;
}) {
  const menuNavigation = useRef(false);
  const navigateFromMenu = (action: () => void) => { menuNavigation.current = true; action(); };
  return <article className="flex min-w-0 flex-col rounded-xl border border-border-primary bg-background-primary p-4 transition-colors hover:border-border-tertiary focus-within:border-border-tertiary">
    <div className="flex items-start gap-3">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-background-secondary"><AgentAvatar avatar={team.avatar} /></span>
      <div className="min-w-0 flex-1"><h3 className="break-words text-sm font-semibold leading-5">{team.name}</h3><p className="mt-1 break-words text-xs text-text-primary/80">{preset ? '默认团队' : '我的团队'} · {team.main.overrides.name ?? team.main.profile.name}</p></div>
      <DropdownMenu><DropdownMenuTrigger asChild><button type="button" aria-label={`团队 ${team.name} 的更多操作`} disabled={busy} className={buttonVariants({ variant: 'ghost', size: 'sm', shape: 'round' })}><MoreHorizontal className="size-4" /></button></DropdownMenuTrigger>
        <DropdownMenuContent align="end" onCloseAutoFocus={event => { if (menuNavigation.current) { event.preventDefault(); menuNavigation.current = false; } }}>
          {preset ? <DropdownMenuItem onSelect={() => navigateFromMenu(onEdit)}><Copy className="size-4" />复制并自定义</DropdownMenuItem> : <>
            <DropdownMenuItem onSelect={() => navigateFromMenu(onEdit)}><Pencil className="size-4" />编辑团队</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => navigateFromMenu(onCopy)}><Copy className="size-4" />复制团队</DropdownMenuItem>
            <DropdownMenuItem onSelect={onDelete}><Trash2 className="size-4" />删除团队</DropdownMenuItem>
          </>}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
    <p className="mt-3 line-clamp-2 min-h-10 break-words text-sm leading-5 text-text-primary/75" title={team.description}>{team.description || '自定义角色与分工，按任务需要协作。'}</p>
    {team.tags.length > 0 && <ul aria-label="团队适用领域" className="mt-3 flex flex-wrap gap-1.5">{team.tags.slice(0, 3).map(tag => <li key={tag} className="max-w-full truncate rounded-md bg-background-secondary px-2 py-1 text-xs text-text-primary/75">{tag}</li>)}</ul>}
    <div className="mb-4 mt-4 flex min-w-0 items-center gap-2.5">
      <div className="flex shrink-0 -space-x-1.5" aria-hidden="true">{team.members.slice(0, 4).map(slot => <span key={slot.id} className="flex size-7 items-center justify-center rounded-full border-2 border-background-primary bg-background-secondary"><AgentAvatar avatar={slot.overrides.avatar ?? slot.profile.avatar} className="size-4" /></span>)}</div>
      <span className="inline-flex min-w-0 items-center gap-1.5 text-xs text-text-primary/80">{!team.members.length && <Users className="size-3.5" aria-hidden="true" />}{team.members.length ? `${team.members.length} 位成员，按需参与` : '仅主智能体'}</span>
    </div>
    <div className="mt-auto flex items-center justify-between gap-2 border-t border-border-primary pt-3">
      <button type="button" className={actionClass} disabled={!canApply} aria-label={`使用团队 ${team.name}`} onClick={onUse}>使用团队</button>
      <button ref={viewRef} type="button" className={buttonVariants({ variant: 'ghost', size: 'sm' })} aria-label={`查看团队 ${team.name}`} onClick={onView}>查看</button>
    </div>
    {confirmation}
  </article>;
}
