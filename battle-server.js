/**
 * XYGamba server — site + battles + shared accounts file
 *
 * Usage:
 *   node battle-server.js
 * Open http://YOUR_LAN_IP:8080 on every device.
 *
 * Accounts are stored in accounts.json next to this file
 * so every browser shares the same users / balances / online status.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 8080;
const HOST = '0.0.0.0';
const HTML_FILE = path.join(__dirname, 'xygamba.html');
const ACCOUNTS_FILE = path.join(__dirname, 'accounts.json');
const BATTLES_FILE = path.join(__dirname, 'battles.json');

let battles = [];
let accounts = {};
let lastWrite = Date.now();

function loadJson(file, fallback) {
  try {
    if (fs.existsSync(file)) {
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    }
  } catch (e) {
    console.warn('Failed to load', file, e.message);
  }
  return fallback;
}

function saveJson(file, data) {
  fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf8');
}

function ensureAdmin() {
  if (!accounts.admin) {
    accounts.admin = { pass: 'xygamba', balance: 0, xp: 0, lastSeen: 0 };
  } else {
    accounts.admin.pass = 'xygamba';
  }
}

accounts = loadJson(ACCOUNTS_FILE, {});
if (typeof accounts !== 'object' || Array.isArray(accounts)) accounts = {};
ensureAdmin();
saveJson(ACCOUNTS_FILE, accounts);

battles = loadJson(BATTLES_FILE, []);
if (!Array.isArray(battles)) battles = [];

function send(res, code, body, type) {
  res.writeHead(code, {
    'Content-Type': type || 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,PUT,POST,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Cache-Control': 'no-store',
  });
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (c) => {
      body += c;
      if (body.length > 5e6) {
        req.destroy();
        reject(new Error('too large'));
      }
    });
    req.on('end', () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch (e) {
        reject(e);
      }
    });
  });
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    return send(res, 204, '');
  }

  const url = req.url.split('?')[0];

  // ---- Battles ----
  if (url === '/api/battles') {
    if (req.method === 'GET') {
      return send(res, 200, battles);
    }
    if (req.method === 'PUT') {
      try {
        const parsed = await readBody(req);
        if (Array.isArray(parsed)) {
          battles = parsed;
          lastWrite = Date.now();
          saveJson(BATTLES_FILE, battles);
        }
        return send(res, 200, { ok: true, count: battles.length, ts: lastWrite });
      } catch (e) {
        return send(res, 400, { error: 'invalid json' });
      }
    }
    return send(res, 405, { error: 'method not allowed' });
  }

  // ---- Accounts (shared file) ----
  if (url === '/api/accounts') {
    if (req.method === 'GET') {
      ensureAdmin();
      return send(res, 200, accounts);
    }
    if (req.method === 'PUT') {
      try {
        const parsed = await readBody(req);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          return send(res, 400, { error: 'expected object' });
        }
        // Merge account by account so concurrent clients don't wipe each other blindly
        for (const [name, data] of Object.entries(parsed)) {
          if (!data || typeof data !== 'object') continue;
          const prev = accounts[name] || {};
          accounts[name] = {
            pass: data.pass != null ? data.pass : prev.pass || '',
            balance: data.balance != null ? Number(data.balance) : (prev.balance || 0),
            xp: data.xp != null ? Number(data.xp) : (prev.xp || 0),
            lastSeen: Math.max(
  Number(prev.lastSeen) || 0,
  Number(data.lastSeen) || 0),
          };
        }
        ensureAdmin();
        saveJson(ACCOUNTS_FILE, accounts);
        lastWrite = Date.now();
        return send(res, 200, { ok: true, count: Object.keys(accounts).length });
      } catch (e) {
        return send(res, 400, { error: 'invalid json' });
      }
    }
    return send(res, 405, { error: 'method not allowed' });
  }

  // Heartbeat — mark user online without changing their balance
if (url === '/api/accounts/heartbeat' && req.method === 'POST') {
  try {
    const body = await readBody(req);
    const u = (body.username || '').trim();

    if (!u || !accounts[u]) {
      return send(res, 404, { error: 'unknown user' });
    }

    accounts[u].lastSeen = Date.now();

    saveJson(ACCOUNTS_FILE, accounts);

    return send(res, 200, {
      ok: true,
      lastSeen: accounts[u].lastSeen,
      balance: accounts[u].balance
    });
  } catch (e) {
    return send(res, 400, { error: 'invalid json' });
  }
}

  // Admin set balance
  if (url === '/api/accounts/balance' && req.method === 'POST') {
    try {
      const body = await readBody(req);
      if (body.adminPass !== (accounts.admin && accounts.admin.pass) && body.adminPass !== 'xygamba') {
        return send(res, 403, { error: 'admin only' });
      }
      const u = (body.username || '').trim();
      if (!u || !accounts[u]) return send(res, 404, { error: 'unknown user' });
      if (body.mode === 'add') {
        accounts[u].balance = Math.round(((accounts[u].balance || 0) + Number(body.amount || 0)) * 100) / 100;
      } else if (body.mode === 'wipe') {
        accounts[u].balance = 0;
      } else {
        accounts[u].balance = Math.round(Number(body.amount || 0) * 100) / 100;
      }
      saveJson(ACCOUNTS_FILE, accounts);
      return send(res, 200, { ok: true, balance: accounts[u].balance });
    } catch (e) {
      return send(res, 400, { error: 'invalid json' });
    }
  }

  if (url === '/api/health') {
    return send(res, 200, {
      ok: true,
      battles: battles.length,
      accounts: Object.keys(accounts).length,
      accountsFile: ACCOUNTS_FILE,
      lastWrite,
    });
  }

// Serve Merge 2 symbol images
const mergeSymbolMatch = url.match(/^\/merge-symbols\/([a-zA-Z0-9_-]+\.png)$/);

if (mergeSymbolMatch) {
  const imageFile = path.join(__dirname, 'merge-symbols', mergeSymbolMatch[1]);

  fs.readFile(imageFile, (err, data) => {
    if (err) {
      return send(res, 404, 'Merge symbol image not found', 'text/plain');
    }

    res.writeHead(200, {
      'Content-Type': 'image/png',
      'Cache-Control': 'public, max-age=86400'
    });
    res.end(data);
  });

  return;
}
  
// Serve game images
const gameImageMatch = url.match(/^\/games\/([a-zA-Z0-9_-]+\.png)$/);

if (gameImageMatch) {
  const imageFile = path.join(__dirname, 'games', gameImageMatch[1]);

  fs.readFile(imageFile, (err, data) => {
    if (err) {
      return send(res, 404, 'Game image not found', 'text/plain');
    }

    res.writeHead(200, {
      'Content-Type': 'image/png',
      'Cache-Control': 'public, max-age=86400'
    });
    res.end(data);
  });

  return;
}
  
// Static HTML
if (url === '/' || url === '/index.html' || url === '/xygamba.html') {
  fs.readFile(HTML_FILE, (err, data) => {
    if (err) return send(res, 500, 'Missing xygamba.html — keep it next to battle-server.js', 'text/plain');
    send(res, 200, data.toString('utf8'), 'text/html; charset=utf-8');
  });
  return;
}


  send(res, 404, 'Not found', 'text/plain');
});

server.listen(PORT, HOST, () => {
  console.log('');
  console.log('  XYGamba server');
  console.log('  --------------');
  console.log('  Local:    http://127.0.0.1:' + PORT);
  console.log('  LAN:      http://<your-ip>:' + PORT);
  console.log('  Accounts: ' + ACCOUNTS_FILE);
  console.log('  Battles:  ' + BATTLES_FILE);
  console.log('');
});
