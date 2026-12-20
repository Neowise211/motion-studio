import { describe, expect, it } from 'vitest';
import { prepareBatch } from './prepare';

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
