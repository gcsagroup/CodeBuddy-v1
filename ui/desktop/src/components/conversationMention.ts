// Matches the URI codec in the pinned Harness session-reference package.
function conversationUri(id: string): string {
  const bytes = new TextEncoder().encode(JSON.stringify(id));
  const payload = globalThis.btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(''))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  return `dsh-session:${payload}`;
}

export function conversationMention(id: string, title: string): string {
  const label = title.replace(/[\\\]]/g, (character) => `\\${character}`);
  return `@[${label}](${conversationUri(id)}) `;
}

// Match Harness's canonical URI check. Only sessionInfo can confirm the target.
export function conversationIdFromUri(uri: string): string | undefined {
  const payload = /^dsh-session:([A-Za-z0-9_-]+)$/.exec(uri)?.[1];
  if (!payload) return;
  try {
    const binary = globalThis.atob(payload.replace(/-/g, '+').replace(/_/g, '/'));
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    const id: unknown = JSON.parse(new TextDecoder().decode(bytes));
    return typeof id === 'string' && id.trim() && conversationUri(id) === uri ? id : undefined;
  } catch {
    return;
  }
}

// Display projection only. Harness validates and resolves the URI on submission.
export function conversationMentions(text: string) {
  return Array.from(
    text.matchAll(/@\[((?:\\.|[^\\\]])*)\]\((dsh-session:[A-Za-z0-9_-]+)\)/g),
    (match) => ({
      title: match[1].replace(/\\(.)/g, '$1'),
      uri: match[2],
      start: match.index!,
      end: match.index! + match[0].length,
    })
  );
}

export function splitConversationDraft(text: string) {
  const references = conversationMentions(text);
  let body = text;
  for (const reference of [...references].reverse()) {
    body = body.slice(0, reference.start) + body.slice(reference.end);
  }
  return {
    body: references.length ? body.trimEnd() : body,
    references: references
      .map((reference) => text.slice(reference.start, reference.end))
      .join('\n'),
  };
}

export function combineConversationDraft(body: string, references: string) {
  return references.trim() ? [body, references].filter((part) => part.trim()).join('\n') : body;
}
