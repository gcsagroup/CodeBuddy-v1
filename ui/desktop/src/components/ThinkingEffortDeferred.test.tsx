import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { IntlTestWrapper } from '../i18n/test-utils';
import { ModelThinkingMenu } from './ThinkingEffortPicker';
import { applySessionThinkingDraft, readThinkingDraft, stageThinkingEffort } from '../acp/providers';
import { acpChatSessionController } from '../acp/chatSessionController';
import { acpChatSessionActions, acpChatSessionStore } from '../acp/chatSessionStore';
import { createUserMessage } from '../types/message';
import type { Session } from '../types/session';
import type { ModelDisplaySettings } from '../acp/providers';

const scope = { key: 'effort-submit', draftKey: JSON.stringify(['effort-submit', 'default']), scoped: false };
const transport = vi.hoisted(() => ({ save: vi.fn(), prompt: vi.fn() }));
vi.mock('../acp/acpConnection', () => ({
  getAcpClient: async () => ({ setSessionConfigOption: transport.save }),
  getAcpControlClient: async () => ({ extMethod: async () => ({ selection: { revision: 0, profile: null, legacy: false } }) }),
  isAcpRecovering: () => false,
}));
vi.mock('../acp/prompt', async original => ({
  ...await original<typeof import('../acp/prompt')>(), acpPromptSession: transport.prompt,
}));
beforeEach(() => {
  transport.save.mockReset().mockResolvedValue({});
  transport.prompt.mockReset().mockResolvedValue({ stopReason: 'end_turn' });
});

it('keeps slider changes local during a running task and applies only the last value on the next send', async () => {
  const id = 'effort-submit';
  acpChatSessionActions.setSessionMetadata(id, {
    id, provider_name: 'draft-provider', model_config: { model_name: 'draft-model' },
  } as Session);
  let finish!: (value: unknown) => void;
  transport.prompt.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const options = { getCurrentSnapshot: () => acpChatSessionStore.getSnapshot(id), onFinish: vi.fn() };
  const running = acpChatSessionController.submitMessage(id, createUserMessage('first'), options);
  render(<ModelThinkingMenu provider="draft-provider" model="draft-model" agentScope={scope} presentation="slider" deferUntilSubmit
    initialSettings={{ thinking: { options: ['low', 'medium', 'high'], value: 'high', toggle: false }, contextWindow: 32000, contextSource: 'catalog' }} />,
    { wrapper: IntlTestWrapper });
  fireEvent.click(screen.getByRole('button', { name: 'Thinking effort: High' }));
  for (const value of ['0', '2', '1']) {
    const slider = screen.getByRole('slider');
    fireEvent.pointerDown(slider, { pointerId: 1 });
    fireEvent.change(slider, { target: { value } });
    fireEvent.pointerUp(slider, { pointerId: 1 });
    await act(async () => {});
  }
  expect(transport.save).not.toHaveBeenCalled();
  expect(readThinkingDraft('draft-provider', 'draft-model', scope.draftKey)).toBe('medium');
  await acpChatSessionController.submitMessage(id, createUserMessage('blocked while running'), options);
  expect(transport.save).not.toHaveBeenCalled();
  finish({ stopReason: 'end_turn' }); await running;
  await acpChatSessionController.submitMessage(id, createUserMessage('next'), options);
  expect(transport.save).toHaveBeenCalledExactlyOnceWith({
    sessionId: id, configId: 'provider_model', value: expect.any(String),
  });
  expect(JSON.parse(transport.save.mock.calls[0][0].value)).toMatchObject({
    providerId: 'draft-provider', modelId: 'draft-model', thinkingEffort: 'medium',
  });
  expect(transport.prompt).toHaveBeenCalledTimes(2);
  expect(transport.save.mock.invocationCallOrder[0]).toBeLessThan(transport.prompt.mock.invocationCallOrder[1]);
  expect(readThinkingDraft('draft-provider', 'draft-model', scope.draftKey)).toBeUndefined();
  acpChatSessionActions.deleteSnapshot(id);
});

it('retains a failed save and a newer draft arriving during a save, isolated by provider/model', async () => {
  stageThinkingEffort('retry-provider', 'm', 'low', scope.draftKey);
  transport.save.mockRejectedValueOnce(Error('offline'));
  await expect(applySessionThinkingDraft(scope.key, 'retry-provider', 'm')).rejects.toThrow('offline');
  expect(readThinkingDraft('retry-provider', 'm', scope.draftKey)).toBe('low');
  let finish!: () => void;
  transport.save.mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve({}); }));
  const saving = applySessionThinkingDraft(scope.key, 'retry-provider', 'm');
  await waitFor(() => expect(transport.save).toHaveBeenCalledTimes(2));
  stageThinkingEffort('retry-provider', 'm', 'high', scope.draftKey);
  await applySessionThinkingDraft(scope.key, 'another-provider', 'm');
  expect(transport.save).toHaveBeenCalledTimes(2);
  finish(); await saving;
  expect(readThinkingDraft('retry-provider', 'm', scope.draftKey)).toBe('high');
  await applySessionThinkingDraft(scope.key, 'retry-provider', 'm');
  expect(readThinkingDraft('retry-provider', 'm', scope.draftKey)).toBeUndefined();
});

it('keeps every mounted composer on the saved effort even when an older settings read finishes later', async () => {
  const settings: ModelDisplaySettings = { thinking: { options: ['low', 'medium', 'high'], value: 'medium', toggle: false }, contextWindow: 32000, contextSource: 'catalog' };
  let finishRead!: (settings: ModelDisplaySettings) => void;
  const read = vi.fn(() => new Promise<ModelDisplaySettings>(resolve => { finishRead = resolve; }));
  render(<>
    <ModelThinkingMenu provider="display-provider" model="m" agentScope={scope} presentation="slider" deferUntilSubmit initialSettings={settings} />
    <ModelThinkingMenu provider="display-provider" model="m" agentScope={scope} presentation="slider" deferUntilSubmit readSettings={read} />
  </>, { wrapper: IntlTestWrapper });
  await act(async () => {
    stageThinkingEffort('display-provider', 'm', 'low', scope.draftKey);
    await applySessionThinkingDraft(scope.key, 'display-provider', 'm');
    finishRead(settings);
  });
  expect(readThinkingDraft('display-provider', 'm', scope.draftKey)).toBeUndefined();
  expect(screen.getAllByRole('button', { name: 'Thinking effort: Low' })).toHaveLength(2);
  expect(screen.queryByRole('button', { name: 'Thinking effort: Medium' })).toBeNull();
  expect(transport.save).toHaveBeenCalledTimes(1);
  expect(read).toHaveBeenCalledTimes(1);
});
