import es from '../../i18n/messages/es.json';
import { createIntl } from 'react-intl';
import { expect, it } from 'vitest';
import { createRequire } from 'node:module';
import type { AgentPreset, AgentTeam } from './agentApi';
import { artworkFor, presetArtwork } from './PresetArtwork';
import { agentStarterKeys, presetCategories } from './agentPresetPresentation';
import { presentPreset, presentTeam, presetExamples, presetName } from './presetDisplay';

import { portraitURL } from './partnerPortrait';

// Exercise the actual shipped identities, including the revision guard on presentation.
const runtime = createRequire(import.meta.url);
const { DEFAULT_AGENT_PRESETS: presets }: { DEFAULT_AGENT_PRESETS: AgentPreset[] } =
  runtime('../../../../../runtime/agent-presets.mjs');
const { DEFAULT_AGENT_TEAMS: teams }: { DEFAULT_AGENT_TEAMS: AgentTeam[] } =
  runtime('../../../../../runtime/agent-team-presets.mjs');

it('gives each built-in role and team distinct artwork and translates only the shipped versions', () => {
  const catalog = [...presets.map(preset => preset.profile), ...teams];
  const art = catalog.map(item => presetArtwork.get(item.id!));
  expect(presets).toHaveLength(35);
  expect(teams).toHaveLength(4);
  expect(new Set(art.map(item => item?.icon)).size).toBe(catalog.length);
  expect(presetCategories.flatMap(category => category.roles).sort()).toEqual(presets.map(item => item.key).sort());
  expect(art.map(item => item?.avatar)).toEqual(catalog.map(item => item.avatar));
  for (const item of catalog) {
    expect(presetName(item, createIntl({ locale: 'zh-CN' }))).toBe(item.name);
    expect(presetName(item, createIntl({ locale: 'en' }))).not.toBe(item.name);
    expect(presetName({ ...item, id: 'custom-copy' }, createIntl({ locale: 'en' }))).toBe(item.name);
    expect(presetName({ ...item, revision: 0 }, createIntl({ locale: 'en' }))).toBe(item.name);
  }
});

it.each(['zh-TW', 'en'])('keeps old specialist labels without translating unrecognized revisions in %s', locale => {
  const intl = createIntl({ locale });
  const { profile } = presets.find(role => role.key === 'desktop-app-engineer')!;
  const current = presetName(profile, intl);
  expect(current).not.toBe(profile.name);
  expect(presetName({ ...profile, revision: 1 }, intl)).toBe(current);
  expect(presetName({ ...profile, revision: 999 }, intl)).toBe(profile.name);
});

it.each(['zh-CN', 'zh-TW', 'en'])('shows task examples without altering role or team snapshots in %s', locale => {
  const intl = createIntl({ locale });
  const before = structuredClone({ presets, teams });
  for (const preset of presets) {
    const displayed = presentPreset(preset, intl);
    expect(displayed.profile.prompt).toBe(preset.profile.prompt);
    if (locale !== 'zh-CN') expect(displayed.description).not.toBe(preset.description);
    const examples = presetExamples(preset.key, locale);
    expect(examples.length + (agentStarterKeys[preset.key]?.length ?? 0)).toBe(2);
    if (locale === 'en') expect([displayed.profile.name, displayed.description, ...displayed.tags, ...examples].join(' ')).not.toMatch(/\p{Script=Han}/u);
  }
  for (const team of teams) {
    const displayed = presentTeam(team, intl);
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

it('localizes shipped role cards in Spanish while preserving user copies', () => {
  const intl = createIntl({
    locale: 'es',
    messages: Object.fromEntries(Object.entries(es).map(([key, value]) => [key, value.defaultMessage])),
  });
  const preset = presets.find(item => item.key === 'code-reviewer')!;
  const displayed = presentPreset(preset, intl);
  expect(displayed.profile.name).toMatch(/revisor de código/i);
  expect(displayed.profile.prompt).toBe(preset.profile.prompt);
  const custom = { ...preset.profile, id: 'copy', name: 'Code reviewer · Team Q' };
  expect(presetName(custom, intl)).toBe(custom.name);
});

it('resolves all shipped positions including overrides without treating custom emoji as built-ins', () => {
  const catalog = [...presets.map(p => p.profile), ...teams];
  const urls = catalog.map(item => portraitURL(artworkFor(item.id, item.avatar)!.icon));
  expect(new Set(urls).size).toBe(catalog.length);
  for (const item of catalog) {
    expect(artworkFor('my-own-id', item.avatar)).toBeUndefined();
    expect(artworkFor(item.id, '🐣')).toBeUndefined();
  }
  for (const team of teams) {
    const ids = [team.main, ...team.members].map(slot => {
      const avatar = slot.overrides.avatar ?? slot.profile.avatar;
      const art = artworkFor(slot.profile.id, avatar, team.id, slot.id);
      expect(art).toBeDefined();
      if (slot.overrides.avatar)
        expect(artworkFor(slot.profile.id, avatar, 'my-team', slot.id)).toBeUndefined();
      return art?.icon;
    });
    expect(new Set(ids).size).toBe(ids.length);
  }
});
