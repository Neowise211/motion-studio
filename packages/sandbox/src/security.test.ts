import { SCENE_LIMITS as limits } from '@motion-studio/core';
import { QuickJSRuntime, QuickJSWASMModule } from 'quickjs-emscripten-core';
import { Easing, interpolateColors, random } from 'remotion';
import { expect, it, vi } from 'vitest';
import { compileDefinition, createSceneRunner, validateSceneTree } from './index';
import { createCachedSceneRunner } from './runner';

const input = { frame: 7, duration: 60, fps: 30, width: 1080, height: 1920, props: {} };
const compile = (body: string) => {
  const result = compileDefinition(`export default function Scene({frame}){${body}}`);
  if (!result.ok) throw new Error(result.error.message);
  return result.value.compiled;
};

it('checks original imports, syntax and UTF-8 byte size with positions', () => {
  for (const code of [
    "import type {X} from 'fs';",
    "export * from 'other';",
    "const x=require('fs');",
    'const x=require(name);',
    "const x=import /* gap */ ('remotion');",
    'const x=async()=>1;',
    `/*${'界'.repeat(12000)}*/`,
    'const x=;',
  ]) {
    expect(compileDefinition(`export default ()=> <div/>;\n${code}`)).toMatchObject({
      ok: false,
      error: {
        code: 'COMPILE_ERROR',
        diagnostics: [{ line: expect.any(Number), column: expect.any(Number) }],
      },
    });
  }
  expect(compileDefinition("export default ()=> <div>import('x')</div>")).toMatchObject({ ok: true });
});

it('releases failed samples and never formats guest exceptions', async () => {
  const runner = await createSceneRunner();
  for (const body of [
    'throw {get message(){while(true){}},toString(){while(true){}}};',
    'throw "private guest string";',
    'const load=require;return <div>{load("fs")}</div>;',
    'return <div>{random(null)}</div>;',
    'return <div>{new ArrayBuffer(32000000).byteLength}</div>;',
    'return <div>{"界".repeat(30000)}</div>;',
    'function recurse(){return recurse()}return recurse();',
    'return {toJSON(){while(true){}}};',
    'return <div onClick="bad" />;',
  ]) {
    runner.beginFrame();
    const result = runner.render(compile(body), input);
    expect(result.ok, body).toBe(false);
    expect(JSON.stringify(result)).not.toContain('private guest');
  }
  const good = compile(
    'return <div>{[typeof Promise,typeof performance,typeof Atomics,typeof SharedArrayBuffer].join()}</div>;',
  );
  for (let n = 0; n < 25; n++) {
    runner.beginFrame();
    expect(runner.render(good, input)).toMatchObject({
      ok: true,
      value: { children: ['undefined,undefined,undefined,undefined'] },
    });
  }
});

it('uses seeded Remotion helpers and composes functions and fragments in the guest', async () => {
  const runner = await createSceneRunner();
  const code = compile(
    `const Label=({children})=><span>{children}</span>;return <><Label>{[random("seed"),Easing.quad(.5),interpolateColors(.5,[0,1],["#000","#fff"])].join()}</Label></>;`,
  );
  expect(runner.render(code, input)).toMatchObject({
    ok: true,
    value: {
      children: [
        {
          type: 'span',
          children: [
            [random('seed'), Easing.quad(0.5), interpolateColors(0.5, [0, 1], ['#000', '#fff'])].join(),
          ],
        },
      ],
    },
  });
});

