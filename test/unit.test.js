// node --test test/  — pure logic: ICS parsing, daily series, screen time, secret host binding.
const test = require('node:test');
const assert = require('node:assert');
const ICS = require('../renderer/lib/ics');
const Series = require('../renderer/lib/series');
const st = require('../lib/screentime');
const secrets = require('../lib/secrets');

test('ics: folded lines, all-day, UTC and weekly BYDAY with COUNT', () => {
  const txt = 'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nSUMMARY:Wykład z\r\n  analizy\r\nDTSTART:20261207T090000Z\r\nDTEND:20261207T103000Z\r\nRRULE:FREQ=WEEKLY;BYDAY=MO,WE;COUNT=4\r\nEND:VEVENT\r\n'
    + 'BEGIN:VEVENT\r\nSUMMARY:Urlop\r\nDTSTART;VALUE=DATE:20261224\r\nEND:VEVENT\r\nEND:VCALENDAR';
  const evs = ICS.parse(txt);
  assert.strictEqual(evs.length, 2);
  assert.strictEqual(evs[0].title, 'Wykład z analizy');
  assert.strictEqual(evs[1].allDay, true);
  const occ = ICS.occurrences(evs, Date.UTC(2026, 11, 1), Date.UTC(2027, 0, 31));
  const lectures = occ.filter(o => o.title.startsWith('Wykład'));
  assert.strictEqual(lectures.length, 4); // Mon 7, Wed 9, Mon 14, Wed 16
  assert.strictEqual(lectures[0].end - lectures[0].start, 90 * 60e3);
  assert.deepStrictEqual(lectures.map(o => new Date(o.start).getUTCDate()), [7, 9, 14, 16]);
});

test('ics: monthly UNTIL stops and window filters', () => {
  const evs = ICS.parse('BEGIN:VEVENT\nSUMMARY:Czynsz\nDTSTART;VALUE=DATE:20260110\nRRULE:FREQ=MONTHLY;UNTIL=20260415\nEND:VEVENT');
  const occ = ICS.occurrences(evs, new Date(2026, 0, 1).getTime(), new Date(2027, 0, 1).getTime());
  assert.deepStrictEqual(occ.map(o => new Date(o.start).getMonth()), [0, 1, 2, 3]);
});

test('series: daily buckets, sum, week change, merge, runout', () => {
  const now = new Date(2026, 11, 5, 15).getTime();
  const s = Series.daily([{ t: now, amount: 10 }, { t: now - 864e5, amount: 5 }, { t: now - 40 * 864e5, amount: 99 }], 14, now);
  assert.strictEqual(s.length, 14);
  assert.strictEqual(s.at(-1).amount, 10);
  assert.strictEqual(Series.sum(s), 15);
  const w = Series.daily([...Array(7)].map((_, i) => ({ t: now - i * 864e5, amount: 2 })).concat([...Array(7)].map((_, i) => ({ t: now - (i + 7) * 864e5, amount: 1 }))), 14, now);
  assert.strictEqual(Series.weekChange(w), 100);
  assert.strictEqual(Series.sum(Series.merge([s, s])), 30);
  assert.strictEqual(Series.runout(50, 0, 100), 200); // half used in 100ms -> full at 200ms
  assert.strictEqual(Series.runout(0, 0, 100), null);
});

test('screentime: counts active seconds by hour and app, skips idle', () => {
  let s = {};
  const t = new Date(2026, 11, 5, 14, 30);
  s = st.addTick(s, t, 'Code.exe', 1000);
  s = st.addTick(s, t, 'Code.exe', 1000);
  s = st.addTick(s, t, 'chrome.exe', 10 * 60e3); // idle
  s = st.addTick(s, t, null, 0);
  const day = s['2026-12-05'];
  assert.strictEqual(day.hours[14], 2);
  assert.strictEqual(day.apps.Code, 2);
  assert.strictEqual(day.byHour[14].Code, 2);
  assert.strictEqual(day.apps.chrome, undefined);
  s = st.addTick(s, new Date(2026, 11, 25), 'x.exe', 0); // > 14 days later prunes the old day
  assert.strictEqual(s['2026-12-05'], undefined);
});

