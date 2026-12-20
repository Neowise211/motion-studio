// Image generation through the OpenAI-compatible endpoint (`<baseURL>/images/generations`).
// The route stores the file and registers it with one undoable `asset.register` commit. Agents use the
// `image_generate` tool instead, which only stores the file and proposes the command (see proposals).
import type { Asset } from '@motion-studio/core';
import { z } from 'zod';
import type { RouteModule } from '../context';
import { unwrap } from '../http/errors';
import { failure } from '../proposals';
import { setConfigValue } from '../settings/config';
import { containsKey, GenerateBody, generateImage, ImageGenError, listImageModels } from './generate';
import { readImageEndpoint, readImageModel } from './settings';

export { ImageGenError } from './generate';

const code = (status: number) =>
  status === 404 ? 'NOT_FOUND' : status >= 500 ? 'INTERNAL' : 'INVALID_INPUT';

export const registerImageGen: RouteModule = async (app, ctx) => {
  const status = async () => {
    const endpoint = await readImageEndpoint(ctx);
    const model = await readImageModel(ctx);
    return {
      imageModel: model && !containsKey(endpoint, model) ? model : null,
      endpointConfigured: Boolean(endpoint),
    };
  };
  app.get('/api/settings', status);
  app.put('/api/settings', async (request, reply) => {
    const parsed = z
      .strictObject({ imageModel: z.string().trim().max(200).nullable().optional() })
      .safeParse(request.body);
    if (!parsed.success) return failure(reply, 422, 'INVALID_INPUT', 'Invalid settings.');
    if (parsed.data.imageModel && containsKey(await readImageEndpoint(ctx), parsed.data.imageModel))
      return failure(reply, 422, 'INVALID_INPUT', 'Invalid image model.');
    if (parsed.data.imageModel !== undefined)
      await setConfigValue(ctx.dataDir, 'imageModel', parsed.data.imageModel || undefined);
    return status();
  });
  app.get('/api/settings/image-models', async (_request, reply) => {
    try {
      return await listImageModels(ctx);
    } catch (error) {
      if (!(error instanceof ImageGenError)) throw error;
      return failure(reply, error.status, code(error.status), error.message);
    }
  });
  app.post<{ Params: { projectId: string } }>(
    '/api/projects/:projectId/images/generate',
    async (request, reply) => {
      const parsed = GenerateBody.safeParse(request.body);
      if (!parsed.success)
        return failure(reply, 422, 'INVALID_INPUT', 'Enter a prompt and a supported size.');
      const { projectId } = request.params;
      try {
        const { asset } = await generateImage(ctx, projectId, parsed.data);
        const store = ctx.store as typeof ctx.store & {
          registerAsset: (id: string, asset: Asset) => Promise<never>;
        };
        const result = unwrap(await store.registerAsset(projectId, asset)) as {
          receipt: { revision: number };
        };
        return { asset, revision: result.receipt.revision };
      } catch (error) {
        if (!(error instanceof ImageGenError)) throw error;
        return failure(reply, error.status, code(error.status), error.message);
      }
    },
  );
};
