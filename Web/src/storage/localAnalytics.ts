import type {
  BuyDisciplineEvent,
  BuyMatchupCell,
  BuyTierStat,
  CalloutZoneStat,
  ChemistryPair,
  DeathDiagnosisItem,
  DuelEvent,
  EconomyAnalyticsResponse,
  FlickEvent,
  HabitLabMetrics,
  KillMatrixEntry,
  MapPoolStat,
  MatchBookmark,
  MatchCardSummary,
  MatchDebriefItem,
  MatchEconomySummary,
  MatchHalfScores,
  MatchHighlight,
  MatchPauseSegment,
  MatchRecord,
  MatchTrendPoint,
  OverviewMetrics,
  ParsedPlayerInfo,
  PersonalRecordsSummary,
  PlayerDetailedStats,
  PlayerRoundEconomy,
  ReplayBlindEvent,
  ReplayUtilityEvent,
  RoundEconomyInfo,
  RoundFeedEvent,
  ScoreBreakdown,
  SessionFatiguePoint,
  ShotEvent,
  SideSplitStats,
  SquadChemistry,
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
  const preAimSamples = flicks
    .map((f) => {
      const y = f.yawDelta100ms ?? 0;
      const p = f.pitchDelta100ms ?? 0;
      return y !== 0 || p !== 0 ? Math.hypot(y, p) : Math.abs(f.overshootDeg ?? 0) * 1.45;
    })
    .filter((v) => v > 0);
  const avgPreAimErrorDeg =
    preAimSamples.length > 0
      ? preAimSamples.reduce((a, b) => a + b, 0) / preAimSamples.length
      : 0;

  const openingDuels = duels.filter((d) => d.isOpeningDuel);
  const openingWins = openingDuels.filter((d) => d.won).length;

  const ctDuels = duels.filter((d) => (d.side || '').toUpperCase() === 'CT');
  const tDuels = duels.filter((d) => (d.side || '').toUpperCase() === 'T');
  const ctWins = ctDuels.filter((d) => d.won).length;
  const tWins = tDuels.filter((d) => d.won).length;
  const ctOpen = ctDuels.filter((d) => d.isOpeningDuel);
  const tOpen = tDuels.filter((d) => d.isOpeningDuel);
  const sideSplit: SideSplitStats = {
    ctDuels: ctDuels.length,
    ctWins,
    ctWinPct: pct(ctWins, ctDuels.length),
    ctOpenDuels: ctOpen.length,
    ctOpenWinPct: pct(ctOpen.filter((d) => d.won).length, ctOpen.length),
    tDuels: tDuels.length,
    tWins,
    tWinPct: pct(tWins, tDuels.length),
    tOpenDuels: tOpen.length,
    tOpenWinPct: pct(tOpen.filter((d) => d.won).length, tOpen.length)
  };

  const normShots = shots.filter((s) => (s.lossStreak ?? 0) < 3);
  const tiltShots = shots.filter((s) => (s.lossStreak ?? 0) >= 3);
  const normFlicks = flicks.filter((f) => (f.lossStreak ?? 0) < 3);
  const tiltFlicks = flicks.filter((f) => (f.lossStreak ?? 0) >= 3);
  const normOpen = openingDuels.filter((d) => (d.lossStreak ?? 0) < 3);
  const tiltOpen = openingDuels.filter((d) => (d.lossStreak ?? 0) >= 3);

  // Aggregate ADR, KAST%, K/D, HS%, Clutches, and Multi-Kills across selected timeframe & player filter
  let totalKills = 0;
  let totalDeaths = 0;
  let totalDmg = 0;
  let totalKastRnds = 0;
  let totalRnds = 0;
  let clutchesWon = 0;
  for (const b of list) {
    for (const p of b.players) {
      if (sid && p.steamId !== sid) continue;
      const rPlayed = p.roundsPlayed && p.roundsPlayed > 0 ? p.roundsPlayed : Math.max(1, b.match.totalRounds);
      totalKills += p.kills;
      totalDeaths += p.deaths;
      totalDmg += p.totalDamage && p.totalDamage > 0 ? p.totalDamage : Math.round(p.kills * 96 + rPlayed * 12);
      totalKastRnds +=
        p.kastRounds && p.kastRounds > 0
          ? p.kastRounds
          : Math.min(rPlayed, Math.round(p.kills * 0.75 + Math.max(0, rPlayed - p.deaths) * 0.85));
      totalRnds += rPlayed;
      clutchesWon += p.clutchesWon ?? 0;
    }
  }
  const hitShots = shots.filter((s) => s.didHit);
  const hsHits = hitShots.filter((s) => s.wasHeadshot).length;
  const hsPct = pct(hsHits, Math.max(1, hitShots.length));
  const multiKills = computeHighlights(list, sid || undefined, 500).length;

  // Buy-tier splits (Pistol / Eco / Force / Full-Buy) when roundEconomies exist
  const tierAcc = new Map<string, { duels: number; wins: number; shots: number; accShots: number }>();
  for (const b of list) {
    if (!b.roundEconomies || b.roundEconomies.length === 0) continue;
    const econByRound = new Map(b.roundEconomies.map((e) => [e.round, e]));
    for (const d of b.duels) {
      if (sid && d.playerSteamId !== sid) continue;
      const ec = econByRound.get(d.round);
      if (!ec) continue;
      const tier = (d.side || '').toUpperCase() === 'CT' ? ec.ctBuyType : ec.tBuyType;
      const cur = tierAcc.get(tier) ?? { duels: 0, wins: 0, shots: 0, accShots: 0 };
      cur.duels++;
      if (d.won) cur.wins++;
      tierAcc.set(tier, cur);
    }
    for (const s of b.shots) {
      if (sid && s.steamId !== sid) continue;
      const ec = econByRound.get(s.round);
      if (!ec) continue;
      const tier = ec.ctBuyType === ec.tBuyType ? ec.ctBuyType : 'Full-Buy';
      const cur = tierAcc.get(tier) ?? { duels: 0, wins: 0, shots: 0, accShots: 0 };
      cur.shots++;
      if (!s.isAbove34Pct) cur.accShots++;
      tierAcc.set(tier, cur);
    }
  }
  const tierOrder = ['Pistol', 'Eco', 'Force', 'Full-Buy'];
  const buyTierStats: BuyTierStat[] = tierOrder
    .filter((t) => tierAcc.has(t))
    .map((t) => {
      const v = tierAcc.get(t)!;
      return {
        tier: t,
        duels: v.duels,
        wins: v.wins,
        duelWinPct: pct(v.wins, v.duels),
        shots: v.shots,
        accurateShots: v.accShots,
        counterStrafePct: pct(v.accShots, v.shots)
      };
    });

  const normAccShots = normShots.filter((s) => !s.isAbove34Pct).length;
  const tiltAccShots = tiltShots.filter((s) => !s.isAbove34Pct).length;
  const normOpenWins = normOpen.filter((d) => d.won).length;
  const tiltOpenWins = tiltOpen.filter((d) => d.won).length;

  return {
    totalMatches: list.length,
    totalFirstShots: shots.length,
    accurateFirstShots: accShots,
    counterStrafeAccuracyPct: pct(accShots, shots.length),
    overflickPct: pct(overflicks, flicks.length),
    overflickCount: overflicks,
    flickTotal: flicks.length,
    underflickPct: pct(underflicks, flicks.length),
    onTargetPct: pct(onTarget, flicks.length),
    avgOvershootDeg: avgOvershoot,
    avgPreAimErrorDeg,
    openingDuelsTotal: openingDuels.length,
    openingDuelWins: openingWins,
    openingDuelWinratePct: pct(openingWins, openingDuels.length),
    adr: totalRnds > 0 ? totalDmg / totalRnds : 0,
    kastPct: pct(totalKastRnds, totalRnds),
    kastRounds: totalKastRnds,
    totalRounds: totalRnds,
    kdRatio: totalDeaths === 0 ? totalKills : totalKills / totalDeaths,
    totalKills,
    totalDeaths,
    headshotPct: hsPct,
    headshotHits: hsHits,
    totalHits: hitShots.length,
    clutchesWon,
    multiKills,
    sideSplit,
    buyTierStats,
    tilt: {
      normalRoundsShots: normShots.length,
      tiltedRoundsShots: tiltShots.length,
      normalAccurateShots: normAccShots,
      tiltedAccurateShots: tiltAccShots,
      normalCounterStrafePct: pct(normAccShots, normShots.length),
      tiltedCounterStrafePct: pct(tiltAccShots, tiltShots.length),
      normalOverflickPct: pct(normFlicks.filter((f) => f.classification === 'Overflick').length, normFlicks.length),
      tiltedOverflickPct: pct(tiltFlicks.filter((f) => f.classification === 'Overflick').length, tiltFlicks.length),
      normalOpeningWinPct: pct(normOpenWins, normOpen.length),
      tiltedOpeningWinPct: pct(tiltOpenWins, tiltOpen.length),
      normalOpenWins: normOpenWins,
      normalOpenTotal: normOpen.length,
      tiltedOpenWins: tiltOpenWins,
      tiltedOpenTotal: tiltOpen.length
    }
  };
}

export function computeMatchCards(bundles: StoredMatchBundle[], steamId?: string): MatchCardSummary[] {
  const sid = steamId?.trim() || '';
  return bundles.map((b) => {
    const pList = sid ? b.players.filter((p) => p.steamId === sid) : b.players;
    const targetPlayers = pList.length > 0 ? pList : b.players;
    let kills = 0;
    let deaths = 0;
    let assists = 0;
    let totalDamage = 0;
    let kastRounds = 0;
    let totalRounds = 0;
    let clutchesWon = 0;
    for (const p of targetPlayers) {
      const r = p.roundsPlayed && p.roundsPlayed > 0 ? p.roundsPlayed : Math.max(1, b.match.totalRounds);
      kills += p.kills;
      deaths += p.deaths;
      assists += p.assists ?? 0;
      clutchesWon += p.clutchesWon ?? 0;
      totalDamage += p.totalDamage && p.totalDamage > 0 ? p.totalDamage : Math.round(p.kills * 96 + r * 12);
      kastRounds += p.kastRounds && p.kastRounds > 0 ? p.kastRounds : Math.min(r, Math.round(p.kills * 0.75 + Math.max(0, r - p.deaths) * 0.85));
      totalRounds += r;
    }

    const shots = b.shots.filter((s) => !sid || s.steamId === sid);
    const accShots = shots.filter((s) => !s.isAbove34Pct).length;
    const hitShots = shots.filter((s) => s.didHit);
    const hsPct = pct(hitShots.filter((s) => s.wasHeadshot).length, hitShots.length);
    const open = b.duels.filter((d) => d.isOpeningDuel && (!sid || d.playerSteamId === sid));
    const openWins = open.filter((d) => d.won).length;
    const topPlayer = [...b.players].sort((a, c) => c.kills - a.kills)[0];

    const adr = totalRounds > 0 ? totalDamage / totalRounds : 0;
    const kastPct = pct(kastRounds, totalRounds);
    const denomRounds = Math.max(1, totalRounds);
    const kpr = kills / denomRounds;
    const dpr = deaths / denomRounds;
    const apr = assists / denomRounds;
    const impact = 2.13 * kpr + 0.42 * apr - 0.41;
    const hltvRating = Math.max(
      0.1,
      0.0073 * kastPct + 0.3591 * kpr - 0.5329 * dpr + 0.2372 * impact + 0.0032 * adr + 0.1587
    );
    const grade =
      hltvRating >= 1.3 ? 'S' :
      hltvRating >= 1.12 ? 'A' :
      hltvRating >= 0.95 ? 'B' :
      hltvRating >= 0.8 ? 'C' : 'D';

    return {
      match: b.match,
      kills,
      deaths,
      assists,
      adr,
      kastPct,
      kastRounds,
      totalRounds,
      kdRatio: deaths === 0 ? kills : kills / deaths,
      headshotPct: hsPct,
      hltvRating,
      grade,
      clutchesWon,
      counterStrafePct: pct(accShots, shots.length),
      accurateFirstShots: accShots,
      totalFirstShots: shots.length,
      openingWins: openWins,
      openingDuels: open.length,
      openingWinPct: pct(openWins, open.length),
      mvpName: topPlayer?.name ?? '',
      playerCount: b.players.length,
      playerNames: b.players.map((p) => p.name)
    };
  });
}

