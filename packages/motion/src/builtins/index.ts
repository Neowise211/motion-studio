import { BUILTIN_CATALOG, type BuiltinId } from '@motion-studio/core';
import type { BuiltinDefinition } from '../index';
import { Counter, EndCard, LowerThird, Quote, Title } from './templates';

export const BUILTINS: Record<BuiltinId, BuiltinDefinition> = {
  title: { ...BUILTIN_CATALOG.title, component: Title },
  lowerThird: { ...BUILTIN_CATALOG.lowerThird, component: LowerThird },
  counter: { ...BUILTIN_CATALOG.counter, component: Counter },
  quote: { ...BUILTIN_CATALOG.quote, component: Quote },
  endCard: { ...BUILTIN_CATALOG.endCard, component: EndCard },
};
