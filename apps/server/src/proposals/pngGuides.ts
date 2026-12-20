// Zero-dependency PNG guide overlay drawn AFTER rendering for `frame_preview` with `guides: true`.
// Never used by exports or the Player. Supports 8-bit RGB and RGBA non-interlaced PNGs via node:zlib.
import { deflateSync, inflateSync } from 'node:zlib';
import type { TextClipGuide } from './guides';

const PNG_SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

type Rgba = [number, number, number, number];
type Image = { width: number; height: number; data: Uint8Array };

// Precompute IEEE CRC32 table for PNG chunk checksums.
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[n] = c >>> 0;
}

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = (CRC_TABLE[(c ^ (bytes[i] ?? 0)) & 0xff] ?? 0) ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  const crc = crc32(Buffer.concat([typeBuf, data]));
  crcBuf.writeUInt32BE(crc, 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

/** Decode an 8-bit non-interlaced RGB/RGBA PNG into RGBA bytes, or return undefined if unsupported/mocked. */
export function decodePng(buffer: Buffer): Image | undefined {
  if (buffer.length < 33 || !buffer.subarray(0, 8).equals(PNG_SIG)) return undefined;
  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  const idats: Buffer[] = [];
  let sawEnd = false;
  while (offset + 12 <= buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.subarray(offset + 4, offset + 8).toString('ascii');
    const start = offset + 8;
    const end = start + length;
    if (end + 4 > buffer.length) return undefined;
    const chunk = buffer.subarray(start, end);
    if (type === 'IHDR') {
      if (length < 13) return undefined;
      width = chunk.readUInt32BE(0);
      height = chunk.readUInt32BE(4);
      bitDepth = chunk[8] ?? 0;
      colorType = chunk[9] ?? 0;
      interlace = chunk[12] ?? 0;
    } else if (type === 'IDAT') {
      idats.push(chunk);
    } else if (type === 'IEND') {
      sawEnd = true;
      break;
    }
    offset = end + 4;
  }
  if (!sawEnd || width <= 0 || height <= 0 || bitDepth !== 8 || interlace !== 0) return undefined;
  if (colorType !== 2 && colorType !== 6) return undefined;
  const bpp = colorType === 6 ? 4 : 3;
  const stride = width * bpp;
  let raw: Buffer;
  try {
    raw = inflateSync(Buffer.concat(idats));
  } catch {
    return undefined;
  }
  if (raw.length < height * (stride + 1)) return undefined;

  const decoded = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)] ?? 0;
    const rowIn = y * (stride + 1) + 1;
    const rowOut = y * stride;
    const prevOut = (y - 1) * stride;
    for (let x = 0; x < stride; x++) {
      const value = raw[rowIn + x] ?? 0;
      const a = x >= bpp ? (decoded[rowOut + x - bpp] ?? 0) : 0;
      const b = y > 0 ? (decoded[prevOut + x] ?? 0) : 0;
      const c = x >= bpp && y > 0 ? (decoded[prevOut + x - bpp] ?? 0) : 0;
      let recon = value;
      if (filter === 1) recon = value + a;
      else if (filter === 2) recon = value + b;
      else if (filter === 3) recon = value + ((a + b) >> 1);
      else if (filter === 4) recon = value + paeth(a, b, c);
      else if (filter !== 0) return undefined;
      decoded[rowOut + x] = recon & 0xff;
    }
  }

  const data = new Uint8Array(width * height * 4);
  if (bpp === 4) {
    data.set(decoded);
  } else {
    for (let i = 0, j = 0; i < decoded.length; i += 3, j += 4) {
      data[j] = decoded[i] ?? 0;
      data[j + 1] = decoded[i + 1] ?? 0;
      data[j + 2] = decoded[i + 2] ?? 0;
      data[j + 3] = 255;
    }
  }
  return { width, height, data };
}

