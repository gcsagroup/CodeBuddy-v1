import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { registerHooks } from 'node:module';
import { patchSessionRelease } from './session-release-patch.mjs';

// Approved 2026-12-01: the existing native session owner retains the capability
// it already created. Remove when upstream provides equivalent idle release.
const name = '@deepseek-ai/dsh-api-session-controller';
const url = import.meta.resolve(name);
const source = readFileSync(new URL(url), 'utf8');
if (createHash('sha256').update(source).digest('hex') !== 'd2a460ebb593c46eff54758470092bed50be249e9d0dde10275d216c088a6e8b')
  throw new Error('Review the native session release contract for the installed SDK');
const patched = patchSessionRelease(source);
let applied = false;
const hook = registerHooks({ load(loadedUrl, context, nextLoad) {
  const loaded = nextLoad(loadedUrl, context);
  if (loadedUrl !== url) return loaded;
  if (Buffer.from(loaded.source).toString('utf8') !== source) throw new Error('Native session release source changed');
  applied = true;
  return { ...loaded, source: patched };
} });
try {
  await import(name);
  if (!applied) throw new Error('Load the native release contract before the session controller');
} finally { hook.deregister(); }
