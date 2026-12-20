import type { Preset } from '@motion-studio/core';
import { timelineMetadata } from '@motion-studio/motion';
import { type RefObject, useEffect, useRef, useState } from 'react';
import { ChatPanel } from '../chat/ChatPanel';
import { Inspector } from '../inspector/Inspector';
import { Library } from '../library/Library';
import { Preview } from '../player/Preview';
import { dispatchCycleGuides } from '../player/PreviewOverlays';
import { editor, playhead, useEditor } from '../state/store';
import { Timeline } from '../timeline/Timeline';
import { Export } from './Export';
import { SHORTCUT_GROUPS, useShortcuts } from './useShortcuts';

function ShortcutsHelp({ dialogRef }: { dialogRef: RefObject<HTMLDialogElement | null> }) {
  return (
    <dialog
      ref={dialogRef}
      className="ms-dialog ms-shortcuts-dialog"
      aria-labelledby="ms-shortcuts-title"
      onClick={(event) => {
        if (event.target === dialogRef.current) dialogRef.current?.close();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') dialogRef.current?.close();
      }}
    >
      <div className="ms-shortcuts-header">
        <h2 id="ms-shortcuts-title">Keyboard shortcuts</h2>
        <button type="button" onClick={() => dialogRef.current?.close()}>
          Close
        </button>
      </div>
      <div className="ms-shortcuts-grid">
        {SHORTCUT_GROUPS.map((group) => (
          <section key={group.title} className="ms-shortcuts-group">
            <h3>{group.title}</h3>
            <div className="ms-shortcuts-list">
              {group.items.map((item) => (
                <div key={item.keys} className="ms-shortcuts-row">
                  <kbd>{item.keys}</kbd>
                  <span>{item.label}</span>
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
    </dialog>
  );
}

function NewProject() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [preset, setPreset] = useState<Preset>('16:9');
  const [busy, setBusy] = useState(false);
  return (
    <>
      <button
        type="button"
        className="ms-new"
        aria-label="New project"
        disabled={busy}
        onClick={() => dialog.current?.showModal()}
      >
        ＋ New<span> project</span>
      </button>
      <dialog ref={dialog} className="ms-dialog" aria-labelledby="ms-create">
        <form
          onSubmit={async (event) => {
            event.preventDefault();
            const name = String(new FormData(event.currentTarget).get('name')).trim();
            if (!name) return;
            dialog.current?.close();
            setBusy(true);
            await editor.createBlank(name, preset);
            setBusy(false);
          }}
        >
          <h2 id="ms-create">New project</h2>
          <label>
            Project name
            <input required pattern=".*\S.*" maxLength={100} name="name" defaultValue="Untitled" />
          </label>
          <fieldset>
            <legend>Canvas</legend>
            {(['16:9', '9:16'] as const).map((value) => (
              <label key={value}>
                <input
                  type="radio"
                  name="preset"
                  value={value}
                  checked={preset === value}
                  onChange={() => setPreset(value)}
                />
                {value} · {value === '16:9' ? 'Landscape' : 'Portrait'}
              </label>
            ))}
          </fieldset>
          <footer>
            <button type="button" onClick={() => dialog.current?.close()}>
              Cancel
            </button>
            <button type="submit" className="ms-primary">
              Create project
            </button>
          </footer>
        </form>
      </dialog>
    </>
  );
}

export function App() {
  const project = useEditor((s) => s.project);
  const canUndo = useEditor((s) => s.canUndo);
  const canRedo = useEditor((s) => s.canRedo);
  const error = useEditor((s) => s.error);
  const [projects, setProjects] = useState<{ id: string; name: string }[]>([]);
  const helpDialogRef = useRef<HTMLDialogElement>(null);
  useShortcuts({
    onTogglePlay: () => playhead.toggle(),
    onPause: () => {
      if (playhead.playing) playhead.toggle();
    },
    onStepFrames: (delta) => {
      if (playhead.playing) playhead.toggle();
      playhead.seek(playhead.frame + delta);
    },
    onJumpStart: () => {
      if (playhead.playing) playhead.toggle();
      playhead.seek(0);
    },
    onJumpEnd: () => {
      const active = useEditor.getState().previewProject ?? useEditor.getState().project;
      if (!active) return;
      if (playhead.playing) playhead.toggle();
      playhead.seek(timelineMetadata(active).durationInFrames - 1);
    },
    onShuttleBack: () => {
      if (playhead.playing) playhead.toggle();
      playhead.seek(playhead.frame - 15);
    },
    onShuttleForward: () => {
      if (!playhead.playing) playhead.toggle();
      else playhead.seek(playhead.frame + 15);
    },
    onCycleGuides: dispatchCycleGuides,
    onUndo: () => {
      const { canUndo, undo } = useEditor.getState();
      if (canUndo) void undo();
    },
    onRedo: () => {
      const { canRedo, redo } = useEditor.getState();
      if (canRedo) void redo();
    },
    onToggleHelp: () => {
      const dialog = helpDialogRef.current;
      if (!dialog) return;
      if (dialog.open) dialog.close();
      else dialog.showModal();
    },
    onCloseHelp: () => helpDialogRef.current?.close(),
    isHelpOpen: () => Boolean(helpDialogRef.current?.open),
    shouldDeferK: () => {
      if (playhead.playing) return false;
      const { project: current, selection } = useEditor.getState();
      const clip = current && selection.length === 1 ? current.clips[selection[0] ?? ''] : undefined;
      return Boolean(clip && !current?.tracks.find((t) => t.id === clip.trackId)?.locked);
    },
  });
  useEffect(() => {
    void editor.start(setProjects);
    return () => {
      editor.stop();
    };
  }, []);
  const id = project?.id;
  const name = project?.name;
  useEffect(() => {
    if (id && name) setProjects((list) => [...list.filter((item) => item.id !== id), { id, name }]);
  }, [id, name]);
  return (
    <div className="app" data-testid="app">
      <header className="app-header">
        <strong>
          <svg width="25" height="24" viewBox="0 0 25 24" aria-hidden="true">
            <path fill="currentColor" d="M0 21 7 3h5L5 21zm8 0 7-18h5l-7 18zm8 0 5-13 4 13z" />
          </svg>
          Motion Studio
        </strong>
        <select
          aria-label="Project"
          value={id ?? ''}
          disabled={!project}
          onChange={(event) => void editor.open(event.target.value)}
        >
          {!project && <option value="">Open project</option>}
          {projects.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
        {project && (
          <span className="ms-stats" data-testid="project-summary">
            {project.preset} · {project.fps} fps · {Object.keys(project.clips).length} clips
          </span>
        )}
        <div className="ms-history">
          <button
            type="button"
            aria-label="Undo"
            title="Undo (Ctrl/⌘ Z)"
            disabled={!canUndo}
            onClick={() => void useEditor.getState().undo()}
          >
            ↶
          </button>
          <button
            type="button"
            aria-label="Redo"
            title="Redo (Ctrl/⌘ Shift Z)"
            disabled={!canRedo}
            onClick={() => void useEditor.getState().redo()}
          >
            ↷
          </button>
        </div>
        <NewProject />
        <Export />
      </header>
      <aside className="app-library">
        <Library />
      </aside>
      <main className="app-preview">
        <Preview />
      </main>
      <aside className="app-inspector">
        <Inspector />
      </aside>
      <aside className="app-chat">
        <ChatPanel />
      </aside>
      <section className="app-timeline">
        <Timeline />
      </section>
      <ShortcutsHelp dialogRef={helpDialogRef} />
      {error && (
        <div className="ms-toast" role="alert">
          {error}
          {!project && (
            <button type="button" onClick={() => void editor.start(setProjects)}>
              Retry
            </button>
          )}
          <button type="button" aria-label="Dismiss error" onClick={editor.dismiss}>
            ×
          </button>
        </div>
      )}
    </div>
  );
}
