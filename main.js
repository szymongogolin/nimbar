// nimbar main process: dock window, helper bridge, local store, secrets, HTTP proxy.
const { app, BrowserWindow, ipcMain, screen, shell, safeStorage, dialog, net } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn } = require('child_process');
const v8 = require('v8'), vm = require('vm'), crypto = require('crypto');
const screentime = require('./lib/screentime');
const aiLocal = require('./lib/ai-local');
const secretsLib = require('./lib/secrets');
const hit = require('./lib/hit');

if (!app.requestSingleInstanceLock()) app.quit();
// a small dock needs no GPU acceleration: software compositing draws it fine and the GPU process shrinks by ~100 MB
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('disable-features', 'SpareRendererForSitePerProcess,HardwareMediaKeyHandling,MediaSessionService');
// run the (software) GPU compositor and the network service as threads of the main process: two processes fewer, ~25 MB.
// The network service then also serves main's net.fetch (widget HTTP, AI limits) without a process of its own.
app.commandLine.appendSwitch('in-process-gpu');
app.commandLine.appendSwitch('enable-features', 'NetworkServiceInProcess2');

const DATA = app.getPath('userData');
const STORE = path.join(DATA, 'store.json');
const SECRETS = path.join(DATA, 'secrets.json');
const KEEP_TASKBAR = process.argv.includes('--keep-taskbar');
// tile heights; M + 12 = 48 DIP = the Windows 11 taskbar. shortcut: assumes the default taskbar, not the "smaller buttons" option
const SIZES = { S: 30, M: 36, L: 40, XL: 44 };
const PANEL_SPACE = 600;

const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
function writeJsonAtomic(f, v) { const t = f + '.tmp'; fs.writeFileSync(t, JSON.stringify(v)); fs.renameSync(t, f); }

let store = readJson(STORE, {});
let secrets = readJson(SECRETS, {});
let saveTimer;
const saveStore = () => { clearTimeout(saveTimer); saveTimer = setTimeout(() => writeJsonAtomic(STORE, store), 400); };
// screen time ticks every second: writing the whole store that often kept the disk (and Defender) busy for nothing.
// shortcut: a crash loses up to 30 s of screen time
let screenTimer;
const saveScreen = () => { screenTimer ??= setTimeout(() => { screenTimer = null; writeJsonAtomic(STORE, store); }, 30000); };
const settings = () => ({ size: 'M', edge: 'bottom', hideTaskbar: true, ...(store.settings || {}) });

// ---------- helper bridge ----------
let helper, hbuf = '', hseq = 0, quitting = false;
const hwait = new Map();
function startHelper() {
  const exe = app.isPackaged
    ? path.join(process.resourcesPath, 'helper', 'nimbar-helper.exe')
    : path.join(__dirname, 'bin', 'helper', 'nimbar-helper.exe');
  if (!fs.existsSync(exe)) return console.warn('nimbar-helper.exe missing: run "npm run build:helper"');
  // detached: keeps the helper out of libuv's kill-on-close job, so it outlives a crash long enough to restore the taskbar
  helper = spawn(exe, [String(process.pid)], { windowsHide: true, detached: true });
  for (const w of docks.values()) w.lastBar = null; // a fresh helper holds no AppBar yet
  helper.stdout.setEncoding('utf8');
  helper.stdout.on('data', d => {
    hbuf += d;
    let i;
    while ((i = hbuf.indexOf('\n')) >= 0) {
      const line = hbuf.slice(0, i); hbuf = hbuf.slice(i + 1);
      let m; try { m = JSON.parse(line); } catch { continue; }
      if (m.event) { onHelperEvent(m.event, m.data); continue; }
      const w = hwait.get(m.id);
      if (w) { hwait.delete(m.id); m.ok ? w.res(m.result) : w.rej(new Error(m.error)); }
    }
  });
  helper.on('exit', () => {
    helper = null;
    for (const w of hwait.values()) w.rej(new Error('helper exited'));
    hwait.clear();
    if (!quitting) setTimeout(startHelper, 2000);
  });
  applyTaskbar();
}
function hcall(cmd, args = {}) {
  if (!helper) return Promise.reject(new Error('helper not running'));
  return new Promise((res, rej) => {
    const id = ++hseq;
    hwait.set(id, { res, rej });
    helper.stdin.write(JSON.stringify({ id, cmd, args }) + '\n');
    setTimeout(() => { if (hwait.delete(id)) rej(new Error('timeout')); }, 12000);
  });
}
const hideTaskbarOn = () => settings().hideTaskbar && !KEEP_TASKBAR;
function applyTaskbar() { if (helper) hcall('taskbar', { hide: hideTaskbarOn() }).catch(() => {}); }

