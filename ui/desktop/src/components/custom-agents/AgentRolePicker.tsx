import { useRef, useState } from 'react';
import { Search } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';
import { AgentAvatar } from './AgentAvatar';
import { agentFieldClass } from './AgentConfigurationFields';
import type { AgentProfile } from './agentApi';
import { useTeamText } from './teamMessages';

export function AgentRolePicker({
  kind,
  profiles,
  onChoose,
  onClose,
}: {
  kind: 'lead' | 'member';
  profiles: AgentProfile[];
  onChoose: (profile: AgentProfile) => void;
  onClose: () => void;
}) {
  const t = useTeamText();
  const [query, setQuery] = useState('');
  const chosen = useRef(false);
  const normalized = query.trim().toLocaleLowerCase();
  const visible = profiles.filter(
    (profile) =>
      !normalized || `${profile.name} ${profile.description ?? ''} ${profile.description || profile.prompt}`.toLocaleLowerCase().includes(normalized)
  );
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        className="flex max-h-[min(38rem,85vh)] flex-col gap-4"
        onCloseAutoFocus={(event) => {
          if (chosen.current) event.preventDefault();
        }}
      >
        <DialogHeader>
          <DialogTitle>{t(kind === 'lead' ? 'chooseLead' : 'chooseMember')}</DialogTitle>
          <DialogDescription>{t('chooseRoleHint')}</DialogDescription>
        </DialogHeader>
        <label className="relative block">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-text-secondary"
            aria-hidden="true"
          />
          <input
            type="search"
            aria-label={t('searchRoles')}
            placeholder={t('searchRoles')}
            className={`${agentFieldClass} pl-9`}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <div className="min-h-0 space-y-1 overflow-y-auto overscroll-contain">
          {!visible.length && (
            <p className="py-8 text-center text-sm text-text-secondary">{t('noRoles')}</p>
          )}
          {visible.map((profile) => (
            <button
              key={profile.id}
              type="button"
              aria-label={t('selectRole', { name: profile.name })}
              className="flex w-full items-start gap-3 rounded-lg p-3 text-left hover:bg-background-secondary focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-text-primary"
              onClick={() => {
                chosen.current = true;
                onChoose(profile);
              }}
            >
              <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-background-secondary">
                <AgentAvatar identity={profile.id} avatar={profile.avatar} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block break-words text-sm font-medium">{profile.name}</span>
                <span className="mt-1 line-clamp-2 break-words text-xs leading-5 text-text-primary/75">
                  {profile.prompt}
                </span>
              </span>
            </button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
