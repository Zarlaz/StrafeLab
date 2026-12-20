import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  Camera,
  Download,
  Eraser,
  HelpCircle,
  Layers,
  Maximize2,
  Minimize2,
  Pause,
  PenTool,
  Play,
  Redo2,
  RotateCcw,
  Save,
  SkipBack,
  SkipForward,
  Trash2,
  Undo2,
  Volume2,
  VolumeX,
  Zap,
  Circle as CircleIcon,
  Minus,
  MousePointer,
  MoveUpRight,
  FolderOpen,
  Headphones,
  SlidersHorizontal,
  Square,
  Terminal,
  Users,
  Video
} from 'lucide-react';
import {
  api,
  MapMetadata,
  MatchBookmark,
  MatchChatMessage,
  MatchPauseSegment,
  MatchRecord,
  MatchTimelineEvent,
  MatchVoiceSegment,
  radarImageUrl,
  ReplayBlindEvent,
  ReplayPlayerState,
  ReplayRoundData,
  ReplayUtilityEvent,
  RoundEconomyInfo,
  SavedStrat,
  shortWeaponTag,
  worldToRadar
} from '../api/client';
import { useReplayAudio, VoiceSideFilter } from '../components/replay/useReplayAudio';
import ReplayRosterStrip from '../components/replay/ReplayRosterStrip';
import DuelInspectorCard from '../components/replay/DuelInspectorCard';
import type { StoredFlick, StoredShot } from '../storage/localDb';

type DrawTool = 'select' | 'brush' | 'arrow' | 'line' | 'circle' | 'eraser';
type StrokeTool = Exclude<DrawTool, 'select'>;
type RightTab = 'squads' | 'events' | 'chat' | 'voice' | 'bookmarks';

interface Stroke {
  tool: StrokeTool;
  color: string;
  width: number;
  dashed: boolean;
  points: [number, number][];
}

interface Props {
  refreshKey: number;
  initialTarget: { matchId: number; round?: number; tick?: number } | null;
  onTargetChange?: (target: { matchId: number; round?: number; tick?: number } | null) => void;
}

const SPEEDS = [0.25, 0.5, 1, 2, 4];
const COLORS = ['#38bdf8', '#f59e0b', '#ef4444', '#22c55e', '#ffffff', '#a855f7'];

