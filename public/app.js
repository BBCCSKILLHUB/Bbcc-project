(() => {
'use strict';
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const S = { token: null, user: null, cfg: {} };
try { S.token = localStorage.getItem('bbcc_t'); } catch (e) {}
const ROLE = { admin: 'Admin', developer: 'Developer', teacher: 'Teacher', student: 'Student' };
const T = [['dash', '🏠', 'Home'], ['students', '🎓', 'Students'], ['library', '📚', 'Library'], ['staff', '👥', 'Staff'], ['profile', '👤', 'Profile']];
const NAV = {
  admin: ['dash', 'students', 'library', 'staff', 'profile'],
  teacher: ['dash', 'students', 'library', 'profile'],
  developer: ['dash', 'students', 'library', 'profile'],
  student: ['dash', 'library', 'profile']
};
const app = $('#app');
let gsiReady = false;

// ------------------------------------------------------------ helpers
async function api(path, o = {}) {
  const h = { 'Content-Type': 'application/json' };
  if (S.token) h.Authorization = 'Bearer ' + S.token;
  let r;
  try { r = await fetch('/api' + path, { method: o.method || 'GET', headers: h, body: o.body ? JSON.stringify(o.body) : undefined }); }
  catch (e) { const er = new Error('इंटरनेट कनेक्शन जांचें'); er.status = 0; throw er; }
  let j = {};
  try { j = await r.json(); } catch (e) {}
  if (!r.ok) {
    if (r.status === 401 && S.user) logout(true);
    const er = new Error(j.message || 'कुछ गड़बड़ हुई'); er.status = r.status; throw er;
  }
  return j;
}
let tt;
function toast(msg, type = '') {
  const t = $('#toast'); t.textContent = msg; t.className = 'show ' + type;
  clearTimeout(tt); tt = setTimeout(() => (t.className = ''), 2800);
  if (type === 'err' && navigator.vibrate) navigator.vibrate(60);
}
const fmt = (d) => { try { return new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }); } catch (e) { return ''; } };
const init = (n) => esc((n || '?').trim().charAt(0).toUpperCase());

function sheet(html) {
  const ov = document.createElement('div');
  ov.className = 'ov';
  ov.innerHTML = `<div class="sheet"><div class="grab"></div>${html}</div>`;
  document.body.appendChild(ov);
  ov.close = () => { ov.classList.add('closing'); ov.firstChild.classList.add('closing'); setTimeout(() => ov.remove(), 220); };
  ov.addEventListener('click', (e) => { if (e.target === ov) ov.close(); });
  return ov;
}
function onForm(ov, fn) {
  const f = $('form', ov); if (!f) return;
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const b = $('.btn', f); if (b) b.disabled = true;
    try { await fn(Object.fromEntries(new FormData(f)), f); }
    catch (er) { toast(er.message, 'err'); }
    finally { if (b) b.disabled = false; }
  });
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('.btn'); if (!b) return;
  const r = document.createElement('span'), d = Math.max(b.clientWidth, b.clientHeight), p = b.getBoundingClientRect();
  r.className = 'rip'; r.style.cssText = `width:${d}px;height:${d}px;left:${e.clientX - p.left - d / 2}px;top:${e.clientY - p.top - d / 2}px`;
  b.appendChild(r); setTimeout(() => r.remove(), 600);
  if (navigator.vibrate) navigator.vibrate(8);
});
function countUp(el, to) {
  const t0 = performance.now(), dur = 800;
  (function f(t) { const k = Math.min(1, (t - t0) / dur); el.textContent = Math.round(to * (1 - Math.pow(1 - k, 3))); if (k < 1) requestAnimationFrame(f); })(t0);
}
const fld = (n, l, v = '', t = 'text', ex = '') => `<label>${l}</label><input name="${n}" type="${t}" value="${esc(v)}" ${ex}>`;
function stuFields(s = {}, o = {}) {
  return fld('name', 'नाम *', s.name, 'text', 'required maxlength="80"') +
    fld('fatherName', 'पिता का नाम', s.fatherName, 'text', 'maxlength="80"') +
    fld('phone', 'मोबाइल नंबर *', s.phone, 'tel', 'required inputmode="numeric" maxlength="10" pattern="\\d{10}"') +
    (o.noEmail ? '' : fld('email', 'Email (वैकल्पिक)', s.email, 'email')) +
    fld('course', 'Course / Class', s.course, 'text', 'maxlength="80"') +
    `<label>पता</label><textarea name="address" rows="2" maxlength="250">${esc(s.address)}</textarea>` +
    (o.pw ? fld('password', o.pw === 'opt' ? 'नया पासवर्ड (सिर्फ बदलना हो तो)' : 'पासवर्ड * (कम से कम 6 अक्षर)', '', 'password', o.pw === 'opt' ? 'minlength="6"' : 'required minlength="6"') : '') +
    (o.status ? `<label>Status</label><select name="status"><option value="active" ${s.status !== 'inactive' ? 'selected' : ''}>Active</option><option value="inactive" ${s.status === 'inactive' ? 'selected' : ''}>Inactive (बंद)</option></select>` : '');
}
const kv = (pairs) => `<div class="kv">${pairs.filter((p) => p[1]).map((p) => `<span>${p[0]}</span><span>${esc(p[1])}</span>`).join('')}</div>`;

