// Stocks (Yahoo Finance chart endpoint, no key) and crypto (Binance public API).
const quote = sym => src('q:' + sym, 60e3, async () => {
  const j = await json(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=1d&interval=5m`, { headers: { 'User-Agent': 'Mozilla/5.0' } });
  const r = j.chart?.result?.[0];
  if (!r) throw new Error('Brak notowań ' + sym);
  const price = r.meta.regularMarketPrice, prev = r.meta.chartPreviousClose || r.meta.previousClose;
  return { sym, price, cur: r.meta.currency, chg: prev ? (price - prev) / prev * 100 : 0, line: (r.indicators.quote[0].close || []).filter(v => v != null) };
});
const chg = p => `<span class="${p >= 0 ? 'up' : 'down'}">${p >= 0 ? '+' : ''}${p.toFixed(2)}%</span>`;
const price = (v, cur) => cur ? new Intl.NumberFormat('pl-PL', { style: 'currency', currency: cur, maximumFractionDigits: v >= 1000 ? 0 : 2 }).format(v) : fmt.num(v);
const symCard = (ctx, multi) => `<label>${multi ? 'Symbole (do 3, po przecinku)' : 'Symbol'}<input data-change="syms" value="${esc(multi ? ctx.cfg.syms.join(', ') : ctx.cfg.sym)}" placeholder="AAPL, MSFT, CDR.WA"></label><small class="muted">Symbole jak w Yahoo Finance (giełda warszawska: końcówka .WA).</small>`;

def({ id: 'stock-chart', cat: 'Giełda', name: 'Wykres akcji', desc: 'Jeden symbol z wykresem śróddziennym.', w: 3, every: 60e3, defaults: { sym: 'AAPL' },
  data: ctx => quote(ctx.cfg.sym),
  tile: d => d.sym ? `${ui.stack(esc(d.sym), `${price(d.price, d.cur)} ${chg(d.chg)}`)}${ui.spark(d.line, { w: 60, h: 26, color: d.chg >= 0 ? 'var(--good)' : 'var(--bad)' })}` : '–',
  card: (d, ctx) => `${d.sym ? `<b class="big-num">${price(d.price, d.cur)}</b> ${chg(d.chg)}${ui.spark(d.line, { w: 300, h: 90, color: d.chg >= 0 ? 'var(--good)' : 'var(--bad)' })}` : ''}${symCard(ctx)}`,
  act: { syms: (ctx, el) => { ctx.cfg.sym = el.value.trim().toUpperCase() || 'AAPL'; ctx.save(); ctx.refresh(); } } });

def({ id: 'stock-watchlist', cat: 'Giełda', name: 'Obserwowane akcje', desc: 'Trzy symbole na jeden rzut oka.', w: 4, every: 60e3, defaults: { syms: ['AAPL', 'MSFT', 'NVDA'] },
  data: ctx => Promise.all(ctx.cfg.syms.map(s => quote(s).catch(() => ({ sym: s, price: 0, chg: 0 })))),
  tile: d => (Array.isArray(d) ? d : []).map(q => ui.stack(esc(q.sym), `${price(q.price, q.cur)} ${chg(q.chg)}`)).join(''),
  card: (d, ctx) => `<ul class="list">${(Array.isArray(d) ? d : []).map(q => `<li><b class="grow">${esc(q.sym)}</b>${ui.spark(q.line, { w: 70, h: 20, color: q.chg >= 0 ? 'var(--good)' : 'var(--bad)' })}<span>${price(q.price, q.cur)}</span>${chg(q.chg)}</li>`).join('')}</ul>${symCard(ctx, true)}`,
  act: { syms: (ctx, el) => { ctx.cfg.syms = el.value.split(',').map(s => s.trim().toUpperCase()).filter(Boolean).slice(0, 3); ctx.save(); ctx.refresh(); } } });

def({ id: 'crypto', cat: 'Giełda', name: 'Krypto', desc: 'Cena coina, zmiana w 24 godziny i wykres dnia, z Binance.', w: 3, every: 30e3, defaults: { sym: 'BTCUSDT' },
  data: async ctx => {
    const s = ctx.cfg.sym;
    const [t, k] = await Promise.all([json(`https://api.binance.com/api/v3/ticker/24hr?symbol=${s}`), json(`https://api.binance.com/api/v3/klines?symbol=${s}&interval=1h&limit=24`)]);
    return { sym: s, price: +t.lastPrice, chg: +t.priceChangePercent, line: k.map(x => +x[4]) };
  },
  tile: d => d.sym ? `${ui.stack(esc(d.sym.replace(/USDT$/, '')), `$${fmt.num(d.price)} ${chg(d.chg)}`)}${ui.spark(d.line, { w: 60, h: 26, color: d.chg >= 0 ? 'var(--good)' : 'var(--bad)' })}` : '–',
  card: (d, ctx) => `${d.sym ? `<b class="big-num">$${fmt.num(d.price)}</b> ${chg(d.chg)}${ui.spark(d.line, { w: 300, h: 90, color: d.chg >= 0 ? 'var(--good)' : 'var(--bad)' })}` : ''}<label>Para Binance<input data-change="sym" value="${esc(ctx.cfg.sym)}" placeholder="ETHUSDT"></label>`,
  act: { sym: (ctx, el) => { ctx.cfg.sym = el.value.trim().toUpperCase() || 'BTCUSDT'; ctx.save(); ctx.refresh(); } } });
