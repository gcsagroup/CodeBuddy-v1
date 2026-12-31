import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { IntlProvider } from 'react-intl';
import { IntlTestWrapper } from '../i18n/test-utils';
import type { Message } from '../types/message';
import { ConversationTimeline } from './ConversationTimeline';
import type { ScrollAreaHandle } from './ui/scroll-area';

const tooltipRenders = vi.hoisted(() => vi.fn());
vi.mock('./ui/Tooltip', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./ui/Tooltip')>();
  return { ...actual, Tooltip: (props: Parameters<typeof actual.Tooltip>[0]) => {
    tooltipRenders();
    return <actual.Tooltip {...props} />;
  } };
});

afterEach(() => vi.unstubAllGlobals());

it('highlights every visible turn including clipped edges and clears turns after scrolling away', async () => {
  let resize!: () => void;
  vi.stubGlobal('ResizeObserver', class {
    constructor(private callback: () => void) {}
    observe(element: globalThis.Element) { if (element === viewport) resize = this.callback; }
    unobserve() {}
    disconnect() {}
  });
  const viewport = document.createElement('div');
  const content = document.createElement('div');
  viewport.append(content);
  document.body.append(viewport);
  Object.defineProperty(viewport, 'clientHeight', { value: 200 });
  let gutter = 60;
  viewport.getBoundingClientRect = () => new DOMRect(240, 0, 720, 200);
  let offset = 0;
  const messages: Message[] = Array.from({ length: 8 }, (_, index) => {
    const anchor = document.createElement('section');
    anchor.dataset.chatTurnId = `turn-${index}`;
    anchor.getBoundingClientRect = () => new DOMRect(240 + gutter, index * 100 - 50 - offset, 400, 100);
    content.append(anchor);
    return {
      id: `turn-${index}`,
      role: 'user',
      created: index,
      content: [{ type: 'text', text: `Question ${index}` }],
      metadata: { userVisible: true, agentVisible: true },
    };
  });
  const handle: ScrollAreaHandle = {
    viewportRef: { current: viewport },
    scrollToBottom: vi.fn(),
    scrollToPosition: vi.fn(),
    isAtBottom: () => false,
    isFollowing: false,
  };
  const view = render(
    <ConversationTimeline
      messages={messages}
      scrollRef={{ current: handle }}
      onNavigate={vi.fn()}
    />,
    { wrapper: IntlTestWrapper }
  );
  const visibleTurns = () =>
    screen
      .getAllByRole('button')
      .map((button, index) => (button.dataset.visible === 'true' ? index : -1))
      .filter((index) => index >= 0);
  try {
    await waitFor(() => expect(visibleTurns()).toEqual([0, 1, 2]));
    const rendered = tooltipRenders.mock.calls.length;
    offset = 150;
    fireEvent.scroll(viewport);
    await waitFor(() => expect(visibleTurns()).toEqual([2, 3]));
    expect(view.container.querySelectorAll('[aria-current]')).toHaveLength(1);
    expect(tooltipRenders.mock.calls.length - rendered).toBe(4);
    fireEvent.focus(screen.getAllByRole('button')[2]);
    await screen.findByRole('tooltip');
    gutter = 26;
    resize();
    await waitFor(() => expect(screen.queryByRole('navigation')).toBeNull());
    expect(screen.queryByRole('tooltip')).toBeNull();
    gutter = 60;
    resize();
    await waitFor(() => expect(visibleTurns()).toEqual([2, 3]));
    expect(screen.queryByRole('tooltip')).toBeNull();
  } finally {
    view.unmount();
    viewport.remove();
  }
});

