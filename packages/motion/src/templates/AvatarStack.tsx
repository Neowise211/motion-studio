import type { MotionComponentProps } from '../index';
import { useBundledFont } from './fonts';
import { easeOutBack, initialsOf, Tile } from './people';

/** Layout of the stack: x offset (px from the stack's left edge) of each item and the total width. */
export function stackLayout(
  items: number,
  size: number,
  overlap: number,
): { offsets: number[]; total: number } {
  const step = size * (1 - Math.min(0.8, Math.max(0, overlap)));
  return {
    offsets: Array.from({ length: items }, (_, i) => i * step),
    total: items > 0 ? (items - 1) * step + size : 0,
  };
}

/** Pop progress state of item `index` at a frame: scale (with overshoot) and opacity. */
export function popState(frame: number, index: number, start: number, stagger: number, popFrames: number) {
  const t = (frame - start - index * stagger) / Math.max(1, popFrames);
  return { scale: Math.max(0, easeOutBack(t)), opacity: Math.min(1, Math.max(0, t * 6)) };
}

export function AvatarStack({ frame, width, height, props, assetUrls }: MotionComponentProps) {
  const size = Number(props.size);
  const stack = useBundledFont(String(props.fontFamily), 700);
  const n = Math.min(5, Math.max(2, Math.round(Number(props.avatars))));
  const badge = String(props.count).trim();
  const items = n + (badge ? 1 : 0);
  const { offsets, total } = stackLayout(items, size, Number(props.overlap));
  const radius = String(props.shape) === 'circle' ? size / 2 : size * 0.3;
  return (
    <div style={{ position: 'absolute', inset: 0, width, height, overflow: 'hidden' }}>
      <div
        data-testid="avatar-stack"
        style={{
          position: 'absolute',
          left: width / 2 + Number(props.x) - total / 2,
          top: height / 2 + Number(props.y) - size / 2,
          width: total,
          height: size,
        }}
      >
        {Array.from({ length: items }, (_, i) => {
          const isBadge = i >= n;
          const pop = popState(frame, i, Number(props.start), Number(props.stagger), Number(props.popFrames));
          const imageId = isBadge ? '' : String(props[`image${i + 1}`] ?? '');
          return (
            <Tile
              key={isBadge ? 'badge' : String(i)}
              testId={isBadge ? 'avatar-stack-badge' : `avatar-stack-item-${i + 1}`}
              size={size}
              radius={radius}
              border={Number(props.borderWidth)}
              borderColor={String(props.borderColor)}
              shadow={Number(props.shadow)}
              src={imageId ? assetUrls?.[imageId] : undefined}
              initials={isBadge ? badge : initialsOf(String(props[`initials${i + 1}`] ?? ''))}
              color={isBadge ? String(props.badgeColor) : String(props[`color${i + 1}`])}
              textColor={String(props.initialsColor)}
              fontStack={stack}
              fontSize={size * (isBadge && badge.length > 3 ? 0.24 : 0.3)}
              style={{
                position: 'absolute',
                left: offsets[i],
                top: 0,
                zIndex: i,
                opacity: pop.opacity,
                transform: `scale(${pop.scale})`,
              }}
            />
          );
        })}
      </div>
    </div>
  );
}
