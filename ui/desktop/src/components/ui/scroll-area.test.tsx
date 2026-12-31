/* global Element */
import { createRef, useContext } from 'react';
import { act, fireEvent, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ScrollArea, type ScrollAreaHandle } from './scroll-area';
import { ScrollLayoutAnchorContext } from './scroll-follow-context';

afterEach(() => vi.unstubAllGlobals());

it('compensates a moving bottom disclosure control in the current frame and can reverse before settling', () => {
  const frames = new Map<number, FrameRequestCallback>();
  let serial = 0;
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    frames.set(++serial, callback);
    return serial;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  const flush = () => act(() => {
    const pending = [...frames.values()];
    frames.clear();
    pending.forEach(callback => callback(performance.now()));
  });
  const ref = createRef<ScrollAreaHandle>();
  const view = render(<ScrollArea ref={ref} autoScroll><button aria-expanded="true">Collapse long message</button></ScrollArea>);
  const viewport = ref.current!.viewportRef.current!;
  Object.defineProperty(viewport, 'clientHeight', { value: 500 });
  Object.defineProperty(viewport, 'scrollHeight', { value: 1500 });
  viewport.scrollTop = 1000;
  flush();
  const rect = (top: number) => ({ top, bottom: top + 24, left: 0, right: 300, width: 300, height: 24, x: 0, y: top, toJSON() {} });
  vi.spyOn(viewport, 'getBoundingClientRect').mockReturnValue(rect(0));
  const button = view.getByText('Collapse long message');
  let position = 1260;
  vi.spyOn(button, 'getBoundingClientRect').mockImplementation(() => rect(position - viewport.scrollTop));
  fireEvent.click(button);
  position = 560;
  flush();
  expect(button.getBoundingClientRect().top).toBe(260);
  expect(viewport.scrollTop).toBe(300);
  fireEvent.click(button);
  position = 1260;
  flush();
  expect(button.getBoundingClientRect().top).toBe(260);
  expect(viewport.scrollTop).toBe(1000);
  flush(); flush();
  expect(frames.size).toBe(0);
  view.unmount();
});

it('reveals a clicked chat detail only until the reader takes over', () => {
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => frames.push(callback));
  vi.stubGlobal('cancelAnimationFrame', () => {});
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  const flush = () => act(() => frames.splice(0).forEach(fn => fn(performance.now())));
  const ref = createRef<ScrollAreaHandle>();
  const view = render(
    <ScrollArea ref={ref} autoScroll>
      <div className="codepro-chat-history">
        <div data-slot="collapsible" data-state="closed">
          <button data-slot="collapsible-trigger" aria-expanded="false">Read file</button>
        </div>
      </div>
    </ScrollArea>
  );
  const viewport = ref.current!.viewportRef.current!;
  Object.defineProperty(viewport, 'clientHeight', { value: 400 });
  Object.defineProperty(viewport, 'scrollHeight', { value: 1300 });
  flush();
  const button = view.getByText('Read file');
  const row = button.parentElement!;
  viewport.scrollTop = 500;
  let height = 32;
  const rect = () => new DOMRect(0, 820 - viewport.scrollTop, 300, height);
  vi.spyOn(button, 'getBoundingClientRect').mockImplementation(rect);
  vi.spyOn(row, 'getBoundingClientRect').mockImplementation(rect);
  fireEvent.click(button);
  row.dataset.state = 'open';
  flush();
  expect(viewport.scrollTop).toBe(500);
  height = 200;
  flush();
  expect(rect().bottom).toBeLessThanOrEqual(400);
  expect(rect().top).toBeGreaterThan(0);
  fireEvent.wheel(viewport, { deltaY: -40 });
  const stopped = viewport.scrollTop;
  height = 300;
  flush();
  expect(viewport.scrollTop).toBe(stopped);
  view.unmount();
});

