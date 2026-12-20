import type { CSSProperties, ReactNode } from 'react';
import { Img } from 'remotion';
import type { MotionComponentProps } from '../index';
import { useBundledFont } from './fonts';
import { IconGlyph } from './Icon';
import {
  type Avatar as AvatarSpec,
  type BarItem,
  parseMarkup,
  type Row,
  type Span,
  spansText,
} from './uiMarkup';

const FONTS = ['Figtree', 'Lato', 'Inter', 'Plus Jakarta Sans'];
export const AVATAR_COLORS = [
  '#e07a5f',
  '#3d85c6',
  '#5fa88a',
  '#a06cd5',
  '#e8a23a',
  '#e05c8a',
  '#2fa4a9',
  '#7a8b99',
];
export const ROW_REVEAL_FRAMES = 10;
export const HIGHLIGHT_FRAMES = 5;

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
const easeOutBack = (t: number) => 1 + 2.4 * (t - 1) ** 3 + 1.4 * (t - 1) ** 2;

/** Avatar colour for `@avatar:N` (1-based, wraps around the 8-colour palette). */
export function avatarColor(index: number): string {
  const n = Number.isFinite(index) ? Math.trunc(index) : 1;
  return AVATAR_COLORS[(((n - 1) % 8) + 8) % 8] as string;
}

/** Panel enter state at a frame. `rise` slides up from below and overshoots, `pop` scales up, `fade` fades. */
export function panelEnter(
  frame: number,
  mode: string,
  start: number,
  frames: number,
  rise = 110,
): { opacity: number; translateY: number; scale: number } {
  if (mode !== 'rise' && mode !== 'pop' && mode !== 'fade') return { opacity: 1, translateY: 0, scale: 1 };
  const t = clamp01((frame - start) / Math.max(1, frames));
  const eased = easeOutBack(t);
  if (mode === 'fade') return { opacity: t, translateY: 0, scale: 1 };
  if (mode === 'pop') return { opacity: clamp01(t * 3), translateY: 0, scale: 0.8 + 0.2 * eased };
  return { opacity: clamp01(t * 3), translateY: (1 - eased) * rise, scale: 1 };
}

/** Row reveal 0..1 for row `index` (0-based). With stagger 0 every row is fully shown. */
export function rowReveal(frame: number, index: number, start: number, stagger: number): number {
  if (stagger <= 0) return 1;
  return clamp01((frame - (start + 6 + index * stagger)) / ROW_REVEAL_FRAMES);
}

/** Highlight amount 0..1 of a row at a frame: turns to the accent colour at `at` over a few frames. */
export function highlightAmount(frame: number, at: number): number {
  return clamp01((frame - at) / HIGHLIGHT_FRAMES);
}

const mix = (a: string, b: string, pct: number) =>
  pct <= 0 ? b : pct >= 100 ? a : `color-mix(in srgb, ${a} ${pct.toFixed(1)}%, ${b})`;

type Ctx = {
  fs: number;
  text: string;
  muted: string;
  accent: string;
  danger: string;
  border: string;
  bar: string;
  stack: string;
  assetUrls: Record<string, string>;
};
/** Colours of a row: normal, or blended towards white while highlighted. */
type Tone = { fg: string; muted: string; mention: string; chip: string };

function Spans({ spans, ctx, tone }: { spans: Span[]; ctx: Ctx; tone: Tone }) {
  return (
    <>
      {spans.map((s, i) => {
        const color = s.muted ? tone.muted : tone.fg;
        const key = `${i}-${s.t}`;
        if (s.t === 'icon') {
          return (
            <IconGlyph
              key={key}
              name={s.name}
              size={ctx.fs * 1.05}
              color={color}
              strokeWidth={2}
              style={{ display: 'inline-block', verticalAlign: '-0.18em', margin: '0 0.2em' }}
            />
          );
        }
        if (s.t === 'avatar') {
          const next = spans.slice(i + 1).find((n) => n.t === 'text' && n.text.trim());
          const initial = next && next.t === 'text' ? next.text.trim().replace(/^\W+/, '') : '';
          return (
            <span
              key={key}
              style={{ display: 'inline-flex', verticalAlign: 'middle', margin: '0 0.35em 0 0.1em' }}
            >
              <Avatar avatar={s.avatar} initial={initial} ctx={ctx} />
            </span>
          );
        }
        if (s.t === 'mention') {
          return (
            <span
              key={key}
              style={{
                color: tone.mention,
                background: tone.chip,
                borderRadius: ctx.fs * 0.25,
                padding: `0 ${ctx.fs * 0.2}px`,
                fontWeight: s.bold ? 700 : 600,
              }}
            >
              {s.text}
            </span>
          );
        }
        return (
          <span key={key} style={{ color, fontWeight: s.bold ? 700 : 'inherit' }}>
            {s.text}
          </span>
        );
      })}
    </>
  );
}

