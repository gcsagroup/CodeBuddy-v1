import { MANAGED_WORKSPACES_MARKER } from "./profile.mjs";
import { homedir } from "node:os";
import { join, resolve, dirname, relative, isAbsolute, sep } from "node:path";
import {
  lstat,
  readFile,
  readdir,
  stat,
  realpath,
  mkdir,
  writeFile,
  rename,
} from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import { FileSystemSkillProvider } from "@deepseek-ai/dsh-skill-filesystem";

const hash = (value) => createHash("sha256").update(value).digest("hex");
const key = (value) =>
  process.platform === "win32" ? resolve(value).toLowerCase() : resolve(value);
const absent = (error) => ["ENOENT", "ENOTDIR"].includes(error.code);

// One catalog supplies both Harness candidates and the toolbox inventory. Shared
// files remain owned by their installer; CodeBuddy stores only invocation choices.
export class SkillCatalog {
  constructor(ctx, control, config) {
    this.name = "filesystem";
    this.control = control;
    this.config = config;
    this.sharedRoot = resolve(
      config.sharedSkillDir ?? join(homedir(), ".agents", "skills"),
    );
    this.policyFile = join(config.dshHome, "shared-skills.json");
    this.cache = new Map();
    this.tail = Promise.resolve();
    this.policyTail = Promise.resolve();
    this.messages = [];
    const metadataContext = {
      get: () => undefined,
      logger: { warn: (message) => this.messages.push(message) },
    };
    this.reader = new FileSystemSkillProvider(metadataContext, control, {
      ...config,
      watch: false,
    });
    this.loader = new FileSystemSkillProvider(ctx, control, {
      ...config,
      watch: false,
    });
  }

  async roots(cwd, policy) {
    const roots = await this.reader.roots(cwd);
    if (cwd && this.config.managedWorkspaceRoot) {
      const container = this.config.managedWorkspaceRoot;
      const withinContainer = relative(container, cwd);
      const [task, child] = withinContainer.split(sep);
      if (task && task !== '..' && !isAbsolute(withinContainer)) {
        let boundary = join(container, task);
        // A managed day groups independent workspaces, not a shared skill root.
        if (child && /^\d{4}-\d{2}-\d{2}$/.test(task)) {
          const marker = await lstat(join(boundary, MANAGED_WORKSPACES_MARKER)).catch(error => {
            if (!absent(error)) throw error;
          });
          if (marker?.isDirectory()) boundary = join(boundary, child);
        }
        // Without Git, DSH uses cwd itself. Only rebase this fallback inside
        // a managed task. A nested repository (including a worktree) wins.
        const fallback = boundary !== join(container, task) && relative(boundary, cwd) &&
          roots.some(root => root.projectRoot && !relative(root.projectRoot, cwd)) &&
          !(await lstat(join(cwd, '.git')).catch(error => {
            if (!absent(error)) throw error;
          }));
        for (const root of roots) {
          if (!root.projectRoot) continue;
          const withinProject = relative(root.projectRoot, boundary);
          if ((fallback && !relative(root.projectRoot, cwd)) ||
              (withinProject && withinProject.split(sep)[0] !== '..' && !isAbsolute(withinProject))) {
            root.path = join(boundary, relative(root.projectRoot, root.path));
            root.projectRoot = boundary;
          }
        }
      }
    }
    roots.push({ path: this.sharedRoot, source: "shared", rank: 600 });
    const imported = new Map();
    for (const file of policy.files ?? []) {
      const root = dirname(dirname(file));
      if (!imported.has(root)) imported.set(root, []);
      imported.get(root).push(file);
    }
    for (const [path, onlyFiles] of imported)
      roots.push({ path, onlyFiles, source: 'shared', rank: 601 });
    const seen = new Set();
    const result = [];
    for (const root of roots.sort((a, b) => a.rank - b.rank)) {
      const identity = key(
        await realpath(root.path).catch((error) => {
          if (absent(error)) return root.path;
          throw error;
        }),
      );
      if (seen.has(identity)) continue;
      seen.add(identity);
      result.push(root);
    }
    return result;
  }

