import type { LucideIcon } from 'lucide-react';
import { useId } from 'react';
import { Switch } from '../../ui/switch';

type Props = {
  icon: LucideIcon;
  status?: string;
  title: string;
  description: string;
  checked: boolean;
  disabled: boolean;
  busy: boolean;
  onChange: (checked: boolean) => void;
};

export function ChatPreferenceSwitch({ icon: Icon, status, title, description, checked, disabled, busy, onChange }: Props) {
  const id = useId();
  return (
    <div className="flex items-center gap-3">
      <Icon className="mt-0.5 size-5 shrink-0 self-start text-text-secondary" aria-hidden />
      <div className="min-w-0 flex-1">
        <label htmlFor={id} className="block cursor-pointer text-sm font-medium text-text-primary">
          {title}
        </label>
        <p id={id + '-help'} className="mt-1 whitespace-pre-line text-[0.8125rem] leading-relaxed text-control-muted">
          {description}
        </p>
      </div>
      {status && <span className="shrink-0 text-xs text-text-secondary">{status}</span>}
      <Switch
        id={id}
        aria-describedby={id + '-help'}
        checked={checked}
        disabled={disabled}
        busy={busy}
        onCheckedChange={onChange}
      />
    </div>
  );
}
