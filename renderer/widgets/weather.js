// Weather: one Open-Meteo source (no key) for six tiles; the city is shared by all of them.
const WMO = { 0: ['☀️', 'Bezchmurnie'], 1: ['🌤️', 'Przeważnie pogodnie'], 2: ['⛅', 'Częściowe zachmurzenie'], 3: ['☁️', 'Pochmurno'], 45: ['🌫️', 'Mgła'], 48: ['🌫️', 'Szadź'],
  51: ['🌦️', 'Lekka mżawka'], 53: ['🌦️', 'Mżawka'], 55: ['🌧️', 'Gęsta mżawka'], 61: ['🌦️', 'Słaby deszcz'], 63: ['🌧️', 'Deszcz'], 65: ['🌧️', 'Ulewa'], 66: ['🌧️', 'Marznący deszcz'], 67: ['🌧️', 'Marznący deszcz'],
  71: ['🌨️', 'Słaby śnieg'], 73: ['🌨️', 'Śnieg'], 75: ['❄️', 'Intensywny śnieg'], 77: ['🌨️', 'Ziarna śniegu'], 80: ['🌦️', 'Przelotny deszcz'], 81: ['🌧️', 'Przelotne opady'], 82: ['⛈️', 'Gwałtowne opady'],
  85: ['🌨️', 'Przelotny śnieg'], 86: ['❄️', 'Śnieżyca'], 95: ['⛈️', 'Burza'], 96: ['⛈️', 'Burza z gradem'], 99: ['⛈️', 'Burza z gradem'] };
const wmo = c => WMO[c] || ['🌡️', '–'];
const city = () => S.conn.city || 'Warszawa';
const weatherSrc = () => src('weather:' + city(), 15 * 60e3, async () => {
  const g = await json(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city())}&count=1&language=pl`);
  const p = g.results?.[0];
  if (!p) throw new Error('Nie znaleziono miasta');
  const w = await json(`https://api.open-meteo.com/v1/forecast?latitude=${p.latitude}&longitude=${p.longitude}&timezone=auto&forecast_days=4`
    + '&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m,precipitation,relative_humidity_2m'
    + '&hourly=temperature_2m,weather_code,precipitation_probability&daily=weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,precipitation_sum,precipitation_probability_max');
  return { ...w, place: p.name };
});
const deg = v => v == null ? '–' : Math.round(v) + '°';
const cityCard = () => `<div class="row"><input data-change="city" value="${esc(city())}" placeholder="Miasto"><small class="muted">Open-Meteo</small></div>`;
const weatherAct = { city: (ctx, el) => { if (!el.value.trim()) return; S.conn.city = el.value.trim(); persist('conn'); inst.forEach(it => { if (it.d.cat === 'Pogoda' || /clock|today|seven/.test(it.d.id)) it.ctx.refresh(); }); } };
const nextHours = (d, n) => { const i = Math.max(0, d.hourly.time.findIndex(t => Date.parse(t) > Date.now()) - 1); return d.hourly.time.slice(i, i + n).map((t, k) => ({ t, temp: d.hourly.temperature_2m[i + k], code: d.hourly.weather_code[i + k], rain: d.hourly.precipitation_probability[i + k] })); };
const wDef = o => def({ cat: 'Pogoda', every: 15 * 60e3, data: weatherSrc, act: weatherAct, ...o,
  card: (d, ctx) => (o.card ? o.card(d, ctx) : `<div class="big">${o.tile(d, ctx)}</div>`) + cityCard(),
  insight: d => { const h = d.hourly && nextHours(d, 2)[1]; return h && h.rain >= 70 && !(d.current?.precipitation > 0) && { key: 'rain' + h.t, title: 'Za godzinę zacznie padać', sub: `${wmo(h.code)[1]} · ${h.rain}% szans w ${d.place}` }; } });

const forecastHtml = d => `<div class="row" style="justify-content:space-around">${d.daily.time.map((t, i) => `<span style="display:flex;flex-direction:column;align-items:center;gap:2px"><small>${i ? fmt.day(new Date(t)) : 'Dziś'}</small><span class="emoji">${wmo(d.daily.weather_code[i])[0]}</span><b>${deg(d.daily.temperature_2m_max[i])}</b><small>${deg(d.daily.temperature_2m_min[i])}</small></span>`).join('')}</div>`;

wDef({ id: 'weather', name: 'Pogoda', desc: 'Temperatura teraz, z dzisiejszym maksimum i minimum.', w: 2,
  tile: d => d.current ? `<span class="emoji">${wmo(d.current.weather_code)[0]}</span>${ui.stack(deg(d.current.temperature_2m), `${deg(d.daily.temperature_2m_max[0])} / ${deg(d.daily.temperature_2m_min[0])}`)}` : '–',
  card: d => d.current ? `<div class="big"><span class="emoji" style="font-size:3em">${wmo(d.current.weather_code)[0]}</span><span class="big-num">${deg(d.current.temperature_2m)}</span></div><div style="text-align:center">${wmo(d.current.weather_code)[1]} · ${esc(d.place)}</div>${forecastHtml(d)}` : '' });

