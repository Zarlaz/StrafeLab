import { Headphones, Volume2, VolumeX } from 'lucide-react';
import { ReplayBlindEvent, ReplayPlayerState, MatchVoiceSegment, shortWeaponTag } from '../../api/client';
import type { VoiceSideFilter } from './useReplayAudio';

interface Props {
  players: ReplayPlayerState[];
  tick: number;
  voices: MatchVoiceSegment[];
  blinds: ReplayBlindEvent[];
  followedSteamId: string | null;
  onToggleFollow: (steamId: string, name: string) => void;
  voiceSideFilter: VoiceSideFilter;
  mutedSpeakers: Set<string>;
  onToggleMuteSpeaker: (steamId: string) => void;
  onSetVoiceSideFilter: (side: VoiceSideFilter) => void;
  compact?: boolean;
}

function getUtilBadges(mask: number) {
  const badges: { tag: string; cls: string }[] = [];
  if (mask & 64) badges.push({ tag: 'C4', cls: 'bg-red-600 text-white' });
  if (mask & 32) badges.push({ tag: 'K', cls: 'bg-sky-500 text-slate-950' });
  if (mask & 1) badges.push({ tag: 'S', cls: 'bg-slate-400 text-slate-950' });
  if (mask & 2) badges.push({ tag: 'F', cls: 'bg-sky-100 text-slate-950' });
  if (mask & 4) badges.push({ tag: 'F', cls: 'bg-sky-100 text-slate-950' });
  if (mask & 8) badges.push({ tag: 'M', cls: 'bg-orange-500 text-white' });
  if (mask & 16) badges.push({ tag: 'H', cls: 'bg-red-500 text-white' });
  return badges;
}

