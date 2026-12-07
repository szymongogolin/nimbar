// System: 23 widgets fed by four shared sources (sys stats, processes, helper reads, battery).
const ICONS = {
  // Windows 11's wired-network icon: a monitor with the cable plugged in below
  ethernet: '<rect x="3" y="3" width="18" height="12" rx="1.5"/><path d="M12 15v3M8.5 21v-3h7v3"/>',
  wifi: '<path d="M2 9a14 14 0 0 1 20 0M5 12.5a9.5 9.5 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0"/><circle cx="12" cy="19.5" r="1"/>',
  bt: '<path d="M7 7l10 10-5 5V2l5 5L7 17"/>',
  plane: '<path d="M2 16l20-6-20-6 4 6zM6 10h8"/>',
  hotspot: '<circle cx="12" cy="12" r="2"/><path d="M8 8a5.6 5.6 0 0 0 0 8M16 8a5.6 5.6 0 0 1 0 8M5 5a10 10 0 0 0 0 14M19 5a10 10 0 0 1 0 14"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.9 1.9 0 0 0 3.4 0"/>',
  belloff: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.9 1.9 0 0 0 3.4 0M3 3l18 18"/>',
  desktop: '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/>',
  keyboard: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M7 15h10"/>',
  tray: '<path d="M6 15l6-6 6 6"/>',
  play: '<path d="M7 4l13 8-13 8z" fill="currentColor"/>', pause: '<path d="M7 4h3v16H7zM14 4h3v16h-3z" fill="currentColor"/>',
  next: '<path d="M5 4l10 8-10 8zM19 5v14"/>', prev: '<path d="M19 4L9 12l10 8zM5 5v14"/>',
  vol: '<path d="M11 5L6 9H2v6h4l5 4zM15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/>', volx: '<path d="M11 5L6 9H2v6h4l5 4zM22 9l-6 6M16 9l6 6"/>',
  mic: '<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10a7 7 0 0 0 14 0M12 17v4"/>', micx: '<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10a7 7 0 0 0 14 0M12 17v4M3 3l18 18"/>',
  start: '<rect x="3" y="3" width="8" height="8" rx="1"/><rect x="13" y="3" width="8" height="8" rx="1"/><rect x="3" y="13" width="8" height="8" rx="1"/><rect x="13" y="13" width="8" height="8" rx="1"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-5-5"/>', trash: '<path d="M3 6h18M8 6V4h8v2M6 6l1 15h10l1-15"/>',
  camera: '<path d="M3 7h4l2-3h6l2 3h4v13H3z"/><circle cx="12" cy="13" r="4"/>', image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="M21 15l-5-5L5 21"/>',
  drive: '<rect x="2" y="13" width="20" height="8" rx="2"/><path d="M5 13l3-9h8l3 9M17 17h.01"/>', cmd: '<path d="M4 17l6-6-6-6M12 19h8"/>',
  clockic: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/>', chat: '<path d="M21 12a8 8 0 0 1-11.6 7.1L3 21l1.9-6.4A8 8 0 1 1 21 12z"/>',
};
const icon = (n, s = 20) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICONS[n] || ''}</svg>`;

const sys = () => src('sys', 1500, api.sys);
const procs = () => src('procs', 4000, () => api.helper('procs'));
const temp = () => src('temp', 10000, () => api.helper('temp'));
let battery = null;
const batt = async () => { battery ??= await navigator.getBattery?.(); return battery ? { pct: Math.round(battery.level * 100), charging: battery.charging, left: battery.dischargingTime, full: battery.chargingTime } : null; };
const memPct = s => s.mem ? Math.round((1 - s.mem.free / s.mem.total) * 100) : 0;
const taskmgr = () => api.open('taskmgr');
const keys = combo => api.helper('keys', { combo });

def({ id: 'top-cpu', cat: 'System', name: 'Top CPU', desc: 'Trzy aplikacje zużywające teraz najwięcej CPU; kliknięcie otwiera Menedżera zadań.', w: 3, every: 5000,
  data: procs, click: taskmgr,
  tile: d => (d.cpu || []).slice(0, 3).map(p => ui.stack(`${p.pct}%`, esc(p.name).slice(0, 10))).join('') });

def({ id: 'top-ram', cat: 'System', name: 'Top RAM', desc: 'Trzy aplikacje zajmujące najwięcej pamięci, zsumowane jak w Menedżerze zadań.', w: 3, every: 5000,
  data: procs, click: taskmgr,
  tile: d => (d.ram || []).slice(0, 3).map(p => ui.stack(fmt.bytes(p.bytes), esc(p.name).slice(0, 10))).join('') });

def({ id: 'tray', cat: 'System', name: 'Zasobnik', desc: 'Ikony zasobnika (przypięte i ukryte), jedno kliknięcie dalej.', w: 1, preview: true,
  // our own glass panel; the helper reads the icons from the (invisible) Windows flyout and forwards clicks to it.
  // Reading takes ~0.4 s, so the panel opens at once with the last icons and refreshes them in the background.
  click: async ctx => {
    const m = $('#menu');
    if (!m.hidden && m.classList.contains('tray')) return hideMenu();
    if (trayCache) trayShow(ctx.el, trayCache);
    m._keep = true; // the helper briefly takes the focus to open the flyout
    trayLoad = api.helper('trayItems').catch(() => trayCache || []);
    const items = await trayLoad, open = !m.hidden && m.classList.contains('tray');
    trayLoad = null;
    if (!trayCache || (open && JSON.stringify(items) !== JSON.stringify(trayCache))) trayShow(ctx.el, items);
    if (JSON.stringify(items) !== JSON.stringify(trayCache)) try { localStorage.setItem('nimbar-tray', JSON.stringify(items)); } catch {}
    trayCache = items;
    inst.forEach(it => { if (it.d.id === 'tray-icon') update(it); });
    if (!trayWatch) m._keep = false;
  },
  tile: () => icon('tray') });
// the last icons outlive restarts, so even the first open after start shows the panel at once
let trayCache = (() => { try { return JSON.parse(localStorage.getItem('nimbar-tray')); } catch { return null; } })(), trayLoad = null, trayWatch = null;
function trayShow(el, items) {
  const docked = trayDocked();
  items = items.filter(it => !docked.has(trayKey(it.name))); // icons on the dock leave the panel, as on Windows
  const m = $('#menu'), r = el.getBoundingClientRect(), top = S.settings.edge === 'top';
  showMenu(0, top ? r.bottom + 10 : r.top - 10, items.length
    ? items.map((it, i) => [`<img src="${it.icon || ''}" alt="${esc(it.name)}" title="${esc(it.name)}">`, () => trayClick(i, false)])
    : [['<span class="muted">Brak ikon w zasobniku</span>', hideMenu]], 'tray');
  m.style.left = clamp(r.left + r.width / 2 - m.offsetWidth / 2, 4, innerWidth - m.offsetWidth - 4) + 'px';
  m.querySelectorAll('img').forEach(im => im.decode().then(() => { im.style.width = im.naturalWidth / devicePixelRatio + 'px'; }).catch(() => {})); // 1:1 physical pixels, crisp
  m._tray = items;
}
// After a click the panel stays, like the Windows flyout, while the app's menu or window it opened has the focus,
// and slides away once the focus moves on (seen in the helper's 1 s tick).
async function trayClick(i, right) {
  const m = $('#menu'), it = m._tray?.[i];
  if (!it) return;
  m._keep = true;
  trayWatch = { at: Infinity }; // pending: also stops a finishing refresh from dropping _keep
  await trayLoad; // both drive the same Windows flyout
  // pinned icons (bar) come first; each group is indexed on its own in the helper
  const idx = it.bar ? i : i - m._tray.filter(x => x.bar).length;
  await api.helper('trayClick', { i: idx, name: it.name, right, bar: !!it.bar }).catch(() => {});
  trayWatch = { at: Date.now(), base: undefined };
}

api.on('tick', d => {
  const m = $('#menu');
  if (!trayWatch) return;
  if (m.hidden || !m.classList.contains('tray')) { trayWatch = null; return; }
  if (Date.now() - trayWatch.at < 700) return;
  const fg = `${d.exe}|${d.title}`;
  if (trayWatch.base === undefined) trayWatch.base = fg;
  else if (fg !== trayWatch.base) { trayWatch = null; m._keep = false; hideMenu(); }
});
// right-click on an icon in the panel opens that app's own tray menu
document.addEventListener('contextmenu', e => {
  const b = e.target.closest?.('#menu.tray [data-mi]');
  if (b) trayClick(+b.dataset.mi, true);
});

// ---------- tray icons dragged onto the dock (like pinning them on the Windows taskbar) ----------
// an icon is found again by its app name: the rest of the tooltip is live status ("EarTrumpet: 40% - Głośniki")
const trayKey = n => { n = (n || '').trim(); const k = [n.indexOf(':'), n.indexOf('('), n.indexOf(' - ')].filter(i => i > 0); return (k.length ? n.slice(0, Math.min(...k)) : n).trim(); };
const trayDocked = () => new Set(S.widgets.filter(w => w.id === 'tray-icon').map(w => trayKey(S.cfg[w.uid]?.name)));
def({ id: 'tray-icon', cat: 'System', name: 'Ikona zasobnika', desc: 'Ikona z zasobnika przeciągnięta na dok.', w: 1, every: 60000, hidden: true,
  // pinned icons are read from the hidden taskbar without opening anything; the others only when the tray panel opens
  data: async ctx => {
    const list = ctx.cfg.bar ? await api.helper('trayBar').catch(() => []) : trayCache || [];
    const it = list.find(x => trayKey(x.name) === trayKey(ctx.cfg.name));
    return { name: it?.name || ctx.cfg.name, icon: it?.icon || ctx.cfg.icon };
  },
  tile: d => `<img src="${d.icon || ''}" alt="">`,
  rendered: ctx => {
    ctx.el.title = ctx.data?.name || ctx.cfg.name;
    const im = ctx.el.querySelector('img');
    im?.decode().then(() => { im.style.width = im.naturalWidth / devicePixelRatio + 'px'; }).catch(() => {}); // 1:1 physical pixels
  },
  click: ctx => api.helper('trayClick', { i: -1, name: ctx.data?.name || ctx.cfg.name, right: false, bar: !!ctx.cfg.bar }).catch(() => {}),
  menu: ctx => { api.helper('trayClick', { i: -1, name: ctx.data?.name || ctx.cfg.name, right: true, bar: !!ctx.cfg.bar }).catch(() => {}); return null; },
});
let trayDrag = null;
document.addEventListener('pointerdown', e => {
  const b = e.button === 0 && e.target.closest?.('#menu.tray [data-mi]');
  const it = b && $('#menu')._tray?.[+b.dataset.mi];
  trayDrag = it ? { b, it, x: e.clientX, y: e.clientY, ghost: null } : null;
});
document.addEventListener('pointermove', e => {
  const d = trayDrag;
  if (!d) return;
  if (!d.ghost) {
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 6) return;
    d.ghost = d.b.querySelector('img').cloneNode();
    d.ghost.className = 'tray-ghost';
    document.body.append(d.ghost);
    d.b.setPointerCapture(e.pointerId); // keeps the moves coming (and the window clickable) over the dock
  }
  d.ghost.style.translate = `${e.clientX}px ${e.clientY}px`;
});
document.addEventListener('pointerup', e => {
  const d = trayDrag;
  trayDrag = null;
  if (!d?.ghost) return;
  d.ghost.remove();
  const eat = ev => ev.stopPropagation(); // the click that ends a drag must not open the app
  document.addEventListener('click', eat, true);
  setTimeout(() => document.removeEventListener('click', eat, true));
  const r = $('#dock').getBoundingClientRect();
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top - 20 || e.clientY > r.bottom + 20) return;
  if (trayDocked().has(trayKey(d.it.name))) return hideMenu();
  const next = [...dock().children].find(el => { const b = el.getBoundingClientRect(); return e.clientX < b.left + b.width / 2; });
  const at = next ? S.widgets.findIndex(w => w.uid === next.dataset.uid) : -1;
  const uid = `tray-icon-${Math.random().toString(36).slice(2, 8)}`;
  S.cfg[uid] = { name: d.it.name, icon: d.it.icon, bar: !!d.it.bar };
  S.widgets.splice(at < 0 ? S.widgets.length : at, 0, { id: 'tray-icon', uid });
  persist('cfg'); persist('widgets'); rebuildDock();
  hideMenu();
});
// ...and back: a docked tray icon dropped on the tray tile or into the open tray panel returns to the tray.
// Capture phase, so the dock's own reorder handlers (core.js) never see these drags.
const trayTarget = e => $('.w.dragging.w-tray-icon') && e.target.closest?.('.w-tray, #menu.tray:not([hidden])');
let trayOver = null;
const trayHover = el => { if (el !== trayOver) { trayOver?.classList.remove('drop-in'); el?.classList.add('drop-in'); trayOver = el; } };
document.addEventListener('dragover', e => {
  const t = trayTarget(e);
  trayHover(t || null);
  if (t) { e.preventDefault(); e.stopPropagation(); }
}, true);
document.addEventListener('dragend', () => trayHover(null), true);
document.addEventListener('drop', e => {
  const t = trayTarget(e);
  if (!t) return;
  e.preventDefault(); e.stopPropagation();
  trayHover(null);
  const uid = $('.w.dragging').dataset.uid;
  setTimeout(() => { // after dragend, which core.js still needs the tile for
    removeWidget(uid);
    const m = $('#menu'), tile = $('.w-tray');
    if (!m.hidden && m.classList.contains('tray') && tile && trayCache) trayShow(tile, trayCache); // the icon shows up in the panel again
  });
}, true);
def({ id: 'language', cat: 'System', name: 'Język', desc: 'Bieżący układ klawiatury; kliknij, by przełączyć.', w: 1, every: 2000,
  data: () => api.helper('layout'), click: async ctx => { await keys('win+space'); setTimeout(ctx.refresh, 600); },
  tile: d => `<b style="font-size:1.2em">${esc(d.code || '–')}</b>` });

def({ id: 'temperature', cat: 'System', name: 'Temperatura', desc: 'Temperatura CPU jako wskaźnik, obok obciążenie CPU i pamięci.', w: 2.4, every: 5000,
  data: async () => ({ t: await temp(), ...(await sys()) }),
  tile: d => `${ui.ring(d.t ? d.t : 0, d.t != null ? d.t + '°' : '–', { color: warnColor(d.t ?? 0) })}${ui.stack('CPU ' + fmt.pct(d.cpu), 'RAM ' + fmt.pct(memPct(d)))}`,
  insight: d => d.t >= 90 && { key: 'temp', title: `Procesor ma ${d.t}°C`, sub: 'Sprawdź, co go obciąża – kliknij Top CPU.', every: 3600e3 } });

def({ id: 'cpu', cat: 'System', name: 'CPU', desc: 'Obciążenie procesora jako pierścień.', w: 1, every: 2000,
  data: sys, click: taskmgr, tile: d => ui.ring(d.cpu, fmt.pct(d.cpu), { color: warnColor(d.cpu) }) });

def({ id: 'ram', cat: 'System', name: 'RAM', desc: 'Zajęta pamięć jako pierścień.', w: 1, every: 3000,
  data: sys, click: taskmgr, tile: d => ui.ring(memPct(d), fmt.pct(memPct(d)), { color: warnColor(memPct(d)) }),
  insight: d => memPct(d) >= 92 && { key: 'ram', title: `Pamięć zajęta w ${memPct(d)}%`, sub: 'Zamknij nieużywane aplikacje, zanim system zwolni.', every: 3600e3 } });

const netHist = [];
def({ id: 'network', cat: 'System', name: 'Sieć', desc: 'Prędkość pobierania i wysyłania z wykresem na żywo.', w: 2.6, every: 2000,
  data: async () => { const n = await api.helper('net'); netHist.push(n.down); if (netHist.length > 30) netHist.shift(); return n; },
  tile: d => ui.stack(`↓ ${fmt.bytes(d.down || 0)}/s`, `↑ ${fmt.bytes(d.up || 0)}/s`) + ui.spark(netHist, { w: 60, h: 24 }),
  card: d => `${ui.spark(netHist, { w: 300, h: 80 })}${ui.kv([['Pobieranie', fmt.bytes(d.down || 0) + '/s'], ['Wysyłanie', fmt.bytes(d.up || 0) + '/s']])}` });

// orange while Windows energy saver is on, green otherwise (red only when nearly empty)
const battColor = d => d.saver ? '#ff8c1a' : d.pct < 20 ? 'var(--bad)' : 'var(--good)';
// seconds from the Battery API; Infinity while Windows is still estimating (the first minutes after unplugging)
const hm = s => { const m = Math.max(1, Math.round(s / 60)); return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`; };
const battLeft = d => d.charging ? (isFinite(d.full) && d.full > 0 ? `Pełna za ${hm(d.full)}` : 'Podłączona do zasilania')
  : isFinite(d.left) && d.left > 0 ? `Wystarczy na ok. ${hm(d.left)}` : 'Szacuję czas pracy…';
