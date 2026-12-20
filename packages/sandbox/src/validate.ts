import {
  SCENE_LIMITS as limits,
  type Result,
  SCENE_TAGS,
  type SceneNode,
  type SceneTag,
} from '@motion-studio/core';

export const reject = (message: string) => ({ ok: false as const, error: { message } });
type Rule = (value: unknown) => boolean;
const record = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype;
const number = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 100000;
const numeric = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i;
const unit = (v: unknown, suffix: RegExp) => {
  if (number(v)) return true;
  if (typeof v !== 'string') return false;
  const raw = v.replace(suffix, '');
  return numeric.test(raw) && number(Number(raw));
};
const scalar: Rule = (v) => unit(v, /$/);
const length: Rule = (v) => unit(v, /px$|%$/);
// A single number (px) stays valid, as it was before the multi-value grammar (#40).
const lengths = (v: unknown, max = 4) =>
  number(v) ||
  (typeof v === 'string' && v.trim().split(/\s+/).length <= max && v.trim().split(/\s+/).every(length));
const opacity: Rule = (v) => scalar(v) && Number(v) >= 0 && Number(v) <= 1;
const oneOf =
  (options: string): Rule =>
  (v) =>
    typeof v === 'string' && options.split(' ').includes(v);
const color: Rule = (v) =>
  typeof v === 'string' &&
  (/^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(v) ||
    /^(?:transparent|currentColor|black|white|red|blue|green|yellow|orange|purple|gray|grey|pink)$/.test(v) ||
    /^(?:rgb|hsl)a?\([\d.,% /+-]+\)$/i.test(v));