it('keeps JSX factories from colliding with component parameters and supports old compiled scenes', async () => {
  const runner = await createSceneRunner();
  const current = compile('function Card({h}) { return <span>{h}</span>; } return <Card h="ok"/>;');
  expect(runner.render(current, input)).toMatchObject({ ok: true, value: { children: ['ok'] } });
  const old = 'exports.default=()=>h("div",null,"legacy");';
  expect(runner.render(old, input)).toMatchObject({ ok: true, value: { type: 'div', children: ['legacy'] } });
});
it('charges cached trees against aggregate frame limits and resets on beginFrame', async () => {
  const runner = await createCachedSceneRunner();
  const code = compile(`return <div>{Array(${limits.maxNodesPerClip - 1}).fill(<span/>)}</div>;`);
  for (let i = 0; i < limits.maxNodesPerFrame / limits.maxNodesPerClip; i++)
    expect(runner.render(code, input).ok).toBe(true);
  const small = compile('return <div/>;');
  expect(runner.render(small, input).ok).toBe(false);
  runner.beginFrame();
  expect(runner.render(small, input).ok).toBe(true);
  const large = compile(
    'return <div>{Array(15).fill(<img src="asset:ast_a" alt={"a".repeat(4000)}/>)}</div>;',
  );
  for (let i = 0; i < 17; i++) expect(runner.render(large, input).ok).toBe(true);
  expect(runner.render(large, input).ok).toBe(false);
  expect(runner.render(small, input).ok).toBe(false);
});
it('rejects malformed styles, external SVG paints, raw markup and invalid text', () => {
  for (const [type, props] of [
    ['linearGradient', { href: 'other#foo' }],
    ['use', { href: 'https://example.com/icon.svg#x' }],
    ['use', { xlinkHref: 'data:image/svg+xml,<svg/>' }],
    ['use', { 'xlink:href': 'javascript:alert(1)' }],
    ['pattern', { href: 'https://example.com/p.svg#p' }],
    ['path', { fill: 'url(https://example.com)' }],
    ['path', { fill: 'url(data:image/svg+xml;base64,PHN2Zz4=)' }],
    ['rect', { filter: 'url(https://example.com/f.svg#x)' }],
    ['rect', { mask: 'url(data:image/png;base64,AA==)' }],
    ['rect', { clipPath: 'url(javascript:alert(1))' }],
    ['feMorphology', { operator: 'over', radius: 2 }],
    ['feTurbulence', { type: 'matrix' }],
    ['feTurbulence', { numOctaves: 50 }],
    ['script', {}],
    ['iframe', { src: 'https://example.com' }],
    ['foreignObject', {}],
    ['object', {}],
    ['embed', {}],
    ['style', {}],
    ['link', {}],
    ['div', { style: { transform: 'scale(1) url(#id)' } }],
    ['div', { style: { color: 'var(--evil)' } }],
    ['div', { style: { background: 'linear-gradient(red, url(x))' } }],
    ['div', { style: { background: 'url(https://example.com/bg.png)' } }],
    ['div', { style: { backgroundImage: 'url(data:image/svg+xml,<svg/>)' } }],
    ['div', { style: { maskImage: 'url(https://example.com/mask.png)' } }],
    ['div', { style: { WebkitMaskImage: 'url(#external)' } }],
    ['div', { style: { mask: 'url(https://example.com/mask.svg#m)' } }],
    ['div', { style: { clipPath: 'url(https://example.com/clip.svg#c)' } }],
    ['div', { style: { filter: 'url(https://example.com/f.svg#f)' } }],
    ['div', { style: { filter: 'blur(4px) url(#glow)' } }],
    ['div', { style: { backdropFilter: 'url(https://example.com/f.svg#f)' } }],
    ['div', { style: { backdropFilter: 'url(#glow)' } }],
    ['div', { style: { background: 'linear-gradient(red, blue); background-image: url(x)' } }],
    ['div', { style: { background: 'linear-gradient(red, blue)} body{display:none}' } }],
    ['div', { style: { background: 'expression(alert(1))' } }],
    ['div', { style: { boxShadow: '0 4px 12px #000; position: fixed' } }],
    ['div', { style: { boxShadow: '0 4px 12px url(x)' } }],
    ['div', { style: { boxShadow: '0 4px 12px #000} .x{color:red}' } }],
    ['div', { style: { gridTemplateColumns: 'repeat(1, url(https://evil.com))' } }],
    ['div', { style: { color: 'javascript:alert(1)' } }],
    ['div', { style: { transform: 'translate(10px,)' } }],
    ['div', { style: { transform: 'rotate(45deg); background: red' } }],
    ['div', { style: { filter: 'drop-shadow(0 2px 4px expression(1))' } }],
    ['div', { style: { outline: '1px solid #fff; content: "x"' } }],
    ['span', { style: { opacity: 2 } }],
    ['span', JSON.parse('{"__proto__":{}}')],
    ['div', { ref: 'x' }],
    ['img', { src: 'asset:../no' }],
    ['img', { src: 'javascript:alert(1)' }],
    ['div', { dangerouslySetInnerHTML: { __html: 'raw' } }],
  ])
    expect(validateSceneTree({ type, props, children: [] }).ok, `${type} ${JSON.stringify(props)}`).toBe(
      false,
    );
  expect(
    validateSceneTree({ type: 'span', props: {}, children: ['x'.repeat(limits.maxTextLength), 'y'] }).ok,
  ).toBe(false);
});

