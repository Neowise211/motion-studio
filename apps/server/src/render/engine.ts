import { createHash } from 'node:crypto';
import { readdir, readFile, rm } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Project } from '@motion-studio/core';
import { TIMELINE_COMPOSITION_ID } from '@motion-studio/motion';
import { bundle } from '@remotion/bundler';
import {
  type HeadlessBrowser,
  makeCancelSignal,
  openBrowser,
  renderMedia,
  renderStill,
  selectComposition,
} from '@remotion/renderer';
import { parseConcurrency } from './tuning';

const entryPoint = fileURLToPath(
  new URL('../../../../packages/motion/src/render-entry.tsx', import.meta.url),
);

let processDigest: Promise<string> | undefined;

export function codeDigest() {
  if (process.env.MOTION_STUDIO_DEV === '1') return hashSources();
  // Share even the first in-flight read across engines. Retry transient I/O failures.
  processDigest ??= hashSources().catch((error) => {
    processDigest = undefined;
    throw error;
  });
  return processDigest;
}

async function hashSources() {
  const hash = createHash('sha256');
  for (const pkg of ['core', 'motion', 'sandbox']) {
    const root = resolve(dirname(entryPoint), '../..', pkg);
    const files = await readdir(join(root, 'src'), { recursive: true });
    for (const file of [
      'package.json',
      ...files
        .filter((f) => /\.tsx?$/.test(f))
        .sort()
        .map((f) => join('src', f)),
    ]) {
      hash.update(pkg + file).update(await readFile(join(root, file)));
    }
  }
  return hash.digest('hex');
}

export function renderConcurrency() {
  return parseConcurrency(process.env.MOTION_RENDER_CONCURRENCY, availableParallelism());
}

// The route serializes work, so replacing an old bundle never interrupts a render.
export class RenderEngine {
  private bundle?: { digest: string; url: string };
  private stills = new Map<string, Buffer>();
  // One Chrome for every still and export, so a render never pays the launch cost again.
  private browser?: Promise<HeadlessBrowser>;
  private signal = makeCancelSignal();
  resetSignal() {
    this.signal = makeCancelSignal();
  }
  cancel() {
    this.signal.cancel();
  }
  async close() {
    if (this.bundle) await rm(this.bundle.url, { recursive: true, force: true });
    this.bundle = undefined;
    this.stills.clear();
    await this.dropBrowser();
  }
  private async withRecovery<T>(render: () => Promise<T>) {
    try {
      return await render();
    } catch (error) {
      // A crashed or cancelled render may leave Chrome in a bad state. Start clean next time.
      await this.dropBrowser();
      throw error;
    }
  }
  private async dropBrowser() {
    const pending = this.browser;
    this.browser = undefined;
    await (await pending?.catch(() => undefined))?.close({ silent: true }).catch(() => {});
  }
  private async prepare(project: Project, assetUrls: Record<string, string>, digest: string) {
    if (this.bundle?.digest !== digest) {
      await this.close();
      this.bundle = { digest, url: await bundle({ entryPoint }) };
    }
    this.browser ??= openBrowser('chrome', { chromiumOptions: {}, logLevel: 'error' });
    const inputProps = { project, assetUrls };
    const options = {
      serveUrl: this.bundle.url,
      inputProps,
      cancelSignal: this.signal.cancelSignal,
      puppeteerInstance: await this.browser,
    };
    const composition = await selectComposition({ ...options, id: TIMELINE_COMPOSITION_ID });
    return { ...options, composition };
  }
  async still(project: Project, assetUrls: Record<string, string>, frame: number, scale: number) {
    const digest = await codeDigest();
    const key = createHash('sha256')
      .update(digest)
      .update(JSON.stringify([project, frame, scale]))
      .digest('hex');
    const cached = this.stills.get(key);
    if (cached) return cached;
    return this.withRecovery(async () => {
      const options = await this.prepare(project, assetUrls, digest);
      const { buffer } = await renderStill({ ...options, frame, scale, imageFormat: 'png' });
      if (!buffer) throw new Error('Missing still');
      if (this.stills.size >= 8) this.stills.delete(this.stills.keys().next().value as string);
      this.stills.set(key, buffer);
      return buffer;
    });
  }
  async video(
    project: Project,
    assetUrls: Record<string, string>,
    outputLocation: string,
    progress: (value: number, encoding: boolean) => void,
  ) {
    return this.withRecovery(async () => {
      const options = await this.prepare(project, assetUrls, await codeDigest());
      progress(0, false);
      // Every frame is rendered at full quality, in order of the timeline. Only the worker count varies.
      await renderMedia({
        ...options,
        codec: 'h264',
        audioCodec: 'aac',
        outputLocation,
        concurrency: renderConcurrency(),
        onProgress: ({ progress: value, stitchStage }) => progress(value, stitchStage === 'muxing'),
      });
    });
  }
}
