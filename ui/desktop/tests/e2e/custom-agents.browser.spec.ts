/* global getComputedStyle, innerWidth */
import { chromium, expect, test, type Browser, type Page } from '@playwright/test';
import { createServer, type ViteDevServer } from 'vite';
import { resolve, dirname, basename } from 'node:path';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
let server: ViteDevServer;
let browser: Browser;
let cacheDirectory: string;
// This fixture starts a fresh Vite dependency graph before browser interaction.
test.setTimeout(120000);
test.beforeAll(async () => {
  cacheDirectory = await mkdtemp(resolve(tmpdir(), 'codebuddy-custom-agents-vite-'));
  server = await createServer({ configFile: resolve('vite.renderer.config.mts'), cacheDir: cacheDirectory,
    optimizeDeps: { entries: ['tests/browser-fixtures/custom-agents.html'], include: ['react', 'react-dom/client', 'zod', '@modelcontextprotocol/ext-apps/app-bridge'] },
    resolve: { dedupe: ['react', 'react-dom'], alias: [{ find: /.*\/acp\/acpConnection$/, replacement: resolve('tests/browser-fixtures/custom-agents-api.ts') }] },
    server: { host: '127.0.0.1', port: 0, hmr: false } });
  await server.listen(); browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : process.platform === 'darwin' ? 'chrome' : undefined });
});
test.afterAll(async () => {
  await browser?.close(); await server?.close();
  if (cacheDirectory && dirname(resolve(cacheDirectory)) === resolve(tmpdir()) && basename(cacheDirectory).startsWith('codebuddy-custom-agents-vite-')) await rm(cacheDirectory, { recursive: true, force: true });
});

async function openManualAgentEditor(page: Page) {
  await page.getByRole('button', { name: '查看智能体 高级开发工程师', exact: true }).click();
  await page.getByRole('button', { name: '编辑', exact: true }).click();
  await expect(page.getByRole('heading', { name: '智能体配置' })).toBeVisible();
}

test('capability editor identifies toolbox data and keeps controls visible without nested lists', async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  try {
    await page.goto(server.resolvedUrls!.local[0] + 'tests/browser-fixtures/custom-agents.html');
    await openManualAgentEditor(page);
    await page.locator('summary').filter({ hasText: /^技能/ }).click();
    const skillSearch = page.getByRole('searchbox', { name: '搜索技能' });
    await skillSearch.fill('writing');
    await expect(page.getByRole('checkbox', { name: 'writing', exact: true })).toBeDisabled();
    await skillSearch.clear();
    await expect(page.getByRole('checkbox', { name: 'research', exact: true })).toBeChecked();
    await page.getByRole('checkbox', { name: 'research', exact: true }).uncheck();
    await expect(page.getByRole('checkbox', { name: 'research', exact: true })).not.toBeChecked();
    await page.getByRole('checkbox', { name: 'research', exact: true }).check();
    await page.getByRole('button', { name: '下一页' }).click();
    await expect(page.getByRole('checkbox', { name: 'research', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: '上一页' }).click();
    await expect(page.getByRole('checkbox', { name: 'research', exact: true })).toBeChecked();
    await page.locator('summary').filter({ hasText: /^MCP 服务/ }).click();
    await expect(page.getByRole('checkbox', { name: 'knowledge', exact: true })).toHaveAccessibleDescription(/已配置 · 未检查连接/);
    await expect(page.getByRole('checkbox', { name: 'disabled-server', exact: true })).toBeDisabled();
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.getByRole('checkbox', { name: 'knowledge', exact: true }).scrollIntoViewIfNeeded();
      await expect(page.getByRole('button', { name: '保存为副本', exact: true })).toBeInViewport();
      await expect(page.getByRole('button', { name: '取消', exact: true })).toBeInViewport();
      await expect(page.getByRole('region', { name: '智能体配置' })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      expect(await page.locator('.agent-choice-list').evaluateAll(elements => elements.every(element => element.scrollHeight <= element.clientHeight + 1))).toBe(true);
      await page.screenshot({ path: test.info().outputPath(`capability-editor-${width}.png`) });
    }
  } finally { await page.close(); }
});

test('reply notification does not promote an ended turn to completed project acceptance', async () => {
  const page = await browser.newPage({viewport:{width:1280,height:900}});
  const pending = new Set<string>();
  page.on('request', request => pending.add(request.url()));
  page.on('requestfinished', request => pending.delete(request.url()));
  page.on('requestfailed', request => pending.delete(request.url()));
  try {
    await page.goto(server.resolvedUrls!.local[0]+'tests/browser-fixtures/custom-agents.html?completion=1');
    await expect(page.getByText('CodeBuddy 本轮执行已结束。')).toBeVisible();
    await expect(page.getByText('浏览器验收失败，仍有未完成工作。')).toBeVisible();
    await expect(page.getByText('任务已完成', {exact:true})).toHaveCount(0);
    await page.getByRole('textbox').fill('保留这条追问');
    for (const [width, height] of [[1280, 900], [390, 844], [375, 812], [195, 422]]) {
      await page.setViewportSize({width,height});
      await page.getByRole('textbox').click({trial:true});
      await page.locator('button[type=submit]').click({ trial: true });
      await page.locator('.completion-card-result').click({ trial: true });
      await expect(page.getByRole('textbox')).toHaveValue('保留这条追问');
      expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    }
  } catch (error) {
    console.error('Unfinished notification fixture requests:', [...pending]);
    throw error;
  } finally { await page.close(); }
});

test('team selector removes a settled team without opening a new conversation', async () => {
  const page=await browser.newPage({viewport:{width:390,height:844}});
  try {
    await page.goto(server.resolvedUrls!.local[0]+'tests/browser-fixtures/custom-agents.html?selector=1');
    await page.getByRole('button',{name:'添加智能体'}).click();
    await page.getByRole('menuitemradio',{name:'协作测试团队'}).click();
    await expect(page.getByRole('alert')).toHaveCount(0);
    await page.getByLabel('自定义智能体',{exact:true}).hover();
    await page.getByRole('button',{name:'移除协作测试团队'}).click();
    await expect(page.getByLabel('自定义智能体',{exact:true})).toHaveCount(0);
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(page.getByRole('button',{name:'重新加载'})).toHaveCount(0);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await page.screenshot({path:test.info().outputPath('team-selection-boundary.png')});
    await expect(page.getByTestId('new-task-choice')).toHaveCount(0);
    await expect(page.getByRole('button',{name:'添加智能体'})).toBeVisible();
  } finally {await page.close();}
});

test('composer keeps team removal and progress without a duplicate mode picker', async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  try {
    await page.goto(server.resolvedUrls!.local[0] + 'tests/browser-fixtures/custom-agents.html?selector=1', {waitUntil:'domcontentloaded'});
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(page.getByRole('button', { name: '移除协作测试团队' })).toBeAttached();
      await expect(page.getByRole('button', { name: '协作进度' })).toBeVisible();
      await expect(page.locator('summary[aria-label="使用方式"]')).toHaveCount(0);
      await expect(page.getByRole('combobox', { name: '协作测试团队 的使用方式' })).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.screenshot({ path: test.info().outputPath(`team-composer-${width}.png`) });
    }
  } finally { await page.close(); }
});