// ------------------------------------------------------------ auth flow
function loggedIn(r) {
  S.token = r.token; S.user = r.user;
  try { localStorage.setItem('bbcc_t', r.token); } catch (e) {}
  document.querySelectorAll('.ov').forEach((o) => o.remove());
  shell(); location.hash = '#/dash'; go();
  toast('स्वागत है, ' + r.user.name.split(' ')[0] + ' 👋', 'ok');
}
function logout(expired) {
  S.token = null; S.user = null;
  try { localStorage.removeItem('bbcc_t'); } catch (e) {}
  if (window.google && gsiReady) google.accounts.id.disableAutoSelect();
  location.hash = ''; home();
  if (expired) toast('Session खत्म हो गया, फिर से login करें', 'err');
}
function onGoogle(resp) {
  api('/google', { method: 'POST', body: { credential: resp.credential } }).then(loggedIn).catch((e) => toast(e.message, 'err'));
}
function loadGsi() {
  if (!S.cfg.googleClientId || window.__gsi) return;
  window.__gsi = 1;
  const s = document.createElement('script');
  s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
  s.onload = () => {
    google.accounts.id.initialize({ client_id: S.cfg.googleClientId, callback: onGoogle, cancel_on_tap_outside: false });
    gsiReady = true;
    if (!S.user) { google.accounts.id.prompt(); drawGbtn(); }
  };
  document.head.appendChild(s);
}
function drawGbtn() {
  const el = $('#gbtn');
  if (el && gsiReady) google.accounts.id.renderButton(el, { theme: 'filled_black', size: 'large', shape: 'pill', text: 'continue_with', width: Math.min(300, el.clientWidth || 300) });
}

function loginSheet() {
  const ov = sheet(`<h3>🔐 Login</h3><p class="mut">Student, Teacher, Developer या Admin</p>
    ${S.cfg.googleClientId ? '<div id="gbtn"></div><div class="divider">या</div>' : ''}
    <form><label>Mobile / Email / Username</label><input name="id" required autocomplete="username">
    <label>पासवर्ड</label><input name="password" type="password" required autocomplete="current-password">
    <button class="btn block">Login करें</button></form>
    <p class="mut" style="text-align:center;margin-bottom:0">नए Student? <a href="#" data-reg>Registration करें</a></p>`);
  onForm(ov, async (d) => loggedIn(await api('/login', { method: 'POST', body: { id: d.id, password: d.password } })));
  $('[data-reg]', ov).onclick = (e) => { e.preventDefault(); ov.remove(); registerSheet(); };
  setTimeout(drawGbtn, 50);
}
function registerSheet() {
  const ov = sheet(`<h3>🎓 Student Registration</h3><p class="mut">अपनी जानकारी भरें, आपका Roll No. अपने-आप बन जाएगा।</p><form>${stuFields({}, { pw: 'req' })}<button class="btn block">Register करें</button></form>
    <p class="mut" style="text-align:center;margin-bottom:0">पहले से रजिस्टर हैं? <a href="#" data-log>Login</a></p>`);
  onForm(ov, async (d) => loggedIn(await api('/register', { method: 'POST', body: d })));
  $('[data-log]', ov).onclick = (e) => { e.preventDefault(); ov.remove(); loginSheet(); };
}
function setupSheet() {
  const ov = sheet(`<h3>🛡️ पहला Admin बनाएं</h3><p class="mut">यह सिर्फ एक बार होगा। इसी से आप पूरा सिस्टम चलाएंगे।</p><form>
    ${fld('name', 'आपका नाम *', '', 'text', 'required')}${fld('username', 'Username * (अंग्रेज़ी में, जैसे admin)', '', 'text', 'required pattern="[A-Za-z0-9_.]{3,40}" autocapitalize="none"')}
    ${fld('password', 'पासवर्ड * (कम से कम 6 अक्षर)', '', 'password', 'required minlength="6"')}<button class="btn block">Admin बनाएं</button></form>`);
  onForm(ov, async (d) => loggedIn(await api('/setup', { method: 'POST', body: d })));
}

