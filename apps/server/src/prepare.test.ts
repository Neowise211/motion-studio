import { setImmediate } from 'node:timers';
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

  it('skips runner initialization and warm-up for ordinary edits', async () => {
    const unexpected = () => {
      throw new Error('Unexpected sandbox call');
    };
    const runner = { ready: unexpected, beginFrame: unexpected, render: unexpected };
    const result = await prepareBatch([{ op: 'project.rename', name: 'Draft' }], { runner });
    expect(result).toEqual({ ok: true, value: {} });
  });

  it('yields to the event loop between definitions', async () => {
    let yielded = false;
    const runner = fakeRunner((_compiled, input, budget) => {
      if (input.frame === 59) setImmediate(() => (yielded = true));
      if (input.frame === 0 && budget?.deadlineMs && yielded) return timeout;
      return okTree;
    });
    const result = await prepareBatch([command(source), { ...command(source), id: 'cmp_second' }], {
      runner,
    });
    expect(result).toMatchObject({ ok: false, error: { commandIndex: 1 } });
  });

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

  it('rejects a thrown error with an empty message (real runner)', async () => {
    const result = await prepareBatch([command('export default function Test(){throw {message:""}}')]);
    expect(result).toMatchObject({ ok: false, error: { code: 'COMPILE_ERROR' } });
    if (!result.ok) expect(result.error.message.length).toBeGreaterThan(0);
  });

  it('rejects a failed sample with an empty diagnostic (fake runner)', async () => {
    const runner = fakeRunner(() => ({ ok: false, error: { message: '' } }));
    const result = await prepareBatch([command(source)], { runner });
    expect(result).toMatchObject({ ok: false, error: { message: 'Scene failed to render.' } });
  });

  it('rejects a late successful retry before sampling another frame', async () => {
    let clock = 0;
    const deadlines: number[] = [];
    const runner = fakeRunner((_compiled, _input, budget) => {
      if (!budget?.deadlineMs) return okTree;
      deadlines.push(budget.deadlineMs);
      clock += deadlines.length === 1 ? 1900 : 200;
      return deadlines.length === 1 ? timeout : okTree;
    });
    const result = await prepareBatch([command(source)], { runner, now: () => clock });
    expect(deadlines).toEqual([PREPARE_SAMPLE_MS, 100]);
    expect(result).toMatchObject({ ok: false, error: { message: expect.stringContaining('2 attempts') } });
  });

  it('caps the retry to the remaining definition budget and reports both attempts', async () => {
    let clock = 0;
    const deadlines: number[] = [];
    const runner = fakeRunner((_c, _i, budget) => {
      deadlines.push(budget?.deadlineMs ?? -1);
      clock += 1900;
      return timeout;
    });
    const result = await prepareBatch([command(source)], { runner, now: () => clock });
    expect(result.ok).toBe(false);
    expect(deadlines.slice(1)).toEqual([PREPARE_SAMPLE_MS, 100]); // first entry is the warm-up
    if (!result.ok) expect(result.error.message).toContain('2 attempts');
  });

  it('does not retry at all once the budget is gone and reports a single attempt', async () => {
    let clock = 0;
    let calls = 0;
    const runner = fakeRunner(() => {
      calls++;
      clock += 2100;
      return timeout;
    });
    const result = await prepareBatch([command(source)], { runner, now: () => clock });
    expect(result.ok).toBe(false);
    expect(calls).toBe(2); // warm-up + one attempt, no retry
    if (!result.ok) expect(result.error.message).toContain('1 attempt)');
  });

  it('rejects an over-budget success and does not run further samples', async () => {
    let clock = 0;
    let calls = 0;
    const runner = fakeRunner(() => {
      calls++;
      clock += 2100;
      return okTree;
    });
    const result = await prepareBatch([command(source)], { runner, now: () => clock });
    expect(result).toMatchObject({ ok: false, error: { message: expect.stringContaining('exceeded') } });
    expect(calls).toBe(1 + 1); // warm-up + first sample
  });
});
