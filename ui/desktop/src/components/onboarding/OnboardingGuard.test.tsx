import { StrictMode, useEffect, useState } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  acpListProviderDetails as list,
  acpCreateCustomProviderFromRequest as create,
  acpDiscoverCustomProviderModels as discover,
  acpSaveDefaults as save,
} from '../../acp/providers';
import type { ProviderDetails } from '../../types/providers';
import { IntlTestWrapper } from '../../i18n/test-utils';
import OnboardingGuard from './OnboardingGuard';

const configure = vi.fn();
vi.mock('../../acp/providers', () => ({
  acpListProviderDetails: vi.fn(),
  acpCreateCustomProviderFromRequest: vi.fn(),
  acpDiscoverCustomProviderModels: vi.fn(),
  acpSaveDefaults: vi.fn(),
}));
const connection: ProviderDetails = {
  name: 'custom_user',
  is_configured: true,
  provider_type: 'Custom',
  metadata: {
    name: 'custom_user',
    display_name: 'My models',
    description: '',
    default_model: 'model-a',
    model_doc_link: '',
    known_models: [{ name: 'model-a', context_limit: 0 }],
    config_keys: [],
    setup_steps: [],
  },
};
function guard(requireModel = true, readStartup?: () => Promise<boolean | null>) {
  return (
    <StrictMode>
      <IntlTestWrapper>
        <OnboardingGuard readStartup={readStartup} onConfigure={configure} requireModel={requireModel}>
          <div>chat</div>
        </OnboardingGuard>
      </IntlTestWrapper>
    </StrictMode>
  );
}

