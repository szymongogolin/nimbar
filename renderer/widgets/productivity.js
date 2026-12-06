// Productivity: screen time, day timeline, timers, todos, notes, unified calendar, currency.
const dayKey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const startOfDay = (d = new Date()) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
const KINDS = [
  ['Praca/kod', '#6cb8ff', /code|devenv|idea|rider|pycharm|webstorm|windowsterminal|wt|powershell|cmd|cursor|sublime|notepad\+\+|excel|winword|powerpnt|acad|obsidian|notion/i],
  ['Przeglądarka', '#9a7bff', /chrome|firefox|msedge|brave|opera|vivaldi|arc/i],
  ['Komunikacja', '#4cd28a', /slack|teams|discord|telegram|whatsapp|outlook|zoom|signal|thunderbird|ms-teams/i],
  ['Rozrywka', '#ff8a5c', /spotify|vlc|steam|epic|game|netflix|mpc|potplayer/i],
  ['Inne', '#8c8c96', /.*/],
];
const kindOf = app => KINDS.find(k => k[2].test(app));

// ---------- screen time ----------
const screenSrc = () => src('screen', 5000, api.screen);
def({ id: 'screen-time', cat: 'Produktywność', name: 'Czas przed ekranem', desc: 'Dzisiejszy czas przed komputerem godzina po godzinie – i każda aplikacja, dzień po dniu i w tygodniu.', w: 2.6, every: 30000,
  data: screenSrc,
  tile: d => { const t = d[dayKey(new Date())]; const sum = t ? t.hours.reduce((a, b) => a + b, 0) : 0; return `${ui.stack(fmt.dur(sum), 'dziś')}${ui.bars(t ? t.hours.slice(6) : [0], { w: 60, h: 26, hi: new Date().getHours() - 6 })}`; },
  card: (d, ctx) => {
    const days = Array.from({ length: 7 }, (_, i) => { const x = new Date(); x.setDate(x.getDate() - 6 + i); return x; });
    const tot = k => d[k] ? d[k].hours.reduce((a, b) => a + b, 0) : 0;
    const view = ctx.cfg.view || 'day';
    const apps = {};
    (view === 'day' ? [days[6]] : days).forEach(x => Object.entries(d[dayKey(x)]?.apps || {}).forEach(([a, s]) => { apps[a] = (apps[a] || 0) + s; }));
    const top = Object.entries(apps).sort((a, b) => b[1] - a[1]).slice(0, 8);
    const today = d[dayKey(new Date())];
    return `<div class="seg"><button data-act="view" data-v="day" class="${view === 'day' ? 'on' : ''}">Dziś</button><button data-act="view" data-v="week" class="${view === 'week' ? 'on' : ''}">Tydzień</button></div>
      ${view === 'day' ? `<b class="big-num">${fmt.dur(tot(dayKey(new Date())))}</b>${ui.bars(today?.hours || Array(24).fill(0), { w: 300, h: 70, hi: new Date().getHours() })}<div class="row" style="justify-content:space-between"><small>0:00</small><small>12:00</small><small>23:00</small></div>`
        : `<b class="big-num">${fmt.dur(days.reduce((a, x) => a + tot(dayKey(x)), 0))}</b>${ui.bars(days.map(x => tot(dayKey(x))), { w: 300, h: 70, hi: 6 })}<div class="row" style="justify-content:space-between">${days.map(x => `<small>${fmt.day(x).slice(0, 2)}</small>`).join('')}</div>`}
      <ul class="list">${top.map(([a, s]) => `<li><i style="width:8px;height:8px;border-radius:50%;background:${kindOf(a)[1]}"></i><span class="grow">${esc(a)}</span><b>${fmt.dur(s)}</b></li>`).join('') || '<li class="muted">Brak danych – czas liczy się, gdy dok działa.</li>'}</ul>`;
  },
  act: { view: (ctx, el) => { ctx.cfg.view = el.dataset.v; ctx.save(); ctx.render(); } } });

