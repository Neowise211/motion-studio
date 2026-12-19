import { SCENE_LIMITS as limits } from '@motion-studio/core';
import { Easing, interpolateColors, random } from 'remotion';
import { expect, it } from 'vitest';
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
    ['path', { fill: 'url(https://example.com)' }],
    ['div', { style: { transform: 'scale(1) url(#id)' } }],
    ['div', { style: { color: 'var(--evil)' } }],
    ['div', { style: { background: 'linear-gradient(red, url(x))' } }],
    ['span', { style: { opacity: 2 } }],
    ['span', JSON.parse('{"__proto__":{}}')],
    ['div', { ref: 'x' }],
    ['img', { src: 'asset:../no' }],
    ['div', { dangerouslySetInnerHTML: { __html: 'raw' } }],
  ])
    expect(validateSceneTree({ type, props, children: [] }).ok).toBe(false);
  expect(
    validateSceneTree({ type: 'span', props: {}, children: ['x'.repeat(limits.maxTextLength), 'y'] }).ok,
  ).toBe(false);
});
