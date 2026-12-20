import { fileURLToPath } from 'node:url';
import { expect, type Page, test } from '@playwright/test';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const api = `http://127.0.0.1:${process.env.MOTION_EVIDENCE_API_PORT ?? '14317'}/api/projects`;
const web = `http://127.0.0.1:${process.env.MOTION_EVIDENCE_WEB_PORT ?? '15173'}`;

async function post(path: string, body: unknown) {
  const response = await fetch(api + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${await response.text()}`);
  return response.json() as Promise<{ project: { id: string; revision: number } }>;
}

// A generic coloured picture (stripes and discs) made in code, so no files or brands are involved.
const picture = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="400" viewBox="0 0 800 400">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff7a59"/><stop offset=".5" stop-color="#ffd166"/><stop offset="1" stop-color="#06d6a0"/></linearGradient></defs>
<rect width="800" height="400" fill="url(#g)"/>
<circle cx="170" cy="120" r="90" fill="#3a0ca3" opacity=".75"/><circle cx="560" cy="280" r="130" fill="#4cc9f0" opacity=".8"/>
<path d="M0 330 Q200 230 400 330 T800 300 V400 H0Z" fill="#7209b7" opacity=".7"/></svg>`;

async function upload(projectId: string) {
  const response = await fetch(`${api}/${projectId}/assets?name=fill-picture.svg`, {
    method: 'POST',
    headers: { 'Content-Type': 'image/svg+xml' },
    body: picture,
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${await response.text()}`);
  const { asset } = (await response.json()) as { asset: { id: string } };
  return asset.id;
}

test.use({ deviceScaleFactor: 2 });

const common = { mode: 'none', cursor: false, transparent: false, background: '#101014', fontSize: 84 };

const scenes = {
  effects: (_image: string) => [
    {
      ...common,
      text: 'Glitch the loud word',
      highlight: 'loud',
      highlightColor: '#ffd166',
      fx: 'glitch',
      fxWords: 'Glitch, loud',
      fxStart: 8,
      fxFrames: 30,
      vertical: 'top',
    },
    {
      ...common,
      transparent: true,
      text: 'A shimmer runs through',
      fx: 'shimmer',
      fxWords: 'shimmer',
      fxStart: 8,
      fxFrames: 30,
      fxColor: '#fde68a',
      vertical: 'center',
    },
    {
      ...common,
      transparent: true,
      text: 'Hop along these letters',
      fx: 'bounceDot',
      fxWords: 'along these',
      fxStart: 8,
      fxFrames: 30,
      fxHops: 5,
      fxColor: '#4cc9f0',
      vertical: 'bottom',
    },
  ],
  combined: (image: string) => [
    {
      ...common,
      text: 'Rise then glitch the word',
      enter: 'rise',
      enterStagger: 3,
      fx: 'glitch',
      fxWords: 'glitch',
      fxStart: 22,
      fxFrames: 24,
      vertical: 'top',
    },
    {
      ...common,
      transparent: true,
      text: 'Shimmer then collapse away',
      enter: 'pop',
      enterStagger: 2,
      fx: 'shimmer',
      fxWords: 'Shimmer',
      fxStart: 22,
      fxFrames: 24,
      exit: 'collapse',
      exitStart: 70,
      vertical: 'center',
    },
    {
      ...common,
      transparent: true,
      text: 'Picture while words pop in',
      enter: 'pop',
      fill: 'image',
      fillImage: image,
      fontWeight: '700',
      emphasisWords: 'Picture',
      emphasisScale: 1.3,
      fx: 'bounceDot',
      fxWords: 'words pop',
      fxStart: 22,
      fxFrames: 24,
      vertical: 'bottom',
    },
  ],
  fill: (image: string) => [
    {
      ...common,
      text: 'Picture inside the letters',
      fill: 'image',
      fillImage: image,
      fillImageScale: 1.2,
      fontSize: 120,
      fontWeight: '700',
      vertical: 'top',
    },
    {
      ...common,
      transparent: true,
      text: 'Gradient fill with glitch',
      fill: 'gradient',
      fx: 'glitch',
      fxWords: 'glitch',
      fxStart: 8,
      fxFrames: 30,
      vertical: 'center',
    },
    {
      ...common,
      transparent: true,
      mode: 'type',
      cursor: true,
      cursorStyle: 'waveform',
      cursorColor: '#4cc9f0',
      text: 'Speaking while typing',
      charsPerSecond: 12,
      vertical: 'bottom',
    },
  ],
};

for (const sample of [
  { name: 'desktop', preset: '16:9', width: 1440, height: 900 },
  { name: 'portrait', preset: '9:16', width: 430, height: 932 },
]) {
  for (const [scene, frames] of [
    ['effects', 20],
    ['fill', 22],
    ['combined', 30],
  ] as const) {
    test(`word effects ${scene} ${sample.name}`, async ({ page }) => {
      const { project } = await post('', { name: `Word fx ${scene} ${sample.name}`, preset: sample.preset });
      const image = await upload(project.id);
      const revision = (await (await fetch(`${api}/${project.id}`)).json()).project.revision as number;
      const props = scenes[scene](image);
      const commands = props.flatMap((p, i) => [
        { op: 'track.add', id: `trk_fx${i}`, kind: 'overlay', name: `Text ${i + 1}` },
        {
          op: 'clip.add',
          clip: {
            id: `clip_fx${i}`,
            kind: 'motion',
            trackId: `trk_fx${i}`,
            start: 0,
            length: 90,
            component: { type: 'template', id: 'typeText' },
            props: p,
            designDurationInFrames: 90,
          },
        },
      ]);
      await post(`/${project.id}/edits`, {
        projectId: project.id,
        expectedRevision: revision,
        requestId: `req_${crypto.randomUUID()}`,
        label: 'Word effects',
        commands,
      });
      await page.setViewportSize({ width: sample.width, height: sample.height });
      await page.goto(`${web}/?project=${project.id}`);
      const seek = page.getByLabel('Seek timeline');
      await seek.press('Home');
      await page.screenshot({ path: `${root}evidence/word-fx-${scene}-frame0-${sample.name}.png` });
      for (let i = 0; i < frames; i++) await seek.press('ArrowRight');
      if (scene !== 'fill') await expect(page.getByTestId('word-fx-layer').first()).toBeAttached();
      await expect(page.getByRole('alert')).toHaveCount(0);
      await page.screenshot({ path: `${root}evidence/word-fx-${scene}-${sample.name}.png` });
      await page
        .locator('.__remotion-player')
        .first()
        .screenshot({ path: `${root}evidence/word-fx-${scene}-closeup-${sample.name}.png` });
      for (let i = 0; i < 40; i++) await seek.press('ArrowRight');
      if (scene !== 'fill') await expect(page.getByTestId('word-fx-layer')).toHaveCount(0);
      await page.screenshot({ path: `${root}evidence/word-fx-${scene}-end-${sample.name}.png` });
    });
  }
}

// Regressions from the review of PR #66: each case is a single clip checked in the real browser at frame 31.
const base = { ...common, transparent: true, text: 'blue', fontSize: 40, fx: 'shimmer', fxWords: 'blue' };
const regressions: Record<string, { props: Record<string, unknown>; check: (page: Page) => Promise<void> }> =
  {
    'letters keep the emphasis size and opacity': {
      props: {
        ...base,
        enter: 'rise',
        enterUnit: 'letter',
        enterStagger: 0,
        emphasisWords: 'blue',
        emphasisScale: 2,
        emphasisAt: 0,
        emphasisFrames: 5,
        fxStart: 20,
        fxFrames: 24,
      },
      check: async (page) => {
        const sizes = await page
          .locator('[data-testid="word-fx-shimmer"] span')
          .evaluateAll((els) => els.map((el) => getComputedStyle(el).fontSize));
        expect(sizes.length).toBeGreaterThan(0);
        for (const size of sizes) expect(size).toBe('80px');
      },
    },
    'the effect waits for a delayed word reveal': {
      props: { ...base, mode: 'words', startFrame: 60, fxStart: 20, fxFrames: 24 },
      check: async (page) => {
        const opacities = await page
          .locator('[data-testid="word-fx-shimmer"] span')
          .evaluateAll((els) => els.map((el) => getComputedStyle(el).opacity));
        for (const o of opacities) expect(o).toBe('0');
      },
    },
    'an emoji is never split': {
      props: { ...base, text: '\u{1F680}', fxWords: '\u{1F680}', fxStart: 20, fxFrames: 24 },
      check: async (page) => {
        const texts = await page
          .locator('[data-testid="word-fx-shimmer"] span')
          .evaluateAll((els) => els.map((el) => el.textContent));
        expect(texts.length).toBeGreaterThan(0);
        for (const t of texts) expect(t).toBe('\u{1F680}');
      },
    },
    'zero intensity draws nothing': {
      props: { ...base, fxIntensity: 0, fxStart: 20, fxFrames: 24 },
      check: async (page) => {
        await expect(page.getByTestId('word-fx-layer')).toHaveCount(0);
        await expect(page.getByText('blue').first()).toBeVisible();
      },
    },
  };

for (const [name, { props, check }] of Object.entries(regressions)) {
  test(`review regression: ${name}`, async ({ page }) => {
    const { project } = await post('', { name: `Word fx regression`, preset: '16:9' });
    await post(`/${project.id}/edits`, {
      projectId: project.id,
      expectedRevision: project.revision,
      requestId: `req_${crypto.randomUUID()}`,
      label: 'Word fx regression',
      commands: [
        { op: 'track.add', id: 'trk_fx', kind: 'overlay', name: 'Text' },
        {
          op: 'clip.add',
          clip: {
            id: 'clip_fx',
            kind: 'motion',
            trackId: 'trk_fx',
            start: 0,
            length: 90,
            component: { type: 'template', id: 'typeText' },
            props,
            designDurationInFrames: 90,
          },
        },
      ],
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${web}/?project=${project.id}`);
    const seek = page.getByLabel('Seek timeline');
    await seek.press('Home');
    for (let i = 0; i < 31; i++) await seek.press('ArrowRight');
    await expect(page.getByRole('alert')).toHaveCount(0);
    if (name !== 'zero intensity draws nothing')
      await expect(page.getByTestId('word-fx-layer')).toBeAttached();
    await check(page);
  });
}
