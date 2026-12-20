import { mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { ConfigError, readConfig, setConfigValue, updateConfig } from './config';

let dir = '';
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'config-test-'));
});
afterEach(() => rm(dir, { recursive: true, force: true }));
const text = () => readFile(join(dir, 'config.json'), 'utf8');

it('creates the file with mode 600 and keeps unknown keys', async () => {
  await writeFile(join(dir, 'config.json'), JSON.stringify({ future: { nested: [1] }, a: 'x' }), {
    mode: 0o600,
  });
  await setConfigValue(dir, 'b', 'y');
  expect(JSON.parse(await text())).toEqual({ future: { nested: [1] }, a: 'x', b: 'y' });
  expect((await stat(join(dir, 'config.json'))).mode & 0o777).toBe(0o600);
  await setConfigValue(dir, 'a', undefined);
  expect(JSON.parse(await text())).toEqual({ future: { nested: [1] }, b: 'y' });
});

it('serializes concurrent writers so no update is lost and leaves no temp files', async () => {
  await Promise.all(
    Array.from({ length: 25 }, (_, i) =>
      updateConfig(dir, (config) => {
        config[`k${i}`] = String(i);
      }),
    ),
  );
  const saved = JSON.parse(await text());
  expect(Object.keys(saved)).toHaveLength(25);
  expect((await readdir(dir)).filter((n) => n !== 'config.json')).toEqual([]);
});

it('refuses malformed or non-object files and leaves them untouched', async () => {
  for (const content of ['{"a":', '[1,2]', 'null', '']) {
    await writeFile(join(dir, 'config.json'), content, { mode: 0o600 });
    await expect(setConfigValue(dir, 'b', 'y')).rejects.toBeInstanceOf(ConfigError);
    expect(await text()).toBe(content);
  }
});

it('a failed update does not block the next one', async () => {
  await expect(
    updateConfig(dir, () => {
      throw new Error('boom');
    }),
  ).rejects.toThrow('boom');
  await setConfigValue(dir, 'ok', '1');
  expect(JSON.parse(await text())).toEqual({ ok: '1' });
});

it('readConfig ignores a file readable by others', async () => {
  await writeFile(join(dir, 'config.json'), '{"a":"x"}', { mode: 0o644 });
  if (process.platform !== 'win32') expect(await readConfig(dir)).toEqual({});
});
