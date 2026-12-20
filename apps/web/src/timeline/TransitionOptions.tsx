import { type Transition, type TransitionOptions, TransitionOptionsSchema } from '@motion-studio/core';
import { useEditor } from '../state/store';
import { send } from './actions';

/** The transition as stored now, so quick consecutive edits build on each other. */
const latest = (edge: Transition) => useEditor.getState().project?.transitions[edge.id] ?? edge;

type Options = NonNullable<Transition['options']>;
const shape = TransitionOptionsSchema.shape;

/** The transition with one option changed (or cleared with undefined). Drops `options` when it ends up empty. */
export function withOption<K extends keyof Options>(edge: Transition, key: K, value: Options[K] | undefined) {
  const options: Options = { ...edge.options };
  if (value === undefined) delete options[key];
  else options[key] = value;
  const { options: _old, ...rest } = edge;
  return Object.keys(options).length ? { ...rest, options } : rest;
}

const LABELS = {
  direction: {
    left: 'Left (right to left)',
    right: 'Right (left to right)',
    up: 'Up (bottom to top)',
    down: 'Down (top to bottom)',
  },
  edge: {
    none: 'None',
    soft: 'Soft feather',
    glow: 'Glowing rim',
    halftone: 'Halftone dots',
    wavy: 'Wavy line',
  },
  easing: { linear: 'Linear', easeIn: 'Ease in', easeOut: 'Ease out', easeInOut: 'Ease in and out' },
} as const;

const EDGE_KINDS: Transition['kind'][] = ['wipe', 'wave', 'iris'];
const DIRECTION_KINDS: Transition['kind'][] = ['wipe', 'wave', 'slide', 'push', 'whipPan', 'gridWipe'];
const COLOR_KINDS: Transition['kind'][] = ['filmBurn', 'gridWipe', 'halftoneSpiral'];
const CENTER_KINDS: Transition['kind'][] = ['iris', 'filmBurn', 'halftoneSpiral'];
const DENSITY_KINDS: Transition['kind'][] = ['gridWipe', 'halftoneSpiral'];
const EASING_KINDS: Transition['kind'][] = [
  'wipe',
  'wave',
  'slide',
  'push',
  'iris',
  'whipPan',
  'filmBurn',
  'gridWipe',
  'zoomBlur',
  'halftoneSpiral',
];

function defaultColors(kind: Transition['kind']): [string, string] {
  if (kind === 'filmBurn') return ['#ff9e3d', '#fff1b8'];
  if (kind === 'halftoneSpiral') return ['#38bdf8', '#f472b6'];
  return ['#ffffff', '#ffffff'];
}

function defaultEasing(kind: Transition['kind']): NonNullable<TransitionOptions['easing']> {
  if (kind === 'whipPan' || kind === 'filmBurn' || kind === 'gridWipe' || kind === 'halftoneSpiral') {
    return 'easeInOut';
  }
  return 'linear';
}

/** Display value of a colour for `<input type="color">` (it only takes #rrggbb). */
export function colorValue(hex: string | undefined, fallback: string) {
  const h = hex ?? fallback;
  if (/^#[0-9a-f]{6}$/i.test(h)) return h.toLowerCase();
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(h);
  if (short) return `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`.toLowerCase();
  return /^#[0-9a-f]{8}$/i.test(h) ? h.slice(0, 7).toLowerCase() : fallback;
}

function Choice<K extends 'direction' | 'edge' | 'easing'>({
  edge,
  name,
  label,
  locked,
  fallback,
}: {
  edge: Transition;
  name: K;
  label: string;
  locked: boolean;
  fallback: string;
}) {
  const options = shape[name].unwrap().options as readonly string[];
  return (
    <label>
      {label}
      <select
        aria-label={label}
        disabled={locked}
        value={edge.options?.[name] ?? fallback}
        onChange={(e) =>
          send(
            [
              {
                op: 'transition.set',
                transition: withOption(latest(edge), name, e.target.value as Options[K]),
              },
            ],
            `Set transition ${label.toLowerCase()}`,
          )
        }
      >
        {options.map((option) => (
          <option key={option} value={option}>
            {(LABELS[name] as Record<string, string>)[option]}
          </option>
        ))}
      </select>
    </label>
  );
}

function NumberField({
  edge,
  name,
  label,
  unit,
  hint,
  locked,
  step = 1,
}: {
  edge: Transition;
  name: 'edgeWidth' | 'waves' | 'amplitude' | 'centerX' | 'centerY';
  label: string;
  unit: string;
  hint: string;
  locked: boolean;
  step?: number;
}) {
  const current = edge.options?.[name];
  const { minValue, maxValue } = shape[name].unwrap();
  return (
    <label title={hint}>
      {label} <small>{unit}</small>
      <input
        key={String(current)}
        type="number"
        aria-label={label}
        step={step}
        min={minValue ?? undefined}
        max={maxValue ?? undefined}
        placeholder="auto"
        disabled={locked}
        defaultValue={current}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape') {
            e.currentTarget.value = current === undefined ? '' : String(current);
            e.currentTarget.blur();
          }
        }}
        onBlur={(e) => {
          const raw = e.currentTarget.value.trim();
          const value = raw === '' ? undefined : Number(raw);
          if (value !== undefined && !shape[name].safeParse(value).success) {
            e.currentTarget.value = current === undefined ? '' : String(current);
          } else if (value !== current) {
            send(
              [{ op: 'transition.set', transition: withOption(latest(edge), name, value) }],
              `Set transition ${label.toLowerCase()}`,
            );
          }
        }}
      />
    </label>
  );
}

