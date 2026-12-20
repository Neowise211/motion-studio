import type { Key } from '@motion-studio/core';

/** Previous / toggle / next keyframe buttons shared by the transform channels and keyed number fields. */
export function KeyButtons({
  label,
  previous,
  next,
  current,
  inside,
  onSeek,
  onToggle,
}: {
  label: string;
  previous: Key | undefined;
  next: Key | undefined;
  /** A key exists at the playhead. */
  current: boolean;
  /** The playhead is inside the clip. */
  inside: boolean;
  onSeek: (key: Key) => void;
  onToggle: () => void;
}) {
  const toggleLabel = `${current ? 'Remove' : 'Add'} ${label} keyframe`;
  return (
    <div className="motion-keys">
      <button
        type="button"
        aria-label={`Previous ${label} keyframe`}
        title="Previous keyframe"
        disabled={!previous}
        onClick={() => previous && onSeek(previous)}
      >
        ‹
      </button>
      <button
        type="button"
        aria-label={toggleLabel}
        title={inside ? toggleLabel : 'Move the playhead inside this clip'}
        disabled={!inside}
        aria-pressed={current}
        onClick={onToggle}
      >
        {current ? '◆' : '◇'}
      </button>
      <button
        type="button"
        aria-label={`Next ${label} keyframe`}
        title="Next keyframe"
        disabled={!next}
        onClick={() => next && onSeek(next)}
      >
        ›
      </button>
    </div>
  );
}
