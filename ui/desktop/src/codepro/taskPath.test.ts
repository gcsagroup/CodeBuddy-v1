import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { proposeTaskPath } from './taskPath';
import { taskTitleHint } from './inspectLaunchWorkspace';
import { workspaceLabel } from '../utils/projectSessions';

const day = new Date(2026, 11, 24);
let root: string;
beforeEach(async () => {
  root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'cbd-name-')));
});
afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

it('never reuses an occupied name, and leaves creation to the workspace lease', async () => {
  const first = await proposeTaskPath(root, '周报组', day);
  expect(path.basename(first)).toBe('周报组');
  await fs.mkdir(first);
  await fs.writeFile(path.join(first, 'keep'), 'original');
  const second = await proposeTaskPath(root, '周报组', day);
  expect(second).toBe(first + '-2');
  expect(workspaceLabel(second, 'default', '周报组')).toBe('周报组-2');
  await fs.mkdir(second);
  await fs.writeFile(first + '-3', 'occupied');
  await fs.mkdir(first + '-4');
  const next = await proposeTaskPath(root, '周报组', day);
  expect(next).toBe(first + '-5');
  expect(await fs.readFile(first + '-3', 'utf8')).toBe('occupied');
  expect(await fs.readFile(path.join(first, 'keep'), 'utf8')).toBe('original');
  await expect(fs.stat(next)).rejects.toMatchObject({ code: 'ENOENT' });
});

it('keeps a preexisting date folder untouched and cannot escape via a display name', async () => {
  const existing = path.join(root, '2026-12-24');
  await fs.mkdir(existing);
  const candidate = await proposeTaskPath(root, '../..\\CON:<>|履历', day);
  expect(path.dirname(candidate)).toBe(root);
  expect(await fs.readdir(existing)).toEqual([]);
  expect(path.basename(candidate)).toMatch(/^2026-12-24-CON 履历$/);
});

it('uses a task title only for display and preserves explicitly selected folders', async () => {
  const task = await proposeTaskPath(root, undefined, day);
  expect(workspaceLabel(task, 'default', '整理报告')).toBe('整理报告');
  expect(workspaceLabel(task, 'selected', '整理报告')).toBe(path.basename(task));
  const team = await proposeTaskPath(root, '周报组', day);
  expect(workspaceLabel(team, 'default', '整理报告', '主笔')).toBe('周报组');
  expect(workspaceLabel('2026-12-24-12-13-14-abcd1234', 'default', '旧聊天')).toBe('旧聊天');
});

it('uses short titles without copying a long prompt or path and avoids reserved device names', async () => {
  expect(taskTitleHint('111')).toBe('111');
  expect(taskTitleHint('库存管理系统\n请完成开发')).toBe('库存管理系统');
  expect(taskTitleHint('C:\\Users\\test')).toBeUndefined();
  expect(taskTitleHint('https://example.com/?token=123')).toBeUndefined();
  expect(taskTitleHint('长'.repeat(80))).toBeUndefined();
  expect(path.basename(await proposeTaskPath(root, 'CON', day))).toMatch(/^CON-[a-f0-9]{8}$/);
});

it('retains full repository names and numbers collisions without changing task names', async () => {
  const name = 'cbd-cafe.ledger-1228-2012-more';
  const first = await proposeTaskPath(root, name, day, 'repository');
  expect(path.basename(first)).toBe(name);
  await fs.mkdir(first);
  expect(await proposeTaskPath(root, name, day, 'repository')).toBe(first + '-2');
  expect(path.basename(await proposeTaskPath(root, name, day))).toHaveLength(24);
  expect(path.basename(await proposeTaskPath(root, 'CON.txt', day, 'repository'))).toBe('_CON.txt');
});
