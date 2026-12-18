{ Keep the page header and navigation buttons stationary across both installers. }
function InstallerControlLeft(Control: TControl): Integer;
begin
  Result := Control.Left;
  while (Control.Parent <> nil) and (Control.Parent <> WizardForm) do
  begin
    Control := Control.Parent;
    Result := Result + Control.Left;
  end;
end;

procedure StyleInstallerButton(Button: TNewButton);
begin
  Button.Height := ScaleY(24);
  Button.Width := ScaleX(72);
  Button.Font.Name := 'Microsoft YaHei UI';
  Button.Font.Size := 9;
end;

procedure AlignInstallerFooter(CurPageID: Integer);
var
  ContentRight: Integer;
begin
  ContentRight := InstallerControlLeft(WizardForm.ProgressGauge) + WizardForm.ProgressGauge.Width;
  WizardForm.CancelButton.Left := ContentRight - WizardForm.CancelButton.Width;
  if CurPageID = wpFinished then
    WizardForm.NextButton.Left := ContentRight - WizardForm.NextButton.Width
  else
    WizardForm.NextButton.Left := WizardForm.CancelButton.Left - WizardForm.NextButton.Width - ScaleX(8);
  WizardForm.BackButton.Left := WizardForm.NextButton.Left - WizardForm.BackButton.Width - ScaleX(8);
end;

procedure InitializeWizardLayout;
begin
  WizardForm.PageNameLabel.Font.Size := 10;
  WizardForm.PageNameLabel.Font.Style := [fsBold];
  WizardForm.PageDescriptionLabel.Font.Color := $006B6763;
  WizardForm.PageDescriptionLabel.Font.Size := 9;
  WizardForm.PageNameLabel.Top := ScaleY(12);
  WizardForm.PageNameLabel.Height := ScaleY(24);
  WizardForm.PageDescriptionLabel.Top := ScaleY(36);
  WizardForm.WizardSmallBitmapImage.Width := ScaleX(40);
  WizardForm.WizardSmallBitmapImage.Height := ScaleY(40);
  WizardForm.WizardSmallBitmapImage.Top := ScaleY(12);
  WizardForm.WizardSmallBitmapImage.Left := WizardForm.MainPanel.ClientWidth - ScaleX(64);
  StyleInstallerButton(WizardForm.NextButton);
  StyleInstallerButton(WizardForm.BackButton);
  StyleInstallerButton(WizardForm.CancelButton);
  AlignInstallerFooter(wpSelectDir);
  WizardForm.CancelButton.Top := WizardForm.ClientHeight - ScaleY(34);
  WizardForm.NextButton.Top := WizardForm.CancelButton.Top;
  WizardForm.BackButton.Top := WizardForm.CancelButton.Top;
end;
