import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createProject } from '@motion-studio/core';
import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { GenerateAudio } from './GenerateAudio';
import { GenerateImage } from './GenerateImage';

vi.mock('../api/client', () => ({
  elevenLabsSettings: vi.fn(async () => ({ configured: false })),
  elevenLabsVoices: vi.fn(async () => ({ voices: [] })),
  generateAudio: vi.fn(),
  updateElevenLabsSettings: vi.fn(),
  appSettings: vi.fn(async () => ({ imageModel: null, endpointConfigured: true })),
  imageModels: vi.fn(async () => ({ models: [], configured: true })),
  updateImageModel: vi.fn(),
  generateImage: vi.fn(),
}));

vi.mock('../state/store', () => {
  const state = () => ({ project: createProject({ name: 'CSS', preset: '16:9' }) });
  return {
    useEditor: Object.assign((selector: (s: ReturnType<typeof state>) => unknown) => selector(state()), {
      getState: state,
    }),
  };
});

const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'library.css'), 'utf8');

afterEach(() => {
  cleanup();
  for (const el of document.head.querySelectorAll('style[data-test-library-css]')) el.remove();
});

it('scopes generate-audio descendant rules instead of styling the section container', () => {
  const style = document.createElement('style');
  style.dataset.testLibraryCss = '1';
  style.textContent = css;
  document.head.appendChild(style);

  const { container } = render(
    <>
      <GenerateAudio />
      <GenerateImage />
    </>,
  );

  const audioSection = container.querySelector('.generate-audio') as HTMLElement;
  const audioLabel = audioSection.querySelector('label') as HTMLElement;
  const audioTextarea = audioSection.querySelector('textarea') as HTMLElement;
  const audioDetails = audioSection.querySelector('details') as HTMLDetailsElement;
  const audioSummary = audioDetails.querySelector('summary') as HTMLElement;
  const imageLabel = container.querySelector('.generate-image label') as HTMLElement;
  const imageTextarea = container.querySelector('.generate-image textarea') as HTMLElement;

  expect(getComputedStyle(audioSection).resize).not.toBe('vertical');
  expect(getComputedStyle(audioSection).minHeight).not.toBe('56px');
  expect(getComputedStyle(audioLabel).display).toBe('flex');
  expect(getComputedStyle(audioLabel).flexDirection).toBe('column');
  expect(getComputedStyle(audioLabel).fontSize).toBe('12px');
  expect(getComputedStyle(imageLabel).display).toBe('flex');
  expect(getComputedStyle(imageLabel).flexDirection).toBe('column');
  expect(getComputedStyle(audioTextarea).minHeight).toBe('56px');
  expect(getComputedStyle(audioTextarea).resize).toBe('vertical');
  expect(getComputedStyle(imageTextarea).minHeight).toBe('56px');
  expect(getComputedStyle(imageTextarea).resize).toBe('vertical');
  expect(getComputedStyle(audioDetails).display).toBe('flex');
  expect(getComputedStyle(audioDetails).flexDirection).toBe('column');
  expect(getComputedStyle(audioDetails).fontSize).toBe('12px');
  audioDetails.open = true;
  expect(getComputedStyle(audioSummary).marginBottom).toBe('4px');
});
