import { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpDown,
  CheckSquare,
  FileText,
  Flame,
  LayoutGrid,
  Layers,
  List,
  Play,
  RotateCcw,
  Search,
  Share2,
  Square,
  Trash2,
  Trophy,
  X
} from 'lucide-react';
import {
  api,
  MapPoolStat,
  MatchCardSummary,
  OverviewMetrics,
  ParsedPlayerInfo,
  PlayerDetailedStats,
  radarImageUrl
} from '../api/client';
import { EmptyOnboarding, ErrorBanner, LoadingSkeleton } from '../components/PageFeedback';
import MatchDetailModal from '../components/MatchDetailModal';

interface Props {
  steamId: string;
  refreshKey: number;
  onOpenReplay: (matchId: number, round?: number, tick?: number) => void;
  onDataChanged: () => void;
  onImportClick?: () => void;
  onLoadSample?: () => void;
  onOpenSettings?: () => void;
}

type SortKey = 'newest' | 'oldest' | 'adr' | 'kd' | 'rating' | 'cs' | 'rounds';
type ViewMode = 'grid' | 'list';

interface MapTheme {
  glow: string;
  badge: string;
}

const MAP_THEMES: Record<string, MapTheme> = {
  de_mirage: { glow: 'from-amber-500/25 via-orange-500/10 to-transparent', badge: 'text-amber-300' },
  de_dust2: { glow: 'from-yellow-500/25 via-amber-500/10 to-transparent', badge: 'text-yellow-300' },
  de_inferno: { glow: 'from-orange-600/25 via-rose-500/10 to-transparent', badge: 'text-orange-300' },
  de_ancient: { glow: 'from-emerald-500/25 via-teal-600/10 to-transparent', badge: 'text-emerald-300' },
  de_anubis: { glow: 'from-teal-500/25 via-amber-500/10 to-transparent', badge: 'text-teal-300' },
  de_nuke: { glow: 'from-sky-500/25 via-cyan-500/10 to-transparent', badge: 'text-sky-300' },
  de_overpass: { glow: 'from-lime-500/20 via-slate-500/10 to-transparent', badge: 'text-lime-300' },
  de_train: { glow: 'from-indigo-500/25 via-blue-500/10 to-transparent', badge: 'text-indigo-300' },
  de_vertigo: { glow: 'from-cyan-400/25 via-sky-500/10 to-transparent', badge: 'text-cyan-300' }
};

const DEFAULT_MAP_THEME: MapTheme = {
  glow: 'from-sky-500/20 via-indigo-500/10 to-transparent',
  badge: 'text-sky-300'
};

function getMapTheme(mapName: string): MapTheme {
  return MAP_THEMES[mapName.trim().toLowerCase()] ?? DEFAULT_MAP_THEME;
}

function gradeStyles(grade: string): string {
  switch (grade) {
    case 'S':
      return 'border-amber-400/50 bg-amber-400/20 text-amber-200';
    case 'A':
      return 'border-emerald-400/50 bg-emerald-400/20 text-emerald-200';
    case 'B':
      return 'border-sky-400/50 bg-sky-400/20 text-sky-200';
    case 'C':
      return 'border-slate-500/50 bg-slate-600/25 text-slate-200';
    default:
      return 'border-rose-400/40 bg-rose-500/20 text-rose-200';
  }
}

