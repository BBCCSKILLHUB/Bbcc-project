(() => {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const S = { token: null, user: null, cfg: {}, pubLib: { books: [], series: [] }, pendingAction: null };
  try { S.token = localStorage.getItem('bbcc_t'); } catch (e) { }
  const REF_TTL_MS = 2 * 24 * 60 * 60 * 1000; // 2 days (48h)
  function clearSavedRefCode() {
    try { localStorage.removeItem('bbcc_ref_code'); localStorage.removeItem('bbcc_ref_ts'); } catch { }
  }
  try {
    const _usp = new URLSearchParams(location.search);
    const _refQ = _usp.get('ref');
    const _refTsQ = Number(_usp.get('refts') || 0);
    if (_refQ) {
      if (_refTsQ > 0 && (Date.now() - _refTsQ) > REF_TTL_MS) {
        clearSavedRefCode();
        setTimeout(() => toast('यह Referral Link 2 दिन (48 घंटे) बाद Expire हो चुका है ⏳', 'err'), 800);
      } else {
        localStorage.setItem('bbcc_ref_code', _refQ.trim().toUpperCase().replace(/[^A-Z0-9]/g, ''));
        localStorage.setItem('bbcc_ref_ts', String(_refTsQ > 0 ? _refTsQ : Date.now()));
      }
    }
  } catch (e) { }
  function getSavedRefCode() {
    try {
      const code = (localStorage.getItem('bbcc_ref_code') || '').trim().toUpperCase();
      if (!code) return '';
      const ts = Number(localStorage.getItem('bbcc_ref_ts') || 0);
      if (ts > 0 && (Date.now() - ts) > REF_TTL_MS) { clearSavedRefCode(); return ''; }
      return code;
    } catch { return ''; }
  }
  function getSavedRefTs() {
    try { return Number(localStorage.getItem('bbcc_ref_ts') || 0) || null; } catch { return null; }
  }
  const ROLE = { admin: 'Admin', director: 'Director', teacher: 'Teacher', student: 'Student' };
  const DIRECTOR_PERMS = [
    ['students_view', '🎓 Students देखें'],
    ['students_manage', '✏️ Students जोड़ें/Edit/Block/Notice/Fee'],
    ['library_manage', '📚 E-Library & Series जोड़ें/Edit'],
    ['access_grant', '🔓 E-Book/Series Access दें'],
    ['enquiries', '📩 Enquiries देखें/हटाएं'],
    ['complaints', '🆘 शिकायतें देखें व हल करें'],
    ['bharti_chat', '🤖 BHARTI लाइव चैट जवाब दें'],
    ['teachers_manage', '👨‍🏫 Teachers जोड़ें/मैनेज करें'],
    ['payments_view', '💳 Student Transactions देखें'],
    ['settings_site', '⚙️ Website/App & BHARTI Prompt Setting'],
    ['database_manage', '🗄️ Database Explorer / Clear'],
    ['push_send', '🔔 Student Push Notification भेजें']
  ];
  const hasPerm = (k) => Boolean(S.user && (S.user.role === 'admin' || (S.user.role === 'director' && S.user.permissions && S.user.permissions[k] === true)));
  const hasAnyMenuPerm = () => Boolean(S.user && (S.user.role === 'admin' || S.user.role === 'teacher' || (S.user.role === 'director' && (hasPerm('settings_site') || hasPerm('teachers_manage') || hasPerm('students_view') || hasPerm('students_manage') || hasPerm('library_manage') || hasPerm('access_grant') || hasPerm('enquiries') || hasPerm('complaints') || hasPerm('bharti_chat') || hasPerm('payments_view') || hasPerm('database_manage') || hasPerm('push_send')))));
  const ICONS = {
    home: '<path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/>',
    users: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
    book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>',
    creditCard: '<rect x="1" y="4" width="22" height="16" rx="2" ry="2"/><line x1="1" y1="10" x2="23" y2="10"/>',
    link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
    lifeBuoy: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="4"/><line x1="4.93" y1="4.93" x2="9.17" y2="9.17"/><line x1="14.83" y1="14.83" x2="19.07" y2="19.07"/><line x1="14.83" y1="9.17" x2="19.07" y2="4.93"/><line x1="4.93" y1="19.07" x2="9.17" y2="14.83"/>',
    menu: '<line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="18" x2="21" y2="18"/>',
    user: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
    bell: '<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>',
    bellOff: '<path d="M13.73 21a2 2 0 0 1-3.46 0"/><path d="M18.63 13A17.89 17.89 0 0 1 18 8"/><path d="M6.26 6.26A5.86 5.86 0 0 0 6 8c0 7-3 9-3 9h14"/><path d="M18 8a6 6 0 0 0-9.33-5"/><line x1="1" y1="1" x2="23" y2="23"/>',
    refresh: '<polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>',
    search: '<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>',
    sliders: '<line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/>',
    video: '<polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2" ry="2"/>',
    clipboard: '<path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><rect x="8" y="2" width="8" height="4" rx="1" ry="1"/><path d="M9 14l2 2 4-4"/>',
    upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>',
    message: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
    calendar: '<rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>',
    phone: '<rect x="5" y="2" width="14" height="20" rx="2" ry="2"/><line x1="12" y1="18" x2="12.01" y2="18"/>',
    lock: '<rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
    unlock: '<rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 9.9-1"/>',
    folder: '<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>',
    fileText: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/>',
    flask: '<path d="M9 3h6"/><path d="M10 3v6l-5 8.5A2 2 0 0 0 6.7 21h10.6a2 2 0 0 0 1.7-3.5L14 9V3"/>',
    calc: '<rect x="4" y="2" width="16" height="20" rx="2"/><line x1="8" y1="6" x2="16" y2="6"/><line x1="8" y1="10" x2="10" y2="10"/><line x1="14" y1="10" x2="16" y2="10"/><line x1="8" y1="14" x2="10" y2="14"/><line x1="14" y1="14" x2="16" y2="14"/>',
    globe: '<circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>',
    laptop: '<rect x="2" y="3" width="20" height="14" rx="2" ry="2"/><line x1="2" y1="20" x2="22" y2="20"/>',
    languages: '<path d="M5 8l6 6"/><path d="M4 14l6-6 2-3"/><path d="M2 5h12"/><path d="M7 2h1"/><path d="M22 22l-5-10-5 10"/><path d="M14 18h6"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
    x: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
    gift: '<polyline points="20 12 20 22 4 22 4 12"/><rect x="2" y="7" width="20" height="5"/><line x1="12" y1="22" x2="12" y2="7"/><path d="M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z"/><path d="M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z"/>'
  };
  const ic = (name, cls = '') => `<svg class="svg-ic${cls ? ' ' + cls : ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ICONS.book}</svg>`;
  const T = [
    ['dash', ic('home'), 'Home'],
    ['students', ic('users'), 'Students'],
    ['director', ic('shield'), 'Director'],
    ['teacher', ic('user'), 'Teacher'],
    ['library', ic('book'), 'E-Library'],
    ['push', ic('bell'), 'Notify'],
    ['payments', ic('creditCard'), 'Bill'],
    ['fees', ic('creditCard'), 'Class Fees'],
    ['links', ic('link'), 'Links'],
    ['sos', ic('lifeBuoy'), 'SOS'],
    ['setting', ic('settings'), 'Setting'],
    ['menu', ic('menu'), 'Menu'],
    ['profile', ic('user'), 'Profile']
  ];
  function getIstTodayStr() {
    const d = new Date(Date.now() + (5.5 * 60 * 60 * 1000));
    return d.toISOString().slice(0, 10);
  }
  function isTodayIst(iso) {
    if (!iso) return false;
    const t = new Date(iso).getTime();
    if (!Number.isFinite(t)) return false;
    const d = new Date(t + (5.5 * 60 * 60 * 1000));
    return d.toISOString().slice(0, 10) === getIstTodayStr();
  }
  function getNavKeys(u) {
    if (!u) return [];
    if (u.role === 'student') return ['dash', 'library', 'payments', 'links', 'sos'];
    if (u.role === 'admin') return ['dash', 'students', 'fees', 'director', 'teacher', 'library', 'push', 'links', 'setting', 'menu'];
    if (u.role === 'director') {
      const keys = ['dash'];
      if (hasPerm('students_view') || hasPerm('students_manage') || hasPerm('access_grant')) keys.push('students');
      if (hasPerm('students_view') || hasPerm('students_manage') || hasPerm('payments_view')) keys.push('fees');
      if (hasPerm('teachers_manage')) keys.push('teacher');
      keys.push('library');
      if (hasPerm('push_send')) keys.push('push');
      keys.push('links');
      if (hasPerm('settings_site')) keys.push('setting');
      if (hasAnyMenuPerm()) keys.push('menu');
      return keys;
    }
    if (u.role === 'teacher') return ['dash', 'students', 'library', ...(u.canSendPush !== false ? ['push'] : []), 'links', 'profile'];
    return [];
  }
  const app = $('#app');
  let gsiReady = false;
  let sliderTimer = null;
  let menuActiveTab = 'setting';

  function isAppMode() {
    if (window.__isBbccAppMode || window.Capacitor) return true;
    try {
      const q = new URLSearchParams(location.search);
      if (q.get('source') === 'pwa' || q.get('app') === '1' || location.pathname === '/app') return true;
      if (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) return true;
      if (window.navigator.standalone === true) return true;
    } catch (e) { }
    return false;
  }

  // ------------------------------------------------------------ helpers
  async function api(path, o = {}) {
    const method = (o.method || 'GET').toUpperCase();
    const h = { 'Content-Type': 'application/json' };
    if (S.token) h.Authorization = 'Bearer ' + S.token;
    const isCacheableGet = method === 'GET' && /^\/(me|config|library|series|links|jobs|mcq\/tests|files\/[^/]+\/link)(\?|$)/.test(path);
    const cacheKey = 'bbcc_api_c_' + path;
    let r;
    try { r = await fetch('/api' + path, { method, headers: h, body: o.body ? JSON.stringify(o.body) : undefined }); }
    catch (e) {
      if (isCacheableGet) {
        try {
          const hit = localStorage.getItem(cacheKey);
          if (hit) return JSON.parse(hit);
        } catch { }
      }
      const er = new Error('इंटरनेट बंद है (Offline Mode)'); er.status = 0; throw er;
    }
    let j = {};
    try { j = await r.json(); } catch (e) { }
    if (!r.ok) {
      if (r.status === 401 && S.user) logout(true);
      const er = new Error(j.message || 'कुछ गड़बड़ हुई'); er.status = r.status; throw er;
    }
    if (isCacheableGet) {
      try { localStorage.setItem(cacheKey, JSON.stringify(j)); } catch { }
    }
    return j;
  }
  let tt;
  function toast(msg, type = '') {
    const t = $('#toast'); t.textContent = msg; t.className = 'show ' + type;
    clearTimeout(tt); tt = setTimeout(() => (t.className = ''), 3200);
    if (type === 'err' && navigator.vibrate) navigator.vibrate(60);
  }
  const fmt = (d) => { try { return new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }); } catch (e) { return ''; } };
  const init = (n) => esc((n || '?').trim().charAt(0).toUpperCase());
  const readB64 = (file) => new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result)); fr.onerror = rej; fr.readAsDataURL(file); });
  const fmtBytes = (b) => { const n = Number(b) || 0; return n >= 1048576 ? (n / 1048576).toFixed(2) + ' MB' : (Math.max(1, Math.round(n / 1024)) + ' KB'); };

  function compressPhoto(file, maxDim = 320, quality = 0.72) {
    return new Promise((res, rej) => {
      const fr = new FileReader();
      fr.onerror = () => rej(new Error('फोटो पढ़ने में त्रुटि'));
      fr.onload = () => {
        const img = new Image();
        img.onerror = () => rej(new Error('सही इमेज चुनें (JPG/PNG/WEBP)'));
        img.onload = () => {
          const w = img.width || 320, h = img.height || 320;
          const scale = Math.min(1, maxDim / Math.max(w, h));
          const cw = Math.max(1, Math.round(w * scale)), ch = Math.max(1, Math.round(h * scale));
          const c = document.createElement('canvas');
          c.width = cw; c.height = ch;
          const ctx = c.getContext('2d');
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, cw, ch);
          ctx.drawImage(img, 0, 0, cw, ch);
          res(c.toDataURL('image/jpeg', quality));
        };
        img.src = String(fr.result);
      };
      fr.readAsDataURL(file);
    });
  }

  function photoFieldHtml(curUrl = '', labelTxt = '📸 प्रोफ़ाइल फोटो (Auto Compress होकर अपलोड होगी)') {
    return `<div class="photo-up-row">
    <img class="photo-up-prev" data-photo-prev src="${esc(curUrl || '/icons/icon-192.png')}" alt="">
    <div style="flex:1;min-width:0">
      <label style="margin:0 0 4px">${labelTxt}</label>
      <input type="file" accept="image/*" data-photo-file style="margin:0;padding:8px">
      <input type="hidden" name="photoData" value="">
      <small class="mut" data-photo-status>${curUrl ? '✅ वर्तमान फोटो सेव है (बदलने के लिए नया चुनें)' : 'ऑटो-कम्प्रेस (छोटे साइज़ में सेव होगा)'}</small>
    </div>
  </div>`;
  }

  function bindPhotoFields(root = document) {
    root.querySelectorAll('.photo-up-row').forEach((wrap) => {
      const inp = $('[data-photo-file]', wrap);
      const hid = $('input[name="photoData"]', wrap);
      const prev = $('[data-photo-prev]', wrap);
      const st = $('[data-photo-status]', wrap);
      if (!inp || !hid) return;
      inp.addEventListener('change', async () => {
        const f = inp.files && inp.files[0];
        if (!f) return;
        try {
          if (st) st.textContent = '⏳ फोटो कम्प्रेस हो रही है...';
          const dataUrl = await compressPhoto(f, 320, 0.72);
          hid.value = dataUrl;
          if (prev) prev.src = dataUrl;
          const kb = Math.round((dataUrl.length * 3) / 4 / 1024);
          if (st) st.textContent = `✅ कम्प्रेस तैयार (~${kb} KB)`;
        } catch (e) {
          if (st) st.textContent = '❌ ' + e.message;
          toast(e.message, 'err');
        }
      });
    });
  }

  window.__bbccCloseTopModal = function () {
    const dvClose = document.getElementById('dvClose');
    if (dvClose) { dvClose.click(); return true; }
    const ovs = document.querySelectorAll('.ov:not(.closing)');
    if (ovs.length) {
      const top = ovs[ovs.length - 1];
      if (typeof top.close === 'function') top.close();
      else top.remove();
      return true;
    }
    return false;
  };
  window.addEventListener('popstate', () => {
    if (window.__bbccCloseTopModal && window.__bbccCloseTopModal()) {
      try { history.pushState({ bbccModalGuard: 1 }, '', location.href); } catch { }
    }
  });

  function sheet(html, center = false) {
    const ov = document.createElement('div');
    ov.className = 'ov' + (center ? ' center' : '');
    const winBar = center ? '' : '<div class="sheet-win-bar"><button type="button" class="sheet-back-btn" data-sheet-close>← वापस</button><button type="button" class="sheet-back-btn" data-sheet-close>✕ बंद करें</button></div>';
    ov.innerHTML = `<div class="sheet"><div class="sheet-inner">${winBar}${html}</div></div>`;
    document.body.appendChild(ov);
    try { history.pushState({ bbccModal: 1 }, '', location.href); } catch { }
    bindPhotoFields(ov);
    bindCourseCombos(ov);
    ov.close = () => { ov.classList.add('closing'); ov.firstChild.classList.add('closing'); setTimeout(() => ov.remove(), 180); };
    ov.querySelectorAll('[data-sheet-close]').forEach((b) => { b.onclick = () => ov.close(); });
    ov.addEventListener('click', (e) => { if (e.target === ov) ov.close(); });
    return ov;
  }
  function onForm(ov, fn) {
    const f = (ov && ov.tagName === 'FORM') ? ov : $('form', ov);
    if (!f) return;
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const b = $('button[type=submit]', f) || $('.btn', f);
      if (b) b.disabled = true;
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
    if (isNaN(Number(to))) { el.textContent = to; return; }
    const t0 = performance.now(), dur = 750;
    (function f(t) { const k = Math.min(1, (t - t0) / dur); el.textContent = Math.round(Number(to) * (1 - Math.pow(1 - k, 3))); if (k < 1) requestAnimationFrame(f); })(t0);
  }
  const COURSE_LIST = [
    'EXAM POWER HUB COURSE',
    'BSEB Class 1st', 'BSEB Class 2nd', 'BSEB Class 3rd', 'BSEB Class 4th', 'BSEB Class 5th',
    'BSEB Class 6th', 'BSEB Class 7th', 'BSEB Class 8', 'BSEB Class 9th', 'BSEB Class 10th (Matric)',
    'BSEB Class 11th - Arts / Humanities', 'BSEB Class 12th (Inter) - Arts / Humanities',
    'CBSE Class 1st', 'CBSE Class 2nd', 'CBSE Class 3rd', 'CBSE Class 4th', 'CBSE Class 5th',
    'CBSE Class 6th', 'CBSE Class 7th', 'CBSE Class 8th', 'CBSE Class 9th', 'CBSE Class 10th',
    'CBSE Class 11th - Arts / Humanities', 'CBSE Class 12th - Arts / Humanities',
    'Bachelor of Arts B.A. (Hons / Major) Sem 1 to Sem 8 (4 Years)',
    'BCC – Basic Computer Course (3 Months)',
    'DCA – Diploma in Computer Applications (6 Months)',
    'ADCA – Advanced Diploma in Computer Applications (1 Year)',
    'DFA – Diploma in Financial Accounting (6 Months)',
    'CCC – Course on Computer Concepts (NIELIT)',
    'MS Office Specialist (Word, Excel, PowerPoint)',
    'Tally Prime with GST (3–6 Months)',
    'Hindi & English Typing (Kruti Dev / Mangal / Remington Gail)',
    'DTP – Desktop Publishing (Photoshop, CorelDRAW, PageMaker)',
    'PGDCA – Post Graduate Diploma in Computer Applications (1 Year)',
    'Hardware & Networking (Computer Repairing, OS Installation, LAN Setup)',
    'Graphic Design (Canva, Photoshop, Illustrator)',
    'Video Editing (CapCut, Premiere Pro, After Effects)',
    'Digital Marketing & SEO',
    'C & C++ Programming',
    'Python Programming',
    'Java Programming',
    'Web Designing (HTML, CSS, JavaScript)',
    'Full-Stack Web Development (React, Node.js, MongoDB / SQL)',
    'App Development (Android / Flutter)',
    'Ethical Hacking & Cybersecurity',
    'Data Science & Machine Learning',
    'Artificial Intelligence (AI) & Prompt Engineering',
    'Cloud Computing (AWS, Google Cloud, Azure)',
    'Database Management (MySQL, MongoDB, Oracle)',
    'BCA – Bachelor of Computer Applications (3–4 Years)',
    'B.Sc. (IT / CS) – Bachelor of Science in IT / Computer Science (3–4 Years)',
    'B.Tech (CSE / IT) – Bachelor of Technology (4 Years)',
    'MCA – Master of Computer Applications (2 Years)',
    'M.Sc. (IT / CS) – Master of Science in IT / Computer Science (2 Years)'
  ];

  function bindCourseCombos(root = document) {
    root.querySelectorAll('.course-ac-wrap').forEach((wrap) => {
      const inp = $('input[name="course"], input[name="targetCourse"]', wrap);
      const listEl = $('.course-ac-list', wrap);
      if (!inp || !listEl) return;
      const renderOpts = () => {
        const q = (inp.value || '').trim().toLowerCase();
        const hits = COURSE_LIST.filter((c) => !q || c.toLowerCase().includes(q));
        listEl.innerHTML = hits.length
          ? hits.map((c) => `<button type="button" class="course-ac-item" data-cval="${esc(c)}">${esc(c)}</button>`).join('')
          : `<div class="mut" style="padding:8px 10px;font-size:.78rem">सूची में नहीं मिला — आपका लिखा <b>"${esc(inp.value)}"</b> ही सेव होगा ✅</div>`;
        listEl.querySelectorAll('[data-cval]').forEach((b) => {
          b.onmousedown = (e) => { e.preventDefault(); inp.value = b.dataset.cval; listEl.classList.remove('open'); };
          b.onclick = () => { inp.value = b.dataset.cval; listEl.classList.remove('open'); };
        });
      };
      inp.addEventListener('focus', () => { renderOpts(); listEl.classList.add('open'); });
      inp.addEventListener('input', () => { renderOpts(); listEl.classList.add('open'); });
      inp.addEventListener('blur', () => { setTimeout(() => listEl.classList.remove('open'), 180); });
    });
  }

  const targetCourseComboHtml = (val = '') => `<label>📚 किस Class/Course के लिए? (Paid होने पर सिर्फ इसी क्लास को दिखेगा)</label><div class="course-ac-wrap"><input name="targetCourse" type="text" value="${esc(val || '')}" maxlength="120" autocomplete="off" placeholder="Class / Course चुनें या लिखें (जैसे BSEB Class 10th, ADCA)"><div class="course-ac-list"></div></div>`;
  function getAdmissionSessions() {
    const tod = getIstTodayStr();
    const [y, m] = tod.split('-').map(Number);
    const yr = Number.isFinite(y) ? y : new Date().getFullYear();
    const mo = Number.isFinite(m) ? m : (new Date().getMonth() + 1);
    const cur = `${yr}-${yr + 1}`;
    const prev = `${yr - 1}-${yr}`;
    return mo <= 2 ? [cur, prev] : [cur];
  }
  const fld = (n, l, v = '', t = 'text', ex = '') => `<label>${l}</label><input name="${n}" type="${t}" value="${esc(v)}" ${ex}>`;
  function stuFields(s = {}, o = {}) {
    const reqExtra = o.reqAll ? 'required' : '';
    const admSess = getAdmissionSessions();
    const sessOpts = o.adminMeta
      ? [...new Set(['2025-2026', '2026-2027', '2027-2028', '2028-2029', ...admSess, s.sessionYear].filter(Boolean))]
      : admSess;
    const defSess = (s.sessionYear && sessOpts.includes(s.sessionYear)) ? s.sessionYear : sessOpts[0];
    return photoFieldHtml(s.photoUrl || '', '📸 छात्र का फोटो (Auto Compress)') +
      fld('name', 'पूरा नाम *', s.name, 'text', 'required maxlength="80"') +
      fld('fatherName', 'पिता का नाम' + (o.reqAll ? ' *' : ''), s.fatherName, 'text', `${reqExtra} maxlength="80"`) +
      fld('phone', o.optPhone ? 'मोबाइल नंबर (वैकल्पिक — 10 अंक)' : 'मोबाइल नंबर *', s.phone, 'tel', `${o.optPhone ? '' : 'required '}inputmode="numeric" maxlength="10" pattern="\\d{10}"`) +
      (o.noEmail ? '' : fld('email', o.lockEmail ? 'Verified Email (लॉक्ड)' : 'Email (वैकल्पिक)', s.email, 'email', o.lockEmail ? 'readonly' : '')) +
      `<label>📅 Current Session / Batch Year${o.reqAll ? ' *' : ''}</label>
     <select name="sessionYear" ${o.reqAll ? 'required' : ''}>
       ${sessOpts.map((yr, idx) => `<option value="${esc(yr)}" ${defSess === yr ? 'selected' : ''}>${esc(yr)}${!o.adminMeta && idx === 0 ? ' (Current Session)' : (!o.adminMeta && idx === 1 ? ' (Feb तक मान्य)' : '')}</option>`).join('')}
     </select>` +
      `<label>Course / Class${o.reqAll ? ' *' : ''} (चुनें या टाइप करें)</label>
     <div class="course-ac-wrap">
       <input name="course" type="text" value="${esc(s.course || '')}" ${reqExtra} maxlength="100" autocomplete="off" placeholder="Class / Course चुनें या लिखें (जैसे BSEB Class 10th, ADCA)">
       <div class="course-ac-list"></div>
     </div>` +
      `<label>पूरा पता${o.reqAll ? ' *' : ''}</label><textarea name="address" rows="2" maxlength="250" ${reqExtra} placeholder="गांव / मोहल्ला, शहर, पिनकोड">${esc(s.address)}</textarea>` +
      (o.adminMeta ? fld('admissionDate', '📅 Admission Date', s.admissionDate || String(s.createdAt || '').slice(0, 10) || new Date().toISOString().slice(0, 10), 'date') : '') +
      (o.pw ? fld('password', o.pw === 'opt' ? 'नया पासवर्ड (सिर्फ बदलना हो तो)' : (o.pw === 'otpOpt' ? 'नया पासवर्ड (वैकल्पिक, कम से कम 6 अक्षर)' : 'पासवर्ड * (कम से कम 6 अक्षर)'), '', 'password', (o.pw === 'opt' || o.pw === 'otpOpt') ? 'minlength="6"' : 'required minlength="6"') : '') +
      (o.status ? `<label>Account Status (Block / Active)</label><select name="status"><option value="active" ${s.status !== 'inactive' ? 'selected' : ''}>Active (चालू)</option><option value="inactive" ${s.status === 'inactive' ? 'selected' : ''}>Blocked / बंद</option></select>` : '') +
      (o.adminMeta ? `<label>📢 छात्र के लिए विशेष नोटिस (Dashboard पर दिखेगा)</label><textarea name="specialNotice" rows="2" maxlength="500" placeholder="जैसे: कल फीस जमा करें / टेस्ट की तैयारी रखें">${esc(s.specialNotice || '')}</textarea>` +
        fld('offlineDueFee', '💰 ऑफ़लाइन कोचिंग बकाया फीस (₹)', String(Number(s.offlineDueFee) || 0), 'number', 'min="0"') +
        fld('offlineDueNote', 'बकाया विवरण (जैसे: Oct-Nov Monthly Fee)', s.offlineDueNote || '', 'text', 'maxlength="200"') : '');
  }
  const kv = (pairs) => `<div class="kv">${pairs.filter((p) => p[1]).map((p) => `<span>${p[0]}</span><span>${esc(p[1])}</span>`).join('')}</div>`;

  // ------------------------------------------------------------ Razorpay Loader & Payment Flow
  function loadRazorpaySdk() {
    if (window.Razorpay) return Promise.resolve();
    return new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = 'https://checkout.razorpay.com/v1/checkout.js';
      s.onload = () => res();
      s.onerror = () => rej(new Error('Razorpay SDK लोड नहीं हो पाया'));
      document.head.appendChild(s);
    });
  }

  async function payWithCoins(kind, item, onDone) {
    try {
      const res = await api('/pay/coins', { method: 'POST', body: { kind, targetId: item ? item.id : '' } });
      S.user = res.user || S.user;
      toast(`🪙 ${res.coinsUsed || 0} BBCC Coins से अनलॉक हो गया 🎉`, 'ok');
      if (onDone) onDone();
    } catch (e) { toast(e.message, 'err'); }
  }
  async function payAndUnlock(kind, item, onDone, opts = {}) {
    try {
      const ord = await api('/pay/order', { method: 'POST', body: { kind, targetId: item ? item.id : '', useCoins: Boolean(opts.useCoins) } });
      if (ord.alreadyUnlocked) {
        S.user = ord.user || S.user;
        toast('यह पहले से अनलॉक है ✅', 'ok');
        if (onDone) onDone();
        return;
      }
      await loadRazorpaySdk();
      let paymentHandled = false;
      const rz = new window.Razorpay({
        key: ord.keyId,
        amount: ord.amount,
        currency: ord.currency || 'INR',
        name: (S.cfg.site && S.cfg.site.boardTitle) || 'BBCC SKILL HUB',
        description: kind === 'due_fee' ? ord.title : `Unlock: ${ord.title}`,
        order_id: ord.orderId,
        prefill: {
          name: S.user.name || '',
          email: S.user.email || '',
          contact: S.user.phone || ''
        },
        theme: { color: '#f5c542' },
        modal: {
          ondismiss: async function () {
            if (paymentHandled) return;
            await api('/pay/cancel', { method: 'POST', body: { orderId: ord.orderId } }).catch(() => { });
            toast('भुगतान रद्द (Cancelled) कर दिया गया ❌', 'err');
            if (onDone) onDone();
          }
        },
        handler: async function (resp) {
          paymentHandled = true;
          try {
            const ver = await api('/pay/verify', { method: 'POST', body: resp });
            if (ver.user) S.user = ver.user;
            toast(ver.message || 'भुगतान सफल ✅', 'ok');
            if (onDone) onDone();
          } catch (er) {
            toast(er.message, 'err');
          }
        }
      });
      rz.on('payment.failed', async function () {
        if (paymentHandled) return;
        paymentHandled = true;
        await api('/pay/cancel', { method: 'POST', body: { orderId: ord.orderId } }).catch(() => { });
        toast('भुगतान असफल/रद्द हो गया ❌', 'err');
        if (onDone) onDone();
      });
      rz.open();
    } catch (e) {
      toast(e.message, 'err');
    }
  }

  // ------------------------------------------------------------ In-App Document & PDF Viewer (opens inside App, never jumps out)
  let pdfJsPromise = null;
  function ensurePdfJs() {
    if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
    if (pdfJsPromise) return pdfJsPromise;
    pdfJsPromise = new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
      s.onload = () => {
        if (window.pdfjsLib) {
          window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
          res(window.pdfjsLib);
        } else rej(new Error('PDF renderer unavailable'));
      };
      s.onerror = () => rej(new Error('PDF renderer load failed'));
      document.head.appendChild(s);
    });
    return pdfJsPromise;
  }

  function toEmbedLink(url) {
    try {
      const u = new URL(url);
      if (u.hostname.includes('youtube.com') && u.searchParams.get('v')) {
        return 'https://www.youtube.com/embed/' + encodeURIComponent(u.searchParams.get('v'));
      }
      if (u.hostname === 'youtu.be' && u.pathname.length > 1) {
        return 'https://www.youtube.com/embed/' + encodeURIComponent(u.pathname.slice(1));
      }
      const gMatch = /\/file\/d\/([^/]+)/.exec(u.pathname);
      if (u.hostname.includes('drive.google.com') && gMatch) {
        return `https://drive.google.com/file/d/${gMatch[1]}/preview`;
      }
    } catch (e) { }
    return url;
  }

  async function openInAppDoc({ url, title, mime = '', kind = 'file', fileName = '', canDownload = undefined }) {
    const ov = document.createElement('div');
    ov.className = 'doc-viewer-ov';
    const allowDl = canDownload !== undefined ? Boolean(canDownload) : (S.user && S.user.role !== 'student');
    const isStudent = !allowDl;
    const isPdf = mime === 'application/pdf' || /\.pdf$/i.test(fileName) || /\.pdf($|\?)/i.test(url);
    const isImg = /^image\//i.test(mime) || /\.(png|jpe?g|webp|gif)($|\?)/i.test(fileName);
    const isTxt = mime === 'text/plain' || /\.txt$/i.test(fileName);

    let scale = 1.2;
    let pdfDoc = null;
    let renderVersion = 0;

    ov.innerHTML = `
    <div class="doc-viewer-bar">
      <div class="doc-viewer-title">📖 ${esc(title || fileName || 'Document')}</div>
      <div class="doc-viewer-acts">
        ${(isPdf || isImg) ? '<button type="button" class="pill-btn" id="dvZoomOut">－</button><button type="button" class="pill-btn" id="dvZoomIn">＋</button>' : ''}
        ${isStudent
        ? '<span class="tag lock">🔒 View-Only (No Download)</span>'
        : `<a href="${esc(url + (url.includes('/api/files/') ? (url.includes('?') ? '&' : '?') + 'download=1' : ''))}" download="${esc(fileName || 'document')}" class="pill-btn" style="text-decoration:none" ${kind === 'link' ? 'target="_blank" rel="noopener" data-ext-browser="1"' : ''}>⬇️ Download</a>`}
        <button type="button" class="pill-btn" style="border-color:var(--bad);color:#fca5a5" id="dvClose">✕ बंद करें</button>
      </div>
    </div>
    <div class="doc-viewer-body${isStudent ? ' no-save-doc' : ''}" id="dvBody">
      <div class="mut" style="padding:30px">⏳ डॉक्यूमेंट ऐप में खुल रहा है...</div>
    </div>
  `;
    document.body.appendChild(ov);
    const body = $('#dvBody', ov);
    const onKeyBlock = (e) => {
      if (isStudent && ((e.ctrlKey || e.metaKey) && ['s', 'p', 'u', 'c'].includes(String(e.key || '').toLowerCase()))) {
        e.preventDefault();
        toast('सुरक्षा कारणों से Student के लिए डाउनलोड/सेव/प्रिंट बंद है 🔒', 'err');
      }
    };
    if (isStudent) {
      ov.addEventListener('contextmenu', (e) => { e.preventDefault(); toast('सुरक्षा: Right-click व Save बंद है 🔒', 'err'); });
      ov.addEventListener('dragstart', (e) => e.preventDefault());
      window.addEventListener('keydown', onKeyBlock);
    }
    $('#dvClose', ov).onclick = () => { renderVersion++; window.removeEventListener('keydown', onKeyBlock); ov.remove(); };

    if (kind === 'link') {
      const embedUrl = toEmbedLink(url);
      body.innerHTML = `<iframe src="${esc(embedUrl)}" allow="autoplay; fullscreen"></iframe>
      ${isStudent ? '<div class="mut" style="font-size:.78rem">🔒 यह सामग्री सिर्फ ऐप में पढ़ने के लिए है</div>' : `<a href="${esc(url)}" target="_blank" rel="noopener" class="btn ghost sm">↗ यदि फ्रेम लोड न हो तो यहाँ से खोलें</a>`}`;
      return;
    }

    if (isImg) {
      let imgScale = 1;
      body.innerHTML = `<img id="dvImgEl" src="${esc(url)}" alt="${esc(title)}" draggable="false" style="max-width:100%;max-height:85dvh;object-fit:contain;border-radius:12px;transition:transform .15s ease">`;
      const imgEl = $('#dvImgEl', ov);
      const applyImgZoom = () => {
        if (!imgEl) return;
        body.classList.toggle('is-zoomed', imgScale > 1.05);
        imgEl.style.maxWidth = imgScale > 1.05 ? 'none' : '100%';
        imgEl.style.maxHeight = imgScale > 1.05 ? 'none' : '85dvh';
        imgEl.style.width = imgScale > 1.05 ? Math.round(imgScale * 100) + '%' : '';
      };
      if ($('#dvZoomIn', ov)) $('#dvZoomIn', ov).onclick = () => { imgScale = Math.min(3.0, imgScale + 0.35); applyImgZoom(); };
      if ($('#dvZoomOut', ov)) $('#dvZoomOut', ov).onclick = () => { imgScale = Math.max(1.0, imgScale - 0.35); applyImgZoom(); };
      return;
    }

    if (isTxt) {
      try {
        const txt = await (await fetch(url)).text();
        body.innerHTML = `<pre style="width:100%;max-width:860px;white-space:pre-wrap;word-break:break-word;background:rgba(255,255,255,.06);padding:16px;border-radius:14px;color:#e2e8f0;line-height:1.6">${esc(txt)}</pre>`;
      } catch (e) {
        body.innerHTML = isStudent ? '<div class="empty"><big>🔒</big>फाइल लोड नहीं हो सकी।</div>' : `<iframe src="${esc(url)}"></iframe>`;
      }
      return;
    }

    if (isPdf) {
      async function renderPdfPages() {
        const myVer = ++renderVersion;
        if (!pdfDoc) return;
        body.classList.toggle('is-zoomed', scale > 1.08);
        body.innerHTML = `<div class="mut" style="font-size:.78rem;align-self:center">कुल पेज: ${pdfDoc.numPages} • Zoom: ${Math.round(scale * 100)}% ${isStudent ? '• 🔒 View Only' : ''}</div>`;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const baseW = Math.max(280, (body.clientWidth || window.innerWidth) - 28);
        const fitScale = Math.max(0.55, (baseW / 600) * scale);
        for (let i = 1; i <= pdfDoc.numPages; i++) {
          if (myVer !== renderVersion) return;
          const page = await pdfDoc.getPage(i);
          const vp = page.getViewport({ scale: fitScale });
          const canvas = document.createElement('canvas');
          canvas.width = Math.floor(vp.width * dpr);
          canvas.height = Math.floor(vp.height * dpr);
          canvas.style.width = Math.floor(vp.width) + 'px';
          canvas.style.height = Math.floor(vp.height) + 'px';
          body.appendChild(canvas);
          const ctx = canvas.getContext('2d');
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          await page.render({ canvasContext: ctx, viewport: vp }).promise;
          if (isStudent && S.user) {
            ctx.save();
            ctx.translate(vp.width / 2, vp.height / 2);
            ctx.rotate(-0.45);
            ctx.font = 'bold 16px system-ui, sans-serif';
            ctx.fillStyle = 'rgba(15, 23, 42, 0.14)';
            ctx.textAlign = 'center';
            ctx.fillText(`BBCC SKILL HUB • ${S.user.name} (${S.user.roll || 'Student'})`, 0, 0);
            ctx.restore();
          }
        }
      }
      try {
        const fetchPdfResp = async () => {
          try {
            const net = await fetch(url);
            if (net && net.ok) return net;
          } catch { }
          if ('caches' in window) {
            const hit = await caches.match(url);
            if (hit) return hit;
          }
          throw new Error('PDF fetch failed');
        };
        const [lib, resp] = await Promise.all([ensurePdfJs(), fetchPdfResp()]);
        const buf = await resp.arrayBuffer();
        pdfDoc = await lib.getDocument({ data: buf }).promise;
        await renderPdfPages();
        $('#dvZoomIn', ov).onclick = () => { scale = Math.min(3.0, scale + 0.25); renderPdfPages(); };
        $('#dvZoomOut', ov).onclick = () => { scale = Math.max(0.65, scale - 0.25); renderPdfPages(); };
        // On-screen Pinch-to-Zoom & Double-Tap Zoom
        body.style.touchAction = 'pan-x pan-y';
        let pinchDist0 = 0;
        let pinchScale0 = scale;
        body.addEventListener('touchstart', (ev) => {
          if (ev.touches.length === 2) {
            pinchDist0 = Math.hypot(ev.touches[0].clientX - ev.touches[1].clientX, ev.touches[0].clientY - ev.touches[1].clientY);
            pinchScale0 = scale;
          }
        }, { passive: true });
        body.addEventListener('touchmove', (ev) => {
          if (ev.touches.length === 2 && pinchDist0 > 10) {
            const d = Math.hypot(ev.touches[0].clientX - ev.touches[1].clientX, ev.touches[0].clientY - ev.touches[1].clientY);
            const ratio = d / pinchDist0;
            scale = Math.max(0.65, Math.min(3.0, pinchScale0 * ratio));
            const preview = Math.max(0.7, Math.min(2.2, ratio));
            body.querySelectorAll('canvas').forEach((c) => { c.style.transform = `scale(${preview})`; c.style.transformOrigin = 'top center'; });
          }
        }, { passive: true });
        body.addEventListener('touchend', (ev) => {
          if (pinchDist0 > 0 && ev.touches.length < 2) {
            pinchDist0 = 0;
            body.querySelectorAll('canvas').forEach((c) => { c.style.transform = ''; });
            renderPdfPages();
          }
        });
        body.addEventListener('dblclick', () => {
          scale = scale >= 1.85 ? 1.2 : Math.min(3.0, scale + 0.55);
          renderPdfPages();
        });
      } catch (e) {
        body.innerHTML = isStudent
          ? '<div class="empty"><big>🔒</big>PDF ऐप में लोड नहीं हो सका। कृपया दोबारा खोलें।</div>'
          : `<iframe src="${esc(url)}#toolbar=0"></iframe>`;
      }
      return;
    }

    // Fallback for Word/PPT/Excel
    body.innerHTML = `<div class="card" style="max-width:460px;text-align:center;margin-top:30px">
    <h3>📄 ${esc(fileName || title)}</h3>
    <p class="mut">यह फ़ाइल प्रकार सीधे ब्राउज़र में प्रीव्यू नहीं होता। आप इसे नीचे से खोल/सेव कर सकते हैं।</p>
    <a href="${esc(url)}" download="${esc(fileName || 'file')}" class="btn block">⬇️ फ़ाइल खोलें / Download</a>
  </div>`;
  }

  // ------------------------------------------------------------ auth flow
  function loggedIn(r) {
    S.token = r.token; S.user = r.user;
    if (Array.isArray(r.profiles)) {
      S.profiles = r.profiles;
      try { localStorage.setItem('bbcc_profiles', JSON.stringify(r.profiles)); } catch (e) { }
    }
    try { localStorage.setItem('bbcc_t', r.token); } catch (e) { }
    const _pendingRef = getSavedRefCode();
    if (_pendingRef && S.user && !S.user.referredBy) {
      api('/referral/apply', { method: 'POST', body: { referralCode: _pendingRef, referralTs: getSavedRefTs() } })
        .then((res) => {
          if (res && res.user) S.user = res.user;
          clearSavedRefCode();
          toast(`🎁 Referral Bonus: +${res.coinsEarned || 50} BBCC Coins (₹5) मिले!`, 'ok');
        })
        .catch(() => { clearSavedRefCode(); });
    }
    document.querySelectorAll('.ov, .doc-viewer-ov').forEach((o) => o.remove());
    shell();
    const next = S.pendingAction;
    S.pendingAction = null;
    if (next === 'library') location.hash = '#/library';
    else location.hash = '#/dash';
    go();
    subscribePushIfPossible(false);
    startLiveDbSync();
    const rIcons = { admin: '🛡️ Admin', director: '👔 Director', teacher: '👨‍🏫 Teacher', student: '🎓 Student' };
    toast(`स्वागत है, ${r.user.name.split(' ')[0]} (${rIcons[r.user.role] || r.user.role}) 👋`, 'ok');
  }
  function logout(expired) {
    S.token = null; S.user = null; S.profiles = [];
    try { localStorage.removeItem('bbcc_t'); localStorage.removeItem('bbcc_profiles'); } catch (e) { }
    if (window.google && gsiReady) google.accounts.id.disableAutoSelect();
    location.hash = '';
    if (isAppMode()) home(true);
    else websiteHome(false);
    startLiveDbSync();
    if (expired) toast('Session खत्म हो गया, फिर से login करें', 'err');
  }
  function handleAuthResponse(res, currentSheet) {
    if (res && res.needsRegistration && res.regToken) {
      if (currentSheet) currentSheet.remove();
      verifiedRegSheet(res);
      return;
    }
    if (res && Array.isArray(res.profiles) && res.profiles.length > 1) {
      if (currentSheet) currentSheet.remove();
      S.token = res.token;
      try { localStorage.setItem('bbcc_t', res.token); localStorage.setItem('bbcc_profiles', JSON.stringify(res.profiles)); } catch (e) { }
      const pv = sheet(`<h3>👥 एक से अधिक Profile मिले — किससे Login करें?</h3>
      <p class="mut">इस मोबाइल/ईमेल से ${res.profiles.length} अकाउंट जुड़े हैं। नीचे से अपना Profile चुनें (आप अंदर जाकर कभी भी Switch कर सकते हैं):</p>
      ${res.profiles.map((p) => `<div class="row" data-pick-prof="${esc(p.id)}" style="margin-bottom:8px">
        <div class="av">${p.photoUrl ? `<img src="${esc(p.photoUrl)}" alt="">` : init(p.name)}</div>
        <div class="tx"><b>${esc(p.name)}</b><small>${esc(p.roll || p.role)} • ${esc(p.course || 'BBCC')}${p.sessionYear ? ' (' + esc(p.sessionYear) + ')' : ''}</small></div>
        <span class="tag open">चुनें →</span>
      </div>`).join('')}`);
      pv.querySelectorAll('[data-pick-prof]').forEach((el) => {
        el.onclick = async () => {
          const tid = el.dataset.pickProf;
          if (tid === res.user.id) { loggedIn(res); return; }
          try {
            const sw = await api('/auth/switch-profile', { method: 'POST', body: { targetUserId: tid } });
            loggedIn(sw);
          } catch (err) { toast(err.message, 'err'); }
        };
      });
      return;
    }
    loggedIn(res);
  }
  function onGoogle(resp) {
    api('/google', { method: 'POST', body: { credential: resp.credential } })
      .then((r) => handleAuthResponse(r, $('.ov')))
      .catch((e) => toast(e.message, 'err'));
  }
  function loadGsi() {
    if (!S.cfg.googleClientId || window.__gsi) return;
    window.__gsi = 1;
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
    s.onload = () => {
      google.accounts.id.initialize({ client_id: S.cfg.googleClientId, callback: onGoogle, cancel_on_tap_outside: false });
      gsiReady = true;
      if (!S.user && isAppMode()) { google.accounts.id.prompt(); drawGbtn(); }
      else drawGbtn();
    };
    document.head.appendChild(s);
  }
  function drawGbtn() {
    const el = $('#gbtn');
    if (el && gsiReady) {
      el.innerHTML = '';
      google.accounts.id.renderButton(el, { theme: 'filled_black', size: 'large', shape: 'pill', text: 'continue_with', width: Math.min(300, el.clientWidth || 300) });
    }
  }

  function verifiedRegSheet(res) {
    const gUser = res.googleUser || {};
    const label = res.authType === 'otp' ? 'Email OTP Verified' : 'Google One-Tap Verified';
    const ov = sheet(`<h3>🎓 छात्र रजिस्ट्रेशन पूरा करें</h3>
    <div class="verified-pill"><span>✅ ${label}: <b>${esc(gUser.email)}</b></span><span>🔒 Locked</span></div>
    <p class="mut">आपका अकाउंट अभी डेटाबेस में रजिस्टर नहीं है। कृपया आगे बढ़ने के लिए सभी जानकारी भरें:</p>
    <form>${stuFields({ name: gUser.name || '', email: gUser.email || '' }, { lockEmail: true, reqAll: true, pw: 'otpOpt' })}
    ${fld('referralCode', '🎁 Referral Code (वैकल्पिक — ₹5 = 50 BBCC Coins)', getSavedRefCode(), 'text', 'maxlength="24" placeholder="जैसे: BBCC12AB"')}
    <button type="submit" class="btn block">✅ रजिस्ट्रेशन पूरा करें</button></form>`);
    onForm(ov, async (d) => {
      const out = await api('/register/verified', { method: 'POST', body: Object.assign({ regToken: res.regToken }, d) });
      loggedIn(out);
    });
  }

  function attachRoleDetector(inputEl, pillEl) {
    if (!inputEl || !pillEl) return;
    let tm = null;
    inputEl.addEventListener('input', () => {
      clearTimeout(tm);
      const val = (inputEl.value || '').trim();
      if (!val.includes('@') || !/^\S+@\S+\.\S+$/.test(val)) {
        pillEl.classList.remove('show');
        pillEl.textContent = '';
        return;
      }
      tm = setTimeout(async () => {
        try {
          const res = await api('/auth/identify', { method: 'POST', body: { email: val } });
          if (res && res.valid && res.label) {
            pillEl.textContent = res.label;
            pillEl.classList.add('show');
          } else {
            pillEl.classList.remove('show');
          }
        } catch (e) { }
      }, 300);
    });
  }

  function buildLoginMarkup(titleNote = '') {
    return `<h3>🔐 Portal Login</h3>
    <p class="mut">${titleNote ? esc(titleNote) : 'अपनी Email डालते ही पहचान हो जाएगी कि आप Admin, Director, Teacher या Student हैं।'}</p>
    ${S.cfg.googleClientId ? '<div id="gbtn"></div><div class="divider">या</div>' : ''}
    <div class="auth-tabs">
      <button type="button" class="on" id="tabWaOtpBtn">📱 WhatsApp OTP</button>
      <button type="button" id="tabPwBtn">🔑 ID / पासवर्ड</button>
      <button type="button" id="tabOtpBtn">📧 Email OTP</button>
    </div>
    <div id="waOtpLoginPane" style="display:block">
      <div id="waOtpStep1">
        <label>आपका Mobile Number (10 अंक) *</label>
        <input id="waOtpPhoneInp" type="tel" inputmode="numeric" maxlength="10" placeholder="9876543210">
        <div id="waOtpBusyAlert" style="display:none;padding:9px 11px;border-radius:10px;background:rgba(248,113,113,.15);border:1px solid rgba(248,113,113,.45);color:#fecaca;font-size:.8rem;margin-bottom:8px"></div>
        <button type="button" class="btn block" id="btnSendWaOtp">📲 WhatsApp पर OTP भेजें</button>
      </div>
      <div id="waOtpStep2" style="display:none;margin-top:10px">
        <div class="verified-pill" id="waOtpSentBadge">📲 WhatsApp OTP भेजा गया</div>
        <label>6-अंकों का WhatsApp OTP *</label>
        <input id="waOtpCodeInp" type="text" inputmode="numeric" maxlength="6" placeholder="123456">
        <button type="button" class="btn block" id="btnVerifyWaOtp">✅ WhatsApp OTP वेरीफाई करें</button>
        <button type="button" class="btn ghost block" style="margin-top:8px" id="btnWaOtpBack">Mobile बदलें</button>
      </div>
    </div>
    <div id="pwLoginPane" style="display:none">
      <form id="pwLoginForm">
        <label>Email / Mobile / Username</label><input name="id" id="pwIdInp" required autocomplete="username" placeholder="अपना Email, मोबाइल या Username">
        <div class="role-detect-pill" id="pwRolePill"></div>
        <label>पासवर्ड</label><input name="password" type="password" required autocomplete="current-password" placeholder="अपना पासवर्ड डालें">
        ${fld('referralCode', '🎁 Referral Code (वैकल्पिक — ₹5 = 50 Coins)', getSavedRefCode(), 'text', 'maxlength="24" placeholder="अगर किसी ने शेयर किया हो"')}
        <button type="submit" class="btn block">Login करें</button>
      </form>
    </div>
    <div id="otpLoginPane" style="display:none">
      <div id="otpStep1">
        <label>आपका Gmail / Email *</label>
        <input id="otpEmailInp" type="email" placeholder="example@gmail.com">
        <div class="role-detect-pill" id="otpRolePill"></div>
        <button type="button" class="btn block" id="btnSendOtp">📩 Email पर OTP भेजें</button>
      </div>
      <div id="otpStep2" style="display:none;margin-top:10px">
        <div class="verified-pill" id="otpSentBadge">📩 OTP भेजा गया</div>
        <label>6-अंकों का OTP कोड *</label>
        <input id="otpCodeInp" type="text" inputmode="numeric" maxlength="6" placeholder="123456">
        <button type="button" class="btn block" id="btnVerifyOtp">✅ OTP वेरीफाई करें</button>
        <button type="button" class="btn ghost block" style="margin-top:8px" id="btnOtpBack">Email बदलें</button>
      </div>
    </div>
    <p class="mut" style="text-align:center;margin-bottom:0;margin-top:12px">नए छात्र हैं? <a href="#" data-reg>Student Registration करें</a></p>`;
  }

  function wireLoginEvents(root, closeCurrent = null) {
    attachRoleDetector($('#pwIdInp', root), $('#pwRolePill', root));
    attachRoleDetector($('#otpEmailInp', root), $('#otpRolePill', root));

    const pwF = $('#pwLoginForm', root);
    pwF.addEventListener('submit', async (e) => {
      e.preventDefault();
      const b = $('button[type=submit]', pwF); if (b) b.disabled = true;
      try {
        const d = Object.fromEntries(new FormData(pwF));
        if (d.referralCode) try { localStorage.setItem('bbcc_ref_code', String(d.referralCode).trim().toUpperCase()); } catch { }
        handleAuthResponse(await api('/login', { method: 'POST', body: { id: d.id, password: d.password } }), closeCurrent);
      } catch (er) { toast(er.message, 'err'); }
      finally { if (b) b.disabled = false; }
    });

    const tPw = $('#tabPwBtn', root), tWa = $('#tabWaOtpBtn', root), tOtp = $('#tabOtpBtn', root);
    const pPw = $('#pwLoginPane', root), pWa = $('#waOtpLoginPane', root), pOtp = $('#otpLoginPane', root);
    const setLoginTab = (mode) => {
      tPw.classList.toggle('on', mode === 'pw');
      if (tWa) tWa.classList.toggle('on', mode === 'wa');
      tOtp.classList.toggle('on', mode === 'otp');
      pPw.style.display = mode === 'pw' ? 'block' : 'none';
      if (pWa) pWa.style.display = mode === 'wa' ? 'block' : 'none';
      pOtp.style.display = mode === 'otp' ? 'block' : 'none';
    };
    tPw.onclick = () => setLoginTab('pw');
    if (tWa) tWa.onclick = () => setLoginTab('wa');
    tOtp.onclick = () => setLoginTab('otp');

    let activeWaPhone = '';
    if ($('#btnSendWaOtp', root)) {
      $('#btnSendWaOtp', root).onclick = async () => {
        const ph = ($('#waOtpPhoneInp', root).value || '').replace(/\D/g, '').slice(-10);
        if (!/^\d{10}$/.test(ph)) return toast('सही 10 अंकों का मोबाइल नंबर लिखें', 'err');
        const b = $('#btnSendWaOtp', root); b.disabled = true; b.textContent = 'भेजा जा रहा है...';
        const al = $('#waOtpBusyAlert', root);
        if (al) al.style.display = 'none';
        try {
          const r = await api('/wa-otp/send', { method: 'POST', body: { phone: ph } });
          activeWaPhone = ph;
          $('#waOtpStep1', root).style.display = 'none';
          $('#waOtpStep2', root).style.display = 'block';
          $('#waOtpSentBadge', root).textContent = '📲 WhatsApp OTP भेजा गया: ' + ph;
          toast(r.message || 'OTP भेज दिया गया ✅', 'ok');
        } catch (er) {
          toast(er.message, 'err');
          if (al) {
            al.innerHTML = `${esc(er.message)} <button type="button" class="btn sm" style="margin-top:6px" id="btnGoEmailOtp">📧 Email OTP से Login करें</button>`;
            al.style.display = 'block';
            const eb = $('#btnGoEmailOtp', al);
            if (eb) eb.onclick = () => setLoginTab('otp');
          }
        } finally { b.disabled = false; b.textContent = '📲 WhatsApp पर OTP भेजें'; }
      };
    }
    if ($('#btnWaOtpBack', root)) $('#btnWaOtpBack', root).onclick = () => { $('#waOtpStep2', root).style.display = 'none'; $('#waOtpStep1', root).style.display = 'block'; };
    if ($('#btnVerifyWaOtp', root)) {
      $('#btnVerifyWaOtp', root).onclick = async () => {
        const otp = ($('#waOtpCodeInp', root).value || '').trim();
        if (!/^\d{4,8}$/.test(otp)) return toast('सही OTP कोड डालें', 'err');
        const b = $('#btnVerifyWaOtp', root); b.disabled = true; b.textContent = 'जाँच हो रही है...';
        try {
          const r = await api('/wa-otp/verify', { method: 'POST', body: { phone: activeWaPhone, otp } });
          handleAuthResponse(r, closeCurrent);
        } catch (er) { toast(er.message, 'err'); }
        finally { b.disabled = false; b.textContent = '✅ WhatsApp OTP वेरीफाई करें'; }
      };
    }

    let activeOtpEmail = '';
    $('#btnSendOtp', root).onclick = async () => {
      const email = ($('#otpEmailInp', root).value || '').trim().toLowerCase();
      if (!/^\S+@\S+\.\S+$/.test(email)) return toast('सही Email पता लिखें', 'err');
      const b = $('#btnSendOtp', root); b.disabled = true; b.textContent = 'भेजा जा रहा है...';
      try {
        const r = await api('/otp/send', { method: 'POST', body: { email } });
        activeOtpEmail = email;
        $('#otpStep1', root).style.display = 'none';
        $('#otpStep2', root).style.display = 'block';
        $('#otpSentBadge', root).textContent = '📩 OTP भेजा गया: ' + email;
        toast(r.message || 'OTP भेज दिया गया ✅', 'ok');
      } catch (er) { toast(er.message, 'err'); }
      finally { b.disabled = false; b.textContent = '📩 Email पर OTP भेजें'; }
    };
    $('#btnOtpBack', root).onclick = () => { $('#otpStep2', root).style.display = 'none'; $('#otpStep1', root).style.display = 'block'; };
    $('#btnVerifyOtp', root).onclick = async () => {
      const otp = ($('#otpCodeInp', root).value || '').trim();
      if (!/^\d{4,8}$/.test(otp)) return toast('सही OTP कोड डालें', 'err');
      const b = $('#btnVerifyOtp', root); b.disabled = true; b.textContent = 'जाँच हो रही है...';
      try {
        const r = await api('/otp/verify', { method: 'POST', body: { email: activeOtpEmail, otp } });
        handleAuthResponse(r, closeCurrent);
      } catch (er) { toast(er.message, 'err'); }
      finally { b.disabled = false; b.textContent = '✅ OTP वेरीफाई करें'; }
    };

    $('[data-reg]', root).onclick = (e) => {
      e.preventDefault();
      if (closeCurrent) closeCurrent.remove();
      registerSheet();
    };
    if (gsiReady) google.accounts.id.prompt();
    setTimeout(drawGbtn, 50);
  }

  function loginSheet(titleNote = '') {
    loadGsi();
    const ov = sheet(buildLoginMarkup(titleNote));
    wireLoginEvents(ov, ov);
  }
  function registerSheet() {
    const ov = sheet(`<h3>🎓 Student Registration</h3><p class="mut">अपनी जानकारी भरें, आपका Roll No. अपने-आप बन जाएगा।</p><form>${stuFields({}, { pw: 'req', reqAll: true })}${fld('referralCode', '🎁 Referral Code (वैकल्पिक — ₹5 = 50 BBCC Coins)', getSavedRefCode(), 'text', 'maxlength="24" placeholder="जैसे: BBCC12AB"')}<button type="submit" class="btn block">Register करें</button></form>
    <p class="mut" style="text-align:center;margin-bottom:0">पहले से रजिस्टर हैं? <a href="#" data-log>Login</a></p>`);
    onForm(ov, async (d) => loggedIn(await api('/register', { method: 'POST', body: d })));
    $('[data-log]', ov).onclick = (e) => { e.preventDefault(); ov.remove(); loginSheet(); };
  }
  function setupSheet() {
    const ov = sheet(`<h3>🛡️ पहला Admin बनाएं</h3><p class="mut">यह सिर्फ एक बार होगा। इसी से आप पूरा सिस्टम चलाएंगे।</p><form>
    ${fld('name', 'आपका नाम *', '', 'text', 'required')}${fld('username', 'Username * (अंग्रेज़ी में, जैसे admin)', '', 'text', 'required pattern="[A-Za-z0-9_.]{3,40}" autocapitalize="none"')}
    ${fld('password', 'पासवर्ड * (कम से कम 6 अक्षर)', '', 'password', 'required minlength="6"')}<button type="submit" class="btn block">Admin बनाएं</button></form>`);
    onForm(ov, async (d) => loggedIn(await api('/setup', { method: 'POST', body: d })));
  }
  const DEFAULT_APK_URL = 'https://github.com/BBCCSKILLHUB/Bbcc-project/releases/download/signed-latest/bbcc-app-signed.apk';
  function getAppReleaseInfo() {
    const rel = (S.cfg && S.cfg.appRelease) || {};
    const playStoreUrl = String(rel.playStoreUrl || '').trim();
    const indusUrl = String(rel.indusUrl || '').trim();
    const apkUrl = DEFAULT_APK_URL;
    return {
      version: rel.version || 'v1.0.1',
      notes: rel.notes || 'BBCC Skill Hub Official Android App (Live Sync)',
      apkUrl,
      indusUrl,
      playStoreUrl,
      downloadUrl: playStoreUrl || apkUrl,
      isPlayStore: Boolean(playStoreUrl)
    };
  }
  function triggerDirectApkDownload() {
    const rel = getAppDownloadInfoSafe();
    const a = document.createElement('a');
    a.href = rel.downloadUrl;
    if (rel.isPlayStore) {
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
    } else {
      a.download = 'bbcc-app.apk';
    }
    document.body.appendChild(a);
    a.click();
    a.remove();
    toast(rel.isPlayStore ? 'Play Store खुल रहा है 📲' : `BBCC Android App (${rel.version}) डाउनलोड शुरू हो गया है 📲`, 'ok');
  }
  function getAppDownloadInfoSafe() {
    return getAppReleaseInfo();
  }
  function handleInstallClick() {
    triggerDirectApkDownload();
  }

  // ------------------------------------------------------------ Admission Enquiry Form & Popup
  function buildEnquiryFormHtml(isModal = false) {
    return `
    ${isModal ? '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px"><h3 style="margin:0;color:var(--blue)">📩 Admission Enquiry Form</h3><button type="button" class="pill-btn" data-close-enq>✕</button></div>' : ''}
    <p class="mut" style="margin-top:0">अपनी जानकारी भरें — Submit के बाद Preview देखकर Confirm करें।</p>
    <form class="enqFormEl">
      <div class="enquiry-grid">
        <div><label>छात्र / अभिभावक का नाम *</label><input name="name" required maxlength="80" placeholder="अपना पूरा नाम लिखें"></div>
        <div><label>मोबाइल नंबर (10 अंकों का) *</label><input name="phone" type="tel" required inputmode="numeric" maxlength="10" pattern="\\d{10}" placeholder="10-digit mobile number"></div>
      </div>
      <div class="enquiry-grid">
        <div>
          <label>Class / Course चुनें *</label>
          <select name="studentClass" required>
            <option value="EXAM POWER HUB COURSE">EXAM POWER HUB COURSE</option>
            <option value="BSEB Class 10th (Matric)">BSEB Class 10th (Matric)</option>
            <option value="BSEB Class 9th">BSEB Class 9th</option>
            <option value="BSEB Class 12th Arts">BSEB Class 12th Arts</option>
            <option value="Class 1st to 8th">Class 1st to 8th (Foundation)</option>
            <option value="B.A.">B.A. (Graduation)</option>
            <option value="Crash Course Batch">क्रैश कोर्स महासंग्राम बैच</option>
            <option value="Computer Course (DCA / ADCA)">Computer Course (DCA / ADCA)</option>
            <option value="General Admission Enquiry">अन्य / सामान्य जानकारी</option>
          </select>
        </div>
        <div>
          <label>Session Year चुनें *</label>
          <select name="sessionYear" required>
            <option value="2026-2027" selected>2026-2027</option>
            <option value="2027-2028">2027-2028</option>
            <option value="2025-2026">2025-2026</option>
          </select>
        </div>
      </div>
      <label>पूरा पता (Address) *</label>
      <input name="address" required maxlength="250" placeholder="गांव / मोहल्ला, पोस्ट, जिला">
      <label>आपका संदेश / सवाल (वैकल्पिक)</label>
      <textarea name="message" rows="2" maxlength="350" placeholder="बैच का समय, फीस या एडमिशन की जानकारी पूछें..."></textarea>
      <button type="submit" class="btn block">✅ Submit</button>
    </form>
    <div class="enqResultEl" style="display:none;margin-top:14px;padding:14px;border-radius:14px;background:rgba(52,211,153,.12);border:1px solid rgba(52,211,153,.4)"></div>
  `;
  }

  function bindEnquiryContainer(container, ov) {
    const form = $('.enqFormEl', container);
    const resBox = $('.enqResultEl', container);
    if (!form) return;
    if (ov && $('[data-close-enq]', container)) {
      $('[data-close-enq]', container).onclick = () => ov.close();
    }
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const payload = Object.fromEntries(new FormData(form));
      const pv = sheet(`<h3>📋 Enquiry Preview &amp; Confirm</h3>
      <p class="mut" style="font-size:.8rem">कृपया अपनी जानकारी जाँच लें — अगर कुछ बदलना हो तो <b>Edit</b> दबाएं, वरना <b>Final Submit</b> करें:</p>
      ${kv([
        ['नाम', payload.name],
        ['मोबाइल नंबर', payload.phone],
        ['Class / Course', payload.studentClass],
        ['Session Year', payload.sessionYear],
        ['पता (Address)', payload.address],
        ['संदेश', payload.message || 'Admission inquiry']
      ])}
      <div class="two">
        <button type="button" class="btn ghost" id="enqPrevEdit">✏️ Edit करें</button>
        <button type="button" class="btn" id="enqPrevConfirm">✅ Confirm &amp; Final Submit</button>
      </div>`, true);
      $('#enqPrevEdit', pv).onclick = () => pv.close();
      $('#enqPrevConfirm', pv).onclick = async () => {
        const b = $('#enqPrevConfirm', pv);
        b.disabled = true; b.textContent = '⏳ Submit हो रहा है...';
        try {
          const res = await api('/enquiry', { method: 'POST', body: payload });
          pv.close();
          form.reset();
          resBox.style.display = 'block';
          resBox.innerHTML = `<div style="font-weight:700;color:#6ee7b7">✅ ${esc(res.message)}</div>
          <div class="mut" style="font-size:.8rem;margin-top:4px">📲 आपके WhatsApp (${esc(payload.phone)}) पर कन्फ़र्मेशन व 1/2 विकल्प भेज दिए गए हैं।</div>
          <div style="margin-top:8px"><button type="button" class="btn sm" data-open-bh-enq>🤖 BHARTI से तुरंत बात करें</button></div>`;
          if ($('[data-open-bh-enq]', resBox)) $('[data-open-bh-enq]', resBox).onclick = () => openBhartiChat();
          toast('Enquiry Final Submit हो गई ✅', 'ok');
        } catch (er) {
          toast(er.message, 'err');
          b.disabled = false; b.textContent = '✅ Confirm & Final Submit';
        }
      };
    });
  }

  function openEnquiryPopup() {
    const ov = sheet(buildEnquiryFormHtml(true), true);
    bindEnquiryContainer(ov, ov);
  }

  // ------------------------------------------------------------ website index page (public visitors)
  async function websiteHome(autoPopup = true) {
    document.body.classList.add('site-mode');
    document.title = 'bbcc skill hub.com — Bal Bharti Coaching Center | Santosh Sir (Director & Admin)';
    clearInterval(sliderTimer);
    const site = S.cfg.site || {};
    const st = S.cfg.stats || { students: 0, teachers: 0, library: 0 };
    const loggedInName = S.user ? esc(S.user.name.split(' ')[0]) : '';
    const slides = Array.isArray(site.slides) && site.slides.length ? site.slides : [];
    const courses = Array.isArray(site.courses) ? site.courses : [];
    const founder = site.founder || {};
    const directors = Array.isArray(site.directors) ? site.directors : [];
    const logoUrl = site.logoUrl || '/logo.png';

    const relInfo = getAppReleaseInfo();
    const apkAttr = relInfo.isPlayStore ? 'target="_blank" rel="noopener noreferrer"' : 'download="bbcc-app.apk"';

    app.innerHTML = `
    <div class="site-notice">${esc(site.noticeText || '📢 Admissions Open 2026-27 • Help Desk: BHARTI Chat')}</div>
    ${getSavedRefCode() ? `<div style="background:linear-gradient(90deg,rgba(245,197,66,.22),rgba(56,189,248,.18));border-bottom:1px solid rgba(245,197,66,.5);padding:10px 14px;display:flex;align-items:center;justify-content:center;gap:10px;flex-wrap:wrap;text-align:center">
      <span>🎁 <b>Referral Invite (${esc(getSavedRefCode())}):</b> ऐप डाउनलोड व लॉगिन करने पर तुरंत <b>50 BBCC Coins (₹5)</b> पाएँ!</span>
      <a class="btn sm" id="wRefInstallBtn" href="${esc(relInfo.downloadUrl)}" ${apkAttr}>📲 Download Android App</a>
      <button type="button" class="btn ghost sm" id="wRefRegBtn">🎓 Register करें</button>
    </div>` : ''}
    <header class="site-nav">
      <a href="/" class="site-nav-brand">
        <img src="${esc(logoUrl)}" alt="BBCC Logo" onerror="this.src='/icons/icon-192.png'">
        <div><b>${esc(site.boardTitle || 'BBCC SKILL HUB')}</b><small>${esc(site.boardSubTitle || 'Bal Bharti Coaching Center')}</small></div>
      </a>
      <nav class="site-links">
        <a href="#promotions">Promotions</a>
        <a href="#elibrary">📚 E-Library</a>
        <a href="#courses">Courses</a>
        <a href="#director">Director</a>
        <a href="#enquiry">Enquiry</a>
      </nav>
      <div class="site-actions">
        <button class="btn site-btn-sm" id="wBhartiTop" style="padding-left:6px"><img src="/bharti-avatar.jpg" alt="BHARTI" style="width:22px;height:22px;border-radius:50%;object-fit:cover;border:1px solid #1a1200"> BHARTI</button>
        <a href="#elibrary" class="btn ghost site-btn-sm">📚 E-Library</a>
        <a class="btn ghost site-btn-sm" id="wInstallTop" href="${esc(relInfo.downloadUrl)}" ${apkAttr}>📲 Download Android App</a>
        ${S.user
        ? `${hasAnyMenuPerm() ? '<button class="pill-btn gear" id="wGearTop" title="Menu">☰ Menu</button>' : ''}<button class="btn site-btn-sm" id="wDash">📊 ${loggedInName}</button><button class="btn red site-btn-sm" id="wLogout">Logout</button>`
        : `<button class="btn ghost site-btn-sm" id="wRegTop">🎓 Register</button><button class="btn site-btn-sm" id="wLoginTop">🔐 Login</button>`}
      </div>
    </header>

    <main class="site-wrap">
      <!-- 1. DIRECTOR & COACHING PROMOTIONAL SLIDER -->
      <section class="promo-slider" id="promotions">
        <button class="slider-arrow prev" id="slidePrev" aria-label="Previous slide">‹</button>
        <button class="slider-arrow next" id="slideNext" aria-label="Next slide">›</button>
        <div class="promo-track" id="promoTrack">
          ${slides.map((sl, idx) => `
            <div class="promo-slide">
              <div>
                ${sl.badge ? `<span class="slide-badge">${esc(sl.badge)}</span>` : ''}
                ${idx === 0 ? `<h1>${esc(sl.title)}</h1>` : `<h2>${esc(sl.title)}</h2>`}
                <p class="lead">${esc(sl.desc)}</p>
                <div class="site-cta-row">
                  <button class="btn" data-slide-cta="${idx}">${esc(sl.ctaText || '🎓 Admission / Enquiry')}</button>
                  <a class="btn ghost" href="${esc(relInfo.downloadUrl)}" ${apkAttr}>📲 Download Android App (${esc(relInfo.version)})</a>
                  ${relInfo.indusUrl ? `<a class="btn ghost" href="${esc(relInfo.indusUrl)}" target="_blank" rel="noopener noreferrer">📱 Indus Appstore ↗</a>` : ''}
                  <a class="btn ghost" href="#elibrary">📚 E-Library देखें</a>
                </div>
              </div>
              <div class="slide-dir-wrap">
                ${sl.personName
            ? `<img class="slide-dir-img" src="${esc(sl.imageUrl || '/santosh_sir.jpeg')}" alt="${esc(sl.personName)}" onerror="this.src='/icons/icon-192.png'">
                     <h3 style="margin:12px 0 2px;color:var(--gold)">${esc(sl.personName)}</h3>
                     ${sl.personRole ? `<span class="mut">${esc(sl.personRole)}</span>` : ''}`
            : `<img class="slide-banner-img" src="${esc(sl.imageUrl || '/data/banners/bbcc_special_offer_banner.svg')}" alt="${esc(sl.title)}" onerror="this.src='/santosh_sir.jpeg'">`}
              </div>
            </div>
          `).join('')}
        </div>
        <div class="slider-dots" id="sliderDots">
          ${slides.map((_, idx) => `<button class="${idx === 0 ? 'on' : ''}" data-idx="${idx}" aria-label="Slide ${idx + 1}"></button>`).join('')}
        </div>
      </section>

      <!-- 2. EDITABLE STATS & LIVE HELP BAR -->
      <div class="site-stats">
        <div class="site-stat-box"><b>${esc(st.students)}</b><span>🎓 Registered Students</span></div>
        <div class="site-stat-box"><b>${esc(st.teachers)}</b><span>👨‍🏫 Expert Faculty</span></div>
        <div class="site-stat-box"><b>${esc(st.library)}</b><span>📚 E-Library Materials</span></div>
        <div class="site-stat-box" id="wStatBharti" style="cursor:pointer;border-color:rgba(245,197,66,.45)"><b>🤖 BHARTI</b><span>💬 Live Help &amp; Chat</span></div>
      </div>

      <!-- 3. PUBLIC E-LIBRARY & E-BOOK SERIES SHOWCASE (LOCKED FOR GUESTS — CLICK TO LOGIN/UNLOCK) -->
      <section class="site-sec" id="elibrary">
        <div class="site-sec-head">
          <div>
            <h2>📚 Digital E-Library &amp; E-Book Series — bbcc skill hub.com</h2>
            <p>सभी अध्ययन नोट्स, PDF बुक्स और Day-Wise सीरीज़ — खोलने या अनलॉक करने के लिए क्लिक करें 🔒</p>
          </div>
          ${S.user
        ? `<button class="btn sm" id="wOpenFullLib">📚 अपनी Library खोलें</button>`
        : `<button class="btn sm" id="wLibLoginBtn">🔐 Login कर अनलॉक करें</button>`}
        </div>
        <div id="pubMagicSeriesWrap"></div>
        <div class="lib-pub-grid" id="pubLibGrid">
          <div class="skel"></div><div class="skel"></div><div class="skel"></div>
        </div>
      </section>

      <!-- 4. COURSES & FACILITIES -->
      <section class="site-sec" id="courses">
        <div class="site-sec-head">
          <div>
            <h2>📘 हमारे प्रमुख बैच एवं कोर्सेस (Courses &amp; Facilities)</h2>
            <p>स्कूल, बोर्ड परीक्षा और कंप्यूटर कौशल के लिए विशेष ऑफ़लाइन और डिजिटल बैच</p>
          </div>
        </div>
        <div class="course-grid">
          ${courses.map((c) => `
            <div class="course-card">
              <h3>${esc(c.title)}</h3>
              <p>${esc(c.desc)}</p>
            </div>
          `).join('')}
        </div>
      </section>

      <!-- 5. FOUNDER & DIRECTORS DESK -->
      <section class="site-sec" id="director">
        <div class="site-sec-head">
          <div>
            <h2>${esc(site.deskTitle || '🏛️ Founder, Director & Admin Desk — bbcc skill hub.com')}</h2>
            <p>${esc(site.deskSubTitle || 'संस्थान के Director एवं Admin के नेतृत्व व मार्गदर्शन में डिजिटल शिक्षा')}</p>
          </div>
        </div>
        <div class="director-box">
          <div><img src="${esc(founder.photoUrl || '/santosh_sir.jpeg')}" alt="${esc(founder.name || 'Founder')}" onerror="this.src='/icons/icon-192.png'"></div>
          <div>
            <span class="slide-badge">${esc(founder.badge || '🏛️ Founder & Director Desk')}</span>
            <h2 style="margin:0 0 4px;color:var(--gold)">${esc(founder.name || 'श्री संतोष कुमार (Santosh Sir)')}</h2>
            <p class="mut" style="margin:0 0 12px">${esc(founder.designation || '')}</p>
            <p style="margin:0 0 14px;line-height:1.65;color:#e2e8f0">“${esc(founder.message || '')}”</p>
            <div style="display:flex;gap:10px;flex-wrap:wrap">
              ${founder.address ? `<span class="tag">📍 ${esc(founder.address)}</span>` : ''}
            </div>
          </div>
        </div>
        ${directors.map((d) => `
          <div class="director-box">
            <div><img src="${esc(d.photoUrl || '/santosh_sir.jpeg')}" alt="${esc(d.name)}" onerror="this.src='/icons/icon-192.png'"></div>
            <div>
              <span class="slide-badge">${esc(d.badge || '👔 Director')}</span>
              <h2 style="margin:0 0 4px;color:var(--blue)">${esc(d.name)}</h2>
              <p class="mut" style="margin:0 0 10px">${esc(d.designation || 'Director')}</p>
              ${d.message ? `<p style="margin:0 0 12px;line-height:1.6;color:#e2e8f0">“${esc(d.message)}”</p>` : ''}
              ${d.address ? `<span class="tag">📍 ${esc(d.address)}</span>` : ''}
            </div>
          </div>
        `).join('')}
      </section>

      <!-- 6. DIRECT ENQUIRY FORM -->
      <section class="site-sec" id="enquiry">
        <div class="enquiry-box">
          <div class="site-sec-head" style="margin-bottom:10px">
            <div>
              <h2 style="color:var(--blue)">📩 Admission Enquiry Form (Admin / Director Desk)</h2>
            </div>
          </div>
          <div id="inlineEnqWrap">${buildEnquiryFormHtml(false)}</div>
        </div>
      </section>

      <footer class="site-foot">
        <span>© ${new Date().getFullYear()} bbcc skill hub.com • ${esc(site.boardTitle || 'BBCC SKILL HUB')} — ${esc(site.boardSubTitle || 'Bal Bharti Coaching Center')} (Director &amp; Admin)</span>
        <div class="site-foot-icons">
          <a class="foot-ic-link" href="#" id="wFootHelp">🤖 Help (BHARTI Chat)</a>
          <a class="foot-ic-link" href="#elibrary">📚 E-Library</a>
          <a class="foot-ic-link" href="#" id="wFootLogin">🔐 Login</a>
          <a class="foot-ic-link" href="#" id="wFootEnq">📩 Enquiry</a>
          <a class="foot-ic-link" href="/about">ℹ️ About Us</a>
          <a class="foot-ic-link" href="/terms">📜 Terms</a>
          <a class="foot-ic-link" href="/privacy-policy">🔒 Privacy Policy</a>
        </div>
      </footer>
    </main>
  `;

    // Slider controls
    let curSlide = 0;
    const totalSlides = Math.max(1, slides.length);
    const track = $('#promoTrack');
    const dots = document.querySelectorAll('#sliderDots button');
    function goSlide(idx) {
      curSlide = (idx + totalSlides) % totalSlides;
      if (track) track.style.transform = `translateX(-${curSlide * 100}%)`;
      dots.forEach((d, i) => d.classList.toggle('on', i === curSlide));
    }
    $('#slidePrev').onclick = () => goSlide(curSlide - 1);
    $('#slideNext').onclick = () => goSlide(curSlide + 1);
    dots.forEach((d) => { d.onclick = () => goSlide(Number(d.dataset.idx)); });
    document.querySelectorAll('[data-slide-cta]').forEach((b) => {
      b.onclick = () => {
        const i = Number(b.dataset.slideCta);
        if (i === 0) registerSheet();
        else if (i === 1) openEnquiryPopup();
        else handleInstallClick();
      };
    });
    if (totalSlides > 1) sliderTimer = setInterval(() => goSlide(curSlide + 1), 4500);

    // Header & Footer buttons
    $('#wBhartiTop').onclick = () => openBhartiChat();
    if ($('#wRefRegBtn')) $('#wRefRegBtn').onclick = () => registerSheet();
    if ($('#wStatBharti')) $('#wStatBharti').onclick = () => openBhartiChat();
    if ($('#wGearTop')) $('#wGearTop').onclick = () => { location.hash = '#/menu'; shell(); go(); };
    if ($('#wDash')) $('#wDash').onclick = () => { location.hash = '#/dash'; shell(); go(); };
    if ($('#wLogout')) $('#wLogout').onclick = () => logout();
    if ($('#wLoginTop')) $('#wLoginTop').onclick = () => loginSheet();
    if ($('#wRegTop')) $('#wRegTop').onclick = registerSheet;
    if ($('#wOpenFullLib')) $('#wOpenFullLib').onclick = () => { location.hash = '#/library'; shell(); go(); };
    if ($('#wLibLoginBtn')) $('#wLibLoginBtn').onclick = () => { S.pendingAction = 'library'; loginSheet('E-Library खोलने के लिए लॉगिन करें'); };
    $('#wFootLogin').onclick = (e) => { e.preventDefault(); S.user ? (location.hash = '#/dash', shell(), go()) : loginSheet(); };
    $('#wFootEnq').onclick = (e) => { e.preventDefault(); openEnquiryPopup(); };
    if ($('#wFootHelp')) $('#wFootHelp').onclick = (e) => { e.preventDefault(); openBhartiChat(); };

    bindEnquiryContainer($('#inlineEnqWrap'), null);
    loadPublicLibraryGrid();
    if ($('#wBhartiTop')) $('#wBhartiTop').style.display = S.user ? 'none' : '';
    ensureBhartiFab(!S.user);
    ensureWaFab(false);

    // Auto pop-up Enquiry Form on Website Open (once per session)
    if (autoPopup && !S.user) {
      let shown = false;
      try { shown = sessionStorage.getItem('bbcc_enq_popup') === '1'; } catch (e) { }
      if (!shown) {
        try { sessionStorage.setItem('bbcc_enq_popup', '1'); } catch (e) { }
        setTimeout(() => { if (!document.querySelector('.ov')) openEnquiryPopup(); }, 550);
      }
    }

    loadGsi();
  }

  async function loadPublicLibraryGrid() {
    const grid = $('#pubLibGrid');
    const magicWrap = $('#pubMagicSeriesWrap');
    if (!grid) return;
    try {
      const data = await api('/public/library');
      S.pubLib = data;
      const seriesList = data.series || [];
      const booksList = data.books || [];

      if (magicWrap) {
        if (seriesList.length > 0) {
          const names = seriesList.slice(0, 2).map((s) => esc(s.title)).join(' • ');
          magicWrap.innerHTML = `<div class="magic-banner" id="pubMagicClick">
          <div>
            <span class="magic-spark-pill">✨ LIVE E-BOOK SERIES चल रही है</span>
            <h3 style="margin:6px 0 2px;color:#fef08a">${names}${seriesList.length > 2 ? ` (+${seriesList.length - 2} और)` : ''}</h3>
            <div class="mut" style="font-size:.82rem">📁 फ़ाइल/फ़ोल्डर-वाइज़ Day-by-Day नोट्स और स्टडी मटेरियल अभी खोलें ✨</div>
          </div>
          <span class="btn sm">${S.user ? '📂 अभी खोलें ➔' : '🔐 अनलॉक करें ➔'}</span>
        </div>`;
          $('#pubMagicClick').onclick = () => {
            if (!S.user) { S.pendingAction = 'library'; loginSheet('चल रही E-Book Series खोलने के लिए पहले Login करें'); return; }
            location.hash = '#/library'; shell(); go();
          };
        } else {
          magicWrap.innerHTML = '';
        }
      }

      const cards = [];
      seriesList.forEach((s) => cards.push({ type: 'series', doc: s }));
      booksList.forEach((b) => cards.push({ type: 'library', doc: b }));

      if (cards.length === 0) {
        grid.innerHTML = '<div class="empty" style="grid-column:1/-1"><big>📚</big>अभी E-Library में कोई बुक या सीरीज़ अपलोड नहीं की गई है।</div>';
        return;
      }

      grid.innerHTML = cards.map(({ type, doc }) => {
        const price = Number(doc.price) || 0;
        const isFree = price <= 0;
        const unlocked = S.user && (
          S.user.role !== 'student' ||
          isFree ||
          (type === 'library' && (S.user.unlockedLibrary || []).includes(doc.id)) ||
          (type === 'series' && (S.user.unlockedSeries || []).includes(doc.id))
        );
        const badge = unlocked
          ? '<span class="tag open">🔓 Unlocked</span>'
          : `<span class="tag lock">🔒 Locked${price > 0 ? ' • ₹' + price : ' • Login करें'}</span>`;
        const icon = type === 'series' ? '📁' : '📕';
        return `
        <div class="lib-pub-card${type === 'series' ? ' magic-series' : ''}" data-pub-type="${type}" data-pub-id="${esc(doc.id)}">
          <div class="lib-pub-top">
            <div class="lib-pub-cover">${doc.coverUrl ? `<img src="${esc(doc.coverUrl)}" alt="" style="width:100%;height:100%;object-fit:cover;border-radius:11px">` : icon}</div>
            <div style="min-width:0;flex:1">
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:4px">
                ${type === 'series' ? '<span class="magic-spark-pill">✨ LIVE SERIES</span>' : ''}
                <span style="font-size:.72rem;color:var(--blue);font-weight:700">${type === 'series' ? `📂 ${doc.daysCount || 0} FILES / DAYS` : esc(doc.subject || 'PDF / E-BOOK')}</span>
              </div>
              <b style="display:block;font-size:.98rem;margin-bottom:4px">${esc(doc.title)}</b>
              <div class="mut" style="font-size:.78rem;line-height:1.4">${esc(doc.description || 'खोलने के लिए क्लिक करें')}</div>
            </div>
          </div>
          <div class="lib-pub-foot">
            ${badge}
            <span style="font-size:.8rem;color:var(--gold);font-weight:700">${unlocked ? 'पढ़ें ➔' : 'लॉगिन / अनलॉक ➔'}</span>
          </div>
        </div>
      `;
      }).join('');

      grid.querySelectorAll('.lib-pub-card').forEach((el) => {
        el.onclick = () => {
          if (!S.user) {
            S.pendingAction = 'library';
            loginSheet('यह E-Book / नोट्स पढ़ने के लिए पहले Login या रजिस्टर करें');
            return;
          }
          location.hash = '#/library';
          shell();
          go();
        };
      });
    } catch (e) {
      grid.innerHTML = `<div class="empty" style="grid-column:1/-1">${esc(e.message)}</div>`;
    }
  }

  // ------------------------------------------------------------ app logged-out home (installed PWA: auto full-screen Web App Login)
  function home() {
    clearInterval(sliderTimer);
    ensureBhartiFab(false);
    document.body.classList.remove('site-mode');
    const site = S.cfg.site || {};
    app.innerHTML = `<div class="app-auth-screen">
    <div style="text-align:center;margin-bottom:16px">
      <img src="${esc(site.logoUrl || '/icons/icon-192.png')}" alt="BBCC" style="width:76px;height:76px;border-radius:22px;box-shadow:0 10px 30px rgba(245,197,66,.3)" onerror="this.src='/icons/icon-192.png'">
      <h2 style="margin:10px 0 2px;color:var(--gold)">${esc(site.boardTitle || 'BBCC SKILL HUB')}</h2>
      <p class="mut" style="margin:0">${esc(site.boardSubTitle || 'Bal Bharti Coaching Center App')}</p>
    </div>
    <div class="app-auth-card" id="appLoginCard">
      ${buildLoginMarkup()}
      ${S.cfg.needSetup ? '<button type="button" class="btn ghost block" id="bSetup" style="margin-top:12px">🛡️ पहला Admin बनाएं</button>' : ''}
    </div>
    <button type="button" class="pill-btn" id="appWebToggle" style="margin-top:14px">🌐 Coaching Website देखें</button>
  </div>`;
    loadGsi();
    wireLoginEvents($('#appLoginCard'), null);
    if ($('#bSetup')) $('#bSetup').onclick = setupSheet;
    $('#appWebToggle').onclick = () => websiteHome(false);
    if (S.cfg.needSetup) setTimeout(setupSheet, 350);
  }

  function getThemeCoinMeta() {
    const th = typeof pickAutoTheme === 'function' ? pickAutoTheme() : { id: 'xmas', label: '🎄 Christmas Day' };
    const map = {
      xmas: ['🎄', 'Christmas'],
      makar: ['🪁', 'Sankranti'],
      republic: ['🇮🇳', '26 Jan'],
      saraswati: ['🌼', 'Saraswati'],
      shivratri: ['🔱', 'Shivratri'],
      holi: ['🎨', 'Holi'],
      navratri: ['🌺', 'Navratri'],
      independence: ['🇮🇳', '15 Aug'],
      rakhi: ['🦚', 'Rakhi'],
      durga: ['🪔', 'Durga Puja'],
      diwali: ['✨', 'Diwali'],
      spring: ['🌸', 'Spring'],
      summer: ['☀️', 'Summer'],
      monsoon: ['🌧️', 'Monsoon'],
      autumn: ['🍂', 'Autumn'],
      winter: ['❄️', 'Winter']
    };
    return map[th.id] || ['✨', 'BBCC'];
  }
  function getThemeCelebrationText() {
    const th = typeof pickAutoTheme === 'function' ? pickAutoTheme() : { id: 'xmas', label: '🎄 Christmas Day' };
    const map = {
      xmas: '🎄 Merry Christmas! ✨',
      newyear: '🎉 Happy New Year!',
      makar: '🪁 Happy Makar Sankranti!',
      republic: '🇮🇳 Happy Republic Day!',
      saraswati: '🌼 Happy Saraswati Puja!',
      shivratri: '🔱 Har Har Mahadev!',
      holi: '🎨 Happy Holi Celebration!',
      navratri: '🌺 Shubh Navratri!',
      independence: '🇮🇳 Happy Independence Day!',
      rakhi: '🦚 Happy Janmashtami & Rakhi!',
      durga: '🪔 Shubh Durga Puja!',
      diwali: '✨ Happy Diwali & Chhath!',
      spring: '🌸 Happy Spring!',
      summer: '☀️ Summer Vibes!',
      monsoon: '🌧️ Happy Monsoon!',
      autumn: '🍂 Shubh Sharad!',
      winter: '❄️ Happy Winter!'
    };
    return map[th.id] || (th.label || '🎉 BBCC Celebration!');
  }
  function coinBadgeHtml(imgUrl, altText, fallbackText, extraCls = '') {
    const [emo, shortLbl] = getThemeCoinMeta();
    return `<div class="coin-logo ${extraCls}" title="${esc(altText)}">
      <span class="coin-ring" aria-hidden="true"></span>
      <div class="coin-flip">
        <div class="coin-face coin-front">
          ${imgUrl ? `<img src="${esc(imgUrl)}" alt="${esc(altText)}" onerror="this.style.display='none';if(this.nextElementSibling)this.nextElementSibling.style.display='block'">` : ''}
          <span class="coin-init" style="${imgUrl ? 'display:none' : ''}">${esc(fallbackText)}</span>
        </div>
        <div class="coin-face coin-back">
          <span class="coin-emo">${emo}</span>
          <small>${esc(shortLbl)}</small>
        </div>
      </div>
    </div>`;
  }
  // ------------------------------------------------------------ logged-in shell & router
  function shell() {
    clearInterval(sliderTimer);
    document.body.classList.remove('site-mode');
    const r = S.user.role;
    const isTopDesk = r === 'admin' || r === 'director';
    const isStu = r === 'student';
    document.documentElement.classList.toggle('desk-app-mode', isTopDesk);
    document.documentElement.classList.add('stu-light-mode');
    document.body.classList.add('stu-light-mode');
    const tcMeta = document.querySelector('meta[name="theme-color"]');
    if (tcMeta) tcMeta.setAttribute('content', '#ffffff');
    document.body.classList.remove('no-tabs');
    const site = S.cfg.site || {};
    const navKeys = getNavKeys(S.user);
    const leftMenuBtn = hasAnyMenuPerm() ? `<button class="dash-menu-trigger" id="adminMenuBtn" title="Menu" style="padding:6px 10px;font-size:.82rem">${ic('menu')} <span>Menu</span></button>` : '';
    const refreshBtn = `<button class="pill-btn" id="hdrRefreshBtn" title="App / Website Refresh करें">${ic('refresh')}</button>`;
    const bellNoticesToday = (isStu && Array.isArray(S.user.autoNotices)) ? S.user.autoNotices.filter((n) => isTodayIst(n.createdAt)) : [];
    const bellCnt = (isStu ? ((S.user.specialNotice ? 1 : 0) + Math.min(9, bellNoticesToday.length) + (Number(S.user.offlineDueFee) > 0 ? 1 : 0)) : 0);
    const bellBtn = `<button class="bell-btn" id="hdrBellBtn" title="Notifications &amp; Alerts">${ic('bell')}${bellCnt > 0 ? `<span class="bell-dot">${bellCnt}</span>` : ''}</button>`;
    const leftLogo = '';
    const teamSlides = [
      { photoUrl: site.logoUrl || '/icons/icon-192.png', name: site.boardTitle || 'BBCC Logo' },
      ...(Array.isArray(S.cfg.teamPhotos) ? S.cfg.teamPhotos : [])
    ].filter((x) => x && x.photoUrl);
    const rightBbccLogo = `<a href="#/profile" class="stu-prof-hdr-btn" title="My Profile"><span class="stu-prof-hdr-av">${S.user.photoUrl ? `<img src="${esc(S.user.photoUrl)}" alt="${esc(S.user.name)}">` : esc(init(S.user.name || 'P'))}</span><span>${isStu ? 'Profile' : esc(ROLE[r] || 'Profile')}</span></a>`;
    const brandLogoUrl = site.logoUrl || '/icons/icon-192.png';
    const brandTitleTxt = site.boardTitle || 'BBCC SKILL HUB';
    const wishLabelTxt = getThemeCelebrationText();
    const hdrUserName = String((S.user && S.user.name) || '').trim().split(/\s+/)[0] || '';
    const wishWithUser = hdrUserName ? `${wishLabelTxt} • ${hdrUserName}` : wishLabelTxt;
    const bbccWordmarkHtml = `<span class="bbcc-wm bbcc-wm-hdr" aria-label="${esc(brandTitleTxt)}"><span class="bbcc-wm-letters"><span class="bbcc-ch bbcc-b1">B</span><span class="bbcc-ch bbcc-b2">B</span><span class="bbcc-ch bbcc-c1">C</span><span class="bbcc-ch bbcc-c2">C</span></span><span class="bbcc-wm-sub">SKILL HUB</span></span>`;
    const brandFlipHtml = `<div class="brand-emerge-wrap" title="${esc(brandTitleTxt)}">
      <img class="brand-emerge-logo" src="${esc(brandLogoUrl)}" alt="BBCC Logo">
      <div class="brand-emerge-track">
        <div class="brand-emerge-item brand-emerge-a">${bbccWordmarkHtml}</div>
        <div class="brand-emerge-item brand-emerge-b">${esc(wishWithUser)}</div>
      </div>
    </div>`;
    const rel = getAppReleaseInfo();
    const uaVerMatch = (navigator.userAgent || '').match(/BBCCApp\/v?([0-9.]+)/i);
    const installedApkVer = uaVerMatch ? uaVerMatch[1] : '1.0.0';
    const normVer = (v) => String(v || '').trim().replace(/^v/i, '');
    const cmpSemver = (a, b) => {
      const pa = normVer(a).split('.').map((n) => parseInt(n, 10) || 0);
      const pb = normVer(b).split('.').map((n) => parseInt(n, 10) || 0);
      for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
        const diff = (pa[i] || 0) - (pb[i] || 0);
        if (diff !== 0) return diff;
      }
      return 0;
    };
    let dismissedApkVer = '';
    try { dismissedApkVer = localStorage.getItem('bbcc_apk_upd_dismissed') || ''; } catch (e) {}
    const isApkUpdateNeeded = Boolean(window.Capacitor && rel.version && cmpSemver(rel.version, installedApkVer) > 0 && dismissedApkVer !== rel.version);
    const apkUpdateBanner = isApkUpdateNeeded
      ? `<div id="apkUpdateBar" style="background:linear-gradient(90deg,rgba(245,197,66,.22),rgba(56,189,248,.18));border-bottom:1px solid rgba(245,197,66,.5);padding:8px 12px;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;font-size:.82rem"><span>🚀 नया App Update (<b>${esc(rel.version)}</b>) उपलब्ध है!</span><div style="display:flex;gap:6px;align-items:center"><a class="btn sm" href="${esc(rel.downloadUrl)}" ${rel.isPlayStore ? 'target="_blank" rel="noopener noreferrer"' : 'download="bbcc-app.apk"'}>⬇️ Update Now</a><button type="button" class="pill-btn" id="apkUpdCloseBtn" title="बंद करें">✕</button></div></div>`
      : '';
    const deskNavHtml = navKeys.length ? `<nav class="desk-nav-strip">${navKeys.map((k) => { const t = T.find((x) => x[0] === k); return `<a href="#/${k}" data-k="${k}">${t[1]}<span>${t[2]}</span></a>`; }).join('')}</nav>` : '';
    app.innerHTML = `<header class="top"><div class="brand">${leftMenuBtn}${leftLogo}${brandFlipHtml}</div><div class="top-r">${bellBtn}${refreshBtn}${rightBbccLogo}</div></header>${deskNavHtml}${apkUpdateBanner}
    <main id="view"></main>
    ${navKeys.length ? `<nav class="tabs">${navKeys.slice(0, 5).map((k) => { const t = T.find((x) => x[0] === k); return `<a href="#/${k}" data-k="${k}"><span>${t[1]}</span>${t[2]}</a>`; }).join('')}</nav>` : ''}`;
    if ($('#apkUpdCloseBtn')) {
      $('#apkUpdCloseBtn').onclick = () => {
        try { localStorage.setItem('bbcc_apk_upd_dismissed', rel.version); } catch (e) {}
        if ($('#apkUpdateBar')) $('#apkUpdateBar').remove();
      };
    }
    if ($('#hdrBellBtn')) {
      $('#hdrBellBtn').onclick = async () => {
        const notices = (Array.isArray(S.user.autoNotices) ? S.user.autoNotices : []).filter((n) => isTodayIst(n.createdAt));
        const due = Math.max(0, Number(S.user.offlineDueFee) || 0);
        const ov = sheet(`<h3>🔔 Notifications &amp; Alerts (आज)</h3>
        ${S.user.specialNotice ? `<div class="card" style="border-color:rgba(245,197,66,.55)"><b>📢 विशेष नोटिस:</b><div style="margin-top:4px;color:#fef3c7">${esc(S.user.specialNotice)}</div></div>` : ''}
        ${due > 0 ? `<div class="card" style="border-color:rgba(248,113,113,.55)"><b>💰 बकाया फीस: -₹${due}</b><div class="mut">${esc(S.user.offlineDueNote || 'Coaching Fee')}</div></div>` : ''}
        <div id="bellPushList"><div class="mut" style="font-size:.8rem;margin-bottom:8px">⏳ आज के अलर्ट लोड हो रहे हैं...</div></div>
        ${notices.length ? notices.slice(0, 6).map((n) => `<div class="card" style="padding:10px"><b>✅ ₹${esc(n.amount)} — ${esc(n.title)}</b><div class="mut" style="font-size:.74rem">${fmt(n.createdAt)}</div></div>`).join('') : ''}
        ${('Notification' in window && Notification.permission !== 'granted' && !window.Capacitor) ? '<button type="button" class="btn block" id="bellEnablePushBtn">🔔 Push Notification चालू करें</button>' : ''}`);
        if ($('#bellEnablePushBtn', ov)) $('#bellEnablePushBtn', ov).onclick = async () => { await subscribePushIfPossible(true); ov.close(); };
        try {
          const nr = await api('/notifications/my');
          const pushList = Array.isArray(nr.notifications) ? nr.notifications : [];
          const box = $('#bellPushList', ov);
          if (box) {
            box.innerHTML = pushList.length
              ? pushList.map((n, idx) => `<div class="card" data-bell-go="${idx}" style="padding:10px;cursor:pointer;border-color:rgba(56,189,248,.42)"><b>🔔 ${esc(n.title)}</b><div style="font-size:.82rem;margin-top:3px;color:#e2e8f0">${esc(n.body)}</div><div class="mut" style="font-size:.72rem;margin-top:4px">${esc(n.from || 'BBCC')} • ${fmt(n.createdAt)} ${n.url ? '• <span style="color:var(--sky)">खोलें ➔</span>' : ''}</div></div>`).join('')
              : (!S.user.specialNotice && due === 0 && !notices.length ? '<div class="empty"><big>🔔</big>अभी कोई नया अलर्ट नहीं है</div>' : '');
            box.querySelectorAll('[data-bell-go]').forEach((el) => {
              el.onclick = () => {
                const n = pushList[Number(el.dataset.bellGo)];
                if (n && n.url) {
                  ov.close();
                  const h = n.url.includes('#/') ? ('#/' + n.url.split('#/')[1]) : (n.url.startsWith('#/') ? n.url : '');
                  if (h) { location.hash = h; go(); }
                }
              };
            });
          }
        } catch {
          const box = $('#bellPushList', ov);
          if (box) box.innerHTML = '';
        }
      };
    }
    if ($('#hdrRefreshBtn')) {
      $('#hdrRefreshBtn').onclick = () => {
        const b = $('#hdrRefreshBtn');
        if (b) { b.disabled = true; b.classList.add('spinning'); }
        try {
          Object.keys(localStorage).forEach((k) => { if (k.startsWith('bbcc_api_c_')) localStorage.removeItem(k); });
        } catch { }
        location.reload();
      };
    }
    if (window.__bbccTeamCoinTimer) clearInterval(window.__bbccTeamCoinTimer);
    if (teamSlides.length > 1) {
      let tIdx = 0;
      window.__bbccTeamCoinTimer = setInterval(() => {
        const box = document.querySelector('.top-r .coin-bbcc');
        if (!box) return;
        tIdx = (tIdx + 1) % teamSlides.length;
        const item = teamSlides[tIdx];
        const img = box.querySelector('.coin-front img');
        if (img && item.photoUrl) img.src = item.photoUrl;
        box.title = item.name || 'BBCC Team';
      }, 3200);
    }
    if ($('#adminMenuBtn')) {
      $('#adminMenuBtn').onclick = () => {
        if (S.user && (S.user.role === 'admin' || S.user.role === 'director')) openLeftMenuDrawer();
        else { location.hash = '#/menu'; go(); }
      };
    }
    ensureBhartiFab(false);
    ensureWaFab(false);
  }

  function isDeskAdmin() {
    return Boolean(S.user && (S.user.role === 'admin' || S.user.role === 'director'));
  }
  function staffTopbarHtml(title, subtitle, rightHtml = '') {
    return `<div class="dash-topbar">
      <div class="dash-topbar-l">
        <div>
          <h2 style="margin:0;font-size:1.15rem">${title} <span class="live-dot">● Live</span></h2>
          ${subtitle ? `<div class="mut" style="font-size:.75rem">${subtitle}</div>` : ''}
        </div>
      </div>
      <div style="display:flex;gap:7px;flex-wrap:wrap;align-items:center">${rightHtml}</div>
    </div>`;
  }
  function bindLeftDrawerBtns(root = document) {
    root.querySelectorAll('[data-open-left-drawer]').forEach((b) => { b.onclick = openLeftMenuDrawer; });
  }

  function openLeftMenuDrawer() {
    if (!S.user) return;
    let bd = $('#bbccDrawerBackdrop');
    let dr = $('#bbccLeftDrawer');
    if (bd && dr) {
      bd.classList.add('open');
      dr.classList.add('open');
      return;
    }
    bd = document.createElement('div');
    bd.id = 'bbccDrawerBackdrop';
    bd.className = 'bbcc-drawer-bd';
    dr = document.createElement('aside');
    dr.id = 'bbccLeftDrawer';
    dr.className = 'bbcc-left-drawer';
    const isAdm = S.user.role === 'admin';
    const items = [
      { sec: 'मुख्य डैशबोर्ड व पूछताछ' },
      { ico: ic('home'), t: 'Dashboard (Desktop View)', d: 'चार्ट, आँकड़े, Enquiries और शॉर्टकट एक जगह', act: () => { location.hash = '#/dash'; go(); } },
      { sec: 'छात्र, स्टाफ और लाइब्रेरी' },
      { ico: ic('users'), t: 'Students & Fee/Due', d: 'नया एडमिशन, Roll No., बकाया फीस और Block/Unblock', act: () => { location.hash = '#/students'; go(); } },
      { ico: ic('creditCard'), t: 'Class Fees & Reminder', d: 'Session/Class फीस सेट करें, Auto-Calc देखें, पेमेंट डालें व Reminder भेजें', act: () => { location.hash = '#/fees'; go(); } },
      ...(isAdm ? [{ ico: ic('shield'), t: 'Director Setting', d: 'Director जोड़ें और उनके 12 अधिकार चुनें', act: () => { location.hash = '#/director'; go(); } }] : []),
      ...(hasPerm('teachers_manage') ? [{ ico: ic('user'), t: 'Teacher Setting', d: 'Teacher जोड़ें, Contact Visibility व Push अनुमति', act: () => { location.hash = '#/teacher'; go(); } }] : []),
      { ico: ic('book'), t: 'E-Library & Series', d: 'PDF अपलोड, एडिट, लॉक/अनलॉक और डेली सीरीज़', act: () => { location.hash = '#/library'; go(); } },
      { ico: ic('bell'), t: 'Notification & Festival Wish', d: 'All/Single Student, Teacher, Director Push & Festival Wishes', act: () => { location.hash = '#/push'; go(); } },
      { ico: ic('video'), t: 'Live Class Studio', d: 'व्हाइटबोर्ड और स्क्रीन शेयर से लाइव क्लास पढ़ाएँ', act: () => openLiveStudioSheet() },
      { ico: ic('clipboard'), t: 'CBT MCQ Test Builder', d: 'ऑनलाइन MCQ टेस्ट बनाएँ और रिज़ल्ट पब्लिश करें', act: () => openMcqBuilderModal() },
      { ico: ic('fileText'), t: 'OMR Sheet Generator (A4)', d: 'Active students की bulk OMR sheet बनाएँ व PDF प्रिंट करें', act: () => { location.hash = '#/omr'; go(); } },
      { ico: ic('clipboard'), t: 'Test Marks & Mistake Sheet', d: 'Objective/Written अंक, 2000-word गलती नोट, Auto-Delete & Send', act: () => { location.hash = '#/marks'; go(); } },
      { sec: 'WhatsApp (OpenWA) और ऑटोमेशन' },
      { ico: ic('message'), t: 'OpenWA WhatsApp Hub', d: 'QR स्कैन, चैट सिंक, Due Reminder और Bill Photo', act: () => { location.hash = '#/openwa'; go(); } },
      { ico: ic('calendar'), t: 'Daily Class ON/OFF Alert', d: 'रोज़ क्लास से 30m/10m पहले ON/OFF पूछने की सेटिंग', act: () => { location.hash = '#/openwa?tab=classalert'; go(); } },
      { sec: 'लिंक, सेटिंग और प्रोफ़ाइल' },
      { ico: ic('link'), t: 'Useful Links', d: 'छात्रों के लिए ज़रूरी बोर्ड व वेबसाइट लिंक', act: () => { location.hash = '#/links'; go(); } },
      ...(hasPerm('settings_site') ? [{ ico: ic('settings'), t: 'Setting (BHARTI, Site, Slider, Showcase)', d: 'BHARTI Memory, Website, Slider और Showcase सेटिंग्स', act: () => { location.hash = '#/setting'; go(); } }] : []),
      { ico: ic('menu'), t: 'Control Menu Hub', d: 'सभी प्रमुख टूल्स एक जगह', act: () => { location.hash = '#/menu'; go(); } },
      { ico: ic('user'), t: 'My Profile & Database', d: 'अपना फोटो, पासवर्ड और Database Setting (Storage)', act: () => { location.hash = '#/profile'; go(); } }
    ];
    dr.innerHTML = `<div class="bbcc-drawer-hd">
      <div><b style="color:var(--gold);font-size:.98rem;display:inline-flex;align-items:center;gap:6px">${ic('shield')} BBCC Control Menu</b><small class="mut" style="display:block;font-size:.72rem">${esc(S.user.name)} (${esc(ROLE[S.user.role] || S.user.role)})</small></div>
      <button type="button" class="pill-btn" id="bbccDrawerClose">${ic('x', 'sm')} बंद</button>
    </div>
    <div class="bbcc-drawer-body">${items.map((it, idx) => it.sec
      ? `<div class="bbcc-drawer-sec">${esc(it.sec)}</div>`
      : `<button type="button" class="bbcc-drawer-item" data-dr-idx="${idx}"><span class="di-ico">${it.ico}</span><span class="di-tx"><b>${esc(it.t)}</b><small>${esc(it.d)}</small></span></button>`).join('')}
    </div>`;
    document.body.appendChild(bd);
    document.body.appendChild(dr);
    const closeDr = () => { bd.classList.remove('open'); dr.classList.remove('open'); };
    bd.onclick = closeDr;
    $('#bbccDrawerClose', dr).onclick = closeDr;
    dr.querySelectorAll('[data-dr-idx]').forEach((btn) => {
      btn.onclick = () => {
        const it = items[Number(btn.dataset.drIdx)];
        closeDr();
        if (it && it.act) it.act();
      };
    });
    requestAnimationFrame(() => { bd.classList.add('open'); dr.classList.add('open'); });
  }
  let pendingOpenChatId = '';
  let pendingJoinLive = false;
  const LIVE_PEER_ID = 'lp_' + Math.random().toString(36).slice(2) + Date.now().toString(36);
  function go() {
    if (!S.user) return;
    if (location.hash && location.hash !== '#') window.__bbccShowSite = false;
    if ((!isAppMode() || window.__bbccShowSite) && (!location.hash || location.hash === '#')) {
      websiteHome(false);
      return;
    }
    const rawHash = location.hash.replace(/^#\/?/, '');
    const qIdx = rawHash.indexOf('?');
    let k = (qIdx >= 0 ? rawHash.slice(0, qIdx) : rawHash) || 'dash';
    if (qIdx >= 0) {
      try {
        const params = new URLSearchParams(rawHash.slice(qIdx + 1));
        const oc = params.get('openChat');
        if (oc) pendingOpenChatId = oc;
        if (params.get('joinLive') === '1') pendingJoinLive = true;
      } catch (e) { }
    }
    if (k === 'settings') k = 'setting';
    if (k === 'staff') k = S.user.role === 'admin' ? 'director' : 'teacher';
    const navKeys = getNavKeys(S.user);
    const allowedExtra = ['library', 'push', 'director', 'teacher', 'setting', 'payments', 'fees', 'links', 'sos', 'openwa', 'omr', 'marks', 'result', 'menu', 'profile'];
    if (!navKeys.includes(k) && !allowedExtra.includes(k) && !(k === 'students' && S.user.role !== 'student')) k = 'dash';
    if (k === 'openwa' && (!S.user || !['admin', 'director'].includes(S.user.role))) k = 'dash';
    if (k === 'fees' && (!S.user || !['admin', 'director'].includes(S.user.role))) k = 'dash';
    if ((k === 'omr' || k === 'marks') && (!S.user || !['admin', 'director', 'teacher'].includes(S.user.role))) k = 'dash';
    if (k === 'director' && (!S.user || S.user.role !== 'admin')) k = 'dash';
    if (k === 'teacher' && !hasPerm('teachers_manage')) k = 'dash';
    if (k === 'setting' && !hasPerm('settings_site')) k = 'dash';
    if (k === 'menu' && !hasAnyMenuPerm()) k = 'dash';
    if (!$('#view')) shell();
    document.querySelectorAll('.tabs a, .desk-nav-strip a').forEach((a) => a.classList.toggle('on', a.dataset.k === k));
    const v = $('#view'); v.scrollTop = 0;
    window.__reloadActiveView = null;
    ({
      dash: vDash,
      students: vStudents,
      director: (el) => vStaffRole(el, 'director'),
      teacher: (el) => vStaffRole(el, 'teacher'),
      library: vLibrary,
      push: vPush,
      links: vLinks,
      setting: vSetting,
      payments: vPayments,
      fees: vFees,
      sos: vSos,
      openwa: vOpenWa,
      omr: vOmr,
      marks: vMarks,
      result: (el) => renderPublicResultChecker(true, el),
      menu: vMenu,
      profile: vProfile
    })[k](v);
  }
  async function renderPublicStudentUpdatePage() {
    clearInterval(sliderTimer);
    document.body.classList.add('site-mode');
    app.innerHTML = `<div class="site-wrap" style="max-width:760px;margin:20px auto;padding:12px">
      <div class="card" style="border-color:rgba(245,197,66,.45)">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:8px">
          <div>
            <h2 style="margin:0;color:var(--gold)">📝 Student Profile Update Portal</h2>
            <div class="mut" style="font-size:.8rem">जिन छात्रों का Mobile, Email, पिता का नाम या पता खाली है — नीचे अपना नाम चुनकर अपडेट करें (अपडेट होते ही आपका नाम लिस्ट से हट जाएगा और WhatsApp पर लॉगिन संदेश मिलेगा)</div>
          </div>
          <a href="#/" class="btn ghost sm" id="pubUpdHomeBtn">🏠 Portal Home</a>
        </div>
        <div class="search" style="margin:10px 0"><input id="pubStuQ" placeholder="🔍 अपना नाम या Student ID खोजें..."></div>
        <div id="pubStuList">${skel}</div>
      </div>
    </div>`;
    if ($('#pubUpdHomeBtn')) {
      $('#pubUpdHomeBtn').onclick = (e) => {
        e.preventDefault();
        location.hash = '';
        if (S.user) { shell(); go(); } else websiteHome(false);
      };
    }
    let list = [];
    const drawPubList = () => {
      const q = ($('#pubStuQ') && $('#pubStuQ').value || '').trim().toLowerCase();
      const filtered = list.filter((s) => !q || `${s.name} ${s.roll} ${s.course}`.toLowerCase().includes(q));
      const box = $('#pubStuList');
      if (!box) return;
      if (!filtered.length) {
        box.innerHTML = `<div class="empty"><big>✅</big>${list.length ? 'इस नाम से कोई छात्र नहीं मिला' : 'सभी छात्रों का विवरण पूरा हो चुका है!'}</div>`;
        return;
      }
      box.innerHTML = filtered.map((s) => {
        const m = s.missing || {};
        const badges = [
          m.phone ? '📱 Mobile' : '',
          m.email ? '📧 Email' : '',
          m.fatherName ? '👨 Father Name' : '',
          m.address ? '🏠 Address' : ''
        ].filter(Boolean).join(' • ');
        return `<div class="row" data-pub-stu="${esc(s.id)}" style="margin-bottom:8px">
          <div class="av">${init(s.name)}</div>
          <div class="tx"><b>${esc(s.name)} <small class="mut">(${esc(s.roll || '-')})</small></b><small>${esc(s.course || 'BBCC')}${s.sessionYear ? ' • ' + esc(s.sessionYear) : ''} | खाली: ${esc(badges)}</small></div>
          <span class="tag lock">Update करें →</span>
        </div>`;
      }).join('');
      box.querySelectorAll('[data-pub-stu]').forEach((el) => {
        el.onclick = () => {
          const stu = list.find((x) => x.id === el.dataset.pubStu);
          if (!stu) return;
          const m = stu.missing || {};
          const ov = sheet(`<h3>📝 ${esc(stu.name)} <span class="tag">${esc(stu.roll || '-')}</span></h3>
          <p class="mut" style="font-size:.8rem">सिर्फ खाली जानकारी भरें: Mobile डालने पर Email ज़रूरी नहीं है; लेकिन Email डालने पर Mobile अनिवार्य है। पता खाली होने पर पिता का नाम ज़रूरी है।</p>
          <form id="pubStuForm">
            ${m.phone ? fld('phone', '📱 Mobile Number (10 अंक) *', '', 'tel', 'required inputmode="numeric" maxlength="10" pattern="\\d{10}" placeholder="10 अंकों का WhatsApp नंबर"') : ''}
            ${m.email ? fld('email', '📧 Email ID (वैकल्पिक — डालेंगे तो Mobile ज़रूरी होगा)', '', 'email', 'placeholder="example@gmail.com"') : ''}
            ${m.fatherName ? fld('fatherName', "👨 पिता का नाम (Father's Name)" + (m.address ? ' *' : ''), '', 'text', 'maxlength="80" placeholder="पिता का पूरा नाम"') : ''}
            ${m.address ? '<label>🏠 पूरा पता (Address)</label><textarea name="address" rows="2" maxlength="250" placeholder="गांव / मोहल्ला, शहर, पिनकोड"></textarea>' : ''}
            <button type="submit" class="btn block">💾 जानकारी Save करें</button>
          </form>`);
          onForm(ov, async (d) => {
            if (d.email && m.phone && (!d.phone || !/^\d{10}$/.test(d.phone.replace(/\D/g, '')))) {
              throw new Error('Email डालने पर 10 अंकों का मोबाइल नंबर डालना अनिवार्य है');
            }
            if (m.fatherName && m.address && !String(d.fatherName || '').trim() && !String(d.address || '').trim()) {
              throw new Error('पता खाली होने पर पिता का नाम डालना अनिवार्य है');
            }
            const r = await api('/public/incomplete-students/' + encodeURIComponent(stu.id), { method: 'POST', body: d });
            ov.close();
            toast(r.message || 'अपडेट हो गया ✅', 'ok');
            list = list.filter((x) => x.id !== stu.id);
            drawPubList();
          });
        };
      });
    };
    try {
      const r = await api('/public/incomplete-students');
      list = r.students || [];
      drawPubList();
    } catch (e) { $('#pubStuList').innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
    if ($('#pubStuQ')) $('#pubStuQ').oninput = drawPubList;
  }

  window.addEventListener('hashchange', () => {
    if (location.hash.startsWith('#/student-update')) { renderPublicStudentUpdatePage(); return; }
    if (location.hash.startsWith('#/result')) { if (S.user) go(); else renderPublicResultChecker(false); return; }
    if (S.user) go();
  });
  const skel = '<div class="skel"></div><div class="skel"></div><div class="skel"></div>';

  // ------------------------------------------------------------ views
  const stuRow = (s, i) => {
    const canSeeContact = S.user && (S.user.role === 'admin' || S.user.role === 'director' || (S.user.role === 'teacher' && S.user.canViewStudentContacts === true));
    const sub = canSeeContact ? `${esc(s.course || 'Course नहीं भरा')} • ${esc(s.phone || '-')}` : `${esc(s.course || 'Course नहीं भरा')} • 🔒 Contact Hidden`;
    return `<div class="row" data-s="${esc(s.id)}" style="--i:${i}"><div class="av ${s.photoUrl ? 'ring-av' : ''}">${s.photoUrl ? `<img src="${esc(s.photoUrl)}" alt="">` : init(s.name)}</div><div class="tx"><b>${esc(s.name)}</b><small>${sub}</small></div>${s.status === 'inactive' ? '<span class="tag off">बंद</span>' : `<span class="tag">${esc(s.roll)}</span>`}</div>`;
  };
  const libIcon = (it) => it.kind === 'link' ? '🔗' : it.mime === 'application/pdf' ? '📕' : /^image/.test(it.mime || '') ? '🖼️' : '📄';
  function getAppSavedMap() {
    if (!S.user) return {};
    try { return JSON.parse(localStorage.getItem('bbcc_app_saved_' + S.user.id) || '{}'); } catch { return {}; }
  }
  function isSavedInApp(kind, id) {
    return Boolean(getAppSavedMap()[kind + ':' + id]);
  }
  async function saveItemInApp(kind, item, btnEl) {
    if (!item || !('caches' in window)) return toast('इस ब्राउज़र में App Offline Save उपलब्ध नहीं है', 'err');
    const key = kind + ':' + item.id;
    if (btnEl) { btnEl.disabled = true; btnEl.textContent = '⏳ Save...'; }
    try {
      const cache = await caches.open('bbcc-pdfs-v1');
      const cacheFileId = async (fileId) => {
        if (!fileId) return false;
        const r = await api('/files/' + fileId + '/link');
        if (!r || !r.url) return false;
        const resp = await fetch(r.url);
        if (!resp.ok) throw new Error('फ़ाइल डाउनलोड नहीं हो सकी');
        await cache.put(r.url, resp.clone());
        await cache.put('/api/files/' + fileId, resp);
        try { localStorage.setItem('bbcc_offline_link_' + fileId, JSON.stringify({ url: r.url, canDownload: r.canDownload })); } catch { }
        return true;
      };
      let savedCount = 0;
      if (kind === 'book') {
        if (item.fileId && await cacheFileId(item.fileId)) savedCount = 1;
        else if (item.kind === 'link') throw new Error('लिंक सामग्री सिर्फ ऑनलाइन खुलती है');
      } else {
        for (const d of (item.days || [])) {
          if (d && d.fileId && !d.locked) {
            try { if (await cacheFileId(d.fileId)) savedCount++; } catch { }
          }
        }
      }
      if (!savedCount) throw new Error('सेव करने के लिए कोई ऑफ़लाइन फ़ाइल नहीं मिली');
      const m = getAppSavedMap();
      m[key] = Date.now();
      localStorage.setItem('bbcc_app_saved_' + S.user.id, JSON.stringify(m));
      if (btnEl) { btnEl.textContent = '✅ App Saved'; btnEl.classList.add('ghost'); btnEl.disabled = false; }
      toast('ऐप के अंदर Offline Save हो गया ✅ (बिना नेट के भी खुलेगा)', 'ok');
    } catch (e) {
      if (btnEl) { btnEl.disabled = false; btnEl.textContent = '📥 Download'; }
      toast(e.message || 'Save नहीं हो सका', 'err');
    }
  }
  const libRow = (it, i) => {
    const statusTag = it.unlocked
      ? `<span class="tag open">${ic('unlock', 'sm')} Open</span>`
      : `<span class="tag lock tabular-nums">${ic('lock', 'sm')} ₹${Number(it.price) || 0}</span>`;
    const iconSvg = it.kind === 'video' ? ic('video', 'lg') : (it.kind === 'link' ? ic('link', 'lg') : ic('fileText', 'lg'));
    return `<div class="lib-card ${it.unlocked ? '' : 'ice-locked'}" data-l="${esc(it.id)}" style="--i:${i}">
      <div class="lib-card-ic">${it.coverUrl ? `<img src="${esc(it.coverUrl)}" alt="">` : iconSvg}</div>
      <div class="lib-card-title">${esc(it.title)}</div>
      <div class="lib-card-sub">${esc(it.subject || 'General')}</div>
      <div class="lib-card-foot">${statusTag}</div>
    </div>`;
  };
  const seriesRow = (sr, i) => {
    const statusTag = sr.unlocked
      ? `<span class="tag open">${ic('unlock', 'sm')} Open</span>`
      : `<span class="tag lock tabular-nums">${ic('lock', 'sm')} ₹${Number(sr.price) || 0}</span>`;
    return `<div class="lib-card magic-series ${sr.unlocked ? '' : 'ice-locked'}" data-sr="${esc(sr.id)}" style="--i:${i}">
      <div class="lib-card-ic">${sr.coverUrl ? `<img src="${esc(sr.coverUrl)}" alt="">` : ic('folder', 'lg')}</div>
      <div class="lib-card-title">${esc(sr.title)}</div>
      <div class="lib-card-sub tabular-nums">${esc(sr.subject || 'Series')} • ${(sr.days || []).length} Files</div>
      <div class="lib-card-foot">${statusTag}</div>
    </div>`;
  };
  const enqRow = (e, i) => `<div class="row" data-eq="${esc(e.id)}" style="--i:${i}"><div class="av" style="background:rgba(56,189,248,.18);color:var(--blue)">📩</div><div class="tx"><b>${esc(e.name)} • ${esc(e.phone)}</b><small>${esc(e.studentClass)} • ${esc(e.message)} • ${fmt(e.createdAt)}</small></div><span class="tag">SMS</span></div>`;
  const cmpRow = (c, i) => `<div class="row" data-cmp="${esc(c.id)}" style="--i:${i}"><div class="av" style="background:rgba(248,113,113,.16);color:#fca5a5">🆘</div><div class="tx"><b>${esc(c.subject)}</b><small>${esc(c.studentName)} ${c.roll ? '(' + esc(c.roll) + ')' : ''} • ${esc(c.message)}</small></div>${c.status === 'resolved' ? '<span class="tag open">✅ हल</span>' : '<span class="tag lock">Open</span>'}</div>`;
  const payRow = (p, i) => {
    const isPaid = p.status === 'paid';
    const isCanc = p.status === 'cancelled' || p.status === 'failed';
    const bg = isPaid ? 'rgba(52,211,153,.18);color:var(--ok)' : (isCanc ? 'rgba(248,113,113,.18);color:var(--bad)' : 'rgba(245,197,66,.16);color:var(--gold)');
    const ico = isPaid ? '✅' : (isCanc ? '❌' : '⏳');
    const tagCls = isPaid ? 'open' : (isCanc ? 'off' : 'lock');
    const tagLbl = isPaid ? 'Paid' : (isCanc ? 'Cancelled' : (p.isManualSubmission ? 'Pending Verify' : 'Pending'));
    const modeInfo = p.paymentMode ? ` • <b>${esc(p.paymentMode)}</b>` : '';
    const paidToInfo = p.paidToName ? ` • Paid To: <b>${esc(p.paidToName)}</b>` : '';
    const byInfo = p.recordedBy ? ` • By: ${esc(p.recordedBy)}` : '';
    return `<div class="row" style="cursor:default;--i:${i}"><div class="av" style="background:${bg}">${ico}</div><div class="tx"><b>${esc(p.userName || 'Student')} • ₹${esc(p.amount)}</b><small>${esc(p.title || p.kind)}${modeInfo}${paidToInfo}${byInfo}${p.paymentId ? ' • ' + esc(p.paymentId) : ''} • ${fmt(p.paidAt || p.cancelledAt || p.createdAt)}</small></div><span class="tag ${tagCls}">${tagLbl}</span></div>`;
  };

  function openStudentHelpSheet() {
    openBhartiChat();
  }

  // ------------------------------------------------------------ BHARTI & Live Director/Teacher Chat
  function getBhartiSessionKey() {
    try {
      let k = localStorage.getItem('bbcc_bharti_sk');
      if (!k) { k = 'sk_' + Math.random().toString(36).slice(2) + Date.now().toString(36); localStorage.setItem('bbcc_bharti_sk', k); }
      return k;
    } catch (e) { return 'sk_guest'; }
  }

  function formatBhartiText(t) {
    let s = esc(t || '');
    s = s.replace(/```([\s\S]*?)```/g, (_, code) => `<pre class="bh-code">${code.trim()}</pre>`);
    const lines = s.split('\n');
    const out = [];
    for (const rawLn of lines) {
      const ln = rawLn.trim();
      if (/^###\s+/.test(ln)) out.push(`<div class="bh-h3">${ln.replace(/^###\s+/, '')}</div>`);
      else if (/^##\s+/.test(ln)) out.push(`<div class="bh-h2">${ln.replace(/^##\s+/, '')}</div>`);
      else if (/^&gt;\s?/.test(ln)) out.push(`<div class="bh-quote">${ln.replace(/^&gt;\s?/, '')}</div>`);
      else if (/^[-•*]\s+/.test(ln)) out.push(`<div class="bh-li"><span>•</span><div>${ln.replace(/^[-•*]\s+/, '')}</div></div>`);
      else if (/^\d+[\).]\s+/.test(ln)) {
        const m = ln.match(/^(\d+[\).])\s+(.+)/);
        out.push(`<div class="bh-li num"><span>${m[1]}</span><div>${m[2]}</div></div>`);
      } else if (!ln) out.push('<div style="height:5px"></div>');
      else out.push(`<div>${rawLn}</div>`);
    }
    return out.join('')
      .replace(/\[([^\]]+)\]\((#\/[a-zA-Z0-9_?=&-]+)\)/g, '<a href="$2" class="bh-link">$1</a>')
      .replace(/`([^`]+)`/g, '<code class="bh-inline-code">$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
      .replace(/\*([^*]+)\*/g, '<i>$1</i>');
  }

  function ensureWaFab(show = true) {
    let btn = $('#bbccWaFab');
    if (!show) { if (btn) btn.remove(); return; }
    if (!btn) {
      btn = document.createElement('button');
      btn.id = 'bbccWaFab';
      btn.type = 'button';
      btn.className = 'wa-fab';
      btn.title = 'BBCC Chat (Encrypted Messaging & Calls)';
      btn.innerHTML = '💬<span class="wa-dot" id="waUnreadDot" style="display:none">0</span>';
      btn.onclick = () => openBbccWaWindow();
      document.body.appendChild(btn);
    }
  }

  let __waUnread = 0;
  function bumpWaBadge(reset = false) {
    __waUnread = reset ? 0 : __waUnread + 1;
    const dot = $('#waUnreadDot');
    if (!dot) return;
    dot.textContent = String(__waUnread);
    dot.style.display = __waUnread > 0 ? 'grid' : 'none';
  }

  // Client-side AES-256-GCM encryption for BBCC Chat
  async function waDeriveKey(room) {
    const raw = new TextEncoder().encode('BBCC-E2E-v1::' + room);
    const hash = await crypto.subtle.digest('SHA-256', raw);
    return crypto.subtle.importKey('raw', hash, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
  }
  const waB64Enc = (bytes) => {
    let s = '';
    const arr = new Uint8Array(bytes);
    for (let i = 0; i < arr.length; i += 0x8000) s += String.fromCharCode.apply(null, arr.subarray(i, i + 0x8000));
    return btoa(s);
  };
  const waB64Dec = (b64) => {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  };
  async function waEncryptObj(room, obj) {
    const key = await waDeriveKey(room);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const pt = new TextEncoder().encode(JSON.stringify(obj));
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, pt);
    return { ct: waB64Enc(ct), iv: waB64Enc(iv) };
  }
  async function waDecryptObj(room, ct, iv) {
    try {
      const key = await waDeriveKey(room);
      const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: waB64Dec(iv) }, key, waB64Dec(ct));
      return JSON.parse(new TextDecoder().decode(pt));
    } catch { return { text: '🔒 (Encrypted message could not be decoded)' }; }
  }

  async function openBbccWaWindow(initialPeerId = '') {
    if (!S.user || $('.wa-ov')) return;
    bumpWaBadge(true);
    const ov = document.createElement('div');
    ov.className = 'wa-ov';
    document.body.appendChild(ov);

    let contacts = [];
    let activePeer = null;
    let activeRoom = '';
    let msgs = [];

    const closeAll = () => {
      window.__onWaMsg = null;
      window.__onWaRead = null;
      ov.remove();
    };

    const roleLbl = (r) => ({ admin: 'Admin', director: 'Director', teacher: 'Teacher', student: 'Student' }[r] || r);
    const kindPrev = (k) => ({ image: '📷 Photo', video: '🎥 Video', doc: '📄 Document', location: '📍 Live Location', text: '🔒 Encrypted संदेश' }[k] || '🔒 संदेश');
    const shortTm = (iso) => {
      if (!iso) return '';
      try {
        const d = new Date(iso);
        const now = new Date();
        if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
        return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
      } catch { return ''; }
    };

    const renderContacts = async () => {
      activePeer = null;
      activeRoom = '';
      window.__onWaRead = null;
      window.__onWaMsg = (data) => {
        if (!data || !data.msg) return;
        const pid = data.msg.fromId === S.user.id ? data.msg.toId : data.msg.fromId;
        const c = contacts.find((x) => x.id === pid);
        if (c) {
          c.lastMsgAt = data.msg.createdAt;
          c.lastMsgKind = data.msg.kind;
          c.lastMsgFromId = data.msg.fromId;
          if (data.msg.toId === S.user.id) c.unreadCount = (c.unreadCount || 0) + 1;
          paint($('#waSearchInp', ov) ? $('#waSearchInp', ov).value : '');
        }
      };
      ov.innerHTML = `
        <div class="wa-head">
          <div style="display:flex;align-items:center;gap:10px">
            <b style="font-size:1.12rem;color:#fff;letter-spacing:.01em">BBCC Chat</b>
            <span class="tag" style="background:rgba(56,189,248,.22);color:#bae6fd;font-size:.64rem">🔒 E2E</span>
          </div>
          <div style="display:flex;gap:6px">
            <button type="button" class="pill-btn" id="waRefreshBtn" title="Refresh" style="padding:4px 9px">↻</button>
            <button type="button" class="pill-btn" id="waCloseBtn">✕ बंद</button>
          </div>
        </div>
        <div class="wa-search"><input id="waSearchInp" placeholder="🔍 नाम या रोल खोजें (Admin / Teacher / Student)..." autocomplete="off"></div>
        <div class="wa-list" id="waContactsBox"><div class="skel" style="margin:12px"></div></div>`;
      $('#waCloseBtn', ov).onclick = closeAll;
      $('#waRefreshBtn', ov).onclick = renderContacts;
      try {
        const res = await api('/wa/contacts');
        contacts = res.contacts || [];
      } catch (e) {
        $('#waContactsBox', ov).innerHTML = `<div class="empty">${esc(e.message)}</div>`;
        return;
      }
      const paint = (q = '') => {
        const low = q.trim().toLowerCase();
        const sorted = contacts.slice().sort((a, b) =>
          String(b.lastMsgAt || '').localeCompare(String(a.lastMsgAt || ''))
          || (Number(b.online) - Number(a.online))
          || String(a.name).localeCompare(String(b.name))
        );
        const filtered = sorted.filter((c) => !low || `${c.name} ${c.role} ${c.course || ''} ${c.roll || ''}`.toLowerCase().includes(low));
        const box = $('#waContactsBox', ov);
        if (!box) return;
        const showBhartiPin = !low || 'bharti assistant help'.includes(low);
        const bhartiPinHtml = showBhartiPin ? `
          <div class="wa-item wa-pinned" id="waPinBharti">
            <div class="wa-av-wrap"><div class="wa-av" style="border-color:var(--gold)"><img src="/bharti-avatar.jpg" alt="BHARTI" onerror="this.parentNode.textContent='🤖'"></div><i class="wa-on-dot"></i></div>
            <div style="min-width:0;flex:1">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:6px">
                <b style="font-size:.96rem;color:#fde68a">BHARTI <span class="tag" style="font-size:.6rem;margin-left:4px;color:var(--gold)">Assistant</span></b>
                <small style="color:#fde68a;font-size:.68rem">📌 Pinned</small>
              </div>
              <div class="mut" style="font-size:.76rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">24×7 Online • पढ़ाई, PDF, MCQ और तुरंत मदद</div>
            </div>
          </div>` : '';
        const listHtml = filtered.map((c) => {
          const prev = c.lastMsgAt
            ? `${c.lastMsgFromId === S.user.id ? '<span style="color:#38bdf8">✓✓</span> ' : ''}${kindPrev(c.lastMsgKind)}`
            : `${c.online ? '🟢 Online' : (c.course ? esc(c.course) : 'BBCC Member')}${c.roll ? ' • ' + esc(c.roll) : ''}`;
          return `
          <div class="wa-item" data-wa-u="${esc(c.id)}">
            <div class="wa-av-wrap"><div class="wa-av">${c.photoUrl ? `<img src="${esc(c.photoUrl)}" alt="">` : init(c.name)}</div>${c.online ? '<i class="wa-on-dot"></i>' : ''}</div>
            <div style="min-width:0;flex:1">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:6px">
                <b style="font-size:.95rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(c.name)} <span class="tag" style="font-size:.62rem;font-weight:700">${esc(roleLbl(c.role))}</span></b>
                <small class="mut" style="font-size:.68rem;flex:none;color:${c.unreadCount > 0 ? '#38bdf8' : ''}">${c.lastMsgAt ? esc(shortTm(c.lastMsgAt)) : ''}</small>
              </div>
              <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-top:2px">
                <div class="mut" style="font-size:.76rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${prev}</div>
                ${c.unreadCount > 0 ? `<span class="wa-unr">${c.unreadCount}</span>` : ''}
              </div>
            </div>
          </div>`;
        }).join('');
        box.innerHTML = bhartiPinHtml + (listHtml || '<div class="empty"><big>👥</big>कोई अन्य यूज़र नहीं मिला।</div>');
        if ($('#waPinBharti', box)) $('#waPinBharti', box).onclick = () => { closeAll(); openBhartiChat(); };
        box.querySelectorAll('[data-wa-u]').forEach((el) => {
          el.onclick = () => {
            const c = contacts.find((x) => x.id === el.dataset.waU);
            if (c) openThread(c);
          };
        });
      };
      paint();
      $('#waSearchInp', ov).oninput = (e) => paint(e.target.value);
      if (initialPeerId) {
        const found = contacts.find((x) => x.id === initialPeerId);
        initialPeerId = '';
        if (found) openThread(found);
      }
    };

    const renderBubble = (m, dec) => {
      const me = m.fromId === S.user.id;
      const tm = m.createdAt ? new Date(m.createdAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : '';
      let body = '';
      if (m.kind === 'image' && dec.dataUrl) {
        body = `<img src="${esc(dec.dataUrl)}" alt="photo" style="cursor:zoom-in">${dec.caption ? `<div>${esc(dec.caption)}</div>` : ''}`;
      } else if (m.kind === 'video' && dec.dataUrl) {
        body = `<video src="${esc(dec.dataUrl)}" controls playsinline></video>`;
      } else if (m.kind === 'doc' && dec.dataUrl) {
        body = `<a href="${esc(dec.dataUrl)}" download="${esc(dec.fileName || 'document')}" style="color:#fef08a;font-weight:700;text-decoration:underline">📄 ${esc(dec.fileName || 'Document डाउनलोड करें')}</a>`;
      } else if (m.kind === 'location' && dec.lat !== undefined) {
        const mapUrl = `https://maps.google.com/?q=${encodeURIComponent(dec.lat + ',' + dec.lng)}`;
        body = `<div>📍 <b>Live Location साझा किया</b></div><a href="${mapUrl}" target="_blank" rel="noopener noreferrer" style="color:#7dd3fc;text-decoration:underline;font-weight:700">🗺️ Google Maps में देखें ↗</a>`;
      } else {
        body = `<div>${esc(dec.text || '')}</div>`;
      }
      const tick = me ? (m.read ? '<span class="wa-tick read">✓✓</span>' : (m.delivered ? '<span class="wa-tick">✓✓</span>' : '<span class="wa-tick">✓</span>')) : '';
      return `<div class="wa-bbl ${me ? 'me' : 'them'}">${body}<small class="wt">${tm} ${tick}</small></div>`;
    };

    const openThread = async (peer) => {
      activePeer = peer;
      activeRoom = [S.user.id, peer.id].sort().join('__');
      ov.innerHTML = `
        <div class="wa-head">
          <div style="display:flex;align-items:center;gap:8px;min-width:0">
            <button type="button" class="pill-btn" id="waBackBtn" style="padding:4px 8px">←</button>
            <div class="wa-av" style="width:38px;height:38px">${peer.photoUrl ? `<img src="${esc(peer.photoUrl)}" alt="">` : init(peer.name)}</div>
            <div style="min-width:0">
              <b style="display:block;font-size:.92rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(peer.name)}</b>
              <small style="font-size:.7rem;color:#bae6fd">${esc(roleLbl(peer.role))} ${peer.online ? '• 🟢 Online' : ''}</small>
            </div>
          </div>
          <div style="display:flex;gap:6px;flex:none">
            <button type="button" class="pill-btn" id="waVoiceCallBtn" title="Voice Call" style="background:rgba(14,165,233,.28);border-color:#38bdf8">📞</button>
            <button type="button" class="pill-btn" id="waVideoCallBtn" title="Video Call" style="background:rgba(14,165,233,.28);border-color:#38bdf8">📹</button>
          </div>
        </div>
        <div class="wa-msgs" id="waMsgsBox"><div class="wa-enc-pill">🔒 संदेश AES-256 End-to-End Encrypted हैं • मोबाइल नंबर पूरी तरह सुरक्षित/गुप्त है</div><div class="skel"></div></div>
        <div class="wa-att-pop" id="waAttPop" hidden>
          <button type="button" class="wa-att-btn" id="waAttImg"><span>📷</span>Photo</button>
          <button type="button" class="wa-att-btn" id="waAttVid"><span>🎥</span>Video</button>
          <button type="button" class="wa-att-btn" id="waAttDoc"><span>📄</span>Document</button>
          <button type="button" class="wa-att-btn" id="waAttLoc"><span>📍</span>Location</button>
        </div>
        <input type="file" id="waFileImg" accept="image/*" style="display:none">
        <input type="file" id="waFileVid" accept="video/*" style="display:none">
        <input type="file" id="waFileDoc" accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt,image/*" style="display:none">
        <form class="wa-foot" id="waSendForm">
          <button type="button" class="pill-btn" id="waAttToggle" style="width:36px;height:36px;padding:0;justify-content:center;font-size:1.15rem">➕</button>
          <input id="waMsgInp" placeholder="Encrypted संदेश लिखें..." autocomplete="off">
          <button type="submit" class="btn sm" style="background:linear-gradient(135deg,#0ea5e9,#2563eb);color:#fff;border-radius:999px;padding:8px 14px">➤</button>
        </form>`;

      $('#waBackBtn', ov).onclick = renderContacts;
      $('#waVoiceCallBtn', ov).onclick = () => openWaCallOverlay({ peer, mode: 'audio', isIncoming: false });
      $('#waVideoCallBtn', ov).onclick = () => openWaCallOverlay({ peer, mode: 'video', isIncoming: false });
      $('#waAttToggle', ov).onclick = () => { const p = $('#waAttPop', ov); p.hidden = !p.hidden; };

      const sendEncrypted = async (kind, obj) => {
        try {
          const { ct, iv } = await waEncryptObj(activeRoom, obj);
          const r = await api('/wa/send', { method: 'POST', body: { toId: peer.id, kind, ct, iv } });
          if (r && r.msg && !msgs.some((x) => x.id === r.msg.id)) {
            msgs.push(r.msg);
            await paintMsgs();
          }
        } catch (err) { toast(err.message || 'संदेश भेजा नहीं जा सका', 'err'); }
      };

      const handleFile = (inp, kind) => {
        const f = inp.files && inp.files[0];
        if (!f) return;
        $('#waAttPop', ov).hidden = true;
        if (f.size > 4.5 * 1024 * 1024) return toast('फ़ाइल 4.5 MB से छोटी चुनें', 'err');
        const fr = new FileReader();
        fr.onload = () => { sendEncrypted(kind, { dataUrl: String(fr.result), fileName: f.name }); };
        fr.readAsDataURL(f);
        inp.value = '';
      };
      $('#waAttImg', ov).onclick = () => $('#waFileImg', ov).click();
      $('#waAttVid', ov).onclick = () => $('#waFileVid', ov).click();
      $('#waAttDoc', ov).onclick = () => $('#waFileDoc', ov).click();
      $('#waFileImg', ov).onchange = (e) => handleFile(e.target, 'image');
      $('#waFileVid', ov).onchange = (e) => handleFile(e.target, 'video');
      $('#waFileDoc', ov).onchange = (e) => handleFile(e.target, 'doc');
      $('#waAttLoc', ov).onclick = () => {
        $('#waAttPop', ov).hidden = true;
        if (!navigator.geolocation) return toast('इस डिवाइस में Location उपलब्ध नहीं है', 'err');
        toast('📍 Location ली जा रही है...', 'ok');
        navigator.geolocation.getCurrentPosition(
          (pos) => sendEncrypted('location', { lat: pos.coords.latitude, lng: pos.coords.longitude }),
          () => toast('Location अनुमति बंद है', 'err'),
          { enableHighAccuracy: true, timeout: 10000 }
        );
      };

      $('#waSendForm', ov).onsubmit = async (e) => {
        e.preventDefault();
        const inp = $('#waMsgInp', ov);
        const txt = (inp.value || '').trim();
        if (!txt) return;
        inp.value = '';
        await sendEncrypted('text', { text: txt });
      };

      const paintMsgs = async () => {
        const box = $('#waMsgsBox', ov);
        if (!box) return;
        const htmls = [];
        for (const m of msgs) {
          const dec = await waDecryptObj(activeRoom, m.ct, m.iv);
          htmls.push(renderBubble(m, dec));
        }
        box.innerHTML = `<div class="wa-enc-pill">🔒 संदेश AES-256 End-to-End Encrypted हैं • मोबाइल नंबर पूरी तरह सुरक्षित/गुप्त है</div>` +
          (htmls.join('') || '<div class="mut" style="text-align:center;margin-top:40px;font-size:.86rem">अभी कोई बातचीत नहीं हुई है — "नमस्ते" भेजें 👋</div>');
        box.scrollTop = box.scrollHeight;
      };

      const markRead = () => {
        peer.unreadCount = 0;
        api('/wa/read/' + encodeURIComponent(peer.id), { method: 'POST', body: {} }).catch(() => { });
      };

      try {
        const r = await api('/wa/messages/' + encodeURIComponent(peer.id));
        msgs = r.messages || [];
        await paintMsgs();
        markRead();
      } catch (e) { toast(e.message, 'err'); }

      window.__onWaMsg = async (data) => {
        if (!activePeer || data.room !== activeRoom || !data.msg) return;
        if (msgs.some((x) => x.id === data.msg.id)) return;
        msgs.push(data.msg);
        await paintMsgs();
        if (data.msg.toId === S.user.id) markRead();
      };
      window.__onWaRead = async (data) => {
        if (!activePeer || data.room !== activeRoom) return;
        msgs.forEach((m) => { if (m.fromId === S.user.id) m.read = true; });
        await paintMsgs();
      };
    };

    renderContacts();
  }

  // Zero-dependency Web Audio API ringtone & ringback tone (works offline!)
  function startWaRing(type = 'incoming') {
    let timer = null;
    let ctx = null;
    const playTone = (freq1, freq2, dur) => {
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        if (!ctx) ctx = new AC();
        if (ctx.state === 'suspended') ctx.resume().catch(() => { });
        const o1 = ctx.createOscillator(), o2 = ctx.createOscillator(), g = ctx.createGain();
        o1.type = 'sine'; o2.type = 'sine';
        o1.frequency.value = freq1; o2.frequency.value = freq2;
        g.gain.setValueAtTime(0.001, ctx.currentTime);
        g.gain.exponentialRampToValueAtTime(type === 'incoming' ? 0.16 : 0.08, ctx.currentTime + 0.04);
        g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
        o1.connect(g); o2.connect(g); g.connect(ctx.destination);
        o1.start(); o2.start();
        o1.stop(ctx.currentTime + dur + 0.02);
        o2.stop(ctx.currentTime + dur + 0.02);
      } catch { }
    };
    const pulse = () => {
      if (type === 'incoming') {
        playTone(660, 880, 0.45);
        setTimeout(() => playTone(660, 880, 0.45), 550);
        if (navigator.vibrate) try { navigator.vibrate([350, 200, 350]); } catch { }
      } else {
        playTone(440, 480, 1.1);
      }
    };
    pulse();
    timer = setInterval(pulse, type === 'incoming' ? 2400 : 3200);
    return () => {
      if (timer) { clearInterval(timer); timer = null; }
      if (ctx) { try { ctx.close(); } catch { } ctx = null; }
    };
  }

  // Real-time WebRTC Voice & Video Call Overlay for BBCC Chat
  let __activeWaCall = null;
  async function openWaCallOverlay({ peer, mode = 'audio', isIncoming = false, offerPayload = null }) {
    if (__activeWaCall) return;
    const stopRing = startWaRing(isIncoming ? 'incoming' : 'outgoing');
    const isVid = mode === 'video';
    const ov = document.createElement('div');
    ov.className = 'wa-call-ov';
    ov.innerHTML = `
      ${isVid ? '<video id="waRemVid" autoplay playsinline></video><video id="waLocVid" autoplay muted playsinline></video>' : '<audio id="waRemAud" autoplay></audio>'}
      <div class="wa-call-ui" style="margin-top:24px">
        <div class="wa-av" style="width:92px;height:92px;margin:0 auto 12px;font-size:2.2rem">${peer.photoUrl ? `<img src="${esc(peer.photoUrl)}" alt="">` : init(peer.name)}</div>
        <h2 style="margin:0 0 4px">${esc(peer.name)}</h2>
        <div id="waCallStatus" style="color:#bae6fd;font-size:.9rem">${isIncoming ? (isVid ? '📹 Incoming Video Call...' : '📞 Incoming Voice Call...') : 'कॉल लगाई जा रही है...'}</div>
      </div>
      <div class="wa-call-ui" id="waCallBtns" style="display:flex;gap:14px;align-items:center">
        ${isIncoming ? `<button type="button" id="waCallAns" style="width:62px;height:62px;border-radius:50%;border:0;background:#22c55e;color:#fff;font-size:1.5rem;cursor:pointer">📞</button>` : ''}
        ${isVid ? `<button type="button" id="waCallFlip" style="width:52px;height:52px;border-radius:50%;border:1px solid rgba(255,255,255,.35);background:rgba(255,255,255,.12);color:#fff;font-size:1.15rem;cursor:pointer" ${isIncoming ? 'hidden' : ''}>🔄</button>` : ''}
        <button type="button" id="waCallMute" style="width:52px;height:52px;border-radius:50%;border:1px solid rgba(255,255,255,.35);background:rgba(255,255,255,.12);color:#fff;font-size:1.2rem;cursor:pointer" ${isIncoming ? 'hidden' : ''}>🎙️</button>
        <button type="button" id="waCallEnd" style="width:62px;height:62px;border-radius:50%;border:0;background:#ef4444;color:#fff;font-size:1.5rem;cursor:pointer">📵</button>
      </div>`;
    document.body.appendChild(ov);

    let localStream = null;
    let pc = null;
    let muted = false;
    let facing = 'user';
    let callTimer = null;
    let callSec = 0;
    const pendingIce = [];
    const sendSig = (kind, payload = null) => api('/wa/call-signal', { method: 'POST', body: { toId: peer.id, kind, mode, payload } }).catch(() => ({ delivered: 0 }));
    const startTimer = () => {
      stopRing();
      if (callTimer) return;
      callTimer = setInterval(() => {
        callSec++;
        const mm = String(Math.floor(callSec / 60)).padStart(2, '0');
        const ss = String(callSec % 60).padStart(2, '0');
        if ($('#waCallStatus', ov)) $('#waCallStatus', ov).textContent = `🟢 Connected • ${mm}:${ss}`;
      }, 1000);
    };
    const drainIce = async () => {
      if (!pc || !pc.remoteDescription) return;
      while (pendingIce.length) {
        const cand = pendingIce.shift();
        await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => { });
      }
    };
    const cleanup = (notify = false) => {
      stopRing();
      if (notify) sendSig('hangup');
      if (callTimer) { clearInterval(callTimer); callTimer = null; }
      if (pc) { try { pc.close(); } catch { } pc = null; }
      if (localStream) { localStream.getTracks().forEach((t) => t.stop()); localStream = null; }
      __activeWaCall = null;
      ov.remove();
    };
    const startMediaAndPc = async () => {
      localStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: isVid ? { facingMode: facing } : false });
      const lv = $('#waLocVid', ov);
      if (lv && isVid) { lv.srcObject = localStream; lv.play().catch(() => { }); }
      pc = new RTCPeerConnection(RTC_CFG);
      localStream.getTracks().forEach((t) => pc.addTrack(t, localStream));
      pc.onicecandidate = (e) => { if (e.candidate) sendSig('ice', e.candidate); };
      pc.onconnectionstatechange = () => {
        if (!pc) return;
        if (pc.connectionState === 'connected') startTimer();
        else if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
          if ($('#waCallStatus', ov)) $('#waCallStatus', ov).textContent = '⚠️ कनेक्शन कमज़ोर / टूट गया';
        }
      };
      pc.ontrack = (e) => {
        const rv = isVid ? $('#waRemVid', ov) : $('#waRemAud', ov);
        if (rv && e.streams[0]) { rv.srcObject = e.streams[0]; rv.play().catch(() => { }); }
        startTimer();
      };
      return pc;
    };

    __activeWaCall = {
      peerId: peer.id,
      onSignal: async (sig) => {
        try {
          if (sig.kind === 'hangup' || sig.kind === 'reject') { toast('कॉल समाप्त हुई', 'ok'); cleanup(false); return; }
          if (sig.kind === 'answer' && pc && sig.payload) {
            await pc.setRemoteDescription(new RTCSessionDescription(sig.payload));
            await drainIce();
          } else if (sig.kind === 'ice' && sig.payload) {
            if (pc && pc.remoteDescription) await pc.addIceCandidate(new RTCIceCandidate(sig.payload)).catch(() => { });
            else pendingIce.push(sig.payload);
          }
        } catch { }
      }
    };

    $('#waCallEnd', ov).onclick = () => cleanup(true);
    $('#waCallMute', ov).onclick = () => {
      muted = !muted;
      if (localStream) localStream.getAudioTracks().forEach((t) => { t.enabled = !muted; });
      $('#waCallMute', ov).textContent = muted ? '🔇' : '🎙️';
    };
    if ($('#waCallFlip', ov)) {
      $('#waCallFlip', ov).onclick = async () => {
        if (!isVid || !pc) return;
        facing = facing === 'user' ? 'environment' : 'user';
        try {
          const ns = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing }, audio: false });
          const newTrack = ns.getVideoTracks()[0];
          const sender = pc.getSenders().find((s) => s.track && s.track.kind === 'video');
          if (sender) await sender.replaceTrack(newTrack);
          if (localStream) localStream.getVideoTracks().forEach((t) => { t.stop(); localStream.removeTrack(t); });
          localStream.addTrack(newTrack);
          const lv = $('#waLocVid', ov);
          if (lv) { lv.srcObject = localStream; lv.play().catch(() => { }); }
        } catch { toast('कैमरा नहीं बदला जा सका', 'err'); }
      };
    }

    if (isIncoming) {
      $('#waCallAns', ov).onclick = async () => {
        try {
          stopRing();
          $('#waCallAns', ov).remove();
          $('#waCallMute', ov).hidden = false;
          if ($('#waCallFlip', ov)) $('#waCallFlip', ov).hidden = false;
          $('#waCallStatus', ov).textContent = 'कनेक्ट हो रहा है...';
          await startMediaAndPc();
          await pc.setRemoteDescription(new RTCSessionDescription(offerPayload));
          await drainIce();
          const ans = await pc.createAnswer();
          await pc.setLocalDescription(ans);
          await sendSig('answer', ans);
        } catch (e) { toast('Call connect नहीं हो सकी (Mic/Cam अनुमति देखें)', 'err'); cleanup(true); }
      };
    } else {
      try {
        await startMediaAndPc();
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        const sr = await sendSig('offer', offer);
        if ($('#waCallStatus', ov)) {
          $('#waCallStatus', ov).textContent = (sr && sr.delivered > 0) ? '🔔 Ringing...' : '⚠️ User ऑफ़लाइन हैं — Push अलर्ट भेजा गया';
        }
      } catch (e) { toast('Mic/Cam अनुमति बंद है', 'err'); cleanup(false); }
    }
  }

  function ensureBhartiFab(show = true) {
    let btn = $('#bhartiFab');
    if (!show) { if (btn) btn.remove(); return; }
    if (!btn) {
      btn = document.createElement('button');
      btn.id = 'bhartiFab';
      btn.type = 'button';
      btn.className = 'bharti-fab';
      btn.innerHTML = '<img src="/bharti-avatar.jpg" alt="BHARTI" onerror="this.style.display=\'none\'"><span>BHARTI</span>';
      btn.onclick = () => openBhartiChat();
      document.body.appendChild(btn);
    }
  }

  async function openBhartiChat() {
    if ($('.bharti-ov')) return;
    const sk = getBhartiSessionKey();
    const ov = document.createElement('div');
    ov.className = 'bharti-ov';
    ov.innerHTML = `
    <div class="bharti-win">
      <div class="bh-head">
        <div style="display:flex;align-items:center;gap:10px;min-width:0">
          <div class="bh-av"><img src="/bharti-avatar.jpg" alt="BHARTI" onerror="this.parentNode.textContent='🤖'"></div>
          <div style="min-width:0">
            <b style="display:block;font-size:.98rem;color:var(--gold)">BHARTI • Director Desk</b>
            <span class="bh-status" id="bhStatusPill">🟢 Director Guide Active</span>
          </div>
        </div>
        <button type="button" class="pill-btn" id="bhCloseBtn">✕ बंद</button>
      </div>
      ${!S.user ? `<div class="bh-guest-bar">
        <input id="bhGuestName" placeholder="आपका नाम (वैकल्पिक)" value="${esc((() => { try { return localStorage.getItem('bbcc_gn') || ''; } catch (e) { return ''; } })())}">
        <input id="bhGuestPhone" type="tel" maxlength="10" placeholder="मोबाइल (10 अंक)" value="${esc((() => { try { return localStorage.getItem('bbcc_gp') || ''; } catch (e) { return ''; } })())}">
      </div>` : ''}
      <div class="bh-quick" id="bhQuickBar"></div>
      <div class="bh-body" id="bhBody"><div class="skel"></div></div>
      <form class="bh-foot gemini-foot" id="bhForm">
        <button type="button" class="bh-icon-btn" id="bhMicBtn" title="बोलकर टाइप करें (Voice-to-Text)">🎤</button>
        <input id="bhInput" placeholder="BHARTI से पूछें या बोलकर लिखें..." autocomplete="off">
        <button type="button" class="bh-icon-btn live-talk-btn" id="bhLiveTalkBtn" title="Live Voice Talk">🎙️</button>
        <button type="submit" class="btn sm" id="bhSendBtn">➤</button>
      </form>
      <div class="bh-voice-bar" id="bhVoiceBar" hidden>
        <div class="bh-orb"></div>
        <span id="bhVoiceStatus">सुन रही हूँ... बोलिए</span>
        <button type="button" class="pill-btn" id="bhVoiceStop">बंद करें</button>
      </div>
    </div>
  `;
    document.body.appendChild(ov);

    let state = { thread: null, teachers: [], aiEngine: {}, pollTm: null, typing: false, animateMsgId: '', typedText: '' };
    let typeTimer = null;
    let recognition = null;
    let liveTalkActive = false;
    const stopSpeech = () => { try { if (window.speechSynthesis) window.speechSynthesis.cancel(); } catch (e) {} };
    const stopVoice = () => {
      liveTalkActive = false;
      try { if (recognition) recognition.stop(); } catch (e) {}
      recognition = null;
      stopSpeech();
      const vb = $('#bhVoiceBar', ov); if (vb) vb.hidden = true;
      const mb = $('#bhMicBtn', ov); if (mb) mb.classList.remove('active');
      const lb = $('#bhLiveTalkBtn', ov); if (lb) lb.classList.remove('active');
    };
    const closeOv = () => { stopVoice(); clearInterval(state.pollTm); clearInterval(typeTimer); window.__reloadActiveBharti = null; ov.remove(); };
    $('#bhCloseBtn', ov).onclick = closeOv;
    ov.addEventListener('click', (e) => { if (e.target === ov) closeOv(); });

    function renderStatusAndChips() {
      const t = state.thread || {};
      const pill = $('#bhStatusPill', ov);
      if (t.mode === 'waiting_staff') {
        pill.className = 'bh-status wait live-pulse';
        pill.textContent = `⏳ ${t.targetStaffName || 'Admin / Director'} ऑनलाइन हो रहे हैं...`;
      } else if (t.mode === 'live_connected') {
        pill.className = 'bh-status';
        pill.textContent = `🟢 Live Connected: ${t.targetStaffName || 'Admin / Director'}`;
      } else {
        pill.className = 'bh-status';
        pill.textContent = '🟢 BHARTI Live • 24h Auto-Clear';
      }

      const qb = $('#bhQuickBar', ov);
      const isStaffUser = S.user && ['admin', 'director', 'teacher'].includes(S.user.role);
      if (isStaffUser) {
        qb.innerHTML = `
        <button type="button" class="bh-chip gold" data-prefill="Class 10 Geography sansadhan ka 10 MCQ CBT test 15 minute ka bana do">📝 MCQ CBT बनवाएं</button>
        <button type="button" class="bh-chip" data-prefill="notice bhej: कल सुबह क्लास समय पर शुरू होगी।">📢 Notice भेजें</button>
        <button type="button" class="bh-chip" data-q="aaj ka mcq report bhej do">📊 MCQ रिपोर्ट</button>
        <button type="button" class="bh-chip" data-prefill="yaad rakhna: सवाल यहाँ | सही उत्तर यहाँ">🧠 Memory सेव</button>
      `;
        qb.querySelectorAll('[data-prefill]').forEach((b) => {
          b.onclick = () => { const inp = $('#bhInput', ov); if (inp) { inp.value = b.dataset.prefill; inp.focus(); } };
        });
      } else if (S.user) {
        qb.innerHTML = `
        <button type="button" class="bh-chip gold" data-act="connect-teacher">👨‍🏫 Teacher से बात</button>
        <button type="button" class="bh-chip gold" data-act="connect-admin">🛡️ Admin / Director से बात</button>
        <button type="button" class="bh-chip" data-q="मेरी अपलोड PDF बुक से महत्वपूर्ण टॉपिक समझाएं">📖 PDF Study</button>
        ${(t.mode === 'waiting_staff' || t.mode === 'live_connected') ? '<button type="button" class="bh-chip" data-act="back-ai">🤖 वापस AI Mode</button>' : ''}
      `;
      } else {
        qb.innerHTML = `
        <button type="button" class="bh-chip" data-q="कोचिंग के सभी Courses व बैच की जानकारी दें">📚 Courses</button>
        <button type="button" class="bh-chip" data-q="Director Santosh Sir और पते के बारे में बताएं">🏛️ Director</button>
        <button type="button" class="bh-chip" data-q="नया Admission और रजिस्ट्रेशन कैसे करें?">🎓 Admission</button>
        <button type="button" class="bh-chip gold" data-act="connect-admin">🛡️ Admin / Director Live Chat</button>
        ${(t.mode === 'waiting_staff' || t.mode === 'live_connected') ? '<button type="button" class="bh-chip" data-act="back-ai">🤖 वापस AI Mode</button>' : ''}
      `;
      }
      qb.querySelectorAll('[data-q]').forEach((b) => { b.onclick = () => sendChat({ message: b.dataset.q }); });
      const cTch = $('[data-act="connect-teacher"]', qb);
      if (cTch) cTch.onclick = openTeacherPickerOrConnect;
      const cAdm = $('[data-act="connect-admin"]', qb);
      if (cAdm) cAdm.onclick = () => sendChat({ connectRole: 'admin', message: 'कृपया Admin / Director को ऑनलाइन चैट में Active करें।' });
      const bAi = $('[data-act="back-ai"]', qb);
      if (bAi) bAi.onclick = async () => {
        try {
          const r = await api('/bharti/mode', { method: 'POST', body: { threadId: state.thread.id, sessionKey: sk, mode: 'ai' } });
          state.thread = r.thread;
          renderThread();
          toast('BHARTI चैट वापस चालू हो गया 😊', 'ok');
        } catch (e) { toast(e.message, 'err'); }
      };
    }

    function openTeacherPickerOrConnect() {
      const tchs = (state.teachers || []).filter((x) => x.role === 'teacher');
      if (!tchs.length) {
        sendChat({ connectRole: 'teacher', message: 'कृपया मुझे Teacher से लाइव चैट में जोड़ें।' });
        return;
      }
      const pk = sheet(`<h3>👨‍🏫 किस Teacher से बात करनी है?</h3>
      <p class="mut">चुनते ही उन Teacher को ईमेल अलर्ट जाएगा और वे यहीं चैट में जुड़ जाएंगे:</p>
      <button type="button" class="btn block" data-tid="" style="margin-bottom:8px">👨‍🏫 किसी भी उपलब्ध Teacher से जोड़ें</button>
      ${tchs.map((t) => `<button type="button" class="btn ghost block" data-tid="${esc(t.id)}" style="margin-bottom:8px">👨‍🏫 ${esc(t.name)}</button>`).join('')}`);
      pk.querySelectorAll('[data-tid]').forEach((b) => {
        b.onclick = () => {
          const tid = b.dataset.tid;
          pk.close();
          sendChat({ connectRole: 'teacher', connectStaffId: tid, message: 'कृपया मुझे Teacher से लाइव चैट में जोड़ें।' });
        };
      });
    }

    function renderThread() {
      const body = $('#bhBody', ov);
      const msgs = (state.thread && Array.isArray(state.thread.messages)) ? state.thread.messages : [];
      const welcome = S.user
        ? `नमस्ते **${S.user.name}**! मैं **BHARTI** (Director Desk AI Help) हूँ।\nआप मुझसे पढ़ाई, PDF बुक्स या कोई भी मदद पूछ सकते हैं — और यदि कोई समस्या हो तो मैं तुरंत **Admin / Director** को यहीं ऑनलाइन चैट में Active कर दूँगी! *(चैट हिस्ट्री 24 घंटे बाद स्वतः हट जाती है)*`
        : `नमस्ते! **BBCC SKILL HUB (bbcc skill hub.com)** में आपका स्वागत है। 🙏\nमैं **BHARTI Help Desk** हूँ — कोर्स, फीस या एडमिशन के बारे में पूछें। जरूरत पड़ने पर मैं यहीं **Admin / Director** को लाइव चैट में जोड़ दूँगी! *(चैट हिस्ट्री 24 घंटे बाद स्वतः हट जाती है)*`;

      const allMsgs = [{ sender: 'bharti', senderName: 'BHARTI (Director Desk)', text: welcome }, ...msgs];
      const htmlParts = allMsgs.map((m) => {
        const displayTxt = (state.animateMsgId && m.id === state.animateMsgId) ? state.typedText : m.text;
        return `
      <div class="bh-msg ${esc(m.sender || 'bharti')} bh-canvas-card" data-msg-id="${esc(m.id || '')}">
        <div class="bh-msg-top">
          <span class="bh-sender">${esc(m.senderName || (m.sender === 'user' ? 'आप' : 'BHARTI'))}</span>
          ${(m.sender !== 'user' && (m.text || '').length > 60) ? `<button type="button" class="bh-copy-btn" data-copy-msg="${esc(m.id || '')}" title="कॉपी करें">📋</button>` : ''}
        </div>
        <div class="bh-msg-txt">${formatBhartiText(displayTxt)}</div>
        ${Array.isArray(m.matchedBooks) && m.matchedBooks.length ? `<div class="bh-books">${m.matchedBooks.map((b) => `<span class="tag ${b.unlocked ? 'open' : 'lock'}">📕 ${esc(b.title)}</span>`).join('')}</div>` : ''}
      </div>`;
      });
      if (state.typing) {
        htmlParts.push('<div class="bh-msg bharti"><span class="bh-sender">BHARTI • टाइप कर रही हैं</span><div class="bh-typing"><i></i><i></i><i></i></div></div>');
      }
      body.innerHTML = htmlParts.join('');
      body.querySelectorAll('[data-copy-msg]').forEach((cb) => {
        cb.onclick = async () => {
          const found = allMsgs.find((x) => (x.id || '') === cb.dataset.copyMsg);
          if (!found) return;
          try { await navigator.clipboard.writeText(found.text || ''); toast('कॉपी हो गया 📋', 'ok'); }
          catch { toast('कॉपी नहीं हो सका', 'err'); }
        };
      });
      body.scrollTop = body.scrollHeight;
      renderStatusAndChips();
    }

    function animateReplyMessage(msgObj) {
      if (!msgObj || !msgObj.id || !msgObj.text) { renderThread(); return; }
      clearInterval(typeTimer);
      const full = String(msgObj.text);
      const prefersReduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (prefersReduced) { state.animateMsgId = ''; renderThread(); return; }
      state.animateMsgId = msgObj.id;
      state.typedText = '';
      renderThread();
      let idx = 0;
      const step = Math.max(2, Math.ceil(full.length / 55));
      const safeId = (typeof CSS !== 'undefined' && CSS.escape) ? CSS.escape(msgObj.id) : String(msgObj.id).replace(/[^a-zA-Z0-9_-]/g, '\\$&');
      typeTimer = setInterval(() => {
        if (!document.body.contains(ov)) { clearInterval(typeTimer); return; }
        idx = Math.min(full.length, idx + step);
        state.typedText = full.slice(0, idx);
        const node = ov.querySelector(`[data-msg-id="${safeId}"] .bh-msg-txt`);
        const bodyEl = $('#bhBody', ov);
        if (node) node.innerHTML = formatBhartiText(state.typedText);
        if (bodyEl) bodyEl.scrollTop = bodyEl.scrollHeight;
        if (idx >= full.length) {
          clearInterval(typeTimer);
          state.animateMsgId = '';
        }
      }, 18);
    }

    async function refreshActiveThread() {
      if (!document.body.contains(ov) || !state.thread) return;
      try {
        const r = await api(`/bharti/thread/${state.thread.id}?sessionKey=${encodeURIComponent(sk)}`);
        if (r.thread && ((r.thread.messages || []).length !== (state.thread.messages || []).length || r.thread.mode !== state.thread.mode)) {
          state.thread = r.thread;
          renderThread();
        }
      } catch (e) { }
    }
    window.__reloadActiveBharti = refreshActiveThread;

    async function sendChat({ message, connectRole = '', connectStaffId = '', fromVoice = false }) {
      const inp = $('#bhInput', ov);
      const btn = $('#bhSendBtn', ov);
      const guestName = $('#bhGuestName', ov) ? $('#bhGuestName', ov).value.trim() : '';
      const guestPhone = $('#bhGuestPhone', ov) ? $('#bhGuestPhone', ov).value.trim() : '';
      try {
        if (guestName) localStorage.setItem('bbcc_gn', guestName);
        if (guestPhone) localStorage.setItem('bbcc_gp', guestPhone);
      } catch (e) { }

      clearInterval(typeTimer);
      state.animateMsgId = '';
      if (state.thread) {
        state.thread.messages = (state.thread.messages || []).concat([{ id: 'tmp_' + Date.now(), sender: 'user', senderName: S.user ? S.user.name : (guestName || 'आप'), text: message }]);
      }
      state.typing = true;
      if (inp && !connectRole) inp.value = '';
      renderThread();

      btn.disabled = true;
      try {
        const r = await api('/bharti/chat', {
          method: 'POST',
          body: { sessionKey: sk, message, guestName, guestPhone, connectRole, connectStaffId }
        });
        state.typing = false;
        state.thread = r.thread;
        animateReplyMessage(r.replyMsg);
        if (fromVoice && liveTalkActive && r.replyMsg && r.replyMsg.text) {
          speakBharti(r.replyMsg.text, () => {
            if (liveTalkActive && document.body.contains(ov)) startSpeechInput(true);
          });
        }
        setupLivePoll();
      } catch (e) {
        state.typing = false;
        renderThread();
        toast(e.message, 'err');
      }
      finally { btn.disabled = false; }
    }

    function setupLivePoll() {
      clearInterval(state.pollTm);
      if (!state.thread || !['waiting_staff', 'live_connected'].includes(state.thread.mode)) return;
      state.pollTm = setInterval(() => {
        if (!document.body.contains(ov)) { clearInterval(state.pollTm); return; }
        if (document.hidden) return;
        refreshActiveThread();
      }, 4000);
    }

    const speakBharti = (txt, onDone) => {
      if (!liveTalkActive || !('speechSynthesis' in window)) { if (onDone) onDone(); return; }
      try {
        stopSpeech();
        const clean = String(txt || '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/[*_`>#]/g, '').slice(0, 500);
        const ut = new SpeechSynthesisUtterance(clean);
        ut.lang = 'hi-IN';
        ut.rate = 1.02;
        const vb = $('#bhVoiceStatus', ov);
        if (vb) vb.textContent = '🔊 BHARTI बोल रही हैं...';
        ut.onend = () => { if (onDone) onDone(); };
        ut.onerror = () => { if (onDone) onDone(); };
        window.speechSynthesis.speak(ut);
      } catch (e) { if (onDone) onDone(); }
    };

    const startSpeechInput = (isLiveMode) => {
      const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!SR) { toast('इस ब्राउज़र में Voice-to-Text उपलब्ध नहीं है — Chrome उपयोग करें।', 'err'); return; }
      stopVoice();
      liveTalkActive = !!isLiveMode;
      const vb = $('#bhVoiceBar', ov);
      const vs = $('#bhVoiceStatus', ov);
      const mb = $('#bhMicBtn', ov);
      const lb = $('#bhLiveTalkBtn', ov);
      if (vb) vb.hidden = false;
      if (isLiveMode && lb) lb.classList.add('active');
      if (!isLiveMode && mb) mb.classList.add('active');
      if (vs) vs.textContent = isLiveMode ? '🎙️ Live Talk चालू — बोलिए...' : '🎤 सुन रही हूँ... बोलिए';
      try {
        recognition = new SR();
        recognition.lang = 'hi-IN';
        recognition.interimResults = true;
        recognition.maxAlternatives = 1;
        let finalTxt = '';
        recognition.onresult = (ev) => {
          let interim = '';
          for (let i = ev.resultIndex; i < ev.results.length; i++) {
            const tr = ev.results[i][0].transcript;
            if (ev.results[i].isFinal) finalTxt += tr;
            else interim += tr;
          }
          const inp = $('#bhInput', ov);
          if (inp) inp.value = (finalTxt || interim).trim();
          if (vs) vs.textContent = (finalTxt || interim).trim() || 'सुन रही हूँ...';
        };
        recognition.onerror = () => { if (!liveTalkActive) stopVoice(); };
        recognition.onend = () => {
          const txt = (($('#bhInput', ov) && $('#bhInput', ov).value) || finalTxt).trim();
          if (isLiveMode && txt && liveTalkActive) {
            sendChat({ message: txt, fromVoice: true });
          } else if (!isLiveMode) {
            stopVoice();
            if (txt) { const inp = $('#bhInput', ov); if (inp) inp.focus(); }
          } else {
            stopVoice();
          }
        };
        recognition.start();
      } catch (e) { stopVoice(); }
    };

    if ($('#bhMicBtn', ov)) $('#bhMicBtn', ov).onclick = () => startSpeechInput(false);
    if ($('#bhLiveTalkBtn', ov)) $('#bhLiveTalkBtn', ov).onclick = () => liveTalkActive ? stopVoice() : startSpeechInput(true);
    if ($('#bhVoiceStop', ov)) $('#bhVoiceStop', ov).onclick = stopVoice;

    $('#bhForm', ov).addEventListener('submit', (e) => {
      e.preventDefault();
      const txt = ($('#bhInput', ov).value || '').trim();
      if (!txt) return;
      sendChat({ message: txt });
    });

    try {
      const initData = await api(`/bharti/init?sessionKey=${encodeURIComponent(sk)}`);
      state.thread = initData.thread;
      state.teachers = initData.teachers || [];
      state.aiEngine = initData.aiEngine || {};
      renderThread();
      setupLivePoll();
    } catch (e) {
      $('#bhBody', ov).innerHTML = `<div class="empty">${esc(e.message)}</div>`;
    }
  }

  function openStaffLiveChatSheet(initialThread) {
    if (!initialThread) return;
    let cur = initialThread;
    const ov = document.createElement('div');
    ov.className = 'bharti-ov';
    ov.innerHTML = `
    <div class="bharti-win">
      <div class="bh-head">
        <div style="display:flex;align-items:center;gap:10px;min-width:0">
          <div class="bh-av">💬</div>
          <div style="min-width:0">
            <b style="display:block;font-size:.96rem;color:var(--gold)">${esc(cur.userName || 'Student')} ${cur.userRoll ? '(' + esc(cur.userRoll) + ')' : ''}</b>
            <span class="bh-status" id="stChatBadge">${cur.mode === 'live_connected' ? '🟢 Live Connected' : '⏳ Waiting for Reply'}</span>
          </div>
        </div>
        <div style="display:flex;gap:6px">
          <button type="button" class="pill-btn" id="stDoneBtn">✅ End Chat</button>
          <button type="button" class="pill-btn" id="stCloseBtn">✕</button>
        </div>
      </div>
      <div class="bh-body" id="stChatBody"></div>
      <form class="bh-foot" id="stChatForm">
        <input id="stReplyInp" placeholder="Student को लाइव जवाब लिखें (पहली बार Email भी जाएगा)..." required autocomplete="off">
        <button type="submit" class="btn sm" id="stSendBtn">जवाब भेजें ➤</button>
      </form>
    </div>
  `;
    document.body.appendChild(ov);

    let pollTm = null;
    const closeOv = () => { clearInterval(pollTm); ov.remove(); if (location.hash === '#/dash') go(); };
    $('#stCloseBtn', ov).onclick = closeOv;
    ov.addEventListener('click', (e) => { if (e.target === ov) closeOv(); });

    function draw() {
      const body = $('#stChatBody', ov);
      const badge = $('#stChatBadge', ov);
      badge.className = cur.mode === 'live_connected' ? 'bh-status' : 'bh-status wait';
      badge.textContent = cur.mode === 'live_connected' ? '🟢 Live Connected' : '⏳ Waiting for Reply';
      body.innerHTML = (cur.messages || []).map((m) => `
      <div class="bh-msg ${esc(m.sender === 'user' ? 'user' : (m.sender || 'bharti'))}">
        <span class="bh-sender">${esc(m.senderName || m.sender)}</span>
        <div>${formatBhartiText(m.text)}</div>
      </div>
    `).join('') || '<div class="empty">कोई संदेश नहीं</div>';
      body.scrollTop = body.scrollHeight;
    }

    $('#stChatForm', ov).addEventListener('submit', async (e) => {
      e.preventDefault();
      const inp = $('#stReplyInp', ov);
      const btn = $('#stSendBtn', ov);
      const text = (inp.value || '').trim();
      if (!text) return;
      btn.disabled = true;
      try {
        const r = await api(`/bharti/thread/${cur.id}/reply`, { method: 'POST', body: { text } });
        cur = r.thread;
        inp.value = '';
        draw();
        toast('जवाब भेज दिया गया ✅ (Student को सूचना भेजी गई)', 'ok');
      } catch (er) { toast(er.message, 'err'); }
      finally { btn.disabled = false; }
    });

    $('#stDoneBtn', ov).onclick = async () => {
      try {
        await api('/bharti/mode', { method: 'POST', body: { threadId: cur.id, mode: 'ai' } });
        toast('लाइव चैट बंद होकर AI मोड पर लौट आई ✅', 'ok');
        closeOv();
      } catch (er) { toast(er.message, 'err'); }
    };

    draw();
    const pollStaffThread = async () => {
      if (!document.body.contains(ov)) { clearInterval(pollTm); return; }
      if (document.hidden) return;
      try {
        const r = await api(`/bharti/thread/${cur.id}`);
        if (r.thread && ((r.thread.messages || []).length !== (cur.messages || []).length || r.thread.mode !== cur.mode)) {
          cur = r.thread;
          draw();
        }
      } catch (e) { }
    };
    window.__reloadActiveBharti = pollStaffThread;
    pollTm = setInterval(pollStaffThread, 4000);
  }

  function openMcqAnswerKeyModal(test) {
  const qs = test.questions || [];
  const picked = (test.myResult && Array.isArray(test.myResult.answers)) ? test.myResult.answers : [];
  sheet(`<h3>📊 ${esc(test.title)} — Answer Key</h3>
    <div style="font-size:1.1rem;font-weight:800;color:#6ee7b7;margin-bottom:10px">आपका स्कोर: ${test.myResult ? `${test.myResult.score} / ${test.myResult.total}` : '-'}</div>
    <div style="max-height:60dvh;overflow-y:auto;display:flex;flex-direction:column;gap:8px">
      ${qs.map((q, i) => {
        const my = picked[i] !== undefined ? Number(picked[i]) : -1;
        const ok = my === Number(q.ansIndex);
        return `<div style="padding:10px;border-radius:12px;background:rgba(255,255,255,.04);border:1px solid ${ok ? 'rgba(52,211,153,.45)' : 'rgba(248,113,113,.45)'}">
          <div style="font-weight:700;margin-bottom:4px">${i + 1}. ${esc(q.q)}</div>
          <div style="font-size:.82rem;color:#6ee7b7">✅ सही उत्तर: ${'ABCD'[q.ansIndex] || ''}) ${esc((q.options || [])[q.ansIndex] || '')}</div>
          <div style="font-size:.8rem;color:${ok ? '#a7f3d0' : '#fca5a5'}">${my >= 0 ? `आपका चयन: ${'ABCD'[my] || ''}) ${esc((q.options || [])[my] || '')}` : 'आपने उत्तर नहीं चुना'}</div>
        </div>`;
      }).join('')}
    </div>`);
}

function openMcqExamModal(test, onDone) {
  const qs = test.questions || [];
  let idx = 0;
  const picks = new Array(qs.length).fill(-1);
  let leftSec = (test.durationMin || 15) * 60;
  let tmr = null;
  let camStream = null;
  let startPhoto = '';
  let submitted = false;

  const ov = document.createElement('div');
  ov.className = 'live-ov';
  ov.style.cssText = 'z-index:150;background:#050b18;display:flex;flex-direction:column;padding:14px;overflow-y:auto';
  ov.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px">
      <b style="color:var(--gold);font-size:.98rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">📝 ${esc(test.title)}</b>
      <div style="display:flex;align-items:center;gap:8px;flex:none">
        <span class="pill" id="cbtTimer" style="background:rgba(239,68,68,.22);color:#fca5a5;font-weight:800">⏱ --:--</span>
        <button type="button" class="btn ghost sm" id="cbtExitBtn">✕</button>
      </div>
    </div>
    <div id="cbtCamBox" style="position:fixed;right:12px;bottom:14px;width:96px;height:122px;border-radius:14px;overflow:hidden;border:2px solid #38bdf8;background:#000;z-index:1005;box-shadow:0 8px 24px rgba(0,0,0,.6)">
      <video id="cbtCamVid" autoplay muted playsinline style="width:100%;height:100%;object-fit:cover;transform:scaleX(-1)"></video>
      <span style="position:absolute;left:4px;bottom:3px;font-size:.6rem;background:rgba(0,0,0,.65);padding:1px 5px;border-radius:6px;color:#7dd3fc">🔴 Live Cam</span>
    </div>
    <div id="cbtWrap" style="flex:1;max-width:720px;width:100%;margin:0 auto;padding-bottom:140px"></div>
  `;
  document.body.appendChild(ov);

  const snapCam = () => {
    try {
      const vid = $('#cbtCamVid', ov);
      if (!vid || vid.readyState < 2) return '';
      const c = document.createElement('canvas');
      c.width = 240; c.height = 180;
      c.getContext('2d').drawImage(vid, 0, 0, 240, 180);
      return c.toDataURL('image/jpeg', 0.62);
    } catch { return ''; }
  };
  const cleanup = () => {
    if (tmr) { clearInterval(tmr); tmr = null; }
    if (camStream) { camStream.getTracks().forEach((t) => t.stop()); camStream = null; }
    try { if (document.fullscreenElement) document.exitFullscreen().catch(() => { }); } catch { }
  };
  const closeAll = () => { cleanup(); ov.remove(); if (onDone) onDone(); };

  // Request Fullscreen + Live Front Camera + Start Photo Capture
  try { ov.requestFullscreen().catch(() => { }); } catch { }
  if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
    navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 320 }, height: { ideal: 240 } }, audio: false })
      .then((s) => {
        camStream = s;
        const vid = $('#cbtCamVid', ov);
        if (vid) { vid.srcObject = s; vid.play().catch(() => { }); }
        setTimeout(() => { startPhoto = snapCam(); }, 900);
      })
      .catch(() => {
        const cb = $('#cbtCamBox', ov);
        if (cb) cb.innerHTML = '<div style="display:grid;place-items:center;height:100%;font-size:.66rem;text-align:center;color:#fca5a5;padding:4px">📷 कैमरा अनुमति बंद</div>';
      });
  }

  $('#cbtExitBtn', ov).onclick = () => {
    if (submitted || confirm('टेस्ट अधूरा छोड़कर बाहर निकलना चाहते हैं?')) closeAll();
  };

  const submitExam = async () => {
    if (submitted) return;
    submitted = true;
    const endPhoto = snapCam();
    if (tmr) { clearInterval(tmr); tmr = null; }
    $('#cbtWrap', ov).innerHTML = '<div style="text-align:center;padding:40px 10px"><h3>⏳ टेस्ट सबमिट हो रहा है...</h3></div>';
    try {
      const r = await api(`/mcq/tests/${encodeURIComponent(test.id)}/submit`, {
        method: 'POST',
        body: { answers: picks, startPhoto, endPhoto }
      });
      cleanup();
      const cb = $('#cbtCamBox', ov); if (cb) cb.remove();
      $('#cbtWrap', ov).innerHTML = `<div style="text-align:center;padding:24px 12px;background:rgba(255,255,255,.04);border:1px solid rgba(52,211,153,.4);border-radius:20px;margin-top:20px">
        <div style="font-size:3rem">✅</div>
        <h3 style="color:var(--gold);margin:6px 0">${esc(test.title)}</h3>
        <p style="font-size:.96rem;line-height:1.55;color:#e2e8f0">${esc(r.message || 'आपका टेस्ट सफलतापूर्वक सबमिट हो गया! Admin द्वारा Result जारी करने पर आपके Dashboard और Email पर मिलेगा।')}</p>
        <button type="button" class="btn block" id="cbtCloseDone" style="margin-top:14px">Dashboard पर लौटें</button>
      </div>`;
      $('#cbtCloseDone', ov).onclick = () => { ov.remove(); if (onDone) onDone(); };
    } catch (e) {
      submitted = false;
      toast(e.message, 'err');
      renderQ();
    }
  };

  const renderQ = () => {
    const q = qs[idx];
    if (!q) return submitExam();
    const answered = picks.filter((x) => x >= 0).length;
    $('#cbtWrap', ov).innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;font-size:.82rem" class="mut">
        <span>प्रश्न ${idx + 1} / ${qs.length}</span>
        <span>उत्तर दिए: ${answered}/${qs.length}</span>
      </div>
      <div style="display:flex;gap:5px;flex-wrap:wrap;margin-bottom:12px">
        ${qs.map((_, qi) => `<button type="button" data-qjump="${qi}" style="width:30px;height:30px;border-radius:8px;border:1px solid ${qi === idx ? 'var(--gold)' : 'rgba(148,163,184,.25)'};background:${picks[qi] >= 0 ? 'rgba(16,185,129,.28)' : (qi === idx ? 'rgba(245,197,66,.2)' : 'rgba(255,255,255,.04)')};color:#f8fafc;font-weight:700;font-size:.75rem;cursor:pointer">${qi + 1}</button>`).join('')}
      </div>
      <div style="background:rgba(255,255,255,.05);border:1px solid var(--line);border-radius:16px;padding:14px;font-weight:700;font-size:1.05rem;line-height:1.5;margin-bottom:14px">${esc(q.q)}</div>
      <div style="display:flex;flex-direction:column;gap:9px;margin-bottom:16px">
        ${(q.options || []).map((opt, oi) => `<button type="button" class="btn ${picks[idx] === oi ? '' : 'ghost'} block" style="text-align:left;justify-content:flex-start;padding:12px 14px" data-opt="${oi}"><b>${'ABCD'[oi] || oi + 1})</b>&nbsp;${esc(opt)}</button>`).join('')}
      </div>
      <div style="display:flex;gap:8px;justify-content:space-between">
        <button type="button" class="btn ghost sm" id="cbtPrev" ${idx === 0 ? 'disabled' : ''}>⬅ पिछला</button>
        ${idx < qs.length - 1
          ? '<button type="button" class="btn sm" id="cbtNext">अगला ➔</button>'
          : '<button type="button" class="btn sm" id="cbtSubmit" style="background:linear-gradient(135deg,#10b981,#059669);color:#fff">✅ Submit Test</button>'}
      </div>`;
    ov.querySelectorAll('[data-opt]').forEach((b) => { b.onclick = () => { picks[idx] = Number(b.dataset.opt); renderQ(); }; });
    ov.querySelectorAll('[data-qjump]').forEach((b) => { b.onclick = () => { idx = Number(b.dataset.qjump); renderQ(); }; });
    if ($('#cbtPrev', ov)) $('#cbtPrev', ov).onclick = () => { if (idx > 0) { idx--; renderQ(); } };
    if ($('#cbtNext', ov)) $('#cbtNext', ov).onclick = () => { if (idx < qs.length - 1) { idx++; renderQ(); } };
    if ($('#cbtSubmit', ov)) $('#cbtSubmit', ov).onclick = () => { if (confirm('टेस्ट Final Submit करें? (दोबारा देने की अनुमति नहीं है)')) submitExam(); };
  };
  renderQ();
  const updTimer = () => {
    const p = $('#cbtTimer', ov);
    if (p) p.textContent = `⏱ ${String(Math.floor(leftSec / 60)).padStart(2, '0')}:${String(leftSec % 60).padStart(2, '0')}`;
  };
  updTimer();
  tmr = setInterval(() => {
    if (!document.body.contains(ov)) { cleanup(); return; }
    leftSec--;
    if (leftSec <= 0) submitExam();
    else updTimer();
  }, 1000);
}

function openMcqBuilderModal() {
  const ov = sheet(`<h3>📝 Live CBT MCQ Test Manager</h3>
    <div style="display:flex;gap:6px;margin-bottom:12px">
      <button type="button" class="btn sm" id="tabMcqCreate" style="flex:1">➕ नया टेस्ट</button>
      <button type="button" class="btn ghost sm" id="tabMcqManage" style="flex:1">📋 Manage / Results</button>
    </div>
    <div id="mcqPaneCreate">
      <div style="background:linear-gradient(135deg,rgba(14,165,233,.14),rgba(245,197,66,.12));border:1px solid rgba(56,189,248,.4);border-radius:14px;padding:12px;margin-bottom:12px">
        <b style="color:var(--gold);display:block;margin-bottom:6px">✨ तरीका 1: BHARTI से Topic लिखकर Auto-Generate करें</b>
        <form id="mcqAiForm">
          ${fld('topic', 'Topic / Chapter का नाम *', '', 'text', 'required placeholder="जैसे: Class 10 Geography भारत संसाधन एवं उपयोग"')}
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
            ${fld('count', 'कितने प्रश्न?', '10', 'number', 'min="3" max="30"')}
            ${fld('durationMin', 'समय (मिनट)', '15', 'number', 'min="2" max="180"')}
          </div>
          <label style="display:flex;align-items:center;gap:10px;font-size:.82rem;margin:8px 0;cursor:pointer"><input type="checkbox" id="aiNeverExp" checked style="width:18px;height:18px;margin:0;flex:none"> <span>♾️ Never Expire (कभी डिलीट न हो)</span></label>
          <div id="aiExpWrap" style="display:none;margin-bottom:8px">${fld('expiresAt', 'Expiry Date & Time', '', 'datetime-local')}</div>
          <button type="submit" class="btn block" id="btnAiGenMcq" style="background:linear-gradient(135deg,#0ea5e9,#2563eb);color:#fff">✨ BHARTI से बनाओ व Live Publish करो</button>
        </form>
      </div>
      <details style="background:rgba(255,255,255,.03);border:1px solid var(--line);border-radius:14px;padding:10px 12px">
        <summary style="cursor:pointer;font-weight:700;color:#cbd5e1">📋 तरीका 2: अपने कच्चे प्रश्न-उत्तर (Raw Q&amp;A) पेस्ट करें</summary>
        <form id="mcqBForm" style="margin-top:10px">
          ${fld('title', 'टेस्ट का नाम *', '', 'text', 'required placeholder="जैसे: Class 10 Geography Set 1"')}
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
            ${fld('subject', 'विषय', 'General', 'text', 'placeholder="Geography / Economics"')}
            ${fld('durationMin', 'समय (मिनट)', '15', 'number', 'min="2" max="180"')}
          </div>
          <label style="display:flex;align-items:center;gap:10px;font-size:.82rem;margin:8px 0;cursor:pointer"><input type="checkbox" id="rawNeverExp" checked style="width:18px;height:18px;margin:0;flex:none"> <span>♾️ Never Expire</span></label>
          <div id="rawExpWrap" style="display:none;margin-bottom:8px">${fld('expiresAt', 'Expiry Date & Time', '', 'datetime-local')}</div>
          <div class="f"><label>कच्चे प्रश्न और उत्तर *</label>
            <textarea name="rawText" rows="6" required placeholder="1. भारत की राजधानी क्या है?\nA) मुंबई B) नई दिल्ली C) पटना D) कोलकाता\nAns: B"></textarea>
          </div>
          <button type="submit" class="btn block">🚀 Live CBT Publish करें</button>
        </form>
      </details>
      <button type="button" class="btn ghost block" id="btnSendMcqReport" style="margin-top:10px">📧 आज की Daily Score Report Email करें</button>
    </div>
    <div id="mcqPaneManage" style="display:none"><div id="mcqManageList">${skel}</div></div>`);

  $('#aiNeverExp', ov).onchange = (e) => { $('#aiExpWrap', ov).style.display = e.target.checked ? 'none' : 'block'; };
  $('#rawNeverExp', ov).onchange = (e) => { $('#rawExpWrap', ov).style.display = e.target.checked ? 'none' : 'block'; };

  const loadManageList = async () => {
    const box = $('#mcqManageList', ov);
    box.innerHTML = skel;
    try {
      const r = await api('/mcq/tests');
      const tests = r.tests || [];
      if (!tests.length) { box.innerHTML = '<div class="empty"><big>📝</big>अभी कोई Live CBT टेस्ट नहीं है।</div>'; return; }
      box.innerHTML = tests.map((t) => {
        const expLbl = t.neverExpire ? '♾️ Never Expire' : (t.expiresAt ? '⏳ Exp: ' + fmt(t.expiresAt) : '♾️ Never');
        return `<div style="padding:10px;border-radius:12px;background:rgba(255,255,255,.04);border:1px solid var(--line);margin-bottom:8px">
          <div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start">
            <div style="min-width:0">
              <b>${esc(t.title)}</b>
              <div class="mut" style="font-size:.75rem">${esc(t.subject)} • ${t.total} Qs • ${t.durationMin} min • ${t.subCount || 0} Submissions</div>
              <div class="mut" style="font-size:.72rem">${esc(expLbl)} • By: ${esc(t.createdBy || '-')} ${t.resultsPublished ? '• <b style="color:#6ee7b7">Result Live</b>' : ''}</div>
            </div>
            ${t.canDelete ? `<button type="button" class="btn red sm" data-mdel="${esc(t.id)}">🗑️</button>` : ''}
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">
            <button type="button" class="btn ghost sm" data-mres="${esc(t.id)}">👥 Results &amp; Photos</button>
            ${!t.resultsPublished ? `<button type="button" class="btn sm" data-mpub="${esc(t.id)}" style="background:linear-gradient(135deg,#10b981,#059669);color:#fff">👁️ Show Ans &amp; Email All</button>` : '<span class="tag open">✅ Result Shown</span>'}
          </div>
        </div>`;
      }).join('');
      box.querySelectorAll('[data-mdel]').forEach((b) => {
        b.onclick = async () => {
          if (!confirm('यह Live CBT टेस्ट डिलीट करें?')) return;
          try { await api('/mcq/tests/' + encodeURIComponent(b.dataset.mdel), { method: 'DELETE' }); toast('टेस्ट डिलीट हो गया 🗑️', 'ok'); loadManageList(); }
          catch (e) { toast(e.message, 'err'); }
        };
      });
      box.querySelectorAll('[data-mpub]').forEach((b) => {
        b.onclick = async () => {
          if (!confirm('सभी छात्रों को Score + Answer Key दिखाएं और Email भेजें?')) return;
          try {
            const rr = await api('/mcq/tests/' + encodeURIComponent(b.dataset.mpub) + '/publish-results', { method: 'POST', body: {} });
            toast(`Result Live! ${rr.emailed} छात्रों को Email भेजा गया 🎉`, 'ok');
            loadManageList();
          } catch (e) { toast(e.message, 'err'); }
        };
      });
      box.querySelectorAll('[data-mres]').forEach((b) => {
        b.onclick = async () => {
          try {
            const rr = await api('/mcq/tests/' + encodeURIComponent(b.dataset.mres) + '/results');
            const list = rr.results || [];
            sheet(`<h3>👥 ${esc(rr.test.title)} — Submissions (${list.length})</h3>
              <div style="max-height:65dvh;overflow-y:auto;display:flex;flex-direction:column;gap:10px">
                ${list.length ? list.map((x) => `<div style="padding:10px;border-radius:12px;background:rgba(255,255,255,.04);border:1px solid var(--line)">
                  <div style="display:flex;justify-content:space-between;align-items:center">
                    <b>${esc(x.studentName)} <small class="mut">(${esc(x.studentRoll || '-')})</small></b>
                    <span class="tag open">${x.score} / ${x.total}</span>
                  </div>
                  <div class="mut" style="font-size:.73rem;margin:3px 0 6px">Submitted: ${fmt(x.submittedAt)}</div>
                  <div style="display:flex;gap:8px;flex-wrap:wrap">
                    ${x.startPhoto ? `<div style="text-align:center"><img src="${esc(x.startPhoto)}" style="width:92px;height:70px;object-fit:cover;border-radius:8px;border:1px solid #38bdf8"><div class="mut" style="font-size:.66rem">Start Photo</div></div>` : ''}
                    ${x.endPhoto ? `<div style="text-align:center"><img src="${esc(x.endPhoto)}" style="width:92px;height:70px;object-fit:cover;border-radius:8px;border:1px solid #34d399"><div class="mut" style="font-size:.66rem">End Photo</div></div>` : ''}
                  </div>
                </div>`).join('') : '<div class="empty"><big>📭</big>अभी किसी छात्र ने यह टेस्ट सबमिट नहीं किया है।</div>'}
              </div>`);
          } catch (e) { toast(e.message, 'err'); }
        };
      });
    } catch (e) { box.innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
  };

  $('#tabMcqCreate', ov).onclick = () => {
    $('#tabMcqCreate', ov).className = 'btn sm';
    $('#tabMcqManage', ov).className = 'btn ghost sm';
    $('#mcqPaneCreate', ov).style.display = 'block';
    $('#mcqPaneManage', ov).style.display = 'none';
  };
  $('#tabMcqManage', ov).onclick = () => {
    $('#tabMcqManage', ov).className = 'btn sm';
    $('#tabMcqCreate', ov).className = 'btn ghost sm';
    $('#mcqPaneCreate', ov).style.display = 'none';
    $('#mcqPaneManage', ov).style.display = 'block';
    loadManageList();
  };

  $('#mcqAiForm', ov).onsubmit = async (e) => {
    e.preventDefault();
    const btn = $('#btnAiGenMcq', ov);
    btn.disabled = true; btn.textContent = '⏳ BHARTI प्रश्न बना रही है...';
    const f = new FormData(e.target);
    const neverExpire = $('#aiNeverExp', ov).checked;
    try {
      const r = await api('/mcq/generate', { method: 'POST', body: { topic: f.get('topic'), count: Number(f.get('count')) || 10, durationMin: Number(f.get('durationMin')) || 15, neverExpire, expiresAt: neverExpire ? '' : (f.get('expiresAt') || ''), publishLive: true } });
      toast(`Live CBT Test जारी: ${r.test.questions.length} प्रश्न ✅`, 'ok');
      $('#tabMcqManage', ov).click();
    } catch (err) { toast(err.message, 'err'); }
    finally { btn.disabled = false; btn.textContent = '✨ BHARTI से बनाओ व Live Publish करो'; }
  };

  $('#mcqBForm', ov).onsubmit = async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const neverExpire = $('#rawNeverExp', ov).checked;
    try {
      const r = await api('/mcq/tests', { method: 'POST', body: { title: f.get('title'), subject: f.get('subject'), durationMin: Number(f.get('durationMin')) || 15, neverExpire, expiresAt: neverExpire ? '' : (f.get('expiresAt') || ''), rawText: f.get('rawText'), isLive: true } });
      toast(`Live CBT Test जारी: ${r.test.questions.length} प्रश्न ✅`, 'ok');
      $('#tabMcqManage', ov).click();
    } catch (err) { toast(err.message, 'err'); }
  };
  $('#btnSendMcqReport', ov).onclick = async () => {
    try {
      const r = await api('/mcq/report', { method: 'POST', body: {} });
      toast(`Score Report भेजी गई (${r.count} results → ${r.sent} emails) 📧`, 'ok');
    } catch (err) { toast(err.message, 'err'); }
  };
}

  function vSos(v) {
    v.innerHTML = `<div class="page">
      <h2>🆘 SOS / छात्र सहायता केंद्र</h2>
      <div class="card">
        <h3 style="margin-top:0">📞 तुरंत सहायता (Helpline)</h3>
        <p class="mut">किसी भी क्लास, फीस, ऐप या इमरजेंसी सहायता के लिए सीधे कॉल या शिकायत भेजें:</p>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">
          <a href="tel:9971095964" class="btn sm" style="background:linear-gradient(135deg,#ef4444,#dc2626);color:#fff">📞 Call 9971095964</a>
          <button type="button" class="btn ghost sm" id="sosOpenComplaint">📝 नई शिकायत / SOS भेजें</button>
          <button type="button" class="btn ghost sm" id="sosOpenBharti">💬 BHARTI Help</button>
        </div>
      </div>
      <div id="sosCmpList">${skel}</div>
    </div>`;
    $('#sosOpenComplaint').onclick = () => openComplaintModal();
    $('#sosOpenBharti').onclick = () => openBhartiChat();
    api('/complaints').then((r) => {
      const list = r.complaints || [];
      $('#sosCmpList').innerHTML = `<h3 style="margin:14px 0 8px">📋 मेरी पिछली शिकायतें (${list.length})</h3>` +
        (list.length ? list.map(cmpRow).join('') : '<div class="empty"><big>✅</big>अभी कोई शिकायत दर्ज नहीं है।</div>');
      bindRows(v, [], [], [], [], list);
    }).catch(() => { $('#sosCmpList').innerHTML = ''; });
  }

  function openComplaintModal() {
    const ov = sheet(`<h3>🆘 मदद / शिकायत दर्ज करें</h3>
    <p class="mut">आपकी शिकायत सीधे Admin Dashboard व Admin Email पर जाएगी।</p>
    <form>${fld('subject', 'विषय * (जैसे: नोट्स / फीस / क्लास मदद)', '', 'text', 'required maxlength="120"')}
    <label>समस्या / शिकायत विस्तार से लिखें *</label>
    <textarea name="message" rows="3" required maxlength="600" placeholder="अपनी समस्या लिखें..."></textarea>
    <button type="submit" class="btn block">📩 शिकायत / अनुरोध भेजें</button></form>`);
    onForm(ov, async (d) => {
      const r = await api('/complaints', { method: 'POST', body: d });
      ov.close(); toast(r.message || 'शिकायत भेज दी गई ✅', 'ok'); go();
    });
  }

  function complaintSheet(c) {
    if (!c) return;
    const adm = hasPerm('complaints');
    const ov = sheet(`<h3>🆘 ${esc(c.subject)}</h3>
    ${kv([['Student', c.studentName + (c.roll ? ' (' + c.roll + ')' : '')], ['Mobile', c.phone], ['Email', c.email], ['स्थिति', c.status === 'resolved' ? '✅ Resolved' : '⏳ Open'], ['तारीख', fmt(c.createdAt)]])}
    <div class="card" style="margin:8px 0"><b>समस्या:</b><p class="mut" style="margin:6px 0 0;color:#e2e8f0">${esc(c.message)}</p></div>
    ${c.adminReply ? `<div class="card" style="border-color:rgba(52,211,153,.4);margin:8px 0"><b>Admin का जवाब:</b><p class="mut" style="margin:6px 0 0;color:#6ee7b7">${esc(c.adminReply)}</p></div>` : ''}
    ${adm ? `<form>${fld('adminReply', 'Admin का जवाब लिखें', c.adminReply || '', 'text', 'maxlength="500"')}
      <label>Status</label><select name="status"><option value="open" ${c.status !== 'resolved' ? 'selected' : ''}>Open</option><option value="resolved" ${c.status === 'resolved' ? 'selected' : ''}>Resolved (हल हो गया)</option></select>
      <div class="two"><button type="submit" class="btn">💾 Update</button><button type="button" class="btn red" data-dcmp>🗑️ हटाएं</button></div></form>` : ''}`);
    if (adm) {
      onForm(ov, async (d) => { await api('/complaints/' + c.id, { method: 'PUT', body: d }); ov.close(); toast('अपडेट हो गया ✅', 'ok'); go(); });
      $('[data-dcmp]', ov).onclick = async () => {
        if (!confirm('यह शिकायत हटाएं?')) return;
        try { await api('/complaints/' + c.id, { method: 'DELETE' }); ov.close(); toast('हटाई गई', 'ok'); go(); } catch (e) { toast(e.message, 'err'); }
      };
    }
  }

  function getRecentOpens() {
    if (!S.user) return [];
    try { return JSON.parse(localStorage.getItem('bbcc_recent_open_' + S.user.id) || '[]'); } catch { return []; }
  }
  function recordRecentOpen(kind, id) {
    if (!S.user || !id) return;
    try {
      const k = 'bbcc_recent_open_' + S.user.id;
      const cur = getRecentOpens().filter((x) => !(x.kind === kind && x.id === id));
      cur.unshift({ kind, id, at: Date.now() });
      localStorage.setItem(k, JSON.stringify(cur.slice(0, 12)));
    } catch { }
  }
  function openReferGiftPopup(onAfter = null) {
    if (!S.user) return;
    const coins = Math.max(0, Math.round(Number(S.user.bbccCoins) || 0));
    const rs = (coins / 10).toFixed(coins % 10 === 0 ? 0 : 1);
    const code = S.user.referralCode || '';
    const refLink = location.origin + '/?ref=' + encodeURIComponent(code) + '&refts=' + Date.now();
    const ov = sheet(`<div style="text-align:center">
      <div class="gift-bounce">🎁</div>
      <h3 style="color:var(--gold);margin:6px 0 4px">Refer &amp; Earn — BBCC Coins कमाएं!</h3>
      <div class="coin-pill" style="margin:6px auto">🪙 आपके Coins: ${coins} (₹${rs}) • 10 Coins = ₹1</div>
      <p class="mut" style="margin:8px 0 10px;line-height:1.5;color:#e2e8f0">
        अपने दोस्त को लिंक/कोड भेजें:<br>
        • आपको मिलेंगे <b style="color:#6ee7b7">100 BBCC Coins (₹10)</b><br>
        • दोस्त को मिलेंगे <b style="color:#fde68a">50 BBCC Coins (₹5)</b><br>
        <small class="mut">इन Coins से आप कोई भी E-Book या Series खरीद सकते हैं!</small>
      </p>
      ${code ? `<div style="padding:10px;border-radius:12px;background:rgba(0,0,0,.28);border:1px dashed rgba(245,197,66,.55);margin-bottom:10px">
        <div style="font-size:.76rem" class="mut">आपका Referral Code</div>
        <b style="font-size:1.25rem;letter-spacing:.08em;color:var(--gold)">${esc(code)}</b>
        <div class="mut" style="font-size:.7rem;margin-top:4px;word-break:break-all">${esc(refLink)}</div>
        <div style="font-size:.72rem;color:#fbbf24;margin-top:4px;font-weight:700">⏳ यह Referral Link 2 दिन (48 घंटे) में Expire हो जाएगा</div>
      </div>` : ''}
      <div class="two" style="margin-bottom:8px">
        <a class="btn" style="background:linear-gradient(135deg,#22c55e,#16a34a);color:#fff" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(`🎓 BBCC Skill Hub ऐप इंस्टॉल करें और पाएं ₹5 (50 BBCC Coins)!
मेरा Referral Code: ${code}
लिंक: ${refLink}`)}">💬 WhatsApp Share</a>
        <button type="button" class="btn ghost" id="gfCopyBtn">📋 Link Copy</button>
      </div>
      ${!S.user.referredBy ? `<div style="display:flex;gap:6px;margin-bottom:8px"><input id="gfApplyInp" placeholder="दोस्त का Referral Code डालें (₹5 पाएं)" style="flex:1;margin:0"><button type="button" class="btn sm" id="gfApplyBtn">🎁 Claim</button></div>` : ''}
      <button type="button" class="btn ghost block" id="gfCloseBtn">👍 बाद में</button>
    </div>`);
    const box = ov.querySelector('.sheet');
    if (box) box.classList.add('gift-pop-sheet');
    if ($('#gfCopyBtn', ov)) $('#gfCopyBtn', ov).onclick = async () => { try { await navigator.clipboard.writeText(refLink); toast('Referral Link कॉपी हो गया 📋', 'ok'); } catch { toast('कॉपी नहीं हो सका', 'err'); } };
    if ($('#gfApplyBtn', ov)) $('#gfApplyBtn', ov).onclick = async () => {
      const c = ($('#gfApplyInp', ov)?.value || '').trim().toUpperCase();
      if (!c) return toast('Referral Code लिखें', 'err');
      try {
        const res = await api('/referral/apply', { method: 'POST', body: { referralCode: c } });
        S.user = res.user; toast(`🎁 +${res.coinsEarned || 50} BBCC Coins (₹5) जुड़ गए!`, 'ok'); ov.close(); go();
      } catch (e) { toast(e.message, 'err'); }
    };
    if ($('#gfCloseBtn', ov)) $('#gfCloseBtn', ov).onclick = () => { ov.close(); if (onAfter) onAfter(); };
  }
  function getDashGreeting(u) {
    if (!u) return 'नमस्ते';
    const first = esc((u.name || 'User').split(' ')[0]);
    try {
      if (window.__bbccGreetText && window.__bbccGreetUid === u.id) return window.__bbccGreetText;
      const k = 'bbcc_seen_greet_' + u.id;
      const seen = localStorage.getItem(k);
      const isNew = !seen;
      if (!seen) localStorage.setItem(k, '1');
      window.__bbccGreetUid = u.id;
      window.__bbccGreetText = isNew ? `नमस्ते, ${first} 👋` : `Welcome Back, ${first} 👋`;
      return window.__bbccGreetText;
    } catch {
      return `Welcome Back, ${first} 👋`;
    }
  }
  async function vDash(v) {
    const u = S.user;
    const greetTxt = getDashGreeting(u);
    v.innerHTML = `<div class="page"><h2>${greetTxt}</h2>${skel}</div>`;
    const loadDash = async () => {
      if (u.role === 'student') {
        const [lib, ser, liveSt, mcqRes, ntfRes, cfRes, meRes] = await Promise.all([api('/library'), api('/series'), api('/live/status').catch(() => ({ live: null })), api('/mcq/tests').catch(() => ({ tests: [] })), api('/notifications/my').catch(() => ({ notifications: [], todayClassOff: [] })), api('/class-fees').catch(() => ({ rules: [] })), api('/me').catch(() => null)]);
        if (meRes && meRes.user) S.user = meRes.user;
        const liveNow = liveSt && liveSt.live;
        const mcqTests = (mcqRes && mcqRes.tests) || [];
        const classFeeRules = (cfRes && Array.isArray(cfRes.rules)) ? cfRes.rules : [];
        const todayClassOff = (ntfRes && Array.isArray(ntfRes.todayClassOff)) ? ntfRes.todayClassOff : [];
        const todayHighAlerts = ((ntfRes && Array.isArray(ntfRes.notifications)) ? ntfRes.notifications : []).filter((n) => n.isHighAlert);
        const allSeries = ser.series || [];
        const allBooks = lib.items || [];
        const fs = S.user.feeSummary || {};
        const due = Math.max(0, Number(fs.effectiveDue !== undefined ? fs.effectiveDue : S.user.offlineDueFee) || 0);
        const autoNotices = (Array.isArray(S.user.autoNotices) ? S.user.autoNotices : []).filter((n) => isTodayIst(n.createdAt));
        const missingPhone = !/^\d{10}$/.test(String(S.user.phone || '').replace(/\D/g, ''));
        const missingEmail = !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(S.user.email || '').trim());
        const recentEntries = getRecentOpens()
          .map((r) => r.kind === 'series'
            ? { kind: 'series', item: allSeries.find((x) => x.id === r.id) }
            : { kind: 'book', item: allBooks.find((x) => x.id === r.id) })
          .filter((r) => r.item)
          .slice(0, 8);

        const subjPalette = [
          { name: 'English', ico: ic('languages', 'xl'), bg: '#2dd4bf' },
          { name: 'Science', ico: ic('flask', 'xl'), bg: '#22c55e' },
          { name: 'Maths', ico: ic('calc', 'xl'), bg: '#3b82f6' },
          { name: 'Hindi', ico: ic('book', 'xl'), bg: '#1e293b' },
          { name: 'Social', ico: ic('globe', 'xl'), bg: '#f59e0b' },
          { name: 'Computer', ico: ic('laptop', 'xl'), bg: '#8b5cf6' }
        ];
        const liveCards = [
          ...(liveNow ? [{ kind: 'live', id: liveNow.id, title: liveNow.title, by: `${liveNow.hostName} (${liveNow.hostRole})`, cover: '', badge: '<span class="live-dot">●</span> LIVE' }] : []),
          ...allSeries.slice(0, 6).map((s) => ({ kind: 'series', id: s.id, title: s.title, by: s.subject || 'Series', cover: s.coverUrl || '', badge: 'SERIES' })),
          ...allBooks.slice(0, 6).map((b) => ({ kind: 'book', id: b.id, title: b.title, by: b.byName || b.subject || 'BBCC', cover: b.coverUrl || '', badge: 'PDF' }))
        ];

        const site = S.cfg.site || {};
        const slides = Array.isArray(site.slides) && site.slides.length ? site.slides : [];
        const totalStuSliderCount = slides.length + 1 + (due > 0 ? 1 : 0);
        const stuSliderHtml = `<div class="stu-home-slider">
          <section class="promo-slider" id="stuPromotions">
            <button class="slider-arrow prev" id="stuSlidePrev" aria-label="Previous slide">‹</button>
            <button class="slider-arrow next" id="stuSlideNext" aria-label="Next slide">›</button>
            <div class="promo-track" id="stuPromoTrack">
              ${due > 0 ? `<div class="promo-slide stu-due-slide" style="cursor:pointer" id="stuSlideDueCard">
                <div>
                  <span class="slide-badge" style="background:#fee2e2;color:#991b1b;border-color:#fca5a5">💰 बकाया फीस अलर्ट</span>
                  <h2 style="color:#b91c1c">-₹${due.toLocaleString('en-IN')} बकाया</h2>
                  <p class="lead">${esc(S.user.offlineDueNote || 'कृपया अपनी कोचिंग फीस समय पर जमा करें — टैप कर अभी Pay करें')}</p>
                </div>
                <div class="slide-dir-wrap">
                  <div class="rupee-3d-orb">₹</div>
                </div>
              </div>` : ''}
              <div class="promo-slide stu-refer-slide" style="cursor:pointer" id="stuSlideReferCard">
                <div>
                  <span class="slide-badge" style="background:#fef3c7;color:#78350f;border-color:#f59e0b">🎁 Refer &amp; Earn</span>
                  <h2 style="color:#78350f">दोस्त जोड़ें, 100 Coins (₹10) पाएं!</h2>
                  <p class="lead">अपने लिंक से दोस्त को ऐप इंस्टॉल कराएं — आपको ₹10 व दोस्त को ₹5 (50 Coins) मिलेंगे।</p>
                </div>
                <div class="slide-dir-wrap">
                  <div style="font-size:2.6rem;line-height:1">🎁</div>
                </div>
              </div>
              ${slides.map((sl) => `<div class="promo-slide">
                <div>
                  ${sl.badge ? `<span class="slide-badge">${esc(sl.badge)}</span>` : ''}
                  <h2>${esc(sl.title)}</h2>
                  <p class="lead">${esc(sl.desc)}</p>
                </div>
                <div class="slide-dir-wrap">
                  ${sl.personName
                    ? `<img class="slide-dir-img" src="${esc(sl.imageUrl || '/santosh_sir.jpeg')}" alt="${esc(sl.personName)}" onerror="this.src='/icons/icon-192.png'"><h3 style="margin:8px 0 2px;font-size:.95rem">${esc(sl.personName)}</h3>${sl.personRole ? `<span class="mut" style="font-size:.72rem">${esc(sl.personRole)}</span>` : ''}`
                    : `<img class="slide-banner-img" src="${esc(sl.imageUrl || '/data/banners/bbcc_special_offer_banner.svg')}" alt="${esc(sl.title)}" onerror="this.src='/santosh_sir.jpeg'">`}
                </div>
              </div>`).join('')}
            </div>
            <div class="slider-dots" id="stuSliderDots">
              ${Array.from({ length: totalStuSliderCount }, (_, idx) => `<button class="${idx === 0 ? 'on' : ''}" data-sidx="${idx}" aria-label="Slide ${idx + 1}"></button>`).join('')}
            </div>
          </section>
        </div>`;

        const topNoticesHtml = `
          ${S.user.specialNotice ? `<div class="card" style="border-color:#f59e0b;background:#fffbeb;margin-bottom:10px;--i:0">
            <b style="color:#92400e;display:block;margin-bottom:3px">📢 विशेष नोटिस (Admin / Director):</b>
            <div style="color:#78350f;font-size:.86rem;line-height:1.45">${esc(S.user.specialNotice)}</div>
          </div>` : ''}
          ${todayClassOff.length ? todayClassOff.map((co) => `<div class="card" style="border-color:#fca5a5;background:#fef2f2;margin-bottom:10px;--i:0">
            <b style="color:#b91c1c;display:block;margin-bottom:2px">🚫 आज की क्लास बंद (OFF) — ${esc(co.batchName)}</b>
            <div style="color:#991b1b;font-size:.82rem">समय: ${esc(co.classTime || '-')} • आज यह क्लास बंद रहेगी (${esc(co.confirmedBy)})।</div>
          </div>`).join('') : ''}
          ${todayHighAlerts.length ? todayHighAlerts.slice(0, 2).map((ha) => `<div class="card" style="border-color:#ef4444;background:#fef2f2;margin-bottom:10px;--i:0">
            <b style="color:#b91c1c;display:block;margin-bottom:2px">${esc(ha.title)}</b>
            <div style="color:#991b1b;font-size:.82rem">${esc(ha.body)}</div>
          </div>`).join('') : ''}
          ${liveNow ? `<div class="card" style="border-color:#ef4444;background:linear-gradient(135deg,#fef2f2,#ffffff);display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:10px;--i:0">
            <div><b style="color:#b91c1c"><span class="live-dot">● LIVE</span> ${esc(liveNow.title)}</b><div class="mut" style="font-size:.76rem">${esc(liveNow.hostName)} (${esc(liveNow.hostRole)}) अभी लाइव पढ़ा रहे हैं</div></div>
            <button type="button" class="btn sm" id="btnViewLiveClass" style="background:linear-gradient(135deg,#ef4444,#dc2626);color:#fff">▶ जुड़ें</button>
          </div>` : ''}
        `;

        const allCoursesList = [...new Set([...COURSE_LIST, ...classFeeRules.map((r) => String(r.course || '').trim()).filter(Boolean), ...(S.user.course ? [S.user.course] : [])])];
        const allClassesCardsHtml = allCoursesList.map((crs) => {
          const isMine = String(S.user.course || '').trim().toLowerCase() === crs.toLowerCase();
          const rule = classFeeRules.find((r) => String(r.course || '').trim().toLowerCase() === crs.toLowerCase() && String(r.sessionYear || '').trim().toLowerCase() === String(S.user.sessionYear || '').trim().toLowerCase())
            || classFeeRules.find((r) => String(r.course || '').trim().toLowerCase() === crs.toLowerCase());
          return `<div class="card" style="margin:0;padding:12px;border-color:${isMine ? '#34d399' : '#e2e8f0'};background:${isMine ? '#ecfdf5' : '#ffffff'}">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
              <div style="min-width:0">
                <b style="font-size:.92rem;color:#0f172a;display:block">${esc(crs)}</b>
                <div class="mut" style="font-size:.75rem;margin-top:2px">
                  ${rule ? `💰 Monthly Fee: <b style="color:#047857">₹${rule.monthlyFee}/month</b> (${esc(rule.sessionYear || S.user.sessionYear || '2026-2027')})` : '📚 BBCC Coaching Course'}
                </div>
              </div>
              ${isMine
                ? '<span class="tag open" style="flex:none">✅ Joined</span>'
                : `<button type="button" class="btn ghost sm" data-stu-allcls-enq="${esc(crs)}" style="flex:none">📝 Join / Query</button>`}
            </div>
          </div>`;
        }).join('');

        v.innerHTML = `<div class="page">
        <div class="stu-tpl-greet" style="display:flex;align-items:center;justify-content:space-between;gap:12px">
          <div style="min-width:0">
            <small>Welcome back,</small>
            <h1 class="stu-name-anim">${esc(S.user.name || 'Student')}</h1>
            <div class="mut" style="font-size:.78rem;margin-top:2px">${esc(S.user.roll || 'Student')} • ${esc(S.user.course || 'BBCC')}${S.user.sessionYear ? ' (' + esc(S.user.sessionYear) + ')' : ''}</div>
          </div>
          <img src="${esc(site.logoUrl || '/icons/icon-192.png')}" alt="BBCC Logo" style="width:52px;height:52px;border-radius:14px;object-fit:cover;border:2px solid #f59e0b;box-shadow:0 4px 12px rgba(245,158,11,.25);flex:none" onerror="this.src='/icons/icon-192.png'">
        </div>

        <div style="display:flex;gap:8px;margin-bottom:12px">
          <button type="button" class="btn sm" id="stuTabHomeBtn" style="flex:1">🏠 Home</button>
          <button type="button" class="btn ghost sm" id="stuTabAllClsBtn" style="flex:1">🎓 All Classes (${allCoursesList.length})</button>
        </div>

        <div id="stuAllClassesPane" style="display:none">
          <div class="card" style="border-color:#c7d2fe;background:#eef2ff;margin-bottom:10px">
            <h3 style="margin:0 0 4px;color:#1e40af">🎓 सभी Classes &amp; Courses (Session: ${esc(S.user.sessionYear || '2026-2027')})</h3>
            <div class="mut" style="font-size:.78rem">आपकी वर्तमान क्लास: <b>${esc(S.user.course || '-')}</b> • Admission Date: <b>${esc(fs.admissionDate || S.user.admissionDate || '-')}</b></div>
          </div>
          <div style="display:grid;gap:8px;margin-bottom:14px">${allClassesCardsHtml}</div>
        </div>

        <div id="stuHomeMainPane">
        ${stuSliderHtml}
        ${topNoticesHtml}

        <div class="stu-search-row">
          <div class="stu-search-box">
            <span style="color:#64748b;display:inline-flex">${ic('search')}</span>
            <input id="stuHomeSearch" type="search" placeholder="Search here">
          </div>
          <button type="button" class="stu-filter-sq" id="stuHomeFilterBtn" title="Library खोलें">${ic('sliders')}</button>
        </div>
        <div style="margin:-4px 0 12px;display:flex;gap:8px;flex-wrap:wrap">
          <a href="#/result" class="btn sm" style="background:linear-gradient(135deg,#f5c542,#ff9d3c);color:#1a1200">🏆 Test Result &amp; सुधार रिपोर्ट देखें ➔</a>
        </div>

        <div class="stu-sec-head">
          <h3>Choose Subjects</h3>
          <a href="#/library" style="font-size:.78rem;font-weight:700;color:#0ea5e9;text-decoration:none">All ➔</a>
        </div>
        <div class="stu-subj-strip">
          ${subjPalette.map((sj) => `<a href="#/library" class="stu-subj-tile" data-stu-subj="${esc(sj.name)}"><span class="stu-subj-ic" style="background:${sj.bg}">${sj.ico}</span><span>${esc(sj.name)}</span></a>`).join('')}
        </div>

        <div class="stu-sec-head" style="margin-top:14px">
          <h3>Live Classes &amp; Series <span style="color:#ef4444">*</span></h3>
          <a href="#/library" style="font-size:.78rem;font-weight:700;color:#0ea5e9;text-decoration:none">Explore ➔</a>
        </div>
        <div class="stu-live-strip" id="stuLiveCardsBox">
          ${liveCards.length ? liveCards.map((c, idx) => `<div class="stu-live-card" data-stu-card="${esc(c.kind)}:${esc(c.id)}" data-stu-tx="${esc((c.title + ' ' + c.by).toLowerCase())}" style="cursor:pointer;--i:${idx}">
            <div class="stu-live-thumb" style="${c.kind === 'live' ? 'background:linear-gradient(135deg,#ef4444,#dc2626)' : (c.kind === 'series' ? 'background:linear-gradient(135deg,#f59e0b,#d97706)' : 'background:linear-gradient(135deg,#0ea5e9,#2563eb)')}">
              ${c.cover ? `<img src="${esc(c.cover)}" alt="">` : (c.kind === 'live' ? ic('video', 'xl') : (c.kind === 'series' ? ic('folder', 'xl') : ic('fileText', 'xl')))}
              <span style="position:absolute;top:6px;left:6px;font-size:.62rem;font-weight:800;padding:2px 7px;border-radius:99px;background:rgba(15,23,42,.78);color:#fff;display:inline-flex;align-items:center;gap:4px">${c.badge}</span>
            </div>
            <div class="stu-live-meta">
              <b>${esc(c.title)}</b>
              <small>by ${esc(c.by)}</small>
            </div>
          </div>`).join('') : '<div class="empty" style="width:100%"><big>📚</big>अभी कोई Live Class या Series उपलब्ध नहीं है।</div>'}
        </div>

        ${mcqTests.length ? `<div class="card" style="margin-top:8px;--i:0">
          <h3 style="margin:0 0 8px">📝 Live CBT MCQ टेस्ट</h3>
          ${mcqTests.slice(0, 4).map((t) => {
            const done = !!t.myResult;
            const showAns = done && t.resultsPublished;
            return `<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:7px 0;border-top:1px solid #e2e8f0">
              <div style="min-width:0">
                <b>${esc(t.title)}</b>
                <div class="mut" style="font-size:.76rem">${esc(t.subject)} • ${t.total} प्रश्न • ${t.durationMin} मिनट ${showAns ? `• <b style="color:#059669">Score: ${t.myResult.score}/${t.myResult.total}</b>` : (done ? '• ⏳ Result प्रतीक्षित' : '')}</div>
              </div>
              ${showAns
                ? `<button type="button" class="btn ghost sm" data-ans-mcq="${esc(t.id)}">📊 Answer Key</button>`
                : (done
                  ? '<span class="tag open">✅ Submitted</span>'
                  : `<button type="button" class="btn sm" data-start-mcq="${esc(t.id)}">▶ शुरू करें</button>`)}
            </div>`;
          }).join('')}
        </div>` : ''}

        ${(due > 0 || fs.hasRule) ? `<div class="card" style="border-color:${due > 0 ? '#fca5a5' : '#6ee7b7'};margin-top:8px;--i:1">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">
            <div>
              <h3 style="margin:0 0 4px;color:${due > 0 ? '#b91c1c' : '#047857'}">${due > 0 ? `₹ बकाया फीस (${esc(S.user.name || 'Student')}): <span class="tabular-nums">-₹${due}</span>` : '✅ आपकी फीस अपडेट है (₹0 बकाया)'}</h3>
              ${fs.hasRule ? `<div class="mut" style="font-size:.76rem">📅 Admission: <b>${esc(fs.admissionDate)}</b> • ₹${fs.monthlyFee}/माह × ${fs.monthsElapsed} माह = <b>₹${fs.totalAccrued}</b> • जमा: <b style="color:#047857">₹${fs.totalPaid}</b></div>` : ''}
              ${S.user.offlineDueNote ? `<div class="mut">${esc(S.user.offlineDueNote)}</div>` : ''}
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap">
              ${due > 0 ? `<button type="button" class="btn sm" id="btnPayDueFee">💳 Pay ₹${due}</button>` : ''}
              <button type="button" class="btn ghost sm" id="btnStuManualPayHome">💵 Manual Payment</button>
            </div>
          </div>
        </div>` : ''}

        ${missingPhone ? `<div class="card" style="border-color:#fca5a5;background:#fef2f2;--i:0">
          <h3 style="margin:0 0 6px;color:#b91c1c">🚨 मोबाइल नंबर दर्ज नहीं है (ज़रूरी)</h3>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <input id="stuQuickPhone" type="tel" inputmode="numeric" maxlength="10" placeholder="10 अंकों का मोबाइल नंबर" style="flex:1;min-width:170px;margin:0">
            <button type="button" class="btn sm" id="btnSaveQuickPhone">📱 सेव करें</button>
          </div>
        </div>` : ''}

        ${missingEmail ? `<div class="card" style="border-color:#fca5a5;background:#fef2f2;--i:0">
          <h3 style="margin:0 0 6px;color:#b91c1c">🚨 Email ID दर्ज नहीं है (ज़रूरी)</h3>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <input id="stuQuickEmail" type="email" maxlength="120" placeholder="example@gmail.com" style="flex:1;min-width:190px;margin:0">
            <button type="button" class="btn sm" id="btnSaveQuickEmail">📧 सेव करें</button>
          </div>
        </div>` : ''}
        </div>
      </div>`;
        if ($('#stuTabHomeBtn') && $('#stuTabAllClsBtn')) {
          $('#stuTabHomeBtn').onclick = () => {
            $('#stuHomeMainPane').style.display = '';
            $('#stuAllClassesPane').style.display = 'none';
            $('#stuTabHomeBtn').className = 'btn sm';
            $('#stuTabAllClsBtn').className = 'btn ghost sm';
          };
          $('#stuTabAllClsBtn').onclick = () => {
            $('#stuHomeMainPane').style.display = 'none';
            $('#stuAllClassesPane').style.display = '';
            $('#stuTabAllClsBtn').className = 'btn sm';
            $('#stuTabHomeBtn').className = 'btn ghost sm';
          };
        }
        v.querySelectorAll('[data-stu-allcls-enq]').forEach((b) => {
          b.onclick = () => {
            const crs = b.dataset.stuAllclsEnq;
            const ov = sheet(`<h3>📝 Class Join / Enquiry — ${esc(crs)}</h3><form>
              <input type="hidden" name="name" value="${esc(S.user.name || '')}">
              <input type="hidden" name="phone" value="${esc(S.user.phone || '')}">
              <input type="hidden" name="studentClass" value="${esc(crs)}">
              <label>संदेश (Message)</label>
              <textarea name="message" rows="3" required>मैं ${esc(crs)} (Session: ${esc(S.user.sessionYear || '2026-2027')}) में एडमिशन / बैच जोड़ने के बारे में जानकारी चाहता हूँ।</textarea>
              <button type="submit" class="btn block">📩 Request भेजें</button>
            </form>`);
            onForm(ov, async (d) => {
              await api('/enquiries', { method: 'POST', body: d });
              ov.close();
              toast('आपकी Request Admin/Director को भेज दी गई है ✅', 'ok');
            });
          };
        });
        if ($('#btnStuManualPayHome')) $('#btnStuManualPayHome').onclick = () => openStudentManualFeeSheet(() => loadDash());
        if ($('#stuHomeFilterBtn')) $('#stuHomeFilterBtn').onclick = () => { location.hash = '#/library'; go(); };
        if ($('#stuSlideDueCard')) $('#stuSlideDueCard').onclick = () => payAndUnlock('due_fee', null, () => go());
        if ($('#stuSlideReferCard')) $('#stuSlideReferCard').onclick = () => openReferGiftPopup();
        if (totalStuSliderCount && $('#stuPromoTrack')) {
          let curStuSlide = 0;
          const totalStuSlides = totalStuSliderCount;
          const goStuSlide = (n) => {
            curStuSlide = ((n % totalStuSlides) + totalStuSlides) % totalStuSlides;
            const tr = $('#stuPromoTrack');
            if (tr) tr.style.transform = `translateX(-${curStuSlide * 100}%)`;
            v.querySelectorAll('#stuSliderDots button').forEach((d, idx) => d.classList.toggle('on', idx === curStuSlide));
          };
          if ($('#stuSlidePrev')) $('#stuSlidePrev').onclick = () => goStuSlide(curStuSlide - 1);
          if ($('#stuSlideNext')) $('#stuSlideNext').onclick = () => goStuSlide(curStuSlide + 1);
          v.querySelectorAll('#stuSliderDots button').forEach((d) => { d.onclick = () => goStuSlide(Number(d.dataset.sidx)); });
          clearInterval(sliderTimer);
          if (totalStuSlides > 1) sliderTimer = setInterval(() => goStuSlide(curStuSlide + 1), 4500);
        }
        if ($('#stuHomeSearch')) {
          $('#stuHomeSearch').oninput = () => {
            const q = $('#stuHomeSearch').value.trim().toLowerCase();
            v.querySelectorAll('[data-stu-card]').forEach((el) => {
              el.style.display = !q || (el.dataset.stuTx || '').includes(q) ? 'flex' : 'none';
            });
          };
        }
        v.querySelectorAll('[data-stu-card]').forEach((el) => {
          el.onclick = () => {
            const [kind, id] = String(el.dataset.stuCard || '').split(':');
            if (kind === 'live' && liveNow) openLiveViewerSheet(liveNow);
            else if (kind === 'series') seriesSheet(allSeries.find((x) => x.id === id));
            else if (kind === 'book') libSheet(allBooks.find((x) => x.id === id));
          };
        });
        if ($('#btnViewLiveClass')) $('#btnViewLiveClass').onclick = () => openLiveViewerSheet(liveNow);
        if (pendingJoinLive) {
          pendingJoinLive = false;
          try { history.replaceState(null, '', '#/dash'); } catch (e) { }
          if (liveNow) openLiveViewerSheet(liveNow);
          else toast('Live Class अभी समाप्त हो चुकी है', 'err');
        }
        if ($('#btnPayDueFee')) $('#btnPayDueFee').onclick = () => payAndUnlock('due_fee', null, () => go());
        if ($('#btnSaveQuickPhone')) {
          $('#btnSaveQuickPhone').onclick = async () => {
            const ph = ($('#stuQuickPhone')?.value || '').replace(/\D/g, '');
            if (!/^\d{10}$/.test(ph)) return toast('सही 10 अंकों का मोबाइल नंबर लिखें', 'err');
            try {
              const r = await api('/me', { method: 'PUT', body: { quickContact: true, phone: ph } });
              S.user = r.user; toast('मोबाइल नंबर सेव हो गया ✅', 'ok'); loadDash();
            } catch (e) { toast(e.message, 'err'); }
          };
        }
        if ($('#btnSaveQuickEmail')) {
          $('#btnSaveQuickEmail').onclick = async () => {
            const em = ($('#stuQuickEmail')?.value || '').trim().toLowerCase();
            if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) return toast('सही Email ID लिखें', 'err');
            try {
              const r = await api('/me', { method: 'PUT', body: { quickContact: true, email: em } });
              S.user = r.user; toast('Email ID सेव हो गई ✅', 'ok'); loadDash();
            } catch (e) { toast(e.message, 'err'); }
          };
        }
        if (S.user.specialNotice || due > 0) {
          const alertSig = String(S.user.specialNotice || '') + '|' + due;
          let seenSig = '';
          try { seenSig = sessionStorage.getItem('bbcc_high_alert_' + S.user.id) || ''; } catch { }
          if (seenSig !== alertSig) {
            try { sessionStorage.setItem('bbcc_high_alert_' + S.user.id, alertSig); } catch { }
            const ha = sheet(`<div style="text-align:center">
              <div style="font-size:2.2rem;line-height:1">🚨</div>
              <h3 style="color:#fca5a5;margin:6px 0 10px">HIGH ALERT — महत्वपूर्ण सूचना</h3>
              ${S.user.specialNotice ? `<div style="text-align:left;padding:11px 12px;border-radius:12px;background:rgba(245,197,66,.14);border:1px solid rgba(245,197,66,.5);margin-bottom:10px"><b style="color:var(--gold);display:block;margin-bottom:4px">📢 Admin / Director का नोटिस:</b><div style="color:#fef3c7;line-height:1.5">${esc(S.user.specialNotice)}</div></div>` : ''}
              ${due > 0 ? `<div style="text-align:left;padding:11px 12px;border-radius:12px;background:rgba(239,68,68,.18);border:1px solid rgba(239,68,68,.55);margin-bottom:12px"><b style="color:#fca5a5;display:block;margin-bottom:4px">💰 बकाया कोचिंग फीस: ₹${due}</b>${S.user.offlineDueNote ? `<div class="mut" style="color:#fecaca">${esc(S.user.offlineDueNote)}</div>` : ''}</div>` : ''}
              <div class="${due > 0 ? 'two' : ''}">
                ${due > 0 ? `<button type="button" class="btn" id="haPayBtn">💳 ₹${due} अभी जमा करें</button>` : ''}
                <button type="button" class="btn ghost block" id="haOkBtn">✅ ठीक है / समझ गया</button>
              </div>
            </div>`);
            const box = ha.querySelector('.sheet');
            if (box) box.classList.add('high-alert-sheet');
            if ($('#haPayBtn', ha)) $('#haPayBtn', ha).onclick = () => { ha.close(); payAndUnlock('due_fee', null, () => go()); };
            if ($('#haOkBtn', ha)) $('#haOkBtn', ha).onclick = () => {
              ha.close();
              try {
                if (!sessionStorage.getItem('bbcc_gift_pop_' + S.user.id)) {
                  sessionStorage.setItem('bbcc_gift_pop_' + S.user.id, '1');
                  openReferGiftPopup();
                }
              } catch { }
            };
          }
        } else {
          try {
            if (!sessionStorage.getItem('bbcc_gift_pop_' + S.user.id)) {
              sessionStorage.setItem('bbcc_gift_pop_' + S.user.id, '1');
              setTimeout(() => openReferGiftPopup(), 450);
            }
          } catch { }
        }

        if ($('#btnStuBharti')) $('#btnStuBharti').onclick = () => openBhartiChat();
        v.querySelectorAll('[data-start-mcq]').forEach((b) => {
          b.onclick = () => {
            const t = mcqTests.find((x) => x.id === b.dataset.startMcq);
            if (t) openMcqExamModal(t, loadDash);
          };
        });
        v.querySelectorAll('[data-ans-mcq]').forEach((b) => {
          b.onclick = () => {
            const t = mcqTests.find((x) => x.id === b.dataset.ansMcq);
            if (t) openMcqAnswerKeyModal(t);
          };
        });
        if ($('#btnEnablePush')) $('#btnEnablePush').onclick = async () => { const ok = await subscribePushIfPossible(true); if (ok) loadDash(); };
        if ($('#btnQuickHelp')) $('#btnQuickHelp').onclick = () => openBhartiChat();
        if ($('#btnOpenHelp')) $('#btnOpenHelp').onclick = () => openBhartiChat();
        if ($('#stuMagicBanner')) $('#stuMagicBanner').onclick = () => { location.hash = '#/library'; go(); };
        bindRows(v, [], allBooks, [], allSeries, []);
      } else {
        const canStu = u.role === 'admin' || u.role === 'teacher' || hasPerm('students_view') || hasPerm('students_manage') || hasPerm('access_grant');
        const canEnq = u.role === 'admin' || u.role === 'teacher' || hasPerm('enquiries');
        const canCmp = hasPerm('complaints');
        const canChat = u.role === 'admin' || u.role === 'teacher' || hasPerm('bharti_chat');
        const [st, sl, lib, eq, ser, cmp, liveRes, staffRes] = await Promise.all([
          api('/stats'),
          canStu ? api('/students').catch(() => ({ students: [] })) : Promise.resolve({ students: [] }),
          api('/library'),
          canEnq ? api('/enquiries').catch(() => ({ enquiries: [] })) : Promise.resolve({ enquiries: [] }),
          api('/series').catch(() => ({ series: [] })),
          canCmp ? api('/complaints').catch(() => ({ complaints: [] })) : Promise.resolve({ complaints: [] }),
          canChat ? api('/bharti/live-requests').catch(() => ({ requests: [] })) : Promise.resolve({ requests: [] }),
          u.role === 'admin' ? api('/staff').catch(() => ({ staff: [] })) : Promise.resolve({ staff: [] })
        ]);
        const cmps = (cmp && cmp.complaints) || [];
        const liveReqs = (liveRes && liveRes.requests) || [];
        const dirUsers = (staffRes.staff || []).filter((x) => x.role === 'director');
        const isDesktopAdmin = u.role === 'admin' || u.role === 'director';
        if (isDesktopAdmin) {
          const totalPaid = Number(st.totalPaid) || 0;
          const totalDue = Number(st.totalDue) || 0;
          const totalMoney = Math.max(1, totalPaid + totalDue);
          const paidPct = Math.round((totalPaid / totalMoney) * 100);
          const duePct = totalPaid + totalDue > 0 ? (100 - paidPct) : 0;
          const circ = 2 * Math.PI * 50;
          const paidLen = totalPaid + totalDue > 0 ? (paidPct / 100) * circ : 0;
          const barItems = [
            { lbl: '🎓 Active Students', val: st.activeStudents ?? st.students, max: Math.max(1, st.students), col: '#34d399', href: '#/students', tag: 'Students Tab ↗' },
            { lbl: '💰 Due Fee Students', val: st.dueStudentsCount || 0, max: Math.max(1, st.students), col: '#f87171', href: '#/openwa', tag: 'Due WA ↗' },
            { lbl: '📱 Missing Mobile', val: st.missingPhoneCount || 0, max: Math.max(1, st.students), col: '#fbbf24', href: '#/student-update', tag: 'Update Link ↗' },
            { lbl: '📩 Enquiries', val: st.enquiries || 0, max: Math.max(1, st.students, st.enquiries || 1), col: '#38bdf8', href: '#/dash', tag: 'Enquiries ↓' },
            { lbl: '📚 E-Library & Series', val: st.library || 0, max: Math.max(1, st.students, st.library || 1), col: '#c084fc', href: '#/library', tag: 'Library Tab ↗' }
          ];
          const dueStudentsList = ((sl && sl.students) || []).map((s) => Object.assign({}, s, { _effDue: Math.max(0, Number(s.feeSummary ? s.feeSummary.effectiveDue : s.offlineDueFee) || 0) })).filter((s) => s._effDue > 0).sort((a, b) => b._effDue - a._effDue);
          const dirScopeLabel = (u.role === 'director' && st.courseScope === 'selected' && Array.isArray(st.assignedCourses) && st.assignedCourses.length)
            ? `🎯 Course Scope: ${st.assignedCourses.join(', ')}`
            : (u.role === 'director' ? '🌐 All Classes / Courses' : '');
          v.innerHTML = `<div class="page dash-desktop">
          <div class="dash-topbar">
            <div class="dash-topbar-l">
              <div>
                <h2 style="margin:0;font-size:1.18rem">${u.role === 'director' ? '👔 Director' : '👑 Admin'} Desktop Dashboard <span class="live-dot">● Live</span></h2>
                <div class="mut" style="font-size:.75rem">${dirScopeLabel ? esc(dirScopeLabel) + ' • ' : ''}सभी टूल्स ऊपर बाईं तरफ ☰ Menu में श्रेणी के अनुसार उपलब्ध हैं</div>
              </div>
            </div>
            <div style="display:flex;gap:7px;flex-wrap:wrap">
              <a class="btn sm" href="#/students" style="background:linear-gradient(135deg,#0ea5e9,#2563eb);color:#fff">${ic('users', 'sm')} Students (Excel)</a>
              <a class="btn sm" href="#/fees" style="background:linear-gradient(135deg,#f59e0b,#d97706);color:#fff">${ic('creditCard', 'sm')} Class Fees</a>
              <a class="btn sm" href="#/marks" style="background:linear-gradient(135deg,#10b981,#059669);color:#fff">${ic('clipboard', 'sm')} Marks Sheet</a>
              <a class="btn sm owa-btn" href="#/openwa">${ic('message', 'sm')} OpenWA Hub</a>
            </div>
          </div>

          ${('Notification' in window && Notification.permission !== 'granted') ? `<div class="card" style="border-color:rgba(56,189,248,.45);display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">
            <div><b>🔔 Live Chat &amp; App Alerts चालू करें</b><div class="mut" style="font-size:.76rem">Student चैट या Enquiry आने पर तुरंत Push Notification पाएं</div></div>
            <button type="button" class="btn sm" id="btnEnableStaffPush">🔔 चालू करें</button>
          </div>` : ''}

          <div class="grid g4">
            <div class="stat" style="--i:1;cursor:pointer" data-stat-go="students"><b data-n="${st.students}">0</b><small>🎓 कुल Students ↗</small></div>
            <div class="stat" style="--i:2;cursor:pointer" data-stat-menu="teacher"><b data-n="${st.teachers}">0</b><small>👨‍🏫 Teachers</small></div>
            <div class="stat" style="--i:3;cursor:pointer" data-stat-menu="director"><b data-n="${st.directors || 0}">0</b><small>👔 Directors</small></div>
            <div class="stat" style="--i:4;cursor:pointer" data-stat-go="library"><b data-n="${st.library}">0</b><small>📚 E-Library PDFs ↗</small></div>
          </div>

          <div class="dash-charts-grid">
            <div class="chart-card">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
                <h3 style="margin:0;color:var(--gold)">💰 Fee Collection vs Due Chart</h3>
                <a href="#/students" class="tag open" style="text-decoration:none">Students Sheet ↗</a>
              </div>
              <div class="chart-donut-wrap">
                <svg width="132" height="132" viewBox="0 0 132 132" style="flex:none">
                  <circle cx="66" cy="66" r="50" fill="none" stroke="rgba(248,113,113,.35)" stroke-width="18" />
                  <circle cx="66" cy="66" r="50" fill="none" stroke="#f87171" stroke-width="18" stroke-dasharray="${totalDue > 0 ? circ : 0} ${circ}" transform="rotate(-90 66 66)" />
                  <circle cx="66" cy="66" r="50" fill="none" stroke="#34d399" stroke-width="18" stroke-dasharray="${paidLen} ${circ}" transform="rotate(-90 66 66)" />
                  <text x="66" y="62" text-anchor="middle" fill="#0f172a" font-size="14" font-weight="800">${paidPct}%</text>
                  <text x="66" y="79" text-anchor="middle" fill="#475569" font-size="10" font-weight="600">Paid</text>
                </svg>
                <div class="chart-legend">
                  <a href="#/students" class="chart-leg-row">
                    <span><i class="chart-dot" style="background:#34d399"></i>पैसा आया (Paid)</span>
                    <b style="color:#34d399">₹${totalPaid.toLocaleString('en-IN')}</b>
                  </a>
                  <a href="#/students" class="chart-leg-row">
                    <span><i class="chart-dot" style="background:#f87171"></i>कुल बकाया (Due)</span>
                    <b style="color:#fca5a5">₹${totalDue.toLocaleString('en-IN')}</b>
                  </a>
                  <a href="#/openwa" class="chart-leg-row">
                    <span><i class="chart-dot" style="background:#fbbf24"></i>Due Students (${st.dueStudentsCount || 0})</span>
                    <span class="tag lock">WA भेजें →</span>
                  </a>
                </div>
              </div>
            </div>

            <div class="chart-card">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
                <h3 style="margin:0;color:var(--blue)">📊 Coaching Live Chart (क्लिक कर Tab खोलें)</h3>
                <a href="#/menu" class="tag" style="text-decoration:none">All Settings ↗</a>
              </div>
              <div class="chart-bars">
                ${barItems.map((bi) => {
                  const pct = Math.min(100, Math.max(4, Math.round((Number(bi.val) / bi.max) * 100)));
                  return `<a href="${bi.href}" class="chart-bar-row">
                    <div class="chart-bar-hd"><span>${bi.lbl}</span><span><b>${bi.val}</b> <small class="mut">(${bi.tag})</small></span></div>
                    <div class="chart-bar-track"><div class="chart-bar-fill" style="width:${pct}%;background:${bi.col}"></div></div>
                  </a>`;
                }).join('')}
              </div>
            </div>
          </div>

          <div class="dash-hub-grid">
            ${u.role === 'director' ? `<div class="dash-hub-card" style="border-color:rgba(248,113,113,.45);grid-column:1 / -1">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px">
                <h3 style="margin:0;color:#fca5a5">💰 मेरे कोर्स की Due List (${dueStudentsList.length} Students • बकाया ₹${totalDue.toLocaleString('en-IN')} • आया ₹${totalPaid.toLocaleString('en-IN')})</h3>
                <a href="#/students" class="btn sm ghost">Students Sheet ↗</a>
              </div>
              ${dueStudentsList.length ? `<div style="display:grid;gap:6px;max-height:260px;overflow-y:auto">
                ${dueStudentsList.slice(0, 25).map((ds) => `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:7px 10px;border-radius:10px;background:rgba(15,23,42,.04);border:1px solid rgba(148,163,184,.25)">
                  <div style="min-width:0"><b style="font-size:.86rem">${esc(ds.name)}</b><div class="mut" style="font-size:.73rem">${esc(ds.roll || '-')} • ${esc(ds.course || '-')}${ds.phone ? ' • 📱 ' + esc(ds.phone) : ''}</div></div>
                  <span class="tag off" style="flex:none;font-variant-numeric:tabular-nums">Due ₹${Math.round(ds._effDue || 0).toLocaleString('en-IN')}</span>
                </div>`).join('')}
              </div>` : '<div class="mut" style="font-size:.82rem">आपके कोर्स में अभी कोई बकाया फीस नहीं है ✅</div>'}
            </div>` : ''}
            <div class="dash-hub-card" style="border-color:rgba(239,68,68,.42)">
              <div>
                <h3><span style="color:#ef4444;display:inline-flex">${ic('video')}</span> Live Class &amp; CBT MCQ Test</h3>
                <p class="hub-desc"><b>किस काम के लिए:</b> Whiteboard/Screen Share से लाइव पढ़ाने व ऑनलाइन MCQ टेस्ट लेने के लिए।</p>
              </div>
              <div class="dash-hub-actions">
                <button type="button" class="btn sm" id="btnOpenLiveStudio" style="background:linear-gradient(135deg,#ef4444,#dc2626);color:#fff">${ic('video', 'sm')} Live Class</button>
                <button type="button" class="btn sm" id="btnOpenMcqBuilder" style="background:linear-gradient(135deg,#0ea5e9,#2563eb);color:#fff">${ic('clipboard', 'sm')} CBT MCQ Test</button>
              </div>
            </div>

            <div class="dash-hub-card" id="openWaDashCard" style="border-color:rgba(34,197,94,.45)">
              <div>
                <h3><span style="color:#16a34a;display:inline-flex">${ic('message')}</span> WhatsApp (OpenWA) &amp; BHARTI</h3>
                <p class="hub-desc" id="openWaDashStatus">Gateway status check हो रहा है...</p>
              </div>
              <div class="dash-hub-actions" id="openWaDashAction">
                <a class="btn sm owa-btn" href="#/openwa">${ic('message', 'sm')} OpenWA Hub खोलें</a>
              </div>
            </div>

            <div class="dash-hub-card" style="border-color:rgba(245,197,66,.4)">
              <div>
                <h3><span style="color:#d97706;display:inline-flex">${ic('users')}</span> Students, Fee &amp; E-Library</h3>
                <p class="hub-desc"><b>किस काम के लिए:</b> नया एडमिशन, बकाया फीस अपडेट, Block/Unblock और PDF/Series अनलॉक करने के लिए।</p>
              </div>
              <div class="dash-hub-actions">
                <a class="btn ghost sm" href="#/students">${ic('users', 'sm')} Students</a>
                <a class="btn ghost sm" href="#/library">${ic('book', 'sm')} Library</a>
                <button type="button" class="btn ghost sm" id="btnOpenUsefulLinks">${ic('link', 'sm')} Useful Links</button>
              </div>
            </div>

            <div class="dash-hub-card" id="instUsersCard" style="border-color:rgba(56,189,248,.42)">
              <div>
                <h3><span style="color:#0284c7;display:inline-flex">${ic('phone')}</span> Installed App &amp; App Release</h3>
                <p class="hub-desc" id="instUsersSum">ऐप यूज़र्स व सेटिंग्स लोड हो रही हैं...</p>
                <p class="mut" style="font-size:.76rem;margin:4px 0 0">Release: <b id="appRelVer">${esc(getAppReleaseInfo().version)}</b> — ${esc(getAppReleaseInfo().notes)}</p>
              </div>
              <div class="dash-hub-actions">
                <a class="btn sm" id="dashDownloadApk" href="${esc(getAppReleaseInfo().downloadUrl)}" ${getAppReleaseInfo().isPlayStore ? 'target="_blank" rel="noopener noreferrer"' : 'download="bbcc-app.apk"'}>${ic('download', 'sm')} Download Android App</a>
                <button type="button" class="btn ghost sm" id="btnOpenAppRelease">${ic('settings', 'sm')} App Release</button>
                <button type="button" class="btn ghost sm" id="btnShowInstList">${ic('users', 'sm')} App Users</button>
                ${u.role === 'admin' ? `<button type="button" class="btn ghost sm" id="btnSendAppUpdate">${ic('bell', 'sm')} App Update</button><button type="button" class="btn ghost sm" id="dashOpenDirMenu">${ic('shield', 'sm')} Director (${dirUsers.length})</button>` : ''}
              </div>
              <div id="instUsersList" style="display:none;margin-top:8px;max-height:200px;overflow-y:auto"></div>
            </div>
          </div>

          <div class="dash-split-grid">
            <div class="dash-panel">
              ${canEnq ? `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px"><h3 style="margin:0">📩 नई Enquiries (${eq.enquiries.length})</h3>${eq.enquiries.length ? '<button type="button" class="btn sm ghost" id="btnSendEnqWaDash">📲 WA पर भेजें</button>' : ''}</div>${eq.enquiries.slice(0, 6).map(enqRow).join('') || '<div class="empty"><big>📩</big>अभी कोई नई Enquiry नहीं</div>'}` : ''}
            </div>
            <div class="dash-panel">
              ${canCmp ? `<h3>🆘 छात्र शिकायतें (${cmps.filter((x) => x.status !== 'resolved').length} Open)</h3>${cmps.slice(0, 6).map(cmpRow).join('') || '<div class="empty"><big>✅</big>कोई नई शिकायत नहीं है</div>'}` : '<div class="empty"><big>✅</big>सब कुछ सुचारू चल रहा है</div>'}
            </div>
          </div>
          </div>`;
        } else {
        const subjPalette = [
          { name: 'English', ico: ic('languages', 'xl'), bg: '#2dd4bf' },
          { name: 'Science', ico: ic('flask', 'xl'), bg: '#22c55e' },
          { name: 'Maths', ico: ic('calc', 'xl'), bg: '#3b82f6' },
          { name: 'Hindi', ico: ic('book', 'xl'), bg: '#1e293b' },
          { name: 'Social', ico: ic('globe', 'xl'), bg: '#f59e0b' },
          { name: 'Computer', ico: ic('laptop', 'xl'), bg: '#8b5cf6' }
        ];
        const allSeries = ser.series || [];
        const allBooks = lib.items || [];
        const liveCards = [
          ...allSeries.slice(0, 6).map((s) => ({ kind: 'series', id: s.id, title: s.title, by: s.subject || 'Series', cover: s.coverUrl || '', badge: 'SERIES' })),
          ...allBooks.slice(0, 6).map((b) => ({ kind: 'book', id: b.id, title: b.title, by: b.byName || b.subject || 'BBCC', cover: b.coverUrl || '', badge: 'PDF' }))
        ];
        const canPush = u.canSendPush !== false;
        v.innerHTML = `<div class="page">
        <div class="stu-tpl-greet">
          <small>Welcome back, Teacher</small>
          <h1>${esc(u.name || 'Teacher')}</h1>
          <div class="mut tabular-nums" style="font-size:.78rem;margin-top:2px">${st.students || 0} Students • ${st.library || 0} E-Library Materials</div>
        </div>

        <div class="stu-search-row">
          <div class="stu-search-box">
            <span style="color:#64748b;display:inline-flex">${ic('search')}</span>
            <input id="teaHomeSearch" type="search" placeholder="Search study material">
          </div>
          <a href="#/library" class="stu-filter-sq" title="E-Library खोलें">${ic('book')}</a>
        </div>

        <div class="card" style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px">
          <button type="button" class="btn sm" id="btnOpenLiveStudio" style="background:linear-gradient(135deg,#ef4444,#dc2626);color:#fff">${ic('video', 'sm')} Live Class</button>
          <button type="button" class="btn sm" id="btnOpenMcqBuilder" style="background:linear-gradient(135deg,#0ea5e9,#2563eb);color:#fff">${ic('clipboard', 'sm')} CBT MCQ Test</button>
          <a href="#/marks" class="btn sm" style="background:linear-gradient(135deg,#10b981,#059669);color:#fff">${ic('fileText', 'sm')} Marks &amp; Mistake</a>
          <a href="#/result" class="btn ghost sm">🏆 Result Check</a>
          ${canPush ? `<a href="#/menu" class="btn sm" style="background:linear-gradient(135deg,#f59e0b,#d97706);color:#fff">${ic('bell', 'sm')} Push Notice</a>` : ''}
          <a href="#/library" class="btn ghost sm">${ic('upload', 'sm')} Upload Material</a>
          <a href="#/students" class="btn ghost sm tabular-nums">${ic('users', 'sm')} Students (${st.students || 0})</a>
        </div>

        <div class="stu-sec-head">
          <h3>Choose Subjects</h3>
          <a href="#/library" style="font-size:.78rem;font-weight:700;color:#0ea5e9;text-decoration:none">All ➔</a>
        </div>
        <div class="stu-subj-strip">
          ${subjPalette.map((sj) => `<a href="#/library" class="stu-subj-tile"><span class="stu-subj-ic" style="background:${sj.bg}">${sj.ico}</span><span>${esc(sj.name)}</span></a>`).join('')}
        </div>

        <div class="stu-sec-head" style="margin-top:14px">
          <h3>Study Material &amp; Series <span style="color:#ef4444">*</span></h3>
          <a href="#/library" style="font-size:.78rem;font-weight:700;color:#0ea5e9;text-decoration:none">Manage ➔</a>
        </div>
        <div class="stu-live-strip" id="teaLiveCardsBox">
          ${liveCards.length ? liveCards.map((c, idx) => `<div class="stu-live-card" data-tea-card="${esc(c.kind)}:${esc(c.id)}" data-tea-tx="${esc((c.title + ' ' + c.by).toLowerCase())}" style="cursor:pointer;--i:${idx}">
            <div class="stu-live-thumb" style="${c.kind === 'series' ? 'background:linear-gradient(135deg,#f59e0b,#d97706)' : 'background:linear-gradient(135deg,#0ea5e9,#2563eb)'}">
              ${c.cover ? `<img src="${esc(c.cover)}" alt="">` : (c.kind === 'series' ? ic('folder', 'xl') : ic('fileText', 'xl'))}
              <span style="position:absolute;top:6px;left:6px;font-size:.62rem;font-weight:800;padding:2px 7px;border-radius:99px;background:rgba(15,23,42,.78);color:#fff">${esc(c.badge)}</span>
            </div>
            <div class="stu-live-meta">
              <b>${esc(c.title)}</b>
              <small>by ${esc(c.by)}</small>
            </div>
          </div>`).join('') : '<div class="empty" style="width:100%"><big>📚</big>अभी कोई E-Book या Series नहीं जुड़ी है।</div>'}
        </div>
        ${canStu ? `<div class="stu-sec-head" style="margin-top:10px"><h3>🎓 Students (${sl.students.length})</h3><a href="#/students" style="font-size:.78rem;font-weight:700;color:#0ea5e9;text-decoration:none">View All ➔</a></div>${sl.students.slice(0, 5).map(stuRow).join('') || '<div class="empty"><big>🎓</big>अभी कोई Student नहीं</div>'}` : ''}
        </div>`;
        if ($('#teaHomeSearch')) {
          $('#teaHomeSearch').oninput = () => {
            const q = $('#teaHomeSearch').value.trim().toLowerCase();
            v.querySelectorAll('[data-tea-card]').forEach((el) => {
              el.style.display = !q || (el.dataset.teaTx || '').includes(q) ? 'flex' : 'none';
            });
          };
        }
        v.querySelectorAll('[data-tea-card]').forEach((el) => {
          el.onclick = () => {
            const [kind, id] = String(el.dataset.teaCard || '').split(':');
            if (kind === 'series') seriesSheet(allSeries.find((x) => x.id === id));
            else if (kind === 'book') libSheet(allBooks.find((x) => x.id === id));
          };
        });
        }
        if ($('#dashLeftMenuBtn')) $('#dashLeftMenuBtn').onclick = openLeftMenuDrawer;
        if ($('#btnDashBharti')) $('#btnDashBharti').onclick = () => openBhartiChat();
        if ($('#btnOpenLiveStudio')) $('#btnOpenLiveStudio').onclick = openLiveStudioSheet;
        if ($('#btnOpenMcqBuilder')) $('#btnOpenMcqBuilder').onclick = openMcqBuilderModal;
        if ($('#btnOpenUsefulLinks')) $('#btnOpenUsefulLinks').onclick = () => { location.hash = '#/links'; go(); };
        if ($('#btnSendEnqWaDash')) {
          $('#btnSendEnqWaDash').onclick = async () => {
            const b = $('#btnSendEnqWaDash'); b.disabled = true; b.textContent = '⏳ WhatsApp पर भेजा जा रहा है...';
            try {
              const out = await api('/openwa/send-pending-enquiries', { method: 'POST', body: {} });
              toast(`${out.sent}/${out.total} Enquiries Admin & Director WhatsApp पर भेज दी गईं ✅`, 'ok');
            } catch (err) { toast(err.message, 'err'); }
            finally { b.disabled = false; b.textContent = '📲 सभी को Admin/Director WA पर भेजें'; }
          };
        }
        if ($('#instUsersCard')) {
          api('/app/installs').then((ir) => {
            const sum = $('#instUsersSum');
            const box = $('#instUsersList');
            const list = ir.installs || [];
            const apkUsers = list.filter((x) => x.isApk || x.platform === 'Android APK');
            if (sum) sum.textContent = `📱 APK Installed: ${apkUsers.length} • App Mode: ${ir.appCount || 0} • कुल Active: ${ir.total || 0}`;
            if (box) {
              box.innerHTML = list.length ? list.map((x) => `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px 0;border-top:1px solid rgba(148,163,184,.16);font-size:.82rem">
                <div style="min-width:0"><b>${esc(x.name || 'Guest')}</b> <small class="mut">(${esc(x.roll || x.role || 'guest')})</small> ${x.isApk || x.platform === 'Android APK' ? `<span class="tag open" style="font-size:.64rem">📱 APK ${esc(x.apkVersion || '')}</span>` : ''}<div class="mut" style="font-size:.72rem">${esc(x.platform || '')} • ${x.mode === 'app' ? '📱 Installed App' : '🌐 Web'} • ${esc(x.appVersion || '')}</div></div>
                <span class="mut" style="font-size:.68rem;flex:none">${fmt(x.lastSeenAt || x.installedAt)}</span>
              </div>`).join('') : '<div class="mut" style="font-size:.8rem">अभी कोई डिवाइस रिकॉर्ड नहीं हुआ है।</div>';
            }
          }).catch(() => { if ($('#instUsersSum')) $('#instUsersSum').textContent = 'डेटा लोड नहीं हुआ'; });
          if ($('#btnShowInstList')) $('#btnShowInstList').onclick = () => {
            const box = $('#instUsersList');
            if (box) box.style.display = box.style.display === 'none' ? 'block' : 'none';
          };
          if ($('#btnOpenAppRelease')) $('#btnOpenAppRelease').onclick = () => {
            const rel = getAppReleaseInfo();
            const ov = sheet(`<h3>📦 App Release &amp; Android APK</h3>
              <p class="mut">Default APK Link: <a href="${esc(rel.apkUrl)}" download="bbcc-app.apk" style="color:var(--sky);word-break:break-all">${esc(rel.apkUrl)}</a></p>
              <form>
                ${fld('version', 'App Version (जैसे v1.0.1)', rel.version, 'text', 'required maxlength="40"')}
                <label>Release Notes</label><textarea name="notes" rows="2" maxlength="500" placeholder="नए फ़ीचर्स या अपडेट की जानकारी">${esc(rel.notes)}</textarea>
                ${fld('indusUrl', 'Indus Appstore URL (PhonePe Appstore — Optional)', rel.indusUrl || '', 'url', 'placeholder="https://www.indusappstore.com/..." maxlength="400"')}
                ${fld('playStoreUrl', 'Play Store Link (Optional — खाली रहने पर APK डाउनलोड होगा)', rel.playStoreUrl, 'url', 'placeholder="https://play.google.com/store/apps/details?id=..." maxlength="400"')}
                <button type="submit" class="btn block">💾 App Release Save करें</button>
              </form>`);
            const f = $('form', ov);
            f.addEventListener('submit', async (e) => {
              e.preventDefault();
              const b = $('button[type=submit]', f); b.disabled = true;
              try {
                const body = Object.fromEntries(new FormData(f));
                const r = await api('/app/release', { method: 'PUT', body });
                if (S.cfg) S.cfg.appRelease = r.release;
                ov.close();
                toast('App Release सेव हो गया ✅', 'ok');
                loadDash();
              } catch (err) { toast(err.message, 'err'); }
              finally { b.disabled = false; }
            });
          };
          if ($('#btnSendAppUpdate')) $('#btnSendAppUpdate').onclick = async () => {
            if (!confirm('सभी Mobile App और Web App यूज़र्स को "Update Now" बटन व Push अलर्ट भेजें?')) return;
            try {
              const r = await api('/app/broadcast-update', { method: 'POST', body: {} });
              toast(`Update अलर्ट (${r.version}) ${r.sent} डिवाइस पर भेजा गया 🚀`, 'ok');
            } catch (e) { toast(e.message, 'err'); }
          };
        }
        if ($('#btnEnableStaffPush')) $('#btnEnableStaffPush').onclick = async () => { const ok = await subscribePushIfPossible(true); if (ok) loadDash(); };
        if ($('#openWaDashCard') && (u.role === 'admin' || u.role === 'director')) {
          api('/openwa/status').then((st) => {
            const txt = $('#openWaDashStatus');
            const act = $('#openWaDashAction');
            if (!txt || !act) return;
            if (st.mode === 'external' && st.dashboardUrl) {
              txt.textContent = st.reachable ? `🟢 Online • Session: ${st.sessionId || 'default'}` : `⚠️ Gateway offline (${st.err || 'offline'})`;
              act.innerHTML = `<a class="btn ghost sm" href="#/openwa">💬 OpenWA Tab</a><a class="btn sm" style="background:linear-gradient(135deg,#22c55e,#16a34a);color:#fff" href="${esc(st.dashboardUrl)}" target="_blank" rel="noopener noreferrer">OpenWA Gateway ↗</a>`;
              return;
            }
            txt.textContent = st.reachable
              ? `🟢 WhatsApp Connected (${st.phone ? '+' + st.phone : st.name || 'Active'})`
              : (st.state === 'qr' ? '📷 QR तैयार है — स्कैन करने के लिए OpenWA Tab खोलें' : '⚪ Disconnected — OpenWA Tab से QR स्कैन करें');
            act.innerHTML = `<a class="btn sm" style="background:linear-gradient(135deg,#22c55e,#16a34a);color:#fff" href="#/openwa">💬 OpenWA Tab खोलें</a>`;
          }).catch(() => {
            const txt = $('#openWaDashStatus');
            if (txt) txt.textContent = '⚠️ OpenWA status लोड नहीं हो सका';
          });
        }
        if ($('#dashOpenDirMenu')) $('#dashOpenDirMenu').onclick = () => { menuActiveTab = 'director'; location.hash = '#/menu'; go(); };
        v.querySelectorAll('[data-stat-go]').forEach((el) => { el.onclick = () => { location.hash = '#/' + el.dataset.statGo; go(); }; });
        v.querySelectorAll('[data-stat-menu]').forEach((el) => { el.onclick = () => { menuActiveTab = el.dataset.statMenu; location.hash = '#/menu'; go(); }; });
        v.querySelectorAll('[data-dash-dir]').forEach((el) => {
          el.onclick = () => { menuActiveTab = 'director'; location.hash = '#/menu'; go(); };
        });
        v.querySelectorAll('[data-bh-req]').forEach((r) => (r.onclick = () => openStaffLiveChatSheet(liveReqs.find((x) => x.id === r.dataset.bhReq))));
        bindRows(v, sl.students, lib.items, eq.enquiries, ser.series || [], cmps);
        if (pendingOpenChatId && canChat) {
          const cid = pendingOpenChatId;
          pendingOpenChatId = '';
          const matched = liveReqs.find((x) => x.id === cid);
          if (matched) openStaffLiveChatSheet(matched);
          else api('/bharti/thread/' + encodeURIComponent(cid)).then((tr) => { if (tr && tr.thread) openStaffLiveChatSheet(tr.thread); }).catch(() => { });
          try { history.replaceState(null, '', '#/dash'); } catch (e) { }
        }
      }
      v.querySelectorAll('[data-n]').forEach((el) => countUp(el, el.dataset.n));
    };
    try {
      await loadDash();
      window.__reloadActiveView = () => loadDash().catch(() => { });
    } catch (e) { v.innerHTML = `<div class="empty"><big>😕</big>${esc(e.message)}<br><br><button class="btn" onclick="location.reload()">दोबारा कोशिश</button></div>`; }
  }

  function openUsefulLinksWindow() {
    const isStaff = S.user && ['admin', 'director', 'teacher'].includes(S.user.role);
    const ov = sheet(`
      <h3 style="margin:0 0 6px;color:var(--gold)">🔗 Useful Links ${isStaff ? '(जोड़ें / मैनेज करें)' : ''}</h3>
      <p class="mut" style="margin:0 0 10px;font-size:.8rem">यहाँ से जोड़े गए सभी लिंक्स तुरंत सभी छात्रों के <b>🔗 Links</b> टैब पर दिखेंगे।</p>
      ${isStaff ? `<form id="winLinkForm" style="background:rgba(245,197,66,.08);border:1px solid rgba(245,197,66,.4);border-radius:14px;padding:12px;margin-bottom:12px">
        ${fld('title', 'लिंक का नाम *', '', 'text', 'required maxlength="120" placeholder="जैसे: Bihar Board Result Portal"')}
        ${fld('url', 'Website / Link URL यहाँ पेस्ट करें *', '', 'text', 'required maxlength="500" placeholder="https://biharboardonline.bihar.gov.in"')}
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
          ${fld('category', 'Category', 'Board / Exam', 'text', 'maxlength="60" placeholder="Result / Notes"')}
          ${fld('description', 'छोटी जानकारी (वैकल्पिक)', '', 'text', 'maxlength="300" placeholder="विवरण..."')}
        </div>
        <label style="display:flex;align-items:center;gap:6px;font-size:.82rem;margin:4px 0 10px"><input type="checkbox" name="notify" value="1"> 🔔 सभी छात्रों को Push Notification भी भेजें</label>
        <button type="submit" class="btn block" id="btnWinSaveLink">💾 Link Save &amp; Publish करें</button>
      </form>` : ''}
      <div id="winLinksList" style="max-height:42dvh;overflow-y:auto">${skel}</div>
    `);
    const paintWinList = async () => {
      const box = $('#winLinksList', ov);
      if (!box) return;
      try {
        const res = await api('/links');
        const list = res.links || [];
        box.innerHTML = list.length ? list.map((lk) => {
          const canDel = S.user && (S.user.role === 'admin' || S.user.role === 'director' || lk.byId === S.user.id);
          return `<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:9px 10px;border-radius:12px;background:rgba(255,255,255,.04);border:1px solid var(--line);margin-bottom:7px">
            <div style="min-width:0;flex:1">
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap"><b style="font-size:.88rem">${esc(lk.title)}</b><span class="tag">${esc(lk.category || 'General')}</span></div>
              ${lk.description ? `<div class="mut" style="font-size:.75rem;margin:2px 0">${esc(lk.description)}</div>` : ''}
              <div class="mut" style="font-size:.7rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(lk.url)}</div>
            </div>
            <div style="display:flex;gap:5px;flex:none">
              <a class="btn sm" href="${esc(lk.url)}" target="_blank" rel="noopener noreferrer">खोलें ↗</a>
              ${canDel ? `<button type="button" class="btn red sm" data-wdlnk="${esc(lk.id)}">🗑️</button>` : ''}
            </div>
          </div>`;
        }).join('') : '<div class="empty"><big>🔗</big>अभी कोई Useful Link नहीं है।</div>';
        box.querySelectorAll('[data-wdlnk]').forEach((b) => {
          b.onclick = async () => {
            if (!confirm('यह Useful Link हटाएं?')) return;
            try { await api('/links/' + encodeURIComponent(b.dataset.wdlnk), { method: 'DELETE' }); toast('लिंक हटाया गया 🗑️', 'ok'); paintWinList(); }
            catch (e) { toast(e.message, 'err'); }
          };
        });
      } catch (e) { box.innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
    };
    if (isStaff && $('#winLinkForm', ov)) {
      $('#winLinkForm', ov).onsubmit = async (e) => {
        e.preventDefault();
        const btn = $('#btnWinSaveLink', ov);
        const fd = new FormData(e.target);
        const payload = {
          title: String(fd.get('title') || '').trim(),
          url: String(fd.get('url') || '').trim(),
          category: String(fd.get('category') || '').trim() || 'General',
          description: String(fd.get('description') || '').trim(),
          notify: !!fd.get('notify')
        };
        if (!payload.title || !payload.url) return toast('लिंक का नाम और URL दोनों भरें', 'err');
        if (btn) { btn.disabled = true; btn.textContent = '⏳ Save हो रहा है...'; }
        try {
          await api('/links', { method: 'POST', body: payload });
          e.target.reset();
          toast('Useful Link जोड़ दिया गया — सभी छात्रों को दिखेगा ✅', 'ok');
          paintWinList();
        } catch (err) { toast(err.message, 'err'); }
        finally { if (btn) { btn.disabled = false; btn.textContent = '💾 Link Save & Publish करें'; } }
      };
    }
    paintWinList();
  }

  async function vLinks(v) {
    v = v || $('#view');
    const isStaff = S.user && ['admin', 'director', 'teacher'].includes(S.user.role);
    v.innerHTML = `<div class="page"><h2>🔗 Useful Links <span class="live-dot">● Live</span></h2>${skel}</div>`;
    const loadLinks = async () => {
      const res = await api('/links').catch(() => ({ links: [] }));
      const list = res.links || [];
      const desk = isDeskAdmin();
      v.innerHTML = `<div class="page${desk ? ' dash-desktop' : ''}">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px">
          <h2 style="margin:0">🔗 Useful Links <span class="live-dot">● Live</span></h2>
          <a class="btn ghost sm" href="#/dash">← Back</a>
        </div>
        <div id="paneUlinks">
          <div class="card" style="border-color:rgba(56,189,248,.5);display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:12px;--i:0">
            <div>
              <b>🌐 BBCC Official Website</b>
              <div class="mut" style="font-size:.76rem">संस्थान के मुख्य वेबसाइट होम पेज पर जाएं</div>
            </div>
            <button type="button" class="btn sm" id="btnGoToWebsite">🌐 Go to Website ➔</button>
          </div>
          ${isStaff ? `<div class="card" style="border-color:rgba(245,197,66,.5);margin-bottom:14px;--i:0">
            <h3 style="margin:0 0 10px">➕ नया Useful Link जोड़ें</h3>
            <form id="inlineLinkForm">
              ${fld('title', 'लिंक का नाम *', '', 'text', 'required maxlength="120" placeholder="जैसे: Bihar Board Result Portal"')}
              ${fld('url', 'Website / Link URL यहाँ पेस्ट करें *', '', 'text', 'required maxlength="500" placeholder="https://biharboardonline.bihar.gov.in"')}
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
                ${fld('category', 'Category', 'Board / Exam', 'text', 'maxlength="60" placeholder="Result / Scholarship / Notes"')}
                ${fld('description', 'छोटी जानकारी (वैकल्पिक)', '', 'text', 'maxlength="300" placeholder="यह लिंक किस काम आता है..."')}
              </div>
              <label style="display:flex;align-items:center;gap:8px;font-size:.84rem;margin:6px 0 12px"><input type="checkbox" name="notify" value="1" style="width:17px;height:17px;margin:0;flex:none"> <span>🔔 सभी छात्रों को Push Notification भी भेजें</span></label>
              <button type="submit" class="btn block" id="btnSaveInlineLink">💾 Link Save &amp; Publish करें</button>
            </form>
          </div>` : ''}
          ${list.length ? list.map((lk, i) => {
            const safeHref = /^https?:\/\//i.test(String(lk.url || '').trim()) ? lk.url.trim() : ('https://' + String(lk.url || '').trim());
            return `<div class="row" style="cursor:default;flex-wrap:wrap;--i:${i}">
              <div class="av" style="background:rgba(56,189,248,.16);color:#0369a1">${ic('link')}</div>
              <div class="tx"><b>${esc(lk.title)}</b><small>${esc(lk.category || 'Link')}${lk.description ? ' • ' + esc(lk.description) : ''}</small><small style="color:#0369a1">${esc(lk.url)}</small></div>
              <div style="display:flex;gap:6px;align-items:center">
                <a class="btn sm" href="${esc(safeHref)}" target="_blank" rel="noopener noreferrer" data-ext-browser="1">खोलें ↗</a>
                ${isStaff ? `<button type="button" class="btn red sm" data-dlk="${esc(lk.id)}">🗑️</button>` : ''}
              </div>
            </div>`;
          }).join('') : '<div class="empty"><big>🔗</big>अभी कोई Useful Link नहीं जुड़ा है।</div>'}
        </div>
      </div>`;
      bindLeftDrawerBtns(v);
      if ($('#btnGoToWebsite')) $('#btnGoToWebsite').onclick = () => { window.__bbccShowSite = true; location.hash = ''; websiteHome(false); };
      if ($('#inlineLinkForm')) {
        $('#inlineLinkForm').addEventListener('submit', async (e) => {
          e.preventDefault();
          const f = e.target;
          const b = $('#btnSaveInlineLink'); b.disabled = true;
          try {
            const d = Object.fromEntries(new FormData(f));
            d.notify = Boolean($('input[name="notify"]', f)?.checked);
            await api('/links', { method: 'POST', body: d });
            toast('Useful Link सेव हो गया ✅', 'ok');
            loadLinks();
          } catch (err) { toast(err.message, 'err'); } finally { b.disabled = false; }
        });
      }
      v.querySelectorAll('[data-dlk]').forEach((b) => {
        b.onclick = async () => {
          if (!confirm('यह Link हटाएं?')) return;
          try { await api('/links/' + encodeURIComponent(b.dataset.dlk), { method: 'DELETE' }); toast('हटा दिया गया', 'ok'); loadLinks(); } catch (err) { toast(err.message, 'err'); }
        };
      });
    };
    try { await loadLinks(); window.__reloadActiveView = () => loadLinks().catch(() => { }); } catch (e) { v.innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
  }

  async function vPayments(v) {
    v = v || $('#view');
    v.innerHTML = `<div class="page"><h2>💳 मेरी Transactions (Payment History) <span class="live-dot">● Live</span></h2>${skel}</div>`;
    const loadPay = async () => {
      const res = await api('/payments/my');
      const pays = res.payments || [];
      const meRes = await api('/me').catch(() => null);
      if (meRes && meRes.user) S.user = meRes.user;
      const fs = S.user.feeSummary || {};
      const due = Math.max(0, Number(fs.effectiveDue !== undefined ? fs.effectiveDue : S.user.offlineDueFee) || 0);
      const totalPaid = pays.filter((p) => p.status === 'paid').reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
      const notices = Array.isArray(S.user.autoNotices) ? S.user.autoNotices : [];
      v.innerHTML = `<div class="page">
      <h2>💳 मेरी Transactions (Payment History)</h2>
      <div class="card" style="border-color:${due > 0 ? '#fca5a5' : '#6ee7b7'};display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">
        <div>
          <b style="color:${due > 0 ? '#b91c1c' : '#047857'}">${due > 0 ? `💰 बकाया कोचिंग फीस: ₹${due}` : '✅ आपकी फीस अपडेट है (₹0 बकाया)'}</b>
          ${fs.hasRule ? `<div class="mut" style="font-size:.76rem;margin-top:2px">📅 Admission: <b>${esc(fs.admissionDate)}</b> • ₹${fs.monthlyFee}/माह × ${fs.monthsElapsed} माह = <b>₹${fs.totalAccrued}</b> • जमा: <b style="color:#047857">₹${fs.totalPaid}</b></div>` : ''}
          ${S.user.offlineDueNote ? `<div class="mut">${esc(S.user.offlineDueNote)}</div>` : ''}
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          ${due > 0 ? `<button type="button" class="btn sm" id="btnTabPayDue">💳 ₹${due} Online Pay</button>` : ''}
          <button type="button" class="btn ghost sm" id="btnTabManualPay">💵 Manual Fee Payment</button>
        </div>
      </div>
      <div class="grid" style="margin-bottom:14px">
        <div class="stat"><b style="font-size:1.45rem">${pays.filter((p) => p.status === 'paid').length}</b><small>✅ सफल पेमेंट</small></div>
        <div class="stat"><b style="font-size:1.45rem">₹${totalPaid}</b><small>💰 कुल भुगतान</small></div>
      </div>
      ${notices.length ? `<div class="card" style="border-color:rgba(52,211,153,.45)"><h3>🧾 Verified Payment Notices</h3>${notices.slice(0, 6).map((n) => `<div style="padding:7px 9px;border-radius:10px;background:rgba(0,0,0,.04);border:1px solid #e2e8f0;margin-bottom:6px;font-size:.83rem"><b>✅ ₹${esc(n.amount)} — ${esc(n.title)}</b><div class="mut" style="font-size:.74rem">Payment ID: ${esc(n.paymentId || '-')} • ${fmt(n.createdAt)}</div></div>`).join('')}</div>` : ''}
      <h3>📜 सिर्फ आपके द्वारा किए गए लेन-देन (${pays.length})</h3>
      ${pays.length ? pays.map(payRow).join('') : '<div class="empty"><big>💳</big>आपने अभी तक कोई पेमेंट नहीं किया है।</div>'}
    </div>`;
      if ($('#btnTabPayDue')) $('#btnTabPayDue').onclick = () => payAndUnlock('due_fee', null, () => loadPay());
      if ($('#btnTabManualPay')) $('#btnTabManualPay').onclick = () => openStudentManualFeeSheet(() => loadPay());
    };
    try {
      await loadPay();
      window.__reloadActiveView = () => loadPay().catch(() => { });
    } catch (e) { v.innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
  }

  function openStudentManualFeeSheet(onDone) {
    const fs = (S.user && S.user.feeSummary) || {};
    const defDue = Math.max(0, Number(fs.effectiveDue !== undefined ? fs.effectiveDue : S.user.offlineDueFee) || 0);
    const today = new Date().toISOString().slice(0, 10);
    const ov = sheet(`<h3>💵 Manual Fee Payment Submit करें</h3>
      <p class="mut" style="font-size:.78rem">अगर आपने Cash या UPI से किसी सर/ऑफ़िस में फीस जमा की है तो विवरण भरें — Admin/Director के Verify करते ही आपके Bill में जुड़ जाएगा।</p>
      <form>
        <label>💰 भुगतान राशि (₹) *</label>
        <input name="amount" type="number" min="1" required value="${defDue > 0 ? defDue : ''}" placeholder="जैसे: 500">
        <label>💳 भुगतान माध्यम (Payment Mode) *</label>
        <select name="paymentMode" required><option value="Cash">💵 Cash (नकद)</option><option value="Online">📱 Online / UPI</option></select>
        <label>🤝 किसको दिया (Paid To Name) *</label>
        <input name="paidToName" type="text" required maxlength="100" placeholder="जैसे: Santosh Sir / Office Counter">
        <label>📅 भुगतान की तारीख *</label>
        <input name="paidDate" type="date" required value="${today}">
        <label>📝 विवरण / महीना / UTR (वैकल्पिक)</label>
        <input name="note" type="text" maxlength="200" placeholder="जैसे: Jan 2027 Fee / UPI Ref 12345">
        <button type="submit" class="btn block">📤 Verify के लिए भेजें</button>
      </form>`);
    onForm(ov, async (d) => {
      const r = await api('/fees/student-manual-payment', { method: 'POST', body: d });
      ov.close();
      toast(r.message || 'Manual Payment सबमिट हो गया ✅', 'ok');
      if (onDone) onDone();
    });
  }

  function openRecordFeePaymentSheet(student, onDone) {
    if (!student) return;
    const fs = student.feeSummary || {};
    const defDue = Math.max(0, Number(fs.effectiveDue !== undefined ? fs.effectiveDue : student.offlineDueFee) || 0);
    const today = new Date().toISOString().slice(0, 10);
    const ov = sheet(`<h3>💳 फीस भुगतान दर्ज करें — ${esc(student.name)}</h3>
      <p class="mut" style="font-size:.78rem">${esc(student.roll || '')} • ${esc(student.course || '')} (${esc(student.sessionYear || '')}) • बकाया: <b style="color:#b91c1c">₹${defDue}</b></p>
      <form>
        <input type="hidden" name="userId" value="${esc(student.id)}">
        <label>💰 जमा की गई राशि (₹) *</label>
        <input name="amount" type="number" min="1" required value="${defDue > 0 ? defDue : ''}" placeholder="जैसे: 500">
        <label>💳 भुगतान माध्यम (Payment Mode) *</label>
        <select name="paymentMode" required><option value="Cash">💵 Cash (नकद)</option><option value="Online">📱 Online / UPI</option></select>
        <label>🤝 किसको दिया / किसने प्राप्त किया (Name) *</label>
        <input name="paidToName" type="text" required maxlength="100" value="${esc((S.user && S.user.name) || '')}" placeholder="जैसे: Santosh Sir">
        <label>📅 भुगतान की तारीख *</label>
        <input name="paidDate" type="date" required value="${today}">
        <label>📝 महीना / विवरण (वैकल्पिक)</label>
        <input name="note" type="text" maxlength="200" placeholder="जैसे: Jan 2027 Monthly Fee">
        <button type="submit" class="btn block">✅ भुगतान सेव करें व रसीद भेजें</button>
      </form>`);
    onForm(ov, async (d) => {
      await api('/fees/record-payment', { method: 'POST', body: d });
      ov.close();
      toast('फीस भुगतान सेव हो गया व Student Transactions अपडेट हो गया ✅', 'ok');
      if (onDone) onDone();
    });
  }

  async function vFees(v) {
    v = v || $('#view');
    const desk = isDeskAdmin();
    const canManage = hasPerm('students_manage');
    v.innerHTML = `<div class="page${desk ? ' dash-desktop' : ''}">${staffTopbarHtml('💰 Class Fees &amp; Fee Reminder', 'Session व Class के अनुसार मासिक फीस सेट करें, Admission Date से Auto-Calculation देखें, पेमेंट दर्ज करें व Reminder भेजें', '<a class="btn ghost sm" href="#/students">🎓 Students</a><a class="btn ghost sm" href="#/dash">← Dashboard</a>')}${skel}</div>`;
    let state = { rules: [], students: [], pendingManualPayments: [] };
    const loadFees = async () => {
      state = await api('/fees/ledger');
      const rules = state.rules || [];
      const students = state.students || [];
      const pending = state.pendingManualPayments || [];
      const sessions = [...new Set(['2025-2026', '2026-2027', '2027-2028', '2028-2029', ...students.map((s) => String(s.sessionYear || '').trim()).filter(Boolean)])];
      const courses = [...new Set([...COURSE_LIST, ...students.map((s) => String(s.course || '').trim()).filter(Boolean)])];
      const totalCalculatedDue = students.reduce((acc, s) => acc + Math.max(0, Number(s.feeSummary?.effectiveDue || 0)), 0);
      const totalCollected = students.reduce((acc, s) => acc + Math.max(0, Number(s.feeSummary?.totalPaid || 0)), 0);
      const today = new Date().toISOString().slice(0, 10);

      v.innerHTML = `<div class="page${desk ? ' dash-desktop' : ''}">
        ${staffTopbarHtml('💰 Class Fees &amp; Fee Reminder', 'Admission Date से हर महीने ऑटोमैटिक फीस कैलकुलेशन, पेमेंट एंट्री व रिमाइंडर', '<a class="btn ghost sm" href="#/students">🎓 Students</a><a class="btn ghost sm" href="#/dash">← Dashboard</a>')}
        <div class="grid g4" style="margin-bottom:12px">
          <div class="stat"><b class="tabular-nums">${rules.length}</b><small>📚 Class Fee Rules</small></div>
          <div class="stat"><b class="tabular-nums" style="color:#047857">₹${totalCollected.toLocaleString('en-IN')}</b><small>✅ कुल Fee जमा</small></div>
          <div class="stat"><b class="tabular-nums" style="color:#b91c1c">₹${totalCalculatedDue.toLocaleString('en-IN')}</b><small>⚠️ कुल बकाया (Auto)</small></div>
          <div class="stat"><b class="tabular-nums" style="color:#b45309">${pending.length}</b><small>⏳ Pending Manual Verify</small></div>
        </div>

        ${pending.length ? `<div class="card" style="border-color:#f59e0b;background:#fffbeb;margin-bottom:12px">
          <h3 style="margin:0 0 8px;color:#92400e">⏳ Student Manual Fee Verification (${pending.length})</h3>
          <div style="display:grid;gap:8px">${pending.map((p) => `<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:9px 11px;border-radius:10px;background:#ffffff;border:1px solid #fcd34d">
            <div style="min-width:0">
              <b>${esc(p.userName || 'Student')} (${esc(p.userRoll || '-')}) — ₹${esc(p.amount)} (${esc(p.paymentMode || 'Cash')})</b>
              <div class="mut" style="font-size:.76rem">🤝 Paid To: <b>${esc(p.paidToName || '-')}</b> • 📝 ${esc(p.title || '-')} • 📅 ${fmt(p.paidAt || p.createdAt)}</div>
            </div>
            ${canManage ? `<div style="display:flex;gap:6px">
              <button type="button" class="btn sm" data-mfee-ok="${esc(p.id)}" style="background:linear-gradient(135deg,#10b981,#059669);color:#fff">✅ Approve</button>
              <button type="button" class="btn red sm" data-mfee-no="${esc(p.id)}">❌ Reject</button>
            </div>` : '<span class="tag lock">Pending</span>'}
          </div>`).join('')}</div>
        </div>` : ''}

        ${canManage ? `<div class="two" style="margin-bottom:12px;align-items:start">
          <div class="card" style="margin:0">
            <h3 style="margin:0 0 8px">⚙️ Session &amp; Class Monthly Fee सेट करें</h3>
            <form id="cfRuleForm">
              <label>📅 Session चुनें *</label>
              <select name="sessionYear" required>${sessions.map((yr) => `<option value="${esc(yr)}" ${yr === '2026-2027' ? 'selected' : ''}>${esc(yr)}</option>`).join('')}</select>
              <label>📚 Class / Course चुनें *</label>
              <select name="course" required>${courses.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}</select>
              <label>💰 मासिक फीस (Monthly Fee ₹) *</label>
              <input name="monthlyFee" type="number" min="1" required placeholder="जैसे: 500">
              <button type="submit" class="btn block">💾 Class Fee सेव करें</button>
            </form>
            ${rules.length ? `<div style="margin-top:10px;display:grid;gap:6px;max-height:220px;overflow-y:auto">
              ${rules.map((r) => `<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:7px 10px;border-radius:10px;background:#f8fafc;border:1px solid #e2e8f0;font-size:.8rem">
                <div><b>${esc(r.course)}</b> <span class="mut">(${esc(r.sessionYear)})</span></div>
                <div style="display:flex;align-items:center;gap:8px">
                  <b style="color:#047857">₹${r.monthlyFee}/mo</b>
                  <button type="button" class="btn red sm" data-del-cf="${esc(r.id)}" style="padding:3px 8px">🗑️</button>
                </div>
              </div>`).join('')}
            </div>` : ''}
          </div>

          <div class="card" style="margin:0">
            <h3 style="margin:0 0 8px">💳 Student Fee Payment दर्ज करें</h3>
            <form id="cfRecPayForm">
              <label>🎓 Student चुनें *</label>
              <select name="userId" required>
                <option value="">-- Student चुनें --</option>
                ${students.map((s) => `<option value="${esc(s.id)}">${esc(s.name)} (${esc(s.roll || '-')}) — ${esc(s.course || '-')} [Due ₹${s.feeSummary?.effectiveDue || 0}]</option>`).join('')}
              </select>
              <div class="two">
                <div><label>💰 राशि (₹) *</label><input name="amount" type="number" min="1" required placeholder="500"></div>
                <div><label>💳 माध्यम (Mode) *</label><select name="paymentMode" required><option value="Cash">💵 Cash</option><option value="Online">📱 Online</option></select></div>
              </div>
              <div class="two">
                <div><label>🤝 किसको दिया / प्राप्तकर्ता नाम *</label><input name="paidToName" type="text" required maxlength="100" value="${esc((S.user && S.user.name) || '')}" placeholder="Santosh Sir"></div>
                <div><label>📅 तारीख *</label><input name="paidDate" type="date" required value="${today}"></div>
              </div>
              <label>📝 विवरण / महीना (वैकल्पिक)</label>
              <input name="note" type="text" maxlength="200" placeholder="जैसे: Jan 2027 Fee">
              <button type="submit" class="btn block">✅ Payment Save करें</button>
            </form>
          </div>
        </div>` : ''}

        <div class="card">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:10px">
            <h3 style="margin:0">📊 Student Fee Ledger (Admission Date Auto-Calculation)</h3>
            ${canManage ? '<button type="button" class="btn sm" id="btnFeesBulkRemind">📢 Filtered Due को Reminder भेजें (WA + Push)</button>' : ''}
          </div>
          <div class="stu-filter-bar" style="margin-bottom:10px">
            <div class="search" style="margin:0"><input id="feeQ" style="margin:0" placeholder="🔍 नाम, Roll या मोबाइल खोजें..."></div>
            <select id="feeSesFilter" style="margin:0"><option value="">📅 सभी Session</option>${sessions.map((yr) => `<option value="${esc(yr)}">${esc(yr)}</option>`).join('')}</select>
            <select id="feeClsFilter" style="margin:0"><option value="">📚 सभी Class</option>${courses.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}</select>
            <label style="display:flex;align-items:center;gap:6px;font-size:.82rem;cursor:pointer;margin:0"><input type="checkbox" id="feeDueOnly" style="width:auto;margin:0"> सिर्फ Due दिखाएं</label>
          </div>
          <div id="feeLedgerBox"></div>
        </div>
      </div>`;

      bindLeftDrawerBtns(v);
      const drawLedger = () => {
        const q = ($('#feeQ')?.value || '').trim().toLowerCase();
        const ses = ($('#feeSesFilter')?.value || '').trim();
        const cls = ($('#feeClsFilter')?.value || '').trim();
        const dueOnly = Boolean($('#feeDueOnly')?.checked);
        const flt = students.filter((s) => {
          if (ses && String(s.sessionYear || '').trim() !== ses) return false;
          if (cls && String(s.course || '').trim() !== cls) return false;
          if (dueOnly && (s.feeSummary?.effectiveDue || 0) <= 0) return false;
          if (q && ![s.name, s.roll, s.phone, s.course].join(' ').toLowerCase().includes(q)) return false;
          return true;
        });
        const box = $('#feeLedgerBox');
        if (!box) return;
        if (!flt.length) {
          box.innerHTML = '<div class="empty"><big>💰</big>कोई Student रिकॉर्ड नहीं मिला</div>';
          return;
        }
        box.innerHTML = `<div class="excel-wrap"><table class="excel-tbl">
          <thead><tr>
            <th>Student</th><th>Session &amp; Class</th><th>Admission Date</th><th>Monthly Fee</th><th>Months</th><th>Total Accrued</th><th>Total Paid</th><th>Current Due</th><th>Actions</th>
          </tr></thead>
          <tbody>${flt.map((s) => {
            const f = s.feeSummary || {};
            const dueAmt = Number(f.effectiveDue || 0);
            return `<tr>
              <td><b>${esc(s.name)}</b><div class="mut" style="font-size:.72rem">${esc(s.roll || '-')}</div></td>
              <td>${esc(s.course || '-')}<div class="mut" style="font-size:.72rem">${esc(s.sessionYear || '-')}</div></td>
              <td>${esc(f.admissionDate || '-')}</td>
              <td class="tabular-nums">${f.hasRule ? `₹${f.monthlyFee}/mo` : '<span class="mut">Not Set</span>'}</td>
              <td class="tabular-nums">${f.hasRule ? `${f.monthsElapsed} mo` : '-'}</td>
              <td class="tabular-nums">${f.hasRule ? `₹${f.totalAccrued}` : '-'}</td>
              <td class="tabular-nums" style="color:#047857;font-weight:700">₹${f.totalPaid || 0}</td>
              <td class="tabular-nums" style="color:${dueAmt > 0 ? '#b91c1c' : '#047857'};font-weight:800">₹${dueAmt}</td>
              <td class="act-cell">
                ${canManage ? `<button type="button" class="act-btn" data-fee-pay="${esc(s.id)}" title="Record Payment">💵 Pay</button>` : ''}
                <button type="button" class="act-btn" data-fee-tx="${esc(s.id)}" title="Transactions">📜 Tx</button>
                ${canManage && dueAmt > 0 ? `<button type="button" class="act-btn" data-fee-rem="${esc(s.id)}" title="Send Reminder">📢</button>` : ''}
              </td>
            </tr>`;
          }).join('')}</tbody>
        </table></div>`;

        box.querySelectorAll('[data-fee-pay]').forEach((b) => {
          b.onclick = () => openRecordFeePaymentSheet(students.find((x) => x.id === b.dataset.feePay), () => loadFees());
        });
        box.querySelectorAll('[data-fee-tx]').forEach((b) => {
          b.onclick = async () => {
            const stu = students.find((x) => x.id === b.dataset.feeTx);
            if (!stu) return;
            const pv = sheet(`<h3>💳 Transactions — ${esc(stu.name)} (${esc(stu.roll || '')})</h3><div id="stuPayBox">${skel}</div>`);
            try {
              const r = await api('/payments?userId=' + encodeURIComponent(stu.id));
              const list = r.payments || [];
              $('#stuPayBox', pv).innerHTML = list.length ? list.map(payRow).join('') : '<div class="empty"><big>💳</big>कोई Transaction नहीं मिला।</div>';
            } catch (e) { $('#stuPayBox', pv).innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
          };
        });
        box.querySelectorAll('[data-fee-rem]').forEach((b) => {
          b.onclick = async () => {
            b.disabled = true;
            try {
              const r = await api('/fees/remind', { method: 'POST', body: { userId: b.dataset.feeRem } });
              toast(r.message || 'Reminder भेजा गया ✅', 'ok');
            } catch (e) { toast(e.message, 'err'); }
            b.disabled = false;
          };
        });
      };
      drawLedger();
      if ($('#feeQ')) $('#feeQ').oninput = drawLedger;
      if ($('#feeSesFilter')) $('#feeSesFilter').onchange = drawLedger;
      if ($('#feeClsFilter')) $('#feeClsFilter').onchange = drawLedger;
      if ($('#feeDueOnly')) $('#feeDueOnly').onchange = drawLedger;

      if ($('#cfRuleForm')) {
        onForm($('#cfRuleForm'), async (d) => {
          await api('/class-fees', { method: 'POST', body: d });
          toast('Class Monthly Fee सेव हो गई ✅', 'ok');
          loadFees();
        });
      }
      if ($('#cfRecPayForm')) {
        onForm($('#cfRecPayForm'), async (d) => {
          await api('/fees/record-payment', { method: 'POST', body: d });
          toast('Payment सेव हो गया व Student Transactions में जुड़ गया ✅', 'ok');
          loadFees();
        });
      }
      v.querySelectorAll('[data-del-cf]').forEach((b) => {
        b.onclick = async () => {
          if (!confirm('यह Class Fee Rule हटाएं?')) return;
          try { await api('/class-fees/' + b.dataset.delCf, { method: 'DELETE' }); toast('हटा दिया गया', 'ok'); loadFees(); } catch (e) { toast(e.message, 'err'); }
        };
      });
      v.querySelectorAll('[data-mfee-ok], [data-mfee-no]').forEach((b) => {
        b.onclick = async () => {
          const isOk = Boolean(b.dataset.mfeeOk);
          const id = b.dataset.mfeeOk || b.dataset.mfeeNo;
          b.disabled = true;
          try {
            await api(`/fees/manual-payment/${id}/decide`, { method: 'POST', body: { action: isOk ? 'approve' : 'reject' } });
            toast(isOk ? 'Manual Payment Approved ✅' : 'Rejected ❌', 'ok');
            loadFees();
          } catch (e) { toast(e.message, 'err'); b.disabled = false; }
        };
      });
      if ($('#btnFeesBulkRemind')) {
        $('#btnFeesBulkRemind').onclick = async () => {
          const ses = ($('#feeSesFilter')?.value || '').trim();
          const cls = ($('#feeClsFilter')?.value || '').trim();
          if (!confirm('Filtered बकाया वाले सभी छात्रों को WhatsApp + App Push Reminder भेजें?')) return;
          try {
            const r = await api('/fees/remind', { method: 'POST', body: { sessionYear: ses, course: cls } });
            toast(r.message || 'Reminders भेजे गए ✅', 'ok');
          } catch (e) { toast(e.message, 'err'); }
        };
      }
    };
    try {
      await loadFees();
      window.__reloadActiveView = () => loadFees().catch(() => { });
    } catch (e) { v.innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
  }
  function bindRows(v, students, items, enquiries = [], seriesList = [], complaints = []) {
    v.querySelectorAll('[data-s]').forEach((r) => (r.onclick = () => studentSheet(students.find((s) => s.id === r.dataset.s))));
    v.querySelectorAll('[data-l]').forEach((r) => (r.onclick = () => libSheet(items.find((i) => i.id === r.dataset.l))));
    v.querySelectorAll('[data-sr]').forEach((r) => (r.onclick = () => seriesSheet(seriesList.find((s) => s.id === r.dataset.sr))));
    v.querySelectorAll('[data-eq]').forEach((r) => (r.onclick = () => enqSheet(enquiries.find((e) => e.id === r.dataset.eq))));
    v.querySelectorAll('[data-cmp]').forEach((r) => (r.onclick = () => complaintSheet(complaints.find((c) => c.id === r.dataset.cmp))));
    v.querySelectorAll('[data-app-dl]').forEach((b) => {
      b.onclick = (e) => {
        e.stopPropagation();
        const [kind, id] = String(b.dataset.appDl || '').split(':');
        const target = kind === 'series' ? seriesList.find((x) => x.id === id) : items.find((x) => x.id === id);
        if (target) saveItemInApp(kind, target, b);
      };
    });
  }
  function enqSheet(e) {
    if (!e) return;
    const adm = hasPerm('enquiries');
    const ov = sheet(`<h3>📩 Enquiry — ${esc(e.name)}</h3>${kv([['मोबाइल', e.phone], ['Course', e.studentClass], ['संदेश', e.message], ['तारीख', fmt(e.createdAt)]])}
    <div class="${adm ? 'two' : ''}"><a class="btn block" href="tel:${esc(e.phone)}">📞 कॉल करें</a>${adm ? '<button class="btn red" data-deq>🗑️ हटाएं</button>' : ''}</div>`);
    if (adm) $('[data-deq]', ov).onclick = async () => {
      try { await api('/enquiries/' + e.id, { method: 'DELETE' }); ov.close(); toast('Enquiry हटाई गई', 'ok'); go(); } catch (er) { toast(er.message, 'err'); }
    };
  }

  // ------------------------------------------------------------ Students & Teacher/Admin Access Control
  async function vStudents(v) {
    const canManage = hasPerm('students_manage');
    const canGrant = hasPerm('access_grant') || S.user.role === 'teacher';
    v = v || $('#view');
    const desk = isDeskAdmin();
    v.innerHTML = `<div class="page${desk ? ' dash-desktop' : ''}">
      ${staffTopbarHtml('🎓 Students &amp; Fee Control', canGrant ? 'Excel शीट में सभी छात्रों का पूरा विवरण — Session Year &amp; Class फ़िल्टर, फोटो ज़ूम, नाम लॉक, Inline Edit व Bulk Update' : 'छात्र सूची देखें', `${canManage ? '<button type="button" class="btn sm" id="btnShareStuUpd">🔗 Student Update Link</button>' : ''}${desk ? '<button type="button" class="btn ghost sm" id="btnExpStuCsv">📥 Excel (CSV)</button>' : ''}<a class="btn ghost sm" href="#/dash">← Dashboard</a>`)}
      <div class="stu-filter-bar">
        <div class="search" style="margin:0"><input id="q" style="margin:0" placeholder="🔍 नाम, मोबाइल, Roll No., पिता, पता या Course खोजें"></div>
        <select id="stuYearFilter" style="margin:0"><option value="">📅 सभी Session Year</option></select>
        <select id="stuClassFilter" style="margin:0"><option value="">📚 सभी Class / Course</option></select>
        ${canGrant ? `<div style="display:flex;gap:6px;align-items:center;min-width:0;flex-wrap:wrap">
          <select id="bulkLibSel" title="E-Library / Series चुनें..." style="margin:0;flex:1;min-width:0;text-overflow:ellipsis"><option value="">🔓 E-Library / Series चुनें...</option></select>
          <button type="button" class="btn sm" id="btnBulkGrant" style="white-space:nowrap;flex:none">🔓 सबको Access दें</button>
        </div>` : ''}
      </div>
      ${canManage && desk ? `<div class="card" style="padding:10px 12px;margin-bottom:10px;border-color:rgba(56,189,248,.35);display:flex;gap:8px;flex-wrap:wrap;align-items:center">
        <b style="font-size:.8rem;color:var(--blue)">📅 Bulk Session Year + Class Update (दोनों चुनें):</b>
        <input id="bulkYearInp" style="margin:0;width:130px;padding:7px 10px" placeholder="2026-2027" value="2026-2027">
        <input id="bulkCourseInp" style="margin:0;width:230px;padding:7px 10px" placeholder="नया Class / Course चुनें या लिखें *" list="bbccCourseDl">
        <datalist id="bbccCourseDl">${COURSE_LIST.map((c) => `<option value="${esc(c)}">`).join('')}</datalist>
        <button type="button" class="btn sm" id="btnBulkYearUpdate">🔄 Filtered को अपडेट करें</button>
      </div>
      <div class="card" style="padding:10px 12px;margin-bottom:10px;border-color:rgba(245,197,66,.45);display:flex;gap:8px;flex-wrap:wrap;align-items:center">
        <b style="font-size:.8rem;color:#b45309">📢 Bulk विशेष नोटिस (सभी Filtered छात्रों के Dashboard पर ऊपर दिखेगा):</b>
        <input id="bulkSpecialNoticeInp" style="margin:0;flex:1;min-width:220px;padding:7px 10px" placeholder="यहाँ विशेष नोटिस लिखें (खाली छोड़कर सेव करने पर हट जाएगा)...">
        <button type="button" class="btn sm" id="btnBulkNoticeUpdate">📢 Filtered पर डालें</button>
      </div>` : ''}
      <div id="list" class="${canManage ? 'lib-pb-fab' : ''}">${skel}</div>
    </div>${canManage ? '<button class="btn fab" id="add">＋</button>' : ''}`;
    bindLeftDrawerBtns(v);
    let all = [];
    let lastFiltered = [];
    let inlineEditId = '';
    const populateFilters = () => {
      const ySel = $('#stuYearFilter');
      if (ySel) {
        const curY = ySel.value;
        const years = [...new Set(all.map((s) => String(s.sessionYear || '').trim()).filter(Boolean))].sort();
        ySel.innerHTML = `<option value="">📅 सभी Session Year</option>` + years.map((y) => `<option value="${esc(y)}"${y === curY ? ' selected' : ''}>${esc(y)}</option>`).join('');
      }
      const sel = $('#stuClassFilter');
      if (sel) {
        const cur = sel.value;
        const classes = [...new Set(all.map((s) => String(s.course || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
        sel.innerHTML = `<option value="">📚 सभी Class (${all.length})</option>` + classes.map((c) => `<option value="${esc(c)}"${c === cur ? ' selected' : ''}>${esc(c)}</option>`).join('');
      }
    };
    const draw = () => {
      const q = $('#q').value.trim().toLowerCase();
      const cls = ($('#stuClassFilter') && $('#stuClassFilter').value) || '';
      const yr = ($('#stuYearFilter') && $('#stuYearFilter').value) || '';
      const l = all.filter((s) => {
        if (yr && String(s.sessionYear || '').trim() !== yr) return false;
        if (cls && String(s.course || '').trim() !== cls) return false;
        if (q && ![s.name, s.phone, s.roll, s.course, s.sessionYear, s.fatherName, s.address, s.email].join(' ').toLowerCase().includes(q)) return false;
        return true;
      });
      lastFiltered = l;
      if ($('#btnBulkGrant')) $('#btnBulkGrant').textContent = `🔓 Filtered (${l.length}) को दें`;
      if ($('#btnBulkYearUpdate')) $('#btnBulkYearUpdate').textContent = `🔄 Filtered (${l.length}) अपडेट करें`;
      if (!l.length) {
        $('#list').innerHTML = '<div class="empty"><big>🎓</big>कोई Student नहीं मिला</div>';
        return;
      }
      if (desk) {
        $('#list').innerHTML = `<p class="mut" style="margin:0 0 8px">कुल <b>${l.length}</b> Students — S.N. व Student Name लॉक हैं; <b>⚡</b> से यहीं बॉक्स में Mobile/Email/Year/Due एडिट करें</p>
        <div class="excel-wrap"><table class="excel-tbl">
          <thead><tr>
            <th class="col-sn">S.N.</th><th class="col-name">Student Name</th><th>Photo</th><th>Father's Name</th><th>Mobile</th><th>Account Status</th>
            <th>Email id</th><th>Admission Date</th><th>Addresh</th><th>setion year</th><th>Cours / Class</th><th>ID</th><th>password</th>
            <th>ofline Class Due (Rs)</th><th>बकाया विवरण</th><th>छात्र के लिए विशेष नोटिस (Dashboard पर दिखेगा)</th><th>Actions</th>
          </tr></thead>
          <tbody>${l.map((s, idx) => {
            const ph10 = String(s.phone || '').replace(/\D/g, '').slice(-10);
            const admDt = s.admissionDate || String(s.createdAt || '').slice(0, 10) || '-';
            const pwTxt = s.plainPassword || (ph10.length === 10 ? ph10.slice(-6) : '••••••');
            const smsMsg = encodeURIComponent(`नमस्ते ${s.name || 'Student'} (${s.roll || 'BBCC'}), BBCC Skill Hub की तरफ से सूचना।`);
            const isQ = inlineEditId === s.id;
            const inpS = 'margin:0;padding:4px 6px;font-size:.76rem;border-radius:6px;min-width:95px';
            return `<tr data-s="${esc(s.id)}">
              <td class="col-sn"><b>${idx + 1}</b></td>
              <td class="col-name" title="${esc(s.name)}"><b>${esc(s.name)}</b></td>
              <td onclick="event.stopPropagation()"><div class="excel-stu-pic" data-zoom-pic="${esc(s.id)}" title="${s.photoUrl ? 'बड़ा देखने के लिए क्लिक करें' : 'No Photo'}">${s.photoUrl ? `<img src="${esc(s.photoUrl)}" alt="${esc(s.name)}">` : init(s.name)}</div></td>
              <td>${isQ ? `<input data-qe="fatherName" value="${esc(s.fatherName || '')}" style="${inpS}">` : esc(s.fatherName || '-')}</td>
              <td onclick="${isQ ? 'event.stopPropagation()' : ''}">${isQ ? `<input data-qe="phone" maxlength="10" placeholder="10 अंक" value="${esc(s.phone || '')}" style="${inpS}">` : (esc(s.phone || '-'))}</td>
              <td><span class="tag ${s.status === 'inactive' ? 'off' : 'open'}">${s.status === 'inactive' ? 'Blocked' : 'Active'}</span></td>
              <td onclick="${isQ ? 'event.stopPropagation()' : ''}">${isQ ? `<input data-qe="email" type="email" placeholder="email" value="${esc(s.email || '')}" style="${inpS};min-width:130px">` : esc(s.email || '-')}</td>
              <td>${esc(admDt)}</td>
              <td title="${esc(s.address || '')}" onclick="${isQ ? 'event.stopPropagation()' : ''}">${isQ ? `<input data-qe="address" value="${esc(s.address || '')}" style="${inpS}">` : esc(s.address || '-')}</td>
              <td onclick="${isQ ? 'event.stopPropagation()' : ''}">${isQ ? `<input data-qe="sessionYear" value="${esc(s.sessionYear || '2026-2027')}" style="${inpS}">` : esc(s.sessionYear || '-')}</td>
              <td onclick="${isQ ? 'event.stopPropagation()' : ''}">${isQ ? `<input data-qe="course" value="${esc(s.course || '')}" style="${inpS};min-width:140px">` : esc(s.course || '-')}</td>
              <td><code>${esc(s.roll || '-')}</code></td>
              <td onclick="${isQ ? 'event.stopPropagation()' : ''}">${isQ ? `<input data-qe="password" placeholder="नया पासवर्ड" style="${inpS}">` : `<code>${esc(pwTxt)}</code>`}</td>
              <td onclick="${isQ ? 'event.stopPropagation()' : ''}">${isQ ? `<input data-qe="offlineDueFee" type="number" min="0" value="${Number(s.offlineDueFee) || 0}" style="${inpS};min-width:75px">` : `<b class="tabular-nums" style="color:${((s.feeSummary ? s.feeSummary.effectiveDue : s.offlineDueFee) || 0) > 0 ? '#b91c1c' : '#047857'}">₹${Math.round(Number(s.feeSummary ? s.feeSummary.effectiveDue : s.offlineDueFee) || 0)}</b>${s.feeSummary?.hasRule ? '<small class="mut" style="display:block;font-size:.66rem">Auto</small>' : ''}`}</td>
              <td onclick="${isQ ? 'event.stopPropagation()' : ''}">${isQ ? `<input data-qe="offlineDueNote" value="${esc(s.offlineDueNote || '')}" style="${inpS}">` : esc(s.offlineDueNote || '-')}</td>
              <td title="${esc(s.specialNotice || '')}" onclick="${isQ ? 'event.stopPropagation()' : ''}">${isQ ? `<input data-qe="specialNotice" value="${esc(s.specialNotice || '')}" style="${inpS}">` : esc(s.specialNotice || '-')}</td>
              <td class="act-cell" onclick="event.stopPropagation()">
                ${isQ ? `<button type="button" class="act-btn" style="background:#16a34a;color:#fff" data-row-qsave="${esc(s.id)}">💾 Save</button><button type="button" class="act-btn" data-row-qcancel>✕</button>` : `
                ${ph10.length === 10 ? `<a class="act-btn" href="tel:+91${esc(ph10)}" title="Call">📞</a><a class="act-btn" href="https://wa.me/91${esc(ph10)}?text=${smsMsg}" target="_blank" rel="noopener" title="WhatsApp">💬</a><a class="act-btn" href="sms:+91${esc(ph10)}?body=${smsMsg}" title="SMS">📱</a>` : ''}
                <button type="button" class="act-btn" data-row-pay="${esc(s.id)}" title="Transactions">💳</button>
                ${canManage ? `<button type="button" class="act-btn" data-row-qedit="${esc(s.id)}" title="यहीं बॉक्स में Edit करें">⚡</button><button type="button" class="act-btn" data-row-edit="${esc(s.id)}" title="Full Edit">✏️</button>` : ''}`}
              </td>
            </tr>`;
          }).join('')}</tbody>
        </table></div>`;
        bindRows($('#list'), all, []);
        $('#list').querySelectorAll('[data-row-qedit]').forEach((b) => {
          b.onclick = (e) => { e.stopPropagation(); inlineEditId = b.dataset.rowQedit; draw(); };
        });
        $('#list').querySelectorAll('[data-row-qcancel]').forEach((b) => {
          b.onclick = (e) => { e.stopPropagation(); inlineEditId = ''; draw(); };
        });
        $('#list').querySelectorAll('[data-row-qsave]').forEach((b) => {
          b.onclick = async (e) => {
            e.stopPropagation();
            const tr = b.closest('tr');
            const stu = all.find((x) => x.id === b.dataset.rowQsave);
            if (!tr || !stu) return;
            const body = { name: stu.name, admissionDate: stu.admissionDate || '' };
            tr.querySelectorAll('[data-qe]').forEach((inp) => { body[inp.dataset.qe] = inp.value; });
            b.disabled = true; b.textContent = '⏳...';
            try {
              await api('/students/' + stu.id, { method: 'PUT', body });
              inlineEditId = '';
              toast('Student डिटेल सेव हो गई ✅', 'ok');
              reload();
            } catch (err) { toast(err.message, 'err'); b.disabled = false; b.textContent = '💾 Save'; }
          };
        });
        $('#list').querySelectorAll('[data-zoom-pic]').forEach((el) => {
          el.onclick = (e) => {
            e.stopPropagation();
            const stu = all.find((x) => x.id === el.dataset.zoomPic);
            if (!stu || !stu.photoUrl) return toast('इस छात्र का फोटो अभी अपलोड नहीं है', 'info');
            sheet(`<div style="text-align:center"><h3 style="margin:0 0 10px">📸 ${esc(stu.name)} (${esc(stu.roll || '')})</h3><img src="${esc(stu.photoUrl)}" alt="${esc(stu.name)}" style="max-width:100%;max-height:72dvh;border-radius:16px;border:2px solid var(--gold);object-fit:contain"></div>`);
          };
        });
        $('#list').querySelectorAll('[data-row-edit]').forEach((b) => {
          b.onclick = (e) => {
            e.stopPropagation();
            const stu = all.find((x) => x.id === b.dataset.rowEdit);
            if (!stu) return;
            const ev = sheet(`<h3>✏️ ${esc(stu.name)} को Edit करें</h3><form>${stuFields(stu, { pw: 'opt', status: true, adminMeta: true, optPhone: true })}<button type="submit" class="btn block">Save करें</button></form>`);
            onForm(ev, async (d) => { await api('/students/' + stu.id, { method: 'PUT', body: d }); ev.close(); toast('Save हो गया ✅', 'ok'); reload(); });
          };
        });
        $('#list').querySelectorAll('[data-row-pay]').forEach((b) => {
          b.onclick = async (e) => {
            e.stopPropagation();
            const stu = all.find((x) => x.id === b.dataset.rowPay);
            if (!stu) return;
            const pv = sheet(`<h3>💳 Transactions — ${esc(stu.name)} (${esc(stu.roll)})</h3><div id="stuPayBox">${skel}</div>`);
            try {
              const r = await api('/payments?userId=' + encodeURIComponent(stu.id));
              const list = r.payments || [];
              $('#stuPayBox', pv).innerHTML = list.length ? list.map(payRow).join('') : '<div class="empty"><big>💳</big>इस Student ने अभी कोई पेमेंट नहीं किया है।</div>';
            } catch (er) { $('#stuPayBox', pv).innerHTML = `<div class="empty">${esc(er.message)}</div>`; }
          };
        });
      } else {
        $('#list').innerHTML = `<p class="mut" style="margin:0 0 8px">${l.length} Student</p><div class="">${l.map(stuRow).join('')}</div>`;
        bindRows($('#list'), all, []);
      }
    };
    if ($('#btnExpStuCsv')) {
      $('#btnExpStuCsv').onclick = () => {
        const hdr = ['S.N.', 'Roll No', 'Student Name', "Father's Name", 'Mobile', 'Account Status', 'Email id', 'Admission Date', 'Addresh', 'Cours / Class', 'password', 'ofline Class Due (Rs)', 'Special Notice'];
        const csvCell = (val) => '"' + String(val ?? '').replace(/"/g, '""') + '"';
        const rows = all.map((s, i) => [
          i + 1, s.roll || '', s.name || '', s.fatherName || '', s.phone || '',
          s.status === 'inactive' ? 'Blocked' : 'Active', s.email || '',
          s.admissionDate || String(s.createdAt || '').slice(0, 10), s.address || '', s.course || '',
          s.plainPassword || '', Number(s.offlineDueFee) || 0, s.specialNotice || ''
        ].map(csvCell).join(','));
        const blob = new Blob([[hdr.map(csvCell).join(','), ...rows].join('\n')], { type: 'text/csv;charset=utf-8;' });
        const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `BBCC-Students-${new Date().toISOString().slice(0, 10)}.csv`; a.click();
      };
    }
    try {
      const stuRes = await api('/students');
      all = Array.isArray(stuRes && stuRes.students) ? stuRes.students : [];
      populateFilters();
      draw();
      if (canGrant && $('#bulkLibSel')) {
        Promise.all([api('/library').catch(() => ({ items: [] })), api('/series').catch(() => ({ series: [] }))]).then(([lb, sr]) => {
          const sel = $('#bulkLibSel');
          if (!sel) return;
          const opts = [
            ...(sr.series || []).map((x) => `<option value="series:${esc(x.id)}">🗂️ Series: ${esc(x.title)} (₹${Number(x.price) || 0})</option>`),
            ...(lb.items || []).map((x) => `<option value="library:${esc(x.id)}">📕 PDF/Book: ${esc(x.title)} (₹${Number(x.price) || 0})</option>`)
          ];
          sel.innerHTML = `<option value="">🔓 E-Library / Series चुनें...</option>` + opts.join('');
        });
      }
    } catch (e) {
      $('#list').innerHTML = `<div class="empty"><big>⚠️</big>${esc(e.message || 'Students लोड नहीं हो सके')}<br><button type="button" class="btn sm" id="btnRetryStuLoad" style="margin-top:8px">🔄 Retry</button></div>`;
      if ($('#btnRetryStuLoad')) $('#btnRetryStuLoad').onclick = () => vStudents(v);
    }
    $('#q').oninput = draw;
    if ($('#stuYearFilter')) $('#stuYearFilter').onchange = draw;
    if ($('#stuClassFilter')) $('#stuClassFilter').onchange = draw;
    if ($('#btnShareStuUpd')) {
      $('#btnShareStuUpd').onclick = () => {
        const updUrl = location.origin + '/#/student-update';
        try { navigator.clipboard?.writeText(updUrl); } catch { }
        const msg = encodeURIComponent(`🎓 Bal Bharti Coaching Centre (BBCC)\n\nजिन छात्रों का Mobile, Email, पिता का नाम या पता अभी खाली है, कृपया नीचे दिए लिंक को खोलकर अपनी जानकारी अपडेट करें:\n${updUrl}`);
        sheet(`<h3>🔗 Student Self-Update Link</h3>
        <p class="mut">यह लिंक छात्रों या ग्रुप में शेयर करें — जिसका मोबाइल/ईमेल/पिता/पता खाली होगा, वह यहाँ से खुद अपडेट कर पाएगा और अपडेट होते ही उसका नाम लिस्ट से हट जाएगा:</p>
        <input value="${esc(updUrl)}" readonly onclick="this.select()">
        <div class="two">
          <a class="btn" target="_blank" rel="noopener" href="https://wa.me/?text=${msg}">💬 WhatsApp पर भेजें</a>
          <a class="btn ghost" href="#/student-update">👁️ पेज खोलें</a>
        </div>`);
      };
    }
    if ($('#btnBulkNoticeUpdate')) {
      $('#btnBulkNoticeUpdate').onclick = async () => {
        const specialNotice = ($('#bulkSpecialNoticeInp') && $('#bulkSpecialNoticeInp').value.trim()) || '';
        if (!lastFiltered.length) return toast('कोई फ़िल्टर किया हुआ Student नहीं है', 'err');
        if (!confirm(`क्या सभी ${lastFiltered.length} फ़िल्टर किए गए छात्रों के Dashboard पर यह विशेष नोटिस अपडेट करें?`)) return;
        const b = $('#btnBulkNoticeUpdate'); b.disabled = true;
        try {
          const r = await api('/students/bulk-notice', { method: 'POST', body: { studentIds: lastFiltered.map((x) => x.id), specialNotice } });
          toast(`${r.updated} छात्रों का विशेष नोटिस अपडेट हो गया ✅`, 'ok');
          reload();
        } catch (err) { toast(err.message, 'err'); }
        finally { b.disabled = false; }
      };
    }
    if ($('#btnBulkYearUpdate')) {
      $('#btnBulkYearUpdate').onclick = async () => {
        const sessionYear = ($('#bulkYearInp') && $('#bulkYearInp').value.trim()) || '';
        const course = ($('#bulkCourseInp') && $('#bulkCourseInp').value.trim()) || '';
        if (!sessionYear || !course) return toast('Session Year और Class दोनों भरें/चुनें', 'err');
        if (!lastFiltered.length) return toast('कोई फ़िल्टर किया हुआ Student नहीं है', 'err');
        if (!confirm(`क्या सभी ${lastFiltered.length} फ़िल्टर किए गए छात्रों का Session Year (${sessionYear}) और Class (${course}) अपडेट करें?`)) return;
        const b = $('#btnBulkYearUpdate'); b.disabled = true;
        try {
          const r = await api('/students/bulk-update-batch', { method: 'POST', body: { studentIds: lastFiltered.map((x) => x.id), sessionYear, course } });
          toast(`${r.updated} छात्रों का Batch/Year अपडेट हो गया ✅`, 'ok');
          reload();
        } catch (err) { toast(err.message, 'err'); }
        finally { b.disabled = false; b.textContent = `🔄 Filtered (${lastFiltered.length}) अपडेट करें`; }
      };
    }
    if ($('#btnBulkGrant')) {
      $('#btnBulkGrant').onclick = async () => {
        const val = ($('#bulkLibSel') && $('#bulkLibSel').value) || '';
        if (!val) return toast('पहले E-Library PDF या Series चुनें', 'err');
        if (!lastFiltered.length) return toast('कोई फ़िल्टर किया हुआ Student नहीं है', 'err');
        const [kind, itemId] = val.split(':');
        if (!confirm(`क्या सभी ${lastFiltered.length} फ़िल्टर किए गए छात्रों को यह E-Library / Series Access दें?`)) return;
        const b = $('#btnBulkGrant'); b.disabled = true;
        try {
          const r = await api('/students/bulk-access', { method: 'POST', body: { studentIds: lastFiltered.map((x) => x.id), kind, itemId } });
          toast(`${r.updated} छात्रों को Access मिल गया ✅`, 'ok');
          reload();
        } catch (err) { toast(err.message, 'err'); }
        finally { b.disabled = false; b.textContent = `🔓 Filtered (${lastFiltered.length}) को दें`; }
      };
    }
    const reload = () => api('/students').then((r) => { all = Array.isArray(r && r.students) ? r.students : []; populateFilters(); draw(); });
    window.__reloadStudents = reload;
    window.__reloadActiveView = () => reload().catch(() => { });
    if (canManage) $('#add').onclick = () => {
      const ov = sheet(`<h3>＋ नया Student जोड़ें</h3><form>${stuFields({}, { pw: 'req', status: true, adminMeta: true, optPhone: true })}<button type="submit" class="btn block">Save करें</button></form>`);
      onForm(ov, async (d) => { await api('/students', { method: 'POST', body: d }); ov.close(); toast('Student जुड़ गया ✅', 'ok'); reload(); });
    };
  }
  function studentSheet(s) {
    if (!s) return;
    const adm = hasPerm('students_manage');
    const canGrant = hasPerm('access_grant') || S.user.role === 'teacher';
    const canPayView = hasPerm('payments_view');
    const canContact = S.user.role === 'admin' || S.user.role === 'director' || (S.user.role === 'teacher' && S.user.canViewStudentContacts === true);
    const cleanPhone = canContact ? String(s.phone || '').replace(/\D/g, '').slice(-10) : '';
    const smsTxt = encodeURIComponent(`नमस्ते ${s.name || 'Student'} (${s.roll || 'BBCC'}), BBCC Skill Hub की तरफ से सूचना।`);
    const isBlk = s.status === 'inactive';
    const photoBlock = `<div style="display:flex;align-items:center;gap:12px;margin-bottom:12px;padding:10px;border-radius:14px;background:rgba(255,255,255,.04);border:1px solid var(--line)">
      <div id="stuSheetPic" style="width:74px;height:74px;border-radius:18px;flex:none;overflow:hidden;border:2px solid var(--gold);display:grid;place-items:center;background:linear-gradient(135deg,var(--gold),var(--gold2));color:#1a1200;font-weight:800;font-size:1.7rem;cursor:${s.photoUrl ? 'zoom-in' : 'default'}">${s.photoUrl ? `<img src="${esc(s.photoUrl)}" alt="${esc(s.name)}" style="width:100%;height:100%;object-fit:cover">` : init(s.name)}</div>
      <div style="min-width:0">
        <div style="font-weight:800;font-size:1.05rem">${esc(s.name)}</div>
        <div class="mut" style="font-size:.8rem">${esc(s.roll || 'Student')} • ${esc(s.course || 'BBCC')}</div>
        ${s.photoUrl ? '<small style="color:var(--gold)">🔍 फोटो पर टैप करें बड़ा देखने के लिए</small>' : '<small class="mut">अभी फोटो अपलोड नहीं है</small>'}
      </div>
    </div>`;
    const admDate = s.admissionDate || String(s.createdAt || '').slice(0, 10) || '-';
    const pwDisp = s.plainPassword || (s.phone ? String(s.phone).slice(-6) + ' (Default)' : 'Set');
    const excelRows = [
      ['Student Name', `${s.name || '-'} (${s.roll || '-'})`],
      ["Father's Name", s.fatherName || '-'],
      ['Mobile', canContact ? (s.phone || '-') : '🔒 Hidden (Admin Permission Required)'],
      ['Account Status', isBlk ? 'Blocked (बंद)' : 'Active (चालू)'],
      ['Email id', canContact ? (s.email || '-') : '🔒 Hidden (Admin Permission Required)'],
      ['Admission Date', admDate],
      ['Addresh', s.address || '-'],
      ['setion year', s.sessionYear || '-'],
      ['Cours / Class', s.course || '-'],
      ['ID', s.roll || '-'],
      ...(canContact ? [['password', pwDisp]] : []),
      ['ofline Class Due (Rs)', '₹' + (Number(s.offlineDueFee) || 0)],
      ['बकाया विवरण', s.offlineDueNote || '-'],
      ['छात्र के लिए विशेष नोटिस (Dashboard पर दिखेगा)', s.specialNotice || '-']
    ];
    const excelKvHtml = `<table class="excel-kv"><tbody>${excelRows.map(([k, val]) => `<tr><th>${esc(k)}</th><td>${esc(val)}</td></tr>`).join('')}</tbody></table>`;
    const ov = sheet(`<h3>${esc(s.name)} <span class="tag">${esc(s.roll)}</span> ${isBlk ? '<span class="tag off">बंद / Blocked</span>' : ''}</h3>
    ${photoBlock}
    ${excelKvHtml}
    ${canContact && cleanPhone.length === 10 ? `<div class="help-fab-strip" style="margin:6px 0 10px">
      <a class="help-ic-btn" href="tel:+91${esc(cleanPhone)}"><span>📞</span>Call</a>
      <a class="help-ic-btn" href="https://wa.me/91${esc(cleanPhone)}?text=${smsTxt}" target="_blank" rel="noopener"><span>💬</span>WhatsApp</a>
      <a class="help-ic-btn" href="sms:+91${esc(cleanPhone)}?body=${smsTxt}"><span>📱</span>SMS</a>
    </div>` : ''}
    ${canGrant ? '<button class="btn block" style="margin-bottom:8px" data-acc>🔓 E-Library / Series Access दें</button>' : ''}
    ${canPayView ? '<button class="btn ghost block" style="margin-bottom:8px" data-spay>💳 इस Student के Transactions देखें</button>' : ''}
    ${adm ? '<button class="btn block" style="margin-bottom:8px;background:linear-gradient(135deg,#10b981,#059669);color:#fff" data-rec-pay>💵 Fee Payment दर्ज करें (Cash/Online)</button>' : ''}
    ${adm ? `<div class="two" style="margin-bottom:10px"><button class="btn ghost" data-meta>📢 Notice / Due Fee</button><button class="btn ${isBlk ? 'green' : 'red'}" data-blk>${isBlk ? '✅ Unblock करें' : '🚫 Block करें'}</button></div>
      <div class="two"><button class="btn ghost" data-e>✏️ Edit</button><button class="btn red" data-d>🗑️ Delete</button></div>` : ''}`);
    if (s.photoUrl && $('#stuSheetPic', ov)) {
      $('#stuSheetPic', ov).onclick = () => {
        sheet(`<div style="text-align:center"><h3 style="margin:0 0 10px">📸 ${esc(s.name)} (${esc(s.roll || '')})</h3><img src="${esc(s.photoUrl)}" alt="${esc(s.name)}" style="max-width:100%;max-height:70dvh;border-radius:16px;border:2px solid var(--gold);object-fit:contain"></div>`);
      };
    }
    if (canGrant) $('[data-acc]', ov).onclick = async () => {
      ov.remove();
      await grantAccessSheet(s);
    };
    if (canPayView && $('[data-spay]', ov)) $('[data-spay]', ov).onclick = async () => {
      ov.remove();
      const pv = sheet(`<h3>💳 Transactions — ${esc(s.name)} (${esc(s.roll)})</h3><div id="stuPayBox">${skel}</div>`);
      try {
        const r = await api('/payments?userId=' + encodeURIComponent(s.id));
        const list = r.payments || [];
        $('#stuPayBox', pv).innerHTML = list.length ? list.map(payRow).join('') : '<div class="empty"><big>💳</big>इस Student ने अभी कोई पेमेंट नहीं किया है।</div>';
      } catch (e) { $('#stuPayBox', pv).innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
    };
    if (!adm) return;
    if ($('[data-rec-pay]', ov)) $('[data-rec-pay]', ov).onclick = () => {
      ov.remove();
      openRecordFeePaymentSheet(s, () => refresh());
    };
    $('[data-meta]', ov).onclick = () => {
      ov.remove();
      const mv = sheet(`<h3>📢 नोटिस व 💰 ऑफ़लाइन फीस — ${esc(s.name)}</h3><form>
      <label>📢 छात्र के Dashboard के लिए विशेष नोटिस</label>
      <textarea name="specialNotice" rows="3" maxlength="500" placeholder="जो लिखेंगे वह छात्र के Dashboard पर ऊपर दिखेगा">${esc(s.specialNotice || '')}</textarea>
      ${fld('offlineDueFee', '💰 ऑफ़लाइन कोचिंग बकाया फीस (₹)', String(Number(s.offlineDueFee) || 0), 'number', 'min="0" required')}
      ${fld('offlineDueNote', 'फीस विवरण (जैसे: Oct-Dec Coaching Fee)', s.offlineDueNote || '', 'text', 'maxlength="200"')}
      <button type="submit" class="btn block">💾 Save करें</button></form>`);
      onForm(mv, async (d) => {
        await api(`/students/${s.id}/admin-meta`, { method: 'PUT', body: d });
        mv.close(); toast('नोटिस व बकाया फीस अपडेट हो गई ✅', 'ok'); refresh();
      });
    };
    $('[data-blk]', ov).onclick = async () => {
      const next = isBlk ? 'active' : 'inactive';
      if (!confirm(`${s.name} को ${isBlk ? 'Unblock (चालू)' : 'Block (बंद)'} करें?`)) return;
      try {
        await api(`/students/${s.id}/admin-meta`, { method: 'PUT', body: { status: next } });
        ov.close(); toast(isBlk ? 'Student Unblock हो गया ✅' : 'Student Block हो गया 🚫', 'ok'); refresh();
      } catch (e) { toast(e.message, 'err'); }
    };
    $('[data-d]', ov).onclick = async () => {
      if (!confirm(s.name + ' को हटाएं? यह वापस नहीं आएगा।')) return;
      try { await api('/students/' + s.id, { method: 'DELETE' }); ov.close(); toast('हटा दिया गया', 'ok'); refresh(); } catch (e) { toast(e.message, 'err'); }
    };
    $('[data-e]', ov).onclick = () => {
      ov.remove();
      const ev = sheet(`<h3>✏️ ${esc(s.name)} को Edit करें</h3><form>${stuFields(s, { pw: 'opt', status: true, adminMeta: true, optPhone: true })}<button type="submit" class="btn block">Save करें</button></form>`);
      onForm(ev, async (d) => { await api('/students/' + s.id, { method: 'PUT', body: d }); ev.close(); toast('Save हो गया ✅', 'ok'); refresh(); });
    };
  }
  async function grantAccessSheet(s) {
    const ov = sheet(`<h3>🔓 Access Manager — ${esc(s.name)}</h3><div class="skel"></div>`);
    try {
      const [lib, ser] = await Promise.all([api('/library'), api('/series')]);
      const uLib = new Set(s.unlockedLibrary || []);
      const uSer = new Set(s.unlockedSeries || []);
      const books = (lib.items || []).filter((b) => (Number(b.price) || 0) > 0);
      const series = (ser.series || []).filter((sr) => (Number(sr.price) || 0) > 0);

      ov.firstChild.innerHTML = `<div class="grab"></div>
      <h3>🔓 Access Manager — ${esc(s.name)} (${esc(s.roll)})</h3>
      <p class="mut">जो चुनेंगे वह इस Student के Dashboard पर बिना पेमेंट अनलॉक दिखेगा (₹0 वाली किताबें अपने-आप अनलॉक रहती हैं):</p>
      <form>
        ${series.length ? '<h4>🗂️ Paid E-Book Series</h4>' + series.map((sr) => `<label class="chk-row"><input type="checkbox" name="sr" value="${esc(sr.id)}" ${uSer.has(sr.id) ? 'checked' : ''}><span><b>${esc(sr.title)}</b> (₹${sr.price})</span></label>`).join('') : ''}
        ${books.length ? '<h4>📕 Paid E-Books &amp; PDFs</h4>' + books.map((b) => `<label class="chk-row"><input type="checkbox" name="bk" value="${esc(b.id)}" ${uLib.has(b.id) ? 'checked' : ''}><span><b>${esc(b.title)}</b> (₹${b.price})</span></label>`).join('') : ''}
        ${!series.length && !books.length ? '<div class="empty"><big>📚</big>अभी कोई Paid Book या Series नहीं है।</div>' : '<button type="submit" class="btn block" style="margin-top:10px">💾 Access Save करें</button>'}
      </form>`;

      const f = $('form', ov);
      f.addEventListener('submit', async (e) => {
        e.preventDefault();
        const unlockedSeries = Array.from(f.querySelectorAll('input[name="sr"]:checked')).map((c) => c.value);
        const unlockedLibrary = Array.from(f.querySelectorAll('input[name="bk"]:checked')).map((c) => c.value);
        await api(`/students/${s.id}/access`, { method: 'PUT', body: { unlockedLibrary, unlockedSeries } });
        ov.close();
        toast('Student का Access अपडेट हो गया ✅', 'ok');
        refresh();
      });
    } catch (e) {
      ov.close(); toast(e.message, 'err');
    }
  }
  function refresh() { if (window.__reloadStudents && location.hash === '#/students') window.__reloadStudents(); else go(); }

  // ------------------------------------------------------------ E-Library & E-Book Series (Students CANNOT Upload)
  async function vLibrary(v) {
    const canUpload = S.user.role === 'admin' || S.user.role === 'teacher' || hasPerm('library_manage');
    v = v || $('#view');
    const desk = isDeskAdmin();
    const libSub = canUpload
      ? 'PDF नोट्स, ई-बुक और डेली सीरीज़ अपलोड, एडिट व लॉक/अनलॉक करें'
      : 'अपनी क्लास की E-Books, PDF नोट्स और सीरीज़ पढ़ें व ऐप में ऑफ़लाइन सेव करें';
    v.innerHTML = `<div class="page${desk ? ' dash-desktop' : ''}">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px">
        <h2 style="margin:0">📚 Digital E-Library &amp; Series <span class="live-dot">● Live</span></h2>
        <a class="btn ghost sm" href="#/dash">← Back</a>
      </div>
      <div class="auth-tabs" style="max-width:420px">
        <button type="button" class="on" id="libTabBooks">📕 E-Books &amp; PDFs</button>
        <button type="button" id="libTabSeries">🗂️ E-Book Series</button>
      </div>
      <div class="search"><input id="q" placeholder="🔍 नाम, विषय या लेखक खोजें"></div>
      <div id="list" class="${canUpload ? 'lib-pb-fab' : ''}">${skel}</div>
    </div>${canUpload ? '<button class="btn fab" id="add">＋</button>' : ''}`;
    bindLeftDrawerBtns(v);

    let books = [], seriesList = [], activeTab = 'books';
    const draw = () => {
      const q = $('#q').value.trim().toLowerCase();
      if (activeTab === 'books') {
        const l = books.filter((i) => !q || (i.title + ' ' + i.subject + ' ' + i.byName).toLowerCase().includes(q));
        $('#list').innerHTML = l.length ? `<div class="lib-card-grid">${l.map(libRow).join('')}</div>` : `<div class="empty"><big>📕</big>अभी कोई बुक नहीं है।${canUpload ? '<br>＋ दबाकर नई E-Book / PDF डालें।' : ''}</div>`;
        bindRows($('#list'), [], books, [], []);
      } else {
        const l = seriesList.filter((i) => !q || (i.title + ' ' + i.subject).toLowerCase().includes(q));
        $('#list').innerHTML = l.length ? `<div class="lib-card-grid">${l.map(seriesRow).join('')}</div>` : `<div class="empty"><big>🗂️</big>अभी कोई E-Book Series नहीं है।${canUpload ? '<br>＋ दबाकर नई Series बनाएं।' : ''}</div>`;
        bindRows($('#list'), [], [], [], seriesList);
      }
    };
    const load = async () => {
      const [r1, r2] = await Promise.all([api('/library'), api('/series')]);
      books = r1.items || []; seriesList = r2.series || [];
      draw();
    };
    window.__reloadLib = () => load().catch(() => { });
    window.__reloadActiveView = () => load().catch(() => { });
    $('#libTabBooks').onclick = () => { activeTab = 'books'; $('#libTabBooks').classList.add('on'); $('#libTabSeries').classList.remove('on'); draw(); };
    $('#libTabSeries').onclick = () => { activeTab = 'series'; $('#libTabSeries').classList.add('on'); $('#libTabBooks').classList.remove('on'); draw(); };
    try { await load(); } catch (e) { $('#list').innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
    $('#q').oninput = draw;

    if (canUpload) $('#add').onclick = () => {
      const ov = sheet(`<h3>＋ E-Library में क्या जोड़ना है?</h3>
      <div class="auth-tabs">
        <button type="button" class="on" id="upTypeBook">📕 Single E-Book / PDF</button>
        <button type="button" id="upTypeSeries">🗂️ नई E-Book Series</button>
      </div>
      <div id="upBookWrap">
        <form id="upBookForm">
          ${fld('title', 'बुक / नोट्स का नाम *', '', 'text', 'required maxlength="120"')}
          ${fld('subject', 'विषय (जैसे Maths, Science)', '', 'text', 'maxlength="60"')}
          ${targetCourseComboHtml('')}
          ${fld('price', 'कीमत (₹) — 0 मतलब Free', '0', 'number', 'min="0" required')}
          <label>संक्षिप्त विवरण (Description)</label><textarea name="description" rows="2" maxlength="350"></textarea>
          <label>कवर फोटो (Cover Image - वैकल्पिक)</label><input name="cover" type="file" accept="image/png,image/jpeg,image/webp">
          ${fld('link', 'लिंक (YouTube / Drive)', '', 'url', 'placeholder="https://..."')}
          <div class="divider">और / या PDF Notes फ़ाइल चुनें (दोनों डालने पर Notes + Video विकल्प मिलेंगे)</div>
          <input name="f" type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.doc,.docx,.ppt,.pptx,.xls,.xlsx">
          <p class="mut" style="margin-top:-4px">PDF / फोटो / Word — 7 MB तक</p>
          <button type="submit" class="btn block">📕 Library में डालें</button>
        </form>
      </div>
      <div id="upSeriesWrap" style="display:none">
        <form id="upSeriesForm">
          ${fld('title', 'सीरीज़ का नाम * (जैसे 10th Crash Course Series)', '', 'text', 'required maxlength="120"')}
          ${fld('subject', 'विषय / कैटेगरी', 'Board Special Series', 'text', 'maxlength="60"')}
          ${targetCourseComboHtml('')}
          ${fld('price', 'पूरी सीरीज़ की कीमत (₹) — 0 मतलब Free', '99', 'number', 'min="0" required')}
          <label>सीरीज़ विवरण</label><textarea name="description" rows="2" maxlength="350" placeholder="Day 1, Day 2 आदि डेली नोट्स के बारे में लिखें"></textarea>
          <label>कवर थंबनेल फोटो (वैकल्पिक)</label><input name="cover" type="file" accept="image/png,image/jpeg,image/webp">
          <button type="submit" class="btn block">🗂️ Series बनाएं (फिर Days जोड़ें)</button>
        </form>
      </div>`);

      $('#upTypeBook', ov).onclick = () => { $('#upTypeBook', ov).classList.add('on'); $('#upTypeSeries', ov).classList.remove('on'); $('#upBookWrap', ov).style.display = 'block'; $('#upSeriesWrap', ov).style.display = 'none'; };
      $('#upTypeSeries', ov).onclick = () => { $('#upTypeSeries', ov).classList.add('on'); $('#upTypeBook', ov).classList.remove('on'); $('#upSeriesWrap', ov).style.display = 'block'; $('#upBookWrap', ov).style.display = 'none'; };

      const bf = $('#upBookForm', ov);
      bf.addEventListener('submit', async (e) => {
        e.preventDefault();
        const b = $('button[type=submit]', bf); b.disabled = true;
        try {
          const d = Object.fromEntries(new FormData(bf));
          const body = { title: d.title, subject: d.subject, targetCourse: (d.targetCourse || '').trim(), description: d.description, price: Number(d.price) || 0 };
          const cov = $('input[name="cover"]', bf).files[0];
          if (cov) body.coverData = await readB64(cov);
          const file = $('input[name="f"]', bf).files[0];
          if (file) {
            if (file.size > 7 * 1024 * 1024) throw new Error('फ़ाइल 7 MB से छोटी रखें');
            const b64 = await readB64(file);
            body.file = { name: file.name, mime: file.type || 'application/octet-stream', data: b64.split(',')[1] };
          }
          if ((d.link || '').trim()) body.link = d.link.trim();
          await api('/library', { method: 'POST', body });
          ov.close(); toast('E-Book जुड़ गई ✅', 'ok'); window.__reloadLib();
        } catch (er) { toast(er.message, 'err'); } finally { b.disabled = false; }
      });

      const sf = $('#upSeriesForm', ov);
      sf.addEventListener('submit', async (e) => {
        e.preventDefault();
        const b = $('button[type=submit]', sf); b.disabled = true;
        try {
          const d = Object.fromEntries(new FormData(sf));
          const body = { title: d.title, subject: d.subject, targetCourse: (d.targetCourse || '').trim(), description: d.description, price: Number(d.price) || 0 };
          const cov = $('input[name="cover"]', sf).files[0];
          if (cov) body.coverData = await readB64(cov);
          const res = await api('/series', { method: 'POST', body });
          ov.close(); toast('Series बन गई ✅ अब इसमें Day 1, Day 2 जोड़ें', 'ok');
          await load();
          if (res.series) seriesSheet(Object.assign({}, res.series, { unlocked: true }));
        } catch (er) { toast(er.message, 'err'); } finally { b.disabled = false; }
      });
    };
  }

  function dlPermsHtml(doc = null, label = '⬇️ किसे डाउनलोड (Save) की अनुमति है?') {
    const roles = (doc && Array.isArray(doc.downloadRoles)) ? doc.downloadRoles : ['admin', 'director', 'teacher'];
    const users = (doc && Array.isArray(doc.downloadUsers)) ? doc.downloadUsers.join(', ') : '';
    return `<div style="background:rgba(255,255,255,.04);border:1px solid var(--line);border-radius:12px;padding:10px;margin:8px 0">
      <div style="font-size:.82rem;font-weight:700;color:var(--gold);margin-bottom:6px">${label}</div>
      <div style="display:flex;gap:10px;flex-wrap:wrap;font-size:.8rem;margin-bottom:6px">
        <label style="display:inline-flex;align-items:center;gap:4px"><input type="checkbox" name="dl_admin" checked disabled> Admin</label>
        <label style="display:inline-flex;align-items:center;gap:4px"><input type="checkbox" name="dl_director" ${roles.includes('director') ? 'checked' : ''}> Director</label>
        <label style="display:inline-flex;align-items:center;gap:4px"><input type="checkbox" name="dl_teacher" ${roles.includes('teacher') ? 'checked' : ''}> Teacher</label>
        <label style="display:inline-flex;align-items:center;gap:4px"><input type="checkbox" name="dl_student" ${roles.includes('student') ? 'checked' : ''}> Students (Unlocked)</label>
      </div>
      <input name="downloadUsers" value="${esc(users)}" placeholder="खास Student Roll No / ID (कॉमा से अलग, जैसे: BBCC-101, BBCC-105)" style="margin:0;font-size:.78rem;padding:7px 10px">
    </div>`;
  }
  function collectDlPerms(formEl) {
    const roles = ['admin'];
    if ($('input[name="dl_director"]', formEl)?.checked) roles.push('director');
    if ($('input[name="dl_teacher"]', formEl)?.checked) roles.push('teacher');
    if ($('input[name="dl_student"]', formEl)?.checked) roles.push('student');
    const rawU = ($('input[name="downloadUsers"]', formEl)?.value || '').trim();
    return { downloadRoles: roles, downloadUsers: rawU ? rawU.split(/[,\s]+/).filter(Boolean) : [] };
  }

  function libSheet(it) {
    if (!it) return;
    recordRecentOpen('book', it.id);
    const canDelete = S.user.role === 'admin' || (hasPerm('library_manage') && (S.user.role === 'director' || it.byId === S.user.id)) || (S.user.role === 'teacher' && it.byId === S.user.id);
    const canDl = it.canDownload !== undefined ? Boolean(it.canDownload) : (S.user.role !== 'student');
    const hasBoth = Boolean(it.fileId && it.url);
    const ov = sheet(`<h3>${libIcon(it)} ${esc(it.title)}</h3>
    ${it.coverUrl ? `<img src="${esc(it.coverUrl)}" style="width:100%;max-height:180px;object-fit:contain;border-radius:14px;margin-bottom:10px;background:rgba(0,0,0,.3)" alt="">` : ''}
    ${it.description ? `<p class="mut">${esc(it.description)}</p>` : ''}
    ${kv([['विषय', it.subject], ['कीमत', (Number(it.price) || 0) > 0 ? '₹' + it.price : 'Free'], ['स्थिति', it.unlocked ? '🔓 अनलॉक' : '🔒 लॉक्ड'], ['डाउनलोड', canDl ? '⬇️ अनुमत' : '🔒 View-Only'], ['किसने डाला', it.byName], ['तारीख', fmt(it.createdAt)], ['फ़ाइल', it.fileName]])}
    ${it.unlocked && hasBoth ? `<div class="two" style="margin-bottom:8px">
      <button class="btn block" data-open-notes>📄 Notes देखें</button>
      <button class="btn green block" data-open-video>▶️ Video Play करें</button>
    </div>` : ''}
    ${it.unlocked && canDl ? `<div class="${hasBoth ? 'two' : ''}" style="margin-bottom:8px">
      ${it.fileId ? `<button class="btn ghost block" data-dl-file>⬇️ PDF Download</button>` : ''}
      ${it.url ? `<button class="btn ghost block" data-dl-video>⬇️ Video Download</button>` : ''}
    </div>` : ''}
    <div class="${canDelete ? (hasBoth ? '' : 'two') : ''}">
      ${it.unlocked && !hasBoth
        ? `<button class="btn block" data-o>${it.kind === 'link' ? '▶️ Video Play करें' : '📖 Notes देखें'}</button>`
        : (!it.unlocked ? (() => {
          const pRs = Math.max(0, Math.round(Number(it.price) || 0));
          const uCoins = Math.max(0, Math.round(Number(S.user.bbccCoins) || 0));
          const needCoins = pRs * 10;
          const discRs = Math.min(pRs - 1, Math.floor(uCoins / 10));
          return `<div style="display:flex;flex-direction:column;gap:7px;width:100%">
            ${uCoins >= needCoins && pRs > 0 ? `<button class="btn block" style="background:linear-gradient(135deg,#f5c542,#eab308);color:#1a1200" data-pay-coin>🪙 ${needCoins} BBCC Coins से अनलॉक करें (₹${pRs})</button>` : ''}
            ${uCoins < needCoins && discRs >= 1 ? `<button class="btn block" style="background:linear-gradient(135deg,#38bdf8,#0ea5e9);color:#061325" data-pay-disc>🪙 ${discRs * 10} Coins (₹${discRs} छूट) + ₹${pRs - discRs} Pay करें</button>` : ''}
            <button class="btn ${uCoins >= needCoins ? 'ghost' : ''} block" data-pay>💳 ₹${pRs} पेमेंट कर अनलॉक करें</button>
          </div>`;
        })() : '')}
      ${canDelete ? '<button class="btn ghost block" data-edit-lib>✏️ Edit / Download</button>' : ''}
    </div>
    ${canDelete ? '<button class="btn red block" style="margin-top:8px" data-d>🗑️ हटाएं</button>' : ''}`);

    const openNotesFile = async () => {
      try {
        let r;
        try { r = await api('/files/' + it.fileId + '/link'); }
        catch (err) {
          const off = JSON.parse(localStorage.getItem('bbcc_offline_link_' + it.fileId) || 'null');
          if (off && off.url) r = off;
          else r = { url: '/api/files/' + it.fileId, canDownload: canDl };
        }
        ov.close();
        openInAppDoc({ url: r.url, title: it.title, mime: it.mime || '', kind: 'file', fileName: it.fileName || '', canDownload: r.canDownload });
      } catch (e) { toast(e.message, 'err'); }
    };
    const openVideoLink = () => {
      ov.close();
      openInAppDoc({ url: it.url, title: it.title + ' (Video)', mime: '', kind: 'link', fileName: '', canDownload: canDl });
    };
    const downloadNotesFile = async () => {
      try {
        const r = await api('/files/' + it.fileId + '/link');
        if (!r || !r.url || !r.canDownload) return toast('इस फ़ाइल के लिए Download की अनुमति नहीं है 🔒', 'err');
        const dlUrl = r.url + (r.url.includes('?') ? '&' : '?') + 'download=1';
        const a = document.createElement('a');
        a.href = dlUrl;
        a.download = it.fileName || (it.title || 'notes') + '.pdf';
        a.rel = 'noopener';
        document.body.appendChild(a);
        a.click();
        setTimeout(() => a.remove(), 400);
        toast('Download शुरू हो गया ⬇️', 'ok');
      } catch (e) { toast(e.message, 'err'); }
    };
    const downloadVideoLink = () => {
      if (!it.url) return;
      const isDirectVideo = /\.(mp4|webm|mov|mkv|m4v|avi)(\?|#|$)/i.test(it.url);
      const a = document.createElement('a');
      a.href = it.url;
      if (isDirectVideo) a.download = (it.title || 'video') + '.mp4';
      a.target = '_blank';
      a.rel = 'noopener';
      a.dataset.extBrowser = '1';
      document.body.appendChild(a);
      a.click();
      setTimeout(() => a.remove(), 400);
      toast(isDirectVideo ? 'Video download शुरू हो गया ⬇️' : 'Browser में खुल रहा है — वहाँ से Download करें ⬇️', 'ok');
    };
    if (it.unlocked && $('[data-open-notes]', ov)) $('[data-open-notes]', ov).onclick = openNotesFile;
    if (it.unlocked && $('[data-open-video]', ov)) $('[data-open-video]', ov).onclick = openVideoLink;
    if (it.unlocked && $('[data-dl-file]', ov)) $('[data-dl-file]', ov).onclick = downloadNotesFile;
    if (it.unlocked && $('[data-dl-video]', ov)) $('[data-dl-video]', ov).onclick = downloadVideoLink;
    if (it.unlocked && $('[data-o]', ov)) {
      $('[data-o]', ov).onclick = () => (it.kind === 'link' || (!it.fileId && it.url)) ? openVideoLink() : openNotesFile();
    }
    if (canDelete && $('[data-edit-lib]', ov)) {
      $('[data-edit-lib]', ov).onclick = () => {
        ov.remove();
        const el = sheet(`<h3>✏️ E-Book / PDF Edit करें</h3><form id="editLibForm">
          ${fld('title', 'बुक / नोट्स का नाम *', it.title, 'text', 'required maxlength="120"')}
          ${fld('subject', 'विषय', it.subject || '', 'text', 'maxlength="60"')}
          ${targetCourseComboHtml(it.targetCourse || '')}
          ${fld('price', 'कीमत (₹) — 0 मतलब Free', String(Number(it.price) || 0), 'number', 'min="0" required')}
          <label>संक्षिप्त विवरण</label><textarea name="description" rows="2" maxlength="350">${esc(it.description || '')}</textarea>
          <label>नया कवर फोटो (सिर्फ बदलना हो तो)</label><input name="cover" type="file" accept="image/png,image/jpeg,image/webp">
          ${fld('link', 'Video / YouTube / Drive लिंक (वैकल्पिक — Notes के साथ Play होगा)', it.url || '', 'url', 'placeholder="https://..."')}
          <label>और / या नया PDF Notes फ़ाइल चुनें (सिर्फ बदलना हो तो, 7 MB तक)</label><input name="f" type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.doc,.docx,.ppt,.pptx,.xls,.xlsx">
          ${dlPermsHtml(it)}
          <button type="submit" class="btn block">💾 E-Book Save करें</button>
        </form>`);
        const ef = $('#editLibForm', el);
        ef.addEventListener('submit', async (e) => {
          e.preventDefault();
          const b = $('button[type=submit]', ef); b.disabled = true;
          try {
            const d = Object.fromEntries(new FormData(ef));
            const body = Object.assign({ title: d.title, subject: d.subject, targetCourse: (d.targetCourse || '').trim(), description: d.description, price: Number(d.price) || 0 }, collectDlPerms(ef));
            const cov = $('input[name="cover"]', ef).files[0];
            if (cov) body.coverData = await readB64(cov);
            const file = $('input[name="f"]', ef).files[0];
            if (file) {
              if (file.size > 7 * 1024 * 1024) throw new Error('फ़ाइल 7 MB से छोटी रखें');
              const b64 = await readB64(file);
              body.file = { name: file.name, mime: file.type || 'application/octet-stream', data: b64.split(',')[1] };
            }
            if (d.link !== undefined) body.link = d.link.trim();
            await api('/library/' + it.id, { method: 'PUT', body });
            el.close(); toast('E-Book / PDF अपडेट हो गई ✅', 'ok');
            if (window.__reloadLib) window.__reloadLib(); else go();
          } catch (er) { toast(er.message, 'err'); } finally { b.disabled = false; }
        });
      };
    }
    if (!it.unlocked && $('[data-pay]', ov)) {
      $('[data-pay]', ov).onclick = () => payAndUnlock('library', it, () => { ov.close(); if (window.__reloadLib) window.__reloadLib(); else go(); });
    }
    if (!it.unlocked && $('[data-pay-coin]', ov)) {
      $('[data-pay-coin]', ov).onclick = () => payWithCoins('library', it, () => { ov.close(); if (window.__reloadLib) window.__reloadLib(); else go(); });
    }
    if (!it.unlocked && $('[data-pay-disc]', ov)) {
      $('[data-pay-disc]', ov).onclick = () => payAndUnlock('library', it, () => { ov.close(); if (window.__reloadLib) window.__reloadLib(); else go(); }, { useCoins: true });
    }
    if (canDelete && $('[data-d]', ov)) {
      $('[data-d]', ov).onclick = async () => {
        if (!confirm('इसे Library से हटाएं?')) return;
        try { await api('/library/' + it.id, { method: 'DELETE' }); ov.close(); toast('हटा दिया गया', 'ok'); if (window.__reloadLib) window.__reloadLib(); else go(); } catch (e) { toast(e.message, 'err'); }
      };
    }
  }

  function seriesSheet(sr) {
    if (!sr) return;
    recordRecentOpen('series', sr.id);
    const canEdit = S.user.role === 'admin' || S.user.role === 'teacher' || hasPerm('library_manage');
    const canDelSeries = S.user.role === 'admin' || (hasPerm('library_manage') && (S.user.role === 'director' || sr.byId === S.user.id)) || (S.user.role === 'teacher' && sr.byId === S.user.id);
    const days = Array.isArray(sr.days) ? sr.days : [];
    const ov = sheet(`<h3>🗂️ ${esc(sr.title)}</h3>
    ${sr.coverUrl ? `<img src="${esc(sr.coverUrl)}" style="width:100%;max-height:170px;object-fit:contain;border-radius:14px;margin-bottom:10px;background:rgba(0,0,0,.3)" alt="">` : ''}
    ${sr.description ? `<p class="mut">${esc(sr.description)}</p>` : ''}
    ${kv([['विषय', sr.subject], ['कुल Days', String(days.length)], ['कीमत', (Number(sr.price) || 0) > 0 ? '₹' + sr.price : 'Free'], ['स्थिति', sr.unlocked ? '🔓 अनलॉक' : '🔒 लॉक्ड']])}
    ${!sr.unlocked ? (() => {
      const pRs = Math.max(0, Math.round(Number(sr.price) || 0));
      const uCoins = Math.max(0, Math.round(Number(S.user.bbccCoins) || 0));
      const needCoins = pRs * 10;
      const discRs = Math.min(pRs - 1, Math.floor(uCoins / 10));
      return `<div style="display:flex;flex-direction:column;gap:7px;margin-bottom:12px">
        ${uCoins >= needCoins && pRs > 0 ? `<button class="btn block" style="background:linear-gradient(135deg,#f5c542,#eab308);color:#1a1200" data-pay-sr-coin>🪙 ${needCoins} BBCC Coins से पूरी Series अनलॉक करें</button>` : ''}
        ${uCoins < needCoins && discRs >= 1 ? `<button class="btn block" style="background:linear-gradient(135deg,#38bdf8,#0ea5e9);color:#061325" data-pay-sr-disc>🪙 ${discRs * 10} Coins (₹${discRs} छूट) + ₹${pRs - discRs} Pay करें</button>` : ''}
        <button class="btn ${uCoins >= needCoins ? 'ghost' : ''} block" data-pay-sr>💳 ₹${pRs} देकर पूरी Series अनलॉक करें</button>
      </div>`;
    })() : ''}
    ${canDelSeries ? '<button class="btn ghost block" style="margin-bottom:12px" data-edit-sr>✏️ Series Edit व Download Setting</button>' : ''}
    <h4>📂 Series File Explorer (${days.length} फ़ाइलें / Days)</h4>
    <div class="file-explorer-head"><span>📁 / ${esc(sr.title)}</span><span>${days.length} Items</span></div>
    <div id="srDaysList" class="${days.length ? 'sr-file-grid' : ''}">${days.length ? days.map((d) => {
      const fIcon = d.kind === 'link' ? ic('link') : (d.mime === 'application/pdf' || /\.pdf$/i.test(d.fileName || '') ? ic('fileText') : (/^image/.test(d.mime || '') ? ic('book') : ic('fileText')));
      const ext = d.kind === 'link' ? 'LINK' : ((d.fileName && d.fileName.includes('.')) ? d.fileName.split('.').pop().slice(0, 5).toUpperCase() : 'PDF');
      const dayLocked = Boolean(d.locked);
      const isPayOrLockedDay = !sr.unlocked || dayLocked;
      const canOpenDay = sr.unlocked && (canDelSeries || canEdit || !dayLocked);
      return `
      <div class="sr-file-tile ${isPayOrLockedDay ? 'day-fire-lock' : ''}" ${canOpenDay ? `data-open-day="${esc(d.id)}"` : ''} title="${esc(d.title)}">
        <div class="sr-file-ic">${isPayOrLockedDay ? ic('lock') : fIcon}</div>
        <div class="sr-file-name">${esc(d.title)}</div>
        <div class="sr-file-meta">Day ${esc(d.dayNo || 1)} • ${esc(ext)}${dayLocked ? ' • 🔒' : ''}</div>
        ${canDelSeries ? `<div class="sr-file-acts" onclick="event.stopPropagation()">
          <button type="button" data-lock-day="${esc(d.id)}" title="${dayLocked ? 'Unlock करें' : 'Lock करें'}">${dayLocked ? '🔓' : '🔒'}</button>
          <button type="button" data-edit-day="${esc(d.id)}" title="Edit">✏️</button>
          <button type="button" class="del" data-del-day="${esc(d.id)}" title="Delete">🗑️</button>
        </div>` : ''}
      </div>`;
    }).join('') : '<div class="empty"><big>📂</big>इस फोल्डर में अभी कोई फ़ाइल / Day नहीं जुड़ा है।</div>'}
    </div>
    ${canEdit ? `<div class="divider">नया Day / Note जोड़ें</div>
      <form id="addDayForm">
        <div class="two">${fld('dayNo', 'Day Number', String(days.length + 1), 'number', 'min="1" required')}${fld('date', 'तारीख', new Date().toISOString().slice(0, 10), 'date')}</div>
        ${fld('title', 'Day का टॉपिक / नाम *', '', 'text', 'required maxlength="120"')}
        ${fld('link', 'लिंक (वैकल्पिक)', '', 'url', 'placeholder="https://..."')}
        <label>या PDF / फ़ाइल चुनें (7 MB तक)</label><input name="f" type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.doc,.docx">
        <label style="display:flex;align-items:center;gap:6px;font-size:.82rem;margin:6px 0"><input type="checkbox" name="locked" value="1"> 🔒 इस Day को अभी Lock रखें</label>
        ${dlPermsHtml(sr, '⬇️ इस Day के Download नियम (वैकल्पिक)')}
        <button type="submit" class="btn block">＋ Day जोड़ें</button>
      </form>` : ''}
    ${canDelSeries ? '<button class="btn red block" style="margin-top:12px" data-del-sr>🗑️ पूरी Series हटाएं</button>' : ''}`);

    if (!sr.unlocked && $('[data-pay-sr]', ov)) {
      $('[data-pay-sr]', ov).onclick = () => payAndUnlock('series', sr, () => { ov.close(); if (window.__reloadLib) window.__reloadLib(); else go(); });
    }
    if (!sr.unlocked && $('[data-pay-sr-coin]', ov)) {
      $('[data-pay-sr-coin]', ov).onclick = () => payWithCoins('series', sr, () => { ov.close(); if (window.__reloadLib) window.__reloadLib(); else go(); });
    }
    if (!sr.unlocked && $('[data-pay-sr-disc]', ov)) {
      $('[data-pay-sr-disc]', ov).onclick = () => payAndUnlock('series', sr, () => { ov.close(); if (window.__reloadLib) window.__reloadLib(); else go(); }, { useCoins: true });
    }
    if (canDelSeries && $('[data-edit-sr]', ov)) {
      $('[data-edit-sr]', ov).onclick = () => {
        ov.remove();
        const es = sheet(`<h3>✏️ Series Edit करें</h3><form>
        ${fld('title', 'सीरीज़ का नाम *', sr.title, 'text', 'required maxlength="120"')}
        ${fld('subject', 'विषय / कैटेगरी', sr.subject || '', 'text', 'maxlength="60"')}
        ${targetCourseComboHtml(sr.targetCourse || '')}
        ${fld('price', 'कीमत (₹) — 0 मतलब Free', String(Number(sr.price) || 0), 'number', 'min="0" required')}
        <label>विवरण</label><textarea name="description" rows="2" maxlength="350">${esc(sr.description || '')}</textarea>
        <label>नया कवर फोटो (सिर्फ बदलना हो तो)</label><input name="cover" type="file" accept="image/*">
        ${dlPermsHtml(sr, '⬇️ पूरी Series के लिए Download अनुमति')}
        <button type="submit" class="btn block">💾 Series Save करें</button></form>`);
        const ef = $('form', es);
        ef.addEventListener('submit', async (e) => {
          e.preventDefault();
          const b = $('button[type=submit]', ef); b.disabled = true;
          try {
            const d = Object.fromEntries(new FormData(ef));
            const body = Object.assign({ title: d.title, subject: d.subject, targetCourse: (d.targetCourse || '').trim(), description: d.description, price: Number(d.price) || 0 }, collectDlPerms(ef));
            const cov = $('input[name="cover"]', ef).files[0];
            if (cov) body.coverData = await readB64(cov);
            await api('/series/' + sr.id, { method: 'PUT', body });
            es.close(); toast('Series अपडेट हो गई ✅', 'ok');
            if (window.__reloadLib) window.__reloadLib(); else go();
          } catch (er) { toast(er.message, 'err'); } finally { b.disabled = false; }
        });
      };
    }
    ov.querySelectorAll('[data-lock-day]').forEach((b) => {
      b.onclick = async () => {
        const d = days.find((x) => x.id === b.dataset.lockDay);
        if (!d) return;
        const nextLock = !d.locked;
        try {
          await api(`/series/${sr.id}/days/${d.id}`, { method: 'PUT', body: { locked: nextLock } });
          d.locked = nextLock;
          ov.close();
          toast(nextLock ? `Day ${d.dayNo} लॉक हो गया 🔒` : `Day ${d.dayNo} अनलॉक हो गया 🔓`, 'ok');
          if (window.__reloadLib) await window.__reloadLib();
          seriesSheet(Object.assign({}, sr, { days }));
        } catch (er) { toast(er.message, 'err'); }
      };
    });
    ov.querySelectorAll('[data-edit-day]').forEach((b) => {
      b.onclick = () => {
        const d = days.find((x) => x.id === b.dataset.editDay);
        if (!d) return;
        ov.remove();
        const ed = sheet(`<h3>✏️ Day ${esc(d.dayNo)} Edit करें</h3><form>
        <div class="two">${fld('dayNo', 'Day Number', String(d.dayNo || 1), 'number', 'min="1" required')}${fld('date', 'तारीख', d.date || '', 'date')}</div>
        ${fld('title', 'Day का टॉपिक / नाम *', d.title, 'text', 'required maxlength="120"')}
        ${fld('link', 'नया लिंक (सिर्फ बदलना हो तो)', d.kind === 'link' ? d.url : '', 'url', 'placeholder="https://..."')}
        <label>या नया PDF / फ़ाइल चुनें (सिर्फ बदलना हो तो)</label><input name="f" type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.doc,.docx">
        <label style="display:flex;align-items:center;gap:6px;font-size:.82rem;margin:6px 0"><input type="checkbox" name="locked" ${d.locked ? 'checked' : ''}> 🔒 यह Day छात्रों के लिए Lock रखें</label>
        ${dlPermsHtml(Array.isArray(d.downloadRoles) ? d : sr, '⬇️ इस Day के Download नियम')}
        <button type="submit" class="btn block">💾 Day Save करें</button></form>`);
        const ef = $('form', ed);
        ef.addEventListener('submit', async (e) => {
          e.preventDefault();
          const btn = $('button[type=submit]', ef); btn.disabled = true;
          try {
            const fd = Object.fromEntries(new FormData(ef));
            const body = Object.assign({ dayNo: Number(fd.dayNo) || 1, title: fd.title, date: fd.date, locked: $('input[name="locked"]', ef).checked }, collectDlPerms(ef));
            const file = $('input[name="f"]', ef).files[0];
            if (file) {
              if (file.size > 7 * 1024 * 1024) throw new Error('फ़ाइल 7 MB से छोटी रखें');
              const b64 = await readB64(file);
              body.file = { name: file.name, mime: file.type || 'application/octet-stream', data: b64.split(',')[1] };
            } else if (fd.link) body.link = fd.link;
            await api(`/series/${sr.id}/days/${d.id}`, { method: 'PUT', body });
            ed.close(); toast('Day अपडेट हो गया ✅', 'ok');
            if (window.__reloadLib) window.__reloadLib(); else go();
          } catch (er) { toast(er.message, 'err'); } finally { btn.disabled = false; }
        });
      };
    });
    ov.querySelectorAll('[data-open-day]').forEach((b) => {
      b.onclick = async () => {
        const d = days.find((x) => x.id === b.dataset.openDay);
        if (!d) return;
        try {
          let r;
          if (d.kind === 'link') r = { url: d.url, canDownload: d.canDownload };
          else {
            try { r = await api('/files/' + d.fileId + '/link'); }
            catch (err) {
              const off = JSON.parse(localStorage.getItem('bbcc_offline_link_' + d.fileId) || 'null');
              if (off && off.url) r = off;
              else r = { url: '/api/files/' + d.fileId, canDownload: d.canDownload };
            }
          }
          ov.close();
          openInAppDoc({ url: r.url, title: `Day ${d.dayNo || 1}: ${d.title}`, mime: d.mime || '', kind: d.kind, fileName: d.fileName || '', canDownload: r.canDownload });
        } catch (e) { toast(e.message, 'err'); }
      };
    });
    ov.querySelectorAll('[data-del-day]').forEach((b) => {
      b.onclick = async () => {
        if (!confirm('यह Day हटाएं?')) return;
        try {
          await api(`/series/${sr.id}/days/${b.dataset.delDay}`, { method: 'DELETE' });
          ov.close(); toast('Day हटा दिया गया', 'ok');
          if (window.__reloadLib) window.__reloadLib(); else go();
        } catch (e) { toast(e.message, 'err'); }
      };
    });
    if (canEdit && $('#addDayForm', ov)) {
      const df = $('#addDayForm', ov);
      df.addEventListener('submit', async (e) => {
        e.preventDefault();
        const btn = $('button[type=submit]', df); btn.disabled = true;
        try {
          const d = Object.fromEntries(new FormData(df));
          const body = Object.assign({ dayNo: Number(d.dayNo) || 1, title: d.title, date: d.date, locked: $('input[name="locked"]', df).checked }, collectDlPerms(df));
          const file = $('input[name="f"]', df).files[0];
          if (file) {
            if (file.size > 7 * 1024 * 1024) throw new Error('फ़ाइल 7 MB से छोटी रखें');
            const b64 = await readB64(file);
            body.file = { name: file.name, mime: file.type || 'application/octet-stream', data: b64.split(',')[1] };
          }
          if ((d.link || '').trim()) body.link = d.link.trim();
          await api(`/series/${sr.id}/days`, { method: 'POST', body });
          ov.close(); toast('Day जुड़ गया ✅', 'ok');
          if (window.__reloadLib) window.__reloadLib(); else go();
        } catch (er) { toast(er.message, 'err'); } finally { btn.disabled = false; }
      });
    }
    if (canDelSeries && $('[data-del-sr]', ov)) {
      $('[data-del-sr]', ov).onclick = async () => {
        if (!confirm('पूरी Series हटाएं?')) return;
        try {
          await api('/series/' + sr.id, { method: 'DELETE' });
          ov.close(); toast('Series हटा दी गई', 'ok');
          if (window.__reloadLib) window.__reloadLib(); else go();
        } catch (e) { toast(e.message, 'err'); }
      };
    }
  }

  // ------------------------------------------------------------ Unified System Menu & Top-Level Views
  async function vPush(v) {
    v = v || $('#view');
    const canSend = S.user.role === 'admin' || S.user.role === 'teacher' || hasPerm('push_send');
    if (!canSend && !['admin', 'director', 'teacher'].includes(S.user.role)) {
      v.innerHTML = `<div class="page"><div class="empty"><big>🔒</big>इस अनुभाग की अनुमति नहीं है।</div></div>`;
      return;
    }
    const desk = isDeskAdmin();
    let pTab = canSend ? 'push' : 'wishes';
    v.innerHTML = `<div class="page${desk ? ' dash-desktop' : ''}">
      ${staffTopbarHtml('🔔 Notifications &amp; 🎉 Festival Wishes', 'All/Single Student, Teacher, Director Push Notification और Festival Poster Wishes', '<a href="#/dash" class="btn ghost sm">← Dashboard</a>')}
      <div class="menu-subtabs">
        ${canSend ? `<button type="button" class="menu-tab${pTab === 'push' ? ' on' : ''}" data-pt="push">🔔 Push Notification</button>` : ''}
        <button type="button" class="menu-tab${pTab === 'wishes' ? ' on' : ''}" data-pt="wishes">🎉 Festival Wish</button>
      </div>
      <div id="pushViewBody">${skel}</div>
    </div>`;
    bindLeftDrawerBtns(v);
    const body = $('#pushViewBody', v);
    const paint = () => {
      if (pTab === 'push' && canSend) return renderPushNotificationSection(body);
      return renderWishesSection(body);
    };
    v.querySelectorAll('[data-pt]').forEach((b) => {
      b.onclick = () => {
        pTab = b.dataset.pt;
        v.querySelectorAll('[data-pt]').forEach((x) => x.classList.toggle('on', x.dataset.pt === pTab));
        paint();
      };
    });
    paint();
  }

  async function vSetting(v) {
    v = v || $('#view');
    if (!hasPerm('settings_site')) {
      v.innerHTML = `<div class="page"><div class="empty"><big>🔒</big>Setting की अनुमति नहीं है।</div></div>`;
      return;
    }
    const desk = isDeskAdmin();
    v.innerHTML = `<div class="page${desk ? ' dash-desktop' : ''}">
      ${staffTopbarHtml('⚙️ System Settings', 'BHARTI Memory, Website, Slider और Index Showcase सेटिंग्स', '<a href="#/dash" class="btn ghost sm">← Dashboard</a>')}
      <div id="settingViewBody">${skel}</div>
    </div>`;
    bindLeftDrawerBtns(v);
    return renderSettingSection($('#settingViewBody', v));
  }

  async function vStaffRole(v, targetRole) {
    v = v || $('#view');
    const isDir = targetRole === 'director';
    if (isDir && S.user.role !== 'admin') {
      v.innerHTML = `<div class="page"><div class="empty"><big>🔒</big>सिर्फ Admin ही Director मैनेज कर सकते हैं।</div></div>`;
      return;
    }
    if (!isDir && !hasPerm('teachers_manage')) {
      v.innerHTML = `<div class="page"><div class="empty"><big>🔒</big>Teacher Setting की अनुमति नहीं है।</div></div>`;
      return;
    }
    const desk = isDeskAdmin();
    v.innerHTML = `<div class="page${desk ? ' dash-desktop' : ''}">
      ${staffTopbarHtml(isDir ? '👔 Director Setting' : '👨‍🏫 Teacher Setting', isDir ? 'Director जोड़ें व उनके अधिकार चुनें' : 'Teacher जोड़ें, Contact Visibility व Push Notification अनुमति सेट करें', '<a href="#/dash" class="btn ghost sm">← Dashboard</a>')}
      <div id="staffRoleBody">${skel}</div>
    </div>`;
    bindLeftDrawerBtns(v);
    return renderStaffSection($('#staffRoleBody', v), targetRole);
  }

  async function renderPublicResultChecker(inShell = false, vEl = null) {
    clearInterval(sliderTimer);
    const root = inShell ? (vEl || $('#view')) : app;
    if (!inShell) document.body.classList.add('site-mode');
    const defQ = (S.user && S.user.role === 'student') ? (S.user.roll || S.user.phone || S.user.name || '') : '';
    root.innerHTML = `<div class="${inShell ? 'page' : 'site-wrap'}" style="${inShell ? '' : 'max-width:780px;margin:20px auto;padding:12px'}">
      <div class="card" style="border-color:rgba(245,197,66,.45)">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:10px">
          <div>
            <h2 style="margin:0;color:var(--gold)">🏆 BBCC Test Result &amp; Mistake Report</h2>
            <div class="mut" style="font-size:.8rem">अपना <b>Roll Number</b>, <b>Mobile Number</b> या <b>Name</b> डालकर Objective/Written अंक व सुधार नोट देखें</div>
          </div>
          ${inShell ? '<a href="#/dash" class="btn ghost sm">← Dashboard</a>' : '<a href="#/" class="btn ghost sm">← Home</a>'}
        </div>
        <form id="resCheckForm" style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px">
          <input id="resCheckQ" type="text" value="${esc(defQ)}" placeholder="Roll No (जैसे BBCC-0028), Mobile (10 अंक) या Name..." style="margin:0;flex:1;min-width:210px" required>
          <button type="submit" class="btn" id="btnResSearch">🔍 Result देखें</button>
        </form>
        <div id="resCheckOut">${defQ ? '<div class="skel"></div>' : '<div class="empty"><big>🏆</big>ऊपर अपना Roll Number, Mobile Number या नाम लिखकर <b>Result देखें</b> दबाएँ।</div>'}</div>
      </div>
    </div>`;

    const runSearch = async () => {
      const q = ($('#resCheckQ', root).value || '').trim();
      const out = $('#resCheckOut', root);
      if (q.length < 2) return toast('कम से कम 2 अक्षर लिखें', 'err');
      out.innerHTML = skel;
      try {
        const r = await api('/public/offline-results?q=' + encodeURIComponent(q));
        const list = r.results || [];
        if (!list.length) {
          out.innerHTML = `<div class="empty"><big>🔎</big><b>"${esc(q)}"</b> से कोई Active Student नहीं मिला।</div>`;
          return;
        }
        out.innerHTML = list.map((stu) => `
          <div class="card" style="margin-bottom:12px;border-color:rgba(56,189,248,.4)">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px">
              <div>
                <b style="font-size:1rem">${esc(stu.name)}</b> ${stu.roll ? `<span class="tag open">${esc(stu.roll)}</span>` : ''}
                <div class="mut" style="font-size:.78rem">${stu.fatherName ? 'पिता: ' + esc(stu.fatherName) + ' • ' : ''}${esc(stu.course || '-')} ${stu.sessionYear ? '• ' + esc(stu.sessionYear) : ''}${stu.phoneMasked ? ' • 📱 ' + esc(stu.phoneMasked) : ''}</div>
              </div>
            </div>
            ${stu.tests.length ? stu.tests.map((t) => {
              const subj = t.subSubject ? `${t.subject} (${t.subSubject})` : t.subject;
              const unitTxt = t.unitNo ? `${t.unitType} ${t.unitNo}` : t.unitType;
              return `<div style="border:1px solid rgba(148,163,184,.3);border-radius:12px;padding:10px 12px;margin-top:8px;background:rgba(15,23,42,.04)">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
                  <b>📖 ${esc(subj)} ${unitTxt ? `<small class="mut">(${esc(unitTxt)})</small>` : ''}</b>
                  <span class="tag open tabular-nums">🏆 ${t.gotTotal} / ${t.grandTotal} (${t.pct}%)</span>
                </div>
                <div class="mut" style="font-size:.76rem;margin:4px 0 6px">📅 Exam Date: ${esc(t.examDate)} • Auto-Delete: ${esc(t.autoDeleteDate || '-')}</div>
                <div style="display:flex;gap:10px;flex-wrap:wrap;font-size:.84rem;font-weight:700">
                  <span>✅ Objective: ${t.objMarks !== '' ? esc(t.objMarks) : '-'} / ${esc(t.objTotal)}</span>
                  <span>✍️ Written: ${t.subMarks !== '' ? esc(t.subMarks) : '-'} / ${esc(t.subTotal)}</span>
                </div>
                ${t.mistakeNote ? `<div style="margin-top:8px;padding:8px 10px;border-radius:9px;background:rgba(245,158,11,.14);border:1px solid rgba(245,158,11,.4);font-size:.82rem"><b>📌 क्या गलती हुई / सुधार नोट:</b><div style="margin-top:3px;white-space:pre-wrap">${esc(t.mistakeNote)}</div></div>` : ''}
              </div>`;
            }).join('') : '<div class="mut" style="font-size:.82rem">अभी इस छात्र का कोई Test Result दर्ज नहीं है।</div>'}
          </div>
        `).join('');
      } catch (e) {
        out.innerHTML = `<div class="empty">${esc(e.message)}</div>`;
      }
    };

    $('#resCheckForm', root).onsubmit = (e) => { e.preventDefault(); runSearch(); };
    if (defQ) runSearch();
  }

  async function vMarks(v) {
    v = v || $('#view');
    const desk = isDeskAdmin();
    const canPush = !(S.user && S.user.role === 'teacher' && S.user.canSendPush === false);
    const todayIst = getIstTodayStr();
    const defAutoDel = new Date(Date.now() + 30 * 86400000 + 5.5 * 3600000).toISOString().slice(0, 10);

    v.innerHTML = `<div class="page${desk ? ' dash-desktop' : ''}">
      ${staffTopbarHtml('📝 Test Marks & Mistake Sheet', 'Active छात्रों के Objective/Written अंक, 2000-word गलती नोट, Auto-Delete Date व WhatsApp/Mail/Push Send', '<div style="display:flex;gap:6px;flex-wrap:wrap"><a href="#/result" class="btn sm" style="background:linear-gradient(135deg,#f59e0b,#d97706);color:#1a1200">🏆 Result Check</a><button type="button" class="btn sm" id="mkTopDlPdf" style="background:linear-gradient(135deg,#0ea5e9,#2563eb);color:#fff">📥 Result PDF Download</button><button type="button" class="btn sm" id="mkTopBoardSend" style="background:linear-gradient(135deg,#8b5cf6,#6d28d9);color:#fff">📤 Board Member Send</button></div>')}
      <div id="marksBody">${skel}</div>
    </div>`;
    bindLeftDrawerBtns(v);

    const body = $('#marksBody', v);
    let allStudents = [], savedSheets = [], activeSheetId = '';
    const draftEntries = new Map();

    const countWords = (txt) => {
      const t = String(txt || '').trim();
      return t ? t.split(/\s+/).length : 0;
    };

    const loadAll = async () => {
      const [stRes, mkRes] = await Promise.all([
        api('/students'),
        api('/offline-marks').catch(() => ({ sheets: [] }))
      ]);
      allStudents = (stRes.students || []).filter((s) => s.status !== 'inactive');
      savedSheets = mkRes.sheets || [];
    };

    const paint = () => {
      const classes = [...new Set(allStudents.map((s) => String(s.course || '').trim()).filter(Boolean))].sort();
      const sessions = [...new Set(allStudents.map((s) => String(s.sessionYear || '').trim()).filter(Boolean))].sort();
      const defClass = classes.find((c) => /10th|matric/i.test(c)) || classes[0] || '';
      const defSess = sessions[0] || '';

      body.innerHTML = `
      <div class="card" style="border-color:rgba(56,189,248,.4);margin-bottom:12px">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px">
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;flex:1">
            <select id="mkSavedSel" style="margin:0;flex:1;min-width:220px">
              <option value="">＋ नया Test Marks Sheet बनाएँ</option>
              ${savedSheets.map((sh) => `<option value="${esc(sh.id)}">${esc(sh.course)} • ${esc(sh.subject)}${sh.subSubject ? ' (' + esc(sh.subSubject) + ')' : ''} • ${esc(sh.unitType)} ${esc(sh.unitNo || '')} • ${esc(sh.examDate)} (Auto-Del: ${esc(sh.autoDeleteDate)})</option>`).join('')}
            </select>
            <button type="button" class="btn red sm" id="mkDelSheetBtn" style="display:none">🗑️ यह पुराना टेस्ट Delete कर नया बनाएँ</button>
          </div>
        </div>

        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:8px">
          <div>
            <label>🎓 Class / Course *</label>
            <select id="mkCourse" style="margin:0">
              ${classes.map((c) => `<option value="${esc(c)}" ${c === defClass ? 'selected' : ''}>${esc(c)}</option>`).join('') || '<option value="BSEB Class 10th (Matric)">BSEB Class 10th (Matric)</option>'}
            </select>
          </div>
          <div>
            <label>📅 Session Year</label>
            <select id="mkSession" style="margin:0">
              <option value="">All Sessions</option>
              ${sessions.map((y) => `<option value="${esc(y)}" ${y === defSess ? 'selected' : ''}>${esc(y)}</option>`).join('')}
            </select>
          </div>
          <div>
            <label>📖 Subject *</label>
            <input id="mkSubject" list="mkSubjDl" value="सामाजिक विज्ञान (SOCIAL SCIENCE)" placeholder="Subject चुनें या लिखें" style="margin:0">
            <datalist id="mkSubjDl">
              <option value="सामाजिक विज्ञान (SOCIAL SCIENCE)"><option value="गणित (MATHEMATICS)"><option value="विज्ञान (SCIENCE)"><option value="हिंदी (HINDI)"><option value="मैथिली (MAITHILI)"><option value="अंग्रेज़ी (ENGLISH)">
            </datalist>
          </div>
          <div>
            <label>📚 Sub-Subject (Optional)</label>
            <input id="mkSubSubject" list="mkSubSubjDl" placeholder="भूगोल, इतिहास, अर्थशास्त्र, राजनीति..." style="margin:0">
            <datalist id="mkSubSubjDl">
              <option value="भूगोल (GEOGRAPHY)"><option value="इतिहास (HISTORY)"><option value="अर्थशास्त्र (ECONOMICS)"><option value="राजनीति विज्ञान (POLITICAL SCIENCE)"><option value="आपदा प्रबंधन (DISASTER MANAGEMENT)"><option value="भौतिकी (PHYSICS)"><option value="रसायन शास्त्र (CHEMISTRY)"><option value="जीव विज्ञान (BIOLOGY)"><option value="हिंदी व्याकरण (GRAMMAR)">
            </datalist>
          </div>
          <div>
            <label>🧩 Chapter / Unit</label>
            <div style="display:flex;gap:6px">
              <select id="mkUnitType" style="margin:0;width:105px"><option value="CHAPTER">CHAPTER</option><option value="UNIT">UNIT</option></select>
              <input id="mkUnitNo" type="text" placeholder="1, 2, 3..." style="margin:0;flex:1">
            </div>
          </div>
          <div>
            <label>📅 Exam Date</label>
            <input id="mkExamDate" type="date" value="${esc(todayIst)}" style="margin:0">
          </div>
          <div>
            <label style="color:#f87171">⏳ Auto-Delete Date (कब हटे?)</label>
            <input id="mkAutoDelDate" type="date" value="${esc(defAutoDel)}" style="margin:0">
          </div>
          <div>
            <label>✅ Objective Total Marks</label>
            <input id="mkObjTotal" type="number" min="0" value="50" style="margin:0">
          </div>
          <div>
            <label>✍️ Written / Sub Total Marks</label>
            <input id="mkSubTotal" type="number" min="0" value="50" style="margin:0">
          </div>
        </div>
      </div>

      <div id="mkStuListWrap"></div>

      <div class="card" style="margin-top:12px;border-color:rgba(16,185,129,.45);display:flex;flex-direction:column;gap:10px">
        <div style="display:flex;gap:12px;flex-wrap:wrap;align-items:center;font-size:.84rem">
          <b>📤 Send Options (सिर्फ इस Class के छात्रों को):</b>
          <label class="chk-row" style="margin:0;padding:4px 8px"><input type="checkbox" id="mkSendWa" checked><span>💬 WhatsApp</span></label>
          <label class="chk-row" style="margin:0;padding:4px 8px"><input type="checkbox" id="mkSendMail" checked><span>📧 Email</span></label>
          ${canPush ? '<label class="chk-row" style="margin:0;padding:4px 8px"><input type="checkbox" id="mkSendPush" checked><span>🔔 App Push</span></label>' : '<span class="tag lock">🔕 Push अनुमति बंद</span>'}
        </div>
        <div class="two">
          <button type="button" class="btn" id="mkSaveBtn">💾 Marks Save करें (Database में)</button>
          <button type="button" class="btn green" id="mkSendBtn">🚀 WhatsApp + Mail + Push भेजें</button>
        </div>
        <div class="two">
          <button type="button" class="btn ghost" id="mkDlPdfBtn" style="border-color:rgba(14,165,233,.55);color:#0ea5e9">📥 Rank Result PDF Download (Rank + Name + Father + Roll + Last 4 Mob)</button>
          <button type="button" class="btn" id="mkBoardSendBtn" style="background:linear-gradient(135deg,#8b5cf6,#6d28d9);color:#fff">📤 Board Member Send (Admin &amp; Director को WA + Mail PDF)</button>
        </div>
      </div>`;

      const renderStuRows = () => {
        const crs = $('#mkCourse', body).value;
        const sess = $('#mkSession', body).value;
        const objT = Math.max(0, Number($('#mkObjTotal', body).value) || 0);
        const subT = Math.max(0, Number($('#mkSubTotal', body).value) || 0);
        const list = allStudents.filter((s) => s.course === crs && (!sess || !s.sessionYear || s.sessionYear === sess));
        const wrap = $('#mkStuListWrap', body);

        if (!list.length) {
          wrap.innerHTML = '<div class="empty"><big>🎓</big>इस Class / Session में कोई Active Student नहीं मिला।</div>';
          return;
        }
        wrap.innerHTML = `<div class="mut" style="font-size:.78rem;margin-bottom:6px">कुल Active Students: <b>${list.length}</b> • Objective: <b>${objT}</b> + Written: <b>${subT}</b> = <b>${objT + subT}</b></div>` +
          list.map((s, idx) => {
            const d = draftEntries.get(s.id) || { objMarks: '', subMarks: '', mistakeNote: '' };
            const got = (Number(d.objMarks) || 0) + (Number(d.subMarks) || 0);
            const grand = objT + subT;
            const wc = countWords(d.mistakeNote);
            return `<div class="card" data-mk-stu="${esc(s.id)}" style="margin-bottom:8px;padding:10px 12px;--i:${idx}">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px">
                <div>
                  <b>${idx + 1}. ${esc(s.name)}</b> <span class="tag open">${esc(s.roll || '-')}</span> <span class="tag open">Active</span>
                  <div class="mut" style="font-size:.76rem">पिता: ${esc(s.fatherName || '-')} • 📱 ${esc(s.phone || 'No Mobile')}${s.email ? ' • 📧 ' + esc(s.email) : ''}</div>
                </div>
                <span class="tag ${got > 0 ? 'open' : 'lock'} tabular-nums" data-mk-tot="${esc(s.id)}">Total: ${got} / ${grand}</span>
              </div>
              <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:8px;margin-bottom:6px">
                <div>
                  <label style="font-size:.74rem">✅ Box 1: Objective (/${objT})</label>
                  <input type="number" min="0" max="${objT || 999}" step="0.5" data-mk-obj="${esc(s.id)}" value="${esc(d.objMarks)}" placeholder="0 - ${objT}" style="margin:0">
                </div>
                <div>
                  <label style="font-size:.74rem">✍️ Box 2: Written / Total (/${subT})</label>
                  <input type="number" min="0" max="${subT || 999}" step="0.5" data-mk-sub="${esc(s.id)}" value="${esc(d.subMarks)}" placeholder="0 - ${subT}" style="margin:0">
                </div>
              </div>
              <div>
                <div style="display:flex;justify-content:space-between;align-items:center;font-size:.74rem;margin-bottom:3px">
                  <label style="margin:0">📌 Box 3: क्या गलती है / सुधार नोट (2000 Words तक)</label>
                  <span class="mut tabular-nums" data-mk-wc="${esc(s.id)}">${wc} / 2000 words</span>
                </div>
                <textarea rows="2" maxlength="15000" data-mk-note="${esc(s.id)}" placeholder="छात्र की गलती, कमजोर chapter या सुधार के लिए निर्देश लिखें..." style="margin:0">${esc(d.mistakeNote)}</textarea>
              </div>
            </div>`;
          }).join('');

        const syncRow = (sid) => {
          const objEl = wrap.querySelector(`[data-mk-obj="${sid}"]`);
          const subEl = wrap.querySelector(`[data-mk-sub="${sid}"]`);
          const noteEl = wrap.querySelector(`[data-mk-note="${sid}"]`);
          const objVal = objEl ? objEl.value : '';
          const subVal = subEl ? subEl.value : '';
          let noteVal = noteEl ? noteEl.value : '';
          const words = noteVal.trim() ? noteVal.trim().split(/\s+/) : [];
          if (words.length > 2000) {
            noteVal = words.slice(0, 2000).join(' ');
            if (noteEl) noteEl.value = noteVal;
            toast('अधिकतम 2000 words की सीमा है', 'err');
          }
          draftEntries.set(sid, { objMarks: objVal, subMarks: subVal, mistakeNote: noteVal });
          const totEl = wrap.querySelector(`[data-mk-tot="${sid}"]`);
          if (totEl) totEl.textContent = `Total: ${(Number(objVal) || 0) + (Number(subVal) || 0)} / ${objT + subT}`;
          const wcEl = wrap.querySelector(`[data-mk-wc="${sid}"]`);
          if (wcEl) wcEl.textContent = `${countWords(noteVal)} / 2000 words`;
        };
        wrap.querySelectorAll('[data-mk-obj],[data-mk-sub],[data-mk-note]').forEach((el) => {
          const sid = el.dataset.mkObj || el.dataset.mkSub || el.dataset.mkNote;
          el.oninput = () => syncRow(sid);
        });
      };

      const loadSheetIntoForm = (sh) => {
        activeSheetId = sh ? sh.id : '';
        $('#mkDelSheetBtn', body).style.display = sh ? 'inline-flex' : 'none';
        draftEntries.clear();
        if (sh) {
          if ([...$('#mkCourse', body).options].some((o) => o.value === sh.course)) $('#mkCourse', body).value = sh.course;
          if ([...$('#mkSession', body).options].some((o) => o.value === (sh.sessionYear || ''))) $('#mkSession', body).value = sh.sessionYear || '';
          $('#mkSubject', body).value = sh.subject || '';
          $('#mkSubSubject', body).value = sh.subSubject || '';
          $('#mkUnitType', body).value = sh.unitType === 'UNIT' ? 'UNIT' : 'CHAPTER';
          $('#mkUnitNo', body).value = sh.unitNo || '';
          $('#mkExamDate', body).value = sh.examDate || todayIst;
          $('#mkAutoDelDate', body).value = sh.autoDeleteDate || defAutoDel;
          $('#mkObjTotal', body).value = String(sh.objTotal ?? 50);
          $('#mkSubTotal', body).value = String(sh.subTotal ?? 50);
          (sh.entries || []).forEach((e) => draftEntries.set(e.studentId, { objMarks: e.objMarks ?? '', subMarks: e.subMarks ?? '', mistakeNote: e.mistakeNote || '' }));
        }
        const handleDownloadRankPdf = async () => {
        try {
          const saved = await doSave();
          const tok = S.token || localStorage.getItem('bbcc_t') || '';
          const pdfUrl = `/api/offline-marks/${encodeURIComponent(saved.sheet.id)}/pdf?token=${encodeURIComponent(tok)}`;
          const a = document.createElement('a');
          a.href = pdfUrl;
          a.download = `BBCC_Rank_Result_${saved.sheet.examDate || 'sheet'}.pdf`;
          a.target = '_blank';
          a.rel = 'noopener';
          document.body.appendChild(a);
          a.click();
          setTimeout(() => a.remove(), 400);
          toast('Rank Result PDF Download शुरू हो गया 📥', 'ok');
        } catch (er) { toast(er.message, 'err'); }
      };

      const handleBoardMemberSend = async () => {
        const b1 = $('#mkBoardSendBtn', body);
        const b2 = $('#mkTopBoardSend', v);
        if (b1) { b1.disabled = true; b1.textContent = '⏳ PDF बन रहा है और भेजा जा रहा है...'; }
        if (b2) { b2.disabled = true; }
        try {
          const saved = await doSave();
          const r = await api('/offline-marks/' + encodeURIComponent(saved.sheet.id) + '/send-board', { method: 'POST', body: {} });
          toast(r.message || 'Board Members (Admin & Director) को PDF भेज दिया गया ✅', 'ok');
        } catch (er) { toast(er.message, 'err'); }
        finally {
          if (b1) { b1.disabled = false; b1.textContent = '📤 Board Member Send (Admin & Director को WA + Mail PDF)'; }
          if (b2) { b2.disabled = false; }
        }
      };

      if ($('#mkDlPdfBtn', body)) $('#mkDlPdfBtn', body).onclick = handleDownloadRankPdf;
      if ($('#mkTopDlPdf', v)) $('#mkTopDlPdf', v).onclick = handleDownloadRankPdf;
      if ($('#mkBoardSendBtn', body)) $('#mkBoardSendBtn', body).onclick = handleBoardMemberSend;
      if ($('#mkTopBoardSend', v)) $('#mkTopBoardSend', v).onclick = handleBoardMemberSend;

      renderStuRows();
      };

      $('#mkSavedSel', body).onchange = (e) => {
        const sh = savedSheets.find((x) => x.id === e.target.value) || null;
        loadSheetIntoForm(sh);
      };
      $('#mkCourse', body).onchange = renderStuRows;
      $('#mkSession', body).onchange = renderStuRows;
      $('#mkObjTotal', body).oninput = renderStuRows;
      $('#mkSubTotal', body).oninput = renderStuRows;

      $('#mkDelSheetBtn', body).onclick = async () => {
        if (!activeSheetId) return;
        if (!confirm('क्या आप इस पुराने टेस्ट रिकॉर्ड को डिलीट करके नया टेस्ट बनाना चाहते हैं?')) return;
        try {
          const r = await api('/offline-marks/' + encodeURIComponent(activeSheetId), { method: 'DELETE' });
          toast(r.message || 'डिलीट हो गया 🗑️', 'ok');
          savedSheets = savedSheets.filter((x) => x.id !== activeSheetId);
          activeSheetId = '';
          paint();
        } catch (er) { toast(er.message, 'err'); }
      };

      const doSave = async () => {
        const crs = $('#mkCourse', body).value;
        const sess = $('#mkSession', body).value;
        const subj = ($('#mkSubject', body).value || '').trim();
        if (!crs || !subj) throw new Error('Class और Subject दोनों ज़रूरी हैं');
        const list = allStudents.filter((s) => s.course === crs && (!sess || !s.sessionYear || s.sessionYear === sess));
        const entries = list.map((s) => {
          const d = draftEntries.get(s.id) || { objMarks: '', subMarks: '', mistakeNote: '' };
          return {
            studentId: s.id,
            roll: s.roll || '',
            name: s.name || '',
            fatherName: s.fatherName || '',
            objMarks: d.objMarks,
            subMarks: d.subMarks,
            mistakeNote: d.mistakeNote
          };
        });
        const r = await api('/offline-marks', {
          method: 'POST',
          body: {
            id: activeSheetId || undefined,
            course: crs,
            sessionYear: sess,
            subject: subj,
            subSubject: ($('#mkSubSubject', body).value || '').trim(),
            unitType: $('#mkUnitType', body).value,
            unitNo: ($('#mkUnitNo', body).value || '').trim(),
            examDate: $('#mkExamDate', body).value,
            autoDeleteDate: $('#mkAutoDelDate', body).value,
            objTotal: Number($('#mkObjTotal', body).value) || 0,
            subTotal: Number($('#mkSubTotal', body).value) || 0,
            entries
          }
        });
        activeSheetId = r.sheet.id;
        savedSheets = [r.sheet, ...savedSheets.filter((x) => x.id !== r.sheet.id)];
        $('#mkDelSheetBtn', body).style.display = 'inline-flex';
        return r;
      };

      $('#mkSaveBtn', body).onclick = async () => {
        const b = $('#mkSaveBtn', body); b.disabled = true; b.textContent = '⏳ सेव हो रहा है...';
        try {
          const r = await doSave();
          toast(r.message || 'Marks सेव हो गए ✅', 'ok');
        } catch (er) { toast(er.message, 'err'); }
        finally { b.disabled = false; b.textContent = '💾 Marks Save करें (Database में)'; }
      };

      $('#mkSendBtn', body).onclick = async () => {
        const b = $('#mkSendBtn', body); b.disabled = true; b.textContent = '⏳ भेजा जा रहा है...';
        try {
          const saved = await doSave();
          const r = await api('/offline-marks/' + encodeURIComponent(saved.sheet.id) + '/send', {
            method: 'POST',
            body: {
              sendWa: Boolean($('#mkSendWa', body)?.checked),
              sendEmail: Boolean($('#mkSendMail', body)?.checked),
              sendPush: canPush && Boolean($('#mkSendPush', body)?.checked)
            }
          });
          toast(r.message || 'Students को भेज दिया गया ✅', 'ok');
        } catch (er) { toast(er.message, 'err'); }
        finally { b.disabled = false; b.textContent = '🚀 WhatsApp + Mail + Push भेजें'; }
      };

      const handleDownloadRankPdf = async () => {
        try {
          const saved = await doSave();
          const tok = S.token || localStorage.getItem('bbcc_t') || '';
          const pdfUrl = `/api/offline-marks/${encodeURIComponent(saved.sheet.id)}/pdf?token=${encodeURIComponent(tok)}`;
          const a = document.createElement('a');
          a.href = pdfUrl;
          a.download = `BBCC_Rank_Result_${saved.sheet.examDate || 'sheet'}.pdf`;
          a.target = '_blank';
          a.rel = 'noopener';
          document.body.appendChild(a);
          a.click();
          setTimeout(() => a.remove(), 400);
          toast('Rank Result PDF Download शुरू हो गया 📥', 'ok');
        } catch (er) { toast(er.message, 'err'); }
      };

      const handleBoardMemberSend = async () => {
        const b1 = $('#mkBoardSendBtn', body);
        const b2 = $('#mkTopBoardSend', v);
        if (b1) { b1.disabled = true; b1.textContent = '⏳ PDF बन रहा है और भेजा जा रहा है...'; }
        if (b2) { b2.disabled = true; }
        try {
          const saved = await doSave();
          const r = await api('/offline-marks/' + encodeURIComponent(saved.sheet.id) + '/send-board', { method: 'POST', body: {} });
          toast(r.message || 'Board Members (Admin & Director) को PDF भेज दिया गया ✅', 'ok');
        } catch (er) { toast(er.message, 'err'); }
        finally {
          if (b1) { b1.disabled = false; b1.textContent = '📤 Board Member Send (Admin & Director को WA + Mail PDF)'; }
          if (b2) { b2.disabled = false; }
        }
      };

      if ($('#mkDlPdfBtn', body)) $('#mkDlPdfBtn', body).onclick = handleDownloadRankPdf;
      if ($('#mkTopDlPdf', v)) $('#mkTopDlPdf', v).onclick = handleDownloadRankPdf;
      if ($('#mkBoardSendBtn', body)) $('#mkBoardSendBtn', body).onclick = handleBoardMemberSend;
      if ($('#mkTopBoardSend', v)) $('#mkTopBoardSend', v).onclick = handleBoardMemberSend;

      renderStuRows();
    };

    try { await loadAll(); paint(); }
    catch (e) { body.innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
  }

  async function vOmr(v) {
    v = v || $('#view');
    const desk = isDeskAdmin();
    const site = (S.cfg && S.cfg.site) || {};
    v.innerHTML = `<div class="page${desk ? ' dash-desktop' : ''}" style="display:flex;flex-direction:column;gap:10px">
      ${staffTopbarHtml('🖨️ OMR Sheet Generator (A4 Portrait)', 'Active Students की bulk नाम-भरी OMR sheet तैयार कर PDF प्रिंट करें', `<a href="/omr-generator.html" target="_blank" rel="noopener" data-ext-browser="1" class="btn sm">↗ Full Page में खोलें</a>`)}
      <div class="card" style="padding:0;overflow:hidden;border-radius:14px">
        <iframe id="bbccOmrFrame" src="/omr-generator.html" title="OMR Sheet Generator" style="width:100%;height:78dvh;border:0;display:block;background:#e2e8f0"></iframe>
      </div>
    </div>`;
    bindLeftDrawerBtns(v);
    const fr = $('#bbccOmrFrame', v);
    if (fr) {
      let cachedStudents = null;
      const stuPromise = api('/students').then((r) => { cachedStudents = (r && Array.isArray(r.students)) ? r.students : []; return cachedStudents; }).catch(() => []);
      const sendInit = async () => {
        try {
          const stList = cachedStudents !== null ? cachedStudents : await stuPromise;
          fr.contentWindow.postMessage({
            type: 'bbcc-omr-init',
            token: S.token || localStorage.getItem('bbcc_t') || '',
            students: stList,
            coachingName: site.boardTitle || 'BAL BHARTI COACHING CENTRE',
            logoUrl: site.logoUrl || '/icons/icon-192.png?v=3'
          }, '*');
        } catch (e) { }
      };
      fr.onload = sendInit;
    }
  }

  async function vMenu(v) {
    v = v || $('#view');
    const desk = isDeskAdmin();
    const isAdm = S.user && S.user.role === 'admin';
    const cards = [
      { ico: '🎓', t: 'Students & Excel Sheet', d: 'एडमिशन, फीस, नोटिस, ब्लॉक व बल्क अपडेट', href: '#/students', ok: S.user.role === 'admin' || S.user.role === 'teacher' || hasPerm('students_view') || hasPerm('students_manage') },
      { ico: '👔', t: 'Director Setting', d: 'Director जोड़ें व 12 अधिकार कंट्रोल करें', href: '#/director', ok: isAdm },
      { ico: '👨‍🏫', t: 'Teacher Setting', d: 'Teacher जोड़ें, Contact & Push ON/OFF करें', href: '#/teacher', ok: hasPerm('teachers_manage') },
      { ico: '📚', t: 'E-Library & Series', d: 'PDF, नोट्स, सीरीज़ अपलोड व लॉक/अनलॉक', href: '#/library', ok: true },
      { ico: '🔔', t: 'Notification & Festival Wish', d: 'Push Notification, High Alert व त्योहार शुभकामनाएँ', href: '#/push', ok: isAdm || S.user.role === 'teacher' || hasPerm('push_send') },
      { ico: '🖨️', t: 'OMR Sheet Generator (A4)', d: 'Active students की नाम वाली OMR Sheet बनाएँ व PDF प्रिंट करें', href: '#/omr', ok: isAdm || S.user.role === 'director' || S.user.role === 'teacher' },
      { ico: '📝', t: 'Test Marks & Mistake Sheet', d: 'Objective/Written अंक, 2000-word गलती नोट, Auto-Delete & Send', href: '#/marks', ok: isAdm || S.user.role === 'director' || S.user.role === 'teacher' },
      { ico: '🏆', t: 'Result Check Portal', d: 'Roll No / Mobile / Name से Offline Test Result देखें', href: '#/result', ok: true },
      { ico: '💬', t: 'OpenWA & Class Alert', d: 'WhatsApp चैट, Due Reminder व Class ON/OFF', href: '#/openwa', ok: isAdm || S.user.role === 'director' },
      { ico: '⚙️', t: 'Setting (4 Tabs)', d: 'BHARTI Memory, Website, Slider व Index Showcase', href: '#/setting', ok: hasPerm('settings_site') },
      { ico: '🔗', t: 'Useful Links', d: 'छात्रों के लिए ज़रूरी बोर्ड व वेबसाइट लिंक', href: '#/links', ok: true },
      { ico: '🗄️', t: 'Profile & Database Setting', d: 'अपना प्रोफ़ाइल व Database Storage/Cleanup', href: '#/profile', ok: true }
    ].filter((c) => c.ok);

    v.innerHTML = `<div class="page${desk ? ' dash-desktop' : ''}">
      ${staffTopbarHtml('☰ Control Menu Hub', 'सभी मॉड्यूल व सेटिंग्स यहाँ श्रेणी के अनुसार उपलब्ध हैं', '<a href="#/dash" class="btn ghost sm">← Dashboard</a>')}
      <div class="dash-hub-grid">
        ${cards.map((c) => `<a href="${c.href}" class="dash-hub-card" style="text-decoration:none">
          <div>
            <h3><span>${c.ico}</span> ${esc(c.t)}</h3>
            <p class="hub-desc">${esc(c.d)}</p>
          </div>
          <span class="tag open" style="align-self:flex-start">खोलें ➔</span>
        </a>`).join('')}
      </div>
    </div>`;
    bindLeftDrawerBtns(v);
  }

    // ---- 0. PUSH NOTIFICATION & PROMOTIONAL TEMPLATES (Admin, Director & Teacher)
    async function renderPushNotificationSection(box) {
      box.innerHTML = skel;
      let students = [];
      try { students = (await api('/students')).students || []; } catch (e) { }
      const years = [...new Set(students.map((s) => String(s.sessionYear || '').trim()).filter(Boolean))].sort();
      const classes = [...new Set(students.map((s) => String(s.course || '').trim()).filter(Boolean))].sort();
      const isTopStaff = S.user && ['admin', 'director'].includes(S.user.role);

      const PROMO_TEMPLATES = [
        {
          id: 'batch',
          label: '🎉 नया Batch Promo',
          title: '🔥 नया Batch / महासंग्राम बैच शुरू — BBCC SKILL HUB',
          body: '10th/12th Board व ADCA/DCA के नए बैच में एडमिशन शुरू! आज ही अपनी सीट पक्की करें और डिजिटल E-Library पाएं।',
          url: '/#/library'
        },
        {
          id: 'notes',
          label: '📚 New PDF / Series',
          title: '📚 नया PDF नोट्स व E-Book Series अपलोड हो गया!',
          body: 'आपके कोर्स के नए महत्वपूर्ण प्रश्न और हैंडरिटन नोट्स E-Library में आ चुके हैं। अभी खोलकर पढ़ाई शुरू करें।',
          url: '/#/library'
        },
        {
          id: 'fees',
          label: '💰 Fee / Due Promo',
          title: '💳 मासिक / बकाया फीस सूचना — BBCC SKILL HUB',
          body: 'कृपया अपनी कोचिंग फीस समय पर जमा करें — आप सीधे Payments टैब से सुरक्षित ऑनलाइन पेमेंट कर सकते हैं।',
          url: '/#/payments'
        },
        {
          id: 'test',
          label: '📝 Sunday Test Alert',
          title: '📝 साप्ताहिक टेस्ट एवं रिवीजन अलर्ट!',
          body: 'इस रविवार सुबह विशेष टेस्ट आयोजित होगा। सभी छात्र-छात्राएं पूरी तैयारी के साथ समय पर उपस्थित हों।',
          url: '/#/dash'
        },
        {
          id: 'offer',
          label: '✨ Special Offer Promo',
          title: '🎁 विशेष स्कॉलरशिप व कोर्स ऑफर — BBCC SKILL HUB',
          body: 'सीमित समय के लिए Computer (ADCA/DCA) व Crash Course पर विशेष लाभ! अभी पोर्टल पर चेक करें या BHARTI से पूछें।',
          url: '/'
        }
      ];

      box.innerHTML = `
      <div class="set-box" style="border-color:rgba(245,197,66,.5)">
        <h3>🔔 Push Notification भेजें (Promotional, High Alert &amp; Role Target)</h3>
        <p class="mut" style="margin:0 0 10px">सभी Students, किसी एक Student (Session/Class/Roll फ़िल्टर से), Teachers या Directors के ऐप पर तुरंत Push Notification भेजें।</p>

        <label>🎯 किसे भेजना है? (Target)</label>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:6px;margin-bottom:10px" id="pnTargetBtns">
          <button type="button" class="btn sm" data-pnt="all">🎓 सभी Students</button>
          <button type="button" class="btn ghost sm" data-pnt="student">👤 एक Student</button>
          ${isTopStaff ? '<button type="button" class="btn ghost sm" data-pnt="teachers">👨‍🏫 Teachers</button><button type="button" class="btn ghost sm" data-pnt="directors">👔 Directors</button>' : ''}
        </div>

        <div id="pnStudentWrap" style="display:none;margin-bottom:10px;padding:10px;border-radius:12px;background:#f8fafc;border:1px solid #e2e8f0">
          <label>Student फ़िल्टर व चयन (Session / Class / Roll No. / नाम)</label>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:6px">
            <select id="pnStuYear" style="margin:0"><option value="">📅 सभी Session Year</option>${years.map((y) => `<option value="${esc(y)}">${esc(y)}</option>`).join('')}</select>
            <select id="pnStuClass" style="margin:0"><option value="">📚 सभी Class</option>${classes.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}</select>
          </div>
          <input id="pnStuSearch" placeholder="🔍 Roll No., नाम या मोबाइल लिखें..." style="margin-bottom:6px">
          <select id="pnStuSelect" style="margin:0">
            ${students.length ? students.map((s) => `<option value="${esc(s.id)}">${esc(s.name)} (${esc(s.roll || s.phone || '-')}) — ${esc(s.course || 'BBCC')}</option>`).join('') : '<option value="">कोई Student उपलब्ध नहीं</option>'}
          </select>
        </div>

        ${isTopStaff ? `<label style="display:flex;align-items:center;gap:8px;font-size:.84rem;margin:6px 0 10px;padding:8px 10px;border-radius:10px;background:#fef2f2;border:1px solid #fca5a5;color:#991b1b;cursor:pointer">
          <input type="checkbox" id="pnHighAlert" style="width:17px;height:17px;margin:0;flex:none">
          <span>🚨 <b>HIGH ALERT</b> के रूप में भेजें (सभी के Student Dashboard पर सबसे ऊपर लाल अलर्ट दिखेगा)</span>
        </label>` : ''}

        <label>✨ Promotional Notification Templates (1-टैप में भरें)</label>
        <div class="bh-quick" style="padding:4px 0 10px;border:0;background:transparent">
          ${PROMO_TEMPLATES.map((t) => `<button type="button" class="bh-chip gold" data-ptpl="${esc(t.id)}">${esc(t.label)}</button>`).join('')}
        </div>

        <form id="pnForm">
          <label>नोटिफिकेशन Title *</label>
          <input id="pnTitle" required maxlength="120" value="${esc(PROMO_TEMPLATES[0].title)}" placeholder="जैसे: 🔥 नया बैच / महत्वपूर्ण सूचना">
          <label>संदेश (Message) *</label>
          <textarea id="pnBody" rows="3" required maxlength="320" placeholder="जो संदेश मोबाइल पर दिखाना है...">${esc(PROMO_TEMPLATES[0].body)}</textarea>
          <label>क्लिक करने पर कहाँ खुले? (Target Page)</label>
          <select id="pnUrl">
            <option value="/#/dash">🏠 Dashboard</option>
            <option value="/#/library">📚 E-Library / Series</option>
            <option value="/#/payments">💳 Payments / Fee</option>
            <option value="/">🌐 Coaching Website Home</option>
          </select>
          <button type="submit" class="btn block" id="pnSendBtn">🔔 Push Notification भेजें</button>
        </form>
        <div id="pnStatus" class="mut" style="margin-top:8px"></div>
      </div>`;

      let targetMode = 'all';
      const sWrap = $('#pnStudentWrap', box);
      box.querySelectorAll('[data-pnt]').forEach((b) => {
        b.onclick = () => {
          targetMode = b.dataset.pnt;
          box.querySelectorAll('[data-pnt]').forEach((x) => x.classList.toggle('ghost', x.dataset.pnt !== targetMode));
          sWrap.style.display = targetMode === 'student' ? 'block' : 'none';
        };
      });

      const sInp = $('#pnStuSearch', box), sSel = $('#pnStuSelect', box), sYr = $('#pnStuYear', box), sCls = $('#pnStuClass', box);
      const filterPnStudents = () => {
        if (!sSel) return;
        const q = (sInp?.value || '').trim().toLowerCase();
        const yr = (sYr?.value || '').trim();
        const cl = (sCls?.value || '').trim();
        const list = students.filter((s) => {
          if (yr && String(s.sessionYear || '').trim() !== yr) return false;
          if (cl && String(s.course || '').trim() !== cl) return false;
          if (q && ![s.name, s.roll, s.phone, s.course].join(' ').toLowerCase().includes(q)) return false;
          return true;
        });
        sSel.innerHTML = list.length ? list.map((s) => `<option value="${esc(s.id)}">${esc(s.name)} (${esc(s.roll || s.phone || '-')}) — ${esc(s.course || 'BBCC')}</option>`).join('') : '<option value="">कोई Student नहीं मिला</option>';
      };
      if (sInp) sInp.oninput = filterPnStudents;
      if (sYr) sYr.onchange = filterPnStudents;
      if (sCls) sCls.onchange = filterPnStudents;

      box.querySelectorAll('[data-ptpl]').forEach((b) => {
        b.onclick = () => {
          const tpl = PROMO_TEMPLATES.find((x) => x.id === b.dataset.ptpl);
          if (!tpl) return;
          $('#pnTitle', box).value = tpl.title;
          $('#pnBody', box).value = tpl.body;
          $('#pnUrl', box).value = tpl.url;
          toast(`टेम्पलेट "${tpl.label}" भर दिया गया ✨`, 'ok');
        };
      });

      $('#pnForm', box).addEventListener('submit', async (e) => {
        e.preventDefault();
        const btn = $('#pnSendBtn', box);
        const stEl = $('#pnStatus', box);
        const studentId = targetMode === 'student' ? ($('#pnStuSelect', box).value || '') : '';
        if (targetMode === 'student' && !studentId) return toast('कृपया Student चुनें', 'err');
        btn.disabled = true; btn.textContent = 'भेजा जा रहा है...';
        try {
          const res = await api('/push/send', {
            method: 'POST',
            body: {
              target: targetMode,
              studentId,
              isHighAlert: Boolean($('#pnHighAlert', box)?.checked),
              title: $('#pnTitle', box).value,
              body: $('#pnBody', box).value,
              url: $('#pnUrl', box).value
            }
          });
          stEl.innerHTML = `<span style="color:#6ee7b7">✅ ${esc(res.message)}</span>`;
          toast(res.message, 'ok');
        } catch (er) {
          stEl.innerHTML = `<span style="color:#fca5a5">❌ ${esc(er.message)}</span>`;
          toast(er.message, 'err');
        } finally {
          btn.disabled = false; btn.textContent = '🔔 Push Notification भेजें';
        }
      });
    }

    // ---- 1. SETTING SECTION (Site Settings + BHARTI Prompt & Memory)
    async function renderSettingSection(box) {
      box.innerHTML = skel;
      try {
        const [res, memRes] = await Promise.all([api('/settings'), api('/bharti/memory').catch(() => ({ items: [] }))]);
        let st = JSON.parse(JSON.stringify(res.settings));
        let memories = memRes.items || [];
        let setSubTab = 'bharti';

        function paintSettings() {
          box.innerHTML = `
          <div class="menu-subtabs" style="margin-bottom:10px">
            <button type="button" class="menu-tab${setSubTab === 'bharti' ? ' on' : ''}" data-stab="bharti">🤖 BHARTI Memory Setting</button>
            <button type="button" class="menu-tab${setSubTab === 'site' ? ' on' : ''}" data-stab="site">🌐 Website Setting</button>
            <button type="button" class="menu-tab${setSubTab === 'slider' ? ' on' : ''}" data-stab="slider">🖼️ Slider Setting</button>
            <button type="button" class="menu-tab${setSubTab === 'showcase' ? ' on' : ''}" data-stab="showcase">🏛️ Index Showcase Setting</button>
          </div>
          <div class="set-box" style="border-color:rgba(245,197,66,.5);display:${setSubTab === 'bharti' ? 'block' : 'none'}">
            <h3>💬 BHARTI Prompt, Custom Knowledge व Memory</h3>
            <p class="mut" style="margin:0 0 8px">यहाँ संस्थान की जितनी भी जानकारी, फीस, बैच टाइमिंग, नियम या खास बातें लिखेंगे — BHARTI सीधे अपनी मेमोरी में याद रखकर वही जवाब देगी!</p>
            <label>🧠 BHARTI Custom Prompt / Knowledge Base (अधिकतम 8000 अक्षर)</label>
            <textarea id="setBhartiPrompt" rows="5" maxlength="8000" placeholder="उदाहरण: Class 10th बैच सुबह 6 से 8 और शाम 3 से 5 बजे चलता है। मासिक फीस ₹500 है...">${esc(st.bhartiCustomPrompt || '')}</textarea>
            <button type="button" class="btn sm" id="btnSaveBhartiOnly">💾 BHARTI Prompt Save करें</button>

            <div class="divider">BHARTI Q&amp;A Memory (${memories.length} Saved)</div>
            <div class="two" style="margin-bottom:8px">
              <input id="memQInp" placeholder="सवाल (जैसे: ADCA की फीस कितनी है?)" style="margin:0">
              <input id="memAInp" placeholder="सही जवाब जो BHARTI बताए..." style="margin:0">
            </div>
            <button type="button" class="btn ghost sm" id="btnAddMem" style="margin-bottom:10px">＋ BHARTI Memory में जोड़ें</button>
            <div id="bhMemList" style="max-height:220px;overflow:auto">
              ${memories.length ? memories.slice(0, 30).map((m) => `
                <div class="set-item" style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px">
                  <div style="min-width:0;flex:1">
                    <b style="font-size:.82rem;color:var(--gold)">Q: ${esc(m.question)}</b>
                    <div class="mut" style="font-size:.77rem;margin-top:2px">A: ${esc(m.answer)}</div>
                  </div>
                  <button type="button" class="btn red sm" data-del-mem="${esc(m.id)}">🗑️</button>
                </div>
              `).join('') : '<div class="mut">अभी कोई कस्टम Q&amp;A मेमोरी सेव नहीं है।</div>'}
            </div>
          </div>

          <div class="set-box" style="display:${setSubTab === 'site' ? 'block' : 'none'}">
            <h3>🎨 Logo, हेडर व आँकड़े (Stats Override)</h3>
            <div style="display:flex;align-items:center;gap:12px;margin-bottom:10px">
              <img id="setLogoPrev" src="${esc(st.logoUrl || '/logo.png')}" style="width:58px;height:58px;border-radius:14px;object-fit:cover;border:1px solid var(--gold)" onerror="this.src='/icons/icon-192.png'">
              <div style="flex:1">
                <label>नया Logo चुनें (PNG/JPG)</label>
                <input type="file" id="setLogoFile" accept="image/png,image/jpeg,image/webp,image/svg+xml">
              </div>
            </div>
            <label>Board / Platform Name</label><input id="setTitle" value="${esc(st.boardTitle || '')}">
            <label>Subtitle</label><input id="setSub" value="${esc(st.boardSubTitle || '')}">
            <label>Top Notice पट्टी टेक्स्ट</label><input id="setNotice" value="${esc(st.noticeText || '')}">
            <div class="two">
              <div><label>🎓 Registered Students (खाली = Auto)</label><input id="setStatStu" value="${esc(st.statStudentsOverride || '')}" placeholder="जैसे 500+ या खाली"></div>
              <div><label>👨‍🏫 Expert Faculty (खाली = Auto)</label><input id="setStatTch" value="${esc(st.statTeachersOverride || '')}" placeholder="जैसे 15+ या खाली"></div>
            </div>
            <label>📚 E-Library Materials (खाली = Auto)</label><input id="setStatLib" value="${esc(st.statLibraryOverride || '')}" placeholder="जैसे 100+ या खाली">
          </div>

          <div class="set-box" style="display:${setSubTab === 'slider' ? 'block' : 'none'}">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">
              <h3 style="margin:0">🖼️ Index Page Slider</h3>
              <button type="button" class="btn sm" id="btnAddSlide">＋ नई Slide</button>
            </div>
            ${st.slides.map((sl, i) => `
              <div class="set-item" data-sl="${i}">
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
                  <b style="color:var(--gold)">Slide #${i + 1}</b>
                  ${st.slides.length > 1 ? `<button type="button" class="btn red sm" data-del-sl="${i}">हटाएं</button>` : ''}
                </div>
                <label>Badge टेक्स्ट</label><input class="sl-badge" value="${esc(sl.badge || '')}">
                <label>मुख्य Heading</label><input class="sl-title" value="${esc(sl.title || '')}">
                <label>विवरण (Description)</label><textarea class="sl-desc" rows="2">${esc(sl.desc || '')}</textarea>
                <div class="two">
                  <div><label>Button टेक्स्ट</label><input class="sl-cta" value="${esc(sl.ctaText || '')}"></div>
                  <div><label>Person नाम (Director Card)</label><input class="sl-pname" value="${esc(sl.personName || '')}"></div>
                </div>
                <label>Person पद / Role</label><input class="sl-prole" value="${esc(sl.personRole || '')}">
                <div style="display:flex;align-items:center;gap:10px">
                  <img src="${esc(sl.imageUrl || '/santosh_sir.jpeg')}" style="width:52px;height:52px;border-radius:10px;object-fit:cover" onerror="this.src='/icons/icon-192.png'">
                  <div style="flex:1"><label>Slide फोटो / बैनर बदलें</label><input type="file" class="sl-imgfile" accept="image/*"></div>
                </div>
              </div>
            `).join('')}
          </div>

          <div class="set-box" style="display:${setSubTab === 'site' ? 'block' : 'none'}">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">
              <h3 style="margin:0">📘 हमारे प्रमुख बैच एवं कोर्सेस</h3>
              <button type="button" class="btn sm" id="btnAddCourse">＋ नया Course</button>
            </div>
            ${st.courses.map((c, i) => `
              <div class="set-item" data-cr="${i}">
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
                  <b>Course #${i + 1}</b>
                  <button type="button" class="btn red sm" data-del-cr="${i}">हटाएं</button>
                </div>
                <label>Course नाम</label><input class="cr-title" value="${esc(c.title || '')}">
                <label>विवरण</label><textarea class="cr-desc" rows="2">${esc(c.desc || '')}</textarea>
              </div>
            `).join('')}
          </div>

          <div class="set-box" style="display:${setSubTab === 'showcase' ? 'block' : 'none'}">
            <h3>🏛️ Founder &amp; Public Director Showcase</h3>
            <label>सेक्शन Heading</label><input id="setDeskTitle" value="${esc(st.deskTitle || '🏛️ Founder, Director & Admin Desk — bbcc skill hub.com')}">
            <label>सेक्शन Subtitle</label><input id="setDeskSub" value="${esc(st.deskSubTitle || 'संस्थान के Director एवं Admin के नेतृत्व व मार्गदर्शन में डिजिटल शिक्षा')}">
            <div style="display:flex;align-items:center;gap:12px;margin-bottom:10px">
              <img id="setFounderPrev" src="${esc(st.founder.photoUrl || '/santosh_sir.jpeg')}" style="width:60px;height:60px;border-radius:50%;object-fit:cover;border:2px solid var(--gold)">
              <div style="flex:1"><label>Founder फोटो बदलें</label><input type="file" id="setFounderFile" accept="image/*"></div>
            </div>
            <label>🏷️ Founder टैग / Badge (जैसे: 🏛️ Founder &amp; Director Desk)</label><input id="setFBadge" value="${esc(st.founder.badge || '🏛️ Founder & Director Desk')}">
            <label>Founder नाम</label><input id="setFName" value="${esc(st.founder.name || '')}">
            <label>पद (Designation)</label><input id="setFDesig" value="${esc(st.founder.designation || '')}">
            <label>पता (Address)</label><input id="setFAddr" value="${esc(st.founder.address || '')}">
            <label>Founder संदेश (Message)</label><textarea id="setFMsg" rows="2">${esc(st.founder.message || '')}</textarea>

            <div style="display:flex;justify-content:space-between;align-items:center;margin:14px 0 8px">
              <b>👔 Index Showcase Directors (फोटो + परिचय)</b>
              <button type="button" class="btn sm" id="btnAddDir">＋ नया Showcase जोड़ें</button>
            </div>
            ${st.directors.map((d, i) => `
              <div class="set-item" data-dr="${i}">
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
                  <b>Showcase Director #${i + 1}</b>
                  <button type="button" class="btn red sm" data-del-dr="${i}">हटाएं</button>
                </div>
                <label>🏷️ टैग / Badge (जैसे: 👔 Director)</label><input class="dr-badge" value="${esc(d.badge || '👔 Director')}">
                <label>Director नाम</label><input class="dr-name" value="${esc(d.name || '')}">
                <label>पद</label><input class="dr-desig" value="${esc(d.designation || '')}">
                <label>पता / ब्रांच</label><input class="dr-addr" value="${esc(d.address || '')}">
                <label>संदेश</label><textarea class="dr-msg" rows="2">${esc(d.message || '')}</textarea>
                <div style="display:flex;align-items:center;gap:10px">
                  <img src="${esc(d.photoUrl || '/santosh_sir.jpeg')}" style="width:48px;height:48px;border-radius:50%;object-fit:cover">
                  <div style="flex:1"><label>Director फोटो</label><input type="file" class="dr-imgfile" accept="image/*"></div>
                </div>
              </div>
            `).join('')}
          </div>

          <button type="button" class="btn block" id="btnSaveAllSettings" style="margin-bottom:20px">💾 सारी Settings Save करें</button>
        `;

          async function collectDraft() {
            st.bhartiCustomPrompt = $('#setBhartiPrompt', box).value;
            st.boardTitle = $('#setTitle', box).value;
            st.boardSubTitle = $('#setSub', box).value;
            st.noticeText = $('#setNotice', box).value;
            st.statStudentsOverride = $('#setStatStu', box).value;
            st.statTeachersOverride = $('#setStatTch', box).value;
            st.statLibraryOverride = $('#setStatLib', box).value;
            st.deskTitle = $('#setDeskTitle', box).value;
            st.deskSubTitle = $('#setDeskSub', box).value;
            st.founder.badge = $('#setFBadge', box).value;
            st.founder.name = $('#setFName', box).value;
            st.founder.designation = $('#setFDesig', box).value;
            st.founder.address = $('#setFAddr', box).value;
            st.founder.message = $('#setFMsg', box).value;

            const lf = $('#setLogoFile', box).files[0];
            if (lf) st.logoData = await readB64(lf);
            const ff = $('#setFounderFile', box).files[0];
            if (ff) st.founder.photoData = await readB64(ff);

            const slItems = box.querySelectorAll('[data-sl]');
            for (let i = 0; i < slItems.length; i++) {
              const el = slItems[i];
              st.slides[i].badge = $('.sl-badge', el).value;
              st.slides[i].title = $('.sl-title', el).value;
              st.slides[i].desc = $('.sl-desc', el).value;
              st.slides[i].ctaText = $('.sl-cta', el).value;
              st.slides[i].personName = $('.sl-pname', el).value;
              st.slides[i].personRole = $('.sl-prole', el).value;
              const imgF = $('.sl-imgfile', el).files[0];
              if (imgF) st.slides[i].imageData = await readB64(imgF);
            }

            const crItems = box.querySelectorAll('[data-cr]');
            for (let i = 0; i < crItems.length; i++) {
              const el = crItems[i];
              st.courses[i].title = $('.cr-title', el).value;
              st.courses[i].desc = $('.cr-desc', el).value;
            }

            const drItems = box.querySelectorAll('[data-dr]');
            for (let i = 0; i < drItems.length; i++) {
              const el = drItems[i];
              st.directors[i].badge = $('.dr-badge', el).value;
              st.directors[i].name = $('.dr-name', el).value;
              st.directors[i].designation = $('.dr-desig', el).value;
              st.directors[i].address = $('.dr-addr', el).value;
              st.directors[i].message = $('.dr-msg', el).value;
              const imgF = $('.dr-imgfile', el).files[0];
              if (imgF) st.directors[i].photoData = await readB64(imgF);
            }
          }

          box.querySelectorAll('[data-stab]').forEach((b) => {
            b.onclick = async () => {
              await collectDraft();
              setSubTab = b.dataset.stab;
              paintSettings();
            };
          });
          $('#btnSaveBhartiOnly', box).onclick = async () => {
            const btn = $('#btnSaveBhartiOnly', box); btn.disabled = true;
            try {
              const txt = $('#setBhartiPrompt', box).value;
              st.bhartiCustomPrompt = txt;
              await api('/settings', { method: 'PUT', body: { bhartiCustomPrompt: txt } });
              toast('BHARTI Prompt व Knowledge सेव हो गया ✅', 'ok');
            } catch (er) { toast(er.message, 'err'); } finally { btn.disabled = false; }
          };

          $('#btnAddMem', box).onclick = async () => {
            const q = ($('#memQInp', box).value || '').trim();
            const a = ($('#memAInp', box).value || '').trim();
            if (q.length < 3 || a.length < 4) return toast('सवाल और उत्तर दोनों लिखें', 'err');
            try {
              const r = await api('/bharti/memory', { method: 'POST', body: { question: q, answer: a } });
              memories = r.items || [];
              toast('BHARTI Memory में जुड़ गया ✅', 'ok');
              paintSettings();
            } catch (er) { toast(er.message, 'err'); }
          };

          box.querySelectorAll('[data-del-mem]').forEach((b) => {
            b.onclick = async () => {
              try {
                await api('/bharti/memory/' + encodeURIComponent(b.dataset.delMem), { method: 'DELETE' });
                memories = memories.filter((x) => x.id !== b.dataset.delMem);
                paintSettings();
              } catch (er) { toast(er.message, 'err'); }
            };
          });

          $('#btnAddSlide', box).onclick = async () => { await collectDraft(); st.slides.push({ id: 'sl_' + Date.now(), badge: '🔥 Special Batch', title: 'नया प्रचार बैनर', desc: 'कोचिंग से जुड़ी नई जानकारी...', ctaText: '📞 अभी जुड़ें', personName: '', personRole: '', imageUrl: '/data/banners/ar_storefront_master.jpg' }); paintSettings(); };
          box.querySelectorAll('[data-del-sl]').forEach((b) => { b.onclick = async () => { await collectDraft(); st.slides.splice(Number(b.dataset.delSl), 1); paintSettings(); }; });
          $('#btnAddCourse', box).onclick = async () => { await collectDraft(); st.courses.push({ id: 'c_' + Date.now(), title: '📘 नया कोर्स / बैच', desc: 'कोर्स की मुख्य विशेषताएं...' }); paintSettings(); };
          box.querySelectorAll('[data-del-cr]').forEach((b) => { b.onclick = async () => { await collectDraft(); st.courses.splice(Number(b.dataset.delCr), 1); paintSettings(); }; });
          $('#btnAddDir', box).onclick = async () => { await collectDraft(); st.directors.push({ id: 'dr_' + Date.now(), badge: '👔 Director', name: 'नए Director का नाम', designation: 'Director', address: 'Madhubani', message: '', photoUrl: '/santosh_sir.jpeg' }); paintSettings(); };
          box.querySelectorAll('[data-del-dr]').forEach((b) => { b.onclick = async () => { await collectDraft(); st.directors.splice(Number(b.dataset.delDr), 1); paintSettings(); }; });

          $('#btnSaveAllSettings', box).onclick = async () => {
            const btn = $('#btnSaveAllSettings', box); btn.disabled = true; btn.textContent = 'सेव हो रहा है...';
            try {
              await collectDraft();
              const out = await api('/settings', { method: 'PUT', body: st });
              S.cfg.site = out.site;
              S.cfg = await api('/config');
              toast('सारी Settings सेव हो गई हैं ✅', 'ok');
            } catch (er) { toast(er.message, 'err'); }
            finally { btn.disabled = false; btn.textContent = '💾 सारी Settings Save करें'; }
          };
        }
        paintSettings();
      } catch (e) {
        box.innerHTML = `<div class="empty">${esc(e.message)}</div>`;
      }
    }

    // ---- 2 & 3. DIRECTOR SETTING (with Permissions) & TEACHER SETTING
    async function renderStaffSection(box, targetRole) {
      box.innerHTML = skel;
      const isDir = targetRole === 'director';
      const dirQuickCourses = COURSE_LIST;
      const courseScopeFields = (curScope = 'all', curCourses = []) => {
        const selSet = new Set((Array.isArray(curCourses) ? curCourses : []).map((x) => String(x || '').trim()));
        const extras = [...selSet].filter((x) => !dirQuickCourses.includes(x));
        return `
      <div style="margin:10px 0 8px;padding:10px;border:1px solid rgba(56,189,248,.35);border-radius:12px;background:rgba(56,189,248,.06)">
        <label style="margin:0 0 6px;color:var(--blue);font-weight:700">🎯 Director Class / Course Access (कौन-सा कोर्स संभालेंगे?)</label>
        <div style="display:flex;gap:14px;flex-wrap:wrap;margin-bottom:8px;font-size:.82rem">
          <label style="display:inline-flex;align-items:center;gap:6px;margin:0;cursor:pointer"><input type="radio" name="courseScope" value="all" ${curScope !== 'selected' ? 'checked' : ''}> 🌐 सभी क्लास (All Classes)</label>
          <label style="display:inline-flex;align-items:center;gap:6px;margin:0;cursor:pointer"><input type="radio" name="courseScope" value="selected" ${curScope === 'selected' ? 'checked' : ''}> 🎯 चुनी हुई क्लास (Select Course)</label>
        </div>
        <div class="dir-course-pick-wrap" style="${curScope === 'selected' ? '' : 'display:none'}">
          <div class="perm-grid" style="max-height:190px;overflow-y:auto">
            ${[...dirQuickCourses, ...extras].map((c) => `<label class="perm-chk"><input type="checkbox" data-dcourse="${esc(c)}" ${selSet.has(c) ? 'checked' : ''}><span>${esc(c)}</span></label>`).join('')}
          </div>
          <input type="text" data-dcourse-custom placeholder="अन्य कोर्स का नाम (comma से अलग लिखें)" style="margin:6px 0 0;font-size:.8rem">
        </div>
        <div class="mut" style="font-size:.72rem;margin-top:4px">जिस कोर्स को चुनेंगे, उस कोर्स का Enquiry व नया Student WhatsApp SMS इसी Director के नंबर पर जाएगा, और Dashboard/Due List में वही कोर्स दिखेगा।</div>
      </div>`;
      };
      const bindCourseScopeUI = (rootEl) => {
        const wrap = $('.dir-course-pick-wrap', rootEl);
        rootEl.querySelectorAll('input[name="courseScope"]').forEach((r) => {
          r.onchange = () => { if (wrap) wrap.style.display = r.value === 'selected' && r.checked ? '' : 'none'; };
        });
      };
      const collectCourseScope = (rootEl) => {
        const scopeEl = rootEl.querySelector('input[name="courseScope"]:checked');
        const courseScope = scopeEl && scopeEl.value === 'selected' ? 'selected' : 'all';
        const checked = [...rootEl.querySelectorAll('[data-dcourse]:checked')].map((c) => c.dataset.dcourse);
        const customRaw = ($('[data-dcourse-custom]', rootEl)?.value || '').split(',').map((x) => x.trim()).filter(Boolean);
        const assignedCourses = [...new Set([...checked, ...customRaw])];
        return { courseScope, assignedCourses };
      };
      const permFields = (curPerms = {}) => `
      <label style="margin-top:6px;color:var(--gold);font-weight:700">👔 Director Access Permissions (कौन-सा Feature चला सकते हैं?)</label>
      <div class="perm-grid">
        ${DIRECTOR_PERMS.map(([pk, pl]) => `<label class="perm-chk"><input type="checkbox" data-perm="${esc(pk)}" ${curPerms[pk] ? 'checked' : ''}><span>${pl}</span></label>`).join('')}
      </div>`;

      const collectPerms = (rootEl) => {
        const p = {};
        rootEl.querySelectorAll('[data-perm]').forEach((c) => { p[c.dataset.perm] = c.checked; });
        return p;
      };

      let list = [];
      const draw = () => {
        const filtered = list.filter((x) => x.role === targetRole);
        box.innerHTML = `
        <div class="set-box" style="border-color:${isDir ? 'rgba(196,163,255,.45)' : 'rgba(56,189,248,.4)'}">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:10px">
            <div>
              <h3 style="margin:0">${isDir ? '👔 Director Setting व Feature Access' : '👨‍🏫 Teacher Setting (One-Tap / OTP Login)'}</h3>
              <div class="mut" style="font-size:.78rem">${isDir ? 'नए Director जोड़ें और चुनें कि उनके Dashboard पर क्या-क्या खुलेगा' : 'Teacher की Gmail जोड़ें ताकि वे 1-टैप Google/OTP से लॉगिन कर सकें'}</div>
            </div>
            <button type="button" class="btn sm" id="btnAddStaffRole">＋ नया ${isDir ? 'Director' : 'Teacher'} जोड़ें</button>
          </div>
          ${filtered.length ? filtered.map((s, i) => {
          const pCount = isDir ? Object.values(s.permissions || {}).filter(Boolean).length : 0;
          const dirScopeTxt = isDir ? (s.courseScope === 'selected' && Array.isArray(s.assignedCourses) && s.assignedCourses.length ? ` • 🎯 ${s.assignedCourses.length} Course` : ' • 🌐 All Classes') : '';
          const teaInfo = !isDir ? ` • ${s.canViewStudentContacts ? '🔓 Contact Visible' : '🔒 Contact Hidden'} • ${s.canSendPush !== false ? '🔔 Push ON' : '🔕 Push OFF'}` : '';
          return `<div class="row" data-st="${esc(s.id)}" style="--i:${i}">
              <div class="av">${s.photoUrl ? `<img src="${esc(s.photoUrl)}" alt="">` : init(s.name)}</div>
              <div class="tx"><b>${esc(s.name)}</b><small>${s.phone ? '📱 ' + esc(s.phone) + ' • ' : ''}${s.email ? esc(s.email) + ' • ' : ''}@${esc(s.username)}${isDir ? ` • ${pCount} Features Allowed${dirScopeTxt}` : teaInfo}</small></div>
              ${!isDir ? `<div style="display:flex;gap:4px;flex-wrap:wrap" onclick="event.stopPropagation()">
                <button type="button" class="btn sm ${s.canViewStudentContacts ? '' : 'ghost'}" data-tea-tog="${esc(s.id)}:canViewStudentContacts:${s.canViewStudentContacts ? '0' : '1'}" title="Student Mobile/Email दिखाने की अनुमति">${s.canViewStudentContacts ? ic('unlock', 'sm') + ' Contact ON' : ic('lock', 'sm') + ' Contact OFF'}</button>
                <button type="button" class="btn sm ${s.canSendPush !== false ? '' : 'ghost'}" data-tea-tog="${esc(s.id)}:canSendPush:${s.canSendPush !== false ? '0' : '1'}" title="Push Notification भेजने की अनुमति">${s.canSendPush !== false ? ic('bell', 'sm') + ' Push ON' : ic('bellOff', 'sm') + ' Push OFF'}</button>
              </div>` : ''}
              ${s.status === 'inactive' ? '<span class="tag off">बंद</span>' : ''}<span class="pill r-${s.role}">${ROLE[s.role] || s.role}</span>
            </div>`;
        }).join('') : `<div class="empty"><big>${isDir ? '👔' : '👨‍🏫'}</big>अभी कोई ${isDir ? 'Director' : 'Teacher'} नहीं जुड़ा है।</div>`}
        </div>`;

        box.querySelectorAll('[data-tea-tog]').forEach((b) => {
          b.onclick = async (e) => {
            e.stopPropagation();
            const [tid, field, val] = String(b.dataset.teaTog || '').split(':');
            b.disabled = true;
            try {
              await api('/staff/' + encodeURIComponent(tid), { method: 'PUT', body: { [field]: val === '1' } });
              toast(field === 'canViewStudentContacts'
                ? (val === '1' ? 'Teacher के लिए Student Contact Visibility चालू हो गई ✅' : 'Teacher के लिए Student Contact Visibility बंद कर दी गई 🔒')
                : (val === '1' ? 'Teacher के लिए Push Notification अनुमति चालू हो गई 🔔' : 'Teacher के लिए Push Notification अनुमति बंद कर दी गई 🔕'), 'ok');
              await loadList();
            } catch (er) { toast(er.message, 'err'); b.disabled = false; }
          };
        });
        box.querySelectorAll('[data-st]').forEach((r) => {
          r.onclick = () => openStaffEditModal(filtered.find((x) => x.id === r.dataset.st));
        });
        $('#btnAddStaffRole', box).onclick = () => {
          const defPerms = { students_view: true, students_manage: true, library_manage: true, access_grant: true, enquiries: true, complaints: true, bharti_chat: true };
          const teaPermHtml = (vContacts = false, vPush = true) => `
            <label style="margin-top:6px;font-weight:700">🔐 Teacher Privacy व Notification अनुमति</label>
            <label class="chk-row"><input type="checkbox" name="canViewStudentContacts" value="1" ${vContacts ? 'checked' : ''}><span>📱 Student Mobile &amp; Email दिखाएँ (Contact Visibility)</span></label>
            <label class="chk-row"><input type="checkbox" name="canSendPush" value="1" ${vPush ? 'checked' : ''}><span>🔔 Push Notification भेजने की अनुमति</span></label>`;
          const ov = sheet(`<h3>＋ नया ${isDir ? 'Director' : 'Teacher'} जोड़ें</h3><form>
          ${photoFieldHtml('', `📸 ${isDir ? 'Director' : 'Teacher'} फोटो (Auto Compress)`)}
          ${fld('name', 'पूरा नाम *', '', 'text', 'required')}
          ${fld('phone', '📱 मोबाइल नंबर (10 अंक — WhatsApp OTP लॉगिन के लिए)', '', 'tel', 'inputmode="numeric" maxlength="10" pattern="\\d{10}" placeholder="10 अंकों का WhatsApp नंबर"')}
          ${fld('email', 'Email * (Google One-Tap व OTP लॉगिन के लिए)', '', 'email', 'required placeholder="email@gmail.com"')}
          ${fld('username', 'Username (वैकल्पिक — खाली = Auto)', '', 'text', 'pattern="[A-Za-z0-9_.]{3,40}" autocapitalize="none"')}
          ${fld('password', 'पासवर्ड (वैकल्पिक — कम से कम 6 अक्षर)', '', 'password', 'minlength="6"')}
          ${isDir ? courseScopeFields('all', []) + permFields(defPerms) : teaPermHtml(false, true)}
          <button type="submit" class="btn block">💾 Save करें</button></form>`);
          if (isDir) bindCourseScopeUI(ov);
          onForm(ov, async (d, f) => {
            d.role = targetRole;
            if (isDir) {
              d.permissions = collectPerms(ov);
              Object.assign(d, collectCourseScope(ov));
            } else {
              d.canViewStudentContacts = Boolean($('input[name="canViewStudentContacts"]', f)?.checked);
              d.canSendPush = Boolean($('input[name="canSendPush"]', f)?.checked);
            }
            await api('/staff', { method: 'POST', body: d });
            ov.close(); toast(`${isDir ? 'Director' : 'Teacher'} जुड़ गया ✅`, 'ok');
            await loadList();
          });
        };
      };

      function openStaffEditModal(s) {
        if (!s) return;
        const teaPermEdit = `
          <label style="margin-top:6px;font-weight:700">🔐 Teacher Privacy व Notification अनुमति</label>
          <label class="chk-row"><input type="checkbox" name="canViewStudentContacts" value="1" ${s.canViewStudentContacts ? 'checked' : ''}><span>📱 Student Mobile &amp; Email दिखाएँ (Contact Visibility)</span></label>
          <label class="chk-row"><input type="checkbox" name="canSendPush" value="1" ${s.canSendPush !== false ? 'checked' : ''}><span>🔔 Push Notification भेजने की अनुमति</span></label>`;
        const ov = sheet(`<h3>${esc(s.name)} <span class="pill r-${s.role}">${ROLE[s.role] || s.role}</span></h3><form>
        ${photoFieldHtml(s.photoUrl || '', `📸 ${isDir ? 'Director' : 'Teacher'} फोटो`)}
        ${fld('name', 'नाम', s.name, 'text', 'required')}
        ${fld('phone', '📱 मोबाइल नंबर (10 अंक — WhatsApp OTP लॉगिन के लिए)', s.phone || '', 'tel', 'inputmode="numeric" maxlength="10" pattern="\\d{10}" placeholder="10 अंकों का WhatsApp नंबर"')}
        ${fld('email', 'Email (Google One-Tap व OTP के लिए)', s.email || '', 'email')}
        ${fld('password', 'नया पासवर्ड (सिर्फ बदलना हो तो)', '', 'password', 'minlength="6"')}
        <label>Status</label><select name="status"><option value="active" ${s.status !== 'inactive' ? 'selected' : ''}>Active</option><option value="inactive" ${s.status === 'inactive' ? 'selected' : ''}>Inactive (बंद)</option></select>
        ${isDir ? courseScopeFields(s.courseScope || 'all', s.assignedCourses || []) + permFields(s.permissions || {}) : teaPermEdit}
        <div class="two"><button type="submit" class="btn">💾 Save</button><button type="button" class="btn red" data-d>🗑️ हटाएं</button></div></form>`);
        if (isDir) bindCourseScopeUI(ov);
        onForm(ov, async (d, f) => {
          if (isDir) {
            d.permissions = collectPerms(ov);
            Object.assign(d, collectCourseScope(ov));
          } else {
            d.canViewStudentContacts = Boolean($('input[name="canViewStudentContacts"]', f)?.checked);
            d.canSendPush = Boolean($('input[name="canSendPush"]', f)?.checked);
          }
          await api('/staff/' + s.id, { method: 'PUT', body: d });
          ov.close(); toast('अपडेट हो गया ✅', 'ok');
          await loadList();
        });
        $('[data-d]', ov).onclick = async () => {
          if (!confirm(s.name + ' को हटाएं?')) return;
          try { await api('/staff/' + s.id, { method: 'DELETE' }); ov.close(); toast('हटा दिया गया', 'ok'); await loadList(); } catch (e) { toast(e.message, 'err'); }
        };
      }

      const loadList = async () => {
        list = (await api('/staff')).staff || [];
        draw();
      };
      window.__reloadActiveView = () => loadList().catch(() => { });
      try { await loadList(); } catch (e) { box.innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
    }

    // ---- 4. STUDENT SETTING SECTION
    async function renderStudentMenuSection(box) {
      box.innerHTML = skel;
      const canManage = hasPerm('students_manage');
      const canCmp = hasPerm('complaints');
      let allStu = [], cmps = [];
      const draw = () => {
        const q = ($('#mStuQ', box) ? $('#mStuQ', box).value : '').trim().toLowerCase();
        const filtered = allStu.filter((s) => !q || [s.name, s.phone, s.roll, s.course].join(' ').toLowerCase().includes(q));
        box.innerHTML = `
        <div class="set-box">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:10px">
            <h3 style="margin:0">🎓 Student Setting (Notice, Due Fee, Block &amp; Access)</h3>
            ${canManage ? '<button type="button" class="btn sm" id="mBtnAddStu">＋ नया Student</button>' : ''}
          </div>
          <div class="search"><input id="mStuQ" value="${esc(q)}" placeholder="🔍 नाम, Roll No. या मोबाइल से खोजें"></div>
          <div id="mStuList">${filtered.length ? filtered.slice(0, 40).map(stuRow).join('') : '<div class="empty"><big>🎓</big>कोई Student नहीं मिला</div>'}</div>
        </div>
        ${canCmp ? `<div class="set-box"><h3>🆘 छात्र शिकायतें (${cmps.filter((x) => x.status !== 'resolved').length} Open)</h3>${cmps.length ? cmps.slice(0, 15).map(cmpRow).join('') : '<div class="mut">कोई शिकायत नहीं है।</div>'}</div>` : ''}`;
        bindRows(box, allStu, [], [], [], cmps);
        const qEl = $('#mStuQ', box);
        if (qEl) {
          qEl.oninput = () => {
            const val = qEl.value.trim().toLowerCase();
            const list2 = allStu.filter((s) => !val || [s.name, s.phone, s.roll, s.course].join(' ').toLowerCase().includes(val));
            $('#mStuList', box).innerHTML = list2.length ? list2.slice(0, 40).map(stuRow).join('') : '<div class="empty"><big>🎓</big>कोई Student नहीं मिला</div>';
            bindRows($('#mStuList', box), allStu, []);
          };
        }
        if ($('#mBtnAddStu', box)) $('#mBtnAddStu', box).onclick = () => {
          const ov = sheet(`<h3>＋ नया Student जोड़ें</h3><form>${stuFields({}, { pw: 'req' })}<button type="submit" class="btn block">Save करें</button></form>`);
          onForm(ov, async (d) => { await api('/students', { method: 'POST', body: d }); ov.close(); toast('Student जुड़ गया ✅', 'ok'); loadStu(); });
        };
      };
      const loadStu = async () => {
        const [sRes, cRes] = await Promise.all([
          (hasPerm('students_view') || hasPerm('students_manage') || hasPerm('access_grant')) ? api('/students').catch(() => ({ students: [] })) : Promise.resolve({ students: [] }),
          canCmp ? api('/complaints').catch(() => ({ complaints: [] })) : Promise.resolve({ complaints: [] })
        ]);
        allStu = sRes.students || [];
        cmps = cRes.complaints || [];
        draw();
      };
      window.__reloadStudents = loadStu;
      window.__reloadActiveView = () => loadStu().catch(() => { });
      try { await loadStu(); } catch (e) { box.innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
    }

    // ---- 5. DATABASE SETTING SECTION (File Explorer, Preview, Edit/Delete, Clear & 24h Chat Purge)
    async function renderDatabaseSection(box) {
      box.innerHTML = `
      <div class="set-box" style="border-color:rgba(248,113,113,.38)">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px;flex-wrap:wrap">
          <h3 style="margin:0;color:#fca5a5">🗄️ Database Setting (Storage, Files व Cleanup)</h3>
          <div style="display:flex;gap:6px;flex-wrap:wrap">
            <button type="button" class="btn ghost sm" id="btnPurge24h">🕒 24h चैट साफ करें</button>
            <button type="button" class="btn ghost sm" id="btnRefreshDbStats">🔄 Refresh</button>
          </div>
        </div>
        <p class="mut" style="margin:0 0 10px">⏳ BHARTI चैट हिस्ट्री 24 घंटे बाद डेटाबेस से स्वतः डिलीट हो जाती है। नीचे किसी भी फ़ोल्डर पर क्लिक करके रिकॉर्ड या PDF/फोटो देखें, एडिट या डिलीट करें:</p>
        <div id="dbStatsBox"><div class="skel"></div></div>
      </div>`;

      async function openDbDocEditorModal(dbTarget, dbLabel, colName, item, reloadFolder) {
        const doc = item.doc || {};
        const imgUrl = doc.photoUrl || doc.coverUrl || doc.imageUrl || '';
        const hasPreviewTarget = item.hasBinary || doc.fileId || imgUrl;
        const ov = sheet(`
        <h3>${item.mime === 'application/pdf' ? '📕' : (item.fileType === 'image' ? '🖼️' : '📄')} ${esc(item.label)} <span class="tag">${esc(colName)}</span></h3>
        <p class="mut" style="margin-bottom:8px">Database: <b>${esc(dbLabel)}</b> • ID: <code>${esc(item.id)}</code>${item.mime ? ` • टाइप: <b>${esc(item.mime)}</b>` : ''}</p>
        ${hasPreviewTarget ? `<div class="db-preview-box" id="dbPreviewBox"><div class="mut">⏳ फ़ाइल प्रीव्यू लोड हो रहा है...</div></div>` : ''}
        <label>JSON रिकॉर्ड देखें / एडिट करें:</label>
        <textarea class="db-json-ta" id="dbJsonArea" rows="11">${esc(JSON.stringify(doc, null, 2))}</textarea>
        <div class="two">
          <button type="button" class="btn" id="dbDocSave">💾 Save Edit</button>
          <button type="button" class="btn red" id="dbDocDel">🗑️ Delete File</button>
        </div>
      `);

        if (hasPreviewTarget) {
          const pv = $('#dbPreviewBox', ov);
          if (imgUrl && !item.hasBinary && !doc.fileId) {
            pv.innerHTML = `<div class="mut" style="margin-bottom:6px">🖼️ Photo Preview</div><img src="${esc(imgUrl)}" alt="Preview">`;
          } else {
            (async () => {
              try {
                const resp = await fetch(`/api/admin/db-file/${encodeURIComponent(dbTarget)}/${encodeURIComponent(colName)}/${encodeURIComponent(item.id)}`, {
                  headers: S.token ? { Authorization: 'Bearer ' + S.token } : {}
                });
                if (!resp.ok) throw new Error('प्रीव्यू उपलब्ध नहीं');
                const mime = resp.headers.get('content-type') || item.mime || '';
                const blob = await resp.blob();
                const bUrl = URL.createObjectURL(blob);
                if (mime.startsWith('image/')) {
                  pv.innerHTML = `<div class="mut" style="margin-bottom:6px">🖼️ Image File (${esc(mime)})</div><img src="${bUrl}" alt="Preview">`;
                } else if (mime === 'application/pdf') {
                  pv.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px"><span class="mut">📕 PDF File Preview</span><button type="button" class="btn sm" id="dbFullPdfBtn">📖 Full Screen खोलें</button></div><iframe src="${bUrl}"></iframe>`;
                  $('#dbFullPdfBtn', pv).onclick = () => openInAppDoc({ url: bUrl, title: item.label, mime: 'application/pdf', kind: 'file', fileName: doc.name || 'document.pdf' });
                } else {
                  pv.innerHTML = `<div class="mut">📎 फ़ाइल प्रकार: <b>${esc(mime)}</b> (${fmtBytes(blob.size)})</div>`;
                }
              } catch (er) {
                pv.innerHTML = `<div class="mut">${esc(er.message)}</div>`;
              }
            })();
          }
        }
        $('#dbDocSave', ov).onclick = async () => {
          let parsed;
          try { parsed = JSON.parse($('#dbJsonArea', ov).value); } catch (e) { return toast('JSON सिंटैक्स गलत है: ' + e.message, 'err'); }
          const b = $('#dbDocSave', ov); b.disabled = true;
          try {
            await api(`/admin/db-doc/${encodeURIComponent(dbTarget)}/${encodeURIComponent(colName)}/${encodeURIComponent(item.id)}`, { method: 'PUT', body: { doc: parsed } });
            ov.close(); toast('डेटा सफलतापूर्वक एडिट हो गया ✅', 'ok');
            if (reloadFolder) reloadFolder();
            loadDbStats();
          } catch (er) { toast(er.message, 'err'); } finally { b.disabled = false; }
        };
        $('#dbDocDel', ov).onclick = async () => {
          if (!confirm(`क्या आप वाकई "${item.label}" (${item.id}) को ${colName} से हटाना चाहते हैं?`)) return;
          try {
            await api(`/admin/db-doc/${encodeURIComponent(dbTarget)}/${encodeURIComponent(colName)}/${encodeURIComponent(item.id)}`, { method: 'DELETE' });
            ov.close(); toast('रिकॉर्ड डिलीट हो गया 🗑️', 'ok');
            if (reloadFolder) reloadFolder();
            loadDbStats();
          } catch (er) { toast(er.message, 'err'); }
        };
      }

      async function openDbFolderModal(dbTarget, dbLabel, colName) {
        const ov = sheet(`<h3>📁 ${esc(colName)} <span class="tag">${esc(dbLabel)}</span></h3><div id="dbFolderBody">${skel}</div>`);
        async function reloadFolder() {
          const bodyEl = $('#dbFolderBody', ov);
          if (!bodyEl) return;
          try {
            const res = await api(`/admin/db-docs?dbTarget=${encodeURIComponent(dbTarget)}&col=${encodeURIComponent(colName)}`);
            const docs = res.docs || [];
            bodyEl.innerHTML = `
            <div class="file-explorer-head"><span>📁 / ${esc(dbTarget)} / ${esc(colName)}</span><span>${docs.length} फ़ाइलें</span></div>
            <div class="search"><input id="dbSearchInp" placeholder="🔍 इस फ़ोल्डर में नाम, ईमेल या ID खोजें"></div>
            <div id="dbFilesList"></div>`;
            const drawList = () => {
              const q = ($('#dbSearchInp', bodyEl).value || '').trim().toLowerCase();
              const filtered = docs.filter((d) => !q || `${d.label} ${d.sub} ${d.id}`.toLowerCase().includes(q));
              $('#dbFilesList', bodyEl).innerHTML = filtered.length ? filtered.map((d) => {
                const ic = d.mime === 'application/pdf' ? '📕' : (d.fileType === 'image' ? '🖼️' : (d.fileType === 'linked_file' ? '📂' : '📄'));
                const badge = d.mime === 'application/pdf' ? 'PDF' : (d.fileType === 'image' ? 'PHOTO' : fmtBytes(d.bytes));
                return `
              <div class="file-card" style="cursor:pointer" data-doc-id="${esc(d.id)}">
                <div class="file-card-ic">${ic}</div>
                <div class="file-card-meta">
                  <b>${esc(d.label)}</b>
                  <div class="file-card-sub">
                    <span class="file-ext">${esc(badge)}</span>
                    ${d.mime === 'application/pdf' || d.fileType === 'image' ? `<span>${fmtBytes(d.bytes)}</span>` : ''}
                    ${d.sub ? `<span>${esc(d.sub)}</span>` : ''}
                    ${d.date ? `<span>📅 ${esc(fmt(d.date))}</span>` : ''}
                  </div>
                </div>
                <span class="btn ghost sm">👁️ Preview / Edit</span>
              </div>`;
              }).join('') : '<div class="empty"><big>📂</big>यह फ़ोल्डर खाली है</div>';
              bodyEl.querySelectorAll('[data-doc-id]').forEach((el) => {
                el.onclick = () => {
                  const item = docs.find((x) => x.id === el.dataset.docId);
                  if (item) openDbDocEditorModal(dbTarget, dbLabel, colName, item, reloadFolder);
                };
              });
            };
            $('#dbSearchInp', bodyEl).oninput = drawList;
            drawList();
          } catch (er) {
            bodyEl.innerHTML = `<div class="empty">${esc(er.message)}</div>`;
          }
        }
        reloadFolder();
      }

      async function loadDbStats() {
        const sBox = $('#dbStatsBox', box);
        if (!sBox) return;
        try {
          const data = await api('/admin/db-stats');
          const dbs = data.databases || [];
          const colNames = ['enquiries', 'complaints', 'payments', 'otps', 'library', 'series', 'files', 'bharti_chats', 'bharti_memory', 'users', 'settings'];
          if (!dbs.length) {
            sBox.innerHTML = `<div class="empty"><big>🗄️</big>कोई Database डेटा नहीं मिला।<br><button type="button" class="btn sm" id="btnDbRetryEmpty" style="margin-top:8px">🔄 Retry</button></div>`;
            if ($('#btnDbRetryEmpty', sBox)) $('#btnDbRetryEmpty', sBox).onclick = loadDbStats;
            return;
          }
          sBox.innerHTML = dbs.map((dbItem) => `
          <div class="db-box">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
              <b>${esc(dbItem.name)}</b>
              <span class="tag ${dbItem.active ? 'open' : 'off'}">${dbItem.active ? '🟢 Connected / Active' : '⚪ Inactive'}</span>
            </div>
            <div class="mut" style="font-size:.82rem;margin-top:4px">कुल डेटा: <b style="color:var(--gold)">${dbItem.totalRecords} रिकॉर्ड</b> • अनुमानित साइज़: <b style="color:var(--blue)">${fmtBytes(dbItem.totalBytes)}</b></div>
            ${dbItem.collections && dbItem.collections.length ? `<div class="db-col-grid">${dbItem.collections.map((c) => `<button type="button" class="db-col-chip clickable" data-open-col="${esc(c.name)}" data-open-db="${esc(dbItem.id)}" data-open-lbl="${esc(dbItem.name)}"><span>📁 ${esc(c.name)}</span><b>${c.count} (${fmtBytes(c.bytes)}) ➔</b></button>`).join('')}</div>` : ''}
          </div>
        `).join('') + `
          <div class="divider">डेटा खाली करें (Select Collections to Clear)</div>
          <label>किस Database को खाली करें?</label>
          <select id="dbClearTarget">
            <option value="all">सभी Active Databases (All)</option>
            ${dbs.filter((x) => x.active).map((x) => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('')}
          </select>
          <div class="db-col-grid" style="margin-bottom:12px">
            ${colNames.map((cn) => `<label class="chk-row" style="margin:0;padding:7px 9px"><input type="checkbox" class="db-chk-col" value="${esc(cn)}" ${['otps', 'enquiries'].includes(cn) ? 'checked' : ''}><span>${esc(cn)}</span></label>`).join('')}
          </div>
          <p class="mut" style="font-size:.76rem;margin-bottom:10px">🛡️ सुरक्षा: आपका वर्तमान Admin लॉगिन अकाउंट कभी डिलीट नहीं होगा।</p>
          <button type="button" class="btn red block" id="btnRunDbClear">🗑️ चयनित डेटाबेस डेटा खाली करें</button>
          <div class="divider" style="margin-top:14px">🧹 Unused / फालतू Data Cleanup (Preview → Confirm)</div>
          <p class="mut" style="font-size:.76rem;margin:0 0 8px">यह पहले सिर्फ <b>Preview</b> दिखाएगा (कोई live data delete नहीं होगा): active collections के अलावा extra/पुरानी collections (जैसे <code>jobs</code>) और किसी भी record से न जुड़ी orphan files.</p>
          <button type="button" class="btn ghost block" id="btnPreviewUnusedDb">🔍 Unused / Junk Data Preview देखें</button>
          <div id="dbUnusedPreviewBox" style="margin-top:8px"></div>
        `;
          sBox.querySelectorAll('[data-open-col]').forEach((btn) => {
            btn.onclick = () => openDbFolderModal(btn.dataset.openDb, btn.dataset.openLbl, btn.dataset.openCol);
          });
          if ($('#btnPreviewUnusedDb', sBox)) $('#btnPreviewUnusedDb', sBox).onclick = async () => {
            const pBox = $('#dbUnusedPreviewBox', sBox);
            const btn = $('#btnPreviewUnusedDb', sBox);
            btn.disabled = true; btn.textContent = 'स्कैन हो रहा है...';
            try {
              const r = await api('/admin/db-cleanup-unused', { method: 'POST', body: { dryRun: true } });
              const totCols = (r.unusedMongoCols?.length || 0) + (r.unusedJsonCols?.length || 0);
              const totOrph = (r.mongoOrphanFiles?.length || 0) + (r.jsonOrphanFiles?.length || 0);
              if (!totCols && !totOrph) {
                pBox.innerHTML = `<div class="tag open" style="display:inline-block">✅ दोनों Database एकदम साफ हैं — कोई extra collection या orphan file नहीं मिली!</div>`;
                return;
              }
              pBox.innerHTML = `<div class="card" style="margin:6px 0 0;border-color:rgba(245,158,11,.5);font-size:.8rem">
                <div><b>MongoDB Unused Collections:</b> ${r.unusedMongoCols?.length ? r.unusedMongoCols.map((c) => `${esc(c.name)} (${c.count})`).join(', ') : 'None ✅'}</div>
                <div><b>JSON DB Unused Collections:</b> ${r.unusedJsonCols?.length ? r.unusedJsonCols.map((c) => `${esc(c.name)} (${c.count})`).join(', ') : 'None ✅'}</div>
                <div><b>MongoDB Orphan Files:</b> ${r.mongoOrphanFiles?.length || 0} • <b>JSON Orphan Files:</b> ${r.jsonOrphanFiles?.length || 0}</div>
                <button type="button" class="btn red block" id="btnConfirmUnusedDb" style="margin-top:8px">🧹 हाँ, सिर्फ यही Unused / Orphan Data Delete करें</button>
              </div>`;
              $('#btnConfirmUnusedDb', pBox).onclick = async () => {
                if (!confirm('Confirm करें: सिर्फ ऊपर दिख रही unused collections और orphan files ही delete होंगी। Live data सुरक्षित रहेगा।')) return;
                const cb = $('#btnConfirmUnusedDb', pBox); cb.disabled = true; cb.textContent = 'साफ किया जा रहा है...';
                try {
                  const dr = await api('/admin/db-cleanup-unused', { method: 'POST', body: { dryRun: false } });
                  toast(dr.message || 'Cleanup पूरा हुआ ✅', 'ok');
                  await loadDbStats();
                } catch (e2) { toast(e2.message, 'err'); cb.disabled = false; cb.textContent = '🧹 हाँ, सिर्फ यही Unused / Orphan Data Delete करें'; }
              };
            } catch (er) { toast(er.message, 'err'); }
            finally { btn.disabled = false; btn.textContent = '🔍 Unused / Junk Data Preview देखें'; }
          };
          $('#btnRunDbClear', sBox).onclick = async () => {
            const dbTarget = $('#dbClearTarget', sBox).value;
            const collections = Array.from(sBox.querySelectorAll('.db-chk-col:checked')).map((c) => c.value);
            if (!collections.length) return toast('कम से कम 1 कलेक्शन चुनें', 'err');
            if (!confirm(`चेतावनी! क्या आप वाकई ${dbTarget.toUpperCase()} से [${collections.join(', ')}] को खाली करना चाहते हैं?`)) return;
            const b = $('#btnRunDbClear', sBox); b.disabled = true; b.textContent = 'साफ किया जा रहा है...';
            try {
              const r = await api('/admin/db-clear', { method: 'POST', body: { dbTarget, collections } });
              toast(r.message || 'डेटाबेस साफ हो गया ✅', 'ok');
              await loadDbStats();
            } catch (er) { toast(er.message, 'err'); }
            finally { if ($('#btnRunDbClear', sBox)) { $('#btnRunDbClear', sBox).disabled = false; $('#btnRunDbClear', sBox).textContent = '🗑️ चयनित डेटाबेस डेटा खाली करें'; } }
          };
        } catch (er) {
          sBox.innerHTML = `<div class="empty"><big>⚠️</big>${esc(er.message || 'Database stats लोड नहीं हो सके')}<br><button type="button" class="btn sm" id="btnDbRetryErr" style="margin-top:8px">🔄 Retry</button></div>`;
          if ($('#btnDbRetryErr', sBox)) $('#btnDbRetryErr', sBox).onclick = loadDbStats;
        }
      }
      $('#btnRefreshDbStats', box).onclick = loadDbStats;
      $('#btnPurge24h', box).onclick = async () => {
        try { const r = await api('/admin/purge-chats', { method: 'POST' }); toast(r.message, 'ok'); loadDbStats(); } catch (er) { toast(er.message, 'err'); }
      };
      window.__reloadActiveView = () => loadDbStats().catch(() => { });
      loadDbStats();
    }

    async function renderWishesSection(box) {
      box.innerHTML = skel;
      try {
        const res = await api('/wishes');
        const wishes = res.wishes || [];
        const presets = res.presets || [];
        const yr = new Date().toISOString().slice(0, 4);
        const buildTpl = (t) => `🎉 *${t}* की हार्दिक शुभकामनाएँ!\n\n🙏 नमस्ते *{name}* जी ({course}),\n*Bal Bharti Coaching Centre (BBCC)* परिवार की ओर से आपको और आपके पूरे परिवार को *${t}* की ढेरों शुभकामनाएँ! ईश्वर आपको पढ़ाई और जीवन में अपार सफलता दें। ✨\n\n— *Santosh Sir & Jagannath Sir (BBCC Skill Hub)*\n🌐 https://balbharticoachingcenter.onrender.com/`;

        box.innerHTML = `<div class="card" style="border-color:rgba(245,197,66,.45)">
          <h3 style="margin:0 0 6px;color:var(--gold)">🎉 Festival Wish &amp; Auto-Poster (WhatsApp)</h3>
          <p class="mut" style="font-size:.78rem;margin:0 0 10px">यहाँ किसी भी त्योहार की तारीख चुनें — Template और <b>BBCC Festival Poster</b> अपने-आप बन जाएगा। तय तारीख को सुबह 08:00 बजे सभी छात्रों के WhatsApp पर Poster + Wish SMS चला जाएगा!</p>
          <form id="wishAddForm">
            <label>1. Festival Preset चुनें (या नीचे नया लिखें)</label>
            <select id="wishPresetSel" style="margin-bottom:8px">
              <option value="">-- Festival चुनकर Auto-Fill करें --</option>
              ${presets.map((p) => `<option value="${esc(p.title)}" data-mmdd="${esc(p.mmdd)}" data-sub="${esc(p.posterSub)}">${esc(p.title)} (${yr}-${p.mmdd})</option>`).join('')}
            </select>
            <div class="two">
              ${fld('title', '2. त्योहार का नाम *', '', 'text', 'id="wishTitleInp" required maxlength="100" placeholder="जैसे: Happy Holi"')}
              ${fld('date', '3. तारीख (Date) *', `${yr}-01-01`, 'date', 'id="wishDateInp" required')}
            </div>
            ${fld('posterSub', 'Poster Subtitle (English)', 'WARM WISHES FROM BAL BHARTI COACHING CENTRE', 'text', 'id="wishSubInp" maxlength="120"')}
            <label>4. Auto-Generated Wish Template (<code>{name}</code>, <code>{course}</code>, <code>{roll}</code>)</label>
            <textarea name="template" id="wishTplInp" rows="5" required maxlength="2000"></textarea>
            <div style="display:flex;gap:8px;flex-wrap:wrap">
              <button type="submit" class="btn">💾 Festival Wish Save करें</button>
              <button type="button" class="btn ghost" id="btnWishPosterPrev">🖼️ Poster Preview देखें</button>
            </div>
          </form>
        </div>
        <div class="card">
          <h3 style="margin:0 0 8px">📅 Scheduled Festival Wishes (${wishes.length})</h3>
          ${wishes.map((w) => `<div style="border-top:1px solid var(--line);padding:10px 0;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
            <div style="min-width:0;flex:1">
              <b>🎉 ${esc(w.title)}</b> <span class="tag ${w.lastSentDate === w.date ? 'open' : ''}">${esc(w.date)}</span>
              ${w.lastSentDate ? `<small class="mut"> • Sent: ${w.lastSentCount || 0} (${esc(w.lastSentDate)})</small>` : ''}
              <div class="mut" style="font-size:.74rem;margin-top:2px">${esc(String(w.template || '').slice(0, 110))}...</div>
            </div>
            <div style="display:flex;gap:5px;flex-wrap:wrap">
              <button type="button" class="btn ghost sm" data-wish-prev="${esc(w.id)}">🖼️</button>
              <button type="button" class="btn sm owa-btn" data-wish-send="${esc(w.id)}">📤 Send Now</button>
              <button type="button" class="btn red sm" data-wish-del="${esc(w.id)}">🗑️</button>
            </div>
          </div>`).join('')}
        </div>`;

        const tInp = $('#wishTitleInp', box), dInp = $('#wishDateInp', box), sInp = $('#wishSubInp', box), tplInp = $('#wishTplInp', box);
        $('#wishPresetSel', box).onchange = (e) => {
          const opt = e.target.selectedOptions[0];
          if (!opt || !opt.value) return;
          tInp.value = opt.value;
          if (opt.dataset.mmdd) dInp.value = `${yr}-${opt.dataset.mmdd}`;
          if (opt.dataset.sub) sInp.value = opt.dataset.sub;
          tplInp.value = buildTpl(opt.value);
        };
        tInp.oninput = () => { if (!tplInp.dataset.edited) tplInp.value = buildTpl(tInp.value || 'Happy Festival'); };
        tplInp.oninput = () => { tplInp.dataset.edited = '1'; };

        const openPoster = async (title, date, posterSub) => {
          const r = await api('/wishes/poster-preview', { method: 'POST', body: { title, date, posterSub } });
          sheet(`<h3>🖼️ Festival Poster Preview</h3><img src="${r.dataUrl}" style="width:100%;border-radius:14px;border:2px solid var(--gold)">`);
        };
        $('#btnWishPosterPrev', box).onclick = () => openPoster(tInp.value || 'Happy Festival', dInp.value, sInp.value);
        $('#wishAddForm', box).onsubmit = async (e) => {
          e.preventDefault();
          try {
            await api('/wishes', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) });
            toast('Festival Wish सेव हो गया ✅', 'ok');
            renderWishesSection(box);
          } catch (err) { toast(err.message, 'err'); }
        };
        box.querySelectorAll('[data-wish-prev]').forEach((b) => {
          b.onclick = () => {
            const w = wishes.find((x) => x.id === b.dataset.wishPrev);
            if (w) openPoster(w.title, w.date, w.posterSub);
          };
        });
        box.querySelectorAll('[data-wish-send]').forEach((b) => {
          b.onclick = async () => {
            if (!confirm('क्या इस Festival का Poster + Wish SMS अभी सभी सक्रिय WhatsApp यूज़र्स को भेजें?')) return;
            b.disabled = true; b.textContent = '⏳...';
            try {
              const r = await api('/wishes/' + encodeURIComponent(b.dataset.wishSend) + '/send-now', { method: 'POST', body: {} });
              toast(`Poster + Wish Sent: ${r.sent}, Failed: ${r.failed} ✅`, 'ok');
              renderWishesSection(box);
            } catch (err) { toast(err.message, 'err'); b.disabled = false; b.textContent = '📤 Send Now'; }
          };
        });
        box.querySelectorAll('[data-wish-del]').forEach((b) => {
          b.onclick = async () => {
            if (!confirm('यह Festival Wish हटाएँ?')) return;
            await api('/wishes/' + encodeURIComponent(b.dataset.wishDel), { method: 'DELETE' });
            toast('हटाया गया', 'ok');
            renderWishesSection(box);
          };
        });
      } catch (er) { box.innerHTML = `<div class="empty">${esc(er.message)}</div>`; }
    }

  async function vOpenWa(v) {
    v = v || $('#view');
    if (!S.user || !['admin', 'director'].includes(S.user.role)) {
      v.innerHTML = '<div class="page"><div class="card"><h3>🔒 अनुमति नहीं</h3></div></div>';
      return;
    }
    const isAdm = S.user.role === 'admin';
    const hashQ = (location.hash.split('?')[1] || '');
    const reqTab = new URLSearchParams(hashQ).get('tab');
    let owaTab = ['chat', 'due', 'classalert', 'adminwa'].includes(reqTab) ? reqTab : 'chat';
    let activeJid = '';
    v.innerHTML = `<div class="page"><h2>💬 OpenWA WhatsApp Business <span class="live-dot">● 24×7 Auto</span></h2>${skel}</div>`;
    let pollTimer = null;
    const stopPoll = () => { if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; } };

    const previewTpl = (tpl, sample) => {
      const r = sample || { name: 'Rahul Kumar', roll: 'BBCC-101', course: '10th Crash', offlineDueFee: 500, offlineDueNote: 'Monthly Fee' };
      return String(tpl || '')
        .replace(/\{name\}/gi, r.name || 'Student')
        .replace(/\{roll\}/gi, r.roll || '-')
        .replace(/\{course\}/gi, r.course || 'BBCC')
        .replace(/\{due\}/gi, String(r.offlineDueFee ?? r.due ?? 500))
        .replace(/\{note\}/gi, r.offlineDueNote || r.note || 'Coaching Fee')
        .replace(/\{date\}/gi, new Date().toISOString().slice(0, 10));
    };

    const loadOpenWa = async () => {
      stopPoll();
      const [st, auto, chatData, staffAcc, clsRes] = await Promise.all([
        api('/openwa/status').catch((e) => ({ ok: false, mode: 'builtin', state: 'disconnected', err: e.message })),
        api('/openwa/automation').catch(() => ({ dueSchedule: { enabled: false, bhartiAutoReplyEnabled: true, notifyOnEvents: true, times: ['09:00', '18:00'], frequency: 'daily', template: '' }, dueStudents: [], allStudents: [], campaigns: [], groups: [] })),
        api('/openwa/chats').catch(() => ({ chats: [], groups: [] })),
        api('/openwa/staff-access').catch(() => ({ permsMeta: [], config: { adminNumber: '', directorNumber: '', staffList: [] } })),
        api('/openwa/class-schedules').catch(() => ({ schedules: [], defaults: { onTemplate: '', offTemplate: '' } }))
      ]);
      const classSchedules = clsRes.schedules || [];
      const clsDefs = clsRes.defaults || { onTemplate: '', offTemplate: '' };
      const staffCfg = staffAcc.config || { adminNumber: '', directorNumber: '', staffList: [] };
      const permsMeta = staffAcc.permsMeta || [];
      if (!document.body.contains(v)) return;
      const isExt = st.mode === 'external' && st.dashboardUrl && st.dashboardUrl !== '#/openwa';
      const dueCfg = auto.dueSchedule || {};
      const dueStudents = auto.dueStudents || [];
      const allStudents = auto.allStudents || [];
      const campaigns = auto.campaigns || [];
      const mobileChats = chatData.chats || [];
      const waGroups = (chatData.groups && chatData.groups.length ? chatData.groups : (auto.groups || []));
      if (!activeJid && mobileChats.length) activeJid = mobileChats[0].jid;
      const stLbl = st.reachable
        ? `🟢 Online • ${st.phone ? '+' + esc(st.phone) : esc(st.name || 'WhatsApp Ready')}`
        : (st.state === 'qr' ? '📷 QR तैयार है — स्कैन करें' : (st.state === 'connecting' ? '⏳ कनेक्ट हो रहा है...' : '⚪ Disconnected — QR स्कैन करें'));

      v.innerHTML = `<div class="page dash-desktop">
        ${staffTopbarHtml('💬 OpenWA WhatsApp Business', 'QR कनेक्ट, लाइव चैट, Auto Fee Reminder, Class ON/OFF अलर्ट और Admin/Director कंट्रोल', '<a class="btn ghost sm" href="#/dash">← Dashboard</a>')}
        <div class="owa-shell">
          <div class="owa-topbar">
            <div class="owa-brand">
              <div class="owa-av">💬</div>
              <div style="min-width:0">
                <b style="display:block;color:#e9edef;font-size:.98rem">BBCC WhatsApp Gateway</b>
                <small style="color:${st.reachable ? '#25d366' : '#8696a0'};font-size:.74rem">${stLbl}${auto.istNow ? ' • IST ' + esc(auto.istNow.time) : ''}</small>
              </div>
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">
              ${!isExt && !st.reachable ? '<button type="button" class="btn sm owa-btn" id="btnOwaConnect">📲 QR Connect</button>' : ''}
              ${!isExt && st.state !== 'disconnected' ? '<button type="button" class="btn red sm" id="btnOwaDisconnect">🔌 Logout</button>' : ''}
              ${isExt ? `<a class="btn sm owa-btn" href="${esc(st.dashboardUrl)}" target="_blank" rel="noopener noreferrer">OpenWA ↗</a>` : ''}
              <a class="btn ghost sm" href="#/dash">← Back</a>
            </div>
          </div>

          <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;padding:8px 12px;background:#111b21;border-bottom:1px solid #222e35">
            <label style="display:flex;align-items:center;gap:6px;font-size:.76rem;color:#e9edef;margin:0;cursor:pointer">
              <input type="checkbox" id="chkBhartiWaReply" ${dueCfg.bhartiAutoReplyEnabled !== false ? 'checked' : ''} style="width:15px;height:15px;margin:0;accent-color:#25d366">
              <span>🤖 BHARTI Auto-Reply (आने वाले WhatsApp SMS का जवाब)</span>
            </label>
            <label style="display:flex;align-items:center;gap:6px;font-size:.76rem;color:#e9edef;margin:0;cursor:pointer">
              <input type="checkbox" id="chkWaNotifAlerts" ${dueCfg.notifyOnEvents !== false ? 'checked' : ''} style="width:15px;height:15px;margin:0;accent-color:#25d366">
              <span>🔔 Email के साथ WhatsApp Alerts भी भेजें</span>
            </label>
          </div>

          <div class="owa-tabs">
            <button type="button" class="${owaTab === 'chat' ? 'on' : ''}" data-owa-tab="chat">💬 Mobile Chats (${mobileChats.length}) &amp; QR</button>
            <button type="button" class="${owaTab === 'due' ? 'on' : ''}" data-owa-tab="due">💰 Due Fee Auto (${dueStudents.length})</button>
            <button type="button" class="${owaTab === 'classalert' ? 'on' : ''}" data-owa-tab="classalert">🏫 Class Alert Tab (${classSchedules.length})</button>
            <button type="button" class="${owaTab === 'adminwa' ? 'on' : ''}" data-owa-tab="adminwa">🛡️ Admin &amp; Staff Numbers</button>
          </div>

          <div class="owa-pane">
            <!-- TAB 1: Mobile WhatsApp Chats + QR -->
            <div id="owaPaneChat" style="display:${owaTab === 'chat' ? 'block' : 'none'}">
              ${st.qrDataUrl ? `<div class="owa-card" style="text-align:center;background:#fff;color:#0f172a;max-width:300px;margin:0 auto 12px">
                <img src="${esc(st.qrDataUrl)}" alt="WhatsApp QR" style="width:230px;height:230px;display:block;margin:0 auto">
                <div style="font-size:.78rem;font-weight:700;margin-top:6px">WhatsApp → Linked Devices → Link a Device से स्कैन करें</div>
              </div>` : ''}
              <div class="owa-split">
                <div>
                  <div style="display:flex;gap:6px;margin-bottom:8px">
                    <input id="owaChatSearch" type="search" placeholder="🔍 Chat / Group खोजें..." style="margin:0;padding:7px 10px;font-size:.8rem;background:#202c33;border-color:#2a3942;color:#e9edef">
                    <button type="button" class="btn sm owa-btn" id="btnOwaRefreshChats" title="Refresh Chats">🔄</button>
                  </div>
                  <div class="owa-chat-list" id="owaChatList">
                    ${mobileChats.length ? mobileChats.map((c) => `<div class="owa-chat-row ${c.jid === activeJid ? 'on' : ''}" data-owa-jid="${esc(c.jid)}" data-search="${esc((c.name + ' ' + c.phone).toLowerCase())}">
                      <div class="owa-chat-av">${c.isAnnounce ? '📢' : (c.isGroup ? '👥' : esc(init(c.name || c.phone)))}</div>
                      <div style="min-width:0;flex:1">
                        <div style="display:flex;justify-content:space-between;gap:6px">
                          <b style="font-size:.82rem;color:#e9edef;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(c.name || c.phone)}</b>
                          ${c.unread > 0 ? `<span style="background:#25d366;color:#051b11;border-radius:99px;padding:1px 6px;font-size:.66rem;font-weight:800">${c.unread}</span>` : ''}
                        </div>
                        <div class="mut" style="font-size:.72rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(c.lastMsg || (c.isGroup ? 'Group / Community' : c.phone))}</div>
                      </div>
                    </div>`).join('') : '<div class="mut" style="padding:18px;text-align:center;font-size:.8rem">QR स्कैन होते ही आपके मोबाइल की सभी WhatsApp चैट व ग्रुप्स यहाँ दिखेंगी।</div>'}
                  </div>
                </div>
                <div class="owa-card" style="margin:0;display:flex;flex-direction:column">
                  <div style="display:flex;justify-content:space-between;align-items:center;padding-bottom:8px;border-bottom:1px solid #2a3942;margin-bottom:8px">
                    <b id="owaActiveTitle" style="color:#e9edef">${esc((mobileChats.find((x) => x.jid === activeJid)?.name) || 'नया WhatsApp संदेश')}</b>
                    <small class="mut">${st.pacing ? `🛡️ ${st.pacing.sentToday}/${st.pacing.dailyCap}` : ''}</small>
                  </div>
                  <div class="owa-msgs-box" id="owaMsgsBox">
                    <div class="mut" style="text-align:center;margin:auto;font-size:.8rem">चैट देखने के लिए बाईं तरफ़ से किसी नाम/ग्रुप पर क्लिक करें, या नीचे नंबर डालकर नया संदेश भेजें।</div>
                  </div>
                  <form id="owaSendForm" style="display:flex;flex-direction:column;gap:6px">
                    <input id="owaSendTo" name="to" value="${esc(activeJid)}" placeholder="मोबाइल नंबर (10 अंक) या चुना हुआ Chat" style="margin:0;padding:7px 10px;font-size:.8rem;background:#111b21;border-color:#2a3942;color:#e9edef" required>
                    <div style="display:flex;gap:6px">
                      <input id="owaQuickTxt" name="text" required maxlength="2000" placeholder="WhatsApp संदेश लिखें..." style="flex:1;margin:0;background:#2a3942;border:0;color:#e9edef">
                      <button type="submit" class="btn sm owa-btn" id="btnOwaSend">📨 Send</button>
                    </div>
                  </form>
                </div>
              </div>
              ${isAdm ? `<details class="owa-card" style="margin-top:10px">
                <summary style="cursor:pointer;font-weight:700;color:#25d366">⚙️ बाहरी OpenWA Server URL (वैकल्पिक)</summary>
                <form id="owaCfgForm" style="margin-top:10px">
                  ${fld('baseUrl', 'External OpenWA URL (खाली छोड़ें तो इसी ऐप में चलेगा)', isExt ? st.dashboardUrl : '', 'url', 'placeholder="https://..."')}
                  <div class="two">${fld('sessionId', 'Session Name', st.sessionId || 'default', 'text', 'maxlength="60"')}${fld('apiKey', 'API Key', '', 'password', 'placeholder="owa_k1_..."')}</div>
                  <button type="submit" class="btn ghost block">💾 Save</button>
                </form>
              </details>` : ''}
            </div>

            <!-- TAB 2: Due Fee Daily Auto-Schedule & Template -->
            <div id="owaPaneDue" style="display:${owaTab === 'due' ? 'block' : 'none'}">
              <div class="owa-card">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:8px">
                  <div>
                    <b style="color:#25d366">⏰ Due Fee Auto-WhatsApp Schedule (24×7 Background)</b>
                    <div class="mut" style="font-size:.74rem">वेबसाइट खुली हो या बंद — तय समय (IST) पर सभी बकाया छात्रों को अपने-आप WhatsApp जाएगा</div>
                  </div>
                  ${dueCfg.lastSummary ? `<span class="tag open">${esc(dueCfg.lastSummary)}</span>` : ''}
                </div>
                <form id="owaDueForm">
                  <label style="display:flex;align-items:center;gap:8px;padding:8px 10px;border-radius:10px;background:#111b21;border:1px solid #2a3942;margin-bottom:10px;cursor:pointer">
                    <input type="checkbox" name="enabled" value="1" ${dueCfg.enabled ? 'checked' : ''} style="width:18px;height:18px;margin:0;accent-color:#25d366">
                    <span><b>Auto Due-Fee WhatsApp चालू करें</b></span>
                  </label>
                  <div class="two">
                    ${fld('times', 'Daily भेजने का समय (IST, comma से कई समय लिखें) *', (dueCfg.times || ['09:00', '18:00']).join(', '), 'text', 'required placeholder="09:00, 18:00"')}
                    <div>
                      <label>कितने दिन में भेजें</label>
                      <select name="frequency">
                        <option value="daily" ${dueCfg.frequency === 'daily' ? 'selected' : ''}>📅 रोज़ (Daily)</option>
                        <option value="every_2_days" ${dueCfg.frequency === 'every_2_days' ? 'selected' : ''}>📆 हर 2 दिन में</option>
                        <option value="weekly" ${dueCfg.frequency === 'weekly' ? 'selected' : ''}>🗓️ हर सोमवार (Weekly)</option>
                      </select>
                    </div>
                  </div>
                  <label>📝 Message Template बनाएँ (क्लिक करके variable जोड़ें):</label>
                  <div class="owa-chips" data-chip-target="#owaDueTpl">
                    <button type="button" class="owa-chip" data-ins="{name}">+ {name}</button>
                    <button type="button" class="owa-chip" data-ins="{roll}">+ {roll}</button>
                    <button type="button" class="owa-chip" data-ins="{course}">+ {course}</button>
                    <button type="button" class="owa-chip" data-ins="{due}">+ {due}</button>
                    <button type="button" class="owa-chip" data-ins="{note}">+ {note}</button>
                    <button type="button" class="owa-chip" data-ins="{date}">+ {date}</button>
                  </div>
                  <textarea id="owaDueTpl" name="template" rows="5" required maxlength="2000">${esc(dueCfg.template || '')}</textarea>
                  <div style="display:flex;flex-direction:column;padding:10px;border-radius:10px;background:#0b141a;border:1px solid #222e35;margin-bottom:10px">
                    <small class="mut" style="margin-bottom:4px">👁️ WhatsApp Preview:</small>
                    <div class="owa-bubble-out" id="owaDuePreview">${esc(previewTpl(dueCfg.template, dueStudents[0]))}<div class="owa-bubble-meta"><span>09:00</span><span style="color:#53bdeb">✓✓</span></div></div>
                  </div>
                  <div class="two">
                    <button type="submit" class="btn owa-btn">💾 Schedule &amp; Template Save</button>
                    <button type="button" class="btn ghost" id="btnDueSendNow">🚀 अभी सभी Due (${dueStudents.length}) को भेजें</button>
                  </div>
                </form>
              </div>

              <div class="owa-card">
                <h3 style="margin:0 0 8px">🎓 बकाया फीस वाले Students (${dueStudents.length})</h3>
                <div class="owa-stu-list">
                  ${dueStudents.length ? dueStudents.map((stItem) => `<div class="owa-stu-item">
                    <div style="min-width:0">
                      <b>${esc(stItem.name)}</b> <small class="mut">(${esc(stItem.roll || '-')})</small>
                      <div class="mut" style="font-size:.72rem">📱 ${esc(stItem.phone || 'No Phone')} • बकाया: <b style="color:#fca5a5">₹${stItem.offlineDueFee}</b></div>
                    </div>
                    <button type="button" class="btn sm owa-btn" data-due-one="${esc(stItem.id)}">📤 Send</button>
                  </div>`).join('') : '<div class="mut" style="padding:12px;text-align:center">✅ अभी किसी भी Student पर बकाया फीस नहीं है।</div>'}
                </div>
              </div>
            </div>

            <!-- TAB 3: Admin, Director & Staff WhatsApp Numbers + Granular Permissions -->
            <div id="owaPaneAdminwa" style="display:${owaTab === 'adminwa' ? 'block' : 'none'}">
              <div class="owa-card">
                <h3 style="margin:0 0 6px;color:#25d366">🛡️ WhatsApp से Admin Control (Admin, Director &amp; Staff Numbers)</h3>
                <p class="mut" style="font-size:.76rem;margin:0 0 10px">यहाँ जो भी नंबर सेव होंगे, उन नंबरों से कनेक्टेड WhatsApp पर <b>"Hi"</b> लिखते ही BHARTI काम की पूरी लिस्ट (बटन जैसा मेनू) भेजेगी — और आप चैट से ही <b>Student List, New Admission, PDF Unlock, Block, Raw Data, Reminder, Group Schedule और Bill Photo</b> करा सकते हैं!</p>
                <form id="owaMainNumsForm">
                  <div class="two">
                    ${fld('adminNumber', '👑 Admin WhatsApp Number (10 अंक)', staffCfg.adminNumber || '', 'tel', 'maxlength="10" placeholder="9876543210"')}
                    ${fld('directorNumber', '👔 Director WhatsApp Number (10 अंक)', staffCfg.directorNumber || '', 'tel', 'maxlength="10" placeholder="9123456789"')}
                  </div>
                  ${isAdm ? `${fld('guestAdminCode', '🔐 किसी भी Unknown Number से Admin Login Code (1 min no-reply / 2 min idle पर Auto-Expire)', staffCfg.guestAdminCode || '', 'text', 'maxlength="32" placeholder="जैसे: BBCC786"')}` : ''}
                  ${(isAdm || user.role === 'director') ? '<div style="display:flex;gap:8px;flex-wrap:wrap"><button type="submit" class="btn sm owa-btn">💾 Admin / Director Number Save करें</button><button type="button" class="btn ghost sm" data-test-adm-dir>📲 दोनों को Test SMS भेजें</button><button type="button" class="btn ghost sm" data-send-pending-enq>📩 Enquiries WA पर भेजें</button></div>' : '<div class="mut" style="font-size:.76rem">🔒 नंबर व अधिकार बदलने की अनुमति सिर्फ Admin/Director को है।</div>'}
                </form>
              </div>

              ${isAdm ? `<div class="owa-card">
                <h3 style="margin:0 0 8px">➕ अन्य नंबर, Role व WhatsApp Permissions जोड़ें</h3>
                <form id="owaAddStaffNumForm">
                  <div class="two">
                    ${fld('name', 'व्यक्ति का नाम *', '', 'text', 'required maxlength="60" placeholder="जैसे: Vikash Sir"')}
                    ${fld('phone', 'WhatsApp Number (10 अंक) *', '', 'tel', 'required maxlength="10" placeholder="9876543210"')}
                  </div>
                  <label>Role चुनें</label>
                  <select name="role">
                    <option value="director">👔 Director</option>
                    <option value="teacher">👨‍🏫 Teacher</option>
                    <option value="staff">🛠️ Staff / Operator</option>
                    <option value="admin">👑 Co-Admin</option>
                  </select>
                  <label style="margin-top:6px">✅ इस नंबर को WhatsApp चैट से क्या-क्या करने की अनुमति हो?</label>
                  <div class="perm-grid" style="margin:6px 0 10px">
                    ${permsMeta.map((pm) => `<label class="perm-chk"><input type="checkbox" name="perm_${esc(pm.key)}" value="1" checked><span>${esc(pm.label)}</span></label>`).join('')}
                  </div>
                  <button type="submit" class="btn block owa-btn">➕ Staff WhatsApp Number जोड़ें</button>
                </form>
              </div>` : ''}

              <div class="owa-card">
                <h3 style="margin:0 0 8px">📋 Authorized WhatsApp Numbers (${(staffCfg.staffList || []).length})</h3>
                ${(staffCfg.staffList || []).length ? (staffCfg.staffList || []).map((stMem, idx) => `<div style="border-top:1px solid #2a3942;padding:10px 0">
                  <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
                    <div>
                      <b>${esc(stMem.name)}</b> <span class="tag">${esc(stMem.role.toUpperCase())}</span> • <span style="color:#25d366">${esc(stMem.phone)}</span>
                    </div>
                    ${isAdm ? `<div style="display:flex;gap:6px;align-items:center">
                      <label style="display:flex;align-items:center;gap:4px;font-size:.76rem;margin:0;cursor:pointer"><input type="checkbox" data-wa-st-active="${idx}" ${stMem.active !== false ? 'checked' : ''} style="width:15px;height:15px;margin:0"> Active</label>
                      <button type="button" class="btn red sm" data-wa-st-del="${idx}">🗑️</button>
                    </div>` : ''}
                  </div>
                  <div class="perm-grid" style="margin-top:8px">
                    ${permsMeta.map((pm) => `<label class="perm-chk" style="padding:5px 8px;font-size:.74rem"><input type="checkbox" data-wa-st-perm="${idx}:${esc(pm.key)}" ${stMem.permissions && stMem.permissions[pm.key] ? 'checked' : ''} ${isAdm ? '' : 'disabled'}><span>${esc(pm.label)}</span></label>`).join('')}
                  </div>
                </div>`).join('') : '<div class="mut" style="font-size:.8rem">अभी कोई अतिरिक्त Staff WhatsApp Number नहीं जोड़ा गया है।</div>'}
              </div>
            </div>

            <!-- TAB 6: Daily Class Group/Community Schedule (30m & 10m ON / OFF Confirmation) -->
            <div id="owaPaneClassalert" style="display:${owaTab === 'classalert' ? 'block' : 'none'}">
              <div class="owa-card">
                <h3 style="margin:0 0 6px;color:#25d366">👑 Admin व 👔 Director WhatsApp Number</h3>
                <p class="mut" style="font-size:.76rem;margin:0 0 8px">इन दोनों नंबरों पर रोज़ क्लास से पहले <b>ON / OFF</b> पूछने वाला SMS और Test SMS जाएगा। ${!staffCfg.directorNumber ? '<span style="color:#ff8a80;font-weight:700">⚠️ अभी Director Number सेव नहीं है!</span>' : ''}</p>
                <form id="owaClsNumsForm">
                  <div class="two">
                    ${fld('adminNumber', '👑 Admin WhatsApp Number (10 अंक)', staffCfg.adminNumber || '', 'tel', 'maxlength="10" placeholder="9876543210"')}
                    ${fld('directorNumber', '👔 Director WhatsApp Number (10 अंक)', staffCfg.directorNumber || '', 'tel', 'maxlength="10" placeholder="9123456789"')}
                  </div>
                  ${isAdm ? `${fld('guestAdminCode', '🔐 किसी भी Unknown Number से Admin Login Code (1 min no-reply / 2 min idle पर Auto-Expire)', staffCfg.guestAdminCode || '', 'text', 'maxlength="32" placeholder="जैसे: BBCC786"')}` : ''}
                  ${(isAdm || user.role === 'director') ? '<div style="display:flex;gap:8px;flex-wrap:wrap"><button type="submit" class="btn sm owa-btn">💾 Admin / Director Number Save करें</button><button type="button" class="btn ghost sm" data-test-adm-dir>📲 दोनों को Test SMS भेजें</button><button type="button" class="btn ghost sm" data-send-pending-enq>📩 Enquiries WA पर भेजें</button></div>' : ''}
                </form>
              </div>
              <div class="owa-card">
                <h3 style="margin:0 0 6px;color:#25d366">🏫 Daily Class Group / Community Alert Setting</h3>
                <p class="mut" style="font-size:.76rem;margin:0 0 10px">यहाँ रोज़ की क्लास का समय सेट करें। सेव करते ही Admin/Director को <b>Test SMS</b> जाएगा। रोज़ क्लास से पहले Admin व Director से <b>ON / OFF</b> पूछा जाएगा: <b>ON</b> बोलने पर ठीक <b>30 मिनट पहले</b> और <b>10 मिनट पहले</b> कक्षा सूचना जाएगी, और <b>OFF</b> बोलने पर अवकाश सूचना जाएगी।</p>
                <form id="owaClsForm">
                  ${(() => {
                    const clsSessions = [...new Set(['2026-2027', '2027-2028', ...allStudents.map((s) => String(s.sessionYear || '').trim()).filter(Boolean)])].sort();
                    const clsCourses = [...new Set([...COURSE_LIST, ...allStudents.map((s) => String(s.course || '').trim()).filter(Boolean)])];
                    return `
                  <label>1. कहाँ भेजना है? (Target: WhatsApp Group या Class Students) *</label>
                  <select name="targetType" id="owaClsTargetType" required>
                    <option value="group">👥 WhatsApp Group / Community में</option>
                    <option value="class_students">🎓 Selected Class के Students को (WA + App Push)</option>
                    <option value="both">🚀 दोनों (Group + Class Students)</option>
                  </select>
                  <div id="owaClsGroupWrap">
                    <label>👥 Community या Group चुनें</label>
                    <select name="groupJid" id="owaClsGroup">
                      <option value="">-- Group / Community चुनें --</option>
                      ${waGroups.map((g) => `<option value="${esc(g.id)}" data-gname="${esc(g.name)}">${g.isCommunityAnnounce ? '📢 [Community] ' : '👥 '}${esc(g.name)}</option>`).join('')}
                    </select>
                  </div>
                  <div class="two">
                    <div>
                      <label>2. Select Session *</label>
                      <select name="sessionYear" id="owaClsSession">
                        <option value="">All Sessions</option>
                        ${clsSessions.map((y) => `<option value="${esc(y)}">${esc(y)}</option>`).join('')}
                      </select>
                    </div>
                    <div>
                      <label>3. Select Class / Course *</label>
                      <select name="batchName" id="owaClsCourse" required>
                        <option value="">-- Class चुनें --</option>
                        ${clsCourses.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}
                      </select>
                    </div>
                  </div>
                  <div class="two">
                    ${fld('classTime', '4. Select Class Timing (IST) *', '08:00', 'time', 'required')}
                    ${fld('adminAskTime', '5. 👑 Admin & Director Reminder Timing (IST) *', '07:15', 'time', 'required')}
                  </div>
                  <label>6. ⏰ Send Group / Class Students Reminder Timing (2 से 3 Time चुनें)</label>
                  <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:8px">
                    <div><small class="mut">Time 1 *</small><input type="time" name="remTime1" value="07:30" required style="margin:2px 0 0"></div>
                    <div><small class="mut">Time 2</small><input type="time" name="remTime2" value="07:50" style="margin:2px 0 0"></div>
                    <div><small class="mut">Time 3 (Optional)</small><input type="time" name="remTime3" value="" style="margin:2px 0 0"></div>
                  </div>`;
                  })()}
                  <label>📢 कक्षा सूचना (ON Template)</label>
                  <textarea name="onTemplate" rows="4" required maxlength="2500">${esc(clsDefs.onTemplate || '')}</textarea>
                  <label>🚫 अवकाश सूचना (OFF Template)</label>
                  <textarea name="offTemplate" rows="3" required maxlength="2500">${esc(clsDefs.offTemplate || '')}</textarea>
                  <label>📵 जवाब न मिलने पर SMS Template (No-Reply Fallback)</label>
                  <textarea name="pendingTemplate" rows="4" required maxlength="2500">${esc(clsDefs.pendingTemplate || '')}</textarea>
                  <button type="submit" class="btn block owa-btn" id="btnSaveClsSched">💾 Daily Class Schedule Set &amp; Test SMS भेजें</button>
                </form>
              </div>

              <div class="owa-card">
                <h3 style="margin:0 0 8px">📋 Active Class Schedules (${classSchedules.length})</h3>
                ${classSchedules.length ? classSchedules.map((cs) => {
                  const stToday = cs.todayStatusDate === (auto.istNow && auto.istNow.date) ? (cs.todayStatus || 'pending') : 'pending';
                  const remTxt = (Array.isArray(cs.reminderTimes) && cs.reminderTimes.length)
                    ? cs.reminderTimes.join(', ')
                    : (Array.isArray(cs.reminderMinutes) && cs.reminderMinutes.length ? cs.reminderMinutes : [30, 10]).map((m) => m + 'm पहले').join(', ');
                  const askTxt = cs.adminAskTime ? `👑 ${cs.adminAskTime}` : `👑 ${cs.askBeforeMinutes || 45}m पहले`;
                  return `<div style="border-top:1px solid #2a3942;padding:10px 0;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
                    <div style="min-width:0;flex:1">
                      <b>${esc(cs.batchName)}</b> ${cs.sessionYear ? `<small class="mut">(${esc(cs.sessionYear)})</small>` : ''} <span class="tag ${stToday === 'on' ? 'open' : (stToday === 'off' ? 'off' : '')}">${stToday.toUpperCase()}</span>
                      <div class="mut" style="font-size:.74rem">🎯 ${esc(cs.targetType === 'class_students' ? 'Class Students' : (cs.targetType === 'both' ? 'Group + Students' : (cs.groupName || 'Group')))} • 🕒 रोज़ ${esc(cs.classTime)} IST • ${esc(askTxt)} • ⏰ ${esc(remTxt)}</div>
                    </div>
                    <div style="display:flex;gap:5px;flex-wrap:wrap">
                      <button type="button" class="btn sm owa-btn" data-cls-act="${esc(cs.id)}:on">✅ ON</button>
                      <button type="button" class="btn ghost sm" data-cls-act="${esc(cs.id)}:off">🚫 OFF</button>
                      <button type="button" class="btn ghost sm" data-cls-edit="${esc(cs.id)}">✏️ Edit</button>
                      <button type="button" class="btn red sm" data-cls-del="${esc(cs.id)}">🗑️</button>
                    </div>
                  </div>`;
                }).join('') : '<div class="mut" style="font-size:.8rem">अभी कोई Daily Class Schedule सेट नहीं है।</div>'}
              </div>
            </div>
          </div>
        </div>
      </div>`;

      const paintSelectedChat = async (jid) => {
        activeJid = jid;
        v.querySelectorAll('[data-owa-jid]').forEach((r) => r.classList.toggle('on', r.dataset.owaJid === jid));
        if ($('#owaSendTo', v)) $('#owaSendTo', v).value = jid;
        const box = $('#owaMsgsBox', v);
        if (!jid || !box) return;
        try {
          const r = await api('/openwa/chats/' + encodeURIComponent(jid));
          const ch = r.chat;
          if (!ch) return;
          if ($('#owaActiveTitle', v)) $('#owaActiveTitle', v).textContent = ch.name || ch.phone || jid;
          const msgs = ch.messages || [];
          box.innerHTML = msgs.length ? msgs.map((m) => `<div class="${m.fromMe ? 'owa-bubble-out' : 'owa-bubble-in'}">
            ${!m.fromMe && ch.isGroup ? `<b style="display:block;font-size:.7rem;color:#25d366;margin-bottom:2px">${esc(m.senderName || 'Member')}</b>` : ''}
            ${esc(m.text)}
            <div class="owa-bubble-meta"><span>${new Date(m.ts || Date.now()).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}</span>${m.fromMe ? '<span style="color:#53bdeb">✓✓</span>' : ''}</div>
          </div>`).join('') : '<div class="mut" style="margin:auto;font-size:.8rem">इस चैट में अभी कोई संदेश लोड नहीं हुआ है।</div>';
          box.scrollTop = box.scrollHeight;
        } catch { }
      };
      if (activeJid) paintSelectedChat(activeJid);
      v.querySelectorAll('[data-owa-jid]').forEach((r) => { r.onclick = () => paintSelectedChat(r.dataset.owaJid); });
      if ($('#owaChatSearch', v)) $('#owaChatSearch', v).oninput = () => {
        const q = $('#owaChatSearch', v).value.trim().toLowerCase();
        v.querySelectorAll('[data-owa-jid]').forEach((r) => { r.style.display = !q || (r.dataset.search || '').includes(q) ? 'flex' : 'none'; });
      };
      if ($('#btnOwaRefreshChats', v)) $('#btnOwaRefreshChats', v).onclick = () => loadOpenWa();
      bindLeftDrawerBtns(v);

      const saveToggles = async () => {
        try {
          await api('/openwa/due-schedule', {
            method: 'POST',
            body: {
              bhartiAutoReplyEnabled: Boolean($('#chkBhartiWaReply', v)?.checked),
              notifyOnEvents: Boolean($('#chkWaNotifAlerts', v)?.checked)
            }
          });
          toast('WhatsApp Automation सेटिंग सेव ✅', 'ok');
        } catch (err) { toast(err.message, 'err'); }
      };
      if ($('#chkBhartiWaReply', v)) $('#chkBhartiWaReply', v).onchange = saveToggles;
      if ($('#chkWaNotifAlerts', v)) $('#chkWaNotifAlerts', v).onchange = saveToggles;

      const showOwaTab = (t) => {
        owaTab = t;
        v.querySelectorAll('[data-owa-tab]').forEach((b) => b.classList.toggle('on', b.dataset.owaTab === t));
        if ($('#owaPaneChat', v)) $('#owaPaneChat', v).style.display = t === 'chat' ? 'block' : 'none';
        if ($('#owaPaneDue', v)) $('#owaPaneDue', v).style.display = t === 'due' ? 'block' : 'none';
        if ($('#owaPaneAdminwa', v)) $('#owaPaneAdminwa', v).style.display = t === 'adminwa' ? 'block' : 'none';
        if ($('#owaPaneClassalert', v)) $('#owaPaneClassalert', v).style.display = t === 'classalert' ? 'block' : 'none';
      };
      v.querySelectorAll('[data-owa-tab]').forEach((b) => { b.onclick = () => showOwaTab(b.dataset.owaTab); });

      v.querySelectorAll('.owa-chips').forEach((bar) => {
        const targetSel = bar.dataset.chipTarget;
        bar.querySelectorAll('[data-ins]').forEach((ch) => {
          ch.onclick = () => {
            const ta = $(targetSel, v);
            if (!ta) return;
            const pos = ta.selectionStart || ta.value.length;
            ta.value = ta.value.slice(0, pos) + ch.dataset.ins + ta.value.slice(pos);
            ta.dispatchEvent(new Event('input'));
          };
        });
      });

      if ($('#owaDueTpl', v)) {
        $('#owaDueTpl', v).oninput = () => {
          $('#owaDuePreview', v).innerHTML = `${esc(previewTpl($('#owaDueTpl', v).value, dueStudents[0]))}<div class="owa-bubble-meta"><span>09:00</span><span style="color:#53bdeb">✓✓</span></div>`;
        };
      }

      if ($('#btnOwaConnect', v)) $('#btnOwaConnect', v).onclick = async () => {
        const b = $('#btnOwaConnect', v); b.disabled = true; b.textContent = '⏳ QR...';
        try { await api('/openwa/connect', { method: 'POST', body: {} }); loadOpenWa(); }
        catch (err) { toast(err.message, 'err'); b.disabled = false; b.textContent = '📲 QR Connect'; }
      };
      if ($('#btnOwaDisconnect', v)) $('#btnOwaDisconnect', v).onclick = async () => {
        try { await api('/openwa/disconnect', { method: 'POST', body: { logout: true } }); toast('WhatsApp Logout हो गया', 'ok'); loadOpenWa(); }
        catch (err) { toast(err.message, 'err'); }
      };
      if (isAdm && $('#owaCfgForm', v)) $('#owaCfgForm', v).onsubmit = async (e) => {
        e.preventDefault();
        try { await api('/openwa/config', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) }); toast('Config सेव ✅', 'ok'); loadOpenWa(); }
        catch (err) { toast(err.message, 'err'); }
      };
      if ($('#owaSendForm', v)) $('#owaSendForm', v).onsubmit = async (e) => {
        e.preventDefault();
        const btn = $('#btnOwaSend', v); if (btn) { btn.disabled = true; btn.textContent = '⏳...'; }
        const body = Object.fromEntries(new FormData(e.target));
        try {
          await api('/openwa/send', { method: 'POST', body });
          toast('WhatsApp संदेश भेजा गया ✅', 'ok');
          if ($('#owaQuickTxt', v)) $('#owaQuickTxt', v).value = '';
          if (activeJid) await paintSelectedChat(activeJid);
        } catch (err) { toast(err.message, 'err'); }
        finally { if (btn) { btn.disabled = false; btn.textContent = '📨 Send'; } }
      };

      if ($('#owaDueForm', v)) $('#owaDueForm', v).onsubmit = async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const body = { enabled: !!fd.get('enabled'), times: String(fd.get('times') || ''), frequency: String(fd.get('frequency') || 'daily'), template: String(fd.get('template') || '') };
        try { await api('/openwa/due-schedule', { method: 'POST', body }); toast('Due Fee Auto-Schedule सेव हो गया ✅', 'ok'); loadOpenWa(); }
        catch (err) { toast(err.message, 'err'); }
      };
      if ($('#btnDueSendNow', v)) $('#btnDueSendNow', v).onclick = async () => {
        if (!confirm(`सभी ${dueStudents.length} बकाया छात्रों को अभी WhatsApp भेजें?`)) return;
        const b = $('#btnDueSendNow', v); b.disabled = true; b.textContent = '⏳ भेजा जा रहा है...';
        try { const r = await api('/openwa/due-send-now', { method: 'POST', body: { template: $('#owaDueTpl', v)?.value || '' } }); toast(`भेजा गया: ${r.sent}, Failed: ${r.failed} ✅`, 'ok'); loadOpenWa(); }
        catch (err) { toast(err.message, 'err'); b.disabled = false; b.textContent = `🚀 अभी सभी Due (${dueStudents.length}) को भेजें`; }
      };
      v.querySelectorAll('[data-due-one]').forEach((b) => {
        b.onclick = async () => {
          b.disabled = true;
          try { const r = await api('/openwa/due-send-now', { method: 'POST', body: { studentId: b.dataset.dueOne, template: $('#owaDueTpl', v)?.value || '' } }); toast(`Sent: ${r.sent} ✅`, 'ok'); }
          catch (err) { toast(err.message, 'err'); }
          finally { b.disabled = false; }
        };
      });

      if ($('#btnBulkSelAll', v)) $('#btnBulkSelAll', v).onclick = () => v.querySelectorAll('.owa-bulk-chk').forEach((c) => { c.checked = true; });
      if ($('#btnBulkSelDue', v)) $('#btnBulkSelDue', v).onclick = () => v.querySelectorAll('.owa-bulk-chk').forEach((c) => { c.checked = Number(c.dataset.due) > 0; });
      if ($('#btnBulkSelClear', v)) $('#btnBulkSelClear', v).onclick = () => v.querySelectorAll('.owa-bulk-chk,.owa-grp-chk').forEach((c) => { c.checked = false; });
      if ($('#owaCampType', v)) $('#owaCampType', v).onchange = () => {
        const isDaily = $('#owaCampType', v).value === 'daily';
        $('#owaOnceBox', v).style.display = isDaily ? 'none' : 'block';
        $('#owaDailyBox', v).style.display = isDaily ? 'block' : 'none';
      };
      if ($('#owaCampForm', v)) $('#owaCampForm', v).onsubmit = async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const recipients = [];
        const seen = new Set();
        v.querySelectorAll('.owa-grp-chk:checked').forEach((g) => {
          if (g.value && !seen.has(g.value)) {
            seen.add(g.value);
            recipients.push({ jid: g.value, name: g.dataset.name || 'Group' });
          }
        });
        v.querySelectorAll('.owa-bulk-chk:checked').forEach((c) => {
          const stItem = allStudents.find((x) => x.id === c.value);
          if (stItem && /^\d{10}$/.test(stItem.phone) && !seen.has(stItem.phone)) {
            seen.add(stItem.phone);
            recipients.push({ name: stItem.name, phone: stItem.phone, roll: stItem.roll, course: stItem.course, due: stItem.offlineDueFee, note: stItem.offlineDueNote });
          }
        });
        const pasted = ($('#owaBulkPaste', v)?.value || '').split(/\n+/).map((x) => x.trim()).filter(Boolean);
        for (const ln of pasted) {
          const cols = ln.split(/[,\t|]+/).map((x) => x.trim());
          const ph = (cols[0] || '').replace(/\D/g, '').slice(-10);
          if (/^\d{10}$/.test(ph) && !seen.has(ph)) {
            seen.add(ph);
            recipients.push({ phone: ph, name: cols[1] || 'Student', course: cols[2] || 'BBCC', due: Number(cols[3]) || 0 });
          }
        }
        if (!recipients.length) return toast('कम से कम 1 Group/Community, Student या नंबर चुनें', 'err');
        try {
          await api('/openwa/campaigns', {
            method: 'POST',
            body: {
              title: String(fd.get('title') || ''),
              template: String(fd.get('template') || ''),
              scheduleType: String(fd.get('scheduleType') || 'once'),
              runAt: String(fd.get('runAt') || ''),
              dailyTime: String(fd.get('dailyTime') || ''),
              recipients
            }
          });
          toast(`⏰ ${recipients.length} Targets के लिए Schedule सेव हो गया ✅`, 'ok');
          owaTab = 'bulk';
          loadOpenWa();
        } catch (err) { toast(err.message, 'err'); }
      };
      v.querySelectorAll('[data-run-cp]').forEach((b) => {
        b.onclick = async () => {
          b.disabled = true; b.textContent = '⏳...';
          try { const r = await api('/openwa/campaigns/' + encodeURIComponent(b.dataset.runCp) + '/run', { method: 'POST', body: {} }); toast(`Sent: ${r.sent}, Failed: ${r.failed} ✅`, 'ok'); loadOpenWa(); }
          catch (err) { toast(err.message, 'err'); b.disabled = false; b.textContent = '▶ Run Now'; }
        };
      });
      v.querySelectorAll('[data-del-cp]').forEach((b) => {
        b.onclick = async () => {
          if (!confirm('यह Scheduled Campaign हटाएँ?')) return;
          try { await api('/openwa/campaigns/' + encodeURIComponent(b.dataset.delCp), { method: 'DELETE' }); toast('हटा दिया गया', 'ok'); owaTab = 'bulk'; loadOpenWa(); }
          catch (err) { toast(err.message, 'err'); }
        };
      });

      let parsedRawRecords = [];
      if ($('#btnRawParse', v)) {
        $('#btnRawParse', v).onclick = async () => {
          const rawText = ($('#owaRawInput', v)?.value || '').trim();
          if (!rawText) return toast('पहले Raw Student Data पेस्ट करें', 'err');
          const b = $('#btnRawParse', v); b.disabled = true; b.textContent = '⏳ BHARTI Format व Bill बना रही है...';
          try {
            const r = await api('/openwa/raw-import-preview', { method: 'POST', body: { rawText } });
            parsedRawRecords = r.records || [];
            const box = $('#owaRawPreviewList', v);
            if (box) {
              box.innerHTML = `<div class="owa-card">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:10px">
                  <b style="color:#25d366">✅ ${parsedRawRecords.length} Students तैयार हैं (Memory में भी Save हो गए)</b>
                  <button type="button" class="btn sm owa-btn" id="btnRawSendAll">🚀 सभी को Bill Photo + SMS भेजें</button>
                </div>
                ${parsedRawRecords.map((rec, idx) => `<div style="border-top:1px solid #2a3942;padding:10px 0;display:grid;grid-template-columns:1fr auto;gap:10px;align-items:start">
                  <div>
                    <b>${esc(rec.name)}</b> <small class="mut">(${esc(rec.phone)} • ${esc(rec.course)})</small>
                    <div class="mut" style="font-size:.74rem;margin:2px 0">Adm: ${esc(rec.admissionDate || '-')} • Paid: ₹${rec.totalPaid} • Due: <b style="color:#fca5a5">₹${rec.due}</b></div>
                    <textarea class="owa-raw-sms" data-idx="${idx}" rows="3" style="font-size:.78rem;margin:4px 0">${esc(rec.formattedSms)}</textarea>
                    <button type="button" class="btn sm owa-btn" data-raw-send-one="${idx}">📤 इस छात्र को Bill + SMS भेजें</button>
                  </div>
                  <img src="${esc(rec.billDataUrl)}" alt="Bill" style="width:150px;border-radius:8px;border:1px solid #2a3942;background:#fff">
                </div>`).join('')}
              </div>`;

              box.querySelectorAll('.owa-raw-sms').forEach((ta) => {
                ta.oninput = () => { const i = Number(ta.dataset.idx); if (parsedRawRecords[i]) parsedRawRecords[i].formattedSms = ta.value; };
              });
              box.querySelectorAll('[data-raw-send-one]').forEach((sb) => {
                sb.onclick = async () => {
                  const rec = parsedRawRecords[Number(sb.dataset.rawSendOne)];
                  if (!rec) return;
                  sb.disabled = true; sb.textContent = '⏳...';
                  try {
                    const out = await api('/openwa/raw-send', { method: 'POST', body: { records: [rec], sendBillPhoto: true } });
                    toast(out.sent ? 'Bill Photo + SMS भेजा गया ✅' : (out.lastErr || 'Failed'), out.sent ? 'ok' : 'err');
                  } catch (e) { toast(e.message, 'err'); }
                  finally { sb.disabled = false; sb.textContent = '📤 इस छात्र को Bill + SMS भेजें'; }
                };
              });
              if ($('#btnRawSendAll', box)) {
                $('#btnRawSendAll', box).onclick = async () => {
                  if (!confirm(`सभी ${parsedRawRecords.length} छात्रों को Bill Photo + WhatsApp SMS भेजें?`)) return;
                  const ab = $('#btnRawSendAll', box); ab.disabled = true; ab.textContent = '⏳ भेजा जा रहा है...';
                  try {
                    const out = await api('/openwa/raw-send', { method: 'POST', body: { records: parsedRawRecords, sendBillPhoto: true } });
                    toast(`Sent: ${out.sent}, Failed: ${out.failed} ✅`, out.sent ? 'ok' : 'err');
                  } catch (e) { toast(e.message, 'err'); }
                  finally { ab.disabled = false; ab.textContent = '🚀 सभी को Bill Photo + SMS भेजें'; }
                };
              }
            }
          } catch (err) { toast(err.message, 'err'); }
          finally { b.disabled = false; b.textContent = '✨ BHARTI से Format & Bill बनाएँ'; }
        };
      }
      const saveStaffCfg = async (nextCfg, nextTab = 'adminwa') => {
        try {
          await api('/openwa/staff-access', { method: 'POST', body: nextCfg });
          toast('WhatsApp Admin/Director सेटिंग सेव हो गई ✅', 'ok');
          owaTab = nextTab;
          loadOpenWa();
        } catch (err) { toast(err.message, 'err'); }
      };
      const bindMainNums = (formEl, nextTab) => {
        if (!formEl) return;
        formEl.onsubmit = (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          saveStaffCfg(Object.assign({}, staffCfg, {
            adminNumber: String(fd.get('adminNumber') || '').replace(/\D/g, '').slice(-10),
            directorNumber: String(fd.get('directorNumber') || '').replace(/\D/g, '').slice(-10),
            ...(fd.has('guestAdminCode') ? { guestAdminCode: String(fd.get('guestAdminCode') || '').trim().slice(0, 32) } : {})
          }), nextTab);
        };
      };
      if (isAdm || user.role === 'director') {
        bindMainNums($('#owaMainNumsForm', v), 'adminwa');
        bindMainNums($('#owaClsNumsForm', v), 'classalert');
        v.querySelectorAll('[data-test-adm-dir]').forEach((tb) => {
          tb.onclick = async () => {
            tb.disabled = true;
            const prevTxt = tb.textContent;
            tb.textContent = '⏳ दोनों को Test SMS जा रहा है...';
            try {
              const out = await api('/openwa/test-admin-director', { method: 'POST', body: {} });
              const summary = (out.results || []).map((r) => `${r.phone}: ${r.ok ? '✅' : '❌'}`).join(' | ');
              toast(`Test SMS (${out.sent}/${out.total}): ${summary}`, out.sent === out.total ? 'ok' : 'err');
            } catch (err) { toast(err.message, 'err'); }
            finally { tb.disabled = false; tb.textContent = prevTxt; }
          };
        });
        v.querySelectorAll('[data-send-pending-enq]').forEach((eb) => {
          eb.onclick = async () => {
            eb.disabled = true;
            const prevTxt = eb.textContent;
            eb.textContent = '⏳ Enquiries भेजी जा रही हैं...';
            try {
              const out = await api('/openwa/send-pending-enquiries', { method: 'POST', body: {} });
              toast(`${out.sent}/${out.total} Enquiries Admin & Director WhatsApp पर भेजी गईं ✅`, 'ok');
            } catch (err) { toast(err.message, 'err'); }
            finally { eb.disabled = false; eb.textContent = prevTxt; }
          };
        });
      }
      if (isAdm && $('#owaAddStaffNumForm', v)) {
        $('#owaAddStaffNumForm', v).onsubmit = (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          const ph = String(fd.get('phone') || '').replace(/\D/g, '').slice(-10);
          if (!/^\d{10}$/.test(ph)) return toast('सही 10 अंकों का WhatsApp नंबर लिखें', 'err');
          const perms = {};
          permsMeta.forEach((pm) => { perms[pm.key] = !!fd.get('perm_' + pm.key); });
          const nextList = (staffCfg.staffList || []).filter((x) => x.phone !== ph);
          nextList.push({ id: 'ws_' + ph, name: String(fd.get('name') || '').trim(), phone: ph, role: String(fd.get('role') || 'staff'), active: true, permissions: perms });
          saveStaffCfg(Object.assign({}, staffCfg, { staffList: nextList }));
        };
      }
      if (isAdm) {
        v.querySelectorAll('[data-wa-st-active]').forEach((chk) => {
          chk.onchange = () => {
            const idx = Number(chk.dataset.waStActive);
            const nextList = (staffCfg.staffList || []).slice();
            if (nextList[idx]) nextList[idx].active = chk.checked;
            saveStaffCfg(Object.assign({}, staffCfg, { staffList: nextList }));
          };
        });
        v.querySelectorAll('[data-wa-st-perm]').forEach((chk) => {
          chk.onchange = () => {
            const [idxStr, key] = String(chk.dataset.waStPerm || '').split(':');
            const idx = Number(idxStr);
            const nextList = (staffCfg.staffList || []).slice();
            if (nextList[idx]) {
              nextList[idx].permissions = Object.assign({}, nextList[idx].permissions || {}, { [key]: chk.checked });
              saveStaffCfg(Object.assign({}, staffCfg, { staffList: nextList }));
            }
          };
        });
        v.querySelectorAll('[data-wa-st-del]').forEach((btn) => {
          btn.onclick = () => {
            if (!confirm('इस नंबर को WhatsApp Admin Access से हटाएँ?')) return;
            const idx = Number(btn.dataset.waStDel);
            const nextList = (staffCfg.staffList || []).filter((_, i) => i !== idx);
            saveStaffCfg(Object.assign({}, staffCfg, { staffList: nextList }));
          };
        });
      }
      if ($('#owaClsForm', v)) {
        const tgtSel = $('#owaClsTargetType', v);
        const grpWrap = $('#owaClsGroupWrap', v);
        const grpSel = $('#owaClsGroup', v);
        const syncTargetVis = () => {
          if (!tgtSel || !grpWrap) return;
          const needGrp = tgtSel.value !== 'class_students';
          grpWrap.style.display = needGrp ? 'block' : 'none';
          if (grpSel) grpSel.required = needGrp;
        };
        if (tgtSel) { tgtSel.onchange = syncTargetVis; syncTargetVis(); }

        $('#owaClsForm', v).onsubmit = async (e) => {
          e.preventDefault();
          const sel = $('#owaClsGroup', v);
          const groupName = sel && sel.selectedOptions && sel.selectedOptions[0] ? (sel.selectedOptions[0].dataset.gname || sel.selectedOptions[0].textContent) : '';
          const fd = new FormData(e.target);
          const tType = String(fd.get('targetType') || 'group');
          const reminderTimes = [fd.get('remTime1'), fd.get('remTime2'), fd.get('remTime3')].map((x) => String(x || '').trim()).filter(Boolean);
          const b = $('#btnSaveClsSched', v); if (b) { b.disabled = true; b.textContent = '⏳ Save व Test SMS भेजा जा रहा है...'; }
          try {
            const out = await api('/openwa/class-schedules', {
              method: 'POST',
              body: {
                targetType: tType,
                groupJid: tType === 'class_students' ? '' : String(fd.get('groupJid') || ''),
                groupName: tType === 'class_students' ? 'Class Students' : String(groupName || '').trim(),
                sessionYear: String(fd.get('sessionYear') || ''),
                batchName: String(fd.get('batchName') || ''),
                classTime: String(fd.get('classTime') || ''),
                adminAskTime: String(fd.get('adminAskTime') || ''),
                reminderTimes,
                onTemplate: String(fd.get('onTemplate') || ''),
                offTemplate: String(fd.get('offTemplate') || ''),
                pendingTemplate: String(fd.get('pendingTemplate') || '')
              }
            });
            toast(`Class Schedule सेट हो गया ✅ (Test SMS Sent: ${out.testSent || 0})`, 'ok');
            owaTab = 'classalert';
            loadOpenWa();
          } catch (err) {
            toast(err.message, 'err');
            if (b) { b.disabled = false; b.textContent = '💾 Daily Class Schedule Set & Test SMS भेजें'; }
          }
        };
      }
      v.querySelectorAll('[data-cls-edit]').forEach((b) => {
        b.onclick = () => {
          const cs = classSchedules.find((x) => x.id === b.dataset.clsEdit);
          if (!cs) return;
          const rt = Array.isArray(cs.reminderTimes) ? cs.reminderTimes : [];
          const clsSessions = [...new Set(['2026-2027', '2027-2028', cs.sessionYear || '', ...allStudents.map((s) => String(s.sessionYear || '').trim())].filter(Boolean))].sort();
          const clsCourses = [...new Set([cs.batchName || '', ...COURSE_LIST, ...allStudents.map((s) => String(s.course || '').trim())].filter(Boolean))];
          const ov = sheet(`<h3>✏️ Class Alert Edit: ${esc(cs.batchName)}</h3><form>
            <label>Session</label><select name="sessionYear"><option value="">All Sessions</option>${clsSessions.map((y) => `<option value="${esc(y)}" ${y === (cs.sessionYear || '') ? 'selected' : ''}>${esc(y)}</option>`).join('')}</select>
            <label>Class / Course *</label><select name="batchName" required>${clsCourses.map((c) => `<option value="${esc(c)}" ${c === cs.batchName ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
            <div class="two">
              ${fld('classTime', 'Class Timing (IST)', cs.classTime, 'time', 'required')}
              ${fld('adminAskTime', '👑 Admin/Director Reminder Time', cs.adminAskTime || '07:15', 'time', '')}
            </div>
            <label>⏰ Group / Student Reminder Times (2 से 3 Time)</label>
            <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:8px">
              <input type="time" name="remTime1" value="${esc(rt[0] || '07:30')}">
              <input type="time" name="remTime2" value="${esc(rt[1] || '07:50')}">
              <input type="time" name="remTime3" value="${esc(rt[2] || '')}">
            </div>
            <label>📢 कक्षा सूचना (ON Template)</label><textarea name="onTemplate" rows="4" required maxlength="2500">${esc(cs.onTemplate || clsDefs.onTemplate || '')}</textarea>
            <label>🚫 अवकाश सूचना (OFF Template)</label><textarea name="offTemplate" rows="3" required maxlength="2500">${esc(cs.offTemplate || clsDefs.offTemplate || '')}</textarea>
            <label>📵 जवाब न मिलने पर SMS Template (No-Reply Fallback)</label><textarea name="pendingTemplate" rows="4" required maxlength="2500">${esc(cs.pendingTemplate || clsDefs.pendingTemplate || '')}</textarea>
            <button type="submit" class="btn block">💾 अपडेट Save करें</button>
          </form>`);
          onForm(ov, async (d) => {
            d.reminderTimes = [d.remTime1, d.remTime2, d.remTime3].map((x) => String(x || '').trim()).filter(Boolean);
            delete d.remTime1; delete d.remTime2; delete d.remTime3;
            await api('/openwa/class-schedules/' + encodeURIComponent(cs.id), { method: 'PUT', body: d });
            ov.close();
            toast('Class Alert अपडेट हो गया ✅', 'ok');
            owaTab = 'classalert';
            loadOpenWa();
          });
        };
      });
      v.querySelectorAll('[data-cls-act]').forEach((b) => {
        b.onclick = async () => {
          const [id, status] = String(b.dataset.clsAct || '').split(':');
          b.disabled = true;
          try {
            await api('/openwa/class-schedules/' + encodeURIComponent(id) + '/status', { method: 'POST', body: { status, sendNow: true } });
            toast(`Group में ${status.toUpperCase()} सूचना भेज दी गई ✅`, 'ok');
            owaTab = 'classalert';
            loadOpenWa();
          } catch (err) { toast(err.message, 'err'); b.disabled = false; }
        };
      });
      v.querySelectorAll('[data-cls-del]').forEach((b) => {
        b.onclick = async () => {
          if (!confirm('यह Class Schedule हटाएँ?')) return;
          try { await api('/openwa/class-schedules/' + encodeURIComponent(b.dataset.clsDel), { method: 'DELETE' }); toast('हटाया गया', 'ok'); owaTab = 'classalert'; loadOpenWa(); }
          catch (err) { toast(err.message, 'err'); }
        };
      });
      if (!isExt && (st.state === 'connecting' || st.state === 'qr')) {
        pollTimer = setTimeout(() => {
          if (!location.hash.startsWith('#/openwa')) return;
          const ae = document.activeElement;
          const typing = ae && v.contains(ae) && ['INPUT', 'TEXTAREA', 'SELECT'].includes(ae.tagName);
          if (owaTab === 'chat' && !typing) loadOpenWa();
          else pollTimer = setTimeout(() => { if (location.hash.startsWith('#/openwa') && owaTab === 'chat') loadOpenWa(); }, 2500);
        }, 2500);
      }
    };
    window.__reloadActiveView = loadOpenWa;
    loadOpenWa();
  }
  function vProfile(v) {
    const u = S.user;
    const desk = isDeskAdmin();
    let profs = Array.isArray(S.profiles) ? S.profiles : [];
    if (!profs.length) {
      try { profs = JSON.parse(localStorage.getItem('bbcc_profiles') || '[]'); } catch { profs = []; }
    }
    const switchCard = profs.length > 1 ? `<div class="card" style="border-color:rgba(56,189,248,.45);--i:0">
      <h3 style="margin:0 0 8px;color:var(--blue)">🔄 Profile Switch करें (${profs.length} Linked Accounts)</h3>
      ${profs.map((p) => `<div class="row" data-sw-prof="${esc(p.id)}" style="margin-bottom:6px">
        <div class="av">${p.photoUrl ? `<img src="${esc(p.photoUrl)}" alt="">` : init(p.name)}</div>
        <div class="tx"><b>${esc(p.name)}</b><small>${esc(p.roll || p.role)} • ${esc(p.course || 'BBCC')}${p.sessionYear ? ' (' + esc(p.sessionYear) + ')' : ''}</small></div>
        <span class="tag ${p.id === u.id ? 'open' : ''}">${p.id === u.id ? 'Active ✅' : 'Switch →'}</span>
      </div>`).join('')}
    </div>` : '';
    v.innerHTML = `<div class="page${desk ? ' dash-desktop' : ''}">
    ${desk ? staffTopbarHtml('👤 My Profile &amp; Account', 'प्रोफ़ाइल फोटो, मोबाइल, पासवर्ड, Refer &amp; Earn और Legal Pages', '<a class="btn ghost sm" href="#/dash">← Dashboard</a>') : ''}
    ${switchCard}
    <div class="card" style="text-align:center;--i:0">
      <div id="profPhotoZoom" style="display:inline-block;cursor:${u.photoUrl ? 'zoom-in' : 'default'}" title="${u.photoUrl ? 'बड़ा देखने के लिए टैप करें' : ''}">${coinBadgeHtml(u.photoUrl || '', u.name, init(u.name), 'coin-lg')}</div>
      ${u.photoUrl ? '<div class="mut" style="font-size:.72rem;margin:-4px 0 6px">🔍 फोटो पर टैप करें बड़ा देखने के लिए</div>' : ''}
      <h3 style="margin:0">${esc(u.name)}</h3><span class="pill r-${u.role}">${ROLE[u.role] || u.role}</span>
    </div>
    <div class="card" style="--i:1">${kv([['Roll No.', u.roll], ['Username', u.username], ['Mobile', u.phone], ['Email', u.email], ['Session Year', u.sessionYear], ['Course', u.course], ['पिता', u.fatherName], ['पता', u.address]])}</div>
    <div class="card" style="border-color:rgba(245,197,66,.55);background:linear-gradient(135deg,rgba(245,197,66,.14),rgba(56,189,248,.08),rgba(11,20,40,.95));--i:1">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:8px">
        <h3 style="margin:0;color:var(--gold)">🎁 Refer &amp; Earn • 🪙 BBCC Coins</h3>
        <span class="coin-pill">🪙 ${Math.max(0, Number(u.bbccCoins) || 0)} Coins (₹${((Math.max(0, Number(u.bbccCoins) || 0)) / 10).toFixed(1).replace(/\.0$/, '')})</span>
      </div>
      <div class="mut" style="font-size:.78rem;margin-bottom:8px">10 BBCC Coins = ₹1 • रेफर करने पर 100 Coins (₹10) और जुड़ने वाले दोस्त को 50 Coins (₹5) मिलते हैं! इनका उपयोग E-Book व Series खरीदने में करें।</div>
      <div id="profRefBox"><div class="mut">⏳ Referral लिस्ट लोड हो रही है...</div></div>
    </div>
    ${hasAnyMenuPerm() ? '<a href="#/menu" class="btn block" style="margin-bottom:10px">☰ System Menu (Setting, Director, Teacher, Student &amp; DB)</a>' : ''}
    <a href="#/payments" class="btn ghost block" style="margin-bottom:10px">💳 मेरी Transactions (Payment History)</a>
    <button class="btn ghost block" id="pe" style="margin-bottom:10px">✏️ जानकारी व फोटो बदलें</button><button class="btn ghost block" id="pp" style="margin-bottom:10px">🔑 पासवर्ड बदलें</button>
    <div class="card" style="--i:2">
      <h3 style="margin:0 0 8px">🌐 Legal &amp; Institute Pages (Google Browser में खोलें)</h3>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <a class="btn ghost sm" href="${esc(location.origin + '/about')}" target="_blank" rel="noopener noreferrer" data-ext-browser="1">ℹ️ About Us ↗</a>
        <a class="btn ghost sm" href="${esc(location.origin + '/terms')}" target="_blank" rel="noopener noreferrer" data-ext-browser="1">📜 Terms &amp; Conditions ↗</a>
        <a class="btn ghost sm" href="${esc(location.origin + '/privacy-policy')}" target="_blank" rel="noopener noreferrer" data-ext-browser="1">🔒 Privacy Policy ↗</a>
      </div>
    </div>
    ${hasPerm('database_manage') ? '<div class="card" id="profDbWrap" style="--i:2"><h3>🗄️ Database Setting (Storage, Files व Cleanup)</h3><div id="profDbBody"><div class="skel"></div></div></div>' : ''}
    <button class="btn red block" id="po">🚪 Logout</button></div>`;
    bindLeftDrawerBtns(v);
    if (u.photoUrl && $('#profPhotoZoom')) {
      $('#profPhotoZoom').onclick = () => {
        sheet(`<div style="text-align:center"><h3 style="margin:0 0 10px">📸 ${esc(u.name)}</h3><img src="${esc(u.photoUrl)}" alt="${esc(u.name)}" style="max-width:100%;max-height:72dvh;border-radius:16px;border:2px solid var(--gold);object-fit:contain"></div>`);
      };
    }
    if (hasPerm('database_manage') && $('#profDbBody')) {
      renderDatabaseSection($('#profDbBody'));
    }
    v.querySelectorAll('[data-sw-prof]').forEach((el) => {
      el.onclick = async () => {
        const tid = el.dataset.swProf;
        if (tid === u.id) return;
        try {
          const sw = await api('/auth/switch-profile', { method: 'POST', body: { targetUserId: tid } });
          loggedIn(sw);
        } catch (err) { toast(err.message, 'err'); }
      };
    });
    $('#po').onclick = () => logout();
    api('/referrals/me').then((rr) => {
      const box = $('#profRefBox');
      if (!box) return;
      const code = rr.referralCode || u.referralCode || '';
      const link = location.origin + '/?ref=' + encodeURIComponent(code) + '&refts=' + Date.now();
      const list = rr.referrals || [];
      box.innerHTML = `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding:8px 10px;border-radius:10px;background:rgba(0,0,0,.25);border:1px dashed rgba(245,197,66,.45);margin-bottom:8px">
          <div><small class="mut">आपका Code:</small> <b style="color:var(--gold);letter-spacing:.06em">${esc(code)}</b></div>
          <div style="display:flex;gap:5px">
            <button type="button" class="btn sm" id="profCopyRef">📋 Link Copy</button>
            <a class="btn sm" style="background:#16a34a;color:#fff" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(`🎓 BBCC Skill Hub ऐप इंस्टॉल करें और पाएं ₹5 (50 BBCC Coins)!
Code: ${code}
लिंक: ${link}`)}">💬 Share</a>
          </div>
        </div>
        ${!u.referredBy ? `<div style="display:flex;gap:6px;margin-bottom:8px"><input id="profApplyRefInp" placeholder="Referral Code डालें (₹5 = 50 Coins)" style="flex:1;margin:0"><button type="button" class="btn sm" id="profApplyRefBtn">🎁 Apply</button></div>` : ''}
        <div style="font-size:.82rem;font-weight:700;margin:6px 0 4px">👥 Referral List (${list.length})</div>
        ${list.length ? list.map((x) => `<div style="display:flex;justify-content:space-between;align-items:center;padding:6px 0;border-top:1px solid rgba(148,163,184,.16);font-size:.8rem"><div><b>${esc(x.refereeName || 'Student')}</b> <small class="mut">${x.refereeRoll ? '(' + esc(x.refereeRoll) + ')' : ''}</small></div><span class="tag open">+${x.referrerCoins || 100} Coins (₹10)</span></div>`).join('') : '<div class="mut" style="font-size:.78rem">अभी तक कोई दोस्त आपके रेफरल से नहीं जुड़ा है।</div>'}
      `;
      if ($('#profCopyRef')) $('#profCopyRef').onclick = async () => { try { await navigator.clipboard.writeText(link); toast('Referral Link कॉपी हो गया 📋', 'ok'); } catch { toast('कॉपी नहीं हो सका', 'err'); } };
      if ($('#profApplyRefBtn')) $('#profApplyRefBtn').onclick = async () => {
        const c = ($('#profApplyRefInp')?.value || '').trim().toUpperCase();
        if (!c) return toast('Referral Code लिखें', 'err');
        try {
          const res = await api('/referral/apply', { method: 'POST', body: { referralCode: c } });
          S.user = res.user; toast(`🎁 +${res.coinsEarned || 50} BBCC Coins (₹5) जुड़ गए!`, 'ok'); go();
        } catch (e) { toast(e.message, 'err'); }
      };
    }).catch(() => { });
    $('#pe').onclick = () => {
      const ov = sheet(`<h3>✏️ जानकारी व फोटो बदलें</h3><form>${u.role === 'student' ? stuFields(u, { noEmail: true }) : (photoFieldHtml(u.photoUrl || '', '📸 फोटो (Auto Compress)') + fld('name', 'नाम', u.name, 'text', 'required') + fld('phone', '📱 मोबाइल नंबर (10 अंक — WhatsApp OTP लॉगिन के लिए)', u.phone || '', 'tel', 'inputmode="numeric" maxlength="10" pattern="\\d{10}" placeholder="10 अंकों का WhatsApp नंबर"'))}<button type="submit" class="btn block">Save करें</button></form>`);
      onForm(ov, async (d) => { S.user = (await api('/me', { method: 'PUT', body: d })).user; ov.close(); toast('Save हो गया ✅', 'ok'); go(); });
    };
    $('#pp').onclick = () => {
      const ov = sheet(`<h3>🔑 पासवर्ड बदलें</h3><form>${fld('oldPassword', 'पुराना पासवर्ड', '', 'password')}${fld('newPassword', 'नया पासवर्ड (कम से कम 6)', '', 'password', 'required minlength="6"')}<button type="submit" class="btn block">बदलें</button></form>`);
      onForm(ov, async (d) => { await api('/me/password', { method: 'POST', body: d }); ov.close(); toast('पासवर्ड बदल गया ✅', 'ok'); });
    };
  }

  // ------------------------------------------------------------ Push Notifications + Real-time DB Sync via SSE
  function b64uToUint8(b64u) {
    const pad = '='.repeat((4 - (b64u.length % 4)) % 4);
    const raw = atob(String(b64u).replace(/-/g, '+').replace(/_/g, '/') + pad);
    const out = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  }

  let capPushBound = false;
  async function subscribeCapacitorPush(askUser = false) {
    try {
      const capPush = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.PushNotifications;
      if (!capPush) return false;
      if (!capPushBound) {
        capPushBound = true;
        capPush.addListener('registration', (token) => {
          if (token && token.value) {
            window.bbccRegisterFcmToken(token.value, 'android');
          }
        });
        capPush.addListener('registrationError', () => {
          if (askUser) toast('FCM Notification रजिस्टर नहीं हो सका', 'err');
        });
        capPush.addListener('pushNotificationReceived', (n) => {
          const ttl = (n && n.title) ? n.title : 'BBCC Notification';
          const bdy = (n && n.body) ? `: ${n.body}` : '';
          toast(`🔔 ${ttl}${bdy}`, 'ok');
        });
        capPush.addListener('pushNotificationActionPerformed', (act) => {
          const rawUrl = act && act.notification && act.notification.data && act.notification.data.url;
          if (rawUrl && typeof rawUrl === 'string') {
            const h = rawUrl.includes('#/') ? ('#/' + rawUrl.split('#/')[1]) : (rawUrl.startsWith('#/') ? rawUrl : (rawUrl.startsWith('/') ? ('#' + rawUrl) : ''));
            if (h) {
              location.hash = h;
              go();
            }
          }
        });
      }
      let perm = await capPush.checkPermissions();
      if (perm.receive === 'prompt' || perm.receive === 'prompt-with-rationale') {
        perm = await capPush.requestPermissions();
      }
      if (perm.receive !== 'granted') {
        if (askUser) toast('मोबाइल Settings से Notification अनुमति चालू करें', 'err');
        return false;
      }
      await capPush.register();
      if (askUser) toast('Android Push Notifications चालू हो गए हैं 🔔✅', 'ok');
      return true;
    } catch (e) {
      return false;
    }
  }

  async function subscribePushIfPossible(askUser = false) {
    try {
      if (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.PushNotifications) {
        const okCap = await subscribeCapacitorPush(askUser);
        if (okCap) return true;
      }
      if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return false;
      let perm = Notification.permission;
      if (perm === 'denied') {
        if (askUser) toast('ब्राउज़र सेटिंग्स से Notification अनुमति चालू करें', 'err');
        return false;
      }
      if (perm === 'default') {
        if (!askUser && !isAppMode()) return false;
        perm = await Notification.requestPermission();
      }
      if (perm !== 'granted') return false;
      const reg = await navigator.serviceWorker.ready;
      const { publicKey } = await api('/push/key');
      if (!publicKey) return false;
      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64uToUint8(publicKey) });
      }
      await api('/push/subscribe', { method: 'POST', body: { subscription: sub.toJSON() } });
      if (askUser) toast('Push Notifications चालू हो गए हैं 🔔✅', 'ok');
      return true;
    } catch (e) {
      if (askUser) toast('Push Notification सेटअप नहीं हो सका', 'err');
      return false;
    }
  }

  let welcomePlayed = false;
  function playWelcomeVoiceAndBgm(userName = '') {
    if (welcomePlayed) return;
    const speakName = String(userName || '').trim();
    const phrase = `Welcome to BBCC Skill Hub${speakName ? ', ' + speakName : ''}`;
    const runAudio = () => {
      if (welcomePlayed) return;
      welcomePlayed = true;
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (AC) {
          const ctx = new AC();
          if (ctx.state === 'suspended') {
            welcomePlayed = false;
            ctx.close().catch(() => { });
            return false;
          }
          const now = ctx.currentTime;
          const notes = [261.63, 329.63, 392.0, 523.25, 659.25];
          notes.forEach((freq, i) => {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = i % 2 === 0 ? 'sine' : 'triangle';
            osc.frequency.setValueAtTime(freq, now + i * 0.18);
            gain.gain.setValueAtTime(0.0001, now + i * 0.18);
            gain.gain.linearRampToValueAtTime(0.055, now + i * 0.18 + 0.08);
            gain.gain.exponentialRampToValueAtTime(0.0001, now + 3.2);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(now + i * 0.18);
            osc.stop(now + 3.25);
          });
          setTimeout(() => ctx.close().catch(() => { }), 3600);
        }
      } catch (e) { }
      try {
        if ('speechSynthesis' in window) {
          window.speechSynthesis.cancel();
          const ut = new SpeechSynthesisUtterance(phrase);
          const voices = window.speechSynthesis.getVoices() || [];
          const v = voices.find((x) => /en-IN/i.test(x.lang)) || voices.find((x) => /en/i.test(x.lang));
          if (v) ut.voice = v;
          ut.lang = (v && v.lang) || 'en-IN';
          ut.rate = 0.95;
          ut.pitch = 1.06;
          ut.volume = 0.95;
          window.speechSynthesis.speak(ut);
        }
      } catch (e) { }
      return true;
    };
    if (runAudio() === false) {
      const onTap = () => { runAudio(); };
      window.addEventListener('pointerdown', onTap, { once: true });
      window.addEventListener('keydown', onTap, { once: true });
    }
  }

  async function queryMediaPerm(name) {
    try {
      if (!navigator.permissions || !navigator.permissions.query) return 'prompt';
      const r = await navigator.permissions.query({ name });
      return r && r.state ? r.state : 'prompt';
    } catch { return 'prompt'; }
  }

  async function ensureNotificationPromptOnOpen() {
    if (!('Notification' in window) || !('serviceWorker' in navigator)) return;
    if (Notification.permission === 'granted') {
      subscribePushIfPossible(false);
    }
    const appMode = isAppMode();
    if (!appMode && Notification.permission === 'granted') return;
    try { if (sessionStorage.getItem('bbcc_perm_later') === '1') return; } catch { }

    const delay = appMode ? 3150 : 900;
    setTimeout(async () => {
      if ($('.ov[data-push-ask]') || $('.ov')) return;

      if (appMode) {
        const [camSt, micSt] = await Promise.all([queryMediaPerm('camera'), queryMediaPerm('microphone')]);
        const notifSt = Notification.permission;
        if (notifSt === 'granted' && camSt === 'granted' && micSt === 'granted') return;

        const badge = (st) => st === 'granted'
          ? '<span class="tag open">✅ Allowed</span>'
          : (st === 'denied' ? '<span class="tag off">🚫 Blocked</span>' : '<span class="tag lock">⏳ Pending</span>');

        const ov = sheet(`
        <div style="text-align:center">
          <div style="width:58px;height:58px;margin:0 auto 8px;border-radius:18px;background:linear-gradient(135deg,rgba(245,197,66,.22),rgba(56,189,248,.18));border:1px solid rgba(245,197,66,.5);display:grid;place-items:center;font-size:1.8rem">📱</div>
          <h3 style="margin:0 0 4px;color:var(--gold)">BBCC App Permissions</h3>
          <p class="mut" style="margin:0 0 12px;font-size:.82rem">Android ऐप जैसा पूरा अनुभव पाने के लिए ज़रूरी अनुमतियाँ Allow करें:</p>
          <div id="permListBox" style="text-align:left;display:flex;flex-direction:column;gap:8px;margin-bottom:14px">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px 12px;border-radius:12px;background:rgba(255,255,255,.04);border:1px solid var(--line)">
              <div><b>🔔 Notifications</b><div class="mut" style="font-size:.73rem">Live Class, Notes, Test Result व Chat अलर्ट</div></div>
              <span id="pStNotif">${badge(notifSt)}</span>
            </div>
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px 12px;border-radius:12px;background:rgba(255,255,255,.04);border:1px solid var(--line)">
              <div><b>📷 Camera</b><div class="mut" style="font-size:.73rem">Live Class व CBT Exam सत्यापन के लिए</div></div>
              <span id="pStCam">${badge(camSt)}</span>
            </div>
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px 12px;border-radius:12px;background:rgba(255,255,255,.04);border:1px solid var(--line)">
              <div><b>🎙️ Microphone</b><div class="mut" style="font-size:.73rem">Live Class व BHARTI Voice Talk के लिए</div></div>
              <span id="pStMic">${badge(micSt)}</span>
            </div>
          </div>
          <button type="button" class="btn block" id="pnAllowAll">✅ Allow All Permissions</button>
          <button type="button" class="btn ghost block" id="pnAskLater" style="margin-top:8px">बाद में</button>
        </div>`, true);
        ov.setAttribute('data-push-ask', '1');
        $('#pnAskLater', ov).onclick = () => {
          try { sessionStorage.setItem('bbcc_perm_later', '1'); } catch { }
          ov.close();
        };
        $('#pnAllowAll', ov).onclick = async () => {
          const btn = $('#pnAllowAll', ov);
          btn.disabled = true; btn.textContent = '⏳ अनुमति ली जा रही है...';
          let nOk = Notification.permission === 'granted';
          if (!nOk) nOk = await subscribePushIfPossible(true).catch(() => false);
          if ($('#pStNotif', ov)) $('#pStNotif', ov).innerHTML = badge(Notification.permission);

          if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
            try {
              const s = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
              s.getTracks().forEach((t) => t.stop()); // release immediately (battery-friendly)
            } catch {
              try {
                const sv = await navigator.mediaDevices.getUserMedia({ video: true });
                sv.getTracks().forEach((t) => t.stop());
              } catch { }
              try {
                const sa = await navigator.mediaDevices.getUserMedia({ audio: true });
                sa.getTracks().forEach((t) => t.stop());
              } catch { }
            }
          }
          const [c2, m2] = await Promise.all([queryMediaPerm('camera'), queryMediaPerm('microphone')]);
          if ($('#pStCam', ov)) $('#pStCam', ov).innerHTML = badge(c2);
          if ($('#pStMic', ov)) $('#pStMic', ov).innerHTML = badge(m2);
          if (Notification.permission === 'granted' && c2 === 'granted' && m2 === 'granted') {
            toast('सभी Permissions चालू हो गईं ✅', 'ok');
            ov.close();
          } else {
            btn.disabled = false; btn.textContent = '🔄 दोबारा Check करें';
            toast('जो अनुमति Blocked है उसे Phone Settings → App → Permissions में Allow करें', 'ok');
          }
        };
        return;
      }

      // Website Mode: keep it clean & non-intrusive (Notification prompt only)
      if (Notification.permission === 'granted') return;
      const isDenied = Notification.permission === 'denied';
      const ov = sheet(`
      <div style="text-align:center">
        <div style="font-size:2.2rem;margin-bottom:6px">🔔</div>
        <h3 style="margin:0 0 6px;color:var(--gold)">तुरंत Alerts (Notifications) चालू करें</h3>
        <div style="text-align:left;background:rgba(255,255,255,.04);border:1px solid var(--border);border-radius:10px;padding:10px 12px;margin:0 0 12px;font-size:.86rem;line-height:1.5">
          <div>🔴 <b>Live Class अलर्ट:</b> सर के Go Live होते ही तुरंत सूचना</div>
          <div>📚 <b>Notes &amp; PDF:</b> नए Study Material व Notice की तुरंत जानकारी</div>
          <div>💬 <b>Live Chat:</b> ऐप बंद होने पर भी बिना बैटरी खर्च किए अलर्ट</div>
        </div>
        <p class="mut" style="margin:0 0 14px">${isDenied
          ? 'आपके डिवाइस में Notification बंद है। Browser (🔒 Lock Icon) या Site Settings में जाकर Allow करें।'
          : 'नीचे Allow दबाएँ ताकि महत्वपूर्ण क्लास और नोटिस मिस न हों।'}</p>
        ${isDenied
          ? '<button type="button" class="btn block" id="pnAskRetry">🔄 सेटिंग्स बदलने के बाद Check करें</button>'
          : '<button type="button" class="btn block" id="pnAskAllow">🔔 Allow Notifications</button>'}
        <button type="button" class="btn ghost block" id="pnAskLater" style="margin-top:8px">बाद में</button>
      </div>`, true);
      ov.setAttribute('data-push-ask', '1');
      const allowBtn = $('#pnAskAllow', ov), retryBtn = $('#pnAskRetry', ov);
      if (allowBtn) allowBtn.onclick = async () => { const ok = await subscribePushIfPossible(true); if (ok) ov.close(); };
      if (retryBtn) retryBtn.onclick = async () => { const ok = await subscribePushIfPossible(true); if (ok) ov.close(); else toast('अभी भी Allow नहीं है — Browser Lock/Site Settings से Allow करें', 'err'); };
      $('#pnAskLater', ov).onclick = () => {
        try { sessionStorage.setItem('bbcc_perm_later', '1'); } catch { }
        ov.close();
      };
    }, delay);
  }

  // ------------------------------------------------------------ Live Class Studio (Host) & Media Player Viewer (Student) — Zero DB
  const RTC_CFG = { iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }] };

  function makeStageDraggable(boxEl, stageEl, onNormMove) {
    if (!boxEl || !stageEl) return;
    let active = false, sx = 0, sy = 0, sl = 0, st = 0;
    boxEl.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      boxEl.setPointerCapture(e.pointerId);
      active = true;
      sx = e.clientX; sy = e.clientY;
      sl = boxEl.offsetLeft; st = boxEl.offsetTop;
    });
    boxEl.addEventListener('pointermove', (e) => {
      if (!active) return;
      e.preventDefault();
      const maxL = Math.max(0, stageEl.clientWidth - boxEl.offsetWidth);
      const maxT = Math.max(0, stageEl.clientHeight - boxEl.offsetHeight);
      const nl = Math.max(0, Math.min(maxL, sl + (e.clientX - sx)));
      const nt = Math.max(0, Math.min(maxT, st + (e.clientY - sy)));
      boxEl.style.left = nl + 'px';
      boxEl.style.top = nt + 'px';
      boxEl.style.right = 'auto';
      boxEl.style.bottom = 'auto';
      if (onNormMove) {
        onNormMove(maxL > 0 ? nl / maxL : 0, maxT > 0 ? nt / maxT : 0);
      }
    });
    const end = () => { active = false; };
    boxEl.addEventListener('pointerup', end);
    boxEl.addEventListener('pointercancel', end);
  }

  async function openLiveStudioSheet() {
    if ($('.live-ov')) return;
    const startPortrait = window.innerHeight > window.innerWidth;
    const initW = startPortrait ? 720 : 1280;
    const initH = startPortrait ? 1280 : 720;

    const ov = document.createElement('div');
    ov.className = 'live-ov';
    ov.innerHTML = `
    <div class="live-top">
      <div style="display:flex;align-items:center;gap:6px;min-width:0">
        <span class="live-badge" id="lvBadge">⚪ तैयार</span>
        <input id="lvTitle" value="Live Class — BBCC" placeholder="Class Title..." style="margin:0;padding:5px 9px;width:138px;font-size:.76rem;border-radius:9px">
      </div>
      <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap">
        <button type="button" class="btn ghost sm" id="lvOrientBtn">${startPortrait ? '📱 9:16' : '🖥️ 16:9'}</button>
        <button type="button" class="btn ghost sm" id="lvHostFsBtn" title="Fullscreen">⛶</button>
        <button type="button" class="btn ghost sm" id="lvViewers">👥 0 ▾</button>
        <button type="button" class="btn sm" id="lvGoBtn" style="background:linear-gradient(135deg,#ef4444,#dc2626);color:#fff">🔴 Go Live</button>
        <button type="button" class="btn ghost sm" id="lvRecBtn">⏺️ Rec</button>
        <button type="button" class="btn red sm" id="lvCloseBtn">✕</button>
      </div>
    </div>
    <div class="live-stu-drawer" id="lvStuDrawer">
      <div class="mut" style="font-size:.76rem">कोई Student लाइव जुड़ेगा तो यहीं से उसका Mic व Camera खोल/बंद कर सकेंगे।</div>
    </div>
    <div class="live-tools">
      <button type="button" class="live-tool on" id="lvSrcWb">🖌️ Board</button>
      <button type="button" class="live-tool" id="lvSrcSc">🖥️ Screen</button>
      <button type="button" class="live-tool" id="lvSrcCam">📷 Camera</button>
      <button type="button" class="live-tool" id="lvCamPipBtn">🖼️+📷 +Cam Box</button>
      <button type="button" class="live-tool" id="lvCamFlipBtn" title="Front / Back Camera">🔄 Flip</button>
      <button type="button" class="live-tool" id="lvInsertBtn" title="Insert Menu (PDF, Photo, Text, Table)">➕ Insert ▾</button>
      <input type="file" id="lvSlideFile" accept="image/*,application/pdf" style="display:none">
      <button type="button" class="live-tool on" id="lvMicBtn">🎙️ Mic</button>
      <button type="button" class="live-tool" id="lvPgPrev" title="Prev Page">◀</button>
      <span id="lvPgLbl" style="font-size:.72rem;font-weight:800;color:#fde68a;padding:0 3px">1/1</span>
      <button type="button" class="live-tool" id="lvPgNext" title="Next Page">▶</button>
      <button type="button" class="live-tool" id="lvPgAdd" title="Add New Page">➕Page</button>
      <button type="button" class="live-tool" id="lvExportBtn" title="Export Current Page">💾 Export</button>
    </div>
    <div class="live-tools row2">
      <select id="lvPenType" title="Pen / Brush Type" style="width:auto;margin:0;padding:5px 6px;font-size:.74rem;border-radius:9px">
        <option value="pen">🖊️ Ball Pen</option>
        <option value="marker">🖍️ Marker</option>
        <option value="highlighter">🟨 Highlighter</option>
        <option value="brush">🖌️ Soft Brush</option>
        <option value="spray">💨 Spray</option>
        <option value="calligraphy">✒️ Calligraphy</option>
        <option value="eraser">🧹 Eraser</option>
      </select>
      <div style="display:inline-flex;align-items:center;gap:4px;background:rgba(255,255,255,.06);padding:3px 7px;border-radius:9px;flex:none" title="Pen Size">
        <input type="range" id="lvSize" min="1" max="40" value="6" style="width:72px;margin:0;accent-color:#f5c542">
        <span id="lvSizeVal" style="font-size:.68rem;min-width:20px;color:#fde68a;text-align:center">6</span>
      </div>
      <button type="button" class="live-col on" data-col="#0f172a" style="background:#0f172a" title="Black"></button>
      <button type="button" class="live-col" data-col="#ef4444" style="background:#ef4444" title="Red"></button>
      <button type="button" class="live-col" data-col="#2563eb" style="background:#2563eb" title="Blue"></button>
      <button type="button" class="live-col" data-col="#16a34a" style="background:#16a34a" title="Green"></button>
      <button type="button" class="live-col" data-col="#f59e0b" style="background:#f59e0b" title="Gold"></button>
      <button type="button" class="live-col" data-col="#9333ea" style="background:#9333ea" title="Purple"></button>
      <button type="button" class="live-col" data-col="#ec4899" style="background:#ec4899" title="Pink"></button>
      <button type="button" class="live-col" data-col="#06b6d4" style="background:#06b6d4" title="Cyan"></button>
      <button type="button" class="live-col" data-col="#ffffff" style="background:#ffffff" title="White"></button>
      <input type="color" id="lvColorPick" value="#0f172a" title="More Colors" style="width:24px;height:24px;padding:0;border:0;background:none;cursor:pointer;flex:none">
      <select id="lvBgSelect" title="Board Background" style="width:auto;margin:0;padding:5px 6px;font-size:.74rem;border-radius:9px">
        <option value="#ffffff">☀️ White</option>
        <option value="#0b1220">🌙 Dark</option>
        <option value="#14532d">🟢 Chalkboard</option>
        <option value="grid">📐 Grid</option>
        <option value="ruled">📒 Ruled</option>
        <option value="#fef9c3">🗒️ Cream</option>
      </select>
      <button type="button" class="live-tool" id="lvUndoBtn">↩️</button>
      <button type="button" class="live-tool" id="lvClearBtn">🗑️</button>
    </div>
    <div class="live-stage" id="lvHostStage">
      <div class="live-ins-pop" id="lvInsPop" hidden>
        <div style="display:flex;justify-content:space-between;align-items:center">
          <b style="color:var(--gold);font-size:.88rem">➕ Insert Menu</b>
          <button type="button" class="pill-btn" id="lvInsClose" style="padding:2px 8px;font-size:.72rem">✕</button>
        </div>
        <div class="live-ins-grid">
          <button type="button" class="btn sm" id="insFile">🖼️ Photo / PDF</button>
          <button type="button" class="btn ghost sm" id="insText">🔤 Text जोड़ें</button>
          <button type="button" class="btn ghost sm" id="insTable">📊 Table जोड़ें</button>
          <button type="button" class="btn ghost sm" id="insClearBg">🧹 Clear Slide</button>
        </div>
      </div>
      <div class="live-pip-box" id="lvHostPipBox" style="display:none;right:12px;bottom:12px">
        <video id="lvCamVid" autoplay muted playsinline></video>
        <span class="live-pip-lbl">👨‍🏫 Teacher (Move करें)</span>
      </div>
      <canvas id="lvCanvas" width="${initW}" height="${initH}"></canvas>
      <video id="lvScreenVid" autoplay muted playsinline style="display:none"></video>
    </div>`;
    document.body.appendChild(ov);

    const stage = $('#lvHostStage', ov);
    const canvas = $('#lvCanvas', ov);
    const ctx = canvas.getContext('2d');
    const screenVid = $('#lvScreenVid', ov);
    const camVid = $('#lvCamVid', ov);
    const hostPipBox = $('#lvHostPipBox', ov);

    // Offscreen drawing layer so Screen Share / Camera / Slides + Annotations stay crisp
    const drawLayer = document.createElement('canvas');
    drawLayer.width = initW; drawLayer.height = initH;
    const dCtx = drawLayer.getContext('2d');

    let portrait = startPortrait;
    let mode = 'wb'; // 'wb' | 'screen' | 'cam' | 'slide'
    let slideImg = null;
    let camPip = false;
    let hostPipNorm = { rx: 0.94, ry: 0.94 };
    let camFacing = 'user';
    let boardBg = '#ffffff';
    let tool = 'pen';
    let color = '#0f172a';
    let lineSize = 6;
    let undoStack = [];
    let drawing = false, lx = 0, ly = 0;
    let pages = []; // Array of ImageData snapshots per page
    let curPageIdx = 0;
    const syncPgLbl = () => { const el = $('#lvPgLbl', ov); if (el) el.textContent = `${curPageIdx + 1}/${Math.max(1, pages.length)}`; };
    const saveCurPage = () => { try { pages[curPageIdx] = dCtx.getImageData(0, 0, drawLayer.width, drawLayer.height); } catch { } };
    const loadPage = (idx) => {
      if (idx < 0 || idx >= pages.length) return;
      saveCurPage();
      curPageIdx = idx;
      dCtx.clearRect(0, 0, drawLayer.width, drawLayer.height);
      if (pages[idx]) { try { dCtx.putImageData(pages[idx], 0, 0); } catch { } }
      syncPgLbl();
    };
    pages.push(null);
    syncPgLbl();

    let isLive = false;
    let liveId = '';
    let screenStream = null;
    let camStream = null;
    let micStream = null;
    let micEnabled = true;
    let audioCtx = null;
    let audioDest = null;
    let micSrc = null;
    let sysSrc = null;
    let compLoop = null;
    let vidStream = null;
    let outStream = null;
    let recorder = null;
    let recChunks = [];
    let recTimer = null;
    let recSec = 0;
    const peers = new Map(); // viewerPeerId -> { pc, pendingIce, name, roll, micOn, camOn, audioEl, videoEl, camCard, audioSrc, normPos }

    makeStageDraggable(hostPipBox, stage, (rx, ry) => {
      hostPipNorm = { rx, ry };
    });

    const saveUndo = () => {
      try {
        undoStack.push(dCtx.getImageData(0, 0, drawLayer.width, drawLayer.height));
        if (undoStack.length > 20) undoStack.shift();
      } catch (e) { }
    };

    function drawVidContain(srcEl, sw0, sh0) {
      const vw = sw0 || 1280, vh = sh0 || 720;
      const scale = Math.min(canvas.width / vw, canvas.height / vh);
      const dw = vw * scale, dh = vh * scale;
      ctx.drawImage(srcEl, (canvas.width - dw) / 2, (canvas.height - dh) / 2, dw, dh);
    }
    function drawVidCover(srcEl, sw0, sh0) {
      const vw = sw0 || 1280, vh = sh0 || 720;
      const scale = Math.max(canvas.width / vw, canvas.height / vh);
      const dw = vw * scale, dh = vh * scale;
      ctx.drawImage(srcEl, (canvas.width - dw) / 2, (canvas.height - dh) / 2, dw, dh);
    }

    function paintComposite() {
      if (mode === 'screen' && screenStream && screenVid.readyState >= 2) {
        ctx.fillStyle = '#020617';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        drawVidContain(screenVid, screenVid.videoWidth, screenVid.videoHeight);
      } else if (mode === 'cam' && camStream && camVid.readyState >= 2) {
        ctx.fillStyle = '#020617';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        drawVidCover(camVid, camVid.videoWidth, camVid.videoHeight);
      } else if (mode === 'slide' && slideImg) {
        ctx.fillStyle = '#020617';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        drawVidContain(slideImg, slideImg.naturalWidth, slideImg.naturalHeight);
      } else {
        if (boardBg === 'grid' || boardBg === 'ruled') {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.save();
          ctx.strokeStyle = boardBg === 'grid' ? 'rgba(148,163,184,0.35)' : 'rgba(96,165,250,0.4)';
          ctx.lineWidth = 1;
          const step = 42;
          for (let y = step; y < canvas.height; y += step) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(canvas.width, y); ctx.stroke(); }
          if (boardBg === 'grid') { for (let x = step; x < canvas.width; x += step) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, canvas.height); ctx.stroke(); } }
          ctx.restore();
        } else {
          ctx.fillStyle = boardBg;
          ctx.fillRect(0, 0, canvas.width, canvas.height);
        }
      }
      ctx.drawImage(drawLayer, 0, 0);

      // Draggable Host Camera PiP rendered into composite stream (synced with movable #lvHostPipBox)
      if (mode !== 'cam' && camPip && camStream && camVid.readyState >= 2) {
        const pw = Math.round(canvas.width * 0.25);
        const ph = Math.round(pw * 0.68);
        const pad = 16;
        const px = Math.round(pad + Math.max(0, Math.min(1, hostPipNorm.rx)) * Math.max(0, canvas.width - pw - pad * 2));
        const py = Math.round(pad + Math.max(0, Math.min(1, hostPipNorm.ry)) * Math.max(0, canvas.height - ph - pad * 2));
        ctx.save();
        ctx.fillStyle = '#050b18';
        ctx.fillRect(px - 3, py - 3, pw + 6, ph + 6);
        ctx.drawImage(camVid, px, py, pw, ph);
        ctx.strokeStyle = '#f5c542';
        ctx.lineWidth = 4;
        ctx.strokeRect(px, py, pw, ph);
        ctx.restore();
      }

      // Active Draggable Student Camera PiPs rendered into stream so everyone sees both Teacher & Student!
      peers.forEach((p) => {
        if (p.videoEl && p.videoEl.readyState >= 2 && p.camOn) {
          const sw = Math.round(canvas.width * 0.22);
          const sh = Math.round(sw * 0.68);
          const pad = 16;
          const pos = p.normPos || { rx: 0.04, ry: 0.04 };
          const sx = Math.round(pad + Math.max(0, Math.min(1, pos.rx)) * Math.max(0, canvas.width - sw - pad * 2));
          const sy = Math.round(pad + Math.max(0, Math.min(1, pos.ry)) * Math.max(0, canvas.height - sh - pad * 2));
          ctx.save();
          ctx.fillStyle = '#050b18';
          ctx.fillRect(sx - 2, sy - 2, sw + 4, sh + 4);
          ctx.drawImage(p.videoEl, sx, sy, sw, sh);
          ctx.strokeStyle = '#38bdf8';
          ctx.lineWidth = 3;
          ctx.strokeRect(sx, sy, sw, sh);
          ctx.restore();
        }
      });
    }
    compLoop = setInterval(paintComposite, 40); // 25fps steady output

    async function initAudioMix() {
      if (outStream) return outStream;
      vidStream = canvas.captureStream(25);
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        audioCtx = new AC();
        if (audioCtx.state === 'suspended') await audioCtx.resume().catch(() => { });
        audioDest = audioCtx.createMediaStreamDestination();
        const osc = audioCtx.createOscillator();
        const g = audioCtx.createGain();
        g.gain.value = 0.00001; // keep-alive silent carrier
        osc.connect(g); g.connect(audioDest); osc.start();
        try {
          micStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: false });
          micSrc = audioCtx.createMediaStreamSource(micStream);
          micSrc.connect(audioDest);
        } catch (e) {
          micEnabled = false;
          $('#lvMicBtn', ov).textContent = '🔇 No Mic';
          $('#lvMicBtn', ov).classList.remove('on');
        }
        outStream = new MediaStream([...vidStream.getVideoTracks(), ...audioDest.stream.getAudioTracks()]);
      } catch (e) {
        outStream = vidStream;
      }
      return outStream;
    }

    $('#lvOrientBtn', ov).onclick = async () => {
      if (recorder && recorder.state === 'recording') {
        return toast('Orientation बदलने से पहले Recording रोकें', 'err');
      }
      portrait = !portrait;
      const nw = portrait ? 720 : 1280;
      const nh = portrait ? 1280 : 720;
      $('#lvOrientBtn', ov).textContent = portrait ? '📱 9:16' : '🖥️ 16:9';
      try {
        const snap = document.createElement('canvas');
        snap.width = drawLayer.width; snap.height = drawLayer.height;
        snap.getContext('2d').drawImage(drawLayer, 0, 0);
        canvas.width = nw; canvas.height = nh;
        drawLayer.width = nw; drawLayer.height = nh;
        dCtx.drawImage(snap, 0, 0, nw, nh);
      } catch (e) {
        canvas.width = nw; canvas.height = nh;
        drawLayer.width = nw; drawLayer.height = nh;
      }
      if (vidStream) {
        const newVTrack = canvas.captureStream(25).getVideoTracks()[0];
        if (newVTrack) {
          const audioTracks = outStream ? outStream.getAudioTracks() : [];
          outStream = new MediaStream([newVTrack, ...audioTracks]);
          peers.forEach((p) => {
            const vs = p.pc.getSenders().find((s) => s.track && s.track.kind === 'video');
            if (vs) vs.replaceTrack(newVTrack).catch(() => { });
          });
        }
      }
      try {
        if (screen.orientation && screen.orientation.lock) {
          await screen.orientation.lock(portrait ? 'portrait' : 'landscape').catch(() => { });
        }
      } catch (e) { }
    };

    $('#lvHostFsBtn', ov).onclick = async () => {
      try {
        if (!document.fullscreenElement) await ov.requestFullscreen();
        else await document.exitFullscreen();
      } catch (e) { toast('Fullscreen इस ब्राउज़र में सीमित है', 'err'); }
    };

    // Drawing pointer events
    const getPt = (e) => {
      const r = canvas.getBoundingClientRect();
      return {
        x: ((e.clientX - r.left) / r.width) * canvas.width,
        y: ((e.clientY - r.top) / r.height) * canvas.height
      };
    };
    canvas.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      canvas.setPointerCapture(e.pointerId);
      saveUndo();
      drawing = true;
      const p = getPt(e);
      lx = p.x; ly = p.y;
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!drawing) return;
      const p = getPt(e);
      dCtx.save();
      dCtx.lineCap = 'round';
      dCtx.lineJoin = 'round';
      if (tool === 'eraser') {
        dCtx.globalCompositeOperation = 'destination-out';
        dCtx.lineWidth = Math.max(16, lineSize * 2.4);
        dCtx.beginPath(); dCtx.moveTo(lx, ly); dCtx.lineTo(p.x, p.y); dCtx.stroke();
      } else if (tool === 'highlighter') {
        dCtx.globalAlpha = 0.28;
        dCtx.strokeStyle = color;
        dCtx.lineCap = 'butt';
        dCtx.lineWidth = Math.max(18, lineSize * 2.8);
        dCtx.beginPath(); dCtx.moveTo(lx, ly); dCtx.lineTo(p.x, p.y); dCtx.stroke();
      } else if (tool === 'marker') {
        dCtx.globalAlpha = 0.65;
        dCtx.strokeStyle = color;
        dCtx.lineWidth = Math.max(10, lineSize * 1.8);
        dCtx.beginPath(); dCtx.moveTo(lx, ly); dCtx.lineTo(p.x, p.y); dCtx.stroke();
      } else if (tool === 'brush') {
        dCtx.globalAlpha = 0.55;
        dCtx.strokeStyle = color;
        dCtx.shadowColor = color;
        dCtx.shadowBlur = Math.max(4, lineSize);
        dCtx.lineWidth = Math.max(6, lineSize * 1.4);
        dCtx.beginPath(); dCtx.moveTo(lx, ly); dCtx.lineTo(p.x, p.y); dCtx.stroke();
      } else if (tool === 'spray') {
        dCtx.fillStyle = color;
        const dens = Math.max(12, lineSize * 2);
        const rad = Math.max(10, lineSize * 2);
        for (let i = 0; i < dens; i++) {
          const ang = Math.random() * Math.PI * 2;
          const dist = Math.random() * rad;
          dCtx.fillRect(p.x + Math.cos(ang) * dist, p.y + Math.sin(ang) * dist, 2, 2);
        }
      } else if (tool === 'calligraphy') {
        dCtx.strokeStyle = color;
        dCtx.lineCap = 'square';
        dCtx.lineWidth = Math.max(3, lineSize * 0.9);
        const off = Math.max(3, lineSize * 0.6);
        dCtx.beginPath(); dCtx.moveTo(lx - off, ly + off); dCtx.lineTo(p.x - off, p.y + off); dCtx.stroke();
        dCtx.beginPath(); dCtx.moveTo(lx + off, ly - off); dCtx.lineTo(p.x + off, p.y - off); dCtx.stroke();
      } else {
        dCtx.strokeStyle = color;
        dCtx.lineWidth = lineSize;
        dCtx.beginPath(); dCtx.moveTo(lx, ly); dCtx.lineTo(p.x, p.y); dCtx.stroke();
      }
      dCtx.restore();
      lx = p.x; ly = p.y;
    });
    const endDraw = () => { drawing = false; };
    canvas.addEventListener('pointerup', endDraw);
    canvas.addEventListener('pointercancel', endDraw);

    // Pro Whiteboard Toolbars
    if ($('#lvPenType', ov)) $('#lvPenType', ov).onchange = (e) => { tool = e.target.value; };
    ov.querySelectorAll('[data-col]').forEach((b) => {
      b.onclick = () => {
        color = b.dataset.col;
        if ($('#lvColorPick', ov)) $('#lvColorPick', ov).value = color;
        if (tool === 'eraser') { tool = 'pen'; if ($('#lvPenType', ov)) $('#lvPenType', ov).value = 'pen'; }
        ov.querySelectorAll('[data-col]').forEach((x) => x.classList.toggle('on', x.dataset.col === color));
      };
    });
    if ($('#lvColorPick', ov)) $('#lvColorPick', ov).oninput = (e) => {
      color = e.target.value;
      if (tool === 'eraser') { tool = 'pen'; if ($('#lvPenType', ov)) $('#lvPenType', ov).value = 'pen'; }
    };
    if ($('#lvSize', ov)) $('#lvSize', ov).oninput = (e) => {
      lineSize = Number(e.target.value) || 6;
      if ($('#lvSizeVal', ov)) $('#lvSizeVal', ov).textContent = String(lineSize);
    };
    $('#lvUndoBtn', ov).onclick = () => {
      const prev = undoStack.pop();
      if (prev) dCtx.putImageData(prev, 0, 0);
    };
    $('#lvClearBtn', ov).onclick = () => {
      saveUndo();
      dCtx.clearRect(0, 0, drawLayer.width, drawLayer.height);
    };
    if ($('#lvBgSelect', ov)) $('#lvBgSelect', ov).onchange = (e) => {
      boardBg = e.target.value;
      if ((boardBg === '#0b1220' || boardBg === '#14532d') && color === '#0f172a') color = '#ffffff';
      else if ((boardBg === '#ffffff' || boardBg === 'grid' || boardBg === 'ruled' || boardBg === '#fef9c3') && color === '#ffffff') color = '#0f172a';
    };
    if ($('#lvPgAdd', ov)) $('#lvPgAdd', ov).onclick = () => {
      saveCurPage();
      pages.push(null);
      loadPage(pages.length - 1);
      toast(`नया पेज ${curPageIdx + 1} जुड़ गया 📄`, 'ok');
    };
    if ($('#lvPgPrev', ov)) $('#lvPgPrev', ov).onclick = () => loadPage(curPageIdx - 1);
    if ($('#lvPgNext', ov)) $('#lvPgNext', ov).onclick = () => loadPage(curPageIdx + 1);
    if ($('#lvExportBtn', ov)) $('#lvExportBtn', ov).onclick = () => {
      try {
        const url = canvas.toDataURL('image/png');
        const a = document.createElement('a');
        a.href = url; a.download = `bbcc-board-page-${curPageIdx + 1}.png`;
        a.click();
        toast(`Page ${curPageIdx + 1} एक्सपोर्ट हो गया 💾`, 'ok');
      } catch { toast('Export असफल रहा', 'err'); }
    };
    const insPop = $('#lvInsPop', ov);
    if ($('#lvInsertBtn', ov) && insPop) {
      $('#lvInsertBtn', ov).onclick = () => { insPop.hidden = !insPop.hidden; };
      if ($('#lvInsClose', ov)) $('#lvInsClose', ov).onclick = () => { insPop.hidden = true; };
      if ($('#insFile', ov)) $('#insFile', ov).onclick = () => { insPop.hidden = true; $('#lvSlideFile', ov).click(); };
      if ($('#insText', ov)) $('#insText', ov).onclick = () => {
        insPop.hidden = true;
        const t = prompt('बोर्ड पर लिखने के लिए टेक्स्ट डालें:');
        if (!t) return;
        saveUndo();
        dCtx.save();
        dCtx.font = `bold ${Math.max(24, lineSize * 4)}px system-ui,sans-serif`;
        dCtx.fillStyle = color;
        dCtx.fillText(t, 60, 120);
        dCtx.restore();
      };
      if ($('#insTable', ov)) $('#insTable', ov).onclick = () => {
        insPop.hidden = true;
        const rows = Math.max(2, Math.min(8, Number(prompt('कितनी Rows चाहिए?', '3')) || 3));
        const cols = Math.max(2, Math.min(6, Number(prompt('कितने Columns चाहिए?', '3')) || 3));
        saveUndo();
        dCtx.save();
        dCtx.strokeStyle = color; dCtx.lineWidth = 3;
        const x0 = 60, y0 = 120, tw = canvas.width - 120, th = Math.min(420, rows * 68);
        dCtx.strokeRect(x0, y0, tw, th);
        for (let r = 1; r < rows; r++) { const y = y0 + (th / rows) * r; dCtx.beginPath(); dCtx.moveTo(x0, y); dCtx.lineTo(x0 + tw, y); dCtx.stroke(); }
        for (let c = 1; c < cols; c++) { const x = x0 + (tw / cols) * c; dCtx.beginPath(); dCtx.moveTo(x, y0); dCtx.lineTo(x, y0 + th); dCtx.stroke(); }
        dCtx.restore();
        toast(`Table (${rows}×${cols}) जुड़ गई 📊`, 'ok');
      };
      if ($('#insClearBg', ov)) $('#insClearBg', ov).onclick = () => { insPop.hidden = true; slideImg = null; mode = 'wb'; updateSrcButtons(); };
    }
    async function ensureHostCam() {
      if (camStream && camStream.getVideoTracks().some((t) => t.readyState === 'live')) return true;
      try {
        if (camStream) camStream.getTracks().forEach((t) => t.stop());
        camStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: camFacing, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
        camVid.srcObject = camStream;
        await camVid.play().catch(() => { });
        return true;
      } catch (e) {
        toast('Camera चालू नहीं हो सका (अनुमति चेक करें)', 'err');
        return false;
      }
    }
    function updateSrcButtons() {
      $('#lvSrcWb', ov).classList.toggle('on', mode === 'wb');
      $('#lvSrcSc', ov).classList.toggle('on', mode === 'screen');
      $('#lvSrcCam', ov).classList.toggle('on', mode === 'cam');
      if ($('#lvInsertBtn', ov)) $('#lvInsertBtn', ov).classList.toggle('on', mode === 'slide');
      $('#lvCamPipBtn', ov).classList.toggle('on', camPip && mode !== 'cam');
      hostPipBox.style.display = (mode !== 'cam' && camPip && camStream) ? 'block' : 'none';
    }
    $('#lvSrcWb', ov).onclick = () => { mode = 'wb'; updateSrcButtons(); };
    $('#lvSrcCam', ov).onclick = async () => {
      if (!(await ensureHostCam())) return;
      mode = 'cam';
      updateSrcButtons();
    };
    $('#lvCamPipBtn', ov).onclick = async () => {
      if (!camPip) {
        if (!(await ensureHostCam())) return;
        camPip = true;
      } else {
        camPip = false;
        if (mode !== 'cam' && camStream) { camStream.getTracks().forEach((t) => t.stop()); camStream = null; }
      }
      updateSrcButtons();
    };
    $('#lvCamFlipBtn', ov).onclick = async () => {
      camFacing = camFacing === 'user' ? 'environment' : 'user';
      if (camStream) { camStream.getTracks().forEach((t) => t.stop()); camStream = null; }
      if (mode === 'cam' || camPip) await ensureHostCam();
    };
    $('#lvSlideFile', ov).onchange = async () => {
      const f = $('#lvSlideFile', ov).files && $('#lvSlideFile', ov).files[0];
      if (!f) return;
      if (f.type === 'application/pdf' || /\.pdf$/i.test(f.name || '')) {
        toast('📄 PDF पेज बोर्ड पर लोड हो रहा है...', 'ok');
        try {
          if (!window.pdfjsLib) {
            await new Promise((res, rej) => {
              const sc = document.createElement('script');
              sc.src = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
              sc.onload = res; sc.onerror = rej;
              document.head.appendChild(sc);
            });
            window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
          }
          const ab = await f.arrayBuffer();
          const pdf = await window.pdfjsLib.getDocument({ data: ab }).promise;
          const pgNo = pdf.numPages > 1 ? Math.max(1, Math.min(pdf.numPages, Number(prompt(`PDF में ${pdf.numPages} पेज हैं — कौन सा पेज खोलें?`, '1')) || 1)) : 1;
          const page = await pdf.getPage(pgNo);
          const vp = page.getViewport({ scale: 1.6 });
          const c = document.createElement('canvas');
          c.width = vp.width; c.height = vp.height;
          await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
          const im = new Image();
          im.onload = () => { slideImg = im; mode = 'slide'; updateSrcButtons(); toast(`PDF पेज ${pgNo}/${pdf.numPages} बोर्ड पर लोड हो गया 📄`, 'ok'); };
          im.src = c.toDataURL('image/png');
        } catch {
          toast('PDF रेंडर नहीं हो सका — कृपया Photo/Screenshot चुनें', 'err');
        }
        return;
      }
      const fr = new FileReader();
      fr.onload = () => {
        const im = new Image();
        im.onload = () => { slideImg = im; mode = 'slide'; updateSrcButtons(); toast('Slide / Photo लाइव बोर्ड पर लोड हो गया 🖼️', 'ok'); };
        im.src = String(fr.result);
      };
      fr.readAsDataURL(f);
    };
    $('#lvSrcSc', ov).onclick = async () => {
      try {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
          return toast('इस मोबाइल/ऐप में OS Screen Share उपलब्ध नहीं है — ऊपर "🖼️ Slide" या "🖌️ Board + 📷 Cam" का उपयोग करें', 'err');
        }
        if (screenStream) screenStream.getTracks().forEach((t) => t.stop());
        try {
          screenStream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
        } catch (err1) {
          screenStream = await navigator.mediaDevices.getDisplayMedia({ video: true });
        }
        screenVid.srcObject = screenStream;
        await screenVid.play().catch(() => { });
        mode = 'screen';
        updateSrcButtons();
        if (audioCtx && audioDest && screenStream.getAudioTracks().length) {
          try {
            if (sysSrc) sysSrc.disconnect();
            sysSrc = audioCtx.createMediaStreamSource(new MediaStream(screenStream.getAudioTracks()));
            sysSrc.connect(audioDest);
          } catch (e) { }
        }
        screenStream.getVideoTracks()[0].onended = () => {
          mode = 'wb';
          updateSrcButtons();
        };
      } catch (e) {
        toast('Screen Share शुरू नहीं हो सकी — Mobile पर "🖼️ Slide" या "📷 Camera" चुनें', 'err');
      }
    };
    $('#lvMicBtn', ov).onclick = () => {
      if (!micStream) return toast('Mic उपलब्ध नहीं है', 'err');
      micEnabled = !micEnabled;
      micStream.getAudioTracks().forEach((t) => { t.enabled = micEnabled; });
      $('#lvMicBtn', ov).textContent = micEnabled ? '🎙️ Mic ON' : '🔇 Mic OFF';
      $('#lvMicBtn', ov).classList.toggle('on', micEnabled);
    };

    // Local Recording -> downloads direct .webm file to device (zero DB storage!)
    $('#lvRecBtn', ov).onclick = async () => {
      const btn = $('#lvRecBtn', ov);
      if (recorder && recorder.state === 'recording') {
        recorder.stop();
        clearInterval(recTimer);
        btn.textContent = '⏺️ Record';
        btn.classList.remove('red');
        return;
      }
      try {
        const stream = await initAudioMix();
        recChunks = [];
        const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus') ? 'video/webm;codecs=vp8,opus' : 'video/webm';
        recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 1400000 });
        recorder.ondataavailable = (ev) => { if (ev.data && ev.data.size > 0) recChunks.push(ev.data); };
        recorder.onstop = () => {
          const blob = new Blob(recChunks, { type: 'video/webm' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `BBCC-Live-Class-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.webm`;
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 5000);
          toast('Recording आपकी डिवाइस (Downloads) में सेव हो गई 💾✅', 'ok');
        };
        recorder.start(1000);
        recSec = 0;
        btn.classList.add('red');
        btn.textContent = '⏹️ Save (00:00)';
        recTimer = setInterval(() => {
          recSec++;
          const mm = String(Math.floor(recSec / 60)).padStart(2, '0');
          const ss = String(recSec % 60).padStart(2, '0');
          btn.textContent = `⏹️ Save (${mm}:${ss})`;
        }, 1000);
      } catch (e) { toast('Recording शुरू नहीं हो सकी', 'err'); }
    };

    $('#lvViewers', ov).onclick = () => {
      $('#lvStuDrawer', ov).classList.toggle('open');
    };

    function renderViewerDrawer() {
      const dr = $('#lvStuDrawer', ov);
      if (!dr) return;
      $('#lvViewers', ov).textContent = `👥 ${peers.size} Students ▾`;
      if (!peers.size) {
        dr.innerHTML = '<div class="mut" style="font-size:.76rem">कोई Student लाइव जुड़ेगा तो यहीं से उसका Mic व Camera खोल/बंद कर सकेंगे।</div>';
        return;
      }
      const rows = [];
      peers.forEach((p, pid) => {
        rows.push(`
        <div class="live-stu-row">
          <div><b>🎓 ${esc(p.name || 'Student')}</b>${p.roll ? ` <span class="tag">${esc(p.roll)}</span>` : ''}</div>
          <div style="display:flex;gap:6px">
            <button type="button" class="live-tool${p.micOn ? ' on' : ''}" data-smic="${esc(pid)}">${p.micOn ? '🎙️ Mic ON' : '🔇 Mic'}</button>
            <button type="button" class="live-tool${p.camOn ? ' on' : ''}" data-scam="${esc(pid)}">${p.camOn ? '📷 Cam ON' : '📷 Cam'}</button>
          </div>
        </div>`);
      });
      dr.innerHTML = rows.join('');
      dr.querySelectorAll('[data-smic]').forEach((b) => {
        b.onclick = () => {
          const pid = b.dataset.smic, entry = peers.get(pid);
          if (!entry) return;
          entry.micOn = !entry.micOn;
          api('/live/signal', { method: 'POST', body: { kind: 'ctrl', fromPeer: LIVE_PEER_ID, toPeer: pid, payload: { mic: entry.micOn, cam: entry.camOn } } }).catch(() => { });
          renderViewerDrawer();
        };
      });
      dr.querySelectorAll('[data-scam]').forEach((b) => {
        b.onclick = async () => {
          const pid = b.dataset.scam, entry = peers.get(pid);
          if (!entry) return;
          entry.camOn = !entry.camOn;
          if (entry.camOn && mode !== 'cam' && !camPip) {
            if (await ensureHostCam()) { camPip = true; updateSrcButtons(); }
          }
          if (!entry.camOn && entry.camCard) { entry.camCard.remove(); entry.camCard = null; entry.videoEl = null; }
          api('/live/signal', { method: 'POST', body: { kind: 'ctrl', fromPeer: LIVE_PEER_ID, toPeer: pid, payload: { mic: entry.micOn, cam: entry.camOn } } }).catch(() => { });
          renderViewerDrawer();
        };
      });
    }

    function cleanupPeerEntry(entry) {
      if (!entry) return;
      try { entry.pc.close(); } catch (e) { }
      if (entry.audioEl) entry.audioEl.remove();
      if (entry.camCard) entry.camCard.remove();
      if (entry.audioSrc) try { entry.audioSrc.disconnect(); } catch (e) { }
    }

    // WebRTC Host peer handler (supports Host->Student stream AND Student->Host Mic/Cam controlled by Staff)
    async function handleLiveSignal(msg) {
      if (!isLive || msg.liveId !== liveId) return;
      const from = msg.fromPeer;
      if (!from) return;
      if (msg.kind === 'join') {
        if (peers.has(from)) { cleanupPeerEntry(peers.get(from)); peers.delete(from); }
        const pc = new RTCPeerConnection(RTC_CFG);
        const entry = { pc, pendingIce: [], name: msg.fromName || 'Student', roll: '', micOn: false, camOn: false, audioEl: null, videoEl: null, camCard: null, audioSrc: null, normPos: { rx: 0.04, ry: 0.04 } };
        peers.set(from, entry);
        const stream = await initAudioMix();
        stream.getTracks().forEach((tr) => pc.addTrack(tr, stream));
        pc.onicecandidate = (ev) => {
          if (ev.candidate) {
            api('/live/signal', { method: 'POST', body: { kind: 'ice', fromPeer: LIVE_PEER_ID, toPeer: from, payload: ev.candidate } }).catch(() => { });
          }
        };
        pc.ontrack = (ev) => {
          const track = ev.track;
          const st = ev.streams && ev.streams[0] ? ev.streams[0] : new MediaStream([track]);
          if (track.kind === 'audio') {
            if (!entry.audioEl) {
              entry.audioEl = document.createElement('audio');
              entry.audioEl.autoplay = true;
              ov.appendChild(entry.audioEl);
            }
            entry.audioEl.srcObject = st;
            entry.audioEl.play().catch(() => { });
            if (audioCtx && audioDest && !entry.audioSrc) {
              try { entry.audioSrc = audioCtx.createMediaStreamSource(st); entry.audioSrc.connect(audioDest); } catch (e) { }
            }
          } else if (track.kind === 'video') {
            if (!entry.camCard) {
              const card = document.createElement('div');
              card.className = 'live-pip-box stu';
              card.style.left = '12px';
              card.style.top = '12px';
              card.innerHTML = `<video autoplay muted playsinline></video><span class="live-pip-lbl">🎓 ${esc(entry.name)} (Move)</span>`;
              stage.appendChild(card);
              makeStageDraggable(card, stage, (rx, ry) => { entry.normPos = { rx, ry }; });
              entry.camCard = card;
              entry.videoEl = $('video', card);
            }
            entry.videoEl.srcObject = st;
            entry.videoEl.play().catch(() => { });
          }
        };
        renderViewerDrawer();
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        await api('/live/signal', { method: 'POST', body: { kind: 'offer', fromPeer: LIVE_PEER_ID, toPeer: from, payload: offer } }).catch(() => { });
      } else if (msg.kind === 'answer' && msg.payload) {
        const entry = peers.get(from);
        if (entry) {
          await entry.pc.setRemoteDescription(new RTCSessionDescription(msg.payload));
          for (const c of entry.pendingIce) await entry.pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => { });
          entry.pendingIce = [];
        }
      } else if (msg.kind === 'stu_offer' && msg.payload) {
        const entry = peers.get(from);
        if (entry) {
          await entry.pc.setRemoteDescription(new RTCSessionDescription(msg.payload));
          const ans = await entry.pc.createAnswer();
          await entry.pc.setLocalDescription(ans);
          await api('/live/signal', { method: 'POST', body: { kind: 'stu_answer', fromPeer: LIVE_PEER_ID, toPeer: from, payload: ans } }).catch(() => { });
        }
      } else if (msg.kind === 'stu_media' && msg.payload) {
        const entry = peers.get(from);
        if (entry) {
          entry.micOn = Boolean(msg.payload.mic);
          entry.camOn = Boolean(msg.payload.cam);
          if (!entry.camOn && entry.camCard) { entry.camCard.remove(); entry.camCard = null; entry.videoEl = null; }
          renderViewerDrawer();
        }
      } else if (msg.kind === 'ice' && msg.payload) {
        const entry = peers.get(from);
        if (entry) {
          if (entry.pc.remoteDescription) await entry.pc.addIceCandidate(new RTCIceCandidate(msg.payload)).catch(() => { });
          else entry.pendingIce.push(msg.payload);
        }
      } else if (msg.kind === 'leave') {
        const entry = peers.get(from);
        if (entry) { cleanupPeerEntry(entry); peers.delete(from); renderViewerDrawer(); }
      }
    }
    window.__onLiveSignal = handleLiveSignal;

    $('#lvGoBtn', ov).onclick = async () => {
      const btn = $('#lvGoBtn', ov);
      const badge = $('#lvBadge', ov);
      if (!isLive) {
        btn.disabled = true;
        try {
          await initAudioMix();
          const title = ($('#lvTitle', ov).value || '').trim() || 'Live Class';
          const r = await api('/live/start', { method: 'POST', body: { title, hostPeerId: LIVE_PEER_ID } });
          isLive = true;
          liveId = r.live.id;
          badge.className = 'live-badge on';
          badge.textContent = '🔴 LIVE ON AIR';
          btn.textContent = '⏹️ End Live';
          toast('Live Class शुरू हो गई! सभी Students को Push Notification भेज दिया गया 🔴🔔', 'ok');
        } catch (e) { toast(e.message, 'err'); }
        finally { btn.disabled = false; }
      } else {
        await api('/live/stop', { method: 'POST' }).catch(() => { });
        isLive = false;
        peers.forEach(cleanupPeerEntry);
        peers.clear();
        renderViewerDrawer();
        badge.className = 'live-badge';
        badge.textContent = '⚪ समाप्त';
        btn.textContent = '🔴 Go Live';
        toast('Live Class समाप्त कर दी गई', 'ok');
      }
    };

    $('#lvCloseBtn', ov).onclick = async () => {
      if (recorder && recorder.state === 'recording') {
        recorder.stop();
        clearInterval(recTimer);
      }
      if (isLive) await api('/live/stop', { method: 'POST' }).catch(() => { });
      clearInterval(compLoop);
      if (window.__onLiveSignal === handleLiveSignal) window.__onLiveSignal = null;
      peers.forEach(cleanupPeerEntry);
      peers.clear();
      if (screenStream) screenStream.getTracks().forEach((t) => t.stop());
      if (camStream) camStream.getTracks().forEach((t) => t.stop());
      if (micStream) micStream.getTracks().forEach((t) => t.stop());
      if (audioCtx) audioCtx.close().catch(() => { });
      ov.remove();
    };
  }

  function openLiveViewerSheet(liveInfo) {
    if ($('.live-ov') || !liveInfo) return;
    const ov = document.createElement('div');
    ov.className = 'live-ov';
    ov.innerHTML = `
    <div class="live-stage player-mode" id="lvStuStage">
      <div class="live-hud-top">
        <div style="display:flex;align-items:center;gap:8px;min-width:0">
          <span class="live-badge on" id="lvStuTimer">🔴 LIVE • 00:00</span>
          <div style="min-width:0">
            <b style="display:block;font-size:.86rem;color:var(--gold);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(liveInfo.title)}</b>
            <small class="mut" style="font-size:.7rem">${esc(liveInfo.hostName)}</small>
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:6px">
          <span class="tag" id="lvConnState">⏳ जुड़ रहा है...</span>
          <span class="tag" id="lvStuMediaTag" style="display:none"></span>
        </div>
      </div>

      <video id="lvRemoteVid" class="main-vid" autoplay playsinline></video>

      <div class="live-pip-box stu" id="lvSelfCamBox" style="display:none;right:12px;bottom:68px">
        <video id="lvSelfCam" autoplay muted playsinline></video>
        <span class="live-pip-lbl">📷 आप (Move करें)</span>
      </div>

      <button type="button" class="live-center-play" id="lvCenterPlay" style="display:none">▶ Tap to Play Sound 🔊</button>

      <div class="live-hud-bot">
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
          <button type="button" class="live-pbtn on" id="lvSoundBtn">🔊 Sound</button>
          <button type="button" class="live-pbtn" id="lvFitBtn">📺 Fill Screen</button>
          <button type="button" class="live-pbtn" id="lvRotBtn">🔄 Rotate</button>
          <button type="button" class="live-pbtn" id="lvStuFsBtn">⛶ Full</button>
        </div>
        <div style="display:flex;align-items:center;gap:6px">
          <button type="button" class="live-pbtn" id="lvRejoinBtn">🔄</button>
          <button type="button" class="live-pbtn" id="lvStuClose" style="border-color:var(--bad);color:#fca5a5">✕ बंद</button>
        </div>
      </div>
    </div>`;
    document.body.appendChild(ov);

    const stage = $('#lvStuStage', ov);
    const vid = $('#lvRemoteVid', ov);
    const selfBox = $('#lvSelfCamBox', ov);
    const selfCam = $('#lvSelfCam', ov);
    const stEl = $('#lvConnState', ov);
    const mediaTag = $('#lvStuMediaTag', ov);
    const centerPlay = $('#lvCenterPlay', ov);
    const timerEl = $('#lvStuTimer', ov);

    makeStageDraggable(selfBox, stage);

    let pc = null;
    let pendingIce = [];
    let stuMicStream = null;
    let stuCamStream = null;
    let micSender = null;
    let camSender = null;
    let isFill = false;
    let isLand = false;
    let hudTm = null;
    let sec = 0;

    const liveClk = setInterval(() => {
      sec++;
      const m = String(Math.floor(sec / 60)).padStart(2, '0');
      const s = String(sec % 60).padStart(2, '0');
      timerEl.textContent = `🔴 LIVE • ${m}:${s}`;
    }, 1000);

    function bumpHud() {
      stage.classList.remove('hud-hidden');
      clearTimeout(hudTm);
      hudTm = setTimeout(() => { if (document.body.contains(ov)) stage.classList.add('hud-hidden'); }, 4500);
    }
    stage.addEventListener('click', (e) => {
      if (e.target.closest('button,.live-pip-box')) { bumpHud(); return; }
      if (stage.classList.contains('hud-hidden')) bumpHud();
      else stage.classList.add('hud-hidden');
    });
    bumpHud();

    function stopStuTracks() {
      if (stuMicStream) { stuMicStream.getTracks().forEach((t) => t.stop()); stuMicStream = null; }
      if (stuCamStream) { stuCamStream.getTracks().forEach((t) => t.stop()); stuCamStream = null; }
      selfBox.style.display = 'none';
      selfCam.srcObject = null;
    }

    async function applyHostControl({ mic, cam }) {
      if (!pc) return;
      let changed = false;
      try {
        if (mic) {
          if (!stuMicStream) {
            stuMicStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
            const tr = stuMicStream.getAudioTracks()[0];
            if (micSender) await micSender.replaceTrack(tr);
            else micSender = pc.addTrack(tr, stuMicStream);
            changed = true;
          }
        } else if (stuMicStream) {
          stuMicStream.getTracks().forEach((t) => t.stop());
          stuMicStream = null;
          if (micSender) try { pc.removeTrack(micSender); micSender = null; changed = true; } catch (e) { }
        }

        if (cam) {
          if (!stuCamStream) {
            stuCamStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 360 } }, audio: false });
            const tr = stuCamStream.getVideoTracks()[0];
            if (camSender) await camSender.replaceTrack(tr);
            else camSender = pc.addTrack(tr, stuCamStream);
            selfCam.srcObject = stuCamStream;
            selfBox.style.display = 'block';
            changed = true;
          }
        } else if (stuCamStream) {
          stuCamStream.getTracks().forEach((t) => t.stop());
          stuCamStream = null;
          selfBox.style.display = 'none';
          selfCam.srcObject = null;
          if (camSender) try { pc.removeTrack(camSender); camSender = null; changed = true; } catch (e) { }
        }

        if (changed) {
          const reoffer = await pc.createOffer();
          await pc.setLocalDescription(reoffer);
          await api('/live/signal', { method: 'POST', body: { kind: 'stu_offer', fromPeer: LIVE_PEER_ID, toPeer: liveInfo.hostPeerId, payload: reoffer } });
        }
        const parts = [];
        if (stuMicStream) parts.push('🎙️ Mic ON');
        if (stuCamStream) parts.push('📷 Cam ON');
        mediaTag.style.display = parts.length ? 'inline-block' : 'none';
        mediaTag.textContent = parts.join(' • ');
        if (parts.length) toast(`Faculty ने आपका ${parts.join(' व ')} चालू किया ✅`, 'ok');
        else toast('Faculty ने आपका Mic/Camera बंद किया', 'ok');
      } catch (e) {
        toast('Mic/Camera अनुमति अस्वीकार या डिवाइस उपलब्ध नहीं', 'err');
      }
      api('/live/signal', { method: 'POST', body: { kind: 'stu_media', fromPeer: LIVE_PEER_ID, toPeer: liveInfo.hostPeerId, payload: { mic: Boolean(stuMicStream), cam: Boolean(stuCamStream) } } }).catch(() => { });
    }

    async function connectPeer() {
      stopStuTracks();
      micSender = null; camSender = null;
      if (pc) { try { pc.close(); } catch (e) { } }
      pendingIce = [];
      stEl.textContent = '⏳ कनेक्ट...';
      pc = new RTCPeerConnection(RTC_CFG);
      pc.ontrack = (ev) => {
        if (vid.srcObject !== ev.streams[0]) {
          vid.srcObject = ev.streams[0];
          vid.play().then(() => { centerPlay.style.display = 'none'; }).catch(() => {
            vid.muted = true;
            vid.play().catch(() => { });
            centerPlay.style.display = 'block';
            $('#lvSoundBtn', ov).textContent = '🔇 Unmute';
            $('#lvSoundBtn', ov).classList.remove('on');
          });
        }
        stEl.textContent = '🟢 HD Live';
      };
      pc.onicecandidate = (ev) => {
        if (ev.candidate) {
          api('/live/signal', { method: 'POST', body: { kind: 'ice', fromPeer: LIVE_PEER_ID, toPeer: liveInfo.hostPeerId, payload: ev.candidate } }).catch(() => { });
        }
      };
      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'connected') stEl.textContent = '🟢 HD Live';
        else if (pc.connectionState === 'failed') stEl.textContent = '⚠️ 🔄 दबाएं';
      };
      await api('/live/signal', { method: 'POST', body: { kind: 'join', fromPeer: LIVE_PEER_ID, toPeer: liveInfo.hostPeerId } }).catch(() => { });
    }

    const onSig = async (msg) => {
      if (msg.liveId !== liveInfo.id || !pc) return;
      if (msg.kind === 'offer' && msg.payload) {
        await pc.setRemoteDescription(new RTCSessionDescription(msg.payload));
        for (const c of pendingIce) await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => { });
        pendingIce = [];
        const ans = await pc.createAnswer();
        await pc.setLocalDescription(ans);
        await api('/live/signal', { method: 'POST', body: { kind: 'answer', fromPeer: LIVE_PEER_ID, toPeer: liveInfo.hostPeerId, payload: ans } }).catch(() => { });
      } else if (msg.kind === 'stu_answer' && msg.payload) {
        await pc.setRemoteDescription(new RTCSessionDescription(msg.payload));
      } else if (msg.kind === 'ctrl' && msg.payload) {
        await applyHostControl(msg.payload);
      } else if (msg.kind === 'ice' && msg.payload) {
        if (pc.remoteDescription) await pc.addIceCandidate(new RTCIceCandidate(msg.payload)).catch(() => { });
        else pendingIce.push(msg.payload);
      }
    };
    const onLiveState = (msg) => {
      if (msg.action === 'stop') {
        toast('Live Class समाप्त हो गई ✅', 'ok');
        closeViewer();
      }
    };
    window.__onLiveSignal = onSig;
    window.__onLiveClassState = onLiveState;

    function closeViewer() {
      clearInterval(liveClk);
      clearTimeout(hudTm);
      stopStuTracks();
      try { if (document.fullscreenElement) document.exitFullscreen().catch(() => { }); } catch (e) { }
      api('/live/signal', { method: 'POST', body: { kind: 'leave', fromPeer: LIVE_PEER_ID, toPeer: liveInfo.hostPeerId } }).catch(() => { });
      if (window.__onLiveSignal === onSig) window.__onLiveSignal = null;
      if (window.__onLiveClassState === onLiveState) window.__onLiveClassState = null;
      if (pc) { try { pc.close(); } catch (e) { } }
      ov.remove();
    }

    const unmuteAndPlay = () => {
      vid.muted = false;
      vid.play().catch(() => { });
      centerPlay.style.display = 'none';
      $('#lvSoundBtn', ov).textContent = '🔊 Sound';
      $('#lvSoundBtn', ov).classList.add('on');
    };
    centerPlay.onclick = unmuteAndPlay;
    $('#lvSoundBtn', ov).onclick = () => {
      if (vid.muted) { unmuteAndPlay(); toast('Audio ON 🔊', 'ok'); }
      else { vid.muted = true; $('#lvSoundBtn', ov).textContent = '🔇 Muted'; $('#lvSoundBtn', ov).classList.remove('on'); }
    };
    $('#lvFitBtn', ov).onclick = () => {
      isFill = !isFill;
      vid.classList.toggle('fill', isFill);
      $('#lvFitBtn', ov).classList.toggle('on', isFill);
      $('#lvFitBtn', ov).textContent = isFill ? '📺 Fit Screen' : '📺 Fill Screen';
    };
    $('#lvRotBtn', ov).onclick = async () => {
      isLand = !isLand;
      $('#lvRotBtn', ov).classList.toggle('on', isLand);
      let locked = false;
      try {
        if (screen.orientation && screen.orientation.lock) {
          if (isLand && !document.fullscreenElement) await ov.requestFullscreen().catch(() => { });
          await screen.orientation.lock(isLand ? 'landscape' : 'portrait');
          locked = true;
        }
      } catch (e) { }
      if (!locked) ov.classList.toggle('force-land', isLand);
    };
    $('#lvStuFsBtn', ov).onclick = async () => {
      try {
        if (!document.fullscreenElement) { await ov.requestFullscreen(); $('#lvStuFsBtn', ov).classList.add('on'); }
        else { await document.exitFullscreen(); $('#lvStuFsBtn', ov).classList.remove('on'); }
      } catch (e) { toast('Fullscreen इस ब्राउज़र में सीमित है — Fill Screen या Rotate उपयोग करें', 'err'); }
    };
    $('#lvRejoinBtn', ov).onclick = connectPeer;
    $('#lvStuClose', ov).onclick = closeViewer;
    connectPeer();
  }

  // Native Android / TWA bridge to register or refresh FCM token with zero polling
  window.bbccRegisterFcmToken = async function (token, platform = 'android') {
    if (!token) return false;
    try {
      await api('/fcm/register', { method: 'POST', body: { token: String(token), platform } });
      return true;
    } catch (e) { return false; }
  };

  let sseSyncTimer = null;
  function startLiveDbSync() {
    if (typeof EventSource === 'undefined') return;
    if (window.__bbccSse) { try { window.__bbccSse.close(); } catch (e) { } window.__bbccSse = null; }
    try {
      const sseUrl = '/api/events?peerId=' + encodeURIComponent(LIVE_PEER_ID) + (S.token ? ('&token=' + encodeURIComponent(S.token)) : '');
      const es = new EventSource(sseUrl);
      window.__bbccSse = es;
      es.onmessage = (ev) => {
        let msg = {};
        try { msg = JSON.parse(ev.data || '{}'); } catch (e) { return; }
        if (!msg.col || msg.col === 'connected') return;
        if (msg.col === 'live_sig') {
          if (typeof window.__onLiveSignal === 'function') window.__onLiveSignal(msg);
          return;
        }
        if (msg.col === 'live_class') {
          if (typeof window.__onLiveClassState === 'function') window.__onLiveClassState(msg);
          if (msg.action === 'start' && S.user && S.user.role === 'student') {
            toast(`🔴 LIVE CLASS शुरू हुई: ${(msg.live && msg.live.title) || 'Live'}!`, 'ok');
          }
          if (typeof window.__reloadActiveView === 'function') window.__reloadActiveView();
          return;
        }
        if (msg.col === 'wa_msg') {
          if (typeof window.__onWaMsg === 'function') window.__onWaMsg(msg);
          if (S.user && msg.msg && msg.msg.fromId !== S.user.id && !$('.wa-ov')) {
            bumpWaBadge(false);
            toast(`💬 ${msg.msg.fromName || 'New message'}: BBCC Chat में संदेश आया है!`, 'ok');
          }
          return;
        }
        if (msg.col === 'wa_read') {
          if (typeof window.__onWaRead === 'function') window.__onWaRead(msg);
          return;
        }
        if (msg.col === 'wa_call') {
          if (msg.kind === 'offer' && S.user) {
            openWaCallOverlay({ peer: { id: msg.fromId, name: msg.fromName, photoUrl: msg.fromPhoto }, mode: msg.mode, isIncoming: true, offerPayload: msg.payload });
          } else if (__activeWaCall && __activeWaCall.peerId === msg.fromId) {
            __activeWaCall.onSignal(msg);
          }
          return;
        }
        if (msg.col === 'bharti_chats') {
          if (typeof window.__reloadActiveBharti === 'function') window.__reloadActiveBharti();
          return;
        }
        if (msg.col === 'app_update') {
          showAppUpdateBanner(msg.version || 'v38', msg.message || '');
          return;
        }
        if (msg.col === 'push_alert') {
          if (S.user) {
            const forMe = (msg.target === 'student' && msg.targetUserId === S.user.id) || (msg.target === 'all' && S.user.role === 'student');
            if (forMe && msg.title) toast(`🔔 ${msg.title}: ${msg.body || ''}`, 'ok');
          }
          return;
        }
        if (msg.col === 'bharti_live_req') {
          if (S.user && (S.user.role === 'admin' || S.user.role === 'teacher' || hasPerm('bharti_chat'))) {
            toast(`💬 Live Chat Request: ${msg.who || 'Student/Visitor'} आपसे बात करना चाहता है!`, 'ok');
          }
          return;
        }
        // Only reload active view on genuine shared content updates (never on visits/telemetry/typing)
        const RELOAD_COLS = new Set(['library', 'series', 'useful_links', 'jobs', 'mcq_test', 'mcq_tests', 'settings']);
        if (!RELOAD_COLS.has(msg.col)) return;
        clearTimeout(sseSyncTimer);
        sseSyncTimer = setTimeout(async () => {
          if ((msg.col === 'library' || msg.col === 'series') && S.user && S.user.role === 'student') {
            toast('📚 E-Library में नए Notes / PDF आए हैं!', 'ok');
          }
          if (['settings', 'library', 'series'].includes(msg.col)) {
            try { S.cfg = await api('/config'); } catch (e) { }
          }
          // Never interrupt user while typing in a form or inside any modal/window/live class
          const activeTag = document.activeElement ? document.activeElement.tagName : '';
          const isTyping = activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT';
          const hasOverlay = !!document.querySelector('.ov, .bharti-ov, .doc-viewer-ov, .live-ov');
          if (isTyping || hasOverlay) return;
          if (document.body.classList.contains('site-mode')) {
            if (typeof loadPublicLibraryGrid === 'function') loadPublicLibraryGrid();
            return;
          }
          if (typeof window.__reloadActiveView === 'function') {
            window.__reloadActiveView();
          }
        }, 450);
      };
    } catch (e) { }
  }

  // ------------------------------------------------------------ boot
  (async function boot() {
    const t0 = Date.now();
    const appMode = isAppMode();
    try { S.cfg = await api('/config'); } catch (e) { S.cfg = {}; }
    if (S.token) {
      try { S.user = (await api('/me')).user; }
      catch (e) { if (e.status === 401) { S.token = null; try { localStorage.removeItem('bbcc_t'); } catch (x) { } } else toast(e.message, 'err'); }
    }

    const wantsPortalRoute = /^#\/(dash|students|library|payments|menu|staff|profile|settings)/.test(location.hash);

    if (appMode) {
      const sp = $('#splash');
      const site = (S.cfg && S.cfg.site) || {};
      const leaders = [];
      if (site.founder && (site.founder.name || site.founder.photoUrl)) {
        leaders.push({ name: site.founder.name || 'श्री संतोष कुमार (Santosh Sir)', role: site.founder.designation || 'Founder & Director', photoUrl: site.founder.photoUrl || '/santosh_sir.jpeg' });
      }
      if (Array.isArray(site.directors)) {
        site.directors.forEach((d) => {
          if (d && (d.name || d.photoUrl)) leaders.push({ name: d.name || 'Director', role: d.designation || 'Director', photoUrl: d.photoUrl || '/santosh_sir.jpeg' });
        });
      }
      if (!leaders.length) {
        leaders.push({ name: 'श्री संतोष कुमार (Santosh Sir)', role: 'Founder & Managing Director', photoUrl: '/santosh_sir.jpeg' });
      }
      if (sp) {
        sp.innerHTML = `
        <img src="${esc(site.logoUrl || '/icons/icon-192.png')}" alt="BBCC" onerror="this.src='/icons/icon-192.png'">
        <h1>${esc(site.boardTitle || 'BBCC SKILL HUB')}</h1>
        <p>${esc(site.boardSubTitle || 'Bal Bharti Coaching Center')}</p>
        <div class="bar"><span></span></div>`;
      }
      if (location.hash.startsWith('#/student-update')) { renderPublicStudentUpdatePage(); }
      else if (location.hash.startsWith('#/result')) { if (S.user) { shell(); go(); } else renderPublicResultChecker(false); }
      else if (S.user) { shell(); go(); } else home();
      setTimeout(() => { if (sp) { sp.classList.add('out'); setTimeout(() => sp.remove(), 350); } }, Math.max(0, 1400 - (Date.now() - t0)));
    } else {
      const s = $('#splash'); if (s) s.remove();
      if (location.hash.startsWith('#/student-update')) { renderPublicStudentUpdatePage(); }
      else if (location.hash.startsWith('#/result')) { if (S.user) { shell(); go(); } else renderPublicResultChecker(false); }
      else if (S.user && wantsPortalRoute) { shell(); go(); }
      else websiteHome(true);
    }
    startLiveDbSync();
    playWelcomeVoiceAndBgm(S.user ? S.user.name : '');
    ensureNotificationPromptOnOpen();
    reportAppInstall();
    checkAppVersionUpdate();
    applyAutoSeasonalTheme();
    window.addEventListener('offline', () => {
      toast('📴 Offline Mode — सेव किए हुए नोट्स व PDF खुलेंगे', 'ok');
    });
    window.addEventListener('online', async () => {
      toast('🟢 Online — सभी डेटा पुनः सिंक हो रहे हैं...', 'ok');
      try { startLiveDbSync(); } catch { }
      try { reportAppInstall(); } catch { }
      try { S.cfg = await api('/config'); } catch { }
      if (S.token) { try { S.user = (await api('/me')).user; } catch { } }
      if (typeof window.__reloadActiveView === 'function') window.__reloadActiveView();
    });
    if ('serviceWorker' in navigator && navigator.serviceWorker) {
      navigator.serviceWorker.addEventListener('message', (ev) => {
        if (ev.data && ev.data.type === 'PUSH_NAV' && ev.data.url && S.user) {
          const u = String(ev.data.url);
          const hIdx = u.indexOf('#');
          if (hIdx >= 0) {
            location.hash = u.slice(hIdx);
            go();
          }
        }
      });
    }
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && S.token && !document.querySelector('.ov, .bharti-ov, .doc-viewer-ov, .live-ov')) {
        api('/me').then((r) => { S.user = r.user; }).catch(() => { });
      }
    });
  })();

  function getDeviceId() {
    try {
      let id = localStorage.getItem('bbcc_dev_id');
      if (!id) { id = 'dev_' + Math.random().toString(36).slice(2) + Date.now().toString(36); localStorage.setItem('bbcc_dev_id', id); }
      return id;
    } catch { return 'dev_tmp'; }
  }
  function reportAppInstall(forceMode) {
    try {
      const ua = navigator.userAgent || '';
      const isApk = Boolean(window.Capacitor) || /BBCCApp/i.test(ua);
      const apkVerMatch = ua.match(/BBCCApp\/v?([0-9.]+)/i);
      const apkVersion = apkVerMatch ? apkVerMatch[1] : (isApk ? '1.0.1' : '');
      const plat = isApk ? 'Android APK' : (/android/i.test(ua) ? 'Android' : (/iphone|ipad/i.test(ua) ? 'iOS' : 'Desktop/Web'));
      const mode = forceMode || (isAppMode() ? 'app' : 'web');
      api('/app/install', {
        method: 'POST',
        body: { deviceId: getDeviceId(), mode, isApk, apkVersion, platform: plat, appVersion: (S.cfg && S.cfg.appVersion) || 'v30' }
      }).catch(() => { });
    } catch { }
  }
  window.addEventListener('appinstalled', () => { reportAppInstall('app'); toast('BBCC App इंस्टॉल हो गया ✅', 'ok'); });

  function applyAppUpdate(ver) {
    try { localStorage.setItem('bbcc_app_ver', ver); } catch { }
    const done = () => { location.href = location.pathname + '?u=' + Date.now() + (location.hash || ''); };
    Promise.all([
      (window.caches ? caches.keys().then((ks) => Promise.all(ks.map((k) => caches.delete(k)))) : Promise.resolve()),
      (navigator.serviceWorker ? navigator.serviceWorker.getRegistrations().then((rs) => Promise.all(rs.map((r) => r.update()))) : Promise.resolve())
    ]).then(done).catch(done);
  }
  function showAppUpdateBanner(ver, msg) {
    if ($('#bbccUpdatePop')) return;
    const bar = document.createElement('div');
    bar.id = 'bbccUpdatePop';
    bar.style.cssText = 'position:fixed;left:12px;right:12px;bottom:calc(74px + env(safe-area-inset-bottom));z-index:1100;background:linear-gradient(135deg,#0f172a,#1e1b4b);border:1.5px solid #f5c542;border-radius:16px;padding:12px 14px;display:flex;align-items:center;justify-content:space-between;gap:10px;box-shadow:0 12px 36px rgba(0,0,0,.7)';
    bar.innerHTML = `<div style="min-width:0"><b style="color:#fde68a;display:block;font-size:.9rem">🚀 नया App Update (${esc(ver)})</b><span style="font-size:.76rem;color:#cbd5e1">${esc(msg || 'नए फीचर्स और बेहतर स्पीड के लिए अभी अपडेट करें')}</span></div>
      <div style="display:flex;gap:6px;flex:none">
        <button type="button" class="btn sm" id="bbccUpdNow">🔄 Update</button>
        <button type="button" class="pill-btn" id="bbccUpdX" style="padding:4px 8px">✕</button>
      </div>`;
    document.body.appendChild(bar);
    $('#bbccUpdNow', bar).onclick = () => applyAppUpdate(ver);
    $('#bbccUpdX', bar).onclick = () => bar.remove();
  }
  function checkAppVersionUpdate() {
    const serverVer = (S.cfg && S.cfg.appVersion) || '';
    if (!serverVer) return;
    try {
      const localVer = localStorage.getItem('bbcc_app_ver') || '';
      if (localVer && localVer !== serverVer) showAppUpdateBanner(serverVer, '');
      else if (!localVer) localStorage.setItem('bbcc_app_ver', serverVer);
    } catch { }
  }

  // ---- Auto Pre-Festival & Weather/Season Theme Engine
  function pickAutoTheme(now = new Date()) {
    const m = now.getMonth() + 1; // 1-12
    const d = now.getDate();      // 1-31
    const y = now.getFullYear();
    const md = m * 100 + d;
    // Festival windows end 1 day after the festival date and automatically move to the next theme
    if (md >= 1220 && md <= 1226) return { id: 'xmas', label: '🎄 Christmas Theme' };
    if (md >= 1227 || md <= 103) return { id: 'newyear', label: '🎉 Happy New Year Theme' };
    if (md >= 108 && md <= 115) return { id: 'makar', label: '🪁 Makar Sankranti Theme' };
    if (md >= 120 && md <= 126) return { id: 'republic', label: '🇮🇳 Republic Day Theme' };
    if (md >= 128 && md <= 205) return { id: 'saraswati', label: '🌼 Saraswati Puja Theme' };
    if (md >= 210 && md <= 217) return { id: 'shivratri', label: '🔱 Maha Shivratri Theme' };
    if ((y === 2026 && md >= 226 && md <= 305) || (y === 2027 && md >= 315 && md <= 322)) return { id: 'holi', label: '🎨 Holi Festival Theme' };
    if (md >= 322 && md <= 417) return { id: 'navratri', label: '🌺 Navratri & Ram Navami Theme' };
    if (md >= 809 && md <= 815) return { id: 'independence', label: '🇮🇳 Independence Day Theme' };
    if (md >= 822 && md <= 906) return { id: 'rakhi', label: '🦚 Janmashtami & Rakhi Theme' };
    if (md >= 1010 && md <= 1022) return { id: 'durga', label: '🪔 Durga Puja & Dussehra Theme' };
    if (md >= 1025 && md <= 1116) return { id: 'diwali', label: '✨ Diwali & Chhath Puja Theme' };
    // Automatic Weather / Season fallback
    if (m === 2 || m === 3) return { id: 'spring', label: '🌸 Spring (वसंत)' };
    if (m >= 4 && m <= 6) return { id: 'summer', label: '☀️ Summer (गर्मी)' };
    if (m >= 7 && m <= 9) return { id: 'monsoon', label: '🌧️ Monsoon (बारिश)' };
    if (m === 10 || m === 11) return { id: 'autumn', label: '🍂 Autumn (शरद)' };
    return { id: 'winter', label: '❄️ Winter (सर्दी)' };
  }
  let __themeFxRaf = 0;
  let __liveWxState = null;
  async function loadLiveWeatherState(th) {
    try {
      const cached = JSON.parse(localStorage.getItem('bbcc_wx_cache') || 'null');
      if (cached && (Date.now() - cached.ts) < 30 * 60 * 1000) return cached;
      let lat = 25.6, lon = 85.1;
      if (navigator.permissions && navigator.geolocation) {
        try {
          const perm = await navigator.permissions.query({ name: 'geolocation' });
          if (perm.state === 'granted') {
            const pos = await new Promise((res, rej) => navigator.geolocation.getCurrentPosition(res, rej, { timeout: 3000 }));
            lat = pos.coords.latitude; lon = pos.coords.longitude;
          }
        } catch { }
      }
      const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(2)}&longitude=${lon.toFixed(2)}&current=temperature_2m,weather_code`);
      if (!r.ok) throw new Error('wx');
      const d = await r.json();
      const temp = Number(d?.current?.temperature_2m);
      const code = Number(d?.current?.weather_code);
      const isRainCode = (code >= 51 && code <= 67) || (code >= 80 && code <= 82) || (code >= 95 && code <= 99);
      const isSnowCode = (code >= 71 && code <= 77) || code === 85 || code === 86;
      const mode = isRainCode ? 'rain' : (isSnowCode || temp <= 18 ? 'snow' : (temp >= 30 ? 'fire' : 'leaf'));
      const out = { ts: Date.now(), temp: Number.isFinite(temp) ? Math.round(temp) : null, mode };
      localStorage.setItem('bbcc_wx_cache', JSON.stringify(out));
      return out;
    } catch {
      const fb = th.id === 'monsoon' ? 'rain' : (th.id === 'summer' ? 'fire' : ((th.id === 'xmas' || th.id === 'winter') ? 'snow' : 'leaf'));
      return { ts: Date.now(), temp: null, mode: fb };
    }
  }
  function startLiveThemeCanvas(th, wxOverride = null) {
    try {
      if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      if (!wxOverride && !__liveWxState) {
        loadLiveWeatherState(th).then((wx) => {
          __liveWxState = wx;
          startLiveThemeCanvas(th, wx);
        }).catch(() => { });
      }
      const wx = wxOverride || __liveWxState || { mode: (th.id === 'monsoon' ? 'rain' : (th.id === 'summer' ? 'fire' : ((th.id === 'xmas' || th.id === 'winter') ? 'snow' : 'leaf'))) };
      const mode = wx.mode || 'snow';

      let cv = document.getElementById('bbccThemeFx');
      if (!cv) {
        cv = document.createElement('canvas');
        cv.id = 'bbccThemeFx';
        cv.className = 'theme-fx-canvas';
        const bgEl = document.querySelector('.bg');
        if (bgEl && bgEl.nextSibling) document.body.insertBefore(cv, bgEl.nextSibling);
        else document.body.insertBefore(cv, document.body.firstChild);
      }
      const ctx = cv.getContext('2d');
      let W = 0, H = 0;
      const resize = () => {
        W = cv.width = window.innerWidth;
        H = cv.height = window.innerHeight;
      };
      resize();
      window.removeEventListener('resize', cv.__rs || (() => { }));
      cv.__rs = resize;
      window.addEventListener('resize', resize);

      const isLightBg = document.body.classList.contains('stu-light-mode');
      const modePalettes = isLightBg ? {
        snow: ['#0284c7', '#0ea5e9', '#38bdf8', '#6366f1'],
        rain: ['#2563eb', '#0284c7', '#0ea5e9', '#3b82f6'],
        fire: ['#ea580c', '#dc2626', '#d97706', '#f97316'],
        leaf: ['#15803d', '#16a34a', '#d97706', '#65a30d', '#ea580c']
      } : {
        snow: ['#ffffff', '#e0f2fe', '#bae6fd', '#f8fafc'],
        rain: ['#38bdf8', '#7dd3fc', '#bae6fd', '#60a5fa'],
        fire: ['#f97316', '#ef4444', '#facc15', '#fb923c'],
        leaf: ['#22c55e', '#4ade80', '#eab308', '#84cc16', '#f59e0b']
      };
      const cols = modePalettes[mode] || modePalettes.snow;
      const count = mode === 'rain' ? 75 : 44;
      const spawnX = (idx) => {
        if (idx % 3 === 0) return Math.min(W - 14, 16 + Math.random() * 70); // Left photo logo zone
        if (idx % 3 === 1) return Math.max(14, W - 86 + Math.random() * 70); // Right BBCC logo zone
        return Math.random() * W;
      };
      const parts = Array.from({ length: count }, (_, idx) => ({
        idx,
        x: spawnX(idx),
        y: Math.random() * H,
        r: mode === 'rain' ? (12 + Math.random() * 14) : (mode === 'snow' ? (3.5 + Math.random() * 5.5) : (4 + Math.random() * 5.5)),
        vx: mode === 'rain' ? -1.4 : (Math.random() - 0.5) * 0.9,
        vy: mode === 'rain' ? (9.5 + Math.random() * 6) : (mode === 'fire' ? (1.8 + Math.random() * 2.2) : (1.1 + Math.random() * 1.6)),
        c: cols[Math.floor(Math.random() * cols.length)],
        ph: Math.random() * Math.PI * 2
      }));

      let promoX = W;
      const promoText = `${th.label}  •  BBCC SKILL HUB  •  Bal Bharti Coaching Centre  •  Smart E-Library & Live Classes  •  `;

      const pileCols = 48;
      const snowPile = new Array(pileCols).fill(4);
      if (__themeFxRaf) cancelAnimationFrame(__themeFxRaf);
      const tick = () => {
        __themeFxRaf = requestAnimationFrame(tick);
        if (document.hidden) return;
        ctx.clearRect(0, 0, W, H);

        if (mode === 'snow') {
          const colW = W / pileCols;
          ctx.save();
          ctx.beginPath();
          ctx.moveTo(0, H);
          for (let i = 0; i < pileCols; i++) {
            const cx = i * colW + colW * 0.5;
            const cy = H - snowPile[i];
            ctx.lineTo(cx, cy);
          }
          ctx.lineTo(W, H - snowPile[pileCols - 1]);
          ctx.lineTo(W, H);
          ctx.closePath();
          const sg = ctx.createLinearGradient(0, H - 38, 0, H);
          sg.addColorStop(0, 'rgba(255,255,255,0.88)');
          sg.addColorStop(1, 'rgba(186,230,253,0.95)');
          ctx.fillStyle = sg;
          ctx.shadowColor = '#ffffff';
          ctx.shadowBlur = 10;
          ctx.fill();
          ctx.restore();
        }

        for (const p of parts) {
          p.ph += 0.04;
          p.x += p.vx + (mode === 'rain' ? 0 : Math.sin(p.ph) * 0.55);
          p.y += p.vy; // Always fall downward from top logo bar
          if (mode === 'snow') {
            const ci = Math.max(0, Math.min(pileCols - 1, Math.floor((p.x / Math.max(1, W)) * pileCols)));
            if (p.y >= H - snowPile[ci]) {
              snowPile[ci] = Math.min(34, snowPile[ci] + 0.55);
              if (ci > 0) snowPile[ci - 1] = Math.min(34, snowPile[ci - 1] + 0.2);
              if (ci < pileCols - 1) snowPile[ci + 1] = Math.min(34, snowPile[ci + 1] + 0.2);
              p.y = -12 - Math.random() * 18;
              p.x = spawnX(p.idx);
            }
          } else if (p.y > H + 30) { p.y = -12 - Math.random() * 18; p.x = spawnX(p.idx); }
          if (p.x > W + 30) p.x = -20;
          if (p.x < -30) p.x = W + 20;

          ctx.save();
          if (mode === 'rain') {
            ctx.strokeStyle = p.c;
            ctx.lineWidth = 1.7;
            ctx.beginPath();
            ctx.moveTo(p.x, p.y);
            ctx.lineTo(p.x - 3.5, p.y + p.r);
            ctx.stroke();
          } else if (mode === 'snow') {
            const g = ctx.createRadialGradient(p.x - p.r * 0.28, p.y - p.r * 0.28, p.r * 0.1, p.x, p.y, p.r);
            g.addColorStop(0, '#ffffff');
            g.addColorStop(0.7, '#e0f2fe');
            g.addColorStop(1, 'rgba(186,230,253,0.15)');
            ctx.fillStyle = g;
            ctx.shadowColor = '#ffffff';
            ctx.shadowBlur = 10;
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
            ctx.fill();
          } else if (mode === 'fire') {
            ctx.translate(p.x, p.y);
            ctx.fillStyle = p.c;
            ctx.shadowColor = '#f97316';
            ctx.shadowBlur = 14;
            ctx.beginPath();
            ctx.moveTo(0, -p.r * 1.45);
            ctx.quadraticCurveTo(p.r * 0.95, 0, 0, p.r);
            ctx.quadraticCurveTo(-p.r * 0.95, 0, 0, -p.r * 1.45);
            ctx.closePath();
            ctx.fill();
          } else {
            ctx.translate(p.x, p.y);
            ctx.rotate(Math.sin(p.ph) * 0.9);
            ctx.fillStyle = p.c;
            ctx.shadowColor = p.c;
            ctx.shadowBlur = 5;
            ctx.beginPath();
            ctx.ellipse(0, 0, p.r * 1.25, p.r * 0.62, 0, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();
        }

        ctx.save();
        ctx.font = `800 ${Math.max(18, Math.min(34, Math.round(W * 0.045)))}px system-ui, sans-serif`;
        ctx.fillStyle = cols[0];
        const tw = ctx.measureText(promoText).width;
        promoX -= 0.7;
        if (promoX < -tw) promoX = 0;
        const yPos = H * 0.52;
        ctx.fillText(promoText, promoX, yPos);
        ctx.fillText(promoText, promoX + tw, yPos);
        ctx.restore();
      };
      tick();
    } catch { }
  }
  function applyAutoSeasonalTheme() {
    try {
      const th = pickAutoTheme();
      document.documentElement.setAttribute('data-theme', th.id);
      let pillClosed = false;
      try { pillClosed = sessionStorage.getItem('bbcc_theme_pill_closed') === '1'; } catch { }
      if (!pillClosed) {
        let badge = document.getElementById('bbccThemePill');
        if (!badge) {
          badge = document.createElement('div');
          badge.id = 'bbccThemePill';
          badge.className = 'theme-auto-pill';
          document.body.appendChild(badge);
        }
        badge.innerHTML = `<span>${esc(th.label)}</span><button type="button" class="theme-pill-x" id="bbccThemePillClose" aria-label="Close">✕</button>`;
        badge.title = 'ऑटो फेस्टिवल थीम';
        const clsBtn = document.getElementById('bbccThemePillClose');
        if (clsBtn) {
          clsBtn.onclick = () => {
            try { sessionStorage.setItem('bbcc_theme_pill_closed', '1'); } catch { }
            badge.remove();
          };
        }
      }
      startLiveThemeCanvas(th);
    } catch { }
  }
})();
