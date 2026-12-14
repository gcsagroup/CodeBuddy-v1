// Additive receipts from the pinned native producer and JobRegistry. Job state,
// cancellation and ownership remain native; stdout is never an exit-status API.
const replace = (source, before, after) => {
  if (source.split(before).length !== 2) throw new Error('Review the pinned background process receipt seam.');
  return source.replace(before, after);
};

export function patchShellJobReceipt(source) {
  return replace(source, '(started) => processOutcome(started, escalationModes)', `(started) => ({
                            ...processOutcome(started, escalationModes),
                            codebuddyProcess: { cwd: spec.workdir, exit: started.exitCode ?? null,
                              interrupted: started.status === "killed", signal: started.signal ?? null,
                              denied: Boolean(started.sandbox?.denied), runnerFailed: Boolean(started.sandbox?.runnerFailed) }
                          })`);
}

export const jobRegistryReceiptPatch = {
  name: '@deepseek-ai/dsh-jobs-local',
  hash: '3bed0cd38c649f39b148752e742ff1ef57696a6b9b11b15ff8cc6cd1d4f08f26',
  transform(source) {
    source = replace(source, '\t\tjob.result = outcome.result;',
      '\t\tjob.result = outcome.result;\n\t\tjob.codebuddyProcess = outcome.codebuddyProcess;');
    return replace(source, '\t\t\tstartedAt: job.startedAt,',
      '\t\t\t...(job.codebuddyProcess ? { codebuddyProcess: { ...job.codebuddyProcess } } : {}),\n\t\t\tstartedAt: job.startedAt,');
  },
};

export function patchJobOutputReceipt(source) {
  source = replace(source, '\t\tstartedAt: job.startedAt,',
    '\t\t...(job.codebuddyProcess ? { codebuddyProcess: job.codebuddyProcess } : {}),\n\t\tstartedAt: job.startedAt,');
  return replace(source, '\t\tstartedAt: {\n\t\t\ttype: "integer",', `\t\tcodebuddyProcess: {
          type: "object", additionalProperties: false, properties: {
            cwd: {type:"string", required:true}, exit: {oneOf:[{type:"integer"},{type:"null"}], required:true},
            interrupted: {type:"boolean", required:true}, signal: {oneOf:[{type:"string"},{type:"null"}], required:true},
            denied: {type:"boolean", required:true}, runnerFailed: {type:"boolean", required:true}
          }
        },
\t\tstartedAt: {\n\t\t\ttype: "integer",`);
}

export function backgroundProcessReceipt(value) {
  const job = value?.job;
  if (!job?.codebuddyProcess || !['pwsh', 'bash'].includes(job.kind) ||
      !['completed', 'killed', 'failed'].includes(job.status) || !Number.isFinite(job.finishedAt)) return;
  return { kind: 'process', ...job.codebuddyProcess, command: job.label, jobId: job.id,
    // A late output read cannot refresh an old process into current evidence.
    startedAt: job.startedAt, time: job.finishedAt,
    interrupted: job.status !== 'completed' || job.codebuddyProcess.interrupted };
}
