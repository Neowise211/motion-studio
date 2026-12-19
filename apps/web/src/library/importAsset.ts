import { AssetSchema } from '@motion-studio/core';
import { useEditor } from '../state/store';

export async function importAsset(projectId: string, file: File) {
  const response = await fetch(`/api/projects/${projectId}/assets?name=${encodeURIComponent(file.name)}`, {
    method: 'POST',
    headers: { 'Content-Type': file.type || 'application/octet-stream' },
    body: file,
  });
  if (!response.ok) throw new Error(`Media import failed (${response.status}).`);
  const result = await response.json();
  const asset = AssetSchema.parse(result.asset);
  // Registration is a separate writer transaction. Wait for its SSE update before sending clip.add.
  await new Promise<void>((resolve, reject) => {
    const finish = (error?: string) => {
      clearTimeout(timeout);
      unsubscribe();
      if (error) reject(new Error(error));
      else resolve();
    };
    function check() {
      const project = useEditor.getState().project;
      if (project?.id !== projectId) finish('Project changed during import.');
      else if (project.revision >= result.revision && project.assets[asset.id]) finish();
    }
    const timeout = setTimeout(() => finish('Media uploaded, but the project did not refresh.'), 10000);
    const unsubscribe = useEditor.subscribe(check);
    check();
  });
  return asset;
}