export function computeMultiMatchAnalytics(
  bundles: StoredMatchBundle[],
  matchIds: number[],
  steamId?: string
) {
  const idSet = new Set(matchIds);
  const selected = bundles.filter((b) => idSet.has(b.id));
  const wins = selected.filter((b) => b.match.matchResult === 'Win').length;
  const losses = selected.filter((b) => b.match.matchResult === 'Loss').length;
  const draws = selected.length - wins - losses;

  return {
    matchCount: selected.length,
    wins,
    losses,
    draws,
    metrics: computeOverviewMetrics(selected, steamId, 'all'),
    scoreboard: computeScoreboard(selected),
    mapPool: computeMapPool(selected, steamId, 'all'),
    players: computeKnownPlayers(selected)
  };
}

export function computePersonalRecords(bundles: StoredMatchBundle[], steamId?: string): PersonalRecordsSummary {
  const sid = steamId?.trim() || '';
  if (bundles.length === 0) return {};

  let bestAdr: PersonalRecordsSummary['bestAdr'];
  let bestCs: PersonalRecordsSummary['bestCs'];
  let mostKills: PersonalRecordsSummary['mostKills'];

  for (const b of bundles) {
    const pList = sid ? b.players.filter((p) => p.steamId === sid) : b.players;
    for (const p of pList) {
      const rnds = p.roundsPlayed && p.roundsPlayed > 0 ? p.roundsPlayed : Math.max(1, b.match.totalRounds);
      const dmg = p.totalDamage && p.totalDamage > 0 ? p.totalDamage : Math.round(p.kills * 96 + rnds * 12);
      const adr = dmg / rnds;
      if (!bestAdr || adr > bestAdr.value) {
        bestAdr = { value: adr, map: b.match.mapDisplayName, matchId: b.id };
      }
      if (!mostKills || p.kills > mostKills.value) {
        mostKills = { value: p.kills, map: b.match.mapDisplayName, matchId: b.id };
      }
    }
    const sh = b.shots.filter((s) => !sid || s.steamId === sid);
    if (sh.length >= 6) {
      const cs = pct(sh.filter((s) => !s.isAbove34Pct).length, sh.length);
      if (!bestCs || cs > bestCs.value) {
        bestCs = { value: cs, map: b.match.mapDisplayName, matchId: b.id };
      }
    }
  }

  let first5VsLast5: PersonalRecordsSummary['first5VsLast5'];
  if (bundles.length >= 2) {
    const sliceLen = Math.min(5, Math.floor(bundles.length / 2));
    const recent = bundles.slice(0, sliceLen);
    const early = bundles.slice(bundles.length - sliceLen);
    const calc = (arr: StoredMatchBundle[]) => {
      const s = arr.flatMap((x) => x.shots).filter((x) => !sid || x.steamId === sid);
      const o = arr.flatMap((x) => x.duels).filter((x) => x.isOpeningDuel && (!sid || x.playerSteamId === sid));
      return {
        cs: pct(s.filter((x) => !x.isAbove34Pct).length, s.length),
        openWr: pct(o.filter((x) => x.won).length, o.length)
      };
    };
    const eStats = calc(early);
    const rStats = calc(recent);
    first5VsLast5 = {
      earlyCs: eStats.cs,
      recentCs: rStats.cs,
      earlyOpenWr: eStats.openWr,
      recentOpenWr: rStats.openWr
    };
  }

  return { bestAdr, bestCs, mostKills, first5VsLast5 };
}

