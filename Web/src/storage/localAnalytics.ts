import type {
  DuelEvent,
  FlickEvent,
  HabitLabMetrics,
  MapPoolStat,
  MatchBookmark,
  MatchHighlight,
  MatchRecord,
  MatchTrendPoint,
  OverviewMetrics,
  ParsedPlayerInfo,
  PlayerDetailedStats,
  ScoreBreakdown,
  SessionFatiguePoint,
  ShotEvent,
  WarmupDrill,
  WeaponStatSummary
} from '../api/client';
import { getMapMeta } from './staticData';
import type { StoredMatchBundle, StoredShot } from './localDb';

function filterByTimeframe(bundles: StoredMatchBundle[], timeframe?: string): StoredMatchBundle[] {
  const tf = (timeframe || 'all').toLowerCase();
  if (tf === 'last5') return bundles.slice(0, 5);
  if (tf === 'last10') return bundles.slice(0, 10);
  if (tf === 'last7days') {
    const cutoff = Date.now() - 7 * 86400 * 1000;
    return bundles.filter((b) => new Date(b.match.playedAt).getTime() >= cutoff);
  }
  if (tf === 'last30days') {
    const cutoff = Date.now() - 30 * 86400 * 1000;
    return bundles.filter((b) => new Date(b.match.playedAt).getTime() >= cutoff);
  }
  return bundles;
}

function pct(num: number, den: number): number {
  return den <= 0 ? 0 : (num / den) * 100;
}

export function computeOverviewMetrics(
  bundles: StoredMatchBundle[],
  steamId?: string,
  timeframe?: string
): OverviewMetrics {
  const list = filterByTimeframe(bundles, timeframe);
  const sid = steamId?.trim() || '';

  const shots = list.flatMap((b) => b.shots).filter((s) => !sid || s.steamId === sid);
  const flicks = list.flatMap((b) => b.flicks).filter((f) => !sid || f.steamId === sid);
  const duels = list.flatMap((b) => b.duels).filter((d) => !sid || d.playerSteamId === sid);

  const accShots = shots.filter((s) => !s.isAbove34Pct).length;
  const overflicks = flicks.filter((f) => f.classification === 'Overflick').length;
  const underflicks = flicks.filter((f) => f.classification === 'Underflick').length;
  const onTarget = flicks.filter((f) => f.classification === 'OnTarget').length;
  const avgOvershoot =
    flicks.length > 0
      ? flicks.reduce((acc, f) => acc + Math.abs(f.overshootDeg ?? 0), 0) / flicks.length
      : 0;

  const openingDuels = duels.filter((d) => d.isOpeningDuel);
  const openingWins = openingDuels.filter((d) => d.won).length;

  const normShots = shots.filter((s) => (s.lossStreak ?? 0) < 3);
  const tiltShots = shots.filter((s) => (s.lossStreak ?? 0) >= 3);
  const normFlicks = flicks.filter((f) => (f.lossStreak ?? 0) < 3);
  const tiltFlicks = flicks.filter((f) => (f.lossStreak ?? 0) >= 3);
  const normOpen = openingDuels.filter((d) => (d.lossStreak ?? 0) < 3);
  const tiltOpen = openingDuels.filter((d) => (d.lossStreak ?? 0) >= 3);

  return {
    totalMatches: list.length,
    totalFirstShots: shots.length,
    counterStrafeAccuracyPct: pct(accShots, shots.length),
    overflickPct: pct(overflicks, flicks.length),
    underflickPct: pct(underflicks, flicks.length),
    onTargetPct: pct(onTarget, flicks.length),
    avgOvershootDeg: avgOvershoot,
    openingDuelsTotal: openingDuels.length,
    openingDuelWinratePct: pct(openingWins, openingDuels.length),
    tilt: {
      normalRoundsShots: normShots.length,
      tiltedRoundsShots: tiltShots.length,
      normalCounterStrafePct: pct(normShots.filter((s) => !s.isAbove34Pct).length, normShots.length),
      tiltedCounterStrafePct: pct(tiltShots.filter((s) => !s.isAbove34Pct).length, tiltShots.length),
      normalOverflickPct: pct(normFlicks.filter((f) => f.classification === 'Overflick').length, normFlicks.length),
      tiltedOverflickPct: pct(tiltFlicks.filter((f) => f.classification === 'Overflick').length, tiltFlicks.length),
      normalOpeningWinPct: pct(normOpen.filter((d) => d.won).length, normOpen.length),
      tiltedOpeningWinPct: pct(tiltOpen.filter((d) => d.won).length, tiltOpen.length)
    }
  };
}

export function computeKnownPlayers(bundles: StoredMatchBundle[]): ParsedPlayerInfo[] {
  const map = new Map<string, ParsedPlayerInfo>();
  for (const b of bundles) {
    for (const p of b.players) {
      const cur = map.get(p.steamId);
      if (cur) {
        cur.kills += p.kills;
        cur.deaths += p.deaths;
      } else {
        map.set(p.steamId, { ...p });
      }
    }
  }
  return Array.from(map.values()).sort((a, b) => b.kills - a.kills);
}

