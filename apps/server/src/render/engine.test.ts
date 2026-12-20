import { expect, it, vi } from 'vitest';
import { codeDigest } from './engine';

it('shares pending and resolved source hashes unless development mode is enabled', async () => {
  try {
    vi.stubEnv('MOTION_STUDIO_DEV', undefined);
    const first = codeDigest();
    expect(codeDigest()).toBe(first);
    const hash = await first;
    expect(codeDigest()).toBe(first);
    vi.stubEnv('MOTION_STUDIO_DEV', '1');
    const dev = codeDigest();
    const next = codeDigest();
    expect(dev).not.toBe(first);
    expect(next).not.toBe(dev);
    expect(await Promise.all([dev, next])).toEqual([hash, hash]);
  } finally {
    vi.unstubAllEnvs();
  }
});