export default function ReplayRosterStrip({
  players,
  tick,
  voices,
  blinds,
  followedSteamId,
  onToggleFollow,
  voiceSideFilter,
  mutedSpeakers,
  onToggleMuteSpeaker,
  onSetVoiceSideFilter,
  compact = false
}: Props) {
  const cts = players.filter((p) => p.side === 3).slice(0, 5);
  const ts = players.filter((p) => p.side === 2).slice(0, 5);

  const renderTeam = (team: ReplayPlayerState[], label: string, isCt: boolean, startSlot: number) => {
    const sideKey: VoiceSideFilter = isCt ? 'ct' : 't';
    const isSideSolo = voiceSideFilter === sideKey;
    const isSideMutedOut = (isCt && voiceSideFilter === 't') || (!isCt && voiceSideFilter === 'ct');

    return (
      <div className="space-y-1">
        <div className={`flex items-center justify-between gap-1 px-1 text-[10px] font-bold uppercase tracking-wider ${isCt ? 'text-sky-400' : 'text-amber-400'}`}>
          <span>{label}</span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onSetVoiceSideFilter(isSideSolo ? 'all' : sideKey)}
              title={isSideSolo ? 'Listening to this side only (click to hear All)' : `Listen to ${isCt ? 'CT' : 'T'} voice comms only`}
              className={`flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase transition ${
                isSideSolo
                  ? isCt
                    ? 'bg-sky-500 text-slate-950'
                    : 'bg-amber-500 text-slate-950'
                  : isSideMutedOut
                    ? 'bg-slate-900 text-slate-600 hover:text-slate-300'
                    : 'bg-slate-800/80 text-slate-400 hover:bg-slate-700 hover:text-white'
              }`}
            >
              <Headphones className="h-2.5 w-2.5" />
              {isSideSolo ? 'Only' : isCt ? 'CT' : 'T'}
            </button>
            <span>{team.filter((p) => p.isAlive).length} Alive</span>
          </div>
        </div>

        <div className={compact ? 'grid grid-cols-1 gap-1 sm:grid-cols-2' : 'space-y-1'}>
          {team.map((p, idx) => {
            const slot = (startSlot + idx) % 10;
            const isMuted = mutedSpeakers.has(p.steamId);
            const isAudible = !isMuted && !isSideMutedOut;
            const isTalking =
              isAudible &&
              voices.some((vs) => vs.speakerSteamId === p.steamId && tick >= vs.startTick && tick <= vs.endTick);
            const isBlind = p.isAlive && blinds.some((b) => b.victimSteamId === p.steamId && tick >= b.startTick && tick <= b.endTick);
            const isFol = followedSteamId === p.steamId;
            const badges = p.isAlive ? getUtilBadges(p.utilityMask) : [];

            return (
              <div
                key={p.steamId}
                role="button"
                tabIndex={0}
                onClick={() => onToggleFollow(p.steamId, p.name)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onToggleFollow(p.steamId, p.name);
                  }
                }}
                className={`relative w-full cursor-pointer overflow-hidden rounded-lg border px-2 py-1.5 text-left transition ${
                  !p.isAlive
                    ? 'border-slate-800/60 bg-slate-950/40 opacity-55'
                    : isFol
                      ? 'border-yellow-400 bg-slate-900 ring-1 ring-yellow-400/40'
                      : isTalking
                        ? 'border-emerald-400 bg-slate-900/90'
                        : 'border-slate-800 bg-slate-950/80 hover:border-slate-700 hover:bg-slate-900'
                }`}
              >
                {/* Subtle HP Fill Bar along bottom */}
                {p.isAlive && (
                  <div
                    className={`absolute bottom-0 left-0 h-0.5 transition-all duration-100 ${isCt ? 'bg-sky-400' : 'bg-amber-400'}`}
                    style={{ width: `${Math.max(0, Math.min(100, p.health))}%` }}
                  />
                )}

                <div className="flex items-center justify-between gap-1.5 text-[11px]">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span
                      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[9px] font-extrabold ${
                        isCt ? 'bg-sky-500/25 text-sky-300' : 'bg-amber-500/25 text-amber-300'
                      }`}
                    >
                      {slot}
                    </span>
                    <span className={`truncate font-semibold ${isMuted ? 'text-slate-400 line-through' : 'text-white'}`}>
                      {isTalking ? '🔊 ' : ''}
                      {p.name}
                    </span>
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleMuteSpeaker(p.steamId);
                      }}
                      title={isMuted ? `Unmute ${p.name}` : `Mute ${p.name}`}
                      className={`rounded p-0.5 transition ${
                        isMuted
                          ? 'bg-red-500/20 text-red-400 hover:bg-red-500/30'
                          : isTalking
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : isSideMutedOut
                              ? 'text-slate-600 hover:text-slate-300'
                              : 'text-slate-500 hover:bg-slate-800 hover:text-slate-200'
                      }`}
                    >
                      {isMuted ? <VolumeX className="h-3 w-3" /> : <Volume2 className="h-3 w-3" />}
                    </button>
                    <span
                      className={`w-7 text-right font-mono text-[10px] font-bold ${
                        !p.isAlive ? 'text-slate-500' : isBlind ? 'text-white' : p.health <= 25 ? 'text-red-400' : 'text-slate-200'
                      }`}
                    >
                      {!p.isAlive ? 'DEAD' : isBlind ? '☀' : `${p.health}`}
                    </span>
                  </div>
                </div>

                {p.isAlive && (
                  <div className="mt-1 flex items-center justify-between gap-1">
                    <span className="font-mono text-[10px] text-slate-400">{shortWeaponTag(p.activeWeapon) || '—'}</span>
                    <div className="flex items-center gap-0.5">
                      {badges.map((b, bIdx) => (
                        <span key={bIdx} className={`rounded px-1 py-0 text-[8.5px] font-bold leading-3.5 ${b.cls}`}>
                          {b.tag}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-3">
      {renderTeam(cts, 'Counter-Terrorists', true, 1)}
      {renderTeam(ts, 'Terrorists', false, 6)}
    </div>
  );
}
