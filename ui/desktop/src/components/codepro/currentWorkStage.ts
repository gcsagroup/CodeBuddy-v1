import { getToolRequests, getToolResponses, type Message } from '../../types/message';
import { isPlanTool, isProgressTool, presentedToolCall, toolTodos } from './CodeProToolContent';
import { getResponsePhase } from '../../types/responsePhase';
import { getTurnTerminalRecord } from '../../types/turnTerminal';

// Match the most recent returned action by receipt order (parallel tools can
// finish out of order). A return is not proof of success or current execution.
export function latestReturnedAction(messages: Message[], sourceId: string, confirmedOnly = false) {
  const start = messages.findIndex(m => m.id === sourceId);
  if (start < 0) return undefined;
  let returnedId: string | undefined;
  for (let i = messages.length - 1; i >= start; i--) {
    const message = messages[i];
    if (getTurnTerminalRecord(message) || (i > start && message.role === 'user' &&
        message.metadata.userVisible && !message.metadata.steer && message.content.some(c => c.type === 'text'))) break;
    if (confirmedOnly && (message.metadata.steer || getResponsePhase(message))) return;
    if (!returnedId) {
      const responses = getToolResponses(message);
      const last = responses[responses.length - 1];
      if (confirmedOnly && last) {
        const result = last.toolResult;
        if (result.status !== 'success' || !result.value || typeof result.value !== 'object' ||
            (result.value as Record<string, unknown>).isError !== false) return;
      }
      returnedId = last?.id;
    }
    if (!returnedId) continue;
    const request = getToolRequests(message).find(item => item.id === returnedId);
    if (request) return presentedToolCall(request);
  }
  return undefined;
}

// Public presentation only: never use a stage title to infer execution state.
export function currentWorkStage(messages: Message[], sourceUserMessageId?: string) {
  return currentWorkContext(messages, sourceUserMessageId, false)?.title;
}

export function currentWorkContext(
  messages: Message[],
  sourceUserMessageId?: string,
  includePlan = true
): { title: string; planned: boolean } | undefined {
  if (sourceUserMessageId !== undefined) {
    const boundary = messages.findIndex((message) => message.id === sourceUserMessageId);
    if (boundary < 0) return undefined;
    messages = messages.slice(boundary);
  }
  let start = 0;
  for (let index = messages.length - 1; index >= 0; index--) {
    const message = messages[index];
    if (
      message.role === 'user' &&
      message.metadata.userVisible &&
      !message.metadata.steer &&
      message.content.some((content) => content.type === 'text')
    ) {
      start = index;
      break;
    }
  }
  const current = messages.slice(start);
  // A formal answer/terminal is an existing presentation boundary, never inferred from prose.
  if (
    current.some((message) => {
      const boundary = getResponsePhase(message) ?? getTurnTerminalRecord(message);
      return (
        boundary &&
        (!sourceUserMessageId || boundary.source_user_message_id === sourceUserMessageId)
      );
    })
  )
    return undefined;
  const responses = new Map(
    current.flatMap(getToolResponses).map((response) => [response.id, response])
  );
  // A steer may redirect the task. Only a new plan can describe the new direction.
  let redirected = false;
  for (let index = current.length - 1; index >= 0; index--) {
    const message = current[index];
    if (message.role === 'user' && message.metadata.steer) redirected = true;
    for (const request of getToolRequests(message).reverse()) {
      const call = presentedToolCall(request);
      if (includePlan && call && ['pwsh', 'shell', 'bash', 'write', 'edit'].includes(call.name) && responses.has(request.id)) redirected = true;
      // This is the last published context, not the currently executing action.
      // The live UI scopes it to an active prompt and prioritizes host waiting/terminal states.
      if (!call || (!isProgressTool(call.name) && !(includePlan && isPlanTool(call.name)))) continue;
      const result = responses.get(request.id)?.toolResult;
      const value =
        result?.value && typeof result.value === 'object'
          ? (result.value as Record<string, unknown>)
          : result;
      if (isPlanTool(call.name)) {
        if (redirected) return undefined;
        if (call.name !== 'todo_write' && call.name !== 'todo__todo_write') continue;
        if (call.arguments.__inputPreview || result?.status !== 'success' || !value || value.isError === true)
          continue;

        const active = toolTodos(call.arguments, responses.get(request.id))
          ?.filter(todo => todo.status === 'in_progress')
          .map(todo => todo.content.replace(/\s+/g, ' ').trim())
          .filter(Boolean);
        // Keep concurrent work together instead of cycling between parallel steps.
        return active?.length ? { title: active.join(' · '), planned: true } : undefined;
      }
      if (!value || result?.status === 'error' || value.isError === true) return undefined;
      const structured = value.structuredContent as Record<string, unknown> | undefined;
      const stage = structured?.published === true ? structured.stage : undefined;
      // An update without a stage ends the previous stage instead of leaving a stale title.
      return typeof stage === 'string' && stage.trim() && [...stage].length <= 100
        ? { title: stage.trim(), planned: false }
        : undefined;
    }
  }
  return undefined;
}
