import { existsSync, readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

// Locked acceptance tests run only for entries listed in tests/acceptance/enabled.json: a milestone directory
// ("m3") or one test file ("m2/commands.test.ts"). A lane appends its entry in the PR that makes those tests pass.
const enabled: string[] = JSON.parse(
  readFileSync(new URL('./tests/acceptance/enabled.json', import.meta.url), 'utf8'),
).milestones;
// A misspelled entry would silently match no tests: fail fast instead.
for (const e of enabled) {
  if (!existsSync(new URL(`./tests/acceptance/${e}`, import.meta.url))) {
    throw new Error(`tests/acceptance/enabled.json: "${e}" does not exist`);
  }
}

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'unit',
          include: ['packages/*/src/**/*.test.{ts,tsx}', 'apps/server/src/**/*.test.ts'],
          environment: 'node',
          testTimeout: 15_000,
        },
      },
      {
        test: {
          name: 'web',
          include: ['apps/web/src/**/*.test.{ts,tsx}'],
          environment: 'jsdom',
        },
      },
      {
        test: {
          name: 'acceptance',
          include: enabled.map((e) =>
            /\.test\.tsx?$/.test(e) ? `tests/acceptance/${e}` : `tests/acceptance/${e}/**/*.test.{ts,tsx}`,
          ),
          environment: 'node',
        },
      },
    ],
    passWithNoTests: true,
  },
});
