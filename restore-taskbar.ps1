# Emergency: shows the Windows taskbar again if nimbar was killed in a way that skipped its own restore.
Add-Type @'
using System; using System.Runtime.InteropServices;
public static class Tb {
  [DllImport("user32")] public static extern IntPtr FindWindow(string c, string w);
  [DllImport("user32")] public static extern IntPtr FindWindowEx(IntPtr p, IntPtr a, string c, string w);
  [DllImport("user32")] public static extern bool ShowWindow(IntPtr h, int cmd);
}
'@
[Tb]::ShowWindow([Tb]::FindWindow('Shell_TrayWnd', $null), 5) | Out-Null
$s = [IntPtr]::Zero
while (($s = [Tb]::FindWindowEx([IntPtr]::Zero, $s, 'Shell_SecondaryTrayWnd', $null)) -ne [IntPtr]::Zero) { [Tb]::ShowWindow($s, 5) | Out-Null }
'Taskbar restored.'
