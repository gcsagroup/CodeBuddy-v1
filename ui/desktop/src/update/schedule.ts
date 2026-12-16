import type { UpdateController } from './controller';

const PERIOD = 4 * 60 * 60 * 1000;
const RETRIES = [60_000, 5 * 60_000, 15 * 60_000];

// One scheduler owns startup, recovery and periodic checks. UI events are only hints.
export function scheduleUpdateChecks(controller: UpdateController,
  blocked: () => 'disabled' | 'network-blocked' | undefined) {
  let timer: ReturnType<typeof setTimeout>;
  let stopped = false, pending = false, failures = 0;
  let lastAttempt = Date.now();
  const schedule = (delay: number) => {
    clearTimeout(timer);
    if (stopped) return;
    controller.setCheckSchedule(Date.now() + delay, blocked());
    timer = setTimeout(() => void check(), delay);
  };
  const check = async () => {
    if (stopped || pending) return;
    const reason = blocked();
    if (reason) { schedule(60_000); return; }
    pending = true;
    lastAttempt = Date.now();
    try {
      await controller.checkInBackground(() => !blocked() && !stopped);
      const failed = controller.state.checkStatus === 'failed' && controller.state.checkRetryable;
      if (!failed) failures = 0;
      schedule(failed ? RETRIES[failures++] ?? PERIOD : PERIOD);
    } finally { pending = false; }
  };
  schedule(15_000);
  return {
    recover() {
      // Focus/online/resume storms must not interrupt startup or active downloads.
      const status = controller.state.checkStatus;
      if (!stopped && !pending && Date.now() - lastAttempt >= 60_000 &&
          (status === 'network-blocked' || status === 'disabled' ||
            (status === 'failed' && controller.state.checkRetryable) ||
            Date.now() >= (controller.state.nextCheckAt ?? Infinity))) void check();
    },
    stop() { stopped = true; clearTimeout(timer); },
  };
}
