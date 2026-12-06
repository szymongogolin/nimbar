// Finance: one revenue provider per store -> {cur, series: 30 daily buckets}. Each store gets a tile and a chart;
// Total Revenue adds every connected store up. Keys are read-only and stay on this PC.
const daysAgo = n => Date.now() - n * 864e5;
const iso = t => new Date(t).toISOString();
const bearer = k => ({ Authorization: `Bearer ${sec(k)}` });
async function pages(first, next, max = 10) {
  const out = []; let url = first;
  for (let i = 0; url && i < max; i++) { const j = await json(url.url || url, url.url ? url : {}); out.push(j); url = next(j); }
  return out;
}

const STORES = {
  stripe: { name: 'Stripe', how: 'https://docs.stripe.com/keys#create-restricted-api-secret-key', fields: [{ k: 'stripe', label: 'Klucz ograniczony z prawem odczytu', ph: 'rk_live_…' }],
    async load() {
      const since = Math.floor(daysAgo(30) / 1000);
      const base = `https://api.stripe.com/v1/balance_transactions?limit=100&created[gte]=${since}`;
      const ps = await pages({ url: base, headers: bearer('stripe') }, j => j.has_more && { url: `${base}&starting_after=${j.data.at(-1).id}`, headers: bearer('stripe') });
      const tx = ps.flatMap(p => p.data).filter(t => !/payout|transfer/.test(t.type));
      src('stripe:payouts', 30 * 60e3, async () => (await json('https://api.stripe.com/v1/payouts?limit=5', { headers: bearer('stripe') })).data
        .filter(p => p.status !== 'paid' && p.status !== 'failed').map(p => ({ t: p.arrival_date * 1000, amount: p.amount / 100, currency: p.currency.toUpperCase() }))).catch(() => {});
      return { cur: (tx[0]?.currency || 'usd').toUpperCase(), entries: tx.map(t => ({ t: t.created * 1000, amount: t.net / 100 })) };
    } },
  polar: { name: 'Polar', how: 'https://docs.polar.sh/integrate/oat', fields: [{ k: 'polar', label: 'Organization Access Token', ph: 'polar_oat_…' }],
    async load() {
      // shortcut: newest 100 orders only; add paging when a store has more than 100 orders a month.
      const items = (await json('https://api.polar.sh/v1/orders/?limit=100&sorting=-created_at', { headers: bearer('polar') })).items || [];
      return { cur: (items[0]?.currency || 'usd').toUpperCase(), entries: items.map(o => ({ t: Date.parse(o.created_at), amount: (o.net_amount ?? o.amount ?? 0) / 100 })) };
    } },
  lemon: { name: 'Lemon Squeezy', how: 'https://docs.lemonsqueezy.com/guides/developer-guide/getting-started', fields: [{ k: 'lemon', label: 'Klucz API' }],
    async load() {
      const j = await json('https://api.lemonsqueezy.com/v1/orders?page[size]=100&sort=-created_at', { headers: { ...bearer('lemon'), Accept: 'application/vnd.api+json' } });
      return { cur: 'USD', entries: j.data.map(o => o.attributes).map(a => ({ t: Date.parse(a.created_at), amount: (a.total_usd - a.tax_usd - (a.refunded ? (a.refunded_amount_usd ?? a.total_usd) : 0)) / 100 })) };
    } },
  paddle: { name: 'Paddle', how: 'https://developer.paddle.com/api-reference/about/api-keys', fields: [{ k: 'paddle', label: 'Klucz API (tylko odczyt)' }],
    async load() {
      const j = await json(`https://api.paddle.com/transactions?status=completed&per_page=200&created_at[GTE]=${iso(daysAgo(30))}`, { headers: bearer('paddle') });
      return { cur: j.data[0]?.details?.payout_totals?.currency_code || j.data[0]?.currency_code || 'USD',
        entries: j.data.map(t => ({ t: Date.parse(t.created_at), amount: +(t.details?.payout_totals?.earnings ?? t.details?.totals?.earnings ?? 0) / 100 })) };
    } },
  gumroad: { name: 'Gumroad', how: 'https://help.gumroad.com/article/280-create-application-api', fields: [{ k: 'gumroad', label: 'Access token' }],
    async load() {
      const j = await json(`https://api.gumroad.com/v2/sales?access_token=${sec('gumroad')}&after=${iso(daysAgo(30)).slice(0, 10)}`);
      return { cur: 'USD', entries: (j.sales || []).filter(s => !s.refunded).map(s => ({ t: Date.parse(s.created_at), amount: (s.price - (s.gumroad_fee || 0)) / 100 })) };
    } },
  shopify: { name: 'Shopify', how: 'https://help.shopify.com/en/manual/apps/app-types/custom-apps', fields: [{ k: 'shopify_shop', label: 'Adres sklepu', plain: true, ph: 'mojsklep.myshopify.com' }, { k: 'shopify', label: 'Admin API token (read_orders)', ph: 'shpat_…' }],
    async load() {
      const shop = S.conn.shopify_shop.replace(/^https?:\/\//, '').replace(/\/.*$/, '');
      const j = await json(`https://${shop}/admin/api/2024-10/orders.json?status=any&limit=250&created_at_min=${iso(daysAgo(30))}&fields=created_at,current_total_price,current_total_tax,currency,financial_status`, { headers: { 'X-Shopify-Access-Token': sec('shopify') } });
      const ok = (j.orders || []).filter(o => !/refunded|voided/.test(o.financial_status));
      return { cur: ok[0]?.currency || 'USD', entries: ok.map(o => ({ t: Date.parse(o.created_at), amount: +o.current_total_price - +(o.current_total_tax || 0) })) };
    } },
  dodo: { name: 'Dodo Payments', how: 'https://docs.dodopayments.com/api-reference/introduction', fields: [{ k: 'dodo', label: 'Klucz API' }],
    async load() {
      const j = await json(`https://live.dodopayments.com/payments?page_size=100&created_at_gte=${iso(daysAgo(30))}`, { headers: bearer('dodo') });
      const ok = (j.items || []).filter(p => p.status === 'succeeded');
      return { cur: ok[0]?.currency || 'USD', entries: ok.map(p => ({ t: Date.parse(p.created_at), amount: (p.total_amount - (p.tax || 0)) / 100 })) };
    } },
};
for (const [id, s] of Object.entries(STORES)) s.conn = { name: s.name, fields: s.fields, how: s.how };

// deterministic sample so tiles look alive before connecting
function sampleRev(id) {
  let seed = [...id].reduce((a, c) => a + c.charCodeAt(0), 0);
  const rnd = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
  const base = 40 + rnd() * 160;
  return { cur: 'USD', series: Series.daily(Array.from({ length: 30 }, (_, i) => ({ t: daysAgo(29 - i), amount: Math.round(base * (0.5 + rnd()) * (1 + i / 60)) })), 30) };
}
const revenue = id => src('rev:' + id, 10 * 60e3, async () => { const r = await STORES[id].load(); return { cur: r.cur, series: Series.daily(r.entries, 30) }; });

const storeTile = (id, d) => d.series ? `${ui.stack(fmt.money(Series.sum(d.series), d.cur), `${STORES[id].name} · 30 dni`)}${ui.spark(d.series.map(x => x.amount), { w: 44, h: 22 })}` : '–';
const chartCard = d => d.series ? `<b class="big-num">${fmt.money(Series.sum(d.series.slice(-7)), d.cur)}</b> w tym tygodniu ${ui.delta(Series.weekChange(d.series))}
  ${ui.spark(d.series.slice(-14).map(x => x.amount), { w: 300, h: 90 })}${ui.kv([['30 dni', fmt.money(Series.sum(d.series), d.cur)], ['Dziś', fmt.money(d.series.at(-1).amount, d.cur)], ['Średnio dziennie', fmt.money(Series.sum(d.series) / 30, d.cur)]])}` : '';
for (const [id, s] of Object.entries(STORES)) {
  def({ id, cat: 'Finanse', name: s.name, desc: `Przychód netto z ${s.name} z ostatnich 30 dni.`, w: 2.6, every: 10 * 60e3, conn: s.conn,
    data: () => revenue(id), sample: () => sampleRev(id), tile: d => storeTile(id, d), card: chartCard });
  def({ id: id + '-chart', cat: 'Finanse', name: s.name + ' – wykres', desc: `Przychód z ${s.name} w tym tygodniu na tle 14 dni, ze zmianą tydzień do tygodnia.`, w: 3.2, every: 10 * 60e3, conn: s.conn,
    data: () => revenue(id), sample: () => sampleRev(id), card: chartCard,
    tile: d => d.series ? `${ui.stack(fmt.money(Series.sum(d.series.slice(-7)), d.cur), `tydzień ${ui.delta(Series.weekChange(d.series))}`)}${ui.spark(d.series.slice(-14).map(x => x.amount), { w: 80, h: 28 })}` : '–' });
}

const connectedStores = () => Object.keys(STORES).filter(id => hasConn(DEFS.get(id)));
def({ id: 'total-revenue', cat: 'Finanse', name: 'Łączny przychód', desc: 'Ostatnie 30 dni ze wszystkich połączonych sklepów, z miesięcznym celem i tempem.', w: 3.2, every: 10 * 60e3, defaults: { goal: 5000, cur: 'USD' },
  data: async ctx => {
    const ids = connectedStores();
    if (!ids.length) return null;
    const fx = await src('fx:USD', 3600e3, () => json('https://open.er-api.com/v6/latest/USD')).catch(() => ({ rates: {} }));
    const conv = (v, from) => fx.rates[from] && fx.rates[ctx.cfg.cur] ? v / fx.rates[from] * fx.rates[ctx.cfg.cur] : v;
    const rs = await Promise.all(ids.map(id => revenue(id).then(r => ({ id, ...r })).catch(() => null)));
    const ok = rs.filter(Boolean);
    return { stores: ok.map(r => ({ id: r.id, total: conv(Series.sum(r.series), r.cur) })), series: Series.merge(ok.map(r => r.series.map(x => ({ t: x.t, amount: conv(x.amount, r.cur) })))) };
  },
  sample: () => { const s = sampleRev('total'); return { stores: [{ id: 'stripe', total: Series.sum(s.series) * .6 }, { id: 'polar', total: Series.sum(s.series) * .4 }], series: s.series }; },
  tile: (d, ctx) => { const p = pace(d, ctx); return `${ui.ring(p.pct, fmt.pct(p.pct), { size: 32, color: p.onTrack ? 'var(--good)' : 'var(--warn)' })}${ui.stack(fmt.money(Series.sum(d.series || []), ctx.cfg.cur), `cel ${fmt.money(ctx.cfg.goal, ctx.cfg.cur)}`)}`; },
  card: (d, ctx) => { const p = pace(d, ctx);
    return `<b class="big-num">${fmt.money(Series.sum(d.series || []), ctx.cfg.cur)}</b> w 30 dni ${ui.spark((d.series || []).map(x => x.amount), { w: 300, h: 70 })}
      ${ui.kv([['Ten miesiąc', fmt.money(p.month, ctx.cfg.cur)], ['W tym tempie', fmt.money(p.projected, ctx.cfg.cur)], ['Cel', fmt.money(ctx.cfg.goal, ctx.cfg.cur)], ...(d.stores || []).map(s => [STORES[s.id]?.name || s.id, fmt.money(s.total, ctx.cfg.cur)])])}
      <div class="row">Cel miesięczny <input type="number" value="${ctx.cfg.goal}" data-change="goal" style="max-width:110px"><input value="${esc(ctx.cfg.cur)}" data-change="cur" style="max-width:70px"></div><small class="muted">Połącz sklepy w ich własnych widżetach – suma przelicza waluty po bieżących kursach.</small>`; },
  insight: (d, ctx) => { const p = pace(d, ctx); const day = new Date().getDate();
    if (p.month >= ctx.cfg.goal) return { key: 'goal' + new Date().getMonth(), title: 'Cel miesięczny osiągnięty 🎉', sub: `${fmt.money(p.month, ctx.cfg.cur)} z ${fmt.money(ctx.cfg.goal, ctx.cfg.cur)}`, every: 40 * 864e5 };
    if (day >= 10 && !p.onTrack) return { key: 'pace' + day, title: `W tym tempie miesiąc zamkniesz na ${fmt.money(p.projected, ctx.cfg.cur)}`, sub: `Do celu ${fmt.money(ctx.cfg.goal, ctx.cfg.cur)} brakuje ${fmt.money(ctx.cfg.goal - p.projected, ctx.cfg.cur)}`, every: 7 * 864e5 }; },
  act: { goal: (ctx, el) => { ctx.cfg.goal = +el.value || 0; ctx.save(); ctx.render(); }, cur: (ctx, el) => { ctx.cfg.cur = el.value.trim().toUpperCase() || 'USD'; ctx.save(); ctx.refresh(); } } });

function pace(d, ctx) {
  const now = new Date(), som = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  const dim = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const month = (d.series || []).filter(x => x.t >= som).reduce((a, x) => a + x.amount, 0);
  const projected = month / ((now - som) / 864e5) * dim;
  return { month, projected, pct: ctx.cfg.goal ? month / ctx.cfg.goal * 100 : 0, onTrack: projected >= ctx.cfg.goal };
}
