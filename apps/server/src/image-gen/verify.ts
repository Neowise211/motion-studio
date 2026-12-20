import { open } from 'node:fs/promises';
import { join } from 'node:path';
import type { Asset } from '@motion-studio/core';

export type ImageInfo = { mime: string; ext: string; width?: number; height?: number };

const MAX_VERIFY_BYTES = 25 * 1024 * 1024;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function jpegSize(b: Buffer): { width: number; height: number } | undefined {
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) {
      i++;
      continue;
    }
    const marker = b[i + 1] ?? 0;
    if (marker === 0xff) {
      i++;
      continue;
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      i += 2;
      continue;
    }
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
      return { height: b.readUInt16BE(i + 5), width: b.readUInt16BE(i + 7) };
    i += 2 + b.readUInt16BE(i + 2);
  }
  return undefined;
}

function webpSize(b: Buffer): { width: number; height: number } | undefined {
  if (b.length < 30) return undefined;
  const kind = b.toString('latin1', 12, 16);
  if (kind === 'VP8 ' && b[23] === 0x9d && b[24] === 0x01 && b[25] === 0x2a)
    return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
  if (kind === 'VP8L' && b[20] === 0x2f) {
    const bits = b.readUInt32LE(21);
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  }
  if (kind === 'VP8X') return { width: 1 + b.readUIntLE(24, 3), height: 1 + b.readUIntLE(27, 3) };
  return undefined;
}

/** Detect PNG, JPEG or WebP from the bytes (never from a claimed MIME), with dimensions when they can be read. */
export function sniffImage(b: Buffer): ImageInfo | undefined {
  if (b.length > 24 && b.subarray(0, 8).equals(PNG))
    return { mime: 'image/png', ext: 'png', width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff)
    return { mime: 'image/jpeg', ext: 'jpg', ...jpegSize(b) };
  if (b.length > 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP')
    return { mime: 'image/webp', ext: 'webp', ...webpSize(b) };
  return undefined;
}

/**
 * Check a proposed `asset.register` against the stored bytes: the file exists in the project's media store, is a
 * PNG, JPEG or WebP, and the command's MIME type and dimensions equal what the file really is.
 * Returns an error message, or undefined when the asset is genuine.
 */
export async function verifyStoredImage(
  dataDir: string,
  projectId: string,
  asset: Asset,
): Promise<string | undefined> {
  const handle = await open(join(dataDir, 'projects', projectId, 'media', asset.sha256), 'r').catch(
    () => undefined,
  );
  if (!handle) return 'asset.register needs an image stored by image_generate.';
  try {
    const stats = await handle.stat();
    if (!stats.isFile()) return 'asset.register needs an image stored by image_generate.';
    // Generation parses the whole buffer (at most 25 MiB), so verification must too: a JPEG can carry more than
    // 1 MiB of metadata segments before its SOF marker.
    if (stats.size > MAX_VERIFY_BYTES) return 'The stored image is larger than 25 MiB.';
    const bytes = await handle.readFile();
    const info = sniffImage(bytes);
    if (!info) return 'The stored file is not a PNG, JPEG or WebP image.';
    if (info.mime !== asset.mime) return `asset.register mime must be ${info.mime} for this file.`;
    if (info.width !== asset.width || info.height !== asset.height)
      return `asset.register width and height must be ${info.width ?? 'absent'}x${info.height ?? 'absent'} for this file.`;
    return undefined;
  } finally {
    await handle.close();
  }
}
