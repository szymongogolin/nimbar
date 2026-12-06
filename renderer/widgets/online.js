// Analytics, developer, mail & code, social: each reads one service with your own key; sample data until connected.
const acct = o => def({ every: 10 * 60e3, ...o });
const ymd = t => new Date(t).toISOString().slice(0, 10);
// Remember one value per day so follower-style tiles can show a 7-day trend.
function track(ctx, v) {
  const h = ctx.cfg.hist || {}; h[ymd(Date.now())] = v;
  ctx.cfg.hist = Object.fromEntries(Object.entries(h).sort().slice(-30)); ctx.save();
  const old = ctx.cfg.hist[ymd(daysAgo(7))];
  return old != null ? v - old : null;
}
const trend = n => n == null ? '' : `<span class="${n >= 0 ? 'up' : 'down'}">${n >= 0 ? '+' : ''}${fmt.num(n)} / 7 dni</span>`;
const sampleSeries = (base, id) => sampleRev(id).series.map(x => ({ t: x.t, amount: Math.round(x.amount * base / 100) }));
const weekTile = (label, d) => d.series ? `${ui.stack(fmt.num(Series.sum(d.series.slice(-7))), `${label} ${ui.delta(Series.weekChange(d.series))}`)}${ui.spark(d.series.slice(-14).map(x => x.amount), { w: 60, h: 24 })}` : '–';
const weekCard = label => d => d.series ? `<b class="big-num">${fmt.num(Series.sum(d.series.slice(-7)))}</b> ${label} w tym tygodniu ${ui.delta(Series.weekChange(d.series))}${ui.spark(d.series.slice(-14).map(x => x.amount), { w: 300, h: 80 })}` : '';

// ---------- analytics ----------
acct({ id: 'search-console', cat: 'Analityka', name: 'Search Console', desc: 'Kliknięcia z wyszukiwarki Google z ostatnich 28 dni i ich zmiana.', w: 2.6, preview: true,
  conn: { name: 'Search Console', how: 'https://developers.google.com/oauthplayground', note: 'Token OAuth (zakres webmasters.readonly) wygasa po godzinie – stałe logowanie Google jest w planach.', fields: [{ k: 'sc_site', label: 'Usługa', plain: true, ph: 'sc-domain:example.com' }, { k: 'searchconsole', label: 'Token dostępu OAuth' }] },
  data: async () => {
    const r = await json(`https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(S.conn.sc_site)}/searchAnalytics/query`, { method: 'POST', headers: { ...bearer('searchconsole'), 'Content-Type': 'application/json' }, body: JSON.stringify({ startDate: ymd(daysAgo(57)), endDate: ymd(daysAgo(1)), dimensions: ['date'], rowLimit: 100 }) });
    const rows = (r.rows || []).map(x => ({ t: Date.parse(x.keys[0]), amount: x.clicks }));
    const s = Series.daily(rows, 56);
    return { now: Series.sum(s.slice(-28)), prev: Series.sum(s.slice(0, 28)), line: s.slice(-28).map(x => x.amount) };
  },
  sample: { now: 4210, prev: 3800, line: sampleSeries(140, 'sc').map(x => x.amount) },
  tile: d => `${ui.stack(fmt.num(d.now), `kliknięć · 28 dni ${ui.delta(d.prev ? Math.round((d.now - d.prev) / d.prev * 100) : null)}`)}${ui.spark(d.line, { w: 50, h: 24 })}` });

acct({ id: 'datafast-chart', cat: 'Analityka', name: 'DataFast – wykres', desc: 'Dzienni odwiedzający Twoją stronę z 14 dni, z sumą tygodnia i jej zmianą.', w: 3,
  conn: { name: 'DataFast', how: 'https://datafa.st/docs', fields: [{ k: 'datafast', label: 'Klucz API strony' }] },
  data: async () => {
    // shortcut: endpoint shape not verified against a live account; on error the tile keeps sample data and shows the error.
    const j = await json(`https://datafa.st/api/v1/analytics/timeseries?interval=day&startAt=${ymd(daysAgo(14))}&endAt=${ymd(Date.now())}`, { headers: bearer('datafast') });
    return { series: Series.daily((j.data || j.timeseries || []).map(x => ({ t: Date.parse(x.date || x.timestamp), amount: x.visitors || 0 })), 14) };
  },
  sample: () => ({ series: sampleSeries(60, 'datafast').slice(-14) }), tile: d => weekTile('odwiedzin', d), card: weekCard('odwiedzających') });

