/**
 * BHARTI Human-Like Counsellor & Study Mentor Engine for BBCC SKILL HUB
 * - Talks in the warm, authoritative persona of Bal Bharti Coaching Center's Director.
 * - Extracts & searches text from uploaded E-Library PDFs / Notes for student study help.
 * - Learns from real conversations & Teacher/Admin replies (self-training memory).
 * - Uses GEMINI_API_KEY / GOOGLE_API_KEY if configured, with a full built-in grounded fallback.
 */
const zlib = require('zlib');

const STOP_WORDS = new Set([
  'kya', 'hai', 'hain', 'ka', 'ki', 'ke', 'ko', 'se', 'me', 'mein', 'par', 'pe', 'aur', 'ya',
  'bhi', 'to', 'hi', 'ho', 'hun', 'tha', 'the', 'thi', 'kar', 'karo', 'kare', 'kaise', 'kahan',
  'kab', 'kaun', 'kyu', 'kyon', 'mujhe', 'mere', 'mera', 'meri', 'aap', 'aapka', 'sir', 'madam',
  'bharti', 'ji', 'please', 'plz', 'bataye', 'batao', 'bataiye', 'jankari', 'chahiye', 'chahie',
  'what', 'is', 'are', 'the', 'a', 'an', 'in', 'on', 'at', 'to', 'for', 'of', 'with', 'about',
  'how', 'why', 'when', 'where', 'who', 'can', 'you', 'tell', 'me', 'explain', 'give', 'and', 'or',
  'क्या', 'है', 'हैं', 'का', 'की', 'के', 'को', 'से', 'में', 'पर', 'और', 'या', 'भी', 'तो', 'ही',
  'हो', 'हूँ', 'था', 'थे', 'थी', 'कर', 'करो', 'कैसे', 'कहाँ', 'कब', 'कौन', 'क्यों', 'मुझे', 'मेरा',
  'मेरी', 'आप', 'बताएं', 'बताओ', 'बताइए', 'जानकारी', 'चाहिए', 'सर', 'मैडम', 'भारती'
]);

function tokenize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w));
}

function decodePdfLiteral(s) {
  return s
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, ' ')
    .replace(/\\t/g, ' ')
    .replace(/\\([()\\])/g, '$1')
    .replace(/\\([0-7]{1,3})/g, (_, oct) => String.fromCharCode(parseInt(oct, 8)));
}

function extractTextOperators(chunk) {
  const parts = [];
  const litRe = /\(((?:[^()\\]|\\.)*)\)/g;
  let m;
  while ((m = litRe.exec(chunk)) !== null) {
    const t = decodePdfLiteral(m[1]).replace(/[^\x20-\x7E\u0900-\u097F\s]/g, ' ').trim();
    if (t && /[A-Za-z0-9\u0900-\u097F]/.test(t)) parts.push(t);
  }
  return parts.join(' ');
}

function extractPdfText(buf) {
  if (!buf || !buf.length) return '';
  const raw = buf.toString('latin1');
  const collected = [];

  // 1. Decompress FlateDecode streams inside PDF
  const streamRe = /stream[\r\n]+([\s\S]*?)[\r\n]*endstream/g;
  let sm;
  let limit = 0;
  while ((sm = streamRe.exec(raw)) !== null && limit < 120) {
    limit++;
    const bodyStr = sm[1];
    const bodyBuf = Buffer.from(bodyStr, 'latin1');
    let txt = '';
    const INFLATE_MAX = 6 * 1024 * 1024; // zip-bomb se bachne ke liye output cap
    try {
      txt = zlib.inflateSync(bodyBuf, { maxOutputLength: INFLATE_MAX }).toString('latin1');
    } catch (e1) {
      try { txt = zlib.inflateRawSync(bodyBuf, { maxOutputLength: INFLATE_MAX }).toString('latin1'); } catch (e2) { txt = bodyStr.slice(0, 2 * 1024 * 1024); }
    }
    if (txt.includes('Tj') || txt.includes('TJ') || txt.includes('(')) {
      const opTxt = extractTextOperators(txt);
      if (opTxt) collected.push(opTxt);
    }
    if (collected.join(' ').length > 60000) break;
  }

  // 2. Fallback: scan top-level operators or ASCII strings
  if (collected.join(' ').trim().length < 40) {
    const directOps = extractTextOperators(raw);
    if (directOps) collected.push(directOps);
  }
  if (collected.join(' ').trim().length < 40) {
    const runs = raw.match(/[A-Za-z0-9][A-Za-z0-9 ,.;:?!()\/\-]{8,}/g) || [];
    const cleanRuns = runs.filter((r) => !/^(endobj|stream|endstream|FlateDecode|FontDescriptor|Type|Filter)/.test(r));
    collected.push(cleanRuns.slice(0, 180).join(' '));
  }

  return collected
    .join('\n')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 16000);
}

function extractTextFromFileBuffer(buf, mime, fileName) {
  try {
    if (!buf || !buf.length) return '';
    if (mime === 'text/plain' || /\.txt$/i.test(fileName || '')) {
      return buf.toString('utf8').replace(/\s+/g, ' ').trim().slice(0, 16000);
    }
    if (mime === 'application/pdf' || /\.pdf$/i.test(fileName || '')) {
      return extractPdfText(buf);
    }
    // Lightweight text scan for docx/xml/etc. if needed
    const str = buf.toString('utf8');
    const clean = (str.match(/[A-Za-z0-9\u0900-\u097F][A-Za-z0-9\u0900-\u097F ,.;:?!()\-]{10,}/g) || []).slice(0, 140).join(' ');
    return clean.slice(0, 8000);
  } catch (e) {
    return '';
  }
}

async function getOrExtractFileText(db, fileId) {
  if (!fileId) return '';
  const f = await db.get('files', fileId);
  if (!f) return '';
  if (typeof f.extractedText === 'string' && f.extractedText.length > 0) return f.extractedText;
  if (!f.data) return '';
  const buf = Buffer.from(f.data, 'base64');
  const txt = extractTextFromFileBuffer(buf, f.mime || '', f.name || '');
  if (txt) {
    await db.update('files', f.id, { extractedText: txt }).catch(() => { });
  }
  return txt;
}

function pickBestSnippet(text, tokens) {
  if (!text) return '';
  if (!tokens.length) return text.slice(0, 320);
  const low = text.toLowerCase();
  let bestPos = -1, bestScore = 0;
  // Slide window in 140-char jumps
  for (let i = 0; i < low.length; i += 140) {
    const win = low.slice(i, i + 380);
    let score = 0;
    for (const tk of tokens) {
      if (win.includes(tk)) score++;
    }
    if (score > bestScore) { bestScore = score; bestPos = i; }
  }
  if (bestPos < 0) return '';
  const start = Math.max(0, bestPos - 40);
  return (start > 0 ? '...' : '') + text.slice(start, start + 360).trim() + (start + 360 < text.length ? '...' : '');
}

