Option Explicit

Dim shell, files, appDir, runtimePath, bundlePath, rawArg, mode, wmi, procs, started
Set shell = CreateObject("WScript.Shell")
Set files = CreateObject("Scripting.FileSystemObject")
appDir = files.GetParentFolderName(WScript.ScriptFullName)
runtimePath = files.BuildPath(appDir, "PrintNestRuntime.exe")
bundlePath = files.BuildPath(appDir, "PrintNestAgent.mjs")
rawArg = "background"
If WScript.Arguments.Count > 0 Then rawArg = Trim(WScript.Arguments(0))
mode = LCase(rawArg)

If Not files.FileExists(runtimePath) Or Not files.FileExists(bundlePath) Then WScript.Quit 2
shell.Environment("PROCESS")("PRINTNEST_AGENT_HOME") = appDir
shell.CurrentDirectory = appDir

' Custom protocol invocation: printnest://pair?code=123456&server=http://localhost:5000
If Left(mode, 12) = "printnest://" Then
  shell.Run Chr(34) & runtimePath & Chr(34) & " " & Chr(34) & bundlePath & Chr(34) & " --protocol " & Chr(34) & rawArg & Chr(34), 0, False
  WScript.Quit 0
End If

If mode = "status" Then
  shell.Run Chr(34) & runtimePath & Chr(34) & " " & Chr(34) & bundlePath & Chr(34) & " --status", 0, False
  WScript.Quit 0
End If

If mode = "pair" Then
  shell.Run Chr(34) & runtimePath & Chr(34) & " " & Chr(34) & bundlePath & Chr(34) & " --pair-prompt", 0, False
  WScript.Quit 0
End If

' Avoid starting a duplicate background daemon when startup entry and shortcut overlap,
' while never confusing one-shot pairing/status helper processes for the background daemon.
started = False
On Error Resume Next
Set wmi = GetObject("winmgmts:\\.\root\cimv2")
Set procs = wmi.ExecQuery("SELECT ProcessId, CommandLine FROM Win32_Process WHERE Name = 'PrintNestRuntime.exe'")
Dim p, cmdLine
For Each p In procs
  cmdLine = LCase(p.CommandLine & "")
  If InStr(1, cmdLine, "printnestagent.mjs", 1) > 0 Then
    If InStr(1, cmdLine, "--protocol", 1) = 0 _
       And InStr(1, cmdLine, "--pair", 1) = 0 _
       And InStr(1, cmdLine, "--status", 1) = 0 _
       And InStr(1, cmdLine, "--migrate-config", 1) = 0 _
       And InStr(1, cmdLine, "--self-test", 1) = 0 _
       And InStr(1, cmdLine, "--apply-update", 1) = 0 Then
      started = True
      Exit For
    End If
  End If
Next
On Error GoTo 0

If mode = "dashboard" Then
  Dim credPath, appDataDir, cfgPath, targetServerUrl
  appDataDir = shell.ExpandEnvironmentStrings("%APPDATA%")
  credPath = appDataDir & "\PrintNest\agent-token.dpapi"
  If Not files.FileExists(credPath) Then
    shell.Run Chr(34) & runtimePath & Chr(34) & " " & Chr(34) & bundlePath & Chr(34) & " --pair-prompt", 0, True
    started = False
  End If

  targetServerUrl = "https://printnest-a56o.onrender.com"
  cfgPath = files.BuildPath(appDir, "config.json")
  If files.FileExists(cfgPath) Then
    On Error Resume Next
    Dim f, content, re, matches
    Set f = files.OpenTextFile(cfgPath, 1)
    content = f.ReadAll
    f.Close
    Set re = New RegExp
    re.Pattern = """serverUrl""\s*:\s*""([^""]+)"""
    Set matches = re.Execute(content)
    If matches.Count > 0 Then
      targetServerUrl = matches(0).SubMatches(0)
    End If
    On Error GoTo 0
  End If

  If Right(targetServerUrl, 1) = "/" Then targetServerUrl = Left(targetServerUrl, Len(targetServerUrl) - 1)
  If Not started Then
    shell.Run Chr(34) & runtimePath & Chr(34) & " " & Chr(34) & bundlePath & Chr(34) & " --daemon", 0, False
  End If
  shell.Run targetServerUrl & "/login", 1, False
  WScript.Quit 0
End If

If Not started Then
  shell.Run Chr(34) & runtimePath & Chr(34) & " " & Chr(34) & bundlePath & Chr(34) & " --daemon", 0, False
End If
