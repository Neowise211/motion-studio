import { randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, rename, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import {
  FrameSchema,
  IdSchema,
  type Project,
  projectDuration,
  type ServerEvent,
  staleRevision,
} from '@motion-studio/core';
import { z } from 'zod';
import type { RouteModule } from '../context';
import { HttpError, invalid, missing } from '../http/errors';
import { RenderEngine } from './engine';
import {
  ExportStartBodySchema,
  encodeGifFromMp4,
  GifExportError,
  listProjectExports,
  mimeForFormat,
  parseFormatFromFilename,
  resolveExistingExportFile,
  resolveExportRange,
  resolveGifOptions,
  resolveVideoRenderOptions,
  safeExportDir,
  writeExportMeta,
} from './exportPresets';
import { etaSeconds } from './tuning';

type Status = Extract<ServerEvent, { type: 'export' }>;
type Job = { projectId: string; requestId: string; revision: number; status: Status };
const terminal = new Set<Status['phase']>(['done', 'error', 'cancelled']);
type Route = { Params: { projectId: string } };
const preview = z.strictObject({
  frame: FrameSchema,
  scale: z.number().min(0.1).max(1).default(1),
  proposalId: IdSchema.optional(),
});

function failureDetails(cause: unknown) {
  if (cause instanceof Error) return { message: cause.message, stack: cause.stack };
  return { message: String(cause), stack: undefined };
}

// GeneratedClipError deliberately prefixes the sandbox's short, safe message
// with clip and frame context. Keep that diagnostic for callers while leaving
// renderer and filesystem failures as internal errors.
function sceneFailure(message: string) {
  const prefix = /^Generated clip (\S+) at frame \d+ failed\. /.exec(message);
  if (!prefix || !IdSchema.safeParse(prefix[1]).success) return undefined;
  return message.slice(prefix[0].length) || undefined;
}

export const registerRender: RouteModule = (app, ctx) => {
  const engine = new RenderEngine();
  const jobs = new Map<string, Job>();
  let active: Promise<unknown> | undefined;
  let closing = false;
  function reserve() {
    if (active || closing) throw invalid('The renderer is busy. Retry after the current job finishes.', 409);
    engine.resetSignal();
  }
  // Opaque capabilities are valid only for this render. Reuse the server's
  // range handling and stream the response without buffering imported media.
  const assets = new Map<string, string | { file: string; mime: string }>();
  app.get<{ Params: { key: string } }>('/api/render/assets/:key', async (req, reply) => {
    const url = assets.get(req.params.key);
    if (!url) throw missing('Asset not found.');
    if (typeof url !== 'string') {
      // Image of a pending proposal (`image_generate`): stored in the media store, not committed yet.
      const bytes = await readFile(url.file).catch(() => undefined);
      if (!bytes) throw missing('Asset media file not found.');
      return reply
        .type(url.mime)
        .header('X-Content-Type-Options', 'nosniff')
        .header('Cache-Control', 'private, max-age=3600')
        .send(bytes);
    }
    const response = await fetch(url, {
      headers: req.headers.range ? { range: req.headers.range } : {},
      redirect: 'error',
    });
    for (const name of [
      'Content-Length',
      'Content-Type',
      'Content-Range',
      'Accept-Ranges',
      'Content-Security-Policy',
      'X-Content-Type-Options',
    ]) {
      const value = response.headers.get(name);
      if (value) reply.header(name, value);
    }
    // The URL is a one-off capability for this render, so the renderer's Chrome may keep it for the
    // job instead of re-reading the same image for every frame.
    return reply.code(response.status).header('Cache-Control', 'private, max-age=3600').send(response.body);
  });
  function release() {
    assets.clear();
    active = undefined;
  }
  async function snapshot(id: string) {
    const state = await ctx.store.get(id);
    if (!state) throw missing('Project not found.');
    return state.project;
  }
  function urls(project: Project, committed: Project) {
    return Object.fromEntries(
      Object.keys(project.assets).map((id) => {
        const key = randomUUID();
        const pending = project.assets[id];
        if (pending && pending.kind === 'image' && !Object.hasOwn(committed.assets, id))
          assets.set(key, {
            file: join(ctx.dataDir, 'projects', project.id, 'media', pending.sha256),
            mime: pending.mime,
          });
        else assets.set(key, `${ctx.baseUrl()}/api/projects/${project.id}/assets/${id}`);
        return [id, `${ctx.baseUrl()}/api/render/assets/${key}`];
      }),
    );
  }
  app.post<Route>('/api/projects/:projectId/frame', async (req, reply) => {
    const { frame, scale, proposalId } = preview.parse(req.body);
    const { projectId } = req.params;
    const committed = await snapshot(projectId);
    let project = committed;
    if (proposalId) {
      const candidate = await app.inject({
        method: 'GET',
        headers: { host: req.headers.host },
        url: `/api/projects/${project.id}/proposals/${proposalId}/candidate`,
      });
      if (candidate.statusCode !== 200) return reply.code(candidate.statusCode).send(candidate.json());
      project = candidate.json<{ project: Project }>().project;
    }
    if (frame >= projectDuration(project))
      throw new HttpError(422, { code: 'OUT_OF_RANGE', message: 'Choose a frame inside the timeline.' });
    reserve();
    const still = engine.still(project, urls(project, committed), frame, scale).finally(release);
    active = still;
    try {
      return reply
        .type('image/png')
        .header('Cache-Control', 'no-store')
        .send(await still);
    } catch (cause) {
      const details = failureDetails(cause);
      req.log.error({ message: details.message, stack: details.stack }, 'Frame render failed');
      const message = sceneFailure(details.message);
      if (message) throw new HttpError(422, { code: 'INVALID_INPUT', message });
      throw cause;
    }
  });
  app.get<Route>('/api/projects/:projectId/exports', async (req) => {
    const project = await snapshot(req.params.projectId);
    const dir = safeExportDir(ctx.dataDir, project.id);
    return { exports: await listProjectExports(dir) };
  });
  app.get<{ Params: { projectId: string; filename: string } }>(
    '/api/projects/:projectId/exports/files/:filename',
    async (req, reply) => {
      const project = await snapshot(req.params.projectId);
      const dir = safeExportDir(ctx.dataDir, project.id);
      const filePath = await resolveExistingExportFile(dir, req.params.filename);
      if (!filePath) throw missing('Export file not found.');
      const format = parseFormatFromFilename(req.params.filename);
      if (!format) throw invalid('Invalid export filename.');
      return reply
        .type(mimeForFormat(format))
        .header('Content-Disposition', `attachment; filename="${req.params.filename}"`)
        .header('X-Content-Type-Options', 'nosniff')
        .header('Cache-Control', 'no-store')
        .send(createReadStream(filePath));
    },
  );
  app.get<{ Params: { projectId: string; jobId: string } }>(
    '/api/projects/:projectId/exports/:jobId',
    async (req) => {
      const job = jobs.get(req.params.jobId);
      if (!job || job.projectId !== req.params.projectId) throw missing('Export not found.');
      return job.status;
    },
  );
  app.post<Route>('/api/projects/:projectId/exports', async (req) => {
    const { expectedRevision, requestId, format, quality, fromFrame, toFrame } = ExportStartBodySchema.parse(
      req.body,
    );
    const project = await snapshot(req.params.projectId);
    for (const job of jobs.values()) {
      if (job.projectId !== project.id || job.requestId !== requestId) continue;
      if (job.revision !== expectedRevision)
        throw new HttpError(409, {
          code: 'REQUEST_ID_REUSED',
          message: 'Use a new request id for this revision.',
        });
      return { jobId: job.status.jobId };
    }
    if (project.revision !== expectedRevision)
      throw new HttpError(409, staleRevision(expectedRevision, project.revision));
    const frameRange = resolveExportRange({ fromFrame, toFrame }, projectDuration(project));
    reserve();
    const jobId = `job_${randomUUID()}`;
    const filename = `${jobId}.${format}`;
    const job: Job = {
      projectId: project.id,
      requestId,
      revision: project.revision,
      status: { type: 'export', jobId, phase: 'queued', progress: 0 },
    };
    if (jobs.size >= 128) jobs.delete(jobs.keys().next().value as string);
    jobs.set(jobId, job);
    function update(phase: Status['phase'], progress: number, extra: Partial<Status> = {}) {
      // done, error and cancelled are final. Remotion workers can still report progress after renderMedia
      // rejected; such a late report must not turn a failed job back into "rendering".
      if (terminal.has(job.status.phase)) return;
      job.status = { type: 'export', jobId, phase, progress, ...extra };
      ctx.publish(project.id, job.status);
    }
    update('queued', 0);
    const renderOptions = resolveVideoRenderOptions(format, quality, frameRange);
    async function run() {
      const dir = safeExportDir(ctx.dataDir, project.id);
      const outputPath = resolve(dir, filename);
      const temp = resolve(dir, `${jobId}.partial.${format}`);
      const tempVideo = format === 'gif' ? resolve(dir, `${jobId}.partial.mp4`) : temp;
      const palettePath = resolve(dir, `${jobId}.palette.png`);
      try {
        await mkdir(dir, { recursive: true, mode: 0o700 });
        update('bundling', 0);
        let renderStart: number | undefined;
        await engine.video(
          project,
          urls(project, project),
          tempVideo,
          (value, encoding) => {
            // Time the render itself. Bundling and browser launch would skew the estimate.
            renderStart ??= Date.now();
            const scaled = format === 'gif' ? value * 0.85 : value;
            const progress = Math.max(job.status.progress, Math.min(scaled, 0.999));
            const eta = etaSeconds(Date.now() - renderStart, progress);
            update(
              encoding ? 'encoding' : 'rendering',
              progress,
              eta === undefined ? {} : { etaSeconds: eta },
            );
          },
          renderOptions,
        );
        if (format === 'gif') {
          await encodeGifFromMp4(
            tempVideo,
            temp,
            palettePath,
            resolveGifOptions(quality),
            engine.abortSignal,
            (pass) => update('encoding', pass === 1 ? 0.88 : 0.94),
          );
          await rm(tempVideo, { force: true }).catch(() => {});
        }
        await rename(temp, outputPath);
        await writeExportMeta(dir, {
          filename,
          format,
          quality,
          revision: project.revision,
          createdAt: new Date().toISOString(),
          ...(frameRange ? { fromFrame: frameRange[0], toFrame: frameRange[1] } : {}),
        }).catch(() => {});
        update('done', 1, { outputPath });
      } catch (cause) {
        const details = failureDetails(cause);
        req.log.error({ message: details.message, stack: details.stack }, 'Export render failed');
        await rm(temp, { force: true }).catch(() => {});
        if (tempVideo !== temp) await rm(tempVideo, { force: true }).catch(() => {});
        await rm(palettePath, { force: true }).catch(() => {});
        const scene = sceneFailure(details.message);
        const gifError = cause instanceof GifExportError ? cause.message : undefined;
        update(closing ? 'cancelled' : 'error', job.status.progress, {
          error: scene ?? gifError ?? 'Export failed. Check the project and renderer installation.',
        });
      }
    }
    active = run().finally(release);
    return { jobId };
  });
  app.addHook('preClose', async () => {
    closing = true;
    engine.cancel();
  });
  app.addHook('onClose', async () => {
    await active?.catch(() => {});
    await engine.close();
  });
};
