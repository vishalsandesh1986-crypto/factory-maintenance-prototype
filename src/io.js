// Files in and out: photo shrink, QR codes, QR scanner, Excel (.xlsx) writer, print/PDF.
import QRCode from 'qrcode';

// ---------- photo: shrink on the phone before upload (keeps free storage small) ----------
export function shrinkPhoto(file, maxSide, quality) {
  maxSide = maxSide || 1280; quality = quality || 0.6;
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onerror = () => reject(new Error('read'));
    fr.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('image'));
      img.onload = () => {
        const k = Math.min(1, maxSide / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL('image/jpeg', quality));
      };
      img.src = fr.result;
    };
    fr.readAsDataURL(file);
  });
}

// ---------- QR ----------
export function machineUrl(code) {
  return location.origin + location.pathname + '#/m/' + encodeURIComponent(code);
}
export function qrDataUrl(text) { return QRCode.toDataURL(text, { margin: 1, width: 360, errorCorrectionLevel: 'M' }); }

let jsQR = null; // loaded only on phones without a built-in QR reader
// Camera scanner. Uses the phone's built-in detector when it has one, otherwise jsQR.
export function startScanner(video, onCode) {
  let stream = null, stopped = false, detector = null;
  const canvas = document.createElement('canvas');
  if (typeof window.BarcodeDetector !== 'undefined') {
    try { detector = new window.BarcodeDetector({ formats: ['qr_code'] }); } catch (e) { detector = null; }
  }
  async function tick() {
    if (stopped) return;
    if (video.readyState >= 2) {
      try {
        let text = null;
        if (detector) {
          const r = await detector.detect(video);
          if (r && r[0]) text = r[0].rawValue;
        } else {
          if (!jsQR) jsQR = (await import('jsqr')).default;
          const w = canvas.width = video.videoWidth, h = canvas.height = video.videoHeight;
          const g = canvas.getContext('2d'); g.drawImage(video, 0, 0, w, h);
          const r = jsQR(g.getImageData(0, 0, w, h).data, w, h);
          if (r) text = r.data;
        }
        if (text) { onCode(text); return; }
      } catch (e) { /* keep trying */ }
    }
    setTimeout(tick, 250);
  }
  const p = navigator.mediaDevices && navigator.mediaDevices.getUserMedia
    ? navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false })
    : Promise.reject(new Error('no camera'));
  const ready = p.then((s) => {
    stream = s; video.srcObject = s; video.setAttribute('playsinline', 'true'); video.muted = true;
    return video.play();
  }).then(() => { tick(); });
  return {
    ready,
    stop() { stopped = true; if (stream) stream.getTracks().forEach((tr) => tr.stop()); },
  };
}
export function codeFromScan(text) {
  const m = /#\/m\/([^?#]+)/.exec(text);
  return decodeURIComponent(m ? m[1] : text).trim();
}

// ---------- Excel (.xlsx) without any library: a zip with a few XML files ----------
const CRC = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(b) { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function utf8(s) { return new TextEncoder().encode(s); }
function zip(files) {
  const parts = [], central = []; let off = 0;
  for (const f of files) {
    const name = utf8(f.name), data = utf8(f.text), crc = crc32(data);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
    h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, name.length, true);
    parts.push(new Uint8Array(h.buffer), name, data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true);
    c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, name.length, true);
    c.setUint32(42, off, true);
    central.push(new Uint8Array(c.buffer), name);
    off += 30 + name.length + data.length;
  }
  let csize = 0; for (const c of central) csize += c.length;
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
  e.setUint32(12, csize, true); e.setUint32(16, off, true);
  const all = parts.concat(central, [new Uint8Array(e.buffer)]);
  let len = 0; for (const a of all) len += a.length;
  const out = new Uint8Array(len); let p = 0; for (const a of all) { out.set(a, p); p += a.length; }
  return out;
}
const xe = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
function colName(i) { let s = ''; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; }
function sheetXml(rows) {
  let x = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>';
  const widths = [];
  rows.forEach((r) => r.forEach((v, i) => { widths[i] = Math.min(45, Math.max(widths[i] || 8, String(v == null ? '' : v).length + 2)); }));
  if (widths.length) x += '<cols>' + widths.map((w, i) => '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"/>').join('') + '</cols>';
  x += '<sheetData>';
  rows.forEach((r, ri) => {
    x += '<row r="' + (ri + 1) + '">';
    r.forEach((v, ci) => {
      const ref = colName(ci) + (ri + 1), st = ri === 0 ? ' s="1"' : '';
      if (v === null || v === undefined || v === '') return;
      if (typeof v === 'number' && isFinite(v)) x += '<c r="' + ref + '"' + st + '><v>' + v + '</v></c>';
      else x += '<c r="' + ref + '" t="inlineStr"' + st + '><is><t xml:space="preserve">' + xe(v) + '</t></is></c>';
    });
    x += '</row>';
  });
  return x + '</sheetData></worksheet>';
}
export function buildXlsx(sheets) {
  const safe = sheets.map((s, i) => ({ name: (String(s.name).replace(/[\\/?*[\]:]/g, ' ').slice(0, 31) || 'Sheet' + (i + 1)), rows: s.rows }));
  const files = [
    { name: '[Content_Types].xml', text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      safe.map((s, i) => '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join('') + '</Types>' },
    { name: '_rels/.rels', text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
    { name: 'xl/workbook.xml', text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' +
      safe.map((s, i) => '<sheet name="' + xe(s.name) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>').join('') + '</sheets></workbook>' },
    { name: 'xl/_rels/workbook.xml.rels', text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      safe.map((s, i) => '<Relationship Id="rId' + (i + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>').join('') +
      '<Relationship Id="rId' + (safe.length + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>' },
    { name: 'xl/styles.xml', text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>' },
  ].concat(safe.map((s, i) => ({ name: 'xl/worksheets/sheet' + (i + 1) + '.xml', text: sheetXml(s.rows) })));
  return zip(files);
}
export function download(bytes, filename, mime) {
  const blob = new Blob([bytes], { type: mime || 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.rel = 'noopener';
  document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 4000);
}

// ---------- print / save as PDF (the phone's own "Print → Save as PDF") ----------
export function printHtml(html) {
  let el = document.getElementById('print');
  if (!el) { el = document.createElement('div'); el.id = 'print'; document.body.appendChild(el); }
  el.innerHTML = html;
  const imgs = el.querySelectorAll('img');
  let left = imgs.length;
  const go = () => setTimeout(() => window.print(), 150);
  if (!left) return go();
  for (let i = 0; i < imgs.length; i++) {
    if (imgs[i].complete) { if (--left === 0) go(); } else imgs[i].onload = imgs[i].onerror = () => { if (--left === 0) go(); };
  }
}
export function htmlTable(head, rows) {
  const e = (v) => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  return '<table><thead><tr>' + head.map((h) => '<th>' + e(h) + '</th>').join('') + '</tr></thead><tbody>' +
    rows.map((r) => '<tr>' + r.map((v) => '<td>' + e(v) + '</td>').join('') + '</tr>').join('') + '</tbody></table>';
}