it('follows the latest floor after fast content or viewport growth, without leaving an idle animation', () => {
  const frames = new Map<number, FrameRequestCallback>();
  let nextFrame = 0;
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    frames.set(++nextFrame, callback);
    return nextFrame;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => { frames.delete(id); });
  const observers: Array<{ targets: Set<Element>; callback: () => void }> = [];
  vi.stubGlobal('ResizeObserver', class {
    targets = new Set<Element>();
    constructor(public callback: () => void) { observers.push(this); }
    observe(target: Element) { this.targets.add(target); }
    unobserve(target: Element) { this.targets.delete(target); }
    disconnect() { this.targets.clear(); }
  });
  const flushFrame = () => act(() => {
    const ready = [...frames.values()];
    frames.clear();
    ready.forEach(callback => callback(performance.now()));
  });
  const resize = (target: Element) => act(() => {
    observers.filter(observer => observer.targets.has(target)).forEach(observer => observer.callback());
  });
  const ref = createRef<ScrollAreaHandle>();
  const view = render(<ScrollArea ref={ref} autoScroll><p>Streaming content</p></ScrollArea>);
  const viewport = ref.current!.viewportRef.current!;
  let height = 1000, viewportHeight = 500;
  Object.defineProperty(viewport, 'scrollHeight', { get: () => height });
  Object.defineProperty(viewport, 'clientHeight', { get: () => viewportHeight });
  viewport.scrollTop = 500;
  flushFrame();
  height += 1800;
  resize(view.getByText('Streaming content').parentElement!);
  // A history prepend can paint immediately after ResizeObserver delivery.
  expect(viewport.scrollTop).toBe(2300);
  height += 400;
  resize(view.getByText('Streaming content').parentElement!);
  expect(viewport.scrollTop).toBe(2700);
  flushFrame();
  flushFrame();
  expect(viewport.scrollTop).toBe(2700);
  expect(frames.size).toBe(0);
  viewportHeight = 300;
  resize(viewport);
  flushFrame();
  flushFrame();
  expect(viewport.scrollTop).toBe(2900);
  expect(ref.current!.isFollowing).toBe(true);
  view.unmount();
  expect(frames.size).toBe(0);
});

it('pauses for a changed chat selection but lets an explicit jump resume with the old selection intact', () => {
  const ref = createRef<ScrollAreaHandle>();
  const view = render(<>
    <p>Outside text</p>
    <textarea aria-label="Composer" />
    <ScrollArea ref={ref} autoScroll><p>Selected chat text</p></ScrollArea>
  </>);
  const viewport = ref.current!.viewportRef.current!;
  viewport.scrollTo = vi.fn();
  const selection = window.getSelection()!;
  const range = document.createRange();
  range.setStart(view.getByText('Selected chat text').firstChild!, 0);
  range.setEnd(view.getByText('Selected chat text').firstChild!, 8);
  selection.removeAllRanges();
  selection.addRange(range);
  // A caret event in the composer must not consume a pending chat selection.
  fireEvent(view.getByLabelText('Composer'), new Event('selectionchange', { bubbles: true }));
  expect(ref.current!.isFollowing).toBe(true);
  fireEvent(document, new Event('selectionchange'));
  expect(ref.current!.isFollowing).toBe(false);
  act(() => ref.current!.scrollToBottom());
  fireEvent(document, new Event('selectionchange'));
  expect(ref.current!.isFollowing).toBe(true);
  expect(selection.toString()).toBe('Selected');
  range.setEnd(view.getByText('Selected chat text').firstChild!, 13);
  fireEvent(document, new Event('selectionchange'));
  expect(ref.current!.isFollowing).toBe(false);
  selection.removeAllRanges();
  fireEvent(document, new Event('selectionchange'));
  expect(ref.current!.isFollowing).toBe(false);
  act(() => ref.current!.scrollToBottom());
  range.selectNodeContents(view.getByText('Outside text'));
  selection.addRange(range);
  fireEvent(document, new Event('selectionchange'));
  expect(ref.current!.isFollowing).toBe(true);
  view.unmount();
  selection.removeAllRanges();
});

it.each([false, true])('preserves wheel direction across prepend and shrink (native anchor: %s)', (native) => {
  let hold: ((element: Element) => () => void) | null = null;
  function Content() {
    hold = useContext(ScrollLayoutAnchorContext);
    return <p>Last reply</p>;
  }
  const ref = createRef<ScrollAreaHandle>();
  const view = render(<ScrollArea ref={ref} autoScroll><Content /></ScrollArea>);
  const viewport = ref.current!.viewportRef.current!;
  let height = 640;
  Object.defineProperty(viewport, 'scrollHeight', { get: () => height });
  Object.defineProperty(viewport, 'clientHeight', { value: 500 });
  viewport.scrollTop = 140;
  fireEvent.scroll(viewport);
  fireEvent.wheel(viewport, { deltaY: -68 });

  const reply = view.getByText('Last reply');
  vi.spyOn(reply, 'getBoundingClientRect').mockImplementation(
    () => new DOMRect(0, height - 640 - viewport.scrollTop, 300, 300)
  );
  const release = hold!(reply);
  height += 2480;
  if (native) viewport.scrollTop += 2480;
  release();
  expect(viewport.scrollTop).toBe(2620);
  // Chromium can coalesce the compensation and the next gesture into one scroll event.
  fireEvent.wheel(viewport, { deltaY: -68 });
  viewport.scrollTop -= 68;
  fireEvent.scroll(viewport);
  expect(ref.current!.isFollowing).toBe(false);

  fireEvent.wheel(viewport, { deltaY: 85 });
  viewport.scrollTop = 2620;
  fireEvent.scroll(viewport);
  expect(ref.current!.isFollowing).toBe(true);
  height = 640;
  viewport.scrollTop = 139.5;
  fireEvent.scroll(viewport);
  expect(ref.current!.isFollowing).toBe(true);
  fireEvent.wheel(viewport, { deltaY: -68 });
  expect(ref.current!.isFollowing).toBe(false);
});

