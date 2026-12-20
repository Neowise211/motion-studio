import { randomUUID } from 'node:crypto';
import { lstat, mkdir, open, readdir, readFile, realpath, rename, rm, unlink } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { IdSchema, type Project, ProjectSchema, projectDuration } from '@motion-studio/core';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { invalid, missing } from '../http/errors';
import type { DiskStore } from './store';

export const MAX_SNAPSHOTS_PER_PROJECT = 50;

export const SnapshotIdSchema = IdSchema.refine(
  (value) => value.startsWith('snp_'),
  'Snapshot ids must start with snp_.',
);
export type SnapshotId = z.infer<typeof SnapshotIdSchema>;

export const CreateSnapshotBodySchema = z.strictObject({
  name: z
    .string()
    .trim()
    .min(1, 'Snapshot name is required.')
    .max(80, 'Snapshot name must be at most 80 characters.'),
});

export const SnapshotSummarySchema = z.strictObject({
  id: SnapshotIdSchema,
  name: z.string().min(1).max(80),
  revision: z.number().int().min(0),
  createdAt: z.string().min(1),
  clipCount: z.number().int().min(0),
  trackCount: z.number().int().min(0),
  durationFrames: z.number().int().min(0),
});
export type SnapshotSummary = z.infer<typeof SnapshotSummarySchema>;

export const SnapshotRecordSchema = SnapshotSummarySchema.extend({
  project: ProjectSchema,
});
export type SnapshotRecord = z.infer<typeof SnapshotRecordSchema>;

export type ProjectDiffSummary = {
  addedClips: number;
  removedClips: number;
  addedTracks: number;
  removedTracks: number;
  clipDelta: number;
  trackDelta: number;
  durationDeltaFrames: number;
  currentDurationFrames: number;
  snapshotDurationFrames: number;
  revisionDelta: number;
};

const SNAPSHOT_FILE_RE = /^(snp_[A-Za-z0-9-]{1,64})\.json$/;

function isInside(base: string, target: string): boolean {
  const rel = relative(base, target);
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel);
}

