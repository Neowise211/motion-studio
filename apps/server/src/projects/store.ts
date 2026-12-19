import { randomUUID } from 'node:crypto';
import { mkdir, open, readdir, readFile, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import {
  type Asset,
  type Batch,
  type Commit,
  commit,
  createProject,
  IdSchema,
  initialState,
  newId,
  type Origin,
  type ProjectState,
  type Receipt,
  type Result,
  redo,
  type ServerEvent,
  type UndoRequest,
  undo,
} from '@motion-studio/core';
import { HttpError, missing } from '../http/errors';
import { prepareBatch } from '../prepare';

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

export class ProjectStore {
  private readonly pending = new Map<string, Promise<void>>();
  constructor(
    private readonly root: string,
    private readonly publish: Publish,
  ) {}

  directory(id: string) {
    if (!IdSchema.safeParse(id).success) throw missing('Project not found.');
    return join(this.root, id);
  }

  async get(id: string): Promise<ProjectState> {
    try {
      const state: ProjectState = JSON.parse(await readFile(join(this.directory(id), 'state.json'), 'utf8'));
      if (state.project.id !== id) throw missing('Project not found.');
      return state;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw missing('Project not found.');
      throw error;
    }
  }

  async list() {
    const projects = [];
    for (const entry of await readdir(this.root, { withFileTypes: true })) {
      if (!entry.isDirectory() || !IdSchema.safeParse(entry.name).success) continue;
      try {
        const { project } = await this.get(entry.name);
        const { id, name, preset, revision } = project;
        projects.push({ id, name, preset, revision });
      } catch (error) {
        // A new directory may not yet have its first atomic rename.
        if (!(error instanceof HttpError && error.statusCode === 404)) throw error;
      }
    }
    return projects;
  }

  async create(options: Parameters<typeof createProject>[0]) {
    const state = initialState(createProject(options));
    const dir = this.directory(state.project.id);
    await mkdir(dir, { mode: 0o700 });
    await writeAtomic(join(dir, 'state.json'), JSON.stringify(state));
    return state;
  }

  // Always read after the previous operation settles, including on failure.
  private async write(id: string, apply: (state: ProjectState) => Commit): Promise<Result<Receipt>> {
    const previous = this.pending.get(id);
    const task = Promise.resolve(previous).then(async (): Promise<Result<Receipt>> => {
      const state = await this.get(id);
      const result = apply(state);
      if (!result.ok) return result;
      const { state: next, receipt } = result.value;
      if (next.project.revision !== state.project.revision) {
        await writeAtomic(join(this.directory(id), 'state.json'), JSON.stringify(next));
        this.publish(id, {
          type: 'revision',
          projectId: id,
          revision: receipt.revision,
          changedIds: receipt.changedIds,
        });
      }
      return { ok: true, value: receipt };
    });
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

  edit(batch: Batch, origin: Origin = { kind: 'user' }) {
    return this.write(batch.projectId, (state) => {
      const prepared = prepareBatch(batch.commands);
      return prepared.ok ? commit(state, batch, origin, prepared.value) : prepared;
    });
  }

  history(action: 'undo' | 'redo', request: UndoRequest) {
    return this.write(request.projectId, (state) => (action === 'undo' ? undo : redo)(state, request));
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
