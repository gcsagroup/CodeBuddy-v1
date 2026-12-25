import { isInlineSkillToken } from '../../../../runtime/inline-skill.mjs';
import type { InlineSkill } from '../types/message';
import { conversationMentions } from './conversationMention';

export function selectedFileHints(body: string, files: ReadonlyMap<string, boolean>) {
  return [...files].filter(([token]) => body.includes(token))
    .map(([token, directory]) => ({ token, directory }));
}

export function mentionPresentation(body: string, files: ReadonlyMap<string, boolean>, skills: InlineSkill[]) {
  const inlineFiles = selectedFileHints(body, files);
  const inlineSkills = skills.filter(skill => isInlineSkillToken(skill.name, skill.token) && body.includes(skill.token));
  return inlineFiles.length || inlineSkills.length ? {
    ...(inlineFiles.length && { inlineFiles }), ...(inlineSkills.length && { inlineSkills }),
  } : undefined;
}

export interface InlineMention {
  start: number;
  end: number;
  label: string;
  title: string;
  kind: 'file' | 'folder' | 'chat' | 'skill';
}

export function inlineMentions(text: string, selected?: ReadonlyMap<string, boolean>, skills?: InlineSkill[]): InlineMention[] {
  const chats = conversationMentions(text).map(({ start, end, title }) => ({
    start, end, title, label: title, kind: 'chat' as const,
  }));
  if (!selected?.size && !skills?.length) return chats;
  const files: InlineMention[] = [];
  for (const match of text.matchAll(/"((?:[a-z]:)?\/[^"\r\n]+)"/giu)) {
    if (!selected?.has(match[0])) continue;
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
  const mentions: InlineMention[] = [...chats, ...files];
  for (const { token, label, name } of skills ?? []) {
    if (!isInlineSkillToken(name, token)) continue;
    for (let start = text.indexOf(token); start >= 0; start = text.indexOf(token, start + token.length)) {
      const end = start + token.length;
      if (mentions.some(m => m.start < end && start < m.end)) continue;
      mentions.push({ start, end, label, title: name, kind: 'skill' });
      break;
    }
  }
  return mentions.sort((a, b) => a.start - b.start);
}

export function previewMentions(body: string, files?: ReadonlyMap<string, boolean>, skills?: InlineSkill[]) {
  if (!files && !skills?.length) return body;
  let result = body;
  for (const m of inlineMentions(body, files, skills).reverse()) {
    if (m.kind === 'chat') continue;
    const label = m.label.replace(/([^\p{L}\p{M}\p{N} ./-])/gu, '\\$1');
    const gap = m.kind === 'skill' && /\S/.test(body.charAt(m.end)) ? ' ' : '';
    result = result.slice(0, m.start) + '**' + label + '**' + gap + result.slice(m.end);
  }
  return result;
}
