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

const AVATAR_GRADIENTS: readonly [string, string][] = [
  ['#3b82f6', '#1d4ed8'],
  ['#10b981', '#047857'],
  ['#8b5cf6', '#6d28d9'],
  ['#f59e0b', '#d97706'],
  ['#ec4899', '#be185d'],
  ['#06b6d4', '#0e7490'],
  ['#f97316', '#c2410c'],
  ['#6366f1', '#4338ca'],
];

function gradientForName(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  }
  const pair = AVATAR_GRADIENTS[hash % AVATAR_GRADIENTS.length] as [string, string];
  return `linear-gradient(135deg, ${pair[0]}, ${pair[1]})`;
}

function initialsFromName(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  if (words.length === 1) return (words[0] ?? '?').slice(0, 2).toUpperCase();
  return `${(words[0] ?? '')[0] ?? ''}${(words[1] ?? '')[0] ?? ''}`.toUpperCase();
}

type Reaction = { kind: string; count: number };
type ParsedMessage = {
  name: string;
  time: string;
  body: string;
  reactions: Reaction[];
  grouped: boolean;
};

function parseReactions(raw: string): Reaction[] {
  if (!raw.trim()) return [];
  return raw
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const [kindRaw, countRaw] = entry.split(':');
      const kind = (kindRaw ?? '').trim();
      const count = Math.max(1, Math.round(Number(countRaw ?? '1')) || 1);
      return { kind, count };
    })
    .filter((r) => r.kind.length > 0);
}

function parseMessages(raw: string): ParsedMessage[] {
  const lines = raw
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const out: ParsedMessage[] = [];
  for (const line of lines) {
    const parts = line.split('|').map((p) => p.trim());
    const name = parts[0] || 'Member';
    const time = parts.length >= 3 ? (parts[1] ?? '') : '';
    const body = parts.length >= 3 ? (parts[2] ?? '') : (parts[1] ?? parts[0] ?? '');
    const reactions = parts.length >= 4 ? parseReactions(parts[3] ?? '') : [];
    const prev = out[out.length - 1];
    out.push({
      name,
      time,
      body,
      reactions,
      grouped: prev !== undefined && prev.name.toLowerCase() === name.toLowerCase(),
    });
  }
  return out;
}

function renderMessageBody(body: string, accent: string, isDark: boolean): ReactNode[] {
  const parts = body.split(/(@[A-Za-z0-9_]+)/g);
  return parts.map((part, i) => {
    if (part.startsWith('@') && part.length > 1) {
      return (
        <span
          key={`${part}-${i}`}
          style={{
            color: isDark ? '#93c5fd' : accent,
            background: mix(accent, 'transparent', isDark ? 26 : 13),
            padding: '0 0.24em',
            borderRadius: '0.28em',
            fontWeight: 600,
          }}
        >
          {part}
        </span>
      );
    }
    return part;
  });
}

function ReactionGlyph({ kind, size, color }: { kind: string; size: number; color: string }) {
  const k = kind.toLowerCase();
  if (k === 'thumbsup' || k === 'thumbs_up' || k === 'like') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke={color}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        style={{ display: 'block', flex: 'none' }}
      >
        <path d="M7 10.5 V20 H4.5 A1.5 1.5 0 0 1 3 18.5 V12 A1.5 1.5 0 0 1 4.5 10.5 Z" fill={color} />
        <path d="M7 10.5 L10.8 4.2 A1.8 1.8 0 0 1 14 5.2 V9.5 H19 A2 2 0 0 1 20.9 12 L19.6 18 A2.5 2.5 0 0 1 17.2 20 H7" />
      </svg>
    );
  }
  if (k === 'heart') return <IconGlyph name="heart" size={size} color="#ef4444" filled />;
  if (k === 'star') return <IconGlyph name="star" size={size} color="#f59e0b" filled />;
  if (k === 'check') return <IconGlyph name="check" size={size} color="#10b981" strokeWidth={2.8} />;
  if (k === 'smile') return <IconGlyph name="smile" size={size} color={color} />;
  return <IconGlyph name="star" size={size} color={color} filled />;
}

