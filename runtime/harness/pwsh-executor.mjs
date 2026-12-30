import { SandboxPwshExecutor } from '@deepseek-ai/dsh-pwsh-sandbox';
import { randomUUID } from 'node:crypto';
import { isBundledPowerShellCore } from '../powershell-runtime.cjs';
import { SandboxUnavailableError } from '@deepseek-ai/dsh-sandbox';
import { shellOutput } from './windows-shell-output.mjs';
import { projectScriptCall, projectScriptInvocation, resolveProjectScript } from './project-script.mjs';
import { preparePwshCodec, pwshCodec, windowsPwshCodec } from './windows-pwsh-codec.mjs';
import { isGitInspection } from './git-shell.mjs';
import { projectSandboxPolicy } from './project-sandbox-policy.mjs';
import { windowsProcessCleanup } from './windows-process-cleanup.mjs';

// npm resolves its project on each invocation (including cd and --prefix).
// Supply a fallback below project and user settings, inside the ACL child's
// session TEMP. Never replace an existing global configuration.
const windowsNpmCache = String.raw`
& {
  if (!$env:TEMP -or $env:npm_config_cache -or $env:npm_config_userconfig -or
      $env:npm_config_globalconfig -or $env:npm_config_prefix -or $env:PREFIX) { return }
  try {
    $configs = @("$HOME\.npmrc", "$env:APPDATA\npm\etc\npmrc")
    if ($env:HOME) { $configs += "$env:HOME\.npmrc" }
    for ($dir = Get-Item -LiteralPath $PWD -Force; $dir; $dir = $dir.Parent) {
      $configs += Join-Path $dir.FullName '.npmrc'
    }
    if ((Test-Path -LiteralPath $configs) -contains $true) { return }
    $defaults = Join-Path $env:TEMP 'codebuddy-defaults.npmrc'
    $content = 'cache=$' + '{TEMP}/npm-cache'
    if (!(Test-Path -LiteralPath $defaults)) {
      New-Item -Path $defaults -ItemType File -Value $content -ErrorAction SilentlyContinue | Out-Null
    }
    # Other jobs in this session can write to TEMP. Ignore replaced defaults.
    $file = Get-Item -LiteralPath $defaults -Force
    if (!$file.LinkType -and $file.Length -eq $content.Length -and [IO.File]::ReadAllText($defaults) -ceq $content) {
      $env:npm_config_globalconfig = $defaults
    }
  } catch { return }
}
`;

