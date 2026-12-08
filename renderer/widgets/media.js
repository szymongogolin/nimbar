// Media & audio: one Now Playing source (Windows media session) feeds four skins.
// the helper sends the cover only when the track changes (`have`); between changes this dock reuses its own copy
let mediaThumb = { key: null, b64: null };
const media = () => src('media', 1200, async () => {
  const r = await api.helper('media', { have: mediaThumb.key });
  if (r && !r.kept) mediaThumb = { key: r.thumbKey, b64: r.thumb };
  return r && { ...r, thumb: mediaThumb.b64 };
});
const art = (d, cls = '') => d.thumb ? `<img class="art ${cls}" src="data:image/png;base64,${d.thumb}" alt="">` : `<span class="art ${cls}" style="display:grid;place-items:center">♪</span>`;
const mediaAct = {
  toggle: async ctx => { await api.helper('mediaCmd', { action: 'toggle' }); cache.delete('media'); setTimeout(ctx.refresh, 250); },
  next: async ctx => { await api.helper('mediaCmd', { action: 'next' }); cache.delete('media'); setTimeout(ctx.refresh, 600); },
  prev: async ctx => { await api.helper('mediaCmd', { action: 'prev' }); cache.delete('media'); setTimeout(ctx.refresh, 600); },
};
const ctrls = d => `<span class="ctrl"><button data-act="prev" title="Poprzedni">${icon('prev', 14)}</button><button data-act="toggle" title="Odtwórz/Pauza">${icon(d.playing ? 'pause' : 'play', 14)}</button><button data-act="next" title="Następny">${icon('next', 14)}</button></span>`;
const nothing = '<span class="muted">Nic nie gra</span>';
const progressPct = d => d.duration ? clamp(d.position / d.duration * 100, 0, 100) : 0;
const npCard = d => !d?.title ? `<p class="muted">Nic nie gra. Odtwarzacze, które zgłaszają się do Windows (Spotify, przeglądarki, VLC…), pojawią się tutaj.</p>` :
  `${art(d, 'lg')}<div style="text-align:center"><b style="font-size:14px">${esc(d.title)}</b><br><small>${esc(d.artist)}${d.album ? ' · ' + esc(d.album) : ''}</small></div>
   ${ui.bar(progressPct(d))}<div class="row" style="justify-content:space-between"><small>${fmt.clock(d.position)}</small><small>${fmt.clock(d.duration)}</small></div>${ctrls(d)}`;
const npDef = (id, name, desc, w, tile) => def({ id, cat: 'Media i dźwięk', name, desc, w, every: 1500, data: async () => (await media()) || {}, tile, card: npCard, act: mediaAct });

npDef('now-playing', 'Teraz gra', 'Okładka, tytuł i pełne sterowanie bieżącym utworem.', 5.2,
  d => d.title ? `${art(d)}${ui.stack(esc(d.title), esc(d.artist))}<span class="sp"></span>${ctrls(d)}` : nothing);
npDef('now-playing-compact', 'Teraz gra (kompakt)', 'Tytuł, wykonawca i play/pauza w mniejszej karcie.', 3,
  d => d.title ? `${ui.stack(esc(d.title), esc(d.artist))}<span class="sp"></span><span class="ctrl"><button data-act="toggle">${icon(d.playing ? 'pause' : 'play', 14)}</button></span>` : nothing);
npDef('now-playing-mini', 'Teraz gra mini', 'Jeden okrągły przycisk odtwarzania z postępem utworu.', 1,
  d => `<span data-act="toggle" style="cursor:pointer">${ui.ring(progressPct(d), icon(d.playing ? 'pause' : 'play', 12), { size: 36 })}</span>`);
npDef('now-playing-bar', 'Teraz gra – pasek', 'Utwór z paskiem postępu i przewijaniem.', 4,
  d => d.title ? `<span class="stack" style="flex:1">${esc(d.title)} <small>${esc(d.artist)}</small>${ui.bar(progressPct(d))}</span><span class="ctrl"><button data-act="next">${icon('next', 14)}</button></span>` : nothing);

const vol = flow => (args = {}) => api.helper(flow, args);
// a mixer like EarTrumpet: every output with its master volume, then one slider per app playing on it
const mixRow = (ic, label, v, mute, key, dev) => `<div class="mix" data-dev="${esc(dev)}" data-key="${esc(key)}"><button class="ic" data-act="mute" title="${mute ? 'Włącz dźwięk' : 'Wycisz'}">${ic}</button>
  <span class="grow"><small>${label}</small><input type="range" min="0" max="100" value="${Math.round((v || 0) * 100)}" data-change="level" data-live style="opacity:${mute ? .4 : 1}"></span><b>${Math.round((v || 0) * 100)}</b></div>`;
