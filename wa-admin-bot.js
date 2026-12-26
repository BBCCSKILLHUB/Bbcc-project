// Human-like WhatsApp Admin / Director / Staff Assistant (BHARTI) with Granular Permissions & Gemini Brain
const WA_STAFF_PERMS = [
  { key: 'student_list', num: '1', label: '🎓 Student & Due List देखें' },
  { key: 'enquiries_list', num: '2', label: '📩 Enquiries देखें / WhatsApp करें' },
  { key: 'class_off_on', num: '3', label: '🏫 Class ON / OFF करें (आज / कल)' },
  { key: 'new_admission', num: '4', label: '➕ New Admission करें' },
  { key: 'unlock_pdf', num: '5', label: '🔓 PDF / E-Book / Series Unlock करें' },
  { key: 'block_student', num: '6', label: '🚫 Student Block / Unblock करें' },
  { key: 'fee_update', num: '7', label: '💰 Student Fee / Due Update करें' },
  { key: 'raw_data', num: '8', label: '🧾 Raw Data Format + Bill बनाएँ' },
  { key: 'send_bill', num: '9', label: '🖼️ Student को Bill Photo भेजें' },
  { key: 'post_notice', num: '10', label: '📢 Portal पर Notice / High Alert डालें' },
  { key: 'due_reminder', num: '11', label: '⏰ Daily Due Fee Reminder सेट करें' },
  { key: 'group_schedule', num: '12', label: '📅 Group / Community Schedule करें' },
  { key: 'add_link', num: '13', label: '🔗 Student Useful Link जोड़ें' },
  { key: 'test_sms', num: '14', label: '📲 Admin + Director को Test SMS भेजें' }
];

const pendingSessions = new Map(); // phone -> { action, data, ts }

function cleanPhone10(v) {
  const d = String(v || '').replace(/\D/g, '');
  return d.length >= 10 ? d.slice(-10) : d;
}

/** Returns unique 10-digit WhatsApp numbers for Admin and Director (primary + active staffList). */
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
    out.unlock_pdf = true;
    out.raw_data = true;
  }
  return out;
}

function normalizeWaStaffConfig(raw = {}) {
  const adminNumber = cleanPhone10(raw.adminNumber || '');
  const directorNumber = cleanPhone10(raw.directorNumber || '');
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
  return { id: 'openwa_staff_access', adminNumber, directorNumber, staffList };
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
  return found || null;
}

function hasWaPerm(member, permKey) {
  if (!member) return false;
  if (member.role === 'admin') return true;
  return Boolean(member.permissions && member.permissions[permKey] === true);
}

