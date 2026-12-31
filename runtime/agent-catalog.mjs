import { invalid } from './providers.mjs';
import { savedAgentProfile } from './agent-profile-schema.mjs';
import { DEFAULT_AGENT_PRESETS } from './agent-presets.mjs';
import { searchMetadata } from './metadata-search.mjs';

// A directory contains configuration, never execution or authorization facts.
export function savedAgentCatalog(input) {
  if (input?.version !== 1 || !Array.isArray(input.profiles)) throw invalid('Invalid adopted agent library');
  const ids = new Set();
  return { version: 1, profiles: input.profiles.map(entry => {
    const profile = savedAgentProfile(entry?.profile);
    if (ids.has(profile.id)) throw invalid('Duplicate agent in the adopted library');
    ids.add(profile.id);
    if (typeof entry.purpose !== 'string' || entry.purpose.length > 512) throw invalid('Invalid agent library purpose');
    return { profile, purpose: entry.purpose };
  }) };
}

// Reserve the seven personal slots that fit alongside the original 13 roles
// on the first 20-item page. Only new snapshots get this order.
const personalPreviewSlots = 7;

export function captureAgentCatalog(state) {
  const personal = (state.agentProfiles ?? []).map(profile => ({
    profile, purpose: (profile.description || profile.prompt).slice(0, 320).replace(/\s+/g, ' '),
  }));
  return savedAgentCatalog({ version: 1, profiles: [
    ...personal.slice(0, personalPreviewSlots),
    ...DEFAULT_AGENT_PRESETS.map(({ profile, description }) => ({ profile, purpose: description })),
    ...personal.slice(personalPreviewSlots),
  ] });
}

export function agentLibraryPage(catalog, { query = '', offset = 0, limit = 20 } = {}) {
  if (typeof query !== 'string' || query.length > 200 || !Number.isSafeInteger(offset) || offset < 0 ||
      !Number.isSafeInteger(limit) || limit < 1 || limit > 50) throw invalid('Invalid agent library page');
  const needle = query.trim().toLocaleLowerCase();
  // This filters candidate metadata only. Selection and permissions have their
  // own owners; a text match cannot authorize or dispatch a task.
  let matches = catalog.profiles.filter(({ profile, purpose }) => !needle ||
    [profile.name, ...(profile.tags ?? []), purpose].join('\n').toLocaleLowerCase().includes(needle));
  // Preserve existing literal matches and their paging order. A multiword query
  // with no phrase match uses the same candidate ranking as tool discovery.
  if (needle && !matches.length) matches = searchMetadata(catalog.profiles, query,
    ({ profile, purpose }) => ({ name: profile.name, description: [...(profile.tags ?? []), purpose].join('\n') })).matches;
  return { total: catalog.profiles.length, matched: matches.length, offset,
    agents: matches.slice(offset, offset + limit).map(({ profile, purpose }) => ({
      id: profile.id, revision: profile.revision, name: profile.name, purpose,
      ...(profile.tags === undefined ? {} : { tags: [...profile.tags] }),
    })), ...(offset + limit < matches.length ? { nextOffset: offset + limit } : {}) };
}
