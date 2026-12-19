// Structured edit errors. Every rejected batch, proposal or tool call returns one of these, never a bare string.
import { z } from 'zod';

export const EditErrorCodeSchema = z.enum([
  /** The batch or proposal was made against an older revision. */
  'STALE_REVISION',
  /** Input failed schema validation (path says where). */
  'INVALID_INPUT',
  /** A referenced id (clip, track, asset, component, transition) does not exist. */
  'NOT_FOUND',
  /** An id that must be new already exists. */
  'DUPLICATE_ID',
  /** The clip kind is not accepted by the target track kind. */
  'TRACK_MISMATCH',
  /** The target track is locked. */
  'TRACK_LOCKED',
  /** Two clips overlap on a track where no transition declares it. */
  'OVERLAP',
  /** A frame, window or source range is out of bounds. */
  'OUT_OF_RANGE',
  /** Props do not match the component's fields. */
  'INVALID_PROPS',
  /** Generated TSX failed to compile or failed the sandbox policy (diagnostics in details). */
  'COMPILE_ERROR',
  /** The request id was reused with a different payload. */
  'REQUEST_ID_REUSED',
  /** Nothing to undo or redo. */
  'NOTHING_TO_UNDO',
  'NOTHING_TO_REDO',
  /** A proposal is not pending (already applied, rejected, superseded or stale). */
  'PROPOSAL_NOT_PENDING',
  'INTERNAL',
]);
export type EditErrorCode = z.infer<typeof EditErrorCodeSchema>;

export const EditErrorSchema = z.object({
  code: EditErrorCodeSchema,
  /** One human sentence that says what to do next. Agents read this. */
  message: z.string(),
  /** Index of the failing command in the batch, when there is one. */
  commandIndex: z.number().int().min(0).optional(),
  /** Field path inside the failing command, e.g. ["clip", "start"]. */
  path: z.array(z.union([z.string(), z.number()])).optional(),
  /** STALE_REVISION: the revision the caller expected and the actual one. */
  expected: z.number().int().optional(),
  actual: z.number().int().optional(),
  /** COMPILE_ERROR: line/column diagnostics. */
  diagnostics: z
    .array(
      z.object({
        message: z.string(),
        line: z.number().int().optional(),
        column: z.number().int().optional(),
      }),
    )
    .optional(),
});
export type EditError = z.infer<typeof EditErrorSchema>;

export type Result<T, E = EditError> = { ok: true; value: T } | { ok: false; error: E };
export const ok = <T>(value: T): Result<T, never> => ({ ok: true, value });
export const err = (error: EditError): Result<never> => ({ ok: false, error });

export function staleRevision(expected: number, actual: number): EditError {
  return {
    code: 'STALE_REVISION',
    message: `This edit was made against revision ${expected}, but the project is at revision ${actual}. Re-read the timeline and propose again.`,
    expected,
    actual,
  };
}
