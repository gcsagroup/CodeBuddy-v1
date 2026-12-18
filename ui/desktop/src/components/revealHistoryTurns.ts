// Animate a single, already-positioned snapshot. New messages and older
// turns mounted while scrolling must never restart the entrance.
export function revealHistoryTurns(viewport: HTMLElement, elapsedMs: number) {
  if (elapsedMs < 180 || !viewport.animate ||
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

  const bounds = viewport.getBoundingClientRect();
  const turns = viewport.querySelectorAll<HTMLElement>('[data-chat-turn-id]');
  const visible: HTMLElement[] = [];
  for (let i = turns.length - 1; i >= 0 && visible.length < 5; i--) {
    const rect = turns[i].getBoundingClientRect();
    if (rect.bottom <= bounds.top) break;
    if (rect.height && rect.top < bounds.bottom) visible.unshift(turns[i]);
  }

  const animations = visible.map((turn, index) => turn.animate(
    [{ opacity: 0.18, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' }],
    { duration: 225, delay: index * 72, easing: 'cubic-bezier(.22,.68,.29,1)', fill: 'backwards' }
  ));
  return () => animations.forEach(animation => animation.cancel());
}
