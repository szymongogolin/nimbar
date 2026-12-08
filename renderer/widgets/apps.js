// Apps & files: Start, pinned apps and open windows (the old taskbar's job), plus files, search and commands.
const icons = new Map(), iconTries = new Map();
// icons outlive restarts (localStorage, a week, then asked again in case the app changed its icon): asking Windows loads
// the shell's icon code into the main process and WinRT into the helper for good (~4 MB each), so a start with known apps asks nothing
const ICON_KEY = 'nimbar-icons', ICON_TTL = 7 * 864e5;
const savedIcons = (() => { try { return JSON.parse(localStorage.getItem(ICON_KEY)) || {}; } catch { return {}; } })();
for (const [p, v] of Object.entries(savedIcons)) if (Date.now() - v.t < ICON_TTL) icons.set(p, v.u); else delete savedIcons[p];
const keepIcon = (p, u) => { savedIcons[p] = { u, t: Date.now() }; try { localStorage.setItem(ICON_KEY, JSON.stringify(savedIcons)); } catch {} };
// Exe icons come from Windows (app.getFileIcon). Packaged apps (new Teams, Settings, Store apps) ship no usable exe icon
// and shell apps such as Control Panel share explorer.exe, so for those the helper gives the Start logo or window icon.
const PACKAGED = /\\(WindowsApps|SystemApps|ImmersiveControlPanel)\\/i;
// host programs run other apps' windows (Device Manager in mmc, Java and Python apps): like the taskbar, show the window's icon
const HOSTS = /\\(mmc|javaw?|pythonw?|rundll32|dllhost|wscript|cscript|ApplicationFrameHost)\.exe$/i;
function iconOf(path, ctx, hwnd) {
  if (!path) return null;
  if (!icons.has(path)) {
    icons.set(path, null);
    const fromWin = () => hwnd ? api.helper('appIcon', { hwnd }).catch(() => null) : null;
    (path.startsWith('app:') || PACKAGED.test(path) ? Promise.resolve(fromWin())
      : HOSTS.test(path) && hwnd ? fromWin().then(u => u || api.icon(path))
      : api.icon(path).then(u => u || fromWin())) // null for exes with only the generic icon (Task Manager)
      .catch(() => null).then(u => {
        if (u) { icons.set(path, u); keepIcon(path, u); iconTries.delete(path); return ctx?.render(); }
        if (!hwnd) return icons.delete(path); // retry once a window gives an hwnd
        // some apps (Task Manager) set their window icon only after the window shows: ask again a few times
        const n = (iconTries.get(path) || 0) + 1; iconTries.set(path, n);
        if (n <= 5) setTimeout(() => { icons.delete(path); ctx?.render(); }, 1500 * n);
      });
  }
  return icons.get(path);
}
const same = (a, b) => (a || '').toLowerCase() === (b || '').toLowerCase(); // Windows paths differ in case (C:\WINDOWS vs C:\Windows)
const keyOf = w => w.app ? 'app:' + w.app : w.path; // what a window groups under: its exe, or a shell app's own id
const appName = p => (p || '').split('\\').pop().replace(/\.(exe|lnk|url)$/i, '');
const fileUrl = p => 'file:///' + encodeURI(p.replace(/\\/g, '/'));

// Windows 11 Start logo: four squares with the system's blue gradient
const START_LOGO = '<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><defs><linearGradient id="win11g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#52C5FA"/><stop offset="1" stop-color="#0C68D8"/></linearGradient></defs><g fill="url(#win11g)"><rect x="2" y="2" width="9.6" height="9.6" rx=".5"/><rect x="12.4" y="2" width="9.6" height="9.6" rx=".5"/><rect x="2" y="12.4" width="9.6" height="9.6" rx=".5"/><rect x="12.4" y="12.4" width="9.6" height="9.6" rx=".5"/></g></svg>';

