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
  render(<CapabilityImportSettings />);
  const details = t('Scan details', '扫描详情', '掃描詳情');
  expect(screen.queryByText(details)).toBeNull();
  expect(
    screen.getByRole('button', { name: t('Add directory', '添加目录', '新增目錄') })
  ).toBeEnabled();
  expect(request).not.toHaveBeenCalled();
  request.mockResolvedValueOnce(scan);
  fireEvent.click(screen.getByText(t('Scan this computer', '扫描这台电脑', '掃描這台電腦')));
  await screen.findByText('my-skill');
  expect(screen.getByText(details).closest('details')).not.toHaveAttribute('open');
  expect(screen.queryByRole('button', { name: /\(0\)/ })).not.toBeInTheDocument();

  expect(screen.queryByRole('checkbox', { name: /unsupported/ })).toBeNull();
  expect(
    screen.queryByLabelText(t('Skill import mode', '技能导入方式', '技能匯入方式'))
  ).toBeNull();
  fireEvent.click(screen.getByText('my-skill'));
  fireEvent.keyDown(screen.getByLabelText(t('Skill import mode', '技能导入方式', '技能匯入方式')), {
    key: 'Enter',
  });
  fireEvent.click(
    await screen.findByRole('menuitemradio', {
      name: t('Share directory', '共享原目录', '共用原目錄'),
    })
  );
  request.mockResolvedValueOnce({ results: [{ id: 'skill', status: 'imported' }] });
  fireEvent.click(screen.getByRole('button', { name: /\(1\)/ }));
  await waitFor(() =>
    expect(request).toHaveBeenLastCalledWith('_codebuddy/capabilities/import', {
      token: 'scan',
      items: [{ id: 'skill', mode: 'share' }],
    })
  );
  await waitFor(() => expect(screen.queryByRole('checkbox', { name: /my-skill/ })).toBeNull());
  const receipt = screen.getByText(t('Import results', '导入结果', '匯入結果'));
  expect(screen.getByRole('status')).toHaveTextContent(
    t('Imported 1 skill', '已导入 1 个技能', '已匯入 1 個技能')
  );
  expect(receipt.closest('details')).not.toHaveAttribute('open');
  fireEvent.click(receipt);
  expect(screen.getByText('my-skill')).toBeVisible();
  expect(screen.queryByText(t('Imported', '已导入', '已匯入'))).toBeNull();
  expect(screen.getByRole('checkbox', { name: /my-tools/ })).toBeEnabled();
  fireEvent.click(screen.getByRole('checkbox', { name: /my-tools/ }));
  request.mockResolvedValueOnce({ results: [{ id: 'mcp', status: 'imported' }] });
  fireEvent.click(screen.getByRole('button', { name: /\(1\)/ }));
  await waitFor(() => expect(screen.queryByRole('checkbox', { name: /my-tools/ })).toBeNull());
  expect(
    screen.getByText(t('Import results', '导入结果', '匯入結果')).closest('details')
  ).not.toHaveAttribute('open');
  expect(screen.queryByText(t('Manage skills', '管理技能', '管理技能'))).not.toBeInTheDocument();
  expect(
    screen.queryByText(t('Manage MCP tools', '管理 MCP 工具', '管理 MCP 工具'))
  ).not.toBeInTheDocument();
});
it('retains failed selections for retry and sends explicit source directory settings', async () => {
  render(<CapabilityImportSettings />);
  fireEvent.change(screen.getByLabelText(t('Codex Home', 'Codex 配置目录', 'Codex 設定目錄')), { target: { value: 'D:/codex' } });
  fireEvent.change(screen.getByLabelText(t('Claude Code Home', 'Claude Code 配置目录', 'Claude Code 設定目錄')), { target: { value: 'D:/claude' } });
  request.mockResolvedValueOnce(scan);
  fireEvent.click(screen.getByText(t('Scan this computer', '扫描这台电脑', '掃描這台電腦')));
  await screen.findByText('my-skill');

  expect(request).toHaveBeenLastCalledWith(
    '_codebuddy/capabilities/scan',
    expect.objectContaining({ codexHome: 'D:/codex', claudeHome: 'D:/claude' })
  );
  fireEvent.click(screen.getAllByRole('checkbox')[0]);
  request.mockResolvedValueOnce({
    results: [{ id: 'skill', status: 'failed', detail: 'Source changed' }],
  });
  fireEvent.click(screen.getByRole('button', { name: /\(1\)/ }));
  const receipt = await screen.findByText(t('Import results', '导入结果', '匯入結果'));
  expect(receipt.closest('details')).toHaveAttribute('open');
  expect(screen.getByText(/Source changed/)).toBeVisible();
  fireEvent.click(receipt);
  expect(receipt.closest('details')).not.toHaveAttribute('open');
  expect(screen.getAllByRole('checkbox')[0]).toBeChecked();
  expect(screen.getByRole('button', { name: /\(1\)/ })).toBeEnabled();
});

