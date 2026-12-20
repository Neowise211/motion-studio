// Pure script-to-storyboard generator. Turns a rough promo script or bullet list into a validated
// Motion Studio command batch with studio-paced timing, high-contrast alternating palettes, big typography,
// smooth transitions, top-track camera push-ins, and scene markers.
import type { Command } from './commands';
import { type Clip, FPS, type Frame, MAX_FRAMES, type Project, type Track, type Transition } from './model';
import { newId } from './writer';

export const STORYBOARD_BATCH_LIMIT = 100;
export const MIN_BEAT_SEC = 1.5;
export const MAX_BEAT_SEC = 4.5;
export const DEFAULT_TRANSITION_FRAMES = 12;
export const DEFAULT_TRANSITION_KIND: Transition['kind'] = 'fade';

const MIN_BEAT_FRAMES = Math.round(MIN_BEAT_SEC * FPS); // 45
const MAX_BEAT_FRAMES = Math.round(MAX_BEAT_SEC * FPS); // 135
const MAX_TRACKS = 32;
const MAX_TEXT_LEN = 512;
const MAX_HIGHLIGHT_LEN = 256;
const MAX_MARKER_LEN = 100;

export type StoryboardPaletteId = 'studioDark' | 'editorialCream' | 'midnightNeon' | 'swissBold';

export interface StoryboardSceneTheme {
  polarity: 'dark' | 'light';
  bgMode: 'solid' | 'linear' | 'radial';
  bgColor: string;
  bgColor2: string;
  bgAngle: number;
  textColor: string;
  sublineColor: string;
  highlightColor: string;
}

export const STORYBOARD_PALETTES: Record<
  StoryboardPaletteId,
  readonly [StoryboardSceneTheme, StoryboardSceneTheme]
> = {
  studioDark: [
    {
      polarity: 'dark',
      bgMode: 'linear',
      bgColor: '#0b0e14',
      bgColor2: '#151b28',
      bgAngle: 160,
      textColor: '#f8fafc',
      sublineColor: '#cbd5e1',
      highlightColor: '#fbbf24',
    },
    {
      polarity: 'light',
      bgMode: 'linear',
      bgColor: '#f8fafc',
      bgColor2: '#e2e8f0',
      bgAngle: 160,
      textColor: '#0b0e14',
      sublineColor: '#334155',
      highlightColor: '#1d4ed8',
    },
  ],
  editorialCream: [
    {
      polarity: 'light',
      bgMode: 'linear',
      bgColor: '#faf6ef',
      bgColor2: '#efe6d8',
      bgAngle: 150,
      textColor: '#1c1917',
      sublineColor: '#44403c',
      highlightColor: '#b91c1c',
    },
    {
      polarity: 'dark',
      bgMode: 'linear',
      bgColor: '#181412',
      bgColor2: '#29221d',
      bgAngle: 150,
      textColor: '#faf6ef',
      sublineColor: '#d6d3d1',
      highlightColor: '#f59e0b',
    },
  ],
  midnightNeon: [
    {
      polarity: 'dark',
      bgMode: 'radial',
      bgColor: '#17153b',
      bgColor2: '#06070f',
      bgAngle: 180,
      textColor: '#f8fafc',
      sublineColor: '#cbd5e1',
      highlightColor: '#22d3ee',
    },
    {
      polarity: 'light',
      bgMode: 'linear',
      bgColor: '#f0f9ff',
      bgColor2: '#e0f2fe',
      bgAngle: 145,
      textColor: '#090d1a',
      sublineColor: '#1e293b',
      highlightColor: '#6d28d9',
    },
  ],
  swissBold: [
    {
      polarity: 'light',
      bgMode: 'solid',
      bgColor: '#ffffff',
      bgColor2: '#f4f4f5',
      bgAngle: 180,
      textColor: '#09090b',
      sublineColor: '#27272a',
      highlightColor: '#c81e1e',
    },
    {
      polarity: 'dark',
      bgMode: 'solid',
      bgColor: '#09090b',
      bgColor2: '#18181b',
      bgAngle: 180,
      textColor: '#fafafa',
      sublineColor: '#d4d4d8',
      highlightColor: '#f87171',
    },
  ],
};

