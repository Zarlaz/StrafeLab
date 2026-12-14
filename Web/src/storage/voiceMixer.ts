import { localDb } from './localDb';
import type { MatchVoiceSegment } from '../api/client';

function encodePcmWav(samples: Float32Array, sampleRate: number): Blob {
  const numSamples = samples.length;
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, numSamples * 2, true);

  let pos = 44;
  for (let i = 0; i < numSamples; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(pos, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    pos += 2;
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

export async function mixRoundVoiceToWavBlob(
  segments: MatchVoiceSegment[],
  side: 'all' | 'ct' | 't',
  mutedIds: string[]
): Promise<Blob | null> {
  const muted = new Set(mutedIds);
  const filtered = segments
    .filter((s) => {
      if (!s.hasAudio) return false;
      if (muted.has(s.speakerSteamId)) return false;
      if (side === 'ct' && s.side !== 3) return false;
      if (side === 't' && s.side !== 2) return false;
      return true;
    })
    .sort((a, b) => a.startTick - b.startTick);

  if (filtered.length === 0) return null;

  const sampleRate = 48000;
  const tempCtx = new AudioContext({ sampleRate });
  const decoded: { buffer: AudioBuffer; offsetSec: number }[] = [];
  const minTick = filtered[0].startTick;
  let totalSec = 0;

  try {
    for (const seg of filtered) {
      const blob = await localDb.getVoiceBlob(seg.id);
      if (!blob) continue;
      const arr = await blob.arrayBuffer();
      const buf = await tempCtx.decodeAudioData(arr);
      const offsetSec = Math.max(0, (seg.startTick - minTick) / 64);
      decoded.push({ buffer: buf, offsetSec });
      totalSec = Math.max(totalSec, offsetSec + buf.duration);
    }
  } finally {
    await tempCtx.close().catch(() => {});
  }

  if (decoded.length === 0 || totalSec <= 0) return null;

  const cappedSec = Math.min(totalSec, 180);
  const offline = new OfflineAudioContext(1, Math.ceil(cappedSec * sampleRate), sampleRate);
  for (const item of decoded) {
    const src = offline.createBufferSource();
    src.buffer = item.buffer;
    src.connect(offline.destination);
    src.start(item.offsetSec);
  }

  const rendered = await offline.startRendering();
  return encodePcmWav(rendered.getChannelData(0), sampleRate);
}