// ---------- day timeline ----------
function timeline(d, h = 30) {
  const today = d[dayKey(new Date())];
  const seg = (from, to, color, extra = '') => `<i style="left:${from / 24 * 100}%;width:${Math.max(.3, (to - from) / 24 * 100)}%;background:${color};${extra}"></i>`;
  let html = '';
  (today?.byHour || []).forEach((apps, hr) => {
    const kinds = {};
    Object.entries(apps).forEach(([a, s]) => { const k = kindOf(a); kinds[k[0]] = (kinds[k[0]] || 0) + s; });
    let x = hr;
    for (const k of KINDS) { const s = kinds[k[0]]; if (!s) continue; html += seg(x, x + s / 3600, k[1], 'opacity:.85'); x += s / 3600; }
  });
  const hrs = t => { const x = new Date(t); return x.getHours() + x.getMinutes() / 60; };
  const sod = startOfDay();
  S.focusLog.filter(f => f.start >= sod).forEach(f => { html += seg(hrs(f.start), hrs(f.end), 'transparent', 'top:auto;height:4px;bottom:0;background:var(--bad)'); });
  (peek('cal:events') || []).filter(e => e.start >= sod && e.start < sod + 864e5 && !e.allDay && e.kind === 'event').forEach(e => { html += seg(hrs(e.start), hrs(e.end || e.start + 1800e3), 'transparent', 'height:4px;background:var(--warn)'); });
  const w = peek('weather:' + (S.conn.city || 'Warszawa'));
  if (w?.daily) [w.daily.sunrise[0], w.daily.sunset[0]].forEach(s => { html += seg(hrs(Date.parse(s)), hrs(Date.parse(s)) + .05, 'var(--warn)'); });
  html += seg(hrs(Date.now()), hrs(Date.now()) + .06, 'var(--fg)');
  return `<span class="tl" style="height:${h}px;flex:1;width:100%">${html}</span>`;
}
def({ id: 'day-timeline', cat: 'Produktywność', name: 'Oś dnia', desc: 'Cały dzień na jednej linii: godziny według rodzaju aplikacji, rundy skupienia, spotkania, wschód i zachód słońca.', w: 4.4, every: 60000,
  data: screenSrc,
  tile: d => timeline(d, 22),
  card: d => `${timeline(d, 46)}<div class="row" style="justify-content:space-between"><small>0:00</small><small>6:00</small><small>12:00</small><small>18:00</small><small>24:00</small></div>
    <div class="row">${KINDS.map(k => `<small><i style="display:inline-block;width:8px;height:8px;border-radius:2px;background:${k[1]}"></i> ${k[0]}</small>`).join('')}<small><i style="display:inline-block;width:8px;height:3px;background:var(--bad)"></i> skupienie</small><small><i style="display:inline-block;width:8px;height:3px;background:var(--warn)"></i> spotkania / słońce</small></div>` });

