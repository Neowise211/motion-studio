import {
  BRAND_THEME_IDS,
  BRAND_THEMES,
  buildApplyThemeCommands,
  type Command,
  checkOccupancy,
  clipEnd,
  MAX_FRAMES,
  type MotionClip,
  newId,
  type Project,
  projectDuration,
  TEMPLATE_CATALOG,
  type TemplateManifest,
} from '@motion-studio/core';
import { running } from '../state/export';
import { editor, playhead, useEditor } from '../state/store';
import { remove, split } from '../timeline/actions';

export type PaletteCategory = 'Actions' | 'Insert Template' | 'Brand Theme' | 'Markers';

export type PaletteItem = {
  id: string;
  category: PaletteCategory;
  label: string;
  description?: string;
  keywords?: string[];
  shortcut?: string;
  swatches?: readonly string[];
  disabled?: boolean;
  run: () => void | Promise<void>;
};

export function formatMarkerTime(frame: number, fps: number): string {
  const totalSeconds = Math.floor(frame / fps);
  const mins = String(Math.floor(totalSeconds / 60)).padStart(2, '0');
  const secs = String(totalSeconds % 60).padStart(2, '0');
  const rem = String(frame % fps).padStart(2, '0');
  return `${mins}:${secs}:${rem}`;
}

export function buildInsertTemplateCommands(
  project: Project,
  manifest: TemplateManifest,
  playheadFrame: number,
): { commands: Command[]; clipId: string } | null {
  const length = manifest.defaultDurationInFrames;
  const startRequested = Math.max(0, Math.round(playheadFrame));
  if (startRequested + length > MAX_FRAMES) return null;

  const clipId = newId('clip');
  const baseClip: Omit<MotionClip, 'trackId'> = {
    id: clipId,
    kind: 'motion',
    start: startRequested,
    in: 0,
    length,
    values: {},
    keys: {},
    component: { type: 'template', id: manifest.id },
    designDurationInFrames: length,
    props: {},
  };

  const commands: Command[] = [];
  let slot: MotionClip | undefined;
  for (const track of project.tracks) {
    if (track.kind !== 'overlay' || track.locked) continue;
    const occupied = Object.values(project.clips)
      .filter((clip) => clip.trackId === track.id)
      .sort((a, b) => a.start - b.start);
    let start = startRequested;
    for (const other of occupied) {
      if (start + length <= other.start) break;
      start = Math.max(start, clipEnd(other));
    }
    if (start + length > MAX_FRAMES || (slot && slot.start <= start)) continue;
    slot = { ...baseClip, trackId: track.id, start };
    if (start === startRequested) break;
  }

  if (!slot) {
    const trackId = newId('trk');
    commands.push({ op: 'track.add', id: trackId, kind: 'overlay', name: 'Overlay' });
    slot = { ...baseClip, trackId };
  }

  const conflict = checkOccupancy({
    clips: { ...project.clips, [slot.id]: slot },
    transitions: project.transitions,
  });
  if (conflict) return null;

  commands.push({ op: 'clip.add', clip: slot });
  return { commands, clipId };
}

function canSplitAtPlayhead(project: Project | null, selection: string[], frame: number): boolean {
  if (!project) return false;
  return selection.some((id) => {
    const clip = project.clips[id];
    if (!clip) return false;
    const track = project.tracks.find((item) => item.id === clip.trackId);
    return !track?.locked && frame > clip.start && frame < clipEnd(clip);
  });
}

function hasDeletableSelection(project: Project | null, selection: string[]): boolean {
  if (!project) return false;
  return selection.some((id) => {
    const clip = project.clips[id];
    if (!clip) return false;
    const track = project.tracks.find((item) => item.id === clip.trackId);
    return !track?.locked;
  });
}

