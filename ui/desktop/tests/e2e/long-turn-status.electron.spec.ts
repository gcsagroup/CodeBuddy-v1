import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from './fixtures';

test.describe.configure({ timeout: 180000 });

test('Long turn status shows the current model call, small cache hit and turn total', async ({
  appPage: page, isolatedProfileRoot,
}, info) => {
  const cwd = join(isolatedProfileRoot, 'progress-workspace');
  mkdirSync(cwd);
  await page.evaluate(dir => window.electron.addRecentDir(dir), cwd);
  await page.reload();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /^(选择工作区|请选择目录)$/ }).click();
  await page.getByRole('menuitem').filter({ hasText: 'progress-workspace' }).click();
  await expect(page.getByRole('button', { name: /codepro-e2e/i }).first()).toBeVisible();
  const input = page.getByTestId('chat-input');
  await input.fill('LONG_TURN_USAGE_FIXTURE 回复本地测试确认');
  await input.press('Enter');
  const waiting = page.getByTestId('loading-indicator').filter({ hasText: '等待模型服务返回' });
  await expect(waiting).toBeVisible();
  await expect(waiting).not.toContainText('第 1 次模型调用');
  await waiting.screenshot({ path: info.outputPath('waiting.png') });
  await expect(waiting).toBeHidden();
  const cache = page.getByTestId('composer-stats').getByRole('button', { name: '缓存命中' });
  await cache.hover();
  await expect(page.getByRole('tooltip', { name: /本次对话缓存命中/ })).toContainText('7 / 1,540');
  await page.locator('[aria-label="总计"]').hover();
  const usage = page.getByRole('tooltip', { name: /合计本轮已上报的模型调用/ });
  await expect(usage).toContainText('0.45%');
  await expect(usage).toContainText('1,550');
  await page.getByTestId('context-window-indicator').hover();
  await expect(page.getByRole('dialog')).toContainText(/\d+(?:\.\d+)?k \/ \d+(?:\.\d+)?k/);
  await page.screenshot({ path: info.outputPath('completed.png') });
});
