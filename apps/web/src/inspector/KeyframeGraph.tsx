import {
  CHANNEL_DEFAULTS,
  type Channel,
  type Clip,
  clipContains,
  type Easing,
  type Key,
  type KeyChannel,
  keysValueAt,
  propChannelField,
  sourceFrameAt,
} from '@motion-studio/core';
import {
  type PointerEvent as ReactPointerEvent,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { playhead, useEditor } from '../state/store';
import { CurveEditor } from './CurveEditor';
import { sampleKeySegmentBounds, sampleKeySegmentPath } from './easingPresets';
import { humanizeName } from './humanize';
import './keyframeGraph.css';

const QUICK_CHANNELS: readonly Channel[] = ['x', 'y', 'scale', 'rotate', 'opacity'];

const GRAPH_W = 264;
const GRAPH_H = 136;
const MARGIN_L = 36;
const MARGIN_R = 12;
const MARGIN_T = 14;
const MARGIN_B = 22;
const PLOT_W = GRAPH_W - MARGIN_L - MARGIN_R;
const PLOT_H = GRAPH_H - MARGIN_T - MARGIN_B;

const subscribePlayhead = (notify: () => void) => playhead.subscribe(notify);
const snapshotPlayhead = () => playhead.frame;

function channelLabel(channel: KeyChannel): string {
  const prop = propChannelField(channel);
  if (prop !== undefined) return humanizeName(prop);
  switch (channel) {
    case 'x':
      return 'X';
    case 'y':
      return 'Y';
    case 'scale':
      return 'Scale';
    case 'rotate':
      return 'Rotate';
    case 'rotateX':
      return 'Rotate X';
    case 'rotateY':
      return 'Rotate Y';
    case 'opacity':
      return 'Opacity';
    case 'volume':
      return 'Volume';
    default:
      return channel;
  }
}

function defaultSpanForChannel(channel: KeyChannel): number {
  if (channel === 'opacity' || channel === 'volume' || channel === 'scale') return 0.5;
  if (channel === 'rotate' || channel === 'rotateX' || channel === 'rotateY') return 45;
  if (propChannelField(channel) !== undefined) return 1;
  return 100;
}

function fallbackValueForChannel(clip: Clip, channel: KeyChannel): number {
  const prop = propChannelField(channel);
  if (prop !== undefined) {
    if (clip.kind === 'motion') {
      const v = clip.props[prop];
      if (typeof v === 'number' && Number.isFinite(v)) return v;
    }
    return 0;
  }
  const ch = channel as Channel;
  return clip.values[ch] ?? CHANNEL_DEFAULTS[ch];
}

function roundForChannel(channel: KeyChannel, value: number, span: number): number {
  let result = value;
  if (channel === 'opacity' || channel === 'volume') {
    result = Math.min(1, Math.max(0, Math.round(value * 100) / 100));
  } else if (channel === 'scale' || span <= 4) {
    result = Math.round(value * 100) / 100;
  } else if (span <= 25) {
    result = Math.round(value * 10) / 10;
  } else {
    result = Math.round(value);
  }
  return Object.is(result, -0) ? 0 : result;
}

function formatTick(v: number): string {
  const abs = Math.abs(v);
  if (abs >= 100) return String(Math.round(v));
  if (abs >= 10) return String(Math.round(v * 10) / 10);
  if (abs === 0) return '0';
  return String(Math.round(v * 100) / 100);
}

function computeGraphBounds(
  channel: KeyChannel,
  keys: readonly Key[],
  fallback: number,
  rangeStart: number,
  rangeEnd: number,
): { min: number; max: number } {
  let min = keys.length > 0 ? Number.POSITIVE_INFINITY : fallback;
  let max = keys.length > 0 ? Number.NEGATIVE_INFINITY : fallback;

  for (const k of keys) {
    if (k.at >= rangeStart && k.at <= rangeEnd) {
      if (k.value < min) min = k.value;
      if (k.value > max) max = k.value;
    }
  }
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i] as Key;
    const b = keys[i + 1] as Key;
    if (b.at < rangeStart || a.at > rangeEnd) continue;
    const seg = sampleKeySegmentBounds(a, b, 40);
    if (seg.min < min) min = seg.min;
    if (seg.max > max) max = seg.max;
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) {
    min = keysValueAt(keys, fallback, rangeStart);
    max = keysValueAt(keys, fallback, rangeEnd);
  }
  if (Math.abs(max - min) < 1e-6) {
    const pad = defaultSpanForChannel(channel);
    min -= pad;
    max += pad;
  } else {
    const pad = (max - min) * 0.14;
    min -= pad;
    max += pad;
  }
  return { min, max };
}