function buildHumanGreeting(member, showExplicitList = true) {
  const allowed = WA_STAFF_PERMS.filter((p) => hasWaPerm(member, p.key));
  const title = member.role === 'admin' || member.role === 'director' ? 'सर' : 'जी';
  const listLines = allowed.map((p) => `*${p.num}.* ${p.label}`).join('\n');
  if (!showExplicitList) {
    return `नमस्ते ${member.name || ''} ${title}! 😊 मैं *भारती* बोल रही हूँ।\n\nआप मुझसे सीधे अपनी भाषा में बात कर सकते हैं या नीचे दिए गए नंबर (*1–14*) लिखकर कोई भी काम करवा सकते हैं:\n\n${listLines}\n\nबताइए सर, अभी क्या काम करना है?`;
  }
  return `जी ${member.name || ''} ${title}, ये रहे वो सारे काम जो मैं आपके लिए अभी यहीं WhatsApp से कर सकती हूँ:\n\n${listLines}\n\nआप बस *नंबर (1–14)* लिखें या सीधे बोल दें (जैसे: _"कल क्लास बंद रहेगी"_, _"Enquiry दिखाओ"_, _"Rahul का PDF खोल दो"_) — मैं खुद समझकर कन्फ़र्म करूँगी। 😊`;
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

async function inferStaffIntentWithGemini({ message, history, member }) {
  const key = String(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim().replace(/[\r\n\t'"`]/g, '');
  if (!key) return null;
  const histTxt = (history || []).slice(-10).map((m) => `${m.sender === 'user' ? member.name : 'Bharti'}: ${m.text}`).join('\n');
  const prompt = `Tum "Bharti" ho — Bal Bharti Coaching Centre (BBCC) ki ek samajhdar, natural, human WhatsApp assistant.
Samne wale ${member.role} (${member.name}) ne yeh message bheja hai:
"${message}"

Pichli baatcheet (is chat ka context yaad rakho aur isi ke hisaab se samjho):
${histTxt || 'Koi pichli baat nahi'}

Identify karo ki unhe kya kaam karwana hai. Sirf valid JSON object do (bina markdown ke):
{
  "action": "chat" | "menu" | "student_list" | "due_list" | "enquiries_list" | "class_off_on" | "new_admission" | "unlock_pdf" | "block_student" | "unblock_student" | "fee_update" | "raw_data" | "send_bill" | "post_notice" | "due_reminder" | "group_schedule" | "add_link" | "test_sms",
  "day": "today" | "tomorrow" (sirf class_off_on ke liye, default "today", agar kal/tomorrow bola ho to "tomorrow"),
  "status": "off" | "on" (sirf class_off_on ke liye, agar band/chutti/off bola ho to "off"),
  "scope": "all" | "specific" | "" (sirf class_off_on ke liye — agar clear nahi hai ki all batch ya ek batch to "" rakho),
  "batchQuery": "batch name if mentioned else ''",
  "studentQuery": "student name/roll/phone if mentioned else ''",
  "bookQuery": "book/series/pdf name if mentioned else ''",
  "amount": "number if fee_update mentioned else ''",
  "noticeTitle": "short title if post_notice else ''",
  "noticeBody": "notice message if post_notice else ''",
  "linkTitle": "link title if add_link else ''",
  "linkUrl": "url if add_link else ''",
  "times": ["09:00"] or [],
  "humanReply": "Agar action 'chat' hai to pichli baatcheet ke hisaab se natural, warm, human Hindi/Hinglish mein jawab likho. Bilkul bot/template jaisa mat likhna!"
}`;
  for (const model of [(process.env.GEMINI_MODEL || '').trim(), 'gemini-2.5-flash', 'gemini-2.0-flash'].filter(Boolean)) {
    try {
      const ac = new AbortController();
      const tm = setTimeout(() => ac.abort(), 9000);
      const body = { contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { temperature: 0.35, maxOutputTokens: 420 } };
      if (model.includes('2.5')) body.generationConfig.thinkingConfig = { thinkingBudget: 0 };
      const resp = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: ac.signal
      });
      clearTimeout(tm);
      if (!resp.ok) continue;
      const d = await resp.json();
      const raw = (d?.candidates?.[0]?.content?.parts || []).filter((p) => !p.thought && p.text).map((p) => p.text).join('\n');
      const s = raw.indexOf('{'), e = raw.lastIndexOf('}');
      if (s >= 0 && e > s) return JSON.parse(raw.slice(s, e + 1));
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
  const rawCfg = await db.get('settings', 'openwa_staff_access').catch(() => null);
  const cfg = normalizeWaStaffConfig(rawCfg || {});
  const member = resolveWaStaffMember(cfg, ph);
  if (!member) return { handled: false };

  const msg = String(text || '').trim();
  const low = msg.toLowerCase();
  const sendReply = async (replyText) => {
    const fb = await getOpenWaDbFallback();
    await openwa.sendOpenWaText({ to: jid, text: replyText }, fb);
  };

  if (/^(hi|hii|hlo|hello|hey|namaste|pranam|bharti|bharti\s*ji|hi\s*bharti|hello\s*bharti|नमस्ते|प्रणाम|भारती)$/i.test(low)) {
    pendingSessions.delete(ph);
    await sendReply(buildHumanGreeting(member, false));
    return { handled: true };
  }
  if (/^(menu|list|help|start|0|लिस्ट|मेनू|list dikhao|लिस्ट दिखाओ|all list|kam ki list)$/i.test(low)) {
    pendingSessions.delete(ph);
    await sendReply(buildHumanGreeting(member, true));
    return { handled: true };
  }

  // Admin / Director quick ON / OFF reply for Daily Class Group Schedule
  if ((member.role === 'admin' || member.role === 'director') && /^(on|off|class\s*on|class\s*off|क्लास\s*ऑन|क्लास\s*ऑफ|aaj\s*class\s*(on|off)(\s*hai)?)$/i.test(low)) {
    const isOff = /off|ऑफ|बंद/i.test(low);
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
        await db.update('wa_class_schedules', target.id, {
          todayStatus: nextStatus,
          todayStatusDate: ist.date,
          confirmedBy: `${member.name || member.role.toUpperCase()} (${member.role})`
        });
        if (typeof runOpenWaAutomationTick === 'function') {
          runOpenWaAutomationTick().catch(() => { });
        }
        const whoLabel = `${member.name || (member.role === 'director' ? 'Director' : 'Admin')} Sir`;
        const bothPhones = getAdminDirectorPhones(cfg);
        const fb = await getOpenWaDbFallback();
        const notifyBothTxt = nextStatus === 'on'
          ? `✅ *Class ON Confirmed (${ist.date})*\n\n*${whoLabel}* ने आज की *${target.batchName}* (${target.classTime}) की क्लास *ON* कन्फ़र्म कर दी है।\nअब *"${target.groupName}"* में रिमाइंडर अपने-आप चला जाएगा।`
          : `🚫 *Class OFF Confirmed (${ist.date})*\n\n*${whoLabel}* ने आज की *${target.batchName}* (${target.classTime}) की क्लास *OFF (अवकाश)* कन्फ़र्म कर दी है।\n*"${target.groupName}"* में अवकाश सूचना भेजी जा रही है।`;
        for (const tp of bothPhones) {
          await openwa.sendOpenWaText({ to: tp, text: notifyBothTxt }, fb).catch(() => { });
        }
        if (!bothPhones.includes(ph)) {
          await sendReply(notifyBothTxt);
        }
        return { handled: true };
      }
    }
  }

  const sess = pendingSessions.get(ph);
  if (sess && (Date.now() - sess.ts) < 5 * 60 * 1000) {
    if (/^(cancel|band|ruko|exit|छोड़ो|रहने दो)$/i.test(low)) {
      pendingSessions.delete(ph);
      await sendReply('ठीक है सर, मैंने इसे रोक दिया है। जब भी ज़रूरत हो बताइएगा। 😊');
      return { handled: true };
    }
    pendingSessions.delete(ph);
    if (sess.action === 'class_off_on_scope') {
      if (/^(a|1|all|sab|sabhi|सभी|सब)$/i.test(low)) {
        return await executeClassOffOn({ day: sess.day, status: sess.status, scope: 'all', batchQuery: '' });
      }
      if (/^(b|2|one|single|specific|ek|एक|alag|अलग)$/i.test(low)) {
        return await executeClassOffOn({ day: sess.day, status: sess.status, scope: 'specific', batchQuery: '' });
      }
      return await executeClassOffOn({ day: sess.day, status: sess.status, scope: 'specific', batchQuery: msg });
    }
    if (sess.action === 'class_off_on_pick') {
      return await executeClassOffOn({ day: sess.day, status: sess.status, scope: 'pick', batchQuery: msg, schedules: sess.schedules });
    }
    if (sess.action === 'new_admission') return await executeNewAdmission(msg);
    if (sess.action === 'unlock_pdf') return await executeUnlockPdf(msg);
    if (sess.action === 'block_student') return await executeBlockStudent(msg, !/unblock|active|खोल/i.test(low));
    if (sess.action === 'fee_update') return await executeFeeUpdate(msg);
    if (sess.action === 'raw_data') return await executeRawData(msg);
    if (sess.action === 'due_reminder') return await executeDueReminder(msg);
    if (sess.action === 'group_schedule') return await executeGroupSchedule(msg);
    if (sess.action === 'send_bill') return await executeSendBill(msg);
    if (sess.action === 'post_notice') return await executePostNotice(msg);
    if (sess.action === 'add_link') return await executeAddLink(msg);
  }

  async function executeStudentList(onlyDue = false) {
    if (!hasWaPerm(member, 'student_list')) {
      await sendReply('माफ़ कीजिएगा, अभी आपके नंबर पर Student List देखने की अनुमति चालू नहीं है। कृपया Admin से इसे ऑन करवा लें।');
      return { handled: true };
    }
    const users = await db.all('users');
    let students = users.filter((u) => String(u.role || '').toLowerCase() === 'student');
    if (onlyDue) students = students.filter((s) => (Number(s.offlineDueFee) || 0) > 0);
    if (!students.length) {
      await sendReply(onlyDue ? 'बढ़िया बात है! अभी किसी भी छात्र पर कोई बकाया फीस नहीं है। 😊' : 'अभी हमारे पोर्टल पर कोई Student रजिस्टर नहीं मिला।');
      return { handled: true };
    }
    const top = students.slice(0, 25);
    const lines = top.map((s, i) => `${i + 1}. ${s.name} (${s.roll || '-'}) — 📱 ${s.phone || '-'}${s.course ? ', ' + s.course : ''}${Number(s.offlineDueFee) > 0 ? `, बकाया ₹${s.offlineDueFee}` : ''}${s.status === 'inactive' ? ' [Blocked]' : ''}`);
    await sendReply(`जी बिल्कुल! अभी कुल ${students.length} ${onlyDue ? 'बकाया फीस वाले ' : ''}छात्र हैं:\n\n${lines.join('\n')}${students.length > 25 ? `\n\n(...और ${students.length - 25} छात्र पोर्टल पर हैं)` : ''}\n\nअगर इनमें से किसी का बिल भेजना हो, PDF खोलनी हो या ब्लॉक करना हो तो बस नाम बता दीजिए।`);
    return { handled: true };
  }

  async function executeNewAdmission(inputText) {
    if (!hasWaPerm(member, 'new_admission')) {
      await sendReply('माफ़ कीजिएगा, आपके नंबर पर New Admission करने की अनुमति अभी बंद है।');
      return { handled: true };
    }
    const clean = inputText.replace(/^(new\s*admission|admission|admit|नया\s*एडमिशन)\s*[:\-]?\s*/i, '').trim();
    const parts = clean.split(/[,|\n]+/).map((x) => x.trim()).filter(Boolean);
    const phMatch = clean.match(/(?:\+?91[\s-]?)?([6-9]\d{9})/);
    const phoneNum = phMatch ? phMatch[1] : '';
    const nonPhone = parts.filter((p) => !/^\+?91?[\s-]?[6-9]\d{9}$/.test(p.replace(/[^\d+]/g, '')));
    const name = (nonPhone[0] || '').replace(/^(name|नाम)\s*[:=-]?\s*/i, '').trim();
    const fatherName = (nonPhone[1] || 'Guardian').replace(/^(father|पिता)\s*[:=-]?\s*/i, '').trim();
    const course = (nonPhone[2] || 'BBCC').replace(/^(course|class|कोर्स)\s*[:=-]?\s*/i, '').trim();
    const address = (nonPhone[3] || 'Madhubani').replace(/^(address|पता)\s*[:=-]?\s*/i, '').trim();

    if (!name || !/^\d{10}$/.test(phoneNum)) {
      pendingSessions.set(ph, { action: 'new_admission', ts: Date.now() });
      await sendReply('जी बिल्कुल, मैं अभी नया एडमिशन कर देती हूँ! 😊\nबस मुझे उस छात्र का *नाम, पिता का नाम, 10-अंक का मोबाइल नंबर, कोर्स और पता* एक साथ लिखकर भेज दीजिए।\n\nजैसे: _Amit Kumar, Suresh Yadav, 9876543210, 10th Crash, Madhubani_');
      return { handled: true };
    }
    const users = await db.all('users');
    if (users.some((u) => cleanPhone10(u.phone) === phoneNum)) {
      await sendReply(`अरे, यह मोबाइल नंबर (${phoneNum}) तो पहले से ही किसी छात्र के नाम पर दर्ज है! कृपया दूसरा नंबर बताइएगा।`);
      return { handled: true };
    }
    const { seq, roll } = await nextRoll();
    const refCode = await makeUniqueReferralCode();
    const defaultPw = phoneNum.slice(-6);
    const stuDoc = {
      id: uid(), role: 'student', seq, roll,
      name: name.slice(0, 80), fatherName: fatherName.slice(0, 80), phone: phoneNum, email: '',
      course: course.slice(0, 80), address: address.slice(0, 200), passHash: await hash(defaultPw),
      status: 'active', unlockedLibrary: [], unlockedSeries: [],
      bbccCoins: 20, bbccGift20Given: true, referralCode: refCode, referredBy: '',
      createdAt: new Date().toISOString()
    };
    await db.insert('users', stuDoc);
    await sendReply(`बधाई हो! *${stuDoc.name}* का एडमिशन पूरा हो गया है। 🎉\n\nउनका नया Roll No. *${stuDoc.roll}* है (कोर्स: ${stuDoc.course}, मोबाइल: ${stuDoc.phone})। मैंने लॉगिन के लिए उनका डिफ़ॉल्ट पासवर्ड \`${defaultPw}\` सेट कर दिया है और स्वागत के तौर पर 20 BBCC Coins भी दे दिए हैं।`);
    return { handled: true };
  }

  async function executeUnlockPdf(inputText) {
    if (!hasWaPerm(member, 'unlock_pdf')) {
      await sendReply('माफ़ कीजिएगा, आपके नंबर पर PDF या Series अनलॉक करने की अनुमति नहीं है।');
      return { handled: true };
    }
    const [books, seriesList, users] = await Promise.all([db.all('library'), db.all('series'), db.all('users')]);
    const clean = inputText.replace(/^(unlock|open|खोलो|अनलॉक)\s*(pdf|ebook|e-book|book|series)?\s*[:\-]?\s*/i, '').trim();
    const students = users.filter((u) => String(u.role || '').toLowerCase() === 'student');
    const phMatch = clean.match(/([6-9]\d{9})/);
    let stu = phMatch ? students.find((s) => cleanPhone10(s.phone) === phMatch[1]) : null;
    if (!stu) stu = students.find((s) => clean.toLowerCase().includes(String(s.name || '').toLowerCase()) || (s.roll && clean.toLowerCase().includes(String(s.roll).toLowerCase())));
    let matchedBook = books.find((b) => clean.toLowerCase().includes(String(b.title || '').toLowerCase()));
    let matchedSeries = seriesList.find((sr) => clean.toLowerCase().includes(String(sr.title || '').toLowerCase()));
    if (!matchedBook && !matchedSeries) {
      const tokens = clean.toLowerCase().split(/\s+/).filter((t) => t.length >= 3);
      matchedBook = books.find((b) => tokens.some((t) => String(b.title || '').toLowerCase().includes(t)));
      if (!matchedBook) matchedSeries = seriesList.find((sr) => tokens.some((t) => String(sr.title || '').toLowerCase().includes(t)));
    }
    if (!stu || (!matchedBook && !matchedSeries)) {
      pendingSessions.set(ph, { action: 'unlock_pdf', ts: Date.now() });
      const sampleItems = [...seriesList.slice(0, 4).map((x) => x.title), ...books.slice(0, 4).map((x) => x.title)].join(', ');
      await sendReply(`ज़रूर! बस मुझे साफ-साफ बता दीजिए कि *किस छात्र* (नाम या मोबाइल) के लिए *कौन-सी किताब/सीरीज़* खोलनी है?\n\nजैसे अभी लाइब्रेरी में ये उपलब्ध हैं: ${sampleItems || 'E-Library आइटम्स'}।`);
      return { handled: true };
    }
    if (matchedBook) {
      const arr = Array.isArray(stu.unlockedLibrary) ? stu.unlockedLibrary.slice() : [];
      if (!arr.includes(matchedBook.id)) arr.push(matchedBook.id);
      await db.update('users', stu.id, { unlockedLibrary: arr });
      await sendReply(`हो गया! मैंने *${stu.name}* (${stu.roll || '-'}) के लिए *"${matchedBook.title}"* अनलॉक कर दिया है। अब वे ऐप में इसे आराम से पढ़ सकते हैं। 😊`);
    } else if (matchedSeries) {
      const arr = Array.isArray(stu.unlockedSeries) ? stu.unlockedSeries.slice() : [];
      if (!arr.includes(matchedSeries.id)) arr.push(matchedSeries.id);
      await db.update('users', stu.id, { unlockedSeries: arr });
      await sendReply(`हो गया! मैंने *${stu.name}* (${stu.roll || '-'}) के लिए पूरी *"${matchedSeries.title}"* सीरीज़ खोल दी है। 😊`);
    }
    return { handled: true };
  }

  async function executeBlockStudent(inputText, shouldBlock = true) {
    if (!hasWaPerm(member, 'block_student')) {
      await sendReply('माफ़ कीजिएगा, आपके नंबर पर किसी छात्र को Block/Unblock करने की अनुमति नहीं है।');
      return { handled: true };
    }
    const clean = inputText.replace(/^(block|unblock|ब्लॉक|अनलॉक|खोलो)\s*(student|छात्र)?\s*[:\-]?\s*/i, '').trim();
    const stu = await findStudentByQuery(db, clean);
    if (!stu) {
      pendingSessions.set(ph, { action: 'block_student', ts: Date.now() });
      await sendReply('बताइए किस छात्र को Block या Unblock करना है? बस उनका नाम, Roll No. या मोबाइल नंबर लिख दीजिए।');
      return { handled: true };
    }
    await db.update('users', stu.id, { status: shouldBlock ? 'inactive' : 'active' });
    await sendReply(shouldBlock
      ? `ठीक है, मैंने *${stu.name}* (${stu.roll || stu.phone}) का अकाउंट अभी ब्लॉक कर दिया है। अब वे पोर्टल में लॉगिन नहीं कर पाएंगे।`
      : `बढ़िया! मैंने *${stu.name}* (${stu.roll || stu.phone}) का अकाउंट फिर से चालू (Active) कर दिया है।`);
    return { handled: true };
  }

  async function executeRawData(inputText) {
    if (!hasWaPerm(member, 'raw_data')) {
      await sendReply('माफ़ कीजिएगा, आपके नंबर पर Raw Data प्रोसेस करने की अनुमति नहीं है।');
      return { handled: true };
    }
    const parsed = await bharti.parseAndFormatRawStudentsWithBharti(inputText);
    if (!parsed.length) {
      pendingSessions.set(ph, { action: 'raw_data', ts: Date.now() });
      await sendReply('ठीक है, आप सभी छात्रों का रफ़ (Raw) डेटा यहाँ पेस्ट कर दीजिए — जिसमें उनका नाम, मोबाइल, एडमिशन डेट, कितना जमा किया और कितना बकाया है लिखा हो। मैं सबको साफ फॉर्मेट में सेट करके बिल बना दूँगी!');
      return { handled: true };
    }
    const previews = [];
    for (const r of parsed) {
      const id = 'wa_rec_' + r.phone;
      const doc = Object.assign({ id, updatedAt: new Date().toISOString() }, r);
      const ex = await db.get('wa_student_records', id).catch(() => null);
      if (ex) await db.update('wa_student_records', id, doc);
      else await db.insert('wa_student_records', doc);
      previews.push(`${r.name} (${r.phone}):\n${r.formattedSms}`);
      if (/send|bhej|भेज/i.test(inputText)) {
        const bill = billGen.generateBillPngBuffer(doc);
        await openwa.sendOpenWaImage({ to: r.phone, imageBuffer: bill.buffer, caption: r.formattedSms });
      }
    }
    await sendReply(`मैंने ${parsed.length} छात्रों का पूरा डेटा अच्छे से फॉर्मेट करके याद कर लिया है:\n\n${previews.slice(0, 4).join('\n\n')}${!/send|bhej|भेज/i.test(inputText) ? '\n\nअगर इन सभी को WhatsApp पर बिल फोटो भेजना हो तो बस डेटा के साथ "send" लिख दीजिए या पोर्टल से भेज दीजिएगा! 😊' : '\n\n✅ सभी को उनके WhatsApp पर Bill Photo और मैसेज भेज दिया गया है!'}`);
    return { handled: true };
  }

  async function executeDueReminder(inputText) {
    if (!hasWaPerm(member, 'due_reminder')) {
      await sendReply('माफ़ कीजिएगा, आपके नंबर पर Reminder Schedule बदलने की अनुमति नहीं है।');
      return { handled: true };
    }
    const times = [...new Set([...inputText.matchAll(/\b(\d{1,2}:\d{2})\b/g)].map((m) => {
      const [h, mn] = m[1].split(':');
      return `${h.padStart(2, '0')}:${mn}`;
    }))].slice(0, 6);
    if (!times.length) {
      pendingSessions.set(ph, { action: 'due_reminder', ts: Date.now() });
      await sendReply('बताइए रोज़ किस-किस समय पर बकाया फीस वालों को रिमाइंडर भेजना है? जैसे आप लिख सकते हैं: _09:00, 18:00 daily_');
      return { handled: true };
    }
    const cur = await getDueScheduleConfig();
    const freq = /week/i.test(inputText) ? 'weekly' : (/2\s*day/i.test(inputText) ? 'every_2_days' : 'daily');
    await db.update('settings', 'openwa_due_schedule', Object.assign({}, cur, { enabled: true, times, frequency: freq, updatedAt: new Date().toISOString() }));
    await sendReply(`बिल्कुल सर! मैंने रोज़ *${times.join(', ')}* (${freq}) पर बकाया फीस का ऑटो-रिमाइंडर चालू कर दिया है। अब वेबसाइट खुली हो या बंद, तय समय पर सबको अपने-आप WhatsApp चला जाएगा। 👍`);
    return { handled: true };
  }

  async function executeGroupSchedule(inputText) {
    if (!hasWaPerm(member, 'group_schedule')) {
      await sendReply('माफ़ कीजिएगा, आपके नंबर पर Group/Community में Schedule लगाने की अनुमति नहीं है।');
      return { handled: true };
    }
    const waData = await openwa.getWaChatsAndGroups();
    const groups = waData.groups || [];
    const timeMatch = inputText.match(/\b(\d{1,2}:\d{2})\b/);
    const matchedGroup = groups.find((g) => inputText.toLowerCase().includes(String(g.name || '').toLowerCase()));
    if (!matchedGroup || !timeMatch) {
      pendingSessions.set(ph, { action: 'group_schedule', ts: Date.now() });
      const grpNames = groups.slice(0, 8).map((g) => g.name).join(', ');
      await sendReply(`किस ग्रुप या कम्युनिटी में किस समय (HH:MM) क्या संदेश भेजना है? मुझे एक लाइन में बता दीजिए (जैसे: _${groups[0]?.name || 'BBCC Group'} mein 08:30 baje likho: Aaj test hoga_)।\n\nआपके कनेक्टेड ग्रुप्स: ${grpNames || 'अभी कोई ग्रुप लोड नहीं हुआ'}`);
      return { handled: true };
    }
    const [hh, mm] = timeMatch[1].split(':');
    const dailyTime = `${hh.padStart(2, '0')}:${mm}`;
    const msgPart = inputText.split(/likho|message|msg|send|[:\-]/i).slice(1).join(' ').trim() || inputText;
    const doc = {
      id: 'wac_' + uid(), title: `WA: ${matchedGroup.name}`, template: msgPart.slice(0, 1800),
      scheduleType: 'daily', runAt: '', dailyTime, recipients: [{ jid: matchedGroup.id, name: matchedGroup.name }],
      status: 'daily_active', sentCount: 0, failedCount: 0, lastRunDate: '', lastRunAt: '',
      byName: member.name || 'Admin', createdAt: new Date().toISOString()
    };
    await db.insert('wa_campaigns', doc);
    await sendReply(`हो गया! अब हर रोज़ *${dailyTime}* बजे *"${matchedGroup.name}"* में यह संदेश अपने-आप चला जाएगा:\n"${doc.template}"`);
    return { handled: true };
  }

  async function executeSendBill(inputText) {
    if (!hasWaPerm(member, 'send_bill')) {
      await sendReply('माफ़ कीजिएगा, आपके नंबर पर Bill Photo भेजने की अनुमति नहीं है।');
      return { handled: true };
    }
    const clean = inputText.replace(/(bill|receipt|rasid|बिल|रसीद|bhejo|send|ko|ka|for)/gi, ' ').trim();
    const stu = await findStudentByQuery(db, clean);
    const rawRecs = await db.all('wa_student_records').catch(() => []);
    const waRec = stu ? rawRecs.find((r) => cleanPhone10(r.phone) === cleanPhone10(stu.phone)) : rawRecs.find((r) => clean.toLowerCase().includes(String(r.name || '').toLowerCase()) || clean.includes(r.phone));
    const targetPhone = (waRec && waRec.phone) || (stu && cleanPhone10(stu.phone)) || '';
    if (!targetPhone || !/^\d{10}$/.test(targetPhone)) {
      pendingSessions.set(ph, { action: 'send_bill', ts: Date.now() });
      await sendReply('बताइए किस छात्र को उनका Bill Photo भेजना है? बस उनका नाम, Roll No. या मोबाइल नंबर बता दीजिए।');
      return { handled: true };
    }
    const allPays = await db.all('payments').catch(() => []);
    const stuPays = stu ? allPays.filter((p) => p.userId === stu.id && p.status === 'paid').slice(-8) : [];
    const billData = {
      name: (waRec && waRec.name) || (stu && stu.name) || 'Student',
      roll: (waRec && waRec.roll) || (stu && stu.roll) || '-',
      course: (waRec && waRec.course) || (stu && stu.course) || 'BBCC',
      phone: targetPhone,
      admissionDate: (waRec && waRec.admissionDate) || (stu && String(stu.createdAt || '').slice(0, 10)) || '-',
      paymentHistory: (waRec && waRec.paymentHistory && waRec.paymentHistory.length) ? waRec.paymentHistory : stuPays.map((p) => `${String(p.paidAt || p.createdAt).slice(0, 10)}: RS. ${p.amount}`),
      totalPaid: (waRec && waRec.totalPaid) || stuPays.reduce((a, b) => a + (Number(b.amount) || 0), 0),
      due: (waRec && waRec.due) ?? (stu ? Number(stu.offlineDueFee) || 0 : 0)
    };
    const png = billGen.generateBillPngBuffer(billData);
    await openwa.sendOpenWaImage({ to: targetPhone, imageBuffer: png.buffer, caption: `नमस्ते ${billData.name} जी 🙏, आपका BBCC Official Fee Bill यहाँ संलग्न है।` });
    await sendReply(`जी, मैंने *${billData.name}* (${targetPhone}) के WhatsApp पर BBCC Logo वाला Official Bill Photo भेज दिया है! ✅`);
    return { handled: true };
  }

  async function executeEnquiriesList() {
    if (!hasWaPerm(member, 'enquiries_list')) {
      await sendReply('माफ़ कीजिएगा, आपके नंबर पर Enquiries देखने की अनुमति नहीं है।');
      return { handled: true };
    }
    const list = (await db.all('enquiries').catch(() => [])).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    if (!list.length) {
      await sendReply('अभी पोर्टल पर कोई Enquiry दर्ज नहीं है। 📩');
      return { handled: true };
    }
    const top = list.slice(0, 10);
    const lines = top.map((e, i) => `*${i + 1}. ${e.name}* — 📱 ${e.phone || '-'}\n   📚 ${e.studentClass || 'BBCC'} | 💬 ${e.message || '-'}`);
    await sendReply(`📩 *ताज़ा Enquiries (कुल ${list.length}):*\n\n${lines.join('\n\n')}\n\nअगर इनमें से किसी का एडमिशन करना हो तो नंबर *4* लिखें या नाम/डिटेल भेजें!`);
    return { handled: true };
  }

  async function executeClassOffOn({ day = 'today', status = 'off', scope = '', batchQuery = '', schedules = null }) {
    if (!hasWaPerm(member, 'class_off_on')) {
      await sendReply('माफ़ कीजिएगा, आपके नंबर पर Class ON/OFF बदलने की अनुमति नहीं है।');
      return { handled: true };
    }
    const list = schedules || (await db.all('wa_class_schedules').catch(() => [])).filter((x) => x.enabled !== false);
    if (!list.length) {
      await sendReply('अभी कोई Daily Class Schedule सेट नहीं है। कृपया पोर्टल के OpenWA → Class Alert टैब में जाकर कम से कम एक बैच सेट करें।');
      return { handled: true };
    }
    const ist = getIstNowParts();
    const targetDate = day === 'tomorrow'
      ? new Date(Date.now() + 24 * 60 * 60 * 1000 + 5.5 * 3600 * 1000).toISOString().slice(0, 10)
      : ist.date;
    const dayLabel = day === 'tomorrow' ? `कल (${targetDate})` : `आज (${targetDate})`;
    const stLabel = status === 'on' ? 'ON (कक्षा चलेगी)' : 'OFF (अवकाश / बंद)';

    // Step 1: If scope not chosen yet and no batchQuery -> ask A (All) vs B (Specific)
    if (!scope && !batchQuery) {
      pendingSessions.set(ph, { action: 'class_off_on_scope', day, status, ts: Date.now() });
      await sendReply(`जी सर, आपने *${dayLabel}* की क्लास *${stLabel}* के लिए कहा है।\n\nकृपया कोड लिखकर कन्फ़र्म करें:\n*A* (या *1*) — सभी Batches (All Batches)\n*B* (या *2*) — सिर्फ कोई एक Batch चुनें\n\n_(या रद्द करने के लिए Cancel लिखें)_`);
      return { handled: true };
    }

    let targets = [];
    if (scope === 'all') {
      targets = list;
    } else {
      const q = String(batchQuery || '').trim();
      if (/^\d+$/.test(q) && Number(q) >= 1 && Number(q) <= list.length) {
        targets = [list[Number(q) - 1]];
      } else if (q) {
        const ql = q.toLowerCase();
        targets = list.filter((x) => String(x.batchName || '').toLowerCase().includes(ql) || String(x.groupName || '').toLowerCase().includes(ql));
      }
      if (!targets.length) {
        pendingSessions.set(ph, { action: 'class_off_on_pick', day, status, schedules: list, ts: Date.now() });
        const opts = list.map((x, i) => `*${i + 1}.* ${x.batchName} (${typeof format12hTime === 'function' ? format12hTime(x.classTime) : x.classTime}) — ${x.groupName}`).join('\n');
        await sendReply(`किस Batch के लिए *${dayLabel}* को *${stLabel}* करना है? नंबर लिखकर रिप्लाई करें:\n\n${opts}`);
        return { handled: true };
      }
    }

    const fb = await getOpenWaDbFallback();
    const whoLabel = `${member.name || (member.role === 'director' ? 'Director' : 'Admin')} Sir`;
    for (const cs of targets) {
      if (day === 'today') {
        await db.update('wa_class_schedules', cs.id, {
          todayStatus: status,
          todayStatusDate: targetDate,
          ...(status === 'off' ? { offSentDate: targetDate } : {}),
          confirmedBy: `${member.name || member.role.toUpperCase()} (${member.role})`
        });
      }
      const msgTpl = status === 'off'
        ? (cs.offTemplate || DEFAULT_CLASS_OFF_TEMPLATE)
        : (cs.onTemplate || DEFAULT_CLASS_ON_TEMPLATE);
      const grpTxt = typeof renderClassTemplate === 'function'
        ? renderClassTemplate(msgTpl, cs, targetDate)
        : `📢 सूचना: ${dayLabel} की ${cs.batchName} क्लास ${stLabel} रहेगी।`;
      await openwa.sendOpenWaText({ to: cs.groupJid, text: grpTxt }, fb).catch(() => { });
    }
    if (day === 'today' && typeof runOpenWaAutomationTick === 'function') {
      runOpenWaAutomationTick().catch(() => { });
    }

    const batchNames = targets.map((x) => `${x.batchName} (${x.groupName})`).join(', ');
    const bothPhones = getAdminDirectorPhones(cfg);
    const confirmBoth = status === 'off'
      ? `🚫 *Class OFF Confirmed (${dayLabel})*\n\n*${whoLabel}* ने *${batchNames}* के लिए ${dayLabel} की क्लास *OFF (अवकाश)* कन्फ़र्म कर दी है और ग्रुप में सूचना भेज दी गई है।`
      : `✅ *Class ON Confirmed (${dayLabel})*\n\n*${whoLabel}* ने *${batchNames}* के लिए ${dayLabel} की क्लास *ON* कन्फ़र्म कर दी है और ग्रुप में सूचना भेज दी गई है।`;
    for (const tp of bothPhones) {
      await openwa.sendOpenWaText({ to: tp, text: confirmBoth }, fb).catch(() => { });
    }
    if (!bothPhones.includes(ph)) await sendReply(confirmBoth);
    return { handled: true };
  }

  async function executeFeeUpdate(inputText) {
    if (!hasWaPerm(member, 'fee_update')) {
      await sendReply('माफ़ कीजिएगा, आपके नंबर पर Fee/Due Update करने की अनुमति नहीं है।');
      return { handled: true };
    }
    const clean = inputText.replace(/^(fee|due|fees|फीस|बकाया|update)\s*[:\-]?\s*/i, '').trim();
    const amtMatch = clean.match(/\b(\d{1,6})\b/);
    const stu = await findStudentByQuery(db, clean.replace(/\b\d{1,6}\b/g, ' ').replace(/(due|fee|fees|karo|set|clear|zero|rs|₹)/gi, ' ').trim());
    const zeroAsked = /\b(0|zero|clear|nil|paid|जमा|खत्म)\b/i.test(clean);
    const newDue = zeroAsked && !amtMatch ? 0 : (amtMatch ? Number(amtMatch[1]) : null);
    if (!stu || newDue === null || Number.isNaN(newDue)) {
      pendingSessions.set(ph, { action: 'fee_update', ts: Date.now() });
      await sendReply('बताइए किस छात्र की बकाया फीस (Due) अपडेट करनी है और कितनी रखनी है?\n\nजैसे: _Rahul Kumar 500_ या _9876543210 0 (फीस जमा हो गई)_');
      return { handled: true };
    }
    await db.update('users', stu.id, { offlineDueFee: newDue });
    await sendReply(`हो गया सर! *${stu.name}* (${stu.roll || stu.phone}) की बकाया फीस (Due) अब *₹${newDue}* अपडेट कर दी गई है। ✅`);
    return { handled: true };
  }

  async function executePostNotice(inputText) {
    if (!hasWaPerm(member, 'post_notice')) {
      await sendReply('माफ़ कीजिएगा, आपके नंबर पर Notice/Alert भेजने की अनुमति नहीं है।');
      return { handled: true };
    }
    const clean = inputText.replace(/^(notice|alert|announcement|नोटिस|सूचना)\s*[:\-]?\s*/i, '').trim();
    if (clean.length < 4) {
      pendingSessions.set(ph, { action: 'post_notice', ts: Date.now() });
      await sendReply('बताइए छात्रों के लिए क्या Notice / High Alert डालना है? बस संदेश लिखकर भेज दीजिए — मैं सभी छात्रों के ऐप पर भेज दूँगी। 📢');
      return { handled: true };
    }
    const title = '📢 BBCC आवश्यक सूचना';
    if (typeof dispatchPushToSubs === 'function') {
      await dispatchPushToSubs(
        (s) => s.role === 'student' || s.role === 'guest' || !s.userId,
        { title, body: clean.slice(0, 300), icon: '/icons/icon-192.png?v=3', badge: '/icons/icon-192.png?v=3', url: '/#/dash' }
      ).catch(() => { });
    }
    if (typeof emitDbChange === 'function') {
      emitDbChange('push_alert', { target: 'all', title, body: clean.slice(0, 300), url: '/#/dash', byName: member.name || 'Admin' });
    }
    await sendReply(`बिल्कुल सर! यह Notice सभी छात्रों के पोर्टल और ऐप पर High Alert के रूप में भेज दिया गया है ✅:\n\n*"${clean.slice(0, 300)}"*`);
    return { handled: true };
  }

  async function executeAddLink(inputText) {
    if (!hasWaPerm(member, 'add_link')) {
      await sendReply('माफ़ कीजिएगा, आपके नंबर पर Useful Link जोड़ने की अनुमति नहीं है।');
      return { handled: true };
    }
    const urlMatch = inputText.match(/https?:\/\/[^\s]+/i);
    if (!urlMatch) {
      pendingSessions.set(ph, { action: 'add_link', ts: Date.now() });
      await sendReply('बताइए Student Useful Links में कौन-सा लिंक जोड़ना है? बस नाम और URL एक साथ लिख दें:\n\nजैसे: _Bihar Board Official https://biharboardonline.bihar.gov.in_');
      return { handled: true };
    }
    const url = urlMatch[0];
    const title = inputText.replace(url, '').replace(/^(link|add\s*link|लिंक)\s*[:\-]?\s*/i, '').trim() || 'Important Link';
    const doc = {
      id: 'lnk_' + uid(), title: title.slice(0, 120), url, category: 'Important', description: 'Added via WhatsApp',
      byName: member.name || 'Admin', byRole: member.role || 'admin', byId: 'wa_' + ph, createdAt: new Date().toISOString()
    };
    await db.insert('useful_links', doc);
    if (typeof emitDbChange === 'function') emitDbChange('useful_links', { id: doc.id, title: doc.title });
    await sendReply(`हो गया सर! *"${doc.title}"* (${doc.url}) Student Portal के Useful Links टैब में जुड़ गया है! 🔗✅`);
    return { handled: true };
  }

  async function executeTestSms() {
    if (!hasWaPerm(member, 'test_sms')) {
      await sendReply('माफ़ कीजिएगा, आपके नंबर पर Test SMS भेजने की अनुमति नहीं है।');
      return { handled: true };
    }
    const ist = getIstNowParts();
    const fb = await getOpenWaDbFallback();
    const bothPhones = getAdminDirectorPhones(cfg);
    const txt = `✅ *BBCC Test SMS (${ist.date} ${ist.time} IST)*\n\nनमस्ते सर! *${member.name || member.role}* के कहने पर BHARTI द्वारा यह Test SMS भेजा गया है। कनेक्शन 100% चालू है! 🚀`;
    let sent = 0;
    for (const tp of bothPhones) {
      const r = await openwa.sendOpenWaText({ to: tp, text: txt }, fb).catch(() => ({ ok: false }));
      if (r && r.ok) sent++;
    }
    if (!bothPhones.includes(ph)) await sendReply(`Test SMS ${sent}/${bothPhones.length} नंबरों (Admin व Director) पर भेज दिया गया है ✅`);
    return { handled: true };
  }

  // Numbered shortcut (1..14)
  if (/^(1[0-4]|[1-9])$/.test(msg)) {
    const map = {
      '1': 'student_list', '2': 'enquiries_list', '3': 'class_off_on', '4': 'new_admission',
      '5': 'unlock_pdf', '6': 'block_student', '7': 'fee_update', '8': 'raw_data',
      '9': 'send_bill', '10': 'post_notice', '11': 'due_reminder', '12': 'group_schedule',
      '13': 'add_link', '14': 'test_sms'
    };
    const chosen = map[msg];
    if (chosen === 'student_list') return await executeStudentList(false);
    if (chosen === 'enquiries_list') return await executeEnquiriesList();
    if (chosen === 'class_off_on') return await executeClassOffOn({ day: 'today', status: 'off', scope: '', batchQuery: '' });
    if (chosen === 'new_admission') return await executeNewAdmission('');
    if (chosen === 'unlock_pdf') return await executeUnlockPdf('');
    if (chosen === 'block_student') return await executeBlockStudent('', true);
    if (chosen === 'fee_update') return await executeFeeUpdate('');
    if (chosen === 'raw_data') return await executeRawData('');
    if (chosen === 'send_bill') return await executeSendBill('');
    if (chosen === 'post_notice') return await executePostNotice('');
    if (chosen === 'due_reminder') return await executeDueReminder('');
    if (chosen === 'group_schedule') return await executeGroupSchedule('');
    if (chosen === 'add_link') return await executeAddLink('');
    if (chosen === 'test_sms') return await executeTestSms();
  }

  // Fast deterministic checks
  if (/(student|due|छात्र|बकाया).{0,20}(list|सूची|dikhao|do|bhejo|बताओ)/i.test(low)) return await executeStudentList(/due|बकाया|fee/i.test(low));
  if (/(enquir|पूछताछ|इनक्वायरी).{0,25}(list|dikhao|batao|bhejo|देख|बता)/i.test(low)) return await executeEnquiriesList();
  if (/(kal|tomorrow|aaj|today|आज|कल).{0,25}(class|batch|क्लास|बैच).{0,20}(off|band|chutti|close|on|शुरू|बंद|छुट्टी)/i.test(low) || /(class|batch|क्लास).{0,20}(kal|tomorrow|aaj|today).{0,20}(off|band|on|बंद)/i.test(low)) {
    const day = /(kal|tomorrow|कल)/i.test(low) ? 'tomorrow' : 'today';
    const status = /\b(on|chalu|open|start|शुरू)\b/i.test(low) && !/(off|band|chutti|बंद|छुट्टी)/i.test(low) ? 'on' : 'off';
    return await executeClassOffOn({ day, status, scope: '', batchQuery: '' });
  }
  if (/(new\s*admission|admission\s*kar|नया\s*एडमिशन|admit\s*student)/i.test(low)) return await executeNewAdmission(msg);
  if (/(unlock|अनलॉक).{0,30}(pdf|ebook|e-book|book|series|नोट्स)/i.test(low) || /(pdf|ebook|series).{0,25}(unlock|अनलॉक)/i.test(low)) return await executeUnlockPdf(msg);
  if (/\b(unblock|block|ब्लॉक)\b/i.test(low)) return await executeBlockStudent(msg, !/unblock|active|खोल/i.test(low));
  if (/(reminder|रिमाइंडर).{0,25}(laga|set|लगा|baje|बजे|daily|send)/i.test(low)) return await executeDueReminder(msg);
  if (/(group|community|ग्रुप|कम्युनिटी).{0,30}(schedule|शेड्यूल|baje|बजे)/i.test(low)) return await executeGroupSchedule(msg);
  if (/(bill|receipt|रसीद|बिल).{0,20}(bhej|send|भेज)/i.test(low)) return await executeSendBill(msg);
  if (/(test\s*sms|टेस्ट\s*एसएमएस)/i.test(low)) return await executeTestSms();
  if (/paid\s*\d+|due\s*\d+/i.test(low) && /[6-9]\d{9}/.test(msg)) return await executeRawData(msg);

  // AI Human Intent + Natural Reply via Gemini Brain (with full chat history!)
  const aiIntent = await inferStaffIntentWithGemini({ message: msg, history, member });
  if (aiIntent && aiIntent.action && aiIntent.action !== 'chat') {
    if (aiIntent.action === 'menu') { await sendReply(buildHumanGreeting(member, true)); return { handled: true }; }
    if (aiIntent.action === 'student_list') return await executeStudentList(false);
    if (aiIntent.action === 'due_list') return await executeStudentList(true);
    if (aiIntent.action === 'enquiries_list') return await executeEnquiriesList();
    if (aiIntent.action === 'class_off_on') return await executeClassOffOn({ day: aiIntent.day || 'today', status: aiIntent.status || 'off', scope: aiIntent.scope || '', batchQuery: aiIntent.batchQuery || '' });
    if (aiIntent.action === 'new_admission') return await executeNewAdmission(msg);
    if (aiIntent.action === 'unlock_pdf') return await executeUnlockPdf(msg);
    if (aiIntent.action === 'block_student') return await executeBlockStudent(aiIntent.studentQuery || msg, true);
    if (aiIntent.action === 'unblock_student') return await executeBlockStudent(aiIntent.studentQuery || msg, false);
    if (aiIntent.action === 'fee_update') return await executeFeeUpdate(`${aiIntent.studentQuery || ''} ${aiIntent.amount || ''}`.trim() || msg);
    if (aiIntent.action === 'raw_data') return await executeRawData(msg);
    if (aiIntent.action === 'send_bill') return await executeSendBill(aiIntent.studentQuery || msg);
    if (aiIntent.action === 'post_notice') return await executePostNotice(aiIntent.noticeBody || aiIntent.noticeTitle || msg);
    if (aiIntent.action === 'due_reminder') return await executeDueReminder(msg);
    if (aiIntent.action === 'group_schedule') return await executeGroupSchedule(msg);
    if (aiIntent.action === 'add_link') return await executeAddLink(`${aiIntent.linkTitle || ''} ${aiIntent.linkUrl || ''}`.trim() || msg);
    if (aiIntent.action === 'test_sms') return await executeTestSms();
  }
  if (aiIntent && aiIntent.humanReply) {
    await sendReply(String(aiIntent.humanReply).trim());
    return { handled: true };
  }

  // Final human BHARTI conversation
  const site = await getSiteSettings();
  const out = await bharti.generateBhartiReply({
    message: msg,
    user: { id: 'wa_' + ph, name: member.name, role: member.role },
    db, hasContentAccess, site, history: history || [], isIndex: false,
    studentExtraContext: `यह हमारे संस्थान के ${member.role} (${member.name}) हैं। इनसे बिल्कुल असली इंसान की तरह विनम्र और अपनेपन से बात करें। अगर ये कोई काम (जैसे लिस्ट, एडमिशन, PDF खोलना, ब्लॉक, रिमाइंडर या बिल) कराना चाहें तो प्यार से स्पष्ट करें कि कैसे बोलना है।`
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
