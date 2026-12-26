import fs from 'node:fs';
import path from 'node:path';

const SAMPLE_RATE = 22050;
const DURATION_SEC = 12;

// Pentatonic frequencies in Hz (C4, D4, E4, G4, A4, C5, D5, E5)
const SCALE = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25];

export function synthesizeTrackWav(songId, bpm = 100) {
  const numSamples = SAMPLE_RATE * DURATION_SEC;
  const dataSize = numSamples * 2; // 16-bit mono PCM
  const buffer = Buffer.alloc(44 + dataSize);

  // WAV Header
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16); // PCM chunk size
  buffer.writeUInt16LE(1, 20); // PCM format
  buffer.writeUInt16LE(1, 22); // Mono
  buffer.writeUInt32LE(SAMPLE_RATE, 24);
  buffer.writeUInt32LE(SAMPLE_RATE * 2, 28); // Byte rate
  buffer.writeUInt16LE(2, 32); // Block align
  buffer.writeUInt16LE(16, 34); // Bits per sample
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataSize, 40);

  const rootIdx = songId % SCALE.length;
  const f1 = SCALE[rootIdx];
  const f2 = SCALE[(rootIdx + 2) % SCALE.length];
  const f3 = SCALE[(rootIdx + 4) % SCALE.length];
  const beatHz = Math.max(1, bpm / 60);

  for (let i = 0; i < numSamples; i += 1) {
    const t = i / SAMPLE_RATE;
    const envelope = Math.min(1, t * 4) * Math.min(1, (DURATION_SEC - t) * 4);
    const pulse = 0.65 + 0.35 * Math.sin(2 * Math.PI * beatHz * t);
    const wave =
      0.45 * Math.sin(2 * Math.PI * f1 * t) +
      0.3 * Math.sin(2 * Math.PI * f2 * t) +
      0.25 * Math.sin(2 * Math.PI * f3 * t);
    const sample = Math.max(-1, Math.min(1, wave * pulse * envelope * 0.35));
    buffer.writeInt16LE(Math.round(sample * 32767), 44 + i * 2);
  }

  return buffer;
}

export function findLocalMp3Path(songId) {
  const mp3Path = path.resolve('public/assets/audio', `${songId}.mp3`);
  if (fs.existsSync(mp3Path)) {
    return mp3Path;
  }
  return null;
}
