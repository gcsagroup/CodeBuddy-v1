import { beforeEach, describe, expect, it } from 'vitest';
import { readSidebarProjects, rememberSidebarProjects, retainSidebarProjects, setSidebarProjectVisible } from './sidebarProjects';
import type { ProjectGroup } from './projectSessions';
beforeEach(() => localStorage.clear());
const group: ProjectGroup = { path: 'D:/project', label: 'project', sessions: [{ id: 'chat' } as ProjectGroup['sessions'][number]], lastActivityAt: '' };
describe('sidebar project lifetime', () => {
  it('retains an empty project after its final chat leaves and after rereading storage', () => {
    rememberSidebarProjects([group.path]);
    expect(retainSidebarProjects([], readSidebarProjects()).projects).toEqual([{ ...group, sessions: [] }]);
    expect(JSON.parse(localStorage.getItem('codebuddy.sidebarProjects.v1')!)).toEqual([{ path: group.path }]);
  });
  it('keeps the last project label when the chat has moved to another directory', () => {
    const path = 'D:/workspace/2026-12-29/task-abcd1234';
    rememberSidebarProjects([{ path, label: 'Lemon Todo' }]);
    setSidebarProjectVisible(path, true);
    expect(retainSidebarProjects([], readSidebarProjects()).projects[0]).toMatchObject({ path, label: 'Lemon Todo', sessions: [] });
  });
  it('keeps the project name when a different chat moves in, including after the last chat left', () => {
    const path = 'D:/workspace/2026-12-29/task-abcd1234';
    rememberSidebarProjects([{ path, label: 'Lemon Todo' }]);
    const moved = { ...group, path, label: 'Mint Todo', sessions: [
      { ...group.sessions[0], workspaceSessionId: 'new-scope', workspaceOrigin: 'default' as const },
    ] };
    rememberSidebarProjects([moved]);
    const result = retainSidebarProjects([moved], readSidebarProjects());
    expect(result.projects[0].label).toBe('Lemon Todo');
    expect(result.hiddenSessions).toEqual([]);
    expect(retainSidebarProjects([], readSidebarProjects()).projects[0].label).toBe('Lemon Todo');
  });
  it('removal hides the project while keeping its chats accessible, without mutating their directory', () => {
    rememberSidebarProjects([group.path]); setSidebarProjectVisible(group.path, false);
    rememberSidebarProjects([group.path]);
    const result = retainSidebarProjects([group], readSidebarProjects());
    expect(result.projects).toEqual([]); expect(result.hiddenSessions).toEqual(group.sessions);
    expect(group.sessions).toHaveLength(1);
    setSidebarProjectVisible(group.path, true);
    expect(retainSidebarProjects([group], readSidebarProjects()).projects).toEqual([group]);
  });
  it('ignores corrupted saved entries and deduplicates Windows paths', () => {
    localStorage.setItem('codebuddy.sidebarProjects.v1', '[null, {"path": 3}]');
    expect(readSidebarProjects()).toEqual([]);
    rememberSidebarProjects(['D:/project', 'd:\\project']);
    expect(readSidebarProjects()).toHaveLength(1);
  });
});