it('replaces a module that aborts while disposing a failed sample for all live runners', async () => {
  const runner = await createSceneRunner();
  const sibling = await createCachedSceneRunner();
  const runtimes = vi.spyOn(QuickJSWASMModule.prototype, 'newRuntime');
  const dispose = QuickJSRuntime.prototype.dispose;
  const cleanup = vi.spyOn(QuickJSRuntime.prototype, 'dispose').mockImplementationOnce(function (
    this: QuickJSRuntime,
  ) {
    dispose.call(this);
    throw new WebAssembly.RuntimeError('Aborted(list_empty(gc_obj_list))');
  });
  try {
    expect(runner.render(compile('throw 1;'), input).ok).toBe(false);
    const good = compile('return <div>ok</div>;');
    expect(sibling.render(good, input).ok).toBe(true);
    expect(runner.render(good, input).ok).toBe(true);
    const [failed, replacement, reused] = runtimes.mock.contexts;
    expect(replacement).not.toBe(failed);
    expect(reused).toBe(replacement);
  } finally {
    cleanup.mockRestore();
    runtimes.mockRestore();
  }
});

it('distinguishes a guest timeout from an exception within the frame budget', async () => {
  const runner = await createSceneRunner();
  expect(runner.render(compile('while (true) {}'), input, { deadlineMs: 5 })).toMatchObject({
    ok: false,
    error: { message: 'Scene timed out.' },
  });
  expect(runner.render(compile('throw 1;'), input)).toMatchObject({
    ok: false,
    error: { message: 'Scene failed in the sandbox.' },
  });
});

it('resolves computed Remotion helper reads even when the scene catches the first access', async () => {
  const runner = await createSceneRunner();
  for (const object of ['globalThis', 'require("remotion")']) {
    const code = compile(`try {
      const helper = ${object}[["inter","polate","Colors"].join("")];
      return <div>{helper(.5,[0,1],["#000","#fff"])}</div>;
    } catch { return <div>missing</div>; }`);
    expect(runner.render(code, input)).toMatchObject({
      ok: true,
      value: { children: [interpolateColors(0.5, [0, 1], ['#000', '#fff'])] },
    });
  }
});

it('checks content on cache hits even when serialized scene inputs hash alike', async () => {
  const runner = await createCachedSceneRunner();
  const scene = compileDefinition('export default ({props}) => <div>{props.id}</div>');
  if (!scene.ok) throw new Error(scene.error.message);
  // These props produce the same FNV-1a hash with the input above.
  for (const id of ['ru7ulf', '1j2l3x3', 'ru7ulf']) {
    expect(runner.render(scene.value.compiled, { ...input, props: { id } })).toMatchObject({
      ok: true,
      value: { children: [id] },
    });
  }
});

