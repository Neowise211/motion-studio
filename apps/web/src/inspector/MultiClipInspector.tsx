import {
  buildBatchChannelValueCommands,
  buildSpatialAlignCommands,
  buildSpatialDistributeCommands,
  buildStaggerStartsCommands,
  type Clip,
  type Command,
  clipEnd,
  type Project,
  type SpatialAlignMode,
  type SpatialDistributeAxis,
} from '@motion-studio/core';
import { type ReactNode, useId, useState } from 'react';
import { useEditor } from '../state/store';
import './multiClipInspector.css';

const STAGGER_PRESETS = [6, 10, 15] as const;

type AlignButtonDef = {
  mode: Exclude<SpatialAlignMode, 'resetCenter'>;
  label: string;
  icon: ReactNode;
};

function AlignIcon({ children }: { children: ReactNode }) {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      {children}
    </svg>
  );
}

const ALIGN_BUTTONS: readonly AlignButtonDef[] = [
  {
    mode: 'left',
    label: 'Left',
    icon: (
      <AlignIcon>
        <path d="M2.5 2v12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        <rect x="4.5" y="4" width="9" height="3" rx="0.75" fill="currentColor" />
        <rect x="4.5" y="9" width="6" height="3" rx="0.75" fill="currentColor" />
      </AlignIcon>
    ),
  },
  {
    mode: 'centerX',
    label: 'Center H',
    icon: (
      <AlignIcon>
        <path d="M8 2v12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        <rect x="3" y="4" width="10" height="3" rx="0.75" fill="currentColor" />
        <rect x="4.5" y="9" width="7" height="3" rx="0.75" fill="currentColor" />
      </AlignIcon>
    ),
  },
  {
    mode: 'right',
    label: 'Right',
    icon: (
      <AlignIcon>
        <path d="M13.5 2v12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        <rect x="2.5" y="4" width="9" height="3" rx="0.75" fill="currentColor" />
        <rect x="5.5" y="9" width="6" height="3" rx="0.75" fill="currentColor" />
      </AlignIcon>
    ),
  },
  {
    mode: 'top',
    label: 'Top',
    icon: (
      <AlignIcon>
        <path d="M2 2.5h12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        <rect x="4" y="4.5" width="3" height="9" rx="0.75" fill="currentColor" />
        <rect x="9" y="4.5" width="3" height="6" rx="0.75" fill="currentColor" />
      </AlignIcon>
    ),
  },
  {
    mode: 'centerY',
    label: 'Middle V',
    icon: (
      <AlignIcon>
        <path d="M2 8h12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        <rect x="4" y="3" width="3" height="10" rx="0.75" fill="currentColor" />
        <rect x="9" y="4.5" width="3" height="7" rx="0.75" fill="currentColor" />
      </AlignIcon>
    ),
  },
  {
    mode: 'bottom',
    label: 'Bottom',
    icon: (
      <AlignIcon>
        <path d="M2 13.5h12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        <rect x="4" y="2.5" width="3" height="9" rx="0.75" fill="currentColor" />
        <rect x="9" y="5.5" width="3" height="6" rx="0.75" fill="currentColor" />
      </AlignIcon>
    ),
  },
];

