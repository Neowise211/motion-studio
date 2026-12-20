import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadFont } from './fonts';

describe('bundled font loading', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('waits for stylesheet CSS before checking the face', async () => {
    let release!: () => void;
    const stylesheetReady = new Promise<void>((resolve) => {
      release = resolve;
    });
    let loads = 0;
    vi.stubGlobal('document', {
      fonts: {
        load: vi.fn(async () => {
          loads += 1;
          return [];
        }),
        check: vi.fn(() => true),
      },
    });
    const pending = loadFont('Test Bundled Face', 600, stylesheetReady);
    await Promise.resolve();
    expect(loads).toBe(0);
    release();
    await pending;
    expect(loads).toBe(1);
  });
});
