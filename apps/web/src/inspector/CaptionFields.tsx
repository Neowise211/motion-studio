import {
  buildImportSubtitlesCommands,
  type CaptionClip,
  type Command,
  clipEnd,
  exportSrt,
  exportVtt,
  materializeProps,
  newId,
  type Project,
  parseSubtitles,
  TEMPLATE_CATALOG,
} from '@motion-studio/core';
import { type ChangeEvent, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useEditor } from '../state/store';

type CaptionCardStyle = 'karaoke' | 'pill' | 'editorial' | 'kineticPop';
type CaptionCardPosition = 'bottom' | 'center' | 'top';

const STYLE_LABELS: Record<CaptionCardStyle, string> = {
  karaoke: 'Karaoke',
  pill: 'Pill',
  editorial: 'Editorial',
  kineticPop: 'Kinetic pop',
};

const POSITION_LABELS: Record<CaptionCardPosition, string> = {
  bottom: 'Bottom',
  center: 'Center',
  top: 'Top',
};

function findFreeOverlayTrackId(project: Project, start: number, length: number): string | undefined {
  const end = start + length;
  for (const track of project.tracks) {
    if (track.kind !== 'overlay' || track.locked) continue;
    const overlaps = Object.values(project.clips).some(
      (existing) => existing.trackId === track.id && existing.start < end && clipEnd(existing) > start,
    );
    if (!overlaps) return track.id;
  }
  return undefined;
}

