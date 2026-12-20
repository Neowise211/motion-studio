import type { MotionComponentProps } from '../index';
import { useBundledFont } from './fonts';

export type CodeTokenType =
  'plain' | 'keyword' | 'string' | 'comment' | 'number' | 'fn' | 'operator' | 'punct';

export type CodeToken = {
  type: CodeTokenType;
  text: string;
  start: number;
};

type CodeTheme = {
  bg: string;
  chrome: string;
  border: string;
  tabBg: string;
  tabText: string;
  muted: string;
  text: string;
  gutter: string;
  divider: string;
  keyword: string;
  string: string;
  comment: string;
  number: string;
  fn: string;
  operator: string;
  punct: string;
};

const DARK_THEME: CodeTheme = {
  bg: '#0f1117',
  chrome: '#161922',
  border: 'rgba(255, 255, 255, 0.1)',
  tabBg: '#0f1117',
  tabText: '#e6edf3',
  muted: '#7d8590',
  text: '#e6edf3',
  gutter: '#525a66',
  divider: 'rgba(255, 255, 255, 0.07)',
  keyword: '#c084fc',
  string: '#4ade80',
  comment: '#64748b',
  number: '#fb923c',
  fn: '#60a5fa',
  operator: '#38bdf8',
  punct: '#94a3b8',
};

const LIGHT_THEME: CodeTheme = {
  bg: '#ffffff',
  chrome: '#f3f4f6',
  border: 'rgba(15, 23, 42, 0.1)',
  tabBg: '#ffffff',
  tabText: '#0f172a',
  muted: '#64748b',
  text: '#1e293b',
  gutter: '#94a3b8',
  divider: 'rgba(15, 23, 42, 0.08)',
  keyword: '#7c3aed',
  string: '#15803d',
  comment: '#64748b',
  number: '#c2410c',
  fn: '#1d4ed8',
  operator: '#0369a1',
  punct: '#475569',
};

const MONO_STACK =
  "'JetBrains Mono', 'Fira Code', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";

const JS_KEYWORDS = new Set([
  'async',
  'await',
  'break',
  'case',
  'catch',
  'class',
  'const',
  'continue',
  'default',
  'else',
  'enum',
  'export',
  'extends',
  'false',
  'finally',
  'for',
  'from',
  'function',
  'if',
  'import',
  'in',
  'interface',
  'let',
  'new',
  'null',
  'of',
  'return',
  'switch',
  'this',
  'throw',
  'true',
  'try',
  'type',
  'typeof',
  'undefined',
  'var',
  'void',
  'while',
  'number',
  'string',
  'boolean',
]);

const PY_KEYWORDS = new Set([
  'and',
  'as',
  'assert',
  'async',
  'await',
  'break',
  'class',
  'continue',
  'def',
  'elif',
  'else',
  'except',
  'False',
  'finally',
  'for',
  'from',
  'if',
  'import',
  'in',
  'is',
  'lambda',
  'None',
  'not',
  'or',
  'pass',
  'raise',
  'return',
  'True',
  'try',
  'while',
  'with',
  'yield',
]);

const SH_KEYWORDS = new Set([
  'case',
  'do',
  'done',
  'echo',
  'elif',
  'else',
  'esac',
  'export',
  'fi',
  'for',
  'function',
  'if',
  'in',
  'local',
  'return',
  'then',
  'while',
  'cd',
  'pnpm',
  'npm',
  'node',
  'python',
  'python3',
  'git',
  'curl',
  'docker',
]);

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const easeOutCubic = (t: number) => 1 - (1 - clamp01(t)) ** 3;
const easeOutBack = (t: number) => {
  const c = clamp01(t);
  return 1 + 2.1 * (c - 1) ** 3 + 1.1 * (c - 1) ** 2;
};

