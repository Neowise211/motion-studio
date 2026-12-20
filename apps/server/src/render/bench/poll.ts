import { ServerEventSchema } from '@motion-studio/core';
import { z } from 'zod';

type Response = { statusCode: number; body: string };

function read(response: Response, step: string): unknown {
  if (response.statusCode !== 200) {
    throw new Error(`Export ${step} failed (HTTP ${response.statusCode}): ${response.body}`);
  }
  return JSON.parse(response.body);
}

export async function waitForExport(start: Response, poll: (jobId: string) => Promise<Response>) {
  const { jobId } = z.object({ jobId: z.string().min(1) }).parse(read(start, 'start'));
  const deadline = Date.now() + 30 * 60_000;
  let firstRender = 0;
  let firstEta: number | undefined;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 250));
    const status = ServerEventSchema.parse(read(await poll(jobId), 'status'));
    if (status.type !== 'export' || status.jobId !== jobId) throw new Error('Unexpected export status');
    if (status.phase === 'rendering' && !firstRender) firstRender = Date.now();
    firstEta ??= status.etaSeconds;
    if (status.phase === 'error' || status.phase === 'cancelled') {
      throw new Error(`Export ended as ${status.phase}`);
    }
    if (status.phase === 'done') {
      if (!status.outputPath) throw new Error('Missing export output path');
      return { outputPath: status.outputPath, firstRender, firstEta };
    }
  }
  throw new Error('Export timed out after 30 minutes');
}
