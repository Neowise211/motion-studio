import { useEffect, useState } from 'react';
import { elevenLabsSettings, elevenLabsVoices, generateAudio, updateElevenLabsSettings } from '../api/client';
import { useEditor } from '../state/store';

export function GenerateAudio() {
  const project = useEditor((s) => s.project);
  const [kind, setKind] = useState<'speech' | 'sound' | 'music'>('speech');
  const [text, setText] = useState('');
  const [voiceId, setVoiceId] = useState('');
  const [duration, setDuration] = useState('5');
  const [voices, setVoices] = useState<{ voiceId: string; name: string }[]>([]);
  const [configured, setConfigured] = useState(false);
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  useEffect(() => {
    void elevenLabsSettings()
      .then((s) => setConfigured(s.configured))
      .catch(() => undefined);
  }, []);
  async function loadVoices() {
    try {
      const result = await elevenLabsVoices();
      setVoices(result.voices);
      if (!voiceId && result.voices[0]) setVoiceId(result.voices[0].voiceId);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not load voices.');
    }
  }
  async function saveKey() {
    setBusy(true);
    setMessage('');
    try {
      const result = await updateElevenLabsSettings(key || undefined);
      setConfigured(result.configured);
      setKey('');
      setMessage(result.configured ? 'Key configured.' : 'Key cleared.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not save key.');
    } finally {
      setBusy(false);
    }
  }
  async function generate() {
    if (!project || !text.trim()) return;
    setBusy(true);
    setMessage('');
    try {
      const asset = await generateAudio(
        project.id,
        kind === 'speech' ? { kind, text, voiceId } : { kind, prompt: text, duration: Number(duration) },
      );
      setMessage(`Generated ${asset.asset.name}.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Audio generation failed.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="generate-audio" aria-label="Generate audio">
      <h3>Generate audio</h3>
      <label>
        Type
        <select value={kind} onChange={(event) => setKind(event.target.value as typeof kind)}>
          <option value="speech">Speech</option>
          <option value="sound">Sound effect</option>
          <option value="music">Music</option>
        </select>
      </label>
      <label>
        {kind === 'speech' ? 'Text' : 'Prompt'}
        <textarea
          value={text}
          maxLength={5000}
          onChange={(event) => setText(event.target.value)}
          placeholder={kind === 'speech' ? 'What should be spoken?' : 'Describe the sound or music'}
        />
      </label>
      {kind === 'speech' && (
        <label>
          Voice
          <select
            value={voiceId}
            onFocus={() => {
              if (!voices.length) void loadVoices();
            }}
            onChange={(event) => setVoiceId(event.target.value)}
          >
            <option value="">Choose a voice</option>
            {voices.map((voice) => (
              <option key={voice.voiceId} value={voice.voiceId}>
                {voice.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {kind !== 'speech' && (
        <label>
          Duration (seconds)
          <input
            type="number"
            min="1"
            max="300"
            value={duration}
            onChange={(event) => setDuration(event.target.value)}
          />
        </label>
      )}
      <button
        type="button"
        disabled={!project || busy || !text.trim() || (kind === 'speech' && !voiceId)}
        onClick={() => void generate()}
      >
        {busy ? 'Generating…' : 'Generate'}
      </button>
      <details>
        <summary>ElevenLabs settings</summary>
        <label>
          API key{' '}
          <input
            type="password"
            value={key}
            onChange={(event) => setKey(event.target.value)}
            placeholder={configured ? 'Configured' : 'Paste key'}
            autoComplete="off"
          />
        </label>
        <button type="button" disabled={busy} onClick={() => void saveKey()}>
          {key ? 'Save key' : 'Clear key'}
        </button>
        <small>{configured ? 'Configured' : 'Not configured'}</small>
      </details>
      {message && <p role="status">{message}</p>}
    </section>
  );
}
