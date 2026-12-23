import { memo, useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { defineMessages, useIntl } from '../i18n';
import { getTextAndImageContent, type Message } from '../types/message';
import type { ScrollAreaHandle } from './ui/scroll-area';
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/Tooltip';
import './conversationTimeline.css';

// Rail inset (2px), full hit area (26px), and 12px clear of the text.
const minTimelineGutter = 2 + 26 + 12;

const labels = defineMessages({
  navigation: { id: 'conversationTimeline.navigation', defaultMessage: 'Conversation timeline' },
  turn: { id: 'conversationTimeline.turn', defaultMessage: 'Go to turn {number}: {text}' },
  attachment: { id: 'conversationTimeline.attachment', defaultMessage: 'Attachment message' },
  noReply: { id: 'conversationTimeline.noReply', defaultMessage: 'No reply yet' },
});

function timelinePreview(message: Message): string {
  const text = getTextAndImageContent(message).textContent.trim();
  const limit = 220;
  let preview = '';
  // Normalize only the text needed for the preview. Preserve a single space
  // when a whitespace sequence crosses a chunk boundary.
  for (let start = 0; start < text.length && preview.length < limit; start += 256) {
    const chunk = text.slice(start, start + 256).replace(/\s+/g, ' ');
    preview += preview.endsWith(' ') && chunk.startsWith(' ') ? chunk.slice(1) : chunk;
  }
  return preview.slice(0, limit);
}

export const ConversationTimeline = memo(function ConversationTimeline({
  active = true,
  messages,
  scrollRef,
  onNavigate,
}: {
  active?: boolean;
  messages: Message[];
  scrollRef: RefObject<ScrollAreaHandle | null>;
  onNavigate: (messageId: string) => void;
}) {
  const intl = useIntl();
  const railRef = useRef<HTMLElement>(null);
  const currentTickRef = useRef<HTMLButtonElement>(null);
  const [narrow, setNarrow] = useState(false);
  const [visibility, setVisibility] = useState<{ firstVisibleId?: string; visible: string[] }>({
    visible: [],
  });
  const [previewId, setPreviewId] = useState<string>();
  const onPreview = useCallback((id: string, open: boolean) => {
    if (open && railRef.current?.hidden) return;
    setPreviewId(previous => open ? id : previous === id ? undefined : previous);
  }, []);
  const turns = useMemo(() => {
    const result: Array<{ id: string; question: string; answer: string }> = [];
    let answer = '';
    // Only the last visible answer of each turn can appear in a tooltip.
    // Walking backwards leaves earlier tool output and drafts unformatted.
    for (let index = messages.length - 1; index >= 0; index--) {
      const message = messages[index];
      if (!message.metadata.userVisible) continue;
      if (
        message.role === 'user' &&
        message.id &&
        !message.content.some((part) => part.type === 'toolResponse') &&
        message.content.some((part) => part.type === 'text' || part.type === 'image')
      ) {
        result.push({ id: message.id, question: timelinePreview(message), answer });
        answer = '';
      } else if (message.role === 'assistant' && !answer) {
        answer = timelinePreview(message);
      }
    }
    return result.reverse();
  }, [messages]);

  useEffect(() => {
    if (!active) {
      setPreviewId(undefined);
      return;
    }
    const viewport = scrollRef.current?.viewportRef.current;
    if (!viewport) return;
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const bounds = viewport.getBoundingClientRect();
        const firstTurn = viewport.querySelector<HTMLElement>('[data-chat-turn-id]');
        const gutter = firstTurn ? firstTurn.getBoundingClientRect().left - bounds.left : 0;
        setNarrow(gutter < minTimelineGutter);
        if (gutter < minTimelineGutter) {
          setPreviewId(undefined);
          return;
        }
        const top = bounds.top + viewport.clientTop;
        const bottom = top + viewport.clientHeight;
        const anchors = Array.from(viewport.querySelectorAll<HTMLElement>('[data-chat-turn-id]'));
        const visible: string[] = [];
        for (const anchor of anchors) {
          const bounds = anchor.getBoundingClientRect();
          if (
            bounds.height > 0 &&
            bounds.bottom > top &&
            bounds.top < bottom &&
            anchor.dataset.chatTurnId
          ) {
            visible.push(anchor.dataset.chatTurnId);
          }
        }
        setVisibility((previous) =>
          previous.visible.length === visible.length &&
          previous.visible.every((id, index) => id === visible[index])
            ? previous
            : { firstVisibleId: visible[0], visible }
        );
      });
    };
    viewport.addEventListener('scroll', update, { passive: true });
    const resize = new ResizeObserver(update);
    resize.observe(viewport);
    // Opening a side panel can change the reading gutters at the same viewport width.
    const column = viewport.querySelector('.codepro-chat-history');
    if (column) resize.observe(column);
    // History expansion, streamed replies and disclosure changes can move turns
    // without a scroll event or a viewport resize.
    if (viewport.firstElementChild) resize.observe(viewport.firstElementChild);
    update();
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      viewport.removeEventListener('scroll', update);
    };
  }, [active, messages, scrollRef]);

  useEffect(() => {
    if (!active) return;
    const rail = railRef.current;
    const tick = currentTickRef.current;
    // While browsing the timeline, leave its scroll position under user control.
    if (!rail || !tick || rail.matches(':hover, :focus-within')) return;
    const top = tick.offsetTop;
    const bottom = top + tick.offsetHeight;
    if (top < rail.scrollTop) rail.scrollTop = top;
    else if (bottom > rail.scrollTop + rail.clientHeight) rail.scrollTop = bottom - rail.clientHeight;
  }, [active, narrow, visibility.firstVisibleId, turns.length]);

  if (narrow || turns.length < 2) return null;
  return (
    <nav hidden={!active} ref={railRef} className="conversation-timeline" aria-label={intl.formatMessage(labels.navigation)}>
      {turns.map((turn, index) => (
        <TimelineTick key={turn.id} messageId={turn.id} number={index + 1}
          question={turn.question} answer={turn.answer}
          preview={active && previewId === turn.id} onPreview={onPreview}
          current={visibility.firstVisibleId === turn.id}
          visible={visibility.visible.includes(turn.id)}
          currentTickRef={currentTickRef} onNavigate={onNavigate} />
      ))}
    </nav>
  );
}, (prev, next) =>
  // A cached chat catches up once when shown, never on background deltas.
  (prev.active === false && next.active === false) ||
  (prev.active === next.active && prev.messages === next.messages &&
    prev.scrollRef === next.scrollRef && prev.onNavigate === next.onNavigate)
);

