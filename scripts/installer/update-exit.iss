{ UI owns the wait; the application owns task confirmation and normal shutdown. }
var
  UpdateExitForm: TSetupForm;
  UpdateExitText: TNewStaticText;
  UpdateExitButton: TNewButton;
  UpdateExitTarget: String;
  UpdateExitTimer: UINT_PTR;
  UpdateExitBusy, UpdateExitRequested, UpdateExitReady: Boolean;
  UpdateExitStarted: Int64;

function UpdateExitTick: Int64;
  external 'GetTickCount64@kernel32.dll stdcall';
function SetUpdateExitTimer(Wnd: HWND; Event: UINT_PTR; Elapse: UINT; Callback: LongWord): UINT_PTR;
  external 'SetTimer@user32.dll stdcall';
function KillUpdateExitTimer(Wnd: HWND; Event: UINT_PTR): Boolean;
  external 'KillTimer@user32.dll stdcall';

procedure CheckUpdateExit;
var Problem: String;
begin
  if UpdateExitBusy or UpdateExitReady then Exit;
  UpdateExitBusy := True;
  try
    Problem := RunningCodeBuddyMessageForDirectory(UpdateExitTarget);
    if Problem = '' then begin
      UpdateExitReady := True;
      UpdateExitButton.OnClick := nil;
      UpdateExitButton.Enabled := True;
      UpdateExitButton.ModalResult := mrOk;
      PostMessage(UpdateExitButton.Handle, $00F5, 0, 0);
      Exit;
    end;
    if UpdateExitRequested then begin
      { A dispatched request is not consent: the user may cancel in the app.
        Allow an explicit retry without guessing the app's confirmation state. }
      if UpdateExitTick - UpdateExitStarted >= 2000 then begin
        UpdateExitButton.Enabled := GuardMainRunning;
        UpdateExitButton.Caption := '再次请求退出';
      end;
      if UpdateExitTick - UpdateExitStarted >= 30000 then
        UpdateExitText.Caption := '应用尚未退出。如果应用显示任务确认，请先处理该提示；旧版本可能需要从托盘菜单手动退出。' + #13#10#13#10 +
          '如果刚才取消了退出，可点击“再次请求退出”。也可以暂不更新；不会强制结束任务。';
    end else begin
      UpdateExitButton.Enabled := GuardMainRunning;
      if not GuardMainRunning then
        UpdateExitText.Caption := Problem + #13#10#13#10 + '主窗口已退出或无法定位，仅剩后台进程时请等待清理完成。此窗口会自动重新检测。';
    end;
  finally
    UpdateExitBusy := False;
  end;
end;

procedure UpdateExitTimerTick(Wnd: HWND; Msg: UINT; Timer: UINT_PTR; Time: DWORD);
begin
  if (UpdateExitForm <> nil) and (not UpdateExitReady) then CheckUpdateExit;
end;

procedure RetryUpdateExit(Sender: TObject);
begin
  CheckUpdateExit;
end;

procedure RequestUpdateExit(Sender: TObject);
var Code: Integer; Started: Boolean;
begin
  CheckUpdateExit;
  if UpdateExitReady or not GuardMainRunning then Exit;
  UpdateExitButton.Enabled := False;
  Started := False;
  try
    Started := ExecAsOriginalUser(AddBackslash(UpdateExitTarget) + 'CodeBuddy.exe',
      '--codebuddy-exit-for-update', UpdateExitTarget, SW_SHOWNORMAL, ewNoWait, Code);
  except
    Log(GetExceptionMessage);
  end;
  if Started then begin
    UpdateExitRequested := True;
    UpdateExitStarted := UpdateExitTick;
    UpdateExitText.Caption := '正在等待 CodeBuddy 退出…' + #13#10#13#10 +
      '如有任务正在执行，请在 CodeBuddy 中确认是否退出。取消后可再次请求退出；应用正常收尾后将自动继续安装。';
  end else begin
    UpdateExitText.Caption := '无法请求应用退出。请保存工作，从 CodeBuddy 托盘菜单退出后重新检测；不会强制结束任务。';
    UpdateExitButton.Enabled := True;
  end;
end;

procedure RevealUpdateApp(Sender: TObject);
var Code: Integer;
begin
  CheckUpdateExit;
  if UpdateExitReady or not GuardMainRunning then Exit;
  try
    if not ExecAsOriginalUser(AddBackslash(UpdateExitTarget) + 'CodeBuddy.exe',
      '', UpdateExitTarget, SW_SHOWNORMAL, ewNoWait, Code) then
      UpdateExitText.Caption := '无法打开 CodeBuddy 窗口，请从任务栏或托盘查看应用。';
  except
    Log(GetExceptionMessage);
    UpdateExitText.Caption := '无法打开 CodeBuddy 窗口，请从任务栏或托盘查看应用。';
  end;
end;

function WaitForUpdateExit(const Directory: String): Boolean;
var RetryButton, CancelButton, ReturnButton: TNewButton; Heading: TNewStaticText;
begin
  Result := False;
  UpdateExitTarget := Directory;
  UpdateExitRequested := False;
  UpdateExitReady := False;
  UpdateExitBusy := False;
  UpdateExitForm := CreateCustomForm(540, 290, False, False);
  try
    UpdateExitForm.Caption := '更新 CodeBuddy';
    UpdateExitForm.Position := poScreenCenter;
    UpdateExitForm.Font.Assign(WizardForm.Font);
    Heading := TNewStaticText.Create(UpdateExitForm);
    Heading.Parent := UpdateExitForm;
    Heading.SetBounds(ScaleX(24), ScaleY(22), ScaleX(492), ScaleY(28));
    Heading.Font.Style := [fsBold];
    Heading.Caption := '更新前需要退出 CodeBuddy';
    UpdateExitText := TNewStaticText.Create(UpdateExitForm);
    UpdateExitText.Parent := UpdateExitForm;
    UpdateExitText.SetBounds(ScaleX(24), ScaleY(62), ScaleX(492), ScaleY(120));
    UpdateExitText.AutoSize := False;
    UpdateExitText.WordWrap := True;
    UpdateExitText.Caption := 'CodeBuddy 正在运行。请选择正常退出后继续更新，或暂不更新。' + #13#10#13#10 +
      '如有任务正在执行，应用会请你确认；安装程序不会强制结束进程。手动退出后也会自动继续。';
    UpdateExitButton := TNewButton.Create(UpdateExitForm);
    UpdateExitButton.Parent := UpdateExitForm;
    UpdateExitButton.SetBounds(ScaleX(24), ScaleY(235), ScaleX(184), ScaleY(32));
    UpdateExitButton.Caption := '退出并继续更新';
    UpdateExitButton.OnClick := @RequestUpdateExit;
    RetryButton := TNewButton.Create(UpdateExitForm);
    RetryButton.Parent := UpdateExitForm;
    RetryButton.SetBounds(ScaleX(220), ScaleY(235), ScaleX(136), ScaleY(32));
    RetryButton.Caption := '重新检测';
    RetryButton.OnClick := @RetryUpdateExit;
    CancelButton := TNewButton.Create(UpdateExitForm);
    CancelButton.Parent := UpdateExitForm;
    CancelButton.SetBounds(ScaleX(368), ScaleY(235), ScaleX(148), ScaleY(32));
    CancelButton.Caption := '暂不更新';
    CancelButton.ModalResult := mrCancel;
    CancelButton.Cancel := True;
    CancelButton.Default := True;
    UpdateExitForm.ActiveControl := CancelButton;
    UpdateExitButton.Enabled := GuardMainRunning;
    ReturnButton := TNewButton.Create(UpdateExitForm);
    ReturnButton.Parent := UpdateExitForm;
    ReturnButton.SetBounds(ScaleX(24), ScaleY(188), ScaleX(160), ScaleY(30));
    ReturnButton.Caption := '返回 CodeBuddy';
    ReturnButton.OnClick := @RevealUpdateApp;
    UpdateExitTimer := SetUpdateExitTimer(0, 0, 2000, CreateCallback(@UpdateExitTimerTick));
    { If a timer cannot be created, manual recheck remains available. }
    Result := UpdateExitForm.ShowModal = mrOk;
  finally
    if UpdateExitTimer <> 0 then KillUpdateExitTimer(0, UpdateExitTimer);
    UpdateExitTimer := 0;
    UpdateExitForm.Free;
    UpdateExitForm := nil;
  end;
end;