function Avatar({ avatar, initial: label, ctx }: { avatar: AvatarSpec; initial: string; ctx: Ctx }) {
  const size = ctx.fs * 1.9;
  const base: CSSProperties = { width: size, height: size, borderRadius: '50%', flex: 'none' };
  if (avatar.kind === 'img') {
    const url = Object.hasOwn(ctx.assetUrls, avatar.assetId) ? ctx.assetUrls[avatar.assetId] : undefined;
    if (url) return <Img src={url} style={{ ...base, objectFit: 'cover' }} />;
    return <div data-testid="ui-avatar-placeholder" style={{ ...base, background: ctx.border }} />;
  }
  const initial = (label.trim()[0] ?? '').toUpperCase();
  return (
    <div
      data-testid="ui-avatar"
      style={{
        ...base,
        background: avatarColor(avatar.index),
        color: '#fff',
        fontWeight: 700,
        fontSize: size * 0.46,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {initial}
    </div>
  );
}

function BarView({ items, ctx, tone }: { items: BarItem[]; ctx: Ctx; tone: Tone }) {
  const { fs } = ctx;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: fs * 0.6 }}>
      {items.map((item, i) => {
        const key = `${i}-${item.kind}`;
        const prev = items[i - 1];
        if (item.kind === 'button') {
          const primary = item.style === 'primary';
          const danger = item.style === 'danger';
          return (
            <span
              key={key}
              data-testid={`ui-button-${item.style}`}
              style={{
                marginLeft: !prev ? 'auto' : prev.kind !== 'button' ? 'auto' : 0,
                padding: `${fs * 0.45}px ${fs * 1.1}px`,
                borderRadius: fs * 0.5,
                fontWeight: 700,
                fontSize: fs * 0.95,
                whiteSpace: 'nowrap',
                color: primary || danger ? '#fff' : tone.fg,
                background: primary ? ctx.accent : danger ? ctx.danger : 'transparent',
                border: `1.5px solid ${primary ? ctx.accent : danger ? ctx.danger : ctx.border}`,
              }}
            >
              {item.label}
            </span>
          );
        }
        if (item.kind === 'toolbar') {
          return (
            <span
              key={key}
              data-testid="ui-toolbar"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: fs * 0.15,
                padding: fs * 0.2,
                border: `1.5px solid ${ctx.border}`,
                borderRadius: fs * 0.65,
              }}
            >
              {item.items.map((name, j) =>
                name === '|' ? (
                  <span
                    // biome-ignore lint/suspicious/noArrayIndexKey: static list
                    key={j}
                    style={{
                      width: 1.5,
                      height: fs * 1.1,
                      background: ctx.border,
                      margin: `0 ${fs * 0.15}px`,
                    }}
                  />
                ) : (
                  <span
                    // biome-ignore lint/suspicious/noArrayIndexKey: static list
                    key={j}
                    style={{
                      width: fs * 1.8,
                      height: fs * 1.8,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <IconGlyph name={name} size={fs * 1.15} color={tone.fg} />
                  </span>
                ),
              )}
            </span>
          );
        }
        return (
          <span
            key={key}
            data-testid="ui-pill"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: fs * 0.3,
              padding: `${fs * 0.35}px ${fs * 0.85}px`,
              borderRadius: 999,
              border: `1.5px solid ${ctx.border}`,
              background: 'transparent',
              fontWeight: 600,
              fontSize: fs * 0.9,
              whiteSpace: 'nowrap',
              color: tone.fg,
            }}
          >
            {item.label}
            {item.chevron && <IconGlyph name="chevronDown" size={fs} color={tone.muted} strokeWidth={2.4} />}
          </span>
        );
      })}
    </div>
  );
}

