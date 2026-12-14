import { useId } from 'react';
import { useTeamText } from './teamMessages';

export function TeamModePicker({
  workgroup,
  disabled,
  name,
  onChange,
}: {
  workgroup: boolean;
  disabled?: boolean;
  name: string;
  onChange: (workgroup: boolean) => void;
}) {
  const t = useTeamText();
  const id = useId();
  return (
    <fieldset disabled={disabled} aria-describedby={id + '-hint'} className="min-w-0">
      <legend className="sr-only">{t('modeFor', { name })}</legend>
      <div className="grid grid-cols-2 gap-1 rounded-xl bg-background-secondary p-1">
        {[false, true].map((enabled) => (
          <label key={String(enabled)} className="relative min-w-0 cursor-pointer">
            <input
              type="radio"
              name={id}
              checked={enabled === workgroup}
              className="peer sr-only"
              onChange={() => onChange(enabled)}
            />
            <span className="flex h-full items-center justify-center rounded-lg px-1 py-1.5 text-center text-xs font-medium text-text-secondary peer-checked:bg-background-primary peer-checked:text-text-primary peer-checked:shadow-sm peer-focus-visible:ring-2 peer-focus-visible:ring-text-primary peer-disabled:opacity-50">
              {t(enabled ? 'workgroupMode' : 'delegationMode')}
            </span>
          </label>
        ))}
      </div>
      <p id={id + '-hint'} className="mt-2 text-xs leading-5 text-text-secondary">
        {t(workgroup ? 'workgroupHint' : 'delegationHint')}
      </p>
    </fieldset>
  );
}