function onHelperEvent(ev, data) {
  if (ev === 'windows') return sendAll('windows', data); // pushed by the helper the moment windows change
  if (ev === 'saver') return sendAll('saver', data); // energy saver switched (from the dock or Quick Settings)
  if (ev === 'fullscreen') return setFullscreen(data); // pushed the moment a window goes fullscreen or back
  if (ev !== 'tick') return;
  store.screen = screentime.addTick(store.screen || {}, new Date(), data.exe, data.idleMs);
  saveScreen();
  setFullscreen(data); // the tick re-checks it every second too, in case an event was missed
  for (const [id, w] of docks) {
    // after sleep or a lock screen Windows can push the window into the work area or up to the top; put it back
    if (!w.fsHidden) { const d = displayOf(id), g = d && geometry(d), b = w.getBounds(); if (g && ['x', 'y', 'width', 'height'].some(k => Math.abs(b[k] - g[k]) > 2)) placeWindow(id); }
  }
  for (const w of docks.values()) if (!w.fsHidden) w.webContents.send('tick', data); // a hidden dock needs no per-second wake-up
}
// A fullscreen window (game, video) hides only the dock on its own monitor. The dock fades out first and the window
// hides after it (a hidden window keeps fullscreen video on its fast path); coming back, it shows and fades in.
const FS_FADE = 180; // ms, the .fs-out transition in style.css
function setFullscreen(data) {
  const fsDisplays = new Set((data.fsRects || []).map(r => screen.getDisplayMatching(screen.screenToDipRect(null, r)).id));
  for (const [id, w] of docks) {
    const hide = fsDisplays.has(id);
    if (hide === !!w.fsHidden) continue;
    w.fsHidden = hide;
    clearTimeout(w.fsTimer);
    if (hide) { w.webContents.send('fullscreen', true); w.fsTimer = setTimeout(() => w.hide(), FS_FADE); }
    else { w.showInactive(); w.webContents.send('fullscreen', false); startPoll(); }
  }
}

