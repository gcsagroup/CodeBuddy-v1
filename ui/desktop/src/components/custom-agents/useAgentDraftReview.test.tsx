import type { PropsWithChildren } from 'react';
import { IntlProvider } from 'react-intl';
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { mockAgentRecoveryStorage } from '../../test/agentRecoveryStorage';
import { AppEvents } from '../../constants/events';
import type { AgentDraftReference, AgentProfile } from './agentApi';
import { useAgentDraftReview } from './useAgentDraftReview';

const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('./agentApi', () => ({ teamRequest: request }));
const profile: AgentProfile = {
  name: 'A',
  avatar: 'app-logo',
  prompt: 'Review code.',
  skills: [],
  tools: [],
  mcpServers: [],
};
const reference = (id: string): AgentDraftReference => ({
  id,
  source: { sessionId: 'race-chat', callId: `create-${id}` },
});
const wrapper = ({ children }: PropsWithChildren) => (
  <IntlProvider locale="en">{children}</IntlProvider>
);
let recoveryRecords: Map<string, string>;
beforeEach(() => {
  recoveryRecords = mockAgentRecoveryStorage();
});

it('restores unsaved manual edits after renderer modules are recreated', async () => {
  const ref = reference('unsaved-crash');
  request.mockImplementation(async () => ({
    draft: {
      id: ref.id,
      revision: 1,
      status: 'pending',
      sessionId: ref.source.sessionId,
      origin: { callId: ref.source.callId },
      profiles: [profile],
      teams: [],
    },
  }));
  const open = vi.fn(),
    saved = vi.fn();
  const view = renderHook(({ edit }) => useAgentDraftReview(ref, open, saved, edit), {
    initialProps: { edit: undefined as AgentProfile | undefined },
    wrapper,
  });
  await waitFor(() => expect(open).toHaveBeenCalled());
  view.rerender({ edit: { ...profile, name: 'Unsaved before renderer crash' } });
  await waitFor(() => expect(recoveryRecords.size).toBe(1));
  view.unmount();
  vi.resetModules();
  const fresh = await import('./agentDraftReview');
  const restored = await fresh.readDraftReview(ref);
  expect(restored.local?.profile.name).toBe('Unsaved before renderer crash');
  expect(restored.draft.profiles[0].name).toBe('A');
});

it('broadcasts a late save globally without invoking the current candidate callback', async () => {
  let finish!: (value: unknown) => void;
  request.mockImplementation(async (action: string, input) =>
    action === 'draft'
      ? {
          draft: {
            id: input.id,
            revision: 1,
            status: 'pending',
            sessionId: input.source.sessionId,
            origin: { callId: input.source.callId },
            profiles: [{ ...profile, name: input.id }],
            teams: [],
          },
        }
      : new Promise((resolve) => {
          finish = resolve;
        })
  );
  const open = vi.fn(),
    saved = vi.fn(),
    event = vi.fn();
  window.addEventListener(AppEvents.AGENT_PROFILES_CHANGED, event);
  try {
    const view = renderHook(({ ref }) => useAgentDraftReview(ref, open, saved), {
      initialProps: { ref: reference('race-a') },
      wrapper,
    });
    await waitFor(() =>
      expect(open).toHaveBeenLastCalledWith(expect.objectContaining({ name: 'race-a' }))
    );
    let pending!: Promise<unknown>;
    act(() => {
      pending = view.result.current.submit('apply-draft', profile);
    });
    await waitFor(() => expect(finish).toBeTypeOf('function'));
    view.rerender({ ref: reference('race-b') });
    await waitFor(() =>
      expect(open).toHaveBeenLastCalledWith(expect.objectContaining({ name: 'race-b' }))
    );
    await act(async () => {
      finish({ profiles: [{ ...profile, id: 'saved-a', revision: 1 }], teams: [] });
      await pending;
    });
    expect(event).toHaveBeenCalledOnce();
    expect(saved).not.toHaveBeenCalled();
    expect(view.result.current.review?.draft.id).toBe('race-b');
  } finally {
    window.removeEventListener(AppEvents.AGENT_PROFILES_CHANGED, event);
  }
});