function isEnoent(error: unknown): boolean {
  return (error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT';
}

function newSnapshotId(): SnapshotId {
  return `snp_${randomUUID()}`;
}

function summarizeSnapshot(record: SnapshotRecord): SnapshotSummary {
  return {
    id: record.id,
    name: record.name,
    revision: record.revision,
    createdAt: record.createdAt,
    clipCount: record.clipCount,
    trackCount: record.trackCount,
    durationFrames: record.durationFrames,
  };
}

/**
 * Pure summary diff comparing the current live project against a saved snapshot.
 * Positive deltas mean `current` has more clips/tracks/frames than `snapshot`.
 */
export function diffProjectSummary(current: Project, snapshot: Project): ProjectDiffSummary {
  const currentClipIds = new Set(Object.keys(current.clips));
  const snapshotClipIds = new Set(Object.keys(snapshot.clips));
  let addedClips = 0;
  for (const id of currentClipIds) {
    if (!snapshotClipIds.has(id)) addedClips++;
  }
  let removedClips = 0;
  for (const id of snapshotClipIds) {
    if (!currentClipIds.has(id)) removedClips++;
  }

  const currentTrackIds = new Set(current.tracks.map((track) => track.id));
  const snapshotTrackIds = new Set(snapshot.tracks.map((track) => track.id));
  let addedTracks = 0;
  for (const id of currentTrackIds) {
    if (!snapshotTrackIds.has(id)) addedTracks++;
  }
  let removedTracks = 0;
  for (const id of snapshotTrackIds) {
    if (!currentTrackIds.has(id)) removedTracks++;
  }

  const currentDurationFrames = projectDuration(current);
  const snapshotDurationFrames = projectDuration(snapshot);

  return {
    addedClips,
    removedClips,
    addedTracks,
    removedTracks,
    clipDelta: currentClipIds.size - snapshotClipIds.size,
    trackDelta: currentTrackIds.size - snapshotTrackIds.size,
    durationDeltaFrames: currentDurationFrames - snapshotDurationFrames,
    currentDurationFrames,
    snapshotDurationFrames,
    revisionDelta: current.revision - snapshot.revision,
  };
}

async function writeAtomic(path: string, data: string): Promise<void> {
  const temp = `${path}.${randomUUID()}.tmp`;
  const file = await open(temp, 'wx', 0o600);
  try {
    try {
      await file.writeFile(data);
      await file.sync();
    } finally {
      await file.close();
    }
    await rename(temp, path);
  } catch (error) {
    await rm(temp, { force: true });
    throw error;
  }
}

export class SnapshotStore {
  private readonly pending = new Map<string, Promise<void>>();

  constructor(private readonly projects: DiskStore) {}

  private async enqueue<T>(projectId: string, operation: () => Promise<T>): Promise<T> {
    const task = Promise.resolve(this.pending.get(projectId)).then(operation);
    const tail = task.then(
      () => {},
      () => {},
    );
    this.pending.set(projectId, tail);
    try {
      return await task;
    } finally {
      if (this.pending.get(projectId) === tail) this.pending.delete(projectId);
    }
  }

  private async resolveSnapshotsDir(projectId: string, create: boolean): Promise<string | null> {
    const projectDir = this.projects.directory(projectId);
    const projectReal = await realpath(projectDir);
    const snapDir = join(projectDir, 'snapshots');

    try {
      const stats = await lstat(snapDir);
      if (stats.isSymbolicLink() || !stats.isDirectory()) {
        throw invalid('Invalid snapshots directory.', 400);
      }
    } catch (error) {
      if (!isEnoent(error)) throw error;
      if (!create) return null;
      await mkdir(snapDir, { mode: 0o700 });
    }

    const snapReal = await realpath(snapDir);
    if (!isInside(projectReal, snapReal)) {
      throw invalid('Snapshots directory escapes project root.', 400);
    }
    return snapReal;
  }

  private async resolveSnapshotFile(snapReal: string, snapshotId: string): Promise<string> {
    if (!SnapshotIdSchema.safeParse(snapshotId).success) {
      throw missing('Snapshot not found.');
    }
    const candidate = resolve(snapReal, `${snapshotId}.json`);
    if (!isInside(snapReal, candidate)) {
      throw invalid('Snapshot path escapes snapshots directory.', 400);
    }
    let stats: Awaited<ReturnType<typeof lstat>>;
    try {
      stats = await lstat(candidate);
    } catch (error) {
      if (isEnoent(error)) throw missing('Snapshot not found.');
      throw error;
    }
    if (stats.isSymbolicLink() || !stats.isFile()) {
      throw invalid('Invalid snapshot file.', 400);
    }
    const fileReal = await realpath(candidate);
    if (!isInside(snapReal, fileReal)) {
      throw invalid('Snapshot file escapes snapshots directory.', 400);
    }
    return fileReal;
  }

  private async readRecord(snapReal: string, projectId: string, snapshotId: string): Promise<SnapshotRecord> {
    const fileReal = await this.resolveSnapshotFile(snapReal, snapshotId);
    const raw = await readFile(fileReal, 'utf8');
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(raw);
    } catch {
      throw invalid('Snapshot file is corrupted.', 500);
    }
    const parsed = SnapshotRecordSchema.safeParse(parsedJson);
    if (!parsed.success || parsed.data.id !== snapshotId || parsed.data.project.id !== projectId) {
      throw invalid('Snapshot file is invalid.', 500);
    }
    return parsed.data;
  }

  async list(projectId: string): Promise<SnapshotSummary[]> {
    return this.enqueue(projectId, async () => {
      const snapReal = await this.resolveSnapshotsDir(projectId, false);
      if (!snapReal) return [];
      const entries = await readdir(snapReal, { withFileTypes: true });
      const summaries: SnapshotSummary[] = [];
      for (const entry of entries) {
        if (!entry.isFile()) continue;
        const match = SNAPSHOT_FILE_RE.exec(entry.name);
        if (!match?.[1]) continue;
        try {
          const record = await this.readRecord(snapReal, projectId, match[1]);
          summaries.push(summarizeSnapshot(record));
        } catch {
          // Skip invalid or corrupted entries when listing so healthy snapshots stay usable.
        }
      }
      return summaries.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
    });
  }

  async create(projectId: string, project: Project, name: string): Promise<SnapshotSummary> {
    return this.enqueue(projectId, async () => {
      const snapReal = await this.resolveSnapshotsDir(projectId, true);
      if (!snapReal) throw invalid('Unable to prepare snapshots directory.', 500);
      const entries = await readdir(snapReal, { withFileTypes: true });
      let existingCount = 0;
      for (const entry of entries) {
        if (SNAPSHOT_FILE_RE.test(entry.name)) existingCount++;
      }
      if (existingCount >= MAX_SNAPSHOTS_PER_PROJECT) {
        throw invalid(
          `Maximum of ${MAX_SNAPSHOTS_PER_PROJECT} snapshots per project reached. Delete an old snapshot first.`,
          409,
        );
      }

      const id = newSnapshotId();
      const target = resolve(snapReal, `${id}.json`);
      if (!isInside(snapReal, target)) {
        throw invalid('Snapshot path escapes snapshots directory.', 400);
      }
      const record: SnapshotRecord = {
        id,
        name,
        revision: project.revision,
        createdAt: new Date().toISOString(),
        clipCount: Object.keys(project.clips).length,
        trackCount: project.tracks.length,
        durationFrames: projectDuration(project),
        project: JSON.parse(JSON.stringify(project)) as Project,
      };
      await writeAtomic(target, JSON.stringify(record));
      return summarizeSnapshot(record);
    });
  }

  async get(projectId: string, snapshotId: string): Promise<SnapshotRecord> {
    if (!SnapshotIdSchema.safeParse(snapshotId).success) {
      throw missing('Snapshot not found.');
    }
    return this.enqueue(projectId, async () => {
      const snapReal = await this.resolveSnapshotsDir(projectId, false);
      if (!snapReal) throw missing('Snapshot not found.');
      return this.readRecord(snapReal, projectId, snapshotId);
    });
  }

  async remove(projectId: string, snapshotId: string): Promise<void> {
    if (!SnapshotIdSchema.safeParse(snapshotId).success) {
      throw missing('Snapshot not found.');
    }
    return this.enqueue(projectId, async () => {
      const snapReal = await this.resolveSnapshotsDir(projectId, false);
      if (!snapReal) throw missing('Snapshot not found.');
      const fileReal = await this.resolveSnapshotFile(snapReal, snapshotId);
      await unlink(fileReal);
    });
  }
}

