import {
  type AspectCropBox,
  buildStillFilename,
  type CropAspect,
  computeAspectCropBox,
  type Project,
} from '@motion-studio/core';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { framePreview } from '../api/client';
import { playhead } from '../state/store';
import './stillExporter.css';

type CropChoice = 'full' | Extract<CropAspect, '1:1' | '4:5' | '9:16'>;
type ScaleChoice = 1 | 0.5;

const CROP_OPTIONS: { value: CropChoice; label: string }[] = [
  { value: 'full', label: 'Full Frame' },
  { value: '1:1', label: '1:1 Square' },
  { value: '4:5', label: '4:5 Portrait' },
  { value: '9:16', label: '9:16 Cover' },
];

const SCALE_OPTIONS: { value: ScaleChoice; label: string }[] = [
  { value: 1, label: '100% Full Res' },
  { value: 0.5, label: '50% Preview' },
];

function cropPath(width: number, height: number, box: AspectCropBox) {
  return `M0 0H${width}V${height}H0Z M${box.x} ${box.y}H${box.x + box.width}V${box.y + box.height}H${box.x}Z`;
}

function CropMaskSvg({
  width,
  height,
  box,
  className,
  label,
}: {
  width: number;
  height: number;
  box: AspectCropBox;
  className: string;
  label?: string;
}) {
  const thirdW = box.width / 3;
  const thirdH = box.height / 3;
  const stroke = Math.max(2, Math.round(Math.min(width, height) / 360));
  const guideStroke = Math.max(1, stroke / 2);

  return (
    <svg
      className={className}
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="xMidYMid meet"
      aria-label={label}
      aria-hidden={label ? undefined : true}
      role={label ? 'img' : undefined}
    >
      <path d={cropPath(width, height, box)} fillRule="evenodd" className="ms-still-mask" />
      <line
        x1={box.x + thirdW}
        y1={box.y}
        x2={box.x + thirdW}
        y2={box.y + box.height}
        strokeWidth={guideStroke}
        className="ms-still-guide"
      />
      <line
        x1={box.x + thirdW * 2}
        y1={box.y}
        x2={box.x + thirdW * 2}
        y2={box.y + box.height}
        strokeWidth={guideStroke}
        className="ms-still-guide"
      />
      <line
        x1={box.x}
        y1={box.y + thirdH}
        x2={box.x + box.width}
        y2={box.y + thirdH}
        strokeWidth={guideStroke}
        className="ms-still-guide"
      />
      <line
        x1={box.x}
        y1={box.y + thirdH * 2}
        x2={box.x + box.width}
        y2={box.y + thirdH * 2}
        strokeWidth={guideStroke}
        className="ms-still-guide"
      />
      <rect
        x={box.x}
        y={box.y}
        width={box.width}
        height={box.height}
        strokeWidth={stroke}
        className="ms-still-frame-box"
      />
    </svg>
  );
}

