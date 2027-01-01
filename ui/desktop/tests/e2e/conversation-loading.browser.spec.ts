import { chromium, expect, test, type Browser } from '@playwright/test';
import { browserChannel } from './browserChannel';
import { createServer, type ViteDevServer } from 'vite';
import { resolve, dirname, basename } from 'node:path';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';

let browser: Browser, server: ViteDevServer, cache: string;
test.beforeAll(async () => {
  cache = await mkdtemp(resolve(tmpdir(), 'codebuddy-loading-'));
  server = await createServer({ configFile: resolve('vite.renderer.config.mts'), cacheDir: cache,
    optimizeDeps: { entries: ['tests/browser-fixtures/conversation-loading.html'], holdUntilCrawlEnd: false },
    server: { host: '127.0.0.1', port: 0, hmr: false } });
  await server.listen();
  browser = await chromium.launch({ channel: browserChannel });
  browser.on('page', page => page.on('pageerror', error => console.error(error.message)));
});
test.afterAll(async () => {
  await browser?.close(); await server?.close();
  if (cache && dirname(resolve(cache)) === resolve(tmpdir()) && basename(cache).startsWith('codebuddy-loading-'))
    await rm(cache, { recursive: true, force: true });
});
for (const mode of ['slow', 'fast', 'refresh', 'reduce']) test(`history transition: ${mode}`, async () => {
  const page = await browser.newPage({ reducedMotion: mode === 'reduce' ? 'reduce' : 'no-preference' });
  try {
    const dark = mode === 'refresh' || mode === 'reduce';
    await page.goto(server.resolvedUrls!.local[0] +
      `tests/browser-fixtures/conversation-loading.html?${mode}${dark ? '&dark' : ''}`);
    const status = page.getByTestId('conversation-loading');
    await expect(page.getByRole('status')).toHaveText('正在加载对话…');
    await expect(status.locator('img, .history-skeleton')).toHaveCount(0);
    const turns = page.locator('[data-chat-turn-id]');
    await expect(turns).toHaveCount(mode === 'refresh' ? 3 : 0);
    for (const [width, height] of [[360, 270], [1280, 800], [2240, 1280]]) {
      await page.setViewportSize({ width, height });
      // Read both rectangles in the same layout after Edge applies the new viewport.
      await expect.poll(() => status.evaluate((overlay, size) => {
        const area = document.querySelector('[data-testid="conversation-area"]')!;
        const target = area.getBoundingClientRect();
        const current = overlay.getBoundingClientRect();
        return innerWidth === size.width && innerHeight === size.height &&
          current.x === target.x && current.y === target.y &&
          current.width === target.width && current.height === target.height;
      }, { width, height })).toBe(true);
      const edge = await status.evaluate(el => {
        const style = getComputedStyle(el, '::before');
        return [style.top, style.height, style.animationName];
      });
      expect(edge).toEqual(['0px', '2px', mode === 'reduce' ? 'none' : 'history-edge']);
    }
    const delays = await page.getByRole('button').evaluate(async button => {
      (button as HTMLButtonElement).click();
      await new Promise(requestAnimationFrame);
      return Array.from(document.querySelectorAll('[data-chat-turn-id]'),
        t => t.getAnimations().map(a => a.effect?.getTiming().delay)).flat();
    });
    if (mode === 'slow') {
      expect(delays).toHaveLength(3);
      expect(delays[0]).toBeLessThan(delays[1]!);
      expect(delays[1]).toBeLessThan(delays[2]!);
    } else expect(delays).toEqual([]);
    await expect(turns).toHaveCount(3);
    await expect(status).toHaveCount(0);
  } finally { await page.close(); }
});

for (const dark of [false, true]) test(`startup uses a compact consistent brand (${dark ? 'dark' : 'light'})`, async () => {
  const page = await browser.newPage({ reducedMotion: 'reduce', deviceScaleFactor: dark ? 1.25 : 2 });
  try {
    await page.goto(server.resolvedUrls!.local[0] + `tests/browser-fixtures/conversation-loading.html?startup${dark ? '&dark' : ''}`);
    let previousSize = 0;
    for (const [width, height] of [[360, 640], [1280, 800], [1920, 1080]]) {
      await page.setViewportSize({width, height});
      const brand = page.locator('.startup-loader__mark');
      // Edge may publish viewport dimensions before the container query reruns.
      await expect.poll(async () => (await brand.boundingBox())!.width).toBeGreaterThan(previousSize);
      const size = (await brand.boundingBox())!.width;
      expect(size).toBeGreaterThanOrEqual(60);
      expect(size).toBeLessThanOrEqual(92);
      previousSize = size;
      expect(await brand.evaluate(el => el.getAnimations({ subtree: true }).length)).toBe(0);
      expect(await brand.locator('path').first().evaluate(el => (el as SVGPathElement).getTotalLength())).toBeGreaterThan(0);
      await expect(page.getByText('CodeBuddy', { exact: true })).toHaveCount(0);
      await page.screenshot({ path: test.info().outputPath('startup-' + width + '.png') });
      const box = (await brand.boundingBox())!;
      expect(Math.abs(box.x + box.width / 2 - width / 2)).toBeLessThan(2);
      const content = (await page.getByRole('status').boundingBox())!;
      const area = (await page.getByTestId('conversation-area').boundingBox())!;
      expect(Math.abs(content.y + content.height / 2 - (area.y + area.height / 2))).toBeLessThan(2);
    }
    await page.screenshot({path:test.info().outputPath('startup-compact.png')});
  } finally { await page.close(); }
});

