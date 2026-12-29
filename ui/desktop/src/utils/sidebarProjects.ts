import { useSyncExternalStore } from 'react';
import { AppEvents } from '../constants/events';
import type { acpListSessions, SessionListItem } from '../acp/sessions';
import { groupNavigationSessions, getProjectLabel, workspaceLabel, projectPathIdentity, type ProjectGroup } from './projectSessions';
const KEY = 'codebuddy.sidebarProjects.v1';
const EVENT = 'codebuddy-sidebar-projects-changed';
type Entry = { path: string; removed?: boolean; label?: string };
const EMPTY: readonly Entry[] = [];
let rawCache: string | null | undefined;
let cache: readonly Entry[] = EMPTY;
// Repository selection and project-wide actions must include chats beyond the recent list.
export async function listSidebarProjects(list: typeof acpListSessions) {
  const sessions: SessionListItem[] = [];
  let cursor: string | null = null;
  do {
    const page = await list(cursor, undefined, 'unified');
    sessions.push(...page.sessions.filter(s => !s.archivedAt));
    cursor = page.nextCursor;
  } while (cursor);
  const root = window.appConfig?.get('CODEBUDDY_WORKSPACE_ROOT');
  const { projects } = groupNavigationSessions(sessions, typeof root === 'string' ? root : '');
  return retainSidebarProjects(projects, readSidebarProjects()).projects;
}
export function readSidebarProjects(): readonly Entry[] {
  let raw: string | null;
  try { raw = localStorage.getItem(KEY); } catch { return EMPTY; }
  if (raw === rawCache) return cache;
  rawCache = raw;
  try {
    const value: unknown = JSON.parse(raw ?? '[]');
    cache = Array.isArray(value) ? value.filter((v): v is Entry => v && typeof v.path === 'string' && v.path.trim().length > 0).map(v => ({ path: v.path, removed: v.removed === true, label: typeof v.label === 'string' ? v.label : undefined })) : EMPTY;
  } catch { cache = EMPTY; }
  return cache;
}
function save(entries: readonly Entry[]) {
  const raw = JSON.stringify(entries);
  if (localStorage.getItem(KEY) === raw) return;
  localStorage.setItem(KEY, raw);
  window.dispatchEvent(new Event(EVENT));
}
export function rememberSidebarProjects(projects: (string | Pick<ProjectGroup, 'path' | 'label'>)[]) {
  const entries = [...readSidebarProjects()];
  for (const project of projects) {
    const { path, label } = typeof project === 'string' ? { path: project, label: undefined } : project;
    const index = entries.findIndex(e => projectPathIdentity(e.path) === projectPathIdentity(path));
    if (index < 0) entries.push({ path, label });
    else if (label && !entries[index].removed && (!entries[index].label || entries[index].label === getProjectLabel(path)))
      entries[index] = { ...entries[index], label };
  }
  save(entries);
}
export function setSidebarProjectVisible(path: string, visible: boolean) {
  const entries = [...readSidebarProjects()];
  const index = entries.findIndex(e => projectPathIdentity(e.path) === projectPathIdentity(path));
  if (index < 0) entries.push({ path, removed: !visible });
  else entries[index] = { ...entries[index], removed: !visible };
  save(entries);
}
export function notifySidebarPlacement(sessionId: string, placement: 'project' | 'tasks', workingDir?: string, sidebarProjectDir?: string) {
  const cwd = sidebarProjectDir ?? workingDir;
  if (placement === 'project' && cwd && readSidebarProjects().some(e => e.removed && projectPathIdentity(e.path) === projectPathIdentity(cwd)))
    setSidebarProjectVisible(cwd, true);
  window.dispatchEvent(new CustomEvent(AppEvents.SESSION_PLACEMENT_CHANGED, {
    detail: { sessionId, sidebarPlacement: placement, sidebarProjectDir },
  }));
}
export function retainSidebarProjects(groups: ProjectGroup[], entries: readonly Entry[], tasks: ProjectGroup['sessions'] = []) {
  const saved = new Map(entries.map(entry => [projectPathIdentity(entry.path), entry]));
  const projects: ProjectGroup[] = [];
  const hiddenSessions: ProjectGroup['sessions'] = [];
  for (const group of groups) {
    const entry = saved.get(projectPathIdentity(group.path));
    if (entry?.removed) hiddenSessions.push(...group.sessions);
    else if (entry?.label && entry.label !== getProjectLabel(group.path))
      projects.push({ ...group, label: entry.label });
    else projects.push(group);
  }
  for (const entry of entries) {
    const key = projectPathIdentity(entry.path);
    if (entry.removed || projects.some(group => projectPathIdentity(group.path) === key)) continue;
    const task = tasks.find(item => item.sidebarPlacement === 'tasks' && projectPathIdentity(item.workingDir) === key);
    const label = entry.label || workspaceLabel(entry.path, task?.workspaceOrigin, task?.name, task?.agentProfile?.name);
    projects.push({ path: entry.path, label, sessions: [], lastActivityAt: '' });
  }
  return { projects, hiddenSessions };
}
function subscribe(notify: () => void) {
  const storage = (event: StorageEvent) => { if (event.key === KEY || event.key === null) notify(); };
  window.addEventListener(EVENT, notify); window.addEventListener('storage', storage);
  return () => { window.removeEventListener(EVENT, notify); window.removeEventListener('storage', storage); };
}
export const useSidebarProjects = () => useSyncExternalStore(subscribe, readSidebarProjects, () => EMPTY);