it('indexes visible user turns, keeps previews current and navigates by stable message id', async () => {
  const messages: Message[] = [
    {
      id: 'u1',
      role: 'user',
      created: 1,
      content: [{ type: 'text', text: 'First request' }],
      metadata: { userVisible: true, agentVisible: true },
    },
    {
      id: 'internal',
      role: 'user',
      created: 2,
      content: [{ type: 'text', text: 'Internal context' }],
      metadata: { userVisible: false, agentVisible: true },
    },
    {
      id: 'a1',
      role: 'assistant',
      created: 3,
      content: [{ type: 'text', text: 'Visible reply' }],
      metadata: { userVisible: true, agentVisible: true },
    },
    {
      id: 'u2',
      role: 'user',
      created: 4,
      content: [{ type: 'text', text: 'Second request' }],
      metadata: { userVisible: true, agentVisible: true },
    },
  ];
  const onNavigate = vi.fn();
  const view = render(
    <ConversationTimeline
      messages={messages}
      scrollRef={{ current: null }}
      onNavigate={onNavigate}
    />,
    // Keep locale context stable across rerenders to isolate background deltas.
    { wrapper: ({ children }) => <IntlProvider locale="en">{children}</IntlProvider> }
  );
  expect(screen.getAllByRole('button')).toHaveLength(2);
  expect(screen.queryByRole('button', { name: /Internal context/ })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Go to turn 1: First request' }));
  expect(onNavigate).toHaveBeenCalledWith('u1');
  fireEvent.focus(screen.getByRole('button', { name: 'Go to turn 1: First request' }));
  expect(within(await screen.findByRole('tooltip')).getByText('Visible reply')).toBeInTheDocument();
  const updated = messages.map(message => message.id === 'a1'
    ? { ...message, content: [{ type: 'text' as const, text: 'Updated reply' }] } : message);
  view.rerender(<ConversationTimeline messages={updated} scrollRef={{ current: null }} onNavigate={onNavigate} />);
  expect(within(await screen.findByRole('tooltip')).getByText('Updated reply')).toBeInTheDocument();

  // Switch away with a keyboard preview open. Background changes should be
  // visible on return, without reopening a portal or replacing the tick.
  const first = screen.getByRole('button', { name: 'Go to turn 1: First request' });
  const timeline = (active: boolean, history: Message[]) => (
    <ConversationTimeline active={active} messages={history}
      scrollRef={{ current: null }} onNavigate={onNavigate} />
  );
  view.rerender(timeline(false, updated));
  await waitFor(() => expect(screen.queryByRole('tooltip')).toBeNull());
  expect(screen.queryByRole('navigation')).toBeNull();
  const renders = tooltipRenders.mock.calls.length;
  view.rerender(timeline(false, messages));
  expect(tooltipRenders.mock.calls.length).toBe(renders);
  view.rerender(timeline(true, messages));
  expect(screen.queryByRole('tooltip')).toBeNull();
  expect(screen.getByRole('button', { name: 'Go to turn 1: First request' })).toBe(first);
  fireEvent.focus(first);
  expect(within(await screen.findByRole('tooltip')).getByText('Visible reply')).toBeInTheDocument();
});

it('keeps the last visible answer and normalizes long excerpts across whitespace boundaries', async () => {
  const message = (id: string, role: Message['role'], text: string, userVisible = true): Message => ({
    id, role, created: 1, content: [{ type: 'text', text }], metadata: { userVisible, agentVisible: true },
  });
  const question = 'Question' + ' \t\u00a0'.repeat(250) + 'continues';
  const tail = 'x'.repeat(214);
  const messages = [
    message('u1', 'user', question),
    message('a1', 'assistant', 'Earlier answer ' + 'unneeded body '.repeat(20_000)),
    message('a2', 'assistant', 'Final' + ' \n'.repeat(400) + tail + ' beyond the excerpt'),
    message('a3', 'assistant', 'Hidden result', false),
    message('a4', 'assistant', ' \n '),
    message('u2', 'user', 'Second question'),
  ];
  render(<ConversationTimeline messages={messages} scrollRef={{ current: null }} onNavigate={vi.fn()} />,
    { wrapper: IntlTestWrapper });
  const button = screen.getByRole('button', { name: 'Go to turn 1: Question continues' });
  fireEvent.focus(button);
  const tooltip = within(await screen.findByRole('tooltip'));
  expect(tooltip.getByText('Final ' + tail)).toBeInTheDocument();
  expect(tooltip.queryByText(/Earlier answer|Hidden result|beyond the excerpt/)).toBeNull();
});
