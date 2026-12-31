import { useEffect, useMemo, useLayoutEffect, useState, useRef, useCallback } from 'react';
import { parseStatus, parseConflicts } from '../acp/git';
import { gitActionName } from '../acp/gitActions';
import { getModelToolRequests, getToolResponses, isConversationTurnStart, type Message } from '../types/message';
import type { PanelScope, GithubOverview, GitCheckout } from './workspacePanelTypes';

export function branchRelation(checkout: GitCheckout, remote: GithubOverview) {
  const oid = remote.ref?.target.oid;
  if (!oid) return 'unpublished';
  if (oid === checkout.head) return 'same';
  // Counts describe the last fetched tracking ref. Never apply them to a new tip.
  if (oid !== checkout.tracking) return 'changed';
  const { ahead, behind } = parseStatus(checkout.status);
  if (ahead && behind) return 'diverged';
  if (behind) return 'behind';
  return ahead ? 'ahead' : 'changed';
}

// ACP can append a response to an earlier group. Match by call ID within
// this turn, independently of which operation happens to render last.
function turnReceipts(messages: Message[]) {
  const replies = new Set<string>();
  const pushes = new Set<string>();
  let receipt: string | undefined;
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i];
    if (message.metadata && isConversationTurnStart(message)) break;
    const results = getToolResponses(message);
    receipt ??= results[results.length - 1]?.id;
    for (const result of results) replies.add(result.id);
    for (const request of getModelToolRequests(message)) {
      const call = request.toolCall.status === 'success' ? request.toolCall.value : request.toolCall;
      if (call && typeof call === 'object' && 'name' in call &&
          typeof call.name === 'string' && gitActionName(call.name) === 'git_push')
        pushes.add(request.id);
    }
  }
  for (const id of pushes) if (!replies.has(id)) pushes.delete(id);
  return { receipt, pushes };
}

function remoteKey(c: GitCheckout) {
  return JSON.stringify([c.slug, c.branch, c.head]);
}

function decode(checkout: GitCheckout) {
  return {
    checkout,
    status: parseStatus(checkout.status),
    conflicts: parseConflicts(checkout.conflicts),
  };
}

// The Git request can outlive its tab. Keep only in-flight operations, keyed by
// workspace, and refresh whichever view is mounted when the request finishes.
type GitAction = { label: string; linking: boolean; indexOnly: boolean };
type Refresh = (invalidateRemote: boolean, indexOnly: boolean) => Promise<void> | undefined;
const actions = new Map<string, GitAction>();
const views = new Set<{
  root: string;
  show: (action: GitAction | undefined) => void;
  refresh: Refresh;
}>();

export function useGitOperation(root: string, refresh: Refresh) {
  const [action, setAction] = useState(() => actions.get(root));
  useLayoutEffect(() => {
    const view = { root, show: setAction, refresh };
    views.add(view);
    setAction(actions.get(root));
    return () => { views.delete(view); };
  }, [root, refresh]);

  function begin(label: string, linking = false, indexOnly = false) {
    if (actions.has(root)) return;
    const next = { label, linking, indexOnly };
    actions.set(root, next);
    for (const view of views) if (view.root === root) view.show(next);
    return async (invalidateRemote = false) => {
      try {
        const current = [...views].filter(view => view.root === root);
        await Promise.all(current.map(view => view.refresh(invalidateRemote, indexOnly)));
      } finally {
        actions.delete(root);
        for (const view of views) if (view.root === root) view.show(undefined);
      }
    };
  }
  return { action: action?.label, linking: action?.linking, indexOnly: action?.indexOnly, begin };
}

