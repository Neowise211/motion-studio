import { describe, expect, it } from 'vitest';
import { BatchSchema, CommandSchema } from './commands';
import { FieldSchema, materializeProps, schemaFor } from './fields';
import { ProjectSchema } from './model';
import { channelValueAt, projectDuration, sourceFrameAt } from './time';
import { createProject } from './writer';

describe('createProject', () => {
  it('builds a valid 9:16 project with one track of each kind', () => {
    const p = createProject({ name: 'Reel', preset: '9:16' });
    expect(ProjectSchema.parse(p)).toEqual(p);
    expect([p.width, p.height]).toEqual([1080, 1920]);
    expect(p.tracks.map((t) => t.kind)).toEqual(['video', 'overlay', 'audio', 'caption']);
    expect(p.revision).toBe(0);
  });
  it('uses 1920x1080 for 16:9', () => {
    const p = createProject({ name: 'Launch', preset: '16:9' });
    expect([p.width, p.height]).toEqual([1920, 1080]);
  });
});

describe('time', () => {
  it('samples the source clock', () => {
    expect(sourceFrameAt({ start: 100, in: 40 }, 110)).toBe(50);
    expect(projectDuration({ clips: {} })).toBe(1);
  });
  it('holds end values and eases between keys', () => {
    const clip = {
      values: {},
      keys: {
        opacity: [
          { at: 0, value: 0, ease: 'linear' as const },
          { at: 10, value: 1, ease: 'linear' as const },
        ],
      },
    };
    expect(channelValueAt(clip, 'opacity', -5)).toBe(0);
    expect(channelValueAt(clip, 'opacity', 5)).toBeCloseTo(0.5);
    expect(channelValueAt(clip, 'opacity', 50)).toBe(1);
    expect(channelValueAt({ values: {}, keys: {} }, 'scale', 3)).toBe(1);
  });
});

describe('fields', () => {
  const fields = {
    title: { type: 'text' as const, default: 'Hello', maxLength: 50, multiline: false },
    color: { type: 'color' as const, default: '#ffffff' },
  };
  it('materializes defaults and validates strictly', () => {
    const props = materializeProps(fields, { title: 'Hi' });
    expect(props).toEqual({ title: 'Hi', color: '#ffffff' });
    expect(schemaFor(fields).safeParse(props).success).toBe(true);
    expect(schemaFor(fields).safeParse({ ...props, color: 'red' }).success).toBe(false);
  });
  it('keeps unknown props so the strict parse rejects them', () => {
    const props = materializeProps(fields, { title: 'Hi', extra: 1 });
    expect(props.extra).toBe(1);
    expect(schemaFor(fields).safeParse(props).success).toBe(false);
  });
  it('rejects a text default longer than its maxLength', () => {
    expect(FieldSchema.safeParse({ type: 'text', default: 'abc', maxLength: 1 }).success).toBe(false);
  });
});

describe('commands', () => {
  it('rejects unknown ops and extra keys', () => {
    expect(CommandSchema.safeParse({ op: 'clip.delete', id: 'clip_a' }).success).toBe(false);
    expect(CommandSchema.safeParse({ op: 'clip.remove', id: 'clip_a', x: 1 }).success).toBe(false);
    expect(CommandSchema.safeParse({ op: 'clip.remove', id: 'clip_a' }).success).toBe(true);
  });
  it('requires a non-empty batch with a request id', () => {
    const base = { projectId: 'prj_a', expectedRevision: 0, requestId: 'req_1' };
    expect(BatchSchema.safeParse({ ...base, commands: [] }).success).toBe(false);
    expect(BatchSchema.safeParse({ ...base, commands: [{ op: 'project.rename', name: 'x' }] }).success).toBe(
      true,
    );
  });
});
