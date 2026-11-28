// Test rig: a tiny static server for a web/ directory in front of the REAL api (uvicorn on a temp database),
// with switches the tests flip: login wall on/off (forward-auth stand-in: a 302 to /__login) and "down"
// (connections are destroyed, like a dead link). Nothing here ships.
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const API_DIR = path.join(__dirname, '..', '..', 'api');

function freePort() {
  return new Promise((res) => { const s = http.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
}

async function startApi(extraEnv = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ezgym-e2e-'));
  const port = await freePort();
  const proc = spawn(path.join(API_DIR, '.venv', 'bin', 'uvicorn'), ['app.main:app', '--port', String(port), '--log-level', 'warning'], {
    cwd: API_DIR, env: { ...process.env, DATABASE_PATH: path.join(dir, 'e2e.db'), EZGYM_DB_PATH: path.join(dir, 'e2e.db'), ...extraEnv }, stdio: 'ignore' });
  for (let i = 0; i < 100; i++) {
    try { const r = await fetch(`http://127.0.0.1:${port}/api/v2/health`); if (r.ok) return { port, proc, dir }; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  proc.kill(); throw new Error('uvicorn did not start');
}

async function start({ webDir, programsDir, env = {} }) {
  const api = await startApi({ ...(programsDir ? { EZGYM_PROGRAMS_DIR: programsDir } : {}), ...env });
  const flags = { auth: true, down: false, loginHits: 0, apiHits: [] };
  // the identity provider lives on another origin (localhost vs 127.0.0.1), like PocketID does, so the app's service worker never sees it
  const loginUrl = () => `http://localhost:${server.address().port}/__login`;
  const server = http.createServer((req, res) => {
    if (flags.down) return req.socket.destroy();
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/__login') { flags.loginHits++; res.writeHead(200, { 'content-type': 'text/html' }); return res.end('<!doctype html><title>login</title><body>PocketID login'); }
    if (u.pathname.startsWith('/api/')) {
      flags.apiHits.push(req.method + ' ' + u.pathname);
      if (!flags.auth) { res.writeHead(302, { location: loginUrl() }); return res.end(); }
      const p = http.request({ host: '127.0.0.1', port: api.port, path: req.url, method: req.method, headers: req.headers }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
      p.on('error', () => { res.writeHead(502); res.end(); });
      return req.pipe(p);
    }
    // the app itself: when the login wall is up, navigations to the app root also redirect (like forward-auth would), so the sign-in round trip is real
    if (!flags.auth && u.searchParams.has('signin') && u.searchParams.get('signin') !== 'back') { res.writeHead(302, { location: loginUrl() }); return res.end(); }
    let rel = decodeURIComponent(u.pathname); if (rel.endsWith('/')) rel += 'index.html';
    const file = path.join(webDir, rel);
    if (!file.startsWith(webDir) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end('nf'); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}/`;
  return {
    url, flags, apiUrl: `http://127.0.0.1:${api.port}/api/v2/`, apiDir: API_DIR, dbPath: path.join(api.dir, "e2e.db"),
    async stop() { server.closeAllConnections && server.closeAllConnections(); server.close(); api.proc.kill(); fs.rmSync(api.dir, { recursive: true, force: true }); },
  };
}
module.exports = { start };