const battDef = (id, name, desc, w, tile) => def({ id, cat: 'System', name, desc, w, every: 15000,
  data: async () => { const b = await batt(); return b && { ...b, saver: (await api.helper('saver').catch(() => null))?.on }; },
  sample: { pct: 76, charging: false, left: 11400 },
  // hover tooltip: the tile's own title, refreshed on every render
  tile: (d, ctx) => { if (ctx?.el) ctx.el.title = `${name}: ${d.pct}% – ${battLeft(d)}`; return tile(d, ctx); },
  card: (d, ctx) => `<div class="big" style="align-items:center;gap:8px">${tile(d, ctx)}</div><p style="text-align:center;margin:0 0 8px">${battLeft(d)}</p><button data-act="saver" class="${d.saver ? 'on' : ''}" style="width:100%">🍃 Oszczędzanie energii: ${d.saver ? 'wł.' : 'wył.'}</button>`,
  act: {
    saver: async ctx => {
      const r = await api.helper('saver', { on: !ctx.data.saver }).catch(() => null);
      if (!r?.known) api.open('ms-settings:batterysaver'); // Windows older than 24H2 has no energy saver state to switch
      ctx.refresh();
    },
  },
  insight: d => !d.charging && d.pct <= 15 && { key: 'batt' + d.pct, title: `Bateria: ${d.pct}%`, sub: 'Podłącz zasilacz.', every: 1800e3 } });