it('shows selectable results immediately and keeps diagnostics collapsible', async () => {
  render(<CapabilityImportSettings />);
  request.mockResolvedValueOnce(scan);
  fireEvent.click(screen.getByText(t('Scan this computer', '扫描这台电脑', '掃描這台電腦')));
  const tool = await screen.findByRole('checkbox', { name: /my-tools/ });
  fireEvent.click(tool);
  const details = screen.getByText(t('Scan details', '扫描详情', '掃描詳情'));
  expect(details.closest('details')).not.toHaveAttribute('open');
  fireEvent.click(details);
  fireEvent.click(
    screen.getByRole('tab', { name: new RegExp(t('Unavailable', '不可导入', '不可匯入')) })
  );
  expect(screen.getByRole('tabpanel')).toHaveTextContent('unsupported');
  fireEvent.click(details);
  expect(details.closest('details')).not.toHaveAttribute('open');
  expect(tool).toBeChecked();
  request.mockResolvedValueOnce({ results: [{ id: 'mcp', status: 'imported' }] });
  fireEvent.click(screen.getByRole('button', { name: /\(1\)/ }));
  await waitFor(() =>
    expect(request).toHaveBeenLastCalledWith('_codebuddy/capabilities/import', {
      token: 'scan',
      items: [{ id: 'mcp', mode: 'copy' }],
    })
  );
  await waitFor(() => expect(tool).not.toBeInTheDocument());
  request.mockResolvedValueOnce(scan);
  fireEvent.click(screen.getByText(t('Rescan', '重新扫描', '重新掃描')));
  expect(await screen.findByRole('checkbox', { name: /my-tools/ })).not.toBeChecked();
});

it('keeps the empty scan result in place while rescanning', async () => {
  render(<CapabilityImportSettings />);
  request.mockResolvedValueOnce({ ...scan, items: [] });
  fireEvent.click(screen.getByText(t('Scan this computer', '扫描这台电脑', '掃描這台電腦')));
  const empty = await screen.findByText(
    t('No new content to import', '没有可导入的新内容', '沒有可匯入的新內容')
  );
  request.mockResolvedValueOnce(scan);
  fireEvent.click(screen.getByText(t('Rescan', '重新扫描', '重新掃描')));
  expect(empty).toBeVisible();
  expect(screen.getByRole('button', { name: t('Scanning…', '扫描中…', '掃描中…') })).toBeDisabled();
  expect(await screen.findByText('my-skill')).toBeVisible();
  expect(empty).not.toBeInTheDocument();
});

it('keeps hidden selections when selecting and clearing filtered results', async () => {
  render(<CapabilityImportSettings />);
  request.mockResolvedValueOnce(scan);
  fireEvent.click(screen.getByText(t('Scan this computer', '扫描这台电脑', '掃描這台電腦')));

  fireEvent.click(await screen.findByText('my-skill'));
  fireEvent.click(screen.getByRole('button', { name: 'MCP' }));
  fireEvent.click(screen.getByText(t('Select available results', '全选可导入项', '全選可匯入項')));
  expect(screen.getByRole('button', { name: /\(2\)/ })).toBeEnabled();
  fireEvent.click(screen.getByText(t('Deselect results', '取消当前全选', '取消目前全選')));
  fireEvent.click(screen.getByRole('button', { name: t('All', '全部', '全部') }));
  expect(screen.getByRole('checkbox', { name: /my-skill/ })).toBeChecked();
  expect(screen.getByRole('checkbox', { name: /my-tools/ })).not.toBeChecked();
});

it('hides empty actions and keeps the filter when collapsing results', async () => {
  render(<CapabilityImportSettings />);
  request.mockResolvedValueOnce({ ...scan, items: [scan.items[0], scan.items[2]] });
  fireEvent.click(screen.getByText(t('Scan this computer', '扫描这台电脑', '掃描這台電腦')));
  const summary = await screen.findByText(t('Available to import', '可导入内容', '可匯入內容'));
  fireEvent.click(screen.getByRole('button', { name: 'MCP' }));
  expect(
    screen.queryByText(t('Select available results', '全选可导入项', '全選可匯入項'))
  ).toBeNull();
  fireEvent.click(summary);
  expect(summary.closest('details')).not.toHaveAttribute('open');
  fireEvent.click(summary);
  expect(screen.getByRole('button', { name: 'MCP' })).toHaveAttribute('aria-pressed', 'true');
  expect(
    screen.getByText(
      t('No MCP connections to import', '没有可导入的 MCP 连接', '沒有可匯入的 MCP 連線')
    )
  ).toBeVisible();
});

