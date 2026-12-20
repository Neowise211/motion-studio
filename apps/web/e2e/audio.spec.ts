import { expect, test } from '@playwright/test';

// A one-second, 440 Hz PCM tone keeps this evidence deterministic and avoids real music.
function toneWav(): Buffer {
  const sampleRate = 8000;
  const samples = sampleRate;
  const data = Buffer.alloc(samples * 2);
  for (let i = 0; i < samples; i++)
    data.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 0x3000), i * 2);
  const wav = Buffer.alloc(44 + data.length);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(36 + data.length, 4);
  wav.write('WAVE', 8);
  wav.write('fmt ', 12);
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
  { name: 'audio desktop', width: 1440, height: 900 },
  { name: 'audio portrait', width: 430, height: 932 },
]) {
  test(sample.name, async ({ page }) => {
    const created = await page.request.post('/api/projects', {
      data: { name: 'Audio evidence', preset: '16:9' },
    });
    expect(created.ok()).toBe(true);
    const { project } = await created.json();
    await page.setViewportSize({ width: sample.width, height: sample.height });
    await page.goto(`/?project=${project.id}`);
    await expect(page.getByRole('button', { name: 'Import media' })).toBeEnabled();
    await page.locator('input[type="file"]').setInputFiles({
      name: 'test-tone.wav',
      mimeType: 'audio/wav',
      buffer: toneWav(),
    });
    await expect(page.getByRole('button', { name: 'test-tone.wav' }).first()).toBeVisible();
    const clip = page.locator('[data-clip][data-kind="audio"]');
    await expect(clip).toHaveCount(1);
    await clip.click();
    await expect(page.getByRole('heading', { name: 'Audio' })).toBeVisible();
    await expect(page.getByLabel('Volume')).toHaveValue('1');
    await page.getByLabel('Volume').fill('0.8');
    await page.getByLabel('Fade in (s)').fill('0.2');
    await page.getByLabel('Fade out (s)').fill('0.2');
    await expect(page.getByLabel('Fade in (s)')).toHaveValue('0.2');
    await page.screenshot({ path: `evidence/audio-${sample.width}x${sample.height}.png` });
  });
}
