// Field descriptors: the editable props of a motion component, as data. Built-ins and generated components use the
// same descriptors. The inspector renders from them; `schemaFor` builds the Zod schema from trusted constructors.
// Owner: lane F (templates and inspector).
import { z } from 'zod';

export const SafeNameSchema = z
  .string()
  .regex(/^[a-zA-Z][a-zA-Z0-9_]{0,31}$/)
  .refine(
    (n) => !['constructor', 'prototype', '__proto__', 'toString', 'valueOf'].includes(n),
    'reserved name',
  );

const HexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/);
/** Value of an `image` field: '' or an asset id. */
export const ImageRefSchema = z
  .string()
  .regex(/^(?:|[a-z]{2,5}_[A-Za-z0-9-]{1,64})$/, 'use an asset id or empty');

/** One sentence for agents and the inspector tooltip: what the field does, its unit, and when to change it. */
const Description = z.string().max(240).optional();

export const FieldSchema = z.discriminatedUnion('type', [
  z
    .strictObject({
      type: z.literal('text'),
      label: z.string().max(64).optional(),
      description: Description,
      default: z.string().max(512),
      maxLength: z.number().int().min(1).max(512).default(200),
      multiline: z.boolean().default(false),
    })
    .refine((f) => f.default.length <= f.maxLength, 'default must not exceed maxLength'),
  z.strictObject({
    type: z.literal('color'),
    label: z.string().max(64).optional(),
    description: Description,
    default: HexColor,
  }),
  z
    .strictObject({
      type: z.literal('number'),
      label: z.string().max(64).optional(),
      description: Description,
      min: z.number().finite(),
      max: z.number().finite(),
      step: z.number().positive().optional(),
      default: z.number().finite(),
    })
    .refine((f) => f.min <= f.default && f.default <= f.max, 'default must be within [min, max]'),
  z.strictObject({
    type: z.literal('boolean'),
    label: z.string().max(64).optional(),
    description: Description,
    default: z.boolean(),
  }),
  /** An image asset of the project, by id (`ast_...`), or '' for none. Validation checks that it resolves. */
  z.strictObject({
    type: z.literal('image'),
    label: z.string().max(64).optional(),
    description: Description,
    default: z.literal(''),
  }),
  z
    .strictObject({
      type: z.literal('enum'),
      label: z.string().max(64).optional(),
      description: Description,
      values: z.array(z.string().min(1).max(64)).min(1).max(16),
      default: z.string(),
    })
    .refine((f) => f.values.includes(f.default), 'default must be one of values'),
]);
export type Field = z.infer<typeof FieldSchema>;

export const FieldsSchema = z
  .record(SafeNameSchema, FieldSchema)
  .refine((f) => Object.keys(f).length <= 32, 'at most 32 fields');
export const TemplateFieldsSchema = z
  .record(SafeNameSchema, FieldSchema)
  .refine((f) => Object.keys(f).length <= 64, 'at most 64 fields');
export type Fields = z.infer<typeof FieldsSchema>;

export const PropValueSchema = z.union([z.string().max(512), z.number().finite(), z.boolean()]);
export const PropsSchema = z.record(SafeNameSchema, PropValueSchema);
export type Props = z.infer<typeof PropsSchema>;

/** A strict Zod object for the given fields (every key required, no extra keys). */
export function schemaFor(fields: Fields): z.ZodType<Props> {
  const shape: Record<string, z.ZodType> = {};
  for (const [name, f] of Object.entries(fields)) {
    switch (f.type) {
      case 'text':
        shape[name] = z.string().max(f.maxLength);
        break;
      case 'color':
        shape[name] = HexColor;
        break;
      case 'number':
        shape[name] = z.number().finite().min(f.min).max(f.max);
        break;
      case 'boolean':
        shape[name] = z.boolean();
        break;
      case 'enum':
        shape[name] = z.enum(f.values as [string, ...string[]]);
        break;
      case 'image':
        shape[name] = ImageRefSchema;
        break;
    }
  }
  return z.strictObject(shape) as unknown as z.ZodType<Props>;
}

/**
 * Defaults for every field, overlaid with `props`. Unknown keys are KEPT, so the strict `schemaFor(fields)` parse
 * that must follow rejects them (INVALID_PROPS) instead of silently dropping input. Does not validate.
 */
export function materializeProps(fields: Fields, props: Props = {}): Props {
  const out: Props = {};
  for (const [name, f] of Object.entries(fields)) out[name] = f.default;
  for (const [name, v] of Object.entries(props)) out[name] = v;
  return out;
}
