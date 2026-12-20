import type { MotionComponentProps } from '../index';
import { useBundledFont } from './fonts';

export type NotificationItem = {
  id: string;
  title: string;
  body: string;
  time: string;
  monogram: string;
  badgeColor: string;
};

const BADGE_PALETTE = ['#6366f1', '#0ea5e9', '#10b981', '#f59e0b', '#ec4899'];

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const easeOutBack = (t: number) => {
  const c = clamp01(t);
  return 1 + 2.5 * (c - 1) ** 3 + 1.5 * (c - 1) ** 2;
};

const n = (value: unknown, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;
const s = (value: unknown, fallback: string) => (typeof value === 'string' ? value : fallback);

function makeMonogram(title: string): string {
  const words = title
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 0);
  if (words.length === 0) return 'N';
  if (words.length === 1) return (words[0] as string).slice(0, 2).toUpperCase();
  return `${(words[0] as string)[0] ?? ''}${(words[1] as string)[0] ?? ''}`.toUpperCase();
}

/** Parses pipe-separated (or newline-separated) `Title :: Body :: Time` strings into 1..5 items. */
export function parseNotificationItems(raw: string, maxItems = 5): NotificationItem[] {
  const limit = Math.max(1, Math.min(5, Math.round(Number.isFinite(maxItems) ? maxItems : 5)));
  const normalized = raw.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];
  const entries = (normalized.includes('|') ? normalized.split('|') : normalized.split('\n'))
    .map((e) => e.trim())
    .filter((e) => e.length > 0)
    .slice(0, limit);

  return entries.map((entry, idx) => {
    const parts = entry.split('::').map((p) => p.trim());
    const title = parts[0] || `Notification ${idx + 1}`;
    const body = parts[1] || '';
    const time = parts[2] || '';
    return {
      id: `notif-${idx}-${title.slice(0, 12)}`,
      title,
      body,
      time,
      monogram: makeMonogram(title),
      badgeColor: BADGE_PALETTE[idx % BADGE_PALETTE.length] as string,
    };
  });
}

