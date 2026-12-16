import {
  invalid,
  requireString,
  driverProvider,
  providerStatus,
  modelBase,
} from "./providers.mjs";
import { protectSecret, revealSecret } from "./secrets.mjs";
import { validateWave } from "./harness/node_modules/@deepseek-ai/dsh-experimental-speech-to-text/lib/types/wave.js";

const prefix = "_goose/unstable/";
const definitions = {
  remote: {
    key: "REMOTE_ASR_API_KEY", modelKey: "REMOTE_ASR_MODEL",
    model: "Qwen3-ASR-0.6B", modelLabel: "Remote ASR", modelField: "model",
    description: "OpenAI-compatible remote speech recognition.",
  },
  openai: {
    key: "OPENAI_API_KEY",
    modelKey: "OPENAI_TRANSCRIPTION_MODEL",
    model: "whisper-1",
    modelLabel: "Whisper-1",
    modelField: "model",
    endpoint: "https://api.openai.com/v1/audio/transcriptions",
    usesProviderConfig: true,
    description: "Uses the configured OpenAI transcription connection.",
  },
  groq: {
    key: "GROQ_API_KEY",
    modelKey: "GROQ_TRANSCRIPTION_MODEL",
    model: "whisper-large-v3-turbo",
    modelLabel: "Whisper Large V3 Turbo",
    modelField: "model",
    endpoint: "https://api.groq.com/openai/v1/audio/transcriptions",
    description: "Uses the configured Groq speech-to-text service.",
  },
  elevenlabs: {
    key: "ELEVENLABS_API_KEY",
    modelKey: "ELEVENLABS_TRANSCRIPTION_MODEL",
    model: "scribe_v2",
    modelLabel: "Scribe v2",
    modelField: "model_id",
    endpoint: "https://api.elevenlabs.io/v1/speech-to-text",
    description: "Uses the configured ElevenLabs speech-to-text service.",
  },
};
const mimeExtensions = new Map([
  ["audio/webm", "webm"],
  ["audio/webm;codecs=opus", "webm"],
  ["audio/mp4", "mp4"],
  ["audio/mpeg", "mp3"],
  ["audio/mpga", "mp3"],
  ["audio/m4a", "m4a"],
  ["audio/wav", "wav"],
  ["audio/x-wav", "wav"],
]);
const methodName = (name) =>
  name.startsWith(prefix) ? name.slice(prefix.length) : name;
const methods = new Set([
  "dictation/config",
  "dictation/check",
  "dictation/transcribe",
  "dictation/secret/save",
  "dictation/secret/delete",
]);

function providerDefinition(provider) {
  if (provider === "local")
    throw invalid("Local speech recognition is not connected to this build", {
      reason: "local_dictation_unavailable",
    });
  if (typeof provider !== "string" || !Object.hasOwn(definitions, provider))
    throw invalid("Unknown dictation provider");
  return definitions[provider];
}

function validEndpoint(value) {
  let endpoint;
  try {
    endpoint = new URL(value);
  } catch {
    throw invalid("Configure a valid dictation service URL");
  }
  if (
    !["http:", "https:"].includes(endpoint.protocol) ||
    endpoint.username ||
    endpoint.password ||
    endpoint.hash
  )
    throw invalid(
      "Dictation service URL must use HTTP(S) without embedded credentials or fragments",
    );
  return endpoint;
}

/** Preserve gateway prefixes and queries, matching the original OpenAI adapter. */
export function transcriptionEndpoint(baseUrl) {
  const endpoint = validEndpoint(baseUrl);
  const pathname = endpoint.pathname.replace(/\/+$/u, "");
  if (!pathname) endpoint.pathname = "/v1/audio/transcriptions";
  else if (!pathname.endsWith("/audio/transcriptions"))
    endpoint.pathname = pathname + "/audio/transcriptions";
  return endpoint;
}

function modelFor(state, def) {
  const configured = def === definitions.remote ? state.config?.SPEECH_SERVICES?.value?.REMOTE_ASR_MODEL : state.config?.[def.modelKey]?.value;
  if (configured == null || configured === "") return def.model;
  const model = requireString(configured, "Dictation model");
  if (model.length > 256 || /[\r\n\0]/u.test(model))
    throw invalid("Invalid dictation model");
  return model;
}

