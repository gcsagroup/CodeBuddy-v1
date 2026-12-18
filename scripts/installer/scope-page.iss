#include "wizard-layout.iss"

var
  ScopePage: TWizardPage;
  Machine, Personal: TNewRadioButton;
  StatusText: TNewStaticText;
  PreviousMachine, PreviousUser, SetupTitle: String;
  FixedScope, HandoffComplete, MachineRequested, EnginePrepared: Boolean;
  PrepareTimer: UINT_PTR;

function SetPrepareTimer(Wnd: HWND; Id: UINT_PTR; Delay: UINT; Callback: LongWord): UINT_PTR;
  external 'SetTimer@user32.dll stdcall';
function KillPrepareTimer(Wnd: HWND; Id: UINT_PTR): Boolean;
  external 'KillTimer@user32.dll stdcall';
function FindSetupWizard(ClassName, Caption: String): HWND;
  external 'FindWindowW@user32.dll stdcall';
function SetupWindowVisible(Wnd: HWND): Boolean;
  external 'IsWindowVisible@user32.dll stdcall';
function ShowSetupWindow(Wnd: HWND; Command: Integer): Boolean;
  external 'ShowWindow@user32.dll stdcall';

procedure StopPrepareTimer;
begin
  if PrepareTimer <> 0 then begin
    KillPrepareTimer(0, PrepareTimer);
    PrepareTimer := 0;
  end;
end;

procedure UpdateScopeShield(PageID: Integer);
begin
  SendMessage(WizardForm.NextButton.Handle, $160C, 0,
    Ord((PageID = ScopePage.ID) and Machine.Checked and not IsAdmin));
end;

procedure ScopeChanged(Sender: TObject);
var Existing: String;
begin
  if Machine.Checked then Existing := PreviousMachine else Existing := PreviousUser;
  if Existing <> '' then StatusText.Caption := '将覆盖升级已有版本，无需先卸载。'
  else if Machine.Checked then StatusText.Caption := '为所有用户安装需要管理员权限。'
  else StatusText.Caption := '只有当前 Windows 用户可以使用此安装。';
  UpdateScopeShield(WizardForm.CurPageID);
end;

function AddChoice(Y: Integer; const Caption: String): TNewRadioButton;
begin
  Result := TNewRadioButton.Create(WizardForm);
  Result.Parent := ScopePage.Surface;
  Result.SetBounds(ScaleX(12), ScaleY(Y), ScopePage.SurfaceWidth - ScaleX(16), ScaleY(24));
  Result.Caption := Caption;
end;

procedure AddPreviousInstallation(Y: Integer; const Directory: String);
var Info: TNewStaticText;
begin
  Info := TNewStaticText.Create(WizardForm);
  Info.Parent := ScopePage.Surface;
  Info.AutoSize := False;
  Info.WordWrap := True;
  Info.SetBounds(ScaleX(30), ScaleY(Y), ScopePage.SurfaceWidth - ScaleX(36), ScaleY(44));
  Info.Font.Color := $006B6763;
  if Directory <> '' then Info.Caption := '已安装：' + Directory
  else Info.Caption := '尚未安装';
  Info.Hint := Info.Caption;
  Info.ShowHint := True;
end;

procedure InitializeScopePage;
var
  I: Integer;
  Key: String;
  Intro: TNewStaticText;
