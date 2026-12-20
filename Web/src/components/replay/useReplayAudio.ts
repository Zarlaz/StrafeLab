import { useCallback, useEffect, useRef } from 'react';
import { api, MatchVoiceSegment } from '../../api/client';

export type VoiceSideFilter = 'all' | 'ct' | 't';

interface ActiveVoiceSource {
  src: AudioBufferSourceNode;
  gain: GainNode;
  speakerSteamId: string;
  side: number;
}

export function useReplayAudio(
  voiceEnabled: boolean,
  voiceSideFilter: VoiceSideFilter,
  mutedSpeakers: Set<string>,
  voiceVolume: number
) {
  const audioCtxRef = useRef<AudioContext | null>(null);
  const audioCacheRef = useRef<Map<number, AudioBuffer>>(new Map());
  const playedVoiceRef = useRef<Set<number>>(new Set());
  const activeSourcesRef = useRef<Set<ActiveVoiceSource>>(new Set());

  const stopEntry = useCallback((entry: ActiveVoiceSource) => {
    try {
      entry.src.stop();
      entry.src.disconnect();
      entry.gain.disconnect();
    } catch {
      // Already stopped
    }
    activeSourcesRef.current.delete(entry);
  }, []);

  const stopAllAudio = useCallback(() => {
    for (const entry of Array.from(activeSourcesRef.current)) {
      stopEntry(entry);
    }
  }, [stopEntry]);

  const resetPlayed = useCallback(() => {
    playedVoiceRef.current.clear();
    stopAllAudio();
  }, [stopAllAudio]);

  // Stop active audio whenever voice is disabled
  useEffect(() => {
    if (!voiceEnabled) stopAllAudio();
  }, [voiceEnabled, stopAllAudio]);

  // Immediately stop any currently playing voice clips that become muted or excluded by CT/T filter
  useEffect(() => {
    for (const entry of Array.from(activeSourcesRef.current)) {
      const blockedBySide =
        (voiceSideFilter === 'ct' && entry.side !== 3) ||
        (voiceSideFilter === 't' && entry.side !== 2);
      const blockedByMute = mutedSpeakers.has(entry.speakerSteamId);
      if (blockedBySide || blockedByMute) {
        stopEntry(entry);
      }
    }
  }, [voiceSideFilter, mutedSpeakers, stopEntry]);

  // Update gain in real time for currently playing voice clips when volume slider moves
  useEffect(() => {
    for (const entry of activeSourcesRef.current) {
      try {
        entry.gain.gain.value = voiceVolume;
      } catch {
        // Ignore
      }
    }
  }, [voiceVolume]);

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

        const entry: ActiveVoiceSource = {
          src,
          gain,
          speakerSteamId: seg.speakerSteamId,
          side: seg.side
        };
        activeSourcesRef.current.add(entry);
        src.onended = () => {
          activeSourcesRef.current.delete(entry);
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
