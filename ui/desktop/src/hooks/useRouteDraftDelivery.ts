import { useCallback, useLayoutEffect, useMemo, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import type { ViewOptions } from '../utils/navigationUtils';

/** Consume only the current route text after the composer confirms its save. */
export function useRouteDraftDelivery(text: string | undefined) {
  const location = useLocation(), navigate = useNavigate();
  const current = useRef(location), mounted = useRef(true);
  useLayoutEffect(() => { current.current = location; }, [location]);
  useLayoutEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const consumed = useRef<string | undefined>(undefined);
  const skill = (location.state as ViewOptions | null)?.initialMessage?.presentation?.inlineSkills?.[0];
  const seed = (location.state as ViewOptions | null)?.draftSeed;
  const mode = (location.state as ViewOptions | null)?.draftTextMode ?? 'append';
  const delivery = useMemo(() => text === undefined || text === '' ? undefined : { id: location.key, text, mode, seed, skill }, [location.key, text, mode, seed, skill]);
  const onDelivered = useCallback((id: string) => {
    const owner = current.current, state = owner.state as ViewOptions | null;
    if (!mounted.current || id !== owner.key || consumed.current === id || !delivery || state?.draftOnly !== true ||
        state.initialMessage?.msg !== text) return;
    consumed.current = id;
    navigate(`${owner.pathname}${owner.search}${owner.hash}`, {
      replace: true,
      state: { ...state, initialMessage: { ...state.initialMessage, msg: '' } },
    });
  }, [delivery, navigate, text]);
  return { delivery, onDelivered };
}