export function MultiClipInspector({ project, selection }: { project: Project; selection: string[] }) {
  const prefix = useId();
  const [staggerStep, setStaggerStep] = useState(10);
  const [opacity, setOpacity] = useState(1);
  const [scale, setScale] = useState(1);

  const lockedTracks = new Set(project.tracks.filter((t) => t.locked).map((t) => t.id));
  const seen = new Set<string>();
  const selectedClips: Clip[] = [];
  for (const id of selection) {
    if (seen.has(id)) continue;
    seen.add(id);
    const clip = project.clips[id];
    if (clip) selectedClips.push(clip);
  }

  const unlockedClips = selectedClips.filter((c) => !lockedTracks.has(c.trackId));
  const visualClips = unlockedClips.filter((c) => c.kind !== 'audio');
  const lockedCount = selectedClips.length - unlockedClips.length;

  const minStart = selectedClips.length > 0 ? Math.min(...selectedClips.map((c) => c.start)) : 0;
  const maxEnd = selectedClips.length > 0 ? Math.max(...selectedClips.map((c) => clipEnd(c))) : 0;
  const spanFrames = maxEnd - minStart;

  function runBatch(commands: Command[], label: string) {
    if (commands.length === 0) return;
    void useEditor.getState().dispatch(commands, label);
  }

  function handleAlign(mode: SpatialAlignMode, label: string) {
    runBatch(buildSpatialAlignCommands(project, selection, mode), label);
  }

  function handleDistribute(axis: SpatialDistributeAxis) {
    const label = axis === 'x' ? 'Distribute horizontally' : 'Distribute vertically';
    runBatch(buildSpatialDistributeCommands(project, selection, axis), label);
  }

  function handleStagger() {
    runBatch(buildStaggerStartsCommands(project, selection, staggerStep), 'Stagger clip starts');
  }

  function handleBatchOpacity() {
    runBatch(buildBatchChannelValueCommands(project, selection, 'opacity', opacity), 'Set batch opacity');
  }

  function handleBatchScale() {
    runBatch(buildBatchChannelValueCommands(project, selection, 'scale', scale), 'Set batch scale');
  }

  const canAlign = visualClips.length >= 2;
  const canReset = visualClips.length >= 1;
  const canDistribute = visualClips.length >= 3;
  const canStagger = unlockedClips.length >= 2;
  const canBatchTransform = visualClips.length >= 1;

  return (
    <div className="motion-inspector">
      <div className="ms-multi-header">
        <strong>Multi-select</strong>
        <span className="ms-multi-badge">{selectedClips.length} clips</span>
      </div>
      <dl>
        <div>
          <dt>Range</dt>
          <dd>
            {minStart}–{maxEnd} f
          </dd>
        </div>
        <div>
          <dt>Span</dt>
          <dd>
            {spanFrames} f ({(spanFrames / project.fps).toFixed(1)} s)
          </dd>
        </div>
      </dl>
      {lockedCount > 0 && (
        <p className="ms-multi-note">
          {lockedCount} on locked {lockedCount === 1 ? 'track' : 'tracks'} (skipped)
        </p>
      )}

      <h3>Spatial Align</h3>
      <div className="ms-multi-grid">
        {ALIGN_BUTTONS.map(({ mode, label, icon }) => (
          <button
            key={mode}
            type="button"
            className="ms-multi-btn"
            disabled={!canAlign}
            onClick={() => handleAlign(mode, `Align ${label.toLowerCase()}`)}
          >
            {icon}
            <span>{label}</span>
          </button>
        ))}
      </div>
      <button
        type="button"
        className="ms-multi-btn ms-multi-full"
        disabled={!canReset}
        onClick={() => handleAlign('resetCenter', 'Reset origin')}
      >
        Reset Origin
      </button>
      <div className="ms-multi-pair">
        <button
          type="button"
          className="ms-multi-btn"
          disabled={!canDistribute}
          title={canDistribute ? undefined : 'Select 3 or more visual clips to distribute'}
          onClick={() => handleDistribute('x')}
        >
          Distribute H
        </button>
        <button
          type="button"
          className="ms-multi-btn"
          disabled={!canDistribute}
          title={canDistribute ? undefined : 'Select 3 or more visual clips to distribute'}
          onClick={() => handleDistribute('y')}
        >
          Distribute V
        </button>
      </div>

      <h3>Temporal Stagger</h3>
      <div className="ms-multi-presets">
        {STAGGER_PRESETS.map((preset) => (
          <button
            key={preset}
            type="button"
            className="ms-multi-btn"
            aria-pressed={staggerStep === preset}
            disabled={!canStagger}
            onClick={() => setStaggerStep(preset)}
          >
            +{preset}f
          </button>
        ))}
      </div>
      <div className="ms-multi-stagger-row">
        <label htmlFor={`${prefix}stagger`}>
          <span>Step (frames)</span>
          <input
            id={`${prefix}stagger`}
            type="number"
            min={0}
            step={1}
            disabled={!canStagger}
            value={staggerStep}
            onChange={(e) => {
              const next = e.currentTarget.valueAsNumber;
              if (Number.isFinite(next) && next >= 0) setStaggerStep(Math.round(next));
            }}
          />
        </label>
        <button
          type="button"
          className="ms-multi-btn ms-multi-primary"
          disabled={!canStagger}
          onClick={handleStagger}
        >
          Stagger Starts
        </button>
      </div>

      <h3>Batch Transform</h3>
      <div className="ms-multi-batch-list">
        <div className="ms-multi-batch-row">
          <div className="ms-multi-batch-head">
            <label htmlFor={`${prefix}opacity`}>
              <span>Opacity</span>
            </label>
          </div>
          <div className="ms-multi-batch-controls">
            <input
              aria-label="Opacity slider"
              type="range"
              min={0}
              max={1}
              step={0.05}
              disabled={!canBatchTransform}
              value={opacity}
              onChange={(e) => setOpacity(e.currentTarget.valueAsNumber)}
            />
            <input
              id={`${prefix}opacity`}
              type="number"
              min={0}
              max={1}
              step={0.05}
              disabled={!canBatchTransform}
              value={opacity}
              onChange={(e) => {
                const next = e.currentTarget.valueAsNumber;
                if (Number.isFinite(next)) setOpacity(Math.min(1, Math.max(0, next)));
              }}
            />
            <button
              type="button"
              className="ms-multi-btn"
              aria-label="Apply opacity"
              disabled={!canBatchTransform}
              onClick={handleBatchOpacity}
            >
              Apply
            </button>
          </div>
        </div>

        <div className="ms-multi-batch-row">
          <div className="ms-multi-batch-head">
            <label htmlFor={`${prefix}scale`}>
              <span>Scale</span>
            </label>
          </div>
          <div className="ms-multi-batch-controls">
            <input
              aria-label="Scale slider"
              type="range"
              min={0.1}
              max={3}
              step={0.05}
              disabled={!canBatchTransform}
              value={Math.min(3, Math.max(0.1, scale))}
              onChange={(e) => setScale(e.currentTarget.valueAsNumber)}
            />
            <input
              id={`${prefix}scale`}
              type="number"
              min={0}
              max={10}
              step={0.05}
              disabled={!canBatchTransform}
              value={scale}
              onChange={(e) => {
                const next = e.currentTarget.valueAsNumber;
                if (Number.isFinite(next)) setScale(Math.max(0, next));
              }}
            />
            <button
              type="button"
              className="ms-multi-btn"
              aria-label="Apply scale"
              disabled={!canBatchTransform}
              onClick={handleBatchScale}
            >
              Apply
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
