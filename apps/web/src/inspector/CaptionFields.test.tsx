import { type CaptionClip, createProject, simulate } from '@motion-studio/core';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Inspector } from './Inspector';

const { dispatch, select } = vi.hoisted(() => ({
  dispatch: vi.fn(async () => ({ ok: true })),
  select: vi.fn(),
}));

const baseProject = createProject({ name: 'Caption Inspector', preset: '9:16' });
const captionTrack = baseProject.tracks.find((t) => t.kind === 'caption');
if (!captionTrack) throw new Error('missing caption track');

const captionClip: CaptionClip = {
  id: 'clip_cap1',
  trackId: captionTrack.id,
  kind: 'caption',
  start: 15,
  length: 60,
  in: 0,
  values: {},
  keys: {},
  text: 'Hello vertical video',
};

const fixture = { ...baseProject, clips: { [captionClip.id]: captionClip } };
const current = vi.fn(() => fixture);
const selection = vi.fn(() => [captionClip.id]);

vi.mock('../state/store', async (importOriginal) => {
  const { playhead } = await importOriginal<typeof import('../state/store')>();
  const state = () => ({ project: current(), selection: selection(), dispatch, select });
  return {
    playhead,
    useEditor: Object.assign((selector: (s: ReturnType<typeof state>) => unknown) => selector(state()), {
      getState: state,
    }),
  };
});

afterEach(() => {
  current.mockReturnValue(fixture);
  selection.mockReturnValue([captionClip.id]);
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
  dispatch.mockClear();
  select.mockClear();
});

describe('CaptionFields in Inspector', () => {
  it('edits caption text through debounced caption.text commands', async () => {
    vi.useFakeTimers();
    render(<Inspector />);
    const textarea = screen.getByLabelText('Caption text') as HTMLTextAreaElement;
    expect(textarea.value).toBe('Hello vertical video');

    fireEvent.change(textarea, { target: { value: 'Updated line' } });
    expect(dispatch).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(dispatch).toHaveBeenCalledWith(
      [{ op: 'caption.text', id: captionClip.id, text: 'Updated line' }],
      'Edit caption',
    );
  });

  it('converts a caption clip to a styled captionCard motion clip in a valid undoable batch', async () => {
    render(<Inspector />);
    fireEvent.change(screen.getByLabelText('Caption text'), { target: { value: 'Punchy hook' } });
    fireEvent.change(screen.getByLabelText('Style'), { target: { value: 'kineticPop' } });
    fireEvent.change(screen.getByLabelText('Position'), { target: { value: 'center' } });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Convert to Caption Card' }));
    });

    expect(dispatch).toHaveBeenCalledTimes(1);
    const [commands, label] = dispatch.mock.calls[0] as unknown as [Parameters<typeof simulate>[1], string];
    expect(label).toBe('Convert caption to card');
    const simulated = simulate(fixture, commands);
    expect(simulated.ok).toBe(true);
    if (!simulated.ok) return;

    const clips = Object.values(simulated.value.project.clips);
    expect(clips).toHaveLength(1);
    expect(clips[0]).toMatchObject({
      kind: 'motion',
      start: captionClip.start,
      length: captionClip.length,
      component: { type: 'template', id: 'captionCard' },
      props: {
        text: 'Punchy hook',
        style: 'kineticPop',
        position: 'center',
      },
    });
    expect(select).toHaveBeenCalledWith([clips[0]?.id]);
  });

  it('imports pasted SRT subtitles through buildImportSubtitlesCommands', async () => {
    render(<Inspector />);
    const srt = [
      '1',
      '00:00:00,000 --> 00:00:01,500',
      'Line one',
      '',
      '2',
      '00:00:02,000 --> 00:00:03,000',
      'Line two',
    ].join('\n');
    fireEvent.change(screen.getByLabelText('Import SRT / VTT'), { target: { value: srt } });
    expect(screen.getByText('2 cues ready to import')).toBeTruthy();

    fireEvent.click(screen.getByLabelText('Replace existing captions'));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Import subtitles' }));
    });

    expect(dispatch).toHaveBeenCalledTimes(1);
    const [commands, label] = dispatch.mock.calls[0] as unknown as [Parameters<typeof simulate>[1], string];
    expect(label).toBe('Import subtitles');
    const simulated = simulate(fixture, commands);
    expect(simulated.ok).toBe(true);
    if (!simulated.ok) return;
    expect(
      Object.values(simulated.value.project.clips).map((c) => (c.kind === 'caption' ? c.text : '')),
    ).toEqual(['Line one', 'Line two']);
  });

  it('exports project captions as .srt and .vtt downloads', () => {
    const createObjectURL = vi.fn(() => 'blob:captions');
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', { value: createObjectURL, configurable: true });
    Object.defineProperty(URL, 'revokeObjectURL', { value: revokeObjectURL, configurable: true });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    render(<Inspector />);
    fireEvent.click(screen.getByRole('button', { name: 'Export .srt' }));
    fireEvent.click(screen.getByRole('button', { name: 'Export .vtt' }));

    expect(createObjectURL).toHaveBeenCalledTimes(2);
    expect(revokeObjectURL).toHaveBeenCalledTimes(2);
    expect(clickSpy).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('status').textContent).toBe('Exported captions.vtt.');
  });
});
