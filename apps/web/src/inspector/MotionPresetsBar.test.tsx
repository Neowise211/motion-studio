import {
  BUILTIN_CATALOG,
  buildMotionPresetCommands,
  type MotionClip,
  materializeProps,
} from '@motion-studio/core';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MotionPresetsBar } from './MotionPresetsBar';

const { dispatch } = vi.hoisted(() => ({
  dispatch: vi.fn<
    (commands: ReturnType<typeof buildMotionPresetCommands>, label?: string) => Promise<{ ok: boolean }>
  >(async () => ({ ok: true })),
}));

vi.mock('../state/store', () => ({
  useEditor: Object.assign(() => undefined, {
    getState: () => ({ dispatch }),
  }),
}));

const sampleClip: MotionClip = {
  id: 'clip_card',
  trackId: 'trk_overlay',
  kind: 'motion',
  start: 30,
  in: 10,
  length: 60,
  designDurationInFrames: 90,
  component: { type: 'builtin', id: 'title' },
  props: materializeProps(BUILTIN_CATALOG.title.fields),
  values: {},
  keys: {},
};

afterEach(() => {
  cleanup();
  dispatch.mockClear();
});

describe('MotionPresetsBar', () => {
  it('renders the curated 1-click preset pills', () => {
    render(<MotionPresetsBar clip={sampleClip} />);
    const group = screen.getByRole('group', { name: 'Motion Presets' });
    expect(group).toBeTruthy();
    for (const label of ['Pop In', 'Slide Up', 'Elastic Drop', '3D Flip', 'Float', 'Fade Out', 'Push In']) {
      expect(screen.getByRole('button', { name: label })).toBeTruthy();
    }
  });

  it('dispatches validated key.set commands matching the selected preset in one undoable batch', () => {
    render(<MotionPresetsBar clip={sampleClip} />);
    fireEvent.click(screen.getByRole('button', { name: 'Pop In' }));
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(dispatch).toHaveBeenCalledWith(buildMotionPresetCommands(sampleClip, 'heroPopIn'), 'Apply Pop In');
  });

  it('respects clip.in and clip.length for exit presets', () => {
    render(<MotionPresetsBar clip={sampleClip} />);
    fireEvent.click(screen.getByRole('button', { name: 'Fade Out' }));
    expect(dispatch).toHaveBeenCalledTimes(1);
    const call = dispatch.mock.calls[0];
    expect(call).toBeDefined();
    const [commands, label] = call ?? [[], ''];
    expect(label).toBe('Apply Fade Out');
    expect(commands).toHaveLength(2);
    expect(commands.every((c) => c.op === 'key.set' && c.key.at >= 10 && c.key.at <= 69)).toBe(true);
  });
});
