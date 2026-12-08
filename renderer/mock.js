// Browser-only stand-in for the Electron bridge, so the dock can be previewed with `npm run preview`.
// Inside Electron the preload already defined window.api and this file does nothing.
(function () {
  if (window.api) return;
  const ls = JSON.parse(localStorage.getItem('nimbar') || '{}');
  const save = () => localStorage.setItem('nimbar', JSON.stringify(ls));
  const hour = Array.from({ length: 24 }, (_, h) => (h > 7 && h <= new Date().getHours() ? 1800 + h * 40 : 0));
  const d = new Date(), key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const helper = {
    windows: [{ hwnd: '1', title: 'Visual Studio Code', path: 'C:\\code.exe', active: true }, { hwnd: '2', title: 'Chrome', path: 'C:\\chrome.exe' }],
    procs: { cpu: [{ name: 'chrome', pct: 12.1 }, { name: 'Code', pct: 6.4 }, { name: 'explorer', pct: 1.2 }], ram: [{ name: 'chrome', bytes: 2.1e9 }, { name: 'Code', bytes: 9e8 }, { name: 'Teams', bytes: 6e8 }] },
    temp: 58, net: { down: 1.2e6, up: 2.4e5 }, layout: { code: 'PL' }, brightness: 70, theme: { light: false }, dnd: { on: false },
    volume: { name: 'Głośniki', level: .45, mute: false }, saver: { on: false },
    audio: { device: 'a', name: 'Głośniki (Realtek)', level: .45, mute: false, devices: [
      { id: 'a', name: 'Głośniki (Realtek)', level: .45, mute: false, apps: [{ key: 'C:\\spotify.exe', name: 'Spotify', path: 'C:\\spotify.exe', level: .8, mute: false }, { key: 'system', name: 'Dźwięki systemowe', level: .5, mute: false }] },
      { id: 'b', name: 'Słuchawki (USB)', level: .3, mute: false, apps: [{ key: 'C:\\firefox.exe', name: 'Firefox', path: 'C:\\firefox.exe', level: 1, mute: true }] }] },
    mic: { name: 'Mikrofon', level: 1, mute: false },
    radios: [{ kind: 'WiFi', name: 'Wi-Fi', on: true }, { kind: 'Bluetooth', name: 'Bluetooth', on: false }], link: 'ethernet',
    trayItems: [{ name: 'EarTrumpet: 40% - Głośniki', icon: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='20' height='20'%3E%3Ccircle cx='10' cy='10' r='8' fill='%2338f'/%3E%3C/svg%3E", bar: true }, { name: 'Mysz: 80%', icon: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='20' height='20'%3E%3Ccircle cx='10' cy='10' r='8' fill='%2338f'/%3E%3C/svg%3E", bar: false }], trayBar: [{ name: 'EarTrumpet: 41% - Głośniki', icon: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='20' height='20'%3E%3Ccircle cx='10' cy='10' r='8' fill='%2338f'/%3E%3C/svg%3E", bar: true }],
    media: { title: 'Midnight City', artist: 'M83', album: 'Hurry Up', playing: true, position: 80, duration: 243 }, recycle: { items: 12, bytes: 3.4e8 },
  };
  window.api = {
    storeGet: async () => ls, storeSet: async (k, v) => { ls[k] = v; save(); return true; },
    screen: async () => ({ [key]: { hours: hour, apps: { Code: 9000, chrome: 6000, Teams: 2400, Spotify: 1200 }, byHour: hour.map(s => (s ? { Code: s * .5, chrome: s * .3, Teams: s * .2 } : {})) } }),
    secretList: async () => [], secretSet: async () => [],
    http: async req => { if (/\{\{secret/.test(JSON.stringify(req))) throw new Error('mock: no secrets'); const r = await fetch(req.url, { method: req.method, headers: req.headers, body: req.body }); return { status: r.status, ok: r.ok, text: await r.text() }; },
    helper: async (cmd) => helper[cmd] ?? true,
    sys: async () => ({ cpu: 23, mem: { total: 16e9, free: 7e9 }, disk: { total: 512e9, free: 120e9 }, uptime: 9000, cores: 8 }),
    open: async u => console.log('open', u), icon: async () => null, recent: async () => [], pick: async () => null, images: async () => [],
    ai: async () => null, dock: async () => true, taskbarPins: async () => [], thumbs: async () => ({}), info: async () => ({ version: 'preview', dataDir: 'localStorage' }), updateCheck: async () => ({ current: '1.0.1', latest: '1.0.2', newer: true, size: 175e6 }), updateInstall: async () => ({ error: 'Podgląd: instalacja niedostępna' }), on: () => {},
  };
})();
