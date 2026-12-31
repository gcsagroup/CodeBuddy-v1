import { openSessionDeletionJournal } from './session-deletion-journal.mjs';
import { replayTextChunks } from './transcripts.mjs';
import { link, lstat, mkdir, readFile, statfs, writeFile, rename, unlink } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import path from "node:path";
import { randomUUID, createHash } from "node:crypto";
import { performance } from "node:perf_hooks";
import { isDeepStrictEqual } from "node:util";
import { createReadStream, readFileSync } from "node:fs";

function* writeChunks(chunks) {
  const limit = 1024 * 1024;
  let pending = [];
  let size = 0;
  for (const chunk of chunks) {
    if (size && size + chunk.length > limit) {
      yield pending.length === 1 ? pending[0] : Buffer.concat(pending, size);
      pending = [];
      size = 0;
    }
    if (chunk.length >= limit) {
      yield chunk;
    } else {
      pending.push(chunk);
      size += chunk.length;
    }
  }
  if (size) yield pending.length === 1 ? pending[0] : Buffer.concat(pending, size);
}

// Only distribution builds assigned these IDs. User-created connections get
// independent IDs even when the name, server and models are identical.
const gemma = 'gemma-4-26B-A4B-it-uncensored-FP8-W8A16';
const qwen = ['Qwen3.8-27B-FP4', 'Qwen3.8-27B-CyberSecurity'];
const factoryLan = [
  { id: 'custom_codebuddy_lan', displayName: 'CodeBuddy LAN',
    urls: ['http://192.168.9.101:8001', 'http://192.168.50.231:8001'],
    lists: [[gemma], [gemma, 'CUA-S1-Qwen3.5-4B']], contextWindows: { [gemma]: 65536 } },
  { id: 'custom_codebuddy_qwen_lan', displayName: 'CodeBuddy LAN · Qwen',
    urls: ['http://192.168.9.120:8001'],
    lists: [qwen, ['qwen3.8-flash-next-uncensored', ...qwen]] },
];

async function matchesFactoryLan(provider, preset) {
  const { id, apiUrl, engine, models, inventoryState, contextWindows, thinkingEfforts,
    autoAppendApiVersion = true, enabled = true, ...connection } = provider;
  if (id !== preset.id || !preset.urls.includes(apiUrl) || !Array.isArray(models) ||
      !['openai', 'openai_compatible'].includes(engine) || autoAppendApiVersion !== true ||
      typeof enabled !== 'boolean' || (contextWindows && !isDeepStrictEqual(contextWindows, preset.contextWindows)))
    return false;
  // Keep credentials, manually verified models and unknown customizations.
  if (!isDeepStrictEqual(connection, { displayName: preset.displayName, basePath: null,
    requiresAuth: false, supportsStreaming: true, preservesThinking: true,
    catalogProviderId: null, secret: null, headersProtected: null })) return false;
  if (preset.lists.some(list => isDeepStrictEqual(models, list))) return true;

  // ModelInventory replaces the list on discovery. Only accept the complete
  // inventory for this connection, never an extra model entered by the user.
  if (!inventoryState?.capabilities || !inventoryState.connection) return false;
  const { modelConnectionIdentity } = await import('./providers.mjs');
  return inventoryState.connection === modelConnectionIdentity(provider) &&
    Object.keys(inventoryState.capabilities).length === models.length &&
    models.every(model => Object.hasOwn(inventoryState.capabilities, model));
}

async function retireFactoryProviders(state) {
  const retired = new Set();
  for (const preset of factoryLan) {
    const matches = state.providers.filter(p => p.id === preset.id);
    if (matches.length === 1 && await matchesFactoryLan(matches[0], preset)) retired.add(preset.id);
  }
  if (!retired.size) return;
  state.providers = state.providers.filter(p => !retired.has(p.id));
  if (retired.has(state.defaults?.providerId)) state.defaults = { providerId: null, modelId: null };
  const routing = state.modelRouting;
  if (retired.has(routing?.visionRoute?.providerId)) routing.visionRoute = { enabled: false, mode: 'disabled' };
  if (routing?.routes?.some(r => retired.has(r.providerId))) {
    routing.routes = routing.routes.filter(r => !retired.has(r.providerId));
    routing.advancedRoutingEnabled = false;
  }
  if (state.modelCapabilities?.overrides)
    state.modelCapabilities.overrides = state.modelCapabilities.overrides.filter(o => !retired.has(o.providerId));
}

