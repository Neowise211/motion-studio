import type { Preset } from '@motion-studio/core';

export type GuideMode = 'off' | 'safe' | 'thirds' | 'crosshair' | 'social' | 'all';

export type GuideModeOption = {
  id: GuideMode;
  label: string;
  shortLabel: string;
  description: string;
};

export const GUIDE_MODES: readonly GuideModeOption[] = [
  { id: 'off', label: 'Off', shortLabel: 'Off', description: 'Hide all canvas guides' },
  {
    id: 'safe',
    label: 'Title & Action Safe',
    shortLabel: 'Safe',
    description: '90% action-safe and 80% title-safe frames',
  },
  {
    id: 'thirds',
    label: 'Rule of Thirds',
    shortLabel: '3×3',
    description: 'Crisp 3×3 composition grid',
  },
  {
    id: 'crosshair',
    label: 'Center Crosshair',
    shortLabel: 'Center',
    description: 'Horizontal and vertical center lines',
  },
  {
    id: 'social',
    label: 'Social 9:16 Safe',
    shortLabel: 'Social',
    description: 'Top, bottom, and right mobile UI danger zones',
  },
  {
    id: 'all',
    label: 'All',
    shortLabel: 'All',
    description: 'Combine thirds, safe areas, and center crosshair',
  },
];

export const GUIDES_STORAGE_KEY = 'motion.previewGuides';
export const CYCLE_GUIDES_EVENT = 'ms:cycle-guides';

const GUIDE_MODE_IDS = new Set<string>(GUIDE_MODES.map((m) => m.id));

export function readStoredGuideMode(): GuideMode {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return 'off';
    const raw = window.localStorage.getItem(GUIDES_STORAGE_KEY);
    if (raw && GUIDE_MODE_IDS.has(raw)) return raw as GuideMode;
  } catch {
    // Ignore storage access errors in restricted environments.
  }
  return 'off';
}

export function saveGuideMode(mode: GuideMode): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(GUIDES_STORAGE_KEY, mode);
  } catch {
    // Ignore storage access errors in restricted environments.
  }
}

export function nextGuideMode(current: GuideMode, preset: Preset): GuideMode {
  const sequence: GuideMode[] =
    preset === '9:16'
      ? ['off', 'safe', 'thirds', 'crosshair', 'social', 'all']
      : ['off', 'safe', 'thirds', 'crosshair', 'all'];
  const index = sequence.indexOf(current);
  return sequence[(index + 1) % sequence.length] ?? 'off';
}

export function dispatchCycleGuides(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event(CYCLE_GUIDES_EVENT));
}

export function computeContainedSize(
  stageWidth: number,
  stageHeight: number,
  compWidth: number,
  compHeight: number,
): { width: number; height: number } {
  if (stageWidth <= 0 || stageHeight <= 0 || compWidth <= 0 || compHeight <= 0) {
    return { width: 0, height: 0 };
  }
  const scale = Math.min(stageWidth / compWidth, stageHeight / compHeight);
  return {
    width: Math.max(1, Math.floor(compWidth * scale)),
    height: Math.max(1, Math.floor(compHeight * scale)),
  };
}

export type PreviewOverlaysProps = {
  mode: GuideMode;
  preset: Preset;
  compWidth: number;
  compHeight: number;
};

/**
 * Pure DOM/SVG canvas guides rendered strictly over the Remotion Player stage.
 * Never mounted inside TimelineComposition, so guides are never baked into exports.
 */
