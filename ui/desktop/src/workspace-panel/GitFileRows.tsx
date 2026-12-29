import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';

// Keep native scrolling. Only the expanded diff is variable-height, so pin
// that page and reserve the measured height of collapsed rows everywhere else.
const pageSize = 24;

export function GitFileRows<T>({ items, children, as: Page = 'div', pinned, anchor }: {
  items: T[];
  children: (item: T) => ReactNode;
  as?: 'div' | 'ul';
  pinned?: T;
  anchor?: T;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(new Set<number>());
  const [focused, setFocused] = useState<number>();
  const pages = items.length > 100 && typeof IntersectionObserver !== 'undefined'
    ? Math.ceil(items.length / pageSize) : 0;
  useLayoutEffect(() => {
    const node = host.current;
    if (!node || !pages) return;
    const observer = new IntersectionObserver(entries => {
      setVisible(previous => {
        const next = new Set(previous);
        for (const entry of entries) {
          const page = Number(entry.target.getAttribute('data-page'));
          if (entry.isIntersecting) next.add(page);
          else next.delete(page);
        }
        return next;
      });
    }, { root: node.closest('.wg-pane, [data-review-viewport], [data-file-tree]'), rootMargin: '640px 0px' });
    for (const page of node.children) observer.observe(page);
    return () => observer.disconnect();
  }, [pages]);

  const measureIndex = pinned === items[0] ? 1 : 0;
  const sample = items[measureIndex];
  useLayoutEffect(() => {
    const node = host.current;
    const first = node?.firstElementChild;
    if (!node || !first) return;
    // At most one open patch. Use a different row to measure the summary.
    const row = first.children[measureIndex];
    if (!row) return;
    const measure = () => {
      const height = row.getBoundingClientRect().height;
      if (height) node.style.setProperty('--git-row-height', height + 'px');
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const resize = new ResizeObserver(measure);
    resize.observe(row);
    return () => resize.disconnect();
  }, [pages, measureIndex, sample]);

  if (!pages) return <Page>{items.map(children)}</Page>;
  const pageFor = (item?: T) => item === undefined ? -1 : Math.floor(items.indexOf(item) / pageSize);
  const selected = pageFor(pinned);
  const destination = pageFor(anchor);
  return (
    <div ref={host}>
      {Array.from({ length: pages }, (_, page) => {
        const start = page * pageSize;
        const count = Math.min(pageSize, items.length - start);
        const mounted = page === 0 || page === selected || page === destination || page === focused || visible.has(page);
        return (
          <Page key={page} data-page={page}
            onFocus={() => setFocused(page)}
            onBlur={() => setFocused(undefined)}
            style={mounted ? undefined : { height: `calc(var(--git-row-height, 34px) * ${count})` }}>
            {mounted && items.slice(start, start + count).map(children)}
          </Page>
        );
      })}
    </div>
  );
}