// ------------------------------------------------------------ logged-out home
function home() {
  app.innerHTML = `<div class="hero"><img src="/icons/icon-192.png" alt="BBCC">
    <h1>BBCC SKILL HUB</h1><p>Coaching Management System</p><p class="mut">Admission • Library • Students • Teachers</p>
    <div class="acts"><button class="btn" id="bLogin">🔐 Login करें</button><button class="btn ghost" id="bReg">🎓 नया Student Registration</button>
    ${S.cfg.needSetup ? '<button class="btn ghost" id="bSetup">🛡️ पहला Admin बनाएं</button>' : ''}</div>
    <div class="chips"><span>📚 Free Library</span><span>🎓 Easy Admission</span><span>📱 App जैसा</span></div></div>`;
  $('#bLogin').onclick = loginSheet; $('#bReg').onclick = registerSheet;
  if ($('#bSetup')) $('#bSetup').onclick = setupSheet;
  if (S.cfg.needSetup) setTimeout(setupSheet, 700);
  else if (!S.cfg.googleClientId && !sessionStorage.getItem('bbcc_shown')) { try { sessionStorage.setItem('bbcc_shown', '1'); } catch (e) {} setTimeout(loginSheet, 900); }
  loadGsi(); if (gsiReady) google.accounts.id.prompt();
}

// ------------------------------------------------------------ logged-in shell & router
function shell() {
  const r = S.user.role;
  app.innerHTML = `<header class="top"><div class="brand"><img src="/icons/icon-192.png" alt=""><b>BBCC Hub</b></div><span class="pill r-${r}">${ROLE[r]}</span></header>
    <main id="view"></main>
    <nav class="tabs">${NAV[r].map((k) => { const t = T.find((x) => x[0] === k); return `<a href="#/${k}" data-k="${k}"><span>${t[1]}</span>${t[2]}</a>`; }).join('')}</nav>`;
}
function go() {
  if (!S.user) return;
  let k = location.hash.replace('#/', '') || 'dash';
  if (!NAV[S.user.role].includes(k)) k = 'dash';
  if (!$('#view')) shell();
  document.querySelectorAll('.tabs a').forEach((a) => a.classList.toggle('on', a.dataset.k === k));
  const v = $('#view'); v.scrollTop = 0;
  ({ dash: vDash, students: vStudents, library: vLibrary, staff: vStaff, profile: vProfile })[k](v);
}
window.addEventListener('hashchange', go);
const skel = '<div class="skel"></div><div class="skel"></div><div class="skel"></div>';

// ------------------------------------------------------------ views
const stuRow = (s, i) => `<div class="row" data-s="${esc(s.id)}" style="--i:${i}"><div class="av">${init(s.name)}</div><div class="tx"><b>${esc(s.name)}</b><small>${esc(s.course || 'Course नहीं भरा')} • ${esc(s.phone || '-')}</small></div>${s.status === 'inactive' ? '<span class="tag off">बंद</span>' : `<span class="tag">${esc(s.roll)}</span>`}</div>`;
const libIcon = (it) => it.kind === 'link' ? '🔗' : it.mime === 'application/pdf' ? '📕' : /^image/.test(it.mime || '') ? '🖼️' : '📄';
const libRow = (it, i) => `<div class="row" data-l="${esc(it.id)}" style="--i:${i}"><div class="av" style="background:var(--card);color:inherit;font-size:1.4rem">${libIcon(it)}</div><div class="tx"><b>${esc(it.title)}</b><small>${esc(it.subject || 'General')} • ${esc(it.byName)} (${esc(ROLE[it.byRole] || '')}) • ${fmt(it.createdAt)}</small></div><span class="tag">खोलें</span></div>`;

