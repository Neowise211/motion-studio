/* biome-ignore-all lint/suspicious/noArrayIndexKey: frame-generated lists have stable order */
import type { CSSProperties } from 'react';
import { Img } from 'remotion';
import type { MotionComponentProps } from '../index';
import { useBundledFont } from './fonts';
import { IconGlyph } from './Icon';
import { panelEnter } from './UiPanel';

const mix = (a: string, b: string, pct: number) =>
  pct <= 0 ? b : pct >= 100 ? a : `color-mix(in srgb, ${a} ${pct.toFixed(1)}%, ${b})`;

const n = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const s = (v: unknown, fallback: string) => (typeof v === 'string' ? v : fallback);

function csvList(raw: string): string[] {
  return raw
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function windowShadow(level: string, isDark: boolean): string {
  if (level === 'none') return 'none';
  if (level === 'soft') {
    return isDark
      ? '0 22px 54px rgba(0,0,0,0.44), 0 6px 16px rgba(0,0,0,0.28)'
      : '0 20px 52px rgba(15,23,42,0.16), 0 4px 14px rgba(15,23,42,0.08)';
  }
  return isDark
    ? '0 46px 120px rgba(0,0,0,0.62), 0 18px 42px rgba(0,0,0,0.40), 0 2px 10px rgba(0,0,0,0.28)'
    : '0 42px 110px rgba(15,23,42,0.28), 0 14px 36px rgba(15,23,42,0.15), 0 2px 8px rgba(15,23,42,0.08)';
}

function TrafficLights({ size, muted }: { size: number; muted: boolean }) {
  const colors = muted ? ['#94a3b8', '#94a3b8', '#94a3b8'] : ['#ff5f57', '#febc2e', '#28c840'];
  return (
    <div data-testid="bf-traffic-lights" style={{ display: 'flex', alignItems: 'center', gap: size * 0.65 }}>
      {colors.map((c, i) => (
        <span
          key={`${c}-${i}`}
          style={{
            width: size,
            height: size,
            borderRadius: '50%',
            background: c,
            boxShadow: 'inset 0 0 0 1px rgba(0,0,0,0.12)',
            display: 'block',
            flex: 'none',
          }}
        />
      ))}
    </div>
  );
}

function LockGlyph({ size, color }: { size: number; color: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={2.2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={{ flex: 'none', display: 'block' }}
    >
      <rect x={5} y={11} width={14} height={9.5} rx={2.5} />
      <path d="M8.5 11 V7.5 A3.5 3.5 0 0 1 15.5 7.5 V11" />
    </svg>
  );
}

function DefaultWorkspaceArt({
  title,
  accent,
  isDark,
  fs,
  border,
  muted,
  fg,
}: {
  title: string;
  accent: string;
  isDark: boolean;
  fs: number;
  border: string;
  muted: string;
  fg: string;
}) {
  const cardBg = isDark ? 'rgba(255,255,255,0.04)' : '#ffffff';
  const softLine = isDark ? 'rgba(255,255,255,0.10)' : 'rgba(15,23,42,0.08)';
  const strongLine = isDark ? 'rgba(255,255,255,0.18)' : 'rgba(15,23,42,0.14)';
  const bars = [42, 68, 54, 84, 62, 92, 76, 88];
  return (
    <div
      data-testid="bf-placeholder-art"
      style={{
        position: 'absolute',
        inset: 0,
        padding: `${fs * 1.35}px ${fs * 1.5}px`,
        display: 'flex',
        flexDirection: 'column',
        gap: fs * 1.0,
        background: isDark
          ? `radial-gradient(circle at 85% 15%, ${mix(accent, 'transparent', 14)}, transparent 55%)`
          : `radial-gradient(circle at 85% 15%, ${mix(accent, 'transparent', 10)}, transparent 52%), #f8fafc`,
        boxSizing: 'border-box',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: fs }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: fs * 0.25 }}>
          <div style={{ fontSize: fs * 1.25, fontWeight: 700, color: fg, letterSpacing: '-0.02em' }}>
            {title || 'Workspace'}
          </div>
          <div style={{ width: fs * 9, height: fs * 0.34, borderRadius: 99, background: softLine }} />
        </div>
        <div style={{ display: 'flex', gap: fs * 0.5, alignItems: 'center' }}>
          <div
            style={{
              height: fs * 1.45,
              padding: `0 ${fs * 0.85}px`,
              borderRadius: fs * 0.45,
              border: `1px solid ${border}`,
              background: cardBg,
              display: 'flex',
              alignItems: 'center',
              fontSize: fs * 0.68,
              fontWeight: 600,
              color: muted,
            }}
          >
            Share
          </div>
          <div
            style={{
              height: fs * 1.45,
              padding: `0 ${fs * 0.9}px`,
              borderRadius: fs * 0.45,
              background: accent,
              display: 'flex',
              alignItems: 'center',
              fontSize: fs * 0.68,
              fontWeight: 700,
              color: '#ffffff',
            }}
          >
            Publish
          </div>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: fs * 0.75 }}>
        {[
          { label: 'Drafts ready', value: '12', pct: '78%' },
          { label: 'Reviews open', value: '4', pct: '46%' },
          { label: 'On schedule', value: '94%', pct: '94%' },
        ].map((item, idx) => (
          <div
            key={item.label}
            style={{
              padding: `${fs * 0.7}px ${fs * 0.85}px`,
              borderRadius: fs * 0.65,
              border: `1px solid ${border}`,
              background: cardBg,
              display: 'flex',
              flexDirection: 'column',
              gap: fs * 0.32,
              boxShadow: isDark ? 'none' : '0 4px 12px rgba(15,23,42,0.03)',
            }}
          >
            <div style={{ fontSize: fs * 0.64, fontWeight: 600, color: muted }}>{item.label}</div>
            <div style={{ fontSize: fs * 1.25, fontWeight: 700, color: fg, letterSpacing: '-0.02em' }}>
              {item.value}
            </div>
            <div
              style={{
                height: Math.max(5, fs * 0.22),
                borderRadius: 99,
                background: softLine,
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  width: item.pct,
                  height: '100%',
                  borderRadius: 99,
                  background: idx === 0 ? accent : mix(accent, isDark ? '#38bdf8' : '#6366f1', idx * 35),
                }}
              />
            </div>
          </div>
        ))}
      </div>

      <div
        style={{
          flex: 1,
          minHeight: 0,
          display: 'grid',
          gridTemplateColumns: '1.65fr 1fr',
          gap: fs * 0.75,
        }}
      >
        <div
          style={{
            borderRadius: fs * 0.65,
            border: `1px solid ${border}`,
            background: cardBg,
            padding: `${fs * 0.85}px ${fs * 1.0}px`,
            display: 'flex',
            flexDirection: 'column',
            gap: fs * 0.65,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ width: fs * 6.5, height: fs * 0.44, borderRadius: 99, background: strongLine }} />
            <div
              style={{
                width: fs * 2.4,
                height: fs * 0.68,
                borderRadius: 99,
                background: mix(accent, 'transparent', 18),
              }}
            />
          </div>
          <div
            style={{
              flex: 1,
              display: 'flex',
              alignItems: 'flex-end',
              gap: fs * 0.48,
              paddingTop: fs * 0.4,
            }}
          >
            {bars.map((pct, i) => (
              <div
                key={`bar-${pct}-${i}`}
                style={{
                  flex: 1,
                  height: `${pct}%`,
                  borderRadius: `${fs * 0.28}px ${fs * 0.28}px ${fs * 0.1}px ${fs * 0.1}px`,
                  background:
                    i === 5
                      ? `linear-gradient(180deg, ${accent}, ${mix(accent, '#1e3a8a', 68)})`
                      : mix(accent, isDark ? '#334155' : '#cbd5e1', i >= 3 ? 42 : 20),
                }}
              />
            ))}
          </div>
        </div>

        <div
          style={{
            borderRadius: fs * 0.65,
            border: `1px solid ${border}`,
            background: cardBg,
            padding: `${fs * 0.85}px ${fs * 0.9}px`,
            display: 'flex',
            flexDirection: 'column',
            gap: fs * 0.62,
          }}
        >
          <div style={{ width: fs * 5, height: fs * 0.44, borderRadius: 99, background: strongLine }} />
          {[0.92, 0.76, 0.85, 0.64].map((w, i) => (
            <div key={`row-${w}`} style={{ display: 'flex', alignItems: 'center', gap: fs * 0.5 }}>
              <span
                style={{
                  width: fs * 1.1,
                  height: fs * 1.1,
                  borderRadius: '50%',
                  background:
                    i === 0 ? accent : mix(accent, isDark ? '#475569' : '#cbd5e1', (3 - i) * 24 + 12),
                  flex: 'none',
                }}
              />
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: fs * 0.2 }}>
                <div
                  style={{
                    width: `${w * 100}%`,
                    height: fs * 0.34,
                    borderRadius: 99,
                    background: strongLine,
                  }}
                />
                <div
                  style={{
                    width: `${w * 66}%`,
                    height: fs * 0.24,
                    borderRadius: 99,
                    background: softLine,
                  }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function BrowserFrame({
  frame,
  width: stageWidth,
  height: stageHeight,
  props,
  assetUrls,
}: MotionComponentProps) {
  const stack = useBundledFont('Inter', 400);
  useBundledFont('Inter', 600);
  useBundledFont('Inter', 700);

  const theme = s(props.theme, 'light');
  const isDark = theme === 'dark' || theme === 'glass';
  const isGlass = theme === 'glass';
  const isGradient = theme === 'gradient';
  const accent = s(props.accentColor, '#2563eb');
  const rawSurface = s(props.surfaceColor, '#ffffff');
  const surface = isDark && rawSurface.toLowerCase() === '#ffffff' ? '#0f172a' : rawSurface;

  const w = n(props.width, 1360);
  const h = n(props.height, 820);
  const radius = n(props.radius, 24);
  const fs = n(props.fontSize, 28);
  const scale = Math.min(4, Math.max(0.25, n(props.scale, 1)));
  const enter = panelEnter(
    frame,
    s(props.enter, 'rise'),
    n(props.enterStart, 0),
    n(props.enterFrames, 18),
    96,
  );

  const chromeMode = s(props.showChrome, 'browser');
  const showLights = props.showTrafficLights !== false;
  const showSidebar = Boolean(props.showSidebar);
  const tabs = csvList(s(props.tabs, 'Overview, Covers, Notes'));
  const activeTabIdx = Math.max(
    0,
    Math.min(Math.max(0, tabs.length - 1), Math.round(n(props.activeTab, 1)) - 1),
  );
  const sidebarItems = csvList(s(props.sidebarItems, 'Home, #launch, #design, #covers, Notes'));
  const activeSidebarIdx = Math.max(
    0,
    Math.min(Math.max(0, sidebarItems.length - 1), Math.round(n(props.activeSidebar, 2)) - 1),
  );

  const title = s(props.title, 'Workspace');
  const url = s(props.url, 'app.example/workspace');
  const caption = s(props.caption, '').trim();
  const contentImageId = s(props.contentImage, '');
  const contentImageUrl =
    contentImageId && assetUrls && Object.hasOwn(assetUrls, contentImageId)
      ? assetUrls[contentImageId]
      : undefined;

  const fg = isDark ? '#f1f5f9' : '#0f172a';
  const muted = isDark ? '#94a3b8' : '#64748b';
  const border = isGlass
    ? 'rgba(255,255,255,0.16)'
    : isDark
      ? 'rgba(255,255,255,0.10)'
      : 'rgba(15,23,42,0.11)';
  const chromeBg = isGlass
    ? 'rgba(15,23,42,0.68)'
    : isGradient
      ? `linear-gradient(120deg, ${mix(accent, '#f8fafc', 18)}, #eef2ff 55%, ${mix(accent, '#f1f5f9', 14)})`
      : isDark
        ? '#0b1120'
        : '#f1f5f9';
  const bodyBg = isGlass ? mix(surface, 'rgba(15,23,42,0.82)', 45) : surface;
  const sidebarBg = isGlass ? 'rgba(15,23,42,0.46)' : isDark ? 'rgba(255,255,255,0.025)' : '#f8fafc';
  const activeTabBg = isGlass ? 'rgba(255,255,255,0.12)' : isDark ? '#182235' : '#ffffff';
  const urlBg = isGlass ? 'rgba(255,255,255,0.08)' : isDark ? 'rgba(255,255,255,0.06)' : '#ffffff';

  const outerStyle: CSSProperties = {
    width: w,
    height: h,
    borderRadius: radius,
    overflow: 'hidden',
    display: 'flex',
    flexDirection: 'column',
    boxSizing: 'border-box',
    fontFamily: stack,
    fontSize: fs,
    color: fg,
    background: bodyBg,
    backdropFilter: isGlass ? 'blur(26px) saturate(160%)' : undefined,
    border: `1px solid ${border}`,
    boxShadow: `${windowShadow(s(props.shadow, 'deep'), isDark)}, inset 0 1px 0 ${
      isDark ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.9)'
    }`,
    opacity: enter.opacity,
    transform: `translateY(${enter.translateY}px) scale(${enter.scale * scale})`,
  };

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
      <div data-testid="browser-frame" data-theme={theme} data-chrome={chromeMode} style={outerStyle}>
        {chromeMode === 'browser' && (
          <div style={{ background: chromeBg, borderBottom: `1px solid ${border}`, flex: 'none' }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'flex-end',
                gap: fs * 0.75,
                padding: `${fs * 0.52}px ${fs * 0.85}px 0`,
                height: fs * 2.15,
                boxSizing: 'border-box',
              }}
            >
              <div style={{ paddingBottom: fs * 0.52, flex: 'none' }}>
                {showLights && <TrafficLights size={Math.max(12, fs * 0.5)} muted={false} />}
              </div>
              <div style={{ display: 'flex', alignItems: 'flex-end', gap: fs * 0.28, flex: 1, minWidth: 0 }}>
                {(tabs.length > 0 ? tabs : [title]).slice(0, 6).map((label, idx) => {
                  const active = idx === activeTabIdx;
                  return (
                    <div
                      key={`${label}-${idx}`}
                      data-testid={active ? 'bf-active-tab' : 'bf-tab'}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: fs * 0.4,
                        padding: `${fs * 0.36}px ${fs * 0.85}px`,
                        borderRadius: `${fs * 0.45}px ${fs * 0.45}px 0 0`,
                        background: active ? activeTabBg : 'transparent',
                        border: active ? `1px solid ${border}` : '1px solid transparent',
                        borderBottom: 'none',
                        color: active ? fg : muted,
                        fontSize: fs * 0.72,
                        fontWeight: active ? 600 : 500,
                        whiteSpace: 'nowrap',
                        maxWidth: fs * 10,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        boxShadow: active ? `0 -1px 0 ${border} inset, 0 2px 0 ${activeTabBg}` : undefined,
                      }}
                    >
                      <span
                        style={{
                          width: Math.max(8, fs * 0.34),
                          height: Math.max(8, fs * 0.34),
                          borderRadius: '50%',
                          background: active ? accent : muted,
                          opacity: active ? 1 : 0.45,
                          flex: 'none',
                        }}
                      />
                      <span>{label}</span>
                    </div>
                  );
                })}
                <div
                  style={{
                    width: fs * 1.3,
                    height: fs * 1.3,
                    marginBottom: fs * 0.12,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: muted,
                  }}
                >
                  <IconGlyph name="plus" size={fs * 0.72} color={muted} strokeWidth={2.2} />
                </div>
              </div>
            </div>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: fs * 0.65,
                padding: `${fs * 0.44}px ${fs * 0.85}px`,
                background: activeTabBg,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: fs * 0.25, opacity: 0.7 }}>
                <div style={{ transform: 'rotate(180deg)', display: 'flex' }}>
                  <IconGlyph name="chevronRight" size={fs * 0.8} color={muted} strokeWidth={2.2} />
                </div>
                <IconGlyph name="chevronRight" size={fs * 0.8} color={muted} strokeWidth={2.2} />
              </div>
              <div
                data-testid="bf-url-bar"
                style={{
                  flex: 1,
                  height: fs * 1.55,
                  borderRadius: 999,
                  background: urlBg,
                  border: `1px solid ${border}`,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: fs * 0.38,
                  padding: `0 ${fs * 0.8}px`,
                  fontSize: fs * 0.72,
                  color: muted,
                  fontWeight: 500,
                }}
              >
                <LockGlyph size={fs * 0.6} color={accent} />
                <span style={{ color: fg, opacity: 0.88 }}>{url}</span>
              </div>
              <IconGlyph name="more" size={fs * 0.85} color={muted} strokeWidth={2} />
            </div>
          </div>
        )}

        {chromeMode === 'window' && (
          <div
            data-testid="bf-window-bar"
            style={{
              height: fs * 2.25,
              padding: `0 ${fs * 0.9}px`,
              background: chromeBg,
              borderBottom: `1px solid ${border}`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              position: 'relative',
              flex: 'none',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center' }}>
              {showLights && <TrafficLights size={Math.max(12, fs * 0.52)} muted={false} />}
            </div>
            <div
              style={{
                position: 'absolute',
                left: 0,
                right: 0,
                textAlign: 'center',
                fontSize: fs * 0.82,
                fontWeight: 600,
                color: fg,
                pointerEvents: 'none',
                opacity: 0.9,
              }}
            >
              {title}
            </div>
            <IconGlyph name="expand" size={fs * 0.78} color={muted} strokeWidth={2} />
          </div>
        )}

        {chromeMode === 'minimal' && (
          <div
            data-testid="bf-minimal-bar"
            style={{
              height: fs * 1.65,
              padding: `0 ${fs * 0.8}px`,
              background: chromeBg,
              borderBottom: `1px solid ${border}`,
              display: 'flex',
              alignItems: 'center',
              gap: fs * 0.65,
              flex: 'none',
            }}
          >
            {showLights && <TrafficLights size={Math.max(10, fs * 0.44)} muted={isDark} />}
            <span style={{ fontSize: fs * 0.68, fontWeight: 500, color: muted }}>{url || title}</span>
          </div>
        )}

        <div style={{ flex: 1, minHeight: 0, display: 'flex', overflow: 'hidden' }}>
          {showSidebar && (
            <aside
              data-testid="bf-sidebar"
              style={{
                width: Math.min(w * 0.25, Math.max(210, fs * 8.4)),
                flex: 'none',
                background: sidebarBg,
                borderRight: `1px solid ${border}`,
                padding: `${fs * 0.9}px ${fs * 0.58}px`,
                display: 'flex',
                flexDirection: 'column',
                gap: fs * 0.25,
                boxSizing: 'border-box',
              }}
            >
              <div
                style={{
                  fontSize: fs * 0.58,
                  fontWeight: 700,
                  letterSpacing: '0.08em',
                  textTransform: 'uppercase',
                  color: muted,
                  padding: `0 ${fs * 0.5}px ${fs * 0.35}px`,
                }}
              >
                Workspace
              </div>
              {sidebarItems.slice(0, 10).map((item, idx) => {
                const active = idx === activeSidebarIdx;
                const isChannel = item.startsWith('#');
                const label = isChannel ? item.slice(1) : item;
                return (
                  <div
                    key={`${item}-${idx}`}
                    data-testid={active ? 'bf-sidebar-active' : undefined}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: fs * 0.45,
                      padding: `${fs * 0.36}px ${fs * 0.55}px`,
                      borderRadius: fs * 0.42,
                      background: active ? mix(accent, 'transparent', isDark ? 24 : 13) : 'transparent',
                      color: active ? (isDark ? '#ffffff' : accent) : muted,
                      fontSize: fs * 0.72,
                      fontWeight: active ? 600 : 500,
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    <IconGlyph
                      name={isChannel ? 'hash' : idx === 0 ? 'canvas' : 'doc'}
                      size={fs * 0.68}
                      color={active ? (isDark ? '#ffffff' : accent) : muted}
                      strokeWidth={2.1}
                    />
                    <span>{label}</span>
                  </div>
                );
              })}
            </aside>
          )}

          <div style={{ flex: 1, minWidth: 0, position: 'relative', overflow: 'hidden' }}>
            {contentImageUrl ? (
              <Img
                src={contentImageUrl}
                style={{
                  position: 'absolute',
                  inset: 0,
                  width: '100%',
                  height: '100%',
                  objectFit: 'cover',
                  display: 'block',
                }}
              />
            ) : (
              <DefaultWorkspaceArt
                title={title}
                accent={accent}
                isDark={isDark}
                fs={fs}
                border={border}
                muted={muted}
                fg={fg}
              />
            )}

            {caption && (
              <div
                data-testid="bf-caption"
                style={{
                  position: 'absolute',
                  left: '50%',
                  bottom: fs * 0.85,
                  transform: 'translateX(-50%)',
                  padding: `${fs * 0.34}px ${fs * 0.9}px`,
                  borderRadius: 999,
                  background: isDark ? 'rgba(15,23,42,0.82)' : 'rgba(255,255,255,0.92)',
                  border: `1px solid ${border}`,
                  backdropFilter: 'blur(12px)',
                  boxShadow: '0 8px 24px rgba(15,23,42,0.16)',
                  fontSize: fs * 0.68,
                  fontWeight: 600,
                  color: fg,
                  whiteSpace: 'nowrap',
                }}
              >
                {caption}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
