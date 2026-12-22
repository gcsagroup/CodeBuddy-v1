import { describe, expect, it } from 'vitest';
import type { Message } from '../../types/message';
import { currentWorkContext, currentWorkStage, latestReturnedAction } from './currentWorkStage';

describe('current work stage', () => {
  it('uses a confirmed public stage, clears it on steer, and never reuses it on a new prompt', () => {
    const request: Message = {
      id: 'req',
      role: 'assistant',
      created: 1,
      metadata: { userVisible: true, agentVisible: true },
      content: [
        {
          type: 'toolRequest',
          id: 'progress',
          toolCall: {
            status: 'success',
            value: {
              name: 'codepro__publish_progress',
              arguments: { text: '开始核对', stage: '未确认的标题' },
            },
          },
        },
      ],
    };
    const response: Message = {
      ...request,
      id: 'response',
      role: 'user',
      content: [
        {
          type: 'toolResponse',
          id: 'progress',
          toolResult: {
            status: 'success',
            value: {
              structuredContent: { published: true, stage: '正在核对任务关联' },
              isError: false,
            },
          },
        },
      ],
    };
    const question: Message = {
      ...request,
      id: 'question',
      role: 'user',
      content: [{ type: 'text', text: '为什么？' }],
      metadata: { userVisible: true, agentVisible: true, steer: true },
    };
    expect(currentWorkStage([request])).toBeUndefined();
    expect(currentWorkStage([request, response])).toBe('正在核对任务关联');
    expect(currentWorkStage([request, response, question])).toBeUndefined();
    expect(
      currentWorkStage([
        request,
        response,
        { ...question, metadata: { userVisible: true, agentVisible: true } },
      ])
    ).toBeUndefined();
  });

  const request = (id: string, name: string, args: Record<string, unknown>): Message => ({
    id: `request-${id}`,
    role: 'assistant',
    created: 1,
    metadata: { userVisible: true, agentVisible: true },
    content: [
      {
        type: 'toolRequest',
        id,
        toolCall: {
          status: 'success',
          value: { name, arguments: args },
        },
      },
    ],
  });
  const response = (id: string, structuredContent?: Record<string, unknown>): Message => ({
    id: `response-${id}`,
    role: 'user',
    created: 2,
    metadata: { userVisible: true, agentVisible: true },
    content: [
      {
        type: 'toolResponse',
        id,
        toolResult: {
          status: 'success',
          value: { isError: false, structuredContent },
        },
      },
    ],
  });
  const origin = { ...request('origin', 'read', {}), id: 'origin', role: 'user' as const,
    content: [{ type: 'text' as const, text: 'Review the workspace' }] };
  it('shows only confirmed current steps and clears stale steps on redirection or a later command', () => {
    const todos = [
      { content: 'Read sales data', status: 'completed' },
      { content: 'Compare refunds', status: 'in_progress' },
      { content: 'Write report', status: 'pending' },
    ];
    const plan = [origin, request('plan', 'todo_write', { todos })];
    expect(currentWorkContext(plan, origin.id)).toBeUndefined();
    plan.push(response('plan'));
    expect(currentWorkContext(plan, origin.id)?.title).toBe('Compare refunds');
    expect(currentWorkStage(plan, origin.id)).toBeUndefined();
    const update = request('next', 'todo_write', { todos: [] });
    expect(currentWorkContext([...plan, update], origin.id)?.title).toBe('Compare refunds');
    expect(currentWorkContext([...plan, update, response('next')], origin.id)).toBeUndefined();
    const steer = { ...origin, id: 'steer', metadata: { ...origin.metadata, steer: true } };
    expect(currentWorkContext([...plan, steer], origin.id)).toBeUndefined();
    const run = [...plan, request('cmd', 'pwsh', {}), response('cmd')];
    expect(currentWorkContext(run, origin.id)).toBeUndefined();
    expect(latestReturnedAction(run, origin.id, true)?.name).toBe('pwsh');
    expect(latestReturnedAction([...run, steer], origin.id, true)).toBeUndefined();
  });

  it('keeps the published context across tools until the next confirmed stage', () => {
    const calls = [origin, request('a', 'read', {}), request('b', 'write', {}), response('b'), response('a')];
    expect(latestReturnedAction(calls, 'origin')?.name).toBe('read');
    expect(latestReturnedAction([...calls, { ...origin, id: 'new' }], 'origin')).toBeUndefined();
    // Ordering from session 20260928_2: published stage, data.js receipt,
    // then index.html/styles.css without another progress title.
    const messages: Message[] = [
      request('stage', 'codepro__publish_progress', { text: '开始编写数据层' }),
      response('stage', { published: true, stage: '正在编写数据层 data.js' }),
    ];
    expect(currentWorkStage(messages)).toBe('正在编写数据层 data.js');
    messages.push(request('data', 'write', { path: 'edu-demo/data.js', __inputPreview: true }));
    expect(currentWorkStage(messages)).toBe('正在编写数据层 data.js');
    messages.push(response('data'));
    expect(currentWorkStage(messages)).toBe('正在编写数据层 data.js');
    messages.push(request('html', 'write', { path: 'edu-demo/index.html' }), response('html'));
    messages.push(request('css', 'write', { path: 'edu-demo/styles.css' }), response('css'));
    expect(currentWorkStage(messages)).toBe('正在编写数据层 data.js');
    messages.push(request('next', 'codepro__publish_progress', { text: '检查页面' }));
    expect(currentWorkStage(messages)).toBeUndefined();
    messages.push(response('next', { published: true, stage: '正在检查页面' }));
    expect(currentWorkStage(messages)).toBe('正在检查页面');
  });
});
