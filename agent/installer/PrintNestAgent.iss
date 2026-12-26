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
Name: "{group}\Pair or Re-Pair PrintNest Agent"; Filename: "{sys}\wscript.exe"; Parameters: """{app}\LaunchPrintNest.vbs"" pair"; WorkingDir: "{app}"; IconFilename: "{app}\PrintNestRuntime.exe"
Name: "{group}\Check PrintNest Agent Status"; Filename: "{sys}\wscript.exe"; Parameters: """{app}\LaunchPrintNest.vbs"" status"; WorkingDir: "{app}"; IconFilename: "{app}\PrintNestRuntime.exe"
Name: "{group}\PrintNest Merchant Admin"; Filename: "{sys}\wscript.exe"; Parameters: """{app}\LaunchPrintNest.vbs"" dashboard"; WorkingDir: "{app}"; IconFilename: "{app}\PrintNestRuntime.exe"
Name: "{group}\Uninstall PrintNest Agent"; Filename: "{uninstallexe}"

[Registry]
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: string; ValueName: "PrintNest Agent"; ValueData: """{sys}\wscript.exe"" ""{app}\LaunchPrintNest.vbs"""; Flags: uninsdeletevalue
Root: HKCU; Subkey: "Software\Classes\printnest"; ValueType: string; ValueName: ""; ValueData: "URL:PrintNest Agent Protocol"; Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Classes\printnest"; ValueType: string; ValueName: "URL Protocol"; ValueData: ""; Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Classes\printnest\DefaultIcon"; ValueType: string; ValueName: ""; ValueData: """{app}\PrintNestRuntime.exe"",0"; Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Classes\printnest\shell\open\command"; ValueType: string; ValueName: ""; ValueData: """{sys}\wscript.exe"" ""{app}\LaunchPrintNest.vbs"" ""%1"""; Flags: uninsdeletekey

[Run]
Filename: "{sys}\wscript.exe"; Parameters: """{app}\LaunchPrintNest.vbs"" background"; WorkingDir: "{app}"; Description: "Start PrintNest Agent"; Flags: postinstall nowait skipifsilent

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
    'Enter your 6-digit pairing code from your PrintNest dashboard -> "Print Station & Agent".' + #13#10 +
    'Leave blank only if this PC is already paired to the same shop, or enter a new code to switch/re-pair:');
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

    if not FileExists(ConfigPath) then begin
      ConfigContent := '{' + #13#10 +
        '  "serverUrl": "' + UrlStr + '",' + #13#10 +
        '  "shopToken": "",' + #13#10 +
        '  "version": "{#AppVersion}",' + #13#10 +
        '  "silentPrint": true,' + #13#10 +
        '  "autoPrint": true,' + #13#10 +
        '  "autoDeleteAfterPrint": true,' + #13#10 +
        '  "sumatraPath": "' + ExpandConstant('{app}\tools\SumatraPDF\SumatraPDF.exe') + '"' + #13#10 +
        '}';
      StringChangeEx(ConfigContent, '\', '\\', True);
      SaveStringToFile(ConfigPath, ConfigContent, False);
    end else begin
      Exec(ExpandConstant('{app}\PrintNestRuntime.exe'),
           ExpandConstant('"{app}\PrintNestAgent.mjs" --migrate-config "{app}\tools\SumatraPDF\SumatraPDF.exe" "') + UrlStr + '"',
           ExpandConstant('{app}'),
           SW_HIDE, ewWaitUntilTerminated, ResultCode);
    end;

    { Clear stale update-state or failed flags whenever installer runs }
    if FileExists(ExpandConstant('{app}\updates\update-state.json')) then
      DeleteFile(ExpandConstant('{app}\updates\update-state.json'));

    if Length(CodeStr) = 6 then begin
      Exec(ExpandConstant('{app}\PrintNestRuntime.exe'),
           ExpandConstant('"{app}\PrintNestAgent.mjs" --pair ' + CodeStr + ' "' + UrlStr + '" --ui --no-restart'),
           ExpandConstant('{app}'),
           SW_HIDE, ewWaitUntilTerminated, ResultCode);
    end;
  end;
end;
function StopPrintNestRuntime(): Boolean;
var
  ResultCode: Integer;
begin
  Exec(ExpandConstant('{sys}\taskkill.exe'), '/IM PrintNestRuntime.exe /T /F', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  Exec(ExpandConstant('{sys}\taskkill.exe'), '/IM PrintNestPrinter.exe /T /F', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  Exec(ExpandConstant('{sys}\taskkill.exe'), '/IM SumatraPDF.exe /T /F', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  Sleep(900);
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
    { Keep the per-user DPAPI credential so reinstalling this agent does not
      require pairing again. The user can revoke pairing from the shop admin. }
    if FileExists(CredentialPath) then Log('Preserving DPAPI agent credential for reinstall/re-pairing.');
  end;
end;
