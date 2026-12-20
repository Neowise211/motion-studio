import { afterEach, expect, it, vi } from 'vitest';
import { waitForExport } from './poll';

const start = { statusCode: 200, body: JSON.stringify({ jobId: 'job' }) };
const failed = { statusCode: 500, body: 'failed' };
const invalid = { statusCode: 200, body: '{}' };

afterEach(() => {
  vi.useRealTimers();
});

it.each([failed, invalid])('rejects a bad start before polling', async (response) => {
  const poll = vi.fn();
  await expect(waitForExport(response, poll)).rejects.toThrow();
  expect(poll).not.toHaveBeenCalled();
});

it.each([failed, invalid])('rejects a bad status immediately', async (response) => {
  vi.useFakeTimers();
  const poll = vi.fn().mockResolvedValue(response);
  const result = expect(waitForExport(start, poll)).rejects.toThrow();
  await vi.advanceTimersByTimeAsync(250);
  await result;
  expect(poll).toHaveBeenCalledOnce();
});

it('bounds polling even for a valid job stuck in the queue', async () => {
  vi.useFakeTimers();
  const result = expect(
    waitForExport(start, async () => {
      vi.setSystemTime(Date.now() + 30 * 60_000);
      return {
        statusCode: 200,
        body: JSON.stringify({ type: 'export', jobId: 'job', phase: 'queued', progress: 0 }),
      };
    }),
  ).rejects.toThrow('timed out');
  await vi.advanceTimersByTimeAsync(250);
  await result;
});
