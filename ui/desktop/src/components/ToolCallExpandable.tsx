import {
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type SyntheticEvent,
} from 'react';
import { AppEvents } from '../constants/events';
import { ChevronRight } from 'lucide-react';
import { cn } from '../utils';
import { Button } from './ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from './ui/collapsible';
import { ScrollFollowingContext } from './ui/scroll-follow-context';

export interface ToolCallExpandableProps {
  compact?: boolean;
  label: ReactNode;
  // Interactive controls are siblings of the disclosure buttons, never nested buttons.
  headerAction?: ReactNode;
  headerSuffix?: ReactNode;
  icon?: ReactNode;
  accessibleName?: string;
  isStartExpanded?: boolean;
  respectToolDisplayStyle?: boolean;
  isForceExpand?: boolean;
  children: ReactNode;
  className?: string;
  storageKey?: string;
  groupHeading?: boolean;
  contentClassName?: string;
  scrollable?: boolean;
  // Keep the same content parent while live work becomes collapsible history.
  collapsible?: boolean;
  collapseOnSettle?: boolean;
  resetOnSettle?: boolean;
  autoExpandOnReading?: boolean;
  live?: boolean;
}

function readExpansion(key?: string): boolean | null {
  if (!key) return null;
  try {
    const value = window.sessionStorage.getItem(`codepro-operation:${key}`);
    return value === 'open' ? true : value === 'closed' ? false : null;
  } catch {
    return null;
  }
}

