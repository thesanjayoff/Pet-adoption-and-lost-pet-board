/**
 * Pure-JS PNG generator for demo pet cards so every demo post has a real,
 * crisp, tiny offline image (with real pixel gradients so perceptual hashing works!).
 */
import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';
import { computePerceptualHash } from './privacy.js';

function hexToRgb(hex) {
  const clean = hex.replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function setPixel(png, x, y, r, g, b, a = 255) {
  if (x < 0 || y < 0 || x >= png.width || y >= png.height) return;
  const idx = (png.width * y + x) << 2;
  png.data[idx] = r;
  png.data[idx + 1] = g;
  png.data[idx + 2] = b;
  png.data[idx + 3] = a;
}

function drawCircle(png, cx, cy, rad, rgb) {
  const r2 = rad * rad;
  for (let y = Math.floor(cy - rad); y <= Math.ceil(cy + rad); y += 1) {
    for (let x = Math.floor(cx - rad); x <= Math.ceil(cx + rad); x += 1) {
      if ((x - cx) ** 2 + (y - cy) ** 2 <= r2) {
        setPixel(png, x, y, rgb[0], rgb[1], rgb[2]);
      }
    }
  }
}

function drawEllipse(png, cx, cy, rx, ry, rgb) {
  for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y += 1) {
    for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x += 1) {
      if (((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1) {
        setPixel(png, x, y, rgb[0], rgb[1], rgb[2]);
      }
    }
  }
}

function drawTriangle(png, p1, p2, p3, rgb) {
  const minX = Math.floor(Math.min(p1[0], p2[0], p3[0]));
  const maxX = Math.ceil(Math.max(p1[0], p2[0], p3[0]));
  const minY = Math.floor(Math.min(p1[1], p2[1], p3[1]));
  const maxY = Math.ceil(Math.max(p1[1], p2[1], p3[1]));
  const sign = (a, b, c) => (a[0] - c[0]) * (b[1] - c[1]) - (b[0] - c[0]) * (a[1] - c[1]);
  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      const pt = [x, y];
      const d1 = sign(pt, p1, p2);
      const d2 = sign(pt, p2, p3);
      const d3 = sign(pt, p3, p1);
      const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
      const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
      if (!(hasNeg && hasPos)) setPixel(png, x, y, rgb[0], rgb[1], rgb[2]);
    }
  }
}

