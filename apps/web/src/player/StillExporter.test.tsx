import { createProject } from '@motion-studio/core';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StillExporter } from './StillExporter';

const framePreviewMock = vi.hoisted(() => vi.fn());
const playheadState = vi.hoisted(() => {
  const listeners = new Set<(frame: number) => void>();
  return {
    frame: 0,
    subscribe(listener: (frame: number) => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    set(next: number) {
      this.frame = next;
      for (const listener of listeners) listener(next);
    },
  };
});

vi.mock('../api/client', () => ({
  framePreview: framePreviewMock,
}));

vi.mock('../state/store', () => ({
  playhead: playheadState,
}));

describe('StillExporter', () => {
  const project = createProject({ name: 'Sample Launch', preset: '16:9' });
  const createObjectUrl = vi.fn(() => 'blob:still-preview');
  const revokeObjectUrl = vi.fn();

  beforeEach(() => {
    framePreviewMock.mockReset();
    createObjectUrl.mockClear();
    revokeObjectUrl.mockClear();
    playheadState.set(150);
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      writable: true,
      value: createObjectUrl,
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      writable: true,
      value: revokeObjectUrl,
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('opens the popover, updates crop guide overlays, and closes on Escape', () => {
    render(
      <section className="ms-preview">
        <div className="ms-preview-stage" data-testid="stage" />
        <div className="ms-transport">
          <StillExporter project={project} proposalId={null} width={1920} height={1080} fps={30} />
        </div>
      </section>,
    );

    const trigger = screen.getByRole('button', { name: 'Still' });
    expect(screen.queryByRole('dialog')).toBeNull();

    fireEvent.click(trigger);
    expect(screen.getByRole('dialog', { name: 'Still / Thumbnail Export' })).toBeTruthy();
    expect(screen.getByText('sample-launch-f150-00m05s.png')).toBeTruthy();
    expect(screen.queryByTestId('still-stage-overlay')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: '1:1 Square' }));
    expect(screen.getByText(/1080×1080/)).toBeTruthy();
    const overlay = screen.getByTestId('still-stage-overlay');
    expect(screen.getByTestId('stage').contains(overlay)).toBe(true);
    expect(screen.getByRole('img', { name: '1:1 crop guide overlay' })).toBeTruthy();
    expect(trigger.getAttribute('data-crop-active')).toBe('true');

    fireEvent.click(screen.getByRole('button', { name: '4:5 Portrait' }));
    expect(screen.getByRole('img', { name: '4:5 crop guide overlay' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '9:16 Cover' }));
    expect(screen.getByRole('img', { name: '9:16 crop guide overlay' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Full Frame' }));
    expect(screen.queryByTestId('still-stage-overlay')).toBeNull();
    expect(trigger.getAttribute('data-crop-active')).toBeNull();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('downloads a PNG still at the current playhead frame, scale, and active proposalId', async () => {
    const pngBlob = new Blob(['png-bytes'], { type: 'image/png' });
    framePreviewMock.mockResolvedValueOnce(pngBlob);
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    let downloadedName = '';
    const appendSpy = vi.spyOn(document.body, 'append').mockImplementation((...nodes) => {
      for (const node of nodes) {
        if (node instanceof HTMLAnchorElement) downloadedName = node.download;
      }
    });

    render(<StillExporter project={project} proposalId="prop_abc123" width={1920} height={1080} fps={30} />);

    fireEvent.click(screen.getByRole('button', { name: 'Still' }));
    expect(screen.getByText('Capturing active proposal preview')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /50% Preview/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Download PNG Still' }));

    await waitFor(() => {
      expect(framePreviewMock).toHaveBeenCalledWith(project.id, {
        frame: 150,
        scale: 0.5,
        proposalId: 'prop_abc123',
      });
    });

    await waitFor(() => {
      expect(screen.getByText('Saved sample-launch-f150-00m05s.png')).toBeTruthy();
    });
    expect(createObjectUrl).toHaveBeenCalledWith(pngBlob);
    expect(appendSpy).toHaveBeenCalled();
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(downloadedName).toBe('sample-launch-f150-00m05s.png');
  });

  it('omits proposalId when not previewing a proposal and shows errors cleanly', async () => {
    framePreviewMock.mockRejectedValueOnce(new Error('The renderer is busy.'));

    render(<StillExporter project={project} proposalId={null} width={1920} height={1080} fps={30} />);

    fireEvent.click(screen.getByRole('button', { name: 'Still' }));
    fireEvent.click(screen.getByRole('button', { name: 'Download PNG Still' }));

    await waitFor(() => {
      expect(framePreviewMock).toHaveBeenCalledWith(project.id, {
        frame: 150,
        scale: 1,
      });
    });

    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'The renderer is busy.');
    expect(screen.getByRole('dialog', { name: 'Still / Thumbnail Export' })).toBeTruthy();
  });
});
