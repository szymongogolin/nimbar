// Smoke test: runs only read-only helper commands and prints a short summary of each.
const { spawn } = require('child_process');
const path = require('path');
const exe = process.env.HELPER || path.join(__dirname, '..', 'bin', 'helper', 'nimbar-helper.exe');
const p = spawn(exe, [String(process.pid)]);
const cmds = ['ping', 'workarea', 'windows', 'procs', 'temp', 'net', 'media', 'volume', 'mic', 'brightness', 'theme', 'radios', 'layout', 'recycle', 'dnd', 'audio', 'saver'];
let buf = '', pending = cmds.length, ticks = 0;
p.stdout.on('data', d => {
  buf += d; let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1);
    if (m.event) { if (!ticks++) console.log('tick', JSON.stringify(m.data)); continue; }
    let r = m.ok ? JSON.stringify(m.result) : 'ERROR ' + m.error;
    console.log(cmds[m.id].padEnd(11), r && r.length > 160 ? r.slice(0, 160) + '…' : r);
    if (--pending === 0) { p.stdin.end(); }
  }
});
p.on('exit', c => console.log('helper exited', c, 'ticks', ticks));
cmds.forEach((cmd, id) => p.stdin.write(JSON.stringify({ id, cmd, args: {} }) + '\n'));
