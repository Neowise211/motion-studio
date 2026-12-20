// Pure, frame-driven deterministic math helpers for audio and podcast visualizer templates.
// No timers, CSS animations, Date, Web Audio API, or unseeded Math.random (R2).

export const clamp = (n: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, Number.isFinite(n) ? n : min));

export const clamp01 = (n: number): number => clamp(n, 0, 1);

export const smoothstep = (t: number): number => {
  const u = clamp01(t);
  return u * u * (3 - 2 * u);
};

export const easeInOutCubic = (t: number): number => {
  const u = clamp01(t);
  return u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2;
};

export const easeOutCubic = (t: number): number => {
  const u = clamp01(t);
  return 1 - (1 - u) ** 3;
};

export const safeNumber = (value: unknown, fallback: number, min?: number, max?: number): number => {
  const n = typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  if (min !== undefined && max !== undefined) return clamp(n, min, max);
  if (min !== undefined) return Math.max(min, n);
  if (max !== undefined) return Math.min(max, n);
  return n;
};

export const safeString = (value: unknown, fallback: string): string =>
  typeof value === 'string' ? value : fallback;

export const safeColor = (value: unknown, fallback: string): string =>
  typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value) ? value : fallback;

export const r1 = (n: number): number => {
  const v = Number.isFinite(n) ? n : 0;
  return Math.round(v * 10) / 10;
};

export const r2 = (n: number): number => {
  const v = Number.isFinite(n) ? n : 0;
  return Math.round(v * 100) / 100;
};

/** Deterministic integer-mixed hash returning a finite value in [0, 1). */
export function seededHash(seed: number, index: number): number {
  let h = Math.imul((seed | 0) ^ 0x9e3779b9, 0x85ebca6b);
  h = Math.imul(h ^ (index | 0), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Beat pulse in [0, 1] locked to BPM and frame/fps. */
export function beatPulse(frame: number, fps: number, bpm: number, sharpness = 3): number {
  const safeFps = Math.max(1, Number.isFinite(fps) ? fps : 30);
  const safeBpm = clamp(bpm, 30, 240);
  const t = Math.max(0, Number.isFinite(frame) ? frame : 0) / safeFps;
  const beats = t * (safeBpm / 60);
  const frac = beats - Math.floor(beats);
  // Fast attack on the downbeat, smooth exponential-like release across the beat.
  const attack = Math.min(1, frac / 0.08);
  const decay = (1 - frac) ** Math.max(1, sharpness);
  return clamp01(attack * (0.35 + 0.65 * decay));
}

/**
 * Deterministic multi-band harmonic energy in [0, 1] for a given frequency band index.
 * Bass bands pump with the beat; mid bands carry smooth vocal/melodic ripples; treble bands shimmer faster.
 */
export function harmonicBandEnergy(
  frame: number,
  fps: number,
  bandIndex: number,
  bandCount: number,
  bpm: number,
  energy: number,
  seed: number,
): number {
  const safeFps = Math.max(1, Number.isFinite(fps) ? fps : 30);
  const safeBpm = clamp(bpm, 30, 240);
  const safeEnergy = clamp01(energy);
  const count = Math.max(1, Math.floor(bandCount));
  const idx = clamp(Math.floor(bandIndex), 0, count - 1);
  const norm = count > 1 ? idx / (count - 1) : 0.5;
  const t = Math.max(0, Number.isFinite(frame) ? frame : 0) / safeFps;
  const omega = (safeBpm / 60) * Math.PI * 2;

  const h1 = seededHash(seed, idx * 3 + 1);
  const h2 = seededHash(seed, idx * 3 + 2);
  const h3 = seededHash(seed, idx * 3 + 3);

  const kick = beatPulse(frame, safeFps, safeBpm, 2.8);
  const halfBeat = beatPulse(frame + (safeFps * 30) / safeBpm, safeFps, safeBpm, 3.6);

  // Bell-ish center emphasis blended with strong bass presence.
  const bassWeight = Math.exp(-((norm - 0.18) ** 2) / 0.09);
  const midWeight = Math.exp(-((norm - 0.52) ** 2) / 0.12);
  const trebleWeight = Math.exp(-((norm - 0.84) ** 2) / 0.08);

  const wave1 = 0.5 + 0.5 * Math.sin(t * omega * (0.5 + h1 * 1.1) + h2 * Math.PI * 2 + norm * 4.2);
  const wave2 = 0.5 + 0.5 * Math.sin(t * omega * (1.25 + h2 * 1.45) - norm * 6.5 + h3 * Math.PI * 2);
  const wave3 = 0.5 + 0.5 * Math.sin(t * omega * (2.1 + h3 * 1.8) + norm * 11.0 + h1 * Math.PI * 2);

  const raw =
    0.12 +
    bassWeight * (0.42 * kick + 0.24 * wave1) +
    midWeight * (0.28 * kick + 0.24 * halfBeat + 0.34 * wave2) +
    trebleWeight * (0.18 * halfBeat + 0.26 * wave2 + 0.3 * wave3) +
    0.14 * wave1 * (0.65 + 0.35 * h1);

  const contour = 0.68 + 0.32 * Math.sin(norm * Math.PI * 0.85 + 0.25);
  return clamp01(raw * contour * safeEnergy);
}

/**
 * Pure frame-driven peak-hold value in [0, 1].
 * Looks back across `holdFrames` frames and decays older peaks so peak caps visibly hover and fall.
 */
export function peakHoldLevel(
  frame: number,
  fps: number,
  bandIndex: number,
  bandCount: number,
  bpm: number,
  energy: number,
  seed: number,
  holdFrames = 14,
): number {
  const f = Math.max(0, Number.isFinite(frame) ? Math.floor(frame) : 0);
  const span = Math.max(1, Math.min(24, Math.floor(holdFrames)));
  let peak = 0;
  for (let age = 0; age <= span; age += 2) {
    const sampleFrame = Math.max(0, f - age);
    const val = harmonicBandEnergy(sampleFrame, fps, bandIndex, bandCount, bpm, energy, seed);
    const decay = age <= 4 ? 0 : ((age - 4) / Math.max(1, span - 4)) * 0.16;
    peak = Math.max(peak, clamp01(val - decay));
  }
  return peak;
}

/** Format seconds into MM:SS with non-negative clamping. */
export function formatTimecode(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? Math.floor(seconds) : 0);
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/** Split pipe- or newline-separated lyric/transcript text into clean non-empty lines. */
export function parseLyricLines(raw: string): string[] {
  const safe = typeof raw === 'string' ? raw : '';
  return safe
    .split(/[|\r\n]+/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}
