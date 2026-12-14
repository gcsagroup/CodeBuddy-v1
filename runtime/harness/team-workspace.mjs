import { realpath } from 'node:fs/promises';

// Like CustomBot's project-folder lease, this protects host-managed work in a
// shared workspace. It is not an OS sandbox or a lock against external editors.
export function createTeamWorkspace(runtime) {
  const queues = new Map();
  const leases = new Map();
  const directories = new WeakMap();
  const activities = new Map();
  const listeners = new Set();
  const changed = () => { for (const listener of listeners) listener(); };
  const live = job => ['running', 'stopping'].includes(job.status);
  function lease(agent, root, admission, release) {
    let pending = 0;
    let tail = admission;
    let released = false;
    let admitted = false;
    function settle() {
      if (released || pending || runtime.jobs.list(agent.id).some(live)) return;
      released = true;
      unsubscribe();
      release();
    }
    const unsubscribe = runtime.jobs.events.subscribe({ owner: agent.id }, settle);
    return { agent, root, get admitted() { return admitted; }, get foreground() { return pending > 0; }, get waiting() { return pending > 0 && !admitted; }, async run(signal, action) {
      // The holder can use its own live server without queuing behind its
      // lifetime lease. Foreground operations still serialize for this owner.
      pending++;
      const previous = tail, gate = Promise.withResolvers();
      tail = previous.then(() => gate.promise);
      const aborted = Promise.withResolvers();
      const blocked = Promise.withResolvers();
      const observeBlockage = () => {
        if (admitted) return;
        const blockage = blockingJobs(agent);
        if (!blockage?.waiting.includes(agent.id)) return;
        const error = new Error('Workspace operation did not start: a live background job retains the workspace lease. ' +
          'Coordinate with its owner using send_message, or wait_agent for Team activity. The owner must inspect and finish or stop its own job with job_output/job_kill when appropriate; wait for native settlement before retrying. ' +
          JSON.stringify(blockage));
        error.code = 'TEAM_WORKSPACE_BLOCKED';
        error.blockage = blockage;
        blocked.reject(error);
      };
      // A queued tool cannot call wait_agent to discover its blocker. Yield the
      // unstarted operation back to the model, without releasing the live job.
      listeners.add(observeBlockage);
      const onAbort = () => aborted.reject(signal.reason);
      signal.addEventListener('abort', onAbort, { once: true });
      try {
        signal.throwIfAborted();
        changed();
        await Promise.race([previous, aborted.promise, blocked.promise]);
        signal.throwIfAborted();
        admitted = true;
        changed();
        return await action();
      } finally {
        listeners.delete(observeBlockage);
        signal.removeEventListener('abort', onAbort);
        gate.resolve();
        pending--;
        settle();
        changed();
      }
    } };
  }
  async function run(agent, signal, action) {
    const { root } = runtime.agentTeams.membership(agent);
    let key = await realpath(runtime.workingDirectory.get(root.session));
    if (process.platform === 'win32') key = key.toLowerCase();
    directories.set(agent, key);
    directories.set(root, key);
    let members = leases.get(key);
    const current = members?.get(agent);
    if (current) return current.run(signal, action);
    if (!members) leases.set(key, members = new Map());
    const previous = queues.get(key) ?? Promise.resolve();
    const gate = Promise.withResolvers();
    const queued = previous.then(() => gate.promise);
    queues.set(key, queued);
    let released = false;
    function release() {
      if (released) return;
      released = true;
      members.delete(agent);
      if (!members.size) leases.delete(key);
      gate.resolve();
      changed();
      // A cancelled waiter must not erase the preceding owner's queue entry.
      void queued.then(() => { if (queues.get(key) === queued) queues.delete(key); });
    }
    // Reserve the member's queue before admission. Calls already waiting for
    // this same holder must join it, not queue behind its future server lifetime.
    const owner = lease(agent, root, previous, release);
    members.set(agent, owner);
    return owner.run(signal, action);
  }
  async function runConcurrent(agent, signal, action) {
    const { root } = runtime.agentTeams.membership(agent);
    let key = await realpath(runtime.workingDirectory.get(root.session));
    if (process.platform === 'win32') key = key.toLowerCase();
    directories.set(agent, key);
    directories.set(root, key);
    signal.throwIfAborted();
    activities.set(key, (activities.get(key) ?? 0) + 1);
    try { return await action(); }
    finally {
      const remaining = activities.get(key) - 1;
      if (remaining) activities.set(key, remaining); else activities.delete(key);
    }
  }
  function blockingJobs(agent) {
    const { root } = runtime.agentTeams.membership(agent);
    const members = [...(leases.get(directories.get(root))?.values() ?? [])];
    const waiting = members.filter(owner => owner.root === root && owner.waiting).map(owner => owner.agent.id);
    if (!waiting.length) return null;
    const holder = members.find(owner => owner.admitted);
    // Native jobs also include commands whose foreground tool is still running.
    // Those can finish normally; only a yielded job needs owner intervention.
    if (!holder || holder.foreground) return null;
    const jobs = runtime.jobs.list(holder.agent.id).filter(live);
    if (!jobs.length) return null;
    // Another chat's process details are not this Team's authority to consume.
    return holder.root === root
      ? { ownerId: holder.agent.id, waiting, jobs: jobs.map(({ id, status }) => ({ id, status })) }
      : { externalWorkgroup: true, waiting };
  }
  // Only host-recognized non-filesystem capabilities may use runConcurrent.
  // They must still settle before completion, without holding a writer lease.
  return { run, runConcurrent, busy: agent => queues.has(directories.get(agent)) || activities.has(directories.get(agent)), blockingJobs,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); } };
}
