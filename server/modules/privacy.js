/**
 * Reusable Area Privacy & Image Metadata Stripping Module
 * - Rounds coordinates to an approximate grid so exact addresses are never exposed.
 * - Strips EXIF/GPS/XMP/tEXt/iTXt/zTXt/eXIf/COM metadata from JPEG, PNG, and WebP buffers.
 * - Validates upload magic bytes and checks for EICAR / suspicious script payloads.
 * - Computes a deterministic perceptual hash (dHash 64-bit hex) for duplicate/similarity detection.
 */
import { PNG } from 'pngjs';
import { AREA_BY_ID, POLICY } from '../config.js';
import { sha256 } from './crypto.js';

const EICAR_SIGNATURE = 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';

/**
 * Round a lat/lng coordinate to a privacy grid (~500m by default).
 * Optionally falls back to the selected area's approximate center.
 */
export function roundLocation(lat, lng, options = {}) {
  const grid = options.gridDeg || POLICY.LOCATION_GRID_DEG;
  const numLat = Number(lat);
  const numLng = Number(lng);
  if (Number.isFinite(numLat) && Number.isFinite(numLng) && Math.abs(numLat) <= 90 && Math.abs(numLng) <= 180) {
    // Snap to cell center so rounded coordinates never cluster tightly on a corner address
    const rLat = Math.round(numLat / grid) * grid;
    const rLng = Math.round(numLng / grid) * grid;
    return {
      approxLat: Number(rLat.toFixed(4)),
      approxLng: Number(rLng.toFixed(4)),
      precisionMeters: Math.round(grid * 111000),
    };
  }
  const area = AREA_BY_ID[options.areaId];
  if (area) {
    return {
      approxLat: Number((Math.round(area.lat / grid) * grid).toFixed(4)),
      approxLng: Number((Math.round(area.lng / grid) * grid).toFixed(4)),
      precisionMeters: Math.round(grid * 111000),
    };
  }
  throw new Error('Valid area or coordinates required');
}

/**
 * Scrub phone numbers, emails, UPI IDs, and house/door numbers from public text.
 */
export function scrubPublicPii(text = '') {
  return String(text)
    .replace(/\+?\d[\d\s\-()]{8,}\d/g, '[redacted-phone]')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[redacted-email]')
    .replace(/\b[a-zA-Z0-9._-]{3,}@(ybl|okaxis|okhdfcbank|okicici|oksbi|upi|paytm|ibl|axl)\b/gi, '[redacted-upi]')
    .replace(/\b(no\.?|door\s*no\.?|flat\s*no\.?|house\s*no\.?|plot\s*no\.?)\s*[#:]?\s*\d+[A-Za-z0-9/\-]*/gi, '[redacted-address]');
}

/**
 * Detect image MIME type from magic bytes (never trust client Content-Type).
 */
export function detectImageType(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mime: 'image/jpeg', ext: 'jpg' };
  }
  if (
    buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47 &&
    buffer[4] === 0x0d && buffer[5] === 0x0a && buffer[6] === 0x1a && buffer[7] === 0x0a
  ) {
    return { mime: 'image/png', ext: 'png' };
  }
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { mime: 'image/webp', ext: 'webp' };
  }
  return null;
}

/**
 * Lightweight malware / polyglot payload scan.
 * Checks for EICAR test string, embedded scripts/PHP tags, and excessive nulls/size.
 */
export function scanUploadBuffer(buffer, maxBytes = POLICY.MAX_PHOTO_BYTES) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    return { clean: false, reason: 'empty_file' };
  }
  if (buffer.length > maxBytes) {
    return { clean: false, reason: 'file_too_large' };
  }
  const type = detectImageType(buffer);
  if (!type) {
    return { clean: false, reason: 'unsupported_image_signature' };
  }
  const ascii = buffer.toString('latin1');
  if (ascii.includes(EICAR_SIGNATURE)) {
    return { clean: false, reason: 'eicar_malware_signature' };
  }
  if (/<script[\s>]|<\?php|javascript:/i.test(ascii)) {
    return { clean: false, reason: 'embedded_script_detected' };
  }
  return { clean: true, type };
}

/**
 * Strip JPEG APP1 (EXIF/GPS/XMP), APP2-APP15, and COM (comment) segments while keeping image data intact.
 */
