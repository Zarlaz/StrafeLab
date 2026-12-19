import { useEffect, useMemo, useState } from 'react';
import {
  CheckSquare,
  FileText,
  Layers,
  Play,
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
  PlayerDetailedStats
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
        // Prune selectedIds that no longer exist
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
    const seen = new Map<string, string>();
    for (const c of cards) {
      seen.set(c.match.mapName, c.match.mapDisplayName);
    }
    return Array.from(seen.entries());
  }, [cards]);

  const visibleCards = useMemo(() => {
    if (!cards) return [];
    const q = search.trim().toLowerCase();
    return cards.filter((c) => {
      if (mapFilter !== 'all' && c.match.mapName !== mapFilter) return false;
      if (resultFilter !== 'all' && c.match.matchResult !== resultFilter) return false;
      if (q) {
        const hay = `${c.match.mapDisplayName} ${c.match.customNote} ${c.match.source} ${c.playerNames.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [cards, mapFilter, resultFilter, search]);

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
      {/* Filter & Multi-Select Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-slate-800 bg-slate-900/60 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search map, player, note..."
              className="w-48 rounded-lg border border-slate-700 bg-slate-950 py-1.5 pl-8 pr-2.5 text-xs text-white focus:border-sky-500 focus:outline-none sm:w-56"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1">
            <button
              onClick={() => setMapFilter('all')}
              className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                mapFilter === 'all' ? 'bg-sky-500 text-slate-950' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
              }`}
            >
              All ({cards.length})
            </button>
            {availableMaps.map(([mapName, display]) => (
              <button
                key={mapName}
                onClick={() => setMapFilter(mapName)}
                className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition ${
                  mapFilter === mapName ? 'bg-sky-500 font-semibold text-slate-950' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                {display}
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

        <div className="flex items-center gap-2 text-xs">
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

      {/* Multi-Match Aggregated Analytics Panel */}
      {aggData && m && (
        <div className="space-y-3 rounded-2xl border border-sky-500/40 bg-slate-900/80 p-4 shadow-xl">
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

          {/* 6 KPI Cards with X/Y Sample-Size Fractions */}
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

          {/* CT vs T Side Split Strip */}
          {m.sideSplit && (m.sideSplit.ctDuels > 0 || m.sideSplit.tDuels > 0) && (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 text-xs">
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

          {/* Per-Player Scoreboard for Selected Matches */}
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

      {/* Match Cards Grid */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
        {visibleCards.map((c) => {
          const mt = c.match;
          const isSelected = selectedIds.has(mt.id);
          const res = mt.matchResult || 'Unknown';
          return (
            <div
              key={mt.id}
              onClick={() => setDetailMatchId(mt.id)}
              className={`group flex cursor-pointer flex-col justify-between rounded-xl border p-4 transition ${
                isSelected
                  ? 'border-sky-500 bg-sky-500/10 ring-1 ring-sky-500/40'
                  : 'border-slate-800 bg-slate-900/60 hover:border-slate-700 hover:bg-slate-900'
              }`}
            >
              <div>
                {/* Card Header */}
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleSelect(mt.id);
                      }}
                      title={isSelected ? 'Unselect match' : 'Select match to compare averages'}
                      className="mt-0.5 text-slate-400 hover:text-sky-400"
                    >
                      {isSelected ? (
                        <CheckSquare className="h-4.5 w-4.5 text-sky-400" />
                      ) : (
                        <Square className="h-4.5 w-4.5" />
                      )}
                    </button>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold text-white">{mt.mapDisplayName}</span>
                        <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300">{mt.source}</span>
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-400">
                        {mt.playedAtLocalText} • {mt.totalRounds} rnds
                      </div>
                    </div>
                  </div>

                  <div className="text-right">
                    <span
                      className={`inline-block rounded px-2 py-0.5 font-mono text-xs font-bold ${
                        res === 'Win'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : res === 'Loss'
                            ? 'bg-red-500/20 text-red-300'
                            : 'bg-slate-700 text-slate-300'
                      }`}
                    >
                      {mt.scoreCt} - {mt.scoreT} {res === 'Win' ? 'W' : res === 'Loss' ? 'L' : 'D'}
                    </span>
                  </div>
                </div>

                {mt.customNote && (
                  <div className="mt-2 truncate rounded bg-slate-950/70 px-2 py-1 text-[11px] italic text-sky-300">
                    &ldquo;{mt.customNote}&rdquo;
                  </div>
                )}

                {/* Quick Overview Stats with X/Y Context */}
                <div className="mt-3 grid grid-cols-4 gap-1.5 text-center">
                  <div className="rounded-lg bg-slate-950/70 px-1.5 py-2">
                    <div className="text-[9.5px] text-slate-400">ADR</div>
                    <div className="font-mono text-xs font-bold text-sky-300">{c.adr.toFixed(1)}</div>
                    <div className="text-[9px] text-slate-500">{c.kdRatio.toFixed(2)} KD</div>
                  </div>
                  <div className="rounded-lg bg-slate-950/70 px-1.5 py-2">
                    <div className="text-[9.5px] text-slate-400">KAST</div>
                    <div className="font-mono text-xs font-bold text-cyan-300">{c.kastPct.toFixed(0)}%</div>
                    <div className="text-[9px] text-slate-500">{c.kastRounds}/{c.totalRounds}</div>
                  </div>
                  <div className="rounded-lg bg-slate-950/70 px-1.5 py-2">
                    <div className="text-[9.5px] text-slate-400">CS %</div>
                    <div className="font-mono text-xs font-bold text-emerald-400">{c.counterStrafePct.toFixed(0)}%</div>
                    <div className="text-[9px] text-slate-500">{c.accurateFirstShots}/{c.totalFirstShots}</div>
                  </div>
                  <div className="rounded-lg bg-slate-950/70 px-1.5 py-2">
                    <div className="text-[9.5px] text-slate-400">Entry</div>
                    <div className="font-mono text-xs font-bold text-violet-300">{c.openingWinPct.toFixed(0)}%</div>
                    <div className="text-[9px] text-slate-500">{c.openingWins}/{c.openingDuels}</div>
                  </div>
                </div>
              </div>

              {/* Card Footer Actions */}
              <div className="mt-3 flex items-center justify-between border-t border-slate-800/80 pt-2.5 text-[11px]">
                <span className="truncate text-slate-400">
                  {c.mvpName ? <>MVP: <b className="text-slate-200">{c.mvpName}</b></> : `${c.playerCount} players`}
                </span>
                <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                  <button
                    onClick={() => setDetailMatchId(mt.id)}
                    className="flex items-center gap-1 rounded bg-slate-800 px-2 py-1 font-medium text-slate-200 hover:bg-slate-700"
                    title="View full match stats"
                  >
                    <FileText className="h-3 w-3 text-sky-400" /> Stats
                  </button>
                  <button
                    onClick={() => onOpenReplay(mt.id)}
                    className="flex items-center gap-1 rounded bg-sky-500/15 px-2 py-1 font-medium text-sky-300 hover:bg-sky-500/25"
                    title="Open in 2D Replay"
                  >
                    <Play className="h-3 w-3" /> Replay
                  </button>
                  <button
                    onClick={() => api.exportMatchShare(mt.id, mt.mapName)}
                    className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-emerald-300"
                    title="Share match (.strafelab.json)"
                  >
                    <Share2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {visibleCards.length === 0 && (
        <div className="rounded-xl border border-slate-800 bg-slate-900/50 py-10 text-center text-xs text-slate-400">
          No matches match your current search or filter.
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

function AggKpi({ label, value, sub, color }: { label: string; value: string; sub: string; color: string }) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3">
      <div className="text-[10.5px] font-medium text-slate-400">{label}</div>
      <div className={`mt-0.5 font-mono text-xl font-bold ${color}`}>{value}</div>
      <div className="mt-0.5 truncate text-[10px] text-slate-400">{sub}</div>
    </div>
  );
}
