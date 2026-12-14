import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { shellDescriptionPatches } from './sdk-budget/shell-description-patch.mjs';
import { patchShellJobReceipt } from './job-process-receipt.mjs';

// Windows composes this patch in windows-preparation-contract. Other hosts
// ship Bash; never resolve the unused platform's shell in a distribution.
const patches = shellDescriptionPatches.filter(patch => process.platform !== 'win32' && patch.name.endsWith('-bash')).map(patch => ({ ...patch,
  url: import.meta.resolve(patch.name), applied: false,
}));
const hook = registerHooks({ load(url, context, next) {
  const loaded = next(url, context);
  const patch = patches.find(item => item.url === url);
  if (!patch) return loaded;
  patch.applied = true;
    return { ...loaded, source: patchShellJobReceipt(patch.transform(Buffer.from(loaded.source).toString('utf8'))) };
} });
try {
  for (const patch of patches) {
    // Review upgrades even if the module was unexpectedly loaded already.
    patch.transform(readFileSync(new URL(patch.url), 'utf8'));
    await import(patch.url);
    if (!patch.applied) throw new Error(`Load shell description contract before ${patch.name}.`);
  }
} finally { hook.deregister(); }
