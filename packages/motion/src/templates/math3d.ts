// Pure deterministic 3D projection, rotation, shading, and seeded PRNG helpers for Ambient3d.
// Zero React, zero clocks, zero unseeded randomness: the same frame always yields the same numbers.

export type Vec3 = {
  x: number;
  y: number;
  z: number;
};

export type Mat3 = readonly [number, number, number, number, number, number, number, number, number];

export type Projected = {
  x: number;
  y: number;
  /** Positive distance from the camera plane (larger = farther away). */
  depth: number;
  /** Perspective scale factor (focalLength / safeDepth). */
  scale: number;
  visible: boolean;
};

export type FaceShade = {
  diffuse: number;
  specular: number;
  rim: number;
  /** Dot product of face normal with view vector (positive = front-facing). */
  facing: number;
};

export type DepthItem = {
  depth: number;
};

export type MeshGeometry = {
  vertices: Vec3[];
  faces: number[][];
  edges: [number, number][];
};

const DEG_TO_RAD = Math.PI / 180;

export const clamp = (n: number, lo: number, hi: number): number =>
  Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : lo;

export const r2 = (n: number): number => {
  if (!Number.isFinite(n)) return 0;
  const rounded = Math.round(n * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
};

export const degToRad = (deg: number): number => (Number.isFinite(deg) ? deg * DEG_TO_RAD : 0);

/** Deterministic 32-bit seeded PRNG (Mulberry32) yielding values in [0, 1). */
export function mulberry32(seed: number): () => number {
  let state = (Number.isFinite(seed) ? Math.floor(seed) : 0) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const vec3 = (x: number, y: number, z: number): Vec3 => ({ x, y, z });

export const add3 = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });

export const sub3 = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });

export const scale3 = (v: Vec3, s: number): Vec3 => ({ x: v.x * s, y: v.y * s, z: v.z * s });

export const dot3 = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z;

export const cross3 = (a: Vec3, b: Vec3): Vec3 => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});

export const length3 = (v: Vec3): number => Math.hypot(v.x, v.y, v.z);

