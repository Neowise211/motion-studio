import { channelValueAt, ProjectSchema, undo } from '@motion-studio/core';
import { expect, it } from 'vitest';
import { apply, projectWithVideo, titleClip } from '../../../tests/acceptance/helpers';

it.each(['rotateX', 'rotateY'] as const)(
  'defaults %s to zero on legacy clips and restores the original keys on undo',
  (channel) => {
    const state = projectWithVideo();
    const title = titleClip(state.project, 'clip_title', 0);
    const before = apply(state, [{ op: 'clip.add', clip: title }]);
    expect(ProjectSchema.parse(before.project)).toEqual(before.project);
    expect(channelValueAt(title, channel, 0)).toBe(0);
    const after = apply(before, [
      { op: 'key.set', id: title.id, channel, key: { at: 0, value: 45, ease: 'linear' } },
    ]);
    expect(after.project.clips[title.id]?.keys[channel]?.[0]?.value).toBe(45);
    const result = undo(after, {
      projectId: after.project.id,
      expectedRevision: after.project.revision,
      requestId: 'req_undo',
    });
    if (!result.ok) throw Error(result.error.message);
    expect(result.value.state.project.clips).toEqual(before.project.clips);
  },
);
