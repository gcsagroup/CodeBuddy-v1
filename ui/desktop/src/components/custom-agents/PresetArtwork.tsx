import { createContext, useContext, useEffect, useRef } from 'react';
import { springValue } from 'framer-motion';
import { portraitURL } from './partnerPortrait';

type Artwork = { avatar: string; icon: number };

// IDs survive localization, reordering and old session snapshots. Emoji alone are not identities.
export const presetArtwork = new Map<string, Artwork>([
  ['99e4f2a0-20aa-4ed6-b5c1-44405f0b2de1', { avatar: '🤖', icon: 0 }],
  ['99e4f2a0-20aa-4ed6-b5c1-44405f0b2de2', { avatar: '🦊', icon: 1 }],
  ['99e4f2a0-20aa-4ed6-b5c1-44405f0b2de3', { avatar: '🎨', icon: 2 }],
  ['99e4f2a0-20aa-4ed6-b5c1-44405f0b2de4', { avatar: '🌱', icon: 3 }],
  ['99e4f2a0-20aa-4ed6-b5c1-44405f0b2de5', { avatar: '🔬', icon: 4 }],
  ['99e4f2a0-20aa-4ed6-b5c1-44405f0b2de6', { avatar: '📚', icon: 5 }],
  ['99e4f2a0-20aa-4ed6-b5c1-44405f0b2de7', { avatar: '🧭', icon: 6 }],
  ['99e4f2a0-20aa-4ed6-b5c1-44405f0b2de8', { avatar: '🧠', icon: 7 }],
  ['99e4f2a0-20aa-4ed6-b5c1-44405f0b2de9', { avatar: '🔬', icon: 8 }],
  ['99e4f2a0-20aa-4ed6-b5c1-44405f0b2dea', { avatar: '🦉', icon: 9 }],
  ['99e4f2a0-20aa-4ed6-b5c1-44405f0b2deb', { avatar: '🌍', icon: 10 }],
  ['99e4f2a0-20aa-4ed6-b5c1-44405f0b2dec', { avatar: '📊', icon: 11 }],
  ['99e4f2a0-20aa-4ed6-b5c1-44405f0b2ded', { avatar: '🧑‍🏫', icon: 12 }],
  ['99e4f2a0-20aa-4ed6-b5c1-44405f0b2dee', { avatar: '🛠️', icon: 13 }],
  ['99e4f2a0-20aa-4ed6-b5c1-44405f0b2def', { avatar: '🐧', icon: 14 }],
  ['99e4f2a0-20aa-4ed6-b5c1-44405f0b2df0', { avatar: '🐳', icon: 15 }],
  ['99e4f2a0-20aa-4ed6-b5c1-44405f0b2df1', { avatar: '🦊', icon: 16 }],
  ['99e4f2a0-20aa-4ed6-b5c1-44405f0b2df2', { avatar: '🧭', icon: 17 }],
  ['99e4f2a0-20aa-4ed6-b5c1-44405f0b2df3', { avatar: '🐝', icon: 18 }],
  ['99e4f2a0-20aa-4ed6-b5c1-44405f0b2df4', { avatar: '💡', icon: 19 }],
  ['99e4f2a0-20aa-4ed6-b5c1-44405f0b2df5', { avatar: '🐙', icon: 20 }],
  ['99e4f2a0-20aa-4ed6-b5c1-44405f0b2df6', { avatar: '📚', icon: 21 }],
  ['99e4f2a0-20aa-4ed6-b5c1-44405f0b2df7', { avatar: '🧠', icon: 22 }],
  ['99e4f2a0-20aa-4ed6-b5c1-44405f0b2df8', { avatar: '💼', icon: 23 }],
  ['99e4f2a0-20aa-4ed6-b5c1-44405f0b2df9', { avatar: '🧑‍💻', icon: 24 }],
  ['99e4f2a0-20aa-4ed6-b5c1-44405f0b2dfa', { avatar: '📊', icon: 25 }],
  ['99e4f2a0-20aa-4ed6-b5c1-44405f0b2dfb', { avatar: '🔬', icon: 26 }],
  ['99e4f2a0-20aa-4ed6-b5c1-44405f0b2dfc', { avatar: '🌍', icon: 27 }],
  ['99e4f2a0-20aa-4ed6-b5c1-44405f0b2dfd', { avatar: '🎨', icon: 28 }],
  ['99e4f2a0-20aa-4ed6-b5c1-44405f0b2dfe', { avatar: '🎵', icon: 29 }],
  ['99e4f2a0-20aa-4ed6-b5c1-44405f0b2dff', { avatar: '🧑‍🔬', icon: 30 }],
  ['99e4f2a0-20aa-4ed6-b5c1-44405f0b2e00', { avatar: '✨', icon: 31 }],
  ['99e4f2a0-20aa-4ed6-b5c1-44405f0b2e01', { avatar: '🌱', icon: 32 }],
  ['99e4f2a0-20aa-4ed6-b5c1-44405f0b2e02', { avatar: '🎯', icon: 33 }],
  ['99e4f2a0-20aa-4ed6-b5c1-44405f0b2e03', { avatar: '🐬', icon: 34 }],
  ['842317d0-686a-4aae-969d-606d22000001', { avatar: '🛠️', icon: 35 }],
  ['842317d0-686a-4aae-969d-606d22000002', { avatar: '🔬', icon: 36 }],
  ['842317d0-686a-4aae-969d-606d22000003', { avatar: '🧑‍🎨', icon: 37 }],
  ['842317d0-686a-4aae-969d-606d22000004', { avatar: '🎯', icon: 38 }],
]);

