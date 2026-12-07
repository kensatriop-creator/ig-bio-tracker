const express = require('express');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const ADMIN_PIN = process.env.ADMIN_PIN || '1234';
const DATA_FILE = path.join(__dirname, 'data', 'logs.json');

app.set('trust proxy', true);
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Ensure data directory and logs.json exist
function ensureDataFile() {
  const dir = path.dirname(DATA_FILE);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  if (!fs.existsSync(DATA_FILE)) {
    fs.writeFileSync(DATA_FILE, JSON.stringify([], null, 2));
  }
}

function readLogs() {
  ensureDataFile();
  try {
    const raw = fs.readFileSync(DATA_FILE, 'utf8');
    return JSON.parse(raw);
  } catch {
    return [];
  }
}

function appendLog(entry) {
  const logs = readLogs();
  logs.unshift(entry); // newest first
  // Keep up to 500 most recent entries
  if (logs.length > 500) {
    logs.length = 500;
  }
  fs.writeFileSync(DATA_FILE, JSON.stringify(logs, null, 2));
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

  // Extract device model (mainly for Android)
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
  if (forwarded) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

// Log visit when someone opens the bio link
app.post('/api/visit', (req, res) => {
  const ua = req.headers['user-agent'] || '';
  const parsed = parseUserAgent(ua, req.headers);
  const ip = getClientIp(req);

  const entry = {
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    type: 'page_view',
    label: 'Buka Link Bio',
    timestamp: new Date().toISOString(),
    ip,
    os: parsed.os,
    browser: parsed.browser,
    deviceType: parsed.deviceType,
    deviceModel: parsed.deviceModel,
    isInstagram: parsed.isInstagram,
    referrer: req.body?.referrer || req.headers.referer || 'Direct'
  };

  appendLog(entry);
  res.json({ ok: true });
});

// Log link click from the bio page
app.post('/api/click', (req, res) => {
  const ua = req.headers['user-agent'] || '';
  const parsed = parseUserAgent(ua, req.headers);
  const ip = getClientIp(req);

  const entry = {
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    type: 'link_click',
    label: req.body?.label || 'Link',
    timestamp: new Date().toISOString(),
    ip,
    os: parsed.os,
    browser: parsed.browser,
    deviceType: parsed.deviceType,
    deviceModel: parsed.deviceModel,
    isInstagram: parsed.isInstagram,
    referrer: req.headers.referer || 'Bio Page'
  };

  appendLog(entry);
  res.json({ ok: true });
});

// Admin API: get logs (protected by PIN)
app.get('/api/logs', (req, res) => {
  const pin = req.headers['x-admin-pin'] || req.query.pin;
  if (pin !== ADMIN_PIN) {
    return res.status(401).json({ error: 'PIN salah' });
  }
  const logs = readLogs();
  res.json({ logs });
});

// Admin API: clear logs
app.delete('/api/logs', (req, res) => {
  const pin = req.headers['x-admin-pin'] || req.query.pin;
  if (pin !== ADMIN_PIN) {
    return res.status(401).json({ error: 'PIN salah' });
  }
  ensureDataFile();
  fs.writeFileSync(DATA_FILE, JSON.stringify([], null, 2));
  res.json({ ok: true });
});

// Serve admin page
app.get('/admin', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'admin.html'));
});

ensureDataFile();
app.listen(PORT, () => {
  console.log(`Server berjalan di http://localhost:${PORT}`);
  console.log(`Dashboard admin: http://localhost:${PORT}/admin (PIN default: ${ADMIN_PIN})`);
});
