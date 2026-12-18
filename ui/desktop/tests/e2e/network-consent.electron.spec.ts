import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test as base } from './fixtures';
import { startDeterministicOpenAiServer } from './deterministic-openai-server';

const test = base.extend<{ model: Awaited<ReturnType<typeof startDeterministicOpenAiServer>> }>({
  model: async ({}, use) => {
    const server = await startDeterministicOpenAiServer();
    try { await use(server); } finally { await server.close(); }
  },
  isolatedProfileRoot: async ({ isolatedProfileRoot, model }, use) => {
    const backend = join(isolatedProfileRoot, '.CodeBuddy', 'backend');
    mkdirSync(backend, { recursive: true });
    const providerId = 'custom_local_test';
    writeFileSync(join(backend, 'state.json'), JSON.stringify({
      version: 1, revision: 0, sessions: [], extensions: [], config: {}, preferences: {},
      defaults: { providerId, modelId: 'codepro-e2e' },
      providers: [{ id: providerId, engine: 'openai_compatible', displayName: 'Local test model',
        apiUrl: model.baseUrl, models: ['codepro-e2e'], requiresAuth: false, supportsStreaming: true }],
    }));
    await use(isolatedProfileRoot);
  },
});
test.use({ networkConsentGranted: false });
test.setTimeout(240_000);

// A fresh profile must stay offline until a foreground action. No native prompt is accepted.
test('Network access starts on Send and is shared across windows and reloads', async ({
  appPage: page, model, isolatedProfileRoot,
}) => {
  const workspace = join(isolatedProfileRoot, 'consent-workspace');
  mkdirSync(workspace);
  await page.evaluate(dir => window.electron.addRecentDir(dir), workspace);
  await page.reload();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /^(选择工作区|请选择目录|Select workspace)$/ }).click();
  await page.getByRole('menuitem').filter({ hasText: 'consent-workspace' }).click();
  const input = page.getByTestId('chat-input');
  await input.fill('回复本地测试确认');
  expect(await page.evaluate(() => window.electron.getSetting('networkAccessAllowed'))).not.toBe(true);
  expect(model.requestCount()).toBe(0);
  await input.press('Enter');
  await expect(page.getByText('CodePro 本地测试响应：已收到请求。', { exact: true }).first()).toBeVisible({ timeout: 70_000 });
  expect(model.requestCount()).toBeGreaterThan(0);
  const nextWindow = page.context().waitForEvent('page');
  await page.evaluate(dir => window.electron.createChatWindow({ dir }), workspace);
  const second = await nextWindow;
  await second.waitForFunction(() => typeof window.electron?.requestNetworkAccess === 'function');
  expect(await second.evaluate(() => window.electron.getSetting('networkAccessAllowed'))).toBe(true);
  await page.reload();
  await page.waitForFunction(() => typeof window.electron?.requestNetworkAccess === 'function');
  expect(await page.evaluate(() => window.electron.getSetting('networkAccessAllowed'))).toBe(true);
});

test('An explicit network restriction is preserved on Send', async ({
  appPage: page, model, isolatedProfileRoot,
}) => {
  const settings = join(isolatedProfileRoot, '.CodeBuddy', 'state', 'electron-app', 'settings.json');
  const stored = existsSync(settings) ? JSON.parse(readFileSync(settings, 'utf8')) : {};
  writeFileSync(settings, JSON.stringify({ ...stored, networkAccessAllowed: false }));
  const input = page.getByTestId('chat-input');
  await input.fill('保持离线');
  await input.press('Enter');
  await expect(input).toHaveValue('保持离线');
  expect(await page.evaluate(() => window.electron.requestNetworkAccess())).toBe(false);
  expect(await page.evaluate(() => window.electron.getSetting('networkAccessAllowed'))).toBe(false);
  expect(model.requestCount()).toBe(0);
});