export function computeMatchTrends(bundles: StoredMatchBundle[], steamId?: string, limit = 15): MatchTrendPoint[] {
  const sid = steamId?.trim() || '';
  return bundles
    .slice(0, limit)
    .reverse()
    .map((b, idx) => {
      const shots = b.shots.filter((s) => !sid || s.steamId === sid);
      const flicks = b.flicks.filter((f) => !sid || f.steamId === sid);
      const open = b.duels.filter((d) => d.isOpeningDuel && (!sid || d.playerSteamId === sid));
      return {
        label: `#${idx + 1} ${b.match.mapDisplayName}`,
        mapName: b.match.mapName,
        counterStrafePct: Number(pct(shots.filter((s) => !s.isAbove34Pct).length, shots.length).toFixed(1)),
        overflickPct: Number(pct(flicks.filter((f) => f.classification === 'Overflick').length, flicks.length).toFixed(1)),
        openingWinPct: Number(pct(open.filter((d) => d.won).length, open.length).toFixed(1))
      };
    });
}

export function computeMapPool(bundles: StoredMatchBundle[], steamId?: string, timeframe?: string): MapPoolStat[] {
  const list = filterByTimeframe(bundles, timeframe);
  const sid = steamId?.trim() || '';
  const byMap = new Map<string, StoredMatchBundle[]>();
  for (const b of list) {
    const k = b.match.mapName.toLowerCase();
    if (!byMap.has(k)) byMap.set(k, []);
    byMap.get(k)!.push(b);
  }
  return Array.from(byMap.entries())
    .map(([mapName, items]) => {
      const wins = items.filter((x) => x.match.matchResult === 'Win').length;
      const losses = items.filter((x) => x.match.matchResult === 'Loss').length;
      const shots = items.flatMap((x) => x.shots).filter((s) => !sid || s.steamId === sid);
      const open = items.flatMap((x) => x.duels).filter((d) => d.isOpeningDuel && (!sid || d.playerSteamId === sid));
      return {
        mapName,
        displayName: getMapMeta(mapName).displayName,
        matches: items.length,
        wins,
        losses,
        winratePct: pct(wins, wins + losses),
        counterStrafePct: pct(shots.filter((s) => !s.isAbove34Pct).length, shots.length),
        openingWinPct: pct(open.filter((d) => d.won).length, open.length)
      };
    })
    .sort((a, b) => b.matches - a.matches);
}

export function computeHighlights(bundles: StoredMatchBundle[], steamId?: string, limit = 15): MatchHighlight[] {
  const sid = steamId?.trim() || '';
  const results: MatchHighlight[] = [];
  for (const b of bundles) {
    const killsByRoundPlayer = new Map<string, { round: number; steamId: string; name: string; count: number; firstTick: number }>();
    for (const ev of b.timelineEvents) {
      if (ev.eventType !== 'Kill') continue;
      if (sid && ev.actorSteamId !== sid) continue;
      const key = `${ev.round}_${ev.actorSteamId}`;
      const cur = killsByRoundPlayer.get(key);
      if (cur) {
        cur.count++;
        cur.firstTick = Math.min(cur.firstTick, ev.tick);
      } else {
        killsByRoundPlayer.set(key, {
          round: ev.round,
          steamId: ev.actorSteamId,
          name: ev.actorName,
          count: 1,
          firstTick: ev.tick
        });
      }
    }
    for (const item of killsByRoundPlayer.values()) {
      if (item.count >= 3) {
        results.push({
          matchId: b.id,
          mapDisplayName: b.match.mapDisplayName,
          playedAtText: b.match.playedAtLocalText,
          round: item.round,
          firstKillTick: item.firstTick,
          playerSteamId: item.steamId,
          playerName: item.name,
          kills: item.count,
          tag: item.count >= 5 ? 'ACE' : `${item.count}K`
        });
      }
    }
  }
  return results.sort((a, b) => b.kills - a.kills || b.matchId - a.matchId).slice(0, limit);
}

function scorePlayer(p: {
  kdRatio: number;
  kpr: number;
  hsPct: number;
  openingWinPct: number;
  counterStrafePct: number;
  overflickPct: number;
  tiltDelta: number;
}): ScoreBreakdown {
  const combatPts = Math.min(30, Math.max(0, (p.kdRatio / 1.5) * 16 + (p.kpr / 1.0) * 8 + (p.hsPct / 65) * 6));
  const openingPts = Math.min(20, Math.max(0, (p.openingWinPct / 75) * 20));
  const counterStrafePts = Math.min(20, Math.max(0, (p.counterStrafePct / 95) * 20));
  const aimPts = Math.min(15, Math.max(0, ((100 - p.overflickPct) / 100) * 15));
  const composurePts = Math.min(15, Math.max(0, 15 - Math.max(0, p.tiltDelta) * 0.75));
  const totalScore = Math.min(100, Math.max(0, combatPts + openingPts + counterStrafePts + aimPts + composurePts));
  const grade =
    totalScore >= 85 ? 'S' :
    totalScore >= 75 ? 'A' :
    totalScore >= 65 ? 'B' :
    totalScore >= 50 ? 'C' : 'D';
  return { totalScore, grade, combatPts, openingPts, counterStrafePts, aimPts, composurePts };
}

