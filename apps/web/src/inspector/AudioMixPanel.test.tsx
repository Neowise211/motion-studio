// @vitest-environment jsdom
import { createProject, type MediaClip, type Project } from '@motion-studio/core';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AudioFields } from './AudioFields';

const { dispatch } = vi.hoisted(() => ({ dispatch: vi.fn(async () => ({ ok: true })) }));

let activeProject: Project;

vi.mock('../state/store', async () => {
  const state = () => ({ project: activeProject, dispatch });
  return {
    useEditor: Object.assign((selector: (s: ReturnType<typeof state>) => unknown) => selector(state()), {
      getState: state,
    }),
  };
});

function setupFixture(): { musicClip: MediaClip; musicTrackId: string; voiceTrackId: string } {
  const base = createProject({ name: 'Audio Mix UI', preset: '16:9', id: 'prj_ui' });
  const musicTrackId = base.tracks.find((t) => t.kind === 'audio')?.id ?? 'trk_music';
  const voiceTrackId = 'trk_voice';

  const musicClip: MediaClip = {
    id: 'clip_music',
    trackId: musicTrackId,
    kind: 'audio',
    assetId: 'ast_music',
    start: 0,
    in: 30,
    length: 300,
    values: { volume: 0.8 },
    keys: {},
  };
  const voiceClip: MediaClip = {
    id: 'clip_voice',
    trackId: voiceTrackId,
    kind: 'audio',
    assetId: 'ast_voice',
    start: 60,
    in: 0,
    length: 60,
    values: {},
    keys: {},
  };

  activeProject = {
    ...base,
    tracks: [
      ...base.tracks,
      { id: voiceTrackId, kind: 'audio', name: 'Voice', locked: false, muted: false, hidden: false },
    ],
    clips: {
      [musicClip.id]: musicClip,
      [voiceClip.id]: voiceClip,
    },
  };

  return { musicClip, musicTrackId, voiceTrackId };
}

afterEach(() => {
  cleanup();
  dispatch.mockClear();
});

describe('AudioMixPanel', () => {
  it('applies quick fade presets and clears fades through commands', () => {
    const { musicClip } = setupFixture();
    render(<AudioFields clip={musicClip} fps={30} />);

    fireEvent.click(screen.getByRole('button', { name: '0.5s Fade In/Out' }));
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(dispatch).toHaveBeenLastCalledWith(
      [
        { op: 'clip.value', id: musicClip.id, channel: 'volume', value: 0.8 },
        { op: 'key.set', id: musicClip.id, channel: 'volume', key: { at: 30, value: 0, ease: 'linear' } },
        { op: 'key.set', id: musicClip.id, channel: 'volume', key: { at: 45, value: 0.8, ease: 'linear' } },
        { op: 'key.set', id: musicClip.id, channel: 'volume', key: { at: 314, value: 0.8, ease: 'linear' } },
        { op: 'key.set', id: musicClip.id, channel: 'volume', key: { at: 329, value: 0, ease: 'linear' } },
      ],
      'Apply 0.5s fade',
    );

    fireEvent.click(screen.getByRole('button', { name: '1.0s Cinematic Fade' }));
    expect(dispatch).toHaveBeenCalledTimes(2);
    const cinematicCalls = dispatch.mock.calls[1] as unknown as [
      Array<{ op: string; key?: { at: number } }>,
      string,
    ];
    expect(cinematicCalls[0].filter((c) => c.op === 'key.set').map((c) => c.key?.at)).toEqual([
      30, 60, 299, 329,
    ]);

    // Clear fades when keys exist.
    cleanup();
    const keyedClip: MediaClip = {
      ...musicClip,
      keys: {
        volume: [
          { at: 30, value: 0, ease: 'linear' },
          { at: 60, value: 0.8, ease: 'linear' },
        ],
      },
    };
    render(<AudioFields clip={keyedClip} fps={30} />);
    fireEvent.click(screen.getByRole('button', { name: 'Clear Fades' }));
    expect(dispatch).toHaveBeenLastCalledWith(
      [
        { op: 'key.remove', id: musicClip.id, channel: 'volume', at: 30 },
        { op: 'key.remove', id: musicClip.id, channel: 'volume', at: 60 },
        { op: 'clip.value', id: musicClip.id, channel: 'volume', value: 0.8 },
      ],
      'Clear fades',
    );
  });

  it('auto-ducks under the selected voice track with the chosen duck depth', () => {
    const { musicClip, voiceTrackId } = setupFixture();
    render(<AudioFields clip={musicClip} fps={30} />);

    const select = screen.getByLabelText('Auto-Duck Under Voice Track') as HTMLSelectElement;
    expect(select.value).toBe(voiceTrackId);

    fireEvent.change(screen.getByLabelText(/Duck depth/i), { target: { value: '0.15' } });
    expect(screen.getByText('15%')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Apply Auto-Duck' }));
    expect(dispatch).toHaveBeenCalledWith(
      [
        { op: 'key.set', id: musicClip.id, channel: 'volume', key: { at: 82, value: 0.8, ease: 'linear' } },
        { op: 'key.set', id: musicClip.id, channel: 'volume', key: { at: 90, value: 0.15, ease: 'linear' } },
        { op: 'key.set', id: musicClip.id, channel: 'volume', key: { at: 149, value: 0.15, ease: 'linear' } },
        { op: 'key.set', id: musicClip.id, channel: 'volume', key: { at: 161, value: 0.8, ease: 'linear' } },
      ],
      'Auto-duck audio',
    );
  });

  it('toggles solo on the clip track via track.update commands', () => {
    const { musicClip, voiceTrackId } = setupFixture();
    render(<AudioFields clip={musicClip} fps={30} />);

    const soloBtn = screen.getByRole('button', { name: 'Solo Track' });
    expect(soloBtn.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(soloBtn);
    expect(dispatch).toHaveBeenCalledWith(
      [{ op: 'track.update', id: voiceTrackId, muted: true }],
      'Solo track',
    );

    // Render with the voice track already muted to verify unsolo.
    cleanup();
    activeProject = {
      ...activeProject,
      tracks: activeProject.tracks.map((t) => (t.id === voiceTrackId ? { ...t, muted: true } : t)),
    };
    render(<AudioFields clip={musicClip} fps={30} />);
    const soloedBtn = screen.getByRole('button', { name: 'Soloed' });
    expect(soloedBtn.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(soloedBtn);
    expect(dispatch).toHaveBeenLastCalledWith(
      [{ op: 'track.update', id: voiceTrackId, muted: false }],
      'Unsolo track',
    );
  });

  it('disables auto-duck and solo controls when there is only one audio track', () => {
    const { musicClip } = setupFixture();
    activeProject = {
      ...activeProject,
      tracks: activeProject.tracks.filter((t) => t.id !== 'trk_voice'),
      clips: { [musicClip.id]: musicClip },
    };
    render(<AudioFields clip={musicClip} fps={30} />);

    expect((screen.getByRole('button', { name: 'Apply Auto-Duck' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect((screen.getByRole('button', { name: 'Solo Track' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/Add another audio track/i)).toBeTruthy();
  });
});