it('stops deep JSX before serialization and keeps the same module for the next sample', async () => {
  const runner = await createSceneRunner();
  const runtimes = vi.spyOn(QuickJSWASMModule.prototype, 'newRuntime');
  try {
    for (const body of [
      'let x = <div/>; for(let i=0;i<10000;i++) x=<div>{x}</div>; return x;',
      'let x = <div/>; for(let i=0;i<10000;i++) x=<>{x}</>; return x;',
      'const Nest=()=> <Nest/>; return <Nest/>;',
      'const x=interpolateColors; let y=<div/>; for(let i=0;i<64;i++) y=<div>{y}</div>; return y;',
    ]) {
      runner.beginFrame();
      expect(runner.render(compile(body), input)).toMatchObject({
        ok: false,
        error: { message: 'Scene element nesting exceeds 64 levels.' },
      });
    }
    expect(runner.render(compile('return <div>ok</div>;'), input).ok).toBe(true);
    expect(new Set(runtimes.mock.contexts).size).toBe(1);
  } finally {
    runtimes.mockRestore();
  }
});

it('lets a sibling wait for recovery after back-to-back aborts', async () => {
  const runner = await createSceneRunner();
  const sibling = await createCachedSceneRunner();
  function abort(): never {
    throw new WebAssembly.RuntimeError('Aborted(list_empty(gc_obj_list))');
  }
  const runtimes = vi
    .spyOn(QuickJSWASMModule.prototype, 'newRuntime')
    .mockImplementationOnce(abort)
    .mockImplementationOnce(abort);
  try {
    const good = compile('return <div>ok</div>;');
    expect(runner.render(good, input).ok).toBe(false);
    expect(runner.render(good, input).ok).toBe(false);
    expect(sibling.render(good, input)).toMatchObject({ ok: false, error: { recovering: true } });
    await Promise.all([runner.ready(), sibling.ready()]);
    expect(sibling.render(good, input).ok).toBe(true);
  } finally {
    runtimes.mockRestore();
  }
});

it('retries descriptor reads of computed helpers with the full prelude', async () => {
  const runner = await createSceneRunner();
  for (const target of ['globalThis', 'require("remotion")']) {
    for (const read of [
      'Object.getOwnPropertyDescriptor(target,key)',
      'Reflect.getOwnPropertyDescriptor(target,key)',
      'Object.getOwnPropertyDescriptors(target)[key]',
    ]) {
      runner.beginFrame();
      const code = compile(`const target=${target}, key=['inter','polate','Colors'].join('');
        return <div>{typeof ${read}.value}</div>;`);
      expect(runner.render(code, input)).toMatchObject({ ok: true, value: { children: ['function'] } });
    }
  }
});

it.each([
  ['nested child arrays', 'let a=[]; for(let i=0;i<1e3;i++) a=[a]; return <div>{a}</div>;'],
  ['plain object output', 'let a={}; for(let i=0;i<1e3;i++) a={a}; return a;'],
  ['plain object children', 'let a={}; for(let i=0;i<1e3;i++) a={a}; return <div>{a}</div>;'],
  ['deep JSON.parse', "return JSON.parse('['.repeat(1e5)+']'.repeat(1e5));"],
])('rejects %s without replacing the module', async (name, body) => {
  const runner = await createSceneRunner();
  const runtimes = vi.spyOn(QuickJSWASMModule.prototype, 'newRuntime');
  try {
    expect(runner.render(compile(body), input)).toEqual({
      ok: false,
      error: {
        // Guest exceptions keep their message and first scene.js frame (precise errors, lane G2).
        message:
          name === 'deep JSON.parse'
            ? expect.stringMatching(/^stack overflow\s+at Scene \(scene\.js:\d+:\d+\)$/)
            : 'Scene element nesting exceeds 64 levels.',
      },
    });
    runner.beginFrame();
    expect(runner.render(compile('return <div>ok</div>;'), input).ok).toBe(true);
    expect(runtimes.mock.contexts).toHaveLength(2);
    expect(runtimes.mock.contexts[1]).toBe(runtimes.mock.contexts[0]);
  } finally {
    runtimes.mockRestore();
  }
});

it('preserves order and skips empty JSX children while flattening', async () => {
  const runner = await createSceneRunner();
  const scene = compile('return <div>{[1, [false, null, ["two", [], true]], 3]}{4}</div>;');
  expect(runner.render(scene, input)).toMatchObject({ ok: true, value: { children: [1, 'two', 3, 4] } });
});
