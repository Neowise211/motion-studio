import type { CSSProperties } from 'react';
import { Img } from 'remotion';
import type { MotionComponentProps } from '../index';
import { useBundledFont } from './fonts';
import { IconGlyph } from './Icon';
import { Bars, clamp01, easeOutBack, speechBars } from './people';
import { panelEnter } from './UiPanel';

const mix = (a: string, b: string, pct: number) =>
  pct <= 0 ? b : pct >= 100 ? a : `color-mix(in srgb, ${a} ${pct.toFixed(1)}%, ${b})`;

const n = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const s = (v: unknown, fallback: string) => (typeof v === 'string' ? v : fallback);

type Participant = {
  index: number; // 1-based original row index
  name: string;
  color: string;
  speaking: boolean;
  muted: boolean;
  imageId: string;
};

function parseBool(raw: string | undefined): boolean {
  if (!raw) return false;
  const v = raw.trim().toLowerCase();
  return v === 'true' || v === '1' || v === 'yes' || v === 'on';
}

function parseHex(raw: string | undefined, fallback: string): string {
  const v = (raw ?? '').trim();
  return /^#[0-9a-fA-F]{6}$/.test(v) ? v : fallback;
}

const DEFAULT_COLORS = ['#3b82f6', '#10b981', '#8b5cf6', '#f59e0b', '#ec4899', '#06b6d4'];

function parseParticipants(raw: string): Participant[] {
  return raw
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 6)
    .map((line, i) => {
      const parts = line.split('|').map((p) => p.trim());
      return {
        index: i + 1,
        name: parts[0] || `Guest ${i + 1}`,
        color: parseHex(parts[1], DEFAULT_COLORS[i % DEFAULT_COLORS.length] as string),
        speaking: parseBool(parts[2]),
        muted: parseBool(parts[3]),
        // Stored only to look up in `assetUrls`; never rendered as visible text.
        imageId: parts[4] ?? '',
      };
    });
}

function initialsFromName(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  if (words.length === 1) return (words[0] ?? '?').slice(0, 2).toUpperCase();
  return `${(words[0] ?? '')[0] ?? ''}${(words[1] ?? '')[0] ?? ''}`.toUpperCase();
}

function pressScale(frame: number, triggerAt: number): number {
  if (triggerAt < 0 || frame < triggerAt) return 1;
  const dt = frame - triggerAt;
  if (dt >= 14) return 1;
  if (dt < 5) return 1 - (dt / 5) * 0.08;
  return 0.92 + easeOutBack((dt - 5) / 9, 1.8) * 0.08;
}

function toggleLabel(label: string, active: boolean): string {
  if (active && /\boff$/i.test(label.trim())) {
    return label.trim().replace(/\boff$/i, 'On');
  }
  if (!active && /\bon$/i.test(label.trim())) {
    return label.trim().replace(/\bon$/i, 'Off');
  }
  return label;
}

