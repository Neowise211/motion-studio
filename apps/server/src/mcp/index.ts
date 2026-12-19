import { randomBytes } from 'node:crypto';
import { chmod, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import {
  TOOL_DESCRIPTIONS,
  TOOL_NAMES,
  ToolInputSchemas,
  type ToolInputs,
  type ToolPort,
} from '@motion-studio/agents';
import type { RouteModule, ServerContext } from '../context';
import { toolPort } from '../proposals';

function secret() {
  return randomBytes(32).toString('base64url');
}
async function operatorToken(ctx: ServerContext) {
  if (ctx.options.mcpToken) return ctx.options.mcpToken;
  const path = join(ctx.dataDir, 'token');
  try {
    await writeFile(path, secret(), { flag: 'wx', mode: 0o600 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
  }
  await chmod(path, 0o600);
  const token = (await readFile(path, 'utf8')).trim();
  if (!token) throw new Error('Empty MCP token file.');
  return token;
}

const sessions = new WeakMap<ServerContext, Map<string, ToolPort>>();
export function grant(ctx: ServerContext, tools: ToolPort, signal: AbortSignal) {
  const token = secret();
  const runs = sessions.get(ctx);
  if (!runs) throw new Error('MCP unavailable.');
  runs.set(token, tools);
  signal.addEventListener('abort', () => runs.delete(token), { once: true });
  return { url: `${ctx.baseUrl()}/mcp`, token, tokenEnvVar: 'MOTION_STUDIO_MCP_TOKEN' };
}

export const registerMcp: RouteModule = async (app, ctx) => {
  const operator = await operatorToken(ctx);
  const runs = new Map<string, ToolPort>();
  sessions.set(ctx, runs);
  const external = toolPort(ctx);
  app.post('/mcp', async (req, reply) => {
    const token = /^Bearer ([^\s]+)$/i.exec(req.headers.authorization ?? '')?.[1];
    const tools = token === operator ? external : runs.get(token ?? '');
    if (!tools)
      return reply
        .code(401)
        .send({ error: { code: 'INVALID_INPUT', message: 'MCP bearer token required.' } });
    const server = new McpServer({ name: 'motion_studio', version: '1.0.0' });
    for (const name of TOOL_NAMES) {
      if (name === 'frame_preview') continue;
      server.registerTool(
        name,
        { description: TOOL_DESCRIPTIONS[name], inputSchema: ToolInputSchemas[name] },
        async (input: unknown, extra: { signal: AbortSignal }) => {
          try {
            const result = await tools.call(name, input as ToolInputs[typeof name], extra.signal);
            return {
              content: [{ type: 'text' as const, text: JSON.stringify(result) }],
              structuredContent: result,
            };
          } catch {
            return {
              isError: true,
              content: [{ type: 'text' as const, text: 'Project or resource unavailable for this token.' }],
            };
          }
        },
      );
    }
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    await server.connect(transport);
    reply.hijack();
    reply.raw.once('close', () => void server.close());
    await transport.handleRequest(req.raw, reply.raw, req.body);
  });
};
