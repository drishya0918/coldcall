'use strict';
// Local dev server: same service + router as Lambda; in-memory store; live Open-Meteo forecast;
// emails printed to the console; voice falls back to the browser. Run: npm start -> http://localhost:3100

const http = require('http');
const fs = require('fs');
const path = require('path');
const { createService } = require('../src/core/service');
const { createRouter } = require('../src/core/router');
const { fetchForecast } = require('../src/core/weather');

const PORT = Number(process.env.PORT) || 3100;
const WEB = path.join(__dirname, '..', 'web');

const db = new Map();
const store = {
  async get(kind, id) { const v = db.get(`${kind}#${id}`); return v ? structuredClone(v) : null; },
  async put(kind, obj) { db.set(`${kind}#${obj.id}`, structuredClone(obj)); },
  async remove(kind, id) { db.delete(`${kind}#${id}`); },
  async list(kind) { return [...db.entries()].filter(([k]) => k.startsWith(kind + '#')).map(([, v]) => structuredClone(v)); },
};
const notifier = {
  async subscribe(email) { console.log(`[email] AWS would send a confirmation to ${email}`); },
  async send(worker, b) { console.log(`[email] to ${worker.contactEmail}: ${b.textHi}`); },
};

const service = createService({ store, notifier, weather: { fetch: (lat, lon) => fetchForecast(lat, lon) } });
const route = createRouter(service);

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8' };
const API = /^\/(areas|shelters|workers|ivr|broadcast|log|speak)(\/|$)/;

function serveStatic(req, res, urlPath) {
  const file = path.resolve(WEB, '.' + (urlPath === '/' ? '/index.html' : urlPath));
  const rel = path.relative(WEB, file);
  if (rel.startsWith('..') || path.isAbsolute(rel)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
}

http.createServer((req, res) => {
  let p;
  try { p = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { res.writeHead(400); return res.end(); }
  if (p.includes('\0')) { res.writeHead(400); return res.end(); }
  if (!API.test(p)) return serveStatic(req, res, p);
  const chunks = [];
  let size = 0;
  let tooBig = false;
  req.on('data', c => { size += c.length; if (size > 1e5) tooBig = true; else chunks.push(c); });
  req.on('end', async () => {
    if (tooBig) {
      res.writeHead(413, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ error: 'Body too large' }));
    }
    const raw = Buffer.concat(chunks).toString('utf8');
    let body = {};
    if (raw) {
      try { body = JSON.parse(raw); } catch {
        res.writeHead(400, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ error: 'Body must be JSON' }));
      }
    }
    const out = await route(req.method, p, body);
    res.writeHead(out.status, { 'content-type': 'application/json' });
    res.end(out.body === null ? '' : JSON.stringify(out.body));
  });
}).listen(PORT, () => console.log(`ColdCall running at http://localhost:${PORT}`));
