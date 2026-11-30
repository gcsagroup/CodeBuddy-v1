import { useId, useLayoutEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { defineMessages, useIntl } from '../i18n';
import MarkdownContent from './MarkdownContent';

const m = defineMessages({
  expand: { id: 'userMessage.expandText', defaultMessage: 'Show full message' },
  collapse: { id: 'userMessage.collapseText', defaultMessage: 'Collapse message' },
});

/** A visual preview only: copying, resending and model history keep the source. */
export function MessageTextPreview({ content }: { content: string }) {
  const intl = useIntl(), id = useId();
  const viewport = useRef<HTMLDivElement>(null), body = useRef<HTMLDivElement>(null);
  const [overflow, setOverflow] = useState(false);
  const measuredOverflow = useRef(false);
  const [expandedContent, setExpandedContent] = useState<string>();
  const expanded = expandedContent === content;
  const clipped = !expanded && overflow;
  useLayoutEffect(() => {
    const measure = () => {
      if (!expanded && viewport.current && body.current) {
        const value = body.current.scrollHeight > viewport.current.clientHeight + 1;
        if (measuredOverflow.current !== value) {
          measuredOverflow.current = value; setOverflow(value);
        }
      }
    };
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(measure);
    if (body.current) observer?.observe(body.current);
    if (viewport.current) observer?.observe(viewport.current);
    window.addEventListener('resize', measure);
    return () => { observer?.disconnect(); window.removeEventListener('resize', measure); };
  }, [content, expanded]);
  const toggle = (expanded || clipped) && <button type="button" aria-expanded={expanded} aria-controls={id}
    className="flex w-full items-center justify-center gap-1 rounded-md py-1 text-xs font-medium text-inherit opacity-80 hover:opacity-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
    onClick={() => setExpandedContent(expanded ? undefined : content)}>
    {intl.formatMessage(expanded ? m.collapse : m.expand)}{expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
  </button>;
  return <div className="min-w-0 max-w-full space-y-1">
    {clipped && <span className="sr-only">{content}</span>}
    <div id={id} ref={viewport} style={{ maxHeight: expanded ? undefined : 'min(12rem, 35vh)' }} className="overflow-hidden">
      <div ref={body} inert={clipped || undefined} aria-hidden={clipped || undefined} className="min-w-0 [overflow-wrap:anywhere]">
        <MarkdownContent content={content}
          className="!text-inherit prose-a:!text-inherit prose-headings:!text-inherit prose-strong:!text-inherit prose-em:!text-inherit prose-li:!text-inherit prose-p:!text-inherit user-message" />
      </div>
    </div>
    {toggle}
  </div>;
}
