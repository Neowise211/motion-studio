import { readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

// Locked acceptance tests run only for milestones listed in tests/acceptance/enabled.json.
// A lane appends its milestone there in the PR that makes those tests pass.
const enabled: string[] = JSON.parse(
  readFileSync(new URL('./tests/acceptance/enabled.json', import.meta.url), 'utf8'),
).milestones;

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'unit',
          include: ['packages/*/src/**/*.test.{ts,tsx}', 'apps/server/src/**/*.test.ts'],
          environment: 'node',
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
          include: enabled.map((m) => `tests/acceptance/${m}/**/*.test.{ts,tsx}`),
          environment: 'node',
        },
      },
    ],
    passWithNoTests: true,
  },
});
