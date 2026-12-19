import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { useAgentModelScope } from './useAgentModelScope';
import { readAgentModelScope, type AgentModelScope } from './agentModelScope';
import { AppEvents } from '../../constants/events';

vi.mock('./agentModelScope', () => ({ readAgentModelScope: vi.fn() }));
vi.mock('../../acp/providers', () => ({ discardScopedThinkingDrafts: vi.fn() }));
const selected: AgentModelScope = { key: 'selected-b', scoped: true, inference: { model: { providerId: 'b', modelId: 'model-b' } },
  expected: { revision: 2, sourceKey: 'b' }, current: { selection: { revision: 2, legacy: false, profile: null }, pending: true } };
const adopted = { ...selected, current: { ...selected.current!, pending: false } };
beforeEach(() => { vi.mocked(readAgentModelScope).mockReset().mockResolvedValue(selected); });
const admitted = (sessionId = 'chat') => act(() => { window.dispatchEvent(new CustomEvent(AppEvents.AGENT_INPUT_ADMITTED, { detail: { sessionId } })); });

it('keeps the current effort control during refocus and ignores other chats', async () => {
  const view = renderHook(() => useAgentModelScope('chat'));
  await waitFor(() => expect(view.result.current.scope).toBe(selected));
  act(() => { window.dispatchEvent(new CustomEvent(AppEvents.AGENT_PROFILES_CHANGED, { detail: { sessionId: 'other' } })); });
  expect(readAgentModelScope).toHaveBeenCalledTimes(1);
  let finish!: (value: AgentModelScope) => void;
  vi.mocked(readAgentModelScope).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  act(() => { window.dispatchEvent(new Event('focus')); });
  expect(view.result.current.scope).toBe(selected);
  await act(async () => finish(adopted));
  expect(view.result.current.scope).toBe(adopted);
});

it('refreshes adoption only for the open model menu without changing selection or model write authority', async () => {
  const view = renderHook(({ open }) => useAgentModelScope('chat', true, open), { initialProps: { open: false } });
  await waitFor(() => expect(view.result.current.scope).toBe(selected));
  admitted(); expect(readAgentModelScope).toHaveBeenCalledTimes(1);
  vi.mocked(readAgentModelScope).mockResolvedValue(adopted);
  view.rerender({ open: true });
  await waitFor(() => expect(view.result.current.scope?.current?.pending).toBe(false));
  expect(readAgentModelScope).toHaveBeenCalledTimes(2);
  expect(view.result.current.scope?.inference).toBe(selected.inference);
  expect(view.result.current.scope?.expected).toBe(selected.expected);
  expect(view.result.current.isCurrent(selected)).toBe(true);
  admitted('other'); expect(readAgentModelScope).toHaveBeenCalledTimes(2);
  admitted(); await waitFor(() => expect(readAgentModelScope).toHaveBeenCalledTimes(3));
  let release!: (value: AgentModelScope) => void;
  vi.mocked(readAgentModelScope).mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
  admitted(); view.rerender({ open: false });
  await act(async () => release(selected));
  expect(view.result.current.scope?.current?.pending).toBe(false);
});

it('routes a changed selection through the original invalidation and ignores old or failed display reads', async () => {
  const view = renderHook(() => useAgentModelScope('chat', true, true));
  await waitFor(() => expect(readAgentModelScope).toHaveBeenCalledTimes(2));
  const changed: AgentModelScope = { ...adopted, key: 'selected-c', expected: { revision: 3, sourceKey: 'c' }, inference: { model: { providerId: 'c', modelId: 'model-c' } } };
  vi.mocked(readAgentModelScope).mockResolvedValue(changed);
  admitted(); await waitFor(() => expect(view.result.current.scope?.key).toBe(changed.key));
  expect(view.result.current.isCurrent(selected)).toBe(false);
  expect(view.result.current.scope?.inference).toBe(changed.inference);
  vi.mocked(readAgentModelScope).mockRejectedValueOnce(Error('unavailable'));
  admitted(); await waitFor(() => expect(view.result.current.error).toContain('上次确认'));
  expect(view.result.current.scope?.key).toBe(changed.key);
  expect(view.result.current.isCurrent(changed)).toBe(true);
});
