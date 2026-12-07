# Closes nimbar the normal way (it restores the taskbar), also from Claude's shell, where `taskkill` without /f is refused.
# Every dock window gets WM_CLOSE, hidden ones too: nimbar quits once the last one closes (window-all-closed).
Add-Type @'
using System; using System.Text; using System.Runtime.InteropServices;
public static class NimbarClose {
  delegate bool P(IntPtr h, IntPtr l);
  [DllImport("user32")] static extern bool EnumWindows(P p, IntPtr l);
  [DllImport("user32", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
  [DllImport("user32")] static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  public static int Close(uint pid) {
    int n = 0;
    EnumWindows((h, l) => {
      uint p; GetWindowThreadProcessId(h, out p);
      if (p != pid) return true;
      var c = new StringBuilder(64); GetClassName(h, c, 64);
      var t = new StringBuilder(64); GetWindowText(h, t, 64);
      if (c.ToString() == "Chrome_WidgetWin_1" && t.ToString() == "nimbar") { PostMessage(h, 0x10, IntPtr.Zero, IntPtr.Zero); n++; }
      return true;
    }, IntPtr.Zero);
    return n;
  }
}
'@
$main = Get-CimInstance Win32_Process -Filter "Name='nimbar.exe'" | Where-Object { $_.CommandLine -notmatch '--type=' }
if (-not $main) { 'nimbar is not running.'; return }
foreach ($m in $main) { "WM_CLOSE sent to $([NimbarClose]::Close([uint32]$m.ProcessId)) dock window(s)." }
for ($i = 0; $i -lt 40; $i++) { if (-not (Get-Process nimbar, nimbar-helper -ErrorAction SilentlyContinue)) { 'nimbar closed.'; return }; Start-Sleep -Milliseconds 500 }
'nimbar is still running after 20 s.'
exit 1
