import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import SubagentTemplateSettings from './SubagentTemplateSettings';
import { acpReadConfig, acpUpsertConfig } from '../../../acp/config';
import { acpListProviderModels } from '../../../acp/providers';

vi.mock('../../../i18n', () => ({
  defineMessages: <T,>(messages: T) => messages,
  useIntl: () => ({
    formatMessage: (message: { defaultMessage: string }) => message.defaultMessage,
  }),
}));
vi.mock('../../../acp/config', () => ({ acpReadConfig: vi.fn(), acpUpsertConfig: vi.fn() }));
vi.mock('../../../acp/providers', () => ({ acpListProviderModels: vi.fn() }));
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(acpReadConfig).mockResolvedValue({ maxDepth: 2, maxActiveSubagents: 10 });
  vi.mocked(acpUpsertConfig).mockResolvedValue();
});

it('shows only concurrency and recursion controls without reading legacy templates or discovering models', async () => {
  render(<SubagentTemplateSettings />);
  await waitFor(() => expect(screen.getByLabelText('Maximum parallel subagents')).toHaveValue(10));
  expect(screen.getByLabelText('Maximum recursion depth')).toHaveValue(2);
  expect(screen.getAllByRole('spinbutton')).toHaveLength(2);
  expect(screen.queryByRole('button', { name: 'Add subagent' })).not.toBeInTheDocument();
  expect(screen.queryByText('Custom subagents')).not.toBeInTheDocument();
  expect(screen.queryByText('Default subagents')).not.toBeInTheDocument();
  expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
  expect(acpReadConfig).toHaveBeenCalledExactlyOnceWith('subagentLimits', false);
  expect(acpListProviderModels).not.toHaveBeenCalled();
  expect(acpUpsertConfig).not.toHaveBeenCalled();
});

it('saving limits leaves saved legacy models and custom templates untouched and forwards dirty state', async () => {
  const legacy = { version: 1, models: { explorer: { providerId: 'old', modelId: 'old-model' } },
    custom: [{ id: 'reviewer', name: 'Reviewer', prompt: 'Keep this role', tools: 'read-only' }] };
  const config: Record<string, unknown> = {
    subagentTemplates: structuredClone(legacy),
    subagentLimits: { maxDepth: 2, maxActiveSubagents: 10 },
  };
  vi.mocked(acpReadConfig).mockImplementation(async (key) => structuredClone(config[key]));
  vi.mocked(acpUpsertConfig).mockImplementation(async (key, value) => { config[key] = structuredClone(value); });
  const dirty = vi.fn();
  const view = render(<SubagentTemplateSettings onDirtyChange={dirty} />);
  const depth = screen.getByLabelText('Maximum recursion depth');
  await waitFor(() => expect(depth).toHaveValue(2));
  fireEvent.change(depth, { target: { value: '3' } });
  expect(dirty).toHaveBeenLastCalledWith(true);
  fireEvent.click(screen.getByRole('button', { name: 'Save limits' }));
  await screen.findByText('Saved. Applies when the next task is prepared.');
  expect(acpUpsertConfig).toHaveBeenCalledExactlyOnceWith('subagentLimits', { maxDepth: 3, maxActiveSubagents: 10 });
  expect(config.subagentTemplates).toEqual(legacy);
  await waitFor(() => expect(dirty).toHaveBeenLastCalledWith(false));
  view.unmount();
  expect(dirty).toHaveBeenLastCalledWith(false);
});
