import { mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { contrastRatio } from '@motion-studio/core';
import { describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { decodePngToRgb } from './paletteRoute';

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function crc32(buffer: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let i = 0; i < 8; i += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const typeBuf = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

function encodePng(
  width: number,
  height: number,
  colorType: 0 | 2 | 3 | 4 | 6,
  scanlines: Buffer,
  filterType: 0 | 1 | 2 | 3 | 4 = 0,
  extraChunks: Buffer[] = [],
): Buffer {
  const bpp = colorType === 0 || colorType === 3 ? 1 : colorType === 2 ? 3 : colorType === 4 ? 2 : 4;
  const stride = width * bpp;
  const filtered = Buffer.alloc(height * (1 + stride));

  for (let y = 0; y < height; y += 1) {
    const rowOut = y * (1 + stride);
    const rowIn = y * stride;
    filtered[rowOut] = filterType;
    for (let x = 0; x < stride; x += 1) {
      const val = scanlines[rowIn + x] ?? 0;
      const a = x >= bpp ? (scanlines[rowIn + x - bpp] ?? 0) : 0;
      const b = y > 0 ? (scanlines[rowIn - stride + x] ?? 0) : 0;
      const c = y > 0 && x >= bpp ? (scanlines[rowIn - stride + x - bpp] ?? 0) : 0;
      let delta = val;
      if (filterType === 1) delta = (val - a) & 0xff;
      else if (filterType === 2) delta = (val - b) & 0xff;
      else if (filterType === 3) delta = (val - ((a + b) >> 1)) & 0xff;
      else if (filterType === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        const pr = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
        delta = (val - pr) & 0xff;
      }
      filtered[rowOut + 1 + x] = delta;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = colorType;
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter method
  ihdr[12] = 0; // non-interlaced

  return Buffer.concat([
    PNG_SIGNATURE,
    pngChunk('IHDR', ihdr),
    ...extraChunks,
    pngChunk('IDAT', deflateSync(filtered)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

describe('decodePngToRgb', () => {
  it('decodes 8-bit RGB PNG across all five scanline filters', () => {
    const raw = Buffer.from([
      10, 20, 30, 200, 50, 60, 15, 25, 35, 240, 180, 40, 100, 120, 140, 30, 180, 90, 255, 0, 128, 12, 34, 56,
    ]);
    for (const filter of [0, 1, 2, 3, 4] as const) {
      const png = encodePng(4, 2, 2, raw, filter);
      const decoded = decodePngToRgb(png);
      expect(decoded.width).toBe(4);
      expect(decoded.height).toBe(2);
      expect(Buffer.from(decoded.rgb)).toEqual(raw);
    }
  });

  it('decodes RGBA (skipping transparent pixels), Grayscale, Grayscale+Alpha, and Indexed PNGs', () => {
    const rgba = Buffer.from([
      255,
      0,
      0,
      255, // opaque red
      0,
      255,
      0,
      0, // transparent green (skipped)
    ]);
    const decodedRgba = decodePngToRgb(encodePng(2, 1, 6, rgba));
    expect(Array.from(decodedRgba.rgb)).toEqual([255, 0, 0]);

    const gray = Buffer.from([64, 192]);
    const decodedGray = decodePngToRgb(encodePng(2, 1, 0, gray));
    expect(Array.from(decodedGray.rgb)).toEqual([64, 64, 64, 192, 192, 192]);

    const grayAlpha = Buffer.from([80, 255, 200, 10]);
    const decodedGrayAlpha = decodePngToRgb(encodePng(2, 1, 4, grayAlpha));
    expect(Array.from(decodedGrayAlpha.rgb)).toEqual([80, 80, 80]);

    const plte = pngChunk('PLTE', Buffer.from([10, 20, 30, 220, 40, 60]));
    const trns = pngChunk('tRNS', Buffer.from([255, 0]));
    const indexed = encodePng(2, 1, 3, Buffer.from([0, 1]), 0, [plte, trns]);
    const decodedIndexed = decodePngToRgb(indexed);
    expect(Array.from(decodedIndexed.rgb)).toEqual([10, 20, 30]);
  });

  it('rejects non-PNG payloads cleanly with 422', () => {
    expect(() => decodePngToRgb(Buffer.from('not a png file'))).toThrow(/PNG/i);
  });
});

describe('GET /api/projects/:projectId/assets/:assetId/palette', () => {
  it('returns swatches and WCAG-AA studio palette for an uploaded PNG asset', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'palette-route-test-'));
    const app = await createApp({ dataDir: dir });
    try {
      const created = await app.inject({
        method: 'POST',
        url: '/api/projects',
        payload: { name: 'PaletteTest', preset: '16:9' },
      });
      const projectId: string = created.json().project.id;
      const base = `/api/projects/${projectId}/assets`;

      expect((await app.inject({ url: `${base}/ast_missing/palette` })).statusCode).toBe(404);

      // 8x4 RGB PNG: top 3 rows dark navy, bottom row bright coral.
      const pixels = Buffer.alloc(8 * 4 * 3);
      for (let y = 0; y < 4; y += 1) {
        for (let x = 0; x < 8; x += 1) {
          const i = (y * 8 + x) * 3;
          if (y < 3) {
            pixels[i] = 15;
            pixels[i + 1] = 23;
            pixels[i + 2] = 42;
          } else {
            pixels[i] = 244;
            pixels[i + 1] = 63;
            pixels[i + 2] = 94;
          }
        }
      }
      const png = encodePng(8, 4, 2, pixels, 4);

      const upload = await app.inject({
        method: 'POST',
        url: `${base}?name=cover.png`,
        headers: { 'content-type': 'image/png' },
        payload: png,
      });
      expect(upload.statusCode).toBe(200);
      const assetId: string = upload.json().asset.id;

      const res = await app.inject({ url: `${base}/${assetId}/palette` });
      expect(res.statusCode).toBe(200);
      expect(res.headers['x-content-type-options']).toBe('nosniff');

      const body = res.json();
      expect(body.assetId).toBe(assetId);
      expect(body.swatches.length).toBe(2);
      expect(body.swatches.map((s: { hex: string }) => s.hex)).toContain('#0f172a');
      expect(body.swatches.map((s: { hex: string }) => s.hex)).toContain('#f43f5e');
      expect(body.studioPalette.contrastTextOnBg).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(body.studioPalette.text, body.studioPalette.background)).toBeGreaterThanOrEqual(
        4.5,
      );

      // Uploading a non-PNG image returns 422 cleanly.
      const fakeJpeg = await app.inject({
        method: 'POST',
        url: `${base}?name=photo.jpg`,
        headers: { 'content-type': 'image/jpeg' },
        payload: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]),
      });
      expect(fakeJpeg.statusCode).toBe(200);
      const jpegRes = await app.inject({ url: `${base}/${fakeJpeg.json().asset.id}/palette` });
      expect(jpegRes.statusCode).toBe(422);

      // Symlink escaping media root is blocked with 403.
      const outside = join(dir, 'outside.png');
      await writeFile(outside, png);
      const mediaPath = join(dir, 'projects', projectId, 'media', upload.json().asset.sha256);
      await rm(mediaPath);
      await symlink(outside, mediaPath);
      const escaped = await app.inject({ url: `${base}/${assetId}/palette` });
      expect(escaped.statusCode).toBe(403);
    } finally {
      await app.close();
      await rm(dir, { recursive: true, force: true });
    }
  });
});