export function normalize3(v: Vec3): Vec3 {
  const len = length3(v);
  if (!Number.isFinite(len) || len < 1e-8) return { x: 0, y: 0, z: 1 };
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

export function faceNormal(a: Vec3, b: Vec3, c: Vec3): Vec3 {
  return normalize3(cross3(sub3(b, a), sub3(c, a)));
}

export function rotationMatrixX(rad: number): Mat3 {
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return [1, 0, 0, 0, c, -s, 0, s, c];
}

export function rotationMatrixY(rad: number): Mat3 {
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return [c, 0, s, 0, 1, 0, -s, 0, c];
}

export function rotationMatrixZ(rad: number): Mat3 {
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return [c, -s, 0, s, c, 0, 0, 0, 1];
}

export function mulMat3(a: Mat3, b: Mat3): Mat3 {
  return [
    a[0] * b[0] + a[1] * b[3] + a[2] * b[6],
    a[0] * b[1] + a[1] * b[4] + a[2] * b[7],
    a[0] * b[2] + a[1] * b[5] + a[2] * b[8],
    a[3] * b[0] + a[4] * b[3] + a[5] * b[6],
    a[3] * b[1] + a[4] * b[4] + a[5] * b[7],
    a[3] * b[2] + a[4] * b[5] + a[5] * b[8],
    a[6] * b[0] + a[7] * b[3] + a[8] * b[6],
    a[6] * b[1] + a[7] * b[4] + a[8] * b[7],
    a[6] * b[2] + a[7] * b[5] + a[8] * b[8],
  ];
}

export function transformVec3(m: Mat3, v: Vec3): Vec3 {
  return {
    x: m[0] * v.x + m[1] * v.y + m[2] * v.z,
    y: m[3] * v.x + m[4] * v.y + m[5] * v.z,
    z: m[6] * v.x + m[7] * v.y + m[8] * v.z,
  };
}

export const rotateX = (v: Vec3, rad: number): Vec3 => transformVec3(rotationMatrixX(rad), v);
export const rotateY = (v: Vec3, rad: number): Vec3 => transformVec3(rotationMatrixY(rad), v);
export const rotateZ = (v: Vec3, rad: number): Vec3 => transformVec3(rotationMatrixZ(rad), v);

/** Combined X -> Y -> Z rotation matrix. */
export function rotationXYZ(rx: number, ry: number, rz: number): Mat3 {
  return mulMat3(rotationMatrixZ(rz), mulMat3(rotationMatrixY(ry), rotationMatrixX(rx)));
}

export const rotateXYZ = (v: Vec3, rx: number, ry: number, rz: number): Vec3 =>
  transformVec3(rotationXYZ(rx, ry, rz), v);

/**
 * Perspective projection onto a `width x height` SVG viewport (Y-up in 3D maps to Y-down in SVG).
 * Camera sits at `(0, 0, cameraZ)` looking toward the origin along `-Z`.
 * Larger `depth` means farther from the camera.
 */
export function projectPoint(
  point: Vec3,
  width: number,
  height: number,
  fovDeg: number,
  cameraZ: number,
  near = 0.25,
): Projected {
  const safeW = Number.isFinite(width) && width > 0 ? width : 1280;
  const safeH = Number.isFinite(height) && height > 0 ? height : 720;
  const safeFov = clamp(fovDeg, 10, 150);
  const safeNear = Math.max(0.05, Number.isFinite(near) ? near : 0.25);
  const focalLength = (Math.min(safeW, safeH) * 0.5) / Math.tan(degToRad(safeFov) * 0.5);

  const depth = cameraZ - point.z;
  const visible = Number.isFinite(depth) && depth > safeNear;
  const safeDepth = Number.isFinite(depth) ? Math.max(safeNear, depth) : safeNear;
  const scale = focalLength / safeDepth;

  const px = Number.isFinite(point.x) ? point.x : 0;
  const py = Number.isFinite(point.y) ? point.y : 0;

  return {
    x: safeW * 0.5 + px * scale,
    y: safeH * 0.5 - py * scale,
    depth: Number.isFinite(depth) ? depth : safeNear,
    scale: Number.isFinite(scale) ? scale : 0,
    visible,
  };
}

/**
 * Painter's algorithm sort: returns a new array ordered farthest (`largest depth`) to nearest (`smallest depth`).
 * Uses original index as a deterministic tie-breaker.
 */
export function sortByDepth<T extends DepthItem>(items: readonly T[]): T[] {
  return items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => {
      const da = Number.isFinite(a.item.depth) ? a.item.depth : 0;
      const db = Number.isFinite(b.item.depth) ? b.item.depth : 0;
      if (db !== da) return db - da;
      return a.index - b.index;
    })
    .map((entry) => entry.item);
}

/** Directional Lambertian diffuse + Blinn-Phong specular + Fresnel rim shading for a 3D face polygon. */
export function shadeFace(
  normal: Vec3,
  lightDir: Vec3,
  viewDir: Vec3 = { x: 0, y: 0, z: 1 },
  shininess = 18,
): FaceShade {
  const n = normalize3(normal);
  const l = normalize3(lightDir);
  const v = normalize3(viewDir);
  const facing = clamp(dot3(n, v), -1, 1);
  const diffuse = clamp(dot3(n, l), 0, 1);
  const half = normalize3(add3(l, v));
  const specBase = clamp(dot3(n, half), 0, 1);
  const specular = diffuse > 0 ? specBase ** Math.max(1, shininess) : 0;
  const rim = (1 - Math.abs(facing)) ** 2.2;
  return {
    diffuse: clamp(diffuse, 0, 1),
    specular: clamp(specular, 0, 1),
    rim: clamp(rim, 0, 1),
    facing,
  };
}

const HEX_3_RE = /^#([0-9a-fA-F])([0-9a-fA-F])([0-9a-fA-F])$/;
const HEX_6_RE = /^#([0-9a-fA-F]{2})([0-9a-fA-F]{2})([0-9a-fA-F]{2})$/;
const SAFE_HEX_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

export function isSafeBgColor(value: string): boolean {
  const trimmed = value.trim().toLowerCase();
  return trimmed === '' || trimmed === 'transparent' || SAFE_HEX_RE.test(trimmed);
}

export function normalizeBgColor(value: string): string {
  const trimmed = value.trim();
  if (trimmed === '' || trimmed.toLowerCase() === 'transparent') return 'transparent';
  return SAFE_HEX_RE.test(trimmed) ? trimmed : 'transparent';
}

