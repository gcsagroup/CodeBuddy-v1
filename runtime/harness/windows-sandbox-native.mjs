import { execFile } from 'node:child_process';
import { join, parse, resolve } from 'node:path';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { lstat, mkdtemp, rm, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { LocalSandboxProvider } from '@deepseek-ai/dsh-sandbox-local';
import { AclWriteGrant, assertTempRootOutsideWorkspace, workspaceWriteSid } from '@deepseek-ai/dsh-sandbox-windows-acl';
import { projectWriteSid } from './windows-project-sid.mjs';

const run = promisify(execFile);
const helper = fileURLToPath(new URL('./WorkspaceLabelAccess.cs', import.meta.url));

// materializeAclGrant and its maps are private in alpha2's TypeScript seam.
// Keep this narrow lifetime split pinned; do not guess across SDK upgrades.
if (process.platform === 'win32' && createHash('sha256')
  .update(readFileSync(new URL(import.meta.resolve('@deepseek-ai/dsh-sandbox-local')))).digest('hex') !==
  'be6e1107871cf8d94c040090b13c405bc833822e2f51ed5280e93eececf762be')
  throw Error('Review the pinned sandbox workspace/session grant lifetime contract.');

export default class NativeWindowsSandboxProvider extends LocalSandboxProvider {
  constructor(ctx, config) {
    super(ctx, config);
    this.workspaceIdentities = new Map();
    this.labelAssembly = undefined;
    ctx.effect(() => () => { this.labelAssembly = undefined; });
  }

  async checkWorkspaceIdentity(root) {
    const key = root.toLowerCase();
    const previous = this.workspaceIdentities.get(key);
    const changed = () => Object.assign(new Error('Workspace directory identity changed; retry with a fresh preparation process.'),
      { code: 'CODEBUDDY_WORKSPACE_CHANGED' });
    let info;
    try { info = await lstat(root, { bigint: true }); }
    catch (error) {
      if (previous && ['ENOENT', 'ENOTDIR'].includes(error.code)) throw changed();
      throw error;
    }
    const identity = String(info.dev) + ':' + String(info.ino);
    // The native provider caches its standing workspace grant, not just labels.
    if (previous && previous !== identity) throw changed();
    this.workspaceIdentities.set(key, identity);
  }

  windowsAclRunnerInvocation() {
    const [node, ...args] = super.windowsAclRunnerInvocation();
    // Keep the native runner, policy arguments, token, pipes and Job lifecycle.
    const startup = new URL('./windows-sandbox-startup.mjs', import.meta.url);
    if (this.pwshCodecFamily) startup.searchParams.set('pwshCodec', this.pwshCodecFamily);
    return [node, '--import', startup.href, ...args];
  }

  materializeAclGrant(sessionId, workspaceRoot) {
    if (!this.externalSessionTemps) return super.materializeAclGrant(sessionId, workspaceRoot);
    const capability = this.sessionTempCapability;
    if (!capability || capability.workspaceRoot !== workspaceRoot || capability.sessionId !== String(sessionId))
      throw Object.assign(Error('Session TEMP capability does not match the canonical workspace and session.'),
        { code: 'CODEBUDDY_WORKSPACE_CHANGED' });
    assertTempRootOutsideWorkspace(workspaceRoot, tmpdir());
    if (!this.workspaceGrants.has(workspaceRoot)) {
      const grant = AclWriteGrant.create(workspaceWriteSid(workspaceRoot));
      try { grant.add(workspaceRoot, true); }
      catch (error) {
        try { grant.dispose(); }
        catch (cleanup) { throw new AggregateError([error, cleanup], 'Workspace grant failed and cleanup also failed'); }
        throw error;
      }
      this.workspaceGrants.set(workspaceRoot, grant);
    }
    return capability;
  }

  async confine(argv, policy, signal) {
    const root = resolve(policy.workspaceRoot);
    if (policy.mode === 'workspace-write' && policy.projectWritableRoots?.length) {
      const roots = [root, ...policy.projectWritableRoots.map(value => resolve(value))];
      for (const directory of roots) await this.checkWorkspaceIdentity(directory);
      // Keep the existing owner/label preparation path before materializing
      // grants; a direct materialize call skips its Win32-5 recovery on D:.
      const ordinary = await this.confineWorkspace(argv, policy, signal);
      const capability = this.materializeAclGrant(policy.sessionId, root);
      for (const directory of roots) await this.prepareLabels(directory, signal);
      const sid = projectWriteSid(roots);
      if (!this.workspaceGrants.has(sid)) {
        const grant = AclWriteGrant.create(sid);
        try {
          for (const directory of roots) {
            assertTempRootOutsideWorkspace(directory, capability.dir);
            try { grant.add(directory, true); }
            catch (error) {
              await this.prepareRootLabel(directory, error, signal);
              grant.add(directory, true);
            }
          }
        }
        catch (error) { grant.dispose(); throw error; }
        this.workspaceGrants.set(sid, grant);
      }
      const startup = new URL('./windows-sandbox-startup.mjs', import.meta.url);
      if (this.pwshCodecFamily) startup.searchParams.set('pwshCodec', this.pwshCodecFamily);
      return { ...ordinary, argv: [process.execPath, '--import', startup.href,
        fileURLToPath(new URL('./windows-project-runner.mjs', import.meta.url)), JSON.stringify(roots), capability.dir, sid, '--', ...argv] };
    }
    if (policy.mode === 'workspace-write' && root !== parse(root).root) await this.checkWorkspaceIdentity(root);
    this.onPreparationPhase?.('workspace-grant');
    const confined = await this.confineWorkspace(argv, policy, signal);
    signal?.throwIfAborted();
    if (policy.mode === 'workspace-write') {
      if (root !== parse(root).root) {
        await this.prepareLabels(root, signal);
      }
    }
    return confined;
  }

  async prepareLabels(root, signal) {
    // Directory notifications cannot see security changes through a newly
    // created hard-link alias outside the workspace. Recheck the tree within
    // the existing preparation budget; never cache incomplete permission facts.
    this.onPreparationPhase?.('existing-file-labels');
    const result = await this.runLabelPreparation(root, signal);
    await this.checkWorkspaceIdentity(root);
    if (result.Status === 'partial') this.onPreparationPhase?.('labels-deferred');
  }

  async runLabelPreparation(root, signal) {
    const control = await mkdtemp(join(tmpdir(), 'codebuddy-label-control-'));
    const cancelFile = join(control, 'cancel');
    const resultFile = join(control, 'result.json');
    const assemblyFile = join(control, 'labels.dll');
    // Cancellation is cooperative inside the helper: killing PowerShell in
    // the middle of an object's temporary DACL edit skips its finally block.
    const cancel = () => { void writeFile(cancelFile, '').catch(() => {}); };
    signal?.addEventListener('abort', cancel, { once: true });
    if (signal?.aborted) cancel();
    const system = join(process.env.SystemRoot, 'System32');
    try {
      if (Date.now() >= (this.preparationDeadline ?? Infinity) - 2000)
        throw new Error('Existing-file label preparation deadline expired. The user command was not started.');
      // Reuse code, never permission results. Keep the bytes with the existing
      // provider owner, and materialize only in this call's disposable control
      // directory; no shared on-disk cache can become a stale executable input.
      const assembly = this.labelAssembly;
      if (assembly) await writeFile(assemblyFile, assembly);
      const loadHelper = assembly
        ? 'Add-Type -LiteralPath $env:CODEBUDDY_LABEL_ASSEMBLY; '
        : '[void](Add-Type -LiteralPath $env:CODEBUDDY_LABEL_HELPER -OutputAssembly $env:CODEBUDDY_LABEL_ASSEMBLY -PassThru); ';
      const budget = Math.max(1, (this.preparationDeadline ?? Date.now() + 120000) - Date.now() - 2000);
      await run(join(system, 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
        ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command',
          "$ErrorActionPreference='Stop'; " + loadHelper + "$result=[WorkspaceLabelAccess]::PrepareExistingBounded($env:CODEBUDDY_LABEL_ROOT, [int]$env:CODEBUDDY_LABEL_BUDGET, $env:CODEBUDDY_LABEL_CANCEL); [IO.File]::WriteAllText($env:CODEBUDDY_LABEL_RESULT, ($result | ConvertTo-Json -Compress), [Text.UTF8Encoding]::new($false))"],
        // Keep the process fallback beyond the parent's preparation deadline and
        // 2s cooperative cleanup window; it must not preempt DACL restoration.
        { cwd: system, windowsHide: true, timeout: 123000, maxBuffer: 16384,
          env: { ...process.env, PSModulePath: join(system, 'WindowsPowerShell', 'v1.0', 'Modules'),
            CODEBUDDY_LABEL_ROOT: root, CODEBUDDY_LABEL_HELPER: helper,
            CODEBUDDY_LABEL_ASSEMBLY: assemblyFile,
            CODEBUDDY_LABEL_RESULT: resultFile,
            CODEBUDDY_LABEL_BUDGET: String(budget), CODEBUDDY_LABEL_CANCEL: cancelFile } });
      signal?.throwIfAborted();
      // Paths must not pass through Windows PowerShell's locale stdout codec.
      const result = JSON.parse(await readFile(resultFile, 'utf8'));
      if (!['complete', 'partial'].includes(result.Status)) throw new Error(
        `Existing-file label preparation ${result.Status}; visited ${result.Visited} objects, labelled ${result.Changed}. The user command was not started.`);
      if (!assembly) this.labelAssembly = await readFile(assemblyFile);
      return result;
    } catch (error) {
      signal?.throwIfAborted();
      if (error.killed) throw new Error('Existing-file label helper exceeded its process deadline; the user command was not started.');
      throw error;
    } finally {
      signal?.removeEventListener('abort', cancel);
      await rm(control, { recursive: true, force: true });
    }
  }

  async confineWorkspace(argv, policy, signal) {
    try {
      return await super.confine(argv, policy, signal);
    } catch (error) {
      if (policy.mode !== 'workspace-write') throw error;
      await this.prepareRootLabel(resolve(policy.workspaceRoot), error, signal);
      // Only the upstream provider may issue the restricted runner argv.
      return super.confine(argv, policy, signal);
    }
  }

  async prepareRootLabel(root, error, signal) {
      if (error.api !== 'SetNamedSecurityInfoW' || error.win32Code !== 5 || root === parse(root).root) throw error;
      signal?.throwIfAborted();
      const system = join(process.env.SystemRoot, 'System32');
      const powershell = join(system, 'WindowsPowerShell', 'v1.0', 'powershell.exe');
      try {
        await run(powershell, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command',
          "$ErrorActionPreference='Stop'; Add-Type -Path $env:CODEBUDDY_LABEL_HELPER; if (![WorkspaceLabelAccess]::Prepare($env:CODEBUDDY_LABEL_ROOT)) { exit 2 }"],
        { cwd: system, windowsHide: true, signal, timeout: 15000,
          env: { ...process.env, PSModulePath: join(system, 'WindowsPowerShell', 'v1.0', 'Modules'),
            CODEBUDDY_LABEL_ROOT: root, CODEBUDDY_LABEL_HELPER: helper } });
      } catch (cause) {
        signal?.throwIfAborted();
        if (cause.code === 2) throw error;
        throw new Error('Could not prepare the Windows workspace for its sandbox label', { cause });
      }
  }
}
