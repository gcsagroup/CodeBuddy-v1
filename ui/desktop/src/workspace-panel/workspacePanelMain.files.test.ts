import { EventEmitter } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, expect, it, vi } from 'vitest';

const hooks = vi.hoisted(() => ({
  ipc: vi.fn(),
  from: vi.fn(),
  reveal: vi.fn(),
  copy: vi.fn(),
  open: vi.fn(),
  menu: vi.fn(),
  save: vi.fn(),
  image: vi.fn(),
  copyImage: vi.fn(),
  external: vi.fn(),
  download: vi.fn(),
  confirm: vi.fn(),
  chooseApp: vi.fn(),
  launch: vi.fn(),
  codeOpen: vi.fn(),
  targetChoice: vi.fn(),
  targetLaunch: vi.fn(),
  associationOpen: vi.fn(),
  systemChoose: vi.fn(),
}));
vi.mock('./workspaceWindowsAssociations', () => ({
  openWindowsAssociation: hooks.associationOpen,
  chooseWindowsApplication: hooks.systemChoose,
}));
vi.mock('./workspaceCodeEditor', () => ({ openCodeFile: hooks.codeOpen, listTargetApplications: hooks.targetChoice, launchCodeEditor: hooks.targetLaunch }));
beforeEach(() => {
  vi.clearAllMocks();
  hooks.codeOpen.mockImplementation(async (...args) => {
    await args[5]();
    return 'opened';
  });
});
vi.mock('electron', () => ({
  app: { on: vi.fn() },
  BrowserWindow: { fromWebContents: hooks.from },
  ipcMain: { handle: hooks.ipc },
  net: {},
  protocol: { registerSchemesAsPrivileged: vi.fn() },
  shell: { showItemInFolder: hooks.reveal, openPath: hooks.open, openExternal: hooks.external },
  clipboard: { writeText: hooks.copy, writeImage: hooks.copyImage },
  Menu: { buildFromTemplate: hooks.menu },
  dialog: {
    showSaveDialog: hooks.save,
    showMessageBox: hooks.confirm,
    showOpenDialog: hooks.chooseApp,
  },
  nativeImage: { createFromPath: hooks.image },
  WebContentsView: vi.fn(),
}));
import { registerWorkspacePanel } from './workspacePanelMain';

it('releases window and renderer callbacks on reload, crash and close', async () => {
  const wc = Object.assign(new EventEmitter(), {
    id: 300173, mainFrame: {}, session: { protocol: { handle: vi.fn() } },
  });
  const win = Object.assign(new EventEmitter(), { webContents: wc });
  hooks.from.mockReturnValue(win);
  registerWorkspacePanel();
  const pick = hooks.ipc.mock.calls.find(([name]) => name === 'workspace-open-local')![1];
  const event = { sender: wc, senderFrame: wc.mainFrame };
  for (let i = 0; i < 12; i++) {
    hooks.chooseApp.mockResolvedValueOnce({ canceled: true, filePaths: [] });
    await pick(event, 'file');
    wc.emit('did-start-navigation', {}, 'about:blank#hash', true, true);
    wc.emit('did-start-navigation', {}, 'about:blank', false, false);
    expect(win.listenerCount('closed')).toBe(1);
    if (i === 11) win.emit('closed');
    else if (i === 10) wc.emit('render-process-gone');
    else wc.emit('did-start-navigation', {}, 'about:blank', false, true);
    expect(win.eventNames()).toEqual([]);
    expect(wc.eventNames()).toEqual([]);
  }
});