async function vDash(v) {
  const u = S.user;
  v.innerHTML = `<div class="page"><h2>नमस्ते, ${esc(u.name.split(' ')[0])} 👋</h2>${skel}</div>`;
  try {
    if (u.role === 'student') {
      const lib = await api('/library');
      v.innerHTML = `<div class="page"><h2>नमस्ते, ${esc(u.name.split(' ')[0])} 👋</h2>
        <div class="card" style="--i:1"><h3>मेरी जानकारी</h3>${kv([['Roll No.', u.roll], ['Course', u.course], ['Mobile', u.phone], ['Email', u.email], ['पिता', u.fatherName], ['पता', u.address]])}
        ${!u.phone || !u.course ? '<p class="mut">⚠️ अपनी जानकारी पूरी करने के लिए Profile में जाएं।</p>' : ''}</div>
        <div class="grid"><a class="stat" href="#/library" style="--i:2;text-decoration:none;color:inherit"><b data-n="${lib.items.length}">0</b><small>📚 Library में सामग्री</small></a>
        <a class="stat" href="#/profile" style="--i:3;text-decoration:none;color:inherit"><b>👤</b><small>Profile देखें / बदलें</small></a></div></div>`;
    } else {
      const [st, sl, lib] = await Promise.all([api('/stats'), api('/students'), api('/library')]);
      v.innerHTML = `<div class="page"><h2>Dashboard</h2>
        <div class="grid g4"><div class="stat" style="--i:1"><b data-n="${st.students}">0</b><small>🎓 Students</small></div><div class="stat" style="--i:2"><b data-n="${st.teachers}">0</b><small>👨‍🏫 Teachers</small></div>
        <div class="stat" style="--i:3"><b data-n="${st.developers}">0</b><small>💻 Developers</small></div><div class="stat" style="--i:4"><b data-n="${st.library}">0</b><small>📚 Library</small></div></div>
        <h3 style="margin-top:18px">नए Students</h3>${sl.students.slice(0, 5).map(stuRow).join('') || '<div class="empty"><big>🎓</big>अभी कोई Student नहीं</div>'}
        <h3 style="margin-top:18px">Library में नया</h3>${lib.items.slice(0, 4).map(libRow).join('') || '<div class="empty"><big>📚</big>अभी कुछ नहीं</div>'}</div>`;
      bindRows(v, sl.students, lib.items);
    }
    v.querySelectorAll('[data-n]').forEach((el) => countUp(el, +el.dataset.n));
  } catch (e) { v.innerHTML = `<div class="empty"><big>😕</big>${esc(e.message)}<br><br><button class="btn" onclick="location.reload()">दोबारा कोशिश</button></div>`; }
}
function bindRows(v, students, items) {
  v.querySelectorAll('[data-s]').forEach((r) => (r.onclick = () => studentSheet(students.find((s) => s.id === r.dataset.s))));
  v.querySelectorAll('[data-l]').forEach((r) => (r.onclick = () => libSheet(items.find((i) => i.id === r.dataset.l))));
}

