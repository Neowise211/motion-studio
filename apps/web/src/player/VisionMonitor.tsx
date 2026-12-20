import { colorVisionMatrixString, VISION_MODES, type VisionMode, visionFilterId } from '@motion-studio/core';
import type { CSSProperties } from 'react';
import './visionMonitor.css';

export function visionStageStyle(mode: VisionMode): CSSProperties | undefined {
  if (mode === 'normal') return undefined;
  return { filter: `url(#${visionFilterId(mode)})` };
}

export function VisionMonitor({
  mode,
  onChange,
}: {
  mode: VisionMode;
  onChange: (mode: VisionMode) => void;
}) {
  const active = mode !== 'normal';
  return (
    <>
      <svg aria-hidden="true" width="0" height="0" className="ms-vision-defs">
        <defs>
          {VISION_MODES.filter((spec) => spec.id !== 'normal').map((spec) => (
            <filter key={spec.id} id={spec.filterId} colorInterpolationFilters={spec.colorInterpolation}>
              <feColorMatrix type="matrix" values={colorVisionMatrixString(spec.id)} />
            </filter>
          ))}
        </defs>
      </svg>
      <label
        className="ms-vision"
        data-active={active ? 'true' : 'false'}
        title="Preview-only luminance & color-vision simulation (does not affect export)"
      >
        <span className="ms-vision-label">Vision:</span>
        <select
          className="ms-vision-select"
          aria-label="Vision simulation"
          value={mode}
          onChange={(event) => onChange(event.target.value as VisionMode)}
        >
          {VISION_MODES.map((spec) => (
            <option key={spec.id} value={spec.id} title={spec.description}>
              {spec.label}
            </option>
          ))}
        </select>
      </label>
    </>
  );
}
