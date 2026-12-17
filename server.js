/**
 * BBCC SKILL HUB — Coaching Management System (lean edition)
 * Roles: admin (full control), teacher & developer (view students, add library), student (register, library)
 * Storage: MongoDB when MONGO_URI is set, otherwise a local JSON file (data/db.json).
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

const PORT = process.env.PORT || 5000;
let JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
    JWT_SECRET = crypto.randomBytes(32).toString('hex');
    console.warn('[warn] JWT_SECRET not set — logins will reset on every restart. Set it in your host settings.');
}
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || process.env.GOOGLE_OAUTH_CLIENT_ID || '';

// ---------------------------------------------------------------- storage
const FILE = path.join(__dirname, 'data', 'db.json');
const COLS = ['users', 'library', 'files'];
let mem = { users: [], library: [], files: [] };
let mongo = null;
let saveTimer = null;

async function initDb() {
    const uri = process.env.MONGO_URI || process.env.MONGODB_URI;
    if (uri) {
        const mongoose = require('mongoose');
        await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 });
        mongo = mongoose.connection.db;
        console.log('[db] MongoDB connected');
        return;
    }
    try { mem = Object.assign(mem, JSON.parse(fs.readFileSync(FILE, 'utf8'))); } catch (e) { /* first run */ }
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
    async all(n) { return mongo ? col(n).find({}, NOID).toArray() : mem[n].slice(); },
    async findOne(n, q) {
        if (mongo) return col(n).findOne(q, NOID);
        return mem[n].find((d) => Object.keys(q).every((k) => d[k] === q[k])) || null;
    },
    get(n, id) { return this.findOne(n, { id }); },
    async insert(n, doc) {
        if (mongo) await col(n).insertOne(Object.assign({}, doc));
        else { mem[n].push(doc); persist(); }
        return doc;
    },
    async update(n, id, patch) {
        if (mongo) await col(n).updateOne({ id }, { $set: patch });
        else { const d = mem[n].find((x) => x.id === id); if (d) Object.assign(d, patch); persist(); }
    },
    async remove(n, id) {
        if (mongo) await col(n).deleteOne({ id });
        else { mem[n] = mem[n].filter((x) => x.id !== id); persist(); }
    }
};

// ---------------------------------------------------------------- helpers
const str = (v, m = 200) => (typeof v === 'string' ? v.trim().slice(0, m) : '');
const digits = (v) => String(v || '').replace(/\D/g, '').slice(-10);
const uid = () => crypto.randomBytes(8).toString('hex');
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch((e) => {
    console.error(e);
    res.status(500).json({ message: 'Server error, please try again' });
});
const bad = (res, message, code = 400) => res.status(code).json({ message });
const pub = (u) => ({
    id: u.id, role: u.role, name: u.name, username: u.username || '', roll: u.roll || '',
    fatherName: u.fatherName || '', phone: u.phone || '', email: u.email || '',
    course: u.course || '', address: u.address || '', status: u.status || 'active', createdAt: u.createdAt
});
const sign = (u) => jwt.sign({ id: u.id }, JWT_SECRET, { expiresIn: '60d' });
const hash = (pw) => bcrypt.hash(pw, 10);

const auth = (...roles) => async (req, res, next) => {
    try {
        const h = req.headers.authorization || '';
        const d = jwt.verify(h.startsWith('Bearer ') ? h.slice(7) : '', JWT_SECRET);
        const u = await db.get('users', d.id);
        if (!u || u.status === 'inactive') throw new Error('x');
        if (roles.length && !roles.includes(u.role)) return bad(res, 'आपको इसकी अनुमति नहीं है', 403);
        req.user = u;
        next();
    } catch (e) { bad(res, 'Session expired, please login again', 401); }
};

async function nextRoll() {
    const nums = (await db.all('users')).filter((u) => u.role === 'student').map((u) => u.seq || 0);
    const seq = (nums.length ? Math.max(...nums) : 0) + 1;
    return { seq, roll: 'BBCC' + String(seq).padStart(4, '0') };
}
async function phoneTaken(phone, exceptId) {
    if (!phone) return false;
    const u = await db.findOne('users', { phone });
    return !!(u && u.id !== exceptId);
}
async function buildStudent(b, existing) {
    const out = {
        name: str(b.name, 80), fatherName: str(b.fatherName, 80), phone: digits(b.phone),
        email: str(b.email, 120).toLowerCase(), course: str(b.course, 80), address: str(b.address, 250)
    };
    if (out.name.length < 2) return { error: 'नाम लिखें' };
    if (!/^\d{10}$/.test(out.phone)) return { error: '10 अंकों का सही मोबाइल नंबर लिखें' };
    if (out.email && !/^\S+@\S+\.\S+$/.test(out.email)) return { error: 'सही Email लिखें' };
    if (await phoneTaken(out.phone, existing && existing.id)) return { error: 'यह मोबाइल नंबर पहले से रजिस्टर है' };
    if (out.email) {
        const e = await db.findOne('users', { email: out.email });
        if (e && (!existing || e.id !== existing.id)) return { error: 'यह Email पहले से रजिस्टर है' };
    }
    return { data: out };
}

