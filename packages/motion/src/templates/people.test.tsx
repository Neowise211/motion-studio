import { materializeProps } from '@motion-studio/core';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';

// Remotion's Img needs a video config; the plain element is enough to check what is drawn.
vi.mock('remotion', async (importOriginal) => ({
  ...(await importOriginal<typeof import('remotion')>()),
  Img: ({ src }: { src: string }) => <img alt="" src={src} />,
}));

import { Avatar } from './Avatar';
import { AvatarStack, popState, stackLayout } from './AvatarStack';
import { TEMPLATES } from './index';
import { easeOutBack, enterMotion, exitMotion, initialsOf, speechBars, tileRadius } from './people';
import { SpeakingIndicator } from './SpeakingIndicator';

const base = { frame: 0, duration: 120, fps: 30, width: 800, height: 450 };
const props = (id: string, patch = {}) => {
  const t = TEMPLATES[id];
  if (!t) throw new Error(id);
  return materializeProps(t.fields, patch);
};

it('pops with overshoot and settles at exactly 1', () => {
  expect(easeOutBack(0)).toBe(0);
  expect(easeOutBack(1)).toBe(1);
  expect(Math.max(...Array.from({ length: 21 }, (_, i) => easeOutBack(i / 20)))).toBeGreaterThan(1.05);
  expect(enterMotion(0, 'pop', 0, 14, 200).scale).toBe(0);
  expect(enterMotion(14, 'pop', 0, 14, 200)).toMatchObject({ scale: 1, opacity: 1, dy: 0 });
  expect(enterMotion(0, 'rise', 0, 10, 200).dy).toBeGreaterThan(0);
  expect(enterMotion(10, 'rise', 0, 10, 200).dy).toBe(0);
  expect(enterMotion(5, 'none', 0, 10, 200).scale).toBe(1);
});

it('exits by falling with gravity, fading or shrinking', () => {
  expect(exitMotion(10, 'fall', 20, 20, 500).dy).toBe(0);
  const half = exitMotion(30, 'fall', 20, 20, 500);
  expect(half.dy).toBeCloseTo(125); // quadratic: a quarter of the distance at half the time
  expect(half.rotate).toBeGreaterThan(0);
  expect(exitMotion(40, 'fall', 20, 20, 500).dy).toBe(500);
  expect(exitMotion(60, 'fade', 20, 20, 500).opacity).toBe(0);
  const shrunk = exitMotion(60, 'shrink', 20, 20, 500);
  expect(shrunk.scale).toBe(0);
  expect(shrunk.opacity).toBe(0);
  expect(exitMotion(60, 'none', 20, 20, 500).opacity).toBe(1);
});

it('keeps speech bars deterministic, bounded and inside the active window', () => {
  expect(speechBars(7, 40, 10, 0, 3)).toEqual(speechBars(7, 40, 10, 0, 3));
  expect(speechBars(7, 40, 10, 0, 3).heights).not.toEqual(speechBars(7, 40, 10, 0, 4).heights);
  expect(speechBars(7, 5, 10, 0, 3).level).toBe(0);
  expect(speechBars(7, 40, 10, 0, 3).level).toBe(1);
  expect(speechBars(7, 10_000, 10, 0, 3).level).toBe(1);
  const windowed = speechBars(7, 200, 10, 30, 3);
  expect(windowed.level).toBe(0);
  expect(windowed.heights.every((h) => h === 0)).toBe(true);
  for (let f = 0; f < 120; f += 7) {
    for (const h of speechBars(9, f, 0, 0, 5).heights) {
      expect(h).toBeGreaterThanOrEqual(0);
      expect(h).toBeLessThanOrEqual(1);
    }
  }
});

