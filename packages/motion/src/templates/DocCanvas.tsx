/* biome-ignore-all lint/suspicious/noArrayIndexKey: frame-generated lists have stable order */
import type { ReactNode } from 'react';
import type { MotionComponentProps } from '../index';
import { useBundledFont } from './fonts';
import { IconGlyph } from './Icon';
import { clamp01, easeOutBack } from './people';
import { panelEnter } from './UiPanel';

const mix = (a: string, b: string, pct: number) =>
  pct <= 0 ? b : pct >= 100 ? a : `color-mix(in srgb, ${a} ${pct.toFixed(1)}%, ${b})`;

const n = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const s = (v: unknown, fallback: string) => (typeof v === 'string' ? v : fallback);

const TICK_PATH = 'M6.2 12.6 L10.3 16.7 L17.8 8.2';
const CHIP_GRADIENTS: readonly [string, string][] = [
  ['#3b82f6', '#1d4ed8'],
  ['#10b981', '#047857'],
  ['#8b5cf6', '#6d28d9'],
  ['#f59e0b', '#d97706'],
  ['#ec4899', '#be185d'],
  ['#06b6d4', '#0e7490'],
];

function chipGradient(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  const pair = CHIP_GRADIENTS[hash % CHIP_GRADIENTS.length] as [string, string];
  return `linear-gradient(135deg, ${pair[0]}, ${pair[1]})`;
}

function initialsFromName(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  if (words.length === 1) return (words[0] ?? '?').slice(0, 1).toUpperCase();
  return `${(words[0] ?? '')[0] ?? ''}${(words[1] ?? '')[0] ?? ''}`.toUpperCase();
}

type DocItem =
  | { kind: 'checkbox'; initiallyChecked: boolean; uncheckedOrder: number; text: string }
  | { kind: 'bullet'; text: string };

function parseItems(raw: string): DocItem[] {
  let uncheckedOrder = 0;
  return raw
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      if (/^\[[xX]\]\s*/.test(line)) {
        return {
          kind: 'checkbox' as const,
          initiallyChecked: true,
          uncheckedOrder: -1,
          text: line.replace(/^\[[xX]\]\s*/, ''),
        };
      }
      if (/^\[\s?\]\s*/.test(line)) {
        const order = uncheckedOrder++;
        return {
          kind: 'checkbox' as const,
          initiallyChecked: false,
          uncheckedOrder: order,
          text: line.replace(/^\[\s?\]\s*/, ''),
        };
      }
      if (/^[-*]\s+/.test(line)) {
        return { kind: 'bullet' as const, text: line.replace(/^[-*]\s+/, '') };
      }
      return { kind: 'bullet' as const, text: line };
    });
}

function highlightText(text: string, phrase: string, accent: string, isDark: boolean): ReactNode {
  const target = phrase.trim();
  if (!target) return text;
  const lower = text.toLowerCase();
  const needle = target.toLowerCase();
  const parts: ReactNode[] = [];
  let cursor = 0;
  while (cursor < text.length) {
    const idx = lower.indexOf(needle, cursor);
    if (idx === -1) {
      parts.push(text.slice(cursor));
      break;
    }
    if (idx > cursor) parts.push(text.slice(cursor, idx));
    const hit = text.slice(idx, idx + target.length);
    parts.push(
      <span
        key={`hl-${idx}`}
        data-testid="doc-highlight"
        style={{
          background: mix(accent, 'transparent', isDark ? 30 : 18),
          color: isDark ? '#dbeafe' : mix(accent, '#0f172a', 72),
          borderBottom: `2.5px solid ${accent}`,
          borderRadius: '0.22em',
          padding: '0.02em 0.18em',
          fontWeight: 600,
        }}
      >
        {hit}
      </span>,
    );
    cursor = idx + target.length;
  }
  return parts;
}

