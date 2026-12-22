import { useState } from 'react';
import { buttonVariants } from '../ui/button';
import { Dialog, DialogTrigger } from '../ui/dialog';
import { AgentAvatar } from './AgentAvatar';
import { AgentAvatarPicker } from './AgentAvatarPicker';
import { useTeamText } from './teamMessages';

export function AgentTeamAvatarEditor({
  value,
  avatars,
  onChange,
  onUpload,
}: {
  value: string;
  avatars: string[];
  onChange: (avatar: string) => void;
  onUpload: (file: File) => void;
}) {
  const t = useTeamText();
  const [open, setOpen] = useState(false);
  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">{t('avatar')}</p>
      <div className="flex flex-wrap items-center gap-3">
        <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-background-secondary">
          <AgentAvatar avatar={value} className="size-7 text-2xl" />
        </span>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <button type="button" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
              {t('changeAvatar')}
            </button>
          </DialogTrigger>
          {open && (
            <AgentAvatarPicker
              value={value}
              avatars={avatars}
              onChange={onChange}
              onUpload={onUpload}
              onClose={() => setOpen(false)}
            />
          )}
        </Dialog>
      </div>
    </div>
  );
}
