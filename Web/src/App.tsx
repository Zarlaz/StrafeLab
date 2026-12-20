import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Coins,
  Crosshair,
  Database,
  Flame,
  LayoutDashboard,
  Layers,
  Loader2,
  Map as MapIcon,
  Menu,
  Play,
  Settings,
  ShieldCheck,
  Star,
  Upload,
  Users,
  X,
  XCircle
} from 'lucide-react';
import { api, ParsedPlayerInfo } from './api/client';
import { DEMO_FILE_ACCEPT, isSupportedDemoFileName } from './utils/demoArchive';
import { LoadingSkeleton } from './components/PageFeedback';

const OverviewPage = lazy(() => import('./pages/OverviewPage'));
const MatchesPage = lazy(() => import('./pages/MatchesPage'));
const ReplayPage = lazy(() => import('./pages/ReplayPage'));
const PlayersPage = lazy(() => import('./pages/PlayersPage'));
const MechanicsPage = lazy(() => import('./pages/MechanicsPage'));
const HabitLabPage = lazy(() => import('./pages/HabitLabPage'));
const EconomyPage = lazy(() => import('./pages/EconomyPage'));
const RadarPage = lazy(() => import('./pages/RadarPage'));
const SettingsPage = lazy(() => import('./pages/SettingsPage'));

export type NavTab = 'overview' | 'matches' | 'replay' | 'players' | 'mechanics' | 'habits' | 'economy' | 'radar' | 'settings';

export interface ReplayTarget {
  matchId: number;
  round?: number;
  tick?: number;
}

interface QueueItem {
  id: string;
  name: string;
  status: 'queued' | 'parsing' | 'done' | 'error';
  progressPct?: number;
  durationSec?: string;
  detail?: string;
}

const VALID_TABS: NavTab[] = ['overview', 'matches', 'replay', 'players', 'mechanics', 'habits', 'economy', 'radar', 'settings'];