test('team library shows the roster and applies collaboration in one step', async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  try {
    await page.goto(server.resolvedUrls!.local[0] + 'tests/browser-fixtures/custom-agents.html');
    await page.getByRole('button', { name: '智能体团队', exact: true }).click();
    const view = page.getByRole('button', { name: '查看团队 界面优化团队', exact: true });
    await expect(view).toHaveAccessibleDescription(/UI 设计师.*前端开发工程师.*QA 工程师/);
    await expect(page.getByRole('radio')).toHaveCount(0);
    await expect(page.locator('.agent-roster-card')).toHaveCount(4);
    await expect(page.locator('.studio-team-board')).toHaveCount(0);
    await expect(view.locator('.team-card-people [data-portrait]')).toHaveCount(3);
    await page.keyboard.press('Control+k');
    const search = page.getByRole('searchbox');
    await expect(search).toBeFocused();
    await search.fill('前端开发工程师');
    await expect(view).toBeVisible();
    await expect(page.getByRole('button', { name: '查看团队 版本验收团队' })).toHaveCount(0);
    await search.clear();
    await expect(page.locator('.agent-roster-card')).toHaveCount(4);
    await page.screenshot({ path: test.info().outputPath('team-library.png') });
    await page.setViewportSize({ width: 945, height: 660 });
    const rows = await page.locator('.agent-roster-card').evaluateAll(cards =>
      cards.map(card => card.getBoundingClientRect().top));
    expect(rows[0]).toBe(rows[1]);
    expect(rows[1]).toBeLessThan(rows[2]);
    expect(rows[2]).toBe(rows[3]);
    await view.click();
    await page.setViewportSize({ width: 1280, height: 900 });
    const detail = page.locator('.studio-team-detail');
    const instructions = detail.locator('.agent-detail-instructions');
    const collapsed = await instructions.evaluate(el => el.clientHeight);
    await page.screenshot({ path: test.info().outputPath('team-detail.png') });
    await detail.getByRole('button', { name: '查看完整指令' }).click();
    await expect.poll(() => instructions.evaluate(el => el.clientHeight)).toBeGreaterThan(collapsed);
    await page.setViewportSize({ width: 945, height: 660 });
    const nested = await detail.locator('.studio-roster,.agent-team-detail-body,.agent-team-detail-header')
      .evaluateAll(sections => sections.filter(el => el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY)).map(el => el.className));
    expect(nested).toHaveLength(0);
    await page.keyboard.press('Escape');
    await expect(view).toBeFocused();
    await expect(detail).toHaveCount(0);
    await page.getByRole('button', { name: '选用团队 界面优化团队', exact: true }).click();
    await expect(page.getByTestId('location')).toHaveAttribute('data-choice', uiTeamChoice);
  } finally { await page.close(); }
});

test('category changes leave the three task entries and scrolled controls in place', async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 850 } });
  try {
    await page.goto(server.resolvedUrls!.local[0] + 'tests/browser-fixtures/custom-agents.html');
    const filter = (name: string) => page.getByRole('button', { name, exact: true });
    const items = page.locator('#agent-presets-cards article');
    const tasks = page.locator('.studio-actions button:visible');
    const y = () => filter('软件开发').evaluate(el => el.getBoundingClientRect().top);
    await expect(items).toHaveCount(35);
    const start = await y();
    await filter('软件开发').click();
    await expect(items).toHaveCount(8);
    await expect(tasks).toHaveCount(3);
    expect(await y()).toBeCloseTo(start, 0);
    await page.screenshot({ path: test.info().outputPath('category-development.png') });
    await filter('全部').click();
    await page.locator('.agent-studio').evaluate(el => { el.scrollTop = 216; });
    const scrolled = await y();
    expect(scrolled).toBeLessThan(start);
    for (const [name, count] of [['测试审查', 5], ['办公数据', 7], ['全部', 35]] as const) {
      await filter(name).click();
      await expect(items).toHaveCount(count);
      await expect(tasks).toHaveCount(3);
      expect(await y()).toBeCloseTo(scrolled, 0);
    }
    await page.locator('.agent-studio').evaluate(el => { el.scrollTop = 0; });
    await filter('收起任务入口').click();
    await filter('软件开发').click();
    await expect(tasks).toHaveCount(0);
    await filter('展开任务入口').click();
    await page.keyboard.press('Control+k');
    await expect(page.getByRole('searchbox')).toBeFocused();
    await page.getByRole('searchbox').fill('前端');
    await expect(tasks).toHaveCount(3);
  } finally { await page.close(); }
});

test('twenty teams browse in place and restore the filtered grid without adopting a team', async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  try {
    await page.goto(server.resolvedUrls!.local[0] + 'tests/browser-fixtures/custom-agents.html?many-teams');
    const button = (name: string) => page.getByRole('button', { name, exact: true });
    await button('智能体团队').click();
    const cards = page.locator('.agent-roster-card');
    const board = page.locator('.studio-team-board');
    const last = button('查看团队 项目团队 16');
    const top = () => page.locator('.agent-studio').evaluate(el => el.scrollTop);
    await expect(cards).toHaveCount(20);
    await expect(cards.locator('.team-card-title img')).toHaveCount(16);
    await expect(cards.locator('.team-card-title [data-portrait]')).toHaveCount(4);
    await expect(cards.locator('.team-card-people :is(img, [data-portrait])')).toHaveCount(75);
    await expect(board).toHaveCount(0);
    await page.screenshot({ path: test.info().outputPath('teams-20.png') });
    await page.getByRole('button', { name: /^我的团队/ }).click();
    const search = page.getByRole('searchbox');
    await search.fill('项目团队 1');
    await expect(cards).toHaveCount(7);
    await page.setViewportSize({ width: 940, height: 570 });
    await last.scrollIntoViewIfNeeded();
    const before = await top();
    expect(before).toBeGreaterThan(0);
    await last.click();
    await expect(cards).toHaveCount(0);
    await expect(board).toHaveCount(1);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.locator('.studio-team-pager')).toContainText('7 / 7');
    await expect(button('下一个团队')).toBeDisabled();
    await button('上一个团队').click();
    await expect(board.getByRole('heading', { name: '项目团队 15' })).toBeFocused();
    await page.keyboard.press('ArrowLeft');
    await expect(board.getByRole('heading', { name: '项目团队 14' })).toBeFocused();
    await button('下一个团队').click();
    await page.keyboard.press('ArrowRight');
    await expect(board.getByRole('heading', { name: '项目团队 16' })).toBeFocused();
    await button('返回团队列表').click();
    await expect(board).toHaveCount(0);
    await expect(last).toBeFocused();
    await expect(search).toHaveValue('项目团队 1');
    await expect(page.getByRole('button', { name: /^我的团队/ })).toHaveAttribute('aria-pressed', 'true');
    expect(await top()).toBeCloseTo(before, 0);
    await expect(page.getByTestId('location')).toHaveAttribute('data-choice', 'null');
  } finally { await page.close(); }
});

