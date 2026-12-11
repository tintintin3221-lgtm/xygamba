/**
 * XYGamba Case Battles LAN sync server
 * Serves the site + shared battle list so every device on the network sees the same battles.
 *
 * Usage:
 *   node battle-server.js
 * Then open http://YOUR_LAN_IP:8080 on each device.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 8080;
const HOST = '0.0.0.0';
const HTML_FILE = path.join(__dirname, 'xygamba.html');

let battles = [];
let lastWrite = Date.now();

function send(res, code, body, type) {
  res.writeHead(code, {
    'Content-Type': type || 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,PUT,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

const server = http.createServer((req, res) => {
  if (req.method === 'OPTIONS') {
    return send(res, 204, '');
  }

  // Shared battles API
  if (req.url === '/api/battles') {
    if (req.method === 'GET') {
      return send(res, 200, JSON.stringify(battles));
    }
    if (req.method === 'PUT') {
      let body = '';
      req.on('data', (c) => { body += c; if (body.length > 5e6) req.destroy(); });
      req.on('end', () => {
        try {
          const parsed = JSON.parse(body);
          if (Array.isArray(parsed)) {
            battles = parsed;
            lastWrite = Date.now();
          }
          return send(res, 200, JSON.stringify({ ok: true, count: battles.length, ts: lastWrite }));
        } catch (e) {
          return send(res, 400, JSON.stringify({ error: 'invalid json' }));
        }
      });
      return;
    }
    return send(res, 405, JSON.stringify({ error: 'method not allowed' }));
  }

  if (req.url === '/api/health') {
    return send(res, 200, JSON.stringify({
      ok: true,
      battles: battles.length,
      lastWrite,
      clients: 'open this page from http://<this-pc-ip>:' + PORT,
    }));
  }

  // Static HTML site
  if (req.url === '/' || req.url === '/index.html' || req.url === '/xygamba.html') {
    fs.readFile(HTML_FILE, (err, data) => {
      if (err) return send(res, 500, 'Missing xygamba.html — keep it next to battle-server.js', 'text/plain');
      send(res, 200, data, 'text/html; charset=utf-8');
    });
    return;
  }

  send(res, 404, 'Not found', 'text/plain');
});

server.listen(PORT, HOST, () => {
  console.log('');
  console.log('  XYGamba Case Battles server');
  console.log('  --------------------------');
  console.log('  Local:   http://127.0.0.1:' + PORT);
  console.log('  LAN:     http://<your-ip>:' + PORT);
  console.log('');
  console.log('  Open the LAN URL on every device (phone, friend laptop).');
  console.log('  Battles sync through /api/battles automatically.');
  console.log('');
});
