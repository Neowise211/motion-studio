import { type Asset, type Command, createProject, type Project } from '@motion-studio/core';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AssetBin } from './AssetBin';
import { Library } from './Library';

const { dispatch, select, subscribe, importAssetMock } = vi.hoisted(() => ({
  dispatch: vi.fn(async (_commands: Command[], _label: string) => ({ ok: true as const })),
  select: vi.fn(),
  subscribe: vi.fn((_listener: () => void) => vi.fn()),
  importAssetMock: vi.fn(),
}));

vi.mock('../state/store', () => {
  const state = () => ({ project: current(), dispatch, select });
  return {
    playhead: { frame: 45 },
    useEditor: Object.assign((selector: (s: ReturnType<typeof state>) => unknown) => selector(state()), {
      getState: state,
      subscribe,
    }),
  };
});

vi.mock('./importAsset', () => ({
  importAsset: importAssetMock,
}));

const SHA = 'b'.repeat(64);
const baseProject = createProject({ name: 'Asset Bin', preset: '16:9' });
const imageAsset: Asset = {
  id: 'ast_cover',
  name: 'hero-cover.png',
  kind: 'image',
  sha256: SHA,
  mime: 'image/png',
  length: null,
  width: 1920,
  height: 1080,
};
const videoAsset: Asset = {
  id: 'ast_demo',
  name: 'product-demo.mp4',
  kind: 'video',
  sha256: SHA,
  mime: 'video/mp4',
  length: 1350,
  width: 1920,
  height: 1080,
};
const audioAsset: Asset = {
  id: 'ast_track',
  name: 'bg-music.wav',
  kind: 'audio',
  sha256: SHA,
  mime: 'audio/wav',
  length: 900,
};

const videoTrack = baseProject.tracks.find((t) => t.kind === 'video');
if (!videoTrack) throw new Error('Missing video track');

const populatedProject: Project = {
  ...baseProject,
  assets: {
    [imageAsset.id]: imageAsset,
    [videoAsset.id]: videoAsset,
    [audioAsset.id]: audioAsset,
  },
  clips: {
    clip_a: {
      id: 'clip_a',
      kind: 'video',
      assetId: videoAsset.id,
      trackId: videoTrack.id,
      start: 0,
      length: 60,
      in: 0,
      values: {},
      keys: {},
    },
    clip_b: {
      id: 'clip_b',
      kind: 'video',
      assetId: videoAsset.id,
      trackId: videoTrack.id,
      start: 60,
      length: 60,
      in: 0,
      values: {},
      keys: {},
    },
  },
};

const current = vi.fn<() => Project>(() => populatedProject);

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  current.mockReturnValue(populatedProject);
});