acct({ id: 'plausible', cat: 'Analityka', name: 'Plausible', desc: 'Odwiedzający w tym tygodniu z Plausible, z trendem.', w: 2.6,
  conn: { name: 'Plausible', how: 'https://plausible.io/docs/stats-api', fields: [{ k: 'plausible_site', label: 'Domena strony', plain: true, ph: 'example.com' }, { k: 'plausible', label: 'Klucz Stats API' }] },
  data: async () => {
    const j = await json(`https://plausible.io/api/v1/stats/timeseries?site_id=${encodeURIComponent(S.conn.plausible_site)}&period=30d&metrics=visitors`, { headers: bearer('plausible') });
    return { series: Series.daily(j.results.map(x => ({ t: Date.parse(x.date + 'T12:00'), amount: x.visitors })), 30) };
  },
  sample: () => ({ series: sampleSeries(50, 'plausible') }), tile: d => weekTile('odwiedzin', d), card: weekCard('odwiedzających') });

acct({ id: 'dub', cat: 'Analityka', name: 'Dub', desc: 'Kliknięcia w Twoje linki Dub w tym tygodniu.', w: 2.6,
  conn: { name: 'Dub', how: 'https://dub.co/docs/api-reference/tokens', fields: [{ k: 'dub', label: 'Klucz API' }] },
  data: async () => {
    const j = await json('https://api.dub.co/analytics?event=clicks&groupBy=timeseries&interval=30d', { headers: bearer('dub') });
    return { series: Series.daily(j.map(x => ({ t: Date.parse(x.start), amount: x.clicks })), 30) };
  },
  sample: () => ({ series: sampleSeries(30, 'dub') }), tile: d => weekTile('kliknięć', d), card: weekCard('kliknięć') });

// ---------- developer ----------
acct({ id: 'resend', cat: 'Deweloper', name: 'Resend', desc: 'E-maile wysłane w tym tygodniu i ile z nich doręczono.', w: 2.4,
  conn: { name: 'Resend', how: 'https://resend.com/api-keys', fields: [{ k: 'resend', label: 'Klucz API (pełny dostęp do odczytu e-maili)' }] },
  data: async () => {
    const j = await json('https://api.resend.com/emails?limit=100', { headers: bearer('resend') });
    const wk = (j.data || []).filter(e => Date.parse(e.created_at) >= daysAgo(7));
    return { sent: wk.length, delivered: wk.filter(e => e.last_event === 'delivered').length, bounced: wk.filter(e => e.last_event === 'bounced').length };
  },
  sample: { sent: 1284, delivered: 1261, bounced: 6 },
  tile: d => `${ui.ring(d.sent ? d.delivered / d.sent * 100 : 0, '', { size: 28, color: 'var(--good)' })}${ui.stack(fmt.num(d.sent) + ' wysł.', `${fmt.pct(d.sent ? d.delivered / d.sent * 100 : 0)} doręczono`)}`,
  card: d => ui.kv([['Wysłane (7 dni)', fmt.num(d.sent)], ['Doręczone', fmt.num(d.delivered)], ['Odbite', fmt.num(d.bounced)]]) });

acct({ id: 'linear', cat: 'Deweloper', name: 'Linear', desc: 'Zgłoszenia przypisane do Ciebie i to, co jest w toku.', w: 2.6,
  conn: { name: 'Linear', how: 'https://linear.app/settings/account/security', fields: [{ k: 'linear', label: 'Osobisty klucz API', ph: 'lin_api_…' }] },
  data: async () => {
    const q = '{ viewer { assignedIssues(first: 50, filter: { state: { type: { nin: ["completed", "canceled"] } } }) { nodes { identifier title url state { name type } } } } }';
    const j = await json('https://api.linear.app/graphql', { method: 'POST', headers: { Authorization: sec('linear'), 'Content-Type': 'application/json' }, body: JSON.stringify({ query: q }) });
    return { issues: j.data.viewer.assignedIssues.nodes };
  },
  sample: { issues: [{ identifier: 'ENG-142', title: 'Popraw logowanie', state: { name: 'In Progress', type: 'started' } }, { identifier: 'ENG-150', title: 'Eksport CSV', state: { name: 'Todo', type: 'unstarted' } }, { identifier: 'ENG-151', title: 'Ciemny motyw', state: { name: 'Todo', type: 'unstarted' } }] },
  tile: d => { const prog = d.issues.filter(i => i.state.type === 'started'); return ui.stack(`${d.issues.length} przypisane`, prog[0] ? `▶ ${esc(prog[0].identifier)} ${esc(prog[0].title)}` : `${prog.length} w toku`); },
  card: d => `<ul class="list">${d.issues.map((i, k) => `<li ${i.url ? `data-act="open" data-i="${k}" style="cursor:pointer"` : ''}><b>${esc(i.identifier)}</b><span class="grow">${esc(i.title)}</span><small>${esc(i.state.name)}</small></li>`).join('')}</ul>`,
  act: { open: (ctx, el) => api.open(ctx.data.issues[+el.dataset.i].url) } });

