{ Inno owns progress and its diagnostic log; show only the current component. }
#include "component-labels.iss"
var
  InstallItemLabel: TNewStaticText;
  InstalledFileIndex: TStringList;
  DetailsComponent: String;
  InstallRootPrefix: String;
  SampleInstallComponent: Boolean;

procedure RecordInstallDetail(const Detail: String);
begin
  Log(Detail);
  InstallItemLabel.Caption := Detail;
end;

procedure ShowInstallingFile;
var
  FilePath, Component: String;
begin
#ifdef PackageIndex
  if not SampleInstallComponent then Exit;
#endif
  { The user can change the destination until file copying begins. }
  if InstallRootPrefix = '' then InstallRootPrefix := AddBackslash(ExpandConstant('{app}'));
  FilePath := ExpandConstant(CurrentFilename);
  if CompareText(Copy(FilePath, 1, Length(InstallRootPrefix)), InstallRootPrefix) = 0 then
  begin
    Delete(FilePath, 1, Length(InstallRootPrefix));
#ifndef PackageIndex
    InstalledFileIndex.Add(FilePath);
#endif
  end;
  { Record every path, but do not classify tens of thousands of filenames
    between visible progress updates. }
  if not SampleInstallComponent then Exit;
  SampleInstallComponent := False;
  Component := InstallationComponent(FilePath);
  if Component <> DetailsComponent then
  begin
    InstallItemLabel.Caption := Component;
    Log('正在准备 · ' + Component);
    DetailsComponent := Component;
  end;
end;

procedure InitializeInstallDetails(Top: Integer);
begin
  InstalledFileIndex := TStringList.Create;
  { The uninstall observer scans this list. It does not need a sorted index. }
  SampleInstallComponent := True;
  InstallItemLabel := TNewStaticText.Create(WizardForm);
  InstallItemLabel.Parent := WizardForm.InstallingPage;
  InstallItemLabel.SetBounds(WizardForm.ProgressGauge.Left, Top, WizardForm.ProgressGauge.Width, ScaleY(20));
  InstallItemLabel.Font.Assign(WizardForm.Font);
  InstallItemLabel.Font.Color := $006B6763;
  InstallItemLabel.Caption := '应用文件';
end;