export function renderPetPngBuffer({ species = 'dog', bgHex = '#E9E2D4', coatHex = '#8C5E3C', accentHex = '#F5EEE3', variant = 0 }) {
  const W = 240;
  const H = 180;
  const png = new PNG({ width: W, height: H });
  const bg = hexToRgb(bgHex);
  const coat = hexToRgb(coatHex);
  const accent = hexToRgb(accentHex);
  const dark = [30, 28, 25];
  const nose = [58, 38, 34];

  // Warm soft gradient background + subtle stripe variation per post so dHashes differ cleanly
  for (let y = 0; y < H; y += 1) {
    const shade = (y / H) * 22;
    for (let x = 0; x < W; x += 1) {
      const diag = ((x + variant * 29) % W) < W * 0.18 ? -6 : 0;
      setPixel(
        png,
        x,
        y,
        Math.max(0, Math.min(255, Math.round(bg[0] - shade + diag))),
        Math.max(0, Math.min(255, Math.round(bg[1] - shade + diag))),
        Math.max(0, Math.min(255, Math.round(bg[2] - shade + diag)))
      );
    }
  }

  // Offset head slightly based on variant
  const cx = 120 + ((variant % 5) - 2) * 8;
  const cy = 96 + ((variant % 3) - 1) * 5;

  // Ground shadow
  drawEllipse(png, cx, 160, 58, 12, [Math.max(0, bg[0] - 42), Math.max(0, bg[1] - 42), Math.max(0, bg[2] - 42)]);

  if (species === 'cat') {
    drawEllipse(png, cx, cy + 44, 40, 32, coat);
    drawTriangle(png, [cx - 38, cy - 10], [cx - 26, cy - 58], [cx - 8, cy - 26], coat);
    drawTriangle(png, [cx + 38, cy - 10], [cx + 26, cy - 58], [cx + 8, cy - 26], coat);
    drawCircle(png, cx, cy, 38, coat);
    drawEllipse(png, cx, cy + 12, 18, 13, accent);
    drawCircle(png, cx - 14, cy - 6, 5, [30, 82, 54]);
    drawCircle(png, cx + 14, cy - 6, 5, [30, 82, 54]);
    drawCircle(png, cx - 14, cy - 6, 2, dark);
    drawCircle(png, cx + 14, cy - 6, 2, dark);
    drawTriangle(png, [cx - 5, cy + 5], [cx + 5, cy + 5], [cx, cy + 11], [210, 120, 120]);
  } else if (species === 'bird') {
    drawEllipse(png, cx, cy + 16, 28, 38, coat);
    drawCircle(png, cx, cy - 22, 22, coat);
    drawEllipse(png, cx + 10, cy + 16, 18, 26, accent);
    drawTriangle(png, [cx + 20, cy - 26], [cx + 42, cy - 18], [cx + 20, cy - 12], [230, 150, 40]);
    drawCircle(png, cx + 8, cy - 26, 4, dark);
  } else if (species === 'rabbit') {
    drawEllipse(png, cx, cy + 42, 42, 30, coat);
    drawEllipse(png, cx - 18, cy - 48, 11, 34, coat);
    drawEllipse(png, cx + 18, cy - 48, 11, 34, coat);
    drawEllipse(png, cx - 18, cy - 48, 5, 22, [225, 175, 175]);
    drawEllipse(png, cx + 18, cy - 48, 5, 22, [225, 175, 175]);
    drawCircle(png, cx, cy, 34, coat);
    drawCircle(png, cx - 12, cy - 6, 4, dark);
    drawCircle(png, cx + 12, cy - 6, 4, dark);
    drawCircle(png, cx, cy + 6, 4, [215, 145, 145]);
  } else {
    // Dog
    drawEllipse(png, cx, cy + 48, 48, 32, coat);
    drawEllipse(png, cx, cy + 46, 22, 20, accent);
    if (variant % 2 === 0) {
      drawEllipse(png, cx - 36, cy - 8, 14, 30, [Math.max(0, coat[0] - 25), Math.max(0, coat[1] - 25), Math.max(0, coat[2] - 25)]);
      drawEllipse(png, cx + 36, cy - 8, 14, 30, [Math.max(0, coat[0] - 25), Math.max(0, coat[1] - 25), Math.max(0, coat[2] - 25)]);
    } else {
      drawTriangle(png, [cx - 38, cy - 10], [cx - 30, cy - 58], [cx - 8, cy - 28], coat);
      drawTriangle(png, [cx + 38, cy - 10], [cx + 30, cy - 58], [cx + 8, cy - 28], coat);
    }
    drawCircle(png, cx, cy, 39, coat);
    drawEllipse(png, cx, cy + 16, 21, 15, accent);
    drawCircle(png, cx - 14, cy - 7, 5, dark);
    drawCircle(png, cx + 14, cy - 7, 5, dark);
    drawCircle(png, cx - 12, cy - 9, 1.5, [255, 255, 255]);
    drawCircle(png, cx + 16, cy - 9, 1.5, [255, 255, 255]);
    drawEllipse(png, cx, cy + 10, 9, 6, nose);
  }

  return PNG.sync.write(png);
}

export function ensureDemoImageFile(outDir, filename, opts) {
  fs.mkdirSync(outDir, { recursive: true });
  const filePath = path.join(outDir, filename);
  let buf;
  if (fs.existsSync(filePath)) {
    buf = fs.readFileSync(filePath);
  } else {
    buf = renderPetPngBuffer(opts);
    fs.writeFileSync(filePath, buf);
  }
  return {
    filename,
    bytes: buf.length,
    phash: computePerceptualHash(buf, 'image/png'),
  };
}
