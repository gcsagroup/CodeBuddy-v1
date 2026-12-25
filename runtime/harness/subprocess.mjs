import LocalSubprocessRuntime from '@deepseek-ai/dsh-subprocess-local';
import { scrubbedParentEnv } from '@deepseek-ai/dsh-subprocess';

// DSH filters names containing KEY, leaving Git's count and values orphaned.
// Treat both command-line formats as process-local, never as child defaults.
const gitOption = /^GIT_CONFIG_(?:COUNT|PARAMETERS|(?:KEY|VALUE)_\d+)$/i;

export function stdioEnvironment(overrides) {
  const env = scrubbedParentEnv();
  for (const key of Object.keys(env)) {
    if (gitOption.test(key)) delete env[key];
  }
  return { ...env, ...overrides };
}

// DSH merges its own parent environment at launch. Its explicit undefined
// overlay removes inherited names without touching the host or other tools.
function childSpec(spec) {
  const unset = {};
  for (const key of Object.keys(process.env)) {
    if (gitOption.test(key)) unset[key] = undefined;
  }
  return { ...spec, env: { ...unset, ...spec.env } };
}

export default class HarnessSubprocessRuntime extends LocalSubprocessRuntime {
  spawn(spec) { return super.spawn(childSpec(spec)); }
  spawnTerminal(spec) { return super.spawnTerminal(childSpec(spec)); }
}
