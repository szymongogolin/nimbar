// Minimal iCalendar reader for Google / Outlook / iCloud secret ICS links.
(function (root, f) { if (typeof module === 'object' && module.exports) module.exports = f(); else root.ICS = f(); })(this, function () {
  // shortcut: TZID times are read as local time and EXDATE is ignored; fine for one-timezone calendars.
  function parseDate(v) {
    const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/.exec(String(v).trim());
    if (!m) return null;
    const [, y, mo, d, h = '0', mi = '0', s = '0', z] = m;
    const t = z ? Date.UTC(+y, +mo - 1, +d, +h, +mi, +s) : new Date(+y, +mo - 1, +d, +h, +mi, +s).getTime();
    return { t, allDay: !m[4] };
  }
  const unesc = s => s.replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1');

  function parse(text) {
    const lines = String(text).replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n');
    const events = [];
    let ev = null;
    for (const line of lines) {
      if (line === 'BEGIN:VEVENT') ev = {};
      else if (line === 'END:VEVENT') { if (ev && ev.start != null) events.push(ev); ev = null; }
      else if (ev) {
        const i = line.indexOf(':');
        if (i < 0) continue;
        const name = line.slice(0, i).split(';')[0];
        const val = line.slice(i + 1);
        if (name === 'SUMMARY') ev.title = unesc(val);
        else if (name === 'LOCATION') ev.location = unesc(val);
        else if (name === 'DTSTART') { const d = parseDate(val); if (d) { ev.start = d.t; ev.allDay = d.allDay; } }
        else if (name === 'DTEND') { const d = parseDate(val); if (d) ev.end = d.t; }
        else if (name === 'RRULE') ev.rrule = Object.fromEntries(val.split(';').map(p => p.split('=')));
      }
    }
    return events;
  }

  const DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
  // Occurrences overlapping [from, to), sorted by start.
  function occurrences(events, from, to) {
    const out = [];
    for (const e of events) {
      const dur = Math.max(0, (e.end || e.start) - e.start);
      const push = t => { if (t + dur >= from && t < to) out.push({ title: e.title || '(bez tytułu)', start: t, end: t + dur, allDay: !!e.allDay, location: e.location }); };
      if (!e.rrule) { push(e.start); continue; }
      const r = e.rrule, iv = +(r.INTERVAL || 1);
      const until = r.UNTIL ? parseDate(r.UNTIL).t : Infinity;
      let count = r.COUNT ? +r.COUNT : Infinity;
      const byday = r.FREQ === 'WEEKLY' && r.BYDAY ? r.BYDAY.split(',').map(d => DAYS.indexOf(d.slice(-2))) : null;
      // shortcut: at most 3000 steps from DTSTART; daily series older than ~8 years stop early.
      for (let n = 0; n < 3000 && count > 0; n++) {
        const d = new Date(e.start);
        if (r.FREQ === 'DAILY') d.setDate(d.getDate() + n * iv);
        else if (r.FREQ === 'WEEKLY') d.setDate(d.getDate() + n * 7 * iv);
        else if (r.FREQ === 'MONTHLY') d.setMonth(d.getMonth() + n * iv);
        else if (r.FREQ === 'YEARLY') d.setFullYear(d.getFullYear() + n * iv);
        else { push(e.start); break; }
        if (d.getTime() > until || d.getTime() >= to) break;
        const times = byday
          ? byday.map(wd => { const x = new Date(d); x.setDate(d.getDate() - d.getDay() + wd); return x.getTime(); }).filter(t => t >= e.start).sort((a, b) => a - b)
          : [d.getTime()];
        for (const t of times) { if (t > until || count <= 0) break; count--; push(t); }
      }
    }
    return out.sort((a, b) => a.start - b.start);
  }

  return { parse, occurrences, parseDate };
});