battDef('battery', 'Bateria', 'Poziom naładowania jako wypełniający się wskaźnik, ze stanem ładowania i oszczędzaniem energii.', 1.6,
  // the charging bolt sits inside the battery, so plugging in never changes the widget's size
  d => `<span style="position:relative;flex-shrink:0;width:34px;height:16px;border:1.5px solid var(--fg);border-radius:4px;padding:1.5px;display:inline-block"><i style="display:block;height:100%;width:${d.pct}%;background:${battColor(d)};border-radius:2px"></i>${d.charging ? '<svg viewBox="0 0 10 14" width="8" height="11" style="position:absolute;left:50%;top:50%;transform:translate(-50%,-50%)"><path d="M6 0L0 8h4l-1 6 6-8H5z" fill="#fff" stroke="#000" stroke-width=".8" stroke-linejoin="round"/></svg>' : ''}</span><b>${d.pct}%</b>`);
// the helper pushes energy saver changes (also from Quick Settings), so the colour follows at once
api.on('saver', () => inst.forEach(it => { if (it.d.id.startsWith('battery')) it.ctx.refresh(); }));
battDef('battery-ring', 'Bateria – pierścień', 'Naładowanie jako pierścień wokół liczby; podczas ładowania biegnie po nim iskra.', 1,
  d => ui.ring(d.pct, d.pct + (d.charging ? '⚡' : ''), { color: battColor(d) }));