acct({ id: 'supabase', cat: 'Deweloper', name: 'Supabase', desc: 'Zapytania API do Twojego projektu i jego kondycja.', w: 2.6, every: 5 * 60e3,
  conn: { name: 'Supabase', how: 'https://supabase.com/dashboard/account/tokens', fields: [{ k: 'supabase_ref', label: 'Project ref', plain: true, ph: 'abcd1234efgh' }, { k: 'supabase', label: 'Personal access token', ph: 'sbp_…' }] },
  data: async () => {
    const ref = encodeURIComponent(S.conn.supabase_ref);
    const [health, usage] = await Promise.all([
      json(`https://api.supabase.com/v1/projects/${ref}/health?services=db&services=auth&services=rest&services=storage`, { headers: bearer('supabase') }),
      json(`https://api.supabase.com/v1/projects/${ref}/analytics/endpoints/usage.api-counts?interval=1day`, { headers: bearer('supabase') }).catch(() => null),
    ]);
    const rows = usage?.result || [];
    const total = rows.reduce((a, r) => a + (r.total_rest_requests || 0) + (r.total_auth_requests || 0) + (r.total_storage_requests || 0) + (r.total_realtime_requests || 0), 0);
    return { services: health.map(s => ({ name: s.name, ok: s.healthy })), requests: total };
  },
  sample: { services: [{ name: 'db', ok: true }, { name: 'auth', ok: true }, { name: 'rest', ok: true }, { name: 'storage', ok: true }], requests: 18234 },
  tile: d => `<span style="width:9px;height:9px;border-radius:50%;background:${d.services.every(s => s.ok) ? 'var(--good)' : 'var(--bad)'}"></span>${ui.stack(fmt.num(d.requests) + ' zapytań', d.services.every(s => s.ok) ? 'wszystko działa' : 'problem: ' + d.services.filter(s => !s.ok).map(s => s.name).join(', '))}`,
  card: d => ui.kv([['Zapytania (24h)', fmt.num(d.requests)], ...d.services.map(s => [s.name, s.ok ? '✓' : '✗'])]),
  insight: d => d.services.some(s => !s.ok) && { key: 'supa' + d.services.filter(s => !s.ok).map(s => s.name), title: 'Supabase: usługa nie odpowiada', sub: d.services.filter(s => !s.ok).map(s => s.name).join(', '), every: 3600e3 } });

// ---------- mail & code ----------
acct({ id: 'gmail', cat: 'Online i poczta', name: 'Gmail', desc: 'Nieprzeczytane wiadomości w skrzynce odbiorczej.', w: 2.4, every: 3 * 60e3,
  conn: { name: 'Gmail', how: 'https://myaccount.google.com/apppasswords', note: 'Wpisz adres i hasło aplikacji Google w formacie adres@gmail.com:haslo – zostaje zaszyfrowane na tym PC.', fields: [{ k: 'gmail', label: 'adres:hasło aplikacji', ph: 'ty@gmail.com:abcd efgh ijkl mnop' }] },
  data: async () => {
    const r = await api.http({ url: 'https://mail.google.com/mail/feed/atom', headers: { Authorization: 'Basic {{secret64:gmail}}' } });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const x = new DOMParser().parseFromString(r.text, 'text/xml');
    return { unread: +x.querySelector('fullcount')?.textContent || 0, mails: [...x.querySelectorAll('entry')].slice(0, 6).map(e => ({ title: e.querySelector('title')?.textContent, from: e.querySelector('author name')?.textContent, link: e.querySelector('link')?.getAttribute('href') })) };
  },
  sample: { unread: 7, mails: [{ title: 'Faktura za grudzień', from: 'Stripe' }, { title: 'Spotkanie w czwartek', from: 'Ola' }] },
  tile: d => `<span class="emoji">✉️</span>${ui.stack(`${d.unread} nieprzeczytane`, esc(d.mails[0]?.from || ''))}`,
  card: d => `<ul class="list">${d.mails.map((m, i) => `<li data-act="open" data-i="${i}" style="cursor:pointer"><span class="grow"><b>${esc(m.from)}</b><br>${esc(m.title)}</span></li>`).join('')}</ul><button data-act="inbox">Otwórz Gmail</button>`,
  act: { open: (ctx, el) => api.open(ctx.data.mails[+el.dataset.i]?.link || 'https://mail.google.com'), inbox: () => api.open('https://mail.google.com') } });