type ProjectRoute = { Params: { projectId: string } };
type SnapshotRoute = { Params: { projectId: string; snapshotId: string } };

export function registerSnapshots(app: FastifyInstance, store: DiskStore): void {
  const snapshots = new SnapshotStore(store);

  app.get<ProjectRoute>('/api/projects/:projectId/snapshots', async (request) => {
    await store.require(request.params.projectId);
    return { snapshots: await snapshots.list(request.params.projectId) };
  });

  app.post<ProjectRoute>('/api/projects/:projectId/snapshots', async (request, reply) => {
    const { name } = CreateSnapshotBodySchema.parse(request.body);
    const state = await store.require(request.params.projectId);
    const snapshot = await snapshots.create(request.params.projectId, state.project, name);
    return reply.code(201).send({ snapshot });
  });

  app.get<SnapshotRoute>('/api/projects/:projectId/snapshots/:snapshotId', async (request) => {
    const { projectId, snapshotId } = request.params;
    const state = await store.require(projectId);
    const snapshot = await snapshots.get(projectId, snapshotId);
    return {
      snapshot,
      diff: diffProjectSummary(state.project, snapshot.project),
    };
  });

  app.delete<SnapshotRoute>('/api/projects/:projectId/snapshots/:snapshotId', async (request) => {
    const { projectId, snapshotId } = request.params;
    await store.require(projectId);
    await snapshots.remove(projectId, snapshotId);
    return { ok: true, id: snapshotId };
  });
}