it('keeps the reading position before paint across prepend, hide and reflow', () => {
  const observers = new Set<() => void>();
  vi.stubGlobal('ResizeObserver', class {
    constructor(private callback: () => void) {}
    observe() { observers.add(this.callback); }
    unobserve() {}
    disconnect() { observers.delete(this.callback); }
  });
  const notifyResize = () => act(() => observers.forEach(notify => notify()));
  let hold: ((element: Element) => () => void) | null = null;
  function ReadingContent() {
    hold = useContext(ScrollLayoutAnchorContext);
    return (
      <section style={{ overflowY: 'auto' }}>
        <p>Current paragraph</p>
      </section>
    );
  }
  const ref = createRef<ScrollAreaHandle>();
  const view = render(
    <ScrollArea ref={ref} autoScroll>
      <section data-chat-turn-id="previous">
        <p>Earlier paragraph</p>
      </section>
      <ReadingContent />
    </ScrollArea>
  );
  const viewport = ref.current!.viewportRef.current!;
  Object.defineProperty(viewport, 'clientHeight', { configurable: true, value: 500 });
  Object.defineProperty(viewport, 'scrollHeight', { configurable: true, value: 3000 });
  const rect = (top: number, height = 30) => ({
    top,
    bottom: top + height,
    left: 0,
    right: 500,
    x: 0,
    y: top,
    width: 500,
    height,
    toJSON() {},
  });
  vi.spyOn(viewport, 'getBoundingClientRect').mockReturnValue(rect(0, 500));
  let offset = 350;
  const earlier = view.getByText('Earlier paragraph');
  vi.spyOn(earlier.parentElement!, 'getBoundingClientRect').mockReturnValue(rect(-500, 300));
  const measureEarlier = vi.spyOn(earlier, 'getBoundingClientRect').mockReturnValue(rect(-400));
  const paragraph = view.getByText('Current paragraph');
  // The wrapper stays fixed as earlier paragraphs reflow. Its CSS allows
  // scrolling, but it has no independent scroll range.
  vi.spyOn(paragraph.parentElement!, 'getBoundingClientRect').mockReturnValue(rect(-250, 1400));
  vi.spyOn(paragraph, 'getBoundingClientRect').mockImplementation(() =>
    rect(offset - viewport.scrollTop)
  );
  fireEvent.wheel(viewport, { deltaY: -20 });
  viewport.scrollTop = 300;
  fireEvent.scroll(viewport);
  const release = hold!(paragraph.parentElement!);
  offset += 800;
  release();
  expect(viewport.scrollTop).toBe(1100);
  expect(paragraph.getBoundingClientRect().top).toBe(50);
  expect(measureEarlier).not.toHaveBeenCalled();
  Object.defineProperty(viewport, 'clientHeight', { configurable: true, value: 0 });
  offset = 0;
  notifyResize();
  expect(viewport.scrollTop).toBe(1100);
  Object.defineProperty(viewport, 'clientHeight', { configurable: true, value: 500 });
  offset = 950;
  notifyResize();
  // The browser can paint immediately after observer delivery.
  expect(paragraph.getBoundingClientRect().top).toBe(50);
  expect(ref.current!.isFollowing).toBe(false);
});

