import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TaskLogo } from './TaskLogo';

let intersect: (ratio: number) => void;
const originalHitTest = Object.getOwnPropertyDescriptor(document, 'elementFromPoint');
const logo = () => screen.getByRole('button', { name: 'Play animation' });
const tick = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });

function show(ratio = 1) {
  act(() => intersect(ratio));
  tick(32);
}

beforeEach(() => {
  vi.useFakeTimers();
  sessionStorage.removeItem('codebuddy.newTask.logoShown');
  vi.spyOn(document, 'hasFocus').mockReturnValue(true);
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
    new DOMRect(0, 0, 90, 90)
  );
  Object.defineProperty(document, 'elementFromPoint', {
    configurable: true,
    value: () => document.querySelector('.task-logo'),
  });
  vi.stubGlobal('matchMedia', () => Object.assign(new window.EventTarget(), { matches: false }));
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(private notify: IntersectionObserverCallback) {}
      observe(target: HTMLElement) {
        intersect = (ratio) =>
          this.notify(
            [
              {
                target,
                time: performance.now(),
                rootBounds: null,
                boundingClientRect: target.getBoundingClientRect(),
                intersectionRect: target.getBoundingClientRect(),
                intersectionRatio: ratio,
                isIntersecting: ratio > 0,
              },
            ],
            this as unknown as IntersectionObserver
          );
      }
      disconnect() {}
    }
  );
});

afterEach(() => {
  cleanup();
  if (originalHitTest) Object.defineProperty(document, 'elementFromPoint', originalHitTest);
  else Reflect.deleteProperty(document, 'elementFromPoint');
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('TaskLogo', () => {
  it('keeps the orbit, intro and idle cadence independent of window focus', () => {
    const focus = vi.mocked(document.hasFocus);
    focus.mockReturnValue(false);
    render(<TaskLogo busy={false} label="Play animation" />);
    show();
    tick(3_000);
    expect(logo()).toHaveAttribute('data-active', 'true');
    expect(logo()).toHaveAttribute('data-motion', 'trace');

    focus.mockReturnValue(true);
    fireEvent(window, new Event('focus'));
    tick(500);
    focus.mockReturnValue(false);
    fireEvent(window, new Event('blur'));
    expect(logo()).toHaveAttribute('data-motion', 'trace');
    tick(11_500);
    expect(logo()).toHaveAttribute('data-active', 'true');
    expect(logo().dataset.motion).toMatch(/^(code|wink|sleep)$/);

    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    fireEvent(document, new Event('visibilitychange'));
    expect(logo()).toHaveAttribute('data-active', 'false');
    hidden.mockReturnValue(false);
    fireEvent(document, new Event('visibilitychange'));
    tick(32);
    expect(logo()).toHaveAttribute('data-active', 'true');
  });

  it('reserves the intro for the first visible, empty task and never replays on remount', () => {
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    const view = render(<TaskLogo busy={false} label="Play animation" />);
    show();
    tick(60_000);
    expect(logo()).not.toHaveAttribute('data-motion');
    view.rerender(<TaskLogo busy label="Play animation" />);
    hidden.mockReturnValue(false);
    fireEvent(document, new Event('visibilitychange'));
    show();
    tick(60_000);
    expect(logo()).not.toHaveAttribute('data-motion');

    view.rerender(<TaskLogo busy={false} label="Play animation" />);
    show();
    tick(2_500);
    expect(logo()).not.toHaveAttribute('data-motion');
    show(0);
    tick(5_000);
    expect(logo()).not.toHaveAttribute('data-motion');
    show();
    tick(2_950);
    expect(logo()).not.toHaveAttribute('data-motion');
    tick(50);
    expect(logo()).toHaveAttribute('data-motion', 'trace');
    hidden.mockReturnValue(true);
    fireEvent(document, new Event('visibilitychange'));
    expect(logo()).not.toHaveAttribute('data-motion');
    view.unmount();
    hidden.mockReturnValue(false);
    render(<TaskLogo busy={false} label="Play animation" />);
    show();
    tick(3_100);
    expect(logo()).not.toHaveAttribute('data-motion');
  });

  it('keeps the same 12 second cadence after the intro and a manual play', () => {
    render(<TaskLogo busy={false} label="Play animation" />);
    show();
    tick(3_000);
    expect(logo().dataset.motion).toBe('trace');
    for (let i = 0; i < 3; i++) {
      const previous = logo().dataset.motion;
      tick(11_950);
      expect(logo().dataset.motion).toBe(previous);
      tick(50);
      expect(logo().dataset.motion).toMatch(/^(code|wink|sleep)$/);
      expect(logo().dataset.motion).not.toBe(previous);
    }
    tick(11_000);
    const before = logo().dataset.motion;
    fireEvent.click(logo());
    const clicked = logo().dataset.motion;
    expect(clicked).not.toBe(before);
    tick(11_999);
    expect(logo().dataset.motion).toBe(clicked);
    tick(1);
    expect(logo().dataset.motion).not.toBe(clicked);
  });

  it('waits for IME composition to finish and cancels idle work when scrolled out', () => {
    render(
      <>
        <textarea />
        <TaskLogo busy={false} label="Play animation" />
      </>
    );
    const input = screen.getByRole('textbox');
    fireEvent.compositionStart(input);
    show();
    fireEvent.click(logo());
    tick(60_000);
    expect(logo()).not.toHaveAttribute('data-motion');
    fireEvent.compositionEnd(input);
    tick(2_999);
    expect(logo()).not.toHaveAttribute('data-motion');
    tick(1);
    expect(logo().dataset.motion).toBe('trace');
    tick(12_000);
    expect(logo().dataset.motion).toMatch(/^(code|wink|sleep)$/);
    show(0.2);
    tick(60_000);
    expect(logo()).not.toHaveAttribute('data-motion');
    expect(logo()).toHaveAttribute('data-active', 'false');
  });

  it('coalesces rapid presses and avoids repeating a scene even with identical random draws', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    render(<TaskLogo busy label="Play animation" />);
    show();
    fireEvent.click(logo());
    const scene = logo().dataset.motion;
    expect(scene).toMatch(/^(code|wink|sleep)$/);
    tick(100);
    fireEvent.click(logo());
    expect(logo().dataset.motion).toBe(scene);
    tick(3_000);
    fireEvent.click(logo());
    expect(logo().dataset.motion).toMatch(/^(code|wink|sleep)$/);
    expect(logo().dataset.motion).not.toBe(scene);
  });
});
