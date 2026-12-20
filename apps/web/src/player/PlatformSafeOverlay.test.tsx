import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PlatformSafeOverlay } from './PlatformSafeOverlay';

afterEach(() => {
  cleanup();
});

describe('PlatformSafeOverlay', () => {
  it('renders the compact selector with no SVG overlay when Off', () => {
    const html = renderToStaticMarkup(<PlatformSafeOverlay width={1080} height={1920} />);
    expect(html).toContain('Safe Zones');
    expect(html).toContain('Off');
    expect(html).toContain('9:16 Short');
    expect(html).toContain('9:16 Story');
    expect(html).toContain('16:9 Player');
    expect(html).toContain('Broadcast');
    expect(html).not.toContain('<svg');
  });

  it('switches between safe-zone profiles and renders obstruction labels and safe box', () => {
    const onProfileChange = vi.fn();
    const { container } = render(
      <PlatformSafeOverlay width={1080} height={1920} onProfileChange={onProfileChange} />,
    );
    const select = screen.getByRole('combobox', { name: 'Safe Zones' });

    fireEvent.change(select, { target: { value: 'verticalShort' } });
    expect(onProfileChange).toHaveBeenCalledWith('verticalShort');
    expect(container.querySelector('[data-obstruction="top-nav"]')).not.toBeNull();
    expect(container.querySelector('[data-obstruction="right-rail"]')).not.toBeNull();
    expect(container.querySelector('[data-obstruction="bottom-captions"]')).not.toBeNull();
    expect(container.querySelector('[data-guide="safe-content"]')).not.toBeNull();
    expect(container.textContent).toContain('Status / Nav');
    expect(container.textContent).toContain('UI Rail');
    expect(container.textContent).toContain('Captions / Audio');

    fireEvent.change(select, { target: { value: 'landscapePlayer' } });
    expect(container.querySelector('[data-obstruction="bottom-player-bar"]')).not.toBeNull();
    expect(container.textContent).toContain('Player Bar');
    expect(container.textContent).toContain('Info Pill');
    expect(container.textContent).toContain('Watermark');

    fireEvent.change(select, { target: { value: 'broadcastTitle' } });
    expect(container.querySelector('[data-guide="action-safe"]')).not.toBeNull();
    expect(container.querySelector('[data-guide="safe-content"]')).not.toBeNull();
    expect(container.textContent).toContain('Action Safe 90%');
    expect(container.textContent).toContain('Title Safe 80%');

    fireEvent.change(select, { target: { value: 'none' } });
    expect(container.querySelector('svg')).toBeNull();
  });

  it('uses an exact viewBox matching the composition dimensions with non-interactive SVG', () => {
    const { container } = render(
      <PlatformSafeOverlay width={1920} height={1080} defaultProfile="verticalStory" />,
    );
    const svg = container.querySelector('svg');
    expect(svg).not.toBeNull();
    expect(svg?.getAttribute('viewBox')).toBe('0 0 1920 1080');
    expect(svg?.getAttribute('preserveAspectRatio')).toBe('xMidYMid meet');
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
  });
});