export default function MatchesPage({
  steamId,
  refreshKey,
  onOpenReplay,
  onDataChanged,
  onImportClick,
  onLoadSample,
  onOpenSettings
}: Props) {
  const [cards, setCards] = useState<MatchCardSummary[] | null>(null);
  const [search, setSearch] = useState('');
  const [mapFilter, setMapFilter] = useState('all');
  const [resultFilter, setResultFilter] = useState<'all' | 'Win' | 'Loss'>('all');
  const [sortBy, setSortBy] = useState<SortKey>('newest');
  const [viewMode, setViewMode] = useState<ViewMode>('grid');
  const [failedMapImages, setFailedMapImages] = useState<Set<string>>(new Set());
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [aggPlayerId, setAggPlayerId] = useState<string>(steamId);
  const [aggData, setAggData] = useState<{
    matchCount: number;
    wins: number;
    losses: number;
    draws: number;
    metrics: OverviewMetrics;
    scoreboard: PlayerDetailedStats[];
    mapPool: MapPoolStat[];
    players: ParsedPlayerInfo[];
  } | null>(null);
  const [detailMatchId, setDetailMatchId] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    setAggPlayerId(steamId);
  }, [steamId]);

  useEffect(() => {
    setError('');
    api.matchCards(steamId)
      .then((d) => {
        setCards(d.cards);
        const valid = new Set(d.cards.map((c) => c.match.id));
        setSelectedIds((prev) => {
          const next = new Set(Array.from(prev).filter((id) => valid.has(id)));
          return next.size === prev.size ? prev : next;
        });
      })
      .catch((e) => setError(e?.message || 'Failed to load matches'));
  }, [steamId, refreshKey, reloadTick]);

  const selectedIdArray = useMemo(() => Array.from(selectedIds), [selectedIds]);

  useEffect(() => {
    if (selectedIdArray.length === 0) {
      setAggData(null);
      return;
    }
    api.multiMatchAnalytics(selectedIdArray, aggPlayerId)
      .then(setAggData)
      .catch(() => {});
  }, [selectedIdArray, aggPlayerId, refreshKey]);

  const availableMaps = useMemo(() => {
    if (!cards) return [];
    const mapCounts = new Map<string, { display: string; count: number }>();
    for (const c of cards) {
      const existing = mapCounts.get(c.match.mapName);
      if (existing) existing.count += 1;
      else mapCounts.set(c.match.mapName, { display: c.match.mapDisplayName, count: 1 });
    }
    return Array.from(mapCounts.entries()).sort((a, b) => b[1].count - a[1].count);
  }, [cards]);

  const visibleCards = useMemo(() => {
    if (!cards) return [];
    const q = search.trim().toLowerCase();
    const filtered = cards.filter((c) => {
      if (mapFilter !== 'all' && c.match.mapName !== mapFilter) return false;
      if (resultFilter !== 'all' && c.match.matchResult !== resultFilter) return false;
      if (q) {
        const hay = `${c.match.mapDisplayName} ${c.match.customNote} ${c.match.source} ${c.playerNames.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const sorted = [...filtered];
    sorted.sort((a, b) => {
      switch (sortBy) {
        case 'oldest':
          return new Date(a.match.playedAt).getTime() - new Date(b.match.playedAt).getTime();
        case 'adr':
          return b.adr - a.adr;
        case 'kd':
          return b.kdRatio - a.kdRatio;
        case 'rating':
          return b.hltvRating - a.hltvRating;
        case 'cs':
          return b.counterStrafePct - a.counterStrafePct;
        case 'rounds':
          return b.match.totalRounds - a.match.totalRounds;
        case 'newest':
        default:
          return new Date(b.match.playedAt).getTime() - new Date(a.match.playedAt).getTime();
      }
    });
    return sorted;
  }, [cards, mapFilter, resultFilter, search, sortBy]);

  const visibleSummary = useMemo(() => {
    if (visibleCards.length === 0) return null;
    let wins = 0;
    let losses = 0;
    let draws = 0;
    let sumAdr = 0;
    let sumKd = 0;
    let sumCs = 0;
    let sumRating = 0;
    for (const c of visibleCards) {
      if (c.match.matchResult === 'Win') wins += 1;
      else if (c.match.matchResult === 'Loss') losses += 1;
      else draws += 1;
      sumAdr += c.adr;
      sumKd += c.kdRatio;
      sumCs += c.counterStrafePct;
      sumRating += c.hltvRating;
    }
    const n = visibleCards.length;
    const winrate = n > 0 ? (wins / n) * 100 : 0;
    return {
      count: n,
      wins,
      losses,
      draws,
      winrate,
      avgAdr: sumAdr / n,
      avgKd: sumKd / n,
      avgCs: sumCs / n,
      avgRating: sumRating / n,
      recentForm: visibleCards.slice(0, 10)
    };
  }, [visibleCards]);

  const hasActiveFilters = search.trim() !== '' || mapFilter !== 'all' || resultFilter !== 'all';

  const resetFilters = () => {
    setSearch('');
    setMapFilter('all');
    setResultFilter('all');
  };

  const toggleSelect = (id: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAllVisible = () => {
    setSelectedIds(new Set(visibleCards.map((c) => c.match.id)));
  };

  const clearSelection = () => setSelectedIds(new Set());

  const handleBulkDelete = async () => {
    if (selectedIdArray.length === 0) return;
    if (!confirm(`Delete ${selectedIdArray.length} selected match(es) from this browser?`)) return;
    for (const id of selectedIdArray) {
      await api.deleteMatch(id);
    }
    setSelectedIds(new Set());
    onDataChanged();
  };

  const markMapImageFailed = (mapName: string) => {
    setFailedMapImages((prev) => {
      if (prev.has(mapName)) return prev;
      const next = new Set(prev);
      next.add(mapName);
      return next;
    });
  };

  if (error) return <ErrorBanner message={error} onRetry={() => setReloadTick((n) => n + 1)} />;
  if (!cards) return <LoadingSkeleton cards={6} />;

  if (cards.length === 0) {
    return (
      <EmptyOnboarding
        onImportClick={onImportClick}
        onLoadSample={onLoadSample}
        onOpenSettings={onOpenSettings}
      />
    );
  }

  const m = aggData?.metrics;

  return (
    <div className="space-y-4">
      {/* Filter, Sort & View Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-slate-800 bg-slate-900/70 p-3 backdrop-blur-sm">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search map, player, note..."
              className="w-44 rounded-lg border border-slate-700 bg-slate-950 py-1.5 pl-8 pr-7 text-xs text-white focus:border-sky-500 focus:outline-none sm:w-56"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-200"
                title="Clear search"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1">
            <button
              onClick={() => setMapFilter('all')}
              className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                mapFilter === 'all' ? 'bg-sky-500 text-slate-950 shadow-sm shadow-sky-500/30' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
              }`}
            >
              All ({cards.length})
            </button>
            {availableMaps.map(([mapName, info]) => (
              <button
                key={mapName}
                onClick={() => setMapFilter(mapName)}
                className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition ${
                  mapFilter === mapName ? 'bg-sky-500 font-semibold text-slate-950 shadow-sm shadow-sky-500/30' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                {info.display} <span className={mapFilter === mapName ? 'text-slate-900/80' : 'text-slate-500'}>({info.count})</span>
              </button>
            ))}
          </div>

          <div className="flex rounded-lg border border-slate-700 bg-slate-950 p-0.5 text-[11px] font-semibold">
            {(['all', 'Win', 'Loss'] as const).map((rf) => (
              <button
                key={rf}
                onClick={() => setResultFilter(rf)}
                className={`rounded px-2 py-0.5 transition ${
                  resultFilter === rf
                    ? rf === 'Win' ? 'bg-emerald-500 text-slate-950' : rf === 'Loss' ? 'bg-red-500 text-white' : 'bg-sky-500 text-slate-950'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {rf === 'all' ? 'All' : `${rf}s`}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {/* Sort Selector */}
          <div className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1">
            <ArrowUpDown className="h-3 w-3 text-slate-400" />
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortKey)}
              className="bg-transparent text-[11px] font-medium text-slate-200 focus:outline-none"
              title="Sort matches"
            >
              <option value="newest" className="bg-slate-900">Newest</option>
              <option value="oldest" className="bg-slate-900">Oldest</option>
              <option value="rating" className="bg-slate-900">Best Rating</option>
              <option value="adr" className="bg-slate-900">Highest ADR</option>
              <option value="kd" className="bg-slate-900">Best K/D</option>
              <option value="cs" className="bg-slate-900">Best Counter-Strafe</option>
              <option value="rounds" className="bg-slate-900">Most Rounds / OT</option>
            </select>
          </div>

          {/* Grid / List View Toggle */}
          <div className="flex rounded-lg border border-slate-700 bg-slate-950 p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              title="Card Grid View"
              className={`rounded p-1 transition ${
                viewMode === 'grid' ? 'bg-sky-500 text-slate-950' : 'text-slate-400 hover:text-white'
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              title="Compact Banner List View"
              className={`rounded p-1 transition ${
                viewMode === 'list' ? 'bg-sky-500 text-slate-950' : 'text-slate-400 hover:text-white'
              }`}
            >
              <List className="h-3.5 w-3.5" />
            </button>
          </div>

          <button
            onClick={selectedIds.size === visibleCards.length && visibleCards.length > 0 ? clearSelection : selectAllVisible}
            className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-[11px] font-medium text-slate-200 hover:bg-slate-700"
          >
            {selectedIds.size === visibleCards.length && visibleCards.length > 0 ? 'Unselect All' : `Select Visible (${visibleCards.length})`}
          </button>
          {selectedIds.size > 0 && (
            <>
              <button
                onClick={clearSelection}
                className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-[11px] text-slate-300 hover:text-white"
              >
                Clear ({selectedIds.size})
              </button>
              <button
                onClick={handleBulkDelete}
                className="flex items-center gap-1 rounded-lg border border-red-500/40 bg-red-500/15 px-2.5 py-1.5 text-[11px] font-semibold text-red-300 hover:bg-red-500/25"
              >
                <Trash2 className="h-3 w-3" /> Delete ({selectedIds.size})
              </button>
            </>
          )}
        </div>
      </div>

      {/* Live Filtered Summary & Recent Form Strip */}
      {visibleSummary && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800/90 bg-gradient-to-r from-slate-900/90 via-slate-900/70 to-slate-950/90 px-4 py-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                {hasActiveFilters ? 'Filtered' : 'History'}
              </span>
              <span className="rounded-md bg-slate-800/90 px-2 py-0.5 font-mono text-xs font-bold text-white">
                <span className="text-emerald-400">{visibleSummary.wins}W</span>
                <span className="mx-1 text-slate-500">-</span>
                <span className="text-rose-400">{visibleSummary.losses}L</span>
                {visibleSummary.draws > 0 && (
                  <>
                    <span className="mx-1 text-slate-500">-</span>
                    <span className="text-slate-300">{visibleSummary.draws}D</span>
                  </>
                )}
              </span>
              <span
                className={`font-mono text-xs font-bold ${
                  visibleSummary.winrate >= 55 ? 'text-emerald-400' : visibleSummary.winrate >= 45 ? 'text-sky-300' : 'text-rose-400'
                }`}
              >
                {visibleSummary.winrate.toFixed(0)}% WR
              </span>
            </div>

            <div className="hidden h-4 w-px bg-slate-800 sm:block" />

            <div className="flex flex-wrap items-center gap-3 font-mono text-[11px]">
              <span className="text-slate-400">
                Rating <b className="text-white">{visibleSummary.avgRating.toFixed(2)}</b>
              </span>
              <span className="text-slate-400">
                ADR <b className="text-sky-300">{visibleSummary.avgAdr.toFixed(1)}</b>
              </span>
              <span className="text-slate-400">
                K/D <b className="text-slate-100">{visibleSummary.avgKd.toFixed(2)}</b>
              </span>
              <span className="text-slate-400">
                CS <b className="text-emerald-400">{visibleSummary.avgCs.toFixed(0)}%</b>
              </span>
            </div>
          </div>

          {/* Recent Form Streak Pips */}
          <div className="flex items-center gap-1.5">
            <span className="text-[10.5px] font-medium uppercase tracking-wider text-slate-500">Form</span>
            <div className="flex items-center gap-1">
              {visibleSummary.recentForm.map((fc) => {
                const r = fc.match.matchResult;
                return (
                  <button
                    key={fc.match.id}
                    type="button"
                    onClick={() => setDetailMatchId(fc.match.id)}
                    title={`${fc.match.mapDisplayName} (${fc.match.scoreCt}-${fc.match.scoreT} ${r}) • ${fc.adr.toFixed(1)} ADR`}
                    className={`flex h-5 w-5 items-center justify-center rounded font-mono text-[10px] font-black transition hover:scale-110 ${
                      r === 'Win'
                        ? 'bg-emerald-500/25 text-emerald-300 ring-1 ring-emerald-500/40'
                        : r === 'Loss'
                          ? 'bg-rose-500/25 text-rose-300 ring-1 ring-rose-500/40'
                          : 'bg-slate-700/70 text-slate-300 ring-1 ring-slate-600'
                    }`}
                  >
                    {r === 'Win' ? 'W' : r === 'Loss' ? 'L' : 'D'}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Multi-Match Aggregated Analytics Panel */}
      {aggData && m && (
        <div className="space-y-3 rounded-2xl border border-sky-500/40 bg-slate-900/85 p-4 shadow-xl">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Layers className="h-4 w-4 text-sky-400" />
              <h2 className="text-sm font-bold text-white">
                Combined Stats ({aggData.matchCount} {aggData.matchCount === 1 ? 'Match' : 'Matches'} Selected)
              </h2>
              <span className="rounded bg-emerald-500/15 px-2 py-0.5 font-mono text-[11px] font-bold text-emerald-300">
                {aggData.wins}W-{aggData.losses}L{aggData.draws > 0 ? `-${aggData.draws}D` : ''}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <select
                value={aggPlayerId}
                onChange={(e) => setAggPlayerId(e.target.value)}
                className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-slate-100"
              >
                <option value="">All Players ({aggData.players.length})</option>
                {aggData.players.map((p) => (
                  <option key={p.steamId} value={p.steamId}>
                    {p.name} ({p.kills}K / {p.deaths}D)
                  </option>
                ))}
              </select>
              <button
                onClick={clearSelection}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
                title="Close multi-match comparison"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-6">
            <AggKpi
              label="Avg ADR"
              value={(m.adr ?? 0).toFixed(2)}
              sub={`${(m.kdRatio ?? 0).toFixed(2)} K/D (${m.totalKills ?? 0}/${m.totalDeaths ?? 0})`}
              color="text-sky-400"
            />
            <AggKpi
              label="KAST %"
              value={`${(m.kastPct ?? 0).toFixed(2)}%`}
              sub={`${m.kastRounds ?? 0}/${m.totalRounds ?? 0} rounds`}
              color="text-cyan-300"
            />
            <AggKpi
              label="Counter-Strafe"
              value={`${(m.counterStrafeAccuracyPct ?? 0).toFixed(2)}%`}
              sub={`${m.accurateFirstShots ?? 0}/${m.totalFirstShots ?? 0} first shots`}
              color="text-emerald-400"
            />
            <AggKpi
              label="Entry Winrate"
              value={`${(m.openingDuelWinratePct ?? 0).toFixed(2)}%`}
              sub={`${m.openingDuelWins ?? 0}/${m.openingDuelsTotal ?? 0} opening duels`}
              color="text-violet-400"
            />
            <AggKpi
              label="Overflick Rate"
              value={`${(m.overflickPct ?? 0).toFixed(2)}%`}
              sub={`${m.overflickCount ?? 0}/${m.flickTotal ?? 0} flicks • ${(m.avgPreAimErrorDeg ?? 0).toFixed(1)}° pre-aim`}
              color="text-amber-400"
            />
            <AggKpi
              label="Headshot %"
              value={`${(m.headshotPct ?? 0).toFixed(2)}%`}
              sub={`${m.headshotHits ?? 0}/${m.totalHits ?? 0} hits • ${m.clutchesWon ?? 0} clutches`}
              color="text-rose-400"
            />
          </div>

          {m.sideSplit && (m.sideSplit.ctDuels > 0 || m.sideSplit.tDuels > 0) && (
            <div className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
              <div className="flex items-center justify-between rounded-lg border border-sky-500/20 bg-sky-500/5 px-3 py-2">
                <span className="font-semibold text-sky-300">CT Duels</span>
                <span className="font-mono text-slate-200">
                  <b>{m.sideSplit.ctWinPct.toFixed(1)}%</b> ({m.sideSplit.ctWins}/{m.sideSplit.ctDuels}) • Open{' '}
                  {m.sideSplit.ctOpenWinPct.toFixed(1)}% ({m.sideSplit.ctOpenDuels})
                </span>
              </div>
              <div className="flex items-center justify-between rounded-lg border border-amber-500/20 bg-amber-500/5 px-3 py-2">
                <span className="font-semibold text-amber-300">T Duels</span>
                <span className="font-mono text-slate-200">
                  <b>{m.sideSplit.tWinPct.toFixed(1)}%</b> ({m.sideSplit.tWins}/{m.sideSplit.tDuels}) • Open{' '}
                  {m.sideSplit.tOpenWinPct.toFixed(1)}% ({m.sideSplit.tOpenDuels})
                </span>
              </div>
            </div>
          )}

          <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-950/70">
            <table className="w-full min-w-[680px] text-left text-xs">
              <thead className="border-b border-slate-800 bg-slate-900/90 text-[10.5px] text-slate-400">
                <tr>
                  <th className="px-3 py-2">Player (click to filter KPIs)</th>
                  <th className="px-2.5 py-2">Games</th>
                  <th className="px-2.5 py-2">Rating / HLTV</th>
                  <th className="px-2.5 py-2">K / A / D</th>
                  <th className="px-2.5 py-2">ADR</th>
                  <th className="px-2.5 py-2">KAST</th>
                  <th className="px-2.5 py-2">Entry</th>
                  <th className="px-2.5 py-2">Counter-Strafe</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {aggData.scoreboard.slice(0, 12).map((p) => {
                  const focused = aggPlayerId === p.steamId;
                  return (
                    <tr
                      key={p.steamId}
                      onClick={() => setAggPlayerId(focused ? '' : p.steamId)}
                      className={`cursor-pointer transition ${focused ? 'bg-sky-500/15' : 'hover:bg-slate-800/40'}`}
                    >
                      <td className="px-3 py-2 font-semibold text-white">
                        <div className="flex items-center gap-1.5">
                          {p.isMvp && <Trophy className="h-3 w-3 text-amber-400" />}
                          <span className="truncate">{p.playerName}</span>
                          <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[9.5px] text-slate-300">{p.roleBadge}</span>
                        </div>
                      </td>
                      <td className="px-2.5 py-2 font-mono text-slate-400">{p.matchesPlayed}</td>
                      <td className="px-2.5 py-2 font-mono">
                        <span className="font-bold text-sky-300">{p.score.toFixed(1)} {p.grade}</span>
                        {p.hltvRating !== undefined && (
                          <span className="ml-1.5 text-[10.5px] text-slate-400">({p.hltvRating.toFixed(2)})</span>
                        )}
                      </td>
                      <td className="px-2.5 py-2 font-mono text-slate-200">{p.kills}/{p.assists}/{p.deaths}</td>
                      <td className="px-2.5 py-2 font-mono font-bold text-slate-100">{p.adr.toFixed(1)}</td>
                      <td className="px-2.5 py-2 font-mono text-cyan-300">{p.kastPct.toFixed(1)}%</td>
                      <td className="px-2.5 py-2 font-mono">
                        <span className="text-emerald-400">{p.openingWins}</span>-
                        <span className="text-red-400">{p.openingLosses}</span>
                      </td>
                      <td className="px-2.5 py-2 font-mono text-emerald-400">
                        {p.counterStrafePct.toFixed(1)}% <span className="text-[10px] text-slate-500">({p.firstShots})</span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Match Cards — Grid or Compact Banner List */}
      <div
        className={
          viewMode === 'grid'
            ? 'grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3'
            : 'flex flex-col gap-2.5'
        }
      >
        {visibleCards.map((c) => {
          const mt = c.match;
          const isSelected = selectedIds.has(mt.id);
          const res = mt.matchResult || 'Unknown';
          const isWin = res === 'Win';
          const isLoss = res === 'Loss';
          const isOt = mt.totalRounds > 24;
          const theme = getMapTheme(mt.mapName);
          const showMapImage = !failedMapImages.has(mt.mapName);

          const resultStripe = isWin
            ? 'bg-emerald-400 shadow-[0_0_12px_rgba(52,211,153,0.6)]'
            : isLoss
              ? 'bg-rose-500 shadow-[0_0_12px_rgba(244,63,94,0.5)]'
              : 'bg-slate-400';

          const resultBadgeCls = isWin
            ? 'border-emerald-400/40 bg-emerald-500/20 text-emerald-300'
            : isLoss
              ? 'border-rose-400/40 bg-rose-500/20 text-rose-300'
              : 'border-slate-500/40 bg-slate-700/60 text-slate-200';

          if (viewMode === 'list') {
            return (
              <div
                key={mt.id}
                onClick={() => setDetailMatchId(mt.id)}
                className={`group relative cursor-pointer overflow-hidden rounded-xl border transition-all duration-200 ${
                  isSelected
                    ? 'border-sky-400 ring-2 ring-sky-500/40 shadow-lg shadow-sky-950/50'
                    : 'border-slate-800/90 hover:border-slate-600 hover:shadow-xl hover:shadow-slate-950/70'
                }`}
              >
                {/* Map Radar Background Layer */}
                <div className="pointer-events-none absolute inset-0 overflow-hidden bg-slate-950">
                  {showMapImage && (
                    <img
                      src={radarImageUrl(mt.mapName)}
                      alt=""
                      aria-hidden="true"
                      onError={() => markMapImageFailed(mt.mapName)}
                      className="h-full w-full scale-110 object-cover object-center opacity-40 saturate-125 transition-transform duration-500 group-hover:scale-120 group-hover:opacity-50"
                    />
                  )}
                  <div className={`absolute inset-0 bg-gradient-to-r ${theme.glow}`} />
                  <div className="absolute inset-0 bg-gradient-to-r from-slate-950/92 via-slate-950/75 to-slate-950/90" />
                </div>

                {/* Result Left Accent Bar */}
                <div className={`absolute bottom-0 left-0 top-0 w-1.5 ${resultStripe}`} />

                <div className="relative z-10 flex flex-wrap items-center justify-between gap-3 py-3 pl-4 pr-3.5">
                  {/* Left: Checkbox + Map + Date */}
                  <div className="flex min-w-[200px] items-center gap-3">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleSelect(mt.id);
                      }}
                      title={isSelected ? 'Unselect match' : 'Select match to compare averages'}
                      className="text-slate-300 transition hover:text-sky-400"
                    >
                      {isSelected ? (
                        <CheckSquare className="h-4.5 w-4.5 text-sky-400" />
                      ) : (
                        <Square className="h-4.5 w-4.5" />
                      )}
                    </button>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-base font-extrabold tracking-tight text-white drop-shadow">
                          {mt.mapDisplayName}
                        </span>
                        <span className="rounded border border-white/10 bg-slate-900/80 px-1.5 py-0.5 text-[10px] font-medium text-slate-300 backdrop-blur-sm">
                          {mt.source}
                        </span>
                        {isOt && (
                          <span className="rounded border border-amber-400/40 bg-amber-500/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-300">
                            OT
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-300/80">
                        {mt.playedAtLocalText} • {mt.totalRounds} rnds
                        {c.mvpName && <> • MVP <b className="text-slate-100">{c.mvpName}</b></>}
                      </div>
                    </div>
                  </div>

                  {/* Center: Hero Score */}
                  <div className="flex items-center gap-2.5">
                    <div className="flex items-baseline gap-1.5 font-mono text-2xl font-black leading-none tracking-tight tabular-nums drop-shadow sm:text-3xl">
                      <span className={isWin ? 'text-emerald-300' : isLoss ? 'text-white' : 'text-slate-100'}>
                        {mt.scoreCt}
                      </span>
                      <span className="text-lg font-bold text-slate-500">:</span>
                      <span className={isLoss ? 'text-rose-300' : 'text-slate-200'}>
                        {mt.scoreT}
                      </span>
                    </div>
                    <span className={`rounded-md border px-2 py-0.5 font-mono text-[10px] font-black uppercase tracking-wider ${resultBadgeCls}`}>
                      {isWin ? 'WIN' : isLoss ? 'LOSS' : 'DRAW'}
                    </span>
                  </div>

                  {/* Middle-Right: Compact Telemetry */}
                  <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
                    <span className={`rounded-md border px-2 py-1 text-[11px] font-bold ${gradeStyles(c.grade)}`}>
                      {c.hltvRating.toFixed(2)} <span className="opacity-80">{c.grade}</span>
                    </span>
                    <div className="rounded-md border border-white/10 bg-slate-950/75 px-2.5 py-1 backdrop-blur-sm">
                      <span className="text-[10px] text-slate-400">K/A/D </span>
                      <span className="font-bold text-white">{c.kills}/{c.assists}/{c.deaths}</span>
                    </div>
                    <div className="rounded-md border border-white/10 bg-slate-950/75 px-2.5 py-1 backdrop-blur-sm">
                      <span className="text-[10px] text-slate-400">ADR </span>
                      <span className="font-bold text-sky-300">{c.adr.toFixed(1)}</span>
                    </div>
                    <div className="hidden rounded-md border border-white/10 bg-slate-950/75 px-2.5 py-1 backdrop-blur-sm lg:block">
                      <span className="text-[10px] text-slate-400">CS </span>
                      <span className="font-bold text-emerald-400">{c.counterStrafePct.toFixed(0)}%</span>
                    </div>
                  </div>

                  {/* Far Right: Actions */}
                  <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                    <button
                      onClick={() => setDetailMatchId(mt.id)}
                      className="flex items-center gap-1 rounded-lg border border-white/10 bg-slate-900/85 px-2.5 py-1.5 text-[11px] font-semibold text-slate-100 backdrop-blur-sm transition hover:bg-slate-800"
                      title="View full match stats"
                    >
                      <FileText className="h-3.5 w-3.5 text-sky-400" /> Stats
                    </button>
                    <button
                      onClick={() => onOpenReplay(mt.id)}
                      className="flex items-center gap-1 rounded-lg border border-sky-400/30 bg-sky-500/20 px-2.5 py-1.5 text-[11px] font-semibold text-sky-200 backdrop-blur-sm transition hover:bg-sky-500/35"
                      title="Open in 2D Replay"
                    >
                      <Play className="h-3.5 w-3.5" /> Replay
                    </button>
                    <button
                      onClick={() => api.exportMatchShare(mt.id, mt.mapName)}
                      className="rounded-lg border border-white/10 bg-slate-900/80 p-1.5 text-slate-300 backdrop-blur-sm transition hover:bg-slate-800 hover:text-emerald-300"
                      title="Share match (.strafelab.json)"
                    >
                      <Share2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          }

          return (
            <div
              key={mt.id}
              onClick={() => setDetailMatchId(mt.id)}
              className={`group relative flex cursor-pointer flex-col justify-between overflow-hidden rounded-2xl border transition-all duration-200 ${
                isSelected
                  ? 'border-sky-400 ring-2 ring-sky-500/40 shadow-xl shadow-sky-950/50'
                  : 'border-slate-800/90 hover:-translate-y-0.5 hover:border-slate-600 hover:shadow-2xl hover:shadow-slate-950/80'
              }`}
            >
              {/* Full-Bleed Map Radar Background */}
              <div className="pointer-events-none absolute inset-0 overflow-hidden bg-slate-950">
                {showMapImage && (
                  <img
                    src={radarImageUrl(mt.mapName)}
                    alt=""
                    aria-hidden="true"
                    onError={() => markMapImageFailed(mt.mapName)}
                    className="h-full w-full scale-105 object-cover object-center opacity-45 saturate-125 transition-transform duration-500 ease-out group-hover:scale-115 group-hover:opacity-55"
                  />
                )}
                {/* Map-themed subtle atmospheric glow */}
                <div className={`absolute inset-0 bg-gradient-to-br ${theme.glow}`} />
                {/* Dark readability scrim */}
                <div className="absolute inset-0 bg-gradient-to-b from-slate-950/80 via-slate-950/65 to-slate-950/92" />
              </div>

              {/* Left Result Accent Stripe */}
              <div className={`absolute bottom-0 left-0 top-0 z-10 w-1.5 ${resultStripe}`} />

              {/* Foreground Card Content */}
              <div className="relative z-10 flex flex-1 flex-col justify-between p-4 pl-5">
                <div>
                  {/* Top Row: Select + Map Info (Left) & HERO SCORE (Right) */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-start gap-2.5">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleSelect(mt.id);
                        }}
                        title={isSelected ? 'Unselect match' : 'Select match to compare averages'}
                        className="mt-1 shrink-0 text-slate-300 transition hover:text-sky-400"
                      >
                        {isSelected ? (
                          <CheckSquare className="h-4.5 w-4.5 text-sky-400" />
                        ) : (
                          <Square className="h-4.5 w-4.5" />
                        )}
                      </button>

                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <h3 className="truncate text-lg font-extrabold tracking-tight text-white drop-shadow">
                            {mt.mapDisplayName}
                          </h3>
                          <span className="rounded-md border border-white/10 bg-slate-900/80 px-1.5 py-0.5 text-[10px] font-semibold text-slate-200 backdrop-blur-sm">
                            {mt.source}
                          </span>
                          {isOt && (
                            <span className="rounded-md border border-amber-400/40 bg-amber-500/20 px-1.5 py-0.5 font-mono text-[10px] font-black text-amber-300">
                              OT
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 text-[11px] font-medium text-slate-300/85 drop-shadow-sm">
                          {mt.playedAtLocalText} • {mt.totalRounds} rnds
                        </div>
                      </div>
                    </div>

                    {/* HERO SCORE BLOCK */}
                    <div className="shrink-0 text-right">
                      <div className="flex items-baseline justify-end gap-1.5 font-mono text-3xl font-black leading-none tracking-tight tabular-nums drop-shadow-md sm:text-[34px]">
                        <span className={isWin ? 'text-emerald-300' : 'text-white'}>
                          {mt.scoreCt}
                        </span>
                        <span className="text-xl font-bold text-slate-400/80">-</span>
                        <span className={isLoss ? 'text-rose-300' : 'text-slate-200'}>
                          {mt.scoreT}
                        </span>
                      </div>
                      <div className="mt-1.5 flex items-center justify-end gap-1">
                        <span
                          className={`inline-flex items-center rounded-md border px-2 py-0.5 font-mono text-[10px] font-black uppercase tracking-wider backdrop-blur-sm ${resultBadgeCls}`}
                        >
                          {isWin ? 'WIN' : isLoss ? 'LOSS' : 'DRAW'}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Performance Summary Strip: Rating Grade, K/A/D, HS%, Clutches */}
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2 backdrop-blur-md">
                    <div className="flex items-center gap-2">
                      <span
                        className={`rounded-md border px-1.5 py-0.5 font-mono text-[11px] font-black ${gradeStyles(c.grade)}`}
                        title="HLTV-style Match Rating & Grade"
                      >
                        {c.hltvRating.toFixed(2)} {c.grade}
                      </span>
                      <span className="font-mono text-xs font-bold text-white">
                        {c.kills}
                        <span className="text-slate-500"> / </span>
                        {c.assists}
                        <span className="text-slate-500"> / </span>
                        {c.deaths}
                      </span>
                      <span className="text-[10px] font-medium text-slate-400">K/A/D</span>
                    </div>

                    <div className="flex items-center gap-2 font-mono text-[11px]">
                      <span className="text-slate-300" title="Headshot percentage">
                        <span className="text-rose-300 font-bold">{c.headshotPct.toFixed(0)}%</span> HS
                      </span>
                      {c.clutchesWon > 0 && (
                        <span
                          className="flex items-center gap-0.5 rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-300"
                          title="Clutches won"
                        >
                          <Flame className="h-3 w-3" /> {c.clutchesWon}
                        </span>
                      )}
                    </div>
                  </div>

                  {mt.customNote && (
                    <div className="mt-2 truncate rounded-lg border border-sky-400/20 bg-slate-950/75 px-2.5 py-1.5 text-[11px] italic text-sky-200 backdrop-blur-sm">
                      &ldquo;{mt.customNote}&rdquo;
                    </div>
                  )}

                  {/* 4 Frosted-Glass KPI Tiles with Benchmark Progress Bars */}
                  <div className="mt-3 grid grid-cols-4 gap-1.5 text-center">
                    <CardStatTile
                      label="ADR"
                      value={c.adr.toFixed(1)}
                      sub={`${c.kdRatio.toFixed(2)} KD`}
                      valueColor={c.adr >= 85 ? 'text-emerald-300' : c.adr >= 70 ? 'text-sky-300' : 'text-amber-300'}
                      barColor={c.adr >= 85 ? 'bg-emerald-400' : c.adr >= 70 ? 'bg-sky-400' : 'bg-amber-400'}
                      barPct={Math.min(100, (c.adr / 115) * 100)}
                    />
                    <CardStatTile
                      label="KAST"
                      value={`${c.kastPct.toFixed(0)}%`}
                      sub={`${c.kastRounds}/${c.totalRounds}`}
                      valueColor={c.kastPct >= 74 ? 'text-emerald-300' : 'text-cyan-300'}
                      barColor={c.kastPct >= 74 ? 'bg-emerald-400' : 'bg-cyan-400'}
                      barPct={Math.min(100, c.kastPct)}
                    />
                    <CardStatTile
                      label="CS %"
                      value={`${c.counterStrafePct.toFixed(0)}%`}
                      sub={`${c.accurateFirstShots}/${c.totalFirstShots}`}
                      valueColor={c.counterStrafePct >= 82 ? 'text-emerald-300' : c.counterStrafePct >= 70 ? 'text-sky-300' : 'text-amber-300'}
                      barColor={c.counterStrafePct >= 82 ? 'bg-emerald-400' : c.counterStrafePct >= 70 ? 'bg-sky-400' : 'bg-amber-400'}
                      barPct={Math.min(100, c.counterStrafePct)}
                    />
                    <CardStatTile
                      label="Entry"
                      value={`${c.openingWinPct.toFixed(0)}%`}
                      sub={`${c.openingWins}/${c.openingDuels}`}
                      valueColor={c.openingWinPct >= 55 ? 'text-violet-300' : 'text-slate-200'}
                      barColor="bg-violet-400"
                      barPct={Math.min(100, c.openingWinPct)}
                    />
                  </div>
                </div>

                {/* Card Footer Actions */}
                <div className="mt-3.5 flex items-center justify-between border-t border-white/10 pt-2.5 text-[11px]">
                  <span className="flex min-w-0 items-center gap-1.5 truncate text-slate-300">
                    {c.mvpName ? (
                      <>
                        <Trophy className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                        <span className="truncate">
                          <span className="text-slate-400">MVP</span> <b className="text-white">{c.mvpName}</b>
                        </span>
                      </>
                    ) : (
                      `${c.playerCount} players`
                    )}
                  </span>

                  <div className="flex shrink-0 items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                    <button
                      onClick={() => setDetailMatchId(mt.id)}
                      className="flex items-center gap-1 rounded-lg border border-white/10 bg-slate-900/85 px-2.5 py-1 font-semibold text-slate-100 backdrop-blur-sm transition hover:bg-slate-800"
                      title="View full match stats"
                    >
                      <FileText className="h-3 w-3 text-sky-400" /> Stats
                    </button>
                    <button
                      onClick={() => onOpenReplay(mt.id)}
                      className="flex items-center gap-1 rounded-lg border border-sky-400/30 bg-sky-500/20 px-2.5 py-1 font-semibold text-sky-200 backdrop-blur-sm transition hover:bg-sky-500/35"
                      title="Open in 2D Replay"
                    >
                      <Play className="h-3 w-3" /> Replay
                    </button>
                    <button
                      onClick={() => api.exportMatchShare(mt.id, mt.mapName)}
                      className="rounded-lg border border-white/10 bg-slate-900/80 p-1 text-slate-300 backdrop-blur-sm transition hover:bg-slate-800 hover:text-emerald-300"
                      title="Share match (.strafelab.json)"
                    >
                      <Share2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {visibleCards.length === 0 && (
        <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-slate-800 bg-slate-900/60 py-12 text-center text-xs text-slate-400">
          <div>No matches match your current search or filter.</div>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 font-semibold text-sky-300 transition hover:bg-sky-500/25"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Reset Filters
            </button>
          )}
        </div>
      )}

      {detailMatchId !== null && (
        <MatchDetailModal
          matchId={detailMatchId}
          onClose={() => setDetailMatchId(null)}
          onOpenReplay={onOpenReplay}
        />
      )}
    </div>
  );
}

function CardStatTile({
  label,
  value,
  sub,
  valueColor,
  barColor,
  barPct
}: {
  label: string;
  value: string;
  sub: string;
  valueColor: string;
  barColor: string;
  barPct: number;
}) {
  return (
    <div className="relative overflow-hidden rounded-lg border border-white/10 bg-slate-950/75 px-1.5 pb-2.5 pt-2 backdrop-blur-md">
      <div className="text-[9.5px] font-semibold uppercase tracking-wider text-slate-400">{label}</div>
      <div className={`mt-0.5 font-mono text-sm font-extrabold leading-tight ${valueColor}`}>{value}</div>
      <div className="mt-0.5 truncate font-mono text-[9px] text-slate-400">{sub}</div>
      <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-slate-800/80">
        <div
          className={`h-full transition-all duration-300 ${barColor}`}
          style={{ width: `${Math.max(4, Math.min(100, barPct))}%` }}
        />
      </div>
    </div>
  );
}

function AggKpi({ label, value, sub, color }: { label: string; value: string; sub: string; color: string }) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3">
      <div className="text-[10.5px] font-medium text-slate-400">{label}</div>
      <div className={`mt-0.5 font-mono text-xl font-bold ${color}`}>{value}</div>
      <div className="mt-0.5 truncate text-[10px] text-slate-400">{sub}</div>
    </div>
  );
}
