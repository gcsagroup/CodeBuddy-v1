const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { resolveCompiler } = require('./windows-wizard-installer.cjs');

test('interactive scope launcher exits after success or retry and releases the download', { timeout: 45000 }, async t => {
  if (process.platform !== 'win32') return t.skip('Native Windows installer');
  const repo = path.resolve(__dirname, '..');
  const tools = resolveCompiler();
  fs.mkdirSync(path.join(repo, 'target'), { recursive: true });
  const root = fs.mkdtempSync(path.join(repo, 'target/installer-exit-'));
  const source = path.join(root, 'Child.cs');
  const childExe = path.join(root, 'Child.exe');
  // A successful child must not install software or touch real uninstall keys.
  fs.writeFileSync(source, `class Child { static int Main(string[] args) {
    var marker = @"${path.join(root, 'failed-once').replaceAll('"', '""')}";
    if (System.Array.Exists(args, arg => arg == "/FAILONCE") && !System.IO.File.Exists(marker)) {
      System.IO.File.WriteAllText(marker, "fixture failure"); return 7;
    }
    return 0;
  } }`);
  const compileChild = spawnSync(path.join(process.env.WINDIR, 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'),
    ['/nologo', '/target:winexe', '/out:' + childExe, source], { encoding: 'utf8', windowsHide: true });
  assert.equal(compileChild.status, 0, compileChild.stdout + compileChild.stderr);
  const scope = path.join(repo, 'scripts/installer/scope-page.iss');
  const script = fs.readFileSync(path.join(repo, 'scripts/installer/scope-launcher.iss'), 'utf8')
    .replace('#include "scope-page.iss"', '#include "' + scope + '"')
    .replace('  UpdateScopeShield(CurPageID);', `  UpdateScopeShield(CurPageID);
  Log('Exit regression page: ' + IntToStr(CurPageID));
  if CurPageID = ScopePage.ID then begin
    Personal.Checked := True;
    PostMessage(WizardForm.NextButton.Handle, 245, 0, 0);
  end;`)
    .replace('    Result := HandoffComplete;', `    if not HandoffComplete then begin
      if not WizardForm.Visible then RaiseException('Failed child must restore the selector');
      if Pos('安装未完成', StatusText.Caption) = 0 then RaiseException('Missing retry feedback');
      PostMessage(WizardForm.NextButton.Handle, 245, 0, 0);
    end;
    Result := HandoffComplete;`);
  const fixture = path.join(root, 'launcher.iss');
  fs.writeFileSync(fixture, script);
  const compiled = spawnSync(tools.compiler, ['/Q', '/DInnerSetup=' + childExe, '/DOutputDir=' + root,
    '/DProductIcon=' + path.join(repo, 'ui/desktop/src/images/icon.ico'),
    '/DProductImage=' + path.join(repo, 'ui/desktop/src/images/icon-512.png'),
    '/DChineseMessages=' + tools.chineseMessages, '/DProductUninstallId=CodeBuddyExitFixture-' + path.basename(root),
    '/DAppVersion=1.0', fixture], { encoding: 'utf8', windowsHide: true, timeout: 30000 });
  assert.equal(compiled.status, 0, compiled.stdout + compiled.stderr);
  const exe = path.join(root, 'CodeBuddy-Setup.exe');
  for (const retry of [false, true]) {
    const log = path.join(root, retry ? 'retry.log' : 'exit.log');
    const running = spawn(exe, ['/LOG=' + log, '/NORESTART', ...(retry ? ['/FAILONCE'] : [])], { windowsHide: true, stdio: 'ignore' });
    let timer;
    const outcome = await Promise.race([
      new Promise(resolve => { running.once('exit', code => resolve({ code })); running.once('error', error => resolve({ error })); }),
      new Promise(resolve => { timer = setTimeout(() => resolve({ timeout: true }), 10000); }),
    ]);
    clearTimeout(timer);
    if (outcome.timeout) {
      // The PID came from this fixture, never from a process-name search.
      spawnSync('taskkill.exe', ['/PID', String(running.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    }
    const detail = fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : 'No setup log';
    console.log('Installer exit evidence: ' + root);
    assert.equal(outcome.timeout, undefined, detail);
    assert.equal(outcome.error, undefined);
    assert.equal(outcome.code, 0, detail);
    assert.match(detail, /Installation result: 0/);
    if (retry) assert.match(detail, /Installation result: 7/);
    assert.match(detail, /Log closed/);
    // Renaming the download also verifies the loader released its executable.
    const released = path.join(root, 'released.exe');
    fs.renameSync(exe, released);
    fs.renameSync(released, exe);
  }
});