export interface ScriptBeat {
  headline: string;
  subline?: string;
  highlightWord?: string;
  durationSec?: number;
}

export interface PlannedScriptBeat extends ScriptBeat {
  index: number;
  start: number;
  length: number;
  transitionInFrames: number;
  headlineFontSize: number;
  sublineFontSize?: number;
  theme: 'dark' | 'light';
}

export interface ScriptStoryboardOptions {
  script: string;
  presetPalette?: StoryboardPaletteId;
  totalDurationSec?: number;
  transitionKind?: Transition['kind'];
  transitionFrames?: number;
  includeCamera?: boolean;
  includeMarkers?: boolean;
  startFrame?: Frame;
}

export type ScriptStoryboardPlan = {
  beats: PlannedScriptBeat[];
  commands: Command[];
  totalFrames: number;
  exceedsBatchLimit: boolean;
  summary: string;
};

const DURATION_HINT_RE = /\[\s*(\d+(?:\.\d+)?)\s*s\s*\]/i;
const SCENE_PREFIX_RE = /^(?:scene|beat)\s*\d+\s*[:—–-]\s*/i;
const NUMBER_PREFIX_RE = /^(?:\d+[.)]\s*|\[\d+\]\s*)/;
const BULLET_PREFIX_RE = /^(?:[-•]|\*(?=\s))\s+/;
const INLINE_SPLIT_RE = /\s*(?:\||—|--)\s*/;
const BOLD_HIGHLIGHT_RE = /\*\*([^*\n]+?)\*\*/g;
const ITALIC_HIGHLIGHT_RE = /(?<!\*)\*([^*\s\n](?:[^*\n]*?[^*\s\n])?)\*(?!\*)/g;

function stripListPrefix(line: string): string {
  let out = line.trim();
  out = out.replace(SCENE_PREFIX_RE, '');
  out = out.replace(NUMBER_PREFIX_RE, '');
  out = out.replace(BULLET_PREFIX_RE, '');
  return out.trim();
}

function extractHighlights(input: string): { text: string; first?: string } {
  let first: string | undefined;
  let text = input.replace(BOLD_HIGHLIGHT_RE, (_, inner: string) => {
    const clean = inner.trim();
    if (!first && clean) first = clean;
    return inner;
  });
  text = text.replace(ITALIC_HIGHLIGHT_RE, (_, inner: string) => {
    const clean = inner.trim();
    if (!first && clean) first = clean;
    return inner;
  });
  return first ? { text, first } : { text };
}

function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

function parseSingleBeat(rawLines: string[]): ScriptBeat | undefined {
  let durationSec: number | undefined;
  const cleanedLines: string[] = [];

  for (const rawLine of rawLines) {
    let line = rawLine.trim();
    if (!line) continue;
    const hint = DURATION_HINT_RE.exec(line);
    if (hint?.[1] !== undefined) {
      const value = Number(hint[1]);
      if (Number.isFinite(value) && value > 0) durationSec = value;
      line = line.replace(DURATION_HINT_RE, ' ');
    }
    line = stripListPrefix(line).replace(/\s+/g, ' ').trim();
    if (line) cleanedLines.push(line);
  }

  if (cleanedLines.length === 0) return undefined;

  let rawHeadline: string;
  let rawSubline: string | undefined;

  if (cleanedLines.length === 1) {
    const parts = (cleanedLines[0] as string)
      .split(INLINE_SPLIT_RE)
      .map((s) => s.trim())
      .filter(Boolean);
    rawHeadline = parts[0] ?? '';
    if (parts.length > 1) rawSubline = parts.slice(1).join(' ');
  } else {
    rawHeadline = cleanedLines[0] as string;
    rawSubline = cleanedLines.slice(1).join(' ');
  }

  const head = extractHighlights(rawHeadline);
  const headline = head.text.trim();
  if (!headline) return undefined;

  const beat: ScriptBeat = { headline };
  if (rawSubline) {
    const sub = extractHighlights(rawSubline);
    const subline = sub.text.trim();
    if (subline) {
      beat.subline = subline;
      if (head.first) beat.highlightWord = head.first;
      else if (sub.first) beat.highlightWord = sub.first;
    } else if (head.first) {
      beat.highlightWord = head.first;
    }
  } else if (head.first) {
    beat.highlightWord = head.first;
  }

  if (durationSec !== undefined) beat.durationSec = durationSec;
  return beat;
}

