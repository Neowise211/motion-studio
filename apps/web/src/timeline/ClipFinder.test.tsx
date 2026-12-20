// @vitest-environment jsdom
import {
  type CaptionClip,
  createProject,
  type MediaClip,
  type MotionClip,
  type Project,
} from '@motion-studio/core';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { EditorState } from '../state/store';
import { ClipFinder } from './ClipFinder';

const dispatch = vi.fn(async () => ({ ok: true }));
const select = vi.fn();
const seek = vi.fn();

function makeProject(): Project {
  const base = createProject({ name: 'Campaign', preset: '16:9', id: 'prj_ui1' });
  const videoTrack = base.tracks.find((t) => t.kind === 'video');
  const overlayTrack = base.tracks.find((t) => t.kind === 'overlay');
  const audioTrack = base.tracks.find((t) => t.kind === 'audio');
  const captionTrack = base.tracks.find((t) => t.kind === 'caption');
  if (!videoTrack || !overlayTrack || !audioTrack || !captionTrack) {
    throw new Error('missing default tracks');
  }

  const title: MotionClip = {
    id: 'clip_t1',
    kind: 'motion',
    trackId: videoTrack.id,
    start: 45,
    length: 90,
    in: 0,
    values: {},
    keys: {},
    component: { type: 'builtin', id: 'title' },
    props: {
      text: 'Spring Sale',
      subtitle: 'Big spring savings',
      color: '#ffffff',
      background: '#101014',
      align: 'center',
    },
    designDurationInFrames: 90,
  };

  const endCard: MotionClip = {
    id: 'clip_e1',
    kind: 'motion',
    trackId: overlayTrack.id,
    start: 150,
    length: 60,
    in: 0,
    values: {},
    keys: {},
    component: { type: 'builtin', id: 'endCard' },
    props: {
      headline: 'Shop the spring drop',
      cta: 'Explore',
      url: 'example.com',
      accent: '#6d8dff',
      background: '#101014',
    },
    designDurationInFrames: 60,
  };

  const caption: CaptionClip = {
    id: 'clip_c1',
    kind: 'caption',
    trackId: captionTrack.id,
    start: 15,
    length: 60,
    in: 0,
    values: {},
    keys: {},
    text: 'Spring arrives today',
  };

  const video: MediaClip = {
    id: 'clip_v1',
    kind: 'video',
    trackId: videoTrack.id,
    start: 0,
    length: 40,
    in: 0,
    values: {},
    keys: {},
    assetId: 'ast_vid1',
  };

  const audio: MediaClip = {
    id: 'clip_a1',
    kind: 'audio',
    trackId: audioTrack.id,
    start: 0,
    length: 180,
    in: 0,
    values: {},
    keys: {},
    assetId: 'ast_aud1',
  };

  return {
    ...base,
    assets: {
      ast_vid1: {
        id: 'ast_vid1',
        name: 'opening-broll.mp4',
        sha256: 'a'.repeat(64),
        mime: 'video/mp4',
        kind: 'video',
        length: 120,
      },
      ast_aud1: {
        id: 'ast_aud1',
        name: 'theme-track.wav',
        sha256: 'b'.repeat(64),
        mime: 'audio/wav',
        kind: 'audio',
        length: 300,
      },
    },
    clips: {
      [title.id]: title,
      [endCard.id]: endCard,
      [caption.id]: caption,
      [video.id]: video,
      [audio.id]: audio,
    },
  };
}

let currentProject: Project = makeProject();

vi.mock('../state/store', () => {
  const getState = () =>
    ({
      project: currentProject,
      selection: [],
      dispatch,
      select,
    }) as unknown as EditorState;
  return {
    useEditor: Object.assign((selector: (s: EditorState) => unknown) => selector(getState()), {
      getState,
    }),
    playhead: {
      frame: 0,
      seek: (frame: number) => seek(frame),
    },
  };
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  currentProject = makeProject();
});

