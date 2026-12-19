// @vitest-environment jsdom
import { act, render, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { GeneratedClip } from './GeneratedClip';

const { delay, resume, ready, sample } = vi.hoisted(() => ({
  delay: vi.fn().mockReturnValueOnce(1).mockReturnValueOnce(2),
  resume: vi.fn(),
  ready: vi.fn(),
  sample: vi.fn(),
}));
vi.mock('remotion', () => ({
  delayRender: delay,
  continueRender: resume,
  useRemotionEnvironment: () => ({ isRendering: true }),
  Internals: { useTimelinePosition: () => 12 },
}));
vi.mock('@motion-studio/sandbox/runner', () => ({
  createCachedSceneRunner: async () => ({ beginFrame: vi.fn(), ready, render: sample }),
}));

it('holds an export frame during recovery and retries the same source frame before resuming', async () => {
  let resolve!: () => void;
  ready.mockReturnValue(
    new Promise<void>((done) => {
      resolve = done;
    }),
  );
  sample
    .mockReturnValueOnce({ ok: false, error: { message: 'recovering', recovering: true } })
    .mockReturnValueOnce({ ok: true, value: { type: 'div', props: {}, children: ['recovered'] } });
  const view = render(
    <GeneratedClip
      compiled="scene"
      assetUrls={{}}
      frame={4}
      duration={90}
      fps={30}
      width={1080}
      height={1920}
      props={{}}
    />,
  );
  await waitFor(() => expect(ready).toHaveBeenCalledOnce());
  expect(delay).toHaveBeenCalledTimes(2);
  expect(resume.mock.calls).toEqual([[1]]);
  expect(view.container.textContent).toBe('');
  await act(async () => resolve());
  expect(view.container.textContent).toBe('recovered');
  expect(sample.mock.calls[1]).toEqual(sample.mock.calls[0]);
  expect(sample.mock.calls[1]?.[1].frame).toBe(4);
  expect(resume.mock.calls).toEqual([[1], [2]]);
  view.unmount();
});
