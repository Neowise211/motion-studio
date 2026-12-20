// Pure TypeScript visual quality metrics over raw tightly-packed RGB24 pixel buffers.
// No ffmpeg, no DOM, no timers — safe and fast to unit test directly.

export type RgbImage = {
  width: number;
  height: number;
  /** Tightly packed RGB24 bytes: length >= width * height * 3 */
  data: Uint8Array;
};

export type RgbFrame = RgbImage & {
  frame: number;
};

export type ColorSwatch = {
  hex: string;
  /** Fraction of pixels represented by this bucket (0..1). */
  ratio: number;
};

export type ActiveBoundingBox = {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  widthFraction: number;
  heightFraction: number;
  areaFraction: number;
  activePixelRatio: number;
  centerX: number;
  centerY: number;
};

export type VisualSimilarity = {
  score: number;
  luminanceMae: number;
  correlation: number;
  paletteSimilarity: number;
};

export type ReferenceMetrics = {
  areaRatio: number;
  edgeClipRatio: number;
  meanLuminance: number;
};

export type ReferenceComparison = {
  visualSimilarity: number;
  luminanceMae: number;
  correlation: number;
  paletteSimilarity: number;
  dominantColors: ColorSwatch[];
  referenceMetrics?: ReferenceMetrics;
};

export type FrameMetrics = {
  frame: number;
  width: number;
  height: number;
  meanLuminance: number;
  contrastStd: number;
  dominantColors: ColorSwatch[];
  edgeDensity: number;
  activeBox: ActiveBoundingBox;
  edgeClipRatio: number;
  blank: boolean;
  motionDeltaFromPrev?: number;
  reference?: ReferenceComparison;
};

type Rgb = readonly [number, number, number];

const MAX_RGB_DIST = Math.sqrt(3 * 255 * 255);