function ParticipantTile({
  p,
  isSpeaker,
  frame,
  accent,
  isDark,
  fs,
  assetUrls,
  compact,
  leaveAt,
  leaveActive,
}: {
  p: Participant;
  isSpeaker: boolean;
  frame: number;
  accent: string;
  isDark: boolean;
  fs: number;
  assetUrls: Record<string, string>;
  compact: boolean;
  leaveAt: number;
  leaveActive: boolean;
}) {
  const imageUrl = p.imageId && Object.hasOwn(assetUrls, p.imageId) ? assetUrls[p.imageId] : undefined;

  const leaveProgress = leaveActive && leaveAt >= 0 ? clamp01((frame - leaveAt) / 14) : 0;
  const pulse = isSpeaker ? 0.5 + 0.5 * Math.sin(frame * 0.16) : 0;
  const wave = speechBars(5, frame, 0, 0, p.index * 17 + 3, 1.25, 1);

  const avatarSize = compact ? Math.max(54, fs * 2.15) : Math.max(76, fs * 3.1);
  const tileBg = isDark
    ? `radial-gradient(circle at 50% 35%, ${mix(p.color, '#1e293b', 28)}, #111827 80%)`
    : `radial-gradient(circle at 50% 35%, ${mix(p.color, '#ffffff', 22)}, #f1f5f9 82%)`;

  return (
    <div
      data-testid="vc-tile"
      data-speaker={isSpeaker ? 'true' : 'false'}
      data-leaving={leaveProgress > 0 ? 'true' : 'false'}
      style={{
        position: 'relative',
        borderRadius: Math.max(14, fs * 0.68),
        overflow: 'hidden',
        background: tileBg,
        border: `${isSpeaker ? 2.5 : 1}px solid ${
          isSpeaker ? accent : isDark ? 'rgba(255,255,255,0.10)' : 'rgba(15,23,42,0.10)'
        }`,
        boxShadow: isSpeaker
          ? `0 0 0 ${(2 + pulse * 4).toFixed(1)}px ${mix(accent, 'transparent', 24 + pulse * 14)}, 0 18px 36px rgba(0,0,0,0.28)`
          : isDark
            ? 'inset 0 1px 0 rgba(255,255,255,0.08)'
            : '0 8px 20px rgba(15,23,42,0.07)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        minWidth: 0,
        minHeight: 0,
        opacity: 1 - leaveProgress,
        transform:
          leaveProgress > 0
            ? `scale(${(1 - leaveProgress * 0.18).toFixed(3)}) translateY(${(leaveProgress * 18).toFixed(1)}px)`
            : undefined,
      }}
    >
      <div
        style={{
          width: avatarSize,
          height: avatarSize,
          borderRadius: '50%',
          overflow: 'hidden',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: `linear-gradient(135deg, ${p.color}, ${mix(p.color, '#0f172a', 35)})`,
          color: '#ffffff',
          fontWeight: 700,
          fontSize: avatarSize * 0.36,
          boxShadow: isSpeaker
            ? `0 0 0 4px ${mix(accent, 'transparent', 45)}, 0 12px 26px rgba(0,0,0,0.32)`
            : '0 10px 22px rgba(0,0,0,0.24)',
          flex: 'none',
        }}
      >
        {imageUrl ? (
          <Img
            src={imageUrl}
            style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
          />
        ) : (
          initialsFromName(p.name)
        )}
      </div>

      {p.muted && (
        <div
          data-testid="vc-muted-badge"
          style={{
            position: 'absolute',
            top: fs * 0.45,
            right: fs * 0.45,
            width: Math.max(30, fs * 1.2),
            height: Math.max(30, fs * 1.2),
            borderRadius: '50%',
            background: 'rgba(220,38,38,0.92)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            boxShadow: '0 4px 12px rgba(0,0,0,0.3)',
          }}
        >
          <IconGlyph name="micOff" size={Math.max(15, fs * 0.62)} color="#ffffff" strokeWidth={2.2} />
        </div>
      )}

      <div
        style={{
          position: 'absolute',
          left: fs * 0.48,
          bottom: fs * 0.45,
          right: fs * 0.48,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: fs * 0.3,
        }}
      >
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: fs * 0.28,
            padding: `${fs * 0.18}px ${fs * 0.5}px`,
            borderRadius: 999,
            background: isDark ? 'rgba(15,23,42,0.72)' : 'rgba(255,255,255,0.88)',
            border: `1px solid ${isDark ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.10)'}`,
            backdropFilter: 'blur(8px)',
            color: isDark ? '#f8fafc' : '#0f172a',
            fontSize: compact ? fs * 0.62 : fs * 0.7,
            fontWeight: 600,
            maxWidth: '75%',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {isSpeaker && (
            <span
              style={{
                width: Math.max(7, fs * 0.26),
                height: Math.max(7, fs * 0.26),
                borderRadius: '50%',
                background: accent,
                flex: 'none',
              }}
            />
          )}
          <span>{p.name}</span>
        </div>

        {isSpeaker && (
          <div
            data-testid="vc-waveform"
            style={{
              padding: `${fs * 0.16}px ${fs * 0.38}px`,
              borderRadius: 999,
              background: isDark ? 'rgba(15,23,42,0.76)' : 'rgba(255,255,255,0.9)',
              border: `1px solid ${mix(accent, 'transparent', 45)}`,
              display: 'flex',
              alignItems: 'center',
            }}
          >
            <Bars
              heights={wave.heights}
              barWidth={Math.max(3, fs * 0.12)}
              gap={Math.max(3, fs * 0.11)}
              height={Math.max(16, fs * 0.7)}
              colorFrom={accent}
              colorTo={mix(accent, '#93c5fd', 55)}
              rest={Math.max(3, fs * 0.14)}
            />
          </div>
        )}
      </div>
    </div>
  );
}