it('toggles open, searches clips, filters by kind, selects and seeks on match click', () => {
  render(<ClipFinder />);

  // Collapsed by default
  expect(screen.queryByRole('dialog', { name: 'Find and Replace' })).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: 'Find & Replace' }));
  expect(screen.getByRole('dialog', { name: 'Find and Replace' })).toBeTruthy();

  // Filter pills
  fireEvent.click(screen.getByRole('button', { name: 'Audio' }));
  expect(screen.getByText('theme-track.wav')).toBeTruthy();
  expect(screen.queryByText('opening-broll.mp4')).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: 'Media' }));
  expect(screen.getByText('opening-broll.mp4')).toBeTruthy();
  expect(screen.queryByText('theme-track.wav')).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: 'Text' }));
  expect(screen.getByText(/Spring Sale/)).toBeTruthy();
  expect(screen.queryByText('opening-broll.mp4')).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: 'All' }));
  fireEvent.change(screen.getByLabelText('Search clips'), { target: { value: 'spring drop' } });
  expect(screen.queryByText(/Spring Sale/)).toBeNull();

  const matchBtn = screen.getByRole('button', { name: /Shop the spring drop/ });
  fireEvent.click(matchBtn);
  expect(select).toHaveBeenCalledWith(['clip_e1']);
  expect(seek).toHaveBeenCalledWith(150);
});

it('expands Replace Text, updates live count with Aa toggle, and dispatches Replace All', async () => {
  render(<ClipFinder />);
  fireEvent.click(screen.getByRole('button', { name: 'Find & Replace' }));
  fireEvent.click(screen.getByRole('button', { name: 'Replace Text' }));

  const findInput = screen.getByLabelText('Find text');
  const replaceInput = screen.getByLabelText('Replace with');
  const caseToggle = screen.getByRole('button', { name: 'Match case' });

  fireEvent.change(findInput, { target: { value: 'spring' } });
  fireEvent.change(replaceInput, { target: { value: 'summer' } });

  // Case-insensitive: c1 (1) + t1 (2: text + subtitle) + e1 (1) = 4 matches in 3 clips
  expect(screen.getByText('4 matches in 3 clips')).toBeTruthy();

  // Case-sensitive: t1 subtitle (1) + e1 headline (1) = 2 matches in 2 clips
  fireEvent.click(caseToggle);
  expect(screen.getByText('2 matches in 2 clips')).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: 'Replace All' }));
  await waitFor(() => {
    expect(dispatch).toHaveBeenCalledTimes(1);
  });
  expect(dispatch).toHaveBeenCalledWith(
    [
      { op: 'clip.props', id: 'clip_t1', patch: { subtitle: 'Big summer savings' } },
      { op: 'clip.props', id: 'clip_e1', patch: { headline: 'Shop the summer drop' } },
    ],
    'Replace "spring"',
  );
  await waitFor(() => {
    expect(screen.getByText('Replaced 2 matches in 2 clips')).toBeTruthy();
  });
});

it('shows locked track warnings and disables Replace All when nothing matches', () => {
  const captionTrack = currentProject.tracks.find((t) => t.kind === 'caption');
  if (!captionTrack) throw new Error('missing caption track');
  currentProject = {
    ...currentProject,
    tracks: currentProject.tracks.map((t) => (t.id === captionTrack.id ? { ...t, locked: true } : t)),
  };

  render(<ClipFinder />);
  fireEvent.click(screen.getByRole('button', { name: 'Find & Replace' }));
  fireEvent.click(screen.getByRole('button', { name: 'Replace Text' }));

  const replaceAll = screen.getByRole('button', { name: 'Replace All' }) as HTMLButtonElement;
  expect(replaceAll.disabled).toBe(true);

  fireEvent.change(screen.getByLabelText('Find text'), { target: { value: 'arrives' } });
  fireEvent.change(screen.getByLabelText('Replace with'), { target: { value: 'lands' } });

  expect(screen.getByText(/1 locked skipped/)).toBeTruthy();
  expect(replaceAll.disabled).toBe(true);
});

it('closes on Escape key', () => {
  render(<ClipFinder />);
  fireEvent.click(screen.getByRole('button', { name: 'Find & Replace' }));
  const dialog = screen.getByRole('dialog', { name: 'Find and Replace' });
  fireEvent.keyDown(dialog, { key: 'Escape' });
  expect(screen.queryByRole('dialog', { name: 'Find and Replace' })).toBeNull();
});