it('opens native file/folder selections without changing session roots or granting sibling access', async () => {
  const base = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'cb-local-picker-')));
  try {
    const root = path.join(base, 'folder');
    await fs.mkdir(root);
    const file = path.join(root, '中文.txt');
    await fs.writeFile(file, '本地文件验收');
    await fs.writeFile(path.join(root, 'other.txt'), 'sibling');
    await fs.writeFile(path.join(base, 'outside.txt'), 'outside');
    const wc = Object.assign(new EventEmitter(), {
      id: 98761,
      mainFrame: {},
      session: { protocol: { handle: vi.fn() } },
    });
    const win = Object.assign(new EventEmitter(), { webContents: wc });
    hooks.from.mockReturnValue(win);
    registerWorkspacePanel();
    const pick = hooks.ipc.mock.calls.find(([name]) => name === 'workspace-open-local')![1];
    const ipc = hooks.ipc.mock.calls.find(([name]) => name === 'workspace-panel')![1];
    const event = { sender: wc, senderFrame: wc.mainFrame };
    await expect(pick({ ...event, senderFrame: {} }, 'file')).rejects.toThrow('main frame');
    hooks.chooseApp.mockResolvedValueOnce({ canceled: true, filePaths: [] });
    expect(await pick(event, 'file')).toBeNull();
    hooks.chooseApp.mockResolvedValueOnce({ canceled: false, filePaths: [file] });
    const selected = await pick(event, 'file');
    expect(hooks.chooseApp).toHaveBeenLastCalledWith(win, { properties: ['openFile'] });
    expect(
      (await ipc(event, { scope: selected.scope, action: 'read', path: selected.path })).document
        .content
    ).toBe('本地文件验收');
    await expect(
      ipc(event, { scope: selected.scope, action: 'read', path: 'other.txt' })
    ).rejects.toThrow('Only the selected');
    await expect(ipc(event, { scope: selected.scope, action: 'list', path: '' })).rejects.toThrow(
      'Only the selected'
    );
    await expect(
      ipc(event, {
        scope: selected.scope,
        action: 'save',
        path: selected.path,
        content: 'overwrite',
        version: '',
      })
    ).rejects.toThrow('read-only');
    await expect(
      ipc(event, {
        scope: { ...selected.scope, sessionId: 'desktop-files:forged' },
        action: 'read',
        path: selected.path,
      })
    ).rejects.toThrow('picker');
    const original = { sessionId: 'unchanged-conversation', root };
    await ipc(event, { scope: original, action: 'list', path: '' });
    hooks.chooseApp.mockResolvedValueOnce({ canceled: false, filePaths: [root] });
    const folder = await pick(event, 'directory');
    expect(hooks.chooseApp).toHaveBeenLastCalledWith(win, { properties: ['openDirectory'] });
    expect(
      (await ipc(event, { scope: folder.scope, action: 'list', path: '' })).entries
    ).toHaveLength(2);
    await expect(
      ipc(event, { scope: folder.scope, action: 'read', path: '../outside.txt' })
    ).rejects.toThrow('outside');
    await expect(ipc(event, { scope: folder.scope, action: 'terminal-create' })).rejects.toThrow(
      'read-only'
    );
    await expect(
      ipc(event, { scope: folder.scope, action: 'read-reference', path: '../outside.txt' })
    ).rejects.toThrow('read-only');
    expect(
      (await ipc(event, { scope: original, action: 'read', path: 'other.txt' })).document.content
    ).toBe('sibling');
    await expect(ipc(event, { scope: selected.scope, action: 'list-open-targets', path: 'other.txt' }))
      .rejects.toThrow('Only the selected');
    await ipc(event, { scope: folder.scope, action: 'open-target', path: '' });
    expect(hooks.open).toHaveBeenLastCalledWith(root);
    await ipc(event, { scope: selected.scope, action: 'open-target', path: selected.path });
    expect(hooks.open).toHaveBeenLastCalledWith(file);
    const appChoice = { path: 'C:/Apps/Code.exe', label: 'Code', kind: 'vscode' };
    hooks.targetChoice.mockResolvedValue([{ label: 'Code', choice: appChoice }]);
    const list = { scope: folder.scope, action: 'list-open-targets', path: '' };
    const first = await ipc(event, list);
    const second = await ipc(event, list);
    expect(JSON.stringify(second)).not.toContain('Code.exe');
    expect(hooks.targetLaunch).not.toHaveBeenCalled();
    const launch = { ...list, action: 'open-target', choiceId: second.openItems[0].id };
    expect(launch.choiceId).toBeTruthy();
    await expect(ipc(event, { ...launch, choiceId: first.openItems[0].id })).rejects.toThrow('changed');
    await expect(ipc(event, { ...launch, choiceId: appChoice.path })).rejects.toThrow('changed');
    await expect(ipc(event, { ...launch, path: 'other.txt' })).rejects.toThrow('changed');
    await ipc(event, launch);
    await expect(ipc(event, launch)).rejects.toThrow('changed');
    expect(hooks.targetLaunch).toHaveBeenCalledOnce();
    expect(hooks.targetLaunch).toHaveBeenLastCalledWith(appChoice, root, undefined);
    await expect(ipc(event, { scope: folder.scope, action: 'open-target', path: '../outside.txt' })).rejects.toThrow('outside');
    await expect(ipc(event, { scope: selected.scope, action: 'open-target', path: 'other.txt' })).rejects.toThrow('Only the selected');
    await fs.writeFile(path.join(root, 'run.exe'), 'not an executable');
    await expect(ipc(event, { scope: folder.scope, action: 'open-target', path: 'run.exe' })).rejects.toThrow('only be previewed');
    await fs.writeFile(path.join(root, 'script.py'), 'print(1)');
    await ipc(event, { scope: folder.scope, action: 'open-target', path: 'script.py' });
    expect(hooks.codeOpen).toHaveBeenCalled();
    expect(hooks.open).not.toHaveBeenCalledWith(path.join(root, 'script.py'));
    for (const name of ['.gitignore', '.editorconfig']) {
      await fs.writeFile(path.join(root, name), 'fixture');
      hooks.targetChoice.mockResolvedValueOnce([{ label: 'App', choice: { associationId: 'installed-handler' } }]);
      const { openItems } = await ipc(event, { ...list, path: name });
      await ipc(event, { ...launch, path: name, choiceId: openItems[0].id });
      expect(hooks.associationOpen).toHaveBeenLastCalledWith(path.join(root, name), 'installed-handler');
    }
    const launches = hooks.associationOpen.mock.calls.length;
    hooks.targetChoice.mockImplementationOnce(async () => { win.emit('closed'); return []; });
    await expect(ipc(event, { scope: folder.scope, action: 'list-open-targets', path: '.gitignore' })).rejects.toThrow('changed');
    expect(hooks.associationOpen).toHaveBeenCalledTimes(launches);
    expect(await fs.readFile(file, 'utf8')).toBe('本地文件验收');
    win.emit('closed');
  } finally {
    await fs.rm(base, { recursive: true, force: true });
  }
});

