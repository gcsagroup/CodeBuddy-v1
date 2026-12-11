import { createHash } from 'node:crypto';

// The pinned shell owner uses description only for presentation. Keep command,
// escalation and native execution validation intact; never infer intent here.
export const shellDescriptionPatches = [
  ['bash', '239c27074b37a7e96cad878decdc8a0685aa47cb2f13573361811f1c229b17a6'],
  ['pwsh', '2b71dff5421f95cf445f1a6f97e660e3ebaed187a77b4c0dddb493caf3ce00b1'],
].map(([shell, hash]) => ({
  name: `@deepseek-ai/dsh-tool-${shell}`, hash,
  transform(source) {
    if (createHash('sha256').update(source).digest('hex') !== hash)
      throw new Error(`Review the pinned ${shell} description contract.`);
    const replace = (before, after) => {
      if (source.split(before).length !== 2) throw new Error(`Changed ${shell} description boundary.`);
      source = source.replace(before, after);
    };
    replace('description: {\n\t\t\t\t\ttype: "string",\n\t\t\t\t\trequired: true,',
      'description: {\n\t\t\t\t\ttype: "string",');
    replace('async execute(args, exec) {',
      `async execute(args, exec) {\n                if (args.description === undefined) args = { ...args, description: "Run ${shell} command" };`);
    source = source.replaceAll('Provide `description` before `command` in the arguments.',
      'An optional description labels the command in the UI.');
    // Upstream bash text is a template literal with escaped backticks.
    source = source.replaceAll('Provide \\`description\\` before \\`command\\` in the arguments.',
      'An optional description labels the command in the UI.');
    source = source.replaceAll('text: args.description', `text: args.description ?? "Run ${shell} command"`)
      .replaceAll('description: args.description,', `description: args.description ?? "Run ${shell} command",`);
    if (shell === 'pwsh') {
      const before = 'Each call runs in a fresh pwsh process;';
      if (source.split(before).length !== 3) throw new Error('Changed PowerShell execution guidance boundary.');
      source = source.replaceAll(before,
        'This executor uses ErrorActionPreference=Stop and PSNativeCommandUseErrorActionPreference=true. ' +
        'On PowerShell 7 a native nonzero exit stops later statements. Run tests with direct output: ' +
        'buffering pipes such as Select-Object -Last can discard diagnostics when the pipeline aborts. ' +
        'If output was redirected, read the existing log in a separate call before considering a rerun; ' +
        'do not disable error handling or replay side effects to obtain logs. ' + before);
    }
    return source;
  },
}));
