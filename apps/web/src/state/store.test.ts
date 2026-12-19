import { createProject } from '@motion-studio/core';
import { afterEach, expect, it, vi } from 'vitest';
import { createEditor } from './store';

const project = createProject({ name: 'Test', preset: '16:9' });
const snapshot = (revision: number) =>
  Response.json({ project: { ...project, revision }, canUndo: revision > 0, canRedo: false });
const command = [{ op: 'project.rename' as const, name: 'Updated' }];
class Stream {
  static current: Stream;
  constructor() {
    Stream.current = this;
  }
  onmessage?: (message: { data: string }) => void;
  revision(revision: number) {
    this.onmessage?.({
      data: JSON.stringify({ type: 'revision', projectId: project.id, revision, changedIds: [] }),
    });
  }
  close() {}
}
function pendingResponse() {
  let resolve!: (response: Response) => void;
  const promise = new Promise<Response>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
async function setup() {
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(Response.json({ projects: [project] }))
    .mockResolvedValueOnce(snapshot(0));
  vi.stubGlobal('fetch', fetch);
  vi.stubGlobal('EventSource', Stream);
  const editor = createEditor();
  expect(await editor.start(() => {})).toEqual({ ok: true });
  return { fetch, ...editor.store.getState(), read: editor.store.getState };
}
afterEach(() => vi.unstubAllGlobals());

it('serializes writes and history with revisions from confirmed snapshots', async () => {
  const { dispatch, undo, redo, fetch, read } = await setup();
  const first = pendingResponse();
  fetch.mockReturnValueOnce(first.promise).mockResolvedValueOnce(snapshot(1));
  for (const revision of [2, 3, 4])
    fetch.mockResolvedValueOnce(Response.json({ revision })).mockResolvedValueOnce(snapshot(revision));
  const writes = [dispatch(command), dispatch(command), undo(), redo()];
  await Promise.resolve();
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(read().project?.revision).toBe(0);
  first.resolve(Response.json({ revision: 1 }));
  await Promise.all(writes);
  expect(
    fetch.mock.calls
      .filter(([, init]) => init?.method === 'POST')
      .map(([path, init]) => [
        String(path).split('/').pop(),
        JSON.parse(String(init?.body)).expectedRevision,
      ]),
  ).toEqual([
    ['edits', 0],
    ['edits', 1],
    ['undo', 2],
    ['redo', 3],
  ]);
  expect(read().project?.revision).toBe(4);
});

it('refetches a stale revision before the next queued edit and retains the toast', async () => {
  const { dispatch, fetch, read } = await setup();
  fetch
    .mockResolvedValueOnce(
      Response.json({ error: { code: 'STALE_REVISION', message: 'Revision changed' } }, { status: 409 }),
    )
    .mockResolvedValueOnce(snapshot(5))
    .mockResolvedValueOnce(Response.json({ revision: 6 }))
    .mockResolvedValueOnce(snapshot(6));
  expect(await Promise.all([dispatch(command), dispatch(command)])).toEqual([
    { ok: false, error: 'Revision changed' },
    { ok: true },
  ]);
  expect(read().error).toBe('Revision changed');
  expect(JSON.parse(String(fetch.mock.calls[4]?.[1]?.body)).expectedRevision).toBe(5);
});
it('ignores late reads and acknowledgements after an SSE revision gap', async () => {
  const { dispatch, fetch, read } = await setup();
  const ack = pendingResponse();
  const slow = pendingResponse();
  fetch.mockReturnValueOnce(ack.promise).mockReturnValueOnce(slow.promise).mockResolvedValueOnce(snapshot(7));
  const pending = dispatch(command);
  await Promise.resolve();
  Stream.current.revision(1);
  Stream.current.revision(7);
  await vi.waitFor(() => expect(read().project?.revision).toBe(7));
  slow.resolve(snapshot(1));
  ack.resolve(Response.json({ revision: 1 }));
  await pending;
  expect(read().project?.revision).toBe(7);
  expect(fetch).toHaveBeenCalledTimes(5);
});

it('keeps simulated candidates separate and drops a delayed preview after dismissal', async () => {
  const { setPreviewProposal, fetch, read } = await setup();
  const proposal = {
    id: 'prop_example',
    projectId: project.id,
    commands: command,
    rationale: 'Rename',
    baseRevision: 0,
    provider: 'mock',
    status: 'pending' as const,
    createdAt: '',
    changedIds: [],
  };
  const candidate = () => Response.json({ project: { ...project, name: 'Updated' }, baseRevision: 0 });
  const slow = pendingResponse();
  fetch.mockResolvedValueOnce(candidate()).mockReturnValueOnce(slow.promise);
  setPreviewProposal(proposal);
  await vi.waitFor(() => expect(read().previewProject?.name).toBe('Updated'));
  expect(read().project?.name).toBe('Test');
  setPreviewProposal(proposal);
  setPreviewProposal(null);
  slow.resolve(candidate());
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(read().previewProject).toBeNull();
  expect(read().previewProposal).toBeNull();
});
