import type { Project } from '@motion-studio/core';

export type PromptPresetCategory = 'start' | 'polish';

export type PromptPresetId =
  | 'product-launch-promo'
  | 'social-hook-reel'
  | 'kinetic-typography-quote'
  | 'feature-walkthrough-demo'
  | 'audit-text-contrast'
  | 'add-camera-zooms'
  | 'sync-to-beat'
  | 'upgrade-transitions-pacing';

export type PromptPreset = {
  id: PromptPresetId;
  category: PromptPresetCategory;
  label: string;
  description: string;
};

export type ProjectPromptInput = Pick<Project, 'preset' | 'width' | 'height' | 'fps' | 'tracks' | 'clips'>;

export type ProjectPromptContext = {
  aspect: '16:9' | '9:16';
  width: number;
  height: number;
  fps: number;
  clipCount: number;
  audioClipCount: number;
  hasAudioTrack: boolean;
  hasAudio: boolean;
  durationSeconds: number;
  isPortrait: boolean;
  safeZoneHint: string;
  typeScaleHint: string;
  timelineSummary: string;
  audioSummary: string;
};

export const PROMPT_PRESET_CATEGORIES: readonly { id: PromptPresetCategory; label: string }[] = [
  { id: 'start', label: 'Start' },
  { id: 'polish', label: 'Polish' },
];

export const PROMPT_PRESETS: readonly PromptPreset[] = [
  {
    id: 'product-launch-promo',
    category: 'start',
    label: '15s Product Launch Promo',
    description: 'High-impact 4-beat launch arc with bold headlines, proof card, and closing CTA.',
  },
  {
    id: 'social-hook-reel',
    category: 'start',
    label: '9:16 Social Hook Reel',
    description: 'Fast vertical scroll-stopper with an immediate visual hook and punchy payoff.',
  },
  {
    id: 'kinetic-typography-quote',
    category: 'start',
    label: 'Kinetic Typography Quote',
    description: 'Editorial word-by-word animated quote with clear hierarchy and breathing room.',
  },
  {
    id: 'feature-walkthrough-demo',
    category: 'start',
    label: 'Feature Walkthrough Demo',
    description: 'Structured 3-step showcase pairing clean callouts with crisp scene pacing.',
  },
  {
    id: 'audit-text-contrast',
    category: 'polish',
    label: 'Audit & Fix Tiny Text / Contrast',
    description: 'Inspect rendered frames to enlarge small labels, boost contrast, and fix overlaps.',
  },
  {
    id: 'add-camera-zooms',
    category: 'polish',
    label: 'Add Smooth Camera Zooms',
    description: 'Add gentle eased push-ins, pull-backs, and focus drifts on key visual moments.',
  },
  {
    id: 'sync-to-beat',
    category: 'polish',
    label: 'Sync Cuts & Pulses to Music Beat',
    description: 'Align transitions, reveals, and subtle scale accents to the music rhythm.',
  },
  {
    id: 'upgrade-transitions-pacing',
    category: 'polish',
    label: 'Upgrade Transitions & Pacing',
    description: 'Tighten dead air, unify transition motion, and sharpen overall shot cadence.',
  },
];

export function getPresetsByCategory(category: PromptPresetCategory): readonly PromptPreset[] {
  return PROMPT_PRESETS.filter((preset) => preset.category === category);
}

export function getRecommendedCategory(project: ProjectPromptInput | null | undefined): PromptPresetCategory {
  if (!project) return 'start';
  return Object.keys(project.clips).length > 0 ? 'polish' : 'start';
}

