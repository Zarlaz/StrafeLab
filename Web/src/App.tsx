import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Crosshair,
  Database,
  Flame,
  LayoutDashboard,
  Loader2,
  Map as MapIcon,
  Play,
  Settings,
  ShieldCheck,
  Upload,
  Users,
  X,
  XCircle
} from 'lucide-react';
import { api, ParsedPlayerInfo } from './api/client';
import OverviewPage from './pages/OverviewPage';
import ReplayPage from './pages/ReplayPage';
import PlayersPage from './pages/PlayersPage';
import MechanicsPage from './pages/MechanicsPage';
import HabitLabPage from './pages/HabitLabPage';
import RadarPage from './pages/RadarPage';
import SettingsPage from './pages/SettingsPage';

export type NavTab = 'overview' | 'replay' | 'players' | 'mechanics' | 'habits' | 'radar' | 'settings';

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
  detail?: string;
}

const VALID_TABS: NavTab[] = ['overview', 'replay', 'players', 'mechanics', 'habits', 'radar', 'settings'];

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
        <div className="flex h-screen w-screen items-center justify-center bg-slate-950 p-6 text-slate-100">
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
  const [timeframe, setTimeframe] = useState<string>(initial.timeframe ?? 'all');
  const [players, setPlayers] = useState<ParsedPlayerInfo[]>([]);
  const [refreshKey, setRefreshKey] = useState(0);
  const [statusMsg, setStatusMsg] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const [decodeVoiceAudio, setDecodeVoiceAudio] = useState(false);

  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const [uploadQueue, setUploadQueue] = useState<QueueItem[]>([]);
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
      if (!initial.steamId && s.steamId) {
        setSteamId(s.steamId);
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

  // Subscribe to WASM Web Worker live parse progress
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
    setStatusMsg('Loading sample matches...');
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
    const demFiles = Array.from(fileList).filter((f) => f.name.toLowerCase().endsWith('.dem'));
    if (demFiles.length === 0) {
      setStatusMsg('Please select one or more .dem files.');
      return;
    }

    const items: QueueItem[] = demFiles.map((f, i) => ({
      id: `${Date.now()}_${i}_${f.name}`,
      name: f.name,
      status: 'queued',
      progressPct: 0
    }));

    setUploadQueue(items);
    setShowQueue(true);
    setBusy(true);

    let doneCount = 0;
    for (let i = 0; i < demFiles.length; i++) {
      const file = demFiles[i];
      const itemId = items[i].id;
      setStatusMsg(`Parsing ${i + 1}/${demFiles.length}: ${file.name}...`);
      setUploadQueue((q) => q.map((x) => (x.id === itemId ? { ...x, status: 'parsing', progressPct: 2 } : x)));

      try {
        const res = await api.uploadDemo(file, decodeVoiceAudio);
        doneCount++;
        setUploadQueue((q) =>
          q.map((x) =>
            x.id === itemId
              ? {
                  ...x,
                  status: 'done',
                  progressPct: 100,
                  detail: `${res.mapName} (${res.score}) • ${res.chatMessages} chat, ${res.voiceSegments} voice`
                }
              : x
          )
        );
        triggerRefresh();
      } catch (e: any) {
        setUploadQueue((q) =>
          q.map((x) => (x.id === itemId ? { ...x, status: 'error', detail: e?.message || 'Parse failed' } : x))
        );
      }
    }

    setStatusMsg(`Imported ${doneCount}/${demFiles.length} demo(s)`);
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

  const navItems: { id: NavTab; label: string; icon: any }[] = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'replay', label: '2D Replay', icon: Play },
    { id: 'players', label: 'Players', icon: Users },
    { id: 'mechanics', label: 'Mechanics', icon: Crosshair },
    { id: 'habits', label: 'Habit Lab', icon: Flame },
    { id: 'radar', label: 'Radar', icon: MapIcon },
    { id: 'settings', label: 'Settings', icon: Settings }
  ];

  return (
    <div
      className="relative flex h-screen w-screen overflow-hidden bg-slate-950 text-slate-100"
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
      {/* Window-Wide Drag & Drop Overlay */}
      {isDraggingFiles && (
        <div
          onDragLeave={() => setIsDraggingFiles(false)}
          className="pointer-events-none absolute inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm"
        >
          <div className="flex flex-col items-center gap-3 rounded-2xl border-2 border-dashed border-sky-400 bg-slate-900/90 px-12 py-10 text-center shadow-2xl">
            <Upload className="h-10 w-10 text-sky-400" />
            <div className="text-lg font-bold text-white">Drop CS2 .dem Files Anywhere</div>
            <div className="text-xs text-slate-400">You can drop multiple demos at once — they will parse sequentially with live progress.</div>
          </div>
        </div>
      )}

      {/* Sidebar */}
      <aside className="flex w-56 shrink-0 flex-col border-r border-slate-800/80 bg-slate-900/70">
        <div className="flex items-center gap-2.5 border-b border-slate-800/80 px-4 py-4">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-gradient-to-br from-sky-500 to-indigo-600 shadow-lg shadow-sky-500/20">
            <Activity className="h-5 w-5 text-white" />
          </div>
          <div>
            <div className="text-sm font-bold tracking-tight text-white">StrafeLab</div>
            <div className="text-[11px] text-slate-400">CS2 Demo &amp; Replay Studio</div>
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

          <input
            ref={fileInputRef}
            type="file"
            accept=".dem"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files?.length) handleUploadDemos(e.target.files);
              e.target.value = '';
            }}
          />
          <button
            disabled={busy}
            onClick={() => fileInputRef.current?.click()}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-sky-500 px-3 py-2 text-xs font-semibold text-slate-950 transition hover:bg-sky-400 disabled:opacity-50"
            title="Select one or multiple .dem files (or drag-and-drop onto the window)"
          >
            <Upload className="h-3.5 w-3.5" />
            Import .dem Files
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
      </aside>

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        {tab !== 'replay' && (
          <header className="flex items-center justify-between border-b border-slate-800/80 bg-slate-900/40 px-6 py-3">
            <h1 className="text-lg font-semibold capitalize text-white">
              {tab === 'habits' ? 'Habit Lab' : tab}
            </h1>
            <div className="flex items-center gap-3">
              <select
                value={steamId}
                onChange={(e) => setSteamId(e.target.value)}
                className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-200 focus:border-sky-500 focus:outline-none"
              >
                <option value="">All Players</option>
                {players.map((p) => (
                  <option key={p.steamId} value={p.steamId}>
                    {p.name} ({p.kills}K / {p.deaths}D)
                  </option>
                ))}
              </select>

              <select
                value={timeframe}
                onChange={(e) => setTimeframe(e.target.value)}
                className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-200 focus:border-sky-500 focus:outline-none"
              >
                <option value="all">All Time</option>
                <option value="last5">Last 5 Matches</option>
                <option value="last10">Last 10 Matches</option>
                <option value="last7days">Last 7 Days</option>
                <option value="last30days">Last 30 Days</option>
              </select>
            </div>
          </header>
        )}

        <main className={`min-h-0 flex-1 ${tab === 'replay' ? 'overflow-hidden' : 'overflow-y-auto p-6'}`}>
          {tab === 'overview' && (
            <OverviewPage
              steamId={steamId}
              timeframe={timeframe}
              refreshKey={refreshKey}
              onOpenReplay={openReplay}
              onOpenScoreboard={openScoreboard}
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
          {tab === 'habits' && <HabitLabPage steamId={steamId} timeframe={timeframe} refreshKey={refreshKey} />}
          {tab === 'radar' && <RadarPage steamId={steamId} refreshKey={refreshKey} onOpenReplay={openReplay} />}
          {tab === 'settings' && (
            <SettingsPage
              players={players}
              onDataChanged={triggerRefresh}
              onImportDemos={(files) => handleUploadDemos(files)}
              onPrimarySteamIdChanged={(sid) => {
                if (sid) setSteamId(sid);
                triggerRefresh();
              }}
            />
          )}
        </main>
      </div>

      {/* Live Multi-Demo Batch Import Progress Drawer */}
      {showQueue && uploadQueue.length > 0 && (
        <div className="fixed bottom-4 right-4 z-40 w-80 rounded-xl border border-slate-700 bg-slate-900/95 p-3 shadow-2xl backdrop-blur">
          <div className="mb-2 flex items-center justify-between text-xs font-semibold text-white">
            <span>Demo Import Queue ({uploadQueue.filter((x) => x.status === 'done').length}/{uploadQueue.length})</span>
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
                        <span className="font-mono text-[10px] text-sky-300">{item.progressPct.toFixed(0)}%</span>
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