export function ChatThread({ frame, width: stageWidth, height: stageHeight, props }: MotionComponentProps) {
  const stack = useBundledFont('Figtree', 400);
  useBundledFont('Figtree', 600);
  useBundledFont('Figtree', 700);

  const theme = s(props.theme, 'light');
  const isDark = theme === 'dark';
  const accent = s(props.accentColor, '#2563eb');
  const w = n(props.width, 1180);
  const h = n(props.height, 760);
  const fs = n(props.fontSize, 30);
  const scale = Math.min(4, Math.max(0.25, n(props.scale, 1)));
  const enterStart = n(props.enterStart, 0);
  const enter = panelEnter(frame, s(props.enter, 'rise'), enterStart, n(props.enterFrames, 18), 88);
  const stagger = Math.max(0, n(props.staggerFrames, 14));

  const bg = isDark ? '#111622' : '#ffffff';
  const headerBg = isDark ? '#0c101a' : '#f8fafc';
  const fg = isDark ? '#f1f5f9' : '#0f172a';
  const muted = isDark ? '#94a3b8' : '#64748b';
  const border = isDark ? 'rgba(255,255,255,0.10)' : '#e2e8f0';
  const chipBg = isDark ? 'rgba(255,255,255,0.06)' : '#f1f5f9';

  const messages = parseMessages(s(props.messages, ''));
  const dividerAfter = Math.max(0, Math.round(n(props.dividerAfter, 0)));
  const dividerLabel = s(props.dividerLabel, 'New');
  const showCard = Boolean(props.showCard);
  const showTyping = Boolean(props.showTyping);
  const typingName = s(props.typingName, 'Priya');
  const highlightCardAt = n(props.highlightCardAt, -1);

  const msgProgress = (index: number) => {
    if (stagger <= 0) return 1;
    const startAt = enterStart + 6 + index * stagger;
    return clamp01((frame - startAt) / 12);
  };

  const cardHighlight = highlightCardAt >= 0 ? clamp01((frame - highlightCardAt) / 10) : 0;
  const cardPulse =
    highlightCardAt >= 0 && frame >= highlightCardAt
      ? Math.sin(clamp01((frame - highlightCardAt) / 14) * Math.PI) * 0.02
      : 0;
  const cardReveal = msgProgress(messages.length);
  const typingReveal = msgProgress(messages.length + (showCard ? 0.6 : 0));

  const avatarSize = Math.max(44, fs * 1.92);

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
        data-testid="chat-thread"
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
            ? '0 40px 100px rgba(0,0,0,0.58), 0 14px 32px rgba(0,0,0,0.34), inset 0 1px 0 rgba(255,255,255,0.12)'
            : '0 36px 96px rgba(15,23,42,0.22), 0 12px 28px rgba(15,23,42,0.11), inset 0 1px 0 rgba(255,255,255,0.9)',
          opacity: enter.opacity,
          transform: `translateY(${enter.translateY}px) scale(${enter.scale * scale})`,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: `${fs * 0.68}px ${fs * 1.1}px`,
            background: headerBg,
            borderBottom: `1px solid ${border}`,
            flex: 'none',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: fs * 0.52 }}>
            <span style={{ fontWeight: 700, fontSize: fs * 1.05 }}>{s(props.title, 'Thread')}</span>
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: fs * 0.22,
                padding: `${fs * 0.18}px ${fs * 0.55}px`,
                borderRadius: 999,
                background: mix(accent, 'transparent', isDark ? 24 : 12),
                color: isDark ? '#93c5fd' : accent,
                fontSize: fs * 0.72,
                fontWeight: 600,
              }}
            >
              {s(props.channel, '#design')}
            </span>
          </div>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: fs * 0.35,
              padding: `${fs * 0.2}px ${fs * 0.6}px`,
              borderRadius: 999,
              border: `1px solid ${border}`,
              background: bg,
              color: muted,
              fontSize: fs * 0.68,
              fontWeight: 600,
            }}
          >
            <IconGlyph name="users" size={fs * 0.68} color={muted} strokeWidth={2} />
            <span>{s(props.memberCount, '12')}</span>
          </div>
        </div>

        <div
          style={{
            flex: 1,
            minHeight: 0,
            padding: `${fs * 0.9}px ${fs * 1.1}px`,
            display: 'flex',
            flexDirection: 'column',
            gap: fs * 0.55,
            overflow: 'hidden',
          }}
        >
          {messages.map((msg, idx) => {
            const p = msgProgress(idx);
            const eased = easeOutBack(p, 1.35);
            const showDivider = dividerAfter > 0 && idx + 1 === dividerAfter;
            return (
              <div key={`${msg.name}-${idx}`}>
                <div
                  data-testid="chat-message"
                  data-grouped={msg.grouped ? 'true' : 'false'}
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: fs * 0.68,
                    marginTop: msg.grouped ? -fs * 0.16 : fs * 0.12,
                    opacity: clamp01(p * 1.6),
                    transform:
                      p < 1
                        ? `translateY(${(1 - eased) * fs * 0.65}px) scale(${0.97 + 0.03 * eased})`
                        : undefined,
                    transformOrigin: 'left top',
                  }}
                >
                  {msg.grouped ? (
                    <div style={{ width: avatarSize, flex: 'none' }} />
                  ) : (
                    <div
                      data-testid="chat-avatar"
                      style={{
                        width: avatarSize,
                        height: avatarSize,
                        borderRadius: '50%',
                        flex: 'none',
                        background: gradientForName(msg.name),
                        color: '#ffffff',
                        fontWeight: 700,
                        fontSize: avatarSize * 0.39,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        boxShadow: '0 6px 16px rgba(15,23,42,0.18), inset 0 1px 0 rgba(255,255,255,0.28)',
                      }}
                    >
                      {initialsFromName(msg.name)}
                    </div>
                  )}

                  <div
                    style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: fs * 0.18 }}
                  >
                    {!msg.grouped && (
                      <div style={{ display: 'flex', alignItems: 'baseline', gap: fs * 0.45 }}>
                        <span style={{ fontWeight: 700, fontSize: fs * 0.96, color: fg }}>{msg.name}</span>
                        {msg.time && (
                          <span style={{ fontSize: fs * 0.68, color: muted, fontWeight: 500 }}>
                            {msg.time}
                          </span>
                        )}
                      </div>
                    )}
                    <div
                      style={{
                        lineHeight: 1.38,
                        fontSize: fs * 0.95,
                        color: fg,
                        opacity: isDark ? 0.94 : 0.9,
                      }}
                    >
                      {renderMessageBody(msg.body, accent, isDark)}
                    </div>
                    {msg.reactions.length > 0 && (
                      <div
                        style={{ display: 'flex', flexWrap: 'wrap', gap: fs * 0.32, marginTop: fs * 0.14 }}
                      >
                        {msg.reactions.map((rx, ri) => (
                          <span
                            key={`${rx.kind}-${ri}`}
                            data-testid="chat-reaction"
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: fs * 0.24,
                              padding: `${fs * 0.14}px ${fs * 0.48}px`,
                              borderRadius: 999,
                              background: rx.count >= 2 ? mix(accent, chipBg, isDark ? 30 : 14) : chipBg,
                              border: `1px solid ${rx.count >= 2 ? mix(accent, border, 40) : border}`,
                              fontSize: fs * 0.68,
                              fontWeight: 700,
                              color: rx.count >= 2 ? (isDark ? '#bfdbfe' : accent) : muted,
                            }}
                          >
                            <ReactionGlyph
                              kind={rx.kind}
                              size={fs * 0.66}
                              color={rx.count >= 2 ? accent : muted}
                            />
                            <span>{rx.count}</span>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {showDivider && (
                  <div
                    data-testid="chat-divider"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: fs * 0.55,
                      marginTop: fs * 0.62,
                      marginBottom: fs * 0.12,
                      opacity: clamp01(p * 1.4),
                    }}
                  >
                    <div style={{ flex: 1, height: 1.5, background: accent, opacity: 0.45 }} />
                    <span
                      style={{
                        padding: `${fs * 0.1}px ${fs * 0.52}px`,
                        borderRadius: 999,
                        background: mix(accent, 'transparent', isDark ? 25 : 12),
                        color: isDark ? '#93c5fd' : accent,
                        fontSize: fs * 0.64,
                        fontWeight: 700,
                        letterSpacing: '0.03em',
                        textTransform: 'uppercase',
                      }}
                    >
                      {dividerLabel}
                    </span>
                    <div style={{ width: fs * 1.6, height: 1.5, background: accent, opacity: 0.45 }} />
                  </div>
                )}
              </div>
            );
          })}

          {showCard && (
            <div
              data-testid="chat-card"
              data-highlighted={cardHighlight > 0 ? 'true' : 'false'}
              style={{
                marginTop: fs * 0.25,
                marginLeft: avatarSize + fs * 0.68,
                padding: `${fs * 0.62}px ${fs * 0.8}px`,
                borderRadius: fs * 0.62,
                border: `1.5px solid ${cardHighlight > 0 ? accent : border}`,
                background: cardHighlight > 0 ? mix(accent, headerBg, isDark ? 18 : 7) : headerBg,
                display: 'flex',
                alignItems: 'center',
                gap: fs * 0.65,
                boxShadow:
                  cardHighlight > 0
                    ? `0 0 0 ${Math.round(cardHighlight * 4)}px ${mix(accent, 'transparent', 24)}, 0 12px 28px ${mix(accent, 'transparent', 18)}`
                    : undefined,
                opacity: clamp01(cardReveal * 1.6),
                transform: `translateY(${(1 - easeOutBack(cardReveal, 1.1)) * fs * 0.5}px) scale(${1 + cardPulse})`,
              }}
            >
              <div
                style={{
                  width: fs * 2.0,
                  height: fs * 2.0,
                  borderRadius: fs * 0.48,
                  background: `linear-gradient(135deg, ${accent}, ${mix(accent, '#6366f1', 45)})`,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flex: 'none',
                  boxShadow: '0 6px 14px rgba(37,99,235,0.28)',
                }}
              >
                <IconGlyph name="doc" size={fs * 1.0} color="#ffffff" strokeWidth={2.2} />
              </div>
              <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: fs * 0.12 }}>
                <div style={{ fontWeight: 700, fontSize: fs * 0.88, color: fg }}>
                  {s(props.cardTitle, 'Launch cover notes')}
                </div>
                <div style={{ fontSize: fs * 0.68, color: muted, fontWeight: 500 }}>
                  {s(props.cardSubtitle, 'Updated 2 minutes ago · 4 comments')}
                </div>
              </div>
              <IconGlyph name="chevronRight" size={fs * 0.85} color={muted} strokeWidth={2.2} />
            </div>
          )}

          {showTyping && (
            <div
              data-testid="chat-typing"
              style={{
                marginTop: 'auto',
                paddingTop: fs * 0.25,
                display: 'flex',
                alignItems: 'center',
                gap: fs * 0.45,
                opacity: clamp01(typingReveal * 1.4),
              }}
            >
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: Math.max(5, fs * 0.22),
                  padding: `${fs * 0.28}px ${fs * 0.55}px`,
                  borderRadius: 999,
                  background: chipBg,
                  border: `1px solid ${border}`,
                }}
              >
                {[0, 1, 2].map((dot) => {
                  const wave = Math.sin(frame * 0.28 - dot * 0.9);
                  const dy = -Math.max(0, wave) * fs * 0.2;
                  const op = 0.4 + 0.6 * ((wave + 1) / 2);
                  return (
                    <span
                      key={dot}
                      style={{
                        width: Math.max(7, fs * 0.26),
                        height: Math.max(7, fs * 0.26),
                        borderRadius: '50%',
                        background: accent,
                        opacity: op,
                        transform: `translateY(${dy.toFixed(2)}px)`,
                        display: 'block',
                      }}
                    />
                  );
                })}
              </div>
              <span style={{ fontSize: fs * 0.68, color: muted, fontWeight: 500 }}>
                <strong style={{ color: fg, fontWeight: 600 }}>{typingName}</strong> is typing...
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