/**
 * Parse a multi-line, blank-line-separated, bulleted, or numbered promo script into structured beats.
 * Supports `*word*` / `**word**` highlight markers, `[2.5s]` duration hints, and `|` / `—` subline splits.
 */
export function parseScriptBeats(script: string): ScriptBeat[] {
  const normalized = script.replace(/\r\n?/g, '\n').trim();
  if (!normalized) return [];

  const hasBlankSeparator = /\n[ \t]*\n/.test(normalized);
  const blocks = hasBlankSeparator
    ? normalized.split(/\n(?:[ \t]*\n)+/).map((block) => block.split('\n'))
    : normalized.split('\n').map((line) => [line]);

  const beats: ScriptBeat[] = [];
  for (const lines of blocks) {
    const beat = parseSingleBeat(lines);
    if (beat) beats.push(beat);
  }
  return beats;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function headlineSizeFor(preset: Project['preset'], headline: string): number {
  const words = countWords(headline);
  if (preset === '9:16') {
    if (words <= 3) return 88;
    if (words <= 5) return 82;
    return 76;
  }
  if (words <= 3) return 108;
  if (words <= 5) return 102;
  return 96;
}

function sublineSizeFor(preset: Project['preset']): number {
  return preset === '9:16' ? 42 : 52;
}

function rawBeatFrames(beat: ScriptBeat): number {
  if (beat.durationSec !== undefined) {
    return clamp(Math.round(beat.durationSec * FPS), MIN_BEAT_FRAMES, MAX_BEAT_FRAMES);
  }
  const words = countWords(beat.headline) + (beat.subline ? countWords(beat.subline) : 0);
  const estimatedSec = 1.5 + words * 0.25;
  return clamp(Math.round(estimatedSec * FPS), MIN_BEAT_FRAMES, MAX_BEAT_FRAMES);
}

interface BeatTiming {
  starts: number[];
  lengths: number[];
  overlaps: number[]; // length === beats.length - 1
  totalFrames: number;
}

function allocateTimings(
  beats: readonly ScriptBeat[],
  startFrame: number,
  requestedTransitionFrames: number,
  totalDurationSec?: number,
): BeatTiming {
  const n = beats.length;
  const baseLengths = beats.map(rawBeatFrames);

  let lengths: number[];
  const wantTransition =
    requestedTransitionFrames > 0 ? Math.max(2, Math.round(requestedTransitionFrames)) : 0;

  if (totalDurationSec !== undefined && Number.isFinite(totalDurationSec) && totalDurationSec > 0 && n > 0) {
    const minTotal = n * (wantTransition > 0 && n > 1 ? 6 : 2);
    const targetTotal = Math.max(minTotal, Math.round(totalDurationSec * FPS));
    // Initial estimate of overlaps so clip lengths sum to targetTotal + totalOverlap.
    const approxOverlap =
      n > 1 && wantTransition > 0
        ? Math.min(wantTransition, Math.max(0, Math.floor(targetTotal / n / 2) - 1))
        : 0;
    const effectiveApprox = approxOverlap >= 2 ? approxOverlap : 0;
    const targetSum = targetTotal + (n - 1) * effectiveApprox;
    const weightSum = baseLengths.reduce((sum, v) => sum + v, 0) || 1;
    const minLen = effectiveApprox >= 2 ? effectiveApprox * 2 + 2 : 2;
    lengths = baseLengths.map((w) => Math.max(minLen, Math.round((w / weightSum) * targetSum)));

    // Adjust lengths by ±1 frame to hit targetSum exactly.
    let diff = targetSum - lengths.reduce((sum, v) => sum + v, 0);
    let cursor = 0;
    while (diff !== 0 && cursor < n * 10) {
      const idx = cursor % n;
      const cur = lengths[idx] as number;
      if (diff > 0) {
        lengths[idx] = cur + 1;
        diff -= 1;
      } else if (cur > minLen) {
        lengths[idx] = cur - 1;
        diff += 1;
      }
      cursor += 1;
    }
  } else {
    lengths = [...baseLengths];
  }

  // Clamp each pairwise overlap so clips always exceed their transitions and never create 3-way overlaps.
  const overlaps: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    if (wantTransition === 0) {
      overlaps.push(0);
      continue;
    }
    const leftLen = lengths[i] as number;
    const rightLen = lengths[i + 1] as number;
    // Middle clips participate in two overlaps; ensure leftLen >= prev + curr and rightLen >= curr + next.
    const leftCap = i === 0 ? leftLen - 1 : Math.floor(leftLen / 2);
    const rightCap = i === n - 2 ? rightLen - 1 : Math.floor(rightLen / 2);
    const candidate = Math.min(wantTransition, leftCap, rightCap);
    overlaps.push(candidate >= 2 ? candidate : 0);
  }

  const starts: number[] = [startFrame];
  for (let i = 0; i < n - 1; i++) {
    const prevStart = starts[i] as number;
    const prevLen = lengths[i] as number;
    const overlap = overlaps[i] as number;
    starts.push(prevStart + prevLen - overlap);
  }

  const lastEnd = (starts[n - 1] as number) + (lengths[n - 1] as number);
  return {
    starts,
    lengths,
    overlaps,
    totalFrames: lastEnd - startFrame,
  };
}