function parseHashState(): {
  tab: NavTab;
  steamId?: string;
  timeframe?: string;
  replayTarget: ReplayTarget | null;
  playersMatchId?: number;
} {
  const raw = window.location.hash.replace(/^#\/?/, '');
  const [tabPart, queryPart] = raw.split('?');
  const tab = VALID_TABS.includes(tabPart as NavTab) ? (tabPart as NavTab) : 'overview';
  const params = new URLSearchParams(queryPart || '');
  const steamId = params.get('steamId') ?? undefined;
  const timeframe = params.get('tf') ?? undefined;
  const match = params.get('match') ? Number(params.get('match')) : undefined;
  const round = params.get('round') ? Number(params.get('round')) : undefined;
  const tick = params.get('tick') ? Number(params.get('tick')) : undefined;

  return {
    tab,
    steamId,
    timeframe,
    replayTarget: tab === 'replay' && match ? { matchId: match, round, tick } : null,
    playersMatchId: tab === 'players' && match ? match : undefined
  };
}

class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || 'Unexpected UI error' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex h-dvh w-screen items-center justify-center bg-slate-950 p-6 text-slate-100">
          <div className="max-w-md space-y-4 rounded-2xl border border-red-500/40 bg-slate-900 p-6 shadow-2xl">
            <div className="text-lg font-bold text-red-400">Something went wrong</div>
            <div className="rounded-lg bg-slate-950 p-3 font-mono text-xs text-slate-300">
              {this.state.message}
            </div>
            <button
              onClick={() => window.location.reload()}
              className="rounded-lg bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400"
            >
              Reload App
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function AppShell() {
  const initial = parseHashState();
  const [tab, setTab] = useState<NavTab>(initial.tab);
  const [steamId, setSteamId] = useState<string>(initial.steamId ?? '');
  const [primarySteamId, setPrimarySteamId] = useState<string>('');
  const [timeframe, setTimeframe] = useState<string>(initial.timeframe ?? 'all');
  const [players, setPlayers] = useState<ParsedPlayerInfo[]>([]);
  const [refreshKey, setRefreshKey] = useState(0);
  const [statusMsg, setStatusMsg] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const [decodeVoiceAudio, setDecodeVoiceAudio] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const [uploadQueue, setUploadQueue] = useState<QueueItem[]>([]);
  const [batchDurationSec, setBatchDurationSec] = useState<string>('');
  const [showQueue, setShowQueue] = useState(false);

  const [replayTarget, setReplayTarget] = useState<ReplayTarget | null>(initial.replayTarget);
  const [playersMatchId, setPlayersMatchId] = useState<number | undefined>(initial.playersMatchId);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const triggerRefresh = useCallback(() => setRefreshKey((k) => k + 1), []);

  // Prevent browser default navigation when dropping files anywhere
  useEffect(() => {
    const onDragOver = (e: DragEvent) => {
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    };
    const onDrop = (e: DragEvent) => e.preventDefault();
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('drop', onDrop);
    };
  }, []);

  // Auto-load PrimarySteamId on boot
  useEffect(() => {
    api.settings().then((s) => {
      if (s.steamId) {
        setPrimarySteamId(s.steamId);
        if (!initial.steamId) setSteamId(s.steamId);
      }
    }).catch(() => {});
  }, []);

  // Sync URL hash with navigation & filters
  useEffect(() => {
    const params = new URLSearchParams();
    if (steamId) params.set('steamId', steamId);
    if (timeframe && timeframe !== 'all') params.set('tf', timeframe);
    if (tab === 'replay' && replayTarget?.matchId) {
      params.set('match', String(replayTarget.matchId));
      if (replayTarget.round) params.set('round', String(replayTarget.round));
      if (replayTarget.tick) params.set('tick', String(Math.round(replayTarget.tick)));
    } else if (tab === 'players' && playersMatchId) {
      params.set('match', String(playersMatchId));
    }
    const qs = params.toString();
    const nextHash = `#${tab}${qs ? `?${qs}` : ''}`;
    if (window.location.hash !== nextHash) {
      window.history.replaceState(null, '', nextHash);
    }
  }, [tab, steamId, timeframe, replayTarget, playersMatchId]);

  // Listen for browser back/forward hash changes
  useEffect(() => {
    const onHash = () => {
      const parsed = parseHashState();
      setTab(parsed.tab);
      if (parsed.steamId !== undefined) setSteamId(parsed.steamId);
      if (parsed.timeframe !== undefined) setTimeframe(parsed.timeframe);
      if (parsed.replayTarget) setReplayTarget(parsed.replayTarget);
      if (parsed.playersMatchId !== undefined) setPlayersMatchId(parsed.playersMatchId);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  // Subscribe to WASM live parse progress
  useEffect(() => {
    return api.onParseProgress((data) => {
      setUploadQueue((prev) =>
        prev.map((x) =>
          x.name === data.fileName && x.status === 'parsing'
            ? { ...x, progressPct: data.progressPct, detail: data.stage }
            : x
        )
      );
    });
  }, []);

  useEffect(() => {
    api.overview('', 'all')
      .then((d) => setPlayers(d.players))
      .catch(() => {});
  }, [refreshKey]);

  const handleLoadSample = async () => {
    setBusy(true);
    setMobileDrawerOpen(false);
    setStatusMsg('Loading 5v5 squad sample matches...');
    try {
      const res = await api.loadSampleData();
      setStatusMsg(`Loaded ${res.loaded} sample matches`);
      triggerRefresh();
    } catch (e: any) {
      setStatusMsg(`Error: ${e.message}`);
    } finally {
      setBusy(false);
    }
  };

  const handleUploadDemos = async (fileList: FileList | File[]) => {
    setMobileDrawerOpen(false);
    const allFiles = Array.from(fileList);
    const jsonFiles = allFiles.filter((f) => f.name.toLowerCase().endsWith('.json'));
    if (jsonFiles.length > 0) {
      setBusy(true);
      try {
        let totalM = 0;
        let totalS = 0;
        for (const jf of jsonFiles) {
          const res = await api.importBackup(jf);
          totalM += res.matches;
          totalS += res.strats;
        }
        setStatusMsg(`Imported ${totalM} shared match(es) & ${totalS} strat(s)!`);
        triggerRefresh();
      } catch (e: any) {
        setStatusMsg(`Import error: ${e?.message || 'Invalid share file'}`);
      } finally {
        setBusy(false);
      }
      if (allFiles.length === jsonFiles.length) return;
    }

    const demFiles = allFiles.filter((f) => isSupportedDemoFileName(f.name));
    if (demFiles.length === 0) {
      setStatusMsg('Please select one or more .dem, .dem.zst, .dem.gz, or .strafelab.json files.');
      return;
    }

    const items: QueueItem[] = demFiles.map((f, i) => ({
      id: `${Date.now()}_${i}_${f.name}`,
      name: f.name,
      status: 'queued',
      progressPct: 0
    }));

    setUploadQueue(items);
    setBatchDurationSec('');
    setShowQueue(true);
    setBusy(true);

    const batchStart = performance.now();
    let doneCount = 0;
    for (let i = 0; i < demFiles.length; i++) {
      const file = demFiles[i];
      const itemId = items[i].id;
      setStatusMsg(`Parsing ${i + 1}/${demFiles.length}: ${file.name}...`);
      setUploadQueue((q) => q.map((x) => (x.id === itemId ? { ...x, status: 'parsing', progressPct: 2 } : x)));

      const fileStart = performance.now();
      try {
        const res = await api.uploadDemo(file, decodeVoiceAudio);
        const elapsedSec = ((performance.now() - fileStart) / 1000).toFixed(2);
        doneCount++;
        setUploadQueue((q) =>
          q.map((x) =>
            x.id === itemId
              ? {
                  ...x,
                  status: 'done',
                  progressPct: 100,
                  durationSec: `${elapsedSec}s`,
                  detail: `${res.mapName} (${res.score}) • Parsed & imported in ${elapsedSec}s`
                }
              : x
          )
        );
        triggerRefresh();
      } catch (e: any) {
        const elapsedSec = ((performance.now() - fileStart) / 1000).toFixed(2);
        setUploadQueue((q) =>
          q.map((x) =>
            x.id === itemId
              ? { ...x, status: 'error', durationSec: `${elapsedSec}s`, detail: e?.message || 'Parse failed' }
              : x
          )
        );
      }
    }

    const totalSec = ((performance.now() - batchStart) / 1000).toFixed(2);
    setBatchDurationSec(`${totalSec}s`);
    setStatusMsg(`Imported ${doneCount}/${demFiles.length} demo(s) in ${totalSec}s`);
    setBusy(false);
  };

  const openReplay = useCallback((matchId: number, round?: number, tick?: number) => {
    setReplayTarget({ matchId, round, tick });
    setTab('replay');
  }, []);

  const openScoreboard = useCallback((matchId: number) => {
    setPlayersMatchId(matchId);
    setTab('players');
  }, []);

  const selectPlayerGlobally = useCallback((sid: string) => {
    setSteamId(sid);
    setTab('overview');
  }, []);

  const navItems: { id: NavTab; label: string; shortLabel: string; icon: any }[] = [
    { id: 'overview', label: 'Overview', shortLabel: 'Overview', icon: LayoutDashboard },
    { id: 'matches', label: 'Matches', shortLabel: 'Matches', icon: Layers },
    { id: 'replay', label: '2D Replay', shortLabel: 'Replay', icon: Play },
    { id: 'players', label: 'Squad & Players', shortLabel: 'Squad', icon: Users },
    { id: 'mechanics', label: 'Mechanics', shortLabel: 'Aim/CS', icon: Crosshair },
    { id: 'habits', label: 'Habit Lab', shortLabel: 'Habits', icon: Flame },
    { id: 'economy', label: 'Economy', shortLabel: 'Econ', icon: Coins },
    { id: 'radar', label: 'Radar & Duels', shortLabel: 'Radar', icon: MapIcon },
    { id: 'settings', label: 'Settings', shortLabel: 'Settings', icon: Settings }
  ];

  const currentTabTitle = navItems.find((n) => n.id === tab)?.label ?? tab;

  // Quick Squad Pills: put PrimarySteamId first if known, followed by top players
  const quickSquad = React.useMemo(() => {
    const ordered = [...players];
    if (primarySteamId) {
      ordered.sort((a, b) => (a.steamId === primarySteamId ? -1 : b.steamId === primarySteamId ? 1 : 0));
    }
    return ordered.slice(0, 6);
  }, [players, primarySteamId]);

  const showFilterBar =
    tab === 'overview' ||
    tab === 'matches' ||
    tab === 'mechanics' ||
    tab === 'habits' ||
    tab === 'economy' ||
    tab === 'radar';

  const sidebarActionBlock = (
    <div className="space-y-2 border-t border-slate-800/80 p-3">
      <div
        className="flex w-full items-center justify-between rounded-md bg-emerald-500/10 px-2.5 py-1.5 text-[11px] font-medium text-emerald-300"
        title="100% client-side: demos parse locally in your browser via WebAssembly and stay in IndexedDB"
      >
        <span className="flex items-center gap-1.5">
          <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
          Local Browser Mode
        </span>
        <span className="font-mono text-[10px]">WASM</span>
      </div>

      <button
        disabled={busy}
        onClick={() => fileInputRef.current?.click()}
        className="flex w-full items-center justify-center gap-2 rounded-lg bg-sky-500 px-3 py-2 text-xs font-semibold text-slate-950 transition hover:bg-sky-400 disabled:opacity-50"
        title="Select .dem, Faceit .dem.zst, or .dem.gz files (or drag-and-drop onto the window)"
      >
        <Upload className="h-3.5 w-3.5" />
        Import .dem / .zst
      </button>
      <label
        className="flex cursor-pointer items-center gap-2 px-1 text-[11px] text-slate-400 hover:text-slate-200"
        title="Enable to decode Faceit/community voice comms to .wav (slower in browser)"
      >
        <input
          type="checkbox"
          checked={decodeVoiceAudio}
          onChange={(e) => setDecodeVoiceAudio(e.target.checked)}
          className="accent-sky-500"
        />
        Decode Voice Audio (slower)
      </label>
      <button
        disabled={busy}
        onClick={handleLoadSample}
        className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-2 text-xs font-medium text-slate-200 transition hover:bg-slate-700/80 disabled:opacity-50"
      >
        <Database className="h-3.5 w-3.5" />
        Load Sample Data
      </button>
      {statusMsg && (
        <div className="rounded-md bg-slate-800/90 px-2.5 py-1.5 text-[11px] text-sky-300">
          {statusMsg}
        </div>
      )}
    </div>
  );

  return (
    <div
      className="relative flex h-dvh w-screen flex-col overflow-hidden bg-slate-950 text-slate-100 lg:flex-row"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setIsDraggingFiles(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDraggingFiles(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setIsDraggingFiles(false);
        if (e.dataTransfer.files?.length) {
          handleUploadDemos(e.dataTransfer.files);
        }
      }}
    >
      {/* Hidden Global File Input */}
      <input
        ref={fileInputRef}
        type="file"
        accept={DEMO_FILE_ACCEPT}
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) handleUploadDemos(e.target.files);
          e.target.value = '';
        }}
      />

      {/* Window-Wide Drag & Drop Overlay */}
      {isDraggingFiles && (
        <div
          onDragLeave={() => setIsDraggingFiles(false)}
          className="pointer-events-none absolute inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm"
        >
          <div className="flex flex-col items-center gap-3 rounded-2xl border-2 border-dashed border-sky-400 bg-slate-900/90 px-8 py-8 text-center shadow-2xl sm:px-12 sm:py-10">
            <Upload className="h-10 w-10 text-sky-400" />
            <div className="text-base font-bold text-white sm:text-lg">Drop CS2 .dem / .dem.zst Files Anywhere</div>
            <div className="text-xs text-slate-400">Auto-extracted &amp; parsed 100% locally in your browser — zero uploads.</div>
          </div>
        </div>
      )}

      {/* Mobile / Tablet Top Navbar (< lg) */}
      <div className="flex shrink-0 items-center justify-between border-b border-slate-800/80 bg-slate-900/90 px-3.5 py-2.5 lg:hidden">
        <div className="flex items-center gap-2.5">
          <button
            onClick={() => setMobileDrawerOpen(true)}
            className="rounded-lg border border-slate-800 bg-slate-950 p-1.5 text-slate-200 hover:bg-slate-800"
            aria-label="Open menu"
          >
            <Menu className="h-4 w-4" />
          </button>
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-sky-500 to-indigo-600">
            <Activity className="h-4 w-4 text-white" />
          </div>
          <div>
            <div className="text-xs font-bold leading-tight text-white">StrafeLab</div>
            <div className="text-[10px] text-sky-300">{currentTabTitle}</div>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            disabled={busy}
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-1.5 rounded-lg bg-sky-500 px-2.5 py-1.5 text-[11px] font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
          >
            <Upload className="h-3.5 w-3.5" />
            Import
          </button>
          <button
            onClick={() => setTab('settings')}
            className={`rounded-lg p-1.5 ${tab === 'settings' ? 'bg-sky-500/20 text-sky-300' : 'text-slate-400 hover:bg-slate-800 hover:text-white'}`}
            aria-label="Settings"
          >
            <Settings className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Mobile Slide-Over Drawer */}
      {mobileDrawerOpen && (
        <div
          className="fixed inset-0 z-50 flex bg-slate-950/75 backdrop-blur-xs lg:hidden"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileDrawerOpen(false);
          }}
        >
          <div className="flex h-full w-64 flex-col border-r border-slate-800 bg-slate-900 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3.5">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-sky-500 to-indigo-600">
                  <Activity className="h-4 w-4 text-white" />
                </div>
                <div>
                  <div className="text-sm font-bold text-white">StrafeLab</div>
                  <div className="text-[10px] text-slate-400">CS2 Demo &amp; Squad Studio</div>
                </div>
              </div>
              <button onClick={() => setMobileDrawerOpen(false)} className="rounded-lg p-1 text-slate-400 hover:text-white">
                <X className="h-4 w-4" />
              </button>
            </div>

            <nav className="flex-1 space-y-1 overflow-y-auto p-2.5">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = tab === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => {
                      setTab(item.id);
                      setMobileDrawerOpen(false);
                    }}
                    className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition ${
                      active
                        ? 'bg-sky-500/15 text-sky-300 ring-1 ring-sky-500/30'
                        : 'text-slate-400 hover:bg-slate-800/70 hover:text-slate-100'
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    {item.label}
                  </button>
                );
              })}
            </nav>

            {sidebarActionBlock}
          </div>
        </div>
      )}

      {/* Desktop Sidebar (lg+) */}
      <aside className="hidden w-56 shrink-0 flex-col border-r border-slate-800/80 bg-slate-900/70 lg:flex">
        <div className="flex items-center gap-2.5 border-b border-slate-800/80 px-4 py-4">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-gradient-to-br from-sky-500 to-indigo-600 shadow-lg shadow-sky-500/20">
            <Activity className="h-5 w-5 text-white" />
          </div>
          <div>
            <div className="text-sm font-bold tracking-tight text-white">StrafeLab</div>
            <div className="text-[11px] text-slate-400">CS2 Squad &amp; Replay Studio</div>
          </div>
        </div>

        <nav className="flex-1 space-y-1 p-2.5">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setTab(item.id)}
                className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition ${
                  active
                    ? 'bg-sky-500/15 text-sky-300 ring-1 ring-sky-500/30'
                    : 'text-slate-400 hover:bg-slate-800/70 hover:text-slate-100'
                }`}
              >
                <Icon className="h-4 w-4" />
                {item.label}
              </button>
            );
          })}
        </nav>

        {sidebarActionBlock}
      </aside>

      {/* Main Content */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {tab !== 'replay' && (
          <header className="shrink-0 border-b border-slate-800/80 bg-slate-900/40 px-3.5 py-2 sm:px-6 sm:py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex w-full items-center justify-between lg:w-auto">
                <h1 className="hidden text-lg font-semibold text-white lg:block">{currentTabTitle}</h1>
                {showFilterBar && (
                  <button
                    onClick={() => setMobileFiltersOpen((v) => !v)}
                    className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-slate-200 lg:hidden"
                  >
                    <span>
                      {steamId
                        ? players.find((p) => p.steamId === steamId)?.name ?? 'Player'
                        : 'All Squad'}
                      {' • '}
                      {timeframe === 'all' ? 'All Time' : timeframe}
                    </span>
                    <span className="text-sky-400">{mobileFiltersOpen ? '▲' : '▼'}</span>
                  </button>
                )}
              </div>

              {showFilterBar && (
                <div className={`${mobileFiltersOpen ? 'flex' : 'hidden'} w-full flex-wrap items-center justify-between gap-2 lg:flex lg:w-auto lg:justify-end`}>
                  {/* Quick 1-Tap Squad / Teammate Switcher Pills */}
                  {quickSquad.length > 0 && (
                    <div className="flex max-w-full items-center gap-1 overflow-x-auto py-0.5">
                      <button
                        onClick={() => setSteamId('')}
                        className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                          steamId === ''
                            ? 'bg-sky-500 text-slate-950'
                            : 'bg-slate-800/80 text-slate-300 hover:bg-slate-800 hover:text-white'
                        }`}
                      >
                        All Squad
                      </button>
                      {quickSquad.map((p) => {
                        const active = steamId === p.steamId;
                        const isMe = primarySteamId === p.steamId;
                        return (
                          <button
                            key={p.steamId}
                            onClick={() => setSteamId(p.steamId)}
                            className={`flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium transition ${
                              active
                                ? 'bg-sky-500 font-semibold text-slate-950'
                                : 'bg-slate-800/80 text-slate-300 hover:bg-slate-800 hover:text-white'
                            }`}
                          >
                            {isMe && <Star className="h-2.5 w-2.5 fill-current" />}
                            <span className="max-w-24 truncate">{p.name}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  <div className="flex items-center gap-2">
                    <select
                      value={steamId}
                      onChange={(e) => setSteamId(e.target.value)}
                      className="max-w-44 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-200 focus:border-sky-500 focus:outline-none sm:max-w-none"
                    >
                      <option value="">All Players ({players.length})</option>
                      {players.map((p) => (
                        <option key={p.steamId} value={p.steamId}>
                          {p.name} ({p.kills}K / {p.deaths}D)
                        </option>
                      ))}
                    </select>

                    <select
                      value={timeframe}
                      onChange={(e) => setTimeframe(e.target.value)}
                      className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-200 focus:border-sky-500 focus:outline-none"
                    >
                      <option value="all">All Time</option>
                      <option value="last5">Last 5</option>
                      <option value="last10">Last 10</option>
                      <option value="last7days">7 Days</option>
                      <option value="last30days">30 Days</option>
                    </select>
                  </div>
                </div>
              )}
            </div>
          </header>
        )}

        <main className={`min-h-0 flex-1 ${tab === 'replay' ? 'overflow-hidden' : 'overflow-y-auto p-3.5 sm:p-6'}`}>
          <Suspense fallback={<div className="p-4"><LoadingSkeleton cards={4} /></div>}>
          {tab === 'overview' && (
            <OverviewPage
              steamId={steamId}
              timeframe={timeframe}
              refreshKey={refreshKey}
              onOpenReplay={openReplay}
              onOpenScoreboard={openScoreboard}
              onSelectPlayer={(sid) => setSteamId(sid)}
              onDataChanged={triggerRefresh}
              onImportClick={() => fileInputRef.current?.click()}
              onLoadSample={handleLoadSample}
              onOpenSettings={() => setTab('settings')}
            />
          )}
          {tab === 'matches' && (
            <MatchesPage
              steamId={steamId}
              refreshKey={refreshKey}
              onOpenReplay={openReplay}
              onDataChanged={triggerRefresh}
              onImportClick={() => fileInputRef.current?.click()}
              onLoadSample={handleLoadSample}
              onOpenSettings={() => setTab('settings')}
            />
          )}
          {tab === 'replay' && (
            <ReplayPage
              refreshKey={refreshKey}
              initialTarget={replayTarget}
              onTargetChange={setReplayTarget}
            />
          )}
          {tab === 'players' && (
            <PlayersPage
              refreshKey={refreshKey}
              initialMatchId={playersMatchId}
              onSelectPlayer={selectPlayerGlobally}
            />
          )}
          {tab === 'mechanics' && (
            <MechanicsPage
              steamId={steamId}
              timeframe={timeframe}
              refreshKey={refreshKey}
              onOpenReplay={openReplay}
            />
          )}
          {tab === 'habits' && (
            <HabitLabPage steamId={steamId} timeframe={timeframe} refreshKey={refreshKey} onOpenReplay={openReplay} />
          )}
          {tab === 'economy' && (
            <EconomyPage steamId={steamId} timeframe={timeframe} refreshKey={refreshKey} onOpenReplay={openReplay} />
          )}
          {tab === 'radar' && <RadarPage steamId={steamId} refreshKey={refreshKey} onOpenReplay={openReplay} />}
          {tab === 'settings' && (
            <SettingsPage
              players={players}
              onDataChanged={triggerRefresh}
              onImportDemos={(files) => handleUploadDemos(files)}
              onPrimarySteamIdChanged={(sid) => {
                setPrimarySteamId(sid);
                if (sid) setSteamId(sid);
                triggerRefresh();
              }}
            />
          )}
          </Suspense>
        </main>

        {/* Thumb-Friendly Mobile Bottom Tab Bar (< lg) */}
        <nav className="flex shrink-0 items-center justify-around border-t border-slate-800/90 bg-slate-900/95 px-1 py-1.5 lg:hidden">
          {navItems.slice(0, 6).map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setTab(item.id)}
                className={`flex flex-col items-center gap-0.5 rounded-lg px-2 py-1 text-[10px] font-medium transition ${
                  active ? 'text-sky-400' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon className="h-4 w-4" />
                <span>{item.shortLabel}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Live Multi-Demo Batch Import Progress Drawer */}
      {showQueue && uploadQueue.length > 0 && (
        <div className="fixed bottom-16 right-3 z-40 w-[calc(100vw-1.5rem)] max-w-80 rounded-xl border border-slate-700 bg-slate-900/95 p-3 shadow-2xl backdrop-blur lg:bottom-4 lg:right-4">
          <div className="mb-2 flex items-center justify-between text-xs font-semibold text-white">
            <span>
              Demo Import Queue ({uploadQueue.filter((x) => x.status === 'done').length}/{uploadQueue.length}
              {batchDurationSec ? ` • ${batchDurationSec}` : ''})
            </span>
            {!busy && (
              <button onClick={() => setShowQueue(false)} className="text-slate-400 hover:text-white">
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <div className="max-h-52 space-y-1.5 overflow-y-auto text-[11px]">
            {uploadQueue.map((item) => (
              <div key={item.id} className="rounded-lg bg-slate-950/80 px-2.5 py-1.5">
                <div className="flex items-start gap-2">
                  {item.status === 'parsing' && <Loader2 className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin text-sky-400" />}
                  {item.status === 'done' && <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />}
                  {item.status === 'error' && <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-400" />}
                  {item.status === 'queued' && <div className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full bg-slate-600" />}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-medium text-slate-200">{item.name}</span>
                      {item.status === 'parsing' && item.progressPct !== undefined && (
                        <span className="font-mono text-[10px] text-sky-300">{item.progressPct.toFixed(2)}%</span>
                      )}
                      {item.status === 'done' && item.durationSec && (
                        <span className="shrink-0 rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
                          {item.durationSec}
                        </span>
                      )}
                    </div>
                    {item.detail && <div className="truncate text-[10px] text-slate-400">{item.detail}</div>}
                  </div>
                </div>
                {item.status === 'parsing' && (
                  <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-slate-800">
                    <div
                      className="h-full bg-sky-500 transition-all duration-200"
                      style={{ width: `${Math.min(100, Math.max(4, item.progressPct ?? 4))}%` }}
                    />
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppShell />
    </ErrorBoundary>
  );
}
