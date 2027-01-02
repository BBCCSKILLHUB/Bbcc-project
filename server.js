/**
 * BBCC SKILL HUB — Coaching Management System
 * Roles: admin (full control + site settings), director (granular feature access controlled by Admin),
 *        teacher (view students, library/series, grant access), student (register, enquiry, unlock/read library & series)
 * Storage: MongoDB when MONGO_URI is set, otherwise local JSON file (data/db.json).
 */
require('dotenv').config();
const express = require('express');
const helmet = require('helmet');
const { rateLimit } = require('express-rate-limit');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const bharti = require('./bharti-engine');
const openwa = require('./openwa-bridge');
const billGen = require('./bill-generator');
const resultPdf = require('./result-pdf');
const waAdminBot = require('./wa-admin-bot');
const webpush = require('./webpush-lite');
const fcm = require('./fcm-lite');

const PORT = process.env.PORT || 5000;
let JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
    JWT_SECRET = crypto.randomBytes(32).toString('hex');
    console.warn('[warn] JWT_SECRET not set — logins will reset on every restart. Set it in your host settings.');
}
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || process.env.GOOGLE_OAUTH_CLIENT_ID || '';
const DEFAULT_HELPLINE = '9971095964';
const BREVO_KEY = () => (process.env.EMAIL_API_KEY || process.env.BREVO_API_KEY || '').trim().replace(/[\r\n\t'"`]/g, '');
const SENDER_EMAIL = (process.env.EMAIL_USER || 'balbharticoching.center@gmail.com').trim();
const parseEmailList = (v) => String(v || '').split(',').map((s) => s.trim().toLowerCase()).filter((s) => /^\S+@\S+\.\S+$/.test(s));
const ADMIN_EMAILS = (() => {
    const list = parseEmailList(process.env.ADMIN_EMAIL);
    if (!list.length) list.push('sky140052@gmail.com');
    return list;
})();
const TEACHER_EMAILS = parseEmailList(process.env.TEACHER_EMAILS);
const DIRECTOR_EMAILS = parseEmailList(process.env.DIRECTOR_EMAILS || process.env.DEVELOPER_EMAILS);
const ADMIN_ALERT_EMAIL = ADMIN_EMAILS[0];
const CHAT_TTL_MS = 24 * 60 * 60 * 1000;

const DIRECTOR_PERM_KEYS = [
    'students_view',
    'students_manage',
    'library_manage',
    'access_grant',
    'enquiries',
    'complaints',
    'bharti_chat',
    'teachers_manage',
    'payments_view',
    'settings_site',
    'database_manage',
    'push_send'
];

function defaultDirectorPerms() {
    return {
        students_view: true,
        students_manage: true,
        library_manage: true,
        access_grant: true,
        enquiries: true,
        complaints: true,
        bharti_chat: true,
        push_send: true,
        teachers_manage: false,
        payments_view: false,
        settings_site: false,
        database_manage: false
    };
}

function normalizeDirectorPerms(raw) {
    const base = defaultDirectorPerms();
    if (!raw || typeof raw !== 'object') return base;
    for (const k of DIRECTOR_PERM_KEYS) {
        if (raw[k] !== undefined) base[k] = Boolean(raw[k]);
    }
    return base;
}

function normalizeRole(r) {
    return r === 'developer' ? 'director' : r;
}

function hasPerm(user, perm) {
    if (!user) return false;
    const role = normalizeRole(user.role);
    if (role === 'admin') return true;
    if (role !== 'director') return false;
    return normalizeDirectorPerms(user.permissions)[perm] === true;
}

function normCourseKey(c) {
    return String(c || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function coursesMatch(a, b) {
    const ka = normCourseKey(a);
    const kb = normCourseKey(b);
    if (!ka || !kb) return false;
    if (ka === kb) return true;
    if (ka.length >= 4 && kb.length >= 4 && (ka.includes(kb) || kb.includes(ka))) return true;
    return false;
}

function normalizeDirectorCourseScope(body = {}, existing = null) {
    const rawScope = body.courseScope !== undefined ? String(body.courseScope) : (existing && existing.courseScope ? String(existing.courseScope) : 'all');
    const rawArr = Array.isArray(body.assignedCourses)
        ? body.assignedCourses
        : (typeof body.assignedCourses === 'string' && body.assignedCourses.trim()
            ? body.assignedCourses.split(',').map((x) => x.trim()).filter(Boolean)
            : (existing && Array.isArray(existing.assignedCourses) ? existing.assignedCourses : []));
    const assignedCourses = [...new Set(rawArr.map((x) => str(String(x || ''), 120)).filter((x) => x && normCourseKey(x) !== 'all'))];
    const courseScope = (rawScope === 'selected' && assignedCourses.length > 0) ? 'selected' : 'all';
    return { courseScope, assignedCourses: courseScope === 'selected' ? assignedCourses : [] };
}

function userHasCourseAccess(user, targetCourse) {
    if (!user) return false;
    const role = normalizeRole(user.role);
    if (role !== 'director') return true;
    if (user.courseScope !== 'selected') return true;
    const list = Array.isArray(user.assignedCourses) ? user.assignedCourses : [];
    if (!list.length) return true;
    if (!targetCourse) return false;
    return list.some((c) => coursesMatch(c, targetCourse));
}

function studentMatchesCourseForLib(user, item, isUnlocked, enforceFreeClassScope = false) {
    if (!user || normalizeRole(user.role) !== 'student') return true;
    const price = Math.max(0, Number(item && item.price) || 0);
    if (isUnlocked) return true; // Already unlocked/purchased content stays visible
    const tc = str(item && (item.targetCourse || item.course || ''), 120);
    if (!tc || normCourseKey(tc) === 'all' || normCourseKey(tc) === 'all classes') return true;
    if (!enforceFreeClassScope && price <= 0) return true; // Free E-Books stay visible to all students
    return coursesMatch(tc, user.course || '');
}

function envRoleForEmail(email) {
    const em = String(email || '').trim().toLowerCase();
    if (!em) return '';
    if (ADMIN_EMAILS.includes(em)) return 'admin';
    if (DIRECTOR_EMAILS.includes(em)) return 'director';
    if (TEACHER_EMAILS.includes(em)) return 'teacher';
    return '';
}

// ---------------------------------------------------------------- realtime SSE sync & storage
const sseClients = new Set();
const ssePeers = new Map();
const SSE_BROADCAST_COLS = new Set(['library', 'series', 'settings', 'useful_links', 'mcq_test', 'mcq_tests', 'live_class', 'live_sig', 'app_update', 'push_alert', 'bharti_live_req', 'bharti_chats', 'complaints', 'enquiries', 'payments', 'users']);
function emitToUser(userId, obj) {
    let delivered = 0;
    const target = String(userId || '');
    if (!target) return 0;
    const line = `data: ${JSON.stringify(obj)}\n\n`;
    for (const entry of ssePeers.values()) {
        if (entry && entry.userId === target && entry.res) {
            try { entry.res.write(line); delivered++; } catch (e) { }
        }
    }
    return delivered;
}
function isUserOnline(userId) {
    const target = String(userId || '');
    for (const entry of ssePeers.values()) {
        if (entry && entry.userId === target && entry.res) return true;
    }
    return false;
}
function emitDbChange(colName, extra = null) {
    if (colName === 'users' || colName === 'library' || colName === 'series' || colName === 'settings') {
        __cfgCache.exp = 0;
    }
    if (!SSE_BROADCAST_COLS.has(colName)) return;
    if (!sseClients.size) return;
    const payload = `data: ${JSON.stringify(Object.assign({ col: colName, ts: Date.now() }, extra || {}))}\n\n`;
    for (const res of sseClients) {
        try { res.write(payload); } catch (e) { sseClients.delete(res); }
    }
}
function emitToPeer(peerId, obj) {
    const entry = ssePeers.get(String(peerId || ''));
    const res = entry && entry.res;
    if (!res) return false;
    try { res.write(`data: ${JSON.stringify(obj)}\n\n`); return true; }
    catch (e) { ssePeers.delete(String(peerId || '')); return false; }
}
let liveClass = null;
const liveViewers = new Map();

const FILE = path.join(__dirname, 'data', 'db.json');
const APP_VERSION = 'v42';
const COLS = ['users', 'library', 'series', 'files', 'enquiries', 'complaints', 'otps', 'settings', 'payments', 'bharti_chats', 'bharti_memory', 'push_subs', 'fcm_tokens', 'mcq_tests', 'mcq_results', 'offline_marks', 'app_installs', 'app_notifications', 'useful_links', 'wa_messages', 'wa_campaigns', 'wa_student_records', 'wa_class_schedules', 'referrals'];
let mem = { users: [], library: [], series: [], files: [], enquiries: [], complaints: [], otps: [], settings: [], payments: [], bharti_chats: [], bharti_memory: [], push_subs: [], fcm_tokens: [], mcq_tests: [], mcq_results: [], offline_marks: [], app_installs: [], app_notifications: [], useful_links: [], wa_messages: [], wa_campaigns: [], wa_student_records: [], wa_class_schedules: [], referrals: [] };
let __cfgCache = { data: null, exp: 0 };
let mongo = null;
let saveTimer = null;

let lastPurgeAt = 0;
async function purgeExpiredChats(force = false) {
    if (!force && Date.now() - lastPurgeAt < 60000) return;
    lastPurgeAt = Date.now();
    const cutoff = Date.now() - CHAT_TTL_MS;
    let changed = false;
    try {
        const all = await (mongo ? col('bharti_chats').find({}, NOID).toArray() : Promise.resolve((mem.bharti_chats || []).slice()));
        const keep = [];
        for (const t of all) {
            const tTime = new Date(t.updatedAt || t.createdAt || 0).getTime();
            if (!tTime || tTime < cutoff) {
                if (mongo) await col('bharti_chats').deleteOne({ id: t.id }).catch(() => { });
                changed = true;
                continue;
            }
            const msgs = Array.isArray(t.messages) ? t.messages : [];
            const freshMsgs = msgs.filter((m) => {
                const mt = new Date(m.createdAt || t.updatedAt || t.createdAt || 0).getTime();
                return !mt || mt >= cutoff;
            });
            if (freshMsgs.length !== msgs.length) {
                t.messages = freshMsgs;
                changed = true;
                if (mongo) await col('bharti_chats').updateOne({ id: t.id }, { $set: { messages: freshMsgs } }).catch(() => { });
            }
            keep.push(t);
        }
        if (!mongo && changed) {
            mem.bharti_chats = keep;
            persist();
        }
        if (changed) emitDbChange('bharti_chats');
    } catch (e) { /* ignore cleanup error */ }
}

async function initDb() {
    const uri = process.env.MONGO_URI || process.env.MONGODB_URI;
    if (uri) {
        const mongoose = require('mongoose');
        await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 });
        mongo = mongoose.connection.db;
        console.log('[db] MongoDB connected');
        try { await col('bharti_chats').createIndex({ expireAt: 1 }, { expireAfterSeconds: 0 }); } catch (e) { }
        try { await col('users').updateMany({ role: 'developer' }, { $set: { role: 'director', permissions: defaultDirectorPerms() } }); } catch (e) { }
        await purgeExpiredChats();
        return;
    }
    try { mem = Object.assign(mem, JSON.parse(fs.readFileSync(FILE, 'utf8'))); } catch (e) { /* first run */ }
    let migrated = false;
    (mem.users || []).forEach((u) => {
        if (u.role === 'developer') { u.role = 'director'; u.permissions = normalizeDirectorPerms(u.permissions); migrated = true; }
    });
    if (migrated) persist();
    await purgeExpiredChats();
    console.warn('[db] MONGO_URI not set — using local file storage (data is lost on hosts with temporary disks).');
}
function persist() {
    if (mongo) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
        fs.mkdirSync(path.dirname(FILE), { recursive: true });
        const tmp = FILE + '.tmp';
        fs.writeFileSync(tmp, JSON.stringify(mem));
        fs.renameSync(tmp, FILE);
    }, 150);
}
const col = (n) => mongo.collection('cms_' + n);
const NOID = { projection: { _id: 0 } };
const db = {
    async all(n) { return mongo ? col(n).find({}, NOID).toArray() : (mem[n] || []).slice(); },
    async findOne(n, q) {
        if (mongo) return col(n).findOne(q, NOID);
        return (mem[n] || []).find((d) => Object.keys(q).every((k) => d[k] === q[k])) || null;
    },
    get(n, id) { return this.findOne(n, { id }); },
    async insert(n, doc) {
        if (mongo) await col(n).insertOne(Object.assign({}, doc));
        else { if (!mem[n]) mem[n] = []; mem[n].push(doc); persist(); }
        emitDbChange(n);
        return doc;
    },
    async update(n, id, patch) {
        if (mongo) await col(n).updateOne({ id }, { $set: patch }, { upsert: n === 'settings' });
        else {
            if (!mem[n]) mem[n] = [];
            const d = mem[n].find((x) => x.id === id);
            if (d) Object.assign(d, patch);
            else if (n === 'settings') mem[n].push(Object.assign({ id }, patch));
            persist();
        }
        emitDbChange(n);
    },
    async remove(n, id) {
        if (mongo) await col(n).deleteOne({ id });
        else { mem[n] = (mem[n] || []).filter((x) => x.id !== id); persist(); }
        emitDbChange(n);
    }
};

// ---------------------------------------------------------------- default site settings
function defaultSiteSettings() {
    return {
        id: 'site',
        boardTitle: 'BBCC SKILL HUB',
        boardSubTitle: 'Bal Bharti Coaching Center',
        noticeText: '📢 Admissions Open 2026-27 • Bal Bharti Coaching Center (PTCC+BBCC), Chakdah Chowk, Madhubani • Online Help: BHARTI Chat',
        logoUrl: '/logo.png',
        bhartiCustomPrompt: '',
        statStudentsOverride: '',
        statTeachersOverride: '',
        statLibraryOverride: '',
        slides: [
            {
                id: 'sl_1',
                badge: '🏛️ PTCC + BBCC • Chakdah Chowk, Madhubani',
                title: 'Bal Bharti Coaching Center — बेहतर शिक्षा, उज्ज्वल भविष्य',
                desc: 'CBSE & BSEB (Class 1st से 12th), 10th/12th Board क्रैश कोर्स महासंग्राम बैच, साप्ताहिक टेस्ट सीरीज़ और डिजिटल नोट्स के लिए मधुबनी का विश्वसनीय संस्थान।',
                ctaText: '🎓 नया Student Admission',
                personName: 'श्री संतोष कुमार (Santosh Sir)',
                personRole: 'Director & Founder • BBCC Skill Hub',
                imageUrl: '/santosh_sir.jpeg'
            },
            {
                id: 'sl_2',
                badge: '🔥 नामांकन प्रारंभ • 2026-27',
                title: '10th & 12th Board Special + Crash Course Batch',
                desc: 'सभी विषयों के अनुभवी शिक्षकों द्वारा कॉन्सेप्ट क्लियरेंस, 3000+ ऑब्जेक्टिव व सब्जेक्टिव प्रश्न बैंक और कमजोर छात्रों के लिए विशेष एक्स्ट्रा क्लास की व्यवस्था।',
                ctaText: '📞 सीट बुक करें',
                personName: '',
                personRole: '',
                imageUrl: '/data/banners/bbcc_special_offer_banner.svg'
            },
            {
                id: 'sl_3',
                badge: '📚 Smart Classroom & Digital E-Library',
                title: 'आधुनिक पढ़ाई के साथ कंप्यूटर व स्किल ट्रेनिंग (ADCA / DCA)',
                desc: 'बोर्ड परीक्षा की तैयारी के साथ-साथ प्रैक्टिकल कंप्यूटर लैब, प्रिंटेड स्टडी मटेरियल, E-Library नोट्स और मोबाइल ऐप सपोर्ट — सब एक ही छत के नीचे।',
                ctaText: '📲 BBCC ऐप इंस्टॉल करें',
                personName: '',
                personRole: '',
                imageUrl: '/data/banners/ar_storefront_master.jpg'
            }
        ],
        courses: [
            { id: 'c_1', title: '📚 BSEB & CBSE Foundation (Class 1st to 10th)', desc: 'गणित, विज्ञान, सामाजिक विज्ञान, हिंदी व अंग्रेजी की मजबूत नींव। हर सप्ताह टेस्ट और कमजोर छात्रों पर विशेष ध्यान।' },
            { id: 'c_2', title: '🔬 11th & 12th Board Special (Science, Arts & Commerce)', desc: 'भौतिकी, रसायन, जीवविज्ञान, गणित और वाणिज्य की संपूर्ण तैयारी, बोर्ड मॉडल पेपर व प्रश्न बैंक हल सहित।' },
            { id: 'c_3', title: '🚀 क्रैश कोर्स महासंग्राम बैच', desc: 'बोर्ड परीक्षा में कम समय में अधिकतम अंक प्राप्त करने के लिए तेज़ रिवीजन, 3000+ महत्वपूर्ण प्रश्न और हैंडरिटन नोट्स।' },
            { id: 'c_4', title: '💻 कंप्यूटर कोर्स (DCA / ADCA) व Digital E-Library', desc: 'ऑफिशियल E-Library में PDF नोट्स व ऑनलाइन सामग्री की सुविधा तथा प्रैक्टिकल कंप्यूटर प्रशिक्षण।' }
        ],
        founder: {
            badge: '🏛️ Founder & Director Desk',
            name: 'श्री संतोष कुमार (Santosh Sir)',
            designation: 'Founder & Managing Director • Bal Bharti Coaching Center (PTCC+BBCC), Chakdah Chowk, Madhubani',
            address: 'Chakdah Chowk, DNY College Road, Madhubani (Bihar)',
            message: 'हमारा लक्ष्य हर गांव और शहर के विद्यार्थी तक गुणवत्तापूर्ण शिक्षा, सही मार्गदर्शन और आधुनिक डिजिटल अध्ययन सामग्री पहुंचाना है। मेहनत और अनुशासन से ही विद्यार्थी सफलता के शिखर पर पहुँचते हैं।',
            photoUrl: '/santosh_sir.jpeg'
        },
        deskTitle: '🏛️ Founder, Director & Admin Desk — bbcc skill hub.com',
        deskSubTitle: 'संस्थान के Director एवं Admin के नेतृत्व व मार्गदर्शन में डिजिटल शिक्षा',
        directors: []
    };
}

async function getSiteSettings() {
    const def = defaultSiteSettings();
    const saved = await db.get('settings', 'site');
    if (!saved) return def;
    return {
        ...def,
        ...saved,
        founder: { ...def.founder, ...(saved.founder || {}) },
        slides: Array.isArray(saved.slides) && saved.slides.length ? saved.slides : def.slides,
        courses: Array.isArray(saved.courses) ? saved.courses : def.courses,
        directors: Array.isArray(saved.directors) ? saved.directors : []
    };
}

function publicSiteView(s, includePrivate = false) {
    const out = {
        boardTitle: s.boardTitle,
        boardSubTitle: s.boardSubTitle,
        noticeText: s.noticeText,
        logoUrl: s.logoUrl,
        statStudentsOverride: s.statStudentsOverride || '',
        statTeachersOverride: s.statTeachersOverride || '',
        statLibraryOverride: s.statLibraryOverride || '',
        slides: s.slides,
        courses: s.courses,
        founder: s.founder,
        deskTitle: s.deskTitle,
        deskSubTitle: s.deskSubTitle,
        directors: s.directors
    };
    if (includePrivate) out.bhartiCustomPrompt = s.bhartiCustomPrompt || '';
    return out;
}

async function getVapidCreds() {
    const pubEnv = (process.env.VAPID_PUBLIC_KEY || '').trim();
    const privEnv = (process.env.VAPID_PRIVATE_KEY || '').trim();
    if (pubEnv && privEnv) return { publicKey: pubEnv, privateKey: privEnv, subject: 'mailto:' + SENDER_EMAIL };
    let saved = await db.get('settings', 'vapid');
    if (!saved || !saved.publicKey || !saved.privateKey) {
        const gen = webpush.generateVapidKeys();
        saved = { id: 'vapid', publicKey: gen.publicKey, privateKey: gen.privateKey };
        await db.update('settings', 'vapid', saved);
    }
    return { publicKey: saved.publicKey, privateKey: saved.privateKey, subject: 'mailto:' + SENDER_EMAIL };
}

async function dispatchPushToSubs(subsFilterFn, pushPayload) {
    const [subs, fcmList, vapid] = await Promise.all([db.all('push_subs'), db.all('fcm_tokens'), getVapidCreds()]);
    const webTargets = subs.filter((s) => s && s.endpoint && s.keys && subsFilterFn(s));
    const fcmTargets = fcm.isFcmConfigured()
        ? fcmList.filter((t) => t && t.token && subsFilterFn(t))
        : [];
    let sent = 0;

    await Promise.all([
        ...webTargets.map(async (sub) => {
            try {
                const r = await webpush.sendWebPush(sub, pushPayload, vapid);
                if (r && r.ok) sent++;
                else if (r && (r.status === 404 || r.status === 410)) await db.remove('push_subs', sub.id).catch(() => { });
            } catch (e) { }
        }),
        ...fcmTargets.map(async (rec) => {
            try {
                const r = await fcm.sendFcmMessage(rec.token, pushPayload);
                if (r && r.ok) sent++;
                else if (r && r.invalid) await db.remove('fcm_tokens', rec.id).catch(() => { });
            } catch (e) { }
        })
    ]);
    return { sent, totalTargeted: webTargets.length + fcmTargets.length };
}

async function notifyAllStudentsNewContent({ title, subject, kindLabel, byName }) {
    try {
        const users = await db.all('users');
        const pushPayload = {
            title: `📚 नया ${kindLabel} — BBCC SKILL HUB`,
            body: `${title}${subject ? ' (' + subject + ')' : ''} • ${byName || 'Teacher/Admin'} द्वारा अपलोड किया गया`,
            icon: '/icons/icon-192.png?v=3',
            badge: '/icons/icon-192.png?v=3',
            url: '/#/library'
        };
        await dispatchPushToSubs((s) => s.role === 'student' || s.role === 'guest' || !s.userId, pushPayload);
        const stuEmails = Array.from(new Set(
            users.filter((u) => normalizeRole(u.role) === 'student' && u.status !== 'inactive' && u.email)
                .map((u) => String(u.email).trim().toLowerCase())
        ));
        if (BREVO_KEY() && stuEmails.length) {
            const html = `<div style="font-family:system-ui,sans-serif;max-width:520px;margin:auto;padding:20px;background:#0b1220;color:#f8fafc;border-radius:14px;border:1px solid #f5c542">
                <h2 style="color:#f5c542;margin-top:0">📚 नया ${escHtml(kindLabel)} उपलब्ध है!</h2>
                <p><b>नाम:</b> ${escHtml(title)}</p>
                ${subject ? `<p><b>विषय:</b> ${escHtml(subject)}</p>` : ''}
                <p><b>अपलोड किया:</b> ${escHtml(byName || 'BBCC Faculty')}</p>
                <p style="color:#94a3b8;font-size:13px">अभी BBCC Skill Hub ऐप या पोर्टल खोलकर E-Library में पढ़ें!</p>
            </div>`;
            const subj = `📚 New ${kindLabel}: ${title} — BBCC SKILL HUB`;
            for (const em of stuEmails) {
                sendBrevoEmail({ to: em, subject: subj, html }).catch(() => { });
            }
        }
    } catch (e) { /* ignore notification dispatch errors */ }
}

// ---------------------------------------------------------------- helpers
const escHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const str = (v, m = 200) => (typeof v === 'string' ? v.trim().slice(0, m) : '');
const digits = (v) => String(v || '').replace(/\D/g, '').slice(-10);
const uid = () => crypto.randomBytes(8).toString('hex');
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch((e) => {
    console.error(e);
    res.status(500).json({ message: 'Server error, please try again' });
});
const bad = (res, message, code = 400) => res.status(code).json({ message });
const pub = (u) => {
    const role = normalizeRole(u.role);
    return {
        id: u.id, role, name: u.name, username: u.username || '', roll: u.roll || '',
        fatherName: u.fatherName || '', phone: u.phone || '', email: u.email || '',
        course: u.course || '', sessionYear: u.sessionYear || '', address: u.address || '', status: u.status || 'active',
        admissionDate: u.admissionDate || String(u.createdAt || '').slice(0, 10),
        photoUrl: u.photoUrl || '',
        specialNotice: u.specialNotice || '',
        autoNotices: Array.isArray(u.autoNotices) ? u.autoNotices : [],
        offlineDueFee: Math.max(0, Number(u.offlineDueFee) || 0),
        offlineDueNote: u.offlineDueNote || '',
        unlockedLibrary: Array.isArray(u.unlockedLibrary) ? u.unlockedLibrary : [],
        unlockedSeries: Array.isArray(u.unlockedSeries) ? u.unlockedSeries : [],
        bbccCoins: Math.max(0, Math.round(Number(u.bbccCoins) || 0)),
        referralCode: u.referralCode || '',
        referredBy: u.referredBy || '',
        ...(role === 'teacher' ? { canViewStudentContacts: Boolean(u.canViewStudentContacts), canSendPush: u.canSendPush !== false } : {}),
        ...(role === 'director' ? {
            permissions: normalizeDirectorPerms(u.permissions),
            courseScope: u.courseScope === 'selected' && Array.isArray(u.assignedCourses) && u.assignedCourses.length ? 'selected' : 'all',
            assignedCourses: Array.isArray(u.assignedCourses) ? u.assignedCourses : []
        } : {}),
        createdAt: u.createdAt
    };
};
const sign = (u) => jwt.sign({ id: u.id }, JWT_SECRET, { expiresIn: '60d' });
const hash = (pw) => bcrypt.hash(String(pw).slice(0, 200), 10);
const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

async function getClassFeesDoc() {
    const doc = await db.get('settings', 'class_fees').catch(() => null);
    return (doc && Array.isArray(doc.rules)) ? doc : { id: 'class_fees', rules: [] };
}

function findMatchingClassFeeRule(rules, sessionYear, course) {
    const cr = String(course || '').trim().toLowerCase();
    if (!cr || !Array.isArray(rules) || !rules.length) return null;
    const sy = String(sessionYear || '').trim().toLowerCase();
    if (sy) {
        const exact = rules.find((r) => String(r.course || '').trim().toLowerCase() === cr && String(r.sessionYear || '').trim().toLowerCase() === sy);
        if (exact) return exact;
    }
    return rules.find((r) => String(r.course || '').trim().toLowerCase() === cr && !String(r.sessionYear || '').trim())
        || rules.find((r) => String(r.course || '').trim().toLowerCase() === cr)
        || null;
}

function computeMonthsElapsed(admissionDateStr, todayIstStr) {
    const adm = String(admissionDateStr || '').trim().slice(0, 10);
    const tod = String(todayIstStr || getIstNowParts().date).trim().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(adm) || !/^\d{4}-\d{2}-\d{2}$/.test(tod)) return 1;
    if (tod < adm) return 0;
    const [ay, am, ad] = adm.split('-').map(Number);
    const [ty, tm, td] = tod.split('-').map(Number);
    const months = (ty - ay) * 12 + (tm - am) + (td >= ad ? 1 : 0);
    return Math.max(1, months);
}

function computeStudentFeeSummary(u, rules, userPayments, istTodayStr = null) {
    const todayStr = istTodayStr || getIstNowParts().date;
    const admDate = String(u.admissionDate || (u.createdAt ? String(u.createdAt).slice(0, 10) : '') || todayStr).slice(0, 10);
    const rule = findMatchingClassFeeRule(rules, u.sessionYear, u.course);
    const pays = Array.isArray(userPayments) ? userPayments : [];
    const feePaidFromTx = pays
        .filter((p) => p.userId === u.id && p.status === 'paid' && ['due_fee', 'monthly_fee', 'manual_fee'].includes(p.kind))
        .reduce((acc, p) => acc + Math.max(0, Math.round(Number(p.amount) || 0)), 0);
    const legacyDue = Math.max(0, Math.round(Number(u.offlineDueFee) || 0));
    if (rule && Number(rule.monthlyFee) > 0) {
        const monthlyFee = Math.round(Number(rule.monthlyFee));
        const monthsElapsed = computeMonthsElapsed(admDate, todayStr);
        const totalAccrued = monthsElapsed * monthlyFee;
        const calculatedDue = Math.max(0, totalAccrued - feePaidFromTx);
        const effectiveDue = Math.max(calculatedDue, legacyDue);
        return {
            hasRule: true,
            ruleId: rule.id,
            monthlyFee,
            monthsElapsed,
            totalAccrued,
            totalPaid: feePaidFromTx,
            calculatedDue,
            effectiveDue,
            admissionDate: admDate,
            sessionYear: u.sessionYear || rule.sessionYear || '',
            course: u.course || ''
        };
    }
    return {
        hasRule: false,
        monthlyFee: 0,
        monthsElapsed: 0,
        totalAccrued: 0,
        totalPaid: feePaidFromTx,
        calculatedDue: legacyDue,
        effectiveDue: legacyDue,
        admissionDate: admDate,
        sessionYear: u.sessionYear || '',
        course: u.course || ''
    };
}

const PUBLIC_IMG_MIME = { 'image/png': 1, 'image/jpeg': 1, 'image/webp': 1 };
const MIME_OK = {
    'application/pdf': 1, 'image/png': 1, 'image/jpeg': 1, 'image/webp': 1, 'text/plain': 1,
    'application/msword': 1, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 1,
    'application/vnd.ms-powerpoint': 1, 'application/vnd.openxmlformats-officedocument.presentationml.presentation': 1,
    'application/vnd.ms-excel': 1, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 1
};
const MAX_FILE = 7 * 1024 * 1024;

async function saveImageAsset(val, fallbackUrl) {
    if (typeof val !== 'string') return fallbackUrl || '';
    const v = val.trim();
    if (!v) return fallbackUrl || '';
    const m = /^data:(image\/(?:png|jpeg|jpg|webp|svg\+xml));base64,([A-Za-z0-9+/=]+)$/i.exec(v);
    if (m) {
        const mime = m[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : m[1].toLowerCase();
        if (!PUBLIC_IMG_MIME[mime]) return fallbackUrl || '';
        const buf = Buffer.from(m[2], 'base64');
        if (!buf.length || buf.length > 3 * 1024 * 1024) return fallbackUrl || '';
        const fid = 'img_' + uid();
        await db.insert('files', { id: fid, name: fid, mime, size: buf.length, isPublicAsset: true, data: buf.toString('base64') });
        return '/api/media/' + fid;
    }
    if (v.startsWith('/') || /^https?:\/\//i.test(v)) return v.slice(0, 500);
    return fallbackUrl || '';
}

function normDownloadPerms(body, fallback = null) {
    const allowedRoles = ['admin', 'director', 'teacher', 'student'];
    let downloadRoles = null;
    if (Array.isArray(body.downloadRoles)) {
        downloadRoles = Array.from(new Set(body.downloadRoles.map((r) => normalizeRole(r)).filter((r) => allowedRoles.includes(r))));
        if (!downloadRoles.includes('admin')) downloadRoles.unshift('admin');
    } else if (fallback && Array.isArray(fallback.downloadRoles)) {
        downloadRoles = fallback.downloadRoles.slice();
    } else {
        downloadRoles = ['admin', 'director', 'teacher'];
    }
    let downloadUsers = [];
    if (Array.isArray(body.downloadUsers)) {
        downloadUsers = Array.from(new Set(body.downloadUsers.map((x) => str(x, 60)).filter(Boolean)));
    } else if (typeof body.downloadUsers === 'string') {
        downloadUsers = Array.from(new Set(body.downloadUsers.split(/[,\s]+/).map((x) => str(x, 60)).filter(Boolean)));
    } else if (fallback && Array.isArray(fallback.downloadUsers)) {
        downloadUsers = fallback.downloadUsers.slice();
    }
    return { downloadRoles, downloadUsers };
}

function canUserDownload(user, doc, subDay = null) {
    if (!user) return false;
    const role = normalizeRole(user.role);
    if (role === 'admin') return true;
    const src = (subDay && Array.isArray(subDay.downloadRoles)) ? subDay : doc;
    const roles = (src && Array.isArray(src.downloadRoles)) ? src.downloadRoles : ['admin', 'director', 'teacher'];
    const users = (src && Array.isArray(src.downloadUsers)) ? src.downloadUsers : [];
    const uidMatch = users.includes(user.id) || (user.roll && users.includes(String(user.roll)));
    if (uidMatch) return true;
    return roles.includes(role);
}

function hasContentAccess(user, kind, doc) {
    if (!doc) return false;
    if (!user) return false;
    const role = normalizeRole(user.role);
    if (role === 'admin' || role === 'teacher' || role === 'director') return true;
    const price = Math.max(0, Number(doc.price) || 0);
    if (price === 0) return true;
    if (kind === 'library') return Array.isArray(user.unlockedLibrary) && user.unlockedLibrary.includes(doc.id);
    if (kind === 'series') return Array.isArray(user.unlockedSeries) && user.unlockedSeries.includes(doc.id);
    return false;
}

async function getRazorpayCreds() {
    const keyId = (process.env.RAZORPAY_KEY_ID || '').trim();
    const keySecret = (process.env.RAZORPAY_KEY_SECRET || '').trim();
    return { keyId, keySecret };
}

async function sendBrevoEmail({ to, subject, html, attachments = null }) {
    const key = BREVO_KEY();
    if (!key || !to) return false;
    try {
        const payload = {
            sender: { name: 'BBCC SKILL HUB', email: SENDER_EMAIL },
            to: [{ email: String(to).trim() }],
            subject,
            htmlContent: html
        };
        if (Array.isArray(attachments) && attachments.length) {
            payload.attachment = attachments;
        }
        const r = await fetch('https://api.brevo.com/v3/smtp/email', {
            method: 'POST',
            headers: { accept: 'application/json', 'api-key': key, 'content-type': 'application/json' },
            body: JSON.stringify(payload)
        });
        return r.ok;
    } catch (e) {
        console.warn('[email]', e.message);
        return false;
    }
}

function sendLoginAlertEmail(u, req, methodLabel) {
    if (!u || !u.email) return;
    const when = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
    const ip = (req.headers['x-forwarded-for'] || req.ip || '').toString().split(',')[0].trim();
    const html = `<div style="font-family:system-ui,sans-serif;max-width:520px;margin:auto;padding:20px;border:1px solid #e2e8f0;border-radius:14px;background:#0b1220;color:#f8fafc">
        <h2 style="color:#f5c542;margin-top:0">🔐 BBCC Skill Hub — Login Alert</h2>
        <p>नमस्ते <b>${escHtml(u.name || 'User')}</b>,</p>
        <p>आपके BBCC Skill Hub अकाउंट में अभी नया लॉगिन हुआ है:</p>
        <div style="background:rgba(255,255,255,0.06);padding:12px 14px;border-radius:10px;font-size:14px;line-height:1.7">
            <div><b>Role:</b> ${escHtml(normalizeRole(u.role) || 'student')}${u.roll ? ' (' + escHtml(u.roll) + ')' : ''}</div>
            <div><b>Login Method:</b> ${escHtml(methodLabel)}</div>
            <div><b>Time (IST):</b> ${escHtml(when)}</div>
            ${ip ? `<div><b>IP Address:</b> ${escHtml(ip)}</div>` : ''}
        </div>
        <p style="font-size:12.5px;color:#94a3b8;margin-top:14px">यदि यह लॉगिन आपने नहीं किया है, तो तुरंत पासवर्ड बदलें या पोर्टल पर BHARTI Help Chat द्वारा Admin/Director से संपर्क करें।</p>
    </div>`;
    sendBrevoEmail({ to: u.email, subject: '🔐 New Login Alert — BBCC SKILL HUB', html }).catch(() => { });
    if (u.phone && /^\d{10}$/.test(digits(u.phone))) {
        sendWaNotificationSafe(u.phone, `🔐 *BBCC Skill Hub — Login Alert*\nनमस्ते ${u.name || 'User'}, आपके अकाउंट में अभी *${methodLabel}* से नया लॉगिन हुआ है (${when} IST)।`).catch(() => { });
    }
}

async function sendOtpEmail(email, otp) {
    const html = `<div style="font-family:system-ui,sans-serif;max-width:500px;margin:auto;padding:20px;border:1px solid #e2e8f0;border-radius:14px;background:#0b1220;color:#f8fafc;text-align:center">
        <h2 style="color:#f5c542;margin-top:0">🔑 BBCC SKILL HUB — OTP</h2>
        <p style="color:#cbd5e1">आपका लॉगिन / वेरीफिकेशन OTP कोड नीचे है (10 मिनट के लिए मान्य):</p>
        <div style="font-size:32px;font-weight:800;letter-spacing:8px;color:#f5c542;background:rgba(245,197,66,0.12);border:1px dashed #f5c542;padding:14px 20px;border-radius:12px;margin:16px auto;display:inline-block">${otp}</div>
        <p style="font-size:12px;color:#94a3b8">यह कोड किसी के साथ शेयर न करें।</p>
    </div>`;
    return sendBrevoEmail({ to: email, subject: `${otp} — BBCC Skill Hub Login OTP`, html });
}

async function sendSmsAlertToPhone(phone, text) {
    const fKey = (process.env.FAST2SMS_API_KEY || '').trim();
    if (!fKey) return false;
    try {
        const r = await fetch('https://www.fast2sms.com/dev/bulkV2', {
            method: 'POST',
            headers: { authorization: fKey, 'Content-Type': 'application/json' },
            body: JSON.stringify({ route: 'q', message: text.slice(0, 160), language: 'english', flash: 0, numbers: digits(phone) || DEFAULT_HELPLINE })
        });
        return r.ok;
    } catch (e) {
        console.warn('[sms]', e.message);
        return false;
    }
}

const auth = (...roles) => async (req, res, next) => {
    try {
        const h = req.headers.authorization || '';
        const d = jwt.verify(h.startsWith('Bearer ') ? h.slice(7) : '', JWT_SECRET);
        const u = await db.get('users', d.id);
        if (!u || u.status === 'inactive') throw new Error('x');
        u.role = normalizeRole(u.role);
        if (roles.length && !roles.includes(u.role)) return bad(res, 'आपको इसकी अनुमति नहीं है', 403);
        req.user = u;
        next();
    } catch (e) { bad(res, 'Session expired, please login again', 401); }
};

const authStaffPerm = (perm, allowTeacher = false) => async (req, res, next) => {
    try {
        const h = req.headers.authorization || '';
        const d = jwt.verify(h.startsWith('Bearer ') ? h.slice(7) : '', JWT_SECRET);
        const u = await db.get('users', d.id);
        if (!u || u.status === 'inactive') throw new Error('x');
        u.role = normalizeRole(u.role);
        const ok = u.role === 'admin'
            || (allowTeacher && u.role === 'teacher')
            || (u.role === 'director' && (!perm || hasPerm(u, perm)));
        if (!ok) return bad(res, 'आपको इस फीचर की अनुमति नहीं है (Admin से Director Access लें)', 403);
        req.user = u;
        next();
    } catch (e) { bad(res, 'Session expired, please login again', 401); }
};

async function getAdminAndDirectorEmails() {
    const users = await db.all('users');
    const set = new Set(ADMIN_EMAILS);
    users.forEach((u) => {
        const r = normalizeRole(u.role);
        if ((r === 'admin' || r === 'director') && u.status !== 'inactive' && u.email) {
            set.add(String(u.email).trim().toLowerCase());
        }
    });
    return Array.from(set).filter(Boolean);
}

let rollChain = Promise.resolve();
function nextRoll() {
    const run = async () => {
        const nums = (await db.all('users')).filter((u) => u.role === 'student').map((u) => u.seq || 0);
        const seq = (nums.length ? Math.max(...nums) : 0) + 1;
        return { seq, roll: 'BBCC' + String(seq).padStart(4, '0') };
    };
    const p = rollChain.then(run, run);
    rollChain = p.catch(() => null);
    return p;
}
async function phoneTaken(phone, exceptId) {
    if (!phone) return false;
    const u = await db.findOne('users', { phone });
    return !!(u && u.id !== exceptId);
}
function getAllowedAdmissionSessions(istDateStr = null) {
    const tod = String(istDateStr || getIstNowParts().date).slice(0, 10);
    const [y, m] = tod.split('-').map(Number);
    const yr = Number.isFinite(y) ? y : new Date().getFullYear();
    const mo = Number.isFinite(m) ? m : (new Date().getMonth() + 1);
    const currentSess = `${yr}-${yr + 1}`;
    const prevSess = `${yr - 1}-${yr}`;
    return mo <= 2 ? [currentSess, prevSess] : [currentSess];
}

async function buildStudent(b, existing, opts = {}) {
    const allowedSess = getAllowedAdmissionSessions();
    const reqSess = str(b.sessionYear, 30);
    let sessionYear = reqSess || (existing && existing.sessionYear) || allowedSess[0];
    if (!existing && !opts.allowAnySession) {
        if (!allowedSess.includes(sessionYear)) {
            return { error: `नया एडमिशन केवल ${allowedSess.join(' या ')} सेशन में ही मान्य है` };
        }
    }
    const out = {
        name: str(b.name, 80), fatherName: str(b.fatherName, 80), phone: digits(b.phone),
        email: str(b.email, 120).toLowerCase(), course: str(b.course, 100),
        sessionYear,
        address: str(b.address, 250),
        admissionDate: str(b.admissionDate, 20) || (existing && existing.admissionDate) || (existing && String(existing.createdAt || '').slice(0, 10)) || new Date().toISOString().slice(0, 10)
    };
    if (out.name.length < 2) return { error: 'नाम लिखें' };
    if (out.phone) {
        if (!/^\d{10}$/.test(out.phone)) return { error: '10 अंकों का सही मोबाइल नंबर लिखें' };
    } else if (!opts.allowOptionalPhone) {
        return { error: '10 अंकों का सही मोबाइल नंबर लिखें' };
    }
    if (out.email && !/^\S+@\S+\.\S+$/.test(out.email)) return { error: 'सही Email लिखें' };
    if (out.email && envRoleForEmail(out.email) && (!existing || String(existing.email || '').toLowerCase() !== out.email)) {
        return { error: 'यह Email Admin/Teacher लॉगिन के लिए आरक्षित है — Google/OTP से लॉगिन करें' };
    }
    if (!opts.allowSharedContact) {
        if (out.phone && await phoneTaken(out.phone, existing && existing.id)) return { error: 'यह मोबाइल नंबर पहले से रजिस्टर है' };
        if (out.email) {
            const e = await db.findOne('users', { email: out.email });
            if (e && (!existing || e.id !== existing.id)) return { error: 'यह Email पहले से रजिस्टर है' };
        }
    }
    if (b.photoData !== undefined || b.photoUrl !== undefined) {
        out.photoUrl = await saveImageAsset(b.photoData || b.photoUrl, (existing && existing.photoUrl) || '');
    } else if (existing && existing.photoUrl) {
        out.photoUrl = existing.photoUrl;
    }
    return { data: out };
}

// ---------------------------------------------------------------- app
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(helmet({
    contentSecurityPolicy: false,
    crossOriginOpenerPolicy: false,
    crossOriginResourcePolicy: false,
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    frameguard: { action: 'sameorigin' },
    hsts: { maxAge: 31536000, includeSubDomains: true },
    xDnsPrefetchControl: { allow: false }
}));
const authLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 50, standardHeaders: true, legacyHeaders: false, message: { message: 'बहुत ज़्यादा कोशिशें, कुछ देर बाद प्रयास करें' } });
app.use('/api', rateLimit({ windowMs: 60 * 1000, limit: 400, standardHeaders: true, legacyHeaders: false, message: { message: 'Too many requests, please slow down.' } }));
app.use(express.json({ limit: '15mb' }));
// Prevent NoSQL operator injection ($where, $ne, etc.) & Prototype Pollution (__proto__, constructor, prototype)
function stripDangerousKeys(obj, depth = 0) {
    if (!obj || typeof obj !== 'object' || depth > 8) return obj;
    if (Array.isArray(obj)) {
        for (const item of obj) stripDangerousKeys(item, depth + 1);
        return obj;
    }
    for (const k of Object.keys(obj)) {
        if (k === '__proto__' || k === 'constructor' || k === 'prototype' || k.startsWith('$')) {
            delete obj[k];
        } else if (obj[k] && typeof obj[k] === 'object') {
            stripDangerousKeys(obj[k], depth + 1);
        }
    }
    return obj;
}
app.use((req, res, next) => {
    if (req.body) stripDangerousKeys(req.body);
    if (req.query) stripDangerousKeys(req.query);
    if (req.params) stripDangerousKeys(req.params);
    next();
});
// Block probing for sensitive dotfiles/configs/logs
app.use((req, res, next) => {
    if (/(\/\.(env|git|htaccess)|\.log$|\.ps1$|\/server\.js$|\/package(-lock)?\.json$)/i.test(req.path)) {
        return res.status(403).json({ message: 'Forbidden' });
    }
    next();
});
app.use((err, req, res, next) => {
    if (err && (err.type === 'entity.too.large' || err.status === 413)) return res.status(413).json({ message: 'डेटा बहुत बड़ा है' });
    if (err && err.type === 'entity.parse.failed') return res.status(400).json({ message: 'गलत डेटा भेजा गया' });
    next(err);
});

app.get('/api/push/key', wrap(async (req, res) => {
    const v = await getVapidCreds();
    res.json({ publicKey: v.publicKey });
}));

app.post('/api/push/subscribe', wrap(async (req, res) => {
    const user = await optionalUser(req);
    const sub = req.body && req.body.subscription;
    if (!sub || !sub.endpoint || !sub.keys || !sub.keys.p256dh || !sub.keys.auth) {
        return bad(res, 'Invalid push subscription');
    }
    const sid = 'ps_' + sha256(sub.endpoint).slice(0, 20);
    const doc = {
        id: sid,
        endpoint: String(sub.endpoint).slice(0, 1000),
        keys: { p256dh: String(sub.keys.p256dh), auth: String(sub.keys.auth) },
        userId: user ? user.id : '',
        phone: user ? digits(user.phone) : '',
        role: user ? normalizeRole(user.role) : 'guest',
        updatedAt: new Date().toISOString()
    };
    const existing = await db.get('push_subs', sid);
    if (existing) await db.update('push_subs', sid, doc);
    else await db.insert('push_subs', doc);
    res.json({ ok: true });
}));

// ---- FCM Device Token Registration, Refresh & Removal (Android / iOS / Web FCM SDK)
app.post('/api/fcm/register', wrap(async (req, res) => {
    const user = await optionalUser(req);
    const token = str(req.body.token, 512);
    if (!token || token.length < 20) return bad(res, 'Valid FCM device token required');
    const platform = ['android', 'ios', 'web'].includes(req.body.platform) ? req.body.platform : 'android';
    const tid = 'fcm_' + sha256(token).slice(0, 24);
    const doc = {
        id: tid,
        token,
        platform,
        userId: user ? user.id : '',
        phone: user ? digits(user.phone) : '',
        role: user ? normalizeRole(user.role) : 'guest',
        deviceInfo: str(req.body.deviceInfo || req.headers['user-agent'] || '', 160),
        updatedAt: new Date().toISOString()
    };
    const existing = await db.get('fcm_tokens', tid);
    if (existing) await db.update('fcm_tokens', tid, doc);
    else await db.insert('fcm_tokens', doc);
    res.json({ ok: true, id: tid });
}));

app.post('/api/fcm/refresh', wrap(async (req, res) => {
    const user = await optionalUser(req);
    const oldToken = str(req.body.oldToken, 512);
    const token = str(req.body.token, 512);
    if (!token || token.length < 20) return bad(res, 'Valid new FCM token required');
    if (oldToken) {
        await db.remove('fcm_tokens', 'fcm_' + sha256(oldToken).slice(0, 24)).catch(() => { });
    }
    const platform = ['android', 'ios', 'web'].includes(req.body.platform) ? req.body.platform : 'android';
    const tid = 'fcm_' + sha256(token).slice(0, 24);
    const doc = {
        id: tid,
        token,
        platform,
        userId: user ? user.id : '',
        phone: user ? digits(user.phone) : '',
        role: user ? normalizeRole(user.role) : 'guest',
        updatedAt: new Date().toISOString()
    };
    const existing = await db.get('fcm_tokens', tid);
    if (existing) await db.update('fcm_tokens', tid, doc);
    else await db.insert('fcm_tokens', doc);
    res.json({ ok: true, refreshed: true, id: tid });
}));

app.post('/api/fcm/unregister', wrap(async (req, res) => {
    const token = str(req.body.token, 512);
    if (!token) return bad(res, 'Token required');
    await db.remove('fcm_tokens', 'fcm_' + sha256(token).slice(0, 24)).catch(() => { });
    res.json({ ok: true });
}));

// ---- Admin, Permitted Director & Teacher: Send Promotional / Student Push Notification
app.post('/api/push/send', authStaffPerm('push_send', true), wrap(async (req, res) => {
    if (normalizeRole(req.user.role) === 'teacher' && req.user.canSendPush === false) {
        return bad(res, 'Admin / Director द्वारा आपकी Push Notification अनुमति बंद है', 403);
    }
    const target = ['student', 'teachers', 'directors', 'all'].includes(req.body.target) ? req.body.target : 'all';
    const studentId = str(req.body.studentId, 80);
    const isHighAlert = Boolean(req.body.isHighAlert) && ['admin', 'director'].includes(normalizeRole(req.user.role));
    const title = str(req.body.title, 120);
    const body = str(req.body.body, 320);
    let url = str(req.body.url, 200) || '/#/dash';
    if (!url.startsWith('/')) url = '/#/dash';
    if (title.length < 2 || body.length < 3) return bad(res, 'नोटिफिकेशन टाइटल और संदेश दोनों लिखें');

    let targetStudent = null;
    if (target === 'student') {
        if (!studentId) return bad(res, 'कृपया एक Student चुनें');
        targetStudent = await db.get('users', studentId);
        if (!targetStudent || targetStudent.role !== 'student') return bad(res, 'चयनित Student नहीं मिला', 404);
    }

    const senderLabel = `${req.user.name} (${normalizeRole(req.user.role).toUpperCase()})`;
    const pushPayload = {
        title: isHighAlert && !title.includes('ALERT') ? `🚨 HIGH ALERT: ${title}` : title,
        body,
        icon: '/icons/icon-192.png?v=3',
        badge: '/icons/icon-192.png?v=3',
        url
    };
    const filterFn = target === 'student'
        ? (s) => s.userId === studentId
        : (target === 'teachers'
            ? (s) => s.role === 'teacher'
            : (target === 'directors'
                ? (s) => s.role === 'director'
                : (s) => s.role === 'student' || s.role === 'guest' || !s.userId));

    const stats = await dispatchPushToSubs(filterFn, pushPayload);
    await db.insert('app_notifications', {
        id: 'ntf_' + uid(),
        target,
        targetUserId: target === 'student' ? studentId : '',
        isHighAlert,
        title: pushPayload.title,
        body,
        url,
        from: senderLabel,
        createdAt: new Date().toISOString()
    }).catch(() => { });
    emitDbChange('push_alert', {
        target,
        targetUserId: target === 'student' ? studentId : '',
        isHighAlert,
        title: pushPayload.title,
        body,
        url,
        from: senderLabel
    });
    if (target === 'student' && targetStudent && /^\d{10}$/.test(digits(targetStudent.phone))) {
        sendWaNotificationSafe(targetStudent.phone, `🔔 *${pushPayload.title}*\n\n${body}\n\n— BBCC Skill Hub`, { skipPush: true }).catch(() => { });
    } else if (target === 'all') {
        (async () => {
            const cfg = await getDueScheduleConfig().catch(() => ({ notifyOnEvents: true }));
            if (cfg.notifyOnEvents === false) return;
            const users = await db.all('users');
            const targets = users.filter((u) => normalizeRole(u.role) === 'student' && u.status !== 'inactive' && /^\d{10}$/.test(digits(u.phone)));
            if (targets.length) await runWaBatchSend(targets, `🔔 *${pushPayload.title}*\n\n${body}\n\n— BBCC Skill Hub`, getIstNowParts().date, { skipPush: true }).catch(() => { });
        })();
    }

    res.json({
        ok: true,
        sent: stats.sent,
        totalTargeted: stats.totalTargeted,
        message: target === 'student'
            ? `${targetStudent.name} को Push Notification भेजा गया (${stats.sent}/${stats.totalTargeted} डिवाइस पर डिलीवर) 🔔`
            : `${target === 'teachers' ? 'सभी Teachers' : (target === 'directors' ? 'सभी Directors' : 'सभी Students')} को Push Notification भेजा गया (${stats.sent}/${stats.totalTargeted} डिवाइस पर डिलीवर) 🔔`
    });
}));

app.get('/api/notifications/my', auth(), wrap(async (req, res) => {
    const istToday = getIstNowParts().date;
    const role = normalizeRole(req.user.role);
    const toIstDate = (iso) => {
        if (!iso) return '';
        const d = new Date(new Date(iso).getTime() + (5.5 * 60 * 60 * 1000));
        return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10);
    };
    const all = (await db.all('app_notifications').catch(() => []))
        .filter((n) => {
            if (!n) return false;
            if (toIstDate(n.createdAt) !== istToday) return false;
            if (n.target === 'all' && (role === 'student' || role === 'admin' || role === 'director')) return true;
            if (n.target === 'teachers' && role === 'teacher') return true;
            if (n.target === 'directors' && role === 'director') return true;
            return n.targetUserId === req.user.id;
        })
        .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
        .slice(0, 30);
    const schedules = await db.all('wa_class_schedules').catch(() => []);
    const todayClassOff = schedules
        .filter((cs) => cs && cs.todayStatusDate === istToday && cs.todayStatus === 'off')
        .map((cs) => ({ id: cs.id, batchName: cs.batchName || cs.groupName || 'Class', classTime: format12hTime(cs.classTime || ''), confirmedBy: cs.confirmedBy || 'Admin/Director' }));
    res.json({ ok: true, istDate: istToday, notifications: all, todayClassOff });
}));

app.get('/api/health', (req, res) => {
    res.json({ ok: true, status: 'awake', uptime: Math.round(process.uptime()), db: mongo ? 'mongodb' : 'json' });
});

app.get('/api/events', wrap(async (req, res) => {
    const peerId = str(req.query.peerId, 80);
    const sseUser = peerId ? await optionalUser(req) : null;
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    if (res.flushHeaders) res.flushHeaders();
    res.write(`data: ${JSON.stringify({ col: 'connected', ts: Date.now() })}\n\n`);
    sseClients.add(res);
    if (peerId && sseUser) {
        const existingPeer = ssePeers.get(peerId);
        if (!existingPeer || existingPeer.userId === sseUser.id) ssePeers.set(peerId, { res, userId: sseUser.id });
    }
    const ping = setInterval(() => {
        try { res.write(': ping\n\n'); } catch (e) { }
    }, 25000);
    req.on('close', () => {
        clearInterval(ping);
        sseClients.delete(res);
        if (peerId) {
            const peerEntry = ssePeers.get(peerId);
            if (peerEntry && peerEntry.res === res) ssePeers.delete(peerId);
            if (liveClass && liveClass.hostPeerId === peerId) {
                liveClass = null;
                liveViewers.clear();
                emitDbChange('live_class', { action: 'stop' });
            } else if (liveViewers.has(peerId)) {
                liveViewers.delete(peerId);
                if (liveClass) {
                    const vList = Array.from(liveViewers.entries()).map(([p, v]) => ({ peerId: p, name: v.name, roll: v.roll || '' }));
                    emitToPeer(liveClass.hostPeerId, { col: 'live_sig', kind: 'leave', fromPeer: peerId, viewerCount: liveViewers.size, viewers: vList });
                }
            }
        }
    });
}));

app.get('/api/config', wrap(async (req, res) => {
    res.setHeader('Cache-Control', 'public, max-age=10, stale-while-revalidate=30');
    if (__cfgCache.data && Date.now() < __cfgCache.exp) {
        return res.json(__cfgCache.data);
    }
    const [users, library, series, site, rzp, appRelease] = await Promise.all([
        db.all('users'), db.all('library'), db.all('series'), getSiteSettings(), getRazorpayCreds(), getAppReleaseSettings()
    ]);
    const admins = users.some((u) => u.role === 'admin');
    const stCnt = sVal(site.statStudentsOverride, users.filter((u) => u.role === 'student').length);
    const tcCnt = sVal(site.statTeachersOverride, users.filter((u) => u.role === 'teacher').length);
    const lbCnt = sVal(site.statLibraryOverride, library.length + series.length);
    let firebaseWebConfig = null;
    try {
        const fw = (process.env.FIREBASE_WEB_CONFIG || '').trim();
        if (fw) firebaseWebConfig = JSON.parse(fw);
    } catch (e) { }
    const teamPhotos = [];
    if (site.founder && site.founder.photoUrl) teamPhotos.push({ name: site.founder.name || 'Founder', role: 'Founder & Director', photoUrl: site.founder.photoUrl });
    if (Array.isArray(site.directors)) site.directors.forEach((d) => { if (d && d.photoUrl && !teamPhotos.some((t) => t.photoUrl === d.photoUrl)) teamPhotos.push({ name: d.name || 'Director', role: d.designation || 'Director', photoUrl: d.photoUrl }); });
    users.filter((u) => ['admin', 'director', 'teacher'].includes(normalizeRole(u.role)) && u.status !== 'inactive' && u.photoUrl)
        .forEach((u) => {
            if (!teamPhotos.some((t) => t.photoUrl === u.photoUrl)) {
                teamPhotos.push({ name: u.name, role: normalizeRole(u.role), photoUrl: u.photoUrl });
            }
        });
    const payload = {
        appVersion: APP_VERSION,
        googleClientId: GOOGLE_CLIENT_ID,
        needSetup: !admins,
        otpEnabled: Boolean(BREVO_KEY()),
        razorpayConfigured: Boolean(rzp.keyId && rzp.keySecret),
        fcmConfigured: fcm.isFcmConfigured(),
        ...(firebaseWebConfig ? { firebaseWebConfig, firebaseVapidKey: (process.env.FIREBASE_VAPID_KEY || '').trim() } : {}),
        site: publicSiteView(site, false),
        appRelease,
        teamPhotos,
        stats: {
            students: stCnt,
            teachers: tcCnt,
            directors: users.filter((u) => normalizeRole(u.role) === 'director').length,
            library: lbCnt
        }
    };
    __cfgCache = { data: payload, exp: Date.now() + 10000 };
    res.json(payload);
}));
function sVal(override, real) {
    const t = String(override || '').trim();
    return t ? t : real;
}

// Public media endpoint ONLY for public site branding/cover images (never private PDFs)
app.get('/api/media/:id', wrap(async (req, res) => {
    const f = await db.get('files', req.params.id);
    if (!f || !f.isPublicAsset) return bad(res, 'Image not found', 404);
    if (f.mime === 'image/svg+xml') {
        res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
        res.setHeader('Content-Disposition', 'attachment; filename="image.svg"');
    }
    res.setHeader('Content-Type', f.mime);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.send(Buffer.from(f.data, 'base64'));
}));

// Public E-Library & Series Preview Catalog (strictly locked metadata only — no PDF URLs/tokens)
app.get('/api/public/library', wrap(async (req, res) => {
    const [items, seriesList] = await Promise.all([db.all('library'), db.all('series')]);
    const books = items
        .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
        .map((i) => ({
            id: i.id, title: i.title, subject: i.subject || 'General', description: i.description || '',
            price: Math.max(0, Number(i.price) || 0), coverUrl: i.coverUrl || '',
            kind: i.kind, byName: i.byName, createdAt: i.createdAt
        }));
    const series = seriesList
        .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
        .map((s) => ({
            id: s.id, title: s.title, subject: s.subject || 'Series', description: s.description || '',
            price: Math.max(0, Number(s.price) || 0), coverUrl: s.coverUrl || '',
            byName: s.byName, createdAt: s.createdAt,
            daysCount: Array.isArray(s.days) ? s.days.length : 0,
            daysMeta: (Array.isArray(s.days) ? s.days : []).map((d) => ({ id: d.id, dayNo: d.dayNo, title: d.title, date: d.date || '' }))
        }));
    res.json({ books, series });
}));

// Admin / Permitted Director Site Settings Management
app.get('/api/settings', authStaffPerm('settings_site'), wrap(async (req, res) => {
    const s = await getSiteSettings();
    res.json({ settings: publicSiteView(s, true) });
}));

app.put('/api/settings', authStaffPerm('settings_site'), wrap(async (req, res) => {
    const cur = await getSiteSettings();
    const b = req.body || {};

    if (b.boardTitle !== undefined) cur.boardTitle = str(b.boardTitle, 80) || cur.boardTitle;
    if (b.boardSubTitle !== undefined) cur.boardSubTitle = str(b.boardSubTitle, 100);
    if (b.noticeText !== undefined) cur.noticeText = str(b.noticeText, 240);
    if (b.bhartiCustomPrompt !== undefined) cur.bhartiCustomPrompt = str(b.bhartiCustomPrompt, 8000);
    if (b.statStudentsOverride !== undefined) cur.statStudentsOverride = str(String(b.statStudentsOverride), 20);
    if (b.statTeachersOverride !== undefined) cur.statTeachersOverride = str(String(b.statTeachersOverride), 20);
    if (b.statLibraryOverride !== undefined) cur.statLibraryOverride = str(String(b.statLibraryOverride), 20);

    if (b.logoData !== undefined) {
        cur.logoUrl = await saveImageAsset(b.logoData, cur.logoUrl);
    } else if (b.logoUrl !== undefined) {
        cur.logoUrl = await saveImageAsset(b.logoUrl, cur.logoUrl);
    }

    if (b.deskTitle !== undefined) cur.deskTitle = str(b.deskTitle, 140) || cur.deskTitle;
    if (b.deskSubTitle !== undefined) cur.deskSubTitle = str(b.deskSubTitle, 200);
    if (b.founder && typeof b.founder === 'object') {
        const fPhoto = await saveImageAsset(b.founder.photoData || b.founder.photoUrl, cur.founder.photoUrl);
        cur.founder = {
            badge: str(b.founder.badge, 100) || cur.founder.badge || '🏛️ Founder & Director Desk',
            name: str(b.founder.name, 100) || cur.founder.name,
            designation: str(b.founder.designation, 160) || cur.founder.designation || '',
            address: str(b.founder.address, 200) || cur.founder.address || '',
            message: str(b.founder.message, 500) || cur.founder.message || '',
            photoUrl: fPhoto
        };
    }

    if (Array.isArray(b.slides)) {
        const cleanSlides = [];
        for (const sl of b.slides.slice(0, 10)) {
            if (!sl || typeof sl !== 'object') continue;
            const img = await saveImageAsset(sl.imageData || sl.imageUrl, '/santosh_sir.jpeg');
            cleanSlides.push({
                id: str(sl.id, 40) || ('sl_' + uid()),
                badge: str(sl.badge, 100),
                title: str(sl.title, 160),
                desc: str(sl.desc, 400),
                ctaText: str(sl.ctaText, 50),
                personName: str(sl.personName, 100),
                personRole: str(sl.personRole, 120),
                imageUrl: img
            });
        }
        if (cleanSlides.length) cur.slides = cleanSlides;
    }

    if (Array.isArray(b.courses)) {
        cur.courses = b.courses.slice(0, 20).map((c) => ({
            id: str(c.id, 40) || ('c_' + uid()),
            title: str(c.title, 140),
            desc: str(c.desc, 400)
        })).filter((c) => c.title);
    }

    if (Array.isArray(b.directors)) {
        const cleanDirs = [];
        for (const dr of b.directors.slice(0, 15)) {
            if (!dr || !str(dr.name, 100)) continue;
            const img = await saveImageAsset(dr.photoData || dr.photoUrl, '/santosh_sir.jpeg');
            cleanDirs.push({
                id: str(dr.id, 40) || ('dr_' + uid()),
                badge: str(dr.badge, 100) || '👔 Director',
                name: str(dr.name, 100),
                designation: str(dr.designation, 140) || 'Director',
                address: str(dr.address, 180),
                message: str(dr.message, 450),
                photoUrl: img
            });
        }
        cur.directors = cleanDirs;
    }

    await db.update('settings', 'site', cur);
    res.json({ ok: true, site: publicSiteView(cur, true) });
}));

// First admin (works only while no admin exists)
app.post('/api/setup', authLimit, wrap(async (req, res) => {
    if ((await db.all('users')).some((u) => u.role === 'admin')) return bad(res, 'Admin पहले से बना है', 403);
    const name = str(req.body.name, 80), username = str(req.body.username, 40).toLowerCase(), pw = String(req.body.password || '');
    if (name.length < 2 || !/^[a-z0-9_.]{3,40}$/.test(username)) return bad(res, 'नाम और username (अंग्रेज़ी अक्षर/अंक, कम से कम 3) लिखें');
    if (pw.length < 6) return bad(res, 'पासवर्ड कम से कम 6 अक्षर का रखें');
    const u = { id: uid(), role: 'admin', name, username, passHash: await hash(pw), status: 'active', unlockedLibrary: [], unlockedSeries: [], createdAt: new Date().toISOString() };
    await db.insert('users', u);
    res.json({ token: sign(u), user: pub(u) });
}));

async function sendStudentWelcomeWa(stu, rawPw = '') {
    try {
        const ph = digits(stu && stu.phone);
        if (!/^\d{10}$/.test(ph)) return false;
        const pwLine = rawPw ? `\n🔐 *पासवर्ड:* ${rawPw}` : '';
        const msg = `🎉 *Bal Bharti Coaching Centre (BBCC)* में आपका स्वागत है!\n\n🙏 नमस्ते *${stu.name || 'Student'}* जी, आपका पोर्टल अकाउंट सफलतापूर्वक जुड़ गया है।\n\n🆔 *Student ID:* ${stu.roll || '-'}\n📚 *Class/Course:* ${stu.course || '-'}\n📅 *Session:* ${stu.sessionYear || '2026-2027'}${pwLine}\n🌐 *पोर्टल लिंक:* https://balbharticoachingcenter.onrender.com/\n\n👉 आप *WhatsApp OTP* या *Mobile/ID + Password* से लॉगिन करके अपने E-Library नोट्स, टेस्ट व फीस विवरण देख सकते हैं।`;
        return await sendWaNotificationSafe(ph, msg);
    } catch { return false; }
}

app.post('/api/register', authLimit, wrap(async (req, res) => {
    const pw = String(req.body.password || '');
    if (pw.length < 6) return bad(res, 'पासवर्ड कम से कम 6 अक्षर का रखें');
    const r = await buildStudent(req.body);
    if (r.error) return bad(res, r.error);
    const { seq, roll } = await nextRoll();
    const myRefCode = await makeUniqueReferralCode();
    const u = Object.assign({ id: uid(), role: 'student', seq, roll, passHash: await hash(pw), plainPassword: pw, status: 'active', unlockedLibrary: [], unlockedSeries: [], bbccCoins: 20, bbccGift20Given: true, referralCode: myRefCode, referredBy: '', createdAt: new Date().toISOString() }, r.data);
    await db.insert('users', u);
    if (req.body.referralCode) await applyReferralBonus(u, req.body.referralCode, req.body.referralTs);
    const freshU = await db.get('users', u.id);
    const site = await getSiteSettings();
    sendLoginAlertEmail(freshU, req, 'Student Registration', site.helpline);
    sendStudentWelcomeWa(freshU, pw).catch(() => { });
    const istReg = getIstNowParts();
    notifyStaffWa(`🎓 *नया Student Registration (${istReg.date} ${istReg.time} IST)*\n\n👤 *नाम:* ${freshU.name}\n🆔 *Roll:* ${freshU.roll || '-'}\n📱 *मोबाइल:* ${freshU.phone || '-'}\n📚 *Class/Course:* ${freshU.course || '-'}\n📅 *Session:* ${freshU.sessionYear || '-'}`, freshU.course || '').catch(() => { });
    res.json({ token: sign(freshU), user: pub(freshU) });
}));

async function resolveUserOnVerifiedEmail(email, nameHint) {
    const em = String(email || '').trim().toLowerCase();
    const envRole = envRoleForEmail(em);
    let u = await db.findOne('users', { email: em });

    if (envRole) {
        if (u) {
            if (u.role !== envRole) {
                await db.update('users', u.id, { role: envRole, status: 'active' });
                u = await db.get('users', u.id);
            }
            return u;
        }
        // Attach ADMIN_EMAIL to existing env-bootstrapped admin if it has no email yet
        if (envRole === 'admin') {
            const existingAdm = (await db.all('users')).find((x) => x.role === 'admin' && !x.email);
            if (existingAdm) {
                await db.update('users', existingAdm.id, { email: em });
                return await db.get('users', existingAdm.id);
            }
        }
        const unameBase = em.split('@')[0].replace(/[^a-z0-9_.]/g, '').slice(0, 20) || envRole;
        const uname = (await db.findOne('users', { username: unameBase })) ? `${unameBase}_${crypto.randomInt(100, 999)}` : unameBase;
        u = {
            id: uid(), role: envRole,
            name: str(nameHint || (envRole === 'admin' ? 'Admin' : unameBase), 80),
            username: uname, email: em, passHash: '', status: 'active',
            unlockedLibrary: [], unlockedSeries: [],
            ...(envRole === 'director' ? { permissions: defaultDirectorPerms() } : {}),
            createdAt: new Date().toISOString()
        };
        await db.insert('users', u);
        return u;
    }

    if (u && u.role === 'developer') {
        await db.update('users', u.id, { role: 'director', permissions: normalizeDirectorPerms(u.permissions) });
        u = await db.get('users', u.id);
    }
    return u || null;
}

app.post('/api/auth/identify', authLimit, wrap(async (req, res) => {
    const raw = str(req.body.email || req.body.id, 120).toLowerCase();
    if (!raw || !raw.includes('@') || !/^\S+@\S+\.\S+$/.test(raw)) {
        return res.json({ valid: false });
    }
    const envRole = envRoleForEmail(raw);
    const u = await db.findOne('users', { email: raw });
    const role = envRole || (u ? normalizeRole(u.role) : '');
    const labels = {
        admin: '🛡️ Admin Account (पूर्ण नियंत्रण)',
        director: '👔 Director Account',
        teacher: '👨‍🏫 Teacher Account',
        student: '🎓 Student Account'
    };
    res.json({
        valid: true,
        exists: Boolean(role),
        role: role || 'new_student',
        label: role ? (labels[role] || role) : '🆕 नया Student — लॉगिन/वेरीफाई कर रजिस्टर करें'
    });
}));

async function findSharedProfiles(u) {
    if (!u) return [];
    const all = await db.all('users');
    const ph = digits(u.phone);
    const em = String(u.email || '').toLowerCase().trim();
    const list = all.filter((x) => {
        if (x.status === 'inactive') return false;
        if (x.id === u.id) return true;
        if (ph && ph.length === 10 && digits(x.phone) === ph) return true;
        if (em && String(x.email || '').toLowerCase().trim() === em) return true;
        return false;
    });
    return list.map((x) => ({
        id: x.id, name: x.name, roll: x.roll || '', course: x.course || '',
        sessionYear: x.sessionYear || '', photoUrl: x.photoUrl || '',
        role: normalizeRole(x.role), status: x.status || 'active'
    }));
}

app.post('/api/login', authLimit, wrap(async (req, res) => {
    const id = str(req.body.id, 120).toLowerCase(), pw = String(req.body.password || '');
    const allUsers = await db.all('users');
    let candidates = allUsers.filter((x) =>
        String(x.username || '').toLowerCase() === id
        || (id.includes('@') && String(x.email || '').toLowerCase() === id)
        || (/^[\d\s+\-]{10,16}$/.test(id) && digits(x.phone) === digits(id))
    );
    let u = candidates[0] || null;
    if (!u && envRoleForEmail(id) === 'admin' && process.env.ADMIN_PASSWORD && pw === process.env.ADMIN_PASSWORD) {
        u = await resolveUserOnVerifiedEmail(id, 'Admin');
        candidates = u ? [u] : [];
    } else {
        const matched = [];
        for (const c of candidates) {
            if (c.passHash && await bcrypt.compare(pw, c.passHash)) matched.push(c);
        }
        if (!matched.length) return bad(res, 'ID या पासवर्ड गलत है', 401);
        u = matched.find((x) => x.status !== 'inactive') || matched[0];
    }
    if (u.status === 'inactive') return bad(res, 'आपका अकाउंट बंद है, Admin से संपर्क करें', 403);
    const site = await getSiteSettings();
    sendLoginAlertEmail(u, req, 'Password Login', site.helpline);
    const profiles = await findSharedProfiles(u);
    res.json({ token: sign(u), user: pub(u), profiles });
}));

app.post('/api/auth/switch-profile', auth(), wrap(async (req, res) => {
    const targetId = str(req.body.targetUserId, 80);
    if (!targetId) return bad(res, 'प्रोफ़ाइल चुनें');
    const target = await db.get('users', targetId);
    if (!target) return bad(res, 'अकाउंट नहीं मिला', 404);
    if (target.status === 'inactive') return bad(res, 'यह अकाउंट बंद है', 403);
    const curPh = digits(req.user.phone);
    const curEm = String(req.user.email || '').toLowerCase().trim();
    const tgtPh = digits(target.phone);
    const tgtEm = String(target.email || '').toLowerCase().trim();
    const samePhone = curPh && curPh.length === 10 && curPh === tgtPh;
    const sameEmail = curEm && curEm === tgtEm;
    if (target.id !== req.user.id && !samePhone && !sameEmail) {
        return bad(res, 'इस प्रोफ़ाइल पर स्विच करने की अनुमति नहीं है', 403);
    }
    const profiles = await findSharedProfiles(target);
    res.json({ token: sign(target), user: pub(target), profiles });
}));

// One-tap Google login: detects role from email (env Admin / DB Teacher / Developer / Student); prompts full registration only for new students.
app.post('/api/google', authLimit, wrap(async (req, res) => {
    if (!GOOGLE_CLIENT_ID) return bad(res, 'Google login चालू नहीं है, कृपया Email OTP से लॉगिन करें', 400);
    const cred = str(req.body.credential, 4000);
    const r = await fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(cred));
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.aud !== GOOGLE_CLIENT_ID || String(j.email_verified) !== 'true' || !j.email) return bad(res, 'Google login सफल नहीं हुआ', 401);
    const email = String(j.email).toLowerCase();
    const name = str(j.name || email.split('@')[0], 80);
    const u = await resolveUserOnVerifiedEmail(email, name);
    const site = await getSiteSettings();
    if (u) {
        if (u.status === 'inactive') return bad(res, 'आपका अकाउंट बंद है, Admin से संपर्क करें', 403);
        sendLoginAlertEmail(u, req, 'Google One-Tap', site.helpline);
        return res.json({ token: sign(u), user: pub(u) });
    }
    const regToken = jwt.sign({ purpose: 'verified_reg', authType: 'google', email, name }, JWT_SECRET, { expiresIn: '20m' });
    res.json({ needsRegistration: true, authType: 'google', googleUser: { email, name }, regToken });
}));

// OTP fallback when Google One-Tap does not work
app.post('/api/otp/send', authLimit, wrap(async (req, res) => {
    const email = str(req.body.email, 120).toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(email)) return bad(res, 'सही Email पता लिखें');
    if (!BREVO_KEY()) return bad(res, 'Email OTP सेवा अभी सर्वर पर कॉन्फ़िगर नहीं है (EMAIL_API_KEY सेट करें)', 503);
    const prevOtp = await db.get('otps', email);
    if (prevOtp && prevOtp.createdAt && Date.now() - prevOtp.createdAt < 30000) {
        return bad(res, 'OTP अभी बनाया गया है — 30 सेकंड बाद दोबारा कोशिश करें', 429);
    }
    const otp = String(crypto.randomInt(100000, 999999));
    await db.remove('otps', email).catch(() => { });
    await db.insert('otps', { id: email, email, hash: sha256(email + ':' + otp), exp: Date.now() + 10 * 60 * 1000, attempts: 0, createdAt: Date.now() });
    const sent = await sendOtpEmail(email, otp);
    if (!sent) return bad(res, 'OTP भेजने में समस्या आई, थोड़ी देर बाद कोशिश करें', 502);
    res.json({ ok: true, message: '6-अंकों का OTP आपके Email पर भेज दिया गया है' });
}));

app.post('/api/otp/verify', authLimit, wrap(async (req, res) => {
    const email = str(req.body.email, 120).toLowerCase();
    const otp = str(req.body.otp, 12);
    if (!/^\S+@\S+\.\S+$/.test(email) || !/^\d{4,8}$/.test(otp)) return bad(res, 'सही Email और OTP डालें');
    const rec = await db.get('otps', email);
    if (!rec || rec.exp < Date.now()) return bad(res, 'OTP गलत है या समय समाप्त हो गया है', 401);
    if ((rec.attempts || 0) >= 5) {
        await db.remove('otps', email).catch(() => { });
        return bad(res, 'बहुत ज़्यादा गलत कोशिशें — नया OTP मंगाएँ', 429);
    }
    if (rec.hash !== sha256(email + ':' + otp)) {
        await db.update('otps', email, { attempts: (rec.attempts || 0) + 1 }).catch(() => { });
        return bad(res, 'OTP गलत है या समय समाप्त हो गया है', 401);
    }
    await db.remove('otps', email);
    const name = str(email.split('@')[0], 80);
    const u = await resolveUserOnVerifiedEmail(email, name);
    const site = await getSiteSettings();
    if (u) {
        if (u.status === 'inactive') return bad(res, 'आपका अकाउंट बंद है, Admin से संपर्क करें', 403);
        sendLoginAlertEmail(u, req, 'Email OTP', site.helpline);
        const profiles = await findSharedProfiles(u);
        return res.json({ token: sign(u), user: pub(u), profiles });
    }
    const regToken = jwt.sign({ purpose: 'verified_reg', authType: 'otp', email, name }, JWT_SECRET, { expiresIn: '20m' });
    res.json({ needsRegistration: true, authType: 'otp', googleUser: { email, name }, regToken });
}));

// Mobile WhatsApp OTP Login (uses connected OpenWA; if disconnected -> tells user server is busy, login with Email)
app.post('/api/wa-otp/send', authLimit, wrap(async (req, res) => {
    const phone = digits(req.body.phone);
    if (!/^\d{10}$/.test(phone)) return bad(res, 'सही 10 अंकों का मोबाइल नंबर लिखें');
    const fb = await getOpenWaDbFallback();
    const st = await openwa.checkOpenWaHealth(fb);
    if (!st || !st.reachable) {
        return bad(res, '⚠️ Server busy hai — WhatsApp अभी कनेक्ट नहीं है। कृपया Email OTP या Password से लॉगिन करें।', 503);
    }
    const allUsers = await db.all('users');
    const matches = allUsers.filter((u) => digits(u.phone) === phone && u.status !== 'inactive');
    if (!matches.length) {
        return bad(res, 'यह मोबाइल नंबर पोर्टल पर दर्ज नहीं है — कृपया Email से लॉगिन या नया Registration करें।', 404);
    }
    const key = 'wa_' + phone;
    const prevOtp = await db.get('otps', key).catch(() => null);
    if (prevOtp && prevOtp.createdAt && Date.now() - prevOtp.createdAt < 30000) {
        return bad(res, 'OTP अभी भेजा गया है — 30 सेकंड बाद दोबारा कोशिश करें', 429);
    }
    const otp = String(crypto.randomInt(100000, 999999));
    await db.remove('otps', key).catch(() => { });
    await db.insert('otps', { id: key, phone, hash: sha256(phone + ':' + otp), exp: Date.now() + 10 * 60 * 1000, attempts: 0, createdAt: Date.now() });
    const sent = await openwa.sendOpenWaText({
        to: phone,
        text: `🔐 *BBCC Skill Hub Login OTP:* *${otp}*\n\nयह OTP 10 मिनट तक वैध है। किसी के साथ शेयर न करें।`
    }, fb);
    if (!sent || !sent.ok) {
        return bad(res, '⚠️ Server busy hai — WhatsApp OTP नहीं जा सका। कृपया Email से लॉगिन करें।', 503);
    }
    res.json({ ok: true, message: '✅ 6-अंकों का OTP आपके WhatsApp पर भेज दिया गया है' });
}));

app.post('/api/wa-otp/verify', authLimit, wrap(async (req, res) => {
    const phone = digits(req.body.phone);
    const otp = str(req.body.otp, 12);
    if (!/^\d{10}$/.test(phone) || !/^\d{4,8}$/.test(otp)) return bad(res, 'सही मोबाइल नंबर और OTP डालें');
    const key = 'wa_' + phone;
    const rec = await db.get('otps', key).catch(() => null);
    if (!rec || rec.exp < Date.now()) return bad(res, 'OTP गलत है या समय समाप्त हो गया है', 401);
    if ((rec.attempts || 0) >= 5) {
        await db.remove('otps', key).catch(() => { });
        return bad(res, 'बहुत ज़्यादा गलत कोशिशें — नया OTP मंगाएँ', 429);
    }
    if (rec.hash !== sha256(phone + ':' + otp)) {
        await db.update('otps', key, { attempts: (rec.attempts || 0) + 1 }).catch(() => { });
        return bad(res, 'OTP गलत है या समय समाप्त हो गया है', 401);
    }
    await db.remove('otps', key).catch(() => { });
    const allUsers = await db.all('users');
    const matches = allUsers.filter((u) => digits(u.phone) === phone && u.status !== 'inactive');
    if (!matches.length) return bad(res, 'इस नंबर पर कोई सक्रिय अकाउंट नहीं मिला', 404);
    const primary = matches[0];
    const profiles = await findSharedProfiles(primary);
    res.json({ token: sign(primary), user: pub(primary), profiles });
}));

// Complete full student registration after Google One-Tap or Email OTP verification
app.post('/api/register/verified', authLimit, wrap(async (req, res) => {
    let payload;
    try {
        payload = jwt.verify(String(req.body.regToken || ''), JWT_SECRET);
        if (payload.purpose !== 'verified_reg' || !payload.email) throw new Error('x');
    } catch (e) { return bad(res, 'वेरीफिकेशन सत्र समाप्त हो गया, कृपया फिर से कोशिश करें', 401); }

    const pw = String(req.body.password || '');
    if (pw && pw.length < 6) return bad(res, 'पासवर्ड कम से कम 6 अक्षर का रखें (या खाली छोड़ें)');
    const r = await buildStudent(Object.assign({}, req.body, { email: payload.email }));
    if (r.error) return bad(res, r.error);
    if (!r.data.fatherName || r.data.fatherName.length < 2) return bad(res, 'पिता का नाम लिखें');
    if (!r.data.course || r.data.course.length < 2) return bad(res, 'Course / Class चुनें या लिखें');
    if (!r.data.address || r.data.address.length < 3) return bad(res, 'पूरा पता लिखें');

    const { seq, roll } = await nextRoll();
    const myRefCode = await makeUniqueReferralCode();
    const u = Object.assign({
        id: uid(), role: 'student', seq, roll,
        passHash: pw ? await hash(pw) : '',
        status: 'active', unlockedLibrary: [], unlockedSeries: [],
        bbccCoins: 20, bbccGift20Given: true, referralCode: myRefCode, referredBy: '',
        createdAt: new Date().toISOString()
    }, r.data);
    await db.insert('users', u);
    if (req.body.referralCode) await applyReferralBonus(u, req.body.referralCode, req.body.referralTs);
    const freshU = await db.get('users', u.id);
    const site = await getSiteSettings();
    sendLoginAlertEmail(freshU, req, (payload.authType === 'otp' ? 'Email OTP' : 'Google One-Tap') + ' (New Registration)', site.helpline);
    const istVReg = getIstNowParts();
    notifyStaffWa(`🎓 *नया Verified Registration (${istVReg.date} ${istVReg.time} IST)*\n\n👤 *नाम:* ${freshU.name}\n🆔 *Roll:* ${freshU.roll || '-'}\n📱 *मोबाइल:* ${freshU.phone || '-'}\n📚 *Class/Course:* ${freshU.course || '-'}\n📅 *Session:* ${freshU.sessionYear || '-'}`, freshU.course || '').catch(() => { });
    res.json({ token: sign(freshU), user: pub(freshU) });
}));

async function makeUniqueReferralCode() {
    const users = await db.all('users');
    const used = new Set(users.map((u) => String(u.referralCode || '').toUpperCase()).filter(Boolean));
    for (let i = 0; i < 20; i++) {
        const code = 'BBCC' + crypto.randomBytes(3).toString('hex').toUpperCase();
        if (!used.has(code)) return code;
    }
    return 'BBCC' + Date.now().toString(36).toUpperCase().slice(-6);
}

async function ensureUserReferralCode(u) {
    if (!u) return '';
    if (u.referralCode) return u.referralCode;
    const code = await makeUniqueReferralCode();
    await db.update('users', u.id, { referralCode: code });
    u.referralCode = code;
    return code;
}

const REFERRAL_LINK_TTL_MS = 2 * 24 * 60 * 60 * 1000; // 2 days (48 hours)

async function applyReferralBonus(targetUser, rawCode, rawTs = null) {
    if (!targetUser || targetUser.referredBy) return { applied: false, reason: 'already_referred' };
    if (rawTs !== null && rawTs !== undefined && String(rawTs).trim() !== '') {
        const tsNum = Number(rawTs);
        if (!Number.isFinite(tsNum) || tsNum <= 0 || (Date.now() - tsNum) > REFERRAL_LINK_TTL_MS) {
            return { applied: false, reason: 'expired' };
        }
    }
    const code = str(rawCode, 32).toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!code) return { applied: false, reason: 'empty' };
    const users = await db.all('users');
    const referrer = users.find((x) => String(x.referralCode || '').toUpperCase() === code && x.id !== targetUser.id && x.status !== 'inactive');
    if (!referrer) return { applied: false, reason: 'invalid_code' };
    const refCoins = 100; // ₹10 (10 BBCC Coins = ₹1)
    const joinCoins = 50; // ₹5
    const nextRefBal = Math.max(0, Math.round(Number(referrer.bbccCoins) || 0)) + refCoins;
    const nextUserBal = Math.max(0, Math.round(Number(targetUser.bbccCoins) || 0)) + joinCoins;
    await db.update('users', referrer.id, { bbccCoins: nextRefBal });
    await db.update('users', targetUser.id, { bbccCoins: nextUserBal, referredBy: referrer.id, referredByCode: referrer.referralCode });
    await db.insert('referrals', {
        id: 'ref_' + uid(),
        referrerId: referrer.id,
        referrerName: referrer.name,
        refereeId: targetUser.id,
        refereeName: targetUser.name,
        refereeRoll: targetUser.roll || '',
        referrerCoins: refCoins,
        refereeCoins: joinCoins,
        createdAt: new Date().toISOString()
    });
    emitDbChange('referrals', { referrerId: referrer.id, refereeId: targetUser.id });
    return { applied: true, referrerCoins: refCoins, refereeCoins: joinCoins, referrerName: referrer.name };
}

app.get('/api/me', auth(), wrap(async (req, res) => {
    await ensureUserReferralCode(req.user);
    const [feeDoc, allPays] = await Promise.all([getClassFeesDoc(), db.all('payments').catch(() => [])]);
    const userOut = pub(req.user);
    userOut.feeSummary = computeStudentFeeSummary(req.user, feeDoc.rules || [], allPays);
    res.json({ user: userOut });
}));

app.get('/api/referrals/me', auth(), wrap(async (req, res) => {
    const code = await ensureUserReferralCode(req.user);
    const all = (await db.all('referrals').catch(() => []))
        .filter((r) => r.referrerId === req.user.id)
        .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
    const coins = Math.max(0, Math.round(Number(req.user.bbccCoins) || 0));
    res.json({ ok: true, referralCode: code, bbccCoins: coins, rupeeValue: Number((coins / 10).toFixed(1)), referrals: all });
}));

app.post('/api/referral/apply', auth(), wrap(async (req, res) => {
    if (req.user.referredBy) return bad(res, 'आपका Referral Bonus पहले ही मिल चुका है');
    const code = str(req.body.referralCode || req.body.code, 32);
    if (!code) return bad(res, 'सही Referral Code लिखें');
    const out = await applyReferralBonus(req.user, code, req.body.referralTs);
    if (!out.applied) {
        if (out.reason === 'expired') return bad(res, 'यह Referral Link 2 दिन (48 घंटे) बाद Expire हो चुका है ⏳');
        return bad(res, out.reason === 'invalid_code' ? 'यह Referral Code मान्य नहीं है' : 'Referral लागू नहीं हो सका');
    }
    const fresh = await db.get('users', req.user.id);
    res.json({ ok: true, coinsEarned: out.refereeCoins, referrerName: out.referrerName, user: pub(fresh) });
}));

app.post('/api/pay/coins', auth(), wrap(async (req, res) => {
    const kind = req.body.kind === 'series' ? 'series' : 'library';
    const targetId = str(req.body.targetId, 80);
    const doc = await db.get(kind, targetId);
    if (!doc) return bad(res, 'बुक या सीरीज़ नहीं मिली', 404);
    if (hasContentAccess(req.user, kind, doc)) return res.json({ ok: true, alreadyUnlocked: true, user: pub(req.user) });
    const price = Math.max(0, Math.round(Number(doc.price) || 0));
    const neededCoins = price * 10; // 10 BBCC Coins = ₹1
    const userCoins = Math.max(0, Math.round(Number(req.user.bbccCoins) || 0));
    if (userCoins < neededCoins) return bad(res, `इसके लिए ${neededCoins} BBCC Coins (₹${price}) चाहिए, आपके पास ${userCoins} Coins हैं`);
    const nextCoins = userCoins - neededCoins;
    const field = kind === 'series' ? 'unlockedSeries' : 'unlockedLibrary';
    const list = Array.isArray(req.user[field]) ? req.user[field].slice() : [];
    if (!list.includes(doc.id)) list.push(doc.id);
    const payId = 'COIN_' + uid();
    const prevNotices = Array.isArray(req.user.autoNotices) ? req.user.autoNotices : [];
    const autoNotices = [{
        id: 'pn_' + uid(),
        title: `${doc.title} (${neededCoins} BBCC Coins)`,
        amount: price,
        paymentId: payId,
        orderId: payId,
        kind,
        createdAt: new Date().toISOString()
    }, ...prevNotices].slice(0, 25);
    await db.update('users', req.user.id, { [field]: list, bbccCoins: nextCoins, autoNotices });
    await db.insert('payments', {
        id: payId, userId: req.user.id, userName: req.user.name,
        kind, targetId: doc.id, title: doc.title, amount: price, coinsUsed: neededCoins,
        paymentId: payId, status: 'paid', paidAt: new Date().toISOString(), createdAt: new Date().toISOString()
    });
    res.json({ ok: true, coinsUsed: neededCoins, user: pub(await db.get('users', req.user.id)) });
}));

app.put('/api/me', auth(), wrap(async (req, res) => {
    const u = req.user;
    if (u.role !== 'student') {
        const name = str(req.body.name, 80);
        if (name.length < 2) return bad(res, 'नाम लिखें');
        const patch = { name };
        if (req.body.phone !== undefined) {
            const ph = digits(req.body.phone);
            if (ph && !/^\d{10}$/.test(ph)) return bad(res, 'सही 10 अंकों का मोबाइल नंबर लिखें');
            if (ph && await phoneTaken(ph, u.id)) return bad(res, 'यह मोबाइल नंबर पहले से किसी अकाउंट में दर्ज है');
            patch.phone = ph;
        }
        if (req.body.photoData !== undefined || req.body.photoUrl !== undefined) {
            patch.photoUrl = await saveImageAsset(req.body.photoData || req.body.photoUrl, u.photoUrl || '');
        }
        await db.update('users', u.id, patch);
    } else if (req.body.quickContact) {
        const patch = {};
        if (req.body.phone !== undefined) {
            const ph = digits(req.body.phone);
            if (!/^\d{10}$/.test(ph)) return bad(res, 'सही 10 अंकों का मोबाइल नंबर लिखें');
            const allU = await db.all('users');
            if (allU.some((x) => x.id !== u.id && digits(x.phone) === ph)) return bad(res, 'यह मोबाइल नंबर पहले से दर्ज है');
            patch.phone = ph;
        }
        if (req.body.phone !== undefined) {
        const phone = digits(req.body.phone);
        if (phone && !/^\d{10}$/.test(phone)) return bad(res, 'सही 10 अंकों का मोबाइल नंबर लिखें');
        if (phone && await phoneTaken(phone, u.id)) return bad(res, 'यह मोबाइल नंबर पहले से किसी दूसरे अकाउंट में है');
        patch.phone = phone;
    }
    if (req.body.email !== undefined) {
            const em = str(req.body.email, 120).toLowerCase();
            if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) return bad(res, 'सही Email ID लिखें');
            const allU = await db.all('users');
            if (allU.some((x) => x.id !== u.id && String(x.email || '').toLowerCase() === em)) return bad(res, 'यह Email पहले से दर्ज है');
            patch.email = em;
        }
        if (!Object.keys(patch).length) return bad(res, 'मोबाइल या Email लिखें');
        await db.update('users', u.id, patch);
    } else {
        const allowNewEmail = !u.email && req.body.email;
        const r = await buildStudent(Object.assign({ email: u.email }, req.body, allowNewEmail ? {} : { email: u.email }), u);
        if (r.error) return bad(res, r.error);
        if (!allowNewEmail) delete r.data.email;
        await db.update('users', u.id, r.data);
    }
    res.json({ user: pub(await db.get('users', u.id)) });
}));

app.post('/api/me/password', auth(), wrap(async (req, res) => {
    const nw = String(req.body.newPassword || '');
    if (nw.length < 6) return bad(res, 'नया पासवर्ड कम से कम 6 अक्षर का रखें');
    if (req.user.passHash && !(await bcrypt.compare(String(req.body.oldPassword || ''), req.user.passHash))) return bad(res, 'पुराना पासवर्ड गलत है');
    await db.update('users', req.user.id, { passHash: await hash(nw) });
    res.json({ ok: true });
}));

// ---- students (admin or permitted director; teacher: read only + can grant library access)
app.get('/api/students', auth(), wrap(async (req, res) => {
    const ok = req.user.role === 'admin'
        || req.user.role === 'teacher'
        || (req.user.role === 'director' && (hasPerm(req.user, 'students_view') || hasPerm(req.user, 'students_manage') || hasPerm(req.user, 'access_grant') || hasPerm(req.user, 'push_send')));
    if (!ok) return bad(res, 'आपको Students देखने की अनुमति नहीं है', 403);
    const role = normalizeRole(req.user.role);
    const [allUsers, feeDoc, allPays] = await Promise.all([db.all('users'), getClassFeesDoc(), db.all('payments').catch(() => [])]);
    const list = allUsers
        .filter((u) => u.role === 'student' && (role !== 'director' || userHasCourseAccess(req.user, u.course)))
        .sort((a, b) => (b.seq || 0) - (a.seq || 0));
    const isTeacher = role === 'teacher';
    const teacherCanSeeContacts = isTeacher && Boolean(req.user.canViewStudentContacts);
    const isTopStaff = role === 'admin' || role === 'director';
    const istToday = getIstNowParts().date;
    res.json({
        students: list.map((u) => {
            const p = pub(u);
            if (isTeacher && !teacherCanSeeContacts) {
                p.phone = u.phone ? '🔒 Hidden' : '';
                p.email = u.email ? '🔒 Hidden' : '';
                p.contactHidden = true;
            }
            p.admissionDate = u.admissionDate || String(u.createdAt || '').slice(0, 10);
            p.feeSummary = computeStudentFeeSummary(u, feeDoc.rules || [], allPays, istToday);
            if (isTopStaff) p.plainPassword = u.plainPassword || '';
            return p;
        })
    });
}));

app.post('/api/students', authStaffPerm('students_manage'), wrap(async (req, res) => {
    const pw = String(req.body.password || '');
    if (pw.length < 6) return bad(res, 'पासवर्ड कम से कम 6 अक्षर का रखें');
    const r = await buildStudent(req.body, null, { allowOptionalPhone: true, allowSharedContact: true, allowAnySession: true });
    if (r.error) return bad(res, r.error);
    const { seq, roll } = await nextRoll();
    const u = Object.assign({
        id: uid(), role: 'student', seq, roll, passHash: await hash(pw), plainPassword: pw,
        status: req.body.status === 'inactive' ? 'inactive' : 'active',
        specialNotice: str(req.body.specialNotice, 500),
        offlineDueFee: Math.max(0, Math.round(Number(req.body.offlineDueFee) || 0)),
        offlineDueNote: str(req.body.offlineDueNote, 200),
        unlockedLibrary: [], unlockedSeries: [], createdAt: new Date().toISOString()
    }, r.data);
    await db.insert('users', u);
    const outStu = pub(u);
    outStu.admissionDate = u.admissionDate;
    outStu.plainPassword = u.plainPassword;
    if (/^\d{10}$/.test(digits(u.phone))) sendStudentWelcomeWa(u, pw).catch(() => { });
    const istAdd = getIstNowParts();
    notifyStaffWa(`🎓 *नया Student Add (${istAdd.date} ${istAdd.time} IST)*\n\n👤 *नाम:* ${u.name}\n🆔 *Roll:* ${u.roll || '-'}\n📱 *मोबाइल:* ${u.phone || '-'}\n📚 *Class/Course:* ${u.course || '-'}\n📅 *Session:* ${u.sessionYear || '-'}\n✍️ *Added By:* ${req.user.name} (${req.user.role})`, u.course || '').catch(() => { });
    res.json({ student: outStu });
}));

app.put('/api/students/:id', authStaffPerm('students_manage'), wrap(async (req, res) => {
    const u = await db.get('users', req.params.id);
    if (!u || u.role !== 'student') return bad(res, 'Student नहीं मिला', 404);
    const prevPhone = digits(u.phone);
    const r = await buildStudent(req.body, u, { allowOptionalPhone: true, allowSharedContact: true });
    if (r.error) return bad(res, r.error);
    const nextStatus = req.body.status === 'inactive' ? 'inactive' : (req.body.status === 'active' ? 'active' : (u.status || 'active'));
    const patch = Object.assign(r.data, { status: nextStatus });
    if (req.body.specialNotice !== undefined) patch.specialNotice = str(req.body.specialNotice, 500);
    if (req.body.offlineDueFee !== undefined) patch.offlineDueFee = Math.max(0, Math.round(Number(req.body.offlineDueFee) || 0));
    if (req.body.offlineDueNote !== undefined) patch.offlineDueNote = str(req.body.offlineDueNote, 200);
    const pw = String(req.body.password || '');
    if (pw) { if (pw.length < 6) return bad(res, 'पासवर्ड कम से कम 6 अक्षर का रखें'); patch.passHash = await hash(pw); patch.plainPassword = pw; }
    await db.update('users', u.id, patch);
    const updated = await db.get('users', u.id);
    if (/^\d{10}$/.test(digits(updated.phone)) && digits(updated.phone) !== prevPhone) {
        sendStudentWelcomeWa(updated, updated.plainPassword || '').catch(() => { });
    }
    const outStu = pub(updated);
    outStu.admissionDate = updated.admissionDate || String(updated.createdAt || '').slice(0, 10);
    outStu.plainPassword = updated.plainPassword || '';
    res.json({ student: outStu });
}));

app.post('/api/students/bulk-update-batch', authStaffPerm('students_manage'), wrap(async (req, res) => {
    const studentIds = Array.isArray(req.body.studentIds) ? req.body.studentIds.map((x) => String(x)) : [];
    const sessionYear = str(req.body.sessionYear, 30);
    const course = str(req.body.course, 100);
    if (!studentIds.length || !sessionYear || !course) return bad(res, 'कृपया Students, Session Year और Class तीनों चुनें');
    let updated = 0;
    for (const sid of studentIds) {
        const u = await db.get('users', sid);
        if (!u || u.role !== 'student') continue;
        await db.update('users', u.id, { sessionYear, course });
        updated++;
    }
    res.json({ ok: true, updated });
}));

// Public Self-Update Page for Students with Missing Details (Strictly prevents overwriting existing fields)
function getMissingStudentFields(u) {
    const hasPhone = /^\d{10}$/.test(digits(u.phone));
    const hasEmail = Boolean(u.email && /^\S+@\S+\.\S+$/.test(u.email));
    const hasFather = Boolean(u.fatherName && u.fatherName.trim() !== '' && u.fatherName.trim() !== '-');
    const hasAddress = Boolean(u.address && u.address.trim() !== '');
    const needsProfile = !hasPhone || !hasFather || !hasAddress;
    return {
        needsProfile,
        missing: { phone: !hasPhone, email: !hasEmail, fatherName: !hasFather, address: !hasAddress }
    };
}

app.get('/api/public/incomplete-students', wrap(async (req, res) => {
    const users = await db.all('users');
    const list = users
        .filter((u) => normalizeRole(u.role) === 'student' && u.status !== 'inactive')
        .map((u) => {
            const st = getMissingStudentFields(u);
            if (!st.needsProfile) return null;
            return {
                id: u.id,
                name: u.name,
                roll: u.roll || '',
                course: u.course || '',
                sessionYear: u.sessionYear || '',
                missing: st.missing
            };
        })
        .filter(Boolean)
        .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
    res.json({ ok: true, students: list });
}));

app.post('/api/public/incomplete-students/:id', authLimit, wrap(async (req, res) => {
    const u = await db.get('users', req.params.id);
    if (!u || normalizeRole(u.role) !== 'student' || u.status === 'inactive') {
        return bad(res, 'Student नहीं मिला', 404);
    }
    const { missing } = getMissingStudentFields(u);
    const patch = {};
    const newPhone = digits(req.body.phone);
    const newEmail = str(req.body.email, 120).toLowerCase();
    const newFather = str(req.body.fatherName, 80);
    const newAddress = str(req.body.address, 250);

    // Never allow overwriting already-filled phone/email/fatherName/address
    if (missing.phone && newPhone) {
        if (!/^\d{10}$/.test(newPhone)) return bad(res, 'सही 10 अंकों का मोबाइल नंबर लिखें');
        patch.phone = newPhone;
    }
    if (missing.email && newEmail) {
        if (!/^\S+@\S+\.\S+$/.test(newEmail)) return bad(res, 'सही Email ID लिखें');
        if (envRoleForEmail(newEmail)) return bad(res, 'यह Email उपयोग नहीं कर सकते');
        patch.email = newEmail;
    }
    if (missing.fatherName && newFather && newFather !== '-') {
        patch.fatherName = newFather;
    }
    if (missing.address && newAddress) {
        patch.address = newAddress;
    }

    const finalPhone = patch.phone || digits(u.phone);
    const finalFather = patch.fatherName || (u.fatherName && u.fatherName !== '-' ? u.fatherName : '');
    const finalAddress = patch.address || (u.address || '');

    if (patch.email && !/^\d{10}$/.test(finalPhone)) {
        return bad(res, 'Email डालने पर 10 अंकों का मोबाइल नंबर डालना अनिवार्य है');
    }
    if (!/^\d{10}$/.test(finalPhone)) {
        return bad(res, 'कृपया अपना 10 अंकों का मोबाइल नंबर डालें');
    }
    if (!finalAddress && !finalFather) {
        return bad(res, 'पता खाली होने पर पिता का नाम (Father Name) डालना अनिवार्य है');
    }
    if (!Object.keys(patch).length) {
        return bad(res, 'कृपया कम से कम एक खाली जानकारी भरें');
    }

    // If default password was bbcc123 and phone was just added, set default password to phone last 6 digits if no custom password
    if (patch.phone && (!u.plainPassword || u.plainPassword === 'bbcc123')) {
        const defPw = patch.phone.slice(-6);
        patch.passHash = await hash(defPw);
        patch.plainPassword = defPw;
    }

    await db.update('users', u.id, patch);

    // Send WhatsApp portal login guide SMS on newly added mobile
    if (patch.phone) {
        const loginPw = patch.plainPassword || u.plainPassword || patch.phone.slice(-6);
        const waMsg = `🎓 *Bal Bharti Coaching Centre (BBCC)*\n\nनमस्ते *${u.name}* जी! आपका मोबाइल नंबर पोर्टल में सफलतापूर्वक जुड़ गया है। ✅\n\n🆔 *Student ID:* ${u.roll || '-'}\n📚 *Class:* ${u.course || '-'}\n🔐 *पासवर्ड:* ${loginPw}\n🌐 *पोर्टल लिंक:* https://balbharticoachingcenter.onrender.com/\n\n👉 *लॉगिन कैसे करें:*\n1. ऊपर दिए लिंक को खोलें\n2. *WhatsApp OTP* से या *Mobile + Password* डालकर लॉगिन करें\n3. अंदर जाकर आप अपना E-Library नोट्स, टेस्ट व फीस विवरण देख सकते हैं!`;
        sendWaNotificationSafe(patch.phone, waMsg).catch(() => { });
    }
    res.json({ ok: true, message: 'आपकी जानकारी सेव हो गई है और WhatsApp पर लॉगिन संदेश भेज दिया गया है ✅' });
}));

// Quick Status Toggle (Block / Unblock) + Notice + Offline Coaching Due Fee
app.put('/api/students/:id/admin-meta', authStaffPerm('students_manage'), wrap(async (req, res) => {
    const u = await db.get('users', req.params.id);
    if (!u || u.role !== 'student') return bad(res, 'Student नहीं मिला', 404);
    const patch = {};
    if (req.body.status === 'active' || req.body.status === 'inactive') patch.status = req.body.status;
    if (req.body.specialNotice !== undefined) patch.specialNotice = str(req.body.specialNotice, 500);
    if (req.body.offlineDueFee !== undefined) patch.offlineDueFee = Math.max(0, Math.round(Number(req.body.offlineDueFee) || 0));
    if (req.body.offlineDueNote !== undefined) patch.offlineDueNote = str(req.body.offlineDueNote, 200);
    await db.update('users', u.id, patch);
    res.json({ student: pub(await db.get('users', u.id)) });
}));

// Admin, Permitted Director & Teacher: Grant / Revoke Library Book or Series access for a student
app.put('/api/students/:id/access', authStaffPerm('access_grant', true), wrap(async (req, res) => {
    const u = await db.get('users', req.params.id);
    if (!u || u.role !== 'student') return bad(res, 'Student नहीं मिला', 404);
    const unlockedLibrary = Array.isArray(req.body.unlockedLibrary) ? req.body.unlockedLibrary.map((x) => String(x)) : (u.unlockedLibrary || []);
    const unlockedSeries = Array.isArray(req.body.unlockedSeries) ? req.body.unlockedSeries.map((x) => String(x)) : (u.unlockedSeries || []);
    await db.update('users', u.id, { unlockedLibrary, unlockedSeries });
    res.json({ student: pub(await db.get('users', u.id)) });
}));

app.post('/api/students/bulk-notice', authStaffPerm('students_manage'), wrap(async (req, res) => {
    const studentIds = Array.isArray(req.body.studentIds) ? req.body.studentIds.map((x) => String(x)) : [];
    const specialNotice = str(req.body.specialNotice, 500);
    if (!studentIds.length) return bad(res, 'कम से कम 1 Student चुनें');
    let updated = 0;
    for (const sid of studentIds) {
        const u = await db.get('users', sid);
        if (!u || u.role !== 'student') continue;
        await db.update('users', u.id, { specialNotice });
        updated++;
    }
    res.json({ ok: true, updated });
}));

app.post('/api/students/bulk-access', authStaffPerm('access_grant', true), wrap(async (req, res) => {
    const studentIds = Array.isArray(req.body.studentIds) ? req.body.studentIds.map((x) => String(x)) : [];
    const kind = req.body.kind === 'series' ? 'series' : 'library';
    const itemId = str(req.body.itemId, 80);
    if (!studentIds.length || !itemId) return bad(res, 'कृपया Students और E-Book/Series चुनें');
    const field = kind === 'series' ? 'unlockedSeries' : 'unlockedLibrary';
    let updated = 0;
    for (const sid of studentIds) {
        const u = await db.get('users', sid);
        if (!u || u.role !== 'student') continue;
        const arr = Array.isArray(u[field]) ? u[field].map((x) => String(x)) : [];
        if (!arr.includes(itemId)) {
            arr.push(itemId);
            await db.update('users', u.id, { [field]: arr });
        }
        updated++;
    }
    res.json({ ok: true, updated });
}));

app.delete('/api/students/:id', authStaffPerm('students_manage'), wrap(async (req, res) => {
    const u = await db.get('users', req.params.id);
    if (!u || u.role !== 'student') return bad(res, 'Student नहीं मिला', 404);
    await db.remove('users', u.id);
    for (const s of (await db.all('push_subs')).filter((x) => x.userId === u.id)) await db.remove('push_subs', s.id).catch(() => { });
    for (const t of (await db.all('fcm_tokens')).filter((x) => x.userId === u.id)) await db.remove('fcm_tokens', t.id).catch(() => { });
    for (const c of (await db.all('bharti_chats')).filter((x) => x.userId === u.id)) await db.remove('bharti_chats', c.id).catch(() => { });
    res.json({ ok: true });
}));

// ---- staff (teachers & directors) — Admin manages both; Director with teachers_manage manages teachers ONLY
app.get('/api/staff', authStaffPerm('teachers_manage'), wrap(async (req, res) => {
    const all = (await db.all('users')).map((u) => Object.assign({}, u, { role: normalizeRole(u.role) }));
    const filtered = req.user.role === 'admin'
        ? all.filter((u) => u.role === 'teacher' || u.role === 'director')
        : all.filter((u) => u.role === 'teacher');
    res.json({ staff: filtered.map(pub) });
}));

app.post('/api/staff', authStaffPerm('teachers_manage'), wrap(async (req, res) => {
    const reqRole = (req.body.role === 'director' || req.body.role === 'developer') ? 'director' : 'teacher';
    if (reqRole === 'director' && req.user.role !== 'admin') {
        return bad(res, 'सिर्फ Admin ही नया Director जोड़ सकते हैं', 403);
    }
    const role = reqRole;
    const name = str(req.body.name, 80);
    const email = str(req.body.email, 120).toLowerCase();
    const phone = digits(req.body.phone);
    let username = str(req.body.username, 40).toLowerCase();
    const pw = String(req.body.password || '');
    if (name.length < 2) return bad(res, 'नाम लिखें');
    if (phone && !/^\d{10}$/.test(phone)) return bad(res, 'सही 10 अंकों का मोबाइल नंबर लिखें');
    if (phone && await phoneTaken(phone, null)) return bad(res, 'यह मोबाइल नंबर पहले से किसी अकाउंट में दर्ज है');
    if (email && !/^\S+@\S+\.\S+$/.test(email)) return bad(res, 'सही Email पता लिखें');
    if (!email && !username) return bad(res, 'Email या Username ज़रूर लिखें');
    if (!username && email) {
        username = email.split('@')[0].replace(/[^a-z0-9_.]/g, '').slice(0, 24) + '_' + crypto.randomInt(100, 999);
    }
    if (!/^[a-z0-9_.]{3,40}$/.test(username)) return bad(res, 'Username (अंग्रेज़ी अक्षर/अंक, कम से कम 3) सही लिखें');
    if (!email && pw.length < 6) return bad(res, 'Email न होने पर कम से कम 6 अक्षर का पासवर्ड डालें');
    if (pw && pw.length < 6) return bad(res, 'पासवर्ड कम से कम 6 अक्षर का रखें');
    if (await db.findOne('users', { username })) return bad(res, 'यह username पहले से है');
    if (email && envRoleForEmail(email) && envRoleForEmail(email) !== role) return bad(res, 'यह Email किसी दूसरे Role के लिए आरक्षित है');
    if (email && await db.findOne('users', { email })) return bad(res, 'यह Email पहले से किसी अकाउंट में रजिस्टर है');
    const photoUrl = (req.body.photoData || req.body.photoUrl) ? await saveImageAsset(req.body.photoData || req.body.photoUrl, '') : '';
    const dirScope = role === 'director' ? normalizeDirectorCourseScope(req.body) : null;
    const u = {
        id: uid(), role, name, username, email, phone, photoUrl,
        passHash: pw ? await hash(pw) : '',
        status: 'active', unlockedLibrary: [], unlockedSeries: [],
        ...(role === 'teacher' ? { canViewStudentContacts: Boolean(req.body.canViewStudentContacts), canSendPush: req.body.canSendPush !== false } : {}),
        ...(role === 'director' ? { permissions: normalizeDirectorPerms(req.body.permissions), courseScope: dirScope.courseScope, assignedCourses: dirScope.assignedCourses } : {}),
        createdAt: new Date().toISOString()
    };
    await db.insert('users', u);
    res.json({ staff: pub(u) });
}));

app.put('/api/staff/:id', authStaffPerm('teachers_manage'), wrap(async (req, res) => {
    const u = await db.get('users', req.params.id);
    const curRole = u ? normalizeRole(u.role) : '';
    if (!u || (curRole !== 'teacher' && curRole !== 'director')) return bad(res, 'Staff नहीं मिला', 404);
    if (curRole === 'director' && req.user.role !== 'admin') {
        return bad(res, 'सिर्फ Admin ही Director सेटिंग्स बदल सकते हैं', 403);
    }
    const patch = { status: req.body.status === 'inactive' ? 'inactive' : (req.body.status === 'active' ? 'active' : (u.status || 'active')), role: curRole };
    const name = str(req.body.name, 80);
    if (name.length >= 2) patch.name = name;
    if (curRole === 'teacher') {
        if (req.body.canViewStudentContacts !== undefined) patch.canViewStudentContacts = Boolean(req.body.canViewStudentContacts);
        if (req.body.canSendPush !== undefined) patch.canSendPush = Boolean(req.body.canSendPush);
    }
    if (curRole === 'director') {
        if (req.body.permissions && typeof req.body.permissions === 'object') {
            patch.permissions = normalizeDirectorPerms(req.body.permissions);
        }
        if (req.body.courseScope !== undefined || req.body.assignedCourses !== undefined) {
            const ds = normalizeDirectorCourseScope(req.body, u);
            patch.courseScope = ds.courseScope;
            patch.assignedCourses = ds.assignedCourses;
        }
    }
    if (req.body.photoData !== undefined || req.body.photoUrl !== undefined) {
        patch.photoUrl = await saveImageAsset(req.body.photoData || req.body.photoUrl, u.photoUrl || '');
    }
    if (req.body.phone !== undefined) {
        const phone = digits(req.body.phone);
        if (phone && !/^\d{10}$/.test(phone)) return bad(res, 'सही 10 अंकों का मोबाइल नंबर लिखें');
        if (phone && await phoneTaken(phone, u.id)) return bad(res, 'यह मोबाइल नंबर पहले से किसी दूसरे अकाउंट में है');
        patch.phone = phone;
    }
    if (req.body.email !== undefined) {
        const email = str(req.body.email, 120).toLowerCase();
        if (email && !/^\S+@\S+\.\S+$/.test(email)) return bad(res, 'सही Email पता लिखें');
        if (email && envRoleForEmail(email) && envRoleForEmail(email) !== curRole) return bad(res, 'यह Email किसी दूसरे Role के लिए आरक्षित है');
        if (email) {
            const ex = await db.findOne('users', { email });
            if (ex && ex.id !== u.id) return bad(res, 'यह Email पहले से किसी दूसरे अकाउंट में है');
        }
        patch.email = email;
    }
    const pw = String(req.body.password || '');
    if (pw) { if (pw.length < 6) return bad(res, 'पासवर्ड कम से कम 6 अक्षर का रखें'); patch.passHash = await hash(pw); }
    await db.update('users', u.id, patch);
    res.json({ staff: pub(await db.get('users', u.id)) });
}));

app.delete('/api/staff/:id', authStaffPerm('teachers_manage'), wrap(async (req, res) => {
    const u = await db.get('users', req.params.id);
    const curRole = u ? normalizeRole(u.role) : '';
    if (!u || (curRole !== 'teacher' && curRole !== 'director')) return bad(res, 'Staff नहीं मिला', 404);
    if (curRole === 'director' && req.user.role !== 'admin') {
        return bad(res, 'सिर्फ Admin ही Director को हटा सकते हैं', 403);
    }
    await db.remove('users', u.id);
    res.json({ ok: true });
}));

app.get('/api/stats', auth('admin', 'teacher', 'director'), wrap(async (req, res) => {
    const [users, books, seriesList, enqs, pays, feeDoc] = await Promise.all([
        db.all('users'),
        db.all('library'),
        db.all('series'),
        db.all('enquiries'),
        db.all('payments').catch(() => []),
        getClassFeesDoc()
    ]);
    const n = (r) => users.filter((u) => normalizeRole(u.role) === r).length;
    const isDir = normalizeRole(req.user.role) === 'director';
    const allStu = users.filter((u) => normalizeRole(u.role) === 'student');
    const stuList = isDir ? allStu.filter((s) => userHasCourseAccess(req.user, s.course)) : allStu;
    const stuIdSet = new Set(stuList.map((s) => s.id));
    const scopedEnqs = isDir ? enqs.filter((e) => userHasCourseAccess(req.user, e.studentClass || e.course)) : enqs;
    const scopedPays = isDir ? pays.filter((p) => stuIdSet.has(p.userId)) : pays;
    const istToday = getIstNowParts().date;
    const stuDues = stuList.map((s) => computeStudentFeeSummary(s, feeDoc.rules || [], pays, istToday).effectiveDue);
    const totalDue = stuDues.reduce((acc, d) => acc + d, 0);
    const dueStudentsCount = stuDues.filter((d) => d > 0).length;
    const activeStudents = stuList.filter((s) => s.status !== 'inactive').length;
    const blockedStudents = stuList.filter((s) => s.status === 'inactive').length;
    const missingPhoneCount = stuList.filter((s) => s.status !== 'inactive' && !/^\d{10}$/.test(digits(s.phone))).length;
    const totalPaid = scopedPays.filter((p) => p.status === 'paid').reduce((acc, p) => acc + Math.max(0, Math.round(Number(p.amount) || 0)), 0);
    res.json({
        students: stuList.length,
        teachers: n('teacher'),
        directors: n('director'),
        library: books.length + seriesList.length,
        enquiries: scopedEnqs.length,
        totalPaid,
        totalDue,
        dueStudentsCount,
        activeStudents,
        blockedStudents,
        missingPhoneCount,
        courseScope: isDir ? (req.user.courseScope === 'selected' ? 'selected' : 'all') : 'all',
        assignedCourses: isDir && Array.isArray(req.user.assignedCourses) ? req.user.assignedCourses : []
    });
}));

// ---- public admission enquiry -> saves to DB + emails Admin & active Directors (no admin phone exposed)
app.post('/api/enquiry', authLimit, wrap(async (req, res) => {
    const name = str(req.body.name, 80);
    const phone = digits(req.body.phone);
    const studentClass = str(req.body.studentClass || req.body.course, 80);
    const sessionYear = str(req.body.sessionYear, 30) || '2026-2027';
    const address = str(req.body.address, 250);
    const message = str(req.body.message, 350);
    if (name.length < 2) return bad(res, 'कृपया अपना नाम लिखें');
    if (!/^\d{10}$/.test(phone)) return bad(res, 'कृपया 10 अंकों का सही मोबाइल नंबर लिखें');

    const enq = {
        id: uid(), name, phone, studentClass: studentClass || 'General Inquiry',
        sessionYear, address, message: message || 'Admission inquiry',
        createdAt: new Date().toISOString()
    };
    await db.insert('enquiries', enq);

    const ist = getIstNowParts();
    const recipients = await getAdminAndDirectorEmails();
    notifyStaffWa(`📩 *नई Admission Enquiry (${ist.date} ${ist.time} IST)*\n\n👤 *नाम:* ${name}\n📱 *मोबाइल:* ${phone}\n📚 *Class/Course:* ${enq.studentClass}\n📅 *Session:* ${sessionYear}\n🏠 *पता:* ${address || '-'}\n💬 *संदेश:* ${enq.message}`, enq.studentClass).then((sentCount) => {
        if (sentCount > 0) db.update('enquiries', enq.id, { waNotifiedAt: new Date().toISOString() }).catch(() => { });
    }).catch(() => { });
    const visitorWaMsg = `🙏 नमस्ते *${name}* जी!\nBal Bharti Coaching Centre (BBCC) में आपकी Enquiry सफलतापूर्वक दर्ज हो गई है। आपकी Enquiry डिटेल की जानकारी जल्द ही आपको अपडेट की जाएगी।\n\nअगर आपको अभी तुरंत जानकारी चाहिए तो रिप्लाई में नंबर लिखें:\n*1* — Director Sir का नंबर पाएं\n*2* — Call Back (आपको कॉल किया जाएगा)`;
    sendWaNotificationSafe(phone, visitorWaMsg).catch(() => { });
    for (const toMail of recipients) {
        sendBrevoEmail({
            to: toMail,
            subject: `📩 New BBCC Enquiry: ${name} (${phone})`,
            html: `<div style="font-family:system-ui,sans-serif;padding:18px;background:#0b1220;color:#f8fafc;border-radius:12px">
                <h2 style="color:#f5c542;margin-top:0">📩 New Coaching Enquiry</h2>
                <p><b>Student Name:</b> ${escHtml(name)}</p><p><b>Mobile:</b> ${escHtml(phone)}</p>
                <p><b>Class/Course:</b> ${escHtml(enq.studentClass)}</p><p><b>Message:</b> ${escHtml(enq.message)}</p>
                </div>`
        }).catch(() => { });
    }

    res.json({
        ok: true, enquiry: enq,
        message: `आपकी पूछताछ (${name}) सेव हो गई है और Admin/Director तक पहुँच गई है ✅`
    });
}));

app.get('/api/enquiries', authStaffPerm('enquiries', true), wrap(async (req, res) => {
    const isDir = normalizeRole(req.user.role) === 'director';
    const list = (await db.all('enquiries'))
        .filter((e) => !isDir || userHasCourseAccess(req.user, e.studentClass || e.course))
        .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    res.json({ enquiries: list });
}));

app.delete('/api/enquiries/:id', authStaffPerm('enquiries'), wrap(async (req, res) => {
    await db.remove('enquiries', req.params.id);
    res.json({ ok: true });
}));

// ---- Student Help & Complaints -> visible on Dashboard + Email alert
app.post('/api/complaints', auth(), wrap(async (req, res) => {
    const subject = str(req.body.subject, 120);
    const message = str(req.body.message, 600);
    if (subject.length < 2 || message.length < 4) return bad(res, 'कृपया विषय और अपनी समस्या/शिकायत विस्तार से लिखें');

    const comp = {
        id: 'cmp_' + uid(),
        userId: req.user.id,
        studentName: req.user.name,
        roll: req.user.roll || '',
        phone: req.user.phone || '',
        email: req.user.email || '',
        subject,
        message,
        status: 'open',
        adminReply: '',
        createdAt: new Date().toISOString()
    };
    await db.insert('complaints', comp);
    notifyStaffWa(`🆘 *नई छात्र शिकायत*\nछात्र: *${comp.studentName}* (${comp.roll || '-'})\nविषय: ${subject}\nसंदेश: ${message}`).catch(() => { });

    const ist = getIstNowParts();
    const recipients = await getAdminAndDirectorEmails();
    notifyStaffWa(`📩 *नई Admission Enquiry (${ist.date} ${ist.time} IST)*\n\n👤 *नाम:* ${name}\n📱 *मोबाइल:* ${phone}\n📚 *Class/Course:* ${enq.studentClass}\n💬 *संदेश:* ${enq.message}`).then((sentCount) => {
        if (sentCount > 0) db.update('enquiries', enq.id, { waNotifiedAt: new Date().toISOString() }).catch(() => { });
    }).catch(() => { });
    sendWaNotificationSafe(phone, `🙏 नमस्ते *${name}* जी! Bal Bharti Coaching Centre में आपकी Enquiry मिल गई है। हमारी टीम जल्द आपसे संपर्क करेगी।`).catch(() => { });
    for (const toMail of recipients) {
        sendBrevoEmail({
            to: toMail,
            subject: `🆘 Student Help/Complaint: ${comp.studentName} (${comp.roll || comp.phone || 'Student'})`,
            html: `<div style="font-family:system-ui,sans-serif;padding:20px;background:#0b1220;color:#f8fafc;border-radius:14px;border:1px solid #f59e0b">
                <h2 style="color:#f5c542;margin-top:0">🆘 New Student Help / Complaint</h2>
                <p><b>Student:</b> ${escHtml(comp.studentName)} ${comp.roll ? '(' + escHtml(comp.roll) + ')' : ''}</p>
                <p><b>Mobile:</b> ${escHtml(comp.phone || '-')} &bull; <b>Email:</b> ${escHtml(comp.email || '-')}</p>
                <p><b>Subject:</b> ${escHtml(comp.subject)}</p>
                <p style="background:rgba(255,255,255,0.06);padding:12px;border-radius:10px">${escHtml(comp.message)}</p>
            </div>`
        }).catch(() => { });
    }

    res.json({ ok: true, complaint: comp, message: 'आपकी शिकायत / मदद अनुरोध Admin व Director को भेज दिया गया है ✅' });
}));

app.get('/api/complaints', auth(), wrap(async (req, res) => {
    const all = (await db.all('complaints')).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    if (req.user.role === 'admin' || (req.user.role === 'director' && hasPerm(req.user, 'complaints'))) {
        return res.json({ complaints: all });
    }
    return res.json({ complaints: all.filter((c) => c.userId === req.user.id) });
}));

app.put('/api/complaints/:id', authStaffPerm('complaints'), wrap(async (req, res) => {
    const c = await db.get('complaints', req.params.id);
    if (!c) return bad(res, 'शिकायत नहीं मिली', 404);
    const patch = {
        status: req.body.status === 'resolved' ? 'resolved' : 'open',
        adminReply: req.body.adminReply !== undefined ? str(req.body.adminReply, 500) : (c.adminReply || ''),
        updatedAt: new Date().toISOString()
    };
    await db.update('complaints', c.id, patch);
    res.json({ ok: true, complaint: await db.get('complaints', c.id) });
}));

app.delete('/api/complaints/:id', authStaffPerm('complaints'), wrap(async (req, res) => {
    await db.remove('complaints', req.params.id);
    res.json({ ok: true });
}));

// ---- library (ONLY admin/permitted director/teacher can upload/edit; students CANNOT upload)
app.get('/api/library', auth(), wrap(async (req, res) => {
    const all = (await db.all('library')).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    const items = [];
    for (const it of all) {
        const unlocked = hasContentAccess(req.user, 'library', it);
        if (!studentMatchesCourseForLib(req.user, it, unlocked)) continue;
        const canDownload = unlocked && canUserDownload(req.user, it);
        const safe = {
            id: it.id, title: it.title, subject: it.subject || 'General', description: it.description || '',
            targetCourse: it.targetCourse || '',
            price: Math.max(0, Number(it.price) || 0), coverUrl: it.coverUrl || '',
            kind: it.kind, fileName: it.fileName || '', mime: it.mime || '', size: it.size || 0,
            downloadRoles: Array.isArray(it.downloadRoles) ? it.downloadRoles : ['admin', 'director', 'teacher'],
            downloadUsers: Array.isArray(it.downloadUsers) ? it.downloadUsers : [],
            byId: it.byId, byName: it.byName, byRole: it.byRole, createdAt: it.createdAt, unlocked, canDownload
        };
        if (unlocked) {
            if (it.fileId) safe.fileId = it.fileId;
            if (it.url) safe.url = it.url;
        }
        items.push(safe);
    }
    res.json({ items });
}));

app.post('/api/library', authStaffPerm('library_manage', true), wrap(async (req, res) => {
    const title = str(req.body.title, 120), subject = str(req.body.subject, 60), description = str(req.body.description, 350);
    if (title.length < 2) return bad(res, 'टाइटल लिखें');
    const price = Math.max(0, Math.round(Number(req.body.price) || 0));
    const f = req.body.file;
    let fileBuf = null, fileMime = '';
    if (f && f.data) {
        fileMime = str(f.mime, 100);
        if (!MIME_OK[fileMime]) return bad(res, 'यह फ़ाइल प्रकार अनुमत नहीं है (PDF, फोटो, Word, PPT, Excel, Text)');
        fileBuf = Buffer.from(String(f.data), 'base64');
        if (!fileBuf.length || fileBuf.length > MAX_FILE) return bad(res, 'फ़ाइल 7 MB से छोटी होनी चाहिए');
    }
    const coverUrl = await saveImageAsset(req.body.coverData || req.body.coverUrl, '');
    const dlPerms = normDownloadPerms(req.body);

    const targetCourse = str(req.body.targetCourse || req.body.course || '', 120);
    const item = {
        id: uid(), title, subject, description, targetCourse, price, coverUrl,
        downloadRoles: dlPerms.downloadRoles, downloadUsers: dlPerms.downloadUsers,
        byId: req.user.id, byName: req.user.name, byRole: req.user.role,
        createdAt: new Date().toISOString()
    };
    const link = str(req.body.link, 500);
    const validLink = /^https?:\/\/\S+$/i.test(link) ? link : '';
    if (!fileBuf && !validLink) return bad(res, 'सही लिंक (https://...) डालें या फ़ाइल चुनें');
    if (fileBuf) {
        const fid = uid();
        const extractedText = bharti.extractTextFromFileBuffer(fileBuf, fileMime, str(f.name, 120));
        await db.insert('files', { id: fid, name: str(f.name, 120) || 'file', mime: fileMime, size: fileBuf.length, isPublicAsset: false, extractedText, data: fileBuf.toString('base64') });
        Object.assign(item, { kind: 'file', fileId: fid, fileName: str(f.name, 120) || 'file', mime: fileMime, size: fileBuf.length });
    }
    if (validLink) {
        if (!fileBuf) item.kind = 'link';
        item.url = validLink;
    }
    await db.insert('library', item);
    notifyAllStudentsNewContent({ title: item.title, subject: item.subject, kindLabel: 'E-Book / Notes', byName: req.user.name });
    res.json({ item: Object.assign({}, item, { unlocked: true, canDownload: canUserDownload(req.user, item) }) });
}));

app.put('/api/library/:id', authStaffPerm('library_manage', true), wrap(async (req, res) => {
    const it = await db.get('library', req.params.id);
    if (!it) return bad(res, 'आइटम नहीं मिला', 404);
    if (req.user.role !== 'admin' && req.user.role !== 'director' && it.byId !== req.user.id) {
        return bad(res, 'आप सिर्फ अपना डाला हुआ E-Book एडिट कर सकते हैं', 403);
    }
    const patch = {};
    if (req.body.title !== undefined && str(req.body.title, 120).length >= 2) patch.title = str(req.body.title, 120);
    if (req.body.subject !== undefined) patch.subject = str(req.body.subject, 60) || 'General';
    if (req.body.description !== undefined) patch.description = str(req.body.description, 350);
    if (req.body.targetCourse !== undefined || req.body.course !== undefined) patch.targetCourse = str(req.body.targetCourse !== undefined ? req.body.targetCourse : req.body.course, 120);
    if (req.body.price !== undefined) patch.price = Math.max(0, Math.round(Number(req.body.price) || 0));
    if (req.body.coverData || req.body.coverUrl) {
        patch.coverUrl = await saveImageAsset(req.body.coverData || req.body.coverUrl, it.coverUrl || '');
    }
    if (req.body.downloadRoles !== undefined || req.body.downloadUsers !== undefined) {
        const dl = normDownloadPerms(req.body, it);
        patch.downloadRoles = dl.downloadRoles;
        patch.downloadUsers = dl.downloadUsers;
    }
    const f = req.body.file;
    const rawLink = req.body.link !== undefined ? str(req.body.link, 500) : undefined;
    const validLink = rawLink && /^https?:\/\/\S+$/i.test(rawLink) ? rawLink : '';
    if (f && f.data) {
        const mime = str(f.mime, 100);
        if (!MIME_OK[mime]) return bad(res, 'यह फ़ाइल प्रकार अनुमत नहीं है (PDF, फोटो, Word, PPT, Excel, Text)');
        const buf = Buffer.from(String(f.data), 'base64');
        if (!buf.length || buf.length > MAX_FILE) return bad(res, 'फ़ाइल 7 MB से छोटी होनी चाहिए');
        if (it.fileId) await db.remove('files', it.fileId).catch(() => { });
        const fid = uid();
        const extractedText = bharti.extractTextFromFileBuffer(buf, mime, str(f.name, 120));
        await db.insert('files', { id: fid, name: str(f.name, 120) || 'file', mime, size: buf.length, isPublicAsset: false, extractedText, data: buf.toString('base64') });
        Object.assign(patch, { kind: 'file', fileId: fid, fileName: str(f.name, 120) || 'file', mime, size: buf.length });
    }
    if (validLink) {
        patch.url = validLink;
        if (!patch.fileId && !it.fileId) patch.kind = 'link';
    } else if (rawLink === '' && (patch.fileId || it.fileId)) {
        patch.url = '';
    }
    patch.updatedAt = new Date().toISOString();
    await db.update('library', it.id, patch);
    const updated = await db.get('library', it.id);
    res.json({ ok: true, item: Object.assign({}, updated, { unlocked: true, canDownload: canUserDownload(req.user, updated) }) });
}));

app.delete('/api/library/:id', authStaffPerm('library_manage', true), wrap(async (req, res) => {
    const it = await db.get('library', req.params.id);
    if (!it) return bad(res, 'आइटम नहीं मिला', 404);
    if (req.user.role !== 'admin' && req.user.role !== 'director' && it.byId !== req.user.id) return bad(res, 'आप सिर्फ अपना डाला हुआ हटा सकते हैं', 403);
    if (it.fileId) await db.remove('files', it.fileId);
    if (it.coverUrl && String(it.coverUrl).startsWith('/api/media/')) await db.remove('files', String(it.coverUrl).split('/').pop()).catch(() => { });
    await db.remove('library', it.id);
    res.json({ ok: true });
}));

// ---- e-book series (Day-wise unlockable series by Admin/Permitted Director/Teacher)
app.get('/api/series', auth(), wrap(async (req, res) => {
    const isStaff = req.user.role === 'admin' || req.user.role === 'director' || req.user.role === 'teacher';
    const all = (await db.all('series')).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    const list = [];
    for (const s of all) {
        const unlocked = hasContentAccess(req.user, 'series', s);
        if (!studentMatchesCourseForLib(req.user, s, unlocked, true)) continue;
        const days = (Array.isArray(s.days) ? s.days : []).map((d) => {
            const isDayLocked = Boolean(d.locked);
            const dayUnlocked = isStaff || (unlocked && !isDayLocked);
            const canDownload = dayUnlocked && canUserDownload(req.user, s, d);
            const out = {
                id: d.id, dayNo: d.dayNo, title: d.title, date: d.date || '', kind: d.kind,
                fileName: d.fileName || '', mime: d.mime || '', size: d.size || 0,
                locked: isDayLocked, unlocked: dayUnlocked, canDownload,
                downloadRoles: Array.isArray(d.downloadRoles) ? d.downloadRoles : null,
                downloadUsers: Array.isArray(d.downloadUsers) ? d.downloadUsers : null
            };
            if (dayUnlocked) {
                if (d.fileId) out.fileId = d.fileId;
                if (d.url) out.url = d.url;
            }
            return out;
        });
        list.push({
            id: s.id, title: s.title, subject: s.subject || 'Series', description: s.description || '',
            targetCourse: s.targetCourse || '',
            price: Math.max(0, Number(s.price) || 0), coverUrl: s.coverUrl || '',
            downloadRoles: Array.isArray(s.downloadRoles) ? s.downloadRoles : ['admin', 'director', 'teacher'],
            downloadUsers: Array.isArray(s.downloadUsers) ? s.downloadUsers : [],
            byId: s.byId, byName: s.byName, byRole: s.byRole, createdAt: s.createdAt,
            days, unlocked, canDownload: unlocked && canUserDownload(req.user, s)
        });
    }
    res.json({ series: list });
}));

app.post('/api/series', authStaffPerm('library_manage', true), wrap(async (req, res) => {
    const title = str(req.body.title, 120), subject = str(req.body.subject, 60), description = str(req.body.description, 350);
    if (title.length < 2) return bad(res, 'सीरीज़ का नाम लिखें');
    const price = Math.max(0, Math.round(Number(req.body.price) || 0));
    const coverUrl = await saveImageAsset(req.body.coverData || req.body.coverUrl, '');
    const dl = normDownloadPerms(req.body);
    const targetCourse = str(req.body.targetCourse || req.body.course || '', 120);
    const s = {
        id: 'ser_' + uid(), title, subject: subject || 'E-Book Series', description, targetCourse, price, coverUrl,
        downloadRoles: dl.downloadRoles, downloadUsers: dl.downloadUsers,
        days: [], byId: req.user.id, byName: req.user.name, byRole: req.user.role,
        createdAt: new Date().toISOString()
    };
    await db.insert('series', s);
    notifyAllStudentsNewContent({ title: s.title, subject: s.subject, kindLabel: 'E-Book Series', byName: req.user.name });
    res.json({ series: Object.assign({}, s, { unlocked: true, canDownload: canUserDownload(req.user, s) }) });
}));

app.put('/api/series/:id', authStaffPerm('library_manage', true), wrap(async (req, res) => {
    const s = await db.get('series', req.params.id);
    if (!s) return bad(res, 'सीरीज़ नहीं मिली', 404);
    if (req.user.role !== 'admin' && req.user.role !== 'director' && s.byId !== req.user.id) return bad(res, 'आप सिर्फ अपनी सीरीज़ एडिट कर सकते हैं', 403);
    const patch = {};
    if (req.body.title !== undefined && str(req.body.title, 120).length >= 2) patch.title = str(req.body.title, 120);
    if (req.body.subject !== undefined) patch.subject = str(req.body.subject, 60) || 'E-Book Series';
    if (req.body.description !== undefined) patch.description = str(req.body.description, 350);
    if (req.body.targetCourse !== undefined || req.body.course !== undefined) patch.targetCourse = str(req.body.targetCourse !== undefined ? req.body.targetCourse : req.body.course, 120);
    if (req.body.price !== undefined) patch.price = Math.max(0, Math.round(Number(req.body.price) || 0));
    if (req.body.downloadRoles !== undefined || req.body.downloadUsers !== undefined) {
        const dl = normDownloadPerms(req.body, s);
        patch.downloadRoles = dl.downloadRoles;
        patch.downloadUsers = dl.downloadUsers;
    }
    if (req.body.coverData || req.body.coverUrl) {
        patch.coverUrl = await saveImageAsset(req.body.coverData || req.body.coverUrl, s.coverUrl || '');
    }
    patch.updatedAt = new Date().toISOString();
    await db.update('series', s.id, patch);
    res.json({ ok: true, series: Object.assign({}, await db.get('series', s.id), { unlocked: true }) });
}));

app.put('/api/series/:id/days/:dayId', authStaffPerm('library_manage', true), wrap(async (req, res) => {
    const s = await db.get('series', req.params.id);
    if (!s) return bad(res, 'सीरीज़ नहीं मिली', 404);
    if (req.user.role !== 'admin' && req.user.role !== 'director' && s.byId !== req.user.id) return bad(res, 'आप सिर्फ अपनी सीरीज़ संपादित कर सकते हैं', 403);
    const days = Array.isArray(s.days) ? s.days.slice() : [];
    const idx = days.findIndex((d) => d.id === req.params.dayId);
    if (idx === -1) return bad(res, 'Day नहीं मिला', 404);

    const cur = Object.assign({}, days[idx]);
    if (req.body.dayNo !== undefined) cur.dayNo = Number(req.body.dayNo) || cur.dayNo;
    if (req.body.title !== undefined && str(req.body.title, 120).length >= 2) cur.title = str(req.body.title, 120);
    if (req.body.date !== undefined) cur.date = str(req.body.date, 30);
    if (req.body.locked !== undefined) cur.locked = Boolean(req.body.locked);
    if (req.body.downloadRoles !== undefined || req.body.downloadUsers !== undefined) {
        const dl = normDownloadPerms(req.body, cur.downloadRoles ? cur : s);
        cur.downloadRoles = dl.downloadRoles;
        cur.downloadUsers = dl.downloadUsers;
    }

    const f = req.body.file;
    if (f && f.data) {
        const mime = str(f.mime, 100);
        if (!MIME_OK[mime]) return bad(res, 'यह फ़ाइल प्रकार अनुमत नहीं है');
        const buf = Buffer.from(String(f.data), 'base64');
        if (!buf.length || buf.length > MAX_FILE) return bad(res, 'फ़ाइल 7 MB से छोटी होनी चाहिए');
        if (cur.fileId) await db.remove('files', cur.fileId).catch(() => { });
        const fid = uid();
        const extractedText = bharti.extractTextFromFileBuffer(buf, mime, str(f.name, 120));
        await db.insert('files', { id: fid, name: str(f.name, 120) || 'notes', mime, size: buf.length, isPublicAsset: false, extractedText, data: buf.toString('base64') });
        cur.kind = 'file'; cur.fileId = fid; cur.fileName = str(f.name, 120) || 'notes'; cur.mime = mime; cur.size = buf.length;
        delete cur.url;
    } else if (req.body.link && /^https?:\/\/\S+$/i.test(str(req.body.link, 500))) {
        if (cur.fileId) await db.remove('files', cur.fileId).catch(() => { });
        cur.kind = 'link'; cur.url = str(req.body.link, 500);
        delete cur.fileId; delete cur.fileName; delete cur.mime; delete cur.size;
    }

    days[idx] = cur;
    days.sort((a, b) => (a.dayNo || 0) - (b.dayNo || 0));
    await db.update('series', s.id, { days });
    res.json({ ok: true, day: cur });
}));

app.post('/api/series/:id/days', authStaffPerm('library_manage', true), wrap(async (req, res) => {
    const s = await db.get('series', req.params.id);
    if (!s) return bad(res, 'सीरीज़ नहीं मिली', 404);
    if (req.user.role !== 'admin' && req.user.role !== 'director' && s.byId !== req.user.id) return bad(res, 'आप सिर्फ अपनी सीरीज़ में Day जोड़ सकते हैं', 403);
    const title = str(req.body.title, 120);
    if (title.length < 2) return bad(res, 'अध्याय / Day का नाम लिखें');
    const days = Array.isArray(s.days) ? s.days.slice() : [];
    const dayNo = Number(req.body.dayNo) || (days.length + 1);
    const date = str(req.body.date, 30);
    const dObj = { id: 'day_' + uid(), dayNo, title, date, locked: Boolean(req.body.locked) };
    if (req.body.downloadRoles !== undefined || req.body.downloadUsers !== undefined) {
        const dl = normDownloadPerms(req.body, s);
        dObj.downloadRoles = dl.downloadRoles;
        dObj.downloadUsers = dl.downloadUsers;
    }

    const f = req.body.file;
    if (f && f.data) {
        const mime = str(f.mime, 100);
        if (!MIME_OK[mime]) return bad(res, 'यह फ़ाइल प्रकार अनुमत नहीं है');
        const buf = Buffer.from(String(f.data), 'base64');
        if (!buf.length || buf.length > MAX_FILE) return bad(res, 'फ़ाइल 7 MB से छोटी होनी चाहिए');
        const fid = uid();
        const extractedText = bharti.extractTextFromFileBuffer(buf, mime, str(f.name, 120));
        await db.insert('files', { id: fid, name: str(f.name, 120) || 'notes', mime, size: buf.length, isPublicAsset: false, extractedText, data: buf.toString('base64') });
        Object.assign(dObj, { kind: 'file', fileId: fid, fileName: str(f.name, 120) || 'notes', mime, size: buf.length });
    } else {
        const link = str(req.body.link, 500);
        if (!/^https?:\/\/\S+$/i.test(link)) return bad(res, 'सही लिंक (https://...) डालें या फ़ाइल चुनें');
        Object.assign(dObj, { kind: 'link', url: link });
    }
    days.push(dObj);
    days.sort((a, b) => (a.dayNo || 0) - (b.dayNo || 0));
    await db.update('series', s.id, { days });
    notifyAllStudentsNewContent({ title: `${s.title} — Day ${dObj.dayNo}: ${dObj.title}`, subject: s.subject, kindLabel: 'Series Notes / PDF', byName: req.user.name });
    res.json({ ok: true, day: dObj });
}));

app.delete('/api/series/:id/days/:dayId', authStaffPerm('library_manage', true), wrap(async (req, res) => {
    const s = await db.get('series', req.params.id);
    if (!s) return bad(res, 'सीरीज़ नहीं मिली', 404);
    if (req.user.role !== 'admin' && req.user.role !== 'director' && s.byId !== req.user.id) return bad(res, 'आप सिर्फ अपनी सीरीज़ संपादित कर सकते हैं', 403);
    const days = Array.isArray(s.days) ? s.days : [];
    const target = days.find((d) => d.id === req.params.dayId);
    if (target && target.fileId) await db.remove('files', target.fileId);
    await db.update('series', s.id, { days: days.filter((d) => d.id !== req.params.dayId) });
    res.json({ ok: true });
}));

app.delete('/api/series/:id', authStaffPerm('library_manage', true), wrap(async (req, res) => {
    const s = await db.get('series', req.params.id);
    if (!s) return bad(res, 'सीरीज़ नहीं मिली', 404);
    if (req.user.role !== 'admin' && req.user.role !== 'director' && s.byId !== req.user.id) return bad(res, 'आप सिर्फ अपनी सीरीज़ हटा सकते हैं', 403);
    for (const d of (Array.isArray(s.days) ? s.days : [])) {
        if (d.fileId) await db.remove('files', d.fileId);
    }
    await db.remove('series', s.id);
    res.json({ ok: true });
}));

// ---- protected file links (enforces Student Unlock / Day Lock / Per-item Download Permissions)
app.get('/api/files/:id/link', auth(), wrap(async (req, res) => {
    const fid = req.params.id;
    const f = await db.get('files', fid);
    if (!f) return bad(res, 'File नहीं मिली', 404);
    const libItem = await db.findOne('library', { fileId: fid });
    let parentDoc = libItem || null;
    let parentDay = null;
    if (!parentDoc) {
        const allSeries = await db.all('series');
        for (const s of allSeries) {
            const d = Array.isArray(s.days) ? s.days.find((x) => x.fileId === fid) : null;
            if (d) { parentDoc = s; parentDay = d; break; }
        }
    }
    if (req.user.role === 'student') {
        let allowed = false;
        if (libItem) allowed = hasContentAccess(req.user, 'library', libItem);
        else if (parentDoc && parentDay) {
            if (parentDay.locked) return bad(res, 'यह Day अभी Admin / Teacher द्वारा लॉक किया गया है 🔒', 403);
            allowed = hasContentAccess(req.user, 'series', parentDoc);
        }
        if (!allowed) return bad(res, 'यह फ़ाइल लॉक्ड है! इसे पढ़ने के लिए पहले अनलॉक/भुगतान करें।', 403);
    }
    const canDownload = parentDoc ? canUserDownload(req.user, parentDoc, parentDay) : (req.user.role !== 'student');
    const k = jwt.sign({ f: fid, dl: canDownload }, JWT_SECRET, { expiresIn: '2m' });
    res.json({ url: `/api/files/${fid}?k=${k}`, canDownload });
}));

app.get('/api/files/:id', wrap(async (req, res) => {
    let payload;
    try { payload = jwt.verify(String(req.query.k || ''), JWT_SECRET); if (payload.f !== req.params.id) throw new Error('x'); }
    catch (e) { return bad(res, 'Link expired', 401); }
    const f = await db.get('files', req.params.id);
    if (!f) return bad(res, 'File नहीं मिली', 404);
    const allowDownload = Boolean(payload && payload.dl);
    const forceDownload = allowDownload && req.query.download === '1';
    const inline = !forceDownload && (!allowDownload || f.mime === 'application/pdf' || f.mime.startsWith('image/'));
    res.setHeader('Content-Type', f.mime);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (!allowDownload) res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.name)}`);
    res.send(Buffer.from(f.data, 'base64'));
}));

// ---- Transaction History: own transactions per user (/api/payments/my) + Admin/Director per-user lookup (/api/payments)
app.get('/api/payments/my', auth(), wrap(async (req, res) => {
    const list = (await db.all('payments'))
        .filter((p) => p.userId === req.user.id)
        .sort((a, b) => String(b.paidAt || b.createdAt).localeCompare(String(a.paidAt || a.createdAt)));
    res.json({ payments: list });
}));

app.get('/api/payments', authStaffPerm('payments_view'), wrap(async (req, res) => {
    const filterUid = str(req.query.userId, 80);
    let list = (await db.all('payments')).sort((a, b) => String(b.paidAt || b.createdAt).localeCompare(String(a.paidAt || a.createdAt)));
    if (normalizeRole(req.user.role) === 'director' && req.user.courseScope === 'selected') {
        const users = await db.all('users');
        const allowedStuIds = new Set(users.filter((u) => normalizeRole(u.role) === 'student' && userHasCourseAccess(req.user, u.course)).map((u) => u.id));
        list = list.filter((p) => allowedStuIds.has(p.userId));
    }
    if (filterUid) list = list.filter((p) => p.userId === filterUid);
    res.json({ payments: list });
}));

// ---- Class Fees Config, Monthly Auto-Calculation Ledger, Manual & Admin/Director Fee Payments & Reminders
app.get('/api/class-fees', auth(), wrap(async (req, res) => {
    const doc = await getClassFeesDoc();
    res.json({ rules: doc.rules || [] });
}));

app.post('/api/class-fees', authStaffPerm('students_manage'), wrap(async (req, res) => {
    const sessionYear = str(req.body.sessionYear, 30) || '2026-2027';
    const course = str(req.body.course, 100);
    const monthlyFee = Math.max(0, Math.round(Number(req.body.monthlyFee) || 0));
    if (!course) return bad(res, 'Class / Course चुनें');
    if (monthlyFee <= 0) return bad(res, 'सही Monthly Fee (₹) लिखें');
    if (normalizeRole(req.user.role) === 'director' && !userHasCourseAccess(req.user, course)) {
        return bad(res, 'आपको इस Class की फीस सेट करने की अनुमति नहीं है', 403);
    }
    const doc = await getClassFeesDoc();
    const rules = Array.isArray(doc.rules) ? doc.rules.slice() : [];
    const idx = rules.findIndex((r) => String(r.course || '').trim().toLowerCase() === course.toLowerCase() && String(r.sessionYear || '').trim().toLowerCase() === sessionYear.toLowerCase());
    const entry = {
        id: idx >= 0 ? rules[idx].id : ('cf_' + uid()),
        sessionYear,
        course,
        monthlyFee,
        updatedBy: req.user.name || req.user.role,
        updatedAt: new Date().toISOString()
    };
    if (idx >= 0) rules[idx] = entry;
    else rules.unshift(entry);
    await db.upsert('settings', 'class_fees', { id: 'class_fees', rules });
    res.json({ ok: true, rule: entry, rules });
}));

app.delete('/api/class-fees/:id', authStaffPerm('students_manage'), wrap(async (req, res) => {
    const doc = await getClassFeesDoc();
    const rules = (doc.rules || []).filter((r) => r.id !== req.params.id);
    await db.upsert('settings', 'class_fees', { id: 'class_fees', rules });
    res.json({ ok: true, rules });
}));

app.get('/api/fees/ledger', auth(), wrap(async (req, res) => {
    const role = normalizeRole(req.user.role);
    const ok = role === 'admin' || (role === 'director' && (hasPerm(req.user, 'students_view') || hasPerm(req.user, 'students_manage') || hasPerm(req.user, 'payments_view')));
    if (!ok) return bad(res, 'आपको Fee Ledger देखने की अनुमति नहीं है', 403);
    const [users, pays, feeDoc] = await Promise.all([db.all('users'), db.all('payments').catch(() => []), getClassFeesDoc()]);
    const studentsRaw = users.filter((u) => normalizeRole(u.role) === 'student' && (role !== 'director' || userHasCourseAccess(req.user, u.course)))
        .sort((a, b) => (b.seq || 0) - (a.seq || 0));
    const istToday = getIstNowParts().date;
    const students = studentsRaw.map((u) => {
        const p = pub(u);
        p.feeSummary = computeStudentFeeSummary(u, feeDoc.rules || [], pays, istToday);
        return p;
    });
    const stuIdSet = new Set(students.map((s) => s.id));
    const pendingManualPayments = pays
        .filter((p) => p.status === 'pending' && p.isManualSubmission && (role === 'admin' || stuIdSet.has(p.userId)))
        .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
    res.json({ rules: feeDoc.rules || [], students, pendingManualPayments });
}));

app.post('/api/fees/record-payment', authStaffPerm('students_manage'), wrap(async (req, res) => {
    const userId = str(req.body.userId, 80);
    const amount = Math.max(0, Math.round(Number(req.body.amount) || 0));
    const paymentMode = req.body.paymentMode === 'Online' ? 'Online' : 'Cash';
    const paidToName = str(req.body.paidToName, 100);
    const note = str(req.body.note, 200);
    const paidDate = str(req.body.paidDate, 30);
    if (!userId) return bad(res, 'Student चुनें');
    if (amount <= 0) return bad(res, 'सही राशि (₹) लिखें');
    if (!paidToName) return bad(res, 'किसको जमा किया / किसने लिया (नाम) लिखें');
    const stu = await db.get('users', userId);
    if (!stu || normalizeRole(stu.role) !== 'student') return bad(res, 'Student नहीं मिला', 404);
    if (normalizeRole(req.user.role) === 'director' && !userHasCourseAccess(req.user, stu.course)) {
        return bad(res, 'इस Student के लिए अनुमति नहीं है', 403);
    }
    const nowIso = paidDate && /^\d{4}-\d{2}-\d{2}$/.test(paidDate) ? `${paidDate}T12:00:00.000Z` : new Date().toISOString();
    const payId = 'fee_' + uid();
    const title = note ? `Class Fee: ${note}` : `Coaching Fee (${paymentMode})`;
    const payDoc = {
        id: payId,
        userId: stu.id,
        userName: stu.name,
        userRoll: stu.roll || '',
        kind: 'monthly_fee',
        title,
        amount,
        paymentMode,
        paidToName,
        recordedBy: `${req.user.name || req.user.role} (${req.user.role})`,
        paymentId: payId,
        status: 'paid',
        paidAt: nowIso,
        createdAt: new Date().toISOString()
    };
    await db.insert('payments', payDoc);
    const rem = Math.max(0, (Number(stu.offlineDueFee) || 0) - amount);
    const prevNotices = Array.isArray(stu.autoNotices) ? stu.autoNotices : [];
    const newNotice = {
        id: 'pn_' + uid(),
        title: `${title} — Paid to ${paidToName}`,
        amount,
        paymentId: payId,
        kind: 'monthly_fee',
        createdAt: new Date().toISOString()
    };
    await db.update('users', stu.id, {
        offlineDueFee: rem,
        autoNotices: [newNotice, ...prevNotices].slice(0, 25),
        ...(rem === 0 ? { offlineDueNote: '' } : {})
    });
    if (stu.phone && /^\d{10}$/.test(digits(stu.phone))) {
        sendWaNotificationSafe(stu.phone, `✅ *फीस रसीद — BBCC Skill Hub*\nनमस्ते *${stu.name}* (${stu.roll || '-'}),\nआपकी *₹${amount}* फीस (${paymentMode}) जमा हो गई है।\n👤 *प्राप्तकर्ता (Paid To):* ${paidToName}\n📝 *विवरण:* ${title}\n🆔 *Receipt ID:* ${payId}`).catch(() => { });
        sendPushNotificationToUsers({
            userIds: [stu.id],
            targetPhones: [digits(stu.phone)],
            title: `✅ ₹${amount} Fee Receipt`,
            body: `${paymentMode} payment received by ${paidToName}.`,
            url: '/#/payments'
        }).catch(() => { });
    }
    res.json({ ok: true, payment: payDoc });
}));

app.post('/api/fees/student-manual-payment', auth(), wrap(async (req, res) => {
    if (normalizeRole(req.user.role) !== 'student') return bad(res, 'केवल Student ही Manual Payment सबमिट कर सकते हैं', 403);
    const amount = Math.max(0, Math.round(Number(req.body.amount) || 0));
    const paymentMode = req.body.paymentMode === 'Online' ? 'Online' : 'Cash';
    const paidToName = str(req.body.paidToName, 100);
    const note = str(req.body.note, 200);
    const paidDate = str(req.body.paidDate, 30);
    if (amount <= 0) return bad(res, 'सही राशि (₹) लिखें');
    if (!paidToName) return bad(res, 'किसको भुगतान किया (नाम) लिखें');
    const payId = 'mfee_' + uid();
    const nowIso = paidDate && /^\d{4}-\d{2}-\d{2}$/.test(paidDate) ? `${paidDate}T12:00:00.000Z` : new Date().toISOString();
    const title = note ? `Manual Fee: ${note}` : `Manual Fee (${paymentMode})`;
    const payDoc = {
        id: payId,
        userId: req.user.id,
        userName: req.user.name,
        userRoll: req.user.roll || '',
        kind: 'manual_fee',
        title,
        amount,
        paymentMode,
        paidToName,
        isManualSubmission: true,
        status: 'pending',
        paidAt: nowIso,
        createdAt: new Date().toISOString()
    };
    await db.insert('payments', payDoc);
    notifyStaffWa(`💵 *Manual Fee Verification Request*\n\n👤 *Student:* ${req.user.name} (${req.user.roll || '-'})\n📚 *Class:* ${req.user.course || '-'}\n💰 *Amount:* ₹${amount} (${paymentMode})\n🤝 *Paid To:* ${paidToName}\n📝 *Note:* ${note || '-'}\n\n👉 Admin/Director #/fees में जाकर Approve करें।`, req.user.course || '').catch(() => { });
    res.json({ ok: true, payment: payDoc, message: 'आपका Manual Payment सबमिट हो गया है — Admin/Director के Verify करते ही जुड़ जाएगा ✅' });
}));

app.post('/api/fees/manual-payment/:id/decide', authStaffPerm('students_manage'), wrap(async (req, res) => {
    const pay = await db.get('payments', req.params.id);
    if (!pay) return bad(res, 'Payment record नहीं मिला', 404);
    if (pay.status !== 'pending') return bad(res, 'यह भुगतान पहले ही प्रोसेस हो चुका है');
    const action = req.body.action === 'reject' ? 'reject' : 'approve';
    const stu = await db.get('users', pay.userId);
    if (stu && normalizeRole(req.user.role) === 'director' && !userHasCourseAccess(req.user, stu.course)) {
        return bad(res, 'इस Student के लिए अनुमति नहीं है', 403);
    }
    if (action === 'reject') {
        await db.update('payments', pay.id, { status: 'cancelled', cancelledAt: new Date().toISOString(), decidedBy: req.user.name || req.user.role });
        if (stu) {
            sendPushNotificationToUsers({
                userIds: [stu.id],
                targetPhones: stu.phone ? [digits(stu.phone)] : [],
                title: `❌ Manual Fee Rejected (₹${pay.amount})`,
                body: `कृपया Office/Admin से संपर्क करें।`,
                url: '/#/payments'
            }).catch(() => { });
        }
        return res.json({ ok: true, status: 'cancelled' });
    }
    await db.update('payments', pay.id, {
        status: 'paid',
        paymentId: pay.id,
        recordedBy: `${req.user.name || req.user.role} (Verified)`,
        paidAt: pay.paidAt || new Date().toISOString()
    });
    if (stu) {
        const rem = Math.max(0, (Number(stu.offlineDueFee) || 0) - (Number(pay.amount) || 0));
        const prevNotices = Array.isArray(stu.autoNotices) ? stu.autoNotices : [];
        const newNotice = {
            id: 'pn_' + uid(),
            title: `${pay.title} — Paid to ${pay.paidToName || '-'}`,
            amount: Number(pay.amount) || 0,
            paymentId: pay.id,
            kind: pay.kind,
            createdAt: new Date().toISOString()
        };
        await db.update('users', stu.id, { offlineDueFee: rem, autoNotices: [newNotice, ...prevNotices].slice(0, 25), ...(rem === 0 ? { offlineDueNote: '' } : {}) });
        if (stu.phone && /^\d{10}$/.test(digits(stu.phone))) {
            sendWaNotificationSafe(stu.phone, `✅ *फीस रसीद (Verified) — BBCC Skill Hub*\nनमस्ते *${stu.name}*,\nआपका *₹${pay.amount}* (${pay.paymentMode || 'Cash'}) भुगतान वेरीफाई हो गया है।\n🤝 *Paid To:* ${pay.paidToName || '-'}\n🆔 *Receipt ID:* ${pay.id}`).catch(() => { });
        }
        sendPushNotificationToUsers({
            userIds: [stu.id],
            targetPhones: stu.phone ? [digits(stu.phone)] : [],
            title: `✅ ₹${pay.amount} Fee Verified!`,
            body: `आपका Manual Payment वेरीफाई होकर Transactions में जुड़ गया है।`,
            url: '/#/payments'
        }).catch(() => { });
    }
    res.json({ ok: true, status: 'paid' });
}));

app.post('/api/fees/remind', authStaffPerm('students_manage'), wrap(async (req, res) => {
    const targetUserId = str(req.body.userId, 80);
    const filterSession = str(req.body.sessionYear, 30);
    const filterCourse = str(req.body.course, 100);
    const [users, pays, feeDoc] = await Promise.all([db.all('users'), db.all('payments').catch(() => []), getClassFeesDoc()]);
    const isDir = normalizeRole(req.user.role) === 'director';
    const istToday = getIstNowParts().date;
    let targets = users.filter((u) => normalizeRole(u.role) === 'student' && u.status !== 'inactive' && (!isDir || userHasCourseAccess(req.user, u.course)));
    if (targetUserId) targets = targets.filter((u) => u.id === targetUserId);
    if (filterSession) targets = targets.filter((u) => String(u.sessionYear || '').trim() === filterSession);
    if (filterCourse) targets = targets.filter((u) => String(u.course || '').trim() === filterCourse);
    let sentCount = 0;
    for (const stu of targets) {
        const fs = computeStudentFeeSummary(stu, feeDoc.rules || [], pays, istToday);
        if (fs.effectiveDue <= 0) continue;
        const ph = digits(stu.phone);
        const msg = `💰 *फीस रिमाइंडर — BBCC Skill Hub*\nनमस्ते *${stu.name}* (${stu.roll || '-'}),\n📚 *Class:* ${stu.course || '-'} (${stu.sessionYear || '-'})\n📅 *Admission:* ${fs.admissionDate}\n💳 *कुल बकाया फीस:* *₹${fs.effectiveDue}*\n\nकृपया समय पर अपनी फीस जमा करें या ऐप से Pay करें:\nhttps://balbharticoachingcenter.onrender.com/#/payments`;
        if (/^\d{10}$/.test(ph)) sendWaNotificationSafe(ph, msg).catch(() => { });
        sendPushNotificationToUsers({
            userIds: [stu.id],
            targetPhones: /^\d{10}$/.test(ph) ? [ph] : [],
            title: `💰 बकाया फीस अलर्ट: ₹${fs.effectiveDue}`,
            body: `${stu.course || 'Class'} की बकाया फीस ₹${fs.effectiveDue} जल्द जमा करें।`,
            url: '/#/payments'
        }).catch(() => { });
        sentCount++;
    }
    res.json({ ok: true, sentCount, message: `✅ ${sentCount} छात्रों को Fee Reminder (WhatsApp + Push) भेजा गया` });
}));

// ---- Admin Dual Database Storage Inspector & Cleaner (MongoDB + JSON File + Optional Astra DB)
async function getAstraConfig() {
    const endpoint = (process.env.ASTRA_DB_API_ENDPOINT || '').trim().replace(/\/$/, '');
    const token = (process.env.ASTRA_DB_APPLICATION_TOKEN || '').trim();
    const keyspace = (process.env.ASTRA_DB_NAMESPACE || process.env.ASTRA_DB_KEYSPACE || 'default_keyspace').trim();
    return { configured: Boolean(endpoint && token), endpoint, token, keyspace };
}

app.get('/api/admin/db-stats', authStaffPerm('database_manage'), wrap(async (req, res) => {
    await purgeExpiredChats();
    const databases = [];
    // 1. Primary / MongoDB
    if (mongo) {
        const cols = [];
        let totalRecords = 0, totalBytes = 0;
        for (const name of COLS) {
            const c = col(name);
            const count = await c.countDocuments();
            let bytes = 0;
            try {
                const docs = await c.find({}, NOID).toArray();
                bytes = Buffer.byteLength(JSON.stringify(docs), 'utf8');
            } catch (e) { /* ignore */ }
            totalRecords += count;
            totalBytes += bytes;
            cols.push({ name, count, bytes });
        }
        databases.push({ id: 'mongodb', name: 'MongoDB Atlas (Primary)', active: true, collections: cols, totalRecords, totalBytes });
    } else {
        databases.push({ id: 'mongodb', name: 'MongoDB Atlas', active: false, collections: [], totalRecords: 0, totalBytes: 0 });
    }

    // 2. Local JSON Store (data/db.json)
    let jsonMem = mem;
    let jsonExists = !mongo;
    let jsonFileBytes = 0;
    try {
        if (fs.existsSync(FILE)) {
            const raw = fs.readFileSync(FILE, 'utf8');
            jsonFileBytes = Buffer.byteLength(raw, 'utf8');
            jsonMem = JSON.parse(raw);
            jsonExists = true;
        }
    } catch (e) { /* ignore */ }
    const jsonCols = [];
    let jRec = 0, jBytes = 0;
    for (const name of COLS) {
        const arr = Array.isArray(jsonMem[name]) ? jsonMem[name] : [];
        const b = Buffer.byteLength(JSON.stringify(arr), 'utf8');
        jRec += arr.length;
        jBytes += b;
        jsonCols.push({ name, count: arr.length, bytes: b });
    }
    databases.push({ id: 'json', name: 'Local JSON Database (data/db.json)', active: jsonExists, collections: jsonCols, totalRecords: jRec, totalBytes: Math.max(jBytes, jsonFileBytes) });

    // 3. DataStax Astra DB (if configured in environment)
    const astra = await getAstraConfig();
    if (astra.configured) {
        const aCols = [];
        let aRec = 0;
        try {
            const r = await fetch(`${astra.endpoint}/api/json/v1/${astra.keyspace}`, {
                method: 'POST',
                headers: { Token: astra.token, 'Content-Type': 'application/json' },
                body: JSON.stringify({ findCollections: { options: { explain: false } } })
            });
            const d = await r.json().catch(() => ({}));
            const names = (d.status && Array.isArray(d.status.collections)) ? d.status.collections : [];
            for (const cname of names) {
                let cnt = 0;
                try {
                    const cr = await fetch(`${astra.endpoint}/api/json/v1/${astra.keyspace}/${cname}`, {
                        method: 'POST',
                        headers: { Token: astra.token, 'Content-Type': 'application/json' },
                        body: JSON.stringify({ countDocuments: {} })
                    });
                    const cd = await cr.json().catch(() => ({}));
                    cnt = (cd.status && typeof cd.status.count === 'number') ? cd.status.count : 0;
                } catch (e) { /* ignore */ }
                aRec += cnt;
                aCols.push({ name: cname, count: cnt, bytes: cnt * 512 });
            }
        } catch (e) { /* ignore */ }
        databases.push({ id: 'astra', name: 'DataStax Astra DB', active: true, collections: aCols, totalRecords: aRec, totalBytes: aRec * 512 });
    }

    res.json({ databases });
}));

app.post('/api/admin/purge-chats', authStaffPerm('database_manage'), wrap(async (req, res) => {
    await purgeExpiredChats(true);
    res.json({ ok: true, message: '24 घंटे से पुरानी सभी चैट हिस्ट्री डेटाबेस से डिलीट कर दी गई है ✅' });
}));

app.post('/api/admin/db-clear', authStaffPerm('database_manage'), wrap(async (req, res) => {
    const target = ['mongodb', 'json', 'astra', 'all'].includes(req.body.dbTarget) ? req.body.dbTarget : 'all';
    const rawCols = Array.isArray(req.body.collections) ? req.body.collections : [];
    const safeCols = rawCols.map((c) => str(c, 60)).filter(Boolean);
    if (!safeCols.length) return bad(res, 'कम से कम 1 कलेक्शन चुनें');

    let cleared = 0;
    if ((target === 'mongodb' || target === 'all') && mongo) {
        for (const name of safeCols) {
            if (!COLS.includes(name)) continue;
            if (name === 'users') {
                const r = await col('users').deleteMany({ id: { $ne: req.user.id }, role: { $ne: 'admin' } });
                cleared += r.deletedCount || 0;
            } else {
                const r = await col(name).deleteMany({});
                cleared += r.deletedCount || 0;
            }
        }
    }

    if (target === 'json' || target === 'all') {
        let jObj = mem;
        if (mongo && fs.existsSync(FILE)) {
            try { jObj = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch (e) { jObj = {}; }
        }
        for (const name of safeCols) {
            if (!COLS.includes(name)) continue;
            const prev = Array.isArray(jObj[name]) ? jObj[name] : [];
            if (name === 'users') {
                jObj[name] = prev.filter((x) => x.id === req.user.id || x.role === 'admin');
                cleared += Math.max(0, prev.length - jObj[name].length);
            } else {
                cleared += prev.length;
                jObj[name] = [];
            }
        }
        if (mongo) {
            try {
                if (fs.existsSync(FILE)) fs.writeFileSync(FILE, JSON.stringify(jObj));
            } catch (e) { /* ignore */ }
        } else {
            persist();
        }
    }

    if (target === 'astra' || target === 'all') {
        const astra = await getAstraConfig();
        if (astra.configured) {
            for (const cname of safeCols) {
                if (!COLS.includes(cname)) continue;
                if (cname === 'users' && req.user.role !== 'admin') continue;
                try {
                    const r = await fetch(`${astra.endpoint}/api/json/v1/${astra.keyspace}/${encodeURIComponent(cname)}`, {
                        method: 'POST',
                        headers: { Token: astra.token, 'Content-Type': 'application/json' },
                        body: JSON.stringify({ deleteMany: {} })
                    });
                    const d = await r.json().catch(() => ({}));
                    cleared += (d.status && d.status.deletedCount) ? d.status.deletedCount : 0;
                } catch (e) { /* ignore */ }
            }
        }
    }

    emitDbChange(safeCols[0] || 'settings');
    res.json({ ok: true, cleared, message: `चयनित डेटाबेस साफ कर दिया गया (${cleared} रिकॉर्ड हटाए गए)` });
}));

// ---- Safe Unused Collections & Orphan Files Cleanup (Preview dryRun -> Confirm)
app.post('/api/admin/db-cleanup-unused', authStaffPerm('database_manage'), wrap(async (req, res) => {
    const dryRun = req.body.dryRun !== false;
    const activeSet = new Set([...COLS, 'wa_wishes']);
    const refCols = ['users', 'library', 'series', 'settings', 'useful_links', 'wa_wishes', 'wa_campaigns', 'mcq_tests', 'complaints', 'bharti_chats'];
    const refChunks = [];
    for (const rc of refCols) {
        try {
            const rows = await db.all(rc);
            if (rows && rows.length) refChunks.push(JSON.stringify(rows));
        } catch { }
    }
    const refBlob = refChunks.join('\n');

    const unusedMongoCols = [];
    let mongoOrphanFiles = [];
    let mongoDropped = 0;
    let mongoOrphansDeleted = 0;
    if (mongo) {
        try {
            const list = await mongo.listCollections().toArray();
            for (const c of list) {
                const nm = String(c.name || '');
                if (!nm || nm.startsWith('system.') || activeSet.has(nm)) continue;
                const cnt = await mongo.collection(nm).countDocuments().catch(() => 0);
                unusedMongoCols.push({ name: nm, count: cnt });
                if (!dryRun) {
                    await mongo.collection(nm).drop().catch(() => { });
                    mongoDropped++;
                }
            }
            const fDocs = await mongo.collection('files').find({}, { projection: { id: 1, name: 1, isPublicAsset: 1, size: 1 } }).toArray().catch(() => []);
            mongoOrphanFiles = fDocs.filter((f) => f && f.id && !f.isPublicAsset && !refBlob.includes(String(f.id)));
            if (!dryRun && mongoOrphanFiles.length) {
                const ids = mongoOrphanFiles.map((f) => f.id);
                const r = await mongo.collection('files').deleteMany({ id: { $in: ids } }).catch(() => ({ deletedCount: 0 }));
                mongoOrphansDeleted = r.deletedCount || 0;
            }
        } catch (e) { /* ignore */ }
    }

    const unusedJsonCols = [];
    let jsonDropped = 0;
    let jsonOrphanFiles = [];
    let jsonOrphansDeleted = 0;
    for (const k of Object.keys(mem || {})) {
        if (activeSet.has(k)) continue;
        const cnt = Array.isArray(mem[k]) ? mem[k].length : 0;
        unusedJsonCols.push({ name: k, count: cnt });
        if (!dryRun) {
            delete mem[k];
            jsonDropped++;
        }
    }
    if (Array.isArray(mem.files)) {
        jsonOrphanFiles = mem.files.filter((f) => f && f.id && !f.isPublicAsset && !refBlob.includes(String(f.id)));
        if (!dryRun && jsonOrphanFiles.length) {
            const dropIds = new Set(jsonOrphanFiles.map((f) => f.id));
            const before = mem.files.length;
            mem.files = mem.files.filter((f) => !dropIds.has(f.id));
            jsonOrphansDeleted = before - mem.files.length;
        }
    }
    if (!dryRun && (jsonDropped > 0 || jsonOrphansDeleted > 0)) {
        save();
    }
    res.json({
        ok: true,
        dryRun,
        activeCollections: [...activeSet],
        unusedMongoCols,
        unusedJsonCols,
        mongoOrphanFiles: mongoOrphanFiles.map((f) => ({ id: f.id, name: f.name || 'file', size: f.size || 0 })),
        jsonOrphanFiles: jsonOrphanFiles.map((f) => ({ id: f.id, name: f.name || 'file', size: f.size || 0 })),
        summary: {
            mongoDropped,
            mongoOrphansDeleted,
            jsonDropped,
            jsonOrphansDeleted
        },
        message: dryRun
            ? 'Preview तैयार है — अभी कोई डेटा Delete नहीं हुआ है।'
            : `Cleanup पूरा हुआ ✅ (Mongo: ${mongoDropped} unused cols, ${mongoOrphansDeleted} orphan files | JSON: ${jsonDropped} unused cols, ${jsonOrphansDeleted} orphan files)`
    });
}));

function sanitizeDbDocForView(doc) {
    if (!doc || typeof doc !== 'object') return doc;
    const copy = Object.assign({}, doc);
    if (typeof copy.data === 'string' && copy.data.length > 256) {
        copy._dataBytes = Buffer.byteLength(copy.data, 'base64');
        copy.data = '__KEEP_BINARY__';
    }
    if (typeof copy.extractedText === 'string' && copy.extractedText.length > 800) {
        copy.extractedText = copy.extractedText.slice(0, 800) + '...';
    }
    if (typeof copy.passHash === 'string' && copy.passHash) {
        copy.passHash = '__KEEP_PASSHASH__';
    }
    return copy;
}

function docLabelAndMeta(doc, colName) {
    const title = doc.name || doc.title || doc.subject || doc.userName || doc.email || doc.roll || doc.id || 'Record';
    const subParts = [];
    if (doc.role) subParts.push(doc.role);
    if (doc.roll) subParts.push(doc.roll);
    if (doc.email && doc.email !== title) subParts.push(doc.email);
    if (doc.phone) subParts.push(doc.phone);
    if (doc.status) subParts.push(doc.status);
    if (doc.amount !== undefined) subParts.push('₹' + doc.amount);
    if (colName === 'files' && doc.mime) subParts.push(doc.mime);
    const rawStr = JSON.stringify(doc);
    const mime = String(doc.mime || '');
    const fileType = mime === 'application/pdf' ? 'pdf' : (mime.startsWith('image/') || doc.photoUrl || doc.coverUrl || doc.imageUrl ? 'image' : (doc.fileId ? 'linked_file' : 'json'));
    return {
        id: doc.id || doc._id || '',
        label: String(title).slice(0, 90),
        sub: subParts.join(' • ').slice(0, 120),
        date: doc.updatedAt || doc.paidAt || doc.createdAt || '',
        bytes: Buffer.byteLength(rawStr, 'utf8'),
        mime,
        fileType,
        hasBinary: Boolean(doc.data && String(doc.data).length > 10),
        doc: sanitizeDbDocForView(doc)
    };
}

app.get('/api/admin/db-docs', authStaffPerm('database_manage'), wrap(async (req, res) => {
    const dbTarget = ['mongodb', 'json', 'astra'].includes(req.query.dbTarget) ? req.query.dbTarget : (mongo ? 'mongodb' : 'json');
    const colName = str(req.query.col, 60);
    if (!colName || (!COLS.includes(colName) && dbTarget !== 'astra')) return bad(res, 'सही Collection चुनें');
    if (colName === 'bharti_chats') await purgeExpiredChats();

    let rawDocs = [];
    if (dbTarget === 'mongodb') {
        if (!mongo) return bad(res, 'MongoDB कनेक्ट नहीं है', 400);
        rawDocs = await col(colName).find({}, NOID).limit(200).toArray();
    } else if (dbTarget === 'json') {
        let jObj = mem;
        if (mongo && fs.existsSync(FILE)) {
            try { jObj = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch (e) { jObj = {}; }
        }
        rawDocs = Array.isArray(jObj[colName]) ? jObj[colName].slice(0, 200) : [];
    } else if (dbTarget === 'astra') {
        const astra = await getAstraConfig();
        if (!astra.configured) return bad(res, 'Astra DB कॉन्फ़िगर नहीं है', 400);
        const r = await fetch(`${astra.endpoint}/api/json/v1/${astra.keyspace}/${encodeURIComponent(colName)}`, {
            method: 'POST',
            headers: { Token: astra.token, 'Content-Type': 'application/json' },
            body: JSON.stringify({ find: { options: { limit: 100 } } })
        });
        const d = await r.json().catch(() => ({}));
        rawDocs = (d.data && Array.isArray(d.data.documents)) ? d.data.documents : [];
    }

    const docs = rawDocs.map((d) => docLabelAndMeta(d, colName));
    res.json({ ok: true, dbTarget, col: colName, docs });
}));

app.put('/api/admin/db-doc/:dbTarget/:col/:id', authStaffPerm('database_manage'), wrap(async (req, res) => {
    const { dbTarget, col: colName, id } = req.params;
    if (!['mongodb', 'json', 'astra'].includes(dbTarget)) return bad(res, 'अमान्य Database');
    if (!COLS.includes(colName) && dbTarget !== 'astra') return bad(res, 'अमान्य Collection');
    const incoming = req.body && req.body.doc;
    if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) return bad(res, 'सही JSON ऑब्जेक्ट दें');

    if (colName === 'users' && id === req.user.id) {
        if (incoming.role !== 'admin' || incoming.status === 'inactive') {
            return bad(res, 'सुरक्षा: आप अपना वर्तमान Admin अकाउंट डिमोट या ब्लॉक नहीं कर सकते', 403);
        }
    }

    const mergeExisting = (orig, nextDoc) => {
        const cleaned = Object.assign({}, nextDoc);
        delete cleaned._id;
        delete cleaned._dataBytes;
        cleaned.id = orig.id || id;
        if (cleaned.data === '__KEEP_BINARY__' || (orig.data && !cleaned.data)) cleaned.data = orig.data;
        if (cleaned.passHash === '__KEEP_PASSHASH__' || (orig.passHash && !cleaned.passHash)) cleaned.passHash = orig.passHash;
        return cleaned;
    };

    if (dbTarget === 'mongodb') {
        if (!mongo) return bad(res, 'MongoDB कनेक्ट नहीं है', 400);
        const orig = await col(colName).findOne({ id }, NOID);
        if (!orig) return bad(res, 'डॉक्यूमेंट नहीं मिला', 404);
        const merged = mergeExisting(orig, incoming);
        if (colName === 'users' && req.user.role !== 'admin' && (merged.role !== orig.role || merged.passHash !== orig.passHash)) {
            return bad(res, 'सुरक्षा: सिर्फ Admin ही Role या Password Hash बदल सकता है', 403);
        }
        await col(colName).replaceOne({ id }, merged);
        emitDbChange(colName);
        return res.json({ ok: true, item: docLabelAndMeta(merged, colName) });
    }

    if (dbTarget === 'json') {
        let jObj = mem;
        if (mongo && fs.existsSync(FILE)) {
            try { jObj = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch (e) { jObj = {}; }
        }
        const arr = Array.isArray(jObj[colName]) ? jObj[colName] : [];
        const idx = arr.findIndex((x) => x.id === id);
        if (idx === -1) return bad(res, 'डॉक्यूमेंट नहीं मिला', 404);
        const merged = mergeExisting(arr[idx], incoming);
        if (colName === 'users' && req.user.role !== 'admin' && (merged.role !== arr[idx].role || merged.passHash !== arr[idx].passHash)) {
            return bad(res, 'सुरक्षा: सिर्फ Admin ही Role या Password Hash बदल सकता है', 403);
        }
        arr[idx] = merged;
        if (mongo) {
            if (fs.existsSync(FILE)) fs.writeFileSync(FILE, JSON.stringify(jObj));
        } else {
            persist();
        }
        emitDbChange(colName);
        return res.json({ ok: true, item: docLabelAndMeta(merged, colName) });
    }

    const astra = await getAstraConfig();
    if (!astra.configured) return bad(res, 'Astra DB कॉन्फ़िगर नहीं है', 400);
    if (colName === 'users' && req.user.role !== 'admin' && (incoming.role !== undefined || incoming.passHash !== undefined)) {
        return bad(res, 'सुरक्षा: सिर्फ Admin ही Role या Password Hash बदल सकता है', 403);
    }
    const cleanAstra = Object.assign({}, incoming);
    delete cleanAstra._dataBytes;
    const filter = cleanAstra._id ? { _id: cleanAstra._id } : { id };
    const r = await fetch(`${astra.endpoint}/api/json/v1/${astra.keyspace}/${encodeURIComponent(colName)}`, {
        method: 'POST',
        headers: { Token: astra.token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ findOneAndReplace: { filter, replacement: cleanAstra, options: { returnDocument: 'after' } } })
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) return bad(res, 'Astra DB अपडेट त्रुटि', 502);
    emitDbChange(colName);
    res.json({ ok: true, item: docLabelAndMeta((d.data && d.data.document) || cleanAstra, colName) });
}));

app.delete('/api/admin/db-doc/:dbTarget/:col/:id', authStaffPerm('database_manage'), wrap(async (req, res) => {
    const { dbTarget, col: colName, id } = req.params;
    if (!['mongodb', 'json', 'astra'].includes(dbTarget)) return bad(res, 'अमान्य Database');
    if (!COLS.includes(colName) && dbTarget !== 'astra') return bad(res, 'अमान्य Collection');
    if (colName === 'users' && id === req.user.id) {
        return bad(res, 'सुरक्षा: आपका वर्तमान Admin अकाउंट डिलीट नहीं किया जा सकता', 403);
    }
    if (colName === 'users' && req.user.role !== 'admin') {
        let targetDoc = null;
        if (dbTarget === 'mongodb' && mongo) targetDoc = await col('users').findOne({ id }, NOID);
        else if (dbTarget === 'json') {
            targetDoc = (Array.isArray(mem.users) ? mem.users : []).find((x) => x.id === id) || null;
            if (mongo && fs.existsSync(FILE)) {
                try { const jf = JSON.parse(fs.readFileSync(FILE, 'utf8')); targetDoc = (jf.users || []).find((x) => x.id === id) || targetDoc; } catch (e) { }
            }
        }
        if (!targetDoc || normalizeRole(targetDoc.role) !== 'student') return bad(res, 'सिर्फ Admin ही Staff/Director अकाउंट हटा सकता है', 403);
    }

    if (dbTarget === 'mongodb') {
        if (!mongo) return bad(res, 'MongoDB कनेक्ट नहीं है', 400);
        await col(colName).deleteOne({ id });
        emitDbChange(colName);
        return res.json({ ok: true });
    }

    if (dbTarget === 'json') {
        let jObj = mem;
        if (mongo && fs.existsSync(FILE)) {
            try { jObj = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch (e) { jObj = {}; }
        }
        if (Array.isArray(jObj[colName])) {
            jObj[colName] = jObj[colName].filter((x) => x.id !== id);
        }
        if (mongo) {
            if (fs.existsSync(FILE)) fs.writeFileSync(FILE, JSON.stringify(jObj));
        } else {
            persist();
        }
        emitDbChange(colName);
        return res.json({ ok: true });
    }

    const astra = await getAstraConfig();
    if (!astra.configured) return bad(res, 'Astra DB कॉन्फ़िगर नहीं है', 400);
    await fetch(`${astra.endpoint}/api/json/v1/${astra.keyspace}/${encodeURIComponent(colName)}`, {
        method: 'POST',
        headers: { Token: astra.token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ deleteOne: { filter: { $or: [{ id }, { _id: id }] } } })
    });
    emitDbChange(colName);
    res.json({ ok: true });
}));

app.get('/api/admin/db-file/:dbTarget/:col/:id', authStaffPerm('database_manage'), wrap(async (req, res) => {
    const { dbTarget, col: colName, id } = req.params;
    if (!['mongodb', 'json', 'astra'].includes(dbTarget)) return bad(res, 'अमान्य Database');
    if (!COLS.includes(colName) && dbTarget !== 'astra') return bad(res, 'अमान्य Collection');
    let doc = null;
    if (dbTarget === 'mongodb') {
        if (!mongo) return bad(res, 'MongoDB कनेक्ट नहीं है', 400);
        doc = await col(colName).findOne({ id }, NOID);
    } else if (dbTarget === 'json') {
        let jObj = mem;
        if (mongo && fs.existsSync(FILE)) {
            try { jObj = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch (e) { jObj = {}; }
        }
        doc = (Array.isArray(jObj[colName]) ? jObj[colName] : []).find((x) => x.id === id) || null;
    } else if (dbTarget === 'astra') {
        const astra = await getAstraConfig();
        if (!astra.configured) return bad(res, 'Astra DB कॉन्फ़िगर नहीं है', 400);
        const r = await fetch(`${astra.endpoint}/api/json/v1/${astra.keyspace}/${encodeURIComponent(colName)}`, {
            method: 'POST',
            headers: { Token: astra.token, 'Content-Type': 'application/json' },
            body: JSON.stringify({ findOne: { filter: { $or: [{ id }, { _id: id }] } } })
        });
        const d = await r.json().catch(() => ({}));
        doc = (d.data && d.data.document) || null;
    }
    if (!doc) return bad(res, 'फ़ाइल नहीं मिली', 404);
    if (!doc.data && doc.fileId) {
        doc = await db.get('files', doc.fileId);
    }
    if (!doc || !doc.data) return bad(res, 'फ़ाइल बाइनरी डेटा उपलब्ध नहीं', 404);
    res.setHeader('Content-Type', doc.mime || 'application/octet-stream');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(doc.name || 'file')}`);
    res.send(Buffer.from(doc.data, 'base64'));
}));

// ---- Razorpay Payment to Unlock Book / E-Book Series / Offline Coaching Due Fee (env credentials only)
app.post('/api/pay/order', auth(), wrap(async (req, res) => {
    const kind = req.body.kind === 'series' ? 'series' : (req.body.kind === 'due_fee' ? 'due_fee' : 'library');
    let targetId = str(req.body.targetId, 80);
    let title = '';
    let price = 0;

    if (kind === 'due_fee') {
        targetId = req.user.id;
        const [feeDoc, allPays] = await Promise.all([getClassFeesDoc(), db.all('payments').catch(() => [])]);
        const fs = computeStudentFeeSummary(req.user, feeDoc.rules || [], allPays);
        price = Math.max(0, Math.round(Number(fs.effectiveDue) || 0));
        if (price <= 0) return bad(res, 'आपकी कोई बकाया फीस नहीं है');
        title = req.user.offlineDueNote ? `Coaching Due Fee (${req.user.offlineDueNote})` : `Coaching Fee (${req.user.course || 'BBCC'})`;
    } else {
        const doc = await db.get(kind, targetId);
        if (!doc) return bad(res, 'बुक या सीरीज़ नहीं मिली', 404);
        if (hasContentAccess(req.user, kind, doc)) {
            return res.json({ alreadyUnlocked: true, user: pub(req.user) });
        }
        price = Math.max(0, Math.round(Number(doc.price) || 0));
        if (price === 0) {
            return res.json({ alreadyUnlocked: true, user: pub(req.user) });
        }
        title = doc.title;
    }

    let coinsToUse = 0;
    let finalPrice = price;
    if (kind !== 'due_fee' && req.body.useCoins && price > 1) {
        const userCoins = Math.max(0, Math.round(Number(req.user.bbccCoins) || 0));
        const maxDiscountRs = Math.min(price - 1, Math.floor(userCoins / 10));
        if (maxDiscountRs >= 1) {
            coinsToUse = maxDiscountRs * 10;
            finalPrice = price - maxDiscountRs;
        }
    }

    const { keyId, keySecret } = await getRazorpayCreds();
    if (!keyId || !keySecret) {
        return bad(res, 'ऑनलाइन पेमेंट गेटवे अभी उपलब्ध नहीं है। कृपया ऑफिस/Admin से संपर्क करें।', 503);
    }

    const amountPaise = finalPrice * 100;
    const authHeader = 'Basic ' + Buffer.from(`${keyId}:${keySecret}`).toString('base64');
    const r = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: { Authorization: authHeader, 'Content-Type': 'application/json' },
        body: JSON.stringify({
            amount: amountPaise,
            currency: 'INR',
            receipt: ('bbcc_' + Date.now()).slice(0, 40),
            notes: { userId: req.user.id, kind, targetId, title: (title || '').slice(0, 60), coinsToUse: String(coinsToUse) }
        })
    });
    const order = await r.json().catch(() => ({}));
    if (!r.ok || !order.id) {
        return bad(res, (order.error && order.error.description) || 'Razorpay ऑर्डर बनाने में समस्या आई', 502);
    }

    await db.insert('payments', {
        id: order.id, userId: req.user.id, userName: req.user.name,
        kind, targetId, title, amount: finalPrice, originalPrice: price, coinsToUse, status: 'created',
        createdAt: new Date().toISOString()
    });
    res.json({ orderId: order.id, amount: amountPaise, price: finalPrice, originalPrice: price, coinsToUse, currency: 'INR', keyId, title });
}));

app.post('/api/pay/cancel', auth(), wrap(async (req, res) => {
    const orderId = str(req.body.orderId, 100);
    if (!orderId) return bad(res, 'Order ID required');
    const pay = await db.get('payments', orderId);
    if (!pay || pay.userId !== req.user.id) return bad(res, 'ऑर्डर रिकॉर्ड नहीं मिला', 404);
    if (pay.status === 'paid') return res.json({ ok: true, status: 'paid' });
    await db.update('payments', orderId, { status: 'cancelled', cancelledAt: new Date().toISOString() });
    res.json({ ok: true, status: 'cancelled' });
}));

async function completePaymentUnlock(pay, paymentId) {
    const u = await db.get('users', pay.userId);
    if (!u) return { msg: 'भुगतान सफल ✅' };
    const prevNotices = Array.isArray(u.autoNotices) ? u.autoNotices : [];
    const newNotice = {
        id: 'pn_' + uid(),
        title: pay.title || 'Online Payment',
        amount: Number(pay.amount) || 0,
        paymentId,
        orderId: pay.id,
        kind: pay.kind,
        createdAt: new Date().toISOString()
    };
    const autoNotices = [newNotice, ...prevNotices].slice(0, 25);

    let msg = 'भुगतान सफल! सामग्री अनलॉक हो गई है 🎉';
    if (pay.kind === 'due_fee') {
        const rem = Math.max(0, (Number(u.offlineDueFee) || 0) - (Number(pay.amount) || 0));
        await db.update('users', u.id, { offlineDueFee: rem, autoNotices, ...(rem === 0 ? { offlineDueNote: '' } : {}) });
        msg = `बकाया फीस ₹${pay.amount} सफलतापूर्वक जमा हो गई है ✅`;
        if (u.phone && /^\d{10}$/.test(digits(u.phone))) {
            sendWaNotificationSafe(u.phone, `✅ *फीस रसीद — BBCC Skill Hub*\nनमस्ते ${u.name}, आपकी ₹${pay.amount} फीस सफलतापूर्वक जमा हो गई है।\nPayment ID: ${paymentId}`).catch(() => { });
        }
        notifyStaffWa(`💰 *Due Fee Paid*: ${u.name} (${u.roll || '-'}) ने ₹${pay.amount} जमा किया (${paymentId})`).catch(() => { });
        const recipients = await getAdminAndDirectorEmails();
        for (const toMail of recipients) {
            sendBrevoEmail({
                to: toMail,
                subject: `💰 Offline Due Fee Paid: ${u.name} (₹${pay.amount})`,
                html: `<div style="font-family:system-ui,sans-serif;padding:18px;background:#0b1220;color:#f8fafc;border-radius:12px"><h2 style="color:#34d399;margin-top:0">💰 Coaching Due Fee Paid Online</h2><p><b>Student:</b> ${escHtml(u.name)} (${escHtml(u.roll || '-')})</p><p><b>Amount Paid:</b> ₹${escHtml(pay.amount)}</p><p><b>Payment ID:</b> ${escHtml(paymentId)}</p></div>`
            }).catch(() => { });
        }
    } else if (pay.kind === 'series') {
        const list = Array.isArray(u.unlockedSeries) ? u.unlockedSeries.slice() : [];
        if (!list.includes(pay.targetId)) list.push(pay.targetId);
        const coinSpent = Math.max(0, Number(pay.coinsToUse) || 0);
        const nextCoins = Math.max(0, (Number(u.bbccCoins) || 0) - coinSpent);
        await db.update('users', u.id, { unlockedSeries: list, autoNotices, bbccCoins: nextCoins });
    } else {
        const list = Array.isArray(u.unlockedLibrary) ? u.unlockedLibrary.slice() : [];
        if (!list.includes(pay.targetId)) list.push(pay.targetId);
        const coinSpent = Math.max(0, Number(pay.coinsToUse) || 0);
        const nextCoins = Math.max(0, (Number(u.bbccCoins) || 0) - coinSpent);
        await db.update('users', u.id, { unlockedLibrary: list, autoNotices, bbccCoins: nextCoins });
    }
    return { user: pub(await db.get('users', u.id)), msg };
}

app.post('/api/pay/upi-link', auth(), wrap(async (req, res) => {
    const kind = req.body.kind === 'series' ? 'series' : (req.body.kind === 'due_fee' ? 'due_fee' : 'library');
    let targetId = str(req.body.targetId, 80);
    let title = '';
    let price = 0;

    if (kind === 'due_fee') {
        targetId = req.user.id;
        const [feeDoc, allPays] = await Promise.all([getClassFeesDoc(), db.all('payments').catch(() => [])]);
        const fs = computeStudentFeeSummary(req.user, feeDoc.rules || [], allPays);
        price = Math.max(0, Math.round(Number(fs.effectiveDue) || 0));
        if (price <= 0) return bad(res, 'आपकी कोई बकाया फीस नहीं है');
        title = req.user.offlineDueNote ? `Coaching Due Fee (${req.user.offlineDueNote})` : `Coaching Fee (${req.user.course || 'BBCC'})`;
    } else {
        const doc = await db.get(kind, targetId);
        if (!doc) return bad(res, 'बुक या सीरीज़ नहीं मिली', 404);
        if (hasContentAccess(req.user, kind, doc)) return res.json({ alreadyUnlocked: true, user: pub(req.user) });
        price = Math.max(0, Math.round(Number(doc.price) || 0));
        if (price === 0) return res.json({ alreadyUnlocked: true, user: pub(req.user) });
        title = doc.title;
    }

    let coinsToUse = 0;
    let finalPrice = price;
    if (kind !== 'due_fee' && req.body.useCoins && price > 1) {
        const userCoins = Math.max(0, Math.round(Number(req.user.bbccCoins) || 0));
        const maxDiscountRs = Math.min(price - 1, Math.floor(userCoins / 10));
        if (maxDiscountRs >= 1) {
            coinsToUse = maxDiscountRs * 10;
            finalPrice = price - maxDiscountRs;
        }
    }

    const { keyId, keySecret } = await getRazorpayCreds();
    if (!keyId || !keySecret) {
        return bad(res, 'ऑनलाइन पेमेंट गेटवे अभी उपलब्ध नहीं है। कृपया ऑफिस/Admin से संपर्क करें।', 503);
    }

    const refId = ('bbcc_' + Date.now() + '_' + crypto.randomInt(100, 999)).slice(0, 40);
    const origin = (req.headers['x-forwarded-proto'] ? `${req.headers['x-forwarded-proto']}://${req.headers.host}` : `${req.protocol}://${req.get('host')}`);
    const authHeader = 'Basic ' + Buffer.from(`${keyId}:${keySecret}`).toString('base64');
    const bodyObj = {
        amount: finalPrice * 100,
        currency: 'INR',
        reference_id: refId,
        description: (kind === 'due_fee' ? title : `Unlock: ${title}`).slice(0, 120),
        customer: {
            name: (req.user.name || 'Student').slice(0, 60),
            ...(req.user.email ? { email: req.user.email } : {}),
            ...(digits(req.user.phone).length === 10 ? { contact: '+91' + digits(req.user.phone) } : {})
        },
        callback_url: `${origin}/api/pay/upi-callback`,
        callback_method: 'get'
    };
    const r = await fetch('https://api.razorpay.com/v1/payment_links', {
        method: 'POST',
        headers: { Authorization: authHeader, 'Content-Type': 'application/json' },
        body: JSON.stringify(bodyObj)
    });
    const link = await r.json().catch(() => ({}));
    if (!r.ok || !link.id || !link.short_url) {
        return bad(res, (link.error && link.error.description) || 'UPI Payment Link बनाने में समस्या आई', 502);
    }

    await db.insert('payments', {
        id: link.id,
        referenceId: refId,
        userId: req.user.id,
        userName: req.user.name,
        kind,
        targetId,
        title,
        amount: finalPrice,
        originalPrice: price,
        coinsToUse,
        status: 'created',
        createdAt: new Date().toISOString()
    });
    res.json({ ok: true, linkId: link.id, shortUrl: link.short_url, amount: finalPrice, title });
}));

app.get('/api/pay/upi-callback', wrap(async (req, res) => {
    const paymentId = str(req.query.razorpay_payment_id, 100);
    const linkId = str(req.query.razorpay_payment_link_id, 100);
    const refId = str(req.query.razorpay_payment_link_reference_id, 100);
    const status = str(req.query.razorpay_payment_link_status, 40);
    const sig = str(req.query.razorpay_signature, 200);
    const { keySecret } = await getRazorpayCreds();
    if (keySecret && linkId && refId && status && paymentId && sig) {
        const expected = crypto.createHmac('sha256', keySecret).update(`${linkId}|${refId}|${status}|${paymentId}`).digest('hex');
        const sigBuf = Buffer.from(String(sig), 'utf8');
        const expBuf = Buffer.from(expected, 'utf8');
        if (sigBuf.length === expBuf.length && crypto.timingSafeEqual(sigBuf, expBuf)) {
            const pay = await db.get('payments', linkId).catch(() => null);
            if (pay) {
                if (status === 'paid' && pay.status !== 'paid') {
                    await db.update('payments', linkId, { status: 'paid', paymentId, paidAt: new Date().toISOString() });
                    await completePaymentUnlock(pay, paymentId);
                } else if (status === 'cancelled' || status === 'expired') {
                    await db.update('payments', linkId, { status: 'cancelled', cancelledAt: new Date().toISOString() });
                }
                const targetHash = pay.kind === 'due_fee' ? '/#/payments' : '/#/library';
                return res.redirect(`${targetHash}?pay_status=${encodeURIComponent(status)}`);
            }
        }
    }
    res.redirect('/#/payments');
}));

app.post('/api/pay/verify', auth(), wrap(async (req, res) => {
    const orderId = str(req.body.razorpay_order_id, 100);
    const paymentId = str(req.body.razorpay_payment_id, 100);
    const sig = str(req.body.razorpay_signature, 200);
    if (!orderId || !paymentId || !sig) return bad(res, 'भुगतान विवरण अधूरा है');

    const { keySecret } = await getRazorpayCreds();
    if (!keySecret) return bad(res, 'ऑनलाइन पेमेंट कॉन्फ़िगर नहीं है', 503);

    const expected = crypto.createHmac('sha256', keySecret).update(`${orderId}|${paymentId}`).digest('hex');
    const sigBuf = Buffer.from(String(sig), 'utf8');
    const expBuf = Buffer.from(expected, 'utf8');
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return bad(res, 'भुगतान वेरीफिकेशन असफल रहा', 400);

    const pay = await db.get('payments', orderId);
    if (!pay || pay.userId !== req.user.id) return bad(res, 'ऑर्डर रिकॉर्ड नहीं मिला', 404);
    if (pay.status === 'paid') {
        return res.json({ ok: true, user: pub(await db.get('users', req.user.id)), message: 'यह भुगतान पहले ही वेरीफाई हो चुका है ✅' });
    }

    await db.update('payments', orderId, { status: 'paid', paymentId, paidAt: new Date().toISOString() });
    const out = await completePaymentUnlock(pay, paymentId);
    res.json({ ok: true, user: out.user, message: out.msg });
}));

// ---- BHARTI AI Assistant (Index Director Persona + Student Study PDF Reader + Live Teacher/Admin Chat)
async function optionalUser(req) {
    try {
        const h = req.headers.authorization || '';
        const rawToken = h.startsWith('Bearer ') ? h.slice(7) : ((req.query && req.query.token) ? String(req.query.token) : '');
        if (!rawToken) return null;
        const d = jwt.verify(rawToken, JWT_SECRET);
        const u = await db.get('users', d.id);
        return (u && u.status !== 'inactive') ? u : null;
    } catch (e) { return null; }
}

async function getOrCreateBhartiThread(user, sessionKey, guestInfo = {}) {
    await purgeExpiredChats();
    const sk = str(sessionKey, 80) || ('sk_' + uid());
    const all = await db.all('bharti_chats');
    let thread = null;
    if (user) {
        thread = all
            .filter((t) => t.userId === user.id)
            .sort((a, b) => String(b.updatedAt || b.createdAt).localeCompare(String(a.updatedAt || a.createdAt)))[0] || null;
    } else {
        thread = all.find((t) => t.sessionKey === sk && !t.userId) || null;
    }
    const expDate = new Date(Date.now() + CHAT_TTL_MS);
    if (!thread) {
        const now = new Date().toISOString();
        thread = {
            id: 'bchat_' + uid(),
            userId: user ? user.id : '',
            sessionKey: sk,
            userName: user ? user.name : str(guestInfo.name, 80),
            userPhone: user ? (user.phone || '') : digits(guestInfo.phone),
            userEmail: user ? (user.email || '') : str(guestInfo.email, 120).toLowerCase(),
            userRoll: user ? (user.roll || '') : '',
            mode: 'ai',
            targetRole: '',
            targetStaffId: '',
            targetStaffName: '',
            staffOnlineNotified: false,
            messages: [],
            expireAt: expDate,
            createdAt: now,
            updatedAt: now
        };
        await db.insert('bharti_chats', thread);
    } else if (!user && (guestInfo.name || guestInfo.phone || guestInfo.email)) {
        const patch = { expireAt: expDate };
        if (guestInfo.name) patch.userName = str(guestInfo.name, 80);
        if (guestInfo.phone) patch.userPhone = digits(guestInfo.phone);
        if (guestInfo.email) patch.userEmail = str(guestInfo.email, 120).toLowerCase();
        await db.update('bharti_chats', thread.id, patch);
        Object.assign(thread, patch);
    }
    return thread;
}

app.get('/api/bharti/init', wrap(async (req, res) => {
    const user = await optionalUser(req);
    const sk = str(req.query.sessionKey, 80) || ('sk_' + uid());
    const [site, users, mems] = await Promise.all([getSiteSettings(), db.all('users'), db.all('bharti_memory')]);
    const thread = await getOrCreateBhartiThread(user, sk);
    const teachers = user
        ? users
            .filter((u) => {
                const r = normalizeRole(u.role);
                return (r === 'teacher' || r === 'director' || r === 'admin') && u.status !== 'inactive';
            })
            .map((u) => ({ id: u.id, name: u.name, role: normalizeRole(u.role), photoUrl: u.photoUrl || '' }))
        : [];
    res.json({
        thread,
        teachers,
        boardTitle: site.boardTitle || 'BBCC SKILL HUB',
        learnedCount: mems.length,
        chatRetentionHours: 24,
        aiEngine: bharti.getAiCapabilities()
    });
}));

app.get('/api/bharti/thread/:id', wrap(async (req, res) => {
    const user = await optionalUser(req);
    const sk = str(req.query.sessionKey, 80);
    const thread = await db.get('bharti_chats', req.params.id);
    if (!thread) return bad(res, 'चैट नहीं मिली (24 घंटे बाद चैट हिस्ट्री स्वतः हट जाती है)', 404);
    const role = user ? normalizeRole(user.role) : '';
    const isStaff = user && (role === 'admin' || role === 'teacher' || (role === 'director' && hasPerm(user, 'bharti_chat')));
    const isOwner = (user && thread.userId === user.id) || (!thread.userId && sk && thread.sessionKey === sk);
    if (!isStaff && !isOwner) return bad(res, 'अनुमति नहीं है', 403);
    res.json({ thread });
}));

app.post('/api/bharti/mode', wrap(async (req, res) => {
    const user = await optionalUser(req);
    const sk = str(req.body.sessionKey, 80);
    const thread = await db.get('bharti_chats', str(req.body.threadId, 80));
    if (!thread) return bad(res, 'चैट नहीं मिली', 404);
    const role = user ? normalizeRole(user.role) : '';
    const isStaff = user && (role === 'admin' || role === 'teacher' || (role === 'director' && hasPerm(user, 'bharti_chat')));
    const isOwner = (user && thread.userId === user.id) || (!thread.userId && sk && thread.sessionKey === sk);
    if (!isStaff && !isOwner) return bad(res, 'अनुमति नहीं है', 403);
    const nextMode = req.body.mode === 'ai' ? 'ai' : 'closed';
    const patch = { mode: nextMode, updatedAt: new Date().toISOString(), expireAt: new Date(Date.now() + CHAT_TTL_MS) };
    if (nextMode === 'ai') {
        patch.targetRole = '';
        patch.targetStaffId = '';
        patch.targetStaffName = '';
        patch.staffOnlineNotified = false;
    }
    await db.update('bharti_chats', thread.id, patch);
    res.json({ ok: true, thread: await db.get('bharti_chats', thread.id) });
}));

app.post('/api/bharti/chat', wrap(async (req, res) => {
    const user = await optionalUser(req);
    const msg = str(req.body.message, 800);
    const connectRole = req.body.connectRole === 'admin' ? 'admin' : (req.body.connectRole === 'teacher' ? 'teacher' : '');
    const connectStaffId = str(req.body.connectStaffId, 60);
    if (!msg && !connectRole) return bad(res, 'कृपया अपना संदेश लिखें');

    const site = await getSiteSettings();
    const guestInfo = { name: req.body.guestName, phone: req.body.guestPhone, email: req.body.guestEmail };
    const thread = await getOrCreateBhartiThread(user, req.body.sessionKey, guestInfo);
    const messages = Array.isArray(thread.messages) ? thread.messages.slice() : [];
    const now = new Date().toISOString();

    const userText = msg || (connectRole === 'admin' ? 'मुझे Admin / Director से लाइव बात करनी है' : 'मुझे Teacher से लाइव बात करनी है');
    const userMsg = {
        id: 'bm_' + uid(),
        sender: 'user',
        senderName: user ? user.name : (thread.userName || 'Visitor'),
        text: userText,
        createdAt: now
    };
    messages.push(userMsg);

    const detectedRole = connectRole || bharti.detectLiveStaffRequest(userText);
    let replyMsg = null;
    const patch = { updatedAt: now, expireAt: new Date(Date.now() + CHAT_TTL_MS) };

    // 0. Staff Developer & Data Operator Agent (Admin / Director / Teacher)
    const actorRole = user ? normalizeRole(user.role) : 'guest';
    const isStaffActor = ['admin', 'director', 'teacher'].includes(actorRole);
    const tryStaffAgent = async () => {
        if (!isStaffActor || connectRole) return null;
        const lowT = userText.toLowerCase();

        // Agent Action A: Daily MCQ Score Report Email
        if (/(mcq|cbt|test).{0,25}(report|रिपोर्ट|email|मेल|score)/i.test(lowT) && /(bhej|send|भेज|कर|nikal|निकाल)/i.test(lowT)) {
            const info = await sendDailyMcqReportEmail();
            return `### 📊 Daily CBT MCQ Score Report\n\nजी **${user.name}** जी, मैंने आज की रिपोर्ट चेक कर ली है 😊\n\n- **कुल सबमिशन:** ${info.count}\n- **ईमेल भेजे गए:** ${info.sent} (Admin / Director / Teacher)\n\n${info.count === 0 ? '> आज अभी किसी छात्र ने CBT टेस्ट सबमिट नहीं किया है — जैसे ही बच्चे टेस्ट देंगे, यहाँ से एक क्लिक में रिपोर्ट चली जाएगी!' : '> सभी स्कोर ईमेल पर सुरक्षित भेज दिए गए हैं ✅'}`;
        }

        // Agent Action B: Push Notification / Notice Broadcast
        const pushMatch = userText.match(/^(?:notice|push|नोटिस|अलर्ट)\s*(?:bhej|send|भेजो|भेज\s*दो)?\s*[:\-]\s*(.+)/i);
        if (pushMatch && pushMatch[1].trim().length >= 4) {
            const bodyTxt = pushMatch[1].trim().slice(0, 220);
            const st = await dispatchPushToSubs(
                (s) => s.role === 'student' || s.role === 'guest' || !s.userId,
                { title: `📢 BBCC सूचना — ${user.name}`, body: bodyTxt, icon: '/icons/icon-192.png?v=3', badge: '/icons/icon-192.png?v=3', url: '/#/dash' }
            );
            return `### 📢 Push Notice सभी छात्रों को भेज दिया गया!\n\n> ${bodyTxt}\n\n- **भेजे गए डिवाइस:** ${st.totalTargeted || 0}\n- सब कुछ स्मूदली पूरा हो गया सर/मैम 😊`;
        }

        // Agent Action C: Save Q&A directly to Training Memory
        const memMatch = userText.match(/^(?:yaad\s*rakhna|memory\s*save|याद\s*रखना)\s*[:\-]\s*([^|]+)\|\s*(.+)/i);
        if (memMatch) {
            await bharti.recordLearnedMemory({ db, uid, question: memMatch[1].trim(), answer: memMatch[2].trim(), source: 'staff_agent' });
            return `### 🧠 Training Memory में सेव हो गया!\n\n- **प्रश्न:** ${memMatch[1].trim()}\n- **सही उत्तर:** ${memMatch[2].trim()}\n\nअब आगे से कोई भी छात्र पूछेगा तो मैं यही सही जवाब दूँगी 😊`;
        }

        // Agent Action D: Auto-Generate & Publish Live CBT MCQ Test by Topic or Raw Q&A
        if (/(mcq|cbt).{0,30}(bana|create|publish|upload|dal|start|बना|डाल|शुरू|पब्लिश|तैयार)/i.test(lowT) || /(test|टेस्ट).{0,20}(mcq|cbt)/i.test(lowT)) {
            // Check if raw questions are pasted right inside the message
            const parsedRaw = parseRawMcqText(userText);
            if (parsedRaw.length >= 2) {
                const doc = {
                    id: 'mcq_' + uid(), title: `Live CBT Test (${parsedRaw.length} Qs)`, subject: 'Mixed', durationMin: Math.max(5, Math.ceil(parsedRaw.length * 1.5)),
                    isLive: true, questions: parsedRaw, createdBy: user.name, createdById: user.id, createdAt: new Date().toISOString()
                };
                await db.insert('mcq_tests', doc);
                emitDbChange('mcq_test', { id: doc.id, title: doc.title, isLive: true });
                dispatchPushToSubs(
                    (s) => s.role === 'student' || s.role === 'guest' || !s.userId,
                    { title: `📝 Live CBT Test: ${doc.title}`, body: `${parsedRaw.length} प्रश्न • अभी Dashboard से टेस्ट दें!`, icon: '/icons/icon-192.png?v=3', badge: '/icons/icon-192.png?v=3', url: '/#/dash' }
                ).catch(() => { });
                return `### ✅ Live CBT MCQ Test पब्लिश हो गया!\n\n- **टेस्ट का नाम:** ${doc.title}\n- **कुल प्रश्न:** ${parsedRaw.length}\n- **समय:** ${doc.durationMin} मिनट\n\n> सभी छात्रों के **Dashboard** पर यह टेस्ट Live हो चुका है और Push Notification भेज दिया गया है!`;
            }

            // Extract question count, minutes, and topic from natural language
            const cntM = userText.match(/(\d{1,2})\s*(?:mcq|prashn|question|ques|प्रश्न|सवाल)/i);
            const minM = userText.match(/(\d{1,3})\s*(?:min|minute|मिनट)/i);
            const count = cntM ? Math.max(3, Math.min(30, Number(cntM[1]))) : 10;
            const durationMin = minM ? Math.max(2, Math.min(180, Number(minM[1]))) : Math.max(5, Math.ceil(count * 1.5));
            const cleanedTopic = userText
                .replace(/\d{1,2}\s*(?:mcq|prashn|question|ques|प्रश्न|सवाल)/gi, '')
                .replace(/\d{1,3}\s*(?:min|minute|मिनट)/gi, '')
                .replace(/(mcq|cbt|test|quiz|bana|banao|banado|bna|do|please|plz|create|publish|upload|dal|start|karo|kar|ke|ka|ki|par|pe|live|तैयार|बना|दो|करो|टेस्ट|का|की|पर|के|लिए|लाइव|डाल)/gi, ' ')
                .replace(/\s+/g, ' ').trim();

            if (cleanedTopic.length < 3) {
                return `### 📝 बिल्कुल बना देती हूँ ${user.name} जी! 😊\n\nबस मुझे ये **3 छोटी चीज़ें** बता दीजिए:\n- **Topic / Chapter:** (जैसे: *Class 10 Geography Chapter 1*)\n- **कितने प्रश्न:** (जैसे: *10 MCQ*)\n- **समय:** (जैसे: *15 मिनट*)\n\n> उदाहरण: *"Class 10 Geography sansadhan ka 10 MCQ CBT test 15 minute ka bana do"*`;
            }

            const gen = await bharti.generateMcqQuestionsWithAI({ topic: cleanedTopic, subject: cleanedTopic, count });
            if (!gen.ok || !gen.questions || !gen.questions.length) {
                return `### ⚠️ छोटा-सा तकनीकी पेंच आ गया\n\nजी **${user.name}** जी, अभी AI से **${cleanedTopic}** के MCQ जनरेट नहीं हो पाए। कोई बात नहीं — आप डैशबोर्ड पर **📝 CBT MCQ Test** बटन दबाकर अपने प्रश्न सीधे पेस्ट या टाइप करके तुरंत Live कर सकते हैं! 😊`;
            }
            const doc = {
                id: 'mcq_' + uid(), title: `${cleanedTopic.slice(0, 80)} — CBT Test`, subject: cleanedTopic.slice(0, 40),
                durationMin, isLive: true, questions: gen.questions, createdBy: user.name, createdById: user.id, createdAt: new Date().toISOString()
            };
            await db.insert('mcq_tests', doc);
            emitDbChange('mcq_test', { id: doc.id, title: doc.title, isLive: true });
            dispatchPushToSubs(
                (s) => s.role === 'student' || s.role === 'guest' || !s.userId,
                { title: `📝 Live CBT Test: ${doc.title}`, body: `${doc.questions.length} प्रश्न • ${durationMin} मिनट — अभी Dashboard से टेस्ट दें!`, icon: '/icons/icon-192.png?v=3', badge: '/icons/icon-192.png?v=3', url: '/#/dash' }
            ).catch(() => { });
            return `### 🎉 Live CBT MCQ Test तैयार और पब्लिश हो गया!\n\n- **टेस्ट का नाम:** ${doc.title}\n- **कुल प्रश्न:** ${doc.questions.length} (मानक MCQ)\n- **समय:** ${durationMin} मिनट\n- **तैयारकर्ता:** BHARTI Agent (${gen.provider})\n\n> सभी छात्रों के **Dashboard** पर यह परीक्षा लाइव दिख रही है और Push अलर्ट भी भेज दिया गया है! ✅`;
        }
        return null;
    };

    const activateOnlineAdminOrDirector = async ({ roleWanted, staffId, reasonLabel, customReplyText }) => {
        let targetStaff = staffId ? await db.get('users', staffId) : null;
        if (!targetStaff && roleWanted === 'admin') {
            const allUsers = await db.all('users');
            targetStaff = allUsers.find((x) => normalizeRole(x.role) === 'director' && x.status !== 'inactive' && hasPerm(x, 'bharti_chat'))
                || allUsers.find((x) => normalizeRole(x.role) === 'admin' && x.status !== 'inactive')
                || null;
        }
        const targetName = targetStaff
            ? targetStaff.name
            : (roleWanted === 'teacher' ? 'Subject Teacher' : 'Admin / Director');

        patch.mode = 'waiting_staff';
        patch.targetRole = roleWanted === 'teacher' ? 'teacher' : 'admin';
        patch.targetStaffId = targetStaff ? targetStaff.id : '';
        patch.targetStaffName = targetName;
        patch.staffOnlineNotified = false;

        let recipients = [];
        if (roleWanted === 'teacher') {
            if (targetStaff && targetStaff.email) recipients.push(targetStaff.email);
            recipients = Array.from(new Set(recipients.concat(await getAdminAndDirectorEmails())));
        } else {
            recipients = await getAdminAndDirectorEmails();
        }
        const who = user
            ? `${user.name} (${user.roll || normalizeRole(user.role)})`
            : `${thread.userName || 'Website Visitor'} ${thread.userPhone ? '(' + thread.userPhone + ')' : ''}`;
        for (const mailTo of recipients) {
            sendBrevoEmail({
                to: mailTo,
                subject: `🔔 ${reasonLabel}: ${who} — BBCC BHARTI Live Chat`,
                html: `<div style="font-family:system-ui,sans-serif;padding:20px;background:#0b1220;color:#f8fafc;border-radius:14px;border:1px solid #38bdf8">
                    <h2 style="color:#38bdf8;margin-top:0">💬 ${escHtml(reasonLabel)} — ऑनलाइन चैट Active हुई</h2>
                    <p><b>User:</b> ${escHtml(who)} ${user && user.phone ? '• Mobile: ' + escHtml(user.phone) : ''}</p>
                    <p><b>संदेश:</b> ${escHtml(userText)}</p>
                    <p style="color:#f5c542">BHARTI ने आपको इस ऑनलाइन चैट में Active कर दिया है। अभी BBCC Portal Dashboard पर <b>"Live Chat Requests"</b> खोलकर सीधा जवाब दें!</p>
                </div>`
            }).catch(() => { });
        }
        // Web Push Notification to Admin & Directors (and target Teacher if teacher chat) -> click opens chat directly!
        const allStaffUsers = await db.all('users');
        const allowedStaffIds = new Set(
            allStaffUsers
                .filter((u) => {
                    const r = normalizeRole(u.role);
                    if (u.status === 'inactive') return false;
                    if (r === 'admin') return true;
                    if (r === 'director') return hasPerm(u, 'bharti_chat');
                    if (r === 'teacher' && roleWanted === 'teacher') return !targetStaff || targetStaff.id === u.id;
                    return false;
                })
                .map((u) => u.id)
        );
        dispatchPushToSubs(
            (s) => (s.userId && allowedStaffIds.has(s.userId)) || s.role === 'admin' || s.role === 'director',
            {
                title: `💬 Live Chat Request: ${who}`,
                body: userText.slice(0, 140),
                icon: '/bharti-avatar.jpg',
                badge: '/icons/icon-192.png?v=3',
                url: `/#/dash?openChat=${encodeURIComponent(thread.id)}`
            }
        ).catch(() => { });
        emitDbChange('bharti_live_req', { threadId: thread.id, who });

        return {
            id: 'bm_' + uid(),
            sender: 'bharti',
            senderName: 'BHARTI (Admin/Director Online)',
            text: customReplyText || `🔔 मैंने **${targetName}** को **ईमेल अलर्ट** भेज दिया है और उन्हें इस **ऑनलाइन चैट में Active** कर दिया है।\nजैसे ही Admin / Director ऑनलाइन आते हैं, **यहीं इसी चैट में** आपसे बात करेंगे!`,
            escalated: true,
            createdAt: new Date().toISOString()
        };
    };

    // 1. Live Handoff to Teacher / Admin / Director OR Staff Developer Agent
    const agentReply = await tryStaffAgent();
    if (agentReply) {
        replyMsg = {
            id: 'bm_' + uid(),
            sender: 'bharti',
            senderName: 'BHARTI Agent (Dev & Data Operator)',
            text: agentReply,
            provider: 'agent',
            escalated: false,
            createdAt: new Date().toISOString()
        };
    } else if (detectedRole) {
        replyMsg = await activateOnlineAdminOrDirector({
            roleWanted: detectedRole,
            staffId: connectStaffId,
            reasonLabel: detectedRole === 'admin' ? 'Admin / Director Chat Request' : 'Teacher Chat Request'
        });
    } else if (thread.mode === 'waiting_staff' || thread.mode === 'live_connected') {
        if (thread.mode === 'waiting_staff') {
            replyMsg = {
                id: 'bm_' + uid(),
                sender: 'bharti',
                senderName: 'BHARTI',
                text: `⏳ आपका संदेश लाइव लाइन में जोड़ दिया गया है। **${thread.targetStaffName || 'Admin / Director'}** के आते ही यहीं ऑनलाइन चैट में जवाब मिलेगा।`,
                createdAt: new Date().toISOString()
            };
        }
    } else {
        // Normal BHARTI AI + Study PDF Reader + Custom Knowledge + Learned Memory
        const [books, seriesList] = await Promise.all([db.all('library'), db.all('series')]);
        const aiRes = await bharti.generateBhartiReply({
            message: userText,
            user,
            site,
            pubBooksCount: books.length,
            pubSeriesCount: seriesList.length,
            history: messages.slice(-10),
            db,
            hasContentAccess,
            uid
        });
        replyMsg = {
            id: 'bm_' + uid(),
            sender: 'bharti',
            senderName: 'BHARTI (Director Desk)',
            text: aiRes.text,
            provider: aiRes.provider || 'local',
            model: aiRes.model || '',
            matchedBooks: aiRes.matchedBooks || [],
            escalated: false,
            createdAt: new Date().toISOString()
        };
    }

    if (replyMsg) messages.push(replyMsg);
    patch.messages = messages.slice(-80);
    await db.update('bharti_chats', thread.id, patch);
    const updated = await db.get('bharti_chats', thread.id);
    res.json({ ok: true, thread: updated, replyMsg });
}));

// ---- Admin / Permitted Director: Manage BHARTI Memory Q&A
app.get('/api/bharti/memory', authStaffPerm('settings_site'), wrap(async (req, res) => {
    const items = (await db.all('bharti_memory')).sort((a, b) => String(b.updatedAt || b.createdAt).localeCompare(String(a.updatedAt || a.createdAt)));
    res.json({ items });
}));

app.post('/api/bharti/memory', authStaffPerm('settings_site'), wrap(async (req, res) => {
    const question = str(req.body.question, 300);
    const answer = str(req.body.answer, 1200);
    if (question.length < 3 || answer.length < 4) return bad(res, 'सवाल व उत्तर दोनों लिखें');
    await bharti.recordLearnedMemory({ db, uid, question, answer, source: 'admin_manual' });
    const items = (await db.all('bharti_memory')).sort((a, b) => String(b.updatedAt || b.createdAt).localeCompare(String(a.updatedAt || a.createdAt)));
    res.json({ ok: true, items });
}));

app.delete('/api/bharti/memory/:id', authStaffPerm('settings_site'), wrap(async (req, res) => {
    await db.remove('bharti_memory', req.params.id);
    res.json({ ok: true });
}));

app.get('/api/bharti/live-requests', authStaffPerm('bharti_chat', true), wrap(async (req, res) => {
    await purgeExpiredChats();
    const all = await db.all('bharti_chats');
    const role = normalizeRole(req.user.role);
    const list = all
        .filter((t) => t.mode === 'waiting_staff' || t.mode === 'live_connected')
        .filter((t) => {
            if (role === 'admin' || role === 'director') return true;
            if (t.targetStaffId && t.targetStaffId === req.user.id) return true;
            return t.targetRole === 'teacher' && !t.targetStaffId;
        })
        .sort((a, b) => String(b.updatedAt || b.createdAt).localeCompare(String(a.updatedAt || a.createdAt)))
        .map((t) => role === 'teacher' ? Object.assign({}, t, { userPhone: '' }) : t);
    res.json({ requests: list });
}));

app.post('/api/bharti/thread/:id/reply', authStaffPerm('bharti_chat', true), wrap(async (req, res) => {
    const thread = await db.get('bharti_chats', req.params.id);
    if (!thread) return bad(res, 'चैट नहीं मिली', 404);
    const actorRole = normalizeRole(req.user.role);
    if (actorRole === 'teacher') {
        const isMine = thread.targetStaffId === req.user.id;
        const openTeacherRequest = !thread.targetStaffId && thread.targetRole === 'teacher';
        if (!isMine && !openTeacherRequest) return bad(res, 'यह चैट किसी और Staff को सौंपी गई है', 403);
    }
    const text = str(req.body.text, 1000);
    if (text.length < 1) return bad(res, 'जवाब लिखें');

    const messages = Array.isArray(thread.messages) ? thread.messages.slice() : [];
    const now = new Date().toISOString();
    const role = normalizeRole(req.user.role);
    const roleBadge = role === 'admin' ? 'Admin' : (role === 'director' ? 'Director' : 'Teacher');
    const staffMsg = {
        id: 'bm_' + uid(),
        sender: role === 'teacher' ? 'teacher' : 'admin',
        senderName: `${req.user.name} (${roleBadge})`,
        text,
        createdAt: now
    };
    messages.push(staffMsg);

    const firstOnlineReply = !thread.staffOnlineNotified;
    await db.update('bharti_chats', thread.id, {
        mode: 'live_connected',
        targetStaffId: thread.targetStaffId || req.user.id,
        targetStaffName: thread.targetStaffName || `${req.user.name} (${roleBadge})`,
        staffOnlineNotified: true,
        messages: messages.slice(-80),
        expireAt: new Date(Date.now() + CHAT_TTL_MS),
        updatedAt: now
    });

    const student = thread.userId ? await db.get('users', thread.userId) : null;
    const stuEmail = (student && student.email) || thread.userEmail;
    if (firstOnlineReply && stuEmail) {
        sendBrevoEmail({
            to: stuEmail,
            subject: `🟢 ${req.user.name} (${roleBadge}) अभी ऑनलाइन आ गए हैं — BBCC Bharti Live Chat`,
            html: `<div style="font-family:system-ui,sans-serif;padding:20px;background:#0b1220;color:#f8fafc;border-radius:14px;border:1px solid #34d399">
                <h2 style="color:#34d399;margin-top:0">💬 ${escHtml(req.user.name)} (${escHtml(roleBadge)}) ऑनलाइन आ गए हैं!</h2>
                <p>नमस्ते <b>${escHtml((student && student.name) || thread.userName || 'User')}</b>,</p>
                <p>आपकी <b>Bharti Live Chat</b> में ${escHtml(roleBadge)} ने जवाब भेजा है:</p>
                <p style="background:rgba(255,255,255,0.08);padding:12px;border-radius:10px;color:#fde68a">“${escHtml(text)}”</p>
                <p>अभी BBCC पोर्टल / ऐप खोलकर Bharti Chat में आगे बात करें।</p>
            </div>`
        }).catch(() => { });
    }

    const lastUserMsg = messages.slice(0, -1).reverse().find((m) => m.sender === 'user');
    if (lastUserMsg && lastUserMsg.text) {
        await bharti.recordLearnedMemory({ db, uid, question: lastUserMsg.text, answer: text, source: 'staff_reply' });
    }

    res.json({ ok: true, thread: await db.get('bharti_chats', thread.id), staffMsg });
}));

// ---- Zero-DB In-Memory Live Class (Admin / Director / Teacher -> Students WebRTC + Push)
app.get('/api/live/status', auth(), (req, res) => {
    if (!liveClass) return res.json({ live: null });
    const roleNow = normalizeRole(req.user.role);
    const staffView = roleNow === 'admin' || roleNow === 'director' || roleNow === 'teacher';
    const safeLive = {
        id: liveClass.id, title: liveClass.title, subject: liveClass.subject,
        hostName: liveClass.hostName, hostRole: liveClass.hostRole,
        startedAt: liveClass.startedAt, viewerCount: liveViewers.size
    };
    if (staffView) { safeLive.hostPeerId = liveClass.hostPeerId; safeLive.hostId = liveClass.hostId; }
    res.json({ live: safeLive });
});

app.post('/api/live/start', auth('admin', 'director', 'teacher'), wrap(async (req, res) => {
    const title = str(req.body.title, 120) || 'Live Class — BBCC SKILL HUB';
    const subject = str(req.body.subject, 60) || 'Live Session';
    const hostPeerId = str(req.body.hostPeerId, 80);
    if (!hostPeerId) return bad(res, 'Host peer missing');

    liveViewers.clear();
    liveClass = {
        id: 'live_' + uid(),
        title,
        subject,
        hostPeerId,
        hostId: req.user.id,
        hostName: req.user.name,
        hostRole: normalizeRole(req.user.role),
        startedAt: new Date().toISOString()
    };

    emitDbChange('live_class', {
        action: 'start',
        live: { id: liveClass.id, title: liveClass.title, subject: liveClass.subject, hostName: liveClass.hostName, hostRole: liveClass.hostRole, startedAt: liveClass.startedAt }
    });
    dispatchPushToSubs(
        (s) => s.role === 'student' || s.role === 'guest' || !s.userId,
        {
            title: '🔴 LIVE CLASS शुरू हो गई!',
            body: `${title} • ${req.user.name} अभी लाइव पढ़ा रहे हैं — View Live पर क्लिक करें!`,
            icon: '/icons/icon-192.png?v=3',
            badge: '/icons/icon-192.png?v=3',
            url: '/#/dash?joinLive=1'
        }
    ).catch(() => { });
    db.insert('app_notifications', {
        id: 'ntf_' + uid(),
        target: 'all',
        targetUserId: '',
        title: '🔴 LIVE CLASS शुरू हो गई!',
        body: `${title} (${subject}) • ${req.user.name} अभी लाइव पढ़ा रहे हैं!`,
        url: '/#/dash?joinLive=1',
        from: req.user.name,
        createdAt: new Date().toISOString()
    }).catch(() => { });
    (async () => {
        const waMsg = `🔴 *LIVE CLASS शुरू हो गई!*\n\n📚 *टॉपिक:* ${title} (${subject})\n👨‍🏫 *शिक्षक:* ${req.user.name}\n🌐 *अभी जुड़ें:* https://balbharticoachingcenter.onrender.com/#/dash?joinLive=1`;
        await notifyStaffWa(waMsg).catch(() => { });
        const users = await db.all('users').catch(() => []);
        const targets = users.filter((u) => normalizeRole(u.role) === 'student' && u.status !== 'inactive' && /^\d{10}$/.test(digits(u.phone)));
        if (targets.length) await runWaBatchSend(targets, waMsg, getIstNowParts().date, { skipPush: true }).catch(() => { });
    })();

    res.json({ ok: true, live: liveClass });
}));

app.post('/api/live/stop', auth('admin', 'director', 'teacher'), (req, res) => {
    if (liveClass && req.user.role !== 'admin' && liveClass.hostId !== req.user.id) {
        return bad(res, 'सिर्फ क्लास शुरू करने वाले या Admin इसे बंद कर सकते हैं', 403);
    }
    liveClass = null;
    liveViewers.clear();
    emitDbChange('live_class', { action: 'stop' });
    res.json({ ok: true });
});

app.post('/api/live/signal', auth(), (req, res) => {
    if (!liveClass) return bad(res, 'अभी कोई Live Class नहीं चल रही है', 404);
    const kind = str(req.body.kind, 20);
    const fromPeer = str(req.body.fromPeer, 80);
    const senderRole = normalizeRole(req.user.role);
    const senderIsStaff = senderRole === 'admin' || senderRole === 'director' || senderRole === 'teacher';
    const toPeer = senderIsStaff ? (str(req.body.toPeer, 80) || liveClass.hostPeerId) : liveClass.hostPeerId;
    if (!kind || !fromPeer || !toPeer) return bad(res, 'Invalid signal');

    const role = normalizeRole(req.user.role);
    if (kind === 'ctrl' && role !== 'admin' && role !== 'director' && role !== 'teacher') {
        return bad(res, 'सिर्फ Admin / Director / Teacher ही Student का Mic या Camera कंट्रोल कर सकते हैं', 403);
    }

    if (kind === 'join') {
        liveViewers.set(fromPeer, { userId: req.user.id, name: req.user.name, roll: req.user.roll || '' });
    } else if (kind === 'leave') {
        liveViewers.delete(fromPeer);
    }
    const viewers = Array.from(liveViewers.entries()).map(([p, v]) => ({ peerId: p, name: v.name, roll: v.roll || '' }));
    const delivered = emitToPeer(toPeer, {
        col: 'live_sig',
        liveId: liveClass.id,
        kind,
        fromPeer,
        fromName: req.user.name,
        viewerCount: liveViewers.size,
        viewers,
        payload: req.body.payload || null
    });
    res.json({ ok: true, delivered, viewerCount: liveViewers.size, viewers });
});

// ---- Live CBT MCQ Test Builder, Auto-Formatter & Daily Score Report Email
function parseRawMcqText(rawText) {
    // Normalize inline options like "A) foo B) bar C) baz D) qux" onto separate lines
    const pre = String(rawText || '')
        .replace(/\r/g, '')
        .replace(/\s+(\(?[A-Da-dक-घ][\)\.:]\s+)/g, '\n$1')
        .replace(/\s+((?:Ans|Answer|उत्तर|सही\s*उत्तर)\s*[:\-=\)])/gi, '\n$1');
    const blocks = pre.split(/\n(?=\s*(?:Q\.?\s*\d+|\d+[\).:\-\s]+|प्र\.?\s*\d+))/i).map((b) => b.trim()).filter(Boolean);
    const letterToIdx = { a: 0, b: 1, c: 2, d: 3, 'क': 0, 'ख': 1, 'ग': 2, 'घ': 3 };
    const out = [];
    for (const blk of blocks) {
        const lines = blk.split('\n').map((l) => l.trim()).filter(Boolean);
        if (!lines.length) continue;
        let ansIndex = 0;
        const optLines = [];
        const qParts = [];
        for (const ln of lines) {
            const am = ln.match(/^(?:ans|answer|उत्तर|सही\s*उत्तर)\s*[:\-=\)]?\s*\(?([a-dक-घ1-4])\)?/i);
            if (am) {
                const k = am[1].toLowerCase();
                ansIndex = letterToIdx[k] !== undefined ? letterToIdx[k] : Math.max(0, Math.min(3, (Number(k) || 1) - 1));
                continue;
            }
            const om = ln.match(/^\(?([a-dA-Dक-घ1-4])[\).:\-]\s*(.+)/);
            if (om && optLines.length < 4 && (optLines.length > 0 || qParts.length > 0)) {
                optLines.push(om[2].trim());
                continue;
            }
            if (!optLines.length) qParts.push(ln.replace(/^(?:Q\.?\s*\d+|प्र\.?\s*\d+|\d+)[\).:\-\s]*/i, '').trim());
        }
        const q = qParts.join(' ').trim();
        if (q.length >= 3 && optLines.length >= 2) {
            while (optLines.length < 4) optLines.push('उपरोक्त में से कोई नहीं');
            out.push({ q: q.slice(0, 400), options: optLines.slice(0, 4).map((x) => x.slice(0, 200)), ansIndex: Math.max(0, Math.min(3, ansIndex)) });
        }
    }
    return out;
}

async function purgeExpiredMcqTests() {
    try {
        const tests = await db.all('mcq_tests');
        const now = Date.now();
        for (const t of tests) {
            if (t.neverExpire || !t.expiresAt) continue;
            const exp = new Date(t.expiresAt).getTime();
            if (exp && exp <= now) {
                await db.remove('mcq_tests', t.id).catch(() => { });
            }
        }
    } catch { }
}

function normMcqExpiry(body) {
    const neverExpire = body.neverExpire === true || body.neverExpire === 'true' || !body.expiresAt;
    if (neverExpire) return { neverExpire: true, expiresAt: '' };
    const d = new Date(body.expiresAt);
    if (Number.isNaN(d.getTime())) return { neverExpire: true, expiresAt: '' };
    return { neverExpire: false, expiresAt: d.toISOString() };
}

app.post('/api/mcq/generate', auth('admin', 'director', 'teacher'), wrap(async (req, res) => {
    const topic = str(req.body.topic, 160);
    const subject = str(req.body.subject, 80) || 'General';
    const count = Math.max(3, Math.min(30, Number(req.body.count) || 10));
    const durationMin = Math.max(2, Math.min(180, Number(req.body.durationMin) || Math.max(5, Math.ceil(count * 1.5))));
    const publishLive = req.body.publishLive !== false;
    const title = str(req.body.title, 120) || `${topic} — CBT MCQ Test`;
    if (topic.length < 2) return bad(res, 'कृपया Topic / Chapter का नाम लिखें');
    const gen = await bharti.generateMcqQuestionsWithAI({ topic, subject, count });
    if (!gen.ok || !gen.questions || !gen.questions.length) {
        return bad(res, 'AI MCQ जनरेट नहीं हो पाया (GEMINI/GROQ API Key जाँचें या नीचे कच्चे प्रश्न पेस्ट करें)', 502);
    }
    if (!publishLive) return res.json({ ok: true, questions: gen.questions, provider: gen.provider });
    const exp = normMcqExpiry(req.body);
    const doc = {
        id: 'mcq_' + uid(), title, subject, durationMin, isLive: true,
        resultsPublished: false, neverExpire: exp.neverExpire, expiresAt: exp.expiresAt,
        questions: gen.questions, createdBy: req.user.name, createdById: req.user.id, createdAt: new Date().toISOString()
    };
    await db.insert('mcq_tests', doc);
    emitDbChange('mcq_test', { id: doc.id, title, isLive: true });
    dispatchPushToSubs(
        (s) => s.role === 'student' || s.role === 'guest' || !s.userId,
        { title: `📝 Live CBT Test: ${title}`, body: `${doc.questions.length} प्रश्न • ${durationMin} मिनट — अभी Dashboard से टेस्ट दें!`, icon: '/icons/icon-192.png?v=3', badge: '/icons/icon-192.png?v=3', url: '/#/dash' }
    ).catch(() => { });
    db.insert('app_notifications', { id: 'ntf_' + uid(), target: 'all', targetUserId: '', title: `📝 Live CBT Test: ${title}`, body: `${doc.questions.length} प्रश्न • ${durationMin} मिनट`, url: '/#/dash', from: req.user.name, createdAt: new Date().toISOString() }).catch(() => { });
    res.json({ ok: true, test: doc, provider: gen.provider });
}));

async function sendDailyMcqReportEmail(targetTestId = '') {
    const [tests, results, users] = await Promise.all([db.all('mcq_tests'), db.all('mcq_results'), db.all('users')]);
    const todayPrefix = new Date().toISOString().slice(0, 10);
    const filtered = results.filter((r) => targetTestId ? r.testId === targetTestId : String(r.submittedAt || '').startsWith(todayPrefix));
    if (!filtered.length) return { ok: true, sent: 0, count: 0 };
    const testMap = new Map(tests.map((t) => [t.id, t]));
    const rowsHtml = filtered.map((r) => {
        const t = testMap.get(r.testId);
        return `<tr><td style="padding:6px 10px;border:1px solid #334155">${escHtml(r.studentName || '-')}</td><td style="padding:6px 10px;border:1px solid #334155">${escHtml(r.studentRoll || '-')}</td><td style="padding:6px 10px;border:1px solid #334155">${escHtml((t && t.title) || r.testTitle || '-')}</td><td style="padding:6px 10px;border:1px solid #334155;font-weight:700;color:#fde68a">${r.score}/${r.total}</td></tr>`;
    }).join('');
    const recipients = Array.from(new Set(
        (await getAdminAndDirectorEmails()).concat(
            users.filter((u) => normalizeRole(u.role) === 'teacher' && u.status !== 'inactive' && u.email).map((u) => String(u.email).trim().toLowerCase())
        )
    ));
    for (const mailTo of recipients) {
        await sendBrevoEmail({
            to: mailTo,
            subject: `📊 BBCC CBT MCQ Test Score Report (${todayPrefix}) — ${filtered.length} Results`,
            html: `<div style="font-family:system-ui,sans-serif;padding:20px;background:#0b1220;color:#f8fafc;border-radius:14px;border:1px solid #f5c542">
                <h2 style="color:#f5c542;margin-top:0">📊 BHARTI — Daily CBT MCQ Score Report</h2>
                <p>कुल सबमिशन: <b>${filtered.length}</b> (${escHtml(todayPrefix)})</p>
                <table style="border-collapse:collapse;width:100%;font-size:13px"><thead><tr style="background:#1e293b"><th style="padding:6px 10px;border:1px solid #334155">Student</th><th style="padding:6px 10px;border:1px solid #334155">Roll</th><th style="padding:6px 10px;border:1px solid #334155">Test</th><th style="padding:6px 10px;border:1px solid #334155">Score</th></tr></thead><tbody>${rowsHtml}</tbody></table>
            </div>`
        }).catch(() => { });
    }
    return { ok: true, sent: recipients.length, count: filtered.length };
}

app.post('/api/mcq/parse', auth('admin', 'director', 'teacher'), wrap(async (req, res) => {
    const rawText = str(req.body.rawText, 20000);
    if (!rawText) return bad(res, 'कृपया प्रश्न और उत्तर पेस्ट करें');
    const questions = parseRawMcqText(rawText);
    if (!questions.length) return bad(res, 'कोई सही MCQ फॉर्मेट नहीं मिला। उदाहरण:\n1. भारत की राजधानी?\nA) दिल्ली\nB) मुंबई\nC) पटना\nD) कोलकाता\nAns: A');
    res.json({ ok: true, questions, count: questions.length });
}));

app.get('/api/mcq/tests', auth(), wrap(async (req, res) => {
    await purgeExpiredMcqTests();
    const role = normalizeRole(req.user.role);
    const isStaff = role === 'admin' || role === 'director' || role === 'teacher';
    const [tests, allRes] = await Promise.all([db.all('mcq_tests'), db.all('mcq_results')]);
    const list = tests
        .filter((t) => isStaff || t.isLive)
        .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
        .map((t) => {
            const mine = allRes.find((r) => r.testId === t.id && r.studentId === req.user.id);
            const resPub = !!t.resultsPublished;
            const subCount = allRes.filter((r) => r.testId === t.id).length;
            return {
                id: t.id, title: t.title, subject: t.subject, durationMin: t.durationMin || 15,
                isLive: !!t.isLive, resultsPublished: resPub,
                neverExpire: t.neverExpire !== false && !t.expiresAt, expiresAt: t.expiresAt || '',
                total: (t.questions || []).length, subCount, createdAt: t.createdAt,
                createdBy: t.createdBy || '', createdById: t.createdById || '',
                canDelete: role === 'admin' || t.createdById === req.user.id,
                myResult: mine ? {
                    submitted: true, submittedAt: mine.submittedAt,
                    score: (isStaff || resPub) ? mine.score : null,
                    total: mine.total,
                    answers: (isStaff || resPub) ? (mine.answers || []) : []
                } : null,
                questions: (t.questions || []).map((q, i) => (isStaff || (resPub && mine)) ? { idx: i, q: q.q, options: q.options, ansIndex: q.ansIndex } : { idx: i, q: q.q, options: q.options })
            };
        });
    res.json({ tests: list });
}));

app.post('/api/mcq/tests', auth('admin', 'director', 'teacher'), wrap(async (req, res) => {
    const title = str(req.body.title, 120);
    const subject = str(req.body.subject, 80) || 'General';
    const durationMin = Math.max(2, Math.min(180, Number(req.body.durationMin) || 15));
    const isLive = req.body.isLive !== false;
    let questions = Array.isArray(req.body.questions) ? req.body.questions : [];
    if (!questions.length && req.body.rawText) questions = parseRawMcqText(str(req.body.rawText, 20000));
    if (!title) return bad(res, 'टेस्ट का नाम लिखें');
    if (!questions.length) return bad(res, 'कम से कम 1 वैध MCQ प्रश्न आवश्यक है');
    const cleanQs = questions.slice(0, 100).map((q) => ({
        q: str(q.q, 400),
        options: (Array.isArray(q.options) ? q.options : []).slice(0, 4).map((o) => str(o, 200)),
        ansIndex: Math.max(0, Math.min(3, Number(q.ansIndex) || 0))
    })).filter((q) => q.q && q.options.length >= 2);
    const exp = normMcqExpiry(req.body);
    const doc = {
        id: 'mcq_' + uid(), title, subject, durationMin, isLive,
        resultsPublished: false, neverExpire: exp.neverExpire, expiresAt: exp.expiresAt,
        questions: cleanQs, createdBy: req.user.name, createdById: req.user.id, createdAt: new Date().toISOString()
    };
    await db.insert('mcq_tests', doc);
    emitDbChange('mcq_test', { id: doc.id, title, isLive });
    if (isLive) {
        dispatchPushToSubs(
            (s) => s.role === 'student' || s.role === 'guest' || !s.userId,
            { title: `📝 Live CBT Test: ${title}`, body: `${cleanQs.length} प्रश्न • ${durationMin} मिनट — अभी Dashboard से टेस्ट दें!`, icon: '/icons/icon-192.png?v=3', badge: '/icons/icon-192.png?v=3', url: '/#/dash' }
        ).catch(() => { });
        db.insert('app_notifications', { id: 'ntf_' + uid(), target: 'all', targetUserId: '', title: `📝 Live CBT Test: ${title}`, body: `${cleanQs.length} प्रश्न • ${durationMin} मिनट`, url: '/#/dash', from: req.user.name, createdAt: new Date().toISOString() }).catch(() => { });
    }
    res.json({ ok: true, test: doc });
}));

app.delete('/api/mcq/tests/:id', auth('admin', 'director', 'teacher'), wrap(async (req, res) => {
    const test = await db.get('mcq_tests', req.params.id);
    if (!test) return bad(res, 'टेस्ट नहीं मिला', 404);
    const role = normalizeRole(req.user.role);
    if (role !== 'admin' && test.createdById !== req.user.id) {
        return bad(res, 'आप केवल अपना बनाया हुआ टेस्ट ही डिलीट कर सकते हैं', 403);
    }
    await db.remove('mcq_tests', test.id);
    emitDbChange('mcq_test', { id: test.id, deleted: true });
    res.json({ ok: true });
}));

app.get('/api/mcq/tests/:id/results', auth('admin', 'director', 'teacher'), wrap(async (req, res) => {
    const test = await db.get('mcq_tests', req.params.id);
    if (!test) return bad(res, 'टेस्ट नहीं मिला', 404);
    const allRes = await db.all('mcq_results');
    const results = allRes
        .filter((r) => r.testId === test.id)
        .sort((a, b) => (b.score || 0) - (a.score || 0));
    res.json({ ok: true, test: { id: test.id, title: test.title, resultsPublished: !!test.resultsPublished }, results });
}));

app.post('/api/mcq/tests/:id/publish-results', auth('admin', 'director', 'teacher'), wrap(async (req, res) => {
    const test = await db.get('mcq_tests', req.params.id);
    if (!test) return bad(res, 'टेस्ट नहीं मिला', 404);
    const role = normalizeRole(req.user.role);
    if (role !== 'admin' && role !== 'director' && test.createdById !== req.user.id) {
        return bad(res, 'आपको Result जारी करने की अनुमति नहीं है', 403);
    }
    await db.update('mcq_tests', test.id, { resultsPublished: true, resultsPublishedAt: new Date().toISOString() });
    const [allRes, users] = await Promise.all([db.all('mcq_results'), db.all('users')]);
    const subs = allRes.filter((r) => r.testId === test.id);
    const userMap = new Map(users.map((u) => [u.id, u]));
    let emailed = 0;
    for (const r of subs) {
        const stu = userMap.get(r.studentId);
        if (stu && stu.email) {
            sendBrevoEmail({
                to: stu.email,
                subject: `🎉 Result जारी हुआ: ${test.title} — Score: ${r.score}/${r.total}`,
                html: `<div style="font-family:system-ui,sans-serif;padding:20px;background:#0b1220;color:#f8fafc;border-radius:14px;border:1px solid #f5c542">
                    <h2 style="color:#f5c542;margin-top:0">🎉 CBT MCQ Test Result जारी!</h2>
                    <p>नमस्ते <b>${escHtml(stu.name || r.studentName)}</b>,</p>
                    <p><b>${escHtml(test.title)}</b> का आपका रिजल्ट और सही Answer Key अब Dashboard पर लाइव है:</p>
                    <div style="font-size:26px;font-weight:800;color:#34d399;margin:10px 0">${r.score} / ${r.total}</div>
                    <p>अभी <b>BBCC Skill Hub</b> ऐप खोलकर अपना पूरा Answer Key देखें!</p>
                </div>`
            }).catch(() => { });
            emailed++;
        }
    }
    dispatchPushToSubs(
        (s) => subs.some((r) => r.studentId === s.userId),
        { title: `🎉 Result जारी: ${test.title}`, body: 'अपना स्कोर और सही उत्तर देखने के लिए Dashboard खोलें!', icon: '/icons/icon-192.png?v=3', badge: '/icons/icon-192.png?v=3', url: '/#/dash' }
    ).catch(() => { });
    emitDbChange('mcq_test', { id: test.id, resultsPublished: true });
    res.json({ ok: true, resultsPublished: true, emailed, count: subs.length });
}));

app.post('/api/mcq/tests/:id/submit', auth(), wrap(async (req, res) => {
    await purgeExpiredMcqTests();
    const test = await db.get('mcq_tests', req.params.id);
    if (!test || !test.isLive) return bad(res, 'टेस्ट उपलब्ध नहीं है या समाप्त हो चुका है', 404);
    const existing = (await db.all('mcq_results')).find((r) => r.testId === test.id && r.studentId === req.user.id);
    if (existing) return bad(res, 'आप यह टेस्ट पहले ही दे चुके हैं (केवल 1 बार अनुमति है)', 409);
    const answers = Array.isArray(req.body.answers) ? req.body.answers.map((x) => (x === null || x === undefined) ? -1 : Number(x)) : [];
    const qs = Array.isArray(test.questions) ? test.questions : [];
    let score = 0;
    qs.forEach((q, i) => { if (answers[i] === Number(q.ansIndex)) score++; });
    const safeImg = (v) => (typeof v === 'string' && v.startsWith('data:image/') && v.length <= 160000) ? v : '';
    const rec = {
        id: 'res_' + uid(), testId: test.id, testTitle: test.title,
        studentId: req.user.id, studentName: req.user.name, studentRoll: req.user.roll || '',
        score, total: qs.length, answers,
        startPhoto: safeImg(req.body.startPhoto),
        endPhoto: safeImg(req.body.endPhoto),
        submittedAt: new Date().toISOString()
    };
    await db.insert('mcq_results', rec);
    res.json({
        ok: true,
        submitted: true,
        resultsPublished: !!test.resultsPublished,
        message: 'आपका टेस्ट सफलतापूर्वक सबमिट हो गया! Admin द्वारा Result जारी करने पर आपके Dashboard और Email पर मिलेगा।'
    });
}));

app.post('/api/mcq/report', auth('admin', 'director', 'teacher'), wrap(async (req, res) => {
    const info = await sendDailyMcqReportEmail(str(req.body.testId, 60));
    res.json(info);
}));

// ---- Offline Test Marks & Mistake Register (Admin, Director & Teacher) + Auto-Delete Date + Targeted Send + Result Checker
async function purgeExpiredOfflineMarks() {
    const todayIst = getIstNowParts().date;
    const all = await db.all('offline_marks').catch(() => []);
    let removed = 0;
    for (const m of all) {
        if (m && m.autoDeleteDate && /^\d{4}-\d{2}-\d{2}$/.test(m.autoDeleteDate) && m.autoDeleteDate < todayIst) {
            await db.remove('offline_marks', m.id).catch(() => { });
            removed++;
        }
    }
    return removed;
}

app.get('/api/offline-marks', auth('admin', 'director', 'teacher'), wrap(async (req, res) => {
    await purgeExpiredOfflineMarks();
    const isDir = normalizeRole(req.user.role) === 'director';
    const list = (await db.all('offline_marks'))
        .filter((m) => !isDir || userHasCourseAccess(req.user, m.course))
        .sort((a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')));
    res.json({ ok: true, sheets: list });
}));

app.post('/api/offline-marks', auth('admin', 'director', 'teacher'), wrap(async (req, res) => {
    await purgeExpiredOfflineMarks();
    const course = str(req.body.course, 120);
    const sessionYear = str(req.body.sessionYear, 30);
    const subject = str(req.body.subject, 80);
    const subSubject = str(req.body.subSubject, 80);
    const unitType = req.body.unitType === 'UNIT' ? 'UNIT' : 'CHAPTER';
    const unitNo = str(req.body.unitNo, 30);
    const examDate = /^\d{4}-\d{2}-\d{2}$/.test(String(req.body.examDate || '')) ? String(req.body.examDate) : getIstNowParts().date;
    const autoDeleteDate = /^\d{4}-\d{2}-\d{2}$/.test(String(req.body.autoDeleteDate || ''))
        ? String(req.body.autoDeleteDate)
        : new Date(Date.now() + 30 * 86400000 + 5.5 * 3600000).toISOString().slice(0, 10);
    const objTotal = Math.max(0, Math.round(Number(req.body.objTotal) || 0));
    const subTotal = Math.max(0, Math.round(Number(req.body.subTotal) || 0));

    if (!course) return bad(res, 'कृपया Class / Course चुनें');
    if (!subject) return bad(res, 'कृपया Subject चुनें या लिखें');
    if (normalizeRole(req.user.role) === 'director' && !userHasCourseAccess(req.user, course)) {
        return bad(res, 'आप सिर्फ अपने assigned Course के Marks सेव कर सकते हैं', 403);
    }

    const rawEntries = Array.isArray(req.body.entries) ? req.body.entries : [];
    const entries = rawEntries.slice(0, 500).map((e) => ({
        studentId: str(e.studentId, 80),
        roll: str(e.roll, 40),
        name: str(e.name, 80),
        fatherName: str(e.fatherName, 80),
        objMarks: e.objMarks === '' || e.objMarks === null || e.objMarks === undefined ? '' : Math.max(0, Number(e.objMarks) || 0),
        subMarks: e.subMarks === '' || e.subMarks === null || e.subMarks === undefined ? '' : Math.max(0, Number(e.subMarks) || 0),
        mistakeNote: str(e.mistakeNote || '', 15000)
    })).filter((e) => e.studentId);

    const existingId = str(req.body.id, 80);
    const existing = existingId ? await db.get('offline_marks', existingId) : null;
    const nowIso = new Date().toISOString();
    const sheetDoc = {
        id: existing ? existing.id : 'omk_' + uid(),
        course,
        sessionYear,
        subject,
        subSubject,
        unitType,
        unitNo,
        examDate,
        autoDeleteDate,
        objTotal,
        subTotal,
        entries,
        byId: existing ? existing.byId : req.user.id,
        byName: req.user.name,
        byRole: req.user.role,
        lastSentAt: existing ? (existing.lastSentAt || '') : '',
        createdAt: existing ? existing.createdAt : nowIso,
        updatedAt: nowIso
    };
    if (existing) await db.update('offline_marks', existing.id, sheetDoc);
    else await db.insert('offline_marks', sheetDoc);

    res.json({ ok: true, sheet: sheetDoc, message: `Marks सेव हो गए ✅ (Auto-Delete: ${autoDeleteDate})` });
}));

app.delete('/api/offline-marks/:id', auth('admin', 'director', 'teacher'), wrap(async (req, res) => {
    const doc = await db.get('offline_marks', req.params.id);
    if (!doc) return bad(res, 'Test Record नहीं मिला', 404);
    if (normalizeRole(req.user.role) === 'director' && !userHasCourseAccess(req.user, doc.course)) {
        return bad(res, 'अनुमति नहीं है', 403);
    }
    await db.remove('offline_marks', doc.id);
    res.json({ ok: true, message: 'पुराना टेस्ट डिलीट हो गया 🗑️' });
}));

app.post('/api/offline-marks/:id/send', auth('admin', 'director', 'teacher'), wrap(async (req, res) => {
    await purgeExpiredOfflineMarks();
    const doc = await db.get('offline_marks', req.params.id);
    if (!doc) return bad(res, 'पहले Marks को Save करें', 404);
    if (normalizeRole(req.user.role) === 'director' && !userHasCourseAccess(req.user, doc.course)) {
        return bad(res, 'अनुमति नहीं है', 403);
    }

    const wantWa = req.body.sendWa !== false;
    const wantEmail = req.body.sendEmail !== false;
    const wantPush = req.body.sendPush !== false && !(normalizeRole(req.user.role) === 'teacher' && req.user.canSendPush === false);

    const allUsers = await db.all('users');
    const stuMap = new Map(
        allUsers
            .filter((u) => normalizeRole(u.role) === 'student' && u.status !== 'inactive' && coursesMatch(u.course, doc.course) && (!doc.sessionYear || !u.sessionYear || String(u.sessionYear).trim() === String(doc.sessionYear).trim()))
            .map((u) => [u.id, u])
    );

    const subjLine = doc.subSubject ? `${doc.subject} (${doc.subSubject})` : doc.subject;
    const unitLine = doc.unitNo ? `${doc.unitType} ${doc.unitNo}` : doc.unitType;
    const grandTotal = (Number(doc.objTotal) || 0) + (Number(doc.subTotal) || 0);
    const resultUrl = 'https://balbharticoachingcenter.onrender.com/#/result';

    let waSent = 0, emailSent = 0, pushSent = 0, matchedCount = 0;

    for (const ent of (Array.isArray(doc.entries) ? doc.entries : [])) {
        const stu = stuMap.get(ent.studentId);
        if (!stu) continue;
        const hasAnyMark = ent.objMarks !== '' || ent.subMarks !== '' || Boolean(ent.mistakeNote && ent.mistakeNote.trim());
        if (!hasAnyMark) continue;
        matchedCount++;

        const objM = Number(ent.objMarks) || 0;
        const subM = Number(ent.subMarks) || 0;
        const gotTotal = objM + subM;
        const pct = grandTotal > 0 ? Math.round((gotTotal / grandTotal) * 100) : 0;
        const noteTxt = (ent.mistakeNote || '').trim();

        const waMsg = `📊 *BBCC Skill Hub — Test Result & सुधार रिपोर्ट*\n\n👤 *छात्र:* ${stu.name} (${stu.roll || '-'})\n📚 *Class:* ${doc.course}\n📖 *विषय:* ${subjLine}${unitLine ? `\n🧩 *${unitLine}*` : ''}\n📅 *तारीख:* ${doc.examDate}\n\n✅ *Objective:* ${ent.objMarks !== '' ? objM : '-'} / ${doc.objTotal}\n✍️ *Written / Sub:* ${ent.subMarks !== '' ? subM : '-'} / ${doc.subTotal}\n🏆 *कुल अंक:* ${gotTotal} / ${grandTotal} (${pct}%)${noteTxt ? `\n\n📌 *सुधार / गलती नोट:*\n${noteTxt.slice(0, 1200)}` : ''}\n\n🔗 *ऑनलाइन रिज़ल्ट देखें:* ${resultUrl}\n— *Bal Bharti Coaching Centre (BBCC)*`;

        if (wantWa && /^\d{10}$/.test(digits(stu.phone))) {
            const okWa = await sendWaNotificationSafe(stu.phone, waMsg, { skipPush: true }).catch(() => false);
            if (okWa) waSent++;
        }

        if (wantEmail && stu.email) {
            const okEm = await sendBrevoEmail({
                to: stu.email,
                subject: `📊 Test Result: ${subjLine} — ${stu.name} (${gotTotal}/${grandTotal})`,
                html: `<div style="font-family:system-ui,sans-serif;max-width:560px;margin:auto;padding:20px;background:#0f172a;color:#f8fafc;border-radius:14px;border:1px solid #334155">
                  <h2 style="margin:0 0 6px;color:#f5c542">📊 Test Result &amp; Mistake Report</h2>
                  <p style="margin:0 0 12px;color:#cbd5e1;font-size:13px">${escHtml(doc.course)} • ${escHtml(subjLine)} ${unitLine ? '• ' + escHtml(unitLine) : ''} • ${escHtml(doc.examDate)}</p>
                  <div style="background:#1e293b;padding:12px 14px;border-radius:10px;font-size:14px;line-height:1.6">
                    <div><b>छात्र:</b> ${escHtml(stu.name)} (${escHtml(stu.roll || '-')})</div>
                    <div><b>Objective:</b> ${ent.objMarks !== '' ? objM : '-'} / ${doc.objTotal}</div>
                    <div><b>Written / Subjective:</b> ${ent.subMarks !== '' ? subM : '-'} / ${doc.subTotal}</div>
                    <div style="color:#34d399;font-size:16px;margin-top:4px"><b>कुल अंक: ${gotTotal} / ${grandTotal} (${pct}%)</b></div>
                  </div>
                  ${noteTxt ? `<div style="margin-top:12px;background:#451a03;border:1px solid #f59e0b;padding:12px;border-radius:10px;font-size:13px"><b style="color:#fde047">📌 क्या गलती हुई / सुधार नोट:</b><div style="margin-top:6px;white-space:pre-wrap;color:#fef3c7">${escHtml(noteTxt)}</div></div>` : ''}
                  <p style="margin:14px 0 0"><a href="${resultUrl}" style="display:inline-block;padding:10px 16px;background:#f5c542;color:#111827;font-weight:700;border-radius:8px;text-decoration:none">🏆 अपना Result Check करें</a></p>
                </div>`
            }).catch(() => false);
            if (okEm) emailSent++;
        }

        if (wantPush) {
            const pTitle = `📊 Result: ${subjLine} (${gotTotal}/${grandTotal})`;
            const pBody = `Obj: ${ent.objMarks !== '' ? objM : '-'}/${doc.objTotal} • Written: ${ent.subMarks !== '' ? subM : '-'}/${doc.subTotal}${noteTxt ? ' • Note: ' + noteTxt.slice(0, 90) : ''}`;
            const pushPayload = { title: pTitle, body: pBody, icon: '/icons/icon-192.png?v=3', badge: '/icons/icon-192.png?v=3', url: '/#/result' };
            await dispatchPushToSubs((s) => s.userId === stu.id, pushPayload).catch(() => { });
            await db.insert('app_notifications', {
                id: 'ntf_' + uid(),
                target: 'student',
                targetUserId: stu.id,
                title: pTitle,
                body: pBody,
                url: '/#/result',
                from: `${req.user.name} (${normalizeRole(req.user.role).toUpperCase()})`,
                createdAt: new Date().toISOString()
            }).catch(() => { });
            emitDbChange('push_alert', { target: 'student', targetUserId: stu.id, title: pTitle, body: pBody, url: '/#/result' });
            pushSent++;
        }
    }

    await db.update('offline_marks', doc.id, { lastSentAt: new Date().toISOString() });
    res.json({
        ok: true,
        stats: { matchedCount, waSent, emailSent, pushSent },
        message: `भेजा गया ✅ (Students: ${matchedCount} | WA: ${waSent} | Email: ${emailSent} | App Push: ${pushSent})`
    });
}));

// ---- Download Ranked Result Sheet PDF (Admin, Director, Teacher)
app.get('/api/offline-marks/:id/pdf', wrap(async (req, res) => {
    const tok = (req.headers.authorization || '').replace(/^Bearer\s+/i, '') || String(req.query.token || '');
    if (!tok) return bad(res, 'लॉगिन आवश्यक है', 401);
    let user = null;
    try {
        const p = jwt.verify(tok, JWT_SECRET);
        user = await db.get('users', p.id);
    } catch { return bad(res, 'अमान्य या समाप्त सत्र', 401); }
    const role = user ? normalizeRole(user.role) : '';
    if (!user || user.status === 'inactive' || !['admin', 'director', 'teacher'].includes(role)) {
        return bad(res, 'अनुमति नहीं है', 403);
    }
    const doc = await db.get('offline_marks', req.params.id);
    if (!doc) return bad(res, 'पहले Marks को Save करें', 404);
    if (role === 'director' && !userHasCourseAccess(user, doc.course)) {
        return bad(res, 'अनुमति नहीं है', 403);
    }
    const [users, site] = await Promise.all([db.all('users'), getSiteSettings()]);
    const { buffer } = resultPdf.generateRankedResultPdfBuffer(doc, users, site.boardTitle || 'BAL BHARTI COACHING CENTRE (BBCC)');
    const safeFile = `BBCC_Rank_Result_${String(doc.subject || 'Test').replace(/[^A-Za-z0-9_-]+/g, '_')}_${doc.examDate || 'sheet'}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${safeFile}"`);
    res.send(buffer);
}));

// ---- Board Member Send: Generate Ranked Result PDF & Send to Admin + Director via WhatsApp & Email
app.post('/api/offline-marks/:id/send-board', auth('admin', 'director', 'teacher'), wrap(async (req, res) => {
    await purgeExpiredOfflineMarks();
    const doc = await db.get('offline_marks', req.params.id);
    if (!doc) return bad(res, 'पहले Marks को Save करें', 404);
    if (normalizeRole(req.user.role) === 'director' && !userHasCourseAccess(req.user, doc.course)) {
        return bad(res, 'अनुमति नहीं है', 403);
    }
    const [users, site, staffAccessRaw] = await Promise.all([
        db.all('users'),
        getSiteSettings(),
        db.get('settings', 'openwa_staff_access').catch(() => null)
    ]);
    const coachingName = site.boardTitle || 'BAL BHARTI COACHING CENTRE (BBCC)';
    const { buffer, rows, objTotal, subTotal, grandTotal } = resultPdf.generateRankedResultPdfBuffer(doc, users, coachingName);
    const fileName = `BBCC_Rank_Result_${String(doc.subject || 'Test').replace(/[^A-Za-z0-9_-]+/g, '_')}_${doc.examDate || 'sheet'}.pdf`;

    const subjLine = doc.subSubject ? `${doc.subject} (${doc.subSubject})` : doc.subject;
    const unitLine = doc.unitNo ? `${doc.unitType} ${doc.unitNo}` : doc.unitType;
    const top3Txt = rows.slice(0, 3).map((r) => `🏅 *Rank ${r.rank}:* ${r.name} (${r.roll}) — ${r.gotTotal}/${grandTotal} (${r.pct}%)`).join('\n');
    const waCaption = `📊 *Board Member Result Report (Rank List)*\n\n🏫 *${coachingName}*\n📚 *Class:* ${doc.course}\n📖 *Subject:* ${subjLine}${unitLine ? ` • ${unitLine}` : ''}\n📅 *Date:* ${doc.examDate}\n👥 *Total Appeared:* ${rows.length}\n\n${top3Txt || 'No entries'}\n\n✍️ *Submitted by:* ${req.user.name} (${normalizeRole(req.user.role).toUpperCase()})`;

    // Collect Admin + matching Director phones & emails
    const staffAccess = waAdminBot.normalizeWaStaffConfig(staffAccessRaw || {});
    const boardStaff = users.filter((u) => {
        const r = normalizeRole(u.role);
        if (u.status === 'inactive') return false;
        if (r === 'admin') return true;
        if (r === 'director') return userHasCourseAccess(u, doc.course);
        return false;
    });
    const boardPhones = [...new Set([
        ...waAdminBot.getAdminDirectorPhones(staffAccess),
        ...boardStaff.map((u) => digits(u.phone)).filter((p) => /^\d{10}$/.test(p))
    ])];
    const boardEmails = [...new Set([
        ...ADMIN_EMAILS,
        ...DIRECTOR_EMAILS,
        ...boardStaff.map((u) => String(u.email || '').trim().toLowerCase()).filter((em) => /^\S+@\S+\.\S+$/.test(em))
    ])];

    let waSent = 0, emailSent = 0;
    for (const ph of boardPhones) {
        let sentDoc = await openwa.sendOpenWaDocument({ to: ph, buffer, fileName, caption: waCaption }).catch(() => ({ ok: false }));
        if (!sentDoc || !sentDoc.ok) {
            const okTxt = await sendWaNotificationSafe(ph, waCaption, { skipPush: true }).catch(() => false);
            if (okTxt) waSent++;
        } else {
            waSent++;
        }
    }

    const pdfBase64 = buffer.toString('base64');
    const htmlRows = rows.map((r) => `
      <tr style="border-bottom:1px solid #334155">
        <td style="padding:6px 8px;font-weight:700;color:#f5c542">#${r.rank}</td>
        <td style="padding:6px 8px">${escHtml(r.roll)}</td>
        <td style="padding:6px 8px;font-weight:700">${escHtml(r.name)}</td>
        <td style="padding:6px 8px">${escHtml(r.fatherName)}</td>
        <td style="padding:6px 8px">${escHtml(r.mobileLast4)}</td>
        <td style="padding:6px 8px">${escHtml(String(r.objMarks))}/${objTotal}</td>
        <td style="padding:6px 8px">${escHtml(String(r.subMarks))}/${subTotal}</td>
        <td style="padding:6px 8px;font-weight:700;color:#34d399">${r.gotTotal}/${grandTotal} (${r.pct}%)</td>
      </tr>`).join('');

    const mailHtml = `<div style="font-family:system-ui,sans-serif;max-width:720px;margin:auto;padding:18px;background:#0f172a;color:#f8fafc;border-radius:14px">
      <h2 style="margin:0 0 4px;color:#f5c542">📊 Board Member Test Rank &amp; Merit PDF Report</h2>
      <p style="margin:0 0 12px;color:#cbd5e1;font-size:13px">${escHtml(doc.course)} • ${escHtml(subjLine)} ${unitLine ? '• ' + escHtml(unitLine) : ''} • ${escHtml(doc.examDate)} • Submitted by ${escHtml(req.user.name)}</p>
      <table style="width:100%;border-collapse:collapse;font-size:12px;background:#1e293b;border-radius:10px;overflow:hidden">
        <thead><tr style="background:#334155;text-align:left">
          <th style="padding:7px 8px">Rank</th><th style="padding:7px 8px">Roll</th><th style="padding:7px 8px">Student</th><th style="padding:7px 8px">Father</th><th style="padding:7px 8px">Mobile</th><th style="padding:7px 8px">Obj</th><th style="padding:7px 8px">Sub</th><th style="padding:7px 8px">Total</th>
        </tr></thead>
        <tbody>${htmlRows || '<tr><td colspan="8" style="padding:12px;text-align:center">No marks entered</td></tr>'}</tbody>
      </table>
      <p style="margin:12px 0 0;font-size:12px;color:#94a3b8">📎 Ranked Result Sheet PDF इस ईमेल के साथ संलग्न (Attached) है।</p>
    </div>`;

    for (const em of boardEmails) {
        const okEm = await sendBrevoEmail({
            to: em,
            subject: `📊 Board Rank Report PDF: ${doc.course} — ${subjLine} (${doc.examDate})`,
            html: mailHtml,
            attachments: [{ name: fileName, content: pdfBase64 }]
        }).catch(() => false);
        if (okEm) emailSent++;
    }

    res.json({
        ok: true,
        stats: { totalRanked: rows.length, waSent, emailSent, boardPhonesCount: boardPhones.length, boardEmailsCount: boardEmails.length },
        message: `Board Members को PDF भेजा गया ✅ (WhatsApp: ${waSent}/${boardPhones.length} | Email: ${emailSent}/${boardEmails.length})`
    });
}));

// ---- Public / Student Offline Result Checker (Roll No, Mobile, or Name)
app.get('/api/public/offline-results', wrap(async (req, res) => {
    await purgeExpiredOfflineMarks();
    const qRaw = str(req.query.q, 80);
    const courseFilter = str(req.query.course, 120);
    if (!qRaw || qRaw.length < 2) return bad(res, 'कृपया Roll Number, Mobile Number या Name (कम से कम 2 अक्षर) लिखें');

    const qLower = qRaw.toLowerCase();
    const qDigits = qRaw.replace(/\D/g, '');
    const users = (await db.all('users')).filter((u) => normalizeRole(u.role) === 'student' && u.status !== 'inactive');

    const matchedStudents = users.filter((u) => {
        if (courseFilter && !coursesMatch(u.course, courseFilter)) return false;
        const rStr = String(u.roll || '').toLowerCase();
        const rDigits = rStr.replace(/\D/g, '');
        const pDigits = digits(u.phone);
        const nLower = String(u.name || '').toLowerCase();
        if (rStr && rStr === qLower) return true;
        if (qDigits && qDigits.length >= 2 && rDigits && (rDigits === qDigits || rDigits.endsWith(qDigits))) return true;
        if (qDigits.length === 10 && pDigits === qDigits) return true;
        if (qLower.length >= 3 && nLower.includes(qLower)) return true;
        return false;
    }).slice(0, 15);

    const allSheets = (await db.all('offline_marks'))
        .sort((a, b) => String(b.examDate || b.updatedAt || '').localeCompare(String(a.examDate || a.updatedAt || '')));

    const results = matchedStudents.map((stu) => {
        const tests = [];
        for (const sh of allSheets) {
            const ent = (Array.isArray(sh.entries) ? sh.entries : []).find((e) => e.studentId === stu.id);
            if (!ent) continue;
            if (ent.objMarks === '' && ent.subMarks === '' && !(ent.mistakeNote || '').trim()) continue;
            const objM = Number(ent.objMarks) || 0;
            const subM = Number(ent.subMarks) || 0;
            const grand = (Number(sh.objTotal) || 0) + (Number(sh.subTotal) || 0);
            const got = objM + subM;
            tests.push({
                id: sh.id,
                course: sh.course,
                sessionYear: sh.sessionYear,
                subject: sh.subject,
                subSubject: sh.subSubject || '',
                unitType: sh.unitType || 'CHAPTER',
                unitNo: sh.unitNo || '',
                examDate: sh.examDate,
                autoDeleteDate: sh.autoDeleteDate,
                objMarks: ent.objMarks,
                objTotal: sh.objTotal,
                subMarks: ent.subMarks,
                subTotal: sh.subTotal,
                gotTotal: got,
                grandTotal: grand,
                pct: grand > 0 ? Math.round((got / grand) * 100) : 0,
                mistakeNote: ent.mistakeNote || ''
            });
        }
        const ph = digits(stu.phone);
        return {
            id: stu.id,
            name: stu.name,
            fatherName: stu.fatherName || '',
            roll: stu.roll || '',
            course: stu.course || '',
            sessionYear: stu.sessionYear || '',
            phoneMasked: ph.length === 10 ? ph.slice(0, 2) + '******' + ph.slice(-2) : '',
            tests
        };
    });

    res.json({ ok: true, results });
}));

// ---- Installed App Users Tracker & Broadcast Update Alert
app.post('/api/app/install', wrap(async (req, res) => {
    const user = await optionalUser(req);
    const deviceId = str(req.body.deviceId, 80);
    if (!deviceId || deviceId.length < 6) return bad(res, 'Invalid deviceId');
    const mode = req.body.mode === 'app' ? 'app' : 'web';
    const isApk = Boolean(req.body.isApk) || /BBCCApp/i.test(String(req.headers['user-agent'] || ''));
    const apkVersion = str(req.body.apkVersion, 30) || (((req.headers['user-agent'] || '').match(/BBCCApp\/v?([0-9.]+)/i) || [])[1] || '');
    const platform = str(req.body.platform, 40) || (isApk ? 'Android APK' : 'Android/Web');
    const appVersion = str(req.body.appVersion, 20) || APP_VERSION;
    const now = new Date().toISOString();

    const all = await db.all('app_installs');
    const existing = all.find((x) => x.deviceId === deviceId);
    const patch = {
        mode: existing && existing.mode === 'app' ? 'app' : mode,
        isApk: isApk || Boolean(existing && existing.isApk),
        apkVersion: apkVersion || (existing && existing.apkVersion) || '',
        platform,
        appVersion,
        lastSeenAt: now,
        userId: user ? user.id : ((existing && existing.userId) || ''),
        name: user ? user.name : ((existing && existing.name) || 'Guest / Visitor'),
        role: user ? normalizeRole(user.role) : ((existing && existing.role) || 'guest'),
        roll: user ? (user.roll || '') : ((existing && existing.roll) || '')
    };
    if (existing) {
        await db.update('app_installs', existing.id, patch);
        return res.json({ ok: true, id: existing.id, appVersion: APP_VERSION });
    }
    const doc = Object.assign({ id: 'ins_' + uid(), deviceId, installedAt: now }, patch);
    await db.insert('app_installs', doc);
    res.json({ ok: true, id: doc.id, appVersion: APP_VERSION });
}));

const DEFAULT_APK_URL = 'https://github.com/BBCCSKILLHUB/Bbcc-project/releases/download/signed-latest/bbcc-app-signed.apk';

async function getAppReleaseSettings() {
    const row = await db.get('settings', 'app_release').catch(() => null);
    const playStoreUrl = str(row && row.playStoreUrl, 400);
    const indusUrl = str(row && row.indusUrl, 400);
    return {
        version: str(row && row.version, 40) || 'v1.0.1',
        notes: str(row && row.notes, 500) || 'BBCC Skill Hub Official Android App (Live Sync)',
        apkUrl: DEFAULT_APK_URL,
        indusUrl,
        playStoreUrl,
        downloadUrl: playStoreUrl || DEFAULT_APK_URL,
        updatedAt: (row && row.updatedAt) || '',
        updatedBy: (row && row.updatedBy) || ''
    };
}

app.get('/api/app/release', wrap(async (req, res) => {
    const rel = await getAppReleaseSettings();
    res.json({ ok: true, release: rel });
}));

app.put('/api/app/release', auth('admin', 'director'), wrap(async (req, res) => {
    const version = str(req.body.version, 40) || 'v1.0.1';
    const notes = str(req.body.notes, 500) || 'BBCC Skill Hub Official Android App (Live Sync)';
    let playStoreUrl = str(req.body.playStoreUrl, 400);
    let indusUrl = str(req.body.indusUrl, 400);
    if (playStoreUrl && !/^https?:\/\//i.test(playStoreUrl)) {
        return bad(res, 'Play Store लिंक https:// से शुरू होना चाहिए');
    }
    if (indusUrl && !/^https?:\/\//i.test(indusUrl)) {
        return bad(res, 'Indus Appstore लिंक https:// से शुरू होना चाहिए');
    }
    const existing = await db.get('settings', 'app_release').catch(() => null);
    const doc = {
        id: 'app_release',
        version,
        notes,
        apkUrl: DEFAULT_APK_URL,
        indusUrl,
        playStoreUrl,
        updatedAt: new Date().toISOString(),
        updatedBy: req.user.name || req.user.role
    };
    if (existing) await db.update('settings', 'app_release', doc);
    else await db.insert('settings', doc);
    __cfgCache = { data: null, exp: 0 };
    const release = await getAppReleaseSettings();
    res.json({ ok: true, release });
}));

app.get('/api/app/installs', auth('admin', 'director'), wrap(async (req, res) => {
    const list = (await db.all('app_installs'))
        .sort((a, b) => String(b.lastSeenAt || b.installedAt || '').localeCompare(String(a.lastSeenAt || a.installedAt || '')));
    const appOnly = list.filter((x) => x.mode === 'app');
    res.json({ ok: true, total: list.length, appCount: appOnly.length, installs: list, appVersion: APP_VERSION });
}));

app.post('/api/app/broadcast-update', auth('admin'), wrap(async (req, res) => {
    const ver = str(req.body.version, 20) || APP_VERSION;
    const msg = str(req.body.message, 200) || `नया BBCC App अपडेट (${ver}) उपलब्ध है! कृपया Update Now दबाएँ।`;
    emitDbChange('app_update', { version: ver, message: msg });
    const stats = await dispatchPushToSubs(
        () => true,
        {
            title: `🚀 नया App Update (${ver})`,
            body: msg,
            icon: '/icons/icon-192.png?v=3',
            badge: '/icons/icon-192.png?v=3',
            url: '/?update=' + encodeURIComponent(ver)
        }
    );
    res.json({ ok: true, version: ver, sent: stats.totalTargeted || 0 });
}));

// ---- Useful Links (Admin / Director / Teacher add unlimited; all Students see them)
app.get('/api/links', auth(), wrap(async (req, res) => {
    const list = (await db.all('useful_links'))
        .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
    res.json({ ok: true, links: list });
}));

app.post('/api/links', auth('admin', 'director', 'teacher'), wrap(async (req, res) => {
    const title = str(req.body.title, 120);
    let url = str(req.body.url, 500);
    const category = str(req.body.category, 60) || 'General';
    const description = str(req.body.description, 300);
    if (!title) return bad(res, 'लिंक का नाम लिखें');
    if (url && !/^https?:\/\//i.test(url)) url = 'https://' + url;
    if (!/^https?:\/\/[^\s/$.?#].[^\s]*$/i.test(url)) return bad(res, 'सही URL डालें (जैसे: https://biharboardonline.bihar.gov.in)');
    const doc = {
        id: 'lnk_' + uid(),
        title, url, category, description,
        byName: req.user.name,
        byRole: normalizeRole(req.user.role),
        byId: req.user.id,
        createdAt: new Date().toISOString()
    };
    await db.insert('useful_links', doc);
    emitDbChange('useful_links', { id: doc.id, title });
    if (req.body.notify === true) {
        dispatchPushToSubs(
            (s) => s.role === 'student' || s.role === 'guest' || !s.userId,
            { title: `🔗 नया Useful Link: ${title}`, body: description || `${category} • Useful Links टैब से खोलें`, icon: '/icons/icon-192.png?v=3', badge: '/icons/icon-192.png?v=3', url: '/#/links' }
        ).catch(() => { });
    }
    res.json({ ok: true, link: doc });
}));

app.delete('/api/links/:id', auth('admin', 'director', 'teacher'), wrap(async (req, res) => {
    const doc = await db.get('useful_links', req.params.id);
    if (!doc) return bad(res, 'लिंक नहीं मिला', 404);
    const role = normalizeRole(req.user.role);
    if (role !== 'admin' && role !== 'director' && doc.byId !== req.user.id) {
        return bad(res, 'आप केवल अपना जोड़ा हुआ लिंक डिलीट कर सकते हैं', 403);
    }
    await db.remove('useful_links', doc.id);
    emitDbChange('useful_links', { id: doc.id, deleted: true });
    res.json({ ok: true });
}));

// ---- BBCC WhatsApp (Encrypted Chat, Photo/Video/Doc/Location, Voice & Video Call — Zero Phone Numbers Exposed)
function waRoomId(a, b) {
    return [String(a || ''), String(b || '')].sort().join('__');
}

app.get('/api/wa/contacts', auth(), wrap(async (req, res) => {
    const [users, allMsgs] = await Promise.all([db.all('users'), db.all('wa_messages')]);
    const myId = req.user.id;
    const roomStats = new Map();
    for (const m of allMsgs) {
        if (m.fromId !== myId && m.toId !== myId) continue;
        const peerId = m.fromId === myId ? m.toId : m.fromId;
        const cur = roomStats.get(peerId) || { lastMsgAt: '', lastMsgKind: '', lastMsgFromId: '', unread: 0 };
        if (!cur.lastMsgAt || String(m.createdAt || '') > cur.lastMsgAt) {
            cur.lastMsgAt = m.createdAt || '';
            cur.lastMsgKind = m.kind || 'text';
            cur.lastMsgFromId = m.fromId;
        }
        if (m.toId === myId && !m.read) cur.unread++;
        roomStats.set(peerId, cur);
    }
    const list = users
        .filter((u) => u.id !== myId && u.status !== 'inactive')
        .map((u) => {
            const st = roomStats.get(u.id) || {};
            return {
                id: u.id,
                name: u.name || 'User',
                role: normalizeRole(u.role),
                roll: u.roll || '',
                course: u.course || '',
                photoUrl: u.photoUrl || '',
                online: isUserOnline(u.id),
                lastMsgAt: st.lastMsgAt || '',
                lastMsgKind: st.lastMsgKind || '',
                lastMsgFromId: st.lastMsgFromId || '',
                unreadCount: st.unread || 0
            };
        })
        .sort((a, b) =>
            String(b.lastMsgAt || '').localeCompare(String(a.lastMsgAt || ''))
            || (Number(b.online) - Number(a.online))
            || String(a.name).localeCompare(String(b.name))
        );
    res.json({ ok: true, contacts: list });
}));

app.post('/api/wa/read/:peerId', auth(), wrap(async (req, res) => {
    const peerId = str(req.params.peerId, 80);
    if (!peerId) return bad(res, 'Invalid contact');
    const room = waRoomId(req.user.id, peerId);
    const all = await db.all('wa_messages');
    let changed = 0;
    for (const m of all) {
        if (m.room === room && m.toId === req.user.id && !m.read) {
            await db.update('wa_messages', m.id, { read: true, readAt: new Date().toISOString() });
            changed++;
        }
    }
    if (changed > 0) emitToUser(peerId, { col: 'wa_read', room, byId: req.user.id });
    res.json({ ok: true, changed });
}));

app.get('/api/wa/messages/:peerId', auth(), wrap(async (req, res) => {
    const peerId = str(req.params.peerId, 80);
    if (!peerId) return bad(res, 'Invalid contact');
    const room = waRoomId(req.user.id, peerId);
    const all = await db.all('wa_messages');
    const msgs = all
        .filter((m) => m.room === room)
        .sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')))
        .slice(-100);
    res.json({ ok: true, room, messages: msgs });
}));

app.post('/api/wa/send', auth(), wrap(async (req, res) => {
    const toId = str(req.body.toId, 80);
    const ct = typeof req.body.ct === 'string' ? req.body.ct : '';
    const iv = str(req.body.iv, 60);
    const kind = ['text', 'image', 'video', 'doc', 'location'].includes(req.body.kind) ? req.body.kind : 'text';
    if (!toId || !ct || !iv) return bad(res, 'संदेश अधूरा है');
    if (ct.length > 8 * 1024 * 1024) return bad(res, 'फ़ाइल बहुत बड़ी है (अधिकतम ~5MB)', 413);
    const target = await db.get('users', toId);
    if (!target || target.status === 'inactive') return bad(res, 'User उपलब्ध नहीं है', 404);
    const room = waRoomId(req.user.id, toId);
    const doc = {
        id: 'wm_' + uid(),
        room,
        fromId: req.user.id,
        fromName: req.user.name,
        fromRole: normalizeRole(req.user.role),
        toId,
        kind,
        ct,
        iv,
        delivered: false,
        read: false,
        createdAt: new Date().toISOString()
    };
    await db.insert('wa_messages', doc);
    const delivCount = emitToUser(toId, { col: 'wa_msg', room, msg: doc });
    if (delivCount > 0) {
        doc.delivered = true;
        await db.update('wa_messages', doc.id, { delivered: true }).catch(() => { });
    }
    emitToUser(req.user.id, { col: 'wa_msg', room, msg: doc });
    const kindLbl = { text: '🔒 नया Encrypted संदेश', image: '📷 Photo भेजा', video: '🎥 Video भेजा', doc: '📄 Document भेजा', location: '📍 Live Location भेजा' }[kind] || 'नया संदेश';
    dispatchPushToSubs(
        (s) => s.userId === toId,
        {
            title: `💬 ${req.user.name} — BBCC Chat`,
            body: kindLbl,
            icon: '/icons/icon-192.png?v=3',
            badge: '/icons/icon-192.png?v=3',
            url: '/#/dash'
        }
    ).catch(() => { });
    res.json({ ok: true, msg: doc });
}));

app.post('/api/wa/call-signal', auth(), wrap(async (req, res) => {
    const toId = str(req.body.toId, 80);
    const kind = str(req.body.kind, 30);
    const mode = req.body.mode === 'video' ? 'video' : 'audio';
    if (!toId || !kind) return bad(res, 'Invalid call signal');
    const delivered = emitToUser(toId, {
        col: 'wa_call',
        kind,
        mode,
        fromId: req.user.id,
        fromName: req.user.name,
        fromPhoto: req.user.photoUrl || '',
        fromRole: normalizeRole(req.user.role),
        payload: req.body.payload || null
    });
    if (kind === 'offer') {
        dispatchPushToSubs(
            (s) => s.userId === toId,
            {
                title: `${mode === 'video' ? '📹 Incoming Video Call' : '📞 Incoming Voice Call'}`,
                body: `${req.user.name} आपको BBCC Chat पर कॉल कर रहे हैं`,
                icon: '/icons/icon-192.png?v=3',
                badge: '/icons/icon-192.png?v=3',
                url: '/#/dash'
            }
        ).catch(() => { });
    }
    res.json({ ok: true, delivered });
}));

// ---- OpenWA Gateway Bridge (Role-Gated: Admin & Director only; API key stays on server)
async function getOpenWaDbFallback() {
    const rec = await db.get('settings', 'openwa').catch(() => null);
    return rec || {};
}

app.get('/api/openwa/status', auth('admin', 'director'), wrap(async (req, res) => {
    const fb = await getOpenWaDbFallback();
    const status = await openwa.checkOpenWaHealth(fb);
    res.json(status);
}));

app.post('/api/openwa/config', auth('admin'), wrap(async (req, res) => {
    const cur = await getOpenWaDbFallback();
    let baseUrl = str(req.body.baseUrl, 400).replace(/\/+$/, '');
    let dashboardUrl = str(req.body.dashboardUrl, 400).replace(/\/+$/, '') || baseUrl;
    if (baseUrl && !/^https?:\/\//i.test(baseUrl)) baseUrl = 'https://' + baseUrl;
    if (dashboardUrl && !/^https?:\/\//i.test(dashboardUrl)) dashboardUrl = 'https://' + dashboardUrl;
    if (baseUrl && !/^https?:\/\/[^\s/$.?#].[^\s]*$/i.test(baseUrl)) return bad(res, 'सही OpenWA Render URL डालें');
    const sessionId = str(req.body.sessionId, 60) || 'default';
    const nextKey = str(req.body.apiKey, 300);
    const patch = {
        id: 'openwa',
        baseUrl,
        dashboardUrl,
        sessionId,
        apiKey: nextKey || cur.apiKey || '',
        updatedAt: new Date().toISOString()
    };
    await db.update('settings', 'openwa', patch);
    res.json(await openwa.checkOpenWaHealth(patch));
}));

app.post('/api/openwa/connect', auth('admin', 'director'), wrap(async (req, res) => {
    const st = await openwa.startBuiltInWaSession();
    res.json(st);
}));

app.post('/api/openwa/disconnect', auth('admin', 'director'), wrap(async (req, res) => {
    const st = await openwa.stopBuiltInWaSession(req.body.logout !== false);
    res.json(st);
}));

app.post('/api/openwa/send', auth('admin', 'director'), wrap(async (req, res) => {
    const fb = await getOpenWaDbFallback();
    const out = await openwa.sendOpenWaText({
        to: req.body.to,
        text: req.body.text,
        sessionId: req.body.sessionId
    }, fb);
    if (!out.ok) return bad(res, out.err || 'OpenWA send failed', out.status || 502);
    res.json({ ok: true, result: out.data });
}));

// ---- OpenWA Due-Fee Auto-Scheduler, Template Builder & Bulk Scheduled Campaigns (24/7 Server-side IST)
const DEFAULT_DUE_WA_TEMPLATE = 'नमस्ते *{name}* जी (Roll: {roll}) 🙏\n\nBal Bharti Coaching Centre की तरफ़ से सूचना:\nआपकी कोचिंग बकाया फीस *₹{due}* लंबित है। ({note})\nकृपया समय पर जमा करें या BBCC App से ऑनलाइन पेमेंट करें।\n\nधन्यवाद — BBCC Skill Hub';

const DEFAULT_CLASS_ON_TEMPLATE = '📢 कक्षा सूचना – PTCC + BBCC\n\nप्रिय छात्र/छात्राओं,\nआज ({date}) आपकी {batch} की कक्षा बिना किसी बदलाव के ठीक {time} बजे शुरू होगी। देर होने पर प्रवेश में परेशानी हो सकती है, इसलिए 5 मिनट पहले पहुँचें।\n\nस्थान: चकदह चौक, डी.एन.वाई. कॉलेज रोड, मधुबनी\nहेल्पलाइन: 9971095964\nपोर्टल: https://balbharticoachingcenter.onrender.com/';

const DEFAULT_CLASS_OFF_TEMPLATE = '📢 अवकाश सूचना – PTCC + BBCC\n\nप्रिय छात्र/छात्राओं,\nआज ({date}) आपकी {batch} की कक्षा अपरिहार्य कारणों (जिसे टाला न जा सके) से बंद (OFF) रहेगी। अगली कक्षा की सूचना शीघ्र ही दे दी जाएगी।\n\nस्थान: चकदह चौक, डी.एन.वाई. कॉलेज रोड, मधुबनी\nहेल्पलाइन: 9971095964\nपोर्टल: https://balbharticoachingcenter.onrender.com/';

const DEFAULT_CLASS_PENDING_TEMPLATE = '📢 कक्षा अपडेट – PTCC + BBCC\n\nप्रिय छात्र/छात्राओं,\nआज ({date}) आपकी {batch} ({time} बजे) की कक्षा का अभी तक कोई अपडेट नहीं मिला है। सभी छात्र/छात्राएँ कृपया *Jagannath Sir* या *Santosh Sir* को *9971095944* या *7543952488* पर कॉल करके कन्फ़र्म कर लें।\n\nस्थान: चकदह चौक, डी.एन.वाई. कॉलेज रोड, मधुबनी\nपोर्टल: https://balbharticoachingcenter.onrender.com/';

const DEFAULT_CLASS_RUNNING_TEMPLATE = '📢 कक्षा सूचना – PTCC + BBCC\n\nप्रिय छात्र/छात्राओं,\nआज ({date}) आपकी {batch} ({time} बजे) की कक्षा अभी *चल रही है (ON)*! जो छात्र अभी तक नहीं पहुँचे हैं, वे तुरंत क्लास में पहुँचें।\n\nस्थान: चकदह चौक, डी.एन.वाई. कॉलेज रोड, मधुबनी\nहेल्पलाइन: 9971095964\nपोर्टल: https://balbharticoachingcenter.onrender.com/';

const DEFAULT_CLASS_LATE_OFF_TEMPLATE = '📢 अवकाश सूचना – PTCC + BBCC\n\nप्रिय छात्र/छात्राओं,\nकुछ कारणवश समय पर जवाब नहीं मिल पाया था — आज ({date}) आपकी {batch} की कक्षा *OFF (बंद)* रहेगी। अगली कक्षा की सूचना शीघ्र ही दे दी जाएगी।\n\nस्थान: चकदह चौक, डी.एन.वाई. कॉलेज रोड, मधुबनी\nहेल्पलाइन: 9971095964\nपोर्टल: https://balbharticoachingcenter.onrender.com/';

function format12hTime(hhmm) {
    if (!/^\d{2}:\d{2}$/.test(String(hhmm || ''))) return String(hhmm || '');
    const [h, m] = hhmm.split(':').map(Number);
    const h12 = h % 12 || 12;
    return `${String(h12).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function renderClassTemplate(tpl, cs = {}, istDate = '') {
    const dStr = istDate || getIstNowParts().date;
    return String(tpl || DEFAULT_CLASS_ON_TEMPLATE)
        .replace(/\{date\}/gi, dStr)
        .replace(/\{batch\}/gi, String(cs.batchName || 'Class'))
        .replace(/\{time\}/gi, format12hTime(cs.classTime || '08:00'));
}

function getIstNowParts() {
    const now = new Date();
    const fmt = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Kolkata',
        year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', hour12: false
    });
    const parts = Object.fromEntries(fmt.formatToParts(now).map((p) => [p.type, p.value]));
    const hh = parts.hour === '24' ? '00' : parts.hour;
    const date = `${parts.year}-${parts.month}-${parts.day}`;
    const time = `${hh}:${parts.minute}`;
    return { date, time, dateTime: `${date}T${time}`, dayOfWeek: new Date(`${date}T12:00:00Z`).getUTCDay() };
}

function renderWaTemplate(tpl, rec = {}, istDate = '') {
    const dStr = istDate || getIstNowParts().date;
    return String(tpl || DEFAULT_DUE_WA_TEMPLATE)
        .replace(/\{name\}/gi, String(rec.name || 'Student'))
        .replace(/\{roll\}/gi, String(rec.roll || '-'))
        .replace(/\{course\}/gi, String(rec.course || 'BBCC'))
        .replace(/\{due\}/gi, String(Math.max(0, Math.round(Number(rec.due ?? rec.offlineDueFee) || 0))))
        .replace(/\{note\}/gi, String(rec.note || rec.offlineDueNote || 'Coaching Fee'))
        .replace(/\{phone\}/gi, String(rec.phone || ''))
        .replace(/\{date\}/gi, dStr);
}

async function getDueScheduleConfig() {
    const rec = await db.get('settings', 'openwa_due_schedule').catch(() => null);
    return Object.assign({
        id: 'openwa_due_schedule',
        enabled: false,
        bhartiAutoReplyEnabled: true,
        notifyOnEvents: true,
        times: ['09:00', '18:00'],
        frequency: 'daily',
        template: DEFAULT_DUE_WA_TEMPLATE,
        lastSentSlot: '',
        lastSentDate: '',
        lastRunAt: '',
        lastSummary: ''
    }, rec || {});
}

async function pushMirrorForPhone(phoneOrJid, text, title = '🔔 BBCC Notification', url = '/#/dash') {
    try {
        const ph = digits(String(phoneOrJid || '').split('@')[0]);
        if (!/^\d{10}$/.test(ph)) return;
        const users = await db.all('users').catch(() => []);
        const matched = users.filter((u) => u && u.status !== 'inactive' && digits(u.phone) === ph);
        if (!matched.length) return;
        const cleanBody = String(text || '').replace(/\*/g, '').replace(/\s+/g, ' ').trim().slice(0, 220);
        const ids = new Set(matched.map((u) => u.id));
        await dispatchPushToSubs((s) => s.userId && ids.has(s.userId), {
            title,
            body: cleanBody,
            icon: '/icons/icon-192.png?v=3',
            badge: '/icons/icon-192.png?v=3',
            url
        }).catch(() => { });
        for (const u of matched) {
            await db.insert('app_notifications', {
                id: 'ntf_' + uid(),
                target: 'student',
                targetUserId: u.id,
                title,
                body: cleanBody,
                url,
                from: 'BBCC WhatsApp Sync',
                createdAt: new Date().toISOString()
            }).catch(() => { });
        }
    } catch { }
}

async function sendWaNotificationSafe(phoneOrJid, text, opts = {}) {
    try {
        if (!opts.skipPush && text && !/^🔐 \*BBCC Skill Hub Login OTP/i.test(String(text))) {
            pushMirrorForPhone(phoneOrJid, text, opts.pushTitle || '🔔 BBCC Alert', opts.pushUrl || '/#/dash').catch(() => { });
        }
        const cfg = await getDueScheduleConfig();
        if (cfg.notifyOnEvents === false) return false;
        const fb = await getOpenWaDbFallback();
        const st = await openwa.checkOpenWaHealth(fb);
        if (!st.reachable) return false;
        const out = await openwa.sendOpenWaText({ to: phoneOrJid, text }, fb);
        return Boolean(out && out.ok);
    } catch { return false; }
}

async function notifyStaffWa(text, targetCourse = '') {
    try {
        const [users, staffAccessRaw] = await Promise.all([
            db.all('users').catch(() => []),
            db.get('settings', 'openwa_staff_access').catch(() => null)
        ]);
        const staffAccess = waAdminBot.normalizeWaStaffConfig(staffAccessRaw || {});
        const matchingAdminsAndDirs = users
            .filter((u) => {
                const r = normalizeRole(u.role);
                if (u.status === 'inactive' || !/^\d{10}$/.test(digits(u.phone))) return false;
                if (r === 'admin') return true;
                if (r === 'director') {
                    return targetCourse ? userHasCourseAccess(u, targetCourse) : true;
                }
                return false;
            })
            .map((u) => digits(u.phone));
        const staffPhones = [...new Set([
            ...(targetCourse ? [] : waAdminBot.getAdminDirectorPhones(staffAccess)),
            ...users.filter((u) => normalizeRole(u.role) === 'admin' && u.status !== 'inactive' && /^\d{10}$/.test(digits(u.phone))).map((u) => digits(u.phone)),
            ...matchingAdminsAndDirs
        ].filter((p) => /^\d{10}$/.test(p)))];
        let sentCount = 0;
        for (const ph of staffPhones) {
            const ok = await sendWaNotificationSafe(ph, text);
            if (ok) sentCount++;
        }
        return sentCount;
    } catch { return 0; }
}

const studentWaSessions = new Map(); // phone10 -> { state, items, updatedAt }

openwa.setIncomingMessageHandler(async ({ jid, phone, name, text, history }) => {
    try {
        const cleanMsg = String(text || '').trim();
        // 0. Enquiry Follow-Up Reminder Y/N reply from Admin or Director
        if (/^[yn]$/i.test(cleanMsg) && /^\d{10}$/.test(phone)) {
            const staffAccessRaw = await db.get('settings', 'openwa_staff_access').catch(() => null);
            const staffAccess = waAdminBot.normalizeWaStaffConfig(staffAccessRaw || {});
            const admPhones = waAdminBot.getAdminDirectorPhones(staffAccess);
            const enqRem = await db.get('settings', 'openwa_enquiry_reminder').catch(() => null);
            if (admPhones.includes(phone) && enqRem && enqRem.awaitingReply && Array.isArray(enqRem.pendingIds) && enqRem.pendingIds.length) {
                const fb = await getOpenWaDbFallback();
                if (/^y$/i.test(cleanMsg)) {
                    for (const eid of enqRem.pendingIds) {
                        await db.update('enquiries', eid, { contacted: true, followUpStopped: true, contactedAt: new Date().toISOString() }).catch(() => { });
                    }
                    await db.update('settings', 'openwa_enquiry_reminder', Object.assign({}, enqRem, { awaitingReply: false, resolvedAt: new Date().toISOString() })).catch(() => { });
                    await openwa.sendOpenWaText({ to: jid, text: `✅ बहुत बढ़िया सर! मैंने इन ${enqRem.pendingIds.length} Enquiries को *Contacted* मार्क कर दिया है — अब इनका फॉलो-अप रिमाइंडर बंद हो गया है।` }, fb).catch(() => { });
                    return;
                } else if (/^n$/i.test(cleanMsg)) {
                    await db.update('settings', 'openwa_enquiry_reminder', Object.assign({}, enqRem, { awaitingReply: false })).catch(() => { });
                    await openwa.sendOpenWaText({ to: jid, text: `👍 ठीक है सर! मैं अगले स्लॉट (सुबह 09:30 / शाम 18:30) पर आपको फिर से याद दिला दूँगी।` }, fb).catch(() => { });
                    return;
                }
            }
        }

        // 1. Check if sender is an authorized Admin / Director / Staff WhatsApp Number
        const admHandled = await waAdminBot.handleAdminWaMessage({
            jid, phone, text, history, db, bharti, openwa, billGen,
            nextRoll, hash, uid, makeUniqueReferralCode, getSiteSettings,
            getDueScheduleConfig, getIstNowParts, getOpenWaDbFallback, hasContentAccess,
            runOpenWaAutomationTick, dispatchPushToSubs, emitDbChange,
            DEFAULT_CLASS_ON_TEMPLATE, DEFAULT_CLASS_OFF_TEMPLATE, renderClassTemplate, format12hTime
        });
        if (admHandled && admHandled.handled) return;

        // 1b. Visitor Enquiry Quick Reply: 1 = Director Sir Number, 2 = Call Me Back
        if (/^[12]$/.test(cleanMsg) && /^\d{10}$/.test(phone) && !studentWaSessions.has(phone)) {
            const enqs = (await db.all('enquiries').catch(() => []))
                .filter((e) => digits(e.phone) === phone)
                .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
            if (enqs.length) {
                const latestEnq = enqs[0];
                const fb = await getOpenWaDbFallback();
                if (cleanMsg === '1') {
                    await openwa.sendOpenWaText({
                        to: jid,
                        text: `📞 *Director Sir (BBCC):* *9971095964*\n\nआप अभी इस नंबर पर कॉल या WhatsApp करके सीधे जानकारी ले सकते हैं। 🙏`
                    }, fb).catch(() => { });
                    return;
                }
                if (cleanMsg === '2') {
                    await openwa.sendOpenWaText({
                        to: jid,
                        text: `📞 ठीक है *${latestEnq.name}* जी! आपकी *Call Back* रिक्वेस्ट दर्ज हो गई है — जल्द ही *Director Sir (9971095964)* या हमारी टीम की तरफ़ से आपको कॉल किया जाएगा। 🙏`
                    }, fb).catch(() => { });
                    notifyStaffWa(`📞 *Call Back Request (Enquiry #2)*\n\n👤 *नाम:* ${latestEnq.name}\n📱 *मोबाइल:* ${latestEnq.phone}\n📚 *Class:* ${latestEnq.studentClass || '-'} (${latestEnq.sessionYear || '-'})\n🏠 *पता:* ${latestEnq.address || '-'}\n\n👉 कृपया इन्हें अभी कॉल करें!`).catch(() => { });
                    return;
                }
            }
        }

        // 1c. Registered Student WhatsApp Self-Service (Hi/Hello -> Full Profile + 1 Fees/Due + 2 Unlocked E-Books Direct Link)
        const usersAll = await db.all('users');
        const matchedStudent = usersAll.find((u) => u.status !== 'inactive' && normalizeRole(u.role) === 'student' && digits(u.phone) === phone) || null;
        if (matchedStudent) {
            const fb = await getOpenWaDbFallback();
            const lowTxt = cleanMsg.toLowerCase();
            let stuSess = studentWaSessions.get(phone);
            if (stuSess && (Date.now() - stuSess.updatedAt) > 15 * 60 * 1000) {
                studentWaSessions.delete(phone);
                stuSess = null;
            }
            const sendStudentProfileMenu = async () => {
                studentWaSessions.set(phone, { state: 'STU_MENU', items: [], updatedAt: Date.now() });
                const admDt = matchedStudent.admissionDate || String(matchedStudent.createdAt || '').slice(0, 10) || '-';
                const profMsg = `🙏 नमस्ते *${matchedStudent.name}* जी!\n*Bal Bharti Coaching Centre (BBCC)* में आपका स्वागत है।\n\n📋 *आपका छात्र विवरण (Student Profile):*\n• *Name:* ${matchedStudent.name || '-'}\n• *Father's Name:* ${matchedStudent.fatherName || '-'}\n• *Mobile:* ${matchedStudent.phone || phone}\n• *Email:* ${matchedStudent.email || '-'}\n• *Admission Date:* ${admDt}\n• *Address:* ${matchedStudent.address || '-'}\n• *Session Year:* ${matchedStudent.sessionYear || '-'}\n• *Course / Class:* ${matchedStudent.course || '-'}\n• *ID / Roll Number:* ${matchedStudent.roll || '-'}\n\n👇 *कृपया विकल्प चुनें (Reply 1 या 2):*\n*1.* 💰 Fees / Due Information\n*2.* 📚 E-Book & Unlocked PDFs`;
                await openwa.sendOpenWaText({ to: jid, text: profMsg }, fb).catch(() => { });
            };

            if (/^(hi|hii|hlo|hello|hey|namaste|pranam|menu|start|0|नमस्ते|प्रणाम)$/i.test(lowTxt)) {
                await sendStudentProfileMenu();
                return;
            }

            if (stuSess && stuSess.state === 'STU_MENU' && cleanMsg === '1') {
                const [allPays, rawRecs] = await Promise.all([
                    db.all('payments').catch(() => []),
                    db.all('wa_student_records').catch(() => [])
                ]);
                const stuPays = allPays.filter((p) => p.userId === matchedStudent.id && p.status === 'paid').slice(-8);
                const waRec = rawRecs.find((r) => digits(r.phone) === phone) || null;
                const dueAmt = Math.max(0, Number(matchedStudent.offlineDueFee) || 0);
                const totalOnlinePaid = stuPays.reduce((a, b) => a + (Number(b.amount) || 0), 0);
                const payLines = stuPays.length
                    ? stuPays.map((p) => `  • ₹${p.amount} (${String(p.paidAt || p.createdAt).slice(0, 10)})`).join('\n')
                    : (waRec && Array.isArray(waRec.paymentHistory) && waRec.paymentHistory.length
                        ? waRec.paymentHistory.map((h) => `  • ${h}`).join('\n')
                        : '  • अभी कोई ऑनलाइन पेमेंट दर्ज नहीं है');
                const feeMsg = `💰 *Fees & Due Information — ${matchedStudent.name} (${matchedStudent.roll || '-'})*\n\n• *Pending Offline Due:* *₹${dueAmt}*${matchedStudent.offlineDueNote ? ` (${matchedStudent.offlineDueNote})` : ''}\n• *Due Date:* ${matchedStudent.dueDate || '-'}\n• *Total Online Paid:* ₹${totalOnlinePaid}\n\n📜 *Payment History:*\n${payLines}\n\n💳 *ऑनलाइन जमा / रसीद के लिए पोर्टल:*\nhttps://balbharticoachingcenter.onrender.com/#/payments\n\n👉 मेनू पर वापस जाने के लिए *0* लिखें।`;
                stuSess.updatedAt = Date.now();
                await openwa.sendOpenWaText({ to: jid, text: feeMsg }, fb).catch(() => { });
                return;
            }

            if (stuSess && stuSess.state === 'STU_MENU' && cleanMsg === '2') {
                const [books, seriesList] = await Promise.all([
                    db.all('library').catch(() => []),
                    db.all('series').catch(() => [])
                ]);
                const unlockedItems = [];
                for (const b of books) {
                    if (hasContentAccess(matchedStudent, 'library', b)) {
                        unlockedItems.push({
                            title: b.title || 'E-Book',
                            subject: b.subject || 'PDF',
                            fileId: b.fileId || '',
                            link: b.link || '',
                            canDl: canUserDownload(matchedStudent, b, null)
                        });
                    }
                }
                for (const sr of seriesList) {
                    if (!hasContentAccess(matchedStudent, 'series', sr)) continue;
                    const days = Array.isArray(sr.days) ? sr.days : [];
                    for (const d of days) {
                        if (d.locked) continue;
                        unlockedItems.push({
                            title: `${sr.title} (Day ${d.dayNo || 1}: ${d.title || 'Notes'})`,
                            subject: sr.subject || 'Series',
                            fileId: d.fileId || '',
                            link: d.link || '',
                            canDl: canUserDownload(matchedStudent, sr, d)
                        });
                    }
                }
                if (!unlockedItems.length) {
                    await openwa.sendOpenWaText({
                        to: jid,
                        text: `📚 अभी आपके अकाउंट में कोई E-Book या Series अनलॉक नहीं है।\nकृपया Director Sir (9971095964) से संपर्क करें या पोर्टल देखें: https://balbharticoachingcenter.onrender.com/#/library\n\n👉 वापस जाने के लिए *0* लिखें।`
                    }, fb).catch(() => { });
                    return;
                }
                stuSess.state = 'STU_EBOOKS';
                stuSess.items = unlockedItems.slice(0, 30);
                stuSess.updatedAt = Date.now();
                const listLines = stuSess.items.map((it, idx) => `*${idx + 1}.* ${it.title}${it.subject ? ` _(${it.subject})_` : ''}`).join('\n');
                await openwa.sendOpenWaText({
                    to: jid,
                    text: `📚 *आपकी Unlocked E-Books & Series (${stuSess.items.length}):*\n\n${listLines}\n\n👇 जिस PDF को सीधे खोलना है, उसका *नंबर (1–${stuSess.items.length})* लिखकर भेजें।\n*(0 = Back)*`
                }, fb).catch(() => { });
                return;
            }

            if (stuSess && stuSess.state === 'STU_EBOOKS' && /^\d+$/.test(cleanMsg)) {
                const idx = Number(cleanMsg) - 1;
                const item = stuSess.items[idx];
                if (!item) {
                    await openwa.sendOpenWaText({ to: jid, text: `❌ कृपया *1 से ${stuSess.items.length}* के बीच सही नंबर भेजें (या *0* लिखें)।` }, fb).catch(() => { });
                    return;
                }
                const baseUrl = (process.env.RENDER_EXTERNAL_URL || process.env.PUBLIC_URL || 'https://balbharticoachingcenter.onrender.com').trim().replace(/\/$/, '');
                let directUrl = `${baseUrl}/#/library`;
                if (item.fileId) {
                    const k = jwt.sign({ f: item.fileId, dl: Boolean(item.canDl) }, JWT_SECRET, { expiresIn: '24h' });
                    directUrl = `${baseUrl}/api/files/${encodeURIComponent(item.fileId)}?k=${encodeURIComponent(k)}`;
                } else if (item.link) {
                    directUrl = item.link;
                }
                stuSess.updatedAt = Date.now();
                await openwa.sendOpenWaText({
                    to: jid,
                    text: `📕 *${item.title}*\n\n🙏 नमस्ते *${matchedStudent.name}* जी! आपकी चुनी हुई E-Book / PDF तैयार है। नीचे दिए गए लिंक पर क्लिक करके इसे सीधे खोलें:\n\n🔗 ${directUrl}\n\n_(यह डायरेक्ट लिंक 24 घंटे तक वैध है • दूसरी किताब के लिए फिर से नंबर भेजें या *0* लिखें)_`
                }, fb).catch(() => { });
                return;
            }
        }

        // 2. Student / Visitor BHARTI Auto-Reply
        const cfg = await getDueScheduleConfig();
        if (!cfg.bhartiAutoReplyEnabled) return;
        const [users, site, rawRecs, allPays] = await Promise.all([
            db.all('users'),
            getSiteSettings(),
            db.all('wa_student_records').catch(() => []),
            db.all('payments').catch(() => [])
        ]);
        const matchedUser = users.find((u) => u.status !== 'inactive' && digits(u.phone) === phone) || null;
        const waRec = rawRecs.find((r) => digits(r.phone) === phone) || null;
        const stuPays = matchedUser
            ? allPays.filter((p) => p.userId === matchedUser.id && p.status === 'paid').slice(-8)
            : [];

        const extraLines = [];
        if (matchedUser) {
            extraLines.push(`नाम: ${matchedUser.name}, Roll: ${matchedUser.roll || '-'}, Course: ${matchedUser.course || '-'}, Mobile: ${matchedUser.phone || phone}`);
            if (matchedUser.createdAt) extraLines.push(`Portal Join Date: ${String(matchedUser.createdAt).slice(0, 10)}`);
            if (Number(matchedUser.offlineDueFee) > 0) extraLines.push(`Portal Due Fee: ₹${matchedUser.offlineDueFee} (${matchedUser.offlineDueNote || 'Coaching Fee'})`);
        }
        if (waRec) {
            extraLines.push(`Uploaded Record — नाम: ${waRec.name}, Course: ${waRec.course || '-'}, Admission Date: ${waRec.admissionDate || '-'}`);
            if (Array.isArray(waRec.paymentHistory) && waRec.paymentHistory.length) extraLines.push(`Payment History: ${waRec.paymentHistory.join(' | ')}`);
            extraLines.push(`Total Paid: ₹${waRec.totalPaid || 0}, Pending Due: ₹${waRec.due || 0}`);
        }
        if (stuPays.length) {
            extraLines.push(`Online Payments: ${stuPays.map((p) => `₹${p.amount} (${String(p.paidAt || p.createdAt).slice(0, 10)})`).join(', ')}`);
        }

        const out = await bharti.generateBhartiReply({
            message: text,
            user: matchedUser,
            db,
            hasContentAccess,
            site,
            history: history || [],
            isIndex: !matchedUser,
            studentExtraContext: extraLines.join('\n')
        });
        const fb = await getOpenWaDbFallback();
        if (out && out.text) {
            const cleanReply = String(out.text).replace(/\[([^\]]+)\]\(#\/[^)]+\)/g, '$1').trim();
            await openwa.sendOpenWaText({ to: jid, text: cleanReply }, fb);
        }
        // If student specifically asks for their Bill / Receipt / Fee Slip, send Bill Photo with BBCC Logo
        if (/(bill|receipt|rasid|रसीद|बिल|slip)/i.test(text) && (waRec || matchedUser)) {
            const billData = {
                name: (waRec && waRec.name) || (matchedUser && matchedUser.name) || name || 'Student',
                roll: (waRec && waRec.roll) || (matchedUser && matchedUser.roll) || '-',
                course: (waRec && waRec.course) || (matchedUser && matchedUser.course) || 'BBCC',
                phone,
                admissionDate: (waRec && waRec.admissionDate) || (matchedUser && String(matchedUser.createdAt || '').slice(0, 10)) || '-',
                paymentHistory: (waRec && waRec.paymentHistory && waRec.paymentHistory.length)
                    ? waRec.paymentHistory
                    : stuPays.map((p) => `${String(p.paidAt || p.createdAt).slice(0, 10)}: RS. ${p.amount}`),
                totalPaid: (waRec && waRec.totalPaid) || stuPays.reduce((a, b) => a + (Number(b.amount) || 0), 0),
                due: (waRec && waRec.due) ?? (matchedUser ? Number(matchedUser.offlineDueFee) || 0 : 0)
            };
            const png = billGen.generateBillPngBuffer(billData);
            await openwa.sendOpenWaImage({ to: jid, imageBuffer: png.buffer, caption: `🧾 *${billData.name}* — Official Fee Bill (BBCC Skill Hub)` });
        }
    } catch { }
});

async function runWaBatchSend(recipients, template, istDate, opts = {}) {
    const fb = await getOpenWaDbFallback();
    if (!opts.skipPush && Array.isArray(recipients) && recipients.length) {
        if (opts.strictUserTarget) {
            const allUsers = await db.all('users').catch(() => []);
            for (const r of recipients) {
                const ph = digits(r && r.phone);
                const matchedUsers = [];
                if (r && r.id) {
                    const byId = allUsers.find((u) => u.id === r.id);
                    if (byId) matchedUsers.push(byId);
                }
                if (!matchedUsers.length && /^\d{10}$/.test(ph)) {
                    allUsers.filter((u) => u.status !== 'inactive' && digits(u.phone) === ph).forEach((u) => matchedUsers.push(u));
                }
                if (!matchedUsers.length) continue;
                const cleanBody = renderWaTemplate(template, r, istDate).replace(/\*/g, '').replace(/\s+/g, ' ').trim().slice(0, 220);
                const idSet = new Set(matchedUsers.map((u) => u.id));
                const phoneSet = new Set(matchedUsers.map((u) => digits(u.phone)).filter((x) => /^\d{10}$/.test(x)));
                dispatchPushToSubs(
                    (s) => (s.userId && idSet.has(s.userId)) || (s.phone && phoneSet.has(digits(s.phone))),
                    {
                        title: opts.pushTitle || '💰 बकाया फीस रिमाइंडर',
                        body: cleanBody,
                        icon: '/icons/icon-192.png?v=3',
                        badge: '/icons/icon-192.png?v=3',
                        url: opts.pushUrl || '/#/payments'
                    }
                ).catch(() => { });
                for (const mu of matchedUsers) {
                    db.insert('app_notifications', {
                        id: 'ntf_' + uid(),
                        target: 'student',
                        targetUserId: mu.id,
                        title: opts.pushTitle || '💰 बकाया फीस रिमाइंडर',
                        body: cleanBody,
                        url: opts.pushUrl || '/#/payments',
                        from: 'BBCC Fee Reminder',
                        createdAt: new Date().toISOString()
                    }).catch(() => { });
                }
            }
        } else {
            const cleanBody = renderWaTemplate(template, recipients[0] || {}, istDate).replace(/\*/g, '').replace(/\s+/g, ' ').trim().slice(0, 220);
            const ids = new Set(recipients.map((r) => r && r.id).filter(Boolean));
            const filterFn = ids.size
                ? (s) => s.userId && ids.has(s.userId)
                : (s) => s.role === 'student' || !s.userId;
            dispatchPushToSubs(filterFn, {
                title: opts.pushTitle || '📢 BBCC Notification',
                body: cleanBody,
                icon: '/icons/icon-192.png?v=3',
                badge: '/icons/icon-192.png?v=3',
                url: opts.pushUrl || '/#/dash'
            }).catch(() => { });
            db.insert('app_notifications', {
                id: 'ntf_' + uid(),
                target: 'all',
                targetUserId: '',
                title: opts.pushTitle || '📢 BBCC Notification',
                body: cleanBody,
                url: opts.pushUrl || '/#/dash',
                from: 'BBCC Alert',
                createdAt: new Date().toISOString()
            }).catch(() => { });
        }
    }
    let sent = 0, failed = 0, lastErr = '';
    for (let i = 0; i < recipients.length; i++) {
        const r = recipients[i];
        const target = r.jid || digits(r.phone);
        if (!target || (!String(target).includes('@') && !/^\d{10}$/.test(target))) { failed++; continue; }
        const text = renderWaTemplate(template, r, istDate);
        const out = await openwa.sendOpenWaText({ to: target, text }, fb);
        if (out.ok) sent++;
        else { failed++; lastErr = out.err || 'Send failed'; }
        if (i < recipients.length - 1) await new Promise((res) => setTimeout(res, 2400));
    }
    return { sent, failed, lastErr };
}

let __waSchedulerBusy = false;
async function runOpenWaAutomationTick() {
    if (__waSchedulerBusy) return;
    __waSchedulerBusy = true;
    try {
        const ist = getIstNowParts();
        const dueCfg = await getDueScheduleConfig();
        if (dueCfg.enabled && Array.isArray(dueCfg.times) && dueCfg.times.length) {
            const matchedSlot = dueCfg.times.find((tm) => {
                if (!/^\d{2}:\d{2}$/.test(tm)) return false;
                const [th, tmin] = tm.split(':').map(Number);
                const [nh, nmin] = ist.time.split(':').map(Number);
                const diff = (nh * 60 + nmin) - (th * 60 + tmin);
                return diff >= 0 && diff <= 4;
            });
            const slotKey = matchedSlot ? `${ist.date} ${matchedSlot}` : '';
            let freqOk = true;
            if (dueCfg.frequency === 'weekly') freqOk = ist.dayOfWeek === 1 || !dueCfg.lastSentDate;
            else if (dueCfg.frequency === 'every_2_days' && dueCfg.lastSentDate) {
                const daysDiff = Math.round((new Date(ist.date) - new Date(dueCfg.lastSentDate)) / 86400000);
                freqOk = daysDiff === 0 || daysDiff >= 2;
            }
            if (matchedSlot && dueCfg.lastSentSlot !== slotKey && freqOk) {
                await db.update('settings', 'openwa_due_schedule', Object.assign({}, dueCfg, { lastSentSlot: slotKey, lastSentDate: ist.date }));
                const users = await db.all('users');
                const targets = users.filter((u) => normalizeRole(u.role) === 'student' && u.status !== 'inactive' && (Number(u.offlineDueFee) || 0) > 0 && /^\d{10}$/.test(digits(u.phone)));
                if (targets.length) {
                    const res = await runWaBatchSend(targets, dueCfg.template, ist.date, { strictUserTarget: true, pushTitle: '💰 बकाया फीस रिमाइंडर', pushUrl: '/#/payments' });
                    await db.update('settings', 'openwa_due_schedule', Object.assign({}, dueCfg, {
                        lastSentSlot: slotKey,
                        lastSentDate: ist.date,
                        lastRunAt: new Date().toISOString(),
                        lastSummary: `Sent: ${res.sent}, Failed: ${res.failed}${res.lastErr ? ' (' + res.lastErr + ')' : ''}`
                    }));
                }
            }
        }

        const campaigns = await db.all('wa_campaigns').catch(() => []);
        for (const cp of campaigns) {
            if (cp.status === 'paused') continue;
            let shouldRun = false;
            if (cp.scheduleType === 'once' && cp.status === 'scheduled' && cp.runAt && ist.dateTime >= cp.runAt) {
                shouldRun = true;
            } else if (cp.scheduleType === 'daily' && cp.dailyTime && ist.time >= cp.dailyTime && cp.lastRunDate !== ist.date) {
                const [th, tmin] = String(cp.dailyTime).split(':').map(Number);
                const [nh, nmin] = ist.time.split(':').map(Number);
                if ((nh * 60 + nmin) - (th * 60 + tmin) <= 15) shouldRun = true;
            }
            if (!shouldRun) continue;
            await db.update('wa_campaigns', cp.id, {
                status: cp.scheduleType === 'once' ? 'running' : 'daily_active',
                lastRunDate: ist.date
            });
            const res = await runWaBatchSend(cp.recipients || [], cp.template, ist.date);
            await db.update('wa_campaigns', cp.id, {
                status: cp.scheduleType === 'once' ? 'completed' : 'daily_active',
                lastRunDate: ist.date,
                lastRunAt: new Date().toISOString(),
                sentCount: res.sent,
                failedCount: res.failed,
                lastErr: res.lastErr || ''
            });
        }

        // Daily Class Group/Community/Class-Students Schedule:
        // - Supports targetType: 'group' | 'class_students' | 'both'
        // - Supports exact adminAskTime (HH:MM) or askBeforeMinutes
        // - Supports 2-3 exact reminderTimes (HH:MM) or reminderMinutes
        // - If Admin/Director already manually marked OFF/ON for today (or via scheduledStatusMap[ist.date]), NEVER prompt again!
        const classSchedules = await db.all('wa_class_schedules').catch(() => []);
        const [nh, nmin] = ist.time.split(':').map(Number);
        const nowTotalMin = nh * 60 + nmin;
        const staffAccessRaw = await db.get('settings', 'openwa_staff_access').catch(() => null);
        const staffAccess = waAdminBot.normalizeWaStaffConfig(staffAccessRaw || {});
        const approverPhones = waAdminBot.getAdminDirectorPhones(staffAccess);
        const fb = await getOpenWaDbFallback();
        const allUsersForCls = await db.all('users').catch(() => []);

        const hhmmToMin = (hhmm) => {
            if (!/^\d{2}:\d{2}$/.test(String(hhmm || ''))) return null;
            const [h, m] = String(hhmm).split(':').map(Number);
            return h * 60 + m;
        };

        const dispatchClassAlertToTarget = async (cs, textMsg, pushTitle) => {
            const tType = cs.targetType || 'group';
            if ((tType === 'group' || tType === 'both') && cs.groupJid) {
                await openwa.sendOpenWaText({ to: cs.groupJid, text: textMsg }, fb).catch(() => { });
            }
            const cleanBody = String(textMsg || '').replace(/\*/g, '').replace(/\s+/g, ' ').trim().slice(0, 200);
            if (tType === 'class_students' || tType === 'both') {
                const matchedStudents = allUsersForCls.filter((u) =>
                    normalizeRole(u.role) === 'student'
                    && u.status !== 'inactive'
                    && (!cs.batchName || coursesMatch(u.course, cs.batchName))
                    && (!cs.sessionYear || !u.sessionYear || String(u.sessionYear).trim() === String(cs.sessionYear).trim())
                );
                const stuIdSet = new Set(matchedStudents.map((u) => u.id));
                for (const stu of matchedStudents) {
                    if (/^\d{10}$/.test(digits(stu.phone))) {
                        await openwa.sendOpenWaText({ to: digits(stu.phone), text: textMsg }, fb).catch(() => { });
                    }
                    await db.insert('app_notifications', {
                        id: 'ntf_' + uid(), target: 'student', targetUserId: stu.id,
                        title: pushTitle, body: cleanBody, url: '/#/dash', from: 'BBCC Class Alert', createdAt: new Date().toISOString()
                    }).catch(() => { });
                }
                if (stuIdSet.size) {
                    dispatchPushToSubs((s) => stuIdSet.has(s.userId), { title: pushTitle, body: cleanBody, icon: '/icons/icon-192.png?v=3', url: '/#/dash' }).catch(() => { });
                }
            } else {
                dispatchPushToSubs((s) => s.role === 'student' || !s.userId, { title: pushTitle, body: cleanBody, icon: '/icons/icon-192.png?v=3', url: '/#/dash' }).catch(() => { });
            }
        };

        for (const cs of classSchedules) {
            if (!cs || cs.enabled === false || !/^\d{2}:\d{2}$/.test(cs.classTime || '')) continue;
            if ((cs.targetType || 'group') === 'group' && !cs.groupJid) continue;
            const [ch, cm] = cs.classTime.split(':').map(Number);
            const classTotalMin = ch * 60 + cm;
            const minsToStart = classTotalMin - nowTotalMin;

            const scheduledForToday = cs.scheduledStatusMap && cs.scheduledStatusMap[ist.date];
            let curStatus = cs.todayStatusDate === ist.date ? (cs.todayStatus || 'pending') : 'pending';
            if (scheduledForToday && (scheduledForToday.status === 'off' || scheduledForToday.status === 'on') && curStatus === 'pending') {
                curStatus = scheduledForToday.status;
                await db.update('wa_class_schedules', cs.id, {
                    todayStatus: curStatus, todayStatusDate: ist.date, lastPromptDate: ist.date,
                    confirmedBy: scheduledForToday.confirmedBy || 'Admin/Director'
                }).catch(() => { });
            }

            const alreadyDecidedToday = curStatus === 'off' || curStatus === 'on';
            const askAtMin = hhmmToMin(cs.adminAskTime);
            const remList = (Array.isArray(cs.reminderMinutes) && cs.reminderMinutes.length)
                ? cs.reminderMinutes.map((x) => parseInt(x, 10)).filter((n) => Number.isFinite(n) && n > 0 && n <= 180)
                : [30, 10];
            const firstAskMin = Math.max(5, Math.min(240, parseInt(cs.askBeforeMinutes, 10) || Math.max(45, (Math.max(...remList, 30) + 15))));

            const shouldAskNow = askAtMin !== null
                ? (nowTotalMin >= askAtMin && nowTotalMin <= askAtMin + 15 && minsToStart > 0)
                : (minsToStart <= firstAskMin && minsToStart > 0);

            // 1. Ask Admin & Director ONLY if NOT already decided/OFF today and NOT already prompted today
            if (!alreadyDecidedToday && shouldAskNow && cs.lastPromptDate !== ist.date) {
                await db.update('wa_class_schedules', cs.id, { lastPromptDate: ist.date, todayStatusDate: ist.date, todayStatus: 'pending' });
                const askMsg = `⏰ *Class Confirmation (${ist.date})*\n\n📚 *Class/Batch:* ${cs.batchName}${cs.sessionYear ? ` (${cs.sessionYear})` : ''}\n👥 *Target:* ${cs.groupName || 'Class Students'}\n🕒 *Time:* ${format12hTime(cs.classTime)}\n\nकृपया बताएं आज की क्लास *ON* है या *OFF*?\nरिप्लाई में सिर्फ *ON* या *OFF* लिखें।`;
                for (const ap of approverPhones) {
                    await openwa.sendOpenWaText({ to: ap, text: askMsg }, fb).catch(() => { });
                    pushMirrorForPhone(ap, askMsg, `⏰ Class Confirmation: ${cs.batchName}`, '/#/openwa?tab=classalert').catch(() => { });
                }
            }

            // 1b. If Admin/Director did NOT reply until class start time (still pending at minsToStart <= 0)
            if (curStatus === 'pending' && minsToStart <= 0 && minsToStart >= -15 && cs.pendingSentDate !== ist.date) {
                await db.update('wa_class_schedules', cs.id, { pendingSentDate: ist.date });
                const pendText = renderClassTemplate(cs.pendingTemplate || DEFAULT_CLASS_PENDING_TEMPLATE, cs, ist.date);
                await dispatchClassAlertToTarget(cs, pendText, `📢 Class Update: ${cs.batchName}`);
            }

            // 2. If Admin/Director replied OFF (or scheduled OFF in advance) -> send OFF notice once
            if (curStatus === 'off' && cs.offSentDate !== ist.date) {
                const triggerWindow = askAtMin !== null ? (nowTotalMin >= askAtMin && minsToStart >= -120) : (minsToStart <= firstAskMin && minsToStart >= -120);
                if (triggerWindow) {
                    await db.update('wa_class_schedules', cs.id, { offSentDate: ist.date });
                    const isLateOff = cs.pendingSentDate === ist.date || minsToStart <= 0;
                    const offText = renderClassTemplate(isLateOff ? DEFAULT_CLASS_LATE_OFF_TEMPLATE : (cs.offTemplate || DEFAULT_CLASS_OFF_TEMPLATE), cs, ist.date);
                    await dispatchClassAlertToTarget(cs, offText, `🚫 Class OFF: ${cs.batchName}`);
                }
            }

            // 3. If Admin/Director replied ON -> send reminders at configured exact times (2-3 boxes) OR minutes before
            if (curStatus === 'on') {
                const exactTimes = Array.isArray(cs.reminderTimes) ? cs.reminderTimes.filter((t) => /^\d{2}:\d{2}$/.test(String(t || ''))) : [];
                if (exactTimes.length) {
                    const sentTimesMap = Object.assign({}, cs.sentTimesMap || {});
                    const sentTodayTimes = Array.isArray(sentTimesMap[ist.date]) ? sentTimesMap[ist.date].slice() : [];
                    for (const rt of exactTimes) {
                        const rMin = hhmmToMin(rt);
                        if (rMin !== null && nowTotalMin >= rMin && nowTotalMin <= rMin + 6 && !sentTodayTimes.includes(rt)) {
                            sentTodayTimes.push(rt);
                            sentTimesMap[ist.date] = sentTodayTimes;
                            await db.update('wa_class_schedules', cs.id, { sentTimesMap, sent30Date: ist.date });
                            const onText = renderClassTemplate(cs.onTemplate || DEFAULT_CLASS_ON_TEMPLATE, cs, ist.date);
                            await dispatchClassAlertToTarget(cs, onText, `📢 Class ON: ${cs.batchName}`);
                        }
                    }
                } else {
                    const sentMap = Object.assign({}, cs.sentMinutesMap || {});
                    const sentToday = Array.isArray(sentMap[ist.date]) ? sentMap[ist.date].slice() : [];
                    let anySentToday = sentToday.length > 0;
                    for (const rm of remList.sort((a, b) => b - a)) {
                        if (minsToStart <= rm && minsToStart >= Math.max(1, rm - 6) && !sentToday.includes(rm)) {
                            sentToday.push(rm);
                            sentMap[ist.date] = sentToday;
                            anySentToday = true;
                            await db.update('wa_class_schedules', cs.id, { sentMinutesMap: sentMap, sent30Date: ist.date, sent10Date: rm <= 12 ? ist.date : (cs.sent10Date || '') });
                            const onText = renderClassTemplate(cs.onTemplate || DEFAULT_CLASS_ON_TEMPLATE, cs, ist.date);
                            await dispatchClassAlertToTarget(cs, onText, `📢 Class ON: ${cs.batchName}`);
                        }
                    }
                    if (minsToStart <= 0 && minsToStart >= -120 && !anySentToday && cs.runningSentDate !== ist.date) {
                        await db.update('wa_class_schedules', cs.id, { runningSentDate: ist.date });
                        const runText = renderClassTemplate(DEFAULT_CLASS_RUNNING_TEMPLATE, cs, ist.date);
                        await dispatchClassAlertToTarget(cs, runText, `📢 Class Running: ${cs.batchName}`);
                    }
                }
            }
        }

        // Auto-forward any un-notified Enquiries to Admin & Director WhatsApp (up to 5 per tick)
        const enqs = (await db.all('enquiries').catch(() => []))
            .filter((e) => e && !e.waNotifiedAt)
            .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
            .slice(0, 5);
        for (const eq of enqs) {
            const msgTxt = `📩 *BBCC Enquiry Alert*\n\n👤 *नाम:* ${eq.name || '-'}\n📱 *मोबाइल:* ${eq.phone || '-'}\n📚 *Class/Course:* ${eq.studentClass || 'General'}\n💬 *संदेश:* ${eq.message || '-'}\n🕒 *समय:* ${String(eq.createdAt || '').slice(0, 16).replace('T', ' ')}`;
            const sentCount = await notifyStaffWa(msgTxt);
            if (sentCount > 0) await db.update('enquiries', eq.id, { waNotifiedAt: new Date().toISOString() }).catch(() => { });
        }

        // Morning (09:30-10:15 IST) & Evening (18:30-19:15 IST) BHARTI Enquiry Follow-Up Reminder to Admin & Director
        const [eh, emin] = ist.time.split(':').map(Number);
        const eNowMin = eh * 60 + emin;
        const enqSlot = (eNowMin >= 9 * 60 + 30 && eNowMin <= 10 * 60 + 15) ? 'morning'
            : ((eNowMin >= 18 * 60 + 30 && eNowMin <= 19 * 60 + 15) ? 'evening' : '');
        if (enqSlot) {
            const enqSlotKey = `${ist.date}_${enqSlot}`;
            const remState = await db.get('settings', 'openwa_enquiry_reminder').catch(() => null);
            if (!remState || remState.lastSlotKey !== enqSlotKey) {
                const pendingEnqs = (await db.all('enquiries').catch(() => []))
                    .filter((e) => e && !e.contacted && !e.followUpStopped)
                    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
                    .slice(0, 10);
                if (pendingEnqs.length) {
                    const listTxt = pendingEnqs.map((e, i) => `*${i + 1}. ${e.name}* — 📱 ${e.phone || '-'}\n   📚 ${e.studentClass || '-'} | 🏠 ${e.address || '-'}`).join('\n\n');
                    const remMsg = `🔔 *BHARTI Enquiry Follow-Up Reminder (${enqSlot === 'morning' ? 'सुबह' : 'शाम'})*\n\nनमस्ते सर! नीचे दी गई *${pendingEnqs.length} Enquiries* अभी तक फॉलो-अप के लिए बाकी हैं:\n\n${listTxt}\n\n👉 क्या आपने इनसे बात कर ली?\n• *Y* लिखें — हाँ, बात हो गई (रिमाइंडर बंद करें)\n• *N* लिखें — अभी नहीं हुई (अगले समय फिर याद दिलाऊँगी)`;
                    const sentCnt = await notifyStaffWa(remMsg);
                    if (sentCnt > 0) {
                        await db.update('settings', 'openwa_enquiry_reminder', {
                            id: 'openwa_enquiry_reminder',
                            lastSlotKey: enqSlotKey,
                            awaitingReply: true,
                            pendingIds: pendingEnqs.map((e) => e.id),
                            sentAt: new Date().toISOString()
                        }).catch(() => { });
                    }
                }
            }
        }

        // Daily Festival Wishes Auto-Send (Poster PNG + Wish SMS after 08:00 IST)
        if (eNowMin >= 8 * 60) {
            const wishes = await ensureDefaultWishesSeeded();
            const dueWishes = wishes.filter((w) => w && w.enabled !== false && w.date === ist.date && w.lastSentDate !== ist.date);
            if (dueWishes.length) {
                const allUsers = await db.all('users');
                const targets = allUsers.filter((u) => u.status !== 'inactive' && /^\d{10}$/.test(digits(u.phone)));
                for (const w of dueWishes) {
                    await db.update('wa_wishes', w.id, { lastSentDate: ist.date });
                    const poster = billGen.generateFestivalPosterPngBuffer({ festivalName: w.title, dateStr: w.date, subtitle: w.posterSub || 'WARM WISHES FROM BAL BHARTI COACHING CENTRE' });
                    let sent = 0;
                    for (const stu of targets) {
                        const cap = String(w.template || '').replace(/\{name\}/gi, stu.name || 'Student').replace(/\{course\}/gi, stu.course || 'BBCC').replace(/\{roll\}/gi, stu.roll || '-');
                        const r = await openwa.sendOpenWaImage({ to: digits(stu.phone), imageBuffer: poster.buffer, caption: cap }).catch(() => ({ ok: false }));
                        if (r && r.ok) sent++;
                    }
                    await db.update('wa_wishes', w.id, { lastSentDate: ist.date, lastSentCount: sent }).catch(() => { });
                }
            }
        }
    } catch (e) { }
    finally { __waSchedulerBusy = false; }
}

app.get('/api/openwa/chats', auth('admin', 'director'), wrap(async (req, res) => {
    const data = await openwa.getWaChatsAndGroups();
    res.json({ ok: true, chats: data.chats, groups: data.groups });
}));

app.get('/api/openwa/chats/:jid', auth('admin', 'director'), wrap(async (req, res) => {
    const jid = decodeURIComponent(req.params.jid || '');
    const chat = openwa.getWaChatDetail(jid);
    if (!chat) return bad(res, 'चैट नहीं मिली', 404);
    res.json({ ok: true, chat });
}));

app.get('/api/openwa/staff-access', auth('admin', 'director'), wrap(async (req, res) => {
    const rec = await db.get('settings', 'openwa_staff_access').catch(() => null);
    res.json({
        ok: true,
        permsMeta: waAdminBot.WA_STAFF_PERMS,
        config: waAdminBot.normalizeWaStaffConfig(rec || {})
    });
}));

app.post('/api/openwa/staff-access', auth('admin', 'director'), wrap(async (req, res) => {
    const prev = await db.get('settings', 'openwa_staff_access').catch(() => null);
    const body = req.user.role === 'admin'
        ? (req.body || {})
        : { ...(prev || {}), adminNumber: req.body?.adminNumber ?? prev?.adminNumber, directorNumber: req.body?.directorNumber ?? prev?.directorNumber };
    const norm = waAdminBot.normalizeWaStaffConfig(body);
    await db.update('settings', 'openwa_staff_access', norm);
    res.json({ ok: true, config: norm });
}));

app.post('/api/openwa/test-admin-director', auth('admin', 'director'), wrap(async (req, res) => {
    const staffAccessRaw = await db.get('settings', 'openwa_staff_access').catch(() => null);
    const staffAccess = waAdminBot.normalizeWaStaffConfig(staffAccessRaw || {});
    const targets = waAdminBot.getAdminDirectorPhones(staffAccess);
    if (!targets.length) return bad(res, 'कृपया पहले Admin और Director का 10 अंकों का WhatsApp नंबर सेव करें');
    const fb = await getOpenWaDbFallback();
    const ist = getIstNowParts();
    const txt = `✅ *BBCC Test SMS (${ist.date} ${ist.time} IST)*\n\nनमस्ते सर! यह Admin व Director WhatsApp Test SMS है।\nअब रोज़ क्लास की *ON / OFF* सूचना और रिप्लाई कन्फ़र्मेशन आपको इसी नंबर पर मिलेगा।`;
    const results = [];
    for (const tp of targets) {
        const r = await openwa.sendOpenWaText({ to: tp, text: txt }, fb).catch((e) => ({ ok: false, err: e.message }));
        results.push({ phone: tp, ok: Boolean(r && r.ok), err: r?.err || '' });
    }
    const sent = results.filter((x) => x.ok).length;
    res.json({ ok: sent > 0, sent, total: targets.length, results });
}));

app.post('/api/openwa/send-pending-enquiries', auth('admin', 'director'), wrap(async (req, res) => {
    const allEnqs = (await db.all('enquiries').catch(() => []))
        .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    if (!allEnqs.length) return bad(res, 'अभी पोर्टल पर कोई Enquiry नहीं है');
    const unnotified = allEnqs.filter((e) => !e.waNotifiedAt);
    const listToSend = (unnotified.length ? unnotified : allEnqs).slice(0, 10);
    let sentEnquiries = 0;
    for (const eq of listToSend) {
        const msgTxt = `📩 *BBCC Enquiry (${unnotified.length ? 'New' : 'Test'})*\n\n👤 *नाम:* ${eq.name || '-'}\n📱 *मोबाइल:* ${eq.phone || '-'}\n📚 *Class/Course:* ${eq.studentClass || 'General'}\n💬 *संदेश:* ${eq.message || '-'}\n🕒 *समय:* ${String(eq.createdAt || '').slice(0, 16).replace('T', ' ')}`;
        const cnt = await notifyStaffWa(msgTxt);
        if (cnt > 0) {
            sentEnquiries++;
            await db.update('enquiries', eq.id, { waNotifiedAt: new Date().toISOString() }).catch(() => { });
        }
    }
    res.json({ ok: sentEnquiries > 0, sent: sentEnquiries, total: listToSend.length });
}));

app.get('/api/openwa/automation', auth('admin', 'director'), wrap(async (req, res) => {
    const [dueSchedule, users, campaigns, waData] = await Promise.all([
        getDueScheduleConfig(),
        db.all('users'),
        db.all('wa_campaigns').catch(() => []),
        openwa.getWaChatsAndGroups().catch(() => ({ chats: [], groups: [] }))
    ]);
    const allStudents = users
        .filter((u) => normalizeRole(u.role) === 'student' && u.status !== 'inactive' && /^\d{10}$/.test(digits(u.phone)))
        .map((u) => ({
            id: u.id,
            name: u.name,
            roll: u.roll || '',
            course: u.course || '',
            phone: digits(u.phone),
            offlineDueFee: Math.max(0, Math.round(Number(u.offlineDueFee) || 0)),
            offlineDueNote: u.offlineDueNote || ''
        }));
    const dueStudents = allStudents.filter((s) => s.offlineDueFee > 0).sort((a, b) => b.offlineDueFee - a.offlineDueFee);
    const sortedCampaigns = campaigns.slice().sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
    res.json({ ok: true, istNow: getIstNowParts(), dueSchedule, dueStudents, allStudents, campaigns: sortedCampaigns, groups: waData.groups || [] });
}));

app.post('/api/openwa/due-schedule', auth('admin', 'director'), wrap(async (req, res) => {
    const cur = await getDueScheduleConfig();
    const rawTimes = Array.isArray(req.body.times) ? req.body.times : String(req.body.times || '').split(/[,\s]+/);
    const times = [...new Set(rawTimes.map((t) => String(t || '').trim()).filter((t) => /^\d{2}:\d{2}$/.test(t)))].slice(0, 6);
    const frequency = ['daily', 'every_2_days', 'weekly'].includes(req.body.frequency) ? req.body.frequency : 'daily';
    const template = str(req.body.template, 2000) || cur.template || DEFAULT_DUE_WA_TEMPLATE;
    const enabled = req.body.enabled !== undefined ? Boolean(req.body.enabled) : cur.enabled;
    const bhartiAutoReplyEnabled = req.body.bhartiAutoReplyEnabled !== undefined ? Boolean(req.body.bhartiAutoReplyEnabled) : cur.bhartiAutoReplyEnabled;
    const notifyOnEvents = req.body.notifyOnEvents !== undefined ? Boolean(req.body.notifyOnEvents) : cur.notifyOnEvents;
    if (enabled && !times.length) return bad(res, 'कम से कम 1 सही समय (जैसे 09:00) चुनें');
    const next = Object.assign({}, cur, { enabled, bhartiAutoReplyEnabled, notifyOnEvents, times, frequency, template, updatedAt: new Date().toISOString() });
    await db.update('settings', 'openwa_due_schedule', next);
    res.json({ ok: true, dueSchedule: next });
}));

app.post('/api/openwa/due-send-now', auth('admin', 'director'), wrap(async (req, res) => {
    const dueCfg = await getDueScheduleConfig();
    const template = str(req.body.template, 2000) || dueCfg.template;
    const studentId = str(req.body.studentId, 80);
    const users = await db.all('users');
    const targets = users.filter((u) => {
        if (normalizeRole(u.role) !== 'student' || u.status === 'inactive') return false;
        if (studentId && u.id !== studentId) return false;
        return (Number(u.offlineDueFee) || 0) > 0 && /^\d{10}$/.test(digits(u.phone));
    });
    if (!targets.length) return bad(res, 'कोई बकाया फीस वाला Student (वैध मोबाइल के साथ) नहीं मिला');
    const ist = getIstNowParts();
    const out = await runWaBatchSend(targets, template, ist.date, { strictUserTarget: true, pushTitle: '💰 बकाया फीस रिमाइंडर', pushUrl: '/#/payments' });
    await db.update('settings', 'openwa_due_schedule', Object.assign({}, dueCfg, {
        lastRunAt: new Date().toISOString(),
        lastSummary: `Manual Sent: ${out.sent}, Failed: ${out.failed}${out.lastErr ? ' (' + out.lastErr + ')' : ''}`
    }));
    res.json({ ok: true, ...out });
}));

app.post('/api/openwa/campaigns', auth('admin', 'director'), wrap(async (req, res) => {
    const title = str(req.body.title, 120) || 'Scheduled Broadcast';
    const template = str(req.body.template, 2000);
    const scheduleType = req.body.scheduleType === 'daily' ? 'daily' : 'once';
    const runAt = str(req.body.runAt, 25);
    const dailyTime = str(req.body.dailyTime, 10);
    const rawRecs = Array.isArray(req.body.recipients) ? req.body.recipients : [];
    const recipients = rawRecs
        .map((r) => {
            const jid = str(r.jid, 120);
            const ph = digits(r.phone);
            return {
                jid: jid && jid.includes('@') ? jid : '',
                name: str(r.name, 80) || 'Student',
                phone: ph,
                roll: str(r.roll, 40),
                course: str(r.course, 60),
                due: Math.max(0, Math.round(Number(r.due) || 0)),
                note: str(r.note, 100)
            };
        })
        .filter((r) => (r.jid && r.jid.includes('@')) || /^\d{10}$/.test(r.phone));
    if (!template) return bad(res, 'संदेश (Template) लिखें');
    if (!recipients.length) return bad(res, 'कम से कम 1 सही 10-अंकों वाला नंबर या Student चुनें');
    if (scheduleType === 'once' && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(runAt)) return bad(res, 'सही Date व Time चुनें');
    if (scheduleType === 'daily' && !/^\d{2}:\d{2}$/.test(dailyTime)) return bad(res, 'सही Daily Time चुनें');
    const doc = {
        id: 'wac_' + uid(),
        title,
        template,
        scheduleType,
        runAt: scheduleType === 'once' ? runAt : '',
        dailyTime: scheduleType === 'daily' ? dailyTime : '',
        recipients,
        status: scheduleType === 'daily' ? 'daily_active' : 'scheduled',
        sentCount: 0,
        failedCount: 0,
        lastRunDate: '',
        lastRunAt: '',
        byName: req.user.name,
        createdAt: new Date().toISOString()
    };
    await db.insert('wa_campaigns', doc);
    res.json({ ok: true, campaign: doc });
}));

app.post('/api/openwa/campaigns/:id/run', auth('admin', 'director'), wrap(async (req, res) => {
    const cp = await db.get('wa_campaigns', req.params.id);
    if (!cp) return bad(res, 'Campaign नहीं मिला', 404);
    const ist = getIstNowParts();
    const out = await runWaBatchSend(cp.recipients || [], cp.template, ist.date);
    await db.update('wa_campaigns', cp.id, {
        status: cp.scheduleType === 'daily' ? 'daily_active' : 'completed',
        lastRunDate: ist.date,
        lastRunAt: new Date().toISOString(),
        sentCount: out.sent,
        failedCount: out.failed,
        lastErr: out.lastErr || ''
    });
    res.json({ ok: true, ...out });
}));

app.post('/api/openwa/raw-import-preview', auth('admin', 'director'), wrap(async (req, res) => {
    const rawText = str(req.body.rawText, 12000);
    if (!rawText) return bad(res, 'कृपया Students का Raw Data पेस्ट करें');
    const parsed = await bharti.parseAndFormatRawStudentsWithBharti(rawText);
    if (!parsed.length) return bad(res, 'डेटा में कोई वैध 10-अंकों का मोबाइल नंबर नहीं मिला');
    const out = [];
    for (const r of parsed) {
        const id = 'wa_rec_' + r.phone;
        const doc = Object.assign({ id, updatedAt: new Date().toISOString() }, r);
        const existing = await db.get('wa_student_records', id).catch(() => null);
        if (existing) await db.update('wa_student_records', id, doc);
        else await db.insert('wa_student_records', doc);
        const bill = billGen.generateBillPngBuffer(doc);
        out.push(Object.assign({}, doc, { billDataUrl: bill.dataUrl }));
    }
    res.json({ ok: true, records: out });
}));

app.post('/api/openwa/raw-send', auth('admin', 'director'), wrap(async (req, res) => {
    const items = Array.isArray(req.body.records) ? req.body.records : [];
    const sendBillPhoto = req.body.sendBillPhoto !== false;
    if (!items.length) return bad(res, 'भेजने के लिए कम से कम 1 Student चुनें');
    const fb = await getOpenWaDbFallback();
    let sent = 0, failed = 0, lastErr = '';
    for (let i = 0; i < items.length; i++) {
        const r = items[i];
        const ph = digits(r.phone);
        if (!/^\d{10}$/.test(ph)) { failed++; continue; }
        const smsText = str(r.formattedSms, 1800) || `नमस्ते *${r.name || 'Student'}* जी, BBCC Skill Hub से आपका Fee अपडेट: Paid ₹${r.totalPaid || 0}, Due ₹${r.due || 0}.`;
        let ok = false;
        if (sendBillPhoto) {
            const bill = billGen.generateBillPngBuffer(r);
            const imgRes = await openwa.sendOpenWaImage({ to: ph, imageBuffer: bill.buffer, caption: smsText });
            ok = imgRes.ok;
            if (!ok) lastErr = imgRes.err || 'Image send failed';
        } else {
            const txtRes = await openwa.sendOpenWaText({ to: ph, text: smsText }, fb);
            ok = txtRes.ok;
            if (!ok) lastErr = txtRes.err || 'Text send failed';
        }
        if (ok) sent++;
        else failed++;
        if (i < items.length - 1) await new Promise((res2) => setTimeout(res2, 2400));
    }
    res.json({ ok: true, sent, failed, lastErr });
}));

app.get('/api/openwa/class-schedules', auth('admin', 'director'), wrap(async (req, res) => {
    const list = (await db.all('wa_class_schedules').catch(() => []))
        .sort((a, b) => String(a.classTime || '').localeCompare(String(b.classTime || '')));
    res.json({
        ok: true,
        istNow: getIstNowParts(),
        defaults: { onTemplate: DEFAULT_CLASS_ON_TEMPLATE, offTemplate: DEFAULT_CLASS_OFF_TEMPLATE, pendingTemplate: DEFAULT_CLASS_PENDING_TEMPLATE, reminderMinutes: '30, 10', askBeforeMinutes: 45 },
        schedules: list
    });
}));

function parseReminderMinutes(raw) {
    const arr = Array.isArray(raw) ? raw : String(raw || '30,10').split(/[,\s]+/);
    const nums = Array.from(new Set(arr.map((x) => parseInt(x, 10)).filter((n) => Number.isFinite(n) && n > 0 && n <= 180))).sort((a, b) => b - a);
    return nums.length ? nums : [30, 10];
}

app.post('/api/openwa/class-schedules', auth('admin', 'director'), wrap(async (req, res) => {
    const targetType = ['group', 'class_students', 'both'].includes(req.body.targetType) ? req.body.targetType : 'group';
    const groupJid = str(req.body.groupJid, 120);
    const groupName = str(req.body.groupName, 120) || (targetType === 'class_students' ? 'Class Students' : groupJid);
    const sessionYear = str(req.body.sessionYear, 30);
    const batchName = str(req.body.batchName, 100);
    const classTime = str(req.body.classTime, 10);
    const adminAskTime = /^\d{2}:\d{2}$/.test(String(req.body.adminAskTime || '')) ? String(req.body.adminAskTime) : '';
    const reminderTimes = (Array.isArray(req.body.reminderTimes) ? req.body.reminderTimes : [])
        .map((t) => String(t || '').trim())
        .filter((t) => /^\d{2}:\d{2}$/.test(t))
        .slice(0, 3);
    const onTemplate = str(req.body.onTemplate, 2500) || DEFAULT_CLASS_ON_TEMPLATE;
    const offTemplate = str(req.body.offTemplate, 2500) || DEFAULT_CLASS_OFF_TEMPLATE;
    const pendingTemplate = str(req.body.pendingTemplate, 2500) || DEFAULT_CLASS_PENDING_TEMPLATE;
    const reminderMinutes = parseReminderMinutes(req.body.reminderMinutes);
    const askBeforeMinutes = Math.max(5, Math.min(240, parseInt(req.body.askBeforeMinutes, 10) || 45));
    if ((targetType === 'group' || targetType === 'both') && !groupJid) return bad(res, 'कृपया Community या Group चुनें');
    if (!batchName) return bad(res, 'कृपया Class / Course चुनें');
    if (!/^\d{2}:\d{2}$/.test(classTime)) return bad(res, 'सही Class Time (HH:MM) चुनें');

    const doc = {
        id: 'wcs_' + uid(),
        targetType,
        groupJid,
        groupName,
        sessionYear,
        batchName,
        classTime,
        adminAskTime,
        reminderTimes,
        askBeforeMinutes,
        reminderMinutes,
        onTemplate,
        offTemplate,
        pendingTemplate,
        enabled: true,
        todayStatus: 'pending',
        todayStatusDate: '',
        lastPromptDate: '',
        scheduledStatusMap: {},
        sentTimesMap: {},
        sentMinutesMap: {},
        sent30Date: '',
        sent10Date: '',
        offSentDate: '',
        byName: req.user.name,
        createdAt: new Date().toISOString()
    };
    await db.insert('wa_class_schedules', doc);

    // Send immediate Test SMS to Admin & Director WhatsApp numbers
    const ist = getIstNowParts();
    const staffAccessRaw = await db.get('settings', 'openwa_staff_access').catch(() => null);
    const staffAccess = waAdminBot.normalizeWaStaffConfig(staffAccessRaw || {});
    const testTargets = waAdminBot.getAdminDirectorPhones(staffAccess);
    const fb = await getOpenWaDbFallback();
    let testSent = 0;
    const testMsg = `✅ *Test SMS — Class Schedule Set!*\n\n📚 *Class:* ${doc.batchName}\n👥 *Group:* ${doc.groupName}\n🕒 *Daily Time:* ${format12hTime(doc.classTime)} IST\n\n🔔 अब रोज़ क्लास से पहले आपसे *ON / OFF* पूछा जाएगा:\n• *ON* रिप्लाई करने पर ठीक 30 min और 10 min पहले Group में सूचना जाएगी।\n• *OFF* रिप्लाई करने पर अवकाश सूचना (OFF) जाएगी।\n\n*ON Preview:*\n${renderClassTemplate(doc.onTemplate, doc, ist.date)}`;
    for (const tp of testTargets) {
        const r = await openwa.sendOpenWaText({ to: tp, text: testMsg }, fb).catch(() => ({ ok: false }));
        if (r && r.ok) testSent++;
    }
    res.json({ ok: true, schedule: doc, testSent });
}));

app.post('/api/openwa/class-schedules/:id/status', auth('admin', 'director'), wrap(async (req, res) => {
    const cs = await db.get('wa_class_schedules', req.params.id);
    if (!cs) return bad(res, 'Class Schedule नहीं मिला', 404);
    const st = ['on', 'off', 'pending'].includes(req.body.status) ? req.body.status : 'on';
    const ist = getIstNowParts();
    const sMap = Object.assign({}, cs.scheduledStatusMap || {});
    if (st === 'on' || st === 'off') {
        sMap[ist.date] = { status: st, confirmedBy: `${req.user.name} (${req.user.role})`, updatedAt: new Date().toISOString() };
    }
    await db.update('wa_class_schedules', cs.id, {
        todayStatus: st, todayStatusDate: ist.date,
        lastPromptDate: st === 'pending' ? '' : ist.date,
        scheduledStatusMap: sMap,
        ...(st === 'off' && req.body.sendNow === true ? { offSentDate: ist.date } : {}),
        confirmedBy: `${req.user.name} (${req.user.role})`
    });
    const fb = await getOpenWaDbFallback();
    if (req.body.sendNow === true) {
        const txt = st === 'off'
            ? renderClassTemplate(cs.offTemplate || DEFAULT_CLASS_OFF_TEMPLATE, cs, ist.date)
            : renderClassTemplate(cs.onTemplate || DEFAULT_CLASS_ON_TEMPLATE, cs, ist.date);
        if ((cs.targetType || 'group') !== 'class_students' && cs.groupJid) {
            await openwa.sendOpenWaText({ to: cs.groupJid, text: txt }, fb).catch(() => { });
        }
        const pushTitle = st === 'off' ? `🚫 Class OFF: ${cs.batchName}` : `📢 Class ON: ${cs.batchName}`;
        const cleanBody = txt.replace(/\*/g, '').replace(/\s+/g, ' ').trim().slice(0, 200);
        if (cs.targetType === 'class_students' || cs.targetType === 'both') {
            const allUsers = await db.all('users').catch(() => []);
            const matchedStudents = allUsers.filter((u) =>
                normalizeRole(u.role) === 'student' && u.status !== 'inactive'
                && (!cs.batchName || coursesMatch(u.course, cs.batchName))
                && (!cs.sessionYear || !u.sessionYear || String(u.sessionYear).trim() === String(cs.sessionYear).trim())
            );
            const stuIdSet = new Set(matchedStudents.map((u) => u.id));
            for (const stu of matchedStudents) {
                if (/^\d{10}$/.test(digits(stu.phone))) await openwa.sendOpenWaText({ to: digits(stu.phone), text: txt }, fb).catch(() => { });
                await db.insert('app_notifications', { id: 'ntf_' + uid(), target: 'student', targetUserId: stu.id, title: pushTitle, body: cleanBody, url: '/#/dash', from: req.user.name, createdAt: new Date().toISOString() }).catch(() => { });
            }
            if (stuIdSet.size) dispatchPushToSubs((s) => stuIdSet.has(s.userId), { title: pushTitle, body: cleanBody, icon: '/icons/icon-192.png?v=3', url: '/#/dash' }).catch(() => { });
        } else {
            dispatchPushToSubs((s) => s.role === 'student' || !s.userId, { title: pushTitle, body: cleanBody, icon: '/icons/icon-192.png?v=3', url: '/#/dash' }).catch(() => { });
            db.insert('app_notifications', { id: 'ntf_' + uid(), target: 'all', targetUserId: '', title: pushTitle, body: cleanBody, url: '/#/dash', from: req.user.name, createdAt: new Date().toISOString() }).catch(() => { });
        }
    }
    const staffAccessRaw = await db.get('settings', 'openwa_staff_access').catch(() => null);
    const staffAccess = waAdminBot.normalizeWaStaffConfig(staffAccessRaw || {});
    const bothPhones = waAdminBot.getAdminDirectorPhones(staffAccess);
    const notifyTxt = st === 'on'
        ? `✅ *Class ON Confirmed (${ist.date})*\n\n*${req.user.name} Sir* ने आज की *${cs.batchName}* (${format12hTime(cs.classTime)}) की क्लास *ON* कन्फ़र्म कर दी है।`
        : `🚫 *Class OFF Confirmed (${ist.date})*\n\n*${req.user.name} Sir* ने आज की *${cs.batchName}* (${format12hTime(cs.classTime)}) की क्लास *OFF (अवकाश)* कन्फ़र्म कर दी है।`;
    for (const tp of bothPhones) {
        await openwa.sendOpenWaText({ to: tp, text: notifyTxt }, fb).catch(() => { });
    }
    res.json({ ok: true, status: st });
}));

app.put('/api/openwa/class-schedules/:id', auth('admin', 'director'), wrap(async (req, res) => {
    const cs = await db.get('wa_class_schedules', req.params.id);
    if (!cs) return bad(res, 'Class Schedule नहीं मिला', 404);
    const patch = {};
    if (req.body.classTime && /^\d{2}:\d{2}$/.test(String(req.body.classTime))) patch.classTime = String(req.body.classTime);
    if (req.body.targetType && ['group', 'class_students', 'both'].includes(req.body.targetType)) patch.targetType = req.body.targetType;
    if (req.body.sessionYear !== undefined) patch.sessionYear = str(req.body.sessionYear, 30);
    if (req.body.batchName) patch.batchName = str(req.body.batchName, 100);
    if (req.body.adminAskTime !== undefined) patch.adminAskTime = /^\d{2}:\d{2}$/.test(String(req.body.adminAskTime || '')) ? String(req.body.adminAskTime) : '';
    if (Array.isArray(req.body.reminderTimes)) {
        patch.reminderTimes = req.body.reminderTimes.map((t) => String(t || '').trim()).filter((t) => /^\d{2}:\d{2}$/.test(t)).slice(0, 3);
    }
    if (req.body.askBeforeMinutes !== undefined) patch.askBeforeMinutes = Math.max(5, Math.min(240, parseInt(req.body.askBeforeMinutes, 10) || 45));
    if (req.body.reminderMinutes !== undefined) patch.reminderMinutes = parseReminderMinutes(req.body.reminderMinutes);
    if (req.body.onTemplate) patch.onTemplate = str(req.body.onTemplate, 2500);
    if (req.body.offTemplate) patch.offTemplate = str(req.body.offTemplate, 2500);
    if (req.body.pendingTemplate) patch.pendingTemplate = str(req.body.pendingTemplate, 2500);
    await db.update('wa_class_schedules', cs.id, patch);
    res.json({ ok: true, schedule: await db.get('wa_class_schedules', cs.id) });
}));

app.delete('/api/openwa/class-schedules/:id', auth('admin', 'director'), wrap(async (req, res) => {
    const cs = await db.get('wa_class_schedules', req.params.id);
    if (!cs) return bad(res, 'Class Schedule नहीं मिला', 404);
    await db.remove('wa_class_schedules', cs.id);
    res.json({ ok: true });
}));

app.delete('/api/openwa/campaigns/:id', auth('admin', 'director'), wrap(async (req, res) => {
    const cp = await db.get('wa_campaigns', req.params.id);
    if (!cp) return bad(res, 'Campaign नहीं मिला', 404);
    await db.remove('wa_campaigns', cp.id);
    res.json({ ok: true });
}));

// ---- Festival Wishes & Auto-Poster WhatsApp System (Admin, Director & Teacher)
const DEFAULT_FESTIVAL_PRESETS = [
    { key: 'newyear', title: 'Happy New Year', mmdd: '01-01', posterSub: 'WISHING YOU A BRIGHT & SUCCESSFUL NEW YEAR!' },
    { key: 'makar', title: 'Makar Sankranti', mmdd: '01-14', posterSub: 'SHUBH MAKAR SANKRANTI & UTTARAYAN!' },
    { key: 'republic', title: 'Republic Day', mmdd: '01-26', posterSub: 'HAPPY REPUBLIC DAY - JAI HIND!' },
    { key: 'saraswati', title: 'Saraswati Puja', mmdd: '02-02', posterSub: 'MAA SARASWATI BLESS YOU WITH WISDOM!' },
    { key: 'holi', title: 'Happy Holi', mmdd: '03-04', posterSub: 'FESTIVAL OF COLORS, JOY & HAPPINESS!' },
    { key: 'independence', title: 'Independence Day', mmdd: '08-15', posterSub: 'HAPPY INDEPENDENCE DAY - JAI HIND!' },
    { key: 'rakhi', title: 'Raksha Bandhan', mmdd: '08-28', posterSub: 'SHUBH RAKSHA BANDHAN FROM BBCC FAMILY!' },
    { key: 'teachers', title: 'Teachers Day', mmdd: '09-05', posterSub: 'HAPPY TEACHERS DAY - RESPECT & GRATITUDE!' },
    { key: 'gandhi', title: 'Gandhi Jayanti', mmdd: '10-02', posterSub: 'REMEMBERING BAPU - TRUTH & NON-VIOLENCE!' },
    { key: 'dussehra', title: 'Happy Dussehra', mmdd: '10-20', posterSub: 'VICTORY OF GOOD OVER EVIL - SHUBH VIJAYADASHAMI!' },
    { key: 'diwali', title: 'Happy Diwali', mmdd: '11-08', posterSub: 'FESTIVAL OF LIGHTS, PROSPERITY & SUCCESS!' },
    { key: 'chhath', title: 'Chhath Puja', mmdd: '11-15', posterSub: 'CHHATH MAIYA BLESS YOUR FAMILY WITH HAPPINESS!' },
    { key: 'children', title: 'Childrens Day', mmdd: '11-14', posterSub: 'HAPPY CHILDRENS DAY TO OUR DEAR STUDENTS!' },
    { key: 'christmas', title: 'Merry Christmas', mmdd: '12-25', posterSub: 'MERRY CHRISTMAS & HAPPY HOLIDAYS!' }
];

function buildDefaultWishTemplate(title) {
    return `🎉 *${title}* की हार्दिक शुभकामनाएँ!\n\n🙏 नमस्ते *{name}* जी (${'{course}'}),\n*Bal Bharti Coaching Centre (BBCC)* परिवार की ओर से आपको और आपके पूरे परिवार को *${title}* की ढेरों शुभकामनाएँ! ईश्वर आपको पढ़ाई और जीवन में अपार सफलता दें। ✨\n\n— *Santosh Sir & Jagannath Sir (BBCC Skill Hub)*\n🌐 https://balbharticoachingcenter.onrender.com/`;
}

async function ensureDefaultWishesSeeded() {
    let list = await db.all('wa_wishes').catch(() => []);
    if (!list.length) {
        const yr = getIstNowParts().date.slice(0, 4);
        for (const f of DEFAULT_FESTIVAL_PRESETS) {
            const doc = {
                id: 'wsh_' + f.key,
                title: f.title,
                date: `${yr}-${f.mmdd}`,
                posterSub: f.posterSub,
                template: buildDefaultWishTemplate(f.title),
                enabled: true,
                lastSentDate: '',
                lastSentCount: 0,
                byName: 'System Default',
                createdAt: new Date().toISOString()
            };
            await db.insert('wa_wishes', doc).catch(() => { });
        }
        list = await db.all('wa_wishes').catch(() => []);
    }
    return list.sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
}

app.get('/api/wishes', auth('admin', 'director', 'teacher'), wrap(async (req, res) => {
    const wishes = await ensureDefaultWishesSeeded();
    res.json({ ok: true, wishes, presets: DEFAULT_FESTIVAL_PRESETS });
}));

app.post('/api/wishes', auth('admin', 'director', 'teacher'), wrap(async (req, res) => {
    const title = str(req.body.title, 100);
    const date = str(req.body.date, 15);
    const posterSub = str(req.body.posterSub, 120) || 'WARM WISHES FROM BAL BHARTI COACHING CENTRE';
    const template = str(req.body.template, 2000) || buildDefaultWishTemplate(title);
    const enabled = req.body.enabled !== false;
    if (!title || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return bad(res, 'कृपया त्योहार का नाम और सही तारीख (YYYY-MM-DD) चुनें');
    const id = str(req.body.id, 80);
    if (id) {
        const ex = await db.get('wa_wishes', id).catch(() => null);
        if (ex) {
            await db.update('wa_wishes', id, { title, date, posterSub, template, enabled, updatedBy: req.user.name });
            return res.json({ ok: true, wish: await db.get('wa_wishes', id) });
        }
    }
    const doc = {
        id: 'wsh_' + uid(), title, date, posterSub, template, enabled,
        lastSentDate: '', lastSentCount: 0, byName: req.user.name, createdAt: new Date().toISOString()
    };
    await db.insert('wa_wishes', doc);
    res.json({ ok: true, wish: doc });
}));

app.post('/api/wishes/poster-preview', auth('admin', 'director', 'teacher'), wrap(async (req, res) => {
    const title = str(req.body.title, 100) || 'HAPPY FESTIVAL';
    const dateStr = str(req.body.date, 20) || getIstNowParts().date;
    const posterSub = str(req.body.posterSub, 120) || 'WARM WISHES FROM BAL BHARTI COACHING CENTRE';
    const png = billGen.generateFestivalPosterPngBuffer({ festivalName: title, dateStr, subtitle: posterSub });
    res.json({ ok: true, dataUrl: png.dataUrl });
}));

app.post('/api/wishes/:id/send-now', auth('admin', 'director', 'teacher'), wrap(async (req, res) => {
    const w = await db.get('wa_wishes', req.params.id);
    if (!w) return bad(res, 'Wish नहीं मिला', 404);
    const allUsers = await db.all('users');
    const targets = allUsers.filter((u) => u.status !== 'inactive' && /^\d{10}$/.test(digits(u.phone)));
    if (!targets.length) return bad(res, 'किसी भी सक्रिय यूज़र का 10-अंक का WhatsApp नंबर दर्ज नहीं है');
    const poster = billGen.generateFestivalPosterPngBuffer({ festivalName: w.title, dateStr: w.date, subtitle: w.posterSub });
    let sent = 0, failed = 0;
    for (const stu of targets) {
        const cap = String(w.template || '').replace(/\{name\}/gi, stu.name || 'Student').replace(/\{course\}/gi, stu.course || 'BBCC').replace(/\{roll\}/gi, stu.roll || '-');
        const r = await openwa.sendOpenWaImage({ to: digits(stu.phone), imageBuffer: poster.buffer, caption: cap }).catch(() => ({ ok: false }));
        if (r && r.ok) sent++; else failed++;
    }
    const ist = getIstNowParts();
    await db.update('wa_wishes', w.id, { lastSentDate: ist.date, lastSentCount: sent });
    res.json({ ok: true, sent, failed });
}));

app.delete('/api/wishes/:id', auth('admin', 'director', 'teacher'), wrap(async (req, res) => {
    await db.remove('wa_wishes', req.params.id);
    res.json({ ok: true });
}));

app.use('/api', (req, res) => bad(res, 'Not found', 404));

// Internal JSON data files ko public folder se direct download block karo
app.use((req, res, next) => {
    if (/^\/data\/.*\.json$/i.test(req.path)) return res.status(404).json({ message: 'Not found' });
    next();
});

// ---------------------------------------------------------------- static site (installable web app)
function renderPublicDocPage({ title, subtitle, canonicalPath, bodyHtml }) {
    return `<!doctype html>
<html lang="hi">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escHtml(title)} — BBCC SKILL HUB (Bal Bharti Coaching Centre)</title>
<meta name="description" content="${escHtml(subtitle)}">
<link rel="canonical" href="https://balbharticoachingcenter.onrender.com${canonicalPath}">
<style>
*{box-sizing:border-box}
body{margin:0;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#ffffff;color:#1e293b;line-height:1.7}
.wrap{max-width:820px;margin:0 auto;padding:24px 18px 48px}
.hdr{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding-bottom:16px;border-bottom:2px solid #e2e8f0;margin-bottom:22px}
.hdr h1{margin:0;font-size:clamp(1.3rem,4vw,1.7rem);color:#0f172a}
.nav{display:flex;gap:8px;flex-wrap:wrap}
.nav a{color:#334155;text-decoration:none;font-size:.85rem;font-weight:600;padding:6px 12px;border-radius:8px;border:1px solid #cbd5e1;background:#f8fafc}
.nav a:hover,.nav a.on{border-color:#0f172a;color:#ffffff;background:#0f172a}
.card{background:#ffffff;padding:4px 0}
h2{color:#0f172a;font-size:1.12rem;margin:20px 0 8px;border-left:4px solid #2563eb;padding-left:10px}
h2:first-child{margin-top:0}
ul{padding-left:20px;margin:8px 0}
li{margin:6px 0}
.foot{margin-top:32px;padding-top:16px;border-top:1px solid #e2e8f0;text-align:center;color:#64748b;font-size:.84rem}
a{color:#2563eb}
</style>
</head>
<body>
<div class="wrap">
  <header class="hdr">
    <div>
      <h1>${escHtml(title)}</h1>
      <div style="font-size:.84rem;color:#64748b">${escHtml(subtitle)}</div>
    </div>
    <nav class="nav">
      <a href="/">🏠 Home</a>
      <a href="/about" class="${canonicalPath === '/about' ? 'on' : ''}">ℹ️ About Us</a>
      <a href="/terms" class="${canonicalPath === '/terms' ? 'on' : ''}">📜 Terms</a>
      <a href="/privacy-policy" class="${canonicalPath === '/privacy-policy' ? 'on' : ''}">🔒 Privacy Policy</a>
    </nav>
  </header>
  <main class="card">${bodyHtml}</main>
  <footer class="foot">© ${new Date().getFullYear()} Bal Bharti Coaching Centre (BBCC SKILL HUB) • Chakdah Chowk, Madhubani - 847211 • 📞 9971095964</footer>
</div>
</body>
</html>`;
}

app.get(['/about', '/about-us', '/about.html'], (req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(renderPublicDocPage({
        title: 'About Us — BBCC SKILL HUB',
        subtitle: 'Bal Bharti Coaching Centre (PTCC + BBCC), Madhubani • Official Android App & Digital Learning Portal',
        canonicalPath: '/about',
        bodyHtml: `
<h2>1. हमारे बारे में (About BBCC SKILL HUB)</h2>
<p><b>Bal Bharti Coaching Centre (BBCC SKILL HUB)</b> बिहार के मधुबनी जिले का एक आधुनिक शैक्षणिक संस्थान एवं ऑल-इन-वन डिजिटल लर्निंग ऐप व वेब प्लेटफॉर्म है। यहाँ कक्षा 1st से 8th (Foundation), 9th, 10th (BSEB Matric), 12th Arts, B.A., तथा कंप्यूटर व प्रतियोगी परीक्षाओं की संपूर्ण तैयारी कराई जाती है।</p>

<h2>2. संस्थान नेतृत्व व पता</h2>
<ul>
  <li><b>Founder &amp; Admin:</b> Santosh Kumar Yadav (Santosh Sir)</li>
  <li><b>Director:</b> Jagannath Sir</li>
  <li><b>Udyam Registration No.:</b> BR-20-0073701</li>
  <li><b>Android App Package:</b> <code>com.bbcc.skillhub</code> (Live Cloud Sync + Signed APK &amp; Indus Appstore)</li>
  <li><b>संस्थान का पता:</b> Chakdah Chowk, D.N.Y. College Road, Near Railway Station Overbridge, Madhubani - 847211, Bihar</li>
</ul>

<h2>3. BBCC Skill Hub की सभी प्रमुख डिजिटल सुविधाएँ</h2>
<ul>
  <li><b>📱 Clean Student Mobile App (5-Tab Experience):</b> छात्रों के लिए साफ़ व तेज़ ऐप इंटरफ़ेस — <b>Home</b> (Subject-wise ब्राउज़िंग व Promo Slider), <b>E-Library</b>, <b>Transaction History</b>, <b>Useful Links &amp; Jobs</b>, और <b>SOS सहायता केंद्र</b>।</li>
  <li><b>🔐 आसान व सुरक्षित लॉगिन:</b> डिफ़ॉल्ट <b>WhatsApp OTP Login</b>, Email OTP, Google One-Tap, ID/Password लॉगिन तथा एक ही मोबाइल/ईमेल से जुड़े Multiple Student Profiles के बीच तुरंत Profile Switch सुविधा।</li>
  <li><b>📚 Digital E-Library &amp; Daily Series:</b> विषयवार PDF नोट्स, ई-बुक्स और Day-by-Day सीरीज़; इन-ऐप PDF/Image ज़ूम रीडर, वॉटरमार्क सुरक्षा, Day Lock/Unlock, तथा बिना इंटरनेट पढ़ने के लिए इन-ऐप ऑफ़लाइन सेव सुविधा।</li>
  <li><b>🎥 Live Classes &amp; CBT MCQ Tests:</b> व्हाइटबोर्ड व स्क्रीन-शेयर के साथ लाइव क्लासेस (Live Push + WhatsApp अलर्ट सहित) और टाइमर व रीयल-टाइम स्कोर/Answer Key के साथ ऑनलाइन CBT MCQ परीक्षाएँ।</li>
  <li><b>💳 Online Fee &amp; BBCC Coins:</b> Razorpay के ज़रिए UPI (PhonePe, GPay, Paytm), QR, Card व NetBanking से सुरक्षित भुगतान, ऑटो-रसीद, Refer &amp; Earn (10 BBCC Coins = ₹1), और बकाया फीस ट्रैकिंग।</li>
  <li><b>🔔 Instant Push Notifications &amp; WhatsApp Sync:</b> ऐप बंद होने पर भी Firebase (FCM) पुश नोटिफ़िकेशन, Bell अलर्ट विंडो, तथा कनेक्टेड WhatsApp से Class ON/OFF अलर्ट, Due Reminders, Festival Wishes व BHARTI Help Desk सहायता।</li>
  <li><b>🔗 Sarkari Jobs &amp; Board Links:</b> सभी राज्य व केंद्रीय सरकारी परीक्षाओं, एडमिट कार्ड, रिज़ल्ट और बोर्ड लिंक्स के सत्यापित अपडेट।</li>
</ul>

<h2>4. सहायता एवं संपर्क (Help &amp; Support)</h2>
<ul>
  <li><b>Helpline / WhatsApp:</b> 9971095964</li>
  <li><b>Email:</b> <a href="mailto:balbharticoaching.center@gmail.com">balbharticoaching.center@gmail.com</a></li>
  <li><b>Website:</b> <a href="https://balbharticoachingcenter.onrender.com/">https://balbharticoachingcenter.onrender.com/</a></li>
</ul>`
    }));
});

app.get(['/terms', '/terms-and-conditions', '/terms.html'], (req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(renderPublicDocPage({
        title: 'Terms & Conditions',
        subtitle: 'BBCC SKILL HUB उपयोग की शर्तें व नियम',
        canonicalPath: '/terms',
        bodyHtml: `
<h2>1. प्लेटफॉर्म का उपयोग</h2>
<p>BBCC SKILL HUB वेबसाइट और ऐप का उपयोग केवल शैक्षणिक उद्देश्यों (पढ़ाई, नोट्स, टेस्ट, लाइव क्लास और कोचिंग प्रबंधन) के लिए किया जाएगा। किसी भी प्रकार की अनधिकृत कॉपी, स्क्रैपिंग या दुरुपयोग वर्जित है।</p>
<h2>2. अकाउंट और सुरक्षा</h2>
<ul>
  <li>छात्रों और स्टाफ़ को अपनी सही जानकारी (नाम, मोबाइल नंबर, ईमेल आदि) दर्ज करनी होगी।</li>
  <li>अपना पासवर्ड व OTP किसी के साथ साझा न करें।</li>
  <li>नियमों का उल्लंघन करने पर Admin/Director द्वारा अकाउंट निलंबित या बंद किया जा सकता है।</li>
</ul>
<h2>3. डिजिटल सामग्री, PDF व कॉपीराइट</h2>
<p>E-Library और Series में उपलब्ध सभी नोट्स, PDF, MCQ प्रश्न और वीडियो केवल पंजीकृत छात्रों के व्यक्तिगत अध्ययन के लिए हैं। इन्हें बिना अनुमति बाहर वितरित करना, बेचना या स्क्रीनशॉट/री-अपलोड करना मना है।</p>
<h2>4. भुगतान, BBCC Coins और रिफ़ंड</h2>
<ul>
  <li>E-Book, Series और ऑफ़लाइन बकाया फीस का ऑनलाइन भुगतान Razorpay गेटवे के माध्यम से सुरक्षित रूप से किया जाता है।</li>
  <li>डिजिटल सामग्री एक बार अनलॉक हो जाने पर सामान्यतः रिफ़ंड नहीं होती; तकनीकी त्रुटि होने पर 9971095964 पर संपर्क करें।</li>
  <li>BBCC Coins (10 Coins = ₹1) केवल BBCC ऐप के अंदर E-Book/Series अनलॉक करने के लिए मान्य हैं, इन्हें नकद में नहीं बदला जा सकता।</li>
</ul>
<h2>5. नौकरी व परीक्षा सूचनाएँ</h2>
<p>Sarkari Jobs टैब पर दिखने वाली जानकारी छात्रों की सुविधा के लिए होती है; आवेदन से पहले संबंधित विभाग की आधिकारिक वेबसाइट से सभी तिथियाँ व नियम अवश्य सत्यापित करें।</p>`
    }));
});

app.get(['/privacy-policy', '/privacy', '/privacy-policy.html'], (req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(renderPublicDocPage({
        title: 'Privacy Policy',
        subtitle: 'BBCC SKILL HUB (com.bbcc.skillhub) — Privacy Policy & Data Safety',
        canonicalPath: '/privacy-policy',
        bodyHtml: `
<p><b>Effective Date:</b> December 2026 &bull; <b>App Package:</b> <code>com.bbcc.skillhub</code> &bull; <b>Operator:</b> Bal Bharti Coaching Centre (BBCC), Chakdah Chowk, D.N.Y. College Road, Madhubani, Bihar, India.</p>

<h2>1. Information We Collect (हम कौन-सी जानकारी एकत्र करते हैं)</h2>
<ul>
  <li><b>Account &amp; Profile Information:</b> Student/Staff Name, Father's Name, Roll Number, Course/Class, Session Year, Mobile Number, Email Address, Residential Address, and optional Profile Photo.</li>
  <li><b>Academic &amp; Transaction Records:</b> Unlocked E-Books/Series, CBT MCQ Test scores, BBCC Coins balance, and payment receipt/order IDs processed securely via Razorpay. We never store raw debit/credit card numbers or UPI PINs.</li>
  <li><b>Device &amp; Notification Tokens:</b> Firebase Cloud Messaging (FCM) push tokens so we can deliver class alerts, fee reminders, exam notices, and app updates even when the app is closed.</li>
</ul>

<h2>2. How We Use Information (जानकारी का उपयोग)</h2>
<ul>
  <li>To provide student/teacher/admin dashboard access, E-Library PDFs, Live Classes, CBT Tests, and fee/attendance management.</li>
  <li>To send important academic notices, WhatsApp OTP login verification, and FCM push notifications.</li>
  <li><b>No Data Selling:</b> We do <b>not</b> sell, rent, or trade user personal data or phone numbers to any third-party advertisers or data brokers.</li>
</ul>

<h2>3. App Permissions (ऐप परमिशन)</h2>
<ul>
  <li><code>INTERNET</code> &amp; <code>ACCESS_NETWORK_STATE</code>: Required to sync live classes, E-Library notes, notices, and student records with <code>https://balbharticoachingcenter.onrender.com/</code>.</li>
  <li><code>POST_NOTIFICATIONS</code>: Optional runtime permission (Android 13+) used only to display class, exam, and institute alerts.</li>
  <li><code>CAMERA</code> &amp; <code>RECORD_AUDIO</code>: Optional runtime permissions used only when a user joins a live class, voice/video session, CBT exam proctoring photo, or uploads a profile/document photo.</li>
  <li><code>ACCESS_COARSE_LOCATION</code> / <code>ACCESS_FINE_LOCATION</code>: Optional runtime permission used only if the user chooses to share location in chat or check local weather.</li>
</ul>

<h2>4. Data Security &amp; Retention (डेटा सुरक्षा)</h2>
<p>All traffic is encrypted over HTTPS (TLS). Passwords are hashed using bcrypt and sessions use signed JWT tokens. Support chat history (BHARTI) is automatically purged after 24 hours.</p>

<h2>5. Children's Privacy (छात्रों की गोपनीयता)</h2>
<p>BBCC Skill Hub is an educational portal for coaching students and parents. Student accounts are managed by the institute administration and guardians.</p>

<h2>6. Account &amp; Data Deletion Request (डेटा हटाने का अनुरोध)</h2>
<p>Users or parents can request profile updates or complete account/data deletion at any time by contacting our Grievance &amp; Support Officer:</p>
<ul>
  <li><b>Email:</b> <a href="mailto:balbharticoaching.center@gmail.com">balbharticoaching.center@gmail.com</a></li>
  <li><b>Phone / WhatsApp Helpline:</b> 9971095964</li>
</ul>`
    }));
});

app.use(express.static(path.join(__dirname, 'public'), {
    extensions: ['html'],
    setHeaders: (res, p) => { if (/\.(html|js|css|json)$/.test(p)) res.setHeader('Cache-Control', 'no-cache'); else res.setHeader('Cache-Control', 'public, max-age=86400'); }
}));

app.get('/app', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));
app.get('*', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

(async () => {
    await initDb();
    const u = process.env.ADMIN_USERNAME, p = process.env.ADMIN_PASSWORD;
    if (u && p && !(await db.all('users')).some((x) => x.role === 'admin')) {
        await db.insert('users', { id: uid(), role: 'admin', name: 'Admin', username: u.toLowerCase(), email: ADMIN_ALERT_EMAIL, passHash: await hash(p), status: 'active', unlockedLibrary: [], unlockedSeries: [], createdAt: new Date().toISOString() });
        console.log('[setup] Admin created from ADMIN_USERNAME / ADMIN_PASSWORD + ADMIN_EMAIL');
    }
    setInterval(purgeExpiredChats, 10 * 60 * 1000);
    setInterval(runOpenWaAutomationTick, 45 * 1000); // 24/7 Background Due-Fee & Bulk WhatsApp Scheduler (IST)
    openwa.setAuthBackupAdapter({
        save: async (files) => {
            await db.update('settings', 'openwa_auth_backup', { id: 'openwa_auth_backup', files, updatedAt: new Date().toISOString() }).catch(() => { });
        },
        load: async () => {
            const rec = await db.get('settings', 'openwa_auth_backup').catch(() => null);
            return (rec && rec.files) ? rec.files : null;
        },
        clear: async () => {
            await db.remove('settings', 'openwa_auth_backup').catch(() => { });
        }
    });
    const hasWaCreds = await openwa.restoreAuthFromBackupIfNeeded().catch(() => false);
    if (hasWaCreds || fs.existsSync(path.join(__dirname, 'data', 'wa_auth', 'creds.json'))) {
        setTimeout(() => { openwa.startBuiltInWaSession().catch(() => { }); }, 4000);
    }
    // One-time BBCC welcome gift: grant +20 BBCC Coins to all existing students
    try {
        const allUsers = await db.all('users');
        for (const stu of allUsers) {
            if (normalizeRole(stu.role) === 'student' && !stu.bbccGift20Given) {
                const nextCoins = Math.max(0, Math.round(Number(stu.bbccCoins) || 0)) + 20;
                await db.update('users', stu.id, { bbccCoins: nextCoins, bbccGift20Given: true });
            }
        }
    } catch (e) { }
    // One-time seed for 24 BSEB Class 10th (Matric) 2026-2027 students
    try {
        const seeded = await db.get('settings', 'seed_batch_2026_2027_v1').catch(() => null);
        if (!seeded) {
            const seedRows = [
                { name: 'Shankar', fatherName: '-', phone: '8298210461', admissionDate: '2025-03-01', offlineDueFee: 4400, offlineDueNote: 'december', specialNotice: '' },
                { name: 'Ranjana Kumari', fatherName: 'Mahavir Das', phone: '', admissionDate: '2025-05-09', offlineDueFee: 1400, offlineDueNote: 'december', specialNotice: '' },
                { name: 'Harishankar Kumar', fatherName: 'Shri Umesh Das', phone: '', admissionDate: '2025-07-11', offlineDueFee: 5000, offlineDueNote: 'december', specialNotice: '' },
                { name: 'Arvind Kumar', fatherName: '-', phone: '7482039258', admissionDate: '2025-08-05', offlineDueFee: 1200, offlineDueNote: 'december', specialNotice: '' },
                { name: 'Ranjana Kumari', fatherName: '-', phone: '', admissionDate: '2024-07-02', offlineDueFee: 0, offlineDueNote: 'december', specialNotice: '' },
                { name: 'Navin Kumar', fatherName: '-', phone: '', admissionDate: '2024-06-22', offlineDueFee: 1200, offlineDueNote: 'december', specialNotice: '' },
                { name: 'Priyanshu Kumar', fatherName: '-', phone: '', admissionDate: '2025-04-01', offlineDueFee: 500, offlineDueNote: 'december', specialNotice: '' },
                { name: 'Khushbu Kumari', fatherName: '-', phone: '', admissionDate: '2025-09-04', offlineDueFee: 2200, offlineDueNote: 'december', specialNotice: '' },
                { name: 'Deepak Kumar', fatherName: '-', phone: '', admissionDate: '2025-10-09', offlineDueFee: 1200, offlineDueNote: 'december', specialNotice: '' },
                { name: 'Gayatri Kumari', fatherName: '-', phone: '', admissionDate: '2025-12-02', offlineDueFee: 1500, offlineDueNote: 'december', specialNotice: '' },
                { name: 'Nitish Kumar', fatherName: '-', phone: '', admissionDate: '2025-12-25', offlineDueFee: 2800, offlineDueNote: 'december', specialNotice: '' },
                { name: 'Kaiser Ali', fatherName: 'Imtiyaz', phone: '', admissionDate: '2026-03-01', offlineDueFee: 7000, offlineDueNote: 'december', specialNotice: '' },
                { name: 'Shivam Kumar Singh (OTP)', fatherName: 'Dinesh Kumar Mahto', phone: '', admissionDate: '2026-03-08', offlineDueFee: 0, offlineDueNote: 'december', specialNotice: '' },
                { name: 'Lalan Kumar Yadav', fatherName: 'Shivji Yadav', phone: '', admissionDate: '2026-03-27', offlineDueFee: 1500, offlineDueNote: 'december', specialNotice: 'december' },
                { name: 'Vikas Kumar Yadav', fatherName: 'Khushilal Yadav', phone: '7482076240', admissionDate: '2026-04-01', offlineDueFee: 2100, offlineDueNote: 'december', specialNotice: 'december' },
                { name: 'Krishna Yadav', fatherName: 'Baidyanath Yadav', phone: '', admissionDate: '2026-04-01', offlineDueFee: 600, offlineDueNote: 'december', specialNotice: 'december' },
                { name: 'Prabhash Kumar Yadav', fatherName: 'Radheshyam Yadav', phone: '', admissionDate: '2026-04-07', offlineDueFee: 1400, offlineDueNote: 'december', specialNotice: 'december' },
                { name: 'Badal Kumar', fatherName: 'Shiv Kumar Chaudhary', phone: '', admissionDate: '2026-04-17', offlineDueFee: 0, offlineDueNote: 'december', specialNotice: 'december' },
                { name: 'Shivam Kumar', fatherName: 'Sanjay Kumar Singh', phone: '', admissionDate: '2026-04-20', offlineDueFee: 2200, offlineDueNote: 'december', specialNotice: 'december' },
                { name: 'Suraj Kumar', fatherName: 'Lakshman Das', phone: '', admissionDate: '2026-05-04', offlineDueFee: 1000, offlineDueNote: 'november', specialNotice: 'november' },
                { name: 'Sawan Kumar', fatherName: 'Santosh Ram', phone: '', admissionDate: '2026-06-22', offlineDueFee: 0, offlineDueNote: 'december', specialNotice: 'december' },
                { name: 'Anisha Kumari', fatherName: 'Ramesh Chaudhary', phone: '', admissionDate: '2026-06-25', offlineDueFee: 600, offlineDueNote: 'december', specialNotice: 'december' },
                { name: 'Kajal Kumari', fatherName: 'Brahmadev Mukhiya', phone: '', admissionDate: '2026-07-16', offlineDueFee: 3500, offlineDueNote: 'december', specialNotice: 'december' },
                { name: 'Shivam Kumar Gupta', fatherName: 'Satendra Prasad Gupta', phone: '', admissionDate: '2026-09-11', offlineDueFee: 700, offlineDueNote: 'december', specialNotice: 'december' }
            ];
            const existingAll = await db.all('users');
            for (const row of seedRows) {
                const dup = existingAll.find((x) =>
                    x.role === 'student'
                    && String(x.name || '').trim().toLowerCase() === row.name.trim().toLowerCase()
                    && ((row.phone && digits(x.phone) === row.phone) || String(x.fatherName || '').trim().toLowerCase() === row.fatherName.trim().toLowerCase())
                );
                if (dup) continue;
                const { seq, roll } = await nextRoll();
                const refCode = await makeUniqueReferralCode();
                const pw = row.phone ? row.phone.slice(-6) : 'bbcc123';
                const doc = {
                    id: uid(), role: 'student', seq, roll,
                    name: row.name, fatherName: row.fatherName, phone: row.phone, email: '',
                    course: 'BSEB Class 10th (Matric)', sessionYear: '2026-2027',
                    address: '', admissionDate: row.admissionDate,
                    passHash: await hash(pw), plainPassword: pw,
                    status: 'active', unlockedLibrary: [], unlockedSeries: [],
                    offlineDueFee: row.offlineDueFee, offlineDueNote: row.offlineDueNote, specialNotice: row.specialNotice,
                    bbccCoins: 20, bbccGift20Given: true, referralCode: refCode, referredBy: '',
                    createdAt: new Date().toISOString()
                };
                await db.insert('users', doc);
            }
            await db.insert('settings', { id: 'seed_batch_2026_2027_v1', seededAt: new Date().toISOString() });
            console.log('[seed] 24 students (2026-2027 BSEB Class 10th) seeded.');
        }
    } catch (e) { console.error('[seed] error:', e.message); }
    app.listen(PORT, () => {
        console.log('BBCC Hub running on port ' + PORT);
        const selfUrl = (process.env.RENDER_EXTERNAL_URL || process.env.PUBLIC_URL || '').trim().replace(/\/$/, '');
        if (selfUrl && /^https?:\/\//i.test(selfUrl)) {
            setInterval(() => {
                fetch(`${selfUrl}/api/health`).catch(() => { });
            }, 9 * 60 * 1000);
            console.log('[keep-alive] Auto-ping enabled every 9m for ' + selfUrl);
        }
    });
})().catch((e) => { console.error('Startup failed:', e.message); process.exit(1); });