test('slow startup keeps the settings action accessible at high zoom', async () => {
  const page = await browser.newPage({ viewport: { width: 427, height: 240 }, deviceScaleFactor: 3 });
  try {
    await page.goto(server.resolvedUrls!.local[0] + 'tests/browser-fixtures/conversation-loading.html?root-startup&slow');
    const button = page.getByRole('button', { name: '打开模型设置' });
    await expect(button).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: test.info().outputPath('startup-slow.png') });
    await button.click();
    await expect(page.getByRole('main')).toHaveText('模型设置');
  } finally { await page.close(); }
});

test('the initial HTML loading mark matches the compact startup screen', async () => {
  const page = await browser.newPage({viewport:{width:1100,height:800}});
  try {
    await page.route('**/src/renderer.tsx', route => route.abort());
    await page.goto(server.resolvedUrls!.local[0] + '#/codepro');
    const brand = page.locator('.first-paint .startup-loader__mark');
    await expect(brand).toBeVisible();
    const size = (await brand.boundingBox())!.width;
    expect(size).toBeGreaterThan(60);
    expect(size).toBeLessThanOrEqual(92);
    await expect(page.locator('.first-paint')).toHaveText('');
    const ink = brand.locator('.startup-loader__ink path').first();
    const offset = await ink.evaluate(el => getComputedStyle(el).strokeDashoffset);
    await expect.poll(() => ink.evaluate(el => getComputedStyle(el).strokeDashoffset)).not.toBe(offset);
    await page.screenshot({path:test.info().outputPath('initial-paint-compact.png')});
  } finally {await page.close();}
});

test('startup stays vertically centered when React takes over the initial HTML', async () => {
  const page = await browser.newPage({ viewport: { width: 1100, height: 800 } });
  let startRenderer!: () => void;
  const rendererReady = new Promise<void>(resolve => { startRenderer = resolve; });
  try {
    await page.route('**/src/renderer.tsx', async route => {
      await rendererReady;
      // Isolate the startup layout from Electron IPC and backend connections.
      await route.fulfill({ contentType: 'application/javascript',
        body: 'import "/tests/browser-fixtures/conversation-loading.tsx";' });
    });
    await page.goto(server.resolvedUrls!.local[0] + '?root-startup#/codepro', { waitUntil: 'commit' });
    const firstPaint = page.locator('.first-paint .startup-loader__content');
    await expect(firstPaint).toBeVisible();
    const initial = (await firstPaint.boundingBox())!;
    const initialSize = (await firstPaint.locator('.startup-loader__mark').boundingBox())!.width;
    expect(Math.abs(initial.y + initial.height / 2 - 400)).toBeLessThan(2);
    startRenderer();
    const status = page.locator('.startup-loader__content[role="status"]');
    await expect(status).toBeVisible();
    await expect(page.locator('.first-paint')).toHaveCount(0);
    expect((await status.locator('.startup-loader__mark').boundingBox())!.width).toBeCloseTo(initialSize, 1);
    for (const viewport of [{ width: 1100, height: 800 }, { width: 360, height: 640 },
      { width: 427, height: 240 }, { width: 2560, height: 1440 }]) {
      await page.setViewportSize(viewport);
      await expect.poll(async () => (await status.locator('.startup-loader__mark').boundingBox())!.width)
        .toBeCloseTo(viewport.width <= 427 ? 60 : viewport.width === 2560 ? 92 : initialSize, 1);
      const box = (await status.boundingBox())!;
      expect(box.width).toBeLessThanOrEqual(viewport.width);
      expect(box.height).toBeLessThanOrEqual(viewport.height);
      await page.screenshot({ path: test.info().outputPath(`startup-react-${viewport.width}.png`) });
      expect(Math.abs(box.x + box.width / 2 - viewport.width / 2)).toBeLessThan(2);
      expect(Math.abs(box.y + box.height / 2 - viewport.height / 2)).toBeLessThan(2);
    }
  } finally {
    startRenderer();
    await page.close();
  }
});