function clamp01(value: number): number {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function toHex(r: number, g: number, b: number): string {
  const byte = (v: number) =>
    Math.max(0, Math.min(255, Math.round(v)))
      .toString(16)
      .padStart(2, '0');
  return `#${byte(r)}${byte(g)}${byte(b)}`;
}

function parseHex(hex: string): Rgb {
  const clean = hex.startsWith('#') ? hex.slice(1) : hex;
  const r = Number.parseInt(clean.slice(0, 2), 16) || 0;
  const g = Number.parseInt(clean.slice(2, 4), 16) || 0;
  const b = Number.parseInt(clean.slice(4, 6), 16) || 0;
  return [r, g, b];
}

function rgbDist(a: Rgb, b: Rgb): number {
  const dr = a[0] - b[0];
  const dg = a[1] - b[1];
  const db = a[2] - b[2];
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

function pixelAt(img: RgbImage, x: number, y: number): Rgb {
  const offset = (y * img.width + x) * 3;
  return [img.data[offset] ?? 0, img.data[offset + 1] ?? 0, img.data[offset + 2] ?? 0];
}

function luma(r: number, g: number, b: number): number {
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

function pixelCount(img: RgbImage): number {
  if (img.width <= 0 || img.height <= 0) return 0;
  return Math.min(img.width * img.height, Math.floor(img.data.length / 3));
}

function luminanceGrid(img: RgbImage): Float32Array {
  const count = img.width * img.height;
  const out = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const o = i * 3;
    out[i] = luma(img.data[o] ?? 0, img.data[o + 1] ?? 0, img.data[o + 2] ?? 0);
  }
  return out;
}

/** Mean Rec. 709 relative luminance in [0, 1]. */
export function meanLuminance(img: RgbImage): number {
  const n = pixelCount(img);
  if (n === 0) return 0;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const o = i * 3;
    sum += luma(img.data[o] ?? 0, img.data[o + 1] ?? 0, img.data[o + 2] ?? 0);
  }
  return round4(sum / n);
}

/** Population standard deviation of Rec. 709 luminance (0 = flat solid frame). */
export function contrastStd(img: RgbImage): number {
  const n = pixelCount(img);
  if (n === 0) return 0;
  const lumas = luminanceGrid(img);
  let sum = 0;
  for (let i = 0; i < n; i++) sum += lumas[i] ?? 0;
  const mean = sum / n;
  let variance = 0;
  for (let i = 0; i < n; i++) {
    const d = (lumas[i] ?? 0) - mean;
    variance += d * d;
  }
  return round4(Math.sqrt(variance / n));
}

/** Quantized k-bucket top-N dominant hex colors with pixel area ratios. */
export function dominantColors(img: RgbImage, count = 5): ColorSwatch[] {
  const n = pixelCount(img);
  if (n === 0 || count <= 0) return [];

  // 16-level per-channel quantization (4096 possible buckets).
  const step = 16;
  const buckets = new Map<number, { count: number; rSum: number; gSum: number; bSum: number }>();
  for (let i = 0; i < n; i++) {
    const o = i * 3;
    const r = img.data[o] ?? 0;
    const g = img.data[o + 1] ?? 0;
    const b = img.data[o + 2] ?? 0;
    const key = (Math.floor(r / step) << 8) | (Math.floor(g / step) << 4) | Math.floor(b / step);
    const existing = buckets.get(key);
    if (existing) {
      existing.count++;
      existing.rSum += r;
      existing.gSum += g;
      existing.bSum += b;
    } else {
      buckets.set(key, { count: 1, rSum: r, gSum: g, bSum: b });
    }
  }

  // Merge nearby buckets greedily so smooth gradients do not hog every slot.
  const sorted = [...buckets.values()].sort((a, b) => b.count - a.count);
  const merged: Array<{ count: number; rgb: [number, number, number] }> = [];
  const mergeDist = 26;
  for (const bucket of sorted) {
    const rgb: [number, number, number] = [
      bucket.rSum / bucket.count,
      bucket.gSum / bucket.count,
      bucket.bSum / bucket.count,
    ];
    const target = merged.find((entry) => rgbDist(entry.rgb, rgb) < mergeDist);
    if (target) {
      const total = target.count + bucket.count;
      target.rgb[0] = (target.rgb[0] * target.count + rgb[0] * bucket.count) / total;
      target.rgb[1] = (target.rgb[1] * target.count + rgb[1] * bucket.count) / total;
      target.rgb[2] = (target.rgb[2] * target.count + rgb[2] * bucket.count) / total;
      target.count = total;
    } else {
      merged.push({ count: bucket.count, rgb });
    }
  }

  return merged
    .sort((a, b) => b.count - a.count)
    .slice(0, count)
    .map((entry) => ({
      hex: toHex(entry.rgb[0], entry.rgb[1], entry.rgb[2]),
      ratio: round4(entry.count / n),
    }));
}

function directedPaletteDist(source: readonly ColorSwatch[], target: readonly ColorSwatch[]): number {
  const sourceWeight = source.reduce((acc, s) => acc + Math.max(0, s.ratio), 0);
  if (sourceWeight <= 0) return 1;
  const targetRgb = target.map((t) => parseHex(t.hex));
  let weighted = 0;
  for (const swatch of source) {
    const src = parseHex(swatch.hex);
    let minDist = MAX_RGB_DIST;
    for (const candidate of targetRgb) {
      const d = rgbDist(src, candidate);
      if (d < minDist) minDist = d;
    }
    weighted += (Math.max(0, swatch.ratio) / sourceWeight) * (minDist / MAX_RGB_DIST);
  }
  return weighted;
}

function transportPaletteDist(a: readonly ColorSwatch[], b: readonly ColorSwatch[]): number {
  const norm = (list: readonly ColorSwatch[]) => {
    const sum = list.reduce((acc, s) => acc + Math.max(0, s.ratio), 0);
    if (sum <= 0) return [];
    return [...list]
      .sort((x, y) => y.ratio - x.ratio)
      .map((s) => ({ rgb: parseHex(s.hex), mass: Math.max(0, s.ratio) / sum }));
  };
  const left = norm(a);
  const right = norm(b);
  if (left.length === 0 || right.length === 0) return 1;

  let i = 0;
  let j = 0;
  let cost = 0;
  while (i < left.length && j < right.length) {
    const l = left[i];
    const r = right[j];
    if (!l || !r) break;
    const flow = Math.min(l.mass, r.mass);
    cost += flow * (rgbDist(l.rgb, r.rgb) / MAX_RGB_DIST);
    l.mass -= flow;
    r.mass -= flow;
    if (l.mass <= 1e-9) i++;
    if (r.mass <= 1e-9) j++;
  }
  return cost;
}

/**
 * Palette similarity in [0, 1] blending dominance-ranked transport distance (60%)
 * with symmetric nearest-neighbor distance (40%). Prevents inverted backgrounds from
 * scoring high by cross-matching unrelated foreground accents.
 */
export function paletteSimilarity(a: readonly ColorSwatch[], b: readonly ColorSwatch[]): number {
  if (a.length === 0 && b.length === 0) return 1;
  if (a.length === 0 || b.length === 0) return 0;
  const nnDist = (directedPaletteDist(a, b) + directedPaletteDist(b, a)) / 2;
  const rankDist = transportPaletteDist(a, b);
  return round4(clamp01(1 - (0.6 * rankDist + 0.4 * nnDist)));
}

/** Sobel gradient magnitude ratio in [0, 1]. Catches blank or overly flat frames. */
export function edgeDensity(img: RgbImage, threshold = 0.15): number {
  const { width, height } = img;
  if (width < 3 || height < 3) return 0;
  const lumas = luminanceGrid(img);
  let edges = 0;
  const total = (width - 2) * (height - 2);
  for (let y = 1; y < height - 1; y++) {
    const rowUp = (y - 1) * width;
    const rowMid = y * width;
    const rowDn = (y + 1) * width;
    for (let x = 1; x < width - 1; x++) {
      const tl = lumas[rowUp + x - 1] ?? 0;
      const tc = lumas[rowUp + x] ?? 0;
      const tr = lumas[rowUp + x + 1] ?? 0;
      const ml = lumas[rowMid + x - 1] ?? 0;
      const mr = lumas[rowMid + x + 1] ?? 0;
      const bl = lumas[rowDn + x - 1] ?? 0;
      const bc = lumas[rowDn + x] ?? 0;
      const br = lumas[rowDn + x + 1] ?? 0;
      const gx = -tl - 2 * ml - bl + tr + 2 * mr + br;
      const gy = -tl - 2 * tc - tr + bl + 2 * bc + br;
      if (Math.hypot(gx, gy) > threshold) edges++;
    }
  }
  return round4(edges / total);
}

/** Estimate the background RGB from the most frequent quantized color on the outer border ring. */
function estimateBorderBackground(img: RgbImage): Rgb {
  const { width, height } = img;
  const borderX = Math.max(1, Math.round(width * 0.01));
  const borderY = Math.max(1, Math.round(height * 0.01));
  const step = 16;
  const counts = new Map<number, { count: number; rSum: number; gSum: number; bSum: number }>();

  const record = (x: number, y: number) => {
    const [r, g, b] = pixelAt(img, x, y);
    const key = (Math.floor(r / step) << 8) | (Math.floor(g / step) << 4) | Math.floor(b / step);
    const entry = counts.get(key);
    if (entry) {
      entry.count++;
      entry.rSum += r;
      entry.gSum += g;
      entry.bSum += b;
    } else {
      counts.set(key, { count: 1, rSum: r, gSum: g, bSum: b });
    }
  };

  for (let y = 0; y < height; y++) {
    if (y < borderY || y >= height - borderY) {
      for (let x = 0; x < width; x++) record(x, y);
    } else {
      for (let x = 0; x < borderX; x++) record(x, y);
      for (let x = Math.max(borderX, width - borderX); x < width; x++) record(x, y);
    }
  }

  let best: { count: number; rSum: number; gSum: number; bSum: number } | undefined;
  for (const entry of counts.values()) {
    if (!best || entry.count > best.count) best = entry;
  }
  if (!best || best.count === 0) return [0, 0, 0];
  return [best.rSum / best.count, best.gSum / best.count, best.bSum / best.count];
}

/**
 * Fraction of frame width/height/area occupied by non-background pixels.
 * Catches tiny UI/text clustered in the middle of a large canvas.
 */
export function activeBoundingBox(img: RgbImage, colorThreshold = 24): ActiveBoundingBox {
  const { width, height } = img;
  const empty: ActiveBoundingBox = {
    minX: 0,
    minY: 0,
    maxX: 0,
    maxY: 0,
    widthFraction: 0,
    heightFraction: 0,
    areaFraction: 0,
    activePixelRatio: 0,
    centerX: 0.5,
    centerY: 0.5,
  };
  if (width <= 0 || height <= 0) return empty;
  const bg = estimateBorderBackground(img);
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  let active = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const px = pixelAt(img, x, y);
      if (rgbDist(px, bg) > colorThreshold) {
        active++;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (active === 0 || maxX < minX || maxY < minY) return empty;
  const widthFraction = (maxX - minX + 1) / width;
  const heightFraction = (maxY - minY + 1) / height;
  return {
    minX: round4(minX / width),
    minY: round4(minY / height),
    maxX: round4((maxX + 1) / width),
    maxY: round4((maxY + 1) / height),
    widthFraction: round4(widthFraction),
    heightFraction: round4(heightFraction),
    areaFraction: round4(widthFraction * heightFraction),
    activePixelRatio: round4(active / (width * height)),
    centerX: round4((minX + maxX + 1) / (2 * width)),
    centerY: round4((minY + maxY + 1) / (2 * height)),
  };
}

/**
 * Ratio of pixels in the outer 1% border ring that contrast strongly with the border background.
 * Catches cut-off text, cards, or elements bleeding off the frame edge.
 */
export function edgeClipRatio(img: RgbImage, colorThreshold = 28): number {
  const { width, height } = img;
  if (width <= 0 || height <= 0) return 0;
  const bg = estimateBorderBackground(img);
  const borderX = Math.max(1, Math.round(width * 0.01));
  const borderY = Math.max(1, Math.round(height * 0.01));
  let total = 0;
  let clipped = 0;
  for (let y = 0; y < height; y++) {
    const isRowBorder = y < borderY || y >= height - borderY;
    for (let x = 0; x < width; x++) {
      if (!isRowBorder && x >= borderX && x < width - borderX) continue;
      total++;
      if (rgbDist(pixelAt(img, x, y), bg) > colorThreshold) clipped++;
    }
  }
  return total === 0 ? 0 : round4(clipped / total);
}

/** Downsample an RGB image to target dimensions using nearest-neighbor sampling. */
function sampleRgb(img: RgbImage, targetW: number, targetH: number): Uint8Array {
  if (img.width === targetW && img.height === targetH) return img.data;
  const out = new Uint8Array(targetW * targetH * 3);
  for (let y = 0; y < targetH; y++) {
    const sy = Math.min(img.height - 1, Math.floor((y * img.height) / targetH));
    for (let x = 0; x < targetW; x++) {
      const sx = Math.min(img.width - 1, Math.floor((x * img.width) / targetW));
      const src = (sy * img.width + sx) * 3;
      const dst = (y * targetW + x) * 3;
      out[dst] = img.data[src] ?? 0;
      out[dst + 1] = img.data[src + 1] ?? 0;
      out[dst + 2] = img.data[src + 2] ?? 0;
    }
  }
  return out;
}

/**
 * Normalized mean absolute RGB pixel difference in [0, 1] between two frames.
 * 0 = identical (static); 1 = maximal change (black to white).
 */
export function motionDelta(a: RgbImage, b: RgbImage): number {
  const w = Math.min(a.width, b.width);
  const h = Math.min(a.height, b.height);
  if (w <= 0 || h <= 0) return 0;
  const dataA = sampleRgb(a, w, h);
  const dataB = sampleRgb(b, w, h);
  const count = w * h;
  let diff = 0;
  for (let i = 0; i < count; i++) {
    const o = i * 3;
    diff +=
      Math.abs((dataA[o] ?? 0) - (dataB[o] ?? 0)) +
      Math.abs((dataA[o + 1] ?? 0) - (dataB[o + 1] ?? 0)) +
      Math.abs((dataA[o + 2] ?? 0) - (dataB[o + 2] ?? 0));
  }
  return round4(diff / (count * 3 * 255));
}

/**
 * Weighted structural + color similarity in [0, 1] between remake and reference:
 * 0.35 * (1 - luminanceMAE) + 0.40 * normalizedGridCorrelation + 0.25 * paletteSimilarity.
 */
export function visualSimilarity(remake: RgbImage, reference: RgbImage): VisualSimilarity {
  const gridW = Math.min(64, Math.max(1, Math.min(remake.width, reference.width)));
  const gridH = Math.min(36, Math.max(1, Math.min(remake.height, reference.height)));
  const rawA = sampleRgb(remake, gridW, gridH);
  const rawB = sampleRgb(reference, gridW, gridH);
  const n = gridW * gridH;
  const lumaA = new Float64Array(n);
  const lumaB = new Float64Array(n);

  let sumA = 0;
  let sumB = 0;
  let absDiff = 0;
  for (let i = 0; i < n; i++) {
    const o = i * 3;
    const a = luma(rawA[o] ?? 0, rawA[o + 1] ?? 0, rawA[o + 2] ?? 0);
    const b = luma(rawB[o] ?? 0, rawB[o + 1] ?? 0, rawB[o + 2] ?? 0);
    lumaA[i] = a;
    lumaB[i] = b;
    sumA += a;
    sumB += b;
    absDiff += Math.abs(a - b);
  }
  const meanA = sumA / n;
  const meanB = sumB / n;
  const luminanceMae = absDiff / n;

  let cov = 0;
  let varA = 0;
  let varB = 0;
  for (let i = 0; i < n; i++) {
    const da = (lumaA[i] ?? 0) - meanA;
    const db = (lumaB[i] ?? 0) - meanB;
    cov += da * db;
    varA += da * da;
    varB += db * db;
  }

  let correlation: number;
  if (varA < 1e-8 && varB < 1e-8) {
    correlation = Math.abs(meanA - meanB) < 0.02 ? 1 : 0;
  } else if (varA < 1e-8 || varB < 1e-8) {
    correlation = 0;
  } else {
    const pearson = cov / Math.sqrt(varA * varB);
    correlation = clamp01((pearson + 1) / 2);
  }

  const palSim = paletteSimilarity(dominantColors(remake, 5), dominantColors(reference, 5));
  const score = clamp01(0.35 * (1 - luminanceMae) + 0.4 * correlation + 0.25 * palSim);
  return {
    score: round4(score),
    luminanceMae: round4(luminanceMae),
    correlation: round4(correlation),
    paletteSimilarity: palSim,
  };
}

/** Analyze a single rendered frame (and optional paired reference frame). */
export function analyzeFrame(frame: RgbFrame, prev?: RgbFrame, reference?: RgbImage): FrameMetrics {
  const meanLum = meanLuminance(frame);
  const contrast = contrastStd(frame);
  const colors = dominantColors(frame, 5);
  const edges = edgeDensity(frame);
  const activeBox = activeBoundingBox(frame);
  const clip = edgeClipRatio(frame);
  const blank = edges < 0.002 && contrast < 0.02 && activeBox.areaFraction < 0.02;

  const metrics: FrameMetrics = {
    frame: frame.frame,
    width: frame.width,
    height: frame.height,
    meanLuminance: meanLum,
    contrastStd: contrast,
    dominantColors: colors,
    edgeDensity: edges,
    activeBox,
    edgeClipRatio: clip,
    blank,
  };

  if (prev) {
    metrics.motionDeltaFromPrev = motionDelta(prev, frame);
  }

  if (reference) {
    const refColors = dominantColors(reference, 5);
    const sim = visualSimilarity(frame, reference);
    const refActiveBox = activeBoundingBox(reference);
    const refEdgeClipRatio = edgeClipRatio(reference);
    const refMeanLuminance = meanLuminance(reference);
    metrics.reference = {
      visualSimilarity: sim.score,
      luminanceMae: sim.luminanceMae,
      correlation: sim.correlation,
      paletteSimilarity: sim.paletteSimilarity,
      dominantColors: refColors,
      referenceMetrics: {
        areaRatio: refActiveBox.areaFraction,
        edgeClipRatio: refEdgeClipRatio,
        meanLuminance: refMeanLuminance,
      },
    };
  }

  return metrics;
}

/** Analyze a sequence of frames in timeline order. */
export function analyzeSequence(
  frames: readonly RgbFrame[],
  references?: readonly (RgbImage | undefined)[],
): FrameMetrics[] {
  return frames.map((frame, i) => analyzeFrame(frame, i > 0 ? frames[i - 1] : undefined, references?.[i]));
}
