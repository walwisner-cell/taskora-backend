// v212: pictures and videos in ads.
//
// An admin adds one picture or one short video to an ad request. The files
// are public (the ad is public), kept under UPLOADS_DIR/ads, and are checked
// here before they are kept:
//   - a picture: JPEG, PNG or WebP, up to 5 MB, really a picture;
//   - a video: MP4 or WebM, up to 25 MB, 6 to 30 seconds long. An MP4 must
//     use H.264 video: H.265 (HEVC), which iPhones record by default, does
//     not play on many Android phones or in Chrome, so it is turned away
//     with a note on how to export it again;
//   - a cover picture for a video (shown before it plays), up to 2 MB;
//   - a captions file (.vtt), up to 200 KB.
// Nothing about the visitor is kept: only totals (seen, played, watched to
// the end, pressed), as for text ads since v107.
const fs = require('fs');
const path = require('path');
const { UPLOADS_DIR, verifyImageMagicBytes, verifyVideoMagicBytes } = require('./uploads');

const AD_DIR = path.join(UPLOADS_DIR, 'ads');
const LIMITS = {
  imageBytes: 5 * 1024 * 1024,
  videoBytes: 25 * 1024 * 1024,
  posterBytes: 2 * 1024 * 1024,
  captionsBytes: 200 * 1024,
  minSeconds: 6,
  maxSeconds: 30,
  minWidth: 640,
  logoBytes: 1024 * 1024, // v214
  logoMinPx: 96,
};
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const VIDEO_TYPES = ['video/mp4', 'video/webm'];
const PLACEMENTS = ['home', 'market'];
const CTA_LABELS = ['Learn more', 'Visit store', 'Call now', 'Book now', 'Shop now', 'See this pro'];

function ensureDir() { fs.mkdirSync(AD_DIR, { recursive: true }); return AD_DIR; }

// Reads an MP4's boxes: how long it is, how big the picture is, which video
// codec it uses, and whether the index (moov) comes before the pictures
// (mdat), which lets a phone start playing before the whole file arrives.
function readMp4(filePath) {
  const buf = fs.readFileSync(filePath);
  const out = { seconds: null, width: 0, height: 0, codec: null, fastStart: null };
  const CONTAINERS = new Set(['moov', 'trak', 'mdia', 'minf', 'stbl']);
  let sawMdat = false;
  function walk(start, end, depth) {
    let p = start;
    while (p + 8 <= end) {
      let size = buf.readUInt32BE(p);
      const type = buf.toString('latin1', p + 4, p + 8);
      let head = 8;
      if (size === 1) { if (p + 16 > end) return; size = Number(buf.readBigUInt64BE(p + 8)); head = 16; }
      else if (size === 0) size = end - p;
      if (size < head || p + size > end) return;
      if (depth === 0 && type === 'mdat') sawMdat = true;
      if (depth === 0 && type === 'moov' && out.fastStart === null) out.fastStart = !sawMdat;
      const body = p + head;
      if (type === 'mvhd') {
        const v = buf[body];
        const timescale = v === 1 ? buf.readUInt32BE(body + 20) : buf.readUInt32BE(body + 12);
        const duration = v === 1 ? Number(buf.readBigUInt64BE(body + 24)) : buf.readUInt32BE(body + 16);
        if (timescale > 0) out.seconds = duration / timescale;
      } else if (type === 'tkhd' && size >= head + 84) {
        const w = buf.readUInt32BE(p + size - 8) / 65536, h = buf.readUInt32BE(p + size - 4) / 65536;
        if (w * h > out.width * out.height) { out.width = Math.round(w); out.height = Math.round(h); }
      } else if (type === 'stsd' && size >= head + 16) {
        const fmt = buf.toString('latin1', body + 12, body + 16);
        if (['avc1', 'avc3', 'hvc1', 'hev1', 'av01', 'vp09'].includes(fmt) && !out.codec) out.codec = fmt;
      } else if (CONTAINERS.has(type)) {
        walk(body, p + size, depth + 1);
      }
      p += size;
    }
  }
  walk(0, buf.length, 0);
  return out;
}

