import { randomBytes, timingSafeEqual } from 'node:crypto';
import { chmod, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import {
  ALL_TOOL_DESCRIPTIONS,
  AllToolInputSchemas,
  disabledOptInToolMessage,
  type FinishToolPort,
  isOptInToolName,
  type OptInToolInputs,
  type OptInToolName,
  TOOL_NAMES,
  ToolError,
  type ToolInputs,
  type ToolPort,
  toolJsonSchema,
} from '@motion-studio/agents';
import type { RouteModule, ServerContext } from '../context';
import { ImageGenError } from '../image-gen/generate';
import { toolPort } from '../proposals';
import { PreviewError } from '../proposals/preview';
import { type AgentFinishSettings, readAgentFinishSettings } from '../settings/config';

function enabledOptInTools(settings: AgentFinishSettings): OptInToolName[] {
  const names: OptInToolName[] = [];
  if (settings.autoApplyProposals) names.push('proposal_apply');
  if (settings.allowAssetImport) names.push('asset_import');
  if (settings.allowAgentExport) names.push('project_export', 'export_status');
  return names;
}

function disabledToolReply(body: unknown, enabled: ReadonlySet<string>) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return undefined;
  const msg = body as { jsonrpc?: unknown; id?: unknown; method?: unknown; params?: { name?: unknown } };
  if (msg.method !== 'tools/call' || typeof msg.params?.name !== 'string') return undefined;
  const name = msg.params.name;
  if (!isOptInToolName(name) || enabled.has(name)) return undefined;
  return {
    jsonrpc: '2.0',
    id: msg.id ?? null,
    result: {
      isError: true,
      content: [{ type: 'text' as const, text: disabledOptInToolMessage(name) }],
    },
  };
}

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
  const operator = Buffer.from(await operatorToken(ctx));
  const runs = new Map<string, ToolPort>();
  sessions.set(ctx, runs);
  const external = toolPort(app, ctx);
  const authorize = (header?: string) => {
    const token = /^Bearer (\S+)$/i.exec(header ?? '')?.[1];
    if (!token) return;
    const supplied = Buffer.from(token);
    if (supplied.length === operator.length && timingSafeEqual(supplied, operator)) return external;
    return runs.get(token);
  };
  app.post(
    '/mcp',
    {
      onRequest: async (req, reply) => {
        if (!authorize(req.headers.authorization))
          return reply
            .code(401)
            .send({ error: { code: 'INVALID_INPUT', message: 'MCP bearer token required.' } });
      },
    },
    async (req, reply) => {
      const tools = authorize(req.headers.authorization);
      if (!tools)
        return reply
          .code(401)
          .send({ error: { code: 'INVALID_INPUT', message: 'MCP bearer token required.' } });
      const finishSettings = await readAgentFinishSettings(ctx.dataDir);
      const optInNames = enabledOptInTools(finishSettings);
      const enabledSet = new Set<string>(optInNames);
      const blocked = disabledToolReply(req.body, enabledSet);
      if (blocked) return reply.type('application/json').send(blocked);
      const exposedNames = [...TOOL_NAMES, ...optInNames];

      const server = new McpServer({ name: 'motion_studio', version: '1.0.0' });
      const formatError = (error: unknown) => ({
        isError: true,
        content: [
          {
            type: 'text' as const,
            text:
              error instanceof PreviewError || error instanceof ImageGenError || error instanceof ToolError
                ? error.message
                : 'Project or resource unavailable for this token.',
          },
        ],
      });
      for (const name of TOOL_NAMES) {
        server.registerTool(
          name,
          { description: ALL_TOOL_DESCRIPTIONS[name], inputSchema: AllToolInputSchemas[name] },
          async (input: unknown, extra: { signal: AbortSignal }) => {
            try {
              const result = await tools.call(name, input as ToolInputs[typeof name], extra.signal);
              if ('pngBase64' in result) {
                const { pngBase64, frame, revision, note } = result;
                return {
                  structuredContent: result,
                  content: [
                    {
                      type: 'text' as const,
                      text: JSON.stringify({ frame, revision, ...(note ? { note } : {}) }),
                    },
                    { type: 'image' as const, mimeType: 'image/png', data: pngBase64 },
                  ],
                };
              }
              if ('imageBase64' in result) {
                const { imageBase64, mimeType, ...meta } = result;
                return {
                  content: [
                    { type: 'text' as const, text: JSON.stringify(meta) },
                    { type: 'image' as const, mimeType, data: imageBase64 },
                  ],
                };
              }
              return {
                content: [{ type: 'text' as const, text: JSON.stringify(result) }],
                structuredContent: result,
              };
            } catch (error) {
              return formatError(error);
            }
          },
        );
      }
      for (const name of optInNames) {
        server.registerTool(
          name,
          { description: ALL_TOOL_DESCRIPTIONS[name], inputSchema: AllToolInputSchemas[name] },
          async (input: unknown, extra: { signal: AbortSignal }) => {
            try {
              const optInPort = tools as Partial<FinishToolPort>;
              if (typeof optInPort.callOptIn !== 'function')
                throw new ToolError(disabledOptInToolMessage(name));
              const result = await optInPort.callOptIn(
                name,
                input as OptInToolInputs[typeof name],
                extra.signal,
              );
              return {
                content: [{ type: 'text' as const, text: JSON.stringify(result) }],
                structuredContent: result,
              };
            } catch (error) {
              return formatError(error);
            }
          },
        );
      }
      // The SDK defaults to draft 7. Codex 0.179 drops edit_propose entirely
      // when it encounters the array-valued "items" of a bezier tuple. Publish
      // the same schemas using prefixItems, retaining the SDK's Zod validators.
      server.server.setRequestHandler(ListToolsRequestSchema, () => ({
        tools: exposedNames.map((name) => ({
          name,
          description: ALL_TOOL_DESCRIPTIONS[name],
          inputSchema: toolJsonSchema(name),
        })),
      }));
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
      });
      await server.connect(transport);
      reply.hijack();
      reply.raw.once('close', () => void server.close());
      await transport.handleRequest(req.raw, reply.raw, req.body);
    },
  );
};