  async policy() {
    try {
      const data = JSON.parse(await readFile(this.policyFile, "utf8"));
      if (
        data.version !== 1 ||
        !data.enabled ||
        typeof data.enabled !== "object" ||
        (data.files !== undefined && (!Array.isArray(data.files) || data.files.some(file => typeof file !== 'string' || !isAbsolute(file))))
      )
        throw new Error("Invalid shared skill preferences");
      return data;
    } catch (error) {
      if (absent(error)) return { version: 1, enabled: {} };
      throw error;
    }
  }

  async inventory(cwd) {
    // Serialize scans: upstream diagnostics are collected per observation.
    const work = this.tail.then(() => this.scan(cwd));
    this.tail = work.catch(() => {});
    return work;
  }

  async scan(cwd) {
    const policy = await this.policy();
    const roots = await this.roots(cwd, policy);
    const files = [];
    const diagnostics = [];
    for (const root of roots) {
      let entries;
      try {
        entries = await readdir(root.path, { withFileTypes: true });
      } catch (error) {
        if (!absent(error))
          diagnostics.push(`${root.path}: ${error.code ?? error.message}`);
        continue;
      }
      if (entries.length > 2000) {
        diagnostics.push(`${root.path}: skill directory exceeds 2000 entries`);
        continue;
      }
      entries.sort((a, b) => a.name.localeCompare(b.name));
      // Bound outstanding reads and keep rank/name order for deduplication,
      // even when later files finish first.
      for (let offset = 0; offset < entries.length; offset += 8) {
        const findings = await Promise.all(entries.slice(offset, offset + 8).map(async entry => {
          if (root.skipSystem && entry.name === ".system") return;
          const entryPath = join(root.path, entry.name);
          try {
            const directory = entry.isSymbolicLink() ? (await stat(entryPath)).isDirectory() : entry.isDirectory();
            const file = directory
              ? join(entryPath, "SKILL.md")
              : entry.name.endsWith(".md")
                ? entryPath
                : undefined;
            if (!file) return;
            if (root.onlyFiles && !root.onlyFiles.some(allowed => key(allowed) === key(file))) return;
            const meta = await stat(file);
            if (!meta.isFile()) return;
            if (meta.size > 1_048_576)
              return { diagnostic: `${file}: SKILL.md exceeds 1 MiB` };
            return { file: {
              root,
              file,
              identity: key(await realpath(file)),
              stamp: `${meta.size}:${meta.mtimeMs}:${meta.ctimeMs}`,
            } };
          } catch (error) {
            if (!absent(error))
              return { diagnostic: `${entryPath}: ${error.code ?? error.message}` };
          }
        }));
        for (const finding of findings) {
          if (finding?.file) files.push(finding.file);
          if (finding?.diagnostic) diagnostics.push(finding.diagnostic);
        }
      }
    }
    const signature = hash(
      JSON.stringify([
        roots,
        files.map((f) => [f.file, f.identity, f.stamp]),
        policy,
        diagnostics,
      ]),
    );
    const cacheKey = cwd ?? "";
    const previous = this.cache.get(cacheKey);
    if (previous?.signature === signature) return previous;
    this.messages = [];
    // Parse only the bounded, verified files using the pinned upstream parser.
    const candidates = [];
    const seen = new Set();
    for (const file of files) {
      if (seen.has(file.identity)) continue;
      seen.add(file.identity);
      const stub = {
        name: "",
        provider: this.name,
        source: file.root.source,
        locator: { path: file.file, directory: dirname(file.file) },
      };
      const definition = await this.reader.get(stub, {});
      if (!definition) continue;
      const shared = file.root.source === "shared";
      const allowed = !shared || policy.enabled[file.identity] === true;
      candidates.push({
        ...definition,
        rank: file.root.rank,
        locator: stub.locator,
        invocation: allowed
          ? definition.invocation
          : { modelInvocable: false, userInvocable: false },
        catalogRoot: file.root,
        sharedEnabled: allowed,
        identity: file.identity,
        rawDocument: await readFile(file.file, "utf8"),
      });
    }
    const winners = new Map();
    for (const candidate of candidates) {
      // Pending shared entries must not shadow a usable skill from another source.
      const winner = winners.get(candidate.name);
      candidate.shadowedBy = winner?.path;
      if (!winner && candidate.sharedEnabled)
        winners.set(candidate.name, candidate);
    }
    const snapshot = {
      signature,
      roots,
      candidates,
      diagnostics: [...diagnostics, ...this.messages],
    };
    this.cache.set(cacheKey, snapshot);
    if (this.cache.size > 32) this.cache.delete(this.cache.keys().next().value);
    this.control.invalidate();
    return snapshot;
  }