it('keeps the file heading in place when a bottom show-more button moves down', () => {
  const observers: Array<() => void> = [];
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        observers.push(callback);
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
  const ref = createRef<ScrollAreaHandle>();
  const view = render(
    <ScrollArea ref={ref} autoScroll>
      <div data-disclosure-anchor="">
        <button data-disclosure-heading="" aria-expanded="true">
          Modified files
        </button>
        <button aria-expanded="false">Show remaining files</button>
      </div>
    </ScrollArea>
  );
  const viewport = ref.current!.viewportRef.current!;
  Object.defineProperty(viewport, 'clientHeight', { configurable: true, value: 500 });
  Object.defineProperty(viewport, 'scrollHeight', { configurable: true, value: 1500 });
  viewport.scrollTop = 250;
  const rect = (top: number) => ({
    top,
    bottom: top + 30,
    width: 500,
    height: 30,
    x: 0,
    y: top,
    left: 0,
    right: 500,
    toJSON() {},
  });
  vi.spyOn(viewport, 'getBoundingClientRect').mockReturnValue(rect(0));
  const heading = view.getByText('Modified files');
  vi.spyOn(heading, 'getBoundingClientRect').mockImplementation(() =>
    rect(320 - viewport.scrollTop)
  );
  const more = view.getByText('Show remaining files');
  const movingButton = vi.spyOn(more, 'getBoundingClientRect').mockReturnValue(rect(240));
  fireEvent.click(more);
  movingButton.mockReturnValue(rect(640));
  act(() => observers.forEach((callback) => callback()));
  expect(viewport.scrollTop).toBe(250);
  expect(heading.getBoundingClientRect().top).toBe(70);
  expect(ref.current!.isFollowing).toBe(false);
});

it('reports actual bottom after layout and scroll events without changing reading intent', () => {
  const observers: Array<{ callback: () => void; disconnect: ReturnType<typeof vi.fn> }> = [];
  vi.stubGlobal(
    'ResizeObserver',
    class {
      callback: () => void;
      disconnect = vi.fn();
      constructor(callback: () => void) {
        this.callback = callback;
        observers.push(this);
      }
      observe() {}
      unobserve() {}
    }
  );
  const ref = createRef<ScrollAreaHandle>();
  const onBottom = vi.fn(),
    onFollowing = vi.fn();
  const view = render(
    <ScrollArea ref={ref} autoScroll onBottomChange={onBottom} onScrollChange={onFollowing}>
      <details>
        <summary>Reasoning</summary>
        <p>Content</p>
      </details>
    </ScrollArea>
  );
  const viewport = ref.current!.viewportRef.current!;
  const end = viewport.querySelector('div[style="height: 1px;"]')!;
  Object.defineProperty(viewport, 'clientHeight', { configurable: true, value: 500 });
  const rect = (bottom: number) => ({
    top: 0,
    bottom,
    width: 500,
    height: bottom,
    x: 0,
    y: 0,
    left: 0,
    right: 500,
    toJSON() {},
  });
  vi.spyOn(viewport, 'getBoundingClientRect').mockReturnValue(rect(500));
  const measureEnd = vi.spyOn(end, 'getBoundingClientRect').mockReturnValue(rect(500.5));
  act(() => observers.forEach((o) => o.callback()));
  fireEvent.click(view.getByText('Reasoning'));
  expect(onFollowing).toHaveBeenLastCalledWith(false);
  expect(onBottom).toHaveBeenLastCalledWith(true);
  measureEnd.mockReturnValue(rect(800));
  act(() => observers.forEach((o) => o.callback()));
  expect(onBottom).toHaveBeenLastCalledWith(false);
  measureEnd.mockReturnValue(rect(499));
  fireEvent.scroll(viewport);
  expect(onBottom).toHaveBeenLastCalledWith(true);
  expect(onFollowing).toHaveBeenLastCalledWith(false);
  view.unmount();
  expect(observers.every((o) => o.disconnect.mock.calls.length > 0)).toBe(true);
});

it('owns browser anchoring only while following and restores it for reading or non-auto containers', () => {
  const ref = createRef<ScrollAreaHandle>();
  const view = render(
    <ScrollArea ref={ref} autoScroll>
      <details>
        <summary>Read thought</summary>
        <p>Original text</p>
      </details>
    </ScrollArea>
  );
  const viewport = ref.current!.viewportRef.current!;
  viewport.scrollTo = vi.fn();
  expect(viewport.style.overflowAnchor).toBe('none');
  fireEvent.focusIn(view.getByText('Read thought'));
  expect(ref.current!.isFollowing).toBe(false);
  expect(viewport.style.overflowAnchor).not.toBe('none');
  act(() => ref.current!.scrollToBottom());
  expect(viewport.style.overflowAnchor).toBe('none');
  view.rerender(
    <ScrollArea ref={ref} autoScroll={false}>
      <p>Static content</p>
    </ScrollArea>
  );
  expect(viewport.style.overflowAnchor).not.toBe('none');
});
