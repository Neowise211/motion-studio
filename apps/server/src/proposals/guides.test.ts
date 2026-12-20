import { deflateSync } from 'node:zlib';
import { type Clip, createProject, initialState, type Project, simulate } from '@motion-studio/core';
import { describe, expect, it } from 'vitest';
import { formatGuidesSummary, measureTextClips } from './guides';
import { decodePng, drawGuidesOverlay, encodePng } from './pngGuides';

function addClip(
  base: Project,
  id: string,
  component: Extract<Clip, { kind: 'motion' }>['component'],
  props: Record<string, string | number | boolean>,
  overrides: Partial<Extract<Clip, { kind: 'motion' }>> = {},
): Project {
  const track = overrides.trackId ?? (base.tracks.find((t) => t.kind === 'overlay')?.id as string);
  const clip: Clip = {
    id,
    kind: 'motion',
    trackId: track,
    start: 0,
    length: 60,
    in: 0,
    values: {},
    keys: {},
    component,
    props,
    designDurationInFrames: 60,
    ...overrides,
  };
  const sim = simulate(initialState(base).project, [{ op: 'clip.add', clip }]);
  if (!sim.ok) throw new Error(sim.error.message);
  return sim.value.project;
}

function solidPng(width: number, height: number, r = 18, g = 20, b = 28, a = 255): Buffer {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = r;
    data[i + 1] = g;
    data[i + 2] = b;
    data[i + 3] = a;
  }
  return encodePng({ width, height, data });
}