it('previews external source directly and limits file-menu actions to the referenced file', async () => {
  const base = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'cb-reference-')));
  const root = path.join(base, 'workspace');
  try {
    await fs.mkdir(root);
    const outside = path.join(base, 'source.mjs');
    await fs.writeFile(outside, 'export const verified = true;');
    const wc = Object.assign(new EventEmitter(), {
      id: 1878,
      mainFrame: {},
      session: { protocol: { handle: vi.fn() } },
    });
    const win = Object.assign(new EventEmitter(), { webContents: wc });
    hooks.from.mockReturnValue(win);
    registerWorkspacePanel();
    const ipc = hooks.ipc.mock.calls.find(([name]) => name === 'workspace-panel')![1];
    const event = { sender: wc, senderFrame: wc.mainFrame };
    const scope = { sessionId: 'external-reference', root };
    await fs.writeFile(path.join(root, 'inside.mjs'), 'export const inside = true;');
    const confirmations = hooks.confirm.mock.calls.length;
    expect(
      (await ipc(event, { scope, action: 'read-reference', path: 'inside.mjs' })).document?.content
    ).toBe('export const inside = true;');
    expect(hooks.confirm.mock.calls).toHaveLength(confirmations);
    expect(() =>
      ipc({ ...event, senderFrame: {} }, { scope, action: 'read-reference', path: '../source.mjs' })
    ).toThrow('main frame');
    const reply = await ipc(event, { scope, action: 'read-reference', path: '../source.mjs' });
    expect(reply.reference).toEqual({
      path: await fs.realpath(outside),
      content: 'export const verified = true;',
    });
    expect(hooks.confirm.mock.calls).toHaveLength(confirmations);
    const reference = { scope, path: '../source.mjs', reference: true };
    await ipc(event, { ...reference, action: 'open-external', line: 141 });
    expect(hooks.codeOpen).toHaveBeenLastCalledWith(
      win,
      await fs.realpath(outside),
      141,
      false,
      expect.any(Object),
      expect.any(Function)
    );
    expect(hooks.open).not.toHaveBeenCalled();
    expect(hooks.external).not.toHaveBeenCalled();
    await ipc(event, { ...reference, action: 'copy-path' });
    expect(hooks.copy).toHaveBeenLastCalledWith(await fs.realpath(outside));
    await ipc(event, { ...reference, action: 'copy-text' });
    expect(hooks.copy).toHaveBeenLastCalledWith('export const verified = true;');
    await ipc(event, { ...reference, action: 'reveal' });
    expect(hooks.reveal).toHaveBeenLastCalledWith(await fs.realpath(outside));
    const saved = path.join(base, 'copy.mjs');
    hooks.save.mockResolvedValueOnce({ canceled: false, filePath: saved });
    await ipc(event, { ...reference, action: 'save-as' });
    expect(await fs.readFile(saved, 'utf8')).toBe('export const verified = true;');
    const labels = {
      preview: 'Open file',
      'open-external': 'Open',
      'open-with': 'Open with',
      chooseApplication: 'Choose…',
      'save-as': 'Save as…',
      'copy-path': 'Copy path',
      'copy-text': 'Copy contents',
      reveal: 'Show in folder',
    };
    let menu: Array<{ label?: string; submenu?: Array<{ label?: string; click: () => void }> }> =
      [];
    hooks.menu.mockImplementationOnce((items) => {
      menu = items;
      return { popup: ({ callback }: { callback: () => void }) => callback() };
    });
    await ipc(event, { ...reference, action: 'file-menu', kind: 'link', labels });
    expect(menu.map((item) => item.label).filter(Boolean)).toEqual([
      'Open file',
      'Open in code editor',
      'Open with',
      'Save as…',
      'Copy path',
      'Copy contents',
      'Show in folder',
    ]);
    expect(
      menu.find((item) => item.label === 'Open with')?.submenu?.map((item) => item.label)
    ).toEqual(['Open file', 'Open in code editor', 'Change default code editor…']);
    await ipc(event, { ...reference, action: 'open-with' });
    expect(hooks.codeOpen).toHaveBeenLastCalledWith(
      win,
      await fs.realpath(outside),
      undefined,
      true,
      expect.any(Object),
      expect.any(Function)
    );
    hooks.codeOpen.mockResolvedValueOnce('preview');
    expect(await ipc(event, { ...reference, action: 'open-external' })).toEqual({
      fileAction: 'preview',
    });
    await expect(ipc(event, { scope, action: 'read', path: '../source.mjs' })).rejects.toThrow(
      'outside'
    );
    await expect(
      ipc(event, {
        scope,
        action: 'save',
        path: '../source.mjs',
        content: 'changed',
        version: '',
        reference: true,
      })
    ).rejects.toThrow('outside');
    expect(await fs.readFile(outside, 'utf8')).toBe('export const verified = true;');
    await fs.writeFile(path.join(base, 'binary.dat'), Buffer.from([0, 1, 2, 0]));
    await expect(
      ipc(event, { ...reference, action: 'read-reference', path: '../binary.dat' })
    ).rejects.toThrow('text');
    await expect(ipc(event, { ...reference, action: 'list', path: '..' })).rejects.toThrow(
      'outside'
    );
  } finally {
    await fs.rm(base, { recursive: true, force: true });
  }
});

