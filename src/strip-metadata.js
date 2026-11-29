// v190: take the hidden information out of photos before anyone else can see them.
//
// A photo taken on a phone carries "metadata": very often the exact GPS position where it was
// taken (usually the person's home), the date and time, and the phone's make and serial. Anyone
// who downloads a profile photo, a Market or Store picture or a rental photo could read it.
// Privacy laws (GDPR "data minimisation", Liberia's and the US states' privacy rules) expect a
// service not to publish more personal data than it needs, so this removes it.
//
// It keeps the one thing that matters for showing the picture: which way up it is (the EXIF
// "Orientation"). Without it, many phone photos would appear on their side.
//
// JPEG: APP1 (EXIF, XMP), APP13 (Photoshop/IPTC) and COM segments are removed; a tiny new EXIF
//       with only the orientation is put back when the photo had one.
// PNG:  eXIf, tEXt, iTXt, zTXt and tIME chunks are removed.
// WebP: EXIF and XMP chunks are removed, and the header flags are corrected.
// GIF and anything else: left as it is.
// Pure JavaScript, no extra packages. If anything is unexpected, the file is left unchanged.
'use strict';
const fs = require('fs');

function jpegOrientation(app1) {
  // app1 = the bytes after the APP1 length: "Exif\0\0" + TIFF
  try {
    if (app1.toString('latin1', 0, 6) !== 'Exif\0\0') return null;
    const t = app1.subarray(6);
    const le = t.toString('latin1', 0, 2) === 'II';
    const u16 = (o) => (le ? t.readUInt16LE(o) : t.readUInt16BE(o));
    const u32 = (o) => (le ? t.readUInt32LE(o) : t.readUInt32BE(o));
    const ifd = u32(4); const n = u16(ifd);
    for (let i = 0; i < n; i++) {
      const e = ifd + 2 + i * 12;
      if (u16(e) === 0x0112) { const v = u16(e + 8); return v >= 1 && v <= 8 ? v : null; }
    }
  } catch (e) { /* not readable: no orientation */ }
  return null;
}
function orientationOnlyApp1(orientation) {
  // "Exif\0\0" + big-endian TIFF header + IFD0 with one entry (0x0112 SHORT 1 = orientation) + next IFD 0
  const b = Buffer.alloc(6 + 8 + 2 + 12 + 4);
  b.write('Exif\0\0', 0, 'latin1');
  b.write('MM', 6, 'latin1'); b.writeUInt16BE(42, 8); b.writeUInt32BE(8, 10);
  b.writeUInt16BE(1, 14);
  b.writeUInt16BE(0x0112, 16); b.writeUInt16BE(3, 18); b.writeUInt32BE(1, 20); b.writeUInt16BE(orientation, 24); b.writeUInt16BE(0, 26);
  b.writeUInt32BE(0, 28);
  const seg = Buffer.alloc(4); seg[0] = 0xFF; seg[1] = 0xE1; seg.writeUInt16BE(b.length + 2, 2);
  return Buffer.concat([seg, b]);
}
function stripJpeg(buf) {
  if (buf[0] !== 0xFF || buf[1] !== 0xD8) return null;
  const parts = [buf.subarray(0, 2)]; let p = 2; let orientation = null; let removed = 0;
  while (p + 4 <= buf.length) {
    if (buf[p] !== 0xFF) return null;
    const marker = buf[p + 1];
    if (marker === 0xDA) { parts.push(buf.subarray(p)); break; } // start of the picture data: copy the rest
    if (marker === 0xD8 || (marker >= 0xD0 && marker <= 0xD7) || marker === 0x01) { parts.push(buf.subarray(p, p + 2)); p += 2; continue; }
    const len = buf.readUInt16BE(p + 2); if (len < 2 || p + 2 + len > buf.length) return null;
    const seg = buf.subarray(p, p + 2 + len);
    const drop = (marker === 0xE1) || (marker === 0xED) || (marker === 0xFE) || (marker >= 0xE2 && marker <= 0xEF && marker !== 0xE2 && marker !== 0xEE);
    // APP2 (ICC colour profile) and APP14 (Adobe colour) are kept: they are about colours, not people
    if (marker === 0xE1 && orientation === null) orientation = jpegOrientation(buf.subarray(p + 4, p + 2 + len));
    if (drop) removed++; else parts.push(seg);
    p += 2 + len;
  }
  if (!removed) return null;
  if (orientation && orientation !== 1) parts.splice(1, 0, orientationOnlyApp1(orientation));
  return Buffer.concat(parts);
}
function stripPng(buf) {
  const sig = '89504e470d0a1a0a';
  if (buf.subarray(0, 8).toString('hex') !== sig) return null;
  const DROP = new Set(['eXIf', 'tEXt', 'iTXt', 'zTXt', 'tIME']);
  const parts = [buf.subarray(0, 8)]; let p = 8; let removed = 0;
  while (p + 12 <= buf.length) {
    const len = buf.readUInt32BE(p); const type = buf.toString('latin1', p + 4, p + 8);
    const end = p + 12 + len; if (end > buf.length) return null;
    if (DROP.has(type)) removed++; else parts.push(buf.subarray(p, end));
    p = end; if (type === 'IEND') break;
  }
  return removed ? Buffer.concat(parts) : null;
}
function stripWebp(buf) {
  if (buf.toString('latin1', 0, 4) !== 'RIFF' || buf.toString('latin1', 8, 12) !== 'WEBP') return null;
  const parts = []; let p = 12; let removed = 0; let vp8x = null;
  while (p + 8 <= buf.length) {
    const type = buf.toString('latin1', p, p + 4); const len = buf.readUInt32LE(p + 4);
    const end = p + 8 + len + (len % 2); if (end > buf.length) return null;
    if (type === 'EXIF' || type === 'XMP ') removed++;
    else { const c = Buffer.from(buf.subarray(p, end)); if (type === 'VP8X') vp8x = c; parts.push(c); }
    p = end;
  }
  if (!removed) return null;
  if (vp8x) vp8x[8] &= ~(0x08 | 0x04); // no EXIF, no XMP any more
  const body = Buffer.concat(parts);
  const head = Buffer.alloc(12); head.write('RIFF', 0, 'latin1'); head.writeUInt32LE(body.length + 4, 4); head.write('WEBP', 8, 'latin1');
  return Buffer.concat([head, body]);
}

