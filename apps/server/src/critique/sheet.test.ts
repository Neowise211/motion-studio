import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import type { RgbImage } from './metrics';
import {
  composeContactSheetPng,
  composePairPng,
  decodePngToRgb,
  encodeRgbToPng,
  extractReferenceFrameRgb,
  readPngDimensions,
} from './sheet';

const PNG_SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const byte of buf) c = (CRC_TABLE[(c ^ byte) & 0xff] ?? 0) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const tag = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([tag, data])), 0);
  return Buffer.concat([len, tag, data, crc]);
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

function buildPng(opts: {
  width: number;
  height: number;
  colorType: number;
  bitDepth?: number;
  rawPixels: Uint8Array;
  filters?: number[];
  palette?: number[];
  trns?: number[];
  interlace?: number;
}): Buffer {
  const { width, height, colorType, rawPixels, palette, trns } = opts;
  const bitDepth = opts.bitDepth ?? 8;
  const channels = colorType === 0 || colorType === 3 ? 1 : colorType === 4 ? 2 : colorType === 2 ? 3 : 4;
  const rowBytes = width * channels;
  const filtered = Buffer.alloc(height * (1 + rowBytes));

  for (let y = 0; y < height; y++) {
    const fType = opts.filters ? (opts.filters[y % opts.filters.length] ?? 0) : 0;
    const dstStart = y * (1 + rowBytes);
    filtered[dstStart] = fType;
    for (let x = 0; x < rowBytes; x++) {
      const cur = rawPixels[y * rowBytes + x] ?? 0;
      const left = x >= channels ? (rawPixels[y * rowBytes + x - channels] ?? 0) : 0;
      const up = y > 0 ? (rawPixels[(y - 1) * rowBytes + x] ?? 0) : 0;
      const upLeft = y > 0 && x >= channels ? (rawPixels[(y - 1) * rowBytes + x - channels] ?? 0) : 0;
      let val = cur;
      if (fType === 1) val = (cur - left) & 0xff;
      else if (fType === 2) val = (cur - up) & 0xff;
      else if (fType === 3) val = (cur - ((left + up) >>> 1)) & 0xff;
      else if (fType === 4) val = (cur - paeth(left, up, upLeft)) & 0xff;
      filtered[dstStart + 1 + x] = val;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = bitDepth;
  ihdr[9] = colorType;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = opts.interlace ?? 0;

  const chunks = [PNG_SIG, chunk('IHDR', ihdr)];
  if (palette) chunks.push(chunk('PLTE', Buffer.from(palette)));
  if (trns) chunks.push(chunk('tRNS', Buffer.from(trns)));
  chunks.push(chunk('IDAT', deflateSync(filtered)));
  chunks.push(chunk('IEND', Buffer.alloc(0)));
  return Buffer.concat(chunks);
}

describe('pure-TS PNG codec and resizer (no ffmpeg)', () => {
  const savedPath = process.env.PATH;
  const tempDirs: string[] = [];

  afterEach(async () => {
    process.env.PATH = savedPath;
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir) await rm(dir, { recursive: true, force: true });
    }
  });

  it('roundtrips encodeRgbToPng -> decodePngToRgb without ffmpeg on PATH', async () => {
    process.env.PATH = '';
    const width = 7;
    const height = 5;
    const data = new Uint8Array(width * height * 3);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const o = (y * width + x) * 3;
        data[o] = (x * 37 + y * 13) & 0xff;
        data[o + 1] = (x * 19 + y * 53) & 0xff;
        data[o + 2] = (x * 71 + y * 29) & 0xff;
      }
    }
    const png = await encodeRgbToPng({ width, height, data });
    expect(readPngDimensions(png)).toEqual({ width, height });
    const decoded = await decodePngToRgb(png, width, height);
    expect(decoded.width).toBe(width);
    expect(decoded.height).toBe(height);
    expect(Buffer.from(decoded.data)).toEqual(Buffer.from(data));
  });

  it('decodes all five PNG scanline filter types (None, Sub, Up, Average, Paeth)', async () => {
    process.env.PATH = '';
    const width = 8;
    const height = 5;
    const rgb = new Uint8Array(width * height * 3);
    for (let i = 0; i < rgb.length; i++) {
      rgb[i] = (i * 43 + 17) & 0xff;
    }
    const png = buildPng({ width, height, colorType: 2, rawPixels: rgb, filters: [0, 1, 2, 3, 4] });
    const decoded = await decodePngToRgb(png, width, height);
    expect(Buffer.from(decoded.data)).toEqual(Buffer.from(rgb));
  });

  it('decodes 8-bit grayscale, grayscale+alpha, RGBA, and indexed+tRNS PNGs', async () => {
    process.env.PATH = '';

    // Grayscale (colorType 0)
    const grayPng = buildPng({
      width: 2,
      height: 1,
      colorType: 0,
      rawPixels: new Uint8Array([10, 220]),
    });
    const gray = await decodePngToRgb(grayPng, 2, 1);
    expect([...gray.data]).toEqual([10, 10, 10, 220, 220, 220]);

    // Grayscale + alpha (colorType 4)
    const gaPng = buildPng({
      width: 2,
      height: 1,
      colorType: 4,
      rawPixels: new Uint8Array([200, 255, 200, 0]),
    });
    const ga = await decodePngToRgb(gaPng, 2, 1);
    expect([...ga.data]).toEqual([200, 200, 200, 0, 0, 0]);

    // RGBA (colorType 6)
    const rgbaPng = buildPng({
      width: 2,
      height: 1,
      colorType: 6,
      rawPixels: new Uint8Array([100, 150, 200, 255, 255, 0, 0, 128]),
    });
    const rgba = await decodePngToRgb(rgbaPng, 2, 1);
    expect([...rgba.data]).toEqual([100, 150, 200, 128, 0, 0]);

    // Indexed (colorType 3) with PLTE + tRNS
    const indexedPng = buildPng({
      width: 3,
      height: 1,
      colorType: 3,
      rawPixels: new Uint8Array([0, 1, 2]),
      palette: [255, 0, 0, 0, 200, 100, 50, 100, 250],
      trns: [255, 255, 0],
    });
    const indexed = await decodePngToRgb(indexedPng, 3, 1);
    expect([...indexed.data]).toEqual([255, 0, 0, 0, 200, 100, 0, 0, 0]);
  });

  it('downscales with area averaging and upscales with bilinear interpolation', async () => {
    process.env.PATH = '';
    // 4x2 image: left half black, right half white -> 2x1 gives exact black and white
    const img4x2: RgbImage = {
      width: 4,
      height: 2,
      data: new Uint8Array([
        0, 0, 0, 0, 0, 0, 200, 100, 50, 200, 100, 50, 0, 0, 0, 0, 0, 0, 200, 100, 50, 200, 100, 50,
      ]),
    };
    const png = await encodeRgbToPng(img4x2);
    const down = await decodePngToRgb(png, 2, 1);
    expect([...down.data]).toEqual([0, 0, 0, 200, 100, 50]);

    const averaged = await decodePngToRgb(png, 1, 1);
    expect([...averaged.data]).toEqual([100, 50, 25]);

    const up = await decodePngToRgb(png, 8, 4);
    expect(up.width).toBe(8);
    expect(up.height).toBe(4);
    // Far-left stays black, far-right stays (200, 100, 50)
    expect([...up.data.subarray(0, 3)]).toEqual([0, 0, 0]);
    expect([...up.data.subarray(7 * 3, 8 * 3)]).toEqual([200, 100, 50]);
  });

  it('extracts and letterboxes a PNG reference file without spawning ffmpeg', async () => {
    process.env.PATH = '';
    const dir = await mkdtemp(join(tmpdir(), 'ms-png-ref-'));
    tempDirs.push(dir);
    const refPath = join(dir, 'tall.png');
    // 4x8 tall solid cyan PNG -> letterboxed into 8x8 leaves black vertical bars
    const tallData = new Uint8Array(4 * 8 * 3);
    for (let i = 0; i < 4 * 8; i++) {
      tallData[i * 3] = 20;
      tallData[i * 3 + 1] = 180;
      tallData[i * 3 + 2] = 220;
    }
    await writeFile(refPath, await encodeRgbToPng({ width: 4, height: 8, data: tallData }));

    const extracted = await extractReferenceFrameRgb(
      { path: refPath, kind: 'image', label: 'tall.png' },
      0,
      8,
      8,
    );
    expect(extracted.width).toBe(8);
    expect(extracted.height).toBe(8);
    // Left bar pixel (0, 4) is black
    expect([...extracted.data.subarray((4 * 8 + 0) * 3, (4 * 8 + 1) * 3)]).toEqual([0, 0, 0]);
    // Center pixel (4, 4) is cyan
    expect([...extracted.data.subarray((4 * 8 + 4) * 3, (4 * 8 + 5) * 3)]).toEqual([20, 180, 220]);
  });

  it('encodes contact sheets and side-by-side pairs without ffmpeg', async () => {
    process.env.PATH = '';
    const frame: RgbImage = { width: 64, height: 36, data: new Uint8Array(64 * 36 * 3).fill(90) };
    const sheetPng = await composeContactSheetPng([
      { frame: 0, timeSec: 0, remake: frame, reference: frame, severity: 'ok' },
      { frame: 15, timeSec: 0.5, remake: frame, severity: 'major' },
    ]);
    expect(readPngDimensions(sheetPng)).toBeDefined();

    const pairPng = await composePairPng(
      { frame: 0, timeSec: 0, remake: frame, reference: frame, severity: 'critical' },
      128,
    );
    expect(readPngDimensions(pairPng)).toBeDefined();
  });

  it('rejects malformed or unsupported PNG buffers cleanly', async () => {
    process.env.PATH = '';
    await expect(decodePngToRgb(Buffer.from('not a png'), 4, 4)).rejects.toThrow(/signature/i);
    const interlaced = buildPng({
      width: 2,
      height: 2,
      colorType: 2,
      rawPixels: new Uint8Array(12),
      interlace: 1,
    });
    await expect(decodePngToRgb(interlaced, 2, 2)).rejects.toThrow(/interlaced/i);
  });
});