function TaskBox({ checked, ctx }: { checked: boolean; ctx: Ctx }) {
  const size = ctx.fs * 1.1;
  return (
    <svg
      data-testid={checked ? 'ui-task-checked' : 'ui-task'}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      style={{ flex: 'none' }}
    >
      <rect
        x={1.75}
        y={1.75}
        width={20.5}
        height={20.5}
        rx={5.5}
        fill={checked ? ctx.accent : 'none'}
        stroke={checked ? ctx.accent : ctx.muted}
        strokeWidth={2.2}
      />
      {checked && (
        <path
          d="M6.5 12.5 L10.5 16.5 L17.5 8"
          fill="none"
          stroke="#fff"
          strokeWidth={2.8}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
    </svg>
  );
}

function RowView({ row, ctx, tone }: { row: Row; ctx: Ctx; tone: Tone }) {
  const { fs } = ctx;
  switch (row.kind) {
    case 'spacer':
      return <div style={{ height: fs * 0.4 }} />;
    case 'heading':
      return (
        <div style={{ fontSize: fs * (row.level === 1 ? 1.45 : 1.15), fontWeight: 700, lineHeight: 1.25 }}>
          <Spans spans={row.spans.map((s) => ({ ...s, bold: false }))} ctx={ctx} tone={tone} />
        </div>
      );
    case 'text':
      return (
        <div
          style={{
            lineHeight: 1.4,
            whiteSpace: 'pre-wrap',
            ...(row.actions ? { display: 'flex', alignItems: 'center', gap: fs * 0.6 } : {}),
          }}
        >
          {row.actions ? (
            <span style={{ flex: '1 1 auto', minWidth: 0 }}>
              <Spans spans={row.spans} ctx={ctx} tone={tone} />
            </span>
          ) : (
            <Spans spans={row.spans} ctx={ctx} tone={tone} />
          )}
          {row.actions && <BarView items={row.actions} ctx={ctx} tone={tone} />}
        </div>
      );
    case 'message':
      return (
        <div style={{ display: 'flex', gap: fs * 0.7, alignItems: 'flex-start' }}>
          <Avatar avatar={row.avatar} initial={spansText(row.header)} ctx={ctx} />
          <div style={{ minWidth: 0, lineHeight: 1.35 }}>
            {row.header.length > 0 && (
              <div style={{ fontSize: fs * 0.95, marginBottom: fs * 0.1 }}>
                <Spans spans={row.header} ctx={ctx} tone={tone} />
              </div>
            )}
            <div style={{ whiteSpace: 'pre-wrap' }}>
              <Spans spans={row.body} ctx={ctx} tone={tone} />
            </div>
          </div>
        </div>
      );
    case 'task':
      return (
        <div style={{ display: 'flex', alignItems: 'center', gap: fs * 0.55, lineHeight: 1.35 }}>
          <TaskBox checked={row.checked} ctx={ctx} />
          <div>
            <Spans spans={row.spans} ctx={ctx} tone={tone} />
          </div>
        </div>
      );
    case 'list':
      return (
        <div style={{ display: 'flex', alignItems: 'baseline', gap: fs * 0.55, lineHeight: 1.4 }}>
          <span
            style={{
              width: fs * 0.3,
              height: fs * 0.3,
              borderRadius: '50%',
              background: tone.muted,
              flex: 'none',
              alignSelf: 'center',
            }}
          />
          <div>
            <Spans spans={row.spans} ctx={ctx} tone={tone} />
          </div>
        </div>
      );
    case 'menu':
      return (
        <div style={{ padding: `${fs * 0.22}px 0`, lineHeight: 1.3 }}>
          <Spans spans={row.spans} ctx={ctx} tone={tone} />
        </div>
      );
    case 'bar':
      return <BarView items={row.items} ctx={ctx} tone={tone} />;
    case 'divider':
      return (
        <div style={{ display: 'flex', alignItems: 'center', gap: fs * 0.6 }}>
          <div
            style={{
              flex: 1,
              height: 1.5,
              background: row.label ? ctx.accent : ctx.border,
              opacity: row.label ? 0.55 : 1,
            }}
          />
          {row.label && (
            <span style={{ color: ctx.accent, fontWeight: 700, fontSize: fs * 0.8, letterSpacing: 0.3 }}>
              {row.label}
            </span>
          )}
        </div>
      );
    case 'card':
      return (
        <div
          data-testid="ui-card"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: fs * 0.75,
            padding: fs * 0.7,
            border: `1.5px solid ${ctx.border}`,
            borderRadius: fs * 0.55,
          }}
        >
          <div
            style={{
              width: fs * 2.2,
              height: fs * 2.2,
              borderRadius: fs * 0.5,
              background: mix(ctx.accent, 'transparent', 14),
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flex: 'none',
            }}
          >
            <IconGlyph name={row.icon} size={fs * 1.25} color={ctx.accent} />
          </div>
          <div style={{ lineHeight: 1.3, minWidth: 0 }}>
            <div>
              <Spans spans={row.title.map((s) => ({ ...s, bold: true }))} ctx={ctx} tone={tone} />
            </div>
            {row.subtitle.length > 0 && (
              <div style={{ fontSize: fs * 0.85 }}>
                <Spans spans={row.subtitle} ctx={ctx} tone={tone} />
              </div>
            )}
          </div>
        </div>
      );
  }
}