const id = /^[a-zA-Z_][\w-]{0,63}$/;
const paint: Rule = (v) =>
  color(v) || v === 'none' || (typeof v === 'string' && /^url\(#[a-zA-Z_][\w-]{0,63}\)$/.test(v));
const gradient: Rule = (v) => {
  if (typeof v !== 'string' || !/^(linear|radial)-gradient\(.+\)$/.test(v)) return false;
  const body = v.slice(v.indexOf('(') + 1, -1).replace(/(?:rgb|hsl)a?\([\d.,% /+-]+\)/gi, '#fff');
  const stops = body.split(',').map((s) => s.trim());
  if (/^(?:[+-]?[\d.]+deg|to (?:right|left|top|bottom)|circle|ellipse)$/.test(stops[0] ?? '')) stops.shift();
  return (
    stops.length >= 2 &&
    stops.every((s) => {
      const [c, ...rest] = s.split(/\s+/);
      return color(c) && rest.length <= 2 && rest.every(length);
    })
  );
};
const transform: Rule = (v) => {
  if (v === 'none') return true;
  if (typeof v !== 'string' || !v.trim()) return false;
  const functions =
    /(translate(?:[XYZ]|3d)?|scale(?:[XYZ]|3d)?|rotate[XYZ]?|skew[XY]?|matrix|perspective)\(([^()]*)\)\s*/gy;
  let offset = 0;
  while (offset < v.length) {
    const match = functions.exec(v);
    if (!match) return false;
    const [, name = '', args = ''] = match;
    const values = args.trim().split(/[\s,]+/);
    if (
      values.length > 6 ||
      !values.every((x) =>
        /^(rotate|skew)/.test(name)
          ? unit(x, /deg$/)
          : /^(translate|perspective)/.test(name)
            ? length(x)
            : scalar(x),
      )
    )
      return false;
    offset = functions.lastIndex;
  }
  return true;
};
const fontWeight: Rule = (v) =>
  oneOf('bold normal lighter bolder')(v) || (scalar(v) && Number(v) >= 1 && Number(v) <= 1000);
const fontFamily: Rule = (v) => typeof v === 'string' && /^[\w ,'"-]{1,128}$/.test(v);
const styleRules = new Map<string, Rule>();
function style(names: string, rule: Rule) {
  for (const name of names.split(' ')) styleRules.set(name, rule);
}
style(
  'width height minWidth maxWidth minHeight maxHeight top left bottom right marginTop marginLeft marginBottom marginRight paddingLeft paddingTop paddingRight paddingBottom gap borderRadius borderWidth fontSize lineHeight letterSpacing rowGap columnGap wordSpacing',
  length,
);
style('margin padding inset', (v) => lengths(v));
style('opacity', opacity);
style('color backgroundColor borderColor', color);
style('fill stroke', paint);
style('background', (v) => color(v) || gradient(v));
style('backgroundImage', gradient);
style('transform', transform);
style(
  'transformOrigin',
  (v) =>
    typeof v === 'string' &&
    v.split(' ').length <= 3 &&
    v.split(' ').every((x) => length(x) || oneOf('left right top bottom center')(x)),
);
style('fontWeight', fontWeight);
style('fontFamily', fontFamily);
style('fontStyle', oneOf('normal italic'));
style('position', oneOf('relative absolute static'));
style('display', oneOf('flex block inline inline-block inline-flex contents grid none'));
style(
  'alignItems justifyContent alignSelf',
  oneOf('center flex-start flex-end stretch baseline space-between space-around space-evenly'),
);
style('flexDirection', oneOf('row column row-reverse column-reverse'));
style('flex zIndex strokeWidth', scalar);
style('overflow', oneOf('hidden visible clip'));
style('textAlign', oneOf('left center right justify'));
style('whiteSpace', oneOf('pre pre-wrap normal nowrap'));
style('objectFit', oneOf('contain cover fill none'));
style('borderStyle', oneOf('solid dashed dotted none'));
style('boxSizing', oneOf('border-box content-box'));
style('flexWrap', oneOf('nowrap wrap wrap-reverse'));
style('flexGrow flexShrink aspectRatio pathLength strokeDashoffset', scalar);
style('pointerEvents', oneOf('none'));
style('visibility', oneOf('visible hidden collapse'));
style('textDecoration', oneOf('none underline line-through'));
style('textTransform', oneOf('none capitalize uppercase lowercase'));
style(
  'fontVariantNumeric',
  oneOf(
    'normal ordinal slashed-zero lining-nums oldstyle-nums proportional-nums tabular-nums diagonal-fractions stacked-fractions',
  ),
);
style('mixBlendMode', oneOf('normal multiply screen overlay darken lighten'));
const borderSide: Rule = (v) => {
  if (v === 'none') return true;
  if (typeof v !== 'string') return false;
  const parts = v.trim().split(/\s+/);
  if (parts.length > 3) return false;
  let hasLength = false,
    hasStyle = false,
    hasColor = false;
  for (const part of parts) {
    if (length(part) && !hasLength) hasLength = true;
    else if (oneOf('solid dashed dotted none')(part) && !hasStyle) hasStyle = true;
    else if (color(part) && !hasColor) hasColor = true;
    else return false;
  }
  return true;
};
style('border borderTop borderRight borderBottom borderLeft', borderSide);
const shadows = (v: unknown, insetAllowed: boolean) => {
  if (typeof v !== 'string' || v.includes('url(')) return false;
  return (
    v.split(/\s*,\s*/).length <= 3 &&
    v.split(/\s*,\s*/).every((shadow) => {
      const parts = shadow.trim().split(/\s+/);
      let n = 0;
      if (parts.includes('inset')) {
        if (!insetAllowed || parts.filter((x) => x === 'inset').length > 1) return false;
        parts.splice(parts.indexOf('inset'), 1);
      }
      if (parts.length < 3 || parts.length > 5) return false;
      let colors = 0;
      for (const part of parts) {
        if (color(part)) colors++;
        else if (length(part)) n++;
        else return false;
      }
      return colors === 1 && n >= 2 && n <= 4;
    })
  );
};
style('boxShadow', (v) => shadows(v, true));
style('textShadow', (v) => shadows(v, false));
style(
  'filter',
  (v) =>
    typeof v === 'string' &&
    v.length <= 512 &&
    v
      .trim()
      .split(/\s+(?=[a-z-]+\()/i)
      .every(
        (f) =>
          /^(?:blur\((?:0|[1-3]?\d|40)px\)|(?:brightness|contrast|saturate)\((?:0|[0-2](?:\.\d+)?|3(?:\.0+)?)\)|(?:grayscale|invert|sepia)\((?:0|0?\.\d+|1(?:\.0+)?)\)|hue-rotate\([+-]?(?:\d+\.?\d*|\.\d+)deg\)|drop-shadow\([^()]+\))$/.test(
            f,
          ) && !f.includes('url('),
      ),
);
style('clipPath', (v) => {
  if (typeof v !== 'string' || v.includes('url(')) return false;
  const match = /^(inset|circle|ellipse|polygon)\(([^()]+)\)$/.exec(v.trim());
  if (!match) return false;
  const values = (match[2] ?? '').trim().split(/[\s,]+/);
  return values.length > 0 && values.length <= 16 && values.every((x) => length(x));
});
style('strokeDasharray', (v) => lengths(v, 32) || scalar(v));

const attributes: Record<SceneTag, string> = {
  AbsoluteFill: '',
  div: '',
  span: '',
  img: 'src width height alt',
  svg: 'width height viewBox',
  g: '',
  rect: 'x y width height rx ry',
  circle: 'cx cy r',
  ellipse: 'cx cy rx ry',
  line: 'x1 y1 x2 y2',
  path: 'd',
  polygon: 'points',
  polyline: 'points',
  text: 'x y dx dy fontSize fontFamily fontWeight textAnchor',
  linearGradient: 'id x1 y1 x2 y2 gradientUnits gradientTransform href xlinkHref xlink:href',
  radialGradient: 'id cx cy r fx fy gradientUnits gradientTransform href xlinkHref xlink:href',
  stop: 'offset stopColor stop-color stopOpacity',
  defs: '',
};
const rules = new Map<string, Rule>([
  ['src', (v) => typeof v === 'string' && /^asset:[\w-]{1,128}$/.test(v)],
  ['alt', (v) => typeof v === 'string'],
  ['id', (v) => typeof v === 'string' && id.test(v)],
  ['gradientUnits', oneOf('userSpaceOnUse objectBoundingBox')],
  [
    'viewBox',
    (v) =>
      typeof v === 'string' &&
      v.trim().split(/[\s,]+/).length === 4 &&
      v
        .trim()
        .split(/[\s,]+/)
        .every(scalar),
  ],
  [
    'points',
    (v) =>
      typeof v === 'string' &&
      v
        .trim()
        .split(/[\s,]+/)
        .every(scalar),
  ],
  [
    'd',
    (v) =>
      typeof v === 'string' &&
      /^[Mm][MmZzLlHhVvCcSsQqTtAaEe\d.,+\s-]*$/.test(v) &&
      Array.from(v.matchAll(/[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi)).every((m) => scalar(m[0])),
  ],
  ['fontFamily', fontFamily],
  ['fontWeight', fontWeight],
  ['textAnchor', oneOf('start middle end')],
  ['transform', transform],
  ['gradientTransform', transform],
  ['stopColor', color],
  ['stop-color', color],
  ['fill', paint],
  ['stroke', paint],
  ['opacity', opacity],
  ['fillOpacity', opacity],
  ['strokeOpacity', opacity],
  ['stopOpacity', opacity],
  ['strokeLinecap', oneOf('round square butt')],
  ['strokeLinejoin', oneOf('round miter bevel')],
]);
function propsValid(type: SceneTag, props: Record<string, unknown>): string | undefined {
  const allowed = attributes[type].split(' ').filter(Boolean);
  if (type === 'img' && !Object.hasOwn(props, 'src')) return 'missing required property src';
  if (!['AbsoluteFill', 'div', 'span', 'img'].includes(type))
    allowed.push(
      'transform',
      'fill',
      'stroke',
      'strokeWidth',
      'strokeLinecap',
      'strokeLinejoin',
      'opacity',
      'fillOpacity',
      'strokeOpacity',
    );
  for (const [key, v] of Object.entries(props)) {
    if (key === 'style') {
      const styleValue = record(v) ? v : undefined;
      if (
        !styleValue ||
        !Object.entries(styleValue).every(
          ([k, x]) => (typeof x !== 'string' || x.length <= 1024) && styleRules.get(k)?.(x),
        )
      ) {
        const bad = Object.entries(styleValue ?? {}).find(
          ([k, x]) => (typeof x === 'string' && x.length > 1024) || !styleRules.get(k)?.(x),
        );
        return `style.${bad?.[0] ?? 'unknown'} ${JSON.stringify(bad?.[1])} is not allowed`;
      }
      continue;
    }
    if (!allowed.includes(key)) return `property ${key} is not allowed`;
    if (typeof v === 'string' && v.length > 4096) return `property ${key} is too long`;
    if (['href', 'xlinkHref', 'xlink:href'].includes(key)) {
      if (typeof v !== 'string' || !v.startsWith('#') || !id.test(v.slice(1)))
        return `property ${key} is not allowed`;
    } else if (!(rules.get(key) ?? length)(v)) return `property ${key} ${JSON.stringify(v)} is not allowed`;
  }
  return undefined;
}

export function inspectTree(tree: unknown) {
  const stack = [{ item: tree, depth: 1, path: '' }];
  let nodes = 0,
    text = 0;
  while (stack.length) {
    const entry = stack.pop();
    if (!entry) break;
    const { item, depth, path } = entry;
    if (++nodes > limits.maxNodesPerClip || depth > limits.maxDepth)
      return reject('Scene exceeds node or depth limit.');
    const type = record(item) && typeof item.type === 'string' ? item.type : 'scene';
    const where = path || type;
    if (
      !record(item) ||
      Object.keys(item).length !== 3 ||
      !record(item.props) ||
      !Array.isArray(item.children)
    )
      return reject(`${where}: invalid element`.slice(0, 300));
    if (!SCENE_TAGS.some((tag) => tag === item.type))
      return reject(
        `${where}: element type "${String(item.type).slice(0, 40)}" is not allowed`.slice(0, 300),
      );
    const problem =
      propsValid(item.type as SceneTag, item.props) ??
      (item.type === 'img' && item.children.length ? 'img cannot have children' : undefined);
    if (problem) return reject(`${where}: ${problem}`.slice(0, 300));
    for (const child of item.children) {
      if (typeof child === 'string' || (typeof child === 'number' && Number.isFinite(child))) {
        text += String(child).length;
        if (text > limits.maxTextLength) return reject('Scene text is too long.');
      } else {
        if (nodes + stack.length >= limits.maxNodesPerClip) return reject('Too many scene nodes.');
        stack.push({
          item: child,
          depth: depth + 1,
          path: `${path || type} > ${record(child) && typeof child.type === 'string' ? child.type : 'scene'}[${item.children.indexOf(child)}]`,
        });
      }
    }
  }
  return { ok: true as const, value: tree as SceneNode, nodes };
}
export function validateSceneTree(tree: unknown): Result<SceneNode, { message: string }> {
  const result = inspectTree(tree);
  return result.ok ? { ok: true, value: result.value } : result;
}