// Five built-in positions use the same developer profile with role-specific overrides.
const developer = '99e4f2a0-20aa-4ed6-b5c1-44405f0b2de1';
const positions = new Map<string, Artwork & { name: string }>([
  ['842317d0-686a-4aae-969d-606d22000001/engineering', { name: '工程师', avatar: '🧑‍💻', icon: 0 }],
  [
    '842317d0-686a-4aae-969d-606d22000002/coordinator',
    { name: '排查负责人', avatar: '🧭', icon: 15 },
  ],
  ['842317d0-686a-4aae-969d-606d22000002/evidence', { name: '源码调查员', avatar: '🔬', icon: 17 }],
  ['842317d0-686a-4aae-969d-606d22000002/review', { name: '方案审查员', avatar: '🧠', icon: 9 }],
  [
    '842317d0-686a-4aae-969d-606d22000002/verification',
    { name: '复现验证员', avatar: '🎯', icon: 8 },
  ],
]);

export function artworkFor(
  identity: string | undefined,
  avatar: string,
  teamId?: string,
  slotId?: string,
  snapshotName?: string
) {
  const slot =
    identity === developer && teamId && slotId ? positions.get(teamId + '/' + slotId) : undefined;
  if (slot?.avatar === avatar) return slot;
  // History only has a profile snapshot, so require all three shipped values.
  if (identity === developer && snapshotName && !teamId) {
    const previous = [...positions.values()].find(
      (item) => item.name === snapshotName && item.avatar === avatar
    );
    if (previous) return previous;
  }
  const art = identity ? presetArtwork.get(identity) : undefined;
  return art?.avatar === avatar ? art : undefined;
}

export const AnimatedPortraits = createContext(false);

function PortraitEyes({ icon }: { icon: number }) {
  const eyes = useRef<globalThis.SVGImageElement>(null);
  useEffect(() => {
    const layer = eyes.current;
    const face = layer?.ownerSVGElement;
    if (!layer || !face) return;
    const target = face.closest('button, summary, li') ?? face.parentElement;
    if (!target) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    // Allocate springs only for the portraits people actually interact with.
    function followPointer() {
      const x = springValue<number>(0, { stiffness: 360, damping: 30 });
      const y = springValue<number>(0, { stiffness: 360, damping: 30 });
      const render = () => layer?.setAttribute('transform', `translate(${x.get()} ${y.get()})`);
      x.on('change', render);
      y.on('change', render);
      return { x, y };
    }
    let gaze: ReturnType<typeof followPointer> | undefined;
    const look = (event: Event) => {
      const pointer = event as globalThis.PointerEvent;
      if (reduced.matches || pointer.pointerType === 'touch' || target.matches(':disabled')) return;
      const rect = face.getBoundingClientRect();
      const dx = pointer.clientX - rect.left - rect.width / 2;
      const dy = pointer.clientY - rect.top - rect.height / 2;
      const distance = Math.max(rect.width / 2, Math.hypot(dx, dy), 1);
      gaze ??= followPointer();
      gaze.x.set((1.65 * dx) / distance);
      gaze.y.set((1.65 * dy) / distance);
    };
    const rest = () => {
      gaze?.x.set(0);
      gaze?.y.set(0);
    };
    const stop = () => {
      gaze?.x.destroy();
      gaze?.y.destroy();
      gaze = undefined;
      layer.removeAttribute('transform');
    };
    target.addEventListener('pointermove', look);
    target.addEventListener('pointerleave', rest);
    target.addEventListener('pointercancel', rest);
    reduced.addEventListener('change', stop);
    return () => {
      target.removeEventListener('pointermove', look);
      target.removeEventListener('pointerleave', rest);
      target.removeEventListener('pointercancel', rest);
      reduced.removeEventListener('change', stop);
      stop();
    };
  }, []);
  return (
    <image
      ref={eyes}
      className="studio-eyes"
      width="64"
      height="64"
      href={portraitURL(icon, 'eyes')}
    />
  );
}

export function PresetArtwork({ art, className }: { art: Artwork; className: string }) {
  const interactive = useContext(AnimatedPortraits);
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      className={className + ' agent-artwork'}
      viewBox="0 0 64 64"
      data-portrait={art.icon}
    >
      <image width="64" height="64" href={portraitURL(art.icon, interactive ? 'body' : 'full')} />
      {interactive && <PortraitEyes icon={art.icon} />}
    </svg>
  );
}

// A user-owned copy gets a new ID. Store its picture using the existing PNG field,
// without rewriting the built-in, the conversation snapshot or any custom avatar.
export async function copyAvatar(
  identity: string | undefined,
  avatar: string,
  teamId?: string,
  slotId?: string
) {
  const art = artworkFor(identity, avatar, teamId, slotId);
  if (!art) return avatar;
  return portraitPNG(art.icon);
}

// Repeated positions keep the same face. Only the new position gets a different color.
export async function portraitPNG(icon: number, occupied?: ReadonlySet<string>) {
  const image = new window.Image();
  image.src = portraitURL(icon);
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas unavailable');
  let variant = 0;
  let png: string;
  do {
    context.clearRect(0, 0, 128, 128);
    if (occupied) context.filter = 'hue-rotate(' + ++variant * 137 + 'deg)';
    context.drawImage(image, 0, 0);
    png = canvas.toDataURL('image/png');
  } while (occupied?.has(png) && variant <= occupied.size);
  return png;
}
