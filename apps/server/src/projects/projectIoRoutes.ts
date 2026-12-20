// Portable project bundle export/import routes.
// R1: Imports persist through the single writer (ctx.store.create + ctx.store.commit).
// R3: Never trusts `component.compiled` from uploaded JSON — always recompiles `component.source` via compileDefinition.
import {
  type AnyCommand,
  createProject,
  newId,
  PortableProjectBundleSchema,
  type PreparedDefinitions,
  type Project,
  ProjectSchema,
  parseAndRemapProjectBundle,
  serializeProjectBundle,
  simulate,
  type Track,
} from '@motion-studio/core';
import { compileDefinition } from '@motion-studio/sandbox';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { ServerContext } from '../context';
import { HttpError, invalid, missing, unwrap } from '../http/errors';

export const MAX_BUNDLE_BYTES = 512 * 1024;
const MAX_BATCH_COMMANDS = 100;

const ImportQuerySchema = z.strictObject({
  name: ProjectSchema.shape.name.optional(),
});

/** Turn any project name into a safe ASCII download filename ending in `.motion.json`. */
export function safeBundleFilename(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return `${slug || 'project'}.motion.json`;
}

/**
 * Build ordered batches of commands that transform a newly created blank project into `imported`.
 * Overlapping clips stay grouped with their connecting transitions so occupancy passes after every batch.
 */
function buildImportBatches(imported: Project, baseTracks: readonly Track[]): AnyCommand[][] {
  const unusedByKind = new Map<Track['kind'], Track[]>();
  for (const track of baseTracks) {
    const list = unusedByKind.get(track.kind) ?? [];
    list.push(track);
    unusedByKind.set(track.kind, list);
  }

  const trackIdMap = new Map<string, string>();
  const setupCommands: AnyCommand[] = [];
  const moveCommands: AnyCommand[] = [];
  const lockCommands: AnyCommand[] = [];

  for (const [index, track] of imported.tracks.entries()) {
    const pool = unusedByKind.get(track.kind) ?? [];
    const reused = pool.shift();
    if (reused) {
      trackIdMap.set(track.id, reused.id);
      if (reused.name !== track.name || reused.muted !== track.muted || reused.hidden !== track.hidden) {
        setupCommands.push({
          op: 'track.update',
          id: reused.id,
          name: track.name,
          muted: track.muted,
          hidden: track.hidden,
        });
      }
      moveCommands.push({ op: 'track.move', id: reused.id, index });
      if (track.locked) lockCommands.push({ op: 'track.update', id: reused.id, locked: true });
    } else {
      trackIdMap.set(track.id, track.id);
      setupCommands.push({ op: 'track.add', id: track.id, kind: track.kind, name: track.name });
      if (track.muted || track.hidden) {
        setupCommands.push({
          op: 'track.update',
          id: track.id,
          muted: track.muted,
          hidden: track.hidden,
        });
      }
      moveCommands.push({ op: 'track.move', id: track.id, index });
      if (track.locked) lockCommands.push({ op: 'track.update', id: track.id, locked: true });
    }
  }

  const independentUnits: AnyCommand[][] = [];
  for (const cmd of [...setupCommands, ...moveCommands]) independentUnits.push([cmd]);
  for (const comp of Object.values(imported.components)) {
    independentUnits.push([
      { op: 'motion.define', id: comp.id, name: comp.name, source: comp.source, fields: comp.fields },
    ]);
  }
  for (const asset of Object.values(imported.assets)) {
    independentUnits.push([{ op: 'asset.register', asset }]);
  }

  // Group clips connected by transitions so overlapping clips commit atomically with their transitions.
  const adjacency = new Map<string, Set<string>>();
  for (const tr of Object.values(imported.transitions)) {
    const ls = adjacency.get(tr.left) ?? new Set<string>();
    ls.add(tr.right);
    adjacency.set(tr.left, ls);
    const rs = adjacency.get(tr.right) ?? new Set<string>();
    rs.add(tr.left);
    adjacency.set(tr.right, rs);
  }
  const visitedClips = new Set<string>();
  const transitionsByClip = new Map<string, (typeof imported.transitions)[string][]>();
  for (const tr of Object.values(imported.transitions)) {
    const list = transitionsByClip.get(tr.left) ?? [];
    list.push(tr);
    transitionsByClip.set(tr.left, list);
  }

  for (const clipId of Object.keys(imported.clips)) {
    if (visitedClips.has(clipId)) continue;
    const queue = [clipId];
    const groupClips: string[] = [];
    visitedClips.add(clipId);
    while (queue.length > 0) {
      const current = queue.shift() as string;
      groupClips.push(current);
      for (const next of adjacency.get(current) ?? []) {
        if (!visitedClips.has(next)) {
          visitedClips.add(next);
          queue.push(next);
        }
      }
    }
    const unit: AnyCommand[] = [];
    for (const id of groupClips) {
      const clip = imported.clips[id];
      if (!clip) continue;
      unit.push({
        op: 'clip.add',
        clip: { ...clip, trackId: trackIdMap.get(clip.trackId) ?? clip.trackId },
      });
    }
    for (const id of groupClips) {
      for (const tr of transitionsByClip.get(id) ?? []) {
        unit.push({ op: 'transition.set', transition: tr });
      }
    }
    independentUnits.push(unit);
  }

  for (const marker of Object.values(imported.markers)) {
    independentUnits.push([{ op: 'marker.set', id: marker.id, at: marker.at, label: marker.label }]);
  }
  for (const cmd of lockCommands) independentUnits.push([cmd]);

  const batches: AnyCommand[][] = [];
  let current: AnyCommand[] = [];
  for (const unit of independentUnits) {
    if (unit.length > MAX_BATCH_COMMANDS) {
      throw invalid('Imported project has a connected transition group exceeding the batch limit.', 422);
    }
    if (current.length > 0 && current.length + unit.length > MAX_BATCH_COMMANDS) {
      batches.push(current);
      current = [];
    }
    current.push(...unit);
  }
  if (current.length > 0) batches.push(current);
  return batches;
}

