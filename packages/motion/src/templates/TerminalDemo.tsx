import type { MotionComponentProps } from '../index';
import { useBundledFont } from './fonts';

type TerminalTheme = {
  bg: string;
  chrome: string;
  border: string;
  divider: string;
  title: string;
  text: string;
  muted: string;
  warn: string;
  error: string;
};

const DARK_THEME: TerminalTheme = {
  bg: '#0c0f16',
  chrome: '#151924',
  border: 'rgba(255, 255, 255, 0.1)',
  divider: 'rgba(255, 255, 255, 0.08)',
  title: '#94a3b8',
  text: '#e2e8f0',
  muted: '#94a3b8',
  warn: '#f59e0b',
  error: '#f43f5e',
};

const LIGHT_THEME: TerminalTheme = {
  bg: '#f8fafc',
  chrome: '#e2e8f0',
  border: 'rgba(15, 23, 42, 0.12)',
  divider: 'rgba(15, 23, 42, 0.08)',
  title: '#475569',
  text: '#0f172a',
  muted: '#475569',
  warn: '#b45309',
  error: '#be123c',
};

const MONO_STACK =
  "'JetBrains Mono', 'Fira Code', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const easeOutCubic = (t: number) => 1 - (1 - clamp01(t)) ** 3;
const easeOutBack = (t: number) => {
  const c = clamp01(t);
  return 1 + 2.2 * (c - 1) ** 3 + 1.2 * (c - 1) ** 2;
};

const n = (value: unknown, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;
const s = (value: unknown, fallback: string) => (typeof value === 'string' ? value : fallback);

/** Parses newline-separated or pipe-separated (`|`) terminal output lines. */
export function parseOutputLines(raw: string): string[] {
  const normalized = raw.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];
  const parts = normalized.includes('\n') ? normalized.split('\n') : normalized.split('|');
  return parts.map((p) => p.trim()).filter((p) => p.length > 0);
}

