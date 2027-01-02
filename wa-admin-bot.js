// Human-like WhatsApp Admin / Director / Staff Assistant (BHARTI)
// Full 1-8 Guided State Machine + History Stack (0=Back, N/P=Page, Y=Confirm) + Temporary Secret Code + Gemini Brain

const WA_STAFF_PERMS = [
  { key: 'student_list', num: '1', label: '🎓 Student & Due List देखें' },
  { key: 'block_student', num: '2', label: '🚫 Student Block / Unblock करें' },
  { key: 'class_off_on', num: '3', label: '🏫 Class ON / OFF करें (आज / कल)' },
  { key: 'enquiries_list', num: '4', label: '📩 Enquiries देखें / WhatsApp करें' },
  { key: 'fee_update', num: '5', label: '💰 Student Fee / Due Update करें' },
  { key: 'post_notice', num: '6', label: '📢 Portal पर Notice / High Alert डालें' },
  { key: 'group_schedule', num: '7', label: '📅 Group / Community Schedule करें' },
  { key: 'add_link', num: '8', label: '🔗 Student Useful Link जोड़ें' }
];

const CLASS_OPTIONS = [
  { key: '1-8', label: '1st–8th' },
  { key: '9', label: '9th' },
  { key: '10', label: '10th' },
  { key: '12', label: '12th Arts' },
  { key: 'BA', label: 'B.A.' },
  { key: 'ALL', label: 'All' }
];

const PORTAL_URL = 'https://balbharticoachingcenter.onrender.com/';
const waSessions = new Map(); // phone10 -> { phone, state, history, data, updatedAt }
const tempAdminSessions = new Map(); // phone10 -> { grantedAt, lastActiveAt, hasReplied }

setInterval(() => {
  const now = Date.now();
  for (const [ph, s] of tempAdminSessions.entries()) {
    const expiredNoReply = !s.hasReplied && (now - s.grantedAt) > 60 * 1000;
    const expiredIdle = s.hasReplied && (now - s.lastActiveAt) > 2 * 60 * 1000;
    if (expiredNoReply || expiredIdle) {
      tempAdminSessions.delete(ph);
      waSessions.delete(ph);
    }
  }
}, 15 * 1000).unref?.();

function cleanPhone10(v) {
  const d = String(v || '').replace(/\D/g, '');
  return d.length >= 10 ? d.slice(-10) : d;
}

function getAdminDirectorPhones(cfg = {}) {
  return [...new Set([
    cfg.adminNumber,
    cfg.directorNumber,
    ...(Array.isArray(cfg.staffList) ? cfg.staffList : [])
      .filter((x) => x && x.active !== false && (x.role === 'admin' || x.role === 'director'))
      .map((x) => x.phone)
  ].map(cleanPhone10).filter((p) => /^\d{10}$/.test(p)))];
}

function defaultPermsForRole(role) {
  const r = String(role || 'staff').toLowerCase();
  const out = {};
  for (const p of WA_STAFF_PERMS) {
    out[p.key] = r === 'admin' || r === 'director';
  }
  if (r === 'teacher' || r === 'staff') {
    out.student_list = true;
    out.enquiries_list = true;
  }
  return out;
}

function normalizeWaStaffConfig(raw = {}) {
  const adminNumber = cleanPhone10(raw.adminNumber || '');
  const directorNumber = cleanPhone10(raw.directorNumber || '');
  const guestAdminCode = String(raw.guestAdminCode || '').trim().slice(0, 32);
  const staffList = Array.isArray(raw.staffList) ? raw.staffList.map((s) => {
    const ph = cleanPhone10(s.phone);
    if (!/^\d{10}$/.test(ph)) return null;
    const role = ['admin', 'director', 'teacher', 'staff'].includes(String(s.role || '').toLowerCase())
      ? String(s.role).toLowerCase()
      : 'staff';
    const perms = Object.assign({}, defaultPermsForRole(role), s.permissions || {});
    return {
      id: String(s.id || ('ws_' + ph)),
      name: String(s.name || role.toUpperCase()).trim().slice(0, 60),
      phone: ph,
      role,
      active: s.active !== false,
      permissions: perms
    };
  }).filter(Boolean) : [];
  return { id: 'openwa_staff_access', adminNumber, directorNumber, guestAdminCode, staffList };
}

function resolveWaStaffMember(cfg, phone10) {
  const ph = cleanPhone10(phone10);
  if (!/^\d{10}$/.test(ph)) return null;
  if (cfg.adminNumber && cfg.adminNumber === ph) {
    return { name: 'Admin', phone: ph, role: 'admin', active: true, permissions: defaultPermsForRole('admin') };
  }
  if (cfg.directorNumber && cfg.directorNumber === ph) {
    return { name: 'Director', phone: ph, role: 'director', active: true, permissions: defaultPermsForRole('director') };
  }
  const found = (cfg.staffList || []).find((s) => s.phone === ph && s.active !== false);
  if (found) return found;

  // Check active temporary secret-code session (1m no-reply / 2m chat idle expiry)
  const temp = tempAdminSessions.get(ph);
  if (temp) {
    const now = Date.now();
    const expiredNoReply = !temp.hasReplied && (now - temp.grantedAt) > 60 * 1000;
    const expiredIdle = temp.hasReplied && (now - temp.lastActiveAt) > 2 * 60 * 1000;
    if (expiredNoReply || expiredIdle) {
      tempAdminSessions.delete(ph);
      waSessions.delete(ph);
      return null;
    }
    return { name: 'Admin (Temp)', phone: ph, role: 'admin', isTempCode: true, active: true, permissions: defaultPermsForRole('admin') };
  }
  return null;
}

function hasWaPerm(member, permKey) {
  if (!member) return false;
  if (member.role === 'admin') return true;
  return Boolean(member.permissions && member.permissions[permKey] === true);
}

function getOrCreateSession(ph) {
  let s = waSessions.get(ph);
  if (!s || (Date.now() - s.updatedAt) > 15 * 60 * 1000) {
    s = { phone: '91' + ph, state: 'MAIN_MENU', history: [], data: { classId: 'ALL', page: 1, pageSize: 5, draft: {} }, updatedAt: Date.now() };
    waSessions.set(ph, s);
  }
  s.updatedAt = Date.now();
  return s;
}

function pushState(sess, nextState, resetPage = false) {
  if (sess.state && sess.state !== nextState) {
    if (sess.history[sess.history.length - 1] !== sess.state) sess.history.push(sess.state);
    if (sess.history.length > 20) sess.history.shift();
  }
  sess.state = nextState;
  if (resetPage) sess.data.page = 1;
}

function matchesClassFilter(courseStr, classKey) {
  if (!classKey || classKey === 'ALL') return true;
  const c = String(courseStr || '').toLowerCase();
  if (classKey === '1-8') return /\b([1-8]|1st|2nd|3rd|4th|5th|6th|7th|8th|foundation|junior)\b/i.test(c);
  if (classKey === '9') return /\b9(th)?\b/i.test(c);
  if (classKey === '10') return /\b10(th)?\b/i.test(c);
  if (classKey === '12') return /\b12(th)?\b|arts|inter/i.test(c);
  if (classKey === 'BA') return /\bb\.?\s*a\.?\b|graduation/i.test(c);
  return true;
}

function classMenuText(title) {
  return `${title}\n\n1. 1st–8th\n2. 9th\n3. 10th\n4. 12th Arts\n5. B.A.\n6. All\n0 🔙 Back`;
}

function mainMenuText(member, intro = '') {
  const title = member.role === 'admin' || member.role === 'director' ? 'सर' : 'जी';
  const lines = WA_STAFF_PERMS.map((p) => `${p.num}. ${p.label}`).join('\n');
  const head = intro || `नमस्ते ${member.name || ''} ${title}! 😊 मैं *भारती* बोल रही हूँ।\nबताइए, अभी क्या काम करना है?`;
  return `${head}\n\n${lines}\n\nReply *1–8* karein.`;
}