export function registerProjectIoRoutes(app: FastifyInstance, ctx: ServerContext) {
  app.get<{ Params: { projectId: string } }>('/api/projects/:projectId/bundle', async (request, reply) => {
    const state = await ctx.store.get(request.params.projectId);
    if (!state) throw missing('Project not found.');
    const bundle = serializeProjectBundle(state.project);
    const filename = safeBundleFilename(state.project.name);
    return reply
      .type('application/json; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="${filename}"`)
      .header('X-Content-Type-Options', 'nosniff')
      .send(JSON.stringify(bundle, null, 2));
  });

  app.post('/api/projects/import-bundle', { bodyLimit: MAX_BUNDLE_BYTES }, async (request, reply) => {
    const query = ImportQuerySchema.parse(request.query ?? {});
    const rawBody = request.body;
    const byteLength = Buffer.byteLength(
      typeof rawBody === 'string' ? rawBody : JSON.stringify(rawBody ?? null),
      'utf8',
    );
    if (byteLength > MAX_BUNDLE_BYTES) throw invalid('Project bundle exceeds maximum allowed size.', 413);

    // Parse strictly first so we can inspect raw `compiled` values before core clears them.
    let decoded: unknown = rawBody;
    if (typeof rawBody === 'string') {
      try {
        decoded = JSON.parse(rawBody);
      } catch {
        throw invalid('Bundle is not valid JSON.');
      }
    }
    const rawBundle = PortableProjectBundleSchema.parse(decoded);

    // R3: Always recompile every generated component from `source`; never trust uploaded `compiled` JS.
    const compiledBySource = new Map<string, ReturnType<typeof compileDefinition>>();
    const compileCached = (source: string) => {
      let result = compiledBySource.get(source);
      if (!result) {
        result = compileDefinition(source);
        compiledBySource.set(source, result);
      }
      return result;
    };
    const tamperWarnings: string[] = [];
    for (const [rawId, rawComp] of Object.entries(rawBundle.project.components)) {
      const result = compileCached(rawComp.source);
      if (!result.ok) {
        throw new HttpError(422, {
          ...result.error,
          path: ['project', 'components', rawId, 'source'],
        });
      }
      if (rawComp.compiled.length > 0 && rawComp.compiled !== result.value.compiled) {
        tamperWarnings.push(
          `Component "${rawComp.name}" compiled code did not match its source and was recompiled.`,
        );
      }
    }

    const {
      project: imported,
      warnings,
      missingAssets,
    } = parseAndRemapProjectBundle(rawBundle, {
      newProjectId: newId('prj'),
      newName: query.name,
    });

    const prepared: Record<string, { compiled: string }> = Object.create(null);
    for (const [compId, comp] of Object.entries(imported.components)) {
      const result = compileCached(comp.source);
      if (!result.ok) {
        throw new HttpError(422, {
          ...result.error,
          path: ['project', 'components', compId, 'source'],
        });
      }
      prepared[compId] = result.value;
    }

    // Dry-run against a virtual blank project before creating anything on disk so invalid bundles leave no orphans.
    let dryRun = createProject({ name: imported.name, preset: imported.preset });
    for (const batch of buildImportBatches(imported, dryRun.tracks)) {
      const sim = unwrap(simulate(dryRun, batch, prepared as PreparedDefinitions));
      dryRun = sim.project;
    }

    const created = await ctx.store.create(imported.name, imported.preset);
    let revision = created.revision;
    for (const commands of buildImportBatches(imported, created.tracks)) {
      const committed = unwrap(
        await ctx.store.commit(
          created.id,
          {
            projectId: created.id,
            expectedRevision: revision,
            requestId: newId('req'),
            label: 'Import bundle',
            commands,
          },
          { kind: 'user' },
          prepared as PreparedDefinitions,
        ),
      );
      revision = committed.receipt.revision;
    }

    const finalState = await ctx.store.get(created.id);
    if (!finalState) throw new HttpError(500, { code: 'INTERNAL', message: 'Imported project missing.' });

    return reply.code(201).send({
      project: finalState.project,
      warnings: [...tamperWarnings, ...warnings],
      missingAssets,
    });
  });
}