it('reveals or copies only existing scoped files without executing them or trusting a guest frame', async () => {
  const base = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'cb-file-menu-')));
  const root = path.join(base, 'workspace');
  try {
    await fs.mkdir(root);
    await fs.writeFile(path.join(root, '阳光 #1.png'), 'image fixture');
    await fs.writeFile(path.join(base, 'outside.png'), 'outside');
    await fs.symlink(
      base,
      path.join(root, 'linked'),
      process.platform === 'win32' ? 'junction' : 'dir'
    );
    const wc = Object.assign(new EventEmitter(), {
      id: 878,
      mainFrame: {},
      downloadURL: hooks.download,
      session: { protocol: { handle: vi.fn() } },
    });
    const win = Object.assign(new EventEmitter(), { webContents: wc });
    hooks.from.mockReturnValue(win);
    registerWorkspacePanel();
    const ipc = hooks.ipc.mock.calls.find(([name]) => name === 'workspace-panel')![1];
    const event = { sender: wc, senderFrame: wc.mainFrame };
    const scope = { sessionId: 'file-menu', root };
    const file = await fs.realpath(path.join(root, '阳光 #1.png'));
    await ipc(event, { scope, action: 'reveal', path: '阳光 #1.png' });
    expect(hooks.reveal).toHaveBeenCalledWith(file);
    await ipc(event, { scope, action: 'copy-path', path: file });
    expect(hooks.copy).toHaveBeenCalledWith(file);
    const labels = {
      preview: 'Preview',
      'open-external': 'Open in default application',
      reveal: 'Show in folder',
      'copy-path': 'Copy file path',
      'copy-image': 'Copy image',
      'save-as': 'Save as…',
      'copy-text': 'Copy file contents',
      'image-tab': 'Open image in new tab',
      'add-to-chat': 'Add to chat',
    };
    let menu = [] as { label?: string; enabled?: boolean; click?: () => void }[];
    hooks.menu.mockImplementation((template) => {
      menu = template;
      return {
        popup: ({ callback }: { callback: () => void }) => {
          template.find((item: { label?: string }) => item.label === labels['copy-path'])?.click();
          callback();
        },
      };
    });
    expect(
      await ipc(event, { scope, action: 'file-menu', path: file, kind: 'link', labels })
    ).toEqual({ fileAction: 'copy-path' });
    expect(menu.some((item) => item.label === 'Copy image')).toBe(false);
    expect(
      await ipc(event, { scope, action: 'file-menu', path: file, kind: 'image', labels })
    ).toEqual({ fileAction: null });
    expect(menu.some((item) => item.label === 'Copy image')).toBe(true);
    expect(menu.map((item) => item.label)).toEqual([
      'Open image in new tab',
      'Add to chat',
      'Copy image',
      'Show in folder',
      'Save as…',
    ]);
    expect(menu.some((item) => item.label === 'Copy file path')).toBe(false);
    const attached = await ipc(event, { scope, action: 'attach-image', path: file });
    expect(attached.attachment).toEqual({
      name: '阳光 #1.png',
      dataUrl: `data:image/png;base64,${Buffer.from('image fixture').toString('base64')}`,
    });
    for (const name of ['slides.pptx', 'report.pdf', 'notes.docx', 'table.xlsx', 'clip.mp4']) {
      await fs.writeFile(path.join(root, name), 'file fixture');
      await ipc(event, { scope, action: 'file-menu', path: name, kind: 'link', labels });
      expect(menu.find((item) => item.label === labels['open-external'])?.enabled).toBe(true);
      expect(
        menu.some((item) =>
          ['Copy file contents', 'Copy image', 'Add to chat'].includes(item.label ?? '')
        )
      ).toBe(false);
    }
    hooks.open.mockResolvedValue('');
    await ipc(event, { scope, action: 'open-external', path: file });
    expect(hooks.open).toHaveBeenCalledWith(file);
    const bitmap = { isEmpty: () => false };
    hooks.image.mockReturnValue(bitmap);
    await ipc(event, { scope, action: 'copy-image', path: file });
    expect(hooks.copyImage).toHaveBeenCalledWith(bitmap);
    const copy = path.join(base, 'saved.png');
    hooks.save.mockResolvedValue({ canceled: false, filePath: copy });
    await ipc(event, { scope, action: 'save-as', path: file });
    expect(await fs.readFile(copy, 'utf8')).toBe('image fixture');
    hooks.save.mockResolvedValue({ canceled: true });
    await ipc(event, { scope, action: 'save-as', path: file });
    hooks.save.mockResolvedValue({ canceled: false, filePath: file });
    await ipc(event, { scope, action: 'save-as', path: file });
    expect(await fs.readFile(file, 'utf8')).toBe('image fixture');
    await fs.writeFile(path.join(root, 'run.js'), 'throw new Error("not executed")');
    await ipc(event, { scope, action: 'open-external', path: 'run.js' });
    expect(hooks.codeOpen.mock.lastCall?.[1]).toBe(path.join(root, 'run.js'));
    await expect(ipc(event, { scope, action: 'copy-image', path: 'run.js' })).rejects.toThrow(
      'supported image'
    );
    for (const name of ['run.jsx', 'run.py', 'run.bat']) {
      await fs.writeFile(path.join(root, name), 'not executed');
      await ipc(event, { scope, action: 'open-external', path: name });
      expect(hooks.codeOpen.mock.lastCall?.[1]).toBe(path.join(root, name));
    }
    await fs.writeFile(path.join(root, '脚本 #1%.py'), 'not executed');
    await ipc(event, { scope, action: 'open-external', path: '脚本 #1%.py' });
    expect(hooks.codeOpen.mock.lastCall?.[1]).toBe(path.join(root, '脚本 #1%.py'));
    expect(hooks.external).not.toHaveBeenCalled();
    await ipc(event, {
      scope,
      action: 'file-menu',
      path: 'run.js',
      kind: 'link',
      labels,
    });
    expect(menu.find((item) => item.label === 'Open in code editor')?.enabled).toBe(true);
    expect(menu.some((item) => item.label === labels['copy-text'])).toBe(true);
    await fs.writeFile(path.join(root, 'source.ts'), 'const 中文 = 1;\r\n');
    await ipc(event, { scope, action: 'copy-text', path: 'source.ts' });
    expect(hooks.copy).toHaveBeenLastCalledWith('const 中文 = 1;\r\n');
    await expect(ipc(event, { scope, action: 'copy-text', path: file })).rejects.toThrow('as text');
    hooks.codeOpen.mockRejectedValueOnce(new Error('No associated application'));
    await expect(ipc(event, { scope, action: 'open-external', path: 'source.ts' })).rejects.toThrow(
      'No associated application'
    );
    for (const action of [
      'reveal',
      'copy-path',
      'copy-image',
      'copy-text',
      'save-as',
      'file-menu',
      'open-external',
      'attach-image',
    ]) {
      for (const requested of [
        '../outside.png',
        path.join(base, 'outside.png'),
        'linked/outside.png',
        'missing.png',
        '.',
      ]) {
        await expect(ipc(event, { scope, action, path: requested })).rejects.toThrow();
      }
      expect(() => ipc({ ...event, senderFrame: {} }, { scope, action, path: file })).toThrow(
        'main frame'
      );
      await expect(
        ipc(event, { scope: { ...scope, root: base }, action, path: 'outside.png' })
      ).rejects.toThrow('cannot switch');
    }
    expect(hooks.reveal).toHaveBeenCalledOnce();
    expect(hooks.copy).toHaveBeenCalledTimes(2);
    expect(hooks.open).toHaveBeenCalledTimes(1);
    hooks.menu.mockImplementation((template) => ({
      popup: ({ callback }: { callback: () => void }) => {
        expect(template.some((item: { label?: string }) => item.label === labels.preview)).toBe(
          false
        );
        expect(
          template.find((item: { label?: string }) => item.label === 'Close right')?.enabled
        ).toBe(false);
        template.find((item: { label?: string }) => item.label === 'Close others')?.click();
        callback();
      },
    }));
    const tabMenu = hooks.ipc.mock.calls.find(([name]) => name === 'workspace-tab-menu')![1];
    expect(
      await tabMenu(event, {
        scope,
        path: 'source.ts',
        labels,
        tabs: {
          labels: { close: 'Close', 'close-others': 'Close others', 'close-right': 'Close right' },
          others: true,
          right: false,
        },
      })
    ).toEqual({ fileAction: null, tabAction: 'close-others' });
    for (const requested of ['../outside.png', 'linked/outside.png', '.', 'missing.pdf', file]) {
      await expect(
        ipc(event, {
          scope,
          action: 'document-preview',
          path: requested,
          page: 1,
          requestId: 'preview-boundary',
        })
      ).rejects.toThrow();
    }
    for (const requestId of ['', 'x'.repeat(101), 3, {}])
      await expect(
        ipc(event, { scope, action: 'document-preview', path: 'report.pdf', requestId })
      ).rejects.toThrow('Invalid document request');
    expect(() =>
      ipc(
        { ...event, senderFrame: {} },
        { scope, action: 'document-preview', path: 'report.pdf', page: 1, requestId: 'guest' }
      )
    ).toThrow('main frame');
    await expect(ipc(event, { scope, action: 'unsupported-future-action' })).rejects.toThrow(
      'Unsupported workspace action'
    );
    const web = hooks.ipc.mock.calls.find(([name]) => name === 'web-link-menu')![1];
    const webLabels = {
      preview: 'Open in new tab',
      'open-external': 'Default browser',
      'copy-link': 'Copy link',
      'save-link': 'Save link as…',
    };
    for (const choice of Object.keys(webLabels)) {
      hooks.menu.mockImplementation((template) => ({
        popup: ({ callback }: { callback: () => void }) => {
          expect(template.map((item: { label: string }) => item.label)).toEqual(
            Object.values(webLabels)
          );
          template
            .find(
              (item: { label: string }) =>
                item.label === webLabels[choice as keyof typeof webLabels]
            )
            .click();
          callback();
        },
      }));
      expect(
        await web(event, {
          url: 'https://example.com/?a=1#part',
          allowPreview: true,
          labels: webLabels,
        })
      ).toEqual({ action: choice === 'preview' ? 'preview' : null });
    }
    expect(hooks.external).toHaveBeenCalledWith('https://example.com/?a=1#part');
    expect(hooks.download).toHaveBeenCalledWith('https://example.com/?a=1#part');
    const menuCalls = hooks.menu.mock.calls.length;
    for (const url of [
      'file:///C:/private.txt',
      'javascript:alert(1)',
      'https://user:password@example.com/',
    ]) {
      await expect(web(event, { url, allowPreview: true, labels: webLabels })).rejects.toThrow();
    }
    await expect(
      web(
        { ...event, senderFrame: {} },
        { url: 'https://example.com/', allowPreview: true, labels: webLabels }
      )
    ).rejects.toThrow('main frame');
    expect(hooks.menu).toHaveBeenCalledTimes(menuCalls);
    win.emit('closed');
  } finally {
    await fs.rm(base, { force: true, recursive: true });
  }
});
