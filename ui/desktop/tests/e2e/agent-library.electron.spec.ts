import { expect, test } from './fixtures';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

test('agent library saves tags durably without adopting edits until explicit use', async ({ appPage, isolatedProfileRoot }, testInfo) => {
  test.setTimeout(240_000);
  const receipt = JSON.parse(await readFile(join(isolatedProfileRoot, '.CodeBuddy/logs/preview/launch.json'), 'utf8'));
  expect(resolve(receipt.repoRoot)).toBe(resolve('../..'));
  expect(receipt.runtimeIdentity.restartRequired).toBe(false);
  expect(receipt.runtimeIdentity.sourceHash).toBe(receipt.runtimeIdentity.currentHash);
  await testInfo.attach('source-identity', {
    body: JSON.stringify({ repoRoot: receipt.repoRoot, runtimeIdentity: receipt.runtimeIdentity }, null, 2),
    contentType: 'application/json',
  });
  await appPage.goto(appPage.url().split('#')[0] + '#/codepro/custom-agents');
  await appPage.getByRole('button', { name: '新建智能体', exact: true }).click();
  await appPage.getByLabel('名称', { exact: true }).fill('集成验收助手');
  await appPage.getByLabel('人设提示词').fill('依据项目证据回答，明确区分事实与推测。');
  const tags = appPage.getByRole('combobox', { name: '标签', exact: true });
  await tags.fill('集成验收');
  await tags.press('Enter');
  await appPage.getByRole('button', { name: '保存', exact: true }).click();
  await expect(appPage.getByRole('heading', { name: '集成验收助手', exact: true })).toBeVisible();
  await expect(appPage).toHaveURL(/custom-agents/);
  await appPage.reload();
  await expect(appPage.getByRole('heading', { name: '集成验收助手', exact: true })).toBeVisible();
  await appPage.getByRole('button', { name: '查看智能体 集成验收助手', exact: true }).click();
  await expect(appPage.getByRole('dialog').getByText('集成验收', { exact: true }).filter({ visible: true })).toBeVisible();
  await appPage.screenshot({ path: testInfo.outputPath('saved-agent-details.png') });
  await appPage.getByRole('button', { name: '自定义', exact: true }).click();
  await appPage.getByLabel('名称', { exact: true }).fill('未保存的名称');
  await appPage.getByRole('button', { name: '取消', exact: true }).click();
  await expect(appPage.getByRole('heading', { name: '集成验收助手', exact: true }).last()).toBeVisible();
  await appPage.goto(appPage.url().split('#')[0] + '#/codepro/custom-agents');
  await appPage.getByRole('button', { name: '立即使用 集成验收助手', exact: true }).click();
  await expect(appPage).toHaveURL(/#\/codepro$/);
  await expect(appPage.getByLabel('自定义智能体', { exact: true })).toContainText('集成验收助手');
  await appPage.screenshot({ path: testInfo.outputPath('adopted-agent-composer.png') });
});
