import { desktopNetworkAllowed } from "./desktop-network-consent.mjs";
import { visionChallenge, visionRequest, matchesVisionAnswer, visionFailure } from './vision-probe.mjs';
import { randomUUID, createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { protectSecret, revealSecret } from "./secrets.mjs";
import { DEFAULT_CONTEXT_WINDOW } from "./model-defaults.mjs";
import { REASONING_BUDGETS, advertisesThinkingBudget } from './reasoning-budget.mjs';
import { catalogModels, catalogThinkingProfile, catalogProviderForEndpoint, catalogModelIds, catalogModelId, DEFAULT_OUTPUT_TOKENS } from './harness/model-catalog.mjs';

const RESPONSE_LIMIT = 2 * 1024 * 1024;
const REQUEST_TIMEOUT_MS = 30_000;
const LOCAL_OLLAMA_PROBE_TIMEOUT_MS = 90_000;
const PROBE_OUTPUT_TOKENS = 128;
// Advisory model metadata is shared across sessions, never fetched per turn.
// The connection fingerprint invalidates it when endpoint or credentials change.
const modelListings = new Map();
const inventoryRefreshes = new Map();
const SEND_METADATA_TIMEOUT_MS = 2000;
const metadataTtlMs = 5 * 60_000;
function listingKey(provider) {
  return createHash('sha256').update(JSON.stringify([endpoints(provider).discovery.href,
    provider.engine, provider.catalogProviderId, provider.secret, provider.headersProtected, provider.apiKey, provider.headers])).digest('hex');
}
function modelContext(model) {
  return [model?.max_model_len, model?.contextWindow, model?.context_window, model?.context_length, model?.max_input_tokens, model?.limit?.context].find(value => Number.isSafeInteger(value) && value > 0);
}
function modelOutput(model) {
  return [model?.maxOutputTokens, model?.max_output_tokens, model?.max_output_length, model?.maxTokens, model?.max_tokens, model?.limit?.output, model?.top_provider?.max_completion_tokens].find(value => Number.isSafeInteger(value) && value > 0);
}
function declaredThinkingProfile(values, source, defaultValue) {
  if (!Array.isArray(values) || !values.length || !values.every(value =>
    ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'].includes(value))) return undefined;
  return { reasoningEfforts: Object.fromEntries(values.map(value => [value === 'none' ? 'off' : value, value])),
    ...(values.includes(defaultValue) ? { thinkingDefault: defaultValue === 'none' ? 'off' : defaultValue } : {}),
    thinkingSource: source,
    compat: { thinkingFormat: 'openai', supportsReasoningEffort: true, supportsDeveloperRole: false } };
}
function modelDeclaredThinking(model) {
  if (model?.supports_reasoning === false) return { reasoningEfforts: false };
  return declaredThinkingProfile(model?.supported_reasoning_efforts ?? model?.reasoning_efforts ?? model?.reasoning?.efforts,
    'models', model?.default_reasoning_effort);
}
function schemaNode(document, value, depth = 0) {
  if (!value || typeof value !== 'object' || depth > 12) return {};
  if (typeof value.$ref === 'string') {
    if (!value.$ref.startsWith('#/')) return {}; // Never fetch a schema-supplied remote URL.
    const target = value.$ref.slice(2).split('/').map(key => key.replace(/~1/g, '/').replace(/~0/g, '~'))
      .reduce((node, key) => node && Object.hasOwn(node, key) ? node[key] : undefined, document);
    return schemaNode(document, target, depth + 1);
  }
  return value;
}
function schemaEnum(document, value, depth = 0) {
  if (depth > 12) return [];
  const node = schemaNode(document, value);
  if (Array.isArray(node.enum)) return node.enum.filter(value => typeof value === 'string');
  return (node.anyOf ?? node.oneOf ?? []).flatMap(part => schemaEnum(document, part, depth + 1));
}
function schemaThinking(document, provider) {
  const operation = document?.paths?.[endpoints(provider).completion.pathname]?.post;
  const request = schemaNode(document, operation?.requestBody);
  const body = schemaNode(document, request?.content?.['application/json']?.schema);
  // Only the configured operation's request schema owns these parameter values.
  const effort = schemaNode(document, body.properties?.reasoning_effort);
  return declaredThinkingProfile(schemaEnum(document, effort), 'openapi', effort.default);
}
function schemaUrl(provider) {
  return new URL(endpoints(provider).completion.pathname.replace(/(?:\/v1)?\/(?:chat\/completions|responses)$/, '/openapi.json'), provider.apiUrl);
}
function schemaTemplateBackend(document, provider) {
  const completion = endpoints(provider).completion.pathname;
  if (document?.paths?.[`${completion}/render`]?.post) return 'vllm';
  const tokenize = completion.replace(/(?:\/v1)?\/chat\/completions$/, '/tokenize');
  const operation = document?.paths?.[tokenize]?.post;
  const request = schemaNode(document, operation?.requestBody);
  const body = schemaNode(document, request?.content?.['application/json']?.schema);
  // A gateway can hide owned_by. Only a declared chat tokenizer contract is
  // evidence for the template dialect, never the model's display name.
  if (body.properties?.messages && body.properties?.chat_template_kwargs) return 'vllm';
  return undefined;
}

export function invalidateModelMetadata(provider) {
  modelListings.delete(listingKey(provider));
}
function modelImageProfile(model, source = 'provider_metadata') {
  if (Array.isArray(model?.capabilities) && model.capabilities.includes('vision'))
    return { imageInput: 'supported', source };
  const input = model?.inputModalities ?? model?.input ?? model?.input_modalities ?? model?.architecture?.input_modalities;
  if (!Array.isArray(input) || !input.length || !input.every(value => typeof value === 'string')) return undefined;
  return { imageInput: input.includes('image') ? 'supported' : 'unsupported', source };
}
export function contextProfile(provider, model) {
  const discovered = cachedModels(provider)?.contexts?.[model];
  const configured = provider.contextWindows?.[model];
  if (Number.isSafeInteger(configured) && configured > 0)
    return { contextWindow: discovered ? Math.min(configured, discovered) : configured, contextSource: discovered && discovered < configured ? (cachedModels(provider)?.sources?.[model] ?? 'service') : 'configured' };
  return { contextWindow: discovered ?? DEFAULT_CONTEXT_WINDOW, contextSource: discovered ? (cachedModels(provider)?.sources?.[model] ?? 'service') : 'fallback' };
}
function cachedModels(provider) {
  const cached = modelListings.get(listingKey(provider));
  return cached && cached.expires > Date.now() ? cached : undefined;
}

export function invalid(message, data) {
  return Object.assign(new Error(message), { code: -32602, data });
}

function providerError(code, message, details = {}) {
  return invalid(message, { code: `custom_provider_${code}`, message, ...details });
}

export function requireString(value, name) {
  if (typeof value !== "string" || !value.trim())
    throw invalid(`${name} must be a nonempty string`);
  return value.trim();
}

export function modelIds(models) {
  if (!Array.isArray(models)) throw invalid("models must be an array");
  return [
    ...new Set(
      models
        .map((model) => (typeof model === "string" ? model : model?.id))
        .filter((model) => typeof model === "string" && model.trim())
        .map((model) => model.trim()),
    ),
  ];
}

function engineName(engine) {
  if (engine === "openai" || engine === "openai_compatible")
    return "openai_compatible";
  if (engine === "ollama" || engine === "ollama_compatible")
    return "ollama_compatible";
  throw providerError(
    "unsupported_engine",
    "This preview supports OpenAI-compatible and Ollama model connections.",
  );
}

function endpoints(provider) {
  const engine = engineName(provider.engine);
  let parsed;
  try {
    parsed = new URL(requireString(provider.apiUrl, "apiUrl"));
  } catch {
    throw providerError(
      "invalid_url",
      "Enter a valid HTTP or HTTPS model endpoint.",
    );
  }
  if (
    !["http:", "https:"].includes(parsed.protocol) ||
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash
  ) {
    throw providerError(
      "invalid_url",
      "Use an HTTP(S) endpoint without credentials, query parameters, or fragments.",
    );
  }
  if (provider.basePath != null && typeof provider.basePath !== "string")
    throw invalid("basePath must be a string");
  if (provider.autoAppendApiVersion != null && typeof provider.autoAppendApiVersion !== 'boolean')
    throw invalid('autoAppendApiVersion must be a boolean');
  const autoAppendApiVersion = provider.autoAppendApiVersion !== false;
  const configuredPath = (autoAppendApiVersion && provider.basePath?.trim()) || parsed.pathname;
  if (/[?#\\]/.test(configuredPath) || configuredPath.includes("://")) {
    throw providerError(
      "invalid_url",
      "The API base path must be a path without query parameters or fragments.",
    );
  }
  const pathname = configuredPath.replace(/^\/+|\/+$/g, "");
  const append = (suffix) =>
    pathname ? `/${pathname}/${suffix}` : `/${suffix}`;
  const officialDefault = autoAppendApiVersion && engine === 'openai_compatible' && parsed.origin === 'https://api.openai.com' &&
    !provider.basePath?.trim() && ['', 'v1'].includes(pathname);
  const googleCompatibilityBase = parsed.origin === 'https://generativelanguage.googleapis.com' &&
    ['v1beta/openai', 'v1/openai'].includes(pathname);
  const completionPath = officialDefault ? '/v1/responses' : /(?:chat\/completions|responses)$/.test(pathname)
    ? `/${pathname}`
    : !autoAppendApiVersion || googleCompatibilityBase || pathname.endsWith("v1")
      ? append("chat/completions")
      : append("v1/chat/completions");
  const discoveryPath =
    engine === "ollama_compatible" || parsed.protocol === 'https:' && parsed.hostname === 'ollama.com'
      ? pathname.endsWith("api")
        ? append("tags")
        : "/api/tags"
      : pathname.endsWith("chat/completions")
        ? `/${pathname.replace(/chat\/completions$/, "models")}`
        : pathname.endsWith("responses")
          ? `/${pathname.replace(/responses$/, "models")}`
          : !autoAppendApiVersion || googleCompatibilityBase || pathname.endsWith("v1")
            ? append("models")
            : append("v1/models");
  const completion = new URL(parsed);
  completion.pathname = completionPath;
  const discovery = new URL(parsed);
  discovery.pathname = discoveryPath;
  return { completion, discovery, engine };
}

export function modelBase(provider) {
  return endpoints(provider)
    .completion.toString()
    .replace(/\/(?:chat\/completions|responses)$/, "");
}

function providerCatalog(provider) {
  return provider.catalogProviderId ?? catalogProviderForEndpoint(modelBase(provider));
}

function orderedModels(provider, ids, created = {}) {
  const catalogProviderId = providerCatalog(provider);
  const catalog = new Set(catalogModelIds(catalogProviderId));
  // API entry creation can predate a newer model alias. Numbered GPT names
  // have a useful display order; this must never establish capabilities.
  const versions = new Map(ids.map(id => {
    const match = catalogProviderId === 'openai' && /^gpt-(\d+)(?:\.(\d+))?/.exec(id);
    return [id, match ? [Number(match[1]), Number(match[2] ?? 0)] : undefined];
  }));
  return [...ids].sort((a, b) => {
    const first = versions.get(a), second = versions.get(b);
    return Number(Boolean(second)) - Number(Boolean(first)) ||
      (first && second ? second[0] - first[0] || second[1] - first[1] : 0) ||
      Number(catalog.has(catalogModelId(catalogProviderId, b))) - Number(catalog.has(catalogModelId(catalogProviderId, a))) ||
      (created[b] ?? 0) - (created[a] ?? 0);
  });
}

function sameConnection(first, second) {
  if (!first || !second) return false;
  try {
    const a = endpoints(first);
    const b = endpoints(second);
    return a.engine === b.engine && a.completion.href === b.completion.href;
  } catch {
    return false;
  }
}

function normalizedHeaders(input) {
  if (input == null) return {};
  if (typeof input !== "object" || Array.isArray(input))
    throw invalid("headers must be an object");
  const result = {};
  for (const [key, value] of Object.entries(input)) {
    if (typeof value !== "string")
      throw providerError("invalid_header", "Header values must be strings.");
    const name = key.trim();
    if (!name) continue;
    try {
      new Headers({ [name]: value.trim() });
    } catch {
      throw providerError(
        "invalid_header",
        "A custom header name or value is invalid.",
      );
    }
    result[name] = value.trim();
  }
  return result;
}

async function storedHeaders(provider) {
  if (!provider) return {};
  if (provider.headersProtected)
    return normalizedHeaders(
      JSON.parse(await revealSecret(provider.headersProtected)),
    );
  return normalizedHeaders(provider.headers);
}

async function credentials(input, stored) {
  const reusable = sameConnection(input, stored);
  const key =
    typeof input.apiKey === "string" && input.apiKey.trim()
      ? input.apiKey.trim()
      : reusable
        ? await revealSecret(stored.secret)
        : "";
  const customHeaders =
    input.headers != null
      ? normalizedHeaders(input.headers)
      : reusable
        ? await storedHeaders(stored)
        : {};
  const requiresAuth = input.requiresAuth ?? stored?.requiresAuth ?? true;
  if (typeof requiresAuth !== "boolean")
    throw invalid("requiresAuth must be a boolean");
  if (requiresAuth && !key)
    throw providerError(
      "api_key_required",
      "An API key is required for this connection.",
    );
  const requestHeaders = new Headers(customHeaders);
  if (key && !requestHeaders.has("authorization"))
    requestHeaders.set("Authorization", `Bearer ${key}`);
  return { key, customHeaders, requestHeaders, requiresAuth };
}

async function providerFailureDetails(response) {
  const reader = response.body?.getReader();
  if (!reader) return {};
  try {
    const chunks = [];
    let size = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 8192) return {};
      chunks.push(value);
    }
    const error = JSON.parse(Buffer.concat(chunks).toString("utf8"))?.error;
    // Return only bounded protocol identifiers, never raw messages that can echo credentials.
    return Object.fromEntries([['upstreamCode', error?.code], ['upstreamParam', error?.param]]
      .filter(([, value]) => typeof value === 'string' && /^[a-zA-Z0-9_.[\]-]{1,100}$/.test(value)));
  } catch {
    return {};
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

async function requestJson(
  url,
  { headers, method = "GET", payload, models = false, timeoutMs = REQUEST_TIMEOUT_MS, metadataStage },
) {
  if (!desktopNetworkAllowed()) throw providerError('network_permission_required', 'Network access requires permission.');
  let response;
  const requestStarted = performance.now();
  try {
    response = await fetch(url, {
      method,
      headers,
      redirect: "error",
      signal: AbortSignal.timeout(timeoutMs),
      ...(payload ? { body: JSON.stringify(payload) } : {}),
    });
  } catch (error) {
    const transport = error?.cause?.code ?? error?.code;
    const networkCode = ['ECONNREFUSED', 'ENOTFOUND', 'EHOSTUNREACH', 'ENETUNREACH', 'ETIMEDOUT', 'UND_ERR_CONNECT_TIMEOUT', 'CERT_HAS_EXPIRED', 'DEPTH_ZERO_SELF_SIGNED_CERT'].includes(transport) ? transport : error?.name === 'TimeoutError' ? 'ETIMEDOUT' : undefined;
    throw providerError(
      "endpoint_unreachable",
      "Could not reach the model endpoint.",
      { networkCode },
    );
  } finally {
    if (metadataStage) console.info('[Provider metadata request]', JSON.stringify({
      stage: metadataStage, headersMs: Math.round(performance.now() - requestStarted), status: response?.status ?? null,
    }));
  }
  if (response.status === 401) {
    await response.body?.cancel();
    throw providerError("invalid_credentials", "The API key was rejected.", { httpStatus: 401 });
  }
  if (response.status === 403) {
    const details = await providerFailureDetails(response);
    throw providerError(
      "permission_denied",
      "The service denied access (HTTP 403). Check account permissions and service restrictions.",
      { httpStatus: response.status, ...details },
    );
  }
  if (!response.ok) {
    const details = await providerFailureDetails(response);
    const reason = [details.upstreamCode, details.upstreamParam].filter(Boolean).join(': ');
    throw providerError(
      models ? "model_list_unavailable" : "model_unavailable",
      (models
        ? `The model list could not be loaded from this address (HTTP ${response.status}).`
        : `The selected model could not complete a test request (HTTP ${response.status}).`) +
        (reason ? ` ${reason}` : '') + (!models && [400, 404, 422].includes(response.status)
          ? ' Check the API base path, selected model, tool support and thinking settings; loading the model list does not verify generation.' : ''),
      { httpStatus: response.status, ...details },
    );
  }
  if (Number(response.headers.get("content-length")) > RESPONSE_LIMIT) {
    await response.body?.cancel();
    throw providerError(
      "response_too_large",
      "The model endpoint returned too much data.",
    );
  }
  const chunks = [];
  let size = 0;
  try {
    for await (const chunk of response.body) {
      size += chunk.length;
      if (size > RESPONSE_LIMIT)
        throw providerError(
          "response_too_large",
          "The model endpoint returned too much data.",
        );
      chunks.push(chunk);
    }
    const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw providerError(
        "invalid_response",
        "The model endpoint did not return a JSON object.",
      );
    }
    return parsed;
  } catch (error) {
    if (error?.data?.code) throw error;
    throw providerError(
      "invalid_response",
      "The model endpoint did not return valid JSON.",
    );
  }
}

export async function discover(input, stored, { timeoutMs, authPending, refreshMetadata = false, allowEmpty = false } = {}) {
  if (stored?.enabled === false || input.enabled === false) throw invalid('Provider is disabled', { code: 'provider_disabled' });
  const provider = { ...stored, ...input };
  const endpoint = endpoints(provider);
  const auth = await (authPending ?? credentials(
    provider,
    stored ?? (provider.secret ? provider : null),
  ));
  const body = await requestJson(endpoint.discovery, {
    headers: auth.requestHeaders,
    models: true,
    timeoutMs,
    metadataStage: 'inventory',
  });
  const ollama = endpoint.discovery.pathname.endsWith('/api/tags');
  const rawModels = ollama ? body.models : body.data;
  if (!Array.isArray(rawModels))
    throw providerError(
      "invalid_response",
      "The model endpoint did not return a model list.",
    );
  const models = rawModels.map(model => ollama ? { ...model, id: model?.name } : model);
  const nonChatModels = models.filter(model => {
    const capabilities = model?.capabilities;
    if (ollama && Array.isArray(capabilities) && capabilities.length > 0 &&
        capabilities.every(value => typeof value === 'string') && !capabilities.includes('completion')) return true;
    const output = model?.output_modalities ?? model?.architecture?.output_modalities;
    // Only an explicit valid declaration rules out text. Missing metadata does
    // not establish that a model is unsuitable for an existing connection.
    return Array.isArray(output) && output.length > 0 && output.every(value => typeof value === 'string') && !output.includes('text');
  }).map(model => model.id);
  const ids = modelIds(models).filter(id => !nonChatModels.includes(id));
  if (!ids.length && !nonChatModels.length && !(allowEmpty && rawModels.length === 0))
    throw providerError("no_models", "The model endpoint returned no chat models.");
  const contexts = Object.fromEntries(models.filter(model => modelContext(model) !== undefined)
    .map(model => [model.id, modelContext(model)]));
  const inputs = Object.fromEntries(models.filter(model => modelImageProfile(model))
    .map(model => [model.id, modelImageProfile(model)]));
  const outputs = Object.fromEntries(models.filter(model => modelOutput(model) !== undefined)
    .map(model => [model.id, modelOutput(model)]));
  const templateBackends = Object.fromEntries(models.filter(model => ['vllm', 'sglang'].includes(model?.owned_by))
    .map(model => [model.id, model.owned_by]));
  const created = Object.fromEntries(models.filter(model => Number.isSafeInteger(model?.created) && model.created > 0)
    .map(model => [model.id, model.created]));
  const outputSources = Object.fromEntries(Object.keys(outputs).map(id => [id, 'service']));
  const thinking = Object.fromEntries(models.flatMap(model => {
    const profile = modelDeclaredThinking(model); return profile ? [[model.id, profile]] : [];
  }));
  const key = listingKey(provider);
  const previous = cachedModels(provider);
  const modelSignature = JSON.stringify({ ids, contexts, inputs, outputs, nonChatModels, templateBackends, thinking });
  // Reopening a model picker must not discard an in-flight or completed
  // capability probe for the same inventory. Explicit refresh still renews it.
  if (refreshMetadata || !previous || previous.modelSignature !== modelSignature) {
    modelListings.set(key, { modelSignature, contexts, inputs, outputs, outputSources, nonChatModels, templateBackends, thinking, created, expires: Date.now() + metadataTtlMs });
  }
  return orderedModels(provider, ids, created);
}

// Only service-reported facts participate in change detection, never defaults
// or user overrides. Unknown metadata is not evidence of a capability removal.
export function discoveredModelCapabilities(provider, models) {
  const cache = cachedModels(provider) ?? {};
  return Object.fromEntries(models.map(id => [id, Object.fromEntries([
    ['context', cache.contexts?.[id]], ['output', cache.outputs?.[id]],
    ['image', cache.inputs?.[id]], ['thinking', cache.thinking?.[id]],
    ['tools', cache.tools?.[id]],
  ].filter(([, value]) => value !== undefined))]));
}

export const modelConnectionIdentity = provider => listingKey(provider);

async function resolveContext(provider, model, authPending, retryAfterRefresh = true) {
  if (provider.enabled === false) return undefined;
  if (!model || !desktopNetworkAllowed()) return undefined;
  const catalogProviderId = providerCatalog(provider);
  const key = listingKey(provider);
  let cached = cachedModels(provider);
  const refresh = inventoryRefreshes.get(key);
  if (!cached && refresh) {
    // Startup and concurrent session preparations share one discovery budget.
    // Foreground credentials are still mandatory and awaited by driverProvider.
    const remaining = refresh.deadline - performance.now();
    if (remaining <= 0) return;
    let timer;
    try {
      const expired = new Promise(resolve => {
        timer = setTimeout(() => resolve(true), Math.ceil(remaining));
      });
      if (await Promise.race([refresh.listing.then(() => false), expired])) return;
    } catch (error) {
      // A silent background lookup cannot prompt for a locked keychain.
      if (error?.code !== 'KEYCHAIN_ACCESS_UNAVAILABLE') return;
    } finally {
      clearTimeout(timer);
    }
    cached = cachedModels(provider);
  }
  if (!cached) {
    cached = { expires: Date.now() + metadataTtlMs };
    modelListings.set(key, cached);
    cached.pending = discover(provider, provider, { timeoutMs: SEND_METADATA_TIMEOUT_MS, authPending }).catch(error => {
      // An unapproved background lookup says nothing about service support.
      // Let the next explicit request resolve metadata with its own credentials.
      if (modelListings.get(key) !== cached) return;
      if (error?.code === 'KEYCHAIN_ACCESS_UNAVAILABLE') {
        modelListings.delete(key);
        return;
      }
      // A missing/offline catalog must not prevent a working completion route.
      modelListings.set(key, { contexts: {}, expires: Date.now() + 30_000 });
    });
  }
  await cached.pending;
  cached = cachedModels(provider);
  if (cached && (!cached.contexts?.[model] || !cached.inputs?.[model] || !cached.outputs?.[model] || !Object.hasOwn(cached.thinking ?? {}, model) || cached.templateBackends?.[model])) {
    cached.details ??= new Map();
    if (!cached.details.has(model)) cached.details.set(model, (async () => {
      try {
        let capacity, source;
        const base = new URL(provider.apiUrl);
        const ollamaCloud = base.protocol === 'https:' && base.hostname === 'ollama.com';
        const ollamaMetadata = ollamaCloud || engineName(provider.engine) === 'ollama_compatible';
        let schemaProfile;
        // The OpenAI-compatible transport does not make Ollama an unknown
        // backend: /api/show already owns its capabilities and thinking profile.
        if (!ollamaMetadata && !catalogProviderId && !Object.hasOwn(cached.thinking ?? {}, model) && endpoints(provider).completion.pathname.endsWith('/chat/completions')) {
          const auth = await (authPending ?? credentials(provider, provider));
          cached.openapi ??= requestJson(schemaUrl(provider), { headers: auth.requestHeaders, timeoutMs: 2000, metadataStage: 'schema' }).catch(() => undefined);
          schemaProfile = schemaThinking(await cached.openapi, provider);
          const backend = schemaTemplateBackend(await cached.openapi, provider);
          if (backend) { cached.templateBackends ??= {}; cached.templateBackends[model] = backend; }
        }
        if (Object.hasOwn(cached.templateBackends ?? {}, model) && endpoints(provider).completion.pathname.endsWith('/chat/completions')) {
          const auth = await (authPending ?? credentials(provider, provider));
          cached.thinking ??= {};
          if (cached.thinking[model]?.reasoningEfforts !== false) {
            const observed = await templateThinkingProfile(provider, model, auth.requestHeaders, cached.templateBackends[model], cached.thinking[model] ?? schemaProfile);
            if (observed !== undefined) cached.thinking[model] = observed;
          }
          if (cached.templateBackends[model] === 'vllm') {
            // One advisory schema read per cached connection inventory, never
            // per slider event, model token, or agent step. Unknown support
            // leaves the existing request dialect untouched.
            cached.openapi ??= requestJson(schemaUrl(provider), { headers: auth.requestHeaders, timeoutMs: 2000 }).catch(() => undefined);
            cached.budgetSupport ??= cached.openapi.then(advertisesThinkingBudget);
            cached.thinkingBudgetField = await cached.budgetSupport ? 'thinking_token_budget' : undefined;
          }
        }
        if (!ollamaMetadata && !Object.hasOwn(cached.thinking ?? {}, model) && endpoints(provider).completion.pathname.endsWith('/chat/completions')) {
          cached.thinking ??= {};
          // An operation-wide enum is a probe candidate list, not this model's
          // capability. Missing/failed probes must remain unknown.
          cached.thinking[model] = {};
        }
        // Cloud uses its full window. Local model_info is only an architectural
        // maximum, not the running num_ctx; never adopt it as deployment capacity.
        if (ollamaMetadata) {
          const auth = await (authPending ?? credentials(provider, provider));
          const body = await requestJson(new URL('/api/show', base), { method: 'POST', headers: auth.requestHeaders,
            payload: { model }, timeoutMs: 5000, metadataStage: 'ollama_show' });
          if (ollamaCloud)
            capacity = Object.entries(body.model_info ?? {}).find(([k, v]) => k.endsWith('.context_length') && Number.isSafeInteger(v) && v > 0)?.[1];
          cached.thinking ??= {};
          cached.thinking[model] = ollamaThinkingProfile(body);
          if (Array.isArray(body.capabilities) && body.capabilities.length && body.capabilities.every(value => typeof value === 'string')) {
            cached.inputs ??= {};
            cached.inputs[model] = { imageInput: body.capabilities.includes('vision') ? 'supported' : 'unsupported', source: 'provider_metadata' };
            cached.tools ??= {};
            cached.tools[model] = body.capabilities.includes('tools');
            cached.nonChatModels ??= [];
            if (!body.capabilities.includes('completion') && !cached.nonChatModels.includes(model))
              cached.nonChatModels.push(model);
          }
          source = 'service';
        }
        if (catalogProviderId && (!capacity || !cached.outputs?.[model] || !cached.inputs?.[model])) {
          const info = (await catalogModels(catalogProviderId)).find(m => m.id === catalogModelId(catalogProviderId, model));
          if (!capacity && info?.contextWindow) {
            capacity = info.contextWindow;
            source = 'catalog';
          }
          const input = modelImageProfile(info, 'catalog');
          if (input && !cached.inputs?.[model]) { cached.inputs ??= {}; cached.inputs[model] = input; }
          if (!cached.outputs?.[model] && modelOutput(info) !== undefined) {
            cached.outputs ??= {}; cached.outputs[model] = modelOutput(info);
            cached.outputSources ??= {}; cached.outputSources[model] = 'catalog';
          }
        }
        cached.thinking ??= {};
        if (!Object.keys(cached.thinking[model] ?? {}).length && catalogProviderId)
          cached.thinking[model] = catalogThinkingProfile(catalogProviderId, model);
        if (capacity && !cached.contexts?.[model]) {
          cached.contexts ??= {}; cached.sources ??= {};
          cached.contexts[model] = capacity; cached.sources[model] = source;
        }
      } catch (error) {
        if (error?.code === 'KEYCHAIN_ACCESS_UNAVAILABLE') cached.details.delete(model);
        // Advisory metadata must not disable a working model route.
      }
    })());
    await cached.details.get(model);
  }
  // A model-list refresh replaces this cache while /api/show can still be in
  // flight. Its completion belongs to the retired entry. Resolve against the
  // current entry once, rather than publishing missing capabilities as a result.
  if (retryAfterRefresh && cached && cachedModels(provider) !== cached)
    return resolveContext(provider, model, authPending, false);
  return cachedModels(provider)?.contexts?.[model];
}

// Only preserve the template dialect for users who manually configured the old
// endpoint. This does not register a provider or imply image support.
export function isDistributionVisionEndpoint(provider, model) {
  return model === 'CUA-S1-Qwen3.5-4B' && modelBase(provider) === 'http://192.168.50.231:8001/v1';
}

export async function resolveImageCapability(provider, model) {
  if (imageVerification(provider, model)) return { imageInput: 'supported', source: 'probe' };
  await resolveContext(provider, model);
  return cachedModels(provider)?.inputs?.[model] ?? { imageInput: 'unknown', source: 'unknown' };
}

// Discovery paths may be identical for different inference endpoints.
export function imageConnectionKey(provider) {
  return createHash('sha256').update(JSON.stringify([
    provider.id, listingKey(provider), endpoints(provider).completion.href, provider.requiresAuth,
  ])).digest('hex');
}

export function imageVerification(provider, model) {
  const proof = provider.imageVerification;
  return proof && Array.isArray(proof.models) && proof.connection === imageConnectionKey(provider)
    ? proof.models.find(row => row?.model === model && Number.isSafeInteger(row.verifiedAt) && row.verifiedAt > 0)
    : undefined;
}

export function providerExcludesImages(provider, model) {
  const input = cachedModels(provider)?.inputs?.[model];
  return input?.source === 'provider_metadata' && input.imageInput === 'unsupported';
}

export async function probeImageInput(provider, model) {
  try {
    if (!desktopNetworkAllowed()) return 'permission';
    const available = await availableModels(provider, { timeoutMs: 8000 });
    if (!available.includes(model)) return 'unavailable';
    const { completion, engine, discovery } = endpoints(provider);
    // Ollama lists IDs in /api/tags and reports modalities in /api/show.
    // Missing metadata and catalog guesses must still allow a real image test.
    if (discovery.pathname.endsWith('/api/tags')) await resolveContext(provider, model);
    if (providerExcludesImages(provider, model)) return 'unsupported';
    const { requestHeaders } = await credentials(provider, provider);
    requestHeaders.set('Content-Type', 'application/json');
    const responses = completion.pathname.endsWith('/responses');
    const profile = thinkingProfile(provider, model);
    const off = profile.reasoningEfforts?.off;
    const reasoning = responses
      ? (off === 'none' ? { reasoning: { effort: 'none' } } : {})
      : engine === 'ollama_compatible' || completion.origin === 'https://ollama.com' || off === 'none'
        ? { reasoning_effort: 'none' }
        : profile.compat?.thinkingFormat === 'chat-template'
          ? { chat_template_kwargs: { enable_thinking: false } } : {};
    const { answer, url } = await visionChallenge();
    const body = await requestJson(completion, { headers: requestHeaders, method: 'POST',
      payload: visionRequest(model, url, completion, reasoning), timeoutMs: 60000 });
    return matchesVisionAnswer(body, responses, answer) ? 'verified' : 'unconfirmed';
  } catch (error) {
    return visionFailure(error);
  }
}

export function verifiedModels(provider) {
  const proof = provider?.manualVerification;
  return proof && proof.connection === listingKey(provider) && Array.isArray(proof.ids)
    ? proof.ids.filter(id => provider.models.includes(id)) : [];
}

export async function availableModels(provider, options) {
  const key = options?.refreshMetadata ? listingKey(provider) : undefined;
  const listing = discover(provider, provider, options);
  if (key) inventoryRefreshes.set(key, { listing, deadline: performance.now() + SEND_METADATA_TIMEOUT_MS });
  let listed;
  try {
    listed = await listing;
  } finally {
    if (key && inventoryRefreshes.get(key)?.listing === listing) inventoryRefreshes.delete(key);
  }
  const pinned = verifiedModels(provider).filter(id => !cachedModels(provider)?.nonChatModels?.includes(id));
  return [...new Set([...pinned, ...listed])];
}

async function validateSelection(provider, stored, legacyThinking, manual) {
  const auth = await credentials(provider, stored);
  const resolved = { ...provider, apiKey: auth.key, headers: auth.customHeaders };
  const previous = verifiedModels(stored);
  const unchanged = sameConnection(provider, stored) && provider.requiresAuth === stored.requiresAuth &&
    provider.catalogProviderId === (stored.catalogProviderId ?? null) &&
    auth.key === (await revealSecret(stored.secret) || '') &&
    isDeepStrictEqual(auth.customHeaders, await storedHeaders(stored));
  const retained = unchanged ? previous : [];
  if (manual != null && (typeof manual !== 'string' || !manual || manual !== provider.models[0] ||
      manual.length > 256 || /[\s,\x00-\x1f]/u.test(manual) || provider.models.length !== 1))
    throw invalid('Specify exactly one manual model ID');
  let available;
  try {
    available = await discover(resolved, stored, { authPending: Promise.resolve(auth), allowEmpty: true });
  } catch (error) {
    if (!manual && !retained.includes(provider.models[0])) throw error;
    available = unchanged ? stored.models : [];
  }
  const accepted = new Set([...available, ...retained, ...(manual ? [manual] : [])]);
  if (
    !provider.models.length ||
    !provider.models.every((model) => accepted.has(model))
  ) {
    throw providerError(
      "model_unavailable",
      "One or more selected models are not available from this connection.",
    );
  }
  const { completion, engine } = endpoints(provider);
  auth.requestHeaders.set("Content-Type", "application/json");
  const responses = completion.pathname.endsWith("/responses");
  // Resolve the same capabilities and preference as chat. Listing a model says
  // nothing about accepting function tools together with its thinking setting.
  const native = await driverProvider(resolved, provider.models[0]);
  const { applyModelThinking, modelThinkingPreference } = await import('./model-settings.mjs');
  const selected = applyModelThinking(native, modelThinkingPreference(thinkingProfile(resolved, provider.models[0]),
    provider.thinkingEfforts?.[provider.models[0]], legacyThinking));
  const effort = selected.provider.reasoningEfforts?.[selected.thinkingEffort];
  const reasoning = responses
    ? typeof effort === 'string' ? { reasoning: { effort } } : {}
    : selected.provider.compat?.thinkingFormat === 'chat-template'
      ? { chat_template_kwargs: { enable_thinking: selected.thinkingEffort != null && selected.thinkingEffort !== 'off',
        ...(selected.provider.compat.chatTemplateKwargs?.reasoning_effort?.$var === 'thinking.effort' && typeof effort === 'string'
          ? { reasoning_effort: effort } : {}) } }
      : typeof effort === 'string' ? { reasoning_effort: effort } : {};
  const budget = selected.thinkingEffort && selected.thinkingEffort !== 'off' && effort !== 'none'
    ? 4096 : PROBE_OUTPUT_TOKENS;
  if (!responses && budget > PROBE_OUTPUT_TOKENS && selected.provider.compat?.thinkingTokenBudgetField)
    reasoning[selected.provider.compat.thinkingTokenBudgetField] = 256;
  const tool = { name: 'connection_check', description: 'Connection check only; no action is performed.',
    parameters: { type: 'object', properties: {}, required: [], additionalProperties: false } };
  const localOllama = engine === 'ollama_compatible' &&
    ['localhost', '127.0.0.1', '[::1]'].includes(completion.hostname);
  // Keep the real tool schema, but ask for text: a tool call is not a completed probe.
  const prompt = localOllama
    ? 'This is a connectivity check. Respond with just the two letters OK. Do not call any tools.'
    : 'Reply OK.';
  const payload = responses
    ? {
        model: provider.models[0],
        input: prompt,
        max_output_tokens: budget,
        tools: [{ type: 'function', ...tool }],
        ...reasoning,
        stream: false,
      }
    : {
        model: provider.models[0],
        messages: [{ role: "user", content: prompt }],
        ...(completion.origin === 'https://api.openai.com'
          ? { max_completion_tokens: budget }
          : { max_tokens: budget }),
        tools: [{ type: 'function', function: tool }],
        ...reasoning,
        stream: false,
      };
  // Loading a local model and generating the first reply can exceed the network timeout.
  const body = await requestJson(completion, {
    headers: auth.requestHeaders,
    method: "POST",
    payload,
    timeoutMs: localOllama ? LOCAL_OLLAMA_PROBE_TIMEOUT_MS : REQUEST_TIMEOUT_MS,
  });
  const choice = Array.isArray(body.choices) ? body.choices[0] : undefined;
  const truncated = responses
    ? body.status === "incomplete" && body.incomplete_details?.reason === "max_output_tokens"
    : choice?.finish_reason === "length";
  if (truncated)
    throw providerError(
      "model_unavailable",
      "The service responded, but the test reached its output limit. Model availability could not be verified.",
    );
  const hasText = value => typeof value === "string" && value.trim().length > 0;
  const completed = responses
    ? (!body.status || body.status === "completed") &&
      (hasText(body.output_text) || (Array.isArray(body.output) && body.output.some(item =>
        item?.type === "message" && item.role === "assistant" && Array.isArray(item.content) &&
        item.content.some(part => part?.type === "output_text" && hasText(part.text)))))
    : (!choice?.finish_reason || choice.finish_reason === "stop") && hasText(choice?.message?.content);
  if (!completed)
    throw providerError(
      "model_unavailable",
      "The selected model did not return a usable response.",
    );
  return { auth, retained, available, unchanged };
}

export async function saveProvider(store, input, update = false) {
  // Connection edits must not clone the transcript archive while probing a model.
  const snapshot = store.read(['defaults', 'providers', 'preferences']);
  const previousDefaults = snapshot.defaults;
  const current = update
    ? snapshot.providers.find((provider) => provider.id === input.providerId)
    : null;
  if (update && !current) throw invalid("Provider not found");
  if (input.basePath != null && typeof input.basePath !== "string")
    throw invalid("basePath must be a string");
  const provider = {
    id: current?.id ?? `custom_${randomUUID()}`,
    enabled: current?.enabled !== false,
    engine: engineName(input.engine),
    displayName: requireString(input.displayName, "displayName"),
    apiUrl: requireString(input.apiUrl, "apiUrl"),
    basePath: input.basePath?.trim() || null,
    autoAppendApiVersion: input.autoAppendApiVersion ?? current?.autoAppendApiVersion ?? true,
    requiresAuth: input.requiresAuth ?? true,
    models: modelIds(input.models ?? current?.models ?? []),
    ...(current?.contextWindows ? { contextWindows: current.contextWindows } : {}),
    ...(current?.thinkingEfforts ? { thinkingEfforts: current.thinkingEfforts } : {}),
    supportsStreaming:
      input.supportsStreaming ?? current?.supportsStreaming ?? true,
    catalogProviderId:
      input.catalogProviderId ?? current?.catalogProviderId ?? null,
    preservesThinking:
      input.preservesThinking ?? current?.preservesThinking ?? false,
  };
  endpoints(provider);
  const { auth, retained, available, unchanged } = await validateSelection(
    { ...provider, apiKey: input.apiKey, headers: input.headers },
    current,
    snapshot.preferences?.gooseThinkingEffort,
    input.manualModelId,
  );
  provider.secret = await protectSecret(auth.key);
  provider.headersProtected = Object.keys(auth.customHeaders).length
    ? await protectSecret(JSON.stringify(auth.customHeaders))
    : null;
  const ids = [...new Set([...(input.manualModelId ? [input.manualModelId] : []), ...retained])];
  if (ids.length) {
    provider.models = [...new Set([...provider.models, ...ids, ...available])];
    provider.manualVerification = { connection: listingKey(provider), ids };
  }
  await store.update((state) => {
    const index = state.providers.findIndex((item) => item.id === provider.id);
    if (current && (index < 0 || listingKey(state.providers[index]) !== listingKey(current) ||
        !isDeepStrictEqual(state.providers[index].manualVerification, current.manualVerification)))
      throw invalid('Connection changed during verification. Reload and try again.');
    if (index < 0) state.providers.push(provider);
    else {
      // A connection probe may outlive an independent budget edit. Keep that
      // model preference from the latest committed provider, not its old snapshot.
      if (state.providers[index].outputBudgets) provider.outputBudgets = state.providers[index].outputBudgets;
      // Re-encrypting the same credentials on a rename changes their ciphertext.
      const latest = state.providers[index];
      if (unchanged && imageConnectionKey(latest) === imageConnectionKey(current) &&
          latest.imageVerification?.connection === imageConnectionKey(latest) && Array.isArray(latest.imageVerification.models)) {
        const models = latest.imageVerification.models.filter(row => available.includes(row?.model) || ids.includes(row?.model));
        if (models.length) provider.imageVerification = { connection: imageConnectionKey(provider), models };
      }
      provider.enabled = state.providers[index].enabled !== false;
      state.providers[index] = provider;
    }
    if (current && state.defaults?.providerId === provider.id &&
      state.defaults.modelId === previousDefaults?.modelId &&
      (provider.models[0] !== current.models[0] || !provider.models.includes(state.defaults.modelId))) {
      state.defaults = { providerId: provider.id, modelId: provider.models[0] };
    }
  }, ['providers', 'defaults']);
  return {
    providerId: provider.id,
    status: providerStatus(provider),
    refresh: { started: [] },
  };
}

export function providerStatus(provider) {
  return {
    providerId: provider.id,
    isConfigured: provider.enabled !== false && (!provider.requiresAuth || Boolean(provider.secret)),
  };
}

export function inventory(provider) {
  const models = provider.models.filter(id => !cachedModels(provider)?.nonChatModels?.includes(id));
  return {
    providerId: provider.id,
    providerName: provider.displayName,
    description: "Model connection used by CodeBuddy",
    defaultModel: models[0] ?? "",
    configured: providerStatus(provider).isConfigured,
    enabled: provider.enabled !== false,
    providerType: "Custom",
    category: "model",
    configKeys: [],
    setupSteps: [],
    supportsRefresh: true,
    refreshing: false,
    models: orderedModels(provider, models, cachedModels(provider)?.created).map((id) => ({
      id,
      name: id,
      contextLimit: contextProfile(provider, id).contextWindow,
    })),
    stale: false,
  };
}

async function templateThinkingProfile(provider, model, headers, backend, declared) {
  // The generic OpenAPI enum is not a model capability. Render the actual
  // template without inference: custom/quantized names need no name heuristics.
  const completionPath = endpoints(provider).completion.pathname;
  let url = new URL(backend === 'sglang'
    ? completionPath.replace(/chat\/completions$/, 'tokenize')
    : `${completionPath}/render`, provider.apiUrl);
  headers = new Headers(headers);
  headers.set('Content-Type', 'application/json');
  const candidates = ['medium', 'low', 'high', 'xhigh', 'minimal', 'max', 'none'];
  const levels = [undefined, ...candidates.filter(level => !declared?.reasoningEfforts ||
    Object.values(declared.reasoningEfforts).includes(level))];
  let tokenize = false, unavailable = false;
  const render = async level => {
    try {
      const body = await requestJson(url, { method: 'POST', headers,
        payload: { model, messages: [{ role: 'user', content: 'Reply OK.' }],
          ...(tokenize ? {} : { max_tokens: 1 }),
          ...(level === undefined ? {} : tokenize
            ? { chat_template_kwargs: { enable_thinking: level !== 'none', reasoning_effort: level } }
            : { reasoning_effort: level }) }, timeoutMs: 2000 });
      const tokens = tokenize || backend === 'sglang' ? body.tokens : body.token_ids;
      if (!Array.isArray(tokens) || !tokens.length || !tokens.every(token => Number.isSafeInteger(token) && token >= 0)) return null;
      return JSON.stringify(tokens);
    } catch (error) {
      // Only a missing render route enables the vLLM tokenizer fallback. An
      // authentication/network failure is not evidence about model support.
      if (level === undefined && [404, 405].includes(error.data?.httpStatus)) unavailable = true;
      return null;
    }
  };
  let baseline = await render(undefined);
  if (!baseline && unavailable && backend === 'vllm') {
    tokenize = true;
    url = new URL(completionPath.replace(/(?:\/v1)?\/chat\/completions$/, '/tokenize'), provider.apiUrl);
    baseline = await render(undefined);
  }
  if (!baseline) return undefined;
  const rendered = [baseline, ...await Promise.all(levels.slice(1).map(render))];
  // Accepted but ignored fields must not become fake intensity settings. Only
  // expose distinct rendered modes, and preserve the service's existing default.
  const modes = new Map();
  for (let i = 1; i < levels.length; i++) {
    if (rendered[i] && !modes.has(rendered[i])) modes.set(rendered[i], levels[i]);
  }
  if (modes.size < 2 || !modes.has(rendered[0])) return {};
  const reasoningEfforts = Object.fromEntries([...modes.values()].map(level => [level === 'none' ? 'off' : level, level]));
  const defaultLevel = modes.get(rendered[0]);
  return { reasoningEfforts, thinkingDefault: defaultLevel === 'none' ? 'off' : defaultLevel,
    thinkingToggle: Object.keys(reasoningEfforts).every(level => ['off', 'medium'].includes(level)),
    ...(tokenize ? { thinkingSource: 'tokenize' } : {}),
    compat: tokenize
      ? { thinkingFormat: 'chat-template', chatTemplateKwargs: {
        enable_thinking: { $var: 'thinking.enabled' }, reasoning_effort: { $var: 'thinking.effort' },
      }, supportsDeveloperRole: false }
      : { thinkingFormat: 'openai', supportsReasoningEffort: true, supportsDeveloperRole: false } };
}

function modelThinkingProfile(model) {
  // Gemma 4 uses its published boolean chat-template switch, not reasoning_effort.
  if (!/^gemma-?4(?:[-:]|$)/i.test(model?.split('/').at(-1) ?? '')) return {};
  return {
    compat: { thinkingFormat: 'chat-template', chatTemplateKwargs: { enable_thinking: { $var: 'thinking.enabled' } }, supportsDeveloperRole: false },
    reasoningEfforts: { off: null, minimal: 'low', low: 'low', medium: 'medium', high: 'high', xhigh: 'high' },
    thinkingToggle: true,
  };
}

function ollamaThinkingProfile(body) {
  const values = body.thinking?.values;
  let efforts;
  if (Array.isArray(values) && values.length && values.every(value => typeof value === 'boolean')) {
    if (!values.includes(true)) return { reasoningEfforts: false };
    efforts = { ...(values.includes(false) ? { off: 'none' } : {}), medium: 'medium' };
  } else if (Array.isArray(values) && values.length && values.every(value => typeof value === 'string' || typeof value === 'boolean')) {
    // Cloud models can combine a boolean off switch with named effort levels.
    efforts = Object.fromEntries(values.flatMap(value => {
      if (value === false) return [['off', 'none']];
      if (value === true) return [['medium', 'medium']];
      return ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'].includes(value)
        ? [[value === 'none' ? 'off' : value, value]] : [];
    }));
  } else if (Array.isArray(body.capabilities) && body.capabilities.includes('thinking')) {
    // Capability alone establishes an enabled control, not unsupported extra levels.
    efforts = { medium: 'medium' };
  }
  if (!efforts || !Object.keys(efforts).some(level => level !== 'off')) return {};
  return {
    reasoningEfforts: efforts,
    thinkingDefault: body.thinking?.default === false || body.thinking?.default === 'none'
      ? Object.hasOwn(efforts, 'off') ? 'off' : undefined
      : body.thinking?.default === true && Object.hasOwn(efforts, 'medium') ? 'medium'
      : typeof body.thinking?.default === 'string' && Object.hasOwn(efforts, body.thinking.default) ? body.thinking.default : undefined,
    thinkingToggle: Array.isArray(values) && values.every(value => typeof value === 'boolean') || Object.keys(efforts).every(level => ['off', 'medium'].includes(level)),
    compat: { thinkingFormat: 'openai', supportsReasoningEffort: true, supportsDeveloperRole: false },
  };
}

export function thinkingProfile(provider, model) {
  const discovered = cachedModels(provider)?.thinking?.[model];
  if (discovered && Object.hasOwn(discovered, 'reasoningEfforts')) return discovered;
  const catalogProviderId = providerCatalog(provider);
  if (catalogProviderId) {
    const catalog = catalogThinkingProfile(catalogProviderId, model);
    if (Object.hasOwn(catalog, 'reasoningEfforts')) return catalog;
  }
  // https://platform.sensenova.cn/docs documents Chat Completions effort values
  // for Flash Lite, but /models currently publishes only modalities and limits.
  // Leave an unset preference to the service and respect any live declaration above.
  if (model === 'sensenova-6.8-flash-lite' && provider.engine === 'openai_compatible' &&
      endpoints(provider).completion.href === 'https://token.sensenova.cn/v1/chat/completions')
    return declaredThinkingProfile(['none', 'low', 'medium', 'high', 'max']);
  // Only non-Ollama Gemma deployments use the existing chat-template adapter.
  const fallback = modelThinkingProfile(model);
  if (Object.keys(fallback).length && (provider.engine === 'ollama_compatible' || new URL(provider.apiUrl).hostname === 'ollama.com'))
    return { reasoningEfforts: { off: 'none', medium: 'medium' }, thinkingToggle: true,
      compat: { thinkingFormat: 'openai', supportsReasoningEffort: true, supportsDeveloperRole: false } };
  return fallback;
}

export async function resolvedModelInfo(provider, model) {
  if (!provider.models.includes(model)) throw invalid('Unknown model for this provider');
  if (providerStatus(provider).isConfigured) await resolveContext(provider, model);
  const profile = contextProfile(provider, model);
  return { provider: provider.id, model, contextLimit: profile.contextWindow,
    contextSource: profile.contextSource, reasoning: Boolean(thinkingProfile(provider, model).reasoningEfforts), currency: 'USD' };
}

export async function resolvedInventory(provider) {
  // The initial desktop model list precedes session creation. Resolve through
  // the same bounded cache so the homepage and executor share capacity.
  if (providerStatus(provider).isConfigured) await resolveContext(provider, provider.models[0]);
  return inventory(provider);
}

export async function readProvider(provider) {
  return {
    provider: {
      providerId: provider.id,
      engine: provider.engine,
      displayName: provider.displayName,
      apiUrl: provider.apiUrl,
      models: provider.models,
      manualModels: verifiedModels(provider),
      supportsStreaming: provider.supportsStreaming ?? true,
      headers: await storedHeaders(provider),
      requiresAuth: provider.requiresAuth,
      catalogProviderId: provider.catalogProviderId ?? null,
      basePath: provider.basePath ?? null,
      autoAppendApiVersion: provider.autoAppendApiVersion ?? true,
      apiKeyEnv: null,
      apiKeySet: Boolean(provider.secret),
      preservesThinking: provider.preservesThinking ?? false,
    },
    editable: true,
    status: providerStatus(provider),
  };
}

export function outputBudgetProfile(provider, model) {
  const capacityTokens = cachedModels(provider)?.outputs?.[model] ?? null;
  return { configured: provider.outputBudgets?.[model] ?? null, capacityTokens,
    capacitySource: capacityTokens === null ? 'unknown' : cachedModels(provider)?.outputSources?.[model] ?? 'service',
    defaultTokens: capacityTokens ?? DEFAULT_OUTPUT_TOKENS };
}

export async function driverProvider(provider, model, { legacyThinking = false } = {}) {
  if (provider.enabled === false) throw invalid('Provider is disabled', { code: 'provider_disabled' });
  const started = performance.now();
  const metadataCached = Boolean(cachedModels(provider));
  let credentialsMs, metadataMs;
  const authPending = credentials(provider, provider).finally(() => { credentialsMs = Math.round(performance.now() - started); });
  const metadataPending = resolveContext(provider, model, authPending).finally(() => { metadataMs = Math.round(performance.now() - started); });
  const [auth] = await Promise.all([authPending, metadataPending]);
  console.info('[Provider preparation timing]', JSON.stringify({ providerId: provider.id, model, metadataCached, credentialsMs, metadataMs }));
  if (cachedModels(provider)?.nonChatModels?.includes(model))
    throw providerError('model_unavailable', 'The selected model does not support chat completions.');
  if (cachedModels(provider)?.tools?.[model] === false)
    throw providerError('tools_unsupported', 'This Ollama model reports no tool-calling support. Select an installed model with the tools capability for CodeBuddy tasks.');
  const { key: apiKey, customHeaders: headers } = auth;
  const outputTokens = cachedModels(provider)?.outputs?.[model];
  const { configured: requestMaxTokens } = outputBudgetProfile(provider, model);
  if (requestMaxTokens !== null && (!Number.isSafeInteger(requestMaxTokens) || requestMaxTokens < 1 ||
      outputTokens !== undefined && requestMaxTokens > outputTokens))
    throw providerError('invalid_output_budget', 'The configured output budget must be a positive integer within the known model capacity.');
  const { thinkingToggle: _toggle, thinkingDefault: _default, thinkingSource: _source, compat: thinkingCompat, ...nativeThinking } = legacyThinking ? modelThinkingProfile(model) : thinkingProfile(provider, model);
  let compat = nativeThinking.reasoningEfforts && cachedModels(provider)?.templateBackends?.[model] === 'vllm' && cachedModels(provider)?.thinkingBudgetField
    ? { ...thinkingCompat, thinkingTokenBudgetField: cachedModels(provider).thinkingBudgetField } : thinkingCompat;
  const protocol = endpoints(provider).completion.pathname.endsWith("/responses")
    ? "openai-responses" : "openai-completions";
  // Google's Chat Completions compatibility API rejects OpenAI's store field.
  // Express this through the native adapter contract rather than rewriting bodies.
  if (protocol === 'openai-completions' && new URL(modelBase(provider)).origin === 'https://generativelanguage.googleapis.com')
    compat = { ...compat, supportsStore: false };
  return {
    id: provider.id,
    baseUrl: modelBase(provider),
    ...(protocol === "openai-completions" && cachedModels(provider)?.templateBackends?.[model] === "vllm" ? { countBackend: "vllm" } : {}),
    apiKey,
    headers,
    // The official Harness/pi-ai adapter owns serialization and streaming.
    ...nativeThinking,
    // Thinking-profile compatibility fields describe Chat Completions only.
    // Responses has its own native reasoning serialization and rejects them.
    ...(protocol === 'openai-completions' && compat ? { compat } : {}),
    ...(protocol === 'openai-completions' && compat?.thinkingTokenBudgetField ? { thinkingBudgets: { ...REASONING_BUDGETS } } : {}),
    ...contextProfile(provider, model),
    ...(outputTokens === undefined ? {} : { outputTokenCapacity: outputTokens, outputTokenCapacitySource: cachedModels(provider)?.outputSources?.[model] ?? 'service' }),
    ...(requestMaxTokens === null ? {} : { requestMaxTokens }),
    protocol,
  };
}
