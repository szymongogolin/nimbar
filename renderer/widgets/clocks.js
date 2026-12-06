// Zegary: 11 widgets, pure JS (three borrow today's temperature from the weather source).
const zoned = tz => { try { return new Date(new Date().toLocaleString('en-US', { timeZone: tz })); } catch { return new Date(); } };
const cityOf = tz => tz.split('/').pop().replace(/_/g, ' ');
const offsetH = tz => Math.round((zoned(tz) - new Date()) / 36e5);

function analog(d, size = 36, { face = 'var(--tile)', ticks = true } = {}) {
  const c = size / 2, r = c - 1;
  const hand = (deg, len, w, col) => { const a = (deg - 90) * Math.PI / 180; return `<line x1="${c}" y1="${c}" x2="${c + Math.cos(a) * len}" y2="${c + Math.sin(a) * len}" stroke="${col}" stroke-width="${w}" stroke-linecap="round"/>`; };
  const h = d.getHours() % 12, m = d.getMinutes(), s = d.getSeconds();
  const tk = ticks ? Array.from({ length: 12 }, (_, i) => { const a = i * 30 * Math.PI / 180; return `<line x1="${c + Math.cos(a) * (r - 3)}" y1="${c + Math.sin(a) * (r - 3)}" x2="${c + Math.cos(a) * (r - 1)}" y2="${c + Math.sin(a) * (r - 1)}" stroke="var(--muted)" stroke-width="1"/>`; }).join('') : '';
  return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><circle cx="${c}" cy="${c}" r="${r}" fill="${face}" stroke="var(--line)"/>${tk}${hand(h * 30 + m / 2, r * .5, 2, 'var(--fg)')}${hand(m * 6, r * .75, 1.5, 'var(--fg)')}${hand(s * 6, r * .8, .8, 'var(--accent)')}<circle cx="${c}" cy="${c}" r="1.5" fill="var(--accent)"/></svg>`;
}

function monthGrid(d = new Date()) {
  const y = d.getFullYear(), m = d.getMonth(), first = (new Date(y, m, 1).getDay() + 6) % 7, days = new Date(y, m + 1, 0).getDate();
  const cells = [...Array(first).fill(''), ...Array.from({ length: days }, (_, i) => i + 1)];
  return `<div style="text-align:center;font-weight:600;margin-bottom:6px">${fmt.date(d, { month: 'long', year: 'numeric' })}</div>
    <div style="display:grid;grid-template-columns:repeat(7,1fr);gap:3px;text-align:center">${['pn', 'wt', 'śr', 'cz', 'pt', 'so', 'nd'].map(x => `<small>${x}</small>`).join('')}
    ${cells.map(c => `<span style="padding:4px 0;border-radius:6px;${c === d.getDate() ? 'background:var(--accent);color:var(--on-accent);font-weight:700' : ''}">${c}</span>`).join('')}</div>`;
}
const withWeather = () => weatherSrc().then(() => ({}), () => ({}));
const todayTemp = () => peek('weather:' + (S.conn.city || 'Warszawa'))?.current?.temperature_2m;
const zonesCard = (ctx, single) => `<label>${single ? 'Strefa czasowa' : 'Strefy czasowe (po przecinku)'}<input data-change="zones" value="${esc(single ? ctx.cfg.zone : ctx.cfg.zones.join(', '))}" placeholder="Europe/London"></label><small class="muted">Format IANA, np. America/New_York, Asia/Tokyo.</small>`;
const saveZones = single => (ctx, el) => {
  const z = el.value.split(',').map(s => s.trim()).filter(Boolean).filter(t => { try { Intl.DateTimeFormat('en', { timeZone: t }); return true; } catch { return false; } });
  if (!z.length) return;
  single ? ctx.cfg.zone = z[0] : ctx.cfg.zones = z.slice(0, 3);
  ctx.save(); ctx.render();
};

def({ id: 'clock', cat: 'Zegary', name: 'Zegar', desc: 'Duża, czytelna godzina z sekundami i datą, w formacie 12- lub 24-godzinnym.', w: 1.6, every: 1000,
  tile: () => ui.stack(fmt.time(new Date(), true), fmt.date(new Date(), { weekday: 'short', day: 'numeric', month: 'short' })),
  card: () => `<div class="big"><span class="big-num">${fmt.time(new Date(), true)}</span></div>${monthGrid()}` });

def({ id: 'flip-clock', cat: 'Zegary', name: 'Zegar klapkowy', desc: 'Cyfry split-flap, które obracają się co minutę.', w: 2, every: 1000,
  tile: () => { const t = fmt.time().split(' ')[0].replace(':', ''); return `<span class="flip">${[...t].map((c, i) => (i === t.length - 2 ? '<b>:</b>' : '') + `<span>${c}</span>`).join('')}</span>`; } });

def({ id: 'world-clocks', cat: 'Zegary', name: 'Zegary świata', desc: 'Trzy małe tarcze analogowe dla miast, z którymi pracujesz.', w: 3, every: 1000,
  defaults: { zones: ['America/New_York', 'Europe/London', 'Asia/Tokyo'] },
  tile: (_, ctx) => ctx.cfg.zones.map(z => `<span style="display:flex;flex-direction:column;align-items:center;font-size:9px">${analog(zoned(z), 30)}${esc(cityOf(z)).slice(0, 9)}</span>`).join(''),
  card: (_, ctx) => `<div class="big" style="gap:14px">${ctx.cfg.zones.map(z => `<span style="text-align:center">${analog(zoned(z), 70)}<br>${esc(cityOf(z))}<br><small>${fmt.time(zoned(z))} · ${offsetH(z) >= 0 ? '+' : ''}${offsetH(z)}h</small></span>`).join('')}</div>${zonesCard(ctx)}`,
  act: { zones: saveZones(false) } });

def({ id: 'seven-days', cat: 'Zegary', name: '7 dni', desc: 'Ten tydzień jako pasek dni, z dzisiejszą temperaturą.', w: 3.4, every: 60000, data: withWeather,
  tile: () => {
    const now = new Date(), mon = new Date(now); mon.setDate(now.getDate() - (now.getDay() + 6) % 7);
    const days = Array.from({ length: 7 }, (_, i) => { const d = new Date(mon); d.setDate(mon.getDate() + i); return d; });
    const t = todayTemp();
    return days.map(d => { const on = d.toDateString() === now.toDateString(); return `<span style="display:flex;flex-direction:column;align-items:center;padding:3px 4px;border-radius:7px;${on ? 'background:var(--accent);color:var(--on-accent)' : ''}"><small style="color:inherit">${fmt.day(d).slice(0, 2)}</small><b>${d.getDate()}</b></span>`; }).join('') + (t != null ? `<b>${Math.round(t)}°</b>` : '');
  } });

def({ id: 'world-time', cat: 'Zegary', name: 'Czas na świecie', desc: 'Jeszcze jedno miasto dużymi cyframi, z przesunięciem.', w: 2, every: 1000, defaults: { zone: 'America/New_York' },
  tile: (_, ctx) => ui.stack(fmt.time(zoned(ctx.cfg.zone)), `${esc(cityOf(ctx.cfg.zone))} · ${offsetH(ctx.cfg.zone) >= 0 ? '+' : ''}${offsetH(ctx.cfg.zone)}h`),
  card: (_, ctx) => `<div class="big"><span class="big-num">${fmt.time(zoned(ctx.cfg.zone), true)}</span></div>${zonesCard(ctx, true)}`,
  act: { zones: saveZones(true) } });

def({ id: 'today', cat: 'Zegary', name: 'Dziś', desc: 'Dzień tygodnia, data, godzina i pogoda w jednym kafelku.', w: 3, every: 1000, data: withWeather,
  tile: () => { const t = todayTemp(); return ui.stack(fmt.date(new Date(), { weekday: 'long' }), fmt.date()) + `<b class="big-num">${fmt.time()}</b>` + (t != null ? `<b>${Math.round(t)}°</b>` : ''); } });

def({ id: 'date', cat: 'Zegary', name: 'Data', desc: 'Pełna data, duża.', w: 3, every: 60000,
  tile: () => `<b style="font-size:1.25em">${fmt.date(new Date(), { weekday: 'long', day: 'numeric', month: 'long' })}</b>`, card: () => monthGrid() });

def({ id: 'day-number', cat: 'Zegary', name: 'Numer dnia', desc: 'Dzisiejsza data jako kartka z kalendarza.', w: 1, every: 60000,
  tile: () => `<span style="display:flex;flex-direction:column;align-items:center;line-height:1"><small style="color:var(--bad);font-weight:700;text-transform:uppercase;font-size:9px">${fmt.date(new Date(), { month: 'short' })}</small><b style="font-size:1.7em">${new Date().getDate()}</b></span>`,
  card: () => monthGrid() });

def({ id: 'analog-minimal', cat: 'Zegary', name: 'Analogowy minimal', desc: 'Wskazówki i znaczniki godzin na ciemnej tarczy, nic więcej.', w: 1, every: 1000,
  tile: () => analog(new Date(), 38, { face: '#111' }), card: () => `<div class="big">${analog(new Date(), 180, { face: '#111' })}</div>` });

def({ id: 'segment-clock', cat: 'Zegary', name: 'Zegar segmentowy', desc: 'Godzina jako wyświetlacz siedmiosegmentowy, pod dniem tygodnia i datą.', w: 2.4, every: 1000,
  tile: () => `<span class="stack" style="align-items:center"><small>${fmt.date(new Date(), { weekday: 'short', day: 'numeric', month: 'short' })}</small><span class="seg7">${fmt.time().split(' ')[0]}</span></span>` });

def({ id: 'clock-weather', cat: 'Zegary', name: 'Zegar i pogoda', desc: 'Godzina, data i temperatura jako trzy kolorowe bloki w jednym kafelku.', w: 2.4, every: 1000, data: withWeather,
  tile: () => { const t = todayTemp(); const blk = (c, v) => `<span style="background:${c};color:#fff;border-radius:7px;padding:4px 6px;font-weight:700">${v}</span>`; return blk('#e8624a', fmt.time().split(' ')[0]) + blk('#3c7be0', new Date().getDate()) + blk('#2fa36b', t != null ? Math.round(t) + '°' : '–'); } });
