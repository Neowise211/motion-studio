import { randomUUID } from 'node:crypto';
import { mkdir, open, readdir, readFile, rename, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import {
  type Asset,
  type Commit,
  commit,
  createProject,
  IdSchema,
  initialState,
  newId,
  type Origin,
  type PreparedDefinitions,
  type Preset,
  type ProjectState,
  type Receipt,
  redo,
  type ServerEvent,
  type TrustedBatch,
  type UndoRequest,
  undo,
} from '@motion-studio/core';
import type { ProjectStore } from '../context';
import { missing } from '../http/errors';

export type Publish = (projectId: string, event: ServerEvent) => void;

export async function writeAtomic<T = void>(
  path: string,
  data: Buffer | string,
  inspect?: (temp: string) => Promise<T>,
) {
  const temp = `${path}.${randomUUID()}.tmp`;
  const file = await open(temp, 'wx', 0o600);
  try {
    try {
      await file.writeFile(data);
      await file.sync();
    } finally {
      await file.close();
    }
    const result = await inspect?.(temp);
    await rename(temp, path);
    return result;
  } catch (error) {
    await rm(temp, { force: true });
    throw error;
  }
}

export class DiskStore implements ProjectStore {
  private readonly listeners = new Set<(id: string, receipt: Receipt) => void>();
  onChange(listener: (id: string, receipt: Receipt) => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
  private readonly pending = new Map<string, Promise<void>>();
  constructor(
    private readonly root: string,
    private readonly publish: Publish,
  ) {}

  directory(id: string) {
    if (!IdSchema.safeParse(id).success) throw missing('Project not found.');
    return join(this.root, id);
  }

  private async enqueue<T>(id: string, operation: () => Promise<T>): Promise<T> {
    const task = Promise.resolve(this.pending.get(id)).then(operation);
    const tail = task.then(
      () => {},
      () => {},
    );
    this.pending.set(id, tail);
    try {
      return await task;
    } finally {
      if (this.pending.get(id) === tail) this.pending.delete(id);
    }
  }

  private async read(id: string): Promise<ProjectState | null> {
    if (!IdSchema.safeParse(id).success) return null;
    try {
      const state: ProjectState = JSON.parse(await readFile(join(this.directory(id), 'state.json'), 'utf8'));
      return state.project.id === id ? state : null;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  }

  get(id: string) {
    return this.enqueue(id, () => this.read(id));
  }

  async require(id: string) {
    const state = await this.get(id);
    if (!state) throw missing('Project not found.');
    return state;
  }

  async list() {
    const projects = [];
    for (const entry of await readdir(this.root, { withFileTypes: true })) {
      if (!entry.isDirectory() || !IdSchema.safeParse(entry.name).success) continue;
      const summary = await this.enqueue(entry.name, async () => {
        const state = await this.read(entry.name);
        if (!state) return null;
        const { id, name, preset, revision } = state.project;
        const { mtime } = await stat(join(this.directory(id), 'state.json'));
        return { id, name, preset, revision, updatedAt: mtime.toISOString() };
      });
      if (summary) projects.push(summary);
    }
    return projects.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async create(name: string, preset: Preset) {
    const project = createProject({ name, preset });
    return this.enqueue(project.id, async () => {
      const dir = this.directory(project.id);
      await mkdir(dir, { mode: 0o700 });
      await writeAtomic(join(dir, 'state.json'), JSON.stringify(initialState(project)));
      return project;
    });
  }

  private write(id: string, apply: (state: ProjectState) => Commit): Promise<Commit> {
    return this.enqueue(id, async () => {
      const state = await this.read(id);
      if (!state) throw missing('Project not found.');
      const result = apply(state);
      if (!result.ok) return result;
      const { state: next, receipt } = result.value;
      // A retry returns the original receipt without a new revision.
      if (next.project.revision !== state.project.revision) {
        await writeAtomic(join(this.directory(id), 'state.json'), JSON.stringify(next));
        this.publish(id, {
          type: 'revision',
          projectId: id,
          revision: receipt.revision,
          changedIds: receipt.changedIds,
        });
        for (const listener of this.listeners) {
          try {
            listener(id, receipt);
          } catch {
            /* Observers cannot roll back a durable commit. */
          }
        }
      }
      return result;
    });
  }

  commit(id: string, batch: TrustedBatch, origin: Origin, prepared?: PreparedDefinitions) {
    return this.write(id, (state) => commit(state, batch, origin, prepared));
  }

  undo(id: string, request: UndoRequest) {
    return this.write(id, (state) => undo(state, request));
  }

  redo(id: string, request: UndoRequest) {
    return this.write(id, (state) => redo(state, request));
  }

  registerAsset(projectId: string, asset: Asset) {
    return this.write(projectId, (state) =>
      commit(
        state,
        {
          projectId,
          requestId: newId('req'),
          expectedRevision: state.project.revision,
          commands: [{ op: 'asset.register', asset }],
        },
        { kind: 'user' },
      ),
    );
  }
}
