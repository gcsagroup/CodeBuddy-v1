// Only a short, standalone first line is suitable for a visible folder name.
// Don't persist pasted paragraphs, paths, URLs or structured input in the filesystem.
export function taskTitleHint(message: string) {
  const line = message
    .trim()
    .split(/[\r\n]/u, 1)[0]
    .trim();
  if (
    !/^[\p{L}\p{M}\p{N} _-]{1,32}$/u.test(line) ||
    line.split(/\s+/u).length > 5 ||
    /\d{7,}/u.test(line) ||
    /^[a-zA-Z0-9_-]{20,}$/u.test(line)
  )
    return undefined;
  return line;
}

export async function inspectLaunchWorkspace(
  explicitWorkingDir?: string | null,
  workspaceName?: string
) {
  const selectedWorkingDir =
    explicitWorkingDir || (await window.electron.defaultCodeProWorkspacePath(workspaceName));
  const candidates = await window.electron.inspectCodeProWorkspace({
    // The directory chosen at chat creation is the stable project grouping. Paths in the
    // message are execution targets and must not silently reclassify the conversation.
    prompt: '',
    selectedWorkingDir,
  });
  if (candidates.length === 0) {
    throw new Error('No usable project workspace was found');
  }
  if (
    !explicitWorkingDir &&
    (candidates.find((candidate) => candidate.source === 'selected') ?? candidates[0]).state !==
      'missing'
  ) {
    throw new Error('The allocated workspace is not empty');
  }
  return candidates;
}
