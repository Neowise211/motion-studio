import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { invalid } from '../http/errors';

/** Peaks per second of audio. One byte per peak (0..255 of full scale), so the sidecar is at most 100 kB. */
export const PEAKS_PER_SECOND = 100;
export const MAX_PEAKS = 100_000;
const SAMPLE_RATE = 8000;
const WINDOW = SAMPLE_RATE / PEAKS_PER_SECOND;

/** Reduces mono signed 16-bit little-endian samples to one byte per window of the largest absolute sample. */
export class PeakReducer {
  readonly peaks: number[] = [];
  private max = 0;
  private count = 0;
  private odd: number | undefined;

  push(chunk: Uint8Array) {
    let i = 0;
    if (this.odd !== undefined && chunk.length > 0) {
      this.sample(this.odd | ((chunk[0] as number) << 8));
      this.odd = undefined;
      i = 1;
    }
    for (; i + 1 < chunk.length; i += 2) this.sample((chunk[i] as number) | ((chunk[i + 1] as number) << 8));
    if (i < chunk.length) this.odd = chunk[i];
  }

  finish(): Uint8Array {
    if (this.count > 0) this.flush();
    return Uint8Array.from(this.peaks.slice(0, MAX_PEAKS));
  }

  private sample(raw: number) {
    const value = Math.abs(raw >= 0x8000 ? raw - 0x10000 : raw);
    if (value > this.max) this.max = value;
    if (++this.count === WINDOW) this.flush();
  }

  private flush() {
    if (this.peaks.length < MAX_PEAKS) this.peaks.push(Math.min(255, Math.ceil((this.max / 32768) * 255)));
    this.max = 0;
    this.count = 0;
  }
}

export function computePeaks(path: string): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    // Same demuxer restrictions as probe: never follow playlists or network URLs.
    const child = spawn(
      'ffmpeg',
      [
        '-v',
        'error',
        '-nostdin',
        '-protocol_whitelist',
        'file',
        '-format_whitelist',
        'mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,avi,mp3,wav,flac,ogg,aac,aiff,mpeg,mpegts,asf,flv',
        '-i',
        path,
        '-vn',
        '-ac',
        '1',
        '-ar',
        String(SAMPLE_RATE),
        '-t',
        String(MAX_PEAKS / PEAKS_PER_SECOND),
        '-f',
        's16le',
        'pipe:1',
      ],
      { windowsHide: true, timeout: 120000, stdio: ['ignore', 'pipe', 'ignore'] },
    );
    const reducer = new PeakReducer();
    child.stdout.on('data', (chunk: Buffer) => reducer.push(chunk));
    child.once('error', () => reject(invalid('Install ffmpeg on PATH to draw waveforms.', 422)));
    child.once('close', (code) => {
      if (code !== 0) reject(invalid('ffmpeg could not decode this audio.', 422));
      else resolve(reducer.finish());
    });
  });
}

const pending = new Map<string, Promise<Uint8Array>>();

/** Reads the sidecar `<sha256>.peaks` next to the media, computing and caching it on first use. */
export function ensurePeaks(dir: string, sha256: string): Promise<Uint8Array> {
  const key = join(dir, sha256);
  const running = pending.get(key);
  if (running) return running;
  const job = (async () => {
    const sidecar = `${key}.peaks`;
    const cached = await readFile(sidecar).catch(() => undefined);
    if (cached) return new Uint8Array(cached);
    const peaks = await computePeaks(key);
    const temp = `${key}.${randomUUID()}.tmp`;
    try {
      await writeFile(temp, peaks, { mode: 0o600 });
      await rename(temp, sidecar);
    } catch (error) {
      await rm(temp, { force: true });
      throw error;
    }
    return peaks;
  })().finally(() => pending.delete(key));
  pending.set(key, job);
  return job;
}