async function vStudents(v) {
  const adm = S.user.role === 'admin';
  v = v || $('#view');
  v.innerHTML = `<div class="page"><h2>Students</h2>${adm ? '' : '<p class="mut">👁️ आप सिर्फ देख सकते हैं, बदलाव सिर्फ Admin कर सकता है।</p>'}<div class="search"><input id="q" placeholder="🔍 नाम, मोबाइल, Roll No. या Course खोजें"></div><div id="list">${skel}</div></div>${adm ? '<button class="btn fab" id="add">＋</button>' : ''}`;
  let all = [];
  const draw = () => {
    const q = $('#q').value.trim().toLowerCase();
    const l = all.filter((s) => !q || [s.name, s.phone, s.roll, s.course, s.fatherName].join(' ').toLowerCase().includes(q));
    $('#list').innerHTML = (l.length ? `<p class="mut">${l.length} Student</p>` + l.map(stuRow).join('') : '<div class="empty"><big>🎓</big>कोई Student नहीं मिला</div>');
    bindRows($('#list'), all, []);
  };
  try { all = (await api('/students')).students; draw(); } catch (e) { $('#list').innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
  $('#q').oninput = draw;
  window.__reloadStudents = () => api('/students').then((r) => { all = r.students; draw(); });
  if (adm) $('#add').onclick = () => {
    const ov = sheet(`<h3>＋ नया Student जोड़ें</h3><form>${stuFields({}, { pw: 'req' })}<button class="btn block">Save करें</button></form>`);
    onForm(ov, async (d) => { await api('/students', { method: 'POST', body: d }); ov.close(); toast('Student जुड़ गया ✅', 'ok'); window.__reloadStudents(); });
  };
}
function studentSheet(s) {
  if (!s) return;
  const adm = S.user.role === 'admin';
  const ov = sheet(`<h3>${esc(s.name)} <span class="tag">${esc(s.roll)}</span> ${s.status === 'inactive' ? '<span class="tag off">बंद</span>' : ''}</h3>
    ${kv([['Course', s.course], ['Mobile', s.phone], ['Email', s.email], ['पिता', s.fatherName], ['पता', s.address], ['Registered', fmt(s.createdAt)]])}
    ${adm ? '<div class="two"><button class="btn ghost" data-e>✏️ Edit</button><button class="btn red" data-d>🗑️ Delete</button></div>' : '<p class="mut">👁️ सिर्फ देखने के लिए</p>'}`);
  if (!adm) return;
  $('[data-d]', ov).onclick = async () => {
    if (!confirm(s.name + ' को हटाएं? यह वापस नहीं आएगा।')) return;
    try { await api('/students/' + s.id, { method: 'DELETE' }); ov.close(); toast('हटा दिया गया', 'ok'); refresh(); } catch (e) { toast(e.message, 'err'); }
  };
  $('[data-e]', ov).onclick = () => {
    ov.remove();
    const ev = sheet(`<h3>✏️ ${esc(s.name)} को Edit करें</h3><form>${stuFields(s, { pw: 'opt', status: true })}<button class="btn block">Save करें</button></form>`);
    onForm(ev, async (d) => { await api('/students/' + s.id, { method: 'PUT', body: d }); ev.close(); toast('Save हो गया ✅', 'ok'); refresh(); });
  };
}
function refresh() { if (window.__reloadStudents && location.hash === '#/students') window.__reloadStudents(); else go(); }

async function vLibrary(v) {
  v.innerHTML = `<div class="page"><h2>📚 Library</h2><div class="search"><input id="q" placeholder="🔍 टाइटल या विषय खोजें"></div><div id="list">${skel}</div></div><button class="btn fab" id="add">＋</button>`;
  let all = [];
  const draw = () => {
    const q = $('#q').value.trim().toLowerCase();
    const l = all.filter((i) => !q || (i.title + ' ' + i.subject + ' ' + i.byName).toLowerCase().includes(q));
    $('#list').innerHTML = l.length ? l.map(libRow).join('') : '<div class="empty"><big>📚</big>अभी कुछ नहीं है।<br>＋ दबाकर पहला notes/लिंक जोड़ें।</div>';
    bindRows($('#list'), [], all);
  };
  const load = async () => { all = (await api('/library')).items; draw(); };
  window.__reloadLib = () => load().catch(() => {});
  try { await load(); } catch (e) { $('#list').innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
  $('#q').oninput = draw;
  $('#add').onclick = () => {
    const ov = sheet(`<h3>＋ Library में जोड़ें</h3><form>${fld('title', 'टाइटल *', '', 'text', 'required maxlength="120"')}${fld('subject', 'विषय (जैसे Maths)', '', 'text', 'maxlength="60"')}
      ${fld('link', 'लिंक (YouTube / Drive / Website)', '', 'url', 'placeholder="https://..."')}<div class="divider">या फ़ाइल चुनें</div>
      <input name="f" type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.doc,.docx,.ppt,.pptx,.xls,.xlsx"><p class="mut" style="margin-top:-4px">PDF / फोटो / Word / PPT / Excel — 7 MB तक</p>
      <button class="btn block">Library में डालें</button></form>`);
    onForm(ov, async (d, f) => {
      const file = $('input[type=file]', f).files[0], body = { title: d.title, subject: d.subject };
      if (file) {
        if (file.size > 7 * 1024 * 1024) throw new Error('फ़ाइल 7 MB से छोटी रखें');
        const data = await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1]); fr.onerror = rej; fr.readAsDataURL(file); });
        body.file = { name: file.name, mime: file.type || 'application/octet-stream', data };
      } else body.link = d.link;
      await api('/library', { method: 'POST', body });
      ov.close(); toast('Library में जुड़ गया ✅', 'ok'); window.__reloadLib();
    });
  };
}
function libSheet(it) {
  if (!it) return;
  const can = S.user.role === 'admin' || it.byId === S.user.id;
  const ov = sheet(`<h3>${libIcon(it)} ${esc(it.title)}</h3>${kv([['विषय', it.subject], ['किसने डाला', it.byName + ' (' + (ROLE[it.byRole] || '') + ')'], ['तारीख', fmt(it.createdAt)], ['फ़ाइल', it.fileName], ['Size', it.size ? (it.size / 1048576).toFixed(2) + ' MB' : '']])}
    <div class="${can ? 'two' : ''}"><button class="btn block" data-o>${it.kind === 'link' ? '🔗 लिंक खोलें' : '⬇️ खोलें / Download'}</button>${can ? '<button class="btn red" data-d>🗑️ हटाएं</button>' : ''}</div>`);
  $('[data-o]', ov).onclick = async () => {
    try {
      const url = it.kind === 'link' ? it.url : (await api('/files/' + it.fileId + '/link')).url;
      const w = window.open(url, '_blank', 'noopener'); if (!w) location.href = url;
    } catch (e) { toast(e.message, 'err'); }
  };
  if (can) $('[data-d]', ov).onclick = async () => {
    if (!confirm('इसे Library से हटाएं?')) return;
    try { await api('/library/' + it.id, { method: 'DELETE' }); ov.close(); toast('हटा दिया गया', 'ok'); if (window.__reloadLib && location.hash === '#/library') window.__reloadLib(); else go(); } catch (e) { toast(e.message, 'err'); }
  };
}

