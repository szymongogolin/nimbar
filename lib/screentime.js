// Screen time: one tick per second of active (non-idle) use, bucketed by local day, hour and app.
const IDLE_MS = 5 * 60 * 1000;
const KEEP_DAYS = 14;

const dayKey = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function addTick(screen, date, exe, idleMs) {
  if (!exe || idleMs > IDLE_MS) return screen;
  const key = dayKey(date);
  if (!screen[key]) {
    screen[key] = { hours: Array(24).fill(0), apps: {} };
    const cutoff = dayKey(new Date(date.getTime() - KEEP_DAYS * 864e5));
    for (const k of Object.keys(screen)) if (k < cutoff) delete screen[k];
  }
  const day = screen[key];
  const h = date.getHours();
  day.hours[h]++;
  const app = exe.replace(/\.exe$/i, '');
  day.apps[app] = (day.apps[app] || 0) + 1;
  day.byHour ||= Array.from({ length: 24 }, () => ({}));
  day.byHour[h][app] = (day.byHour[h][app] || 0) + 1;
  return screen;
}

module.exports = { addTick, dayKey, IDLE_MS };