// Rewrite the file without its hidden information. Returns true when something was removed.
function stripImageMetadata(filePath) {
  try {
    const buf = fs.readFileSync(filePath);
    const out = stripJpeg(buf) || stripPng(buf) || stripWebp(buf);
    if (!out) return false;
    const tmp = filePath + '.clean';
    fs.writeFileSync(tmp, out); fs.renameSync(tmp, filePath);
    return true;
  } catch (e) {
    console.warn('[strip-metadata] left unchanged:', e.message);
    return false;
  }
}

// Once, for photos uploaded before v190: clean every published photo already on the disk.
// Done slowly (a few files at a time) so the server stays fast; remembered so it runs once.
async function cleanExistingPhotosOnce() {
  const ps = require('./platform-settings');
  try {
    if (await ps.getSetting('photoMetadataCleanedAt')) return;
    const path = require('path'); const { UPLOADS_DIR } = require('./uploads');
    const files = fs.existsSync(UPLOADS_DIR) ? fs.readdirSync(UPLOADS_DIR).filter(f => /\.(jpe?g|png|webp)$/i.test(f)) : [];
    let cleaned = 0;
    for (let i = 0; i < files.length; i++) {
      if (stripImageMetadata(path.join(UPLOADS_DIR, files[i]))) cleaned++;
      if (i % 20 === 19) await new Promise(r => setTimeout(r, 50));
    }
    await ps.setSetting('photoMetadataCleanedAt', new Date().toISOString());
    if (files.length) console.log(`[strip-metadata] cleaned ${cleaned} of ${files.length} published photos`);
  } catch (e) { console.warn('[strip-metadata] the one-time clean-up will try again at the next start:', e.message); }
}

module.exports = { stripImageMetadata, cleanExistingPhotosOnce, _test: { stripJpeg, stripPng, stripWebp, jpegOrientation } };
