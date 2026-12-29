import { useEffect, useRef } from 'react';
import { useIntl } from '../i18n';
import { cn } from '../utils';
import { panelMessages as m } from './workspacePanelMessages';

export function PanelResizeHandle({
  width,
  resizing = false,
  chatCollapsed = false,
  onWidthChange,
  onChatCollapsedChange,
  onResetWidth,
}: {
  width: number;
  resizing?: boolean;
  chatCollapsed?: boolean;
  onWidthChange?: (width: number, commit?: boolean | 'cancel') => void;
  onChatCollapsedChange?: (collapsed: boolean) => void;
  onResetWidth?: () => void;
}) {
  const intl = useIntl();
  const resizeCleanup = useRef<(() => void) | undefined>(undefined);
  useEffect(() => () => resizeCleanup.current?.(), []);
  return (
    <div
      role="separator"
      aria-label={intl.formatMessage(m.resize)}
      aria-orientation="vertical"
      aria-valuenow={Math.round(width)}
      tabIndex={0}
      className="no-drag group absolute left-0 top-0 bottom-0 z-30 w-2 cursor-col-resize touch-none outline-none"
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          e.preventDefault();
          if (chatCollapsed && e.key === 'ArrowRight') onChatCollapsedChange?.(false);
          else onWidthChange?.(width + (e.key === 'ArrowLeft' ? 32 : -32));
        } else if (e.key === 'Home') {
          e.preventDefault();
          onResetWidth?.();
        }
      }}
      onDoubleClick={onResetWidth}
      onPointerDown={(e) => {
        if (e.button !== 0 || resizeCleanup.current) return;
        e.preventDefault();
        const { pointerId } = e;
        const start = e.clientX;
        const target = e.currentTarget;
        target.setPointerCapture(pointerId);
        let requested = width;
        let moved = false;
        let frame: number | undefined;
        // eslint-disable-next-line no-undef
        const move = (event: PointerEvent) => {
          if (event.pointerId !== pointerId) return;
          if (!moved && Math.abs(start - event.clientX) < 3) return;
          moved = true;
          requested = width + start - event.clientX;
          frame ??= requestAnimationFrame(() => {
            frame = undefined;
            onWidthChange?.(requested, false);
          });
        };
        const finish = (commit: boolean) => {
          if (frame !== undefined) cancelAnimationFrame(frame);
          target.removeEventListener('pointermove', move);
          target.removeEventListener('pointerup', stop);
          target.removeEventListener('pointercancel', stop);
          target.removeEventListener('lostpointercapture', stop);
          window.removeEventListener('keydown', escape, true);
          window.removeEventListener('blur', cancel);
          resizeCleanup.current = undefined;
          if (target.hasPointerCapture?.(pointerId)) target.releasePointerCapture(pointerId);
          if (moved) onWidthChange?.(commit ? requested : width, commit || 'cancel');
        };
        // eslint-disable-next-line no-undef
        const stop = (event: PointerEvent) => {
          if (event.pointerId !== pointerId) return;
          if (moved && event.type === 'pointerup') requested = width + start - event.clientX;
          finish(event.type === 'pointerup');
        };
        // A removed handle may never receive lostpointercapture.
        const cancel = () => finish(false);
        const escape = (event: globalThis.KeyboardEvent) => {
          if (event.key !== 'Escape') return;
          event.preventDefault();
          event.stopPropagation();
          cancel();
        };
        resizeCleanup.current = cancel;
        window.addEventListener('keydown', escape, true);
        window.addEventListener('blur', cancel);
        target.addEventListener('pointermove', move);
        target.addEventListener('pointerup', stop);
        target.addEventListener('pointercancel', stop);
        target.addEventListener('lostpointercapture', stop);
      }}
    >
      <span
        aria-hidden="true"
        className={cn(
          'absolute inset-y-0 left-0 w-px bg-transparent transition-colors group-hover:bg-blue-500 group-focus-visible:bg-blue-500',
          resizing && 'bg-blue-500'
        )}
      />
    </div>
  );
}
