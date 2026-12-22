import { useEffect, useRef } from 'react';

// Keep the expanded section above the sticky save bar without stealing input focus.
export function revealSection(section: HTMLElement) {
  const viewport = section.closest<HTMLElement>('.draft-settings-scroll, .agent-team-detail-body, .agent-studio');
  if (!viewport) return;
  const footer = viewport.matches('.agent-studio')
    ? section.closest('.draft-review')?.querySelector('.draft-actions')
    : null;
  const bounds = viewport.getBoundingClientRect();
  if (!bounds.height) return;
  const top = bounds.top + 16;
  const bottom = Math.min(bounds.bottom, footer?.getBoundingClientRect().top ?? bounds.bottom) - 16;
  const rect = section.getBoundingClientRect();
  if (rect.top >= top && rect.bottom <= bottom) return;
  // Move only the clipped part. An oversized section should start at its heading.
  const offset = rect.top < top || rect.height > bottom - top
    ? rect.top - top
    : rect.bottom - bottom;
  viewport.scrollBy({ top: offset, behavior: 'instant' });
}

export function revealOpenSection(event: { currentTarget: HTMLDetailsElement }) {
  if (event.currentTarget.open) revealSection(event.currentTarget);
}

// Track only the latest opened section as its native height transition runs.
export function useRevealDisclosure() {
  const current = useRef<ResizeObserver | null>(null);
  useEffect(() => () => current.current?.disconnect(), []);
  return (event: { currentTarget: HTMLDetailsElement }) => {
    const section = event.currentTarget;
    current.current?.disconnect();
    if (!section.open) return;
    revealSection(section);
    if (typeof ResizeObserver === 'undefined') return;
    let height = section.offsetHeight;
    current.current = new ResizeObserver(() => {
      const next = section.offsetHeight;
      if (section.open && next > height) revealSection(section);
      height = next;
    });
    current.current.observe(section);
  };
}
