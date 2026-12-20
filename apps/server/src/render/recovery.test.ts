import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createProject } from '@motion-studio/core';
import { expect, it, vi } from 'vitest';
import { RenderEngine } from './engine';

const renderer = vi.hoisted(() => ({
  makeCancelSignal: () => ({}),
  openBrowser: vi.fn(),
  selectComposition: vi.fn(),
  renderStill: vi.fn(),
  renderMedia: vi.fn(),
}));
vi.mock('@remotion/renderer', () => renderer);
vi.mock('@remotion/bundler', () => ({ bundle: () => mkdtemp(join(tmpdir(), 'bundle-')) }));

it.each(['still selection', 'video selection', 'still', 'video'])(
  'replaces disconnected Chrome after a failure during %s',
  async (stage) => {
    const engine = new RenderEngine();
    const project = createProject({ name: 'Recovery', preset: '9:16' });
    const first = { close: vi.fn().mockResolvedValue(undefined) };
    const next = { close: vi.fn().mockResolvedValue(undefined) };
    renderer.openBrowser.mockResolvedValueOnce(first).mockResolvedValueOnce(next);
    const failure = new Error('disconnected');
    const operation = stage.endsWith('selection')
      ? renderer.selectComposition
      : stage === 'still'
        ? renderer.renderStill
        : renderer.renderMedia;
    operation.mockRejectedValueOnce(failure);
    const video = () => engine.video(project, {}, 'result.mp4', vi.fn());
    try {
      await expect(stage.startsWith('still') ? engine.still(project, {}, 0, 1) : video()).rejects.toBe(
        failure,
      );
      expect(first.close).toHaveBeenCalledOnce();
      await video();
      expect(renderer.renderMedia).toHaveBeenLastCalledWith(
        expect.objectContaining({ puppeteerInstance: next }),
      );
      await video();
      expect(renderer.renderMedia).toHaveBeenLastCalledWith(
        expect.objectContaining({ puppeteerInstance: next }),
      );
    } finally {
      await engine.close();
    }
  },
);
