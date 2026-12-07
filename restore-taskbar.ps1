# Emergency: shows the Windows taskbar again if nimbar was killed in a way that skipped its own restore.
Add-Type @'
using System; using System.Runtime.InteropServices;
public static class Tb {
  [DllImport("user32")] public static extern IntPtr FindWindow(string c, string w);
  [DllImport("user32")] public static extern IntPtr FindWindowEx(IntPtr p, IntPtr a, string c, string w);
  [DllImport("user32")] public static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32")] public static extern IntPtr GetWindowLongPtr(IntPtr h, int i);
  [DllImport("user32")] public static extern IntPtr SetWindowLongPtr(IntPtr h, int i, IntPtr v);
}
'@
$t = [Tb]::FindWindow('Shell_TrayWnd', $null)
# a crash while nimbar read the pinned tray icons can leave the taskbar transparent (layered, alpha 0)
[Tb]::SetWindowLongPtr($t, -20, [IntPtr]([Tb]::GetWindowLongPtr($t, -20).ToInt64() -band -bnot 0x80020)) | Out-Null
[Tb]::ShowWindow($t, 5) | Out-Null
$s = [IntPtr]::Zero
while (($s = [Tb]::FindWindowEx([IntPtr]::Zero, $s, 'Shell_SecondaryTrayWnd', $null)) -ne [IntPtr]::Zero) { [Tb]::ShowWindow($s, 5) | Out-Null }
'Taskbar restored.'
