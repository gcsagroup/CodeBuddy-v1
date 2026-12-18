import { useEffect, useRef, useState } from 'react';
import { CodeBuddyMark } from '../CodeBuddyMark';
import { WelcomeOrbit } from './WelcomeOrbit';
import './task-logo.css';

const surprises = ['code', 'wink', 'sleep'] as const;
type Motion = 'trace' | (typeof surprises)[number];
const introDelayMs = 3_000;
const idleIntervalMs = 12_000;
const introKey = 'codebuddy.newTask.logoShown';
let introShownWithoutStorage = false;
const overlays =
  '[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"],[data-slot="sheet-overlay"],[data-slot="dialog-overlay"]';

function introPending() {
  try {
    return !sessionStorage.getItem(introKey);
  } catch {
    return !introShownWithoutStorage;
  }
}

// Record the intro only after the full visible delay, never when scheduling it.
function markIntroShown() {
  try {
    sessionStorage.setItem(introKey, '1');
  } catch {
    introShownWithoutStorage = true;
  }
}

function visible(button: HTMLElement) {
  if (document.hidden || button.closest('[hidden],[inert],[aria-hidden="true"]')) return false;
  for (const layer of document.querySelectorAll<HTMLElement>(overlays)) {
    if (layer.getClientRects().length && window.getComputedStyle(layer).visibility === 'visible')
      return false;
  }
  const rect = button.getBoundingClientRect();
  return (
    !!rect.width &&
    button.contains(
      document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)
    )
  );
}

function Glyph({ motion }: { motion: Motion }) {
  if (motion === 'trace') {
    return (
      <svg
        className="logo-trace"
        viewBox="0 0 40 40"
        fill="none"
        stroke="white"
        strokeWidth="4.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path pathLength="1" d="M17.3 29.5 8.8 23.7V17.3L17 12l4.7 3.2v2.3" />
        <path pathLength="1" d="M22.7 10.2 31.2 16v5.1L22.8 26l-5-3.3v-2.2" />
      </svg>
    );
  }
  if (motion === 'code') {
    return (
      <svg
        className="logo-code"
        viewBox="0 0 40 40"
        fill="none"
        stroke="white"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="m8 9 4 4-4 4" />
        <path className="line-one" d="M17 13h13" stroke="#bad5ff" />
        <path className="line-two" d="M13 21h6" stroke="#dfc5ff" />
        <path className="line-three" d="M24 21h7" />
        <path className="line-four" d="M13 28h10" stroke="#bad5ff" />
        <path className="cursor" d="M0 -2.5v5" strokeWidth="1.65" />
      </svg>
    );
  }
  return (
    <svg
      viewBox="0 0 40 40"
      fill="none"
      stroke="white"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="3.6"
    >
      {motion === 'sleep' ? (
        <path d="M9 20q4 5 8 0m6 0q4 5 8 0" />
      ) : (
        <>
          <path d="M13 16v7" />
          <path className="open-eye" d="M27 16v7" />
          <path className="closed-eye" d="m29 16-5 3.5 5 3.5" strokeWidth="2.8" />
        </>
      )}
      <path d="M8 26h4m16 0h4" stroke="#f7adb8" strokeWidth="2" />
    </svg>
  );
}

