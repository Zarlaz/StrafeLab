import { Crosshair, EyeOff, Swords, Terminal, X, Zap } from 'lucide-react';
import type { MatchTimelineEvent, ReplayBlindEvent, ReplayPlayerState } from '../../api/client';
import { shortWeaponTag } from '../../api/client';
import type { StoredFlick, StoredShot } from '../../storage/localDb';

interface Props {
  event: MatchTimelineEvent;
  shots: StoredShot[];
  flicks: StoredFlick[];
  blinds: ReplayBlindEvent[];
  players: ReplayPlayerState[];
  onClose: () => void;
  onCopyTick: (tick: number) => void;
}

interface PlayerDuelBreakdown {
  steamId: string;
  name: string;
  side: number;
  firstShotTick: number | null;
  shotCount: number;
  firstShotSpeedPct: number | null;
  isAccurate: boolean | null;
  flickClass: string | null;
  overshootDeg: number | null;
  wasFlashed: boolean;
  flashRemSec: number;
  weapon: string;
}

function analyzeSide(
  steamId: string,
  fallbackName: string,
  fallbackWeapon: string,
  evTick: number,
  shots: StoredShot[],
  flicks: StoredFlick[],
  blinds: ReplayBlindEvent[],
  players: ReplayPlayerState[],
  fallbackSpeedRatio?: number,
  fallbackAbove34?: boolean,
  fallbackOvershoot?: number
): PlayerDuelBreakdown {
  const winStart = evTick - 256; // 4.0s prior
  const winEnd = evTick + 64;    // 1.0s after
  const pShots = shots
    .filter((s) => s.steamId === steamId && s.tick >= winStart && s.tick <= winEnd)
    .sort((a, b) => a.tick - b.tick);
  const pFlicks = flicks
    .filter((f) => f.steamId === steamId && f.tick >= winStart && f.tick <= winEnd)
    .sort((a, b) => Math.abs(a.tick - evTick) - Math.abs(b.tick - evTick));
  const activeBlind = blinds.find(
    (b) => b.victimSteamId === steamId && evTick >= b.startTick && evTick <= b.endTick
  );
  const pState = players.find((p) => p.steamId === steamId);

  const firstShot = pShots[0] ?? null;
  const bestFlick = pFlicks[0] ?? null;
  const speedRatio = firstShot ? firstShot.speedRatio : fallbackSpeedRatio && fallbackSpeedRatio > 0 ? fallbackSpeedRatio : null;
  const isAbove34 = firstShot ? firstShot.isAbove34Pct : fallbackAbove34 !== undefined && speedRatio !== null ? fallbackAbove34 : null;

  return {
    steamId,
    name: pState?.name || fallbackName || 'Player',
    side: pState?.side ?? 0,
    firstShotTick: firstShot ? firstShot.tick : null,
    shotCount: pShots.length,
    firstShotSpeedPct: speedRatio !== null ? speedRatio * 100 : null,
    isAccurate: isAbove34 !== null ? !isAbove34 : null,
    flickClass: bestFlick ? bestFlick.classification : null,
    overshootDeg: bestFlick ? bestFlick.overshootDeg : fallbackOvershoot ? fallbackOvershoot : null,
    wasFlashed: Boolean(activeBlind),
    flashRemSec: activeBlind ? Math.max(0, (activeBlind.endTick - evTick) / 64) : 0,
    weapon: firstShot?.weapon || pState?.activeWeapon || fallbackWeapon || ''
  };
}