function rgbSubPng(width: number, height: number, r: number, g: number, b: number): Buffer {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2; // RGB
  const stride = width * 3;
  const raw = Buffer.alloc(height * (stride + 1));
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 1; // Sub filter
    raw[y * (stride + 1) + 1] = r;
    raw[y * (stride + 1) + 2] = g;
    raw[y * (stride + 1) + 3] = b;
  }
  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crcTable[n] = c >>> 0;
  }
  const chunk = (type: string, body: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(body.length, 0);
    const t = Buffer.from(type, 'ascii');
    const both = Buffer.concat([t, body]);
    let c = 0xffffffff;
    for (const byte of both) c = (crcTable[(c ^ byte) & 0xff] ?? 0) ^ (c >>> 8);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE((c ^ 0xffffffff) >>> 0, 0);
    return Buffer.concat([len, both, crc]);
  };
  return Buffer.concat([
    sig,
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

describe('guides measurement and summary', () => {
  it('flags a small typeText headline with the exact height share and promo guidance', () => {
    const base = createProject({ name: 'Guides', preset: '16:9' });
    const project = addClip(
      base,
      'clip_x',
      { type: 'template', id: 'typeText' },
      { text: 'Ship fast', fontSize: 64 },
    );
    const guides = measureTextClips(project, 10);
    expect(guides).toHaveLength(1);
    expect(guides[0]?.warn).toBe(true);
    expect(guides[0]?.heightPct).toBeCloseTo((64 / 1080) * 100, 1);
    expect(formatGuidesSummary(guides, project, 10)).toBe(
      'typeText clip_x: 64 px = 5.9 % of height; promos use 8-10 % for headlines',
    );
  });

  it('reports good headline sizes without warning and supports 9:16 thresholds', () => {
    const hd = addClip(
      createProject({ name: 'HD', preset: '16:9' }),
      'clip_ok',
      { type: 'template', id: 'typeText' },
      { text: 'Ship fast', fontSize: 96 },
    );
    const hdGuides = measureTextClips(hd, 0);
    expect(hdGuides[0]?.warn).toBe(false);
    expect(hdGuides[0]?.summary).toBe('typeText clip_ok: 96 px = 8.9 % of height');

    const vertical = addClip(
      createProject({ name: 'Vert', preset: '9:16' }),
      'clip_v',
      { type: 'template', id: 'typeText' },
      { text: 'Hi there', fontSize: 80 },
    );
    const vGuides = measureTextClips(vertical, 0);
    expect(vGuides[0]?.warn).toBe(true);
    expect(vGuides[0]?.summary).toContain('promos use at least 96 px (5 %) for headlines');
  });

  it('measures uiPanel, checkbox and all text builtins', () => {
    let p = createProject({ name: 'All', preset: '16:9' });
    const overlay = p.tracks.find((t) => t.kind === 'overlay')?.id as string;
    const addTrack = simulate(initialState(p).project, [
      { op: 'track.add', id: 'trk_2', name: 'T2', kind: 'overlay' },
      { op: 'track.add', id: 'trk_3', name: 'T3', kind: 'overlay' },
      { op: 'track.add', id: 'trk_4', name: 'T4', kind: 'overlay' },
      { op: 'track.add', id: 'trk_5', name: 'T5', kind: 'overlay' },
      { op: 'track.add', id: 'trk_6', name: 'T6', kind: 'overlay' },
      { op: 'track.add', id: 'trk_7', name: 'T7', kind: 'overlay' },
    ]);
    if (!addTrack.ok) throw new Error(addTrack.error.message);
    p = addTrack.value.project;

    p = addClip(
      p,
      'clip_panel',
      { type: 'template', id: 'uiPanel' },
      { fontSize: 20, width: 500 },
      { trackId: overlay },
    );
    p = addClip(
      p,
      'clip_chk',
      { type: 'template', id: 'checkbox' },
      { label: 'Done', fontSize: 56 },
      { trackId: 'trk_2' },
    );
    p = addClip(p, 'clip_ttl', { type: 'builtin', id: 'title' }, { text: 'Hello' }, { trackId: 'trk_3' });
    p = addClip(p, 'clip_lt', { type: 'builtin', id: 'lowerThird' }, { name: 'Ada' }, { trackId: 'trk_4' });
    p = addClip(
      p,
      'clip_cnt',
      { type: 'builtin', id: 'counter' },
      { from: 0, to: 100 },
      { trackId: 'trk_5' },
    );
    p = addClip(
      p,
      'clip_q',
      { type: 'builtin', id: 'quote' },
      { quote: 'Keep it simple' },
      { trackId: 'trk_6' },
    );
    p = addClip(
      p,
      'clip_ec',
      { type: 'builtin', id: 'endCard' },
      { headline: 'Thanks' },
      { trackId: 'trk_7' },
    );

    const guides = measureTextClips(p, 5);
    expect(guides.map((g) => g.kind)).toEqual([
      'uiPanel',
      'checkbox',
      'title',
      'lowerThird',
      'counter',
      'quote',
      'endCard',
    ]);
    expect(guides[0]?.warn).toBe(true);
    expect(guides[0]?.summary).toContain('panel text is 30-40 px at scale 1');
    expect(guides[0]?.summary).toContain('panels are 900-1400 px wide');
  });

  it('respects uiPanel scale prop so scaled-up panels are not flagged', () => {
    const p = addClip(
      createProject({ name: 'Scaled', preset: '16:9' }),
      'clip_ps',
      { type: 'template', id: 'uiPanel' },
      { fontSize: 20, width: 400, scale: 2 },
    );
    const guides = measureTextClips(p, 0);
    expect(guides[0]?.fontSize).toBe(40);
    expect(guides[0]?.warn).toBe(false);
    expect(guides[0]?.summary).toContain('800 px wide');
  });

  it('skips hidden tracks, out-of-range clips, and zero-opacity clips; applies camera scale above clips', () => {
    let p = createProject({ name: 'Cam', preset: '16:9' });
    const sim = simulate(initialState(p).project, [
      { op: 'track.add', id: 'trk_hidden', name: 'H', kind: 'overlay' },
      { op: 'track.update', id: 'trk_hidden', hidden: true },
      { op: 'track.add', id: 'trk_zero', name: 'Z', kind: 'overlay' },
      { op: 'track.add', id: 'trk_cam', name: 'C', kind: 'overlay' },
    ]);
    if (!sim.ok) throw new Error(sim.error.message);
    p = sim.value.project;
    const overlay = p.tracks.find((t) => t.kind === 'overlay')?.id as string;

    p = addClip(
      p,
      'clip_hid',
      { type: 'template', id: 'typeText' },
      { text: 'Hidden', fontSize: 64 },
      { trackId: 'trk_hidden' },
    );
    p = addClip(
      p,
      'clip_zero',
      { type: 'template', id: 'typeText' },
      { text: 'Invisible', fontSize: 64 },
      { trackId: 'trk_zero', values: { opacity: 0 } },
    );
    p = addClip(
      p,
      'clip_vis',
      { type: 'template', id: 'typeText' },
      { text: 'Zoomed', fontSize: 60 },
      { trackId: overlay },
    );
    p = addClip(
      p,
      'clip_later',
      { type: 'template', id: 'typeText' },
      { text: 'Later', fontSize: 64 },
      { trackId: overlay, start: 60, length: 30 },
    );
    p = addClip(
      p,
      'clip_cam',
      { type: 'template', id: 'camera' },
      {},
      { trackId: 'trk_cam', values: { scale: 1.5, x: 40, y: -20, opacity: 1 } },
    );

    const guides = measureTextClips(p, 10);
    expect(guides.map((g) => g.clipId)).toEqual(['clip_vis']);
    expect(guides[0]?.fontSize).toBeCloseTo(90, 5);
    expect(guides[0]?.warn).toBe(false);

    expect(formatGuidesSummary(measureTextClips(p, 100), p, 100)).toBe(
      'No visible text clips at frame 100 (1920x1080).',
    );
  });
});

describe('pngGuides overlay', () => {
  it('round-trips RGBA PNG and decodes RGB Sub-filtered PNG', () => {
    const src = solidPng(32, 24, 12, 34, 56, 255);
    const decoded = decodePng(src);
    expect(decoded).toBeDefined();
    expect([decoded?.width, decoded?.height]).toEqual([32, 24]);
    expect(Array.from(decoded?.data.subarray(0, 4) ?? [])).toEqual([12, 34, 56, 255]);

    const rgb = decodePng(rgbSubPng(16, 12, 200, 100, 50));
    expect(rgb).toBeDefined();
    expect(Array.from(rgb?.data.subarray(0, 4) ?? [])).toEqual([200, 100, 50, 255]);

    expect(decodePng(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))).toBeUndefined();
  });

  it('draws 10% grid, amber title-safe box and colored clip box without mutating input', () => {
    const base = createProject({ name: 'Overlay', preset: '16:9' });
    const project = addClip(
      base,
      'clip_x',
      { type: 'template', id: 'typeText' },
      { text: 'Ship fast', fontSize: 64 },
    );
    const guides = measureTextClips(project, 0);
    const raw = solidPng(640, 360, 16, 16, 20, 255);
    const copy = Buffer.from(raw);
    const out = drawGuidesOverlay(raw, guides, project.width, project.height);
    expect(raw.equals(copy)).toBe(true);
    expect(out.equals(raw)).toBe(false);

    const img = decodePng(out);
    expect(img).toBeDefined();
    const px = (x: number, y: number) => {
      const i = (y * (img?.width ?? 0) + x) * 4;
      return Array.from(img?.data.subarray(i, i + 4) ?? []);
    };
    // Center 50% grid line differs from background (blue tint added).
    expect(px(320, 180)[2]).toBeGreaterThan(px(325, 185)[2] ?? 0);
    // Title-safe top edge (10%) has amber tint (red and green boosted) on a dash-ON pixel.
    expect(px(66, 36)[0]).toBeGreaterThan(100);
    expect(px(66, 36)[1]).toBeGreaterThan(100);
    // Warned clip box top border uses coral/red accent.
    const box = guides[0]?.box;
    expect(box).toBeDefined();
    if (!box) return;
    const boxTopY = Math.round(box.y * (360 / 1080));
    const boxMidX = Math.round((box.x + box.w / 2) * (640 / 1920));
    expect(px(boxMidX, boxTopY)[0]).toBeGreaterThan(150);
  });

  it('places a clip label below the text box when the space above collides with TITLE SAFE', () => {
    const project = addClip(
      createProject({ name: 'Vert', preset: '9:16' }),
      'clip_head',
      { type: 'template', id: 'typeText' },
      { text: 'Ship every frame', mode: 'none', fontSize: 112, vertical: 'top', padding: 220 },
    );
    const guides = measureTextClips(project, 0);
    const raw = solidPng(540, 960, 16, 16, 20, 255);
    const out = drawGuidesOverlay(raw, guides, project.width, project.height);
    const img = decodePng(out);
    expect(img).toBeDefined();
    const box = guides[0]?.box;
    if (!img || !box) return;
    const scaleY = 960 / 1920;
    const scaleX = 540 / 1080;
    const belowY = Math.round((box.y + box.h) * scaleY) + 5;
    const leftX = Math.round(box.x * scaleX) + 1;
    // The emerald left accent bar of the pill appears below the text box.
    const i = (belowY * img.width + leftX) * 4;
    expect(img.data[i + 1] ?? 0).toBeGreaterThan(150);
  });
});
