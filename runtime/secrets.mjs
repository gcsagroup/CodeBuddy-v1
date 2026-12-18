import { AsyncLocalStorage } from 'node:async_hooks';
import { spawn } from "node:child_process";
import { createInterface } from 'node:readline';
import path from 'node:path';
import { userInfo } from 'node:os';
import { builtinArtifacts, verifiedBinary } from './builtin-artifacts.mjs';

// Concurrent UI and session preparation reads can request the same ciphertext.
// Share only the in-flight OS operation; retain no decrypted value after it settles.
const revealing = new Map();

// A desktop service may read several protected settings during a single send.
// Keep the OS helper alive briefly, never a resolved key. Each line contains
// only a base64 envelope and gets exactly one FIFO response on the private pipe.
const readScript = [
  "$ErrorActionPreference='Stop'",
  "Add-Type -AssemblyName System.Security",
  "while ($null -ne ($line=[Console]::ReadLine())) {",
  "  $bytes=$null",
  "  try {",
  "    $bytes=[Security.Cryptography.ProtectedData]::Unprotect([Convert]::FromBase64String($line),$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)",
  "    [Console]::WriteLine('+'+[Convert]::ToBase64String($bytes))",
  "  } catch { [Console]::WriteLine('-') }",
  "  finally { if ($null -ne $bytes) { [Array]::Clear($bytes,0,$bytes.Length) }; $bytes=$null; $line=$null }",
  "}",
].join('\n');
let desktopReaders = 0, helper;
function startReader() {
  const child = spawn(path.join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe'),
    ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', readScript],
    { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
  const pending = [];
  let idle;
  function stop() {
    if (helper?.child === child) helper = undefined;
    clearTimeout(idle);
    child.stdin.destroy();
    if (child.exitCode === null && !child.killed) child.kill();
    for (const item of pending.splice(0)) {
      clearTimeout(item.timer);
      item.reject(Error('Windows credential reader closed or timed out'));
    }
  }
  child.once('error', stop);
  child.once('close', stop);
  child.stdin.on('error', stop);
  const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
  lines.on('error', stop);
  lines.on('line', line => {
    if (!pending.length || (line !== '-' && !/^\+[a-zA-Z0-9+/]*={0,2}$/.test(line))) return stop();
    const item = pending.shift();
    clearTimeout(item.timer);
    if (line === '-') item.reject(Error('Windows credential protection failed'));
    else {
      const bytes = Buffer.from(line.slice(1), 'base64');
      try { item.resolve(bytes.toString('utf8')); } finally { bytes.fill(0); }
    }
    if (!pending.length) {
      if (!desktopReaders) stop();
      else idle = setTimeout(stop, 60000);
    }
  });
  // A prestarted worker that never receives a read must also expire.
  idle = setTimeout(stop, 60000);
  return { child, release() { if (!pending.length) stop(); }, read(ciphertext) {
    clearTimeout(idle);
    return new Promise((resolve, reject) => {
      pending.push({ resolve, reject, timer: setTimeout(stop, 30000) });
      child.stdin.write(ciphertext + '\n');
    });
  } };
}

// Only prepare the process. No credentials are requested or retained here.
export function warmDesktopCredentialReader() {
  if (process.platform !== 'win32' || !desktopReaders || helper) return;
  try { helper = startReader(); }
  catch { /* A real read can retry and report startup failure. */ }
}

export function useDesktopCredentialReader() {
  if (process.platform !== 'win32') return () => {};
  desktopReaders++;
  let closed = false;
  return () => {
    if (closed) return;
    closed = true;
    if (--desktopReaders === 0) helper?.release();
  };
}

// Pass secret material on stdin, never in arguments, logs, or the public config.
const script =
  "$ErrorActionPreference='Stop'; [Console]::InputEncoding=[Text.UTF8Encoding]::new($false); [Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); Add-Type -AssemblyName System.Security; $v=[Console]::In.ReadToEnd()|ConvertFrom-Json; $result=if($v.action -eq 'protect'){ $b=[Text.Encoding]::UTF8.GetBytes($v.value); [Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect($b,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)) } else { [Text.Encoding]::UTF8.GetString([Security.Cryptography.ProtectedData]::Unprotect([Convert]::FromBase64String($v.value),$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)) }; ConvertTo-Json -InputObject $result -Compress";
async function dpapi(action, value) {
  if (process.platform !== "win32")
    throw Error(
      "This Windows preview requires platform credential storage before saving API keys on another OS",
    );
  if (desktopReaders && action === 'unprotect') {
    if (!/^[a-zA-Z0-9+/]+={0,2}$/.test(value) || value.length % 4 !== 0)
      throw Error('Invalid Windows credential envelope');
    return (helper ??= startReader()).read(value);
  }
  return new Promise((resolve, reject) => {
    const p = spawn(
      "powershell.exe",
      ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", script],
      { windowsHide: true, stdio: ["pipe", "pipe", "pipe"] },
    );
    let out = "";
    let settled = false;
    const finish = (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) return reject(error);
      // JSON framing preserves whitespace in credentials; console defaults do
      // not reliably decode UTF-8 MCP descriptions on Windows PowerShell 5.
      try { resolve(JSON.parse(out)); }
      catch { reject(Error("Windows credential protection returned an invalid response")); }
    };
    const timer = setTimeout(() => {
      p.kill();
      finish(Error("Windows credential protection timed out"));
    }, 30000);
    p.stdout.setEncoding("utf8");
    p.stdout.on("data", (chunk) => (out += chunk));
    p.stderr.resume();
    p.on("error", () =>
      finish(Error("Windows credential protection could not start")),
    );
    p.stdin.on("error", () =>
      finish(Error("Windows credential protection input failed")),
    );
    p.on("close", (code) =>
      finish(code === 0 ? null : Error("Windows credential protection failed")),
    );
    p.stdin.end(JSON.stringify({ action, value }));
  });
}
// A background request may suppress Keychain UI, never grant access. Keep
// separate in-flight entries so a foreground retry can still ask the user.
const silent = new AsyncLocalStorage();
export function withoutCredentialPrompts(operation) {
  return process.platform === 'darwin' ? silent.run(true, operation) : operation();
}
export const credentialPromptsSuppressed = () => silent.getStore() === true;
const accessError = () => Object.assign(Error('Mac Keychain access unavailable'), { code: 'KEYCHAIN_ACCESS_UNAVAILABLE' });

const macQueue = [];
let draining = false, deniedUntil = 0;
function macCredential(action, value) {
  const background = credentialPromptsSuppressed();
  return new Promise((resolve, reject) => {
    macQueue.push({ action, value, background, resolve, reject });
    if (!draining) {
      draining = true;
      setImmediate(drainMacQueue);
    }
  });
}
async function drainMacQueue() {
  while (macQueue.length) {
    const { action, background } = macQueue[0];
    const batch = [];
    let size = 0;
    // Bound even the worst case JSON-escaped plaintext reply. A single
    // envelope retains the native 1 MiB plaintext limit.
    while (macQueue.length && batch.length < 32) {
      const item = macQueue[0];
      if (item.action !== action || item.background !== background) break;
      const bytes = Buffer.byteLength(item.value);
      if (batch.length && size + bytes > 1024 * 1024) break;
      batch.push(macQueue.shift());
      size += bytes;
    }
    try {
      if (!background && performance.now() < deniedUntil) throw accessError();
      const results = await runMacBatch(action, batch.map(item => item.value), background);
      results.forEach((result, i) => {
        if (result === null) batch[i].reject(Error('Mac credential protection failed'));
        else batch[i].resolve(result);
      });
    } catch (error) {
      if (!background && error.code === 'KEYCHAIN_ACCESS_UNAVAILABLE' && performance.now() >= deniedUntil)
        deniedUntil = performance.now() + 30000;
      for (const item of batch) item.reject(error);
    }
  }
  draining = false;
}
async function runMacBatch(action, values, background) {
  const binary = await verifiedBinary((await builtinArtifacts()).credentials);
  return new Promise((resolve, reject) => {
    // Tool/test profiles can redirect HOME. Keychain belongs to the logged-in
    // OS account, so only this helper receives the account's real home.
    const child = spawn(binary, background ? ['--batch', '--background'] : ['--batch'], { stdio: ['pipe', 'pipe', 'pipe'], shell: false,
      env: { ...process.env, HOME: userInfo().homedir } });
    const chunks = [];
    let bytes = 0, settled = false;
    const finish = (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) return reject(error);
      try {
        const result = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (!Array.isArray(result) || result.length !== values.length ||
            result.some(entry => entry !== null && typeof entry !== 'string')) throw Error();
        resolve(result);
      } catch { reject(Error('Mac credential protection returned an invalid response')); }
    };
    const timer = setTimeout(() => { child.kill(); finish(accessError()); }, 30000);
    child.stdout.on('data', chunk => {
      bytes += chunk.length;
      if (bytes > 8 * 1024 * 1024) { child.kill(); finish(Error('Mac credential response exceeds its limit')); }
      else chunks.push(chunk);
    });
    child.stderr.resume();
    child.on('error', () => finish(Error('Mac credential protection could not start')));
    child.stdin.on('error', () => finish(Error('Mac credential protection input failed')));
    child.on('close', code => finish(code === 0 ? null : code === 77 ? accessError() : Error('Mac credential protection failed; check Keychain access')));
    child.stdin.end(JSON.stringify({ action, values }));
  });
}
const platformKind = () => process.platform === 'darwin' ? 'macos-keychain-aesgcm-v1' : 'windows-dpapi';
const transform = (action, value) => process.platform === 'darwin' ? macCredential(action, value) : dpapi(action, value);
export async function protectSecret(value) {
  return value
    ? {
        kind: platformKind(),
        ciphertext: await transform("protect", String(value)),
      }
    : null;
}
export async function revealSecret(value) {
  if (!value) return "";
  if (!['windows-dpapi', 'macos-keychain-aesgcm-v1'].includes(value.kind)) throw Error("Unknown credential format");
  if (value.kind !== platformKind()) throw Error('Credential belongs to another platform');
  if (typeof value.ciphertext !== 'string' || !value.ciphertext) throw Error('Invalid credential ciphertext');
  const key = `${credentialPromptsSuppressed()}:${value.kind}:${value.ciphertext}`;
  if (!revealing.has(key)) {
    const pending = transform("unprotect", value.ciphertext).finally(() => revealing.delete(key));
    revealing.set(key, pending);
  }
  return revealing.get(key);
}
