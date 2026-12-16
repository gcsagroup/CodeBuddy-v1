import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { IntlTestWrapper } from '../../i18n/test-utils';
import { AgentModelOverview } from './AgentModelOverview';
import type { AgentModelScope } from './agentModelScope';
import type { SubagentMemberSource, SubagentRequestModel } from '../../acp/subagentConversation';

const state = vi.hoisted(() => ({ children: [] as { id: string; label: string; requestModel?: SubagentRequestModel; memberSource?: SubagentMemberSource; stale: boolean; turnObserved?: boolean; turnStatus?: string }[] }));
vi.mock('../../workspace-panel/WorkspaceSubagents', () => ({ useObservedSubagentModels: () => state.children }));
beforeEach(() => { state.children = []; });
it('distinguishes an adopted model from pending settings and shows immutable member provenance without claiming success', () => {
  const profile = { id: 'role', revision: 1, name: 'Role', avatar: 'app-logo', prompt: 'Instructions', skills: [], tools: [], mcpServers: [],
    inference: { model: { providerId: 'p', modelId: 'new-main-model' } } };
  const team = { id: 'new-team', revision: 1, name: 'New team', avatar: 'app-logo', description: '', instructions: '', tags: [], examples: [],
    main: { id: 'main', profile, duty: '', overrides: {} }, members: [
      { id: 'explicit', profile, duty: '', overrides: { inference: { model: { providerId: 'p', modelId: 'new-main-model' } } } },
      { id: 'inherited', profile, duty: '', overrides: { inference: { model: null } } },
    ] };
  const scope: AgentModelScope = { key: 'selected-new', scoped: true, team, current: { pending: true,
    selection: { revision: 2, legacy: false, profile, configuration: { kind: 'team', key: 'new', sourceKey: 'new', team } },
    effectiveConfiguration: { kind: 'team', key: 'old', sourceKey: 'old', team: { ...team, id: 'old-team', name: 'Old team' },
      mainRequest: { model: { providerId: 'p', modelId: 'adopted-main-model' } } },
  } };
  state.children = [{ id: 'child', label: 'Task', requestModel: { seq: 4, provider: 'native-route', model: 'original-child-model' },
    memberSource: { profileId: 'old-role', profileRevision: 1, profileName: 'Original role', memberName: 'Original worker', modelSource: 'role',
      sourceKey: 'old', slotId: 'explicit' }, stale: false, turnObserved: true, turnStatus: 'interrupted' }];
  const observed = state.children[0];
  state.children.push(
    { ...observed, id: 'configured-only', label: 'Configured', requestModel: undefined, memberSource: {
      ...observed.memberSource!, slotId: 'inherited' }, turnObserved: false, turnStatus: undefined },
    { ...observed, id: 'other', label: 'Other', requestModel: undefined, memberSource: {
      ...observed.memberSource!, sourceKey: 'new' }, turnStatus: 'completed' },
  );
  render(<AgentModelOverview sessionId="parent" scope={scope} />, { wrapper: IntlTestWrapper });
  fireEvent.click(screen.getByText('Agent models and sources'));
  expect(screen.getByText('Adopted main configuration · Old team')).toBeVisible();
  expect(screen.getByText('Configured including lead: 3')).toBeVisible();
  expect(screen.getByText('Members with observed turns, excluding lead: 1')).toBeVisible();
  expect(screen.getByText('Interrupted')).toBeVisible();
  expect(screen.getByText('adopted-main-model')).toBeVisible();
  expect(screen.getByText(/new-main-model · Team setting/)).toBeVisible();
  expect(screen.getByText(/A new selection is waiting/)).toBeVisible();
  expect(screen.getByText('original-child-model')).toBeVisible();
  expect(screen.getAllByText(/Original role · v1 · Role setting/)[0]).toBeVisible();
  expect(screen.getByText(/does not confirm a sent or successful request/)).toBeVisible();
});
it('keeps old or missing optional observations readable without inventing a model', () => {
  state.children = [{ id: 'old', label: 'Old member', stale: true }];
  render(<AgentModelOverview sessionId="parent" scope={{ key: 'plain', scoped: false }} />, { wrapper: IntlTestWrapper });
  fireEvent.click(screen.getByText('Agent models and sources'));
  expect(screen.getByText('Old member')).toBeVisible();
  expect(screen.getByText('No native request configuration read yet.')).toBeVisible();
  expect(screen.getByText(/last readable configuration shown/)).toBeVisible();
});
