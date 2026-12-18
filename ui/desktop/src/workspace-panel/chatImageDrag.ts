import type { PointerEvent as ReactPointerEvent } from 'react';
import { ATTACH_WORKSPACE_IMAGE, openWorkspaceFile, type WorkspaceFileTarget } from './workspaceFilePanel';

// Keep internal drags inside the renderer. External files still use native drop.
// Never interpret paths, HTML or links supplied by an external drag as workspace references.
export function chatImageDrag(source?: WorkspaceFileTarget | string) {
  if (!source || (typeof source === 'string' && !source.startsWith('data:image/'))) return {};
  return {
    draggable: false,
    onPointerDown(event: ReactPointerEvent<globalThis.HTMLImageElement>) {
      if (event.button !== 0 || event.pointerType === 'touch' || !event.isPrimary) return;
      const { currentTarget: image, clientX, clientY, pointerId } = event;
      const controller = new AbortController();
      const options = { signal: controller.signal, capture: true };
      let ghost: globalThis.HTMLImageElement | undefined;
      let target: HTMLElement | null = null;
      const clear = () => {
        controller.abort();
        ghost?.remove();
        target?.removeAttribute('data-image-hover');
      };
      const move = (e: globalThis.PointerEvent) => {
        if (e.pointerId !== pointerId) return;
        if (!image.isConnected) return clear();
        if (!ghost) {
          if (Math.hypot(e.clientX - clientX, e.clientY - clientY) < 5) return;
          ghost = new window.Image();
          ghost.src = image.src;
          ghost.alt = '';
          ghost.style.cssText = 'position:fixed;left:0;top:0;pointer-events:none;z-index:9999;width:68px;height:52px;object-fit:contain;opacity:.85;border-radius:6px';
          document.body.append(ghost);
        }
        ghost.style.transform = 'translate(' + (e.clientX + 10) + 'px,' + (e.clientY + 10) + 'px)';
        const next = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-image-session]') ?? null;
        if (next !== target) {
          target?.removeAttribute('data-image-hover');
          target = next;
          target?.setAttribute('data-image-hover', 'true');
        }
      };
      window.addEventListener('pointermove', move, options);
      window.addEventListener('pointercancel', clear, options);
      window.addEventListener('blur', clear, { signal: controller.signal });
      window.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          clear();
        }
      }, options);
      window.addEventListener('pointerup', (e) => {
        if (e.pointerId !== pointerId) return;
        move(e);
        clear();
        if (!target || !image.isConnected) return;
        const sessionId = target.dataset.imageSession || null;
        if (typeof source === 'string') {
          window.dispatchEvent(new CustomEvent(ATTACH_WORKSPACE_IMAGE, {
            detail: { sessionId, dataUrl: source, name: 'image' },
          }));
        } else if (source.sessionId === sessionId) {
          openWorkspaceFile({ ...source, action: 'add-to-chat' });
        }
      }, options);
    },
  };
}
