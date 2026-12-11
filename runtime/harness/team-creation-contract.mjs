import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { registerHooks } from 'node:module';

// The pinned native Team owner creates the roster and the continuation. Extend
// its start-time request so saved CodeBuddy members keep their existing binding,
// model and capability composition. This does not replace its lifecycle owner.
const name = '@deepseek-ai/dsh-experimental-agent-team';
const url = import.meta.resolve(name);
const source = readFileSync(new URL(url), 'utf8');
if (createHash('sha256').update(source).digest('hex') !==
    'b2d337d10c841773e4e69836475f5c21dce8cd87beb70d73413a7868e9403322')
  throw new Error('Review the pinned Team creation contract before upgrading Harness.');
let replacement = source;
for (const [before, after] of [
  ['const childId = brandString(randomUUID());', 'const childId = brandString(request.childId ?? randomUUID());'],
  ['prompt: request.prompt,\n\t\t\t\t\tparent: root',
    '...request.creation,\n\t\t\t\t\tprompt: request.prompt,\n\t\t\t\t\tparent: root'],
  ['async appendAndFlush(root, type, data) {\n\t\troot.session.append.bind(root.session)(type, data);',
    'async appendAndFlush(root, type, data, prepareCheckpoint) {\n\t\tconst event = root.session.append.bind(root.session)(type, data);\n\t\tawait prepareCheckpoint?.(event);'],
  ['writeScopes: this.writeScopes(request.writeScopes ?? [])\n\t\t\t};\n\t\t\tthis.assertTaskGraph(state, task);\n\t\t\tawait this.journal.appendAndFlush(root, "team/task", {\n\t\t\t\tversion: 2,\n\t\t\t\tteamId: TeamId(root.id),\n\t\t\t\ttask\n\t\t\t});',
    'writeScopes: this.writeScopes(request.writeScopes ?? [])\n\t\t\t};\n\t\t\tthis.assertTaskGraph(state, task);\n\t\t\tawait this.journal.appendAndFlush(root, "team/task", {\n\t\t\t\tversion: 2,\n\t\t\t\tteamId: TeamId(root.id),\n\t\t\t\ttask\n\t\t\t}, event => this.journal.ctx.serial("codebuddy/team-task-created", { root, request, event }));'],
  ['revision: current.revision + 1\n\t\t\t};\n\t\t\tthis.assertTaskGraph(state, task);\n\t\t\tawait this.journal.appendAndFlush(root, "team/task", {\n\t\t\t\tversion: 2,\n\t\t\t\tteamId: TeamId(root.id),\n\t\t\t\ttask\n\t\t\t});',
    'revision: current.revision + 1\n\t\t\t};\n\t\t\tthis.assertTaskGraph(state, task);\n\t\t\tawait this.journal.ctx.serial("codebuddy/team-task-transition", { caller, root, current, request });\n\t\t\tawait this.journal.appendAndFlush(root, "team/task", {\n\t\t\t\tversion: 2,\n\t\t\t\tteamId: TeamId(root.id),\n\t\t\t\ttask\n\t\t\t}, event => this.journal.ctx.serial("codebuddy/team-task-committed", { root, request, event }));'],
  ['\t\t\t\tcase "complete":\n\t\t\t\t\tauthorizeOwner();',
    '\t\t\t\tcase "submit":\n\t\t\t\t\tauthorizeOwner();\n\t\t\t\t\tif (current.status !== "in_progress") throw new TeamError("only an in-progress task can submit", "TEAM_TASK_INVALID_TRANSITION");\n\t\t\t\t\tnext = { ...current };\n\t\t\t\t\tbreak;\n\t\t\t\tcase "complete":\n\t\t\t\t\tauthorizeOwner();'],
]) {
  if (replacement.split(before).length !== 2) throw new Error('Native Team creation seam changed.');
  replacement = replacement.replace(before, after);
}
let applied = false;
const hook = registerHooks({ load(target, context, next) {
  const loaded = next(target, context);
  if (target !== url) return loaded;
  if (Buffer.from(loaded.source).toString('utf8') !== source) throw new Error('Native Team source changed during loading.');
  applied = true;
  return { ...loaded, source: replacement };
} });
try {
  await import(name);
  if (!applied) throw new Error('Load the Team creation contract before the native Team service.');
} finally { hook.deregister(); }