battDef('battery-core', 'Bateria – rdzeń', 'Rdzeń energii z dwunastoma ogniwami zapalonymi wg naładowania.', 2,
  d => `<span class="cells">${Array.from({ length: 12 }, (_, i) => `<i class="${i < Math.round(d.pct / 100 * 12) ? 'on' : ''}"></i>`).join('')}</span><b>${d.pct}%</b>`);
battDef('battery-dots', 'Bateria – kropki', 'Bateria z matrycy kropek: liczba i naładowanie w kropkach.', 2,
  d => `<span class="dots" style="grid-template-columns:repeat(10,4px)">${Array.from({ length: 30 }, (_, i) => `<i class="${i < Math.round(d.pct / 100 * 30) ? 'on' : ''}"></i>`).join('')}</span><b>${d.pct}</b>`);
battDef('battery-gauge', 'Bateria – wskaźnik paliwa', 'Samochodowy wskaźnik paliwa, od E do F, dla Twojej baterii.', 1.4,
  d => { const a = (-90 + d.pct * 1.8) * Math.PI / 180; return `<svg width="44" height="28" viewBox="0 0 44 28"><path d="M4 24a18 18 0 0 1 36 0" fill="none" stroke="var(--line)" stroke-width="4"/><text x="2" y="28" font-size="7" fill="var(--bad)">E</text><text x="37" y="28" font-size="7" fill="var(--muted)">F</text><line x1="22" y1="24" x2="${22 + Math.sin(a) * 15}" y2="${24 - Math.cos(a) * 15}" stroke="var(--accent)" stroke-width="2" stroke-linecap="round"/></svg>`; });

