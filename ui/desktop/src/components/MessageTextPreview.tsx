import { useId, useLayoutEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { defineMessages, useIntl } from '../i18n';
import MarkdownContent from './MarkdownContent';
import './ui/disclosure.css';

const m = defineMessages({
  expand: { id: 'userMessage.expandText', defaultMessage: 'Show full message' },
  collapse: { id: 'userMessage.collapseText', defaultMessage: 'Collapse message' },
});

/** A visual preview only: copying, resending and model history keep the source. */
export function MessageTextPreview({ content }: { content: string }) {
  const intl = useIntl(), id = useId();
  const limit = useRef<HTMLDivElement>(null), body = useRef<HTMLDivElement>(null);
  const [overflow, setOverflow] = useState(false);
  const measuredOverflow = useRef(false);
  const [expandedContent, setExpandedContent] = useState<string>();
  const expanded = expandedContent === content;
  const clipped = !expanded && overflow;
  useLayoutEffect(() => {
    const measure = () => {
      if (limit.current && body.current) {
        // Measure the collapsed limit independently of the animated viewport.
        const value = body.current.scrollHeight > limit.current.clientHeight + 1;
        if (measuredOverflow.current !== value) {
          measuredOverflow.current = value; setOverflow(value);
        }
      }
    };
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(measure);
    if (body.current) observer?.observe(body.current);
    if (limit.current) observer?.observe(limit.current);
    window.addEventListener('resize', measure);
    return () => { observer?.disconnect(); window.removeEventListener('resize', measure); };
  }, [content]);
  const toggle = (expanded || clipped) && <button type="button" aria-expanded={expanded} aria-controls={id}
    className="mt-1 flex w-full items-center justify-center gap-1 rounded-md py-1 text-xs font-medium text-inherit opacity-80 hover:opacity-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
    onClick={() => setExpandedContent(expanded ? undefined : content)}>
    {intl.formatMessage(expanded ? m.collapse : m.expand)}{expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
  </button>;
  return <div className="relative min-w-0 max-w-full">
    <div ref={limit} aria-hidden="true" className="pointer-events-none invisible absolute top-0 w-0" style={{ height: 'min(12rem, 35vh)' }} />
    {clipped && <span className="sr-only">{content}</span>}
    <div id={id} style={{ maxHeight: expanded ? 'max-content' : 'min(12rem, 35vh)' }} className="codepro-disclosure-preview overflow-hidden">
      <div ref={body} inert={clipped || undefined} aria-hidden={clipped || undefined} className="min-w-0 [overflow-wrap:anywhere]">
        <MarkdownContent content={content}
          className="!text-inherit prose-a:!text-inherit prose-headings:!text-inherit prose-strong:!text-inherit prose-em:!text-inherit prose-li:!text-inherit prose-p:!text-inherit user-message" />
      </div>
    </div>
    {toggle}
  </div>;
}
