import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import CapabilityImportSettings from './CapabilityImportSettings';
import { t } from './models/mediaServices';
const request = vi.hoisted(() => vi.fn());
vi.mock('../../acp/acpConnection', () => ({
  getAcpControlClient: async () => ({ extMethod: request }),
}));
const scan = {
  token: 'scan',
  locations: [{ source: 'codex', path: 'C:/fixture', status: 'scanned' }],
  items: [
    {
      id: 'skill',
      kind: 'skill',
      name: 'my-skill',
      source: 'codex',
      path: 'C:/fixture/SKILL.md',
      status: 'ready',
    },
    {
      id: 'mcp',
      kind: 'mcp',
      name: 'my-tools',
      source: 'claude',
      path: 'C:/fixture/.claude.json',
      status: 'ready',
    },
    {
      id: 'bad',
      kind: 'mcp',
      name: 'unsupported',
      source: 'claude',
      path: 'C:/fixture/.claude.json',
      status: 'unsupported',
    },
  ],
};
beforeEach(() => request.mockReset());
afterEach(cleanup);
it('only scans on request, separates unsupported items, and imports a selected shared skill', async () => {
  const manage = vi.fn();
  render(<CapabilityImportSettings onManage={manage} />);
  expect(request).not.toHaveBeenCalled();
  request.mockResolvedValueOnce(scan);
  fireEvent.click(screen.getByText(t('Scan this computer', '扫描这台电脑', '掃描這台電腦')));
  await screen.findByText('my-skill');
  fireEvent.click(
    screen.getByText(
      t('Choose items and import mode', '选择具体内容与导入方式', '選取個別內容與匯入方式')
    )
  );
  expect(screen.getAllByRole('checkbox')[2]).toBeDisabled();
  fireEvent.change(screen.getByLabelText(t('Skill import mode', '技能导入方式', '技能匯入方式')), {
    target: { value: 'share' },
  });
  fireEvent.click(screen.getAllByRole('checkbox')[0]);
  request.mockResolvedValueOnce({ results: [{ id: 'skill', status: 'imported' }] });
  fireEvent.click(screen.getByRole('button', { name: /\(1\)/ }));
  await waitFor(() =>
    expect(request).toHaveBeenLastCalledWith('_codebuddy/capabilities/import', {
      token: 'scan',
      items: [{ id: 'skill', mode: 'share' }],
    })
  );
  await waitFor(() => expect(screen.getAllByRole('checkbox')[0]).toBeDisabled());
  expect(screen.getAllByRole('checkbox')[1]).toBeEnabled();
  fireEvent.click(screen.getByText(t('Manage MCP tools', '管理 MCP 工具', '管理 MCP 工具')));
  expect(manage).toHaveBeenCalledWith('extensions');
});
it('retains failed selections for retry and sends explicit source directory settings', async () => {
  render(<CapabilityImportSettings onManage={vi.fn()} />);
  fireEvent.change(screen.getByLabelText('Codex Home'), { target: { value: 'D:/codex' } });
  fireEvent.change(screen.getByLabelText('Claude Code Home'), { target: { value: 'D:/claude' } });
  request.mockResolvedValueOnce(scan);
  fireEvent.click(screen.getByText(t('Scan this computer', '扫描这台电脑', '掃描這台電腦')));
  await screen.findByText('my-skill');
  fireEvent.click(
    screen.getByText(
      t('Choose items and import mode', '选择具体内容与导入方式', '選取個別內容與匯入方式')
    )
  );
  expect(request).toHaveBeenLastCalledWith(
    '_codebuddy/capabilities/scan',
    expect.objectContaining({ codexHome: 'D:/codex', claudeHome: 'D:/claude' })
  );
  fireEvent.click(screen.getAllByRole('checkbox')[0]);
  request.mockResolvedValueOnce({
    results: [{ id: 'skill', status: 'failed', detail: 'Source changed' }],
  });
  fireEvent.click(screen.getByRole('button', { name: /\(1\)/ }));
  fireEvent.click(
    await screen.findByText(t('View import results', '查看导入结果', '查看匯入結果'))
  );
  await screen.findByText(/Source changed/);
  expect(screen.getAllByRole('checkbox')[0]).toBeChecked();
  expect(screen.getByRole('button', { name: /\(1\)/ })).toBeEnabled();
});

it('category switches select only eligible items and scan tabs separate unavailable items', async () => {
  render(<CapabilityImportSettings onManage={vi.fn()} />);
  request.mockResolvedValueOnce(scan);
  fireEvent.click(screen.getByText(t('Scan this computer', '扫描这台电脑', '掃描這台電腦')));
  const skills = await screen.findByRole('switch', {
    name: t('Select all skills', '选择全部技能', '選取全部技能'),
  });
  await waitFor(() => expect(skills).toBeEnabled());
  fireEvent.click(skills);
  fireEvent.click(
    screen.getByRole('switch', { name: t('Select all tools', '选择全部工具', '選取全部工具') })
  );
  expect(screen.getByRole('button', { name: /\(2\)/ })).toBeEnabled();
  fireEvent.click(skills);
  request.mockResolvedValueOnce({ results: [{ id: 'mcp', status: 'imported' }] });
  fireEvent.click(screen.getByRole('button', { name: /\(1\)/ }));
  await waitFor(() =>
    expect(request).toHaveBeenLastCalledWith('_codebuddy/capabilities/import', {
      token: 'scan',
      items: [{ id: 'mcp', mode: 'copy' }],
    })
  );
  await waitFor(() =>
    expect(
      screen.queryByRole('switch', { name: t('Select all tools', '选择全部工具', '選取全部工具') })
    ).not.toBeInTheDocument()
  );
  fireEvent.click(
    screen.getByRole('tab', { name: new RegExp(t('Unavailable', '不可导入', '不可匯入')) })
  );
  expect(screen.getByRole('tabpanel')).toHaveTextContent('unsupported');
  expect(screen.getByRole('tabpanel')).not.toHaveTextContent('my-tools');
  expect(skills).toBeEnabled();
  request.mockResolvedValueOnce(scan);
  fireEvent.click(screen.getByText(t('Rescan', '重新扫描', '重新掃描')));
  await waitFor(() =>
    expect(
      screen.getByRole('switch', { name: t('Select all tools', '选择全部工具', '選取全部工具') })
    ).toBeEnabled()
  );
});