describe('AssetBin', () => {
  it('renders image thumbnails, video/audio badges, metadata, and usage pills', () => {
    render(<AssetBin />);

    const img = screen.getByRole('img', { name: 'hero-cover.png' });
    expect(img.getAttribute('src')).toBe(`/api/projects/${populatedProject.id}/assets/${imageAsset.id}`);

    const videoCard = screen.getByText('product-demo.mp4').closest('article');
    expect(videoCard).not.toBeNull();
    expect(within(videoCard as HTMLElement).getByText('1920×1080')).toBeTruthy();
    expect(within(videoCard as HTMLElement).getByText('45.0s')).toBeTruthy();
    expect(within(videoCard as HTMLElement).getByText('Used 2×')).toBeTruthy();

    const imageCard = screen.getByText('hero-cover.png').closest('article');
    expect(within(imageCard as HTMLElement).getByText('Unused')).toBeTruthy();

    const audioCard = screen.getByText('bg-music.wav').closest('article');
    expect(within(audioCard as HTMLElement).getByText('30.0s')).toBeTruthy();
    expect(within(audioCard as HTMLElement).getByText('Unused')).toBeTruthy();
  });

  it('falls back gracefully when an image thumbnail fails to load', () => {
    render(<AssetBin />);
    const img = screen.getByRole('img', { name: 'hero-cover.png' });
    fireEvent.error(img);
    expect(screen.queryByRole('img', { name: 'hero-cover.png' })).toBeNull();
  });

  it('filters assets by kind pills and search query, and clears filters', () => {
    render(<AssetBin />);

    fireEvent.click(screen.getByRole('button', { name: /Images/i }));
    expect(screen.getByText('hero-cover.png')).toBeTruthy();
    expect(screen.queryByText('product-demo.mp4')).toBeNull();
    expect(screen.queryByText('bg-music.wav')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /^All/i }));
    const search = screen.getByRole('searchbox', { name: 'Search assets' });
    fireEvent.change(search, { target: { value: 'bg-music' } });
    expect(screen.getByText('bg-music.wav')).toBeTruthy();
    expect(screen.queryByText('hero-cover.png')).toBeNull();

    fireEvent.change(search, { target: { value: 'does-not-exist' } });
    expect(screen.getByText('No matching assets.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(screen.getByText('hero-cover.png')).toBeTruthy();
    expect(screen.getByText('product-demo.mp4')).toBeTruthy();
    expect(screen.getByText('bg-music.wav')).toBeTruthy();
  });

  it('shows empty state when project has no assets', () => {
    current.mockReturnValue(baseProject);
    render(<AssetBin />);
    expect(screen.getByRole('status').textContent).toContain('No media assets yet');
  });

  it('shows dropzone overlay for dragged files and calls importAsset on drop', async () => {
    importAssetMock.mockResolvedValueOnce(imageAsset);
    const { container } = render(<AssetBin />);
    const bin = container.querySelector('.asset-bin') as HTMLElement;

    const nonFileTransfer = { types: ['text/plain'], files: [] };
    fireEvent.dragEnter(bin, { dataTransfer: nonFileTransfer });
    expect(screen.queryByRole('status')).toBeNull();

    const droppedFile = new File(['png-bytes'], 'drop.png', { type: 'image/png' });
    const fileTransfer = { types: ['Files'], files: [droppedFile], dropEffect: 'none' };
    fireEvent.dragEnter(bin, { dataTransfer: fileTransfer });
    expect(screen.getByRole('status').textContent).toContain('Drop PNG, JPG, WebP, MP4, MP3, WAV, M4A');

    fireEvent.drop(bin, { dataTransfer: fileTransfer });
    await waitFor(() => expect(importAssetMock).toHaveBeenCalledWith(populatedProject.id, droppedFile));
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('reports unsupported dropped file types inline without calling importAsset', async () => {
    const { container } = render(<AssetBin />);
    const bin = container.querySelector('.asset-bin') as HTMLElement;
    const badFile = new File(['hello'], 'notes.txt', { type: 'text/plain' });

    fireEvent.drop(bin, { dataTransfer: { types: ['Files'], files: [badFile] } });
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toContain('Unsupported file type: notes.txt'),
    );
    expect(importAssetMock).not.toHaveBeenCalled();
  });

  it('inserts an asset at playhead via dispatch and selects the created clip', async () => {
    render(<AssetBin />);
    const audioCard = screen.getByText('bg-music.wav').closest('article') as HTMLElement;
    fireEvent.click(within(audioCard).getByRole('button', { name: 'Add at Playhead' }));

    expect(dispatch).toHaveBeenCalledOnce();
    expect(dispatch).toHaveBeenCalledWith(
      [
        {
          op: 'clip.add',
          clip: expect.objectContaining({
            kind: 'audio',
            assetId: audioAsset.id,
            start: 45,
            length: 900,
            trackId: populatedProject.tracks[2]?.id,
          }),
        },
      ],
      'Add clip',
    );
    await waitFor(() => expect(select).toHaveBeenCalledOnce());
  });

  it('mounts AssetBin inside Library when switching to the Assets tab', () => {
    render(<Library />);
    expect(screen.getByRole('searchbox', { name: 'Search templates' })).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: 'Assets' }));
    expect(screen.getByRole('searchbox', { name: 'Search assets' })).toBeTruthy();
    expect(screen.getByText('hero-cover.png')).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: 'Templates' }));
    expect(screen.getByRole('searchbox', { name: 'Search templates' })).toBeTruthy();
  });
});
