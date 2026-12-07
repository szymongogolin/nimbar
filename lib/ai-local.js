// Reads AI plan usage from the CLIs already signed in on this PC. Tokens never leave the main process.
// Every reader returns null when its tool is not installed, so the widget falls back to sample data.
const fs = require('fs');
const path = require('path');
const os = require('os');

const home = os.homedir();
const exists = p => { try { fs.accessSync(p); return true; } catch { return false; } };

function recentFiles(dir, re, maxAgeDays, limit) {
  const out = [];
  const since = Date.now() - maxAgeDays * 864e5;
  const walk = (d, depth) => {
    let ents = []; try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      const p = path.join(d, e.name);
      if (e.isDirectory() && depth < 4) walk(p, depth + 1);
      else if (re.test(e.name)) { const t = fs.statSync(p).mtimeMs; if (t >= since) out.push({ p, t }); }
    }
  };
  walk(dir, 0);
  return out.sort((a, b) => b.t - a.t).slice(0, limit).map(x => x.p);
}

// Codex CLI (ChatGPT plan) logs rate_limits snapshots into its session files.
function codex() {
  const dir = path.join(home, '.codex', 'sessions');
  if (!exists(dir)) return null;
  for (const f of recentFiles(dir, /\.jsonl$/, 14, 10)) {
    const lines = fs.readFileSync(f, 'utf8').trim().split('\n').reverse();
    for (const l of lines) {
      if (!l.includes('rate_limits')) continue;
      let o; try { o = JSON.parse(l); } catch { continue; }
      const rl = o.payload?.rate_limits || o.rate_limits || o.msg?.rate_limits;
      if (!rl) continue;
      const at = Date.parse(o.timestamp) || fs.statSync(f).mtimeMs;
      const win = w => w && {
        pct: Math.round(w.used_percent ?? 0),
        windowMin: w.window_minutes,
        resetsAt: w.resets_at ? w.resets_at * 1000 : w.resets_in_seconds != null ? at + w.resets_in_seconds * 1000 : null,
      };
      return { session: win(rl.primary), weekly: win(rl.secondary), at };
    }
  }
  return null;
}

// Transcripts run to tens of MB: remember totals per file, so a poll reads only what was appended since the last one.
// Bytes are scanned as Buffers and only lines holding "usage" become JS strings: readline turned every line of
// ~150 MB of transcripts into strings and left the main process ~100 MB bigger.
const usageCache = new Map(); // path -> { size, models: {model: tokens}, recent: [[time, tokens]] }
const USAGE = Buffer.from('"usage"');
async function fileUsage(f, since) {
  const size = fs.statSync(f).size;
  let u = usageCache.get(f);
  if (u && u.size === size) return u;
  if (!u || size < u.size) u = { size: 0, models: {}, recent: [] }; // new or rewritten file: start over
  const add = l => {
    let o; try { o = JSON.parse(l); } catch { return; }
    const m = o.message; if (!m?.model || !m.usage) return;
    const n = (m.usage.input_tokens || 0) + (m.usage.output_tokens || 0);
    u.models[m.model] = (u.models[m.model] || 0) + n;
    const t = Date.parse(o.timestamp);
    if (t >= since) u.recent.push([t, n]);
  };
  // readSync, not FileHandle.read: async reads of the first full scan left the main process ~34 MB bigger.
  // A yield after every 1 MB keeps the event loop (dock IPC) responsive meanwhile.
  const fd = fs.openSync(f, 'r');
  try {
    // one working buffer: the unfinished last line moves to its start, and it only grows for a line longer than itself
    let buf = Buffer.allocUnsafe(1 << 20), have = 0, pos = u.size;
    for (;;) {
      if (have === buf.length) { const b = Buffer.allocUnsafe(buf.length * 2); buf.copy(b); buf = b; }
      const bytesRead = fs.readSync(fd, buf, have, buf.length - have, pos);
      if (!bytesRead) break;
      pos += bytesRead; have += bytesRead;
      const chunk = buf.subarray(0, have);
      const end = chunk.lastIndexOf(10); // only whole lines; the rest waits for the next read
      for (let i = 0; (i = chunk.indexOf(USAGE, i)) >= 0 && i < end;) {
        const e = chunk.indexOf(10, i);
        add(chunk.toString('utf8', chunk.lastIndexOf(10, i) + 1, e));
        i = e + 1;
      }
      buf.copy(buf, 0, end + 1, have); have -= end + 1;
      await new Promise(setImmediate);
    }
    u.size = pos - have; // a half-written last line is read again, whole, at the next poll
  } finally { fs.closeSync(fd); }
  u.recent = u.recent.filter(([t]) => t >= since);
  usageCache.set(f, u);
  return u;
}

