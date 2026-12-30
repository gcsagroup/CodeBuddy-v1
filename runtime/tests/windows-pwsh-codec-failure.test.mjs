import test from 'node:test';
import assert from 'node:assert/strict';
import { access, mkdir, mkdtempDisposable, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import '../harness/index.mjs';

const require = createRequire(new URL('../harness/package.json', import.meta.url));
const sdk = name => import(pathToFileURL(require.resolve('@deepseek-ai/' + name)));
const { Context } = await sdk('cordis');
const { classifyRunnerFailure } = await sdk('dsh-sandbox');
const { default: SessionProjections } = await sdk('dsh-session-projection');
const { default: SandboxPolicy } = await sdk('dsh-sandbox-policy');
const { LocalJobRegistry } = await sdk('dsh-jobs-local');
const { default: WindowsSandboxProvider } = await import('../harness/windows-sandbox.mjs');
const { default: WindowsSubprocessRuntime } = await import('../harness/windows-shell-output.mjs');
const { default: CodeBuddyPwshExecutor } = await import('../harness/pwsh-executor.mjs');
const { pwshCodec, preparePwshCodec } = await import('../harness/windows-pwsh-codec.mjs');
const { createHarnessDriver } = await import('../harness/index.mjs');
const windows = { skip: process.platform !== 'win32', timeout: 15000 };
const versionProbe = 'Write-Output $PSVersionTable.PSVersion.Major';

async function driverFixture(t) {
  const directory = await mkdtempDisposable(join(tmpdir(), 'codebuddy-codec-driver-'));
  let driver;
  t.after(async () => {
    try { await driver?.close(); } finally { await directory.remove(); }
  });
  const root = directory.path;
  driver = await createHarnessDriver({ dataDir: join(root, 'data'), cwd: root, instructionsHome: root });
  const session = await driver.createSession({
    cwd: root, provider: { id: 'offline', baseUrl: 'http://127.0.0.1:1/v1', apiKey: '' }, model: 'offline',
  });
  await driver.permissions(session.sessionId, { preset: 'read-only' });
  return (args, signal) => driver.callTool(session.sessionId, 'pwsh', {
    command: 'Write-Output USER_PAYLOAD', description: 'Check PowerShell preparation outcome', ...args,
  }, { signal, onPermission: () => false });
}

async function fixture(t, pwshPath) {
  const directory = await mkdtempDisposable(join(tmpdir(), 'codebuddy-codec-failure-'));
  const root = directory.path;
  const ctx = new Context();
  t.after(async () => {
    try { await ctx.fiber.dispose(); } finally { await directory.remove(); }
  });
  const shell = pwshPath ?? join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe');
  const policy = { mode: 'read-only', workspaceRoot: root };
  await ctx.plugin(SessionProjections);
  await ctx.plugin(SandboxPolicy, policy);
  await ctx.plugin(WindowsSubprocessRuntime);
  await ctx.plugin(WindowsSandboxProvider, {});
  await ctx.plugin(CodeBuddyPwshExecutor, { cwd: root, pwshPath: shell, timeoutMs: 10000 });
  const execute = signal => ctx.shell.execute(ctx.shell.resolve({ command: 'Write-Output USER_PAYLOAD', signal }));
  return { ctx, root, shell, policy, execute };
}

test('workspace npm uses private session TEMP and preserves explicit cache settings', {
  ...windows, timeout: 60000,
}, async t => {
  const { ctx, root } = await fixture(t, (await import('../powershell-runtime.cjs')).powerShellRuntime());
  const workdir = join(root, 'project'), home = join(root, 'home');
  await mkdir(workdir); await mkdir(home);
  await writeFile(join(workdir, 'package.json'), '{"private":true}');
  const run = async (sessionId, env = {}, mode = 'workspace-write', command = 'npm config get cache') => {
    const spec = ctx.shell.resolve({ workdir, sandboxPolicy: { mode, workspaceRoot: root, sessionId },
      command: mode === 'workspace-write' ? `Write-Output $env:TEMP; ${command}`
        : 'Write-Output "cache=$env:npm_config_cache;global=$env:npm_config_globalconfig"',
      env: { USERPROFILE: home, APPDATA: home, HOME: home, NPM_CONFIG_CACHE: undefined,
        NPM_CONFIG_PREFIX: undefined, NPM_CONFIG_USERCONFIG: undefined, NPM_CONFIG_GLOBALCONFIG: undefined, ...env } });
    const result = await (await ctx.shell.execute(spec)).result();
    assert.equal(result.exitCode, 0, result.stderr.text);
    return result.stdout.text.trim().split(/\r?\n/);
  };
  const [temp, cache] = await run('one');
  assert.equal(cache, join(temp, 'npm-cache'));
  assert.deepEqual(await run('one'), [temp, cache]);
  const [other, second] = await run('two');
  assert.notEqual(temp, other);
  assert.equal(second, join(other, 'npm-cache'));
  for (const mode of ['read-only', 'danger-full-access'])
    assert.deepEqual(await run('one', {}, mode), ['cache=;global=']);
  assert.equal((await run('one', { NPM_CONFIG_CACHE: join(workdir, 'env-cache') }))[1], join(workdir, 'env-cache'));
  const web = join(workdir, 'web');
  await mkdir(web);
  await writeFile(join(web, 'package.json'), '{"private":true}');
  const nestedCache = join(web, 'nested-cache');
  await writeFile(join(web, '.npmrc'), 'cache=./nested-cache\n');
  const nested = await run('one', {}, 'workspace-write',
    'Set-Location web; npm config get cache; Set-Location ..; npm config get cache; npm --prefix web config get cache');
  // Relative cache paths resolve against the process cwd, even with --prefix.
  assert.deepEqual(nested, [temp, nestedCache, cache, join(workdir, 'nested-cache')]);
  const globalConfig = join(home, 'custom.npmrc');
  await writeFile(globalConfig, 'cache=./global-cache\n');
  assert.equal((await run('one', { NPM_CONFIG_GLOBALCONFIG: globalConfig }))[1], join(workdir, 'global-cache'));
  await writeFile(join(home, '.npmrc'), 'cache=./user-cache\n');
  assert.equal((await run('one'))[1], join(workdir, 'user-cache'));
  await writeFile(join(workdir, '.npmrc'), 'cache=./project-cache\n');
  assert.equal((await run('one'))[1], join(workdir, 'project-cache'));
});

test('standalone Git reads use the restricted read-only runner, mixed commands retain workspace preparation', windows, async t => {
  const { ctx, root } = await fixture(t);
  const policy = { mode: 'workspace-write', workspaceRoot: root, sessionId: 'git-labels' };
  const confine = t.mock.method(ctx.sandbox, 'confine');
  const run = async command => {
    const spec = ctx.shell.resolve({ command, workdir: root, sandboxPolicy: policy });
    const result = await (await ctx.shell.execute(spec)).result();
    assert.equal(result.exitCode, 0, result.stderr.text);
    assert.equal(policy.mode, 'workspace-write');
    return confine.mock.calls.at(-1).arguments[1].mode;
  };
  assert.equal(await run('git --version'), 'read-only');
  assert.equal(await run('git --version; Set-Content mixed.txt ok'), 'workspace-write');
  await access(join(root, 'mixed.txt'));
  assert.equal(await run('git --version > output.txt'), 'workspace-write');
  await access(join(root, 'output.txt'));
});

test('a failed codec preload returns the native runner failure before a writable user command runs', windows, async t => {
  const { ctx, root, shell } = await fixture(t);
  const argv = [shell, '-NoLogo', '-NoProfile', '-Command', "Set-Content -LiteralPath 'user-started.txt' -Value started"];
  argv[pwshCodec] = 'legacy';
  const confined = await ctx.sandbox.confine(argv, { mode: 'workspace-write', workspaceRoot: root, sessionId: 'preload' });
  // Deliberately present a real NUL handle. The private-console handoff must
  // reject it, and its rejection must use the upstream runner failure contract.
  const signal = AbortSignal.timeout(6000);
  const handle = ctx.subprocess.spawn({ argv: confined.argv, cwd: root, signal, graceMs: 100,
    stdio: { stdin: 'ignore', stdout: { maxBytes: 4096 }, stderr: { maxBytes: 8192 } } });
  const { exitCode } = await handle.done;
  assert.equal(await handle.waitForExit(signal), true);
  const failure = classifyRunnerFailure(exitCode, handle.collected.stderr.readFrom(0).text, confined.runnerFailureRules);
  assert.match(failure?.detail ?? '', /redirected/i);
  await assert.rejects(access(join(root, 'user-started.txt')), { code: 'ENOENT' });
});

test('native sandbox unavailability during the version probe remains a structured tool failure', windows, async t => {
  const { ctx, execute } = await fixture(t);
  await ctx.sandbox.closePreparation();
  await assert.rejects(execute(), { name: 'SandboxUnavailableError', code: 'SANDBOX_UNAVAILABLE' });
});

test('Git receives no partial parent config and can still use explicit command settings', windows, async t => {
  const { ctx, policy, root } = await fixture(t);
  const config = { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'qa.marker', GIT_CONFIG_VALUE_0: 'parent' };
  for (const [key, value] of Object.entries({ ...config, GIT_CONFIG_PARAMETERS: "'qa.legacy=parent'" })) {
    const previous = process.env[key];
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
    process.env[key] = value;
  }
  const run = async (command, env) => (await ctx.shell.execute(ctx.shell.resolve({
    command, env, workdir: root, sandboxPolicy: policy,
  }))).result();
  const inherited = await run([
    'git -c qa.marker=local config --get qa.marker',
    'if ($LASTEXITCODE) { exit $LASTEXITCODE }',
    'if ($env:GIT_CONFIG_VALUE_0 -or $env:GIT_CONFIG_PARAMETERS) { exit 9 }',
  ].join('; '));
  assert.equal(inherited.exitCode, 0);
  assert.equal(inherited.stdout.text.trim(), 'local');
  const explicit = await run('git config --get qa.marker', { ...config, GIT_CONFIG_VALUE_0: 'child' });
  assert.equal(explicit.exitCode, 0);
  assert.equal(explicit.stdout.text.trim(), 'child');
  const legacy = await run('git config --get qa.legacy', { GIT_CONFIG_PARAMETERS: "'qa.legacy=child'" });
  assert.equal(legacy.exitCode, 0);
  assert.equal(legacy.stdout.text.trim(), 'child');
  assert.equal(process.env.GIT_CONFIG_VALUE_0, 'parent');
});

function useExternalShell(t) {
  const original = CodeBuddyPwshExecutor.prototype.argv;
  t.mock.method(CodeBuddyPwshExecutor.prototype, 'argv', function (spec) {
    const argv = original.call(this, spec);
    argv[0] = join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe');
    return argv;
  });
}

test('verified bundled pwsh runs one confined payload without a separate version process', windows, async t => {
  const execute = await driverFixture(t);
  const confine = t.mock.method(WindowsSandboxProvider.prototype, 'confine');
  const spawn = t.mock.method(WindowsSubprocessRuntime.prototype, 'spawn');
  const result = await execute();
  assert.equal(confine.mock.callCount(), 1);
  const [argv, policy] = confine.mock.calls[0].arguments;
  assert.equal(policy.mode, 'read-only');
  assert.equal(argv[pwshCodec], 'core');
  assert.match(argv.at(-1), /PowerShell runtime changed after preparation/);
  assert.equal(spawn.mock.callCount(), 1);
  assert.match(JSON.stringify(result.content), /USER_PAYLOAD/);
  assert.ok(!result.isError);
});

test('long Windows commands preserve stdin, confinement, Unicode and the real exit status', windows, async t => {
  const { powerShellRuntime } = await import('../powershell-runtime.cjs');
  const { ctx, root } = await fixture(t, powerShellRuntime());
  const text = '中🚀"$'.repeat(8400);
  const command = [
    "$text = @'", text, "'@",
    'Write-Output "$($text.Length)|$(-join $input)|$($ExecutionContext.SessionState.LanguageMode)"',
    'if (Get-ChildItem Env:CODEBUDDY_PWSH_BODY_*) { exit 40 }',
    "Set-Content -LiteralPath 'denied.txt' -Value 'bad' -ErrorAction SilentlyContinue",
    'exit 42',
  ].join('\n');
  const spec = ctx.shell.resolve({ command, stdin: 'STDIN_OK\n', workdir: root });
  const result = await (await ctx.shell.execute(spec)).result();
  assert.equal(result.exitCode, 42, result.stderr.text.slice(0, 250));
  assert.equal(result.stdout.text.trim(), text.length + '|STDIN_OK|ConstrainedLanguage');
  await assert.rejects(access(join(root, 'denied.txt')), { code: 'ENOENT' });
});

test('long full-access commands preserve a failing final native command without replay', windows, async t => {
  const { powerShellRuntime } = await import('../powershell-runtime.cjs');
  const { ctx, root } = await fixture(t, powerShellRuntime());
  const command = `# ${'a'.repeat(35000)}\nWrite-Output RUN_ONCE\n$PSNativeCommandUseErrorActionPreference=$false; node -e "process.exit(2)"`;
  const spec = ctx.shell.resolve({ command, workdir: root, sandboxPolicy: { mode: 'danger-full-access', workspaceRoot: root } });
  const result = await (await ctx.shell.execute(spec)).result();
  assert.equal(result.stdout.text.trim(), 'RUN_ONCE');
  assert.equal(result.exitCode, 1);
});

test('external pwsh tool preserves structured sandbox unavailability before dispatch', windows, async t => {
  useExternalShell(t);
  const execute = await driverFixture(t);
  const original = WindowsSandboxProvider.prototype.confine;
  const confine = t.mock.method(WindowsSandboxProvider.prototype, 'confine', function (argv, ...args) {
    if (argv.at(-1) === versionProbe) throw Error('Version probe unavailable in fixture');
    return original.call(this, argv, ...args);
  });
  const result = await execute();
  assert.equal(confine.mock.callCount(), 1);
  assert.equal(result.isError, true);
  assert.equal(result.error?.info?.code, 'SANDBOX_UNAVAILABLE');
  assert.match(result.error.message, /requested command was not started/);
});

test('a confinement reply delivered after the sandbox preparation deadline cannot launch even the probe', windows, async t => {
  const { ctx, shell, policy, execute } = await fixture(t);
  await ctx.sandbox.confine([shell], policy);
  ctx.sandbox.internals.preparationTimeoutMs = 1000;
  const worker = [...ctx.sandbox.slots.values()][0].worker;
  const emit = worker.child.emit;
  let held = false;
  t.mock.method(worker.child, 'emit', function (event, ...args) {
    if (event === 'message' && args[0]?.result && !held) {
      held = true;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1100);
    }
    return emit.call(this, event, ...args);
  });
  const spawn = t.mock.method(WindowsSubprocessRuntime.prototype, 'spawn');
  await assert.rejects(execute(), { code: 'SANDBOX_UNAVAILABLE' });
  assert.equal(held, true);
  assert.equal(spawn.mock.callCount(), 0);
});

