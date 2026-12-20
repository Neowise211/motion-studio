import { useEffect, useState } from 'react';
import { appSettings, generateImage, type ImageSize, imageModels, updateImageModel } from '../api/client';
import { useEditor } from '../state/store';

const sizes: { value: ImageSize; label: string }[] = [
  { value: '1024x1024', label: 'Square 1024×1024' },
  { value: '1024x1536', label: 'Portrait 1024×1536' },
  { value: '1536x1024', label: 'Landscape 1536×1024' },
  { value: 'auto', label: 'Auto' },
];

/** Generate an image on the configured OpenAI-compatible endpoint; the result lands in the library. */
export function GenerateImage() {
  const project = useEditor((s) => s.project);
  const [prompt, setPrompt] = useState('');
  const [size, setSize] = useState<ImageSize>('1024x1024');
  const [model, setModel] = useState('');
  const [models, setModels] = useState<string[]>([]);
  const [configured, setConfigured] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  useEffect(() => {
    void appSettings()
      .then((s) => {
        setModel(s.imageModel ?? '');
        setConfigured(s.endpointConfigured);
      })
      .catch(() => undefined);
  }, []);
  async function loadModels() {
    try {
      const result = await imageModels();
      setModels(result.models);
      setConfigured(result.configured);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not load image models.');
    }
  }
  async function chooseModel(value: string) {
    setModel(value);
    try {
      await updateImageModel(value || null);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not save the image model.');
    }
  }
  async function generate() {
    if (!project || !prompt.trim()) return;
    setBusy(true);
    setMessage('Generating image… this can take up to two minutes.');
    try {
      const result = await generateImage(project.id, { prompt, size });
      setMessage(`Added ${result.asset.name} to the library.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Image generation failed.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="generate-image" aria-label="Generate image">
      <h3>Generate image</h3>
      <label>
        Prompt
        <textarea
          value={prompt}
          maxLength={4000}
          onChange={(event) => setPrompt(event.target.value)}
          placeholder="Describe the image"
        />
      </label>
      <label>
        Size
        <select value={size} onChange={(event) => setSize(event.target.value as ImageSize)}>
          {sizes.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>
      </label>
      <label>
        Image model
        <select
          value={model}
          onFocus={() => {
            if (!models.length) void loadModels();
          }}
          onChange={(event) => void chooseModel(event.target.value)}
        >
          <option value="">Endpoint default</option>
          {model && !models.includes(model) && <option value={model}>{model}</option>}
          {models.map((id) => (
            <option key={id} value={id}>
              {id}
            </option>
          ))}
        </select>
      </label>
      {!configured && (
        <small>Set MOTION_OPENAI_BASE_URL and MOTION_OPENAI_API_KEY (or config.json) to enable images.</small>
      )}
      <button type="button" disabled={!project || busy || !prompt.trim()} onClick={() => void generate()}>
        {busy ? 'Generating…' : 'Generate image'}
      </button>
      {message && <p role="status">{message}</p>}
    </section>
  );
}
