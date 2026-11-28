import path from 'node:path';

export const INSTALLER_EXIT_ARGUMENT = '--codebuddy-exit-for-update';

/** A shared profile can belong to a different installation or a source preview. */
export function handleInstallerExit(
  commandLine: string[],
  executable: string,
  packaged: boolean,
  quit: () => void
): boolean {
  if (!commandLine.includes(INSTALLER_EXIT_ARGUMENT)) return false;
  if (
    packaged &&
    commandLine[0] &&
    path.win32.normalize(commandLine[0]).toLowerCase() ===
      path.win32.normalize(executable).toLowerCase()
  ) quit();
  // Never turn an update-exit request into an ordinary new chat activation.
  return true;
}
