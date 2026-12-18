{ UI owns the wait; the application owns task confirmation and normal shutdown. }
var
  UpdateExitForm: TSetupForm;
  UpdateExitHeading, UpdateExitText: TNewStaticText;
  UpdateExitLinks: TNewLinkLabel;
  UpdateExitHasMain: Boolean;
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

procedure ShowUpdateExitOptions;
begin
  UpdateExitHasMain := GuardMainRunning;
  if GuardMainRunning then begin
    UpdateExitHeading.Caption := 'CodeBuddy 正在运行';
    UpdateExitText.Caption := '退出应用后，安装程序会自动继续。' + #13#10 +
      '如有任务正在运行，CodeBuddy 会先请你确认。';
    UpdateExitLinks.Caption := '<a id="return">返回应用</a>　　<a id="check">重新检测</a>';
  end else begin
    UpdateExitHeading.Caption := '正在检查应用状态';
    UpdateExitText.Caption := '请稍候，确认应用已退出后将自动继续更新。';
    UpdateExitLinks.Caption := '<a id="check">重新检测</a>';
  end;
end;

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
    if UpdateExitHasMain <> GuardMainRunning then ShowUpdateExitOptions;
    if not GuardMainRunning then begin
      UpdateExitButton.Enabled := False;
      UpdateExitText.Caption := Problem;
      Exit;
    end;
    if UpdateExitRequested then begin
      { A dispatched request is not consent: the user may cancel in the app.
        Allow an explicit retry without guessing the app's confirmation state. }
      if UpdateExitTick - UpdateExitStarted >= 2000 then begin
        UpdateExitButton.Enabled := GuardMainRunning;
        UpdateExitButton.Caption := '再次请求退出';
      end;
      if UpdateExitTick - UpdateExitStarted >= 30000 then begin
        UpdateExitHeading.Caption := '仍在等待应用退出';
        UpdateExitText.Caption := '请返回应用确认退出。旧版本可从托盘菜单退出。' + #13#10 +
          '如果已取消退出，可以再次请求。';
      end;
    end else UpdateExitButton.Enabled := True;
  finally
    UpdateExitBusy := False;
  end;
end;

procedure UpdateExitTimerTick(Wnd: HWND; Msg: UINT; Timer: UINT_PTR; Time: DWORD);
begin
  if (UpdateExitForm <> nil) and (not UpdateExitReady) then CheckUpdateExit;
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
    UpdateExitButton.Caption := '等待退出…';
    UpdateExitHeading.Caption := '正在等待 CodeBuddy 退出';
    UpdateExitText.Caption := '如有任务正在运行，请返回应用确认是否退出。' + #13#10 +
      '退出后将自动继续更新。';
  end else begin
    UpdateExitHeading.Caption := '无法请求退出';
    UpdateExitText.Caption := '请保存工作，从系统托盘退出 CodeBuddy。' + #13#10 +
      '退出后将自动继续更新。';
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

procedure UpdateExitLinkClick(Sender: TObject; const Link: String; LinkType: TSysLinkType);
begin
  if Link = 'return' then RevealUpdateApp(Sender)
  else if Link = 'check' then CheckUpdateExit;
end;

function WaitForUpdateExit(const Directory: String): Boolean;
var
  CancelButton: TNewButton;
  Mark: TBitmapImage;
  Divider: TPanel;
  Margin, TextLeft, RowTop: Integer;
begin
  Result := False;
  UpdateExitTarget := Directory;
  UpdateExitRequested := False;
  UpdateExitReady := False;
  UpdateExitBusy := False;
  UpdateExitForm := CreateCustomForm(ScaleX(428), ScaleY(157), False, False);
  try
    UpdateExitForm.Caption := '更新 CodeBuddy';
    UpdateExitForm.Font.Assign(WizardForm.Font);
    { Match the wizard units after font scaling, including high DPI desktops. }
    UpdateExitForm.ClientWidth := ScaleX(428);
    UpdateExitForm.ClientHeight := ScaleY(157);
    UpdateExitForm.Color := clWindow;
    UpdateExitForm.Position := poScreenCenter;
    if WizardForm.Visible then begin
      UpdateExitForm.Position := poDesigned;
      UpdateExitForm.Left := WizardForm.Left + (WizardForm.Width - UpdateExitForm.Width) div 2;
      UpdateExitForm.Top := WizardForm.Top + (WizardForm.Height - UpdateExitForm.Height) div 2;
    end;

    Margin := ScaleX(20);
    Mark := TBitmapImage.Create(UpdateExitForm);
    Mark.Parent := UpdateExitForm;
    if WizardForm.WizardSmallBitmapImage.PngImage.Width > 0 then
      Mark.PngImage.Assign(WizardForm.WizardSmallBitmapImage.PngImage)
    else
      Mark.Bitmap.Assign(WizardForm.WizardSmallBitmapImage.Bitmap);
    Mark.Stretch := True;
    Mark.BackColor := clWindow;
    Mark.SetBounds(Margin, ScaleY(21), ScaleX(36), ScaleX(36));
    TextLeft := Mark.Left + Mark.Width + ScaleX(14);

    UpdateExitHeading := TNewStaticText.Create(UpdateExitForm);
    UpdateExitHeading.Parent := UpdateExitForm;
    UpdateExitHeading.Font.Size := 12;
    UpdateExitHeading.Font.Style := [fsBold];
    UpdateExitHeading.Font.Color := clWindowText;
    UpdateExitHeading.SetBounds(TextLeft, ScaleY(19), UpdateExitForm.ClientWidth - TextLeft - Margin, ScaleY(24));
    UpdateExitText := TNewStaticText.Create(UpdateExitForm);
    UpdateExitText.Parent := UpdateExitForm;
    UpdateExitText.AutoSize := False;
    UpdateExitText.WordWrap := True;
    if not HighContrastActive then UpdateExitText.Font.Color := $00645447;
    UpdateExitText.SetBounds(TextLeft, ScaleY(48), UpdateExitForm.ClientWidth - TextLeft - Margin, ScaleY(51));

    RowTop := UpdateExitForm.ClientHeight - ScaleY(55);
    Divider := TPanel.Create(UpdateExitForm);
    Divider.Parent := UpdateExitForm;
    Divider.BevelOuter := bvNone;
    Divider.ParentBackground := False;
    Divider.Caption := '';
    Divider.Color := clBtnShadow;
    if not HighContrastActive then Divider.Color := $00EBE7E4;
    Divider.SetBounds(0, RowTop, UpdateExitForm.ClientWidth, 1);

    UpdateExitLinks := TNewLinkLabel.Create(UpdateExitForm);
    UpdateExitLinks.Parent := UpdateExitForm;
    UpdateExitLinks.AutoSize := False;
    UpdateExitLinks.UseVisualStyle := HighContrastActive;
    UpdateExitLinks.OnLinkClick := @UpdateExitLinkClick;
    UpdateExitLinks.TabStop := True;
    UpdateExitLinks.SetBounds(Margin, RowTop + ScaleY(19), ScaleX(163), ScaleY(23));

    UpdateExitButton := TNewButton.Create(UpdateExitForm);
    UpdateExitButton.Parent := UpdateExitForm;
    UpdateExitButton.SetBounds(UpdateExitForm.ClientWidth - Margin - ScaleX(112),
      RowTop + ScaleY(13), ScaleX(112), ScaleY(29));
    UpdateExitButton.Caption := '退出并更新';
    UpdateExitButton.OnClick := @RequestUpdateExit;
    CancelButton := TNewButton.Create(UpdateExitForm);
    CancelButton.Parent := UpdateExitForm;
    CancelButton.SetBounds(UpdateExitButton.Left - ScaleX(90), UpdateExitButton.Top,
      ScaleX(82), UpdateExitButton.Height);
    CancelButton.Caption := '暂不更新';
    CancelButton.ModalResult := mrCancel;
    CancelButton.Cancel := True;
    CancelButton.Default := True;
    UpdateExitForm.ActiveControl := CancelButton;
    UpdateExitButton.Enabled := GuardMainRunning;
    ShowUpdateExitOptions;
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