// ---------- pomodoro, timer, stopwatch ----------
const leftOf = c => c.end ? (c.end - Date.now()) / 1000 : c.left;
def({ id: 'pomodoro', cat: 'Produktywność', name: 'Pomodoro', desc: 'Rundy skupienia i przerwy, które uruchamiasz i pomijasz z doku.', w: 2.4, every: 1000,
  defaults: { focus: 25, brk: 5, phase: 'focus', end: null, left: null },
  data: ctx => {
    const c = ctx.cfg;
    if (c.end && Date.now() >= c.end) {
      if (c.phase === 'focus') { S.focusLog.push({ start: c.end - c.focus * 60e3, end: c.end }); S.focusLog = S.focusLog.slice(-200); persist('focusLog'); }
      notify({ key: 'pomo' + c.end, title: c.phase === 'focus' ? 'Koniec rundy skupienia' : 'Koniec przerwy', sub: c.phase === 'focus' ? `Czas na ${c.brk} min przerwy.` : 'Wracamy do pracy?' });
      c.phase = c.phase === 'focus' ? 'break' : 'focus'; c.end = null; c.left = null; ctx.save();
    }
    return { rounds: S.focusLog.filter(f => f.start >= startOfDay()).length };
  },
  tile: (d, ctx) => { const c = ctx.cfg; const total = (c.phase === 'focus' ? c.focus : c.brk) * 60; const left = leftOf(c) ?? total;
    return `${ui.ring((1 - left / total) * 100, c.phase === 'focus' ? '🎯' : '☕', { size: 32, color: c.phase === 'focus' ? 'var(--bad)' : 'var(--good)' })}${ui.stack(fmt.clock(left), `${d.rounds || 0} rund dziś`)}<span class="ctrl"><button data-act="toggle">${icon(c.end ? 'pause' : 'play', 12)}</button></span>`; },
  card: (d, ctx) => `<div class="row">Skupienie <input type="number" min="1" max="180" value="${ctx.cfg.focus}" data-change="focus" style="width:70px"> min · Przerwa <input type="number" min="1" max="60" value="${ctx.cfg.brk}" data-change="brk" style="width:70px"> min</div>
    <div class="row"><button data-act="toggle">${ctx.cfg.end ? 'Pauza' : 'Start'}</button><button data-act="skip" class="ghost">Pomiń</button><button data-act="reset" class="ghost">Reset</button></div><small class="muted">Dziś: ${d.rounds || 0} rund skupienia.</small>`,
  act: {
    toggle: ctx => { const c = ctx.cfg; if (c.end) { c.left = leftOf(c); c.end = null; } else c.end = Date.now() + (c.left ?? (c.phase === 'focus' ? c.focus : c.brk) * 60) * 1000; ctx.save(); ctx.render(); },
    skip: ctx => { const c = ctx.cfg; c.phase = c.phase === 'focus' ? 'break' : 'focus'; c.end = null; c.left = null; ctx.save(); ctx.render(); },
    reset: ctx => { Object.assign(ctx.cfg, { phase: 'focus', end: null, left: null }); ctx.save(); ctx.render(); },
    focus: (ctx, el) => { ctx.cfg.focus = clamp(+el.value || 25, 1, 180); ctx.save(); },
    brk: (ctx, el) => { ctx.cfg.brk = clamp(+el.value || 5, 1, 60); ctx.save(); },
  } });

def({ id: 'timer', cat: 'Produktywność', name: 'Minutnik', desc: 'Odliczanie uruchamiane jednym kliknięciem.', w: 2, every: 1000, defaults: { mins: 5, end: null, left: null },
  data: ctx => { const c = ctx.cfg; if (c.end && Date.now() >= c.end) { notify({ key: 'timer' + c.end, title: 'Minutnik: czas minął', sub: `${c.mins} min` }); c.end = null; c.left = null; ctx.save(); } return {}; },
  tile: (_, ctx) => `${icon('clockic', 18)}<b>${fmt.clock(leftOf(ctx.cfg) ?? ctx.cfg.mins * 60)}</b><span class="ctrl"><button data-act="toggle">${icon(ctx.cfg.end ? 'pause' : 'play', 12)}</button></span>`,
  card: (_, ctx) => `<div class="dial">${[1, 3, 5, 10, 15, 25, 30, 45, 60].map(m => `<button data-act="preset" data-m="${m}" class="${ctx.cfg.mins === m ? 'on' : ''}">${m} min</button>`).join('')}</div><div class="row"><button data-act="toggle">${ctx.cfg.end ? 'Pauza' : 'Start'}</button><button class="ghost" data-act="reset">Reset</button></div>`,
  act: {
    toggle: ctx => { const c = ctx.cfg; if (c.end) { c.left = leftOf(c); c.end = null; } else c.end = Date.now() + (c.left ?? c.mins * 60) * 1000; ctx.save(); ctx.render(); },
    preset: (ctx, el) => { Object.assign(ctx.cfg, { mins: +el.dataset.m, end: null, left: null }); ctx.save(); ctx.render(); },
    reset: ctx => { Object.assign(ctx.cfg, { end: null, left: null }); ctx.save(); ctx.render(); },
  } });