// ---------- dock windows: one per monitor, the primary one first ----------
const docks = new Map(); // display id -> BrowserWindow
// Click-through (idea from Lucent): each renderer reports its clickable rects (core.js sendHit) and this loop checks the
// cursor against them. Electron's setIgnoreMouseEvents forward mode would install a global WH_MOUSE_LL hook on
// main's thread instead, so every mouse move in Windows waited for main (the mouse lagged while main read AI transcripts).
let pollTimer = null, lastPt = null;
function pollCursor() {
  pollTimer = null;
  const pt = screen.getCursorScreenPoint(), still = lastPt?.x === pt.x && lastPt?.y === pt.y;
  lastPt = pt;
  let live = false, every = 100;
  for (const w of docks.values()) {
    if (w.fsHidden || w.isDestroyed()) continue;
    live = true;
    const b = w.getBounds(), on = !!w.capture || hit.inside(w.hit || [], pt, b);
    if (on !== !!w.interactive) { w.interactive = on; w.setIgnoreMouseEvents(!on); w.webContents.send('hover', on); }
    // ~60 Hz while the cursor moves near the clickable parts, so the dock reacts on the first frame; 30 Hz over the rest
    // of the window (and for a cursor resting near the dock), so a flick to the screen edge is still caught before its click.
    // Main's timers tick every 15.6 ms (measured: setTimeout 16 → 31 ms, 33 → 47 ms), hence 15 and 31.
    if (!still && (on || hit.near(w.hit || [], pt, b, 160))) every = 15;
    else if (hit.inside([[0, 0, b.width, b.height]], pt, b)) every = Math.min(every, 31);
  }
  if (live) pollTimer = setTimeout(pollCursor, every); // none while every dock is hidden for a fullscreen app
}
const startPoll = () => { if (!pollTimer) pollCursor(); };
let primaryId = null;
const sendAll = (ch, data) => { for (const w of docks.values()) w.webContents.send(ch, data); };
const displayOf = id => screen.getAllDisplays().find(d => d.id === id);
const hwndOf = w => w.getNativeWindowHandle().readBigUInt64LE().toString();
function geometry(d) {
  const s = settings();
  const area = hideTaskbarOn() ? d.bounds : d.workArea;
  const dockH = SIZES[s.size] + 12; // tile + 2x4px dock padding + 2px gap at the screen edge + 2px gap to windows above (--dock in style.css)
  const h = dockH + PANEL_SPACE;
  return { x: area.x, width: area.width, height: h, y: s.edge === 'top' ? area.y : area.y + area.height - h, dockH, display: d };
}
function placeWindow(id) {
  const w = docks.get(id), d = displayOf(id);
  if (!w || !d) return;
  const g = geometry(d);
  w.setBounds({ x: g.x, y: g.y, width: g.width, height: g.height });
  // Reserve screen space so maximized windows stop at the dock (helper subtracts the hidden taskbar's own strip).
  const key = hideTaskbarOn() ? `${settings().edge}:${g.dockH}:${d.scaleFactor}` : 'none';
  if (!helper || key === w.lastBar) return;
  w.lastBar = key;
  if (key === 'none') hcall('appbarRemove', { hwnd: hwndOf(w) }).catch(() => {});
  else hcall('appbar', { hwnd: hwndOf(w), edge: settings().edge, height: Math.round(g.dockH * d.scaleFactor) })
    .then(r => process.env.NIMBAR_DEBUG && console.log('appbar', JSON.stringify(r))).catch(e => console.warn('appbar', e.message));
}
const placeAll = () => { for (const id of docks.keys()) placeWindow(id); };
function createWindow(d) {
  const w = new BrowserWindow({
    transparent: true, frame: false, resizable: false, movable: false, skipTaskbar: true, alwaysOnTop: true,
    hasShadow: false, show: false, title: 'nimbar', backgroundColor: '#00000000',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false },
  });
  docks.set(d.id, w);
  w.setAlwaysOnTop(true, 'pop-up-menu');
  w.setIgnoreMouseEvents(true);
  startPoll();
  placeWindow(d.id);
  setTimeout(() => placeWindow(d.id), 1500); // helper may start after the window; register the AppBar once it is up
  // the primary dock alone shows notifications, so they don't pop up once per monitor
  w.loadFile(path.join(__dirname, 'renderer', 'index.html'), { query: d.id === primaryId ? { primary: '1' } : {} });
  w.once('ready-to-show', () => { w.showInactive(); if (process.env.NIMBAR_DEBUG) console.log('shown', d.id, JSON.stringify(w.getBounds()), 'hwnd', hwndOf(w)); });
  w.on('blur', () => w.webContents.send('blur'));
  w.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  w.webContents.on('will-navigate', e => e.preventDefault());
  // restoring the taskbar on quit fires display-metrics-changed after the windows are gone
  w.on('closed', () => { if (docks.get(d.id) === w) docks.delete(d.id); });
}
// one dock per connected monitor; a monitor that goes away takes its dock (and AppBar) with it
function syncDocks() {
  if (quitting) return;
  const ds = screen.getAllDisplays(), prim = screen.getPrimaryDisplay().id;
  for (const [id, w] of docks) if (!ds.some(d => d.id === id) || (id === prim) !== (id === primaryId)) { hcall('appbarRemove', { hwnd: hwndOf(w) }).catch(() => {}); w.destroy(); docks.delete(id); }
  primaryId = prim;
  for (const d of [...ds].sort((a, b) => (b.id === prim) - (a.id === prim))) if (!docks.has(d.id)) createWindow(d);
  placeAll();
}
function createWindows() {
  syncDocks();
  screen.on('display-metrics-changed', placeAll);
  screen.on('display-added', syncDocks);
  screen.on('display-removed', syncDocks);
}