export function useGitOverview(
  scope: PanelScope,
  active: boolean,
  messages: Message[],
  running: boolean,
  includeFiles = false
) {
  const [local, setLocal] = useState<ReturnType<typeof decode> | null>();
  const [localRevision, setLocalRevision] = useState(0);
  const [cloud, setCloud] = useState<{ key: string; data?: GithubOverview; time: number; blocked?: 'disabled' | 'unset' }>();
  const [error, setError] = useState(false);
  const [pending, setPending] = useState(false);
  // Index writes need a fresh local preflight, not a forced GitHub lookup.
  type ReadMode = boolean | 'index';
  const request = useRef<((force: ReadMode, invalidateRemote?: boolean) => Promise<void> | undefined) | undefined>(undefined);
  const refresh = useCallback((invalidateRemote = false, indexOnly = false) => {
    if (invalidateRemote) setCloud(undefined);
    return request.current?.(indexOnly ? 'index' : true, invalidateRemote);
  }, []);
  const { receipt, pushes } = useMemo(() => turnReceipts(messages), [messages]);
  // The file list needs more detail, not a new remote subscription.
  const files = useRef(includeFiles);
  useEffect(() => {
    files.current = includeFiles;
    if (includeFiles) request.current?.(false);
  }, [includeFiles]);
  useEffect(() => {
    if (!active) return;
    let loading: Promise<void> | undefined;
    let cancelled = false,
      again = false,
      reset: ReadMode = false;
    let compactOnly = false;
    let cloudAt = 0,
      lastKey = '',
      lastTracking = '',
      remoteSeq = 0;
    const readLocal = async (force: ReadMode) => {
      if (force === true) setPending(true);
      try {
        const detailed = files.current && (!compactOnly || force);
        const { checkout } = await window.electron.workspacePanel({
          action: 'review-git',
          scope,
          overview: detailed ? 'files' : 'local',
        });
        if (cancelled || reset) return;
        const next = checkout ? decode(checkout) : null;
        if (detailed) {
          compactOnly = !!next?.status.entries.some(file => file.indexStatus === '?' && file.path.endsWith('/'));
        }
        setLocal(next);
        setLocalRevision(value => value + 1);
        setError(false);
        const key = checkout && remoteKey(checkout);
        if (!checkout?.slug || next?.status.detached || !key) {
          remoteSeq++;
          lastKey = '';
          setCloud(undefined);
          return;
        }
        // Push updates tracking without changing HEAD. If GitHub already confirmed that
        // commit, don't flash an unknown state while the local tracking ref catches up.
        const trackingChanged = checkout.tracking !== lastTracking;
        if (force === true || key !== lastKey || trackingChanged || Date.now() - cloudAt > 30000) {
          if (trackingChanged) {
            setCloud((old) => (old?.data?.ref?.target.oid === checkout.head ? old : undefined));
          }
          lastKey = key;
          lastTracking = checkout.tracking;
          cloudAt = Date.now();
          const seq = ++remoteSeq;
          // Local status must not wait for a slow or disconnected GitHub.
          void window.electron.getSetting('networkAccessAllowed').then(async allowed => {
            if (cancelled || seq !== remoteSeq) return;
            if (allowed !== true) {
              setCloud({ key, time: Date.now(), blocked: allowed === false ? 'disabled' : 'unset' });
              return;
            }
            const reply = await window.electron.workspacePanel({ action: 'review-git', scope, overview: 'github' });
            if (cancelled || seq !== remoteSeq) return;
            const data =
              reply.githubBranch === checkout.branch &&
              reply.github?.nameWithOwner.toLowerCase() === checkout.slug?.toLowerCase()
                ? reply.github
                : undefined;
            setCloud({ key, data, time: Date.now() });
          }).catch(() => {
            if (!cancelled && seq === remoteSeq) setCloud({ key, time: Date.now() });
          });
        }
      } catch {
        if (!cancelled && !reset) {
          setError(true);
          setLocal(undefined);
          setCloud(undefined);
          remoteSeq++;
          lastKey = '';
        }
      }
    };
    // A write may finish during an older poll. Its caller must wait for the
    // queued checkout read, while GitHub verification continues independently.
    const read = (force: ReadMode): Promise<void> | undefined => {
      if (cancelled || document.hidden) return;
      if (loading) {
        again = true;
        if (force && reset !== true) reset = force;
        return loading;
      }
      loading = readLocal(force).finally(() => {
        loading = undefined;
        const followUp = again && !cancelled && !document.hidden;
        const forceNext = reset;
        again = reset = false;
        if (followUp) return read(forceNext);
        if (!cancelled) setPending(false);
        return undefined;
      });
      return loading;
    };
    request.current = (force, invalidateRemote) => {
      // A pre-push response must not re-enable Push while its verification is pending.
      if (invalidateRemote) remoteSeq++;
      return read(force);
    };
    const visible = () => void read(true);
    visible();
    const timer = setInterval(() => {
      if (!loading) void read(false);
    }, 6000);
    window.addEventListener('focus', visible);
    document.addEventListener('visibilitychange', visible);
    return () => {
      cancelled = true;
      clearInterval(timer);
      window.removeEventListener('focus', visible);
      document.removeEventListener('visibilitychange', visible);
      request.current = undefined;
    };
  }, [scope, active]);
  const previous = useRef({ receipt, pushes, running, active });
  const scheduled = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useLayoutEffect(() => {
    const prior = previous.current;
    previous.current = { receipt, pushes, running, active };
    const pushed = [...pushes].some(id => !prior.pushes.has(id));
    if (!pushed && prior.active === active && prior.running === running && prior.receipt === receipt) return;
    clearTimeout(scheduled.current);
    if (pushed) {
      if (active && prior.active) void refresh(true);
      else setCloud(undefined); // Reopening already schedules a fresh lookup.
    } else if (active && prior.active) {
      scheduled.current = setTimeout(() => request.current?.(!running), 250);
    }
  }, [pushes, receipt, running, active, refresh]);
  useEffect(() => () => clearTimeout(scheduled.current), []);
  const c = local?.checkout;
  const verified = c && cloud?.key === remoteKey(c) ? cloud : undefined;
  return { local, localRevision, cloud: verified, error, refresh, pending };
}
