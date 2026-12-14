import { useTeamText } from './teamMessages';

export function TeamModePicker({ workgroup, disabled, name, onChange }: {
  workgroup: boolean;
  disabled?: boolean;
  name: string;
  onChange: (workgroup: boolean) => void;
}) {
  const t = useTeamText();
  return <label className="flex min-w-0 flex-col gap-1 text-xs text-text-secondary">
    <span>{t('useMode')}</span>
    <select aria-label={t('modeFor', { name })} value={workgroup ? 'workgroup' : 'delegation'}
      disabled={disabled} onChange={event => onChange(event.target.value === 'workgroup')}
      className="rounded-lg border border-border bg-background-primary px-2 py-2 text-sm text-text-primary">
      <option value="workgroup">{t('enableWorkgroup')}</option>
      <option value="delegation">{t('disableWorkgroup')}</option>
    </select>
    <span>{t(workgroup ? 'workgroupHint' : 'delegationHint')}</span>
  </label>;
}