export function computeScoreboard(bundles: StoredMatchBundle[], matchId?: number): PlayerDetailedStats[] {
  const subset = matchId ? bundles.filter((b) => b.id === matchId) : bundles;
  const playerMap = new Map<string, { name: string; matches: number; rounds: number; kills: number; deaths: number }>();

  for (const b of subset) {
    for (const p of b.players) {
      const cur = playerMap.get(p.steamId);
      if (cur) {
        cur.matches++;
        cur.rounds += b.match.totalRounds;
        cur.kills += p.kills;
        cur.deaths += p.deaths;
      } else {
        playerMap.set(p.steamId, {
          name: p.name,
          matches: 1,
          rounds: b.match.totalRounds,
          kills: p.kills,
          deaths: p.deaths
        });
      }
    }
  }

  const allShots = subset.flatMap((b) => b.shots);
  const allFlicks = subset.flatMap((b) => b.flicks);
  const allDuels = subset.flatMap((b) => b.duels);

  const rows: PlayerDetailedStats[] = Array.from(playerMap.entries()).map(([sid, info]) => {
    const shots = allShots.filter((s) => s.steamId === sid);
    const flicks = allFlicks.filter((f) => f.steamId === sid);
    const open = allDuels.filter((d) => d.playerSteamId === sid && d.isOpeningDuel);
    const kdRatio = info.deaths === 0 ? info.kills : info.kills / info.deaths;
    const kpr = info.rounds === 0 ? 0 : info.kills / info.rounds;
    const hitShots = shots.filter((s) => s.didHit);
    const hsPct = pct(hitShots.filter((s) => s.wasHeadshot).length, Math.max(1, hitShots.length));
    const csPct = pct(shots.filter((s) => !s.isAbove34Pct).length, shots.length);
    const overPct = pct(flicks.filter((f) => f.classification === 'Overflick').length, flicks.length);
    const underPct = pct(flicks.filter((f) => f.classification === 'Underflick').length, flicks.length);
    const avgOver = flicks.length > 0 ? flicks.reduce((a, f) => a + Math.abs(f.overshootDeg ?? 0), 0) / flicks.length : 0;
    const openWr = pct(open.filter((d) => d.won).length, open.length);

    const norm = shots.filter((s) => (s.lossStreak ?? 0) < 3);
    const tilted = shots.filter((s) => (s.lossStreak ?? 0) >= 3);
    const tiltDelta =
      tilted.length > 0
        ? pct(norm.filter((s) => !s.isAbove34Pct).length, norm.length) -
          pct(tilted.filter((s) => !s.isAbove34Pct).length, tilted.length)
        : 0;

    const breakdown = scorePlayer({
      kdRatio,
      kpr,
      hsPct,
      openingWinPct: openWr,
      counterStrafePct: csPct,
      overflickPct: overPct,
      tiltDelta
    });

    return {
      steamId: sid,
      playerName: info.name,
      matchesPlayed: info.matches,
      totalRounds: info.rounds,
      kills: info.kills,
      deaths: info.deaths,
      kdRatio,
      killsPerRound: kpr,
      headshotPct: hsPct,
      firstShots: shots.length,
      counterStrafePct: csPct,
      flickCount: flicks.length,
      overflickPct: overPct,
      underflickPct: underPct,
      avgOvershootDeg: avgOver,
      openingDuels: open.length,
      openingDuelWinPct: openWr,
      tiltCounterStrafeDelta: tiltDelta,
      score: breakdown.totalScore,
      grade: breakdown.grade,
      mvpCount: 0,
      isMvp: false,
      breakdown
    };
  });

  rows.sort((a, b) => b.score - a.score);
  if (matchId) {
    if (rows.length > 0) {
      rows[0].isMvp = true;
      rows[0].mvpCount = 1;
    }
  } else if (subset.length > 0) {
    const mvpCounts = new Map<string, number>();
    for (const b of subset) {
      const matchRows = computeScoreboard([b], b.id);
      if (matchRows.length > 0) {
        const winnerSid = matchRows[0].steamId;
        mvpCounts.set(winnerSid, (mvpCounts.get(winnerSid) ?? 0) + 1);
      }
    }
    for (const r of rows) {
      r.mvpCount = mvpCounts.get(r.steamId) ?? 0;
    }
    if (rows.length > 0) rows[0].isMvp = true;
  }
  return rows;
}

