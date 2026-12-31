import { useLayoutEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { useAgentText } from './agentMessages';

export function AgentInstructions({
  title, prompt, expandedHeight, setExpandedHeight,
}: {
  title: string;
  prompt: string;
  expandedHeight?: number;
  setExpandedHeight: (height?: number) => void;
}) {
  const agentText = useAgentText();
  const body = useRef<globalThis.HTMLParagraphElement>(null);
  const [overflow, setOverflow] = useState(false);
  const fullInstructions = expandedHeight !== undefined;
  useLayoutEffect(() => {
    const node = body.current;
    if (!node || fullInstructions) return;
    const measure = () => setOverflow(node.scrollHeight > node.clientHeight + 1);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [prompt, fullInstructions]);

  return (
    <section className="space-y-3">
      <h3 className="text-sm font-semibold">{title}</h3>
      <p ref={body}
        className={`agent-detail-instructions ${fullInstructions ? '' : 'line-clamp-6'}`}
      >
        {prompt}
      </p>
      {overflow && (
        <button
          type="button"
          className="mx-auto flex items-center justify-center gap-1.5 rounded-md px-3 py-2 text-sm font-medium text-text-secondary hover:bg-background-secondary hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-primary"
          aria-expanded={fullInstructions}
          onClick={(event) => {
            const card = event.currentTarget.closest('[role="dialog"], .studio-team-info');
            setExpandedHeight(fullInstructions ? undefined : card?.getBoundingClientRect().height);
          }}
        >
          {agentText(
            fullInstructions ? 'lessInstructions' : 'moreInstructions'
          )}
          <ChevronDown
            className={`size-3.5 transition-transform duration-200 motion-reduce:transition-none ${fullInstructions ? 'rotate-180' : ''}`}
            aria-hidden="true"
          />
        </button>
      )}
    </section>
  );
}
