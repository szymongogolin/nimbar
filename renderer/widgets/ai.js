// AI plan usage: local CLI sign-ins (Claude Code, Codex, Gemini CLI, OpenCode) read in the main process,
// plus key-based services. Windows share one shape: {session:{pct,resetsAt}, weekly:{pct,resetsAt}}.
const nextWeekday = (wd, h) => { const d = new Date(); d.setDate(d.getDate() + ((wd - d.getDay() + 7) % 7 || 7)); d.setHours(h, 0, 0, 0); return d.getTime(); };
const winSample = (s, w) => ({ session: { pct: s, resetsAt: Date.now() + 160 * 60e3 }, weekly: { pct: w, resetsAt: nextWeekday(3, 9) } });
// Reading local CLI sign-ins is opt-in: until the user allows it in a card, AI tiles show samples.
const local = kind => S.conn.ai_local ? src('ai:' + kind, kind === 'claude' ? 5 * 60e3 : 2 * 60e3, () => api.ai(kind)) : Promise.resolve(null);
const allowHtml = () => S.conn.ai_local ? '<button class="ghost" data-act-global="ai-deny">Wyłącz odczyt lokalnych logowań AI</button>' : '<p class="muted">Kafelki AI mogą czytać logowanie Claude Code, Codex CLI, Gemini CLI i historię OpenCode zapisane na tym PC (tylko odczyt; token Claude trafia wyłącznie do api.anthropic.com).</p><button data-act-global="ai-allow">Zezwól na odczyt</button>';

const PROVIDERS = {
  claude: { name: 'Claude', load: () => local('claude'), sample: () => ({ ...winSample(41, 64), topModel: 'claude-sonnet', tokens5h: 182000 }) },
  codex: { name: 'ChatGPT', load: () => local('codex'), sample: () => winSample(41, 64) },
  gemini: { name: 'Gemini', load: async ctx => { const g = await local('gemini'); return g && { session: { pct: g.prompts / (ctx?.cfg.quota || 1000) * 100, resetsAt: new Date().setHours(24, 0, 0, 0) }, prompts: g.prompts }; }, sample: () => ({ session: { pct: 18, resetsAt: new Date().setHours(24, 0, 0, 0) }, prompts: 180 }) },
  grok: { name: 'Grok', sample: () => winSample(22, 35) },
  cursor: { name: 'Cursor', sample: () => ({ session: { pct: 58, resetsAt: nextWeekday(1, 0) }, spend: 11.6, tokens: 2.4e6 }) },
  glm: { name: 'GLM', sample: () => winSample(30, 12) },
};
const winLine = (label, w, dayFmt) => w ? `<span class="stack"><small>${label}</small><b>${dayFmt ? fmt.date(new Date(w.resetsAt), { weekday: 'short', hour: 'numeric' }) : fmt.dur((w.resetsAt - Date.now()) / 1000)}</b></span>${ui.ring(w.pct, Math.round(w.pct) + '%', { size: 30, color: warnColor(w.pct) })}` : '';
const winCard = d => ui.kv([d.session && ['Sesja (5h)', `${Math.round(d.session.pct)}% · reset ${fmt.when(d.session.resetsAt)}`], d.weekly && ['Tydzień', `${Math.round(d.weekly.pct)}% · reset ${fmt.when(d.weekly.resetsAt)}`], d.topModel && ['Najczęstszy model', esc(d.topModel)], d.tokens5h && ['Tokeny (5h)', fmt.num(d.tokens5h)]]);
// "At this pace the limit runs out before it resets" – the dock steps in before you have to check.
function paceAlert(name, d) {
  const out = [];
  for (const [k, label, len] of [['session', 'sesyjny', 5 * 3600e3], ['weekly', 'tygodniowy', 7 * 864e5]]) {
    const w = d?.[k];
    if (!w?.resetsAt || w.pct < 20) continue;
    const end = Series.runout(w.pct, w.resetsAt - len);
    if (end && end < w.resetsAt) out.push({ key: `${name}${k}${w.resetsAt}`, title: `Limit ${label} ${name} skończy się ${fmt.when(end)}`, sub: `W tym tempie · reset ${fmt.when(w.resetsAt)}`, every: 12 * 3600e3 });
  }
  return out;
}
const localNote = cli => `Czyta logowanie ${cli} zapisane na tym PC – tylko do odczytu, prosto u dostawcy. Bez zainstalowanego ${cli} kafelek pokazuje próbkę.</small>${allowHtml()}<small>`;

