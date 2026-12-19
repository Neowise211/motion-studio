// Fastify app factory. Tests call `createApp({ dataDir })` and use `app.inject`. `main.ts` listens on 127.0.0.1.
// Owner: lane C (persistence and HTTP). Route contracts: packages/core/src/api.ts.
import Fastify, { type FastifyInstance } from 'fastify';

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
  const app = Fastify({ logger: opts.logger ?? false, bodyLimit: 512 * 1024 });
  app.decorate('dataDir', opts.dataDir);

  app.get('/api/health', async () => ({ ok: true, name: 'motion-studio' }));

  return app;
}
