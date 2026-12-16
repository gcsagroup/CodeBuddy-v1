import { useId } from 'react';
import { useTeamText } from './teamMessages';
import { useIntl } from '../../i18n';
import { selectNativeText } from '../../utils/nativeLocalization';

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
  const { locale } = useIntl();
  const id = useId();
  return (
    <fieldset disabled={disabled} aria-describedby={id + '-hint'} className="agent-mode-picker min-w-0">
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
        {compare ? selectNativeText(locale,
          'The lead can answer alone or delegate and summarize. Collaboration also tracks handoffs and independent checks. Extra calls can increase time and token use.',
          '负责人可直接回答，或按需委派后汇总。团队协作还可查看任务交接与独立验收。额外调用可能增加时间和 Token 用量。',
          '負責人可直接回答，或按需委派後彙整。團隊協作還能查看任務交接與獨立驗收。額外呼叫可能增加時間和 Token 用量。')
          : t(workgroup ? 'workgroupHint' : 'delegationHint')}
      </p>
    </fieldset>
  );
}
