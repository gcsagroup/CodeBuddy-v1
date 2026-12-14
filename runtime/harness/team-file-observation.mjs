import { apply as applyNativeObservationPolicy } from '@deepseek-ai/dsh-fs-observation-policy';

// Keep the pinned Harness filesystem owner and atomic version checks. Only
// opted-in workgroups enable the policy; ordinary conversations retain theirs.
export function installTeamFileObservation(ctx, settingsFor) {
  applyNativeObservationPolicy({
    effect: (...args) => ctx.effect(...args),
    on: (name, handler) => ctx.on(name, (target, observationOrActor, actorOrNext) => {
      if (name === 'fs/observed') return handler(target, observationOrActor, actorOrNext);
      return settingsFor(observationOrActor?.agent)?.teamCollaboration === true
        ? handler(target, observationOrActor, actorOrNext)
        : actorOrNext();
    }),
  });
}
