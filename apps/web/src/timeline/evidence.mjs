import { chromium, expect } from '@playwright/test';

const browser = await chromium.launch();
try {
  for (const [width, height] of [
    [1440, 900],
    [430, 932],
  ]) {
    const page = await browser.newPage({ viewport: { width, height } });
    page.on('pageerror', console.error);
    await page.route('**/src/state/store.ts*', async (route) => {
      const response = await route.fetch();
      const original = await response.text();
      const tracks = ['caption', 'audio', 'overlay', 'video'].reverse().map((kind) => ({
        kind,
        id: `trk_${kind}`,
        name: kind[0].toUpperCase() + kind.slice(1),
        locked: false,
        muted: false,
        hidden: false,
      }));
      const assets = {},
        clips = {};
      for (const [i, [kind, start, length, label]] of [
        ['video', 0, 75, 'Sunrise.mov'],
        ['video', 75, 70, 'Summit.mov'],
        ['video', 145, 84, 'Coast.mov'],
        ['audio', 0, 229, 'Daybreak.wav'],
        ['motion', 10, 60, 'First light'],
        ['motion', 90, 72, 'The ascent'],
        ['caption', 25, 64, 'A new day begins'],
        ['caption', 108, 95, 'Above the clouds'],
      ].entries()) {
        const id = `clip_${i}`,
          assetId = `ast_${i}`;
        const props =
          kind === 'motion'
            ? {
                component: { type: 'builtin', id: 'title' },
                props: { text: label },
                designDurationInFrames: 120,
              }
            : kind === 'caption'
              ? { text: label }
              : { assetId };
        if (props.assetId)
          assets[assetId] = {
            id: assetId,
            kind,
            name: label,
            sha256: 'a'.repeat(64),
            mime: `${kind}/mp4`,
            length: 300,
          };
        clips[id] = {
          id,
          kind,
          start,
          length,
          in: 0,
          keys: {},
          values: {},
          trackId: `trk_${kind === 'motion' ? 'overlay' : kind}`,
          ...props,
        };
      }
      for (let i = 8; i < 500; i++)
        clips[`clip_${i}`] = { ...clips.clip_0, id: `clip_${i}`, start: 300 + i * 80 };
      const project = {
        id: 'prj_demo',
        schemaVersion: 1,
        name: 'Daybreak',
        revision: 1,
        preset: width === 430 ? '9:16' : '16:9',
        width: width === 430 ? 1080 : 1920,
        height: width === 430 ? 1920 : 1080,
        fps: 30,
        tracks,
        assets,
        clips,
        components: {},
        transitions: {},
        markers: {},
      };
      // A standalone fixture for the M1 scaffold while the integration harness is in development.
      const body = `${original.replace('export const useEditor = create(', 'const scaffold = create(')}
window.batches = [];
export const useEditor = create((set) => ({
 ...scaffold.getState(),
 project: ${JSON.stringify(project)},
 zoom: ${width === 430 ? 2 : 4},
 selection: ['clip_4'],
 select: selection=>set({selection}),
 setZoom: zoom=>set({zoom}),
 dispatch: async commands=>{window.batches.push(commands);return {ok:true}}
}));
playhead.set(48);
`;
      await route.fulfill({ response, body });
    });
    await page.goto('http://localhost:5391/');
    await page.waitForSelector('[data-clip]', { timeout: 4000 });
    await page.addStyleTag({
      content:
        '.app > :not(.app-timeline){display:none}.app{display:block;padding-top:15vh;background:#121316}.app-timeline{height:370px}',
    });
    await expect(page.locator('[data-clip]')).toHaveCount(8);
    await page.screenshot({ path: `/tmp/d-${width}.png` });
    if (width === 430) continue;
    const clip = page.locator('[data-clip=clip_4]');
    const { x, y } = await clip.boundingBox();
    const drag = async (dx, dy, cancelDrag = false, offset = 55) => {
      await page.mouse.move(x + offset, y + 20);
      await page.mouse.down();
      await page.mouse.move(x + offset + dx, y + 20 + dy, { steps: 5 });
      await expect(page.locator('.tl-draft')).toHaveAttribute('data-valid', String(!dy && dx < 200));
      if (cancelDrag) await page.keyboard.press('Escape');
      await page.mouse.up();
    };
    await drag(24, 0, true);
    await drag(24, -54);
    await drag(200, 0);
    await drag(24, 0);
    await drag(20, 0, false, 2);
    await page.keyboard.press('s');
    await page.locator('[data-clip=clip_5]').click({ modifiers: ['Shift'] });
    await page.getByText('Concat selected').click({ timeout: 1500 });
    const batches = await page.evaluate(() => window.batches);
    console.log(batches);
    expect(batches.map((b) => b[0].op)).toEqual(['clip.move', 'clip.trim', 'clip.split', 'clips.concat']);
  }
} finally {
  await browser.close();
}
