/* biome-ignore-all lint/suspicious/noArrayIndexKey: deterministic frame-generated SVG primitives */
import { type ReactNode, useId } from 'react';
import type { MotionComponentProps } from '../index';
import {
  buildGeodesicSphere,
  buildTorusKnotMesh,
  clamp,
  degToRad,
  faceNormal,
  mixHex,
  mulberry32,
  normalize3,
  normalizeBgColor,
  projectPoint,
  r2,
  rotationXYZ,
  shadeFace,
  shadeHex,
  sortByDepth,
  transformVec3,
  type Vec3,
  vec3,
} from './math3d';

type AmbientScene = 'wireframeTorus' | 'facetedSphere' | 'ribbonWave' | 'bokehField' | 'perspectiveGrid';

type DensityLevel = 'low' | 'medium' | 'high';

type SceneParams = {
  scene: AmbientScene;
  width: number;
  height: number;
  time: number;
  primaryColor: string;
  secondaryColor: string;
  tiltX: number;
  tiltY: number;
  fov: number;
  density: DensityLevel;
  seed: number;
  wireframe: boolean;
  glow: boolean;
  uid: string;
};

const SCENES = new Set<AmbientScene>([
  'wireframeTorus',
  'facetedSphere',
  'ribbonWave',
  'bokehField',
  'perspectiveGrid',
]);

const DENSITIES = new Set<DensityLevel>(['low', 'medium', 'high']);