wDef({ id: 'weather-details', name: 'Pogoda – szczegóły', desc: 'Wiatr, deszcz i dzisiejszy zakres temperatur.', w: 3,
  tile: d => d.current ? ui.stack(`💨 ${Math.round(d.current.wind_speed_10m)} km/h`, `wiatr`) + ui.stack(`☔ ${d.daily.precipitation_probability_max[0] ?? 0}%`, `${d.daily.precipitation_sum[0]} mm`) + ui.stack(`${deg(d.daily.temperature_2m_min[0])}–${deg(d.daily.temperature_2m_max[0])}`, 'zakres') : '–',
  card: d => d.current ? ui.kv([['Odczuwalna', deg(d.current.apparent_temperature)], ['Wiatr', Math.round(d.current.wind_speed_10m) + ' km/h'], ['Wilgotność', d.current.relative_humidity_2m + '%'], ['Szansa opadów', (d.daily.precipitation_probability_max[0] ?? 0) + '%'], ['Suma opadów', d.daily.precipitation_sum[0] + ' mm']]) : '' });

wDef({ id: 'forecast', name: 'Dziś i prognoza', desc: 'Dzisiejszy dzień obok trzech następnych.', w: 4,
  tile: d => d.daily ? d.daily.time.map((t, i) => `<span style="display:flex;flex-direction:column;align-items:center;line-height:1.1"><small>${i ? fmt.day(new Date(t)) : 'Dziś'}</small><span>${wmo(d.daily.weather_code[i])[0]} <b>${deg(d.daily.temperature_2m_max[i])}</b></span></span>`).join('') : '–',
  card: d => d.daily ? forecastHtml(d) : '' });

wDef({ id: 'weather-status', name: 'Stan pogody', desc: 'Warunki opisane słowami, z Twoim miastem.', w: 3,
  tile: d => d.current ? `<span class="emoji">${wmo(d.current.weather_code)[0]}</span>${ui.stack(wmo(d.current.weather_code)[1], `${esc(d.place)} · ${deg(d.current.temperature_2m)}`)}` : '–' });

wDef({ id: 'hourly', name: 'Godzinowa', desc: 'Najbliższe sześć godzin.', w: 4.2,
  tile: d => d.hourly ? nextHours(d, 6).map(h => `<span style="display:flex;flex-direction:column;align-items:center;line-height:1.1"><small>${new Date(h.t).getHours()}:00</small><span>${wmo(h.code)[0]}</span><b>${deg(h.temp)}</b></span>`).join('') : '–',
  card: d => d.hourly ? `${ui.spark(nextHours(d, 24).map(h => h.temp), { w: 300, h: 70 })}<ul class="list">${nextHours(d, 12).map(h => `<li><span class="grow">${new Date(h.t).getHours()}:00 ${wmo(h.code)[0]} ${wmo(h.code)[1]}</span><small>☔ ${h.rain}%</small><b>${deg(h.temp)}</b></li>`).join('')}</ul>` : '' });

function sunArc(d, w = 70, h = 34) {
  const rise = Date.parse(d.daily.sunrise[0]), set = Date.parse(d.daily.sunset[0]);
  const p = clamp((Date.now() - rise) / (set - rise), 0, 1), a = Math.PI * (1 - p);
  const cx = w / 2, r = w / 2 - 4, x = cx + Math.cos(a) * r, y = h - 2 - Math.sin(a) * (h - 8);
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><path d="M4 ${h - 2} Q ${cx} ${-h + 10} ${w - 4} ${h - 2}" fill="none" stroke="var(--line)" stroke-width="2" stroke-dasharray="3 3"/><line x1="0" y1="${h - 2}" x2="${w}" y2="${h - 2}" stroke="var(--line)"/><circle cx="${x}" cy="${y}" r="4" fill="${p > 0 && p < 1 ? 'var(--warn)' : 'var(--muted)'}"/></svg>`;
}
wDef({ id: 'sunrise', name: 'Wschód i zachód', desc: 'Gdzie jest słońce między wschodem a zachodem.', w: 3,
  tile: d => d.daily ? `${sunArc(d)}${ui.stack('↑ ' + fmt.time(new Date(d.daily.sunrise[0])), '↓ ' + fmt.time(new Date(d.daily.sunset[0])))}` : '–',
  card: d => d.daily ? `<div class="big">${sunArc(d, 260, 110)}</div>${ui.kv([['Wschód', fmt.time(new Date(d.daily.sunrise[0]))], ['Zachód', fmt.time(new Date(d.daily.sunset[0]))], ['Długość dnia', fmt.dur((Date.parse(d.daily.sunset[0]) - Date.parse(d.daily.sunrise[0])) / 1000)]])}` : '' });