export function UiPanel({ frame, width, height, props, assetUrls }: MotionComponentProps) {
  const fs = Number(props.fontSize);
  const family = FONTS.includes(String(props.fontFamily)) ? String(props.fontFamily) : 'Figtree';
  const stack = useBundledFont(family, 400);
  useBundledFont(family, 700);
  const ctx: Ctx = {
    fs,
    text: String(props.textColor),
    muted: String(props.mutedColor),
    accent: String(props.accentColor),
    danger: String(props.dangerColor),
    border: String(props.borderColor),
    bar: String(props.titleBarColor),
    stack,
    assetUrls: assetUrls ?? {},
  };
  const rows = parseMarkup(String(props.content));
  const enter = panelEnter(frame, String(props.enter), Number(props.enterStart), Number(props.enterFrames));
  const stagger = Number(props.revealStagger);
  const hlRow = Number(props.highlightRow);
  const hlAmount = highlightAmount(frame, Number(props.highlightAt));
  const chrome = String(props.chrome);
  const panelHeight = Number(props.height);
  const pad = Number(props.padding);
  const shadow = Number(props.shadow);
  const radius = Number(props.radius);

  const rowTone = (amount: number): Tone => ({
    fg: mix('#ffffff', ctx.text, amount * 100),
    muted: mix('#ffffffcc', ctx.muted, amount * 100),
    mention: mix('#ffffff', ctx.accent, amount * 100),
    chip: mix('#ffffff26', mix(ctx.accent, 'transparent', 14), amount * 100),
  });

  const titleBar: ReactNode =
    chrome === 'window' ? (
      <div
        data-testid="ui-titlebar"
        style={{
          display: 'flex',
          alignItems: 'center',
          height: fs * 2.3,
          padding: `0 ${fs * 0.8}px`,
          background: ctx.bar,
          borderBottom: `1.5px solid ${ctx.border}`,
          flex: 'none',
          position: 'relative',
        }}
      >
        <div style={{ display: 'flex', gap: fs * 0.4 }}>
          {['#ff5f57', '#febc2e', '#28c840'].map((c) => (
            <span
              key={c}
              style={{ width: fs * 0.55, height: fs * 0.55, borderRadius: '50%', background: c }}
            />
          ))}
        </div>
        <div
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            textAlign: 'center',
            fontWeight: 600,
            fontSize: fs * 0.85,
            color: ctx.muted,
          }}
        >
          {String(props.title)}
        </div>
      </div>
    ) : chrome === 'header' ? (
      <div
        data-testid="ui-header"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: `${fs * 0.8}px ${pad}px`,
          background: ctx.bar,
          borderBottom: `1.5px solid ${ctx.border}`,
          flex: 'none',
        }}
      >
        <span style={{ fontWeight: 700, fontSize: fs * 1.15 }}>{String(props.title)}</span>
        {Boolean(props.closeButton) && (
          <IconGlyph name="close" size={fs * 1.2} color={ctx.muted} strokeWidth={2.2} />
        )}
      </div>
    ) : null;

  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        width,
        height,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <div
        data-testid="ui-panel"
        style={{
          width: Number(props.width),
          height: panelHeight > 0 ? panelHeight : undefined,
          boxSizing: 'border-box',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          borderRadius: radius,
          background: String(props.background),
          color: ctx.text,
          fontFamily: stack,
          fontSize: fs,
          border: `1.5px solid ${ctx.border}`,
          boxShadow: `0 ${24 * shadow}px ${70 * shadow}px rgba(0,0,0,${0.4 * shadow}), 0 2px 6px rgba(0,0,0,${0.15 * shadow})`,
          opacity: enter.opacity,
          transform: `translate(${Number(props.x)}px, ${Number(props.y) + enter.translateY}px) scale(${enter.scale * Math.min(4, Math.max(0.25, Number(props.scale) || 1))})`,
        }}
      >
        {titleBar}
        <div
          style={{
            padding: pad,
            display: 'flex',
            flexDirection: 'column',
            gap: fs * 0.55,
            flex: 1,
            minHeight: 0,
          }}
        >
          {rows.map((row, i) => {
            const highlighted = row.kind === 'menu' && row.highlighted;
            const timed = hlRow === i + 1;
            const amount = highlighted ? 1 : timed ? hlAmount : 0;
            const reveal = rowReveal(frame, i, Number(props.enterStart), stagger);
            const isMenu = row.kind === 'menu';
            const inset = isMenu || amount > 0 ? fs * 0.5 : 0;
            return (
              <div
                // biome-ignore lint/suspicious/noArrayIndexKey: rows are positional
                key={i}
                data-row={i + 1}
                style={{
                  position: 'relative',
                  margin: `0 ${-inset}px`,
                  padding: `0 ${inset}px`,
                  borderRadius: fs * 0.4,
                  opacity: reveal,
                  transform: reveal < 1 ? `translateY(${(1 - reveal) * fs * 0.6}px)` : undefined,
                }}
              >
                <div
                  data-testid={amount > 0 ? 'ui-highlight' : undefined}
                  style={{
                    position: 'absolute',
                    inset: 0,
                    borderRadius: fs * 0.4,
                    background: ctx.accent,
                    opacity: amount,
                  }}
                />
                <div style={{ position: 'relative' }}>
                  <RowView row={row} ctx={ctx} tone={rowTone(amount)} />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
