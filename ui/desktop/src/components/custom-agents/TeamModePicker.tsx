import { useId } from 'react';
import { useTeamText } from './teamMessages';
import { useIntl } from '../../i18n';

export function TeamModePicker({
  workgroup,
  disabled,
  compare = false,
  name,
  onChange,
}: {
  workgroup: boolean;
  disabled?: boolean;
  compare?: boolean;
  name: string;
  onChange: (workgroup: boolean) => void;
}) {
  const t = useTeamText();
  const intl = useIntl();
  const id = useId();
  return (
    <fieldset disabled={disabled} aria-describedby={id + '-hint'} className="agent-mode-picker min-w-0">
      <legend className="sr-only">{t('modeFor', { name })}</legend>
      <div className="grid grid-cols-2 gap-1 rounded-xl bg-background-secondary p-1">
        {[true, false].map((enabled) => (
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
        {compare ? intl.formatMessage({ id: 'teamModePicker.theLeadCanAnswerAloneOrDelegate', defaultMessage: 'The lead can answer alone or delegate and summarize. Collaboration also tracks handoffs and independent checks. Extra calls can increase time and token use.' })
          : t(workgroup ? 'workgroupHint' : 'delegationHint')}
      </p>
    </fieldset>
  );
}