function ColorField({
  edge,
  name,
  label,
  locked,
  fallback,
}: {
  edge: Transition;
  name: 'edgeColor' | 'edgeColor2';
  label: string;
  locked: boolean;
  fallback: string;
}) {
  const current = edge.options?.[name];
  const commit = (raw: string) => {
    const value = raw.trim() === '' ? undefined : raw.trim();
    if (value !== undefined && !shape[name].safeParse(value).success) return false;
    if (value !== current) {
      send(
        [{ op: 'transition.set', transition: withOption(latest(edge), name, value) }],
        `Set transition ${label.toLowerCase()}`,
      );
    }
    return true;
  };
  return (
    <label>
      {label}
      <span className="tl-color">
        <input
          key={`c${current}`}
          type="color"
          aria-label={`${label} picker`}
          disabled={locked}
          defaultValue={colorValue(current, fallback)}
          onBlur={(e) => commit(e.currentTarget.value)}
        />
        <input
          key={`t${current}`}
          type="text"
          aria-label={label}
          placeholder={fallback}
          maxLength={9}
          disabled={locked}
          defaultValue={current}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
          }}
          onBlur={(e) => {
            if (!commit(e.currentTarget.value)) e.currentTarget.value = current ?? '';
          }}
        />
      </span>
    </label>
  );
}

/** Inspector for the selected transition. Every edit is one `transition.set` command, so it undoes in one step. */
export function TransitionPanel({
  edge,
  locked,
  onClose,
}: {
  edge: Transition;
  locked: boolean;
  onClose: () => void;
}) {
  const kind = edge.kind;
  const style = edge.options?.edge ?? 'none';
  const hasEdge = EDGE_KINDS.includes(kind);
  const band = (hasEdge && (style === 'glow' || style === 'halftone')) || COLOR_KINDS.includes(kind);
  const wavy = kind === 'wave' || (hasEdge && style === 'wavy');
  const hasDensity = DENSITY_KINDS.includes(kind);
  const hasCenter = CENTER_KINDS.includes(kind);
  const hasOptions =
    DIRECTION_KINDS.includes(kind) ||
    hasEdge ||
    band ||
    hasDensity ||
    hasCenter ||
    EASING_KINDS.includes(kind);
  const [fallbackColor, fallbackColor2] = defaultColors(kind);
  const common = { edge, locked };
  return (
    <section className="tl-transition" aria-label="Transition options">
      <header>
        <strong>
          {kind} · {edge.frames}f
        </strong>
        <button type="button" aria-label="Close transition options" onClick={onClose}>
          ×
        </button>
      </header>
      {DIRECTION_KINDS.includes(kind) && (
        <Choice {...common} name="direction" label="Direction" fallback={defaultDirection(kind)} />
      )}
      {hasEdge && <Choice {...common} name="edge" label="Edge" fallback="none" />}
      {band && (
        <>
          <ColorField {...common} name="edgeColor" label="Edge colour" fallback={fallbackColor} />
          {kind !== 'gridWipe' && (
            <ColorField {...common} name="edgeColor2" label="Edge colour 2" fallback={fallbackColor2} />
          )}
        </>
      )}
      {hasEdge && style !== 'none' && (
        <NumberField
          {...common}
          name="edgeWidth"
          label="Edge width"
          unit="px, 0 to 400"
          hint="Width of the soft, glow or dot band in pixels"
        />
      )}
      {(wavy || hasDensity) && (
        <NumberField
          {...common}
          name="waves"
          label={kind === 'gridWipe' ? 'Grid density' : kind === 'halftoneSpiral' ? 'Spiral arms' : 'Waves'}
          unit={
            kind === 'gridWipe'
              ? 'tiles, 2 to 12'
              : kind === 'halftoneSpiral'
                ? 'arms, 1 to 6'
                : 'crests, 0 to 12'
          }
          step={wavy ? 0.5 : 1}
          hint={
            kind === 'gridWipe'
              ? 'Number of tiles along the longer side of the frame'
              : kind === 'halftoneSpiral'
                ? 'Number of spiral arms sweeping outward'
                : 'How many wave crests span the edge'
          }
        />
      )}
      {wavy && (
        <NumberField
          {...common}
          name="amplitude"
          label="Amplitude"
          unit="px"
          hint="How far the wave swings from the straight edge, in pixels"
        />
      )}
      {hasCenter && (
        <>
          <NumberField
            {...common}
            name="centerX"
            label="Centre X"
            unit="0 left to 1 right"
            step={0.05}
            hint="Horizontal centre of the effect"
          />
          <NumberField
            {...common}
            name="centerY"
            label="Centre Y"
            unit="0 top to 1 bottom"
            step={0.05}
            hint="Vertical centre of the effect"
          />
        </>
      )}
      {EASING_KINDS.includes(kind) && (
        <Choice {...common} name="easing" label="Easing" fallback={defaultEasing(kind)} />
      )}
      {!hasOptions && (
        <p>
          This transition kind has no extra options. Use wipe, wave, slide, push, iris, whipPan, filmBurn,
          gridWipe, zoomBlur or halftoneSpiral.
        </p>
      )}
      {edge.options && (
        <button
          type="button"
          disabled={locked}
          onClick={() => {
            const { options: _options, ...rest } = edge;
            send([{ op: 'transition.set', transition: rest }], 'Reset transition options');
          }}
        >
          Reset options
        </button>
      )}
    </section>
  );
}

function defaultDirection(kind: Transition['kind']): NonNullable<TransitionOptions['direction']> {
  if (kind === 'wave') return 'up';
  return kind === 'slide' || kind === 'push' || kind === 'whipPan' ? 'left' : 'right';
}