export function TaskLogo({ busy, label }: { busy: boolean; label: string }) {
  const button = useRef<HTMLButtonElement>(null);
  const last = useRef<Motion | null>(null);
  const composing = useRef(false);
  const play = useRef<(() => void) | undefined>(undefined);
  const [active, setActive] = useState(false);
  const [motion, setMotion] = useState<Motion | null>(null);
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    if (!button.current || typeof IntersectionObserver === 'undefined') return;
    const node = button.current;
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    let inView = false,
      running = false;
    let timer: number | undefined;
    let checkFrame = 0;
    let lastClick = -Infinity;
    const canPlay = () => inView && !media.matches && visible(node);
    const cancel = () => {
      window.clearTimeout(timer);
      setMotion(null);
    };
    function surprise() {
      const pool = surprises.filter((k) => k !== last.current);
      last.current = pool[Math.floor(Math.random() * pool.length)];
      setMotion(last.current);
    }
    function schedule(afterMotion = false) {
      window.clearTimeout(timer);
      if (!running || busy || composing.current) return;
      const delay = !afterMotion && introPending() ? introDelayMs : idleIntervalMs;
      timer = window.setTimeout(() => {
        if (!canPlay()) {
          update();
          return;
        }
        if (introPending()) {
          markIntroShown();
          setMotion('trace');
        } else {
          surprise();
        }
        schedule(true);
      }, delay);
    }
    function update() {
      setReduced(media.matches);
      const next = canPlay();
      setActive(next);
      if (running === next) return;
      running = next;
      if (!next) {
        cancel();
        return;
      }
      schedule();
    }
    // Coalesce visibility and portal notifications. No animation frame loop.
    function check() {
      if (!checkFrame)
        checkFrame = requestAnimationFrame(() => {
          checkFrame = 0;
          update();
        });
    }
    function suspend() {
      running = false;
      cancel();
      setActive(false);
    }
    function visibility() {
      if (document.hidden) suspend();
      else check();
    }
    function activity(event: Event) {
      if (event.target instanceof Node && node.contains(event.target)) return;
      if (event.type === 'compositionstart') composing.current = true;
      if (event.type === 'compositionend') composing.current = false;
      if (running) {
        cancel();
        schedule();
      }
    }
    play.current = () => {
      const now = performance.now();
      if (composing.current || now - lastClick < 350 || !canPlay()) return;
      lastClick = now;
      surprise();
      schedule(true);
    };
    const view = new IntersectionObserver(
      ([entry]) => {
        inView = entry.intersectionRatio >= 0.9;
        if (!inView) suspend();
        else check();
      },
      { threshold: 0.9 }
    );
    view.observe(node);
    const observer = new MutationObserver(check);
    observer.observe(document.body, { childList: true });
    for (let p = node.parentElement; p && p !== document.body; p = p.parentElement) {
      observer.observe(p, {
        attributes: true,
        attributeFilter: ['hidden', 'aria-hidden', 'inert'],
      });
    }
    const activities = [
      'pointerdown',
      'keydown',
      'beforeinput',
      'paste',
      'compositionstart',
      'compositionend',
    ];
    activities.forEach((k) => document.addEventListener(k, activity, true));
    document.addEventListener('visibilitychange', visibility);
    media.addEventListener('change', check);
    setMotion(null);
    return () => {
      play.current = undefined;
      view.disconnect();
      observer.disconnect();
      cancelAnimationFrame(checkFrame);
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', visibility);
      media.removeEventListener('change', check);
      activities.forEach((k) => document.removeEventListener(k, activity, true));
    };
  }, [busy]);

  return (
    <button
      type="button"
      ref={button}
      className="task-logo"
      aria-label={label}
      disabled={reduced}
      data-active={active}
      data-motion={motion ?? undefined}
      onPointerDown={(e) => {
        if (e.pointerType === 'mouse') e.preventDefault();
      }}
      onKeyDown={(e) => {
        if (e.repeat && (e.key === ' ' || e.key === 'Enter')) e.preventDefault();
      }}
      onClick={() => play.current?.()}
    >
      <WelcomeOrbit>
        <span className="task-logo-tile">
          <CodeBuddyMark className="task-logo-mark" />
          {motion && (
            <span
              key={motion}
              className="task-logo-scene"
              onAnimationEnd={(event) => {
                if (event.target === event.currentTarget) setMotion(null);
              }}
            >
              <Glyph motion={motion} />
            </span>
          )}
        </span>
        {motion === 'sleep' && (
          <span className="task-logo-zzz">
            <i>z</i>
            <i>z</i>
            <i>Z</i>
          </span>
        )}
      </WelcomeOrbit>
    </button>
  );
}
