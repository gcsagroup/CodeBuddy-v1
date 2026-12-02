import { isAgentLoopRequest } from '@deepseek-ai/dsh-llm';

// Bound visual input at the model projection seam. Durable messages, files and
// UI receipts stay intact; an omitted image can be loaded again with read_image.
export function projectImageContext(messages, limit = 8) {
  let count = 0;
  for (const message of messages)
    for (const block of Array.isArray(message.content) ? message.content : [])
      if (block.type === 'image') count++;
  let remaining = count - limit;
  if (remaining <= 0) return messages;
  return messages.map(message => {
    if (!remaining || !Array.isArray(message.content)) return message;
    let changed = false;
    const content = message.content.map(block => {
      if (block.type !== 'image' || !remaining) return block;
      remaining--;
      changed = true;
      return { type: 'text', text: `[Earlier image omitted (${limit}-image request limit); original retained, not a generation failure. Use read_image on its recorded path if needed. Do not regenerate.]` };
    });
    return changed ? { ...message, content } : message;
  });
}

export function installImageContextProjection(ctx) {
  return ctx.on('llm/stream', (options, next) => {
    if (!isAgentLoopRequest(options) || !Array.isArray(options.messages)) return next();
    const messages = projectImageContext(options.messages);
    return messages === options.messages ? next() : ctx.llm.stream({ ...options, messages });
  });
}
