import { newId, type Project, type ServerEvent } from '@motion-studio/core';
import { create } from 'zustand';
import * as api from '../api/client';

type Status = Awaited<ReturnType<typeof api.exportStatus>>;
type Job = Status & {
  projectId: string;
  name: string;
  revision: number;
  format: api.ExportFormat;
  quality?: api.ExportQuality;
  fromFrame?: number;
  toFrame?: number;
  jobId?: string;
  reconnecting?: boolean;
};
export function running(job: Job | null) {
  return !!job && !['done', 'error', 'cancelled'].includes(job.phase);
}

// The renderer is shared across projects. Keep following this job if the editor opens another project.
export function createExportTracker() {
  const useJob = create<{ job: Job | null }>(() => ({ job: null }));
  const current = () => useJob.getState().job;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  function clear() {
    clearTimeout(timeout);
    useJob.setState({ job: null });
  }
  function schedule(job: Job) {
    clearTimeout(timeout);
    if (running(job)) timeout = setTimeout(() => void poll(job), 2000);
  }
  function update(job: Job, status: Status) {
    if (current() !== job || !running(job)) return;
    const next = { ...job, ...status, reconnecting: false };
    useJob.setState({ job: next });
    schedule(next);
  }
  async function poll(job: Job) {
    if (!job.jobId || current() !== job) return;
    try {
      const status = await api.exportStatus(job.projectId, job.jobId);
      // An SSE event may have replaced this snapshot while the GET was in flight.
      update(job, status);
    } catch (error) {
      if (current() !== job) return;
      if (error instanceof api.ApiError && error.status === 404) {
        update(job, {
          phase: 'error',
          progress: job.progress,
          error: 'Export status is no longer available. Check the exports folder.',
        });
        return;
      }
      const retry = { ...job, reconnecting: true };
      useJob.setState({ job: retry });
      schedule(retry);
    }
  }
  function receive(projectId: string, event: Extract<ServerEvent, { type: 'export' }>) {
    const job = current();
    if (job?.projectId === projectId && job.jobId === event.jobId) update(job, event);
  }
  async function start(project: Project, options?: api.ExportOptions) {
    const format = options?.format ?? 'mp4';
    const quality = options?.quality;
    const fromFrame = options?.fromFrame;
    const toFrame = options?.toFrame;
    const pending: Job = {
      projectId: project.id,
      name: project.name,
      revision: project.revision,
      format,
      ...(quality ? { quality } : {}),
      ...(fromFrame !== undefined ? { fromFrame } : {}),
      ...(toFrame !== undefined ? { toFrame } : {}),
      phase: 'queued',
      progress: 0,
    };
    useJob.setState({ job: pending });
    try {
      const { jobId } = await api.startExport(project.id, {
        expectedRevision: project.revision,
        requestId: newId('req'),
        format,
        ...(quality && quality !== 'standard' ? { quality } : {}),
        ...(fromFrame !== undefined ? { fromFrame } : {}),
        ...(toFrame !== undefined ? { toFrame } : {}),
      });
      if (current() !== pending) return;
      const job = { ...pending, jobId };
      useJob.setState({ job });
      // The server may publish queued, bundling or even completion before POST returns.
      void poll(job);
    } catch (error) {
      if (current() === pending) clear();
      throw error;
    }
  }
  return { useJob, receive, start, clear, busy: () => running(current()) };
}
