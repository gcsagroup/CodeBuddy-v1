import { expect, test } from './fixtures';

test.setTimeout(600_000);

// Queue controls selects the isolated streaming server in fixtures.ts.
test('Queue controls keep the chat aligned during live workspace resizing', async ({ appPage: page }, testInfo) => {
  const input = page.locator('[data-testid="chat-input"]:visible:not([readonly])');
  const stop = page.getByRole('button', { name: '停止', exact: true });
  const card = page.locator('.shell-composer-card:visible');
  const turn = page.locator('[data-chat-turn-id]:visible').last();
  const draft = '先保留这一行\n下一行稍后再发送';
  const checkLayout = async () => {
    await expect(input).toHaveValue(draft);
    await expect(page.getByTestId('loading-indicator').filter({ visible: true }).first()).toBeVisible();
    await expect.poll(async () => {
      const [a, b] = await Promise.all([card.boundingBox(), turn.boundingBox()]);
      return a && b ? Math.max(Math.abs(a.x - b.x), Math.abs(a.x + a.width - b.x - b.width)) : Infinity;
    }).toBeLessThanOrEqual(5);
    expect(await card.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  };

  // The fixture saves its local model after the onboarding guard's first read.
  await page.goto(page.url().split('#')[0] + '#/codepro');
  await page.reload();
  await page.setViewportSize({ width: 1920, height: 1080 });
  await expect(input).toHaveValue('');
  await input.fill('QUEUE_HOLD layout');
  await input.press('Enter');
  await expect(stop).toBeVisible();
  await expect.poll(() => new URL(page.url()).hash).toContain('resumeSessionId');
  await expect(turn).toBeVisible();
  await input.fill(draft);
  await checkLayout();
  const initial = (await card.boundingBox())!.width;
  await page.screenshot({ path: testInfo.outputPath('wide.png'), scale: 'css' });
  // The 44rem content column is 704px at the old 14px text setting.
  const rem = await page.evaluate(() => parseFloat(window.getComputedStyle(document.documentElement).fontSize));
  expect(initial).toBeCloseTo(44 * rem, 0);
  await page.getByRole('button', { name: '打开工作区面板' }).click();
  const handle = page.getByRole('separator', { name: '调整工作区面板宽度' });
  await expect(handle).toBeVisible();
  await checkLayout();
  expect((await card.boundingBox())!.width).toBeLessThanOrEqual(initial + 1);

  const grip = (await handle.boundingBox())!;
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await page.mouse.down();
  const pane = (await page.locator('.codepro-conversation:visible').boundingBox())!;
  await page.mouse.move(pane.x + 550, grip.y + grip.height / 2, { steps: 12 });
  await page.mouse.up();
  await expect.poll(async () => (await card.boundingBox())!.width).toBeLessThan(initial - 20);
  await checkLayout();
  await page.screenshot({ path: testInfo.outputPath('split.png'), scale: 'css' });
  await page.getByRole('button', { name: '收起面板' }).click();
  await expect.poll(async () => (await card.boundingBox())!.width).toBeCloseTo(initial, 0);
  for (const width of [1000, 480, 1280]) {
    await page.setViewportSize({ width, height: 720 });
    await checkLayout();
    if (width === 480) await page.screenshot({ path: testInfo.outputPath('narrow.png'), scale: 'css' });
  }
  await input.fill('');
  await expect(stop).toBeVisible();
  await stop.click();
  await expect(stop).toHaveCount(0);
});
