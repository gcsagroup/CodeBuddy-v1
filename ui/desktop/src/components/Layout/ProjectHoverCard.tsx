import { useEffect, useRef, useState, type ReactNode } from 'react';
import * as Popover from '@radix-ui/react-popover';

// Unlike a tooltip, this card contains actions and must be focusable itself.
export function ProjectHoverCard({ trigger, children, label, disabled, className }: {
  trigger: ReactNode; children: ReactNode; label: string; disabled: boolean; className: string;
}) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const cancelTimer = () => clearTimeout(timer.current);
  const focusFolder = () => anchor.current?.querySelector<HTMLElement>('button, [tabindex="0"]')?.focus({ preventScroll: true });
  const show = () => { cancelTimer(); timer.current = setTimeout(() => setOpen(true), 240); };
  const hide = () => { cancelTimer(); timer.current = setTimeout(() => setOpen(false), 180); };
  useEffect(() => {
    const close = () => { cancelTimer(); setOpen(false); };
    window.addEventListener('blur', close);
    return () => { clearTimeout(timer.current); window.removeEventListener('blur', close); };
  }, []);
  return <Popover.Root open={open && !disabled} onOpenChange={setOpen}>
    <Popover.Anchor asChild>
      <div
        ref={anchor}
        className="min-w-0 flex-1"
        onPointerEnter={show}
        onPointerLeave={hide}
        onPointerDown={cancelTimer}
        onKeyDown={event => {
          if (event.key !== 'Tab' || event.shiftKey || !open) return;
          const first = content.current?.querySelector<HTMLElement>('button:enabled, a[href], [tabindex="0"]');
          if (first) { event.preventDefault(); first.focus(); }
        }}
        onFocus={event => {
          // A pointer click should only toggle the folder, without mounting its preview.
          if (!event.target.matches(':focus-visible')) return;
          cancelTimer();
          setOpen(true);
        }}
      >
        {trigger}
      </div>
    </Popover.Anchor>
    <Popover.Portal><Popover.Content ref={content} side="right" align="start" sideOffset={8} collisionPadding={12}
      aria-label={label} className={`${className} z-[200] max-h-[var(--radix-popover-content-available-height)]`}
      onOpenAutoFocus={event => event.preventDefault()} onCloseAutoFocus={event => event.preventDefault()}
      onFocusOutside={event => {
        // The focus that opened the preview is still on its folder button.
        if (event.target instanceof Node && anchor.current?.contains(event.target)) event.preventDefault();
      }}
      onEscapeKeyDown={event => {
        if (!content.current?.contains(document.activeElement)) return;
        event.preventDefault();
        focusFolder();
        setOpen(false);
      }}
      onKeyDown={event => {
        if (event.key !== 'Tab') return;
        const items = content.current?.querySelectorAll<HTMLElement>('button:enabled, a[href], [tabindex="0"]');
        if (items && event.target !== items[event.shiftKey ? 0 : items.length - 1]) return;
        if (event.shiftKey) event.preventDefault();
        focusFolder();
      }}
      onPointerEnter={cancelTimer} onPointerLeave={hide} onFocus={cancelTimer}
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}>
      {children}
    </Popover.Content></Popover.Portal>
  </Popover.Root>;
}
