import { spawn } from 'node:child_process';
import { FPS, LengthSchema } from '@motion-studio/core';
import { invalid } from '../http/errors';

export function probe(path: string): Promise<number> {
  return new Promise((resolve, reject) => {
    // Restrict demuxers to self-contained media. Never follow playlists or network URLs.
    const child = spawn(
      'ffprobe',
      [
        '-v',
        'error',
        '-protocol_whitelist',
        'file',
        '-format_whitelist',
        'mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,avi,mp3,wav,flac,ogg,aac,aiff,mpeg,mpegts,asf,flv',
        '-show_entries',
        'format=duration',
        '-of',
        'default=noprint_wrappers=1:nokey=1',
        path,
      ],
      { windowsHide: true, timeout: 30000, stdio: ['ignore', 'pipe', 'ignore'] },
    );
    let output = '';
    child.stdout.setEncoding('utf8').on('data', (chunk) => {
      output += chunk;
    });
    child.once('error', () => reject(invalid('Install ffprobe on PATH to import video or audio.', 422)));
    child.once('close', (code) => {
      const frames = LengthSchema.safeParse(Math.floor(Number(output.trim()) * FPS));
      if (code !== 0 || !frames.success)
        reject(invalid('ffprobe could not determine a supported media duration.', 422));
      else resolve(frames.data);
    });
  });
}
