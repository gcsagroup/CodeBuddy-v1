import { chromium, expect, test, type Browser } from '@playwright/test';
import { createServer, type ViteDevServer } from 'vite';
import { basename, dirname, resolve } from 'node:path';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';

let server: ViteDevServer;
let browser: Browser;
let cacheDirectory: string;
const cacheRoot = resolve('../../.local');

test.beforeAll(async () => {
  await mkdir(cacheRoot, { recursive: true });
  server = await createServer({
    configFile: resolve('vite.renderer.config.mts'),
    cacheDir: (cacheDirectory = await mkdtemp(resolve(cacheRoot, 'codepro-tags-vite-'))),
    optimizeDeps: { entries: ['tests/browser-fixtures/agent-tags.html'] },
    server: { host: '127.0.0.1', port: 0, hmr: false },
  });
  await server.listen();
  browser = await chromium.launch({
    channel:
      process.platform === 'win32'
        ? 'msedge'
        : process.platform === 'darwin'
          ? 'chrome'
          : undefined,
  });
});

test.afterAll(async () => {
  await browser?.close();
  await server?.close();
  if (
    cacheDirectory &&
    dirname(resolve(cacheDirectory)) === cacheRoot &&
    basename(cacheDirectory).startsWith('codepro-tags-vite-')
  ) {
    await rm(cacheDirectory, { recursive: true, force: true });
  }
});

test('tag dropdown arrow follows mouse, keyboard and dismissal state', async () => {
  const page = await browser.newPage({ viewport: { width: 1000, height: 760 } });
  try {
    await page.goto(`${server.resolvedUrls!.local[0]}tests/browser-fixtures/agent-tags.html`);
    const input = page.getByRole('combobox', { name: 'Tags' });
    const arrow = page.locator('svg.lucide-chevron-down').first();
    const transform = () =>
      arrow.evaluate((element) => {
        const style = getComputedStyle(element);
        return style.rotate === 'none' ? style.transform : style.rotate;
      });
    await expect(input).toHaveAttribute('aria-expanded', 'false');
    await arrow.click();
    await expect(input).toHaveAttribute('aria-expanded', 'true');
    await expect.poll(transform, { timeout: 2000 }).not.toBe('none');
    await page.keyboard.press('Escape');
    await expect(input).toHaveAttribute('aria-expanded', 'false');
    await expect.poll(transform).toBe('none');
    await input.press('ArrowDown');
    await expect(input).toHaveAttribute('aria-expanded', 'true');
    await expect.poll(transform).not.toBe('none');
    await page.getByRole('heading', { name: '高级开发工程师' }).click();
    await expect(input).toHaveAttribute('aria-expanded', 'false');
    await expect.poll(transform).toBe('none');
  } finally {
    await page.close();
  }
});

for (const viewport of [
  { width: 1000, height: 760 },
  { width: 420, height: 600 },
]) {
  test(`tag options remain visible and clickable outside the disclosure at ${viewport.width}px`, async () => {
    const page = await browser.newPage({ viewport });
    try {
      await page.goto(`${server.resolvedUrls!.local[0]}tests/browser-fixtures/agent-tags.html`);
      const input = page.getByRole('combobox', { name: 'Tags' });
      await input.click();
      const option = page.getByRole('option', { name: 'Code review', exact: true });
      await expect(option).toBeVisible();
      const hit = await option.evaluate((element) => {
        const rect = element.getBoundingClientRect();
        const painted = document.elementFromPoint(
          rect.left + rect.width / 2,
          rect.top + rect.height / 2
        );
        return {
          hit: painted !== null && element.contains(painted),
          top: rect.top,
          bottom: rect.bottom,
        };
      });
      expect(hit.hit, JSON.stringify(hit)).toBe(true);
      await option.click();
      await expect(page.getByRole('button', { name: 'Remove tag Code review' })).toBeVisible();
      await input.fill('New specialty');
      await page.getByRole('option', { name: 'Create “New specialty”' }).click();
      await expect(page.getByRole('button', { name: 'Remove tag New specialty' })).toBeVisible();
      await input.press('Escape');
      await page.getByRole('button', { name: 'Save agent' }).click();
      await expect(page.getByText('Saved', { exact: true })).toHaveRole('status');
    } finally {
      await page.close();
    }
  });
}

test('role picker keeps complete instructions but shows only two compact lines per candidate', async () => {
  const page = await browser.newPage({ viewport: { width: 720, height: 760 } });
  try {
    await page.goto(`${server.resolvedUrls!.local[0]}tests/browser-fixtures/agent-tags.html?roles`);
    const row = page.getByRole('button', { name: 'Choose Test reviewer', exact: true });
    await expect(row).toBeVisible();
    const prompt = row.locator('span.line-clamp-2');
    const metrics = await prompt.evaluate((element) => ({
      height: element.getBoundingClientRect().height,
      lineHeight: Number.parseFloat(getComputedStyle(element).lineHeight),
      content: element.textContent,
    }));
    expect(metrics.content).toContain('要求 24');
    expect(metrics.height).toBeLessThanOrEqual(metrics.lineHeight * 2 + 1);
    const second = await page
      .getByRole('button', { name: 'Choose Code analyst', exact: true })
      .boundingBox();
    expect(second!.y + second!.height).toBeLessThan(700);
  } finally {
    await page.close();
  }
});