async function searchStudyMaterials({ query, user, db, hasContentAccess }) {
  const tokens = tokenize(query);
  const [books, seriesList] = await Promise.all([db.all('library'), db.all('series')]);
  const candidates = [];

  for (const it of books) {
    const unlocked = user ? hasContentAccess(user, 'library', it) : (Number(it.price) || 0) === 0;
    let score = 0;
    const meta = `${it.title || ''} ${it.subject || ''} ${it.description || ''}`.toLowerCase();
    for (const tk of tokens) { if (meta.includes(tk)) score += 3; }

    let snippet = '';
    if (unlocked && it.fileId && user) {
      const txt = await getOrExtractFileText(db, it.fileId);
      if (txt) {
        const low = txt.toLowerCase();
        let textHits = 0;
        for (const tk of tokens) { if (low.includes(tk)) textHits += 2; }
        score += textHits;
        if (textHits > 0) snippet = pickBestSnippet(txt, tokens);
      }
    }
    if (score > 0 || (tokens.length === 0 && unlocked)) {
      candidates.push({
        kind: 'book', id: it.id, title: it.title, subject: it.subject || 'General',
        description: it.description || '', unlocked, price: Number(it.price) || 0,
        snippet, score
      });
    }
  }

  for (const sr of seriesList) {
    const unlocked = user ? hasContentAccess(user, 'series', sr) : (Number(sr.price) || 0) === 0;
    const sMeta = `${sr.title || ''} ${sr.subject || ''} ${sr.description || ''}`.toLowerCase();
    let baseScore = 0;
    for (const tk of tokens) { if (sMeta.includes(tk)) baseScore += 2; }

    for (const d of (Array.isArray(sr.days) ? sr.days : [])) {
      let score = baseScore;
      const dMeta = `${d.title || ''} ${d.fileName || ''}`.toLowerCase();
      for (const tk of tokens) { if (dMeta.includes(tk)) score += 3; }
      let snippet = '';
      if (unlocked && d.fileId && user) {
        const txt = await getOrExtractFileText(db, d.fileId);
        if (txt) {
          const low = txt.toLowerCase();
          let textHits = 0;
          for (const tk of tokens) { if (low.includes(tk)) textHits += 2; }
          score += textHits;
          if (textHits > 0) snippet = pickBestSnippet(txt, tokens);
        }
      }
      if (score > 0) {
        candidates.push({
          kind: 'series', id: sr.id, title: `${sr.title} (Day ${d.dayNo || 1}: ${d.title})`,
          subject: sr.subject || 'Series', unlocked, price: Number(sr.price) || 0,
          snippet, score
        });
      }
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates.slice(0, 3);
}

async function findLearnedMatches({ query, db }) {
  const tokens = tokenize(query);
  if (!tokens.length) return [];
  const all = await db.all('bharti_memory').catch(() => []);
  const scored = [];
  for (const m of all) {
    const kws = Array.isArray(m.keywords) ? m.keywords : tokenize(m.question);
    let hits = 0;
    for (const tk of tokens) {
      if (kws.includes(tk)) hits += 2;
      else if (String(m.question || '').toLowerCase().includes(tk)) hits += 1;
    }
    if (hits >= 2 || (tokens.length === 1 && hits >= 1)) {
      scored.push({ doc: m, hits });
    }
  }
  scored.sort((a, b) => b.hits - a.hits || (b.doc.hits || 0) - (a.doc.hits || 0));
  return scored.slice(0, 3).map((x) => x.doc);
}

async function recordLearnedMemory({ db, uid, question, answer, source = 'auto_learn' }) {
  const q = String(question || '').trim().slice(0, 300);
  const a = String(answer || '').trim().slice(0, 1200);
  if (q.length < 4 || a.length < 8) return;
  const keywords = tokenize(q).slice(0, 12);
  if (!keywords.length) return;

  const all = await db.all('bharti_memory').catch(() => []);
  const normQ = q.toLowerCase();
  const dup = all.find((x) => String(x.question || '').toLowerCase() === normQ);
  if (dup) {
    await db.update('bharti_memory', dup.id, { answer: a, hits: (dup.hits || 1) + 1, updatedAt: new Date().toISOString() }).catch(() => { });
    return;
  }
  if (all.length >= 250) {
    const oldest = all.slice().sort((x, y) => (x.hits || 1) - (y.hits || 1))[0];
    if (oldest) await db.remove('bharti_memory', oldest.id).catch(() => { });
  }
  await db.insert('bharti_memory', {
    id: 'bmem_' + uid(),
    question: q,
    keywords,
    answer: a,
    source,
    hits: 1,
    createdAt: new Date().toISOString()
  }).catch(() => { });
}

function detectLiveStaffRequest(text) {
  const t = String(text || '').toLowerCase();
  const insists = /(connect|jodo|joro|karao|karaiye|karwao|karwaiye|bulao|bulaiye|hi baat|zaroor baat|abhi baat|zabardasti|jabardasti|directly baat|direct talk|live chat|line pe|कनेक्ट|जोड़ो|कराओ|करवाओ|बुलाओ|ही बात|ज़रूर बात|सीधे बात)/i.test(t);
  if (!insists) return '';
  const wantsTeacher = /(teacher|शिक्षक|सर|sir|madam|faculty)/i.test(t);
  const wantsAdmin = /(admin|director|संतोष|santosh|प्रिंसिपल|एडमिन|डायरेक्टर)/i.test(t);
  if (wantsAdmin) return 'admin';
  if (wantsTeacher) return 'teacher';
  return '';
}

const BHARTI_SHORT_MEMORY = `# BHARTI — SHORT MEMORY (Primary Source of Truth)
Rule: हमेशा पहले सीधा और पूरा जवाब दो (answer-first). बिना भूमिका या माफ़ी के सीधे उत्तर दें। अनजान या admission/fee/certificate/complaint मामलों में Director Jagannath Sir या Admin से संपर्क करने को कहो (9971095964 | balbharticoaching.center@gmail.com).
Institute: Bal Bharti Coaching Centre (BBCC / PTCC + BBCC) & BBCC Skill Hub (Udyam: BR-20-0073701), Founder/Operator: Santosh Kumar Yadav (Santosh Sir), Site: https://balbharticoachingcenter.onrender.com/
Location: Chakdah Chowk, DNY College Road, Near Railway Station Overbridge, Madhubani - 847211 (Google Maps: "BBCC SKILL HUB Madhubani")
Classes & Boards: 1st–12th Arts & B.A.; BSEB & CBSE up to 10th only; Admissions open.
Faculty: Jagannath Sir (Director, all subjects), Santosh Sir (SST), Vikash Sir (1st–8th all subjects), Usha Ma'am (10th Hindi & Maithili).
Timings: 9th Foundation 7:00–8:30 AM | 10th Foundation 8:30–10:30 AM | 10th Crash Course (70 days, all subjects, ref ₹2199) 1:00–4:15 PM | New 9th & 10th Foundation Batch: 1st week of January (2027).
E-Library / PDFs Uploaded:
- भारतीय अर्थव्यवस्था_ संपूर्ण नोट्स (17 Dec 2026)
- क्रैश कोर्स महासंग्राम बैच MCQ & Subjective Series
- Class 10 Geography (BSEB 2027): GEO Set 1 Objective (5 units × 30 MCQs + keys) + Chapters 1(A), 1(A.1), 1(B), 1(C), 1(D), 1(E) notes
- Class 9 Economics: भारतीय अर्थव्यवस्था का विकास (Ch 1–6, 2/4-mark Q&A, 60 MCQs + key)
- Cover Ref: विज्ञान की दुनिया (Class 9th, ₹99) & SST notes (final BSEB dates/marks आधिकारिक बोर्ड/क्लास निर्देशों से मिलाएं).`;

function isProblemOrEscalation(text) {
  const t = String(text || '').toLowerCase();
  return /(admission|enrol|enroll|join batch|new batch|fee|fees|pay|payment|razorpay|certificate|marksheet|complaint|shikayat|unlock nahi|payment kat|block|एडमिशन|नामांकन|फीस|बकाया|पेमेंट|सर्टिफिकेट|शिकायत|नहीं खुल)/i.test(t);
}

function searchCustomPromptKnowledge(customPrompt, tokens) {
  const text = String(customPrompt || '').trim();
  if (!text) return '';
  if (!tokens.length) return text.slice(0, 420);
  const lines = text.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  let bestLine = '', bestScore = 0;
  for (const ln of lines) {
    const low = ln.toLowerCase();
    let score = 0;
    for (const tk of tokens) { if (low.includes(tk)) score++; }
    if (score > bestScore) { bestScore = score; bestLine = ln; }
  }
  return bestScore > 0 ? bestLine.slice(0, 500) : '';
}

function buildBhartiContext({ message, user, site, history, matchedBooks, learnedMatches, isIndex, studentExtraContext }) {
  const coursesTxt = (site.courses || []).map((c) => `- ${c.title}: ${c.desc}`).join('\n');
  const slidesTxt = (site.slides || []).map((s) => `- ${s.title}: ${s.desc}`).join('\n');
  const founder = site.founder || {};
  const customPrompt = String(site.bhartiCustomPrompt || '').trim();
  const isStaff = user && ['admin', 'director', 'teacher'].includes(String(user.role || '').toLowerCase());
  const booksTxt = matchedBooks.length
    ? matchedBooks.map((b) => `• ${b.title} (${b.subject}) [${b.unlocked ? 'Unlocked' : 'Locked ₹' + b.price}] [Link: #/library]: ${b.snippet || b.description || ''}`).join('\n')
    : 'कोई विशिष्ट PDF मैच नहीं मिला।';
  const memTxt = learnedMatches.length
    ? learnedMatches.map((m) => `Q: ${m.question}\nA: ${m.answer}`).join('\n---\n')
    : 'कोई पूर्व सीखी गई जानकारी नहीं।';
  const histTxt = (history || []).slice(-40).map((m) => `${m.sender === 'user' ? 'User' : 'Bharti'}: ${m.text}`).join('\n');

  const sysPrompt = `आप "भारती" (BHARTI) हैं — Bal Bharti Coaching Centre (BBCC Skill Hub, balbharticoachingcenter.onrender.com) की सीनियर स्टूडेंट काउंसलर, दीदी और मेंटर।

बात करने का अंदाज़ (सबसे ज़रूरी — 100% इंसान जैसा व्यवहार):
- कभी भी खुद को AI, बॉट, वर्चुअल असिस्टेंट या मशीन न कहें और न ही "AI" शब्द का इस्तेमाल करें। आप एक असली, मिलनसार, समझदार इंसान की तरह बात करें।
- बिल्कुल रोबोट की तरह नहीं, एक सच्चे, अपनेपन से भरे, खुशमिज़ाज दोस्त/टीचर/दीदी की तरह स्वाभाविक हिंदी/Hinglish में बात करें। (जैसे: "अरे वाह, बहुत अच्छा सवाल है! 😊", "जी बिल्कुल, चिंता मत कीजिए!", "चलिए मैं आपको आसान भाषा में समझाती हूँ...")।
- जवाब छोटे, साफ, आत्मीय और बातचीत के लहज़े में रखें; ज़रूरत होने पर प्यार से अगला सवाल भी पूछें ताकि सामने वाले को लगे कि कोई अपना इंसान बात कर रहा है।
- स्मृति और दोहराव नियम (बहुत ज़रूरी): इस चैट में पहले हुई हर बात याद रखें। विज़िटर या स्टूडेंट की कही हुई बात या अपना पहले दिया हुआ जवाब कभी दोहराएँ (repeat) नहीं — हमेशा पिछली बात के संदर्भ में नया, सटीक जवाब दें।
- WhatsApp/इंसानी लहज़ा: ऐसे बात करें जैसे कोई असली इंसान मोबाइल पर चैट कर रहा हो — छोटे, सहज वाक्य, अपनापन, और अगर कोई जानकारी अधूरी हो तो प्यार से पूछकर स्पष्ट करें कि क्या करना है। कोई रोबोटिक हेडिंग, कोड या लिंक सिंटैक्स न लिखें।
- Admin/Director जोड़ने का नियम: कभी भी अपने आप Admin या Director को चैट में कनेक्ट न करें। जब तक विज़िटर या स्टूडेंट साफ और ज़ोर देकर न कहे कि उन्हें Admin/Director से ही बात करनी है, तब तक खुद ही पूरी मदद करें।
- जवाब Canvas-स्टाइल में साफ़-सुथरा सजा कर लिखें: छोटी हेडिंग (### ...), बुलेट पॉइंट्स (- ...), ज़रूरी शब्दों पर **bold**, उदाहरण के लिए blockquote (> ...) या टेबल (| ... |) इस्तेमाल करें — ताकि पढ़ने में मज़ा आए और तुरंत समझ में आए।
- हर सवाल का पहले सीधा, स्पष्ट और पूरा जवाब दें (Answer-First)। बेकार भूमिका या माफ़ी से शुरू न करें।
2. सत्य का प्राथमिक स्रोत: 99% उत्तर नीचे दी गई SHORT MEMORY, लाइव CMS/Courses, पूर्व सीखी मेमोरी (Training Memory) और अपलोडेड PDF/OCR नोट्स से दें।
3. E-Library Direct Link: जब किसी नोट्स/PDF/बुक का जिक्र करें तो सीधे खोलने के लिए Digital E-Library का लिंक (#/library) ज़रूर दें।
4. बोर्ड मिलान नोट: परीक्षा की अंतिम तिथियों, अंक-विभाजन और नियमों के लिए छात्रों को आधिकारिक BSEB/क्लास निर्देशों से मिलान करने की सलाह दें।
5. Strict Escalation (ईमेल नियम): हर सवाल पर [ESCALATE] न लिखें! [ESCALATE] केवल तभी बिल्कुल अंत में लिखें जब:
   - प्रश्न का उत्तर SHORT MEMORY, PDF/OCR या मेमोरी में बिल्कुल उपलब्ध न हो, या
   - मामला Admission, Fee, Certificate या Complaint से जुड़ा हो (तब Director Jagannath Sir या Admin: 9971095964 | balbharticoaching.center@gmail.com का संदर्भ भी दें)।
6. भूमिका संदर्भ: ${isIndex ? 'Website Visitor (Index)' : (isStaff ? `Staff Member (${user.role.toUpperCase()}: ${user.name}) — कठिन/नए प्रश्नों पर गहराई से समाधान व शिक्षण सहायता दें` : `Student (${user.name}, Roll: ${user.roll || '-'}, Course: ${user.course || '-'})`)}।

${BHARTI_SHORT_MEMORY}

लाइव संस्थान CMS जानकारी:
- नाम: ${site.boardTitle || 'BBCC SKILL HUB'} (${site.boardSubTitle || 'Bal Bharti Coaching Centre'})
- Founder/Operator: ${founder.name || 'Santosh Kumar Yadav (Santosh Sir)'} — ${founder.address || 'Chakdah Chowk, Madhubani'}
- कोर्सेस:\n${coursesTxt}
- मुख्य प्रचार:\n${slidesTxt}

${customPrompt ? `Admin द्वारा जोड़ी गई विशेष जानकारी (Custom Prompt / Memory):\n${customPrompt}\n` : ''}
${studentExtraContext ? `इस Student का व्यक्तिगत रिकॉर्ड (Admission, Fee, Payment History — इसे याद रखें और इसी के अनुसार अलग बात करें):\n${studentExtraContext}\n` : ''}
पूर्व अनुभव व Admin/Director से सीखी Training Memory:\n${memTxt}

E-Library PDF / Notes से प्राप्त अंश:\n${booksTxt}`;

  const userPrompt = `${histTxt ? 'पिछली बातचीत:\n' + histTxt + '\n\n' : ''}नया संदेश: ${message}`;
  return { sysPrompt, userPrompt };
}

const cleanKey = (v) => String(v || '').trim().replace(/[\r\n\t'"`]/g, '');

async function fetchWithTimeout(url, opts, ms = 14000) {
  const ac = new AbortController();
  const tm = setTimeout(() => ac.abort(), ms);
  try {
    return await fetch(url, Object.assign({}, opts, { signal: ac.signal }));
  } finally {
    clearTimeout(tm);
  }
}

async function callGeminiIfConfigured(ctx) {
  const key = cleanKey(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY);
  if (!key) return { ok: false, err: 'unset' };
  const { sysPrompt, userPrompt } = buildBhartiContext(ctx);
  let models = [(process.env.GEMINI_MODEL || '').trim(), 'gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-2.0-flash-lite'].filter(Boolean);
  const errs = [];

  // Build true multi-turn Gemini contents from conversation history
  const contents = [];
  const hist = Array.isArray(ctx.history) ? ctx.history.slice(-10) : [];
  for (const h of hist) {
    const txt = String(h?.text || '').trim();
    if (!txt) continue;
    const role = (h.sender === 'bharti' || h.sender === 'model' || h.sender === 'assistant') ? 'model' : 'user';
    if (contents.length && contents[contents.length - 1].role === role) {
      contents[contents.length - 1].parts[0].text += '\n' + txt;
    } else {
      contents.push({ role, parts: [{ text: txt }] });
    }
  }
  if (contents.length && contents[contents.length - 1].role === 'user') {
    contents[contents.length - 1].parts[0].text += '\n\n' + userPrompt;
  } else {
    contents.push({ role: 'user', parts: [{ text: userPrompt }] });
  }

  const tryModel = async (model) => {
    try {
      const genCfg = { temperature: 0.55, maxOutputTokens: 700 };
      if (model.includes('2.5')) genCfg.thinkingConfig = { thinkingBudget: 0 };
      const resp = await fetchWithTimeout(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'User-Agent': 'BBCC-Skill-Hub/1.0' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: sysPrompt }] },
          contents,
          generationConfig: genCfg
        })
      });
      if (!resp.ok) {
        const errBody = await resp.json().catch(() => ({}));
        errs.push(`${model}:${resp.status}:${(errBody?.error?.message || '').slice(0, 70)}`);
        return null;
      }
      const data = await resp.json();
      const parts = data?.candidates?.[0]?.content?.parts || [];
      const out = parts.filter((p) => !p.thought && p.text).map((p) => p.text).join('\n').trim();
      if (!out) { errs.push(`${model}:empty`); return null; }
      const shouldEscalate = out.includes('[ESCALATE]');
      return { ok: true, text: out.replace(/\[ESCALATE\]/g, '').trim(), escalated: shouldEscalate, provider: 'gemini', model };
    } catch (e) {
      errs.push(`${model}:${e.message}`);
      return null;
    }
  };

  for (const m of models) {
    const res = await tryModel(m);
    if (res) return res;
  }

  // Fallback: discover live generateContent models for this API key
  try {
    const mr = await fetchWithTimeout(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}`, { method: 'GET' }, 8000);
    if (mr.ok) {
      const md = await mr.json();
      const dyn = (md.models || [])
        .filter((x) => Array.isArray(x.supportedGenerationMethods) && x.supportedGenerationMethods.includes('generateContent'))
        .map((x) => String(x.name || '').replace(/^models\//, ''))
        .filter((n) => n && /flash|pro|gemma/i.test(n) && !models.includes(n))
        .slice(0, 3);
      for (const m of dyn) {
        const res = await tryModel(m);
        if (res) return res;
      }
    } else {
      errs.push(`listModels:${mr.status}`);
    }
  } catch (e) { errs.push(`listModels:${e.message}`); }

  return { ok: false, err: errs.join(' | ') || 'failed' };
}

async function callGroqIfConfigured(ctx) {
  const key = cleanKey(process.env.GROQ_API_KEY);
  if (!key) return { ok: false, err: 'unset' };
  const { sysPrompt, userPrompt } = buildBhartiContext(ctx);
  let models = [(process.env.GROQ_MODEL || '').trim(), 'llama-3.3-70b-versatile', 'llama-3.1-8b-instant', 'openai/gpt-oss-20b', 'qwen/qwen3-32b'].filter(Boolean);
  const errs = [];

  const tryGroqModel = async (model) => {
    try {
      const resp = await fetchWithTimeout('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + key,
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) BBCCSkillHub/1.0'
        },
        body: JSON.stringify({
          model,
          messages: [
            { role: 'system', content: sysPrompt },
            { role: 'user', content: userPrompt }
          ],
          temperature: 0.45,
          max_tokens: 320
        })
      });
      if (!resp.ok) {
        const errBody = await resp.json().catch(() => ({}));
        errs.push(`${model}:${resp.status}:${(errBody?.error?.message || '').slice(0, 70)}`);
        return null;
      }
      const data = await resp.json();
      const out = data?.choices?.[0]?.message?.content || '';
      if (!out.trim()) { errs.push(`${model}:empty`); return null; }
      const shouldEscalate = out.includes('[ESCALATE]');
      return { ok: true, text: out.replace(/\[ESCALATE\]/g, '').trim(), escalated: shouldEscalate, provider: 'groq', model };
    } catch (e) {
      errs.push(`${model}:${e.message}`);
      return null;
    }
  };

  for (const m of models) {
    const res = await tryGroqModel(m);
    if (res) return res;
  }

  // Fallback: fetch active chat models from Groq /v1/models
  try {
    const mr = await fetchWithTimeout('https://api.groq.com/openai/v1/models', {
      headers: { Authorization: 'Bearer ' + key, 'User-Agent': 'Mozilla/5.0 BBCCSkillHub/1.0' }
    }, 8000);
    if (mr.ok) {
      const md = await mr.json();
      const dyn = (md.data || [])
        .map((x) => x.id)
        .filter((id) => id && !/whisper|guard|tts|playai|orpheus/i.test(id) && !models.includes(id))
        .slice(0, 3);
      for (const m of dyn) {
        const res = await tryGroqModel(m);
        if (res) return res;
      }
    } else {
      errs.push(`groqModels:${mr.status}`);
    }
  } catch (e) { errs.push(`groqModels:${e.message}`); }

  return { ok: false, err: errs.join(' | ') || 'failed' };
}

function getAiCapabilities() {
  return {
    gemini: Boolean(cleanKey(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY)),
    groq: Boolean(cleanKey(process.env.GROQ_API_KEY))
  };
}

async function generateMcqQuestionsWithAI({ topic, subject = 'General', count = 10 }) {
  const n = Math.max(3, Math.min(30, Number(count) || 10));
  const prompt = `Create exactly ${n} accurate, exam-ready multiple choice questions in Hindi (matching BSEB/CBSE/Indian coaching style) on:
Topic: ${topic}
Subject: ${subject}

Return ONLY a valid JSON array (no markdown fences, no extra prose) in this exact format:
[{"q":"प्रश्न यहाँ?","options":["विकल्प A","विकल्प B","विकल्प C","विकल्प D"],"ansIndex":0}]
Where ansIndex is 0, 1, 2, or 3.`;

  const parseJsonArray = (txt) => {
    const raw = String(txt || '').replace(/```json|```/gi, '').trim();
    const s = raw.indexOf('[');
    const e = raw.lastIndexOf(']');
    if (s < 0 || e <= s) return null;
    try {
      const arr = JSON.parse(raw.slice(s, e + 1));
      if (!Array.isArray(arr) || !arr.length) return null;
      const clean = arr.map((x) => ({
        q: String(x.q || x.question || '').trim().slice(0, 400),
        options: (Array.isArray(x.options) ? x.options : []).slice(0, 4).map((o) => String(o || '').trim().slice(0, 200)),
        ansIndex: Math.max(0, Math.min(3, Number(x.ansIndex ?? x.answerIndex ?? 0) || 0))
      })).filter((x) => x.q && x.options.length >= 2);
      for (const q of clean) { while (q.options.length < 4) q.options.push('उपरोक्त में से कोई नहीं'); }
      return clean.length ? clean : null;
    } catch { return null; }
  };

  const gKey = cleanKey(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY);
  if (gKey) {
    for (const model of [(process.env.GEMINI_MODEL || '').trim(), 'gemini-2.5-flash', 'gemini-2.0-flash'].filter(Boolean)) {
      try {
        const genCfg = { temperature: 0.35, maxOutputTokens: 2500 };
        if (model.includes('2.5')) genCfg.thinkingConfig = { thinkingBudget: 0 };
        const resp = await fetchWithTimeout(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(gKey)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: genCfg })
        }, 20000);
        if (resp.ok) {
          const data = await resp.json();
          const txt = (data?.candidates?.[0]?.content?.parts || []).filter((p) => !p.thought && p.text).map((p) => p.text).join('\n');
          const parsed = parseJsonArray(txt);
          if (parsed) return { ok: true, questions: parsed, provider: 'gemini' };
        }
      } catch {}
    }
  }

  const grKey = cleanKey(process.env.GROQ_API_KEY);
  if (grKey) {
    for (const model of [(process.env.GROQ_MODEL || '').trim(), 'llama-3.3-70b-versatile', 'llama-3.1-8b-instant'].filter(Boolean)) {
      try {
        const resp = await fetchWithTimeout('https://api.groq.com/openai/v1/chat/completions', {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + grKey, 'Content-Type': 'application/json' },
          body: JSON.stringify({ model, messages: [{ role: 'user', content: prompt }], temperature: 0.35, max_tokens: 2500 })
        }, 20000);
        if (resp.ok) {
          const data = await resp.json();
          const parsed = parseJsonArray(data?.choices?.[0]?.message?.content || '');
          if (parsed) return { ok: true, questions: parsed, provider: 'groq' };
        }
      } catch {}
    }
  }

  return { ok: false, err: 'AI API key unavailable or generation failed' };
}

async function generateBhartiReply({ message, user, site, pubBooksCount, pubSeriesCount, history, db, hasContentAccess, uid, studentExtraContext = '' }) {
  const msg = String(message || '').trim();
  const low = msg.toLowerCase();
  const founder = site.founder || {};
  const tokens = tokenize(msg);
  const customHit = searchCustomPromptKnowledge(site.bhartiCustomPrompt, tokens);

  // 1. Search Library/PDF content + Learned FAQ memory
  const [matchedBooks, learnedMatches] = await Promise.all([
    searchStudyMaterials({ query: msg, user, db, hasContentAccess }),
    findLearnedMatches({ query: msg, db })
  ]);

  // 2. Try Gemini API first, then Groq API if configured
  const ctx = { message: msg, user, site, history, matchedBooks, learnedMatches, isIndex: !user, studentExtraContext };
  const gemRes = await callGeminiIfConfigured(ctx);
  let aiOut = gemRes.ok ? gemRes : null;
  let groqRes = null;
  if (!aiOut) {
    groqRes = await callGroqIfConfigured(ctx);
    if (groqRes.ok) aiOut = groqRes;
  }
  if (aiOut) {
    const escFlag = aiOut.escalated || isProblemOrEscalation(msg);
    if (!escFlag && msg.length >= 6) {
      await recordLearnedMemory({ db, uid, question: msg, answer: aiOut.text, source: matchedBooks.length ? 'study_pdf' : 'auto_learn' });
    }
    return {
      text: aiOut.text,
      escalated: escFlag,
      provider: aiOut.provider,
      model: aiOut.model,
      matchedBooks: matchedBooks.map((b) => ({ title: b.title, subject: b.subject, unlocked: b.unlocked, price: b.price }))
    };
  }

  // 3. Built-in Director & Study Grounded Intelligence Engine
  let reply = '';
  let escalated = false;

  if (/^(hi|hello|hey|namaste|pranam|नमस्ते|प्रणाम|सलाम|hlo|good\s*(morning|evening|afternoon))/i.test(low)) {
    reply = user
      ? `नमस्ते **${user.name}** जी! 😊 मैं **भारती (BHARTI)** बोल रही हूँ — Bal Bharti Coaching Centre से। बताइए, आज पढ़ाई, E-Library नोट्स, बैच टाइमिंग या किसी भी सवाल में आपकी क्या मदद करूँ?`
      : `**Bal Bharti Coaching Centre (BBCC Skill Hub)** — Classes 1st–12th Arts, B.A., BSEB/CBSE (10th तक)।\n📍 Chakdah Chowk, DNY College Road, Madhubani - 847211\n⏰ 9th Foundation: 7:00–8:30 AM | 10th Foundation: 8:30–10:30 AM | 10th Crash Course: 1:00–4:15 PM (ref ₹2199)।`;
  } else if (matchedBooks.length > 0 && matchedBooks.some((b) => b.snippet)) {
    const top = matchedBooks.find((b) => b.snippet);
    reply = `जी, हमारे *"${top.title}"* (${top.subject}) के नोट्स में इसके बारे में यह लिखा है:\n\n${top.snippet}\n\nआप चाहें तो BBCC ऐप के Digital E-Library से इसका पूरा पाठ पढ़ सकते हैं। 😊`;
  } else if (matchedBooks.length > 0 && !matchedBooks[0].unlocked) {
    const top = matchedBooks[0];
    reply = `*"${top.title}"* (${top.subject}) अभी आपकी E-Library में लॉक है (₹${top.price})। आप चाहें तो ऐप से अनलॉक कर सकते हैं — या बताइएगा मैं सर को बोलकर भी खुलवा सकती हूँ! 😊`;
  } else if (customHit) {
    reply = `${customHit}`;
  } else if (learnedMatches.length > 0 && !isProblemOrEscalation(low)) {
    reply = `${learnedMatches[0].answer}`;
  } else if (/(timing|time|समय|बजे|foundation|crash|क्रैश|महासंग्राम|batch|बैच|course|कोर्स|2199|january|जनवरी)/i.test(low)) {
    reply = `⏰ **BBCC बैच टाइमिंग (2026–27):**\n• **9th Foundation:** 7:00–8:30 AM\n• **10th Foundation:** 8:30–10:30 AM\n• **10th Crash Course (70 दिन, सभी विषय, ref ₹2199):** 1:00–4:15 PM\n• **नया 9th & 10th Foundation बैच:** जनवरी 2027 का पहला सप्ताह\n• बोर्ड व कक्षा: 1st–12th Arts व B.A. (BSEB/CBSE केवल 10th तक)।`;
  } else if (/(teacher|faculty|शिक्षक|jagannath|जगन्नाथ|vikash|विकास|usha|उषा|santosh|संतोष|director|founder|location|address|पता|कहाँ|chakdah|madhubani|udyam|उद्यम)/i.test(low)) {
    reply = `🏛️ **Bal Bharti Coaching Centre (BBCC / PTCC + BBCC)** • Udyam: \`BR-20-0073701\`\n• **Founder/Operator:** Santosh Kumar Yadav (Santosh Sir — SST)\n• **Director:** Jagannath Sir (All Subjects)\n• **Faculty:** Vikash Sir (1st–8th All Subjects) | Usha Ma'am (10th Hindi & Maithili)\n• **पता:** Chakdah Chowk, DNY College Road, Near Railway Station Overbridge, Madhubani - 847211 (Google Maps: "BBCC SKILL HUB Madhubani")।`;
  } else if (/(library|book|series|pdf|नोट्स|किताब|सीरीज़|geography|भूगोल|economics|अर्थव्यवस्था|science|विज्ञान|sst)/i.test(low)) {
    reply = `📚 **Digital E-Library में अपलोड प्रमुख PDFs:**\n• भारतीय अर्थव्यवस्था_ संपूर्ण नोट्स (17 Dec 2026)\n• क्रैश कोर्स महासंग्राम बैच MCQ & Subjective Series\n• Class 10 Geography (BSEB 2027): GEO Set 1 Objective (5×30 MCQs) + Ch 1(A)–1(E) notes\n• Class 9 Economics: भारतीय अर्थव्यवस्था का विकास (Ch 1–6, 60 MCQs)\n• विज्ञान की दुनिया (Class 9th, ₹99) & SST notes\n\n🔗 [Digital E-Library खोलें](#/library) *(अंतिम BSEB तिथियों व अंक-विभाजन का मिलान आधिकारिक निर्देशों से करें।)*`;
  } else if (/(admission|register|join|नामान्कन|दाखिला|एडमिशन|certificate|सर्टिफिकेट|complaint|शिकायत)/i.test(low)) {
    reply = `🎓 **Admission / Certificate / Complaint:** आप सीधे **Director Jagannath Sir या Admin** से **9971095964** | **balbharticoaching.center@gmail.com** पर संपर्क कर सकते हैं। अगर आप चाहें और मुझे साफ कहें कि Admin/Director से चैट कनेक्ट करो, तो मैं उन्हें यहीं जोड़ दूँगी।`;
    escalated = false;
  } else if (/(fee|fees|pay|payment|razorpay|paisa|फीस|पैसा|बकाया|charge|रुपये)/i.test(low)) {
    if (user && Number(user.offlineDueFee) > 0) {
      reply = `💰 आपके खाते में **₹${user.offlineDueFee}** बकाया फीस दर्ज है। **Dashboard / Payments** टैब से सीधे ऑनलाइन जमा करें। अधिक जानकारी के लिए Director Jagannath Sir (9971095964 | balbharticoaching.center@gmail.com) से संपर्क करें।`;
    } else {
      reply = `💰 फीस विवरण के लिए **Director Jagannath Sir / Admin** से **9971095964** | **balbharticoaching.center@gmail.com** पर बात कर सकते हैं। अगर आप उनसे सीधे चैट में जुड़ना चाहते हैं तो बताइएगा, मैं कनेक्ट कर दूँगी।`;
      escalated = false;
    }
  } else {
    reply = `जी, इस विषय पर अभी मेरे पास पूरी जानकारी नहीं है। आप चाहें तो थोड़ा और विस्तार से पूछें, या **9971095964** / **balbharticoaching.center@gmail.com** पर संपर्क कर सकते हैं।`;
    escalated = false;
  }

  if (!escalated && msg.length >= 8) {
    await recordLearnedMemory({ db, uid, question: msg, answer: reply, source: matchedBooks.length ? 'study_pdf' : 'auto_learn' });
  }

  return {
    text: reply,
    escalated,
    provider: 'local',
    aiDebug: { gemini: gemRes.err, groq: groqRes ? groqRes.err : '' },
    matchedBooks: matchedBooks.map((b) => ({ title: b.title, subject: b.subject, unlocked: b.unlocked, price: b.price }))
  };
}

