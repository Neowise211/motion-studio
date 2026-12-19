import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

it('ships the current guest bundle', () => {
  const script = fileURLToPath(new URL('../build-prelude.mjs', import.meta.url));
  expect(execFileSync(process.execPath, [script, '--check'], { encoding: 'utf8', windowsHide: true })).toBe(
    readFileSync(new URL('./prelude.generated.ts', import.meta.url), 'utf8'),
  );
});