it('computes small geometry helpers', () => {
  expect(tileRadius('circle', 200, 10)).toBe(100);
  expect(tileRadius('square', 200, 10)).toBe(0);
  expect(tileRadius('roundedSquare', 200, 500)).toBe(100);
  expect(initialsOf(' abcd ')).toBe('ABC');
  expect(stackLayout(3, 100, 0.3)).toEqual({ offsets: [0, 70, 140], total: 240 });
  expect(popState(0, 0, 0, 5, 10).scale).toBe(0);
  expect(popState(2, 1, 0, 5, 10).scale).toBe(0);
  expect(popState(100, 4, 0, 5, 10)).toEqual({ scale: 1, opacity: 1 });
});

it('renders an avatar at the first frame, mid animation and the last frame', () => {
  const p = props('avatar', { speaking: 'both', exit: 'fall', exitStart: 100, exitFrames: 15 });
  const first = renderToStaticMarkup(<Avatar {...base} frame={0} props={p} />);
  expect(first).toContain('avatar-tile');
  expect(first).toContain('scale(0)');
  expect(first).toContain('AL');
  expect(first).toContain('Alex');
  expect(first).not.toContain('avatar-speaking');
  const mid = renderToStaticMarkup(<Avatar {...base} frame={50} props={p} />);
  expect(mid).toContain('avatar-speaking-left');
  expect(mid).toContain('avatar-speaking-right');
  expect(mid).not.toContain('scale(0)');
  const last = renderToStaticMarkup(<Avatar {...base} frame={119} props={p} />);
  expect(last).toContain('rotate(14deg)');
  expect(last).toContain('avatar-speaking');
});

it('shows the speaking waveform on one side only and draws an image when one resolves', () => {
  const right = renderToStaticMarkup(
    <Avatar {...base} frame={60} props={props('avatar', { speaking: 'right' })} />,
  );
  expect(right).toContain('avatar-speaking-right');
  expect(right).not.toContain('avatar-speaking-left');
  const none = renderToStaticMarkup(
    <Avatar {...base} frame={60} props={props('avatar', { speaking: 'none' })} />,
  );
  expect(none).not.toContain('avatar-speaking');
  const image = renderToStaticMarkup(
    <Avatar
      {...base}
      frame={60}
      props={props('avatar', { image: 'ast_face' })}
      assetUrls={{ ast_face: 'blob:face' }}
    />,
  );
  expect(image).toContain('blob:face');
  expect(image).not.toContain('>AL<');
  const missing = renderToStaticMarkup(
    <Avatar {...base} frame={60} props={props('avatar', { image: 'ast_face' })} />,
  );
  expect(missing).toContain('AL');
});

it('stacks avatars with a badge and pops them in order', () => {
  const p = props('avatarStack');
  const first = renderToStaticMarkup(<AvatarStack {...base} frame={0} props={p} />);
  expect(first).toContain('avatar-stack-item-4');
  expect(first).not.toContain('avatar-stack-item-5');
  expect(first).toContain('avatar-stack-badge');
  expect(first).toContain('+3');
  const last = renderToStaticMarkup(<AvatarStack {...base} frame={119} props={p} />);
  expect(last).not.toContain('scale(0)');
  const noBadge = renderToStaticMarkup(
    <AvatarStack {...base} frame={119} props={props('avatarStack', { count: '', avatars: 5 })} />,
  );
  expect(noBadge).not.toContain('avatar-stack-badge');
  expect(noBadge).toContain('avatar-stack-item-5');
});

it('renders the standalone speaking indicator only while active unless shown at rest', () => {
  const p = props('speakingIndicator', { bars: 5 });
  expect(renderToStaticMarkup(<SpeakingIndicator {...base} frame={0} props={p} />)).not.toContain(
    'speaking-indicator',
  );
  const active = renderToStaticMarkup(<SpeakingIndicator {...base} frame={60} props={p} />);
  expect(active).toContain('data-active="true"');
  expect(active.match(/border-radius/g)).toHaveLength(5);
  const rest = renderToStaticMarkup(
    <SpeakingIndicator {...base} frame={0} props={props('speakingIndicator', { restVisible: true })} />,
  );
  expect(rest).toContain('data-active="false"');
});
