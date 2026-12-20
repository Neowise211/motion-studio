import {
  SCENE_LIMITS as limits,
  type Result,
  SCENE_TAGS,
  type SceneNode,
  type SceneTag,
} from '@motion-studio/core';

export const reject = (message: string) => ({ ok: false as const, error: { message } });
type Rule = (value: unknown) => boolean;

const HTML_TAGS = new Set<SceneTag>([
  'AbsoluteFill',
  'div',
  'span',
  'b',
  'strong',
  'em',
  'i',
  'small',
  'mark',
  'p',
  'h1',
  'h2',
  'h3',
  'ul',
  'ol',
  'li',
  'br',
  'hr',
  'section',
  'header',
  'footer',
  'article',
  'img',
]);
const VOID_TAGS = new Set<SceneTag>(['img', 'br', 'hr']);

const BLEND_MODES =
  'normal multiply screen overlay darken lighten color-dodge color-burn hard-light soft-light difference exclusion hue saturation color luminosity';
const POSITION_KEYWORDS = 'left right top bottom center';
const SAFE_ID = /^[a-zA-Z_][\w-]{0,63}$/;
const INTERNAL_URL = /^url\(#[a-zA-Z_][\w-]{0,63}\)$/;

const NAMED_COLORS = new Set([
  'transparent',
  'currentcolor',
  'aliceblue',
  'antiquewhite',
  'aqua',
  'aquamarine',
  'azure',
  'beige',
  'bisque',
  'black',
  'blanchedalmond',
  'blue',
  'blueviolet',
  'brown',
  'burlywood',
  'cadetblue',
  'chartreuse',
  'chocolate',
  'coral',
  'cornflowerblue',
  'cornsilk',
  'crimson',
  'cyan',
  'darkblue',
  'darkcyan',
  'darkgoldenrod',
  'darkgray',
  'darkgreen',
  'darkgrey',
  'darkkhaki',
  'darkmagenta',
  'darkolivegreen',
  'darkorange',
  'darkorchid',
  'darkred',
  'darksalmon',
  'darkseagreen',
  'darkslateblue',
  'darkslategray',
  'darkslategrey',
  'darkturquoise',
  'darkviolet',
  'deeppink',
  'deepskyblue',
  'dimgray',
  'dimgrey',
  'dodgerblue',
  'firebrick',
  'floralwhite',
  'forestgreen',
  'fuchsia',
  'gainsboro',
  'ghostwhite',
  'gold',
  'goldenrod',
  'gray',
  'green',
  'greenyellow',
  'grey',
  'honeydew',
  'hotpink',
  'indianred',
  'indigo',
  'ivory',
  'khaki',
  'lavender',
  'lavenderblush',
  'lawngreen',
  'lemonchiffon',
  'lightblue',
  'lightcoral',
  'lightcyan',
  'lightgoldenrodyellow',
  'lightgray',
  'lightgreen',
  'lightgrey',
  'lightpink',
  'lightsalmon',
  'lightseagreen',
  'lightskyblue',
  'lightslategray',
  'lightslategrey',
  'lightsteelblue',
  'lightyellow',
  'lime',
  'limegreen',
  'linen',
  'magenta',
  'maroon',
  'mediumaquamarine',
  'mediumblue',
  'mediumorchid',
  'mediumpurple',
  'mediumseagreen',
  'mediumslateblue',
  'mediumspringgreen',
  'mediumturquoise',
  'mediumvioletred',
  'midnightblue',
  'mintcream',
  'mistyrose',
  'moccasin',
  'navajowhite',
  'navy',
  'oldlace',
  'olive',
  'olivedrab',
  'orange',
  'orangered',
  'orchid',
  'palegoldenrod',
  'palegreen',
  'paleturquoise',
  'palevioletred',
  'papayawhip',
  'peachpuff',
  'peru',
  'pink',
  'plum',
  'powderblue',
  'purple',
  'rebeccapurple',
  'red',
  'rosybrown',
  'royalblue',
  'saddlebrown',
  'salmon',
  'sandybrown',
  'seagreen',
  'seashell',
  'sienna',
  'silver',
  'skyblue',
  'slateblue',
  'slategray',
  'slategrey',
  'snow',
  'springgreen',
  'steelblue',
  'tan',
  'teal',
  'thistle',
  'tomato',
  'turquoise',
  'violet',
  'wheat',
  'white',
  'whitesmoke',
  'yellow',
  'yellowgreen',
]);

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
const nonNegScalar: Rule = (v) => scalar(v) && Number(v) >= 0;
const intInRange =
  (min: number, max: number): Rule =>
  (v) => {
    if (typeof v === 'number') return Number.isInteger(v) && v >= min && v <= max;
    if (typeof v !== 'string' || !/^[+-]?\d+$/.test(v.trim())) return false;
    const n = Number(v.trim());
    return Number.isInteger(n) && n >= min && n <= max;
  };
const length: Rule = (v) => unit(v, /(?:px|%|em|rem|vw|vh|vmin|vmax)$/);
const angle: Rule = (v) =>
  typeof v === 'string' &&
  (v === '0' ||
    (/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?(?:deg|rad|grad|turn)$/i.test(v) && number(parseFloat(v))));
const transformAngle: Rule = (v) => unit(v, /(?:deg|rad|grad|turn)$/);
// A single number (px) stays valid, as it was before the multi-value grammar (#40).
const lengths = (v: unknown, max = 4) =>
  number(v) ||
  (typeof v === 'string' &&
    v.trim().length > 0 &&
    v.trim().split(/\s+/).length <= max &&
    v.trim().split(/\s+/).every(length));
const scalarList =
  (max: number, nonNegative = false): Rule =>
  (v) => {
    if (nonNegative ? nonNegScalar(v) : scalar(v)) return true;
    if (typeof v !== 'string' || !v.trim()) return false;
    const parts = v.trim().split(/[\s,]+/);
    return parts.length >= 1 && parts.length <= max && parts.every(nonNegative ? nonNegScalar : scalar);
  };
const opacity: Rule = (v) => scalar(v) && Number(v) >= 0 && Number(v) <= 1;
const oneOf = (options: string): Rule => {
  const set = new Set(options.split(' '));
  return (v) => typeof v === 'string' && set.has(v);
};

/** Linear-time splitter at parenthesis depth 0. Returns null on unbalanced/over-nested parens. */
function splitTopLevel(input: string, delimiter: ',' | ' '): string[] | null {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  const isSpace = delimiter === ' ';
  let inToken = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch === '(') {
      if (isSpace && !inToken) {
        start = i;
        inToken = true;
      }
      if (++depth > 4) return null;
    } else if (ch === ')') {
      if (--depth < 0) return null;
    } else if (depth === 0) {
      if (isSpace) {
        const ws = ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r';
        if (ws && inToken) {
          out.push(input.slice(start, i));
          inToken = false;
        } else if (!ws && !inToken) {
          start = i;
          inToken = true;
        }
      } else if (ch === delimiter) {
        out.push(input.slice(start, i).trim());
        start = i + 1;
      }
    }
  }
  if (depth !== 0) return null;
  if (isSpace) {
    if (inToken) out.push(input.slice(start));
  } else {
    out.push(input.slice(start).trim());
  }
  return out;
}