test('valid sandbox preparation does not consume the read-only version query budget', { ...windows, timeout: 30000 }, async t => {
  const { ctx, policy, root } = await fixture(t);
  const original = ctx.sandbox.confine;
  t.mock.method(ctx.sandbox, 'confine', async function (...args) {
    const confined = await original.apply(this, args);
    await new Promise(resolve => setTimeout(resolve, 5100));
    return confined;
  });
  const spawn = t.mock.method(WindowsSubprocessRuntime.prototype, 'spawn');
  const spec = ctx.shell.resolve({ command: 'Write-Output USER_PAYLOAD', workdir: root });
  const argv = await preparePwshCodec(ctx.shell, spec, policy, AbortSignal.timeout(20000));
  assert.equal(spawn.mock.callCount(), 1, 'Only the restricted read-only version query runs');
  assert.match(argv.at(-1), /PowerShell runtime changed after preparation/);
});

test('cancelling a launched version probe drains its real process range without spawning the payload', windows, async t => {
  const { execute } = await fixture(t);
  const stop = new AbortController();
  const original = WindowsSubprocessRuntime.prototype.spawn;
  let probe, drained = false;
  const spawn = t.mock.method(WindowsSubprocessRuntime.prototype, 'spawn', function (spec) {
    const handle = original.call(this, spec);
    if (!probe) {
      probe = handle;
      void handle.waitForExit().then(value => { drained = value; }, () => {});
      setImmediate(() => stop.abort());
    }
    return handle;
  });
  await assert.rejects(execute(stop.signal), { name: 'AbortError' });
  assert.ok(probe);
  assert.equal(drained, true, 'The shell cancellation must join native Job range exit');
  assert.equal(spawn.mock.callCount(), 1);
});