const n = (value: unknown, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;
const s = (value: unknown, fallback: string) => (typeof value === 'string' ? value : fallback);

/** Resolves `'auto'` language from a filename extension. */
export function resolveLanguage(language: string, filename: string): 'ts' | 'js' | 'py' | 'sh' | 'json' {
  if (
    language === 'ts' ||
    language === 'js' ||
    language === 'py' ||
    language === 'sh' ||
    language === 'json'
  ) {
    return language;
  }
  const lower = filename.toLowerCase();
  if (lower.endsWith('.py')) return 'py';
  if (lower.endsWith('.sh') || lower.endsWith('.bash') || lower.endsWith('.zsh')) return 'sh';
  if (lower.endsWith('.json')) return 'json';
  if (lower.endsWith('.js') || lower.endsWith('.jsx') || lower.endsWith('.mjs')) return 'js';
  return 'ts';
}

/** Parses 1-based line ranges such as `"2-4"` or `"1, 3-5"` into a Set of line numbers. */
export function parseLineRanges(spec: string, totalLines: number): Set<number> {
  const out = new Set<number>();
  if (!spec.trim() || totalLines <= 0) return out;
  for (const part of spec.split(',')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const rangeMatch = /^(\d+)\s*-\s*(\d+)$/.exec(trimmed);
    if (rangeMatch) {
      const a = Number.parseInt(rangeMatch[1] ?? '0', 10);
      const b = Number.parseInt(rangeMatch[2] ?? '0', 10);
      if (Number.isFinite(a) && Number.isFinite(b) && a > 0 && b > 0) {
        const lo = Math.max(1, Math.min(a, b));
        const hi = Math.min(totalLines, Math.max(a, b));
        for (let i = lo; i <= hi; i++) out.add(i);
      }
      continue;
    }
    const singleMatch = /^(\d+)$/.exec(trimmed);
    if (singleMatch) {
      const v = Number.parseInt(singleMatch[1] ?? '0', 10);
      if (v >= 1 && v <= totalLines) out.add(v);
    }
  }
  return out;
}

const isIdentStart = (ch: string) => /[A-Za-z_$]/.test(ch);
const isIdentChar = (ch: string) => /[A-Za-z0-9_$]/.test(ch);
const isDigit = (ch: string) => ch >= '0' && ch <= '9';

/** Pure, linear-time syntax tokenizer with zero external dependencies. */
export function tokenizeLine(line: string, language: 'ts' | 'js' | 'py' | 'sh' | 'json'): CodeToken[] {
  const tokens: CodeToken[] = [];
  const keywords =
    language === 'py'
      ? PY_KEYWORDS
      : language === 'sh'
        ? SH_KEYWORDS
        : language === 'json'
          ? new Set(['true', 'false', 'null'])
          : JS_KEYWORDS;
  const hashComments = language === 'py' || language === 'sh';
  let i = 0;
  const len = line.length;

  while (i < len) {
    const ch = line[i] as string;
    const next = line[i + 1] ?? '';

    // Comments
    if (
      (hashComments && ch === '#') ||
      (!hashComments && language !== 'json' && ch === '/' && next === '/')
    ) {
      tokens.push({ type: 'comment', text: line.slice(i), start: i });
      break;
    }

    // Whitespace
    if (ch === ' ' || ch === '\t') {
      const start = i;
      while (i < len && (line[i] === ' ' || line[i] === '\t')) i++;
      tokens.push({ type: 'plain', text: line.slice(start, i), start });
      continue;
    }

    // String literals
    if (ch === '"' || ch === "'" || (ch === '`' && language !== 'py' && language !== 'json')) {
      const quote = ch;
      const start = i;
      i++;
      while (i < len) {
        if (line[i] === '\\' && i + 1 < len) {
          i += 2;
          continue;
        }
        if (line[i] === quote) {
          i++;
          break;
        }
        i++;
      }
      tokens.push({ type: 'string', text: line.slice(start, i), start });
      continue;
    }

    // Numbers
    if (isDigit(ch)) {
      const start = i;
      while (i < len && (isDigit(line[i] as string) || line[i] === '.' || line[i] === '_')) i++;
      tokens.push({ type: 'number', text: line.slice(start, i), start });
      continue;
    }

    // Identifiers / keywords / function calls
    if (isIdentStart(ch)) {
      const start = i;
      while (i < len && isIdentChar(line[i] as string)) i++;
      const word = line.slice(start, i);
      let type: CodeTokenType = 'plain';
      if (keywords.has(word)) {
        type = 'keyword';
      } else if (language !== 'json' && line[i] === '(') {
        type = 'fn';
      }
      tokens.push({ type, text: word, start });
      continue;
    }

    // Operators
    if ('=+-*/<>!&|?:%'.includes(ch)) {
      const start = i;
      while (i < len && '=+-*/<>!&|?:%'.includes(line[i] as string)) i++;
      tokens.push({ type: 'operator', text: line.slice(start, i), start });
      continue;
    }

    // Punctuation
    if ('()[]{};,.'.includes(ch)) {
      tokens.push({ type: 'punct', text: ch, start: i });
      i++;
      continue;
    }

    tokens.push({ type: 'plain', text: ch, start: i });
    i++;
  }

  return tokens;
}

function tokenColor(type: CodeTokenType, theme: CodeTheme): string {
  switch (type) {
    case 'keyword':
      return theme.keyword;
    case 'string':
      return theme.string;
    case 'comment':
      return theme.comment;
    case 'number':
      return theme.number;
    case 'fn':
      return theme.fn;
    case 'operator':
      return theme.operator;
    case 'punct':
      return theme.punct;
    default:
      return theme.text;
  }
}

function sliceTokens(tokens: CodeToken[], maxChars: number): CodeToken[] {
  if (maxChars <= 0) return [];
  const out: CodeToken[] = [];
  let remaining = maxChars;
  for (const tok of tokens) {
    if (remaining <= 0) break;
    if (tok.text.length <= remaining) {
      out.push(tok);
      remaining -= tok.text.length;
    } else {
      out.push({ type: tok.type, text: tok.text.slice(0, remaining), start: tok.start });
      remaining = 0;
    }
  }
  return out;
}

function entranceStyle(frame: number, entrance: string) {
  if (entrance === 'none') return { opacity: 1, transform: 'scale(1)' };
  const t = clamp01(frame / 18);
  if (entrance === 'fade') return { opacity: easeOutCubic(t), transform: 'scale(1)' };
  if (entrance === 'pop') {
    const scale = 0.9 + 0.1 * easeOutBack(t);
    return { opacity: clamp01(t * 2.5), transform: `scale(${scale.toFixed(4)})` };
  }
  const dy = (1 - easeOutBack(t)) * 34;
  return { opacity: clamp01(t * 2.5), transform: `translateY(${dy.toFixed(2)}px)` };
}

export function CodeSnippet({ width: frameWidth, height: frameHeight, frame, props }: MotionComponentProps) {
  const uiFont = useBundledFont('Inter', 600);
  const isPortrait = frameHeight > frameWidth;
  const code = s(
    props.code,
    'export function scheduleFrame(frame: number, fps: number) {\n  const t = Math.max(0, frame / fps);\n  const eased = 1 - Math.pow(1 - Math.min(1, t), 3);\n  // Return pure frame-driven state\n  return { progress: eased, active: t > 0 };\n}',
  );
  const filename = s(props.filename, 'render.ts');
  const lang = resolveLanguage(s(props.language, 'ts'), filename);
  const theme = s(props.theme, 'dark') === 'light' ? LIGHT_THEME : DARK_THEME;
  const revealMode = s(props.revealMode, 'lines');
  const highlightColor = s(props.highlightColor, '#38bdf8');
  const showLineNumbers = props.showLineNumbers !== false;
  const showCursor = props.showCursor !== false;
  const startFrame = Math.max(0, n(props.startFrame, 6));
  const revealFrames = Math.max(1, n(props.revealFrames, 72));
  const shadow = clamp01(n(props.shadow, 0.6));
  const radius = Math.max(0, n(props.radius, 20));
  const entrance = s(props.entrance, 'rise');

  const rawWidth = n(props.width, 0);
  const windowWidth =
    rawWidth > 0
      ? rawWidth
      : isPortrait
        ? Math.round(frameWidth * 0.9)
        : Math.min(1280, Math.round(frameWidth * 0.78));
  const baseFontSize = n(props.fontSize, 24);
  const fontSize = isPortrait ? Math.max(16, Math.round(baseFontSize * 0.85)) : baseFontSize;
  const lineHeight = Math.round(fontSize * 1.65);

  const lines = code.replace(/\r\n/g, '\n').split('\n');
  const highlightSet = parseLineRanges(s(props.highlightLines, ''), lines.length);
  const hasSpotlight = highlightSet.size > 0;

  const progress = clamp01((frame - startFrame) / revealFrames);
  const totalChars = lines.reduce((acc, l) => acc + l.length + 1, 0);
  const typedBudget = revealMode === 'type' ? Math.floor(progress * totalChars) : totalChars;
  const isTyping = revealMode === 'type' && frame >= startFrame && progress < 1;
  const cursorVisible = showCursor && revealMode === 'type' && (isTyping || Math.floor(frame / 10) % 2 === 0);

  const enter = entranceStyle(frame, entrance);
  const spotlightStrength = hasSpotlight ? easeOutCubic(clamp01((frame - startFrame) / 14)) : 0;

  const barHeight = isPortrait ? 52 : 56;
  const bodyPadY = isPortrait ? 22 : 28;
  const bodyPadX = isPortrait ? 20 : 28;
  const gutterWidth = Math.max(String(lines.length).length, 2) * fontSize * 0.75 + 16;

  // Track which line holds the caret in 'type' mode.
  let remainingChars = typedBudget;
  let cursorLineIdx = Math.max(0, lines.length - 1);
  if (revealMode === 'type') {
    cursorLineIdx = 0;
    for (let idx = 0; idx < lines.length; idx++) {
      const len = (lines[idx] as string).length;
      if (remainingChars <= len) {
        cursorLineIdx = idx;
        break;
      }
      remainingChars -= len + 1;
      cursorLineIdx = idx;
    }
  }

  let runningBudget = typedBudget;
  const renderedLines = lines.map((lineText, idx) => {
    const lineNum = idx + 1;
    const isFocused = hasSpotlight && highlightSet.has(lineNum);
    const tokens = tokenizeLine(lineText, lang);

    let lineOpacity = 1;
    let lineOffsetY = 0;
    let visibleTokens = tokens;

    if (revealMode === 'type') {
      const take = Math.max(0, Math.min(lineText.length, runningBudget));
      visibleTokens = sliceTokens(tokens, take);
      runningBudget -= lineText.length + 1;
      lineOpacity = take > 0 || idx === cursorLineIdx ? 1 : 0;
    } else if (revealMode === 'lines') {
      const stepStart = startFrame + (idx / Math.max(1, lines.length)) * (revealFrames * 0.75);
      const lineT = easeOutCubic(clamp01((frame - stepStart) / 12));
      lineOpacity = lineT;
      lineOffsetY = (1 - lineT) * 10;
    }

    const dimFactor = hasSpotlight && !isFocused ? 1 - 0.58 * spotlightStrength : 1;
    const effectiveOpacity = lineOpacity * dimFactor;
    const showCaretHere = cursorVisible && idx === cursorLineIdx;

    return {
      lineNum,
      isFocused,
      visibleTokens,
      effectiveOpacity,
      lineOffsetY,
      showCaretHere,
    };
  });

  const isLight = s(props.theme, 'dark') === 'light';
  const shadowColor = isLight
    ? `rgba(15, 23, 42, ${(shadow * 0.22).toFixed(3)})`
    : `rgba(0, 0, 0, ${(shadow * 0.6).toFixed(3)})`;
  const deepShadow = isLight
    ? `rgba(15, 23, 42, ${(shadow * 0.1).toFixed(3)})`
    : `rgba(0, 0, 0, ${(shadow * 0.4).toFixed(3)})`;

  return (
    <div
      data-testid="code-snippet"
      data-language={lang}
      data-reveal-mode={revealMode}
      style={{
        position: 'absolute',
        left: frameWidth / 2 + n(props.x, 0),
        top: frameHeight / 2 + n(props.y, 0),
        translate: '-50% -50%',
        width: windowWidth,
        borderRadius: radius,
        overflow: 'hidden',
        background: theme.bg,
        border: `1px solid ${theme.border}`,
        boxShadow: `0 ${18 + shadow * 26}px ${40 + shadow * 44}px ${shadowColor}, 0 ${4 + shadow * 8}px ${12 + shadow * 10}px ${deepShadow}`,
        opacity: enter.opacity,
        transform: enter.transform,
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      {/* Window chrome */}
      <div
        style={{
          height: barHeight,
          background: theme.chrome,
          borderBottom: `1px solid ${theme.divider}`,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '0 20px',
          fontFamily: uiFont,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 18, height: '100%' }}>
          <div style={{ display: 'flex', gap: 8 }}>
            {['#ff5f57', '#febc2e', '#28c840'].map((dot) => (
              <span
                key={dot}
                style={{ width: 12, height: 12, borderRadius: '50%', background: dot, display: 'block' }}
              />
            ))}
          </div>
          <div
            style={{
              height: '100%',
              display: 'flex',
              alignItems: 'center',
              padding: '0 16px',
              background: theme.tabBg,
              borderLeft: `1px solid ${theme.divider}`,
              borderRight: `1px solid ${theme.divider}`,
              borderBottom: `2px solid ${highlightColor}`,
              color: theme.tabText,
              fontSize: Math.max(13, Math.round(fontSize * 0.62)),
              fontWeight: 600,
              letterSpacing: '0.01em',
            }}
          >
            {filename}
          </div>
        </div>
        <span
          style={{
            fontSize: Math.max(11, Math.round(fontSize * 0.5)),
            fontWeight: 600,
            color: theme.muted,
            textTransform: 'uppercase',
            letterSpacing: '0.08em',
          }}
        >
          {lang}
        </span>
      </div>

      {/* Code body */}
      <div
        style={{
          padding: `${bodyPadY}px ${bodyPadX}px`,
          fontFamily: MONO_STACK,
          fontSize,
          lineHeight: `${lineHeight}px`,
          whiteSpace: 'pre',
          overflow: 'hidden',
        }}
      >
        {renderedLines.map((row) => (
          <div
            key={`line-${row.lineNum}`}
            data-testid={`code-line-${row.lineNum}`}
            data-highlighted={row.isFocused ? 'true' : 'false'}
            style={{
              display: 'flex',
              alignItems: 'center',
              minHeight: lineHeight,
              margin: `0 -${bodyPadX}px`,
              padding: `0 ${bodyPadX}px`,
              background: row.isFocused
                ? `color-mix(in srgb, ${highlightColor} ${(spotlightStrength * 16).toFixed(1)}%, transparent)`
                : 'transparent',
              borderLeft: row.isFocused ? `3px solid ${highlightColor}` : '3px solid transparent',
              opacity: row.effectiveOpacity,
              transform: row.lineOffsetY !== 0 ? `translateY(${row.lineOffsetY.toFixed(2)}px)` : undefined,
            }}
          >
            {showLineNumbers && (
              <span
                style={{
                  width: gutterWidth,
                  flexShrink: 0,
                  textAlign: 'right',
                  paddingRight: 20,
                  color: row.isFocused ? highlightColor : theme.gutter,
                  userSelect: 'none',
                }}
              >
                {row.lineNum}
              </span>
            )}
            <span style={{ display: 'inline-flex', alignItems: 'center', color: theme.text }}>
              {row.visibleTokens.map((tok) => (
                <span
                  key={`tok-${row.lineNum}-${tok.start}`}
                  style={{
                    color: tokenColor(tok.type, theme),
                    fontStyle: tok.type === 'comment' ? 'italic' : undefined,
                  }}
                >
                  {tok.text}
                </span>
              ))}
              {row.showCaretHere && (
                <span
                  data-testid="code-cursor"
                  style={{
                    display: 'inline-block',
                    width: Math.max(2, Math.round(fontSize * 0.1)),
                    height: Math.round(fontSize * 1.15),
                    marginLeft: 2,
                    borderRadius: 1,
                    background: highlightColor,
                  }}
                />
              )}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