test('member activity reflects the latest start and end events', async () => {
  for (const [locale, started, ended] of [
    ['zh-CN', 'QA 开始工作', 'QA 已结束'],
    ['zh-TW', 'QA 開始工作', 'QA 已結束'],
    ['en', 'QA started working', 'QA ended'],
  ]) {
    // Each page has its own session storage for disclosure preferences.
    const page = await browser.newPage({ viewport: { width: 390, height: 700 } });
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    try {
      await page.goto(
        server.resolvedUrls!.local[0] +
          'tests/browser-fixtures/custom-agents.html?member-activity&locale=' + locale
      );
      const group = page.locator('[data-process-group]');
      const heading = group.locator('.codepro-group-heading');
      const toggle = group.getByRole('button').filter({ has: page.locator('.codepro-group-heading') });
      await expect(heading).toHaveText(started);
      await page.getByRole('button', { name: 'Finish review' }).click();
      await expect(heading).toHaveText(ended);
      await expect(heading).toBeInViewport();
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');
      await toggle.click();
      await expect(toggle).toHaveAttribute('aria-expanded', 'true');
      const records = group.getByRole('region');
      for (const name of [started, ended]) {
        await expect(records.getByRole('button', { name, exact: true })).toBeInViewport({ ratio: 1 });
      }
      await page.screenshot({
        path: test.info().outputPath('member-activity-' + locale + '.png'),
        animations: 'disabled',
      });
      await expect(toggle).toHaveAttribute('aria-expanded', 'true');
      await toggle.click();
      await expect(records).toBeHidden();
      await expect(heading).toHaveText(ended);
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  }
});

test('hidden transcript preserves disclosure and catches up with received messages', async () => {
  const page=await browser.newPage();
  try {
    await page.goto(server.resolvedUrls!.local[0]+'tests/browser-fixtures/custom-agents.html?hidden-history=1',{waitUntil:'domcontentloaded'});
    await expect(page.getByText('history-1374',{exact:true})).toBeAttached();
    await page.getByText('history-1374',{exact:true}).click();
    await page.getByRole('button',{name:'Hide history',exact:true}).click();
    await expect(page.getByText('history-1374',{exact:true})).not.toBeVisible();
    await page.getByRole('button',{name:'Append history',exact:true}).click();
    await page.getByRole('button',{name:'Show history',exact:true}).click();
    await expect(page.locator('details')).toHaveCount(40);
    await expect(page.locator('details').filter({has:page.getByText('history-1374',{exact:true})})).toHaveAttribute('open','');
    await expect(page.getByText('history-1375',{exact:true})).toBeVisible();
  } finally {await page.close();}
});

test('hidden history keeps measured placeholders instead of restoring offscreen rows', async () => {
  const page=await browser.newPage();
  try {
    await page.goto(server.resolvedUrls!.local[0]+'tests/browser-fixtures/custom-agents.html?history-window=1',{waitUntil:'domcontentloaded'});
    await expect(page.getByText('Record 0',{exact:true})).toBeVisible();
    await expect.poll(()=>page.locator('[data-work-history-placeholder]').count()).toBeGreaterThan(0);
    await expect(page.getByText('Record 120',{exact:true})).toHaveCount(0);
    const before=await page.locator('[data-work-history-placeholder]').count();
    expect(before).toBeGreaterThan(0);
    await page.getByRole('button',{name:'Hide window',exact:true}).click();
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    await expect(page.getByText('Record 120',{exact:true})).toHaveCount(0);
    expect(await page.locator('[data-work-history-placeholder]').count()).toBe(before);
    await page.getByRole('button',{name:'Show window',exact:true}).click();
    await expect(page.getByText('Record 0',{exact:true})).toBeVisible();
    const viewport=page.locator('[data-radix-scroll-area-viewport]');
    await viewport.hover();
    await page.mouse.wheel(0,6000);
    await expect(page.getByText('Record 120',{exact:true})).toBeAttached();
  } finally {await page.close();}
});

test('selected chip stays closed and exposes removal on hover or focus; running shimmer respects motion preferences', async () => {
  const page=await browser.newPage({viewport:{width:1100,height:760}});
  const errors: string[]=[]; page.on('pageerror',error=>errors.push(error.message));
  try {
    for (const dark of [false,true]) {
      await page.goto(server.resolvedUrls!.local[0]+'tests/browser-fixtures/custom-agents.html?selector=1'+(dark?'&dark':''));
      const chip=page.getByLabel('自定义智能体',{exact:true});
      const remove=page.getByRole('button',{name:'移除协作测试团队'});
      await expect(chip).toContainText('协作测试团队');
      await page.mouse.move(5,5);
      await expect(remove).toHaveCSS('opacity','0');
      await chip.click();
      await expect(page.getByRole('menu')).toHaveCount(0);
      await expect(remove).toHaveCSS('opacity','1');
      await page.screenshot({path:test.info().outputPath(dark?'selected-dark.png':'selected-hover.png')});
      await page.mouse.move(5,5);
      await remove.focus();
      await expect(remove).toHaveCSS('opacity','1');
      await page.getByRole('button',{name:'添加智能体'}).focus();
      await expect(remove).toHaveCSS('opacity','0');
      const running=page.locator('.codepro-running-label');
      await expect(running).toHaveCount(2);
      await expect(running.first()).toHaveCSS('animation-name','codepro-running-sweep');
      // Check the rendered light-band position, not just the animation's name.
      const positions = await running.first().evaluate(element => {
        const animation = element.getAnimations()[0];
        animation.pause();
        const sample = (time: number) => {
          animation.currentTime = time;
          const style = getComputedStyle(element);
          const imageWidth = parseFloat(style.backgroundSize);
          const expression = style.backgroundPositionX;
          const parts = expression.match(/calc\(([-.\d]+)% ([+-]) ([-.\d]+)px\)/);
          if (!parts) throw new Error('Unexpected resolved sweep position: ' + expression);
          return parseFloat(parts[1]) / 100 * (element.getBoundingClientRect().width - imageWidth)
            + (parts[2] === '+' ? 1 : -1) * parseFloat(parts[3]);
        };
        const left = sample(200), right = sample(1400);
        animation.play();
        return { left, right };
      });
      expect(positions.right).toBeGreaterThan(positions.left + 30);
      await page.screenshot({path:test.info().outputPath(dark?'running-sweep-dark.png':'running-sweep-light.png')});
      await page.emulateMedia({reducedMotion:'reduce'});
      await expect(running.first()).toHaveCSS('animation-name','none');
      await expect(running.first()).not.toHaveCSS('-webkit-text-fill-color','rgba(0, 0, 0, 0)');
      await page.emulateMedia({reducedMotion:'no-preference'});
      await page.getByRole('button',{name:'模拟运行结束'}).click();
      await expect(running).toHaveCount(0);
      await page.setViewportSize({width:390,height:844});
      await expect(chip).toBeInViewport();
      expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
      await page.screenshot({path:test.info().outputPath(dark?'selected-narrow-dark.png':'selected-narrow.png')});
      await page.setViewportSize({width:1100,height:760});
    }
    expect(errors).toEqual([]);
  } finally {await page.close();}
});

test('review activity settlement remains distinct from report acceptance in the progress panel', async () => {
  const page = await browser.newPage({viewport:{width:1280,height:900}});
  const errors: string[]=[];
  page.on('pageerror',error=>errors.push(error.message));
  try {
    await page.goto(server.resolvedUrls!.local[0]+'tests/browser-fixtures/custom-agents.html?workgroup=1');
    await page.getByRole('button',{name:'协作进度'}).click();
    await expect(page.getByText('辅助审查 · 审查活动已结束')).toBeVisible();
    await expect(page.getByText('旧审查 · 源任务验收已失效，需要复验')).toBeVisible();
    await expect(page.getByText('报告核验 · 审查活动进行中')).toBeVisible();
    await expect(page.getByText('正式报告 · 已提交，待验收')).toBeVisible();
    await page.screenshot({path:test.info().outputPath('review-settlement-desktop.png')});
    await page.setViewportSize({width:390,height:844});
    await expect(page.getByText('辅助审查 · 审查活动已结束')).toBeVisible();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await page.screenshot({path:test.info().outputPath('review-settlement-narrow.png')});
    await page.getByRole('tab',{name:/成员消息/}).click();
    const panel = page.getByRole('dialog',{name:'团队协作进度'});
    const tabY = async () => (await panel.getByRole('tablist').boundingBox())!.y;
    const initialY = await tabY();
    const message = panel.locator('details').first();
    await expect(message).not.toHaveAttribute('open','');
    const bounds = await panel.boundingBox();
    expect(bounds!.height).toBeLessThanOrEqual(844*0.7+2);
    await message.locator('summary').click();
    await expect(message).toHaveAttribute('open','');
    expect(Math.abs(await tabY() - initialY)).toBeLessThanOrEqual(2);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await expect(panel.getByRole('button',{name:'关闭'})).toBeInViewport();
    await page.screenshot({path:test.info().outputPath('team-messages-narrow.png')});
    await panel.getByRole('tabpanel').evaluate(element => { element.scrollTop = element.scrollHeight; });
    expect(await panel.getByRole('tabpanel').evaluate(element => element.scrollTop)).toBeGreaterThan(0);
    await page.getByRole('tab',{name:'分工与任务'}).click();
    expect(Math.abs(await tabY() - initialY)).toBeLessThanOrEqual(2);
    expect(await panel.getByRole('tabpanel').evaluate(element => element.scrollTop)).toBe(0);
    await page.getByRole('tab',{name:/成员消息/}).click();
    expect(await panel.getByRole('tabpanel').evaluate(element => element.scrollTop)).toBe(0);
    await message.locator('summary').click();
    await message.locator('summary').click();
    await page.setViewportSize({width:1280,height:900});
    await page.screenshot({path:test.info().outputPath('team-messages-desktop.png')});
    await page.setViewportSize({ width: 195, height: 422 });
    const taskTab = panel.getByRole('tab', { name: '分工与任务' });
    await taskTab.click();
    await page.keyboard.press('Tab');
    const body = panel.getByRole('tabpanel');
    await expect(body).toBeFocused();
    await page.keyboard.press('End');
    await expect(body.getByRole('list', { name: '团队成员' })).toBeInViewport();
    expect(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.screenshot({ path: test.info().outputPath('team-members-doubled.png') });
    await page.keyboard.press('Home');
    await expect(body.getByText('辅助审查 · 审查活动已结束')).toBeInViewport();
    await page.getByRole('button',{name:'关闭'}).click();
    await expect(page.getByRole('dialog',{name:'团队协作进度'})).toHaveCount(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
test('create, edit, launch and delete a role; verify desktop and narrow layout', async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  page.on('console', message => { if (message.type() === 'error') console.error(message.text()); });
  page.on('requestfailed', request => console.error(request.url(), request.failure()));
  const errors: string[] = []; page.on('pageerror', error => { errors.push(error.message); console.error('Browser page error:', error.message); });
  try {
    await page.goto(server.resolvedUrls!.local[0] + 'tests/browser-fixtures/custom-agents.html');
    await openManualAgentEditor(page);
    const uploaded = page.getByRole('button', { name: '选择头像', exact: true });
    await uploaded.click();
    const gallery = page.getByRole('dialog', { name: '选择头像' });
    await expect(gallery.getByRole('button', { name: '上传头像' })).toBeVisible();
    await gallery.getByRole('button', { name: '专业图标' }).click();
    const icon = gallery.getByRole('button', { name: '调试', exact: true });
    await icon.click();
    await expect(icon).toHaveAttribute('aria-pressed', 'true');
    await gallery.getByRole('button', { name: '使用此头像' }).click();
    await expect(gallery).toHaveCount(0);
    await expect(uploaded.locator('img')).toBeVisible();
    const libraryImage = await uploaded.locator('img').getAttribute('src');
    await uploaded.click();
    await gallery.getByLabel('头像图片文件').setInputFiles(resolve('src/images/mark.png'));
    await expect(gallery.locator('span[aria-live=polite]')).toHaveText('上传头像');
    await gallery.getByRole('button', { name: '使用此头像' }).click();
    await expect(gallery).toHaveCount(0);
    await expect(uploaded.locator('img')).not.toHaveAttribute('src', libraryImage!);
    await expect(uploaded.locator('img')).toBeVisible();
    await page.getByLabel('名称', { exact: true }).fill('研究伙伴');
    await expect(page.getByLabel('模型', { exact: true })).toHaveCount(0);
    await page.getByLabel('人设提示词').fill('你是一位严谨而友善的研究伙伴。先核对证据，再清晰解释；对无法确认的信息明确说明。');
    await expect(page.getByLabel('能力配置')).toHaveCount(0);
    await expect(page.getByText('语音 · 暂未开放')).toHaveCount(0);
    await page.locator('summary').filter({ hasText: /^技能/ }).click();
    await page.getByRole('searchbox').fill('界面设计');
    await page.getByRole('checkbox', { name: '界面设计', exact: true }).check();
    await page.screenshot({ path: test.info().outputPath('custom-agents-editor.png'), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: test.info().outputPath('custom-agents-narrow.png') });
    await page.getByRole('button', { name: '保存为副本', exact: true }).click();
    await expect(page.getByRole('dialog').getByRole('heading', { name: '研究伙伴', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByRole('heading', { name: '研究伙伴' })).toBeVisible();
    await page.setViewportSize({ width: 1280, height: 1000 });
    await page.screenshot({ path: test.info().outputPath('custom-agents-list.png') });
    await page.getByRole('button', { name: '查看智能体 研究伙伴', exact: true }).click();
    await page.getByRole('button', { name: '编辑', exact: true }).click();
    await page.locator('summary').filter({ hasText: /^技能/ }).click();
    await expect(uploaded.locator('img')).toBeVisible();
    await page.getByRole('searchbox').fill('界面设计');
    await expect(page.getByRole('checkbox', { name: '界面设计', exact: true })).toBeChecked();
    await expect(page.getByRole('group', { name: /可用工具/ })).toHaveCount(0);
    await page.getByRole('button', { name: '取消', exact: true }).click();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: '立即使用 研究伙伴', exact: true }).click();
    await expect(page.getByTestId('location')).toHaveText('/');
    await page.getByRole('button', { name: '查看智能体 研究伙伴', exact: true }).click();
    await page.getByRole('button', { name: '研究伙伴 的更多操作', exact: true }).click();
    await page.getByRole('menuitem', { name: '删除 研究伙伴' }).click();
    await page.getByRole('button', { name: '确认删除' }).click();
    await expect(page.getByRole('heading', { name: '研究伙伴' })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: '默认模板' })).toBeVisible();
    await page.goto(server.resolvedUrls!.local[0] + 'tests/browser-fixtures/custom-agents.html?dark');
    await openManualAgentEditor(page);
    await expect(page.getByLabel('人设提示词')).toBeVisible();
    await page.screenshot({ path: test.info().outputPath('custom-agents-dark.png') });
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

test('default templates include real skill bindings and remain usable at desktop and narrow widths', async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  const errors: string[] = []; page.on('pageerror', error => { errors.push(error.message); console.error('Browser page error:', error.message); });
  try {
    await page.goto(server.resolvedUrls!.local[0] + 'tests/browser-fixtures/custom-agents.html');
    await expect(page.getByRole('button', { name: /^立即使用 / })).toHaveCount(35);
    await page.screenshot({ path: test.info().outputPath('agent-presets-desktop.png'), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: test.info().outputPath('agent-presets-narrow.png') });
    await page.getByRole('button', { name: '查看智能体 高级开发工程师', exact: true }).click();
    await page.getByRole('button', { name: '编辑', exact: true }).click();
    await page.locator('summary').filter({ hasText: /^技能/ }).click();
    await expect(page.getByLabel('名称', { exact: true })).toHaveValue('高级开发工程师');
    await expect(page.getByLabel('模型', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('checkbox', { name: /排查与修复/ })).toBeChecked();
    await expect(page.getByRole('checkbox', { name: /代码审查/ })).toBeChecked();
    await page.getByLabel('名称', { exact: true }).fill('我的开发助手');
    await page.getByRole('button', { name: '保存为副本', exact: true }).click();
    await expect(page.getByRole('dialog').getByRole('heading', { name: '我的开发助手', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.setViewportSize({ width: 1280, height: 1560 });
    const builtinCard = page.getByRole('article').filter({ has: page.getByRole('heading', { name: '高级开发工程师', exact: true }) });
    const customCard = page.getByRole('article').filter({ has: page.getByRole('heading', { name: '我的开发助手', exact: true }) });
    const dimensions = await Promise.all([builtinCard.boundingBox(), customCard.boundingBox()]);
    expect(dimensions[0]!.height).toBe(dimensions[1]!.height);
    expect(dimensions[0]!.width).toBe(dimensions[1]!.width);
    await page.screenshot({ path: test.info().outputPath('unified-agent-cards.png'), fullPage: true });
    await page.goto(server.resolvedUrls!.local[0] + 'tests/browser-fixtures/custom-agents.html?dark');
    await page.setViewportSize({ width: 1280, height: 1000 });
    await expect(page.getByRole('button', { name: /^立即使用 / })).toHaveCount(35);
    await page.screenshot({ path: test.info().outputPath('agent-presets-dark.png'), fullPage: true });
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

const translations = [
  { locale: 'zh-CN', role: '代码审查员', roleView: '查看智能体', example: '检查分页有没有漏掉或重复显示的条目。',
    teams: '智能体团队', team: '界面优化团队', view: '查看团队', use: '选用团队' },
  { locale: 'zh-TW', role: '程式碼審查員', roleView: '查看智慧體', example: '檢查分頁是否遺漏或重複顯示項目。',
    teams: '智慧體團隊', team: '介面最佳化團隊', view: '查看團隊', use: '選用團隊' },
  { locale: 'en', role: 'Code Reviewer', roleView: 'View agent', example: 'Check whether pagination skips or repeats any items.',
    teams: 'Agent teams', team: 'UI Improvement Team', view: 'View team', use: 'Select team' },
];

for (const [locale, category, name, example] of [
  ['zh-CN', '办公数据', '会议纪要助手', '把这份会议记录整理成决议和带负责人的待办清单。'],
  ['zh-TW', '辦公與資料', '會議紀錄助手', '把這份會議紀錄整理成決議和附有負責人的待辦清單。'],
  ['en', 'Office & data', 'Meeting Notes Assistant', 'Turn this transcript into decisions and assigned action items.'],
]) {
  test(`template categories combine with search and open a localized preview in ${locale}`, async () => {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    try {
      await page.goto(server.resolvedUrls!.local[0] + 'tests/browser-fixtures/custom-agents.html?locale=' + locale);
      const filter = page.getByRole('button', { name: category, exact: true });
      await filter.click();
      await expect(filter).toHaveAttribute('aria-pressed', 'true');
      await expect(page.getByRole('article')).toHaveCount(7);
      expect(await page.locator('main.agent-studio').evaluate(main => main.scrollWidth <= main.clientWidth + 1)).toBe(true);
      await page.getByRole('searchbox').fill(name);
      await expect(page.getByRole('article')).toHaveCount(1);
      const card = page.getByRole('article').filter({ has: page.getByRole('heading', { name, exact: true }) });
      await card.getByRole('button', { name: translations.find(copy => copy.locale === locale)!.roleView + ' ' + name, exact: true }).click();
      await expect(page.getByRole('dialog').getByText(example, { exact: true })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(filter).toHaveAttribute('aria-pressed', 'true');
      const search = page.getByRole('searchbox');
      await search.clear();
      await expect(search).toHaveValue('');
      await expect(page.getByRole('article')).toHaveCount(7);
      await expect(search).toBeFocused();
      await page.setViewportSize({ width: 1280, height: 910 });
      await page.screenshot({ path: test.info().outputPath(`office-${locale}.png`) });
    } finally { await page.close(); }
  });
}

const uiTeamChoice = JSON.stringify({
  kind: 'team', id: '842317d0-686a-4aae-969d-606d22000003', revision: 4, collaboration: 'workgroup',
});

const startTask: Record<string, string> = {
  'zh-CN': '使用所选配置开始新任务',
  'zh-TW': '使用所選設定開始新任務',
  en: 'Start a new task with this selection',
};

for (const copy of translations) {
  test(`team boundary keeps the next step in the team details in ${copy.locale}`, async () => {
    const page = await browser.newPage({ viewport: { width: 390, height: 680 } });
    try {
      await page.goto(server.resolvedUrls!.local[0] + 'tests/browser-fixtures/custom-agents.html?from-chat&locale=' + copy.locale);
      await page.getByRole('button', { name: copy.teams, exact: true }).click();
      const view = page.getByRole('button', { name: copy.view + ' ' + copy.team, exact: true });
      await view.click();
      const detail = page.locator('.studio-team-detail');
      await expect(detail.getByRole('heading', { name: copy.team, exact: true })).toBeVisible();
      await detail.getByRole('button', { name: copy.use, exact: true }).click();
      const start = detail.getByRole('button', { name: startTask[copy.locale], exact: true });
      await expect(start).toBeFocused();
      await expect(start).toBeInViewport({ ratio: 1 });
      await start.click({ trial: true });
      const route = page.getByTestId('location');
      await expect(route).toHaveText('/custom-agents?sessionId=selector-chat');
      await expect(route).toHaveAttribute('data-choice', 'null');
      await page.screenshot({ path: test.info().outputPath('team-change-' + copy.locale + '.png') });
      await page.keyboard.press('Escape');
      await expect(view).toBeFocused();
      await expect(page.getByRole('button', { name: startTask[copy.locale] })).toHaveCount(0);
      await view.click();
      await detail.getByRole('button', { name: copy.use, exact: true }).focus();
      await page.keyboard.press('Enter');
      await expect(start).toBeFocused();
      await expect.poll(() => start.evaluate(el => {
        const style = getComputedStyle(el);
        return el.matches(':focus-visible') && style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0;
      })).toBe(true);
      await expect(start).toBeInViewport({ ratio: 1 });
      await page.screenshot({ path: test.info().outputPath('team-change-keyboard-' + copy.locale + '.png') });
      await page.keyboard.press('Enter');
      await expect(route).toHaveText('/');
      await expect(route).toHaveAttribute('data-choice', uiTeamChoice);
    } finally {
      await page.close();
    }
  });
}

for (const copy of translations) for (const theme of ['light', 'dark']) {
  test(`preset library previews and adopts the selected team in ${copy.locale} ${theme}`, async () => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const problems: string[] = [];
    page.on('pageerror', error => problems.push(error.message));
    page.on('console', message => {
      if (message.type() === 'error' || message.type() === 'warning') problems.push(message.location().url + ' ' + message.text());
    });
    page.on('request', request => {
      if (request.method() !== 'GET' || new URL(request.url()).hostname !== '127.0.0.1') {
        problems.push(request.method() + ' ' + new URL(request.url()).pathname);
      }
    });
    try {
      await page.goto(server.resolvedUrls!.local[0] + 'tests/browser-fixtures/custom-agents.html?locale=' +
        copy.locale + (theme === 'dark' ? '&dark' : ''));
      const route = page.getByTestId('location');
      const search = page.getByRole('searchbox');
      const dialog = page.getByRole('dialog');
      const roleButton = page.getByRole('button', { name: copy.roleView + ' ' + copy.role, exact: true });
      await expect(page.getByRole('article')).toHaveCount(35);
      await search.fill(copy.role);
      await expect(page.getByRole('article')).toHaveCount(1);
      await roleButton.click();
      await expect(dialog.getByText(copy.example, { exact: true })).toBeVisible();
      await expect(dialog.locator('svg.agent-artwork').first()).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(roleButton).toBeFocused();
      await search.clear();
      await expect(page.getByRole('article')).toHaveCount(35);
      await page.getByRole('button', { name: copy.teams, exact: true }).click();
      await expect(page.getByRole('article')).toHaveCount(4);
      await search.fill(copy.team);
      await expect(page.getByRole('article')).toHaveCount(1);
      const preview = page.getByRole('button', { name: copy.view + ' ' + copy.team, exact: true });
      await preview.focus();
      await page.keyboard.press('Enter');
      await expect(dialog).toHaveCount(0);
      const detail = page.locator('.studio-team-detail');
      await expect(detail.getByRole('heading', { name: copy.team, exact: true })).toBeFocused();
      await expect(detail.locator('.agent-team-member-row')).toHaveCount(3);
      const member = detail.locator('.agent-team-member-row').last();
      await member.click();
      await page.keyboard.press('Escape');
      await expect(member).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(preview).toBeFocused();
      await expect(route).toHaveAttribute('data-choice', 'null');
      await search.clear();
      await expect(page.getByRole('article')).toHaveCount(4);
      await preview.click();
      const use = detail.getByRole('button', { name: copy.use, exact: true });
      // 640×450 and 195×422 exercise the CSS space available at double zoom.
      for (const [width, height] of [[1280, 900], [390, 844], [640, 450], [195, 422]]) {
        await page.setViewportSize({ width, height });
        await expect(detail.getByRole('heading', { name: copy.team, exact: true })).toBeAttached();
        if (width <= 220) await use.scrollIntoViewIfNeeded();
        await expect(use).toBeInViewport({ ratio: 1 });
        await use.click({ trial: true });
        const overflow = await page.evaluate(() => {
          const elements = document.querySelectorAll<HTMLElement>('.agent-studio,.studio-team-board,.studio-team-nav,.studio-roster,.agent-team-detail-body,.agent-team-detail-footer');
          return Array.from(elements).filter(el => el.scrollWidth > el.clientWidth + 1).map(el => el.className);
        });
        expect.soft(overflow, 'Horizontal overflow at ' + width).toEqual([]);
        await page.screenshot({ path: test.info().outputPath('team-' + width + '.png') });
      }
      await use.click();
      await expect(route).toHaveAttribute('data-choice', uiTeamChoice);
      expect(problems).toEqual([]);
    } finally {
      await page.close();
    }
  });
}

async function expectCoverAtEdges(page: Page) {
  const gap = await page.locator('.studio-wave').evaluate(wave => {
    const panel = wave.closest('.agent-configuration-form, .studio-live > div')!;
    const border = getComputedStyle(panel);
    const frame = panel.getBoundingClientRect();
    const cover = wave.getBoundingClientRect();
    return Math.max(
      Math.abs(cover.left - frame.left - parseFloat(border.borderLeftWidth)),
      Math.abs(frame.right - cover.right - parseFloat(border.borderRightWidth))
    );
  });
  expect(gap).toBeLessThanOrEqual(1);
}

async function waveProfile(page: Page) {
  return page.locator('canvas.studio-wave').evaluate((canvas: HTMLCanvasElement) => {
    const ctx = canvas.getContext('2d')!;
    // Track the centre of the painted lines at three points across the banner.
    return [0.15, 0.4, 0.76].map(x => {
      const pixels = ctx.getImageData(Math.floor(x * canvas.width), 0, 1, canvas.height).data;
      let sum = 0;
      let weight = 0;
      for (let y = 0; y < canvas.height; y++) {
        const alpha = pixels[4 * y + 3];
        sum += alpha * y;
        weight += alpha;
      }
      return weight ? Math.round(sum / weight * 100) : -1;
    });
  });
}

async function expectWaveStill(page: Page) {
  const waitForFrames = (frames: number) => page.evaluate(async count => {
    for (let i = 0; i < count; i++) await new Promise(resolve => requestAnimationFrame(resolve));
  }, frames);
  await waitForFrames(3);
  const frame = await waveProfile(page);
  expect(frame).not.toContain(-1);
  await waitForFrames(9);
  expect(await waveProfile(page)).toEqual(frame);
}

test('compact role details keep the cover flush and stop drawing offscreen', async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 570 }, reducedMotion: 'no-preference' });
  try {
    await page.goto(server.resolvedUrls!.local[0] + 'tests/browser-fixtures/custom-agents.html?dark');
    await page.locator('[data-topic=design]').click();
    const dialog = page.getByRole('dialog');
    const wave = dialog.locator('canvas.studio-wave');
    await expect(dialog.locator('.studio-cover button')).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: '关闭', exact: true })).toBeInViewport();
    await expect(dialog).toHaveCSS('opacity', '1');
    await expectCoverAtEdges(page);
    await page.screenshot({ path: test.info().outputPath('compact-wave.png') });
    const viewport = dialog.locator('.agent-configuration-body');
    await viewport.hover();
    const track = dialog.locator('.studio-scrollbar');
    const thumb = track.locator(':scope > div');
    await expect(thumb).toBeAttached();
    await expect(track).toHaveCSS('opacity', '0');
    await expectCoverAtEdges(page);
    const box = (await thumb.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + 10);
    await expect(track).toHaveCSS('opacity', '1');
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, box.y + 90, { steps: 6 });
    await page.mouse.up();
    await expect.poll(() => viewport.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
    await dialog.locator('.agent-detail-starters button').first().focus();
    await page.keyboard.press('Home');
    await expect.poll(() => viewport.evaluate(el => el.scrollTop)).toBe(0);
    await viewport.hover();
    await page.mouse.wheel(0, 1300);
    await expect(wave).not.toBeInViewport();
    await expectWaveStill(page);
    const paused = await waveProfile(page);
    await page.mouse.wheel(0, -1300);
    await expect(wave).toBeInViewport();
    await expect.poll(() => waveProfile(page)).not.toEqual(paused);
  } finally {
    await page.close();
  }
});

test('studio motion stays inside the artwork and respects reduced motion', async () => {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 820 },
    reducedMotion: 'no-preference',
  });
  try {
    await page.goto(server.resolvedUrls!.local[0] + 'tests/browser-fixtures/custom-agents.html');
    const view = page.locator('#agent-presets-cards .agent-team-card-view').first();
    const avatar = view.locator('.agent-team-card-avatar > *');
    await expect(avatar).toBeVisible();
    const bounds = await view.boundingBox();
    await view.hover();
    await expect(avatar).not.toHaveCSS('transform', 'none');
    await expect(avatar.locator('.studio-eyes')).toHaveAttribute('transform', /translate/);
    expect(await view.boundingBox()).toEqual(bounds);
    await page.mouse.move(0, 0);
    await expect(avatar).toHaveCSS('transform', 'none');
    await page.keyboard.press('Tab');
    await view.focus();
    await expect(avatar).not.toHaveCSS('transform', 'none');
    await page.keyboard.press('Enter');

    const dialog = page.getByRole('dialog');
    await expect(dialog.locator('.studio-cover button')).toHaveCount(0);
    await expect(dialog).toHaveCSS('opacity', '1');
    await expectCoverAtEdges(page);
    await expect.poll(() => waveProfile(page)).not.toContain(-1);
    const start = await waveProfile(page);
    await expect.poll(() => waveProfile(page)).not.toEqual(start);
    await dialog.locator('.studio-rail [data-portrait="1"]').click();
    await expect(dialog.locator('.studio-cover [data-portrait="1"]')).toBeVisible();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expectWaveStill(page);
    await page.keyboard.press('Escape');
    await view.hover();
    await expect(avatar).toHaveCSS('transform', 'none');
    await page.getByRole('button', { name: '智能体团队', exact: true }).click();
    await page.getByRole('button', { name: '查看团队 界面优化团队', exact: true }).click();
    const lead = page.locator('.studio-lead button');
    const highlight = page.locator('.studio-link-highlight').first();
    await lead.hover();
    await expect(highlight).toBeHidden();
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await expect(highlight).toHaveCSS('stroke-dashoffset', '0px');
    await page.locator('.studio-members button').last().hover();
    await expect(highlight).toHaveCSS('opacity', '0');
    await expect(page.locator('.studio-link-highlight').last()).toHaveCSS('stroke-dashoffset', '0px');
    await page.getByRole('button', { name: '自定义', exact: true }).click();
    const preview = page.locator('.studio-live .studio-cover');
    await expect(preview.locator('button')).toHaveCount(0);
    const live = await waveProfile(page);
    await expect.poll(() => waveProfile(page)).not.toEqual(live);
    await expectCoverAtEdges(page);
    await page.setViewportSize({ width: 1280, height: 510 });
    await preview.hover();
    await expect(page.locator('.studio-live .studio-scrollbar > div')).toBeAttached();
    await expectCoverAtEdges(page);
    expect(await preview.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  } finally {
    await page.close();
  }
});

test('team editor connects each member to its live preview, including expanded and added roles', async () => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 936 }, reducedMotion: 'no-preference' });
  try {
    await page.goto(server.resolvedUrls!.local[0] + 'tests/browser-fixtures/custom-agents.html');
    await page.getByRole('button', { name: '智能体团队', exact: true }).click();
    await page.getByRole('button', { name: '查看团队 界面优化团队', exact: true }).click();
    await page.locator('.studio-team-detail').getByRole('button', { name: '自定义', exact: true }).click();
    const rows = page.locator('.draft-member > summary');
    const preview = page.locator('.studio-live-team li');
    const active = page.locator('.studio-live-team li[data-highlighted]');
    for (const i of [0, 1, 2]) {
      const row = rows.nth(i);
      await row.hover();
      await expect(row.locator('.studio-avatar')).not.toHaveCSS('transform', 'none');
      await expect(row.locator('.studio-eyes')).toHaveAttribute('transform', /translate/);
      await expect(preview.nth(i)).toHaveAttribute('data-highlighted', 'true');
      await expect(active).toHaveCount(1);
    }
    await rows.last().evaluate(row => Promise.all(row.getAnimations({ subtree: true }).map(a => a.finished)));
    await page.screenshot({ path: test.info().outputPath('editor-hover.png') });
    await preview.first().hover();
    await expect(rows.first()).toHaveAttribute('data-highlighted', 'true');
    await expect(preview.first().locator('.studio-avatar')).not.toHaveCSS('transform', 'none');
    await page.mouse.move(0, 0);
    await expect(active).toHaveCount(0);
    await page.keyboard.press('Tab');
    await rows.first().focus();
    await expect(preview.first()).toHaveAttribute('data-highlighted', 'true');
    await page.keyboard.press('Tab');
    await expect(preview.nth(1)).toHaveAttribute('data-highlighted', 'true');
    await rows.last().click();
    const editor = page.locator('.draft-member[open] .draft-avatar');
    await editor.hover();
    await expect(editor.locator('.studio-avatar')).not.toHaveCSS('transform', 'none');
    await editor.click();
    const choice = page.locator('.studio-avatar-choice:visible > img').first();
    await choice.hover();
    await expect(choice).not.toHaveCSS('transform', 'none');
    await page.keyboard.press('Escape');
    await expect(choice).toBeHidden();
    await rows.last().click();
    await page.getByRole('button', { name: '添加成员', exact: true }).click();
    const option = page.getByRole('button', { name: '选择 Git 工作流专家', exact: true });
    await option.hover();
    await expect(option.locator('.studio-avatar')).not.toHaveCSS('transform', 'none');
    await option.click();
    await expect(preview).toHaveCount(4);
    await rows.last().hover();
    await expect(preview.last()).toHaveAttribute('data-highlighted', 'true');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await rows.first().hover();
    await expect(rows.first().locator('.studio-avatar')).toHaveCSS('transform', 'none');
    await expect(rows.first().locator('.studio-eyes')).not.toHaveAttribute('transform', /translate/);
    await expect(preview.first()).toHaveAttribute('data-highlighted', 'true');
  } finally {
    await page.close();
  }
});