export function getProjectPromptContext(
  project: ProjectPromptInput | null | undefined,
): ProjectPromptContext {
  const aspect: '16:9' | '9:16' = project
    ? project.height > project.width
      ? '9:16'
      : project.preset
    : '16:9';
  const width = project?.width ?? (aspect === '9:16' ? 1080 : 1920);
  const height = project?.height ?? (aspect === '9:16' ? 1920 : 1080);
  const fps = project?.fps ?? 30;
  const clips = project ? Object.values(project.clips) : [];
  const clipCount = clips.length;
  const audioClipCount = clips.filter((clip) => clip.kind === 'audio').length;
  const hasAudioTrack = project ? project.tracks.some((track) => track.kind === 'audio') : false;
  const hasAudio = audioClipCount > 0;
  const endFrame = clips.reduce((max, clip) => Math.max(max, clip.start + clip.length), 0);
  const durationSeconds = endFrame > 0 ? Number((endFrame / fps).toFixed(1)) : 0;
  const isPortrait = height > width;

  const safeZoneHint = isPortrait
    ? 'keep headlines and key graphics centered inside the vertical 9:16 safe zone, clear of top/bottom UI chrome'
    : 'frame compositions with generous 16:9 margins (at least 8% outer padding) and balanced horizontal hierarchy';

  const typeScaleHint = isPortrait
    ? 'headlines 68–104px, supporting lines 36–46px, labels >= 30px (strong weight & contrast)'
    : 'headlines 76–128px, supporting lines 38–48px, labels >= 30px (strong weight & contrast)';

  const timelineSummary =
    clipCount === 0
      ? 'Timeline is currently empty.'
      : `Timeline currently has ${clipCount} ${clipCount === 1 ? 'clip' : 'clips'} (~${durationSeconds}s at ${fps} fps).`;

  const audioSummary = hasAudio
    ? `Audio is present (${audioClipCount} audio ${audioClipCount === 1 ? 'clip' : 'clips'}).`
    : hasAudioTrack
      ? 'An empty audio track exists, with no audio clip placed yet.'
      : 'No audio track or music clip is present yet.';

  return {
    aspect,
    width,
    height,
    fps,
    clipCount,
    audioClipCount,
    hasAudioTrack,
    hasAudio,
    durationSeconds,
    isPortrait,
    safeZoneHint,
    typeScaleHint,
    timelineSummary,
    audioSummary,
  };
}