interface TrackAllocation {
  commands: Command[];
  backgroundTrackId: string;
  headlinesTrackId: string;
  sublinesTrackId?: string;
  cameraTrackId?: string;
}

function allocateTracks(project: Project, needsSublines: boolean, needsCamera: boolean): TrackAllocation {
  const tracks: Track[] = project.tracks.map((t) => ({ ...t }));
  const commands: Command[] = [];

  const findByName = (name: string, kind: Track['kind'], excluded: Set<string>) =>
    tracks.find(
      (t) =>
        !t.locked && t.kind === kind && t.name.toLowerCase() === name.toLowerCase() && !excluded.has(t.id),
    );

  const findAnyUnlocked = (kind: Track['kind'], excluded: Set<string>) =>
    tracks.find((t) => !t.locked && t.kind === kind && !excluded.has(t.id));

  const roles: { key: 'bg' | 'head' | 'sub' | 'cam'; name: string; kind: Track['kind'] }[] = [
    { key: 'bg', name: 'Background', kind: 'video' },
    { key: 'head', name: 'Headlines', kind: 'overlay' },
  ];
  if (needsSublines) roles.push({ key: 'sub', name: 'Sublines', kind: 'overlay' });
  if (needsCamera) roles.push({ key: 'cam', name: 'Camera', kind: 'overlay' });

  const resolved = new Map<string, string>();
  const usedIds = new Set<string>();

  for (const role of roles) {
    const existing = findByName(role.name, role.kind, usedIds);
    if (existing) {
      resolved.set(role.key, existing.id);
      usedIds.add(existing.id);
    }
  }

  // Insert newly created tracks before the first audio/caption track so existing captions stay visible above.
  const firstNonVisual = tracks.findIndex((t) => t.kind === 'audio' || t.kind === 'caption');
  let insertAt = firstNonVisual >= 0 ? firstNonVisual : tracks.length;

  for (const role of roles) {
    if (resolved.has(role.key)) continue;
    if (tracks.length < MAX_TRACKS) {
      const id = newId('trk');
      const newTrack: Track = {
        id,
        kind: role.kind,
        name: role.name,
        locked: false,
        muted: false,
        hidden: false,
      };
      commands.push({ op: 'track.add', id, kind: role.kind, name: role.name, index: insertAt });
      tracks.splice(insertAt, 0, newTrack);
      insertAt += 1;
      resolved.set(role.key, id);
      usedIds.add(id);
    } else {
      const fallback = findAnyUnlocked(role.kind, usedIds);
      if (!fallback) {
        throw new Error(`No unlocked ${role.kind} track available for ${role.name}.`);
      }
      resolved.set(role.key, fallback.id);
      usedIds.add(fallback.id);
    }
  }

  // Ensure strict back-to-front ordering: Background < Headlines [< Sublines] < Camera.
  const orderedIds = roles.map((r) => resolved.get(r.key) as string);
  const indexOf = (id: string) => tracks.findIndex((t) => t.id === id);

  for (let i = 1; i < orderedIds.length; i++) {
    const prevId = orderedIds[i - 1] as string;
    const currId = orderedIds[i] as string;
    const prevIdx = indexOf(prevId);
    const currIdx = indexOf(currId);
    if (currIdx < prevIdx) {
      const targetIdx = prevIdx;
      const [moved] = tracks.splice(currIdx, 1);
      if (moved) tracks.splice(targetIdx, 0, moved);
      commands.push({ op: 'track.move', id: currId, index: targetIdx });
    }
  }

  return {
    commands,
    backgroundTrackId: resolved.get('bg') as string,
    headlinesTrackId: resolved.get('head') as string,
    sublinesTrackId: resolved.get('sub'),
    cameraTrackId: resolved.get('cam'),
  };
}

