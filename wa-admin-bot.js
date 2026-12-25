// Human-like WhatsApp Admin / Director / Staff Assistant (BHARTI) with Granular Permissions
const WA_STAFF_PERMS = [
  { key: 'student_list', num: '1', label: '🎓 Student & Due List देखें' },
  { key: 'new_admission', num: '2', label: '➕ New Admission करें' },
  { key: 'unlock_pdf', num: '3', label: '🔓 PDF / E-Book / Series Unlock करें' },
  { key: 'block_student', num: '4', label: '🚫 Student Block / Unblock करें' },
  { key: 'raw_data', num: '5', label: '🧾 Raw Data Format + Bill बनाएँ' },
  { key: 'due_reminder', num: '6', label: '⏰ Daily Due Fee Reminder सेट करें' },
  { key: 'group_schedule', num: '7', label: '📢 Group / Community में Schedule करें' },
  { key: 'send_bill', num: '8', label: '🖼️ किसी Student को Bill Photo भेजें' }
];

const pendingSessions = new Map(); // phone -> { action, data, ts }

function cleanPhone10(v) {
  const d = String(v || '').replace(/\D/g, '');
  return d.length >= 10 ? d.slice(-10) : d;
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

function buildHumanGreeting(member, showExplicitList = false) {
  const allowed = WA_STAFF_PERMS.filter((p) => hasWaPerm(member, p.key));
  const title = member.role === 'admin' || member.role === 'director' ? 'सर' : 'जी';
  if (!showExplicitList) {
    const shortCaps = allowed.map((p) => p.label.replace(/^[^\s]+\s*/, '')).slice(0, 5).join(', ');
    return `नमस्ते ${member.name || ''} ${title}! 😊 मैं भारती बोल रही हूँ।\n\nबताइए, अभी क्या काम करना है? आप मुझसे बिल्कुल आराम से अपनी भाषा में बात कर सकते हैं — जैसे ${shortCaps} या कुछ भी और। अगर आपको सारे काम की पूरी लिस्ट देखनी हो तो बस *"लिस्ट दिखाओ"* लिख दीजिएगा!`;
  }
  const listLines = allowed.map((p) => `${p.num}. ${p.label}`).join('\n');
  return `जी ${member.name || ''} ${title}, ये रहे वो सारे काम जो मैं आपके लिए अभी यहीं WhatsApp से कर सकती हूँ:\n\n${listLines}\n\nआप बस नंबर बोल दें या सीधे लिख दें कि किस छात्र/ग्रुप के लिए क्या करना है — मैं आगे का स्टेप खुद समझा दूँगी। 😊`;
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
  const histTxt = (history || []).slice(-8).map((m) => `${m.sender === 'user' ? member.name : 'Bharti'}: ${m.text}`).join('\n');
  const prompt = `Tum "Bharti" ho — Bal Bharti Coaching Centre (BBCC) ki ek samajhdar, natural, human WhatsApp assistant.
Samne wale ${member.role} (${member.name}) ne yeh message bheja hai:
"${message}"

Pichli baatcheet:
${histTxt || 'Koi pichli baat nahi'}

Identify karo ki unhe kya kaam karwana hai. Sirf valid JSON object do (bina markdown ke):
{
  "action": "chat" | "menu" | "student_list" | "due_list" | "new_admission" | "unlock_pdf" | "block_student" | "unblock_student" | "raw_data" | "due_reminder" | "group_schedule" | "send_bill",
  "studentQuery": "student name/roll/phone if mentioned else ''",
  "bookQuery": "book/series/pdf name if mentioned else ''",
  "times": ["09:00"] or [],
  "humanReply": "Agar action 'chat' hai ya koi detail missing hai (jaise admission ke liye naam/mobile nahi diya), to ek natural, warm, human Hindi/Hinglish mein jawab ya sawaal likho. Bilkul bot/template jaisa mat likhna!"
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
  getDueScheduleConfig, getIstNowParts, getOpenWaDbFallback, hasContentAccess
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

  if (/^(hi|hii|hlo|hello|hey|namaste|pranam|नमस्ते|प्रणाम)$/i.test(low)) {
    pendingSessions.delete(ph);
    await sendReply(buildHumanGreeting(member, false));
    return { handled: true };
  }
  if (/^(menu|list|help|start|0|लिस्ट|मेनू|list dikhao|लिस्ट दिखाओ)$/i.test(low)) {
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
        const [th, tm] = String(target.classTime || '00:00').split(':').map(Number);
        const minsToStart = (th * 60 + tm) - nowMin;
        const fb = await getOpenWaDbFallback();
        if (nextStatus === 'on') {
          if (minsToStart <= 0) {
            await db.update('wa_class_schedules', target.id, { todayStatus: 'on', todayStatusDate: ist.date, sent30Date: ist.date, sent10Date: ist.date });
            const runningMsg = `📢 कक्षा सूचना – PTCC + BBCC\n\nप्रिय छात्र/छात्राओं,\nआज (${ist.date}) आपकी ${target.batchName} की कक्षा अभी *चल रही है (ON)*। जो छात्र अभी तक नहीं पहुँचे हैं, कृपया तुरंत पहुँचें।\n\nस्थान: चकदह चौक, डी.एन.वाई. कॉलेज रोड, मधुबनी\nहेल्पलाइन: 9971095964\nपोर्टल: https://balbharticoachingcenter.onrender.com/`;
            await openwa.sendOpenWaText({ to: target.groupJid, text: runningMsg }, fb).catch(() => { });
            await sendReply(`जी सर! क्लास समय (${target.classTime}) शुरू हो चुका था, इसलिए मैंने *"${target.groupName}"* में *"आज क्लास चल रही है (ON)"* का रिमाइंडर तुरंत भेज दिया है। ✅`);
          } else {
            await db.update('wa_class_schedules', target.id, { todayStatus: 'on', todayStatusDate: ist.date });
            await sendReply(`जी सर! मैंने आज (${ist.date}) के लिए *${target.batchName}* (${target.classTime}) की क्लास *ON* कर दी है। ✅\nअब क्लास शुरू होने से ठीक 30 मिनट पहले और 10 मिनट पहले *"${target.groupName}"* में रिमाइंडर अपने-आप चला जाएगा!`);
          }
        } else {
          if (minsToStart <= 0) {
            await db.update('wa_class_schedules', target.id, { todayStatus: 'off', todayStatusDate: ist.date, offSentDate: ist.date });
            const lateOffMsg = `📢 अवकाश सूचना – PTCC + BBCC\n\nप्रिय छात्र/छात्राओं,\nकुछ कारणवश समय पर जवाब नहीं मिल पाया था — आज (${ist.date}) आपकी ${target.batchName} की कक्षा *बंद (OFF)* रहेगी। अगली कक्षा की सूचना शीघ्र ही दे दी जाएगी।\n\nस्थान: चकदह चौक, डी.एन.वाई. कॉलेज रोड, मधुबनी\nहेल्पलाइन: 9971095964\nपोर्टल: https://balbharticoachingcenter.onrender.com/`;
            await openwa.sendOpenWaText({ to: target.groupJid, text: lateOffMsg }, fb).catch(() => { });
            await sendReply(`जी सर! मैंने *"${target.groupName}"* में *"कुछ कारणवश जवाब नहीं मिला था, आज क्लास OFF है"* वाला नोटिस तुरंत भेज दिया है। ✅`);
          } else {
            await db.update('wa_class_schedules', target.id, { todayStatus: 'off', todayStatusDate: ist.date });
            await sendReply(`जी सर! मैंने आज (${ist.date}) के लिए *${target.batchName}* की क्लास *OFF (अवकाश)* कर दी है। ✅\n*"${target.groupName}"* में अवकाश सूचना अपने-आप भेज दी जाएगी।`);
          }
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
    if (sess.action === 'new_admission') return await executeNewAdmission(msg);
    if (sess.action === 'unlock_pdf') return await executeUnlockPdf(msg);
    if (sess.action === 'block_student') return await executeBlockStudent(msg, !/unblock|active|खोल/i.test(low));
    if (sess.action === 'raw_data') return await executeRawData(msg);
    if (sess.action === 'due_reminder') return await executeDueReminder(msg);
    if (sess.action === 'group_schedule') return await executeGroupSchedule(msg);
    if (sess.action === 'send_bill') return await executeSendBill(msg);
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

  // Numbered shortcut (1..8)
  if (/^[1-8]$/.test(msg)) {
    const map = { '1': 'student_list', '2': 'new_admission', '3': 'unlock_pdf', '4': 'block_student', '5': 'raw_data', '6': 'due_reminder', '7': 'group_schedule', '8': 'send_bill' };
    const chosen = map[msg];
    if (chosen === 'student_list') return await executeStudentList(false);
    if (chosen === 'new_admission') return await executeNewAdmission('');
    if (chosen === 'unlock_pdf') return await executeUnlockPdf('');
    if (chosen === 'block_student') return await executeBlockStudent('', true);
    if (chosen === 'raw_data') return await executeRawData('');
    if (chosen === 'due_reminder') return await executeDueReminder('');
    if (chosen === 'group_schedule') return await executeGroupSchedule('');
    if (chosen === 'send_bill') return await executeSendBill('');
  }

  // Fast deterministic checks
  if (/(student|due|छात्र|बकाया).{0,20}(list|सूची|dikhao|do|bhejo|बताओ)/i.test(low)) return await executeStudentList(/due|बकाया|fee/i.test(low));
  if (/(new\s*admission|admission\s*kar|नया\s*एडमिशन|admit\s*student)/i.test(low)) return await executeNewAdmission(msg);
  if (/(unlock|अनलॉक).{0,30}(pdf|ebook|e-book|book|series|नोट्स)/i.test(low) || /(pdf|ebook|series).{0,25}(unlock|अनलॉक)/i.test(low)) return await executeUnlockPdf(msg);
  if (/\b(unblock|block|ब्लॉक)\b/i.test(low)) return await executeBlockStudent(msg, !/unblock|active|खोल/i.test(low));
  if (/(reminder|रिमाइंडर).{0,25}(laga|set|लगा|baje|बजे|daily|send)/i.test(low)) return await executeDueReminder(msg);
  if (/(group|community|ग्रुप|कम्युनिटी).{0,30}(schedule|शेड्यूल|baje|बजे)/i.test(low)) return await executeGroupSchedule(msg);
  if (/(bill|receipt|रसीद|बिल).{0,20}(bhej|send|भेज)/i.test(low)) return await executeSendBill(msg);
  if (/paid\s*\d+|due\s*\d+/i.test(low) && /[6-9]\d{9}/.test(msg)) return await executeRawData(msg);

  // AI Human Intent + Natural Reply (no robotic fallback!)
  const aiIntent = await inferStaffIntentWithGemini({ message: msg, history, member });
  if (aiIntent && aiIntent.action && aiIntent.action !== 'chat') {
    if (aiIntent.action === 'menu') { await sendReply(buildHumanGreeting(member, true)); return { handled: true }; }
    if (aiIntent.action === 'student_list') return await executeStudentList(false);
    if (aiIntent.action === 'due_list') return await executeStudentList(true);
    if (aiIntent.action === 'new_admission') return await executeNewAdmission(msg);
    if (aiIntent.action === 'unlock_pdf') return await executeUnlockPdf(msg);
    if (aiIntent.action === 'block_student') return await executeBlockStudent(aiIntent.studentQuery || msg, true);
    if (aiIntent.action === 'unblock_student') return await executeBlockStudent(aiIntent.studentQuery || msg, false);
    if (aiIntent.action === 'raw_data') return await executeRawData(msg);
    if (aiIntent.action === 'due_reminder') return await executeDueReminder(msg);
    if (aiIntent.action === 'group_schedule') return await executeGroupSchedule(msg);
    if (aiIntent.action === 'send_bill') return await executeSendBill(aiIntent.studentQuery || msg);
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
  handleAdminWaMessage
};
