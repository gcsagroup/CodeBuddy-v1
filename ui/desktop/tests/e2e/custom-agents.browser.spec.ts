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
  await page.getByRole('button', { name: '新建智能体' }).click();
  await expect(page.getByRole('button', { name: '文字创建', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: '手动配置', exact: true }).click();
}

test('capability editor identifies toolbox data and keeps controls visible without nested lists', async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  try {
    await page.goto(server.resolvedUrls!.local[0] + 'tests/browser-fixtures/custom-agents.html');
    await openManualAgentEditor(page);
    await page.locator('summary').filter({ hasText: /^技能/ }).click();
    await expect(page.getByRole('checkbox')).toHaveCount(0);
    await page.getByRole('combobox', { name: '技能范围', exact: true }).selectOption('selected');
    await expect(page.getByRole('checkbox', { name: 'writing', exact: true })).toBeDisabled();
    await page.getByRole('checkbox', { name: 'research', exact: true }).check();
    await page.getByRole('button', { name: '下一页' }).click();
    await expect(page.getByRole('checkbox', { name: 'research', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: '上一页' }).click();
    await expect(page.getByRole('checkbox', { name: 'research', exact: true })).toBeChecked();
    await page.locator('summary').filter({ hasText: /^MCP 服务/ }).click();
    await page.getByRole('combobox', { name: 'MCP 服务范围', exact: true }).selectOption('selected');
    await expect(page.getByText('已配置 · 未检查连接', { exact: true })).toBeVisible();
    await expect(page.getByRole('checkbox', { name: 'disabled-server', exact: true })).toBeDisabled();
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.getByRole('checkbox', { name: 'knowledge', exact: true }).scrollIntoViewIfNeeded();
      await expect(page.getByRole('button', { name: '保存', exact: true })).toBeInViewport();
      await expect(page.locator('.agent-configuration-header')).toBeInViewport({ ratio: 1 });
      await expect(page.getByRole('heading', { name: '创建智能体', exact: true })).toBeInViewport({ ratio: 1 });
      const header = await page.locator('.agent-configuration-header').boundingBox();
      const dialog = await page.getByRole('dialog').boundingBox();
      expect(header!.y).toBeGreaterThanOrEqual(dialog!.y);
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
    await page.setViewportSize({width:375,height:812});
    await expect(page.getByRole('textbox')).toBeVisible();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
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

test('team library asks for collaboration beside the use action and explains costs', async () => {
  const page = await browser.newPage({viewport:{width:1280,height:900}});
  try {
    await page.goto(server.resolvedUrls!.local[0]+'tests/browser-fixtures/custom-agents.html',{waitUntil:'domcontentloaded'});
    await page.getByRole('button',{name:'智能体团队',exact:true}).click();
    const picker=page.getByRole('group',{name:'协作测试团队 的使用方式'});
    await expect(picker.getByRole('radio',{name:'负责人委派'})).toBeChecked();
    await expect(page.getByText(/负责人按需分工并汇总/)).toBeVisible();
    await picker.getByText('团队协作', {exact:true}).click();
    await expect(page.getByText(/可能增加时间与 Token 用量/)).toBeVisible();
    await expect(page.getByRole('button',{name:'选用团队 协作测试团队'})).toBeVisible();
    await page.screenshot({path:test.info().outputPath('team-library-mode.png')});
    await picker.getByText('负责人委派', {exact:true}).click();
    await expect(picker.getByRole('radio',{name:'负责人委派'})).toBeChecked();
  } finally {await page.close();}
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
    await page.locator('summary').filter({ hasText: /^头像$/ }).click();
    const avatars = page.getByRole('group', { name: '头像', exact: true });
    await expect(avatars.getByRole('button').first()).toHaveAccessibleName('头像 应用 Logo');
    await expect(avatars.getByRole('button').first()).toHaveAttribute('aria-pressed', 'true');
    await expect(avatars.getByRole('button').last()).toHaveAccessibleName('上传头像');
    await expect(avatars.getByRole('button', { name: '头像 🦉', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: /更多头像/ }).click();
    await avatars.getByRole('button', { name: '头像 🦉', exact: true }).click();
    await page.getByRole('button', { name: '收起头像' }).click();
    await expect(avatars.getByRole('button', { name: '头像 🦉', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(avatars.getByRole('button', { name: '头像 🐼', exact: true })).toHaveCount(0);
    await expect(avatars.getByRole('button').last()).toHaveText('上传头像');
    await page.getByLabel('头像图片文件').setInputFiles(resolve('src/images/mark.png'));
    await expect(page.getByRole('button', { name: '头像 自定义图片' })).toHaveAttribute('aria-pressed', 'true');
    await page.getByLabel('名称', { exact: true }).fill('研究伙伴');
    await expect(page.getByLabel('模型', { exact: true })).toHaveCount(0);
    await page.getByLabel('人设提示词').fill('你是一位严谨而友善的研究伙伴。先核对证据，再清晰解释；对无法确认的信息明确说明。');
    await expect(page.getByLabel('能力配置')).toHaveCount(0);
    await expect(page.getByText('语音 · 暂未开放')).toHaveCount(0);
    await page.locator('summary').filter({ hasText: /^技能/ }).click();
    await page.locator('summary').filter({ hasText: /^内置配套技能$/ }).click();
    await page.getByRole('searchbox').fill('界面设计');
    await page.getByRole('checkbox', { name: '界面设计', exact: true }).check();
    await page.screenshot({ path: test.info().outputPath('custom-agents-editor.png'), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: test.info().outputPath('custom-agents-narrow.png') });
    await page.getByRole('button', { name: '保存', exact: true }).click();
    await expect(page.getByRole('heading', { name: '研究伙伴' })).toBeVisible();
    await page.setViewportSize({ width: 1280, height: 1000 });
    await page.screenshot({ path: test.info().outputPath('custom-agents-list.png') });
    await page.getByRole('button', { name: '查看智能体 研究伙伴', exact: true }).click();
    await page.getByRole('button', { name: '自定义', exact: true }).click();
    await page.locator('summary').filter({ hasText: /^技能/ }).click();
    await page.locator('summary').filter({ hasText: /^内置配套技能$/ }).click();
    await page.locator('summary').filter({ hasText: /^头像$/ }).click();
    await expect(page.getByRole('button', { name: '头像 自定义图片' })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('searchbox').fill('界面设计');
    await expect(page.getByRole('checkbox', { name: '界面设计', exact: true })).toBeChecked();
    await expect(page.getByRole('group', { name: /可用工具/ })).toHaveCount(0);
    await page.getByRole('button', { name: '取消', exact: true }).click();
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
    await expect(page.getByRole('button', { name: /^立即使用 / })).toHaveCount(9);
    await page.screenshot({ path: test.info().outputPath('agent-presets-desktop.png'), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: test.info().outputPath('agent-presets-narrow.png') });
    await page.getByRole('button', { name: '查看智能体 高级开发工程师', exact: true }).click();
    await page.getByRole('button', { name: '自定义', exact: true }).click();
    await page.locator('summary').filter({ hasText: /^技能/ }).click();
    await page.locator('summary').filter({ hasText: /^内置配套技能$/ }).click();
    await expect(page.getByLabel('名称', { exact: true })).toHaveValue('高级开发工程师');
    await expect(page.getByLabel('模型', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('checkbox', { name: /排查与修复/ })).toBeChecked();
    await expect(page.getByRole('checkbox', { name: /代码审查/ })).toBeChecked();
    await page.getByLabel('名称', { exact: true }).fill('我的开发助手');
    await page.getByRole('button', { name: '保存', exact: true }).click();
    await page.setViewportSize({ width: 1280, height: 1560 });
    const builtinCard = page.getByRole('article').filter({ has: page.getByRole('heading', { name: '高级开发工程师', exact: true }) });
    const customCard = page.getByRole('article').filter({ has: page.getByRole('heading', { name: '我的开发助手', exact: true }) });
    const dimensions = await Promise.all([builtinCard.boundingBox(), customCard.boundingBox()]);
    expect(dimensions[0]!.height).toBe(dimensions[1]!.height);
    expect(dimensions[0]!.width).toBe(dimensions[1]!.width);
    await page.screenshot({ path: test.info().outputPath('unified-agent-cards.png'), fullPage: true });
    await page.goto(server.resolvedUrls!.local[0] + 'tests/browser-fixtures/custom-agents.html?dark');
    await page.setViewportSize({ width: 1280, height: 1000 });
    await expect(page.getByRole('button', { name: /^立即使用 / })).toHaveCount(9);
    await page.screenshot({ path: test.info().outputPath('agent-presets-dark.png'), fullPage: true });
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
