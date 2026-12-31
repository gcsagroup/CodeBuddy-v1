import { useLayoutEffect, useRef } from 'react';

// The centreline and width change independently. A signed width lets the
// strands cross instead of translating a fixed sinusoid across the cover.
function drawRibbon(
  ctx: globalThis.CanvasRenderingContext2D,
  width: number,
  height: number,
  time: number
) {
  ctx.clearRect(0, 0, width, height);
  const phase = time * 0.48 + 0.32 * Math.sin(time * 0.51);
  const lift = Math.sin(time * 0.72);
  const samples = 64;
  const centre = [];
  const spread = [];
  const bend = [];
  for (let i = 0; i <= samples; i++) {
    const x = i / samples;
    const angle = x * 8.3 - phase + 0.52 * Math.sin(x * 4.1 + time * 0.42);
    const swell = 0.21 + 0.045 * Math.sin(x * 5 - time * 0.63);
    centre.push(height * (0.51 - swell * Math.sin(angle) + 0.048 * Math.sin(x * 10 + time * 0.74)));
    spread.push(
      height * (0.12 * Math.cos(angle + 0.6 * lift) + 0.055 * Math.sin(x * 5.9 + time * 0.39))
    );
    bend.push(height * 0.047 * Math.sin(angle * 1.5 - time * 0.31));
  }
  const colour = ctx.createLinearGradient(0, 0, width, 0);
  colour.addColorStop(0, '#ad80f4');
  colour.addColorStop(0.48, '#8253ed');
  colour.addColorStop(1, '#9475f7');
  ctx.strokeStyle = colour;
  ctx.lineWidth = 0.85;
  for (let i = 0; i <= 26; i++) {
    const strand = i / 13 - 1;
    ctx.globalAlpha = 0.18 + 0.15 * (1 - Math.abs(strand));
    ctx.beginPath();
    for (let j = 0; j <= samples; j++) {
      const y = centre[j] + strand * spread[j] + (1 - strand * strand) * bend[j];
      ctx.lineTo((j * width) / samples, y);
    }
    ctx.stroke();
  }
}

export function StudioWave() {
  const canvas = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const el = canvas.current;
    if (!el || !window.CanvasRenderingContext2D || typeof IntersectionObserver === 'undefined')
      return;
    const ctx = el.getContext('2d');
    if (!ctx) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    let width = 0,
      height = 0,
      last = 0,
      frame = 0;
    let visible = true;

    // Use document time so switching roles or editing a draft can't rewind the wave.
    const tick = (now: number) => {
      if (now - last >= 1000 / 30 - 1) {
        drawRibbon(ctx, width, height, now / 1000);
        last = now;
      }
      frame = requestAnimationFrame(tick);
    };
    const refresh = () => {
      cancelAnimationFrame(frame);
      if (!visible || document.hidden) return;
      width = el.clientWidth;
      height = el.clientHeight;
      if (!width || !height) return;
      const scale = Math.min(window.devicePixelRatio, 2);
      const w = Math.round(width * scale);
      const h = Math.round(height * scale);
      if (el.width !== w) el.width = w;
      if (el.height !== h) el.height = h;
      ctx.setTransform(el.width / width, 0, 0, el.height / height, 0, 0);
      last = performance.now();
      drawRibbon(ctx, width, height, reduced.matches ? 0 : last / 1000);
      if (!reduced.matches) frame = requestAnimationFrame(tick);
    };
    refresh();
    const size = new ResizeObserver(refresh);
    const visibility = new IntersectionObserver(([entry]) => {
      if (visible === entry.isIntersecting) return;
      visible = entry.isIntersecting;
      refresh();
    });
    visibility.observe(el);
    size.observe(el);
    reduced.addEventListener('change', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      cancelAnimationFrame(frame);
      visibility.disconnect();
      size.disconnect();
      document.removeEventListener('visibilitychange', refresh);
      reduced.removeEventListener('change', refresh);
    };
  }, []);
  return <canvas ref={canvas} className="studio-wave" aria-hidden="true" />;
}
