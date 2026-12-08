// nimbar-helper: Windows-only system bridge for the dock.
// Protocol: one JSON object per line on stdin {id, cmd, args}; replies {id, ok, result|error} on stdout.
// Pushes {event:"tick", data} every second. Restores the Windows taskbar when stdin closes or the parent exits.
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.Globalization;
using System.IO; // UseWPF drops it from the implicit usings
using System.Windows.Automation;
using System.Management;
using System.Net.NetworkInformation;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.Win32;
using NAudio.CoreAudioApi;
using Windows.Devices.Radios;
using Windows.Media.Control;

static class Helper
{
    static readonly object OutLock = new();
    static volatile bool HideTaskbar;
    static readonly HashSet<IntPtr> AppBars = new(); // one dock window per monitor, each its own AppBar
    static IntPtr LastFg = IntPtr.Zero;
    static int ParentPid;
    static Process Parent;

    static void Send(object o) => SendLine(JsonSerializer.Serialize(o));
    static void SendLine(string s) { lock (OutLock) { Console.Out.WriteLine(s); Console.Out.Flush(); } }

    // the helper idles most of the time: after startup, then every few minutes, compact the GC heap and hand
    // untouched pages back to Windows, so the always-on process holds what it really uses, not its startup peak
    static async Task TrimLoop()
    {
        await Task.Delay(20000);
        while (true)
        {
            GC.Collect(2, GCCollectionMode.Aggressive, true, true);
            SetProcessWorkingSetSize(Process.GetCurrentProcess().Handle, -1, -1);
            await Task.Delay(TimeSpan.FromMinutes(3));
        }
    }
    [DllImport("kernel32")] static extern bool SetProcessWorkingSetSize(IntPtr h, nint min, nint max);
    static async Task Main(string[] argv)
    {
        Console.OutputEncoding = new UTF8Encoding(false);
        SetProcessDpiAwarenessContext(new IntPtr(-4)); // per-monitor v2: physical pixels everywhere, same as Electron's window
        if (argv.Length > 0) int.TryParse(argv[0], out ParentPid);
        if (ParentPid > 0) try { Parent = Process.GetProcessById(ParentPid); } catch (ArgumentException) { Exit(); } // opened once, checked each tick
        AppDomain.CurrentDomain.ProcessExit += (_, _) => RestoreAll();
        _ = Task.Run(TickLoop);
        WatchWindows();
        WatchSaver();
        _ = Task.Run(TrimLoop);
        var stdin = new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false));
        string line;
        while ((line = await stdin.ReadLineAsync()) != null)
        {
            var l = line;
            _ = Task.Run(async () =>
            {
                JsonNode id = null;
                try
                {
                    var req = JsonNode.Parse(l);
                    id = req["id"]?.DeepClone();
                    var res = await Handle(req["cmd"]!.GetValue<string>(), req["args"] as JsonObject ?? new JsonObject());
                    Send(new { id, ok = true, result = res });
                }
                catch (Exception e) { Send(new { id, ok = false, error = e.Message }); }
            });
        }
        RestoreAll();
    }

    static void RestoreAll()
    {
        HideTaskbar = false; // first, so the tick loop cannot hide the taskbar again while we exit
        try { ApplyTaskbar(false); } catch { }
        try { RemoveAppBars(); } catch { }
        try { var h = FindOverflow(); if (h != IntPtr.Zero) Ghost(h, false); } catch { } // the real flyout is visible again
        try { Ghost(FindWindow("Shell_TrayWnd", null), false); } catch { } // and the taskbar, if we quit while it was shown for a tray read
    }

    static async Task<object> Handle(string cmd, JsonObject a)
    {
        switch (cmd)
        {
            case "ping": return "pong";
            case "taskbar":
                HideTaskbar = a["hide"]?.GetValue<bool>() ?? false;
                ApplyTaskbar(HideTaskbar);
                return HideTaskbar;
            case "appbar": return SetAppBar(new IntPtr(long.Parse(a["hwnd"]!.ToString())), a["edge"]!.ToString(), a["height"]!.GetValue<int>());
            case "appbarRemove": if (a["hwnd"] is { } hw) RemoveAppBar(new IntPtr(long.Parse(hw.ToString()))); else RemoveAppBars(); return true;
            case "workarea": { var r = new RECT(); SystemParametersInfo(0x30, 0, ref r, 0); return new { r.Left, r.Top, r.Right, r.Bottom }; }
            case "windows": return ListWindows();
            case "appIcon": return await AppIcon(new IntPtr(long.Parse(a["hwnd"]!.ToString())));
            case "thumbs": return Thumbs(a["hwnds"]!.AsArray().Select(x => new IntPtr(long.Parse(x!.ToString()))).ToArray());
            case "activate": return Activate(new IntPtr(long.Parse(a["hwnd"]!.ToString())), a["toggle"]?.GetValue<bool>() ?? false);
            case "closeWindow": PostMessage(new IntPtr(long.Parse(a["hwnd"]!.ToString())), 0x0010, IntPtr.Zero, IntPtr.Zero); return true;
            case "procs": return await TopProcs();
            case "trimProcs": return TrimProcs(a["pids"]!.AsArray());
            case "temp": return Temperature();
            case "net": return NetRate();
            case "link": return Link();
            case "media": return await Media(a?["have"]?.ToString());
            case "mediaCmd": return await MediaCmd(a["action"]!.ToString());
            case "volume": return Volume(DataFlow.Render, a);
            case "mic": return Volume(DataFlow.Capture, a);
            case "audio": return Audio(a);
            case "saver": return await Saver(a["on"]?.GetValue<bool>());
            case "start":
                // clicking the dock already dismissed an open Start; pressing Win now would only reopen it
                if (!StartOpen && Environment.TickCount64 - StartClosedAt < 700) return false;
                SendKeys("win"); return true;
            case "brightness": return Brightness(a["set"]?.GetValue<int>());
            case "theme": return Theme(a["light"]?.GetValue<bool>());
            case "radios": return await Radios(a["kind"]?.ToString(), a["on"]?.GetValue<bool>());
            case "keys": SendKeys(a["combo"]!.ToString()); return true;
            case "layout": return Layout();
            case "recycle": return Recycle();
            case "emptyRecycle": return SHEmptyRecycleBin(IntPtr.Zero, null, 0) == 0; // flags 0: Windows shows its own confirmation
            case "wallpaper": return SystemParametersInfo(0x14, 0, a["path"]!.ToString(), 3);
            case "dnd": return Dnd(a["on"]?.GetValue<bool>());
            case "trayItems": return await TrayItems();
            case "trayBar": return await BarItems();
            case "trayClick": return a["bar"]?.GetValue<bool>() == true
                    ? await BarClick(a["i"]!.GetValue<int>(), a["name"]!.ToString(), a["right"]?.GetValue<bool>() ?? false)
                    : await TrayClick(a["i"]!.GetValue<int>(), a["name"]!.ToString(), a["right"]?.GetValue<bool>() ?? false);
            default: throw new Exception("unknown cmd " + cmd);
        }
    }

    // ---------- hidden tray icons ----------
    // The dock draws its own panel, but the Windows 11 overflow flyout stays the source of the icons and the click
    // target: it is kept invisible and click-through (layered, alpha 0) and driven through UI Automation.
    const string OverflowCls = "TopLevelWindowForOverflowXamlIsland";
    // FindWindow misses this window on newer Windows 11 builds (26300), EnumWindows still lists it
    static IntPtr FindOverflow() { var r = IntPtr.Zero; EnumWindows((h, _) => { if (ClassName(h) != OverflowCls) return true; r = h; return false; }, IntPtr.Zero); return r; }
    static void Ghost(IntPtr h, bool on)
    {
        long ex = GetWindowLongPtr(h, -20).ToInt64();
        if (on) { SetWindowLongPtr(h, -20, new IntPtr(ex | 0x80020)); SetLayeredWindowAttributes(h, 0, 0, 2); } // LAYERED|TRANSPARENT, LWA_ALPHA 0
        else SetWindowLongPtr(h, -20, new IntPtr(ex & ~0x80020L));
    }
    static async Task<IntPtr> OpenOverflow()
    {
        var h = FindOverflow();
        if (h != IntPtr.Zero) { Ghost(h, true); if (IsWindowVisible(h)) return h; }
        return await ToggleOverflow(true);
    }
    // Presses the "Show hidden icons" button through UI Automation on the transparent taskbar. Win+B, Enter did it before,
    // but that also brought up the taskbar on other monitors and left the button's tooltip in the corner. Closing goes
    // through the same button: hiding the flyout window leaves Explorer thinking it is open.
    static Task<IntPtr> ToggleOverflow(bool open) => WithBar(async t =>
    {
        var b = await Chevron(t);
        if (b == null) return IntPtr.Zero;
        ((InvokePattern)b.GetCurrentPattern(InvokePattern.Pattern)).Invoke();
        _ = HideTooltips(t);
        for (int i = 0; i < 60; i++)
        {
            await Task.Delay(25);
            var h = FindOverflow();
            if (h == IntPtr.Zero) continue;
            Ghost(h, true); // the window is created on first use, so it can flash once after Explorer starts
            if (IsWindowVisible(h) == open) return h;
        }
        if (open) ((InvokePattern)b.GetCurrentPattern(InvokePattern.Pattern)).Invoke(); // not the chevron after all: close what it opened
        return IntPtr.Zero;
    });
    // The invoked button takes keyboard focus, so Explorer shows its tooltip ("Show hidden icons") and that of the first
    // flyout icon up to ~1 s later, and the button's one stays on screen. Hidden for 2 s; they do not come back.
    // shortcut: told apart from Explorer's menus by height only (tooltips are ~52 px), a class check if menus get hit.
    static async Task HideTooltips(IntPtr t)
    {
        GetWindowThreadProcessId(t, out var shell);
        for (int i = 0; i < 70; i++)
        {
            EnumWindows((h, _) =>
            {
                if (!IsWindowVisible(h) || ClassName(h) != "Xaml_WindowedPopupClass") return true;
                GetWindowThreadProcessId(h, out var pid);
                if (pid == shell && GetWindowRect(h, out var r) && r.Bottom - r.Top < 80) ShowWindow(h, 0);
                return true;
            }, IntPtr.Zero);
            await Task.Delay(30);
        }
    }
    // The chevron shares its AutomationId with the clock, network and language buttons and its name is localized, so it is
    // told apart by place: the leftmost of them, left of the app icons. shortcut: assumes a left-to-right taskbar.
    static async Task<AutomationElement> Chevron(IntPtr t)
    {
        for (int i = 0; i < 30; i++)
        {
            var root = AutomationElement.FromHandle(t);
            var sys = root.FindAll(TreeScope.Descendants, new PropertyCondition(AutomationElement.AutomationIdProperty, "SystemTrayIcon")).Cast<AutomationElement>().ToList();
            if (sys.Count > 0)
            {
                var b = sys.OrderBy(e => e.Current.BoundingRectangle.X).First();
                var icons = root.FindAll(TreeScope.Descendants, new PropertyCondition(AutomationElement.AutomationIdProperty, "NotifyItemIcon")).Cast<AutomationElement>();
                return icons.Any(e => e.Current.BoundingRectangle.X < b.Current.BoundingRectangle.X) ? null : b;
            }
            await Task.Delay(25);
        }
        return null;
    }
    static async Task<List<AutomationElement>> TrayButtons(IntPtr h, int tries = 20)
    {
        var cond = new PropertyCondition(AutomationElement.AutomationIdProperty, "NotifyItemIcon");
        for (int i = 0; i < tries; i++)
        {
            var c = AutomationElement.FromHandle(h).FindAll(TreeScope.Descendants, cond).Cast<AutomationElement>().ToList();
            if (c.Count > 0) return c;
            await Task.Delay(25);
        }
        return new();
    }
    static async Task CloseOverflow(IntPtr h) { if (IsWindowVisible(h)) await ToggleOverflow(false); }
    // reads and clicks of the flyout take turns, so a click never lands while a read is still closing it
    static readonly SemaphoreSlim TrayLock = new(1, 1);
    static async Task<object> TrayItems()
    {
        await TrayLock.WaitAsync();
        bool closing = false;
        try
        {
            // pinned icons first (they sit next to the clock on the Windows taskbar), then the hidden ones
            var items = await BarItems();
            var h = await OpenOverflow();
            if (h == IntPtr.Zero) return items;
            var btns = await TrayButtons(h);
            await Task.Delay(120); // icons are drawn a frame after the buttons exist
            items.AddRange(Snap(h, btns, false));
            closing = true;
            _ = Task.Run(async () => { try { await CloseOverflow(h); } catch { } finally { TrayLock.Release(); } }); // the panel need not wait for it (~0.25 s)
            return items;
        }
        finally { if (!closing) TrayLock.Release(); }
    }
    // ---------- pinned tray icons ----------
    // Icons the user pinned to the taskbar live in the taskbar itself, not in the overflow flyout. A hidden taskbar builds
    // no UI Automation tree, so it is shown for a moment fully transparent and click-through (alpha 0, like the flyout),
    // read or clicked, then hidden again; the tick loop leaves it alone meanwhile. Moving the icons into the flyout
    // instead (NotifyIconSettings IsPromoted) does not work: Explorer reads that only when it starts.
    static volatile bool BarPeek;
    static readonly SemaphoreSlim BarLock = new(1, 1);
    // just the pinned icons: no keys sent, so the dock can refresh tray icons it shows itself (a battery level) every so often
    static async Task<List<object>> BarItems() => AnyPromoted() ? await WithBar(async t =>
    {
        var b = await TrayButtons(t, 30);
        if (b.Count == 0) return new List<object>();
        await Task.Delay(60); // icons are drawn a frame after the buttons exist
        return Snap(t, b, true);
    }) ?? new() : new List<object>();
    // Icon names carry live state ("EarTrumpet: 40% - Speakers"), so a saved name is matched by index and exact name
    // first, then by its stable part before the first ':' or " - ".
    static string NameKey(string n) { n = n.Trim(); int i = n.IndexOfAny(new[] { ':', '(' }), j = n.IndexOf(" - "); int k = i < 0 ? j : j < 0 ? i : Math.Min(i, j); return (k > 0 ? n[..k] : n).Trim(); }
    static AutomationElement FindIcon(List<AutomationElement> btns, int i, string name)
    {
        if (i >= 0 && i < btns.Count && btns[i].Current.Name.Trim() == name) return btns[i];
        var key = NameKey(name);
        return btns.FirstOrDefault(e => e.Current.Name.Trim() == name) ?? btns.FirstOrDefault(e => NameKey(e.Current.Name) == key);
    }
    static bool AnyPromoted()
    {
        using var k = Registry.CurrentUser.OpenSubKey(@"Control Panel\NotifyIconSettings");
        if (k == null) return true; // older Windows: just look
        foreach (var n in k.GetSubKeyNames()) { using var s = k.OpenSubKey(n); if (s?.GetValue("IsPromoted") is int v && v == 1) return true; }
        return false;
    }
    static async Task<T> WithBar<T>(Func<IntPtr, Task<T>> f)
    {
        var t = FindWindow("Shell_TrayWnd", null);
        if (t == IntPtr.Zero) return default;
        await BarLock.WaitAsync();
        bool hidden = !IsWindowVisible(t);
        // Explorer shows the other monitors' taskbars along with the main one, so they are made transparent too
        var bars = Taskbars().Select(b => (b, ex: GetWindowLongPtr(b, -20).ToInt64())).ToList();
        try
        {
            if (hidden) { BarPeek = true; foreach (var (b, _) in bars) Ghost(b, true); ShowWindow(t, 8); } // SW_SHOWNA
            return await f(t);
        }
        finally
        {
            if (hidden)
            {
                ShowWindow(t, 0);
                if (HideTaskbar) ApplyTaskbar(true); // the secondary ones too, before they turn opaque again
                foreach (var (b, ex) in bars) SetWindowLongPtr(b, -20, new IntPtr(ex));
                BarPeek = false;
            }
            BarLock.Release();
        }
    }
    // A real click on the pinned icon, so the app gets what the Windows tray would send. The taskbar cannot be moved under
    // the cursor like the flyout, so the cursor visits the icon for a moment and comes back.
    static Task<bool> BarClick(int i, string name, bool right) => WithBar(async t =>
    {
        var btns = await TrayButtons(t, 30);
        var b = FindIcon(btns, i, name);
        if (b == null) return false;
        var r = b.Current.BoundingRectangle;
        SetWindowLongPtr(t, -20, new IntPtr(GetWindowLongPtr(t, -20).ToInt64() & ~0x20L)); SetLayeredWindowAttributes(t, 0, 1, 2); // hit-testable, still invisible
        SetWindowPos(t, new IntPtr(-1), 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0010); // above the dock: TOPMOST, NOSIZE|NOMOVE|NOACTIVATE
        GetCursorPos(out var c);
        SetCursorPos((int)(r.X + r.Width / 2), (int)(r.Y + r.Height / 2));
        await Task.Delay(40);
        mouse_event(right ? 0x0008u : 0x0002u, 0, 0, 0, UIntPtr.Zero); // RIGHTDOWN / LEFTDOWN
        mouse_event(right ? 0x0010u : 0x0004u, 0, 0, 0, UIntPtr.Zero);
        await Task.Delay(150);
        SetCursorPos(c.X, c.Y);
        return true;
    });
    static List<object> Snap(IntPtr h, List<AutomationElement> btns, bool bar)
    {
        GetWindowRect(h, out var wr);
        using var shot = new Bitmap(wr.Right - wr.Left, wr.Bottom - wr.Top, PixelFormat.Format32bppRgb);
        using (var g = Graphics.FromImage(shot)) { var dc = g.GetHdc(); PrintWindow(h, dc, 2); g.ReleaseHdc(dc); } // PW_RENDERFULLCONTENT draws the XAML island even at alpha 0
        var items = btns.Select(b =>
        {
            var img = b.FindFirst(TreeScope.Children, new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Image));
            var r = (img ?? b).Current.BoundingRectangle;
            var rc = Rectangle.Intersect(new Rectangle((int)r.X - wr.Left - 2, (int)r.Y - wr.Top - 2, (int)r.Width + 4, (int)r.Height + 4), new Rectangle(0, 0, shot.Width, shot.Height));
            string icon = null;
            if (rc.Width > 2 && rc.Height > 2)
            {
                using var crop = KeyOut(shot, rc);
                using var ms = new MemoryStream(); crop.Save(ms, ImageFormat.Png);
                icon = "data:image/png;base64," + Convert.ToBase64String(ms.ToArray());
            }
            return (object)new { name = b.Current.Name.Trim(), icon, bar };
        }).ToList();
        return items;
    }
    // The capture has the flyout's backdrop baked in. Key it out: the backdrop colour is the median of the 2px ring around
    // the icon, alpha grows with the distance from it, and colour is un-blended. shortcut: icons with parts close to the
    // backdrop colour get slightly see-through there; a second capture over another backdrop would give exact alpha.
    static Bitmap KeyOut(Bitmap src, Rectangle rc)
    {
        var ring = new List<Color>();
        for (int x = rc.Left; x < rc.Right; x++) { ring.Add(src.GetPixel(x, rc.Top)); ring.Add(src.GetPixel(x, rc.Bottom - 1)); }
        for (int y = rc.Top; y < rc.Bottom; y++) { ring.Add(src.GetPixel(rc.Left, y)); ring.Add(src.GetPixel(rc.Right - 1, y)); }
        var bg = ring.OrderBy(c => c.R + c.G + c.B).ElementAt(ring.Count / 2);
        var o = new Bitmap(rc.Width, rc.Height, PixelFormat.Format32bppArgb);
        for (int y = 0; y < rc.Height; y++)
            for (int x = 0; x < rc.Width; x++)
            {
                var p = src.GetPixel(rc.X + x, rc.Y + y);
                int dr = p.R - bg.R, dg = p.G - bg.G, db = p.B - bg.B;
                double a = Math.Clamp((Math.Sqrt(dr * dr + dg * dg + db * db) - 6) / 26, 0, 1);
                if (a == 0) continue; // stays transparent
                int Un(int c, int k) => Math.Clamp((int)Math.Round(k + (c - k) / a), 0, 255);
                o.SetPixel(x, y, Color.FromArgb((int)(a * 255), Un(p.R, bg.R), Un(p.G, bg.G), Un(p.B, bg.B)));
            }
        return o;
    }
    // Clicks the i-th hidden icon (checked by name, since icons come and go) right after the user clicked it in the
    // dock's panel. The flyout is slid under the cursor, made hit-testable at alpha 1 (still invisible) and gets a real
    // click, so the app sees exactly what the Windows tray would send and opens its menu or window next to the dock.
    // (UIA Invoke and the menu key were tried: the XAML tray ignores the menu key.)
    static async Task<object> TrayClick(int i, string name, bool right)
    {
        await TrayLock.WaitAsync();
        try { return await TrayClickLocked(i, name, right); } finally { TrayLock.Release(); }
    }
    static async Task<object> TrayClickLocked(int i, string name, bool right)
    {
        var h = await OpenOverflow();
        if (h == IntPtr.Zero) return false;
        var btns = await TrayButtons(h);
        var b = FindIcon(btns, i, name);
        if (b == null) { await CloseOverflow(h); return false; }
        GetCursorPos(out var c);
        GetWindowRect(h, out var wr);
        var r = b.Current.BoundingRectangle;
        SetWindowPos(h, new IntPtr(-1), c.X - (int)(r.X + r.Width / 2 - wr.Left), c.Y - (int)(r.Y + r.Height / 2 - wr.Top), 0, 0, 0x0001 | 0x0010); // TOPMOST, NOSIZE|NOACTIVATE
        SetWindowLongPtr(h, -20, new IntPtr(GetWindowLongPtr(h, -20).ToInt64() & ~0x20L)); // not click-through while clicking
        SetLayeredWindowAttributes(h, 0, 1, 2);
        await Task.Delay(40);
        mouse_event(right ? 0x0008u : 0x0002u, 0, 0, 0, UIntPtr.Zero); // RIGHTDOWN / LEFTDOWN at the cursor
        mouse_event(right ? 0x0010u : 0x0004u, 0, 0, 0, UIntPtr.Zero);
        await Task.Delay(150);
        Ghost(h, true);
        return true;
    }

    // ---------- tick: foreground app, fullscreen, idle, taskbar keep-hidden, parent watch ----------
    static async Task TickLoop()
    {
        while (true)
        {
            try
            {
                if (Parent?.HasExited == true) Exit();
                if (HideTaskbar && !BarPeek) ApplyTaskbar(true); // Explorer re-shows it after restarts and display changes
                var fg = GetForegroundWindow();
                GetWindowThreadProcessId(fg, out var pid);
                bool own = IsOwn((int)pid);
                if (!own && fg != IntPtr.Zero) LastFg = fg;
                CheckFullscreen(); // also catches a remembered fullscreen window that left fullscreen while in the background
                var lii = new LASTINPUTINFO { cbSize = (uint)Marshal.SizeOf<LASTINPUTINFO>() };
                GetLastInputInfo(ref lii);
                Send(new
                {
                    @event = "tick",
                    data = new
                    {
                        exe = own ? null : ExeName((int)pid),
                        title = own ? null : WindowText(fg),
                        fsRects = FsRects,
                        idleMs = (uint)Environment.TickCount - lii.dwTime
                    }
                });
            }
            catch { }
            await Task.Delay(1000);
        }
    }

    static void Exit() { RestoreAll(); Environment.Exit(0); }

    static bool IsOwn(int pid)
    {
        if (pid == Environment.ProcessId || pid == ParentPid) return true;
        // ExePath, not Process.ProcessName: that one snapshots every process in the system, per window, every second
        var n = Path.GetFileNameWithoutExtension(ExePath(pid) ?? "");
        return n.Equals("electron", StringComparison.OrdinalIgnoreCase) || n.Equals("nimbar", StringComparison.OrdinalIgnoreCase);
    }

    static bool IsFullscreen(IntPtr h)
    {
        if (h == IntPtr.Zero) return false;
        var cls = ClassName(h);
        if (cls is "Progman" or "WorkerW" or "Shell_TrayWnd" or "Windows.UI.Core.CoreWindow") return false;
        // click-through overlays (WS_EX_TRANSPARENT) cover the screen without being a game or a video
        if ((GetWindowLongPtr(h, -20).ToInt64() & 0x20) != 0) return false;
        GetWindowRect(h, out var r);
        var mi = new MONITORINFO { cbSize = Marshal.SizeOf<MONITORINFO>() };
        GetMonitorInfo(MonitorFromWindow(h, 2), ref mi);
        return r.Left <= mi.rcMonitor.Left && r.Top <= mi.rcMonitor.Top && r.Right >= mi.rcMonitor.Right && r.Bottom >= mi.rcMonitor.Bottom;
    }

    // ---------- taskbar + appbar ----------
    // The dock is on every monitor, so the primary taskbar and the secondary ones are hidden and restored together.
    static void ApplyTaskbar(bool hide)
    {
        foreach (var t in Taskbars())
            if (IsWindowVisible(t) == hide) ShowWindow(t, hide ? 0 : 5); // SW_HIDE / SW_SHOW
    }
    static IEnumerable<IntPtr> Taskbars()
    {
        var t = FindWindow("Shell_TrayWnd", null);
        if (t != IntPtr.Zero) yield return t;
        IntPtr s = IntPtr.Zero;
        while ((s = FindWindowEx(IntPtr.Zero, s, "Shell_SecondaryTrayWnd", null)) != IntPtr.Zero) yield return s;
    }

    // total = the dock's full height from the screen edge, in physical pixels (the helper is per-monitor DPI aware,
    // like the Electron window). At the bottom the hidden taskbar still reserves its strip and the shell stacks our
    // bar above it, so only the part of the dock that sticks out above that strip is registered.
    static object SetAppBar(IntPtr hwnd, string edge, int total) { lock (AppBars) return SetAppBarLocked(hwnd, edge, total); } // commands run in parallel, one per monitor
    static object SetAppBarLocked(IntPtr hwnd, string edge, int total)
    {
        int height = total;
        if (edge == "bottom")
        {
            var st = new APPBARDATA { cbSize = (uint)Marshal.SizeOf<APPBARDATA>() };
            bool autoHide = (SHAppBarMessage(4, ref st) & 1) != 0; // ABM_GETSTATE & ABS_AUTOHIDE
            var mon = MonitorFromWindow(hwnd, 1);
            var pm = new MONITORINFO { cbSize = Marshal.SizeOf<MONITORINFO>() };
            GetMonitorInfo(mon, ref pm);
            // the hidden taskbar of this monitor (primary or secondary) still reserves its strip
            int reserved = 0;
            if (!autoHide) foreach (var t in Taskbars())
            {
                if (MonitorFromWindow(t, 0) != mon) continue;
                GetWindowRect(t, out var tr);
                if (tr.Bottom >= pm.rcMonitor.Bottom && tr.Top > pm.rcMonitor.Top) reserved = tr.Bottom - tr.Top;
            }
            height = total - reserved;
            if (height <= 0) { RemoveAppBar(hwnd); return new { reserved, height = 0 }; }
        }
        var abd = new APPBARDATA { cbSize = (uint)Marshal.SizeOf<APPBARDATA>(), hWnd = hwnd, uCallbackMessage = 0x0400 + 77 };
        if (AppBars.Add(hwnd)) SHAppBarMessage(0, ref abd); // ABM_NEW
        var mi = new MONITORINFO { cbSize = Marshal.SizeOf<MONITORINFO>() };
        GetMonitorInfo(MonitorFromWindow(hwnd, 1), ref mi);
        abd.uEdge = edge == "top" ? 1u : 3u;
        abd.rc = mi.rcMonitor;
        if (edge == "top") abd.rc.Bottom = abd.rc.Top + height; else abd.rc.Top = abd.rc.Bottom - height;
        SHAppBarMessage(2, ref abd); // ABM_QUERYPOS
        if (edge == "top") abd.rc.Bottom = abd.rc.Top + height; else abd.rc.Top = abd.rc.Bottom - height;
        SHAppBarMessage(3, ref abd); // ABM_SETPOS
        return new { abd.rc.Left, abd.rc.Top, abd.rc.Right, abd.rc.Bottom };
    }

    static void RemoveAppBar(IntPtr hwnd)
    {
        lock (AppBars) if (!AppBars.Remove(hwnd)) return;
        var abd = new APPBARDATA { cbSize = (uint)Marshal.SizeOf<APPBARDATA>(), hWnd = hwnd };
        SHAppBarMessage(1, ref abd); // ABM_REMOVE
    }
    static void RemoveAppBars() { IntPtr[] all; lock (AppBars) all = AppBars.ToArray(); foreach (var h in all) RemoveAppBar(h); }

    // ---------- windows ----------
    // a window the taskbar would show: visible, unowned, not a tool window, not cloaked, titled
    static bool IsAppWindow(IntPtr h)
    {
        if (!IsWindowVisible(h) || GetWindow(h, 4) != IntPtr.Zero) return false; // GW_OWNER
        var ex = GetWindowLongPtr(h, -20).ToInt64();
        if ((ex & 0x80) != 0 && (ex & 0x40000) == 0) return false; // tool window, not app window
        DwmGetWindowAttribute(h, 14, out int cloaked, 4);
        return cloaked == 0 && !string.IsNullOrWhiteSpace(WindowText(h));
    }
    static volatile HashSet<IntPtr> Listed = new(); // what the last list held; replaced whole, never changed in place
    // a window's process and exe stay the same for its life: looked up once, not on every refresh
    static readonly System.Collections.Concurrent.ConcurrentDictionary<IntPtr, (uint pid, bool own, string path, string app)> WinInfo = new();
    static object ListWindows()
    {
        var rows = new List<(IntPtr h, string path, string app)>();
        var seen = new HashSet<IntPtr>(); var alive = new HashSet<IntPtr>();
        var fg = LastFg;
        EnumWindows((h, _) =>
        {
            if (!IsAppWindow(h)) return true;
            GetWindowThreadProcessId(h, out var pid);
            if (!WinInfo.TryGetValue(h, out var wi) || wi.pid != pid)
            {
                wi = (pid, IsOwn((int)pid), null, null);
                if (!wi.own)
                {
                    wi.path = ExePath((int)AppPid(h, pid));
                    // Explorer hosts other shell apps (Control Panel…) in its own process; the taskbar tells them apart by AppUserModelID
                    if (wi.path != null && wi.path.EndsWith(@"\explorer.exe", StringComparison.OrdinalIgnoreCase)) wi.app = WindowAumid(h);
                    if (wi.app == "Microsoft.Windows.Explorer") wi.app = null;
                }
                // not kept: an Explorer window can turn into Control Panel, a Store app frame gets its app's CoreWindow late
                if (wi.own || wi.path != null && !wi.path.EndsWith(@"\explorer.exe", StringComparison.OrdinalIgnoreCase) && !wi.path.EndsWith(@"\ApplicationFrameHost.exe", StringComparison.OrdinalIgnoreCase))
                    WinInfo[h] = wi;
            }
            alive.Add(h);
            if (wi.own) return true;
            seen.Add(h);
            rows.Add((h, wi.path, wi.app));
            return true;
        }, IntPtr.Zero);
        foreach (var k in WinInfo.Keys) if (!alive.Contains(k)) WinInfo.TryRemove(k, out _);
        Listed = seen;
        // snap groups, like the taskbar's: per monitor, the topmost snapped windows that do not overlap; two or more make a set
        // (the dock groups them by `g`). A lone snapped window is reported too, so the dock keeps a set with a minimized member.
        // shortcut: Windows keeps no public list of its snap groups, so this one is rebuilt from what is on screen now
        var tiles = new Dictionary<IntPtr, List<(IntPtr h, RECT r)>>();
        foreach (var (h, _, _) in rows)
        {
            if (IsIconic(h) || !IsWindowArranged(h) || DwmGetWindowRect(h, 9, out var r, 16) != 0) continue; // DWMWA_EXTENDED_FRAME_BOUNDS
            var mon = MonitorFromWindow(h, 2);
            if (!tiles.TryGetValue(mon, out var l)) tiles[mon] = l = new();
            if (!l.Any(o => Math.Min(o.r.Right, r.Right) - Math.Max(o.r.Left, r.Left) > 8 && Math.Min(o.r.Bottom, r.Bottom) - Math.Max(o.r.Top, r.Top) > 8)) l.Add((h, r));
        }
        var snap = new Dictionary<IntPtr, object>();
        foreach (var (mon, l) in tiles)
        {
            var mi = new MONITORINFO { cbSize = Marshal.SizeOf<MONITORINFO>() };
            GetMonitorInfo(mon, ref mi);
            var w = mi.rcWork; double ww = Math.Max(1, w.Right - w.Left), wh = Math.Max(1, w.Bottom - w.Top);
            foreach (var (h, r) in l) // where the window sits on its monitor, 0..1: the dock draws the set's layout from it
                snap[h] = new { g = mon.ToInt64().ToString(), r = new[] { (r.Left - w.Left) / ww, (r.Top - w.Top) / wh, (r.Right - r.Left) / ww, (r.Bottom - r.Top) / wh }.Select(v => Math.Round(Math.Clamp(v, 0, 1), 3)).ToArray() };
        }
        return rows.Select(x => (object)new { hwnd = x.h.ToInt64().ToString(), title = WindowText(x.h), x.path, x.app, active = x.h == fg, minimized = IsIconic(x.h), snap = snap.GetValueOrDefault(x.h) }).ToList();
    }
    static string WindowAumid(IntPtr h)
    {
        var iid = typeof(IPropertyStore).GUID;
        if (SHGetPropertyStoreForWindow(h, ref iid, out var ps) != 0) return null;
        try
        {
            var key = new PROPERTYKEY { fmtid = new Guid("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3"), pid = 5 }; // PKEY_AppUserModel_ID
            if (ps.GetValue(ref key, out var v) != 0) return null;
            try { return v.vt == 31 ? Marshal.PtrToStringUni(v.p) : null; } // VT_LPWSTR
            finally { PropVariantClear(ref v); }
        }
        finally { Marshal.ReleaseComObject(ps); }
    }
    // Store tiles carry wide transparent margins; crop to the drawn part (plus a little air) so they match exe icons
    static byte[] TrimLogo(byte[] png)
    {
        using var src = new Bitmap(new MemoryStream(png));
        int l = src.Width, t = src.Height, r = -1, b = -1;
        for (int y = 0; y < src.Height; y++)
            for (int x = 0; x < src.Width; x++)
                if (src.GetPixel(x, y).A > 24) { l = Math.Min(l, x); t = Math.Min(t, y); r = Math.Max(r, x); b = Math.Max(b, y); }
        if (r < 0) return png;
        int side = (int)(Math.Max(r - l + 1, b - t + 1) * 1.08), cx = (l + r + 1) / 2, cy = (t + b + 1) / 2;
        using var o = new Bitmap(64, 64);
        using (var g = Graphics.FromImage(o))
        {
            g.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.HighQualityBicubic;
            g.DrawImage(src, new Rectangle(0, 0, 64, 64), new Rectangle(cx - side / 2, cy - side / 2, side, side), GraphicsUnit.Pixel);
        }
        using var ms = new MemoryStream(); o.Save(ms, ImageFormat.Png);
        return ms.ToArray();
    }
    // Store apps (Settings, Calculator…) run inside an ApplicationFrameHost frame; the app itself owns the CoreWindow child
    static uint AppPid(IntPtr h, uint pid)
    {
        var core = FindWindowEx(h, IntPtr.Zero, "Windows.UI.Core.CoreWindow", null);
        if (core != IntPtr.Zero) GetWindowThreadProcessId(core, out pid);
        return pid;
    }

    // Icon for a window whose exe has none worth showing: packaged apps (new Teams, Settings, Store apps) get the logo
    // Windows shows in Start; other windows their own window icon.
    static async Task<string> AppIcon(IntPtr h)
    {
        GetWindowThreadProcessId(h, out var pid);
        pid = AppPid(h, pid);
        var hp = OpenProcess(0x1000, false, (int)pid); // PROCESS_QUERY_LIMITED_INFORMATION
        if (hp != IntPtr.Zero)
            try
            {
                int n = 512; var full = new StringBuilder(n);
                if (GetPackageFullName(hp, ref n, full) == 0)
                {
                    int m = 512; var aumid = new StringBuilder(m);
                    var id = GetApplicationUserModelId(hp, ref m, aumid) == 0 ? aumid.ToString() : null;
                    var pkg = new Windows.Management.Deployment.PackageManager().FindPackageForUser("", full.ToString());
                    var entries = await pkg.GetAppListEntriesAsync();
                    var entry = entries.FirstOrDefault(e => e.AppUserModelId == id) ?? entries.FirstOrDefault();
                    if (entry != null)
                    {
                        using var st = (await entry.DisplayInfo.GetLogo(new Windows.Foundation.Size(64, 64)).OpenReadAsync()).AsStreamForRead();
                        using var ms = new MemoryStream(); await st.CopyToAsync(ms);
                        return "data:image/png;base64," + Convert.ToBase64String(TrimLogo(ms.ToArray()));
                    }
                }
            }
            catch { }
            finally { CloseHandle(hp); }
        IntPtr hi = IntPtr.Zero;
        foreach (var size in new[] { 1, 2, 0 }) // ICON_BIG, ICON_SMALL2, ICON_SMALL
            if (SendMessageTimeout(h, 0x007F, new IntPtr(size), IntPtr.Zero, 2, 200, out hi) != IntPtr.Zero && hi != IntPtr.Zero) break; // WM_GETICON, SMTO_ABORTIFHUNG
        if (hi == IntPtr.Zero) hi = GetClassLongPtr(h, -14); // GCLP_HICON
        if (hi == IntPtr.Zero) return null;
        using var bmp = Icon.FromHandle(hi).ToBitmap();
        using var o = new MemoryStream(); bmp.Save(o, ImageFormat.Png);
        return "data:image/png;base64," + Convert.ToBase64String(o.ToArray());
    }

    // Push the window list the moment it changes (open, close, show, hide, minimize, focus, title, cloak) instead of
    // waiting for the dock's next poll. Out-of-context WinEvents need a thread with a message loop.
    static volatile bool StartOpen;
    static long StartClosedAt;
    static WinEventProc WinEvt; // kept in a field so the GC does not collect the callback
    static int windowsDirty;
    static long lastListAt;
    static string lastWindows;
    static void WatchWindows()
    {
        new Thread(() =>
        {
            WinEvt = (_, ev, h, idObject, idChild, _, _) =>
            {
                if (idObject != 0 || idChild != 0 || h == IntPtr.Zero) return; // the window itself, not its parts
                // a video or game going fullscreen: tell the dock now, not at the next tick. Location changes come for every
                // moving window (child windows, animations): only the foreground window's own count.
                if (ev == 0x800B) { if (h == GetForegroundWindow()) CheckFullscreen(); return; }
                if (ev == 0x0003) CheckFullscreen();
                // most events in the system are about windows the dock never lists (tooltips, child and hidden windows):
                // destroy/hide/minimize/cloak matter only for a listed window, show/rename/uncloak for a listed or a new app window
                bool listed = Listed.Contains(h);
                if (ev is 0x8001 or 0x8003 or 0x0016 or 0x0017 or 0x8017 && !listed) return;
                if (ev is 0x8002 or 0x800C or 0x8018 && !listed && (GetAncestor(h, 2) != h || !IsAppWindow(h))) return;
                if (ev == 0x0003 && GetAncestor(h, 2) != h) return; // top-level only
                if (ev == 0x0003)
                {
                    GetWindowThreadProcessId(h, out var pid);
                    if (!IsOwn((int)pid)) LastFg = h;
                    var start = ExeName((int)pid) is { } x && (x.Equals("StartMenuExperienceHost.exe", StringComparison.OrdinalIgnoreCase) || x.Equals("SearchHost.exe", StringComparison.OrdinalIgnoreCase));
                    if (StartOpen && !start) StartClosedAt = Environment.TickCount64;
                    StartOpen = start;
                }
                if (Interlocked.Exchange(ref windowsDirty, 1) == 1) return;
                _ = Task.Run(async () =>
                {
                    // one update for a burst of events; a steady stream (a terminal spinner in its title) refreshes at most ~7 times a second.
                    // After a quiet spell the first event goes out on the next timer tick (~15 ms), so a switch shows on the dock at once.
                    await Task.Delay((int)Math.Clamp(150 - (Environment.TickCount64 - lastListAt), 1, 150));
                    windowsDirty = 0;
                    lastListAt = Environment.TickCount64;
                    var s = JsonSerializer.Serialize(ListWindows());
                    if (s == lastWindows) return;
                    lastWindows = s;
                    SendLine("{\"event\":\"windows\",\"data\":" + s + "}");
                });
            };
            foreach (var (a, b) in new (uint, uint)[] { (0x0003, 0x0003), (0x000B, 0x000B), (0x0016, 0x0017), (0x8001, 0x8003), (0x800B, 0x800C), (0x8017, 0x8018) })
                SetWinEventHook(a, b, IntPtr.Zero, WinEvt, 0, 0, 2); // FOREGROUND, MOVESIZEEND (a window dragged into a snap zone), MINIMIZE start/end, DESTROY/SHOW/HIDE, LOCATIONCHANGE/NAMECHANGE, CLOAKED/UNCLOAKED; SKIPOWNPROCESS
            while (GetMessage(out var msg, IntPtr.Zero, 0, 0) > 0) DispatchMessage(ref msg);
        }) { IsBackground = true }.Start();
    }

    // Sent only when the state (or the fullscreen window's rect) changes. Called on every move of any window, so the cheap
    // rect test comes first and the process lookup only for a window that really covers its monitor.
    // Per monitor, the topmost real window decides, whether or not it has the focus: a video on the second screen stays
    // fullscreen while the user clicks the main screen or the dock, and counts again once a window over it is minimized.
    static string lastFs = "";
    static readonly object FsLock = new();
    static object[] FsRects = [];
    static List<IntPtr> TopFullscreen()
    {
        var decided = new HashSet<IntPtr>(); var res = new List<IntPtr>();
        EnumWindows((h, _) => // top of the z-order first
        {
            if (!IsWindowVisible(h) || IsIconic(h)) return true;
            var ex = GetWindowLongPtr(h, -20).ToInt64();
            if ((ex & 0x20) != 0 || ((ex & 0x80) != 0 && (ex & 0x40000) == 0)) return true; // click-through overlays, tool windows
            DwmGetWindowAttribute(h, 14, out int cloaked, 4);
            if (cloaked != 0 || !GetWindowRect(h, out var r) || r.Right - r.Left < 100 || r.Bottom - r.Top < 100) return true; // hidden UWP, invisible stubs
            var mon = MonitorFromWindow(h, 0); // MONITOR_DEFAULTTONULL: parked off-screen
            if (mon == IntPtr.Zero || decided.Contains(mon)) return true;
            GetWindowThreadProcessId(h, out var pid);
            if (IsOwn((int)pid)) return true; // the dock itself
            bool fs = IsFullscreen(h);
            if (!fs && (ex & 0x8) != 0) return true; // a small always-on-top window (picture-in-picture) leaves the video fullscreen
            decided.Add(mon);
            if (fs) res.Add(h);
            return true;
        }, IntPtr.Zero);
        return res;
    }
    static void CheckFullscreen()
    {
        lock (FsLock)
        {
            var rs = TopFullscreen().Select(h => { GetWindowRect(h, out var r); return r; }).ToArray();
            var key = string.Join(";", rs.Select(r => $"{r.Left},{r.Top},{r.Right},{r.Bottom}"));
            if (key == lastFs) return;
            lastFs = key;
            FsRects = rs.Select(r => (object)new { x = r.Left, y = r.Top, width = r.Right - r.Left, height = r.Bottom - r.Top }).ToArray(); // physical px: main finds the monitor
            Send(new { @event = "fullscreen", data = new { fsRects = FsRects } });
        }
    }

    // peek thumbnails of just the asked windows (Electron's desktopCapturer grabs every window and took ~1 s).
    // Cropped to the DWM frame so the invisible resize borders do not show; minimized windows have nothing to draw.
    static Dictionary<string, string> Thumbs(IntPtr[] hs)
    {
        var res = new System.Collections.Concurrent.ConcurrentDictionary<string, string>();
        Parallel.ForEach(hs, h =>
        {
            try
            {
                if (IsIconic(h) || !GetWindowRect(h, out var wr)) return;
                if (DwmGetWindowRect(h, 9, out var fr, 16) != 0) fr = wr; // DWMWA_EXTENDED_FRAME_BOUNDS
                int w = fr.Right - fr.Left, ht = fr.Bottom - fr.Top;
                if (w < 8 || ht < 8) return;
                using var shot = new Bitmap(wr.Right - wr.Left, wr.Bottom - wr.Top, PixelFormat.Format32bppRgb);
                using (var g = Graphics.FromImage(shot)) { var dc = g.GetHdc(); var ok = PrintWindow(h, dc, 2); g.ReleaseHdc(dc); if (!ok) return; }
                double k = Math.Min(1, Math.Min(400.0 / w, 240.0 / ht));
                using var small = new Bitmap(Math.Max(1, (int)(w * k)), Math.Max(1, (int)(ht * k)), PixelFormat.Format24bppRgb);
                using (var g = Graphics.FromImage(small))
                {
                    g.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.HighQualityBilinear;
                    g.DrawImage(shot, new Rectangle(0, 0, small.Width, small.Height), fr.Left - wr.Left, fr.Top - wr.Top, w, ht, GraphicsUnit.Pixel);
                }
                using var ms = new MemoryStream();
                small.Save(ms, ImageFormat.Jpeg);
                res[h.ToString()] = "data:image/jpeg;base64," + Convert.ToBase64String(ms.ToArray());
            }
            catch { } // a window that closed mid-capture just has no thumbnail
        });
        return new(res);
    }

    static object Activate(IntPtr h, bool toggle)
    {
        if (toggle && h == LastFg && !IsIconic(h)) { ShowWindow(h, 6); LastFg = IntPtr.Zero; return "minimized"; } // SW_MINIMIZE
        if (IsIconic(h)) ShowWindow(h, 9); // SW_RESTORE
        // empty mouse input lifts the foreground lock (as PowerToys does); the old ALT trick left Alt stuck
        // when the new window was elevated and opened Firefox's menu bar
        mouse_event(0, 0, 0, 0, UIntPtr.Zero);
        SetForegroundWindow(h);
        LastFg = h;
        return "activated";
    }

    // ---------- processes ----------
    static async Task<object> TopProcs()
    {
        var t0 = new Dictionary<int, (string name, TimeSpan cpu)>();
        foreach (var p in Process.GetProcesses())
            try { t0[p.Id] = (p.ProcessName, p.TotalProcessorTime); } catch { }
        var sw = Stopwatch.StartNew();
        await Task.Delay(700);
        var cpu = new Dictionary<string, double>();
        var ram = new Dictionary<string, long>();
        foreach (var p in Process.GetProcesses())
        {
            try
            {
                if (p.Id == 0 || p.ProcessName == "Idle") continue;
                ram[p.ProcessName] = ram.GetValueOrDefault(p.ProcessName) + p.PrivateMemorySize64;
                if (t0.TryGetValue(p.Id, out var prev))
                    cpu[p.ProcessName] = cpu.GetValueOrDefault(p.ProcessName) + (p.TotalProcessorTime - prev.cpu).TotalMilliseconds;
            }
            catch { }
        }
        var ms = sw.Elapsed.TotalMilliseconds * Environment.ProcessorCount;
        return new
        {
            cpu = cpu.OrderByDescending(k => k.Value).Take(5).Select(k => new { name = k.Key, pct = Math.Round(k.Value / ms * 100, 1) }),
            ram = ram.OrderByDescending(k => k.Value).Take(5).Select(k => new { name = k.Key, bytes = k.Value })
        };
    }

    static object Temperature()
    {
        try
        {
            using var s = new ManagementObjectSearcher(@"root\CIMV2", "SELECT Temperature FROM Win32_PerfFormattedData_Counters_ThermalZoneInformation");
            foreach (ManagementObject o in s.Get()) { var k = Convert.ToDouble(o["Temperature"]); if (k > 200) return Math.Round(k - 273.15); }
        }
        catch { }
        try
        {
            using var s = new ManagementObjectSearcher(@"root\WMI", "SELECT CurrentTemperature FROM MSAcpi_ThermalZoneTemperature");
            foreach (ManagementObject o in s.Get()) return Math.Round(Convert.ToDouble(o["CurrentTemperature"]) / 10 - 273.15);
        }
        catch { }
        return null;
    }

    static long prevRx, prevTx; static DateTime prevNet;
    // how this PC is online: "ethernet" wins over "wifi" (like the Windows tray); virtual adapters (Hyper-V, VPN) have no gateway
    static string Link()
    {
        string link = null;
        foreach (var n in NetworkInterface.GetAllNetworkInterfaces())
        {
            if (n.OperationalStatus != OperationalStatus.Up || !n.GetIPProperties().GatewayAddresses.Any(g => !g.Address.Equals(System.Net.IPAddress.Any))) continue;
            if (n.NetworkInterfaceType == NetworkInterfaceType.Wireless80211) link ??= "wifi";
            else if (n.NetworkInterfaceType is NetworkInterfaceType.Ethernet or NetworkInterfaceType.GigabitEthernet or NetworkInterfaceType.FastEthernetT or NetworkInterfaceType.FastEthernetFx
                     && !n.Description.Contains("Virtual", StringComparison.OrdinalIgnoreCase)) return "ethernet";
        }
        return link;
    }
    static object NetRate()
    {
        long rx = 0, tx = 0;
        foreach (var n in NetworkInterface.GetAllNetworkInterfaces())
        {
            if (n.OperationalStatus != OperationalStatus.Up || n.NetworkInterfaceType == NetworkInterfaceType.Loopback) continue;
            var st = n.GetIPStatistics(); rx += st.BytesReceived; tx += st.BytesSent;
        }
        var now = DateTime.UtcNow; var dt = (now - prevNet).TotalSeconds;
        object r = prevNet == default || dt <= 0 ? new { down = 0.0, up = 0.0 } : new { down = Math.Max(0, (rx - prevRx) / dt), up = Math.Max(0, (tx - prevTx) / dt) };
        prevRx = rx; prevTx = tx; prevNet = now;
        return r;
    }

    // ---------- media ----------
    static GlobalSystemMediaTransportControlsSessionManager mgr;
    static string[] thumb; // { title|artist, base64 cover }
    static async Task<GlobalSystemMediaTransportControlsSession> Session()
    {
        mgr ??= await GlobalSystemMediaTransportControlsSessionManager.RequestAsync();
        return mgr.GetCurrentSession();
    }

    static async Task<object> Media(string have)
    {
        var s = await Session();
        if (s == null) return null;
        var p = await s.TryGetMediaPropertiesAsync();
        var pb = s.GetPlaybackInfo();
        var tl = s.GetTimelineProperties();
        var playing = pb.PlaybackStatus == GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing;
        var pos = tl.Position.TotalSeconds;
        if (playing) pos += (DateTimeOffset.Now - tl.LastUpdatedTime).TotalSeconds;
        var key = p.Title + "|" + p.Artist;
        var t = thumb;
        if (t?[0] != key)
        {
            string b64 = null;
            try
            {
                if (p.Thumbnail != null)
                {
                    using var st = (await p.Thumbnail.OpenReadAsync()).AsStreamForRead();
                    using var ms = new MemoryStream(); await st.CopyToAsync(ms);
                    b64 = Convert.ToBase64String(ms.ToArray());
                }
            }
            catch { }
            thumb = t = new[] { key, b64 }; // one reference: a parallel request never sees a new key with the old cover
        }
        // the cover (often 100+ KB of base64) goes only to a caller that does not have it yet: each dock passes its own `have`
        var kept = have == key;
        return new { title = p.Title, artist = p.Artist, album = p.AlbumTitle, app = s.SourceAppUserModelId, playing, position = Math.Min(pos, tl.EndTime.TotalSeconds), duration = tl.EndTime.TotalSeconds, thumbKey = key, kept, thumb = kept ? null : t[1] };
    }

    static async Task<object> MediaCmd(string action)
    {
        var s = await Session();
        if (s == null) return false;
        return action switch
        {
            "toggle" => await s.TryTogglePlayPauseAsync(),
            "next" => await s.TrySkipNextAsync(),
            "prev" => await s.TrySkipPreviousAsync(),
            _ => false
        };
    }

    // ---------- audio ----------
    // NAudio's FriendlyName walks the device's whole property store: ~190 ms a read, and the mixer polls every 4 s.
    // shortcut: a device renamed in Sound settings keeps its old name until the helper restarts
    static readonly System.Collections.Concurrent.ConcurrentDictionary<string, string> DevNames = new(), ExeDescs = new();
    static string DevName(MMDevice d) => DevNames.GetOrAdd(d.ID, _ => d.FriendlyName);
    static object Volume(DataFlow flow, JsonObject a)
    {
        using var en = new MMDeviceEnumerator();
        using var d = en.GetDefaultAudioEndpoint(flow, Role.Multimedia);
        var v = d.AudioEndpointVolume;
        if (a["level"] != null) v.MasterVolumeLevelScalar = (float)Math.Clamp(a["level"]!.GetValue<double>(), 0, 1);
        if (a["mute"] != null) v.Mute = a["mute"]!.GetValue<bool>();
        return new { name = DevName(d), level = Math.Round(v.MasterVolumeLevelScalar, 2), mute = v.Mute };
    }

    // EarTrumpet-style mixer: every active output with its master volume and one row per app playing on it (sessions grouped by exe).
    // Args: device (id) makes it the default output; dev (id) picks the output for level/mute; with app (key) they set that
    // app's sessions on it instead, and to (id) moves the app to that output.
    static object Audio(JsonObject a)
    {
        using var en = new MMDeviceEnumerator();
        if (a["device"] != null)
        {
            var pc = (IPolicyConfig)new PolicyConfigClient();
            for (int role = 0; role < 3; role++) pc.SetDefaultEndpoint(a["device"]!.ToString(), role); // console, multimedia, communications
        }
        string def, dev = a["dev"]?.ToString(), app = a["app"]?.ToString();
        using (var dd = en.GetDefaultAudioEndpoint(DataFlow.Render, Role.Multimedia)) def = dd.ID;
        var devs = en.EnumerateAudioEndPoints(DataFlow.Render, DeviceState.Active).ToList();
        var ids = devs.ToDictionary(d => d.ID, d => d.ID, StringComparer.OrdinalIgnoreCase);
        // Every session on every output. A session plays where it is; an idle one is filed under the output its app was moved
        // to (EarTrumpet does the same), else Windows leaves it behind on the old output and the app seems not to have moved.
        var all = new List<(string dev, string key, string name, string path, uint pid, bool active, AudioSessionControl s)>();
        foreach (var d in devs)
        {
            var mgr = d.AudioSessionManager;
            mgr.RefreshSessions();
            var ss = mgr.Sessions;
            for (int i = 0; i < ss.Count; i++)
            {
                var s = ss[i];
                if (s.State == NAudio.CoreAudioApi.Interfaces.AudioSessionState.AudioSessionStateExpired) continue;
                var active = s.State == NAudio.CoreAudioApi.Interfaces.AudioSessionState.AudioSessionStateActive;
                string key, name, path = null, shown = d.ID;
                uint pid = 0;
                if (s.IsSystemSoundsSession) { key = "system"; name = "Dźwięki systemowe"; }
                else
                {
                    pid = s.GetProcessID;
                    path = ExePath((int)pid);
                    key = path ?? "pid:" + pid;
                    string desc = null;
                    if (path != null) desc = ExeDescs.GetOrAdd(path, p => { try { return FileVersionInfo.GetVersionInfo(p).FileDescription; } catch { return null; } });
                    name = !string.IsNullOrWhiteSpace(desc) ? desc : path != null ? Path.GetFileNameWithoutExtension(path) : !string.IsNullOrEmpty(s.DisplayName) && !s.DisplayName.StartsWith("@") ? s.DisplayName : "Aplikacja " + pid;
                    if (!active && pid != 0 && PersistedOutput(pid) is string po && ids.TryGetValue(po, out var known)) shown = known;
                }
                all.Add((shown, key, name, path, pid, active, s));
            }
        }
        int failed = 0;
        if (dev != null && app == null && devs.FirstOrDefault(x => x.ID == dev) is MMDevice md)
        {
            if (a["level"] != null) md.AudioEndpointVolume.MasterVolumeLevelScalar = (float)Math.Clamp(a["level"]!.GetValue<double>(), 0, 1);
            if (a["mute"] != null) md.AudioEndpointVolume.Mute = a["mute"]!.GetValue<bool>();
        }
        else if (dev != null)
        {
            foreach (var x in all.Where(x => x.dev == dev && x.key == app))
            {
                if (a["level"] != null) x.s.SimpleAudioVolume.Volume = (float)Math.Clamp(a["level"]!.GetValue<double>(), 0, 1);
                if (a["mute"] != null) x.s.SimpleAudioVolume.Mute = a["mute"]!.GetValue<bool>();
            }
            // every process of the app on every output: multi-process apps (Discord, Firefox) keep idle sessions elsewhere
            var to = a["to"]?.ToString();
            if (to != null) failed = MoveApp(all.Where(x => x.key == app && x.pid != 0).Select(x => x.pid).Distinct(), to == def ? null : to);
        }
        // an app that plays somewhere is shown only where it plays, not also beside its idle leftovers
        var playing = all.Where(x => x.active).Select(x => x.key).ToHashSet();
        var devices = devs.Select(d =>
        {
            var v = d.AudioEndpointVolume;
            var r = new
            {
                id = d.ID, name = DevName(d), level = Math.Round(v.MasterVolumeLevelScalar, 2), mute = v.Mute,
                apps = all.Where(x => x.dev == d.ID).GroupBy(x => x.key).Where(g => g.Any(x => x.active) || !playing.Contains(g.Key))
                    .Select(g => { var x = g.First(); return new { key = g.Key, x.name, x.path, level = Math.Round(x.s.SimpleAudioVolume.Volume, 2), mute = x.s.SimpleAudioVolume.Mute }; })
                    .OrderBy(x => x.key == "system").ThenBy(x => x.name).ToArray()
            };
            d.Dispose();
            return r;
        }).OrderByDescending(x => x.id == def).ToArray();
        var main = devices.FirstOrDefault(x => x.id == def);
        return new { device = def, name = main?.name, level = main?.level ?? 0, mute = main?.mute ?? false, devices, failed };
    }

    // Per-app output (Settings > Sound > Volume mixer). Undocumented WinRT factory, the one EarTrumpet uses; this vtable is
    // Windows 10 21H2+ (IID ab3d4648…): IInspectable (6 slots), 19 methods, then Set (25) and GetPersistedDefaultAudioEndpoint (26).
    // A null device id hands the app back to the default output. The factory lives for the helper's lifetime.
    [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int SetPersistedFn(IntPtr self, uint pid, int flow, int role, IntPtr dev);
    [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int GetPersistedFn(IntPtr self, uint pid, int flow, int role, out IntPtr dev);
    [DllImport("combase.dll", CharSet = CharSet.Unicode)] static extern int WindowsCreateString(string s, int len, out IntPtr h);
    [DllImport("combase.dll")] static extern int WindowsDeleteString(IntPtr h);
    [DllImport("combase.dll")] static extern IntPtr WindowsGetStringRawBuffer(IntPtr h, out int len);
    [DllImport("combase.dll")] static extern int RoGetActivationFactory(IntPtr cls, ref Guid iid, out IntPtr factory);
    const string MmdevPrefix = @"\\?\SWD#MMDEVAPI#", RenderSuffix = "#{e6327cad-dcec-4949-ae8a-991e976a79d2}";
    static readonly Lazy<(IntPtr f, SetPersistedFn set, GetPersistedFn get)> AudioPolicy = new(() =>
    {
        const string cn = "Windows.Media.Internal.AudioPolicyConfig";
        var iid = new Guid("ab3d4648-e242-459f-b02f-541c70306324");
        WindowsCreateString(cn, cn.Length, out var hc);
        try
        {
            Marshal.ThrowExceptionForHR(RoGetActivationFactory(hc, ref iid, out var f));
            var vt = Marshal.ReadIntPtr(f);
            return (f, Marshal.GetDelegateForFunctionPointer<SetPersistedFn>(Marshal.ReadIntPtr(vt, 25 * IntPtr.Size)),
                Marshal.GetDelegateForFunctionPointer<GetPersistedFn>(Marshal.ReadIntPtr(vt, 26 * IntPtr.Size)));
        }
        finally { WindowsDeleteString(hc); }
    });
    // Returns how many processes Windows refused; the rest still move.
    static int MoveApp(IEnumerable<uint> pids, string to)
    {
        var (f, set, _) = AudioPolicy.Value;
        var hd = IntPtr.Zero;
        if (to != null) { var s = MmdevPrefix + to + RenderSuffix; WindowsCreateString(s, s.Length, out hd); }
        try { return pids.Count(pid => set(f, pid, 0, 1, hd) < 0 | set(f, pid, 0, 0, hd) < 0); } // render; multimedia, console
        finally { WindowsDeleteString(hd); }
    }
    // The output an app was moved to, as an MMDevice id; null when it follows the default output.
    static string PersistedOutput(uint pid)
    {
        try
        {
            var (f, _, get) = AudioPolicy.Value;
            if (get(f, pid, 0, 1, out var h) < 0 || h == IntPtr.Zero) return null; // role: eMultimedia|eConsole, as EarTrumpet
            try
            {
                var s = Marshal.PtrToStringUni(WindowsGetStringRawBuffer(h, out var n), n);
                if (s.StartsWith(MmdevPrefix, StringComparison.OrdinalIgnoreCase)) s = s[MmdevPrefix.Length..];
                if (s.EndsWith(RenderSuffix, StringComparison.OrdinalIgnoreCase)) s = s[..^RenderSuffix.Length];
                return s;
            }
            finally { WindowsDeleteString(h); }
        }
        catch { return null; }
    }

    // Undocumented but stable since Vista: the only way to change the default audio device (what EarTrumpet and the Sound panel use).
    [ComImport, Guid("870af99c-171d-4f9e-af0d-e63df40c2bc9")] class PolicyConfigClient { }
    [ComImport, Guid("f8679f50-850a-41cf-9c72-430f290290c8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IPolicyConfig
    {
        void _0(); void _1(); void _2(); void _3(); void _4(); void _5(); void _6(); void _7(); void _8(); void _9(); // slots before SetDefaultEndpoint, never called
        [PreserveSig] int SetDefaultEndpoint([MarshalAs(UnmanagedType.LPWStr)] string id, int role);
    }

    // Energy saver (Windows 11 24H2+). WinRT's EnergySaverStatus and SYSTEM_POWER_STATUS miss the standard level,
    // so the state comes from GUID_ENERGY_SAVER_STATUS (0 off, 1 standard, 2 high; registration delivers it at once).
    // Switching it has no public API: Settings and Quick Settings publish DWORD 1 (on) / 2 (off) to this WNF state name.
    // Checked on this machine (build 26300): both directions switch and read back.
    static volatile int SaverState = -1;
    static PowerNotify SaverCb; // kept so the GC does not collect the callback
    static void WatchSaver()
    {
        var g = new Guid("550e8400-e29b-41d4-a716-446655440000");
        SaverCb = (_, type, s) =>
        {
            if (type != 0x8013) return 0; // PBT_POWERSETTINGCHANGE
            var v = Marshal.ReadInt32(s, 20); // POWERBROADCAST_SETTING: GUID (16), DataLength (4), Data
            var changed = SaverState >= 0 && (v > 0) != (SaverState > 0);
            SaverState = v;
            if (changed) Send(new { @event = "saver", data = v > 0 });
            return 0;
        };
        var p = new DEVICE_NOTIFY_SUBSCRIBE_PARAMETERS { Callback = SaverCb };
        try { PowerSettingRegisterNotification(ref g, 2, ref p, out _); } catch { } // DEVICE_NOTIFY_CALLBACK; older Windows: state stays unknown
    }
    static async Task<object> Saver(bool? on)
    {
        if (on != null && (SaverState > 0) != on.Value)
        {
            uint v = on.Value ? 1u : 2u;
            RtlPublishWnfStateData(0x41C6013DA3BC3075UL, IntPtr.Zero, ref v, 4, IntPtr.Zero);
            for (int i = 0; i < 20 && (SaverState > 0) != on.Value; i++) await Task.Delay(50); // wait for Windows to confirm
        }
        return new { on = SaverState > 0, known = SaverState >= 0 };
    }
    delegate uint PowerNotify(IntPtr ctx, uint type, IntPtr setting);
    struct DEVICE_NOTIFY_SUBSCRIBE_PARAMETERS { public PowerNotify Callback; public IntPtr Context; }
    [DllImport("powrprof")] static extern uint PowerSettingRegisterNotification(ref Guid g, uint flags, ref DEVICE_NOTIFY_SUBSCRIBE_PARAMETERS p, out IntPtr h);
    [DllImport("ntdll")] static extern int RtlPublishWnfStateData(ulong name, IntPtr type, ref uint buf, int len, IntPtr scope);

    // ---------- display / theme / radios / dnd ----------
    static object Brightness(int? set)
    {
        try
        {
            if (set != null)
            {
                using var m = new ManagementObjectSearcher(@"root\WMI", "SELECT * FROM WmiMonitorBrightnessMethods");
                foreach (ManagementObject o in m.Get()) o.InvokeMethod("WmiSetBrightness", new object[] { 1u, (byte)Math.Clamp(set.Value, 0, 100) });
            }
            using var s = new ManagementObjectSearcher(@"root\WMI", "SELECT CurrentBrightness FROM WmiMonitorBrightness");
            foreach (ManagementObject o in s.Get()) return Convert.ToInt32(o["CurrentBrightness"]);
        }
        catch { }
        return null; // external monitors without DDC/WMI support
    }

    const string PersonalizeKey = @"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize";
    static object Theme(bool? light)
    {
        using var k = Registry.CurrentUser.CreateSubKey(PersonalizeKey);
        if (light != null)
        {
            k.SetValue("AppsUseLightTheme", light.Value ? 1 : 0, RegistryValueKind.DWord);
            k.SetValue("SystemUsesLightTheme", light.Value ? 1 : 0, RegistryValueKind.DWord);
            SendMessageTimeout(new IntPtr(0xffff), 0x1A, IntPtr.Zero, "ImmersiveColorSet", 2, 1000, out _);
        }
        return new { light = Convert.ToInt32(k.GetValue("AppsUseLightTheme", 1)) == 1 };
    }

    static async Task<object> Radios(string kind, bool? on)
    {
        await Radio.RequestAccessAsync();
        var list = await Radio.GetRadiosAsync();
        if (kind != null && on != null)
            foreach (var r in list.Where(r => r.Kind.ToString().Equals(kind, StringComparison.OrdinalIgnoreCase)))
                await r.SetStateAsync(on.Value ? RadioState.On : RadioState.Off);
        return list.Select(r => new { kind = r.Kind.ToString(), name = r.Name, on = r.State == RadioState.On });
    }

    // shortcut: toggles the global "show notifications" switch; Windows 11 Focus/DND has no public API.
    static object Dnd(bool? on)
    {
        using var k = Registry.CurrentUser.CreateSubKey(@"Software\Microsoft\Windows\CurrentVersion\PushNotifications");
        if (on != null) k.SetValue("ToastEnabled", on.Value ? 0 : 1, RegistryValueKind.DWord);
        return new { on = Convert.ToInt32(k.GetValue("ToastEnabled", 1)) == 0 };
    }

    static object Layout()
    {
        var tid = GetWindowThreadProcessId(LastFg, out _);
        var lcid = GetKeyboardLayout(tid).ToInt64() & 0xffff;
        try { var c = new CultureInfo((int)lcid); return new { code = c.TwoLetterISOLanguageName.ToUpperInvariant(), name = c.DisplayName }; }
        catch { return new { code = "?", name = lcid.ToString() }; }
    }

    static object Recycle()
    {
        var i = new SHQUERYRBINFO { cbSize = Marshal.SizeOf<SHQUERYRBINFO>() };
        SHQueryRecycleBin(null, ref i);
        return new { items = i.i64NumItems, bytes = i.i64Size };
    }

    static readonly Dictionary<string, byte> Vk = new()
    {
        ["win"] = 0x5B, ["ctrl"] = 0x11, ["shift"] = 0x10, ["alt"] = 0x12, ["space"] = 0x20, ["tab"] = 0x09, ["esc"] = 0x1B, ["enter"] = 0x0D,        ["play"] = 0xB3, ["next"] = 0xB0, ["prev"] = 0xB1, ["volup"] = 0xAF, ["voldown"] = 0xAE, ["mute"] = 0xAD, ["prtsc"] = 0x2C,
    };
    static void SendKeys(string combo)
    {
        var keys = combo.ToLowerInvariant().Split('+').Select(k => Vk.TryGetValue(k, out var v) ? v : (byte)char.ToUpperInvariant(k[0])).ToArray();
        foreach (var k in keys) keybd_event(k, 0, 0, UIntPtr.Zero);
        foreach (var k in keys.Reverse()) keybd_event(k, 0, 2, UIntPtr.Zero);
    }

    // ---------- small win32 helpers ----------
    static string WindowText(IntPtr h) { var sb = new StringBuilder(512); GetWindowText(h, sb, sb.Capacity); return sb.ToString(); }
    static string ClassName(IntPtr h) { var sb = new StringBuilder(256); GetClassName(h, sb, sb.Capacity); return sb.ToString(); }
    static string ExePath(int pid)
    {
        var h = OpenProcess(0x1000, false, pid); // PROCESS_QUERY_LIMITED_INFORMATION
        if (h == IntPtr.Zero) return null;
        try { var sb = new StringBuilder(1024); int n = sb.Capacity; return QueryFullProcessImageName(h, 0, sb, ref n) ? sb.ToString() : null; }
        finally { CloseHandle(h); }
    }
    static string ExeName(int pid) { var p = ExePath(pid); return p == null ? null : Path.GetFileName(p); }

    delegate bool EnumProc(IntPtr h, IntPtr l);
    [ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IPropertyStore
    {
        [PreserveSig] int GetCount(out uint n);
        [PreserveSig] int GetAt(uint i, out PROPERTYKEY k);
        [PreserveSig] int GetValue(ref PROPERTYKEY k, out PROPVARIANT v);
        [PreserveSig] int SetValue(ref PROPERTYKEY k, ref PROPVARIANT v);
        [PreserveSig] int Commit();
    }
    [StructLayout(LayoutKind.Sequential)] struct PROPERTYKEY { public Guid fmtid; public uint pid; }
    [StructLayout(LayoutKind.Sequential)] struct PROPVARIANT { public ushort vt, r1, r2, r3; public IntPtr p, p2; }
    [DllImport("shell32")] static extern int SHGetPropertyStoreForWindow(IntPtr h, ref Guid iid, out IPropertyStore ps);
    [DllImport("ole32")] static extern int PropVariantClear(ref PROPVARIANT v);
    delegate void WinEventProc(IntPtr hook, uint ev, IntPtr h, int idObject, int idChild, uint thread, uint time);
    [StructLayout(LayoutKind.Sequential)] struct MSG { public IntPtr hwnd; public uint message; public IntPtr wParam, lParam; public uint time; public int x, y; }
    [DllImport("user32")] static extern IntPtr SetWinEventHook(uint min, uint max, IntPtr mod, WinEventProc proc, uint pid, uint tid, uint flags);
    [DllImport("user32")] static extern int GetMessage(out MSG m, IntPtr h, uint min, uint max);
    [DllImport("user32")] static extern IntPtr DispatchMessage(ref MSG m);
    [DllImport("user32")] static extern IntPtr GetAncestor(IntPtr h, uint flags);
    [DllImport("user32")] static extern IntPtr SendMessageTimeout(IntPtr h, uint msg, IntPtr w, IntPtr l, uint flags, uint ms, out IntPtr result);
    [DllImport("user32", EntryPoint = "GetClassLongPtrW")] static extern IntPtr GetClassLongPtr(IntPtr h, int i);
    [DllImport("kernel32", CharSet = CharSet.Unicode)] static extern int GetPackageFullName(IntPtr hProcess, ref int len, StringBuilder name);
    [DllImport("kernel32", CharSet = CharSet.Unicode)] static extern int GetApplicationUserModelId(IntPtr hProcess, ref int len, StringBuilder id);
    [StructLayout(LayoutKind.Sequential)] struct RECT { public int Left, Top, Right, Bottom; }
    [StructLayout(LayoutKind.Sequential)] struct MONITORINFO { public int cbSize; public RECT rcMonitor, rcWork; public uint dwFlags; }
    [StructLayout(LayoutKind.Sequential)] struct APPBARDATA { public uint cbSize; public IntPtr hWnd; public uint uCallbackMessage, uEdge; public RECT rc; public IntPtr lParam; }
    [StructLayout(LayoutKind.Sequential)] struct LASTINPUTINFO { public uint cbSize, dwTime; }
    [StructLayout(LayoutKind.Sequential)] struct SHQUERYRBINFO { public int cbSize; public long i64Size, i64NumItems; }

    [DllImport("user32")] static extern bool SetProcessDpiAwarenessContext(IntPtr ctx);
    [DllImport("user32")] static extern IntPtr FindWindow(string c, string w);
    [DllImport("user32")] static extern IntPtr FindWindowEx(IntPtr p, IntPtr after, string c, string w);
    [DllImport("user32")] static extern bool ShowWindow(IntPtr h, int cmd);
    [DllImport("user32")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags);
    [DllImport("user32")] static extern bool IsIconic(IntPtr h);
    [DllImport("user32")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32")] static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
    [DllImport("user32", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
    [DllImport("user32", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
    [DllImport("user32")] static extern bool GetWindowRect(IntPtr h, out RECT r);
    [DllImport("user32")] static extern IntPtr MonitorFromWindow(IntPtr h, uint flags);
    [DllImport("user32")] static extern bool IsWindowArranged(IntPtr h);
    [DllImport("user32")] static extern bool GetMonitorInfo(IntPtr m, ref MONITORINFO mi);
    [DllImport("user32")] static extern bool EnumWindows(EnumProc cb, IntPtr l);
    [DllImport("user32")] static extern IntPtr GetWindow(IntPtr h, uint cmd);
    [DllImport("user32", EntryPoint = "GetWindowLongPtrW")] static extern IntPtr GetWindowLongPtr(IntPtr h, int i);
    [DllImport("user32", EntryPoint = "SetWindowLongPtrW")] static extern IntPtr SetWindowLongPtr(IntPtr h, int i, IntPtr v);
    [DllImport("user32")] static extern bool SetLayeredWindowAttributes(IntPtr h, uint key, byte alpha, uint flags);
    [DllImport("user32")] static extern bool PrintWindow(IntPtr h, IntPtr dc, uint flags);
    [DllImport("user32")] static extern bool GetCursorPos(out POINT p);
    [DllImport("user32")] static extern bool SetCursorPos(int x, int y);
    [DllImport("user32")] static extern void mouse_event(uint f, int dx, int dy, uint data, UIntPtr extra);
    [StructLayout(LayoutKind.Sequential)] struct POINT { public int X, Y; }
    [DllImport("user32")] static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
    [DllImport("user32")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
    [DllImport("user32")] static extern bool GetLastInputInfo(ref LASTINPUTINFO i);
    [DllImport("user32")] static extern IntPtr GetKeyboardLayout(uint tid);
    [DllImport("user32", CharSet = CharSet.Unicode)] static extern bool SystemParametersInfo(uint a, uint p, string v, uint f);
    [DllImport("user32")] static extern bool SystemParametersInfo(uint a, uint p, ref RECT v, uint f);
    [DllImport("user32", CharSet = CharSet.Unicode)] static extern IntPtr SendMessageTimeout(IntPtr h, uint m, IntPtr w, string l, uint f, uint t, out IntPtr r);
    [DllImport("dwmapi")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int size);
    [DllImport("dwmapi", EntryPoint = "DwmGetWindowAttribute")] static extern int DwmGetWindowRect(IntPtr h, int a, out RECT v, int size);
    [DllImport("shell32")] static extern uint SHAppBarMessage(uint msg, ref APPBARDATA d);
    [DllImport("shell32", CharSet = CharSet.Unicode)] static extern int SHQueryRecycleBin(string root, ref SHQUERYRBINFO i);
    [DllImport("shell32", CharSet = CharSet.Unicode)] static extern int SHEmptyRecycleBin(IntPtr h, string root, uint flags);
    [DllImport("kernel32")] static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
    [DllImport("kernel32")] static extern bool CloseHandle(IntPtr h);
    [DllImport("psapi")] static extern bool EmptyWorkingSet(IntPtr h);
    // nimbar's own Electron processes (pids from main): idle pages go to the standby list and fault back cheaply if needed
    static int TrimProcs(JsonArray pids) => pids.Count(x =>
    {
        var h = OpenProcess(0x0100 | 0x1000, false, x!.GetValue<int>()); // PROCESS_SET_QUOTA | PROCESS_QUERY_LIMITED_INFORMATION
        if (h == IntPtr.Zero) return false;
        try { return EmptyWorkingSet(h); } finally { CloseHandle(h); }
    });
    [DllImport("kernel32", CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr h, int f, StringBuilder s, ref int n);
}
