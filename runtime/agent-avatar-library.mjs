import { readFileSync } from 'node:fs';
import { randomInt } from 'node:crypto';

// The model picks a family, not a path. Only the resolved PNG enters the
// existing profile format, so older readers need no asset IDs or migration.
const families = {
  development: [121, 129], infrastructure: [130, 138], frontend: [139, 147],
  testing: [148, 156], design: [157, 165], data: [166, 174],
  writing: [175, 183], planning: [184, 192], research: [193, 201],
  media: [202, 210], business: [211, 219], communication: [220, 228],
  robot: [229, 252], portrait: [253, 276], abstract: [277, 300], animals: [301, 324],
};
export const avatarOptions = Object.keys(families).map(key => 'auto:' + key);

export function chooseLibraryAvatar(option, state) {
  const [first, last] = families[option.slice(5)] ?? [121, 228];
  const used = new Set((state.agentProfiles ?? []).map(profile => profile.avatar));
  for (const draft of state.agentConfigurationDrafts ?? []) {
    if (draft.status === 'pending') for (const profile of draft.profiles) used.add(profile.avatar);
  }
  const size = last - first + 1;
  const start = randomInt(size);
  let fallback = 'app-logo';
  for (let i = 0; i < size; i++) {
    const id = String(first + (start + i) % size).padStart(3, '0');
    try {
      const url = new URL(`../ui/desktop/src/assets/agent-avatars/avatar-${id}.png`, import.meta.url);
      const png = readFileSync(url);
      if (png.length > 256 * 1024 || png.length < 33 || png.readUInt32BE(0) !== 0x89504e47 ||
          png.readUInt32BE(16) > 256 || png.readUInt32BE(20) > 256) continue;
      fallback = 'data:image/png;base64,' + png.toString('base64');
      if (!used.has(fallback)) return fallback;
    } catch (error) {
      if (error.code === 'ENOENT' || error.code === 'EACCES') break;
      throw error;
    }
  }
  return fallback;
}