async function vStaff(v) {
  v.innerHTML = `<div class="page"><h2>👥 Teachers & Developers</h2><p class="mut">इन्हें सिर्फ Students देखने और Library में जोड़ने की अनुमति होती है।</p><div id="list">${skel}</div></div><button class="btn fab" id="add">＋</button>`;
  let all = [];
  const draw = () => {
    $('#list').innerHTML = all.length ? all.map((s, i) => `<div class="row" data-st="${esc(s.id)}" style="--i:${i}"><div class="av">${init(s.name)}</div><div class="tx"><b>${esc(s.name)}</b><small>@${esc(s.username)}</small></div>${s.status === 'inactive' ? '<span class="tag off">बंद</span>' : ''}<span class="pill r-${s.role}">${ROLE[s.role]}</span></div>`).join('') : '<div class="empty"><big>👥</big>अभी कोई Teacher/Developer नहीं।<br>＋ दबाकर जोड़ें।</div>';
    $('#list').querySelectorAll('[data-st]').forEach((r) => (r.onclick = () => staffSheet(all.find((s) => s.id === r.dataset.st))));
  };
  const load = async () => { all = (await api('/staff')).staff; draw(); };
  window.__reloadStaff = () => load().catch(() => {});
  try { await load(); } catch (e) { $('#list').innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
  $('#add').onclick = () => {
    const ov = sheet(`<h3>＋ नया Teacher / Developer</h3><form><label>Role</label><select name="role"><option value="teacher">Teacher</option><option value="developer">Developer</option></select>
      ${fld('name', 'नाम *', '', 'text', 'required')}${fld('username', 'Username * (अंग्रेज़ी में)', '', 'text', 'required pattern="[A-Za-z0-9_.]{3,40}" autocapitalize="none"')}${fld('password', 'पासवर्ड * (कम से कम 6)', '', 'password', 'required minlength="6"')}<button class="btn block">Save करें</button></form>`);
    onForm(ov, async (d) => { await api('/staff', { method: 'POST', body: d }); ov.close(); toast('जुड़ गया ✅', 'ok'); window.__reloadStaff(); });
  };
  function staffSheet(s) {
    if (!s) return;
    const ov = sheet(`<h3>${esc(s.name)} <span class="pill r-${s.role}">${ROLE[s.role]}</span></h3><form>${fld('name', 'नाम', s.name)}
      ${fld('password', 'नया पासवर्ड (सिर्फ बदलना हो तो)', '', 'password', 'minlength="6"')}<label>Status</label><select name="status"><option value="active" ${s.status !== 'inactive' ? 'selected' : ''}>Active</option><option value="inactive" ${s.status === 'inactive' ? 'selected' : ''}>Inactive (बंद)</option></select>
      <div class="two"><button class="btn">Save</button><button type="button" class="btn red" data-d>🗑️ हटाएं</button></div></form>`);
    onForm(ov, async (d) => { await api('/staff/' + s.id, { method: 'PUT', body: d }); ov.close(); toast('Save हो गया ✅', 'ok'); window.__reloadStaff(); });
    $('[data-d]', ov).onclick = async () => {
      if (!confirm(s.name + ' को हटाएं?')) return;
      try { await api('/staff/' + s.id, { method: 'DELETE' }); ov.close(); toast('हटा दिया गया', 'ok'); window.__reloadStaff(); } catch (e) { toast(e.message, 'err'); }
    };
  }
}

function vProfile(v) {
  const u = S.user;
  v.innerHTML = `<div class="page"><div class="card" style="text-align:center;--i:0"><div class="av row" style="margin:0 auto 10px;width:76px;height:76px;font-size:2rem;border-radius:24px;display:grid;place-items:center;padding:0;background:linear-gradient(135deg,var(--gold),var(--gold2));color:#1a1200;font-weight:800">${init(u.name)}</div>
    <h3 style="margin:0">${esc(u.name)}</h3><span class="pill r-${u.role}">${ROLE[u.role]}</span></div>
    <div class="card" style="--i:1">${kv([['Roll No.', u.roll], ['Username', u.username], ['Mobile', u.phone], ['Email', u.email], ['Course', u.course], ['पिता', u.fatherName], ['पता', u.address]])}</div>
    <button class="btn ghost block" id="pe" style="margin-bottom:10px">✏️ जानकारी बदलें</button><button class="btn ghost block" id="pp" style="margin-bottom:10px">🔑 पासवर्ड बदलें</button><button class="btn red block" id="po">🚪 Logout</button></div>`;
  $('#po').onclick = () => logout();
  $('#pe').onclick = () => {
    const ov = sheet(`<h3>✏️ जानकारी बदलें</h3><form>${u.role === 'student' ? stuFields(u, { noEmail: true }) : fld('name', 'नाम', u.name, 'text', 'required')}<button class="btn block">Save करें</button></form>`);
    onForm(ov, async (d) => { S.user = (await api('/me', { method: 'PUT', body: d })).user; ov.close(); toast('Save हो गया ✅', 'ok'); go(); });
  };
  $('#pp').onclick = () => {
    const ov = sheet(`<h3>🔑 पासवर्ड बदलें</h3><form>${fld('oldPassword', 'पुराना पासवर्ड', '', 'password')}${fld('newPassword', 'नया पासवर्ड (कम से कम 6)', '', 'password', 'required minlength="6"')}<button class="btn block">बदलें</button></form>`);
    onForm(ov, async (d) => { await api('/me/password', { method: 'POST', body: d }); ov.close(); toast('पासवर्ड बदल गया ✅', 'ok'); });
  };
}

// ------------------------------------------------------------ boot
(async function boot() {
  const t0 = Date.now();
  try { S.cfg = await api('/config'); } catch (e) { S.cfg = {}; }
  if (S.token) {
    try { S.user = (await api('/me')).user; }
    catch (e) { if (e.status === 401) { S.token = null; try { localStorage.removeItem('bbcc_t'); } catch (x) {} } else toast(e.message, 'err'); }
  }
  if (S.user) { shell(); go(); } else home();
  setTimeout(() => { const s = $('#splash'); s.classList.add('out'); setTimeout(() => s.remove(), 600); }, Math.max(0, 1300 - (Date.now() - t0)));
})();
})();
