import React, { useLayoutEffect, useRef } from 'react';
import { inlineMentions, type InlineMention } from './inlineMentions';
import { ComposerTextarea } from './ChatInputCard';

// Editor offsets always refer to the canonical draft, including each whole reference.
function source(node: Node) {
  return node instanceof HTMLElement ? node.dataset.mention ?? node.textContent ?? '' : node.textContent ?? '';
}

function readEditor(editor: HTMLElement) {
  return Array.from(editor.childNodes, source).join('');
}

function offset(editor: HTMLElement, node: Node, index: number) {
  let length = 0;
  for (const [i, child] of editor.childNodes.entries()) {
    if (node === editor && index === i) break;
    if (child === node) return length + index;
    length += source(child).length;
    if (child.contains(node)) break;
  }
  return length;
}

export function editorSelection(editor: HTMLElement | null) {
  if (editor instanceof HTMLTextAreaElement) return [editor.selectionStart, editor.selectionEnd];
  const selection = window.getSelection();
  if (!editor || !selection?.rangeCount) return [0, 0];
  const range = selection.getRangeAt(0);
  return [offset(editor, range.startContainer, range.startOffset), offset(editor, range.endContainer, range.endOffset)];
}

export function setEditorCursor(
  editor: HTMLElement,
  position = editor instanceof HTMLTextAreaElement ? editor.value.length : readEditor(editor).length
) {
  if (editor instanceof HTMLTextAreaElement) return editor.setSelectionRange(position, position);
  const selection = window.getSelection();
  for (const [index, node] of editor.childNodes.entries()) {
    const length = source(node).length;
    if (position <= length) {
      if (node.nodeType === Node.TEXT_NODE) selection?.collapse(node, position);
      else selection?.collapse(editor, index + (position ? 1 : 0));
      return;
    }
    position -= length;
  }
  selection?.collapse(editor, editor.childNodes.length);
}

const icons = {
  skill: 'M12 3l2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5Z',
  file: 'M5 2h9l5 5v15H5z M14 2v6h5 M9 13h6 M9 17h4',
  folder: 'M2 5h8l2 3h10v12H2z',
  chat: 'M3 4h18v14H8l-5 4z',
};

function chip(mention: InlineMention, token: string) {
  const span = document.createElement('span');
  span.setAttribute('contenteditable', 'false');
  span.dataset.mention = token;
  span.title = mention.title;
  span.className = 'inline-flex max-w-[70%] items-center gap-1 rounded-md bg-blue-500/10 px-1.5 align-bottom text-blue-700 dark:text-blue-300';
  if (mention.kind === 'skill') span.classList.add('me-1');
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'size-3.5 shrink-0');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(svg.namespaceURI, 'path');
  path.setAttribute('d', icons[mention.kind]);
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '1.7');
  path.setAttribute('fill', 'none');
  svg.append(path);
  const label = document.createElement('span');
  label.className = 'truncate';
  label.textContent = mention.label;
  span.append(svg, label);
  return span;
}

type Props = React.HTMLAttributes<HTMLElement> & {
  skills?: import('../types/message').InlineSkill[];
  files?: ReadonlyMap<string, boolean>;
  editorRef: React.RefObject<HTMLElement | null>;
  value: string;
  placeholder?: string;
  readOnly?: boolean;
  onText: (text: string, cursor: number) => void;
};

export function InlineEditor({ files, skills, editorRef, value, onText, readOnly, className, placeholder, ...props }: Props) {
  const mentions = inlineMentions(value, files, skills);
  const rich = mentions.length > 0;
  const pendingFocus = useRef<{ editor: HTMLElement; cursor: number } | null>(null);
  const composing = useRef(false);
  useLayoutEffect(() => {
    const editor = editorRef.current;
    const previous = pendingFocus.current;
    pendingFocus.current = null;
    if (!editor || composing.current) return;
    // React can reattach the same element during composition. Only transfer
    // focus across an actual editor replacement, never rewind a live IME caret.
    let cursor = previous && previous.editor !== editor ? previous.cursor : null;
    if (rich) {
      const nodes = editor.querySelectorAll<HTMLElement>('[data-mention]');
      // Leave native editing, IME and undo intact while typing between unchanged chips.
      if (readEditor(editor) !== value || nodes.length !== mentions.length ||
          mentions.some((m, i) => nodes[i].dataset.mention !== value.slice(m.start, m.end) || nodes[i].textContent !== m.label)) {
        if (document.activeElement === editor) cursor = editorSelection(editor)[0];
        const fragment = document.createDocumentFragment();
        let index = 0;
        for (const m of mentions) {
          fragment.append(value.slice(index, m.start), chip(m, value.slice(m.start, m.end)));
          index = m.end;
        }
        fragment.append(value.slice(index));
        editor.replaceChildren(fragment);
      }
    }
    if (cursor !== null) {
      editor.focus();
      setEditorCursor(editor, cursor);
    }
  });
  const attach = React.useCallback((node: HTMLElement | null) => {
    const old = editorRef.current;
    if (!node && old && document.activeElement === old) {
      pendingFocus.current = { editor: old, cursor: editorSelection(old)[0] };
    }
    editorRef.current = node;
  }, [editorRef]);
  if (!rich) {
    const Input = className ? 'textarea' : ComposerTextarea;
    return <Input {...props} ref={attach} rows={1} className={className} placeholder={placeholder}
      readOnly={readOnly} value={value} onChange={e => onText(e.currentTarget.value, e.currentTarget.selectionStart)} />;
  }
  const copy = (event: React.ClipboardEvent<HTMLDivElement>) => {
    const [start, end] = editorSelection(event.currentTarget);
    if (start === end) return;
    event.preventDefault();
    event.clipboardData.setData('text/plain', value.slice(start, end));
    if (event.type === 'cut' && !readOnly) document.execCommand('delete');
  };
  return <div {...props} ref={attach} role="textbox" aria-multiline="true" aria-readonly={readOnly}
    contentEditable={readOnly ? false : 'plaintext-only'}
    className={(className ?? 'w-full min-w-0 flex-1 outline-none px-2 pt-2 pb-2.5 text-sm text-text-primary') + ' whitespace-pre-wrap [overflow-wrap:anywhere] overflow-y-auto'}
    onCopy={copy} onCut={copy}
    onKeyDown={event => {
      props.onKeyDown?.(event);
      if (event.defaultPrevented || readOnly || event.nativeEvent.isComposing || composing.current ||
          event.key !== 'Backspace' || event.shiftKey || event.metaKey || event.ctrlKey || event.altKey) return;
      const [start, end] = editorSelection(event.currentTarget);
      if (start !== end) return;
      const mention = mentions.find(m => m.end + 1 === start && value[m.end] === ' ');
      if (mention) {
        // Include the picker's separator in the browser's native delete/undo transaction.
        const selection = window.getSelection();
        const node = event.currentTarget.querySelectorAll('[data-mention]')[mentions.indexOf(mention)];
        if (node && selection) selection.extend(event.currentTarget, Array.from(event.currentTarget.childNodes).indexOf(node));
      }
    }}
    onCompositionStart={e => { composing.current = true; props.onCompositionStart?.(e); }}
    onCompositionEnd={e => { composing.current = false; props.onCompositionEnd?.(e); }}
    onInput={e => onText(readEditor(e.currentTarget), editorSelection(e.currentTarget)[0])}
  />;
}