const swTime = c => (c.acc || 0) + (c.start ? Date.now() - c.start : 0);
def({ id: 'stopwatch', cat: 'Produktywność', name: 'Stoper', desc: 'Start, pauza i okrążenia z doku; karta zapamiętuje każde okrążenie.', w: 2.4, every: 1000, defaults: { start: null, acc: 0, laps: [] },
  tile: (_, ctx) => `<b>${fmt.clock(swTime(ctx.cfg) / 1000)}</b><span class="ctrl"><button data-act="toggle">${icon(ctx.cfg.start ? 'pause' : 'play', 12)}</button><button data-act="lap" title="Okrążenie">⏱</button></span>`,
  card: (_, ctx) => `<div class="big"><span class="big-num">${fmt.clock(swTime(ctx.cfg) / 1000)}</span></div><div class="row"><button data-act="toggle">${ctx.cfg.start ? 'Pauza' : 'Start'}</button><button data-act="lap">Okrążenie</button><button class="ghost" data-act="reset">Reset</button></div>
    <ul class="list">${ctx.cfg.laps.map((l, i) => `<li><span class="grow">Okrążenie ${i + 1}</span><small>+${fmt.clock((l - (ctx.cfg.laps[i - 1] || 0)) / 1000)}</small><b>${fmt.clock(l / 1000)}</b></li>`).reverse().join('')}</ul>`,
  act: {
    toggle: ctx => { const c = ctx.cfg; if (c.start) { c.acc = swTime(c); c.start = null; } else c.start = Date.now(); ctx.save(); ctx.render(); },
    lap: ctx => { if (swTime(ctx.cfg)) { ctx.cfg.laps.push(swTime(ctx.cfg)); ctx.save(); ctx.render(); } },
    reset: ctx => { Object.assign(ctx.cfg, { start: null, acc: 0, laps: [] }); ctx.save(); ctx.render(); },
  } });

// ---------- todos & notes ----------
const rerenderAll = id => inst.forEach(it => { if (it.d.id === id) it.ctx.render(); });
def({ id: 'todos', cat: 'Produktywność', name: 'Zadania', desc: 'Najbliższe otwarte zadanie z pierścieniem postępu; odhaczasz je z doku.', w: 3,
  tile: () => { const open = S.todos.filter(t => !t.done); const pct = S.todos.length ? (1 - open.length / S.todos.length) * 100 : 0;
    return `${ui.ring(pct, `${S.todos.length - open.length}/${S.todos.length}`, { size: 32 })}<span class="stack" style="flex:1">${open[0] ? esc(open[0].text) : '<span class="muted">Wszystko zrobione</span>'}</span>${open[0] ? '<span class="ctrl"><button data-act="doneNext" title="Zrobione">✓</button></span>' : ''}`; },
  card: () => `<input data-enter="add" placeholder="Nowe zadanie i Enter"><ul class="list">${S.todos.map(t => `<li class="${t.done ? 'done' : ''}"><input type="checkbox" style="width:auto" data-act="tick" data-id="${t.id}" ${t.done ? 'checked' : ''}><span class="grow">${esc(t.text)}</span><button class="ic" data-act="del" data-id="${t.id}">×</button></li>`).join('')}</ul>
    ${S.todos.some(t => t.done) ? '<button class="ghost" data-act="clear">Usuń zrobione</button>' : ''}`,
  act: {
    add: (ctx, el) => { const v = el.value.trim(); if (!v) return; S.todos.push({ id: Date.now(), text: v, done: false }); persist('todos'); el.value = ''; rerenderAll('todos'); renderPanel(true); $('#panel input[data-enter]')?.focus(); },
    tick: (ctx, el) => { const t = S.todos.find(x => x.id === +el.dataset.id); t.done = !t.done; persist('todos'); rerenderAll('todos'); },
    doneNext: () => { const t = S.todos.find(x => !x.done); if (t) { t.done = true; persist('todos'); rerenderAll('todos'); } },
    del: (ctx, el) => { S.todos = S.todos.filter(x => x.id !== +el.dataset.id); persist('todos'); rerenderAll('todos'); },
    clear: () => { S.todos = S.todos.filter(x => !x.done); persist('todos'); rerenderAll('todos'); },
  } });

