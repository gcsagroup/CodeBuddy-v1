import { expect, it } from 'vitest';
import { createRequire } from 'node:module';
import type { AgentPreset, AgentTeam } from './agentApi';
import { presetArtwork } from './PresetArtwork';
import { presentPreset, presentTeam, presetExamples, presetName } from './presetDisplay';

// Exercise the actual shipped identities, including the revision guard on presentation.
const runtime = createRequire(import.meta.url);
const { DEFAULT_AGENT_PRESETS: presets }: { DEFAULT_AGENT_PRESETS: AgentPreset[] } =
  runtime('../../../../../runtime/agent-presets.mjs');
const { DEFAULT_AGENT_TEAMS: teams }: { DEFAULT_AGENT_TEAMS: AgentTeam[] } =
  runtime('../../../../../runtime/agent-team-presets.mjs');

it('gives each built-in role and team distinct artwork and translates only the shipped versions', () => {
  const catalog = [...presets.map(preset => preset.profile), ...teams];
  const art = catalog.map(item => presetArtwork.get(item.id!));
  expect(new Set(art.map(item => item?.icon)).size).toBe(17);
  expect(art.map(item => item?.avatar)).toEqual(catalog.map(item => item.avatar));
  for (const item of catalog) {
    expect(presetName(item, 'zh-CN')).toBe(item.name);
    expect(presetName(item, 'en')).not.toBe(item.name);
    expect(presetName({ ...item, id: 'custom-copy' }, 'en')).toBe(item.name);
    expect(presetName({ ...item, revision: 0 }, 'en')).toBe(item.name);
  }
});

it.each(['zh-CN', 'zh-TW', 'en'])('shows task examples without altering role or team snapshots in %s', locale => {
  const before = structuredClone({ presets, teams });
  for (const preset of presets) {
    const displayed = presentPreset(preset, locale);
    expect(displayed.profile.prompt).toBe(preset.profile.prompt);
    if (locale !== 'zh-CN') expect(displayed.description).not.toBe(preset.description);
    if (['code-reviewer', 'api-tester', 'performance-benchmarker', 'technical-writer'].includes(preset.key)) {
      expect(presetExamples(preset.key, locale)).toHaveLength(2);
    }
  }
  for (const team of teams) {
    const displayed = presentTeam(team, locale);
    expect(displayed.examples).toHaveLength(2);
    const positions = [displayed.main, ...displayed.members].map(slot => slot.overrides.name ?? slot.profile.name);
    expect(new Set(positions).size).toBe(positions.length);
    if (locale !== 'zh-CN') {
      expect(displayed.examples).not.toEqual(team.examples);
      for (const member of [displayed.main, ...displayed.members]) {
        const original = [team.main, ...team.members].find(item => item.id === member.id)!;
        expect(member.duty).not.toBe(original.duty);
        expect(member.profile.prompt).toBe(original.profile.prompt);
      }
    }
  }
  expect({ presets, teams }).toEqual(before);
});
