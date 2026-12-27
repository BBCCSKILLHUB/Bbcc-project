// Pure-JS PNG Official BBCC Fee Bill / Receipt Generator (with BBCC Logo)
const fs = require('fs');
const path = require('path');
const { PNG } = require('pngjs');

const LOGO_PATH = path.join(__dirname, 'public', 'icons', 'icon-192.png');

// Compact 5x7 uppercase/ASCII bitmap font for crisp, zero-dependency rendering
const FONT5X7 = {
  ' ': [0,0,0,0,0,0,0],
  '!': [4,4,4,4,4,0,4],
  '"': [10,10,0,0,0,0,0],
  '#': [10,31,10,10,31,10,0],
  '%': [25,26,4,8,11,19,0],
  '&': [12,18,20,8,21,18,13],
  "'": [4,4,8,0,0,0,0],
  '(': [2,4,8,8,8,4,2],
  ')': [8,4,2,2,2,4,8],
  '*': [0,10,4,31,4,10,0],
  '+': [0,4,4,31,4,4,0],
  ',': [0,0,0,0,0,4,8],
  '-': [0,0,0,31,0,0,0],
  '.': [0,0,0,0,0,0,4],
  '/': [1,2,4,4,8,16,0],
  '0': [14,17,19,21,25,17,14],
  '1': [4,12,4,4,4,4,14],
  '2': [14,17,1,2,4,8,31],
  '3': [31,2,4,2,1,17,14],
  '4': [2,6,10,18,31,2,2],
  '5': [31,16,30,1,1,17,14],
  '6': [6,8,16,30,17,17,14],
  '7': [31,1,2,4,8,8,8],
  '8': [14,17,17,14,17,17,14],
  '9': [14,17,17,15,1,2,12],
  ':': [0,4,0,0,0,4,0],
  ';': [0,4,0,0,0,4,8],
  '=': [0,0,31,0,31,0,0],
  '?': [14,17,1,2,4,0,4],
  '@': [14,17,23,21,23,16,14],
  'A': [14,17,17,31,17,17,17],
  'B': [30,17,17,30,17,17,30],
  'C': [14,17,16,16,16,17,14],
  'D': [28,18,17,17,17,18,28],
  'E': [31,16,16,30,16,16,31],
  'F': [31,16,16,30,16,16,16],
  'G': [14,17,16,23,17,17,15],
  'H': [17,17,17,31,17,17,17],
  'I': [14,4,4,4,4,4,14],
  'J': [7,2,2,2,18,18,12],
  'K': [17,18,20,24,20,18,17],
  'L': [16,16,16,16,16,16,31],
  'M': [17,27,21,21,17,17,17],
  'N': [17,25,21,19,17,17,17],
  'O': [14,17,17,17,17,17,14],
  'P': [30,17,17,30,16,16,16],
  'Q': [14,17,17,17,21,18,13],
  'R': [30,17,17,30,20,18,17],
  'S': [15,16,16,14,1,1,30],
  'T': [31,4,4,4,4,4,4],
  'U': [17,17,17,17,17,17,14],
  'V': [17,17,17,17,17,10,4],
  'W': [17,17,17,21,21,27,17],
  'X': [17,17,10,4,10,17,17],
  'Y': [17,17,10,4,4,4,4],
  'Z': [31,1,2,4,8,16,31],
  '|': [4,4,4,4,4,4,4]
};

function sanitizeAscii(s) {
  return String(s || '')
    .replace(/₹/g, 'RS.')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

function setPx(png, x, y, r, g, b, a = 255) {
  if (x < 0 || y < 0 || x >= png.width || y >= png.height) return;
  const idx = (png.width * y + x) << 2;
  if (a === 255) {
    png.data[idx] = r; png.data[idx + 1] = g; png.data[idx + 2] = b; png.data[idx + 3] = 255;
  } else {
    const al = a / 255;
    png.data[idx] = Math.round(png.data[idx] * (1 - al) + r * al);
    png.data[idx + 1] = Math.round(png.data[idx + 1] * (1 - al) + g * al);
    png.data[idx + 2] = Math.round(png.data[idx + 2] * (1 - al) + b * al);
    png.data[idx + 3] = 255;
  }
}

function fillRect(png, x, y, w, h, col) {
  for (let yy = y; yy < y + h; yy++) {
    for (let xx = x; xx < x + w; xx++) {
      setPx(png, xx, yy, col[0], col[1], col[2], col[3] ?? 255);
    }
  }
}

function drawBorder(png, x, y, w, h, col, thick = 2) {
  fillRect(png, x, y, w, thick, col);
  fillRect(png, x, y + h - thick, w, thick, col);
  fillRect(png, x, y, thick, h, col);
  fillRect(png, x + w - thick, y, thick, h, col);
}

function drawText(png, text, x, y, scale, col, maxChars = 60) {
  const clean = sanitizeAscii(text).slice(0, maxChars);
  let cx = x;
  for (const ch of clean) {
    const glyph = FONT5X7[ch] || FONT5X7[' '];
    for (let row = 0; row < 7; row++) {
      const bits = glyph[row];
      for (let colIdx = 0; colIdx < 5; colIdx++) {
        if ((bits >> (4 - colIdx)) & 1) {
          fillRect(png, cx + colIdx * scale, y + row * scale, scale, scale, col);
        }
      }
    }
    cx += 6 * scale;
  }
}

function drawLogoScaled(png, dx, dy, size) {
  try {
    if (!fs.existsSync(LOGO_PATH)) return false;
    const logo = PNG.sync.read(fs.readFileSync(LOGO_PATH));
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const sx = Math.floor((x / size) * logo.width);
        const sy = Math.floor((y / size) * logo.height);
        const sIdx = (logo.width * sy + sx) << 2;
        const a = logo.data[sIdx + 3];
        if (a > 10) setPx(png, dx + x, dy + y, logo.data[sIdx], logo.data[sIdx + 1], logo.data[sIdx + 2], a);
      }
    }
    return true;
  } catch { return false; }
}