// macOS-style magnification: icons near the pointer grow and spread apart; the widget grows by the same amount on both
// sides so the icon under the pointer stays put. State is kept per button index so the 1.5 s re-render keeps it.
const MAG = 0.95, mag = { x: null, s: [], dx: [] }, reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
function magnify(strip) {
  const btns = [...strip.querySelectorAll('.app')];
  if (!btns.length) return;
  const w = btns[0].offsetWidth, c = btns.map(b => b.offsetLeft + w / 2), stride = btns.length > 1 ? c[1] - c[0] : w + 4;
  const s = c.map(x => mag.x == null ? 1 : 1 + MAG * Math.max(0, 1 - Math.abs(mag.x - x) / (stride * 2.2)));
  // lay the scaled icons out side by side, then shift so the point under the pointer does not move
  let pos = c[0] - w / 2; const nc = s.map(k => { const m = pos + w * k / 2; pos += w * k + (stride - w); return m; });
  const x = mag.x == null ? c[0] : Math.min(Math.max(mag.x, c[0]), c.at(-1));
  const j = Math.max(0, Math.min(c.length - 2, c.findIndex((v, i) => x <= (c[i + 1] ?? Infinity))));
  const t = c.length > 1 ? (x - c[j]) / (c[j + 1] - c[j]) : 0, off = x - (nc[j] + t * ((nc[j + 1] ?? nc[j]) - nc[j]));
  mag.s = s; mag.dx = nc.map((v, i) => v + off - c[i]);
  // "Do lewej": no room left of the strip, so the icons left of the pointer squeeze toward the screen edge
  // (shifting the whole strip right moved the icon under the pointer away from it)
  const left = document.body.classList.contains('align-left');
  if (left && mag.x != null) {
    const p = c.map((v, i) => v + mag.dx[i]);
    const e = 2 - strip.closest('.w').getBoundingClientRect().left + w * s[0] * 0.34; // the icon image (~64% of the button) stays on screen
    if (p[0] < e) {
      const k = p[0] < x ? Math.max(0, (x - e) / (x - p[0])) : 1, q = p.map(v => v < x ? x - (x - v) * k : v), r = Math.max(0, e - q[0]);
      mag.dx = q.map((v, i) => v + r - c[i]);
    }
  }
  const wd = strip.closest('.w');
  wd._magT = { s, dx: mag.dx, w, left };
  magApply(wd, 0); // during a drag this puts everything on target now, so the drag maths can read it
  magAnim.add(wd);
  if (!magLoop) { magPrev = performance.now() - MAG_EVERY; magTick(); } // the first step in this very frame
  $('#items').classList.toggle('magnify', mag.x != null);
}
// The icons ease toward their targets in JS, ~120 steps a second. CSS transitions ran at the screen's rate instead: on a
// 500 Hz screen the software renderer drew the dock 500 times a second while the pointer moved over it (~0.4 of a core).
const MAG_EVERY = 8, MAG_TAU = 40; // ms; TAU 40 settles in ~140 ms like the old .14s ease-out
const magAnim = new Set();
let magLoop = 0, magPrev = 0;
// move each icon (and the widget's margin) the fraction k of the way to its target; true while something still moves
function magApply(wd, k) {
  const t = wd._magT, c = wd._magC ||= { s: [], dx: [] };
  if (!t) return false;
  let moving = false;
  wd.querySelectorAll('.apps .app').forEach((b, i) => {
    const ts = t.s[i] ?? 1, tx = t.dx[i] ?? 0, kk = dragApp?.live ? 1 : k; // a drag keeps every icon (and the margin) on target: its maths reads them
    let cs = c.s[i] ?? 1, cx = c.dx[i] ?? 0;
    cs += (ts - cs) * kk; cx += (tx - cx) * kk;
    if (Math.abs(ts - cs) < 0.003 && Math.abs(tx - cx) < 0.2) { cs = ts; cx = tx; } else moving = true;
    c.s[i] = cs; c.dx[i] = cx;
    b.style.setProperty('--s', cs.toFixed(3)); b.style.setProperty('--x', cx.toFixed(1) + 'px');
  });
  const n = wd.querySelectorAll('.apps .app').length, s0 = c.s[0] ?? 1, sn = c.s[n - 1] ?? 1;
  const grow = Math.max(0, t.left ? 0 : -((c.dx[0] ?? 0) - t.w * (s0 - 1) / 2), (c.dx[n - 1] ?? 0) + t.w * (sn - 1) / 2);
  wd.style.margin = grow < 0.1 ? '' : t.left ? `0 ${grow.toFixed(1)}px 0 0` : `0 ${grow.toFixed(1)}px`;
  return moving;
}
function magTick() {
  const now = performance.now(), k = 1 - Math.exp(-(now - magPrev) / MAG_TAU);
  magPrev = now;
  for (const wd of magAnim) if (!wd.isConnected || !magApply(wd, k)) magAnim.delete(wd);
  magLoop = magAnim.size ? setTimeout(magTick, MAG_EVERY) : 0;
}
// pointer moves feed the targets at most as often as the icons step (the first move at once)
let magEv = null, magLast = 0, magTimer = 0;
function runMag() {
  magTimer = 0; magLast = performance.now();
  const e = magEv, strip = e.target.closest?.('.apps'), was = mag.x;
  const strips = strip ? [strip] : document.querySelectorAll('.apps');
  mag.x = strip ? e.clientX - strip.closest('.w').getBoundingClientRect().left : null;
  if (mag.x != null || was != null) strips.forEach(magnify);
}
document.addEventListener('mousemove', e => {
  if (reduceMotion.matches || dragApp?.live) return;
  magEv = e;
  if (magTimer) return;
  const wait = magLast + MAG_EVERY - performance.now();
  if (wait > 0) magTimer = setTimeout(runMag, wait); else runMag();
});
document.addEventListener('mouseleave', () => {
  clearTimeout(magTimer); magTimer = 0; // a pending pass would magnify again after the pointer left
  mag.x = null; document.querySelectorAll('.apps').forEach(magnify);
  // the cursor left the dock and its peek for the desktop (core.js wireHit): no mouseover comes to close the peek
  if (!dragApp?.live && $('#menu').matches('.peek:not([hidden])')) { clearTimeout(peekTimer); peekTimer = setTimeout(() => { peekFor = null; hideMenu(); }, 150); }
});
// hover-and-hold on an open app shows its windows with live thumbnails, like the Windows taskbar
let peekTimer, peekFor = null;
// the strip re-renders whenever windows change, so look the button up by path instead of holding on to an element
const peekBtn = path => [...document.querySelectorAll('.apps .app[data-path]')].find(x => x.dataset.path === path);
// the peek opens at once with the last thumbnail of each window (or its icon) and swaps in fresh ones when they land
const thumbCache = new Map();
// what the peek of an app shows: its windows and the snap sets they belong to (one more entry that brings the layout back)
function peekWins(path) {
  const b = peekBtn(path);
  const all = b && inst.get(b.closest('.w')?.dataset.uid)?.data?.wins || [];
  const wins = all.filter(w => same(keyOf(w), path)), mine = h => wins.some(w => w.hwnd === h);
  const sets = snapSets.filter(s => s.hwnds.some(mine));
  return { b, all, wins, sets, mine, hwnds: [...new Set([...wins.map(w => w.hwnd), ...sets.flatMap(s => s.hwnds)])] };
}
// the capture starts while the pointer still rests on the icon, so the peek opens with fresh thumbnails instead of icons;
// one capture per hover: showPeek takes the one already running
let thumbJob = null;
function thumbsFor(path, hwnds) {
  if (thumbJob?.path === path && Date.now() - thumbJob.t < 1500) return thumbJob.p;
  const p = hwnds.length ? api.thumbs(hwnds).catch(() => ({})) : Promise.resolve({});
  thumbJob = { path, t: Date.now(), p: p.then(t => { if (thumbCache.size > 60) thumbCache.clear(); for (const [h, u] of Object.entries(t)) thumbCache.set(h, u); return t; }) };
  return thumbJob.p;
}
async function showPeek(path) {
  const { b, all, wins, sets, mine, hwnds } = peekWins(path);
  if (!b || !wins.length) return;
  peekFor = path;
  const job = thumbsFor(path, hwnds);
  const ic = iconOf(path) || '', th = h => thumbCache.get(String(h)), winOf = h => all.find(w => w.hwnd === h);
  const r = b.getBoundingClientRect(), top = S.settings.edge === 'top';
  showMenu(0, top ? r.bottom + 10 : r.top - 10, [...wins.map(w => [
    `<img class="thumb${th(w.hwnd) ? '' : ' ico-only'}" data-thumb="${w.hwnd}" src="${th(w.hwnd) || ic}" alt=""><span class="peek-t">${ic ? `<img src="${ic}" alt="">` : ''}<span>${esc(w.title)}</span></span><i class="peek-x" data-close-hwnd="${w.hwnd}" title="Zamknij okno">×</i>`,
    ev => ev?.target.closest('[data-close-hwnd]') ? api.helper('closeWindow', { hwnd: w.hwnd }) : (showActive(w.hwnd), api.helper('activate', { hwnd: w.hwnd })),
  ]), ...sets.map(s => [
    `<span class="snapset">${s.hwnds.map(h => { const [x, y, w, hh] = s.r[h], i = iconOf(keyOf(winOf(h))) || ''; return `<img class="thumb${th(h) ? '' : ' ico-only'}" data-thumb="${h}" src="${th(h) || i}" style="left:${x * 100}%;top:${y * 100}%;width:${w * 100}%;height:${hh * 100}%" alt="">`; }).join('')}</span><span class="peek-t"><span>${esc(s.hwnds.map(h => appName(keyOf(winOf(h)))).join(' + '))}</span></span>`,
    async () => { for (const h of [...s.hwnds.filter(h => !mine(h)), ...s.hwnds.filter(mine)]) await api.helper('activate', { hwnd: h }); }, // this app's window ends up in front
  ])], 'peek');
  const m = $('#menu');
  m.style.left = clamp(r.left + r.width / 2 - m.offsetWidth / 2, 4, innerWidth - m.offsetWidth - 4) + 'px';
  const thumbs = await job; // windows come and go; thumbsFor keeps the cache bounded
  if (peekFor !== path || !m.matches('.peek:not([hidden])')) return;
  for (const [h, u] of Object.entries(thumbs)) m.querySelectorAll(`[data-thumb="${h}"]`).forEach(img => { if (img.src !== u) img.src = u; img.classList.remove('ico-only'); });
}
document.addEventListener('mouseover', e => {
  clearTimeout(peekTimer);
  if (dragApp?.live) return;
  if (e.target.closest?.('#menu.peek')) return;
  // a right-click menu (or the tray panel) shares #menu with the peek: hovering an app must not replace it
  if (!$('#menu').hidden && !$('#menu').classList.contains('peek')) return;
  const b = e.target.closest?.('.apps .app[data-path]'), open = !$('#menu').hidden && $('#menu').classList.contains('peek');
  if (!b) { if (open) peekTimer = setTimeout(() => { peekFor = null; hideMenu(); }, 150); return; }
  if (open && b.dataset.path === peekFor) return;
  const path = b.dataset.path;
  if (open) return void (peekTimer = setTimeout(() => showPeek(path), 0));
  // capture after a short rest (sweeping across the dock captures nothing), open at 280 ms with the thumbnails ready
  peekTimer = setTimeout(() => {
    const { wins, hwnds } = peekWins(path);
    if (!wins.length) return;
    thumbsFor(path, hwnds);
    peekTimer = setTimeout(() => showPeek(path), 180);
  }, 100);
});
// highlight the clicked window's app in the same frame, like the taskbar, instead of waiting for the helper's window list
function showActive(hwnd) {
  inst.forEach(it => { if (it.d.id !== 'apps' || !it.data?.wins) return; it.data.wins.forEach(w => { w.active = w.hwnd === hwnd; }); renderTile(it); });
}
// running apps keep the slot they got when they opened (the window list arrives in z-order, which changes on every switch)
let order = [];
// launched app → start time. The bounce/pulse is stepped in JS (~120 steps/s, like magnify) from that time, so a strip
// rebuilt by a window push picks up mid-bounce instead of restarting, and it does not draw at the monitor's 500 Hz.
const launching = new Map();
let launchLoop = 0;
// 0..1 offset from rest at time t (ms): macOS bounces with gravity (fast rise, slowing to the top, falling faster), iOS breathes
function launchPhase(t) {
  if (S.settings.launchAnim === 'ios') return (1 - Math.cos(2 * Math.PI * t / 1100)) / 2;
  const u = (t % 640) / 560;
  return u < 1 ? 4 * u * (1 - u) : 0; // a parabola, then a short rest on the dock
}
function launchTick() {
  const now = performance.now(), style = S.settings.launchAnim, up = S.settings.edge === 'top' ? 1 : -1;
  for (const b of document.querySelectorAll('.apps .app.launching')) {
    const p = b.dataset.path, t0 = launching.get(p), el = b.firstElementChild;
    if (t0 == null || !el) continue;
    const f = style === 'none' || reduceMotion.matches ? 0 : launchPhase(now - t0);
    // its window is up: stop at the next rest point, so the icon lands instead of jumping back
    if (b.classList.contains('active') && f < 0.06) { launching.delete(p); b.classList.remove('launching'); el.style.transform = el.style.opacity = ''; continue; }
    if (style === 'ios') { el.style.transform = `scale(${1 - 0.08 * f})`; el.style.opacity = 1 - 0.45 * f; }
    else el.style.transform = `translateY(${(up * 0.32 * (b._lh ||= b.offsetHeight) * f).toFixed(1)}px)`; // offsetHeight once: it would force a style pass every step
  }
  launchLoop = launching.size ? setTimeout(launchTick, 8) : 0;
}
function launchStart(p) {
  launching.set(p, performance.now());
  if (!launchLoop) launchTick();
  setTimeout(() => { if (launching.delete(p)) inst.forEach(it => { if (it.d.id === 'apps') renderTile(it); }); }, 10000);
}
// iOS: a card with the icon zooms out of the clicked icon and fades, like an app opening from the home screen
function launchGhost(btn) {
  if (S.settings.launchAnim !== 'ios' || reduceMotion.matches) return;
  const r = btn.getBoundingClientRect(), src = btn.firstElementChild;
  if (!src) return;
  const g = document.createElement('div'), G = r.width * 3.4, up = S.settings.edge === 'top' ? 1 : -1;
  g.className = 'launch-ghost';
  g.style.width = g.style.height = G + 'px';
  g.append(src.cloneNode(true));
  document.body.append(g);
  // the card is laid out at its final size and scaled down, so it stays sharp as it grows
  const t0 = performance.now(), cx = r.left + r.width / 2, cy = r.top + r.height / 2, s0 = r.width / G;
  const step = () => {
    const t = Math.min(1, (performance.now() - t0) / 420), e = 1 - (1 - t) ** 3, s = s0 + (1 - s0) * e;
    g.style.transform = `translate(${(cx - G * s / 2).toFixed(1)}px, ${(cy + up * 1.3 * r.height * e - G * s / 2).toFixed(1)}px) scale(${s.toFixed(4)})`;
    g.style.opacity = t < 0.2 ? 1 : 1 - ((t - 0.2) / 0.8) ** 0.8;
    t < 1 ? setTimeout(step, 8) : g.remove();
  };
  step();
}
// the helper pushes the window list the moment it changes; the apps widget's 5 s poll is only a safety net
// snap sets (windows snapped side by side): the helper reports what is on screen now; a known set outlives minimizing its
// windows and is dropped once a member closes or a shown member is no longer snapped or sits in another set
let snapSets = [];
function noteSnaps(wins) {
  wins ||= [];
  const by = new Map(wins.map(w => [w.hwnd, w])), live = new Map();
  wins.forEach(w => { if (w.snap) live.set(w.snap.g, [...(live.get(w.snap.g) || []), w]); });
  const fresh = [...live.values()].filter(ws => ws.length > 1).map(ws => ({ hwnds: ws.map(w => w.hwnd).sort(), r: Object.fromEntries(ws.map(w => [w.hwnd, w.snap.r])) }));
  const key = s => s.hwnds.join(), inFresh = h => fresh.some(f => f.hwnds.includes(h));
  snapSets = [...fresh, ...snapSets.filter(s => !fresh.some(f => key(f) === key(s)) &&
    s.hwnds.every(h => by.has(h) && (by.get(h).minimized || by.get(h).snap && !inFresh(h))))];
  return wins;
}
// drag an icon to reorder, like a dock: the icon follows the pointer and its neighbours slide aside.
// Any icon can go anywhere; the order is saved in the widget's settings.
let dragApp = null, justDragged = false;
document.addEventListener('pointerdown', e => {
  const b = e.button === 0 && e.target.closest?.('.apps .app[data-path]');
  dragApp = b ? { b, x0: e.clientX, id: e.pointerId } : null;
});
document.addEventListener('pointermove', e => {
  const d = dragApp;
  if (!d || e.pointerId !== d.id) return;
  const dx = e.clientX - d.x0;
  if (!d.live) {
    if (Math.abs(dx) < 6) return; // below this it is still a click
    d.live = true;
    d.items = [...d.b.parentNode.querySelectorAll('.app[data-path]')];
    d.from = d.to = d.items.indexOf(d.b);
    clearTimeout(peekTimer); peekFor = null; hideMenu();
    d.b.classList.add('lifted'); d.b.setPointerCapture(e.pointerId);
  }
  // The magnification keeps following the pointer while dragging: the dragged icon moves to the slot under the
  // pointer in the DOM, its neighbours slide (FLIP on `translate`) and magnify() re-spreads the strip around it.
  const strip = d.b.parentNode, px = e.clientX - strip.closest('.w').getBoundingClientRect().left;
  const cur = [...strip.querySelectorAll('.app[data-path]')], slots = cur.map(b => b.offsetLeft + b.offsetWidth / 2); // layout, not transforms
  const to = slots.reduce((best, c, i) => Math.abs(c - px) < Math.abs(slots[best] - px) ? i : best, 0);
  if (cur[to] !== d.b) {
    const before = new Map(cur.map(b => [b, b.offsetLeft]));
    const others = cur.filter(b => b !== d.b);
    strip.insertBefore(d.b, others[to] || others.at(-1).nextSibling);
    for (const b of others) { const dl = before.get(b) - b.offsetLeft; if (dl) { b.style.transition = 'none'; b.style.translate = `${dl}px 0`; } }
    strip.offsetWidth;
    for (const b of others) { b.style.transition = ''; b.style.translate = ''; }
    d.to = to;
  }
  mag.x = px; magnify(strip);
  // keep the dragged icon under the pointer: its layout centre plus magnify's shift (the widget may have moved: re-measure)
  const dxMag = parseFloat(d.b.style.getPropertyValue('--x')) || 0, px2 = e.clientX - strip.closest('.w').getBoundingClientRect().left;
  d.b.style.translate = `${px2 - (d.b.offsetLeft + d.b.offsetWidth / 2 + dxMag)}px 0`;
});
const dropApp = e => {
  const d = dragApp;
  if (!d || e.pointerId !== d.id) return;
  dragApp = null;
  if (!d.live) return;
  justDragged = true; setTimeout(() => { justDragged = false; }, 50); // swallow the click that ends the drag
  // commit at once, then slide every icon from where it is on screen to its new slot (FLIP),
  // so a magnify pass right after the drop cannot catch the old order
  const at = new Map(d.items.map(x => { const r = x.getBoundingClientRect(); return [x.dataset.path, r.left + r.width / 2]; }));
  const ids = d.items.map(x => x.dataset.path);
  ids.splice(d.to, 0, ...ids.splice(d.from, 1));
  order = ids;
  const it = inst.get(d.b.closest('.w')?.dataset.uid);
  if (!it) return;
  it.cfg.order = ids; it.ctx.save(); it.html = null; renderTile(it);
  const strip = it.el.querySelector('.apps'), btns = [...strip.querySelectorAll('.app[data-path]')];
  strip.classList.add('instant');
  btns.forEach(b => { const r = b.getBoundingClientRect(), o = at.get(b.dataset.path); if (o != null) b.style.translate = `${o - (r.left + r.width / 2)}px 0`; });
  strip.offsetWidth; strip.classList.remove('instant');
  btns.forEach(b => { b.style.translate = ''; });
};
document.addEventListener('pointerup', dropApp);
document.addEventListener('pointercancel', dropApp);
document.addEventListener('click', e => { if (justDragged) { justDragged = false; e.stopPropagation(); e.preventDefault(); } }, true);
// the apps widget itself is draggable: an icon drag must not start the browser's drag of the whole widget
document.addEventListener('dragstart', e => { if (dragApp) { e.preventDefault(); e.stopPropagation(); } }, true);
api.on('windows', wins => inst.forEach(it => { if (dragApp?.live) return; if (it.d.id === 'apps') { it.data = { wins: noteSnaps(wins) }; renderTile(it); } }));

