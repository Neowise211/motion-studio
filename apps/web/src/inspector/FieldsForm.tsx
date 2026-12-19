// Inspector form generated from field descriptors. Owner: lane F (M3). Contract (locked by
// tests/acceptance/m3/inspector.test.tsx): one control per field, labelled with `field.label ?? name`;
// text -> input (textarea when multiline), color -> input[type=color], number -> input[type=number],
// boolean -> checkbox, enum -> select. Every change calls `onChange({ [name]: value })` with a typed value.
import type { Fields, Props } from '@motion-studio/core';

export type FieldsFormProps = {
  fields: Fields;
  values: Props;
  onChange: (patch: Props) => void;
};

export function FieldsForm(_props: FieldsFormProps) {
  return null;
}
