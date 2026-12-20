import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  computeContainedSize,
  GUIDES_STORAGE_KEY,
  nextGuideMode,
  PreviewOverlays,
  readStoredGuideMode,
  saveGuideMode,
} from './PreviewOverlays';

describe('PreviewOverlays', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('renders nothing when mode is off', () => {
    const { container } = render(
      <PreviewOverlays mode="off" preset="16:9" compWidth={1920} compHeight={1080} />,
    );
    expect(container.firstChild).toBeNull();
  });

  it('renders action-safe (90%) and title-safe (80%) guides', () => {
    const { container } = render(
      <PreviewOverlays mode="safe" preset="16:9" compWidth={1920} compHeight={1080} />,
    );
    const svg = screen.getByTestId('preview-overlays');
    expect(svg.getAttribute('data-guide-mode')).toBe('safe');
    expect(container.querySelector('[data-guide="action-safe"]')).not.toBeNull();
    expect(container.querySelector('[data-guide="title-safe"]')).not.toBeNull();
    expect(container.querySelector('[data-guide="thirds"]')).toBeNull();
    expect(container.querySelector('[data-guide="social-safe"]')).toBeNull();
  });

  it('renders rule-of-thirds grid lines', () => {
    const { container } = render(
      <PreviewOverlays mode="thirds" preset="16:9" compWidth={1920} compHeight={1080} />,
    );
    expect(container.querySelector('[data-guide="thirds"]')).not.toBeNull();
    expect(container.querySelector('[data-guide="safe-area"]')).toBeNull();
  });

  it('renders center crosshair', () => {
    const { container } = render(
      <PreviewOverlays mode="crosshair" preset="16:9" compWidth={1920} compHeight={1080} />,
    );
    expect(container.querySelector('[data-guide="crosshair"]')).not.toBeNull();
  });

  it('renders 9:16 social UI danger zones', () => {
    const { container } = render(
      <PreviewOverlays mode="social" preset="9:16" compWidth={1080} compHeight={1920} />,
    );
    const social = container.querySelector('[data-guide="social-safe"]');
    expect(social).not.toBeNull();
    expect(social?.querySelectorAll('rect')).toHaveLength(3);
    expect(container.textContent).toContain('TOP UI');
    expect(container.textContent).toContain('CAPTION & AUDIO UI');
    expect(container.textContent).toContain('ACTIONS');
  });

  it('combines guides in all mode and includes social only on 9:16', () => {
    const desktop = render(<PreviewOverlays mode="all" preset="16:9" compWidth={1920} compHeight={1080} />);
    expect(desktop.container.querySelector('[data-guide="thirds"]')).not.toBeNull();
    expect(desktop.container.querySelector('[data-guide="safe-area"]')).not.toBeNull();
    expect(desktop.container.querySelector('[data-guide="crosshair"]')).not.toBeNull();
    expect(desktop.container.querySelector('[data-guide="social-safe"]')).toBeNull();
    desktop.unmount();

    const vertical = render(<PreviewOverlays mode="all" preset="9:16" compWidth={1080} compHeight={1920} />);
    expect(vertical.container.querySelector('[data-guide="thirds"]')).not.toBeNull();
    expect(vertical.container.querySelector('[data-guide="safe-area"]')).not.toBeNull();
    expect(vertical.container.querySelector('[data-guide="crosshair"]')).not.toBeNull();
    expect(vertical.container.querySelector('[data-guide="social-safe"]')).not.toBeNull();
  });

  it('computes contained rect accurately when letterboxed or pillarboxed', () => {
    // Wide stage containing 9:16 vertical video -> pillarboxed, height fills stage.
    expect(computeContainedSize(1000, 640, 1080, 1920)).toEqual({ width: 360, height: 640 });
    // Tall stage containing 16:9 landscape video -> letterboxed, width fills stage.
    expect(computeContainedSize(640, 1000, 1920, 1080)).toEqual({ width: 640, height: 360 });
  });

  it('cycles guide modes appropriately per preset', () => {
    expect(nextGuideMode('crosshair', '9:16')).toBe('social');
    expect(nextGuideMode('social', '9:16')).toBe('all');
    expect(nextGuideMode('all', '9:16')).toBe('off');
    expect(nextGuideMode('crosshair', '16:9')).toBe('all');
    expect(nextGuideMode('all', '16:9')).toBe('off');
  });

  it('persists guide mode in localStorage with safe fallback', () => {
    expect(readStoredGuideMode()).toBe('off');
    saveGuideMode('thirds');
    expect(window.localStorage.getItem(GUIDES_STORAGE_KEY)).toBe('thirds');
    expect(readStoredGuideMode()).toBe('thirds');
    window.localStorage.setItem(GUIDES_STORAGE_KEY, 'not-a-valid-mode');
    expect(readStoredGuideMode()).toBe('off');
  });
});
