// Entry point: `pnpm dev` (watch) or `pnpm --filter @motion-studio/server start`. Binds to loopback only.
import { homedir } from 'node:os';
import { join } from 'node:path';
import { API_PORT } from '@motion-studio/core';
import { createApp } from './app';

const dataDir = process.env.MOTION_STUDIO_HOME ?? join(homedir(), '.motion-studio');
const port = Number(process.env.MOTION_STUDIO_PORT ?? API_PORT);

const app = await createApp({ dataDir, logger: true });
await app.listen({ host: '127.0.0.1', port });
