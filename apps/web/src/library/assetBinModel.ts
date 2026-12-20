import {
  type Asset,
  type Clip,
  type Command,
  CommandSchema,
  checkOccupancy,
  clipEnd,
  MAX_FRAMES,
  newId,
  type Project,
  type TrackKind,
} from '@motion-studio/core';

export type AssetKindFilter = 'all' | Asset['kind'];

export type AssetSummary = {
  asset: Asset;
  kind: Asset['kind'];
  usageCount: number;
  usedInClipIds: string[];
  formattedDuration: string | null;
  resolutionLabel: string | null;
};

const KIND_ORDER: Record<Asset['kind'], number> = {
  image: 0,
  video: 1,
  audio: 2,
};

const SUPPORTED_EXTENSIONS = new Set([
  'png',
  'jpg',
  'jpeg',
  'webp',
  'gif',
  'mp4',
  'mov',
  'webm',
  'mp3',
  'wav',
  'm4a',
  'aac',
  'ogg',
]);

/** Format a clip or asset length in frames as seconds with one decimal place (e.g. "45.0s"). */
export function formatAssetDuration(lengthFrames: number | null, fps: number): string | null {
  if (lengthFrames === null || !Number.isFinite(lengthFrames) || fps <= 0) return null;
  const seconds = Math.round((lengthFrames / fps) * 10) / 10;
  return `${seconds.toFixed(1)}s`;
}

/** Format pixel dimensions with a multiplication sign (e.g. "1920×1080"). */
export function formatAssetResolution(width: number | undefined, height: number | undefined): string | null {
  if (
    typeof width !== 'number' ||
    typeof height !== 'number' ||
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0
  ) {
    return null;
  }
  return `${Math.round(width)}×${Math.round(height)}`;
}

