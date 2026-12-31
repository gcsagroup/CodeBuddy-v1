import test from "node:test";
import assert from "node:assert/strict";
import cp, { execFileSync } from "node:child_process";
import { syncBuiltinESMExports } from "node:module";
import { promisify } from "node:util";
import {
  mkdtemp,
  mkdir,
  readFile,
  writeFile,
  realpath,
  rm,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { gitTools } from "../git-extension.mjs";

async function fixture(t) {
  const root = await mkdtemp(path.join(tmpdir(), "codebuddy-git-remote-"));
  t.after(async () => {
    assert.equal(
      (await realpath(path.dirname(root))).toLowerCase(),
      (await realpath(tmpdir())).toLowerCase(),
    );
    assert.ok(path.basename(root).startsWith("codebuddy-git-remote-"));
    await rm(root, { recursive: true, force: true });
  });
  const local = path.join(root, "本地 仓库"),
    peer = path.join(root, "peer"),
    remote = path.join(root, "remote.git");
  await mkdir(local);
  await mkdir(peer);
  const git = (cwd, ...args) =>
    execFileSync("git", ["-c", "core.hooksPath=/dev/null", ...args], {
      cwd,
      encoding: "utf8",
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  git(root, "init", "--bare", "--initial-branch=main", remote);
  for (const cwd of [local, peer]) {
    git(cwd, "init", "--initial-branch=main");
    git(cwd, "config", "--local", "user.name", "CodeBuddy acceptance");
    git(cwd, "config", "--local", "user.email", "acceptance@example.invalid");
    git(cwd, "config", "--local", "commit.gpgsign", "false");
    git(cwd, "config", "--local", "core.autocrlf", "false");
    git(cwd, "remote", "add", "origin", remote);
  }
  await writeFile(path.join(local, "file.txt"), "baseline\n");
  git(local, "add", "file.txt");
  git(local, "commit", "-m", "fixture baseline");
  const tools = gitTools(local);
  const call = async (name, args = {}) => {
    const tool = tools.find((tool) => tool.name === name);
    assert.ok(tool, `${name} must be available to the existing repository UI`);
    return tool.execute(args, {});
  };
  return { root, local, peer, remote, git, call };
}

test("an empty linked folder tracks the verified remote main without overwriting local files", async (t) => {
  const { local, peer, git } = await fixture(t);
  git(local, "push", "origin", "main");
  const args = { name: "main", remote: "origin", expected_head: git(local, "rev-parse", "HEAD") };
  const track = gitTools(peer).find(tool => tool.name === "git_branch_switch");
  const file = path.join(peer, "file.txt");
  await writeFile(file, "mine");
  await assert.rejects(track.execute(args, {}), /local changes/);
  assert.equal(await readFile(file, "utf8"), "mine");
  await rm(file);
  await assert.rejects(track.execute({ ...args, expected_head: "a".repeat(40) }, {}), /Remote branch changed/);
  assert.equal(git(peer, "branch", "--list"), "");
  await track.execute(args, {});
  assert.equal(git(peer, "rev-parse", "--abbrev-ref", "@{u}"), "origin/main");
  assert.equal(git(peer, "rev-parse", "HEAD"), args.expected_head);
  assert.equal(await readFile(file, "utf8"), "baseline\n");
});

test("switching to a teammate's branch tracks only the selected tip without overwriting local work", async (t) => {
  const { local, peer, git, call } = await fixture(t);
  git(local, "push", "origin", "main");
  git(peer, "fetch", "origin");
  git(peer, "switch", "-c", "qa/shared", "origin/main");
  await writeFile(path.join(peer, "peer.txt"), "from peer");
  git(peer, "add", "peer.txt");
  git(peer, "commit", "-m", "peer");
  git(peer, "push", "origin", "qa/shared");
  const args = { name: "qa/shared", remote: "origin", expected_head: git(peer, "rev-parse", "HEAD") };
  await assert.rejects(call("git_branch_switch", { ...args, expected_head: git(local, "rev-parse", "HEAD") }), /Remote branch changed/);
  assert.equal(git(local, "branch", "--show-current"), "main");
  await writeFile(path.join(local, "file.txt"), "local work");
  await assert.rejects(call("git_branch_switch", args), /local changes/);
  assert.equal(await readFile(path.join(local, "file.txt"), "utf8"), "local work");
  await writeFile(path.join(local, "file.txt"), "baseline\n");
  assert.deepEqual(await call("git_branch_switch", args), { branch: args.name, created: true });
  assert.equal(git(local, "rev-parse", "--abbrev-ref", "@{u}"), "origin/qa/shared");
  assert.equal(git(local, "rev-parse", "HEAD"), args.expected_head);
  assert.equal(await readFile(path.join(local, "peer.txt"), "utf8"), "from peer");
  await writeFile(path.join(peer, "peer.txt"), "updated");
  git(peer, "commit", "-am", "update");
  git(peer, "push", "origin", "qa/shared");
  const pull = { remote: "origin", branch: args.name, expected_head: args.expected_head };
  await assert.rejects(call("git_pull", pull), /Remote branch changed/);
  assert.equal(git(local, "rev-parse", "HEAD"), args.expected_head);
  pull.expected_head = git(peer, "rev-parse", "HEAD");
  await assert.rejects(call("git_pull", { ...pull, branch: "main" }), /upstream/);
  assert.equal((await call("git_pull", pull)).status, "pulled");
  assert.equal(git(local, "rev-parse", "HEAD"), pull.expected_head);
  git(local, "switch", "main");
  await assert.rejects(call("git_branch_switch", args), /already exists/);
  assert.equal(git(local, "branch", "--show-current"), "main");
});

test("revert binds the branch and HEAD, preserves later edits and rejects dirty tracked files", async (t) => {
  const { local, git, call } = await fixture(t);
  const file = path.join(local, "file.txt");
  const contents = (price, city) =>
    [price, 1, 2, 3, 4, 5, 6, 7, city, ""].join("\n");
  const save = async (price, city) => {
    await writeFile(file, contents(price, city));
    git(local, "commit", "-am", city);
  };
  await save(5, "London");
  await save(8, "London");
  const commit = git(local, "rev-parse", "HEAD");
  const inspect = () =>
    call("git_revert_preview", { commit: commit.slice(0, 9) });
  const apply = ({ preflight_id }) =>
    call("git_revert", { commit, preflight_id });
  const early = await inspect();
  await save(8, "Paris");
  await assert.rejects(apply(early), /stale/);
  const review = await inspect();
  git(local, "switch", "-c", "another");
  await assert.rejects(apply(review), /stale/);
  git(local, "switch", "main");
  await writeFile(file, "mine");
  await assert.rejects(apply(review), /tracked/);
  assert.equal(await readFile(file, "utf8"), "mine");
  await writeFile(file, contents(8, "Paris"));
  const result = await apply(review);
  assert.equal(result.status, "reverted");
  assert.equal(git(local, "rev-parse", "HEAD^"), review.head);
  assert.equal(await readFile(file, "utf8"), contents(5, "Paris"));
  await assert.rejects(apply(review), /stale/);
  await assert.rejects(
    call("git_revert_preview", { commit: "--all" }),
    /commit hash/,
  );
});

test("revert cannot overwrite ignored local content created after preview", async (t) => {
  const { local, git, call } = await fixture(t);
  git(local, "rm", "file.txt");
  git(local, "commit", "-m", "remove file");
  const { commit, preflight_id } = await call("git_revert_preview", {
    commit: "HEAD",
  });
  await writeFile(path.join(local, ".git/info/exclude"), "file.txt\n");
  const file = path.join(local, "file.txt");
  await writeFile(file, "mine");
  assert.equal(git(local, "status", "--porcelain"), "");
  await assert.rejects(call("git_revert", { commit, preflight_id }), /ignored/);
  assert.equal(await readFile(file, "utf8"), "mine");
});

test("commit refuses index drift, even for a previously reviewed path", async (t) => {
  const { local, git, call } = await fixture(t);
  const file = path.join(local, "file.txt");
  const head = git(local, "rev-parse", "HEAD");
  await writeFile(file, "reviewed\n");
  await call("git_stage", { paths: ["file.txt"] });
  const { commit_preflight_id: preflight_id } = await call("git_status");
  const commit = () =>
    call("git_commit", { message: "only reviewed", preflight_id });
  await writeFile(path.join(local, "other.txt"), "colleague\n");
  git(local, "add", "other.txt");
  await assert.rejects(commit(), /changed/);
  assert.equal(git(local, "show", ":other.txt"), "colleague");
  git(local, "restore", "--staged", "other.txt");
  await writeFile(file, "replaced\n");
  git(local, "add", "file.txt");
  await assert.rejects(commit(), /changed/);
  assert.equal(git(local, "rev-parse", "HEAD"), head);
});

test("commit updates only the checked-out branch when a tag shares its name", async (t) => {
  const { local, git, call } = await fixture(t);
  const head = git(local, "rev-parse", "HEAD");
  git(local, "tag", "main");
  git(local, "branch", "heads/main", head);
  await writeFile(path.join(local, "file.txt"), "new\n");
  git(local, "add", "file.txt");
  const { commit_preflight_id: preflight_id } = await call("git_status");
  const receipt = await call("git_commit", { message: "test", preflight_id });
  assert.equal(receipt.commit, git(local, "rev-parse", "refs/heads/main"));
  assert.equal(git(local, "rev-parse", "refs/heads/heads/main"), head);
  assert.equal(git(local, "rev-parse", "refs/tags/main"), head);
});

test("a conflicting revert stays local and flows through existing abort and continue", async (t) => {
  const { local, git, call } = await fixture(t);
  const file = path.join(local, "file.txt");
  const clean = path.join(local, "clean.txt");
  await writeFile(clean, "one");
  git(local, "add", "clean.txt");
  git(local, "commit", "-m", "original");
  await writeFile(clean, "two");
  await writeFile(file, "two\n");
  git(local, "commit", "-am", "two");
  const commit = git(local, "rev-parse", "HEAD");
  await writeFile(file, "three\n");
  git(local, "commit", "-am", "three");
  const head = git(local, "rev-parse", "HEAD");
  const attempt = async () => {
    const { preflight_id } = await call("git_revert_preview", { commit });
    const result = await call("git_revert", { commit, preflight_id });
    assert.equal(result.status, "conflict");
    assert.equal(result.operation, "revert");
    assert.equal(result.conflicts[0].path, "file.txt");
    assert.equal(git(local, "rev-parse", "HEAD"), head);
  };
  await attempt();
  const unrelated = path.join(local, "mine.txt");
  await writeFile(unrelated, "keep me");
  git(local, "add", "mine.txt");
  const blocked = await call("git_conflict_abort_preview");
  assert.match(blocked.blocked_reasons.join(), /mine.txt/);
  await assert.rejects(
    call("git_conflict_abort", {
      operation: "revert",
      preflight_id: blocked.preflight_id,
    }),
    /Unrelated/,
  );
  assert.equal(git(local, "show", ":mine.txt"), "keep me");
  assert.equal(await readFile(unrelated, "utf8"), "keep me");
  git(local, "restore", "--staged", "mine.txt");
  await writeFile(clean, "extra edit");
  git(local, "add", "clean.txt");
  const changed = await call("git_conflict_abort_preview");
  assert.match(changed.blocked_reasons.join(), /clean.txt/);
  git(local, "restore", "--staged", "--worktree", "--source=AUTO_MERGE", "clean.txt");
  const { preflight_id } = await call("git_conflict_abort_preview");
  await call("git_conflict_abort", { operation: "revert", preflight_id });
  assert.equal(await readFile(file, "utf8"), "three\n");
  await attempt();
  await writeFile(file, "resolved\n");
  await call("git_stage", { paths: ["file.txt"] });
  git(local, "add", "mine.txt");
  await assert.rejects(
    call("git_conflict_continue", { operation: "revert" }),
    /Unrelated/,
  );
  assert.equal(git(local, "rev-parse", "HEAD"), head);
  assert.equal(git(local, "show", ":mine.txt"), "keep me");
  git(local, "restore", "--staged", "mine.txt");
  await rm(unrelated);
  await call("git_conflict_continue", { operation: "revert" });
  assert.equal(git(local, "rev-parse", "HEAD^"), head);
  assert.equal(git(local, "status", "--porcelain"), "");
});

test("push checks files introduced only in merge resolutions even if later removed", async (t) => {
  const { local, git, call } = await fixture(t);
  git(local, "switch", "-c", "side");
  await writeFile(path.join(local, "side"), "branch");
  git(local, "add", "side");
  git(local, "commit", "-m", "side");
  git(local, "switch", "main");
  git(local, "merge", "--no-ff", "--no-commit", "side");
  await writeFile(path.join(local, ".env"), "fixture only");
  git(local, "add", "-f", ".env");
  git(local, "commit", "-m", "merge resolution");
  const target = { remote: "origin", branch: "main" };
  const merged = await call("git_push_preview", target);
  assert.deepEqual(merged.sensitive_paths, [".env"]);
  git(local, "rm", ".env");
  git(local, "commit", "-m", "remove again");
  const preview = await call("git_push_preview", target);
  assert.deepEqual(preview.sensitive_paths, [".env"]);
  assert.ok(preview.blocked_reasons.length);
  await assert.rejects(
    call("git_push", { ...target, preflight_id: preview.preflight_id }),
  );
});

async function treelessBranch(t, historicalPath) {
  const { root, local, remote, git } = await fixture(t);
  await writeFile(path.join(local, historicalPath), "old fixture\n");
  git(local, "add", "-f", historicalPath);
  git(local, "commit", "-m", "old file");
  git(local, "rm", historicalPath);
  git(local, "commit", "-m", "removed file");
  git(local, "push", "origin", "main");
  git(remote, "config", "uploadpack.allowFilter", "true");
  const cwd = path.join(root, "partial");
  git(root, "clone", "--no-local", "--filter=tree:0", remote, cwd);
  const target = { remote: "origin", branch: "topic" };
  git(cwd, "switch", "-c", target.branch);
  await writeFile(path.join(cwd, "new.txt"), "new\n");
  git(cwd, "add", "new.txt");
  git(cwd, "-c", "user.name=Test", "-c", "user.email=test@example.invalid",
    "-c", "commit.gpgsign=false", "commit", "-m", "topic");
  const tools = gitTools(cwd);
  const preview = tools.find(tool => tool.name === "git_push_preview");
  const push = tools.find(tool => tool.name === "git_push");
  const missing = () => git(cwd, "--no-lazy-fetch", "rev-list", "--objects",
    "--filter=blob:none", "--missing=print", "HEAD").split("\n").filter(line => line.startsWith("?"));
  assert.ok(missing().length);
  return { cwd, remote, git, target, missing, preview, push };
}

test("first publish in a treeless clone keeps preview read-only and validates history before push", async t => {
  const { cwd, remote, git, target, missing, preview, push } = await treelessBranch(t, "old.txt");
  const remotes = () => git(cwd, "config", "--local", "--get-regexp", "^remote\\.");
  const config = remotes();
  const oldBlob = git(remote, "rev-parse", "main^:old.txt");
  const before = missing();
  const v = await preview.execute(target);
  assert.deepEqual(v.first_push.new_paths, ["new.txt"]);
  assert.equal(v.first_push.inherited_count, 3);
  assert.equal(v.paths_truncated, true);
  const args = { ...target, preflight_id: v.preflight_id };
  await push.beforeApproval(args);
  assert.deepEqual(missing(), before);
  await push.execute(args);
  assert.equal(git(remote, "rev-parse", "topic"), v.head);
  assert.deepEqual(missing(), []);
  assert.equal(git(cwd, "status", "--porcelain"), "");
  assert.equal(remotes(), config);
  assert.ok(git(cwd, "--no-lazy-fetch", "rev-list", "--objects", "--missing=print", "HEAD")
    .split("\n").includes("?" + oldBlob), "historical file content should remain unfetched");
});

test("first publish rechecks the partial clone's inherited range after approval", async t => {
  const { remote, git, target, missing, preview, push } = await treelessBranch(t, "old.txt");
  const v = await preview.execute(target);
  const args = { ...target, preflight_id: v.preflight_id };
  await push.beforeApproval(args);
  const before = missing();
  git(remote, "update-ref", "refs/heads/main", "main^");
  await assert.rejects(push.execute(args));
  assert.deepEqual(missing(), before);
  assert.equal(git(remote, "branch", "--list", "topic"), "");
});

test("first publish blocks a credential path hidden in a missing inherited tree", async t => {
  const { remote, git, target, preview, push } = await treelessBranch(t, ".env");
  const v = await preview.execute(target);
  await assert.rejects(push.execute({ ...target, preflight_id: v.preflight_id }), /credential paths/);
  assert.equal(git(remote, "branch", "--list", "topic"), "");
});

test("first publish separates already reachable history, including non-default branches and repeated paths", async (t) => {
  const { local, git, call } = await fixture(t);
  git(local, "push", "origin", "main");
  git(local, "switch", "-c", "release");
  await writeFile(path.join(local, "old.txt"), "release\n");
  git(local, "add", "old.txt");
  git(local, "commit", "-m", "release");
  git(local, "push", "origin", "release");
  git(local, "switch", "-c", "topic");
  const target = { remote: "origin", branch: "topic" };
  const same = await call("git_push_preview", target);
  assert.equal(same.first_push.new_count, 0);
  assert.equal(same.first_push.inherited_count, 2);
  await writeFile(path.join(local, "file.txt"), "topic\n");
  git(local, "commit", "-am", "topic");
  // A stale tracking ref must not cause the new commit to disappear.
  git(local, "update-ref", "refs/remotes/origin/release", "HEAD");
  const preview = await call("git_push_preview", target);
  assert.equal(preview.outgoing_commit_count, 3);
  assert.deepEqual(preview.first_push.new_commits.map(c => c.subject), ["topic"]);
  assert.deepEqual(preview.first_push.new_paths, ["file.txt"]);
  assert.deepEqual(preview.first_push.historical_paths, ["old.txt"]);
  assert.equal(preview.first_push.inherited_count, 2);
  await call("git_push", { ...target, preflight_id: preview.preflight_id });
  assert.equal((await call("git_push_preview", target)).first_push, undefined);
});

test("git_pull merge strategy fast-forwards when possible and merges diverged histories", async (t) => {
  const { local, peer, git, call } = await fixture(t);
  git(local, "push", "-u", "origin", "main");
  git(peer, "pull", "--ff-only", "origin", "main");
  await writeFile(path.join(peer, "ff.txt"), "ff\n");
  git(peer, "add", "ff.txt");
  git(peer, "commit", "-m", "fast forward");
  git(peer, "push", "origin", "main");
  const ffTip = git(peer, "rev-parse", "HEAD");
  const ff = await call("git_pull", { remote: "origin", branch: "main", strategy: "merge", expected_head: ffTip });
  assert.equal(ff.status, "pulled");
  assert.equal(git(local, "rev-parse", "HEAD"), ffTip);
  assert.equal(git(local, "rev-list", "--parents", "-n", "1", "HEAD").trim().split(" ").length, 2);

  await writeFile(path.join(local, "local.txt"), "local\n");
  git(local, "add", "local.txt");
  git(local, "commit", "-m", "local");
  const localHead = git(local, "rev-parse", "HEAD");
  await writeFile(path.join(peer, "remote.txt"), "remote\n");
  git(peer, "add", "remote.txt");
  git(peer, "commit", "-m", "remote");
  git(peer, "push", "origin", "main");
  const remoteTip = git(peer, "rev-parse", "HEAD");
  await assert.rejects(
    call("git_pull", { remote: "origin", branch: "main", expected_head: remoteTip }),
    /Fast-forward failed: diverged/,
  );
  const author = git(local, "config", "--local", "user.name");
  git(local, "config", "--local", "user.name", "");
  await assert.rejects(
    call("git_pull", { remote: "origin", branch: "main", strategy: "merge", expected_head: remoteTip }),
    /Git cannot determine the commit identity/,
  );
  assert.equal(git(local, "rev-parse", "HEAD"), localHead);
  git(local, "config", "--local", "user.name", author);
  git(local, "config", "--local", "pull.twohead", "ours");
  const merged = await call("git_pull", { remote: "origin", branch: "main", strategy: "merge", expected_head: remoteTip });
  assert.equal(merged.status, "pulled");
  assert.equal(git(local, "rev-parse", "HEAD^1"), localHead);
  assert.equal(git(local, "rev-parse", "HEAD^2"), remoteTip);
  assert.equal(await readFile(path.join(local, "local.txt"), "utf8"), "local\n");
  assert.equal(await readFile(path.join(local, "remote.txt"), "utf8"), "remote\n");
  assert.equal(git(local, "config", "--local", "--get", "pull.twohead"), "ours");
});

test("merge pull accepts origin/main into a development branch and locks remote and workspace around approval", async (t) => {
  const { local, peer, git } = await fixture(t);
  git(local, "push", "-u", "origin", "main");
  git(peer, "pull", "--ff-only", "origin", "main");
  git(local, "switch", "-c", "feature/work");
  await writeFile(path.join(local, "feature.txt"), "feature\n");
  git(local, "add", "feature.txt");
  git(local, "commit", "-m", "feature");
  const featureHead = git(local, "rev-parse", "HEAD");
  await writeFile(path.join(peer, "main.txt"), "main\n");
  git(peer, "add", "main.txt");
  git(peer, "commit", "-m", "main");
  git(peer, "push", "origin", "main");
  const mainTip = git(peer, "rev-parse", "HEAD");

  const tool = gitTools(local).find((item) => item.name === "git_pull");
  const args = { remote: "origin", branch: "main", strategy: "merge" };
  const approved = await tool.beforeApproval(args);
  assert.equal(approved.pull.strategy, "merge");
  assert.equal(approved.pull.local_branch, "feature/work");
  assert.equal(approved.pull.remote_head, mainTip);
  assert.equal(approved.cleanBase, undefined);

  await writeFile(path.join(peer, "later.txt"), "later\n");
  git(peer, "add", "later.txt");
  git(peer, "commit", "-m", "later");
  git(peer, "push", "origin", "main");
  const later = git(peer, "rev-parse", "HEAD");
  await assert.rejects(tool.execute(args, { approvedPull: approved.pull }), /Remote branch changed/);
  assert.equal(git(local, "rev-parse", "HEAD"), featureHead);

  const next = await tool.beforeApproval(args);
  assert.equal(next.pull.remote_head, later);
  await writeFile(path.join(local, "feature.txt"), "dirty\n");
  await assert.rejects(tool.execute(args, { approvedPull: next.pull }), /local changes/);
  git(local, "restore", "--", "feature.txt");
  const current = await tool.beforeApproval(args);
  const merged = await tool.execute(args, { approvedPull: current.pull });
  assert.equal(merged.status, "pulled");
  assert.equal(git(local, "rev-parse", "HEAD^1"), featureHead);
  assert.equal(git(local, "rev-parse", "HEAD^2"), later);
  assert.equal(await readFile(path.join(local, "main.txt"), "utf8"), "main\n");
  assert.equal(await readFile(path.join(local, "later.txt"), "utf8"), "later\n");
});

test("merge pull reports conflicts and continues through the existing merge workflow", async (t) => {
  const { local, peer, git, call } = await fixture(t);
  git(local, "push", "-u", "origin", "main");
  git(peer, "pull", "--ff-only", "origin", "main");
  await writeFile(path.join(local, "file.txt"), "local\n");
  git(local, "commit", "-am", "local");
  const before = git(local, "rev-parse", "HEAD");
  await writeFile(path.join(peer, "file.txt"), "remote\n");
  git(peer, "commit", "-am", "remote");
  git(peer, "push", "origin", "main");
  const remoteTip = git(peer, "rev-parse", "HEAD");
  const args = { remote: "origin", branch: "main", strategy: "merge", expected_head: remoteTip };

  const conflicted = await call("git_pull", args);
  assert.equal(conflicted.status, "conflict");
  assert.equal(conflicted.operation, "merge");
  assert.equal(conflicted.remote, "origin");
  assert.equal(conflicted.branch, "main");
  assert.equal(conflicted.conflicts[0].path, "file.txt");
  assert.equal(git(local, "rev-parse", "HEAD"), before);
  const abort = await call("git_conflict_abort_preview");
  assert.deepEqual(abort.conflicted_paths, ["file.txt"]);
  await call("git_conflict_abort", { operation: "merge", preflight_id: abort.preflight_id });
  assert.equal(git(local, "rev-parse", "HEAD"), before);
  assert.equal(git(local, "status", "--porcelain"), "");

  const again = await call("git_pull", args);
  assert.equal(again.status, "conflict");
  await writeFile(path.join(local, "file.txt"), "resolved\n");
  await call("git_stage", { paths: ["file.txt"] });
  await call("git_conflict_continue", { operation: "merge" });
  assert.equal(git(local, "rev-parse", "HEAD^2"), remoteTip);
  assert.equal(await readFile(path.join(local, "file.txt"), "utf8"), "resolved\n");
});

test("merge pull preserves drivers, signing, mergeOptions and ignored-file safety", async (t) => {
  const { local, peer, git, call } = await fixture(t);
  git(local, "push", "-u", "origin", "main");
  git(peer, "pull", "--ff-only", "origin", "main");
  await writeFile(path.join(local, ".git", "info", "exclude"), "ignored.txt\n");
  await writeFile(path.join(local, "ignored.txt"), "local ignored\n");
  await writeFile(path.join(peer, "incoming.txt"), "remote\n");
  git(peer, "add", "incoming.txt");
  git(peer, "commit", "-m", "remote");
  git(peer, "push", "origin", "main");
  const args = { remote: "origin", branch: "main", strategy: "merge", expected_head: git(peer, "rev-parse", "HEAD") };

  git(local, "update-ref", "refs/remotes/origin/other", "HEAD");
  git(local, "branch", "--set-upstream-to=origin/other", "main");
  await assert.rejects(
    call("git_pull", { ...args, expected_head: git(local, "rev-parse", "HEAD") }),
    /upstream/,
  );
  git(local, "branch", "--set-upstream-to=origin/main", "main");
  git(local, "config", "--local", "merge.ours.driver", "true");
  await assert.rejects(call("git_pull", args), /Custom merge drivers/);
  git(local, "config", "--local", "--unset", "merge.ours.driver");
  git(local, "config", "--local", "commit.gpgsign", "true");
  await assert.rejects(call("git_pull", args), /signing/);
  git(local, "config", "--local", "commit.gpgsign", "false");
  git(local, "config", "--local", "branch.main.mergeOptions", "--squash");
  await assert.rejects(call("git_pull", args), /mergeOptions/);
  git(local, "config", "--local", "--unset", "branch.main.mergeOptions");

  await writeFile(path.join(peer, "ignored.txt"), "remote ignored\n");
  git(peer, "add", "-f", "ignored.txt");
  git(peer, "commit", "-m", "ignored");
  git(peer, "push", "origin", "main");
  const tip = git(peer, "rev-parse", "HEAD");
  const before = git(local, "rev-parse", "HEAD");
  await assert.rejects(call("git_pull", { remote: "origin", branch: "main", strategy: "merge", expected_head: tip }));
  assert.equal(git(local, "rev-parse", "HEAD"), before);
  assert.equal(await readFile(path.join(local, "ignored.txt"), "utf8"), "local ignored\n");
});

test("merge pull refuses ignored same-name and file/directory collisions using the verified tip", async (t) => {
  const { local, peer, git, call } = await fixture(t);
  git(local, "push", "-u", "origin", "main");
  git(peer, "pull", "--ff-only", "origin", "main");
  await writeFile(path.join(local, ".git", "info", "exclude"), "local.log\nblocked/\n");
  await writeFile(path.join(peer, ".git", "info", "exclude"), "local.log\n");
  await writeFile(path.join(local, "local.log"), "local\n");
  await writeFile(path.join(peer, "local.log"), "remote\n");
  git(peer, "add", "-f", "local.log");
  git(peer, "commit", "-m", "track remote ignored name");
  await writeFile(path.join(peer, "blocked"), "remote file\n");
  git(peer, "add", "-f", "blocked");
  git(peer, "commit", "-m", "remote file collides with ignored directory");
  git(peer, "push", "origin", "main");

  await writeFile(path.join(local, "local.txt"), "local commit\n");
  git(local, "add", "local.txt");
  git(local, "commit", "-m", "local");
  await mkdir(path.join(local, "blocked"));
  await writeFile(path.join(local, "blocked", "inner.txt"), "keep\n");
  const before = git(local, "rev-parse", "HEAD");
  const args = { remote: "origin", branch: "main", strategy: "merge", expected_head: git(peer, "rev-parse", "HEAD") };
  await assert.rejects(call("git_pull", args), /untracked or ignored path overlaps this merge/);
  assert.equal(git(local, "rev-parse", "HEAD"), before);
  assert.equal(await readFile(path.join(local, "local.log"), "utf8"), "local\n");
  assert.equal(await readFile(path.join(local, "blocked", "inner.txt"), "utf8"), "keep\n");
});

test("chat pull binds the approved destination and local branch even without expected_head", async t => {
  const { local, peer, remote, git } = await fixture(t);
  git(local, "push", "origin", "main");
  git(peer, "pull", "--ff-only", "origin", "main");
  git(peer, "commit", "--allow-empty", "-m", "unexpected");
  const before = git(local, "rev-parse", "HEAD");
  const pull = gitTools(local).find(tool => tool.name === "git_pull");
  const args = { remote: "origin", branch: "main" };
  const { pull: approvedPull } = await pull.beforeApproval(args);
  git(local, "remote", "set-url", "origin", peer);
  await assert.rejects(pull.execute(args, { approvedPull }), /changed after approval/);
  assert.equal(git(local, "rev-parse", "origin/main"), before);
  assert.equal(git(local, "rev-parse", "HEAD"), before);
  git(local, "remote", "set-url", "origin", remote);
  git(local, "switch", "-c", "different");
  await assert.rejects(pull.execute(args, { approvedPull }), /changed after approval/);
  const next = await pull.beforeApproval(args);
  assert.equal((await pull.execute(args, { approvedPull: next.pull })).status, "pulled");
});

test("push never follows a changed checkout or remote after confirmation", async t => {
  // Inject a competing Git client at the last possible boundary before spawn.
  const original = cp.execFile;
  const exec = promisify(original);
  let beforePush;
  cp.execFile = (...args) => original(...args);
  cp.execFile[promisify.custom] = (binary, args, options) => {
    if (args.includes("push")) beforePush();
    return exec(binary, args, options);
  };
  let isolated;
  try {
    syncBuiltinESMExports();
    isolated = await import("../git-extension.mjs?push-race");
  } finally {
    cp.execFile = original;
    syncBuiltinESMExports();
  }
  const { root, local, remote, git, call } = await fixture(t);
  const other = path.join(root, "other.git");
  git(root, "init", "--bare", other);
  const target = { remote: "origin", branch: "main" };
  const preview = await call("git_push_preview", target);
  beforePush = () => {
    git(local, "commit", "--allow-empty", "-m", "not approved");
    git(local, "remote", "set-url", "origin", other);
    git(local, "config", `url.${other}.insteadOf`, remote);
  };
  const push = isolated.gitTools(local).find(tool => tool.name === "git_push");
  await push.execute({ ...target, preflight_id: preview.preflight_id });
  assert.notEqual(git(local, "rev-parse", "HEAD"), preview.head);
  assert.equal(git(other, "for-each-ref"), "");
  assert.equal(git(remote, "rev-parse", "main"), preview.head);
  assert.equal(git(local, "for-each-ref", "refs/remotes/origin"), "");
});

test("real remote lifecycle: preview, first push, tracking, incoming pull, divergence refusal and stale push", async (t) => {
  const f = await fixture(t);
  const { local, peer, remote, git, call } = f;
  const target = { remote: "origin", branch: "main" };
  const initial = await call("git_push_preview", target);
  assert.deepEqual(initial.blocked_reasons, []);
  assert.equal(initial.outgoing_commit_count, 1);
  assert.equal(initial.remote_head, null);
  await call("git_push", { ...target, preflight_id: initial.preflight_id });
  const published = await call("git_push_preview", target);
  assert.equal(published.remote_head, git(remote, "rev-parse", "main"));
  assert.equal(published.head, published.remote_head);
  assert.equal(published.remote_committed_at, git(remote, "log", "-1", "--format=%cI", "main"));
  assert.equal(
    git(remote, "rev-parse", "main"),
    git(local, "rev-parse", "HEAD"),
  );
  assert.equal(
    git(local, "rev-parse", "--abbrev-ref", "@{upstream}"),
    "origin/main",
  );
  git(peer, "pull", "--ff-only", "origin", "main");
  await writeFile(path.join(peer, "incoming.txt"), "remote change\n");
  git(peer, "add", ".");
  git(peer, "commit", "-m", "incoming");
  git(peer, "push", "origin", "main");
  const incoming = await call("git_push_preview", target);
  assert.equal(incoming.remote_head, git(peer, "rev-parse", "main"));
  assert.equal(incoming.remote_committed_at, undefined);
  await call("git_pull", target);
  assert.equal(
    await readFile(path.join(local, "incoming.txt"), "utf8"),
    "remote change\n",
  );
  await writeFile(path.join(local, "file.txt"), "local update\n");
  await call("git_stage", { paths: ["file.txt"] });
  await call("git_commit", {
    message: "local update",
    preflight_id: (await call("git_status")).commit_preflight_id,
  });
  const preview = await call("git_push_preview", target);
  assert.equal(preview.outgoing_commit_count, 1);
  await call("git_branch_create", { name: "fixture/feature" });
  await assert.rejects(
    call("git_push", { ...target, preflight_id: preview.preflight_id }),
    /stale/,
  );
  await call("git_branch_switch", { name: "main" });
  await writeFile(path.join(peer, "peer.txt"), "divergent remote\n");
  git(peer, "add", ".");
  git(peer, "commit", "-m", "divergent");
  git(peer, "push", "origin", "main");
  const before = git(local, "rev-parse", "HEAD");
  await assert.rejects(call("git_pull", target));
  assert.equal(git(local, "rev-parse", "HEAD"), before);
  const blocked = await call("git_push_preview", target);
  assert.ok(blocked.blocked_reasons.includes("Push blocked: diverged 1/1"), blocked.blocked_reasons.join());
  await assert.rejects(
    call("git_push", { ...target, preflight_id: blocked.preflight_id }),
    /blocked/,
  );
});

test("continuing a merge binds its source even with identical resolutions and clean Markdown", async (t) => {
  const { local, git } = await fixture(t);
  const run = (...args) => git(local, ...args);
  const write = text => writeFile(path.join(local, "file.txt"), text);
  for (const branch of ["one", "two"]) {
    run("switch", "-c", branch, "main");
    await write(branch + "\n");
    await writeFile(path.join(local, "README.md"), "Heading\n=======\n");
    run("add", ".");
    run("commit", "-m", branch);
  }
  run("switch", "main");
  await write("local\n");
  run("commit", "-am", "local");
  const tool = gitTools(local).find(t => t.name === "git_conflict_continue");
  const args = { operation: "merge" };
  const resolve = async branch => {
    assert.throws(() => run("merge", branch));
    await write("same resolution\n");
    run("add", "file.txt");
    return (await tool.beforeApproval(args)).conflict;
  };
  const first = await resolve("one");
  run("merge", "--abort");
  const second = await resolve("two");
  await assert.rejects(tool.execute(args, { approvedConflict: first }), /changed after approval/);
  await tool.execute(args, { approvedConflict: second });
  assert.equal(run("rev-parse", "HEAD^2"), run("rev-parse", "two"));
});

for (const operation of ["merge", "rebase", "cherry_pick", "revert"]) {
  test(`${operation}: reject unresolved continue, stale abort, then abort and resolve/continue`, async (t) => {
    const { local, git, call } = await fixture(t);
    const commit = async (text) => {
      await writeFile(path.join(local, "file.txt"), text + "\n");
      git(local, "add", ".");
      git(local, "commit", "-m", text);
      return git(local, "rev-parse", "HEAD");
    };
    git(local, "switch", "-c", "side");
    const side = await commit("side");
    git(local, "switch", "main");
    await commit("main");
    const before = git(local, "rev-parse", "HEAD");
    const begin = () => {
      const args =
        operation === "merge"
          ? ["merge", "side"]
          : operation === "rebase"
            ? ["rebase", "side"]
            : operation === "cherry_pick"
              ? ["cherry-pick", side]
              : ["revert", "--no-edit", side];
      assert.throws(() => git(local, ...args));
    };
    begin();
    assert.equal((await call("git_conflicts")).operation, operation);
    await assert.rejects(
      call("git_conflict_continue", { operation }),
      /Resolve and stage/,
    );
    const preview = await call("git_conflict_abort_preview");
    assert.deepEqual(preview.conflicted_paths, ["file.txt"]);
    await writeFile(
      path.join(local, "file.txt"),
      "resolution edited after preview\n",
    );
    await assert.rejects(
      call("git_conflict_abort", {
        operation,
        preflight_id: preview.preflight_id,
      }),
      /stale/,
    );
    const current = await call("git_conflict_abort_preview");
    await call("git_conflict_abort", {
      operation,
      preflight_id: current.preflight_id,
    });
    assert.equal(git(local, "rev-parse", "HEAD"), before);
    assert.equal(git(local, "status", "--porcelain"), "");
    begin();
    if (operation === "merge") {
      await call("git_stage", { paths: ["file.txt"] });
      await writeFile(path.join(local, "file.txt"), "resolved\n");
      const tool = gitTools(local).find(tool => tool.name === "git_conflict_continue");
      await assert.rejects(tool.beforeApproval({ operation }), /Staged conflict markers: file\.txt:1/);
      await assert.rejects(call("git_conflict_continue", { operation }), /Staged conflict markers: file\.txt:1/);
      assert.equal(git(local, "rev-parse", "HEAD"), before);
    }
    await writeFile(path.join(local, "file.txt"), "resolved\n");
    await call("git_stage", { paths: ["file.txt"] });
    if (operation === "merge") {
      const extra = path.join(local, "normal.txt");
      await writeFile(extra, "keep me");
      await call("git_stage", { paths: ["normal.txt"] });
      await assert.rejects(call("git_conflict_continue", { operation }), /outside the conflict.*normal\.txt/);
      assert.equal(git(local, "rev-parse", "HEAD"), before);
      // Approval can be followed by another editor changing or moving the file.
      const unstage = gitTools(local).find(tool => tool.name === "git_unstage");
      const paths = ["normal.txt"];
      await unstage.beforeApproval({ paths });
      await writeFile(extra, "later edit");
      await assert.rejects(unstage.execute({ paths }), /Preserve staged content.*normal\.txt/);
      await assert.rejects(call("git_stage", { paths }), /Preserve staged content/);
      assert.equal(git(local, "show", ":normal.txt"), "keep me");
      assert.equal(await readFile(extra, "utf8"), "later edit");
      await rm(extra);
      await assert.rejects(call("git_unstage", { paths: ["file.txt", ...paths] }), /Preserve staged content/);
      await assert.rejects(call("git_stage", { paths }), /Preserve staged content/);
      assert.equal(git(local, "show", ":normal.txt"), "keep me");
      assert.equal(git(local, "show", ":file.txt"), "resolved");
      await writeFile(extra, "keep me");
      await call("git_unstage", { paths: ["normal.txt"] });
      assert.equal(await readFile(extra, "utf8"), "keep me");
    }
    const continuation = gitTools(local).find(tool => tool.name === "git_conflict_continue");
    const { conflict } = await continuation.beforeApproval({ operation });
    assert.deepEqual(conflict.paths, ["file.txt"]);
    assert.equal(conflict.staged, 1);
    if (operation === "merge" || operation === "rebase") {
      assert.equal(conflict.branch, operation === "merge" ? "main" : null);
      await writeFile(path.join(local, "file.txt"), "changed after review\n");
      git(local, "add", "file.txt");
      await assert.rejects(continuation.execute({ operation }, { approvedConflict: conflict }), /Git status changed after approval/);
      assert.equal(git(local, "rev-parse", "HEAD"), operation === "rebase" ? side : before);
      await writeFile(path.join(local, "file.txt"), "resolved\n");
      git(local, "add", "file.txt");
    }
    await continuation.execute({ operation }, { approvedConflict: conflict });
    assert.equal((await call("git_conflicts")).operation, "none");
    assert.equal(git(local, "status", "--porcelain"), operation === "merge" ? "?? normal.txt" : "");
    if (operation === "merge") assert.equal(await readFile(path.join(local, "normal.txt"), "utf8"), "keep me");
    assert.equal(
      await readFile(path.join(local, "file.txt"), "utf8"),
      "resolved\n",
    );
    assert.notEqual(git(local, "rev-parse", "HEAD"), before);
  });
}

test("push preview binds destination and remote revision; pull preserves dirty files and rejects incoming external filters", async (t) => {
  const { root, local, peer, remote, git, call } = await fixture(t);
  const target = { remote: "origin", branch: "main" };
  let preview = await call("git_push_preview", target);
  assert.deepEqual(preview.changed_paths, ["file.txt"]);
  const second = path.join(root, "second.git");
  git(root, "init", "--bare", second);
  git(local, "remote", "set-url", "origin", second);
  await assert.rejects(
    call("git_push", { ...target, preflight_id: preview.preflight_id }),
    /stale/,
  );
  git(local, "remote", "set-url", "origin", remote);
  await call("git_push", { ...target, preflight_id: preview.preflight_id });
  git(peer, "pull", "--ff-only", "origin", "main");
  preview = await call("git_push_preview", target);
  await writeFile(path.join(peer, "incoming.txt"), "incoming");
  git(peer, "add", ".");
  git(peer, "commit", "-m", "incoming");
  git(peer, "push", "origin", "main");
  await assert.rejects(
    call("git_push", { ...target, preflight_id: preview.preflight_id }),
    /blocked|stale/,
  );
  await writeFile(path.join(local, "file.txt"), "unsaved");
  await assert.rejects(call("git_pull", target), /local changes/);
  assert.equal(await readFile(path.join(local, "file.txt"), "utf8"), "unsaved");
  const restore = await call("git_restore_preview", { paths: ["file.txt"] });
  await call("git_restore", {
    paths: ["file.txt"],
    preflight_id: restore.preflight_id,
  });
  await writeFile(
    path.join(peer, ".gitattributes"),
    "incoming.txt filter=fixture\n",
  );
  git(peer, "add", ".");
  git(peer, "commit", "-m", "incoming filter");
  git(peer, "push", "origin", "main");
  git(local, "config", "filter.fixture.smudge", "echo should-not-run");
  const head = git(local, "rev-parse", "HEAD");
  await assert.rejects(call("git_pull", target), /external Git filters/);
  assert.equal(git(local, "rev-parse", "HEAD"), head);
});