// ---------- system stats ----------
let prevCpu = os.cpus();
function cpuLoad() {
  const now = os.cpus();
  let idle = 0, total = 0;
  now.forEach((c, i) => {
    const p = prevCpu[i]?.times || c.times;
    const t = k => c.times[k] - p[k];
    const tot = t('user') + t('nice') + t('sys') + t('idle') + t('irq');
    idle += t('idle'); total += tot;
  });
  prevCpu = now;
  return total > 0 ? Math.round((1 - idle / total) * 100) : 0;
}

// ---------- IPC ----------
const HELPER_BLOCK = new Set(['taskbar', 'appbar', 'appbarRemove', 'trimProcs']);
function getSecret(k) {
  const v = secrets[k];
  if (!v) return null;
  try { return safeStorage.decryptString(Buffer.from(v, 'base64')); } catch { return null; }
}
const iconCache = new Map(); // the renderer also keeps icons across restarts (apps.js), so known apps never get here

ipcMain.handle('store:get', () => ({ ...store, screen: undefined }));
ipcMain.handle('store:set', (e, k, v) => {
  if (k === 'screen') return false; // owned by the main process
  store[k] = v; saveStore();
  // every monitor's dock keeps its own copy of the state; the others take the change, or their next save would undo it
  for (const w of docks.values()) if (w.webContents !== e.sender) w.webContents.send('store', { k, v });
  if (k === 'settings') {
    applyTaskbar(); placeAll();
    applyLogin(); // fixed Run-key name 'nimbar', so build/installer.nsh can remove it
  }
  return true;
});
ipcMain.handle('screen:get', () => store.screen || {});
ipcMain.handle('secret:list', () => Object.keys(secrets));
ipcMain.handle('secret:set', (_, k, v) => {
  if (!/^[\w.-]+$/.test(k)) throw new Error('bad key name');
  if (v) secrets[k] = safeStorage.encryptString(String(v)).toString('base64'); else delete secrets[k];
  writeJsonAtomic(SECRETS, secrets);
  return Object.keys(secrets);
});
ipcMain.handle('http', async (_, req) => {
  const url = new URL(req.url);
  if (url.protocol !== 'https:') throw new Error('only https URLs');
  const subst = s => secretsLib.substitute(s, url.hostname, getSecret);
  const headers = Object.fromEntries(Object.entries(req.headers || {}).map(([k, v]) => [k, subst(v)]));
  // net.fetch (Chromium's stack), not Node's fetch: loading undici cost the main process ~38 MB
  const r = await net.fetch(subst(req.url), { method: req.method || 'GET', headers, body: subst(req.body), signal: AbortSignal.timeout(15000) });
  return { status: r.status, ok: r.ok, text: await r.text() };
});
ipcMain.handle('helper', (_, cmd, args) => {
  if (HELPER_BLOCK.has(cmd)) throw new Error('not allowed');
  return hcall(cmd, args);
});
ipcMain.handle('sys', () => {
  let disk = null;
  try { const s = fs.statfsSync(process.env.SystemDrive ? process.env.SystemDrive + '\\' : 'C:\\'); disk = { total: s.blocks * s.bsize, free: s.bavail * s.bsize }; } catch {}
  return { cpu: cpuLoad(), mem: { total: os.totalmem(), free: os.freemem() }, disk, uptime: os.uptime(), cores: os.cpus().length };
});
ipcMain.handle('open', (_, target) => {
  if (/^(https?|mailto|ms-settings|ms-screenclip|ms-actioncenter|shell|whatsapp):/i.test(target)) return shell.openExternal(target);
  if (/^[a-z]:\\|^\\\\/i.test(target)) return shell.openPath(target);
  // management consoles need ShellExecute: it shows the UAC prompt, a plain spawn fails with "elevation required"
  if (/^\w+\.msc$/i.test(target)) return shell.openPath(path.join(process.env.windir || 'C:\\Windows', 'System32', target));
  // bare program name from the Commands widget, e.g. "notepad" or "taskmgr"; a command with arguments
  // (shutdown, the elevated-terminal launcher) is a console tool, so its window stays hidden
  const [cmd, ...args] = target.trim().split(/\s+/);
  const p = spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: args.length > 0 });
  p.on('error', () => {}); p.unref();
  return '';
});
// Some exes carry no icon of their own (Task Manager sets its icon at runtime): Windows then hands back the generic
// "application" icon. Spot it by comparing with an empty .exe, so the caller falls back to the window's own icon.
let genericIcon; // the promise itself is kept, so parallel first calls share one temp file
const generic = () => genericIcon ??= (async () => {
  const f = path.join(app.getPath('temp'), 'nimbar-noicon.exe');
  try { fs.writeFileSync(f, ''); return (await app.getFileIcon(f, { size: 'large' })).toDataURL(); } catch { return null; } finally { fs.rmSync(f, { force: true }); }
})();
ipcMain.handle('icon', async (_, p) => {
  if (!p) return null;
  if (!iconCache.has(p)) {
    const u = await app.getFileIcon(p, { size: 'large' }).then(i => i.toDataURL()).catch(() => null);
    iconCache.set(p, u && u !== await generic() ? u : null);
  }
  return iconCache.get(p);
});
ipcMain.handle('recent', () => {
  const dir = path.join(process.env.APPDATA || '', 'Microsoft', 'Windows', 'Recent');
  try {
    return fs.readdirSync(dir).filter(f => f.endsWith('.lnk'))
      .map(f => ({ f, t: fs.statSync(path.join(dir, f)).mtimeMs }))
      .sort((a, b) => b.t - a.t).slice(0, 14)
      .map(({ f, t }) => { let target = null; try { target = shell.readShortcutLink(path.join(dir, f)).target; } catch {} return { name: f.replace(/\.lnk$/, ''), target, time: t }; })
      .filter(x => x.target);
  } catch { return []; }
});
ipcMain.handle('pick', async (e, kind) => {
  const opts = kind === 'folder'
    ? { properties: ['openDirectory'] }
    : { properties: ['openFile'], filters: [{ name: 'Programy i skróty', extensions: ['exe', 'lnk', 'url', 'bat', 'cmd'] }] };
  const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender), opts);
  return r.canceled ? null : r.filePaths[0];
});
ipcMain.handle('images', (_, dir) => {
  const dirs = dir ? [dir] : [path.join(os.homedir(), 'Pictures'), 'C:\\Windows\\Web\\Wallpaper'];
  const out = [];
  const walk = (d, depth) => {
    let ents = []; try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      const p = path.join(d, e.name);
      if (e.isDirectory() && depth < 2) walk(p, depth + 1);
      else if (/\.(jpe?g|png|bmp|webp)$/i.test(e.name)) out.push(p);
      if (out.length >= 60) return;
    }
  };
  dirs.forEach(d => walk(d, 0));
  return out;
});
// reading ~150 MB of transcripts leaves ~9 MB of V8 garbage that V8 keeps for minutes; a full GC 2 s later frees it (measured 42 -> 34 MB)
v8.setFlagsFromString('--expose-gc');
const gc = vm.runInNewContext('gc');
let gcTimer; const gcSoon = () => { clearTimeout(gcTimer); gcTimer = setTimeout(gc, 2000); };
setInterval(gc, 120e3).unref(); // like the renderer's purge: icon and IPC garbage would otherwise sit in the heap for minutes
// The dock idles almost all the time (idea from Lucent): its Electron processes hand idle pages back to Windows 15 s after
// start and every 5 min. Lowers the working set (Task Manager), not the private commit. Not while the cursor is on a
// visible dock: the pages would fault straight back in mid-use.
const trimNow = () => {
  if (!helper || [...docks.values()].some(w => w.interactive && w.isVisible())) return;
  hcall('trimProcs', { pids: app.getAppMetrics().map(m => m.pid) }).catch(() => {});
};
setInterval(trimNow, 5 * 60e3).unref();
ipcMain.handle('ai', async (_, kind) => { try { return await aiLocal.read(kind); } finally { gcSoon(); } });