function formatDateSlash(isoDate) {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}/.test(isoDate)) return isoDate || '-';
  const [y, m, d] = isoDate.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

function paginate(arr, page, pageSize = 5) {
  const totalPages = Math.max(1, Math.ceil(arr.length / pageSize));
  const cur = Math.min(Math.max(1, page || 1), totalPages);
  const start = (cur - 1) * pageSize;
  return { items: arr.slice(start, start + pageSize), page: cur, totalPages, start };
}

async function findStudentByQuery(db, q) {
  const query = String(q || '').trim().toLowerCase();
  if (!query) return null;
  const users = await db.all('users');
  const students = users.filter((u) => String(u.role || '').toLowerCase() === 'student');
  const qDigits = query.replace(/\D/g, '').slice(-10);
  if (qDigits.length === 10) {
    const byPh = students.find((s) => cleanPhone10(s.phone) === qDigits);
    if (byPh) return byPh;
  }
  const byRoll = students.find((s) => String(s.roll || '').toLowerCase() === query);
  if (byRoll) return byRoll;
  return students.find((s) => String(s.name || '').toLowerCase().includes(query) || String(s.roll || '').toLowerCase().includes(query)) || null;
}

const STAFF_GEMINI_TOOLS = [{
  functionDeclarations: [
    {
      name: 'get_student_due_list',
      description: 'Fetch students and their pending due fees (optionally filtered by class or student name/roll/phone)',
      parameters: {
        type: 'OBJECT',
        properties: {
          classFilter: { type: 'STRING', description: 'Optional: 1-8, 9, 10, 12, BA, or ALL' },
          onlyDue: { type: 'BOOLEAN', description: 'If true, only return students with due > 0' },
          query: { type: 'STRING', description: 'Optional student name, roll, or phone' }
        }
      }
    },
    {
      name: 'get_enquiries',
      description: 'Fetch recent admission enquiries from the portal',
      parameters: {
        type: 'OBJECT',
        properties: {
          onlyToday: { type: 'BOOLEAN', description: 'If true, only today enquiries' }
        }
      }
    },
    {
      name: 'update_student_fee',
      description: 'Update a student due fee amount (deposit, set exact due, or clear to 0)',
      parameters: {
        type: 'OBJECT',
        properties: {
          studentQuery: { type: 'STRING', description: 'Student name, roll, or 10-digit phone' },
          mode: { type: 'STRING', description: 'deposit | set | clear' },
          amount: { type: 'NUMBER', description: 'Amount in INR' }
        },
        required: ['studentQuery', 'mode']
      }
    },
    {
      name: 'toggle_student_block',
      description: 'Block or unblock a student portal account',
      parameters: {
        type: 'OBJECT',
        properties: {
          studentQuery: { type: 'STRING', description: 'Student name, roll, or 10-digit phone' },
          block: { type: 'BOOLEAN', description: 'true to block, false to unblock' }
        },
        required: ['studentQuery', 'block']
      }
    },
    {
      name: 'publish_portal_notice',
      description: 'Publish a notice or high alert push notification to students/staff on the portal',
      parameters: {
        type: 'OBJECT',
        properties: {
          message: { type: 'STRING', description: 'Notice body text' },
          audience: { type: 'STRING', description: 'all | student | teacher | director | admin' },
          isHighAlert: { type: 'BOOLEAN', description: 'true for urgent fee/exam alert' }
        },
        required: ['message']
      }
    },
    {
      name: 'add_useful_link',
      description: 'Add a useful link to the Student Portal Useful Links tab',
      parameters: {
        type: 'OBJECT',
        properties: {
          title: { type: 'STRING', description: 'Title of the link' },
          url: { type: 'STRING', description: 'Full https:// URL' },
          category: { type: 'STRING', description: 'All | 10th | 12th | B.A.' }
        },
        required: ['title', 'url']
      }
    },
    {
      name: 'open_guided_menu',
      description: 'Open one of the 1-8 guided WhatsApp menus (e.g. 3 for Class ON/OFF, 7 for Group Schedule)',
      parameters: {
        type: 'OBJECT',
        properties: {
          menuNum: { type: 'INTEGER', description: 'Menu number 1 to 8' },
          day: { type: 'STRING', description: 'Optional: today or tomorrow (for menu 3)' },
          status: { type: 'STRING', description: 'Optional: on or off (for menu 3)' }
        },
        required: ['menuNum']
      }
    }
  ]
}];

async function runBhartiGeminiWithTools({ message, history, member, executeTool }) {
  const key = String(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim().replace(/[\r\n\t'"`]/g, '');
  if (!key) return null;

  const sysText = `Tum "Bharti" ho — Bal Bharti Coaching Centre (BBCC, Madhubani) ki intelligent, natural, human WhatsApp AI assistant (Gemini-powered).
Samne wale ${member.role} (${member.name}) hain.
Rules:
1. Bilkul Gemini AI ki tarah natural, samajhdar aur conversational Hindi/Hinglish me baat karo — kabhi robotic template jaisa mat bolo.
2. Pichli chat history ka poora context yaad rakho.
3. Agar user koi kaam karwana chahe (student list, due check, fee update, enquiry dekhna, block/unblock, notice bhejna, link add karna, ya class ON/OFF), to turant appropriate tool call karo aur tool ke real result ke hisaab se jawab do.
4. Agar user 1-8 menu maange ya Class ON/OFF (kal/aaj) confirm karna ho, to open_guided_menu call karo.`;

  const contents = [];
  for (const h of (history || []).slice(-10)) {
    const txt = String(h?.text || '').trim();
    if (!txt) continue;
    const role = (h.sender === 'bharti' || h.sender === 'model') ? 'model' : 'user';
    if (contents.length && contents[contents.length - 1].role === role) {
      contents[contents.length - 1].parts[0].text += '\n' + txt;
    } else {
      contents.push({ role, parts: [{ text: txt }] });
    }
  }
  if (contents.length && contents[contents.length - 1].role === 'user') {
    contents[contents.length - 1].parts[0].text += '\n' + message;
  } else {
    contents.push({ role: 'user', parts: [{ text: message }] });
  }

  for (const model of [(process.env.GEMINI_MODEL || '').trim(), 'gemini-2.5-flash', 'gemini-2.0-flash'].filter(Boolean)) {
    try {
      const callOnce = async (curContents) => {
        const ac = new AbortController();
        const tm = setTimeout(() => ac.abort(), 11000);
        const genCfg = { temperature: 0.5, maxOutputTokens: 650 };
        if (model.includes('2.5')) genCfg.thinkingConfig = { thinkingBudget: 0 };
        const resp = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: sysText }] },
            contents: curContents,
            tools: STAFF_GEMINI_TOOLS,
            generationConfig: genCfg
          }),
          signal: ac.signal
        });
        clearTimeout(tm);
        if (!resp.ok) return null;
        return await resp.json();
      };

      const d1 = await callOnce(contents);
      if (!d1) continue;
      const parts1 = d1?.candidates?.[0]?.content?.parts || [];
      const fc = parts1.find((p) => p.functionCall)?.functionCall;
      if (fc) {
        const toolResult = await executeTool(fc.name, fc.args || {});
        if (toolResult && toolResult.__guidedHandled) return { __guidedHandled: true };
        const nextContents = [
          ...contents,
          { role: 'model', parts: parts1 },
          { role: 'user', parts: [{ functionResponse: { name: fc.name, response: { result: toolResult } } }] }
        ];
        const d2 = await callOnce(nextContents);
        const parts2 = d2?.candidates?.[0]?.content?.parts || [];
        const finalTxt = parts2.filter((p) => !p.thought && p.text).map((p) => p.text).join('\n').trim();
        if (finalTxt) return { text: finalTxt };
      }
      const txt1 = parts1.filter((p) => !p.thought && p.text).map((p) => p.text).join('\n').trim();
      if (txt1) return { text: txt1 };
    } catch { }
  }
  return null;
}

