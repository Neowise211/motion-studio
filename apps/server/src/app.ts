// Fastify app factory. Tests call `createApp({ dataDir })` and use `app.inject`. `main.ts` listens on 127.0.0.1.
// Owner: lane C (persistence and HTTP). Route contracts: packages/core/src/api.ts.
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import Fastify, { type FastifyInstance, LogController } from 'fastify';
import { registerAssets } from './assets/routes';
import { invalid, registerErrors } from './http/errors';
import { events } from './http/events';
import { registerProjects } from './projects/routes';
import { ProjectStore, type Publish } from './projects/store';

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

/**
 * Route modules receive opts, store.get(id) for an isolated ProjectState snapshot
 * (throws HTTP 404 if missing), store.edit(batch, origin) for prepared, serialized
 * writes returning Promise<Result<Receipt>>, and publish(id, event) for project SSE.
 * The store publishes revisions automatically after durable writes.
 */
export type AppContext = { opts: AppOptions; store: ProjectStore; publish: Publish };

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
  const ctx: AppContext = { opts, store: new ProjectStore(root, stream.publish), publish: stream.publish };
  app.get('/api/health', async () => ({ ok: true, name: 'motion-studio' }));
  registerProjects(app, ctx.store);
  stream.register(ctx.store);
  registerAssets(app, ctx.store);
  // Lane H: registerAgents(app, ctx), registerMcp(app, ctx), registerProposals(app, ctx)
  // Lane E: registerRender(app, ctx)
  return app;
}
