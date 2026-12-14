import { useCallback, useEffect, useRef } from 'react';
import { api, MatchVoiceSegment } from '../../api/client';

export type VoiceSideFilter = 'all' | 'ct' | 't';

export function useReplayAudio(
  voiceEnabled: boolean,
  voiceSideFilter: VoiceSideFilter,
  mutedSpeakers: Set<string>,
  voiceVolume: number
) {
  const audioCtxRef = useRef<AudioContext | null>(null);
  const audioCacheRef = useRef<Map<number, AudioBuffer>>(new Map());
  const playedVoiceRef = useRef<Set<number>>(new Set());
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());

  const stopAllAudio = useCallback(() => {
    for (const src of activeSourcesRef.current) {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // Already stopped
      }
    }
    activeSourcesRef.current.clear();
  }, []);

  const resetPlayed = useCallback(() => {
    playedVoiceRef.current.clear();
    stopAllAudio();
  }, [stopAllAudio]);

  // Stop active audio whenever voice is disabled
  useEffect(() => {
    if (!voiceEnabled) stopAllAudio();
  }, [voiceEnabled, stopAllAudio]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      stopAllAudio();
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        audioCtxRef.current.close().catch(() => {});
      }
    };
  }, [stopAllAudio]);

  const playVoiceSegment = useCallback(
    async (seg: MatchVoiceSegment, force = false) => {
      if (!seg.hasAudio) return;
      if (!force) {
        if (!voiceEnabled) return;
        if (voiceSideFilter === 'ct' && seg.side !== 3) return;
        if (voiceSideFilter === 't' && seg.side !== 2) return;
        if (mutedSpeakers.has(seg.speakerSteamId)) return;
      }

      try {
        if (!audioCtxRef.current) audioCtxRef.current = new AudioContext();
        const ctx = audioCtxRef.current;
        if (ctx.state === 'suspended') await ctx.resume();

        let buffer = audioCacheRef.current.get(seg.id);
        if (!buffer) {
          const arr = await api.getVoiceAudioBuffer(seg.id);
          if (!arr) return;
          buffer = await ctx.decodeAudioData(arr);
          audioCacheRef.current.set(seg.id, buffer);
        }

        const src = ctx.createBufferSource();
        const gain = ctx.createGain();
        gain.gain.value = voiceVolume;
        src.buffer = buffer;
        src.connect(gain);
        gain.connect(ctx.destination);
        activeSourcesRef.current.add(src);
        src.onended = () => {
          activeSourcesRef.current.delete(src);
        };
        src.start();
      } catch {
        // Ignore audio decode/playback errors
      }
    },
    [voiceEnabled, voiceSideFilter, mutedSpeakers, voiceVolume]
  );

  return {
    playedVoiceRef,
    playVoiceSegment,
    stopAllAudio,
    resetPlayed
  };
}