def({ id: 'apps', cat: 'Aplikacje i pliki', name: 'Aplikacje', desc: 'Start, przypięte aplikacje i każde otwarte okno.', w: 3, every: 5000, defaults: { desk: true },
  data: async () => ({ wins: noteSnaps(await api.helper('windows')) }),
  tile: (d, ctx) => {
    const wins = d.wins || [];
    const pinned = S.pinned.map(p => ({ path: p, pinned: true, wins: wins.filter(w => same(keyOf(w), p)) }));
    const rest = [];
    for (const w of wins) {
      if (/\\~ns\w*\.tmp\\/i.test(w.path || '')) continue; // NSIS installer/uninstaller stub (%TEMP%\~nsuA.tmp\Un_A.exe) during an update
      const k = keyOf(w);
      if (S.pinned.some(p => same(p, k))) continue;
      const g = rest.find(r => same(r.path, k));
      g ? g.wins.push(w) : rest.push({ path: k, wins: [w] });
    }
    // one order for every icon, pinned or not (saved when you drag): a closed pinned app keeps its place, closed others drop out
    if (!order.length && ctx.cfg.order) order = [...ctx.cfg.order];
    const all = [...pinned, ...rest];
    order = order.filter(k => all.some(r => same(r.path, k)));
    all.forEach(r => { if (!order.some(k => same(k, r.path))) order.push(r.path); });
    all.sort((a, b) => order.findIndex(k => same(k, a.path)) - order.findIndex(k => same(k, b.path)));
    ctx.el.style.setProperty('--w', 0.4 + (all.length + 1 + (ctx.cfg.desk ? 1 : 0)) * 0.78);
    const btn = a => { const ic = iconOf(a.path, ctx, a.wins[0]?.hwnd); const active = a.wins.some(w => w.active); return `<button class="app ${a.wins.length ? 'active' : ''}${launching.has(a.path) ? ' launching' : ''}${a.wins.length > 1 ? ' multi' : ''}"${a.pinned ? 'data-pinned="1"' : ''} data-act="app" data-path="${esc(a.path || '')}" ${a.wins.length ? '' : `title="${esc(appName(a.path))}"`} style="${active ? 'background:color-mix(in srgb, var(--tile-hi) 55%, transparent)' : ''}">${ic ? `<img src="${ic}" alt="">` : `<b>${esc(appName(a.path)[0] || '?')}</b>`}</button>`; };
    return `<span class="apps" style="display:flex"><button class="app start" data-act="start" title="Start">${START_LOGO}</button>${ctx.cfg.desk ? `<button class="app desk" data-act="desk" title="Pokaż pulpit">${icon('desktop')}</button>` : ''}${all.map(btn).join('')}</span>`;
  },
  card: (d, ctx) => `<ul class="list">${(d.wins || []).map(w => `<li><span class="grow" data-act="win" data-hwnd="${w.hwnd}" style="cursor:pointer">${esc(w.title)}</span><button class="ic" data-act="close" data-hwnd="${w.hwnd}" title="Zamknij okno">×</button></li>`).join('') || '<li class="muted">Brak otwartych okien</li>'}</ul>
    <div class="row"><button data-act="pin">Przypnij aplikację…</button></div>
    <label class="tog"><input type="checkbox" data-change="deskOpt" ${ctx.cfg.desk ? 'checked' : ''}><span>Przycisk „Pokaż pulpit” obok Start</span></label>
    ${S.pinned.length ? `<h4>Przypięte</h4><ul class="list">${S.pinned.map((p, i) => `<li><span class="grow">${esc(appName(p))}</span><button class="ic" data-act="unpin" data-i="${i}" title="Odepnij">×</button></li>`).join('')}</ul>` : ''}`,
  // a re-render mid-hover keeps the magnification: the new icons take the current size and place, then ease on
  rendered: ctx => {
    if (launching.size) { clearTimeout(launchLoop); launchTick(); } // new icons take the running bounce at once
    const s = ctx.el.querySelector('.apps');
    if (!s || !ctx.el._magC) return;
    magApply(ctx.el, 0);
    if (mag.x != null) magnify(s);
  },
  menu: (ctx, e) => {
    // right-click on Start: the items of Windows' Win+X menu, drawn by us. Windows' own menu is pinned to the hidden
    // taskbar's Start button and explorer keeps snapping it back there, so it cannot be moved over our logo.
    const st = e.target.closest('.app.start');
    if (st) {
      const r = st.getBoundingClientRect(), d = $('#dock').getBoundingClientRect(), top = S.settings.edge === 'top';
      const o = t => () => api.open(t), k = c => () => keys(c);
      showMenu(r.left, top ? d.bottom + 6 : d.top - 6, [
        ['Aplikacje zainstalowane', o('ms-settings:appsfeatures')], ['Centrum mobilności', o('mblctr')],
        ['Opcje zasilania', o('ms-settings:powersleep')], ['Podgląd zdarzeń', o('eventvwr.msc')], ['System', o('ms-settings:about')],
        ['Menedżer urządzeń', o('devmgmt.msc')], ['Połączenia sieciowe', o('ms-settings:network')],
        ['Zarządzanie dyskami', o('diskmgmt.msc')], ['Zarządzanie komputerem', o('compmgmt.msc')],
        ['Terminal', o('wt')], ['Terminal (administrator)', o('powershell -NoProfile -WindowStyle Hidden -Command Start-Process wt -Verb RunAs')],
        ['-'],
        ['Menedżer zadań', k('ctrl+shift+esc')], ['Ustawienia', o('ms-settings:')], ['Eksplorator plików', o('explorer')],
        ['Wyszukaj', k('win+s')], ['Uruchom', k('win+r')],
        ['-'],
        ['Wyloguj się', o('shutdown /l')], ['Uruchom ponownie', o('shutdown /r /t 0')], ['Zamknij system', o('shutdown /s /t 0')],
        ['-'],
        ['Pulpit', k('win+d')],
      ], 'winx');
      api.dock('focus');
      return null;
    }
    const b = e.target.closest('[data-path]'); const p = b?.dataset.path;
    if (!p) return [];
    const pinned = S.pinned.some(x => x.toLowerCase() === p.toLowerCase());
    const wins = (ctx.data?.wins || []).filter(w => same(keyOf(w), p));
    return [
      [pinned ? 'Odepnij od doku' : 'Przypnij do doku', () => { S.pinned = pinned ? S.pinned.filter(x => x.toLowerCase() !== p.toLowerCase()) : [...S.pinned, p]; persist('pinned'); ctx.render(); }],
      ['Nowe okno', () => api.open(p), 'end'], // 'end': its own section near the bottom of the menu (core.js)
      ...(wins.length ? [['Zamknij okno', () => wins.forEach(w => api.helper('closeWindow', { hwnd: w.hwnd }))]] : []),
    ];
  },
  act: {
    desk: () => keys('win+d'),
    deskOpt: (ctx, el) => { ctx.cfg.desk = el.checked; ctx.save(); ctx.render(); },
    start: () => api.helper('start'), // the helper knows if this click just closed Start, so it toggles instead of reopening
    app: async (ctx, el) => {
      const p = el.dataset.path, w = (ctx.data?.wins || []).filter(x => same(keyOf(x), p));
      if (!w.length) { // bounce until its window shows up (the pushed window list re-renders the strip)
        launchGhost(el); launchStart(p); ctx.render();
        return api.open(p);
      }
      // several windows: pick one in the peek, like the taskbar (a peek already open from hovering stays, without replaying its slide-in)
      if (w.length > 1) {
        clearTimeout(peekTimer);
        const m = $('#menu');
        if (peekFor === p && m.classList.contains('peek') && !m.hidden) { clearTimeout(m._t); m.classList.remove('out'); return; }
        return showPeek(p);
      }
      if (!w[0].active) launchGhost(el); // iOS zooms the app open; minimizing gets no zoom
      showActive(w[0].active ? null : w[0].hwnd); // a click in front minimizes it
      api.helper('activate', { hwnd: w[0].hwnd, toggle: true }); // the pushed window list confirms (or corrects) the highlight
    },
    win: (ctx, el) => api.helper('activate', { hwnd: el.dataset.hwnd }),
    close: async (ctx, el) => { await api.helper('closeWindow', { hwnd: el.dataset.hwnd }); setTimeout(ctx.refresh, 400); },
    pin: async ctx => { const p = await api.pick(); if (p) { S.pinned.push(p); persist('pinned'); ctx.render(); } },
    unpin: (ctx, el) => { S.pinned.splice(+el.dataset.i, 1); persist('pinned'); ctx.render(); },
  } });