let noteTimer;
def({ id: 'notes', cat: 'Produktywność', name: 'Notatki', desc: 'Twoja ostatnia notatka, jedno kliknięcie od edycji.', w: 3,
  tile: () => `<span class="stack" style="flex:1"><b>${esc((S.notes[0]?.text || 'Nowa notatka…').split('\n')[0])}</b><small>${S.notes[0] ? fmt.rel(S.notes[0].t) : ''}</small></span>`,
  card: (_, ctx) => { const n = S.notes.find(x => x.id === ctx.cfg.sel) || S.notes[0];
    return `<textarea data-change="edit" data-live placeholder="Pisz…" data-id="${n?.id || ''}">${esc(n?.text || '')}</textarea><div class="row"><button data-act="new">Nowa notatka</button>${n ? '<button class="ghost" data-act="del">Usuń</button>' : ''}</div>
      <ul class="list">${S.notes.map(x => `<li data-act="sel" data-id="${x.id}" style="cursor:pointer;${x === n ? 'outline:1px solid var(--accent)' : ''}"><span class="grow">${esc(x.text.split('\n')[0] || '(pusta)')}</span><small>${fmt.rel(x.t)}</small></li>`).join('')}</ul>`; },
  act: {
    edit: (ctx, el) => {
      let n = S.notes.find(x => x.id === +el.dataset.id);
      if (!n) { n = { id: Date.now(), text: '', t: Date.now() }; S.notes.unshift(n); el.dataset.id = n.id; ctx.cfg.sel = n.id; }
      n.text = el.value; n.t = Date.now();
      S.notes = [n, ...S.notes.filter(x => x !== n)];
      clearTimeout(noteTimer); noteTimer = setTimeout(() => { persist('notes'); rerenderAll('notes'); }, 500);
    },
    new: ctx => { const n = { id: Date.now(), text: '', t: Date.now() }; S.notes.unshift(n); ctx.cfg.sel = n.id; persist('notes'); renderPanel(true); $('#panel textarea')?.focus(); },
    del: ctx => { const n = S.notes.find(x => x.id === ctx.cfg.sel) || S.notes[0]; S.notes = S.notes.filter(x => x !== n); persist('notes'); ctx.cfg.sel = null; rerenderAll('notes'); renderPanel(true); },
    sel: (ctx, el) => { ctx.cfg.sel = +el.dataset.id; renderPanel(true); },
  } });

