// Built-in OpenWA / WhatsApp Gateway + Optional External OpenWA Bridge (All-in-One on Render)
const fs = require('fs');
const path = require('path');
const QRCode = require('qrcode');

const WA_AUTH_DIR = path.join(__dirname, 'data', 'wa_auth');
const WA_CHATS_FILE = path.join(__dirname, 'data', 'wa_chats.json');

const pacingState = {
  enabled: String(process.env.SEND_PACING_ENABLED || 'true').toLowerCase() !== 'false',
  dailyCap: Math.max(10, Number(process.env.SEND_PACING_COLD_DAILY_CAP) || 300),
  minGapMs: Math.max(800, Number(process.env.SEND_PACING_MIN_GAP_MS) || 2000),
  dayKey: new Date().toISOString().slice(0, 10),
  sentToday: 0,
  lastSentAt: 0
};

let __paceQueue = Promise.resolve();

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
    return { ok: false, status: 429, err: `Safe Pacing: कृपया ${Math.ceil(waitMs / 1000)} सेकंड रुककर भेजें`, waitMs };
  }
  return { ok: true };
}

/** Waits for the next safe-pacing slot sequentially so multi-recipient sends (Admin + Director) never drop. */
function runWithPacingSlot(fn) {
  const task = __paceQueue.then(async () => {
    const pace = checkAndBumpPacing();
    if (!pace.ok && pace.waitMs > 0) {
      await new Promise((r) => setTimeout(r, pace.waitMs + 100));
      const retryPace = checkAndBumpPacing();
      if (!retryPace.ok && !retryPace.waitMs) return retryPace;
    } else if (!pace.ok) {
      return pace;
    }
    return await fn();
  });
  __paceQueue = task.catch(() => { });
  return task;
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

let chatStore = {}; // jid -> { jid, name, phone, isGroup, isCommunity, isAnnounce, lastMsg, lastAt, unread, messages: [] }
let groupsCache = []; // [{ id, name, participantsCount, isCommunity, isCommunityAnnounce }]
let incomingMsgHandler = null;
let saveChatsTimer = null;
let authBackupAdapter = null;
let authBackupTimer = null;

function setAuthBackupAdapter(adapter) {
  authBackupAdapter = adapter || null;
}

function scheduleAuthBackup() {
  if (!authBackupAdapter || typeof authBackupAdapter.save !== 'function') return;
  clearTimeout(authBackupTimer);
  authBackupTimer = setTimeout(async () => {
    try {
      if (!fs.existsSync(WA_AUTH_DIR)) return;
      const files = {};
      for (const f of fs.readdirSync(WA_AUTH_DIR)) {
        const fp = path.join(WA_AUTH_DIR, f);
        if (fs.statSync(fp).isFile()) files[f] = fs.readFileSync(fp, 'utf8');
      }
      if (files['creds.json']) await authBackupAdapter.save(files);
    } catch { }
  }, 2200);
}

async function restoreAuthFromBackupIfNeeded() {
  try {
    const credsPath = path.join(WA_AUTH_DIR, 'creds.json');
    if (fs.existsSync(credsPath)) return true;
    if (!authBackupAdapter || typeof authBackupAdapter.load !== 'function') return false;
    const files = await authBackupAdapter.load();
    if (!files || !files['creds.json']) return false;
    fs.mkdirSync(WA_AUTH_DIR, { recursive: true });
    for (const [fname, content] of Object.entries(files)) {
      if (!fname || fname.includes('..') || fname.includes('/') || fname.includes('\\')) continue;
      if (typeof content === 'string') fs.writeFileSync(path.join(WA_AUTH_DIR, fname), content, 'utf8');
    }
    return fs.existsSync(credsPath);
  } catch { return false; }
}

try {
  if (fs.existsSync(WA_CHATS_FILE)) {
    const parsed = JSON.parse(fs.readFileSync(WA_CHATS_FILE, 'utf8'));
    if (parsed && typeof parsed === 'object') chatStore = parsed;
  }
} catch { }

function persistChatStore() {
  clearTimeout(saveChatsTimer);
  saveChatsTimer = setTimeout(() => {
    try {
      fs.mkdirSync(path.dirname(WA_CHATS_FILE), { recursive: true });
      const keys = Object.keys(chatStore).sort((a, b) => (chatStore[b].lastAt || 0) - (chatStore[a].lastAt || 0)).slice(0, 120);
      const slim = {};
      for (const k of keys) slim[k] = chatStore[k];
      fs.writeFileSync(WA_CHATS_FILE, JSON.stringify(slim));
    } catch { }
  }, 600);
}

function setIncomingMessageHandler(fn) {
  incomingMsgHandler = typeof fn === 'function' ? fn : null;
}

function extractWaText(msgObj) {
  if (!msgObj) return '';
  const m = msgObj.ephemeralMessage?.message || msgObj.viewOnceMessage?.message || msgObj.viewOnceMessageV2?.message || msgObj;
  if (m.conversation) return m.conversation;
  if (m.extendedTextMessage?.text) return m.extendedTextMessage.text;
  if (m.imageMessage) return (m.imageMessage.caption ? '📷 ' + m.imageMessage.caption : '📷 Photo');
  if (m.videoMessage) return (m.videoMessage.caption ? '🎬 ' + m.videoMessage.caption : '🎬 Video');
  if (m.documentMessage) return '📄 ' + (m.documentMessage.fileName || m.documentMessage.caption || 'Document');
  if (m.audioMessage) return '🎤 Voice / Audio';
  if (m.stickerMessage) return '🩷 Sticker';
  if (m.locationMessage) return '📍 Location';
  return '';
}

function recordChatMessage({ jid, name = '', fromMe = false, text = '', ts = Date.now(), msgId = '', senderName = '' }) {
  if (!jid || jid === 'status@broadcast' || !text) return;
  const isGroup = jid.endsWith('@g.us');
  const phone = !isGroup ? jid.split('@')[0].split(':')[0] : '';
  const cur = chatStore[jid] || {
    jid,
    name: name || (isGroup ? 'WhatsApp Group' : phone),
    phone,
    isGroup,
    isCommunity: false,
    isAnnounce: false,
    lastMsg: '',
    lastAt: 0,
    unread: 0,
    messages: []
  };
  if (name && (!cur.name || cur.name === cur.phone || cur.name === 'WhatsApp Group')) cur.name = name;
  const id = msgId || ('wa_' + ts + '_' + Math.random().toString(36).slice(2, 7));
  if (!cur.messages.some((x) => x.id === id)) {
    cur.messages.push({ id, fromMe: Boolean(fromMe), senderName: senderName || (fromMe ? 'You' : cur.name), text: String(text).slice(0, 2000), ts: Number(ts) || Date.now() });
    if (cur.messages.length > 45) cur.messages = cur.messages.slice(-45);
  }
  if (Number(ts) >= (cur.lastAt || 0)) {
    cur.lastMsg = String(text).slice(0, 140);
    cur.lastAt = Number(ts) || Date.now();
  }
  if (!fromMe) cur.unread = (cur.unread || 0) + 1;
  chatStore[jid] = cur;
  persistChatStore();
}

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

async function refreshGroupsCache() {
  if (!builtIn.sock || builtIn.state !== 'connected') return groupsCache;
  try {
    const map = await builtIn.sock.groupFetchAllParticipating();
    const list = Object.values(map || {}).map((g) => {
      const id = g.id;
      const item = {
        id,
        name: g.subject || 'WhatsApp Group',
        participantsCount: Array.isArray(g.participants) ? g.participants.length : 0,
        isCommunity: Boolean(g.isCommunity),
        isCommunityAnnounce: Boolean(g.isCommunityAnnounce)
      };
      if (!chatStore[id]) {
        chatStore[id] = {
          jid: id,
          name: item.name,
          phone: '',
          isGroup: true,
          isCommunity: item.isCommunity,
          isAnnounce: item.isCommunityAnnounce,
          lastMsg: item.isCommunityAnnounce ? '📢 Community Announcement' : '👥 Group',
          lastAt: Date.now() - 100000,
          unread: 0,
          messages: []
        };
      } else {
        chatStore[id].name = item.name;
        chatStore[id].isCommunity = item.isCommunity;
        chatStore[id].isAnnounce = item.isCommunityAnnounce;
      }
      return item;
    });
    groupsCache = list.sort((a, b) => Number(b.isCommunityAnnounce) - Number(a.isCommunityAnnounce) || a.name.localeCompare(b.name));
    persistChatStore();
  } catch { }
  return groupsCache;
}

async function getWaChatsAndGroups() {
  if (builtIn.sock && builtIn.state === 'connected') {
    await refreshGroupsCache();
  }
  const chats = Object.values(chatStore)
    .sort((a, b) => (b.lastAt || 0) - (a.lastAt || 0))
    .slice(0, 100)
    .map((c) => ({
      jid: c.jid,
      name: c.name,
      phone: c.phone,
      isGroup: c.isGroup,
      isCommunity: c.isCommunity,
      isAnnounce: c.isAnnounce,
      lastMsg: c.lastMsg,
      lastAt: c.lastAt,
      unread: c.unread || 0,
      msgCount: (c.messages || []).length
    }));
  return { chats, groups: groupsCache };
}

function getWaChatDetail(jid) {
  const c = chatStore[jid];
  if (!c) return null;
  c.unread = 0;
  persistChatStore();
  return c;
}

async function startBuiltInWaSession() {
  if (builtIn.starting || builtIn.state === 'connected' || (builtIn.sock && (builtIn.state === 'qr' || builtIn.state === 'connecting'))) {
    return getBuiltInStatus();
  }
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
      syncFullHistory: false,
      logger: silentLogger,
      browser: ['BBCC Skill Hub', 'Chrome', '126.0']
    });
    builtIn.sock = sock;
    sock.ev.on('creds.update', async () => {
      await saveCreds();
      scheduleAuthBackup();
    });

    sock.ev.on('chats.upsert', (chats) => {
      for (const ch of (chats || [])) {
        if (!ch.id || ch.id === 'status@broadcast') continue;
        if (!chatStore[ch.id]) {
          const isGroup = ch.id.endsWith('@g.us');
          chatStore[ch.id] = {
            jid: ch.id,
            name: ch.name || ch.subject || (isGroup ? 'Group' : ch.id.split('@')[0]),
            phone: isGroup ? '' : ch.id.split('@')[0].split(':')[0],
            isGroup,
            isCommunity: false,
            isAnnounce: false,
            lastMsg: '',
            lastAt: (Number(ch.conversationTimestamp) || 0) * 1000,
            unread: Number(ch.unreadCount) || 0,
            messages: []
          };
        } else if (ch.name || ch.subject) {
          chatStore[ch.id].name = ch.name || ch.subject;
        }
      }
      persistChatStore();
    });

    sock.ev.on('contacts.upsert', (contacts) => {
      for (const ct of (contacts || [])) {
        if (ct.id && chatStore[ct.id] && (ct.notify || ct.name)) {
          chatStore[ct.id].name = ct.notify || ct.name;
        }
      }
      persistChatStore();
    });

    sock.ev.on('messaging-history.set', ({ messages }) => {
      for (const m of (messages || []).slice(-150)) {
        const jid = m?.key?.remoteJid;
        const txt = extractWaText(m?.message);
        if (!jid || !txt) continue;
        const ts = (Number(m.messageTimestamp) || Math.floor(Date.now() / 1000)) * 1000;
        recordChatMessage({ jid, name: m.pushName || '', fromMe: Boolean(m.key?.fromMe), text: txt, ts, msgId: m.key?.id, senderName: m.pushName || '' });
      }
    });

    sock.ev.on('messages.upsert', async ({ messages, type }) => {
      for (const m of (messages || [])) {
        const jid = m?.key?.remoteJid;
        const txt = extractWaText(m?.message);
        if (!jid || jid === 'status@broadcast' || !txt) continue;
        const tsSec = Number(m.messageTimestamp) || Math.floor(Date.now() / 1000);
        const ts = tsSec * 1000;
        const fromMe = Boolean(m.key?.fromMe);
        recordChatMessage({ jid, name: m.pushName || '', fromMe, text: txt, ts, msgId: m.key?.id, senderName: m.pushName || '' });

        // Trigger BHARTI auto-reply on fresh incoming 1-to-1 WhatsApp messages
        const isFresh = (Date.now() - ts) < 120000;
        if (type === 'notify' && !fromMe && isFresh && !jid.endsWith('@g.us') && !jid.endsWith('@newsletter') && incomingMsgHandler) {
          let rawSender = m?.key?.senderPn || m?.key?.remoteJidAlt || '';
          if (!rawSender && jid.endsWith('@lid') && sock.signalRepository?.lidMapping?.getPNForLID) {
            try { rawSender = await sock.signalRepository.lidMapping.getPNForLID(jid); } catch { }
          }
          if (!rawSender) rawSender = jid;
          const senderPhone = String(rawSender).split('@')[0].split(':')[0].replace(/\D/g, '').slice(-10);
          const hist = (chatStore[jid]?.messages || []).slice(-12).map((x) => ({
            sender: x.fromMe ? 'bharti' : 'user',
            text: x.text
          }));
          incomingMsgHandler({ jid, phone: senderPhone, name: m.pushName || senderPhone, text: txt, history: hist }).catch(() => { });
        }
      }
    });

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
        scheduleAuthBackup();
        refreshGroupsCache().catch(() => { });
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
          if (authBackupAdapter && typeof authBackupAdapter.clear === 'function') authBackupAdapter.clear().catch(() => { });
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
    if (authBackupAdapter && typeof authBackupAdapter.clear === 'function') authBackupAdapter.clear().catch(() => { });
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
  if (!builtIn.sock || builtIn.state !== 'connected') {
    return { ok: false, status: 503, err: 'WhatsApp कनेक्ट नहीं है — पहले OpenWA Tab में QR स्कैन करें' };
  }
  const jid = toWhatsAppJid(to);
  if (!jid) return { ok: false, status: 400, err: 'सही मोबाइल नंबर या Group/Community चुनें' };
  const msg = String(text || '').trim();
  if (!msg) return { ok: false, status: 400, err: 'संदेश लिखें' };
  return await runWithPacingSlot(async () => {
    try {
      const out = await builtIn.sock.sendMessage(jid, { text: msg });
      pacingState.sentToday++;
      pacingState.lastSentAt = Date.now();
      recordChatMessage({ jid, fromMe: true, text: msg, ts: Date.now(), msgId: out?.key?.id, senderName: 'BBCC WhatsApp' });
      return { ok: true, status: 200, data: { id: out?.key?.id || 'sent', to: jid } };
    } catch (e) {
      return { ok: false, status: 500, err: e.message || 'Message send failed' };
    }
  });
}