export function computeWeaponBreakdown(
  bundles: StoredMatchBundle[],
  steamId?: string,
  timeframe?: string
): { weapons: WeaponStatSummary[]; shots: ShotEvent[] } {
  const list = filterByTimeframe(bundles, timeframe);
  const sid = steamId?.trim() || '';
  const shots = list.flatMap((b) => b.shots).filter((s) => !sid || s.steamId === sid);

  const byWeapon = new Map<string, StoredShot[]>();
  for (const s of shots) {
    if (!byWeapon.has(s.weapon)) byWeapon.set(s.weapon, []);
    byWeapon.get(s.weapon)!.push(s);
  }

  const weapons: WeaponStatSummary[] = Array.from(byWeapon.entries())
    .map(([weapon, wShots]) => {
      const acc = wShots.filter((s) => !s.isAbove34Pct);
      const mov = wShots.filter((s) => s.isAbove34Pct);
      return {
        weapon,
        totalFirstShots: wShots.length,
        accurateShots: acc.length,
        counterStrafePct: pct(acc.length, wShots.length),
        avgSpeedRatio: wShots.reduce((a, s) => a + s.speedRatio, 0) / Math.max(1, wShots.length),
        hitRateAccuratePct: pct(acc.filter((s) => s.didHit).length, acc.length),
        hitRateMovingPct: pct(mov.filter((s) => s.didHit).length, mov.length)
      };
    })
    .sort((a, b) => b.totalFirstShots - a.totalFirstShots);

  return { weapons, shots: shots.slice(0, 800) };
}

export function computeFlickList(bundles: StoredMatchBundle[], steamId?: string, timeframe?: string): FlickEvent[] {
  const list = filterByTimeframe(bundles, timeframe);
  const sid = steamId?.trim() || '';
  return list
    .flatMap((b) => b.flicks)
    .filter((f) => !sid || f.steamId === sid)
    .slice(0, 400);
}

export function computeHabits(
  bundles: StoredMatchBundle[],
  steamId?: string,
  timeframe?: string
): { summary: HabitLabMetrics; fatigue: SessionFatiguePoint[]; warmup: WarmupDrill[] } {
  const list = filterByTimeframe(bundles, timeframe);
  const sid = steamId?.trim() || '';
  const habits = list.flatMap((b) => b.roundHabits).filter((h) => !sid || h.steamId === sid);
  const roundsTracked = habits.length;
  const totalUnused = habits.reduce((a, h) => a + (h.unusedUtilityValue ?? 0), 0);
  const enemiesBlinded = habits.reduce((a, h) => a + (h.enemiesBlinded ?? 0), 0);
  const totalBlindSec = habits.reduce((a, h) => a + (h.enemyBlindSec ?? 0), 0);
  const teamFlashes = habits.reduce((a, h) => a + (h.teamFlashes ?? 0), 0);
  const selfFlashes = habits.reduce((a, h) => a + (h.selfFlashes ?? 0), 0);
  const tradeKills = habits.reduce((a, h) => a + (h.tradeKills ?? 0), 0);
  const untradedDeaths = habits.reduce((a, h) => a + (h.untradedDeaths ?? 0), 0);
  const ttdSamples = habits.filter((h) => (h.avgTtdMs ?? 0) > 0);
  const avgTtdMs =
    ttdSamples.length > 0 ? ttdSamples.reduce((a, h) => a + h.avgTtdMs, 0) / ttdSamples.length : 0;

  const summary: HabitLabMetrics = {
    roundsTracked,
    avgUnusedUtilityDollars: roundsTracked > 0 ? totalUnused / roundsTracked : 0,
    totalUnusedUtilityDollars: totalUnused,
    enemiesBlinded,
    avgEnemyBlindSec: enemiesBlinded > 0 ? totalBlindSec / enemiesBlinded : 0,
    teamFlashes,
    selfFlashes,
    tradeKills,
    untradedDeaths,
    tradeEfficiencyPct: pct(tradeKills, tradeKills + untradedDeaths),
    avgTtdMs,
    tapCount: habits.reduce((a, h) => a + (h.tapCount ?? 0), 0),
    burstCount: habits.reduce((a, h) => a + (h.burstCount ?? 0), 0),
    sprayCount: habits.reduce((a, h) => a + (h.sprayCount ?? 0), 0)
  };

  const fatigue: SessionFatiguePoint[] = list.slice(0, 5).map((b, idx) => {
    const sh = b.shots.filter((s) => !sid || s.steamId === sid);
    const fl = b.flicks.filter((f) => !sid || f.steamId === sid);
    return {
      gameNumberInSession: idx + 1,
      avgCounterStrafePct: Number(pct(sh.filter((s) => !s.isAbove34Pct).length, sh.length).toFixed(1)),
      avgOverflickPct: Number(pct(fl.filter((f) => f.classification === 'Overflick').length, fl.length).toFixed(1)),
      sampleMatches: 1
    };
  });

  const overview = computeOverviewMetrics(bundles, steamId, timeframe);
  const warmup: WarmupDrill[] = [];
  if (overview.counterStrafeAccuracyPct < 78) {
    warmup.push({
      title: 'A-D Counter-Strafe Stop Drill',
      duration: '8 min',
      targetLeak: `Counter-Strafe (${overview.counterStrafeAccuracyPct.toFixed(1)}%)`,
      instructions: 'In Aim Botz or Refrag, fire only 2-bullet bursts after a crisp opposite-key tap. Focus on zero movement blur before bullet #1.'
    });
  }
  if (overview.overflickPct > 28) {
    warmup.push({
      title: 'Slow-to-Fast Micro-Correction',
      duration: '6 min',
      targetLeak: `Overflick Rate (${overview.overflickPct.toFixed(1)}%)`,
      instructions: 'Under-aim slightly on wide flicks and finish with a wrist micro-adjustment instead of snapping past the head.'
    });
  }
  if (summary.avgUnusedUtilityDollars > 250) {
    warmup.push({
      title: 'Early-Round Utility Discipline',
      duration: '5 min',
      targetLeak: `Unused Utility ($${summary.avgUnusedUtilityDollars.toFixed(0)}/death)`,
      instructions: 'Practice 2 default flashes and 1 smoke per site so you invest utility before taking dry 50/50 duels.'
    });
  }
  if (warmup.length === 0) {
    warmup.push({
      title: 'Sharpness Maintenance Routine',
      duration: '10 min',
      targetLeak: 'All-Around Consistency',
      instructions: '5 min HS-only DM with AK/M4 + 5 min prefire arena to keep crosshair placement and first-bullet timing crisp.'
    });
  }

  return { summary, fatigue, warmup };
}