/** Check whether a dropped or chosen file looks like a supported image, video, or audio asset. */
export function isSupportedMediaFile(file: Pick<File, 'name' | 'type'>): boolean {
  if (file.type && /^(image|video|audio)\//.test(file.type)) return true;
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  return SUPPORTED_EXTENSIONS.has(ext);
}

/** List all project assets with usage counts, formatted metadata, and deterministic kind/name sorting. */
export function summarizeProjectAssets(project: Project): AssetSummary[] {
  const usageByAsset = new Map<string, string[]>();
  for (const clip of Object.values(project.clips)) {
    if (!('assetId' in clip)) continue;
    const ids = usageByAsset.get(clip.assetId) ?? [];
    ids.push(clip.id);
    usageByAsset.set(clip.assetId, ids);
  }

  return Object.values(project.assets)
    .map((asset) => {
      const usedInClipIds = (usageByAsset.get(asset.id) ?? []).slice().sort((a, b) => a.localeCompare(b));
      return {
        asset,
        kind: asset.kind,
        usageCount: usedInClipIds.length,
        usedInClipIds,
        formattedDuration: formatAssetDuration(asset.length, project.fps),
        resolutionLabel: formatAssetResolution(asset.width, asset.height),
      };
    })
    .sort((a, b) => {
      const kindDiff = KIND_ORDER[a.kind] - KIND_ORDER[b.kind];
      if (kindDiff !== 0) return kindDiff;
      const nameDiff = a.asset.name.localeCompare(b.asset.name, undefined, { sensitivity: 'base' });
      if (nameDiff !== 0) return nameDiff;
      return a.asset.id.localeCompare(b.asset.id);
    });
}

/** Filter asset summaries by kind pill and search query across name, kind, mime, and metadata. */
export function filterAssetSummaries(
  summaries: AssetSummary[],
  options: { kind?: AssetKindFilter; query?: string } = {},
): AssetSummary[] {
  const kind = options.kind ?? 'all';
  const query = (options.query ?? '').trim().toLowerCase();

  return summaries.filter((summary) => {
    if (kind !== 'all' && summary.kind !== kind) return false;
    if (!query) return true;
    const haystacks = [
      summary.asset.name,
      summary.kind,
      summary.asset.mime,
      summary.resolutionLabel ?? '',
      summary.formattedDuration ?? '',
    ];
    return haystacks.some((value) => value.toLowerCase().includes(query));
  });
}

/** Count summaries per kind filter pill. */
export function countAssetsByKind(summaries: AssetSummary[]): Record<AssetKindFilter, number> {
  const counts: Record<AssetKindFilter, number> = {
    all: summaries.length,
    image: 0,
    video: 0,
    audio: 0,
  };
  for (const summary of summaries) counts[summary.kind]++;
  return counts;
}

function compatibleTrackKinds(assetKind: Asset['kind']): readonly TrackKind[] {
  return assetKind === 'audio' ? ['audio'] : ['video', 'overlay'];
}

function defaultTrackForAsset(assetKind: Asset['kind']): { kind: TrackKind; name: string } {
  return assetKind === 'audio' ? { kind: 'audio', name: 'Audio' } : { kind: 'video', name: 'Video' };
}

function firstFreeStartOnTrack(
  clips: Clip[],
  trackId: string,
  requestedStart: number,
  length: number,
): number | null {
  const occupied = clips.filter((c) => c.trackId === trackId).sort((a, b) => a.start - b.start);
  let start = requestedStart;
  for (const other of occupied) {
    if (start + length <= other.start) break;
    start = Math.max(start, clipEnd(other));
  }
  return start + length > MAX_FRAMES ? null : start;
}

/**
 * Build validated commands (`track.add?`, `clip.add`) to insert an asset at the earliest
 * non-overlapping slot at or after `playheadFrame` on a compatible unlocked track.
 */
export function buildInsertAssetCommand(project: Project, asset: Asset, playheadFrame: number): Command[] {
  const requestedStart = Number.isFinite(playheadFrame) ? Math.max(0, Math.floor(playheadFrame)) : 0;
  const length = asset.length ?? project.fps * 5;
  if (length < 1 || requestedStart + length > MAX_FRAMES) {
    throw new Error('Move the playhead earlier to fit this clip.');
  }

  const allowedKinds = compatibleTrackKinds(asset.kind);
  const allClips = Object.values(project.clips);
  const candidateTracks = project.tracks
    .filter((track) => !track.locked && allowedKinds.includes(track.kind))
    .map((track) => ({
      track,
      kindRank: allowedKinds.indexOf(track.kind),
    }));

  let bestTrackId: string | null = null;
  let bestStart = Number.POSITIVE_INFINITY;
  let bestKindRank = Number.POSITIVE_INFINITY;

  for (const { track, kindRank } of candidateTracks) {
    const start = firstFreeStartOnTrack(allClips, track.id, requestedStart, length);
    if (start === null) continue;
    if (start < bestStart || (start === bestStart && kindRank < bestKindRank)) {
      bestTrackId = track.id;
      bestStart = start;
      bestKindRank = kindRank;
    }
    if (start === requestedStart && kindRank === 0) break;
  }

  const commands: Command[] = [];
  if (!bestTrackId) {
    const created = defaultTrackForAsset(asset.kind);
    const trackId = newId('trk');
    commands.push(
      CommandSchema.parse({
        op: 'track.add',
        id: trackId,
        kind: created.kind,
        name: created.name,
      }),
    );
    bestTrackId = trackId;
    bestStart = requestedStart;
  }

  const clip: Clip = {
    id: newId('clip'),
    kind: asset.kind,
    assetId: asset.id,
    trackId: bestTrackId,
    start: bestStart,
    length,
    in: 0,
    values: {},
    keys: {},
  };

  const conflict = checkOccupancy({
    clips: { ...project.clips, [clip.id]: clip },
    transitions: project.transitions,
  });
  if (conflict) throw new Error(conflict.message);

  commands.push(CommandSchema.parse({ op: 'clip.add', clip }));
  return commands;
}
