import type { UpdateState } from './types';

export function subscribeProductUpdates(receive: (state: UpdateState) => void, onError?: () => void) {
  let active = true;
  let received = false;
  const unsubscribe = window.electron.onUpdaterEvent(event => {
    if (!active || event.event !== 'state') return;
    received = true;
    receive(event.data as UpdateState);
  });
  void window.electron.getUpdateState().then(state => {
    if (active && !received && state) receive(state);
  }).catch(() => { if (active && !received) onError?.(); });
  return () => { active = false; unsubscribe(); };
}
