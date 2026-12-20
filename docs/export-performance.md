# Export performance

Export uses Remotion with these settings. Frames are never skipped and quality never drops, so output matches the Player frame for frame.

- **Worker count.** Default is half the CPU cores, between 1 and 6. Override with `MOTION_RENDER_CONCURRENCY` (a positive whole number). Values above 16 are capped at 16. Empty, fractional, zero, negative and nonnumeric inputs use the default.
- **Reuse.** The server keeps one bundle (keyed by a hash of the source) and one headless Chrome for all stills and exports. Chrome is restarted after a failed render.
- **Assets.** Render asset URLs are one-off capabilities, so they are served with `Cache-Control: private, max-age=3600` and Chrome reads each image once per job instead of once per frame.
- **Sandbox samples.** `createCachedSceneRunner` already caches the scene tree per (compiled definition, input) inside each render page.
- **ETA.** Export status events carry `etaSeconds` once 2% of the work is done and 1 second has passed. It is the linear estimate `elapsed / progress * (1 - progress)`, measured from the start of rendering.

## Benchmark

`MOTION_RENDER_TESTS=1 pnpm --filter @motion-studio/server bench:export` builds a 45 s 1920x1080 project (25 clips: 9 images, 8 generated scenes, 5 templates, 3 music tones, all made in the script), exports it twice and prints seconds and ms per frame. It is opt-in and never runs in CI.

| Setup (10-core laptop) | Cold export | Warm export | ms/frame (warm) |
| --- | --- | --- | --- |
| Concurrency 2 (previous fixed value) | 143.3 s | 57.8 s | 42.6 |
| Default (5 workers) | 48.8 s | 42.6 s | 31.4 |
