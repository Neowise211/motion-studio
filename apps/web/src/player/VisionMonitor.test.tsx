// @vitest-environment jsdom
import { VISION_MODES, type VisionMode, visionFilterId } from '@motion-studio/core';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { VisionMonitor, visionStageStyle } from './VisionMonitor';

afterEach(() => {
  cleanup();
});

function Harness() {
  const [mode, setMode] = useState<VisionMode>('normal');
  return (
    <div>
      <div data-testid="stage" style={visionStageStyle(mode)} />
      <VisionMonitor mode={mode} onChange={setMode} />
    </div>
  );
}

describe('VisionMonitor', () => {
  it('renders hidden SVG feColorMatrix filter definitions for every non-normal mode', () => {
    const { container } = render(<Harness />);
    const svg = container.querySelector('svg.ms-vision-defs');
    expect(svg).not.toBeNull();
    expect(svg?.getAttribute('aria-hidden')).toBe('true');

    for (const spec of VISION_MODES.filter((m) => m.id !== 'normal')) {
      const filter = container.querySelector(`filter#${spec.filterId}`);
      expect(filter).not.toBeNull();
      const matrix = filter?.querySelector('feColorMatrix');
      expect(matrix?.getAttribute('type')).toBe('matrix');
      expect(matrix?.getAttribute('values')?.split(' ')).toHaveLength(20);
    }
  });

  it('applies no filter style in normal mode and updates the stage filter when switched', () => {
    render(<Harness />);
    const stage = screen.getByTestId('stage');
    const select = screen.getByLabelText('Vision simulation') as HTMLSelectElement;

    expect(select.value).toBe('normal');
    expect(stage.style.filter).toBe('');

    for (const spec of VISION_MODES.filter((m) => m.id !== 'normal')) {
      const id = visionFilterId(spec.id);
      expect(visionStageStyle(spec.id)).toEqual({ filter: `url(#${id})` });
      fireEvent.change(select, { target: { value: spec.id } });
      expect(select.value).toBe(spec.id);
      expect(stage.style.filter.replaceAll('"', '')).toBe(`url(#${id})`);
    }

    fireEvent.change(select, { target: { value: 'normal' } });
    expect(stage.style.filter).toBe('');
  });

  it('marks the pill active only when a simulation mode is selected', () => {
    const { container } = render(<Harness />);
    const pill = container.querySelector('.ms-vision');
    const select = screen.getByLabelText('Vision simulation');

    expect(pill?.getAttribute('data-active')).toBe('false');
    fireEvent.change(select, { target: { value: 'grayscale' } });
    expect(pill?.getAttribute('data-active')).toBe('true');
    fireEvent.change(select, { target: { value: 'normal' } });
    expect(pill?.getAttribute('data-active')).toBe('false');
  });
});
