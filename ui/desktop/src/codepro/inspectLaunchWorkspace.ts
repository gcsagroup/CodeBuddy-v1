export async function inspectLaunchWorkspace(explicitWorkingDir?: string | null) {
  const selectedWorkingDir =
    explicitWorkingDir || (await window.electron.defaultCodeProWorkspacePath());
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
    (candidates.find((candidate) => candidate.source === 'selected') ?? candidates[0])
      .state !== 'missing'
  ) {
    throw new Error('The allocated workspace is not empty');
  }
  return candidates;
}
