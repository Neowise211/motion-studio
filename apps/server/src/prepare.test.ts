import type { SceneRunner } from '@motion-studio/sandbox';
import { describe, expect, it } from 'vitest';
import { PREPARE_DEFINITION_MS, PREPARE_SAMPLE_MS, prepareBatch } from './prepare';

const command = (source: string) => ({
  op: 'motion.define' as const,
  id: 'cmp_test',
  name: 'Test',
  source,
  fields: {},
});

describe('prepareBatch scene sampling', () => {
  it('rejects a scene that throws', async () => {
    const result = await prepareBatch([command("export default () => { throw new Error('boom'); };")]);
    expect(result).toMatchObject({
      ok: false,
      error: { code: 'COMPILE_ERROR', message: expect.stringContaining('boom') },
    });
  });
  it('rejects disallowed styles with a precise property', async () => {
    const result = await prepareBatch([
      command("export default () => <div style={{border: '8px solid #fff url(x)'}} />;"),
    ]);
    expect(result).toMatchObject({
      ok: false,
      error: { code: 'COMPILE_ERROR', message: expect.stringContaining('style.border') },
    });
  });
  it('accepts a valid scene', async () => {
    const result = await prepareBatch([
      command(
        "export default ({frame}) => <div style={{padding: '4px 14px', border: '8px solid #fff'}}>{frame}</div>;",
      ),
    ]);
    expect(result.ok).toBe(true);
  });
});

describe('prepareBatch time budget', () => {
  const okTree = { ok: true as const, value: { type: 'div' as const, props: {}, children: [] } };
  const timeout = { ok: false as const, error: { message: 'Scene timed out.' } };
  const fakeRunner = (render: SceneRunner['render']): SceneRunner => ({
    ready: async () => {},
    beginFrame() {},
    render,
  });
  const source = 'export default () => <div />;';

  it('retries a sample that times out under load and passes', async () => {
    let timeouts = 0;
    const budgets: unknown[] = [];
    const runner = fakeRunner((compiled, input, budget) => {
      budgets.push(budget);
      if (compiled.length > 0 && input.frame === 30 && timeouts < 1) {
        timeouts++;
        return timeout;
      }
      return okTree;
    });
    const result = await prepareBatch([command(source)], { runner });
    expect(result.ok).toBe(true);
    expect(timeouts).toBe(1);
    expect(budgets.at(-1)).toMatchObject({ deadlineMs: PREPARE_SAMPLE_MS, preparation: true });
    expect(PREPARE_SAMPLE_MS).toBeGreaterThanOrEqual(250);
  });

  it('rejects after the retry and reports the measured sample time', async () => {
    let clock = 0;
    const runner = fakeRunner((_c, input) => {
      if (input.frame === 0) clock += 300;
      return timeout;
    });
    const result = await prepareBatch([command(source)], {
      runner,
      now: () => clock,
    });
    expect(result).toMatchObject({
      ok: false,
      error: { code: 'COMPILE_ERROR', message: expect.stringMatching(/timed out\..*300 ms/) },
    });
  });

  it('rejects an infinite loop within the per-definition bound', async () => {
    const started = performance.now();
    const result = await prepareBatch([command('export default () => { for (;;) {} };')]);
    const elapsed = performance.now() - started;
    expect(result).toMatchObject({
      ok: false,
      error: { code: 'COMPILE_ERROR', message: expect.stringContaining('timed out') },
    });
    expect(elapsed).toBeLessThan(PREPARE_DEFINITION_MS + 1000);
  }, 10_000);
});