export function NotificationStack({
  width: frameWidth,
  height: frameHeight,
  frame,
  props,
}: MotionComponentProps) {
  const font = useBundledFont('Inter', 600);
  const isPortrait = frameHeight > frameWidth;
  const isLight = s(props.theme, 'dark') === 'light';
  const accentColor = s(props.accentColor, '#6366f1');
  const showUnreadDot = props.showUnreadDot !== false;
  const showBadge = props.showBadge !== false;
  const startFrame = Math.max(0, n(props.startFrame, 4));
  const stagger = Math.max(1, n(props.stagger, 14));
  const enterFrames = Math.max(4, n(props.enterFrames, 18));
  const maxItems = Math.max(1, Math.min(5, Math.round(n(props.maxItems, 5))));
  const gap = Math.max(6, n(props.gap, 16));
  const radius = Math.max(0, n(props.radius, 20));
  const shadow = clamp01(n(props.shadow, 0.55));

  const rawItems = s(
    props.items,
    'Build Complete :: Production bundle verified :: now | PR Approved :: Ready for final checks :: 2m ago | New Release :: v2.4.0 notes published :: 8m ago',
  );
  const items = parseNotificationItems(rawItems, maxItems);

  const rawWidth = n(props.width, 0);
  const cardWidth =
    rawWidth > 0
      ? rawWidth
      : isPortrait
        ? Math.round(frameWidth * 0.88)
        : Math.min(760, Math.round(frameWidth * 0.52));

  const cardBg = isLight ? 'rgba(255, 255, 255, 0.92)' : 'rgba(20, 24, 34, 0.88)';
  const cardBorder = isLight ? 'rgba(15, 23, 42, 0.1)' : 'rgba(255, 255, 255, 0.14)';
  const innerRim = isLight ? 'rgba(255, 255, 255, 0.8)' : 'rgba(255, 255, 255, 0.08)';
  const titleColor = isLight ? '#0f172a' : '#f8fafc';
  const bodyColor = isLight ? '#475569' : '#cbd5e1';
  const timeColor = isLight ? '#64748b' : '#94a3b8';
  const shadowColor = isLight
    ? `rgba(15, 23, 42, ${(shadow * 0.18).toFixed(3)})`
    : `rgba(0, 0, 0, ${(shadow * 0.56).toFixed(3)})`;

  const titleSize = isPortrait ? 24 : 22;
  const bodySize = isPortrait ? 19 : 18;
  const timeSize = isPortrait ? 16 : 15;
  const badgeSize = isPortrait ? 52 : 48;

  return (
    <div
      data-testid="notification-stack"
      data-theme={isLight ? 'light' : 'dark'}
      style={{
        position: 'absolute',
        left: frameWidth / 2 + n(props.x, 0),
        top: frameHeight / 2 + n(props.y, 0),
        translate: '-50% -50%',
        width: cardWidth,
        display: 'flex',
        flexDirection: 'column',
        gap,
        fontFamily: font,
      }}
    >
      {items.map((item, idx) => {
        const cardStart = startFrame + idx * stagger;
        const t = clamp01((frame - cardStart) / enterFrames);
        const eased = easeOutBack(t);
        const opacity = clamp01(t * 2.4);
        const scale = 0.9 + 0.1 * eased;
        const translateY = (1 - eased) * 28;
        const pulse = idx === 0 ? 0.85 + 0.15 * Math.sin(frame * 0.18) : 1;

        return (
          <div
            key={item.id}
            data-testid={`notification-card-${idx}`}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 18,
              padding: isPortrait ? '20px 22px' : '18px 22px',
              borderRadius: radius,
              background: cardBg,
              border: `1px solid ${cardBorder}`,
              boxShadow: `inset 0 1px 0 ${innerRim}, 0 ${10 + shadow * 18}px ${24 + shadow * 26}px ${shadowColor}`,
              opacity,
              transform: `translateY(${translateY.toFixed(2)}px) scale(${scale.toFixed(4)})`,
              position: 'relative',
            }}
          >
            {showBadge && (
              <div
                style={{
                  width: badgeSize,
                  height: badgeSize,
                  borderRadius: Math.round(badgeSize * 0.3),
                  background: `linear-gradient(135deg, ${item.badgeColor}, color-mix(in srgb, ${item.badgeColor} 65%, #0f172a))`,
                  color: '#ffffff',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: Math.round(badgeSize * 0.38),
                  fontWeight: 700,
                  letterSpacing: '0.03em',
                  flexShrink: 0,
                  boxShadow: `0 4px 12px color-mix(in srgb, ${item.badgeColor} 38%, transparent)`,
                }}
              >
                {item.monogram}
              </div>
            )}

            <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
              <div
                style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                  <span
                    style={{
                      color: titleColor,
                      fontSize: titleSize,
                      fontWeight: 700,
                      letterSpacing: '-0.01em',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {item.title}
                  </span>
                  {showUnreadDot && (
                    <span
                      data-testid={`notification-dot-${idx}`}
                      style={{
                        width: 9,
                        height: 9,
                        borderRadius: '50%',
                        background: accentColor,
                        flexShrink: 0,
                        transform: `scale(${pulse.toFixed(3)})`,
                        boxShadow: `0 0 10px color-mix(in srgb, ${accentColor} 65%, transparent)`,
                      }}
                    />
                  )}
                </div>
                {item.time && (
                  <span
                    style={{
                      color: timeColor,
                      fontSize: timeSize,
                      fontWeight: 500,
                      flexShrink: 0,
                    }}
                  >
                    {item.time}
                  </span>
                )}
              </div>
              {item.body && (
                <div
                  style={{
                    color: bodyColor,
                    fontSize: bodySize,
                    fontWeight: 400,
                    lineHeight: 1.35,
                  }}
                >
                  {item.body}
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
