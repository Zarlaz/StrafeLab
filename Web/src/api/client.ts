import { localDb } from '../storage/localDb';
import { CS2_MAPS, getMapMeta, STAT_GLOSSARY } from '../storage/staticData';
import {
  buildMatchSummary,
  computeFlickList,
  computeHabits,
  computeHighlights,
  computeKnownPlayers,
  computeMapPool,
  computeMatchTrends,
  computeOverviewMetrics,
  computeRadarDuels,
  computeScoreboard,
  computeWeaponBreakdown,
  generateSyntheticSampleBundles,
  normalizeRawBundle
} from '../storage/localAnalytics';
import { mixRoundVoiceToWavBlob } from '../storage/voiceMixer';

export interface MatchRecord {
  id: number;
  fileHash: string;
  fileName: string;
  mapName: string;
  mapDisplayName: string;
  playedAt: string;
  playedAtLocalText: string;
  source: string;
  scoreCt: number;
  scoreT: number;
  matchResult: string;
  totalRounds: number;
  customNote: string;
  dropdownLabel: string;
}

export interface ParsedPlayerInfo {
  steamId: string;
  name: string;
  kills: number;
  deaths: number;
  assists?: number;
  flashAssists?: number;
  totalDamage?: number;
  kastRounds?: number;
  roundsPlayed?: number;
  clutchesWon?: number;
  finalTeam?: number;
}

export interface TiltComparison {
  normalRoundsShots: number;
  tiltedRoundsShots: number;
  normalCounterStrafePct: number;
  tiltedCounterStrafePct: number;
  normalOverflickPct: number;
  tiltedOverflickPct: number;
  normalOpeningWinPct: number;
  tiltedOpeningWinPct: number;
}

export interface OverviewMetrics {
  totalMatches: number;
  totalFirstShots: number;
  counterStrafeAccuracyPct: number;
  overflickPct: number;
  underflickPct: number;
  onTargetPct: number;
  avgOvershootDeg: number;
  openingDuelsTotal: number;
  openingDuelWinratePct: number;
  adr?: number;
  kastPct?: number;
  kdRatio?: number;
  headshotPct?: number;
  clutchesWon?: number;
  multiKills?: number;
  tilt: TiltComparison;
}

export interface MapPoolStat {
  mapName: string;
  displayName: string;
  matches: number;
  wins: number;
  losses: number;
  winratePct: number;
  counterStrafePct: number;
  openingWinPct: number;
}

export interface MatchHighlight {
  matchId: number;
  mapDisplayName: string;
  playedAtText: string;
  round: number;
  firstKillTick: number;
  playerSteamId: string;
  playerName: string;
  kills: number;
  tag: string;
}

export interface MatchTrendPoint {
  label: string;
  mapName: string;
  counterStrafePct: number;
  overflickPct: number;
  openingWinPct: number;
}

export interface ScoreBreakdown {
  totalScore: number;
  grade: string;
  combatPts: number;
  openingPts: number;
  counterStrafePts: number;
  aimPts: number;
  composurePts: number;
}

export interface PlayerDetailedStats {
  steamId: string;
  playerName: string;
  matchesPlayed: number;
  totalRounds?: number;
  kills: number;
  deaths: number;
  assists: number;
  flashAssists: number;
  adr: number;
  kastPct: number;
  clutchesWon: number;
  multiKills: number;
  kdRatio: number;
  killsPerRound?: number;
  headshotPct: number;
  firstShots: number;
  counterStrafePct: number;
  flickCount: number;
  overflickPct: number;
  underflickPct: number;
  onTargetPct?: number;
  avgOvershootDeg: number;
  avgMicroCorrectionDeg?: number;
  openingDuels: number;
  openingWins: number;
  openingLosses: number;
  openingDuelWinPct: number;
  tradeKills: number;
  untradedDeaths: number;
  enemiesBlinded: number;
  avgUnusedUtil: number;
  tiltCounterStrafeDelta: number;
  score: number;
  grade: string;
  mvpCount: number;
  isMvp: boolean;
  finalTeam: number;
  roleBadge: string;
  strengths: string[];
  leaks: string[];
  breakdown?: ScoreBreakdown;
}