function downloadText(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export function CaptionFields({ project, clip }: { project: Project; clip: CaptionClip }) {
  const idPrefix = useId();
  const [draft, setDraft] = useState(clip.text);
  const [preset, setPreset] = useState<CaptionCardStyle>('karaoke');
  const [position, setPosition] = useState<CaptionCardPosition>('bottom');
  const [importText, setImportText] = useState('');
  const [replaceExisting, setReplaceExisting] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  const pendingRef = useRef<string | undefined>(undefined);
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const clipId = clip.id;
  const projectId = project.id;

  useEffect(() => {
    setDraft(clip.text);
  }, [clip.text]);

  const sendText = useCallback(
    async (text: string) => {
      const editor = useEditor.getState();
      const current = editor.project?.clips[clipId];
      if (editor.project?.id !== projectId || current?.kind !== 'caption') return;
      if (current.text === text) return;
      await editor.dispatch([{ op: 'caption.text', id: clipId, text }], 'Edit caption');
    },
    [clipId, projectId],
  );

  const flush = useCallback(() => {
    clearTimeout(timerRef.current);
    const next = pendingRef.current;
    pendingRef.current = undefined;
    if (next !== undefined) void sendText(next);
  }, [sendText]);

  useEffect(() => flush, [flush]);

  const parsedCues = useMemo(
    () => (importText.trim() ? parseSubtitles(importText, project.fps) : []),
    [importText, project.fps],
  );

  const hasCaptions = useMemo(() => {
    const captionTracks = new Set(project.tracks.filter((t) => t.kind === 'caption').map((t) => t.id));
    return Object.values(project.clips).some((c) => c.kind === 'caption' && captionTracks.has(c.trackId));
  }, [project.clips, project.tracks]);

  async function handleConvert() {
    clearTimeout(timerRef.current);
    pendingRef.current = undefined;
    const editor = useEditor.getState();
    const currentProject = editor.project;
    if (!currentProject || currentProject.id !== projectId) return;
    const manifest = TEMPLATE_CATALOG.captionCard;
    if (!manifest) return;

    const commands: Command[] = [];
    let targetTrackId = findFreeOverlayTrackId(currentProject, clip.start, clip.length);
    if (!targetTrackId) {
      targetTrackId = newId('trk');
      commands.push({
        op: 'track.add',
        id: targetTrackId,
        kind: 'overlay',
        name: 'Styled Captions',
      });
    }

    const newClipId = newId('clip');
    commands.push({ op: 'clip.remove', id: clip.id });
    commands.push({
      op: 'clip.add',
      clip: {
        id: newClipId,
        trackId: targetTrackId,
        kind: 'motion',
        start: clip.start,
        length: clip.length,
        in: 0,
        designDurationInFrames: clip.length,
        component: { type: 'template', id: 'captionCard' },
        props: materializeProps(manifest.fields, {
          text: draft,
          style: preset,
          position,
        }),
        values: { ...clip.values },
        keys: {},
      },
    });

    const result = await editor.dispatch(commands, 'Convert caption to card');
    if (result.ok) {
      editor.select([newClipId]);
      setStatus(`Converted to ${STYLE_LABELS[preset]} caption card.`);
    } else {
      setStatus(result.error ?? 'Could not convert caption.');
    }
  }

  function handleExport(format: 'srt' | 'vtt') {
    const content = format === 'srt' ? exportSrt(project) : exportVtt(project);
    const mime = format === 'srt' ? 'application/x-subrip;charset=utf-8' : 'text/vtt;charset=utf-8';
    downloadText(`captions.${format}`, content, mime);
    setStatus(`Exported captions.${format}.`);
  }

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    const content = await file.text();
    setImportText(content);
    setStatus(`Loaded ${file.name}.`);
    event.target.value = '';
  }

  async function handleImport() {
    const commands = buildImportSubtitlesCommands(project, importText, {
      fps: project.fps,
      replaceExisting,
    });
    if (commands.length === 0) {
      setStatus('No valid SRT or WebVTT cues found.');
      return;
    }
    const result = await useEditor.getState().dispatch(commands, 'Import subtitles');
    if (result.ok) {
      setStatus(`Imported ${parsedCues.length} caption${parsedCues.length === 1 ? '' : 's'}.`);
      setImportText('');
    } else {
      setStatus(result.error ?? 'Could not import subtitles.');
    }
  }

  return (
    <div className="motion-caption-tools">
      <div className="motion-fields">
        <label htmlFor={`${idPrefix}-text`}>
          <span>Caption text</span>
          <textarea
            id={`${idPrefix}-text`}
            rows={3}
            maxLength={500}
            value={draft}
            onChange={(event) => {
              const next = event.target.value;
              setDraft(next);
              pendingRef.current = next;
              clearTimeout(timerRef.current);
              timerRef.current = setTimeout(flush, 300);
            }}
            onBlur={flush}
          />
        </label>
      </div>

      <h3>Styled caption card</h3>
      <div className="motion-fields">
        <div className="motion-caption-row">
          <label htmlFor={`${idPrefix}-style`}>
            <span>Style</span>
            <select
              id={`${idPrefix}-style`}
              value={preset}
              onChange={(event) => setPreset(event.target.value as CaptionCardStyle)}
            >
              {(Object.keys(STYLE_LABELS) as CaptionCardStyle[]).map((key) => (
                <option key={key} value={key}>
                  {STYLE_LABELS[key]}
                </option>
              ))}
            </select>
          </label>
          <label htmlFor={`${idPrefix}-position`}>
            <span>Position</span>
            <select
              id={`${idPrefix}-position`}
              value={position}
              onChange={(event) => setPosition(event.target.value as CaptionCardPosition)}
            >
              {(Object.keys(POSITION_LABELS) as CaptionCardPosition[]).map((key) => (
                <option key={key} value={key}>
                  {POSITION_LABELS[key]}
                </option>
              ))}
            </select>
          </label>
        </div>
        <button type="button" className="motion-caption-btn primary" onClick={() => void handleConvert()}>
          Convert to Caption Card
        </button>
      </div>

      <h3>Subtitles (.srt / .vtt)</h3>
      <div className="motion-fields">
        <div className="motion-caption-row">
          <button
            type="button"
            className="motion-caption-btn"
            disabled={!hasCaptions}
            onClick={() => handleExport('srt')}
          >
            Export .srt
          </button>
          <button
            type="button"
            className="motion-caption-btn"
            disabled={!hasCaptions}
            onClick={() => handleExport('vtt')}
          >
            Export .vtt
          </button>
        </div>

        <label htmlFor={`${idPrefix}-file`}>
          <span>Load subtitle file</span>
          <input
            id={`${idPrefix}-file`}
            type="file"
            accept=".srt,.vtt,text/vtt,text/plain"
            onChange={(event) => void handleFileChange(event)}
          />
        </label>

        <label htmlFor={`${idPrefix}-import`}>
          <span>Import SRT / VTT</span>
          <textarea
            id={`${idPrefix}-import`}
            rows={4}
            placeholder={'1\n00:00:00,000 --> 00:00:02,000\nHello world'}
            value={importText}
            onChange={(event) => setImportText(event.target.value)}
          />
        </label>

        <label className="motion-caption-check">
          <input
            type="checkbox"
            checked={replaceExisting}
            onChange={(event) => setReplaceExisting(event.target.checked)}
          />
          <span>Replace existing captions</span>
        </label>

        {importText.trim() && (
          <p className="motion-field-help">
            {parsedCues.length} cue{parsedCues.length === 1 ? '' : 's'} ready to import
          </p>
        )}

        <button
          type="button"
          className="motion-caption-btn"
          disabled={parsedCues.length === 0}
          onClick={() => void handleImport()}
        >
          Import subtitles
        </button>

        {status && (
          <p role="status" className="motion-field-help">
            {status}
          </p>
        )}
      </div>
    </div>
  );
}