// ---------------------------------------------------------------- app
const app = express();
app.set('trust proxy', 1);
app.use(helmet({ contentSecurityPolicy: false, crossOriginOpenerPolicy: false, crossOriginResourcePolicy: false }));
app.use(express.json({ limit: '11mb' }));
const authLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 40, standardHeaders: true, legacyHeaders: false, message: { message: 'बहुत ज़्यादा कोशिशें, कुछ देर बाद प्रयास करें' } });
app.use('/api', rateLimit({ windowMs: 60 * 1000, limit: 300, standardHeaders: true, legacyHeaders: false }));

app.get('/api/config', wrap(async (req, res) => {
    const users = await db.all('users');
    const admins = users.some((u) => u.role === 'admin');
    const library = await db.all('library');
    res.json({
        googleClientId: GOOGLE_CLIENT_ID,
        needSetup: !admins,
        stats: {
            students: users.filter((u) => u.role === 'student').length,
            teachers: users.filter((u) => u.role === 'teacher').length,
            developers: users.filter((u) => u.role === 'developer').length,
            library: library.length
        }
    });
}));

// First admin (works only while no admin exists)
app.post('/api/setup', authLimit, wrap(async (req, res) => {
    if ((await db.all('users')).some((u) => u.role === 'admin')) return bad(res, 'Admin पहले से बना है', 403);
    const name = str(req.body.name, 80), username = str(req.body.username, 40).toLowerCase(), pw = String(req.body.password || '');
    if (name.length < 2 || !/^[a-z0-9_.]{3,40}$/.test(username)) return bad(res, 'नाम और username (अंग्रेज़ी अक्षर/अंक, कम से कम 3) लिखें');
    if (pw.length < 6) return bad(res, 'पासवर्ड कम से कम 6 अक्षर का रखें');
    const u = { id: uid(), role: 'admin', name, username, passHash: await hash(pw), status: 'active', createdAt: new Date().toISOString() };
    await db.insert('users', u);
    res.json({ token: sign(u), user: pub(u) });
}));

app.post('/api/register', authLimit, wrap(async (req, res) => {
    const pw = String(req.body.password || '');
    if (pw.length < 6) return bad(res, 'पासवर्ड कम से कम 6 अक्षर का रखें');
    const r = await buildStudent(req.body);
    if (r.error) return bad(res, r.error);
    const { seq, roll } = await nextRoll();
    const u = Object.assign({ id: uid(), role: 'student', seq, roll, passHash: await hash(pw), status: 'active', createdAt: new Date().toISOString() }, r.data);
    await db.insert('users', u);
    res.json({ token: sign(u), user: pub(u) });
}));

app.post('/api/login', authLimit, wrap(async (req, res) => {
    const id = str(req.body.id, 120).toLowerCase(), pw = String(req.body.password || '');
    let u = await db.findOne('users', { username: id }) || await db.findOne('users', { email: id });
    if (!u && /^[\d\s+\-]{10,16}$/.test(id)) u = await db.findOne('users', { phone: digits(id) });
    if (!u || !u.passHash || !(await bcrypt.compare(pw, u.passHash))) return bad(res, 'ID या पासवर्ड गलत है', 401);
    if (u.status === 'inactive') return bad(res, 'आपका अकाउंट बंद है, Admin से संपर्क करें', 403);
    res.json({ token: sign(u), user: pub(u) });
}));

// One-tap Google login: existing users sign in; new people become students.
app.post('/api/google', authLimit, wrap(async (req, res) => {
    if (!GOOGLE_CLIENT_ID) return bad(res, 'Google login चालू नहीं है', 400);
    const cred = str(req.body.credential, 4000);
    const r = await fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(cred));
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.aud !== GOOGLE_CLIENT_ID || String(j.email_verified) !== 'true' || !j.email) return bad(res, 'Google login सफल नहीं हुआ', 401);
    const email = String(j.email).toLowerCase();
    let u = await db.findOne('users', { email });
    if (u && u.status === 'inactive') return bad(res, 'आपका अकाउंट बंद है, Admin से संपर्क करें', 403);
    if (!u) {
        const { seq, roll } = await nextRoll();
        u = { id: uid(), role: 'student', seq, roll, name: str(j.name || email.split('@')[0], 80), email, phone: '', fatherName: '', course: '', address: '', passHash: '', status: 'active', createdAt: new Date().toISOString() };
        await db.insert('users', u);
    }
    res.json({ token: sign(u), user: pub(u) });
}));