// ---------- updates from GitHub releases ----------
const REPO = 'szymongogolin/nimbar';
const verNewer = (a, b) => { const p = v => String(v).replace(/^v/, '').split('.').map(n => parseInt(n) || 0); const x = p(a), y = p(b); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
let release = null; // last checked release; the renderer never supplies the download URL
ipcMain.handle('update:check', async () => {
  try {
    const r = await net.fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'nimbar' } });
    if (!r.ok) return { error: r.status === 404 ? 'Nie znaleziono wydań na GitHubie' : 'GitHub odpowiedział ' + r.status };
    const j = await r.json(), a = (j.assets || []).find(x => /\.exe$/i.test(x.name));
    release = a ? { version: j.tag_name.replace(/^v/, ''), url: a.browser_download_url, name: a.name, size: a.size, digest: a.digest } : null;
    return { current: app.getVersion(), latest: j.tag_name.replace(/^v/, ''), newer: !!a && verNewer(j.tag_name, app.getVersion()), size: a?.size || 0 };
  } catch (e) { return { error: 'Brak połączenia z GitHubem' }; }
});
ipcMain.handle('update:install', async () => {
  if (!release || !app.isPackaged) return { error: 'Najpierw sprawdź aktualizacje' };
  const file = path.join(os.tmpdir(), 'nimbar-update', path.basename(release.name));
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const r = await net.fetch(release.url);
    if (!r.ok) return { error: 'Pobieranie nie powiodło się (' + r.status + ')' };
    const hash = crypto.createHash('sha256'), out = fs.createWriteStream(file), reader = r.body.getReader();
    let got = 0, shown = -1;
    for (;;) {
      const { done, value } = await reader.read(); if (done) break;
      hash.update(value); got += value.length;
      if (!out.write(value)) await new Promise(res => out.once('drain', res));
      const pct = Math.floor(got / release.size * 100); if (pct !== shown) { shown = pct; sendAll('update', pct); }
    }
    await new Promise((res, rej) => out.end(err => err ? rej(err) : res()));
    // shortcut: no code signing; the SHA-256 GitHub reports for the asset is the integrity check (skipped on old assets without one)
    if (release.digest && release.digest !== 'sha256:' + hash.digest('hex')) { fs.rmSync(file, { force: true }); return { error: 'Plik uszkodzony (zła suma kontrolna)' }; }
  } catch (e) { return { error: 'Pobieranie nie powiodło się' }; }
  // The installer kills every process in the install folder, the helper too (the taskbar would stay hidden), so it starts only
  // once nimbar has closed by itself. --updated keeps the autostart entry, --force-run asks it to start the new version;
  // that start goes through the shell and does not always happen, so the script starts nimbar itself when it is not running.
  const q = s => `'${s.replace(/'/g, "''")}'`;
  const ps = `Wait-Process -Name nimbar,nimbar-helper -Timeout 30 -ErrorAction SilentlyContinue; `
    + `(Start-Process -FilePath ${q(file)} -ArgumentList '/S','--updated','--force-run' -PassThru).WaitForExit(); Start-Sleep -Seconds 3; `
    + `if (-not (Get-Process nimbar -ErrorAction SilentlyContinue)) { Start-Process -FilePath ${q(process.execPath)} }`;
  // nimbar can run in a job object that kills its children when it quits (seen when Explorer starts it through DCOM), which
  // killed this script before the installer ran. WMI creates the script outside that job; nimbar quits once WMI has it running.
  const inner = Buffer.from(ps, 'utf16le').toString('base64');
  const launch = `$s = New-CimInstance -ClassName Win32_ProcessStartup -ClientOnly -Property @{ ShowWindow = [uint16]0 }; `
    + `$r = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = 'powershell.exe -NoProfile -NonInteractive -WindowStyle Hidden -EncodedCommand ${inner}'; ProcessStartupInformation = $s }; exit $r.ReturnValue`;
  const code = await new Promise(res => {
    const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', launch], { stdio: 'ignore', windowsHide: true });
    p.on('exit', res); p.on('error', () => res(-1));
  });
  if (code !== 0) return { error: 'Nie udało się uruchomić instalatora' };
  setTimeout(() => app.quit(), 300);
  return { ok: true };
});
// window thumbnails for the taskbar-style peek, captured by the helper ({hwnd: dataUrl}). Minimized windows have none.
ipcMain.handle('thumbs', (_, hwnds) => hcall('thumbs', { hwnds: (hwnds || []).map(String) }));
// apps pinned to the Windows taskbar, used as the dock's default pins. The File Explorer pin is a shell item with no
// target, so it maps to explorer.exe. shortcut: Store (UWP) pins live in a binary registry blob and are skipped.
ipcMain.handle('taskbarPins', () => {
  const dir = path.join(process.env.APPDATA || '', 'Microsoft', 'Internet Explorer', 'Quick Launch', 'User Pinned', 'TaskBar');
  let files; try { files = fs.readdirSync(dir).filter(f => /\.lnk$/i.test(f)); } catch { return []; }
  return files.map(f => {
    const lnk = path.join(dir, f);
    let target = ''; try { target = shell.readShortcutLink(lnk).target; } catch {}
    if (target) return target;
    return /^(file explorer|eksplorator)/i.test(f) ? path.join(process.env.WINDIR || 'C:\\Windows', 'explorer.exe') : lnk;
  });
});
ipcMain.handle('dock', (e, what, v) => {
  const win = BrowserWindow.fromWebContents(e.sender); // the dock on the monitor that asked
  if (what === 'hit' && win && Array.isArray(v?.rects)) { win.hit = v.rects; win.capture = !!v.capture; }
  if (what === 'focus') win?.focus();
  if (what === 'quit') app.quit();
  return true;
});
ipcMain.handle('info', () => ({ version: app.getVersion(), keepTaskbar: KEEP_TASKBAR, dataDir: DATA }));

