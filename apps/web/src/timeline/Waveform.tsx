import type { MediaClip } from '@motion-studio/core';
import { useEffect, useMemo, useRef, useState } from 'react';
import { type AudioPeaks, assetPeaks } from '../api/client';
import { MAX_COLUMNS, waveformColumns } from './columns';

// Peaks are immutable per asset (keyed by content), so cache the request for the page's lifetime.
const cache = new Map<string, Promise<AudioPeaks>>();
function peaksFor(projectId: string, assetId: string) {
  const key = `${projectId}/${assetId}`;
  let found = cache.get(key);
  if (!found) {
    found = assetPeaks(projectId, assetId);
    found.catch(() => cache.delete(key));
    cache.set(key, found);
  }
  return found;
}

export function Waveform({
  projectId,
  clip,
  zoom,
}: {
  projectId: string;
  clip: Pick<MediaClip, 'assetId' | 'in' | 'length' | 'values' | 'keys'>;
  zoom: number;
}) {
  const [peaks, setPeaks] = useState<AudioPeaks>();
  const canvas = useRef<HTMLCanvasElement>(null);
  const { assetId, in: offset, length, values, keys } = clip;
  useEffect(() => {
    let live = true;
    peaksFor(projectId, assetId).then(
      (found) => live && setPeaks(found),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [projectId, assetId]);
  const columns = Math.max(1, Math.min(MAX_COLUMNS, Math.round(length * zoom)));
  const heights = useMemo(
    () => peaks && waveformColumns(peaks, { in: offset, length, values, keys }, columns),
    [peaks, offset, length, values, keys, columns],
  );
  useEffect(() => {
    const element = canvas.current;
    const context = element?.getContext('2d');
    if (!element || !context || !heights) return;
    context.clearRect(0, 0, element.width, element.height);
    context.fillStyle = '#a6f7da';
    const mid = element.height / 2;
    for (let x = 0; x < heights.length; x++) {
      const half = Math.max(0.5, (heights[x] as number) * mid);
      context.fillRect(x, mid - half, 1, half * 2);
    }
  }, [heights]);
  if (!peaks) return null;
  return <canvas ref={canvas} className="tl-wave" width={columns} height={40} />;
}
