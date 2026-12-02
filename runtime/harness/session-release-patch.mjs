// The native owners keep their existing handle and descendant lifecycle. These
// locked-source additions expose idle-only release without adding a wire API.
function replaceOnce(source, before, after) {
  if (source.split(before).length !== 2) throw new Error('Review native session release seam');
  return source.replace(before, after);
}

export function patchSessionRelease(source) {
  source = replaceOnce(source, '"agentDefaultModel",\n', '"agentDefaultModel",\n\t\t\t"jobs",\n\t\t\t"subagents",\n');
  source = replaceOnce(source, 'var ApiSessionAgentController = class {', `var ApiSessionAgentController = class {
  ownedHandles = new Map();
  rememberHandle(handle) {
    this.ownedHandles.set(handle.agent.id, handle);
    return handle.agent;
  }
  assertReleaseIdle(agent) {
    if (agent.status !== "idle" || agent.inbox.hasPending ||
        this.ctx.jobs.list(agent.id).some(job => job.status === "running" || job.status === "stopping"))
      throw new Error("Wait for active native session work before releasing the session");
    this.ctx.subagents.assertIdleDescendants([agent]);
  }
  async releaseIdle(sessionId) {
    if (this.resumes.has(sessionId) || this.creations.has(sessionId))
      throw new Error("Wait for native session materialization before releasing the session");
    const handle = this.ownedHandles.get(sessionId);
    if (handle === void 0) {
      if (this.ctx.agents.get(sessionId) !== void 0)
        throw new Error("Native session release requires its original owner handle");
      return;
    }
    const agent = handle.agent;
    if (this.ctx.agents.get(sessionId) !== agent)
      throw new Error("Native session release identity changed");
    this.assertReleaseIdle(agent);
    await this.ctx.subagents.drainIdleDescendants([agent]);
    this.assertReleaseIdle(agent);
    await handle.dispose();
    if (this.ownedHandles.get(sessionId) === handle) this.ownedHandles.delete(sessionId);
  }`);
  const constructor = '\t\tctx.typert.lookups.configure("agent", async (sessionId) => {';
  source = replaceOnce(source, constructor, `
    ctx.on("agent/disposed", ({ agent }) => {
      if (this.ownedHandles.get(agent.id)?.agent === agent) this.ownedHandles.delete(agent.id);
    });\n` + constructor);
  const calls = /return \(await this\.ctx\.agents\.(resume|create)\(\{([\s\S]*?)\n(\s*)\}\)\)\.agent;/g;
  let count = 0;
  source = source.replace(calls, (_, method, body, indent) => {
    count++;
    return `return this.rememberHandle(await this.ctx.agents.${method}({${body}\n${indent}}));`;
  });
  if (count !== 3) throw new Error('Review native session handle creation sites');
  source = replaceOnce(source, '\t\t\t\tawait this.ctx.agents.create({\n\t\t\t\t\tsessionId: childId,', '\t\t\t\tthis.agents.rememberHandle(await this.ctx.agents.create({\n\t\t\t\t\tsessionId: childId,');
  source = replaceOnce(source, '\t\t\t\t\tsetup: composition.setup\n\t\t\t\t});', '\t\t\t\t\tsetup: composition.setup\n\t\t\t\t}));');
  return source + `
SessionController.prototype.assertReleaseIdle = function(sessionId) {
  const agent = this.ctx.agents.get(sessionId);
  if (agent !== void 0) this.agents.assertReleaseIdle(agent);
};
SessionController.prototype.releaseIdle = function(sessionId) { return this.agents.releaseIdle(sessionId); };
`;
}

export function patchIdleDescendantRelease(source) {
  source = replaceOnce(source, 'ctx.inject(["agents"], (childCtx) => {', 'ctx.inject(["agents", "jobs"], (childCtx) => {');
  source = replaceOnce(source, 'var SubagentManager = class {', `var SubagentManager = class {
  trackStart(spec, action) {
    this.assertAdmitting(spec.request.parent);
    const controller = new AbortController();
    const settled = Promise.withResolvers();
    const pending = { lineage: this.liveLineage(spec.request.parent), controller, settled: settled.promise };
    this.materializations.add(pending);
    return action({ ...spec, signal: AbortSignal.any([spec.signal, controller.signal]) }).finally(() => {
      this.materializations.delete(pending);
      settled.resolve();
    });
  }`);
  for (const method of ['startLocal', 'startExternal']) {
    source = replaceOnce(source, `\n\tasync ${method}(spec) {`, `
  ${method}(spec) { return this.trackStart(spec, tracked => this.${method}Tracked(tracked)); }
\tasync ${method}Tracked(spec) {`);
  }
  source = replaceOnce(source, '\n\tasync drainDescendants(parents) {', `
  assertIdleDescendants(parents) {
    const roots = new Set(parents.filter(parent => this.ctx.agents.get(parent.id) === parent));
    if ([...this.materializations].some(item => item.lineage.some(parent => roots.has(parent))))
      throw new Error("Wait for subagent materialization before releasing the session");
    for (const item of this.resident.values()) {
      if (![...roots].some(root => item.ancestry.has(root))) continue;
      const agent = activationAgent(item);
      if (item.kind !== "local" || item.closing || !agent || agent.status !== "idle" || agent.inbox.hasPending ||
          this.ctx.jobs.list(agent.id).some(job => job.status === "running" || job.status === "stopping"))
        throw new Error("Wait for active subagents before releasing the session");
    }
  }
  async drainIdleDescendants(parents) {
    this.assertIdleDescendants(parents);
    // No await separates inspection from native admission cutoff and disposal.
    await this.drainDescendants(parents);
  }
\tasync drainDescendants(parents) {`);
  return replaceOnce(source, '\n\t\tasync drainDescendants(parents) {', `
    assertIdleDescendants(parents) {
      this.manager?.assertIdleDescendants(parents);
    }
    async drainIdleDescendants(parents) {
      await this.manager?.drainIdleDescendants(parents);
    }
\t\tasync drainDescendants(parents) {`);
}