// What is wrong with a video, in words an admin can act on, or null.
function checkVideo(filePath, mimetype, reported = {}) {
  if (!verifyVideoMagicBytes(filePath, mimetype)) return { error: 'This file is not a real MP4 or WebM video.' };
  let seconds = Number(reported.durationSec), width = Number(reported.width) || 0, height = Number(reported.height) || 0, codec = null, fastStart = null;
  if (mimetype === 'video/mp4') {
    let info;
    try { info = readMp4(filePath); } catch (e) { return { error: 'This MP4 file could not be read. Export it again and try once more.' }; }
    if (info.seconds != null) seconds = info.seconds;
    if (info.width) { width = info.width; height = info.height; }
    codec = info.codec; fastStart = info.fastStart;
    if (codec === 'hvc1' || codec === 'hev1') return { error: 'This video uses H.265 (HEVC), which many Android phones and Chrome cannot play. Export it again as MP4 with H.264 video (on an iPhone: Settings, Camera, Formats, Most Compatible) and upload that.' };
    if (codec && !['avc1', 'avc3'].includes(codec)) return { error: `This MP4 uses ${codec} video, which many phones cannot play. Export it again as MP4 with H.264 video.` };
  }
  if (!Number.isFinite(seconds) || seconds <= 0) return { error: 'The length of this video could not be read. Export it again as MP4 (H.264) and try once more.' };
  if (seconds < LIMITS.minSeconds - 0.25) return { error: `The video is ${seconds.toFixed(1)} seconds long. An ad video must be ${LIMITS.minSeconds} to ${LIMITS.maxSeconds} seconds.` };
  if (seconds > LIMITS.maxSeconds + 0.5) return { error: `The video is ${Math.round(seconds)} seconds long. An ad video must be ${LIMITS.minSeconds} to ${LIMITS.maxSeconds} seconds: cut it shorter.` };
  if (width && width < LIMITS.minWidth && height < LIMITS.minWidth) return { error: `The video is ${width} × ${height}. It must be at least ${LIMITS.minWidth} pixels wide, or it looks blurred.` };
  return { seconds: Math.round(seconds * 10) / 10, width, height, codec, fastStart };
}

function checkCaptions(filePath) {
  try {
    const head = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '').slice(0, 6);
    return head === 'WEBVTT';
  } catch (e) { return false; }
}

// v214: the width and height of a PNG, JPEG or WebP picture, read from its
// header (no image library needed). Returns null if it can't be read.
function imageSize(filePath) {
  try {
    const b = fs.readFileSync(filePath);
    if (b.length > 24 && b.readUInt32BE(0) === 0x89504e47) return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
    if (b.length > 30 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') {
      const kind = b.toString('latin1', 12, 16);
      if (kind === 'VP8X') return { width: 1 + b.readUIntLE(24, 3), height: 1 + b.readUIntLE(27, 3) };
      if (kind === 'VP8 ') return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
      if (kind === 'VP8L') { const n = b.readUInt32LE(21); return { width: (n & 0x3fff) + 1, height: ((n >> 14) & 0x3fff) + 1 }; }
      return null;
    }
    if (b[0] === 0xff && b[1] === 0xd8) {
      let p = 2;
      while (p + 9 < b.length) {
        if (b[p] !== 0xff) { p++; continue; }
        const m = b[p + 1];
        if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { p += 2; continue; }
        const len = b.readUInt16BE(p + 2);
        if ((m >= 0xc0 && m <= 0xc3) || (m >= 0xc5 && m <= 0xc7) || (m >= 0xc9 && m <= 0xcb) || (m >= 0xcd && m <= 0xcf)) return { width: b.readUInt16BE(p + 7), height: b.readUInt16BE(p + 5) };
        p += 2 + len;
      }
    }
  } catch (e) { /* unreadable */ }
  return null;
}

// v214: an ad's logo (the business's own), kept beside its pictures.
function removeLogo(logo) {
  const f = logo && logo.file;
  if (!f || f.includes('/') || f.includes('\\') || f.includes('..')) return;
  fs.unlink(path.join(AD_DIR, f), () => {});
}
function publicLogoUrl(logo) { return logo && logo.file ? `/uploads/ads/${encodeURIComponent(logo.file)}` : null; }

function removeFiles(media) {
  if (!media) return;
  for (const f of [media.file, media.posterFile, media.captionsFile]) {
    if (!f || f.includes('/') || f.includes('\\') || f.includes('..')) continue;
    fs.unlink(path.join(AD_DIR, f), () => {});
  }
}

// The part of the media anyone may see.
function publicMedia(media) {
  if (!media || !media.file) return null;
  const url = (f) => (f ? `/uploads/ads/${encodeURIComponent(f)}` : null);
  return {
    kind: media.kind === 'video' ? 'video' : 'image',
    url: url(media.file),
    posterUrl: url(media.posterFile),
    captionsUrl: url(media.captionsFile),
    durationSec: media.durationSec || null,
    width: media.width || null,
    height: media.height || null,
    alt: media.alt || '',
  };
}

function cleanPlacements(list) {
  const arr = Array.isArray(list) ? list : [];
  const ok = [...new Set(arr.map(x => String(x || '').trim().toLowerCase()).filter(x => PLACEMENTS.includes(x)))];
  return ok;
}

module.exports = { imageSize, removeLogo, publicLogoUrl, AD_DIR, LIMITS, IMAGE_TYPES, VIDEO_TYPES, PLACEMENTS, CTA_LABELS, ensureDir, readMp4, checkVideo, checkCaptions, removeFiles, publicMedia, cleanPlacements, verifyImageMagicBytes };
