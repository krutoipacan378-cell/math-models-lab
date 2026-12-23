' Runs update_data.cmd without a window and returns its exit code (used by the daily Windows task).
' Log: scripts\update_data.log. To see the progress in a window, start update_data.cmd by double-click.
Dim sh, dir
Set sh = CreateObject("WScript.Shell")
dir = CreateObject("Scripting.FileSystemObject").GetParentFolderName(WScript.ScriptFullName)
WScript.Quit sh.Run("cmd.exe /c """ & dir & "\update_data.cmd""", 0, True)