async function savedOpenAI(state, includeSecrets = true) {
  const legacy = state.config?.OPENAI_API_KEY?.secret;
  const baseUrl = state.config?.OPENAI_BASE_URL?.value;
  const host = state.config?.OPENAI_HOST?.value;
  let legacyBase = baseUrl || host;
  if (!baseUrl && host) {
    const endpoint = validEndpoint(host);
    endpoint.pathname = endpoint.pathname.replace(/\/+$/u, "") + "/v1";
    legacyBase = endpoint.href;
  }
  if (legacy || legacyBase)
    return {
      baseUrl: legacyBase || "https://api.openai.com/v1",
      apiKey: includeSecrets ? await revealSecret(legacy) : undefined,
      configured: Boolean(legacy),
    };
  // The dictation selector names OpenAI explicitly; never borrow an unrelated
  // active connection or send that connection's credentials to a default origin.
  const candidates = (state.providers ?? []).filter(
    (row) => row.id === "openai" || row.catalogProviderId === "openai",
  );
  const selected =
    candidates.find((row) => row.id === state.defaults?.providerId) ??
    (candidates.length === 1 ? candidates[0] : undefined);
  if (!selected) return undefined;
  return {
    ...(includeSecrets
      ? await driverProvider(selected)
      : { baseUrl: modelBase(selected) }),
    configured: providerStatus(selected).isConfigured,
  };
}

async function boundedJson(response, maxBytes) {
  const declared = response.headers.get("content-length");
  if (declared && Number(declared) > maxBytes) {
    await response.body?.cancel();
    throw invalid("Dictation service response is too large");
  }
  const chunks = [];
  let size = 0;
  if (!response.body)
    throw invalid("Dictation service returned an empty response");
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > maxBytes)
      throw invalid("Dictation service response is too large");
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks, size).toString("utf8"));
  } catch {
    throw invalid("Dictation service returned invalid JSON");
  }
}

function remoteAvailabilityKey(store) {
  const config = store.read(["config"]).config?.SPEECH_SERVICES?.value;
  return JSON.stringify([config?.REMOTE_ASR_URL ?? null, config?.REMOTE_ASR_MODEL ?? null]);
}

export class TranscriptionService {
  constructor(
    store,
    {
      resolveOpenAI,
      fetch = globalThis.fetch,
      timeoutMs = 30_000,
      maxAudioBytes = 50 * 1024 * 1024,
      maxResponseBytes = 1024 * 1024,
    } = {},
  ) {
    this.store = store;
    this.resolveOpenAI =
      resolveOpenAI ??
      (({ includeSecrets } = {}) =>
        savedOpenAI(this.store.read(["config", "providers", "defaults"]), includeSecrets));
    this.fetch = fetch;
    this.timeoutMs = timeoutMs;
    this.maxAudioBytes = maxAudioBytes;
    this.maxResponseBytes = maxResponseBytes;
    this.active = new Set();
    this.closed = false;
    this.availabilityChecks = new Map();
  }

  handles(name) {
    return methods.has(methodName(name));
  }
  disconnect(connection) {
    for (const row of this.active)
      if (row.connection === connection) row.controller.abort();
  }
  close() {
    this.closed = true;
    for (const row of this.active) row.controller.abort();
  }

  async connection(provider, includeSecrets = true) {
    const def = providerDefinition(provider);
    if (provider === "remote") {
      const config = this.store.read(["config"]).config ?? {};
      const url = config.SPEECH_SERVICES?.value?.REMOTE_ASR_URL;
      if (!url) return { configured: false };
      const endpoint = validEndpoint(url);
      return { endpoint, configured: true, apiKey: includeSecrets ? await revealSecret(config.REMOTE_ASR_API_KEY?.secret) : undefined };
    }
    if (provider === "openai") {
      const configured = await this.resolveOpenAI({ includeSecrets });
      if (!configured) return { configured: false };
      const endpoint = transcriptionEndpoint(configured.baseUrl);
      return {
        ...configured,
        endpoint,
        configured:
          configured.configured ??
          Boolean(configured.apiKey || configured.headers?.Authorization),
      };
    }
    const secret = this.store.read(["config"]).config?.[def.key]?.secret;
    return {
      endpoint: new URL(def.endpoint),
      apiKey: includeSecrets ? await revealSecret(secret) : undefined,
      configured: Boolean(secret),
    };
  }