// one plan, two rings side by side: the 5-hour window and the week, usage inside, time to reset below
const WINS = [['session', '5h'], ['weekly', 'Tydzień']];
const resetIn = w => { const s = (w?.resetsAt - Date.now()) / 1000; return !(s >= 0) ? '–' : s >= 86400 ? `${Math.floor(s / 86400)}d ${Math.floor(s % 86400 / 3600)}h` : fmt.dur(s); };
def({ id: 'ai-limits', cat: 'AI', name: 'Limity AI', desc: 'Limit 5-godzinny i tygodniowy Twojego planu AI – Claude, ChatGPT, Gemini, Grok, Cursor i inne – z czasem resetu.', w: 3.4, every: 60e3, defaults: { a: 'claude' },
  data: async ctx => {
    const d = await PROVIDERS[ctx.cfg.a].load?.(ctx);
    if (d?.session || d?.weekly) return d;
    if (d?.err) return { err: d.err }; // an honest error beats a plausible-looking sample
    return null;
  },
  sample: ctx => PROVIDERS[ctx.cfg.a].sample(),
  tile: (d, ctx) => !d.session && !d.weekly ? ui.stack(PROVIDERS[ctx.cfg.a].name, d.err ? 'błąd – kliknij' : 'brak danych') : WINS.map(([k, label]) => d[k] ? ui.ring(d[k].pct, Math.round(d[k].pct) + '%', { size: 32, color: warnColor(d[k].pct) }) + ui.stack(label, resetIn(d[k])) : '').join(''),
  card: (d, ctx) => `<div class="rings">${WINS.map(([k, label]) => d[k] ? `<div><small>${label}</small>${ui.ring(d[k].pct, Math.round(d[k].pct) + '%', { size: 96, stroke: 9, color: warnColor(d[k].pct) })}<small>reset za <b>${resetIn(d[k])}</b></small></div>` : '').join('')}</div>
    ${d.err && !d.stale ? `<p class="errline">Błąd: ${esc(d.err)}</p>` : ''}${d.stale ? `<small class="muted">Ostatni udany odczyt ${fmt.rel(d.at)} – ${esc(d.err || 'serwer chwilowo nie odpowiada')}</small>` : ''}
    <select data-change="a">${Object.entries(PROVIDERS).map(([id, p]) => `<option value="${id}" ${ctx.cfg.a === id ? 'selected' : ''}>${p.name}</option>`).join('')}</select>${allowHtml()}`,
  insight: (d, ctx) => paceAlert(PROVIDERS[ctx.cfg.a].name, d),
  act: { a: (ctx, el) => { el.blur(); ctx.cfg.a = el.value; ctx.save(); ctx.refresh(); } } });

def({ id: 'claude-usage', cat: 'AI', name: 'Claude – użycie', desc: 'Twój limit sesji Claude i kiedy się zresetuje.', w: 2.4, every: 60e3,
  data: () => local('claude').then(d => d?.session ? d : null), sample: PROVIDERS.claude.sample,
  tile: d => winLine('Sesja', d.session), card: d => winCard(d) + `<small class="muted">${localNote('Claude Code')}</small>`, insight: d => paceAlert('Claude', d) });

def({ id: 'claude-plan', cat: 'AI', name: 'Plan Claude', desc: 'Limity sesji i tygodnia Claude, plus Twój najczęściej używany model.', w: 4, every: 60e3,
  data: () => local('claude'), sample: PROVIDERS.claude.sample,
  tile: d => winLine('Sesja', d.session) + winLine('Tydzień', d.weekly, true) + (d.topModel ? ui.stack(esc(d.topModel.replace(/^claude-/, '')), 'model') : ''),
  card: d => winCard(d) + `<small class="muted">${localNote('Claude Code')}</small>`, insight: d => paceAlert('Claude', d) });

def({ id: 'chatgpt', cat: 'AI', name: 'ChatGPT – użycie', desc: 'Limity Codex w Twoim planie ChatGPT: okno 5-godzinne i tygodniowe.', w: 3.4, every: 60e3,
  data: () => local('codex'), sample: PROVIDERS.codex.sample,
  tile: d => winLine('Sesja', d.session) + winLine('Tydzień', d.weekly, true),
  card: d => winCard(d) + `<small class="muted">${localNote('Codex CLI')} Dane z ostatniej sesji Codex.</small>`, insight: d => paceAlert('ChatGPT', d) });

def({ id: 'gemini', cat: 'AI', name: 'Gemini – użycie', desc: 'Dzienny limit Gemini CLI.', w: 2.4, every: 60e3, defaults: { quota: 1000 },
  data: ctx => PROVIDERS.gemini.load(ctx), sample: PROVIDERS.gemini.sample,
  tile: d => winLine('Dziś', d.session),
  card: (d, ctx) => ui.kv([['Zapytania dziś', fmt.num(d.prompts)], ['Reset', fmt.when(d.session.resetsAt)]]) + `<div class="row">Dzienny limit <input type="number" value="${ctx.cfg.quota}" data-change="quota" style="max-width:100px"></div><small class="muted">${localNote('Gemini CLI')}</small>`,
  act: { quota: (ctx, el) => { ctx.cfg.quota = +el.value || 1000; ctx.save(); cache.delete('ai:gemini'); ctx.refresh(); } } });

def({ id: 'grok', cat: 'AI', name: 'Grok – użycie', desc: 'Wykorzystanie kredytów SuperGrok, z Twojego własnego logowania.', w: 3.4, preview: true, sample: PROVIDERS.grok.sample,
  tile: d => winLine('Sesja', d.session) + winLine('Tydzień', d.weekly, true), card: winCard });

