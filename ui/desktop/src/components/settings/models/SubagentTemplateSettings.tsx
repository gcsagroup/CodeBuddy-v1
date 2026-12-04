import './subagent-settings.css';
import { useCallback } from 'react';
import SubagentLimitsSettings from './SubagentLimitsSettings';

export default function SubagentTemplateSettings({
  onDirtyChange,
}: {
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const reportDirty = useCallback((dirty: boolean) => onDirtyChange?.(dirty), [onDirtyChange]);
  return (
    <div className="subagent-settings">
      <SubagentLimitsSettings onDirtyChange={reportDirty} />
    </div>
  );
}
