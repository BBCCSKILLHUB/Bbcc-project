// Pure-JS A4 PDF 1.4 Generator for Ranked Offline Test Result Sheet (Zero External Dependencies)

function toPdfAscii(str) {
  return String(str ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[^\x20-\x7E]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function pdfEsc(str) {
  return toPdfAscii(str)
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function trunc(str, maxLen) {
  const s = toPdfAscii(str);
  if (s.length <= maxLen) return s;
  return s.slice(0, Math.max(0, maxLen - 2)) + '..';
}

function buildRankedRows(doc, usersList = []) {
  const userMap = new Map((Array.isArray(usersList) ? usersList : []).map((u) => [u.id, u]));
  const objTotal = Math.max(0, Number(doc.objTotal) || 0);
  const subTotal = Math.max(0, Number(doc.subTotal) || 0);
  const grandTotal = objTotal + subTotal;

  const rawRows = [];
  for (const ent of (Array.isArray(doc.entries) ? doc.entries : [])) {
    const hasAny = ent.objMarks !== '' && ent.objMarks !== null && ent.objMarks !== undefined
      || ent.subMarks !== '' && ent.subMarks !== null && ent.subMarks !== undefined;
    if (!hasAny) continue;
    const stu = userMap.get(ent.studentId) || {};
    const ph = String(stu.phone || '').replace(/\D/g, '').slice(-10);
    const last4 = ph.length >= 4 ? '******' + ph.slice(-4) : '-';
    const objM = ent.objMarks === '' || ent.objMarks === null || ent.objMarks === undefined ? 0 : (Number(ent.objMarks) || 0);
    const subM = ent.subMarks === '' || ent.subMarks === null || ent.subMarks === undefined ? 0 : (Number(ent.subMarks) || 0);
    const got = objM + subM;
    const pct = grandTotal > 0 ? Math.round((got / grandTotal) * 100) : 0;

    rawRows.push({
      studentId: ent.studentId,
      roll: ent.roll || stu.roll || '-',
      name: ent.name || stu.name || 'Student',
      fatherName: ent.fatherName || stu.fatherName || '-',
      mobileLast4: last4,
      objMarks: ent.objMarks === '' ? '-' : objM,
      subMarks: ent.subMarks === '' ? '-' : subM,
      gotTotal: got,
      grandTotal,
      pct
    });
  }

  rawRows.sort((a, b) => {
    if (b.gotTotal !== a.gotTotal) return b.gotTotal - a.gotTotal;
    return String(a.name).localeCompare(String(b.name));
  });

  // Assign competition rank (1, 2, 2, 4...)
  let curRank = 0;
  let prevScore = null;
  rawRows.forEach((r, idx) => {
    if (prevScore === null || r.gotTotal !== prevScore) {
      curRank = idx + 1;
      prevScore = r.gotTotal;
    }
    r.rank = curRank;
  });

  return { rows: rawRows, objTotal, subTotal, grandTotal };
}

function generateRankedResultPdfBuffer(doc, usersList = [], coachingName = 'BAL BHARTI COACHING CENTRE (BBCC)') {
  const { rows, objTotal, subTotal, grandTotal } = buildRankedRows(doc, usersList);
  const subjRaw = doc.subSubject ? `${doc.subject} (${doc.subSubject})` : (doc.subject || 'TEST');
  const subjAscii = toPdfAscii(subjRaw) || 'SUBJECT TEST';
  const unitAscii = doc.unitNo ? `${toPdfAscii(doc.unitType || 'CHAPTER')} ${toPdfAscii(doc.unitNo)}` : '';
  const courseAscii = toPdfAscii(doc.course || '-') || '-';
  const sessAscii = toPdfAscii(doc.sessionYear || '-') || '-';
  const dateAscii = toPdfAscii(doc.examDate || '-') || '-';

  const PAGE_W = 595;
  const PAGE_H = 842;
  const ROWS_PER_PAGE = 30;
  const totalPages = Math.max(1, Math.ceil(rows.length / ROWS_PER_PAGE));

  const pageStreams = [];

  for (let p = 0; p < totalPages; p++) {
    const slice = rows.slice(p * ROWS_PER_PAGE, (p + 1) * ROWS_PER_PAGE);
    const cmds = [];
    const text = (x, y, font, size, str, r = 0.06, g = 0.09, b = 0.16) => {
      cmds.push(`BT /${font} ${size} Tf ${r} ${g} ${b} rg ${x} ${y} Td (${pdfEsc(str)}) Tj ET`);
    };
    const rect = (x, y, w, h, r, g, b, fill = true) => {
      cmds.push(`${r} ${g} ${b} ${fill ? 'rg' : 'RG'} ${x} ${y} ${w} ${h} re ${fill ? 'f' : 'S'}`);
    };
    const line = (x1, y1, x2, y2, w = 0.6, r = 0.8, g = 0.83, b = 0.88) => {
      cmds.push(`${w} w ${r} ${g} ${b} RG ${x1} ${y1} m ${x2} ${y2} l S`);
    };

    // Header Banner
    rect(24, 760, 547, 58, 0.06, 0.09, 0.16, true);
    text(36, 798, 'F2', 14, trunc(coachingName.toUpperCase(), 48), 0.96, 0.77, 0.26);
    text(36, 782, 'F2', 10, `OFFICIAL TEST MERIT & RANK LIST  |  ${trunc(courseAscii, 38)}`, 1, 1, 1);
    text(36, 768, 'F1', 8.5, `Subject: ${trunc(subjAscii, 32)}${unitAscii ? ' | ' + unitAscii : ''}  |  Session: ${sessAscii}  |  Date: ${dateAscii}`, 0.8, 0.85, 0.92);

    // Summary Strip
    rect(24, 736, 547, 20, 0.95, 0.96, 0.98, true);
    rect(24, 736, 547, 20, 0.78, 0.82, 0.88, false);
    text(32, 743, 'F2', 8.5, `Total Appeared: ${rows.length}   |   Max Marks -> Objective: ${objTotal}  +  Written: ${subTotal}  =  Grand Total: ${grandTotal}   |   Page ${p + 1} of ${totalPages}`, 0.06, 0.09, 0.16);

    // Table Header
    const thY = 710;
    rect(24, thY, 547, 20, 0.12, 0.16, 0.24, true);
    text(30, thY + 6, 'F2', 8, 'RANK', 1, 1, 1);
    text(62, thY + 6, 'F2', 8, 'ROLL NO', 1, 1, 1);
    text(118, thY + 6, 'F2', 8, 'STUDENT NAME', 1, 1, 1);
    text(234, thY + 6, 'F2', 8, 'FATHER NAME', 1, 1, 1);
    text(344, thY + 6, 'F2', 8, 'MOBILE', 1, 1, 1);
    text(406, thY + 6, 'F2', 8, `OBJ(/${objTotal})`, 1, 1, 1);
    text(454, thY + 6, 'F2', 8, `SUB(/${subTotal})`, 1, 1, 1);
    text(504, thY + 6, 'F2', 8, `TOT(/${grandTotal})`, 1, 1, 1);

    // Table Rows
    let y = thY - 19;
    if (!slice.length) {
      text(180, y - 10, 'F1', 10, 'No marks entered yet for this test sheet.', 0.4, 0.45, 0.52);
    } else {
      slice.forEach((row, i) => {
        if (i % 2 === 1) rect(24, y, 547, 19, 0.97, 0.98, 0.99, true);
        line(24, y, 571, y, 0.5, 0.85, 0.88, 0.92);
        const isTop3 = row.rank <= 3;
        text(33, y + 6, 'F2', 8.5, `#${row.rank}`, isTop3 ? 0.72 : 0.06, isTop3 ? 0.35 : 0.09, isTop3 ? 0.02 : 0.16);
        text(62, y + 6, 'F1', 8, trunc(row.roll, 11));
        text(118, y + 6, 'F2', 8, trunc(row.name, 22));
        text(234, y + 6, 'F1', 8, trunc(row.fatherName, 20));
        text(344, y + 6, 'F1', 8, trunc(row.mobileLast4, 11));
        text(412, y + 6, 'F1', 8.2, String(row.objMarks));
        text(460, y + 6, 'F1', 8.2, String(row.subMarks));
        text(508, y + 6, 'F2', 8.2, `${row.gotTotal} (${row.pct}%)`);
        y -= 19;
      });
    }

    // Outer table border
    rect(24, Math.max(40, y + 19), 547, thY + 20 - Math.max(40, y + 19), 0.7, 0.75, 0.82, false);

    // Footer
    text(24, 24, 'F1', 7.5, `Generated by BBCC Skill Hub  |  Auto-Delete Date: ${toPdfAscii(doc.autoDeleteDate || '-')}`, 0.4, 0.45, 0.52);
    text(455, 24, 'F2', 7.5, 'Signature / Director', 0.25, 0.3, 0.38);

    pageStreams.push(cmds.join('\n'));
  }

  // Assemble PDF objects
  const objs = [];
  const addObj = (body) => { objs.push(body); return objs.length; };

  const f1Id = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const f2Id = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>');
  const pagesId = addObj(''); // placeholder
  const pageIds = [];

  for (const streamStr of pageStreams) {
    const streamLen = Buffer.byteLength(streamStr, 'latin1');
    const contentId = addObj(`<< /Length ${streamLen} >>\nstream\n${streamStr}\nendstream`);
    const pageId = addObj(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 ${f1Id} 0 R /F2 ${f2Id} 0 R >> >> /Contents ${contentId} 0 R >>`);
    pageIds.push(pageId);
  }

  objs[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;
  const catalogId = addObj(`<< /Type /Catalog /Pages ${pagesId} 0 R >>`);

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (let i = 0; i < objs.length; i++) {
    offsets.push(Buffer.byteLength(pdf, 'latin1'));
    pdf += `${i + 1} 0 obj\n${objs[i]}\nendobj\n`;
  }
  const xrefOffset = Buffer.byteLength(pdf, 'latin1');
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objs.length; i++) {
    pdf += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
  }
  pdf += `trailer\n<< /Size ${objs.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  return { buffer: Buffer.from(pdf, 'latin1'), rows, objTotal, subTotal, grandTotal };
}

module.exports = { buildRankedRows, generateRankedResultPdfBuffer };
