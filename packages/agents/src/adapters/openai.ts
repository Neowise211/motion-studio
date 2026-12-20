import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { dynamicTool, jsonSchema, stepCountIs, streamText, type ToolSet } from 'ai';
import type { AgentAdapter } from '../contract';
import { AgentFailure, classifyFailure, turnTimeoutFailure } from '../failures';
import { TOOL_DESCRIPTIONS, ToolInputSchemas, type ToolInputs, toolJsonSchema } from '../tools';
import { activeTools, promptFor } from './prompt';

/** Tool-call steps per turn. A 28-scene build needs about 40-80; the turn deadline is the real bound. */
export const MAX_STEPS = 200;

export type EndpointConfig = { baseURL: string; apiKey?: string; model: string };

export function endpoint(config?: EndpointConfig): AgentAdapter {
  return {
    id: 'openai-compatible',
    label: 'OpenAI-compatible',
    async probe() {
      if (config?.model) {
        try {
          const url = new URL(config.baseURL);
          if (
            ['http:', 'https:'].includes(url.protocol) &&
            !url.username &&
            !url.password &&
            !url.search &&
            !url.hash &&
            (!config.apiKey || !url.host.includes(config.apiKey))
          )
            return { available: true, destination: url.host };
        } catch {
          /* invalid endpoint */
        }
      }
      return { available: false, reason: 'Configure the endpoint and model.' };
    },
    async *run(turn, ctx, signal) {
      if (!config || !(await this.probe()).available)
        throw new AgentFailure('ENDPOINT_ERROR', 'configuration');
      const { model, baseURL, apiKey } = config;
      const tools: ToolSet = {};
      // Images from tools (frame previews, attachments) go out as an image part of the next request.
      const images: { data: string; mediaType: string }[] = [];
      function define<N extends (typeof activeTools)[number]>(name: N) {
        return dynamicTool({
          description: TOOL_DESCRIPTIONS[name],
          // Send the portable draft 2020-12 schema (the SDK's own conversion emits draft-07 tuples, which strict
          // endpoints reject with HTTP 400) and still validate every call with the Zod schema.
          inputSchema: jsonSchema(toolJsonSchema(name), {
            validate: (value) => {
              const parsed = ToolInputSchemas[name].safeParse(value);
              return parsed.success
                ? { success: true, value: parsed.data }
                : { success: false, error: parsed.error };
            },
          }),
          execute: async (input) => {
            // An endpoint may echo its Authorization header into tool arguments.
            if (apiKey && JSON.stringify(input)?.includes(apiKey)) throw new Error('Invalid tool input.');
            const output = await ctx.tools.call(name, input as ToolInputs[N], signal);
            // Chat Completions tool messages are text. Send pixels in the next
            // multimodal request instead of tokenizing the PNG as base64.
            if ('pngBase64' in output) {
              images.push({ data: output.pngBase64, mediaType: 'image/png' });
              return {
                frame: output.frame,
                revision: output.revision,
                ...(output.note ? { note: output.note } : {}),
              };
            }
            if ('imageBase64' in output) {
              const { imageBase64, mimeType, ...meta } = output;
              images.push({ data: imageBase64, mediaType: mimeType });
              return meta;
            }
            return output;
          },
        });
      }
      for (const name of activeTools) tools[name] = define(name);
      const timeoutSignal = turn.deadlineMs ? AbortSignal.timeout(turn.deadlineMs) : undefined;
      const result = streamText({
        model: createOpenAICompatible({
          name: 'motion',
          baseURL,
          apiKey,
          fetch: (url, init) => fetch(url, { ...init, redirect: 'error' }),
        }).chatModel(model),
        prompt: promptFor(turn),
        prepareStep: ({ messages }) => {
          if (!images.length) return {};
          const parts = images.splice(0).map(({ data, mediaType }) => ({
            type: 'file' as const,
            data,
            mediaType,
          }));
          return { messages: [...messages, { role: 'user', content: parts }] };
        },
        tools,
        // Long sessions build a whole video in one turn (dozens of tool calls); the turn deadline bounds it.
        stopWhen: stepCountIs(MAX_STEPS),
        abortSignal: timeoutSignal ? AbortSignal.any([signal, timeoutSignal]) : signal,
        maxRetries: 0,
        onError: () => {},
      });
      let pending = '';
      try {
        for await (const part of result.fullStream) {
          switch (part.type) {
            case 'text-delta': {
              pending += part.text;
              if (apiKey) pending = pending.replaceAll(apiKey, '[redacted]');
              // Hold a possible key prefix across chunk boundaries.
              let keep = Math.min(pending.length, (apiKey?.length || 1) - 1);
              while (keep > 0 && !apiKey?.startsWith(pending.slice(-keep))) keep--;
              const delta = pending.slice(0, pending.length - keep);
              pending = pending.slice(delta.length);
              if (delta) yield { kind: 'text', delta };
              break;
            }
            case 'tool-result': {
              const output = part.output;
              const ok = !(output && typeof output === 'object' && 'ok' in output && output.ok === false);
              yield { kind: 'tool', name: part.toolName, ok };
              if (
                part.toolName === 'edit_propose' &&
                ok &&
                output &&
                typeof output === 'object' &&
                'proposal' in output
              )
                yield { kind: 'proposal', id: (output.proposal as { id: string }).id };
              break;
            }
            case 'tool-error':
              yield {
                kind: 'tool',
                name: activeTools.find((name) => name === part.toolName) ?? 'Unknown tool',
                ok: false,
              };
              break;
            case 'abort':
              signal.throwIfAborted();
              if (timeoutSignal?.aborted) throw turnTimeoutFailure(turn.deadlineMs);
              throw new AgentFailure('ENDPOINT_ERROR', 'request');
            case 'error':
              signal.throwIfAborted();
              if (timeoutSignal?.aborted) throw turnTimeoutFailure(turn.deadlineMs);
              throw classifyFailure(part.error, true);
          }
        }
      } catch (error) {
        if (error instanceof AgentFailure) throw error;
        signal.throwIfAborted();
        if (timeoutSignal?.aborted) throw turnTimeoutFailure(turn.deadlineMs);
        throw error;
      }
      if (pending) yield { kind: 'text', delta: pending };
      yield { kind: 'done' };
    },
  };
}