// ---------- unified calendar ----------
const KIND_LABEL = { event: 'Wydarzenie', renewal: 'Odnowienie', payout: 'Wypłata', ai: 'Reset limitu AI', other: 'Inne' };
function expandItems(from, to) {
  const out = [];
  for (const it of S.cal.items) {
    const base = new Date(it.date);
    for (let n = 0; n < 400; n++) {
      const d = new Date(base);
      if (it.repeat === 'monthly') d.setMonth(base.getMonth() + n); else if (it.repeat === 'yearly') d.setFullYear(base.getFullYear() + n); else if (n) break;
      if (d.getTime() >= to) break;
      if (d.getTime() >= from) out.push({ title: it.title, start: d.getTime(), allDay: !it.date.includes('T'), kind: it.kind, src: 'Ręcznie' });
    }
  }
  return out;
}
async function calEvents() {
  const from = startOfDay(), to = from + 45 * 864e5;
  const out = expandItems(from, to);
  await Promise.all(S.cal.feeds.map(async f => {
    try {
      const evs = await src('ics:' + f.url, 15 * 60e3, async () => { const r = await api.http({ url: f.url.replace(/^webcal:/i, 'https:') }); if (!r.ok) throw new Error('HTTP ' + r.status); return ICS.parse(r.text); });
      out.push(...ICS.occurrences(evs, from, to).map(e => ({ ...e, kind: 'event', src: f.name || 'Kalendarz' })));
    } catch (e) { out.push({ title: `Nie udało się pobrać: ${f.name || f.url}`, start: from, allDay: true, kind: 'other', src: 'błąd' }); }
  }));
  // limit resets reported by AI widgets, payouts reported by store widgets
  for (const [k, label] of [['ai:claude', 'Claude'], ['ai:codex', 'ChatGPT']]) {
    const v = peek(k);
    for (const [w, wl] of [['session', 'sesja'], ['weekly', 'tydzień']]) if (v?.[w]?.resetsAt > Date.now()) out.push({ title: `${label}: reset limitu (${wl})`, start: v[w].resetsAt, kind: 'ai', src: label });
  }
  (peek('stripe:payouts') || []).forEach(p => out.push({ title: `Wypłata Stripe ${fmt.money(p.amount, p.currency)}`, start: p.t, allDay: true, kind: 'payout', src: 'Stripe' }));
  return out.sort((a, b) => a.start - b.start);
}
def({ id: 'calendar', cat: 'Produktywność', name: 'Kalendarz', desc: 'Najbliższe wydarzenie i ile do niego zostało. Google, Outlook i iCloud obok odnowień, wypłat i resetów limitów AI.', w: 3.2, every: 60000,
  data: () => src('cal:events', 60e3, calEvents),
  tile: d => { const next = (Array.isArray(d) ? d : []).find(e => (e.end || e.start) >= Date.now() && e.kind !== 'ai') || (Array.isArray(d) ? d : [])[0];
    return `<span class="stack" style="align-items:center"><small style="color:var(--bad);font-weight:700">${fmt.day().toUpperCase()}</small><b>${new Date().getDate()}</b></span>${next ? ui.stack(esc(next.title), next.allDay ? fmt.date(new Date(next.start), { weekday: 'short', day: 'numeric', month: 'short' }) : `${fmt.time(new Date(next.start))} · ${fmt.rel(next.start)}`) : '<small>Brak wydarzeń</small>'}`; },
  card: (d, ctx) => {
    const list = (Array.isArray(d) ? d : []).filter(e => (e.end || e.start) >= Date.now() - 3600e3).slice(0, 40);
    let lastDay = '';
    return `<ul class="list" style="max-height:240px;overflow:auto">${list.map(e => { const day = fmt.date(new Date(e.start), { weekday: 'long', day: 'numeric', month: 'short' }); const h = day !== lastDay ? `<h4>${day}</h4>` : ''; lastDay = day;
        return `${h}<li><span class="grow">${esc(e.title)}<br><small>${esc(e.src)} · ${KIND_LABEL[e.kind] || ''}</small></span><small>${e.allDay ? 'cały dzień' : fmt.time(new Date(e.start))}</small></li>`; }).join('') || '<li class="muted">Pusto. Dodaj kalendarz lub pozycję poniżej.</li>'}</ul>
      <details><summary>Dodaj odnowienie / wypłatę / termin</summary><div class="pbody"><input data-cal="title" placeholder="np. Netflix, Wypłata Paddle">
        <div class="row"><input type="date" data-cal="date"><select data-cal="kind"><option value="renewal">Odnowienie</option><option value="payout">Wypłata</option><option value="other">Inne</option></select><select data-cal="repeat"><option value="none">Jednorazowo</option><option value="monthly">Co miesiąc</option><option value="yearly">Co rok</option></select></div>
        <button data-act="addItem">Dodaj</button>
        <ul class="list">${S.cal.items.map((x, i) => `<li><span class="grow">${esc(x.title)} · ${esc(x.date)}</span><button class="ic" data-act="delItem" data-i="${i}">×</button></li>`).join('')}</ul></div></details>
      <details><summary>Kalendarze (Google, Outlook, iCloud)</summary><div class="pbody"><small class="muted">Wklej tajny adres iCal (.ics): Google – Ustawienia kalendarza → „Tajny adres w formacie iCal”; Outlook – Kalendarz → Udostępnione → Publikuj → ICS; iCloud – udostępnij kalendarz publicznie (link webcal://).</small>
        <div class="row"><input data-cal="fname" placeholder="Nazwa" style="max-width:100px"><input data-cal="furl" placeholder="https://… .ics"></div><button data-act="addFeed">Dodaj kalendarz</button>
        <ul class="list">${S.cal.feeds.map((f, i) => `<li><span class="grow">${esc(f.name || f.url)}</span><button class="ic" data-act="delFeed" data-i="${i}">×</button></li>`).join('')}</ul></div></details>`;
  },
  insight: d => {
    const now = Date.now(), out = [];
    for (const e of d || []) {
      if (e.kind === 'event' && !e.allDay && e.start > now && e.start - now <= 15 * 60e3) out.push({ key: 'ev' + e.start + e.title, title: `${e.title} ${fmt.rel(e.start)}`, sub: `${fmt.time(new Date(e.start))}${e.location ? ' · ' + e.location : ''}` });
      if (e.kind === 'renewal' && e.start - now > 0 && e.start - now < 36 * 3600e3) out.push({ key: 'rn' + e.start + e.title, title: `Jutro odnowienie: ${e.title}`, sub: 'Anuluj dziś, jeśli już nie potrzebujesz.' });
    }
    return out;
  },
  act: {
    addItem: ctx => { const v = k => $(`#panel [data-cal="${k}"]`).value.trim(); if (!v('title') || !v('date')) return; S.cal.items.push({ title: v('title'), date: v('date'), kind: v('kind'), repeat: v('repeat') }); persist('cal'); cache.delete('cal:events'); ctx.refresh(); renderPanel(true); },
    delItem: (ctx, el) => { S.cal.items.splice(+el.dataset.i, 1); persist('cal'); cache.delete('cal:events'); ctx.refresh(); },
    addFeed: ctx => { const url = $('#panel [data-cal="furl"]').value.trim(); if (!/^(https|webcal):\/\//i.test(url)) return; S.cal.feeds.push({ name: $('#panel [data-cal="fname"]').value.trim(), url }); persist('cal'); cache.delete('cal:events'); ctx.refresh(); renderPanel(true); },
    delFeed: (ctx, el) => { S.cal.feeds.splice(+el.dataset.i, 1); persist('cal'); cache.delete('cal:events'); ctx.refresh(); },
  } });

def({ id: 'whatsapp', cat: 'Produktywność', name: 'WhatsApp', desc: 'Nieprzeczytane wiadomości WhatsApp i kto napisał ostatni.', w: 2.4, preview: true,
  // Reading Windows notifications needs package identity (MSIX); until then: sample + opens WhatsApp.
  sample: { unread: 3, last: 'Ania' },
  click: () => api.open('whatsapp:'),
  tile: d => `${icon('chat', 18)}${ui.stack(`${d.unread} nieprzeczytane`, esc(d.last))}` });

def({ id: 'currency', cat: 'Produktywność', name: 'Waluty', desc: 'Przeliczanie walut po bieżących kursach.', w: 2.4, every: 3600e3, defaults: { from: 'USD', to: 'PLN', amount: 100 },
  data: ctx => src('fx:' + ctx.cfg.from, 3600e3, () => json(`https://open.er-api.com/v6/latest/${ctx.cfg.from}`)),
  tile: (d, ctx) => ui.stack(`1 ${ctx.cfg.from} = ${(d.rates?.[ctx.cfg.to] || 0).toFixed(3)}`, ctx.cfg.to),
  card: (d, ctx) => { const cur = Object.keys(d.rates || { USD: 1, EUR: 1, PLN: 1 }); const sel = k => `<select data-change="${k}">${cur.map(c => `<option ${c === ctx.cfg[k] ? 'selected' : ''}>${c}</option>`).join('')}</select>`;
    return `<div class="row"><input type="number" value="${ctx.cfg.amount}" data-change="amount" data-live style="max-width:110px">${sel('from')}→${sel('to')}</div><div class="big"><span class="big-num">${fmt.num(ctx.cfg.amount * (d.rates?.[ctx.cfg.to] || 0))} ${esc(ctx.cfg.to)}</span></div><small class="muted">Kursy: open.er-api.com, ${d.time_last_update_utc ? esc(d.time_last_update_utc.slice(0, 16)) : ''}</small>`; },
  act: {
    amount: (ctx, el) => { ctx.cfg.amount = +el.value || 0; ctx.save(); const b = $('#panel .big-num'); if (b) b.textContent = `${fmt.num(ctx.cfg.amount * (ctx.data.rates?.[ctx.cfg.to] || 0))} ${ctx.cfg.to}`; },
    from: (ctx, el) => { ctx.cfg.from = el.value; ctx.save(); ctx.refresh(); },
    to: (ctx, el) => { ctx.cfg.to = el.value; ctx.save(); ctx.render(); },
  } });
