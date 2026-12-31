import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../components/ui/collapsible';
import { GitFileRows } from './GitFileRows';
import { Check, ChevronRight, GitCommitHorizontal } from 'lucide-react';
import type { GitStatusEntry } from '../acp/git';
import { GitPatchContent, useGitComparison } from './ReviewGit';
import { useReviewText } from './ReviewRange';
import type { GitRange, PanelScope } from './workspacePanelTypes';

type Props = {
  scope: PanelScope;
  entries: GitStatusEntry[];
  staged: Set<string>;
  conflicts: Set<string>;
  conflictActions: (path: string) => ReactNode;
  truncated: boolean;
  onWork: () => void;
  review: (range: GitRange, path: string) => void;
  revision: number;
  preparing: boolean;
  filter?: string;
  tools?: ReactNode;
  groupControl?: ReactNode;
  workspace?: boolean;
  queue: ReturnType<typeof useGitSelection>;
  snapshot?: string;
  recheck: number;
  onReviewPending: (pending: boolean) => void;
  onPrepare?: () => void;
  composer: (count: number) => ReactNode;
  children: ReactNode;
};

export const activityPreviewSize = 5;

// A rename has two index entries. Restore them in the same Git operation.
export function indexPaths(files: GitStatusEntry[]) {
  return [...new Set(files.flatMap(f =>
    f.indexStatus === 'R' && f.originalPath ? [f.path, f.originalPath] : [f.path]))];
}
const stagedRange = {kind: 'staged'} as const;
const diskRange = {kind: 'unstaged'} as const;

// The diff may finish loading after Radix has measured the smaller loading row.
function PatchBody({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const body = ref.current;
    const panel = body?.parentElement;
    if (!body || !panel || typeof ResizeObserver === 'undefined') return;
    let frame = 0;
    const observer = new ResizeObserver(([entry]) => {
      // Keep the last measured height while switching between index and disk.
      if (panel.style.getPropertyValue('--patch-height') && body.querySelector('.wg-loading-line')) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => panel.style.setProperty('--patch-height', entry.contentRect.height + 'px'));
    });
    observer.observe(body);
    // Follow the opening animation only until the first lines are visible.
    const list = panel.closest<HTMLElement>('.wg-selection-list[data-review-viewport]');
    let reveal: ResizeObserver | undefined;
    if (list) {
      reveal = new ResizeObserver(() => {
        if (panel.dataset.state !== 'open') return;
        const bounds = list.getBoundingClientRect();
        const patch = panel.getBoundingClientRect();
        const rowHeight = 40;
        if (patch.top < bounds.top || patch.top > bounds.bottom + rowHeight) return;
        // In a very short list, prioritise the first diff lines over the file row.
        const keepRow = Math.min(rowHeight, Math.max(0, bounds.height - 68 - 8));
        const bottom = Math.min(patch.bottom, patch.top + 68);
        if (bottom > bounds.bottom - 8)
          list.scrollTop += Math.min(bottom - bounds.bottom + 8, Math.max(0, patch.top - bounds.top - keepRow));
        if (patch.height >= 68 || (patch.height >= body.offsetHeight - 1 && !body.querySelector('.wg-loading-line')))
          reveal?.disconnect();
      });
      reveal.observe(panel);
    }
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      reveal?.disconnect();
      panel.style.removeProperty('--patch-height');
    };
  }, []);
  return <div ref={ref} className="flow-root">{children}</div>;
}

// The queue belongs to the checkout, not the keyed timeline/PR/Issues pane.
export function useGitSelection(checkout: string, entries: GitStatusEntry[], staged: Set<string>,
  blocked: boolean, onStage: (paths: string[], add: boolean) => Promise<boolean>) {
  const owner = useRef(checkout);
  const [pending, setPending] = useState(new Map<string, boolean>());
  const [writing, setWriting] = useState(false);
  const locked = blocked && !writing;
  const toggle = (paths: string[], add: boolean) => setPending(previous => {
    const next = new Map(previous);
    for (const path of paths) next.set(path, add);
    return next;
  });
  // One index writer per checkout. Coalesce repeat clicks by path, then compare
  // with the refreshed index before sending another batch. Never retry a failed write.
  useLayoutEffect(() => {
    if (owner.current !== checkout) {
      owner.current = checkout;
      setPending(new Map());
      return;
    }
    if (writing || !pending.size) return;
    const changes = [...pending].filter(([path, add]) =>
      staged.has(path) !== add && entries.some(file => file.path === path));
    if (blocked || !changes.length) {
      setPending(new Map());
      return;
    }
    const add = changes[0][1];
    const selected = new Set(changes.filter(([, value]) => value === add).map(([path]) => path));
    const paths: string[] = [];
    for (const file of entries) {
      if (!selected.has(file.path)) continue;
      const pair = add ? [file.path] : indexPaths([file]);
      if (paths.length + pair.length > 100) break;
      paths.push(...pair);
    }
    setWriting(true);
    void onStage(paths, add).then(ok => {
      setPending(current => {
        if (owner.current !== checkout) return current;
        if (!ok) return new Map();
        const next = new Map(current);
        for (const path of paths) if (next.get(path) === add) next.delete(path);
        return next;
      });
      setWriting(false);
    });
  }, [pending, writing, checkout, blocked, staged, entries, onStage]);
  return { locked, pending, toggle };
}

