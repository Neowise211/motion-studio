import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { FPS, MAX_FRAMES } from '@motion-studio/core';
import { invalid } from '../http/errors';

const ticks = 100;
const maxSeconds = MAX_FRAMES / FPS;
const key = 'lavfi.aspectralstats.1.flux=';

// Keep the FFT in ffmpeg. A 128-sample Hann window with a 64-sample hop
// on mono 6400 Hz PCM produces one spectral flux measurement per 10 ms.
function decode(path: string): Promise<number[]> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      'ffmpeg',
      [
        '-nostdin',
        '-v',
        'error',
        '-protocol_whitelist',
        'file',
        '-format_whitelist',
        'mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,avi,mp3,wav,flac,ogg,aac,aiff,mpeg,mpegts,asf,flv',
        '-threads',
        '1',
        '-i',
        path,
        '-map',
        '0:a:0',
        '-t',
        String(maxSeconds),
        '-af',
        'aformat=sample_rates=6400:channel_layouts=mono,aspectralstats=win_size=128:overlap=0.5,ametadata=print:key=lavfi.aspectralstats.1.flux:file=-',
        '-f',
        'null',
        '-',
      ],
      { windowsHide: true, timeout: 60000, killSignal: 'SIGKILL', stdio: ['ignore', 'pipe', 'ignore'] },
    );
    const flux: number[] = [];
    createInterface({ input: child.stdout }).on('line', (line) => {
      if (!line.startsWith(key)) return;
      const value = Number(line.slice(key.length));
      if (flux.length >= maxSeconds * ticks + 2 || !Number.isFinite(value)) child.kill('SIGKILL');
      else flux.push(value);
    });
    child.once('error', () => reject(invalid('Install ffmpeg on PATH to analyze beats.', 422)));
    child.once('close', (code) => {
      if (code !== 0 || !flux.length) reject(invalid('ffmpeg could not analyze this audio.', 422));
      else resolve(flux);
    });
  });
}

export function analyzeFlux(flux: number[], duration: number) {
  const peaks: number[] = [];
  // Compare against the preceding 150 ms. Suppress the second peak at
  // the end of a short transient (flux measures falls as well as rises).
  let sum = 0;
  const floor = flux.reduce((a, b) => Math.max(a, b), 0) * 0.025;
  for (const [i, value] of flux.entries()) {
    if (
      value > Math.max(floor, sum / 5) &&
      value > (flux[i - 1] ?? 0) &&
      value >= (flux[i + 1] ?? 0) &&
      i - (peaks.at(-1) ?? -8) >= 8 &&
      i < duration * ticks
    )
      peaks.push(i);
    sum += value - (flux[i - 15] ?? 0);
  }
  const onsets = peaks.map((i) => i / ticks);
  const empty = { bpm: 0, beats: [] as number[], onsets };
  // Vote for recurring onset intervals between 60 and 200 BPM. Favor
  // adjacent hits over subdivisions and smooth over hop quantization.
  const votes = new Float64Array(103);
  for (const [i, p] of peaks.entries()) {
    for (let j = i + 1; j < peaks.length; j++) {
      const lag = Number(peaks[j]) - p;
      if (lag > 102) break;
      votes[lag] = Number(votes[lag]) + 1 / (j - i);
    }
  }
  let best = 0,
    period = 0;
  for (let lag = 30; lag <= 100; lag++) {
    let weight = 0,
      total = 0;
    for (let k = lag - 2; k <= lag + 2; k++) {
      const vote = Number(votes[k]);
      weight += vote;
      total += vote * k;
    }
    if (weight > best) {
      best = weight;
      period = total / weight;
    }
  }
  if (best < 2) return empty;
  // Fold onset times onto the period to locate the most common beat phase.
  const bins = new Float64Array(Math.round(period));
  for (const peak of peaks) {
    const bin = Math.round((peak / period) * bins.length) % bins.length;
    bins[bin] = Number(bins[bin]) + 1;
  }
  const phase = (bins.indexOf(Math.max(...bins)) * period) / bins.length;
  const beats: number[] = [];
  for (let n = 0; ; n++) {
    const t = Math.round((phase + n * period) * 10) / 1000;
    if (t >= duration) break;
    beats.push(t);
  }
  return { bpm: Math.round((6000 / period) * 100) / 100, beats, onsets };
}

const pending = new Map<string, Promise<ReturnType<typeof analyzeFlux>>>();
export function analyzeBeats(path: string, frames: number) {
  const existing = pending.get(path);
  if (existing) return existing;
  if (pending.size >= 2) throw invalid('Beat analysis is busy. Try again shortly.', 429);
  const job = decode(path)
    .then((flux) => analyzeFlux(flux, frames / FPS))
    .finally(() => pending.delete(path));
  pending.set(path, job);
  return job;
}