// Claude Code: plan limits from the OAuth usage endpoint, top model from local transcripts.
let claudeLast = null; // the endpoint rate-limits: a failed poll keeps showing the last good reading, marked stale
async function claude() {
  const cred = path.join(home, '.claude', '.credentials.json');
  const out = {};
  try {
    const o = JSON.parse(fs.readFileSync(cred, 'utf8')).claudeAiOauth || {};
    if (!o.accessToken) out.err = 'Brak logowania Claude Code na tym PC';
    else if (o.expiresAt && o.expiresAt < Date.now()) out.err = 'Token Claude Code wygasł – użyj Claude Code, a odświeży się sam';
    else {
      // shortcut: undocumented endpoint used by Claude Code's /usage; it only answers clients that look like Claude Code.
      const r = await require('electron').net.fetch('https://api.anthropic.com/api/oauth/usage', { // not Node's fetch: undici costs ~38 MB
        headers: { Authorization: `Bearer ${o.accessToken}`, 'anthropic-beta': 'oauth-2025-04-20', 'User-Agent': 'claude-cli/2.1.325 (external, cli)', Accept: 'application/json' },
        signal: AbortSignal.timeout(10000),
      });
      if (r.ok) {
        const j = await r.json();
        const w = x => x && { pct: Math.round(x.utilization ?? 0), resetsAt: x.resets_at ? Date.parse(x.resets_at) : null };
        out.session = w(j.five_hour); out.weekly = w(j.seven_day);
        if (out.session || out.weekly) claudeLast = { session: out.session, weekly: out.weekly, at: Date.now() };
      } else out.err = r.status === 401 ? 'Token Claude Code odrzucony (401) – użyj Claude Code, a odświeży się sam' : r.status === 429 ? 'Za dużo zapytań (429) – spróbuję za chwilę' : `Serwer odpowiedział HTTP ${r.status}`;
    }
  } catch (e) { out.err = 'Nie udało się pobrać limitów: ' + e.message; }
  if (!out.session && claudeLast) Object.assign(out, claudeLast, { stale: true });
  const models = {};
  let tokens5h = 0;
  const since5h = Date.now() - 5 * 3600e3;
  const files = recentFiles(path.join(home, '.claude', 'projects'), /\.jsonl$/, 7, 40);
  for (const f of usageCache.keys()) if (!files.includes(f)) usageCache.delete(f);
  for (const f of files) {
    const u = await fileUsage(f, since5h);
    for (const [m, n] of Object.entries(u.models)) models[m] = (models[m] || 0) + n;
    for (const [t, n] of u.recent) if (t >= since5h) tokens5h += n;
  }
  const top = Object.entries(models).sort((a, b) => b[1] - a[1])[0];
  if (top) { out.topModel = top[0]; out.tokens5h = tokens5h; }
  return Object.keys(out).length ? out : null;
}

// OpenCode stores one JSON file per message.
function opencode() {
  const roots = [path.join(home, '.local', 'share', 'opencode', 'storage', 'message'), path.join(process.env.LOCALAPPDATA || '', 'opencode', 'storage', 'message')];
  const root = roots.find(exists);
  if (!root) return null;
  const weekAgo = Date.now() - 7 * 864e5;
  const msgs = [];
  for (const f of recentFiles(root, /\.json$/, 7, 4000)) {
    try { const m = JSON.parse(fs.readFileSync(f, 'utf8')); if (m.tokens) msgs.push(m); } catch {}
  }
  if (!msgs.length) return null;
  const tok = m => (m.tokens.input || 0) + (m.tokens.output || 0) + (m.tokens.reasoning || 0);
  msgs.sort((a, b) => (b.time?.created || 0) - (a.time?.created || 0));
  const sid = msgs[0].sessionID;
  const models = {};
  let week = 0, session = 0, cost = 0;
  for (const m of msgs) {
    if ((m.time?.created || 0) >= weekAgo) { week += tok(m); models[m.modelID] = (models[m.modelID] || 0) + tok(m); }
    if (m.sessionID === sid) { session += tok(m); cost += m.cost || 0; }
  }
  return { session, week, cost, topModel: Object.entries(models).sort((a, b) => b[1] - a[1])[0]?.[0] };
}

// Gemini CLI keeps prompt logs; count today's prompts against the daily quota the user sets.
function gemini() {
  const dir = path.join(home, '.gemini', 'tmp');
  if (!exists(dir)) return null;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  let prompts = 0;
  for (const f of recentFiles(dir, /^logs\.json$/, 2, 50)) {
    try { prompts += JSON.parse(fs.readFileSync(f, 'utf8')).filter(e => e.type === 'user' && Date.parse(e.timestamp) >= today).length; } catch {}
  }
  return { prompts };
}

async function read(kind) {
  try {
    if (kind === 'codex') return codex();
    if (kind === 'claude') return await claude();
    if (kind === 'opencode') return opencode();
    if (kind === 'gemini') return gemini();
  } catch {}
  return null;
}

module.exports = { read, fileUsage };