// Only the checkmarks preview queued clicks. Diffs and commits use the verified index.
export function GitActivity({scope, entries, staged, conflicts, conflictActions, truncated, onWork, review, revision,
  preparing, queue, snapshot, recheck, onReviewPending, onPrepare, composer, children, filter = '', tools, groupControl, workspace}: Props) {
  const t = useReviewText();
  const [expanded, setExpanded] = useState<string | null>();
  const { locked, pending, toggle } = queue;
  const selection = pending.size ? new Set(staged) : staged;
  for (const [path, add] of pending) {
    if (add) selection.add(path);
    else selection.delete(path);
  }
  // Git moves new files ahead of untracked ones when staged. Keep the same
  // paths under the pointer for the lifetime of this commit form.
  const [order, setOrder] = useState(() => preparing ? entries.map(f => f.path) : []);
  const rank = new Map(order.map((path, index) => [path, index]));
  const visible = preparing ? entries.filter(f => f.path.toLowerCase().includes(filter))
    .sort((a,b) => (rank.get(a.path) ?? order.length) - (rank.get(b.path) ?? order.length))
    : entries.slice(0, activityPreviewSize);
  const rows = visible.map(file => {
    const disk = file.worktreeStatus !== ' ';
    const checked = ![' ', '?'].includes(file.indexStatus) && staged.has(file.path);
    const range = disk && !(preparing && checked) ? diskRange : stagedRange;
    return { file, disk, checked, range };
  });
  // Share one numstat per visible range. Untracked files have no Git line counts.
  const needs = (range: typeof stagedRange | typeof diskRange) =>
    !truncated && rows.some(row => row.range === range && row.file.indexStatus !== '?');
  const indexStats = useGitComparison(scope, needs(stagedRange) ? stagedRange : undefined,
    revision, { background: true });
  const diskStats = useGitComparison(scope, needs(diskRange) ? diskRange : undefined,
    revision, { background: true, groupUntracked: true });
  const names = new Set<string>();
  const repeated = new Set<string>();
  for (const entry of entries) {
    const name = entry.path.split('/').pop()!;
    if (names.has(name)) repeated.add(name);
    names.add(name);
  }
  const allSelected = visible.every(f => selection.has(f.path));
  const batch = visible.filter(f => allSelected || !selection.has(f.path)).map(f => f.path);
  const more = entries.length > rows.length || truncated;
  const selectLabel = filter
    ? (allSelected ? t('Deselect matches','取消匹配项','取消符合項目') : t('Select matches','选择匹配项','選取符合項目'))
    : (allSelected ? t('Deselect all','取消全选','取消全選') : t('Select all','全选','全選'));
  const longList = preparing && entries.length > activityPreviewSize;
  const grouped = entries.some(f => f.path.endsWith('/'));
  if (!entries.length && !truncated) return null;
  return (
    <section className="wg-live" data-selecting={preparing} data-long={longList}>
      <div className="wg-selection-tools">
        <div className="wg-row">
          {preparing ? <>
            <strong>{t('Commit changes', '提交内容', '提交內容')}</strong>
            <small>{t('Selected', '已选', '已選')} {selection.size} / {entries.length}{(grouped || truncated) && '+'}</small>
            {batch.length > 0 && !truncated && !grouped && new Set(entries.map(f => f.path)).size === entries.length &&
              (batch.length > 100
                ? <small className="ml-auto">{t('Select up to 100','每批最多 100 项','每批最多 100 項')}</small>
                : <button className="wg-link ml-auto" disabled={locked}
                    onClick={() => toggle(batch, !allSelected)}>
                    {selectLabel}
                  </button>)}
            {groupControl}
          </> : <>
            <strong>{t('Uncommitted changes', '未提交改动', '未提交變更')}</strong>
            <small>{entries.length}{(grouped || truncated) && '+'}</small>
            {onPrepare && <button className="wg-btn wg-primary ml-auto" onClick={() => {
              setOrder(entries.map(file => file.path));
              onPrepare();
            }}>
              <GitCommitHorizontal size={15} />
              {t('Commit', '提交', '提交')}
            </button>}
          </>}
        </div>
        {tools}
      </div>
      <div className="wg-selection-list" data-review-viewport={preparing || undefined}>
        <GitFileRows items={rows} pinned={rows.find(row => row.file.path === expanded)}>{({file: f, disk, checked, range}) => {
          const key = JSON.stringify([f.path, f.indexStatus === '?' && staged.has(f.path)]);
          const folder = f.path.endsWith('/');
          const open = !folder && (expanded === undefined ? preparing && !workspace && entries.length === 1 : expanded === f.path);
          const sameName = repeated.has(f.path.split('/').pop()!);
          return <ActivityFile key={key} scope={scope} revision={revision} entry={f} range={range}
            snapshot={snapshot} recheck={recheck} onReviewPending={onReviewPending}
            stats={range === stagedRange ? indexStats : diskStats}
            showPath={folder || sameName} conflict={conflicts.has(f.path)} review={review}
            actions={conflictActions(f.path)}
            partial={disk && checked} checked={checked} selected={pending.get(f.path)} locked={locked}
            eager={visible.length <= 8} preparing={preparing} toggle={toggle} open={open}
            onOpenChange={value => folder ? onWork() : setExpanded(value ? f.path : null)} />;
        }}</GitFileRows>
      </div>
      {!preparing && (more || !scope.sessionId) && <button className="wg-link wg-blue" onClick={onWork}>
        {t('View all changes','查看全部变更','檢視所有變更')} <ChevronRight size={13} />
      </button>}
      {children}
      {composer(selection.size)}
    </section>
  );
}

