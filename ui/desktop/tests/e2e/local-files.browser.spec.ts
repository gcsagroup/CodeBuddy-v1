import { chromium, expect, test, type Browser } from '@playwright/test';
import { browserChannel } from './browserChannel';
import { createServer, type ViteDevServer } from 'vite';
import { resolve, dirname, basename } from 'node:path';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
let server: ViteDevServer;
let browser: Browser;
let cache: string;
for (const action of ['完成', '停止']) {
  test(`turn timer updates while running and freezes on ${action}`, async () => {
    const page = await browser.newPage();
    try {
      await page.clock.install();
      await page.goto(server.resolvedUrls!.local[0] + 'tests/browser-fixtures/conversation-timeline.html?timer');
      const timer = page.getByRole('timer');
      await expect(timer).toContainText('已处理');
      const before = await timer.textContent();
      await page.clock.fastForward(5000);
      await expect(timer).not.toHaveText(before!);
      await page.getByRole('button', { name: action, exact: true }).click();
      await expect(timer).toHaveCount(0);
      const stopped = page.getByText('已停止', { exact: true });
      if (action === '停止') await expect(stopped).toBeVisible();
      else await expect(stopped).toHaveCount(0);
      const finalTime = page.getByText(/^用时 \d/);
      await expect(finalTime).toBeVisible();
      const frozen = await finalTime.textContent();
      await page.clock.fastForward(5000);
      await expect(finalTime).toHaveText(frozen!);
    } finally { await page.close(); }
  });
}
test.beforeAll(async () => {
  cache = await mkdtemp(resolve(tmpdir(), 'codebuddy-local-files-vite-'));
  server = await createServer({
    configFile: resolve('vite.renderer.config.mts'),
    cacheDir: cache,
    optimizeDeps: {
      entries: [
        'tests/browser-fixtures/local-files.html',
        'tests/browser-fixtures/conversation-timeline.html',
      ],
    },
    server: { host: '127.0.0.1', port: 0, hmr: false },
  });
  await server.listen();
  browser = await chromium.launch({ channel: browserChannel });
});
test.afterAll(async () => {
  await browser?.close();
  await server?.close();
  if (
    cache &&
    dirname(resolve(cache)) === resolve(tmpdir()) &&
    basename(cache).startsWith('codebuddy-local-files-vite-')
  ) {
    await rm(cache, { recursive: true, force: true });
  }
});
test('file controls belong to the file view and open the current target at every panel width', async () => {
  const page = await browser.newPage();
  await page.goto(server.resolvedUrls!.local[0] + 'tests/browser-fixtures/local-files.html');
  for (const width of [320, 480, 600, 900]) {
    await page.setViewportSize({ width, height: 720 });
    const nav = await page.getByRole('button', { name: 'Expand navigation' }).boundingBox();
    const start = await page.getByRole('tab', { name: 'New tab', exact: true }).boundingBox();
    expect(start!.y).toBeGreaterThanOrEqual(nav!.y + nav!.height);
    await page.getByRole('button', { name: 'New tab', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Open with', exact: true })).toHaveCount(0);
    await expect(page.getByRole('tab', { name: 'Files', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: /Workspace files.*Browse/ }).click();
    await expect(page.getByRole('tab', { name: 'Files', exact: true })).toBeVisible();
    // A fresh session has neither a review nor an active subagent.
    await expect(page.getByRole('tab')).toHaveCount(1);
    await expect(page.getByRole('tab', { name: 'Files' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('textbox')).toHaveCount(0);
    await page.getByRole('button', { name: 'Refresh', exact: true }).click();
    if (width === 600)
      await page.screenshot({
        path: '../../.local/right-panel-acceptance-20261104/narrow-files.png',
      });
    const receipt = () => page.evaluate(() => JSON.parse(document.documentElement.dataset.openReceipt!));
    const openWithEditor = async () => {
      await page.getByRole('button', { name: 'Open with', exact: true }).click();
      await page.getByRole('menuitem', { name: 'Test editor' }).click();
    };
    await page.getByRole('button', { name: 'Open in default application' }).click();
    await expect.poll(receipt).toMatchObject({ action: 'open-target', path: '' });
    expect(await receipt()).not.toHaveProperty('choiceId');
    await openWithEditor();
    await expect.poll(receipt).toMatchObject({ path: '', choiceId: 'folder-editor' });
    await page.getByRole('button', { name: '中文测试文件.txt', exact: true }).click();
    await expect(page.getByText('FILE-PREVIEW-OK')).toBeVisible();
    await openWithEditor();
    await expect.poll(receipt).toMatchObject({ path: '中文测试文件.txt', choiceId: 'file-editor' });
    await page.getByRole('button', { name: 'Workspace file tree', exact: true }).click();
    // Every toolbar control must remain in its pane, including split file previews.
    const overflow = await page.locator('.wb-toolbar').evaluateAll((bars) =>
      bars.some((bar) => {
        const outer = bar.getBoundingClientRect();
        return Array.from(bar.querySelectorAll('button')).some((button) => {
          const box = button.getBoundingClientRect();
          return box.right > outer.right + 1 || box.left < outer.left - 1;
        });
      })
    );
    expect(overflow).toBe(false);
    await page.getByRole('button', { name: 'Workspace file tree', exact: true }).click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width
    );
    await page.getByRole('button', { name: 'Close 中文测试文件.txt', exact: true }).click();
    await page.getByRole('button', { name: 'Close Files', exact: true }).click();
  }
  await page.screenshot({
    path: '../../.local/right-panel-acceptance-20261104/contextual-file-panel.png',
  });
  await page.close();
});

test('timeline previews and jumps to an old unmounted turn without covering narrow chat content', async () => {
  const page = await browser.newPage({ viewport: { width: 900, height: 720 } });
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(
    server.resolvedUrls!.local[0] + 'tests/browser-fixtures/conversation-timeline.html'
  );
  const first = page.getByRole('button', { name: 'Go to turn 1: Question 1', exact: true });
  await expect(first).toBeVisible();
  await expect(first.locator('span')).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(page.locator('[data-chat-turn-id="message-0"]')).toHaveCount(0);
  await first.hover();
  await expect(page.locator('.conversation-timeline')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(page.getByRole('tooltip')).toContainText('Reply for turn 1.');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('tooltip')).toHaveCount(0);
  await first.click();
  const anchor = page.locator('[data-chat-turn-id="message-0"]');
  await expect(anchor).toBeVisible();
  await expect.poll(async () => (await anchor.boundingBox())!.y).toBeGreaterThanOrEqual(0);
  await expect.poll(async () => (await anchor.boundingBox())!.y).toBeLessThan(40);
  const visibleTurns = () => page.locator('[data-chat-turn-id]').evaluateAll(elements =>
    elements.filter(el => {
      const box = el.getBoundingClientRect();
      return box.height > 0 && box.bottom > 0 && box.top < window.innerHeight;
    }).length
  );
  expect(await visibleTurns()).toBeGreaterThan(1);
  await expect(page.locator('.conversation-timeline-tick[data-visible="true"]')).toHaveCount(await visibleTurns());
  const initialHighlights = await page
    .locator('.conversation-timeline-tick[data-visible="true"]')
    .evaluateAll((elements) => elements.map((element) => element.getAttribute('aria-label')));
  await page.getByRole('button', { name: 'Go to turn 25: Question 25', exact: true }).click();
  await expect
    .poll(async () => (await page.locator('[data-chat-turn-id="message-48"]').boundingBox())!.y)
    .toBeLessThan(40);
  await expect
    .poll(() =>
      page
        .locator('.conversation-timeline-tick[data-visible="true"]')
        .evaluateAll((elements) => elements.map((element) => element.getAttribute('aria-label')))
    )
    .not.toEqual(initialHighlights);
  await first.focus();
  await expect(page.getByRole('tooltip')).toContainText('Question 1');
  await expect(page.locator('.conversation-timeline-preview')).toHaveCSS('opacity', '1');
  await page.screenshot({
    path: '../../.local/right-panel-acceptance-20261104/conversation-timeline.png',
  });
  await page.setViewportSize({ width: 360, height: 640 });
  await expect(page.getByRole('navigation', { name: 'Conversation timeline' })).toHaveCount(0);
  await expect(page.getByRole('tooltip')).toHaveCount(0);
  await expect(page.locator('[data-chat-turn-id="message-48"]')).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await page.setViewportSize({ width: 900, height: 720 });
  await expect(first).toBeVisible();
  expect(errors).toEqual([]);
  await page.close();
});

test('long timeline scrolls under the pointer without moving the conversation', async () => {
  const page = await browser.newPage({ viewport: { width: 900, height: 720 } });
  try {
    const fixture = server.resolvedUrls!.local[0] + 'tests/browser-fixtures/conversation-timeline.html';
    const rail = page.getByRole('navigation', { name: 'Conversation timeline' });
    const first = rail.getByRole('button').first();
    await page.goto(fixture + '?density=short');
    await expect(first).toHaveCSS('height', '24px');
    await page.goto(fixture);
    await expect(first).toBeVisible();
    const mediumSpacing = (await first.boundingBox())!.height;
    expect(mediumSpacing).toBeLessThan(24);
    expect(mediumSpacing).toBeGreaterThan(12);
    expect(await rail.evaluate(el => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
    await page.goto(fixture + '?density=long');
    await expect(first).toHaveCSS('height', '12px');
    await page.setViewportSize({ width: 900, height: 1080 });
    await expect(rail).toHaveCSS('height', '760px');
    await page.setViewportSize({ width: 900, height: 720 });
    await expect(rail).toHaveCSS('height', '576px');
    await first.click();
    const anchor = page.locator('[data-chat-turn-id="message-0"]');
    await expect.poll(async () => (await anchor.boundingBox())?.y).toBeLessThan(40);
    const before = (await anchor.boundingBox())!.y;
    const height = (await rail.boundingBox())!.height;
    expect(await rail.evaluate(el => el.scrollHeight)).toBeGreaterThan(height);
    await first.hover();
    await page.mouse.wheel(0, 1600);
    await expect.poll(() => rail.evaluate(el => el.scrollTop + el.clientHeight >= el.scrollHeight - 1)).toBe(true);
    await page.mouse.wheel(0, 700);
    expect((await anchor.boundingBox())!.y).toBeCloseTo(before);
    await page.mouse.wheel(0, -96);
    await expect.poll(() => rail.evaluate(el => el.scrollTop + el.clientHeight < el.scrollHeight - 1)).toBe(true);
    await rail.getByRole('button', { name: 'Go to turn 35: Question 35', exact: true }).click();
    await expect(page.locator('[data-chat-turn-id="message-68"]')).toBeInViewport();
  } finally {
    await page.close();
  }
});