app.get('/api/me', auth(), (req, res) => res.json({ user: pub(req.user) }));

app.put('/api/me', auth(), wrap(async (req, res) => {
    const u = req.user;
    if (u.role !== 'student') {
        const name = str(req.body.name, 80);
        if (name.length < 2) return bad(res, 'नाम लिखें');
        await db.update('users', u.id, { name });
    } else {
        const r = await buildStudent(Object.assign({ email: u.email }, req.body, { email: u.email }), u);
        if (r.error) return bad(res, r.error);
        delete r.data.email;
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

// ---- students (admin: full control; teacher/developer: read only)
app.get('/api/students', auth('admin', 'teacher', 'developer'), wrap(async (req, res) => {
    const list = (await db.all('users')).filter((u) => u.role === 'student').sort((a, b) => (b.seq || 0) - (a.seq || 0));
    res.json({ students: list.map(pub) });
}));

app.post('/api/students', auth('admin'), wrap(async (req, res) => {
    const pw = String(req.body.password || '');
    if (pw.length < 6) return bad(res, 'पासवर्ड कम से कम 6 अक्षर का रखें');
    const r = await buildStudent(req.body);
    if (r.error) return bad(res, r.error);
    const { seq, roll } = await nextRoll();
    const u = Object.assign({ id: uid(), role: 'student', seq, roll, passHash: await hash(pw), status: 'active', createdAt: new Date().toISOString() }, r.data);
    await db.insert('users', u);
    res.json({ student: pub(u) });
}));

app.put('/api/students/:id', auth('admin'), wrap(async (req, res) => {
    const u = await db.get('users', req.params.id);
    if (!u || u.role !== 'student') return bad(res, 'Student नहीं मिला', 404);
    const r = await buildStudent(req.body, u);
    if (r.error) return bad(res, r.error);
    const patch = Object.assign(r.data, { status: req.body.status === 'inactive' ? 'inactive' : 'active' });
    const pw = String(req.body.password || '');
    if (pw) { if (pw.length < 6) return bad(res, 'पासवर्ड कम से कम 6 अक्षर का रखें'); patch.passHash = await hash(pw); }
    await db.update('users', u.id, patch);
    res.json({ student: pub(await db.get('users', u.id)) });
}));

app.delete('/api/students/:id', auth('admin'), wrap(async (req, res) => {
    const u = await db.get('users', req.params.id);
    if (!u || u.role !== 'student') return bad(res, 'Student नहीं मिला', 404);
    await db.remove('users', u.id);
    res.json({ ok: true });
}));

// ---- staff (teachers & developers) — admin only
app.get('/api/staff', auth('admin'), wrap(async (req, res) => {
    res.json({ staff: (await db.all('users')).filter((u) => u.role === 'teacher' || u.role === 'developer').map(pub) });
}));

app.post('/api/staff', auth('admin'), wrap(async (req, res) => {
    const role = req.body.role === 'developer' ? 'developer' : 'teacher';
    const name = str(req.body.name, 80), username = str(req.body.username, 40).toLowerCase(), pw = String(req.body.password || '');
    if (name.length < 2 || !/^[a-z0-9_.]{3,40}$/.test(username)) return bad(res, 'नाम और username (अंग्रेज़ी अक्षर/अंक, कम से कम 3) लिखें');
    if (pw.length < 6) return bad(res, 'पासवर्ड कम से कम 6 अक्षर का रखें');
    if (await db.findOne('users', { username })) return bad(res, 'यह username पहले से है');
    const u = { id: uid(), role, name, username, passHash: await hash(pw), status: 'active', createdAt: new Date().toISOString() };
    await db.insert('users', u);
    res.json({ staff: pub(u) });
}));

app.put('/api/staff/:id', auth('admin'), wrap(async (req, res) => {
    const u = await db.get('users', req.params.id);
    if (!u || (u.role !== 'teacher' && u.role !== 'developer')) return bad(res, 'Staff नहीं मिला', 404);
    const patch = { status: req.body.status === 'inactive' ? 'inactive' : 'active' };
    const name = str(req.body.name, 80);
    if (name.length >= 2) patch.name = name;
    const pw = String(req.body.password || '');
    if (pw) { if (pw.length < 6) return bad(res, 'पासवर्ड कम से कम 6 अक्षर का रखें'); patch.passHash = await hash(pw); }
    await db.update('users', u.id, patch);
    res.json({ staff: pub(await db.get('users', u.id)) });
}));

app.delete('/api/staff/:id', auth('admin'), wrap(async (req, res) => {
    const u = await db.get('users', req.params.id);
    if (!u || (u.role !== 'teacher' && u.role !== 'developer')) return bad(res, 'Staff नहीं मिला', 404);
    await db.remove('users', u.id);
    res.json({ ok: true });
}));

app.get('/api/stats', auth('admin', 'teacher', 'developer'), wrap(async (req, res) => {
    const users = await db.all('users');
    const n = (r) => users.filter((u) => u.role === r).length;
    res.json({ students: n('student'), teachers: n('teacher'), developers: n('developer'), library: (await db.all('library')).length });
}));

// ---- library: everyone logged in can read and add; admin can delete anything, others only their own
const MIME_OK = {
    'application/pdf': 1, 'image/png': 1, 'image/jpeg': 1, 'image/webp': 1, 'text/plain': 1,
    'application/msword': 1, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 1,
    'application/vnd.ms-powerpoint': 1, 'application/vnd.openxmlformats-officedocument.presentationml.presentation': 1,
    'application/vnd.ms-excel': 1, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 1
};
const MAX_FILE = 7 * 1024 * 1024;

app.get('/api/library', auth(), wrap(async (req, res) => {
    const items = (await db.all('library')).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    res.json({ items });
}));

app.post('/api/library', auth(), wrap(async (req, res) => {
    const title = str(req.body.title, 120), subject = str(req.body.subject, 60);
    if (title.length < 2) return bad(res, 'टाइटल लिखें');
    const item = {
        id: uid(), title, subject, byId: req.user.id, byName: req.user.name, byRole: req.user.role,
        createdAt: new Date().toISOString()
    };
    const f = req.body.file;
    if (f && f.data) {
        const mime = str(f.mime, 100);
        if (!MIME_OK[mime]) return bad(res, 'यह फ़ाइल प्रकार अनुमत नहीं है (PDF, फोटो, Word, PPT, Excel, Text)');
        const buf = Buffer.from(String(f.data), 'base64');
        if (!buf.length || buf.length > MAX_FILE) return bad(res, 'फ़ाइल 7 MB से छोटी होनी चाहिए');
        const fid = uid();
        await db.insert('files', { id: fid, name: str(f.name, 120) || 'file', mime, size: buf.length, data: buf.toString('base64') });
        Object.assign(item, { kind: 'file', fileId: fid, fileName: str(f.name, 120) || 'file', mime, size: buf.length });
    } else {
        const link = str(req.body.link, 500);
        if (!/^https?:\/\/\S+$/i.test(link)) return bad(res, 'सही लिंक (https://...) डालें या फ़ाइल चुनें');
        Object.assign(item, { kind: 'link', url: link });
    }
    await db.insert('library', item);
    res.json({ item });
}));

app.delete('/api/library/:id', auth(), wrap(async (req, res) => {
    const it = await db.get('library', req.params.id);
    if (!it) return bad(res, 'आइटम नहीं मिला', 404);
    if (req.user.role !== 'admin' && it.byId !== req.user.id) return bad(res, 'आप सिर्फ अपना डाला हुआ हटा सकते हैं', 403);
    if (it.fileId) await db.remove('files', it.fileId);
    await db.remove('library', it.id);
    res.json({ ok: true });
}));

// Short-lived signed link so the browser can open/download a file without exposing the login token
app.get('/api/files/:id/link', auth(), (req, res) => {
    const k = jwt.sign({ f: req.params.id }, JWT_SECRET, { expiresIn: '2m' });
    res.json({ url: `/api/files/${req.params.id}?k=${k}` });
});
app.get('/api/files/:id', wrap(async (req, res) => {
    try { if (jwt.verify(String(req.query.k || ''), JWT_SECRET).f !== req.params.id) throw new Error('x'); }
    catch (e) { return bad(res, 'Link expired', 401); }
    const f = await db.get('files', req.params.id);
    if (!f) return bad(res, 'File नहीं मिली', 404);
    const inline = f.mime === 'application/pdf' || f.mime.startsWith('image/');
    res.setHeader('Content-Type', f.mime);
    res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.name)}`);
    res.send(Buffer.from(f.data, 'base64'));
}));

app.use('/api', (req, res) => bad(res, 'Not found', 404));

// ---------------------------------------------------------------- static site (installable web app)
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
        await db.insert('users', { id: uid(), role: 'admin', name: 'Admin', username: u.toLowerCase(), passHash: await hash(p), status: 'active', createdAt: new Date().toISOString() });
        console.log('[setup] Admin created from ADMIN_USERNAME / ADMIN_PASSWORD');
    }
    app.listen(PORT, () => console.log('BBCC Hub running on port ' + PORT));
})().catch((e) => { console.error('Startup failed:', e.message); process.exit(1); });