const GH = { name: 'GitHub', how: 'https://github.com/settings/personal-access-tokens', fields: [{ k: 'github', label: 'Token (fine-grained, tylko odczyt; notyfikacje wymagają classic z zakresem notifications)', ph: 'github_pat_…' }] };
const gh = (path, opts = {}) => json('https://api.github.com' + path, { ...opts, headers: { ...bearer('github'), Accept: 'application/vnd.github+json', 'User-Agent': 'nimbar', ...(opts.headers || {}) } });
const ghGrid = (days, cls = '') => `<span class="gh ${cls}">${days.map(d => `<i style="background:${d.c ? `color-mix(in srgb, var(--good) ${Math.min(100, 25 + d.c * 15)}%, transparent)` : 'var(--line)'}" title="${d.date}: ${d.c}"></i>`).join('')}</span>`;
function streak(days) { let s = 0; for (let i = days.length - 1; i >= 0; i--) { if (days[i].c) s++; else if (i !== days.length - 1) break; } return s; }

acct({ id: 'github-activity', cat: 'Online i poczta', name: 'Aktywność GitHub', desc: 'Twoja siatka kontrybucji i seria dni.', w: 3.4, every: 30 * 60e3, conn: GH,
  data: async () => {
    const j = await gh('/graphql', { method: 'POST', body: JSON.stringify({ query: '{ viewer { contributionsCollection { contributionCalendar { totalContributions weeks { contributionDays { contributionCount date } } } } } }' }) });
    const cal = j.data.viewer.contributionsCollection.contributionCalendar;
    return { total: cal.totalContributions, days: cal.weeks.flatMap(w => w.contributionDays).map(d => ({ date: d.date, c: d.contributionCount })) };
  },
  sample: () => { let s = 7; return { total: 1432, days: Array.from({ length: 371 }, (_, i) => ({ date: ymd(daysAgo(370 - i)), c: (s = (s * 31 + 7) % 97) % 5 === 0 ? 0 : s % 9 })) }; },
  tile: d => `${ghGrid(d.days.slice(-112))}${ui.stack(`🔥 ${streak(d.days)}`, 'dni z rzędu')}`,
  card: d => `${ghGrid(d.days.slice(-364), 'lg')}${ui.kv([['Kontrybucje (rok)', fmt.num(d.total)], ['Seria', streak(d.days) + ' dni']])}` });

acct({ id: 'github', cat: 'Online i poczta', name: 'GitHub', desc: 'Nieprzeczytane powiadomienia GitHub.', w: 1.6, every: 3 * 60e3, conn: GH,
  data: async () => ({ list: await gh('/notifications?per_page=50') }),
  sample: { list: [{ subject: { title: 'Fix crash on start', type: 'PullRequest' }, repository: { full_name: 'ty/app' } }, { subject: { title: 'Release v2', type: 'Issue' }, repository: { full_name: 'ty/app' } }] },
  tile: d => `<span class="emoji">🐙</span><b>${d.list.length}</b>`,
  card: d => `<ul class="list">${d.list.slice(0, 12).map(n => `<li><span class="grow">${esc(n.subject.title)}<br><small>${esc(n.repository.full_name)} · ${esc(n.subject.type)}</small></span></li>`).join('') || '<li class="muted">Brak nowych</li>'}</ul><button data-act="open">Otwórz powiadomienia</button>`,
  act: { open: () => api.open('https://github.com/notifications') } });

acct({ id: 'github-overview', cat: 'Online i poczta', name: 'GitHub – przegląd', desc: 'Powiadomienia, otwarte pull requesty i gwiazdki.', w: 3, every: 10 * 60e3, conn: GH,
  data: async () => {
    const [n, prs, repos] = await Promise.all([gh('/notifications?per_page=50'), gh('/search/issues?q=' + encodeURIComponent('is:pr is:open author:@me')), gh('/user/repos?per_page=100&affiliation=owner')]);
    return { notif: n.length, prs: prs.total_count, stars: repos.reduce((a, r) => a + r.stargazers_count, 0) };
  },
  sample: { notif: 4, prs: 3, stars: 812 },
  tile: d => ui.stack(`🔔 ${d.notif}`, 'powiad.') + ui.stack(`⇄ ${d.prs}`, 'PR') + ui.stack(`★ ${fmt.num(d.stars)}`, 'gwiazdki') });

