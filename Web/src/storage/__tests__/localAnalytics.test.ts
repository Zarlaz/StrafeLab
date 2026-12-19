import { describe, expect, it } from 'vitest';
import {
  buildMatchSummary,
  computeHabits,
  computeHighlights,
  computeOverviewMetrics,
  computePersonalRecords,
  computeRadarDuels,
  computeScoreboard,
  computeSquadChemistry,
  generateSyntheticSampleBundles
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