  async config() {
    const state = this.store.read(["config"]);
    const providers = {};
    for (const [name, def] of Object.entries(definitions)) {
      const configured = await this.connection(name, false);
      providers[name] = {
        configured: configured.configured,
        host: configured.endpoint
          ? configured.endpoint.origin +
            configured.endpoint.pathname.replace(
              /\/(?:audio\/transcriptions|speech-to-text)$/u,
              "",
            )
          : null,
        description: def.description,
        usesProviderConfig: Boolean(def.usesProviderConfig),
        settingsPath: def.usesProviderConfig ? "Settings > Models" : null,
        configKey: def.usesProviderConfig ? null : def.key,
        modelConfigKey: def.modelKey,
        defaultModel: def.model,
        selectedModel: modelFor(state, def),
        availableModels: [
          {
            id: def.model,
            label: def.modelLabel,
            description: def.description,
          },
        ],
      };
    }
    return { providers };
  }

  audio(params) {
    const extension = mimeExtensions.get(params.mimeType);
    if (!extension) throw invalid("Unsupported dictation audio MIME type");
    if (
      typeof params.audio !== "string" ||
      !params.audio.length ||
      params.audio.length > 4 * Math.ceil(this.maxAudioBytes / 3)
    )
      throw invalid("Dictation audio is empty or exceeds the size limit");
    if (params.audio.length % 4 !== 0 || /[^A-Za-z0-9+/=]/u.test(params.audio))
      throw invalid("Invalid base64 dictation audio");
    const bytes = Buffer.from(params.audio, "base64");
    if (
      !bytes.length ||
      bytes.length > this.maxAudioBytes ||
      bytes.toString("base64") !== params.audio
    )
      throw invalid("Invalid or oversized dictation audio");
    if (extension === "wav") {
      try {
        validateWave(bytes, this.maxAudioBytes / 32000);
      } catch {
        throw invalid("Dictation WAV must be complete 16 kHz mono PCM16 audio");
      }
    }
    return { bytes, extension };
  }

  async transcribe(params, connection) {
    const def = providerDefinition(params.provider);
    const { bytes, extension } = this.audio(params);
    if (this.active.size >= 4)
      throw invalid(
        "Too many active dictation requests; wait for an earlier recording",
      );
    const controller = new AbortController();
    const row = { controller, connection };
    this.active.add(row);
    const timer = setTimeout(() => controller.abort("timeout"), this.timeoutMs);
    try {
      const target = await this.connection(params.provider);
      if (!target.configured)
        throw invalid(
          "Configure the selected dictation provider before recording",
          { reason: "dictation_not_configured" },
        );
      controller.signal.throwIfAborted();
      const form = new FormData();
      form.append(
        "file",
        new Blob([bytes], { type: params.mimeType }),
        `audio.${extension}`,
      );
      form.append(def.modelField, modelFor(this.store.read(["config"]), def));
      const headers = new Headers(target.headers ?? {});
      headers.delete("content-type");
      headers.delete("content-length");
      headers.set("accept", "application/json");
      if (target.apiKey)
        headers.set(
          params.provider === "elevenlabs" ? "xi-api-key" : "authorization",
          params.provider === "elevenlabs"
            ? target.apiKey
            : `Bearer ${target.apiKey}`,
        );
      const response = await this.fetch(target.endpoint, {
        method: "POST",
        headers,
        body: form,
        redirect: "manual",
        signal: controller.signal,
      });
      if (!response.ok) {
        await response.body?.cancel();
        const reason =
          response.status === 401 || response.status === 403
            ? "dictation_authentication_failed"
            : response.status === 429
              ? "dictation_rate_limited"
              : "dictation_service_error";
        throw invalid(`Dictation service returned HTTP ${response.status}`, {
          reason,
          status: response.status,
        });
      }
      const result = await boundedJson(response, this.maxResponseBytes);
      if (typeof result?.text !== "string")
        throw invalid("Dictation service response is missing text");
      return { text: result.text };
    } catch (error) {
      if (controller.signal.aborted)
        throw invalid(
          controller.signal.reason === "timeout"
            ? "Dictation request timed out"
            : "Dictation request was cancelled",
          {
            reason:
              controller.signal.reason === "timeout"
                ? "dictation_timeout"
                : "dictation_cancelled",
          },
        );
      if (error.code === -32602) throw error;
      // Upstream response bodies, URLs, headers and transport causes can contain
      // credentials or transcript text. Keep those out of RPC errors and logs.
      throw invalid("Dictation service request failed", {
        reason: "dictation_request_failed",
      });
    } finally {
      clearTimeout(timer);
      this.active.delete(row);
    }
  }

