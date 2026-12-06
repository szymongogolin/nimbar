// Daily series helpers shared by revenue, analytics and pace predictions.
(function (root, f) { if (typeof module === 'object' && module.exports) module.exports = f(); else root.Series = f(); })(this, function () {
  const key = t => { const d = new Date(t); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };

  // entries [{t, amount}] -> [{t, amount}] for the last `days` local days, oldest first (DST-safe).
  function daily(entries, days, now = Date.now()) {
    const today = new Date(now);
    const out = [];
    const idx = new Map();
    for (let i = days - 1; i >= 0; i--) {
      const t = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i).getTime();
      idx.set(key(t), out.length);
      out.push({ t, amount: 0 });
    }
    for (const e of entries) { const i = idx.get(key(e.t)); if (i != null) out[i].amount += Number(e.amount) || 0; }
    return out;
  }

  const sum = s => s.reduce((a, x) => a + x.amount, 0);

  // Last 7 days vs the 7 before, in percent; null when there is nothing to compare with.
  function weekChange(s) {
    const a = sum(s.slice(-7)), b = sum(s.slice(-14, -7));
    return b ? Math.round(((a - b) / b) * 100) : null;
  }

  const merge = list => list.length ? list[0].map((x, i) => ({ t: x.t, amount: list.reduce((a, s) => a + (s[i]?.amount || 0), 0) })) : [];

  // At the current pace, when does `used` (0-100 %) reach 100 inside a window that started at `windowStart`?
  function runout(used, windowStart, now = Date.now()) {
    if (!(used > 0) || now <= windowStart) return null;
    const rate = used / (now - windowStart);
    return now + (100 - used) / rate;
  }

  return { daily, sum, weekChange, merge, runout };
});
