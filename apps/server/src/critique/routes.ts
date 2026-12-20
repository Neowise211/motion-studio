// HTTP route for visual self-critique: POST /api/projects/:projectId/critique.
// Renders sampled frames through POST /api/projects/:projectId/frame (supports proposalId),
// optionally pairs them against a reference asset or allowed local path, runs pure-TS metrics
// and rubric evaluation, and returns structured JSON + optional labeled contact sheet PNG.

import { FPS, FrameSchema, IdSchema, type Project, projectDuration } from '@motion-studio/core';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { ServerContext } from '../context';
import { HttpError, invalid, missing } from '../http/errors';
import { analyzeSequence, type RgbFrame, type RgbImage } from './metrics';
import { evaluateCritique, type IssueSeverity } from './rubric';
import {
  analysisDimensions,
  composeContactSheetPng,
  composePairPng,
  DEFAULT_SAMPLE_COUNT,
  decodePngToRgb,
  extractReferenceFrameRgb,
  MAX_SAMPLE_COUNT,
  MIN_SAMPLE_COUNT,
  readPngDimensions,
  resolveReferenceSource,
  type SheetEntry,
  sampleFrames,
} from './sheet';

export type CritiqueOptions = {
  /** Explicit allow-list of local directories for referencePath. Falls back to MOTION_IMPORT_ROOTS. */
  critiqueRoots?: readonly string[];
};

const CritiqueBodySchema = z.strictObject({
  proposalId: IdSchema.optional(),
  frames: z.array(FrameSchema).min(1).max(MAX_SAMPLE_COUNT).optional(),
  count: z.number().int().min(MIN_SAMPLE_COUNT).max(MAX_SAMPLE_COUNT).default(DEFAULT_SAMPLE_COUNT),
  fromFrame: FrameSchema.optional(),
  toFrame: FrameSchema.optional(),
  scale: z.number().min(0.1).max(1).default(0.5),
  referenceAssetId: IdSchema.optional(),
  referencePath: z.string().min(1).max(4096).optional(),
  includeSheet: z.boolean().default(true),
  includePairs: z.boolean().default(false),
});

function severityRank(severity: IssueSeverity): number {
  if (severity === 'critical') return 0;
  if (severity === 'major') return 1;
  return 2;
}

