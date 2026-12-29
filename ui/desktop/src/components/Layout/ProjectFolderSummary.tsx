import { useEffect, useState } from 'react';
import { ChevronRight, Folder, Github, GitBranch, Settings } from 'lucide-react';
import { Close } from '@radix-ui/react-popover';
import { selectNativeText } from '../../utils/nativeLocalization';
import type { PanelReply } from '../../workspace-panel/workspacePanelTypes';
import { getAcpControlClient } from '../../acp/acpConnection';
import { useIntl } from '../../i18n';
import { errorMessage } from '../../utils/conversionUtils';
import { projectEditorMessages } from './ProjectEditor';

export const PROJECT_FOLDERS_CHANGED = 'codebuddy-project-folders-changed';

export function ProjectFolderSummary({ cwd, onEdit, onOpenGit }: {
  cwd: string; onEdit: () => void; onOpenGit?: () => void;
}) {
  const intl = useIntl();
  const [folders, setFolders] = useState<{ path: string; access: string }[]>();
  const [git, setGit] = useState<PanelReply['projectGit']>();
  const showGit = !!onOpenGit;
  useEffect(() => {
    if (!showGit || !window.electron?.workspacePanel) return;
    let live = true;
    setGit(undefined);
    // Popover content mounts only while visible. Recheck the branch on every open.
    void window.electron.workspacePanel({
      action: 'review-git', scope: { sessionId: '', root: cwd }, overview: 'project',
    }).then(reply => { if (live) setGit(reply?.projectGit); }).catch(() => {});
    return () => { live = false; };
  }, [cwd, showGit]);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    let revision = 0;
    const refresh = () => {
      const current = ++revision;
      setError('');
      void getAcpControlClient().then(client => client.extMethod('_codebuddy/project-folders/get', { cwd }))
        .then(result => {
          if (live && current === revision) setFolders((result as { folders: { path: string; access: string }[] }).folders);
        }).catch(reason => { if (live && current === revision) setError(errorMessage(reason)); });
    };
    refresh();
    window.addEventListener(PROJECT_FOLDERS_CHANGED, refresh);
    return () => { live = false; window.removeEventListener(PROJECT_FOLDERS_CHANGED, refresh); };
  }, [cwd]);
  return <div className="mt-1.5 border-t border-border-primary pt-1.5">
    <div className="max-h-52 overflow-y-auto space-y-2" aria-label={intl.formatMessage(projectEditorMessages.linked)}>
      {[{ path: cwd, access: 'primary' }, ...(folders ?? [])].map(folder => <div key={folder.path} className="flex items-center gap-2 text-xs leading-5">
        <Folder className="size-4 shrink-0 text-text-secondary" aria-hidden="true" />
        <span title={folder.path} className="line-clamp-2 min-w-0 flex-1 [overflow-wrap:anywhere]">{folder.path}</span>
        {!!folders?.length && folder.access !== 'write' && <span className="shrink-0 rounded-md bg-background-secondary px-1.5 text-text-secondary">
          {intl.formatMessage(folder.access === 'primary' ? projectEditorMessages.main : projectEditorMessages.reference)}
        </span>}
      </div>)}
    </div>
    {git && onOpenGit && (
      <Close asChild>
        <button type="button" onClick={onOpenGit}
          className="mt-1.5 flex w-full items-center gap-2 rounded-md py-1 text-left text-xs leading-5 transition-colors hover:bg-background-secondary focus-visible:ring-2 focus-visible:ring-ring"
          title={selectNativeText(intl.locale, 'Open GitHub panel', '打开 GitHub 侧栏', '開啟 GitHub 側欄')}>
          <span className="grid min-w-0 flex-1 grid-cols-[auto_minmax(0,1fr)] items-center gap-x-2 gap-y-1">
            <Github className="size-4 text-text-secondary" aria-hidden="true" />
            <span className="truncate" title={git.slug} dir="ltr">{git.slug}</span>
            <GitBranch className="size-4 text-text-secondary" aria-hidden="true" />
            <span className="truncate text-text-secondary" title={git.branch ?? undefined} dir="ltr">
              {git.branch ?? selectNativeText(intl.locale, 'Detached HEAD', '未处于分支', '未處於分支')}
            </span>
          </span>
          <ChevronRight className="size-4 shrink-0 text-text-secondary" aria-hidden="true" />
        </button>
      </Close>
    )}
    {error && <p role="alert" className="mt-2 text-xs text-text-secondary">{error}</p>}
    <button type="button" onClick={onEdit} className="mt-1.5 flex w-full items-center gap-2 border-t border-border-primary pt-2 pb-0.5 text-xs hover:bg-background-secondary focus-visible:ring-2 focus-visible:ring-ring">
      <Settings className="size-4" />{intl.formatMessage(projectEditorMessages.edit)}
    </button>
  </div>;
}
