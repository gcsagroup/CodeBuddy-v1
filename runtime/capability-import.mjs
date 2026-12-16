import path from 'node:path';
import { homedir } from 'node:os';
import { readFile, readdir, realpath, stat } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { extensionConfigKey } from './session-extensions.mjs';

const require = createRequire(new URL('../ui/desktop/package.json', import.meta.url));
const { parse: parseToml } = require('smol-toml');
const digest = value => createHash('sha256').update(value).digest('hex');
const identity = value => process.platform === 'win32' ? value.toLowerCase() : value;
const record = value => value && typeof value === 'object' && !Array.isArray(value);
const absent = error => ['ENOENT', 'ENOTDIR'].includes(error.code);
async function document(file, limit = 2 * 1024 * 1024) {
  const info = await stat(file);
  if (!info.isFile()) throw Error('Expected a regular file');
  if (info.size > limit) throw Error('File exceeds import size limit');
  const text = await readFile(file, 'utf8');
  if (Buffer.byteLength(text) > limit) throw Error('File exceeds import size limit');
  return text;
}
function stringMap(value = {}) {
  if (!record(value) || Object.values(value).some(v => typeof v !== 'string')) throw Error('Expected string values');
  return value;
}

// Configuration mapping only: never starts a process, expands a command, or logs a secret.
export function mapImportedMcp(source, name, input, base) {
  if (!record(input)) throw Error('Invalid MCP configuration');
  const supported = source === 'codex'
    ? ['command', 'args', 'env', 'env_vars', 'cwd', 'url', 'http_headers', 'env_http_headers', 'bearer_token_env_var', 'enabled', 'enabled_tools', 'tool_timeout_sec', 'startup_timeout_sec', 'type']
    : ['type', 'command', 'args', 'env', 'cwd', 'url', 'headers', 'disabled'];
  const unknown = Object.keys(input).filter(key => !supported.includes(key));
  if (unknown.length) throw Error('Unsupported MCP fields: ' + unknown.join(', '));
  if (input.type && !['stdio', 'http'].includes(input.type)) throw Error('Only stdio and HTTP MCP are supported');
  if (Boolean(input.command) === Boolean(input.url)) throw Error('Choose exactly one MCP command or URL');
  if (input.type === 'stdio' && !input.command || input.type === 'http' && !input.url) throw Error('MCP transport does not match its configuration');
  const envKeys = new Set();
  const refs = value => {
    for (const match of value.matchAll(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g)) envKeys.add(match[1]);
    if (/\$\{[^}]*[:-]/.test(value)) throw Error('Environment defaults require manual adaptation');
    return value;
  };
  const server = { name };
  if (input.command) {
    if (typeof input.command !== 'string' || !input.command.trim() || /\$\{/.test(input.command) || !Array.isArray(input.args ?? []) || (input.args ?? []).some(v => typeof v !== 'string' || /\$\{/.test(v)))
      throw Error('Command/argument substitutions require manual adaptation');
    server.args = input.args ?? [];
    const cwd = input.cwd ?? base;
    if (typeof cwd !== 'string' || !cwd.trim() || /\$\{/.test(cwd)) throw Error('Invalid MCP working directory');
    if (input.cwd !== undefined) server._meta = { cwd: path.resolve(base, cwd) };
    server.command = /[\\/]/.test(input.command) ? path.resolve(base, cwd, input.command) : input.command;
    server.env = Object.entries(stringMap(input.env)).map(([name, value]) => ({ name, value: refs(value) }));
    if (!Array.isArray(input.env_vars ?? []) || (input.env_vars ?? []).some(v => typeof v !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(v))) throw Error('Unsupported environment variable source');
    for (const key of input.env_vars ?? []) { envKeys.add(key); if (!server.env.some(e => e.name === key)) server.env.push({ name: key, value: '${' + key + '}' }); }
  } else {
    if (typeof input.url !== 'string' || /\$\{/.test(input.url)) throw Error('URL substitutions require manual adaptation');
    const url = new URL(input.url);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw Error('Invalid MCP URL');
    server.type = 'http';
    server.url = input.url;
    server.headers = Object.entries(stringMap(input.http_headers ?? input.headers)).map(([name, value]) => ({ name, value: refs(value) }));
    for (const [name, variable] of Object.entries(stringMap(input.env_http_headers))) {
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(variable)) throw Error('Invalid header environment variable');
      envKeys.add(variable); server.headers.push({ name, value: '${' + variable + '}' });
    }
    if (input.bearer_token_env_var !== undefined) {
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(input.bearer_token_env_var)) throw Error('Invalid token environment variable');
      envKeys.add(input.bearer_token_env_var);
      server.headers.push({ name: 'Authorization', value: 'Bearer ${' + input.bearer_token_env_var + '}' });
    }
    if (input.env || input.cwd || input.args || input.env_vars) throw Error('HTTP MCP contains stdio-only fields');
  }
  if (input.enabled_tools !== undefined && (!Array.isArray(input.enabled_tools) || !input.enabled_tools.length || input.enabled_tools.some(v => typeof v !== 'string' || !v))) throw Error('Unsupported tool allow list');
  if (input.tool_timeout_sec !== undefined && (!Number.isFinite(input.tool_timeout_sec) || input.tool_timeout_sec <= 0 || input.tool_timeout_sec > 3600)) throw Error('Invalid tool timeout');
  if (input.startup_timeout_sec !== undefined) {
    const seconds = input.startup_timeout_sec;
    if (!Number.isFinite(seconds) || seconds < 0.001 || seconds > 3600) throw Error('Invalid MCP startup timeout');
    server._meta = { ...server._meta, startupTimeoutMs: Math.ceil(seconds * 1000) };
  }
  return { type: 'mcp', server, envKeys: [...envKeys],
    ...(input.enabled_tools ? { available_tools: input.enabled_tools } : {}),
    ...(input.tool_timeout_sec ? { timeout: input.tool_timeout_sec } : {}) };
}

// Codex keeps plugin packages separate from standalone MCP configurations.
// Inspect only explicitly enabled, unambiguous local manifests. Never run hooks,
// select a cached version by date, or follow a manifest path out of its package.
async function codexPlugins(home, plugins, items, locations) {
  const configs = [];
  if (!record(plugins)) return configs;
  const cache = path.join(home, 'plugins', 'cache');
  const valid = part => /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,119}$/.test(part);
  let bytes = 0;
  for (const [id, options] of Object.entries(plugins).slice(0, 128)) {
    if (options?.enabled !== true) continue;
    const parts = id.split('@');
    if (parts.length !== 2 || !parts.every(valid)) continue;
    const [name, owner] = parts;
    const dir = path.join(cache, owner, name);
    const item = (kind, file, detail) => items.push({
      id: digest('plugin:' + id + ':' + kind), kind, name, path: file,
      source: 'codex', status: 'unsupported', detail,
    });
    const location = { source: 'codex', path: dir, status: 'scanned' };
    locations.push(location);
    try {
      if (bytes >= 8 * 1024 * 1024) { location.status = 'limited'; break; }
      const canonical = await realpath(dir);
      if (identity(canonical) !== identity(path.join(await realpath(home), 'plugins', 'cache', owner, name))) throw Error();
      const versions = (await readdir(canonical, { withFileTypes: true })).filter(e => e.isDirectory() && valid(e.name));
      if (versions.length !== 1) { location.status = 'error'; continue; }
      const folder = path.join(canonical, versions[0].name);
      const contained = async relative => {
        if (typeof relative !== 'string' || !relative.startsWith('./') || relative.includes('\\')) throw Error();
        const file = path.resolve(folder, relative);
        if (!identity(file).startsWith(identity(folder + path.sep)) || identity(await realpath(file)) !== identity(file)) throw Error();
        return file;
      };
      let manifest;
      try { manifest = await contained('./.codex-plugin/plugin.json'); }
      catch (error) { if (!absent(error)) throw error; manifest = await contained('./plugin.json'); }
      const raw = await document(manifest, 256 * 1024);
      bytes += Buffer.byteLength(raw);
      const plugin = JSON.parse(raw);
      if (!record(plugin) || plugin.name !== name) throw Error();
      if (plugin.skills) item('skill', manifest, 'Codex plugin skills require their host');
      let declaration = plugin.mcpServers;
      if (declaration === undefined) {
        for (const file of ['./mcp.json', './.mcp.json']) {
          try { await contained(file); declaration = file; break; }
          catch (error) { if (!absent(error)) throw error; }
        }
      }
      if (declaration === undefined) continue;
      if (typeof declaration !== 'string' || !declaration.endsWith('.json')) {
        item('mcp', manifest, 'Codex plugin requires host integration');
        continue;
      }
      const file = await contained(declaration);
      configs.push(['codex', file, { folder, manifest, fingerprint: digest(raw) }]);
    } catch (error) { location.status = absent(error) ? 'not-found' : 'error'; }
  }
  return configs;
}

async function checkLauncher(server) {
  if (!server.command) return;
  const cwd = server._meta?.cwd;
  if (cwd && !await stat(cwd).then(s => s.isDirectory(), () => false)) throw Error('MCP working directory missing');
  if (path.isAbsolute(server.command)) {
    const file = await stat(server.command).catch(() => undefined);
    if (!file?.isFile() || (process.platform !== 'win32' && !(file.mode & 0o111))) throw Error('MCP executable missing or not executable');
  }
}

export class CapabilityImport {
  constructor({ library, settings, home = homedir(), environment = process.env }) {
    this.library = library; this.settings = settings; this.home = home; this.environment = environment;
    this.scans = new Map(); this.tail = Promise.resolve();
  }
  async scan(input = {}, connection) {
    for (const [token, scan] of this.scans) if (scan.expires < Date.now()) this.scans.delete(token);
    if (this.scans.size >= 8) this.scans.delete(this.scans.keys().next().value);
    const roots = [], configs = [], items = [], locations = [], seen = new Set();
    const codex = input.codexHome || this.environment.CODEX_HOME || path.join(this.home, '.codex');
    const claude = input.claudeHome || this.environment.CLAUDE_CONFIG_DIR || path.join(this.home, '.claude');
    for (const root of [codex, claude]) if (typeof root !== 'string' || !path.isAbsolute(root)) throw Error('Use absolute application directories');
    roots.push(['codex', path.join(codex, 'skills')], ['shared', path.join(this.home, '.agents', 'skills')], ['claude', path.join(claude, 'skills')]);
    configs.push(['codex', path.join(codex, 'config.toml')], ['claude', path.join(claude, '.claude.json')]);
    if (!input.claudeHome && !this.environment.CLAUDE_CONFIG_DIR) configs.push(['claude', path.join(this.home, '.claude.json')]);
    if (input.projectDir) {
      if (!path.isAbsolute(input.projectDir)) throw Error('Use an absolute project directory');
      roots.push(['codex', path.join(input.projectDir, '.agents', 'skills')], ['claude', path.join(input.projectDir, '.claude', 'skills')]);
      configs.push(['codex', path.join(input.projectDir, '.codex', 'config.toml')], ['claude', path.join(input.projectDir, '.mcp.json')]);
    }
    if (!Array.isArray(input.directories ?? []) || (input.directories ?? []).length > 20) throw Error('Too many directories');
    for (const root of input.directories ?? []) { if (typeof root !== 'string' || !path.isAbsolute(root)) throw Error('Use absolute skill directories'); roots.push(['custom', root]); }
    const existing = await this.library.skillRequest('list', {}, connection);
    const extensions = this.settings.store.read(['extensions']).extensions;
    const seenSkills = new Set();
    let scannedBytes = 0;
    for (const [source, directory] of roots) {
      const location = { source, path: directory, status: 'scanned' }; locations.push(location);
      try {
        const root = await realpath(directory), key = identity(root);
        if (seen.has(key)) { location.status = 'duplicate'; continue; } seen.add(key);
        let files;
        try { await stat(path.join(root, 'SKILL.md')); files = [path.join(root, 'SKILL.md')]; }
        catch (error) { if (!absent(error)) throw error; files = (await readdir(root, { withFileTypes: true })).filter(e => !e.name.startsWith('.') && (e.isDirectory() || e.isSymbolicLink())).map(e => path.join(root, e.name, 'SKILL.md')); }
        if (files.length > 5000) { files = files.slice(0, 5000); location.status = 'limited'; }
        for (const file of files) {
          if (items.length >= 5000 || scannedBytes >= 32 * 1024 * 1024) { location.status = "limited"; break; }
          let candidate;
          try {
            const canonical = await realpath(file);
            if (seenSkills.has(identity(canonical))) continue;
            seenSkills.add(identity(canonical));
            const raw = await document(canonical, 1024 * 1024);
            scannedBytes += Buffer.byteLength(raw);
            candidate = { id: digest(canonical), kind: 'skill', source, path: canonical, name: path.basename(path.dirname(canonical)), fingerprint: digest(raw) };
            const front = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(raw);
            if (!front) throw Error('Missing skill metadata');
            const metadata = require("yaml").parse(front[1]);
            if (!record(metadata) || typeof metadata.name !== 'string' || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(metadata.name) || typeof metadata.description !== 'string' || !metadata.description.trim()) throw Error('Invalid skill name or description');
            candidate.name = metadata.name; candidate.description = metadata.description;
            if (['hooks', 'context', 'agent', 'model', 'allowed-tools'].some(key => metadata[key] !== undefined) || /!`|\$ARGUMENTS|\$\{CLAUDE_/.test(raw)) throw Error('Host-specific skill features require adaptation');
            const matches = existing.skills.filter(s => s.name === candidate.name);
            let same = matches.some(s => identity(s.displayPath) === identity(canonical));
            for (const managed of matches) {
              if (same) break;
              // An unreadable or unsupported resource must not hide a possible conflict.
              same = await this.library.matchesImportedSkill(canonical, raw, managed).catch(() => false);
            }
            candidate.status = same ? 'registered' : matches.length ? 'conflict' : 'ready';
            candidate.detail = same ? 'Already available in skill management' : candidate.status === 'conflict' ? 'Name exists; sharing preserves source precedence, copying will not overwrite' : 'Imported skills remain disabled';
            items.push(candidate);
          } catch (error) {
            if (absent(error)) continue;
            items.push({ ...(candidate ?? { id: digest(file), kind: 'skill', source, path: file, name: path.basename(path.dirname(file)) }), status: 'unsupported', detail: candidate ? error.message : 'Unable to read skill' });
          }
        }
      } catch (error) { location.status = absent(error) ? 'not-found' : 'error'; }
    }
    for (const [source, file, plugin] of configs) {
      const location = { source, path: file, status: 'scanned' }; locations.push(location);
      try {
        const canonical = await realpath(file), key = identity(canonical);
        if (seen.has(key)) { location.status = 'duplicate'; continue; } seen.add(key);
        if (plugin && identity(canonical) !== identity(file)) throw Error('Plugin source changed');
        const raw = await document(canonical);
        if (plugin) {
          scannedBytes += Buffer.byteLength(raw);
          if (scannedBytes > 40 * 1024 * 1024 || items.length >= 5000) { location.status = 'limited'; continue; }
        }
        let config;
        try { config = source === 'codex' && !plugin ? parseToml(raw) : JSON.parse(raw); } catch { throw Error('Invalid configuration'); }
        if (source === 'codex' && !plugin && file === path.join(codex, 'config.toml'))
          configs.push(...await codexPlugins(codex, config.plugins, items, locations));
        if (plugin && !record(config.mcpServers)) throw Error('Invalid plugin MCP catalog');
        const project = input.projectDir && (file === path.join(input.projectDir, '.mcp.json') || file === path.join(input.projectDir, '.codex', 'config.toml'));
        const sets = [[source === 'codex' && !plugin ? config.mcp_servers : config.mcpServers, 'user']];
        if (source === 'claude' && input.projectDir) {
          const project = Object.entries(config.projects ?? {}).find(([dir]) => identity(path.resolve(dir)) === identity(path.resolve(input.projectDir)))?.[1];
          if (project?.mcpServers) sets.push([project.mcpServers, 'project']);
        }
        for (const [servers, scope] of sets) {
          if (servers === undefined) continue;
          if (!record(servers) || Object.keys(servers).length > 500) throw Error('Invalid MCP catalog');
          for (const [label, server] of Object.entries(servers)) {
            if (items.length >= 5000) { location.status = 'limited'; break; }
            const id = digest(canonical + ':' + scope + ':' + label);
            const name = `${source}-${label.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 40)}-${id.slice(0, 8)}`;
            const item = { id, kind: 'mcp', source, path: canonical, name: label, scope, fingerprint: digest(raw), status: 'ready' };
            try {
              if (plugin) item.plugin = plugin;
              const base = plugin?.folder ?? (project || scope === 'project' ? input.projectDir : path.dirname(canonical));
              item.extension = mapImportedMcp(source, name, server, base);
              await checkLauncher(item.extension.server);
              item.extension.display_name = `${label} (${source})`;
              item.extension.description = `Imported from ${canonical}`;
              item.requiredVariables = item.extension.envKeys;
              // URLs and command arguments can contain credentials; do not expose them in scan results.
              item.detail = item.extension.server.command ? 'Local stdio server; review configuration before enabling' : 'HTTP server; review configuration before enabling';
              if (extensions.some(e => e.configKey === extensionConfigKey(name))) item.status = 'registered';
              if (server.enabled === false || server.disabled === true) item.detail = 'Disabled at source';
            } catch (error) {
              item.status = 'unsupported';
              item.detail = plugin && error.message.startsWith('Unsupported MCP fields:')
                ? 'Codex plugin requires host integration' : error.message;
              if (server?.enabled === false || server?.disabled === true) item.detail = 'Disabled at source; ' + item.detail;
            }
            items.push(item);
          }
        }
      } catch (error) { location.status = absent(error) ? 'not-found' : 'error'; }
    }
    const token = randomUUID(); this.scans.set(token, { connection, items, expires: Date.now() + 600_000 });
    return { token, locations, items: items.map(({ extension, fingerprint, plugin, ...item }) => item) };
  }
  apply(input, connection) {
    const work = this.tail.then(() => this.applyItems(input, connection)); this.tail = work.catch(() => {}); return work;
  }
  async applyItems(input, connection) {
    const scan = this.scans.get(input.token);
    if (!scan || scan.connection !== connection || scan.expires < Date.now()) throw Error('Scan expired; scan again');
    if (!Array.isArray(input.items) || !input.items.length || input.items.length > 500) throw Error('Select up to 500 items');
    const results = [];
    for (const selected of input.items) {
      const item = scan.items.find(item => item.id === selected.id);
      try {
        if (!item || !['ready', 'conflict', 'registered'].includes(item.status)) throw Error('Item is not importable');
        if (item.status === 'registered') { results.push({ id: item.id, status: 'skipped' }); continue; }
        if (digest(await document(item.path)) !== item.fingerprint) throw Error('Source changed; scan again');
        if (item.kind === 'mcp') {
          if (item.plugin && (identity(await realpath(item.path)) !== identity(item.path) ||
              identity(await realpath(item.plugin.manifest)) !== identity(item.plugin.manifest) ||
              digest(await document(item.plugin.manifest)) !== item.plugin.fingerprint))
            throw Error('Source changed; scan again');
          await checkLauncher(item.extension.server);
          await this.settings.saveExtension({ extension: item.extension, enabled: false }, false, { requireNew: true });
        } else if (selected.mode === 'share') {
          await this.library.registerSharedSkill(item.path);
        } else if (selected.mode === 'copy') {
          const managed = await this.library.skillRequest('list', {}, connection);
          if (managed.skills.some(s => s.name === item.name)) throw Error('Skill name already exists; no files overwritten');
          const root = managed.destinationRoots.find(r => r.rootKind === 'global');
          if (!root) throw Error('Global skill destination unavailable');
          const preview = await this.library.preview({ change: { operation: 'import_local', sourcePath: item.path, enabled: false,
            destination: { rootKind: root.rootKind, rootId: root.rootId, name: item.name } } }, connection);
          if (preview.hasConflict) throw Error('Destination exists; no files overwritten');
          await this.library.apply(preview.previewToken, connection);
        } else throw Error('Choose copy or sharing for skills');
        item.status = 'registered'; results.push({ id: item.id, status: 'imported' });
      } catch (error) {
        const detail = error.code === 'KEYCHAIN_ACCESS_UNAVAILABLE' ? 'Mac Keychain access unavailable'
          : error.code ? 'Import failed; check source and destination access' : error.message;
        results.push({ id: selected.id, status: 'failed', detail });
      }
    }
    return { results };
  }
}
