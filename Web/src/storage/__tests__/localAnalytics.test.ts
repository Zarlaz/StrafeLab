import { describe, expect, it } from 'vitest';
import {
  buildMatchSummary,
  computeEconomyAnalytics,
  computeHabits,
  computeHighlights,
  computeMatchCards,
  computeMultiMatchAnalytics,
  computeOverviewMetrics,
  computePersonalRecords,
  computeRadarDuels,
  computeScoreboard,
  computeSquadChemistry,
  generateSyntheticSampleBundles,
  isEcoBreaker,
  isUnderBuy,
  isZeroImpactExpensiveDeath,
  normalizeRawBundle
} from '../localAnalytics';
import type { StoredMatchBundle } from '../localDb';
import { isSupportedDemoFileName, normalizeDemoFileName } from '../../utils/demoArchive';

function makeBundles(): StoredMatchBundle[] {
  return generateSyntheticSampleBundles().map((b, idx) => ({
    ...b,
    id: idx + 1,
    match: { ...b.match, id: idx + 1 }
  }));
}

describe('StrafeLab Analytics Engine', () => {
  it('computes overview KPIs, CT/T side splits, and pre-aim error', () => {
    const bundles = makeBundles();
    const metrics = computeOverviewMetrics(bundles);
    expect(metrics.totalMatches).toBe(bundles.length);
    expect(metrics.totalFirstShots).toBeGreaterThan(0);
    expect(metrics.counterStrafeAccuracyPct).toBeGreaterThan(0);
    expect(metrics.counterStrafeAccuracyPct).toBeLessThanOrEqual(100);
    expect(metrics.adr).toBeGreaterThan(0);
    expect(metrics.kastPct).toBeGreaterThan(0);
    expect(metrics.avgPreAimErrorDeg).toBeGreaterThanOrEqual(0);
    expect(metrics.sideSplit).toBeDefined();
    expect((metrics.sideSplit?.ctDuels ?? 0) + (metrics.sideSplit?.tDuels ?? 0)).toBeGreaterThan(0);
  });

  it('computes scoreboard with HLTV-style rating, grades, and MVP', () => {
    const bundles = makeBundles();
    const board = computeScoreboard(bundles, 1);
    expect(board.length).toBeGreaterThanOrEqual(10);
    expect(board[0].isMvp).toBe(true);
    expect(board[0].hltvRating).toBeGreaterThan(0.1);
    expect(['S', 'A', 'B', 'C', 'D']).toContain(board[0].grade);
  });

  it('computes callout zones and utility overlays on radar', () => {
    const bundles = makeBundles();
    const firstMap = bundles[0].match.mapName;
    const radar = computeRadarDuels(bundles, firstMap);
    expect(radar.duels.length).toBeGreaterThan(0);
    expect(radar.zones.length).toBeGreaterThan(0);
    expect(radar.utilities.length).toBeGreaterThan(0);
  });

  it('computes Death Diagnosis and warmup drills in Habit Lab', () => {
    const bundles = makeBundles();
    const habits = computeHabits(bundles);
    expect(habits.summary.roundsTracked).toBeGreaterThan(0);
    expect(habits.warmup.length).toBeGreaterThan(0);
    expect(habits.deathDiagnosis.length).toBe(5);
    expect(habits.totalDeathsAnalyzed).toBeGreaterThan(0);
  });

  it('computes personal records and early vs recent delta', () => {
    const bundles = makeBundles();
    const rec = computePersonalRecords(bundles);
    expect(rec.bestAdr?.value).toBeGreaterThan(0);
    expect(rec.mostKills?.value).toBeGreaterThan(0);
    expect(rec.first5VsLast5).toBeDefined();
  });

  it('builds match summary with post-match debrief and highlights', () => {
    const bundles = makeBundles();
    const summary = buildMatchSummary(bundles[0], []);
    expect(summary.scoreboard.length).toBeGreaterThan(0);
    expect(Array.isArray(summary.debrief)).toBe(true);
    expect(Array.isArray(computeHighlights(bundles))).toBe(true);
    expect(computeSquadChemistry(bundles)).toHaveProperty('tradeDuos');
  });
  it('computes match cards, multi-match averages, and sample-size X/Y counts', () => {
    const bundles = makeBundles();
    const cards = computeMatchCards(bundles);
    expect(cards.length).toBe(bundles.length);
    expect(cards[0].totalRounds).toBeGreaterThan(0);
    expect(cards[0].hltvRating).toBeGreaterThan(0.1);
    expect(['S', 'A', 'B', 'C', 'D']).toContain(cards[0].grade);
    expect(cards[0].headshotPct).toBeGreaterThanOrEqual(0);
    expect(cards[0].headshotPct).toBeLessThanOrEqual(100);

    const multi = computeMultiMatchAnalytics(bundles, [1, 2]);
    expect(multi.matchCount).toBe(2);
    expect(multi.metrics.accurateFirstShots).toBeDefined();
    expect(multi.metrics.totalFirstShots).toBeGreaterThan(0);
    expect(multi.scoreboard.length).toBeGreaterThan(0);
  });

  it('unpacks compact tuple replay rounds from WASM cleanly', () => {
    const { bundle } = normalizeRawBundle({
      match: { mapName: 'de_mirage', scoreCt: 13, scoreT: 9, matchResult: 'Win' },
      players: [],
      replayRounds: [
        {
          round: 1,
          startTick: 100,
          endTick: 500,
          steamIds: ['76561198000000001'],
          names: ['Tester'],
          weapons: ['', 'weapon_ak47'],
          compactFrames: [{ tick: 100, p: [[0, 2, 10.5, 20.5, 5.0, 90, 100, 3, 1, 64]] }]
        }
      ]
    });
    expect(bundle.replayRounds[0].frames[0].players[0]).toMatchObject({
      steamId: '76561198000000001',
      name: 'Tester',
      side: 2,
      posX: 10.5,
      posY: 20.5,
      posZ: 5,
      isAlive: true,
      isFiring: true,
      activeWeapon: 'weapon_ak47',
      utilityMask: 64
    });
  });
  it('computes economy analytics, buy-sync heuristics, legacy fallback, and FACEIT half scores', () => {
    const bundles = makeBundles();
    const econ = computeEconomyAnalytics(bundles);
    expect(econ.matchesAnalyzed).toBe(bundles.length);
    expect(econ.hasDetailedEconomy).toBe(true);
    expect(econ.legacyMatchesCount).toBe(0);
    expect(econ.totalRounds).toBeGreaterThan(20);
    expect(econ.matchupMatrix.length).toBe(16);
    expect(econ.pistolConversion.pistolRounds).toBeGreaterThan(0);
    expect(econ.discipline.roundsTracked).toBeGreaterThan(0);
    expect(econ.discipline.damagePer1kSpent).toBeGreaterThan(0);

    const ctOnly = computeEconomyAnalytics(bundles, undefined, 'all', 'CT');
    const tOnly = computeEconomyAnalytics(bundles, undefined, 'all', 'T');
    expect(ctOnly.totalRounds + tOnly.totalRounds).toBe(econ.totalRounds);

    // Carried-over rifle on team eco (cashSpent = 0) should NOT be flagged as eco-breaker
    expect(
      isEcoBreaker({
        round: 4,
        steamId: '1',
        side: 'CT',
        cashStart: 1900,
        cashSpent: 0,
        cashRemaining: 1900,
        equipValue: 3700,
        carriedOverEquipValue: 3700,
        damageDealt: 120,
        kills: 1,
        died: false,
        survivedOnLoss: false,
        teamBuyType: 'Eco'
      })
    ).toBe(false);

    // Spending $2,100 and dropping below $2k on team Eco SHOULD be flagged
    expect(
      isEcoBreaker({
        round: 4,
        steamId: '1',
        side: 'CT',
        cashStart: 3200,
        cashSpent: 2100,
        cashRemaining: 1100,
        equipValue: 2300,
        carriedOverEquipValue: 0,
        damageDealt: 0,
        kills: 0,
        died: true,
        survivedOnLoss: false,
        teamBuyType: 'Eco'
      })
    ).toBe(true);

    expect(
      isUnderBuy({
        round: 8,
        steamId: '1',
        side: 'T',
        cashStart: 5200,
        cashSpent: 1200,
        cashRemaining: 4000,
        equipValue: 1800,
        carriedOverEquipValue: 0,
        damageDealt: 40,
        kills: 0,
        died: true,
        survivedOnLoss: false,
        teamBuyType: 'Full-Buy'
      })
    ).toBe(true);

    expect(
      isZeroImpactExpensiveDeath({
        round: 9,
        steamId: '1',
        side: 'CT',
        cashStart: 5000,
        cashSpent: 4600,
        cashRemaining: 400,
        equipValue: 4600,
        carriedOverEquipValue: 0,
        damageDealt: 0,
        kills: 0,
        died: true,
        survivedOnLoss: false,
        teamBuyType: 'Full-Buy'
      })
    ).toBe(true);

    // Legacy bundle without playerRoundEconomies still backfills matchup win rates from roundWinners
    const legacyBundle = {
      ...bundles[0],
      playerRoundEconomies: [],
      roundEconomies: (bundles[0].roundEconomies ?? []).map((e) => ({
        round: e.round,
        ctEquipValue: e.ctEquipValue,
        tEquipValue: e.tEquipValue,
        ctBuyType: e.ctBuyType,
        tBuyType: e.tBuyType
      }))
    };
    const legacyEcon = computeEconomyAnalytics([legacyBundle]);
    expect(legacyEcon.legacyMatchesCount).toBe(1);
    expect(legacyEcon.hasDetailedEconomy).toBe(false);
    expect(legacyEcon.totalRounds).toBeGreaterThan(0);

    // Match summary includes half-score splits, matchEconomy, killMatrix, and chronological roundFeed
    const summary = buildMatchSummary(bundles[0], []);
    expect(summary.halfScores).toBeDefined();
    expect(
      (summary.halfScores!.firstHalfCt + summary.halfScores!.secondHalfCt + summary.halfScores!.overtimeCt)
    ).toBe(bundles[0].match.scoreCt);
    expect(summary.matchEconomy?.hasDetailedEconomy).toBe(true);
    expect(Array.isArray(summary.killMatrix)).toBe(true);
    expect((summary.killMatrix ?? []).length).toBeGreaterThan(0);
    expect(summary.roundFeed).toBeDefined();
    const r1Feed = summary.roundFeed?.['1'] ?? [];
    expect(r1Feed.length).toBeGreaterThan(0);
    for (let i = 1; i < r1Feed.length; i++) {
      expect(r1Feed[i].tick).toBeGreaterThanOrEqual(r1Feed[i - 1].tick);
    }
    expect((summary.pauseSegments ?? []).length).toBeGreaterThan(0);
    const r8Feed = summary.roundFeed?.['8'] ?? [];
    expect(r8Feed.some((e) => e.eventType === 'Pause')).toBe(true);
  });
});

describe('Demo Archive Helpers', () => {
  it('recognizes .dem, .dem.zst, and .dem.gz filenames', () => {
    expect(isSupportedDemoFileName('match.dem')).toBe(true);
    expect(isSupportedDemoFileName('faceit_123.dem.zst')).toBe(true);
    expect(isSupportedDemoFileName('mm_456.dem.gz')).toBe(true);
    expect(isSupportedDemoFileName('notes.txt')).toBe(false);
  });

  it('normalizes compressed archive names back to .dem', () => {
    expect(normalizeDemoFileName('faceit_123.dem.zst')).toBe('faceit_123.dem');
    expect(normalizeDemoFileName('mm_456.dem.gz')).toBe('mm_456.dem');
    expect(normalizeDemoFileName('raw.zst')).toBe('raw.dem');
    expect(normalizeDemoFileName('plain.dem')).toBe('plain.dem');
  });
});
