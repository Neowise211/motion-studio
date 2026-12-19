import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig } from '@playwright/test';

// The server creates the home on startup. Never reuse a developer's running editor.
const home = join(tmpdir(), `motion-evidence-${randomUUID()}`);
const apiPort = process.env.MOTION_EVIDENCE_API_PORT ?? '14317';
const port = process.env.MOTION_EVIDENCE_WEB_PORT ?? '15173';
const baseURL = `http://127.0.0.1:${port}`;
// Expose the mock agent only in the disposable Playwright environment.
const env = { MOTION_STUDIO_PORT: apiPort, MOTION_STUDIO_DEV: '1' };
export default defineConfig({
  testDir: './e2e',
  workers: 1,
  metadata: { home },
  globalTeardown: './e2e/cleanup.ts',
  use: { baseURL },
  webServer: [
    {
      command: 'pnpm --filter @motion-studio/server start',
      env: { ...env, MOTION_STUDIO_HOME: home },
      url: `http://127.0.0.1:${apiPort}/api/health`,
    },
    { command: `pnpm exec vite --port ${port}`, env, url: baseURL },
  ],
});