const num = (v: unknown, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? v : fallback;
const str = (v: unknown, fallback: string): string => (typeof v === 'string' ? v : fallback);
const bool = (v: unknown, fallback: boolean): boolean => (typeof v === 'boolean' ? v : fallback);

const KEY_LIGHT = normalize3(vec3(0.58, 0.72, 0.65));
const RIM_LIGHT = normalize3(vec3(-0.75, -0.35, -0.45));

// Cache pure procedural unit meshes by density key (deterministic, immutable).
const TORUS_CACHE = new Map<DensityLevel, ReturnType<typeof buildTorusKnotMesh>>();
function getTorusMesh(density: DensityLevel) {
  const cached = TORUS_CACHE.get(density);
  if (cached) return cached;
  const spec =
    density === 'low'
      ? { major: 48, minor: 6 }
      : density === 'high'
        ? { major: 96, minor: 10 }
        : { major: 72, minor: 8 };
  const mesh = buildTorusKnotMesh(spec.major, spec.minor, 1.52, 0.36, 2, 3);
  TORUS_CACHE.set(density, mesh);
  return mesh;
}

const SPHERE_CACHE = new Map<number, ReturnType<typeof buildGeodesicSphere>>();
function getSphereMesh(subdivisions: number, radius = 1.66) {
  const key = subdivisions * 100 + Math.round(radius * 10);
  const cached = SPHERE_CACHE.get(key);
  if (cached) return cached;
  const mesh = buildGeodesicSphere(subdivisions, radius);
  SPHERE_CACHE.set(key, mesh);
  return mesh;
}

function renderWireframeTorus(p: SceneParams): ReactNode {
  const mesh = getTorusMesh(p.density);
  const rot = rotationXYZ(
    degToRad(p.tiltX) + p.time * 0.28,
    degToRad(p.tiltY) + p.time * 0.42,
    p.time * 0.14,
  );
  const cameraZ = 5.4;

  const transformed: Vec3[] = mesh.vertices.map((v) => transformVec3(rot, v));
  const projected = transformed.map((v) => projectPoint(v, p.width, p.height, p.fov, cameraZ));

  const minDepth = cameraZ - 2.35;
  const maxDepth = cameraZ + 2.35;
  const depthFactor = (d: number) => clamp(1 - (d - minDepth) / Math.max(0.01, maxDepth - minDepth), 0, 1);

  if (p.wireframe) {
    const items = mesh.edges.map(([a, b]) => {
      const pa = projected[a] ?? { x: 0, y: 0, depth: cameraZ, scale: 1, visible: false };
      const pb = projected[b] ?? { x: 0, y: 0, depth: cameraZ, scale: 1, visible: false };
      const depth = (pa.depth + pb.depth) * 0.5;
      const t = depthFactor(depth);
      const color = mixHex(p.primaryColor, p.secondaryColor, t);
      return {
        depth,
        el: {
          x1: r2(pa.x),
          y1: r2(pa.y),
          x2: r2(pb.x),
          y2: r2(pb.y),
          stroke: color,
          strokeWidth: r2(0.75 + t * 1.55),
          strokeOpacity: r2(0.14 + t * 0.78),
        },
      };
    });

    const sorted = sortByDepth(items);
    const step = p.density === 'low' ? 12 : p.density === 'high' ? 16 : 12;
    const nodes: ReactNode[] = [];
    if (p.glow) {
      for (let i = 0; i < projected.length; i += step) {
        const pt = projected[i];
        if (!pt?.visible) continue;
        const t = depthFactor(pt.depth);
        if (t > 0.55) {
          nodes.push(
            <circle
              key={`n${i}`}
              cx={r2(pt.x)}
              cy={r2(pt.y)}
              r={r2(1.4 + t * 2.2)}
              fill={mixHex(p.secondaryColor, '#ffffff', t * 0.45)}
              fillOpacity={r2(0.25 + t * 0.6)}
            />,
          );
        }
      }
    }

    return (
      <g filter={p.glow ? `url(#${p.uid}glow)` : undefined}>
        {sorted.map((item, idx) => (
          <line
            key={idx}
            x1={item.el.x1}
            y1={item.el.y1}
            x2={item.el.x2}
            y2={item.el.y2}
            stroke={item.el.stroke}
            strokeWidth={item.el.strokeWidth}
            strokeOpacity={item.el.strokeOpacity}
            strokeLinecap="round"
          />
        ))}
        {nodes}
      </g>
    );
  }

  const faceCount = mesh.faces.length;
  const faces = mesh.faces.map((indices, fIdx) => {
    const i0 = indices[0] ?? 0;
    const i1 = indices[1] ?? 0;
    const i2 = indices[2] ?? 0;
    const i3 = indices[3] ?? 0;
    const v0 = transformed[i0] ?? vec3(0, 0, 0);
    const v1 = transformed[i1] ?? vec3(0, 0, 0);
    const v2 = transformed[i2] ?? vec3(0, 0, 0);
    const p0 = projected[i0] ?? { x: 0, y: 0, depth: cameraZ, scale: 1, visible: false };
    const p1 = projected[i1] ?? { x: 0, y: 0, depth: cameraZ, scale: 1, visible: false };
    const p2 = projected[i2] ?? { x: 0, y: 0, depth: cameraZ, scale: 1, visible: false };
    const p3 = projected[i3] ?? { x: 0, y: 0, depth: cameraZ, scale: 1, visible: false };

    const normal = faceNormal(v0, v1, v2);
    const key = shadeFace(normal, KEY_LIGHT);
    const rim = shadeFace(normal, RIM_LIGHT);
    const depth = (p0.depth + p1.depth + p2.depth + p3.depth) * 0.25;
    const df = depthFactor(depth);
    const bandT = 0.5 + 0.5 * Math.sin((fIdx / Math.max(1, faceCount)) * Math.PI * 6 + p.time * 0.6);
    const base = mixHex(p.primaryColor, p.secondaryColor, clamp(bandT * 0.6 + key.rim * 0.4, 0, 1));
    const brightness = 0.26 + key.diffuse * 0.72 + rim.diffuse * 0.25 + key.specular * 0.65;
    const fill = shadeHex(base, brightness);
    const strokeColor = mixHex(base, '#ffffff', clamp(key.rim * 0.55 + key.specular * 0.45, 0, 0.9));

    return {
      depth,
      points: `${r2(p0.x)},${r2(p0.y)} ${r2(p1.x)},${r2(p1.y)} ${r2(p2.x)},${r2(p2.y)} ${r2(p3.x)},${r2(p3.y)}`,
      fill,
      fillOpacity: r2(0.72 + df * 0.26),
      stroke: strokeColor,
      strokeOpacity: r2(0.12 + df * 0.36 + key.rim * 0.24),
    };
  });

  const sorted = sortByDepth(faces);
  return (
    <g>
      {sorted.map((face, idx) => (
        <polygon
          key={idx}
          points={face.points}
          fill={face.fill}
          fillOpacity={face.fillOpacity}
          stroke={face.stroke}
          strokeOpacity={face.strokeOpacity}
          strokeWidth={0.7}
          strokeLinejoin="round"
        />
      ))}
    </g>
  );
}

function renderFacetedSphere(p: SceneParams): ReactNode {
  const subdivisions = p.density === 'low' ? 1 : 2;
  const mesh = getSphereMesh(subdivisions, 1.66);
  const rot = rotationXYZ(
    degToRad(p.tiltX) + Math.sin(p.time * 0.25) * 0.14,
    degToRad(p.tiltY) + p.time * 0.36,
    p.time * 0.08,
  );
  const cameraZ = 5.1;

  const transformed = mesh.vertices.map((v) => transformVec3(rot, v));
  const projected = transformed.map((v) => projectPoint(v, p.width, p.height, p.fov, cameraZ));
  const minDepth = cameraZ - 1.85;
  const maxDepth = cameraZ + 1.85;
  const depthFactor = (d: number) => clamp(1 - (d - minDepth) / Math.max(0.01, maxDepth - minDepth), 0, 1);

  const orbitalRings: ReactNode[] = [];
  if (p.density === 'high' || p.wireframe) {
    const ringCount = p.density === 'high' ? 2 : 1;
    for (let rIdx = 0; rIdx < ringCount; rIdx++) {
      const tilt = rIdx === 0 ? degToRad(68) : degToRad(-52);
      const yaw = rIdx === 0 ? p.time * 0.48 : -p.time * 0.32 + 0.8;
      const ringRot = rotationXYZ(tilt, yaw, rIdx * 0.4);
      const ringRadius = rIdx === 0 ? 2.28 : 2.52;
      const segs = 64;
      const backPts: string[] = [];
      const frontPts: string[] = [];
      for (let i = 0; i <= segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        const rv = transformVec3(ringRot, vec3(Math.cos(a) * ringRadius, 0, Math.sin(a) * ringRadius));
        const pr = projectPoint(rv, p.width, p.height, p.fov, cameraZ);
        const token = `${r2(pr.x)},${r2(pr.y)}`;
        if (rv.z >= 0) frontPts.push(token);
        else backPts.push(token);
      }
      const ringColor = rIdx === 0 ? p.secondaryColor : p.primaryColor;
      if (backPts.length > 1) {
        orbitalRings.push(
          <polyline
            key={`rb${rIdx}`}
            points={backPts.join(' ')}
            fill="none"
            stroke={ringColor}
            strokeOpacity={0.2}
            strokeWidth={1.1}
            strokeDasharray="4 6"
          />,
        );
      }
      if (frontPts.length > 1) {
        orbitalRings.push(
          <polyline
            key={`rf${rIdx}`}
            points={frontPts.join(' ')}
            fill="none"
            stroke={ringColor}
            strokeOpacity={0.78}
            strokeWidth={1.6}
          />,
        );
      }
    }
  }

  if (p.wireframe) {
    const edges = mesh.edges.map(([a, b]) => {
      const pa = projected[a] ?? { x: 0, y: 0, depth: cameraZ, scale: 1, visible: false };
      const pb = projected[b] ?? { x: 0, y: 0, depth: cameraZ, scale: 1, visible: false };
      const depth = (pa.depth + pb.depth) * 0.5;
      const t = depthFactor(depth);
      return {
        depth,
        x1: r2(pa.x),
        y1: r2(pa.y),
        x2: r2(pb.x),
        y2: r2(pb.y),
        stroke: mixHex(p.primaryColor, p.secondaryColor, t),
        strokeWidth: r2(0.65 + t * 1.3),
        strokeOpacity: r2(0.14 + t * 0.78),
      };
    });
    const sortedEdges = sortByDepth(edges);
    return (
      <g filter={p.glow ? `url(#${p.uid}glow)` : undefined}>
        {orbitalRings}
        {sortedEdges.map((edge, idx) => (
          <line
            key={idx}
            x1={edge.x1}
            y1={edge.y1}
            x2={edge.x2}
            y2={edge.y2}
            stroke={edge.stroke}
            strokeWidth={edge.strokeWidth}
            strokeOpacity={edge.strokeOpacity}
          />
        ))}
        {projected.map((pt, idx) => {
          const t = depthFactor(pt.depth);
          if (t < 0.56) return null;
          return (
            <circle
              key={`v${idx}`}
              cx={r2(pt.x)}
              cy={r2(pt.y)}
              r={r2(1.2 + (t - 0.5) * 3.8)}
              fill={mixHex(p.secondaryColor, '#ffffff', 0.4)}
              fillOpacity={r2(0.35 + (t - 0.5) * 1.1)}
            />
          );
        })}
      </g>
    );
  }

  const faces = mesh.faces
    .map((indices) => {
      const i0 = indices[0] ?? 0;
      const i1 = indices[1] ?? 0;
      const i2 = indices[2] ?? 0;
      const v0 = transformed[i0] ?? vec3(0, 0, 0);
      const v1 = transformed[i1] ?? vec3(0, 0, 0);
      const v2 = transformed[i2] ?? vec3(0, 0, 0);
      const normal = faceNormal(v0, v1, v2);
      const key = shadeFace(normal, KEY_LIGHT, vec3(0, 0, 1), 24);
      if (key.facing < -0.05) return null;
      const rim = shadeFace(normal, RIM_LIGHT);
      const p0 = projected[i0] ?? { x: 0, y: 0, depth: cameraZ, scale: 1, visible: false };
      const p1 = projected[i1] ?? { x: 0, y: 0, depth: cameraZ, scale: 1, visible: false };
      const p2 = projected[i2] ?? { x: 0, y: 0, depth: cameraZ, scale: 1, visible: false };
      const depth = (p0.depth + p1.depth + p2.depth) / 3;
      const gradT = clamp(0.5 - normal.y * 0.35 + key.rim * 0.45, 0, 1);
      const base = mixHex(p.primaryColor, p.secondaryColor, gradT);
      const lum = 0.22 + key.diffuse * 0.78 + rim.diffuse * 0.28 + key.specular * 0.85;
      const fill = shadeHex(base, lum);
      const stroke = mixHex(base, '#ffffff', clamp(key.rim * 0.65 + key.specular * 0.45, 0, 0.92));

      return {
        depth,
        points: `${r2(p0.x)},${r2(p0.y)} ${r2(p1.x)},${r2(p1.y)} ${r2(p2.x)},${r2(p2.y)}`,
        fill,
        stroke,
        strokeOpacity: r2(0.18 + key.rim * 0.55),
      };
    })
    .filter((f): f is NonNullable<typeof f> => f !== null);

  const sortedFaces = sortByDepth(faces);

  const haloNodes: ReactNode[] = [];
  if (p.density === 'high' && p.glow) {
    const outerMesh = getSphereMesh(0, 2.04);
    const outerProj = outerMesh.vertices.map((v) =>
      projectPoint(transformVec3(rot, v), p.width, p.height, p.fov, cameraZ),
    );
    for (const [a, b] of outerMesh.edges) {
      const pa = outerProj[a];
      const pb = outerProj[b];
      if (!pa || !pb) continue;
      const t = depthFactor((pa.depth + pb.depth) * 0.5);
      haloNodes.push(
        <line
          key={`h${a}-${b}`}
          x1={r2(pa.x)}
          y1={r2(pa.y)}
          x2={r2(pb.x)}
          y2={r2(pb.y)}
          stroke={p.secondaryColor}
          strokeOpacity={r2(0.08 + t * 0.24)}
          strokeWidth={0.8}
        />,
      );
    }
  }

  return (
    <g>
      {p.glow && (
        <circle
          cx={r2(p.width * 0.5)}
          cy={r2(p.height * 0.5)}
          r={r2(Math.min(p.width, p.height) * 0.34)}
          fill={`url(#${p.uid}aura)`}
          fillOpacity={0.55}
        />
      )}
      {orbitalRings}
      {haloNodes}
      {sortedFaces.map((face, idx) => (
        <polygon
          key={idx}
          points={face.points}
          fill={face.fill}
          stroke={face.stroke}
          strokeOpacity={face.strokeOpacity}
          strokeWidth={0.75}
          strokeLinejoin="round"
        />
      ))}
    </g>
  );
}

function renderRibbonWave(p: SceneParams): ReactNode {
  const rng = mulberry32(p.seed);
  const phaseA = rng() * Math.PI * 2;
  const phaseB = rng() * Math.PI * 2;
  const cols = p.density === 'low' ? 22 : p.density === 'high' ? 44 : 32;
  const rows = p.density === 'low' ? 12 : p.density === 'high' ? 22 : 16;
  const width3d = 8.4;
  const depth3d = 5.4;
  const cameraZ = 6.0;
  const rot = rotationXYZ(degToRad(clamp(p.tiltX, -75, 75) + 18), degToRad(p.tiltY * 0.45), 0);

  const grid: { world: Vec3; proj: ReturnType<typeof projectPoint>; hNorm: number }[][] = [];
  for (let r = 0; r <= rows; r++) {
    const v = r / rows;
    const z = (v - 0.5) * depth3d;
    const row: { world: Vec3; proj: ReturnType<typeof projectPoint>; hNorm: number }[] = [];
    for (let c = 0; c <= cols; c++) {
      const u = c / cols;
      const x = (u - 0.5) * width3d;
      const h1 = Math.sin(u * Math.PI * 2.8 + p.time * 1.15 + phaseA) * 0.52;
      const h2 = Math.cos(v * Math.PI * 2.2 - p.time * 0.85 + phaseB) * 0.42;
      const h3 = Math.sin((u + v) * Math.PI * 3.1 + p.time * 0.65) * 0.22;
      const y = h1 + h2 + h3 - 0.25;
      const world = transformVec3(rot, vec3(x, y, z));
      const proj = projectPoint(world, p.width, p.height, p.fov, cameraZ);
      const hNorm = clamp((h1 + h2 + h3 + 1.16) / 2.32, 0, 1);
      row.push({ world, proj, hNorm });
    }
    grid.push(row);
  }

  if (p.wireframe) {
    const rowLines = grid.map((row, r) => {
      const avgDepth = row.reduce((acc, pt) => acc + pt.proj.depth, 0) / Math.max(1, row.length);
      const df = clamp(1 - (avgDepth - 2.6) / 6.8, 0, 1);
      return {
        depth: avgDepth,
        points: row.map((pt) => `${r2(pt.proj.x)},${r2(pt.proj.y)}`).join(' '),
        stroke: mixHex(p.primaryColor, p.secondaryColor, r / Math.max(1, rows)),
        opacity: r2(0.18 + df * 0.72),
        width: r2(0.8 + df * 1.1),
      };
    });
    const colStride = p.density === 'high' ? 2 : 1;
    const colLines: { points: string; stroke: string; opacity: number }[] = [];
    for (let c = 0; c <= cols; c += colStride) {
      const pts: string[] = [];
      for (let r = 0; r <= rows; r++) {
        const pt = grid[r]?.[c];
        if (pt) pts.push(`${r2(pt.proj.x)},${r2(pt.proj.y)}`);
      }
      colLines.push({
        points: pts.join(' '),
        stroke: mixHex(p.primaryColor, p.secondaryColor, c / Math.max(1, cols)),
        opacity: 0.26,
      });
    }
    const sortedRows = sortByDepth(rowLines);
    return (
      <g filter={p.glow ? `url(#${p.uid}glow)` : undefined}>
        {colLines.map((line, i) => (
          <polyline
            key={`c${i}`}
            points={line.points}
            fill="none"
            stroke={line.stroke}
            strokeOpacity={line.opacity}
            strokeWidth={0.8}
          />
        ))}
        {sortedRows.map((line, i) => (
          <polyline
            key={`r${i}`}
            points={line.points}
            fill="none"
            stroke={line.stroke}
            strokeOpacity={line.opacity}
            strokeWidth={line.width}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ))}
      </g>
    );
  }

  const quads: {
    depth: number;
    points: string;
    fill: string;
    fillOpacity: number;
    stroke: string;
    strokeOpacity: number;
  }[] = [];

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const a = grid[r]?.[c];
      const b = grid[r]?.[c + 1];
      const d = grid[r + 1]?.[c];
      const e = grid[r + 1]?.[c + 1];
      if (!a || !b || !d || !e) continue;
      const normal = faceNormal(a.world, d.world, b.world);
      const shade = shadeFace(normal, KEY_LIGHT, vec3(0, 0, 1), 20);
      const avgH = (a.hNorm + b.hNorm + d.hNorm + e.hNorm) * 0.25;
      const depth = (a.proj.depth + b.proj.depth + d.proj.depth + e.proj.depth) * 0.25;
      const df = clamp(1 - (depth - 2.6) / 6.8, 0, 1);
      const base = mixHex(p.primaryColor, p.secondaryColor, avgH);
      const fill = shadeHex(base, 0.28 + shade.diffuse * 0.65 + shade.specular * 0.55);
      quads.push({
        depth,
        points: `${r2(a.proj.x)},${r2(a.proj.y)} ${r2(b.proj.x)},${r2(b.proj.y)} ${r2(e.proj.x)},${r2(e.proj.y)} ${r2(d.proj.x)},${r2(d.proj.y)}`,
        fill,
        fillOpacity: r2(0.42 + df * 0.48),
        stroke: mixHex(base, '#ffffff', 0.35 + avgH * 0.4),
        strokeOpacity: r2(0.18 + df * 0.42),
      });
    }
  }

  const sortedQuads = sortByDepth(quads);
  return (
    <g>
      {sortedQuads.map((q, idx) => (
        <polygon
          key={idx}
          points={q.points}
          fill={q.fill}
          fillOpacity={q.fillOpacity}
          stroke={q.stroke}
          strokeOpacity={q.strokeOpacity}
          strokeWidth={0.75}
          strokeLinejoin="round"
        />
      ))}
    </g>
  );
}

