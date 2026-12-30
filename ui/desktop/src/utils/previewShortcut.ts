import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Shell, ShortcutDetails } from 'electron';
import { windowsAppUserModelId } from './appIcons';

export const previewToastActivator = '{45B4ED33-C00E-4A23-A251-0B536E1819F8}';

// Explorer can show a blank document for shortcuts pointing at a Low-labelled
// workspace icon. Create a separate file in the preview cache, leaving ACLs alone.
export function cachePreviewIcon(source: string, cache: string): string {
  const bytes = fs.readFileSync(source);
  const key = createHash('sha256').update(bytes).digest('hex').slice(0, 16);
  const icon = path.join(cache, `codebuddy-${key}.ico`);
  fs.mkdirSync(cache, { recursive: true });
  try {
    fs.writeFileSync(icon, bytes, { flag: 'wx' });
  } catch (error) {
    if (!error || typeof error !== 'object' || !('code' in error) || error.code !== 'EEXIST') {
      throw error;
    }
    if (!fs.readFileSync(icon).equals(bytes)) {
      throw error;
    }
  }
  return icon;
}

// Windows reads the notification sender's label and icon from its Start menu identity.
export function registerPreviewShortcut(
  shell: Pick<Shell, 'readShortcutLink' | 'writeShortcutLink'>,
  appData: string, desktopDir: string, electronExe: string, icon: string
): boolean {
  const repo = path.resolve(desktopDir, '../..');
  const launcher = path.join(repo, 'start-preview.ps1');
  if (!fs.existsSync(launcher) || !fs.existsSync(icon)) return false;
  const programs = path.join(appData, 'Microsoft/Windows/Start Menu/Programs');
  const shortcut = path.join(programs, 'CodeBuddy Preview', 'CodeBuddy.lnk');
  const legacy = path.join(programs, 'Electron.lnk');
  const id = windowsAppUserModelId(false);
  const details: ShortcutDetails = {
    target: path.join(process.env.SystemRoot || 'C:\\Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe'),
    args: '-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "' + launcher + '"',
    cwd: repo, description: 'CodeBuddy', appUserModelId: id, toastActivatorClsid: previewToastActivator, icon, iconIndex: 0,
  };
  fs.mkdirSync(path.dirname(shortcut), { recursive: true });
  if (fs.existsSync(shortcut) && shell.readShortcutLink(shortcut).appUserModelId !== id)
    throw new Error('Preview shortcut path belongs to another application');
  let migrated = false;
  if (fs.existsSync(legacy)) {
    const previous = shell.readShortcutLink(legacy);
    if (previous.appUserModelId === id && previous.target.toLowerCase() === electronExe.toLowerCase()) {
      fs.renameSync(legacy, shortcut);
      migrated = true;
    }
  }
  const exists = fs.existsSync(shortcut);
  if (exists) {
    const previous = shell.readShortcutLink(shortcut);
    if (previous.target === details.target && previous.args === details.args &&
        previous.icon === icon && previous.iconIndex === 0 && previous.cwd === repo &&
        previous.toastActivatorClsid?.toLowerCase() === previewToastActivator.toLowerCase()) return migrated;
  }
  if (!shell.writeShortcutLink(shortcut, exists ? 'update' : 'create', details)) {
    throw new Error('Windows could not write the preview shortcut');
  }
  return migrated;
}