const historyChunkSize = 1024 * 1024;
const largeDesktopSnapshot = 64 * historyChunkSize;
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

// Publish the exact pre-conversion bytes under a separate, non-overwritable
// name. A hard link to the *flushed copy* avoids exposing a partial backup.
async function backupInlineHistory(directory, original) {
  const backup = path.join(directory, 'state.before-history-v2.json.bak');
  let existing;
  try { existing = await lstat(backup); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (existing && (!existing.isFile() || existing.size !== original.length)) throw Error('Invalid history backup');
  const volume = await statfs(directory);
  if (volume.bavail * volume.bsize < (existing ? 1 : 2) * original.length + largeDesktopSnapshot)
    throw Object.assign(Error('Insufficient space for history conversion'), { code: 'ENOSPC' });
  if (!existing) {
    const tmp = backup + '.' + randomUUID() + '.tmp';
    try {
      await writeFile(tmp, original, { mode: 0o600, flush: true, flag: 'wx' });
      await link(tmp, backup);
    } finally { await unlink(tmp).catch(() => {}); }
  }
  let offset = 0;
  for await (const bytes of createReadStream(backup, { highWaterMark: historyChunkSize })) {
    if (!original.subarray(offset, offset + bytes.length).equals(bytes)) throw Error('History backup differs');
    offset += bytes.length;
  }
  if (offset !== original.length) throw Error('Incomplete history backup');
}

// Only the atomic state.json snapshot publishes history. Files not referenced
// by that snapshot (e.g. after a failed write) are never replayed.
async function readHistory(directory, ref) {
  if (!Array.isArray(ref?.parts) || !ref.parts.length || !Number.isSafeInteger(ref.bytes) ||
      ref.bytes < historyChunkSize || ref.parts.length !== Math.ceil(ref.bytes / historyChunkSize))
    throw new Error('Invalid session history reference');
  const chunks = [];
  for (const hash of ref.parts) {
    if (typeof hash !== 'string' || !/^[0-9a-f]{64}$/.test(hash)) throw new Error('Invalid history digest');
    const bytes = await readFile(path.join(directory, hash));
    if (digest(bytes) !== hash) throw new Error('Session history checksum mismatch');
    chunks.push(bytes);
  }
  const joined = Buffer.concat(chunks);
  if (joined.length !== ref.bytes || digest(joined) !== ref.checksum) throw new Error('Session history checksum mismatch');
  const updates = JSON.parse(joined);
  if (!Array.isArray(updates)) throw new Error('Invalid session history');
  return updates;
}

async function stageChunk(directory, hash, bytes, created, converting) {
  const tmp = path.join(directory, randomUUID() + '.tmp');
  const final = path.join(directory, hash);
  try {
    await writeFile(tmp, bytes, { mode: 0o600, flush: true, flag: 'wx' });
    if (!created) return await rename(tmp, final);
    try {
      await link(tmp, final);
      created.add(final);
    } catch (error) {
      // A pre-existing split store on a volume without hard links retains
      // the legacy publication path. Never delete a path we did not create.
      if (!converting && ['ENOTSUP', 'ENOSYS', 'EOPNOTSUPP'].includes(error.code)) return await rename(tmp, final);
      if (error.code !== 'EEXIST' || !(await lstat(final)).isFile() ||
          !(await readFile(final)).equals(bytes)) throw error;
    }
    await unlink(tmp);
  } catch (error) {
    await unlink(tmp).catch(() => {});
    throw error;
  }
}

async function stageHistory(directory, updates, known, created, converting) {
  const bytes = Buffer.from(JSON.stringify(updates));
  if (bytes.length < historyChunkSize) return;
  const parts = [];
  const missing = [];
  for (let i = 0; i < bytes.length; i += historyChunkSize) {
    const chunk = bytes.subarray(i, i + historyChunkSize);
    const hash = digest(chunk);
    parts.push(hash);
    if (known.has(hash)) continue;
    known.add(hash);
    missing.push({ hash, chunk });
  }
  if (missing.length && !converting) await mkdir(directory, { recursive: true, mode: 0o700 });
  // Keep filesystem pressure bounded and drain every started write before
  // any failed conversion can roll back its newly created chunks.
  for (let i = 0; i < missing.length; i += 4) {
    const batch = await Promise.allSettled(missing.slice(i, i + 4).map(({ hash, chunk }) =>
      stageChunk(directory, hash, chunk, created, converting)));
    const failure = batch.find(item => item.status === 'rejected');
    if (failure) throw failure.reason;
  }
  return { parts, bytes: bytes.length, checksum: digest(bytes) };
}

// Find the end of one compact session object, skipping strings (including
// escaped quotes). JSON.parse still validates every byte before publication.
function sessionEnd(bytes, start) {
  let depth = 0;
  for (let i = start; i < bytes.length; i++) {
    if (bytes[i] === 34) {
      for (;;) {
        i = bytes.indexOf(34, i + 1);
        if (i < 0) return -1;
        let escape = i;
        while (bytes[escape - 1] === 92) escape--;
        if ((i - escape) % 2 === 0) break;
      }
    } else if (bytes[i] === 123) depth++;
    else if (bytes[i] === 125 && --depth === 0) return i + 1;
  }
  return -1;
}

function deferredUpdates(bytes) {
  return function readUpdates() {
    const updates = JSON.parse(bytes.toString('utf8')).updates;
    Object.defineProperty(this, 'updates', { value: updates, enumerable: true, writable: true, configurable: true });
    return updates;
  };
}

// Index the existing inline format in memory. Do not convert files or create
// an independent index which can get out of sync after a crash or downgrade.
function indexedSnapshot(bytes, serializedSessions) {
  const field = '"sessions":[';
  const key = bytes.indexOf(field);
  if (key < 0) return;
  const start = key + field.length;
  let offset = start;
  const ranges = [];
  for (;;) {
    if (bytes[offset] !== 123) return;
    const end = sessionEnd(bytes, offset);
    if (end < 0) return;
    ranges.push([offset, end]);
    if (bytes[end] === 93) { offset = end; break; }
    if (bytes[end] !== 44) return;
    offset = end + 1;
  }
  // A nested property, escaped field name or duplicate key must never
  // substitute a different array for the root sessions field.
  const marker = randomUUID();
  const state = JSON.parse(bytes.toString('utf8', 0, start - 1) + JSON.stringify(marker) +
    bytes.toString('utf8', offset + 1));
  if (state.version !== 1 || state.sessions !== marker) return;
  state.sessions = ranges.map(([from, to]) => {
    // Separate buffers let deleted sessions be collected independently.
    const raw = Buffer.from(bytes.subarray(from, to));
    const session = JSON.parse(raw.toString('utf8'));
    if (raw.length >= 256 * 1024 && Array.isArray(session.updates)) {
      // Keep only metadata and the validated bytes until a transcript is read.
      Object.defineProperty(session, 'updates', { enumerable: true, configurable: true, get: deferredUpdates(raw) });
    }
    serializedSessions.set(session, raw);
    return session;
  });
  return state;
}

export async function openStore(dataDir, { replaceFile = rename, defaultModel, onTiming, replaceDeletionFile, splitHistory, desktopBoot = false, prepareExtensions } = {}) {
  await mkdir(dataDir, { recursive: true });
  const file = path.join(dataDir, "state.json");
  let state;
  let inlineSource;
  let serializedSessions = new Map();
  try {
    // Only the private pre-listener Node process reads synchronously. This
    // avoids interleaving hundreds of file callbacks with SDK module linking.
    const bytes = desktopBoot ? readFileSync(file) : await readFile(file);
    if (!splitHistory && bytes.length >= historyChunkSize)
      state = indexedSnapshot(bytes, serializedSessions);
    state ??= JSON.parse(bytes.toString('utf8'));
    if (![1, 2].includes(state.version)) throw Error("Unsupported preview data version");
    if (desktopBoot && splitHistory === undefined && state.version === 1 && bytes.length >= largeDesktopSnapshot &&
        state.sessions?.some(s => (serializedSessions.get(s)?.length ?? bytes.length) >= historyChunkSize &&
          Array.isArray(s.updates) && Buffer.byteLength(JSON.stringify(s.updates)) >= historyChunkSize))
      inlineSource = bytes;
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
    state = {
      version: 1,
      defaults: { providerId: null, modelId: null },
      providers: [],
      config: {},
      preferences: {},
      revision: 0,
      sessions: [],
      extensions: [],
    };
    if (defaultModel) {
      const url = new URL(defaultModel.baseUrl);
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
          typeof defaultModel.modelId !== 'string' || !defaultModel.modelId.trim() ||
          !/^custom_[a-z0-9_]+$/.test(defaultModel.providerId) ||
          !Number.isSafeInteger(defaultModel.contextWindow) || defaultModel.contextWindow <= 0) {
        throw Error('Invalid distribution model configuration');
      }
      state.providers.push({
        id: defaultModel.providerId, engine: 'openai', displayName: 'CodeBuddy LAN',
        apiUrl: defaultModel.baseUrl, basePath: null, requiresAuth: false,
        models: [...new Set([defaultModel.modelId, defaultModel.visionModelId].filter(Boolean))], contextWindows: { [defaultModel.modelId]: defaultModel.contextWindow },
        supportsStreaming: true, preservesThinking: true, catalogProviderId: null,
        secret: null, headersProtected: null,
      });
      const additionalProviders = defaultModel.additionalProviders ?? [];
      if (!Array.isArray(additionalProviders)) throw Error('Invalid distribution providers');
      for (const preset of additionalProviders) {
        const fields = ['providerId', 'displayName', 'engine', 'baseUrl', 'requiresAuth', 'models'];
        if (!preset || Object.keys(preset).some(key => !fields.includes(key)) ||
            !/^custom_[a-z0-9_]+$/.test(preset.providerId) ||
            state.providers.some(provider => provider.id === preset.providerId) ||
            typeof preset.displayName !== 'string' || !preset.displayName.trim() ||
            !['openai_compatible', 'ollama_compatible'].includes(preset.engine) ||
            typeof preset.requiresAuth !== 'boolean' ||
            !Array.isArray(preset.models) || !preset.models.length ||
            !preset.models.every(model => typeof model === 'string' && model.trim()) ||
            new Set(preset.models).size !== preset.models.length) {
          throw Error('Invalid distribution provider configuration');
        }
        const endpoint = new URL(preset.baseUrl);
        if (!['http:', 'https:'].includes(endpoint.protocol) || endpoint.username || endpoint.password || endpoint.search || endpoint.hash)
          throw Error('Invalid distribution provider endpoint');
        // Distribution presets contain metadata only; credentials are user-owned.
        state.providers.push({
          id: preset.providerId, engine: preset.engine, displayName: preset.displayName,
          apiUrl: preset.baseUrl, basePath: null, requiresAuth: preset.requiresAuth,
          models: [...preset.models], supportsStreaming: true, preservesThinking: true,
          catalogProviderId: null, secret: null, headersProtected: null,
        });
      }
      state.defaults = { providerId: defaultModel.providerId, modelId: defaultModel.modelId };
      state.modelRouting = {
        version: 2, advancedRoutingEnabled: false, routes: [], maxParallelCoders: 1,
        visionRoute: defaultModel.visionModelId
          ? { enabled: true, mode: 'auto', providerId: defaultModel.providerId, modelId: defaultModel.visionModelId }
          : { enabled: true, mode: 'auto', ...state.defaults },
      };
      if (defaultModel.imageInput === true) {
        state.modelCapabilities = { version: 1, overrides: [
          { ...state.defaults, imageInput: 'force_supported' },
        ] };
      }
    }
  }
  // Never catch a missing referenced chunk as a first launch. Only a desktop
  // boot with the profile lock can opt a large version 1 snapshot in automatically.
  const historyDirectory = path.join(dataDir, 'session-history');
  let split = splitHistory ?? state.version === 2;
  let converting = false;
  let historyRefs = new Map();
  let published = new Set();
  if (state.version === 2) {
    for (const session of state.sessions) {
      if (!Object.hasOwn(session, 'updates') || Array.isArray(session.updates)) continue;
      const ref = session.updates;
      session.updates = await readHistory(historyDirectory, ref);
      historyRefs.set(session, ref);
      for (const hash of ref.parts) published.add(hash);
    }
    state.version = 1;
  }
  const deletions = await openSessionDeletionJournal(dataDir, { replaceFile: replaceDeletionFile });
  const liveState = () => {
    if (!deletions.size) return state;
    const sessions = state.sessions.filter(session => !deletions.has(session.id));
    return sessions.length === state.sessions.length ? state : { ...state, sessions };
  };
  let tail = Promise.resolve();
  let serializedRoots = new Map();
  const sessionVersions = new WeakMap();
  let nextSessionVersion = 0;
  const report = (measurement) => {
    try { Promise.resolve(onTiming?.(measurement)).catch(() => {}); } catch {}
  };
  const snapshot = (value, keys) => {
    const started = performance.now();
    const result = structuredClone(value);
    const elapsed = Math.round(performance.now() - started);
    if (elapsed >= 50) report({ operation: 'read', at_ms: Date.now(), elapsed_ms: elapsed, roots: keys ?? null });
    return result;
  };
  const update = (fn, keys, { sessionId, sessionField, insertingSession, pruningSessions, skipUnchanged, omitUpdates } = {}) => {
    const queuedAt = Date.now(), queued = performance.now();
    // A scoped draft never exposes unchanged history to its writer. All
    // updates still share the same queue and atomically replace one snapshot.
    const roots = keys === undefined ? undefined : [...keys];
    const result = tail.then(async () => {
      const started = performance.now();
      const utilization = performance.eventLoopUtilization();
      let previous = started, committed = false;
      const created = split && desktopBoot ? new Set() : undefined;
      const phases = {};
      const measure = (name) => {
        const now = performance.now();
        phases[name] = Math.round(now - previous);
        previous = now;
      };
      try {
        const base = liveState();
        const index = sessionId === undefined ? -1 : base.sessions.findIndex(session => session.id === sessionId);
        if (sessionId !== undefined && index === -1) throw new Error(`Transcript session is missing: ${sessionId}`);
        // Recovery can change one field in many sessions before serving any
        // client. Keep unrelated transcripts out of that transaction's draft.
        const originals = sessionField === undefined ? undefined
          : base.sessions.filter(session => Object.hasOwn(session, sessionField));
        const original = base.sessions[index];
        const metadata = omitUpdates && original ? { ...original } : undefined;
        if (metadata) delete metadata.updates;
        const draft = insertingSession || pruningSessions ? undefined : structuredClone(sessionId !== undefined ? metadata ?? original
          : originals ? { sessions: originals.map(session => ({ id: session.id, [sessionField]: session[sessionField] })) }
            : roots === undefined ? base : Object.fromEntries(roots.map(key => [key, base[key]])));
        measure('clone_ms');
        const value = await fn(draft);
        const next = roots === undefined ? draft : { ...base };
        if (pruningSessions) {
          next.sessions = base.sessions;
        } else if (insertingSession) {
          if (typeof value?.id !== 'string' || !value.id || (deletions.has(value.id) || base.sessions.some(session => session.id === value.id)))
            throw new TypeError('New session must have a unique identity');
          next.sessions = [...base.sessions, structuredClone(value)];
        } else if (sessionId !== undefined) {
          if (draft.id !== sessionId) throw new TypeError('Store session update changed its identity');
          // The writer may retain its draft or return a nested value. Neither
          // reference may mutate the committed session behind the byte cache.
          const committedSession = structuredClone(draft);
          if (metadata) {
            if (Object.hasOwn(draft, 'updates')) throw new TypeError('Metadata update cannot change history');
            if (Object.hasOwn(original, 'updates')) committedSession.updates = original.updates;
          }
          next.sessions = base.sessions.map((session, i) => i === index ? committedSession : session);
        } else if (originals) {
          if (!Array.isArray(draft.sessions) || draft.sessions.length !== originals.length || Object.keys(draft).length !== 1)
            throw new TypeError('Store batch changed its session scope');
          const replacements = new Map();
          for (const [i, original] of originals.entries()) {
            const row = draft.sessions[i];
            if (row?.id !== original.id || !Object.hasOwn(row, sessionField) ||
                Object.keys(row).some(key => key !== 'id' && key !== sessionField))
              throw new TypeError('Store batch changed its session scope');
            if (!isDeepStrictEqual(row[sessionField], original[sessionField]))
              replacements.set(original.id, { ...original, [sessionField]: structuredClone(row[sessionField]) });
          }
          if (!replacements.size) return value;
          next.sessions = base.sessions.map(session => replacements.get(session.id) ?? session);
        } else if (roots !== undefined) {
          if (Object.keys(draft).some(key => !roots.includes(key)))
            throw new TypeError('Store update wrote outside its selected roots');
          for (const key of roots) {
            if (Object.hasOwn(draft, key)) next[key] = draft[key];
            else delete next[key];
          }
          // Startup recovery often finds nothing to repair. Compare only its
          // selected roots, inside the commit queue, before encoding history.
          if (skipUnchanged && roots.every(key => isDeepStrictEqual(next[key], base[key]))) {
            return value;
          }
        }
        if (deletions.size) {
          const visible = next.sessions.filter(session => !deletions.has(session.id));
          if (visible.length !== next.sessions.length) next.sessions = visible;
        }
        measure('mutation_ms');
        const tmp = file + "." + randomUUID() + ".tmp";
        // Unselected roots still belong to the last committed snapshot. Reuse
        // their UTF-8 bytes rather than re-encoding every old image and message.
        // An unscoped write invalidates all roots; failed writes publish no cache.
        const encoded = new Map();
        let sessionBytes = serializedSessions;
        let nextRefs = historyRefs;
        const serialized = [Buffer.from('{')];
        for (const key of Object.keys(next)) {
          const cached = roots !== undefined && !roots.includes(key) && !(key === 'sessions' && next.sessions !== state.sessions)
            ? serializedRoots.get(key) : undefined;
          let bytes = cached;
          if (!bytes && key === 'sessions' && Array.isArray(next.sessions)) {
            bytes = [Buffer.from('"sessions":[')];
            sessionBytes = new Map();
            nextRefs = new Map();
            const known = new Set(published);
            for (const [i, session] of next.sessions.entries()) {
              if (i) bytes.push(Buffer.from(','));
              const source = metadata && session.id === original.id && session.updates === original.updates ? original : session;
              const cachedSession = serializedSessions.get(source);
              // An unchanged inline row smaller than a chunk cannot need a
              // split. A published reference always takes precedence.
              let ref = split ? historyRefs.get(source) : undefined;
              const needsCheck = split && !ref && (!cachedSession || cachedSession.length >= historyChunkSize);
              if (split && session.updates !== undefined && !Array.isArray(session.updates))
                throw Error('Invalid session history before publication');
              if (needsCheck && Array.isArray(session.updates))
                ref = await stageHistory(historyDirectory, session.updates, known, created, converting);
              if (ref) nextRefs.set(session, ref);
              // The inline index contains the original array, not its new
              // reference. Do not mix that cache into the split snapshot.
              const item = (ref && !historyRefs.has(session) ? undefined : serializedSessions.get(session)) ??
                Buffer.from(JSON.stringify(ref ? { ...session, updates: ref } : session) ?? 'null');
              bytes.push(item);
              sessionBytes.set(session, item);
            }
            bytes.push(Buffer.from(']'));
          } else if (!bytes) {
            const json = JSON.stringify(split && key === 'version' ? 2 : next[key]);
            bytes = json === undefined ? undefined : [Buffer.from(`${JSON.stringify(key)}:${json}`)];
            if (key === 'sessions') sessionBytes = new Map();
          }
          if (bytes === undefined) continue;
          if (encoded.size) serialized.push(Buffer.from(','));
          for (const chunk of bytes) serialized.push(chunk);
          encoded.set(key, bytes);
        }
        serialized.push(Buffer.from('}\n'));
        measure('serialize_ms');
        try {
          try {
            // A rename protects readers, but cannot preserve an unflushed file
            // across a system crash. Every replacement contains configuration
            // and history, even when this caller changed only one small root.
            // Batch small cached fragments to avoid a filesystem write per
            // session or separator. Large cached buffers need no extra copy.
            await writeFile(tmp, writeChunks(serialized), { mode: 0o600, flush: true });
          } finally {
            measure('write_ms');
          }
          const replaceStarted = performance.now();
          const retryBudgetMs = process.platform === 'win32' ? 5000 : 700;
          let attempts = 0;
          try {
            for (;;) {
              attempts++;
              try { await replaceFile(tmp, file); break; }
              catch (error) {
                // Retry only this atomic replacement. A reader may outlive the
                // previous 700ms window; permanent locks still fail in bounded time.
                const remaining = retryBudgetMs - (performance.now() - replaceStarted);
                if (!["EPERM", "EACCES", "EBUSY"].includes(error.code) || remaining <= 0) throw error;
                if (process.platform === 'win32' && replaceFile === rename && attempts === 2) {
                  // Shared readers can outlive any retry budget. Keep the same
                  // transaction and let Windows retain the old file for them.
                  try {
                    const { replaceSharedSnapshot } = await import('./harness/windows-snapshot.mjs');
                    if (replaceSharedSnapshot(tmp, file)) {
                      phases.shared_replace = true;
                      break;
                    }
                  } catch { /* Older hosts retain the bounded rename path. */ }
                }
                await delay(Math.min(20 * 2 ** (attempts - 1), 200, remaining));
              }
            }
          } finally {
            phases.replace_attempts = attempts;
            measure('replace_ms');
          }
        } catch (error) {
          await unlink(tmp).catch(() => {});
          // Preserve errno and identity for existing error and recovery handlers.
          try { Object.defineProperty(error, 'snapshotWrite', { value: true }); } catch {}
          throw error;
        }
        state = next;
        serializedRoots = encoded;
        serializedSessions = sessionBytes;
        committed = true;
        if (nextRefs !== historyRefs) {
          const previous = published;
          historyRefs = nextRefs;
          published = new Set([...nextRefs.values()].flatMap(ref => ref.parts));
          for (const hash of previous) {
            if (!published.has(hash)) await unlink(path.join(historyDirectory, hash)).catch(() => {});
          }
        }
        return value;
      } finally {
        if (!committed && created) for (const file of created) await unlink(file).catch(() => {});
        // Diagnostics cannot change admission, atomic publication or errors.
        const loop = performance.eventLoopUtilization(utilization);
        report({
          operation: 'commit', roots: roots ?? null,
          ...(sessionId === undefined ? {} : { session_id: sessionId }),
          queued_at_ms: queuedAt, at_ms: Date.now(),
          queued_ms: Math.round(started - queued),
          elapsed_ms: Math.round(performance.now() - started),
          event_loop_active_ms: Math.round(loop.active), event_loop_idle_ms: Math.round(loop.idle),
          ...phases, committed,
        });
      }
    });
    tail = result.catch(() => {});
    return result;
  };
  if (inlineSource) {
    const started = performance.now();
    const bytes = inlineSource.length;
    try {
      await backupInlineHistory(dataDir, inlineSource);
      inlineSource = undefined;
      await mkdir(historyDirectory, { recursive: true, mode: 0o700 });
      if (!(await lstat(historyDirectory)).isDirectory()) throw Error('Invalid session history directory');
      converting = true;
      split = true;
      // One ordinary, atomic commit under the existing profile lease. No
      // business mutation is ever called again when conversion is unavailable.
      await update(() => {}, []);
      report({ operation: 'history_conversion', committed: true, bytes,
        parts: published.size, elapsed_ms: Math.round(performance.now() - started) });
    } catch (error) {
      split = false;
      report({ operation: 'history_conversion', committed: false, bytes,
        code: error.code ?? 'HISTORY_CONVERSION_FAILED', elapsed_ms: Math.round(performance.now() - started) });
    } finally { converting = false; inlineSource = undefined; }
  }
  // Only a desktop service boot requests settings initialization. A plain
  // store open (including session editing) must preserve unrelated roots.
  const retire = !defaultModel && state.providers?.some(p => factoryLan.some(preset => preset.id === p.id));
  const initialize = prepareExtensions && state.sessions?.length > 0 && (retire || state.codeproRuns == null || state.reviews == null);
  if (retire || initialize) {
    const roots = retire ? ['providers', 'defaults', 'modelRouting', 'modelCapabilities'] : [];
    // Materialize missing collections in the same durable write. Existing
    // ledgers stay with their owners for replay and interruption recovery.
    if (initialize) {
      roots.push('extensions');
      if (state.codeproRuns == null) roots.push('codeproRuns');
      if (state.reviews == null) roots.push('reviews');
    }
    await update(async draft => {
      if (retire) await retireFactoryProviders(draft);
      if (initialize) {
        if (Object.hasOwn(draft, 'codeproRuns')) draft.codeproRuns = [];
        if (Object.hasOwn(draft, 'reviews')) draft.reviews = { snapshots: {}, records: {} };
        await prepareExtensions(draft.extensions);
      }
    }, roots, { skipUnchanged: true });
  }
  return {
    directory: path.resolve(dataDir),
    // Ephemeral cache token: changes only when a new committed object is published.
    // Failed writes cannot invalidate readers; no state is persisted or exposed.
    sessionVersion(id) {
      const session = deletions.has(id) ? undefined : state.sessions.find(session => session.id === id);
      if (!session) return undefined;
      if (!sessionVersions.has(session)) sessionVersions.set(session, ++nextSessionVersion);
      return sessionVersions.get(session);
    },
    // Settings requests must not clone every conversation and tool receipt.
    // Both forms return detached snapshots of the last committed state.
    read: (keys, { sessionFields, runFields, runSessionId, runId } = {}) => {
      const base = liveState();
      let selected = keys === undefined ? base
        : Object.fromEntries(keys.map(key => [key, base[key]]));
      if (sessionFields) selected = { ...selected, sessions: selected.sessions.map(session =>
        Object.fromEntries(sessionFields.map(key => [key, session[key]]))) };
      if (keys?.includes('codeproRuns') && (runFields || runSessionId !== undefined || runId !== undefined)) {
        let runs = selected.codeproRuns ?? [];
        if (runSessionId !== undefined) runs = runs.filter(run => run.sessionId === runSessionId);
        if (runId !== undefined) runs = runs.filter(run => run.runId === runId);
        selected = { ...selected, codeproRuns: runFields ? runs.map(run =>
          Object.fromEntries(runFields.map(key => [key, run[key]]))) : runs };
      }
      return snapshot(selected, keys);
    },
    readSession: (id, { fields, forReplay = false } = {}) => {
      const session = deletions.has(id) ? undefined : state.sessions.find(session => session.id === id);
      // Assemble adjacent text before the deep copy. Both the untouched records
      // and the assembled records must still be detached from committed state.
      if (forReplay && fields === undefined && session?.updates?.length) {
        const updates = Array.from(replayTextChunks(session.updates));
        return snapshot({ ...session, updates, replayMergedCount: session.updates.length - updates.length }, ['sessions']);
      }
      return snapshot(session === undefined || fields === undefined ? session
        : Object.fromEntries(fields.map(key => [key, session[key]])), ['sessions']);
    },
    readAgentMember: id => snapshot(state.agentMembers && Object.hasOwn(state.agentMembers, id)
      ? state.agentMembers[id] : undefined, ['agentMembers']),
    readSessionAgentInput: (id, inputId, { includeDefinition = true } = {}) => {
      const session = deletions.has(id) ? undefined : state.sessions.find(session => session.id === id);
      if (!session) return snapshot(undefined, ['sessions']);
      const version = session.agentSelection?.version;
      const key = Object.hasOwn(session.agentInputs ?? {}, inputId) ? session.agentInputs[inputId] : undefined;
      const definitions = version === 1 ? session.agentSelection.profiles : version === 2 ? session.agentSelection.configurations : undefined;
      const definition = typeof key === 'string' && definitions && Object.hasOwn(definitions, key) ? definitions[key] : undefined;
      return snapshot({ id: session.id, nativeSessionId: session.nativeSessionId, version, key,
        ...(includeDefinition ? { definition } : { definitionKey: definition?.key }) }, ['sessions']);
    },
    update: (fn, keys, { skipUnchanged = false, sessionField } = {}) => {
      if (sessionField !== undefined && (typeof sessionField !== 'string' || !sessionField ||
          sessionField === 'id' || keys?.length !== 1 || keys[0] !== 'sessions'))
        return Promise.reject(new TypeError('A batch requires one existing session field'));
      return update(fn, keys, { skipUnchanged, sessionField });
    },
    // Session projection joins the same commit queue; it cannot see or mutate
    // other conversations, and still replaces the same complete JSON snapshot.
    // Keep the former options argument compatible; all commits are now durable.
    updateSession(id, fn, { omitUpdates = false } = {}) {
      if (typeof id !== 'string' || !id.length) return Promise.reject(new TypeError('Session id is required'));
      return update(fn, ['sessions'], { sessionId: id, omitUpdates });
    },
    // The factory runs in the same durable commit queue. It can read current
    // metadata for uniqueness checks without copying unrelated transcripts.
    insertSession(create) {
      return update(create, ['sessions'], { insertingSession: true });
    },
    pendingSessionDeletions: () => deletions.list(),
    isSessionDeleted: id => deletions.has(id),
    async acceptSessionDeletion(id) {
      if (typeof id !== 'string' || !id) throw new TypeError('Session id is required');
      const existing = deletions.list().find(record => record.id === id);
      if (existing) return existing;
      const session = state.sessions.find(session => session.id === id);
      if (!session) return undefined;
      const started = performance.now();
      const record = await deletions.accept({ version: 1, id,
        nativeSessionId: session.nativeSessionId ?? id, acceptedAt: new Date().toISOString() });
      report({ operation: 'session_delete_accept', session_id: id, elapsed_ms: Math.round(performance.now() - started) });
      return record;
    },
    async finishSessionDeletion(id) {
      if (!deletions.has(id)) return;
      // No transcript clone: retain the byte cache of every surviving session.
      await update(() => {}, ['sessions'], { pruningSessions: true });
      await deletions.finish(id);
    },
    flush: async () => { await tail; await deletions.flush(); },
  };
}
