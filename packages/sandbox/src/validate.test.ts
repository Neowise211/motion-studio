import { expect, it } from 'vitest';
import { validateSceneTree } from './validate';

const div = (style: Record<string, string | number>) => ({ type: 'div', props: { style }, children: [] });

it('keeps numeric spacing valid after the multi-value grammar (regression from #40)', () => {
  for (const key of ['padding', 'margin', 'inset'])
    for (const value of [6, 0, '6px', '4px 14px', '1px 2px 3px 4px'])
      expect(validateSceneTree(div({ position: 'absolute', [key]: value })).ok, `${key}: ${value}`).toBe(
        true,
      );
  for (const value of ['1px 2px 3px 4px 5px', 'calc(1px)', 'url(x)', Number.NaN, 1e9])
    expect(validateSceneTree(div({ padding: value })).ok, `padding: ${value}`).toBe(false);
});
