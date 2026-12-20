import { randomBytes, timingSafeEqual } from 'node:crypto';
import { chmod, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import {
  CommandSchema,
  TOOL_DESCRIPTIONS,
  TOOL_NAMES,
  ToolError,
  ToolInputSchemas,
  type ToolInputs,
  type ToolPort,
} from '@motion-studio/agents';
import { ProposalCommandSchema } from '@motion-studio/core';
import { z } from 'zod';
import type { RouteModule, ServerContext } from '../context';
import { ImageGenError } from '../image-gen/generate';
import { toolPort } from '../proposals';
import { PreviewError } from '../proposals/preview';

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
      const server = new McpServer({ name: 'motion_studio', version: '1.0.0' });
      for (const name of TOOL_NAMES) {
        server.registerTool(
          name,
          { description: TOOL_DESCRIPTIONS[name], inputSchema: ToolInputSchemas[name] },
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
              return {
                isError: true,
                content: [
                  {
                    type: 'text' as const,
                    text:
                      error instanceof PreviewError ||
                      error instanceof ImageGenError ||
                      error instanceof ToolError
                        ? error.message
                        : 'Project or resource unavailable for this token.',
                  },
                ],
              };
            }
          },
        );
      }
      // The SDK defaults to draft 7. Codex 0.179 drops edit_propose entirely
      // when it encounters the array-valued "items" of a bezier tuple. Publish
      // the same schemas using prefixItems, retaining the SDK's Zod validators.
      server.server.setRequestHandler(ListToolsRequestSchema, () => ({
        tools: TOOL_NAMES.map((name) => ({
          name,
          description: TOOL_DESCRIPTIONS[name],
          inputSchema: z.toJSONSchema(ToolInputSchemas[name], {
            target: 'draft-2020-12',
            io: 'input',
            // Codex also flattens nested command branches to {}. A oneOf of
            // empty schemas cannot match. Since every op is a distinct literal,
            // anyOf describes exactly the same set of accepted commands.
            override: ({ zodSchema, jsonSchema }) => {
              if ((zodSchema === CommandSchema || zodSchema === ProposalCommandSchema) && jsonSchema.oneOf) {
                jsonSchema.anyOf = jsonSchema.oneOf;
                delete jsonSchema.oneOf;
              }
            },
          }) as { type: 'object' },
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
