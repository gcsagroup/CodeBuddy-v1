import { expect, test } from './fixtures';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

// Include the cold Harness / Electron startup in the existing four-minute test budget.
test.describe.configure({ timeout: 240_000 });

test('agent library saves tags durably without adopting edits until explicit use', async ({ appPage, isolatedProfileRoot }, testInfo) => {
  const receipt = JSON.parse(await readFile(join(isolatedProfileRoot, '.CodeBuddy/logs/preview/launch.json'), 'utf8'));
  expect(resolve(receipt.repoRoot)).toBe(resolve('../..'));
  expect(receipt.runtimeIdentity.restartRequired).toBe(false);
  expect(receipt.runtimeIdentity.sourceHash).toBe(receipt.runtimeIdentity.currentHash);
  await testInfo.attach('source-identity', {
    body: JSON.stringify({ repoRoot: receipt.repoRoot, runtimeIdentity: receipt.runtimeIdentity }, null, 2),
    contentType: 'application/json',
  });
  // The fixture saves the local provider after the first renderer has read its defaults.
  await appPage.goto(appPage.url().split('#')[0] + '#/codepro');
  await appPage.reload();
  await expect(appPage.getByTestId('chat-input')).toBeVisible();
  await appPage.getByRole('button', { name: '智能体与团队', exact: true }).click();
  const settings = appPage.getByRole('button', { name: '设置', exact: true }).first();
  await expect(settings).toBeVisible();
  await expect(settings.locator('..').getByRole('button')).toHaveCount(1);
  await expect(settings.locator('.bg-red-500')).toHaveCount(0);
  await appPage.screenshot({ path: testInfo.outputPath('no-update.png') });
  await appPage.getByRole('button', { name: '查看智能体 前端开发工程师', exact: true }).click();
  await appPage.getByRole('button', { name: '编辑', exact: true }).click();
  await expect(appPage.locator('.draft-avatar [data-portrait="1"]')).toBeVisible();
  await appPage.getByLabel('名称', { exact: true }).fill('集成验收助手');
  await appPage.getByLabel('人设提示词').fill('依据项目证据回答，明确区分事实与推测。');
  const tags = appPage.getByRole('combobox', { name: '标签', exact: true });
  await tags.fill('集成验收');
  await tags.press('Enter');
  await appPage.getByRole('button', { name: '保存', exact: true }).click();
  await expect(appPage.getByRole('dialog').getByRole('heading', { name: '集成验收助手', exact: true })).toBeVisible();
  await expect(appPage).toHaveURL(/custom-agents/);
  await appPage.keyboard.press('Escape');
  await expect(appPage.getByRole('dialog')).toHaveCount(0);
  await expect(appPage.getByRole('button', { name: '查看智能体 集成验收助手', exact: true })).toBeVisible();
  await appPage.reload();
  await expect(appPage.getByRole('heading', { name: '集成验收助手', exact: true })).toBeVisible();
  const restoredAvatar = appPage.getByRole('button', { name:'查看智能体 集成验收助手', exact:true }).locator('img');
  await expect(restoredAvatar).toHaveAttribute('src', /^data:image\/png;base64,/);
  const copyPNG = await restoredAvatar.getAttribute('src');
  await appPage.getByRole('button', { name: '查看智能体 集成验收助手', exact: true }).click();
  await expect(appPage.getByRole('dialog').getByText('集成验收', { exact: true }).filter({ visible: true })).toBeVisible();
  await appPage.screenshot({ path: testInfo.outputPath('saved-agent-details.png') });
  await appPage.getByRole('button', { name: '编辑', exact: true }).click();
  await appPage.getByLabel('名称', { exact: true }).fill('未保存的名称');
  await appPage.getByRole('button', { name: '取消', exact: true }).click();
  await appPage.getByRole('button', { name: '放弃修改', exact: true }).click();
  await expect(appPage.getByRole('dialog').getByRole('heading', { name: '集成验收助手', exact: true })).toBeVisible();
  await appPage.keyboard.press('Escape');
  await appPage.goto(appPage.url().split('#')[0] + '#/codepro/custom-agents');
  await appPage.getByRole('button', { name: '立即使用 集成验收助手', exact: true }).click();
  await expect(appPage).toHaveURL(/#\/codepro$/);
  await expect(appPage.getByLabel('自定义智能体', { exact: true })).toContainText('集成验收助手');
  await expect(appPage.locator('.codepro-selected-agent-avatar img')).toHaveAttribute('src', copyPNG!);
  await appPage.screenshot({ path: testInfo.outputPath('adopted-agent-composer.png') });

  await appPage.getByRole('button', { name: '智能体与团队', exact: true }).click();
  await appPage.getByRole('button', { name: '智能体团队', exact: true }).click();
  const teamDetail = appPage.locator('.studio-team-detail');
  const cards = appPage.locator('.agent-roster-card');
  await expect(cards).toHaveCount(4);
  await expect(teamDetail).toHaveCount(0);
  await appPage.screenshot({animations:'disabled',path:testInfo.outputPath('directory-four.png')});
  const uiCard = appPage.getByRole('button', { name: '查看团队 界面优化团队', exact: true });
  await uiCard.click();
  await expect(teamDetail.locator('.agent-team-member-row')).toHaveCount(3);
  await expect(appPage.getByRole('dialog')).toHaveCount(0);
  await expect(cards).toHaveCount(0);
  await expect(teamDetail.getByRole('button', { name: '选用团队', exact: true })).toBeEnabled();
  expect(await teamDetail.locator('.studio-roster,.agent-team-detail-body')
    .evaluateAll(areas => areas.every(el => el.scrollHeight <= el.clientHeight + 1))).toBe(true);
  await appPage.screenshot({animations:'disabled',path:testInfo.outputPath('team-detail.png')});
  await teamDetail.getByRole('button', {name:'上一个团队'}).click();
  await expect(teamDetail.getByRole('heading', {name:'问题排查团队'})).toBeFocused();
  await appPage.keyboard.press('ArrowRight');
  await expect(teamDetail.getByRole('heading', {name:'界面优化团队'})).toBeFocused();
  await appPage.keyboard.press('Escape');
  await expect(uiCard).toBeFocused();
  await expect(teamDetail).toHaveCount(0);
  await appPage.getByRole('button',{name:'查看团队 问题排查团队', exact:true}).click();
  await expect(teamDetail.locator('.agent-team-member-row [data-portrait]')).toHaveCount(5);
  await teamDetail.getByRole('button',{name:'自定义',exact:true}).click();
  await expect(appPage.locator('.studio-live-team [data-portrait]')).toHaveCount(5);
  await appPage.emulateMedia({ reducedMotion: 'no-preference' });
  const cover = appPage.locator('.studio-live canvas.studio-wave');
  await expect(cover).toBeInViewport();
  await expect(appPage.locator('.studio-cover button')).toHaveCount(0);
  await appPage.getByRole('textbox',{name:'团队名称',exact:true}).fill('排查副本验收');
  const member = appPage.locator('.draft-member > summary').nth(1);
  await member.hover();
  await expect(member.locator('.studio-avatar')).not.toHaveCSS('transform', 'none');
  await expect(appPage.locator('.studio-live-team li').nth(1)).toHaveAttribute('data-highlighted', 'true');
  await appPage.screenshot({path:testInfo.outputPath('team-editor.png')});
  await appPage.getByRole('button',{name:'保存',exact:true}).click();
  await expect(teamDetail.getByRole('heading',{name:'排查副本验收'})).toBeVisible();
  await appPage.reload();
  await appPage.getByRole('button',{name:'智能体团队',exact:true}).click();
  await expect(cards).toHaveCount(5);
  await expect(teamDetail).toHaveCount(0);
  await appPage.screenshot({animations:'disabled',path:testInfo.outputPath('directory-five.png')});
  await appPage.getByRole('button',{name:'查看团队 排查副本验收',exact:true}).click();
  await expect(teamDetail.locator('.agent-team-identity img')).toHaveAttribute('src',/^data:image\/png;base64,/);
  await expect(teamDetail.locator('.agent-team-member-row img')).toHaveCount(4);
  await expect(teamDetail.locator('.agent-team-member-row [data-portrait]')).toHaveCount(1);
  await appPage.screenshot({animations:'disabled',path:testInfo.outputPath('saved-team.png')});
  const teamPNG = await teamDetail.locator('.agent-team-identity img').getAttribute('src');
  await teamDetail.getByRole('button', { name: '选用团队', exact: true }).click();
  const selected = appPage.getByLabel('自定义智能体', { exact: true });
  await expect(selected).toContainText('排查副本验收');
  await expect(selected.locator('.codepro-selected-agent-avatar img')).toHaveAttribute('src', teamPNG!);
  await appPage.screenshot({ animations: 'disabled', path: testInfo.outputPath('adopted-team.png') });

  const openTeams = async () => {
    await appPage.getByRole('button', { name: '智能体与团队', exact: true }).click();
    await appPage.getByRole('button', { name: '智能体团队', exact: true }).click();
  };
  await openTeams();
  await appPage.getByRole('button', { name: '查看团队 问题排查团队', exact: true }).click();
  await teamDetail.getByRole('button', { name: '查看成员 排查负责人', exact: true }).click();
  await expect(teamDetail.locator('.studio-team-info .agent-team-identity [data-portrait="15"]')).toBeVisible();
  await teamDetail.getByRole('button', { name: '排查负责人 的更多操作', exact: true }).click();
  await appPage.getByRole('menuitem', { name: '单独使用', exact: true }).click();
  await expect(selected).toContainText('排查负责人');
  await expect(selected.locator('[data-portrait="15"]')).toBeVisible();
  await appPage.screenshot({ animations: 'disabled', path: testInfo.outputPath('adopted-member.png') });

  await openTeams();
  await appPage.getByRole('button', { name: '创建团队', exact: true }).click();
  await expect(appPage.getByTestId('chat-input')).toHaveValue('');
  await appPage.getByRole('button', { name: '试试示例', exact: true }).click();
  await expect(appPage.getByTestId('chat-input')).toHaveValue('帮书店办一场周末读书会，从选书到现场安排都要管。');
  await expect(appPage.getByRole('button', { name: '发送', exact: true })).toBeEnabled();
  await appPage.screenshot({ path: testInfo.outputPath('unsent-team-draft.png') });
});

test('same-name team members retain their sources and raw names after saving and reloading', async ({
  appPage: page, isolatedProfileRoot,
}, info) => {
  const home = join(isolatedProfileRoot, '.CodeBuddy');
  const launch = JSON.parse(await readFile(join(home, 'logs/preview/launch.json'), 'utf8'));
  expect(resolve(launch.repoRoot)).toBe(resolve('../..'));
  expect(launch.runtimeIdentity.restartRequired).toBe(false);
  expect(launch.runtimeIdentity.sourceHash).toBe(launch.runtimeIdentity.currentHash);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const role = '高级开发工程师';
  const team = '同名成员验收';
  await page.goto(page.url().split('#')[0] + '#/codepro');
  await page.reload();
  await expect(page.getByTestId('chat-input')).toBeVisible();
  await button('智能体与团队').click();
  await button('查看智能体 ' + role).click();
  const saveName = async (name: string) => {
    await button('编辑').click();
    await page.getByLabel('名称', { exact: true }).fill(name);
    await button('保存').click();
  };
  await saveName('验收用个人副本');
  await expect(page.getByRole('dialog').getByRole('heading', { name: '验收用个人副本', exact: true })).toBeVisible();
  await saveName(role);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(button(`查看智能体 ${role} · 我的`)).toBeVisible();
  await expect(button(`查看智能体 ${role} · 默认`)).toBeVisible();
  await button('智能体团队').click();
  await button('查看团队 版本验收团队').click();
  await button('自定义').click();
  await page.getByLabel('团队名称', { exact: true }).fill(team);
  const expected = [role + ' · 默认', role + ' 2 · 我的'];
  for (const [index, source] of ['默认', '我的'].entries()) {
    await button('添加成员').click();
    await page.getByRole('dialog').getByRole('searchbox').fill(role);
    await button(`选择 ${role} · ${source}`).click();
    await expect(page.locator('.draft-member > summary').last()).toContainText(expected[index]);
    await expect(page.locator('.studio-live-team li').last()).toContainText(expected[index]);
    await expect(page.getByText(`来源智能体 ${role} · ${source}`, { exact: true })).toBeVisible();
  }
  await page.screenshot({ path: info.outputPath('member-sources.png'), animations: 'disabled' });
  await button('保存').click();
  await expect(page.getByRole('heading', { name: team, exact: true })).toBeVisible();
  await page.reload();
  await button('智能体团队').click();
  await button('查看团队 ' + team).click();
  for (const name of expected) await expect(button('查看成员 ' + name)).toBeVisible();
  await page.screenshot({ path: info.outputPath('saved-member-sources.png'), animations: 'disabled' });
  const state = JSON.parse(await readFile(join(home, 'backend/state.json'), 'utf8'));
  const saved = state.agentTeams.find((item: { name: string }) => item.name === team);
  const [builtin, personal] = saved.members.slice(-2);
  expect(builtin.profile.id).not.toBe(personal.profile.id);
  expect(personal.profile.id).toBe(state.agentProfiles.find((p: { name: string }) => p.name === role).id);
  expect(builtin.profile.name).toBe(role);
  expect(personal.profile.name).toBe(role);
  expect(personal.overrides.name).toBe(role + ' 2');
});

test('a categorized template drafts an example, sends it and keeps the adopted role on reload', async ({
  appPage: page, isolatedProfileRoot,
}, info) => {
  const home = join(isolatedProfileRoot, '.CodeBuddy');
  const launch = JSON.parse(await readFile(join(home, 'logs/preview/launch.json'), 'utf8'));
  expect(resolve(launch.repoRoot)).toBe(resolve('../..'));
  expect(launch.runtimeIdentity.restartRequired).toBe(false);
  expect(launch.runtimeIdentity.sourceHash).toBe(launch.runtimeIdentity.currentHash);
  const state = async () => JSON.parse(await readFile(join(home, 'backend/state.json'), 'utf8'));
  // The fresh window reads provider settings before the fixture saves the local model.
  await page.goto(page.url().split('#')[0] + '#/codepro');
  await page.reload();
  await expect(page.getByTestId('chat-input')).toBeVisible();
  const initial = await state();
  await page.getByRole('button', { name: '智能体与团队', exact: true }).click();
  await expect(page.locator('#agent-presets-cards article')).toHaveCount(35);
  await expect(page.locator('#agent-presets-cards article [data-portrait]')).toHaveCount(35);
  await expect(page.locator('.studio-actions button')).toHaveCount(3);
  await page.screenshot({ animations:'disabled', path: info.outputPath('agent-library.png') });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const designer = page.locator('#agent-presets-cards .agent-person-card').first();
  await designer.hover();
  await expect(designer.locator('.agent-team-card-avatar > *')).not.toHaveCSS('transform', 'none');
  const development = page.getByRole('button', { name: '软件开发', exact: true });
  const categoryY = () => development.evaluate(el => el.getBoundingClientRect().top);
  const position = await categoryY();
  await development.click();
  await expect(page.locator('#agent-presets-cards article')).toHaveCount(8);
  await expect(page.locator('.studio-actions button:visible')).toHaveCount(3);
  expect(await categoryY()).toBeCloseTo(position, 0);
  await page.screenshot({ animations:'disabled', path: info.outputPath('software-development.png') });
  await page.getByRole('button', { name: '办公数据', exact: true }).click();
  expect(await categoryY()).toBeCloseTo(position, 0);
  await expect(page.locator('#agent-presets-cards article')).toHaveCount(7);
  await page.getByRole('searchbox').fill('决议');
  await page.getByRole('button', { name: '查看智能体 会议纪要助手', exact: true }).click();
  const example = '把这份会议记录整理成决议和带负责人的待办清单。';
  await expect(page.getByRole('dialog').getByText(example, { exact: true })).toBeVisible();
  const dialog = page.getByRole('dialog');
  const wave = dialog.locator('canvas.studio-wave');
  await expect(dialog).toHaveCSS('opacity', '1');
  await expect(dialog.locator('.studio-cover button')).toHaveCount(0);
  const rightGap = await wave.evaluate(el => {
    const edge = el.closest('form')!.getBoundingClientRect().right;
    return edge - el.getBoundingClientRect().right;
  });
  expect(Math.abs(rightGap)).toBeLessThanOrEqual(1);
  const frame = () => wave.evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL());
  const firstFrame = await frame();
  await expect.poll(async () => (await frame()) !== firstFrame).toBe(true);
  await page.screenshot({ path: info.outputPath('meeting-notes-preview.png') });
  await page.getByRole('dialog').getByText(example, { exact: true }).click();
  const input = page.getByTestId('chat-input');
  await expect(input).toHaveValue(example);
  await expect(page.getByLabel('自定义智能体', { exact: true })).toContainText('会议纪要助手');
  expect((await state()).sessions).toHaveLength(initial.sessions.length);
  await input.fill(example + '会上决定由小陈在周五前提交样稿。');
  await input.press('Enter');
  await expect(page.locator('[data-chat-turn-id]').last().getByText('CodePro 本地确定性模型已完成请求。', { exact: true })).toBeVisible({ timeout: 70_000 });
  const saved = await state();
  expect(saved.agentProfiles ?? []).toEqual(initial.agentProfiles ?? []);
  const session = saved.sessions.find((s: { agentInputs?: Record<string, string> }) => Object.keys(s.agentInputs ?? {}).length);
  const key = Object.values(session.agentInputs)[0] as string;
  const adopted = session.agentSelection.configurations[key];
  expect(adopted.profile.name).toBe('会议纪要助手');
  expect(adopted.catalog.profiles).toHaveLength(35);
  await page.reload();
  await expect(page.getByLabel('自定义智能体', { exact: true })).toContainText('会议纪要助手');
  await expect(page.locator('.codepro-selected-agent-avatar [data-portrait="24"]')).toBeVisible();
  await info.attach('role-adoption', {
    body: JSON.stringify({ runtime: launch.runtimeIdentity, role: adopted.profile.name, id: adopted.profile.id,
      count: adopted.catalog.profiles.length, model: session.modelId }, null, 2),
    contentType: 'application/json',
  });
  await page.screenshot({ path: info.outputPath('adopted-meeting-notes.png') });
});