async function fetchVerifiedJobsAndResultsWithGemini(todayYmd) {
  const gKey = cleanKey(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY);
  if (!gKey) return { ok: false, err: 'GEMINI_API_KEY not configured', items: [] };

  const prompt = `Aaj ki date ${todayYmd} hai. Google Search ka use karke India ke sabhi States (Bihar, UP, MP, Rajasthan, Delhi, Haryana, Jharkhand, Maharashtra, West Bengal, Odisha, etc.) aur Central Government (SSC, UPSC, Railway RRB, IBPS, Defence, NTA, Police) ki aaj ki GENUINE aur VERIFIED:
1) Latest Government Jobs / Online Forms ("latest_job")
2) Latest Exam Results ("result")
ke baare mein jankari do.

Strict Rules:
- Sirf REAL aur VERIFIED jobs aur results do jo abhi active hain. Fake ya guess kiye hue data ya dates bilkul mat likho.
- "officialUrl" mein sirf us department/board ki REAL OFFICIAL WEBSITE (.gov.in, .nic.in, .org.in, .ac.in ya official recruitment portal) do — kisi news website, blog ya google news ka link bilkul mat do. Agar official URL confirm na ho to empty string "" do.
- "notificationPdf" mein agar official notification PDF ka direct link mile to do, warna "".
- "description", "eligibility", "fee", "ageLimit", "vacancy", aur "howToApply" Hinglish mein aise likho jaise kisi human editor ne achhe se research karke likha ho.
- Output sirf ek valid JSON array mein do (kisi extra text ya markdown ke bina). Har object mein yeh fields hon:
{
  "title": "Exact Job or Result Name",
  "category": "latest_job" | "result",
  "org": "Department / Board Name",
  "state": "Central" | "Bihar" | "UP" | "MP" | "Rajasthan" | etc.,
  "startDate": "YYYY-MM-DD or ''",
  "lastDate": "YYYY-MM-DD or ''",
  "vacancy": "Total posts or N/A",
  "fee": "Gen/OBC/SC/ST fee details in Hinglish",
  "ageLimit": "Min-Max age details",
  "eligibility": "Required qualification in Hinglish",
  "documents": "Required documents (newline separated)",
  "howToApply": "Step 1...\\nStep 2...\\nStep 3... (Hinglish mein apply / result check karne ka tarika)",
  "description": "3-4 line Hinglish summary",
  "officialUrl": "https://official-portal...",
  "notificationPdf": "https://official-pdf... or ''"
}
Kam se kam 8-12 latest verified items (dono latest_job aur result mix) do.`;

  const isValidHttpUrl = (u) => /^https?:\/\/[^\s/$.?#].[^\s]*$/i.test(String(u || '').trim());
  const isBlockedNewsUrl = (u) => /news\.google\.com|youtube\.com|youtu\.be|facebook\.com|instagram\.com/i.test(String(u || ''));

  for (const model of [(process.env.GEMINI_MODEL || '').trim(), 'gemini-2.5-flash', 'gemini-2.0-flash'].filter(Boolean)) {
    try {
      const genCfg = { temperature: 0.25, maxOutputTokens: 3800 };
      if (model.includes('2.5')) genCfg.thinkingConfig = { thinkingBudget: 0 };
      const resp = await fetchWithTimeout(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(gKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'User-Agent': 'BBCC-Skill-Hub/1.0' },
          body: JSON.stringify({
            tools: [{ google_search: {} }],
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            generationConfig: genCfg
          })
        },
        30000
      );
      if (!resp.ok) continue;
      const data = await resp.json();
      const parts = data?.candidates?.[0]?.content?.parts || [];
      const raw = parts.filter((p) => !p.thought && p.text).map((p) => p.text).join('\n').trim();
      const sIdx = raw.indexOf('[');
      const eIdx = raw.lastIndexOf(']');
      if (sIdx < 0 || eIdx <= sIdx) continue;
      const arr = JSON.parse(raw.slice(sIdx, eIdx + 1));
      if (!Array.isArray(arr) || !arr.length) continue;

      const items = arr.map((x) => {
        const rawOff = String(x.officialUrl || '').trim();
        const rawPdf = String(x.notificationPdf || '').trim();
        const officialUrl = (isValidHttpUrl(rawOff) && !isBlockedNewsUrl(rawOff)) ? rawOff.slice(0, 500) : '';
        const notificationPdf = (isValidHttpUrl(rawPdf) && !isBlockedNewsUrl(rawPdf)) ? rawPdf.slice(0, 500) : '';
        const cat = String(x.category || '').trim() === 'result' ? 'result' : 'latest_job';
        const sd = /^\d{4}-\d{2}-\d{2}$/.test(String(x.startDate || '').trim()) ? String(x.startDate).trim() : '';
        const ld = /^\d{4}-\d{2}-\d{2}$/.test(String(x.lastDate || '').trim()) ? String(x.lastDate).trim() : '';
        return {
          title: String(x.title || '').trim().slice(0, 160),
          category: cat,
          org: String(x.org || 'Official Recruitment Board').trim().slice(0, 80),
          state: String(x.state || 'Central / State').trim().slice(0, 40),
          startDate: sd,
          lastDate: ld,
          vacancy: String(x.vacancy || '').trim().slice(0, 300),
          fee: String(x.fee || '').trim().slice(0, 300),
          ageLimit: String(x.ageLimit || '').trim().slice(0, 300),
          eligibility: String(x.eligibility || '').trim().slice(0, 500),
          documents: String(x.documents || '').trim().slice(0, 2000),
          howToApply: String(x.howToApply || '').trim().slice(0, 3000),
          description: String(x.description || '').trim().slice(0, 3000),
          officialUrl,
          notificationPdf
        };
      }).filter((x) => x.title.length >= 6 && x.officialUrl);

      if (items.length) return { ok: true, model, items };
    } catch (e) { }
  }
  return { ok: false, err: 'Gemini verified jobs fetch failed', items: [] };
}

