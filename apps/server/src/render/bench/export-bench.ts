// Opt-in export benchmark: a synthetic 45 s 1920x1080 project with 25 clips (generated scenes, templates, images
// and music). All media is made here (PNG gradients and sine tones), nothing is read from disk or the network.
//
//   MOTION_RENDER_TESTS=1 pnpm --filter @motion-studio/server bench:export
//   MOTION_RENDER_TESTS=1 MOTION_RENDER_CONCURRENCY=4 pnpm --filter @motion-studio/server bench:export
//
// It downloads Chrome Headless Shell on first use and takes minutes, so it never runs in CI.
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { availableParallelism, tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { type AnyCommand, FPS, newId } from '@motion-studio/core';
import { createApp } from '../../app';
import { renderConcurrency } from '../engine';

if (process.env.MOTION_RENDER_TESTS !== '1') {
  console.log('Skipped. Set MOTION_RENDER_TESTS=1 to run the export benchmark.');
  process.exit(0);
}

const SECONDS = 45;
const headers = { host: '127.0.0.1' };

function crc32(buf: Buffer) {
  let crc = ~0;
  for (const byte of buf) {
    crc ^= byte;
    for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return ~crc >>> 0;
}
function chunk(type: string, data: Buffer) {
  const body = Buffer.concat([Buffer.from(type), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}
/** A 1920x1080 diagonal gradient, different per seed. */
function png(seed: number, width = 1920, height = 1080) {
  const row = width * 3 + 1;
  const raw = Buffer.alloc(row * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * row + 1 + x * 3;
      raw[i] = (x / 8 + seed * 40) & 255;
      raw[i + 1] = (y / 5 + seed * 25) & 255;
      raw[i + 2] = ((x + y) / 12 + seed * 70) & 255;
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
/** 16-bit mono sine tone as a WAV file. */
function tone(hz: number, seconds: number, rate = 44100) {
  const samples = Math.floor(seconds * rate);
  const buf = Buffer.alloc(44 + samples * 2);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + samples * 2, 4);
  buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++)
    buf.writeInt16LE(Math.round(Math.sin((2 * Math.PI * hz * i) / rate) * 8000), 44 + i * 2);
  return buf;
}

// Frame-driven only. Many small animated nodes, like a typical generated scene.
const SCENES = [0, 1, 2].map(
  (variant) => `export default function Scene({ frame, width, height }) {
  const cells = ${30 + variant * 10};
  const items = [];
  for (let i = 0; i < cells; i++) {
    const phase = (frame * ${0.05 + variant * 0.03} + i) % 6.28;
    items.push(
      <div key={i} style={{
        position: 'absolute',
        left: (i * 97) % (width - 120),
        top: 120 + ((i * 53 + Math.sin(phase) * 80) % (height - 240)),
        width: 100,
        height: 100,
        borderRadius: 20 + (i % 4) * 10,
        backgroundColor: 'hsl(' + ((i * 37 + frame * 2) % 360) + ', 80%, 55%)',
        opacity: 0.4 + 0.5 * Math.abs(Math.sin(phase)),
        transform: 'rotate(' + (frame * 3 + i * 15) + 'deg)',
      }} />,
    );
  }
  return <div style={{ position: 'absolute', width, height }}>{items}</div>;
}`,
);

async function main() {
  const dir = await mkdtemp(join(tmpdir(), 'export-bench-'));
  const app = await createApp({ dataDir: dir });
  try {
    await app.listen({ host: '127.0.0.1', port: 0 });
    const created = (
      await app.inject({
        method: 'POST',
        url: '/api/projects',
        headers,
        payload: { preset: '16:9', name: 'Bench' },
      })
    ).json().project;
    const base = `/api/projects/${created.id}`;
    const upload = async (name: string, mime: string, bytes: Buffer) =>
      (
        await app.inject({
          method: 'POST',
          url: `${base}/assets?name=${name}`,
          headers: { ...headers, 'content-type': mime },
          payload: bytes,
        })
      ).json().asset.id as string;

    const images = [] as string[];
    for (let i = 0; i < 5; i++) images.push(await upload(`image-${i}.png`, 'image/png', png(i)));
    const music = [] as string[];
    for (const [i, hz] of [220, 330, 440].entries())
      music.push(await upload(`tone-${i}.wav`, 'audio/wav', tone(hz, 15)));

    const length = SECONDS * FPS;
    const state = (await app.inject({ url: base, headers })).json().project;
    const track = (kind: string) => state.tracks.find((t: { kind: string }) => t.kind === kind).id as string;
    const [video, overlay, audio] = [track('video'), track('overlay'), track('audio')];

    const components = SCENES.map(() => newId('cmp'));
    const commands: AnyCommand[] = [];
    const second = newId('trk');
    commands.push({ op: 'track.add', id: second, kind: 'overlay', name: 'Templates' });
    for (const [i, source] of SCENES.entries())
      commands.push({
        op: 'motion.define',
        id: components[i] as string,
        name: `Scene ${i}`,
        source,
        fields: {},
      });
    // 25 clips: 9 images on the video track, 8 generated and 5 template overlays, 3 music tracks.
    // Images are 5 s each so that the video track covers the 45 s.
    let n = 0;
    const clip = (c: Record<string, unknown>) =>
      commands.push({ op: 'clip.add', clip: { id: newId('clip'), in: 0, ...c } } as AnyCommand) && n++;
    for (let i = 0; i < 9; i++)
      clip({
        kind: 'image',
        assetId: images[i % images.length],
        trackId: video,
        start: i * 150,
        length: 150,
      });
    for (let i = 0; i < 8; i++)
      clip({
        kind: 'motion',
        trackId: overlay,
        start: i * 165,
        length: 165,
        component: { type: 'generated', id: components[i % components.length] },
        props: {},
        designDurationInFrames: 165,
      });
    for (let i = 0; i < 5; i++)
      clip({
        kind: 'motion',
        trackId: second,
        start: i * 270,
        length: 120,
        component: { type: 'template', id: i % 2 ? 'typeText' : 'scribble' },
        props: i % 2 ? { text: `Benchmark caption ${i}` } : {},
        designDurationInFrames: 120,
      });
    for (const [i, assetId] of music.entries())
      clip({ kind: 'audio', assetId, trackId: audio, start: i * 450, length: 450 });
    console.log(`clips: ${n}, frames: ${length}`);

    const edited = await app.inject({
      method: 'POST',
      url: `${base}/edits`,
      headers,
      payload: {
        projectId: created.id,
        expectedRevision: (await app.inject({ url: base, headers })).json().project.revision,
        requestId: newId('req'),
        commands,
      },
    });
    if (edited.statusCode !== 200) throw new Error(`edit failed: ${edited.body}`);
    const revision = edited.json().project?.revision ?? edited.json().revision;

    const runs: Record<string, number>[] = [];
    for (let round = 0; round < Number(process.env.MOTION_BENCH_RUNS ?? 2); round++) {
      const started = Date.now();
      const { jobId } = (
        await app.inject({
          method: 'POST',
          url: `${base}/exports`,
          headers,
          payload: {
            expectedRevision: revision,
            requestId: newId('req'),
            format: 'mp4',
          },
        })
      ).json();
      let status: { phase: string; progress: number; etaSeconds?: number; outputPath?: string } = {
        phase: 'queued',
        progress: 0,
      };
      let firstRender = 0;
      let sawEta = false;
      const etas: number[] = [];
      while (!['done', 'error', 'cancelled'].includes(status.phase)) {
        await new Promise((r) => setTimeout(r, 250));
        status = (await app.inject({ url: `${base}/exports/${jobId}`, headers })).json();
        if (status.phase === 'rendering' && !firstRender) firstRender = Date.now();
        if (status.etaSeconds !== undefined) {
          sawEta = true;
          etas.push(status.etaSeconds);
        }
      }
      if (status.phase !== 'done') throw new Error(`export ended as ${status.phase}`);
      const total = (Date.now() - started) / 1000;
      const render = (Date.now() - (firstRender || started)) / 1000;
      const frames = Number(
        execFileSync('ffprobe', [
          '-v',
          'error',
          '-count_frames',
          '-select_streams',
          'v:0',
          '-show_entries',
          'stream=nb_read_frames',
          '-of',
          'csv=p=0',
          status.outputPath as string,
        ])
          .toString()
          .trim(),
      );
      runs.push({
        round,
        totalSeconds: Number(total.toFixed(1)),
        renderSeconds: Number(render.toFixed(1)),
        msPerFrame: Number(((render * 1000) / length).toFixed(1)),
        frames,
        firstEta: sawEta ? (etas[0] ?? -1) : -1,
      });
      console.log(JSON.stringify(runs.at(-1)));
    }
    console.log(
      JSON.stringify({
        cpus: availableParallelism(),
        concurrency: renderConcurrency(),
        width: 1920,
        height: 1080,
        runs,
      }),
    );
  } finally {
    await app.close();
    await rm(dir, { recursive: true, force: true });
  }
}
main().then(
  () => process.exit(0),
  (error) => {
    console.error(error);
    process.exit(1);
  },
);