function makeMotionClip(params: {
  id: string;
  trackId: string;
  start: number;
  length: number;
  templateId: 'background' | 'typeText' | 'camera';
  props: Record<string, string | number | boolean>;
  values?: Clip['values'];
}): Clip {
  return {
    id: params.id,
    trackId: params.trackId,
    kind: 'motion',
    start: params.start,
    length: params.length,
    in: 0,
    designDurationInFrames: params.length,
    component: { type: 'template', id: params.templateId },
    props: params.props,
    values: params.values ?? {},
    keys: {},
  };
}

/**
 * Plan a complete studio-paced multi-track storyboard from a promo script.
 * Returns structured beats, validated Motion Studio commands, frame totals, batch-limit status, and summary.
 */
export function planScriptStoryboard(
  project: Project,
  options: ScriptStoryboardOptions,
): ScriptStoryboardPlan {
  const beats = parseScriptBeats(options.script);
  if (beats.length === 0) {
    return {
      beats: [],
      commands: [],
      totalFrames: 0,
      exceedsBatchLimit: false,
      summary: 'No script beats found. Provide at least one non-empty line.',
    };
  }

  const presetPalette: StoryboardPaletteId = options.presetPalette ?? 'studioDark';
  const palettePair = STORYBOARD_PALETTES[presetPalette];
  const transitionKind: Transition['kind'] = options.transitionKind ?? DEFAULT_TRANSITION_KIND;
  const transitionFrames =
    options.transitionFrames !== undefined ? options.transitionFrames : DEFAULT_TRANSITION_FRAMES;
  const includeCamera = options.includeCamera ?? true;
  const includeMarkers = options.includeMarkers ?? true;
  const startFrame = Math.max(0, Math.round(options.startFrame ?? 0));

  const timing = allocateTimings(beats, startFrame, transitionFrames, options.totalDurationSec);

  const needsSublines = beats.some((b) => Boolean(b.subline));
  const allocation = allocateTracks(project, needsSublines, includeCamera);
  const commands: Command[] = [...allocation.commands];

  const isVertical = project.preset === '9:16';
  const padding = isVertical ? 72 : 96;
  const headlineWithSubY = isVertical ? -72 : -52;
  const sublineY = isVertical ? 120 : 96;

  const plannedBeats: PlannedScriptBeat[] = [];
  const bgClipIds: string[] = [];
  const headlineClipIds: string[] = [];
  const sublineClipIds: (string | undefined)[] = [];

  for (let i = 0; i < beats.length; i++) {
    const beat = beats[i] as ScriptBeat;
    const start = timing.starts[i] as number;
    const length = timing.lengths[i] as number;
    const theme = palettePair[i % 2] as StoryboardSceneTheme;
    const transitionInFrames = i > 0 ? (timing.overlaps[i - 1] as number) : 0;

    if (start + length > MAX_FRAMES) {
      throw new Error('Storyboard exceeds the maximum timeline length (1 hour at 30 fps).');
    }

    const bgId = newId('clip');
    const headId = newId('clip');
    bgClipIds.push(bgId);
    headlineClipIds.push(headId);

    // 1. Background scene plate
    commands.push({
      op: 'clip.add',
      clip: makeMotionClip({
        id: bgId,
        trackId: allocation.backgroundTrackId,
        start,
        length,
        templateId: 'background',
        props: {
          mode: theme.bgMode,
          color: theme.bgColor,
          color2: theme.bgColor2,
          angle: theme.bgAngle,
        },
      }),
    });

    // 2. Big-typography headline with masked rise reveal & highlight accent
    const headlineFontSize = headlineSizeFor(project.preset, beat.headline);
    const headlineProps: Record<string, string | number | boolean> = {
      text: beat.headline.slice(0, MAX_TEXT_LEN),
      mode: 'none',
      enter: 'rise',
      enterUnit: 'word',
      enterStagger: 3,
      enterFrames: 15,
      cursor: false,
      color: theme.textColor,
      fontFamily: 'Figtree',
      fontSize: headlineFontSize,
      fontWeight: '700',
      letterSpacing: -1.5,
      align: 'center',
      vertical: 'center',
      padding,
      transparent: true,
    };
    if (beat.highlightWord && beat.headline.toLowerCase().includes(beat.highlightWord.toLowerCase())) {
      headlineProps.highlight = beat.highlightWord.slice(0, MAX_HIGHLIGHT_LEN);
      headlineProps.highlightColor = theme.highlightColor;
    }

    commands.push({
      op: 'clip.add',
      clip: makeMotionClip({
        id: headId,
        trackId: allocation.headlinesTrackId,
        start,
        length,
        templateId: 'typeText',
        props: headlineProps,
        ...(beat.subline ? { values: { y: headlineWithSubY } } : {}),
      }),
    });

    // 3. Optional secondary subline on its own overlay track
    let sublineFontSize: number | undefined;
    if (beat.subline && allocation.sublinesTrackId) {
      const subId = newId('clip');
      sublineClipIds.push(subId);
      sublineFontSize = sublineSizeFor(project.preset);
      const subProps: Record<string, string | number | boolean> = {
        text: beat.subline.slice(0, MAX_TEXT_LEN),
        mode: 'fade',
        startFrame: 6,
        cursor: false,
        color: theme.sublineColor,
        fontFamily: 'Figtree',
        fontSize: sublineFontSize,
        fontWeight: '400',
        letterSpacing: 0,
        align: 'center',
        vertical: 'center',
        padding,
        transparent: true,
      };
      if (beat.highlightWord && beat.subline.toLowerCase().includes(beat.highlightWord.toLowerCase())) {
        subProps.highlight = beat.highlightWord.slice(0, MAX_HIGHLIGHT_LEN);
        subProps.highlightColor = theme.highlightColor;
      }
      commands.push({
        op: 'clip.add',
        clip: makeMotionClip({
          id: subId,
          trackId: allocation.sublinesTrackId,
          start,
          length,
          templateId: 'typeText',
          props: subProps,
          values: { y: sublineY },
        }),
      });
    } else {
      sublineClipIds.push(undefined);
    }

    // 4. Scene transitions between adjacent overlapping beats
    if (i > 0 && transitionInFrames >= 2) {
      const prevBg = bgClipIds[i - 1] as string;
      const prevHead = headlineClipIds[i - 1] as string;
      commands.push({
        op: 'transition.set',
        transition: {
          id: newId('trn'),
          left: prevBg,
          right: bgId,
          frames: transitionInFrames,
          kind: transitionKind,
        },
      });
      commands.push({
        op: 'transition.set',
        transition: {
          id: newId('trn'),
          left: prevHead,
          right: headId,
          frames: transitionInFrames,
          kind: transitionKind,
        },
      });
      const prevSub = sublineClipIds[i - 1];
      const currSub = sublineClipIds[i];
      if (prevSub && currSub) {
        commands.push({
          op: 'transition.set',
          transition: {
            id: newId('trn'),
            left: prevSub,
            right: currSub,
            frames: transitionInFrames,
            kind: transitionKind,
          },
        });
      }
    }

    // 5. Subtle top-track camera push-in aligned to non-overlapping beat spans
    if (includeCamera && allocation.cameraTrackId) {
      const camEnd = i < beats.length - 1 ? (timing.starts[i + 1] as number) : start + length;
      const camLength = Math.max(1, camEnd - start);
      const camId = newId('clip');
      commands.push({
        op: 'clip.add',
        clip: makeMotionClip({
          id: camId,
          trackId: allocation.cameraTrackId,
          start,
          length: camLength,
          templateId: 'camera',
          props: { originX: 0, originY: 0, motionBlur: false },
        }),
      });
      const pushTarget = i % 2 === 0 ? 1.05 : 1.035;
      commands.push({
        op: 'key.set',
        id: camId,
        channel: 'scale',
        key: { at: 0, value: 1, ease: 'easeOut' },
      });
      if (camLength > 1) {
        commands.push({
          op: 'key.set',
          id: camId,
          channel: 'scale',
          key: { at: camLength - 1, value: pushTarget, ease: 'linear' },
        });
      }
    }

    // 6. Scene marker
    if (includeMarkers) {
      commands.push({
        op: 'marker.set',
        id: newId('mrk'),
        at: start,
        label: `Scene ${i + 1}: ${beat.headline}`.slice(0, MAX_MARKER_LEN),
      });
    }

    const planned: PlannedScriptBeat = {
      ...beat,
      index: i,
      start,
      length,
      transitionInFrames,
      headlineFontSize,
      theme: theme.polarity,
    };
    if (sublineFontSize !== undefined) planned.sublineFontSize = sublineFontSize;
    plannedBeats.push(planned);
  }

  const exceedsBatchLimit = commands.length > STORYBOARD_BATCH_LIMIT;
  const durationSec = (timing.totalFrames / FPS).toFixed(1);
  const actualTransitionFrames = timing.overlaps.find((o) => o >= 2) ?? 0;
  const parts = [
    `${beats.length} ${beats.length === 1 ? 'scene' : 'scenes'} (${durationSec}s / ${timing.totalFrames}f)`,
    `${presetPalette} palette`,
    actualTransitionFrames >= 2 ? `${actualTransitionFrames}f ${transitionKind} transitions` : 'hard cuts',
  ];
  if (includeCamera) parts.push('camera push-ins');
  if (includeMarkers) parts.push(`${beats.length} markers`);
  const limitNote = exceedsBatchLimit
    ? ` (exceeds ${STORYBOARD_BATCH_LIMIT}-command batch limit; split with baseProposalId)`
    : ' (ready for edit_propose)';
  const summary = `${parts.join(', ')} — ${commands.length} commands${limitNote}.`;

  return {
    beats: plannedBeats,
    commands,
    totalFrames: timing.totalFrames,
    exceedsBatchLimit,
    summary,
  };
}

/**
 * Convenience wrapper returning only the validated Motion Studio command array for a promo script.
 */
export function buildScriptStoryboardCommands(project: Project, options: ScriptStoryboardOptions): Command[] {
  return planScriptStoryboard(project, options).commands;
}
