import { materializeProps, TEMPLATE_CATALOG } from '@motion-studio/core';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CodeSnippet, parseLineRanges, resolveLanguage, tokenizeLine } from './CodeSnippet';
import { NotificationStack, parseNotificationItems } from './NotificationStack';
import { parseOutputLines, TerminalDemo } from './TerminalDemo';
import { parseMilestones, TimelineRoadmap } from './TimelineRoadmap';

const VIEWPORTS = [
  { label: '16:9', width: 1920, height: 1080 },
  { label: '9:16', width: 1080, height: 1920 },
] as const;

const FRAMES = [0, 60, 119] as const;

function assertCleanMarkup(html: string, context: string) {
  expect(html.length, `${context}: non-empty`).toBeGreaterThan(0);
  expect(html, `${context}: no NaN`).not.toContain('NaN');
  expect(html, `${context}: no undefined attr`).not.toMatch(/="undefined"/);
  expect(html, `${context}: no css transition`).not.toMatch(/transition\s*:/i);
  expect(html, `${context}: no css animation`).not.toMatch(/animation\s*:/i);
}

describe('dev & product launch templates', () => {
  it('registers all four templates with matching manifests and defaults', () => {
    for (const id of ['codeSnippet', 'terminalDemo', 'notificationStack', 'timelineRoadmap']) {
      expect(TEMPLATE_CATALOG[id]).toBeDefined();
      expect(TEMPLATE_CATALOG[id]?.id).toBe(id);
    }
  });

  for (const vp of VIEWPORTS) {
    describe(`${vp.label} (${vp.width}x${vp.height})`, () => {
      it('renders codeSnippet deterministically at frame 0, mid, and end', () => {
        const fields = TEMPLATE_CATALOG.codeSnippet?.fields ?? {};
        const props = materializeProps(fields, { highlightLines: '2-3' }) as Record<
          string,
          string | number | boolean
        >;
        for (const frame of FRAMES) {
          const a = renderToStaticMarkup(
            <CodeSnippet
              width={vp.width}
              height={vp.height}
              duration={120}
              fps={30}
              frame={frame}
              props={props}
            />,
          );
          const b = renderToStaticMarkup(
            <CodeSnippet
              width={vp.width}
              height={vp.height}
              duration={120}
              fps={30}
              frame={frame}
              props={props}
            />,
          );
          expect(a).toBe(b);
          expect(a).toContain('data-testid="code-snippet"');
          assertCleanMarkup(a, `codeSnippet ${vp.label} f${frame}`);
        }
      });

      it('renders terminalDemo deterministically at frame 0, mid, and end', () => {
        const fields = TEMPLATE_CATALOG.terminalDemo?.fields ?? {};
        const props = materializeProps(fields) as Record<string, string | number | boolean>;
        for (const frame of FRAMES) {
          const a = renderToStaticMarkup(
            <TerminalDemo
              width={vp.width}
              height={vp.height}
              duration={120}
              fps={30}
              frame={frame}
              props={props}
            />,
          );
          const b = renderToStaticMarkup(
            <TerminalDemo
              width={vp.width}
              height={vp.height}
              duration={120}
              fps={30}
              frame={frame}
              props={props}
            />,
          );
          expect(a).toBe(b);
          expect(a).toContain('data-testid="terminal-demo"');
          assertCleanMarkup(a, `terminalDemo ${vp.label} f${frame}`);
        }
      });

      it('renders notificationStack deterministically at frame 0, mid, and end', () => {
        const fields = TEMPLATE_CATALOG.notificationStack?.fields ?? {};
        const props = materializeProps(fields) as Record<string, string | number | boolean>;
        for (const frame of FRAMES) {
          const a = renderToStaticMarkup(
            <NotificationStack
              width={vp.width}
              height={vp.height}
              duration={120}
              fps={30}
              frame={frame}
              props={props}
            />,
          );
          const b = renderToStaticMarkup(
            <NotificationStack
              width={vp.width}
              height={vp.height}
              duration={120}
              fps={30}
              frame={frame}
              props={props}
            />,
          );
          expect(a).toBe(b);
          expect(a).toContain('data-testid="notification-stack"');
          assertCleanMarkup(a, `notificationStack ${vp.label} f${frame}`);
        }
      });

      it('renders timelineRoadmap deterministically at frame 0, mid, and end with auto orientation', () => {
        const fields = TEMPLATE_CATALOG.timelineRoadmap?.fields ?? {};
        const props = materializeProps(fields) as Record<string, string | number | boolean>;
        const expectedOrientation = vp.width >= vp.height ? 'horizontal' : 'vertical';
        for (const frame of FRAMES) {
          const a = renderToStaticMarkup(
            <TimelineRoadmap
              width={vp.width}
              height={vp.height}
              duration={120}
              fps={30}
              frame={frame}
              props={props}
            />,
          );
          const b = renderToStaticMarkup(
            <TimelineRoadmap
              width={vp.width}
              height={vp.height}
              duration={120}
              fps={30}
              frame={frame}
              props={props}
            />,
          );
          expect(a).toBe(b);
          expect(a).toContain('data-testid="timeline-roadmap"');
          expect(a).toContain(`data-orientation="${expectedOrientation}"`);
          assertCleanMarkup(a, `timelineRoadmap ${vp.label} f${frame}`);
        }
      });
    });
  }

  it('progresses codeSnippet typing, line spotlight, and syntax tokens with frame', () => {
    expect(resolveLanguage('auto', 'app.py')).toBe('py');
    expect(resolveLanguage('auto', 'setup.sh')).toBe('sh');
    expect(resolveLanguage('auto', 'config.json')).toBe('json');
    expect([...parseLineRanges('2-4, 1, 99, bad', 5)]).toEqual([2, 3, 4, 1]);

    const tokens = tokenizeLine('const x = "hi"; // note 42', 'ts');
    expect(tokens.some((t) => t.type === 'keyword' && t.text === 'const')).toBe(true);
    expect(tokens.some((t) => t.type === 'string' && t.text === '"hi"')).toBe(true);
    expect(tokens.some((t) => t.type === 'comment' && t.text === '// note 42')).toBe(true);

    const fields = TEMPLATE_CATALOG.codeSnippet?.fields ?? {};
    const props = materializeProps(fields, {
      revealMode: 'type',
      startFrame: 0,
      revealFrames: 60,
      highlightLines: '2-3',
      code: 'const a = 1;\nconst b = 2;\nreturn a + b;',
    }) as Record<string, string | number | boolean>;

    const f0 = renderToStaticMarkup(
      <CodeSnippet width={1920} height={1080} duration={120} fps={30} frame={0} props={props} />,
    );
    const f30 = renderToStaticMarkup(
      <CodeSnippet width={1920} height={1080} duration={120} fps={30} frame={30} props={props} />,
    );
    const f90 = renderToStaticMarkup(
      <CodeSnippet width={1920} height={1080} duration={120} fps={30} frame={90} props={props} />,
    );
    expect(f0).toContain('data-testid="code-cursor"');
    expect(f0).not.toContain('return');
    expect(f30.length).toBeGreaterThan(f0.length);
    expect(f90).toContain('return');
    expect(f90).toContain('data-highlighted="true"');
    expect(f90).toContain('data-highlighted="false"');
  });

  it('progresses terminalDemo command typing, pipe output streaming, blinking cursor, and status badge', () => {
    expect(parseOutputLines('a | b | c')).toEqual(['a', 'b', 'c']);
    expect(parseOutputLines('line1\nline2\n')).toEqual(['line1', 'line2']);

    const fields = TEMPLATE_CATALOG.terminalDemo?.fields ?? {};
    const props = materializeProps(fields, {
      command: 'echo ready',
      outputLines: 'Step one | Step two | ✓ Complete',
      statusBadge: '✓ Done',
      startFrame: 0,
      typeFrames: 20,
      lineStagger: 10,
      theme: 'light',
    }) as Record<string, string | number | boolean>;

    const f0 = renderToStaticMarkup(
      <TerminalDemo width={1920} height={1080} duration={120} fps={30} frame={0} props={props} />,
    );
    const f10 = renderToStaticMarkup(
      <TerminalDemo width={1920} height={1080} duration={120} fps={30} frame={10} props={props} />,
    );
    const f80 = renderToStaticMarkup(
      <TerminalDemo width={1920} height={1080} duration={120} fps={30} frame={80} props={props} />,
    );
    expect(f0).toContain('data-theme="light"');
    expect(f0).toContain('<span data-testid="terminal-typed"></span>');
    expect(f10).toContain('echo ');
    expect(f10).not.toContain('echo ready');
    expect(f80).toContain('echo ready');
    expect(f80).toContain('data-testid="terminal-output-0"');
    expect(f80).toContain('data-testid="terminal-status-badge"');

    // Idle cursor blinks deterministically between frames 80 (on) and 90 (off).
    expect(f80).toContain('data-testid="terminal-cursor"');
    const f90 = renderToStaticMarkup(
      <TerminalDemo width={1920} height={1080} duration={120} fps={30} frame={90} props={props} />,
    );
    expect(f90).not.toContain('data-testid="terminal-cursor"');
  });

  it('staggers notificationStack card entrances and enforces 1..5 cap', () => {
    const parsed = parseNotificationItems(
      'One :: A :: 1m | Two :: B :: 2m | Three :: C :: 3m | Four :: D :: 4m | Five :: E :: 5m | Six :: F :: 6m',
      5,
    );
    expect(parsed).toHaveLength(5);
    expect(parsed[0]?.monogram).toBe('ON');

    const fields = TEMPLATE_CATALOG.notificationStack?.fields ?? {};
    const props = materializeProps(fields, {
      startFrame: 0,
      stagger: 15,
      enterFrames: 15,
    }) as Record<string, string | number | boolean>;

    const f5 = renderToStaticMarkup(
      <NotificationStack width={1920} height={1080} duration={120} fps={30} frame={5} props={props} />,
    );
    const f60 = renderToStaticMarkup(
      <NotificationStack width={1920} height={1080} duration={120} fps={30} frame={60} props={props} />,
    );
    const opacityOf = (html: string, idx: number) => {
      const m = new RegExp(`data-testid="notification-card-${idx}"[^>]*opacity:([0-9.]+)`).exec(html);
      return Number.parseFloat(m?.[1] ?? '-1');
    };
    expect(opacityOf(f5, 0)).toBeGreaterThan(0);
    expect(opacityOf(f5, 2)).toBe(0);
    expect(opacityOf(f60, 2)).toBe(1);
    expect(f60).toContain('data-testid="notification-dot-0"');
  });

  it('draws timelineRoadmap connector line, checkmarks, and pulsing active node with frame', () => {
    const parsed = parseMilestones('A :: One | B :: Two | C :: Three');
    expect(parsed).toHaveLength(3);

    const fields = TEMPLATE_CATALOG.timelineRoadmap?.fields ?? {};
    const props = materializeProps(fields, {
      startFrame: 0,
      drawFrames: 60,
      activeStep: 2,
      title: 'Roadmap',
    }) as Record<string, string | number | boolean>;

    const f0 = renderToStaticMarkup(
      <TimelineRoadmap width={1920} height={1080} duration={120} fps={30} frame={0} props={props} />,
    );
    const f30 = renderToStaticMarkup(
      <TimelineRoadmap width={1920} height={1080} duration={120} fps={30} frame={30} props={props} />,
    );
    const f70 = renderToStaticMarkup(
      <TimelineRoadmap width={1920} height={1080} duration={120} fps={30} frame={70} props={props} />,
    );
    const progressOf = (html: string) => {
      const m = /data-progress="([0-9.]+)"/.exec(html);
      return Number.parseFloat(m?.[1] ?? '-1');
    };
    expect(progressOf(f0)).toBe(0);
    expect(progressOf(f30)).toBeGreaterThan(0.5);
    expect(progressOf(f70)).toBe(1);
    expect(f70).toContain('data-state="completed"');
    expect(f70).toContain('data-state="active"');
    expect(f70).toContain('data-state="upcoming"');
    expect(f70).toContain('data-testid="timeline-pulse-ring"');
    expect(f70).toContain('<svg');
  });

  it('renders every catalog example of all four templates cleanly', () => {
    const map = {
      codeSnippet: CodeSnippet,
      terminalDemo: TerminalDemo,
      notificationStack: NotificationStack,
      timelineRoadmap: TimelineRoadmap,
    } as const;
    for (const [id, Comp] of Object.entries(map)) {
      const manifest = TEMPLATE_CATALOG[id];
      expect(manifest?.examples?.length).toBeGreaterThan(0);
      for (const ex of manifest?.examples ?? []) {
        const props = materializeProps(manifest?.fields ?? {}, ex.props) as Record<
          string,
          string | number | boolean
        >;
        const html = renderToStaticMarkup(
          <Comp width={1920} height={1080} duration={120} fps={30} frame={90} props={props} />,
        );
        assertCleanMarkup(html, `${id} example: ${ex.title}`);
      }
    }
  });
});
