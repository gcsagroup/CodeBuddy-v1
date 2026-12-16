import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import SettingsView from './SettingsView';

vi.mock('../../i18n', () => ({
  currentLocale: 'en',
  defineMessages: <T,>(messages: T) => messages,
  useIntl: () => ({
    formatMessage: (message: { id: string; defaultMessage: string }) =>
      message.id === 'settingsCenter.pagePets' ? '虚拟宠物' : message.defaultMessage,
  }),
}));

vi.mock('./models/ModelsAndRuntimeSettings', () => ({
  default: ({
    onDirtyChange,
    setView,
  }: {
    onDirtyChange?: (dirty: boolean) => void;
    setView: (view: string) => void;
  }) => (
    <div data-testid="models-and-runtime">
      model-connections
      <input role="combobox" aria-label="Context model" aria-expanded="true" />
      <input aria-label="Subagent draft" onChange={() => onDirtyChange?.(true)} />
      <button onClick={() => setView('ConfigureProviders')}>Configure providers</button>
    </div>
  ),
}));

vi.mock('./chat/ChatSettingsSection', () => ({ default: () => <div>behavior-settings</div> }));
vi.mock('./app/ExternalBackendSection', () => ({ default: () => <div>connection-settings</div> }));
vi.mock('./app/AppSettingsSection', () => ({ default: () => <div>general-settings</div> }));
vi.mock('./PromptsSettingsSection', () => ({ default: () => <div>prompt-settings</div> }));
vi.mock('./keyboard/KeyboardShortcutsSection', () => ({
  default: () => <div>keyboard-settings</div>,
}));
vi.mock('./auth/AuthSettingsSection', () => ({ default: () => <div>auth-settings</div> }));
vi.mock('./memory/MemorySettingsSection', () => ({ default: () => <div>memory-settings</div> }));

describe('SettingsView', () => {
  it('keeps settings open while Escape is handled by the expanded model picker', async () => {
    const onClose = vi.fn();
    render(<SettingsView onClose={onClose} setView={vi.fn()} viewOptions={{}} />);
    const picker = await screen.findByLabelText('Context model');
    fireEvent.keyDown(picker, { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByLabelText('Subagent draft'), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledOnce();
  });
  it('protects subagent drafts when a model dialog navigates outside settings', async () => {
    const setView = vi.fn();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    render(<SettingsView onClose={vi.fn()} setView={setView} viewOptions={{}} />);
    fireEvent.change(await screen.findByLabelText('Subagent draft'), { target: { value: 'Keep this' } });
    fireEvent.click(screen.getByRole('button', { name: 'Configure providers' }));
    expect(confirm).toHaveBeenCalledOnce();
    expect(setView).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Subagent draft')).toHaveValue('Keep this');
    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByRole('button', { name: 'Configure providers' }));
    expect(setView).toHaveBeenCalledWith('ConfigureProviders', undefined);
    confirm.mockRestore();
  });
  it('preserves the model editor across categories and confirms before closing an unsaved subagent', async () => {
    const onClose = vi.fn();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    render(<SettingsView onClose={onClose} setView={vi.fn()} viewOptions={{}} />);
    fireEvent.change(await screen.findByLabelText('Subagent draft'), {
      target: { value: 'Keep my draft' },
    });
    fireEvent.click(screen.getByTestId('settings-nav-chat'));
    expect(screen.getByLabelText('Subagent draft')).not.toBeVisible();
    fireEvent.click(screen.getByTestId('settings-nav-models'));
    expect(screen.getByLabelText('Subagent draft')).toHaveValue('Keep my draft');
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(confirm).toHaveBeenCalledOnce();
    expect(onClose).not.toHaveBeenCalled();
    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledOnce();
    confirm.mockRestore();
  });
  it('opens as a centered dialog and closes from its close button', () => {
    const onClose = vi.fn();
    render(<SettingsView onClose={onClose} setView={vi.fn()} viewOptions={{}} />);

    expect(screen.getByTestId('settings-dialog')).toHaveClass('!max-w-none');
    expect(document.querySelector('[data-slot="dialog-overlay"]')).toHaveClass('bg-black/25');

    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('renders the grouped settings navigation instead of the legacy horizontal tabs', () => {
    render(<SettingsView onClose={vi.fn()} setView={vi.fn()} viewOptions={{}} />);

    expect(screen.getByTestId('settings-navigation')).toBeInTheDocument();
    expect(screen.getByText('Common')).toBeInTheDocument();
    expect(screen.getByText('AI')).toBeInTheDocument();
    expect(screen.getByText('Connections and security')).toBeInTheDocument();
    expect(screen.queryByText('Advanced')).not.toBeInTheDocument();
    expect(screen.queryByTestId('settings-nav-sharing')).not.toBeInTheDocument();
    expect(screen.queryByText('connection-settings')).not.toBeInTheDocument();
    expect(screen.queryByTestId('settings-nav-storage')).not.toBeInTheDocument();
    expect(screen.queryByTestId('settings-models-tab')).not.toBeInTheDocument();
  });

  it('shows model connections without depending on the bundled GGUF runtime', async () => {
    render(<SettingsView onClose={vi.fn()} setView={vi.fn()} viewOptions={{}} />);

    expect(await screen.findByTestId('models-and-runtime')).toHaveTextContent('model-connections');
  });

  it('searches settings destinations and opens the matching page', async () => {
    render(<SettingsView onClose={vi.fn()} setView={vi.fn()} viewOptions={{}} />);

    fireEvent.change(screen.getByTestId('settings-search'), { target: { value: 'endpoint' } });
    expect(screen.getByTestId('settings-nav-models')).toBeInTheDocument();
    expect(screen.queryByTestId('settings-nav-memory')).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('settings-nav-models'));
    expect(await screen.findByTestId('models-and-runtime')).toBeInTheDocument();
  });

  it('finds a settings page by the translated name displayed in navigation', () => {
    render(<SettingsView onClose={vi.fn()} setView={vi.fn()} viewOptions={{}} />);
    const displayedName = screen.getByTestId('settings-nav-pets').textContent;
    expect(displayedName).toBe('虚拟宠物');

    fireEvent.change(screen.getByTestId('settings-search'), {
      target: { value: displayedName },
    });
    expect(screen.getByTestId('settings-nav-pets')).toBeVisible();
    expect(screen.queryByTestId('settings-nav-models')).not.toBeInTheDocument();
  });

  it('maps legacy deep links into the new information architecture', async () => {
    render(
      <SettingsView onClose={vi.fn()} setView={vi.fn()} viewOptions={{ section: 'memory' }} />
    );

    expect(screen.getByTestId('settings-nav-memory')).toHaveAttribute('aria-current', 'page');
    expect(await screen.findByText('memory-settings')).toBeInTheDocument();
  });

  it('keeps the raw configuration editor out of general settings', async () => {
    render(<SettingsView onClose={vi.fn()} setView={vi.fn()} viewOptions={{}} />);

    fireEvent.click(screen.getByTestId('settings-nav-app'));

    expect(await screen.findByText('general-settings')).toBeInTheDocument();
    expect(screen.queryByText('Configuration Editor')).not.toBeInTheDocument();
  });
});