async function sendOpenWaImage({ to, imageBuffer, caption = '' }) {
  if (!builtIn.sock || builtIn.state !== 'connected') {
    return { ok: false, status: 503, err: 'WhatsApp कनेक्ट नहीं है — पहले OpenWA Tab में QR स्कैन करें' };
  }
  const jid = toWhatsAppJid(to);
  if (!jid) return { ok: false, status: 400, err: 'सही मोबाइल नंबर या Group चुनें' };
  if (!imageBuffer || !Buffer.isBuffer(imageBuffer)) return { ok: false, status: 400, err: 'Bill image invalid' };
  return await runWithPacingSlot(async () => {
    try {
      const out = await builtIn.sock.sendMessage(jid, { image: imageBuffer, caption: String(caption || '').slice(0, 1500) });
      pacingState.sentToday++;
      pacingState.lastSentAt = Date.now();
      recordChatMessage({ jid, fromMe: true, text: '🧾 [Bill Photo] ' + String(caption || '').slice(0, 160), ts: Date.now(), msgId: out?.key?.id, senderName: 'BBCC WhatsApp' });
      return { ok: true, status: 200, data: { id: out?.key?.id || 'sent', to: jid } };
    } catch (e) {
      return { ok: false, status: 500, err: e.message || 'Image send failed' };
    }
  });
}

