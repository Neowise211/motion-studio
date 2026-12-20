// Inspector form generated from field descriptors. Owner: lane F (M3). Contract (locked by
// tests/acceptance/m3/inspector.test.tsx): one control per field, labelled with `field.label ?? name`;
// text -> input (textarea when multiline), color -> input[type=color], number -> input[type=number],
// boolean -> checkbox, enum -> select, image -> select of the project's image assets ('' for none).
// Every change calls `onChange({ [name]: value })` with a typed value.

import type { Fields, Props } from '@motion-studio/core';
import { cloneElement, type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { humanizeName } from './humanize';

export const COLOR_SWATCHES = [
  { name: 'Aubergine', hex: '#2b193d' },
  { name: 'Cream', hex: '#fdf8ee' },
  { name: 'Obsidian', hex: '#111318' },
  { name: 'Crisp white', hex: '#ffffff' },
  { name: 'Electric blue', hex: '#2d6bff' },
  { name: 'Sky', hex: '#5bc0eb' },
  { name: 'Coral', hex: '#ff6b5e' },
  { name: 'Amber', hex: '#f59e0b' },
  { name: 'Emerald', hex: '#10b981' },
  { name: 'Violet', hex: '#8b5cf6' },
] as const;

function precisionFor(n: number): number {
  if (!Number.isFinite(n) || Number.isInteger(n)) return 0;
  const text = n.toString();
  const expIndex = text.indexOf('e-');
  if (expIndex !== -1) {
    const mantissa = text.slice(0, expIndex);
    const exp = Number(text.slice(expIndex + 2));
    const frac = mantissa.split('.')[1]?.length ?? 0;
    return Math.min(6, frac + exp);
  }
  return Math.min(6, text.split('.')[1]?.length ?? 0);
}

/** Pure helper computing a scrubbed numeric value from horizontal drag delta. */
export function scrubNumberValue({
  startValue,
  deltaX,
  step,
  min,
  max,
  shiftKey = false,
  altKey = false,
}: {
  startValue: number;
  deltaX: number;
  step?: number;
  min?: number;
  max?: number;
  shiftKey?: boolean;
  altKey?: boolean;
}): number {
  const baseStep = step !== undefined && step > 0 ? step : 1;
  const multiplier = shiftKey ? 10 : altKey ? 0.1 : 1;
  const effectiveStep = baseStep * multiplier;
  const decimals = Math.max(precisionFor(startValue), precisionFor(effectiveStep));
  const raw = startValue + Math.round(deltaX / 4) * effectiveStep;
  const rounded = Number(raw.toFixed(decimals));
  const low = min ?? -Infinity;
  const high = max ?? Infinity;
  return Math.min(high, Math.max(low, rounded));
}

export type FieldsFormProps = {
  fields: Fields;
  values: Props;
  onChange: (patch: Props) => void;
  /** Image assets offered by `image` fields. */
  images?: { id: string; name: string }[];
  /** Keyframing hook for number fields: return a binding to show the sampled value and key controls. */
  keying?: (name: string) => NumberKeying | undefined;
};

export type NumberKeying = {
  /** Value sampled at the playhead. */
  value: number;
  /** Source frame of the playhead when keyed (edits are deferred until blur or Enter), else undefined. */
  frame: number | undefined;
  disabled: boolean;
  onChange: (value: number) => void;
  controls: ReactNode;
};

// Preserve partial input such as "-" until a finite, in-range value is available.
export function NumericInput({
  id,
  'aria-describedby': describedBy,
  disabled,
  keyframe,
  value,
  min,
  max,
  step,
  onChange,
}: {
  id?: string;
  'aria-describedby'?: string;
  disabled?: boolean;
  /** Defer a keyed edit until blur or Enter and discard it if the source frame changes. */
  keyframe?: number;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  onChange: (value: number) => void;
}) {
  const [draft, setDraft] = useState<{ text: string; frame?: number } | null>(null);
  if (draft && draft.frame !== keyframe) setDraft(null);

  function emit(input: HTMLInputElement) {
    if (
      Number.isFinite(input.valueAsNumber) &&
      !input.validity.rangeOverflow &&
      !input.validity.rangeUnderflow
    )
      onChange(input.valueAsNumber);
  }

  function finish(input: HTMLInputElement) {
    if (keyframe !== undefined && draft && !disabled && input.valueAsNumber !== value) emit(input);
    setDraft(null);
  }
  return (
    <input
      id={id}
      aria-describedby={describedBy}
      disabled={disabled}
      type="number"
      min={min}
      max={max}
      step={step ?? 'any'}
      value={draft?.text ?? value}
      onChange={({ currentTarget: input }) => {
        setDraft({ text: input.value, frame: keyframe });
        if (keyframe === undefined) emit(input);
      }}
      onBlur={(event) => finish(event.currentTarget)}
      onKeyDown={(event) => {
        if (keyframe !== undefined && event.key === 'Enter' && !event.nativeEvent.isComposing) {
          event.preventDefault();
          finish(event.currentTarget);
        }
      }}
    />
  );
}

type ScrubDrag = {
  name: string;
  pointerId: number;
  startX: number;
  startValue: number;
  currentValue: number;
  moved: boolean;
  step?: number;
  min?: number;
  max?: number;
  onCommit: (next: number) => void;
};

export function FieldsForm({ fields, values, onChange, images = [], keying }: FieldsFormProps) {
  const prefix = useId();
  const [scrub, setScrub] = useState<{ name: string; value: number } | null>(null);
  const scrubRef = useRef<ScrubDrag | null>(null);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && scrubRef.current) {
        scrubRef.current = null;
        setScrub(null);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <div className="motion-fields">
      {Object.entries(fields).map(([name, field]) => {
        const id = prefix + name;
        const fieldLabel = field.label ?? humanizeName(name);
        const value = values[name] ?? field.default;
        const change = (next: string | number | boolean) => onChange({ [name]: next });
        const keyed = field.type === 'number' ? keying?.(name) : undefined;
        const numericValue =
          field.type === 'number'
            ? scrub?.name === name
              ? scrub.value
              : keyed
                ? keyed.value
                : Number(value)
            : 0;
        const isDisabled = field.type === 'number' && Boolean(keyed?.disabled);
        const isDirty =
          field.type === 'color'
            ? String(value).toLowerCase() !== String(field.default).toLowerCase()
            : field.type === 'number'
              ? Number(keyed ? keyed.value : value) !== Number(field.default)
              : value !== field.default;

        function control() {
          switch (field.type) {
            case 'text': {
              const attrs = {
                id,
                value: String(value),
                maxLength: field.maxLength,
                onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
                  change(e.currentTarget.value),
              };
              return field.multiline ? <textarea rows={3} {...attrs} /> : <input type="text" {...attrs} />;
            }
            case 'boolean':
              return (
                <input
                  id={id}
                  type="checkbox"
                  checked={Boolean(value)}
                  onChange={(e) => change(e.currentTarget.checked)}
                />
              );
            case 'color':
              return (
                <input
                  id={id}
                  type="color"
                  value={String(value)}
                  onChange={(e) => change(e.currentTarget.value)}
                />
              );
            case 'number':
              return (
                <NumericInput
                  id={id}
                  min={field.min}
                  max={field.max}
                  step={field.step}
                  keyframe={keyed?.frame}
                  disabled={keyed?.disabled}
                  value={numericValue}
                  onChange={keyed ? keyed.onChange : change}
                />
              );
            case 'enum':
              return (
                <select id={id} value={String(value)} onChange={(e) => change(e.currentTarget.value)}>
                  {field.values.map((option) => (
                    <option key={option}>{option}</option>
                  ))}
                </select>
              );
            case 'image':
              return (
                <select id={id} value={String(value)} onChange={(e) => change(e.currentTarget.value)}>
                  <option value="">None</option>
                  {images.map((image) => (
                    <option key={image.id} value={image.id}>
                      {image.name}
                    </option>
                  ))}
                  {value !== '' && !images.some((image) => image.id === value) && (
                    <option value={String(value)}>Missing image</option>
                  )}
                </select>
              );
          }
        }
        const helpId = field.description ? `${id}-help` : undefined;
        const controls = field.type === 'number' ? keyed?.controls : undefined;
        const canScrub = field.type === 'number' && !isDisabled;
        const commitNumber = keyed ? keyed.onChange : change;
        const labelSpan = canScrub ? (
          <span
            className="motion-scrub-label"
            title="Drag horizontally to scrub (Shift = 10×, Alt = 0.1×)"
            onPointerDown={(event) => {
              if (event.button !== 0 || field.type !== 'number') return;
              event.preventDefault();
              event.currentTarget.setPointerCapture?.(event.pointerId);
              const startValue = keyed ? keyed.value : Number(value);
              scrubRef.current = {
                name,
                pointerId: event.pointerId,
                startX: event.clientX,
                startValue,
                currentValue: startValue,
                moved: false,
                step: field.step,
                min: field.min,
                max: field.max,
                onCommit: commitNumber,
              };
            }}
            onPointerMove={(event) => {
              const d = scrubRef.current;
              if (!d || d.pointerId !== event.pointerId || d.name !== name) return;
              const deltaX = event.clientX - d.startX;
              if (!d.moved && Math.abs(deltaX) < 2) return;
              d.moved = true;
              const next = scrubNumberValue({
                startValue: d.startValue,
                deltaX,
                step: d.step,
                min: d.min,
                max: d.max,
                shiftKey: event.shiftKey,
                altKey: event.altKey,
              });
              d.currentValue = next;
              setScrub({ name, value: next });
            }}
            onPointerUp={(event) => {
              const d = scrubRef.current;
              if (!d || d.pointerId !== event.pointerId || d.name !== name) return;
              scrubRef.current = null;
              setScrub(null);
              if (d.moved && d.currentValue !== d.startValue) {
                d.onCommit(d.currentValue);
              } else if (!d.moved) {
                document.getElementById(id)?.focus();
              }
            }}
            onPointerCancel={() => {
              scrubRef.current = null;
              setScrub(null);
            }}
            onLostPointerCapture={() => {
              scrubRef.current = null;
              setScrub(null);
            }}
          >
            {fieldLabel}
          </span>
        ) : (
          <span>{fieldLabel}</span>
        );
        const label = (
          <label htmlFor={id}>
            {labelSpan}
            {cloneElement(control(), { 'aria-describedby': helpId })}
          </label>
        );
        const resetButton =
          isDirty && !isDisabled ? (
            <button
              type="button"
              className="motion-reset-btn"
              aria-label={`Reset ${fieldLabel} to default`}
              title={`Reset ${fieldLabel} to default (${String(field.default)})`}
              onClick={() => {
                if (field.type === 'number' && keyed) {
                  keyed.onChange(Number(field.default));
                } else {
                  change(field.default);
                }
              }}
            >
              ↺
            </button>
          ) : null;
        return (
          <div className="motion-field" key={name}>
            {controls || resetButton ? (
              <div className={controls ? 'motion-keyed-field' : 'motion-field-row'}>
                {label}
                {resetButton}
                {controls}
              </div>
            ) : (
              label
            )}
            {field.type === 'color' && (
              <fieldset className="motion-swatches" aria-label={`${fieldLabel} swatches`}>
                {COLOR_SWATCHES.map((swatch) => {
                  const active = String(value).toLowerCase() === swatch.hex.toLowerCase();
                  return (
                    <button
                      key={swatch.hex}
                      type="button"
                      className="motion-swatch"
                      aria-label={`${swatch.name} swatch ${swatch.hex}`}
                      aria-pressed={active}
                      title={`${swatch.name} (${swatch.hex})`}
                      style={{ backgroundColor: swatch.hex }}
                      onClick={() => change(swatch.hex)}
                    />
                  );
                })}
              </fieldset>
            )}
            {field.description && (
              <small className="motion-field-help" id={helpId}>
                {field.description}
              </small>
            )}
          </div>
        );
      })}
    </div>
  );
}