export function buildPaletteItems(): PaletteItem[] {
  const state = useEditor.getState();
  const { project, selection, canUndo, canRedo, previewProposal } = state;
  const exportJob = editor.exports?.useJob.getState().job ?? null;
  const frame = playhead.frame;
  const items: PaletteItem[] = [
    {
      id: 'action:undo',
      category: 'Actions',
      label: 'Undo',
      description: 'Revert the last edit batch.',
      keywords: ['history', 'revert', 'back'],
      shortcut: '⌘Z',
      disabled: !project || !canUndo,
      run: () => void useEditor.getState().undo(),
    },
    {
      id: 'action:redo',
      category: 'Actions',
      label: 'Redo',
      description: 'Reapply the last undone edit batch.',
      keywords: ['history', 'forward'],
      shortcut: '⌘⇧Z',
      disabled: !project || !canRedo,
      run: () => void useEditor.getState().redo(),
    },
    {
      id: 'action:toggle-play',
      category: 'Actions',
      label: playhead.playing ? 'Pause' : 'Play',
      description: 'Toggle playback in the preview player.',
      keywords: ['play', 'pause', 'playback', 'preview', 'transport'],
      shortcut: 'Space',
      disabled: !project,
      run: () => playhead.toggle(),
    },
    {
      id: 'action:split',
      category: 'Actions',
      label: 'Split selected clip at playhead',
      description: 'Cut selected clip(s) at the current frame.',
      keywords: ['cut', 'blade', 'razor', 'divide'],
      disabled: !canSplitAtPlayhead(project, selection, frame),
      run: () => split(),
    },
    {
      id: 'action:delete',
      category: 'Actions',
      label: 'Delete selected clip',
      description: 'Remove selected clip(s) from the timeline.',
      keywords: ['remove', 'trash', 'clear'],
      disabled: !hasDeletableSelection(project, selection),
      run: () => remove(),
    },
    {
      id: 'action:add-overlay-track',
      category: 'Actions',
      label: 'Add Overlay Track',
      description: 'Create a new overlay track for motion clips and visuals.',
      keywords: ['layer', 'track', 'new', 'motion'],
      disabled: !project,
      run: () => {
        void useEditor
          .getState()
          .dispatch([{ op: 'track.add', id: newId('trk'), kind: 'overlay', name: 'Overlay' }], 'Add track');
      },
    },
    {
      id: 'action:add-audio-track',
      category: 'Actions',
      label: 'Add Audio Track',
      description: 'Create a new track for music, voiceover or sound effects.',
      keywords: ['sound', 'music', 'track', 'new', 'voice'],
      disabled: !project,
      run: () => {
        void useEditor
          .getState()
          .dispatch([{ op: 'track.add', id: newId('trk'), kind: 'audio', name: 'Audio' }], 'Add track');
      },
    },
    {
      id: 'action:export',
      category: 'Actions',
      label: 'Export Video',
      description: 'Render the saved project as an MP4 file.',
      keywords: ['render', 'mp4', 'download', 'share'],
      disabled: !project || !!previewProposal || running(exportJob),
      run: () => {
        void editor.exportVideo();
      },
    },
    {
      id: 'action:jump-start',
      category: 'Actions',
      label: 'Jump to Start',
      description: 'Seek the playhead to frame 0.',
      keywords: ['beginning', 'home', 'seek', 'origin'],
      disabled: !project,
      run: () => playhead.seek(0),
    },
    {
      id: 'action:jump-end',
      category: 'Actions',
      label: 'Jump to End',
      description: 'Seek the playhead to the last frame of the project.',
      keywords: ['finish', 'outro', 'seek', 'last'],
      disabled: !project,
      run: () => {
        const current = useEditor.getState().project;
        if (current) playhead.seek(Math.max(0, projectDuration(current) - 1));
      },
    },
  ];

  for (const manifest of Object.values(TEMPLATE_CATALOG)) {
    items.push({
      id: `template:${manifest.id}`,
      category: 'Insert Template',
      label: `Insert ${manifest.name}`,
      description: manifest.description,
      keywords: [manifest.id, manifest.category, 'insert', 'add', 'clip', ...(manifest.tags ?? [])],
      disabled: !project,
      run: async () => {
        const current = useEditor.getState().project;
        if (!current) return;
        const plan = buildInsertTemplateCommands(current, manifest, playhead.frame);
        if (!plan) return;
        const result = await useEditor.getState().dispatch(plan.commands, `Add ${manifest.name}`);
        if (result.ok && useEditor.getState().project?.id === current.id) {
          useEditor.getState().select([plan.clipId]);
        }
      },
    });
  }

  for (const themeId of BRAND_THEME_IDS) {
    const theme = BRAND_THEMES[themeId];
    items.push({
      id: `theme:${theme.id}`,
      category: 'Brand Theme',
      label: theme.name,
      description: theme.description,
      keywords: ['theme', 'palette', 'color', 'colour', 'style', 'brand', theme.id],
      swatches: [theme.background, theme.text, theme.accent, theme.highlight],
      disabled: !project,
      run: () => {
        const current = useEditor.getState().project;
        if (!current) return;
        const commands = buildApplyThemeCommands(current, theme.id);
        if (commands.length === 0) return;
        void useEditor.getState().dispatch(commands, `Apply theme: ${theme.name}`);
      },
    });
  }

  if (project) {
    const markers = Object.values(project.markers).sort((a, b) => a.at - b.at);
    for (const marker of markers) {
      const time = formatMarkerTime(marker.at, project.fps);
      items.push({
        id: `marker:${marker.id}`,
        category: 'Markers',
        label: marker.label || `Marker at ${time}`,
        description: `Seek to ${time} (frame ${marker.at})`,
        keywords: ['marker', 'jump', 'seek', 'bookmark', time, `frame ${marker.at}`],
        run: () => playhead.seek(marker.at),
      });
    }
  }

  return items;
}

