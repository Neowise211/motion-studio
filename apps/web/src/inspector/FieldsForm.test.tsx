import type { Fields } from '@motion-studio/core';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { COLOR_SWATCHES, FieldsForm, scrubNumberValue } from './FieldsForm';

afterEach(cleanup);

const fields: Fields = {
  headline: { type: 'text', label: 'Headline', default: 'Default title', maxLength: 80, multiline: false },
  accent: { type: 'color', label: 'Accent', default: '#ffffff' },
  scale: { type: 'number', label: 'Scale', min: 0, max: 2, step: 0.1, default: 1 },
};

describe('FieldsForm polish', () => {
  it('renders 10 curated color swatches and emits onClick', () => {
    const onChange = vi.fn();
    render(<FieldsForm fields={fields} values={{}} onChange={onChange} />);
    const swatches = screen.getByRole('group', { name: 'Accent swatches' }).querySelectorAll('button');
    expect(swatches).toHaveLength(10);
    expect(COLOR_SWATCHES).toHaveLength(10);
    fireEvent.click(screen.getByRole('button', { name: 'Coral swatch #ff6b5e' }));
    expect(onChange).toHaveBeenCalledWith({ accent: '#ff6b5e' });
  });

  it('shows reset-to-default button only when a field differs from its default and resets on click', () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <FieldsForm
        fields={fields}
        values={{ headline: 'Default title', accent: '#ffffff', scale: 1 }}
        onChange={onChange}
      />,
    );
    expect(screen.queryByRole('button', { name: /Reset .* to default/ })).toBeNull();

    rerender(
      <FieldsForm
        fields={fields}
        values={{ headline: 'Custom', accent: '#FF6B5E', scale: 1.5 }}
        onChange={onChange}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Reset Headline to default' }));
    expect(onChange).toHaveBeenLastCalledWith({ headline: 'Default title' });
    fireEvent.click(screen.getByRole('button', { name: 'Reset Accent to default' }));
    expect(onChange).toHaveBeenLastCalledWith({ accent: '#ffffff' });
    fireEvent.click(screen.getByRole('button', { name: 'Reset Scale to default' }));
    expect(onChange).toHaveBeenLastCalledWith({ scale: 1 });
  });

  it('clamps scrubbed numbers to min/max and scales with Shift and Alt modifiers', () => {
    expect(scrubNumberValue({ startValue: 1, deltaX: 16, step: 0.1, min: 0, max: 2 })).toBe(1.4);
    expect(scrubNumberValue({ startValue: 1, deltaX: 400, step: 0.1, min: 0, max: 2 })).toBe(2);
    expect(scrubNumberValue({ startValue: 1, deltaX: -400, step: 0.1, min: 0, max: 2 })).toBe(0);
    expect(scrubNumberValue({ startValue: 1, deltaX: 4, step: 0.1, min: 0, max: 10, shiftKey: true })).toBe(
      2,
    );
    expect(scrubNumberValue({ startValue: 1, deltaX: 4, step: 0.1, min: 0, max: 10, altKey: true })).toBe(
      1.01,
    );
  });

  it('previews number label scrubbing locally and commits once on pointerup', () => {
    const onChange = vi.fn();
    render(<FieldsForm fields={fields} values={{ scale: 1 }} onChange={onChange} />);
    const label = screen.getByText('Scale');
    const input = screen.getByLabelText('Scale') as HTMLInputElement;

    fireEvent.pointerDown(label, { button: 0, pointerId: 1, clientX: 100 });
    fireEvent.pointerMove(label, { pointerId: 1, clientX: 112 });
    expect(input.value).toBe('1.3');
    expect(onChange).not.toHaveBeenCalled();

    fireEvent.pointerMove(label, { pointerId: 1, clientX: 200 });
    expect(input.value).toBe('2');
    expect(onChange).not.toHaveBeenCalled();

    fireEvent.pointerUp(label, { pointerId: 1, clientX: 200 });
    expect(onChange).toHaveBeenCalledOnce();
    expect(onChange).toHaveBeenCalledWith({ scale: 2 });
  });

  it('cancels active scrub on Escape without committing', () => {
    const onChange = vi.fn();
    render(<FieldsForm fields={fields} values={{ scale: 1 }} onChange={onChange} />);
    const label = screen.getByText('Scale');
    const input = screen.getByLabelText('Scale') as HTMLInputElement;

    fireEvent.pointerDown(label, { button: 0, pointerId: 1, clientX: 100 });
    fireEvent.pointerMove(label, { pointerId: 1, clientX: 120 });
    expect(input.value).toBe('1.5');
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(input.value).toBe('1');
    fireEvent.pointerUp(label, { pointerId: 1, clientX: 120 });
    expect(onChange).not.toHaveBeenCalled();
  });
});