export default function DuelInspectorCard({
  event,
  shots,
  flicks,
  blinds,
  players,
  onClose,
  onCopyTick
}: Props) {
  if (event.eventType !== 'Kill' && event.eventType !== 'Engagement') return null;

  const actor = analyzeSide(
    event.actorSteamId,
    event.actorName,
    event.weapon,
    event.tick,
    shots,
    flicks,
    blinds,
    players,
    event.speedRatio,
    event.isAbove34Pct,
    event.overshootDeg
  );
  const target = analyzeSide(
    event.targetSteamId,
    event.targetName,
    '',
    event.tick,
    shots,
    flicks,
    blinds,
    players
  );

  // Determine who shot first and reaction/return-fire gap in ms
  const actorTick = actor.firstShotTick ?? event.tick;
  const targetTick = target.firstShotTick;
  let firstShooterLabel = '';
  let reactionSummary = '';
  if (targetTick !== null) {
    const diffTicks = targetTick - actorTick;
    const diffMs = Math.round((Math.abs(diffTicks) / 64) * 1000);
    if (diffTicks < 0) {
      firstShooterLabel = `${target.name} shot first`;
      reactionSummary = `${actor.name} returned fire in ${diffMs} ms & won`;
    } else if (diffTicks > 0) {
      firstShooterLabel = `${actor.name} shot first`;
      reactionSummary = `${target.name} reacted ${diffMs} ms later`;
    } else {
      firstShooterLabel = 'Simultaneous first shot';
      reactionSummary = 'Both fired on the same tick (0 ms)';
    }
  } else {
    firstShooterLabel = `${actor.name} shot first`;
    reactionSummary = `${target.name} did not fire back (caught off-guard / one-tapped)`;
  }

  const distUnits =
    event.posX !== 0 || event.targetX !== 0
      ? Math.round(Math.hypot(event.posX - event.targetX, event.posY - event.targetY))
      : 0;

  const renderPlayerCol = (p: PlayerDuelBreakdown, role: 'WINNER' | 'TARGET') => (
    <div className="rounded-lg border border-slate-800 bg-slate-950/80 p-2.5">
      <div className="flex items-center justify-between gap-1">
        <span
          className={`truncate text-xs font-bold ${
            p.side === 3 ? 'text-sky-300' : p.side === 2 ? 'text-amber-300' : 'text-white'
          }`}
        >
          {p.name}
        </span>
        <span
          className={`shrink-0 rounded px-1.5 py-0.5 text-[9.5px] font-bold ${
            role === 'WINNER' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-red-500/20 text-red-300'
          }`}
        >
          {role === 'WINNER' && event.eventType === 'Kill' ? 'KILLER' : role}
        </span>
      </div>

      <div className="mt-1.5 flex flex-wrap items-center gap-1 text-[10px]">
        {p.weapon && (
          <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-slate-300">
            {shortWeaponTag(p.weapon)}
          </span>
        )}
        {p.wasFlashed && (
          <span className="flex items-center gap-0.5 rounded bg-amber-500/20 px-1.5 py-0.5 font-semibold text-amber-200">
            <EyeOff className="h-2.5 w-2.5" /> Blind {p.flashRemSec.toFixed(1)}s
          </span>
        )}
      </div>

      <div className="mt-2 space-y-1 text-[11px]">
        <div className="flex items-center justify-between">
          <span className="text-slate-400">1st Bullet CS</span>
          {p.firstShotSpeedPct !== null ? (
            <span className={`font-mono font-semibold ${p.isAccurate ? 'text-emerald-400' : 'text-orange-400'}`}>
              {p.firstShotSpeedPct.toFixed(1)}% {p.isAccurate ? '✓' : 'Moving'}
            </span>
          ) : (
            <span className="text-slate-500">—</span>
          )}
        </div>
        <div className="flex items-center justify-between">
          <span className="text-slate-400">Flick Aim</span>
          {p.flickClass ? (
            <span
              className={`font-mono font-semibold ${
                p.flickClass === 'OnTarget'
                  ? 'text-emerald-400'
                  : p.flickClass === 'Overflick'
                    ? 'text-orange-400'
                    : 'text-sky-400'
              }`}
            >
              {p.flickClass}
              {p.overshootDeg !== null ? ` (${Math.abs(p.overshootDeg).toFixed(1)}°)` : ''}
            </span>
          ) : (
            <span className="text-slate-500">—</span>
          )}
        </div>
        <div className="flex items-center justify-between">
          <span className="text-slate-400">Duel Bursts</span>
          <span className="font-mono text-slate-200">{p.shotCount > 0 ? p.shotCount : role === 'WINNER' ? '1' : '0'}</span>
        </div>
      </div>
    </div>
  );

  return (
    <div className="absolute bottom-3 left-3 right-3 z-20 rounded-xl border border-sky-500/45 bg-slate-900/95 p-3 text-xs shadow-2xl backdrop-blur sm:left-3 sm:right-auto sm:w-[410px]">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-bold text-white">
          <Swords className="h-3.5 w-3.5 text-sky-400" />
          <span>Duel Breakdown</span>
          {event.wasHeadshot && (
            <span className="rounded bg-red-500/20 px-1.5 py-0.5 text-[10px] font-bold text-red-300">HS</span>
          )}
          {event.isOpeningDuel && (
            <span className="rounded bg-violet-500/20 px-1.5 py-0.5 text-[10px] font-bold text-violet-300">ENTRY</span>
          )}
          {distUnits > 0 && <span className="font-mono text-[10px] text-slate-400">{distUnits}u</span>}
        </div>
        <div className="flex items-center gap-1">
          <button
            onClick={() => onCopyTick(Math.max(0, event.tick - 96))}
            title="Copy CS2 console demo_gototick"
            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-emerald-300"
          >
            <Terminal className="h-3.5 w-3.5" />
          </button>
          <button onClick={onClose} className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* First Shot & Reaction Timing Banner */}
      <div className="mt-2 flex items-center gap-2 rounded-lg border border-sky-500/25 bg-sky-500/10 px-2.5 py-1.5 text-[11px]">
        <Zap className="h-3.5 w-3.5 shrink-0 text-amber-300" />
        <div className="min-w-0">
          <div className="font-semibold text-white">{firstShooterLabel}</div>
          <div className="truncate text-[10.5px] text-sky-200/85">{reactionSummary}</div>
        </div>
      </div>

      {/* Side-by-Side Comparison */}
      <div className="mt-2 grid grid-cols-2 gap-2">
        {renderPlayerCol(actor, 'WINNER')}
        {renderPlayerCol(target, 'TARGET')}
      </div>

      <div className="mt-1.5 flex items-center justify-between text-[10px] text-slate-500">
        <span className="flex items-center gap-1">
          <Crosshair className="h-3 w-3" /> 1st-bullet speed &le;34% = accurate
        </span>
        <span className="font-mono">Tick {event.tick}</span>
      </div>
    </div>
  );
}
