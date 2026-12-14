import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {registerHooks} from 'node:module';

await import('./subagent-return-contract.mjs');

// Backport the native owner's descendant-wait fix to the pinned SDK. The
// current upstream uses waitForTreeWork; this SDK exposes waitForChildren.
// Reference: deepseek-ai/deepseek-harness, goal-round-driver (MIT, DeepSeek).
// No node_modules writes, replacement goal service, or persisted counters.
const name='@deepseek-ai/dsh-goal-round-driver';
const url=import.meta.resolve(name);
const source=readFileSync(new URL(url),'utf8');
if(createHash('sha256').update(source).digest('hex')!==
 '68ed09208a7abe4e8722bc0e6ac666383046ed37dc8a4e6a0795234317c69cf8')
 throw new Error('Review the pinned native goal/subagent wait contract before upgrading DSH.');
let replacement=source;
function replaceOnce(before,after){
 if(replacement.split(before).length!==2)throw new Error('Native goal/subagent wait seam changed.');
 replacement=replacement.replace(before,after);
}
replaceOnce('const states = /* @__PURE__ */ new Map();',
 'const states = /* @__PURE__ */ new Map();\n\tconst unloading = Promise.withResolvers();');
const eligible='if (goal === void 0 || goal.phase !== "active" || goal.activation !== "armed") return;';
replaceOnce(`const goal = currentGoal(state);\n\t\t${eligible}\n\t\tif (goal.roundsStarted`,
 `let goal = currentGoal(state);\n\t\t${eligible}
\t\tconst subagents = ctx.get("subagents");
\t\tif (subagents !== void 0) {
\t\t\tawait Promise.race([subagents.waitForChildren(agent), unloading.promise]);
\t\t\tif (!readyAfterCheckpoint(state)) return;
\t\t\tgoal = currentGoal(state);
\t\t\t${eligible}
\t\t}
\t\tif (goal.roundsStarted`);
replaceOnce('yield async () => {\n\t\t\tconst waits = [];',
 'yield async () => {\n\t\t\tunloading.resolve();\n\t\t\tconst waits = [];');
let applied=false;
const hook=registerHooks({load(target,context,next){
 const loaded=next(target,context);
 if(target!==url)return loaded;
 if(Buffer.from(loaded.source).toString('utf8')!==source)throw new Error('Native goal driver source changed during loading.');
 applied=true;return {...loaded,source:replacement};
}});
try{
 await import(name);
 if(!applied)throw new Error('Load the goal/subagent wait contract before the native goal driver.');
}finally{hook.deregister();}
