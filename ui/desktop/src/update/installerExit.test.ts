import { describe, expect, it, vi } from 'vitest';
import { handleInstallerExit, INSTALLER_EXIT_ARGUMENT } from './installerExit';

describe('installer exit handoff', () => {
  it('requests normal quit only for the same packaged executable', () => {
    const quit = vi.fn();
    expect(handleInstallerExit(['c:\\Apps\\CodeBuddy.exe', INSTALLER_EXIT_ARGUMENT],
      'C:\\Apps\\CodeBuddy.exe', true, quit)).toBe(true);
    expect(quit).toHaveBeenCalledOnce();
  });
  it.each([
    ['C:\\Other\\CodeBuddy.exe', 'C:\\Apps\\CodeBuddy.exe', true],
    ['C:\\Apps\\CodeBuddy.exe', 'C:\\Apps\\CodeBuddy.exe', false],
    ['', 'C:\\Apps\\CodeBuddy.exe', true],
  ])('does not quit another installation or development instance', (sender, receiver, packaged) => {
    const quit = vi.fn();
    expect(handleInstallerExit([sender, INSTALLER_EXIT_ARGUMENT], receiver, packaged, quit)).toBe(true);
    expect(quit).not.toHaveBeenCalled();
  });
  it('leaves normal activation untouched', () => {
    const quit = vi.fn();
    expect(handleInstallerExit(['C:\\Apps\\CodeBuddy.exe'], 'C:\\Apps\\CodeBuddy.exe', true, quit)).toBe(false);
    expect(quit).not.toHaveBeenCalled();
  });
});