def({ id: 'recent', cat: 'Aplikacje i pliki', name: 'Ostatnio otwierane', desc: 'Aplikacje i pliki, których używałeś ostatnio.', w: 2.6, every: 30000,
  data: () => api.recent(),
  tile: (d, ctx) => { const top = (Array.isArray(d) ? d : []).slice(0, 3); return top.map(f => { const ic = iconOf(f.target, ctx); return ic ? `<img class="ico" src="${ic}" title="${esc(f.name)}" alt="">` : ''; }).join('') + `<small>${top.length ? '' : 'Brak'}</small>`; },
  card: d => `<ul class="list">${(Array.isArray(d) ? d : []).map((f, i) => `<li data-act="open" data-i="${i}" style="cursor:pointer"><span class="grow">${esc(f.name)}</span><small>${fmt.rel(f.time)}</small></li>`).join('')}</ul>`,
  act: { open: (ctx, el) => api.open(ctx.data[+el.dataset.i].target) } });

def({ id: 'recycle-bin', cat: 'Aplikacje i pliki', name: 'Kosz', desc: 'Co jest w koszu i kliknięcie, by go opróżnić.', w: 1.6, every: 30000,
  data: () => api.helper('recycle'),
  tile: d => `${icon('trash', 18)}<b>${fmt.num(d.items || 0)}</b>`,
  card: d => `${ui.kv([['Elementy', fmt.num(d.items || 0)], ['Rozmiar', fmt.bytes(d.bytes || 0)]])}<div class="row"><button data-act="open">Otwórz kosz</button><button data-act="empty" ${d.items ? '' : 'disabled'}>Opróżnij…</button></div><small class="muted">Windows zapyta o potwierdzenie przed usunięciem.</small>`,
  act: { open: () => api.open('shell:RecycleBinFolder'), empty: async ctx => { await api.helper('emptyRecycle'); ctx.refresh(); } } });

