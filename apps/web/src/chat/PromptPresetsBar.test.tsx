// @vitest-environment jsdom
import { createProject, type MotionClip, type Project } from '@motion-studio/core';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PromptPresetsBar } from './PromptPresetsBar';

let mockProject: Project | null = createProject({ name: 'Demo', preset: '16:9' });

vi.mock('../state/store', () => ({
  useEditor: (selector: (state: { project: Project | null }) => unknown) =>
    selector({ project: mockProject }),
}));

function makeMotionClip(trackId: string, id: string): MotionClip {
  return {
    id,
    trackId,
    kind: 'motion',
    start: 0,
    length: 90,
    in: 0,
    values: {},
    keys: {},
    component: { type: 'builtin', id: 'title' },
    props: {},
    designDurationInFrames: 90,
  };
}

afterEach(() => {
  cleanup();
  mockProject = createProject({ name: 'Demo', preset: '16:9' });
});

describe('PromptPresetsBar', () => {
  it('promotes Start presets when the timeline is empty and displays the canvas aspect', () => {
    render(<PromptPresetsBar draft="" onSelect={() => {}} />);

    expect(screen.getByText('16:9')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Start' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Polish' }).getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByRole('button', { name: '15s Product Launch Promo' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '9:16 Social Hook Reel' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add Smooth Camera Zooms' })).toBeNull();
  });

  it('promotes Polish presets when clips exist on the timeline', () => {
    const base = createProject({ name: 'Vertical Edit', preset: '9:16' });
    const trackId = base.tracks[0]?.id ?? 'trk_v1';
    mockProject = { ...base, clips: { clip_1: makeMotionClip(trackId, 'clip_1') } };

    render(<PromptPresetsBar draft="" onSelect={() => {}} />);

    expect(screen.getByText('9:16')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Polish' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Start' }).getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByRole('button', { name: 'Audit & Fix Tiny Text / Contrast' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sync Cuts & Pulses to Music Beat' })).toBeTruthy();
  });

  it('populates an empty draft and focuses the chat textarea when a chip is clicked', () => {
    const onSelect = vi.fn();
    render(
      <form>
        <PromptPresetsBar draft="" onSelect={onSelect} />
        <textarea aria-label="Message" />
      </form>,
    );

    const textarea = screen.getByLabelText('Message');
    fireEvent.click(screen.getByRole('button', { name: 'Kinetic Typography Quote' }));

    expect(onSelect).toHaveBeenCalledTimes(1);
    const value = onSelect.mock.calls[0]?.[0] as string;
    expect(value).toContain('Kinetic Typography Quote');
    expect(value).toContain('1920x1080 (16:9, 30 fps)');
    expect(document.activeElement).toBe(textarea);
  });

  it('appends cleanly to an existing draft without replacing user text', () => {
    const onSelect = vi.fn();
    render(
      <form>
        <PromptPresetsBar draft="Keep the mood calm and editorial." onSelect={onSelect} />
        <textarea aria-label="Message" />
      </form>,
    );

    const chip = screen.getByRole('button', { name: 'Feature Walkthrough Demo' });
    expect(chip.getAttribute('title')).toContain('Appends to draft');
    fireEvent.click(chip);

    const value = onSelect.mock.calls[0]?.[0] as string;
    expect(value.startsWith('Keep the mood calm and editorial.\n\n')).toBe(true);
    expect(value).toContain('3-Step Feature Walkthrough Demo');
  });

  it('allows switching categories, collapsing the strip, and disabling chips', () => {
    render(<PromptPresetsBar draft="" onSelect={() => {}} disabled />);

    const launchChip = screen.getByRole('button', { name: '15s Product Launch Promo' }) as HTMLButtonElement;
    expect(launchChip.disabled).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Polish' }));
    expect(screen.getByRole('button', { name: 'Upgrade Transitions & Pacing' })).toBeTruthy();

    const toggle = screen.getByRole('button', { name: /Briefs/ });
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('button', { name: 'Upgrade Transitions & Pacing' })).toBeNull();

    // Selecting a category tab re-opens the strip cleanly.
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('button', { name: '9:16 Social Hook Reel' })).toBeTruthy();
  });
});
