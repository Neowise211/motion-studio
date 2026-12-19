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
  return { editor, fetch, ...editor.store.getState(), read: editor.store.getState };
}
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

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

it('exports after queued edits and ignores duplicate starts, unrelated events and late polls', async () => {
  const { editor, dispatch, fetch } = await setup();
  const status = pendingResponse();
  fetch
    .mockResolvedValueOnce(Response.json({ revision: 1 }))
    .mockResolvedValueOnce(snapshot(1))
    .mockResolvedValueOnce(Response.json({ jobId: 'job_a' }))
    .mockReturnValueOnce(status.promise);
  await Promise.all([dispatch(command), editor.exportVideo(), editor.exportVideo()]);
  const requests = fetch.mock.calls.filter(([url]) => String(url).endsWith('/exports'));
  expect(requests).toHaveLength(1);
  expect(JSON.parse(String(requests[0]?.[1]?.body))).toEqual({
    expectedRevision: 1,
    requestId: expect.stringMatching(/^req_/),
    format: 'mp4',
  });
  const job = () => editor.exports.useJob.getState().job;
  function emit(jobId: string, phase: string, progress: number) {
    Stream.current.onmessage?.({ data: JSON.stringify({ type: 'export', jobId, phase, progress }) });
  }
  emit('job_other', 'done', 1);
  expect(editor.exports.busy()).toBe(true);
  emit('job_a', 'rendering', 0.7);
  status.resolve(Response.json({ phase: 'bundling', progress: 0 }));
  await vi.waitFor(() => expect(job()?.progress).toBe(0.7));
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(job()?.phase).toBe('rendering');
  emit('job_a', 'error', 0.7);
  emit('job_a', 'encoding', 0.9);
  expect(job()?.phase).toBe('error');
  expect(editor.exports.busy()).toBe(false);
});

it('polls after SSE silence, retries a network failure and stops when the file is ready', async () => {
  vi.useFakeTimers();
  const { editor, fetch } = await setup();
  fetch
    .mockResolvedValueOnce(Response.json({ jobId: 'job_a' }))
    .mockResolvedValueOnce(Response.json({ phase: 'bundling', progress: 0 }))
    .mockRejectedValueOnce(new Error('Offline'))
    .mockResolvedValueOnce(Response.json({ phase: 'done', progress: 1, outputPath: 'exports/example.mp4' }));
  await editor.exportVideo();
  await vi.advanceTimersByTimeAsync(0);
  Stream.current.onmessage?.({
    data: JSON.stringify({ type: 'export', jobId: 'job_a', phase: 'encoding', progress: 0.95 }),
  });
  await vi.advanceTimersByTimeAsync(2000);
  expect(editor.exports.useJob.getState().job).toMatchObject({ phase: 'encoding', reconnecting: true });
  await vi.advanceTimersByTimeAsync(2000);
  expect(editor.exports.useJob.getState().job).toMatchObject({
    phase: 'done',
    outputPath: 'exports/example.mp4',
  });
  expect(editor.exports.busy()).toBe(false);
  await vi.advanceTimersByTimeAsync(5000);
  expect(fetch).toHaveBeenCalledTimes(6);
});

it('distinguishes a busy renderer from a stale snapshot and refreshes only the stale revision', async () => {
  const { editor, fetch, read } = await setup();
  const conflict = (code: string) => Response.json({ error: { code, message: 'Conflict' } }, { status: 409 });
  fetch
    .mockResolvedValueOnce(conflict('INVALID_INPUT'))
    .mockResolvedValueOnce(conflict('STALE_REVISION'))
    .mockResolvedValueOnce(snapshot(4));
  await editor.exportVideo();
  expect(read().error).toMatch(/busy/);
  expect(editor.exports.busy()).toBe(false);
  expect(fetch).toHaveBeenCalledTimes(3);
  await editor.exportVideo();
  expect(read().error).toMatch(/project changed/);
  expect(read().project?.revision).toBe(4);
  expect(editor.exports.busy()).toBe(false);
});