export function StillExporter({
  project,
  proposalId,
  width,
  height,
  fps,
}: {
  project: Project;
  proposalId: string | null;
  width: number;
  height: number;
  fps: number;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const dialogId = useId();
  const [open, setOpen] = useState(false);
  const [crop, setCrop] = useState<CropChoice>('full');
  const [scale, setScale] = useState<ScaleChoice>(1);
  const [frame, setFrame] = useState(0);
  const [stageEl, setStageEl] = useState<Element | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  const cropBox = useMemo(
    () => (crop === 'full' ? null : computeAspectCropBox(width, height, crop)),
    [crop, width, height],
  );

  const filename = useMemo(() => buildStillFilename(project.name, frame, fps), [project.name, frame, fps]);

  useEffect(() => {
    setStageEl(rootRef.current?.closest('.ms-preview')?.querySelector('.ms-preview-stage') ?? null);
  }, []);

  useEffect(() => {
    if (!open) return;
    setFrame(Math.max(0, Math.round(playhead.frame)));
    setError(null);
    setSaved(null);
    const unsubscribe = playhead.subscribe((next) => setFrame(Math.max(0, Math.round(next))));
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    const onPointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onPointerDown);
    return () => {
      unsubscribe();
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onPointerDown);
    };
  }, [open]);

  async function handleDownload() {
    if (busy) return;
    const targetFrame = Math.max(0, Math.round(playhead.frame));
    setFrame(targetFrame);
    setBusy(true);
    setError(null);
    setSaved(null);
    try {
      const outputName = buildStillFilename(project.name, targetFrame, fps);
      const blob = await framePreview(project.id, {
        frame: targetFrame,
        scale,
        ...(proposalId ? { proposalId } : {}),
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = outputName;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setSaved(outputName);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Failed to export still.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ms-still" ref={rootRef}>
      <button
        type="button"
        className="ms-still-trigger"
        aria-label="Still"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? dialogId : undefined}
        data-crop-active={crop !== 'full' ? 'true' : undefined}
        title="Still / Thumbnail Export"
        onClick={() => setOpen((current) => !current)}
      >
        <svg
          aria-hidden="true"
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M4 8h3l1.5-2.5h7L17 8h3a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2Z" />
          <circle cx="12" cy="14" r="3.2" />
        </svg>
      </button>

      {stageEl &&
        cropBox &&
        createPortal(
          <div className="ms-still-stage-overlay" data-testid="still-stage-overlay">
            <CropMaskSvg
              width={width}
              height={height}
              box={cropBox}
              className="ms-still-stage-svg"
              label={`${crop} crop guide overlay`}
            />
            <span className="ms-still-stage-badge">{crop}</span>
          </div>,
          stageEl,
        )}

      {open && (
        <div id={dialogId} className="ms-still-popover" role="dialog" aria-label="Still / Thumbnail Export">
          <div className="ms-still-header">
            <strong>Still / Thumbnail</strong>
            <span className="ms-still-meta">f{frame}</span>
          </div>

          {proposalId && <p className="ms-still-note">Capturing active proposal preview</p>}

          <div className="ms-still-preview-box">
            {cropBox ? (
              <CropMaskSvg
                width={width}
                height={height}
                box={cropBox}
                className="ms-still-mini-svg"
                label={`${crop} crop preview`}
              />
            ) : (
              <svg
                className="ms-still-mini-svg"
                viewBox={`0 0 ${width} ${height}`}
                preserveAspectRatio="xMidYMid meet"
                role="img"
                aria-label="Full frame preview"
              >
                <rect x="0" y="0" width={width} height={height} className="ms-still-full-bg" />
                <rect
                  x="1"
                  y="1"
                  width={Math.max(1, width - 2)}
                  height={Math.max(1, height - 2)}
                  strokeWidth={Math.max(2, Math.round(Math.min(width, height) / 180))}
                  className="ms-still-frame-box"
                />
              </svg>
            )}
            <span className="ms-still-dims">
              {cropBox
                ? `Guide: ${cropBox.width}×${cropBox.height} (${cropBox.widthPct}% × ${cropBox.heightPct}%)`
                : `Full frame: ${width}×${height}`}
            </span>
          </div>

          <fieldset className="ms-still-group">
            <legend>Crop guide</legend>
            <div className="ms-still-options">
              {CROP_OPTIONS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={crop === option.value}
                  onClick={() => setCrop(option.value)}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset className="ms-still-group">
            <legend>Export scale</legend>
            <div className="ms-still-options ms-still-options-2">
              {SCALE_OPTIONS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={scale === option.value}
                  onClick={() => setScale(option.value)}
                >
                  <span>{option.label}</span>
                  <small>
                    {Math.round(width * option.value)}×{Math.round(height * option.value)}
                  </small>
                </button>
              ))}
            </div>
          </fieldset>

          <p className="ms-still-filename" title={filename}>
            {filename}
          </p>

          <button
            type="button"
            className="ms-still-download"
            disabled={busy}
            onClick={() => void handleDownload()}
          >
            {busy ? 'Exporting…' : 'Download PNG Still'}
          </button>

          {error && (
            <p className="ms-still-error" role="alert">
              {error}
            </p>
          )}
          {saved && !error && <output className="ms-still-saved">Saved {saved}</output>}
        </div>
      )}
    </div>
  );
}
