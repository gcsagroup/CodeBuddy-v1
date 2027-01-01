import { workspaceScope } from '../../acp/chatSessionStore';
import { useEffect, useMemo, useRef, useState } from 'react';
import { selectNativeText } from '../../utils/nativeLocalization';
import { FileCode2, ChevronRight } from 'lucide-react';
import { defineMessages, useIntl } from '../../i18n';
import { getToolResponses, type Message } from '../../types/message';
import { openConversationChange } from '../../workspace-panel/conversationChangePanel';
import { openWorkspaceFile } from '../../workspace-panel/workspaceFilePanel';
import {
  collectConversationChanges,
  displayChangePath,
  type ConversationChangeTurn,
} from './conversationChanges';
import { FileChangeCount } from './CodeProFileChange';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../ui/collapsible';

const i18n = defineMessages({
  files: {
    id: 'conversationFiles.files',
    defaultMessage: '{count,plural,one{Modified # file this turn} other{Modified # files this turn}}',
  },
  counts: {
    id: 'conversationFiles.changes',
    defaultMessage: 'Changes per operation (not a net workspace diff)',
  },
  moreFiles: {
    id: 'conversationFiles.moreFiles',
    defaultMessage: '{count,plural,one{Show # remaining file} other{Show # remaining files}}',
  },
  fewerFiles: {
    id: 'conversationFiles.fewerFiles',
    defaultMessage: 'Show fewer files',
  },
  viewChanges: { id: 'conversationFiles.viewChanges', defaultMessage: 'View changes' },
  diffUnavailable: {
    id: 'conversationFiles.diffUnavailable',
    defaultMessage: 'Historical diff unavailable for some operations',
  },
});

// Keep the receipts intact. Only a complete, scoped directory listing can
// retire an old path from the inline list, never a failed permission check.
function useMissingPaths(turn?: ConversationChangeTurn, sessionId?: string, root?: string) {
  const card = useRef<HTMLDivElement>(null);
  const paths = JSON.stringify(turn?.files.map((file) => file.path) ?? []);
  const key = JSON.stringify([sessionId, root, turn?.id, paths]);
  const [result, setResult] = useState<{ key: string; missing: Set<string> }>();
  useEffect(() => {
    const element = card.current;
    if (!sessionId || !root || !element || !window.electron?.workspacePanel) return;
    const scope = workspaceScope(sessionId, root);
    const groups = new Map<string, string[]>();
    for (const path of JSON.parse(paths) as string[]) {
      const relative = displayChangePath(path, root).replace(/^\.\//, '');
      if (/^\/|:|(^|\/)\.\.?(\/|$)/.test(relative)) continue;
      const directory = relative.slice(0, Math.max(0, relative.lastIndexOf('/')));
      if (!groups.has(directory) && groups.size >= 12) continue;
      const files = groups.get(directory) ?? [];
      files.push(path);
      groups.set(directory, files);
    }
    let generation = 0;
    let visible = typeof IntersectionObserver === 'undefined';
    const normalize = (name: string) => name.normalize().toLowerCase();
    async function refresh() {
      if (!visible || !groups.size) return;
      const current = ++generation;
      const missing = new Set<string>();
      await Promise.all(Array.from(groups, async ([path, files]) => {
        try {
          const { entries, truncated } = await window.electron.workspacePanel({ scope, action: 'list', path });
          if (!entries || truncated !== false) return;
          const names = new Set(entries.map((entry) => normalize(entry.name)));
          for (const file of files) {
            if (!names.has(normalize(file.split(/[\\/]/).pop()!))) missing.add(file);
          }
        } catch {
          // History can outlive the workspace or its access grant.
        }
      }));
      if (current === generation) setResult({ key, missing });
    }
    const observer = visible ? undefined : new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) void refresh();
    });
    observer?.observe(element);
    void refresh();
    window.addEventListener('focus', refresh);
    return () => {
      generation++;
      observer?.disconnect();
      window.removeEventListener('focus', refresh);
    };
  }, [key, paths, root, sessionId]);
  return { card, missing: result?.key === key ? result.missing : undefined };
}

