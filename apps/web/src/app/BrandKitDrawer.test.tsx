import {
  BUILTIN_CATALOG,
  type Command,
  createProject,
  type MotionClip,
  materializeProps,
  type Project,
  TEMPLATE_CATALOG,
} from '@motion-studio/core';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BrandKitDrawer } from './BrandKitDrawer';
import { contrastRatio, formatContrastRatio } from './brandKit';

const { dispatch } = vi.hoisted(() => ({
  dispatch: vi.fn(async (_commands: Command[], _label?: string) => ({ ok: true })),
}));

const baseProject = createProject({ name: 'Brand Kit Test', preset: '16:9' });
const typeTextDef = TEMPLATE_CATALOG.typeText;
if (!typeTextDef) throw new Error('Missing typeText template');
const textClip: MotionClip = {
  id: 'clip_text',
  trackId: baseProject.tracks[1]?.id ?? '',
  kind: 'motion',
  start: 0,
  in: 0,
  length: typeTextDef.defaultDurationInFrames,
  designDurationInFrames: typeTextDef.defaultDurationInFrames,
  component: { type: 'template', id: 'typeText' },
  props: materializeProps(typeTextDef.fields),
  values: {},
  keys: {},
};
const titleClip: MotionClip = {
  id: 'clip_title',
  trackId: baseProject.tracks[1]?.id ?? '',
  kind: 'motion',
  start: 150,
  in: 0,
  length: BUILTIN_CATALOG.title.defaultDurationInFrames,
  designDurationInFrames: BUILTIN_CATALOG.title.defaultDurationInFrames,
  component: { type: 'builtin', id: 'title' },
  props: materializeProps(BUILTIN_CATALOG.title.fields),
  values: {},
  keys: {},
};

const fixture: Project = {
  ...baseProject,
  clips: { [textClip.id]: textClip, [titleClip.id]: titleClip },
};

const storeState = {
  project: fixture as Project | null,
  selection: [textClip.id] as string[],
};

vi.mock('../state/store', () => {
  const getState = () => ({ ...storeState, dispatch });
  return {
    useEditor: Object.assign(
      (selector: (s: ReturnType<typeof getState>) => unknown) => selector(getState()),
      {
        getState,
      },
    ),
  };
});

afterEach(() => {
  cleanup();
  dispatch.mockClear();
  storeState.project = fixture;
  storeState.selection = [textClip.id];
});

describe('BrandKitDrawer', () => {
  it('renders nothing when closed', () => {
    const { container } = render(<BrandKitDrawer open={false} onClose={vi.fn()} />);
    expect(container.firstChild).toBeNull();
  });

  it('shows 5 color pickers, live WCAG checks, 4 palettes, and 5 type scale cards', () => {
    render(<BrandKitDrawer open={true} onClose={vi.fn()} />);
    expect(screen.getByRole('dialog', { name: 'Brand Kit' })).toBeTruthy();
    for (const label of ['Background', 'Surface', 'Primary Text', 'Accent', 'Highlight']) {
      expect(screen.getByLabelText(`${label} color picker`)).toBeTruthy();
      expect(screen.getByLabelText(`${label} hex`)).toBeTruthy();
    }
    expect(screen.getByRole('button', { name: /Studio Slate/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Paper Light/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Forest Dusk/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Warm Editorial/ })).toBeTruthy();

    for (const role of ['Hero', 'Headline', 'Subhead', 'UI Body', 'Caption']) {
      expect(screen.getByText(role)).toBeTruthy();
    }
    expect(screen.getByTestId('contrast-text-bg').textContent).toContain('AAA');
  });

  it('updates live contrast ratio and badge when changing colors or selecting a palette', () => {
    render(<BrandKitDrawer open={true} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Paper Light/ }));
    expect(screen.getByTestId('contrast-text-bg').textContent).toContain(
      formatContrastRatio(contrastRatio('#18181b', '#f7f6f2')),
    );

    fireEvent.change(screen.getByLabelText('Primary Text hex'), { target: { value: '#f0efe9' } });
    const check = screen.getByTestId('contrast-text-bg');
    expect(check.textContent).toContain('Fail');

    fireEvent.change(screen.getByLabelText('Primary Text hex'), { target: { value: '#bad' } });
    expect(screen.getByLabelText('Primary Text hex').getAttribute('aria-invalid')).toBe('true');
    expect(
      (screen.getByRole('button', { name: 'Apply Brand Colors to Project' }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it('dispatches brand color commands for all unlocked motion clips', async () => {
    render(<BrandKitDrawer open={true} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Forest Dusk/ }));

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Apply Brand Colors to Project' }));
    });

    expect(dispatch).toHaveBeenCalledOnce();
    const [commands, label] = dispatch.mock.calls[0] ?? [];
    expect(label).toBe('Apply brand colors');
    expect(commands).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          op: 'clip.props',
          id: textClip.id,
          patch: expect.objectContaining({
            color: '#eef7f3',
            background: '#0c1714',
            cursorColor: '#5eead4',
            highlightColor: '#fbbf24',
          }),
        }),
        expect.objectContaining({
          op: 'clip.props',
          id: titleClip.id,
          patch: { color: '#eef7f3', background: '#0c1714' },
        }),
      ]),
    );
  });

  it('dispatches typography scale commands for the selected text clip', async () => {
    render(<BrandKitDrawer open={true} onClose={vi.fn()} />);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Apply Hero to Selected Clip' }));
    });
    expect(dispatch).toHaveBeenCalledWith(
      [
        {
          op: 'clip.props',
          id: textClip.id,
          patch: { fontSize: 108, fontWeight: '700', letterSpacing: -2.4 },
        },
      ],
      'Apply Hero type scale',
    );
  });

  it('disables type scale buttons when no compatible text clip is selected', () => {
    storeState.selection = [titleClip.id];
    render(<BrandKitDrawer open={true} onClose={vi.fn()} />);
    const btn = screen.getByRole('button', { name: 'Apply Hero to Selected Clip' }) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    expect(screen.getByText(/Select a text clip/i)).toBeTruthy();
  });

  it('closes on close button click and Escape key', () => {
    const onClose = vi.fn();
    render(<BrandKitDrawer open={true} onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'Close Brand Kit' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