const mixArgs = el => { const r = el.closest('.mix').dataset; return { dev: r.dev, app: r.key || undefined }; };
def({ id: 'audio-output', cat: 'Media i dźwięk', name: 'Wyjście audio', desc: 'Mikser jak EarTrumpet: wszystkie wyjścia naraz, głośność każdego i suwak dla każdej aplikacji. Prawy klik na aplikacji przenosi ją na inne wyjście.', w: 1.15, every: 4000,
  data: () => api.helper('audio'),
  tile: d => `${icon(d.mute ? 'volx' : 'vol', 18)}<b>${d.mute ? '–' : Math.round((d.level || 0) * 100)}</b>`,
  card: (d, ctx) => (d.devices || []).map(o => mixRow(icon(o.mute ? 'volx' : 'vol', 18), `<b>${esc(o.name)}</b>${o.id === d.device ? ' · domyślne' : ''}`, o.level, o.mute, '', o.id) +
    o.apps.map(a => { const ic = a.path && iconOf(a.path, ctx); return mixRow(ic ? `<img src="${ic}" alt="" width="18" height="18">` : icon(a.mute ? 'volx' : 'vol', 18), esc(a.name), a.level, a.mute, a.key, o.id); }).join('')).join(''),
  act: {
    // live while dragging; the number beside the slider follows without waiting for the helper
    level: async (ctx, el, e) => {
      el.closest('.mix').querySelector('b').textContent = el.value;
      await api.helper('audio', { ...mixArgs(el), level: el.value / 100, mute: false });
      if (e.type === 'change') { el.blur(); ctx.refresh(); } // a focused input keeps the panel from re-rendering
    },
    mute: async (ctx, el) => {
      const m = mixArgs(el), o = ctx.data.devices?.find(x => x.id === m.dev), a = m.app ? o?.apps.find(x => x.key === m.app) : o;
      await api.helper('audio', { ...m, mute: !a?.mute });
      ctx.refresh();
    },
  } });
// right-click on a mixer row: an app moves to another output, an output becomes the default one
document.addEventListener('contextmenu', e => {
  const row = e.target.closest?.('#panel .mix'), it = row && inst.get(panelKey);
  if (it?.d.id !== 'audio-output' || !it.ctx.data?.devices) return;
  const { dev, key } = row.dataset, d = it.ctx.data, done = () => setTimeout(it.ctx.refresh, 400);
  const items = !key ? (dev === d.device ? [] : [['Ustaw jako domyślne', async () => { await api.helper('audio', { device: dev }); done(); }]])
    : key === 'system' ? [] // system sounds always follow the default output
    : d.devices.filter(o => o.id !== dev).map(o => [`Przenieś na: ${esc(o.name)}`, async () => {
      const r = await api.helper('audio', { dev, app: key, to: o.id }).catch(e => ({ failed: e.message || 'błąd' }));
      if (r?.failed) notify({ key: 'audio-move', every: 1, title: 'Nie wszystko udało się przenieść', sub: typeof r.failed === 'number' ? `Windows odrzucił procesy: ${r.failed}` : r.failed });
      done();
    }]);
  if (items.length) showMenu(e.clientX, e.clientY, items);
});

def({ id: 'microphone', cat: 'Media i dźwięk', name: 'Mikrofon', desc: 'Dwa przyciski rozmowy dla wszystkich aplikacji naraz: wycisz mikrofon i wycisz dźwięk.', w: 2, every: 3000,
  data: async () => ({ mic: await vol('mic')(), out: await vol('volume')() }),
  tile: d => `<span class="ctrl"><button data-act="mic" class="${d.mic?.mute ? 'on' : ''}" title="Mikrofon">${icon(d.mic?.mute ? 'micx' : 'mic', 15)}</button><button data-act="out" class="${d.out?.mute ? 'on' : ''}" title="Dźwięk">${icon(d.out?.mute ? 'volx' : 'vol', 15)}</button></span>`,
  card: d => ui.kv([['Mikrofon', esc(d.mic?.name || '–')], ['Stan', d.mic?.mute ? 'wyciszony' : 'aktywny'], ['Głośniki', esc(d.out?.name || '–')]]),
  act: {
    mic: async ctx => { await vol('mic')({ mute: !ctx.data.mic.mute }); ctx.refresh(); },
    out: async ctx => { await vol('volume')({ mute: !ctx.data.out.mute }); ctx.refresh(); },
  } });
