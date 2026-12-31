import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { IntlProvider } from 'react-intl';
import { beforeEach, expect, it, vi } from 'vitest';
import { AgentDraftCard } from './AgentDraftCard';
import { AppEvents } from '../../constants/events';
import { mockAgentRecoveryStorage } from '../../test/agentRecoveryStorage';

const { request, navigate } = vi.hoisted(() => ({ request: vi.fn(), navigate: vi.fn() }));
vi.mock('./agentApi', () => ({ teamRequest: request }));
vi.mock('../../hooks/useNavigation', () => ({ useNavigation: () => navigate }));
const source = { sessionId: 'card-chat', callId: 'card-create' };
const receipt = {
  reference: { id: 'card-draft', source },
  revision: 1,
  name: 'Original tool name',
  status: 'pending' as const,
  teams: 0,
};
const profile = {
  id: 'card-profile',
  revision: 0,
  name: 'Current draft name',
  avatar: 'app-logo',
  description: 'Summarize code changes.',
  prompt: 'Review.',
  skills: [],
  tools: [],
  mcpServers: [],
};
const draft = {
  id: receipt.reference.id,
  revision: 2,
  status: 'pending',
  sessionId: source.sessionId,
  origin: { callId: source.callId },
  createdAt: '2026-12-11',
  profiles: [profile],
  teams: [],
};
const saved = {
  draft: { ...draft, status: 'applied', revision: 3 },
  result: { profiles: [{ ...profile, name: 'Edited and saved name', revision: 1 }], teams: [] },
};
it('lets readers expand a role without opening the editor or changing the draft', async () => {
  const duty = 'Review each change and flag files that should stay out of the commit.';
  const main = { id: 'lead', role: { id: 'lead' }, duty: 'Plan the work.' };
  const member = { id: 'review', role: { id: 'reviewer' }, duty };
  request.mockResolvedValue({
    draft: { ...draft, profiles: [], teams: [{ id: 'team', name: 'Studio', main, members: [member] }] },
    roleNames: { lead: 'Coordinator', reviewer: 'Reviewer' },
  });
  show();
  const row = (await screen.findByText('Reviewer')).closest('summary')!;
  const details = row.closest('details')!;
  expect(details.open).toBe(false);
  fireEvent.click(row);
  expect(details.open).toBe(true);
  expect(details.querySelector('p')).toHaveTextContent(duty);
  fireEvent.click(row);
  expect(details.open).toBe(false);
  expect(navigate).not.toHaveBeenCalled();
  expect(request).toHaveBeenCalledOnce();
});

it('shows the saved team, member override and adopted role avatars together', async () => {
  const main = { id: 'lead', role: { id: profile.id }, overrides: {} };
  const member = { id: 'test', role: { id: 'tester' }, overrides: {} };
  const team = { id: 'g', name: 'Studio', avatar: '🌱', main, members: [member] };
  request.mockResolvedValue({
    draft: { ...saved.draft, teams: [team] },
    result: {
      profiles: [profile],
      teams: [{
        ...team,
        avatar: '🚀',
        main: { ...main, profile, overrides: { avatar: '🎮' } },
        members: [{ ...member, profile: { id: 'tester', name: 'QA', avatar: '🔍' } }],
      }],
    },
  });
  show();
  expect(await screen.findByText('🚀')).toBeVisible();
  expect(screen.getByText('🎮')).toBeVisible();
  expect(screen.getByText('🔍')).toBeVisible();
  expect(screen.queryByText('🌱')).toBeNull();
});

const show = () =>
  render(
    <IntlProvider locale="en">
      <AgentDraftCard receipt={receipt} />
    </IntlProvider>
  );
let recoveryRecords: Map<string, string>;
beforeEach(() => {
  request.mockReset();
  navigate.mockReset();
  recoveryRecords = mockAgentRecoveryStorage();
});

it('uses the Host saved result instead of a historical pending receipt or original candidate name', async () => {
  request.mockResolvedValue(saved);
  show();
  expect(await screen.findByText('Edited and saved name')).toBeVisible();
  expect(screen.getByText('Summarize code changes.')).toBeVisible();
  expect(screen.queryByText('Review.')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Save agent draft' })).not.toBeInTheDocument();
});

it('refreshes a manually changed candidate and a later save without rewriting the historical chat', async () => {
  request.mockResolvedValue({ draft });
  show();
  expect(await screen.findByText('Current draft name')).toBeVisible();
  request.mockResolvedValue(saved);
  act(() => {
    window.dispatchEvent(new Event(AppEvents.AGENT_PROFILES_CHANGED));
  });
  expect(await screen.findByText('Edited and saved name')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Save agent draft' })).not.toBeInTheDocument();
});

it('does not let an older pending lookup overwrite a newer saved result', async () => {
  let finish!: (value: unknown) => void;
  request.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      })
  );
  show();
  request.mockResolvedValue(saved);
  act(() => {
    window.dispatchEvent(new Event(AppEvents.AGENT_PROFILES_CHANGED));
  });
  expect(await screen.findByText('Edited and saved name')).toBeVisible();
  await act(async () => {
    finish({ draft });
  });
  expect(screen.getByText('Edited and saved name')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Save agent draft' })).not.toBeInTheDocument();
});

it('offers a status retry after disconnection without claiming the draft is saved or resubmitting it', async () => {
  request.mockRejectedValueOnce(Error('Transport disconnected'));
  show();
  const retry = await screen.findByRole('button', { name: /Refresh status/i });
  request.mockResolvedValue(saved);
  fireEvent.click(retry);
  await waitFor(() => expect(screen.getByText('Edited and saved name')).toBeVisible());
});
it('opens recovered local changes for review instead of saving the older Host profile over them', async () => {
  recoveryRecords.set(
    'agent-review:card-draft',
    JSON.stringify({
      version: 1,
      reference: receipt.reference,
      draft,
      profile: { ...profile, name: 'Unsaved local changes' },
    })
  );
  let saves = 0;
  request.mockImplementation(async (action) => {
    if (action !== 'draft') saves++;
    return { draft };
  });
  show();
  fireEvent.click(await screen.findByRole('button', { name: 'Save agent draft' }));
  await waitFor(() =>
    expect(navigate).toHaveBeenCalledWith(
      'custom-agents',
      expect.objectContaining({ agentDraft: receipt.reference })
    )
  );
  expect(saves).toBe(0);
});