def({ id: 'cursor', cat: 'AI', name: 'Cursor – użycie', desc: 'Wydatki i tokeny w Cursorze.', w: 2.6, preview: true, sample: PROVIDERS.cursor.sample,
  tile: d => ui.stack(`$${d.spend.toFixed(2)}`, `${fmt.num(d.tokens)} tokenów`) + ui.ring(d.session.pct, Math.round(d.session.pct) + '%', { size: 30 }), card: winCard });

def({ id: 'deepseek', cat: 'AI', name: 'DeepSeek – saldo', desc: 'Twoje saldo DeepSeek, z dzisiejszymi i tygodniowymi wydatkami.', w: 2.6, every: 15 * 60e3,
  conn: { name: 'DeepSeek', how: 'https://platform.deepseek.com/api_keys', fields: [{ k: 'deepseek', label: 'Klucz API', ph: 'sk-…' }] },
  data: async ctx => {
    const j = await json('https://api.deepseek.com/user/balance', { headers: bearer('deepseek') });
    const b = j.balance_infos?.[0] || { total_balance: 0, currency: 'USD' };
    const bal = +b.total_balance;
    const snap = ctx.cfg.snap || {}; const today = ymd(Date.now());
    snap[today] ??= bal; ctx.cfg.snap = Object.fromEntries(Object.entries(snap).sort().slice(-8)); ctx.save();
    const first = Object.values(ctx.cfg.snap)[0];
    // spend = how far the balance fell since the first snapshot of the day / week (top-ups show as 0)
    return { bal, cur: b.currency, today: Math.max(0, snap[today] - bal), week: Math.max(0, first - bal) };
  },
  sample: { bal: 18.42, cur: 'USD', today: 0.37, week: 2.9 },
  tile: d => ui.stack(fmt.money(d.bal, d.cur), `dziś −${fmt.money(d.today, d.cur)}`),
  card: d => ui.kv([['Saldo', fmt.money(d.bal, d.cur)], ['Wydane dziś', fmt.money(d.today, d.cur)], ['Wydane w tygodniu', fmt.money(d.week, d.cur)]]),
  insight: d => d.week > 0 && d.bal < d.week / 7 * 3 && { key: 'ds' + ymd(Date.now()), title: 'Saldo DeepSeek wystarczy na ok. 3 dni', sub: `${fmt.money(d.bal, d.cur)} przy ${fmt.money(d.week / 7, d.cur)} dziennie` } });

def({ id: 'glm', cat: 'AI', name: 'GLM – użycie', desc: 'Limity planu Z.ai / Zhipu GLM Coding Plan.', w: 3.4, every: 5 * 60e3, preview: true,
  conn: { name: 'GLM', how: 'https://z.ai/manage-apikey/apikey-list', fields: [{ k: 'glm', label: 'Klucz API Z.ai' }] },
  data: async () => {
    // shortcut: unofficial quota endpoint; if it fails the tile keeps sample numbers and shows the error.
    const j = await json('https://api.z.ai/api/monitor/usage/quota/limit', { headers: { Authorization: sec('glm') } });
    const lim = (j.data?.limits || []).map(l => ({ pct: l.percentage ?? (l.usage / l.number * 100), resetsAt: l.nextResetTime }));
    return { session: lim[0], weekly: lim[1] };
  },
  sample: PROVIDERS.glm.sample,
  tile: d => winLine('Sesja', d.session) + winLine('Tydzień', d.weekly, true), card: winCard });

def({ id: 'opencode', cat: 'AI', name: 'OpenCode – użycie', desc: 'Użycie OpenCode w bieżącej sesji, z jego lokalnej historii.', w: 2.4, every: 60e3,
  data: () => local('opencode'), sample: { session: 84200, week: 1.3e6, cost: 0.42, topModel: 'claude-sonnet' },
  tile: d => ui.stack(`${fmt.num(d.session)} tok.`, `sesja${d.cost ? ' · $' + d.cost.toFixed(2) : ''}`),
  card: d => ui.kv([['Sesja', fmt.num(d.session) + ' tokenów'], ['Koszt sesji', '$' + (d.cost || 0).toFixed(2)]]) + `<small class="muted">Czytane offline z lokalnej historii OpenCode.</small>${allowHtml()}` });

def({ id: 'opencode-plan', cat: 'AI', name: 'Plan OpenCode', desc: 'Tokeny OpenCode w tej sesji i w tym tygodniu, i Twój główny model.', w: 3.6, every: 60e3,
  data: () => local('opencode'), sample: { session: 84200, week: 1.3e6, topModel: 'claude-sonnet' },
  tile: d => ui.stack(fmt.num(d.session), 'sesja') + ui.stack(fmt.num(d.week), 'tydzień') + ui.stack(esc(d.topModel || '–'), 'model'),
  card: d => ui.kv([['Sesja', fmt.num(d.session)], ['Tydzień', fmt.num(d.week)], ['Główny model', esc(d.topModel || '–')]]) + allowHtml() });