export interface WeaponStatSummary {
  weapon: string;
  totalFirstShots: number;
  accurateShots: number;
  counterStrafePct: number;
  avgSpeedRatio: number;
  hitRateAccuratePct?: number;
  hitRateMovingPct?: number;
}

export interface ShotEvent {
  id?: number;
  matchId: number;
  round: number;
  tick: number;
  weapon: string;
  speedRatio: number;
  isAbove34Pct: boolean;
  didHit?: boolean;
  hitEnemy?: boolean;
  wasHeadshot?: boolean;
}

export interface FlickEvent {
  id?: number;
  matchId: number;
  round: number;
  tick: number;
  weapon: string;
  preAngleErrorDeg?: number;
  shotAngleErrorDeg?: number;
  overshootDeg: number;
  microCorrectionDeg?: number;
  classification: string;
  didHit?: boolean;
}

export interface HabitLabMetrics {
  roundsTracked: number;
  avgUnusedUtilityDollars: number;
  totalUnusedUtilityDollars: number;
  enemiesBlinded: number;
  avgEnemyBlindSec: number;
  teamFlashes: number;
  selfFlashes: number;
  tradeKills: number;
  untradedDeaths: number;
  tradeEfficiencyPct: number;
  avgTtdMs: number;
  tapCount: number;
  burstCount: number;
  sprayCount: number;
}

export interface SessionFatiguePoint {
  gameNumberInSession: number;
  avgCounterStrafePct: number;
  avgOverflickPct: number;
  sampleMatches: number;
}

export interface WarmupDrill {
  title: string;
  duration: string;
  targetLeak: string;
  instructions: string;
}

export interface DuelEvent {
  id?: number;
  matchId: number;
  round: number;
  tick: number;
  mapName: string;
  side: string;
  isOpeningDuel: boolean;
  won: boolean;
  playerX: number;
  playerY: number;
  enemyX: number;
  enemyY: number;
  weapon: string;
}

export interface MatchSummaryResponse {
  match: MatchRecord;
  map: MapMetadata;
  rounds: number[];
  winners: Record<string, number>;
  scoreboard: PlayerDetailedStats[];
  highlights: MatchHighlight[];
  bookmarks: MatchBookmark[];
  openingKills: MatchTimelineEvent[];
}

export interface ParseProgressEvent {
  fileName: string;
  stage: string;
  progressPct: number;
  isActive: boolean;
}

export interface MapMetadata {
  mapName: string;
  displayName: string;
  posX: number;
  posY: number;
  scale: number;
  lowerZThreshold?: number | null;
  callouts: { name: string; worldX: number; worldY: number }[];
}

export interface ReplayPlayerState {
  steamId: string;
  name: string;
  side: number;
  posX: number;
  posY: number;
  yaw: number;
  health: number;
  isAlive: boolean;
  isFiring: boolean;
  activeWeapon: string;
  utilityMask: number;
}

export interface ReplayFrame {
  tick: number;
  players: ReplayPlayerState[];
}

export interface ReplayRoundData {
  matchId: number;
  round: number;
  startTick: number;
  endTick: number;
  frames: ReplayFrame[];
}

export interface MatchTimelineEvent {
  id: number;
  round: number;
  tick: number;
  eventType: string;
  actorSteamId: string;
  actorName: string;
  targetSteamId: string;
  targetName: string;
  weapon: string;
  posX: number;
  posY: number;
  targetX: number;
  targetY: number;
  speedRatio: number;
  overshootDeg: number;
  isAbove34Pct: boolean;
  wasHeadshot: boolean;
  isOpeningDuel: boolean;
  summary: string;
}

export interface ReplayUtilityEvent {
  id: number;
  round: number;
  startTick: number;
  endTick: number;
  utilityType: string;
  throwerSteamId: string;
  throwerName: string;
  side: number;
  throwX: number;
  throwY: number;
  landX: number;
  landY: number;
}

export interface ReplayBlindEvent {
  id: number;
  round: number;
  victimSteamId: string;
  victimName: string;
  attackerSteamId: string;
  attackerName: string;
  startTick: number;
  endTick: number;
  durationSec: number;
}