def({ id: 'quick-toggles', cat: 'System', name: 'Szybkie przełączniki', desc: 'Wi-Fi, Bluetooth, hotspot i tryb samolotowy.', w: 1, every: 10000,
  data: async () => { const [r, link] = await Promise.all([api.helper('radios'), api.helper('link').catch(() => null)]); return { radios: Array.isArray(r) ? r : [], link }; },
  tile: d => d.link === 'ethernet' ? icon('ethernet', 18) // on a cable the tile shows the wired icon, as the Windows tray does
    : `<span style="opacity:${(d.radios || []).some(r => r.kind === 'WiFi' && r.on) ? 1 : .35}">${icon('wifi', 18)}</span>`, // the rest lives in the card
  card: d => `<div class="dial">${(d.radios || []).map(r => `<button data-act="radio" data-kind="${esc(r.kind)}" data-on="${!r.on}" class="${r.on ? 'on' : ''}">${icon(r.kind === 'Bluetooth' ? 'bt' : 'wifi')}<span>${esc(r.name)}</span></button>`).join('')}
    <button data-act="settings" data-uri="ms-settings:network-mobilehotspot">${icon('hotspot')}<span>Hotspot</span></button><button data-act="settings" data-uri="ms-settings:network-airplanemode">${icon('plane')}<span>Tryb samolotowy</span></button></div>`,
  act: {
    radio: async (ctx, el) => { await api.helper('radios', { kind: el.dataset.kind, on: el.dataset.on === 'true' }); ctx.refresh(); },
    settings: (ctx, el) => api.open(el.dataset.uri),
  } });

