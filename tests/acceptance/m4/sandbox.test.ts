// M4 locked acceptance: generated TSX compiles on the server, runs only in QuickJS, returns validated inert trees,
// is deterministic per frame, and cannot reach host capabilities. ADR-005.
import { SCENE_LIMITS, type SceneInput, type SceneNode } from '@motion-studio/core';
import { compileDefinition, createSceneRunner, validateSceneTree } from '@motion-studio/sandbox';
import { spring } from 'remotion';
import { beforeAll, describe, expect, it } from 'vitest';

type Runner = Awaited<ReturnType<typeof createSceneRunner>>;
let runner: Runner;
beforeAll(async () => {
  runner = await createSceneRunner();
});

const input = (frame: number, props: SceneInput['props'] = {}): SceneInput => ({
  frame,
  duration: 90,
  fps: 30,
  width: 1080,
  height: 1920,
  props,
});

function compile(source: string): string {
  const res = compileDefinition(source);
  if (!res.ok) throw new Error(`compile failed: ${JSON.stringify(res.error)}`);
  return res.value.compiled;
}

function textOf(node: SceneNode | string | number): string {
  if (typeof node !== 'object') return String(node);
  return node.children.map(textOf).join('');
}

function renderText(compiled: string, frame: number, props: SceneInput['props'] = {}): string {
  runner.beginFrame();
  const res = runner.render(compiled, input(frame, props));
  if (!res.ok) throw new Error(res.error.message);
  return textOf(res.value);
}

const STAGGER = `
import { AbsoluteFill, interpolate, spring } from 'remotion';
export default function Scene({ frame, fps, props }) {
  const letters = String(props.title).split('');
  return (
    <AbsoluteFill style={{ backgroundColor: props.bg }}>
      {letters.map((ch, i) => {
        const o = interpolate(frame - i * 2, [0, 15], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
        const y = spring({ frame: frame - i * 2, fps }) * 40;
        return <span key={i} style={{ opacity: o, transform: 'translateY(' + (40 - y) + 'px)', fontSize: 120, color: props.color }}>{ch}</span>;
      })}
    </AbsoluteFill>
  );
}
`;

describe('M4 compile', () => {
  it('compiles idiomatic Remotion-style TSX with loops and helpers', () => {
    const res = compileDefinition(STAGGER);
    expect(res.ok).toBe(true);
  });

  it('rejects imports other than remotion, a missing default export, and oversized source', () => {
    for (const bad of [
      `import fs from 'fs';\nexport default function S(){ return <div/> }`,
      `import x from 'react-dom';\nexport default function S(){ return <div/> }`,
      `export const notDefault = 1;`,
      `export default function S(){ return <div>{'${'x'.repeat(40 * 1024)}'}</div> }`,
      `export default function S( { return <div/> }`,
    ]) {
      const res = compileDefinition(bad);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error.code).toBe('COMPILE_ERROR');
        expect(res.error.message.length).toBeGreaterThan(0);
      }
    }
  });
});