function renderBokehField(p: SceneParams): ReactNode {
  const rng = mulberry32(p.seed);
  const count = p.density === 'low' ? 28 : p.density === 'high' ? 84 : 52;
  const cameraZ = 5.0;
  const volumeDepth = 11.0;
  const minZ = -7.0;
  const rot = rotationXYZ(
    degToRad(clamp(p.tiltX, -45, 45) * 0.25),
    degToRad(clamp(p.tiltY, -45, 45) * 0.35),
    0,
  );

  const particles = Array.from({ length: count }, () => {
    const baseX = (rng() - 0.5) * 9.5;
    const baseY = (rng() - 0.5) * 6.4;
    const baseZ = rng() * volumeDepth;
    const radius = 0.08 + rng() * 0.34;
    const colorMix = rng();
    const driftSpeed = 0.4 + rng() * 0.9;
    const driftPhase = rng() * Math.PI * 2;
    const travelRate = 0.7 + rng() * 0.65;
    return { baseX, baseY, baseZ, radius, colorMix, driftSpeed, driftPhase, travelRate };
  });

  const projected = particles.map((pt) => {
    const rawZ = (pt.baseZ + p.time * 1.15 * pt.travelRate) % volumeDepth;
    const wrappedZ = rawZ < 0 ? rawZ + volumeDepth : rawZ;
    const z = minZ + wrappedZ;
    const x = pt.baseX + Math.sin(p.time * pt.driftSpeed + pt.driftPhase) * 0.38;
    const y = pt.baseY + Math.cos(p.time * pt.driftSpeed * 0.8 + pt.driftPhase) * 0.26;
    const world = transformVec3(rot, vec3(x, y, z));
    const pr = projectPoint(world, p.width, p.height, p.fov, cameraZ, 0.8);
    const radiusPx = Math.max(1.5, Math.min(180, pt.radius * pr.scale));
    const focusDist = Math.abs(pr.depth - 5.2);
    const blurBucket = focusDist > 3.2 ? 'heavy' : focusDist > 1.65 ? 'soft' : 'sharp';
    const depthFade = clamp(1 - (pr.depth - 1.5) / 10.5, 0.08, 1);
    const edgeFade = clamp((pr.depth - 0.95) / 1.4, 0, 1);
    const alpha = clamp(depthFade * edgeFade * 0.85, 0.05, 0.92);
    return {
      depth: pr.depth,
      x: r2(pr.x),
      y: r2(pr.y),
      r: r2(radiusPx),
      color: mixHex(p.primaryColor, p.secondaryColor, pt.colorMix),
      gradId: pt.colorMix < 0.5 ? `${p.uid}bokehA` : `${p.uid}bokehB`,
      blurBucket,
      alpha: r2(alpha),
      visible: pr.visible,
    };
  });

  const sorted = sortByDepth(projected);

  return (
    <g>
      {p.glow && (
        <ellipse
          cx={r2(p.width * 0.5)}
          cy={r2(p.height * 0.5)}
          rx={r2(p.width * 0.48)}
          ry={r2(p.height * 0.4)}
          fill={`url(#${p.uid}aura)`}
          fillOpacity={0.35}
        />
      )}
      {sorted.map((pt, idx) => {
        if (!pt.visible) return null;
        const filter =
          p.glow && !p.wireframe
            ? pt.blurBucket === 'heavy'
              ? `url(#${p.uid}blurHeavy)`
              : pt.blurBucket === 'soft'
                ? `url(#${p.uid}blurSoft)`
                : undefined
            : undefined;

        if (p.wireframe) {
          return (
            <g key={idx} opacity={pt.alpha}>
              <circle
                cx={pt.x}
                cy={pt.y}
                r={pt.r}
                fill="none"
                stroke={pt.color}
                strokeWidth={pt.blurBucket === 'sharp' ? 1.5 : 1}
              />
              {pt.r > 10 && (
                <path
                  d={`M${r2(pt.x - 4)} ${pt.y}H${r2(pt.x + 4)}M${pt.x} ${r2(pt.y - 4)}V${r2(pt.y + 4)}`}
                  stroke={pt.color}
                  strokeWidth={0.9}
                  strokeOpacity={0.65}
                />
              )}
            </g>
          );
        }

        return (
          <g key={idx} filter={filter} opacity={pt.alpha}>
            <circle cx={pt.x} cy={pt.y} r={pt.r} fill={`url(#${pt.gradId})`} />
            <circle
              cx={pt.x}
              cy={pt.y}
              r={r2(pt.r * 0.92)}
              fill="none"
              stroke={mixHex(pt.color, '#ffffff', 0.45)}
              strokeOpacity={0.28}
              strokeWidth={1}
            />
          </g>
        );
      })}
    </g>
  );
}