async function sendOpenWaDocument({ to, buffer, fileName = 'Result_Sheet.pdf', mimetype = 'application/pdf', caption = '' }) {
  if (!builtIn.sock || builtIn.state !== 'connected') {
    return { ok: false, status: 503, err: 'WhatsApp कनेक्ट नहीं है — पहले OpenWA Tab में QR स्कैन करें' };
  }
  const jid = toWhatsAppJid(to);
  if (!jid) return { ok: false, status: 400, err: 'सही मोबाइल नंबर या Group चुनें' };
  if (!buffer || !Buffer.isBuffer(buffer)) return { ok: false, status: 400, err: 'Document buffer invalid' };
  return await runWithPacingSlot(async () => {
    try {
      const out = await builtIn.sock.sendMessage(jid, {
        document: buffer,
        mimetype,
        fileName: String(fileName || 'Result_Sheet.pdf'),
        caption: String(caption || '').slice(0, 1500)
      });
      pacingState.sentToday++;
      pacingState.lastSentAt = Date.now();
      recordChatMessage({ jid, fromMe: true, text: `📄 [${fileName}] ` + String(caption || '').slice(0, 150), ts: Date.now(), msgId: out?.key?.id, senderName: 'BBCC WhatsApp' });
      return { ok: true, status: 200, data: { id: out?.key?.id || 'sent', to: jid } };
    } catch (e) {
      return { ok: false, status: 500, err: e.message || 'Document send failed' };
    }
  });
}

module.exports = {
  getOpenWaConfig,
  getBuiltInStatus,
  startBuiltInWaSession,
  stopBuiltInWaSession,
  restoreAuthFromBackupIfNeeded,
  setAuthBackupAdapter,
  checkOpenWaHealth,
  sendOpenWaText,
  sendOpenWaImage,
  sendOpenWaDocument,
  getWaChatsAndGroups,
  getWaChatDetail,
  setIncomingMessageHandler
};