it('summarizes a mixed import by the types actually imported', async () => {
  render(<CapabilityImportSettings />);
  request.mockResolvedValueOnce(scan);
  fireEvent.click(screen.getByText(t('Scan this computer', '扫描这台电脑', '掃描這台電腦')));
  fireEvent.click(
    await screen.findByText(t('Select available results', '全选可导入项', '全選可匯入項'))
  );
  request.mockResolvedValueOnce({
    results: [
      { id: 'mcp', status: 'imported' },
      { id: 'skill', status: 'imported' },
    ],
  });
  fireEvent.click(screen.getByRole('button', { name: /\(2\)/ }));
  await screen.findByText(t('Import results', '导入结果', '匯入結果'));
  expect(screen.getByRole('status')).toHaveTextContent(
    t(
      'Imported 1 skill and 1 MCP service',
      '已导入 1 个技能、1 个 MCP 服务',
      '已匯入 1 個技能、1 個 MCP 服務'
    )
  );
});

it('keeps import outside the scroll area until the last item is deselected', async () => {
  const footer = document.createElement('div');
  const view = render(<CapabilityImportSettings footer={footer} />);
  request.mockResolvedValueOnce(scan);
  fireEvent.click(screen.getByText(t('Scan this computer', '扫描这台电脑', '掃描這台電腦')));
  const item = await screen.findByRole('checkbox', { name: /my-skill/ });
  expect(footer).toBeEmptyDOMElement();
  fireEvent.click(item);
  expect(footer.querySelector('button')).toHaveTextContent('(1)');
  fireEvent.click(screen.getByText(t('Available to import', '可导入内容', '可匯入內容')));
  expect(footer.querySelector('button')).toBeEnabled();
  fireEvent.click(screen.getByText(t('Available to import', '可导入内容', '可匯入內容')));
  fireEvent.click(item);
  expect(footer).toBeEmptyDOMElement();
  view.unmount();
});

it('finds plugin-only and unavailable connections without selecting or importing them', async () => {
  request.mockResolvedValueOnce({ ...scan, items: [
    { ...scan.items[2], name: 'desktop-bridge', detail: 'Disabled at source; MCP executable missing or not executable' },
    { ...scan.items[2], id: 'plugin', kind: 'skill', name: 'desktop-guide', detail: 'Codex plugin skills require their host' },
  ] });
  render(<CapabilityImportSettings />);
  fireEvent.click(screen.getByText(t('Scan this computer', '扫描这台电脑', '掃描這台電腦')));
  fireEvent.change(await screen.findByRole('searchbox'), { target: { value: 'desktop' } });
  const panel = screen.getAllByText('desktop-bridge').find(el => el.closest('ul'))!.closest('ul')!;
  expect(panel).toBeVisible();
  expect(panel).toHaveTextContent(/executable|路径|路徑/);
  expect(panel).toHaveTextContent(/Codex/);
  expect(panel).toHaveTextContent('desktop-guide');
  expect(screen.queryByRole('checkbox', { name: /desktop-(bridge|guide)/ })).toBeNull();
  expect(request).toHaveBeenCalledOnce();
});

it('keeps only failed MCP entries selected and explains Keychain access separately', async () => {
  render(<CapabilityImportSettings />);
  request.mockResolvedValueOnce(scan);
  fireEvent.click(screen.getByText(t('Scan this computer', '扫描这台电脑', '掃描這台電腦')));
  fireEvent.click(await screen.findByRole('checkbox', { name: /my-skill/ }));
  fireEvent.click(screen.getByRole('checkbox', { name: /my-tools/ }));
  request.mockResolvedValueOnce({
    results: [
      { id: 'skill', status: 'imported' },
      { id: 'mcp', status: 'failed', detail: 'Mac Keychain access unavailable' },
    ],
  });
  fireEvent.click(screen.getByRole('button', { name: /\(2\)/ }));
  expect(await screen.findByText(/signed-in Mac desktop|已登录的 Mac 桌面|已登入的 Mac 桌面/)).toBeVisible();
  expect(screen.getByRole('checkbox', { name: /my-tools/ })).toBeChecked();
  expect(screen.getByRole('button', { name: /\(1\)/ })).toBeEnabled();
});