export function computeRadarDuels(
  bundles: StoredMatchBundle[],
  mapName: string,
  side?: string,
  openingOnly?: boolean,
  steamId?: string
): { playedMaps: string[]; duels: DuelEvent[] } {
  const sid = steamId?.trim() || '';
  const targetMap = mapName.toLowerCase();
  const playedMaps = Array.from(new Set(bundles.map((b) => b.match.mapName)));
  const duels = bundles
    .filter((b) => b.match.mapName.toLowerCase() === targetMap)
    .flatMap((b) => b.duels)
    .filter((d) => {
      if (sid && d.playerSteamId !== sid) return false;
      if (side && d.side.toLowerCase() !== side.toLowerCase()) return false;
      if (openingOnly && !d.isOpeningDuel) return false;
      return true;
    });
  return { playedMaps, duels };
}

export function normalizeRawBundle(raw: any): { bundle: Omit<StoredMatchBundle, 'id'>; voiceBlobs: Map<number, Blob> } {
  const m = raw.match ?? {};
  const mapName = m.mapName || 'de_mirage';
  const mapMeta = getMapMeta(mapName);
  const playedAt = m.playedAt || new Date().toISOString();
  const playedAtLocalText =
    m.playedAtLocalText ||
    new Date(playedAt).toLocaleString(undefined, { month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  const scoreCt = Number(m.scoreCt ?? 0);
  const scoreT = Number(m.scoreT ?? 0);
  const matchResult = m.matchResult || 'Unknown';
  const source = m.source || 'Local';
  const resTag = matchResult === 'Win' ? ' W' : matchResult === 'Loss' ? ' L' : matchResult === 'Draw' ? ' D' : '';
  const customNote = m.customNote || '';
  const baseLabel = `${mapMeta.displayName} • ${playedAtLocalText} • ${scoreCt}-${scoreT}${resTag} (${source})`;

  const voiceBlobs = new Map<number, Blob>();
  const voiceSegments = (raw.voiceSegments ?? []).map((v: any, idx: number) => {
    let hasAudio = false;
    if (typeof v.audioWavBytes === 'string' && v.audioWavBytes.length > 0) {
      const bin = atob(v.audioWavBytes);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      voiceBlobs.set(idx, new Blob([bytes], { type: 'audio/wav' }));
      hasAudio = true;
    }
    return {
      id: idx + 1,
      matchId: 0,
      round: Number(v.round ?? 1),
      speakerSteamId: String(v.speakerSteamId ?? '0'),
      speakerName: v.speakerName ?? 'Player',
      side: Number(v.side ?? 3),
      startTick: Number(v.startTick ?? 0),
      endTick: Number(v.endTick ?? 0),
      durationSec: Number(v.durationSec ?? 0),
      hasAudio
    };
  });

  // Derive round winners from RoundEnd timeline events or alternating score fallback
  const roundWinners: Record<string, number> = {};
  for (const ev of raw.timelineEvents ?? []) {
    if (ev.eventType === 'RoundEnd') {
      const sum = String(ev.summary ?? '').toUpperCase();
      roundWinners[String(ev.round)] = sum.includes('CT') ? 3 : sum.includes('T') ? 2 : 0;
    }
  }
  const roundsList: number[] = (raw.replayRounds ?? []).map((r: any) => Number(r.round));
  let ctRem = scoreCt;
  for (const r of roundsList) {
    if (!roundWinners[String(r)]) {
      roundWinners[String(r)] = ctRem > 0 ? (ctRem--, 3) : 2;
    }
  }

  return {
    bundle: {
      match: {
        id: 0,
        fileHash: m.fileHash || `hash_${Date.now()}_${Math.random()}`,
        fileName: m.fileName || `${mapName}.dem`,
        mapName,
        mapDisplayName: mapMeta.displayName,
        playedAt,
        playedAtLocalText,
        source,
        scoreCt,
        scoreT,
        matchResult,
        totalRounds: Number(m.totalRounds ?? roundsList.length),
        customNote,
        dropdownLabel: customNote ? `${baseLabel} — ${customNote}` : baseLabel
      },
      players: (raw.players ?? []).map((p: any) => ({
        steamId: String(p.steamId),
        name: p.name ?? 'Player',
        kills: Number(p.kills ?? 0),
        deaths: Number(p.deaths ?? 0)
      })),
      shots: (raw.shots ?? []).map((s: any) => ({
        matchId: 0,
        round: Number(s.round ?? 1),
        tick: Number(s.tick ?? 0),
        steamId: String(s.steamId ?? '0'),
        weapon: s.weapon ?? 'weapon_ak47',
        speedRatio: Number(s.speedRatio ?? 0),
        isAbove34Pct: Boolean(s.isAbove34Pct),
        didHit: Boolean(s.didHit ?? s.hitEnemy),
        hitEnemy: Boolean(s.didHit ?? s.hitEnemy),
        wasHeadshot: Boolean(s.wasHeadshot),
        lossStreak: Number(s.lossStreak ?? 0)
      })),
      flicks: (raw.flicks ?? []).map((f: any) => ({
        matchId: 0,
        round: Number(f.round ?? 1),
        tick: Number(f.tick ?? 0),
        steamId: String(f.steamId ?? '0'),
        weapon: f.weapon ?? 'weapon_ak47',
        overshootDeg: Number(f.overshootDeg ?? 0),
        microCorrectionDeg: Number(f.microCorrectionDeg ?? 0),
        classification: String(f.classification ?? 'OnTarget'),
        didHit: Boolean(f.didHit),
        lossStreak: Number(f.lossStreak ?? 0)
      })),
      duels: (raw.duels ?? []).map((d: any) => ({
        matchId: 0,
        round: Number(d.round ?? 1),
        tick: Number(d.tick ?? 0),
        mapName: d.mapName ?? mapName,
        side: d.side ?? 'CT',
        isOpeningDuel: Boolean(d.isOpeningDuel),
        won: Boolean(d.won),
        playerSteamId: String(d.playerSteamId ?? '0'),
        enemySteamId: String(d.enemySteamId ?? '0'),
        playerX: Number(d.playerX ?? 0),
        playerY: Number(d.playerY ?? 0),
        enemyX: Number(d.enemyX ?? 0),
        enemyY: Number(d.enemyY ?? 0),
        weapon: d.weapon ?? 'weapon_ak47',
        lossStreak: Number(d.lossStreak ?? 0)
      })),
      replayRounds: (raw.replayRounds ?? []).map((r: any) => ({
        matchId: 0,
        round: Number(r.round),
        startTick: Number(r.startTick),
        endTick: Number(r.endTick),
        frames: (r.frames ?? []).map((fr: any) => ({
          tick: Number(fr.tick),
          players: (fr.players ?? []).map((pl: any) => ({
            steamId: String(pl.steamId),
            name: pl.name,
            side: Number(pl.side),
            posX: Number(pl.posX),
            posY: Number(pl.posY),
            yaw: Number(pl.yaw),
            health: Number(pl.health),
            isAlive: Boolean(pl.isAlive),
            isFiring: Boolean(pl.isFiring),
            activeWeapon: pl.activeWeapon ?? '',
            utilityMask: Number(pl.utilityMask ?? 0)
          }))
        }))
      })),
      timelineEvents: (raw.timelineEvents ?? []).map((ev: any, idx: number) => ({
        id: idx + 1,
        round: Number(ev.round),
        tick: Number(ev.tick),
        eventType: String(ev.eventType),
        actorSteamId: String(ev.actorSteamId ?? '0'),
        actorName: ev.actorName ?? '',
        targetSteamId: String(ev.targetSteamId ?? '0'),
        targetName: ev.targetName ?? '',
        weapon: ev.weapon ?? '',
        posX: Number(ev.posX ?? 0),
        posY: Number(ev.posY ?? 0),
        targetX: Number(ev.targetX ?? 0),
        targetY: Number(ev.targetY ?? 0),
        speedRatio: Number(ev.speedRatio ?? 0),
        overshootDeg: Number(ev.overshootDeg ?? 0),
        isAbove34Pct: Boolean(ev.isAbove34Pct),
        wasHeadshot: Boolean(ev.wasHeadshot),
        isOpeningDuel: Boolean(ev.isOpeningDuel),
        summary: ev.summary ?? ''
      })),
      replayUtilities: (raw.replayUtilities ?? []).map((u: any, idx: number) => ({
        id: idx + 1,
        round: Number(u.round),
        startTick: Number(u.startTick),
        endTick: Number(u.endTick),
        utilityType: String(u.utilityType),
        throwerSteamId: String(u.throwerSteamId ?? '0'),
        throwerName: u.throwerName ?? '',
        side: Number(u.side ?? 3),
        throwX: Number(u.throwX ?? 0),
        throwY: Number(u.throwY ?? 0),
        landX: Number(u.landX ?? 0),
        landY: Number(u.landY ?? 0)
      })),
      replayBlinds: (raw.replayBlinds ?? []).map((bl: any, idx: number) => ({
        id: idx + 1,
        round: Number(bl.round),
        victimSteamId: String(bl.victimSteamId ?? '0'),
        victimName: bl.victimName ?? '',
        attackerSteamId: String(bl.attackerSteamId ?? '0'),
        attackerName: bl.attackerName ?? '',
        startTick: Number(bl.startTick),
        endTick: Number(bl.endTick),
        durationSec: Number(bl.durationSec ?? 0)
      })),
      chatMessages: (raw.chatMessages ?? []).map((c: any, idx: number) => ({
        id: idx + 1,
        round: Number(c.round),
        tick: Number(c.tick),
        senderSteamId: String(c.senderSteamId ?? '0'),
        senderName: c.senderName ?? '',
        side: Number(c.side ?? 3),
        isTeamChat: Boolean(c.isTeamChat),
        message: c.message ?? ''
      })),
      voiceSegments,
      roundHabits: (raw.roundHabits ?? []).map((h: any) => ({
        round: Number(h.round),
        steamId: String(h.steamId ?? '0'),
        unusedUtilityValue: Number(h.unusedUtilityValue ?? 0),
        enemiesBlinded: Number(h.enemiesBlinded ?? 0),
        enemyBlindSec: Number(h.enemyBlindSec ?? 0),
        teamFlashes: Number(h.teamFlashes ?? 0),
        selfFlashes: Number(h.selfFlashes ?? 0),
        tradeKills: Number(h.tradeKills ?? 0),
        untradedDeaths: Number(h.untradedDeaths ?? 0),
        avgTtdMs: Number(h.avgTtdMs ?? 0),
        tapCount: Number(h.tapCount ?? 0),
        burstCount: Number(h.burstCount ?? 0),
        sprayCount: Number(h.sprayCount ?? 0)
      })),
      roundWinners
    },
    voiceBlobs
  };
}

/**
 * Pure-TS instant synthetic sample generator so "Load Sample Data" works immediately
 * even before the .NET WASM runtime finishes downloading.
 */
export function generateSyntheticSampleBundles(): Omit<StoredMatchBundle, 'id'>[] {
  const maps = [
    { mapName: 'de_mirage', ct: 13, t: 9, res: 'Win' },
    { mapName: 'de_inferno', ct: 10, t: 13, res: 'Loss' },
    { mapName: 'de_dust2', ct: 13, t: 11, res: 'Win' }
  ];
  const roster = [
    { steamId: '76561198000000001', name: 'You (Entry)', side: 3 },
    { steamId: '76561198000000002', name: 'Kova', side: 3 },
    { steamId: '76561198000000003', name: 'Nexo', side: 3 },
    { steamId: '76561198000000004', name: 'Vex', side: 2 },
    { steamId: '76561198000000005', name: 'Raze', side: 2 },
    { steamId: '76561198000000006', name: 'Drift', side: 2 }
  ];
  const weapons = ['weapon_ak47', 'weapon_m4a1_silencer', 'weapon_awp', 'weapon_deagle', 'weapon_usp_silencer'];

  return maps.map((cfg, mIdx) => {
    const meta = getMapMeta(cfg.mapName);
    const totalRounds = cfg.ct + cfg.t;
    const shots: StoredShot[] = [];
    const flicks: StoredMatchBundle['flicks'] = [];
    const duels: StoredMatchBundle['duels'] = [];
    const replayRounds: StoredMatchBundle['replayRounds'] = [];
    const timelineEvents: StoredMatchBundle['timelineEvents'] = [];
    const roundHabits: StoredMatchBundle['roundHabits'] = [];
    const roundWinners: Record<string, number> = {};

    const killsByPlayer = new Map<string, number>();
    const deathsByPlayer = new Map<string, number>();

    let seed = (mIdx + 1) * 1337;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    for (let r = 1; r <= Math.min(totalRounds, 12); r++) {
      const startTick = r * 4000;
      const endTick = startTick + 2400;
      const lossStreak = r % 5 === 0 ? 3 : 0;
      roundWinners[String(r)] = r <= cfg.ct / 2 ? 3 : 2;

      const frames: StoredMatchBundle['replayRounds'][number]['frames'] = [];
      for (let f = 0; f <= 30; f++) {
        const tick = startTick + f * 80;
        const tNorm = f / 30;
        frames.push({
          tick,
          players: roster.map((pl, pIdx) => {
            const baseX = meta.posX + meta.scale * (280 + pIdx * 80);
            const baseY = meta.posY - meta.scale * (300 + (pl.side === 3 ? 120 : 520));
            return {
              steamId: pl.steamId,
              name: pl.name,
              side: pl.side,
              posX: baseX + Math.sin(tNorm * 3 + pIdx) * 420,
              posY: baseY + (pl.side === 3 ? -1 : 1) * tNorm * 520,
              yaw: pl.side === 3 ? 270 : 90,
              health: f > 22 && pIdx === 4 ? 0 : 100,
              isAlive: !(f > 22 && pIdx === 4),
              isFiring: f === 15 || f === 22,
              activeWeapon: weapons[pIdx % weapons.length],
              utilityMask: pl.side === 3 ? 35 : 73
            };
          })
        });
      }
      replayRounds.push({ matchId: 0, round: r, startTick, endTick, frames });

      for (const pl of roster) {
        const speedRatio = lossStreak >= 3 ? 0.18 + rand() * 0.35 : 0.08 + rand() * 0.32;
        const weapon = weapons[Math.floor(rand() * weapons.length)];
        const didHit = rand() > 0.35;
        shots.push({
          matchId: 0,
          round: r,
          tick: startTick + 900 + Math.floor(rand() * 800),
          steamId: pl.steamId,
          weapon,
          speedRatio,
          isAbove34Pct: speedRatio > 0.34,
          didHit,
          hitEnemy: didHit,
          wasHeadshot: didHit && rand() > 0.45,
          lossStreak
        });

        const overshoot = (rand() - 0.45) * 6;
        flicks.push({
          matchId: 0,
          round: r,
          tick: startTick + 1000,
          steamId: pl.steamId,
          weapon,
          overshootDeg: overshoot,
          classification: overshoot > 1.2 ? 'Overflick' : overshoot < -1.2 ? 'Underflick' : 'OnTarget',
          didHit,
          lossStreak
        });

        roundHabits.push({
          round: r,
          steamId: pl.steamId,
          unusedUtilityValue: Math.round(rand() * 500),
          enemiesBlinded: rand() > 0.65 ? 1 : 0,
          enemyBlindSec: 1.8,
          teamFlashes: rand() > 0.9 ? 1 : 0,
          selfFlashes: 0,
          tradeKills: rand() > 0.65 ? 1 : 0,
          untradedDeaths: rand() > 0.7 ? 1 : 0,
          avgTtdMs: 420 + Math.round(rand() * 240),
          tapCount: 2,
          burstCount: 3,
          sprayCount: 2
        });
      }

      // Add a kill duel per round
      const killer = roster[Math.floor(rand() * 3)];
      const victim = roster[3 + Math.floor(rand() * 3)];
      const kWeapon = weapons[Math.floor(rand() * 3)];
      const kTick = startTick + 1200;
      const px = meta.posX + meta.scale * (360 + rand() * 320);
      const py = meta.posY - meta.scale * (320 + rand() * 320);
      const ex = px + (rand() - 0.5) * 600;
      const ey = py + (rand() - 0.5) * 600;

      killsByPlayer.set(killer.steamId, (killsByPlayer.get(killer.steamId) ?? 0) + 1);
      deathsByPlayer.set(victim.steamId, (deathsByPlayer.get(victim.steamId) ?? 0) + 1);

      duels.push({
        matchId: 0,
        round: r,
        tick: kTick,
        mapName: cfg.mapName,
        side: killer.side === 3 ? 'CT' : 'T',
        isOpeningDuel: true,
        won: true,
        playerSteamId: killer.steamId,
        enemySteamId: victim.steamId,
        playerX: px,
        playerY: py,
        enemyX: ex,
        enemyY: ey,
        weapon: kWeapon,
        lossStreak
      });

      timelineEvents.push({
        id: r,
        round: r,
        tick: kTick,
        eventType: 'Kill',
        actorSteamId: killer.steamId,
        actorName: killer.name,
        targetSteamId: victim.steamId,
        targetName: victim.name,
        weapon: kWeapon,
        posX: px,
        posY: py,
        targetX: ex,
        targetY: ey,
        speedRatio: 0.14,
        overshootDeg: 0.4,
        isAbove34Pct: false,
        wasHeadshot: r % 2 === 0,
        isOpeningDuel: true,
        summary: `${killer.name} killed ${victim.name} (${kWeapon.replace('weapon_', '')})`
      });
    }

    const playedAt = new Date(Date.now() - (mIdx + 1) * 86400 * 1000).toISOString();
    const playedAtLocalText = new Date(playedAt).toLocaleString(undefined, {
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    });

    return {
      match: {
        id: 0,
        fileHash: `sample_${cfg.mapName}_${mIdx}`,
        fileName: `sample_${cfg.mapName}.dem`,
        mapName: cfg.mapName,
        mapDisplayName: meta.displayName,
        playedAt,
        playedAtLocalText,
        source: 'Sample',
        scoreCt: cfg.ct,
        scoreT: cfg.t,
        matchResult: cfg.res,
        totalRounds,
        customNote: 'Sample Demo',
        dropdownLabel: `${meta.displayName} • ${playedAtLocalText} • ${cfg.ct}-${cfg.t} ${cfg.res[0]} (Sample) — Sample Demo`
      },
      players: roster.map((pl) => ({
        steamId: pl.steamId,
        name: pl.name,
        kills: (killsByPlayer.get(pl.steamId) ?? 0) + 10,
        deaths: (deathsByPlayer.get(pl.steamId) ?? 0) + 8
      })),
      shots,
      flicks,
      duels,
      replayRounds,
      timelineEvents,
      replayUtilities: [],
      replayBlinds: [],
      chatMessages: [],
      voiceSegments: [],
      roundHabits,
      roundWinners
    };
  });
}

export function buildMatchSummary(bundle: StoredMatchBundle, bookmarks: MatchBookmark[]) {
  return {
    match: bundle.match,
    map: getMapMeta(bundle.match.mapName),
    rounds: bundle.replayRounds.map((r) => r.round),
    winners: bundle.roundWinners,
    scoreboard: computeScoreboard([bundle], bundle.id),
    highlights: computeHighlights([bundle], undefined, 25),
    bookmarks,
    openingKills: bundle.timelineEvents.filter((e) => e.eventType === 'Kill' && e.isOpeningDuel)
  };
}
