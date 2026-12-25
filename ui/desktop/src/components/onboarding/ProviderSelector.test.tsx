import { IntlProvider } from 'react-intl';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  acpSaveDefaults,
  acpCreateCustomProviderFromRequest,
  acpDiscoverCustomProviderModels,
} from '../../acp/providers';
import zhMessages from '../../i18n/compiled/zh-CN.json';
import ProviderSelector from './ProviderSelector';

vi.mock('../../acp/providers', () => ({
  acpSaveDefaults: vi.fn(),
  acpCreateCustomProviderFromRequest: vi.fn(),
  acpDiscoverCustomProviderModels: vi.fn(),
}));

function renderChinese(ui: React.ReactElement) {
  return render(
    <IntlProvider locale="zh-CN" defaultLocale="en" messages={zhMessages}>
      {ui}
    </IntlProvider>
  );
}

describe('ProviderSelector', () => {
  const createProvider = vi.mocked(acpCreateCustomProviderFromRequest);
  const discoverModels = vi.mocked(acpDiscoverCustomProviderModels);

  beforeEach(() => {
    vi.resetAllMocks();
    createProvider.mockResolvedValue({ provider_name: 'new' });
  });

  it('starts directly with a private key field and submits only once on Enter', async () => {
    const user = userEvent.setup();
    const done = vi.fn();
    renderChinese(<ProviderSelector onConfigured={done} />);
    const input = screen.getByLabelText(/Loop API 密钥/);
    expect(input).toHaveAttribute('type', 'password');
    const submit = screen.getByRole('button', { name: '验证并进入' });
    expect(submit).toBeDisabled();
    const open = vi.fn();
    const original = window.electron.openExternal;
    window.electron.openExternal = open;
    await user.click(screen.getByText('获取密钥'));
    expect(open).toHaveBeenCalledWith('https://www.loopapi.net/console/keys');
    window.electron.openExternal = original;
    await user.type(input, ' test-only ');
    expect(discoverModels).not.toHaveBeenCalled();
    let resolve!: (models: string[]) => void;
    discoverModels.mockReturnValueOnce(
      new Promise((done) => {
        resolve = done;
      })
    );
    await user.keyboard('{Enter}{Enter}');
    expect(submit).toBeDisabled();
    expect(discoverModels).toHaveBeenCalledTimes(1);
    expect(discoverModels).toHaveBeenCalledWith(
      expect.objectContaining({
        api_url: 'https://api.loopapi.net/v1',
        api_key: 'test-only',
        requires_auth: true,
      })
    );
    resolve(['single']);
    await waitFor(() => expect(done).toHaveBeenCalledOnce());
    expect(createProvider).toHaveBeenCalledOnce();
    expect(acpSaveDefaults).toHaveBeenCalledWith('new', 'single');
  });

  it('verifies a custom endpoint before saving the selected model and entering chat', async () => {
    const user = userEvent.setup();
    const done = vi.fn();
    renderChinese(<ProviderSelector onConfigured={done} />);
    await user.click(screen.getByText('使用其他模型服务'));
    await user.click(screen.getByText('自定义连接'));
    await user.type(screen.getByPlaceholderText('https://api.example.com/v1'), 'https://example.invalid/v1');
    discoverModels.mockResolvedValue(['one', 'two']);
    await user.click(screen.getByText('验证并进入'));
    expect(discoverModels).toHaveBeenCalledWith(expect.objectContaining({
      api_url: 'https://example.invalid/v1', api_key: '', requires_auth: false,
    }));
    expect(createProvider).not.toHaveBeenCalled();
    const picker = await screen.findByRole('combobox');
    await user.click(picker);
    expect(picker).toHaveAttribute('aria-expanded', 'true');
    await user.click(await screen.findByRole('option', { name: 'two' }));
    expect(picker).toHaveAttribute('aria-expanded', 'false');
    await user.click(screen.getByText('验证并进入'));
    await waitFor(() => expect(done).toHaveBeenCalledOnce());
    expect(createProvider).toHaveBeenCalledWith(expect.objectContaining({
      api_url: 'https://example.invalid/v1', models: ['two', 'one'],
    }));
    expect(acpSaveDefaults).toHaveBeenCalledWith('new', 'two');
    expect(acpSaveDefaults).toHaveBeenCalledBefore(done);
  });

  it('keeps other services separate and never forwards a Loop key', async () => {
    const user = userEvent.setup();
    const done = vi.fn();
    renderChinese(<ProviderSelector onConfigured={done} />);
    await user.type(screen.getByLabelText(/Loop API 密钥/), 'loop-test');
    await user.click(screen.getByText('使用其他模型服务'));
    expect(screen.getAllByRole('button')).toHaveLength(3);
    await user.click(screen.getByText('自定义连接'));
    expect(screen.getByPlaceholderText('服务无需密钥时可留空')).toHaveValue('');
    await user.type(screen.getByPlaceholderText('服务无需密钥时可留空'), 'custom-test');
    await user.click(screen.getByText('返回'));
    await user.click(screen.getByText('本地 Ollama'));
    discoverModels.mockResolvedValue(['qwen3:8b', 'other', 'other']);
    await user.click(screen.getByText('验证并进入'));
    expect(createProvider).not.toHaveBeenCalled();
    await user.click(await screen.findByRole('combobox'));
    await user.click(await screen.findByRole('option', { name: 'other' }));
    await user.click(screen.getByText('验证并进入'));
    expect(createProvider).toHaveBeenCalledWith(
      expect.objectContaining({
        engine: 'ollama_compatible',
        api_url: 'http://127.0.0.1:11434',
        api_key: '',
        models: ['other', 'qwen3:8b'],
        requires_auth: false,
      })
    );
    expect(acpSaveDefaults).toHaveBeenCalledWith('new', 'other');
    expect(done).toHaveBeenCalledOnce();
  });

  it('distinguishes a slow local model from a refused connection', async () => {
    const user = userEvent.setup();
    renderChinese(<ProviderSelector onConfigured={vi.fn()} />);
    await user.click(screen.getByText('使用其他模型服务'));
    await user.click(screen.getByText('本地 Ollama'));
    for (const transport of ['ETIMEDOUT', 'ECONNREFUSED']) {
      discoverModels.mockRejectedValueOnce({
        message: 'private',
        data: {
          code: 'custom_provider_endpoint_unreachable',
          diagnostic: { transportCodes: [transport] },
        },
      });
      await user.click(screen.getByText('验证并进入'));
      expect(await screen.findByRole('alert')).toHaveTextContent(
        transport === 'ETIMEDOUT' ? '响应超时' : '服务端口拒绝连接'
      );
    }
    expect(createProvider).not.toHaveBeenCalled();
  });

  it('keeps the input on rejection, hides upstream text and retries defaults without a duplicate', async () => {
    const done = vi.fn();
    const user = userEvent.setup();
    renderChinese(<ProviderSelector onConfigured={done} onSkip={vi.fn()} />);
    const input = screen.getByLabelText(/Loop API 密钥/);
    await user.type(input, 'test-only');
    discoverModels
      .mockRejectedValueOnce({ message: 'PRIVATE_ECHO', data: { httpStatus: 401 } })
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce(['a']);
    await user.click(screen.getByText('验证并进入'));
    expect(await screen.findByRole('alert')).not.toHaveTextContent('PRIVATE_ECHO');
    expect(input).toHaveValue('test-only');
    await user.click(screen.getByText('验证并进入'));
    expect(await screen.findByRole('alert')).toBeVisible();
    expect(createProvider).not.toHaveBeenCalled();
    vi.mocked(acpSaveDefaults).mockRejectedValueOnce(new Error('offline'));
    await user.click(screen.getByText('验证并进入'));
    expect(await screen.findByRole('alert')).toHaveTextContent('连接已保存');
    expect(screen.getByRole('button', { name: '稍后设置' })).toBeEnabled();
    expect(done).not.toHaveBeenCalled();
    await user.click(screen.getByText('重试'));
    expect(acpSaveDefaults).toHaveBeenCalledTimes(2);
    expect(createProvider).toHaveBeenCalledOnce();
    expect(done).toHaveBeenCalledOnce();
  });
});
