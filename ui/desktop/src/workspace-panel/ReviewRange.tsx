import { useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
  DropdownMenuTrigger,
} from '../components/ui/dropdown-menu';
import { useIntl } from '../i18n';
import { selectNativeText } from '../utils/nativeLocalization';
import type { PanelReply, GitRange, PanelScope } from './workspacePanelTypes';
import { openConversationChange } from './conversationChangePanel';

export function useReviewText() {
  const { locale } = useIntl();
  return (en: string, zh: string, tw: string) => selectNativeText(locale, en, zh, tw);
}

export function ReviewRange({
  scope,
  range,
  historical,
}: {
  scope: PanelScope;
  range?: GitRange;
  historical?: string;
}) {
  const t = useReviewText();
  const [metadata, setMetadata] = useState<PanelReply>();
  const [failed, setFailed] = useState(false);
  const labels = {
    uncommitted: t('Uncommitted', '未提交', '未提交'),
    unstaged: t('Unstaged', '未暂存', '未暫存'),
    staged: t('Staged', '已暂存', '已暫存'),
    commit: t('Commit', '已提交', '已提交'),
    branch: t('Branch', '分支', '分支'),
  };
  const latest = t('Last turn', '上一轮', '上一輪');
  const choose = (range?: GitRange) =>
    openConversationChange({ sessionId: scope.sessionId, range });
  const label =
    range?.kind === 'commit'
      ? range.ref.slice(0, 8)
      : range?.kind === 'branch'
        ? labels.branch + ' · ' + range.ref
        : range
          ? labels[range.kind]
          : historical || latest;
  return (
    <DropdownMenu
      onOpenChange={(open) => {
        if (!open || !scope.root) return;
        setFailed(false);
        window.electron.workspacePanel({ scope, action: 'review-git' }).then(setMetadata, () => {
          setMetadata(undefined);
          setFailed(true);
        });
      }}
    >
      <DropdownMenuTrigger className="inline-flex min-w-0 items-center gap-1 rounded-full px-2 py-1 hover:bg-background-secondary">
        <span className="truncate">{label}</span>
        <ChevronDown size={13} className="shrink-0" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-40">
        <DropdownMenuItem onSelect={() => choose()}>
          {latest}
          {!range && !historical && <Check size={14} className="ml-auto" />}
        </DropdownMenuItem>
        {failed && (
          <DropdownMenuItem disabled>
            {t('Git unavailable', 'Git 暂不可用', 'Git 暫不可用')}
          </DropdownMenuItem>
        )}
        {scope.root && !metadata && !failed && (
          <DropdownMenuItem disabled>
            {t('Checking Git…', '正在检查 Git…', '正在檢查 Git…')}
          </DropdownMenuItem>
        )}
        {metadata?.repository && (
          <>
            <DropdownMenuSeparator />
            {(['uncommitted', 'unstaged', 'staged'] as const).map((kind) => (
              <DropdownMenuItem key={kind} onSelect={() => choose({ kind })}>
                {labels[kind]}
                {range?.kind === kind && <Check size={14} className="ml-auto" />}
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            {(['commit', 'branch'] as const).map((kind) => {
              const choices =
                kind === 'branch'
                  ? metadata.branches?.map((ref) => ({ ref, title: ref }))
                  : metadata.commits?.map((c) => ({
                      ref: c.id,
                      title: c.id.slice(0, 8) + ' ' + c.subject,
                    }));
              return (
                <DropdownMenuSub key={kind}>
                  <DropdownMenuSubTrigger disabled={!choices?.length}>
                    {labels[kind]}
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent className="max-h-[50vh] max-w-[min(340px,60vw)] overflow-y-auto">
                    {choices?.map(({ ref, title }) => (
                      <DropdownMenuItem key={ref} onSelect={() => choose({ kind, ref })}>
                        <span className="truncate" title={title}>
                          {title}
                        </span>
                        {range?.kind === kind && range.ref === ref && <Check size={14} />}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
              );
            })}
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
