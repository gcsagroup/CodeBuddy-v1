import { chromium, expect, test } from '@playwright/test';
import { browserChannel } from './browserChannel';
import { createServer } from 'vite';
import { resolve, dirname, basename } from 'node:path';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';

test('downloaded update explains interruption, stays ready after Later and shows saving progress', async () => {
  const cache = await mkdtemp(resolve(tmpdir(), 'codebuddy-update-vite-'));
  const server = await createServer({ configFile: resolve('vite.renderer.config.mts'), cacheDir: cache,
    optimizeDeps: { entries: ['tests/browser-fixtures/update-confirmation.html'] },
    server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
  const browser = await chromium.launch({ channel: browserChannel });
  try {
    await server.listen();
    const page = await browser.newPage({ viewport: { width: 1000, height: 740 } });
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(server.resolvedUrls!.local[0] + 'tests/browser-fixtures/update-confirmation.html');
    await expect(page.getByRole('status')).toContainText('重启会停止当前任务');
    await expect(page.getByRole('switch', { name: '自动检查更新' })).toBeVisible();
    await expect(page.getByText('更新频道', { exact: true })).toHaveCount(0);
    await expect(page.getByText('测试版', { exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: '重启并更新', exact: true }).click();
    await expect(page.getByRole('button', { name: '重启并更新', exact: true })).toBeEnabled();
    await expect(page.getByRole('alert')).toHaveCount(0);
    await page.screenshot({ path: test.info().outputPath('update-ready.png') });
    await page.getByRole('button', { name: '重启并更新', exact: true }).click();
    await expect(page.getByRole('status')).toContainText('停止任务并保存记录');
    await expect(page.getByRole('button', { name: '检查更新', exact: true })).toBeDisabled();
    await page.goto(server.resolvedUrls!.local[0] + 'tests/browser-fixtures/update-confirmation.html?available');
    const sidebar = page.locator('aside');
    await expect(sidebar.getByRole('button')).toHaveCount(0);
    await expect(page.getByRole('button', { name: '下载更新', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: '检查更新' }).click();
    const badge = sidebar.getByRole('button', { name: /下载更新.*1\.43\.18/ });
    await expect(badge).toBeVisible();
    expect(await badge.evaluate(el => window.getComputedStyle(el).boxShadow)).not.toBe('none');
    await page.screenshot({ path: test.info().outputPath('sidebar-download.png') });
    await badge.click();
    const panel = page.getByRole('dialog', { name: 'CodeBuddy 更新' });
    await expect(panel).toBeVisible();
    await expect(panel.getByRole('heading')).toBeFocused();
    await expect(panel.getByRole('progressbar')).toHaveCount(0);
    await panel.getByRole('button', { name: '下载更新', exact: true }).click();
    await expect(panel.getByRole('progressbar')).toHaveAttribute('value', '50');
    await expect(sidebar.getByText('50%')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    const restart = sidebar.getByRole('button', { name: /更新已就绪.*1\.43\.18/ });
    await expect(sidebar.getByRole('button')).toHaveCount(1);
    await expect(page.getByText('待重启', { exact: true })).toHaveCount(0);
    await restart.click();
    await expect(panel.getByRole('status')).toContainText('1.43.18');
    await expect(panel.getByRole('status')).toContainText('重启会停止当前任务');
    await expect(panel.getByRole('heading')).toBeFocused();
    await expect(page.getByRole('button', { name: '重启并更新', exact: true })).toBeEnabled();
    await page.goto(server.resolvedUrls!.local[0] + 'tests/browser-fixtures/update-confirmation.html?offline');
    await expect(page.getByRole('alert')).toHaveText('更新请求失败，请重试。');
    await page.getByRole('button', { name: '检查更新' }).click();
    await expect(page.getByRole('button', { name: '下载更新', exact: true })).toBeEnabled();
    await expect(page.getByRole('alert')).toHaveCount(0);
    expect(errors).toEqual([]);
  } finally {
    await browser.close(); await server.close();
    if (dirname(resolve(cache)) === resolve(tmpdir()) && basename(cache).startsWith('codebuddy-update-vite-'))
      await rm(cache, { recursive: true, force: true });
  }
});
