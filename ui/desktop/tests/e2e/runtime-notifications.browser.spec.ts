import { expect, test, type Page } from '@playwright/test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer, type ViteDevServer } from 'vite';

const entry = 'tests/browser-fixtures/runtime-notifications.html';
let server: ViteDevServer;
let cache: string;
let page: Page;

test.use({ channel: process.platform === 'win32' ? 'msedge' : process.platform === 'darwin' ? 'chrome' : undefined });
test.beforeAll(async () => {
  cache = await mkdtemp(join(tmpdir(), 'codebuddy-notifications-'));
  server = await createServer({
    configFile: resolve('vite.renderer.config.mts'),
    cacheDir: cache,
    optimizeDeps: { entries: [entry] },
    server: { host: '127.0.0.1', port: 0, hmr: false },
  });
  await server.listen();
});

test.afterAll(async () => {
  await server?.close();
  if (cache) await rm(cache, { recursive: true, force: true });
});

test.beforeEach(async ({ browser }) => {
  page = await browser.newPage();
  await page.goto(server.resolvedUrls!.local[0] + entry);
  await expect(page.getByRole('button', { name: 'Tool unavailable' })).toBeVisible();
});

test.afterEach(async () => {
  await page?.close();
});

test('tool warnings stay in the bell, once per failure until recovery', async () => {
  const bell = page.getByRole('button', { name: 'Notifications', exact: true });
  const fail = page.getByRole('button', { name: 'Tool unavailable' });
  const message = page.getByText('Example tool is unavailable', { exact: true });
  await expect(bell).toHaveCount(0);
  await fail.click();
  await expect(bell).toHaveText('1');
  await expect(message).toHaveCount(0);
  await bell.click();
  await expect(message).toBeVisible();
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await fail.click();
  await expect(bell).toHaveText('');
  await bell.click();
  await expect(message).toBeVisible();
  await page.getByRole('button', { name: 'Tool recovered' }).click();
  await expect(bell).toHaveCount(0);
  await expect(message).toHaveCount(0);
  await fail.click();
  await expect(bell).toHaveText('1');
});

test('a failed refresh pauses its preview on hover and stays accessible after expiry', async () => {
  const bell = page.getByRole('button', { name: 'Model connection notifications' });
  const preview = page.getByRole('region', { name: 'New model connection notifications' });
  await page.clock.install();
  await page.getByRole('button', { name: 'Start refresh' }).click();
  await expect(bell).toBeVisible();
  await expect(preview).toHaveCount(0);
  await page.getByRole('button', { name: 'Refresh failed' }).click();
  await expect(preview).toContainText('Refresh failed');
  await preview.hover();
  await page.clock.fastForward(6000);
  await expect(preview).toBeVisible();
  await bell.hover();
  await page.clock.fastForward(6000);
  await expect(preview).toHaveCount(0);
  await expect(bell).toHaveText('1');
  await bell.click();
  await page.getByRole('button', { name: 'View details' }).click();
  await expect(page.getByText('Example provider', { exact: true })).toBeVisible();
});
