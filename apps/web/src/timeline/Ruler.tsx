import { FPS, MAX_FRAMES } from '@motion-studio/core';
import { useLayoutEffect, useRef } from 'react';
import { playhead } from '../state/store';
import { clamp, frames } from './geometry';

function timecode(frame: number) {
  return [Math.floor(frame / (60 * FPS)), Math.floor(frame / FPS) % 60, frame % FPS]
    .map((n) => String(n).padStart(2, '0'))
    .join(':');
}

export function useClock(zoom: number) {
  const line = useRef<HTMLDivElement>(null);
  const clock = useRef<HTMLOutputElement>(null);
  useLayoutEffect(() => {
    let raf = 0;
    function draw() {
      raf = 0;
      if (line.current) line.current.style.transform = `translateX(${playhead.frame * zoom}px)`;
      if (clock.current) clock.current.textContent = timecode(playhead.frame);
    }
    draw();
    const unsubscribe = playhead.subscribe(() => {
      if (!raf) raf = requestAnimationFrame(draw);
    });
    return () => {
      unsubscribe();
      cancelAnimationFrame(raf);
    };
  }, [zoom]);
  return { line, clock };
}

export function Ruler({ zoom, width, left }: { zoom: number; width: number; left: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const scale = window.devicePixelRatio || 1;
    el.width = Math.ceil(width * scale);
    el.height = 36 * scale;
    const ctx = el.getContext('2d');
    if (!ctx) return;
    ctx.scale(scale, scale);
    ctx.font = '10px ui-monospace, monospace';
    const step = [5, 10, 15, 30, 60, 90, 150, 300, 600].find((s) => s * zoom >= 94) ?? 900;
    const minor = step / 5;
    for (
      let f = Math.floor(left / zoom / step) * step;
      f * zoom < left + width && f <= MAX_FRAMES;
      f += minor
    ) {
      const x = Math.round(f * zoom - left);
      const major = f % step === 0;
      ctx.fillStyle = major ? '#9199ab' : '#4a505c';
      ctx.fillRect(x, major ? 23 : 30, 1, major ? 13 : 6);
      if (major) {
        ctx.fillStyle = '#c1c8d6';
        ctx.fillText(timecode(f), x + 5, 15);
        ctx.fillStyle = '#8e99af';
        ctx.fillText(`${f}f`, x + 5, 29);
      }
    }
  }, [zoom, width, left]);
  return (
    <canvas
      aria-label="Seek timeline"
      ref={canvas}
      style={{ width, height: 36 }}
      onPointerDown={(event) => {
        if (event.button === 0)
          playhead.seek(
            clamp(
              frames(left + event.clientX - event.currentTarget.getBoundingClientRect().left, zoom),
              0,
              MAX_FRAMES,
            ),
          );
      }}
    />
  );
}