const runQuery = q => {
  q = q.trim();
  if (!q) return;
  if (/^([a-z]:\\|\\\\)/i.test(q)) return api.open(q);
  if (/^https?:\/\//i.test(q) || /^[\w-]+\.[a-z]{2,}(\/|$)/i.test(q)) return api.open(/^https?:/.test(q) ? q : 'https://' + q);
  return api.open('https://www.google.com/search?q=' + encodeURIComponent(q));
};
def({ id: 'search', cat: 'Aplikacje i pliki', name: 'Szukaj', desc: 'Szukaj w sieci albo wpisz ścieżkę folderu, by go otworzyć.', w: 2.4,
  tile: () => `${icon('search', 16)}<small>Szukaj w sieci lub C:\\…</small>`,
  card: () => `<input data-enter="go" placeholder="Fraza, adres lub ścieżka (np. C:\\Users)" autofocus>`,
  act: { go: (ctx, el) => { runQuery(el.value); closePanel(); } } });

const BUILTIN = [
  ['menedżer zadań', 'taskmgr'], ['kalkulator', 'calc'], ['notatnik', 'notepad'], ['eksplorator', 'explorer'], ['terminal', 'wt'],
  ['powershell', 'powershell'], ['paint', 'mspaint'], ['ustawienia', 'ms-settings:'], ['wifi', 'ms-settings:network-wifi'],
  ['bluetooth', 'ms-settings:bluetooth'], ['dźwięk', 'ms-settings:sound'], ['ekran', 'ms-settings:display'], ['aktualizacje', 'ms-settings:windowsupdate'],
  ['aplikacje', 'ms-settings:appsfeatures'], ['zrzut ekranu', 'ms-screenclip:'], ['zablokuj', '#win+l'], ['pulpit', '#win+d'], ['schowek', '#win+v'],
];
const cmdList = ctx => [...BUILTIN, ...S.pinned.map(p => [appName(p).toLowerCase(), p]),
  ...(ctx.cfg.aliases || '').split('\n').map(l => l.split('=')).filter(a => a.length === 2).map(([a, b]) => [a.trim().toLowerCase(), b.trim()])];
const runCmd = t => t.startsWith('#') ? keys(t.slice(1)) : api.open(t);
def({ id: 'commands', cat: 'Aplikacje i pliki', name: 'Polecenia', desc: 'Wpisz słowo, by uruchomić aplikację lub akcję.', w: 1, defaults: { aliases: '', q: '' },
  tile: () => icon('cmd'),
  card: (_, ctx) => {
    const q = (ctx.cfg.q || '').toLowerCase();
    const hits = cmdList(ctx).filter(([n]) => !q || n.includes(q)).slice(0, 8);
    return `<input data-enter="run" data-change="q" data-live value="${esc(ctx.cfg.q)}" placeholder="np. kalkulator, wifi, zablokuj…">
      <ul class="list">${hits.map(([n, t]) => `<li data-act="pick" data-t="${esc(t)}" style="cursor:pointer"><span class="grow">${esc(n)}</span><small>${esc(t.replace(/^#/, '⌨ '))}</small></li>`).join('')}</ul>
      <details><summary class="muted">Własne polecenia</summary><textarea data-change="aliases" placeholder="nazwa=C:\\ścieżka\\program.exe&#10;mail=https://mail.google.com">${esc(ctx.cfg.aliases)}</textarea></details>`;
  },
  act: {
    q: (ctx, el) => { ctx.cfg.q = el.value; const pos = el.selectionStart; renderPanel(true); const n = $('#panel [data-change="q"]'); n.focus(); n.setSelectionRange(pos, pos); },
    run: (ctx, el) => { const q = el.value.toLowerCase().trim(); const hit = cmdList(ctx).find(([n]) => n === q) || cmdList(ctx).find(([n]) => n.includes(q)); if (hit) { runCmd(hit[1]); ctx.cfg.q = ''; closePanel(); } },
    pick: (ctx, el) => { runCmd(el.dataset.t); ctx.cfg.q = ''; closePanel(); },
    aliases: (ctx, el) => { ctx.cfg.aliases = el.value; ctx.save(); },
  } });

def({ id: 'storage', cat: 'Aplikacje i pliki', name: 'Dysk', desc: 'Wolne miejsce na dysku, z paskiem zajętości.', w: 2.4, every: 60000,
  data: sys,
  tile: d => { const k = d.disk; if (!k) return '–'; const used = (1 - k.free / k.total) * 100; return `${icon('drive', 18)}<span class="stack" style="flex:1"><b>${fmt.bytes(k.free)} wolne</b>${ui.bar(used, warnColor(used))}</span>`; },
  card: d => d.disk ? ui.kv([['Wolne', fmt.bytes(d.disk.free)], ['Pojemność', fmt.bytes(d.disk.total)], ['Zajęte', fmt.pct((1 - d.disk.free / d.disk.total) * 100)]]) : '',
  insight: d => d.disk && d.disk.free / d.disk.total < 0.08 && { key: 'disk', title: `Na dysku zostało ${fmt.bytes(d.disk.free)}`, sub: 'Opróżnij kosz albo usuń duże pliki.', every: 86400e3 } });

def({ id: 'screenshot', cat: 'Aplikacje i pliki', name: 'Zrzut ekranu', desc: 'Przechwyć ekran, okno lub obszar.', w: 1,
  tile: () => icon('camera'),
  card: () => `<div class="dial"><button data-act="region">${icon('camera')}<span>Obszar</span></button><button data-act="full">${icon('desktop')}<span>Cały ekran</span></button><button data-act="win">${icon('image')}<span>Okno</span></button></div><small class="muted">Cały ekran zapisuje się w Obrazy\\Zrzuty ekranu, okno trafia do schowka.</small>`,
  act: { region: () => { closePanel(); api.open('ms-screenclip:'); }, full: () => { closePanel(); setTimeout(() => keys('win+prtsc'), 300); }, win: () => { closePanel(); setTimeout(() => keys('alt+prtsc'), 300); } } });

def({ id: 'wallpaper', cat: 'Online i poczta', name: 'Galeria tapet', desc: 'Przeglądaj i ustawiaj nowe tapety.', w: 1, defaults: { dir: '' },
  data: ctx => api.images(ctx.cfg.dir || null),
  tile: () => icon('image'),
  card: d => `<div class="wall">${(Array.isArray(d) ? d : []).slice(0, 24).map((p, i) => `<img src="${fileUrl(p)}" data-act="set" data-i="${i}" title="${esc(appName(p))}" loading="lazy" alt="">`).join('') || '<p class="muted">Brak obrazów w folderze.</p>'}</div><div class="row"><button data-act="dir">Wybierz folder…</button></div>`,
  act: {
    set: (ctx, el) => api.helper('wallpaper', { path: ctx.data[+el.dataset.i] }),
    dir: async ctx => { const d = await api.pick('folder'); if (d) { ctx.cfg.dir = d; ctx.save(); ctx.refresh(); } },
  } });
