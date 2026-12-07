const express = require('express');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const ADMIN_PIN = process.env.ADMIN_PIN || '1234';
const DATA_FILE = process.env.VERCEL ? '/tmp/logs.json' : path.join(__dirname, 'data', 'logs.json');

const REDIS_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const REDIS_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const REDIS_KEY = 'ig_bio_logs';

app.set('trust proxy', true);
app.use(express.json());
app.use(express.static(__dirname));

function ensureDataFile() {
  const dir = path.dirname(DATA_FILE);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  if (!fs.existsSync(DATA_FILE)) {
    fs.writeFileSync(DATA_FILE, JSON.stringify([], null, 2));
  }
}

async function redisCmd(command, ...args) {
  const res = await fetch(`${REDIS_URL}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${REDIS_TOKEN}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify([command, ...args])
  });
  const data = await res.json();
  return data.result;
}

async function readLogs() {
  if (REDIS_URL && REDIS_TOKEN) {
    try {
      const items = await redisCmd('LRANGE', REDIS_KEY, 0, 499);
      return (items || []).map(item => JSON.parse(item));
    } catch {
      return [];
    }
  }
  ensureDataFile();
  try {
    return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  } catch {
    return [];
  }
}

async function appendLog(entry) {
  if (REDIS_URL && REDIS_TOKEN) {
    try {
      await redisCmd('LPUSH', REDIS_KEY, JSON.stringify(entry));
      await redisCmd('LTRIM', REDIS_KEY, 0, 499);
      return;
    } catch {}
  }
  const logs = await readLogs();
  logs.unshift(entry);
  if (logs.length > 500) logs.length = 500;
  fs.writeFileSync(DATA_FILE, JSON.stringify(logs, null, 2));
}

async function clearAllLogs() {
  if (REDIS_URL && REDIS_TOKEN) {
    await redisCmd('DEL', REDIS_KEY);
    return;
  }
  ensureDataFile();
  fs.writeFileSync(DATA_FILE, JSON.stringify([], null, 2));
}

function parseUserAgent(ua = '', headers = {}) {
  const isInstagram = /Instagram/i.test(ua);
  let os = 'Unknown OS';
  if (/iPhone|iPad|iPod/i.test(ua)) os = 'iOS';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Mac OS X/i.test(ua)) os = 'macOS';
  else if (/Linux/i.test(ua)) os = 'Linux';

  let browser = 'Other';
  if (isInstagram) browser = 'Instagram App';
  else if (/Edg/i.test(ua)) browser = 'Edge';
  else if (/Chrome/i.test(ua)) browser = 'Chrome';
  else if (/Safari/i.test(ua)) browser = 'Safari';
  else if (/Firefox/i.test(ua)) browser = 'Firefox';

  const deviceType = /Mobile|Android|iPhone|iPad/i.test(ua) ? 'Mobile' : 'Desktop';

  let deviceModel = '';
  const chModel = (headers['sec-ch-ua-model'] || '').replace(/^"|"$/g, '').trim();
  if (chModel && chModel !== 'K') {
    deviceModel = chModel;
  } else if (os === 'Android') {
    const match = ua.match(/Android\s+[\d.]+;\s*([^;)]+)/i);
    if (match && match[1]) {
      const candidate = match[1].trim();
      if (candidate !== 'K' && candidate !== 'wv') {
        deviceModel = candidate;
      }
    }
  } else if (/iPhone/i.test(ua)) {
    deviceModel = 'iPhone';
  } else if (/iPad/i.test(ua)) {
    deviceModel = 'iPad';
  }

  return { isInstagram, os, browser, deviceType, deviceModel };
}

function getClientIp(req) {
  const forwarded = req.headers['x-forwarded-for'];
  if (forwarded) return forwarded.split(',')[0].trim();
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

app.post('/api/visit', async (req, res) => {
  const ua = req.headers['user-agent'] || '';
  const parsed = parseUserAgent(ua, req.headers);
  const entry = {
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    type: 'page_view',
    label: 'Buka Link Bio',
    timestamp: new Date().toISOString(),
    ip: getClientIp(req),
    os: parsed.os,
    browser: parsed.browser,
    deviceType: parsed.deviceType,
    deviceModel: parsed.deviceModel,
    isInstagram: parsed.isInstagram,
    referrer: req.body?.referrer || req.headers.referer || 'Direct'
  };
  await appendLog(entry);
  res.json({ ok: true });
});

app.post('/api/click', async (req, res) => {
  const ua = req.headers['user-agent'] || '';
  const parsed = parseUserAgent(ua, req.headers);
  const entry = {
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    type: 'link_click',
    label: req.body?.label || 'Link',
    timestamp: new Date().toISOString(),
    ip: getClientIp(req),
    os: parsed.os,
    browser: parsed.browser,
    deviceType: parsed.deviceType,
    deviceModel: parsed.deviceModel,
    isInstagram: parsed.isInstagram,
    referrer: req.headers.referer || 'Bio Page'
  };
  await appendLog(entry);
  res.json({ ok: true });
});

app.get('/api/logs', async (req, res) => {
  const pin = req.headers['x-admin-pin'] || req.query.pin;
  if (pin !== ADMIN_PIN) return res.status(401).json({ error: 'PIN salah' });
  const logs = await readLogs();
  res.json({ logs });
});

app.delete('/api/logs', async (req, res) => {
  const pin = req.headers['x-admin-pin'] || req.query.pin;
  if (pin !== ADMIN_PIN) return res.status(401).json({ error: 'PIN salah' });
  await clearAllLogs();
  res.json({ ok: true });
});

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.get('/admin', (req, res) => {
  res.sendFile(path.join(__dirname, 'admin.html'));
});

ensureDataFile();
app.listen(PORT, () => {
  console.log(`Server berjalan di http://localhost:${PORT}`);
});

module.exports = app;