function generateBillPngBuffer(rec = {}) {
  const W = 780;
  const hist = Array.isArray(rec.paymentHistory) && rec.paymentHistory.length
    ? rec.paymentHistory.slice(0, 8)
    : (rec.totalPaid > 0 ? [`PAID RS. ${rec.totalPaid}`] : ['NO PAYMENT RECORDED YET']);
  const H = 640 + Math.max(1, hist.length) * 32;
  const png = new PNG({ width: W, height: H });

  // White paper background
  fillRect(png, 0, 0, W, H, [248, 250, 252, 255]);
  drawBorder(png, 14, 14, W - 28, H - 28, [15, 39, 71, 255], 3);

  // Navy + Gold Header
  fillRect(png, 17, 17, W - 34, 128, [11, 20, 40, 255]);
  fillRect(png, 17, 145, W - 34, 6, [245, 197, 66, 255]);

  // BBCC Logo in top-left
  fillRect(png, 34, 31, 96, 96, [255, 255, 255, 255]);
  drawLogoScaled(png, 36, 33, 92);

  // Institute Title
  drawText(png, 'BBCC SKILL HUB', 150, 34, 4, [245, 197, 66, 255], 24);
  drawText(png, 'BAL BHARTI COACHING CENTRE', 150, 74, 2, [226, 232, 240, 255], 38);
  drawText(png, 'CHAKDAH CHOWK, MADHUBANI | PH: 9971095964', 150, 102, 2, [148, 163, 184, 255], 44);

  // Bill Title Banner
  fillRect(png, 34, 168, W - 68, 42, [226, 232, 240, 255]);
  drawText(png, 'OFFICIAL FEE BILL / PAYMENT RECEIPT', 52, 180, 2, [15, 39, 71, 255], 44);
  const billNo = rec.billNo || ('BBCC-' + String(Date.now()).slice(-6));
  const today = new Date().toISOString().slice(0, 10);
  drawText(png, `BILL: ${billNo}`, 550, 180, 2, [180, 83, 9, 255], 16);

  // Student Details Box
  fillRect(png, 34, 224, W - 68, 170, [255, 255, 255, 255]);
  drawBorder(png, 34, 224, W - 68, 170, [203, 213, 225, 255], 2);
  drawText(png, `STUDENT NAME : ${rec.name || 'STUDENT'}`, 52, 242, 2, [15, 23, 42, 255], 46);
  drawText(png, `ROLL / ID    : ${rec.roll || '-'}   |   COURSE: ${rec.course || 'BBCC'}`, 52, 274, 2, [51, 65, 85, 255], 48);
  drawText(png, `MOBILE       : ${rec.phone || '-'}`, 52, 306, 2, [51, 65, 85, 255], 42);
  drawText(png, `ADMISSION DT : ${rec.admissionDate || '-'}`, 52, 338, 2, [51, 65, 85, 255], 42);
  drawText(png, `RECEIPT DATE : ${today}`, 52, 368, 2, [100, 116, 139, 255], 42);

  // Payment History Section
  let py = 412;
  fillRect(png, 34, py, W - 68, 34, [15, 39, 71, 255]);
  drawText(png, 'PAYMENT HISTORY (KAB-KAB & KITNA PAY KIYA)', 50, py + 10, 2, [245, 197, 66, 255], 48);
  py += 40;
  for (let i = 0; i < hist.length; i++) {
    fillRect(png, 34, py, W - 68, 30, i % 2 === 0 ? [255, 255, 255, 255] : [241, 245, 249, 255]);
    drawBorder(png, 34, py, W - 68, 30, [226, 232, 240, 255], 1);
    drawText(png, `${i + 1}. ${hist[i]}`, 50, py + 8, 2, [30, 41, 59, 255], 50);
    py += 32;
  }

  // Totals Box
  py += 14;
  const totalPaid = Math.max(0, Math.round(Number(rec.totalPaid) || 0));
  const due = Math.max(0, Math.round(Number(rec.due) || 0));
  fillRect(png, 34, py, 340, 68, [220, 252, 231, 255]);
  drawBorder(png, 34, py, 340, 68, [22, 163, 74, 255], 2);
  drawText(png, 'TOTAL PAID', 54, py + 12, 2, [21, 128, 61, 255], 20);
  drawText(png, `RS. ${totalPaid}/-`, 54, py + 36, 3, [20, 83, 45, 255], 15);

  const dueBg = due > 0 ? [254, 226, 226, 255] : [224, 242, 254, 255];
  const dueBd = due > 0 ? [220, 38, 38, 255] : [2, 132, 199, 255];
  const dueTxt = due > 0 ? [153, 27, 27, 255] : [7, 89, 133, 255];
  fillRect(png, 406, py, 340, 68, dueBg);
  drawBorder(png, 406, py, 340, 68, dueBd, 2);
  drawText(png, due > 0 ? 'DUE BALANCE' : 'STATUS: PAID', 426, py + 12, 2, dueTxt, 20);
  drawText(png, `RS. ${due}/-`, 426, py + 36, 3, dueTxt, 15);

  // Footer
  py += 88;
  drawText(png, 'GENERATED BY BBCC SKILL HUB | VERIFIED OFFICIAL BILL', 54, py, 2, [100, 116, 139, 255], 54);

  const buffer = PNG.sync.write(png);
  return { buffer, dataUrl: 'data:image/png;base64,' + buffer.toString('base64') };
}

