import { createHash } from 'node:crypto';
import { resolve } from 'node:path';

// Forge clears .vite before each start. Electron reopens the preload on
// every navigation, so keep it with ignored build output, scoped to the
// same profile that the launcher locks. No profile path enters the bundle.
export function previewPreloadDirectory() {
  const profile = process.env.CODEBUDDY_HOME || 'default';
  const key = createHash('sha256').update(profile).digest('hex').slice(0, 16);
  return resolve('out', 'preview-preload', key);
}
