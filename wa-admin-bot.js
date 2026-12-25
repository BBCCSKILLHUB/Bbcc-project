// WhatsApp Admin / Director / Staff Command Center & Granular Permission Engine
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

const pendingSessions = new Map(); // phone -> { action, step, data, ts }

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

function buildMenuMessage(member) {
  const allowed = WA_STAFF_PERMS.filter((p) => hasWaPerm(member, p.key));
  const roleTag = String(member.role || 'STAFF').toUpperCase();
  const btns = allowed.map((p) => `*[ ${p.num} ]* ${p.label}`).join('\n');
  return `🙏 नमस्ते *${member.name || roleTag}* (${roleTag})!\nमैं *भारती (BHARTI)* हूँ — आपका BBCC WhatsApp असिस्टेंट।\n\n👇 नीचे से कोई भी काम चुनने के लिए उसका *नंबर (1-${allowed.length})* या सीधे काम लिखकर भेजें:\n\n${btns}\n\n💡 _उदाहरण:_\n• "1" या "student list do"\n• "2" या "new admission Rahul, पिता Mohan, 9876543210, 10th, Madhubani"\n• "unlock pdf Rahul ke liye Science"\n• "block 9876543210"\n• "sabko 09:00, 18:00 baje daily reminder laga do"\n• "Rahul ko bill bhejo"`;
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

  // 1. Menu / Hi trigger
  if (/^(hi|hii|hlo|hello|hey|namaste|menu|help|start|list|0|भारती|bharti)$/i.test(low)) {
    pendingSessions.delete(ph);
    await sendReply(buildMenuMessage(member));
    return { handled: true };
  }

  // 2. Check active multi-step prompt session (e.g., user typed "2" or "3" first)
  const sess = pendingSessions.get(ph);
  if (sess && (Date.now() - sess.ts) < 5 * 60 * 1000) {
    if (/^(cancel|band|ruko|exit)$/i.test(low)) {
      pendingSessions.delete(ph);
      await sendReply('ठीक है, यह काम रद्द कर दिया गया है। मेनू देखने के लिए *Hi* लिखें।');
      return { handled: true };
    }
    if (sess.action === 'new_admission') {
      pendingSessions.delete(ph);
      return await executeNewAdmission(msg);
    }
    if (sess.action === 'unlock_pdf') {
      pendingSessions.delete(ph);
      return await executeUnlockPdf(msg);
    }
    if (sess.action === 'block_student') {
      pendingSessions.delete(ph);
      return await executeBlockStudent(msg, !/unblock|active|खोल/i.test(low));
    }
    if (sess.action === 'raw_data') {
      pendingSessions.delete(ph);
      return await executeRawData(msg);
    }
    if (sess.action === 'due_reminder') {
      pendingSessions.delete(ph);
      return await executeDueReminder(msg);
    }
    if (sess.action === 'group_schedule') {
      pendingSessions.delete(ph);
      return await executeGroupSchedule(msg);
    }
    if (sess.action === 'send_bill') {
      pendingSessions.delete(ph);
      return await executeSendBill(msg);
    }
  }

  // Helper Executors
  async function executeStudentList(filterText = '') {
    if (!hasWaPerm(member, 'student_list')) {
      await sendReply('🔒 माफ़ कीजिए, आपके नंबर को *Student List* देखने की अनुमति नहीं है। Admin से अनुमति लें।');
      return { handled: true };
    }
    const users = await db.all('users');
    let students = users.filter((u) => String(u.role || '').toLowerCase() === 'student');
    const onlyDue = /due|बकाया|fee|pending/i.test(filterText);
    if (onlyDue) students = students.filter((s) => (Number(s.offlineDueFee) || 0) > 0);
    if (!students.length) {
      await sendReply(onlyDue ? '✅ अभी किसी भी छात्र पर कोई बकाया फीस नहीं है।' : '📭 अभी पोर्टल पर कोई Student दर्ज नहीं है।');
      return { handled: true };
    }
    const top = students.slice(0, 25);
    const lines = top.map((s, i) => `${i + 1}. *${s.name}* (${s.roll || '-'})\n   📱 ${s.phone || '-'} | 📚 ${s.course || '-'}${Number(s.offlineDueFee) > 0 ? ` | 💰 Due: *₹${s.offlineDueFee}*` : ''}${s.status === 'inactive' ? ' | 🚫 Blocked' : ''}`);
    await sendReply(`🎓 *${onlyDue ? 'बकाया फीस वाले Students' : 'BBCC Student List'} (${students.length})*\n\n${lines.join('\n')}${students.length > 25 ? `\n\n_...और ${students.length - 25} छात्र हैं_` : ''}`);
    return { handled: true };
  }

  async function executeNewAdmission(inputText) {
    if (!hasWaPerm(member, 'new_admission')) {
      await sendReply('🔒 आपके नंबर को *New Admission* करने की अनुमति नहीं है।');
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
      await sendReply('➕ *New Admission के लिए यह जानकारी एक मैसेज में भेजें:*\n`नाम, पिता का नाम, 10-अंक मोबाइल, कोर्स, पता`\n\n_उदाहरण:_ `Amit Kumar, Suresh Yadav, 9876543210, 10th Crash, Madhubani`');
      return { handled: true };
    }
    const users = await db.all('users');
    if (users.some((u) => cleanPhone10(u.phone) === phoneNum)) {
      await sendReply(`⚠️ यह मोबाइल नंबर (*${phoneNum}*) पहले से रजिस्टर है।`);
      return { handled: true };
    }
    const { seq, roll } = await nextRoll();
    const refCode = await makeUniqueReferralCode();
    const defaultPw = phoneNum.slice(-6);
    const stuDoc = {
      id: uid(),
      role: 'student',
      seq,
      roll,
      name: name.slice(0, 80),
      fatherName: fatherName.slice(0, 80),
      phone: phoneNum,
      email: '',
      course: course.slice(0, 80),
      address: address.slice(0, 200),
      passHash: await hash(defaultPw),
      status: 'active',
      unlockedLibrary: [],
      unlockedSeries: [],
      bbccCoins: 20,
      bbccGift20Given: true,
      referralCode: refCode,
      referredBy: '',
      createdAt: new Date().toISOString()
    };
    await db.insert('users', stuDoc);
    await sendReply(`✅ *New Admission पूरा हो गया!*\n\n• *नाम:* ${stuDoc.name}\n• *Roll No.:* ${stuDoc.roll}\n• *मोबाइल:* ${stuDoc.phone}\n• *Course:* ${stuDoc.course}\n• *Default Password:* \`${defaultPw}\`\n• *Bonus:* 🪙 20 BBCC Coins`);
    return { handled: true };
  }

  async function executeUnlockPdf(inputText) {
    if (!hasWaPerm(member, 'unlock_pdf')) {
      await sendReply('🔒 आपके नंबर को *PDF / Series Unlock* करने की अनुमति नहीं है।');
      return { handled: true };
    }
    const [books, seriesList] = await Promise.all([db.all('library'), db.all('series')]);
    const clean = inputText.replace(/^(unlock|open|खोलो|अनलॉक)\s*(pdf|ebook|e-book|book|series)?\s*[:\-]?\s*/i, '').trim();
    const users = await db.all('users');
    const students = users.filter((u) => String(u.role || '').toLowerCase() === 'student');
    const phMatch = clean.match(/([6-9]\d{9})/);
    let stu = phMatch ? students.find((s) => cleanPhone10(s.phone) === phMatch[1]) : null;
    if (!stu) {
      stu = students.find((s) => clean.toLowerCase().includes(String(s.name || '').toLowerCase()) || (s.roll && clean.toLowerCase().includes(String(s.roll).toLowerCase())));
    }
    let matchedBook = books.find((b) => clean.toLowerCase().includes(String(b.title || '').toLowerCase()));
    let matchedSeries = seriesList.find((sr) => clean.toLowerCase().includes(String(sr.title || '').toLowerCase()));
    if (!matchedBook && !matchedSeries) {
      const tokens = clean.toLowerCase().split(/\s+/).filter((t) => t.length >= 3);
      matchedBook = books.find((b) => tokens.some((t) => String(b.title || '').toLowerCase().includes(t)));
      if (!matchedBook) matchedSeries = seriesList.find((sr) => tokens.some((t) => String(sr.title || '').toLowerCase().includes(t)));
    }
    if (!stu || (!matchedBook && !matchedSeries)) {
      pendingSessions.set(ph, { action: 'unlock_pdf', ts: Date.now() });
      const sampleItems = [...seriesList.slice(0, 4).map((x) => `📁 ${x.title}`), ...books.slice(0, 5).map((x) => `📕 ${x.title}`)].join('\n');
      await sendReply(`🔓 *PDF / Series Unlock करने के लिए छात्र का नाम/मोबाइल और किताब का नाम लिखें:*\n_उदाहरण:_ \`Rahul 9876543210 ke liye Science unlock karo\`\n\n*उपलब्ध सामग्री:*\n${sampleItems || 'कोई सामग्री नहीं'}`);
      return { handled: true };
    }
    if (matchedBook) {
      const arr = Array.isArray(stu.unlockedLibrary) ? stu.unlockedLibrary.slice() : [];
      if (!arr.includes(matchedBook.id)) arr.push(matchedBook.id);
      await db.update('users', stu.id, { unlockedLibrary: arr });
      await sendReply(`🔓 *अनलॉक सफल!*\n• Student: *${stu.name}* (${stu.roll || '-'})\n• E-Book/PDF: *${matchedBook.title}*`);
    } else if (matchedSeries) {
      const arr = Array.isArray(stu.unlockedSeries) ? stu.unlockedSeries.slice() : [];
      if (!arr.includes(matchedSeries.id)) arr.push(matchedSeries.id);
      await db.update('users', stu.id, { unlockedSeries: arr });
      await sendReply(`🔓 *Series अनलॉक सफल!*\n• Student: *${stu.name}* (${stu.roll || '-'})\n• Series: *${matchedSeries.title}*`);
    }
    return { handled: true };
  }

  async function executeBlockStudent(inputText, shouldBlock = true) {
    if (!hasWaPerm(member, 'block_student')) {
      await sendReply('🔒 आपके नंबर को *Student Block / Unblock* करने की अनुमति नहीं है।');
      return { handled: true };
    }
    const clean = inputText.replace(/^(block|unblock|ब्लॉक|अनलॉक|खोलो)\s*(student|छात्र)?\s*[:\-]?\s*/i, '').trim();
    const stu = await findStudentByQuery(db, clean);
    if (!stu) {
      pendingSessions.set(ph, { action: 'block_student', ts: Date.now() });
      await sendReply('🚫 *किस छात्र को Block या Unblock करना है?*\nकृपया उसका *मोबाइल नंबर, Roll No. या नाम* लिखें (जैसे: `block 9876543210` या `unblock Rahul`)।');
      return { handled: true };
    }
    const nextStatus = shouldBlock ? 'inactive' : 'active';
    await db.update('users', stu.id, { status: nextStatus });
    await sendReply(`${shouldBlock ? '🚫 *Student Block हो गया*' : '✅ *Student Unblock (Active) हो गया*'}\n• नाम: *${stu.name}* (${stu.roll || '-'})\n• मोबाइल: ${stu.phone}`);
    return { handled: true };
  }

  async function executeRawData(inputText) {
    if (!hasWaPerm(member, 'raw_data')) {
      await sendReply('🔒 आपके नंबर को *Raw Data Format* करने की अनुमति नहीं है।');
      return { handled: true };
    }
    const parsed = await bharti.parseAndFormatRawStudentsWithBharti(inputText);
    if (!parsed.length) {
      pendingSessions.set(ph, { action: 'raw_data', ts: Date.now() });
      await sendReply('🧾 *Students का Raw Data पेस्ट करें:*\n_उदाहरण:_\n`Rahul Kumar, 9876543210, 10th, Adm 10-01-2026, Paid 500 on 15-01-2026, Due 500`');
      return { handled: true };
    }
    const fb = await getOpenWaDbFallback();
    const previews = [];
    for (const r of parsed) {
      const id = 'wa_rec_' + r.phone;
      const doc = Object.assign({ id, updatedAt: new Date().toISOString() }, r);
      const ex = await db.get('wa_student_records', id).catch(() => null);
      if (ex) await db.update('wa_student_records', id, doc);
      else await db.insert('wa_student_records', doc);
      previews.push(`✅ *${r.name}* (${r.phone})\n${r.formattedSms}`);
      if (/send|bhej|भेज/i.test(inputText)) {
        const bill = billGen.generateBillPngBuffer(doc);
        await openwa.sendOpenWaImage({ to: r.phone, imageBuffer: bill.buffer, caption: r.formattedSms });
      }
    }
    await sendReply(`🧾 *${parsed.length} Students का डेटा सेट व मेमोरी में सेव हो गया:*\n\n${previews.slice(0, 5).join('\n\n---\n\n')}${!/send|bhej|भेज/i.test(inputText) ? '\n\n💡 _इन्हें WhatsApp पर भेजने के लिए डेटा के साथ "send" लिखें या #/openwa के Raw Data टैब से एक क्लिक में भेजें।_' : ''}`);
    return { handled: true };
  }

  async function executeDueReminder(inputText) {
    if (!hasWaPerm(member, 'due_reminder')) {
      await sendReply('🔒 आपके नंबर को *Reminder Schedule* बदलने की अनुमति नहीं है।');
      return { handled: true };
    }
    const times = [...new Set([...inputText.matchAll(/\b(\d{1,2}:\d{2})\b/g)].map((m) => {
      const [h, mn] = m[1].split(':');
      return `${h.padStart(2, '0')}:${mn}`;
    }))].slice(0, 6);
    if (!times.length) {
      pendingSessions.set(ph, { action: 'due_reminder', ts: Date.now() });
      await sendReply('⏰ *Daily Due Fee Reminder का समय लिखें (24-घंटे के फॉर्मेट में):*\n_उदाहरण:_ `09:00, 18:00 daily`');
      return { handled: true };
    }
    const cur = await getDueScheduleConfig();
    const freq = /week/i.test(inputText) ? 'weekly' : (/2\s*day/i.test(inputText) ? 'every_2_days' : 'daily');
    const next = Object.assign({}, cur, { enabled: true, times, frequency: freq, updatedAt: new Date().toISOString() });
    await db.update('settings', 'openwa_due_schedule', next);
    await sendReply(`⏰ *Daily Reminder सेट हो गया!*\n• Status: ✅ Active\n• समय (IST): *${times.join(', ')}*\n• Frequency: *${freq}*\nअब वेबसाइट खुली हो या बंद, तय समय पर सभी Due छात्रों को अपने-आप WhatsApp जाएगा।`);
    return { handled: true };
  }

  async function executeGroupSchedule(inputText) {
    if (!hasWaPerm(member, 'group_schedule')) {
      await sendReply('🔒 आपके नंबर को *Group / Community Schedule* करने की अनुमति नहीं है।');
      return { handled: true };
    }
    const waData = await openwa.getWaChatsAndGroups();
    const groups = waData.groups || [];
    const timeMatch = inputText.match(/\b(\d{1,2}:\d{2})\b/);
    const matchedGroup = groups.find((g) => inputText.toLowerCase().includes(String(g.name || '').toLowerCase()));
    if (!matchedGroup || !timeMatch) {
      pendingSessions.set(ph, { action: 'group_schedule', ts: Date.now() });
      const grpNames = groups.slice(0, 8).map((g) => `• ${g.isCommunityAnnounce ? '📢 ' : '👥 '}${g.name}`).join('\n');
      await sendReply(`📢 *Group/Community Schedule के लिए Group का नाम, समय (HH:MM) और संदेश लिखें:*\n_उदाहरण:_ \`${groups[0]?.name || 'BBCC Group'} mein 08:30 baje likho: Aaj class 9 baje chalegi\`\n\n*आपके Groups / Communities:*\n${grpNames || 'कोई Group नहीं मिला'}`);
      return { handled: true };
    }
    const [hh, mm] = timeMatch[1].split(':');
    const dailyTime = `${hh.padStart(2, '0')}:${mm}`;
    const msgPart = inputText.split(/likho|message|msg|send|[:\-]/i).slice(1).join(' ').trim() || inputText;
    const doc = {
      id: 'wac_' + uid(),
      title: `WA Cmd: ${matchedGroup.name}`,
      template: msgPart.slice(0, 1800),
      scheduleType: 'daily',
      runAt: '',
      dailyTime,
      recipients: [{ jid: matchedGroup.id, name: matchedGroup.name }],
      status: 'daily_active',
      sentCount: 0,
      failedCount: 0,
      lastRunDate: '',
      lastRunAt: '',
      byName: member.name || 'Admin',
      createdAt: new Date().toISOString()
    };
    await db.insert('wa_campaigns', doc);
    await sendReply(`📢 *Group/Community Schedule सेव हो गया!*\n• Group: *${matchedGroup.name}*\n• समय (IST Daily): *${dailyTime}*\n• संदेश: ${doc.template}`);
    return { handled: true };
  }

  async function executeSendBill(inputText) {
    if (!hasWaPerm(member, 'send_bill')) {
      await sendReply('🔒 आपके नंबर को *Bill Photo* भेजने की अनुमति नहीं है।');
      return { handled: true };
    }
    const clean = inputText.replace(/(bill|receipt|rasid|बिल|रसीद|bhejo|send|ko|ka|for)/gi, ' ').trim();
    const stu = await findStudentByQuery(db, clean);
    const rawRecs = await db.all('wa_student_records').catch(() => []);
    const waRec = stu ? rawRecs.find((r) => cleanPhone10(r.phone) === cleanPhone10(stu.phone)) : rawRecs.find((r) => clean.toLowerCase().includes(String(r.name || '').toLowerCase()) || clean.includes(r.phone));
    const targetPhone = (waRec && waRec.phone) || (stu && cleanPhone10(stu.phone)) || '';
    if (!targetPhone || !/^\d{10}$/.test(targetPhone)) {
      pendingSessions.set(ph, { action: 'send_bill', ts: Date.now() });
      await sendReply('🖼️ *किस छात्र को Bill Photo भेजना है?*\nकृपया उसका *नाम, Roll No. या 10-अंक मोबाइल नंबर* लिखें (जैसे: `Rahul ko bill bhejo`)।');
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
    await openwa.sendOpenWaImage({ to: targetPhone, imageBuffer: png.buffer, caption: `🧾 *${billData.name}* — Official Fee Bill (BBCC Skill Hub)` });
    await sendReply(`✅ *${billData.name}* (${targetPhone}) के WhatsApp पर Official Bill Photo भेज दिया गया है!`);
    return { handled: true };
  }

  // 3. Numbered List Button Selection (1..8)
  if (/^[1-8]$/.test(msg)) {
    const map = { '1': 'student_list', '2': 'new_admission', '3': 'unlock_pdf', '4': 'block_student', '5': 'raw_data', '6': 'due_reminder', '7': 'group_schedule', '8': 'send_bill' };
    const chosen = map[msg];
    if (chosen === 'student_list') return await executeStudentList('');
    if (chosen === 'new_admission') return await executeNewAdmission('');
    if (chosen === 'unlock_pdf') return await executeUnlockPdf('');
    if (chosen === 'block_student') return await executeBlockStudent('', true);
    if (chosen === 'raw_data') return await executeRawData('');
    if (chosen === 'due_reminder') return await executeDueReminder('');
    if (chosen === 'group_schedule') return await executeGroupSchedule('');
    if (chosen === 'send_bill') return await executeSendBill('');
  }

  // 4. Direct Natural-Language Command Detection
  if (/(student|due|छात्र|बकाया).{0,20}(list|सूची|dikhao|do|bhejo|बताओ)/i.test(low)) return await executeStudentList(msg);
  if (/(new\s*admission|admission\s*kar|नया\s*एडमिशन|admit\s*student)/i.test(low)) return await executeNewAdmission(msg);
  if (/(unlock|अनलॉक).{0,30}(pdf|ebook|e-book|book|series|नोट्स)/i.test(low) || /(pdf|ebook|series).{0,25}(unlock|अनलॉक)/i.test(low)) return await executeUnlockPdf(msg);
  if (/\b(unblock|block|ब्लॉक)\b/i.test(low)) return await executeBlockStudent(msg, !/unblock|active|खोल/i.test(low));
  if (/(reminder|रिमाइंडर).{0,25}(laga|set|लगा|baje|बजे|daily|send)/i.test(low)) return await executeDueReminder(msg);
  if (/(group|community|ग्रुप|कम्युनिटी).{0,30}(schedule|शेड्यूल|baje|बजे)/i.test(low)) return await executeGroupSchedule(msg);
  if (/(bill|receipt|रसीद|बिल).{0,20}(bhej|send|भेज)/i.test(low)) return await executeSendBill(msg);
  if (/paid\s*\d+|due\s*\d+/i.test(low) && /[6-9]\d{9}/.test(msg)) return await executeRawData(msg);

  // 5. Fallback: Normal Human-like BHARTI conversation with Admin/Director
  const site = await getSiteSettings();
  const out = await bharti.generateBhartiReply({
    message: msg,
    user: { id: 'wa_' + ph, name: member.name, role: member.role },
    db,
    hasContentAccess,
    site,
    history: history || [],
    isIndex: false,
    studentExtraContext: `यह यूज़र हमारे संस्थान के ${member.role.toUpperCase()} (${member.name}, Mobile: ${ph}) हैं। इनसे सम्मान और अपनेपन से बात करें। अगर कोई Admin काम (list, admission, pdf unlock, block, reminder, bill) करना हो तो बताएं कि "Hi" लिखकर मेनू खोल सकते हैं या सीधे बोल सकते हैं।`
  });
  if (out && out.text) await sendReply(String(out.text).replace(/\[([^\]]+)\]\(#\/[^)]+\)/g, '$1').trim());
  return { handled: true };
}

module.exports = {
  WA_STAFF_PERMS,
  normalizeWaStaffConfig,
  handleAdminWaMessage
};
