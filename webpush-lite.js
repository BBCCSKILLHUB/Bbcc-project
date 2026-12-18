/**
 * Zero-dependency Web Push (VAPID ES256 + RFC 8291 aes128gcm) using built-in Node crypto & fetch.
 */
const crypto = require('crypto');

const b64u = (buf) => Buffer.from(buf).toString('base64url');
const unb64u = (s) => Buffer.from(String(s || ''), 'base64url');

function generateVapidKeys() {
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.generateKeys();
  return {
    publicKey: b64u(ecdh.getPublicKey()),
    privateKey: b64u(ecdh.getPrivateKey())
  };
}

function buildVapidJwt(audience, subject, pubB64u, privB64u) {
  const pubRaw = unb64u(pubB64u);
  const privRaw = unb64u(privB64u);
  if (pubRaw.length !== 65 || privRaw.length !== 32) throw new Error('Invalid VAPID keys');
  const x = b64u(pubRaw.subarray(1, 33));
  const y = b64u(pubRaw.subarray(33, 65));
  const d = b64u(privRaw);
  const keyObj = crypto.createPrivateKey({ key: { kty: 'EC', crv: 'P-256', x, y, d }, format: 'jwk' });

  const hdr = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const pay = b64u(JSON.stringify({
    aud: audience,
    exp: Math.floor(Date.now() / 1000) + 12 * 3600,
    sub: subject
  }));
  const input = `${hdr}.${pay}`;
  const sig = crypto.sign('sha256', Buffer.from(input), { key: keyObj, dsaEncoding: 'ieee-p1363' });
  return `${input}.${b64u(sig)}`;
}

function encryptAes128Gcm(payloadBuf, p256dhB64u, authB64u) {
  const uaPub = unb64u(p256dhB64u);
  const authSecret = unb64u(authB64u);
  if (uaPub.length !== 65 || authSecret.length < 16) throw new Error('Invalid subscription keys');

  const asEcdh = crypto.createECDH('prime256v1');
  asEcdh.generateKeys();
  const asPub = asEcdh.getPublicKey();
  const shared = asEcdh.computeSecret(uaPub);

  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0', 'utf8'), uaPub, asPub]);
  const ikm = Buffer.from(crypto.hkdfSync('sha256', shared, authSecret, keyInfo, 32));

  const salt = crypto.randomBytes(16);
  const cek = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0', 'utf8'), 16));
  const nonce = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0', 'utf8'), 12));

  const record = Buffer.concat([payloadBuf, Buffer.from([0x02])]);
  const cipher = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const enc = Buffer.concat([cipher.update(record), cipher.final(), cipher.getAuthTag()]);

  const rs = Buffer.alloc(4);
  rs.writeUInt32BE(4096, 0);
  const header = Buffer.concat([salt, rs, Buffer.from([asPub.length]), asPub]);
  return Buffer.concat([header, enc]);
}

async function sendWebPush(sub, payloadObj, vapid) {
  const u = new URL(sub.endpoint);
  const audience = `${u.protocol}//${u.host}`;
  const jwt = buildVapidJwt(audience, vapid.subject || 'mailto:balbharticoching.center@gmail.com', vapid.publicKey, vapid.privateKey);
  const body = encryptAes128Gcm(Buffer.from(JSON.stringify(payloadObj), 'utf8'), sub.keys.p256dh, sub.keys.auth);

  const ac = new AbortController();
  const tm = setTimeout(() => ac.abort(), 9000);
  try {
    const resp = await fetch(sub.endpoint, {
      method: 'POST',
      headers: {
        TTL: '86400',
        Urgency: 'high',
        'Content-Encoding': 'aes128gcm',
        'Content-Type': 'application/octet-stream',
        Authorization: `vapid t=${jwt}, k=${vapid.publicKey}`,
        'Content-Length': String(body.length)
      },
      body,
      signal: ac.signal
    });
    return { ok: resp.ok, status: resp.status };
  } finally {
    clearTimeout(tm);
  }
}

module.exports = { generateVapidKeys, sendWebPush, buildVapidJwt, encryptAes128Gcm };
