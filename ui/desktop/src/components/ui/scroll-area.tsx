/* global Element, WheelEvent, PointerEvent */
import * as React from 'react';
import * as ScrollAreaPrimitive from '@radix-ui/react-scroll-area';

type ScrollBehavior = 'auto' | 'smooth';

import { cn } from '../../utils';
import { ScrollFollowingContext, ScrollLayoutAnchorContext } from './scroll-follow-context';

export interface ScrollAreaHandle {
  scrollToBottom: () => void;
  scrollToPosition: (options: { top: number; behavior?: ScrollBehavior }) => void;
  isAtBottom: () => boolean;
  isFollowing: boolean;
  viewportRef: React.RefObject<HTMLDivElement | null>;
}

interface ScrollAreaProps extends React.ComponentPropsWithoutRef<typeof ScrollAreaPrimitive.Root> {
  autoScroll?: boolean;
  onScrollChange?: (isAtBottom: boolean) => void;
  onBottomChange?: (isAtBottom: boolean) => void;
  /* padding needs to be passed into the container inside ScrollArea to avoid pushing the scrollbar out */
  paddingX?: number;
  paddingY?: number;
  handleScroll?: (viewport: HTMLDivElement) => void;
}

function viewportSelection(viewport: Element) {
  const selection = viewport.ownerDocument.getSelection();
  if (
    !selection || selection.isCollapsed || selection.rangeCount === 0 ||
    !selection.getRangeAt(0).intersectsNode(viewport)
  ) return null;
  return [selection.anchorNode, selection.anchorOffset, selection.focusNode, selection.focusOffset] as const;
}

function scrollsVertically(node: Element) {
  // overflow-x can make overflow-y compute to auto even for full-height prose.
  return /^(auto|scroll|overlay)$/.test(window.getComputedStyle(node).overflowY) &&
    node.scrollHeight > node.clientHeight;
}

function firstVisibleAnchor(root: Element, top: number, bottom: number): Element | null {
  // Reuse shared ancestors only for this synchronous lookup. A disclosure
  // or a resize can change the scrolling container before the next event.
  const owners = new Map<Element, Element | null>();
  const measured = new Set<Element>();
  const path: Element[] = [];
  const stableAnchor = (element: Element) => {
    let parent = element.parentElement;
    while (parent && parent !== root && !owners.has(parent)) {
      path.push(parent);
      parent = parent.parentElement;
    }
    // The outermost independent scroller owns its descendants' offsets.
    let owner = parent ? owners.get(parent) ?? null : null;
    while (path.length) {
      const node = path.pop()!;
      if (!owner && scrollsVertically(node)) owner = node;
      owners.set(node, owner);
    }
    return owner ?? element;
  };
  // Prefer actual reading content over decorative SVG paths at the viewport
  // edge: those icons can stay still while a new history heading moves prose.
  const candidates = root.querySelectorAll(
    'section[data-chat-turn-id], div[data-markdown-page][data-measured], p, pre, li, td, th, h1, h2, h3, h4'
  );
  for (let i = 0; i < candidates.length; i++) {
    const element = candidates[i];
    if (element.localName === 'section' || element.localName === 'div') {
      const bounds = element.getBoundingClientRect();
      // Measured pages contain their layout. Only skip a turn when it has
      // its own box and isn't inside an independent scrolling container.
      if (
        (bounds.bottom <= top || bounds.top >= bottom) &&
        (element.localName === 'div' || (bounds.height > 0 && stableAnchor(element) === element))
      ) {
        // Document order keeps the whole subtree together. Reading a child's
        // bounds here could force layout of a content-visibility skipped page.
        while (i + 1 < candidates.length && element.contains(candidates[i + 1])) i++;
      }
      continue;
    }
    const anchor = stableAnchor(element);
    if (anchor !== element) {
      if (measured.has(anchor)) continue;
      measured.add(anchor);
    }
    const rect = anchor.getBoundingClientRect();
    if (
      rect.width > 0 &&
      rect.height > 0 &&
      (anchor === element
        ? rect.top >= top && rect.bottom <= bottom
        : rect.bottom > top && rect.top < bottom)
    )
      return anchor;
  }
  for (const child of Array.from(root.children)) {
    const rect = child.getBoundingClientRect();
    if (rect.height === 0 || rect.width === 0 || rect.bottom <= top || rect.top >= bottom) continue;
    if (scrollsVertically(child)) return child;
    if (rect.top >= top && rect.bottom <= bottom) return child;
    const nested = firstVisibleAnchor(child, top, bottom);
    if (nested) return nested;
  }
  return null;
}