export function parseHexColor(hex: string, fallback = '#6366f1'): [number, number, number] {
  const clean = hex.trim();
  const m6 = HEX_6_RE.exec(clean);
  if (m6) {
    return [
      Number.parseInt(m6[1] ?? '00', 16),
      Number.parseInt(m6[2] ?? '00', 16),
      Number.parseInt(m6[3] ?? '00', 16),
    ];
  }
  const m3 = HEX_3_RE.exec(clean);
  if (m3) {
    return [
      Number.parseInt(`${m3[1] ?? '0'}${m3[1] ?? '0'}`, 16),
      Number.parseInt(`${m3[2] ?? '0'}${m3[2] ?? '0'}`, 16),
      Number.parseInt(`${m3[3] ?? '0'}${m3[3] ?? '0'}`, 16),
    ];
  }
  if (clean.startsWith('#') && clean.length === 9) {
    return parseHexColor(clean.slice(0, 7), fallback);
  }
  return fallback !== hex ? parseHexColor(fallback, '#6366f1') : [99, 102, 241];
}

export function toHexColor(rgb: [number, number, number]): string {
  return `#${rgb
    .map((c) =>
      Math.round(clamp(c, 0, 255))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
}

export function mixHex(a: string, b: string, t: number): string {
  const ca = parseHexColor(a);
  const cb = parseHexColor(b);
  const k = clamp(t, 0, 1);
  return toHexColor([ca[0] + (cb[0] - ca[0]) * k, ca[1] + (cb[1] - ca[1]) * k, ca[2] + (cb[2] - ca[2]) * k]);
}

/** Scales brightness: `factor < 1` darkens toward black, `factor > 1` lifts toward white. */
export function shadeHex(hex: string, factor: number): string {
  const [r, g, b] = parseHexColor(hex);
  const f = clamp(factor, 0, 2);
  if (f <= 1) return toHexColor([r * f, g * f, b * f]);
  const lift = f - 1;
  return toHexColor([r + (255 - r) * lift, g + (255 - g) * lift, b + (255 - b) * lift]);
}

function torusKnotPoint(t: number, radius: number, p: number, q: number): Vec3 {
  const cosPt = Math.cos(p * t);
  const sinPt = Math.sin(p * t);
  const cosQt = Math.cos(q * t);
  const sinQt = Math.sin(q * t);
  const r = radius * (0.68 + 0.32 * cosQt);
  return {
    x: r * cosPt,
    y: r * sinPt,
    z: radius * 0.42 * sinQt,
  };
}

/**
 * Generates a closed `(p, q)` torus knot tube mesh with quad faces and structural edges.
 * Vertices wrap seamlessly around both major and minor loops.
 */
export function buildTorusKnotMesh(
  majorSegs: number,
  minorSegs: number,
  radius = 1.65,
  tube = 0.38,
  p = 2,
  q = 3,
): MeshGeometry {
  const uCount = Math.max(12, Math.floor(majorSegs));
  const vCount = Math.max(4, Math.floor(minorSegs));
  const vertices: Vec3[] = [];
  const faces: number[][] = [];
  const edges: [number, number][] = [];
  const eps = 0.002;

  for (let i = 0; i < uCount; i++) {
    const t = (i / uCount) * Math.PI * 2;
    const center = torusKnotPoint(t, radius, p, q);
    const next = torusKnotPoint(t + eps, radius, p, q);
    const tangent = normalize3(sub3(next, center));
    const upHint =
      Math.abs(dot3(tangent, { x: 0, y: 0, z: 1 })) > 0.9 ? { x: 0, y: 1, z: 0 } : { x: 0, y: 0, z: 1 };
    const normal = normalize3(cross3(tangent, upHint));
    const binormal = normalize3(cross3(tangent, normal));

    for (let j = 0; j < vCount; j++) {
      const phi = (j / vCount) * Math.PI * 2;
      const cp = Math.cos(phi);
      const sp = Math.sin(phi);
      vertices.push({
        x: center.x + tube * (cp * normal.x + sp * binormal.x),
        y: center.y + tube * (cp * normal.y + sp * binormal.y),
        z: center.z + tube * (cp * normal.z + sp * binormal.z),
      });
    }
  }

  for (let i = 0; i < uCount; i++) {
    const iNext = (i + 1) % uCount;
    for (let j = 0; j < vCount; j++) {
      const jNext = (j + 1) % vCount;
      const a = i * vCount + j;
      const b = iNext * vCount + j;
      const c = iNext * vCount + jNext;
      const d = i * vCount + jNext;
      faces.push([a, b, c, d]);
      edges.push([a, b], [a, d]);
    }
  }

  return { vertices, faces, edges };
}

/**
 * Generates a geodesic sphere by subdividing a regular icosahedron and projecting onto `radius`.
 * `subdivisions`: 0 -> 20 faces, 1 -> 80 faces, 2 -> 320 faces.
 */
export function buildGeodesicSphere(subdivisions = 1, radius = 1.65): MeshGeometry {
  const levels = clamp(Math.floor(subdivisions), 0, 2);
  const phi = (1 + Math.sqrt(5)) * 0.5;
  const rawVerts: Vec3[] = [
    vec3(-1, phi, 0),
    vec3(1, phi, 0),
    vec3(-1, -phi, 0),
    vec3(1, -phi, 0),
    vec3(0, -1, phi),
    vec3(0, 1, phi),
    vec3(0, -1, -phi),
    vec3(0, 1, -phi),
    vec3(phi, 0, -1),
    vec3(phi, 0, 1),
    vec3(-phi, 0, -1),
    vec3(-phi, 0, 1),
  ];

  let faces: [number, number, number][] = [
    [0, 11, 5],
    [0, 5, 1],
    [0, 1, 7],
    [0, 7, 10],
    [0, 10, 11],
    [1, 5, 9],
    [5, 11, 4],
    [11, 10, 2],
    [10, 7, 6],
    [7, 1, 8],
    [3, 9, 4],
    [3, 4, 2],
    [3, 2, 6],
    [3, 6, 8],
    [3, 8, 9],
    [4, 9, 5],
    [2, 4, 11],
    [6, 2, 10],
    [8, 6, 7],
    [9, 8, 1],
  ];

  const vertices = rawVerts.map((v) => scale3(normalize3(v), radius));
  const midpointCache = new Map<string, number>();

  const getMidpoint = (i1: number, i2: number): number => {
    const lo = Math.min(i1, i2);
    const hi = Math.max(i1, i2);
    const key = `${lo}:${hi}`;
    const cached = midpointCache.get(key);
    if (cached !== undefined) return cached;
    const v1 = vertices[lo] ?? vec3(0, 0, 0);
    const v2 = vertices[hi] ?? vec3(0, 0, 0);
    const mid = scale3(
      normalize3(vec3((v1.x + v2.x) * 0.5, (v1.y + v2.y) * 0.5, (v1.z + v2.z) * 0.5)),
      radius,
    );
    const idx = vertices.length;
    vertices.push(mid);
    midpointCache.set(key, idx);
    return idx;
  };

  for (let level = 0; level < levels; level++) {
    const nextFaces: [number, number, number][] = [];
    for (const [a, b, c] of faces) {
      const ab = getMidpoint(a, b);
      const bc = getMidpoint(b, c);
      const ca = getMidpoint(c, a);
      nextFaces.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]);
    }
    faces = nextFaces;
  }

  // Ensure outward-facing winding order for every triangle.
  const orientedFaces: number[][] = faces.map(([a, b, c]) => {
    const va = vertices[a] ?? vec3(0, 0, 0);
    const vb = vertices[b] ?? vec3(0, 0, 0);
    const vc = vertices[c] ?? vec3(0, 0, 0);
    const n = faceNormal(va, vb, vc);
    const centroid = vec3((va.x + vb.x + vc.x) / 3, (va.y + vb.y + vc.y) / 3, (va.z + vb.z + vc.z) / 3);
    return dot3(n, centroid) >= 0 ? [a, b, c] : [a, c, b];
  });

  const edgeSet = new Set<string>();
  const edges: [number, number][] = [];
  for (const face of orientedFaces) {
    for (let i = 0; i < face.length; i++) {
      const i1 = face[i] ?? 0;
      const i2 = face[(i + 1) % face.length] ?? 0;
      const lo = Math.min(i1, i2);
      const hi = Math.max(i1, i2);
      const key = `${lo}:${hi}`;
      if (!edgeSet.has(key)) {
        edgeSet.add(key);
        edges.push([lo, hi]);
      }
    }
  }

  return { vertices, faces: orientedFaces, edges };
}