def({ id: 'brightness', cat: 'System', name: 'Jasność', desc: 'Suwak jasności wyświetlacza.', w: 1.3, every: 30000,
  data: async () => ({ v: await api.helper('brightness') }),
  tile: d => `${icon('sun', 18)}<b>${d.v ?? '–'}${d.v != null ? '%' : ''}</b>`,
  card: d => d.v == null ? '<p class="muted">Ten monitor nie udostępnia regulacji jasności (typowe dla monitorów zewnętrznych).</p>' : `<input type="range" min="0" max="100" value="${d.v}" data-change="set" data-live>`,
  act: { set: async (ctx, el, e) => {
    ctx.el.querySelector('b').textContent = el.value + '%';
    await api.helper('brightness', { set: +el.value });
    if (e.type === 'change') { el.blur(); ctx.refresh(); } // a focused input keeps the panel from re-rendering
  } } });

def({ id: 'theme-toggle', cat: 'System', name: 'Motyw Windows', desc: 'Przełącz Windows między trybem jasnym i ciemnym.', w: 1, every: 30000,
  data: () => api.helper('theme'), click: async ctx => { await api.helper('theme', { light: !ctx.data?.light }); ctx.refresh(); },
  tile: d => icon(d.light ? 'sun' : 'moon') });

def({ id: 'dnd', cat: 'System', name: 'Nie przeszkadzać', desc: 'Wycisz powiadomienia Windows jednym kliknięciem.', w: 1, every: 30000,
  data: () => api.helper('dnd'), click: async ctx => { await api.helper('dnd', { on: !ctx.data?.on }); ctx.refresh(); },
  tile: d => `<span style="color:${d.on ? 'var(--bad)' : 'inherit'}">${icon(d.on ? 'belloff' : 'bell')}</span>` });

