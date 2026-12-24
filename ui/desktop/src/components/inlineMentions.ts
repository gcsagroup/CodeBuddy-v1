import { conversationMentions } from './conversationMention';

export function selectedFileHints(body: string, files: ReadonlyMap<string, boolean>) {
  return [...files].filter(([token]) => body.includes(token))
    .map(([token, directory]) => ({ token, directory }));
}

export interface InlineMention {
  start: number;
  end: number;
  label: string;
  title: string;
  kind: 'file' | 'folder' | 'chat';
}

export function inlineMentions(text: string, selected?: ReadonlyMap<string, boolean>): InlineMention[] {
  const chats = conversationMentions(text).map(({ start, end, title }) => ({
    start, end, title, label: title, kind: 'chat' as const,
  }));
  if (!selected?.size) return chats;
  const files: InlineMention[] = [];
  for (const match of text.matchAll(/"((?:[a-z]:)?\/[^"\r\n]+)"/giu)) {
    if (!selected.has(match[0])) continue;
    const start = match.index;
    const end = start + match[0].length;
    if (chats.some(chat => chat.start < end && start < chat.end)) continue;
    const title = match[1];
    const folder = selected.get(match[0]);
    const label = title.replace(/\/$/, '').split('/').pop() || title;
    files.push({ start, end, title, label, kind: folder ? 'folder' : 'file' });
  }
  for (const file of files) {
    const parts = file.title.replace(/\/$/, '').split('/');
    let depth = 1;
    while (depth < parts.length && files.some(other => other.title !== file.title &&
      other.title.replace(/\/$/, '').endsWith('/' + file.label))) {
      file.label = parts.slice(-(++depth)).join('/');
    }
  }
  return [...chats, ...files].sort((a, b) => a.start - b.start);
}

export function previewMentions(body: string, files?: ReadonlyMap<string, boolean>) {
  if (!files) return body;
  let result = body;
  for (const m of inlineMentions(body, files).reverse()) {
    if (m.kind === 'chat') continue;
    const label = m.label.replace(/([^\p{L}\p{M}\p{N} ./-])/gu, '\\$1');
    result = result.slice(0, m.start) + '**' + label + '**' + result.slice(m.end);
  }
  return result;
}
