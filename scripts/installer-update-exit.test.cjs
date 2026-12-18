const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { resolveCompiler } = require('./windows-wizard-installer.cjs');

test('native update dialog scopes detection, requests graceful exit, retries and cancels without killing', { timeout: 90000 }, async t => {
  if (process.platform !== 'win32') return t.skip('Windows installer integration');
  const tools = resolveCompiler();
  const root = fs.mkdtempSync(path.resolve(__dirname, '../target/update-exit-'));
  const target = path.join(root, 'installed');
  const other = path.join(root, 'other');
  fs.mkdirSync(target); fs.mkdirSync(other);
  const compile = (name, source) => {
    const file = path.join(root, name + '.iss');
    fs.writeFileSync(file, source);
    const result = spawnSync(tools.compiler, ['/Q', file], { windowsHide: true, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stdout + result.stderr);
  };
  const setup = name => `[Setup]
AppName=CodeBuddy Update Test
AppVersion=1
CreateAppDir=no
Uninstallable=no
PrivilegesRequired=lowest
OutputDir=${root}
OutputBaseFilename=${name}
SetupLogging=yes
[Languages]
Name: "zhCN"; MessagesFile: "${tools.chineseMessages}"
[Code]
`;
  // A real executable implementing only the exit handoff, with no user data.
  compile('CodeBuddy', setup('CodeBuddy') + `
function InitializeSetup: Boolean;
var Root: String; I: Integer; Requested: Boolean;
begin
  Root := ExtractFileDir(ExpandConstant('{srcexe}'));
  Requested := False;
  for I := 1 to ParamCount do
    if ParamStr(I) = '--codebuddy-exit-for-update' then Requested := True;
  if Requested then begin
    SaveStringToFile(Root + '\\requested', 'yes', False);
    if not FileExists(Root + '\\legacy') then SaveStringToFile(Root + '\\stop', 'yes', False);
  end else begin
    SaveStringToFile(Root + '\\ready', 'yes', False);
    for I := 1 to 3000 do begin
      if FileExists(Root + '\\stop') then Break;
      Sleep(20);
    end;
  end;
  Result := False;
end;
`);
  for (const directory of [target, other]) fs.copyFileSync(path.join(root, 'CodeBuddy.exe'), path.join(directory, 'CodeBuddy.exe'));
  fs.copyFileSync(path.join(root, 'CodeBuddy.exe'), path.join(target, 'worker.exe'));
  compile('driver', setup('driver') + `
#include "${path.join(__dirname, 'installer/process-guard.iss')}"
#include "${path.join(__dirname, 'installer/update-exit.iss')}"
var DriverTimer: UINT_PTR; Stage: Integer; Mode: String; Accepted: Boolean;
procedure Require(Condition: Boolean; const Message: String);
begin if not Condition then RaiseException(Message); end;
procedure Drive(Wnd: HWND; Msg: UINT; Timer: UINT_PTR; Time: DWORD);
begin
  if UpdateExitForm = nil then Exit;
  Stage := Stage + 1;
  if Stage = 1 then begin
    Require(UpdateExitButton.Enabled = (Mode <> 'worker'), 'Exit button reflects actual main process');
    Require(UpdateExitForm.ClientWidth < ScaleX(480), 'Prompt must fit inside the directory wizard');
    Require(UpdateExitText.Top + UpdateExitText.Height < UpdateExitButton.Top, 'Message clears the action row');
    Require(UpdateExitLinks.Left + UpdateExitLinks.Width < UpdateExitButton.Left, 'Links clear the update action');
    Require(Pos('重新检测', UpdateExitLinks.Caption) > 0, 'Manual recheck is available without a timer');
    Require((Pos('返回应用', UpdateExitLinks.Caption) > 0) = (Mode <> 'worker'), 'Reveal only while the main process exists');
    Require(UpdateExitForm.ActiveControl <> UpdateExitButton, 'Opening the prompt must not default to quitting');
    if (Mode = 'request') or (Mode = 'legacy') or (Mode = 'retry') then
      PostMessage(UpdateExitButton.Handle, $00F5, 0, 0);
    if (Mode = 'manual') or (Mode = 'worker') then
      SaveStringToFile('${target}\\stop', 'yes', False);
    if Mode = 'cancel' then PostMessage(UpdateExitForm.Handle, $0010, 0, 0);
  end;
  if (Stage = 6) and (Mode = 'retry') then begin
    CheckUpdateExit;
    Require(UpdateExitRequested and not UpdateExitReady, 'First request did not close the application');
    Require(UpdateExitButton.Enabled, 'User can retry after declining to exit');
    DeleteFile('${target}\\legacy');
    PostMessage(UpdateExitButton.Handle, $00F5, 0, 0);
  end;
  if (Stage = 4) and (Mode = 'legacy') then begin
    Require(UpdateExitRequested, 'Exit request dispatched');
    UpdateExitStarted := UpdateExitTick - 31000;
    CheckUpdateExit;
    Require(not UpdateExitReady, 'Legacy process was not force closed');
    Require(Pos('旧版本', UpdateExitText.Caption) > 0, 'Timeout explains manual exit');
    PostMessage(UpdateExitForm.Handle, $0010, 0, 0);
  end;
  if Stage > 20 then begin
    PostMessage(UpdateExitForm.Handle, $0010, 0, 0);
  end;
end;
procedure InitializeWizard;
begin
  Mode := ExpandConstant('{param:MODE|request}');
  if Mode = 'other' then begin
    Require(RunningCodeBuddyMessageForDirectory('${target}') = '', 'Other installation must not block');
  end else begin
    Require(RunningCodeBuddyMessageForDirectory('${target}') <> '', 'Target process detected');
    if Mode <> 'interactive' then
      DriverTimer := SetUpdateExitTimer(0, 0, 500, CreateCallback(@Drive));
    try
      Accepted := WaitForUpdateExit('${target}');
    finally
      KillUpdateExitTimer(0, DriverTimer);
    end;
    if Mode <> 'interactive' then
      Require(Accepted = ((Mode = 'request') or (Mode = 'retry') or (Mode = 'manual') or (Mode = 'worker')), 'Dialog result');
    if Accepted then Require(RunningCodeBuddyMessageForDirectory('${target}') = '', 'All target processes exited');
  end;
  SaveStringToFile('${root}\\' + Mode + '.passed', 'yes', False);
  PostMessage(WizardForm.Handle, $0010, 0, 0);
end;
`);
  const wait = async condition => {
    for (let i = 0; i < 200; i++) {
      if (condition()) return;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    assert.fail('Fixture process did not become ready or exit');
  };
  for (const mode of ['cancel', 'request', 'retry', 'manual', 'legacy', 'worker', 'other']) {
    await t.test(mode, async () => {
      const directory = mode === 'other' ? other : target;
      for (const file of ['stop', 'ready', 'requested', 'legacy']) fs.rmSync(path.join(directory, file), { force: true });
      if (mode === 'legacy' || mode === 'retry') fs.writeFileSync(path.join(directory, 'legacy'), 'yes');
      const child = spawn(path.join(directory, mode === 'worker' ? 'worker.exe' : 'CodeBuddy.exe'), [], { windowsHide: true, stdio: 'ignore' });
      try {
        await wait(() => fs.existsSync(path.join(directory, 'ready')));
        const result = spawnSync(path.join(root, 'driver.exe'), ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/MODE=' + mode, '/LOG=' + path.join(root, mode + '.log')], { windowsHide: true, encoding: 'utf8', timeout: 20000 });
        assert.equal(result.error, undefined);
        assert.ok(fs.existsSync(path.join(root, mode + '.passed')), result.stderr + fs.readFileSync(path.join(root, mode + '.log'), 'utf8'));
        if (mode === 'cancel' || mode === 'legacy' || mode === 'other') {
          assert.doesNotThrow(() => process.kill(child.pid, 0), 'Unconsenting/unrelated process survives');
        }
        if (mode === 'request' || mode === 'retry' || mode === 'legacy') assert.ok(fs.existsSync(path.join(directory, 'requested')));
      } finally {
        fs.writeFileSync(path.join(directory, 'stop'), 'yes');
        await wait(() => child.exitCode !== null);
      }
    });
  }
  console.log('Native update-exit evidence: ' + root);
});