export interface MatchChatMessage {
  id: number;
  round: number;
  tick: number;
  senderSteamId: string;
  senderName: string;
  side: number;
  isTeamChat: boolean;
  message: string;
}

export interface MatchVoiceSegment {
  id: number;
  matchId: number;
  round: number;
  speakerSteamId: string;
  speakerName: string;
  side: number;
  startTick: number;
  endTick: number;
  durationSec: number;
  hasAudio: boolean;
}

export interface SavedStrat {
  id: number;
  mapName: string;
  name: string;
  side: string;
  strokesJson: string;
  createdAt: string;
}

export interface MatchBookmark {
  id: number;
  matchId: number;
  round: number;
  tick: number;
  note: string;
  createdAt: string;
}

export interface StatDefinition {
  key: string;
  title: string;
  category: string;
  whatItRepresents: string;
  howItIsMeasured: string;
}

// ==================== DIRECT IN-BROWSER .NET 10 WASM BRIDGE ====================

type ProgressListener = (ev: ParseProgressEvent) => void;
const progressListeners = new Set<ProgressListener>();
let wasmBridgePromise: Promise<any> | null = null;

function emitProgress(fileName: string, progressPct: number, stage: string) {
  const payload: ParseProgressEvent = {
    fileName,
    stage,
    progressPct,
    isActive: progressPct < 100
  };
  progressListeners.forEach((cb) => cb(payload));
}

function yieldViaMessageChannel(): Promise<void> {
  return new Promise((resolve) => {
    const ch = new MessageChannel();
    ch.port1.onmessage = () => resolve();
    ch.port2.postMessage(null);
  });
}

async function getWasmBridge() {
  if (wasmBridgePromise) return wasmBridgePromise;

  wasmBridgePromise = (async () => {
    const base = import.meta.env.BASE_URL || './';
    const normalized = base.endsWith('/') ? base : `${base}/`;
    const dotnetUrl = new URL(`${normalized}wasm/_framework/dotnet.js`, window.location.href).href;

    let mod: any;
    try {
      mod = await import(/* @vite-ignore */ dotnetUrl);
    } catch (e: any) {
      wasmBridgePromise = null;
      throw new Error(`Could not load WASM runtime at ${dotnetUrl}: ${e?.message || e}`);
    }

    const { dotnet } = mod;
    const { setModuleImports, getAssemblyExports, getConfig } = await dotnet
      .withDiagnosticTracing(false)
      .create();

    setModuleImports('workerBridge', {
      reportProgress: (fileName: string, pct: number) => {
        emitProgress(fileName, pct, `Parsing in browser WASM (${pct.toFixed(2)}%)`);
      },
      yieldToBrowser: () => yieldViaMessageChannel()
    });

    const config = getConfig();
    const assemblyExports = await getAssemblyExports(config.mainAssemblyName);
    return assemblyExports.cs2Analyzer.Wasm.DemoWasmBridge;
  })();

  return wasmBridgePromise;
}

