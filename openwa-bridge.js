// Built-in OpenWA / WhatsApp Gateway + Optional External OpenWA Bridge (All-in-One on Render)
const fs = require('fs');
const path = require('path');
const QRCode = require('qrcode');

const WA_AUTH_DIR = path.join(__dirname, 'data', 'wa_auth');

const pacingState = {
  enabled: String(process.env.SEND_PACING_ENABLED || 'true').toLowerCase() !== 'false',
  dailyCap: Math.max(10, Number(process.env.SEND_PACING_COLD_DAILY_CAP) || 250),
  minGapMs: Math.max(1000, Number(process.env.SEND_PACING_MIN_GAP_MS) || 2000),
  dayKey: new Date().toISOString().slice(0, 10),
  sentToday: 0,
  lastSentAt: 0
};

function checkAndBumpPacing() {
  const today = new Date().toISOString().slice(0, 10);
  if (pacingState.dayKey !== today) {
    pacingState.dayKey = today;
    pacingState.sentToday = 0;
  }
  if (!pacingState.enabled) return { ok: true };
  if (pacingState.sentToday >= pacingState.dailyCap) {
    return { ok: false, status: 429, err: `Safe Pacing Limit: आज के ${pacingState.dailyCap} WhatsApp संदेश पूरे हो चुके हैं` };
  }
  const waitMs = pacingState.minGapMs - (Date.now() - pacingState.lastSentAt);
  if (waitMs > 0) {
    return { ok: false, status: 429, err: `Safe Pacing: कृपया ${Math.ceil(waitMs / 1000)} सेकंड रुककर भेजें` };
  }
  return { ok: true };
}

const builtIn = {
  sock: null,
  state: 'disconnected', // disconnected | connecting | qr | connected
  qrDataUrl: '',
  phone: '',
  name: '',
  err: '',
  starting: false
};

function cleanEnvUrl(v) {
  let s = String(v || '').trim().replace(/\/+$/, '');
  if (s && !/^https?:\/\//i.test(s) && /^[a-z0-9.-]+(:\d+)?$/i.test(s)) s = 'https://' + s;
  return s;
}

function getOpenWaConfig(dbFallback = null) {
  const fb = dbFallback || {};
  const baseUrl = cleanEnvUrl(process.env.OPENWA_BASE_URL || fb.baseUrl);
  const dashboardUrl = cleanEnvUrl(process.env.OPENWA_DASHBOARD_URL || fb.dashboardUrl || baseUrl);
  const apiKey = String(process.env.OPENWA_API_KEY || fb.apiKey || '').trim();
  const sessionId = String(process.env.OPENWA_SESSION_ID || fb.sessionId || 'default').trim() || 'default';
  const configured = Boolean(baseUrl && /^https?:\/\//i.test(baseUrl));
  return { baseUrl, dashboardUrl, apiKey, sessionId, configured };
}

function getBuiltInStatus() {
  const today = new Date().toISOString().slice(0, 10);
  if (pacingState.dayKey !== today) { pacingState.dayKey = today; pacingState.sentToday = 0; }
  return {
    ok: true,
    mode: 'builtin',
    configured: true,
    reachable: builtIn.state === 'connected',
    state: builtIn.state,
    qrDataUrl: builtIn.qrDataUrl,
    phone: builtIn.phone,
    name: builtIn.name,
    sessionId: 'bbcc-inapp',
    hasApiKey: true,
    dashboardUrl: '#/openwa',
    pacing: { enabled: pacingState.enabled, sentToday: pacingState.sentToday, dailyCap: pacingState.dailyCap },
    err: builtIn.err
  };
}

async function startBuiltInWaSession() {
  if (builtIn.starting || builtIn.state === 'connected') return getBuiltInStatus();
  builtIn.starting = true;
  builtIn.err = '';
  builtIn.state = 'connecting';
  try {
    fs.mkdirSync(WA_AUTH_DIR, { recursive: true });
    const baileys = await import('@whiskeysockets/baileys');
    const makeWASocket = baileys.default || baileys.makeWASocket;
    const { useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion } = baileys;
    const { state, saveCreds } = await useMultiFileAuthState(WA_AUTH_DIR);
    let version;
    try { version = (await fetchLatestBaileysVersion()).version; } catch { }

    const silentLogger = { level: 'silent', trace() {}, debug() {}, info() {}, warn() {}, error() {}, fatal() {}, child() { return silentLogger; } };
    const sock = makeWASocket({
      ...(version ? { version } : {}),
      auth: state,
      printQRInTerminal: false,
      logger: silentLogger,
      browser: ['BBCC Skill Hub', 'Chrome', '126.0']
    });
    builtIn.sock = sock;
    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', async (upd) => {
      const { connection, lastDisconnect, qr } = upd;
      if (qr) {
        try {
          builtIn.qrDataUrl = await QRCode.toDataURL(qr, { width: 260, margin: 1 });
          builtIn.state = 'qr';
          builtIn.err = '';
        } catch (e) { builtIn.err = e.message; }
      }
      if (connection === 'open') {
        builtIn.state = 'connected';
        builtIn.qrDataUrl = '';
        builtIn.err = '';
        const me = sock.user || {};
        builtIn.phone = String(me.id || '').split(':')[0].split('@')[0];
        builtIn.name = me.name || 'BBCC WhatsApp';
      } else if (connection === 'close') {
        const code = lastDisconnect?.error?.output?.statusCode;
        const loggedOut = code === DisconnectReason.loggedOut || code === 401;
        builtIn.sock = null;
        builtIn.qrDataUrl = '';
        if (loggedOut) {
          builtIn.state = 'disconnected';
          builtIn.phone = '';
          builtIn.name = '';
          builtIn.err = 'WhatsApp से लॉगआउट हो गया — नया QR स्कैन करें';
          try { fs.rmSync(WA_AUTH_DIR, { recursive: true, force: true }); } catch { }
        } else {
          builtIn.state = 'connecting';
          setTimeout(() => { startBuiltInWaSession().catch(() => { }); }, 3500);
        }
      }
    });
  } catch (e) {
    builtIn.state = 'disconnected';
    builtIn.err = e.message || 'WhatsApp session start failed';
  } finally {
    builtIn.starting = false;
  }
  return getBuiltInStatus();
}