/** Linear-time parser for whitespace-separated CSS function calls like `blur(8px) drop-shadow(0 2px 4px rgba(0,0,0,0.4))`. */
function parseFunctionList(input: string): Array<[string, string]> | null {
  const out: Array<[string, string]> = [];
  let i = 0;
  const len = input.length;
  while (i < len) {
    while (i < len && /\s/.test(input[i] ?? '')) i++;
    if (i >= len) break;
    const nameStart = i;
    while (i < len && /[a-zA-Z0-9-]/.test(input[i] ?? '')) i++;
    const name = input.slice(nameStart, i);
    if (!name || input[i] !== '(') return null;
    const argsStart = ++i;
    let depth = 1;
    while (i < len && depth > 0) {
      const ch = input[i];
      if (ch === '(') {
        if (++depth > 4) return null;
      } else if (ch === ')') {
        depth--;
      }
      i++;
    }
    if (depth !== 0) return null;
    const args = input.slice(argsStart, i - 1).trim();
    if (!args) return null;
    out.push([name, args]);
  }
  return out.length > 0 ? out : null;
}

const hasUnsafeCss = (v: string) => /[;{}\\<>]/.test(v) || /expression\(|javascript:|@import/i.test(v);

const color: Rule = (v) =>
  typeof v === 'string' &&
  v.length > 0 &&
  v.length <= 128 &&
  (/^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(v) ||
    NAMED_COLORS.has(v.toLowerCase()) ||
    /^(?:rgb|hsl)a?\([\d.,% /+-]+\)$/i.test(v));

const internalUrl: Rule = (v) => typeof v === 'string' && INTERNAL_URL.test(v);
const paint: Rule = (v) => color(v) || v === 'none' || internalUrl(v);
const refOrNone: Rule = (v) => v === 'none' || internalUrl(v);

const positionTokensValid = (tokens: string[]): boolean =>
  tokens.length >= 1 && tokens.length <= 4 && tokens.every((t) => length(t) || oneOf(POSITION_KEYWORDS)(t));

const isLinearPreamble = (part: string): boolean => {
  if (angle(part)) return true;
  const side = '(?:top|bottom|left|right)';
  return new RegExp(`^to\\s+${side}(?:\\s+${side})?$`, 'i').test(part);
};

const isRadialPreamble = (part: string): boolean => {
  const tokens = splitTopLevel(part, ' ');
  if (!tokens || tokens.length === 0) return false;
  let i = 0;
  const atIndex = tokens.findIndex((t) => t.toLowerCase() === 'at');
  const shapeSize = atIndex === -1 ? tokens : tokens.slice(0, atIndex);
  const posTokens = atIndex === -1 ? null : tokens.slice(atIndex + 1);
  if (posTokens !== null && !positionTokensValid(posTokens)) return false;
  if (shapeSize.length === 0) return posTokens !== null;

  let hasShape = false;
  let sizeCount = 0;
  let hasKeywordSize = false;
  while (i < shapeSize.length) {
    const t = (shapeSize[i] ?? '').toLowerCase();
    if (!hasShape && (t === 'circle' || t === 'ellipse')) {
      hasShape = true;
    } else if (
      !hasKeywordSize &&
      sizeCount === 0 &&
      (t === 'closest-side' || t === 'closest-corner' || t === 'farthest-side' || t === 'farthest-corner')
    ) {
      hasKeywordSize = true;
    } else if (!hasKeywordSize && sizeCount < 2 && length(shapeSize[i])) {
      sizeCount++;
    } else {
      return false;
    }
    i++;
  }
  return true;
};

const isConicPreamble = (part: string): boolean => {
  const tokens = splitTopLevel(part, ' ');
  if (!tokens || tokens.length === 0) return false;
  let i = 0;
  if ((tokens[i] ?? '').toLowerCase() === 'from') {
    i++;
    if (i >= tokens.length || !angle(tokens[i])) return false;
    i++;
  }
  if (i < tokens.length) {
    if ((tokens[i] ?? '').toLowerCase() !== 'at') return false;
    const posTokens = tokens.slice(i + 1);
    return positionTokensValid(posTokens);
  }
  return i > 0;
};

const singleGradient = (v: string): boolean => {
  if (hasUnsafeCss(v) || /url\(/i.test(v)) return false;
  const match = /^(repeating-)?(linear|radial|conic)-gradient\((.+)\)$/i.exec(v.trim());
  if (!match) return false;
  const kind = (match[2] ?? '').toLowerCase();
  const body = (match[3] ?? '').trim();
  const parts = splitTopLevel(body, ',');
  if (!parts || parts.length < 2) return false;

  const first = parts[0] ?? '';
  const isPreamble =
    kind === 'linear'
      ? isLinearPreamble(first)
      : kind === 'radial'
        ? isRadialPreamble(first)
        : isConicPreamble(first);
  const stops = isPreamble ? parts.slice(1) : parts;
  if (stops.length < 2 || stops.length > 32) return false;

  const stopPosValid: Rule = kind === 'conic' ? (x) => length(x) || angle(x) : length;
  return stops.every((s) => {
    const tokens = splitTopLevel(s, ' ');
    if (!tokens || tokens.length < 1 || tokens.length > 3) return false;
    const [c, ...rest] = tokens;
    return color(c) && rest.every(stopPosValid);
  });
};

const gradientList = (v: unknown, allowTrailingColor = false, maxLayers = 6): boolean => {
  if (typeof v !== 'string' || !v.trim() || hasUnsafeCss(v) || /url\(/i.test(v)) return false;
  const layers = splitTopLevel(v.trim(), ',');
  if (!layers || layers.length < 1 || layers.length > maxLayers) return false;
  return layers.every((layer, index) => {
    if (singleGradient(layer)) return true;
    return allowTrailingColor && index === layers.length - 1 && color(layer);
  });
};

const singleShadow = (raw: string, insetAllowed: boolean, maxLengths: number): boolean => {
  const parts = splitTopLevel(raw.trim(), ' ');
  if (!parts || parts.length < 3) return false;
  let hasInset = false;
  const rest: string[] = [];
  for (const part of parts) {
    if (part === 'inset') {
      if (!insetAllowed || hasInset) return false;
      hasInset = true;
    } else {
      rest.push(part);
    }
  }
  if (rest.length < 3 || rest.length > maxLengths + 1) return false;
  let colors = 0;
  let nums = 0;
  for (const part of rest) {
    if (color(part)) colors++;
    else if (length(part)) nums++;
    else return false;
  }
  return colors === 1 && nums >= 2 && nums <= maxLengths;
};

const shadows = (v: unknown, insetAllowed: boolean, maxCount: number, maxLengths: number): boolean => {
  if (v === 'none') return true;
  if (typeof v !== 'string' || !v.trim() || hasUnsafeCss(v) || /url\(/i.test(v)) return false;
  const items = splitTopLevel(v.trim(), ',');
  return (
    items !== null &&
    items.length >= 1 &&
    items.length <= maxCount &&
    items.every((item) => singleShadow(item, insetAllowed, maxLengths))
  );
};

const filterValue = (v: unknown, allowUrlRef: boolean, allowDropShadow: boolean): boolean => {
  if (v === 'none') return true;
  if (typeof v !== 'string' || !v.trim() || v.length > 512 || hasUnsafeCss(v)) return false;
  const trimmed = v.trim();
  if (allowUrlRef && INTERNAL_URL.test(trimmed)) return true;
  if (/url\(/i.test(trimmed)) return false;
  const calls = parseFunctionList(trimmed);
  if (!calls || calls.length > 16) return false;
  return calls.every(([rawName, args]) => {
    const name = rawName.toLowerCase();
    if (name === 'blur') {
      if (args === '0') return true;
      const m = /^(\d+(?:\.\d+)?|\.\d+)px$/i.exec(args);
      if (!m) return false;
      const n = Number(m[1]);
      return Number.isFinite(n) && n >= 0 && n <= 100;
    }
    if (name === 'brightness' || name === 'contrast' || name === 'saturate') {
      const m = /^(\d+(?:\.\d+)?|\.\d+)(%)?$/.exec(args);
      if (!m) return false;
      const n = Number(m[1]);
      return Number.isFinite(n) && n >= 0 && n <= (m[2] ? 500 : 5);
    }
    if (name === 'grayscale' || name === 'invert' || name === 'sepia') {
      const m = /^(\d+(?:\.\d+)?|\.\d+)(%)?$/.exec(args);
      if (!m) return false;
      const n = Number(m[1]);
      return Number.isFinite(n) && n >= 0 && n <= (m[2] ? 100 : 1);
    }
    if (name === 'hue-rotate') {
      return angle(args);
    }
    if (allowDropShadow && name === 'drop-shadow') {
      return singleShadow(args, false, 3);
    }
    return false;
  });
};

const transform: Rule = (v) => {
  if (v === 'none') return true;
  if (typeof v !== 'string') return false;
  const trimmed = v.trim();
  if (!trimmed || hasUnsafeCss(trimmed)) return false;
  const calls = parseFunctionList(trimmed);
  if (!calls || calls.length > 24) return false;
  return calls.every(([name, args]) => {
    const values = args.trim().split(/[\s,]+/);
    if (values.length === 0 || values.some((x) => !x)) return false;
    if (name === 'rotate3d') {
      return (
        values.length === 4 &&
        scalar(values[0]) &&
        scalar(values[1]) &&
        scalar(values[2]) &&
        transformAngle(values[3])
      );
    }
    if (name === 'rotate' || name === 'rotateX' || name === 'rotateY' || name === 'rotateZ') {
      return values.length === 1 && transformAngle(values[0]);
    }
    if (name === 'skew' || name === 'skewX' || name === 'skewY') {
      return values.length >= 1 && values.length <= 2 && values.every(transformAngle);
    }
    if (name === 'perspective') {
      return values.length === 1 && length(values[0]);
    }
    if (
      name === 'translate' ||
      name === 'translateX' ||
      name === 'translateY' ||
      name === 'translateZ' ||
      name === 'translate3d'
    ) {
      const expectedMax = name === 'translate3d' ? 3 : name === 'translate' ? 2 : 1;
      const expectedMin = name === 'translate3d' ? 3 : 1;
      return values.length >= expectedMin && values.length <= expectedMax && values.every(length);
    }
    if (
      name === 'scale' ||
      name === 'scaleX' ||
      name === 'scaleY' ||
      name === 'scaleZ' ||
      name === 'scale3d'
    ) {
      const expectedMax = name === 'scale3d' ? 3 : name === 'scale' ? 2 : 1;
      const expectedMin = name === 'scale3d' ? 3 : 1;
      return values.length >= expectedMin && values.length <= expectedMax && values.every(scalar);
    }
    if (name === 'matrix') {
      return values.length === 6 && values.every(scalar);
    }
    return false;
  });
};

const fontWeight: Rule = (v) =>
  oneOf('bold normal lighter bolder')(v) || (scalar(v) && Number(v) >= 1 && Number(v) <= 1000);
const fontFamily: Rule = (v) => typeof v === 'string' && /^[\w ,'"-]{1,128}$/.test(v);

const frUnit: Rule = (v) =>
  typeof v === 'string' &&
  /^\d+(?:\.\d+)?fr$/i.test(v) &&
  Number(v.slice(0, -2)) >= 0 &&
  Number(v.slice(0, -2)) <= 100;

const isGridTrack = (token: string, depth = 0): boolean => {
  if (depth > 2) return false;
  const lower = token.toLowerCase();
  if (lower === 'auto' || lower === 'min-content' || lower === 'max-content') return true;
  if (length(token) || frUnit(token)) return true;
  if (lower.startsWith('fit-content(') && token.endsWith(')')) {
    return length(token.slice(12, -1).trim());
  }
  if (lower.startsWith('minmax(') && token.endsWith(')')) {
    const args = splitTopLevel(token.slice(7, -1).trim(), ',');
    return args !== null && args.length === 2 && args.every((a) => isGridTrack(a, depth + 1));
  }
  if (lower.startsWith('repeat(') && token.endsWith(')')) {
    const args = splitTopLevel(token.slice(7, -1).trim(), ',');
    if (args?.length !== 2) return false;
    const count = (args[0] ?? '').toLowerCase();
    const validCount = count === 'auto-fill' || count === 'auto-fit' || intInRange(1, 64)(args[0]);
    if (!validCount) return false;
    const tracks = splitTopLevel(args[1] ?? '', ' ');
    return (
      tracks !== null &&
      tracks.length >= 1 &&
      tracks.length <= 8 &&
      tracks.every((t) => isGridTrack(t, depth + 1))
    );
  }
  return false;
};

const gridTemplate: Rule = (v) => {
  if (v === 'none' || v === 'subgrid') return true;
  if (typeof v !== 'string' || !v.trim() || hasUnsafeCss(v)) return false;
  const tracks = splitTopLevel(v.trim(), ' ');
  return tracks !== null && tracks.length >= 1 && tracks.length <= 16 && tracks.every((t) => isGridTrack(t));
};

const gridLinePart = (part: string): boolean => {
  const tokens = part.trim().split(/\s+/);
  if (tokens.length === 1) {
    return tokens[0] === 'auto' || intInRange(-100, 100)(tokens[0]);
  }
  if (tokens.length === 2 && tokens[0] === 'span') {
    return intInRange(1, 100)(tokens[1]);
  }
  return false;
};

const gridPlacement: Rule = (v) => {
  if (typeof v === 'number') return intInRange(-100, 100)(v);
  if (typeof v !== 'string' || !v.trim() || hasUnsafeCss(v)) return false;
  const parts = v.trim().split(/\s*\/\s*/);
  return parts.length >= 1 && parts.length <= 2 && parts.every(gridLinePart);
};

const bgSize: Rule = (v) => {
  if (typeof v !== 'string' || !v.trim() || hasUnsafeCss(v)) return false;
  const layers = splitTopLevel(v.trim(), ',');
  if (!layers || layers.length < 1 || layers.length > 6) return false;
  return layers.every((layer) => {
    const tokens = layer.trim().split(/\s+/);
    if (tokens.length === 1 && oneOf('auto cover contain')(tokens[0])) return true;
    return tokens.length >= 1 && tokens.length <= 2 && tokens.every((t) => t === 'auto' || length(t));
  });
};

const bgRepeat: Rule = (v) => {
  if (typeof v !== 'string' || !v.trim() || hasUnsafeCss(v)) return false;
  const layers = splitTopLevel(v.trim(), ',');
  if (!layers || layers.length < 1 || layers.length > 6) return false;
  return layers.every((layer) => {
    const tokens = layer.trim().split(/\s+/);
    if (tokens.length === 1 && oneOf('repeat repeat-x repeat-y no-repeat space round')(tokens[0]))
      return true;
    return tokens.length === 2 && tokens.every((t) => oneOf('repeat no-repeat space round')(t));
  });
};

const bgPosition: Rule = (v) => {
  if (typeof v !== 'string' || !v.trim() || hasUnsafeCss(v)) return false;
  const layers = splitTopLevel(v.trim(), ',');
  if (!layers || layers.length < 1 || layers.length > 6) return false;
  return layers.every((layer) => {
    const tokens = layer.trim().split(/\s+/);
    return positionTokensValid(tokens);
  });
};

const twoOf =
  (options: string): Rule =>
  (v) => {
    if (typeof v !== 'string' || !v.trim()) return false;
    const parts = v.trim().split(/\s+/);
    return parts.length >= 1 && parts.length <= 2 && parts.every((p) => oneOf(options)(p));
  };

const borderSide: Rule = (v) => {
  if (v === 'none') return true;
  if (typeof v !== 'string' || hasUnsafeCss(v)) return false;
  const parts = splitTopLevel(v.trim(), ' ');
  if (!parts || parts.length === 0 || parts.length > 3) return false;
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

const styleRules = new Map<string, Rule>();
const styleHints = new Map<string, string>();
const styleMaxLen = new Map<string, number>();

function style(names: string, rule: Rule, hint?: string, maxLen?: number) {
  for (const name of names.split(' ')) {
    styleRules.set(name, rule);
    if (hint) styleHints.set(name, hint);
    if (maxLen) styleMaxLen.set(name, maxLen);
  }
}

style(
  'width height minWidth maxWidth minHeight maxHeight top left bottom right marginTop marginLeft marginBottom marginRight paddingLeft paddingTop paddingRight paddingBottom gap borderRadius borderWidth fontSize lineHeight letterSpacing rowGap columnGap wordSpacing outlineOffset',
  length,
  'expected number or length (px, %, em, rem, vw, vh, vmin, vmax)',
);
style('margin padding inset', (v) => lengths(v), 'expected 1-4 lengths');
style('opacity', opacity, 'expected number between 0 and 1');
style(
  'color backgroundColor borderColor WebkitTextFillColor',
  color,
  'expected #hex, rgb/rgba, hsl/hsla, or named color',
);
style('fill stroke', paint, 'expected color, none, or url(#id)');
style(
  'background',
  (v) => v === 'none' || color(v) || gradientList(v, true, 6),
  'expected none, color, or up to 6 linear/radial/conic/repeating gradients; no url()',
  2048,
);
style(
  'backgroundImage maskImage WebkitMaskImage',
  (v) => v === 'none' || gradientList(v, false, 6),
  'expected none or up to 6 linear/radial/conic/repeating gradients; no url()',
  2048,
);
style('backgroundSize maskSize', bgSize, 'expected auto, cover, contain, or 1-2 lengths');
style(
  'backgroundRepeat maskRepeat',
  bgRepeat,
  'expected repeat, no-repeat, repeat-x, repeat-y, space, or round',
);
style('backgroundPosition maskPosition', bgPosition, 'expected position keywords or 1-4 lengths');
style(
  'backgroundClip WebkitBackgroundClip',
  oneOf('border-box padding-box content-box text'),
  'expected border-box, padding-box, content-box, or text',
);
style('mask', refOrNone, 'expected none or url(#id)');
style(
  'transform',
  transform,
  'expected none or translate/scale/rotate/skew/matrix/perspective (deg/rad/turn)',
);
style(
  'transformOrigin',
  (v) =>
    typeof v === 'string' &&
    v.trim().split(/\s+/).length <= 3 &&
    v
      .trim()
      .split(/\s+/)
      .every((x) => length(x) || oneOf(POSITION_KEYWORDS)(x)),
  'expected 1-3 lengths or left/right/top/bottom/center',
);
style('fontWeight', fontWeight, 'expected bold/normal/lighter/bolder or 1-1000');
style('fontFamily', fontFamily, 'expected font family string');
style('fontStyle', oneOf('normal italic'), 'expected normal or italic');
style('WebkitFontSmoothing', oneOf('auto antialiased subpixel-antialiased none'));
style('position', oneOf('relative absolute static'), 'expected relative, absolute, or static');
style('display', oneOf('flex block inline inline-block inline-flex contents grid none'));
style(
  'alignItems justifyContent alignSelf',
  oneOf('center flex-start flex-end stretch baseline space-between space-around space-evenly'),
);
style(
  'alignContent',
  oneOf(
    'normal center start end flex-start flex-end space-between space-around space-evenly stretch baseline',
  ),
);
style(
  'justifyItems',
  oneOf('normal stretch center start end flex-start flex-end self-start self-end left right baseline'),
);
style(
  'justifySelf',
  oneOf('auto normal stretch center start end flex-start flex-end self-start self-end left right baseline'),
);
style(
  'placeItems',
  twoOf('auto normal stretch center start end flex-start flex-end self-start self-end baseline'),
);
style(
  'placeContent',
  twoOf(
    'normal center start end flex-start flex-end space-between space-around space-evenly stretch baseline',
  ),
);
style(
  'gridTemplateColumns gridTemplateRows',
  gridTemplate,
  'expected none, subgrid, or grid track list (fr/px/%/repeat/minmax)',
);
style('gridColumn gridRow', gridPlacement, 'expected auto, integer, or span syntax');
style('flexDirection', oneOf('row column row-reverse column-reverse'));
style('flex zIndex strokeWidth', scalar, 'expected finite number');
style('overflow', oneOf('hidden visible clip'));
style('textAlign', oneOf('left center right justify'));
style('textOverflow', oneOf('clip ellipsis'));
style('overflowWrap', oneOf('normal break-word anywhere'));
style('wordBreak', oneOf('normal break-all keep-all break-word'));
style(
  'verticalAlign',
  (v) => length(v) || oneOf('baseline sub super text-top text-bottom middle top bottom')(v),
);
style('whiteSpace', oneOf('pre pre-wrap normal nowrap'));
style('objectFit', oneOf('contain cover fill none'));
style('borderStyle', oneOf('solid dashed dotted none'));
style('boxSizing', oneOf('border-box content-box'));
style('flexWrap', oneOf('nowrap wrap wrap-reverse'));
style('flexGrow flexShrink aspectRatio pathLength strokeDashoffset', scalar, 'expected finite number');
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
style('mixBlendMode', oneOf(BLEND_MODES), 'expected standard CSS blend mode');
style(
  'border borderTop borderRight borderBottom borderLeft outline',
  borderSide,
  'expected none or <width> <style> <color>',
);
style(
  'boxShadow',
  (v) => shadows(v, true, 6, 4),
  'expected none or up to 6 shadows like "0 4px 12px rgba(0,0,0,0.4)"',
  2048,
);
style(
  'textShadow',
  (v) => shadows(v, false, 4, 3),
  'expected none or up to 4 shadows like "0 2px 8px rgba(0,0,0,0.5)"',
);
style(
  'filter',
  (v) => filterValue(v, true, true),
  'expected none, url(#id), or blur(0-100px)/brightness/contrast/saturate/grayscale/invert/sepia/hue-rotate/drop-shadow',
);
style(
  'backdropFilter WebkitBackdropFilter',
  (v) => filterValue(v, false, false),
  'expected none or blur(0-100px)/brightness/contrast/saturate/grayscale/invert/sepia/hue-rotate; no url()',
);
style(
  'clipPath',
  (v) => {
    if (v === 'none' || internalUrl(v)) return true;
    if (typeof v !== 'string' || hasUnsafeCss(v) || /url\(/i.test(v)) return false;
    const match = /^(inset|circle|ellipse|polygon)\(([^()]+)\)$/.exec(v.trim());
    if (!match) return false;
    const values = (match[2] ?? '').trim().split(/[\s,]+/);
    return (
      values.length > 0 &&
      values.length <= 24 &&
      values.every(
        (x) => length(x) || oneOf('at round left right top bottom center closest-side farthest-side')(x),
      )
    );
  },
  'expected none, url(#id), or inset/circle/ellipse/polygon',
);
style('strokeDasharray', (v) => lengths(v, 32) || scalar(v), 'expected number or list of lengths');

const attributes: Record<SceneTag, string> = {
  AbsoluteFill: '',
  div: '',
  span: '',
  b: '',
  strong: '',
  em: '',
  i: '',
  small: '',
  mark: '',
  p: '',
  h1: '',
  h2: '',
  h3: '',
  ul: '',
  ol: '',
  li: '',
  br: '',
  hr: '',
  section: '',
  header: '',
  footer: '',
  article: '',
  img: 'src width height alt',
  svg: 'width height viewBox',
  g: 'id',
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
  mask: 'id x y width height maskUnits maskContentUnits',
  clipPath: 'id clipPathUnits',
  pattern:
    'id x y width height patternUnits patternContentUnits patternTransform viewBox href xlinkHref xlink:href',
  filter: 'id x y width height filterUnits primitiveUnits',
  feGaussianBlur: 'in result stdDeviation x y width height',
  feDropShadow: 'in result dx dy stdDeviation floodColor floodOpacity x y width height',
  feColorMatrix: 'in result type values x y width height',
  feOffset: 'in result dx dy x y width height',
  feBlend: 'in in2 result mode x y width height',
  feComposite: 'in in2 result operator k1 k2 k3 k4 x y width height',
  feTurbulence: 'result type baseFrequency numOctaves seed stitchTiles x y width height',
  feDisplacementMap: 'in in2 result scale xChannelSelector yChannelSelector x y width height',
  feMorphology: 'in result operator radius x y width height',
  feFlood: 'result floodColor floodOpacity x y width height',
  feMerge: 'result x y width height',
  feMergeNode: 'in',
  symbol: 'id viewBox x y width height',
  use: 'id x y width height href xlinkHref xlink:href',
};

const FILTER_INPUTS = 'SourceGraphic SourceAlpha BackgroundImage BackgroundAlpha FillPaint StrokePaint';
const filterIn: Rule = (v) => typeof v === 'string' && (oneOf(FILTER_INPUTS)(v) || SAFE_ID.test(v));
const unitsRule = oneOf('userSpaceOnUse objectBoundingBox');

const rules = new Map<string, Rule>([
  ['src', (v) => typeof v === 'string' && /^asset:[\w-]{1,128}$/.test(v)],
  ['alt', (v) => typeof v === 'string'],
  ['id', (v) => typeof v === 'string' && SAFE_ID.test(v)],
  ['gradientUnits', unitsRule],
  ['patternUnits', unitsRule],
  ['patternContentUnits', unitsRule],
  ['maskUnits', unitsRule],
  ['maskContentUnits', unitsRule],
  ['clipPathUnits', unitsRule],
  ['filterUnits', unitsRule],
  ['primitiveUnits', unitsRule],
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
  ['patternTransform', transform],
  ['stopColor', color],
  ['stop-color', color],
  ['floodColor', color],
  ['floodOpacity', opacity],
  ['fill', paint],
  ['stroke', paint],
  ['clipPath', refOrNone],
  ['mask', refOrNone],
  ['filter', refOrNone],
  ['mixBlendMode', oneOf(BLEND_MODES)],
  ['opacity', opacity],
  ['fillOpacity', opacity],
  ['strokeOpacity', opacity],
  ['stopOpacity', opacity],
  ['strokeLinecap', oneOf('round square butt')],
  ['strokeLinejoin', oneOf('round miter bevel')],
  ['in', filterIn],
  ['in2', filterIn],
  ['result', (v) => typeof v === 'string' && SAFE_ID.test(v)],
  ['stdDeviation', scalarList(2, true)],
  ['radius', scalarList(2, true)],
  ['baseFrequency', scalarList(2, true)],
  ['values', scalarList(20, false)],
  ['mode', oneOf(BLEND_MODES)],
  ['k1', scalar],
  ['k2', scalar],
  ['k3', scalar],
  ['k4', scalar],
  ['numOctaves', intInRange(1, 10)],
  ['seed', scalar],
  ['stitchTiles', oneOf('stitch noStitch')],
  ['scale', scalar],
  ['xChannelSelector', oneOf('R G B A')],
  ['yChannelSelector', oneOf('R G B A')],
]);

const shortJson = (v: unknown): string => {
  const s = JSON.stringify(v);
  if (s === undefined) return String(v);
  return s.length > 80 ? `${s.slice(0, 77)}...` : s;
};

const SCENE_TAG_SET = new Set<string>(SCENE_TAGS);
const SVG_COMMON_ATTRS = [
  'id',
  'transform',
  'fill',
  'stroke',
  'strokeWidth',
  'strokeLinecap',
  'strokeLinejoin',
  'opacity',
  'fillOpacity',
  'strokeOpacity',
  'clipPath',
  'mask',
  'filter',
  'mixBlendMode',
];
const ALLOWED_ATTRS = new Map<SceneTag, Set<string>>(
  SCENE_TAGS.map((tag) => {
    const set = new Set(attributes[tag].split(' ').filter(Boolean));
    if (!HTML_TAGS.has(tag)) for (const attr of SVG_COMMON_ATTRS) set.add(attr);
    return [tag, set];
  }),
);

function propsValid(type: SceneTag, props: Record<string, unknown>): string | undefined {
  const allowed = ALLOWED_ATTRS.get(type);
  if (type === 'img' && !Object.hasOwn(props, 'src')) return 'missing required property src';
  for (const [key, v] of Object.entries(props)) {
    if (key === 'style') {
      const styleValue = record(v) ? v : undefined;
      if (!styleValue) return `style ${shortJson(v)} is not allowed (expected plain object)`;
      for (const [k, x] of Object.entries(styleValue)) {
        const rule = styleRules.get(k);
        if (!rule) return `style.${k} is not allowed (unsupported CSS property)`;
        const maxLen = styleMaxLen.get(k) ?? 1024;
        if (typeof x === 'string' && x.length > maxLen) return `style.${k} is too long (max ${maxLen} chars)`;
        if (!rule(x)) {
          const hint = styleHints.get(k);
          return `style.${k} ${shortJson(x)} is not allowed${hint ? ` (${hint})` : ''}`;
        }
      }
      continue;
    }
    if (!allowed?.has(key)) return `property ${key} is not allowed on <${type}>`;
    if (typeof v === 'string' && v.length > 4096) return `property ${key} is too long`;
    if (key === 'href' || key === 'xlinkHref' || key === 'xlink:href') {
      if (typeof v !== 'string' || !v.startsWith('#') || !SAFE_ID.test(v.slice(1)))
        return `property ${key} is not allowed (expected internal fragment like "#id")`;
    } else if (key === 'operator') {
      const opRule =
        type === 'feMorphology' ? oneOf('erode dilate') : oneOf('over in out atop xor lighter arithmetic');
      if (!opRule(v)) return `property operator ${shortJson(v)} is not allowed on <${type}>`;
    } else if (key === 'type') {
      const typeRule =
        type === 'feTurbulence'
          ? oneOf('fractalNoise turbulence')
          : oneOf('matrix saturate hueRotate luminanceToAlpha');
      if (!typeRule(v)) return `property type ${shortJson(v)} is not allowed on <${type}>`;
    } else if (!(rules.get(key) ?? length)(v)) {
      const hint =
        key === 'src'
          ? 'expected "asset:<id>"'
          : key === 'fill' || key === 'stroke'
            ? 'expected color, none, or url(#id)'
            : key === 'clipPath' || key === 'mask' || key === 'filter'
              ? 'expected none or url(#id)'
              : undefined;
      return `property ${key} ${shortJson(v)} is not allowed${hint ? ` (${hint})` : ''}`;
    }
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
    if (typeof item.type !== 'string' || !SCENE_TAG_SET.has(item.type))
      return reject(
        `${where}: element type "${String(item.type).slice(0, 40)}" is not allowed`.slice(0, 300),
      );
    const problem =
      propsValid(item.type as SceneTag, item.props) ??
      (VOID_TAGS.has(item.type as SceneTag) && item.children.length
        ? `${item.type} cannot have children`
        : undefined);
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