function renderPerspectiveGrid(p: SceneParams): ReactNode {
  const rng = mulberry32(p.seed);
  const cols = p.density === 'low' ? 14 : p.density === 'high' ? 32 : 22;
  const rows = p.density === 'low' ? 12 : p.density === 'high' ? 26 : 18;
  const cameraZ = 4.2;
  const floorY = -1.35;
  const nearZ = 3.1;
  const farZ = -18.5;
  const spanX = 16.0;

  const pitchRad = degToRad(clamp(p.tiltX, -20, 60) * 0.35);
  const yawRad = degToRad(clamp(p.tiltY, -60, 60) * 0.4);
  const rot = rotationXYZ(pitchRad, yawRad, 0);

  const horizonWorld = transformVec3(rot, vec3(0, floorY, -180));
  const horizonProj = projectPoint(horizonWorld, p.width, p.height, p.fov, cameraZ, 0.5);
  const horizonY = clamp(horizonProj.y, p.height * 0.14, p.height * 0.78);
  const vanishX = clamp(horizonProj.x, -p.width * 0.5, p.width * 1.5);

  const scrollFrac = (((p.time * 0.85) % 1) + 1) % 1;
  const depthSpan = nearZ - farZ;

  const rowLines: ReactNode[] = [];
  for (let i = 0; i < rows; i++) {
    const tLin = (i + scrollFrac) / rows;
    // Quadratic bias packs lines tightly near the horizon and expands them smoothly near the viewer.
    const t = tLin * tLin;
    const z = farZ + t * depthSpan;
    const left = projectPoint(
      transformVec3(rot, vec3(-spanX, floorY, z)),
      p.width,
      p.height,
      p.fov,
      cameraZ,
      0.3,
    );
    const right = projectPoint(
      transformVec3(rot, vec3(spanX, floorY, z)),
      p.width,
      p.height,
      p.fov,
      cameraZ,
      0.3,
    );
    if (!left.visible && !right.visible) continue;
    const alpha = clamp(tLin * 0.95, 0.06, 0.92);
    const stroke = mixHex(p.secondaryColor, p.primaryColor, clamp(tLin, 0, 1));
    rowLines.push(
      <line
        key={`hr${i}`}
        x1={r2(left.x)}
        y1={r2(left.y)}
        x2={r2(right.x)}
        y2={r2(right.y)}
        stroke={stroke}
        strokeOpacity={r2(alpha)}
        strokeWidth={r2(0.8 + tLin * 1.4)}
      />,
    );
  }

  const colLines: ReactNode[] = [];
  const halfCols = Math.floor(cols / 2);
  for (let i = -halfCols; i <= halfCols; i++) {
    const x = (i / Math.max(1, halfCols)) * spanX;
    const farPt = projectPoint(
      transformVec3(rot, vec3(x, floorY, farZ)),
      p.width,
      p.height,
      p.fov,
      cameraZ,
      0.3,
    );
    const nearPt = projectPoint(
      transformVec3(rot, vec3(x, floorY, nearZ)),
      p.width,
      p.height,
      p.fov,
      cameraZ,
      0.3,
    );
    const edgeFade = 1 - Math.abs(i / Math.max(1, halfCols)) * 0.45;
    colLines.push(
      <line
        key={`hc${i}`}
        x1={r2(farPt.x)}
        y1={r2(farPt.y)}
        x2={r2(nearPt.x)}
        y2={r2(nearPt.y)}
        stroke={`url(#${p.uid}gridFade)`}
        strokeOpacity={r2(0.28 + edgeFade * 0.62)}
        strokeWidth={i === 0 ? 1.8 : 1.15}
      />,
    );
  }

  const starCount = p.density === 'low' ? 18 : p.density === 'high' ? 48 : 30;
  const stars: ReactNode[] = [];
  for (let i = 0; i < starCount; i++) {
    const sx = rng() * p.width;
    const sy = rng() * horizonY * 0.94;
    const sr = 0.6 + rng() * 1.6;
    const twinkle = 0.3 + 0.6 * (0.5 + 0.5 * Math.sin(p.time * (1.2 + rng() * 1.4) + rng() * Math.PI * 2));
    stars.push(
      <circle
        key={`st${i}`}
        cx={r2(sx)}
        cy={r2(sy)}
        r={r2(sr)}
        fill={i % 3 === 0 ? p.secondaryColor : '#ffffff'}
        fillOpacity={r2(twinkle * 0.72)}
      />,
    );
  }

  const auraR = Math.min(p.width, p.height) * 0.38;
  return (
    <g>
      {stars}
      {p.glow && (
        <ellipse
          cx={r2(vanishX)}
          cy={r2(horizonY)}
          rx={r2(auraR * 1.65)}
          ry={r2(auraR * 0.72)}
          fill={`url(#${p.uid}horizonAura)`}
          fillOpacity={0.78}
        />
      )}
      {!p.wireframe && p.glow && (
        <rect
          x={0}
          y={r2(horizonY)}
          width={p.width}
          height={r2(Math.max(0, p.height - horizonY))}
          fill={`url(#${p.uid}floorSheen)`}
        />
      )}
      <g filter={p.glow ? `url(#${p.uid}glowSoft)` : undefined}>
        {colLines}
        {rowLines}
      </g>
      <line
        x1={0}
        y1={r2(horizonY)}
        x2={p.width}
        y2={r2(horizonY)}
        stroke={mixHex(p.secondaryColor, '#ffffff', 0.45)}
        strokeOpacity={p.glow ? 0.92 : 0.65}
        strokeWidth={p.glow ? 2 : 1.2}
      />
    </g>
  );
}