function triggerBlobDownload(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

// ==================== 100% STATELESS CLIENT API ====================

export const api = {
  onParseProgress: (cb: ProgressListener) => {
    progressListeners.add(cb);
    return () => {
      progressListeners.delete(cb);
    };
  },

  maps: async () => CS2_MAPS,
  glossary: async () => STAT_GLOSSARY,

  matches: async (): Promise<MatchRecord[]> => {
    const all = await localDb.getAllMatches();
    return all.map((b) => b.match);
  },

  matchSummary: async (id: number): Promise<MatchSummaryResponse> => {
    const bundle = await localDb.getMatch(id);
    if (!bundle) throw new Error('Match not found in local browser storage.');
    const bookmarks = await localDb.getBookmarks(id);
    return buildMatchSummary(bundle, bookmarks);
  },

  deleteMatch: async (id: number) => {
    await localDb.deleteMatch(id);
  },

  updateMatchNote: async (id: number, note: string) => {
    await localDb.updateMatchNote(id, note);
  },

  overview: async (steamId?: string, timeframe?: string) => {
    const bundles = await localDb.getAllMatches();
    return {
      metrics: computeOverviewMetrics(bundles, steamId, timeframe),
      trends: computeMatchTrends(bundles, steamId, 15),
      mapPool: computeMapPool(bundles, steamId, timeframe),
      highlights: computeHighlights(bundles, steamId, 12),
      matches: bundles.slice(0, 30).map((b) => b.match),
      players: computeKnownPlayers(bundles)
    };
  },

  players: async (matchId?: number) => {
    const bundles = await localDb.getAllMatches();
    return {
      tracked: computeKnownPlayers(bundles),
      matches: bundles.slice(0, 50).map((b) => b.match),
      matchId,
      scoreboard: computeScoreboard(bundles, matchId)
    };
  },

  counterStrafe: async (steamId?: string, timeframe?: string) => {
    const bundles = await localDb.getAllMatches();
    const { weapons, shots } = computeWeaponBreakdown(bundles, steamId, timeframe);
    return {
      metrics: computeOverviewMetrics(bundles, steamId, timeframe),
      weapons,
      shots
    };
  },

  flicks: async (steamId?: string, timeframe?: string) => {
    const bundles = await localDb.getAllMatches();
    return {
      metrics: computeOverviewMetrics(bundles, steamId, timeframe),
      flicks: computeFlickList(bundles, steamId, timeframe)
    };
  },

  habits: async (steamId?: string, timeframe?: string) => {
    const bundles = await localDb.getAllMatches();
    return computeHabits(bundles, steamId, timeframe);
  },

  radar: async (mapName: string, side?: string, openingOnly?: boolean, steamId?: string) => {
    const bundles = await localDb.getAllMatches();
    const map = getMapMeta(mapName);
    const { playedMaps, duels } = computeRadarDuels(bundles, map.mapName, side, openingOnly, steamId);
    return { map, playedMaps, duels };
  },

  replayMeta: async (matchId: number) => {
    const bundle = await localDb.getMatch(matchId);
    if (!bundle) throw new Error('Match not found.');
    const bookmarks = await localDb.getBookmarks(matchId);
    return {
      match: bundle.match,
      map: getMapMeta(bundle.match.mapName),
      rounds: bundle.replayRounds.map((r) => r.round),
      winners: bundle.roundWinners,
      bookmarks
    };
  },

  replayRound: async (matchId: number, round: number) => {
    const bundle = await localDb.getMatch(matchId);
    if (!bundle) {
      return { roundData: null, events: [], utilities: [], blinds: [], chats: [], voices: [] };
    }
    return {
      roundData: bundle.replayRounds.find((r) => r.round === round) ?? null,
      events: bundle.timelineEvents.filter((e) => e.round === round),
      utilities: bundle.replayUtilities.filter((u) => u.round === round),
      blinds: bundle.replayBlinds.filter((b) => b.round === round),
      chats: bundle.chatMessages.filter((c) => c.round === round),
      voices: bundle.voiceSegments.filter((v) => v.round === round)
    };
  },

  strats: (mapName: string) => localDb.getStrats(mapName),
  saveStrat: async (mapName: string, name: string, side: string, strokesJson: string) => ({
    id: await localDb.saveStrat(mapName, name, side, strokesJson)
  }),
  deleteStrat: (id: number) => localDb.deleteStrat(id),

  bookmarks: (matchId: number) => localDb.getBookmarks(matchId),
  addBookmark: async (matchId: number, round: number, tick: number, note: string) => ({
    id: await localDb.addBookmark(matchId, round, tick, note)
  }),
  deleteBookmark: (id: number) => localDb.deleteBookmark(id),

  getVoiceAudioBuffer: async (segmentId: number): Promise<ArrayBuffer | null> => {
    const blob = await localDb.getVoiceBlob(segmentId);
    return blob ? blob.arrayBuffer() : null;
  },

  downloadVoiceClip: async (seg: MatchVoiceSegment) => {
    const blob = await localDb.getVoiceBlob(seg.id);
    if (!blob) return;
    const safeSpeaker = seg.speakerName.replace(/[^a-zA-Z0-9_-]/g, '') || 'player';
    triggerBlobDownload(blob, `R${seg.round}_${safeSpeaker}_tick${seg.startTick}.wav`);
  },

  downloadRoundVoiceMix: async (
    matchId: number,
    round: number,
    segments: MatchVoiceSegment[],
    side: 'all' | 'ct' | 't',
    mutedIds: string[]
  ) => {
    const blob = await mixRoundVoiceToWavBlob(segments, side, mutedIds);
    if (!blob) throw new Error('No audible voice clips found for the selected filter.');
    triggerBlobDownload(blob, `match${matchId}_R${round}_${side.toUpperCase()}_comms.wav`);
  },

  settings: async () => ({
    steamId: await localDb.getSetting('PrimarySteamId')
  }),

  saveSettings: async (s: { steamId?: string }) => {
    if (s.steamId !== undefined) await localDb.setSetting('PrimarySteamId', s.steamId.trim());
    return { saved: true };
  },

  exportBackup: async () => {
    const json = await localDb.exportBackupJson();
    const blob = new Blob([json], { type: 'application/json' });
    triggerBlobDownload(blob, `cs2analyzer_backup_${new Date().toISOString().slice(0, 10)}.json`);
  },

  importBackup: async (file: File) => {
    const text = await file.text();
    return localDb.importBackupJson(text);
  },

  loadSampleData: async () => {
    const bundles = generateSyntheticSampleBundles();
    for (const b of bundles) {
      await localDb.saveMatchBundle(b);
    }
    return { loaded: bundles.length };
  },

  clearAllData: async () => {
    await localDb.clearAll();
    return { cleared: true };
  },

  uploadDemo: async (file: File, decodeVoiceAudio = false) => {
    const preferredSteamId = await localDb.getSetting('PrimarySteamId');
    emitProgress(file.name, 4, 'Loading .NET WASM runtime...');
    const bridge = await getWasmBridge();
    emitProgress(file.name, 8, 'Reading .dem file...');
    const bytes = new Uint8Array(await file.arrayBuffer());
    emitProgress(file.name, 10, 'Parsing CS2 demo...');
    const json: string = await bridge.ParseDemoAsync(
      bytes,
      file.name,
      file.lastModified || Date.now(),
      preferredSteamId || '',
      decodeVoiceAudio
    );
    emitProgress(file.name, 97, 'Saving match to IndexedDB...');
    const raw = JSON.parse(json);
    const { bundle, voiceBlobs } = normalizeRawBundle(raw);
    const matchId = await localDb.saveMatchBundle(bundle, voiceBlobs);
    emitProgress(file.name, 100, 'Done');
    return {
      matchId,
      mapName: bundle.match.mapDisplayName,
      score: `${bundle.match.scoreCt}-${bundle.match.scoreT}`,
      players: bundle.players.length,
      chatMessages: bundle.chatMessages.length,
      voiceSegments: bundle.voiceSegments.length
    };
  }
};

export function radarImageUrl(mapName: string, lower = false): string {
  const base = import.meta.env.BASE_URL || './';
  const normalized = base.endsWith('/') ? base : `${base}/`;
  return `${normalized}maps/${mapName}${lower ? '_lower' : ''}_radar.png`;
}

export function worldToRadar(map: MapMetadata, wx: number, wy: number, size = 1024): [number, number] {
  const px = ((wx - map.posX) / map.scale) * (size / 1024);
  const py = ((map.posY - wy) / map.scale) * (size / 1024);
  return [px, py];
}

export function shortWeaponTag(w?: string): string {
  if (!w) return '';
  const k = w.replace('weapon_', '').toLowerCase();
  const map: Record<string, string> = {
    ak47: 'AK', m4a1_silencer: 'M4A1-S', m4a1: 'M4A4', awp: 'AWP', deagle: 'DEAG',
    usp_silencer: 'USP', glock: 'GLOCK', p250: 'P250', fiveseven: '5-7', tec9: 'TEC9',
    galilar: 'GALIL', famas: 'FAMAS', mp9: 'MP9', mac10: 'MAC10', ssg08: 'SCOUT',
    aug: 'AUG', sg556: 'KRI', xm1014: 'XM', knife: 'KNIFE', c4: 'C4'
  };
  return map[k] ?? k.toUpperCase().slice(0, 6);
}
