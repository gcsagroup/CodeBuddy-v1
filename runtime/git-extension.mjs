import { createPrivateRepoFields } from "./github-create.mjs";
import { execFile } from "node:child_process";
import { lstatSync } from "node:fs";
import { registerToolSessionApproval } from "./tool-session-approval.mjs";
import { createHash, randomUUID } from "node:crypto";
import { lstat, mkdir, readdir, realpath, readFile, readlink, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { isDeepStrictEqual, promisify } from "node:util";
import { ensureGitEnvironment } from "./git-environment.mjs";

const exec = promisify(execFile);
const MAX_OUTPUT = 8 * 1024 * 1024;
const MAX_DIFF = 64 * 1024;
const empty = { type: "object", properties: {}, additionalProperties: false };
export const GIT_READ_TOOL_NAMES = Object.freeze([
  "git_runtime_status",
  "github_runtime_status",
  "git_repository_snapshot",
  "git_status",
  "git_conflicts",
  "git_branches",
  "git_diff",
  "git_restore_preview",
  "git_revert_preview",
  "git_push_preview",
  "git_conflict_abort_preview",
]);
export const GIT_WRITE_TOOL_NAMES = Object.freeze([
  "git_clone",
  "git_publish_private",
  "git_stage",
  "git_unstage",
  "git_commit",
  "git_branch_create",
  "git_branch_switch",
  "git_restore",
  "git_revert",
  "git_pull",
  "git_push",
  "git_conflict_continue",
  "git_conflict_abort",
]);
export const GIT_TOOL_NAMES = Object.freeze([
  ...GIT_READ_TOOL_NAMES,
  ...GIT_WRITE_TOOL_NAMES,
]);
const repositoryQueues = new Map();

// Only grant a reusable scope for a concrete checkout. Nested workspaces,
// gitfiles and unusual layouts retain operation-by-operation approval.
const localCommitTools = ["git_stage", "git_unstage", "git_commit"];
function checkoutKey(cwd, { includeHead = true } = {}) {
  try {
    const dir = path.join(cwd, ".git");
    const git = lstatSync(dir, { bigint: true });
    if (!git.isDirectory()) return;
    const head = lstatSync(path.join(dir, "HEAD"), { bigint: true });
    if (!head.isFile() || !head.ino || !git.ino) return;
    const identity = [git.dev, git.ino, git.birthtimeNs];
    if (includeHead) identity.push(head.dev, head.ino, head.mtimeNs);
    return JSON.stringify([cwd, ...identity.map(String)]);
  } catch {
    return undefined;
  }
}
const pathsSchema = {
  type: "object",
  properties: {
    paths: {
      type: "array",
      minItems: 1,
      maxItems: 256,
      uniqueItems: true,
      items: { type: "string", minLength: 1, maxLength: 1024 },
    },
  },
  required: ["paths"],
  additionalProperties: false,
};
const branchSchema = {
  type: "object",
  properties: { name: { type: "string", minLength: 1, maxLength: 200 } },
  required: ["name"],
  additionalProperties: false,
};
const remoteSchema = {
  type: "object",
  properties: {
    remote: { type: "string", minLength: 1 },
    branch: { type: "string", minLength: 1 },
  },
  required: ["remote", "branch"],
  additionalProperties: false,
};
const operationSchema = {
  type: "object",
  properties: {
    operation: {
      type: "string",
      enum: ["merge", "rebase", "cherry_pick", "revert"],
    },
  },
  required: ["operation"],
  additionalProperties: false,
};
const preflightField = { type: "string", pattern: "^[0-9a-f]{64}$" };
const revertTarget = { type: "string", pattern: "^(HEAD|[0-9a-fA-F]{7,64})$" };
const commitSchema = {
  type: "object",
  properties: {
    message: { type: "string", minLength: 1, maxLength: 4096 },
    preflight_id: preflightField,
  },
  required: ["message", "preflight_id"],
  additionalProperties: false,
};
const diffSchema = {
  type: "object",
  properties: {
    scope: { type: "string", enum: ["working_tree", "staged", "base"] },
    base: { oneOf: [{ type: "string" }, { type: "null" }] },
    paths: {
      type: "array",
      maxItems: 256,
      items: { type: "string", minLength: 1 },
    },
  },
  required: ["scope"],
  additionalProperties: false,
};

function assertArguments(args, allowed) {
  if (
    !args ||
    typeof args !== "object" ||
    Array.isArray(args) ||
    Object.keys(args).some((key) => !allowed.includes(key))
  )
    throw new TypeError("Invalid Git tool arguments");
}

function repositoryEnvironment(input) {
  // Git needs executable/config locations, not the model, MCP or provider credentials.
  const allowed = new Set([
    "PATH",
    "PATHEXT",
    "SYSTEMROOT",
    "WINDIR",
    "COMSPEC",
    "TEMP",
    "TMP",
    "TMPDIR",
    "HOME",
    "USERPROFILE",
    "HOMEDRIVE",
    "HOMEPATH",
    "APPDATA",
    "LOCALAPPDATA",
    "PROGRAMFILES",
    "PROGRAMFILES(X86)",
    "COMMONPROGRAMFILES",
    "LANG",
    "LC_ALL",
    "LC_CTYPE",
    "TZ",
  ]);
  const env = Object.fromEntries(
    Object.entries(input).filter(
      ([key, value]) =>
        allowed.has(key.toUpperCase()) && typeof value === "string",
    ),
  );
  return {
    ...env,
    GIT_OPTIONAL_LOCKS: "0",
    GIT_NO_LAZY_FETCH: "1",
    GIT_LITERAL_PATHSPECS: "1",
    GIT_TERMINAL_PROMPT: "0",
    GCM_INTERACTIVE: "never",
    GH_PROMPT_DISABLED: "1",
    GH_NO_UPDATE_NOTIFIER: "1",
  };
}

async function withRepositoryLock(root, signal, action) {
  const key = process.platform === "win32" ? root.toLowerCase() : root;
  const previous = repositoryQueues.get(key) ?? Promise.resolve();
  let release;
  const pending = new Promise((resolve) => {
    release = resolve;
  });
  repositoryQueues.set(key, pending);
  try {
    await previous;
    signal?.throwIfAborted();
    return await action();
  } finally {
    release();
    if (repositoryQueues.get(key) === pending) repositoryQueues.delete(key);
  }
}

function boundedDiff(scope, bytes) {
  if (bytes.length <= MAX_DIFF)
    return { scope, text: bytes.toString("utf8"), truncated: false };
  let end = MAX_DIFF;
  while ((bytes[end] & 0xc0) === 0x80) end--;
  return {
    scope,
    text: bytes.subarray(0, end).toString("utf8"),
    truncated: true,
  };
}

function parseStatus(bytes, repositoryRoot, includeHead) {
  const records = bytes.toString("utf8").split("\0");
  let branch = "",
    detached = false,
    oid = "",
    upstream = null,
    ahead = 0,
    behind = 0;
  const entries = [];
  const counts = { total: 0, staged: 0, unstaged: 0, untracked: 0, untracked_directories: 0, conflicted: 0 };
  const add = (entry) => {
    counts.total++;
    if (entries.length < 2000) entries.push(entry);
  };
  for (let i = 0; i < records.length; i++) {
    const record = records[i];
    if (!record) continue;
    if (record.startsWith("# branch.head ")) {
      branch = record.slice(14);
      detached = branch === "(detached)";
      continue;
    }
    if (record.startsWith("# branch.oid ")) {
      oid = record.slice(13);
      continue;
    }
    if (record.startsWith("# branch.upstream ")) {
      upstream = record.slice(18);
      continue;
    }
    if (record.startsWith("# branch.ab ")) {
      const match = /^# branch.ab \+(\d+) -(\d+)$/.exec(record);
      if (!match) throw Error("Invalid Git branch counts");
      ahead = Number(match[1]);
      behind = Number(match[2]);
      continue;
    }
    if (record.startsWith("# ")) continue;
    if (record.startsWith("? ")) {
      counts.untracked++;
      if (record.endsWith("/")) counts.untracked_directories++;
      add({
        path: record.slice(2),
        original_path: null,
        index_status: "?",
        worktree_status: "?",
      });
      continue;
    }
    const fields = record.split(" "),
      type = fields[0],
      count = { 1: 8, 2: 9, u: 10 }[type];
    if (!count || fields.length <= count || fields[1].length !== 2)
      throw Error("Invalid Git status record");
    let original = null;
    if (type === "2") {
      original = records[++i];
      if (!original) throw Error("Incomplete Git rename record");
    }
    // XY can describe both an index and a worktree edit on a single path.
    // Unmerged records have stage masks, not normal index/worktree states.
    if (type === "u") counts.conflicted++;
    else {
      if (fields[1][0] !== ".") counts.staged++;
      if (fields[1][1] !== ".") counts.unstaged++;
    }
    add({
      path: fields.slice(count).join(" "),
      original_path: original,
      index_status: fields[1][0].replace(".", " "),
      worktree_status: fields[1][1].replace(".", " "),
    });
  }
  if (!branch) throw Error("Missing Git branch status");
  if (detached) branch = oid.slice(0, 12);
  return {
    repository_root: repositoryRoot,
    ...(includeHead && { head: oid }),
    branch,
    detached,
    upstream,
    ahead,
    behind,
    counts,
    truncated: counts.total > entries.length,
    entries,
  };
}

function parseConflicts(bytes) {
  const paths = new Map();
  for (const record of bytes.toString("utf8").split("\0").filter(Boolean)) {
    const tab = record.indexOf("\t"),
      stage = Number(record.slice(0, tab).split(" ").at(-1)),
      file = record.slice(tab + 1);
    if (tab < 0 || ![1, 2, 3].includes(stage) || !file)
      throw Error("Invalid Git conflict record");
    if (!paths.has(file)) paths.set(file, new Set());
    paths.get(file).add(stage);
  }
  const classifications = {
    1: ["DD", "both_deleted"],
    2: ["AU", "added_by_us"],
    3: ["UA", "added_by_them"],
    "1,2": ["UD", "deleted_by_them"],
    "1,3": ["DU", "deleted_by_us"],
    "2,3": ["AA", "both_added"],
    "1,2,3": ["UU", "both_modified"],
  };
  return {
    has_conflicts: paths.size > 0,
    total_conflicts: paths.size,
    truncated: paths.size > 500,
    conflicts: [...paths]
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(0, 500)
      .map(([file, stages]) => {
        const sorted = [...stages].sort(),
          [code, kind] = classifications[sorted.join(",")];
        return { path: file, code, kind, stages: sorted };
      }),
  };
}

function validatePaths(paths = []) {
  if (!Array.isArray(paths) || paths.length > 256)
    throw new TypeError(
      "Git paths must contain at most 256 repository-relative paths",
    );
  return paths.map((file) => {
    if (
      typeof file !== "string" ||
      !file ||
      file.length > 1024 ||
      file.includes("\0") ||
      path.posix.isAbsolute(file) ||
      path.win32.isAbsolute(file) ||
      /^[A-Za-z]:/.test(file) ||
      file
        .replaceAll("\\", "/")
        .split("/")
        .some(
          (part) =>
            !part ||
            part === "." ||
            part === ".." ||
            part.toLowerCase() === ".git",
        )
    )
      throw new TypeError(
        "Git paths must be repository-relative without parent traversal or metadata paths",
      );
    return file;
  });
}

/** Fixed Git CLI operations for the frozen UI; Harness owns permission and execution. */
function createGitAdapter(
  cwd,
  {
    gitCommand = "git",
    ghCommand = "gh",
    environment = process.env,
    timeoutMs = 30_000,
    managedWorkspaceRoot,
    dataDir = managedWorkspaceRoot,
    requireWorkspaceRoot = Boolean(managedWorkspaceRoot),
  } = {},
  includeWrites = false,
) {
  if (typeof cwd !== "string" || !path.isAbsolute(cwd))
    throw new TypeError("Git requires an absolute session working directory");
  let repositorySettings = [];
  let verifiedRoot;
  let configuredFilters = [];
  const hooksPath = path.join(cwd, `.codebuddy-no-hooks-${randomUUID()}`);
  async function command(
    binary,
    args,
    {
      signal,
      directory = cwd,
      allowedExitCodes = [],
      timeout = timeoutMs,
      input,
      stableDiagnostics = false,
      expectedDirectory,
      stillBound,
      operation = args[0] ?? "command",
    } = {},
  ) {
    signal?.throwIfAborted();
    if (binary === "git") await ensureGitEnvironment(environment);
    signal?.throwIfAborted();
    const env = repositoryEnvironment(environment);
    if (stableDiagnostics) env.LC_ALL = "C";
    // An automatically allocated task can be inside the developer checkout.
    // Git must never discover that enclosing repository, even after a race.
    if (requireWorkspaceRoot || verifiedRoot === directory)
      env.GIT_CEILING_DIRECTORIES = path.dirname(directory);
    // Recheck after asynchronous environment setup, immediately before spawning.
    if (expectedDirectory !== undefined) {
      const info = lstatSync(directory, { bigint: true });
      if ((stillBound && !stillBound()) || !info.isDirectory() || String(info.dev) + ":" + info.ino !== expectedDirectory)
        throw Error("Workspace changed");
      if (operation === "init") {
        try {
          lstatSync(path.join(directory, ".git"));
          throw Error("Repository changed");
        } catch (error) {
          if (error.code !== "ENOENT") throw error;
        }
      }
    }
    try {
      const pending = exec(binary, args, {
        cwd: directory,
        env,
        signal,
        timeout,
        maxBuffer: MAX_OUTPUT,
        encoding: "buffer",
        windowsHide: true,
      });
      pending.child.stdin?.on("error", () => {});
      pending.child.stdin?.end(input);
      return { ...(await pending), exitCode: 0 };
    } catch (error) {
      if (
        Number.isInteger(error.code) &&
        allowedExitCodes.includes(error.code) &&
        !error.killed &&
        !signal?.aborted
      )
        return {
          stdout: error.stdout,
          stderr: error.stderr,
          exitCode: error.code,
        };
      if (error.code === "ENOENT" || signal?.aborted) throw error;
      // Keep only the storage error category across the process boundary.
      if (error.code === "ENOSPC" || /no space left on device|not enough space on the disk|磁盘空间不足/i.test(String(error.stderr ?? "")))
        throw Object.assign(new Error("ENOSPC: disk full"), { code: "ENOSPC" });
      // Do not echo raw command output: a repository or CLI error may contain credentials.
      throw new Error(
        `${path.basename(binary)} ${operation} failed (${error.killed ? "terminated or timed out" : (error.code ?? "process error")})`,
        { cause: error },
      );
    }
  }
  const git = (args, options) =>
    command(
      gitCommand,
      [
        "--no-pager",
        "--no-optional-locks",
        "--no-replace-objects",
        "--literal-pathspecs",
        "-c",
        `core.hooksPath=${hooksPath}`,
        "-c",
        "core.fsmonitor=false",
        "-c",
        "core.untrackedCache=false",
        "-c",
        "color.ui=false",
        "-c",
        "core.quotepath=false",
        "-c",
        "maintenance.auto=false",
        "-c",
        "gc.auto=0",
        "-c",
        "submodule.recurse=false",
        ...repositorySettings,
        ...args,
      ],
      { operation: args[0], ...options },
    );
  async function repository(signal, configure = true) {
    const directory = await realpath(cwd);
    if (requireWorkspaceRoot) {
      const marker = await lstat(path.join(directory, ".git")).catch(error => {
        if (error.code !== "ENOENT") throw error;
      });
      if (!marker || marker.isSymbolicLink())
        throw Error("当前任务没有 Git 仓库。请在空任务中克隆仓库，或打开已有项目。");
    }
    const { stdout } = await git(["rev-parse", "--show-toplevel"], {
      directory,
      signal,
    });
    let root = stdout.toString("utf8").replace(/[\r\n]+$/, "");
    if (!root || !path.isAbsolute(root))
      throw Error("Git returned an invalid repository root");
    root = await realpath(root);
    const relative = path.relative(root, directory);
    if (requireWorkspaceRoot && relative) throw Error("当前任务的仓库目录已改变");
    if (
      path.isAbsolute(relative) ||
      relative === ".." ||
      relative.startsWith(`..${path.sep}`)
    ) {
      throw Error(
        "Git repository root does not contain the session working directory",
      );
    }
    if (!configure) return root;
    verifiedRoot = root;
    repositorySettings = [];
    const filters = await git(
      [
        "config",
        "--null",
        "--name-only",
        "--get-regexp",
        "^filter\\..*\\.(clean|smudge|process|required)$",
      ],
      { directory: root, signal, allowedExitCodes: [1] },
    );
    configuredFilters = filters.stdout
      .toString("utf8")
      .split("\0")
      .filter(Boolean);
    repositorySettings = configuredFilters.flatMap((key) => [
      "-c",
      `${key}=${key.endsWith(".required") ? "false" : ""}`,
    ]);
    return root;
  }
  function validateGithubSlug(slug) {
    if (typeof slug !== "string" || !/^[a-z0-9][a-z0-9-]{0,38}\/[\w.-]{1,100}$/i.test(slug) ||
        /\/(?:\.|\.\.)$|\.git$/i.test(slug))
      throw Error("请提供 GitHub 仓库的所有者和名称，例如 owner/repo。");
  }

  async function managedDirectory() {
    if (!managedWorkspaceRoot) throw Error("仅支持当前自动创建的任务目录。");
    const base = await realpath(managedWorkspaceRoot);
    const directory = await realpath(cwd);
    const relative = path.relative(managedWorkspaceRoot, cwd);
    if (!/^\d{4}-\d{2}-\d{2}[\\/][^\\/]+$/.test(relative) ||
        path.relative(base, directory) !== relative || (await lstat(cwd)).isSymbolicLink())
      throw Error("当前任务目录已改变，请重新打开任务。");
    return directory;
  }

  async function reviewClone(args) {
    assertArguments(args, ["repository"]);
    const slug = args.repository;
    validateGithubSlug(slug);
    const directory = await managedDirectory();
    if ((await readdir(directory)).length) throw Error("当前任务目录非空。请新建空任务再克隆，以保留现有文件。");
    return { repository: slug, directory };
  }

  async function githubApi(route, fields, signal) {
    const result = await command(ghCommand, ["api", "--hostname", "github.com", route, ...fields],
      { signal, operation: "GitHub" });
    return JSON.parse(result.stdout.toString("utf8"));
  }

  async function githubAccount(signal) {
    const user = await githubApi("user", ["--jq", "{login,id,node_id}"], signal);
    if (!Number.isSafeInteger(user.id) || !/^[a-z0-9][a-z0-9-]{0,38}$/i.test(user.login))
      throw Error("无法核实当前 GitHub 账号。");
    return user;
  }

  async function configureAuthor(user, signal) {
    for (const [key, value] of [["user.name", user.login],
      ["user.email", user.id + "+" + user.login + "@users.noreply.github.com"]]) {
      const existing = await git(["config", "--get", key], { signal, allowedExitCodes: [1] });
      if (existing.exitCode) await git(["config", "--local", key, value], { signal });
    }
  }

  // Keep the verified GitHub receipt outside the cloned task. A matching
  // repository name alone never authorizes attaching an existing repository.
  function publishReceipt(root, name) {
    return path.join(dataDir, "pending-github-publishes", fingerprint(root, name.toLowerCase()) + ".json");
  }

  async function reviewPublish(root, args, signal) {
    assertArguments(args, ["name"]);
    if (typeof args.name !== "string") throw Error("请指定新仓库名称。");
    validateGithubSlug("user/" + args.name);
    const checkout = checkoutKey(root);
    if (root !== await managedDirectory() || !checkout)
      throw Error("请确认当前任务的仓库。");
    const branch = await currentBranch(root, signal);
    const saved = await readFile(publishReceipt(root, args.name), "utf8").then(JSON.parse, error => {
      if (error.code !== "ENOENT") throw error;
    });
    const names = (await git(["remote"], { signal })).stdout.toString().trim().split(/\r?\n/);
    const renamed = !!saved && names.includes("upstream");
    const remote = { remote: renamed ? "upstream" : "origin", branch };
    const [fetch, push] = await Promise.all([
      remoteTarget(root, remote, signal, false), remoteTarget(root, remote, signal, true),
    ]);
    const source = /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\.git$/.exec(fetch.destination)?.[1];
    if (!source || push.destination !== fetch.destination ||
        names.some(name => name !== remote.remote && !(renamed && name === "origin")))
      throw Error("仅支持单一 GitHub 来源的克隆仓库，未更改远端。");
    validateGithubSlug(source);
    const user = await githubAccount(signal);
    const target = user.login + "/" + args.name;
    if (source.toLowerCase() === target.toLowerCase()) throw Error("请使用与来源仓库不同的名称。");
    // Switching back recreates HEAD. Only an individual approval is bound
    // to that file; recovery still requires the original .git and branch.
    const identity = { source, target, branch, accountId: user.id,
      repository: checkoutKey(root, { includeHead: false }) };
    if (!identity.repository || checkoutKey(root) !== checkout) throw Error("仓库已改变，请重新确认。");
    const review = { ...identity, checkout, ownerNodeId: user.node_id };
    if (saved === undefined) return review;
    if (!Number.isSafeInteger(saved?.repoId) || !isDeepStrictEqual(saved.review, identity))
      throw Error("仓库或 GitHub 账号已改变，请切回创建私仓时的账号和工作目录。");
    const linked = renamed && names.includes("origin");
    if (linked) {
      for (const push of [false, true]) {
        const origin = await remoteTarget(root, { remote: "origin", branch }, signal, push);
        if (origin.destination !== "https://github.com/" + target + ".git")
          throw Error("本地 origin 已改变，未更改远端。");
      }
    }
    return { ...review, repoId: saved.repoId, renamed, linked };
  }

  async function publishPrivate(root, args, signal, reviewed, approved) {
    if (!approved || !reviewed.checkout || !isDeepStrictEqual(reviewed, approved))
      throw Error("仓库或 GitHub 账号已改变，请重新确认。");
    const url = "https://github.com/" + reviewed.target + ".git";
    const resolved = await git(["ls-remote", "--get-url", "--", url], { signal });
    if (resolved.stdout.toString().trim() !== url) throw Error("Git 配置重写了仓库地址。");
    const file = publishReceipt(root, args.name);
    const fields = ["--jq", "{id,full_name,private,ownerId:.owner.id}"];
    const retry = reviewed.repoId !== undefined;
    if (!retry) await mkdir(path.dirname(file), { recursive: true });
    const result = retry
      ? await githubApi("repos/" + reviewed.target, fields, signal)
      : await githubApi("graphql", createPrivateRepoFields(reviewed.ownerNodeId, args.name), signal);
    if (result.full_name !== reviewed.target || result.private !== true || result.ownerId !== reviewed.accountId ||
        !Number.isSafeInteger(result.id) || (retry && result.id !== reviewed.repoId))
      throw Error("未能核实目标私仓，未更改本地远端。");
    try {
      if (!retry) {
        const { checkout, ownerNodeId, ...identity } = reviewed;
        await writeFile(file, JSON.stringify({ review: identity, repoId: result.id }),
          { flag: "wx", mode: 0o600, flush: true });
      }
      const current = await reviewPublish(root, args, signal);
      if (!isDeepStrictEqual(current, retry ? reviewed :
          { ...reviewed, repoId: result.id, renamed: false, linked: false })) throw Error("Repository changed");
      await configureAuthor({ login: reviewed.target.split("/")[0], id: reviewed.accountId }, signal);
      const helper = "credential." + url + ".helper";
      const helpers = await git(["config", "--local", "--null", "--get-all", helper],
        { signal, allowedExitCodes: [1] });
      const cliHelper = "!gh auth git-credential";
      if (!helpers.stdout.toString().endsWith("\0" + cliHelper + "\0")) {
        await git(["config", "--local", "--add", helper, ""], { signal });
        await git(["config", "--local", "--add", helper, cliHelper], { signal });
      }
      if (!current.renamed) await git(["remote", "rename", "origin", "upstream"], { signal });
      // Finish an interrupted rename without replacing an unrelated origin.
      if (!current.linked) {
        try {
          await git(["remote", "add", "origin", url]);
        } catch (error) {
          if (!current.renamed) await git(["remote", "rename", "upstream", "origin"]);
          throw error;
        }
      }
      await git(["branch", "--unset-upstream", reviewed.branch], { allowedExitCodes: [128] });
      await unlink(file);
      return { origin: reviewed.target, upstream: reviewed.source, branch: reviewed.branch, pushed: false,
        push_preview_args: { remote: "origin", branch: reviewed.branch } };
    } catch {
      throw Error("私有仓库 " + reviewed.target + " 已创建，本地关联未完成。请用原账号和相同仓库名重试关联。");
    }
  }

  // Share the desktop clone path. Only the desktop supplies account setup.
  // Chat downloads public HTTPS repositories without a credential helper.
  async function cloneGithub(slug, configure, signal) {
    const url = "https://github.com/" + slug + ".git";
    const directory = await realpath(cwd);
    const options = { directory, signal, timeout: 120000 };
    const helper = "credential.https://github.com.helper=";
    const args = ["-c", helper, ...(configure ? ["-c", helper + "!gh auth git-credential"] : []),
      "-c", "protocol.allow=never", "-c", "protocol.https.allow=always"];
    if (!configure) {
      const resolved = await git(["ls-remote", "--get-url", "--", url], options);
      if (resolved.stdout.toString("utf8").trim() !== url) throw Error("Git 配置重写了克隆地址。");
      args.push("-c", "http.followRedirects=false");
    }
    await git([...args, "clone", "--no-checkout", "--no-recurse-submodules", "--", url, "."], options);
    // Apply existing filter and hook restrictions before materialising files.
    if (path.relative(directory, await repository(signal))) throw Error("Repository changed");
    if (configure) await configure();
    const run = (command, allowedExitCodes = []) =>
      git(["--git-dir=.git", "--work-tree=.", ...command], { ...options, allowedExitCodes });
    const head = await run(["rev-parse", "--verify", "--quiet", "HEAD"], [1]);
    if (!head.exitCode) await run(["read-tree", "-m", "-u", "HEAD"]);
    return { repository_root: directory, repository: slug, head: head.stdout.toString("utf8").trim() || null };
  }

  async function statusBytes(root, signal, { compact, timeout } = {}) {
    return (
      await git(
        ["status", "--porcelain=v2", "--branch", "-z", compact ? "--untracked-files=normal" : "--untracked-files=all"],
        { directory: root, signal, timeout },
      )
    ).stdout;
  }
  async function status(root, signal, { includeHead = false, ...options } = {}) {
    const bytes = await statusBytes(root, signal, options);
    const state = parseStatus(bytes, root, includeHead);
    // Collapsed untracked directories are display-only. Never mint a commit
    // preflight from a different status stream than the write path checks.
    if (options.compact && state.entries.some(e => e.index_status === "?" && e.path.endsWith("/"))) return state;
    // Porcelain v2 includes HEAD, branch, staged modes and full object IDs.
    if (
      !state.truncated &&
      !state.detached &&
      state.entries.some((entry) => ![" ", "?"].includes(entry.index_status))
    )
      state.commit_preflight_id = fingerprint(
        root,
        await realpath(cwd),
        bytes.toString("base64"),
      );
    return state;
  }
  async function statusForReview(root, signal) {
    const summary = await status(root, signal, { compact: true });
    // Only a staged review needs the same complete input as reviewCommit.
    // A collapsed directory can describe the tree, never authorize a write.
    if (summary.truncated || summary.commit_preflight_id ||
        !summary.entries.some(e => ![" ", "?"].includes(e.index_status)) ||
        !summary.entries.some(e => e.index_status === "?" && e.path.endsWith("/"))) return summary;
    try {
      return await status(root, signal);
    } catch (error) {
      if (error.cause?.code !== "ERR_CHILD_PROCESS_STDIO_MAXBUFFER") throw error;
      return { ...summary, truncated: true };
    }
  }
  async function conflicts(root, signal, { includeResolutions = false } = {}) {
    const result = parseConflicts(
      (
        await git(["ls-files", "--unmerged", "--stage", "-z"], {
          directory: root,
          signal,
        })
      ).stdout,
    );
    const directory = (
      await git(["rev-parse", "--absolute-git-dir"], {
        directory: root,
        signal,
      })
    ).stdout
      .toString("utf8")
      .replace(/[\r\n]+$/, "");
    if (!path.isAbsolute(directory))
      throw Error("Git returned an invalid state directory");
    let operation = result.has_conflicts ? "unknown" : "none";
    outer: for (const [name, markers] of [
      ["unknown", ["sequencer/todo"]],
      ["rebase", ["rebase-merge", "rebase-apply"]],
      ["merge", ["MERGE_HEAD"]],
      ["cherry_pick", ["CHERRY_PICK_HEAD"]],
      ["revert", ["REVERT_HEAD"]],
    ]) {
      for (const marker of markers) {
        try {
          await lstat(path.join(directory, marker));
          operation = name;
          break outer;
        } catch (error) {
          if (error.code !== "ENOENT") throw error;
        }
      }
    }
    // The panel needs to distinguish edits to a resolution from unrelated
    // partially staged files. Leave the public git_conflicts response unchanged.
    if (includeResolutions && operation !== "none") {
      const scope = await conflictPaths({ directory: root, signal });
      result.resolution_paths = scope.truncated ? [] : scope.conflicts.map(entry => entry.path);
    }
    return { ...result, operation };
  }
  async function branches(root, signal) {
    const { stdout } = await git(
      [
        "for-each-ref",
        "--format=%(refname)%00%(HEAD)%00%(upstream:short)%00%(objectname:short)%00",
        "refs/heads",
        "refs/remotes",
      ],
      { directory: root, signal },
    );
    const fields = stdout.toString("utf8").split("\0"),
      result = [];
    for (let i = 0; i + 3 < fields.length; i += 4) {
      const ref = fields[i].replace(/^[\r\n]+/, ""),
        remote = ref.startsWith("refs/remotes/");
      if (!ref.startsWith("refs/heads/") && !remote)
        throw Error("Invalid Git branch record");
      result.push({
        name: ref.replace(/^refs\/(heads|remotes)\//, ""),
        current: fields[i + 1] === "*",
        remote,
        upstream: fields[i + 2] || null,
        commit: fields[i + 3],
      });
    }
    return { truncated: result.length > 1000, branches: result.slice(0, 1000) };
  }
  async function diff(root, args, signal) {
    assertArguments(args, ["scope", "base", "paths"]);
    if (!["working_tree", "staged", "base"].includes(args.scope))
      throw new TypeError("Invalid Git diff scope");
    if (args.scope !== "base" && args.base != null)
      throw new TypeError("Only base diff accepts a base reference");
    const files = validatePaths(args.paths),
      argv = ["diff", "--no-ext-diff", "--no-textconv", "--no-color"];
    if (args.scope === "staged") argv.push("--cached");
    if (args.scope === "base") {
      if (
        typeof args.base !== "string" ||
        !args.base ||
        args.base.includes("\0") ||
        args.base.startsWith("-")
      )
        throw new TypeError("Base diff requires a commit reference");
      const { stdout } = await git(
        ["rev-parse", "--verify", "--end-of-options", `${args.base}^{commit}`],
        { directory: root, signal },
      );
      const oid = stdout.toString("utf8").trim();
      if (!/^[0-9a-f]{40,64}$/.test(oid))
        throw Error("Git returned an invalid base commit");
      argv.push(oid);
    }
    argv.push("--", ...files);
    return boundedDiff(
      args.scope,
      (await git(argv, { directory: root, signal })).stdout,
    );
  }
  async function runtime(binary, expectedPrefix, signal) {
    // A missing working directory also produces ENOENT. Do not report that as
    // an unavailable executable or suggest reinstalling Git.
    await realpath(cwd);
    try {
      const { stdout } = await command(binary, ["--version"], {
        signal,
        timeout: 5000,
      });
      const version = stdout.toString("utf8").split(/\r?\n/, 1)[0];
      if (!version.startsWith(expectedPrefix) || version.length > 256)
        throw Error("Invalid executable version response");
      return { available: true, version };
    } catch (error) {
      if (error.code === "ENOENT") return { available: false, version: null };
      throw error;
    }
  }
  async function selectedPaths(root, args, signal) {
    assertArguments(args, ["paths"]);
    const files = validatePaths(args.paths);
    if (!files.length || new Set(files).size !== files.length)
      throw new TypeError("Select at least one distinct explicit Git path");
    const changed = (await status(root, signal)).entries;
    for (const file of files) {
      const segments = file.replaceAll("\\", "/").split("/");
      if (
        !changed.some(
          (entry) =>
            entry.path === segments.join("/") ||
            entry.original_path === segments.join("/"),
        )
      )
        throw Error(
          "Selected Git path no longer has changes; refresh repository status",
        );
      let current = root;
      for (let index = 0; index < segments.length; index++) {
        current = path.join(current, segments[index]);
        try {
          const entry = await lstat(current);
          if (
            index < segments.length - 1 &&
            (entry.isSymbolicLink() || !entry.isDirectory())
          )
            throw Error("Git path crosses a linked or non-directory ancestor");
          if (index === segments.length - 1 && entry.isDirectory())
            throw Error(
              "Git path must select a file; directory and submodule staging require a separate workflow",
            );
        } catch (error) {
          if (error.code !== "ENOENT") throw error;
        }
      }
    }
    return { files, changed };
  }
  async function requireNoExternalFilters(
    root,
    files,
    signal,
    targetBranch,
    targetRef,
  ) {
    const externalFilters = configuredFilters.filter(
      (key) => !key.endsWith(".required"),
    );
    if (!externalFilters.length) return;
    async function usesFilter(input, source) {
      const attributes = (
        await git(
          [
            "check-attr",
            ...(source ? [`--source=${source}`] : []),
            "-z",
            "--stdin",
            "filter",
          ],
          { directory: root, signal, input },
        )
      ).stdout
        .toString("utf8")
        .split("\0");
      const selected = new Set();
      for (let index = 0; index + 2 < attributes.length; index += 3)
        selected.add(attributes[index + 2]);
      return externalFilters.some((key) =>
        selected.has(key.slice(7, key.lastIndexOf("."))),
      );
    }
    const currentPaths = files
      ? Buffer.from(`${files.join("\0")}\0`)
      : (
          await git(
            ["ls-files", "--cached", "--others", "--exclude-standard", "-z"],
            { directory: root, signal },
          )
        ).stdout;
    let usesExternalFilter =
      currentPaths.length && (await usesFilter(currentPaths));
    const source =
      targetRef ?? (targetBranch ? `refs/heads/${targetBranch}` : null);
    if (!usesExternalFilter && source) {
      const targetPaths = (
        await git(
          ["ls-tree", "--full-tree", "-r", "--name-only", "-z", source],
          { directory: root, signal },
        )
      ).stdout;
      usesExternalFilter =
        targetPaths.length && (await usesFilter(targetPaths, source));
    }
    if (!usesExternalFilter) return;
    throw Error(
      "Repository uses external Git filters; use its configured Git workflow before staging or switching branches",
    );
  }
  async function prepareRestore(root, args, signal) {
    const { files } = await selectedPaths(root, args, signal);
    await requireNoExternalFilters(root, files, signal);
    const options = { directory: root, signal };
    const fullDiff = (
      await git(
        [
          "diff",
          "--no-ext-diff",
          "--no-textconv",
          "--binary",
          "--full-index",
          "--",
          ...files,
        ],
        options,
      )
    ).stdout;
    const index = (
      await git(["ls-files", "--stage", "-z", "--", ...files], options)
    ).stdout;
    const entries = index
      .toString("utf8")
      .split("\0")
      .filter(Boolean)
      .map((row) => {
        const tab = row.indexOf("\t");
        const [mode, oid, stage] = row.slice(0, tab).split(" ");
        return { path: row.slice(tab + 1), mode, oid, stage };
      });
    const changed = (
      await git(["diff", "--name-only", "-z", "--", ...files], options)
    ).stdout
      .toString("utf8")
      .split("\0")
      .filter(Boolean);
    const blocked = [];
    if (!changed.length)
      blocked.push("No tracked working-tree changes to restore");
    for (const file of files) {
      const rows = entries.filter((e) => e.path === file.replaceAll("\\", "/"));
      if (!rows.length)
        blocked.push(`Untracked or missing index path: ${file}`);
      if (rows.some((e) => e.stage !== "0"))
        blocked.push(`Use the conflict workflow for: ${file}`);
      if (rows.some((e) => !["100644", "100755", "120000"].includes(e.mode)))
        blocked.push(`Unsupported index entry: ${file}`);
    }
    const displayed = boundedDiff("working_tree", fullDiff);
    const preview = {
      paths: files,
      changed_paths: changed,
      diff: displayed.text,
      diff_truncated: displayed.truncated,
      blocked_reasons: blocked,
    };
    // Bind the full binary diff and source index, not only the truncated UI text.
    const preflight_id = createHash("sha256")
      .update(JSON.stringify([root, await realpath(cwd), preview]))
      .update(index)
      .update(fullDiff)
      .digest("hex");
    return { ...preview, preflight_id };
  }
  async function currentBranch(root, signal) {
    const { stdout, exitCode } = await git(
      ["symbolic-ref", "--quiet", "HEAD"],
      { directory: root, signal, allowedExitCodes: [1] },
    );
    const ref = stdout.toString("utf8").trim();
    if (exitCode || !ref.startsWith("refs/heads/"))
      throw Error("A checked-out local branch is required");
    return ref.slice("refs/heads/".length);
  }
  const oid = async (root, signal, ref = "HEAD") =>
    (
      await git(
        ["rev-parse", "--verify", "--end-of-options", `${ref}^{commit}`],
        { directory: root, signal },
      )
    ).stdout
      .toString("utf8")
      .trim();
  const fingerprint = (...values) =>
    createHash("sha256").update(JSON.stringify(values)).digest("hex");
  async function remoteTarget(root, args, signal, push) {
    if (
      typeof args.remote !== "string" ||
      !/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(args.remote) ||
      typeof args.branch !== "string" ||
      !args.branch ||
      args.branch.startsWith("-") ||
      args.branch.length > 200
    )
      throw new TypeError("Select a configured remote and a valid branch");
    const options = { directory: root, signal };
    await git(["check-ref-format", `refs/heads/${args.branch}`], options);
    const urls = (
      await git(
        [
          "remote",
          "get-url",
          ...(push ? ["--push"] : []),
          "--all",
          args.remote,
        ],
        options,
      )
    ).stdout
      .toString("utf8")
      .trim()
      .split(/\r?\n/);
    if (urls.length !== 1) throw Error("Select a remote with one destination");
    const destination = urls[0];
    // Reject helper protocols and embedded credentials instead of displaying or executing them.
    if (
      !destination ||
      /[\r\n\0]/.test(destination) ||
      destination.includes("::")
    )
      throw Error("Unsupported remote destination");
    if (/^[a-z]+:\/\//i.test(destination)) {
      const url = new URL(destination);
      if (
        !["https:", "http:", "ssh:", "file:"].includes(url.protocol) ||
        url.password ||
        url.search ||
        url.hash ||
        (["https:", "http:"].includes(url.protocol) && url.username)
      )
        throw Error(
          "Remote destination must not embed credentials or helper options",
        );
    } else if (
      !path.isAbsolute(destination) &&
      !/^[\w.-]+@[\w.-]+:[^\s]+$/.test(destination)
    ) {
      throw Error(
        "Use an absolute local remote path or a supported remote URL",
      );
    }
    return { remote: args.remote, branch: args.branch, destination };
  }
  // Git expands insteadOf once. Give it a unique alias for the already
  // resolved URL so a later config edit cannot redirect the reviewed target.
  function pinnedRemote(destination) {
    const name = "cbd-" + randomUUID();
    const alias = name + "://";
    const base = destination.split("=", 1)[0]; // -c splits at the first '='
    const url = alias + destination.slice(base.length);
    return { name, config: ["-c", `url.${base}.insteadOf=${alias}`,
      "-c", `remote.${name}.url=${url}`, "-c", `remote.${name}.pushurl=${url}`] };
  }

  async function remoteHead(root, target, signal) {
    const pinned = pinnedRemote(target.destination);
    const result = await git(
      [
        ...pinned.config, "ls-remote",
        "--refs",
        pinned.name,
        `refs/heads/${target.branch}`,
      ],
      { directory: root, signal },
    );
    const rows = result.stdout
      .toString("utf8")
      .trim()
      .split(/\r?\n/)
      .filter(Boolean);
    if (!rows.length) return null;
    const [id, ref] = rows[0].split("\t");
    if (
      rows.length !== 1 ||
      !/^[0-9a-f]{40,64}$/.test(id) ||
      ref !== `refs/heads/${target.branch}`
    )
      throw Error("Invalid remote branch receipt");
    return id;
  }
  async function historyPaths(range, options) {
    // Include intermediate edits and merge resolutions, not unchanged parent files.
    const { stdout } = await git([
      "log", "--diff-merges=combined", "--no-renames", "--root", "--format=",
      "--name-only", "-z", ...range, "--",
    ], options);
    return [...new Set(stdout.toString("utf8").split("\0").filter(Boolean))];
  }
  // Use only live refs from the pinned destination, never local tracking refs.
  async function firstPushScope(target, head, outgoing, options) {
    const pinned = pinnedRemote(target.destination);
    const { stdout } = await git([...pinned.config, "ls-remote", "--refs", pinned.name, "refs/heads/*"], options);
    const tips = new Set(stdout.toString("utf8").split("\n").flatMap(line => {
      const [id, ref] = line.split("\t");
      return ref?.startsWith("refs/heads/") && id.length === head.length && /^[0-9a-f]+$/.test(id)
        ? [id] : [];
    }));
    if (!tips.size) return;
    const remaining = await git(
      ["--no-lazy-fetch", "rev-list", "--ignore-missing", "--stdin", head, "--"],
      { ...options, input: [...tips].map(id => `^${id}\n`).join("") },
    );
    const ids = new Set(remaining.stdout.toString("utf8").split(/\s+/).filter(Boolean));
    const inherited = outgoing.filter(commit => !ids.has(commit.id));
    if (!inherited.length) return;
    const fresh = outgoing.filter(commit => ids.has(commit.id));
    const paths = fresh.length ? await historyPaths(["--no-walk=unsorted", "--stdin"], {
      ...options, input: fresh.map(commit => commit.id + "\n").join(""),
    }) : [];
    return { fresh, inherited, paths };
  }
  function firstPushSummary({ fresh, inherited, paths }, changed) {
    const touched = new Set(paths);
    const earlier = changed.filter(file => !touched.has(file));
    return {
      new_count: fresh.length, inherited_count: inherited.length,
      new_commits: fresh.slice(0, 100),
      new_paths: paths.slice(0, 1000), new_path_count: paths.length,
      inherited_commits: inherited.slice(0, 100),
      historical_paths: earlier.slice(0, 1000), historical_path_count: earlier.length,
    };
  }
  function credentialPaths(paths) {
    return paths.filter(file =>
      /(^|\/)(\.env(?:\.(?!example$|sample$)[^/]+)?|id_rsa|id_ed25519|distribution-credentials\.json)$/.test(file),
    );
  }
  // A partial clone may lack trees for commits already on this destination.
  // Enumerate only those trees, without fetching anything during preview.
  async function missingHistoryTrees(inherited, options) {
    const { stdout } = await git([
      "rev-list", "--objects", "--no-object-names", "--filter=blob:none", "--missing=print", "--stdin",
    ], { ...options, input: inherited.map(commit => commit.id + "\n").join("") });
    return stdout.toString("ascii").split("\n")
      .filter(line => /^\?(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(line))
      .map(line => line.slice(1)).sort();
  }
  async function divergence(head, tip, options) {
    const counts = await git(["rev-list", "--left-right", "--count", head + "..." + tip], options)
      .catch(() => null);
    const [ahead, behind] = counts?.stdout.toString().trim().split(/\s+/).map(Number) ?? [];
    return ahead > 0 && behind > 0 ? `${ahead}/${behind}` : null;
  }

  async function preparePush(root, args, signal, includeTime = false) {
    assertArguments(args, ["remote", "branch"]);
    const target = await remoteTarget(root, args, signal, true),
      options = { directory: root, signal };
    const branch = await currentBranch(root, signal),
      head = await oid(root, signal),
      remote = await remoteHead(root, target, signal);
    const blocked = [];
    if ((await conflicts(root, signal)).operation !== "none")
      blocked.push("Finish or abort the current Git operation first");
    let baseKnown = false;
    if (remote) {
      baseKnown =
        (
          await git(["cat-file", "-e", `${remote}^{commit}`], {
            ...options,
            allowedExitCodes: [1, 128],
          })
        ).exitCode === 0;
      if (!baseKnown)
        blocked.push("Remote changed; fetch or pull before reviewing the push");
      else if (
        (
          await git(["merge-base", "--is-ancestor", remote, head], {
            ...options,
            allowedExitCodes: [1],
          })
        ).exitCode
      ) {
        const counts = await divergence(head, remote, options);
        blocked.push(counts ? `Push blocked: diverged ${counts}`
          : "Push would not fast-forward the remote; reconcile the branches first");
      }
    }
    const range = remote && baseKnown ? `${remote}..${head}` : head;
    const commits = (
      await git(["log", "--format=%H%x00%s", "-z", range, "--"], options)
    ).stdout
      .toString("utf8")
      .split("\0");
    const outgoing = [];
    for (let i = 0; i + 1 < commits.length; i += 2)
      outgoing.push({ id: commits[i], subject: commits[i + 1] });
    let changed, scope, missingTrees;
    try {
      changed = await historyPaths([range], options);
    } catch (error) {
      if (remote || blocked.length || error.cause?.code !== 128) throw error;
      const promisor = await git(["config", "--bool", "--get", `remote.${target.remote}.promisor`],
        { ...options, allowedExitCodes: [1] });
      if (promisor.stdout.toString().trim() !== "true") throw error;
      // Still scan every new commit, including intermediate and merge changes.
      scope = await firstPushScope(target, head, outgoing, options);
      if (!scope) throw error;
      missingTrees = await missingHistoryTrees(scope.inherited, options);
      if (!missingTrees.length) throw error;
      changed = scope.paths;
    }
    const sensitive = credentialPaths(changed);
    if (sensitive.length)
      blocked.push(
        "Outgoing history contains credential paths; remove them before pushing",
      );
    const preview = {
      remote: target.remote,
      remote_destination: target.destination,
      branch: target.branch,
      local_branch: branch,
      head,
      remote_head: remote,
      outgoing_commit_count: outgoing.length,
      outgoing_commits: outgoing.slice(0, 100),
      changed_paths: changed.slice(0, 1000),
      paths_truncated: Boolean(missingTrees) || changed.length > 1000,
      sensitive_paths: sensitive,
      blocked_reasons: blocked,
    };
    if (includeTime && !remote && !blocked.length && !scope) {
      try {
        scope = await firstPushScope(target, head, outgoing, options);
      } catch {
        signal?.throwIfAborted(); // Older Git or unavailable refs: keep the full preview.
      }
    }
    return {
      ...(includeTime && scope ? { first_push: firstPushSummary(scope, changed) } : {}),
      ...(!includeTime && missingTrees ? { missingTrees } : {}),
      ...preview,
      // Report only the object verified by ls-remote. Never substitute a stale
      // tracking ref, or make this optional display field part of write approval.
      ...(includeTime && baseKnown ? {
        remote_committed_at: (await git(
          ["log", "-1", "--no-show-signature", "--format=%cI", remote, "--"], options,
        )).stdout.toString("utf8").trim(),
      } : {}),
      preflight_id: fingerprint(
        root,
        await realpath(cwd),
        branch,
        remote,
        preview,
        commits,
        changed,
        ...(missingTrees ? [missingTrees, scope.fresh.map(c => c.id)] : []),
      ),
    };
  }
  async function mergeSafetyBlocks(root, signal, branch) {
    const options = { directory: root, signal };
    const blocked = [];
    if (
      !(
        await git(
          ["config", "--name-only", "--get-regexp", "^merge\\..*\\.driver$"],
          { ...options, allowedExitCodes: [1] },
        )
      ).exitCode
    )
      blocked.push("Custom merge drivers require the original Git workflow");
    if (
      (
        await git(["config", "--bool", "--get", "commit.gpgsign"], {
          ...options,
          allowedExitCodes: [1],
        })
      ).stdout
        .toString()
        .trim() === "true"
    )
      blocked.push("Use the configured commit-signing workflow");
    if (
      branch &&
      (
        await git(["config", "--get", `branch.${branch}.mergeOptions`], {
          ...options,
          allowedExitCodes: [1],
        })
      ).stdout
        .toString()
        .trim()
    )
      blocked.push("Branch mergeOptions require the original Git workflow");
    return blocked;
  }
  async function untrackedOverlap(files, options) {
    const others = (
      await git(["ls-files", "--others", "--directory", "-z"], options)
    ).stdout.toString("utf8").split("\0").filter(Boolean);
    const local = new Set();
    const ancestors = new Set();
    for (const file of others) {
      const key = file.toLowerCase().replace(/\/$/, "");
      local.add(key);
      let parent = path.posix.dirname(key);
      while (parent !== ".") {
        ancestors.add(parent);
        const next = path.posix.dirname(parent);
        if (next === parent) break;
        parent = next;
      }
    }
    return files.some((file) => {
      const key = file.toLowerCase().replace(/\/$/, "");
      if (ancestors.has(key)) return true;
      let parent = key;
      while (parent !== ".") {
        if (local.has(parent)) return true;
        const next = path.posix.dirname(parent);
        if (next === parent) break;
        parent = next;
      }
      return false;
    });
  }
  async function prepareRevert(root, commit, signal) {
    if (
      typeof commit !== "string" ||
      !new RegExp(revertTarget.pattern).test(commit)
    )
      throw new TypeError(
        "Specify HEAD or one commit hash (at least 7 hex digits)",
      );
    const options = { directory: root, signal };
    const head = await oid(root, signal);
    const target = commit === "HEAD" ? head : await oid(root, signal, commit);
    if (commit !== "HEAD" && !target.startsWith(commit.toLowerCase()))
      throw Error("Provide a commit hash, not a named ref");
    const state = await status(root, signal);
    const blocked = [];
    if (state.detached) blocked.push("Check out a local branch first");
    if (state.truncated || state.entries.some((e) => e.index_status !== "?"))
      blocked.push("Preserve staged and tracked changes before reverting");
    if ((await conflicts(root, signal)).operation !== "none")
      blocked.push("Finish or abort the current Git operation first");
    if (
      (
        await git(["merge-base", "--is-ancestor", target, head], {
          ...options,
          allowedExitCodes: [1],
        })
      ).exitCode
    )
      blocked.push("Target is not in the checked-out branch history");
    const [parents, subject] = (
      await git(["show", "-s", "--format=%P%x00%s", target], options)
    ).stdout
      .toString("utf8")
      .trimEnd()
      .split("\0");
    if (parents.includes(" "))
      blocked.push("Merge commits require a mainline choice");
    const paths = (
      await git(
        [
          "diff-tree",
          "--root",
          "--no-renames",
          "--no-commit-id",
          "--name-only",
          "-r",
          "-z",
          target,
        ],
        options,
      )
    ).stdout
      .toString("utf8")
      .split("\0")
      .filter(Boolean);
    if (!paths.length || paths.length > 1000)
      blocked.push("No bounded single-commit change to revert");
    // Git can silently overwrite ignored files when undoing a deletion. Keep
    // untracked directories collapsed, including ignored build trees.
    if (await untrackedOverlap(paths, options))
      blocked.push("An untracked or ignored path overlaps this revert");
    if (!blocked.length)
      await requireNoExternalFilters(root, null, signal, null, parents || null);
    // Do not let repository-defined drivers execute on the host during a merge.
    blocked.push(...(await mergeSafetyBlocks(root, signal)));
    const preview = {
      branch: state.branch,
      head,
      commit: target,
      subject,
      paths: paths.slice(0, 1000),
      blocked_reasons: blocked,
    };
    return {
      ...preview,
      preflight_id: fingerprint(root, await realpath(cwd), preview),
    };
  }
  async function reviewRevert(root, args, signal) {
    assertArguments(args, ["commit", "preflight_id"]);
    const preview = await prepareRevert(root, args.commit, signal);
    if (preview.blocked_reasons.length)
      throw Error(preview.blocked_reasons.join("; "));
    if (args.preflight_id !== preview.preflight_id)
      throw Error(
        "Git revert preview is stale; review the current branch and target again",
      );
    return preview;
  }
  async function reviewPush(root, args, signal) {
    assertArguments(args, ["remote", "branch", "preflight_id"]);
    const preview = await preparePush(
      root,
      { remote: args.remote, branch: args.branch },
      signal,
    );
    if (preview.blocked_reasons.length)
      throw Error(`Git push blocked: ${preview.blocked_reasons.join("; ")}`);
    if (preview.preflight_id !== args.preflight_id)
      throw Error(
        "Git push preview is stale; call git_push_preview for this remote and branch and use its preflight_id, not commit_preflight_id",
      );
    return preview;
  }
  function requireRemoteHead(value) {
    if (typeof value !== "string" || !/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(value))
      throw Error("Invalid remote branch receipt");
  }
  async function reviewPull(root, args, signal, execution = {}) {
    assertArguments(args, ["remote", "branch", "expected_head", "strategy"]);
    const strategy = args.strategy ?? "ff-only";
    if (strategy !== "ff-only" && strategy !== "merge")
      throw new TypeError("Invalid Git pull strategy");
    const target = await remoteTarget(root, args, signal, false);
    const state = await status(root, signal, { includeHead: true });
    if (state.detached) throw Error("A checked-out local branch is required");
    if (args.expected_head !== undefined) {
      requireRemoteHead(args.expected_head);
      if (state.upstream !== `${args.remote}/${args.branch}`)
        throw Error("The upstream branch changed; refresh the repository and try again");
    }
    if (state.entries.length || (await conflicts(root, signal)).operation !== "none")
      throw Error("Commit or restore local changes before pulling");
    await requireNoExternalFilters(root, null, signal);
    let remote;
    if (strategy === "merge") {
      const blocked = await mergeSafetyBlocks(root, signal, state.branch);
      if (blocked.length) throw Error(blocked.join("; "));
      if (execution.approvedPull?.remote_head) remote = execution.approvedPull.remote_head;
      else if (execution.remoteHead) remote = execution.remoteHead;
      else if (args.expected_head !== undefined) remote = args.expected_head;
      else remote = await remoteHead(root, target, signal);
      if (!remote) throw Error("Remote branch not found; refresh the branch list and try again");
      requireRemoteHead(remote);
    }
    return {
      ...target,
      local_branch: state.branch,
      strategy,
      ...(remote ? { remote_head: remote } : {}),
      base: fingerprint(root, checkoutKey(root), state.branch, state.head, state.upstream),
    };
  }
  async function reviewConflict(root, args, signal, name) {
    const options = { directory: root, signal };
    assertArguments(
      args,
      name === "git_conflict_abort"
        ? ["operation", "preflight_id"]
        : ["operation"],
    );
    if (!["merge", "rebase", "cherry_pick", "revert"].includes(args.operation))
      throw new TypeError("Invalid Git conflict operation");
    const current = await conflicts(root, signal);
    if (current.operation !== args.operation)
      throw Error("Git operation changed; refresh the repository");
    if (name === "git_conflict_abort") {
      const preview = await prepareAbort(root, signal);
      if (preview.blocked_reasons.length)
        throw Error(preview.blocked_reasons.join("; "));
      if (preview.preflight_id !== args.preflight_id)
        throw Error(
          "Git abort preview is stale. Run git_conflict_abort_preview and use its operation and preflight_id.",
        );
    } else {
      if (current.has_conflicts)
        throw Error(
          "Resolve and stage all conflicting files before continuing",
        );
      const signing = await git(
        ["config", "--bool", "--get", "commit.gpgsign"],
        { ...options, allowedExitCodes: [1] },
      );
      if (signing.stdout.toString("utf8").trim() === "true")
        throw Error("Use the configured commit-signing workflow to continue");
      await requireNoExternalFilters(root, null, signal);
      // Git clears the unmerged index entries on add, even for an untouched
      // conflict. Check the index (not the working copy) and ignore whitespace.
      const check = await git(
        ["diff", "--cached", "--check", "--no-ext-diff", "--no-textconv", "--"],
        { ...options, stableDiagnostics: true, allowedExitCodes: [2] },
      );
      const markers = [...check.stdout.toString("utf8").matchAll(/^(.+):(\d+): leftover conflict marker\r?$/gm)];
      if (markers.length) await checkConflictMarkers(options, markers);
      const metadata = await conflictMetadata(options);
      const todo = metadata.find(([file]) => file === "rebase-merge/git-rebase-todo");
      if (todo && Buffer.from(todo[1], "base64").toString("utf8")
        .split(/\r?\n/).some(line => /^(exec|x)\s/.test(line.trim())))
        throw Error("Continue this scripted rebase in its original workflow");
      // Rebase detaches HEAD. Bind the review to the complete porcelain output
      // even when a normal commit preflight cannot be issued.
      const bytes = await statusBytes(root, signal, { compact: true });
      const snapshot = parseStatus(bytes, root, true);
      return {
        operation: args.operation, branch: snapshot.detached ? null : snapshot.branch,
        head: snapshot.head, staged: snapshot.counts.staged,
        paths: snapshot.entries.filter(e => ![" ", "?"].includes(e.index_status)).slice(0, 5).map(e => e.path),
        preflight: fingerprint(root, bytes.toString("base64"), metadata),
      };
    }
  }
  async function reviewRestore(root, args, signal) {
    assertArguments(args, ["paths", "preflight_id"]);
    if (
      typeof args.preflight_id !== "string" ||
      !/^[0-9a-f]{64}$/.test(args.preflight_id)
    )
      throw new TypeError(
        "Run git_restore_preview before confirming a restore",
      );
    const preview = await prepareRestore(root, { paths: args.paths }, signal);
    if (preview.blocked_reasons.length)
      throw Error(
        `Git restore blocked: ${preview.blocked_reasons.join("; ")}`,
      );
    if (preview.preflight_id !== args.preflight_id)
      throw Error(
        "Git restore preview is stale; preview current contents again",
      );
    return preview;
  }
  async function reviewBranch(root, args, signal, create) {
    const tracking = !create && args?.remote !== undefined;
    assertArguments(args, tracking ? ["name", "remote", "expected_head"] : ["name"]);
    if (
      typeof args.name !== "string" ||
      args.name.length > 200 ||
      !/^[\p{L}\p{M}\p{N}/_.+-]+$/u.test(args.name) ||
      args.name.startsWith("-") ||
      args.name.includes("..")
    )
      throw new TypeError("Invalid Git branch name");
    const valid = await git(["check-ref-format", "--branch", args.name], {
      directory: root, signal, allowedExitCodes: [1, 128],
    });
    if (valid.exitCode) throw new TypeError("Invalid Git branch name");
    const ref = await git(
      ["show-ref", "--verify", "--quiet", `refs/heads/${args.name}`],
      { directory: root, signal, allowedExitCodes: [1] },
    );
    if (tracking) {
      if (!ref.exitCode) throw Error("Git branch already exists");
      if (args.name === "HEAD") throw Error("Invalid remote branch receipt");
      requireRemoteHead(args.expected_head);
      return reviewPull(root, { remote: args.remote, branch: args.name }, signal);
    }
    if (create && !ref.exitCode) throw Error("Git branch already exists");
    if (!create && ref.exitCode) throw Error("Requested local Git branch does not exist");
    await requireNoExternalFilters(
      root,
      null,
      signal,
      create ? null : args.name,
    );
  }
  async function cleanBranchBase(root, signal, name, args, reviewed) {
    if (name === "git_pull" && (!args.expected_head || args.strategy === "merge")) return;
    const checkout = checkoutKey(cwd);
    if (!checkout || root !== cwd) return;
    const state = await status(root, signal);
    if (state.truncated || state.detached || state.entries.length || (await conflicts(root, signal)).operation !== "none") return;
    const head = await git(["rev-parse", "--verify", "--quiet", "HEAD"], {
      directory: root, signal, allowedExitCodes: [1],
    });
    if (head.exitCode) return;
    const tip = name === "git_branch_switch" && !reviewed
      ? await oid(root, signal, `refs/heads/${args.name}`) : null;
    if (checkout === checkoutKey(cwd))
      return fingerprint(checkout, head.stdout.toString(), name, args, tip, reviewed?.destination);
  }
  async function reviewCommit(root, args, signal) {
    assertArguments(args, ["message", "preflight_id"]);
    if (
      typeof args.message !== "string" ||
      !args.message.trim() ||
      [...args.message.trim()].length > 4096 ||
      args.message.includes("\0")
    )
      throw new TypeError(
        "Commit message must contain 1 to 4096 characters without NUL",
      );
    const branch = await currentBranch(root, signal);
    const signing = await git(["config", "--bool", "--get", "commit.gpgsign"], {
      directory: root,
      signal,
      allowedExitCodes: [1],
    });
    if (signing.stdout.toString("utf8").trim() === "true")
      throw Error(
        "Commit signing is configured; complete the commit using the configured signing workflow",
      );
    if ((await conflicts(root, signal)).operation !== "none")
      throw Error("Finish the Git operation through its conflict workflow");
    const snapshot = await status(root, signal);
    if (snapshot.truncated)
      throw Error("Cannot review a truncated staging area");
    if (!snapshot.commit_preflight_id)
      throw Error("No staged Git changes to commit");
    if (snapshot.commit_preflight_id !== args.preflight_id)
      throw Error(
        "Staging area or branch changed. Review git_status again before committing.",
      );
    return branch;
  }
  async function reviewPaths(root, args, signal, name) {
    const { files, changed } = await selectedPaths(root, args, signal);
    if (name === "git_stage") await requireNoExternalFilters(root, files, signal);
    // Check the full batch again under the repository lock, including after
    // approval. Both add and restore --staged can discard an index-only blob.
    const selected = new Set(files.map(file => file.replaceAll("\\", "/")));
    const partial = changed.filter(entry =>
      (selected.has(entry.path) || selected.has(entry.original_path)) &&
      ![" ", "?"].includes(entry.index_status) && entry.worktree_status !== " ");
    if (partial.length) {
      const state = await conflicts(root, signal, { includeResolutions: name === "git_stage" });
      if (state.operation !== "none") {
        const unresolved = new Set(state.conflicts.map(entry => entry.path));
        const blocked = partial.find(entry => name === "git_unstage" ||
          (!unresolved.has(entry.path) && (entry.worktree_status === "D" ||
            !state.resolution_paths.includes(entry.path))));
        if (blocked) throw Error("Preserve staged content before resolving the conflict: " + blocked.path);
      }
    }
    return files;
  }
  async function revertCommit(root, preview, signal) {
    const { exitCode } = await git(
      ["-c", "rerere.enabled=false", "revert", "--no-edit", preview.commit],
      { directory: root, signal, allowedExitCodes: [1] },
    );
    const head = await oid(root, signal);
    if (exitCode) {
      const state = await conflicts(root, signal);
      if (state.operation !== "revert" || !state.has_conflicts)
        throw Error(
          "No revert commit created. Inspect status and operation before retrying",
        );
      return {
        status: "conflict",
        head,
        target: preview.commit,
        ...state,
        guidance:
          "No commit created. Stop for a decision. To cancel, call git_conflict_abort_preview then git_conflict_abort with its operation and preflight_id. To continue, resolve and stage conflicts then call git_conflict_continue.",
      };
    }
    if (head === preview.head) throw Error("Git created no revert commit");
    return {
      status: "reverted",
      head,
      target: preview.commit,
      branch: preview.branch,
    };
  }
  // Git flags a Markdown underline exactly like a conflict separator. Use
  // zero-context hunks to locate untouched lines in Git's pre-resolution tree.
  async function checkConflictMarkers(options, markers) {
    for (const [file, entries] of Map.groupBy(markers, match => match[1])) {
      const fail = line => { throw Error("Staged conflict markers: " + file + ":" + line); };
      const original = (await git(["cat-file", "blob", "AUTO_MERGE:" + file],
        { ...options, allowedExitCodes: [128] })).stdout.toString("utf8").split(/\r?\n/);
      const diff = await git(["diff", "--cached", "--no-ext-diff", "--no-textconv", "--no-renames",
        "--unified=0", "--inter-hunk-context=0", "AUTO_MERGE", "--", file], options);
      const hunks = [...diff.stdout.toString("utf8").matchAll(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/gm)];
      let offset = 0, cursor = 0;
      for (const [, , value] of entries) {
        const line = Number(value);
        while (cursor < hunks.length) {
          const [, , removed = "1", to, added = "1"] = hunks[cursor];
          const start = Number(to) + (added === "0" ? 1 : 0);
          if (line < start) break;
          if (line < start + Number(added)) fail(line);
          offset += Number(removed) - Number(added);
          cursor++;
        }
        const i = line + offset - 1;
        const underline = original[i];
        if (!underline || !/^=+$/.test(underline) || !original[i - 1]?.trim()) fail(line);
        const left = "<".repeat(underline.length) + " ";
        const right = ">".repeat(underline.length) + " ";
        for (let j = i - 1; j >= 0; j--) {
          if (original[j].startsWith(right)) break;
          if (original[j].startsWith(left)) fail(line);
        }
      }
    }
  }
  // Git keeps the original conflict stages in resolve-undo after git add.
  async function conflictPaths(options) {
    return parseConflicts(
      (await git(["ls-files", "--unmerged", "--resolve-undo", "-z"], options)).stdout,
    );
  }
  // ort records the result before manual edits in AUTO_MERGE, including
  // cleanly merged files. The current index alone cannot identify that scope.
  async function conflictScopeBlocks(root, signal) {
    const options = { directory: root, signal };
    const auto = await git(
      ["rev-parse", "--verify", "--quiet", "AUTO_MERGE^{tree}"],
      { ...options, allowedExitCodes: [1] },
    );
    if (auto.exitCode)
      return [
        "Cannot verify the original conflict scope. Use the original Git client.",
      ];
    // Git moves resolved stages into its resolve-undo records. A binary
    // conflict can initially be byte-identical to HEAD.
    const scope = await conflictPaths(options);
    if (scope.truncated) return ["Cannot verify a truncated conflict scope"];
    const resolutions = new Set(scope.conflicts.map((entry) => entry.path));
    const extra = (
      await git(
        [
          "diff",
          "--cached",
          "--name-only",
          "--no-renames",
          "--no-textconv",
          "--no-ext-diff",
          "-z",
          auto.stdout.toString().trim(),
          "--",
        ],
        options,
      )
    ).stdout
      .toString("utf8")
      .split("\0")
      .filter((file) => file && !resolutions.has(file));
    return extra.length
      ? [
          "Unrelated staged changes outside the conflict. Stop and preserve them before continuing or aborting: " +
            extra.slice(0, 10).join(", "),
        ]
      : [];
  }
  // Identical resolutions can belong to different merges or rebase sequences.
  async function conflictMetadata(options) {
    const directory = (
      await git(["rev-parse", "--absolute-git-dir"], options)
    ).stdout
      .toString("utf8")
      .trim();
    const metadata = [];
    for (const name of [
      "MERGE_HEAD",
      "ORIG_HEAD",
      "MERGE_MSG",
      "MERGE_MODE",
      "AUTO_MERGE",
      "REBASE_HEAD",
      "rebase-merge/orig-head",
      "rebase-merge/stopped-sha",
      "rebase-merge/done",
      "rebase-merge/message",
      "rebase-apply/head-name",
      "rebase-apply/orig-head",
      "rebase-apply/onto",
      "rebase-apply/last",
      "rebase-apply/original-commit",
      "sequencer/head",
      "CHERRY_PICK_HEAD",
      "REVERT_HEAD",
      "rebase-merge/head-name",
      "rebase-merge/onto",
      "rebase-merge/git-rebase-todo",
      "rebase-apply/next",
      "sequencer/todo",
    ]) {
      try {
        metadata.push([
          name,
          (await readFile(path.join(directory, name))).toString("base64"),
        ]);
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
      }
    }
    return metadata;
  }
  async function prepareAbort(root, signal) {
    const options = { directory: root, signal },
      state = await status(root, signal),
      conflict = await conflicts(root, signal);
    const head = await oid(root, signal);
    const working = (
      await git(
        ["diff", "--no-ext-diff", "--no-textconv", "--binary", "--full-index"],
        options,
      )
    ).stdout;
    const staged = (
      await git(
        [
          "diff",
          "--cached",
          "--no-ext-diff",
          "--no-textconv",
          "--binary",
          "--full-index",
        ],
        options,
      )
    ).stdout;
    const index = (await git(["ls-files", "--stage", "-z"], options)).stdout;
    const bytes = [];
    for (const entry of state.entries) {
      if (entry.index_status === "?" && entry.worktree_status === "?") continue;
      const file = path.join(root, entry.path);
      try {
        const stat = await lstat(file);
        bytes.push([
          entry.path,
          stat.isSymbolicLink()
            ? await readlink(file)
            : stat.isFile()
              ? (await readFile(file)).toString("base64")
              : "directory",
        ]);
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
        bytes.push([entry.path, "missing"]);
      }
    }
    const metadata = await conflictMetadata(options);
    const w = boundedDiff("working_tree", working),
      s = boundedDiff("staged", staged);
    const preview = {
      operation: conflict.operation,
      head,
      changed_paths: state.entries.map((e) => e.path),
      conflicted_paths: conflict.conflicts.map((e) => e.path),
      working_diff: w.text,
      working_diff_truncated: w.truncated,
      staged_diff: s.text,
      staged_diff_truncated: s.truncated,
      blocked_reasons: ["merge", "rebase", "cherry_pick", "revert"].includes(
        conflict.operation,
      )
        ? await conflictScopeBlocks(root, signal)
        : ["No supported Git operation is in progress"],
    };
    return {
      ...preview,
      preflight_id: fingerprint(
        root,
        await realpath(cwd),
        preview,
        index.toString("base64"),
        working.toString("base64"),
        staged.toString("base64"),
        bytes,
        metadata,
      ),
    };
  }
  async function checkCommitIdentity(options) {
    for (const field of ["GIT_AUTHOR_IDENT", "GIT_COMMITTER_IDENT"]) {
      const check = await git(["var", field], { ...options, allowedExitCodes: [128] });
      if (check.exitCode === 128)
        throw Error("Git cannot determine the commit identity. Ask the user to configure their Git name and email. Do not invent an identity or edit Git configuration.");
    }
  }
  async function remoteMutation(root, name, args, signal, target) {
    const options = { directory: root, signal };
    if (name === "git_push") {
      const ref = `refs/heads/${target.branch}`;
      const tracking = `refs/remotes/${target.remote}/${target.branch}`;
      const checkout = checkoutKey(root);
      const stillCurrent = async () => {
        const [branch, head, remote] = await Promise.all([
          currentBranch(root, signal), oid(root, signal), remoteTarget(root, target, signal, true),
        ]);
        return branch === target.local_branch && head === target.head &&
          remote.destination === target.remote_destination && checkoutKey(root) === checkout;
      };
      const { name: pinned, config } = pinnedRemote(target.remote_destination);
      const [resolved, previous, valid] = await Promise.all([
        git([...config, "ls-remote", "--get-url", "--", pinned], options),
        git(["rev-parse", "--verify", "--quiet", tracking], { ...options, allowedExitCodes: [1] }),
        stillCurrent(),
      ]);
      if (!valid || resolved.stdout.toString().trim() !== target.remote_destination)
        throw Error("Git push preview is stale; review the branch and remote again");
      if (target.missingTrees) {
        // Only after approval. Scope the filter to the pinned alias; --filter
        // on fetch would persist that temporary remote in the user's config.
        await git([...config, "-c", `remote.${pinned}.promisor=true`,
          "-c", `remote.${pinned}.partialclonefilter=blob:none`, "fetch",
          "--no-write-fetch-head", "--no-tags", "--no-recurse-submodules",
          "--no-auto-maintenance", "--stdin", pinned,
        ], { ...options, input: target.missingTrees.join("\n") + "\n" });
        const allPaths = await historyPaths([target.head], options);
        if (credentialPaths(allPaths).length)
          throw Error("Git push blocked: Outgoing history contains credential paths; remove them before pushing");
        if (!await stillCurrent()) throw Error("Git push preview is stale; review the branch and remote again");
      }
      // preparePush has already required a fast-forward. Also require the exact
      // reviewed old tip (or absence for a new branch) at the remote transaction.
      const pushed = await git([...config, "-c", "push.followTags=false", "push", "--porcelain",
        "--recurse-submodules=no", `--force-with-lease=${ref}:${target.remote_head ?? ""}`,
        pinned, `${target.head}:${ref}`], { ...options, allowedExitCodes: [1] });
      if (pushed.exitCode) throw Error("未能确认推送成功。请刷新远端分支，核对提交和推送权限后再试。");

      // SHA refspecs cannot use -u. Never overwrite a concurrent fetch or
      // report a failed push just because refreshing local tracking failed.
      const receipt = { operation: "push", remote: target.remote, branch: target.branch, status: "pushed" };
      try {
        if (target.branch !== "HEAD" && await stillCurrent()) {
          await git(["update-ref", "--no-deref", tracking, target.head, previous.stdout.toString().trim()], options);
          await git(["branch", "--set-upstream-to=" + tracking, "--", target.local_branch], options);
          return receipt;
        }
      } catch {
        // The remote accepted the push. Only local tracking is incomplete.
      }
      return { ...receipt, tracking_updated: false };
    }
    const expectedTip = target.strategy === "merge" ? target.remote_head : args.expected_head;
    const { tip } = await fetchBranch(root, target, signal, expectedTip);
    if (target.strategy === "merge") {
      const incoming = (
        await git(["diff", "--name-only", "--no-renames", "-z", "HEAD", tip, "--"], options)
      ).stdout.toString("utf8").split("\0").filter(Boolean);
      if (await untrackedOverlap(incoming, options))
        throw Error("An untracked or ignored path overlaps this merge");
      try {
        await git(
          [
            "-c", "rerere.enabled=false",
            "-c", "merge.ff=true",
            "merge", "--strategy=ort", "--ff", "--no-squash", "--no-autostash",
            "--no-overwrite-ignore", "--no-edit", tip,
          ],
          { ...options, operation: "merge" },
        );
      } catch (error) {
        if (error.cause?.code !== 1 && error.cause?.code !== 128) throw error;
        const state = await conflicts(root, signal);
        if (state.operation !== "merge" || !state.has_conflicts) {
          if (error.cause.code === 128) await checkCommitIdentity(options);
          throw error;
        }
        return {
          status: "conflict",
          head: await oid(root, signal),
          target: tip,
          remote: args.remote,
          branch: args.branch,
          ...state,
          guidance:
            "No commit created. Stop for a decision. To cancel, call git_conflict_abort_preview then git_conflict_abort with its operation and preflight_id. To continue, resolve and stage conflicts then call git_conflict_continue.",
        };
      }
      return {
        operation: "pull",
        remote: args.remote,
        branch: args.branch,
        status: "pulled",
        head: await oid(root, signal),
      };
    }
    // Fetch records the remote state even when a divergent local branch rejects the merge.
    try {
      await git(["merge", "--ff-only", "--no-overwrite-ignore", "--no-edit", tip], options);
    } catch (error) {
      if (error.cause?.code !== 128) throw error;
      const counts = await divergence("HEAD", tip, options);
      if (counts) throw Error(`Fast-forward failed: diverged ${counts}`, { cause: error });
      throw error;
    }
    return {
      operation: "pull",
      remote: args.remote,
      branch: args.branch,
      status: "pulled",
    };
  }
  async function fetchBranch(root, target, signal, expectedHead, createTracking = false) {
    const options = { directory: root, signal };
    const tracking = `refs/remotes/${target.remote}/${target.branch}`;
    // A second fetch can overwrite the tracking ref before our first read.
    // Only merge a tip verified against this source, never the ref itself.
    const verifiedTip = expectedHead ?? await remoteHead(root, target, signal);
    if (!verifiedTip) throw Error("Remote branch not found; refresh the branch list and try again");
    // Reuse the push path's pinned transport so a concurrent insteadOf
    // change cannot redirect a previously reviewed URL.
    const pinned = pinnedRemote(target.destination);
    await git(
      [
        ...pinned.config, "fetch",
        "--no-tags",
        "--no-recurse-submodules",
        pinned.name,
        `+refs/heads/${target.branch}:${tracking}`,
      ],
      options,
    );
    const tip = await oid(root, signal, tracking);
    if (tip !== verifiedTip)
      throw Error("Remote branch changed; refresh the branch list and try again");
    await requireNoExternalFilters(root, null, signal, null, tip);
    // Check the local checkout and configured source again after network I/O.
    const current = await reviewPull(root, {
      remote: target.remote, branch: target.branch,
      ...(target.strategy && { strategy: target.strategy }),
      ...(!createTracking && target.strategy !== "merge" && expectedHead && { expected_head: expectedHead }),
    }, signal, target.strategy === "merge" ? { remoteHead: tip } : {});
    if (!isDeepStrictEqual(current, target))
      throw Error("Checkout or remote changed during fetch; refresh the repository and try again");
    if (await oid(root, signal, tracking) !== tip)
      throw Error("Remote branch changed; refresh the branch list and try again");
    return { tracking, tip };
  }
  async function conflictMutation(root, name, args, signal) {
    const options = { directory: root, signal };
    const operation =
      args.operation === "cherry_pick" ? "cherry-pick" : args.operation;
    if (name === "git_conflict_continue") {
      const blocks = await conflictScopeBlocks(root, signal);
      if (blocks.length) throw Error(blocks.join("; "));
    }
    await git(
      [
        "-c",
        "core.editor=true",
        operation,
        name === "git_conflict_abort" ? "--abort" : "--continue",
      ],
      options,
    );
    return {
      operation: args.operation,
      status: name === "git_conflict_abort" ? "aborted" : "continued",
      head: await oid(root, signal),
    };
  }
  async function mutate(root, name, args, signal, reviewed) {
    if (name === "git_revert") return revertCommit(root, reviewed, signal);
    if (["git_push", "git_pull"].includes(name))
      return remoteMutation(root, name, args, signal, reviewed);
    if (["git_conflict_continue", "git_conflict_abort"].includes(name))
      return conflictMutation(root, name, args, signal);
    if (name === "git_restore") {
      const preview = reviewed;
      await git(["restore", "--worktree", "--", ...preview.paths], {
        directory: root,
        signal,
      });
      return { restored_paths: preview.changed_paths };
    }
    if (name === "git_stage" || name === "git_unstage") {
      const files = reviewed;
      if (name === "git_stage") {
        await git(["add", "--", ...files], { directory: root, signal });
        return { staged_paths: files };
      }
      const head = await git(["rev-parse", "--verify", "--quiet", "HEAD"], {
        directory: root,
        signal,
        allowedExitCodes: [1],
      });
      // With no HEAD, unstaging means removing only selected index entries.
      // --cached preserves even files edited after staging; never remove disk files.
      await git(
        head.exitCode
          ? ["rm", "--cached", "--force", "--ignore-unmatch", "--", ...files]
          : ["restore", "--staged", "--", ...files],
        {
          directory: root,
          signal,
        },
      );
      return { unstaged_paths: files };
    }
    if (name === "git_branch_create" || name === "git_branch_switch") {
      if (reviewed) {
        const { tracking } = await fetchBranch(root, reviewed, signal, args.expected_head, true);
        await git(["switch", "--no-guess", "--no-overwrite-ignore", "--track", "-c", args.name, tracking],
          { directory: root, signal });
        return { branch: await currentBranch(root, signal), created: true };
      }
      const create = name === "git_branch_create";
      await git(
        create
          ? ["switch", "--no-guess", "-c", args.name]
          : ["switch", "--no-guess", "--no-overwrite-ignore", "--", args.name],
        { directory: root, signal, stableDiagnostics: true },
      ).catch(error => {
        // Forward only Git's indented list of blocking files, never raw stderr.
        if (error.cause?.code === 1) {
          const files = error.cause.stderr.toString("utf8")
            .match(/would be overwritten by checkout:\r?\n((?:\t[^\r\n]+\r?\n)+)/)?.[1];
          if (files) throw Error("Git switch failed: would overwrite " +
            files.trim().split(/\r?\n\t/).slice(0, 10).join(", "), { cause: error });
        }
        throw error;
      });
      return { branch: await currentBranch(root, signal), created: create };
    }
    const branch = reviewed;
    const options = { directory: root, signal };
    const parent = (
      await git(["rev-parse", "--verify", "--quiet", "HEAD"], {
        ...options,
        allowedExitCodes: [1],
      })
    ).stdout
      .toString()
      .trim();
    // Commit an immutable tree. A later git add in another client must stay staged.
    const tree = (await git(["write-tree"], options)).stdout.toString().trim();
    if (
      (await status(root, signal)).commit_preflight_id !== args.preflight_id ||
      (await currentBranch(root, signal)) !== branch
    )
      throw Error(
        "Staging area or branch changed. Review git_status again before committing.",
      );
    const commit = (
      await git(
        [
          "commit-tree",
          tree,
          ...(parent ? ["-p", parent] : []),
          "-m",
          args.message.trim(),
        ],
        options,
      ).catch(async error => {
        if (error.cause?.code === 128) await checkCommitIdentity(options);
        throw error;
      })
    ).stdout
      .toString()
      .trim();
    const staged = (
      await git(
        [
          "diff-tree",
          "--root",
          "--no-commit-id",
          "--no-renames",
          "-r",
          "--name-only",
          "--no-ext-diff",
          "--no-textconv",
          "-z",
          commit,
        ],
        { directory: root, signal },
      )
    ).stdout
      .toString("utf8")
      .split("\0")
      .filter(Boolean);
    if (!staged.length) throw Error("No staged Git changes to commit");
    await git(
      [
        "update-ref",
        "-m",
        "commit: " + args.message.trim().split(/\r?\n/)[0],
        "refs/heads/" + branch,
        commit,
        parent || "0".repeat(commit.length),
      ],
      options,
    );
    const details = (
      await git(["show", "--no-patch", "--format=%H%x00%s", commit], {
        directory: root,
        signal,
      })
    ).stdout
      .toString("utf8")
      .trimEnd()
      .split("\0");
    if (details.length !== 2 || !/^[0-9a-f]{40,64}$/.test(details[0]))
      throw Error("Git returned an invalid commit receipt");
    return {
      commit: details[0],
      branch,
      subject: details[1],
      committed_paths: staged,
    };
  }
  // Both passes hold the repository lock only while checking the checkout.
  // Never retain a reviewed result or a lock while waiting for the user.
  const reviews = {
    git_publish_private: reviewPublish,
    git_push: reviewPush,
    git_pull: (root, args, signal, _name, execution) => reviewPull(root, args, signal, execution),
    git_commit: reviewCommit,
    git_stage: reviewPaths, git_unstage: reviewPaths, git_restore: reviewRestore,
    git_revert: reviewRevert, git_conflict_abort: reviewConflict, git_conflict_continue: reviewConflict,
    git_branch_create: (root, args, signal) => reviewBranch(root, args, signal, true),
    git_branch_switch: (root, args, signal) => reviewBranch(root, args, signal, false),
  };
  async function execute(name, args, signal, { reviewOnly, cleanBase, approvedPublish, approvedPull, approvedConflict } = {}) {
    if (
      ![
        "git_diff",
        "git_restore_preview",
        "git_push_preview",
        "git_revert_preview",
      ].includes(name) &&
      !GIT_WRITE_TOOL_NAMES.includes(name)
    )
      assertArguments(args, []);
    if (name === "git_runtime_status")
      return {
        ...(await runtime(gitCommand, "git version ", signal)),
        install_url: "https://git-scm.com/downloads",
      };
    if (name === "github_runtime_status") {
      const result = await runtime(ghCommand, "gh version ", signal);
      const authenticated =
        result.available &&
        (
          await command(
            ghCommand,
            ["auth", "status", "--active", "--hostname", "github.com"],
            { signal, allowedExitCodes: [1], timeout: 10_000 },
          )
        ).exitCode === 0;
      return {
        ...result,
        authenticated,
        hostname: "github.com",
        install_url: "https://cli.github.com/",
        login_command: "gh auth login --hostname github.com --web",
      };
    }
    if (name === "git_clone") {
      const clone = await reviewClone(args);
      if (reviewOnly) return { clone };
      return withRepositoryLock(clone.directory, signal, async () => {
        const current = await reviewClone(args);
        if (current.directory !== clone.directory) throw Error("当前任务目录已改变");
        const result = await cloneGithub(current.repository, undefined, signal);
        const user = await githubAccount(signal).catch(() => undefined);
        if (user) await configureAuthor(user, signal);
        return result;
      });
    }
    const initialCheckout = localCommitTools.includes(name) && checkoutKey(cwd);
    const root = await repository(signal, false);
    return withRepositoryLock(root, signal, async () => {
      if (initialCheckout && checkoutKey(cwd) !== initialCheckout)
        throw Error("Git checkout changed while waiting; review the current branch again");
      // Re-resolve after queueing: a retargeted session path must not mutate another repository.
      if ((await repository(signal)) !== root)
        throw Error(
          "Git repository changed while waiting; refresh the session",
        );
      if (GIT_WRITE_TOOL_NAMES.includes(name)) {
        const reviewed = await reviews[name](root, args, signal, name, { reviewOnly, approvedPull });
        if (name === "git_publish_private") return reviewOnly ? { publish: reviewed }
          : publishPrivate(root, args, signal, reviewed, approvedPublish);
        if (reviewOnly) {
          if (name === "git_branch_create" || name === "git_branch_switch" || name === "git_pull")
            return {
              cleanBase: await cleanBranchBase(root, signal, name, args, reviewed),
              ...(name === "git_pull" && { pull: reviewed }),
            };
          if (name === "git_conflict_continue") return { conflict: reviewed };
          if (name === "git_push") return { push: reviewed };
          if (name === "git_revert") return { revert: reviewed };
          return;
        }
        if (approvedConflict && !isDeepStrictEqual(approvedConflict, reviewed))
          throw Error("Git status changed after approval; review conflict resolution again");
        if (approvedPull && !isDeepStrictEqual(approvedPull, reviewed))
          throw Error("Checkout or remote changed after approval; review the pull again");
        if (cleanBase && cleanBase !== await cleanBranchBase(root, signal, name, args, reviewed))
          throw Error("The checkout changed before switching branches. Review git_status again.");
        return mutate(root, name, args, signal, reviewed);
      }
      if (name === "git_status") {
        const state = await statusForReview(root, signal);
        // An incomplete review cannot authorize a commit. Keep the model's
        // sample small without shrinking the workbench or a staged review.
        return state.truncated ? { ...state, entries: state.entries.slice(0, 32) } : state;
      }
      if (name === "git_conflicts") return conflicts(root, signal);
      if (name === "git_branches") return branches(root, signal);
      if (name === "git_diff") return diff(root, args, signal);
      if (name === "git_restore_preview")
        return prepareRestore(root, args, signal);
      if (name === "git_push_preview") return preparePush(root, args, signal, true);
      if (name === "git_revert_preview") {
        assertArguments(args, ["commit"]);
        return prepareRevert(root, args.commit, signal);
      }
      if (name === "git_conflict_abort_preview")
        return prepareAbort(root, signal);
      const [state, conflictState, branchState, working, staged] =
        await Promise.all([
          statusForReview(root, signal),
          conflicts(root, signal),
          branches(root, signal),
          diff(root, { scope: "working_tree" }, signal),
          diff(root, { scope: "staged" }, signal),
        ]);
      return {
        status: state,
        conflicts: conflictState,
        branches: branchState,
        diff: working,
        staged_diff: staged,
      };
    });
  }
  const descriptions = {
    git_publish_private: "Create a NEW private GitHub repository in the signed-in account for this cloned task. Retry the same name to resume an interrupted link. Name only. Preserve original origin as upstream. Does not push. If requested, use push_preview_args for git_push_preview first.",
    git_clone: "Clone a public GitHub repository by owner/repo into the current empty default task. Retains Git history and origin. No destination argument. Never use ZIP as a replacement.",
    git_revert_preview:
      "Review undoing one committed change by hash or HEAD, including an older commit. Shows original paths, not a conflict prediction. Review blocked_reasons before git_revert.",
    git_revert:
      "Create a new inverse commit with git revert using the reviewed commit and preflight_id. Does not push. On conflict stop and report paths; use git_conflict_continue or preview abort only after a decision.",
    git_push_preview:
      "Live remote check, including after push. remote_committed_at is the commit time when the verified remote object is available locally. Compare local head to remote_head (null if branch absent). Review outgoing commits and preflight_id before push. For a new branch with first_push, report first_push.new_count as the new commits pushed. first_push.inherited_count is already on the remote. outgoing_commit_count is total branch history in this case. No write.",
    git_push:
      "Call git_push_preview for this remote and branch first. Pass its preflight_id unchanged, never the commit_preflight_id from git_status. Never force-push or push tags.",
    git_pull:
      "Fetch the selected remote branch and update the current clean branch. Defaults to fast-forward only and rejects divergence. Set strategy to \"merge\" only when the user explicitly asks to merge; then fast-forwards when possible or creates a native merge commit preserving both histories, including origin/main into the current development branch or a same-named branch. Pass expected_head only for the verified current upstream; for a cross-branch merge omit expected_head. On conflicts stop and report the actual files; use the existing git_conflict_continue or git_conflict_abort_preview/git_conflict_abort workflow. Never auto-resolve conflicts.",
    git_conflict_abort_preview:
      "Preview the current Git operation and working/index changes before explicitly aborting. No files are changed.",
    git_conflict_abort:
      "First call git_conflict_abort_preview with no arguments. Abort only with its current operation and preflight_id, never a restore, push or revert preview.",
    git_conflict_continue:
      "Continue the matching merge, rebase, cherry-pick or revert after all conflicts are resolved and staged.",
    git_runtime_status:
      "Check whether Git resolves and runs in the current environment. An unavailable result means executable lookup failed, not proof that Git is uninstalled. Permission, invalid working-directory and execution errors remain errors. Windows lookup includes registered installation locations; do not retry denied commands or initialize a repository to diagnose missing Git.",
    github_runtime_status:
      "Detect GitHub CLI and its github.com authentication status without returning credentials.",
    git_repository_snapshot:
      "Read repository status, conflicts, branches, working diff and staged diff. Does not run a code review.",
    git_status:
      "Read changes and branch tracking. counts covers all status paths even when entries are sampled. Staged and unstaged tracked paths can overlap. Untracked paths are separate and include grouped directories ending in /. Use git_diff with paths for individual examples. After staging, review all staged entries and use commit_preflight_id for git_commit.",
    git_conflicts:
      "Read actual unmerged index stages and the current Git conflict operation.",
    git_branches:
      "Read existing local and remote branches without creating or switching a branch.",
    git_diff:
      "Read a bounded working tree, staged, or commit-base diff. Use git_status for counts. Untracked contents are not part of Git diff.",
    git_restore_preview:
      "Preview restoring explicitly selected working-tree files from the index, preserving staging. Return a content-bound preflight_id and blocking reasons without modifying files.",
    git_restore:
      "After approval of git_restore_preview, discard only its selected working-tree changes using its current preflight_id. Preserve staging and reject stale previews, untracked files and conflicts.",
    git_stage:
      "Stage only the explicitly selected changed repository files. Does not run repository hooks or external filters.",
    git_unstage:
      "Unstage only the selected index entries, preserving working files. Before the first commit, remove these entries from the index; otherwise restore them from HEAD.",
    git_commit:
      "Commit only the reviewed index. Call git_status after staging, verify all staged paths, then pass its commit_preflight_id as preflight_id. Stop on unexpected changes.",
    git_branch_create:
      "Create and switch to a named local branch without discarding local changes.",
    git_branch_switch:
      "Switch to a local branch, or fetch and track a new branch with remote and expected_head. Never force or discard changes.",
  };
  const schemas = {
    git_publish_private: { type: "object", properties: { name: { type: "string", description: "New repository name without owner" } },
      required: ["name"], additionalProperties: false },
    git_clone: { type: "object", properties: { repository: { type: "string", description: "owner/repo" } },
      required: ["repository"], additionalProperties: false },
    git_revert_preview: {
      ...empty,
      properties: { commit: revertTarget },
      required: ["commit"],
    },
    git_revert: {
      ...empty,
      properties: { commit: revertTarget, preflight_id: preflightField },
      required: ["commit", "preflight_id"],
    },
    git_push_preview: remoteSchema,
    git_push: {
      ...remoteSchema,
      properties: { ...remoteSchema.properties, preflight_id: preflightField },
      required: ["remote", "branch", "preflight_id"],
    },
    git_pull: {
      ...remoteSchema,
      properties: {
        ...remoteSchema.properties,
        expected_head: { type: "string", description: "Verified full commit ID of the current upstream; omit for a cross-branch merge" },
        strategy: {
          type: "string",
          enum: ["ff-only", "merge"],
          description: "Defaults to ff-only. Use merge only when the user explicitly asks to merge.",
        },
      },
    },
    git_conflict_continue: operationSchema,
    git_conflict_abort: {
      ...operationSchema,
      properties: {
        ...operationSchema.properties,
        preflight_id: preflightField,
      },
      required: ["operation", "preflight_id"],
    },
    git_diff: diffSchema,
    git_stage: pathsSchema,
    git_unstage: pathsSchema,
    git_restore_preview: pathsSchema,
    git_restore: {
      ...pathsSchema,
      properties: {
        ...pathsSchema.properties,
        preflight_id: { type: "string", pattern: "^[0-9a-f]{64}$" },
      },
      required: ["paths", "preflight_id"],
    },
    git_commit: commitSchema,
    git_branch_create: branchSchema,
    git_branch_switch: {
      ...branchSchema,
      properties: {
        ...branchSchema.properties,
        remote: { type: "string", description: "Configured remote for a new tracking branch only" },
        expected_head: { type: "string", description: "Verified full remote commit ID, required with remote" },
      },
    },
  };
  const tools = (includeWrites ? GIT_TOOL_NAMES : GIT_READ_TOOL_NAMES).map(
    (name) => ({
      name,
      description: descriptions[name],
      inputSchema: schemas[name] ?? empty,
      ...(reviews[name] || name === "git_clone" ? { beforeApproval: (args, signal) => execute(name, args, signal, { reviewOnly: true }) } : {}),
      annotations: {
        readOnlyHint: !GIT_WRITE_TOOL_NAMES.includes(name),
        destructiveHint: GIT_WRITE_TOOL_NAMES.includes(name),
        openWorldHint: name === "github_runtime_status" || name === "git_clone" || name === "git_publish_private",
      },
      execute: (args = {}, execution = {}) =>
        execute(name, args, execution.signal, { cleanBase: execution.cleanBranchBase, approvedPublish: execution.approvedPublish, approvedPull: execution.approvedPull, approvedConflict: execution.approvedConflict }),
    }),
  );
  if (includeWrites) {
    for (const tool of tools.filter(({ name }) => localCommitTools.includes(name))) {
      registerToolSessionApproval(tool, {
        key: cwd,
        dependencies: [gitCommand, environment],
        groupOnly: true,
        contextKey: () => checkoutKey(cwd),
        business: {
          version: 2, id: "git-local-commit", name: "Git 本地提交",
          description: "允许本对话在此仓库暂存、取消暂存和本地提交。不包含推送、回滚、切换分支或执行 Shell 命令。",
          details: [{ label: "仓库", value: cwd }],
          tools: localCommitTools,
        },
      });
    }
  }
  // The workbench reads the same status and commit preflight as the agent,
  // without queuing a second agent call during a running turn.
  // Hold the checkout lock only for local reads, never across an inference.
  async function stagedDiff(root, preflight, signal) {
    return withRepositoryLock(root, signal, async () => {
      const current = async () => preflight && (await status(root, signal)).commit_preflight_id === preflight;
      if (!await current()) return null;
      const patch = await diff(root, { scope: "staged" }, signal);
      return await current() ? patch : null;
    });
  }
  return { tools, run: git, root: repository, status, conflicts, cloneGithub, stagedDiff };
}

export const createGitReader = (cwd, options) => createGitAdapter(cwd, options);
export const gitTools = (cwd, options) =>
  createGitAdapter(cwd, options, true).tools;