// Count a new text file from the same bounded read used to expand it. Git's
// numstat omits untracked paths. Only visible rows request a preview.
function addedLines(text: string) {
  let lines = text && !text.endsWith('\n') ? 1 : 0;
  for (let i = text.indexOf('\n'); i !== -1; i = text.indexOf('\n', i + 1)) lines++;
  return lines;
}

function ActivityFile({ scope, revision, entry: f, range, stats: listing, showPath, conflict, review, actions,
  partial, checked, selected: desired, locked, preparing, eager, toggle, open, snapshot, recheck, onReviewPending, onOpenChange }:
  Pick<Props, 'scope' | 'revision' | 'review' | 'preparing' | 'snapshot' | 'recheck' | 'onReviewPending'> & {
    entry: GitStatusEntry;
    range: GitRange;
    stats: ReturnType<typeof useGitComparison>;
    showPath: boolean;
    conflict: boolean;
    actions: ReactNode;
    partial: boolean;
    checked: boolean;
    selected?: boolean;
    locked: boolean;
    eager: boolean;
    toggle: (paths: string[], add: boolean) => void;
    open: boolean;
    onOpenChange: (open: boolean) => void;
  }) {
  const t = useReviewText();
  const folder = f.path.endsWith('/');
  const untracked = f.indexStatus === '?' && !folder;
  const file = { path: f.path, previous: f.originalPath ?? undefined, untracked, added: 0, removed: 0 };
  const row = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  // Avoid reading every untracked file when the complete list opens.
  useLayoutEffect(() => {
    const node = row.current;
    if (eager || !untracked || !node || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting),
      { root: node.closest('.wg-pane'), rootMargin: '80px 0px' });
    observer.observe(node);
    return () => observer.disconnect();
  }, [eager, untracked]);
  // A staged blob changes with the index, not with the polling interval.
  const [side, setSide] = useState<typeof stagedRange | typeof diskRange>();
  const preview = !scope.sessionId && partial && side ? side : range;
  const index = preview.kind === 'staged' ? snapshot : undefined;
  const canRead = !untracked || !!scope.sessionId;
  const patch = useGitComparison(scope, canRead && (open || (untracked && (eager || visible))) ? preview : undefined,
    index ? recheck : revision, { file, background: true, snapshot: index });
  const waiting = preparing && open && checked && !patch?.reply?.data;
  useLayoutEffect(() => {
    if (!waiting) return;
    onReviewPending(true);
    return () => onReviewPending(false);
  }, [waiting, onReviewPending]);
  const [last, setLast] = useState<{ range: GitRange; added: number; removed: number }>();
  const source = untracked ? patch : listing;
  useLayoutEffect(() => {
    if (!source) return;
    if (untracked) {
      const doc = source.reply?.document;
      setLast(doc?.content && !doc.binary && !doc.media ? { range, added: addedLines(doc.content), removed: 0 } : undefined);
    } else {
      const stat = source.reply?.gitFiles?.find(stat => stat.path === f.path && !stat.untracked);
      setLast(stat && !stat.binary ? { range, added: stat.added, removed: stat.removed } : undefined);
    }
  }, [source, untracked, f.path, range]);
  // A partially staged file can have two genuinely different diffs.
  const stats = partial && last?.range !== preview ? undefined : last;
  const counts = stats && !conflict && (stats.added > 0 || stats.removed > 0);
  const selected = desired ?? checked;
  const action = selected ? t('Unstage', '取消暂存', '取消暫存') : t('Stage', '暂存', '暫存');
  const removed = (checked ? f.indexStatus : f.worktreeStatus) === 'D';
  const renamed = checked && f.indexStatus === 'R';
  const label = conflict ? t('Conflict','冲突','衝突')
    : partial && preparing ? t('Staged part only','仅提交暂存部分','僅提交暫存部分')
    : removed ? t('Deleted', '删除', '刪除')
    : renamed ? t('Renamed', '重命名', '重新命名')
    : folder ? t('Folder','新目录','新目錄')
    : checked ? (partial ? t('Partial','部分暂存','部分暫存') : t('Staged','已暂存','已暫存'))
    : f.worktreeStatus === '?' ? null
    : t('Edited','修改','修改');
  return <Collapsible open={open} onOpenChange={onOpenChange}>
    <div ref={row} className="wg-select-row">
      <CollapsibleTrigger className="wg-row wg-quick"
        title={renamed && f.originalPath ? f.originalPath + ' → ' + f.path
          : f.indexStatus === 'A' || untracked ? t('New file','新增文件','新增檔案') + ' · ' + f.path : f.path}>
        <span className="truncate" dir="rtl">
          <bdi dir="ltr">{showPath ? f.path : f.path.split('/').pop()}</bdi>
        </span>
        {counts && <span className="wg-delta" dir="ltr">
          {stats.added > 0 && <span className="wg-ok">+{stats.added}</span>}
          {stats.removed > 0 && <span className="wg-danger">−{stats.removed}</span>}
        </span>}
        <ChevronRight size={13} />
        {label && (removed || renamed || partial || folder || (!preparing && (!counts || checked)) || f.indexStatus === '?') && (
          <small className={'ml-auto ' + (conflict || removed ? 'wg-danger'
            : checked ? 'wg-blue' : f.worktreeStatus === '?' ? 'wg-ok' : '')}>{label}</small>
        )}
      </CollapsibleTrigger>
      {actions}
      {preparing && !folder && <label className="wg-tick" title={action + ' ' + f.path}>
        <input type="checkbox" checked={selected} disabled={locked} aria-busy={desired !== undefined}
          aria-label={action + ' ' + f.path} onChange={() => toggle([f.path], !selected)} />
        <span><Check size={12} strokeWidth={3} aria-hidden /></span>
      </label>}
    </div>
    <CollapsibleContent className="codepro-disclosure-content wg-reveal" inert={!open}>
      <PatchBody>
        <div className="wg-quick-patch wb-review-wrap">
          <GitPatchContent scope={scope} file={file} result={patch} background />
        </div>
        {partial && <div className="wg-row">
          <button className={scope.sessionId || preview === stagedRange ? 'wg-link wg-blue' : 'wg-link'} aria-pressed={!scope.sessionId ? preview === stagedRange : undefined}
            onClick={() => scope.sessionId ? review(stagedRange, f.path) : setSide(stagedRange)}>
            {t('Staged diff','已暂存差异','已暫存差異')}
          </button>
          <button className={!scope.sessionId && preview === diskRange ? 'wg-link wg-blue' : 'wg-link'} aria-pressed={!scope.sessionId ? preview === diskRange : undefined}
            onClick={() => scope.sessionId ? review(diskRange, f.path) : setSide(diskRange)}>
            {t('Unstaged diff','未暂存差异','未暫存差異')}
          </button>
        </div>}
      </PatchBody>
    </CollapsibleContent>
  </Collapsible>;
}