// Scrolling and streamed replies change only a few ticks. Pass primitive preview
// values so reconstructing the turn index does not rebuild every tooltip subtree.
const TimelineTick = memo(function TimelineTick({
  messageId, number, question, answer, preview, onPreview, current, visible, currentTickRef, onNavigate,
}: {
  messageId: string;
  number: number;
  question: string;
  answer: string;
  preview: boolean;
  onPreview: (id: string, open: boolean) => void;
  current: boolean;
  visible: boolean;
  currentTickRef: RefObject<HTMLButtonElement | null>;
  onNavigate: (messageId: string) => void;
}) {
  const intl = useIntl();
  return <Tooltip delayDuration={180} open={preview} onOpenChange={open => onPreview(messageId, open)}>
    <TooltipTrigger asChild>
      <button ref={current ? currentTickRef : undefined} type="button"
        className="conversation-timeline-tick"
        aria-label={intl.formatMessage(labels.turn, {
          number, text: question || intl.formatMessage(labels.attachment),
        })}
        aria-current={current ? 'location' : undefined}
        data-visible={visible ? 'true' : undefined}
        onClick={() => onNavigate(messageId)}>
        <span />
      </button>
    </TooltipTrigger>
    <TooltipContent side="right" sideOffset={10} collisionPadding={12}
      className="conversation-timeline-preview" arrowClassName="invisible">
      <strong>{question || intl.formatMessage(labels.attachment)}</strong>
      <p>{answer || intl.formatMessage(labels.noReply)}</p>
    </TooltipContent>
  </Tooltip>;
});