export function buildPromptForProject(
  presetId: PromptPresetId,
  project: ProjectPromptInput | null | undefined,
): string {
  const ctx = getProjectPromptContext(project);
  const frameLine = `Canvas: ${ctx.width}x${ctx.height} (${ctx.aspect}, ${ctx.fps} fps). ${ctx.timelineSummary} ${ctx.audioSummary}`;
  const layoutLine = `Typography & framing: ${ctx.typeScaleHint}; ${ctx.safeZoneHint}.`;
  const critiqueLine =
    'Self-critique before finishing: inspect rendered key frames to catch tiny text, low contrast, clipping, or awkward overlaps, and tighten anything weak.';
  const audioLine = ctx.hasAudio
    ? 'Align key cuts, reveals, and subtle motion accents to the existing audio beat.'
    : 'No music clip is placed yet, so lock cuts and motion accents to a crisp 120 BPM visual grid (every 0.5s / 15 frames at 30 fps) and note where a music bed would land.';

  switch (presetId) {
    case 'product-launch-promo':
      return [
        'Director brief — 15s Product Launch Promo for [Product Name].',
        frameLine,
        'Shot plan (450 frames at 30 fps):',
        '- 0–2.5s Hook: punchy headline establishing the core pain or promise.',
        '- 2.5–7s Reveal: showcase [Product Name] hero moment with crisp visual hierarchy.',
        '- 7–11.5s Proof: 2–3 bold feature or metric beats with brisk, cohesive transitions.',
        '- 11.5–15s End card: clear [CTA] with generous breathing room and a settled final hold.',
        layoutLine,
        audioLine,
        critiqueLine,
      ].join('\n');

    case 'social-hook-reel':
      return [
        'Director brief — Fast Social Hook Reel for [Topic / Offer].',
        frameLine,
        ctx.isPortrait
          ? 'Shot plan (~12s vertical reel):'
          : 'Shot plan (~12s punchy edit — keep core action center-safe in case it is repurposed vertically):',
        '- 0–1.5s Scroll-stopper: start mid-motion with a bold 3–5 word hook filling the focal area.',
        '- 1.5–5s Tension: fast visual contrast showing the before/after or big question.',
        '- 5–9.5s Payoff: 2–3 rapid visual proof beats (1.2–1.6s each) with clean kinetic accents.',
        '- 9.5–12s CTA: concise closing frame with [Next Step].',
        layoutLine,
        audioLine,
        critiqueLine,
      ].join('\n');

    case 'kinetic-typography-quote':
      return [
        'Director brief — Kinetic Typography Quote: "[Quote Text]" — [Speaker].',
        frameLine,
        'Pacing & choreography (~8–10s):',
        '- Break the quote into 3–4 rhythmic phrase beats so no frame is crowded.',
        '- Emphasize 1–2 hero words with larger scale, accent color, and crisp easeOut overshoot; keep supporting words clean and quiet.',
        '- Attribute [Speaker] clearly in the closing beat and hold long enough to read comfortably twice.',
        layoutLine,
        'Motion feel: use crisp directional reveals, subtle line rhythm, and deliberate pauses between beats—no cluttered spinning or tiny text.',
        critiqueLine,
      ].join('\n');

    case 'feature-walkthrough-demo':
      return [
        'Director brief — 3-Step Feature Walkthrough Demo for [Feature Name].',
        frameLine,
        'Shot plan (~18s):',
        '- 0–3s Intro: clear title card stating what [Feature Name] helps the viewer achieve.',
        '- 3–14s Walkthrough: 3 focused steps (~3.5s each) pairing a concise step badge, bold 2–4 word caption, and clear visual highlight.',
        '- 14–18s Summary & CTA: quick outcome recap and clean closing card.',
        layoutLine,
        'Pacing: keep each step easy to scan with smooth slide/wipe continuity and consistent visual spacing.',
        critiqueLine,
      ].join('\n');

    case 'audit-text-contrast':
      return [
        'Director polish pass — Audit & Fix Tiny Text / Contrast.',
        frameLine,
        'Inspect the existing clips across opening, midpoint, and closing frames:',
        '- Raise any small, hard-to-read text or labels so everything stays legible at preview size.',
        '- Strengthen foreground/background contrast (add subtle dark scrims or cleaner ink colors where needed).',
        '- Fix clipped edges, crowded spacing, or elements drifting outside safe margins.',
        layoutLine,
        'Keep the overall story and timing intact; focus on crisp readability and visual hierarchy.',
        critiqueLine,
      ].join('\n');

    case 'add-camera-zooms':
      return [
        'Director polish pass — Add Smooth Camera Zooms.',
        frameLine,
        ctx.clipCount > 0
          ? `Add subtle, motivated scale and position keyframes across the ${ctx.clipCount} existing ${ctx.clipCount === 1 ? 'clip' : 'clips'}:`
          : 'Plan subtle, motivated scale and position keyframes as scenes are added:',
        '- Gentle slow push-in (1.00 → 1.06) on hero statements and reveals.',
        '- Slight pull-back (1.08 → 1.00) on payoff and summary cards to open up breathing room.',
        '- Keep easing smooth (easeInOut or easeOut), avoid jittery motion, and ensure zoomed frames never crop text near edges.',
        layoutLine,
        critiqueLine,
      ].join('\n');

    case 'sync-to-beat':
      return [
        'Director polish pass — Sync Cuts & Pulses to Music Beat.',
        frameLine,
        ctx.hasAudio
          ? 'Analyze the existing audio track/clips to align clip transitions, headline hits, and subtle scale pulses to strong beats and downbeats.'
          : 'No audio clip is placed yet—tighten cuts and visual pulses onto a consistent 120 BPM grid (15 frames per beat at 30 fps) and highlight where a music track should drop.',
        '- Land major scene cuts cleanly on bar boundaries when possible without clipping readable text.',
        '- Add restrained beat-synced accents (subtle scale 1.00 → 1.035 or crisp entrance snaps) rather than noisy bouncing.',
        '- Preserve comfortable reading holds on text-heavy frames.',
        critiqueLine,
      ].join('\n');

    case 'upgrade-transitions-pacing':
      return [
        'Director polish pass — Upgrade Transitions & Pacing.',
        frameLine,
        ctx.clipCount > 0
          ? `Review the flow across all ${ctx.clipCount} ${ctx.clipCount === 1 ? 'clip' : 'clips'} and tighten momentum:`
          : 'Design a cohesive transition and pacing plan for the project:',
        '- Trim sluggish intros, dead holds, or overly long gaps so every beat earns its screen time.',
        '- Replace abrupt or mismatched cuts with a unified family of crisp transitions (8–14 frames, smooth easing).',
        '- Alternate fast energetic hits with brief breathing holds so the edit feels intentional and cinematic.',
        layoutLine,
        critiqueLine,
      ].join('\n');
  }
}

export function mergePromptDraft(current: string, addition: string): string {
  if (!current.trim()) return addition;
  if (current.includes(addition)) return current;
  return `${current.trimEnd()}\n\n${addition}`;
}