export function PreviewOverlays({ mode, preset, compWidth, compHeight }: PreviewOverlaysProps) {
  if (mode === 'off' || compWidth <= 0 || compHeight <= 0) return null;

  const showSafe = mode === 'safe' || mode === 'all';
  const showThirds = mode === 'thirds' || mode === 'all';
  const showCrosshair = mode === 'crosshair' || mode === 'all';
  const showSocial = mode === 'social' || (mode === 'all' && preset === '9:16');

  const minSide = Math.min(compWidth, compHeight);
  const labelSize = Math.round(minSide * (preset === '9:16' ? 0.034 : 0.024));
  const pad = Math.round(minSide * 0.012);
  const cross = Math.round(minSide * 0.024);
  const thirdTick = Math.round(minSide * 0.014);

  // Safe area coordinates: 90% action safe (5% inset), 80% title safe (10% inset).
  const actionX = compWidth * 0.05;
  const actionY = compHeight * 0.05;
  const actionW = compWidth * 0.9;
  const actionH = compHeight * 0.9;

  const titleX = compWidth * 0.1;
  const titleY = compHeight * 0.1;
  const titleW = compWidth * 0.8;
  const titleH = compHeight * 0.8;

  // Rule of thirds coordinates.
  const x1 = compWidth / 3;
  const x2 = (compWidth * 2) / 3;
  const y1 = compHeight / 3;
  const y2 = (compHeight * 2) / 3;

  // Center coordinates.
  const cx = compWidth / 2;
  const cy = compHeight / 2;

  // 9:16 social UI danger zones (Reels / TikTok / Shorts chrome overlays).
  const socialTopH = compHeight * 0.12;
  const socialBottomH = compHeight * 0.2;
  const socialBottomY = compHeight - socialBottomH;
  const socialRailW = compWidth * 0.15;
  const socialRailX = compWidth - socialRailW;
  const socialRailY = compHeight * 0.42;
  const socialRailH = socialBottomY - socialRailY;

  return (
    <svg
      className="ms-preview-overlays"
      data-testid="preview-overlays"
      data-guide-mode={mode}
      data-preset={preset}
      viewBox={`0 0 ${compWidth} ${compHeight}`}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      {showSocial && (
        <g data-guide="social-safe" className="ms-guide-social">
          <rect
            x={0}
            y={0}
            width={compWidth}
            height={socialTopH}
            fill="rgba(255, 86, 112, 0.18)"
            stroke="rgba(255, 118, 140, 0.65)"
            strokeWidth={1}
            strokeDasharray="6 4"
            vectorEffect="non-scaling-stroke"
          />
          <text
            x={pad * 2}
            y={socialTopH - pad * 1.4}
            fontSize={labelSize}
            className="ms-guide-label ms-guide-label-danger"
          >
            TOP UI
          </text>

          <rect
            x={socialRailX}
            y={socialRailY}
            width={socialRailW}
            height={socialRailH}
            fill="rgba(255, 86, 112, 0.18)"
            stroke="rgba(255, 118, 140, 0.65)"
            strokeWidth={1}
            strokeDasharray="6 4"
            vectorEffect="non-scaling-stroke"
          />
          <text
            x={socialRailX + socialRailW / 2}
            y={socialRailY + socialRailH / 2}
            fontSize={labelSize}
            textAnchor="middle"
            dominantBaseline="middle"
            transform={`rotate(-90 ${socialRailX + socialRailW / 2} ${socialRailY + socialRailH / 2})`}
            className="ms-guide-label ms-guide-label-danger"
          >
            ACTIONS
          </text>

          <rect
            x={0}
            y={socialBottomY}
            width={compWidth}
            height={socialBottomH}
            fill="rgba(255, 86, 112, 0.2)"
            stroke="rgba(255, 118, 140, 0.65)"
            strokeWidth={1}
            strokeDasharray="6 4"
            vectorEffect="non-scaling-stroke"
          />
          <text
            x={pad * 2}
            y={socialBottomY + labelSize + pad * 1.2}
            fontSize={labelSize}
            className="ms-guide-label ms-guide-label-danger"
          >
            CAPTION &amp; AUDIO UI
          </text>
        </g>
      )}

      {showThirds && (
        <g data-guide="thirds" className="ms-guide-thirds">
          {[x1, x2].map((x) => (
            <line
              key={`v-${x}`}
              x1={x}
              y1={0}
              x2={x}
              y2={compHeight}
              stroke="rgba(255, 255, 255, 0.34)"
              strokeWidth={1}
              vectorEffect="non-scaling-stroke"
            />
          ))}
          {[y1, y2].map((y) => (
            <line
              key={`h-${y}`}
              x1={0}
              y1={y}
              x2={compWidth}
              y2={y}
              stroke="rgba(255, 255, 255, 0.34)"
              strokeWidth={1}
              vectorEffect="non-scaling-stroke"
            />
          ))}
          {(
            [
              [x1, y1],
              [x2, y1],
              [x1, y2],
              [x2, y2],
            ] as const
          ).map(([ix, iy]) => (
            <g key={`p-${ix}-${iy}`}>
              <line
                x1={ix - thirdTick}
                y1={iy}
                x2={ix + thirdTick}
                y2={iy}
                stroke="rgba(255, 255, 255, 0.72)"
                strokeWidth={1}
                vectorEffect="non-scaling-stroke"
              />
              <line
                x1={ix}
                y1={iy - thirdTick}
                x2={ix}
                y2={iy + thirdTick}
                stroke="rgba(255, 255, 255, 0.72)"
                strokeWidth={1}
                vectorEffect="non-scaling-stroke"
              />
            </g>
          ))}
        </g>
      )}

      {showSafe && (
        <g data-guide="safe-area" className="ms-guide-safe">
          <rect
            data-guide="action-safe"
            x={actionX}
            y={actionY}
            width={actionW}
            height={actionH}
            fill="none"
            stroke="rgba(255, 255, 255, 0.52)"
            strokeWidth={1}
            strokeDasharray="8 5"
            vectorEffect="non-scaling-stroke"
          />
          <text
            x={actionX + pad}
            y={actionY + labelSize + pad * 0.4}
            fontSize={labelSize}
            className="ms-guide-label"
          >
            ACTION 90%
          </text>

          <rect
            data-guide="title-safe"
            x={titleX}
            y={titleY}
            width={titleW}
            height={titleH}
            fill="none"
            stroke="rgba(150, 165, 255, 0.8)"
            strokeWidth={1}
            strokeDasharray="5 4"
            vectorEffect="non-scaling-stroke"
          />
          <text
            x={titleX + pad}
            y={titleY + labelSize + pad * 0.4}
            fontSize={labelSize}
            className="ms-guide-label ms-guide-label-accent"
          >
            TITLE 80%
          </text>
        </g>
      )}

      {showCrosshair && (
        <g data-guide="crosshair" className="ms-guide-crosshair">
          <line
            x1={cx}
            y1={0}
            x2={cx}
            y2={compHeight}
            stroke="rgba(150, 165, 255, 0.3)"
            strokeWidth={1}
            strokeDasharray="4 6"
            vectorEffect="non-scaling-stroke"
          />
          <line
            x1={0}
            y1={cy}
            x2={compWidth}
            y2={cy}
            stroke="rgba(150, 165, 255, 0.3)"
            strokeWidth={1}
            strokeDasharray="4 6"
            vectorEffect="non-scaling-stroke"
          />
          <circle
            cx={cx}
            cy={cy}
            r={Math.round(cross * 0.48)}
            fill="none"
            stroke="rgba(150, 165, 255, 0.85)"
            strokeWidth={1}
            vectorEffect="non-scaling-stroke"
          />
          <line
            x1={cx - cross}
            y1={cy}
            x2={cx + cross}
            y2={cy}
            stroke="rgba(255, 255, 255, 0.9)"
            strokeWidth={1}
            vectorEffect="non-scaling-stroke"
          />
          <line
            x1={cx}
            y1={cy - cross}
            x2={cx}
            y2={cy + cross}
            stroke="rgba(255, 255, 255, 0.9)"
            strokeWidth={1}
            vectorEffect="non-scaling-stroke"
          />
        </g>
      )}
    </svg>
  );
}