describe('M4 sandboxed evaluation', () => {
  it('returns an inert, validated element tree with the props applied', () => {
    const compiled = compile(STAGGER);
    runner.beginFrame();
    const res = runner.render(compiled, input(30, { title: 'Hi there', bg: '#101014', color: '#ffffff' }));
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.type).toBe('AbsoluteFill');
    expect(textOf(res.value)).toBe('Hi there');
    expect(JSON.parse(JSON.stringify(res.value))).toEqual(res.value);
  });

  it('is deterministic per frame regardless of seek order (fresh runtime per sample)', () => {
    const compiled = compile(`
      let calls = 0;
      export default function Scene({ frame }) { calls += 1; return <div>{frame + ':' + calls}</div>; }
    `);
    const a = renderText(compiled, 7);
    renderText(compiled, 8);
    const b = renderText(compiled, 7);
    expect(a).toBe(b);
  });

  it('has no host capabilities: fetch, require, process, document, Date and timers are absent', () => {
    const compiled = compile(`
      export default function Scene() {
        const names = [typeof fetch, typeof XMLHttpRequest, typeof process, typeof document, typeof window,
          typeof Date, typeof setTimeout, typeof WebAssembly];
        return <div>{names.join(',')}</div>;
      }
    `);
    expect(renderText(compiled, 0)).toBe(
      'undefined,undefined,undefined,undefined,undefined,undefined,undefined,undefined',
    );
  });

  it('does not provide ambient randomness', () => {
    const compiled = compile(`export default function S() { return <div>{String(Math.random())}</div>; }`);
    runner.beginFrame();
    expect(runner.render(compiled, input(0)).ok).toBe(false);
  });

  it('interrupts an infinite loop and keeps working afterwards', () => {
    const loop = compile(`export default function S() { while (true) {} return <div/>; }`);
    runner.beginFrame();
    const t0 = Date.now();
    const res = runner.render(loop, input(0), { deadlineMs: 50 });
    expect(res.ok).toBe(false);
    expect(Date.now() - t0).toBeLessThan(2000);
    expect(renderText(compile(`export default function S() { return <div>ok</div>; }`), 0)).toBe('ok');
  });

  it('uses Remotion semantics for spring', () => {
    const compiled = compile(`
      import { spring } from 'remotion';
      export default function S({ frame, fps }) { return <div>{spring({ frame, fps }).toFixed(5)}</div>; }
    `);
    expect(renderText(compiled, 6)).toBe(spring({ frame: 6, fps: 30 }).toFixed(5));
  });
});

describe('M4 limits', () => {
  const N = SCENE_LIMITS.maxNodesPerClip;
  const tree = (elements: number) => ({
    type: 'div',
    props: {},
    children: Array.from({ length: elements - 1 }, () => ({ type: 'span', props: {}, children: ['x'] })),
  });
  it('accepts exactly maxNodesPerClip elements and rejects one more (text children are not elements)', () => {
    expect(validateSceneTree(tree(N)).ok).toBe(true);
    expect(validateSceneTree(tree(N + 1)).ok).toBe(false);
  });

  it('enforces the aggregate per-frame element budget and resets it at beginFrame', () => {
    const perClip = 500;
    const compiled = compile(`
      export default function S() {
        return <div>{Array.from({ length: ${perClip - 1} }, (_, i) => <span key={i} />)}</div>;
      }
    `);
    const fits = Math.floor(SCENE_LIMITS.maxNodesPerFrame / perClip);
    runner.beginFrame();
    for (let i = 0; i < fits; i++) expect(runner.render(compiled, input(0)).ok).toBe(true);
    expect(runner.render(compiled, input(0)).ok).toBe(false);
    runner.beginFrame();
    expect(runner.render(compiled, input(0)).ok).toBe(true);
  });
});

describe('M4 tree validation', () => {
  const ok = (tree: unknown) => validateSceneTree(tree).ok;
  it('accepts allowed tags, styles and asset images', () => {
    expect(ok({ type: 'div', props: { style: { opacity: 0.5, color: '#fff' } }, children: ['x'] })).toBe(
      true,
    );
    expect(ok({ type: 'img', props: { src: 'asset:ast_1' }, children: [] })).toBe(true);
  });
  it('rejects scripts, handlers, raw HTML, remote URLs and oversized trees', () => {
    expect(ok({ type: 'script', props: {}, children: ['alert(1)'] })).toBe(false);
    expect(ok({ type: 'div', props: { onClick: 'x' }, children: [] })).toBe(false);
    expect(ok({ type: 'div', props: { dangerouslySetInnerHTML: { __html: '<b>' } }, children: [] })).toBe(
      false,
    );
    expect(ok({ type: 'img', props: { src: 'https://example.com/a.png' }, children: [] })).toBe(false);
    expect(
      ok({
        type: 'div',
        props: { style: { backgroundImage: 'url(https://example.com/a.png)' } },
        children: [],
      }),
    ).toBe(false);
    const wide = {
      type: 'div',
      props: {},
      children: Array.from({ length: 5000 }, () => ({ type: 'span', props: {}, children: [] })),
    };
    expect(ok(wide)).toBe(false);
    let deep: unknown = { type: 'div', props: {}, children: [] };
    for (let i = 0; i < 40; i++) deep = { type: 'div', props: {}, children: [deep] };
    expect(ok(deep)).toBe(false);
  });
});