const ScrollRoot = React.memo(ScrollAreaPrimitive.Root);
const ScrollContentsContext = React.createContext<React.ReactNode>(null);
function ScrollContents() {
  return React.useContext(ScrollContentsContext);
}

const ScrollArea = React.forwardRef<ScrollAreaHandle, ScrollAreaProps>(
  (
    {
      className,
      children,
      autoScroll = false,
      onScrollChange,
      onBottomChange,
      paddingX,
      paddingY,
      handleScroll: handleScrollProp,
      ...props
    },
    ref
  ) => {
    const rootRef = React.useRef<React.ElementRef<typeof ScrollAreaPrimitive.Root>>(null);
    const viewportRef = React.useRef<HTMLDivElement>(null);
    const viewportEndRef = React.useRef<HTMLDivElement>(null);
    const contentRef = React.useRef<HTMLDivElement>(null);
    const naturalContentRef = React.useRef<HTMLDivElement>(null);
    const lastBottomRef = React.useRef<boolean | null>(null);
    const reportBottom = React.useCallback(() => {
      const viewport = viewportRef.current;
      if (!viewport) return;
      // Reading mode and visible position are independent. The end marker also
      // excludes temporary whitespace reserved by a collapsing disclosure.
      const end = viewportEndRef.current;
      const distance = end
        ? end.getBoundingClientRect().bottom -
          (viewport.getBoundingClientRect().top + viewport.clientHeight)
        : viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop;
      const atBottom = distance <= 2 && distance >= -viewport.clientHeight;
      if (lastBottomRef.current !== atBottom) {
        lastBottomRef.current = atBottom;
        onBottomChange?.(atBottom);
      }
    }, [onBottomChange]);
    const [isFollowing, setIsFollowing] = React.useState(true);
    const [isScrolled, setIsScrolled] = React.useState(false);
    const userScrolledUpRef = React.useRef(false);
    const followFrame = React.useRef<number | null>(null);
    const disclosureFrame = React.useRef<number | null>(null);
    const programmedTop = React.useRef<number | null>(null);
    const lastScrollTopRef = React.useRef(0);
    // The next wheel can arrive before Chromium delivers the compensating
    // scroll event. Compare that gesture with the position we actually wrote.
    const recordProgrammedTop = React.useCallback((top: number) => {
      programmedTop.current = top;
      lastScrollTopRef.current = top;
    }, []);
    const lastSelection = React.useRef<ReturnType<typeof viewportSelection>>(null);
    const isActivelyScrollingRef = React.useRef(false);
    const scrollTimeoutRef = React.useRef<number | null>(null);
    const disclosureAnchorRef = React.useRef<{
      element: Element;
      top: number;
      kind: 'disclosure' | 'reading' | 'layout';
      reveal?: Element | null;
    } | null>(null);

    const stopFollowingMotion = React.useCallback(() => {
      if (followFrame.current !== null) cancelAnimationFrame(followFrame.current);
      followFrame.current = null;
      programmedTop.current = null;
    }, []);

    const pauseFollowing = React.useCallback(() => {
      stopFollowingMotion();
      userScrolledUpRef.current = true;
      setIsFollowing(false);
      onScrollChange?.(false);
    }, [onScrollChange, stopFollowingMotion]);

    const syncBottom = React.useCallback(() => {
      const viewport = viewportRef.current;
      if (
        !autoScroll || !viewport || userScrolledUpRef.current ||
        disclosureAnchorRef.current || isActivelyScrollingRef.current || !viewport.clientHeight
      ) return;
      const floor = Math.max(0, viewport.scrollHeight - viewport.clientHeight);
      if (Math.abs(floor - viewport.scrollTop) >= 1) {
        viewport.scrollTop = floor;
        recordProgrammedTop(viewport.scrollTop);
      }
    }, [autoScroll, recordProgrammedTop]);

    const followBottom = React.useCallback(() => {
      if (followFrame.current !== null) return;
      followFrame.current = requestAnimationFrame(() => {
        followFrame.current = null;
        syncBottom();
      });
    }, [syncBottom]);

    React.useEffect(
      () => () => {
        stopFollowingMotion();
        if (disclosureFrame.current !== null) cancelAnimationFrame(disclosureFrame.current);
        if (scrollTimeoutRef.current !== null) clearTimeout(scrollTimeoutRef.current);
      },
      [stopFollowingMotion]
    );
    React.useEffect(() => {
      if (!autoScroll) {
        stopFollowingMotion();
        if (disclosureFrame.current !== null) cancelAnimationFrame(disclosureFrame.current);
        disclosureFrame.current = null;
      }
    }, [autoScroll, stopFollowingMotion]);

    const trackNavigation = React.useCallback(() => {
      isActivelyScrollingRef.current = true;
      if (scrollTimeoutRef.current !== null) clearTimeout(scrollTimeoutRef.current);
      scrollTimeoutRef.current = window.setTimeout(() => {
        isActivelyScrollingRef.current = false;
        scrollTimeoutRef.current = null;
        // The last chunk can arrive during a gesture. Resume without requiring
        // another chunk or resize to wake the existing following animation.
        if (autoScroll && !userScrolledUpRef.current) followBottom();
      }, 100);
    }, [autoScroll, followBottom]);

    const clearDisclosureAnchor = React.useCallback(() => {
      disclosureAnchorRef.current = null;
      if (contentRef.current) contentRef.current.style.minHeight = '';
    }, []);

    const restoreDisclosureAnchor = React.useCallback((mode: 'scroll-only' | 'reserve' = 'reserve') => {
      const anchor = disclosureAnchorRef.current;
      const viewport = viewportRef.current;
      const content = contentRef.current;
      if (!anchor || !viewport || !content) return false;
      // Retained tabs have no usable coordinates until they become visible.
      if (!viewport.clientHeight) return true;
      if (!viewport.contains(anchor.element)) {
        if (mode === 'scroll-only') return false;
        clearDisclosureAnchor();
        return false;
      }

      const bounds = viewport.getBoundingClientRect();
      const top = anchor.element.getBoundingClientRect().top - bounds.top;
      // Reveal just the growing detail, keeping its trigger visible for tall results.
      if (anchor.reveal?.matches('[data-state="open"], details[open]')) {
        const height = anchor.reveal.getBoundingClientRect().bottom - bounds.top - top;
        anchor.top = Math.min(anchor.top, Math.max(8, viewport.clientHeight - height - 16));
      }
      const scrollTop = Math.max(0, viewport.scrollTop + top - anchor.top);
      // Collapsing near the end can clamp scrollTop even with auto-follow off.
      // Retain only the space needed to keep the clicked header under the pointer.
      if (mode === 'reserve') {
        content.style.minHeight = `${Math.ceil(scrollTop + viewport.clientHeight)}px`;
      } else if (scrollTop > viewport.scrollHeight - viewport.clientHeight) {
        return false;
      }
      if (Math.abs(viewport.scrollTop - scrollTop) > 0.5) {
        viewport.scrollTop = scrollTop;
        recordProgrammedTop(viewport.scrollTop);
      } else if (anchor.kind === 'layout') {
        // Native anchoring may have already moved the viewport during prepend.
        lastScrollTopRef.current = viewport.scrollTop;
      }
      return true;
    }, [clearDisclosureAnchor, recordProgrammedTop]);

    const followDisclosure = React.useCallback(() => {
      if (disclosureFrame.current !== null || !autoScroll) return;
      let previousHeight = -1;
      let stillFrames = 0;
      const restore = () => {
        disclosureFrame.current = null;
        if (disclosureAnchorRef.current?.kind !== 'disclosure') return;
        const height = naturalContentRef.current?.getBoundingClientRect().height ?? 0;
        restoreDisclosureAnchor();
        stillFrames = Math.abs(height - previousHeight) < 0.1 ? stillFrames + 1 : 0;
        previousHeight = height;
        // Own the changing layout before ResizeObserver/paint, rather than
        // chasing each delivered resize one frame later. Stop once it settles.
        if (stillFrames < 2) disclosureFrame.current = requestAnimationFrame(restore);
        else if (disclosureAnchorRef.current) disclosureAnchorRef.current.reveal = null;
      };
      disclosureFrame.current = requestAnimationFrame(restore);
    }, [autoScroll, restoreDisclosureAnchor]);

    const holdLayoutAnchor = React.useCallback(
      (element: Element) => {
        const viewport = viewportRef.current;
        if (
          !autoScroll ||
          !viewport ||
          !viewport.contains(element) ||
          (disclosureAnchorRef.current && disclosureAnchorRef.current.kind !== 'reading')
        )
          return () => {};
        stopFollowingMotion();
        // A prepend must replace the ordinary reading anchor and compensate in
        // the committing layout effect, before the browser can paint a jump.
        // A turn wrapper may start far above view; keep the paragraph in view.
        const bounds = viewport.getBoundingClientRect();
        const readingElement =
          userScrolledUpRef.current && contentRef.current
            ? (firstVisibleAnchor(contentRef.current, bounds.top, bounds.bottom) ?? element)
            : element;
        const anchor = {
          element: readingElement,
          top: readingElement.getBoundingClientRect().top - bounds.top,
          kind: 'layout' as const,
        };
        disclosureAnchorRef.current = anchor;
        if (contentRef.current)
          contentRef.current.style.minHeight = `${Math.ceil(viewport.scrollTop + viewport.clientHeight)}px`;
        return () => {
          if (disclosureAnchorRef.current !== anchor) return;
          restoreDisclosureAnchor();
          disclosureAnchorRef.current = userScrolledUpRef.current
            ? { ...anchor, kind: 'reading' }
            : null;
          // Only a reader needs the old scroll range. Following reserved space
          // after automatic folding can put the entire final answer above view.
          if (!userScrolledUpRef.current) {
            if (contentRef.current) contentRef.current.style.minHeight = '';
            followBottom();
          }
        };
      },
      [autoScroll, followBottom, restoreDisclosureAnchor, stopFollowingMotion]
    );

    const BOTTOM_SCROLL_THRESHOLD = 200;

    const isAtBottom = React.useCallback(() => {
      if (!viewportRef.current) return false;

      const viewport = viewportRef.current;
      const { scrollHeight, scrollTop, clientHeight } = viewport;
      const distanceFromBottom = scrollHeight - scrollTop - clientHeight;

      return distanceFromBottom <= BOTTOM_SCROLL_THRESHOLD;
    }, []);

    const scrollToBottom = React.useCallback(() => {
      if (viewportRef.current) {
        // An explicit jump acknowledges the existing selection. Only a newly
        // changed selection should pause following again; never clear it here.
        lastSelection.current = viewportSelection(viewportRef.current);
        stopFollowingMotion();
        clearDisclosureAnchor();
        // Jump instantly rather than animating: a smooth programmatic scroll
        // emits intermediate scroll events that handleScroll mistakes for a
        // manual scroll-up, which disables auto-follow mid-animation.
        viewportRef.current.scrollTo({
          top: viewportRef.current.scrollHeight,
          behavior: 'auto',
        });
        // Its delayed scroll event may arrive after another chunk enlarges the
        // content. Do not mistake that programmatic jump for fresh navigation.
        recordProgrammedTop(viewportRef.current.scrollTop);
        isActivelyScrollingRef.current = false;
        // When explicitly scrolling to bottom, reset the following state
        setIsFollowing(true);
        userScrolledUpRef.current = false;
        onScrollChange?.(true);
        reportBottom();
      }
    }, [onScrollChange, clearDisclosureAnchor, stopFollowingMotion, reportBottom, recordProgrammedTop]);

    const scrollToPosition = React.useCallback(
      ({ top, behavior = 'smooth' }: { top: number; behavior?: ScrollBehavior }) => {
        if (viewportRef.current) {
          stopFollowingMotion();
          clearDisclosureAnchor();
          userScrolledUpRef.current = true;
          setIsFollowing(false);
          onScrollChange?.(false);
          trackNavigation();
          viewportRef.current.scrollTo({
            top,
            behavior,
          });
        }
      },
      [clearDisclosureAnchor, onScrollChange, stopFollowingMotion, trackNavigation]
    );

    // Expose the scroll methods to parent components
    React.useImperativeHandle(
      ref,
      () => ({
        scrollToBottom,
        scrollToPosition,
        isAtBottom,
        isFollowing,
        viewportRef,
      }),
      [scrollToBottom, scrollToPosition, isAtBottom, isFollowing]
    );

    // Handle scroll events to update isFollowing state
    const handleScroll = React.useCallback(() => {
      if (!viewportRef.current) return;

      const viewport = viewportRef.current;
      reportBottom();
      if (
        programmedTop.current !== null &&
        Math.abs(viewport.scrollTop - programmedTop.current) < 1
      ) {
        lastScrollTopRef.current = viewport.scrollTop;
        setIsScrolled(viewport.scrollTop > 0);
        handleScrollProp?.(viewport);
        return;
      }
      if (disclosureAnchorRef.current && disclosureAnchorRef.current.kind !== 'reading') {
        // Layout-generated scroll events must not resume tail following.
        lastScrollTopRef.current = viewport.scrollTop;
        setIsScrolled(viewport.scrollTop > 0);
        handleScrollProp?.(viewport);
        return;
      }
      if (!isActivelyScrollingRef.current) {
        // Browser anchoring, image loads and layout clamping can emit scroll
        // events too. Only a navigation gesture may change the reader's mode.
        lastScrollTopRef.current = viewport.scrollTop;
        setIsScrolled(viewport.scrollTop > 0);
        handleScrollProp?.(viewport);
        return;
      }
      const { scrollTop } = viewport;
      const movingDown = scrollTop > lastScrollTopRef.current;
      // Releasing older turns at the tail shrinks the scroll range. A browser
      // clamp to the new end isn't upward navigation (including fractional px).
      const movingUp = scrollTop < lastScrollTopRef.current &&
        viewport.scrollHeight - viewport.clientHeight - scrollTop > 1;
      if (contentRef.current?.style.minHeight) {
        contentRef.current.style.minHeight = `${Math.ceil(scrollTop + viewport.clientHeight)}px`;
      }
      const currentIsAtBottom = isAtBottom();

      if (scrollTop !== lastScrollTopRef.current) trackNavigation();

      lastScrollTopRef.current = scrollTop;

      // Detect if user manually scrolled up from the bottom
      if (!userScrolledUpRef.current && movingUp) {
        // user scrolled up, disabling auto-scroll
        userScrolledUpRef.current = true;
        setIsFollowing(false);
        onScrollChange?.(false);
      } else if (currentIsAtBottom && userScrolledUpRef.current && movingDown) {
        // user scrolled back to bottom
        userScrolledUpRef.current = false;
        setIsFollowing(true);
        clearDisclosureAnchor();
        onScrollChange?.(true);
      }

      if (autoScroll && userScrolledUpRef.current && contentRef.current) {
        const bounds = viewport.getBoundingClientRect();
        const element = firstVisibleAnchor(contentRef.current, bounds.top, bounds.bottom);
        disclosureAnchorRef.current = element
          ? { element, top: element.getBoundingClientRect().top - bounds.top, kind: 'reading' }
          : null;
      }

      setIsScrolled(scrollTop > 0);

      if (handleScrollProp) {
        handleScrollProp(viewport);
      }
    }, [
      autoScroll,
      isAtBottom,
      onScrollChange,
      handleScrollProp,
      clearDisclosureAnchor,
      trackNavigation,
      reportBottom,
    ]);

    React.useLayoutEffect(() => {
      reportBottom();
      const viewport = viewportRef.current;
      const content = contentRef.current;
      if (!viewport || !content || typeof ResizeObserver === 'undefined') return;
      const observer = new ResizeObserver(() => {
        // Prepended history can paint before the next animation frame.
        // Correct only the scroll offset before reporting the new position.
        if (isFollowing) syncBottom();
        reportBottom();
      });
      observer.observe(viewport);
      observer.observe(content);
      if (naturalContentRef.current) observer.observe(naturalContentRef.current);
      return () => observer.disconnect();
    }, [isFollowing, reportBottom, syncBottom]);

    // Coalesce React updates that don't resize the observed boxes.
    React.useEffect(() => {
      if (autoScroll && isFollowing && !isActivelyScrollingRef.current) followBottom();
    }, [children, autoScroll, isFollowing, followBottom]);

    React.useEffect(() => {
      if (!autoScroll) return;
      const content = contentRef.current;
      if (!content || typeof ResizeObserver === 'undefined') return;
      let frame: number | undefined;
      const observer = new ResizeObserver(() => {
        if (!disclosureAnchorRef.current) return;
        if (disclosureAnchorRef.current.kind === 'disclosure') {
          followDisclosure();
          return;
        }
        // Scroll before paint so reflow never flashes the old offset. Leave
        // changes to the observed box (including reserved space) to the frame.
        if (
          disclosureAnchorRef.current.kind === 'reading' &&
          restoreDisclosureAnchor('scroll-only') &&
          !content.style.minHeight
        ) return;
        if (frame !== undefined) return;
        frame = requestAnimationFrame(() => {
          frame = undefined;
          if (restoreDisclosureAnchor()) return;
          if (isFollowing && !userScrolledUpRef.current && !isActivelyScrollingRef.current) {
            followBottom();
          }
        });
      });
      observer.observe(content);
      if (viewportRef.current) observer.observe(viewportRef.current);
      // Reserved reading space can keep the outer box unchanged while a folded
      // or removed child disappears. Its natural size must also wake restoration.
      if (naturalContentRef.current) observer.observe(naturalContentRef.current);
      return () => {
        observer.disconnect();
        if (frame !== undefined) cancelAnimationFrame(frame);
      };
    }, [autoScroll, isFollowing, restoreDisclosureAnchor, followBottom, followDisclosure]);

    // Add scroll event listener
    React.useEffect(() => {
      const viewport = viewportRef.current;
      if (!viewport) return;

      // Reading an expanded operation must win over automatic tail following.
      // Do not cancel the wheel: nested native scrollers must retain scroll chaining.
      const handleSelection = (event: Event) => {
        // Text controls bubble caret changes to the document. Typing outside
        // this viewport neither changes its reading position nor selects prose.
        if (event.target instanceof Element && !viewport.contains(event.target)) return;
        const selection = viewportSelection(viewport);
        const previous = lastSelection.current;
        lastSelection.current = selection;
        if (autoScroll && selection && !selection.every((part, index) => part === previous?.[index])) {
          pauseFollowing();
        }
      };
      const handleWheel = (event: WheelEvent) => {
        // A real navigation gesture ends anchoring. Keep existing space until it
        // can be trimmed without clamping the user's current scroll position.
        disclosureAnchorRef.current = null;
        stopFollowingMotion();
        trackNavigation();
        if (event.deltaY < 0) pauseFollowing();
      };
      const handleDisclosure = (event: Event) => {
        const target = event.target;
        const control =
          target instanceof Element ? target.closest('summary, [aria-expanded]') : null;
        // A bottom "show more" control moves when rows appear above it.
        // Anchor the stable section heading instead of following that button.
        const element =
          control
            ?.closest('[data-disclosure-anchor]')
            ?.querySelector('[data-disclosure-heading]') ?? control;
        if (autoScroll && element && viewport.contains(element)) {
          disclosureAnchorRef.current = {
            element,
            top: element.getBoundingClientRect().top - viewport.getBoundingClientRect().top,
            kind: 'disclosure',
            reveal: control?.matches('[data-slot="collapsible-trigger"][aria-expanded="false"]')
              ? control.closest('.codepro-chat-history [data-slot="collapsible"]')
              : control?.closest('.codepro-chat-history details.codepro-disclosure:not([open])'),
          };
          // Reserve the scroll range before the default click action changes
          // layout. A ResizeObserver correction alone is one frame too late.
          if (contentRef.current) {
            contentRef.current.style.minHeight = `${Math.ceil(viewport.scrollTop + viewport.clientHeight)}px`;
          }
          pauseFollowing();
          followDisclosure();
        }
      };
      // Focusing a disclosure can scroll it into view before Space generates a
      // click on keyup. Stop the pending tail animation at focus time.
      const handleFocusIn = (event: Event) => {
        if (autoScroll && event.target instanceof Element && event.target.matches('summary, [aria-expanded]')) {
          // Allow native Tab navigation to reveal the new target. Anchor its
          // final position only when the user actually toggles it.
          disclosureAnchorRef.current = null;
          pauseFollowing();
        }
      };
      const handleNavigationKey = (event: KeyboardEvent) => {
        if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End'].includes(event.key)) {
          const target = event.target;
          if (
            target instanceof Element &&
            target.closest('input, textarea, [contenteditable="true"]')
          )
            return;
          disclosureAnchorRef.current = null;
          stopFollowingMotion();
          trackNavigation();
          if (['ArrowUp', 'PageUp', 'Home'].includes(event.key)) pauseFollowing();
        }
      };
      const handlePointerDown = (event: PointerEvent) => {
        const target = event.target;
        stopFollowingMotion();
        trackNavigation();
        // Keep an established reading anchor until actual navigation updates it.
        // A focus click by itself need not change the reader's position.
        if (
          disclosureAnchorRef.current?.kind === 'disclosure' &&
          (!(target instanceof Element) || !target.closest('summary, [aria-expanded]'))
        ) {
          disclosureAnchorRef.current = null;
        }
      };
      const handlePointerMove = (event: PointerEvent) => {
        if (event.buttons || event.pointerType === 'touch') {
          trackNavigation();
          if (viewportSelection(viewport)) pauseFollowing();
        }
      };
      const root = rootRef.current;

      viewport.addEventListener('scroll', handleScroll, { passive: true });
      viewport.addEventListener('wheel', handleWheel, { passive: true });
      viewport.addEventListener('click', handleDisclosure, true);
      viewport.addEventListener('focusin', handleFocusIn);
      viewport.addEventListener('keydown', handleNavigationKey);
      viewport.ownerDocument.addEventListener('selectionchange', handleSelection);
      root?.addEventListener('pointerdown', handlePointerDown, true);
      root?.addEventListener('pointermove', handlePointerMove, { passive: true });
      return () => {
        viewport.removeEventListener('scroll', handleScroll);
        viewport.removeEventListener('wheel', handleWheel);
        viewport.removeEventListener('click', handleDisclosure, true);
        viewport.removeEventListener('focusin', handleFocusIn);
        viewport.removeEventListener('keydown', handleNavigationKey);
        viewport.ownerDocument.removeEventListener('selectionchange', handleSelection);
        root?.removeEventListener('pointerdown', handlePointerDown, true);
        root?.removeEventListener('pointermove', handlePointerMove);
      };
    }, [autoScroll, handleScroll, pauseFollowing, stopFollowingMotion, trackNavigation, followDisclosure]);

    // A streaming transcript changes the content, not the viewport or its bars.
    // Keep the children effect above live even when the Radix frame is reused.
    const frame = React.useMemo(() => (
      <>
        <div className={cn('absolute top-0 left-0 right-0 z-10 transition-all duration-200')} />
        <ScrollAreaPrimitive.Viewport
          ref={viewportRef}
          style={autoScroll && isFollowing ? { overflowAnchor: 'none' } : undefined}
          className="h-full w-full rounded-[inherit] [&>div]:!block"
        >
          <div
            ref={contentRef}
            className={cn(paddingX ? `px-${paddingX}` : '', paddingY ? `py-${paddingY}` : '')}
          >
            <div ref={naturalContentRef}>
              <ScrollFollowingContext.Provider value={isFollowing}>
                <ScrollLayoutAnchorContext.Provider value={holdLayoutAnchor}>
                  <ScrollContents />
                </ScrollLayoutAnchorContext.Provider>
              </ScrollFollowingContext.Provider>
              {autoScroll && <div ref={viewportEndRef} style={{ height: '1px' }} />}
            </div>
          </div>
        </ScrollAreaPrimitive.Viewport>
        <ScrollBar />
        <ScrollAreaPrimitive.Corner />
      </>
    ), [autoScroll, isFollowing, paddingX, paddingY, holdLayoutAnchor]);

    return (
      <ScrollContentsContext.Provider value={children}>
        <ScrollRoot
          ref={rootRef}
          className={cn('relative overflow-hidden', className)}
          data-scrolled={isScrolled}
          {...props}
        >
          {frame}
        </ScrollRoot>
      </ScrollContentsContext.Provider>
    );
  }
);
ScrollArea.displayName = ScrollAreaPrimitive.Root.displayName;

const ScrollBar = React.forwardRef<
  React.ElementRef<typeof ScrollAreaPrimitive.ScrollAreaScrollbar>,
  React.ComponentPropsWithoutRef<typeof ScrollAreaPrimitive.ScrollAreaScrollbar>
>(({ className, orientation = 'vertical', ...props }, ref) => (
  <ScrollAreaPrimitive.ScrollAreaScrollbar
    ref={ref}
    orientation={orientation}
    className={cn(
      'flex touch-none select-none transition-colors',
      orientation === 'vertical' && 'h-full w-2.5 border-l border-l-transparent p-[1px]',
      orientation === 'horizontal' && 'h-2.5 flex-col border-t border-t-transparent p-[1px]',
      className
    )}
    {...props}
  >
    <ScrollAreaPrimitive.ScrollAreaThumb className="relative flex-1 rounded-full bg-border-primary dark:bg-background-secondary" />
  </ScrollAreaPrimitive.ScrollAreaScrollbar>
));
ScrollBar.displayName = ScrollAreaPrimitive.ScrollAreaScrollbar.displayName;

export { ScrollArea, ScrollBar };