test('studio keeps portraits across directory, details, editor, copies and team positions', async () => {
  const page = await browser.newPage({viewport:{width:1440,height:936}});
  const errors:string[]=[];
  page.on('pageerror',error=>errors.push(error.message));
  try {
    await page.goto(server.resolvedUrls!.local[0]+'tests/browser-fixtures/custom-agents.html');
    const shots = async (name:string) => page.screenshot({animations:'disabled',path:test.info().outputPath(name+'.png')});
    const covers = page.locator('#agent-presets-cards article [data-portrait]');
    await expect(covers).toHaveCount(35);
    expect(new Set(await covers.evaluateAll(els=>els.map(el=>el.getAttribute('data-portrait')))).size).toBe(35);
    await expect(page.locator('.studio-actions button')).toHaveCount(3);
    await shots('directory');
    await page.keyboard.press('Control+k');
    await expect(page.getByRole('searchbox')).toBeFocused();
    await page.locator('[data-topic=design]').click();
    const dialog=page.getByRole('dialog');
    await expect(dialog.locator('.studio-cover [data-portrait="2"]')).toBeVisible();
    await shots('role');
    await dialog.locator('.studio-rail [data-portrait="1"]').click();
    await expect(dialog.locator('.studio-cover [data-portrait="1"]')).toBeVisible();
    await dialog.getByRole('button',{name:'编辑',exact:true}).click();
    const avatar = page.getByRole('button',{name:'选择头像',exact:true});
    await expect(avatar.locator('[data-portrait="1"]')).toBeVisible();
    await page.getByLabel('名称',{exact:true}).fill('页面实现伙伴');
    await expect(page.locator('.studio-live')).toContainText('页面实现伙伴');
    await shots('edit');
    await avatar.click();
    await expect(dialog.locator('[data-portrait="1"]').last()).toBeVisible();
    await dialog.getByRole('button',{name:'伙伴头像',exact:true}).click();
    await expect(dialog.locator('button img[src^="data:image/svg"]')).toHaveCount(39);
    await shots('picker');
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await page.getByRole('button',{name:'保存为副本',exact:true}).click();
    await expect(dialog.locator('.studio-cover img')).toHaveAttribute('src',/^data:image\/png;base64,/);
    await page.keyboard.press('Escape');
    const saved=page.getByRole('button',{name:'查看智能体 页面实现伙伴',exact:true});
    await expect(saved.locator('img')).toBeVisible();
    expect(await saved.locator('img').evaluate((img:globalThis.HTMLImageElement)=>img.naturalWidth)).toBe(128);
    await page.locator('[data-topic=debug]').click();
    const detail = page.locator('.studio-team-detail');
    await expect(dialog).toHaveCount(0);
    await expect(detail.getByRole('heading',{name:'问题排查团队'})).toBeVisible();
    await expect(detail.locator('.agent-team-member-row [data-portrait]')).toHaveCount(5);
    await detail.getByRole('button',{name:'成员列表',exact:true}).click();
    await expect(detail.locator('.agent-team-member-duty').first()).toBeVisible();
    await shots('duties');
    await page.keyboard.press('Escape');
    await expect(detail).toHaveCount(0);
    await expect(page.locator('.team-card-title [data-portrait]')).toHaveCount(4);
    const cards = page.locator('.agent-roster-card .agent-team-card-view');
    for(let i=0;i<4;i++){
      await cards.nth(i).click();
      const rows = detail.locator('.agent-team-member-row');
      await expect(rows).toHaveCount([5,5,3,6][i]);
      await expect(rows.locator('[data-portrait]')).toHaveCount([5,5,3,6][i]);
      if(i===2){
        await rows.first().click();
        await expect(detail.locator('.studio-team-info .agent-team-identity [data-portrait="2"]')).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(rows.first()).toBeFocused();
      }
      await page.keyboard.press('Escape');
      await expect(cards.nth(i)).toBeFocused();
      await shots('team-'+i);
    }
    await expect(page.getByTestId('location')).toHaveAttribute('data-choice','null');
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

test('team positions distinguish presets with a shared emoji and repeated uses of one role', async () => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 936 } });
  try {
    await page.goto(server.resolvedUrls!.local[0] + 'tests/browser-fixtures/custom-agents.html');
    await page.getByRole('button', { name: '智能体团队', exact: true }).click();
    await page.getByRole('button', { name: '查看团队 界面优化团队', exact: true }).click();
    await page.locator('.studio-team-detail').getByRole('button', { name: '自定义', exact: true }).click();
    const roster = page.locator('.studio-live-team');
    await expect(roster.locator('[data-portrait="1"]')).toHaveCount(1);
    const add = async (role: string) => {
      await page.getByRole('button', { name: '添加成员', exact: true }).click();
      await page.getByRole('dialog').getByRole('button', { name: '选择 ' + role, exact: true }).click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
    };
    await add('Git 工作流专家');
    await expect(roster.locator('[data-portrait="16"]')).toHaveCount(1);
    await add('前端开发工程师');
    await add('前端开发工程师');
    await expect(roster.locator('[data-portrait="1"]')).toHaveCount(1);
    const variants = roster.locator('img[src^="data:image/png"]');
    await expect(variants).toHaveCount(2);
    expect(await variants.first().getAttribute('src')).not.toEqual(await variants.last().getAttribute('src'));
    await page.screenshot({ animations: 'disabled', path: test.info().outputPath('repeated-members.png') });
  } finally {
    await page.close();
  }
});
