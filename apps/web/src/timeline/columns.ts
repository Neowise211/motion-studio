import { type Channel, type Clip, channelValueAt, FPS } from '@motion-studio/core';
import type { AudioPeaks } from '../api/client';

/** Canvas backing width limit; CSS stretches it to the clip width at extreme zoom. */
export const MAX_COLUMNS = 4096;

type Slice = Pick<Clip, 'in' | 'length' | 'values' | 'keys'>;

/**
 * Per-column amplitude (0..1) for the clip's source window `[in, in + length)`, scaled by the volume channel
 * (including fade keys) at each column's source frame. Pure: depends only on the peaks and the clip's own fields.
 */
export function waveformColumns(
  { values: peaks, perSecond }: AudioPeaks,
  clip: Slice,
  columns: number,
): Float32Array {
  const out = new Float32Array(columns);
  const perFrame = perSecond / FPS;
  const framesPerColumn = clip.length / columns;
  const hasVolume = clip.keys.volume?.length || clip.values.volume !== undefined;
  for (let x = 0; x < columns; x++) {
    const from = clip.in + x * framesPerColumn;
    const first = Math.floor(from * perFrame);
    const last = Math.max(first + 1, Math.ceil((from + framesPerColumn) * perFrame));
    let max = 0;
    for (let i = first; i < last && i < peaks.length; i++) max = Math.max(max, peaks[i] as number);
    const gain = hasVolume
      ? Math.max(0, channelValueAt(clip, 'volume' satisfies Channel, from + framesPerColumn / 2))
      : 1;
    out[x] = Math.min(1, (max / 255) * gain);
  }
  return out;
}