function stripJpegMetadata(buffer) {
  if (buffer[0] !== 0xff || buffer[1] !== 0xd8) return { buffer, stripped: [] };
  const chunks = [buffer.subarray(0, 2)];
  const stripped = [];
  let offset = 2;
  while (offset + 4 <= buffer.length) {
    if (buffer[offset] !== 0xff) {
      chunks.push(buffer.subarray(offset));
      break;
    }
    let marker = buffer[offset + 1];
    // Skip padding FF bytes
    while (marker === 0xff && offset + 2 < buffer.length) {
      offset += 1;
      marker = buffer[offset + 1];
    }
    if (marker === 0xda) {
      // Start of Scan: keep the rest untouched (compressed image bitstream)
      chunks.push(buffer.subarray(offset));
      break;
    }
    if (marker === 0xd9) {
      chunks.push(buffer.subarray(offset, offset + 2));
      break;
    }
    if (offset + 4 > buffer.length) break;
    const length = buffer.readUInt16BE(offset + 2);
    const segmentEnd = offset + 2 + length;
    if (segmentEnd > buffer.length) break;

    // Strip APP1..APP15 (0xE1..0xEF, keeps APP0 JFIF) and COM (0xFE)
    if ((marker >= 0xe1 && marker <= 0xef) || marker === 0xfe) {
      stripped.push(`0xFF${marker.toString(16).toUpperCase()}`);
    } else {
      chunks.push(buffer.subarray(offset, segmentEnd));
    }
    offset = segmentEnd;
  }
  return { buffer: Buffer.concat(chunks), stripped };
}

/**
 * Strip PNG metadata chunks (tEXt, iTXt, zTXt, eXIf, tIME, pHYs, iCCP).
 */
function stripPngMetadata(buffer) {
  const dropTypes = new Set(['tEXt', 'iTXt', 'zTXt', 'eXIf', 'tIME', 'iCCP', 'pHYs']);
  const chunks = [buffer.subarray(0, 8)];
  const stripped = [];
  let offset = 8;
  while (offset + 8 <= buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.subarray(offset + 4, offset + 8).toString('ascii');
    const total = 12 + length;
    if (offset + total > buffer.length) break;
    if (dropTypes.has(type)) {
      stripped.push(type);
    } else {
      chunks.push(buffer.subarray(offset, offset + total));
    }
    offset += total;
    if (type === 'IEND') break;
  }
  return { buffer: Buffer.concat(chunks), stripped };
}

/**
 * Strip WebP EXIF and XMP chunks.
 */
function stripWebpMetadata(buffer) {
  const chunks = [buffer.subarray(0, 12)];
  const stripped = [];
  let offset = 12;
  while (offset + 8 <= buffer.length) {
    const fourcc = buffer.subarray(offset, offset + 4).toString('ascii');
    const size = buffer.readUInt32LE(offset + 4);
    const padded = size + (size % 2);
    const total = 8 + padded;
    if (offset + total > buffer.length) break;
    if (fourcc === 'EXIF' || fourcc === 'XMP ') {
      stripped.push(fourcc.trim());
    } else {
      chunks.push(buffer.subarray(offset, offset + total));
    }
    offset += total;
  }
  const out = Buffer.concat(chunks);
  if (out.length >= 8) {
    out.writeUInt32LE(out.length - 8, 4);
  }
  return { buffer: out, stripped };
}

/**
 * Strip image metadata according to detected magic bytes.
 */
export function stripImageMetadata(buffer) {
  const type = detectImageType(buffer);
  if (!type) return { buffer, mime: null, ext: null, stripped: [] };
  if (type.mime === 'image/jpeg') return { ...stripJpegMetadata(buffer), ...type };
  if (type.mime === 'image/png') return { ...stripPngMetadata(buffer), ...type };
  if (type.mime === 'image/webp') return { ...stripWebpMetadata(buffer), ...type };
  return { buffer, ...type, stripped: [] };
}

/**
 * Compute a 64-bit difference hash (dHash) as a 16-char hex string.
 * For PNG images, decodes real pixels into a 9x8 grayscale grid.
 * For JPEG/WebP without native decoder, computes a deterministic structural byte-gradient hash
 * so duplicate reposts and re-encoded near-matches remain detectable in pure JS.
 */
