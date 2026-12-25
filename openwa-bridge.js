// Server-side OpenWA Bridge Helper (keeps OPENWA_API_KEY strictly on backend)
function cleanEnvUrl(v) {
  return String(v || '').trim().replace(/\/+$/, '');
}

function getOpenWaConfig() {
  const baseUrl = cleanEnvUrl(process.env.OPENWA_BASE_URL);
  const dashboardUrl = cleanEnvUrl(process.env.OPENWA_DASHBOARD_URL || baseUrl);
  const apiKey = String(process.env.OPENWA_API_KEY || '').trim();
  const sessionId = String(process.env.OPENWA_SESSION_ID || 'default').trim() || 'default';
  const configured = Boolean(baseUrl && /^https?:\/\//i.test(baseUrl));
  return { baseUrl, dashboardUrl, apiKey, sessionId, configured };
}

function getOpenWaAdminMeta() {
  const cfg = getOpenWaConfig();
  return {
    configured: cfg.configured,
    hasApiKey: Boolean(cfg.apiKey),
    sessionId: cfg.sessionId,
    dashboardUrl: cfg.dashboardUrl
  };
}

function toWhatsAppChatId(to) {
  const raw = String(to || '').trim();
  if (!raw) return '';
  if (raw.includes('@')) return raw;
  let d = raw.replace(/\D/g, '');
  if (d.length === 10) d = '91' + d;
  return d ? `${d}@c.us` : '';
}

async function openWaFetch(endpoint, opts = {}, timeoutMs = 10000) {
  const cfg = getOpenWaConfig();
  if (!cfg.configured) {
    return { ok: false, status: 503, data: null, err: 'OPENWA_BASE_URL is not configured' };
  }
  const ac = new AbortController();
  const tm = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const headers = Object.assign(
      { 'Content-Type': 'application/json', Accept: 'application/json' },
      cfg.apiKey ? { 'X-API-Key': cfg.apiKey } : {},
      opts.headers || {}
    );
    const resp = await fetch(`${cfg.baseUrl}${endpoint}`, {
      method: opts.method || 'GET',
      headers,
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      signal: ac.signal
    });
    const data = await resp.json().catch(() => null);
    return { ok: resp.ok, status: resp.status, data, err: resp.ok ? '' : ((data && (data.message || data.reason || data.error)) || `HTTP ${resp.status}`) };
  } catch (e) {
    return { ok: false, status: 0, data: null, err: e.name === 'AbortError' ? 'OpenWA request timeout' : (e.message || 'OpenWA unreachable') };
  } finally {
    clearTimeout(tm);
  }
}

async function checkOpenWaHealth() {
  const meta = getOpenWaAdminMeta();
  if (!meta.configured) return Object.assign({ ok: false, reachable: false, err: 'OPENWA_BASE_URL not configured' }, meta);
  const res = await openWaFetch('/api/health', { method: 'GET' }, 7000);
  return Object.assign({ ok: res.ok, reachable: res.ok, status: res.status, health: res.data, err: res.err }, meta);
}

async function sendOpenWaText({ to, text, sessionId = '' }) {
  const cfg = getOpenWaConfig();
  if (!cfg.configured || !cfg.apiKey) {
    return { ok: false, status: 503, err: 'OPENWA_BASE_URL or OPENWA_API_KEY is not configured' };
  }
  const chatId = toWhatsAppChatId(to);
  if (!chatId) return { ok: false, status: 400, err: 'Valid recipient phone or chatId required' };
  const msg = String(text || '').trim();
  if (!msg) return { ok: false, status: 400, err: 'Message text required' };
  const sid = encodeURIComponent(String(sessionId || cfg.sessionId).trim() || 'default');
  return await openWaFetch(`/api/sessions/${sid}/messages/send-text`, {
    method: 'POST',
    body: { chatId, text: msg }
  }, 12000);
}

module.exports = {
  getOpenWaConfig,
  getOpenWaAdminMeta,
  checkOpenWaHealth,
  sendOpenWaText
};
