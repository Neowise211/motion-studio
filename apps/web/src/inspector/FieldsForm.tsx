// Inspector form generated from field descriptors. Owner: lane F (M3). Contract (locked by
// tests/acceptance/m3/inspector.test.tsx): one control per field, labelled with `field.label ?? name`;
// text -> input (textarea when multiline), color -> input[type=color], number -> input[type=number],
// boolean -> checkbox, enum -> select, image -> select of the project's image assets ('' for none).
// Every change calls `onChange({ [name]: value })` with a typed value.

import type { Fields, Props } from '@motion-studio/core';
import { cloneElement, type ReactNode, useId, useState } from 'react';
import { humanizeName } from './humanize';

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

export function FieldsForm({ fields, values, onChange, images = [], keying }: FieldsFormProps) {
  const prefix = useId();
  return (
    <div className="motion-fields">
      {Object.entries(fields).map(([name, field]) => {
        const id = prefix + name;
        const value = values[name] ?? field.default;
        const change = (next: string | number | boolean) => onChange({ [name]: next });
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
            case 'number': {
              const keyed = keying?.(name);
              return (
                <NumericInput
                  id={id}
                  min={field.min}
                  max={field.max}
                  step={field.step}
                  keyframe={keyed?.frame}
                  disabled={keyed?.disabled}
                  value={keyed ? keyed.value : Number(value)}
                  onChange={keyed ? keyed.onChange : change}
                />
              );
            }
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
        const controls = field.type === 'number' ? keying?.(name)?.controls : undefined;
        const label = (
          <label htmlFor={id}>
            <span>{field.label ?? humanizeName(name)}</span>
            {cloneElement(control(), { 'aria-describedby': helpId })}
          </label>
        );
        return (
          <div className="motion-field" key={name}>
            {controls ? (
              <div className="motion-keyed-field">
                {label}
                {controls}
              </div>
            ) : (
              label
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
