Option Explicit

Dim shell, files, appDir, runtimePath, bundlePath, mode, request, started
Set shell = CreateObject("WScript.Shell")
Set files = CreateObject("Scripting.FileSystemObject")
appDir = files.GetParentFolderName(WScript.ScriptFullName)
runtimePath = files.BuildPath(appDir, "PrintNestRuntime.exe")
bundlePath = files.BuildPath(appDir, "PrintNestAgent.mjs")
mode = "background"
If WScript.Arguments.Count > 0 Then mode = LCase(WScript.Arguments(0))

If Not files.FileExists(runtimePath) Or Not files.FileExists(bundlePath) Then WScript.Quit 2
shell.Environment("PROCESS")("PRINTNEST_AGENT_HOME") = appDir
shell.CurrentDirectory = appDir

' Avoid starting a second agent when the login startup entry and shortcut overlap.
On Error Resume Next
Set request = CreateObject("WinHttp.WinHttpRequest.5.1")
request.SetTimeouts 250, 250, 350, 350
request.Open "GET", "http://127.0.0.1:4820/api/status", False
request.Send
started = (Err.Number = 0 And request.Status = 200)
Err.Clear
On Error GoTo 0

If Not started Then
  shell.Run Chr(34) & runtimePath & Chr(34) & " " & Chr(34) & bundlePath & Chr(34), 0, False
End If

If mode = "dashboard" Then
  WScript.Sleep 1200
  shell.Run "http://127.0.0.1:4820", 1, False
End If
