// Fastify app factory. Tests call `createApp({ dataDir })` and use `app.inject`. `main.ts` listens on 127.0.0.1.
// Owner: lane C (persistence and HTTP). Route contracts: packages/core/src/api.ts.
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import Fastify, { type FastifyInstance, LogController } from 'fastify';
import { registerAgents } from './agents';
import { registerAssets } from './assets/routes';
import { registerAudioGen } from './audio-gen';
import type { ServerContext } from './context';
import { invalid, registerErrors } from './http/errors';
import { events } from './http/events';
import { registerImageGen } from './image-gen';
import { registerMcp } from './mcp';
import { prepareBatch } from './prepare';
import { registerProjects } from './projects/routes';
import { DiskStore } from './projects/store';
import { registerVerticalRecipes } from './projects/verticalRecipesRoute';
import { registerProposals } from './proposals';
import { registerRender } from './render';

export type AppOptions = {
  /** Root for projects and config. Default: MOTION_STUDIO_HOME or ~/.motion-studio. Tests pass a temp dir. */
  dataDir: string;
  /** Hosts accepted in the Host header (DNS-rebinding guard). Default: 127.0.0.1 and localhost on any port. */
  allowedHosts?: string[];
  logger?: boolean;
  /**
   * Operator bearer token for external MCP clients at /mcp. Default: read or create `<dataDir>/token` (mode 600).
   * Agent runs get their own short-lived, project-scoped tokens. Tokens are never valid outside /mcp.
   */
  mcpToken?: string;
  /** Agent settings. Defaults come from env: MOTION_CODEX_BIN, MOTION_CLAUDE_BIN, MOTION_OPENAI_BASE_URL,
   * MOTION_OPENAI_API_KEY, MOTION_OPENAI_MODEL, then `<dataDir>/config.json`. */
  agents?: {
    codexBin?: string;
    claudeBin?: string;
    openai?: { baseURL: string; apiKey?: string; model: string };
  };
};

export async function createApp(opts: AppOptions): Promise<FastifyInstance> {
  const app = Fastify({
    logger: opts.logger ?? false,
    logController: new LogController({ disableRequestLogging: true }),
    bodyLimit: 512 * 1024,
  });
  app.decorate('dataDir', opts.dataDir);
  registerErrors(app);
  const hosts = new Set((opts.allowedHosts ?? ['127.0.0.1', 'localhost']).map((host) => host.toLowerCase()));
  app.addHook('onRequest', async (request) => {
    const host = /^([a-z0-9.-]+)(?::(\d{1,5}))?$/i.exec(request.headers.host ?? '');
    if (!host || !hosts.has(host[1]?.toLowerCase() ?? '') || Number(host[2]) > 65535)
      throw invalid('Forbidden host.', 403);
    const { origin, authorization } = request.headers;
    if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method) && origin !== undefined) {
      const match = /^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::(\d{1,5}))?$/i.exec(origin);
      if (!match || Number(match[1]) > 65535) throw invalid('Forbidden origin.', 403);
    }
    if (authorization !== undefined && request.routeOptions.url !== '/mcp')
      throw invalid('Credentials are only accepted at /mcp.', 403);
  });
  const root = join(opts.dataDir, 'projects');
  await mkdir(root, { recursive: true, mode: 0o700 });
  const stream = events(app);
  // Modules read snapshots with store.get (null for missing projects), prepare
  // commands with ctx.prepare, and call store.commit. Revisions publish after
  // persistence. Other project events go through ctx.publish(id, event).
  const store = new DiskStore(root, stream.publish);
  const ctx: ServerContext = {
    options: opts,
    dataDir: opts.dataDir,
    store,
    publish: stream.publish,
    prepare: prepareBatch,
    baseUrl() {
      const address = app.server.address();
      if (!address || typeof address === 'string') throw new Error('Server is not listening on TCP.');
      return `http://127.0.0.1:${address.port}`;
    },
  };
  app.get('/api/health', async () => ({ ok: true, name: 'motion-studio' }));
  registerProjects(app, store);
  registerVerticalRecipes(app, store);
  stream.register(store);
  registerAssets(app, store);
  // Lane H
  await registerProposals(app, ctx);
  await registerMcp(app, ctx);
  await registerAgents(app, ctx);
  await registerAudioGen(app, ctx);
  await registerImageGen(app, ctx);
  // Lane E
  await registerRender(app, ctx);
  return app;
}
