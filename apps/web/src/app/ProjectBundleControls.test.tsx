// @vitest-environment jsdom
import { createProject, newId, serializeProjectBundle } from '@motion-studio/core';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { editor, useEditor } from '../state/store';
import { ProjectBundleControls } from './ProjectBundleControls';

const project = createProject({ name: 'Demo Reel', preset: '16:9' });

beforeEach(() => {
  useEditor.setState({ project, error: null });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('exports the current project as a .motion.json download', async () => {
  const bundle = serializeProjectBundle(project);
  const fetchMock = vi.fn(async () => ({
    ok: true,
    status: 200,
    headers: new Headers({ 'Content-Disposition': 'attachment; filename="demo-reel.motion.json"' }),
    blob: async () => new Blob([JSON.stringify(bundle)], { type: 'application/json' }),
  }));
  vi.stubGlobal('fetch', fetchMock);
  const createUrl = vi.fn(() => 'blob:mock-url');
  const revokeUrl = vi.fn();
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: createUrl, revokeObjectURL: revokeUrl }));
  const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

  render(<ProjectBundleControls />);
  fireEvent.click(screen.getByRole('button', { name: 'Export JSON' }));

  await waitFor(() => expect(clickSpy).toHaveBeenCalledTimes(1));
  expect(fetchMock).toHaveBeenCalledWith(`/api/projects/${encodeURIComponent(project.id)}/bundle`);
  expect(createUrl).toHaveBeenCalledTimes(1);
  expect(revokeUrl).toHaveBeenCalledWith('blob:mock-url');
});

it('imports a selected .motion.json file and opens the new project', async () => {
  const imported = createProject({ name: 'Imported Reel', preset: '16:9', id: newId('prj') });
  const bundle = serializeProjectBundle(project);
  const openSpy = vi.spyOn(editor, 'open').mockResolvedValue({ ok: true });
  const fetchMock = vi.fn(async () => ({
    ok: true,
    status: 201,
    json: async () => ({ project: imported, warnings: [] }),
  }));
  vi.stubGlobal('fetch', fetchMock);

  render(<ProjectBundleControls />);
  const input = screen.getByLabelText('Import project JSON file') as HTMLInputElement;
  const file = new File([JSON.stringify(bundle)], 'demo.motion.json', { type: 'application/json' });
  Object.defineProperty(file, 'text', { value: async () => JSON.stringify(bundle) });
  fireEvent.change(input, { target: { files: [file] } });

  await waitFor(() => expect(openSpy).toHaveBeenCalledWith(imported.id));
  expect(fetchMock).toHaveBeenCalledWith('/api/projects/import-bundle', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(bundle),
  });
});

it('surfaces an error when importing invalid JSON without calling fetch', async () => {
  const fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);

  render(<ProjectBundleControls />);
  const input = screen.getByLabelText('Import project JSON file') as HTMLInputElement;
  const file = new File(['{not valid json'], 'broken.motion.json', { type: 'application/json' });
  Object.defineProperty(file, 'text', { value: async () => '{not valid json' });
  fireEvent.change(input, { target: { files: [file] } });

  await waitFor(() => expect(useEditor.getState().error).toBe('Selected file is not valid JSON.'));
  expect(fetchMock).not.toHaveBeenCalled();
});