export function computeKnownPlayers(bundles: StoredMatchBundle[]): ParsedPlayerInfo[] {
  const map = new Map<string, ParsedPlayerInfo>();
  for (const b of bundles) {
    for (const p of b.players) {
      const cur = map.get(p.steamId);
      if (cur) {
        cur.kills += p.kills;
        cur.deaths += p.deaths;
        cur.assists = (cur.assists ?? 0) + (p.assists ?? 0);
        cur.flashAssists = (cur.flashAssists ?? 0) + (p.flashAssists ?? 0);
        cur.totalDamage = (cur.totalDamage ?? 0) + (p.totalDamage ?? 0);
        cur.kastRounds = (cur.kastRounds ?? 0) + (p.kastRounds ?? 0);
        cur.roundsPlayed = (cur.roundsPlayed ?? 0) + (p.roundsPlayed ?? b.match.totalRounds);
        cur.clutchesWon = (cur.clutchesWon ?? 0) + (p.clutchesWon ?? 0);
      } else {
        map.set(p.steamId, { ...p, roundsPlayed: p.roundsPlayed ?? b.match.totalRounds });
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
        counterStrafePct: Number(pct(shots.filter((s) => !s.isAbove34Pct).length, shots.length).toFixed(2)),
        overflickPct: Number(pct(flicks.filter((f) => f.classification === 'Overflick').length, flicks.length).toFixed(2)),
        openingWinPct: Number(pct(open.filter((d) => d.won).length, open.length).toFixed(2))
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

    // Detect 1vX clutches from round kills + team roster + round winner
    const ctBase = b.players.filter((p) => p.finalTeam === 3).map((p) => p.steamId);
    const tBase = b.players.filter((p) => p.finalTeam === 2).map((p) => p.steamId);
    if (ctBase.length >= 3 && tBase.length >= 3) {
      const nameBySid = new Map(b.players.map((p) => [p.steamId, p.name]));
      const killsByRound = new Map<number, typeof b.timelineEvents>();
      for (const ev of b.timelineEvents) {
        if (ev.eventType !== 'Kill') continue;
        if (!killsByRound.has(ev.round)) killsByRound.set(ev.round, []);
        killsByRound.get(ev.round)!.push(ev);
      }
      for (const [round, rKills] of killsByRound.entries()) {
        const winnerSide = b.roundWinners[String(round)] ?? 0;
        if (winnerSide !== 2 && winnerSide !== 3) continue;
        // Halftime side swap in MR12 (rounds <= 12 are opposite of finalTeam if match went past R12)
        const wentSecondHalf = b.match.totalRounds > 12;
        const swap = wentSecondHalf && round <= 12;
        const aliveCt = new Set(swap ? tBase : ctBase);
        const aliveT = new Set(swap ? ctBase : tBase);
        const sortedKills = [...rKills].sort((a, b2) => a.tick - b2.tick);
        let clutchSid = '';
        let clutchVs = 0;
        let clutchTick = 0;

        for (const k of sortedKills) {
          aliveCt.delete(k.targetSteamId);
          aliveT.delete(k.targetSteamId);
          if (!clutchSid) {
            if (winnerSide === 3 && aliveCt.size === 1 && aliveT.size >= 1) {
              clutchSid = Array.from(aliveCt)[0];
              clutchVs = aliveT.size;
              clutchTick = k.tick;
            } else if (winnerSide === 2 && aliveT.size === 1 && aliveCt.size >= 1) {
              clutchSid = Array.from(aliveT)[0];
              clutchVs = aliveCt.size;
              clutchTick = k.tick;
            }
          }
        }
        if (clutchSid && clutchVs >= 1 && (!sid || clutchSid === sid)) {
          const dup = results.some((r) => r.matchId === b.id && r.round === round && r.playerSteamId === clutchSid);
          if (!dup) {
            results.push({
              matchId: b.id,
              mapDisplayName: b.match.mapDisplayName,
              playedAtText: b.match.playedAtLocalText,
              round,
              firstKillTick: clutchTick,
              playerSteamId: clutchSid,
              playerName: nameBySid.get(clutchSid) ?? clutchSid,
              kills: clutchVs,
              tag: `1v${clutchVs}`
            });
          }
        }
      }
    }
  }
  return results.sort((a, b) => b.kills - a.kills || b.matchId - a.matchId).slice(0, limit);
}

export function computeSquadChemistry(bundles: StoredMatchBundle[], matchId?: number): SquadChemistry {
  const subset = matchId ? bundles.filter((b) => b.id === matchId) : bundles;
  const tradeMap = new Map<string, ChemistryPair>();
  const flashMap = new Map<string, ChemistryPair>();

  for (const b of subset) {
    const kills = b.timelineEvents
      .filter((e) => e.eventType === 'Kill')
      .sort((a, b2) => a.round - b2.round || a.tick - b2.tick);

    for (let i = 0; i < kills.length; i++) {
      const k = kills[i];
      // Trade detection: k killed someone who killed k's teammate within 4s (256 ticks)
      for (let j = i - 1; j >= 0; j--) {
        const prev = kills[j];
        if (prev.round !== k.round || k.tick - prev.tick > 256) break;
        if (prev.actorSteamId === k.targetSteamId && prev.targetSteamId !== k.actorSteamId) {
          const key = `${k.actorSteamId}->${prev.targetSteamId}`;
          const cur = tradeMap.get(key);
          if (cur) cur.count++;
          else {
            tradeMap.set(key, {
              playerA: k.actorName,
              playerB: prev.targetName,
              count: 1,
              label: `${k.actorName} traded ${prev.targetName}`
            });
          }
          break;
        }
      }

      // Flash-assist duo detection: victim was blinded by a teammate of the killer
      const activeBlind = b.replayBlinds.find(
        (bl) =>
          bl.round === k.round &&
          bl.victimSteamId === k.targetSteamId &&
          k.tick >= bl.startTick &&
          k.tick <= bl.endTick + 64 &&
          bl.attackerSteamId !== k.actorSteamId &&
          bl.attackerSteamId !== k.targetSteamId
      );
      if (activeBlind) {
        const key = `${activeBlind.attackerSteamId}->${k.actorSteamId}`;
        const cur = flashMap.get(key);
        if (cur) cur.count++;
        else {
          flashMap.set(key, {
            playerA: activeBlind.attackerName,
            playerB: k.actorName,
            count: 1,
            label: `${activeBlind.attackerName} flashed for ${k.actorName}`
          });
        }
      }
    }
  }

  return {
    tradeDuos: Array.from(tradeMap.values()).sort((a, b) => b.count - a.count).slice(0, 6),
    flashDuos: Array.from(flashMap.values()).sort((a, b) => b.count - a.count).slice(0, 6)
  };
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
  const playerMap = new Map<
    string,
    {
      name: string;
      matches: number;
      rounds: number;
      kills: number;
      deaths: number;
      assists: number;
      flashAssists: number;
      totalDamage: number;
      kastRounds: number;
      clutchesWon: number;
      finalTeam: number;
    }
  >();

  for (const b of subset) {
    for (const p of b.players) {
      const rPlayed = p.roundsPlayed && p.roundsPlayed > 0 ? p.roundsPlayed : Math.max(1, b.match.totalRounds);
      const dmg = p.totalDamage && p.totalDamage > 0 ? p.totalDamage : Math.round(p.kills * 96 + rPlayed * 12);
      const kastR =
        p.kastRounds && p.kastRounds > 0
          ? p.kastRounds
          : Math.min(rPlayed, Math.round(p.kills * 0.75 + Math.max(0, rPlayed - p.deaths) * 0.85));
      const cur = playerMap.get(p.steamId);
      if (cur) {
        cur.matches++;
        cur.rounds += rPlayed;
        cur.kills += p.kills;
        cur.deaths += p.deaths;
        cur.assists += p.assists ?? 0;
        cur.flashAssists += p.flashAssists ?? 0;
        cur.totalDamage += dmg;
        cur.kastRounds += kastR;
        cur.clutchesWon += p.clutchesWon ?? 0;
        if (p.finalTeam) cur.finalTeam = p.finalTeam;
      } else {
        playerMap.set(p.steamId, {
          name: p.name,
          matches: 1,
          rounds: rPlayed,
          kills: p.kills,
          deaths: p.deaths,
          assists: p.assists ?? 0,
          flashAssists: p.flashAssists ?? 0,
          totalDamage: dmg,
          kastRounds: kastR,
          clutchesWon: p.clutchesWon ?? 0,
          finalTeam: p.finalTeam ?? 0
        });
      }
    }
  }

  // Fallback team detection from replay frames if finalTeam wasn't persisted in older bundles
  if (matchId && subset.length === 1) {
    const firstRound = subset[0].replayRounds[0];
    const firstFrame = firstRound?.frames[0];
    if (firstFrame) {
      for (const pl of firstFrame.players) {
        const entry = playerMap.get(pl.steamId);
        if (entry && !entry.finalTeam && (pl.side === 2 || pl.side === 3)) {
          entry.finalTeam = pl.side;
        }
      }
    }
  }

  // Count multi-kills (2K+) per player across subset
  const multiKillCounts = new Map<string, number>();
  for (const b of subset) {
    const byRoundPlayer = new Map<string, number>();
    for (const ev of b.timelineEvents) {
      if (ev.eventType !== 'Kill' || !ev.actorSteamId || ev.actorSteamId === '0') continue;
      const k = `${ev.round}_${ev.actorSteamId}`;
      byRoundPlayer.set(k, (byRoundPlayer.get(k) ?? 0) + 1);
    }
    for (const [key, cnt] of byRoundPlayer.entries()) {
      if (cnt >= 2) {
        const sid = key.split('_')[1];
        multiKillCounts.set(sid, (multiKillCounts.get(sid) ?? 0) + 1);
      }
    }
  }

  const allShots = subset.flatMap((b) => b.shots);
  const allFlicks = subset.flatMap((b) => b.flicks);
  const allDuels = subset.flatMap((b) => b.duels);
  const allHabits = subset.flatMap((b) => b.roundHabits);

  const rows: PlayerDetailedStats[] = Array.from(playerMap.entries()).map(([sid, info]) => {
    const shots = allShots.filter((s) => s.steamId === sid);
    const flicks = allFlicks.filter((f) => f.steamId === sid);
    const open = allDuels.filter((d) => d.playerSteamId === sid && d.isOpeningDuel);
    const habits = allHabits.filter((h) => h.steamId === sid);

    const openingWins = open.filter((d) => d.won).length;
    const openingLosses = open.length - openingWins;
    const kdRatio = info.deaths === 0 ? info.kills : info.kills / info.deaths;
    const kpr = info.rounds === 0 ? 0 : info.kills / info.rounds;
    const adr = info.rounds === 0 ? 0 : info.totalDamage / info.rounds;
    const kastPct = pct(info.kastRounds, info.rounds);
    const hitShots = shots.filter((s) => s.didHit);
    const hsPct = pct(hitShots.filter((s) => s.wasHeadshot).length, Math.max(1, hitShots.length));
    const csPct = pct(shots.filter((s) => !s.isAbove34Pct).length, shots.length);
    const overPct = pct(flicks.filter((f) => f.classification === 'Overflick').length, flicks.length);
    const underPct = pct(flicks.filter((f) => f.classification === 'Underflick').length, flicks.length);
    const avgOver = flicks.length > 0 ? flicks.reduce((a, f) => a + Math.abs(f.overshootDeg ?? 0), 0) / flicks.length : 0;
    const openWr = pct(openingWins, open.length);

    const tradeKills = habits.reduce((a, h) => a + (h.tradeKills ?? 0), 0);
    const untradedDeaths = habits.reduce((a, h) => a + (h.untradedDeaths ?? 0), 0);
    const enemiesBlinded = habits.reduce((a, h) => a + (h.enemiesBlinded ?? 0), 0);
    const avgUnusedUtil = habits.length > 0 ? habits.reduce((a, h) => a + (h.unusedUtilityValue ?? 0), 0) / habits.length : 0;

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

    // Auto-detect CS2 Role Badge
    const awpShots = shots.filter((s) => s.weapon.includes('awp')).length;
    let roleBadge = 'Rifler';
    if (shots.length >= 4 && awpShots / shots.length >= 0.35) roleBadge = 'AWPer';
    else if (open.length >= Math.max(3, info.rounds * 0.22)) roleBadge = 'Entry';
    else if (info.clutchesWon >= 2) roleBadge = 'Clutch';
    else if (info.flashAssists >= 2 || enemiesBlinded >= Math.max(4, info.rounds * 0.35)) roleBadge = 'Support';
    else if (tradeKills >= Math.max(3, info.rounds * 0.18)) roleBadge = 'Trader';

    // Actionable Strengths & Leaks for player & teammates
    const strengths: string[] = [];
    const leaks: string[] = [];
    if (csPct >= 82 && shots.length >= 5) strengths.push(`Crisp Counter-Strafe (${csPct.toFixed(2)}%)`);
    if (adr >= 85) strengths.push(`High Damage (${adr.toFixed(2)} ADR)`);
    if (kastPct >= 75) strengths.push(`Reliable KAST (${kastPct.toFixed(2)}%)`);
    if (openWr >= 58 && open.length >= 3) strengths.push(`Strong Entry (${openingWins}-${openingLosses})`);
    if (hsPct >= 52 && hitShots.length >= 5) strengths.push(`Headhunter (${hsPct.toFixed(2)}% HS)`);
    if (tradeKills >= 3 && tradeKills >= untradedDeaths) strengths.push(`Great Trader (${tradeKills} trades)`);

    if (csPct < 68 && shots.length >= 5) leaks.push(`Moving on 1st Shot (${(100 - csPct).toFixed(2)}%)`);
    if (overPct >= 34 && flicks.length >= 5) leaks.push(`High Overflick (${overPct.toFixed(2)}%)`);
    if (avgUnusedUtil >= 280) leaks.push(`Dying w/ $${avgUnusedUtil.toFixed(2)} Util`);
    if (untradedDeaths >= 4 && untradedDeaths > tradeKills * 1.5) leaks.push(`Isolated Deaths (${untradedDeaths} untraded)`);
    if (tiltDelta > 7) leaks.push(`Tilt Drop (-${tiltDelta.toFixed(2)}% CS)`);

    const dpr = info.deaths / Math.max(1, info.rounds);
    const apr = info.assists / Math.max(1, info.rounds);
    const impact = 2.13 * kpr + 0.42 * apr - 0.41;
    const hltvRating = Math.max(
      0.1,
      0.0073 * kastPct + 0.3591 * kpr - 0.5329 * dpr + 0.2372 * impact + 0.0032 * adr + 0.1587
    );

    return {
      steamId: sid,
      playerName: info.name,
      matchesPlayed: info.matches,
      totalRounds: info.rounds,
      kills: info.kills,
      deaths: info.deaths,
      assists: info.assists,
      flashAssists: info.flashAssists,
      adr,
      kastPct,
      clutchesWon: info.clutchesWon,
      multiKills: multiKillCounts.get(sid) ?? 0,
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
      openingWins,
      openingLosses,
      openingDuelWinPct: openWr,
      tradeKills,
      untradedDeaths,
      enemiesBlinded,
      avgUnusedUtil,
      tiltCounterStrafeDelta: tiltDelta,
      score: breakdown.totalScore,
      grade: breakdown.grade,
      hltvRating,
      mvpCount: 0,
      isMvp: false,
      finalTeam: info.finalTeam,
      roleBadge,
      strengths: strengths.slice(0, 2),
      leaks: leaks.slice(0, 2),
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
): {
  summary: HabitLabMetrics;
  fatigue: SessionFatiguePoint[];
  warmup: WarmupDrill[];
  deathDiagnosis: DeathDiagnosisItem[];
  totalDeathsAnalyzed: number;
} {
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
      avgCounterStrafePct: Number(pct(sh.filter((s) => !s.isAbove34Pct).length, sh.length).toFixed(2)),
      avgOverflickPct: Number(pct(fl.filter((f) => f.classification === 'Overflick').length, fl.length).toFixed(2)),
      sampleMatches: 1
    };
  });

  const overview = computeOverviewMetrics(bundles, steamId, timeframe);
  const warmup: WarmupDrill[] = [];
  if (overview.counterStrafeAccuracyPct < 78) {
    warmup.push({
      title: 'A-D Counter-Strafe Stop Drill',
      duration: '8 min',
      targetLeak: `Counter-Strafe (${overview.counterStrafeAccuracyPct.toFixed(2)}%)`,
      instructions: 'In Aim Botz or Refrag, fire only 2-bullet bursts after a crisp opposite-key tap. Focus on zero movement blur before bullet #1.'
    });
  }
  if (overview.overflickPct > 28) {
    warmup.push({
      title: 'Slow-to-Fast Micro-Correction',
      duration: '6 min',
      targetLeak: `Overflick Rate (${overview.overflickPct.toFixed(2)}%)`,
      instructions: 'Under-aim slightly on wide flicks and finish with a wrist micro-adjustment instead of snapping past the head.'
    });
  }
  if (summary.avgUnusedUtilityDollars > 250) {
    warmup.push({
      title: 'Early-Round Utility Discipline',
      duration: '5 min',
      targetLeak: `Unused Utility ($${summary.avgUnusedUtilityDollars.toFixed(2)}/death)`,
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

  // Death Diagnosis ("Why You're Dying") across filtered matches
  let totalDeathsAnalyzed = 0;
  const diag = {
    untraded: { count: 0, sample: undefined as { m: number; r: number; t: number } | undefined },
    noReturn: { count: 0, sample: undefined as { m: number; r: number; t: number } | undefined },
    moving: { count: 0, sample: undefined as { m: number; r: number; t: number } | undefined },
    flashed: { count: 0, sample: undefined as { m: number; r: number; t: number } | undefined },
    unusedUtil: { count: 0, sample: undefined as { m: number; r: number; t: number } | undefined }
  };

  for (const b of list) {
    const kills = b.timelineEvents.filter((e) => e.eventType === 'Kill');
    const habitByKey = new Map<string, typeof b.roundHabits[number]>();
    for (const h of b.roundHabits) habitByKey.set(`${h.round}_${h.steamId}`, h);

    for (const k of kills) {
      if (sid && k.targetSteamId !== sid) continue;
      totalDeathsAnalyzed++;
      const sample = { m: b.id, r: k.round, t: Math.max(0, k.tick - 96) };

      const wasTraded = kills.some(
        (other) =>
          other.round === k.round &&
          other.tick > k.tick &&
          other.tick - k.tick <= 256 &&
          other.targetSteamId === k.actorSteamId
      );
      if (!wasTraded) {
        diag.untraded.count++;
        if (!diag.untraded.sample) diag.untraded.sample = sample;
      }

      const vShots = b.shots.filter(
        (s) => s.round === k.round && s.steamId === k.targetSteamId && s.tick >= k.tick - 192 && s.tick <= k.tick + 16
      );
      if (vShots.length === 0) {
        diag.noReturn.count++;
        if (!diag.noReturn.sample) diag.noReturn.sample = sample;
      } else if (vShots.some((s) => s.isAbove34Pct)) {
        diag.moving.count++;
        if (!diag.moving.sample) diag.moving.sample = sample;
      }

      const wasFlashed = b.replayBlinds.some(
        (bl) => bl.round === k.round && bl.victimSteamId === k.targetSteamId && k.tick >= bl.startTick && k.tick <= bl.endTick
      );
      if (wasFlashed) {
        diag.flashed.count++;
        if (!diag.flashed.sample) diag.flashed.sample = sample;
      }

      const rh = habitByKey.get(`${k.round}_${k.targetSteamId}`);
      if (rh && rh.unusedUtilityValue >= 400) {
        diag.unusedUtil.count++;
        if (!diag.unusedUtil.sample) diag.unusedUtil.sample = sample;
      }
    }
  }

  const deathDiagnosis: DeathDiagnosisItem[] = [
    { key: 'untraded', label: 'Untraded Deaths', count: diag.untraded.count, pct: pct(diag.untraded.count, totalDeathsAnalyzed), color: '#ef4444', sampleMatchId: diag.untraded.sample?.m, sampleRound: diag.untraded.sample?.r, sampleTick: diag.untraded.sample?.t },
    { key: 'noReturn', label: 'Caught Off-Guard (No Shot Fired)', count: diag.noReturn.count, pct: pct(diag.noReturn.count, totalDeathsAnalyzed), color: '#f97316', sampleMatchId: diag.noReturn.sample?.m, sampleRound: diag.noReturn.sample?.r, sampleTick: diag.noReturn.sample?.t },
    { key: 'unusedUtil', label: 'Died With $400+ Utility', count: diag.unusedUtil.count, pct: pct(diag.unusedUtil.count, totalDeathsAnalyzed), color: '#eab308', sampleMatchId: diag.unusedUtil.sample?.m, sampleRound: diag.unusedUtil.sample?.r, sampleTick: diag.unusedUtil.sample?.t },
    { key: 'moving', label: 'Caught Moving (>34% Speed)', count: diag.moving.count, pct: pct(diag.moving.count, totalDeathsAnalyzed), color: '#38bdf8', sampleMatchId: diag.moving.sample?.m, sampleRound: diag.moving.sample?.r, sampleTick: diag.moving.sample?.t },
    { key: 'flashed', label: 'Died While Blinded', count: diag.flashed.count, pct: pct(diag.flashed.count, totalDeathsAnalyzed), color: '#a855f7', sampleMatchId: diag.flashed.sample?.m, sampleRound: diag.flashed.sample?.r, sampleTick: diag.flashed.sample?.t }
  ].sort((a, b) => b.count - a.count);

  return { summary, fatigue, warmup, deathDiagnosis, totalDeathsAnalyzed };
}

export function computeRadarDuels(
  bundles: StoredMatchBundle[],
  mapName: string,
  side?: string,
  openingOnly?: boolean,
  steamId?: string
): {
  playedMaps: string[];
  duels: DuelEvent[];
  zones: CalloutZoneStat[];
  utilities: ReplayUtilityEvent[];
  blinds: ReplayBlindEvent[];
} {
  const sid = steamId?.trim() || '';
  const targetMap = mapName.toLowerCase();
  const playedMaps = Array.from(new Set(bundles.map((b) => b.match.mapName)));
  const mapBundles = bundles.filter((b) => b.match.mapName.toLowerCase() === targetMap);
  const duels = mapBundles
    .flatMap((b) => b.duels)
    .filter((d) => {
      if (sid && d.playerSteamId !== sid) return false;
      if (side && d.side.toLowerCase() !== side.toLowerCase()) return false;
      if (openingOnly && !d.isOpeningDuel) return false;
      return true;
    });

  // Map duels to nearest callout zone
  const meta = getMapMeta(mapName);
  const zoneMap = new Map<string, { duels: number; wins: number; losses: number; openingDuels: number }>();
  if (meta.callouts.length > 0) {
    for (const d of duels) {
      let bestName = meta.callouts[0].name;
      let bestDist2 = Infinity;
      for (const c of meta.callouts) {
        const dx = d.playerX - c.worldX;
        const dy = d.playerY - c.worldY;
        const dist2 = dx * dx + dy * dy;
        if (dist2 < bestDist2) {
          bestDist2 = dist2;
          bestName = c.name;
        }
      }
      const cur = zoneMap.get(bestName) ?? { duels: 0, wins: 0, losses: 0, openingDuels: 0 };
      cur.duels++;
      if (d.won) cur.wins++;
      else cur.losses++;
      if (d.isOpeningDuel) cur.openingDuels++;
      zoneMap.set(bestName, cur);
    }
  }
  const zones: CalloutZoneStat[] = Array.from(zoneMap.entries())
    .map(([callout, z]) => ({
      callout,
      duels: z.duels,
      wins: z.wins,
      losses: z.losses,
      winratePct: pct(z.wins, z.duels),
      openingDuels: z.openingDuels
    }))
    .sort((a, b) => b.duels - a.duels);

  const sideByte = side?.toUpperCase() === 'CT' ? 3 : side?.toUpperCase() === 'T' ? 2 : 0;
  const utilities = mapBundles
    .flatMap((b) => b.replayUtilities)
    .filter((u) => {
      if (sid && u.throwerSteamId !== sid) return false;
      if (sideByte && u.side !== sideByte) return false;
      return true;
    });

  const blinds = mapBundles
    .flatMap((b) => b.replayBlinds)
    .filter((bl) => {
      if (sid && bl.attackerSteamId !== sid) return false;
      return true;
    });

  return { playedMaps, duels, zones, utilities, blinds };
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
        targetSteamId: m.targetSteamId ? String(m.targetSteamId) : undefined,
        targetPlayerName: m.targetPlayerName ? String(m.targetPlayerName) : undefined,
        customNote,
        dropdownLabel: customNote ? `${baseLabel} — ${customNote}` : baseLabel
      },
      players: (raw.players ?? []).map((p: any) => ({
        steamId: String(p.steamId),
        name: p.name ?? 'Player',
        kills: Number(p.kills ?? 0),
        deaths: Number(p.deaths ?? 0),
        assists: Number(p.assists ?? 0),
        flashAssists: Number(p.flashAssists ?? 0),
        totalDamage: Number(p.totalDamage ?? 0),
        kastRounds: Number(p.kastRounds ?? 0),
        roundsPlayed: Number(p.roundsPlayed ?? 0),
        clutchesWon: Number(p.clutchesWon ?? 0),
        finalTeam: Number(p.finalTeam ?? 0)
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
        yawDelta100ms: Number(f.yawDelta100ms ?? 0),
        pitchDelta100ms: Number(f.pitchDelta100ms ?? 0),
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
      // Support both compact tuple replay rounds (v2 low-RAM wire format) and legacy verbose frames
      replayRounds: (raw.replayRounds ?? []).map((r: any) => {
        if (Array.isArray(r.compactFrames)) {
          const sids: string[] = r.steamIds ?? [];
          const names: string[] = r.names ?? [];
          const weapons: string[] = r.weapons ?? [];
          const frames = r.compactFrames.map((cf: any) => ({
            tick: Number(cf.tick),
            players: (cf.p ?? []).map((t: number[]) => ({
              steamId: sids[t[0]] ?? '0',
              name: names[t[0]] ?? 'Player',
              side: t[1] ?? 0,
              posX: t[2] ?? 0,
              posY: t[3] ?? 0,
              posZ: t[4] ?? 0,
              yaw: t[5] ?? 0,
              health: t[6] ?? 0,
              isAlive: ((t[7] ?? 0) & 1) !== 0,
              isFiring: ((t[7] ?? 0) & 2) !== 0,
              activeWeapon: weapons[t[8]] ?? '',
              utilityMask: t[9] ?? 0
            }))
          }));
          return {
            matchId: 0,
            round: Number(r.round),
            startTick: Number(r.startTick),
            endTick: Number(r.endTick),
            frames
          };
        }
        return {
          matchId: 0,
          round: Number(r.round),
          startTick: Number(r.startTick),
          endTick: Number(r.endTick),
          frames: r.frames ?? []
        };
      }),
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
        enemyBlindSec: Number(h.enemyBlindDurationSec ?? h.enemyBlindSec ?? 0),
        teamFlashes: Number(h.teamFlashes ?? 0),
        selfFlashes: Number(h.selfFlashes ?? 0),
        tradeKills: Number(h.tradeKills ?? 0),
        untradedDeaths: Number(h.untradedDeaths ?? 0),
        avgTtdMs: Number(h.avgTtdMs ?? 0),
        tapCount: Number(h.tapEngagements ?? h.tapCount ?? 0),
        burstCount: Number(h.burstEngagements ?? h.burstCount ?? 0),
        sprayCount: Number(h.sprayEngagements ?? h.sprayCount ?? 0)
      })),
      roundEconomies: (raw.roundEconomies ?? []).map((ec: any) => ({
        round: Number(ec.round ?? 1),
        ctEquipValue: Number(ec.ctEquipValue ?? 0),
        tEquipValue: Number(ec.tEquipValue ?? 0),
        ctBuyType: String(ec.ctBuyType ?? 'Full-Buy'),
        tBuyType: String(ec.tBuyType ?? 'Full-Buy'),
        isOvertime: ec.isOvertime !== undefined ? Boolean(ec.isOvertime) : Number(ec.round ?? 1) >= 25,
        winnerSide: ec.winnerSide ? String(ec.winnerSide) : undefined,
        winReason: ec.winReason ? String(ec.winReason) : undefined,
        ctAliveAtFreezeEnd: ec.ctAliveAtFreezeEnd !== undefined ? Number(ec.ctAliveAtFreezeEnd) : undefined,
        tAliveAtFreezeEnd: ec.tAliveAtFreezeEnd !== undefined ? Number(ec.tAliveAtFreezeEnd) : undefined,
        ctCashStart: ec.ctCashStart !== undefined ? Number(ec.ctCashStart) : undefined,
        tCashStart: ec.tCashStart !== undefined ? Number(ec.tCashStart) : undefined,
        ctCashSpent: ec.ctCashSpent !== undefined ? Number(ec.ctCashSpent) : undefined,
        tCashSpent: ec.tCashSpent !== undefined ? Number(ec.tCashSpent) : undefined,
        ctSavedPlayers: ec.ctSavedPlayers !== undefined ? Number(ec.ctSavedPlayers) : undefined,
        tSavedPlayers: ec.tSavedPlayers !== undefined ? Number(ec.tSavedPlayers) : undefined,
        ctSavedEquipValue: ec.ctSavedEquipValue !== undefined ? Number(ec.ctSavedEquipValue) : undefined,
        tSavedEquipValue: ec.tSavedEquipValue !== undefined ? Number(ec.tSavedEquipValue) : undefined,
        ctLossStreak: ec.ctLossStreak !== undefined ? Number(ec.ctLossStreak) : undefined,
        tLossStreak: ec.tLossStreak !== undefined ? Number(ec.tLossStreak) : undefined
      })),
      playerRoundEconomies: (raw.playerRoundEconomies ?? []).map((pe: any) => ({
        round: Number(pe.round ?? 1),
        steamId: String(pe.steamId ?? '0'),
        side: String(pe.side ?? 'CT').toUpperCase(),
        cashStart: Number(pe.cashStart ?? 0),
        cashSpent: Number(pe.cashSpent ?? 0),
        cashRemaining: Number(pe.cashRemaining ?? 0),
        equipValue: Number(pe.equipValue ?? 0),
        carriedOverEquipValue: Number(pe.carriedOverEquipValue ?? 0),
        damageDealt: Number(pe.damageDealt ?? 0),
        kills: Number(pe.kills ?? 0),
        died: Boolean(pe.died),
        survivedOnLoss: Boolean(pe.survivedOnLoss),
        teamBuyType: String(pe.teamBuyType ?? 'Full-Buy')
      })),
      pauseSegments: (raw.pauseSegments ?? []).map((ps: any) => ({
        round: Number(ps.round ?? 1),
        startTick: Number(ps.startTick ?? 0),
        endTick: Number(ps.endTick ?? 0),
        durationSec: Number(ps.durationSec ?? 0),
        pauseType: String(ps.pauseType ?? 'AdminPause')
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
    { steamId: '76561198000000001', name: 'You', side: 3 },
    { steamId: '76561198000000002', name: 'Kova', side: 3 },
    { steamId: '76561198000000003', name: 'Nexo', side: 3 },
    { steamId: '76561198000000004', name: 'Sora', side: 3 },
    { steamId: '76561198000000005', name: 'Jett', side: 3 },
    { steamId: '76561198000000006', name: 'Vex', side: 2 },
    { steamId: '76561198000000007', name: 'Raze', side: 2 },
    { steamId: '76561198000000008', name: 'Drift', side: 2 },
    { steamId: '76561198000000009', name: 'Mako', side: 2 },
    { steamId: '76561198000000010', name: 'Zane', side: 2 }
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
    const replayUtilities: StoredMatchBundle['replayUtilities'] = [];
    const replayBlinds: StoredMatchBundle['replayBlinds'] = [];
    const roundWinners: Record<string, number> = {};

    const killsByPlayer = new Map<string, number>();
    const deathsByPlayer = new Map<string, number>();
    const assistsByPlayer = new Map<string, number>();

    let seed = (mIdx + 1) * 1337;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    const callouts = meta.callouts.length >= 4 ? meta.callouts : [
      { name: 'A Site', worldX: meta.posX + meta.scale * 350, worldY: meta.posY - meta.scale * 350 },
      { name: 'B Site', worldX: meta.posX + meta.scale * 650, worldY: meta.posY - meta.scale * 350 },
      { name: 'CT Spawn', worldX: meta.posX + meta.scale * 500, worldY: meta.posY - meta.scale * 220 },
      { name: 'T Spawn', worldX: meta.posX + meta.scale * 500, worldY: meta.posY - meta.scale * 760 }
    ];
    const ctSpawn = callouts.find((c) => c.name.includes('CT')) ?? callouts[0];
    const tSpawn = callouts.find((c) => c.name.includes('T Spawn')) ?? callouts[callouts.length - 1];
    const targetSites = callouts.filter((c) => !c.name.includes('Spawn'));

    for (let r = 1; r <= Math.min(totalRounds, 12); r++) {
      const startTick = r * 4000;
      const endTick = startTick + 1920;
      const lossStreak = r % 5 === 0 ? 3 : 0;
      roundWinners[String(r)] = r % 3 !== 0 ? 3 : 2;
      const execSite = targetSites[r % Math.max(1, targetSites.length)] ?? callouts[0];

      // Precompute realistic waypoints per player (spawn -> lane -> site hold / execute)
      const playerPaths = roster.map((pl, pIdx) => {
        const spawn = pl.side === 3 ? ctSpawn : tSpawn;
        const spreadX = ((pIdx % 5) - 2) * 85;
        const spreadY = (Math.floor(pIdx / 5) - 0.5) * 65;
        const laneTarget = targetSites[(pIdx + r) % Math.max(1, targetSites.length)] ?? execSite;
        const endTarget = pl.side === 2 ? execSite : pIdx % 2 === 0 ? execSite : laneTarget;
        return {
          x0: spawn.worldX + spreadX,
          y0: spawn.worldY + spreadY,
          xMid: (spawn.worldX + laneTarget.worldX) * 0.5 + spreadX * 0.6,
          yMid: (spawn.worldY + laneTarget.worldY) * 0.5 + spreadY * 0.6,
          x1: endTarget.worldX + spreadX * 0.9,
          y1: endTarget.worldY + spreadY * 0.9,
          deathFrame: pl.side === 2 && pIdx >= 7 && r % 2 === 1 ? 28 + (pIdx - 7) * 5 : pl.side === 3 && pIdx === 4 && r % 3 === 0 ? 30 : 999
        };
      });

      const frames: StoredMatchBundle['replayRounds'][number]['frames'] = [];
      const totalSteps = 48; // 40 ticks apart (~16Hz feel)
      for (let f = 0; f <= totalSteps; f++) {
        const tick = startTick + f * 40;
        const tNorm = f / totalSteps;
        frames.push({
          tick,
          players: roster.map((pl, pIdx) => {
            const path = playerPaths[pIdx];
            const alive = f < path.deathFrame;
            const clampT = alive ? tNorm : Math.min(tNorm, path.deathFrame / totalSteps);
            let posX: number;
            let posY: number;
            let nextX: number;
            let nextY: number;
            if (clampT < 0.45) {
              const u = clampT / 0.45;
              posX = path.x0 + (path.xMid - path.x0) * u;
              posY = path.y0 + (path.yMid - path.y0) * u;
              nextX = path.xMid;
              nextY = path.yMid;
            } else {
              const u = (clampT - 0.45) / 0.55;
              posX = path.xMid + (path.x1 - path.xMid) * u;
              posY = path.yMid + (path.y1 - path.yMid) * u;
              nextX = path.x1;
              nextY = path.y1;
            }

            // Face actual movement direction, then snap toward site/opponents during combat phase
            let yaw: number;
            if (clampT >= 0.52) {
              const aimX = pl.side === 3 ? tSpawn.worldX * 0.35 + execSite.worldX * 0.65 : execSite.worldX;
              const aimY = pl.side === 3 ? tSpawn.worldY * 0.35 + execSite.worldY * 0.65 : execSite.worldY;
              yaw = (Math.atan2(aimY - posY, aimX - posX) * 180) / Math.PI;
            } else {
              yaw = (Math.atan2(nextY - posY, nextX - posX) * 180) / Math.PI;
            }

            const firing = alive && (f === 26 + (pIdx % 4) || f === 33 + (pIdx % 3));
            return {
              steamId: pl.steamId,
              name: pl.name,
              side: pl.side,
              posX: Math.round(posX * 10) / 10,
              posY: Math.round(posY * 10) / 10,
              yaw: Math.round(yaw * 10) / 10,
              health: !alive ? 0 : f > 24 && pIdx % 3 === 1 ? 42 : 100,
              isAlive: alive,
              isFiring: firing,
              activeWeapon: pl.side === 3 ? (pIdx === 1 ? 'weapon_awp' : 'weapon_m4a1_silencer') : (pIdx === 6 ? 'weapon_awp' : 'weapon_ak47'),
              utilityMask: pl.side === 3 ? 35 : pIdx === 5 ? 73 : 11
            };
          })
        });
      }
      replayRounds.push({ matchId: 0, round: r, startTick, endTick, frames });

      for (let pIdx = 0; pIdx < roster.length; pIdx++) {
        const pl = roster[pIdx];
        const skillBias = pIdx === 0 ? -0.05 : pIdx === 1 ? -0.03 : pIdx === 3 ? 0.08 : 0;
        const speedRatio = Math.max(0.02, (lossStreak >= 3 ? 0.19 : 0.09) + skillBias + rand() * 0.31);
        const weapon = weapons[pIdx % weapons.length];
        const didHit = rand() > 0.34;
        shots.push({
          matchId: 0,
          round: r,
          tick: startTick + 900 + Math.floor(rand() * 700),
          steamId: pl.steamId,
          weapon,
          speedRatio,
          isAbove34Pct: speedRatio > 0.34,
          didHit,
          hitEnemy: didHit,
          wasHeadshot: didHit && rand() > 0.44,
          lossStreak
        });

        const overshoot = (rand() - 0.46) * 5.6;
        flicks.push({
          matchId: 0,
          round: r,
          tick: startTick + 1020,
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
          unusedUtilityValue: Math.round(rand() * (pIdx === 3 ? 650 : 380)),
          enemiesBlinded: rand() > 0.58 ? 1 : 0,
          enemyBlindSec: 1.9,
          teamFlashes: rand() > 0.92 ? 1 : 0,
          selfFlashes: 0,
          tradeKills: rand() > 0.68 ? 1 : 0,
          untradedDeaths: rand() > 0.74 ? 1 : 0,
          avgTtdMs: 390 + Math.round(rand() * 230),
          tapCount: 2,
          burstCount: 3,
          sprayCount: 2
        });
      }

      // Add opening + trade kills per round
      const killer = roster[Math.floor(rand() * 5)];
      const victim = roster[5 + Math.floor(rand() * 5)];
      const assister = roster[(roster.indexOf(killer) + 1) % 5];
      const kWeapon = killer.side === 3 ? 'weapon_m4a1_silencer' : 'weapon_ak47';
      const kTick = startTick + 1120;
      const px = execSite.worldX + (rand() - 0.5) * 260;
      const py = execSite.worldY + (rand() - 0.5) * 260;
      const ex = px + (rand() - 0.5) * 420;
      const ey = py + (rand() - 0.5) * 420;

      killsByPlayer.set(killer.steamId, (killsByPlayer.get(killer.steamId) ?? 0) + 1);
      deathsByPlayer.set(victim.steamId, (deathsByPlayer.get(victim.steamId) ?? 0) + 1);
      if (rand() > 0.45) assistsByPlayer.set(assister.steamId, (assistsByPlayer.get(assister.steamId) ?? 0) + 1);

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

      duels.push({
        matchId: 0,
        round: r,
        tick: kTick,
        mapName: cfg.mapName,
        side: victim.side === 3 ? 'CT' : 'T',
        isOpeningDuel: true,
        won: false,
        playerSteamId: victim.steamId,
        enemySteamId: killer.steamId,
        playerX: ex,
        playerY: ey,
        enemyX: px,
        playerZ: 0,
        enemyY: py,
        weapon: 'weapon_ak47',
        lossStreak
      } as any);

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

      // Sample smoke, flash, and molotov per round for Utility Radar & 2D Replay
      const utilThrower = roster[r % roster.length];
      const utilSpawn = utilThrower.side === 3 ? ctSpawn : tSpawn;
      const utilMidX = (utilSpawn.worldX + execSite.worldX) * 0.5 + (rand() - 0.5) * 180;
      const utilMidY = (utilSpawn.worldY + execSite.worldY) * 0.5 + (rand() - 0.5) * 180;
      const utilTypes = ['Smoke', 'Flashbang', 'Molotov', 'HeGrenade'] as const;
      const uType = utilTypes[r % utilTypes.length];
      replayUtilities.push({
        id: r * 2 - 1,
        round: r,
        startTick: startTick + 560,
        endTick: startTick + (uType === 'Smoke' ? 1680 : uType === 'Molotov' ? 1010 : 720),
        utilityType: uType,
        throwerSteamId: utilThrower.steamId,
        throwerName: utilThrower.name,
        side: utilThrower.side,
        throwX: utilMidX,
        throwY: utilMidY,
        landX: execSite.worldX + (rand() - 0.5) * 220,
        landY: execSite.worldY + (rand() - 0.5) * 220
      });
      if (uType === 'Flashbang') {
        const flashVictim = roster[utilThrower.side === 3 ? 5 + (r % 5) : r % 5];
        replayBlinds.push({
          id: r,
          round: r,
          victimSteamId: flashVictim.steamId,
          victimName: flashVictim.name,
          attackerSteamId: utilThrower.steamId,
          attackerName: utilThrower.name,
          startTick: startTick + 640,
          endTick: startTick + 780,
          durationSec: 2.1
        });
      }
    }

    const playedAt = new Date(Date.now() - (mIdx + 1) * 86400 * 1000).toISOString();
    const playedAtLocalText = new Date(playedAt).toLocaleString(undefined, {
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    });

    // Generate full-match round winners, RoundEconomyInfo, and PlayerRoundEconomy across all rounds
    const roundEconomies: RoundEconomyInfo[] = [];
    const playerRoundEconomies: PlayerRoundEconomy[] = [];
    let ctWinsRem = cfg.ct;
    let tWinsRem = cfg.t;
    let ctLossStreak = 0;
    let tLossStreak = 0;
    const winReasonsCt = ['Elimination', 'BombDefused', 'Elimination', 'Time'];
    const winReasonsT = ['Elimination', 'BombExploded', 'Elimination', 'BombExploded'];

    for (let r = 1; r <= totalRounds; r++) {
      const roundsLeft = totalRounds - r + 1;
      let winnerNum: number;
      if (ctWinsRem <= 0) winnerNum = 2;
      else if (tWinsRem <= 0) winnerNum = 3;
      else if (ctWinsRem >= roundsLeft) winnerNum = 3;
      else if (tWinsRem >= roundsLeft) winnerNum = 2;
      else winnerNum = rand() < ctWinsRem / roundsLeft ? 3 : 2;

      if (winnerNum === 3) ctWinsRem--;
      else tWinsRem--;
      roundWinners[String(r)] = winnerNum;
      const winnerSide = winnerNum === 3 ? 'CT' : 'T';
      const winReason =
        winnerNum === 3 ? winReasonsCt[r % winReasonsCt.length] : winReasonsT[r % winReasonsT.length];

      const isPistol = r === 1 || r === 13;
      const isSecond = r === 2 || r === 14;
      const pickBuy = (isCt: boolean, lossStk: number, prevWon: boolean) => {
        if (isPistol) return { buy: 'Pistol', avg: 800 };
        if (isSecond) return prevWon ? { buy: 'Force', avg: 3100 } : { buy: 'Eco', avg: 650 };
        if (lossStk >= 2) return { buy: 'Eco', avg: 750 };
        if (lossStk === 1 && rand() < 0.55) return { buy: 'Force', avg: isCt ? 2600 : 2400 };
        return { buy: 'Full-Buy', avg: isCt ? 4500 : 4100 };
      };

      const ctPrevWon = r > 1 && roundWinners[String(r - 1)] === 3;
      const tPrevWon = r > 1 && roundWinners[String(r - 1)] === 2;
      const ctB = pickBuy(true, ctLossStreak, ctPrevWon);
      const tB = pickBuy(false, tLossStreak, tPrevWon);

      const ctEquipValue = Math.round(ctB.avg * 5 + (rand() - 0.5) * 1400);
      const tEquipValue = Math.round(tB.avg * 5 + (rand() - 0.5) * 1400);
      const ctCashStart = isPistol ? 4000 : ctB.buy === 'Full-Buy' ? 24500 : ctB.buy === 'Force' ? 14500 : 10500;
      const tCashStart = isPistol ? 4000 : tB.buy === 'Full-Buy' ? 23500 : tB.buy === 'Force' ? 13500 : 10000;
      const ctCashSpent = isPistol ? 3600 : Math.min(ctCashStart, Math.round(ctEquipValue * 0.78));
      const tCashSpent = isPistol ? 3600 : Math.min(tCashStart, Math.round(tEquipValue * 0.78));

      const ctSavedPlayers = winnerNum === 2 && ctB.buy === 'Full-Buy' && r % 3 === 0 ? 2 : winnerNum === 2 && r % 4 === 0 ? 1 : 0;
      const tSavedPlayers = winnerNum === 3 && tB.buy === 'Full-Buy' && r % 3 === 1 ? 1 : 0;
      const ctSavedEquipValue = ctSavedPlayers * 4100;
      const tSavedEquipValue = tSavedPlayers * 3700;

      roundEconomies.push({
        round: r,
        ctEquipValue,
        tEquipValue,
        ctBuyType: ctB.buy,
        tBuyType: tB.buy,
        isOvertime: r >= 25,
        winnerSide,
        winReason,
        ctAliveAtFreezeEnd: 5,
        tAliveAtFreezeEnd: 5,
        ctCashStart,
        tCashStart,
        ctCashSpent,
        tCashSpent,
        ctSavedPlayers,
        tSavedPlayers,
        ctSavedEquipValue,
        tSavedEquipValue,
        ctLossStreak,
        tLossStreak
      });

      const isSecondHalf = r >= 13 && r <= 24;
      for (let pIdx = 0; pIdx < roster.length; pIdx++) {
        const pl = roster[pIdx];
        const sideNum = isSecondHalf ? (pl.side === 3 ? 2 : 3) : pl.side;
        const sideStr = sideNum === 3 ? 'CT' : 'T';
        const teamBuy = sideNum === 3 ? ctB.buy : tB.buy;
        const baseAvg = sideNum === 3 ? ctB.avg : tB.avg;
        const teamLost = sideNum !== winnerNum;
        const isTarget = pIdx === 0;
        const ecoBreak = isTarget && teamBuy === 'Eco' && r === 4;
        const cashStart = Math.round((sideNum === 3 ? ctCashStart : tCashStart) / 5);
        const cashSpent = ecoBreak ? 2150 : Math.round((sideNum === 3 ? ctCashSpent : tCashSpent) / 5);
        const cashRemaining = ecoBreak ? 1150 : Math.max(0, cashStart - cashSpent);
        const equipValue = ecoBreak ? 2450 : Math.max(200, Math.round(baseAvg + (rand() - 0.5) * 600));
        const carriedOverEquipValue = r > 1 && rand() < 0.3 ? Math.round(equipValue * 0.6) : 0;
        const zeroImpactDeath = isTarget && teamBuy === 'Full-Buy' && r === 9;
        const died = zeroImpactDeath ? true : teamLost ? !(pIdx === 1 && (sideNum === 3 ? ctSavedPlayers : tSavedPlayers) > 0) : rand() < 0.42;
        const survivedOnLoss = teamLost && !died;
        const kills = zeroImpactDeath ? 0 : rand() < (isTarget ? 0.55 : 0.45) ? (rand() < 0.25 ? 2 : 1) : 0;
        const damageDealt = zeroImpactDeath ? 0 : kills > 0 ? kills * 95 + Math.round(rand() * 35) : Math.round(rand() * 75);

        playerRoundEconomies.push({
          round: r,
          steamId: pl.steamId,
          side: sideStr,
          cashStart,
          cashSpent,
          cashRemaining,
          equipValue,
          carriedOverEquipValue,
          damageDealt,
          kills,
          died,
          survivedOnLoss,
          teamBuyType: teamBuy
        });
      }

      if (winnerNum === 3) {
        ctLossStreak = 0;
        tLossStreak++;
      } else {
        tLossStreak = 0;
        ctLossStreak++;
      }
    }

    return {
      match: {
        id: 0,
        fileHash: `sample_${cfg.mapName}_${mIdx}`,
        fileName: `sample_${cfg.mapName}.dem`,
        mapName: cfg.mapName,
        mapDisplayName: meta.displayName,
        playedAt,
        playedAtLocalText,
        source: 'Premier',
        targetSteamId: roster[0].steamId,
        targetPlayerName: roster[0].name,
        scoreCt: cfg.ct,
        scoreT: cfg.t,
        matchResult: cfg.res,
        totalRounds,
        customNote: '5v5 Squad Sample',
        dropdownLabel: `${meta.displayName} • ${playedAtLocalText} • ${cfg.ct}-${cfg.t} ${cfg.res[0]} (Premier)`
      },
      players: roster.map((pl, idx) => {
        const k = (killsByPlayer.get(pl.steamId) ?? 0) + (idx === 0 ? 15 : idx < 5 ? 11 + (idx % 3) * 2 : 10 + (idx % 3) * 2);
        const d = (deathsByPlayer.get(pl.steamId) ?? 0) + (idx === 0 ? 11 : 12 + (idx % 4));
        const a = (assistsByPlayer.get(pl.steamId) ?? 0) + 3 + (idx % 4);
        return {
          steamId: pl.steamId,
          name: pl.name,
          kills: k,
          deaths: d,
          assists: a,
          flashAssists: idx === 2 || idx === 7 ? 3 : idx % 2,
          totalDamage: Math.round(k * 94 + a * 24),
          kastRounds: Math.min(totalRounds, Math.round(totalRounds * (idx === 0 ? 0.81 : 0.68 + (idx % 4) * 0.04))),
          roundsPlayed: totalRounds,
          clutchesWon: idx === 0 || idx === 4 ? 1 : 0,
          finalTeam: pl.side
        };
      }),
      shots,
      flicks,
      duels,
      replayRounds,
      timelineEvents,
      replayUtilities,
      replayBlinds,
      chatMessages: [],
      voiceSegments: [],
      roundHabits,
      roundEconomies,
      playerRoundEconomies,
      pauseSegments: [
        {
          round: 8,
          startTick: 8 * 4000 + 80,
          endTick: 8 * 4000 + 80 + 1920,
          durationSec: 30,
          pauseType: 'TacticalCT'
        }
      ],
      roundWinners
    };
  });
}

function resolveWinnerSide(ec: RoundEconomyInfo, roundWinners: Record<string, number>): 'CT' | 'T' | '' {
  const ws = (ec.winnerSide || '').toUpperCase();
  if (ws === 'CT' || ws === 'T') return ws;
  const w = roundWinners[String(ec.round)];
  if (w === 3) return 'CT';
  if (w === 2) return 'T';
  return '';
}

function inferPlayerSideForRound(bundle: StoredMatchBundle, sid: string, round: number): 'CT' | 'T' {
  const pe = bundle.playerRoundEconomies?.find((p) => p.round === round && p.steamId === sid);
  if (pe) return pe.side.toUpperCase() === 'T' ? 'T' : 'CT';
  const duel = bundle.duels.find((d) => d.round === round && d.playerSteamId === sid);
  if (duel) return (duel.side || '').toUpperCase() === 'T' ? 'T' : 'CT';
  const pl = bundle.players.find((p) => p.steamId === sid);
  const finalSide: 'CT' | 'T' = pl?.finalTeam === 2 ? 'T' : 'CT';
  const total = bundle.match.totalRounds || 24;
  // In CS2 MR12, players swap at R13; if match ended in 2nd half (R13-R24), 1st half was opposite of finalTeam
  if (total >= 13 && round <= 12) return finalSide === 'CT' ? 'T' : 'CT';
  return finalSide;
}

export function isEcoBreaker(pe: PlayerRoundEconomy): boolean {
  return pe.teamBuyType === 'Eco' && pe.cashSpent > 1500 && pe.cashRemaining < 2000;
}

export function isUnderBuy(pe: PlayerRoundEconomy): boolean {
  return pe.teamBuyType === 'Full-Buy' && pe.cashStart >= 4000 && pe.equipValue < 2500;
}

export function isZeroImpactExpensiveDeath(pe: PlayerRoundEconomy): boolean {
  return pe.equipValue >= 4000 && pe.died && pe.damageDealt === 0;
}

export function computeEconomyAnalytics(
  bundles: StoredMatchBundle[],
  steamId?: string,
  timeframe?: string,
  sideFilter: 'ALL' | 'CT' | 'T' = 'ALL'
): EconomyAnalyticsResponse {
  const list = filterByTimeframe(bundles, timeframe);
  const explicitSid = steamId && steamId !== 'all' ? steamId : '';

  let resolvedTargetLabel = 'Match Target Player (per match)';
  if (explicitSid) {
    const found = list.flatMap((b) => b.players).find((p) => p.steamId === explicitSid);
    resolvedTargetLabel = found?.name || explicitSid;
  }

  const tiers = ['Pistol', 'Eco', 'Force', 'Full-Buy'];
  const matrixAcc = new Map<string, { rounds: number; wins: number }>();
  for (const yb of tiers) {
    for (const eb of tiers) {
      matrixAcc.set(`${yb}__${eb}`, { rounds: 0, wins: 0 });
    }
  }

  let legacyMatchesCount = 0;
  let totalRounds = 0;
  let totalWins = 0;
  let fullBuyRounds = 0;
  let fullBuyWins = 0;
  let antiEcoRounds = 0;
  let antiEcoWins = 0;
  let ecoForceUpsetRounds = 0;
  let ecoForceUpsetWins = 0;

  let pistolRounds = 0;
  let pistolWins = 0;
  let conversionOpportunities = 0;
  let conversionWins = 0;
  let forceStealOpportunities = 0;
  let forceStealWins = 0;
  let bonusRoundOpportunities = 0;
  let bonusRoundWins = 0;

  let lostRounds = 0;
  let roundsWithSave = 0;
  let totalSavedPlayers = 0;
  let totalSavedEquipValue = 0;
  let nextRoundAfterSaveTotal = 0;
  let nextRoundAfterSaveWins = 0;
  let nextRoundAfterWipeTotal = 0;
  let nextRoundAfterWipeWins = 0;

  let discRoundsTracked = 0;
  let ecoRounds = 0;
  let ecoBreakerCount = 0;
  let fullBuyDiscRounds = 0;
  let underBuyCount = 0;
  let totalCashSpent = 0;
  let totalDamageDealt = 0;
  let totalKills = 0;
  let expensiveRounds = 0;
  let zeroImpactExpensiveDeaths = 0;
  const recentFlags: BuyDisciplineEvent[] = [];

  for (const b of list) {
    const economies = b.roundEconomies ?? [];
    const playerEcons = b.playerRoundEconomies ?? [];
    const hasDetailed = playerEcons.length > 0;
    if (!hasDetailed) legacyMatchesCount++;

    const targetSid = explicitSid || b.match.targetSteamId || b.players[0]?.steamId || '';
    if (!targetSid || economies.length === 0) continue;

    const econByRound = new Map<number, RoundEconomyInfo>();
    for (const ec of economies) econByRound.set(ec.round, ec);

    const outcomeByRound = new Map<number, { side: 'CT' | 'T'; won: boolean; savedCount: number }>();

    for (const ec of economies) {
      const winnerSide = resolveWinnerSide(ec, b.roundWinners ?? {});
      if (!winnerSide) continue;
      const mySide = inferPlayerSideForRound(b, targetSid, ec.round);
      const won = winnerSide === mySide;
      const savedCount = mySide === 'CT' ? (ec.ctSavedPlayers ?? 0) : (ec.tSavedPlayers ?? 0);
      const savedEquip = mySide === 'CT' ? (ec.ctSavedEquipValue ?? 0) : (ec.tSavedEquipValue ?? 0);
      outcomeByRound.set(ec.round, { side: mySide, won, savedCount });

      if (sideFilter !== 'ALL' && mySide !== sideFilter) continue;

      const yourBuy = mySide === 'CT' ? ec.ctBuyType : ec.tBuyType;
      const enemyBuy = mySide === 'CT' ? ec.tBuyType : ec.ctBuyType;

      totalRounds++;
      if (won) totalWins++;

      const key = `${yourBuy}__${enemyBuy}`;
      const cell = matrixAcc.get(key);
      if (cell) {
        cell.rounds++;
        if (won) cell.wins++;
      }

      if (yourBuy === 'Full-Buy') {
        fullBuyRounds++;
        if (won) fullBuyWins++;
      }
      if ((yourBuy === 'Full-Buy' || yourBuy === 'Force') && enemyBuy === 'Eco') {
        antiEcoRounds++;
        if (won) antiEcoWins++;
      }
      if ((yourBuy === 'Eco' || yourBuy === 'Force') && enemyBuy === 'Full-Buy') {
        ecoForceUpsetRounds++;
        if (won) ecoForceUpsetWins++;
      }

      if (ec.round === 1 || ec.round === 13) {
        pistolRounds++;
        if (won) pistolWins++;
      }

      if (!won && hasDetailed) {
        lostRounds++;
        if (savedCount > 0) {
          roundsWithSave++;
          totalSavedPlayers += savedCount;
          totalSavedEquipValue += savedEquip;
        }
      }
    }

    // Conversion funnel & Save next-round impact (within same half)
    for (const ec of economies) {
      const cur = outcomeByRound.get(ec.round);
      if (!cur) continue;
      if (sideFilter !== 'ALL' && cur.side !== sideFilter) continue;

      // R2 / R14 after pistol
      if (ec.round === 2 || ec.round === 14) {
        const prev = outcomeByRound.get(ec.round - 1);
        if (prev) {
          if (prev.won) {
            conversionOpportunities++;
            if (cur.won) conversionWins++;
          } else {
            forceStealOpportunities++;
            if (cur.won) forceStealWins++;
          }
        }
      }
      // R3 / R15 bonus round after winning R1 and R2
      if (ec.round === 3 || ec.round === 15) {
        const r1 = outcomeByRound.get(ec.round - 2);
        const r2 = outcomeByRound.get(ec.round - 1);
        if (r1?.won && r2?.won) {
          bonusRoundOpportunities++;
          if (cur.won) bonusRoundWins++;
        }
      }

      // Next-round impact after a loss (skip half boundaries R13 and R25)
      if (hasDetailed && ec.round !== 1 && ec.round !== 13 && ec.round !== 25) {
        const prev = outcomeByRound.get(ec.round - 1);
        if (prev && !prev.won && prev.side === cur.side) {
          if (prev.savedCount > 0) {
            nextRoundAfterSaveTotal++;
            if (cur.won) nextRoundAfterSaveWins++;
          } else {
            nextRoundAfterWipeTotal++;
            if (cur.won) nextRoundAfterWipeWins++;
          }
        }
      }
    }

    // Personal buy discipline
    for (const pe of playerEcons) {
      if (pe.steamId !== targetSid) continue;
      const sideUpper = (pe.side || 'CT').toUpperCase() === 'T' ? 'T' : 'CT';
      if (sideFilter !== 'ALL' && sideUpper !== sideFilter) continue;

      discRoundsTracked++;
      totalCashSpent += pe.cashSpent;
      totalDamageDealt += pe.damageDealt;
      totalKills += pe.kills;

      if (pe.teamBuyType === 'Eco') {
        ecoRounds++;
        if (isEcoBreaker(pe)) {
          ecoBreakerCount++;
          if (recentFlags.length < 20) {
            recentFlags.push({
              matchId: b.id,
              mapDisplayName: b.match.mapDisplayName,
              round: pe.round,
              side: sideUpper,
              type: 'eco_breaker',
              cashStart: pe.cashStart,
              cashSpent: pe.cashSpent,
              cashRemaining: pe.cashRemaining,
              equipValue: pe.equipValue,
              teamBuyType: pe.teamBuyType
            });
          }
        }
      }

      if (pe.teamBuyType === 'Full-Buy') {
        fullBuyDiscRounds++;
        if (isUnderBuy(pe)) {
          underBuyCount++;
          if (recentFlags.length < 20) {
            recentFlags.push({
              matchId: b.id,
              mapDisplayName: b.match.mapDisplayName,
              round: pe.round,
              side: sideUpper,
              type: 'under_buy',
              cashStart: pe.cashStart,
              cashSpent: pe.cashSpent,
              cashRemaining: pe.cashRemaining,
              equipValue: pe.equipValue,
              teamBuyType: pe.teamBuyType
            });
          }
        }
      }

      if (pe.equipValue >= 4000) {
        expensiveRounds++;
        if (isZeroImpactExpensiveDeath(pe)) {
          zeroImpactExpensiveDeaths++;
          if (recentFlags.length < 20) {
            recentFlags.push({
              matchId: b.id,
              mapDisplayName: b.match.mapDisplayName,
              round: pe.round,
              side: sideUpper,
              type: 'zero_impact_death',
              cashStart: pe.cashStart,
              cashSpent: pe.cashSpent,
              cashRemaining: pe.cashRemaining,
              equipValue: pe.equipValue,
              teamBuyType: pe.teamBuyType
            });
          }
        }
      }
    }
  }

  const matchupMatrix: BuyMatchupCell[] = [];
  for (const yb of tiers) {
    for (const eb of tiers) {
      const v = matrixAcc.get(`${yb}__${eb}`)!;
      matchupMatrix.push({
        yourBuy: yb,
        enemyBuy: eb,
        rounds: v.rounds,
        wins: v.wins,
        winPct: pct(v.wins, v.rounds)
      });
    }
  }

  const syncEligibleRounds = ecoRounds + fullBuyDiscRounds;
  const syncViolations = ecoBreakerCount + underBuyCount;
  const buySyncPct =
    syncEligibleRounds > 0 ? pct(Math.max(0, syncEligibleRounds - syncViolations), syncEligibleRounds) : 100;

  return {
    matchesAnalyzed: list.length,
    legacyMatchesCount,
    hasDetailedEconomy: list.length > 0 && legacyMatchesCount < list.length,
    resolvedTargetLabel,
    sideFilter,
    totalRounds,
    overallWinPct: pct(totalWins, totalRounds),
    fullBuyWinPct: pct(fullBuyWins, fullBuyRounds),
    fullBuyRounds,
    antiEcoWinPct: pct(antiEcoWins, antiEcoRounds),
    antiEcoRounds,
    ecoForceUpsetPct: pct(ecoForceUpsetWins, ecoForceUpsetRounds),
    ecoForceUpsetRounds,
    matchupMatrix,
    pistolConversion: {
      pistolRounds,
      pistolWins,
      pistolWinPct: pct(pistolWins, pistolRounds),
      conversionOpportunities,
      conversionWins,
      conversionPct: pct(conversionWins, conversionOpportunities),
      forceStealOpportunities,
      forceStealWins,
      forceStealPct: pct(forceStealWins, forceStealOpportunities),
      bonusRoundOpportunities,
      bonusRoundWins,
      bonusRoundPct: pct(bonusRoundWins, bonusRoundOpportunities)
    },
    saveImpact: {
      lostRounds,
      roundsWithSave,
      saveRatePct: pct(roundsWithSave, lostRounds),
      totalSavedPlayers,
      totalSavedEquipValue,
      avgSavedEquipPerLostRound: lostRounds > 0 ? Math.round(totalSavedEquipValue / lostRounds) : 0,
      nextRoundAfterSaveTotal,
      nextRoundAfterSaveWins,
      nextRoundAfterSaveWinPct: pct(nextRoundAfterSaveWins, nextRoundAfterSaveTotal),
      nextRoundAfterWipeTotal,
      nextRoundAfterWipeWins,
      nextRoundAfterWipeWinPct: pct(nextRoundAfterWipeWins, nextRoundAfterWipeTotal)
    },
    discipline: {
      roundsTracked: discRoundsTracked,
      ecoRounds,
      ecoBreakerCount,
      fullBuyRounds: fullBuyDiscRounds,
      underBuyCount,
      buySyncPct,
      totalCashSpent,
      totalDamageDealt,
      totalKills,
      damagePer1kSpent: totalCashSpent > 0 ? Math.round((totalDamageDealt / totalCashSpent) * 10000) / 10 : 0,
      killsPer1kSpent: totalCashSpent > 0 ? Math.round((totalKills / totalCashSpent) * 100000) / 100 : 0,
      expensiveRounds,
      zeroImpactExpensiveDeaths,
      zeroImpactExpensiveDeathPct: pct(zeroImpactExpensiveDeaths, expensiveRounds),
      recentFlags
    }
  };
}

export function buildMatchSummary(bundle: StoredMatchBundle, bookmarks: MatchBookmark[]) {
  const winnerRounds = Object.keys(bundle.roundWinners)
    .map(Number)
    .filter((n) => !Number.isNaN(n))
    .sort((a, b) => a - b);
  const econRounds = (bundle.roundEconomies ?? []).map((e) => e.round);
  const replayRoundsList = bundle.replayRoundNumbers?.length
    ? bundle.replayRoundNumbers
    : bundle.replayRounds.map((r) => r.round);
  const rounds = Array.from(new Set([...winnerRounds, ...econRounds, ...replayRoundsList])).sort((a, b) => a - b);
  const scoreboard = computeScoreboard([bundle], bundle.id);
  const meta = getMapMeta(bundle.match.mapName);

  // Half-by-half score splits (MR12: R1-12 1st half, R13-24 2nd half, R25+ OT)
  const halfScores: MatchHalfScores = {
    firstHalfCt: 0,
    firstHalfT: 0,
    secondHalfCt: 0,
    secondHalfT: 0,
    overtimeCt: 0,
    overtimeT: 0,
    hasOvertime: false
  };
  for (const r of rounds) {
    const w = bundle.roundWinners[String(r)] ?? 0;
    if (r <= 12) {
      if (w === 3) halfScores.firstHalfCt++;
      else if (w === 2) halfScores.firstHalfT++;
    } else if (r <= 24) {
      if (w === 3) halfScores.secondHalfCt++;
      else if (w === 2) halfScores.secondHalfT++;
    } else {
      halfScores.hasOvertime = true;
      if (w === 3) halfScores.overtimeCt++;
      else if (w === 2) halfScores.overtimeT++;
    }
  }

  // Enrich economies with winnerSide fallback for legacy demos
  const economies: RoundEconomyInfo[] = (bundle.roundEconomies ?? []).map((ec) => ({
    ...ec,
    winnerSide: resolveWinnerSide(ec, bundle.roundWinners ?? {}) || ec.winnerSide
  }));

  const playerRoundEconomies = bundle.playerRoundEconomies ?? [];
  const targetSid = bundle.match.targetSteamId || scoreboard[0]?.steamId || '';
  const targetEcons = playerRoundEconomies.filter((pe) => pe.steamId === targetSid);
  const ecoBreakerRounds = targetEcons.filter(isEcoBreaker).map((pe) => pe.round);
  const zeroImpactExpensiveDeathRounds = targetEcons.filter(isZeroImpactExpensiveDeath).map((pe) => pe.round);

  let pistolWinsCt = 0;
  let pistolWinsT = 0;
  let ecoForceUpsets = 0;
  let ctSavedEquipValue = 0;
  let tSavedEquipValue = 0;
  for (const ec of economies) {
    const ws = (ec.winnerSide || '').toUpperCase();
    if (ec.round === 1 || ec.round === 13) {
      if (ws === 'CT') pistolWinsCt++;
      else if (ws === 'T') pistolWinsT++;
    }
    if ((ws === 'CT' && (ec.ctBuyType === 'Eco' || ec.ctBuyType === 'Force') && ec.tBuyType === 'Full-Buy') ||
        (ws === 'T' && (ec.tBuyType === 'Eco' || ec.tBuyType === 'Force') && ec.ctBuyType === 'Full-Buy')) {
      ecoForceUpsets++;
    }
    ctSavedEquipValue += ec.ctSavedEquipValue ?? 0;
    tSavedEquipValue += ec.tSavedEquipValue ?? 0;
  }

  const matchEconomy: MatchEconomySummary = {
    pistolWinsCt,
    pistolWinsT,
    ecoForceUpsets,
    ctSavedEquipValue,
    tSavedEquipValue,
    ecoBreakerRounds,
    zeroImpactExpensiveDeathRounds,
    hasDetailedEconomy: playerRoundEconomies.length > 0
  };

  // Build Auto Post-Match Coaching Debrief (top 4 actionable takeaways)
  const debrief: MatchDebriefItem[] = [];
  const focusPlayer = scoreboard.find((p) => p.steamId === targetSid) ?? scoreboard[0];
  if (focusPlayer) {
    const pShots = bundle.shots.filter((s) => s.steamId === focusPlayer.steamId);
    const movingShots = pShots.filter((s) => s.isAbove34Pct);
    if (pShots.length >= 6 && focusPlayer.counterStrafePct < 75) {
      const sample = movingShots[0];
      debrief.push({
        severity: 'leak',
        title: `Moving First Shots (${focusPlayer.counterStrafePct.toFixed(1)}% CS)`,
        detail: `${focusPlayer.playerName} fired above 34% speed in ${movingShots.length}/${pShots.length} first-shot duels.`,
        round: sample?.round,
        tick: sample ? Math.max(0, sample.tick - 96) : undefined
      });
    }

    if (ecoBreakerRounds.length > 0) {
      debrief.push({
        severity: 'leak',
        title: `Eco-Break Buy (${ecoBreakerRounds.length} round${ecoBreakerRounds.length > 1 ? 's' : ''})`,
        detail: `${focusPlayer.playerName} spent >$1.5k and dropped below $2k cash on team Eco (R${ecoBreakerRounds.join(', R')}).`,
        round: ecoBreakerRounds[0]
      });
    }

    if (zeroImpactExpensiveDeathRounds.length >= 2) {
      debrief.push({
        severity: 'leak',
        title: `Wasted Full-Buys (${zeroImpactExpensiveDeathRounds.length} rounds)`,
        detail: `${focusPlayer.playerName} died with $4k+ gear dealing 0 damage in R${zeroImpactExpensiveDeathRounds.join(', R')}.`,
        round: zeroImpactExpensiveDeathRounds[0]
      });
    }

    const pHabits = bundle.roundHabits.filter((h) => h.steamId === focusPlayer.steamId);
    const wastedRounds = pHabits.filter((h) => h.unusedUtilityValue >= 400).sort((a, b) => b.unusedUtilityValue - a.unusedUtilityValue);
    if (wastedRounds.length >= 2) {
      debrief.push({
        severity: 'leak',
        title: `Unused Utility Leak (${wastedRounds.length} rounds)`,
        detail: `${focusPlayer.playerName} died ${wastedRounds.length}× holding $400+ utility (peak $${wastedRounds[0].unusedUtilityValue} in R${wastedRounds[0].round}).`,
        round: wastedRounds[0].round
      });
    }

    const pDuels = bundle.duels.filter((d) => d.playerSteamId === focusPlayer.steamId);
    const lostDuels = pDuels.filter((d) => !d.won);
    if (lostDuels.length >= 3 && meta.callouts.length > 0) {
      const zoneCounts = new Map<string, { lost: number; total: number; sample: typeof lostDuels[number] }>();
      for (const d of pDuels) {
        let best = meta.callouts[0].name;
        let bestD2 = Infinity;
        for (const c of meta.callouts) {
          const d2 = (d.playerX - c.worldX) ** 2 + (d.playerY - c.worldY) ** 2;
          if (d2 < bestD2) { bestD2 = d2; best = c.name; }
        }
        const cur = zoneCounts.get(best) ?? { lost: 0, total: 0, sample: d };
        cur.total++;
        if (!d.won) { cur.lost++; cur.sample = d; }
        zoneCounts.set(best, cur);
      }
      const worst = Array.from(zoneCounts.entries())
        .filter(([, v]) => v.lost >= 2 && v.lost / v.total >= 0.6)
        .sort((a, b) => b[1].lost - a[1].lost)[0];
      if (worst) {
        debrief.push({
          severity: 'leak',
          title: `Rough Zone: ${worst[0]}`,
          detail: `${focusPlayer.playerName} lost ${worst[1].lost}/${worst[1].total} duels around ${worst[0]}.`,
          round: worst[1].sample.round,
          tick: Math.max(0, worst[1].sample.tick - 96)
        });
      }
    }

    if (focusPlayer.adr >= 85 || focusPlayer.counterStrafePct >= 82) {
      debrief.push({
        severity: 'strength',
        title: `Standout Impact (${focusPlayer.playerName})`,
        detail: `Posted ${focusPlayer.adr.toFixed(1)} ADR, ${focusPlayer.kastPct.toFixed(1)}% KAST, and ${focusPlayer.counterStrafePct.toFixed(1)}% counter-strafe accuracy.`
      });
    }
  }

  // Aggregate 1v1 Kill Matrix & chronological Round-by-Round Killfeed
  const kmMap = new Map<string, KillMatrixEntry>();
  const roundFeed: Record<string, RoundFeedEvent[]> = {};
  for (const ev of bundle.timelineEvents) {
    if (
      ev.eventType === 'Kill' ||
      ev.eventType === 'BombPlant' ||
      ev.eventType === 'BombDefuse' ||
      ev.eventType === 'Pause'
    ) {
      const rKey = String(ev.round);
      if (!roundFeed[rKey]) roundFeed[rKey] = [];
      roundFeed[rKey].push({
        id: ev.id,
        round: ev.round,
        tick: ev.tick,
        eventType: ev.eventType,
        actorSteamId: ev.actorSteamId,
        actorName: ev.actorName,
        targetSteamId: ev.targetSteamId,
        targetName: ev.targetName,
        weapon: ev.weapon,
        wasHeadshot: ev.wasHeadshot,
        isOpeningDuel: ev.isOpeningDuel,
        summary: ev.summary
      });
    }
    if (
      ev.eventType === 'Kill' &&
      ev.actorSteamId &&
      ev.targetSteamId &&
      ev.actorSteamId !== '0' &&
      ev.targetSteamId !== '0' &&
      ev.actorSteamId !== ev.targetSteamId
    ) {
      const key = `${ev.actorSteamId}__${ev.targetSteamId}`;
      const cur = kmMap.get(key) ?? {
        attackerSteamId: ev.actorSteamId,
        victimSteamId: ev.targetSteamId,
        kills: 0,
        headshots: 0
      };
      cur.kills++;
      if (ev.wasHeadshot) cur.headshots++;
      kmMap.set(key, cur);
    }
  }
  for (const ps of bundle.pauseSegments ?? []) {
    const rKey = String(ps.round);
    if (!roundFeed[rKey]) roundFeed[rKey] = [];
    const alreadyHas = roundFeed[rKey].some((e) => e.eventType === 'Pause' && Math.abs(e.tick - ps.startTick) <= 128);
    if (!alreadyHas) {
      const label =
        ps.pauseType === 'TacticalCT'
          ? 'CT Tactical Timeout'
          : ps.pauseType === 'TacticalT'
            ? 'T Tactical Timeout'
            : ps.pauseType === 'Technical'
              ? 'Technical Pause'
              : 'Admin Pause';
      const durText =
        ps.durationSec >= 60
          ? `${Math.floor(ps.durationSec / 60)}m ${Math.round(ps.durationSec % 60)}s`
          : `${Math.round(ps.durationSec)}s`;
      roundFeed[rKey].push({
        id: -ps.startTick,
        round: ps.round,
        tick: ps.startTick,
        eventType: 'Pause',
        actorSteamId: '0',
        actorName: '',
        targetSteamId: '0',
        targetName: '',
        weapon: ps.pauseType,
        wasHeadshot: false,
        isOpeningDuel: false,
        summary: `${label} (${durText})`
      });
    }
  }
  for (const rKey of Object.keys(roundFeed)) {
    roundFeed[rKey].sort((a, b) => a.tick - b.tick);
  }
  const killMatrix = Array.from(kmMap.values());

  return {
    match: bundle.match,
    map: meta,
    rounds,
    winners: bundle.roundWinners,
    halfScores,
    economies,
    playerRoundEconomies,
    matchEconomy,
    killMatrix,
    roundFeed,
    pauseSegments: bundle.pauseSegments ?? [],
    debrief: debrief.slice(0, 4),
    scoreboard,
    highlights: computeHighlights([bundle], undefined, 25),
    bookmarks,
    openingKills: bundle.timelineEvents.filter((e) => e.eventType === 'Kill' && e.isOpeningDuel)
  };
}
