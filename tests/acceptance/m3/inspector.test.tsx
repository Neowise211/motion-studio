// @vitest-environment jsdom
// M3 locked acceptance: the inspector form is generated from field descriptors and emits props patches.
import { BUILTIN_CATALOG, materializeProps } from '@motion-studio/core';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FieldsForm } from '../../../apps/web/src/inspector/FieldsForm';

afterEach(cleanup);

describe('M3 inspector', () => {
  it('renders one labelled control per field and emits a patch on change', () => {
    const fields = BUILTIN_CATALOG.title.fields;
    const onChange = vi.fn();
    render(<FieldsForm fields={fields} values={materializeProps(fields)} onChange={onChange} />);

    const text = screen.getByLabelText('Text') as HTMLInputElement;
    expect(text.value).toBe('Your headline');
    fireEvent.change(text, { target: { value: 'Hello reels' } });
    expect(onChange).toHaveBeenLastCalledWith({ text: 'Hello reels' });

    const color = screen.getByLabelText('Text colour') as HTMLInputElement;
    expect(color.type).toBe('color');
    fireEvent.change(color, { target: { value: '#ff3366' } });
    expect(onChange).toHaveBeenLastCalledWith({ color: '#ff3366' });

    const align = screen.getByLabelText('Align') as HTMLSelectElement;
    fireEvent.change(align, { target: { value: 'left' } });
    expect(onChange).toHaveBeenLastCalledWith({ align: 'left' });
  });

  it('renders number fields as numbers', () => {
    const fields = BUILTIN_CATALOG.counter.fields;
    const onChange = vi.fn();
    render(<FieldsForm fields={fields} values={materializeProps(fields)} onChange={onChange} />);
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2500' } });
    expect(onChange).toHaveBeenLastCalledWith({ to: 2500 });
  });
});