export default function ReplayPage({ refreshKey, initialTarget, onTargetChange }: Props) {
  const [matches, setMatches] = useState<MatchRecord[]>([]);
  const [matchId, setMatchId] = useState<number>(0);
  const [mapMeta, setMapMeta] = useState<MapMetadata | null>(null);
  const [rounds, setRounds] = useState<number[]>([]);
  const [roundIdx, setRoundIdx] = useState<number>(0);
  const [winners, setWinners] = useState<Record<string, number>>({});
  const [economies, setEconomies] = useState<RoundEconomyInfo[]>([]);
  const [bookmarks, setBookmarks] = useState<MatchBookmark[]>([]);
  const [strats, setStrats] = useState<SavedStrat[]>([]);

  const [roundData, setRoundData] = useState<ReplayRoundData | null>(null);
  const [events, setEvents] = useState<MatchTimelineEvent[]>([]);
  const [utilities, setUtilities] = useState<ReplayUtilityEvent[]>([]);
  const [blinds, setBlinds] = useState<ReplayBlindEvent[]>([]);
  const [chats, setChats] = useState<MatchChatMessage[]>([]);
  const [voices, setVoices] = useState<MatchVoiceSegment[]>([]);
  const [roundShots, setRoundShots] = useState<StoredShot[]>([]);
  const [roundFlicks, setRoundFlicks] = useState<StoredFlick[]>([]);
  const [roundPauses, setRoundPauses] = useState<MatchPauseSegment[]>([]);
  const [skippedPauseToast, setSkippedPauseToast] = useState<string | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [speedIdx, setSpeedIdx] = useState(2);
  const [tick, setTick] = useState(0);
  const [selectedEvent, setSelectedEvent] = useState<MatchTimelineEvent | null>(null);
  const [followedSteamId, setFollowedSteamId] = useState<string | null>(null);
  const [followedName, setFollowedName] = useState<string>('');

  // UI panels & layers
  const [rightTab, setRightTab] = useState<RightTab>('events');
  const [eventFilter, setEventFilter] = useState<string>('all');
  const [liveSyncEvents, setLiveSyncEvents] = useState(true);
  const [isRecording, setIsRecording] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const [theater, setTheater] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [showLayers, setShowLayers] = useState(false);
  const [showStratsMenu, setShowStratsMenu] = useState(false);
  const [stratName, setStratName] = useState('');
  const [bookmarkNote, setBookmarkNote] = useState('');
  const [toast, setToast] = useState('');

  const [layers, setLayers] = useState({
    utility: true,
    cones: true,
    trails: false,
    names: true,
    autoAdvance: true,
    skipFreeze: true,
    lowerFloor: false
  });

  // Voice controls (Team filter + per-player mute + volume + Web Audio API lifecycle)
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [voiceSideFilter, setVoiceSideFilter] = useState<VoiceSideFilter>('all');
  const [voiceVolume, setVoiceVolume] = useState(0.85);
  const [mutedSpeakers, setMutedSpeakers] = useState<Set<string>>(new Set());
  const [showVoiceMixer, setShowVoiceMixer] = useState(false);
  const { playedVoiceRef, playVoiceSegment, stopAllAudio, resetPlayed } = useReplayAudio(
    voiceEnabled,
    voiceSideFilter,
    mutedSpeakers,
    voiceVolume
  );
  const pendingSeekTickRef = useRef<number | null>(initialTarget?.tick ?? null);

  // Telestrator state ('select' by default so mouse/touch pans & selects players cleanly)
  const [drawTool, setDrawTool] = useState<DrawTool>('select');
  const [brushColor, setBrushColor] = useState(COLORS[0]);
  const [brushWidth, setBrushWidth] = useState(4.5);
  const [brushDashed, setBrushDashed] = useState(false);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [redoStack, setRedoStack] = useState<Stroke[]>([]);
  const activeStrokeRef = useRef<Stroke | null>(null);

  // Canvas, Radar image, Zoom/Pan refs
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const radarImgRef = useRef<HTMLImageElement | null>(null);
  const radarBoundsRef = useRef({ left: 0, top: 0, width: 1024, height: 1024, midX: 512, midY: 512 });
  const [zoom, setZoom] = useState(1);
  const viewRef = useRef({ zoom: 1, panX: 0, panY: 0, scale: 1, offX: 0, offY: 0, w: 1200, h: 800 });
  const panStateRef = useRef({ active: false, moved: false, startX: 0, startY: 0, lastX: 0, lastY: 0, lastRightClickMs: 0 });

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? '' : cur)), 2800);
  }, []);

  // Load match list
  useEffect(() => {
    if (initialTarget?.tick) pendingSeekTickRef.current = initialTarget.tick;
    api.matches().then((list) => {
      setMatches(list);
      if (initialTarget?.matchId && list.some((m) => m.id === initialTarget.matchId)) {
        setMatchId(initialTarget.matchId);
      } else if (list.length > 0 && !list.some((m) => m.id === matchId)) {
        setMatchId(list[0].id);
      }
    }).catch(() => {});
  }, [refreshKey, initialTarget?.matchId, initialTarget?.round, initialTarget?.tick]);

  // Load match meta (rounds, winners, map, bookmarks, strats)
  useEffect(() => {
    if (!matchId) return;
    setIsPlaying(false);
    api.replayMeta(matchId).then((meta) => {
      setMapMeta(meta.map);
      setRounds(meta.rounds);
      setWinners(meta.winners);
      setEconomies(meta.economies ?? []);
      setBookmarks(meta.bookmarks);
      let idx = 0;
      if (initialTarget?.matchId === matchId && initialTarget.round) {
        const found = meta.rounds.indexOf(initialTarget.round);
        if (found >= 0) idx = found;
      }
      setRoundIdx(idx);
      api.strats(meta.map.mapName).then(setStrats).catch(() => {});
    }).catch(() => {});
  }, [matchId]);

  // Load radar PNG image
  useEffect(() => {
    if (!mapMeta) return;
    const lower = Boolean(mapMeta.lowerZThreshold && layers.lowerFloor);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = radarImageUrl(mapMeta.mapName, lower);
    img.onload = () => {
      radarImgRef.current = img;
      radarBoundsRef.current = computeRadarBounds(img);
      drawCanvas();
    };
  }, [mapMeta, layers.lowerFloor]);

  // Load round data
  const currentRound = rounds[roundIdx];
  useEffect(() => {
    if (!matchId || !currentRound) return;
    setIsPlaying(false);
    resetPlayed();
    setStrokes([]);
    setRedoStack([]);
    setSelectedEvent(null);
    onTargetChange?.({ matchId, round: currentRound });

    api.replayRound(matchId, currentRound).then((d) => {
      setRoundData(d.roundData);
      setEvents(d.events);
      setUtilities(d.utilities);
      setBlinds(d.blinds);
      setChats(d.chats);
      setVoices(d.voices);
      setRoundShots(d.shots ?? []);
      setRoundFlicks(d.flicks ?? []);
      setRoundPauses(d.pauses ?? []);
      setSkippedPauseToast(null);
      if (d.roundData) {
        const pending = pendingSeekTickRef.current;
        pendingSeekTickRef.current = null;
        if (pending !== null) {
          setTick(Math.max(d.roundData.startTick, Math.min(d.roundData.endTick, pending)));
        } else {
          const startT = layers.skipFreeze ? findFirstMovementTick(d.roundData) : d.roundData.startTick;
          setTick(startT);
        }
      }
    }).catch(() => {});
  }, [matchId, currentRound, resetPlayed]);

  // Stop active voice audio whenever playback is paused
  useEffect(() => {
    if (!isPlaying) stopAllAudio();
  }, [isPlaying, stopAllAudio]);

  // Playback animation loop
  const tickRef = useRef(tick);
  tickRef.current = tick;
  const speed = SPEEDS[speedIdx];

  useEffect(() => {
    if (!isPlaying || !roundData) return;
    let raf = 0;
    let last = performance.now();

    const step = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      let next = tickRef.current + 64 * speed * dt;

      // Auto-skip tactical/technical/admin pauses during playback when Skip Freeze is enabled
      if (layers.skipFreeze && roundPauses.length > 0) {
        for (const p of roundPauses) {
          if (next >= p.startTick && next < p.endTick) {
            next = p.endTick + 1;
            const pLabel =
              p.pauseType === 'TacticalCT'
                ? 'CT Tactical Timeout'
                : p.pauseType === 'TacticalT'
                  ? 'T Tactical Timeout'
                  : p.pauseType === 'Technical'
                    ? 'Technical Pause'
                    : 'Admin Pause';
            const durText =
              p.durationSec >= 60
                ? `${Math.floor(p.durationSec / 60)}m ${Math.round(p.durationSec % 60)}s`
                : `${Math.round(p.durationSec)}s`;
            setSkippedPauseToast(`Skipped ${pLabel} (${durText})`);
            setTimeout(() => setSkippedPauseToast(null), 2400);
            break;
          }
        }
      }

      if (voiceEnabled && speed <= 1.5) {
        for (const v of voices) {
          if (next >= v.startTick && next <= v.startTick + 20 && !playedVoiceRef.current.has(v.id)) {
            playedVoiceRef.current.add(v.id);
            playVoiceSegment(v);
          }
        }
      }

      if (next >= roundData.endTick) {
        if (layers.autoAdvance && roundIdx < rounds.length - 1) {
          setRoundIdx((i) => i + 1);
          setTimeout(() => setIsPlaying(true), 250);
        } else {
          setTick(roundData.endTick);
          setIsPlaying(false);
        }
        return;
      }

      setTick(next);
      raf = requestAnimationFrame(step);
    };

    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [isPlaying, roundData, speed, voiceEnabled, voices, playVoiceSegment, layers.autoAdvance, layers.skipFreeze, roundPauses, roundIdx, rounds.length]);

  const seekTo = useCallback((t: number) => {
    if (!roundData) return;
    resetPlayed();
    setTick(Math.max(roundData.startTick, Math.min(roundData.endTick, t)));
  }, [roundData, resetPlayed]);

  const jumpToKill = useCallback((forward: boolean) => {
    if (!roundData) return;
    const kills = events.filter((e) => e.eventType === 'Kill').sort((a, b) => a.tick - b.tick);
    if (kills.length === 0) return;
    const target = forward
      ? kills.find((k) => k.tick > tickRef.current + 32) ?? kills[0]
      : [...kills].reverse().find((k) => k.tick < tickRef.current - 64) ?? kills[kills.length - 1];
    setSelectedEvent(target);
    seekTo(Math.max(roundData.startTick, target.tick - 96));
  }, [events, roundData, seekTo]);

  const resetView = useCallback(() => {
    viewRef.current.zoom = 1;
    viewRef.current.panX = 0;
    viewRef.current.panY = 0;
    setZoom(1);
    setFollowedSteamId(null);
    setFollowedName('');
  }, []);

  const undoStroke = useCallback(() => {
    setStrokes((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setRedoStack((r) => [...r, last]);
      return prev.slice(0, -1);
    });
  }, []);

  const redoStroke = useCallback(() => {
    setRedoStack((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setStrokes((s) => [...s, last]);
      return prev.slice(0, -1);
    });
  }, []);

  const clearStrokes = useCallback(() => {
    setStrokes([]);
    setRedoStack([]);
    activeStrokeRef.current = null;
  }, []);

  const addQuickBookmark = useCallback(async (customNote?: string) => {
    if (!matchId || !currentRound) return;
    const sec = roundData ? Math.max(0, (tickRef.current - roundData.startTick) / 64).toFixed(2) : '0.00';
    const note = customNote?.trim() || `R${currentRound} @ ${sec}s`;
    await api.addBookmark(matchId, currentRound, Math.round(tickRef.current), note);
    const updated = await api.bookmarks(matchId);
    setBookmarks(updated);
    setBookmarkNote('');
    showToast(`★ Bookmarked: ${note}`);
  }, [matchId, currentRound, roundData, showToast]);

  // Global Keyboard Shortcuts (Space ALWAYS plays/pauses!)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.code === 'Space') {
        e.preventDefault();
        setIsPlaying((p) => !p);
        return;
      }

      const key = e.key.toLowerCase();
      if (e.key === 'ArrowLeft' || key === 'j') {
        e.preventDefault();
        seekTo(tickRef.current - (e.shiftKey ? 640 : 192));
      } else if (e.key === 'ArrowRight' || key === 'l') {
        e.preventDefault();
        seekTo(tickRef.current + (e.shiftKey ? 640 : 192));
      } else if (e.key === ',') {
        seekTo(tickRef.current - 16);
      } else if (e.key === '.') {
        seekTo(tickRef.current + 16);
      } else if (e.key === '[' || key === 'p' || e.key === 'PageUp') {
        setRoundIdx((i) => Math.max(0, i - 1));
      } else if (e.key === ']' || key === 'n' || e.key === 'PageDown') {
        setRoundIdx((i) => Math.min(rounds.length - 1, i + 1));
      } else if (key === 'k') {
        jumpToKill(!e.shiftKey);
      } else if (e.key === 'Home' && roundData) {
        seekTo(layers.skipFreeze ? findFirstMovementTick(roundData) : roundData.startTick);
      } else if (e.key === 'End' && roundData) {
        seekTo(roundData.endTick);
      } else if (e.key === '-' || e.key === '_') {
        setSpeedIdx((i) => Math.max(0, i - 1));
      } else if (e.key === '=' || e.key === '+') {
        setSpeedIdx((i) => Math.min(SPEEDS.length - 1, i + 1));
      } else if (key === 'v') setDrawTool('select');
      else if (e.key === '1') setDrawTool('brush');
      else if (e.key === '2') setDrawTool('arrow');
      else if (e.key === '3') setDrawTool('line');
      else if (e.key === '4') setDrawTool('circle');
      else if (e.key === '5') setDrawTool('eraser');
      else if (key === 'z') { e.preventDefault(); undoStroke(); }
      else if (key === 'y') { e.preventDefault(); redoStroke(); }
      else if (key === 'x' || e.key === 'Delete') { e.preventDefault(); clearStrokes(); }
      else if (key === 'r' || e.key === '0') resetView();
      else if (key === 'm') setVoiceEnabled((v) => !v);
      else if (key === 'h') setTheater((t) => !t);
      else if (key === 'b') addQuickBookmark();
      else if (e.key === '?' || e.key === '/') setShowHelp((h) => !h);
      else if (e.key === 'Escape') {
        setShowHelp(false);
        setFollowedSteamId(null);
        setFollowedName('');
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [rounds.length, roundData, layers.skipFreeze, seekTo, jumpToKill, undoStroke, redoStroke, clearStrokes, resetView, addQuickBookmark]);

  // Interpolate players at current tick
  const interpolatedPlayers = useMemo(
    () => getInterpolatedPlayers(roundData, tick),
    [roundData, tick]
  );

  // Auto-switch Upper/Lower floor on Nuke/Vertigo when following a player
  useEffect(() => {
    if (!followedSteamId || mapMeta?.lowerZThreshold == null) return;
    const target = interpolatedPlayers.find((p) => p.steamId === followedSteamId && p.isAlive);
    if (!target || target.posZ === undefined || target.posZ === 0) return;
    const isLower = target.posZ < mapMeta.lowerZThreshold;
    if (layers.lowerFloor !== isLower) {
      setLayers((prev) => ({ ...prev, lowerFloor: isLower }));
    }
  }, [followedSteamId, interpolatedPlayers, mapMeta?.lowerZThreshold, layers.lowerFloor]);

  // Canvas 60fps Renderer
  const drawCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container || !mapMeta) return;

    const dpr = window.devicePixelRatio || 1;
    const rect = container.getBoundingClientRect();
    const w = Math.max(300, Math.floor(rect.width));
    const h = Math.max(300, Math.floor(rect.height));

    if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#090e1a';
    ctx.fillRect(0, 0, w, h);

    const v = viewRef.current;
    const rb = radarBoundsRef.current;
    v.w = w;
    v.h = h;
    const baseScale = Math.min((w - 24) / Math.max(rb.width, 1), (h - 24) / Math.max(rb.height, 1));
    const scale = baseScale * v.zoom;

    if (followedSteamId && v.zoom > 1.02) {
      const fp = interpolatedPlayers.find((p) => p.steamId === followedSteamId && p.isAlive);
      if (fp) {
        const [fpx, fpy] = worldToRadar(mapMeta, fp.posX, fp.posY, 1024);
        v.panX = (rb.midX - fpx) * scale;
        v.panY = (rb.midY - fpy) * scale;
      }
    }

    const offX = w / 2 - rb.midX * scale + v.panX;
    const offY = h / 2 - rb.midY * scale + v.panY;
    v.scale = scale;
    v.offX = offX;
    v.offY = offY;

    const zoomComp = 1 / Math.pow(Math.max(1, v.zoom), 0.45);
    const ms = Math.max(0.65, Math.min(1.18, 4.4 / Math.max(mapMeta.scale, 1))) * zoomComp;

    ctx.save();
    ctx.translate(offX, offY);
    ctx.scale(scale, scale);

    // 1. Official CS2 Radar PNG
    if (radarImgRef.current) {
      ctx.drawImage(radarImgRef.current, 0, 0, 1024, 1024);
    }

    // 2. Smooth 5-Second Gradient Movement Trails (with teleport jump guard)
    if (layers.trails && roundData) {
      const trailFrames = roundData.frames.filter((f) => f.tick >= tick - 320 && f.tick <= tick);
      const n = trailFrames.length;
      for (let i = 1; i < n; i++) {
        const prev = trailFrames[i - 1];
        const curr = trailFrames[i];
        const t = i / Math.max(1, n - 1);
        const alpha = t * t * 0.58;
        const pMap = new Map(prev.players.map((p) => [p.steamId, p]));
        for (const p of curr.players) {
          const pp = pMap.get(p.steamId);
          if (!p.isAlive || !pp || !pp.isAlive) continue;
          if (Math.hypot(p.posX - pp.posX, p.posY - pp.posY) > 450) continue;
          const [x1, y1] = worldToRadar(mapMeta, pp.posX, pp.posY, 1024);
          const [x2, y2] = worldToRadar(mapMeta, p.posX, p.posY, 1024);
          ctx.strokeStyle = p.side === 3 ? `rgba(56,189,248,${alpha})` : `rgba(245,158,11,${alpha})`;
          ctx.lineWidth = (1.2 + t * 2.2) * ms;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.stroke();
        }
      }
    }

    // 3. Tactical Utility Layer + Animated Flight Arcs
    let bombActive = false;
    let bombRemSec = 0;
    if (layers.utility) {
      const unitToPx = 1 / Math.max(mapMeta.scale, 1);
      for (const u of utilities) {
        // Animated pre-detonation flight projectile (0.7s before StartTick)
        if (tick >= u.startTick - 45 && tick < u.startTick && (u.throwX !== u.landX || u.throwY !== u.landY)) {
          const prog = (tick - (u.startTick - 45)) / 45;
          const [tx, ty] = worldToRadar(mapMeta, u.throwX, u.throwY, 1024);
          const [lx, ly] = worldToRadar(mapMeta, u.landX, u.landY, 1024);
          const cx = tx + (lx - tx) * prog;
          const cy = ty + (ly - ty) * prog;
          ctx.strokeStyle = 'rgba(226,232,240,0.45)';
          ctx.lineWidth = 2 * ms;
          ctx.setLineDash([6, 5]);
          ctx.beginPath();
          ctx.moveTo(tx, ty);
          ctx.lineTo(cx, cy);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.fillStyle = u.utilityType === 'Molotov' ? '#fb923c' : u.utilityType === 'Flashbang' ? '#ffffff' : '#cbd5e1';
          ctx.beginPath();
          ctx.arc(cx, cy, 4.5 * ms, 0, Math.PI * 2);
          ctx.fill();
          continue;
        }

        if (tick < u.startTick || tick > u.endTick) continue;
        const [lx, ly] = worldToRadar(mapMeta, u.landX, u.landY, 1024);
        const elapsed = tick - u.startTick;
        const dur = Math.max(1, u.endTick - u.startTick);
        const prog = Math.min(1, Math.max(0, elapsed / dur));

        if (u.utilityType === 'Smoke') {
          const r = Math.min(44, Math.max(24, 144 * unitToPx)) * Math.min(1, Math.max(0.35, elapsed / 24));
          const fade = prog > 0.88 ? (1 - prog) / 0.12 : 1;
          const grad = ctx.createRadialGradient(lx, ly, 0, lx, ly, r);
          grad.addColorStop(0, `rgba(203,213,225,${0.72 * fade})`);
          grad.addColorStop(0.65, `rgba(148,163,184,${0.55 * fade})`);
          grad.addColorStop(1, `rgba(100,116,139,${0.08 * fade})`);
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(lx, ly, r, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = `rgba(226,232,240,${0.75 * fade})`;
          ctx.lineWidth = 2.5 * ms;
          ctx.beginPath();
          ctx.arc(lx, ly, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (1 - prog));
          ctx.stroke();
        } else if (u.utilityType === 'Molotov') {
          const r = Math.min(36, Math.max(20, 120 * unitToPx)) * (0.92 + 0.08 * Math.sin(tick * 0.45));
          const fade = prog > 0.85 ? (1 - prog) / 0.15 : 1;
          const grad = ctx.createRadialGradient(lx, ly, 0, lx, ly, r);
          grad.addColorStop(0, `rgba(254,240,138,${0.75 * fade})`);
          grad.addColorStop(0.55, `rgba(249,115,22,${0.65 * fade})`);
          grad.addColorStop(1, `rgba(220,38,38,${0.15 * fade})`);
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(lx, ly, r, 0, Math.PI * 2);
          ctx.fill();
        } else if (u.utilityType === 'Flashbang') {
          const r = (14 + prog * 34) * ms;
          const a = 1 - prog;
          ctx.strokeStyle = `rgba(255,255,255,${a})`;
          ctx.lineWidth = 3 * ms;
          ctx.beginPath();
          ctx.arc(lx, ly, r, 0, Math.PI * 2);
          ctx.stroke();
        } else if (u.utilityType === 'HeGrenade') {
          const r = (12 + prog * 44) * ms;
          const a = 1 - prog;
          ctx.fillStyle = `rgba(239,68,68,${0.35 * a})`;
          ctx.strokeStyle = `rgba(249,115,22,${a})`;
          ctx.lineWidth = 3.5 * ms;
          ctx.beginPath();
          ctx.arc(lx, ly, r, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        } else if (u.utilityType === 'Bomb') {
          bombActive = true;
          bombRemSec = Math.max(0, (u.endTick - tick) / 64);
          const pulse = (14 + 10 * (0.5 + 0.5 * Math.sin(tick * 0.25))) * ms;
          ctx.fillStyle = 'rgba(239,68,68,0.35)';
          ctx.beginPath();
          ctx.arc(lx, ly, pulse, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#ef4444';
          ctx.beginPath();
          ctx.arc(lx, ly, 11 * ms, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#fff';
          ctx.font = `bold ${11 * ms}px sans-serif`;
          ctx.textAlign = 'center';
          ctx.fillText('C4', lx, ly + 4 * ms);
        }
      }
    }

    // 4. Active / Selected Event Vectors
    const activeEvs = events.filter(
      (ev) => (ev.eventType === 'Kill' || ev.eventType === 'Engagement') && Math.abs(ev.tick - tick) <= 44
    );
    if (selectedEvent && !activeEvs.includes(selectedEvent)) activeEvs.push(selectedEvent);
    for (const ev of activeEvs) {
      if ((ev.posX === 0 && ev.posY === 0) || (ev.targetX === 0 && ev.targetY === 0)) continue;
      const [ax, ay] = worldToRadar(mapMeta, ev.posX, ev.posY, 1024);
      const [tx, ty] = worldToRadar(mapMeta, ev.targetX, ev.targetY, 1024);
      const isSel = ev === selectedEvent;
      ctx.strokeStyle = ev.eventType === 'Kill' ? (isSel ? '#ef4444' : 'rgba(239,68,68,0.65)') : 'rgba(250,204,21,0.7)';
      ctx.lineWidth = (isSel ? 4 : 2.2) * ms;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(tx, ty);
      ctx.stroke();
    }

    // 5. Players + Crisp Aim Pointers + Cones + Blind Effect + Speaking Rings + Numbered Tokens
    let ctAlive = 0;
    let tAlive = 0;
    const ctIds = interpolatedPlayers.filter((x) => x.side === 3).map((x) => x.steamId);
    const tIds = interpolatedPlayers.filter((x) => x.side === 2).map((x) => x.steamId);

    for (const p of interpolatedPlayers) {
      const [px, py] = worldToRadar(mapMeta, p.posX, p.posY, 1024);
      const teamCol = p.side === 3 ? '#38bdf8' : '#f59e0b';
      const dotR = 11 * ms;
      const slotIdx = p.side === 3 ? ctIds.indexOf(p.steamId) + 1 : (tIds.indexOf(p.steamId) + 6) % 10;

      if (!p.isAlive) {
        const xr = 5.5 * ms;
        ctx.strokeStyle = p.side === 3 ? 'rgba(56,189,248,0.42)' : 'rgba(245,158,11,0.42)';
        ctx.lineWidth = 2.4 * ms;
        ctx.beginPath();
        ctx.moveTo(px - xr, py - xr);
        ctx.lineTo(px + xr, py + xr);
        ctx.moveTo(px + xr, py - xr);
        ctx.lineTo(px - xr, py + xr);
        ctx.stroke();
        continue;
      }

      if (p.side === 3) ctAlive++; else tAlive++;
      const hasMultiFloor = mapMeta.lowerZThreshold != null && p.posZ !== undefined && p.posZ !== 0;
      const isOffFloor = hasMultiFloor && ((p.posZ! < mapMeta.lowerZThreshold!) !== layers.lowerFloor);
      ctx.save();
      if (isOffFloor) ctx.globalAlpha = 0.34;
      const rad = (-p.yaw * Math.PI) / 180;
      const activeBlind = blinds.find((b) => b.victimSteamId === p.steamId && tick >= b.startTick && tick <= b.endTick);
      const isSpeaking = voices.some(
        (vs) =>
          vs.speakerSteamId === p.steamId &&
          tick >= vs.startTick &&
          tick <= vs.endTick &&
          (voiceSideFilter === 'all' || (voiceSideFilter === 'ct' && vs.side === 3) || (voiceSideFilter === 't' && vs.side === 2)) &&
          !mutedSpeakers.has(vs.speakerSteamId)
      );

      // Animated speaking ring
      if (isSpeaking) {
        const wave = 0.5 + 0.5 * Math.sin(tick * 0.35);
        ctx.strokeStyle = `rgba(34,197,94,${0.85 - wave * 0.45})`;
        ctx.lineWidth = 2.5 * ms;
        ctx.beginPath();
        ctx.arc(px, py, (15 + wave * 7) * ms, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Soft vision cone
      if (layers.cones) {
        const len = 32 * ms;
        const coneGrad = ctx.createRadialGradient(px, py, dotR * 0.6, px, py, len);
        if (activeBlind) {
          coneGrad.addColorStop(0, 'rgba(255,255,255,0.45)');
          coneGrad.addColorStop(1, 'rgba(255,255,255,0)');
        } else if (p.side === 3) {
          coneGrad.addColorStop(0, 'rgba(56,189,248,0.34)');
          coneGrad.addColorStop(1, 'rgba(56,189,248,0)');
        } else {
          coneGrad.addColorStop(0, 'rgba(245,158,11,0.34)');
          coneGrad.addColorStop(1, 'rgba(245,158,11,0)');
        }
        ctx.fillStyle = coneGrad;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px + Math.cos(rad - 0.38) * len, py + Math.sin(rad - 0.38) * len);
        ctx.lineTo(px + Math.cos(rad + 0.38) * len, py + Math.sin(rad + 0.38) * len);
        ctx.closePath();
        ctx.fill();
      }

      // Crisp short shot tracer (only on brief shot onset)
      if (p.isFiring) {
        ctx.strokeStyle = 'rgba(254,240,138,0.88)';
        ctx.lineWidth = 2 * ms;
        ctx.beginPath();
        ctx.moveTo(px + Math.cos(rad) * (dotR + 3 * ms), py + Math.sin(rad) * (dotR + 3 * ms));
        ctx.lineTo(px + Math.cos(rad) * 38 * ms, py + Math.sin(rad) * 38 * ms);
        ctx.stroke();
      }

      // Blinded glow aura
      if (activeBlind) {
        const remRatio = Math.max(0, Math.min(1, (activeBlind.endTick - tick) / Math.max(1, activeBlind.endTick - activeBlind.startTick)));
        const grad = ctx.createRadialGradient(px, py, 0, px, py, 24 * ms);
        grad.addColorStop(0, `rgba(255,255,255,${0.85 * remRatio + 0.15})`);
        grad.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(px, py, 24 * ms, 0, Math.PI * 2);
        ctx.fill();
      }

      // Crisp CS2 directional aim pointer (white triangle nose on outer rim of dot)
      const tipDist = dotR + 6.5 * ms;
      const baseDist = dotR - 0.5 * ms;
      ctx.fillStyle = followedSteamId === p.steamId ? '#facc15' : '#ffffff';
      ctx.beginPath();
      ctx.moveTo(px + Math.cos(rad) * tipDist, py + Math.sin(rad) * tipDist);
      ctx.lineTo(px + Math.cos(rad - 0.44) * baseDist, py + Math.sin(rad - 0.44) * baseDist);
      ctx.lineTo(px + Math.cos(rad + 0.44) * baseDist, py + Math.sin(rad + 0.44) * baseDist);
      ctx.closePath();
      ctx.fill();

      // Player token circle + slot number
      ctx.fillStyle = activeBlind ? '#ffffff' : teamCol;
      ctx.beginPath();
      ctx.arc(px, py, dotR, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = followedSteamId === p.steamId ? '#facc15' : '#0f172a';
      ctx.lineWidth = (followedSteamId === p.steamId ? 3.2 : 2) * ms;
      ctx.stroke();

      // C4 Carrier Ring
      if (p.utilityMask & 64) {
        ctx.strokeStyle = '#ef4444';
        ctx.lineWidth = 2 * ms;
        ctx.beginPath();
        ctx.arc(px, py, dotR + 2.5 * ms, 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.fillStyle = '#090e1a';
      ctx.font = `900 ${10.5 * ms}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(slotIdx), px, py + 0.5 * ms);
      ctx.textBaseline = 'alphabetic';

      // Compact Name + HP bar
      if (layers.names) {
        const hpRatio = Math.max(0, Math.min(1, p.health / 100));
        const hw = 13 * ms;
        ctx.fillStyle = 'rgba(15,23,42,0.88)';
        ctx.fillRect(px - hw, py + 13 * ms, hw * 2, 3.5 * ms);
        ctx.fillStyle = hpRatio > 0.55 ? '#22c55e' : hpRatio > 0.25 ? '#facc15' : '#ef4444';
        ctx.fillRect(px - hw, py + 13 * ms, hw * 2 * hpRatio, 3.5 * ms);

        const shortName = p.name.length > 11 ? p.name.slice(0, 11) : p.name;
        const label = isSpeaking ? `🔊 ${shortName}` : shortName;
        ctx.font = `bold ${11.5 * ms}px sans-serif`;
        const tw = ctx.measureText(label).width;
        ctx.fillStyle = 'rgba(15,23,42,0.82)';
        roundRect(ctx, px - tw / 2 - 4 * ms, py + 18 * ms, tw + 8 * ms, 14 * ms, 3 * ms);
        ctx.fill();
        ctx.fillStyle = '#f8fafc';
        ctx.textAlign = 'center';
        ctx.fillText(label, px, py + 28.5 * ms);
      }
      ctx.restore();
    }

    // 6. Telestrator Strokes + Distance/Rotate Ruler
    const allStrokes = activeStrokeRef.current ? [...strokes, activeStrokeRef.current] : strokes;
    for (const s of allStrokes) {
      if (s.points.length < 2) continue;
      ctx.strokeStyle = s.color;
      ctx.lineWidth = s.width;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.setLineDash(s.dashed ? [12, 8] : []);

      const p0 = s.points[0];
      const p1 = s.points[s.points.length - 1];
      if (s.tool === 'brush') {
        ctx.beginPath();
        ctx.moveTo(p0[0], p0[1]);
        for (let i = 1; i < s.points.length; i++) ctx.lineTo(s.points[i][0], s.points[i][1]);
        ctx.stroke();
      } else if (s.tool === 'line') {
        ctx.beginPath();
        ctx.moveTo(p0[0], p0[1]);
        ctx.lineTo(p1[0], p1[1]);
        ctx.stroke();
      } else if (s.tool === 'arrow') {
        ctx.beginPath();
        ctx.moveTo(p0[0], p0[1]);
        ctx.lineTo(p1[0], p1[1]);
        ctx.stroke();
        ctx.setLineDash([]);
        const ang = Math.atan2(p1[1] - p0[1], p1[0] - p0[0]);
        const head = Math.max(14, s.width * 4);
        ctx.beginPath();
        ctx.moveTo(p1[0], p1[1]);
        ctx.lineTo(p1[0] - Math.cos(ang - 0.5) * head, p1[1] - Math.sin(ang - 0.5) * head);
        ctx.moveTo(p1[0], p1[1]);
        ctx.lineTo(p1[0] - Math.cos(ang + 0.5) * head, p1[1] - Math.sin(ang + 0.5) * head);
        ctx.stroke();
      } else if (s.tool === 'circle') {
        const r = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
        ctx.fillStyle = `${s.color}28`;
        ctx.beginPath();
        ctx.arc(p0[0], p0[1], r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.setLineDash([]);

      // Distance & knife rotate-time ruler while actively dragging arrow/line
      if (s === activeStrokeRef.current && (s.tool === 'arrow' || s.tool === 'line')) {
        const distPx = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
        if (distPx > 14) {
          const units = Math.round(distPx * mapMeta.scale);
          const knifeSec = (units / 250).toFixed(2);
          const lbl = `${units}u • ${knifeSec}s knife`;
          const mx = (p0[0] + p1[0]) / 2;
          const my = (p0[1] + p1[1]) / 2 - 12 * ms;
          ctx.font = `bold ${12.5 * ms}px monospace`;
          const lw = ctx.measureText(lbl).width;
          ctx.fillStyle = 'rgba(15,23,42,0.9)';
          ctx.fillRect(mx - lw / 2 - 6 * ms, my - 13 * ms, lw + 12 * ms, 18 * ms);
          ctx.fillStyle = '#38bdf8';
          ctx.textAlign = 'center';
          ctx.fillText(lbl, mx, my);
        }
      }
    }

    ctx.restore();

    // 7. Broadcast HUD (Top-center scoreboard, Top-right Killfeed, Bottom-center Chat, Clickable 5v5 Rosters)
    if (roundData) {
      const sec = Math.max(0, (tick - roundData.startTick) / 64);
      const clockStr = `${Math.floor(sec / 60)}:${(sec % 60).toFixed(2).padStart(5, '0')}`;
      const pillW = bombActive ? 380 : 285;
      const left = (w - pillW) / 2;
      ctx.fillStyle = 'rgba(15,23,42,0.88)';
      ctx.strokeStyle = 'rgba(51,65,85,0.85)';
      ctx.lineWidth = 1.5;
      roundRect(ctx, left, 10, pillW, 34, 8);
      ctx.fill();
      ctx.stroke();

      ctx.font = 'bold 13px sans-serif';
      ctx.textAlign = 'left';
      ctx.fillStyle = '#38bdf8';
      ctx.fillText(`CT ${ctAlive}`, left + 14, 31);
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.fillText(`R${roundData.round} • ${clockStr}`, bombActive ? left + 140 : left + pillW / 2, 31);
      if (bombActive) {
        ctx.fillStyle = '#f87171';
        ctx.fillText(`C4 ${bombRemSec.toFixed(2)}s`, left + 250, 31);
      }
      ctx.textAlign = 'right';
      ctx.fillStyle = '#f59e0b';
      ctx.fillText(`${tAlive} T`, left + pillW - 14, 31);

      // Top-center Live 40s C4 Bomb Plant Countdown / Defused HUD
      const plantEv = events.find((ev) => ev.eventType === 'BombPlant' && ev.tick <= tick);
      const defuseEv = events.find((ev) => ev.eventType === 'BombDefuse' && ev.tick <= tick);
      if (plantEv) {
        const bw = 204;
        const bh = 28;
        const bx = (w - bw) / 2;
        const by = 12;
        if (defuseEv) {
          ctx.fillStyle = 'rgba(6, 78, 59, 0.92)';
          ctx.strokeStyle = 'rgba(52, 211, 153, 0.85)';
          ctx.lineWidth = 1.5;
          roundRect(ctx, bx, by, bw, bh, 7);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#6ee7b7';
          ctx.font = 'bold 12px monospace';
          ctx.textAlign = 'center';
          ctx.fillText('C4 DEFUSED', w / 2, by + 18);
        } else {
          const elapsedSec = (tick - plantEv.tick) / 64;
          const remSec = Math.max(0, 40 - elapsedSec);
          const ratio = Math.max(0, Math.min(1, remSec / 40));
          const urgent = remSec <= 10;
          const pulse = urgent ? 0.65 + 0.35 * Math.sin(tick * 0.45) : 0.92;
          ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
          ctx.strokeStyle = urgent ? `rgba(239, 68, 68, ${pulse})` : 'rgba(245, 158, 11, 0.8)';
          ctx.lineWidth = 1.5;
          roundRect(ctx, bx, by, bw, bh, 7);
          ctx.fill();
          ctx.stroke();

          // Progress fill bar
          ctx.fillStyle = urgent ? 'rgba(239, 68, 68, 0.35)' : 'rgba(245, 158, 11, 0.28)';
          roundRect(ctx, bx + 2, by + 2, Math.max(4, (bw - 4) * ratio), bh - 4, 5);
          ctx.fill();

          ctx.fillStyle = urgent ? '#fca5a5' : '#fde68a';
          ctx.font = 'bold 12px monospace';
          ctx.textAlign = 'center';
          ctx.fillText(remSec <= 0 ? 'C4 DETONATED' : `C4 PLANTED • ${remSec.toFixed(1)}s`, w / 2, by + 18);
        }
      }

      // Top-right Live CS2-Style Color-Coded Killfeed (up to 5 recent kills)
      const sideBySteam = new Map(interpolatedPlayers.map((p) => [p.steamId, p.side]));
      const recentKills = events
        .filter((ev) => ev.eventType === 'Kill' && ev.tick <= tick && tick - ev.tick <= 384)
        .sort((a, b) => b.tick - a.tick)
        .slice(0, 5);
      let ky = 12;
      ctx.font = 'bold 11.5px sans-serif';
      for (const k of recentKills) {
        const actorSide = sideBySteam.get(k.actorSteamId) ?? 0;
        const targetSide = sideBySteam.get(k.targetSteamId) ?? 0;
        const badge = `${k.isOpeningDuel ? 'ENTRY ' : ''}[${shortWeaponTag(k.weapon)}${k.wasHeadshot ? ' HS' : ''}]`;
        const wActor = ctx.measureText(k.actorName).width;
        const wMid = ctx.measureText(` ${badge} `).width;
        const wTarget = ctx.measureText(k.targetName).width;
        const totalW = wActor + wMid + wTarget;
        const boxX = w - totalW - 26;

        ctx.fillStyle = 'rgba(15,23,42,0.9)';
        ctx.strokeStyle = k.isOpeningDuel ? 'rgba(168,85,247,0.75)' : 'rgba(239,68,68,0.55)';
        ctx.lineWidth = 1;
        roundRect(ctx, boxX, ky, totalW + 16, 22, 5);
        ctx.fill();
        ctx.stroke();

        ctx.textAlign = 'left';
        let tx = boxX + 8;
        ctx.fillStyle = actorSide === 3 ? '#7dd3fc' : actorSide === 2 ? '#fcd34d' : '#f8fafc';
        ctx.fillText(k.actorName, tx, ky + 15);
        tx += wActor;

        ctx.fillStyle = k.wasHeadshot ? '#f87171' : '#94a3b8';
        ctx.fillText(` ${badge} `, tx, ky + 15);
        tx += wMid;

        ctx.fillStyle = targetSide === 3 ? '#7dd3fc' : targetSide === 2 ? '#fcd34d' : '#e2e8f0';
        ctx.fillText(k.targetName, tx, ky + 15);
        ky += 26;
      }

      // Bottom-center Fading Live Chat
      const recentChats = chats
        .filter((c) => c.tick <= tick && tick - c.tick <= 384)
        .slice(-3);
      let cy = h - 16 - recentChats.length * 23;
      ctx.font = 'bold 11.5px sans-serif';
      for (const c of recentChats) {
        const line = `${c.isTeamChat ? '[TEAM] ' : ''}${c.senderName}: ${c.message}`;
        const lw = ctx.measureText(line).width;
        ctx.fillStyle = 'rgba(15,23,42,0.85)';
        roundRect(ctx, (w - lw) / 2 - 8, cy, lw + 16, 20, 5);
        ctx.fill();
        ctx.fillStyle = '#f8fafc';
        ctx.textAlign = 'center';
        ctx.fillText(line, w / 2, cy + 14);
        cy += 23;
      }
    }
  }, [mapMeta, interpolatedPlayers, layers, roundData, tick, utilities, events, selectedEvent, blinds, voices, voiceSideFilter, mutedSpeakers, strokes, followedSteamId, chats]);

  useEffect(() => {
    drawCanvas();
  }, [drawCanvas, zoom, theater]);

  // Pointer helpers
  const screenToRadar = (clientX: number, clientY: number): [number, number] => {
    const rect = canvasRef.current!.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const v = viewRef.current;
    return [(x - v.offX) / Math.max(v.scale, 0.001), (y - v.offY) / Math.max(v.scale, 0.001)];
  };

  const toggleFollowPlayer = useCallback((steamId: string, name: string) => {
    if (followedSteamId === steamId) {
      setFollowedSteamId(null);
      setFollowedName('');
    } else {
      setFollowedSteamId(steamId);
      setFollowedName(name);
      if (viewRef.current.zoom < 1.35) {
        viewRef.current.zoom = 1.65;
        setZoom(1.65);
      }
    }
  }, [followedSteamId]);

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    // Right or Middle click: ALWAYS Pan (Double-Right-Click resets zoom/pan)
    if (e.button === 2 || e.button === 1) {
      e.preventDefault();
      if (e.button === 2) {
        const now = Date.now();
        if (now - panStateRef.current.lastRightClickMs < 320) {
          panStateRef.current.lastRightClickMs = 0;
          resetView();
          return;
        }
        panStateRef.current.lastRightClickMs = now;
      }
      panStateRef.current.active = true;
      panStateRef.current.moved = false;
      panStateRef.current.startX = e.clientX;
      panStateRef.current.startY = e.clientY;
      panStateRef.current.lastX = e.clientX;
      panStateRef.current.lastY = e.clientY;
      setFollowedSteamId(null);
      setFollowedName('');
      canvasRef.current!.setPointerCapture(e.pointerId);
      return;
    }

    if (e.button !== 0) return;
    const rPt = screenToRadar(e.clientX, e.clientY);

    // Select / Pan tool (or Ctrl+Click): click player dot to follow, or drag to pan!
    if (drawTool === 'select' || e.ctrlKey) {
      panStateRef.current.active = true;
      panStateRef.current.moved = false;
      panStateRef.current.startX = e.clientX;
      panStateRef.current.startY = e.clientY;
      panStateRef.current.lastX = e.clientX;
      panStateRef.current.lastY = e.clientY;
      canvasRef.current!.setPointerCapture(e.pointerId);
      return;
    }

    // Telestrator drawing / erasing
    if (drawTool === 'eraser') {
      setStrokes((prev) => {
        const idx = [...prev].reverse().findIndex((st) =>
          st.points.some((pt) => (pt[0] - rPt[0]) ** 2 + (pt[1] - rPt[1]) ** 2 <= 22 * 22)
        );
        if (idx < 0) return prev;
        const realIdx = prev.length - 1 - idx;
        return prev.filter((_, i) => i !== realIdx);
      });
      return;
    }

    setRedoStack([]);
    activeStrokeRef.current = {
      tool: drawTool,
      color: brushColor,
      width: brushWidth,
      dashed: brushDashed,
      points: [rPt, rPt]
    };
    canvasRef.current!.setPointerCapture(e.pointerId);
    drawCanvas();
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (panStateRef.current.active) {
      const dx = e.clientX - panStateRef.current.lastX;
      const dy = e.clientY - panStateRef.current.lastY;
      if (Math.hypot(e.clientX - panStateRef.current.startX, e.clientY - panStateRef.current.startY) > 5) {
        panStateRef.current.moved = true;
        setFollowedSteamId(null);
        setFollowedName('');
      }
      if (panStateRef.current.moved) {
        viewRef.current.panX += dx;
        viewRef.current.panY += dy;
        drawCanvas();
      }
      panStateRef.current.lastX = e.clientX;
      panStateRef.current.lastY = e.clientY;
      return;
    }

    if (activeStrokeRef.current) {
      const rPt = screenToRadar(e.clientX, e.clientY);
      const st = activeStrokeRef.current;
      if (st.tool === 'brush') {
        const last = st.points[st.points.length - 1];
        if ((rPt[0] - last[0]) ** 2 + (rPt[1] - last[1]) ** 2 >= 9) st.points.push(rPt);
      } else {
        st.points[st.points.length - 1] = rPt;
      }
      drawCanvas();
    }
  };

  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (panStateRef.current.active) {
      const wasTap = !panStateRef.current.moved && e.button === 0;
      panStateRef.current.active = false;
      canvasRef.current?.releasePointerCapture(e.pointerId);
      if (wasTap && mapMeta) {
        const rPt = screenToRadar(e.clientX, e.clientY);
        let best: ReplayPlayerState | null = null;
        let bestD2 = 28 * 28;
        for (const p of interpolatedPlayers) {
          if (!p.isAlive) continue;
          const [px, py] = worldToRadar(mapMeta, p.posX, p.posY, 1024);
          const d2 = (px - rPt[0]) ** 2 + (py - rPt[1]) ** 2;
          if (d2 < bestD2) { bestD2 = d2; best = p; }
        }
        if (best) toggleFollowPlayer(best.steamId, best.name);
      }
    }
    if (activeStrokeRef.current) {
      const finished = activeStrokeRef.current;
      activeStrokeRef.current = null;
      setStrokes((prev) => [...prev, finished]);
      canvasRef.current?.releasePointerCapture(e.pointerId);
    }
  };

  const onWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const rect = canvasRef.current!.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const before = screenToRadar(e.clientX, e.clientY);
    const v = viewRef.current;
    const nextZoom = Math.max(1, Math.min(4, v.zoom * (e.deltaY < 0 ? 1.18 : 0.85)));

    if (nextZoom <= 1.02) {
      v.zoom = 1;
      v.panX = 0;
      v.panY = 0;
    } else {
      const rb = radarBoundsRef.current;
      const baseScale = Math.min((v.w - 24) / Math.max(rb.width, 1), (v.h - 24) / Math.max(rb.height, 1));
      const newScale = baseScale * nextZoom;
      v.panX = mx - (v.w / 2 - rb.midX * newScale + before[0] * newScale);
      v.panY = my - (v.h / 2 - rb.midY * newScale + before[1] * newScale);
      v.zoom = nextZoom;
    }
    setZoom(v.zoom);
    drawCanvas();
  };

  const saveSnapshot = () => {
    const c = canvasRef.current;
    if (!c) return;
    const a = document.createElement('a');
    a.href = c.toDataURL('image/png');
    a.download = `${mapMeta?.mapName ?? 'replay'}_R${currentRound ?? 1}.png`;
    a.click();
    showToast('📷 Snapshot PNG downloaded');
  };

  const toggleClipRecording = () => {
    if (isRecording && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
      return;
    }
    const c = canvasRef.current;
    if (!c || typeof c.captureStream !== 'function' || typeof MediaRecorder === 'undefined') {
      showToast('Video recording is not supported in this browser.');
      return;
    }
    try {
      const stream = c.captureStream(30);
      const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
        ? 'video/webm;codecs=vp9'
        : MediaRecorder.isTypeSupported('video/webm')
          ? 'video/webm'
          : '';
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      recordedChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) recordedChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(recordedChunksRef.current, { type: mimeType || 'video/webm' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${mapMeta?.mapName ?? 'replay'}_R${currentRound ?? 1}_clip.webm`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
        showToast('🎬 2D Replay clip (.webm) downloaded!');
      };
      recorder.start(250);
      mediaRecorderRef.current = recorder;
      setIsRecording(true);
      if (!isPlaying) setIsPlaying(true);
      showToast('● Recording 2D Replay clip... click Stop to save');
    } catch (e: any) {
      showToast(`Recording failed: ${e?.message || e}`);
    }
  };

  useEffect(() => {
    return () => {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
    };
  }, []);

  const handleSaveStrat = async () => {
    if (!mapMeta || !stratName.trim() || strokes.length === 0) return;
    await api.saveStrat(mapMeta.mapName, stratName.trim(), 'Both', JSON.stringify(strokes));
    const list = await api.strats(mapMeta.mapName);
    setStrats(list);
    setStratName('');
    showToast(`Saved strat "${stratName.trim()}"`);
  };

  const toggleMuteSpeaker = (sid: string) => {
    setMutedSpeakers((prev) => {
      const next = new Set(prev);
      if (next.has(sid)) next.delete(sid); else next.add(sid);
      return next;
    });
  };

  // Full list of CT & T speakers for per-player mute / solo controls (even before they speak in this round)
  const voiceRosterPlayers = useMemo(() => {
    const byId = new Map<string, { steamId: string; name: string; side: number; clipCount: number }>();
    for (const p of interpolatedPlayers) {
      byId.set(p.steamId, { steamId: p.steamId, name: p.name, side: p.side, clipCount: 0 });
    }
    for (const v of voices) {
      const existing = byId.get(v.speakerSteamId);
      if (existing) {
        existing.clipCount += 1;
      } else {
        byId.set(v.speakerSteamId, {
          steamId: v.speakerSteamId,
          name: v.speakerName,
          side: v.side,
          clipCount: 1
        });
      }
    }
    const all = Array.from(byId.values());
    return {
      all,
      ct: all.filter((p) => p.side === 3),
      t: all.filter((p) => p.side === 2)
    };
  }, [interpolatedPlayers, voices]);

  const soloSpeaker = (sid: string, side: number) => {
    const otherIds = voiceRosterPlayers.all.map((p) => p.steamId).filter((id) => id !== sid);
    const alreadySoloed =
      !mutedSpeakers.has(sid) &&
      otherIds.length > 0 &&
      otherIds.every((id) => mutedSpeakers.has(id));
    if (alreadySoloed) {
      setMutedSpeakers(new Set());
    } else {
      setMutedSpeakers(new Set(otherIds));
      // Ensure side filter doesn't hide the soloed speaker
      if ((voiceSideFilter === 'ct' && side !== 3) || (voiceSideFilter === 't' && side !== 2)) {
        setVoiceSideFilter('all');
      }
      if (!voiceEnabled) setVoiceEnabled(true);
    }
  };

  const unmuteAllSpeakers = () => setMutedSpeakers(new Set());
  const muteAllSpeakers = () => setMutedSpeakers(new Set(voiceRosterPlayers.all.map((p) => p.steamId)));

  const filteredEvents = useMemo(() => {
    if (eventFilter === 'kills') return events.filter((e) => e.eventType === 'Kill');
    if (eventFilter === 'duels') return events.filter((e) => e.eventType === 'Engagement');
    if (eventFilter === 'utility') return events.filter((e) => e.eventType === 'Utility');
    return events;
  }, [events, eventFilter]);

  const displayedEvents = useMemo(() => {
    if (!liveSyncEvents) return filteredEvents;
    return filteredEvents.filter((e) => e.tick <= tick).reverse();
  }, [filteredEvents, liveSyncEvents, tick]);

  const latestPassedEventId = useMemo(() => {
    let bestId: number | null = null;
    let bestTick = -Infinity;
    for (const e of filteredEvents) {
      if (e.tick <= tick && e.tick >= bestTick) {
        bestTick = e.tick;
        bestId = e.id;
      }
    }
    return bestId;
  }, [filteredEvents, tick]);

  const displayedChats = useMemo(() => {
    if (!liveSyncEvents) return chats;
    return chats.filter((c) => c.tick <= tick).reverse();
  }, [chats, liveSyncEvents, tick]);

  const filteredVoices = useMemo(() => {
    return voices.filter((v) =>
      voiceSideFilter === 'all' || (voiceSideFilter === 'ct' && v.side === 3) || (voiceSideFilter === 't' && v.side === 2)
    );
  }, [voices, voiceSideFilter]);

  const roundBookmarks = useMemo(
    () => bookmarks.filter((b) => b.round === currentRound),
    [bookmarks, currentRound]
  );

  // Running score entering current round + current round buy tier
  const roundContext = useMemo(() => {
    let ct = 0;
    let t = 0;
    for (const r of rounds) {
      if (currentRound && r >= currentRound) break;
      const w = winners[String(r)] ?? 0;
      if (w === 3) ct++;
      else if (w === 2) t++;
    }
    const econ = economies.find((e) => e.round === currentRound) ?? null;
    return { ct, t, econ };
  }, [rounds, currentRound, winners, economies]);

  const elapsedSec = roundData ? Math.max(0, (tick - roundData.startTick) / 64) : 0;
  const totalSec = roundData ? Math.max(0, (roundData.endTick - roundData.startTick) / 64) : 0;

  if (matches.length === 0) {
    return (
      <div className="flex h-full items-center justify-center bg-slate-950 p-6">
        <div className="max-w-md rounded-2xl border border-slate-800 bg-slate-900/70 p-6 text-center">
          <div className="text-sm font-bold text-white">No Matches Ready for 2D Replay</div>
          <p className="mt-1.5 text-xs text-slate-400">
            Import a CS2 <code className="rounded bg-slate-800 px-1 py-0.5 text-sky-300">.dem</code> file or click{' '}
            <b className="text-slate-200">Load Sample Data</b> in the sidebar to launch the 2D Replay Studio.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col gap-2 overflow-y-auto bg-slate-950 p-2 sm:p-3 xl:overflow-hidden">
      {/* ==================== TOP BAR: MATCH + CLICKABLE CT/T ROUND STRIP ==================== */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-800 bg-slate-900/70 px-2.5 py-2 sm:flex-nowrap sm:gap-3">
        <select
          value={matchId}
          onChange={(e) => setMatchId(Number(e.target.value))}
          className="w-full shrink-0 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 sm:w-56"
        >
          {matches.map((m) => (
            <option key={m.id} value={m.id}>{m.dropdownLabel}</option>
          ))}
        </select>

        {/* Live Round Score & Buy-Tier Context Pill */}
        {currentRound !== undefined && (
          <div className="flex shrink-0 items-center gap-2 rounded-lg border border-slate-800 bg-slate-950/90 px-2.5 py-1 text-[11px]">
            <span className="font-mono font-bold text-sky-300">CT {roundContext.ct}</span>
            <span className="text-slate-600">-</span>
            <span className="font-mono font-bold text-amber-300">{roundContext.t} T</span>
            {roundContext.econ && (
              <>
                <span className="text-slate-700">|</span>
                <span className="hidden font-mono text-[10px] text-slate-300 md:inline">
                  <span className="text-sky-300">{roundContext.econ.ctBuyType}</span>
                  {' vs '}
                  <span className="text-amber-300">{roundContext.econ.tBuyType}</span>
                </span>
              </>
            )}
          </div>
        )}

        {/* Round Strip */}
        <div className="flex flex-1 items-center gap-1 overflow-x-auto py-0.5">
          {rounds.map((r, i) => {
            const win = winners[String(r)] ?? 0;
            const active = i === roundIdx;
            return (
              <div key={r} className="flex items-center gap-1">
                {r === 13 && i > 0 && <div className="mx-1 h-5 w-0.5 rounded bg-slate-600" />}
                <button
                  onClick={() => setRoundIdx(i)}
                  title={`Round ${r}${win === 3 ? ' (CT Win)' : win === 2 ? ' (T Win)' : ''}`}
                  className={`h-7 min-w-7 rounded-md border px-1.5 text-xs font-semibold transition ${
                    active
                      ? win === 3
                        ? 'border-white bg-sky-500 text-white'
                        : win === 2
                          ? 'border-white bg-amber-500 text-slate-950'
                          : 'border-white bg-slate-600 text-white'
                      : win === 3
                        ? 'border-sky-500/40 bg-sky-500/20 text-sky-200 hover:bg-sky-500/35'
                        : win === 2
                          ? 'border-amber-500/40 bg-amber-500/20 text-amber-200 hover:bg-amber-500/35'
                          : 'border-slate-700 bg-slate-800/80 text-slate-300'
                  }`}
                >
                  {r}
                </button>
              </div>
            );
          })}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            onClick={() => setTheater((t) => !t)}
            className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium ${
              theater ? 'border-sky-500 bg-sky-500/20 text-sky-300' : 'border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700'
            }`}
            title="Toggle Theater Mode (H)"
          >
            {theater ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
            Theater
          </button>
          <button
            onClick={() => setShowHelp((h) => !h)}
            className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
            title="Keyboard & Mouse Shortcuts (?)"
          >
            <HelpCircle className="h-3.5 w-3.5" /> Keys
          </button>
        </div>
      </div>

      {/* ==================== MAIN STAGE: 5v5 ROSTERS + 2D CANVAS + INSPECTOR ==================== */}
      <div className="flex min-h-0 flex-1 flex-col gap-2.5 xl:flex-row">
        {/* Left 5v5 Live Squads Column (Desktop xl+) */}
        {!theater && (
          <div className="hidden w-52 shrink-0 overflow-y-auto rounded-xl border border-slate-800 bg-slate-900/70 p-2.5 xl:block">
            <ReplayRosterStrip
              players={interpolatedPlayers}
              tick={tick}
              voices={voices}
              blinds={blinds}
              followedSteamId={followedSteamId}
              onToggleFollow={toggleFollowPlayer}
              voiceSideFilter={voiceSideFilter}
              mutedSpeakers={mutedSpeakers}
              onToggleMuteSpeaker={toggleMuteSpeaker}
              onSetVoiceSideFilter={setVoiceSideFilter}
            />
          </div>
        )}

        {/* 2D Canvas Stage */}
        <div
          ref={containerRef}
          className="relative min-h-[44vh] min-w-0 flex-1 overflow-hidden rounded-xl border border-slate-800 bg-[#090e1a] sm:min-h-[54vh] xl:min-h-0"
        >
          <canvas
            ref={canvasRef}
            onContextMenu={(e) => e.preventDefault()}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onWheel={onWheel}
            className={`h-full w-full touch-none select-none ${drawTool === 'select' ? 'cursor-grab active:cursor-grabbing' : 'cursor-crosshair'}`}
          />

          {/* Floating Glassmorphic Telestrator Dock (Top-Left, compact until drawing tool selected) */}
          <div className="absolute left-2.5 top-2.5 flex flex-col gap-1.5 rounded-xl border border-slate-700/70 bg-slate-900/85 p-1.5 backdrop-blur-md">
            <div className="flex flex-wrap items-center gap-1">
              <ToolBtn active={drawTool === 'select'} onClick={() => setDrawTool('select')} title="Pan / Select Player (V)"><MousePointer className="h-3.5 w-3.5" /></ToolBtn>
              <ToolBtn active={drawTool === 'brush'} onClick={() => setDrawTool('brush')} title="Brush (1)"><PenTool className="h-3.5 w-3.5" /></ToolBtn>
              <ToolBtn active={drawTool === 'arrow'} onClick={() => setDrawTool('arrow')} title="Arrow + Ruler (2)"><MoveUpRight className="h-3.5 w-3.5" /></ToolBtn>
              <ToolBtn active={drawTool === 'line'} onClick={() => setDrawTool('line')} title="Line + Ruler (3)"><Minus className="h-3.5 w-3.5" /></ToolBtn>
              <ToolBtn active={drawTool === 'circle'} onClick={() => setDrawTool('circle')} title="Circle / Zone (4)"><CircleIcon className="h-3.5 w-3.5" /></ToolBtn>
              <ToolBtn active={drawTool === 'eraser'} onClick={() => setDrawTool('eraser')} title="Eraser (5)"><Eraser className="h-3.5 w-3.5" /></ToolBtn>

              {strokes.length > 0 && (
                <>
                  <div className="mx-0.5 h-4 w-px bg-slate-700" />
                  <ToolBtn onClick={undoStroke} title="Undo (Z)"><Undo2 className="h-3.5 w-3.5" /></ToolBtn>
                  <ToolBtn onClick={redoStroke} title="Redo (Y)"><Redo2 className="h-3.5 w-3.5" /></ToolBtn>
                  <button
                    onClick={clearStrokes}
                    title="Clear all drawings (X / Delete)"
                    className="flex items-center gap-1 rounded-md border border-red-500/50 bg-red-500/20 px-1.5 py-1 text-[10.5px] font-semibold text-red-200 hover:bg-red-500/35"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </>
              )}
              <div className="mx-0.5 h-4 w-px bg-slate-700" />
              <ToolBtn onClick={saveSnapshot} title="Download Snapshot PNG"><Camera className="h-3.5 w-3.5" /></ToolBtn>
              <button
                onClick={toggleClipRecording}
                title={isRecording ? 'Stop & Save WebM Clip' : 'Record 2D Replay Clip (.webm)'}
                className={`flex items-center gap-1 rounded-md px-1.5 py-1 text-[10.5px] font-semibold transition ${
                  isRecording
                    ? 'animate-pulse bg-red-500 text-white'
                    : 'bg-slate-800/90 text-slate-200 hover:bg-slate-700'
                }`}
              >
                {isRecording ? <Square className="h-3 w-3 fill-current" /> : <Video className="h-3.5 w-3.5" />}
                {isRecording && <span>REC</span>}
              </button>
              <ToolBtn active={showStratsMenu} onClick={() => setShowStratsMenu((s) => !s)} title="Saved Strats for this Map"><FolderOpen className="h-3.5 w-3.5" /></ToolBtn>
              <ToolBtn onClick={() => addQuickBookmark()} title="Bookmark this Tick (B)"><Bookmark className="h-3.5 w-3.5" /></ToolBtn>
              <ToolBtn
                onClick={() => {
                  const t = Math.max(0, Math.round(tick));
                  const cmd = `demo_gototick ${t}`;
                  navigator.clipboard?.writeText(cmd).then(
                    () => showToast(`Copied CS2 console: ${cmd}`),
                    () => showToast(cmd)
                  );
                }}
                title="Copy CS2 console command (demo_gototick)"
              >
                <Terminal className="h-3.5 w-3.5" />
              </ToolBtn>
            </div>

            {drawTool !== 'select' && drawTool !== 'eraser' && (
              <div className="flex items-center gap-1.5 pt-0.5">
                {COLORS.map((c) => (
                  <button
                    key={c}
                    onClick={() => setBrushColor(c)}
                    style={{ backgroundColor: c }}
                    className={`h-4 w-4 rounded-full border-2 transition ${brushColor === c ? 'scale-110 border-white' : 'border-transparent'}`}
                  />
                ))}
                <div className="mx-1 h-3.5 w-px bg-slate-700" />
                {[2.5, 4.5, 7.5].map((w, idx) => (
                  <button
                    key={w}
                    onClick={() => setBrushWidth(w)}
                    className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${brushWidth === w ? 'bg-sky-500 text-slate-950' : 'bg-slate-800 text-slate-300'}`}
                  >
                    {['S', 'M', 'L'][idx]}
                  </button>
                ))}
                <button
                  onClick={() => setBrushDashed((d) => !d)}
                  className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${brushDashed ? 'bg-sky-500 text-slate-950' : 'bg-slate-800 text-slate-300'}`}
                >
                  ---
                </button>
              </div>
            )}
          </div>

          {/* Saved Strats Popover */}
          {showStratsMenu && mapMeta && (
            <div className="absolute left-3 top-24 z-20 w-72 rounded-xl border border-slate-700 bg-slate-900/95 p-3 shadow-2xl backdrop-blur">
              <div className="mb-2 flex items-center justify-between text-xs font-semibold text-white">
                <span>Saved Strats ({mapMeta.displayName})</span>
                <div className="flex items-center gap-1.5">
                  {strats.length > 0 && (
                    <button
                      onClick={() => {
                        api.exportStratbook(mapMeta.mapName).then(() => showToast('Stratbook .json exported!'));
                      }}
                      title="Export stratbook (.strafelab.json) to share with teammates"
                      className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300 hover:bg-slate-700"
                    >
                      Share
                    </button>
                  )}
                  <button onClick={() => setShowStratsMenu(false)} className="text-slate-400 hover:text-white">✕</button>
                </div>
              </div>
              <div className="mb-2 flex gap-1.5">
                <input
                  value={stratName}
                  onChange={(e) => setStratName(e.target.value)}
                  placeholder="Name current drawing..."
                  className="flex-1 rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-white"
                />
                <button
                  onClick={handleSaveStrat}
                  disabled={!stratName.trim() || strokes.length === 0}
                  className="rounded bg-sky-500 px-2.5 py-1 text-xs font-semibold text-slate-950 disabled:opacity-40"
                >
                  Save
                </button>
              </div>
              <div className="max-h-40 space-y-1 overflow-y-auto text-xs">
                {strats.map((st) => (
                  <div key={st.id} className="flex items-center justify-between rounded bg-slate-950/80 px-2 py-1.5">
                    <button
                      onClick={() => {
                        try { setStrokes(JSON.parse(st.strokesJson)); showToast(`Loaded strat "${st.name}"`); } catch {}
                      }}
                      className="truncate text-left font-medium text-sky-300 hover:underline"
                    >
                      {st.name}
                    </button>
                    <button
                      onClick={async () => {
                        await api.deleteStrat(st.id);
                        setStrats((prev) => prev.filter((x) => x.id !== st.id));
                      }}
                      className="text-slate-500 hover:text-red-400"
                    >
                      ✕
                    </button>
                  </div>
                ))}
                {strats.length === 0 && <div className="text-[11px] text-slate-500">Draw on the radar, then save a strat here!</div>}
              </div>
            </div>
          )}

          {/* Following Player Pill */}
          {followedSteamId && (
            <div className="absolute left-3 top-24 flex items-center gap-2 rounded-full border border-sky-500/60 bg-slate-900/90 px-3 py-1 text-xs font-semibold text-sky-300">
              Following: {followedName}
              <button onClick={() => { setFollowedSteamId(null); setFollowedName(''); }} className="text-slate-400 hover:text-white">✕</button>
            </div>
          )}

          {/* Head-to-Head Duel Inspector (when clicking a Kill or Engagement event) */}
          {selectedEvent && (selectedEvent.eventType === 'Kill' || selectedEvent.eventType === 'Engagement') && (
            <DuelInspectorCard
              event={selectedEvent}
              shots={roundShots}
              flicks={roundFlicks}
              blinds={blinds}
              players={interpolatedPlayers}
              onClose={() => setSelectedEvent(null)}
              onCopyTick={(t) => {
                const cmd = `demo_gototick ${t}`;
                navigator.clipboard?.writeText(cmd).then(
                  () => showToast(`Copied CS2 console: ${cmd}`),
                  () => showToast(cmd)
                );
              }}
            />
          )}

          {/* Toast Notification */}
          {toast && (
            <div className="absolute left-1/2 top-14 -translate-x-1/2 rounded-full border border-emerald-500/60 bg-emerald-950/90 px-4 py-1 text-xs font-semibold text-emerald-200 shadow-lg">
              {toast}
            </div>
          )}

          {/* Shortcuts Overlay */}
          {showHelp && (
            <div className="absolute inset-0 z-30 flex items-center justify-center bg-slate-950/70 backdrop-blur-sm">
              <div className="w-full max-w-md rounded-2xl border border-sky-500/50 bg-slate-900 p-5 text-xs shadow-2xl">
                <div className="mb-3 flex items-center justify-between">
                  <span className="text-sm font-bold text-white">Replay Controls &amp; Shortcuts</span>
                  <button onClick={() => setShowHelp(false)} className="text-slate-400 hover:text-white">✕</button>
                </div>
                <pre className="whitespace-pre-wrap font-mono leading-relaxed text-slate-200">{`MOUSE
  Left-Click Drag      Draw with active tool
  Right-Click Drag     Pan radar (always)
  Scroll Wheel         Zoom toward cursor
  Double Right-Click   Reset zoom & pan
  Click HUD Card       Follow / inspect player

PLAYBACK & SEEKING
  Space                Play / Pause (always)
  ← / →  (or J / L)    Seek -3s / +3s  (Shift ±10s)
  , / .                Step -1 / +1 frame
  [ / ]  (or P / N)    Prev / Next Round
  K / Shift + K        Next / Prev Kill
  - / +                Speed Down / Up

DRAWING & TOOLS
  1 - 5                Brush / Arrow / Line / Circle / Eraser
  Z / Y                Undo / Redo
  X  or  Delete        Clear all drawings
  B / R / M / H / ?    Bookmark / Reset / Mute / Theater / Help`}</pre>
              </div>
            </div>
          )}
        </div>

        {/* Right / Bottom Responsive Panel: Squads (<xl) / Events / Chat / Voice / Bookmarks */}
        {!theater && (
          <div className="flex max-h-72 w-full shrink-0 flex-col gap-2 xl:max-h-none xl:w-80">
            <div className="flex min-h-0 flex-1 flex-col rounded-xl border border-slate-800 bg-slate-900/70 p-3">
              {/* Tabs */}
              <div className="mb-2.5 flex flex-wrap items-center gap-1">
                <button
                  onClick={() => setRightTab('squads')}
                  className={`flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11.5px] font-semibold transition xl:hidden ${
                    rightTab === 'squads' ? 'bg-sky-500 text-slate-950' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  <Users className="h-3 w-3" /> 5v5
                </button>
                {([
                  ['events', liveSyncEvents ? `Events (${displayedEvents.length}/${filteredEvents.length})` : `Events (${events.length})`],
                  ['chat', liveSyncEvents ? `Chat (${displayedChats.length}/${chats.length})` : `Chat (${chats.length})`],
                  ['voice', `Voice (${voices.length})`],
                  ['bookmarks', `★ (${bookmarks.length})`]
                ] as [RightTab, string][]).map(([id, label]) => (
                  <button
                    key={id}
                    onClick={() => setRightTab(id)}
                    className={`rounded-lg px-2.5 py-1.5 text-[11.5px] font-semibold transition ${
                      rightTab === id ? 'bg-sky-500 text-slate-950' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {/* Tab 0: Mobile/Tablet/Laptop 5v5 Live Squads */}
              {rightTab === 'squads' && (
                <div className="flex-1 overflow-y-auto pr-1 xl:hidden">
                  <ReplayRosterStrip
                    players={interpolatedPlayers}
                    tick={tick}
                    voices={voices}
                    blinds={blinds}
                    followedSteamId={followedSteamId}
                    onToggleFollow={toggleFollowPlayer}
                    voiceSideFilter={voiceSideFilter}
                    mutedSpeakers={mutedSpeakers}
                    onToggleMuteSpeaker={toggleMuteSpeaker}
                    onSetVoiceSideFilter={setVoiceSideFilter}
                    compact
                  />
                </div>
              )}

              {/* Tab 1: Events */}
              {rightTab === 'events' && (
                <>
                  <div className="mb-2 flex items-center gap-1.5">
                    <select
                      value={eventFilter}
                      onChange={(e) => setEventFilter(e.target.value)}
                      className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-200"
                    >
                      <option value="all">All Events</option>
                      <option value="kills">Kills Only</option>
                      <option value="duels">Engagements</option>
                      <option value="utility">Utility</option>
                    </select>
                    <div
                      className="flex shrink-0 rounded-lg border border-slate-700 bg-slate-950 p-0.5 text-[10.5px] font-semibold"
                      title="Live: show events as they occur on the seekbar. All: show entire round at once."
                    >
                      <button
                        onClick={() => setLiveSyncEvents(true)}
                        className={`rounded px-2 py-0.5 transition ${
                          liveSyncEvents ? 'bg-emerald-500 text-slate-950' : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        Live
                      </button>
                      <button
                        onClick={() => setLiveSyncEvents(false)}
                        className={`rounded px-2 py-0.5 transition ${
                          !liveSyncEvents ? 'bg-sky-500 text-slate-950' : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        All
                      </button>
                    </div>
                  </div>
                  <div className="flex-1 space-y-1 overflow-y-auto pr-1 text-xs">
                    {displayedEvents.map((ev, idx) => {
                      const sec = roundData ? Math.max(0, (ev.tick - roundData.startTick) / 64) : 0;
                      const isLatest = liveSyncEvents ? idx === 0 : ev.id === latestPassedEventId;
                      const isFuture = !liveSyncEvents && ev.tick > tick;
                      return (
                        <button
                          key={ev.id}
                          onClick={() => { setSelectedEvent(ev); setIsPlaying(false); seekTo(ev.tick); }}
                          className={`flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left transition ${
                            selectedEvent?.id === ev.id
                              ? 'bg-sky-500/20 ring-1 ring-sky-500/50'
                              : isLatest
                                ? 'bg-emerald-500/10 ring-1 ring-emerald-500/35 hover:bg-emerald-500/15'
                                : isFuture
                                  ? 'opacity-45 hover:bg-slate-800/60 hover:opacity-80'
                                  : 'hover:bg-slate-800/70'
                          }`}
                        >
                          <span className="shrink-0 font-mono text-[11px] text-slate-400">
                            {Math.floor(sec / 60)}:{String(Math.floor(sec % 60)).padStart(2, '0')}
                          </span>
                          <span className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold ${
                            ev.eventType === 'Kill' ? 'bg-red-500/20 text-red-300' :
                            ev.eventType === 'Utility' ? 'bg-violet-500/20 text-violet-300' :
                            ev.eventType === 'Engagement' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-slate-700 text-slate-300'
                          }`}>
                            {ev.eventType === 'Kill' ? 'KILL' : ev.eventType === 'Utility' ? 'UTIL' : ev.eventType === 'Engagement' ? 'DUEL' : 'RND'}
                          </span>
                          <div className="min-w-0 flex-1">
                            <span className="text-slate-200">{ev.summary}</span>
                            {isLatest && (
                              <span className="ml-1.5 rounded bg-emerald-500/20 px-1 py-0.5 text-[9px] font-bold uppercase text-emerald-300">
                                Latest
                              </span>
                            )}
                          </div>
                        </button>
                      );
                    })}
                    {displayedEvents.length === 0 && (
                      <div className="py-6 text-center text-[11px] text-slate-500">
                        {liveSyncEvents
                          ? 'Play or scrub forward — events will appear here live as they happen.'
                          : 'No events matching this filter.'}
                      </div>
                    )}
                  </div>
                </>
              )}

              {/* Tab 2: In-Game Chat */}
              {rightTab === 'chat' && (
                <>
                  <div className="mb-2 flex items-center justify-between text-[11px] text-slate-400">
                    <span>{liveSyncEvents ? 'Synced to seekbar (newest first)' : 'Showing full round chat'}</span>
                    <div className="flex rounded-lg border border-slate-700 bg-slate-950 p-0.5 text-[10.5px] font-semibold">
                      <button
                        onClick={() => setLiveSyncEvents(true)}
                        className={`rounded px-2 py-0.5 transition ${
                          liveSyncEvents ? 'bg-emerald-500 text-slate-950' : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        Live
                      </button>
                      <button
                        onClick={() => setLiveSyncEvents(false)}
                        className={`rounded px-2 py-0.5 transition ${
                          !liveSyncEvents ? 'bg-sky-500 text-slate-950' : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        All
                      </button>
                    </div>
                  </div>
                  <div className="flex-1 space-y-1.5 overflow-y-auto pr-1 text-xs">
                    {displayedChats.map((c) => {
                      const sec = roundData ? Math.max(0, (c.tick - roundData.startTick) / 64) : 0;
                      const isFuture = !liveSyncEvents && c.tick > tick;
                      return (
                        <button
                          key={c.id}
                          onClick={() => { setIsPlaying(false); seekTo(c.tick); }}
                          className={`flex w-full items-start gap-2 rounded-lg bg-slate-950/60 px-2.5 py-2 text-left hover:bg-slate-800/80 ${
                            isFuture ? 'opacity-45' : ''
                          }`}
                        >
                          <span className="font-mono text-[11px] text-slate-500">
                            {Math.floor(sec / 60)}:{String(Math.floor(sec % 60)).padStart(2, '0')}
                          </span>
                          <div>
                            <span className="mr-1.5 rounded bg-slate-800 px-1 py-0.5 text-[10px] font-bold text-slate-400">
                              {c.isTeamChat ? 'TEAM' : 'ALL'}
                            </span>
                            <span className={`font-semibold ${c.side === 3 ? 'text-sky-400' : 'text-amber-400'}`}>
                              {c.senderName}:
                            </span>{' '}
                            <span className="text-slate-200">{c.message}</span>
                          </div>
                        </button>
                      );
                    })}
                    {displayedChats.length === 0 && (
                      <div className="py-6 text-center text-slate-500">
                        {liveSyncEvents && chats.length > 0
                          ? 'No chat messages up to this tick yet.'
                          : 'No text chat in this round.'}
                      </div>
                    )}
                  </div>
                </>
              )}

              {/* Tab 3: Voice Chat Comms (Team Filter + Per-Player Mute + Save .wav + Export Round Mix) */}
              {rightTab === 'voice' && (
                <div className="flex min-h-0 flex-1 flex-col gap-2">
                  {/* Team Filter + Volume + Export Mix */}
                  <div className="space-y-2 rounded-lg border border-slate-800 bg-slate-950/70 p-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-slate-400">Listen to:</span>
                      <div className="flex rounded-md bg-slate-900 p-0.5 text-[11px] font-semibold">
                        {(['all', 'ct', 't'] as VoiceSideFilter[]).map((f) => (
                          <button
                            key={f}
                            onClick={() => setVoiceSideFilter(f)}
                            className={`rounded px-2.5 py-0.5 uppercase transition ${
                              voiceSideFilter === f
                                ? f === 'ct' ? 'bg-sky-500 text-slate-950' : f === 't' ? 'bg-amber-500 text-slate-950' : 'bg-emerald-500 text-slate-950'
                                : 'text-slate-400 hover:text-white'
                            }`}
                          >
                            {f === 'all' ? 'All' : f === 'ct' ? 'CT Only' : 'T Only'}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 text-[11px]">
                      <Volume2 className="h-3.5 w-3.5 text-emerald-400" />
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={voiceVolume}
                        onChange={(e) => setVoiceVolume(Number(e.target.value))}
                        className="flex-1 accent-emerald-500"
                      />
                      <span className="w-8 text-right font-mono text-slate-300">{Math.round(voiceVolume * 100)}%</span>
                    </div>

                    {voices.some((v) => v.hasAudio) && matchId > 0 && currentRound && (
                      <button
                        onClick={async () => {
                          try {
                            await api.downloadRoundVoiceMix(
                              matchId,
                              currentRound,
                              voices,
                              voiceSideFilter,
                              Array.from(mutedSpeakers)
                            );
                            showToast(`Exported Round ${currentRound} voice mix (.wav)`);
                          } catch (e: any) {
                            showToast(e?.message || 'Could not mix round voice clips');
                          }
                        }}
                        className="flex w-full items-center justify-center gap-1.5 rounded-md border border-emerald-500/40 bg-emerald-500/15 py-1.5 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/25"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Export Round Comms ({voiceSideFilter.toUpperCase()} .wav)
                      </button>
                    )}
                  </div>

                  {/* Per-Player Mute & Solo Mixer */}
                  {voiceRosterPlayers.all.length > 0 && (
                    <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-2">
                      <div className="mb-1.5 flex items-center justify-between gap-2 text-[10.5px]">
                        <span className="font-semibold uppercase tracking-wider text-slate-400">
                          Players ({voiceRosterPlayers.all.length - mutedSpeakers.size}/{voiceRosterPlayers.all.length} audible)
                        </span>
                        <div className="flex items-center gap-1">
                          {mutedSpeakers.size > 0 && (
                            <button
                              type="button"
                              onClick={unmuteAllSpeakers}
                              className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300 hover:bg-emerald-500/25"
                            >
                              Unmute All
                            </button>
                          )}
                          {mutedSpeakers.size < voiceRosterPlayers.all.length && (
                            <button
                              type="button"
                              onClick={muteAllSpeakers}
                              className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium text-slate-300 hover:bg-slate-700 hover:text-white"
                            >
                              Mute All
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="max-h-36 space-y-1.5 overflow-y-auto pr-0.5">
                        {(
                          [
                            ['CT', voiceRosterPlayers.ct, true],
                            ['T', voiceRosterPlayers.t, false]
                          ] as const
                        ).map(([teamLabel, list, isCt]) => {
                          if (list.length === 0) return null;
                          const sideExcluded = (isCt && voiceSideFilter === 't') || (!isCt && voiceSideFilter === 'ct');
                          return (
                            <div key={teamLabel} className="space-y-0.5">
                              <div className={`px-1 text-[9.5px] font-bold uppercase tracking-wider ${isCt ? 'text-sky-400' : 'text-amber-400'}`}>
                                {teamLabel} {sideExcluded && <span className="font-normal text-slate-500">(filtered out)</span>}
                              </div>
                              {list.map((p) => {
                                const isMuted = mutedSpeakers.has(p.steamId);
                                const isSoloed =
                                  !isMuted &&
                                  voiceRosterPlayers.all.length > 1 &&
                                  mutedSpeakers.size === voiceRosterPlayers.all.length - 1;
                                return (
                                  <div
                                    key={p.steamId}
                                    className={`flex items-center justify-between gap-1.5 rounded px-1.5 py-1 text-[11px] ${
                                      isMuted || sideExcluded ? 'bg-slate-900/40 opacity-55' : 'bg-slate-900/80'
                                    }`}
                                  >
                                    <span className={`min-w-0 truncate font-medium ${isMuted ? 'text-slate-400 line-through' : 'text-slate-100'}`}>
                                      {p.name}
                                      {p.clipCount > 0 && (
                                        <span className="ml-1 font-mono text-[9.5px] text-slate-500">({p.clipCount})</span>
                                      )}
                                    </span>
                                    <div className="flex shrink-0 items-center gap-1">
                                      <button
                                        type="button"
                                        onClick={() => soloSpeaker(p.steamId, p.side)}
                                        title={isSoloed ? 'Exit solo (unmute all)' : `Solo ${p.name}`}
                                        className={`rounded px-1.5 py-0.5 text-[9.5px] font-bold transition ${
                                          isSoloed
                                            ? 'bg-sky-500 text-slate-950'
                                            : 'bg-slate-800 text-slate-400 hover:bg-slate-700 hover:text-white'
                                        }`}
                                      >
                                        S
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => toggleMuteSpeaker(p.steamId)}
                                        title={isMuted ? `Unmute ${p.name}` : `Mute ${p.name}`}
                                        className={`rounded p-1 transition ${
                                          isMuted
                                            ? 'bg-red-500/20 text-red-400 hover:bg-red-500/30'
                                            : 'bg-slate-800 text-slate-300 hover:bg-slate-700 hover:text-white'
                                        }`}
                                      >
                                        {isMuted ? <VolumeX className="h-3 w-3" /> : <Volume2 className="h-3 w-3" />}
                                      </button>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Voice Segment List */}
                  <div className="flex-1 space-y-1.5 overflow-y-auto pr-1 text-xs">
                    {filteredVoices.map((v) => {
                      const sec = roundData ? Math.max(0, (v.startTick - roundData.startTick) / 64) : 0;
                      const isMuted = mutedSpeakers.has(v.speakerSteamId);
                      return (
                        <div
                          key={v.id}
                          className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 ${
                            isMuted ? 'border-slate-800/60 bg-slate-950/30 opacity-50' : 'border-slate-800 bg-slate-950/70'
                          }`}
                        >
                          <button
                            onClick={() => { seekTo(v.startTick); playVoiceSegment(v, true); }}
                            className="flex min-w-0 flex-1 items-center gap-2 text-left"
                          >
                            <span className="font-mono text-[11px] text-slate-500">
                              {Math.floor(sec / 60)}:{String(Math.floor(sec % 60)).padStart(2, '0')}
                            </span>
                            <div className="min-w-0">
                              <div className={`truncate font-semibold ${v.side === 3 ? 'text-sky-400' : 'text-amber-400'}`}>
                                {v.speakerName}
                              </div>
                              <div className="text-[10.5px] text-slate-400">
                                {v.durationSec.toFixed(2)}s {v.hasAudio ? '• Audio Ready' : '• Indicator Only'}
                              </div>
                            </div>
                          </button>

                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              onClick={() => toggleMuteSpeaker(v.speakerSteamId)}
                              title={isMuted ? `Unmute ${v.speakerName}` : `Mute ${v.speakerName}`}
                              className={`rounded p-1.5 ${isMuted ? 'bg-red-500/20 text-red-400' : 'bg-slate-800 text-slate-300 hover:text-white'}`}
                            >
                              {isMuted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
                            </button>
                            {v.hasAudio ? (
                              <button
                                onClick={() => api.downloadVoiceClip(v)}
                                title="Save this voice clip as .wav"
                                className="flex items-center gap-1 rounded bg-sky-500/20 px-2 py-1 text-[11px] font-semibold text-sky-300 hover:bg-sky-500/35"
                              >
                                <Save className="h-3 w-3" /> Save
                              </button>
                            ) : (
                              <span
                                title="Embedded voice audio is available in Faceit & community server .dem files"
                                className="rounded bg-slate-800/80 px-2 py-1 text-[10px] text-slate-500"
                              >
                                No WAV
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                    {filteredVoices.length === 0 && (
                      <div className="py-6 text-center text-slate-500">No voice clips for this team filter in Round {currentRound}.</div>
                    )}
                  </div>
                </div>
              )}

              {/* Tab 4: VOD Bookmarks */}
              {rightTab === 'bookmarks' && (
                <div className="flex min-h-0 flex-1 flex-col gap-2">
                  <div className="flex gap-1.5">
                    <input
                      value={bookmarkNote}
                      onChange={(e) => setBookmarkNote(e.target.value)}
                      placeholder="Note for current tick (or press B)..."
                      className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                    />
                    <button
                      onClick={() => addQuickBookmark(bookmarkNote)}
                      className="rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-400"
                    >
                      ★ Add
                    </button>
                  </div>
                  <div className="flex-1 space-y-1.5 overflow-y-auto pr-1 text-xs">
                    {bookmarks.map((bm) => (
                      <div key={bm.id} className="flex items-center justify-between rounded-lg bg-slate-950/70 px-2.5 py-2">
                        <button
                          onClick={() => {
                            const rIdx = rounds.indexOf(bm.round);
                            if (rIdx >= 0 && rIdx !== roundIdx) setRoundIdx(rIdx);
                            setTimeout(() => seekTo(bm.tick), 120);
                          }}
                          className="text-left"
                        >
                          <div className="font-semibold text-amber-300">Round {bm.round} • Tick {bm.tick}</div>
                          <div className="text-slate-300">{bm.note}</div>
                        </button>
                        <button
                          onClick={async () => {
                            await api.deleteBookmark(bm.id);
                            setBookmarks((prev) => prev.filter((x) => x.id !== bm.id));
                          }}
                          className="text-slate-500 hover:text-red-400"
                        >
                          ✕
                        </button>
                      </div>
                    ))}
                    {bookmarks.length === 0 && <div className="py-6 text-center text-slate-500">Press B anytime to bookmark a moment!</div>}
                  </div>
                </div>
              )}
            </div>

            {/* Compact Event Inspector */}
            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-400">Inspector</span>
                <span className="font-mono text-[11px] text-sky-400">
                  {selectedEvent ? `R${selectedEvent.round} • Tick ${selectedEvent.tick}` : `Tick ${Math.round(tick)}`}
                </span>
              </div>
              <div className="mt-1 font-semibold text-white">
                {selectedEvent ? selectedEvent.summary : 'Select an event, chat, or voice clip above'}
              </div>
              {selectedEvent && (
                <div className="mt-1.5 space-y-0.5 text-[11px] text-slate-400">
                  {selectedEvent.weapon && <div>Weapon: <span className="text-slate-200">{shortWeaponTag(selectedEvent.weapon)}</span></div>}
                  {selectedEvent.eventType === 'Engagement' && (
                    <>
                      <div>1st Shot Speed: <span className={selectedEvent.isAbove34Pct ? 'text-orange-400' : 'text-emerald-400'}>{(selectedEvent.speedRatio * 100).toFixed(2)}% ({selectedEvent.isAbove34Pct ? 'Moving' : 'Counter-Strafed'})</span></div>
                      <div>Flick Overshoot: <span className="text-sky-300">{selectedEvent.overshootDeg >= 0 ? '+' : ''}{selectedEvent.overshootDeg.toFixed(2)}°</span></div>
                    </>
                  )}
                  {(selectedEvent.posX !== 0 || selectedEvent.posY !== 0) && (selectedEvent.targetX !== 0 || selectedEvent.targetY !== 0) && (
                    <div>Distance: <span className="text-slate-200">{Math.round(Math.hypot(selectedEvent.targetX - selectedEvent.posX, selectedEvent.targetY - selectedEvent.posY))}u ({(Math.hypot(selectedEvent.targetX - selectedEvent.posX, selectedEvent.targetY - selectedEvent.posY) * 0.0254).toFixed(2)}m)</span></div>
                  )}
                </div>
              )}
              <button
                onClick={() => {
                  const target = Math.max(0, Math.round((selectedEvent?.tick ?? tick) - 320));
                  navigator.clipboard.writeText(`demo_gototick ${target}`);
                  showToast(`Copied: demo_gototick ${target}`);
                }}
                className="mt-2 w-full rounded-lg border border-slate-700 bg-slate-800 py-1.5 text-[11.5px] font-medium text-slate-200 hover:bg-slate-700"
              >
                Copy CS2 Console Command (demo_gototick)
              </button>
            </div>
          </div>
        )}
      </div>

      {/* ==================== BOTTOM BROADCAST MEDIA TRANSPORT BAR ==================== */}
      <div className="relative rounded-xl border border-slate-800 bg-slate-900/80 px-3.5 py-2">
        {/* Scrubber + Clickable Event, Bookmark & Voice Markers */}
        <div className="relative mb-1">
          {roundData && (
            <div className="relative mb-1 h-4 w-full overflow-hidden rounded bg-slate-950/90">
              {events.map((ev) => {
                if (ev.eventType === 'RoundStart' || ev.eventType === 'RoundEnd') return null;
                const pct = Math.max(0, Math.min(100, ((ev.tick - roundData.startTick) / Math.max(1, roundData.endTick - roundData.startTick)) * 100));
                const isKill = ev.eventType === 'Kill';
                const isDefuse = ev.eventType === 'BombDefuse';
                const isPlant = ev.eventType === 'BombPlant';
                const col = isDefuse
                  ? 'bg-emerald-400 w-1.5 z-20'
                  : isPlant
                    ? 'bg-amber-400 w-1.5 z-20'
                    : isKill && ev.isOpeningDuel
                      ? 'bg-fuchsia-400 w-1.5 z-15'
                      : isKill
                        ? 'bg-red-500 w-1 z-10'
                        : ev.eventType === 'Utility'
                          ? 'bg-violet-400/75 w-0.5'
                          : 'bg-sky-400/50 w-0.5';
                return (
                  <button
                    key={ev.id}
                    type="button"
                    onClick={() => {
                      setSelectedEvent(ev);
                      seekTo(Math.max(roundData.startTick, ev.tick - 64));
                    }}
                    style={{ left: `${pct}%` }}
                    title={`${ev.summary} (click to jump)`}
                    className={`absolute top-0 h-full -translate-x-1/2 cursor-pointer transition hover:scale-y-110 hover:brightness-125 ${col}`}
                  />
                );
              })}
              {roundBookmarks.map((bm) => {
                const pct = Math.max(0, Math.min(100, ((bm.tick - roundData.startTick) / Math.max(1, roundData.endTick - roundData.startTick)) * 100));
                return (
                  <button
                    key={`bm_${bm.id}`}
                    type="button"
                    onClick={() => seekTo(bm.tick)}
                    style={{ left: `${pct}%` }}
                    title={`★ ${bm.note}`}
                    className="absolute top-0 z-30 -translate-x-1/2 text-[10px] leading-4 text-amber-300 drop-shadow hover:scale-125"
                  >
                    ★
                  </button>
                );
              })}
              {roundPauses.map((p, idx) => {
                const span = Math.max(1, roundData.endTick - roundData.startTick);
                const left = Math.max(0, Math.min(100, ((p.startTick - roundData.startTick) / span) * 100));
                const width = Math.max(0.8, Math.min(100 - left, ((p.endTick - p.startTick) / span) * 100));
                const pLabel =
                  p.pauseType === 'TacticalCT'
                    ? 'CT Tactical Timeout'
                    : p.pauseType === 'TacticalT'
                      ? 'T Tactical Timeout'
                      : p.pauseType === 'Technical'
                        ? 'Technical Pause'
                        : 'Admin Pause';
                return (
                  <div
                    key={`pause_${idx}_${p.startTick}`}
                    style={{ left: `${left}%`, width: `${width}%` }}
                    title={`${pLabel} (${Math.round(p.durationSec)}s) — Auto-skipped when Skip Freeze is on`}
                    className="pointer-events-none absolute top-0 z-10 h-full border-x border-violet-400/50 bg-violet-500/30"
                  />
                );
              })}
              {filteredVoices.map((v) => {
                const left = ((v.startTick - roundData.startTick) / Math.max(1, roundData.endTick - roundData.startTick)) * 100;
                const width = Math.max(0.5, ((v.endTick - v.startTick) / Math.max(1, roundData.endTick - roundData.startTick)) * 100);
                return <div key={v.id} style={{ left: `${left}%`, width: `${width}%` }} className="pointer-events-none absolute bottom-0 h-1 bg-emerald-400/80" />;
              })}
              {/* Live Playhead Indicator */}
              <div
                style={{
                  left: `${Math.max(0, Math.min(100, ((tick - roundData.startTick) / Math.max(1, roundData.endTick - roundData.startTick)) * 100))}%`
                }}
                className="pointer-events-none absolute top-0 z-30 h-full w-0.5 -translate-x-1/2 bg-white shadow-[0_0_6px_#ffffff]"
              />
            </div>
          )}
          <input
            type="range"
            min={roundData?.startTick ?? 0}
            max={roundData?.endTick ?? 100}
            value={tick}
            onChange={(e) => seekTo(Number(e.target.value))}
            className="w-full cursor-pointer accent-sky-500"
          />
        </div>

        {/* Transport Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button onClick={() => setRoundIdx((i) => Math.max(0, i - 1))} className="rounded-lg bg-slate-800 p-1.5 hover:bg-slate-700" title="Prev Round ([)"><SkipBack className="h-3.5 w-3.5" /></button>
            <button onClick={() => seekTo(tick - 192)} className="rounded-lg bg-slate-800 px-2 py-1 text-xs font-medium hover:bg-slate-700" title="-3s (←)">-3s</button>
            <button
              onClick={() => setIsPlaying((p) => !p)}
              className="flex w-20 items-center justify-center gap-1 rounded-lg bg-sky-500 py-1.5 text-xs font-bold text-slate-950 hover:bg-sky-400"
              title="Play / Pause (Space)"
            >
              {isPlaying ? <><Pause className="h-3.5 w-3.5" /> Pause</> : <><Play className="h-3.5 w-3.5" /> Play</>}
            </button>
            <button onClick={() => seekTo(tick + 192)} className="rounded-lg bg-slate-800 px-2 py-1 text-xs font-medium hover:bg-slate-700" title="+3s (→)">+3s</button>
            <button onClick={() => setRoundIdx((i) => Math.min(rounds.length - 1, i + 1))} className="rounded-lg bg-slate-800 p-1.5 hover:bg-slate-700" title="Next Round (])"><SkipForward className="h-3.5 w-3.5" /></button>
            <button onClick={() => jumpToKill(true)} className="flex items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-amber-300 hover:bg-slate-700" title="Next Kill (K)">
              <Zap className="h-3.5 w-3.5" /> Next Kill
            </button>
            <span className="ml-2 font-mono text-xs text-slate-300">
              {Math.floor(elapsedSec / 60)}:{(elapsedSec % 60).toFixed(2).padStart(5, '0')} / {Math.floor(totalSec / 60)}:{(totalSec % 60).toFixed(2).padStart(5, '0')}
            </span>
            {skippedPauseToast && (
              <span className="ml-2 rounded-md border border-violet-500/40 bg-violet-500/20 px-2 py-0.5 text-[11px] font-semibold text-violet-200">
                ⏭ {skippedPauseToast}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 text-xs">
            <span className="hidden text-[11px] text-slate-500 xl:inline">
              LMB Draw • RMB Pan • Scroll Zoom • Space Play
            </span>

            <select
              value={speedIdx}
              onChange={(e) => setSpeedIdx(Number(e.target.value))}
              className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100"
            >
              {SPEEDS.map((s, i) => <option key={s} value={i}>{s}x</option>)}
            </select>

            {/* Quick Voice Controls + Inline CT/T Selector + Voice Mixer Popover */}
            <div className="relative flex items-center gap-1">
              <button
                onClick={() => setVoiceEnabled((v) => !v)}
                className={`flex items-center gap-1 rounded-l-lg border px-2 py-1 font-medium transition ${
                  voiceEnabled ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300' : 'border-slate-700 bg-slate-800 text-slate-400'
                }`}
                title="Toggle Voice Audio (M)"
              >
                {voiceEnabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
                <span className="hidden sm:inline">Voice</span>
              </button>

              <div className="flex rounded-none border-y border-slate-700 bg-slate-950 p-0.5 text-[10.5px] font-bold">
                {(['all', 'ct', 't'] as VoiceSideFilter[]).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => {
                      setVoiceSideFilter(f);
                      if (!voiceEnabled) setVoiceEnabled(true);
                    }}
                    title={f === 'all' ? 'Hear both CT & T voice chat' : f === 'ct' ? 'Hear CT voice chat only' : 'Hear T voice chat only'}
                    className={`rounded px-1.5 py-0.5 uppercase transition ${
                      voiceEnabled && voiceSideFilter === f
                        ? f === 'ct'
                          ? 'bg-sky-500 text-slate-950'
                          : f === 't'
                            ? 'bg-amber-500 text-slate-950'
                            : 'bg-emerald-500 text-slate-950'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {f}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => {
                  setShowVoiceMixer((s) => !s);
                  setShowLayers(false);
                }}
                title="Mute specific players & adjust voice volume"
                className={`flex items-center gap-1 rounded-r-lg border px-2 py-1 font-medium transition ${
                  showVoiceMixer || mutedSpeakers.size > 0
                    ? 'border-sky-500/50 bg-sky-500/15 text-sky-300'
                    : 'border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700 hover:text-white'
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                {mutedSpeakers.size > 0 && (
                  <span className="rounded bg-red-500/25 px-1 font-mono text-[10px] font-bold text-red-300">
                    {mutedSpeakers.size}
                  </span>
                )}
              </button>

              {showVoiceMixer && (
                <div className="absolute bottom-9 right-0 z-30 w-64 space-y-2.5 rounded-xl border border-slate-700 bg-slate-900 p-3 text-xs shadow-2xl">
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 font-bold text-white">
                      <Headphones className="h-3.5 w-3.5 text-emerald-400" /> Voice Chat Mixer
                    </span>
                    {mutedSpeakers.size > 0 && (
                      <button
                        type="button"
                        onClick={unmuteAllSpeakers}
                        className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300 hover:bg-emerald-500/25"
                      >
                        Unmute All ({mutedSpeakers.size})
                      </button>
                    )}
                  </div>

                  {/* Side Selector */}
                  <div className="grid grid-cols-3 gap-1 rounded-lg bg-slate-950 p-0.5 text-[11px] font-semibold">
                    {(['all', 'ct', 't'] as VoiceSideFilter[]).map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => {
                          setVoiceSideFilter(f);
                          if (!voiceEnabled) setVoiceEnabled(true);
                        }}
                        className={`rounded-md py-1 uppercase transition ${
                          voiceSideFilter === f
                            ? f === 'ct'
                              ? 'bg-sky-500 text-slate-950'
                              : f === 't'
                                ? 'bg-amber-500 text-slate-950'
                                : 'bg-emerald-500 text-slate-950'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        {f === 'all' ? 'All' : f === 'ct' ? 'CT Only' : 'T Only'}
                      </button>
                    ))}
                  </div>

                  {/* Volume Slider */}
                  <div className="flex items-center gap-2 text-[11px]">
                    <Volume2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={voiceVolume}
                      onChange={(e) => setVoiceVolume(Number(e.target.value))}
                      className="flex-1 accent-emerald-500"
                    />
                    <span className="w-8 text-right font-mono text-slate-300">{Math.round(voiceVolume * 100)}%</span>
                  </div>

                  {/* Per-Player Mute List */}
                  <div className="max-h-48 space-y-2 overflow-y-auto border-t border-slate-800 pt-2">
                    {voiceRosterPlayers.all.length === 0 ? (
                      <div className="py-2 text-center text-[11px] text-slate-500">No players loaded in this round.</div>
                    ) : (
                      (
                        [
                          ['Counter-Terrorists', voiceRosterPlayers.ct, true],
                          ['Terrorists', voiceRosterPlayers.t, false]
                        ] as const
                      ).map(([teamLabel, list, isCt]) => {
                        if (list.length === 0) return null;
                        const sideExcluded = (isCt && voiceSideFilter === 't') || (!isCt && voiceSideFilter === 'ct');
                        return (
                          <div key={teamLabel} className="space-y-1">
                            <div className={`text-[10px] font-bold uppercase tracking-wider ${isCt ? 'text-sky-400' : 'text-amber-400'}`}>
                              {teamLabel}
                            </div>
                            {list.map((p) => {
                              const isMuted = mutedSpeakers.has(p.steamId);
                              return (
                                <div
                                  key={p.steamId}
                                  className={`flex items-center justify-between gap-1.5 rounded-md px-2 py-1 text-[11px] ${
                                    isMuted || sideExcluded ? 'bg-slate-950/40 opacity-55' : 'bg-slate-950/80'
                                  }`}
                                >
                                  <span className={`min-w-0 truncate ${isMuted ? 'text-slate-400 line-through' : 'text-slate-100'}`}>
                                    {p.name}
                                  </span>
                                  <div className="flex shrink-0 items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => soloSpeaker(p.steamId, p.side)}
                                      title={`Solo ${p.name}`}
                                      className="rounded bg-slate-800 px-1.5 py-0.5 text-[9.5px] font-bold text-slate-300 hover:bg-sky-500 hover:text-slate-950"
                                    >
                                      S
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => toggleMuteSpeaker(p.steamId)}
                                      title={isMuted ? `Unmute ${p.name}` : `Mute ${p.name}`}
                                      className={`rounded p-1 transition ${
                                        isMuted ? 'bg-red-500/20 text-red-400' : 'bg-slate-800 text-slate-300 hover:text-white'
                                      }`}
                                    >
                                      {isMuted ? <VolumeX className="h-3 w-3" /> : <Volume2 className="h-3 w-3" />}
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Layers Popover */}
            <div className="relative">
              <button
                onClick={() => {
                  setShowLayers((l) => !l);
                  setShowVoiceMixer(false);
                }}
                className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-slate-200 hover:bg-slate-700"
              >
                <Layers className="h-3.5 w-3.5" /> Layers
              </button>
              {showLayers && (
                <div className="absolute bottom-9 right-0 z-30 w-48 space-y-1.5 rounded-xl border border-slate-700 bg-slate-900 p-3 text-xs shadow-2xl">
                  {([
                    ['utility', 'Utility'],
                    ['cones', 'Vision Cones'],
                    ['trails', 'Movement Trails'],
                    ['names', 'Player Names'],
                    ['autoAdvance', 'Auto-Next Round'],
                    ['skipFreeze', 'Skip Freeze Time'],
                    ...(mapMeta?.lowerZThreshold ? [['lowerFloor', 'Lower Floor']] : [])
                  ] as [keyof typeof layers, string][]).map(([k, lbl]) => (
                    <label key={k} className="flex cursor-pointer items-center gap-2 text-slate-200">
                      <input
                        type="checkbox"
                        checked={layers[k]}
                        onChange={(e) => setLayers((prev) => ({ ...prev, [k]: e.target.checked }))}
                      />
                      {lbl}
                    </label>
                  ))}
                </div>
              )}
            </div>

            <button
              onClick={resetView}
              className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 font-mono text-slate-200 hover:bg-slate-700"
              title="Reset Zoom & Pan (R)"
            >
              <RotateCcw className="h-3 w-3" /> {zoom.toFixed(2)}x
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function ToolBtn({ active, onClick, title, children }: { active?: boolean; onClick: () => void; title: string; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      title={title}
      className={`rounded-md p-1.5 transition ${
        active ? 'bg-sky-500 text-slate-950' : 'bg-slate-800/90 text-slate-200 hover:bg-slate-700'
      }`}
    >
      {children}
    </button>
  );
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function computeRadarBounds(img: HTMLImageElement) {
  const def = { left: 0, top: 0, width: 1024, height: 1024, midX: 512, midY: 512 };
  try {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d');
    if (!ctx) return def;
    ctx.drawImage(img, 0, 0, 256, 256);
    const data = ctx.getImageData(0, 0, 256, 256).data;
    let minX = 256, minY = 256, maxX = 0, maxY = 0;
    for (let y = 0; y < 256; y++) {
      for (let x = 0; x < 256; x++) {
        const i = (y * 256 + x) * 4;
        if (data[i + 3] > 20 && (data[i] > 18 || data[i + 1] > 18 || data[i + 2] > 24)) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX - minX < 32 || maxY - minY < 32) return def;
    const pad = 8;
    const left = Math.max(0, (minX - pad) * 4);
    const top = Math.max(0, (minY - pad) * 4);
    const right = Math.min(1024, (maxX + pad) * 4);
    const bottom = Math.min(1024, (maxY + pad) * 4);
    const width = Math.max(256, right - left);
    const height = Math.max(256, bottom - top);
    return { left, top, width, height, midX: left + width / 2, midY: top + height / 2 };
  } catch {
    return def;
  }
}

function findFirstMovementTick(round: ReplayRoundData): number {
  if (round.frames.length < 2) return round.startTick;
  const startPos = new Map(round.frames[0].players.map((p) => [p.steamId, [p.posX, p.posY]]));
  for (let i = 1; i < round.frames.length; i++) {
    for (const p of round.frames[i].players) {
      const sp = startPos.get(p.steamId);
      if (sp && (p.posX - sp[0]) ** 2 + (p.posY - sp[1]) ** 2 > 35 * 35) {
        return Math.max(round.startTick, round.frames[i].tick - 32);
      }
    }
  }
  return round.startTick;
}

function getInterpolatedPlayers(round: ReplayRoundData | null, tick: number): ReplayPlayerState[] {
  if (!round || round.frames.length === 0) return [];
  const frames = round.frames;
  if (tick <= frames[0].tick) return frames[0].players;
  if (tick >= frames[frames.length - 1].tick) return frames[frames.length - 1].players;

  let lo = 0;
  let hi = frames.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (frames[mid].tick < tick) lo = mid + 1;
    else hi = mid - 1;
  }
  const i1 = Math.max(1, Math.min(frames.length - 1, lo));
  const f0 = frames[i1 - 1];
  const f1 = frames[i1];
  const alpha = f1.tick === f0.tick ? 0 : (tick - f0.tick) / (f1.tick - f0.tick);
  const m1 = new Map(f1.players.map((p) => [p.steamId, p]));

  return f0.players.map((p0) => {
    const p1 = m1.get(p0.steamId);
    if (!p1) return p0;
    let dyaw = p1.yaw - p0.yaw;
    while (dyaw > 180) dyaw -= 360;
    while (dyaw < -180) dyaw += 360;

    // Snappy CS2 angular curve: micro-adjustments track smoothly, wide mouse flicks snap rapidly
    const absYaw = Math.abs(dyaw);
    let yawAlpha = alpha;
    if (absYaw > 65) {
      yawAlpha = Math.min(1, alpha * 2.8);
    } else if (absYaw > 18) {
      const inv = 1 - alpha;
      yawAlpha = 1 - inv * inv * inv;
    }

    // Only flash tracer briefly at shot onset instead of holding a solid beam across frames
    const briefFlash = (p0.isFiring && alpha < 0.32) || (!p0.isFiring && p1.isFiring && alpha > 0.78);

    return {
      ...p0,
      posX: p0.posX + (p1.posX - p0.posX) * alpha,
      posY: p0.posY + (p1.posY - p0.posY) * alpha,
      posZ: p0.posZ !== undefined && p1.posZ !== undefined ? p0.posZ + (p1.posZ - p0.posZ) * alpha : p0.posZ ?? p1.posZ,
      yaw: p0.yaw + dyaw * yawAlpha,
      health: alpha < 0.5 ? p0.health : p1.health,
      isAlive: p0.isAlive && (alpha < 0.5 || p1.isAlive),
      isFiring: briefFlash,
      activeWeapon: alpha < 0.5 ? p0.activeWeapon : p1.activeWeapon,
      utilityMask: alpha < 0.5 ? p0.utilityMask : p1.utilityMask
    };
  });
}
