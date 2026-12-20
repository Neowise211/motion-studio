declare global {
  interface Window {
    renderAnnotation: typeof import('./annotation-fixture').render;
  }
}

import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const api = `http://127.0.0.1:${process.env.MOTION_EVIDENCE_API_PORT ?? '14317'}/api/projects`;

async function post(path: string, body: unknown) {
  const response = await fetch(api + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${await response.text()}`);
  return response.json() as Promise<{ project: { id: string; revision: number } }>;
}

const typeText = {
  text: 'Send the blue cover to print, then check the proof with the team.',
  mode: 'none',
  cursor: false,
  highlight: 'blue cover',
  highlightColor: '#ffd166',
  highlight2: 'proof',
  highlightColor2: '#4cc9f0',
  annotate: 'circle',
  annotateWords: 'blue cover',
  annotateStart: 10,
  annotateFrames: 40,
  fontSize: 72,
  transparent: false,
  background: '#101014',
};

for (const sample of [
  { name: 'desktop', preset: '16:9', width: 1440, height: 900 },
  { name: 'portrait', preset: '9:16', width: 430, height: 932 },
]) {
  test(`word annotations mid-draw ${sample.name}`, async ({ page }) => {
    const { project } = await post('', { name: `Word annotations ${sample.name}`, preset: sample.preset });
    const clip = (id: string, template: string, props: unknown) => ({
      op: 'clip.add',
      clip: {
        id,
        kind: 'motion',
        trackId: 'trk_motion',
        start: 0,
        length: 90,
        component: { type: 'template', id: template },
        props,
        designDurationInFrames: 90,
      },
    });
    await post(`/${project.id}/edits`, {
      projectId: project.id,
      expectedRevision: project.revision,
      requestId: `req_${crypto.randomUUID()}`,
      label: 'Word annotations',
      commands: [
        { op: 'track.add', id: 'trk_motion', kind: 'overlay', name: 'Motion' },
        clip('clip_wordtext', 'typeText', typeText),
      ],
    });
    await page.setViewportSize({ width: sample.width, height: sample.height });
    await page.goto(
      `http://127.0.0.1:${process.env.MOTION_EVIDENCE_WEB_PORT ?? '15173'}/?project=${project.id}`,
    );
    const seek = page.getByLabel('Seek timeline');
    await seek.press('Home');
    for (let i = 0; i < 25; i++) await seek.press('ArrowRight');
    await expect(page.getByTestId('annotation-stroke').first()).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
    await page.screenshot({ path: `${root}evidence/word-annotations-${sample.name}.png` });
  });
}

test.describe('annotation geometry', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await page.evaluate(async () => {
      const fixture = '/e2e/annotation-fixture.tsx';
      const { render } = await import(fixture);
      Object.assign(window, { renderAnnotation: render });
      render();
    });
    await page.waitForFunction(
      () =>
        document.fonts.check('600 56px "Figtree Variable"') &&
        Array.from(document.fonts).some(
          (font) => font.family.includes('Figtree') && font.status === 'loaded',
        ),
    );
  });

  for (const id of ['typeText', 'checkbox']) {
    test(`${id} remeasures same-offset edits and matches a direct seek at 45 degrees`, async ({ page }) => {
      const positions = await page.evaluate((id) => {
        const draw = (text: string, frame: number, mount: number) => {
          window.renderAnnotation({ id, text, frame, mount, rotate: true });
          const path = document.querySelector('#annotation-fixture [data-testid="annotation-stroke"]');
          if (!path) throw new Error('missing stroke');
          return [path.getAttribute('transform'), path.getAttribute('d')];
        };
        const before = draw('iiii blue', 0, 1);
        const edited = draw('WWWW blue', 0, 1);
        const fresh = draw('WWWW blue', 0, 2);
        for (let frame = 1; frame < 10; frame++) draw('WWWW blue', frame, 2);
        const played = draw('WWWW blue', 10, 2);
        const sought = draw('WWWW blue', 10, 3);
        return { before, edited, fresh, played, sought };
      }, id);
      expect(positions.edited).not.toEqual(positions.before);
      expect(positions.edited).toEqual(positions.fresh);
      expect(positions.played).toEqual(positions.sought);
      expect(positions.sought).toEqual(positions.fresh);
    });
  }

  for (const mode of ['type', 'words']) {
    test(`${mode} aligns the stroke with visible text`, async ({ page }) => {
      const result = await page.evaluate((mode) => {
        const typing = mode === 'type';
        const text = typing ? 'blue and green and red' : 'orange green yellow blue red';
        window.renderAnnotation({ mode, text, width: typing ? 900 : 360, frame: typing ? 4 : 60, mount: 1 });
        const path = document.querySelector<SVGPathElement>(
          '#annotation-fixture [data-testid="annotation-stroke"]',
        );
        const parent = path?.ownerSVGElement?.parentElement;
        const matrix = path?.getScreenCTM();
        if (!parent || !matrix) throw new Error('missing annotation');
        const word = Array.from(parent.querySelectorAll('span')).find(
          (s) => s.textContent === 'blue' && s.children.length === 0,
        );
        if (!word || getComputedStyle(word).visibility !== 'visible') throw new Error('missing visible word');
        const range = document.createRange();
        range.selectNodeContents(word);
        const rect = range.getBoundingClientRect();
        return {
          dx: matrix.e - (rect.left + rect.width / 2),
          dy: matrix.f - (rect.top + rect.height / 2),
          offset: rect.top - parent.getBoundingClientRect().top,
          content: parent.textContent,
          text,
        };
      }, mode);
      expect(result.content).toBe(result.text);
      if (mode === 'words') expect(result.offset).toBeGreaterThan(30);
      expect(Math.abs(result.dx)).toBeLessThan(1);
      expect(Math.abs(result.dy)).toBeLessThan(1);
    });
  }
});
