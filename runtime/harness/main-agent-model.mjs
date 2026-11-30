import { isDeepStrictEqual } from 'node:util';
import { nativeModelRequest } from './member-role.mjs';

// Compile the Host-owned immutable request before native assembly snapshots
// its model selection. The native selector still owns notices and persistence.
export function installMainAgentModel(scope, agent, current, source, {
  runtime, configureProvider, compileFallbacks,
}) {
  let alive = true, cache;
  scope.effect(() => () => { alive = false; cache = undefined; });
  const assertContext = (configuration, signal) => {
    signal?.throwIfAborted();
    if (!alive || runtime.agents.get(agent.id) !== agent || current().key !== configuration.key)
      throw new Error('The adopted main model changed during preparation');
  };
  const compile = async (configuration, signal) => {
    const prepared = await source.prepareModel(configuration, { signal });
    assertContext(configuration, signal);
    prepared.assertCurrent();
    const native = await configureProvider(prepared.provider, prepared.model);
    assertContext(configuration, signal);
    const resolved = await runtime.llm.resolveCallConfig({ ...native,
      ...(prepared.thinkingEffort === undefined ? {} : { reasoningEffort: prepared.thinkingEffort }) }, signal);
    const fallbacks = await compileFallbacks(prepared.compactionFallbacks, prepared.thinkingEffort, prepared.assertCurrent);
    assertContext(configuration, signal);
    prepared.assertCurrent();
    return { request: nativeModelRequest(resolved), fallbacks, assertCurrent: prepared.assertCurrent };
  };
  const ensure = async signal => {
    const configuration = current();
    if (!configuration.mainRequest) return;
    assertContext(configuration, signal);
    let compiled;
    if (cache?.key === configuration.key) {
      compiled = await cache.promise;
      try { compiled.assertCurrent(); }
      catch { cache = undefined; compiled = undefined; }
    }
    if (!compiled) {
      const entry = { key: configuration.key };
      entry.promise = compile(configuration, signal).then(value => { entry.value = value; return value; })
        .catch(error => { if (cache === entry) cache = undefined; throw error; });
      cache = entry;
      compiled = await entry.promise;
    }
    assertContext(configuration, signal);
    compiled.assertCurrent();
    const pending = runtime.sessionProjections.stateOf(agent.session, 'modelSelection')?.pending;
    const header = agent.session.requestHeader();
    const selected = nativeModelRequest(pending ?? header?.config ?? agent.options);
    if (!pending && header?.adapterDefaults?.reasoningEffort === true) delete selected.reasoningEffort;
    if (!isDeepStrictEqual(selected, compiled.request))
      await runtime.sessionController.selectModel({ sessionId: agent.id, ...compiled.request });
    // Public selection contains awaits. Never let a stopped or superseded
    // preparation continue into native request admission afterwards.
    assertContext(configuration, signal);
    compiled.assertCurrent();
    return compiled;
  };
  scope.on('system-prompt/assemble', async (_assembly, context, next) => {
    if (context.agent === agent) await ensure(context.signal);
    return next();
  }, { prepend: true });
  return {
    ensure,
    current() {
      if (!current().mainRequest || cache?.key !== current().key || !cache.value) return;
      cache.value.assertCurrent();
      return cache.value;
    },
  };
}
