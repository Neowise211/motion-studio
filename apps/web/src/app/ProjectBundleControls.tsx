import { ProjectSchema } from '@motion-studio/core';
import { useRef, useState } from 'react';
import { editor, useEditor } from '../state/store';

const MAX_BUNDLE_BYTES = 512 * 1024;

function parseDownloadFilename(header: string | null, fallbackName: string): string {
  const match = /filename="([^"]+)"/.exec(header ?? '');
  if (match?.[1]) return match[1];
  const slug = fallbackName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return `${slug || 'project'}.motion.json`;
}

export function ProjectBundleControls() {
  const project = useEditor((state) => state.project);
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<'export' | 'import' | null>(null);

  async function handleExport() {
    if (!project || busy) return;
    setBusy('export');
    try {
      const response = await fetch(`/api/projects/${encodeURIComponent(project.id)}/bundle`);
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
        throw new Error(body?.error?.message ?? `Export failed (HTTP ${response.status})`);
      }
      const blob = await response.blob();
      const filename = parseDownloadFilename(response.headers.get('Content-Disposition'), project.name);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.append(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (error) {
      useEditor.setState({ error: error instanceof Error ? error.message : String(error) });
    } finally {
      setBusy(null);
    }
  }

  async function handleImport(file: File | undefined) {
    if (!file || busy) return;
    setBusy('import');
    try {
      if (file.size > MAX_BUNDLE_BYTES) {
        throw new Error('Project bundle exceeds the 512 KiB size limit.');
      }
      const text = await file.text();
      let payload: unknown;
      try {
        payload = JSON.parse(text);
      } catch {
        throw new Error('Selected file is not valid JSON.');
      }
      const response = await fetch('/api/projects/import-bundle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
        throw new Error(body?.error?.message ?? `Import failed (HTTP ${response.status})`);
      }
      const result = (await response.json()) as { project: unknown; warnings?: string[] };
      const imported = ProjectSchema.parse(result.project);
      await editor.open(imported.id);
    } catch (error) {
      useEditor.setState({ error: error instanceof Error ? error.message : String(error) });
    } finally {
      if (inputRef.current) inputRef.current.value = '';
      setBusy(null);
    }
  }

  return (
    <>
      <button
        type="button"
        aria-label="Export JSON"
        disabled={!project || busy !== null}
        title="Download a portable .motion.json project bundle"
        onClick={() => void handleExport()}
      >
        Export JSON
      </button>
      <button
        type="button"
        aria-label="Import JSON"
        disabled={busy !== null}
        title="Import a portable .motion.json project bundle as a new project"
        onClick={() => inputRef.current?.click()}
      >
        Import JSON
      </button>
      <input
        ref={inputRef}
        type="file"
        accept=".json,.motion.json,application/json"
        aria-label="Import project JSON file"
        style={{ display: 'none' }}
        onChange={(event) => void handleImport(event.currentTarget.files?.[0])}
      />
    </>
  );
}