test('a short native tool stop wait cannot abandon a running PowerShell version probe', windows, async t => {
  useExternalShell(t);
  const execute = await driverFixture(t);
  const stop = new AbortController();
  const original = WindowsSubprocessRuntime.prototype.spawn;
  const wait = LocalJobRegistry.prototype.wait;
  let stopWaits = 0;
  t.mock.method(LocalJobRegistry.prototype, 'wait', function (id, timeoutMs, owner, signal) {
    // Shorten only the native post-cancellation wait, after a real probe has
    // launched. This keeps machine startup latency outside the assertion.
    if (signal) return wait.call(this, id, timeoutMs, owner, signal);
    stopWaits++;
    return wait.call(this, id, 1, owner);
  });
  let probe, drained = false;
  const spawn = t.mock.method(WindowsSubprocessRuntime.prototype, 'spawn', function (spec) {
    const handle = original.call(this, spec);
    if (spec.argv.at(-1) === versionProbe) {
      probe = handle;
      void handle.waitForExit().then(value => { drained = value; }, () => {});
      setImmediate(() => stop.abort());
    }
    return handle;
  });
  const result = await execute({ timeoutMs: 4000 }, stop.signal);
  assert.ok(probe, 'The real restricted probe must reach the native process owner');
  assert.equal(spawn.mock.callCount(), 1, 'No user payload may start after cancellation');
  assert.equal(stopWaits, 1);
  assert.equal(result.error?.info?.code, 'ABORTED');
  assert.equal(drained, true, 'The tool receipt must follow the real native Job range exit');
});
