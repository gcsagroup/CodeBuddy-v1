import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { IntlTestWrapper } from '../../../i18n/test-utils';
import { GlobalInstructionsSection } from './GlobalInstructionsSection';

describe('GlobalInstructionsSection', () => {
  const readFile = vi.fn();
  const writeFile = vi.fn();
  const getAppConfig = vi.fn();
  const discoverRuleFiles = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    getAppConfig.mockImplementation((key: string) =>
      key === 'CODEBUDDY_HOME' ? 'C:/Users/tester/.CodeBuddy' : undefined
    );
    readFile.mockResolvedValue({ file: '', error: '', found: false });
    writeFile.mockResolvedValue(true);
    discoverRuleFiles.mockResolvedValue([]);
    Object.assign(window, {
      appConfig: {
        get: getAppConfig,
        getAll: vi.fn(),
      },
    });
    Object.assign(window.electron, { readFile, writeFile, discoverRuleFiles });
  });

  const renderSection = () =>
    render(<GlobalInstructionsSection />, {
      wrapper: IntlTestWrapper,
    });

  it('discovers and enables rules in one click, preserves drafts and avoids repeated content after reload', async () => {
    let saved = 'Existing rule';
    discoverRuleFiles.mockResolvedValue([
      { source: 'Codex', path: '/home/.codex/AGENTS.md', text: 'Imported rule' },
    ]);
    readFile.mockImplementation(async (path: string) => ({
      found: path.endsWith('/AGENTS.md'),
      file: path.endsWith('/AGENTS.md') ? saved : '',
      error: '',
    }));
    writeFile.mockImplementation(async (_path: string, text: string) => {
      saved = text;
      return true;
    });
    const view = renderSection();
    const editor = await screen.findByPlaceholderText('Enter your global rules here...');
    await waitFor(() => expect(editor).toHaveValue(saved));
    fireEvent.change(editor, { target: { value: 'Existing rule\nUnsaved draft' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Import and enable' }));
    expect(await screen.findByText('Saved. Start a new chat to use these rules.')).toBeVisible();
    expect(saved).toBe('Existing rule\nUnsaved draft\n\nImported rule');
    view.unmount();
    renderSection();
    await waitFor(() =>
      expect(screen.getByPlaceholderText('Enter your global rules here...')).toHaveValue(saved)
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Import and enable' }));
    await screen.findByText('Saved. Start a new chat to use these rules.');
    expect(saved.match(/Imported rule/g)).toHaveLength(1);
  });

  it('does not report import success or overwrite rules changed externally', async () => {
    let saved = 'Original';
    discoverRuleFiles.mockResolvedValue([
      { source: 'Claude', path: '/home/.claude/CLAUDE.md', text: 'New rule' },
    ]);
    readFile.mockImplementation(async (path: string) => ({
      found: path.endsWith('/AGENTS.md'),
      file: path.endsWith('/AGENTS.md') ? saved : '',
      error: '',
    }));
    renderSection();
    const editor = await screen.findByPlaceholderText('Enter your global rules here...');
    await waitFor(() => expect(editor).toHaveValue('Original'));
    saved = 'External edit';
    fireEvent.click(await screen.findByRole('button', { name: 'Import and enable' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('changed before the save check');
    expect(writeFile).not.toHaveBeenCalled();
    expect(editor).toHaveValue('Original');
    expect(
      screen.queryByText('Saved. Start a new chat to use these rules.')
    ).not.toBeInTheDocument();
  });

  it('can recover from a scan failure and keeps the draft when import cannot be saved', async () => {
    discoverRuleFiles.mockRejectedValueOnce(Error('IPC unavailable'));
    renderSection();
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not scan');
    discoverRuleFiles.mockResolvedValue([
      { source: 'Claude', path: '/home/.claude/CLAUDE.md', text: 'New rule' },
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'Rescan' }));
    const button = await screen.findByRole('button', { name: 'Import and enable' });
    const editor = screen.getByPlaceholderText('Enter your global rules here...');
    fireEvent.change(editor, { target: { value: 'Keep draft' } });
    writeFile.mockResolvedValue(false);
    fireEvent.click(button);
    expect(await screen.findByRole('alert')).toHaveTextContent('Failed to save');
    expect(editor).toHaveValue('Keep draft');
    expect(
      screen.queryByText('Saved. Start a new chat to use these rules.')
    ).not.toBeInTheDocument();
  });

  it('creates the global AGENTS.md under CODEBUDDY_HOME', async () => {
    renderSection();

    const editor = await screen.findByPlaceholderText('Enter your global rules here...');
    fireEvent.change(editor, { target: { value: 'Always explain risky changes.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(writeFile).toHaveBeenCalledWith(
        'C:/Users/tester/.CodeBuddy/AGENTS.md',
        'Always explain risky changes.'
      )
    );
    expect(await screen.findByText('Saved successfully')).toBeInTheDocument();
  });

  it('loads an existing global AGENTS.md', async () => {
    readFile.mockImplementation(async (path: string) =>
      path.endsWith('/AGENTS.md')
        ? { file: 'Use concise Chinese.', error: '', found: true }
        : { file: '', error: '', found: false }
    );

    renderSection();

    expect(await screen.findByPlaceholderText('Enter your global rules here...')).toHaveValue(
      'Use concise Chinese.'
    );
    expect(readFile).toHaveBeenCalledWith('C:/Users/tester/.CodeBuddy/AGENTS.override.md');
    expect(readFile).toHaveBeenCalledWith('C:/Users/tester/.CodeBuddy/AGENTS.md');
  });

  it('fails closed when CODEBUDDY_HOME is unavailable', () => {
    getAppConfig.mockReturnValue(undefined);

    renderSection();

    expect(screen.getByRole('alert')).toHaveTextContent(
      'The CodeBuddy home directory is unavailable.'
    );
    expect(readFile).not.toHaveBeenCalled();
  });

  it.each(['AGENTS.md', 'AGENTS.override.md', 'CLAUDE.md'])(
    'previews %s, preserves drafts and saves only to CodeBuddy',
    async (name) => {
      let saved = 'Existing rules';
      readFile.mockImplementation(async (path: string) => ({
        found: path.endsWith('/AGENTS.md'),
        file: path.endsWith('/AGENTS.md') ? saved : '',
        error: '',
      }));
      writeFile.mockImplementation(async (_path: string, text: string) => {
        saved = text;
        return true;
      });
      const view = renderSection();
      const editor = await screen.findByPlaceholderText('Enter your global rules here...');
      await waitFor(() => expect(editor).toHaveValue(saved));
      fireEvent.change(editor, { target: { value: 'Unsaved draft' } });
      const file = new File(['Imported rule\n@other.md'], name);
      Object.defineProperty(file, 'text', { value: async () => '\uFEFFImported rule\n@other.md' });
      fireEvent.change(screen.getByLabelText('Rule file'), { target: { files: [file] } });
      expect(await screen.findByLabelText('Rule preview')).toHaveTextContent('Imported rule');
      expect(editor).toHaveValue('Unsaved draft');
      expect(writeFile).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: 'Append to editor' }));
      expect(editor).toHaveValue('Unsaved draft\n\nImported rule\n@other.md');
      expect(writeFile).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      expect(await screen.findByText('Saved successfully')).toBeVisible();
      expect(writeFile).toHaveBeenCalledWith('C:/Users/tester/.CodeBuddy/AGENTS.md', saved);
      view.unmount();
      renderSection();
      await waitFor(() =>
        expect(screen.getByPlaceholderText('Enter your global rules here...')).toHaveValue(saved)
      );
    }
  );

  it('cancels a preview and rejects unsupported, empty and oversized files without changing the draft', async () => {
    renderSection();
    const editor = await screen.findByPlaceholderText('Enter your global rules here...');
    fireEvent.change(editor, { target: { value: 'Keep me' } });
    for (const [name, text, error] of [
      ['settings.json', '{}', 'Choose AGENTS.md'],
      ['CLAUDE.md', '', 'This rule file is empty.'],
      ['AGENTS.md', 'x'.repeat(256 * 1024 + 1), 'The rule file exceeds'],
    ]) {
      const file = new File([text], name);
      Object.defineProperty(file, 'text', { value: async () => text });
      fireEvent.change(screen.getByLabelText('Rule file'), { target: { files: [file] } });
      await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(error));
      expect(editor).toHaveValue('Keep me');
    }
    const file = new File(['Rule'], 'CLAUDE.md');
    Object.defineProperty(file, 'text', { value: async () => 'Rule' });
    fireEvent.change(screen.getByLabelText('Rule file'), { target: { files: [file] } });
    await screen.findByLabelText('Rule preview');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByLabelText('Rule preview')).not.toBeInTheDocument();
    expect(editor).toHaveValue('Keep me');
    expect(writeFile).not.toHaveBeenCalled();
  });
});
