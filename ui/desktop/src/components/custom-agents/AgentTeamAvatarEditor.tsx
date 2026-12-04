import { useRef, useState } from 'react';
import { ImagePlus } from 'lucide-react';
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
  const input = useRef<HTMLInputElement>(null);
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
        <button
          type="button"
          className={buttonVariants({ variant: 'outline', size: 'sm' })}
          onClick={() => input.current?.click()}
        >
          <ImagePlus className="size-4" />
          {t('uploadAvatar')}
        </button>
        <input
          ref={input}
          type="file"
          className="hidden"
          aria-label={t('avatarFile')}
          accept="image/png,image/jpeg,image/webp"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) onUpload(file);
          }}
        />
      </div>
    </div>
  );
}
