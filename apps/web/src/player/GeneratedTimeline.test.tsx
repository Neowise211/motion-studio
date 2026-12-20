import { createProject, simulate } from '@motion-studio/core';
import { TimelineComposition } from '@motion-studio/motion';
import { compileDefinition } from '@motion-studio/sandbox';
import { Thumbnail } from '@remotion/player';
import { render } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

// Two valid clips cannot reach the production node cap alone. Lower only
// the aggregate limit so budget sharing is observable without timing races.
vi.mock('@motion-studio/core', async (importOriginal) => {
  const core = await importOriginal<typeof import('@motion-studio/core')>();
  return { ...core, SCENE_LIMITS: { ...core.SCENE_LIMITS, maxNodesPerFrame: 3 } };
});

it('shares a QuickJS budget across a fade, resets it next frame and isolates a guest failure', async () => {
  const source = `export default function Sample({frame}) {
  if (frame === 4) throw new Error("guest");
  return frame === 2 || frame === 17
    ? <div><span>{"scene " + frame}</span></div>
    : <span>{"scene " + frame}</span>;
 }`;
  const compiled = compileDefinition(source);
  if (!compiled.ok) throw Error('Sample did not compile');
  const base = createProject({ preset: '16:9', name: 'Budget' });
  const clip = {
    kind: 'motion',
    trackId: 'trk_scene',
    length: 20,
    in: 0,
    keys: {},
    values: {},
    designDurationInFrames: 20,
    props: {},
    component: { type: 'generated', id: 'cmp_sample' },
  } as const;
  const result = simulate(
    base,
    [
      { op: 'track.add', id: clip.trackId, kind: 'overlay', name: 'Scene' },
      { op: 'motion.define', id: 'cmp_sample', name: 'Sample', source, fields: {} },
      { op: 'clip.add', clip: { ...clip, id: 'clip_left', start: 0 } },
      { op: 'clip.add', clip: { ...clip, id: 'clip_right', start: 15 } },
      {
        op: 'transition.set',
        transition: { id: 'trn_fade', kind: 'fade', left: 'clip_left', right: 'clip_right', frames: 5 },
      },
    ],
    { cmp_sample: { compiled: compiled.value.compiled } },
  );
  if (!result.ok) throw Error(result.error.message);
  const { project } = result.value;
  const at = (frame: number) => (
    <Thumbnail
      noSuspense
      component={TimelineComposition}
      inputProps={{ project, assetUrls: {} }}
      compositionWidth={project.width}
      compositionHeight={project.height}
      durationInFrames={35}
      fps={project.fps}
      frameToDisplay={frame}
    />
  );
  const view = render(at(14));
  await view.findByText('scene 14');
  view.rerender(at(16));
  expect(view.container.textContent).toBe('scene 16scene 1');
  view.rerender(at(17));
  expect(view.container.textContent).toBe('scene 17Generated clips exceeded the frame budget.');
  view.rerender(at(18));
  expect(view.container.textContent).toBe('scene 18scene 3');
  view.rerender(at(19));
  // Guest exceptions keep their message and first scene.js stack line (lane G2).
  expect(view.container.textContent).toMatch(/^scene 19guest\s+at Sample \(scene\.js:\d+:\d+\)$/);
  view.rerender(at(20));
  expect(view.container.textContent).toBe('scene 5');
  view.unmount();
});
