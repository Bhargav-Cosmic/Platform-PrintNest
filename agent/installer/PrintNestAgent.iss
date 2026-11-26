#ifndef StageDir
  #error StageDir must be supplied by Build-PrintNestAgent.ps1
#endif
#ifndef OutputDir
  #error OutputDir must be supplied by Build-PrintNestAgent.ps1
#endif
#ifndef AppVersion
  #define AppVersion "1.0.0"
#endif
#ifndef ServerUrl
  #define ServerUrl "http://localhost:5000"
#endif

#define AppName "PrintNest Agent"
#define AppPublisher "PrintNest"
#define AppId "{{AA5F5E78-2D2A-49D4-B760-6ED80AB1A12C}}"

[Setup]
AppId={#AppId}
AppName={#AppName}
AppVersion={#AppVersion}
AppPublisher={#AppPublisher}
DefaultDirName={localappdata}\Programs\PrintNest Agent
DefaultGroupName=PrintNest Agent
DisableProgramGroupPage=yes
UsePreviousAppDir=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64
ArchitecturesInstallIn64BitMode=x64
OutputDir={#OutputDir}
OutputBaseFilename=PrintNestAgent-{#AppVersion}-x64-Setup
SetupLogging=yes
UninstallDisplayIcon={app}\PrintNestRuntime.exe
Compression=lzma2/ultra64
SolidCompression=yes
WizardStyle=modern
CloseApplications=no
RestartApplications=no
Uninstallable=yes

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Files]
Source: "{#StageDir}\config.json"; DestDir: "{app}"; Flags: onlyifdoesntexist
Source: "{#StageDir}\*"; DestDir: "{app}"; Excludes: "config.json"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\Open PrintNest Agent"; Filename: "{sys}\wscript.exe"; Parameters: """{app}\LaunchPrintNest.vbs"" dashboard"; WorkingDir: "{app}"; IconFilename: "{app}\PrintNestRuntime.exe"
Name: "{group}\Uninstall PrintNest Agent"; Filename: "{uninstallexe}"

[Registry]
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: string; ValueName: "PrintNest Agent"; ValueData: """{sys}\wscript.exe"" ""{app}\LaunchPrintNest.vbs"""; Flags: uninsdeletevalue

[Run]
Filename: "{sys}\wscript.exe"; Parameters: """{app}\LaunchPrintNest.vbs"" background"; WorkingDir: "{app}"; Description: "Start PrintNest Agent"; Flags: postinstall nowait skipifsilent
Filename: "http://127.0.0.1:4820"; Description: "Open Agent Web Dashboard (optional)"; Flags: postinstall shellexec skipifsilent unchecked

[UninstallDelete]
Type: filesandordirs; Name: "{app}\cache"

[Code]
var
  PairingPage: TInputQueryWizardPage;

procedure InitializeWizard();
begin
  PairingPage := CreateInputQueryPage(wpSelectDir,
    'Shop Pairing & Server Connection',
    'Connect PrintNest Agent to your PrintNest Shop',
    'Enter your 6-digit shop pairing code from your PrintNest dashboard under "Printer & Agent Setup".' + #13#10 +
    'If you haven''t generated one yet, you can leave it blank and pair later from the agent dashboard:');
  PairingPage.Add('6-Digit Shop Pairing Code (optional):', False);
  PairingPage.Add('PrintNest Server URL:', False);
  PairingPage.Values[0] := '';
  PairingPage.Values[1] := '{#ServerUrl}';
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  CodeStr: string;
  UrlStr: string;
  ResultCode: Integer;
  ConfigPath: string;
  ConfigContent: string;
begin
  if CurStep = ssPostInstall then begin
    ConfigPath := ExpandConstant('{app}\config.json');
    UrlStr := Trim(PairingPage.Values[1]);
    CodeStr := Trim(PairingPage.Values[0]);

    if UrlStr = '' then UrlStr := '{#ServerUrl}';

    ConfigContent := '{' + #13#10 +
      '  "serverUrl": "' + UrlStr + '",' + #13#10 +
      '  "shopToken": "",' + #13#10 +
      '  "version": "{#AppVersion}",' + #13#10 +
      '  "silentPrint": true,' + #13#10 +
      '  "autoPrint": true,' + #13#10 +
      '  "autoDeleteAfterPrint": true,' + #13#10 +
      '  "sumatraPath": "SumatraPDF.exe",' + #13#10 +
      '  "uiPort": 4820' + #13#10 +
      '}';
    SaveStringToFile(ConfigPath, ConfigContent, False);

    if Length(CodeStr) = 6 then begin
      Exec(ExpandConstant('{app}\PrintNestRuntime.exe'),
           ExpandConstant('"{app}\PrintNestAgent.mjs" --pair ' + CodeStr),
           ExpandConstant('{app}'),
           SW_HIDE, ewWaitUntilTerminated, ResultCode);
    end;
  end;
end;
function SumatraFound(): Boolean;
var
  SearchPath: string;
  Candidate: string;
  StartAt: Integer;
  EndAt: Integer;
begin
  Result := False;
  Candidate := ExpandConstant('{localappdata}\Programs\PrintNest Agent\tools\SumatraPDF.exe');
  if FileExists(Candidate) then begin Result := True; exit; end;
  Candidate := ExpandConstant('{localappdata}\SumatraPDF\SumatraPDF.exe');
  if FileExists(Candidate) then begin Result := True; exit; end;
  Candidate := ExpandConstant('{localappdata}\Programs\SumatraPDF\SumatraPDF.exe');
  if FileExists(Candidate) then begin Result := True; exit; end;
  Candidate := ExpandConstant('{commonpf}\SumatraPDF\SumatraPDF.exe');
  if FileExists(Candidate) then begin Result := True; exit; end;
  Candidate := ExpandConstant('{commonpf}\PrintQR Agent\tools\SumatraPDF.exe');
  if FileExists(Candidate) then begin Result := True; exit; end;
  Candidate := ExpandConstant('{commonpf32}\SumatraPDF\SumatraPDF.exe');
  if FileExists(Candidate) then begin Result := True; exit; end;
  Candidate := ExpandConstant('{commonpf32}\PrintQR Agent\tools\SumatraPDF.exe');
  if FileExists(Candidate) then begin Result := True; exit; end;
  Candidate := ExpandConstant('{commonappdata}\chocolatey\bin\SumatraPDF.exe');
  if FileExists(Candidate) then begin Result := True; exit; end;

  SearchPath := GetEnv('PATH');
  StartAt := 1;
  while StartAt <= Length(SearchPath) do begin
    EndAt := StartAt;
    while (EndAt <= Length(SearchPath)) and (SearchPath[EndAt] <> ';') do EndAt := EndAt + 1;
    Candidate := RemoveQuotes(Trim(Copy(SearchPath, StartAt, EndAt - StartAt)));
    if (Candidate <> '') and FileExists(AddBackslash(Candidate) + 'SumatraPDF.exe') then begin
      Result := True;
      exit;
    end;
    StartAt := EndAt + 1;
  end;
end;

function InitializeSetup(): Boolean;
begin
  Result := True;
  if not SumatraFound() then
    MsgBox('PrintNest Agent does not include SumatraPDF. It is not installed on this computer. Printing will stay unavailable until SumatraPDF is installed from its official website: https://www.sumatrapdfreader.org/download-free-pdf-viewer', mbInformation, MB_OK);
end;

function StopPrintNestRuntime(): Boolean;
var
  ResultCode: Integer;
begin
  Exec(ExpandConstant('{sys}\taskkill.exe'), '/IM PrintNestRuntime.exe /T /F', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  Result := True;
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  StopPrintNestRuntime();
  Result := '';
end;

function InitializeUninstall(): Boolean;
begin
  Result := StopPrintNestRuntime();
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  CredentialPath: string;
begin
  if CurUninstallStep = usPostUninstall then begin
    CredentialPath := ExpandConstant('{userappdata}\PrintNest\agent-token.dpapi');
    if FileExists(CredentialPath) then DeleteFile(CredentialPath);
    RemoveDir(ExpandConstant('{userappdata}\PrintNest'));
  end;
end;