async function stopBuiltInWaSession(logout = false) {
  try {
    if (builtIn.sock) {
      if (logout) await builtIn.sock.logout().catch(() => { });
      else builtIn.sock.end(undefined);
    }
  } catch { }
  builtIn.sock = null;
  builtIn.state = 'disconnected';
  builtIn.qrDataUrl = '';
  builtIn.phone = '';
  builtIn.name = '';
  builtIn.err = '';
  if (logout) {
    try { fs.rmSync(WA_AUTH_DIR, { recursive: true, force: true }); } catch { }
  }
  return getBuiltInStatus();
}

function toWhatsAppJid(to) {
  const raw = String(to || '').trim();
  if (!raw) return '';
  if (raw.includes('@')) return raw.replace(/@c\.us$/i, '@s.whatsapp.net');
  let d = raw.replace(/\D/g, '');
  if (d.length === 10) d = '91' + d;
  return d ? `${d}@s.whatsapp.net` : '';
}

async function openWaFetch(endpoint, opts = {}, timeoutMs = 10000, dbFallback = null) {
  const cfg = getOpenWaConfig(dbFallback);
  const ac = new AbortController();
  const tm = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const headers = Object.assign({ 'Content-Type': 'application/json', Accept: 'application/json' }, cfg.apiKey ? { 'X-API-Key': cfg.apiKey } : {}, opts.headers || {});
    const resp = await fetch(`${cfg.baseUrl}${endpoint}`, { method: opts.method || 'GET', headers, body: opts.body ? JSON.stringify(opts.body) : undefined, signal: ac.signal });
    const data = await resp.json().catch(() => null);
    return { ok: resp.ok, status: resp.status, data, err: resp.ok ? '' : ((data && (data.message || data.reason || data.error)) || `HTTP ${resp.status}`) };
  } catch (e) {
    return { ok: false, status: 0, data: null, err: e.name === 'AbortError' ? 'OpenWA request timeout' : (e.message || 'OpenWA unreachable') };
  } finally { clearTimeout(tm); }
}

async function checkOpenWaHealth(dbFallback = null) {
  const cfg = getOpenWaConfig(dbFallback);
  if (!cfg.configured) return getBuiltInStatus();
  const res = await openWaFetch('/api/health', { method: 'GET' }, 7000, dbFallback);
  return { ok: res.ok, mode: 'external', configured: true, reachable: res.ok, status: res.status, health: res.data, err: res.err, hasApiKey: Boolean(cfg.apiKey), sessionId: cfg.sessionId, dashboardUrl: cfg.dashboardUrl };
}

async function sendOpenWaText({ to, text, sessionId = '' }, dbFallback = null) {
  const cfg = getOpenWaConfig(dbFallback);
  if (cfg.configured && cfg.apiKey) {
    const raw = String(to || '').trim();
    let d = raw.replace(/\D/g, '');
    if (d.length === 10) d = '91' + d;
    const chatId = raw.includes('@') ? raw : `${d}@c.us`;
    const sid = encodeURIComponent(String(sessionId || cfg.sessionId).trim() || 'default');
    return await openWaFetch(`/api/sessions/${sid}/messages/send-text`, { method: 'POST', body: { chatId, text: String(text || '').trim() } }, 12000, dbFallback);
  }
  const pace = checkAndBumpPacing();
  if (!pace.ok) return pace;
  if (!builtIn.sock || builtIn.state !== 'connected') {
    return { ok: false, status: 503, err: 'WhatsApp कनेक्ट नहीं है — पहले OpenWA Tab में QR स्कैन करें' };
  }
  const jid = toWhatsAppJid(to);
  if (!jid) return { ok: false, status: 400, err: 'सही 10-अंकों का मोबाइल नंबर लिखें' };
  const msg = String(text || '').trim();
  if (!msg) return { ok: false, status: 400, err: 'संदेश लिखें' };
  try {
    const out = await builtIn.sock.sendMessage(jid, { text: msg });
    pacingState.sentToday++;
    pacingState.lastSentAt = Date.now();
    return { ok: true, status: 200, data: { id: out?.key?.id || 'sent', to: jid } };
  } catch (e) {
    return { ok: false, status: 500, err: e.message || 'Message send failed' };
  }
}

module.exports = {
  getOpenWaConfig,
  getBuiltInStatus,
  startBuiltInWaSession,
  stopBuiltInWaSession,
  checkOpenWaHealth,
  sendOpenWaText
};
