import { expect, test } from '@playwright/test';

// A synthetic chirp with four decaying bursts, so the waveform shows beats. Never real music.
function burstsWav(): Buffer {
  const sampleRate = 8000;
  const samples = sampleRate * 4;
  const data = Buffer.alloc(samples * 2);
  for (let i = 0; i < samples; i++) {
    const t = i / sampleRate;
    const envelope = Math.exp(-6 * ((t + 0.75) % 1));
    const phase = 2 * Math.PI * (200 * t + 150 * t * t);
    data.writeInt16LE(Math.round(Math.sin(phase) * envelope * 0x6000), i * 2);
  }
  const wav = Buffer.alloc(44 + data.length);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(36 + data.length, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(sampleRate, 24);
  wav.writeUInt32LE(sampleRate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(data.length, 40);
  data.copy(wav, 44);
  return wav;
}

for (const sample of [
  { name: 'waveform desktop', width: 1440, height: 900 },
  { name: 'waveform portrait', width: 430, height: 932 },
]) {
  test(sample.name, async ({ page }) => {
    const created = await page.request.post('/api/projects', { data: { name: 'Waveform', preset: '16:9' } });
    const { project } = await created.json();
    await page.setViewportSize({ width: sample.width, height: sample.height });
    await page.goto(`/?project=${project.id}`);
    await expect(page.getByRole('button', { name: 'Import media' })).toBeEnabled();
    await page.locator('input[type="file"]').setInputFiles({
      name: 'bursts.wav',
      mimeType: 'audio/wav',
      buffer: burstsWav(),
    });
    await expect(page.getByRole('button', { name: 'bursts.wav' }).first()).toBeVisible();
    const clip = page.locator('[data-clip][data-kind="audio"]');
    await expect(clip).toHaveCount(1);
    await expect(clip.locator('canvas.tl-wave')).toBeVisible();
    await page.screenshot({ path: `../../evidence/waveform-${sample.width}x${sample.height}.png` });
  });
}
