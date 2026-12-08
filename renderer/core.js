'use strict';
// ---------- tiny utils ----------
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const pad = n => String(n).padStart(2, '0');

const CATS = ['AI', 'Produktywność', 'Finanse', 'System', 'Media i dźwięk', 'Analityka', 'Deweloper', 'Online i poczta', 'Social', 'Aplikacje i pliki', 'Pogoda', 'Giełda', 'Zegary'];
const DEFS = new Map();
const def = d => DEFS.set(d.id, { w: 1, every: 0, ...d });

// ---------- state ----------
const S = {
  widgets: [], settings: {}, cfg: {}, conn: {}, todos: [], notes: [], cal: { feeds: [], items: [] }, pinned: [], focusLog: [],
};
const DEFAULT_LAYOUT = ['apps', 'now-playing', 'ai-limits', 'cpu', 'ram', 'calendar', 'weather', 'todos', 'clock'];
const DEFAULT_SETTINGS = { theme: 'glass', size: 'M', clock24: true, edge: 'bottom', align: 'center', launchAnim: 'mac', hideTaskbar: true, login: false, feedback: '' };
let secrets = new Set();
const persist = k => api.storeSet(k, S[k]);

// ---------- formatting ----------
const fmt = {
  time(d = new Date(), sec = false) {
    const h = d.getHours(), m = pad(d.getMinutes()), s = sec ? ':' + pad(d.getSeconds()) : '';
    return S.settings.clock24 ? `${pad(h)}:${m}${s}` : `${h % 12 || 12}:${m}${s} ${h < 12 ? 'AM' : 'PM'}`;
  },
  day: (d = new Date(), o = { weekday: 'short' }) => d.toLocaleDateString('pl-PL', o),
  date: (d = new Date(), o = { day: 'numeric', month: 'short' }) => d.toLocaleDateString('pl-PL', o),
  money: (n, cur = 'USD', compact = true) => new Intl.NumberFormat('pl-PL', { style: 'currency', currency: cur, notation: compact && Math.abs(n) >= 10000 ? 'compact' : 'standard', maximumFractionDigits: Math.abs(n) >= 100 ? 0 : 2 }).format(n || 0),
  num: n => new Intl.NumberFormat('pl-PL', { notation: Math.abs(n) >= 10000 ? 'compact' : 'standard', maximumFractionDigits: 1 }).format(n || 0),
  bytes(b) { const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0; while (b >= 1024 && i < 4) { b /= 1024; i++; } return `${b >= 100 || i === 0 ? Math.round(b) : b.toFixed(1)} ${u[i]}`; },
  dur(sec) { sec = Math.max(0, Math.round(sec)); const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60); return h ? `${h}h ${m}m` : m ? `${m}m` : `${sec}s`; },
  clock(sec) { sec = Math.max(0, Math.round(sec)); const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60; return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`; },
  rel(t) { const d = (t - Date.now()) / 1000; const a = fmt.dur(Math.abs(d)); return Math.abs(d) < 60 ? 'teraz' : d > 0 ? `za ${a}` : `${a} temu`; },
  when(t) {
    const d = new Date(t), now = new Date();
    const days = Math.round((new Date(d).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / 864e5);
    const day = days === 0 ? 'dziś' : days === 1 ? 'jutro' : days === -1 ? 'wczoraj' : fmt.date(d, { weekday: 'short', day: 'numeric', month: 'short' });
    return `${day} o ${fmt.time(d)}`;
  },
  pct: n => `${Math.round(n || 0)}%`,
};

// ---------- small SVG ui ----------
const ui = {
  ring(pct, inner = '', { size = 34, stroke = 4, color = 'var(--accent)' } = {}) {
    const r = (size - stroke) / 2, c = 2 * Math.PI * r, p = clamp(pct || 0, 0, 100);
    return `<span class="ring" style="width:${size}px;height:${size}px"><svg viewBox="0 0 ${size} ${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${r}" stroke="var(--line)" stroke-width="${stroke}" fill="none"/><circle cx="${size / 2}" cy="${size / 2}" r="${r}" stroke="${color}" stroke-width="${stroke}" fill="none" stroke-linecap="round" stroke-dasharray="${c * p / 100} ${c}" transform="rotate(-90 ${size / 2} ${size / 2})"/></svg><b>${inner}</b></span>`;
  },
  spark(vals, { w = 80, h = 26, color = 'var(--accent)', fill = true } = {}) {
    if (!vals?.length) return '';
    const mx = Math.max(...vals), mn = Math.min(...vals, 0), sp = mx - mn || 1;
    const pts = vals.map((v, i) => [(i / Math.max(1, vals.length - 1)) * w, h - 2 - ((v - mn) / sp) * (h - 4)]);
    const d = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ');
    return `<svg class="spark" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${fill ? `<path d="${d} L${w} ${h} L0 ${h}Z" fill="${color}" opacity=".15"/>` : ''}<path d="${d}" fill="none" stroke="${color}" stroke-width="1.6" stroke-linejoin="round"/></svg>`;
  },
  bars(vals, { w = 120, h = 30, color = 'var(--accent)', hi = -1 } = {}) {
    const mx = Math.max(...vals, 1), bw = w / vals.length;
    return `<svg class="bars" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${vals.map((v, i) => { const bh = Math.max(1, (v / mx) * h); return `<rect x="${i * bw + 1}" y="${h - bh}" width="${Math.max(1, bw - 2)}" height="${bh}" rx="1.5" fill="${color}" opacity="${i === hi ? 1 : .55}"/>`; }).join('')}</svg>`;
  },
  bar: (pct, color = 'var(--accent)') => `<span class="bar"><i style="width:${clamp(pct || 0, 0, 100)}%;background:${color}"></i></span>`,
  delta: p => p == null ? '' : `<span class="${p >= 0 ? 'up' : 'down'}">${p >= 0 ? '▲' : '▼'} ${Math.abs(p)}%</span>`,
  kv: rows => `<table class="kv">${rows.filter(Boolean).map(([k, v]) => `<tr><td>${esc(k)}</td><td>${v}</td></tr>`).join('')}</table>`,
  stack: (top, sub) => `<span class="stack"><b>${top}</b><small>${sub}</small></span>`,
};
const warnColor = p => p >= 90 ? 'var(--bad)' : p >= 70 ? 'var(--warn)' : 'var(--accent)';

// ---------- data sources (shared, cached) ----------
const cache = new Map();
function src(key, ttl, fn) {
  const c = cache.get(key);
  if (c && Date.now() - c.t < ttl) return c.p;
  const p = Promise.resolve().then(fn);
  const entry = { t: Date.now(), p, v: c?.v };
  cache.set(key, entry);
  p.then(v => { entry.v = v; }, () => { if (cache.get(key) === entry) cache.set(key, { ...entry, t: 0 }); });
  return p;
}
const peek = key => cache.get(key)?.v;
async function json(url, opts = {}) {
  const r = await api.http({ url, ...opts });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return JSON.parse(r.text);
}
const sec = k => `{{secret:${k}}}`;
const hasConn = d => !d.conn || d.conn.fields.every(f => f.plain ? !!S.conn[f.k] : secrets.has(f.k));

// ---------- instances ----------
const inst = new Map();
let picking = false, panelKey = null;
const dock = () => $('#items');

function makeCtx(it) {
  return {
    uid: it.uid,
    get cfg() { return it.cfg; },
    save() { S.cfg[it.uid] = it.cfg; persist('cfg'); },
    refresh: () => update(it),
    render: () => { renderTile(it); if (panelKey === it.uid) renderPanel(); },
    conn: k => S.conn[k],
    get data() { return it.data; },
    get el() { return it.el; },
  };
}
const sampleOf = (d, ctx) => typeof d.sample === 'function' ? d.sample(ctx) : d.sample;

function addInstance(w) {
  const d = DEFS.get(w.id);
  if (!d) return null;
  const it = { uid: w.uid, d, cfg: { ...(d.defaults || {}), ...(S.cfg[w.uid] || {}) }, data: null, sample: false };
  it.ctx = makeCtx(it);
  it.el = document.createElement('div');
  it.el.className = `w w-${d.id}`;
  it.el.dataset.uid = w.uid;
  it.el.draggable = true;
  it.el.style.setProperty('--w', d.w);
  if (d.id !== 'apps') it.el.title = d.name; // the apps strip shows its own window peek instead
  inst.set(w.uid, it);
  update(it);
  if (d.every) it.timer = setInterval(() => fsHidden || update(it), d.every); // nobody sees a dock hidden by a fullscreen app
  return it;
}
function removeInstance(uid) {
  const it = inst.get(uid);
  if (it) { clearInterval(it.timer); it.el.remove(); inst.delete(uid); }
}

async function update(it) {
  const d = it.d;
  it.at = Date.now();
  try {
    if (!hasConn(d) || (!d.data && d.sample)) { it.sample = true; it.data = sampleOf(d, it.ctx); }
    else if (d.data) {
      const r = await d.data(it.ctx, it.data);
      if (r == null && d.sample) { it.sample = true; it.data = sampleOf(d, it.ctx); } else { it.sample = false; it.data = r; }
    } else it.sample = false;
    it.err = null;
  } catch (e) {
    it.err = e.message;
    if (d.sample && it.data == null) { it.sample = true; it.data = sampleOf(d, it.ctx); }
  }
  if (!inst.has(it.uid)) return;
  renderTile(it);
  if (panelKey === it.uid) renderPanel();
}

function renderTile(it) {
  let html;
  try { html = it.d.tile(it.data || {}, it.ctx); } catch (e) { html = `<span class="muted">${esc(it.d.name)}</span>`; console.error(it.d.id, e); }
  html += (it.sample ? '<i class="sample" title="Dane przykładowe – połącz konto w karcie widżetu"></i>' : '')
    + (it.err && !it.sample ? '<i class="sample err" title="' + esc(it.err) + '"></i>' : '')
    + (picking ? '<button class="rm" data-rm title="Usuń">−</button>' : '');
  // rebuilding unchanged HTML recreates every element (images decode again, running animations restart): skip it
  if (html === it.html) return;
  it.el.innerHTML = it.html = html;
  it.d.rendered?.(it.ctx);
}

// docks on the other monitors show only the apps strip and the clock; every other widget stays on the primary one
const SIDE_WIDGETS = new Set(['apps', 'clock', 'clock-weather', 'segment-clock', 'today', 'flip-clock']);
const shownWidgets = () => IS_PRIMARY ? S.widgets : S.widgets.filter(w => SIDE_WIDGETS.has(w.id));
function rebuildDock() {
  const shown = shownWidgets();
  const keep = new Set(shown.map(w => w.uid));
  for (const uid of [...inst.keys()]) if (!keep.has(uid)) removeInstance(uid);
  for (const w of shown) {
    const it = inst.get(w.uid) || addInstance(w);
    if (it) dock().appendChild(it.el); // appendChild moves existing nodes into the new order
  }
}
function addWidget(id) {
  const uid = `${id}-${Math.random().toString(36).slice(2, 8)}`;
  S.widgets.push({ id, uid });
  persist('widgets'); rebuildDock();
  inst.get(uid)?.el.scrollIntoView({ inline: 'nearest' });
}
function removeWidget(uid) {
  S.widgets = S.widgets.filter(w => w.uid !== uid);
  delete S.cfg[uid];
  persist('widgets'); persist('cfg'); rebuildDock();
  if (panelKey === uid) closePanel();
}

// ---------- panel (widget card, picker, settings) ----------
const panel = () => $('#panel');
const SPECIAL = { __picker: () => pickerHtml(), __settings: () => settingsHtml() };

// the − buttons belong to the widget picker: they go whenever another panel replaces it or it closes
function endPicking() { if (picking) { picking = false; inst.forEach(renderTile); } }
function openPanel(key, anchor) {
  if (key !== '__picker') endPicking();
  panelKey = key;
  const p = panel();
  p.className = key.startsWith('__') ? 'wide' : '';
  p.hidden = false;
  renderPanel(true);
  const pw = p.offsetWidth;
  const r = anchor?.getBoundingClientRect();
  const cx = r ? r.left + r.width / 2 : innerWidth / 2;
  p.style.left = clamp(cx - pw / 2, 8, innerWidth - pw - 8) + 'px';
  api.dock('focus');
}
function closePanel() {
  endPicking();
  panelKey = null;
  panel().hidden = true;
  panel().innerHTML = '';
  tidy();
}
// a few seconds after a panel or menu closes, hand back the memory it used: the dock then idles for hours
let tidyTimer;
const tidy = () => { clearTimeout(tidyTimer); tidyTimer = setTimeout(() => api.purge?.(), 3000); };

function renderPanel(force) {
  const p = panel();
  if (!panelKey || p.hidden) return;
  // never clobber what the user is typing
  if (!force && p.contains(document.activeElement) && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
  if (SPECIAL[panelKey]) { p.innerHTML = SPECIAL[panelKey](); return; }
  const it = inst.get(panelKey);
  if (!it) return closePanel();
  const d = it.d;
  let body = '';
  try { body = d.card ? d.card(it.data || {}, it.ctx) : `<div class="big">${d.tile(it.data || {}, it.ctx)}</div>`; } catch (e) { body = `<p class="muted">${esc(e.message)}</p>`; }
  p.innerHTML = `<header><b>${esc(d.name)}</b>${it.sample ? '<span class="badge">próbka</span>' : ''}${d.preview ? '<span class="badge">podgląd</span>' : ''}<span class="sp"></span><button class="ic" data-close title="Zamknij">×</button></header>
    <div class="pbody">${body}</div>
    ${it.err ? `<p class="errline">Błąd: ${esc(it.err)}</p>` : ''}
    ${d.conn ? connHtml(d) : ''}`; // the description lives in the widget picker, not under every card
}

function connHtml(d) {
  const ok = hasConn(d);
  return `<details class="conn" ${ok ? '' : 'open'}><summary>${ok ? '✓ Połączono' : 'Połącz konto'} · ${esc(d.conn.name || d.name)}</summary>
    ${d.conn.fields.map(f => `<label>${esc(f.label)}<input data-conn="${f.k}" ${f.plain ? `value="${esc(S.conn[f.k] || '')}"` : `type="password" placeholder="${secrets.has(f.k) ? '•••••• zapisany' : esc(f.ph || '')}"`}></label>`).join('')}
    <div class="row"><button data-conn-save>Zapisz</button>${ok ? '<button data-conn-clear class="ghost">Odłącz</button>' : ''}${d.conn.how ? `<a href="${esc(d.conn.how)}" target="_blank">Jak połączyć ↗</a>` : ''}</div>
    <small class="muted">${esc(d.conn.note || 'Klucz zostaje zaszyfrowany na tym komputerze i trafia wyłącznie do tej usługi.')}</small></details>`;
}
async function saveConn(d, clear) {
  for (const f of d.conn.fields) {
    const v = clear ? '' : $(`[data-conn="${f.k}"]`, panel())?.value.trim();
    if (f.plain) { if (clear || v) S.conn[f.k] = v; }
    else if (clear || v) secrets = new Set(await api.secretSet(f.k, v));
  }
  persist('conn');
  cache.clear();
  inst.forEach(it => { if (it.d.conn?.name === d.conn.name || it.d.conn === d.conn) update(it); });
  renderPanel(true);
}

// ---------- picker ----------
let pickCat = 'AI', pickQ = '';
function pickerHtml() {
  const added = new Set(S.widgets.map(w => w.id));
  const list = [...DEFS.values()].filter(d => !d.hidden && (pickQ ? (d.name + ' ' + d.desc).toLowerCase().includes(pickQ.toLowerCase()) : d.cat === pickCat));
  return `<header><b>Widżety</b><span class="muted">&nbsp;${DEFS.size} dostępnych</span><span class="sp"></span><input class="search" data-pick-q placeholder="Szukaj…" value="${esc(pickQ)}"><button class="ic" data-close>×</button></header>
  <div class="picker"><nav>${CATS.map(c => `<button data-pick-cat="${c}" class="${!pickQ && c === pickCat ? 'on' : ''}">${c}<small>${[...DEFS.values()].filter(d => d.cat === c && !d.hidden).length}</small></button>`).join('')}</nav>
  <div class="grid">${list.map(d => `<button class="pt ${added.has(d.id) ? 'on' : ''}" data-pick="${d.id}"><b>${esc(d.name)}${d.preview ? ' <span class="badge">podgląd</span>' : ''}</b><small>${esc(d.desc)}</small><span class="state">${added.has(d.id) ? '✓ na doku · kliknij, by usunąć' : '+ dodaj'}</span></button>`).join('') || '<p class="muted">Nic nie znaleziono.</p>'}</div></div>`;
}

// ---------- settings ----------
const THEMES = [['black', 'Czarny'], ['white', 'Biały'], ['glass', 'Liquid Glass'], ['ios', 'iOS Glass'], ['midnight', 'Midnight'], ['clear', 'Przezroczysty']];
let info = {};
function settingsHtml() {
  const s = S.settings;
  const seg = (k, opts) => `<div class="seg">${opts.map(([v, l]) => `<button data-set="${k}" data-val="${v}" class="${String(s[k]) === String(v) ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  const tog = (k, l) => `<label class="tog"><input type="checkbox" data-set-bool="${k}" ${s[k] ? 'checked' : ''}><span>${l}</span></label>`;
  return `<header><b>Ustawienia</b><span class="sp"></span><button class="ic" data-close>×</button></header><div class="pbody settings">
    <h4>Wygląd</h4>${seg('theme', THEMES)}
    <h4>Dok</h4><div class="row">Rozmiar ${seg('size', [['S', 'S'], ['M', 'M'], ['L', 'L'], ['XL', 'XL']])}</div>
    <div class="row">Zegar ${seg('clock24', [[false, '12h'], [true, '24h']])}</div>
    <div class="row">Krawędź ${seg('edge', [['bottom', 'Dół'], ['top', 'Góra']])}</div>
    <div class="row">Położenie ${seg('align', [['left', 'Do lewej'], ['center', 'Na środku']])}</div>
    <div class="row">Otwieranie aplikacji ${seg('launchAnim', [['mac', 'Podskok'], ['ios', 'iOS'], ['none', 'Bez animacji']])}</div>
    ${tog('hideTaskbar', 'Ukrywaj pasek zadań Windows, gdy dok jest otwarty')}${info.keepTaskbar ? '<small class="muted">Tryb deweloperski (--keep-taskbar): pasek nie jest ukrywany.</small>' : ''}
    ${tog('login', 'Uruchamiaj razem z Windows')}
    <h4>Opinie i pomysły</h4><div class="row"><input data-set-text="feedback" placeholder="Twój e-mail do zgłoszeń" value="${esc(s.feedback)}"><button data-feedback>Napisz</button></div>
    <h4>Informacje</h4><small class="muted">nimbar ${esc(info.version || '')} · dane: ${esc(info.dataDir || '')}</small>
    ${updateHtml()}
    <div class="row"><button data-act-global="picker">Widżety…</button><button class="ghost" data-act-global="quit">Zamknij nimbar</button></div></div>`;
}
// update check / download+install (main.js update:*); download progress arrives as 'update' events
let updState = null;
function updateHtml() {
  const u = updState || {};
  const btn = u.busy ? '' : u.newer ? `<button data-update="install">Pobierz i zainstaluj ${esc(u.latest)}${u.size ? ` (${Math.round(u.size / 1048576)} MB)` : ''}</button>` : '<button data-update="check">Sprawdź aktualizacje</button>';
  return `<div class="row">${btn}<small class="muted" id="updMsg">${esc(u.msg || '')}</small></div>`;
}
async function updateAct(what) {
  if (updState?.busy) return;
  if (what === 'check') {
    updState = { busy: true, msg: 'Sprawdzam…' }; renderPanel(true);
    const r = await api.updateCheck();
    updState = r.error ? { msg: r.error } : r.newer ? { newer: true, latest: r.latest, size: r.size, msg: `Dostępna nowa wersja ${r.latest}` } : { msg: `Masz najnowszą wersję (${r.current})` };
  } else {
    const keep = updState;
    updState = { busy: true, msg: 'Pobieram… 0%' }; renderPanel(true);
    const r = await api.updateInstall();
    updState = r.error ? { ...keep, msg: r.error } : { busy: true, msg: 'Instaluję. nimbar za chwilę uruchomi się ponownie…' };
  }
  renderPanel(true);
}
function applySettings() {
  const s = S.settings;
  document.body.className = `theme-${s.theme} size-${s.size} edge-${s.edge} align-${s.align} launch-${s.launchAnim}`;
}
async function setSetting(k, v) {
  S.settings[k] = v;
  applySettings();
  await persist('settings');
  inst.forEach(renderTile);
  renderPanel(true);
}

// ---------- context menu ----------
function showMenu(x, y, items, cls = '') {
  const m = $('#menu');
  clearTimeout(m._t); // cancel a slide-out still running
  m._keep = false;
  m.className = cls;
  m.innerHTML = items.map(([l, fn], i) => l === '-' ? '<hr>' : `<button data-mi="${i}">${l}</button>`).join('');
  m.hidden = false;
  m._items = items;
  const r = m.getBoundingClientRect();
  m.style.left = clamp(x, 4, innerWidth - r.width - 4) + 'px';
  m.style.top = clamp(y - (S.settings.edge === 'top' ? 0 : r.height), 4, innerHeight - r.height - 4) + 'px';
}
// the window peek and the tray panel slide out (peekOut in style.css) before they hide; other menus hide at once
const hideMenu = () => {
  const m = $('#menu');
  if (m.hidden || m.classList.contains('out')) return;
  tidy();
  if (!m.matches('.peek, .tray') || matchMedia('(prefers-reduced-motion: reduce)').matches) { m.hidden = true; return; }
  m.classList.add('out');
  m._t = setTimeout(() => { m.hidden = true; m.classList.remove('out'); }, 140);
};

// ---------- alerts: widgets step in before you have to check ----------
const seen = new Map();
function notify(a) {
  const key = a.key || a.title;
  if (seen.has(key) && Date.now() - seen.get(key) < (a.every || 6 * 3600e3)) return;
  seen.set(key, Date.now());
  const t = document.createElement('div');
  t.className = 'toast';
  t.innerHTML = `<div><b>${esc(a.title)}</b>${a.sub ? `<small>${esc(a.sub)}</small>` : ''}</div><button class="ic" title="Zamknij">×</button>`;
  t.querySelector('button').onclick = () => t.remove();
  $('#toasts').appendChild(t);
  setTimeout(() => t.remove(), a.ttl || 20000);
}
function runInsights() {
  inst.forEach(it => {
    if (!it.d.insight || it.sample || !it.data) return;
    try { [].concat(it.d.insight(it.data, it.ctx) || []).forEach(notify); } catch (e) { console.error(e); }
  });
}

// ---------- events ----------
let fsHidden = false; // main.js hid this dock for a fullscreen app on its monitor

// Click-through (idea from Lucent): tell main where this dock is clickable (window-relative CSS px = DIP); main checks the
// cursor against these rects (pollCursor in main.js). `capture` keeps the window clickable during a press or a drag.
let hitKey = '', hitRaf = 0, hitCapture = false;
function sendHit() {
  hitRaf = 0;
  if (fsHidden) return;
  const rects = [], top = S.settings.edge === 'top';
  const add = (el, pad = 0, grow = 0) => {
    const r = el.getBoundingClientRect();
    if (r.width && r.height) rects.push([r.left - pad, r.top - pad - (top ? 0 : grow), r.width + 2 * pad, r.height + 2 * pad + grow].map(Math.round));
  };
  const dk = $('#dock');
  add(dk, 0, $('#items').classList.contains('magnify') ? dk.offsetHeight : 0); // magnified icons (scale up to 1.95) stick out of the dock
  for (const el of [$('#panel'), $('#menu'), ...$('#toasts').children]) add(el, 12); // the padding bridges the gap to the dock
  const key = JSON.stringify(rects) + hitCapture;
  if (key !== hitKey) { hitKey = key; api.dock('hit', { rects, capture: hitCapture }); }
}
const queueHit = () => { hitRaf ||= requestAnimationFrame(sendHit); };
const setCapture = v => { hitCapture = v; sendHit(); };
function wireHit() {
  const mo = new MutationObserver(queueHit), ro = new ResizeObserver(queueHit);
  for (const el of [document.body, $('#items'), $('#panel'), $('#menu')]) mo.observe(el, { attributes: true, attributeFilter: ['hidden', 'class', 'style'] });
  mo.observe($('#toasts'), { childList: true });
  for (const s of ['#dock', '#panel', '#menu', '#toasts']) ro.observe($(s));
  setInterval(sendHit, 250); // catches what the observers miss: animations, transforms, the dock fading back in
  document.addEventListener('pointerdown', () => setCapture(true), true);
  for (const ev of ['pointerup', 'pointercancel', 'dragend']) document.addEventListener(ev, () => setCapture(false), true);
  document.addEventListener('dragstart', () => setCapture(true), true); // a widget drag cancels the pointer at its start
  // the cursor left the clickable part: the window stops getting mouse events, so run the mouseleave clean-up (magnify, peek)
  api.on('hover', on => { if (!on) document.dispatchEvent(new Event('mouseleave')); });
}

function wire() {
  wireHit();
  document.addEventListener('keydown', e => { if (e.key === 'Escape') { hideMenu(); closePanel(); } });
  api.on('blur', () => { setCapture(false); if (!$('#menu')._keep) hideMenu(); if (!dragEdge) closePanel(); }); // _keep: the tray panel outlives the focus its helper takes

  document.addEventListener('click', async e => {
    const t = e.target;
    if (!t.closest('#menu')) hideMenu();
    const mi = t.closest('[data-mi]');
    if (mi) { if (!$('#menu').classList.contains('tray')) hideMenu(); return $('#menu')._items[+mi.dataset.mi][1](e); }
    if (t.closest('[data-close]')) return closePanel();
    const rm = t.closest('[data-rm]');
    if (rm) { e.stopPropagation(); return removeWidget(rm.closest('.w').dataset.uid); }
    const pick = t.closest('[data-pick]');
    if (pick) { const id = pick.dataset.pick; const w = S.widgets.find(x => x.id === id); w ? removeWidget(w.uid) : addWidget(id); return renderPanel(true); }
    const cat = t.closest('[data-pick-cat]');
    if (cat) { pickCat = cat.dataset.pickCat; pickQ = ''; return renderPanel(true); }
    const set = t.closest('[data-set]');
    if (set) { const v = set.dataset.val; return setSetting(set.dataset.set, v === 'true' ? true : v === 'false' ? false : v); }
    const up = t.closest('[data-update]');
    if (up) return updateAct(up.dataset.update);
    if (t.closest('[data-feedback]')) return S.settings.feedback ? api.open(`mailto:${S.settings.feedback}?subject=${encodeURIComponent('nimbar – pomysł')}`) : null;
    const g = t.closest('[data-act-global]');
    if (g) return globalAct(g.dataset.actGlobal);

    const it = inst.get((t.closest('[data-uid]') || t.closest('#panel') && { dataset: { uid: panelKey } })?.dataset.uid);
    if (!it) return;
    if (t.closest('[data-conn-save]')) return saveConn(it.d);
    if (t.closest('[data-conn-clear]')) return saveConn(it.d, true);
    const act = t.closest('[data-act]');
    if (act) { e.stopPropagation(); await it.d.act?.[act.dataset.act]?.(it.ctx, act, e); return; }
    if (t.closest('a, input, textarea, select, label')) return;
    if (t.closest('.w')) {
      if (it.d.click) return it.d.click(it.ctx, e);
      panelKey === it.uid ? closePanel() : openPanel(it.uid, it.el);
    }
  });
  // inputs: data-enter (Enter key), data-change (change/input)
  document.addEventListener('keydown', e => {
    const el = e.target.closest?.('[data-enter]');
    if (el && e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); inst.get(panelKey)?.d.act?.[el.dataset.enter]?.(inst.get(panelKey).ctx, el, e); }
  });
  const onChange = e => {
    const el = e.target;
    if (el.dataset.pickQ !== undefined) { pickQ = el.value; const pos = el.selectionStart; renderPanel(true); const n = $('[data-pick-q]'); n.focus(); n.setSelectionRange(pos, pos); return; }
    if (el.dataset.setBool) return setSetting(el.dataset.setBool, el.checked);
    if (el.dataset.setText && e.type === 'change') return setSetting(el.dataset.setText, el.value.trim());
    const name = el.dataset.change;
    if (!name || (el.dataset.live === undefined && e.type === 'input')) return;
    const it = inst.get(el.closest('[data-uid]')?.dataset.uid || panelKey);
    const fn = it?.d.act?.[name];
    if (!fn) return;
    if (el.type !== 'range') return fn(it.ctx, el, e);
    // a drag fires dozens of inputs a second: run one call at a time and always finish on the latest value
    if (sliding.has(el)) return void sliding.set(el, e);
    sliding.set(el, null);
    (async () => {
      try { for (let ev = e; ev; ev = sliding.get(el), sliding.set(el, null)) await Promise.resolve().then(() => fn(it.ctx, el, ev)).catch(console.error); }
      finally { sliding.delete(el); }
    })();
  };
  const sliding = new Map();
  document.addEventListener('input', onChange);
  document.addEventListener('change', onChange);

  // right-click menu
  document.addEventListener('contextmenu', e => {
    e.preventDefault();
    if (!e.target.closest('#dock')) return;
    const w = e.target.closest('.w');
    const it = w && inst.get(w.dataset.uid);
    const extra = it?.d.menu ? it.d.menu(it.ctx, e) : [];
    if (extra === null) return; // the widget handled the right-click itself
    // sections, top to bottom: quit, the widget's own items, dock items, the app's "new window" (marked 'end'), then
    // Task Manager and settings, so the most used ones sit next to the cursor like on the Windows taskbar
    const sections = [
      [['Zamknij nimbar', () => api.dock('quit')]],
      extra.filter(x => x[2] !== 'end'),
      [...(it ? [[`Usuń „${esc(it.d.name)}”`, () => removeWidget(it.uid)]] : []),
        ['Widżety…', () => globalAct('picker')],
        [S.settings.edge === 'top' ? 'Przenieś dok na dół' : 'Przenieś dok na górę', () => setSetting('edge', S.settings.edge === 'top' ? 'bottom' : 'top')]],
      extra.filter(x => x[2] === 'end'),
      [['Menedżer zadań', () => api.helper('keys', { combo: 'ctrl+shift+esc' })], ['Ustawienia paska', () => globalAct('settings')]],
    ];
    showMenu(e.clientX, e.clientY, sections.filter(s => s.length).flatMap((s, i) => i ? [['-'], ...s] : s));
    api.dock('focus');
  });

  // reorder by drag and drop
  let dragUid = null;
  dock().addEventListener('dragstart', e => { const w = e.target.closest('.w'); dragUid = w?.dataset.uid; w?.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; });
  dock().addEventListener('dragend', e => { e.target.closest('.w')?.classList.remove('dragging'); dragUid = null; });
  dock().addEventListener('dragover', e => {
    if (!dragUid) return;
    e.preventDefault();
    const over = e.target.closest('.w');
    const dragged = inst.get(dragUid).el;
    if (!over || over === dragged) return;
    const r = over.getBoundingClientRect();
    dock().insertBefore(dragged, e.clientX < r.left + r.width / 2 ? over : over.nextSibling);
  });
  dock().addEventListener('drop', e => {
    e.preventDefault();
    if (!IS_PRIMARY) return rebuildDock(); // hidden widgets are missing here: sorting would push them all to the front
    const order = [...dock().children].map(el => el.dataset.uid);
    S.widgets.sort((a, b) => order.indexOf(a.uid) - order.indexOf(b.uid));
    persist('widgets');
  });

  // drag the dock by an empty spot: release in the top half to snap to the top edge
  let dragEdge = null;
  $('#dock').addEventListener('mousedown', e => {
    if (e.button !== 0 || e.target.closest('.w, button, input')) return;
    dragEdge = { y: e.screenY, moved: false };
  });
  document.addEventListener('mousemove', e => {
    if (!dragEdge) return;
    const dy = e.screenY - dragEdge.y;
    if (Math.abs(dy) > 8) dragEdge.moved = true;
    $('#dock').style.transform = dragEdge.moved ? `translateY(${clamp(dy, -innerHeight, innerHeight)}px)` : '';
  });
  document.addEventListener('mouseup', e => {
    if (!dragEdge) return;
    const moved = dragEdge.moved;
    dragEdge = null;
    $('#dock').style.transform = '';
    if (!moved) return;
    const edge = e.screenY < screen.height / 2 ? 'top' : 'bottom';
    if (edge !== S.settings.edge) setSetting('edge', edge);
  });
}

function globalAct(a) {
  if (a === 'picker') { picking = true; inst.forEach(renderTile); openPanel('__picker'); }
  if (a === 'settings') openPanel('__settings');
  if (a === 'quit') api.dock('quit');
  if (a === 'ai-allow' || a === 'ai-deny') {
    S.conn.ai_local = a === 'ai-allow'; persist('conn'); cache.clear();
    inst.forEach(it => { if (it.d.cat === 'AI') it.ctx.refresh(); });
  }
}

// ---------- boot ----------
async function boot() {
  const st = await api.storeGet();
  for (const k of Object.keys(S)) if (st[k] !== undefined) S[k] = st[k];
  S.settings = { ...DEFAULT_SETTINGS, ...S.settings };
  if (!st.widgets) S.widgets = DEFAULT_LAYOUT.map(id => ({ id, uid: `${id}-0` }));
  if (!st.pinned) { S.pinned = await api.taskbarPins(); persist('pinned'); } // first run: same pins as the Windows taskbar
  secrets = new Set(await api.secretList());
  info = await api.info();
  api.on('update', pct => { if (!updState?.busy) return; updState.msg = `Pobieram… ${pct}%`; const m = $('#updMsg'); if (m) m.textContent = updState.msg; });
  api.on('store', takeStore);
  // main.js fades the dock out before it hides the window for a fullscreen video or game, and back in after (style.css .fs-out)
  // while hidden the widgets stop polling (no helper calls during a game); coming back they catch up at once,
  // so a pomodoro or timer that ran out meanwhile notifies then
  api.on('fullscreen', on => {
    document.documentElement.classList.toggle('fs-out', on);
    fsHidden = on;
    // only widgets that missed a refresh: toggling a video to fullscreen must not refetch every 10-min API widget
    if (on) { hideMenu(); closePanel(); } else inst.forEach(it => it.d.every && Date.now() - (it.at || 0) >= it.d.every && update(it));
  });
  applySettings();
  wire();
  rebuildDock();
  // with several monitors every dock runs the widgets, but only the primary one raises alerts
  if (IS_PRIMARY) { setInterval(runInsights, 60e3); setTimeout(runInsights, 8000); }
  setInterval(() => api.purge?.(), 120e3); // the clock re-renders every second: without this the renderer creeps up ~1 MB a minute
}
// main.js passes ?primary=1 to the dock on the primary monitor; the browser preview has no query and counts as primary
const IS_PRIMARY = !location.protocol.startsWith('file') || new URLSearchParams(location.search).has('primary');
// A dock on another monitor saved a key: take it, or this dock's next save of that key would undo the change.
function takeStore({ k, v }) {
  if (!(k in S)) return;
  S[k] = k === 'settings' ? { ...DEFAULT_SETTINGS, ...v } : v;
  if (k === 'settings') applySettings();
  if (k === 'widgets') rebuildDock();
  if (k === 'cfg') { inst.forEach(it => { it.cfg = { ...(it.d.defaults || {}), ...(S.cfg[it.uid] || {}) }; }); if (typeof order !== 'undefined') order = []; } // apps.js keeps the icon order apart
  if (k === 'conn' || k === 'cal') inst.forEach(update);
  inst.forEach(it => { it.html = null; renderTile(it); });
  if (panelKey && !panel().contains(document.activeElement)) renderPanel(true); // not under the cursor of someone typing here
}
window.addEventListener('DOMContentLoaded', boot);