test('secrets: substituted only for the owning host', () => {
  const get = k => ({ stripe: 'rk_123', gmail: 'a@b.c:pw' })[k];
  assert.strictEqual(secrets.substitute('Bearer {{secret:stripe}}', 'api.stripe.com', get), 'Bearer rk_123');
  assert.throws(() => secrets.substitute('{{secret:stripe}}', 'evil.example', get));
  assert.strictEqual(secrets.substitute('Basic {{secret64:gmail}}', 'mail.google.com', get), 'Basic ' + Buffer.from('a@b.c:pw').toString('base64'));
  assert.ok(secrets.allowed('shopify', 'shop.myshopify.com'));
  assert.ok(!secrets.allowed('shopify', 'myshopify.com.evil.io'));
});

test('Claude transcript usage is read incrementally', async () => {
  const { fileUsage } = require('../lib/ai-local');
  const f = require('path').join(require('os').tmpdir(), `nimbar-usage-${process.pid}.jsonl`);
  const line = (model, n, t) => JSON.stringify({ timestamp: new Date(t).toISOString(), message: { model, usage: { input_tokens: n, output_tokens: 1 } } }) + '\n';
  const now = Date.now(), since = now - 5 * 3600e3;
  require('fs').writeFileSync(f, line('opus', 10, now - 6 * 3600e3) + '{"type":"user"}\n' + line('opus', 20, now));
  let u = await fileUsage(f, since);
  assert.deepStrictEqual(u.models, { opus: 32 });
  assert.deepStrictEqual(u.recent.map(r => r[1]), [21]);
  require('fs').appendFileSync(f, line('sonnet', 4, now));
  u = await fileUsage(f, since);
  assert.deepStrictEqual(u.models, { opus: 32, sonnet: 5 }); // only the appended line was added
  // a line longer than the 1 MB read buffer, then one caught half-written: counted once it is complete
  const big = JSON.stringify({ timestamp: new Date(now).toISOString(), pad: 'x'.repeat(3 << 20), message: { model: 'haiku', usage: { input_tokens: 7, output_tokens: 0 } } }) + '\n';
  const half = line('haiku', 100, now);
  require('fs').appendFileSync(f, big + half.slice(0, -5));
  u = await fileUsage(f, since);
  assert.deepStrictEqual(u.models, { opus: 32, sonnet: 5, haiku: 7 });
  require('fs').appendFileSync(f, half.slice(-5));
  u = await fileUsage(f, since);
  assert.deepStrictEqual(u.models, { opus: 32, sonnet: 5, haiku: 108 });
  require('fs').unlinkSync(f);
});

test('hit: cursor against window-relative rects, offset by the window position', () => {
  const hit = require('../lib/hit');
  const b = { x: 1920, y: 480, width: 1920, height: 650 }, dock = [[700, 600, 500, 48]];
  assert.strictEqual(hit.inside(dock, { x: 2700, y: 1100 }, b), true);
  assert.strictEqual(hit.inside(dock, { x: 2700, y: 900 }, b), false); // empty band above the dock clicks through
  assert.strictEqual(hit.inside(dock, { x: 700, y: 1100 }, b), false); // same spot on the other monitor
  assert.strictEqual(hit.inside([], { x: 2700, y: 1100 }, b), false);
  assert.strictEqual(hit.near(dock, { x: 2700, y: 950 }, b, 160), true); // the band above the dock
  assert.strictEqual(hit.near(dock, { x: 2700, y: 600 }, b, 160), false); // inside the window, far from the dock
  assert.strictEqual(hit.near(dock, { x: 2400, y: 1100 }, b, 160), false); // beside the dock, past the band
  assert.strictEqual(hit.near([], { x: 2700, y: 1100 }, b, 160), false);
});