export function ToolCallExpandable({
  compact = false,
  label,
  headerAction,
  headerSuffix,
  icon,
  accessibleName,
  isStartExpanded = false,
  respectToolDisplayStyle = false,
  isForceExpand,
  children,
  className = '',
  storageKey,
  groupHeading = false,
  contentClassName,
  scrollable = true,
  collapsible = true,
  collapseOnSettle = false,
  resetOnSettle = false,
  autoExpandOnReading = true,
  live = false,
}: ToolCallExpandableProps) {
  const [expandedState, setExpanded] = useState<boolean | null>(() => readExpansion(storageKey));
  const [readingLive, setReadingLive] = useState(false);
  const [detailed, setDetailed] = useState<boolean | null>(null);
  useEffect(() => {
    if (!respectToolDisplayStyle) return;
    let disposed = false;
    let version = 0;
    const load = async (reset: boolean) => {
      const request = ++version;
      try {
        const style = await window.electron.getSetting('responseStyle');
        if (disposed || request !== version) return;
        setDetailed(style === 'detailed');
        if (reset) {
          setExpanded(null);
          if (storageKey) {
            try {
              window.sessionStorage.removeItem(`codepro-operation:${storageKey}`);
            } catch {
              /* Optional storage. */
            }
          }
        }
      } catch {
        /* Retain current presentation when settings are unavailable. */
      }
    };
    const changed = () => {
      void load(true);
    };
    void load(false);
    window.addEventListener(AppEvents.RESPONSE_STYLE_CHANGED, changed);
    return () => {
      disposed = true;
      window.removeEventListener(AppEvents.RESPONSE_STYLE_CHANGED, changed);
    };
  }, [respectToolDisplayStyle, storageKey]);
  const defaultExpanded = respectToolDisplayStyle && detailed !== null ? detailed : isStartExpanded;
  const expanded =
    !collapsible || (expandedState === null ? defaultExpanded || readingLive : expandedState);
  const hasOpened = useRef(expanded);
  if (expanded) hasOpened.current = true;
  const viewport = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const chatFollowing = useContext(ScrollFollowingContext);
  const wasSettled = useRef(collapseOnSettle);

  useLayoutEffect(() => {
    if (
      collapseOnSettle &&
      !(respectToolDisplayStyle && detailed) &&
      !wasSettled.current &&
      (resetOnSettle || (chatFollowing && expandedState !== true))
    ) {
      setExpanded(false);
      if (storageKey) {
        try {
          window.sessionStorage.setItem(`codepro-operation:${storageKey}`, 'closed');
        } catch {
          /* Storage is optional. */
        }
      }
    }
    wasSettled.current = collapseOnSettle;
  }, [
    collapseOnSettle,
    resetOnSettle,
    storageKey,
    chatFollowing,
    expandedState,
    respectToolDisplayStyle,
    detailed,
  ]);

  useEffect(() => {
    // Scrollbar dragging and keyboard navigation need not reach this element.
    // Consume the scroll owner's choice instead of detecting those gestures again.
    // Being away from the tail is temporary. It must not become a manual
    // expansion that survives returning to the latest output.
    if (chatFollowing || !autoExpandOnReading) setReadingLive(false);
    else if (!collapsible || live) setReadingLive(true);
  }, [chatFollowing, collapsible, live, autoExpandOnReading]);
  const retainReading = () => {
    // Reading live details is an explicit choice, not permission to hide them
    // when the next public block or answer arrives. Do not persist automatic state.
    if (!collapsible || live) setExpanded(true);
  };
  const retainReadingFromInteraction = (event: SyntheticEvent) => {
    // Approving a tool is part of execution, not a request to keep its history open.
    if (
      event.target instanceof window.Element &&
      event.target.closest('[data-tool-approval-actions]')
    ) {
      return;
    }
    following.current = false;
    retainReading();
  };
  const updateReadingPosition = () => {
    const element = viewport.current;
    if (!element) return;
    const selection = window.getSelection();
    const selecting =
      selection?.isCollapsed === false &&
      !!selection.anchorNode &&
      element.contains(selection.anchorNode);
    following.current =
      !selecting && element.scrollHeight - element.clientHeight - element.scrollTop <= 24;
  };

  useLayoutEffect(() => {
    // A growing live group stays at its latest operation unless the user is reading above.
    if (expanded && scrollable && (!collapsible || live) && following.current && viewport.current) {
      viewport.current.scrollTop = viewport.current.scrollHeight;
    }
  }, [children, collapsible, scrollable, live, expanded]);

  useEffect(() => {
    if (isForceExpand) setExpanded(true);
  }, [isForceExpand]);

  return (
    <Collapsible
      className={className}
      data-live-operations={compact && groupHeading && (!collapsible || live) ? '' : undefined}
      open={expanded}
      onOpenChange={(open) => {
        setExpanded(open);
        if (storageKey) {
          try {
            window.sessionStorage.setItem(
              `codepro-operation:${storageKey}`,
              open ? 'open' : 'closed'
            );
          } catch {
            /* Storage is optional; in-memory expansion still works. */
          }
        }
      }}
    >
      {!collapsible && groupHeading && (
        <div className="codepro-group-heading min-h-6 py-0.5 text-sm text-text-secondary">
          <span className={live ? 'codepro-running-label' : undefined}>{label}</span>
        </div>
      )}
      {collapsible && (
        <div
          className={
            headerAction ? cn('flex min-w-0 items-center', compact && 'gap-1.5') : undefined
          }
        >
          <CollapsibleTrigger asChild>
            <Button
              type="button"
              className={cn(
                'group w-full flex justify-start gap-1.5 items-center pr-2 transition-colors rounded-[10px] text-left hover:bg-transparent dark:hover:bg-transparent hover:text-text-primary',
                compact && 'codepro-record-trigger relative h-auto min-h-6 py-0.5 !px-0',
                headerAction && 'w-auto shrink-0'
              )}
              variant="ghost"
              aria-expanded={expanded}
              aria-label={accessibleName}
            >
              {compact && icon && (
                <span
                  className="codepro-record-icon flex w-[18px] shrink-0 items-center justify-start"
                  aria-hidden="true"
                >
                  {icon}
                </span>
              )}
              <span
                className={cn(
                  'flex items-center font-sans text-sm truncate min-w-0',
                  compact && (groupHeading ? 'codepro-group-heading' : 'codepro-secondary-label'),
                  live && 'codepro-running-label'
                )}
              >
                {label}
              </span>
              {!headerAction && (
                <ChevronRight
                  className={cn(
                    'group-hover:opacity-100 transition-transform opacity-70',
                    expanded && 'rotate-90'
                  )}
                  aria-hidden="true"
                />
              )}
            </Button>
          </CollapsibleTrigger>
          {headerAction && (
            <>
              {headerAction}
              <CollapsibleTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  tabIndex={-1}
                  aria-hidden="true"
                  className={cn(
                    'group flex h-auto min-h-7 min-w-5 items-center gap-1.5 rounded-[10px] py-1 hover:bg-transparent',
                    compact ? 'shrink-0 justify-start !px-0' : 'flex-1 justify-end px-1'
                  )}
                >
                  {headerSuffix}
                  <ChevronRight
                    className={cn(
                      'h-4 w-4 shrink-0 opacity-70 transition-transform',
                      expanded && 'rotate-90'
                    )}
                  />
                </Button>
              </CollapsibleTrigger>
            </>
          )}
        </div>
      )}
      {/* Closed rows need no content layout until the user first opens them. */}
      {hasOpened.current && (
        <CollapsibleContent className="codepro-disclosure-content">
          <div
            ref={viewport}
            tabIndex={compact && scrollable ? 0 : undefined}
            onPointerDownCapture={retainReadingFromInteraction}
            onPointerUpCapture={updateReadingPosition}
            onFocusCapture={retainReadingFromInteraction}
            onWheelCapture={(event) => {
              if (event.deltaY < 0) {
                following.current = false;
                retainReading();
              }
            }}
            onScroll={updateReadingPosition}
            className={cn(
              compact && 'codepro-operation-details',
              compact &&
                scrollable &&
                'my-1 max-h-72 overflow-y-auto overscroll-x-contain overscroll-y-auto [scrollbar-width:thin] focus-visible:outline focus-visible:outline-2 focus-visible:outline-border-primary',
              compact &&
                scrollable &&
                (groupHeading
                  ? 'codepro-process-details bg-transparent px-0 py-0.5'
                  : 'rounded-lg border border-border-primary bg-background-secondary/40 px-3 py-2'),
              contentClassName
            )}
          >
            {children}
          </div>
        </CollapsibleContent>
      )}
    </Collapsible>
  );
}