  startAvailabilityCheck(provider) {
    const cached = this.availabilityChecks.get(provider);
    if (cached && (cached.expiresAt <= Date.now() ||
        cached.settings !== remoteAvailabilityKey(this.store))) this.availabilityChecks.delete(provider);
    if (!this.availabilityChecks.has(provider)) {
      const entry = { settings: remoteAvailabilityKey(this.store), expiresAt: Infinity };
      const result = this.probeAvailability(provider).then(
        () => { entry.expiresAt = Date.now() + 60000; return { available: true }; },
        error => { entry.expiresAt = Date.now() + 5000; return { available: false, error }; },
      );
      this.availabilityChecks.set(provider, Object.assign(entry, { result }));
    }
    return this.availabilityChecks.get(provider).result;
  }

  async check(provider, refresh = false) {
    if (refresh) this.availabilityChecks.delete(provider);
    const pending = this.startAvailabilityCheck(provider);
    const result = await pending;
    if (this.availabilityChecks.get(provider).result !== pending) return this.check(provider);
    if (provider === "remote" && this.availabilityChecks.get(provider).settings !== remoteAvailabilityKey(this.store)) {
      return this.check(provider, true);
    }
    if (!result.available) {
      throw result.error;
    }
    return result;
  }

  async probeAvailability(provider) {
    const controller = new AbortController();
    const row = { controller, connection: null };
    this.active.add(row);
    const timer = setTimeout(() => controller.abort(), 3000);
    try {
      const target = await this.connection(provider);
      if (!target.configured) throw new Error("Not configured");
      const headers = new Headers(target.headers ?? {});
      if (target.apiKey) headers.set(provider === "elevenlabs" ? "xi-api-key" : "authorization", provider === "elevenlabs" ? target.apiKey : `Bearer ${target.apiKey}`);
      const response = await this.fetch(target.endpoint, {
        method: "HEAD", headers, redirect: "manual", signal: controller.signal,
      });
      await response.body?.cancel();
      // Transcription routes commonly accept POST only. A 405 still confirms reachability.
      if (!response.ok && response.status !== 405) throw invalid(`语音识别服务不可用：HTTP ${response.status}。${response.status === 401 || response.status === 403 ? '请检查凭据和访问权限。' : response.status === 404 ? '请检查转写接口路径。' : response.status === 429 ? '请求过于频繁，请稍后重试。' : '请检查服务状态后重试。'}`, { reason: 'dictation_service_unavailable', status: response.status });
      return { available: true };
    } catch (error) {
      if (error?.code === -32602) throw error;
      const code = error?.cause?.code ?? error?.code;
      const detail = controller.signal.aborted ? '连接检测超时（3 秒）。' : code === 'ECONNREFUSED' ? '目标端口拒绝连接，请确认服务已启动。' : code === 'ENOTFOUND' ? '无法解析服务主机名。' : code === 'EHOSTUNREACH' || code === 'ENETUNREACH' ? '无法访问服务所在网络，请检查局域网或 VPN。' : '连接检测失败，请检查网络和服务地址。';
      throw invalid(`语音识别服务不可用：${detail}`, { reason: "dictation_service_unavailable" });
    } finally {
      clearTimeout(timer);
      this.active.delete(row);
    }
  }

  async request(name, params = {}, connection) {
    const method = methodName(name);
    if (!methods.has(method)) return undefined;
    if (this.closed) throw invalid("Dictation service is closed");
    if (method === "dictation/check") return this.check(params.provider, params.refresh === true);
    if (method === "dictation/config") return this.config();
    if (method === "dictation/transcribe")
      return this.transcribe(params, connection);
    const def = providerDefinition(params.provider);
    if (def.usesProviderConfig)
      throw invalid("Configure OpenAI credentials in model provider settings");
    if (method === "dictation/secret/save") {
      const value = requireString(params.value, "Dictation API key");
      if (value.length > 16384 || /[\r\n\0]/u.test(value))
        throw invalid("Invalid dictation API key");
      const secret = await protectSecret(value);
      await this.store.update((state) => {
        state.config[def.key] = { secret };
      });
    } else
      await this.store.update((state) => {
        delete state.config[def.key];
      });
    return {};
  }
}
