import { useEffect, useRef } from 'react';
import { useIntl } from '../../i18n';
import { selectNativeText } from '../../utils/nativeLocalization';
import { setNextChatAgent, type NextChatAgent } from '../../utils/nextChatAgent';

export interface PendingSelection {
  choice: NextChatAgent;
  name: string;
  example?: string;
}

// The host allowed a separate task. Keep this choice local until the user confirms.
export function NewTaskOffer({
  selection,
  busy,
  onStart,
}: {
  selection: PendingSelection;
  busy: boolean;
  onStart: (example?: string) => void;
}) {
  const { locale } = useIntl();
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!busy) button.current?.focus();
  }, [busy, selection]);
  return (
    <div className="mb-3 space-y-2 rounded-lg border border-border-primary p-3 text-sm">
      <p role="alert" className="[overflow-wrap:anywhere]">
        {selectNativeText(locale,
          `Using “${selection.name}” requires a new task. The current conversation keeps its members, messages and reviews.`,
          `使用「${selection.name}」需要新建任务。当前对话的成员、消息和验收记录会保留。`,
          `使用「${selection.name}」需要建立新任務。目前對話的成員、訊息和驗收記錄都會保留。`)}
      </p>
      <button
        type="button"
        ref={button}
        disabled={busy}
        className="text-left font-medium underline focus-visible:outline-2 focus-visible:outline-text-primary"
        onClick={() => {
          setNextChatAgent(selection.choice);
          onStart(selection.example);
        }}
      >
        {selectNativeText(locale, 'Start a new task with this selection', '使用所选配置开始新任务', '使用所選設定開始新任務')}
      </button>
    </div>
  );
}
