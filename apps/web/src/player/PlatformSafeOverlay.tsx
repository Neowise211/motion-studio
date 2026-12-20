import {
  PLATFORM_SAFE_ZONE_PROFILES,
  PLATFORM_SAFE_ZONES,
  type PlatformSafeZoneProfile,
  platformActionSafeRect,
  platformObstructionRects,
  platformSafeContentRect,
} from '@motion-studio/core';
import { useId, useState } from 'react';
import './platformSafeOverlay.css';

export function PlatformSafeOverlay({
  width,
  height,
  defaultProfile = 'none',
  onProfileChange,
}: {
  width: number;
  height: number;
  defaultProfile?: PlatformSafeZoneProfile;
  onProfileChange?: (profile: PlatformSafeZoneProfile) => void;
}) {
  const [profile, setProfile] = useState<PlatformSafeZoneProfile>(defaultProfile);
  const selectId = useId();
  const patternId = useId();

  const unit = Math.max(1, Math.min(width, height));
  const hatchTile = Math.max(12, Math.round(unit * 0.024));
  const hatchStroke = Math.max(1.5, unit * 0.0022);
  const safeRect = platformSafeContentRect(profile, width, height);
  const actionRect = platformActionSafeRect(profile, width, height);
  const obstructions = platformObstructionRects(profile, width, height);

  function handleChange(next: PlatformSafeZoneProfile) {
    setProfile(next);
    onProfileChange?.(next);
  }

  return (
    <div className="ms-safe-overlay" data-profile={profile}>
      <div className="ms-safe-overlay-toolbar">
        <label className="ms-safe-overlay-label" htmlFor={selectId}>
          Safe Zones
        </label>
        <select
          id={selectId}
          className="ms-safe-overlay-select"
          aria-label="Safe Zones"
          value={profile}
          onChange={(event) => handleChange(event.target.value as PlatformSafeZoneProfile)}
        >
          {PLATFORM_SAFE_ZONE_PROFILES.map((key) => (
            <option key={key} value={key}>
              {PLATFORM_SAFE_ZONES[key].shortLabel}
            </option>
          ))}
        </select>
      </div>
      {profile !== 'none' && width > 0 && height > 0 && (
        <svg
          className="ms-safe-overlay-svg"
          viewBox={`0 0 ${width} ${height}`}
          preserveAspectRatio="xMidYMid meet"
          aria-hidden="true"
          focusable="false"
        >
          <defs>
            <pattern
              id={patternId}
              width={hatchTile}
              height={hatchTile}
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(45)"
            >
              <line
                x1="0"
                y1="0"
                x2="0"
                y2={hatchTile}
                stroke="rgba(248, 113, 113, 0.38)"
                strokeWidth={hatchStroke}
              />
            </pattern>
          </defs>
          {obstructions.map((rect) => {
            const labelSize = Math.max(
              14,
              Math.min(
                Math.round(unit * 0.028),
                Math.round(rect.width * 0.15),
                Math.round(rect.height * 0.4),
              ),
            );
            return (
              <g key={rect.id} data-obstruction={rect.id}>
                <rect
                  x={rect.x}
                  y={rect.y}
                  width={rect.width}
                  height={rect.height}
                  fill="rgba(239, 68, 68, 0.18)"
                />
                <rect
                  x={rect.x}
                  y={rect.y}
                  width={rect.width}
                  height={rect.height}
                  fill={`url(#${patternId})`}
                  stroke="rgba(248, 113, 113, 0.55)"
                  strokeWidth="1"
                  vectorEffect="non-scaling-stroke"
                />
                {rect.label && (
                  <text
                    x={rect.x + rect.width / 2}
                    y={rect.y + rect.height / 2}
                    fill="#ffe4e6"
                    stroke="rgba(16, 17, 20, 0.85)"
                    strokeWidth={Math.max(4, Math.round(labelSize * 0.24))}
                    strokeLinejoin="round"
                    paintOrder="stroke"
                    fontSize={labelSize}
                    fontWeight="600"
                    fontFamily="system-ui, -apple-system, sans-serif"
                    textAnchor="middle"
                    dominantBaseline="central"
                  >
                    {rect.label}
                  </text>
                )}
              </g>
            );
          })}
          {actionRect && (
            <g data-guide="action-safe">
              <rect
                x={actionRect.x}
                y={actionRect.y}
                width={actionRect.width}
                height={actionRect.height}
                fill="none"
                stroke="rgba(251, 191, 36, 0.72)"
                strokeWidth="1.5"
                strokeDasharray="6 4"
                vectorEffect="non-scaling-stroke"
              />
              <text
                x={actionRect.x + Math.round(unit * 0.012)}
                y={actionRect.y + Math.round(unit * 0.022)}
                fill="#fef3c7"
                stroke="rgba(16, 17, 20, 0.85)"
                strokeWidth={Math.max(4, Math.round(unit * 0.005))}
                strokeLinejoin="round"
                paintOrder="stroke"
                fontSize={Math.max(14, Math.round(unit * 0.022))}
                fontWeight="600"
                fontFamily="system-ui, -apple-system, sans-serif"
                dominantBaseline="hanging"
              >
                Action Safe 90%
              </text>
            </g>
          )}
          <g data-guide="safe-content">
            <rect
              x={safeRect.x}
              y={safeRect.y}
              width={safeRect.width}
              height={safeRect.height}
              fill="none"
              stroke="rgba(52, 211, 153, 0.85)"
              strokeWidth="1.75"
              strokeDasharray="8 5"
              vectorEffect="non-scaling-stroke"
            />
            {profile === 'broadcastTitle' && (
              <text
                x={safeRect.x + Math.round(unit * 0.012)}
                y={safeRect.y + Math.round(unit * 0.014)}
                fill="#d1fae5"
                stroke="rgba(16, 17, 20, 0.85)"
                strokeWidth={Math.max(4, Math.round(unit * 0.005))}
                strokeLinejoin="round"
                paintOrder="stroke"
                fontSize={Math.max(14, Math.round(unit * 0.022))}
                fontWeight="600"
                fontFamily="system-ui, -apple-system, sans-serif"
                dominantBaseline="hanging"
              >
                Title Safe 80%
              </text>
            )}
          </g>
        </svg>
      )}
    </div>
  );
}