function fuzzyScore(needle: string, haystack: string): number {
  const q = needle.toLowerCase();
  const h = haystack.toLowerCase();
  if (!q) return 1;
  const directIndex = h.indexOf(q);
  if (directIndex === 0) return 120 - Math.min(40, h.length - q.length);
  if (directIndex > 0) {
    const boundary = /[\s:_\-/]/.test(h[directIndex - 1] ?? '');
    return (boundary ? 95 : 75) - Math.min(30, directIndex);
  }
  let qi = 0;
  let score = 0;
  let streak = 0;
  for (let hi = 0; hi < h.length && qi < q.length; hi++) {
    if (h[hi] === q[qi]) {
      streak++;
      score += 4 + streak * 2 + (hi === 0 || /[\s:_\-/]/.test(h[hi - 1] ?? '') ? 5 : 0);
      qi++;
    } else {
      streak = 0;
    }
  }
  return qi === q.length ? score : 0;
}

export function filterPaletteItems(items: readonly PaletteItem[], rawQuery: string): PaletteItem[] {
  const query = rawQuery.trim().toLowerCase();
  if (!query) return [...items];

  const terms = query.split(/\s+/).filter(Boolean);
  const scored: { item: PaletteItem; score: number; index: number }[] = [];

  for (const [index, item] of items.entries()) {
    const fields = [item.label, item.category, item.description ?? '', ...(item.keywords ?? [])];
    let total = 0;
    let matchedAll = true;
    for (const term of terms) {
      let best = 0;
      for (const [fieldIndex, text] of fields.entries()) {
        if (!text) continue;
        const base = fuzzyScore(term, text);
        const weighted = fieldIndex === 0 ? base * 1.4 : base;
        if (weighted > best) best = weighted;
      }
      if (best <= 0) {
        matchedAll = false;
        break;
      }
      total += best;
    }
    if (matchedAll) scored.push({ item, score: total, index });
  }

  scored.sort((a, b) => b.score - a.score || a.index - b.index);
  return scored.map((entry) => entry.item);
}
