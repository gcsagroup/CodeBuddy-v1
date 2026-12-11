import { act, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';

const boot = vi.hoisted(() => ({
  catalog: vi.fn<() => Promise<Record<string, string>>>(),
  drafts: vi.fn<() => Promise<void>>(),
  appModule: vi.fn(),
  root: undefined as Root | undefined,
}));
vi.mock('react-dom/client', async importOriginal => {
  const original = await importOriginal<typeof import('react-dom/client')>();
  const client = {
    ...original,
    createRoot(...args: Parameters<typeof original.createRoot>) {
      boot.root = original.createRoot(...args);
      return boot.root;
    },
  };
  return { ...client, default: client };
});
vi.mock('./i18n', async importOriginal => ({
  ...await importOriginal<typeof import('./i18n')>(),
  currentLocale: 'zh-CN', currentMessageLocale: 'zh-CN', loadMessages: boot.catalog,
}));
vi.mock('./utils/newTaskDraft', () => ({ initializeNewTaskDrafts: boot.drafts }));
vi.mock('./components/ConfigContext', () => ({ ConfigProvider: ({ children }: { children: ReactNode }) => children }));
vi.mock('./contexts/TypographyContext', () => ({ TypographyProvider: ({ children }: { children: ReactNode }) => children }));
vi.mock('./contexts/ThemeContext', () => ({ ThemeProvider: ({ children }: { children: ReactNode }) => children }));
vi.mock('./theme/theme-tokens', () => ({ applyThemeTokens: () => {} }));
vi.mock('./styles/main.css', () => ({}));
vi.mock('./App', () => { boot.appModule(); return { default: () => <textarea aria-label="composer" /> }; });
vi.mock('./pets/DesktopPet', () => ({ default: () => <div>desktop pet</div> }));

afterEach(async () => {
  await act(async () => { boot.root?.unmount(); });
  boot.root = undefined;
  document.body.replaceChildren();
  window.location.hash = '';
  vi.clearAllMocks();
  vi.resetModules();
});

it('loads the app and drafts alongside the catalog, and gates the composer on restored drafts', async () => {
  document.body.innerHTML = '<div id="root"></div>';
  let finishCatalog!: (messages: Record<string, string>) => void;
  let finishDrafts!: () => void;
  boot.catalog.mockReturnValue(new Promise(resolve => { finishCatalog = resolve; }));
  boot.drafts.mockReturnValue(new Promise(resolve => { finishDrafts = resolve; }));
  try {
    await import('./renderer');
    await waitFor(() => expect(boot.appModule).toHaveBeenCalledOnce());
    expect(boot.drafts).toHaveBeenCalledOnce();
    await act(async () => { finishCatalog({ 'suspenseLoader.loading': '正在加载' }); });
    expect(await screen.findByRole('status')).toHaveTextContent('正在加载');
    expect(screen.queryByRole('textbox')).toBeNull();
    await act(async () => { finishDrafts(); });
    expect(await screen.findByRole('textbox')).toBeEnabled();
  } finally {
    await act(async () => { finishCatalog({}); finishDrafts(); });
  }
});

it('opens the pet without requesting the chat app, catalog or drafts', async () => {
  window.location.hash = '#/desktop-pet';
  document.body.innerHTML = '<div id="root"></div>';
  await act(async () => { await import('./renderer'); });
  expect(await screen.findByText('desktop pet')).toBeInTheDocument();
  expect(boot.appModule).not.toHaveBeenCalled();
  expect(boot.catalog).not.toHaveBeenCalled();
  expect(boot.drafts).not.toHaveBeenCalled();
});

it('shows the existing error boundary when the app import fails before the catalog arrives', async () => {
  document.body.innerHTML = '<div id="root"></div>';
  let finishCatalog!: (messages: Record<string, string>) => void;
  boot.catalog.mockReturnValue(new Promise(resolve => { finishCatalog = resolve; }));
  boot.drafts.mockResolvedValue();
  const failedImport = vi.fn(() => { throw new Error('failed to load the chat module'); });
  vi.doMock('./App', failedImport);
  try {
    await import('./renderer');
    await waitFor(() => expect(failedImport).toHaveBeenCalledOnce());
    await act(async () => { finishCatalog({}); });
    expect(await screen.findByText('Something went wrong')).toBeVisible();
  } finally {
    finishCatalog({});
    vi.doUnmock('./App');
  }
});
