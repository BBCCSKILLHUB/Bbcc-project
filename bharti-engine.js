/**
 * BHARTI AI Engine for BBCC SKILL HUB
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
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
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
    try {
      txt = zlib.inflateSync(bodyBuf).toString('latin1');
    } catch (e1) {
      try { txt = zlib.inflateRawSync(bodyBuf).toString('latin1'); } catch (e2) { txt = bodyStr; }
    }
    if (txt.includes('Tj') || txt.includes('TJ') || txt.includes('(')) {
      const opTxt = extractTextOperators(txt);
      if (opTxt) collected.push(opTxt);
    }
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
    await db.update('files', f.id, { extractedText: txt }).catch(() => {});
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
    await db.update('bharti_memory', dup.id, { answer: a, hits: (dup.hits || 1) + 1, updatedAt: new Date().toISOString() }).catch(() => {});
    return;
  }
  if (all.length >= 250) {
    const oldest = all.slice().sort((x, y) => (x.hits || 1) - (y.hits || 1))[0];
    if (oldest) await db.remove('bharti_memory', oldest.id).catch(() => {});
  }
  await db.insert('bharti_memory', {
    id: 'bmem_' + uid(),
    question: q,
    keywords,
    answer: a,
    source,
    hits: 1,
    createdAt: new Date().toISOString()
  }).catch(() => {});
}

function detectLiveStaffRequest(text) {
  const t = String(text || '').toLowerCase();
  const wantsTeacher = /(teacher|शिक्षक|सर|sir|madam|faculty).{0,25}(baat|bat|chat|talk|connect|milna|लाइन|बात|चैट|संपर्क)|(baat|bat|talk|connect|बात).{0,25}(teacher|शिक्षक|सर|sir)/i.test(t);
  const wantsAdmin = /(admin|director|संतोष|santosh|प्रिंसिपल|एडमिन|डायरेक्टर).{0,25}(baat|bat|chat|talk|connect|लाइन|बात|चैट|संपर्क)|(baat|bat|talk|connect|बात).{0,25}(admin|director|एडमिन|डायरेक्टर)/i.test(t);
  if (wantsAdmin) return 'admin';
  if (wantsTeacher) return 'teacher';
  return '';
}

function isProblemOrEscalation(text) {
  const t = String(text || '').toLowerCase();
  return /(problem|issue|dikkat|samasya|error|help|complaint|shikayat|unlock nahi|payment kat|fee|block|नहीं खुल|समस्या|दिक्कत|शिकायत|मदद|फीस|कॉल|whatsapp)/i.test(t);
}

function buildBhartiContext({ message, user, site, history, matchedBooks, learnedMatches, isIndex }) {
  const coursesTxt = (site.courses || []).map((c) => `- ${c.title}: ${c.desc}`).join('\n');
  const slidesTxt = (site.slides || []).map((s) => `- ${s.title}: ${s.desc}`).join('\n');
  const founder = site.founder || {};
  const booksTxt = matchedBooks.length
    ? matchedBooks.map((b) => `• ${b.title} (${b.subject}) [${b.unlocked ? 'Unlocked' : 'Locked ₹' + b.price}]: ${b.snippet || b.description || ''}`).join('\n')
    : 'कोई विशिष्ट PDF मैच नहीं मिला।';
  const memTxt = learnedMatches.length
    ? learnedMatches.map((m) => `Q: ${m.question}\nA: ${m.answer}`).join('\n---\n')
    : 'कोई पूर्व सीखी गई जानकारी नहीं।';
  const histTxt = (history || []).slice(-6).map((m) => `${m.sender === 'user' ? 'User' : 'Bharti'}: ${m.text}`).join('\n');

  const sysPrompt = `आप "BHARTI" (भारती AI) हैं — Bal Bharti Coaching Center (bbcc skill hub.com), Chakdah Chowk, Madhubani के सम्मानजनक Director (श्री संतोष कुमार / Santosh Sir) के रूप में बात करने वाली AI Assistant।
आपका व्यवहार:
1. हमेशा विनम्र, आत्मविश्वास से भरी, प्रेरणादायक और बहुत छोटा, सटीक व साफ जवाब (अधिकतम 2 से 4 छोटी पंक्तियों में, बिना लंबी भूमिका के) हिंदी/Hinglish में दें — जब तक यूज़र खुद "विस्तार से बताएं" न कहे।
2. यदि यह ${isIndex ? 'Website Index (नए विज़िटर)' : `Student Dashboard (छात्र: ${user.name}, Roll: ${user.roll}, Course: ${user.course})`} है:
   - संस्थान की पूरी जानकारी (Courses, ADCA/DCA, 1st-12th BSEB/CBSE, Board Crash Course, E-Library, E-Book Series, Helpline: ${site.helpline}) संक्षेप में दें।
   - यदि छात्र पढ़ाई या किसी विषय का प्रश्न पूछे और नीचे PDF/Book एक्सट्रैक्ट दिया है, तो उसी किताब का नाम बताकर संक्षिप्त व स्पष्ट उत्तर दें।
   - यदि आपको किसी निजी रिकॉर्ड, अनअपलोडेड सिलेबस, शिकायत या तकनीकी समस्या का सटीक उत्तर नहीं पता हो, तो संक्षेप में बताएं कि आप यह संदेश Admin तक पहुँचा रही हैं और जवाब के बिल्कुल अंत में टोकन [ESCALATE] लिखें।

संस्थान की जानकारी:
- नाम: ${site.boardTitle} (${site.boardSubTitle})
- हेल्पलाइन: ${site.helpline}
- Founder & Director: ${founder.name} (${founder.designation}) — ${founder.address}
- संदेश: ${founder.message}
- कोर्सेस:\n${coursesTxt}
- मुख्य प्रचार:\n${slidesTxt}

पूर्व अनुभव से सीखी जानकारी:\n${memTxt}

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

  const tryModel = async (model) => {
    try {
      const genCfg = { temperature: 0.45, maxOutputTokens: 320 };
      if (model.includes('2.5')) genCfg.thinkingConfig = { thinkingBudget: 0 };
      const resp = await fetchWithTimeout(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'User-Agent': 'BBCC-Skill-Hub/1.0' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: sysPrompt }] },
          contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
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

async function generateBhartiReply({ message, user, site, pubBooksCount, pubSeriesCount, history, db, hasContentAccess, uid }) {
  const isIndex = !user;
  const msg = String(message || '').trim();
  const low = msg.toLowerCase();
  const helpline = site.helpline || '9971095964';
  const founder = site.founder || {};

  // 1. Search Library/PDF content + Learned FAQ memory
  const [matchedBooks, learnedMatches] = await Promise.all([
    searchStudyMaterials({ query: msg, user, db, hasContentAccess }),
    findLearnedMatches({ query: msg, db })
  ]);

  // 2. Try Gemini API first, then Groq API if configured
  const ctx = { message: msg, user, site, history, matchedBooks, learnedMatches, isIndex };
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
      ? `नमस्ते **${user.name}** जी! मैं **BHARTI** (Bal Bharti Coaching Center की Director Assistant) बोल रही हूँ। 🙏\nआपकी पढ़ाई (${user.course || 'BBCC'}) या किसी भी विषय, E-Library PDF या कोचिंग सहायता के लिए मैं हमेशा आपके साथ हूँ। बताइए आज किस विषय में मदद करूँ? (यदि आप चाहें तो यहीं से सीधे **Teacher या Admin** से भी बात कर सकते हैं।)`
      : `नमस्ते! **${site.boardTitle || 'BBCC SKILL HUB'} (bbcc skill hub.com)** में आपका हार्दिक स्वागत है। 🙏\nमैं **BHARTI** हूँ — यहाँ संस्थान के Director (${founder.name || 'Santosh Sir'}) के मार्गदर्शन के साथ आपकी हर मदद के लिए मौजूद हूँ।\nआप हमारे **Courses (Class 1st–12th, Crash Course, ADCA/DCA)**, **Digital E-Library / E-Book Series**, **Admission** या **फीस** के बारे में कुछ भी पूछ सकते हैं!`;
  } else if (matchedBooks.length > 0 && matchedBooks.some((b) => b.snippet)) {
    const top = matchedBooks.find((b) => b.snippet);
    reply = `📚 आपकी अपलोड की गई किताब **"${top.title}"** (${top.subject}) से यह जानकारी मिली है:\n\n> ${top.snippet}\n\nयदि इस टॉपिक को और विस्तार से समझना हो या कोई कठिन सवाल पूछना हो, तो बताइए — या नीचे **"👨‍🏫 Teacher से बात करें"** दबाकर सीधे सर को लाइन पर ले सकते हैं।`;
  } else if (matchedBooks.length > 0 && !matchedBooks[0].unlocked) {
    const top = matchedBooks[0];
    reply = `🔒 आपके प्रश्न से संबंधित मटेरियल **"${top.title}"** (${top.subject}) हमारी E-Library में उपलब्ध है (कीमत: ₹${top.price})।\n${user ? 'आप अपने **Library टैब** में जाकर इसे अनलॉक कर सकते हैं, जिसके बाद मैं उस PDF के अंदर से पूरा टॉपिक समझा सकूँगी!' : 'कृपया पहले लॉगिन/रजिस्टर करें ताकि आप यह E-Book अनलॉक करके पढ़ सकें।'}`;
  } else if (learnedMatches.length > 0 && !isProblemOrEscalation(low)) {
    reply = `💡 हमारे अनुभवी मार्गदर्शन के अनुसार:\n\n${learnedMatches[0].answer}\n\nक्या यह जानकारी आपके लिए उपयोगी रही? और कोई सवाल हो तो निसंकोच पूछें!`;
  } else if (/(course|batch|class|adca|dca|tally|crash|पढ़ाई|कोर्स|बैच|कंप्यूटर|10th|12th|syllabus)/i.test(low)) {
    const list = (site.courses || []).map((c, i) => `${i + 1}. **${c.title}** — ${c.desc}`).join('\n');
    reply = `हमारे संस्थान में ऑफ़लाइन स्मार्ट क्लास के साथ डिजिटल E-Library की पूरी व्यवस्था है:\n\n${list}\n\nनया बैच ज्वाइन करने के लिए आप अभी **Registration** कर सकते हैं या डायरेक्ट **${helpline}** पर संपर्क कर सकते हैं।`;
  } else if (/(director|founder|santosh|संतोष|मालिक|address|पता|कहाँ|location|chakdah|madhubani)/i.test(low)) {
    reply = `🏛️ **${site.boardTitle || 'BBCC SKILL HUB'}** के संस्थापक व निर्देशक **${founder.name || 'श्री संतोष कुमार (Santosh Sir)'}** हैं।\n📍 पता: **${founder.address || 'Chakdah Chowk, DNY College Road, Madhubani'}**\n📞 सीधी हेल्पलाइन: **${helpline}**\n\nसर का संदेश है: *"${founder.message || 'मेहनत और अनुशासन से ही हर विद्यार्थी शिखर पर पहुँचता है।'}"*`;
  } else if (/(admission|register|join|नामान्कन|दाखिला|एडमिशन|roll|id)/i.test(low)) {
    reply = `🎓 **नया Admission / रजिस्ट्रेशन प्रक्रिया बहुत सरल है:**\n1. ऊपर **Register** या Login में **Google One-Tap / Email OTP** से अपनी Gmail वेरीफाई करें।\n2. अपना नाम, पिता का नाम, मोबाइल नंबर, कोर्स और फोटो अपलोड करें।\n3. तुरंत आपका **Auto Roll Number (जैसे BBCC0001)** तैयार हो जाएगा और आपको **E-Library व E-Book Series** का एक्सेस मिल जाएगा!\nआप चाहें तो नीचे WhatsApp बटन से सीधे **${helpline}** पर भी एडमिशन संदेश भेज सकते हैं।`;
    escalated = true;
  } else if (/(library|book|series|pdf|नोट्स|किताब|सीरीज़)/i.test(low)) {
    reply = `📚 अभी हमारे पोर्टल पर **${pubBooksCount} E-Books/Notes** और **${pubSeriesCount} Live E-Book Series** उपलब्ध हैं।\n${user ? 'आप **Library** टैब में जाकर अपनी अनलॉक की हुई किताबें ऐप के अंदर सुरक्षित रूप से पढ़ सकते हैं और कोई टॉपिक पूछें तो मैं खुद PDF से पढ़कर समझाऊँगी!' : 'गेस्ट व्यू में ये लॉक दिखती हैं — पढ़ने या खरीदने के लिए कृपया लॉगिन करें।'}`;
  } else if (/(fee|fees|pay|payment|razorpay|paisa|फीस|पैसा|बकाया|charge|रुपये)/i.test(low)) {
    if (user && Number(user.offlineDueFee) > 0) {
      reply = `💰 आपके खाते में **₹${user.offlineDueFee}** ऑफ़लाइन कोचिंग बकाया फीस दर्ज है${user.offlineDueNote ? ' (' + user.offlineDueNote + ')' : ''}। आप अपने **Home Dashboard** से सीधे Razorpay द्वारा ऑनलाइन जमा कर सकते हैं — पेमेंट होते ही आपको ऑटो-नोटिस रसीद मिल जाएगी।`;
    } else {
      reply = `💰 कोर्स की फीस बैच व क्लास के अनुसार तय होती है। छात्र अपनी बकाया फीस और Paid E-Books को सीधे पोर्टल पर **Razorpay** से सुरक्षित जमा कर सकते हैं। किसी विशेष छूट या फीस पूछताछ के लिए मैं Admin को सूचना भेज रही हूँ — आप नीचे WhatsApp बटन से सीधे बात कर सकते हैं।`;
      escalated = true;
    }
  } else if (isProblemOrEscalation(low)) {
    reply = `😟 आपकी समस्या हमारे लिए बहुत महत्वपूर्ण है। मैंने आपकी यह बात तुरंत **Admin के Email** पर भेज दी है।\nताकि आपको तुरंत समाधान मिले, नीचे दिए गए **💬 WhatsApp SMS बटन** से आप सीधे **${helpline}** पर मैसेज भेज सकते हैं${user ? ' या ऊपर/नीचे **Teacher/Admin Live Chat** बटन दबाकर यहीं लाइन पर जुड़ सकते हैं' : ''}।`;
    escalated = true;
  } else {
    // Unknown / detailed query — Director response + Escalate to Admin Email + WhatsApp SMS
    reply = `🙏 धन्यवाद! आपने बहुत अच्छा सवाल पूछा है: *"${msg.slice(0, 100)}"*\n\nफिलहाल मेरे पास इस विषय की सटीक जानकारी${user ? ' (या आपकी अनलॉक PDF बुक्स में इसका सीधा विवरण)' : ''} उपलब्ध नहीं है। इसलिए **मैंने यह सवाल तुरंत Admin / Director के Email पर भेज दिया है**, और मैं भविष्य के लिए इस बातचीत से सीख भी रही हूँ।\n\nतुरंत जवाब पाने के लिए कृपया नीचे **💬 WhatsApp पर भेजें** बटन दबाएं${user ? ' या **"👨‍🏫 Teacher / 🛡️ Admin से बात करें"** चुनें' : ''}।`;
    escalated = true;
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

module.exports = {
  extractTextFromFileBuffer,
  generateBhartiReply,
  recordLearnedMemory,
  detectLiveStaffRequest,
  getAiCapabilities
};