def({ id: 'notifications', cat: 'System', name: 'Powiadomienia', desc: 'Otwórz Centrum powiadomień z doku.', w: 1, click: () => keys('win+n'), tile: () => icon('bell') });
def({ id: 'show-desktop', cat: 'System', name: 'Pokaż pulpit', desc: 'Schowaj wszystkie okna i przywróć je z powrotem.', w: 1, click: () => keys('win+d'), tile: () => icon('desktop') });
def({ id: 'keyboard', cat: 'System', name: 'Klawiatura ekranowa', desc: 'Klawiatura ekranowa, jedno kliknięcie dalej.', w: 1, click: () => api.open('osk'), tile: () => icon('keyboard') });

const progress = (id, name, desc, calc) => def({ id, cat: 'System', name, desc, w: 2, every: 60000,
  tile: () => { const [p, label] = calc(new Date()); return `${ui.ring(p, Math.floor(p) + '%', { size: 32 })}${ui.stack(label, 'za nami')}`; } });
progress('month-progress', 'Postęp miesiąca', 'Ile miesiąca już za Tobą.', d => [((d.getDate() - 1 + d.getHours() / 24) / new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()) * 100, fmt.date(d, { month: 'long' })]);
progress('day-progress', 'Postęp dnia', 'Ile dzisiejszego dnia już za Tobą.', d => [((d.getHours() * 60 + d.getMinutes()) / 1440) * 100, 'Dzień']);
def({ id: 'year-progress', cat: 'System', name: 'Postęp roku', desc: 'Rok jako siatka kropek, która się wypełnia.', w: 3.6, every: 3600e3,
  tile: () => {
    const d = new Date(), start = new Date(d.getFullYear(), 0, 1), doy = Math.floor((d - start) / 864e5), total = Math.round((new Date(d.getFullYear() + 1, 0, 1) - start) / 864e5);
    return `<span class="dots" style="grid-template-columns:repeat(31,3px);gap:1.5px">${Array.from({ length: Math.ceil(total / 31) * 31 }, (_, i) => `<i style="width:3px;height:3px" class="${i < doy ? 'on' : ''}"></i>`).join('')}</span><b>${Math.round(doy / total * 100)}%</b>`;
  } });
