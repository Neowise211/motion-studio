// Registry of the five built-in templates. Owner: lane F (M3). Each component is a pure function of its props
// (frame, duration, fps, width, height, props) and must use exactly the fields in BUILTIN_CATALOG (core).
import type { BuiltinId } from '@motion-studio/core';
import type { BuiltinDefinition } from '../index';

/** Filled by lane F in M3. Until then it is empty and the M3 acceptance tests are not enabled. */
export const BUILTINS = {} as Record<BuiltinId, BuiltinDefinition>;