// DSH passes argv through both its Job runner and the ACL runner. Reserve
// room for the outer runner, including Windows quoting of quotes/backslashes.
function transportLongCommand(spec) {
  const { argv, env } = spec;
  // The locked executor ends with pwsh -NoLogo -NoProfile -NonInteractive -Command <body>.
  if (argv.at(-2) !== '-Command' || !isBundledPowerShellCore(argv.at(-6))) return;
  const size = argv.reduce((n, arg) => n + 3 + arg.length, 0);
  if (size < 15000) return; // Even doubling every character fits.
  const escaped = argv.reduce((n, arg) => n + (arg.match(/["\\]/g)?.length ?? 0), size);
  if (escaped < 30000) return;

  // The target environment travels over DSH's existing control channel.
  // Keep stdin for the caller and remove all chunks before user code runs.
  const body = argv.at(-1) + '\nif (!$?) { exit 1 }';
  const prefix = 'CODEBUDDY_PWSH_BODY_' + randomUUID().replaceAll('-', '') + '_';
  // Each chunk fits one Windows environment value even for surrogate pairs.
  const parts = body.match(/.{1,12000}/gsu).map((chunk, i) => {
    const name = prefix + i;
    env[name] = chunk;
    return '$env:' + name;
  });
  const script = '$' + prefix + 'script';
  const input = '$' + prefix + 'stdin';
  // Invoke-Expression creates its own $input and can mask the last native
  // command's failure. Preserve both semantics of pwsh -Command.
  argv[argv.length - 1] = [
    `${script}=${parts.join(' + ')}`,
    ...parts.map(part => part + '=$null'),
    `if (${script}.Length -ne ${body.length}) { throw 'Incomplete PowerShell command' }`,
    `${input}=$input`,
    `Invoke-Expression ('$input=${input};' + ${script})`,
  ].join('; ');
}

// Keep command execution in the native executor. The Windows preparation
// step can now own a probe, so cancellation must join that step's cleanup.
export default class CodeBuddyPwshExecutor extends SandboxPwshExecutor {
  async executeArgv(spec, argvOrPrepare, onStarted) {
    if (typeof argvOrPrepare !== 'function' || !this.ctx.sandbox[windowsPwshCodec])
      return super.executeArgv(spec, argvOrPrepare, onStarted);
    let preparation;
    try {
      return await super.executeArgv(spec, signal => {
        preparation = argvOrPrepare(signal);
        return preparation;
      }, onStarted);
    } finally {
      // The native cancellation race prevents a late payload launch. Join
      // the very same prepare promise before exposing that native outcome.
      await preparation?.catch(error => {
        if (error instanceof SandboxUnavailableError) throw error;
      });
    }
  }

  async confine(spec, policy, signal) {
    if (!this.ctx.sandbox[windowsPwshCodec]) return super.confine(spec, policy, signal);
    if (policy.mode === 'workspace-write' && await isGitInspection(spec.command, signal))
      policy = { ...policy, mode: 'read-only' };
    if (policy.mode === 'workspace-write' && policy.sessionId !== undefined)
      spec = { ...spec, command: windowsNpmCache + spec.command };
    const argv = await preparePwshCodec(this, spec, policy, signal);
    const prepared = await this.ctx.sandbox.confine(argv, policy, signal);
    prepared.argv[pwshCodec] = argv[pwshCodec];
    return prepared;
  }

  argv(spec) {
    const preamble = "$ErrorActionPreference='Stop'; $PSNativeCommandUseErrorActionPreference=$true; ";
    return super.argv({ ...spec, command: preamble + (process.platform === 'win32' ? windowsProcessCleanup : '') + '\n' + spec.command });
  }

  async execute(spec) {
    if (process.platform === 'win32' && process.env.CODEBUDDY_HARNESS_PREVIEW === '1' &&
        !isBundledPowerShellCore(this.pwshPath))
      throw new SandboxUnavailableError(this.sandboxMode, 'Prepare the pinned PowerShell runtime and restart the preview.');
    if (spec.sandboxPolicy) spec = { ...spec, sandboxPolicy: await projectSandboxPolicy(this.ctx, spec.sandboxPolicy) };
    const target = projectScriptInvocation(spec.command);
    if (!target) return super.execute(spec);
    const result = await resolveProjectScript(spec.sandboxPolicy.workspaceRoot, target.name, spec.signal, spec.workdir)
      .catch(error => {
        spec.signal?.throwIfAborted();
        return { status: 'unavailable', name: target.name, detail: 'Cannot inspect this project for ' + target.name + ': ' + error.message };
      });
    if (result.status !== 'found') {
      projectScriptCall.getStore()?.(result);
      throw new Error(result.detail);
    }
    projectScriptCall.getStore()?.({ ...result, continueTask: target.continueTask });
    // Encode the verified Unicode path as data, even when it contains shell quotes.
    const literal = value => "([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('" + Buffer.from(value).toString('base64') + "')))";
    const command = '$scriptPath=' + literal(result.path) + '; $scriptArgs=@(' + target.args.map(literal).join(',') +
      "); Write-Output ('Project script: ' + $scriptPath); & $scriptPath @scriptArgs; if (!$?) { exit $LASTEXITCODE }";
    return super.execute({ ...spec, command });
  }

  spawnSpec(...args) {
    const spec = super.spawnSpec(...args);
    if (process.platform === 'win32' && (args[3][pwshCodec] || args[0].sandboxPolicy?.mode === 'danger-full-access'))
      transportLongCommand(spec);
    // The private console handoff preserves redirected handles. An empty pipe
    // gives the same EOF without carrying a console/CHAR handle across detach.
    if (args[3][pwshCodec] && args[0].stdin === undefined) spec.stdio.stdin = { data: '' };
    // Windows Python pipes otherwise use the locale code page. Some GBK
    // sequences are also valid UTF-8, so guessing after decoding loses text.
    // Preserve an explicitly configured interpreter encoding.
    return { ...spec, env: { ...spec.env,
      PYTHONIOENCODING: spec.env?.PYTHONIOENCODING ?? process.env.PYTHONIOENCODING ?? 'utf-8',
    }, [shellOutput]: true };
  }
}
