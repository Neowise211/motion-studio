// Inspector form generated from field descriptors. Owner: lane F (M3). Contract (locked by
// tests/acceptance/m3/inspector.test.tsx): one control per field, labelled with `field.label ?? name`;
// text -> input (textarea when multiline), color -> input[type=color], number -> input[type=number],
// boolean -> checkbox, enum -> select. Every change calls `onChange({ [name]: value })` with a typed value.

import type { Fields, Props } from '@motion-studio/core';
import { useId, useState } from 'react';

export type FieldsFormProps = {
  fields: Fields;
  values: Props;
  onChange: (patch: Props) => void;
};

// Preserve partial input such as "-" until a finite, in-range value is available.
export function NumericInput({
  id,
  disabled,
  value,
  min,
  max,
  step,
  onChange,
}: {
  id?: string;
  disabled?: boolean;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  onChange: (value: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      id={id}
      disabled={disabled}
      type="number"
      min={min}
      max={max}
      step={step ?? 'any'}
      value={draft ?? value}
      onChange={({ currentTarget: input }) => {
        setDraft(input.value);
        if (
          Number.isFinite(input.valueAsNumber) &&
          !input.validity.rangeOverflow &&
          !input.validity.rangeUnderflow
        )
          onChange(input.valueAsNumber);
      }}
      onBlur={() => setDraft(null)}
    />
  );
}

export function FieldsForm({ fields, values, onChange }: FieldsFormProps) {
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
            case 'number':
              return (
                <NumericInput
                  id={id}
                  min={field.min}
                  max={field.max}
                  step={field.step}
                  value={Number(value)}
                  onChange={change}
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
          }
        }
        return (
          <label htmlFor={id} key={name}>
            <span>{field.label ?? name}</span>
            {control()}
          </label>
        );
      })}
    </div>
  );
}
