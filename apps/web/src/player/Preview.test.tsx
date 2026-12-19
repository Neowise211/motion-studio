import { createProject, type Project } from '@motion-studio/core';
import type { TimelineInputProps } from '@motion-studio/motion';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { Preview } from './Preview';

const state = vi.hoisted((): { project: Project | null; previewProject: Project | null } => ({
  project: null,
  previewProject: null,
}));
vi.mock('../state/store', () => ({
  useEditor: (select: (s: typeof state) => Project | null) => select(state),
}));
vi.mock('@remotion/player', () => ({
  Player: ({ inputProps }: { inputProps: TimelineInputProps }) => <span>{inputProps.project.name}</span>,
}));

it('shows the server candidate until preview is cleared', () => {
  const confirmed = createProject({ name: 'Confirmed', preset: '16:9' });
  state.project = confirmed;
  state.previewProject = { ...confirmed, name: 'Candidate' };
  expect(renderToStaticMarkup(<Preview />)).toContain('Candidate');
  state.previewProject = null;
  expect(renderToStaticMarkup(<Preview />)).toContain('Confirmed');
});
