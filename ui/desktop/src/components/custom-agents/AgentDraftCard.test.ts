import { expect, it } from 'vitest';
import { agentDraftReceipt } from './AgentDraftCard';
import type { ToolRequestMessageContent, ToolResponseMessageContent } from '../../types/message';
const request = {
  type: 'toolRequest',
  id: 'legacy-call',
  metadata: { extensionName: 'harness' },
  toolCall: { status: 'success', value: { name: 'propose_agent_configuration', arguments: {} } },
} as ToolRequestMessageContent;
const response = {
  type: 'toolResponse',
  id: 'legacy-call',
  metadata: { extensionName: 'harness' },
  toolResult: {
    status: 'success',
    value: {
      structuredContent: {
        candidateId: 'legacy-draft',
        revision: 1,
        status: 'pending',
        name: 'Legacy draft',
        newAgents: 1,
        newTeams: 0,
      },
    },
  },
} as ToolResponseMessageContent;
it('opens historical native proposal receipts through a source-checked Host lookup', () => {
  expect(agentDraftReceipt(request, response, 'root')?.reference).toEqual({
    id: 'legacy-draft',
    source: { sessionId: 'root', callId: 'legacy-call' },
  });
});
it('rejects same-name external tools, failed responses and cross-chat receipts', () => {
  expect(
    agentDraftReceipt({ ...request, metadata: { extensionName: 'external' } }, response, 'root')
  ).toBeUndefined();
  expect(
    agentDraftReceipt(request, { ...response, toolResult: { status: 'error' } }, 'root')
  ).toBeUndefined();
  expect(
    agentDraftReceipt(
      request,
      {
        ...response,
        toolResult: {
          status: 'success',
          value: {
            structuredContent: {
              candidateId: 'legacy-draft',
              revision: 1,
              status: 'pending',
              name: 'Legacy draft',
              newAgents: 1,
              newTeams: 0,
              kind: 'agent_configuration_draft',
              version: 1,
              source: { sessionId: 'other', callId: 'legacy-call' },
            },
          },
        },
      },
      'root'
    )
  ).toBeUndefined();
});

it('pairs a native result with its trusted request when ACP only puts identity on the request', () => {
  const nativeRequest = {
    ...request,
    toolCall: { status: 'success', value: { name: 'propose_custom_agent', arguments: {} } },
  } as ToolRequestMessageContent;
  const nativeResponse = {
    ...response,
    metadata: undefined,
    toolResult: {
      status: 'success',
      value: {
        structuredContent: {
          candidateId: 'new-draft',
          revision: 1,
          status: 'pending',
          name: 'New draft',
          newAgents: 1,
          newTeams: 0,
          kind: 'agent_configuration_draft',
          version: 1,
          source: { sessionId: 'root', callId: request.id },
        },
      },
    },
  } as ToolResponseMessageContent;
  expect(agentDraftReceipt(nativeRequest, nativeResponse, 'root')?.reference.id).toBe('new-draft');
  expect(
    agentDraftReceipt({ ...nativeRequest, metadata: undefined }, nativeResponse, 'root')
  ).toBeUndefined();
  expect(
    agentDraftReceipt(nativeRequest, { ...nativeResponse, id: 'unrelated' }, 'root')
  ).toBeUndefined();
});