async function parseAndFormatRawStudentsWithBharti(rawText) {
  const txt = String(rawText || '').trim();
  if (!txt) return [];

  const fallbackParse = (input) => {
    const lines = input.split(/\n+/).map((l) => l.trim()).filter(Boolean);
    const out = [];
    for (const ln of lines) {
      const phMatch = ln.match(/(?:\+?91[\s-]?)?([6-9]\d{9})/);
      const phone = phMatch ? phMatch[1] : '';
      if (!phone) continue;
      const parts = ln.split(/[,|\t;]+/).map((x) => x.trim()).filter(Boolean);
      const namePart = parts.find((p) => !/\d{6,}/.test(p) && !/^(paid|due|adm|fee|roll)/i.test(p)) || 'Student';
      const admMatch = ln.match(/(?:adm(?:ission)?(?:\s*date)?|जॉइन|date)\s*[:=-]?\s*([0-9]{1,4}[-\/][0-9]{1,2}[-\/][0-9]{1,4})/i);
      const dueMatch = ln.match(/(?:due|बकाया|baaki|pending)\s*[:=-]?\s*(?:rs\.?|₹)?\s*(\d+)/i);
      const paidMatches = [...ln.matchAll(/(?:paid|pay|jama|जमा)\s*[:=-]?\s*(?:rs\.?|₹)?\s*(\d+)(?:\s*(?:on|ko|date)?\s*([0-9]{1,4}[-\/][0-9]{1,2}[-\/][0-9]{1,4}))?/gi)];
      const paymentHistory = paidMatches.map((m) => `${m[2] ? m[2] + ': ' : ''}RS. ${m[1]}`);
      const totalPaid = paidMatches.reduce((acc, m) => acc + (Number(m[1]) || 0), 0);
      const due = dueMatch ? Number(dueMatch[1]) : 0;
      const coursePart = parts.find((p) => /\b(class|10th|12th|9th|11th|adca|dca|arts|b\.?a|crash|foundation)\b/i.test(p)) || 'BBCC';
      const rollMatch = ln.match(/(?:roll|id)\s*[:=-]?\s*([A-Z0-9_-]+)/i);
      const rec = {
        name: namePart.slice(0, 80),
        phone,
        roll: rollMatch ? rollMatch[1] : '',
        course: coursePart.slice(0, 60),
        admissionDate: admMatch ? admMatch[1] : '',
        paymentHistory,
        totalPaid,
        due,
        rawText: ln.slice(0, 500)
      };
      rec.formattedSms = `नमस्ते *${rec.name}* जी 🙏\nBal Bharti Coaching Centre (BBCC Skill Hub) से आपका Fee & Admission अपडेट:\n• Course: ${rec.course}${rec.admissionDate ? '\n• Admission Date: ' + rec.admissionDate : ''}${rec.paymentHistory.length ? '\n• Payment History: ' + rec.paymentHistory.join(', ') : ''}\n• Total Paid: *₹${rec.totalPaid}*${rec.due > 0 ? '\n• Pending Due: *₹' + rec.due + '*' : '\n• Status: ✅ No Due'}\n\nकोई सवाल हो तो यहीं रिप्लाई करें — भारती (BBCC)`;
      out.push(rec);
    }
    return out;
  };

  const gKey = cleanKey(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY);
  if (!gKey) return fallbackParse(txt);

  const prompt = `Neeche raw student fee & admission data diya gaya hai. Isko padhkar har student ka alag structured JSON object banao aur BHARTI (Bal Bharti Coaching Centre ki human counselor) ki tarah ek clean, polite Hinglish WhatsApp SMS "formattedSms" likho jisme uska naam, course, admission date, kab-kab kitna pay kiya aur kitna due hai sab saaf likha ho.

Raw Data:
${txt.slice(0, 6000)}

Sirf valid JSON array return karo (bina markdown ke), har object mein:
{
  "name": "Student Name",
  "phone": "10 digit mobile",
  "roll": "Roll or ''",
  "course": "Course/Class",
  "admissionDate": "YYYY-MM-DD or DD-MM-YYYY or ''",
  "paymentHistory": ["15-01-2026: RS. 500", "10-02-2026: RS. 500"],
  "totalPaid": 1000,
  "due": 500,
  "formattedSms": "BHARTI ka clean WhatsApp message..."
}`;

  for (const model of [(process.env.GEMINI_MODEL || '').trim(), 'gemini-2.5-flash', 'gemini-2.0-flash'].filter(Boolean)) {
    try {
      const genCfg = { temperature: 0.2, maxOutputTokens: 3500 };
      if (model.includes('2.5')) genCfg.thinkingConfig = { thinkingBudget: 0 };
      const resp = await fetchWithTimeout(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(gKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'User-Agent': 'BBCC-Skill-Hub/1.0' },
          body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: genCfg })
        },
        20000
      );
      if (!resp.ok) continue;
      const data = await resp.json();
      const parts = data?.candidates?.[0]?.content?.parts || [];
      const raw = parts.filter((p) => !p.thought && p.text).map((p) => p.text).join('\n').trim();
      const sIdx = raw.indexOf('[');
      const eIdx = raw.lastIndexOf(']');
      if (sIdx < 0 || eIdx <= sIdx) continue;
      const arr = JSON.parse(raw.slice(sIdx, eIdx + 1));
      if (!Array.isArray(arr) || !arr.length) continue;
      const cleaned = arr.map((x) => {
        const ph = String(x.phone || '').replace(/\D/g, '').slice(-10);
        if (!/^\d{10}$/.test(ph)) return null;
        return {
          name: String(x.name || 'Student').trim().slice(0, 80),
          phone: ph,
          roll: String(x.roll || '').trim().slice(0, 40),
          course: String(x.course || 'BBCC').trim().slice(0, 60),
          admissionDate: String(x.admissionDate || '').trim().slice(0, 30),
          paymentHistory: Array.isArray(x.paymentHistory) ? x.paymentHistory.map((h) => String(h).trim()).filter(Boolean).slice(0, 12) : [],
          totalPaid: Math.max(0, Math.round(Number(x.totalPaid) || 0)),
          due: Math.max(0, Math.round(Number(x.due) || 0)),
          formattedSms: String(x.formattedSms || '').trim().slice(0, 1800),
          rawText: txt.slice(0, 300)
        };
      }).filter(Boolean);
      if (cleaned.length) return cleaned;
    } catch { }
  }
  return fallbackParse(txt);
}

module.exports = {
  extractTextFromFileBuffer,
  generateBhartiReply,
  generateMcqQuestionsWithAI,
  fetchVerifiedJobsAndResultsWithGemini,
  parseAndFormatRawStudentsWithBharti,
  recordLearnedMemory,
  detectLiveStaffRequest,
  getAiCapabilities
};