// The default click opens saved evidence. Only an explicit file-menu action
// addresses today's workspace file; the main process validates that path.
export function CodeProConversationFiles({
  messages,
  sourceMessages,
  sourceChanges,
  workspaceRoot,
  sessionId,
}: {
  messages: Message[];
  sourceMessages?: Message[];
  sourceChanges?: ConversationChangeTurn[];
  workspaceRoot?: string;
  sessionId?: string;
}) {
  const intl = useIntl();
  const [expanded, setExpanded] = useState(true);
  const [showAll, setShowAll] = useState(false);
  const source = messages.find(
    (message) =>
      message.role === 'user' &&
      message.metadata.userVisible &&
      getToolResponses(message).length === 0
  );
  const turn = useMemo(
    () =>
      source?.id && (sourceChanges || sourceMessages)
        ? (sourceChanges ?? collectConversationChanges(sourceMessages!, workspaceRoot)).find(
            (entry) => entry.id === source.id
          )
        : collectConversationChanges(messages, workspaceRoot)[0],
    [messages, sourceMessages, sourceChanges, source?.id, workspaceRoot]
  );
  const { card, missing } = useMissingPaths(turn, sessionId, workspaceRoot);
  if (!turn) return null;
  const files = turn.files.filter((file) => !missing?.has(file.path));
  const absent = turn.files.length - files.length;
  const note = selectNativeText(intl.locale, `Files no longer at the recorded path: ${absent}`, `${absent} 个文件已不在原路径`, `${absent} 個檔案已不在原路徑`);
  const totals = {
    added: files.reduce((sum, file) => sum + file.added, 0),
    removed: files.reduce((sum, file) => sum + file.removed, 0),
  };
  const title = intl.formatMessage(i18n.files, { count: files.length });
  const open = (filePath?: string) => {
    if (sessionId)
      openConversationChange({
        sessionId,
        turnId: source?.id ?? undefined,
        ...(filePath ? { filePath } : {}),
      });
  };
  return (
    <Collapsible
      ref={card}
      data-disclosure-anchor=""
      open={expanded}
      onOpenChange={setExpanded}
      className="my-4 overflow-hidden rounded-xl border border-border-subtle"
    >
      <div className="flex flex-wrap items-center pr-3 pb-2">
        <CollapsibleTrigger
          disabled={!files.length}
          data-disclosure-heading=""
          className="flex min-w-0 grow basis-56 items-center gap-3 px-3 pt-3 pb-1 text-left text-text-primary"
          aria-label={files.length ? title : note}
        >
          <span
            className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-background-secondary"
            aria-hidden="true"
          >
            <FileCode2 className="h-5 w-5" />
          </span>
          <span className="min-w-0">
            <span className="flex items-center gap-1.5 font-semibold">
              {files.length ? title : note}
              {!!files.length && <ChevronRight
                className={`h-4 w-4 shrink-0 transition-transform motion-reduce:transition-none ${expanded ? 'rotate-90' : ''}`}
                aria-hidden="true"
              />}
            </span>
            {absent > 0 && files.length > 0 && <span className="text-xs text-text-secondary">{note}</span>}
            {files.some((file) => file.changes.length > 0) && (
              <span className="mt-0.5 block" title={intl.formatMessage(i18n.counts)}>
                <FileChangeCount change={totals} />
              </span>
            )}
          </span>
        </CollapsibleTrigger>
        {sessionId && (
          <button
            type="button"
            className="ml-auto mt-2 shrink-0 rounded-lg border border-border-subtle px-2.5 py-1.5 text-xs text-text-secondary hover:bg-background-secondary hover:text-text-primary"
            onClick={() => open(turn.files.length === 1 ? turn.files[0].path : undefined)}
          >
            {intl.formatMessage(i18n.viewChanges)}
          </button>
        )}
      </div>
      {!!files.length && <CollapsibleContent className="codepro-disclosure-content">
        <ul className="border-t border-border-subtle py-1">
          {(showAll ? files : files.slice(0, 3)).map((file) => {
            const content = (
              <>
                <FileCode2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate" title={file.path}>
                  {displayChangePath(file.path, workspaceRoot)}
                </span>
                {file.changes.length > 0 && <FileChangeCount change={file} />}
              </>
            );
            return (
              <li key={file.key}>
                {sessionId ? (
                  <button
                    type="button"
                    className="mx-1 flex w-[calc(100%-0.5rem)] cursor-pointer items-center gap-1.5 rounded-lg px-2 py-2 text-left text-sm text-text-secondary transition-colors duration-100 hover:bg-background-secondary hover:text-text-primary active:bg-blue-500/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500 motion-reduce:transition-none"
                    aria-label={file.path}
                    onClick={(event) =>
                      event.ctrlKey || event.metaKey
                        ? openWorkspaceFile({
                            sessionId,
                            filePath: file.path,
                            action: 'open-external',
                          })
                        : open(file.path)
                    }
                    onContextMenu={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      openWorkspaceFile({ sessionId, filePath: file.path, action: 'file-menu' });
                    }}
                  >
                    {content}
                  </button>
                ) : (
                  <div className="flex items-center gap-1.5 px-3 py-2 text-sm text-text-secondary">
                    {content}
                  </div>
                )}
                {file.hasUnavailableDiff && (
                  <p className="px-3 pb-2 text-xs text-text-secondary">
                    {intl.formatMessage(i18n.diffUnavailable)}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
        {files.length > 3 && (
          <button
            type="button"
            className="flex w-full items-center gap-1.5 bg-transparent px-3 py-2 text-left text-sm text-text-secondary hover:text-text-primary"
            aria-expanded={showAll}
            onClick={() => setShowAll((all) => !all)}
          >
            {showAll
              ? intl.formatMessage(i18n.fewerFiles)
              : intl.formatMessage(i18n.moreFiles, { count: files.length - 3 })}
            <ChevronRight
              aria-hidden="true"
              className={`h-4 w-4 shrink-0 ${showAll ? '-rotate-90' : 'rotate-90'}`}
            />
          </button>
        )}
      </CollapsibleContent>}
    </Collapsible>
  );
}