acct({ id: 'leetcode', cat: 'Online i poczta', name: 'LeetCode', desc: 'Rozwiązane zadania i Twoja seria.', w: 2.6, every: 60 * 60e3,
  conn: { name: 'LeetCode', fields: [{ k: 'leetcode_user', label: 'Nazwa użytkownika (profil publiczny)', plain: true }] },
  data: async () => {
    const j = await json('https://leetcode.com/graphql', { method: 'POST', headers: { 'Content-Type': 'application/json', Referer: 'https://leetcode.com', 'User-Agent': 'Mozilla/5.0' },
      body: JSON.stringify({ query: 'query($u: String!) { matchedUser(username: $u) { submitStatsGlobal { acSubmissionNum { difficulty count } } userCalendar { streak totalActiveDays } } }', variables: { u: S.conn.leetcode_user } }) });
    const m = j.data.matchedUser; if (!m) throw new Error('Nie ma takiego użytkownika');
    const c = Object.fromEntries(m.submitStatsGlobal.acSubmissionNum.map(x => [x.difficulty, x.count]));
    return { all: c.All, easy: c.Easy, medium: c.Medium, hard: c.Hard, streak: m.userCalendar?.streak || 0 };
  },
  sample: { all: 312, easy: 140, medium: 142, hard: 30, streak: 12 },
  tile: d => ui.stack(`${d.all} rozwiązanych`, `🔥 ${d.streak} dni`) + `<small><span style="color:var(--good)">${d.easy}</span> · <span style="color:var(--warn)">${d.medium}</span> · <span style="color:var(--bad)">${d.hard}</span></small>` });

// ---------- social ----------
const social = (id, name, desc, conn, fetcher, sampleN, label = 'obserwujących', preview) => acct({ id, cat: 'Social', name, desc, w: 2.4, every: 60 * 60e3, conn, preview,
  data: async ctx => { const n = await fetcher(); return { n, delta: track(ctx, n) }; },
  sample: { n: sampleN, delta: Math.round(sampleN * .012) },
  tile: d => ui.stack(fmt.num(d.n), `${label} ${trend(d.delta)}`) });

social('x-profile', 'Profil X', 'Obserwujący Twoje konto X.', { name: 'X', how: 'https://developer.x.com/en/portal/dashboard', note: 'Wymaga klucza X API (Bearer token) – darmowy plan ma bardzo niskie limity.', fields: [{ k: 'x_user', label: 'Nazwa użytkownika', plain: true, ph: 'bez @' }, { k: 'x', label: 'Bearer token' }] },
  async () => (await json(`https://api.x.com/2/users/by/username/${encodeURIComponent(S.conn.x_user)}?user.fields=public_metrics`, { headers: bearer('x') })).data.public_metrics.followers_count, 12400, 'obserwujących', true);
social('tiktok', 'TikTok', 'Obserwujący Twój profil TikTok.', { name: 'TikTok', how: 'https://developers.tiktok.com/doc/login-kit-manage-user-access-tokens', fields: [{ k: 'tiktok', label: 'User access token (user.info.stats)' }] },
  async () => (await json('https://open.tiktokapis.com/v2/user/info/?fields=follower_count', { headers: bearer('tiktok') })).data.user.follower_count, 8800, 'obserwujących', true);
social('youtube', 'YouTube', 'Subskrybenci Twojego kanału YouTube, przez Twój własny klucz API.', { name: 'YouTube', how: 'https://developers.google.com/youtube/v3/getting-started', fields: [{ k: 'youtube_channel', label: 'ID kanału', plain: true, ph: 'UC…' }, { k: 'youtube', label: 'Klucz API Google' }] },
  async () => +(await json(`https://www.googleapis.com/youtube/v3/channels?part=statistics&id=${encodeURIComponent(S.conn.youtube_channel)}&key=${sec('youtube')}`)).items[0].statistics.subscriberCount, 5300, 'subskrybentów');
social('instagram', 'Instagram', 'Obserwujący Twoje konto Instagram, z oficjalnym tokenem.', { name: 'Instagram', how: 'https://developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login', fields: [{ k: 'instagram', label: 'Token dostępu Instagram' }] },
  async () => (await json(`https://graph.instagram.com/me?fields=followers_count&access_token=${sec('instagram')}`)).followers_count, 3900);
