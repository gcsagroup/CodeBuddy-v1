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

  async function openImport() {
    const button = screen.getByRole('button', { name: 'Import rules' });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
  }

  async function saveRules() {
    fireEvent.click(await screen.findByRole('button', { name: 'Save rules' }));
  }

  it('previews and appends once, saving only on explicit confirmation', async () => {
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
    const editor = screen.getByRole('textbox');
    await waitFor(() => expect(editor).toHaveValue(saved));
    expect(discoverRuleFiles).not.toHaveBeenCalled();
    fireEvent.change(editor, { target: { value: 'Existing rule\nUnsaved draft' } });
    await openImport();
    fireEvent.click(await screen.findByText('Codex'));
    expect(screen.getByLabelText('Rule content')).toHaveTextContent('Imported rule');
    fireEvent.click(screen.getByText('Append to editor'));
    expect(editor).toHaveValue('Existing rule\nUnsaved draft\n\nImported rule');
    expect(writeFile).not.toHaveBeenCalled();
    await saveRules();
    await screen.findByText('Saved successfully');
    expect(saved).toBe('Existing rule\nUnsaved draft\n\nImported rule');
    view.unmount();
    renderSection();
    await openImport();
    fireEvent.click(await screen.findByText('Codex'));
    expect(screen.getByText('Append to editor')).toBeDisabled();
    expect(writeFile).toHaveBeenCalledTimes(1);
  });

  it('cancels replacement without touching the editor and checks external edits at save time', async () => {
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
    const editor = screen.getByRole('textbox');
    await waitFor(() => expect(editor).toHaveValue('Original'));
    await openImport();
    fireEvent.click(await screen.findByText('Claude'));
    fireEvent.click(screen.getByLabelText('Replace draft'));
    fireEvent.click(screen.getByText('Cancel'));
    expect(editor).toHaveValue('Original');
    await openImport();
    fireEvent.click(await screen.findByText('Claude'));
    fireEvent.click(screen.getByLabelText('Replace draft'));
    fireEvent.click(screen.getByText('Replace in editor'));
    expect(editor).toHaveValue('New rule');
    saved = 'External edit';
    await saveRules();
    expect(await screen.findByRole('alert')).toHaveTextContent('changed before the save check');
    expect(writeFile).not.toHaveBeenCalled();
    expect(editor).toHaveValue('New rule');
  });

  it('recovers from scan failure and preserves the merged draft on save failure', async () => {
    discoverRuleFiles.mockRejectedValueOnce(Error('IPC unavailable'));
    renderSection();
    const editor = screen.getByRole('textbox');
    await waitFor(() => expect(editor).toBeEnabled());
    fireEvent.change(editor, { target: { value: 'Keep draft' } });
    await openImport();
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not scan');
    discoverRuleFiles.mockResolvedValue([
      { source: 'Claude', path: '/home/.claude/CLAUDE.md', text: 'New rule' },
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'Rescan' }));
    fireEvent.click(await screen.findByText('Claude'));
    fireEvent.click(screen.getByText('Append to editor'));
    writeFile.mockResolvedValue(false);
    await saveRules();
    expect(await screen.findByRole('alert')).toHaveTextContent('Failed to save');
    expect(editor).toHaveValue('Keep draft\n\nNew rule');
  });

  it('undoes replacement before saving without discarding subsequent edits', async () => {
    discoverRuleFiles.mockResolvedValue([
      { source: 'Claude', path: '/home/.claude/CLAUDE.md', text: 'New rule' },
    ]);
    renderSection();
    const editor = screen.getByRole('textbox');
    await waitFor(() => expect(editor).toBeEnabled());
    fireEvent.change(editor, { target: { value: 'Not saved yet' } });
    await openImport();
    fireEvent.click(await screen.findByText('Claude'));
    fireEvent.click(screen.getByLabelText('Replace draft'));
    fireEvent.click(screen.getByText('Replace in editor'));
    expect(editor).toHaveValue('New rule');
    fireEvent.click(screen.getByText('Undo import'));
    expect(editor).toHaveValue('Not saved yet');
    await openImport();
    fireEvent.click(await screen.findByText('Claude'));
    fireEvent.click(screen.getByText('Append to editor'));
    fireEvent.change(editor, { target: { value: 'Further edits' } });
    expect(screen.queryByText('Undo import')).toBeNull();
    expect(writeFile).not.toHaveBeenCalled();
  });

  it('keeps the current list mounted during rescan and ignores repeated clicks', async () => {
    discoverRuleFiles.mockResolvedValueOnce([
      { source: 'Codex', path: '/home/.codex/AGENTS.md', text: 'First rule' },
    ]);
    renderSection();
    await openImport();
    const source = await screen.findByText('Codex');
    let finish!: (files: unknown[]) => void;
    discoverRuleFiles.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      })
    );
    const rescan = screen.getByRole('button', { name: 'Rescan' });
    fireEvent.click(rescan);
    fireEvent.click(rescan);
    expect(discoverRuleFiles).toHaveBeenCalledTimes(2);
    expect(source).toBeVisible();
    fireEvent.click(source);
    expect(screen.queryByLabelText('Rule content')).toBeNull();
    finish([{ source: 'Claude', path: '/home/.claude/CLAUDE.md', text: 'Second rule' }]);
    expect(await screen.findByText('Claude')).toBeVisible();
    expect(source).not.toBeInTheDocument();
  });

  it('creates the global AGENTS.md under CODEBUDDY_HOME', async () => {
    renderSection();

    const editor = await screen.findByPlaceholderText('Enter your global rules here...');
    fireEvent.change(editor, { target: { value: 'Always explain risky changes.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save rules' }));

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
      await openImport();
      const file = new File(['Imported rule\n@other.md'], name);
      Object.defineProperty(file, 'text', { value: async () => '\uFEFFImported rule\n@other.md' });
      fireEvent.change(screen.getByLabelText('Rule file'), { target: { files: [file] } });
      expect(await screen.findByLabelText('Rule content')).toHaveTextContent('Imported rule');
      expect(editor).toHaveValue('Unsaved draft');
      expect(writeFile).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: 'Append to editor' }));
      expect(editor).toHaveValue('Unsaved draft\n\nImported rule\n@other.md');
      expect(writeFile).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: 'Save rules' }));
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
    await waitFor(() => expect(editor).toBeEnabled());
    fireEvent.change(editor, { target: { value: 'Keep me' } });
    await openImport();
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
    await screen.findByLabelText('Rule content');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByLabelText('Rule content')).not.toBeInTheDocument();
    expect(editor).toHaveValue('Keep me');
    expect(writeFile).not.toHaveBeenCalled();
  });
});
