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
let sliderTimer = null;

function isAppMode() {
  if (window.__isBbccAppMode) return true;
  try {
    const q = new URLSearchParams(location.search);
    if (q.get('source') === 'pwa' || q.get('app') === '1' || location.pathname === '/app') return true;
    if (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) return true;
    if (window.navigator.standalone === true) return true;
  } catch (e) {}
  return false;
}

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
  clearTimeout(tt); tt = setTimeout(() => (t.className = ''), 3000);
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
    const b = $('button[type=submit], .btn:not([type=button])', f) || $('.btn', f);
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
  const t0 = performance.now(), dur = 800;
  (function f(t) { const k = Math.min(1, (t - t0) / dur); el.textContent = Math.round(to * (1 - Math.pow(1 - k, 3))); if (k < 1) requestAnimationFrame(f); })(t0);
}
const fld = (n, l, v = '', t = 'text', ex = '') => `<label>${l}</label><input name="${n}" type="${t}" value="${esc(v)}" ${ex}>`;
function stuFields(s = {}, o = {}) {
  const reqExtra = o.reqAll ? 'required' : '';
  return fld('name', 'पूरा नाम *', s.name, 'text', 'required maxlength="80"') +
    fld('fatherName', 'पिता का नाम' + (o.reqAll ? ' *' : ''), s.fatherName, 'text', `${reqExtra} maxlength="80"`) +
    fld('phone', 'मोबाइल नंबर *', s.phone, 'tel', 'required inputmode="numeric" maxlength="10" pattern="\\d{10}"') +
    (o.noEmail ? '' : fld('email', o.lockEmail ? 'Verified Email (लॉक्ड)' : 'Email (वैकल्पिक)', s.email, 'email', o.lockEmail ? 'readonly' : '')) +
    fld('course', 'Course / Class' + (o.reqAll ? ' *' : ''), s.course, 'text', `${reqExtra} maxlength="80" placeholder="जैसे Class 10th, 12th Science, ADCA"`) +
    `<label>पूरा पता${o.reqAll ? ' *' : ''}</label><textarea name="address" rows="2" maxlength="250" ${reqExtra} placeholder="गांव / मोहल्ला, शहर, पिनकोड">${esc(s.address)}</textarea>` +
    (o.pw ? fld('password', o.pw === 'opt' ? 'नया पासवर्ड (सिर्फ बदलना हो तो)' : (o.pw === 'otpOpt' ? 'नया पासवर्ड (वैकल्पिक, कम से कम 6 अक्षर)' : 'पासवर्ड * (कम से कम 6 अक्षर)'), '', 'password', (o.pw === 'opt' || o.pw === 'otpOpt') ? 'minlength="6"' : 'required minlength="6"') : '') +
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
  location.hash = '';
  if (isAppMode()) home(true);
  else websiteHome();
  if (expired) toast('Session खत्म हो गया, फिर से login करें', 'err');
}
function handleAuthResponse(res, currentSheet) {
  if (res && res.needsRegistration && res.regToken) {
    if (currentSheet) currentSheet.remove();
    verifiedRegSheet(res);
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

// Completed Google / OTP Email Verification -> Mandatory Full Student Registration Form
function verifiedRegSheet(res) {
  const gUser = res.googleUser || {};
  const label = res.authType === 'otp' ? 'Email OTP Verified' : 'Google One-Tap Verified';
  const ov = sheet(`<h3>🎓 छात्र रजिस्ट्रेशन पूरा करें</h3>
    <div class="verified-pill"><span>✅ ${label}: <b>${esc(gUser.email)}</b></span><span>🔒 Locked</span></div>
    <p class="mut">आपका अकाउंट अभी रजिस्टर नहीं है। कृपया आगे बढ़ने के लिए सभी जानकारी भरें:</p>
    <form>${stuFields({ name: gUser.name || '', email: gUser.email || '' }, { lockEmail: true, reqAll: true, pw: 'otpOpt' })}
    <button type="submit" class="btn block">✅ रजिस्ट्रेशन पूरा करें</button></form>`);
  onForm(ov, async (d) => {
    const out = await api('/register/verified', { method: 'POST', body: Object.assign({ regToken: res.regToken }, d) });
    loggedIn(out);
  });
}

function loginSheet() {
  loadGsi();
  const ov = sheet(`<h3>🔐 Portal Login</h3><p class="mut">Google One-Tap, Email OTP या ID/पासवर्ड से लॉगिन करें</p>
    ${S.cfg.googleClientId ? '<div id="gbtn"></div><div class="divider">या</div>' : ''}
    <div class="auth-tabs">
      <button type="button" class="on" id="tabPwBtn">🔑 ID / पासवर्ड</button>
      <button type="button" id="tabOtpBtn">📧 Email OTP</button>
    </div>
    <div id="pwLoginPane">
      <form id="pwLoginForm">
        <label>Mobile / Email / Username</label><input name="id" required autocomplete="username" placeholder="मोबाइल, Email या Username">
        <label>पासवर्ड</label><input name="password" type="password" required autocomplete="current-password" placeholder="अपना पासवर्ड डालें">
        <button type="submit" class="btn block">Login करें</button>
      </form>
    </div>
    <div id="otpLoginPane" style="display:none">
      <div id="otpStep1">
        <label>आपका Gmail / Email *</label>
        <input id="otpEmailInp" type="email" placeholder="example@gmail.com">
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
    <p class="mut" style="text-align:center;margin-bottom:0;margin-top:12px">नए छात्र हैं? <a href="#" data-reg>Student Registration करें</a></p>`);

  const pwF = $('#pwLoginForm', ov);
  pwF.addEventListener('submit', async (e) => {
    e.preventDefault();
    const b = $('button[type=submit]', pwF); if (b) b.disabled = true;
    try {
      const d = Object.fromEntries(new FormData(pwF));
      handleAuthResponse(await api('/login', { method: 'POST', body: { id: d.id, password: d.password } }), ov);
    } catch (er) { toast(er.message, 'err'); }
    finally { if (b) b.disabled = false; }
  });

  const tPw = $('#tabPwBtn', ov), tOtp = $('#tabOtpBtn', ov), pPw = $('#pwLoginPane', ov), pOtp = $('#otpLoginPane', ov);
  tPw.onclick = () => { tPw.classList.add('on'); tOtp.classList.remove('on'); pPw.style.display = 'block'; pOtp.style.display = 'none'; };
  tOtp.onclick = () => { tOtp.classList.add('on'); tPw.classList.remove('on'); pOtp.style.display = 'block'; pPw.style.display = 'none'; };

  let activeOtpEmail = '';
  $('#btnSendOtp', ov).onclick = async () => {
    const email = ($('#otpEmailInp', ov).value || '').trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(email)) return toast('सही Email पता लिखें', 'err');
    const b = $('#btnSendOtp', ov); b.disabled = true; b.textContent = 'भेजा जा रहा है...';
    try {
      const r = await api('/otp/send', { method: 'POST', body: { email } });
      activeOtpEmail = email;
      $('#otpStep1', ov).style.display = 'none';
      $('#otpStep2', ov).style.display = 'block';
      $('#otpSentBadge', ov).textContent = '📩 OTP भेजा गया: ' + email;
      toast(r.message || 'OTP भेज दिया गया ✅', 'ok');
    } catch (er) { toast(er.message, 'err'); }
    finally { b.disabled = false; b.textContent = '📩 Email पर OTP भेजें'; }
  };
  $('#btnOtpBack', ov).onclick = () => { $('#otpStep2', ov).style.display = 'none'; $('#otpStep1', ov).style.display = 'block'; };
  $('#btnVerifyOtp', ov).onclick = async () => {
    const otp = ($('#otpCodeInp', ov).value || '').trim();
    if (!/^\d{4,8}$/.test(otp)) return toast('सही OTP कोड डालें', 'err');
    const b = $('#btnVerifyOtp', ov); b.disabled = true; b.textContent = 'जाँच हो रही है...';
    try {
      const r = await api('/otp/verify', { method: 'POST', body: { email: activeOtpEmail, otp } });
      handleAuthResponse(r, ov);
    } catch (er) { toast(er.message, 'err'); }
    finally { b.disabled = false; b.textContent = '✅ OTP वेरीफाई करें'; }
  };

  $('[data-reg]', ov).onclick = (e) => { e.preventDefault(); ov.remove(); registerSheet(); };
  setTimeout(drawGbtn, 50);
}
function registerSheet() {
  const ov = sheet(`<h3>🎓 Student Registration</h3><p class="mut">अपनी जानकारी भरें, आपका Roll No. अपने-आप बन जाएगा।</p><form>${stuFields({}, { pw: 'req', reqAll: true })}<button type="submit" class="btn block">Register करें</button></form>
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
function installGuideSheet() {
  sheet(`<h3>📲 BBCC Hub Android App इंस्टॉल करें</h3>
    <p class="mut">इंस्टॉल करने के बाद होम स्क्रीन से खोलने पर ऐप सीधे Full-Screen Login और Dashboard के साथ खुलेगा।</p>
    <div class="card" style="--i:0">
      <b>Android Chrome में:</b>
      <p class="mut" style="margin:6px 0 0;line-height:1.6">1. ब्राउज़र के ऊपर दाईं ओर <b>⋮ (3 डॉट्स)</b> दबाएं<br>2. <b>Install app</b> या <b>Add to Home screen</b> चुनें<br>3. <b>Install</b> पर टैप करें</p>
    </div>
    <div class="card" style="--i:1">
      <b>iPhone Safari में:</b>
      <p class="mut" style="margin:6px 0 0;line-height:1.6">नीचे <b>Share (⬆️)</b> दबाकर <b>Add to Home Screen</b> चुनें</p>
    </div>`);
}
async function handleInstallClick() {
  if (window.__bbccInstall && window.__bbccInstall.isReady()) {
    const ok = await window.__bbccInstall.promptInstall();
    if (ok) toast('BBCC Hub App इंस्टॉल हो रहा है 🎉', 'ok');
    return;
  }
  installGuideSheet();
}

// ------------------------------------------------------------ website index page (public visitors only — zero private docs)
function websiteHome() {
  document.body.classList.add('site-mode');
  clearInterval(sliderTimer);
  const st = S.cfg.stats || { students: 0, teachers: 0, library: 0 };
  const loggedInName = S.user ? esc(S.user.name.split(' ')[0]) : '';
  const smsNum = esc(S.cfg.directorPhone || '9971095964');

  app.innerHTML = `
    <div class="site-notice">📢 Admissions Open 2026-27 • Bal Bharti Coaching Center (PTCC+BBCC), Chakdah Chowk, Madhubani • Direct Helpline: <a href="tel:${smsNum}" style="color:#fff">${smsNum}</a></div>
    <header class="site-nav">
      <a href="/" class="site-nav-brand">
        <img src="/logo.png" alt="BBCC Logo" onerror="this.src='/icons/icon-192.png'">
        <div><b>BBCC SKILL HUB</b><small>Bal Bharti Coaching Center</small></div>
      </a>
      <nav class="site-links">
        <a href="#promotions">Promotions</a>
        <a href="#courses">Courses</a>
        <a href="#director">Director</a>
        <a href="#enquiry">Enquiry (SMS)</a>
      </nav>
      <div class="site-actions">
        <button class="btn ghost site-btn-sm" id="wInstallTop">📲 App Install</button>
        ${S.user
          ? `<button class="btn site-btn-sm" id="wDash">📊 Dashboard (${loggedInName})</button><button class="btn red site-btn-sm" id="wLogout">Logout</button>`
          : `<button class="btn ghost site-btn-sm" id="wRegTop">🎓 Register</button><button class="btn site-btn-sm" id="wLoginTop">🔐 Login</button>`}
      </div>
    </header>

    <main class="site-wrap">
      <!-- 1. DIRECTOR & COACHING PROMOTIONAL SLIDER -->
      <section class="promo-slider" id="promotions">
        <button class="slider-arrow prev" id="slidePrev" aria-label="Previous slide">‹</button>
        <button class="slider-arrow next" id="slideNext" aria-label="Next slide">›</button>
        <div class="promo-track" id="promoTrack">
          <!-- Slide 1: Director Photo + Coaching Prachar -->
          <div class="promo-slide">
            <div>
              <span class="slide-badge">🏛️ PTCC + BBCC • Chakdah Chowk, Madhubani</span>
              <h1>Bal Bharti Coaching Center — बेहतर शिक्षा, उज्ज्वल भविष्य</h1>
              <p class="lead">CBSE &amp; BSEB (Class 1st से 12th), 10th/12th Board क्रैश कोर्स महासंग्राम बैच, साप्ताहिक टेस्ट सीरीज़, और डिजिटल नोट्स के लिए मधुबनी का विश्वसनीय संस्थान।</p>
              <div class="site-cta-row">
                <button class="btn" id="wHeroReg">🎓 नया Student Admission</button>
                <a class="btn ghost" href="#enquiry">📩 Direct Enquiry (${smsNum})</a>
              </div>
            </div>
            <div class="slide-dir-wrap">
              <img class="slide-dir-img" src="/santosh_sir.jpeg" alt="Director Santosh Kumar" onerror="this.src='/icons/icon-192.png'">
              <h3 style="margin:12px 0 2px;color:var(--gold)">श्री संतोष कुमार (Santosh Sir)</h3>
              <span class="mut">Director &amp; Founder • BBCC Skill Hub</span>
              <span class="tag" style="margin-top:6px;color:#fde68a;border-color:rgba(245,197,66,.4)">📞 Helpline: ${smsNum}</span>
            </div>
          </div>

          <!-- Slide 2: Coaching Offer / Board Batch Promotion -->
          <div class="promo-slide">
            <div>
              <span class="slide-badge">🔥 नामांकन प्रारंभ • 2026-27</span>
              <h2>10th &amp; 12th Board Special + Crash Course Batch</h2>
              <p class="lead">सभी विषयों के अनुभवी शिक्षकों द्वारा कॉन्सेप्ट क्लियरेंस, 3000+ ऑब्जेक्टिव व सब्जेक्टिव प्रश्न बैंक, और कमजोर छात्रों के लिए विशेष एक्स्ट्रा क्लास की व्यवस्था।</p>
              <div class="site-cta-row">
                <a class="btn" href="#enquiry">📞 सीट बुक करें (${smsNum})</a>
                <button class="btn ghost" id="wSlideLogin">🔐 Student Portal Login</button>
              </div>
            </div>
            <div class="slide-dir-wrap">
              <img class="slide-banner-img" src="/data/banners/bbcc_special_offer_banner.svg" alt="BBCC Coaching Offer" onerror="this.src='/santosh_sir.jpeg'">
            </div>
          </div>

          <!-- Slide 3: Campus Storefront & Digital Learning -->
          <div class="promo-slide">
            <div>
              <span class="slide-badge">📚 Smart Classroom &amp; Digital E-Library</span>
              <h2>आधुनिक पढ़ाई के साथ कंप्यूटर व स्किल ट्रेनिंग (ADCA / DCA)</h2>
              <p class="lead">बोर्ड परीक्षा की तैयारी के साथ-साथ प्रैक्टिकल कंप्यूटर लैब, प्रिंटेड स्टडी मटेरियल, E-Library नोट्स और मोबाइल ऐप सपोर्ट — सब एक ही छत के नीचे।</p>
              <div class="site-cta-row">
                <button class="btn" id="wSlideInstall">📲 BBCC मोबाइल ऐप इंस्टॉल करें</button>
              </div>
            </div>
            <div class="slide-dir-wrap">
              <img class="slide-banner-img" src="/data/banners/ar_storefront_master.jpg" alt="BBCC Campus Banner" onerror="this.src='/santosh_sir.jpeg'">
            </div>
          </div>
        </div>
        <div class="slider-dots" id="sliderDots">
          <button class="on" data-idx="0" aria-label="Slide 1"></button>
          <button data-idx="1" aria-label="Slide 2"></button>
          <button data-idx="2" aria-label="Slide 3"></button>
        </div>
      </section>

      <!-- Live Public Campus Numbers -->
      <div class="site-stats">
        <div class="site-stat-box"><b>${st.students}</b><span>🎓 Registered Students</span></div>
        <div class="site-stat-box"><b>${st.teachers}</b><span>👨‍🏫 Expert Faculty</span></div>
        <div class="site-stat-box"><b>${st.library}</b><span>📚 E-Library Materials</span></div>
        <div class="site-stat-box"><b>${smsNum}</b><span>📞 Admission Helpline</span></div>
      </div>

      <!-- 2. COURSES & PROGRAMS -->
      <section class="site-sec" id="courses">
        <div class="site-sec-head">
          <h2>📘 हमारे प्रमुख बैच एवं कोर्सेस (Courses &amp; Facilities)</h2>
          <p>स्कूल, बोर्ड परीक्षा और कंप्यूटर कौशल के लिए विशेष ऑफ़लाइन और डिजिटल बैच</p>
        </div>
        <div class="course-grid">
          <div class="course-card">
            <h3>📚 BSEB &amp; CBSE Foundation (Class 1st to 10th)</h3>
            <p>गणित, विज्ञान, सामाजिक विज्ञान, हिंदी व अंग्रेजी की मजबूत नींव। हर सप्ताह टेस्ट और कमजोर छात्रों पर विशेष ध्यान।</p>
          </div>
          <div class="course-card">
            <h3>🔬 11th &amp; 12th Board Special (Science, Arts &amp; Commerce)</h3>
            <p>भौतिकी, रसायन, जीवविज्ञान, गणित और वाणिज्य की संपूर्ण तैयारी, बोर्ड मॉडल पेपर व प्रश्न बैंक हल सहित।</p>
          </div>
          <div class="course-card">
            <h3>🚀 क्रैश कोर्स महासंग्राम बैच</h3>
            <p>बोर्ड परीक्षा में कम समय में अधिकतम अंक प्राप्त करने के लिए तेज़ रिवीजन, 3000+ महत्वपूर्ण प्रश्न और हैंडरिटन नोट्स।</p>
          </div>
          <div class="course-card">
            <h3>💻 कंप्यूटर कोर्स (DCA / ADCA) व Digital E-Library</h3>
            <p>ऑफिशियल E-Library में PDF नोट्स व ऑनलाइन सामग्री की सुविधा तथा प्रैक्टिकल कंप्यूटर प्रशिक्षण।</p>
          </div>
        </div>
      </section>

      <!-- 3. DIRECTOR MESSAGE -->
      <section class="site-sec" id="director">
        <div class="director-box">
          <div>
            <img src="/santosh_sir.jpeg" alt="Santosh Kumar" onerror="this.src='/icons/icon-192.png'">
          </div>
          <div>
            <span class="slide-badge">🏛️ Founder &amp; Director Desk</span>
            <h2 style="margin:0 0 4px;color:var(--gold)">श्री संतोष कुमार (Santosh Sir)</h2>
            <p class="mut" style="margin:0 0 12px">Founder &amp; Managing Director • Bal Bharti Coaching Center (PTCC+BBCC), Chakdah Chowk, Madhubani</p>
            <p style="margin:0 0 14px;line-height:1.65;color:#e2e8f0">“हमारा लक्ष्य हर गांव और शहर के विद्यार्थी तक गुणवत्तापूर्ण शिक्षा, सही मार्गदर्शन और आधुनिक डिजिटल अध्ययन सामग्री पहुंचाना है। मेहनत और अनुशासन से ही विद्यार्थी सफलता के शिखर पर पहुँचते हैं।”</p>
            <div style="display:flex;gap:10px;flex-wrap:wrap">
              <span class="tag">📍 Chakdah Chowk, DNY College Road, Madhubani</span>
              <span class="tag">📞 ${smsNum}</span>
            </div>
          </div>
        </div>
      </section>

      <!-- 4. DIRECT ENQUIRY FORM -> DIRECT SMS TO 9971095964 -->
      <section class="site-sec" id="enquiry">
        <div class="enquiry-box">
          <div class="site-sec-head" style="margin-bottom:14px">
            <h2 style="color:var(--blue)">📩 Admission Enquiry Form (Direct SMS: ${smsNum})</h2>
            <p>बैच, फीस या एडमिशन से जुड़ा कोई भी सवाल पूछें — आपकी जानकारी सीधे <b>${smsNum}</b> पर SMS हो जाएगी।</p>
          </div>
          <form id="publicEnquiryForm">
            <div class="enquiry-grid">
              <div>
                <label>छात्र / अभिभावक का नाम *</label>
                <input name="name" required maxlength="80" placeholder="अपना पूरा नाम लिखें">
              </div>
              <div>
                <label>मोबाइल नंबर (10 अंकों का) *</label>
                <input name="phone" type="tel" required inputmode="numeric" maxlength="10" pattern="\\d{10}" placeholder="10-digit mobile number">
              </div>
            </div>
            <label>Class / Course चुनें *</label>
            <select name="studentClass" required>
              <option value="Class 10th (Matric Board)">Class 10th (Matric Board)</option>
              <option value="Class 12th (Intermediate)">Class 12th (Science / Arts / Commerce)</option>
              <option value="Crash Course Batch">क्रैश कोर्स महासंग्राम बैच</option>
              <option value="Class 1st to 9th Foundation">Class 1st to 9th Foundation (CBSE / BSEB)</option>
              <option value="Computer Course (DCA / ADCA)">Computer Course (DCA / ADCA)</option>
              <option value="General Admission Enquiry">अन्य / सामान्य जानकारी</option>
            </select>
            <label>आपका संदेश / सवाल (वैकल्पिक)</label>
            <textarea name="message" rows="2" maxlength="350" placeholder="बैच का समय, फीस या एडमिशन की जानकारी पूछें..."></textarea>
            <button type="submit" class="btn block" id="btnEnqSubmit">📩 Enquiry भेजें (Direct SMS to ${smsNum})</button>
          </form>
          <div id="enqResultBox" style="display:none;margin-top:14px;padding:14px;border-radius:14px;background:rgba(52,211,153,.12);border:1px solid rgba(52,211,153,.4)"></div>
        </div>
      </section>

      <footer class="site-foot">
        <span>© ${new Date().getFullYear()} BBCC SKILL HUB — Bal Bharti Coaching Center, Chakdah Chowk, Madhubani (Bihar)</span>
        <div style="display:flex;gap:14px;flex-wrap:wrap">
          <a href="tel:${smsNum}">📞 ${smsNum}</a>
          <a href="#" id="wFootLogin">Student Login</a>
          <a href="#" id="wFootReg">Admission Form</a>
        </div>
      </footer>
    </main>
  `;

  // Slider Logic
  let curSlide = 0;
  const totalSlides = 3;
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
  sliderTimer = setInterval(() => goSlide(curSlide + 1), 4500);

  // Header & Slider Actions
  $('#wInstallTop').onclick = handleInstallClick;
  if ($('#wSlideInstall')) $('#wSlideInstall').onclick = handleInstallClick;
  if ($('#wDash')) $('#wDash').onclick = () => { location.hash = '#/dash'; shell(); go(); };
  if ($('#wLogout')) $('#wLogout').onclick = () => logout();
  if ($('#wLoginTop')) $('#wLoginTop').onclick = loginSheet;
  if ($('#wSlideLogin')) $('#wSlideLogin').onclick = loginSheet;
  if ($('#wRegTop')) $('#wRegTop').onclick = registerSheet;
  if ($('#wHeroReg')) $('#wHeroReg').onclick = registerSheet;
  $('#wFootLogin').onclick = (e) => { e.preventDefault(); S.user ? (location.hash = '#/dash', shell(), go()) : loginSheet(); };
  $('#wFootReg').onclick = (e) => { e.preventDefault(); registerSheet(); };

  // Public Enquiry Submit -> DB + Direct SMS to 9971095964
  const enqForm = $('#publicEnquiryForm');
  enqForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('#btnEnqSubmit');
    const box = $('#enqResultBox');
    btn.disabled = true; btn.textContent = 'भेजा जा रहा है...';
    try {
      const payload = Object.fromEntries(new FormData(enqForm));
      const res = await api('/enquiry', { method: 'POST', body: payload });
      enqForm.reset();
      box.style.display = 'block';
      box.innerHTML = `
        <div style="font-weight:700;color:#6ee7b7;margin-bottom:8px">✅ ${esc(res.message)}</div>
        <div style="display:flex;gap:10px;flex-wrap:wrap">
          <a href="${esc(res.smsUrl)}" class="btn green" style="padding:10px 14px;font-size:.86rem">📱 9971095964 पर SMS खोलें</a>
          <a href="${esc(res.whatsappUrl)}" target="_blank" rel="noopener" class="btn ghost" style="padding:10px 14px;font-size:.86rem">💬 WhatsApp पर भेजें</a>
        </div>`;
      toast('Enquiry सेव हो गई! 9971095964 पर SMS तैयार है ✅', 'ok');
      if (!res.serverSmsSent && /Mobi|Android|iPhone/i.test(navigator.userAgent)) {
        setTimeout(() => { window.location.href = res.smsUrl; }, 450);
      }
    } catch (er) {
      toast(er.message, 'err');
    } finally {
      btn.disabled = false;
      btn.textContent = `📩 Enquiry भेजें (Direct SMS to ${smsNum})`;
    }
  });

  loadGsi();
}

// ------------------------------------------------------------ app logged-out home (installed PWA)
function home(forceLoginSheet = false) {
  clearInterval(sliderTimer);
  document.body.classList.remove('site-mode');
  app.innerHTML = `<div class="hero"><img src="/icons/icon-192.png" alt="BBCC">
    <h1>BBCC SKILL HUB</h1><p>Bal Bharti Coaching Center App</p><p class="mut">Admission • E-Library • Student Portal</p>
    <div class="acts"><button class="btn" id="bLogin">🔐 Login करें (Google / OTP / Password)</button><button class="btn ghost" id="bReg">🎓 नया Student Registration</button>
    ${S.cfg.needSetup ? '<button class="btn ghost" id="bSetup">🛡️ पहला Admin बनाएं</button>' : ''}</div>
    <div class="chips"><span>📚 E-Library</span><span>🎓 Roll No. Portal</span><span>📱 Mobile App</span></div></div>`;
  $('#bLogin').onclick = loginSheet; $('#bReg').onclick = registerSheet;
  if ($('#bSetup')) $('#bSetup').onclick = setupSheet;
  if (S.cfg.needSetup) setTimeout(setupSheet, 350);
  else if (forceLoginSheet || isAppMode()) setTimeout(loginSheet, 250);
  loadGsi();
}

// ------------------------------------------------------------ logged-in shell & router
function shell() {
  clearInterval(sliderTimer);
  document.body.classList.remove('site-mode');
  const r = S.user.role;
  const webBack = isAppMode() ? '' : '<button class="pill-btn" id="backSiteBtn" title="Website Index">🌐 Site</button>';
  app.innerHTML = `<header class="top"><div class="brand"><img src="/icons/icon-192.png" alt=""><b>BBCC Hub</b></div><div class="top-r">${webBack}<span class="pill r-${r}">${ROLE[r]}</span></div></header>
    <main id="view"></main>
    <nav class="tabs">${NAV[r].map((k) => { const t = T.find((x) => x[0] === k); return `<a href="#/${k}" data-k="${k}"><span>${t[1]}</span>${t[2]}</a>`; }).join('')}</nav>`;
  if ($('#backSiteBtn')) {
    $('#backSiteBtn').onclick = () => { location.hash = ''; websiteHome(); };
  }
}
function go() {
  if (!S.user) return;
  if (!isAppMode() && (!location.hash || location.hash === '#')) {
    websiteHome();
    return;
  }
  let k = location.hash.replace('#/', '') || 'dash';
  if (!NAV[S.user.role].includes(k)) k = 'dash';
  if (!$('#view')) shell();
  document.querySelectorAll('.tabs a').forEach((a) => a.classList.toggle('on', a.dataset.k === k));
  const v = $('#view'); v.scrollTop = 0;
  ({ dash: vDash, students: vStudents, library: vLibrary, staff: vStaff, profile: vProfile })[k](v);
}
window.addEventListener('hashchange', () => {
  if (S.user) go();
});
const skel = '<div class="skel"></div><div class="skel"></div><div class="skel"></div>';

// ------------------------------------------------------------ views
const stuRow = (s, i) => `<div class="row" data-s="${esc(s.id)}" style="--i:${i}"><div class="av">${init(s.name)}</div><div class="tx"><b>${esc(s.name)}</b><small>${esc(s.course || 'Course नहीं भरा')} • ${esc(s.phone || '-')}</small></div>${s.status === 'inactive' ? '<span class="tag off">बंद</span>' : `<span class="tag">${esc(s.roll)}</span>`}</div>`;
const libIcon = (it) => it.kind === 'link' ? '🔗' : it.mime === 'application/pdf' ? '📕' : /^image/.test(it.mime || '') ? '🖼️' : '📄';
const libRow = (it, i) => `<div class="row" data-l="${esc(it.id)}" style="--i:${i}"><div class="av" style="background:var(--card);color:inherit;font-size:1.4rem">${libIcon(it)}</div><div class="tx"><b>${esc(it.title)}</b><small>${esc(it.subject || 'General')} • ${esc(it.byName)} (${esc(ROLE[it.byRole] || '')}) • ${fmt(it.createdAt)}</small></div><span class="tag">खोलें</span></div>`;
const enqRow = (e, i) => `<div class="row" data-eq="${esc(e.id)}" style="--i:${i}"><div class="av" style="background:rgba(56,189,248,.18);color:var(--blue)">📩</div><div class="tx"><b>${esc(e.name)} • ${esc(e.phone)}</b><small>${esc(e.studentClass)} • ${esc(e.message)} • ${fmt(e.createdAt)}</small></div><span class="tag">SMS</span></div>`;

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
      const [st, sl, lib, eq] = await Promise.all([api('/stats'), api('/students'), api('/library'), api('/enquiries').catch(() => ({ enquiries: [] }))]);
      v.innerHTML = `<div class="page"><h2>Dashboard</h2>
        <div class="grid g4"><div class="stat" style="--i:1"><b data-n="${st.students}">0</b><small>🎓 Students</small></div><div class="stat" style="--i:2"><b data-n="${st.teachers}">0</b><small>👨‍🏫 Teachers</small></div>
        <div class="stat" style="--i:3"><b data-n="${st.developers}">0</b><small>💻 Developers</small></div><div class="stat" style="--i:4"><b data-n="${st.library}">0</b><small>📚 Library</small></div></div>
        <h3 style="margin-top:18px">📩 नई Enquiries (${eq.enquiries.length})</h3>${eq.enquiries.slice(0, 6).map(enqRow).join('') || '<div class="empty"><big>📩</big>अभी कोई नई Enquiry नहीं</div>'}
        <h3 style="margin-top:18px">नए Students</h3>${sl.students.slice(0, 5).map(stuRow).join('') || '<div class="empty"><big>🎓</big>अभी कोई Student नहीं</div>'}
        <h3 style="margin-top:18px">Library में नया</h3>${lib.items.slice(0, 4).map(libRow).join('') || '<div class="empty"><big>📚</big>अभी कुछ नहीं</div>'}</div>`;
      bindRows(v, sl.students, lib.items, eq.enquiries);
    }
    v.querySelectorAll('[data-n]').forEach((el) => countUp(el, +el.dataset.n));
  } catch (e) { v.innerHTML = `<div class="empty"><big>😕</big>${esc(e.message)}<br><br><button class="btn" onclick="location.reload()">दोबारा कोशिश</button></div>`; }
}
function bindRows(v, students, items, enquiries = []) {
  v.querySelectorAll('[data-s]').forEach((r) => (r.onclick = () => studentSheet(students.find((s) => s.id === r.dataset.s))));
  v.querySelectorAll('[data-l]').forEach((r) => (r.onclick = () => libSheet(items.find((i) => i.id === r.dataset.l))));
  v.querySelectorAll('[data-eq]').forEach((r) => (r.onclick = () => enqSheet(enquiries.find((e) => e.id === r.dataset.eq))));
}
function enqSheet(e) {
  if (!e) return;
  const adm = S.user.role === 'admin';
  const ov = sheet(`<h3>📩 Enquiry — ${esc(e.name)}</h3>${kv([['मोबाइल', e.phone], ['Course', e.studentClass], ['संदेश', e.message], ['तारीख', fmt(e.createdAt)]])}
    <div class="${adm ? 'two' : ''}"><a class="btn block" href="tel:${esc(e.phone)}">📞 कॉल करें</a>${adm ? '<button class="btn red" data-deq>🗑️ हटाएं</button>' : ''}</div>`);
  if (adm) $('[data-deq]', ov).onclick = async () => {
    try { await api('/enquiries/' + e.id, { method: 'DELETE' }); ov.close(); toast('Enquiry हटाई गई', 'ok'); go(); } catch (er) { toast(er.message, 'err'); }
  };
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
    const ov = sheet(`<h3>＋ नया Student जोड़ें</h3><form>${stuFields({}, { pw: 'req' })}<button type="submit" class="btn block">Save करें</button></form>`);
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
    const ev = sheet(`<h3>✏️ ${esc(s.name)} को Edit करें</h3><form>${stuFields(s, { pw: 'opt', status: true })}<button type="submit" class="btn block">Save करें</button></form>`);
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
      <button type="submit" class="btn block">Library में डालें</button></form>`);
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
      ${fld('name', 'नाम *', '', 'text', 'required')}${fld('username', 'Username * (अंग्रेज़ी में)', '', 'text', 'required pattern="[A-Za-z0-9_.]{3,40}" autocapitalize="none"')}${fld('password', 'पासवर्ड * (कम से कम 6)', '', 'password', 'required minlength="6"')}<button type="submit" class="btn block">Save करें</button></form>`);
    onForm(ov, async (d) => { await api('/staff', { method: 'POST', body: d }); ov.close(); toast('जुड़ गया ✅', 'ok'); window.__reloadStaff(); });
  };
  function staffSheet(s) {
    if (!s) return;
    const ov = sheet(`<h3>${esc(s.name)} <span class="pill r-${s.role}">${ROLE[s.role]}</span></h3><form>${fld('name', 'नाम', s.name)}
      ${fld('password', 'नया पासवर्ड (सिर्फ बदलना हो तो)', '', 'password', 'minlength="6"')}<label>Status</label><select name="status"><option value="active" ${s.status !== 'inactive' ? 'selected' : ''}>Active</option><option value="inactive" ${s.status === 'inactive' ? 'selected' : ''}>Inactive (बंद)</option></select>
      <div class="two"><button type="submit" class="btn">Save</button><button type="button" class="btn red" data-d>🗑️ हटाएं</button></div></form>`);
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
    const ov = sheet(`<h3>✏️ जानकारी बदलें</h3><form>${u.role === 'student' ? stuFields(u, { noEmail: true }) : fld('name', 'नाम', u.name, 'text', 'required')}<button type="submit" class="btn block">Save करें</button></form>`);
    onForm(ov, async (d) => { S.user = (await api('/me', { method: 'PUT', body: d })).user; ov.close(); toast('Save हो गया ✅', 'ok'); go(); });
  };
  $('#pp').onclick = () => {
    const ov = sheet(`<h3>🔑 पासवर्ड बदलें</h3><form>${fld('oldPassword', 'पुराना पासवर्ड', '', 'password')}${fld('newPassword', 'नया पासवर्ड (कम से कम 6)', '', 'password', 'required minlength="6"')}<button type="submit" class="btn block">बदलें</button></form>`);
    onForm(ov, async (d) => { await api('/me/password', { method: 'POST', body: d }); ov.close(); toast('पासवर्ड बदल गया ✅', 'ok'); });
  };
}

// ------------------------------------------------------------ boot
(async function boot() {
  const t0 = Date.now();
  const appMode = isAppMode();
  try { S.cfg = await api('/config'); } catch (e) { S.cfg = {}; }
  if (S.token) {
    try { S.user = (await api('/me')).user; }
    catch (e) { if (e.status === 401) { S.token = null; try { localStorage.removeItem('bbcc_t'); } catch (x) {} } else toast(e.message, 'err'); }
  }

  const wantsPortalRoute = /^#\/(dash|students|library|staff|profile)/.test(location.hash);

  if (appMode) {
    if (S.user) { shell(); go(); } else home(true);
    setTimeout(() => { const s = $('#splash'); if (s) { s.classList.add('out'); setTimeout(() => s.remove(), 600); } }, Math.max(0, 900 - (Date.now() - t0)));
  } else {
    const s = $('#splash'); if (s) s.remove();
    if (S.user && wantsPortalRoute) { shell(); go(); }
    else websiteHome();
  }
})();
})();