function KeyValueInput({
  id,
  value,
  disabled,
  onCommit,
}: {
  id: string;
  value: number;
  disabled: boolean;
  onCommit: (next: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const display = draft ?? String(Number(value.toFixed(4)));
  const commit = (raw: string) => {
    setDraft(null);
    if (raw.trim() === '') return;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed === value) return;
    onCommit(parsed);
  };
  return (
    <input
      id={id}
      type="number"
      step="any"
      aria-label="Selected keyframe value"
      disabled={disabled}
      value={display}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={(e) => commit(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          commit(e.currentTarget.value);
          e.currentTarget.blur();
        } else if (e.key === 'Escape') {
          setDraft(null);
          e.currentTarget.blur();
        }
      }}
    />
  );
}

interface DragState {
  at: number;
  ease: Easing;
  startClientY: number;
  startValue: number;
  currentValue: number;
  min: number;
  max: number;
  moved: boolean;
}

export interface KeyframeGraphProps {
  clip: Clip;
  /** Override initial expanded state. Defaults to expanded when the clip has at least one keyframe. */
  defaultOpen?: boolean;
  /** Disable mutations (for locked tracks). */
  disabled?: boolean;
}

export function KeyframeGraph({ clip, defaultOpen, disabled = false }: KeyframeGraphProps) {
  const clipPathId = useId();
  const valueInputId = useId();
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const frame = useSyncExternalStore(subscribePlayhead, snapshotPlayhead);

  const channels = useMemo(() => {
    const ordered: KeyChannel[] = [...QUICK_CHANNELS];
    const seen = new Set<string>(ordered);
    for (const [ch, list] of Object.entries(clip.keys)) {
      if (list.length > 0 && !seen.has(ch)) {
        seen.add(ch);
        ordered.push(ch as KeyChannel);
      }
    }
    return ordered;
  }, [clip.keys]);

  const totalKeys = useMemo(
    () => Object.values(clip.keys).reduce((sum, list) => sum + list.length, 0),
    [clip.keys],
  );

  const initialChannel = useMemo<KeyChannel>(() => {
    const firstKeyed = channels.find((ch) => (clip.keys[ch]?.length ?? 0) > 0);
    return firstKeyed ?? 'x';
  }, [channels, clip.keys]);

  const [open, setOpen] = useState(() => defaultOpen ?? totalKeys > 0);
  const [channel, setChannel] = useState<KeyChannel>(initialChannel);
  const [selectedAt, setSelectedAt] = useState<number | null>(null);
  const [dragState, setDragState] = useState<DragState | null>(null);
  const [draftEase, setDraftEase] = useState<Easing | null>(null);

  const activeChannel = channels.includes(channel) ? channel : initialChannel;
  const rawKeys = clip.keys[activeChannel] ?? [];
  const fallback = fallbackValueForChannel(clip, activeChannel);
  const rangeStart = clip.in;
  const rangeEnd = clip.in + clip.length;
  const at = sourceFrameAt(clip, frame);
  const inside = clipContains(clip, frame);

  const visibleKeys = useMemo(
    () => rawKeys.filter((k) => k.at >= rangeStart && k.at < rangeEnd),
    [rawKeys, rangeStart, rangeEnd],
  );

  // Resolve active selected keyframe (if user clicked one that still exists, keep it; else none).
  const effectiveSelectedAt = useMemo(() => {
    if (selectedAt !== null && visibleKeys.some((k) => k.at === selectedAt)) return selectedAt;
    if (inside && visibleKeys.some((k) => k.at === at)) return at;
    return null;
  }, [selectedAt, visibleKeys, inside, at]);

  // Apply local drag / curve preview overlays without mutating project state (R1).
  const displayKeys = useMemo(
    () =>
      rawKeys.map((k) => {
        let next = k;
        if (dragState && k.at === dragState.at) {
          next = { ...next, value: dragState.currentValue };
        }
        if (draftEase && effectiveSelectedAt !== null && k.at === effectiveSelectedAt) {
          next = { ...next, ease: draftEase };
        }
        return next;
      }),
    [rawKeys, dragState, draftEase, effectiveSelectedAt],
  );

  const computedBounds = useMemo(
    () => computeGraphBounds(activeChannel, displayKeys, fallback, rangeStart, rangeEnd),
    [activeChannel, displayKeys, fallback, rangeStart, rangeEnd],
  );
  // Freeze Y axis while dragging a keyframe so the curve never runs away under the cursor.
  const bounds = dragState ? { min: dragState.min, max: dragState.max } : computedBounds;
  const valueSpan = Math.max(1e-6, bounds.max - bounds.min);

  const mapX = (sourceFrame: number): number =>
    MARGIN_L + ((sourceFrame - rangeStart) / Math.max(1, clip.length)) * PLOT_W;
  const mapY = (value: number): number => MARGIN_T + (1 - (value - bounds.min) / valueSpan) * PLOT_H;

  const selectedKey =
    effectiveSelectedAt !== null ? displayKeys.find((k) => k.at === effectiveSelectedAt) : undefined;
  const selectedIndex = selectedKey ? displayKeys.findIndex((k) => k.at === selectedKey.at) : -1;
  const hasNextKeyAfterSelected = selectedIndex >= 0 && selectedIndex < displayKeys.length - 1;

  const keyAtPlayhead = inside ? rawKeys.find((k) => k.at === at) : undefined;
  const prevVisibleKey = visibleKeys.findLast((k) => k.at < at);
  const nextVisibleKey = visibleKeys.find((k) => k.at > at);
  const sampledAtPlayhead = keysValueAt(displayKeys, fallback, at);

  const dispatchKeySet = (key: Key, label: string) => {
    if (disabled) return;
    void useEditor.getState().dispatch([{ op: 'key.set', id: clip.id, channel: activeChannel, key }], label);
  };

  const dispatchKeyRemove = (targetAt: number) => {
    if (disabled) return;
    void useEditor
      .getState()
      .dispatch([{ op: 'key.remove', id: clip.id, channel: activeChannel, at: targetAt }], 'Remove keyframe');
  };

  const seekSourceFrame = (targetAt: number) => {
    const timelineFrame = clip.start + (targetAt - clip.in);
    const clamped = Math.min(clip.start + clip.length - 1, Math.max(clip.start, Math.round(timelineFrame)));
    playhead.seek(clamped);
  };

  const onGraphPointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0) return;
    const sx = ((e.clientX - rect.left) / rect.width) * GRAPH_W;
    const ratio = Math.min(1, Math.max(0, (sx - MARGIN_L) / PLOT_W));
    const targetAt = rangeStart + Math.floor(ratio * clip.length);
    seekSourceFrame(targetAt);
  };

  const onKeyPointerDown = (key: Key) => (e: ReactPointerEvent<SVGGElement>) => {
    e.stopPropagation();
    setSelectedAt(key.at);
    setDraftEase(null);
    seekSourceFrame(key.at);
    if (disabled) return;
    e.preventDefault();
    const state: DragState = {
      at: key.at,
      ease: key.ease,
      startClientY: e.clientY,
      startValue: key.value,
      currentValue: key.value,
      min: bounds.min,
      max: bounds.max,
      moved: false,
    };
    dragRef.current = state;
    setDragState(state);
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {
      // Ignore synthetic pointer events without an active browser pointer.
    }
  };

  const onKeyPointerMove = (e: ReactPointerEvent<SVGGElement>) => {
    const state = dragRef.current;
    const svg = svgRef.current;
    if (!state || !svg) return;
    e.stopPropagation();
    const deltaClientY = e.clientY - state.startClientY;
    const rect = svg.getBoundingClientRect();
    if (rect.height <= 0) return;
    const moved = state.moved || Math.abs(deltaClientY) >= 2;
    const svgDeltaY = (deltaClientY / rect.height) * GRAPH_H;
    const span = state.max - state.min;
    const rawValue = state.startValue - (svgDeltaY / PLOT_H) * span;
    const nextValue = roundForChannel(activeChannel, rawValue, span);
    const updated: DragState = { ...state, currentValue: nextValue, moved };
    dragRef.current = updated;
    setDragState(updated);
  };

  const onKeyPointerUp = (e: ReactPointerEvent<SVGGElement>) => {
    const state = dragRef.current;
    if (!state) return;
    e.stopPropagation();
    try {
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
        e.currentTarget.releasePointerCapture?.(e.pointerId);
      }
    } catch {
      // Ignore synthetic pointer events without an active browser pointer.
    }
    dragRef.current = null;
    setDragState(null);
    if (state.moved && Math.abs(state.currentValue - state.startValue) > 1e-9) {
      dispatchKeySet({ at: state.at, value: state.currentValue, ease: state.ease }, 'Edit keyframe');
    }
  };

  const midFrame = Math.round(rangeStart + clip.length / 2);
  const midValue = (bounds.min + bounds.max) / 2;

  // Build curve paths
  const segments: Array<{ key: string; d: string; active: boolean }> = [];
  for (let i = 0; i < displayKeys.length - 1; i++) {
    const a = displayKeys[i] as Key;
    const b = displayKeys[i + 1] as Key;
    if (b.at < rangeStart || a.at > rangeEnd) continue;
    segments.push({
      key: `${a.at}-${b.at}`,
      d: sampleKeySegmentPath(a, b, mapX, mapY, 56),
      active: effectiveSelectedAt !== null && a.at === effectiveSelectedAt,
    });
  }
  const firstKey = displayKeys[0];
  const lastKey = displayKeys[displayKeys.length - 1];
  const playheadX = mapX(at);
  const playheadY = mapY(sampledAtPlayhead);

  return (
    <section className="ms-graph-panel" aria-label="Motion Graph">
      <button
        type="button"
        className="ms-graph-toggle"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
      >
        <span className="ms-graph-toggle-left">
          <span className="ms-graph-chevron" data-open={open} aria-hidden="true">
            ▸
          </span>
          <span>Motion Graph</span>
        </span>
        <span className="ms-graph-badge" data-active={totalKeys > 0}>
          {totalKeys === 0 ? 'No keys' : `${totalKeys} ${totalKeys === 1 ? 'key' : 'keys'}`}
        </span>
      </button>

      {open && (
        <div className="ms-graph-body">
          {/* Channel selector pills */}
          <fieldset className="ms-graph-channels" aria-label="Graph channels">
            {channels.map((ch) => {
              const count = clip.keys[ch]?.length ?? 0;
              const isSelected = ch === activeChannel;
              return (
                <button
                  key={ch}
                  type="button"
                  className="ms-graph-pill"
                  aria-pressed={isSelected}
                  aria-label={`Inspect channel ${channelLabel(ch)}`}
                  onClick={() => {
                    setChannel(ch);
                    setSelectedAt(null);
                    setDraftEase(null);
                  }}
                >
                  {count > 0 && (
                    <span className="ms-graph-pill-dot" aria-hidden="true">
                      ◆
                    </span>
                  )}
                  <span>{channelLabel(ch)}</span>
                </button>
              );
            })}
          </fieldset>

          {/* Value-over-time graph */}
          <div className="ms-graph-canvas-wrap">
            <svg
              ref={svgRef}
              viewBox={`0 0 ${GRAPH_W} ${GRAPH_H}`}
              className="ms-graph-svg"
              role="img"
              aria-label={`${channelLabel(activeChannel)} keyframe graph`}
              onPointerDown={onGraphPointerDown}
            >
              <defs>
                <clipPath id={clipPathId}>
                  <rect x={MARGIN_L} y={MARGIN_T - 4} width={PLOT_W} height={PLOT_H + 8} />
                </clipPath>
              </defs>

              {/* Horizontal grid lines and value labels */}
              {[
                { id: 'max', val: bounds.max },
                { id: 'mid', val: midValue },
                { id: 'min', val: bounds.min },
              ].map(({ id, val }) => {
                const y = mapY(val);
                return (
                  <g key={id}>
                    <line
                      x1={MARGIN_L}
                      y1={y}
                      x2={MARGIN_L + PLOT_W}
                      y2={y}
                      className={id === 'mid' ? 'ms-graph-grid-axis' : 'ms-graph-grid'}
                    />
                    <text x={MARGIN_L - 4} y={y + 3} textAnchor="end" className="ms-graph-tick">
                      {formatTick(val)}
                    </text>
                  </g>
                );
              })}

              {/* Frame axis labels */}
              <text x={MARGIN_L} y={GRAPH_H - 6} textAnchor="start" className="ms-graph-tick">
                {rangeStart}f
              </text>
              <text x={MARGIN_L + PLOT_W / 2} y={GRAPH_H - 6} textAnchor="middle" className="ms-graph-tick">
                {midFrame}f
              </text>
              <text x={MARGIN_L + PLOT_W} y={GRAPH_H - 6} textAnchor="end" className="ms-graph-tick">
                {rangeEnd}f
              </text>

              {/* Clipped curve plot */}
              <g clipPath={`url(#${clipPathId})`}>
                {displayKeys.length === 0 && (
                  <line
                    x1={MARGIN_L}
                    y1={mapY(fallback)}
                    x2={MARGIN_L + PLOT_W}
                    y2={mapY(fallback)}
                    className="ms-graph-curve-static"
                  />
                )}

                {firstKey && firstKey.at > rangeStart && (
                  <line
                    x1={MARGIN_L}
                    y1={mapY(firstKey.value)}
                    x2={mapX(firstKey.at)}
                    y2={mapY(firstKey.value)}
                    className="ms-graph-curve-ext"
                  />
                )}

                {lastKey && lastKey.at < rangeEnd && (
                  <line
                    x1={mapX(lastKey.at)}
                    y1={mapY(lastKey.value)}
                    x2={MARGIN_L + PLOT_W}
                    y2={mapY(lastKey.value)}
                    className="ms-graph-curve-ext"
                  />
                )}

                {segments.map((seg) => (
                  <path
                    key={seg.key}
                    d={seg.d}
                    className={seg.active ? 'ms-graph-curve-active' : 'ms-graph-curve'}
                  />
                ))}
              </g>

              {/* Playhead vertical line */}
              {inside && (
                <>
                  <line
                    x1={playheadX}
                    y1={MARGIN_T - 4}
                    x2={playheadX}
                    y2={MARGIN_T + PLOT_H + 2}
                    className="ms-graph-playhead"
                  />
                  <circle cx={playheadX} cy={playheadY} r="3" className="ms-graph-playhead-dot" />
                </>
              )}

              {/* Keyframe diamonds */}
              {displayKeys
                .filter((k) => k.at >= rangeStart && k.at < rangeEnd)
                .map((k) => {
                  const kx = mapX(k.at);
                  const ky = mapY(k.value);
                  const isSelected = effectiveSelectedAt === k.at;
                  const isDragging = dragState?.at === k.at;
                  return (
                    // biome-ignore lint/a11y/useSemanticElements: SVG keyframe handle requires interactive <g> inside <svg>
                    <g
                      key={k.at}
                      className="ms-graph-key"
                      data-selected={isSelected}
                      data-dragging={isDragging}
                      role="button"
                      tabIndex={0}
                      aria-label={`Keyframe at ${k.at}f, value ${formatTick(k.value)}`}
                      aria-pressed={isSelected}
                      onPointerDown={onKeyPointerDown(k)}
                      onPointerMove={onKeyPointerMove}
                      onPointerUp={onKeyPointerUp}
                      onPointerCancel={onKeyPointerUp}
                      onClick={(e) => e.stopPropagation()}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedAt(k.at);
                          setDraftEase(null);
                          seekSourceFrame(k.at);
                        }
                      }}
                    >
                      <circle cx={kx} cy={ky} r="10" className="ms-graph-key-hit" />
                      <polygon
                        points={`${kx},${ky - 5.2} ${kx + 5.2},${ky} ${kx},${ky + 5.2} ${kx - 5.2},${ky}`}
                        className="ms-graph-key-diamond"
                      />
                    </g>
                  );
                })}
            </svg>

            {dragState && (
              <div className="ms-graph-drag-readout">
                {dragState.at}f · {formatTick(dragState.currentValue)}
              </div>
            )}
          </div>

          {/* Toolbar: frame indicator, prev/next, add/remove key at playhead */}
          <div className="ms-graph-toolbar">
            <span className="ms-graph-frame-label">{inside ? `Frame ${at} f` : 'Outside clip'}</span>
            <div className="ms-graph-actions">
              <button
                type="button"
                className="ms-graph-btn ms-graph-btn-icon"
                aria-label="Jump to previous graph keyframe"
                title="Previous keyframe"
                disabled={!prevVisibleKey}
                onClick={() => {
                  if (!prevVisibleKey) return;
                  setSelectedAt(prevVisibleKey.at);
                  setDraftEase(null);
                  seekSourceFrame(prevVisibleKey.at);
                }}
              >
                ‹
              </button>
              <button
                type="button"
                className="ms-graph-btn"
                disabled={!inside || disabled}
                aria-label={
                  keyAtPlayhead ? 'Remove graph keyframe at playhead' : 'Add graph keyframe at playhead'
                }
                onClick={() => {
                  if (!inside) return;
                  if (keyAtPlayhead) {
                    dispatchKeyRemove(at);
                  } else {
                    dispatchKeySet({ at, value: sampledAtPlayhead, ease: 'linear' }, 'Add keyframe');
                    setSelectedAt(at);
                    setDraftEase(null);
                  }
                }}
              >
                {keyAtPlayhead ? 'Remove key' : '+ Add key'}
              </button>
              <button
                type="button"
                className="ms-graph-btn ms-graph-btn-icon"
                aria-label="Jump to next graph keyframe"
                title="Next keyframe"
                disabled={!nextVisibleKey}
                onClick={() => {
                  if (!nextVisibleKey) return;
                  setSelectedAt(nextVisibleKey.at);
                  setDraftEase(null);
                  seekSourceFrame(nextVisibleKey.at);
                }}
              >
                ›
              </button>
            </div>
          </div>

          {/* Selected keyframe editor + interactive CurveEditor */}
          {selectedKey ? (
            <div className="ms-graph-selected">
              <div className="ms-graph-selected-head">
                <span className="ms-graph-selected-title">
                  Key @ {selectedKey.at}f ({channelLabel(activeChannel)})
                </span>
                <label htmlFor={valueInputId} className="ms-graph-selected-value">
                  <span>Value</span>
                  <KeyValueInput
                    id={valueInputId}
                    key={`${activeChannel}-${selectedKey.at}`}
                    value={selectedKey.value}
                    disabled={disabled}
                    onCommit={(nextVal) =>
                      dispatchKeySet(
                        { at: selectedKey.at, value: nextVal, ease: selectedKey.ease },
                        'Edit keyframe',
                      )
                    }
                  />
                </label>
              </div>
              {!hasNextKeyAfterSelected && (
                <p className="ms-graph-note">Outgoing curve applies when a later keyframe exists.</p>
              )}
              <CurveEditor
                value={draftEase ?? selectedKey.ease}
                disabled={disabled}
                onPreview={(ease) => setDraftEase(ease)}
                onChange={(ease) => {
                  setDraftEase(null);
                  dispatchKeySet({ at: selectedKey.at, value: selectedKey.value, ease }, 'Edit easing');
                }}
              />
            </div>
          ) : (
            <p className="ms-graph-empty-hint">
              {visibleKeys.length === 0
                ? `No keyframes on ${channelLabel(activeChannel)}. Click "+ Add key" to start animating.`
                : 'Click a keyframe diamond to shape its outgoing curve, or drag it vertically to adjust its value.'}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