function AnimatedCheckbox({
  progress,
  accent,
  muted,
  size,
}: {
  progress: number;
  accent: string;
  muted: string;
  size: number;
}) {
  const filled = progress > 0.05;
  const bounce = progress > 0 && progress < 1 ? 1 + Math.sin(progress * Math.PI) * 0.14 : 1;
  const dashOffset = Math.round((1 - progress) * 10000) / 10000;

  return (
    <svg
      data-testid="doc-checkbox"
      data-checked={progress >= 0.99 ? 'true' : 'false'}
      data-progress={progress.toFixed(3)}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      style={{ flex: 'none', display: 'block', transform: `scale(${bounce.toFixed(3)})` }}
    >
      <rect
        x={2}
        y={2}
        width={20}
        height={20}
        rx={6}
        fill={filled ? mix(accent, 'transparent', clamp01(progress * 1.4) * 100) : 'none'}
        stroke={filled ? accent : muted}
        strokeWidth={2.2}
      />
      <path
        data-testid="doc-checkbox-tick"
        d={TICK_PATH}
        fill="none"
        stroke="#ffffff"
        strokeWidth={2.8}
        strokeLinecap="round"
        strokeLinejoin="round"
        pathLength={1}
        strokeDasharray="1 2"
        strokeDashoffset={dashOffset}
        opacity={progress > 0 ? 1 : 0}
      />
    </svg>
  );
}

