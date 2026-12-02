import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import CapabilityExportSettings from './CapabilityExportSettings';
import { t } from './models/mediaServices';

const request = vi.hoisted(() => vi.fn());
vi.mock('../../acp/acpConnection', () => ({ getAcpControlClient: async () => ({ extMethod: request }) }));
const save = vi.fn();
const write = vi.fn();
beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(window.electron, { showSaveDialog: save, writeFile: write });
  save.mockResolvedValue({ canceled: false, filePath: 'C:/fixture/export.zip' });
  request.mockResolvedValue({ data: window.btoa('PK\u0000\u00ff'), skills: 1, tools: 2 });
  write.mockResolvedValue(true);
});
afterEach(cleanup);
const exportButton = () => screen.getByRole('button', { name: t('Export…', '导出…', '匯出…') });

it('saves actual binary bytes and reports success only after the write succeeds', async () => {
  render(<CapabilityExportSettings />);
  fireEvent.click(exportButton());
  await screen.findByRole('status');
  expect(request).toHaveBeenCalledWith('_codebuddy/capabilities/export', { skills: true, tools: true });
  expect(write).toHaveBeenCalledWith('C:/fixture/export.zip', new Uint8Array([80, 75, 0, 255]));
  expect(screen.getByRole('status')).toHaveTextContent('C:/fixture/export.zip');
});

it('cancelling the save dialog neither exports nor writes a file', async () => {
  save.mockResolvedValue({ canceled: true });
  render(<CapabilityExportSettings />);
  fireEvent.click(exportButton());
  await waitFor(() => expect(exportButton()).toBeEnabled());
  expect(request).not.toHaveBeenCalled();
  expect(write).not.toHaveBeenCalled();
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
});

it('supports selecting content and displays write errors without a success message', async () => {
  write.mockResolvedValue(false);
  render(<CapabilityExportSettings />);
  fireEvent.click(screen.getByText(t('Choose content and learn more', '选择内容与了解更多', '選擇內容與瞭解更多')));
  fireEvent.click(screen.getByLabelText(t('Export skills', '导出技能', '匯出技能')));
  fireEvent.click(exportButton());
  await screen.findByRole('alert');
  expect(request).toHaveBeenCalledWith('_codebuddy/capabilities/export', { skills: false, tools: true });
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  fireEvent.click(screen.getByLabelText(t('Export MCP configuration', '导出 MCP 配置', '匯出 MCP 設定')));
  expect(exportButton()).toBeDisabled();
});