describe('manual model onboarding', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(list).mockResolvedValue([]);
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it.each([true, false])('selects the home screen before ACP is ready (saved=%s)', async saved => {
    const readStartup = vi.fn().mockResolvedValue(saved);
    render(guard(true, readStartup));
    await screen.findByText(saved ? 'chat' : 'Connect a model to get started');
    expect(readStartup).toHaveBeenCalledOnce();
    expect(list).not.toHaveBeenCalled();
    expect(discover).not.toHaveBeenCalled();
    expect(screen.queryByText('Loading...')).toBeNull();
  });

  it('falls back to live inventory without a startup snapshot', async () => {
    vi.mocked(list).mockResolvedValue([connection]);
    render(guard(true, async () => null));
    expect(await screen.findByText('chat')).toBeVisible();
    expect(list).toHaveBeenCalledOnce();
  });

  it('shows the key field on a fresh install without making provider requests', async () => {
    render(guard());
    expect(await screen.findByText('Connect a model to get started')).toBeInTheDocument();
    expect(screen.queryByText('chat')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
    expect(list).toHaveBeenCalledTimes(1);
    expect(create).not.toHaveBeenCalled();
    expect(discover).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
    expect(configure).not.toHaveBeenCalled();
    expect(screen.getByPlaceholderText('Paste your Loop API key')).toHaveValue('');
  });

  it('lets a new user explore without submitting credentials or prompting again on return', async () => {
    const view = render(guard());
    fireEvent.change(await screen.findByPlaceholderText('Paste your Loop API key'), {
      target: { value: 'unsent' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Set up later' }));
    expect(screen.getByText('chat')).toBeVisible();
    view.rerender(guard(false));
    view.rerender(guard());
    expect(screen.getByText('chat')).toBeVisible();
    expect(list).toHaveBeenCalledOnce();
    expect(discover).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });

  it('shows only the mark until a slow start needs a recovery link', async () => {
    vi.useFakeTimers();
    let finish!: (providers: ProviderDetails[]) => void;
    vi.mocked(list).mockReturnValue(new Promise(resolve => { finish = resolve; }));
    render(guard());
    expect(screen.getByRole('status').querySelector('.startup-loader__mark')).toBeVisible();
    expect(screen.queryByText('CodeBuddy')).toBeNull();
    expect(screen.queryByText('Loading providers...')).toBeNull();
    act(() => vi.advanceTimersByTime(7999));
    expect(screen.queryByRole('button')).toBeNull();
    act(() => vi.advanceTimersByTime(1));
    expect(screen.getByText('Startup is taking longer than usual')).toBeVisible();
    expect(screen.queryByText('chat')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Open model settings' }));
    expect(configure).toHaveBeenCalledOnce();
    await act(async () => finish([connection]));
    expect(screen.getByText('chat')).toBeVisible();
  });

  it('allows a saved connection without choosing a global default model first', async () => {
    vi.mocked(list).mockResolvedValue([connection]);
    render(guard());
    expect(await screen.findByText('chat')).toBeInTheDocument();
    expect(save).not.toHaveBeenCalled();
  });

  it.each([
    ['disabled', { ...connection, enabled: false, is_configured: false }],
    ['credential repair', { ...connection, is_configured: false }],
    ['empty model cache', { ...connection, metadata: { ...connection.metadata, known_models: [] } }],
  ] as const)('does not onboard an existing profile with %s', async (_, saved) => {
    vi.mocked(list).mockResolvedValue([saved as ProviderDetails]);
    render(guard());
    expect(await screen.findByText('chat')).toBeVisible();
    expect(screen.queryByPlaceholderText('Paste your Loop API key')).toBeNull();
    expect(discover).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });

  it('retries an inventory failure without creating a default connection', async () => {
    vi.mocked(list).mockRejectedValueOnce(new Error('offline')).mockResolvedValue([connection]);
    render(guard());
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('chat')).toBeInTheDocument();
    expect(list).toHaveBeenCalledTimes(2);
    expect(discover).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });

  it('keeps settings reachable while a single StrictMode inventory request is pending', async () => {
    let finish!: (providers: ProviderDetails[]) => void;
    vi.mocked(list).mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      })
    );
    vi.useFakeTimers();
    const view = render(guard());
    expect(screen.getByRole('status')).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(8000));
    fireEvent.click(screen.getByRole('button', { name: 'Open model settings' }));
    expect(configure).toHaveBeenCalledOnce();
    expect(list).toHaveBeenCalledTimes(1);
    view.rerender(guard(false));
    expect(screen.getByText('chat')).toBeInTheDocument();
    await act(async () => finish([]));
    expect(screen.getByText('chat')).toBeInTheDocument();
  });

  it('does not check settings, and refreshes connections when returning to chat', async () => {
    const view = render(guard(false));
    expect(screen.getByText('chat')).toBeInTheDocument();
    expect(list).not.toHaveBeenCalled();
    view.rerender(guard());
    await screen.findByText('Connect a model to get started');
    view.rerender(guard(false));
    vi.mocked(list).mockResolvedValue([connection]);
    view.rerender(guard());
    expect(await screen.findByText('chat')).toBeInTheDocument();
    expect(list).toHaveBeenCalledTimes(2);
  });

  it('keeps an admitted chat and its draft mounted when settings closes, including after connection changes', async () => {
    let mounts = 0;
    function Chat() {
      const [draft, setDraft] = useState('');
      useEffect(() => {
        mounts += 1;
      }, []);
      return (
        <input
          aria-label="draft"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
        />
      );
    }
    const chat = <Chat />;
    const view = (requireModel: boolean) => (
      <IntlTestWrapper>
        <OnboardingGuard onConfigure={configure} requireModel={requireModel}>
          {chat}
        </OnboardingGuard>
      </IntlTestWrapper>
    );
    vi.mocked(list).mockResolvedValue([connection]);
    const rendered = render(view(true));
    const draft = await screen.findByRole('textbox', { name: 'draft' });
    fireEvent.change(draft, { target: { value: 'unfinished message' } });
    for (const providers of [[connection], []]) {
      rendered.rerender(view(false));
      vi.mocked(list).mockResolvedValue(providers);
      rendered.rerender(view(true));
      await act(async () => {});
      expect(screen.getByRole('textbox', { name: 'draft' })).toBe(draft);
      expect(draft).toHaveValue('unfinished message');
      expect(screen.queryByRole('status')).not.toBeInTheDocument();
    }
    expect(mounts).toBe(1);
  });
});