function outputLineColor(line: string, theme: TerminalTheme, statusColor: string, accentColor: string) {
  const lower = line.toLowerCase();
  if (
    line.startsWith('✓') ||
    line.startsWith('✔') ||
    lower.includes('passed') ||
    lower.startsWith('ready') ||
    lower.startsWith('done') ||
    lower.includes('success')
  ) {
    return statusColor;
  }
  if (line.startsWith('✗') || line.startsWith('✖') || lower.includes('error') || lower.includes('fail')) {
    return theme.error;
  }
  if (line.startsWith('!') || lower.includes('warn')) {
    return theme.warn;
  }
  if (line.startsWith('>') || line.startsWith('→')) {
    return accentColor;
  }
  return theme.muted;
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

export function TerminalDemo({ width: frameWidth, height: frameHeight, frame, props }: MotionComponentProps) {
  const uiFont = useBundledFont('Inter', 600);
  const isPortrait = frameHeight > frameWidth;
  const isLight = s(props.theme, 'dark') === 'light';
  const theme = isLight ? LIGHT_THEME : DARK_THEME;
  const title = s(props.title, 'terminal');
  const prompt = s(props.prompt, '$');
  const command = s(props.command, 'pnpm build --filter app');
  const outputRaw = s(
    props.outputLines,
    'Compiling 24 modules...\nBundling assets (142 KB)\nTypecheck passed\nReady in 1.2s',
  );
  const lines = parseOutputLines(outputRaw);
  const lineSeen = new Map<string, number>();
  const keyedLines = lines.map((text, order) => {
    const count = lineSeen.get(text) ?? 0;
    lineSeen.set(text, count + 1);
    return { key: `out-${text.slice(0, 16)}-${count}`, text, order };
  });
  const statusBadge = s(props.statusBadge, '✓ Done in 1.2s').trim();
  const statusColor = s(props.statusColor, '#22c55e');
  const accentColor = s(props.accentColor, '#38bdf8');
  const startFrame = Math.max(0, n(props.startFrame, 6));
  const typeFrames = Math.max(1, n(props.typeFrames, 34));
  const lineStagger = Math.max(1, n(props.lineStagger, 10));
  const showCursor = props.showCursor !== false;
  const radius = Math.max(0, n(props.radius, 20));
  const shadow = clamp01(n(props.shadow, 0.6));
  const entrance = s(props.entrance, 'rise');

  const rawWidth = n(props.width, 0);
  const windowWidth =
    rawWidth > 0
      ? rawWidth
      : isPortrait
        ? Math.round(frameWidth * 0.9)
        : Math.min(1180, Math.round(frameWidth * 0.74));
  const baseFontSize = n(props.fontSize, 24);
  const fontSize = isPortrait ? Math.max(16, Math.round(baseFontSize * 0.85)) : baseFontSize;
  const lineHeight = Math.round(fontSize * 1.65);

  const typeProgress = clamp01((frame - startFrame) / typeFrames);
  const typedCount = Math.floor(typeProgress * command.length);
  const typedCommand = command.slice(0, typedCount);
  const isTyping = frame >= startFrame && typedCount < command.length;
  const outputStart = startFrame + typeFrames + 6;
  const badgeStart = outputStart + lines.length * lineStagger + 6;
  const badgeT = statusBadge ? clamp01((frame - badgeStart) / 14) : 0;
  const badgeScale = 0.84 + 0.16 * easeOutBack(badgeT);

  const cursorBlinkOn = isTyping || Math.floor(frame / 10) % 2 === 0;
  const cursorVisible = showCursor && cursorBlinkOn;
  const enter = entranceStyle(frame, entrance);

  const shadowColor = isLight
    ? `rgba(15, 23, 42, ${(shadow * 0.22).toFixed(3)})`
    : `rgba(0, 0, 0, ${(shadow * 0.62).toFixed(3)})`;
  const deepShadow = isLight
    ? `rgba(15, 23, 42, ${(shadow * 0.1).toFixed(3)})`
    : `rgba(0, 0, 0, ${(shadow * 0.42).toFixed(3)})`;

  return (
    <div
      data-testid="terminal-demo"
      data-theme={isLight ? 'light' : 'dark'}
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
      {/* Window header */}
      <div
        style={{
          height: isPortrait ? 50 : 54,
          background: theme.chrome,
          borderBottom: `1px solid ${theme.divider}`,
          display: 'grid',
          gridTemplateColumns: '1fr auto 1fr',
          alignItems: 'center',
          padding: '0 20px',
          fontFamily: uiFont,
        }}
      >
        <div style={{ display: 'flex', gap: 8 }}>
          {['#ff5f57', '#febc2e', '#28c840'].map((dot) => (
            <span
              key={dot}
              style={{ width: 12, height: 12, borderRadius: '50%', background: dot, display: 'block' }}
            />
          ))}
        </div>
        <span
          style={{
            fontSize: Math.max(13, Math.round(fontSize * 0.62)),
            fontWeight: 600,
            color: theme.title,
            letterSpacing: '0.02em',
          }}
        >
          {title}
        </span>
        <div />
      </div>

      {/* Terminal body */}
      <div
        style={{
          padding: isPortrait ? '24px 22px 26px' : '30px 34px 32px',
          fontFamily: MONO_STACK,
          fontSize,
          lineHeight: `${lineHeight}px`,
          display: 'flex',
          flexDirection: 'column',
          gap: 6,
          minHeight: (lines.length + 2) * lineHeight,
        }}
      >
        {/* Prompt + typed command */}
        <div
          data-testid="terminal-command-line"
          style={{
            display: 'flex',
            alignItems: 'center',
            flexWrap: 'wrap',
            color: theme.text,
            whiteSpace: 'pre',
          }}
        >
          <span style={{ color: accentColor, fontWeight: 700, marginRight: 12 }}>{prompt}</span>
          <span data-testid="terminal-typed">{typedCommand}</span>
          {cursorVisible && (
            <span
              data-testid="terminal-cursor"
              style={{
                display: 'inline-block',
                width: Math.max(10, Math.round(fontSize * 0.54)),
                height: Math.round(fontSize * 1.05),
                marginLeft: 3,
                borderRadius: 2,
                background: accentColor,
                opacity: 0.9,
              }}
            />
          )}
        </div>

        {/* Staggered output lines */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginTop: 10 }}>
          {keyedLines.map(({ key, text: line, order: idx }) => {
            const lineStart = outputStart + idx * lineStagger;
            const lineT = easeOutCubic(clamp01((frame - lineStart) / 10));
            const dy = (1 - lineT) * 10;
            return (
              <div
                key={key}
                data-testid={`terminal-output-${idx}`}
                style={{
                  color: outputLineColor(line, theme, statusColor, accentColor),
                  opacity: lineT,
                  transform: `translateY(${dy.toFixed(2)}px)`,
                  whiteSpace: 'pre-wrap',
                }}
              >
                {line}
              </div>
            );
          })}
        </div>

        {/* Optional status badge */}
        {statusBadge && (
          <div
            data-testid="terminal-status-badge"
            style={{
              marginTop: 18,
              display: 'flex',
              justifyContent: 'flex-start',
              opacity: clamp01(badgeT * 2),
              transform: `scale(${badgeScale.toFixed(4)})`,
              transformOrigin: 'left center',
            }}
          >
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
                padding: '6px 16px',
                borderRadius: 999,
                background: `color-mix(in srgb, ${statusColor} 16%, transparent)`,
                border: `1px solid color-mix(in srgb, ${statusColor} 45%, transparent)`,
                color: statusColor,
                fontFamily: uiFont,
                fontSize: Math.max(14, Math.round(fontSize * 0.68)),
                fontWeight: 600,
              }}
            >
              {statusBadge}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