async function handleAdminWaMessage({
  jid, phone, text, history, db, bharti, openwa, billGen,
  nextRoll, hash, uid, makeUniqueReferralCode, getSiteSettings,
  getDueScheduleConfig, getIstNowParts, getOpenWaDbFallback, hasContentAccess,
  runOpenWaAutomationTick, dispatchPushToSubs, emitDbChange,
  DEFAULT_CLASS_ON_TEMPLATE, DEFAULT_CLASS_OFF_TEMPLATE, renderClassTemplate, format12hTime
}) {
  const ph = cleanPhone10(phone);
  const msg = String(text || '').trim();
  const low = msg.toLowerCase();
  const rawCfg = await db.get('settings', 'openwa_staff_access').catch(() => null);
  const cfg = normalizeWaStaffConfig(rawCfg || {});

  const sendReply = async (replyText) => {
    const fb = await getOpenWaDbFallback();
    await openwa.sendOpenWaText({ to: jid, text: replyText }, fb);
  };

  // 0. Check if unknown number just sent the Portal Secret Code
  let member = resolveWaStaffMember(cfg, ph);
  if (!member && cfg.guestAdminCode && msg.toLowerCase() === cfg.guestAdminCode.toLowerCase()) {
    tempAdminSessions.set(ph, { grantedAt: Date.now(), lastActiveAt: Date.now(), hasReplied: false });
    waSessions.delete(ph);
    const tempMember = resolveWaStaffMember(cfg, ph);
    const sess = getOrCreateSession(ph);
    sess.state = 'MAIN_MENU';
    await sendReply(mainMenuText(tempMember, '🔐 *कोड वेरिफ़ाई हो गया!*\n\nनमस्ते *Admin सर*! 😊 बताइए अभी आप क्या काम करेंगे?\n_(बिना रिप्लाई के 1 मिनट व चैट में 2 मिनट की निष्क्रियता पर यह अस्थायी सेशन स्वतः समाप्त हो जाएगा)_'));
    return { handled: true };
  }
  if (!member) return { handled: false };

  // Mark temp session active on reply
  if (member.isTempCode) {
    const t = tempAdminSessions.get(ph);
    if (t) { t.hasReplied = true; t.lastActiveAt = Date.now(); }
  }

  // Direct ON / OFF reply to daily scheduled class prompt (only when on MAIN_MENU)
  const sess = getOrCreateSession(ph);
  if (sess.state === 'MAIN_MENU' && (member.role === 'admin' || member.role === 'director') && /^(on|off|ok|yes|class on|class off|बंद|छुट्टी|चलेगी)$/i.test(low)) {
    const isOff = /^(off|बंद|छुट्टी|class off)$/i.test(low);
    const nextStatus = isOff ? 'off' : 'on';
    const ist = getIstNowParts();
    const list = (await db.all('wa_class_schedules').catch(() => [])).filter((x) => x.enabled !== false);
    if (list.length) {
      const [nh, nmin] = ist.time.split(':').map(Number);
      const nowMin = nh * 60 + nmin;
      const target = list.find((x) => x.lastPromptDate === ist.date && (x.todayStatusDate !== ist.date || x.todayStatus === 'pending'))
        || list.slice().sort((a, b) => {
          const [ah, am] = String(a.classTime || '00:00').split(':').map(Number);
          const [bh, bm] = String(b.classTime || '00:00').split(':').map(Number);
          return Math.abs((ah * 60 + am) - nowMin) - Math.abs((bh * 60 + bm) - nowMin);
        })[0];
      if (target) {
        const sMap = Object.assign({}, target.scheduledStatusMap || {});
        sMap[ist.date] = { status: nextStatus, confirmedBy: `${member.name || member.role.toUpperCase()} (${member.role})`, updatedAt: new Date().toISOString() };
        await db.update('wa_class_schedules', target.id, {
          todayStatus: nextStatus, todayStatusDate: ist.date, lastPromptDate: ist.date,
          scheduledStatusMap: sMap,
          confirmedBy: `${member.name || member.role.toUpperCase()} (${member.role})`
        });
        if (typeof runOpenWaAutomationTick === 'function') runOpenWaAutomationTick().catch(() => { });
        const whoLabel = `${member.name || (member.role === 'director' ? 'Director' : 'Admin')} Sir`;
        const bothPhones = getAdminDirectorPhones(cfg);
        const fb = await getOpenWaDbFallback();
        const notifyBothTxt = nextStatus === 'on'
          ? `✅ *Class ON Confirmed (${ist.date})*\n\n*${whoLabel}* ने आज की *${target.batchName}* (${target.classTime}) की क्लास *ON* कन्फ़र्म कर दी है।`
          : `🚫 *Class OFF Confirmed (${ist.date})*\n\n*${whoLabel}* ने आज की *${target.batchName}* (${target.classTime}) की क्लास *OFF (अवकाश)* कन्फ़र्म कर दी है।`;
        for (const tp of bothPhones) await openwa.sendOpenWaText({ to: tp, text: notifyBothTxt }, fb).catch(() => { });
        if (!bothPhones.includes(ph)) await sendReply(notifyBothTxt);
        return { handled: true };
      }
    }
  }

  // Helper to render the current state screen (used by forward navigation, N/P paging, and 0=Back!)
  async function renderState() {
    const st = sess.state;
    const d = sess.data;
    const draft = d.draft || {};
    const users = await db.all('users').catch(() => []);
    const students = users.filter((u) => String(u.role || '').toLowerCase() === 'student');

    if (st === 'MAIN_MENU') {
      await sendReply(mainMenuText(member));
      return { handled: true };
    }

    // ---- MENU 1: Student & Due List ----
    if (st === 'MENU_1_CLASS') {
      await sendReply(classMenuText('🎓 *Student & Due List — Class चुनें:*'));
      return { handled: true };
    }
    if (st === 'MENU_1_LIST') {
      const filtered = students.filter((s) => matchesClassFilter(s.course, d.classId));
      d.lastListIds = filtered.map((s) => s.id);
      if (!filtered.length) {
        await sendReply(`इस क्लास में कोई छात्र नहीं मिला।\n\n0 🔙 Back`);
        return { handled: true };
      }
      const pg = paginate(filtered, d.page, d.pageSize);
      d.page = pg.page;
      const lines = pg.items.map((s, i) => `${pg.start + i + 1}. ${s.name} (₹${Number(s.offlineDueFee) || 0})`);
      const clsLbl = (CLASS_OPTIONS.find((c) => c.key === d.classId) || {}).label || d.classId;
      await sendReply(`*${clsLbl} Due (Page ${pg.page}/${pg.totalPages}):*\n${lines.join('\n')}\n\nN=Next | P=Prev | 0=Back`);
      return { handled: true };
    }
    if (st === 'MENU_1_DETAIL') {
      const stu = students.find((s) => s.id === draft.studentId);
      if (!stu) { sess.state = 'MENU_1_LIST'; return await renderState(); }
      const dueAmt = Number(stu.offlineDueFee) || 0;
      const dueDt = stu.dueDate || formatDateSlash(stu.createdAt) || '-';
      await sendReply(`Roll/No. ${stu.roll || '-'} | *${stu.name}* | Due: *₹${dueAmt}* | Due Date: ${dueDt} | Link: ${PORTAL_URL}\n\n*W*=Reminder भेजें | *0*=Back`);
      return { handled: true };
    }

    // ---- MENU 2: Student Block / Unblock ----
    if (st === 'MENU_2_CLASS') {
      await sendReply(classMenuText('🚫 *Student Block / Unblock — Class चुनें:*'));
      return { handled: true };
    }
    if (st === 'MENU_2_LIST') {
      const filtered = students.filter((s) => matchesClassFilter(s.course, d.classId));
      d.lastListIds = filtered.map((s) => s.id);
      if (!filtered.length) { await sendReply('इस क्लास में कोई छात्र नहीं मिला।\n\n0 🔙 Back'); return { handled: true }; }
      const pg = paginate(filtered, d.page, d.pageSize);
      d.page = pg.page;
      const lines = pg.items.map((s, i) => `${pg.start + i + 1}. ${s.name} [${s.status === 'inactive' ? 'BLOCKED' : 'ACTIVE'}]`);
      await sendReply(`*Students (Page ${pg.page}/${pg.totalPages}):*\n${lines.join('\n')}\n\nN=Next | P=Prev | 0=Back`);
      return { handled: true };
    }
    if (st === 'MENU_2_CONFIRM') {
      const stu = students.find((s) => s.id === draft.studentId);
      if (!stu) { sess.state = 'MENU_2_LIST'; return await renderState(); }
      const isBlocked = stu.status === 'inactive';
      await sendReply(isBlocked
        ? `*${stu.name}* अभी *BLOCKED* है। Unblock करने के लिए *Y* भेजें, *0*=Back.`
        : `*${stu.name}* अभी *ACTIVE* है। Block करने के लिए *Y* भेजें, *0*=Back.`);
      return { handled: true };
    }

    // ---- MENU 3: Class ON / OFF ----
    if (st === 'MENU_3_TARGET') {
      await sendReply('🏫 *Class ON / OFF — Target चुनें:*\n\n1. Select Class\n2. All Classes\n0 🔙 Back');
      return { handled: true };
    }
    if (st === 'MENU_3_CLASS') {
      await sendReply('🏫 *Class चुनें:*\n\n1. 1st–8th\n2. 9th\n3. 10th\n4. 12th Arts\n5. B.A.\n0 🔙 Back');
      return { handled: true };
    }
    if (st === 'MENU_3_BATCHES') {
      const allCs = (await db.all('wa_class_schedules').catch(() => [])).filter((x) => x.enabled !== false);
      const filtered = allCs.filter((x) => !d.classId || d.classId === 'ALL' || matchesClassFilter(x.batchName + ' ' + x.groupName, d.classId));
      const list = filtered.length ? filtered : allCs;
      d.lastBatchIds = list.map((x) => x.id);
      if (!list.length) { await sendReply('कोई Class Schedule नहीं मिला। कृपया पोर्टल से बैच जोड़ें।\n\n0 🔙 Back'); return { handled: true }; }
      const pg = paginate(list, d.page, d.pageSize);
      d.page = pg.page;
      const lines = pg.items.map((x, i) => `${pg.start + i + 1}. ${x.batchName} (${typeof format12hTime === 'function' ? format12hTime(x.classTime) : x.classTime})`);
      await sendReply(`*Batches (Page ${pg.page}/${pg.totalPages}):*\n${lines.join('\n')}\n\nN=Next | P=Prev | 0=Back`);
      return { handled: true };
    }
    if (st === 'MENU_3_DATE') {
      const ist = getIstNowParts();
      const tom = new Date(Date.now() + 24 * 3600 * 1000 + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
      await sendReply(`📅 *Date चुनें:*\n\n1. Today (${formatDateSlash(ist.date)})\n2. Tomorrow (${formatDateSlash(tom)})\n3. Custom Date (DD/MM/YYYY लिखें)\n0 🔙 Back`);
      return { handled: true };
    }
    if (st === 'MENU_3_STATUS') {
      await sendReply('⚡ *Status चुनें:*\n\n1. ON (कक्षा चलेगी)\n2. OFF (अवकाश / बंद)\n0 🔙 Back');
      return { handled: true };
    }
    if (st === 'MENU_3_CONFIRM') {
      await sendReply(`📋 *Confirm Class Update:*\n\n• Target: *${draft.targetLabel || 'All Classes'}*\n• Date: *${formatDateSlash(draft.targetDate)}*\n• Status: *${String(draft.status || 'off').toUpperCase()}*\n\n*Y*=Save & Notify | *0*=Back`);
      return { handled: true };
    }

    // ---- MENU 4: Enquiries ----
    if (st === 'MENU_4_FILTER') {
      await sendReply('📩 *Enquiries चुनें:*\n\n1. All Enquiries\n2. Today Enquiries\n0 🔙 Back');
      return { handled: true };
    }
    if (st === 'MENU_4_LIST') {
      const ist = getIstNowParts();
      let list = (await db.all('enquiries').catch(() => [])).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
      if (draft.enqFilter === 'today') list = list.filter((e) => String(e.createdAt || '').startsWith(ist.date));
      d.lastEnqIds = list.map((e) => e.id);
      if (!list.length) { await sendReply('कोई Enquiry नहीं मिली।\n\n0 🔙 Back'); return { handled: true }; }
      const pg = paginate(list, d.page, d.pageSize);
      d.page = pg.page;
      const lines = pg.items.map((e, i) => `${pg.start + i + 1}. ${e.name} (${e.studentClass || 'BBCC'})${e.contacted ? ' ✅' : ''}`);
      await sendReply(`*Enquiries (Page ${pg.page}/${pg.totalPages}):*\n${lines.join('\n')}\n\nN=Next | P=Prev | 0=Back`);
      return { handled: true };
    }
    if (st === 'MENU_4_DETAIL') {
      const eq = await db.get('enquiries', draft.enqId).catch(() => null);
      if (!eq) { sess.state = 'MENU_4_LIST'; return await renderState(); }
      await sendReply(`📩 *${eq.name}*\n📱 Phone: ${eq.phone || '-'}\n📚 Course: ${eq.studentClass || '-'}\n💬 Msg: ${eq.message || '-'}\nStatus: ${eq.contacted ? 'Contacted ✅' : 'Pending'}\n\n*W*=WhatsApp Msg भेजें | *M*=Mark Contacted | *0*=Back`);
      return { handled: true };
    }

    // ---- MENU 5: Fee / Due Update ----
    if (st === 'MENU_5_SEARCH') {
      await sendReply('💰 *Student Fee / Due Update — छात्र चुनें:*\n\n1. Class -> Student No.\n2. Direct Roll/Name लिखें\n0 🔙 Back');
      return { handled: true };
    }
    if (st === 'MENU_5_CLASS') {
      await sendReply(classMenuText('💰 *Class चुनें:*'));
      return { handled: true };
    }
    if (st === 'MENU_5_LIST') {
      const filtered = students.filter((s) => matchesClassFilter(s.course, d.classId));
      d.lastListIds = filtered.map((s) => s.id);
      if (!filtered.length) { await sendReply('इस क्लास में कोई छात्र नहीं मिला।\n\n0 🔙 Back'); return { handled: true }; }
      const pg = paginate(filtered, d.page, d.pageSize);
      d.page = pg.page;
      const lines = pg.items.map((s, i) => `${pg.start + i + 1}. ${s.name} (Due: ₹${Number(s.offlineDueFee) || 0})`);
      await sendReply(`*Students (Page ${pg.page}/${pg.totalPages}):*\n${lines.join('\n')}\n\nN=Next | P=Prev | 0=Back`);
      return { handled: true };
    }
    if (st === 'MENU_5_QUERY') {
      await sendReply('छात्र का *Roll No., नाम या मोबाइल नंबर* लिखकर भेजें:\n\n0 🔙 Back');
      return { handled: true };
    }
    if (st === 'MENU_5_MODE') {
      const stu = students.find((s) => s.id === draft.studentId);
      await sendReply(`💰 *${stu ? stu.name : 'Student'}* (वर्तमान Due: ₹${stu ? Number(stu.offlineDueFee) || 0 : 0})\n\n1. Fee Deposit (Amount)\n2. Set/Edit Due\n3. Mark CLEAR (₹0)\n0 🔙 Back`);
      return { handled: true };
    }
    if (st === 'MENU_5_INPUT') {
      await sendReply(draft.feeMode === 'deposit'
        ? 'जमा की गई *Amount (₹)* लिखें (उदा. `500` या `500 29/12/2026`):\n\n0 🔙 Back'
        : 'नया *Due Amount (₹)* और Date लिखें (उदा. `700 29/12/2026`):\n\n0 🔙 Back');
      return { handled: true };
    }
    if (st === 'MENU_5_CONFIRM') {
      await sendReply(`📋 *Confirm Fee Update:*\n\n*${draft.stuName}* | New Due: *₹${draft.newDue}* | Date: ${draft.dueDate || '-'}\n\n*Y*=Update | *0*=Back`);
      return { handled: true };
    }

    // ---- MENU 6: Portal Notice / High Alert ----
    if (st === 'MENU_6_AUDIENCE') {
      await sendReply('📢 *Portal Notice — Audience चुनें:*\n\n1. All\n2. Admin\n3. Director\n4. Teacher\n5. Student\n0 🔙 Back');
      return { handled: true };
    }
    if (st === 'MENU_6_TYPE') {
      await sendReply('📢 *Notice Type चुनें:*\n\n1. Normal Notice\n2. High Alert (Fee/Exam)\n0 🔙 Back');
      return { handled: true };
    }
    if (st === 'MENU_6_TEXT') {
      await sendReply('✍️ *Notice का संदेश लिखकर भेजें:*\n\n0 🔙 Back');
      return { handled: true };
    }
    if (st === 'MENU_6_CONFIRM') {
      await sendReply(`📋 *Preview Notice:*\n\n• Audience: *${draft.audience}*\n• Type: *${draft.noticeType}*\n• Message: ${draft.noticeText}\n\n*Y*=Publish to Portal | *0*=Back`);
      return { handled: true };
    }

    // ---- MENU 7: Group / Community Schedule ----
    if (st === 'MENU_7_LIST') {
      const waData = await openwa.getWaChatsAndGroups().catch(() => ({ groups: [] }));
      const groups = waData.groups || [];
      d.lastGroupIds = groups.map((g) => ({ id: g.id, name: g.name }));
      if (!groups.length) { await sendReply('अभी कोई WhatsApp Group लोड नहीं हुआ।\n\n0 🔙 Back'); return { handled: true }; }
      const pg = paginate(groups, d.page, d.pageSize);
      d.page = pg.page;
      const lines = pg.items.map((g, i) => `${pg.start + i + 1}. ${g.name}`);
      await sendReply(`📅 *Groups / Communities (Page ${pg.page}/${pg.totalPages}):*\n${lines.join('\n')}\n\nN=Next | P=Prev | 0=Back`);
      return { handled: true };
    }
    if (st === 'MENU_7_TIME') {
      await sendReply(`ग्रुप: *${draft.groupName}*\n\nरोज़ भेजने का *Time* लिखें (जैसे: \`07:00 AM\` या \`18:30\`):\n\n0 🔙 Back`);
      return { handled: true };
    }
    if (st === 'MENU_7_TEMPLATE') {
      await sendReply('📝 *Template चुनें:*\n\n1. Class Reminder\n2. Test / OMR Notice\n3. Custom Text लिखें\n0 🔙 Back');
      return { handled: true };
    }
    if (st === 'MENU_7_CUSTOM') {
      await sendReply('✍️ अपना *Custom Schedule Message* लिखकर भेजें:\n\n0 🔙 Back');
      return { handled: true };
    }
    if (st === 'MENU_7_CONFIRM') {
      await sendReply(`📋 *Confirm Schedule:*\n\nBatch/Group: *${draft.groupName}* | Time: *${draft.dailyTime}* | Template:\n${draft.schedText}\n\n*Y*=Schedule | *0*=Back`);
      return { handled: true };
    }

    // ---- MENU 8: Useful Link ----
    if (st === 'MENU_8_TITLE') {
      await sendReply('🔗 *Link का Title भेजें* (जैसे: Admit Card / Notes):\n\n0 🔙 Back');
      return { handled: true };
    }
    if (st === 'MENU_8_URL') {
      await sendReply('🌐 *URL भेजें* (`https://...`):\n\n0 🔙 Back');
      return { handled: true };
    }
    if (st === 'MENU_8_CLASS') {
      await sendReply('🎯 *Class / Audience चुनें:*\n\n1. All\n2. 10th\n3. 12th\n4. B.A.\n0 🔙 Back');
      return { handled: true };
    }
    if (st === 'MENU_8_CONFIRM') {
      await sendReply(`📋 *Confirm Link:*\n\n${draft.linkTitle} | ${draft.linkUrl} | ${draft.linkClass}\n\n*Y*=Save to Portal | *0*=Back`);
      return { handled: true };
    }

    sess.state = 'MAIN_MENU';
    await sendReply(mainMenuText(member));
    return { handled: true };
  }

  // Global Quick Navigation: Greeting -> Main Menu
  if (/^(hi|hii|hlo|hello|hey|namaste|pranam|bharti|bharti\s*ji|menu|list|help|start|नमस्ते|प्रणाम|भारती|लिस्ट|मेनू)$/i.test(low)) {
    sess.state = 'MAIN_MENU';
    sess.history = [];
    sess.data = { classId: 'ALL', page: 1, pageSize: 5, draft: {} };
    return await renderState();
  }

  // Quick Navigation: 0 = Back (history.pop())
  if (msg === '0') {
    if (sess.history.length) {
      sess.state = sess.history.pop();
    } else {
      sess.state = 'MAIN_MENU';
    }
    return await renderState();
  }

  // Quick Navigation: N / P paging in list states
  const LIST_STATES = ['MENU_1_LIST', 'MENU_2_LIST', 'MENU_3_BATCHES', 'MENU_4_LIST', 'MENU_5_LIST', 'MENU_7_LIST'];
  if (/^(n|p)$/i.test(low) && LIST_STATES.includes(sess.state)) {
    sess.data.page = low === 'n' ? (sess.data.page || 1) + 1 : Math.max(1, (sess.data.page || 1) - 1);
    return await renderState();
  }

  // ---- Handle State Transitions ----
  const st = sess.state;
  const d = sess.data;
  const draft = d.draft || (d.draft = {});

  // MAIN_MENU -> 1..8
  if (st === 'MAIN_MENU' && /^[1-8]$/.test(msg)) {
    const map = {
      '1': ['student_list', 'MENU_1_CLASS'],
      '2': ['block_student', 'MENU_2_CLASS'],
      '3': ['class_off_on', 'MENU_3_TARGET'],
      '4': ['enquiries_list', 'MENU_4_FILTER'],
      '5': ['fee_update', 'MENU_5_SEARCH'],
      '6': ['post_notice', 'MENU_6_AUDIENCE'],
      '7': ['group_schedule', 'MENU_7_LIST'],
      '8': ['add_link', 'MENU_8_TITLE']
    };
    const [permKey, nextSt] = map[msg];
    if (!hasWaPerm(member, permKey)) {
      await sendReply('माफ़ कीजिएगा, आपके नंबर पर यह अनुमति चालू नहीं है। कृपया Admin से ऑन करवाएं।');
      return { handled: true };
    }
    d.draft = {};
    pushState(sess, nextSt, true);
    return await renderState();
  }

  // MENU 1 handlers
  if (st === 'MENU_1_CLASS' && /^[1-6]$/.test(msg)) {
    d.classId = CLASS_OPTIONS[Number(msg) - 1].key;
    pushState(sess, 'MENU_1_LIST', true);
    return await renderState();
  }
  if (st === 'MENU_1_LIST' && /^\d+$/.test(msg)) {
    const idx = Number(msg) - 1;
    const id = (d.lastListIds || [])[idx];
    if (id) { draft.studentId = id; pushState(sess, 'MENU_1_DETAIL'); return await renderState(); }
  }
  if (st === 'MENU_1_DETAIL' && /^w$/i.test(low)) {
    const stu = await db.get('users', draft.studentId).catch(() => null);
    if (stu && /^\d{10}$/.test(cleanPhone10(stu.phone))) {
      const fb = await getOpenWaDbFallback();
      const r = await openwa.sendOpenWaText({
        to: cleanPhone10(stu.phone),
        text: `🙏 नमस्ते *${stu.name}* जी,\nआपकी Coaching Fee *₹${Number(stu.offlineDueFee) || 0}* बकाया है। कृपया समय पर जमा कर दें।\nपोर्टल: ${PORTAL_URL}`
      }, fb);
      await sendReply(r && r.ok ? `✅ *${stu.name}* को WhatsApp Fee Reminder भेज दिया गया!` : `❌ भेजने में समस्या आई: ${r?.err || 'WhatsApp Not Connected'}`);
    } else {
      await sendReply('❌ इस छात्र का सही 10-अंक का मोबाइल नंबर उपलब्ध नहीं है।');
    }
    return { handled: true };
  }

  // MENU 2 handlers
  if (st === 'MENU_2_CLASS' && /^[1-6]$/.test(msg)) {
    d.classId = CLASS_OPTIONS[Number(msg) - 1].key;
    pushState(sess, 'MENU_2_LIST', true);
    return await renderState();
  }
  if (st === 'MENU_2_LIST' && /^\d+$/.test(msg)) {
    const id = (d.lastListIds || [])[Number(msg) - 1];
    if (id) { draft.studentId = id; pushState(sess, 'MENU_2_CONFIRM'); return await renderState(); }
  }
  if (st === 'MENU_2_CONFIRM' && /^y$/i.test(low)) {
    const stu = await db.get('users', draft.studentId).catch(() => null);
    if (stu) {
      const nextStatus = stu.status === 'inactive' ? 'active' : 'inactive';
      await db.update('users', stu.id, { status: nextStatus });
      await sendReply(`✅ *${stu.name}* अब *${nextStatus === 'inactive' ? 'BLOCKED' : 'ACTIVE'}* हो गया है।\n\n0 🔙 Back`);
      sess.state = 'MENU_2_LIST';
      return { handled: true };
    }
  }

  // MENU 3 handlers
  if (st === 'MENU_3_TARGET') {
    if (msg === '1') { pushState(sess, 'MENU_3_CLASS'); return await renderState(); }
    if (msg === '2') { draft.scope = 'all'; draft.targetLabel = 'All Classes'; d.classId = 'ALL'; pushState(sess, 'MENU_3_DATE'); return await renderState(); }
  }
  if (st === 'MENU_3_CLASS' && /^[1-5]$/.test(msg)) {
    d.classId = CLASS_OPTIONS[Number(msg) - 1].key;
    pushState(sess, 'MENU_3_BATCHES', true);
    return await renderState();
  }
  if (st === 'MENU_3_BATCHES' && /^\d+$/.test(msg)) {
    const bid = (d.lastBatchIds || [])[Number(msg) - 1];
    const cs = bid ? await db.get('wa_class_schedules', bid).catch(() => null) : null;
    if (cs) { draft.scope = 'single'; draft.batchId = cs.id; draft.targetLabel = cs.batchName; pushState(sess, 'MENU_3_DATE'); return await renderState(); }
  }
  if (st === 'MENU_3_DATE') {
    const ist = getIstNowParts();
    if (msg === '1') { draft.targetDate = ist.date; draft.isToday = true; pushState(sess, 'MENU_3_STATUS'); return await renderState(); }
    if (msg === '2') {
      draft.targetDate = new Date(Date.now() + 24 * 3600 * 1000 + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
      draft.isToday = false;
      pushState(sess, 'MENU_3_STATUS'); return await renderState();
    }
    const dm = msg.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
    if (dm) {
      draft.targetDate = `${dm[3]}-${dm[2].padStart(2, '0')}-${dm[1].padStart(2, '0')}`;
      draft.isToday = draft.targetDate === ist.date;
      pushState(sess, 'MENU_3_STATUS'); return await renderState();
    }
  }
  if (st === 'MENU_3_STATUS' && /^[12]$/.test(msg)) {
    draft.status = msg === '1' ? 'on' : 'off';
    pushState(sess, 'MENU_3_CONFIRM');
    return await renderState();
  }
  if (st === 'MENU_3_CONFIRM' && /^y$/i.test(low)) {
    const allCs = (await db.all('wa_class_schedules').catch(() => [])).filter((x) => x.enabled !== false);
    const targets = draft.scope === 'single' ? allCs.filter((x) => x.id === draft.batchId) : allCs;
    const fb = await getOpenWaDbFallback();
    for (const cs of targets) {
      const sMap = Object.assign({}, cs.scheduledStatusMap || {});
      sMap[draft.targetDate] = { status: draft.status, confirmedBy: `${member.name || member.role.toUpperCase()} (${member.role})`, updatedAt: new Date().toISOString() };
      if (draft.isToday) {
        await db.update('wa_class_schedules', cs.id, {
          todayStatus: draft.status, todayStatusDate: draft.targetDate, lastPromptDate: draft.targetDate,
          scheduledStatusMap: sMap,
          ...(draft.status === 'off' ? { offSentDate: draft.targetDate } : {}),
          confirmedBy: `${member.name || member.role.toUpperCase()} (${member.role})`
        });
      } else {
        await db.update('wa_class_schedules', cs.id, { scheduledStatusMap: sMap });
      }
      const tpl = draft.status === 'off' ? (cs.offTemplate || DEFAULT_CLASS_OFF_TEMPLATE) : (cs.onTemplate || DEFAULT_CLASS_ON_TEMPLATE);
      const txt = typeof renderClassTemplate === 'function' ? renderClassTemplate(tpl, cs, draft.targetDate) : `${cs.batchName} ${draft.status.toUpperCase()}`;
      await openwa.sendOpenWaText({ to: cs.groupJid, text: txt }, fb).catch(() => { });
    }
    const bothPhones = getAdminDirectorPhones(cfg);
    const who = `${member.name || member.role} Sir`;
    const cMsg = `✅ *Class ${String(draft.status).toUpperCase()} Confirmed (${formatDateSlash(draft.targetDate)})*\n\n*${who}* ने *${draft.targetLabel}* के लिए सूचना सेव कर दी है और ग्रुप में भेज दी गई है।`;
    for (const tp of bothPhones) await openwa.sendOpenWaText({ to: tp, text: cMsg }, fb).catch(() => { });
    if (!bothPhones.includes(ph)) await sendReply(cMsg);
    sess.state = 'MAIN_MENU'; sess.history = [];
    return { handled: true };
  }

  // MENU 4 handlers
  if (st === 'MENU_4_FILTER' && /^[12]$/.test(msg)) {
    draft.enqFilter = msg === '2' ? 'today' : 'all';
    pushState(sess, 'MENU_4_LIST', true);
    return await renderState();
  }
  if (st === 'MENU_4_LIST' && /^\d+$/.test(msg)) {
    const id = (d.lastEnqIds || [])[Number(msg) - 1];
    if (id) { draft.enqId = id; pushState(sess, 'MENU_4_DETAIL'); return await renderState(); }
  }
  if (st === 'MENU_4_DETAIL') {
    const eq = await db.get('enquiries', draft.enqId).catch(() => null);
    if (eq && /^m$/i.test(low)) {
      await db.update('enquiries', eq.id, { contacted: true, contactedAt: new Date().toISOString() });
      await sendReply(`✅ *${eq.name}* को Contacted मार्क कर दिया गया!\n\n0 🔙 Back`);
      return { handled: true };
    }
    if (eq && /^w$/i.test(low)) {
      const eph = cleanPhone10(eq.phone);
      const waMsg = `🙏 नमस्ते *${eq.name}* जी!\nBal Bharti Coaching Centre (BBCC) में *${eq.studentClass || 'Batch'}* के लिए आपकी Enquiry मिली थी। अधिक जानकारी के लिए कॉल करें: 9971095964\nपोर्टल: ${PORTAL_URL}`;
      if (/^\d{10}$/.test(eph)) {
        const fb = await getOpenWaDbFallback();
        await openwa.sendOpenWaText({ to: eph, text: waMsg }, fb).catch(() => { });
        await db.update('enquiries', eq.id, { contacted: true, contactedAt: new Date().toISOString() });
      }
      await sendReply(`✅ *${eq.name}* (${eq.phone}) को WhatsApp भेज दिया गया!\n\n*Message Draft:*\n${waMsg}\n\n0 🔙 Back`);
      return { handled: true };
    }
  }

  // MENU 5 handlers
  if (st === 'MENU_5_SEARCH') {
    if (msg === '1') { pushState(sess, 'MENU_5_CLASS'); return await renderState(); }
    if (msg === '2') { pushState(sess, 'MENU_5_QUERY'); return await renderState(); }
  }
  if (st === 'MENU_5_CLASS' && /^[1-6]$/.test(msg)) {
    d.classId = CLASS_OPTIONS[Number(msg) - 1].key;
    pushState(sess, 'MENU_5_LIST', true);
    return await renderState();
  }
  if (st === 'MENU_5_LIST' && /^\d+$/.test(msg)) {
    const id = (d.lastListIds || [])[Number(msg) - 1];
    if (id) { draft.studentId = id; pushState(sess, 'MENU_5_MODE'); return await renderState(); }
  }
  if (st === 'MENU_5_QUERY') {
    const stu = await findStudentByQuery(db, msg);
    if (!stu) { await sendReply('❌ छात्र नहीं मिला। सही Roll No., नाम या मोबाइल लिखें (या 0=Back):'); return { handled: true }; }
    draft.studentId = stu.id;
    pushState(sess, 'MENU_5_MODE');
    return await renderState();
  }
  if (st === 'MENU_5_MODE' && /^[123]$/.test(msg)) {
    const stu = await db.get('users', draft.studentId).catch(() => null);
    if (!stu) { sess.state = 'MENU_5_SEARCH'; return await renderState(); }
    draft.stuName = stu.name;
    draft.curDue = Number(stu.offlineDueFee) || 0;
    if (msg === '3') {
      draft.feeMode = 'clear'; draft.newDue = 0; draft.dueDate = formatDateSlash(getIstNowParts().date);
      pushState(sess, 'MENU_5_CONFIRM'); return await renderState();
    }
    draft.feeMode = msg === '1' ? 'deposit' : 'set';
    pushState(sess, 'MENU_5_INPUT');
    return await renderState();
  }
  if (st === 'MENU_5_INPUT') {
    const amtM = msg.match(/\b(\d{1,6})\b/);
    const dtM = msg.match(/(\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4})/);
    if (!amtM) { await sendReply('कृपया सही राशि (अंक में) लिखें, जैसे `500`:'); return { handled: true }; }
    const amt = Number(amtM[1]);
    draft.newDue = draft.feeMode === 'deposit' ? Math.max(0, (draft.curDue || 0) - amt) : amt;
    draft.dueDate = dtM ? dtM[1] : formatDateSlash(getIstNowParts().date);
    pushState(sess, 'MENU_5_CONFIRM');
    return await renderState();
  }
  if (st === 'MENU_5_CONFIRM' && /^y$/i.test(low)) {
    await db.update('users', draft.studentId, { offlineDueFee: draft.newDue, dueDate: draft.dueDate });
    await sendReply(`✅ *${draft.stuName}* की बकाया फीस अब *₹${draft.newDue}* (${draft.dueDate}) अपडेट हो गई है!`);
    sess.state = 'MAIN_MENU'; sess.history = [];
    return { handled: true };
  }

  // MENU 6 handlers
  if (st === 'MENU_6_AUDIENCE' && /^[1-5]$/.test(msg)) {
    draft.audience = ['All', 'Admin', 'Director', 'Teacher', 'Student'][Number(msg) - 1];
    pushState(sess, 'MENU_6_TYPE');
    return await renderState();
  }
  if (st === 'MENU_6_TYPE' && /^[12]$/.test(msg)) {
    draft.noticeType = msg === '1' ? 'Normal Notice' : 'High Alert (Fee/Exam)';
    pushState(sess, 'MENU_6_TEXT');
    return await renderState();
  }
  if (st === 'MENU_6_TEXT' && msg.length >= 3) {
    draft.noticeText = msg.slice(0, 300);
    pushState(sess, 'MENU_6_CONFIRM');
    return await renderState();
  }
  if (st === 'MENU_6_CONFIRM' && /^y$/i.test(low)) {
    const title = draft.noticeType.includes('High') ? '🚨 BBCC High Alert' : '📢 BBCC Notice';
    const aud = String(draft.audience || 'All').toLowerCase();
    if (typeof dispatchPushToSubs === 'function') {
      await dispatchPushToSubs(
        (s) => aud === 'all' || s.role === aud,
        { title, body: draft.noticeText, icon: '/icons/icon-192.png?v=3', badge: '/icons/icon-192.png?v=3', url: '/#/dash' }
      ).catch(() => { });
    }
    if (typeof emitDbChange === 'function') {
      emitDbChange('push_alert', { target: aud, title, body: draft.noticeText, url: '/#/dash', byName: member.name || 'Admin' });
    }
    await sendReply(`✅ Notice (${draft.audience}) पोर्टल पर Publish हो गया!`);
    sess.state = 'MAIN_MENU'; sess.history = [];
    return { handled: true };
  }

  // MENU 7 handlers
  if (st === 'MENU_7_LIST' && /^\d+$/.test(msg)) {
    const grp = (d.lastGroupIds || [])[Number(msg) - 1];
    if (grp) { draft.groupJid = grp.id; draft.groupName = grp.name; pushState(sess, 'MENU_7_TIME'); return await renderState(); }
  }
  if (st === 'MENU_7_TIME') {
    const tm = msg.match(/(\d{1,2}):(\d{2})\s*(am|pm)?/i);
    if (!tm) { await sendReply('कृपया सही समय लिखें, जैसे `07:00 AM` या `18:30`:'); return { handled: true }; }
    let h = Number(tm[1]);
    const min = tm[2];
    const ap = (tm[3] || '').toLowerCase();
    if (ap === 'pm' && h < 12) h += 12;
    if (ap === 'am' && h === 12) h = 0;
    draft.dailyTime = `${String(h).padStart(2, '0')}:${min}`;
    pushState(sess, 'MENU_7_TEMPLATE');
    return await renderState();
  }
  if (st === 'MENU_7_TEMPLATE') {
    if (msg === '1') { draft.schedText = `📢 प्रिय छात्र/छात्राओं, आज आपकी ${draft.groupName} की क्लास ठीक ${draft.dailyTime} बजे शुरू होगी। 5 मिनट पहले पहुँचें!`; pushState(sess, 'MENU_7_CONFIRM'); return await renderState(); }
    if (msg === '2') { draft.schedText = `📝 प्रिय छात्र/छात्राओं, आज ${draft.groupName} का Test / OMR परीक्षा ${draft.dailyTime} बजे होगी। समय पर उपस्थित रहें!`; pushState(sess, 'MENU_7_CONFIRM'); return await renderState(); }
    if (msg === '3') { pushState(sess, 'MENU_7_CUSTOM'); return await renderState(); }
  }
  if (st === 'MENU_7_CUSTOM' && msg.length >= 3) {
    draft.schedText = msg.slice(0, 1500);
    pushState(sess, 'MENU_7_CONFIRM');
    return await renderState();
  }
  if (st === 'MENU_7_CONFIRM' && /^y$/i.test(low)) {
    const doc = {
      id: 'wac_' + uid(), title: `WA: ${draft.groupName}`, template: draft.schedText,
      scheduleType: 'daily', runAt: '', dailyTime: draft.dailyTime,
      recipients: [{ jid: draft.groupJid, name: draft.groupName }],
      status: 'daily_active', sentCount: 0, failedCount: 0, lastRunDate: '', lastRunAt: '',
      byName: member.name || 'Admin', createdAt: new Date().toISOString()
    };
    await db.insert('wa_campaigns', doc);
    await sendReply(`✅ रोज़ *${draft.dailyTime}* बजे *"${draft.groupName}"* के लिए Schedule सेव हो गया!`);
    sess.state = 'MAIN_MENU'; sess.history = [];
    return { handled: true };
  }

  // MENU 8 handlers
  if (st === 'MENU_8_TITLE' && msg.length >= 2) {
    draft.linkTitle = msg.slice(0, 120);
    pushState(sess, 'MENU_8_URL');
    return await renderState();
  }
  if (st === 'MENU_8_URL') {
    let u = msg.trim();
    if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
    if (!/^https?:\/\/[^\s/$.?#].[^\s]*$/i.test(u)) { await sendReply('कृपया सही URL लिखें (जैसे: `https://biharboardonline.bihar.gov.in`):'); return { handled: true }; }
    draft.linkUrl = u;
    pushState(sess, 'MENU_8_CLASS');
    return await renderState();
  }
  if (st === 'MENU_8_CLASS' && /^[1-4]$/.test(msg)) {
    draft.linkClass = ['All', '10th', '12th', 'B.A.'][Number(msg) - 1];
    pushState(sess, 'MENU_8_CONFIRM');
    return await renderState();
  }
  if (st === 'MENU_8_CONFIRM' && /^y$/i.test(low)) {
    const doc = {
      id: 'lnk_' + uid(), title: draft.linkTitle, url: draft.linkUrl,
      category: draft.linkClass || 'All', description: 'Added via WhatsApp',
      byName: member.name || 'Admin', byRole: member.role || 'admin', byId: 'wa_' + ph,
      createdAt: new Date().toISOString()
    };
    await db.insert('useful_links', doc);
    if (typeof emitDbChange === 'function') emitDbChange('useful_links', { id: doc.id, title: doc.title });
    await sendReply(`✅ *"${doc.title}"* (${doc.category}) Student Portal के Useful Links में सेव हो गया!`);
    sess.state = 'MAIN_MENU'; sess.history = [];
    return { handled: true };
  }

  // Fallback: Gemini Brain with Real Function Calling (understands natural language + calls APIs + chat history!)
  const gemOut = await runBhartiGeminiWithTools({
    message: msg,
    history,
    member,
    executeTool: async (toolName, args) => {
      if (toolName === 'get_student_due_list') {
        if (!hasWaPerm(member, 'student_list')) return { error: 'Permission denied' };
        const allU = await db.all('users').catch(() => []);
        let stus = allU.filter((u) => String(u.role || '').toLowerCase() === 'student');
        if (args.classFilter && args.classFilter !== 'ALL') stus = stus.filter((s) => matchesClassFilter(s.course, args.classFilter));
        if (args.onlyDue) stus = stus.filter((s) => (Number(s.offlineDueFee) || 0) > 0);
        if (args.query) {
          const q = String(args.query).toLowerCase();
          stus = stus.filter((s) => String(s.name || '').toLowerCase().includes(q) || String(s.roll || '').toLowerCase().includes(q) || String(s.phone || '').includes(q));
        }
        return { count: stus.length, students: stus.slice(0, 15).map((s) => ({ name: s.name, roll: s.roll, course: s.course, phone: s.phone, due: Number(s.offlineDueFee) || 0, status: s.status })) };
      }
      if (toolName === 'get_enquiries') {
        if (!hasWaPerm(member, 'enquiries_list')) return { error: 'Permission denied' };
        const ist = getIstNowParts();
        let list = (await db.all('enquiries').catch(() => [])).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
        if (args.onlyToday) list = list.filter((e) => String(e.createdAt || '').startsWith(ist.date));
        return { count: list.length, enquiries: list.slice(0, 10).map((e) => ({ name: e.name, phone: e.phone, course: e.studentClass, message: e.message, contacted: Boolean(e.contacted) })) };
      }
      if (toolName === 'update_student_fee') {
        if (!hasWaPerm(member, 'fee_update')) return { error: 'Permission denied' };
        const stu = await findStudentByQuery(db, args.studentQuery);
        if (!stu) return { error: 'Student not found' };
        const cur = Number(stu.offlineDueFee) || 0;
        const amt = Number(args.amount) || 0;
        const nextDue = args.mode === 'clear' ? 0 : (args.mode === 'deposit' ? Math.max(0, cur - amt) : amt);
        const dt = formatDateSlash(getIstNowParts().date);
        await db.update('users', stu.id, { offlineDueFee: nextDue, dueDate: dt });
        return { ok: true, name: stu.name, roll: stu.roll, previousDue: cur, newDue: nextDue, date: dt };
      }
      if (toolName === 'toggle_student_block') {
        if (!hasWaPerm(member, 'block_student')) return { error: 'Permission denied' };
        const stu = await findStudentByQuery(db, args.studentQuery);
        if (!stu) return { error: 'Student not found' };
        const nextStatus = args.block ? 'inactive' : 'active';
        await db.update('users', stu.id, { status: nextStatus });
        return { ok: true, name: stu.name, roll: stu.roll, status: nextStatus };
      }
      if (toolName === 'publish_portal_notice') {
        if (!hasWaPerm(member, 'post_notice')) return { error: 'Permission denied' };
        const aud = String(args.audience || 'all').toLowerCase();
        const title = args.isHighAlert ? '🚨 BBCC High Alert' : '📢 BBCC Notice';
        const bodyTxt = String(args.message || '').slice(0, 300);
        if (typeof dispatchPushToSubs === 'function') {
          await dispatchPushToSubs((s) => aud === 'all' || s.role === aud, { title, body: bodyTxt, icon: '/icons/icon-192.png?v=3', badge: '/icons/icon-192.png?v=3', url: '/#/dash' }).catch(() => { });
        }
        if (typeof emitDbChange === 'function') emitDbChange('push_alert', { target: aud, title, body: bodyTxt, url: '/#/dash', byName: member.name || 'Admin' });
        return { ok: true, audience: aud, title, body: bodyTxt };
      }
      if (toolName === 'add_useful_link') {
        if (!hasWaPerm(member, 'add_link')) return { error: 'Permission denied' };
        let url = String(args.url || '').trim();
        if (url && !/^https?:\/\//i.test(url)) url = 'https://' + url;
        const doc = { id: 'lnk_' + uid(), title: String(args.title || 'Link').slice(0, 120), url, category: String(args.category || 'All'), description: 'Added via BHARTI Gemini', byName: member.name || 'Admin', byRole: member.role || 'admin', byId: 'wa_' + ph, createdAt: new Date().toISOString() };
        await db.insert('useful_links', doc);
        if (typeof emitDbChange === 'function') emitDbChange('useful_links', { id: doc.id, title: doc.title });
        return { ok: true, title: doc.title, url: doc.url, category: doc.category };
      }
      if (toolName === 'open_guided_menu') {
        const map = { 1: 'MENU_1_CLASS', 2: 'MENU_2_CLASS', 3: 'MENU_3_TARGET', 4: 'MENU_4_FILTER', 5: 'MENU_5_SEARCH', 6: 'MENU_6_AUDIENCE', 7: 'MENU_7_LIST', 8: 'MENU_8_TITLE' };
        const stName = map[Number(args.menuNum)];
        if (stName) {
          d.draft = {};
          pushState(sess, stName, true);
          await renderState();
          return { __guidedHandled: true };
        }
      }
      return { error: 'Unknown tool' };
    }
  });
  if (gemOut && gemOut.__guidedHandled) return { handled: true };
  if (gemOut && gemOut.text) {
    await sendReply(gemOut.text);
    return { handled: true };
  }

  const site = await getSiteSettings();
  const out = await bharti.generateBhartiReply({
    message: msg,
    user: { id: 'wa_' + ph, name: member.name, role: member.role },
    db, hasContentAccess, site, history: history || [], isIndex: false,
    studentExtraContext: `यह हमारे संस्थान के ${member.role} (${member.name}) हैं। इनसे विनम्र और इंसान की तरह बात करें। मेनू के लिए 1-8 या 'Menu' लिखने को कहें।`
  });
  if (out && out.text) await sendReply(String(out.text).replace(/\[([^\]]+)\]\(#\/[^)]+\)/g, '$1').trim());
  return { handled: true };
}

module.exports = {
  WA_STAFF_PERMS,
  normalizeWaStaffConfig,
  getAdminDirectorPhones,
  handleAdminWaMessage
};
