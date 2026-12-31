// An outbound projection for feedback analysis only. Preserve user input
// and tool receipts in the native journal, including their source identity.
const email = /[\w.!#$%&'*+/=?^_{|}~-]{1,64}@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,63}\b/gi;
const mobile = /(?<!\d)(?:\+?86[ -]?)?1[3-9]\d[ -]?\d{4}[ -]?\d{4}(?!\d)/g;
export const maskFeedbackContacts = text => text.replace(email, '[email removed]').replace(mobile, '[phone removed]');

export function projectFeedbackMessages(messages) {
  let changed = false;
  const projected = messages.map(message => {
    if (typeof message.content === 'string') {
      const content = maskFeedbackContacts(message.content);
      if (content === message.content) return message;
      changed = true;
      return { ...message, content };
    }
    if (!Array.isArray(message.content)) return message;
    let edited = false;
    const content = message.content.map(block => {
      if (block.type !== 'text') return block;
      const text = maskFeedbackContacts(block.text);
      if (text === block.text) return block;
      edited = true;
      return { ...block, text };
    });
    if (!edited) return message;
    changed = true;
    return { ...message, content };
  });
  return changed ? projected : messages;
}

// A contact may span several provider deltas. Project both the visible
// stream and the committed block. Never emit a dangling partial address.
export async function* maskFeedbackResponse(stream) {
  const pending = new Map();
  for await (const chunk of stream) {
    if (chunk.type === 'text-delta') {
      const text = (pending.get(chunk.index) ?? '') + chunk.text;
      const end = text.lastIndexOf('\n') + 1;
      pending.set(chunk.index, text.slice(end));
      if (end) yield { ...chunk, text: maskFeedbackContacts(text.slice(0, end)) };
    } else if (chunk.type === 'block-end' && chunk.block.type === 'text') {
      const tail = pending.get(chunk.index);
      if (tail) yield { type: 'text-delta', index: chunk.index, text: maskFeedbackContacts(tail) };
      pending.delete(chunk.index);
      yield { ...chunk, block: { ...chunk.block, text: maskFeedbackContacts(chunk.block.text) } };
    } else yield chunk;
  }
}

export function installFeedbackPrivacy(ctx, enabled) {
  return ctx.on('llm/stream', (options, next) => {
    if (!options.sessionId || !Array.isArray(options.messages) || !enabled(ctx.agents.get(options.sessionId))) return next();
    const messages = projectFeedbackMessages(options.messages);
    // Like the image projection, re-enter with a copy only on change.
    return messages === options.messages ? maskFeedbackResponse(next()) : ctx.llm.stream({ ...options, messages });
  });
}