function SharedStage({
  shareTitle,
  shareColor,
  shareImageUrl,
  accent,
  fs,
  isDark,
}: {
  shareTitle: string;
  shareColor: string;
  shareImageUrl?: string;
  accent: string;
  fs: number;
  isDark: boolean;
}) {
  return (
    <div
      data-testid="vc-share-stage"
      style={{
        flex: 1,
        minWidth: 0,
        minHeight: 0,
        borderRadius: Math.max(16, fs * 0.72),
        overflow: 'hidden',
        border: `1px solid ${isDark ? 'rgba(255,255,255,0.14)' : 'rgba(15,23,42,0.12)'}`,
        display: 'flex',
        flexDirection: 'column',
        background: shareColor,
        boxShadow: '0 22px 48px rgba(0,0,0,0.28)',
      }}
    >
      <div
        style={{
          height: fs * 1.65,
          padding: `0 ${fs * 0.7}px`,
          background: isDark ? 'rgba(15,23,42,0.88)' : 'rgba(255,255,255,0.92)',
          borderBottom: `1px solid ${isDark ? 'rgba(255,255,255,0.1)' : 'rgba(15,23,42,0.08)'}`,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flex: 'none',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: fs * 0.4 }}>
          <IconGlyph name="screen" size={fs * 0.72} color={accent} strokeWidth={2.2} />
          <span style={{ fontSize: fs * 0.68, fontWeight: 600, color: isDark ? '#f1f5f9' : '#0f172a' }}>
            {shareTitle}
          </span>
        </div>
        <span
          style={{
            padding: `${fs * 0.1}px ${fs * 0.44}px`,
            borderRadius: 999,
            background: mix(accent, 'transparent', 18),
            color: accent,
            fontSize: fs * 0.56,
            fontWeight: 700,
          }}
        >
          Presenting
        </span>
      </div>

      <div style={{ flex: 1, minHeight: 0, position: 'relative', overflow: 'hidden' }}>
        {shareImageUrl ? (
          <Img
            src={shareImageUrl}
            style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
          />
        ) : (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              padding: fs * 1.1,
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: fs * 0.85,
              boxSizing: 'border-box',
              background: `linear-gradient(145deg, ${shareColor}, ${mix(shareColor, '#ffffff', 55)})`,
            }}
          >
            {[0, 1].map((card) => (
              <div
                key={card}
                style={{
                  borderRadius: fs * 0.65,
                  background: '#ffffff',
                  border: `1.5px solid ${card === 0 ? accent : 'rgba(15,23,42,0.1)'}`,
                  padding: fs * 0.85,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: fs * 0.5,
                  boxShadow:
                    card === 0
                      ? `0 16px 36px ${mix(accent, 'transparent', 22)}`
                      : '0 10px 24px rgba(15,23,42,0.08)',
                }}
              >
                <div
                  style={{
                    flex: 1,
                    borderRadius: fs * 0.45,
                    background:
                      card === 0
                        ? `linear-gradient(135deg, ${accent}, ${mix(accent, '#1e3a8a', 55)})`
                        : 'linear-gradient(135deg, #cbd5e1, #94a3b8)',
                  }}
                />
                <div style={{ width: '72%', height: fs * 0.34, borderRadius: 99, background: '#e2e8f0' }} />
                <div style={{ width: '48%', height: fs * 0.28, borderRadius: 99, background: '#f1f5f9' }} />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function VideoCall({
  frame,
  width: stageWidth,
  height: stageHeight,
  props,
  assetUrls,
}: MotionComponentProps) {
  const stack = useBundledFont('Inter', 400);
  useBundledFont('Inter', 600);
  useBundledFont('Inter', 700);

  const theme = s(props.theme, 'dark');
  const isDark = theme === 'dark' || theme === 'gradient';
  const accent = s(props.accentColor, '#3b82f6');
  const w = n(props.width, 1400);
  const h = n(props.height, 840);
  const fs = n(props.fontSize, 28);
  const scale = Math.min(4, Math.max(0.25, n(props.scale, 1)));
  const enter = panelEnter(
    frame,
    s(props.enter, 'rise'),
    n(props.enterStart, 0),
    n(props.enterFrames, 18),
    90,
  );

  const layout = s(props.layout, 'grid');
  const participants = parseParticipants(s(props.participants, ''));
  const activeIdx = Math.max(
    1,
    Math.min(Math.max(1, participants.length), Math.round(n(props.activeSpeaker, 1))),
  );
  const leaveIdx = Math.round(n(props.participantLeaveIndex, 0));
  const leaveAt = n(props.participantLeaveAt, -1);

  const statusToggleAt = n(props.statusToggleAt, -1);
  const initialActive = Boolean(props.statusActive);
  const isStatusActive = statusToggleAt >= 0 && frame >= statusToggleAt ? !initialActive : initialActive;
  const resolvedStatusLabel = toggleLabel(s(props.statusLabel, 'Notes: Off'), isStatusActive);
  const statusScale = pressScale(frame, statusToggleAt);

  const leaveHighlightAt = n(props.leaveHighlightAt, -1);
  const isLeaveHighlighted = leaveHighlightAt >= 0 && frame >= leaveHighlightAt;
  const leaveScale = pressScale(frame, leaveHighlightAt);

  const shareImageId = s(props.shareImage, '');
  const safeAssets = assetUrls ?? {};
  const shareImageUrl =
    shareImageId && Object.hasOwn(safeAssets, shareImageId) ? safeAssets[shareImageId] : undefined;

  const activeCount = participants.filter((p) => {
    if (leaveIdx > 0 && p.index === leaveIdx && leaveAt >= 0 && frame >= leaveAt + 14) return false;
    return true;
  }).length;

  const outerBg =
    theme === 'gradient'
      ? `linear-gradient(145deg, #0f172a 0%, #1e1b4b 55%, ${mix(accent, '#0f172a', 26)} 100%)`
      : theme === 'light'
        ? '#f1f5f9'
        : '#0b1019';
  const fg = isDark ? '#f8fafc' : '#0f172a';
  const muted = isDark ? '#94a3b8' : '#64748b';
  const border = isDark ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.10)';
  const dockBg = isDark ? 'rgba(17,24,39,0.88)' : 'rgba(255,255,255,0.92)';

  const gridCols = participants.length <= 1 ? 1 : participants.length <= 4 ? 2 : 3;

  const liveDotPulse = 0.55 + 0.45 * Math.sin(frame * 0.22);

  const renderTile = (p: Participant, compact = false) => (
    <ParticipantTile
      key={`p-${p.index}-${p.name}`}
      p={p}
      isSpeaker={p.index === activeIdx}
      frame={frame}
      accent={accent}
      isDark={isDark}
      fs={fs}
      assetUrls={safeAssets}
      compact={compact}
      leaveAt={leaveAt}
      leaveActive={leaveIdx === p.index}
    />
  );

  const speakerParticipant = participants.find((p) => p.index === activeIdx) ?? participants[0];
  const otherParticipants = participants.filter((p) => p !== speakerParticipant);

  const outerStyle: CSSProperties = {
    width: w,
    height: h,
    boxSizing: 'border-box',
    borderRadius: Math.max(22, fs * 0.95),
    overflow: 'hidden',
    display: 'flex',
    flexDirection: 'column',
    background: outerBg,
    color: fg,
    fontFamily: stack,
    fontSize: fs,
    border: `1px solid ${border}`,
    boxShadow: isDark
      ? '0 44px 115px rgba(0,0,0,0.62), 0 16px 38px rgba(0,0,0,0.40), inset 0 1px 0 rgba(255,255,255,0.14)'
      : '0 38px 100px rgba(15,23,42,0.22), 0 12px 30px rgba(15,23,42,0.11), inset 0 1px 0 rgba(255,255,255,0.9)',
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
      <div data-testid="video-call" data-layout={layout} data-theme={theme} style={outerStyle}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: `${fs * 0.62}px ${fs * 1.0}px`,
            flex: 'none',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: fs * 0.5 }}>
            <span
              style={{
                width: Math.max(10, fs * 0.36),
                height: Math.max(10, fs * 0.36),
                borderRadius: '50%',
                background: '#22c55e',
                boxShadow: `0 0 0 ${Math.round(liveDotPulse * 5)}px rgba(34,197,94,0.22)`,
                display: 'block',
              }}
            />
            <span style={{ fontWeight: 700, fontSize: fs * 0.94 }}>{s(props.title, 'Live call')}</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: fs * 0.45 }}>
            <span
              style={{
                padding: `${fs * 0.16}px ${fs * 0.52}px`,
                borderRadius: 999,
                background: isDark ? 'rgba(255,255,255,0.08)' : '#ffffff',
                border: `1px solid ${border}`,
                fontSize: fs * 0.64,
                fontWeight: 600,
                color: muted,
                display: 'inline-flex',
                alignItems: 'center',
                gap: fs * 0.28,
              }}
            >
              <IconGlyph name="users" size={fs * 0.64} color={muted} strokeWidth={2} />
              {activeCount}
            </span>
            <span
              style={{
                padding: `${fs * 0.16}px ${fs * 0.5}px`,
                borderRadius: 999,
                background: mix(accent, 'transparent', isDark ? 28 : 14),
                color: isDark ? '#93c5fd' : accent,
                fontSize: fs * 0.6,
                fontWeight: 700,
                letterSpacing: '0.04em',
              }}
            >
              HD
            </span>
          </div>
        </div>

        <div
          style={{
            flex: 1,
            minHeight: 0,
            padding: `0 ${fs * 0.95}px ${fs * 0.72}px`,
            display: 'flex',
            gap: fs * 0.62,
          }}
        >
          {layout === 'screenShare' ? (
            <>
              <SharedStage
                shareTitle={s(props.shareTitle, 'Cover layout review')}
                shareColor={s(props.shareColor, '#dbeafe')}
                shareImageUrl={shareImageUrl}
                accent={accent}
                fs={fs}
                isDark={isDark}
              />
              <div
                style={{
                  width: Math.max(220, w * 0.24),
                  flex: 'none',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: fs * 0.52,
                  minHeight: 0,
                }}
              >
                {participants.map((p) => (
                  <div key={`sb-${p.index}`} style={{ flex: 1, minHeight: 0, display: 'flex' }}>
                    <div style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
                      {renderTile(p, true)}
                    </div>
                  </div>
                ))}
              </div>
            </>
          ) : layout === 'spotlight' && speakerParticipant ? (
            <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: fs * 0.55 }}>
              <div style={{ flex: 1, minHeight: 0, display: 'grid' }}>{renderTile(speakerParticipant)}</div>
              {otherParticipants.length > 0 && (
                <div
                  style={{
                    height: Math.max(150, h * 0.23),
                    flex: 'none',
                    display: 'grid',
                    gridTemplateColumns: `repeat(${otherParticipants.length}, 1fr)`,
                    gap: fs * 0.52,
                  }}
                >
                  {otherParticipants.map((p) => renderTile(p, true))}
                </div>
              )}
            </div>
          ) : (
            <div
              style={{
                flex: 1,
                minWidth: 0,
                display: 'grid',
                gridTemplateColumns: `repeat(${gridCols}, 1fr)`,
                gridAutoRows: '1fr',
                gap: fs * 0.62,
              }}
            >
              {participants.map((p) => renderTile(p, participants.length > 4))}
            </div>
          )}
        </div>

        {props.showToolbar !== false && (
          <div
            style={{
              padding: `${fs * 0.15}px ${fs * 0.95}px ${fs * 0.8}px`,
              display: 'flex',
              justifyContent: 'center',
              flex: 'none',
            }}
          >
            <div
              data-testid="vc-toolbar"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: fs * 0.42,
                padding: `${fs * 0.38}px ${fs * 0.55}px`,
                borderRadius: 999,
                background: dockBg,
                border: `1px solid ${border}`,
                backdropFilter: 'blur(16px)',
                boxShadow: '0 14px 36px rgba(0,0,0,0.28)',
              }}
            >
              {['mic', 'video', 'screen', 'smile', 'hand'].map((iconName) => (
                <span
                  key={iconName}
                  style={{
                    width: fs * 1.7,
                    height: fs * 1.7,
                    borderRadius: '50%',
                    background: isDark ? 'rgba(255,255,255,0.08)' : '#f1f5f9',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <IconGlyph name={iconName} size={fs * 0.86} color={fg} strokeWidth={2} />
                </span>
              ))}

              <span style={{ width: 1, height: fs * 1.1, background: border, margin: `0 ${fs * 0.15}px` }} />

              <span
                data-testid="vc-status-pill"
                data-active={isStatusActive ? 'true' : 'false'}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: fs * 0.34,
                  padding: `${fs * 0.36}px ${fs * 0.78}px`,
                  borderRadius: 999,
                  background: isStatusActive
                    ? mix('#ef4444', isDark ? '#1e293b' : '#ffffff', isDark ? 28 : 14)
                    : isDark
                      ? 'rgba(255,255,255,0.08)'
                      : '#f1f5f9',
                  border: `1.5px solid ${isStatusActive ? '#ef4444' : border}`,
                  color: isStatusActive ? (isDark ? '#fecaca' : '#b91c1c') : fg,
                  fontSize: fs * 0.72,
                  fontWeight: 600,
                  whiteSpace: 'nowrap',
                  transform: `scale(${statusScale.toFixed(3)})`,
                }}
              >
                {isStatusActive && (
                  <span
                    data-testid="vc-recording-dot"
                    style={{
                      width: Math.max(9, fs * 0.34),
                      height: Math.max(9, fs * 0.34),
                      borderRadius: '50%',
                      background: '#ef4444',
                      opacity: liveDotPulse,
                      boxShadow: '0 0 8px rgba(239,68,68,0.65)',
                      display: 'block',
                    }}
                  />
                )}
                <span>{resolvedStatusLabel}</span>
              </span>

              {props.showLeave !== false && (
                <span
                  data-testid="vc-leave-btn"
                  data-highlighted={isLeaveHighlighted ? 'true' : 'false'}
                  style={{
                    padding: `${fs * 0.38}px ${fs * 0.92}px`,
                    borderRadius: 999,
                    background: isLeaveHighlighted ? '#ef4444' : '#dc2626',
                    color: '#ffffff',
                    fontSize: fs * 0.74,
                    fontWeight: 700,
                    whiteSpace: 'nowrap',
                    boxShadow: isLeaveHighlighted
                      ? '0 0 0 5px rgba(239,68,68,0.34), 0 10px 24px rgba(220,38,38,0.45)'
                      : '0 4px 12px rgba(220,38,38,0.28)',
                    transform: `scale(${leaveScale.toFixed(3)})`,
                  }}
                >
                  Leave
                </span>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