export async function registerCritique(
  app: FastifyInstance,
  ctx: ServerContext,
  opts: CritiqueOptions = {},
): Promise<void> {
  app.post<{ Params: { projectId: string } }>('/api/projects/:projectId/critique', async (request, reply) => {
    const body = CritiqueBodySchema.parse(request.body ?? {});
    const { projectId } = request.params;
    if (body.referenceAssetId && body.referencePath) {
      throw invalid('Specify either referenceAssetId or referencePath, not both.', 400);
    }
    if (body.fromFrame !== undefined && body.toFrame !== undefined && body.fromFrame > body.toFrame) {
      throw invalid('fromFrame must be less than or equal to toFrame.', 400);
    }

    const state = await ctx.store.get(projectId);
    if (!state) throw missing('Project not found.');
    const committed = state.project;
    const revision = committed.revision;

    let targetProject: Project = committed;
    const host = request.headers.host ?? ctx.options.allowedHosts?.[0] ?? '127.0.0.1';
    if (body.proposalId) {
      const candidate = await app.inject({
        method: 'GET',
        url: `/api/projects/${projectId}/proposals/${body.proposalId}/candidate`,
        headers: { host },
      });
      if (candidate.statusCode !== 200) {
        return reply.code(candidate.statusCode).send(candidate.json());
      }
      targetProject = candidate.json<{ project: Project }>().project;
    }

    // Validate reference source before rendering any frames.
    const refSource = await resolveReferenceSource({
      project: committed,
      dataDir: ctx.dataDir,
      referenceAssetId: body.referenceAssetId,
      referencePath: body.referencePath,
      critiqueRoots: opts.critiqueRoots,
    });

    const duration = projectDuration(targetProject);
    const sampledFrames = sampleFrames({
      duration,
      frames: body.frames,
      count: body.count,
      fromFrame: body.fromFrame,
      toFrame: body.toFrame,
    });

    const renderedFrames: RgbFrame[] = [];
    const refFrames: (RgbImage | undefined)[] = [];
    const fps = targetProject.fps || FPS;

    for (const frame of sampledFrames) {
      const response = await app.inject({
        method: 'POST',
        url: `/api/projects/${projectId}/frame`,
        headers: { host },
        payload: {
          frame,
          scale: body.scale,
          ...(body.proposalId ? { proposalId: body.proposalId } : {}),
        },
      });
      if (response.statusCode !== 200) {
        let message = 'Frame render failed.';
        try {
          const parsed = response.json<{ error?: { message?: string } }>();
          if (parsed.error?.message && response.statusCode < 500) {
            message = parsed.error.message;
          }
        } catch {
          if (response.statusCode === 409) message = 'The renderer is busy. Retry shortly.';
        }
        throw new HttpError(response.statusCode, {
          code: response.statusCode === 409 ? 'STALE_REVISION' : 'INVALID_INPUT',
          message,
        });
      }
      if (response.headers['content-type'] !== 'image/png') {
        throw invalid('Frame render did not return a PNG image.', 500);
      }

      const png = response.rawPayload;
      const dims = readPngDimensions(png);
      if (!dims) throw invalid(`Rendered frame ${frame} is not a valid PNG.`, 422);
      const targetDims = analysisDimensions(dims.width, dims.height, 320);
      const remakeRgb = await decodePngToRgb(png, targetDims.width, targetDims.height);
      renderedFrames.push({ frame, ...remakeRgb });

      if (refSource) {
        const refRgb = await extractReferenceFrameRgb(
          refSource,
          frame / fps,
          targetDims.width,
          targetDims.height,
        );
        refFrames.push(refRgb);
      } else {
        refFrames.push(undefined);
      }
    }

    // Guard against concurrent edits during multi-frame critique.
    const after = await ctx.store.get(projectId);
    if (!after || after.project.revision !== revision) {
      throw new HttpError(409, {
        code: 'STALE_REVISION',
        message: 'Project changed during critique. Retry on the latest revision.',
      });
    }

    const frameMetrics = analyzeSequence(renderedFrames, refSource ? refFrames : undefined);
    const evaluation = evaluateCritique(frameMetrics, targetProject.preset);

    const worstSeverityByFrame = new Map<number, IssueSeverity>();
    for (const issue of evaluation.issues) {
      if (issue.frame === null) continue;
      const prev = worstSeverityByFrame.get(issue.frame);
      if (!prev || severityRank(issue.severity) < severityRank(prev)) {
        worstSeverityByFrame.set(issue.frame, issue.severity);
      }
    }

    const sheetEntries: SheetEntry[] = renderedFrames.map((remake, i) => ({
      frame: remake.frame,
      timeSec: remake.frame / fps,
      remake,
      ...(refFrames[i] ? { reference: refFrames[i] } : {}),
      severity: worstSeverityByFrame.get(remake.frame) ?? 'ok',
    }));

    let contactSheetPngBase64: string | undefined;
    if (body.includeSheet) {
      const sheetPng = await composeContactSheetPng(sheetEntries);
      contactSheetPngBase64 = sheetPng.toString('base64');
    }

    let pairs: Array<{ frame: number; pngBase64: string }> | undefined;
    if (body.includePairs) {
      pairs = [];
      for (const entry of sheetEntries) {
        const png = await composePairPng(entry, 360);
        pairs.push({ frame: entry.frame, pngBase64: png.toString('base64') });
      }
    }

    return {
      projectId,
      revision,
      ...(body.proposalId ? { proposalId: body.proposalId } : {}),
      preset: targetProject.preset,
      fps,
      durationFrames: duration,
      sampledFrames,
      hasReference: refSource !== undefined,
      scores: evaluation.scores,
      readyToShip: evaluation.readyToShip,
      polishChecklist: evaluation.polishChecklist,
      issues: evaluation.issues,
      worstFrames: evaluation.worstFrames,
      frames: frameMetrics,
      ...(contactSheetPngBase64 ? { contactSheetPngBase64 } : {}),
      ...(pairs ? { pairs } : {}),
    };
  });
}