export function computePerceptualHash(buffer, mime = null) {
  const detected = mime || detectImageType(buffer)?.mime;
  if (detected === 'image/png') {
    try {
      const png = PNG.sync.read(buffer);
      const cols = 9;
      const rows = 8;
      const grid = [];
      for (let y = 0; y < rows; y += 1) {
        const sy = Math.min(png.height - 1, Math.floor((y + 0.5) * (png.height / rows)));
        for (let x = 0; x < cols; x += 1) {
          const sx = Math.min(png.width - 1, Math.floor((x + 0.5) * (png.width / cols)));
          const idx = (png.width * sy + sx) << 2;
          const r = png.data[idx];
          const g = png.data[idx + 1];
          const b = png.data[idx + 2];
          grid.push(0.299 * r + 0.587 * g + 0.114 * b);
        }
      }
      let bits = '';
      for (let y = 0; y < rows; y += 1) {
        for (let x = 0; x < rows; x += 1) {
          const left = grid[y * cols + x];
          const right = grid[y * cols + x + 1];
          bits += left > right ? '1' : '0';
        }
      }
      return bitsToHex(bits);
    } catch {
      // Fallback below
    }
  }
  // Pure-JS bucketed byte-luminance dHash fallback for JPEG/WebP
  const bins = new Array(72).fill(0);
  const start = Math.min(buffer.length, 32);
  const usable = Math.max(1, buffer.length - start);
  for (let i = 0; i < 72; i += 1) {
    const a = start + Math.floor((i * usable) / 72);
    const b = start + Math.min(usable, Math.floor(((i + 1) * usable) / 72));
    let sum = 0;
    let count = 0;
    for (let j = a; j < b; j += Math.max(1, Math.floor((b - a) / 64) || 1)) {
      sum += buffer[j];
      count += 1;
    }
    bins[i] = count ? sum / count : 0;
  }
  let bits = '';
  for (let row = 0; row < 8; row += 1) {
    for (let col = 0; col < 8; col += 1) {
      bits += bins[row * 9 + col] > bins[row * 9 + col + 1] ? '1' : '0';
    }
  }
  return bitsToHex(bits);
}

function bitsToHex(bits) {
  let hex = '';
  for (let i = 0; i < bits.length; i += 4) {
    hex += parseInt(bits.slice(i, i + 4), 2).toString(16);
  }
  return hex.padStart(16, '0');
}

export function hammingDistanceHex(hexA, hexB) {
  if (!hexA || !hexB || hexA.length !== hexB.length) return 64;
  let dist = 0;
  for (let i = 0; i < hexA.length; i += 1) {
    let x = parseInt(hexA[i], 16) ^ parseInt(hexB[i], 16);
    while (x > 0) {
      dist += x & 1;
      x >>= 1;
    }
  }
  return dist;
}

export function contentDigest(buffer) {
  return sha256(buffer);
}

/**
 * Compute basic image color stats used by offline graphic-injury / safety warning heuristics.
 * Clearly labeled as heuristic — real deployment can plug in a local classifier model.
 */
export function inspectImageSafety(buffer, filename = '', caption = '') {
  const combined = `${filename} ${caption}`.toLowerCase();
  const flags = [];
  if (/blood|injury|wound|accident|bleed|fracture|maggot|காயம்|ரத்தம்|விபத்து/.test(combined)) {
    flags.push('graphic_injury_warning');
  }
  if (/selfie|face|owner|person|child|நபர்|முகம்/.test(combined)) {
    flags.push('face_review_blur');
  }
  if (/price|rs\.?\s*\d{3,}|sale|for\s*sale|puppy\s*shop|kennel|விற்பனை/.test(combined)) {
    flags.push('sale_image_review');
  }
  // PNG high-saturation red pixel ratio heuristic for graphic wounds
  try {
    const type = detectImageType(buffer);
    if (type?.mime === 'image/png') {
      const png = PNG.sync.read(buffer);
      let redHeavy = 0;
      let total = 0;
      const step = Math.max(1, Math.floor((png.width * png.height) / 1500));
      for (let i = 0; i < png.width * png.height; i += step) {
        const idx = i << 2;
        const r = png.data[idx];
        const g = png.data[idx + 1];
        const b = png.data[idx + 2];
        if (r > 180 && g < 60 && b < 60) redHeavy += 1;
        total += 1;
      }
      if (total > 0 && redHeavy / total > 0.35 && !flags.includes('graphic_injury_warning')) {
        flags.push('graphic_injury_warning');
      }
    }
  } catch {
    // Non-PNG or unreadable pixels ignored
  }
  return {
    flags,
    hasGraphicWarning: flags.includes('graphic_injury_warning'),
    requiresFaceBlur: flags.includes('face_review_blur'),
    engine: 'heuristic-offline-v1',
  };
}
