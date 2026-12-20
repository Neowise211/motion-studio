// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { playhead } from '../state/store';
import { type CritiqueResult, formatCritiquePrompt, hasBlockingIssues, PolishCard } from './PolishCard';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function makeCritique(overrides: Partial<CritiqueResult> = {}): CritiqueResult {
  return {
    projectId: 'prj_test',
    revision: 3,
    proposalId: 'prop_abc',
    preset: '16:9',
    fps: 30,
    durationFrames: 180,
    sampledFrames: [0, 45, 90, 135],
    hasReference: true,
    scores: {
      scale: 42,
      layout: 78,
      typography: 64,
      colour: 81,
      motion: 55,
      timing: 88,
      contrast: 72,
      overall: 66,
    },
    readyToShip: false,
    polishChecklist: {
      noBlankFrames: true,
      subjectScaleHealthy: false,
      titleSafeClear: true,
      contrastReadable: true,
      motionPresent: true,
      paletteMatched: true,
      timingBalanced: true,
    },
    issues: [
      {
        severity: 'critical',
        dimension: 'scale',
        frame: 45,
        message: 'Content occupies only 14% of frame 45.',
        suggestion: 'Increase headline size to 90-110px.',
      },
      {
        severity: 'minor',
        dimension: 'motion',
        frame: null,
        message: 'Subtle motion across the middle beat.',
        suggestion: 'Add a spring entrance or gentle drift.',
      },
    ],
    worstFrames: [{ frame: 45, score: 40, issues: 1, reason: 'tiny content (14%)' }],
    contactSheetPngBase64:
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2ZkAAAAASUVORK5CYII=',
    ...overrides,
  };
}

it('renders dimension score bars, readyToShip badge, and contact sheet PNG', () => {
  const critique = makeCritique();
  render(<PolishCard critique={critique} onSendCritique={vi.fn()} />);

  expect(screen.getByText('Needs polish')).toBeTruthy();
  expect(screen.getByText('66/100')).toBeTruthy();
  expect(screen.getByText(/vs reference/i)).toBeTruthy();

  for (const [label, value] of [
    ['Scale score', '42'],
    ['Layout score', '78'],
    ['Typography score', '64'],
    ['Colour score', '81'],
    ['Motion score', '55'],
    ['Timing score', '88'],
    ['Contrast score', '72'],
  ] as const) {
    const bar = screen.getByRole('progressbar', { name: label });
    expect(bar.getAttribute('aria-valuenow')).toBe(value);
  }

  const img = screen.getByAltText('Critique contact sheet') as HTMLImageElement;
  expect(img.src).toBe(`data:image/png;base64,${critique.contactSheetPngBase64}`);
});

it('shows Ready to ship badge and omits contact sheet when absent', () => {
  const critique = makeCritique({
    readyToShip: true,
    hasReference: false,
    proposalId: undefined,
    issues: [],
    contactSheetPngBase64: undefined,
    scores: {
      scale: 90,
      layout: 88,
      typography: 84,
      colour: 86,
      motion: 82,
      timing: 92,
      contrast: 85,
      overall: 87,
    },
  });
  render(<PolishCard critique={critique} onSendCritique={vi.fn()} />);

  expect(screen.getByText('Ready to ship')).toBeTruthy();
  expect(screen.getByText('87/100')).toBeTruthy();
  expect(screen.getByText(/Rev 3/)).toBeTruthy();
  expect(screen.queryByAltText('Critique contact sheet')).toBeNull();
  expect(screen.getByText(/No visual issues/i)).toBeTruthy();
});

it('seeks playhead when clicking an issue with a frame', () => {
  const seekSpy = vi.spyOn(playhead, 'seek').mockImplementation(() => {});
  render(<PolishCard critique={makeCritique()} onSendCritique={vi.fn()} />);

  const clickableIssue = screen.getByRole('button', { name: /Content occupies only 14% of frame 45/i });
  fireEvent.click(clickableIssue);
  expect(seekSpy).toHaveBeenCalledWith(45);

  // Sequence-level issues (frame: null) are not buttons.
  expect(screen.queryByRole('button', { name: /Subtle motion across the middle beat/i })).toBeNull();
});

it('invokes onSendCritique with formatted actionable prompt', () => {
  const critique = makeCritique();
  const onSendCritique = vi.fn();
  render(<PolishCard critique={critique} onSendCritique={onSendCritique} />);

  fireEvent.click(screen.getByRole('button', { name: 'Send critique to agent' }));
  expect(onSendCritique).toHaveBeenCalledTimes(1);
  const prompt = onSendCritique.mock.calls[0]?.[0] as string;
  expect(prompt).toBe(formatCritiquePrompt(critique));
  expect(prompt).toContain('proposal prop_abc');
  expect(prompt).toContain('66/100');
  expect(prompt).toContain('frame 45');
  expect(prompt).toContain('Increase headline size to 90-110px.');
});

it('detects blocking issues for auto-polish gating', () => {
  expect(hasBlockingIssues(makeCritique())).toBe(true);
  expect(
    hasBlockingIssues(
      makeCritique({
        readyToShip: false,
        issues: [{ severity: 'minor', dimension: 'motion', frame: null, message: 'ok', suggestion: 'ok' }],
      }),
    ),
  ).toBe(false);
  expect(hasBlockingIssues(makeCritique({ readyToShip: true }))).toBe(false);
});