export function Ambient3d({ width, height, frame, fps, props }: MotionComponentProps) {
  const rawUid = useId();
  const uid = `a3d-${rawUid.replace(/[^a-zA-Z0-9_-]/g, '')}-`;

  const rawScene = str(props.scene, 'wireframeTorus') as AmbientScene;
  const scene: AmbientScene = SCENES.has(rawScene) ? rawScene : 'wireframeTorus';
  const rawDensity = str(props.density, 'medium') as DensityLevel;
  const density: DensityLevel = DENSITIES.has(rawDensity) ? rawDensity : 'medium';

  const primaryColor = str(props.primaryColor, '#6366f1');
  const secondaryColor = str(props.secondaryColor, '#22d3ee');
  const bgColor = normalizeBgColor(str(props.bgColor, 'transparent'));
  const speed = clamp(num(props.speed, 1), -4, 4);
  const tiltX = clamp(num(props.tiltX, 22), -90, 90);
  const tiltY = clamp(num(props.tiltY, 0), -90, 90);
  const fov = clamp(num(props.fov, 50), 20, 120);
  const seed = Math.round(clamp(num(props.seed, 42), 0, 99999));
  const opacity = clamp(num(props.opacity, 1), 0, 1);
  const wireframe = bool(props.wireframe, false);
  const glow = bool(props.glow, true);

  const safeW = Number.isFinite(width) && width > 0 ? width : 1280;
  const safeH = Number.isFinite(height) && height > 0 ? height : 720;
  const safeFps = Number.isFinite(fps) && fps > 0 ? fps : 30;
  const time = ((Number.isFinite(frame) ? frame : 0) / safeFps) * speed;

  const params: SceneParams = {
    scene,
    width: safeW,
    height: safeH,
    time,
    primaryColor,
    secondaryColor,
    tiltX,
    tiltY,
    fov,
    density,
    seed,
    wireframe,
    glow,
    uid,
  };

  let content: ReactNode;
  switch (scene) {
    case 'facetedSphere':
      content = renderFacetedSphere(params);
      break;
    case 'ribbonWave':
      content = renderRibbonWave(params);
      break;
    case 'bokehField':
      content = renderBokehField(params);
      break;
    case 'perspectiveGrid':
      content = renderPerspectiveGrid(params);
      break;
    default:
      content = renderWireframeTorus(params);
      break;
  }

  return (
    <div
      data-ambient3d-scene={scene}
      style={{
        position: 'absolute',
        inset: 0,
        width: safeW,
        height: safeH,
        overflow: 'hidden',
        backgroundColor: bgColor,
        opacity,
      }}
    >
      <svg
        width={safeW}
        height={safeH}
        viewBox={`0 0 ${safeW} ${safeH}`}
        style={{ display: 'block', width: '100%', height: '100%' }}
        aria-hidden="true"
      >
        <defs>
          <filter id={`${uid}glow`} x="-25%" y="-25%" width="150%" height="150%">
            <feGaussianBlur stdDeviation="2.6" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
          <filter id={`${uid}glowSoft`} x="-15%" y="-15%" width="130%" height="130%">
            <feGaussianBlur stdDeviation="1.4" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
          <filter id={`${uid}blurSoft`} x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="3.5" />
          </filter>
          <filter id={`${uid}blurHeavy`} x="-60%" y="-60%" width="220%" height="220%">
            <feGaussianBlur stdDeviation="9" />
          </filter>
          <radialGradient id={`${uid}aura`} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor={secondaryColor} stopOpacity="0.65" />
            <stop offset="48%" stopColor={primaryColor} stopOpacity="0.28" />
            <stop offset="100%" stopColor={primaryColor} stopOpacity="0" />
          </radialGradient>
          <radialGradient id={`${uid}horizonAura`} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor={secondaryColor} stopOpacity="0.72" />
            <stop offset="42%" stopColor={primaryColor} stopOpacity="0.34" />
            <stop offset="100%" stopColor={primaryColor} stopOpacity="0" />
          </radialGradient>
          <linearGradient id={`${uid}gridFade`} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor={secondaryColor} stopOpacity="0.2" />
            <stop offset="100%" stopColor={primaryColor} stopOpacity="0.95" />
          </linearGradient>
          <linearGradient id={`${uid}floorSheen`} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor={secondaryColor} stopOpacity="0.2" />
            <stop offset="55%" stopColor={primaryColor} stopOpacity="0.06" />
            <stop offset="100%" stopColor={primaryColor} stopOpacity="0" />
          </linearGradient>
          <radialGradient id={`${uid}bokehA`} cx="40%" cy="38%" r="60%">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.7" />
            <stop offset="45%" stopColor={primaryColor} stopOpacity="0.55" />
            <stop offset="100%" stopColor={primaryColor} stopOpacity="0" />
          </radialGradient>
          <radialGradient id={`${uid}bokehB`} cx="40%" cy="38%" r="60%">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.72" />
            <stop offset="45%" stopColor={secondaryColor} stopOpacity="0.52" />
            <stop offset="100%" stopColor={secondaryColor} stopOpacity="0" />
          </radialGradient>
        </defs>
        {content}
      </svg>
    </div>
  );
}
