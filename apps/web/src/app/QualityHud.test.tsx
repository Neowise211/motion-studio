import { CommandSchema, commit, createProject, initialState, type Project } from '@motion-studio/core';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { playhead, useEditor } from '../state/store';
import { QualityHud } from './QualityHud';

function buildProject(commands: unknown[], preset: '16:9' | '9:16' = '16:9'): Project {
  const base = createProject({ name: 'HUD Test', preset, id: 'prj_hud' });
  const res = commit(
    initialState(base),
    {
      projectId: base.id,
      expectedRevision: base.revision,
      requestId: 'req_hud',
      commands: CommandSchema.array().parse(commands),
    },
    { kind: 'user' },
  );
  if (!res.ok) throw new Error(res.error.message);
  return res.value.state.project;
}

describe('QualityHud', () => {
  const originalSeek = playhead.seek;
  const originalSelect = useEditor.getState().select;

  beforeEach(() => {
    useEditor.setState({ project: null, selection: [] });
  });

  afterEach(() => {
    cleanup();
    playhead.seek = originalSeek;
    useEditor.setState({ project: null, selection: [], select: originalSelect });
    vi.restoreAllMocks();
  });

  it('renders nothing when no project is loaded', () => {
    const { container } = render(<QualityHud />);
    expect(container.firstChild).toBeNull();
  });

  it('shows emerald A · 100 badge and all-clear popover for a clean project', () => {
    const clean = buildProject([
      { op: 'track.add', id: 'trk_v', kind: 'video', name: 'Main' },
      {
        op: 'clip.add',
        clip: {
          id: 'clip_1',
          kind: 'motion',
          trackId: 'trk_v',
          start: 0,
          length: 90,
          component: { type: 'builtin', id: 'title' },
          props: { text: 'Clean', color: '#ffffff', background: '#101014' },
          designDurationInFrames: 90,
        },
      },
    ]);
    useEditor.setState({ project: clean });

    render(<QualityHud />);
    const badge = screen.getByTestId('quality-badge');
    expect(badge.textContent).toContain('Quality A · 100');
    expect(badge.getAttribute('data-tone')).toBe('emerald');

    fireEvent.click(badge);
    expect(screen.getByTestId('quality-popover')).toBeTruthy();
    expect(screen.getByTestId('quality-empty').textContent).toContain('All clear');
  });

  it('lists grouped issues and jumps playhead + selects clip on click', () => {
    const project = buildProject([
      { op: 'track.add', id: 'trk_fg', kind: 'overlay', name: 'Titles' },
      {
        op: 'clip.add',
        clip: {
          id: 'clip_low',
          kind: 'motion',
          trackId: 'trk_fg',
          start: 30,
          length: 60,
          component: { type: 'builtin', id: 'title' },
          props: { text: 'Low contrast', color: '#222222', background: '#111111' },
          designDurationInFrames: 60,
        },
      },
      {
        op: 'clip.add',
        clip: {
          id: 'clip_edge',
          kind: 'motion',
          trackId: 'trk_fg',
          start: 90,
          length: 150, // 5s static stretch (info) + edge warning
          values: { x: 880 },
          component: { type: 'builtin', id: 'lowerThird' },
          props: { name: 'Edge', role: 'Host' },
          designDurationInFrames: 150,
        },
      },
    ]);

    const seekSpy = vi.fn();
    const selectSpy = vi.fn();
    playhead.seek = seekSpy;
    useEditor.setState({ project, select: selectSpy });

    render(<QualityHud />);
    const badge = screen.getByTestId('quality-badge');
    expect(badge.textContent).toContain('3 issues');
    expect(badge.textContent).toContain('Quality C · 75');
    expect(badge.getAttribute('data-tone')).toBe('amber');

    fireEvent.click(badge);
    const popover = screen.getByTestId('quality-popover');
    const headings = Array.from(popover.querySelectorAll('h3')).map((h) => h.textContent);
    expect(headings).toEqual(['Errors1', 'Warnings1', 'Suggestions1']);

    const issueBtn = screen.getByTestId('quality-issue-contrast-clip_low');
    fireEvent.click(issueBtn);

    expect(seekSpy).toHaveBeenCalledWith(30);
    expect(selectSpy).toHaveBeenCalledWith(['clip_low']);
    expect(screen.queryByTestId('quality-popover')).toBeNull();
  });

  it('closes the popover on Escape and close button', () => {
    const clean = createProject({ name: 'Clean', preset: '16:9', id: 'prj_clean' });
    useEditor.setState({ project: clean });

    render(<QualityHud />);
    const badge = screen.getByTestId('quality-badge');
    fireEvent.click(badge);
    expect(screen.getByTestId('quality-popover')).toBeTruthy();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('quality-popover')).toBeNull();

    fireEvent.click(badge);
    fireEvent.click(screen.getByLabelText('Close quality diagnostics'));
    expect(screen.queryByTestId('quality-popover')).toBeNull();
  });
});