/** Encode an RGBA image buffer as an 8-bit RGBA PNG. */
export function encodePng(img: Image): Buffer {
  const { width, height, data } = img;
  const stride = width * 4;
  const raw = Buffer.alloc(height * (stride + 1));
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter: None
    raw.set(data.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace
  const compressed = deflateSync(raw, { level: 6 });
  return Buffer.concat([
    PNG_SIG,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function blendPixel(img: Image, x: number, y: number, color: Rgba) {
  const ix = Math.round(x);
  const iy = Math.round(y);
  if (ix < 0 || iy < 0 || ix >= img.width || iy >= img.height) return;
  const i = (iy * img.width + ix) * 4;
  const sa = color[3] / 255;
  const da = (img.data[i + 3] ?? 255) / 255;
  const oa = sa + da * (1 - sa);
  if (oa <= 0) return;
  const dr = img.data[i] ?? 0;
  const dg = img.data[i + 1] ?? 0;
  const db = img.data[i + 2] ?? 0;
  img.data[i] = Math.round((color[0] * sa + dr * da * (1 - sa)) / oa);
  img.data[i + 1] = Math.round((color[1] * sa + dg * da * (1 - sa)) / oa);
  img.data[i + 2] = Math.round((color[2] * sa + db * da * (1 - sa)) / oa);
  img.data[i + 3] = Math.round(oa * 255);
}

function fillRect(img: Image, x: number, y: number, w: number, h: number, color: Rgba) {
  const x0 = Math.max(0, Math.round(x));
  const y0 = Math.max(0, Math.round(y));
  const x1 = Math.min(img.width, Math.round(x + w));
  const y1 = Math.min(img.height, Math.round(y + h));
  for (let py = y0; py < y1; py++) {
    for (let px = x0; px < x1; px++) blendPixel(img, px, py, color);
  }
}

function drawRectBorder(
  img: Image,
  x: number,
  y: number,
  w: number,
  h: number,
  color: Rgba,
  thickness = 1,
  dash = 0,
) {
  const x0 = Math.round(x);
  const y0 = Math.round(y);
  const x1 = Math.round(x + w);
  const y1 = Math.round(y + h);
  const on = (pos: number) => dash <= 0 || Math.floor(pos / dash) % 2 === 0;
  for (let px = x0; px <= x1; px++) {
    if (!on(px - x0)) continue;
    for (let t = 0; t < thickness; t++) {
      blendPixel(img, px, y0 + t, color);
      blendPixel(img, px, y1 - t, color);
    }
  }
  for (let py = y0; py <= y1; py++) {
    if (!on(py - y0)) continue;
    for (let t = 0; t < thickness; t++) {
      blendPixel(img, x0 + t, py, color);
      blendPixel(img, x1 - t, py, color);
    }
  }
}

// Compact 5x7 bitmap font (each row is 5 bits, MSB left) for crisp, dependency-free labels.
const GLYPHS: Record<string, readonly number[]> = {
  '0': [0x0e, 0x11, 0x13, 0x15, 0x19, 0x11, 0x0e],
  '1': [0x04, 0x0c, 0x04, 0x04, 0x04, 0x04, 0x0e],
  '2': [0x0e, 0x11, 0x01, 0x02, 0x04, 0x08, 0x1f],
  '3': [0x1f, 0x02, 0x04, 0x02, 0x01, 0x11, 0x0e],
  '4': [0x02, 0x06, 0x0a, 0x12, 0x1f, 0x02, 0x02],
  '5': [0x1f, 0x10, 0x1e, 0x01, 0x01, 0x11, 0x0e],
  '6': [0x06, 0x08, 0x10, 0x1e, 0x11, 0x11, 0x0e],
  '7': [0x1f, 0x01, 0x02, 0x04, 0x08, 0x08, 0x08],
  '8': [0x0e, 0x11, 0x11, 0x0e, 0x11, 0x11, 0x0e],
  '9': [0x0e, 0x11, 0x11, 0x0f, 0x01, 0x02, 0x0c],
  A: [0x0e, 0x11, 0x11, 0x1f, 0x11, 0x11, 0x11],
  B: [0x1e, 0x11, 0x11, 0x1e, 0x11, 0x11, 0x1e],
  C: [0x0e, 0x11, 0x10, 0x10, 0x10, 0x11, 0x0e],
  D: [0x1c, 0x12, 0x11, 0x11, 0x11, 0x12, 0x1c],
  E: [0x1f, 0x10, 0x10, 0x1e, 0x10, 0x10, 0x1f],
  F: [0x1f, 0x10, 0x10, 0x1e, 0x10, 0x10, 0x10],
  G: [0x0e, 0x11, 0x10, 0x17, 0x11, 0x11, 0x0f],
  H: [0x11, 0x11, 0x11, 0x1f, 0x11, 0x11, 0x11],
  I: [0x0e, 0x04, 0x04, 0x04, 0x04, 0x04, 0x0e],
  J: [0x07, 0x02, 0x02, 0x02, 0x02, 0x12, 0x0c],
  K: [0x11, 0x12, 0x14, 0x18, 0x14, 0x12, 0x11],
  L: [0x10, 0x10, 0x10, 0x10, 0x10, 0x10, 0x1f],
  M: [0x11, 0x1b, 0x15, 0x15, 0x11, 0x11, 0x11],
  N: [0x11, 0x19, 0x15, 0x13, 0x11, 0x11, 0x11],
  O: [0x0e, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0e],
  P: [0x1e, 0x11, 0x11, 0x1e, 0x10, 0x10, 0x10],
  Q: [0x0e, 0x11, 0x11, 0x11, 0x15, 0x12, 0x0d],
  R: [0x1e, 0x11, 0x11, 0x1e, 0x14, 0x12, 0x11],
  S: [0x0f, 0x10, 0x10, 0x0e, 0x01, 0x01, 0x1e],
  T: [0x1f, 0x04, 0x04, 0x04, 0x04, 0x04, 0x04],
  U: [0x11, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0e],
  V: [0x11, 0x11, 0x11, 0x11, 0x11, 0x0a, 0x04],
  W: [0x11, 0x11, 0x11, 0x15, 0x15, 0x1b, 0x11],
  X: [0x11, 0x11, 0x0a, 0x04, 0x0a, 0x11, 0x11],
  Y: [0x11, 0x11, 0x0a, 0x04, 0x04, 0x04, 0x04],
  Z: [0x1f, 0x01, 0x02, 0x04, 0x08, 0x10, 0x1f],
  '%': [0x19, 0x19, 0x02, 0x04, 0x08, 0x13, 0x13],
  ':': [0x00, 0x04, 0x04, 0x00, 0x04, 0x04, 0x00],
  '.': [0x00, 0x00, 0x00, 0x00, 0x00, 0x0c, 0x0c],
  '-': [0x00, 0x00, 0x00, 0x1f, 0x00, 0x00, 0x00],
  _: [0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x1f],
  '(': [0x02, 0x04, 0x08, 0x08, 0x08, 0x04, 0x02],
  ')': [0x08, 0x04, 0x02, 0x02, 0x02, 0x04, 0x08],
  ' ': [0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00],
};

function measureText(text: string, scale: number) {
  return { w: text.length * 6 * scale - (text.length > 0 ? scale : 0), h: 7 * scale };
}

function drawText(img: Image, text: string, x: number, y: number, color: Rgba, scale: number) {
  let cursor = Math.round(x);
  const top = Math.round(y);
  for (const ch of text.toUpperCase()) {
    const rows = GLYPHS[ch] ?? GLYPHS[' '] ?? [];
    for (let ry = 0; ry < rows.length; ry++) {
      const bits = rows[ry] ?? 0;
      for (let rx = 0; rx < 5; rx++) {
        if ((bits & (1 << (4 - rx))) === 0) continue;
        fillRect(img, cursor + rx * scale, top + ry * scale, scale, scale, color);
      }
    }
    cursor += 6 * scale;
  }
}

function drawPill(
  img: Image,
  text: string,
  x: number,
  y: number,
  scale: number,
  bg: Rgba,
  fg: Rgba,
  accent?: Rgba,
): { x: number; y: number; w: number; h: number } {
  const padX = 4 * scale;
  const padY = 3 * scale;
  const accentW = accent ? 3 * scale : 0;
  const m = measureText(text, scale);
  const w = m.w + padX * 2 + accentW;
  const h = m.h + padY * 2;
  const px = Math.max(0, Math.min(img.width - w, Math.round(x)));
  const py = Math.max(0, Math.min(img.height - h, Math.round(y)));
  fillRect(img, px, py, w, h, bg);
  if (accent) fillRect(img, px, py, accentW, h, accent);
  drawText(img, text, px + accentW + padX, py + padY, fg, scale);
  return { x: px, y: py, w, h };
}

const GRID_COLOR: Rgba = [56, 189, 248, 82];
const CENTER_GRID_COLOR: Rgba = [56, 189, 248, 132];
const SAFE_COLOR: Rgba = [250, 204, 21, 215];
const EDGE_BG: Rgba = [15, 23, 42, 186];
const EDGE_FG: Rgba = [224, 242, 254, 245];
const LABEL_BG: Rgba = [15, 23, 42, 218];
const LABEL_FG: Rgba = [248, 250, 252, 255];
const OK_COLOR: Rgba = [52, 211, 153, 225];
const WARN_COLOR: Rgba = [248, 113, 113, 240];

function overlaps(a: { x: number; y: number; w: number; h: number }, b: typeof a) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

/**
 * Draw measuring guides onto a rendered PNG buffer:
 * - light 10 % grid with percentage labels along the top and left edges
 * - title-safe box (80 % centered, dashed amber)
 * - bounding box + size pill label for each visible text clip
 */
export function drawGuidesOverlay(
  png: Buffer,
  guides: readonly TextClipGuide[],
  frameWidth: number,
  frameHeight: number,
): Buffer {
  const img = decodePng(png);
  if (!img) return png;
  const { width, height } = img;
  const sx = width / Math.max(1, frameWidth);
  const sy = height / Math.max(1, frameHeight);
  const labelScale = Math.max(1, Math.min(2, Math.floor(Math.min(width, height) / 500)));
  const thickness = Math.max(1, labelScale);

  // 10% grid lines + edge percentage labels
  for (let step = 1; step < 10; step++) {
    const pct = step * 10;
    const gx = Math.round((width * step) / 10);
    const gy = Math.round((height * step) / 10);
    const color = step === 5 ? CENTER_GRID_COLOR : GRID_COLOR;
    fillRect(img, gx, 0, 1, height, color);
    fillRect(img, 0, gy, width, 1, color);
    const tag = `${pct}%`;
    const m = measureText(tag, labelScale);
    drawPill(img, tag, gx - m.w / 2 - 4 * labelScale, 2 * labelScale, labelScale, EDGE_BG, EDGE_FG);
    drawPill(img, tag, 2 * labelScale, gy - m.h / 2 - 3 * labelScale, labelScale, EDGE_BG, EDGE_FG);
  }

  // Title-safe box: standard 10% inset on each side (80% x 80% centered)
  const safeX = width * 0.1;
  const safeY = height * 0.1;
  const safeW = width * 0.8;
  const safeH = height * 0.8;
  drawRectBorder(img, safeX, safeY, safeW, safeH, SAFE_COLOR, thickness, 6 * labelScale);
  // Per-clip text bounding boxes and size labels (nudge overlapping pills downward)
  const placed: { x: number; y: number; w: number; h: number }[] = [
    drawPill(
      img,
      'TITLE SAFE',
      safeX + 4 * labelScale,
      safeY + 4 * labelScale,
      labelScale,
      EDGE_BG,
      SAFE_COLOR,
    ),
  ];
  for (const g of guides) {
    const bx = g.box.x * sx;
    const by = g.box.y * sy;
    const bw = g.box.w * sx;
    const bh = g.box.h * sy;
    const accent = g.warn ? WARN_COLOR : OK_COLOR;
    drawRectBorder(img, bx, by, bw, bh, accent, thickness);

    const pillH = 7 * labelScale + 6 * labelScale;
    const estW = measureText(g.label, labelScale).w + 11 * labelScale;
    const px = Math.max(0, Math.min(width - estW, bx));
    const above = by - pillH - 2 * labelScale;
    const below = by + bh + 2 * labelScale;
    const yOptions = [
      ...(above >= 0 ? [above] : []),
      ...(below + pillH <= height ? [below] : []),
      Math.max(0, Math.min(height - pillH, by + 2 * labelScale)),
    ];
    let candidate = { x: px, y: yOptions[0] ?? 0, w: estW, h: pillH };
    const free = yOptions
      .map((y) => ({ x: px, y, w: estW, h: pillH }))
      .find((c) => !placed.some((p) => overlaps(p, c)));
    if (free) {
      candidate = free;
    } else {
      for (let tries = 0; tries < 6 && placed.some((p) => overlaps(p, candidate)); tries++) {
        candidate = { ...candidate, y: Math.min(height - pillH, candidate.y + pillH + 2 * labelScale) };
      }
    }
    placed.push(drawPill(img, g.label, candidate.x, candidate.y, labelScale, LABEL_BG, LABEL_FG, accent));
  }

  return encodePng(img);
}
