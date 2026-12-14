import { ReplayBlindEvent, ReplayPlayerState, MatchVoiceSegment, shortWeaponTag } from '../../api/client';

interface Props {
  players: ReplayPlayerState[];
  tick: number;
  voices: MatchVoiceSegment[];
  blinds: ReplayBlindEvent[];
  followedSteamId: string | null;
  onToggleFollow: (steamId: string, name: string) => void;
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
  compact = false
}: Props) {
  const cts = players.filter((p) => p.side === 3).slice(0, 5);
  const ts = players.filter((p) => p.side === 2).slice(0, 5);

  const renderTeam = (team: ReplayPlayerState[], label: string, isCt: boolean, startSlot: number) => (
    <div className="space-y-1">
      <div className={`flex items-center justify-between px-1 text-[10px] font-bold uppercase tracking-wider ${isCt ? 'text-sky-400' : 'text-amber-400'}`}>
        <span>{label}</span>
        <span>{team.filter((p) => p.isAlive).length} Alive</span>
      </div>
      <div className={compact ? 'grid grid-cols-1 gap-1 sm:grid-cols-2' : 'space-y-1'}>
        {team.map((p, idx) => {
          const slot = (startSlot + idx) % 10;
          const isTalking = voices.some((vs) => vs.speakerSteamId === p.steamId && tick >= vs.startTick && tick <= vs.endTick);
          const isBlind = p.isAlive && blinds.some((b) => b.victimSteamId === p.steamId && tick >= b.startTick && tick <= b.endTick);
          const isFol = followedSteamId === p.steamId;
          const badges = p.isAlive ? getUtilBadges(p.utilityMask) : [];

          return (
            <button
              key={p.steamId}
              type="button"
              onClick={() => onToggleFollow(p.steamId, p.name)}
              className={`relative w-full overflow-hidden rounded-lg border px-2 py-1.5 text-left transition ${
                !p.isAlive
                  ? 'border-slate-800/60 bg-slate-950/40 opacity-50'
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
                  <span className="truncate font-semibold text-white">
                    {isTalking ? '🔊 ' : ''}
                    {p.name}
                  </span>
                </div>
                <span
                  className={`shrink-0 font-mono text-[10px] font-bold ${
                    !p.isAlive ? 'text-slate-500' : isBlind ? 'text-white' : p.health <= 25 ? 'text-red-400' : 'text-slate-200'
                  }`}
                >
                  {!p.isAlive ? 'DEAD' : isBlind ? '☀ BLIND' : `${p.health}`}
                </span>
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
            </button>
          );
        })}
      </div>
    </div>
  );

  return (
    <div className="space-y-3">
      {renderTeam(cts, 'Counter-Terrorists', true, 1)}
      {renderTeam(ts, 'Terrorists', false, 6)}
    </div>
  );
}
