// Serves renderer/ on http://localhost:5179 so the dock UI can be checked in a normal browser (mock.js stands in for Electron).
const http = require('http');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..', 'renderer');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
http.createServer((req, res) => {
  const p = path.normalize(path.join(root, decodeURIComponent(req.url.split('?')[0]) === '/' ? 'index.html' : decodeURIComponent(req.url.split('?')[0])));
  if (!p.startsWith(root)) { res.writeHead(403); return res.end(); }
  fs.readFile(p, (e, b) => { if (e) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'Content-Type': (types[path.extname(p)] || 'application/octet-stream') + '; charset=utf-8' }); res.end(b); });
}).listen(5179, () => console.log('preview on http://localhost:5179'));
