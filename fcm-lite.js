/**
 * Zero-dependency Firebase Cloud Messaging (FCM HTTP v1) sender using Node built-in crypto & fetch.
 * Reads credentials from FIREBASE_SERVICE_ACCOUNT_JSON or (FIREBASE_PROJECT_ID + FIREBASE_CLIENT_EMAIL + FIREBASE_PRIVATE_KEY).
 */
const crypto = require('crypto');

const b64u = (v) => Buffer.from(v).toString('base64url');
let cachedToken = { accessToken: '', exp: 0, projectId: '' };

function getFirebaseCreds() {
  try {
    const rawJson = (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
    if (rawJson) {
      const parsed = JSON.parse(rawJson);
      if (parsed.project_id && parsed.client_email && parsed.private_key) {
        return {
          projectId: String(parsed.project_id).trim(),
          clientEmail: String(parsed.client_email).trim(),
          privateKey: String(parsed.private_key).replace(/\\n/g, '\n')
        };
      }
    }
  } catch (e) {}
  const projectId = (process.env.FIREBASE_PROJECT_ID || '').trim();
  const clientEmail = (process.env.FIREBASE_CLIENT_EMAIL || '').trim();
  const privateKey = (process.env.FIREBASE_PRIVATE_KEY || '').replace(/\\n/g, '\n').trim();
  if (projectId && clientEmail && privateKey) return { projectId, clientEmail, privateKey };
  return null;
}

function isFcmConfigured() {
  return Boolean(getFirebaseCreds());
}

async function getAccessToken(creds) {
  const now = Math.floor(Date.now() / 1000);
  if (cachedToken.accessToken && cachedToken.projectId === creds.projectId && cachedToken.exp > now + 60) {
    return cachedToken.accessToken;
  }
  const hdr = b64u(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const pay = b64u(JSON.stringify({
    iss: creds.clientEmail,
    scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600
  }));
  const input = `${hdr}.${pay}`;
  const sig = crypto.sign('RSA-SHA256', Buffer.from(input), creds.privateKey);
  const assertion = `${input}.${b64u(sig)}`;

  const ac = new AbortController();
  const tm = setTimeout(() => ac.abort(), 9000);
  try {
    const resp = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=${encodeURIComponent(assertion)}`,
      signal: ac.signal
    });
    const j = await resp.json().catch(() => ({}));
    if (!resp.ok || !j.access_token) throw new Error(j.error_description || 'FCM OAuth token error');
    cachedToken = {
      accessToken: j.access_token,
      exp: now + (Number(j.expires_in) || 3500),
      projectId: creds.projectId
    };
    return cachedToken.accessToken;
  } finally {
    clearTimeout(tm);
  }
}

function buildFcmMessage(token, payloadObj) {
  const title = String(payloadObj.title || 'BBCC SKILL HUB').slice(0, 120);
  const body = String(payloadObj.body || '').slice(0, 320);
  const url = String(payloadObj.url || '/#/dash').slice(0, 220);
  const tag = String(payloadObj.tag || 'bbcc-notification').slice(0, 60);
  const channelId = String(payloadObj.channelId || 'bbcc_high_alerts').slice(0, 60);

  return {
    message: {
      token,
      notification: { title, body },
      data: {
        title,
        body,
        url,
        channelId,
        icon: String(payloadObj.icon || '/icons/icon-192.png?v=2')
      },
      android: {
        priority: 'HIGH',
        ttl: '86400s',
        notification: {
          channel_id: channelId,
          sound: 'default',
          notification_priority: 'PRIORITY_MAX',
          default_vibrate_timings: true,
          tag,
          click_action: 'OPEN_BBCC_TARGET'
        }
      },
      apns: {
        headers: { 'apns-priority': '10' },
        payload: {
          aps: {
            alert: { title, body },
            sound: 'default',
            'content-available': 1
          }
        }
      },
      webpush: {
        headers: { Urgency: 'high', TTL: '86400' },
        fcm_options: { link: url }
      }
    }
  };
}

async function sendFcmMessage(token, payloadObj) {
  const creds = getFirebaseCreds();
  if (!creds) return { ok: false, status: 503, error: 'FCM not configured' };
  const accessToken = await getAccessToken(creds);
  const msg = buildFcmMessage(token, payloadObj);

  const ac = new AbortController();
  const tm = setTimeout(() => ac.abort(), 9000);
  try {
    const resp = await fetch(`https://fcm.googleapis.com/v1/projects/${encodeURIComponent(creds.projectId)}/messages:send`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + accessToken,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(msg),
      signal: ac.signal
    });
    const j = await resp.json().catch(() => ({}));
    const errCode = j?.error?.details?.[0]?.errorCode || j?.error?.status || '';
    const invalid = resp.status === 404 || errCode === 'UNREGISTERED' || errCode === 'INVALID_ARGUMENT';
    return { ok: resp.ok, status: resp.status, invalid, error: j?.error?.message || '' };
  } finally {
    clearTimeout(tm);
  }
}

module.exports = { isFcmConfigured, getFirebaseCreds, buildFcmMessage, sendFcmMessage };