begin
  FixedScope := WizardSilent;
  for I := 1 to ParamCount do
    if CompareText(ParamStr(I), '/ALLUSERS') = 0 then begin FixedScope := True; MachineRequested := True; end
    else if CompareText(ParamStr(I), '/CURRENTUSER') = 0 then begin FixedScope := True; MachineRequested := False; end;
  Key := 'Software\Microsoft\Windows\CurrentVersion\Uninstall\' + '{#ProductUninstallId}' + '_is1';
  RegQueryStringValue(HKCU64, Key, 'Inno Setup: App Path', PreviousUser);
  RegQueryStringValue(HKLM64, Key, 'Inno Setup: App Path', PreviousMachine);
  ScopePage := CreateCustomPage(wpWelcome, '安装选项', '为哪位用户安装 CodeBuddy？');
  InitializeWizardLayout;
  WizardForm.InnerPage.Color := clBtnFace;
  ScopePage.Surface.Color := clBtnFace;
  WizardForm.MainPanel.Color := clWhite;
  Intro := TNewStaticText.Create(WizardForm);
  Intro.Parent := ScopePage.Surface;
  Intro.Caption := '覆盖升级请选择原来的安装范围。现有用户数据会保留。';
  Machine := AddChoice(32, '为此电脑上的所有用户安装');
  AddPreviousInstallation(58, PreviousMachine);
  Personal := AddChoice(110, '仅为我安装（' + GetUserNameString + '）');
  AddPreviousInstallation(136, PreviousUser);
  StatusText := TNewStaticText.Create(WizardForm);
  StatusText.Parent := ScopePage.Surface;
  StatusText.AutoSize := False;
  StatusText.WordWrap := True;
  StatusText.SetBounds(0, ScopePage.SurfaceHeight - ScaleY(56), ScopePage.SurfaceWidth, ScaleY(56));
  WizardForm.BeveledLabel.Caption := 'CodeBuddy {#AppVersion}';
  WizardForm.BeveledLabel.Visible := True;
  Personal.OnClick := @ScopeChanged;
  Machine.OnClick := @ScopeChanged;
  if not FixedScope then MachineRequested := (PreviousUser = '') and (PreviousMachine <> '');
  if MachineRequested then Machine.Checked := True else Personal.Checked := True;
  ScopeChanged(nil);
end;

function ShouldSkipPage(PageID: Integer): Boolean;
begin
  Result := (PageID = ScopePage.ID) and FixedScope;
end;

procedure CheckDirectoryWizard(Wnd: HWND; Msg: UINT; Id: UINT_PTR; Time: DWORD);
var Child: HWND;
begin
  Child := FindSetupWizard('TWizardForm', SetupTitle);
  if (Child = 0) or (Child = WizardForm.Handle) or not SetupWindowVisible(Child) then Exit;
  StopPrepareTimer;
  { Keep Inno's form logically visible so its normal finish path still skips
    wpReady. Only hide the native window once the next wizard is visible. }
  ShowSetupWindow(WizardForm.Handle, SW_HIDE);
end;

#ifdef BundledData
procedure PrepareApplicationData(Wnd: HWND; Msg: UINT; Id: UINT_PTR; Time: DWORD);
var Temp: String;
begin
  StopPrepareTimer;
  Temp := AddBackslash(ExpandConstant('{tmp}'));
  try
    ExtractTemporaryFile('application.part');
    if not RenameFile(Temp + 'application.part', Temp + 'CodeBuddy-Install-1.bin') then
      RaiseException('无法完成安装文件的准备。');
    Log('Application data ready');
  except
    Log('Application data preparation failed: ' + GetExceptionMessage);
    SaveStringToFile(Temp + 'prepare.failed', '1', False);
  end;
  if not FixedScope then
    PrepareTimer := SetPrepareTimer(0, 0, 35, CreateCallback(@CheckDirectoryWizard));
end;
#endif

function RunInstaller: Integer;
var
  ExitCode: Integer;
  I: Integer;
  Params, Arg, Upper: String;
begin
  { The native loader requests UAC and retains the original user for postinstall launch. }
  if Machine.Checked then Params := '/ALLUSERS' else Params := '/CURRENTUSER';
  for I := 1 to ParamCount do begin
    Arg := ParamStr(I);
    Upper := Uppercase(Arg);
    { Internal loader handles and offsets belong only to the original invocation. }
    if (Upper = '/ALLUSERS') or (Upper = '/CURRENTUSER') then Continue;
    if Pos('/LOG=', Upper) = 1 then Arg := Arg + '.install.log';
    if (Copy(Upper, 1, 3) <> '/SL') and (Copy(Upper, 1, 6) <> '/SPAWN') and
       (Pos('/NOTIFYWND=', Upper) <> 1) and (Pos('/DEBUGWND=', Upper) <> 1) then
      Params := Params + ' ' + AddQuotes(Arg);
  end;
  StopPrepareTimer;
  SetupTitle := WizardForm.Caption;
  if not FixedScope then
  begin
    Params := Params + ' /WIZARDX=' + IntToStr(WizardForm.Left) + ' /WIZARDY=' + IntToStr(WizardForm.Top);
    WizardForm.Caption := 'CodeBuddy 安装选项';
  end;
  StatusText.Caption := '正在打开安装目录设置…';
  WizardForm.NextButton.Enabled := False;
  WizardForm.Enabled := False;
  WizardForm.Repaint;
  try
    if not EnginePrepared then begin
      ExtractTemporaryFile('CodeBuddy-Install.exe');
      EnginePrepared := True;
    end;
    if FixedScope then WizardForm.Hide;
#ifdef BundledData
    { Exec pumps timer messages while the native child owns UAC. }
    if not FileExists(ExpandConstant('{tmp}\CodeBuddy-Install-1.bin')) then begin
      DeleteFile(ExpandConstant('{tmp}\prepare.failed'));
      PrepareTimer := SetPrepareTimer(0, 0, 50, CreateCallback(@PrepareApplicationData));
      if PrepareTimer = 0 then RaiseException('无法开始准备安装文件。');
    end;
#endif
    if (PrepareTimer = 0) and not FixedScope then
      PrepareTimer := SetPrepareTimer(0, 0, 35, CreateCallback(@CheckDirectoryWizard));
    Log('Starting installation: ' + Copy(Params, 1, Pos(' ', Params + ' ') - 1));
    if Exec(ExpandConstant('{tmp}\CodeBuddy-Install.exe'), Params, ExpandConstant('{src}'),
      SW_SHOWNORMAL, ewWaitUntilTerminated, ExitCode) then begin
      Result := ExitCode;
      if Result <> 0 then
        StatusText.Caption := '安装未完成，可重试或更改安装范围。（退出码 ' + IntToStr(Result) + '）';
    end else begin
      Result := ExitCode;
      StatusText.Caption := '无法打开安装程序：' + SysErrorMessage(ExitCode);
    end;
  except
    Result := 1;
    StatusText.Caption := '无法准备安装程序：' + GetExceptionMessage;
  end;
  StopPrepareTimer;
  WizardForm.Enabled := True;
  Log('Installation result: ' + IntToStr(Result) + ' ' + StatusText.Caption);
  if not FixedScope and (Result <> 0) then begin
    WizardForm.Caption := SetupTitle;
    ShowSetupWindow(WizardForm.Handle, SW_SHOWNORMAL);
  end;
  WizardForm.NextButton.Enabled := True;
end;
procedure CancelButtonClick(CurPageID: Integer; var Cancel, Confirm: Boolean);
begin
  if HandoffComplete then begin Cancel := True; Confirm := False; end;
end;

procedure DeinitializeSetup;
begin
  StopPrepareTimer;
end;
