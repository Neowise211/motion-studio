// Pure helpers for export tuning: worker count and remaining-time estimate.

const MAX_DEFAULT_CONCURRENCY = 6;
const MAX_CONCURRENCY = 16;

/** Safe default: half the cores (Chrome is itself multi-threaded), at least 1, at most 6. */
export function defaultConcurrency(cpuCount: number) {
  const cores = Number.isFinite(cpuCount) ? Math.floor(cpuCount) : 1;
  return Math.min(MAX_DEFAULT_CONCURRENCY, Math.max(1, Math.floor(cores / 2)));
}

/**
 * `MOTION_RENDER_CONCURRENCY` accepts positive whole numbers and caps them at 16. Other inputs
 * (empty, fractional, zero, negative, text) falls back to the default.
 */
export function parseConcurrency(raw: string | undefined, cpuCount: number) {
  const trimmed = raw?.trim();
  if (trimmed && /^\d+$/.test(trimmed)) {
    const value = Number(trimmed);
    if (value >= 1) return Math.min(value, MAX_CONCURRENCY);
  }
  return defaultConcurrency(cpuCount);
}

/**
 * Seconds left, from the share of work done so far. Undefined until there is
 * enough signal (2% of the work and 1 second) so early jitter is never shown.
 */
export function etaSeconds(elapsedMs: number, progress: number) {
  if (!(progress >= 0.02) || !(elapsedMs >= 1000)) return undefined;
  if (progress >= 1) return 0;
  return Math.max(0, Math.round(((elapsedMs / progress) * (1 - progress)) / 1000));
}