// unpackaged, the exe is electron.exe and needs the app folder as its argument
const applyLogin = () => app.setLoginItemSettings({ openAtLogin: !!settings().login, name: 'nimbar', path: process.execPath, args: app.isPackaged ? [] : [path.resolve(__dirname)] });
// re-applied at start: an older uninstaller run during an update removes the Run entry
// the installer's "start with Windows" checkbox leaves its choice here (build/installer.nsh); adopted once
const takeInstallerChoice = () => {
  const f = path.join(path.dirname(process.execPath), 'autostart-choice');
  try { const v = fs.readFileSync(f, 'utf8').trim(); fs.unlinkSync(f); store.settings = { ...store.settings, login: v === '1' }; saveStore(); } catch {}
};
app.whenReady().then(() => { if (app.isPackaged) { takeInstallerChoice(); applyLogin(); } startHelper(); createWindows(); setTimeout(trimNow, 15e3); });
app.on('second-instance', () => { for (const w of docks.values()) w.showInactive(); });
app.on('before-quit', () => {
  quitting = true;
  clearTimeout(saveTimer); clearTimeout(screenTimer);
  try { writeJsonAtomic(STORE, store); } catch {}
  if (helper) { try { helper.stdin.end(); } catch {} } // helper restores the taskbar on stdin close
});
app.on('window-all-closed', () => app.quit());