  async list(options = {}) {
    const { candidates } = await this.inventory(options.cwd);
    return candidates
      .filter((candidate) => candidate.sharedEnabled && !candidate.shadowedBy)
      .map(
        ({
          rawDocument,
          catalogRoot,
          sharedEnabled,
          identity,
          shadowedBy,
          ...candidate
        }) => ({ ...candidate, revision: this.version({ identity, rawDocument, sharedEnabled }) }),
      );
  }

  async get(candidate, options = {}) {
    const snapshot = await this.inventory(options.cwd);
    const current = snapshot.candidates.find(
      (item) => item.name === candidate.name && item.path === candidate.path,
    );
    if (!current?.sharedEnabled || current.shadowedBy) return undefined;
    // Shared reads are scoped to the explicitly enabled skill; tool execution
    // continues through Harness's existing sandbox and approval policy.
    return (current.source === "shared" ? this.reader : this.loader).get(
      current,
      options,
    );
  }

  setEnabled(cwd, file, expectedVersion, enabled) {
    const work = this.policyTail.then(() => this.setEnabledNow(cwd, file, expectedVersion, enabled));
    this.policyTail = work.catch(() => {});
    return work;
  }

  async setEnabledNow(cwd, file, expectedVersion, enabled) {
    const snapshot = await this.inventory(cwd);
    const candidate = snapshot.candidates.find(
      (item) => item.source === "shared" && item.path === file,
    );
    if (!candidate || this.version(candidate) !== expectedVersion)
      throw new Error("stale_source");
    const policy = await this.policy();
    policy.enabled[candidate.identity] = enabled;
    await mkdir(dirname(this.policyFile), { recursive: true });
    const temporary = `${this.policyFile}.${randomUUID()}.tmp`;
    await writeFile(temporary, JSON.stringify(policy, null, 2));
    await rename(temporary, this.policyFile);
    this.cache.clear();
    this.control.invalidate();
  }

  registerSharedSkill(file) {
    const work = this.policyTail.then(async () => {
      const canonical = await realpath(file);
      if (!canonical.endsWith(sep + 'SKILL.md')) throw new Error('Select a SKILL.md file');
      const policy = await this.policy();
      policy.files ??= [];
      if (policy.files.some(existing => key(existing) === key(canonical))) return;
      policy.files.push(canonical);
      await mkdir(dirname(this.policyFile), { recursive: true });
      const temporary = this.policyFile + '.' + randomUUID() + '.tmp';
      await writeFile(temporary, JSON.stringify(policy, null, 2));
      await rename(temporary, this.policyFile);
      this.cache.clear();
      this.control.invalidate();
    });
    this.policyTail = work.catch(() => {});
    return work;
  }

  version(candidate) {
    return hash(
      JSON.stringify([
        candidate.identity,
        candidate.rawDocument,
        candidate.sharedEnabled,
      ]),
    );
  }
  async dispose() {
    await Promise.all([this.reader.dispose(), this.loader.dispose()]);
  }
}

export const name = "codebuddy-skill-catalog";
export const inject = ["skills"];
export function apply(ctx, config) {
  let catalog;
  ctx.skills.registerProvider(
    (control) => (catalog = new SkillCatalog(ctx, control, config)),
  );
  ctx.provide("codebuddySkillCatalog", catalog);
  ctx.effect(() => () => catalog.dispose());
}
