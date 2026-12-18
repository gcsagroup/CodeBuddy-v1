{ The worker verifies only files in both the old installation index and the
  new package. Until a successful exit, no file is eligible for reuse. }
type
  TUpgradeAttributes = record
    Flags, CreatedLow, CreatedHigh, AccessLow, AccessHigh: Integer;
    WrittenLow, WrittenHigh, SizeHigh, SizeLow: Integer;
  end;
var
  ReuseRoot: String;
  ExpectedFiles, VerifiedFiles: TStringList;
  CheckedFiles, ReusedFiles, LastUpgradePercent: Integer;
  CopyingPayload, VerifyingUpgrade, VerificationError: Boolean;
  UpgradeBar: TNewProgressBar;
  UpgradePercent, UpgradeDetail: TNewStaticText;

function ReadUpgradeAttributes(FileName: String; Level: Integer; var Info: TUpgradeAttributes): Boolean;
  external 'GetFileAttributesExW@kernel32.dll stdcall';

procedure ShowUpgradeProgress(Percent: Integer; const Detail: String);
begin
  if LastUpgradePercent <> Percent then begin
    LastUpgradePercent := Percent;
    UpgradeBar.Position := Percent;
    UpgradePercent.Caption := IntToStr(Percent) + '%';
  end;
  UpgradeDetail.Caption := Detail;
end;

function EnableUpgradeWindow(Window: HWND; Enable: Boolean): Boolean;
  external 'EnableWindow@user32.dll stdcall';

procedure ReceiveVerification(const Line: String; Error, FirstLine: Boolean);
var I: Integer;
begin
  if Error then begin VerificationError := True; Exit; end;
  { ExecAndLogOutput normally disables all windows. During ssInstall
    navigation is locked and Inno owns cancellation and rollback. Restore
    only the interactive install window, never the hidden scope launcher. }
  if FirstLine and not WizardSilent and (WizardForm.CurPageID = wpInstalling) then
    EnableUpgradeWindow(WizardForm.Handle, True);
  I := StrToIntDef(Line, -1);
  if (I < 0) or (I > ExpectedFiles.Count) then begin VerificationError := True; Exit; end;
  ShowUpgradeProgress(Trunc(75.0 * I / ExpectedFiles.Count),
    '正在核对已有文件    ' + IntToStr(I) + ' / ' + IntToStr(ExpectedFiles.Count));
end;

procedure BeginVerifiedUpgrade(const PreviousDirectory: String; PercentLabel, DetailLabel: TNewStaticText);
var Root, Temp: String; Code: Integer; Success: Boolean;
begin
  Root := AddBackslash(ExpandConstant('{app}'));
  if (PreviousDirectory = '') or
     (CompareText(AddBackslash(PreviousDirectory), Root) <> 0) or
     not FileExists(Root + 'unins000.dat') or not FileExists(Root + 'unins000.exe') or
     not FileExists(Root + 'resources\installed-files.txt') then Exit;
  Temp := AddBackslash(ExpandConstant('{tmp}'));
  try
    ExtractTemporaryFile('package-sha256.txt');
    ExtractTemporaryFile('VerifyUpgrade.exe');
    ExpectedFiles := TStringList.Create;
    ExpectedFiles.LoadFromFile(Temp + 'package-sha256.txt');
    if ExpectedFiles.Count = 0 then Exit;
    VerifiedFiles := TStringList.Create;
    UpgradeBar := TNewProgressBar.Create(WizardForm);
    UpgradeBar.Parent := WizardForm.InstallingPage;
    UpgradeBar.SetBounds(WizardForm.ProgressGauge.Left, WizardForm.ProgressGauge.Top,
      WizardForm.ProgressGauge.Width, WizardForm.ProgressGauge.Height);
    UpgradeBar.Max := 100;
    UpgradePercent := PercentLabel;
    UpgradeDetail := DetailLabel;
    LastUpgradePercent := -1;
    WizardForm.ProgressGauge.Visible := False;
    WizardForm.StatusLabel.Caption := '正在更新 CodeBuddy';
    ShowUpgradeProgress(0, '正在核对已有文件…');
    Log('Verifying existing CodeBuddy installation');
    VerifyingUpgrade := True;
    try
      { Inno pumps the wizard message queue while the worker runs. }
      Success := ExecAndLogOutput(Temp + 'VerifyUpgrade.exe', '"' + RemoveBackslashUnlessRoot(Root) + '"',
        Temp, SW_HIDE, ewWaitUntilTerminated, Code, @ReceiveVerification);
    finally
      VerifyingUpgrade := False;
    end;
    if not Success or (Code <> 0) or VerificationError then
      RaiseException('Verification unavailable');
    VerifiedFiles.LoadFromFile(Temp + 'verified-files.txt');
    VerifiedFiles.Sorted := True;
    ReuseRoot := Root;
    ShowUpgradeProgress(75, '正在安装更新…');
    Log('Files verified for reuse: ' + IntToStr(VerifiedFiles.Count));
  except
    ReuseRoot := '';
    if UpgradeBar <> nil then UpgradeBar.Visible := False;
    WizardForm.ProgressGauge.Visible := True;
    PercentLabel.Caption := '0%';
    DetailLabel.Caption := '正在安装应用文件…';
    Log('Verification unavailable. Installing the full payload.');
  end;
end;

procedure BeginPayloadCopy;
begin
  CopyingPayload := True;
end;

function NeedsPackagedFile: Boolean;
var FileName, RelativeName, Stamp: String; Info: TUpgradeAttributes;
begin
  Result := True;
  if not CopyingPayload or (ReuseRoot = '') then Exit;
  CheckedFiles := CheckedFiles + 1;
  if (CheckedFiles = 1) or ((CheckedFiles mod 100) = 0) then
    ShowUpgradeProgress(75 + Trunc(22.0 * CheckedFiles / ExpectedFiles.Count),
      '正在安装更新    ' + IntToStr(CheckedFiles) + ' / ' + IntToStr(ExpectedFiles.Count));
  FileName := ExpandConstant(CurrentFilename);
  if CompareText(Copy(FileName, 1, Length(ReuseRoot)), ReuseRoot) <> 0 then Exit;
  RelativeName := Copy(FileName, Length(ReuseRoot) + 1, MaxInt);
  { A file may have changed since the worker closed it. A stamp alone
    never qualifies a file for reuse without the worker's SHA-256 match. }
  if not ReadUpgradeAttributes(FileName, 0, Info) then Exit;
  if ((Info.Flags and $1410) <> 0) or (Info.SizeHigh <> 0) then Exit;
  Stamp := ':' + IntToStr(Info.WrittenHigh) + ':' + IntToStr(Info.WrittenLow) + ':' + IntToStr(Info.SizeLow);
  if VerifiedFiles.IndexOf(RelativeName + Stamp) >= 0 then begin
    ReusedFiles := ReusedFiles + 1;
    Result := False;
  end;
end;
