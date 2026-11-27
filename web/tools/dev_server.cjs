#!/usr/bin/env node
// Local dev server: serves web/ and proxies /api/ to the API, so the app and the API share one origin.
//   cd api && DATABASE_PATH=/tmp/ezgym-dev.db .venv/bin/uvicorn app.main:app --port 8000
//   node web/tools/dev_server.cjs            # http://localhost:8080  (PORT, API_URL override)
// Service workers need localhost or https. No auth here; the real forward-auth is chunk 5 (deploy).
const http = require('http'), fs = require('fs'), path = require('path');
const WEB = path.join(__dirname, '..');
const API = new URL(process.env.API_URL || 'http://127.0.0.1:8000');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2' };
http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname.startsWith('/api/')) {
    const p = http.request({ host: API.hostname, port: API.port, path: req.url, method: req.method, headers: req.headers }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
    p.on('error', () => { res.writeHead(502); res.end('API not reachable at ' + API.href); });
    return req.pipe(p);
  }
  let rel = decodeURIComponent(u.pathname); if (rel.endsWith('/')) rel += 'index.html';
  const file = path.join(WEB, rel);
  if (!file.startsWith(WEB) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end('not found'); }
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' });
  fs.createReadStream(file).pipe(res);
}).listen(+(process.env.PORT || 8080), () => console.log('ezgym web on http://localhost:' + (process.env.PORT || 8080)));