function generateFestivalPosterPngBuffer({ festivalName = 'HAPPY FESTIVAL', dateStr = '', subtitle = 'WARM WISHES FROM BAL BHARTI COACHING CENTRE' } = {}) {
  const W = 800, H = 560;
  const png = new PNG({ width: W, height: H });
  // Deep festive royal gradient-like background
  fillRect(png, 0, 0, W, H, [15, 23, 42, 255]);
  fillRect(png, 14, 14, W - 28, H - 28, [22, 36, 71, 255]);
  drawBorder(png, 14, 14, W - 28, H - 28, [245, 197, 66, 255], 5);
  drawBorder(png, 26, 26, W - 52, H - 52, [56, 189, 248, 255], 2);

  // Festive top gold ribbon
  fillRect(png, 28, 28, W - 56, 108, [180, 83, 9, 255]);
  drawLogo(png, 44, 38, 88);
  drawText(png, 'BAL BHARTI COACHING CENTRE', 150, 52, 3, [254, 240, 138, 255], 34);
  drawText(png, 'BBCC SKILL HUB  |  MADHUBANI (BIHAR)', 150, 92, 2, [255, 255, 255, 255], 44);

  // Center festive card
  fillRect(png, 50, 166, W - 100, 270, [11, 18, 36, 255]);
  drawBorder(png, 50, 166, W - 100, 270, [245, 197, 66, 255], 3);
  drawText(png, '*** FESTIVE GREETINGS ***', 220, 192, 2, [56, 189, 248, 255], 36);
  const fTitle = sanitizeAscii(festivalName).slice(0, 24) || 'HAPPY FESTIVAL';
  const titleX = Math.max(66, Math.round((W - fTitle.length * 24) / 2));
  drawText(png, fTitle, titleX, 244, 4, [245, 197, 66, 255], 24);
  drawText(png, subtitle || 'WISHING YOU JOY, SUCCESS & BRIGHT FUTURE!', 86, 318, 2, [226, 232, 240, 255], 50);
  if (dateStr) {
    drawText(png, `DATE: ${dateStr}`, 300, 364, 2, [52, 211, 153, 255], 28);
  }
  drawText(png, 'SANTOSH SIR & JAGANNATH SIR | HELPLINE: 9971095964', 86, 404, 2, [253, 224, 71, 255], 54);

  // Footer
  fillRect(png, 28, H - 84, W - 56, 56, [15, 39, 71, 255]);
  drawText(png, 'PORTAL: BALBHARTICOACHINGCENTER.ONRENDER.COM', 120, H - 64, 2, [245, 197, 66, 255], 52);

  const buffer = PNG.sync.write(png);
  return { buffer, dataUrl: 'data:image/png;base64,' + buffer.toString('base64') };
}

module.exports = { generateBillPngBuffer, generateFestivalPosterPngBuffer };