export function DocCanvas({ frame, width: stageWidth, height: stageHeight, props }: MotionComponentProps) {
  const stack = useBundledFont('Plus Jakarta Sans', 400);
  useBundledFont('Plus Jakarta Sans', 600);
  useBundledFont('Plus Jakarta Sans', 700);

  const theme = s(props.theme, 'light');
  const isDark = theme === 'dark';
  const accent = s(props.accentColor, '#2563eb');
  const w = n(props.width, 1240);
  const h = n(props.height, 820);
  const fs = n(props.fontSize, 30);
  const scale = Math.min(4, Math.max(0.25, n(props.scale, 1)));
  const enter = panelEnter(
    frame,
    s(props.enter, 'rise'),
    n(props.enterStart, 0),
    n(props.enterFrames, 18),
    88,
  );

  const bg = isDark ? '#111622' : '#ffffff';
  const headerBg = isDark ? '#0c101a' : '#f8fafc';
  const fg = isDark ? '#f1f5f9' : '#0f172a';
  const muted = isDark ? '#94a3b8' : '#64748b';
  const border = isDark ? 'rgba(255,255,255,0.10)' : '#e2e8f0';

  const title = s(props.title, 'Project Notes');
  const subtitleRaw = s(props.subtitle, '#design  ·  Updated today');
  const metaParts = subtitleRaw
    .split('·')
    .map((p) => p.trim())
    .filter(Boolean);
  const attendees = s(props.attendees, 'Maya, Ravi, Leo')
    .split(',')
    .map((a) => a.trim())
    .filter(Boolean);
  const summaryLabel = s(props.summaryLabel, 'Summary');
  const summary = s(props.summary, '');
  const actionLabel = s(props.actionLabel, 'Next steps');
  const highlightPhrase = s(props.highlightPhrase, '');
  const checkAt = n(props.checkAt, 45);
  const scrollY = n(props.scrollY, 0);

  const items = parseItems(s(props.items, ''));
  const itemCheckProgress = (item: DocItem): number => {
    if (item.kind !== 'checkbox') return 0;
    if (item.initiallyChecked) return 1;
    if (checkAt < 0) return 0;
    const start = checkAt + item.uncheckedOrder * 10;
    return clamp01((frame - start) / 10);
  };

  const checkboxItems = items.filter((it) => it.kind === 'checkbox');
  const checkedCount = checkboxItems.filter((it) => itemCheckProgress(it) >= 0.85).length;

  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        width: stageWidth,
        height: stageHeight,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <div
        data-testid="doc-canvas"
        data-theme={theme}
        style={{
          width: w,
          height: h,
          boxSizing: 'border-box',
          borderRadius: Math.max(20, fs * 0.9),
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
          background: bg,
          color: fg,
          fontFamily: stack,
          fontSize: fs,
          border: `1px solid ${border}`,
          boxShadow: isDark
            ? '0 42px 108px rgba(0,0,0,0.60), 0 14px 34px rgba(0,0,0,0.36), inset 0 1px 0 rgba(255,255,255,0.12)'
            : '0 38px 100px rgba(15,23,42,0.20), 0 12px 30px rgba(15,23,42,0.10), inset 0 1px 0 rgba(255,255,255,0.9)',
          opacity: enter.opacity,
          transform: `translateY(${enter.translateY}px) scale(${enter.scale * scale})`,
        }}
      >
        <div
          style={{
            height: 5,
            background: `linear-gradient(90deg, ${accent}, ${mix(accent, '#6366f1', 50)}, ${mix(accent, '#06b6d4', 40)})`,
            flex: 'none',
          }}
        />

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: `${fs * 0.48}px ${fs * 1.15}px`,
            background: headerBg,
            borderBottom: `1px solid ${border}`,
            flex: 'none',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: fs * 0.4 }}>
            <IconGlyph name="doc" size={fs * 0.78} color={accent} strokeWidth={2.2} />
            <span style={{ fontSize: fs * 0.68, fontWeight: 600, color: muted }}>Canvas</span>
          </div>
          <span
            style={{
              padding: `${fs * 0.14}px ${fs * 0.52}px`,
              borderRadius: 999,
              border: `1px solid ${border}`,
              background: bg,
              color: muted,
              fontSize: fs * 0.58,
              fontWeight: 600,
            }}
          >
            Shared doc
          </span>
        </div>

        <div style={{ flex: 1, minHeight: 0, position: 'relative', overflow: 'hidden' }}>
          <div
            data-testid="doc-scroll-body"
            style={{
              padding: `${fs * 1.15}px ${fs * 1.45}px ${fs * 1.5}px`,
              display: 'flex',
              flexDirection: 'column',
              gap: fs * 0.9,
              transform: `translateY(${-scrollY}px)`,
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: fs * 0.48 }}>
              <h1
                style={{
                  margin: 0,
                  fontSize: fs * 1.62,
                  fontWeight: 700,
                  letterSpacing: '-0.025em',
                  lineHeight: 1.15,
                  color: fg,
                }}
              >
                {title}
              </h1>

              {metaParts.length > 0 && (
                <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: fs * 0.42 }}>
                  {metaParts.map((part, i) => {
                    const isTag = part.startsWith('#');
                    return isTag ? (
                      <span
                        key={`${part}-${i}`}
                        data-testid="doc-tag-pill"
                        style={{
                          padding: `${fs * 0.16}px ${fs * 0.55}px`,
                          borderRadius: 999,
                          background: mix(accent, 'transparent', isDark ? 24 : 12),
                          color: isDark ? '#93c5fd' : accent,
                          fontSize: fs * 0.68,
                          fontWeight: 700,
                        }}
                      >
                        {part}
                      </span>
                    ) : (
                      <span
                        key={`${part}-${i}`}
                        style={{ fontSize: fs * 0.72, color: muted, fontWeight: 500 }}
                      >
                        {part}
                      </span>
                    );
                  })}
                </div>
              )}

              {attendees.length > 0 && (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: fs * 0.36,
                    marginTop: fs * 0.08,
                  }}
                >
                  {attendees.map((person, i) => (
                    <span
                      key={`${person}-${i}`}
                      data-testid="doc-attendee"
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: fs * 0.3,
                        padding: `${fs * 0.14}px ${fs * 0.55}px ${fs * 0.14}px ${fs * 0.18}px`,
                        borderRadius: 999,
                        border: `1px solid ${border}`,
                        background: headerBg,
                        fontSize: fs * 0.66,
                        fontWeight: 600,
                        color: fg,
                      }}
                    >
                      <span
                        style={{
                          width: fs * 0.96,
                          height: fs * 0.96,
                          borderRadius: '50%',
                          background: chipGradient(person),
                          color: '#ffffff',
                          fontSize: fs * 0.44,
                          fontWeight: 700,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flex: 'none',
                        }}
                      >
                        {initialsFromName(person)}
                      </span>
                      <span>{person}</span>
                    </span>
                  ))}
                </div>
              )}
            </div>

            {summary && (
              <div
                data-testid="doc-summary"
                style={{
                  padding: `${fs * 0.78}px ${fs * 0.95}px`,
                  borderRadius: fs * 0.55,
                  borderLeft: `4.5px solid ${accent}`,
                  borderTop: `1px solid ${border}`,
                  borderRight: `1px solid ${border}`,
                  borderBottom: `1px solid ${border}`,
                  background: mix(accent, headerBg, isDark ? 12 : 6),
                  display: 'flex',
                  flexDirection: 'column',
                  gap: fs * 0.32,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: fs * 0.32 }}>
                  <IconGlyph name="star" size={fs * 0.64} color={accent} filled />
                  <span
                    style={{
                      fontSize: fs * 0.62,
                      fontWeight: 700,
                      letterSpacing: '0.07em',
                      textTransform: 'uppercase',
                      color: isDark ? '#93c5fd' : accent,
                    }}
                  >
                    {summaryLabel}
                  </span>
                </div>
                <div style={{ lineHeight: 1.48, fontSize: fs * 0.94, color: fg, fontWeight: 500 }}>
                  {highlightText(summary, highlightPhrase, accent, isDark)}
                </div>
              </div>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: fs * 0.52 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span
                  style={{
                    fontSize: fs * 0.64,
                    fontWeight: 700,
                    letterSpacing: '0.07em',
                    textTransform: 'uppercase',
                    color: muted,
                  }}
                >
                  {actionLabel}
                </span>
                {checkboxItems.length > 0 && (
                  <span
                    data-testid="doc-progress-pill"
                    style={{
                      padding: `${fs * 0.1}px ${fs * 0.5}px`,
                      borderRadius: 999,
                      background:
                        checkedCount === checkboxItems.length
                          ? mix('#10b981', 'transparent', isDark ? 24 : 14)
                          : headerBg,
                      border: `1px solid ${checkedCount === checkboxItems.length ? '#10b981' : border}`,
                      color: checkedCount === checkboxItems.length ? (isDark ? '#6ee7b7' : '#047857') : muted,
                      fontSize: fs * 0.6,
                      fontWeight: 700,
                    }}
                  >
                    {checkedCount} / {checkboxItems.length} done
                  </span>
                )}
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: fs * 0.48 }}>
                {items.map((item, idx) => {
                  const p = itemCheckProgress(item);
                  const done = item.kind === 'checkbox' && p >= 0.95;
                  const fade = easeOutBack(p, 0.8);
                  return item.kind === 'checkbox' ? (
                    <div
                      key={`item-${idx}`}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: fs * 0.55,
                        lineHeight: 1.4,
                        fontSize: fs * 0.95,
                      }}
                    >
                      <AnimatedCheckbox
                        progress={p}
                        accent={accent}
                        muted={muted}
                        size={Math.max(24, fs * 1.08)}
                      />
                      <span
                        style={{
                          color: fg,
                          opacity: done ? 0.58 : 0.96 - Math.min(0.32, fade * 0.2),
                          textDecoration: done ? 'line-through' : 'none',
                        }}
                      >
                        {highlightText(item.text, highlightPhrase, accent, isDark)}
                      </span>
                    </div>
                  ) : (
                    <div
                      key={`item-${idx}`}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: fs * 0.65,
                        paddingLeft: fs * 0.34,
                        lineHeight: 1.42,
                        fontSize: fs * 0.94,
                        color: fg,
                        opacity: 0.9,
                      }}
                    >
                      <span
                        style={{
                          width: Math.max(8, fs * 0.32),
                          height: Math.max(8, fs * 0.32),
                          borderRadius: '50%',
                          background: accent,
                          flex: 'none',
                        }}
                      />
                      <span>{highlightText(item.text, highlightPhrase, accent, isDark)}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {scrollY > 4 && (
            <div
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                right: 0,
                height: fs * 1.4,
                background: `linear-gradient(180deg, ${bg}, transparent)`,
                pointerEvents: 'none',
              }}
            />
          )}
          <div
            style={{
              position: 'absolute',
              bottom: 0,
              left: 0,
              right: 0,
              height: fs * 1.3,
              background: `linear-gradient(0deg, ${bg}, transparent)`,
              pointerEvents: 'none',
            }}
          />
        </div>
      </div>
    </div>
  );
}
