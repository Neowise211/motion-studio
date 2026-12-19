import {
  ChannelSchema,
  type Clip,
  channelValueAt,
  clipContains,
  type Key,
  sourceFrameAt,
} from '@motion-studio/core';
import { useId, useSyncExternalStore } from 'react';
import { playhead, useEditor } from '../state/store';
import { NumericInput } from './FieldsForm';

const subscribe = (notify: () => void) => playhead.subscribe(notify);
const snapshot = () => playhead.frame;

export function TransformFields({ clip }: { clip: Clip }) {
  const prefix = useId();
  const frame = useSyncExternalStore(subscribe, snapshot);
  const at = sourceFrameAt(clip, frame);
  const inside = clipContains(clip, frame);
  const seek = (key: Key) => playhead.seek(clip.start + (key.at - clip.in));
  const { id } = clip;
  return (
    <>
      <h3 className="motion-transform">
        Transform <small>{inside ? `Source ${at} f` : 'Outside clip'}</small>
      </h3>
      <div className="motion-channels">
        {ChannelSchema.options.map((channel) => {
          const label = channel === 'rotate' ? 'rotation' : channel;
          const keys = clip.keys[channel] ?? [];
          const keyed = keys.length > 0;
          // Split clips retain keys beyond their visible source interval for interpolation.
          const previous = keys.findLast((k) => k.at < at && k.at >= clip.in && k.at < clip.in + clip.length);
          const next = keys.find((k) => k.at > at && k.at >= clip.in && k.at < clip.in + clip.length);
          const current = inside ? keys.find((k) => k.at === at) : undefined;
          // Keep the exact sample for key.set even when the compact input rounds it.
          const value = channelValueAt(clip, channel, at);
          const toggleLabel = `${current ? 'Remove' : 'Add'} ${label} keyframe`;
          function setKey(value: number) {
            if (!inside) return;
            void useEditor
              .getState()
              .dispatch(
                [{ op: 'key.set', id, channel, key: { at, value, ease: current?.ease ?? 'linear' } }],
                current ? 'Edit keyframe' : 'Add keyframe',
              );
          }
          function toggle() {
            if (current)
              void useEditor.getState().dispatch([{ op: 'key.remove', id, channel, at }], 'Remove keyframe');
            else setKey(value);
          }
          return (
            <div key={channel} className="motion-channel">
              <label htmlFor={prefix + channel}>{label}</label>
              <NumericInput
                key={id}
                keyframe={keyed ? at : undefined}
                id={prefix + channel}
                disabled={keyed && !inside}
                step={channel === 'opacity' || channel === 'volume' || channel === 'scale' ? 0.01 : 1}
                value={Number(value.toFixed(4))}
                onChange={(value) => {
                  if (keyed) setKey(value);
                  else
                    void useEditor
                      .getState()
                      .dispatch([{ op: 'clip.value', id, channel, value }], 'Edit transform');
                }}
              />
              {channel !== 'volume' && (
                <div className="motion-keys">
                  <button
                    type="button"
                    aria-label={`Previous ${label} keyframe`}
                    title="Previous keyframe"
                    disabled={!previous}
                    onClick={() => previous && seek(previous)}
                  >
                    ‹
                  </button>
                  <button
                    type="button"
                    aria-label={toggleLabel}
                    title={inside ? toggleLabel : 'Move the playhead inside this clip'}
                    disabled={!inside}
                    aria-pressed={!!current}
                    onClick={toggle}
                  >
                    {current ? '◆' : '◇'}
                  </button>
                  <button
                    type="button"
                    aria-label={`Next ${label} keyframe`}
                    title="Next keyframe"
                    disabled={!next}
                    onClick={() => next && seek(next)}
                  >
                    ›
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </>
  );
}
