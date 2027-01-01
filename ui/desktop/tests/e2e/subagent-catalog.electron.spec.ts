import { expect, test } from './fixtures';

test('opens the readonly subagent catalog for a session without a writable workspace', async ({
  appPage, isolatedProfileRoot,
}) => {
  test.setTimeout(180_000);
  // The isolated provider is saved after the first render.
  await appPage.reload();
  await expect(appPage.getByTestId('chat-input')).toBeVisible();
  const sessionId = await appPage.evaluate(async (cwd) => {
    const modulePath = '/src/sessions.ts';
    const { createSession } = await import(modulePath);
    const leaseModule = '/src/acp/workspaceLease.ts';
    const { acquireWorkspaceLease } = await import(leaseModule);
    const [workspace] = await window.electron.inspectCodeProWorkspace({ prompt: '', selectedWorkingDir: cwd });
    const lease = await acquireWorkspaceLease({
      requestedPath: workspace.requestedPath,
      expectedState: workspace.state,
      expectedIdentity: workspace.normalizedIdentity,
    });
    const session = await createSession(lease.workingDir, {
      workspaceLeaseId: lease.leaseId,
      workspaceBinding: 'unbound',
      workspaceMode: 'codepro',
    });
    return session.id as string;
  }, isolatedProfileRoot);
  await appPage.evaluate(id => { location.hash = '/codepro/pair?resumeSessionId=' + encodeURIComponent(id); }, sessionId);
  const panel = appPage.getByRole('complementary', { name: '工作区', exact: true });
  const tab = panel.getByRole('tab', { name: '子智能体' });
  const open = appPage.getByRole('button', { name: '打开工作区面板' });
  const readCatalog = () => appPage.evaluate(async id => {
    const path = '/src/acp/subagentCatalog.ts';
    const { readSubagentCatalog } = await import(path);
    return (await readSubagentCatalog(id)).children as { id: string }[];
  }, sessionId);

  await open.click();
  await expect(panel.getByRole('button', { name: /工作区文件/ })).toBeDisabled();
  await expect(panel.getByRole('button', { name: /终端/ })).toBeDisabled();
  expect(await readCatalog()).toEqual([]);
  await expect(tab).toHaveCount(0);
  await panel.getByRole('button', { name: '收起面板' }).click();

  // The catalog tab is conditional. Ask the local model to create a real child.
  const input = appPage.getByTestId('chat-input');
  await input.fill('请让一名助手只核对 1 + 1，不要访问文件。');
  await input.press('Enter');
  await expect.poll(readCatalog, { timeout: 60000 }).toHaveLength(1);
  const [child] = await readCatalog();
  await open.click();
  await tab.click();
  const entry = panel.locator('[data-subagent-avatar]').filter({ visible: true });
  await expect(entry).toHaveAttribute('data-subagent-avatar', child.id);
  await panel.getByRole('button', { name: '刷新子智能体' }).click();
  await expect(entry).toHaveAttribute('data-subagent-avatar', child.id);
  expect(await readCatalog()).toMatchObject([{ id: child.id }]);
  await expect(panel.getByRole('alert')).toHaveCount(0);
  await panel.screenshot({ path: test.info().outputPath('readonly-catalog.png') });
});
