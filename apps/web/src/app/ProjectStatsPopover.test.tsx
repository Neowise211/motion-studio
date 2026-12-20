// @vitest-environment jsdom
import { createProject, type Project } from '@motion-studio/core';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ProjectStatsPopover } from './ProjectStatsPopover';

function buildPopulatedProject(): Project {
  const project = createProject({ name: 'Demo', preset: '16:9' });
  const overlay = project.tracks.find((t) => t.kind === 'overlay');
  const audio = project.tracks.find((t) => t.kind === 'audio');
  if (!overlay || !audio) throw new Error('Expected default overlay and audio tracks');

  project.assets.ast_music = {
    id: 'ast_music',
    name: 'track.mp3',
    sha256: 'b'.repeat(64),
    mime: 'audio/mpeg',
    kind: 'audio',
    length: 300,
  };
  project.clips.clip_1 = {
    id: 'clip_1',
    kind: 'motion',
    trackId: overlay.id,
    start: 0,
    length: 90,
    in: 0,
    component: { type: 'builtin', id: 'title' },
    props: {},
    designDurationInFrames: 90,
    values: {},
    keys: {
      opacity: [
        { at: 0, value: 0, ease: 'linear' },
        { at: 15, value: 1, ease: 'easeOut' },
      ],
    },
  };
  project.clips.clip_2 = {
    id: 'clip_2',
    kind: 'motion',
    trackId: overlay.id,
    start: 90,
    length: 60,
    in: 0,
    component: { type: 'builtin', id: 'title' },
    props: {},
    designDurationInFrames: 60,
    values: {},
    keys: {},
  };
  project.clips.clip_3 = {
    id: 'clip_3',
    kind: 'motion',
    trackId: overlay.id,
    start: 150,
    length: 150,
    in: 0,
    component: { type: 'template', id: 'typeText' },
    props: {},
    designDurationInFrames: 150,
    values: {},
    keys: {},
  };
  project.clips.clip_audio = {
    id: 'clip_audio',
    kind: 'audio',
    trackId: audio.id,
    start: 0,
    length: 150,
    in: 0,
    assetId: 'ast_music',
    values: {},
    keys: {},
  };
  return project;
}

afterEach(() => {
  cleanup();
});

describe('ProjectStatsPopover', () => {
  it('shows compact pill and opens popover with pacing, coverage, and templates', () => {
    render(<ProjectStatsPopover project={buildPopulatedProject()} />);

    const trigger = screen.getByTestId('project-stats-trigger');
    expect(trigger.textContent).toContain('10.0s · 3 shots');
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByTestId('project-stats-popover')).toBeNull();

    fireEvent.click(trigger);

    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    const popover = screen.getByTestId('project-stats-popover');
    expect(popover).toBeTruthy();
    expect(screen.getByTestId('project-stats-pacing').textContent).toBe('energetic');
    expect(screen.getByTestId('project-stats-audio').textContent).toBe('50%');
    expect(screen.getByTestId('project-stats-motion').textContent).toBe('100%');
    expect(screen.getByLabelText('Shot pacing histogram')).toBeTruthy();

    const templates = screen.getByTestId('project-stats-templates');
    expect(templates.textContent).toContain('title');
    expect(templates.textContent).toContain('×2');
    expect(templates.textContent).toContain('typeText');
    expect(templates.textContent).toContain('×1');
  });

  it('closes on Escape, outside click, and second trigger click', () => {
    render(<ProjectStatsPopover project={buildPopulatedProject()} />);
    const trigger = screen.getByTestId('project-stats-trigger');

    fireEvent.click(trigger);
    expect(screen.getByTestId('project-stats-popover')).toBeTruthy();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('project-stats-popover')).toBeNull();

    fireEvent.click(trigger);
    expect(screen.getByTestId('project-stats-popover')).toBeTruthy();
    fireEvent.mouseDown(document.body);
    expect(screen.queryByTestId('project-stats-popover')).toBeNull();

    fireEvent.click(trigger);
    expect(screen.getByTestId('project-stats-popover')).toBeTruthy();
    fireEvent.click(trigger);
    expect(screen.queryByTestId('project-stats-popover')).toBeNull();
  });

  it('renders empty state cleanly and updates when project changes', () => {
    const empty = createProject({ name: 'Empty', preset: '9:16' });
    const { rerender } = render(<ProjectStatsPopover project={empty} />);

    const trigger = screen.getByTestId('project-stats-trigger');
    expect(trigger.textContent).toContain('0.0s · 0 shots');
    fireEvent.click(trigger);
    expect(screen.getByTestId('project-stats-pacing').textContent).toBe('empty');
    expect(screen.getByText('No motion templates yet')).toBeTruthy();

    rerender(<ProjectStatsPopover project={buildPopulatedProject()} />);
    expect(trigger.textContent).toContain('10.0s · 3 shots');
    expect(screen.getByTestId('project-stats-pacing').textContent).toBe('energetic');
  });
});
