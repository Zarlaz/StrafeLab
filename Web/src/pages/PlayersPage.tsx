import { useEffect, useState } from 'react';
import { Download, Filter, HelpCircle, Search, Trophy } from 'lucide-react';
import {
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip
} from 'recharts';
import { api, MatchRecord, PlayerDetailedStats, SquadChemistry, StatDefinition } from '../api/client';
import { ErrorBanner, LoadingSkeleton } from '../components/PageFeedback';
import { CHART_TOOLTIP_PROPS } from '../components/chartTheme';

interface Props {
  refreshKey: number;
  initialMatchId?: number;
  onSelectPlayer?: (steamId: string) => void;
}

export default function PlayersPage({ refreshKey, initialMatchId, onSelectPlayer }: Props) {
  const [matches, setMatches] = useState<MatchRecord[]>([]);
  const [matchId, setMatchId] = useState<number | undefined>(initialMatchId);
  const [rows, setRows] = useState<PlayerDetailedStats[] | null>(null);
  const [chemistry, setChemistry] = useState<SquadChemistry>({ tradeDuos: [], flashDuos: [] });
  const [sortBy, setSortBy] = useState<keyof PlayerDetailedStats>('score');
  const [showGlossary, setShowGlossary] = useState(false);
  const [glossary, setGlossary] = useState<StatDefinition[]>([]);
  const [cmpA, setCmpA] = useState<number>(0);
  const [cmpB, setCmpB] = useState<number>(1);
  const [selectedSteamId, setSelectedSteamId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    if (initialMatchId) setMatchId(initialMatchId);
  }, [initialMatchId]);

  useEffect(() => {
    setError('');
    api.players(matchId)
      .then((d) => {
        setMatches(d.matches);
        setRows(d.scoreboard);
        setChemistry(d.chemistry ?? { tradeDuos: [], flashDuos: [] });
      })
      .catch((e) => setError(e?.message || 'Failed to load player scoreboard'));
  }, [matchId, refreshKey, reloadTick]);

  useEffect(() => {
    api.glossary().then(setGlossary).catch(() => {});
  }, []);

  if (error) return <ErrorBanner message={error} onRetry={() => setReloadTick((n) => n + 1)} />;
  if (!rows) return <LoadingSkeleton cards={4} />;

  const sorted = [...rows]
    .filter((r) => !search.trim() || r.playerName.toLowerCase().includes(search.trim().toLowerCase()))
    .sort((a, b) => Number(b[sortBy]) - Number(a[sortBy]));
  const safeIdxA = sorted.length > 0 ? Math.min(cmpA, sorted.length - 1) : 0;
  const safeIdxB = sorted.length > 1 ? Math.min(cmpB, sorted.length - 1) : 0;
  const pA = sorted[safeIdxA];
  const pB = sorted[safeIdxB];
  const selectedPlayer = sorted.find((p) => p.steamId === selectedSteamId) ?? null;

  const hasTeamSplit = Boolean(matchId) && sorted.some((p) => p.finalTeam === 3) && sorted.some((p) => p.finalTeam === 2);
  const teamCt = hasTeamSplit ? sorted.filter((p) => p.finalTeam === 3) : [];
  const teamT = hasTeamSplit ? sorted.filter((p) => p.finalTeam === 2) : [];
  const teamOther = hasTeamSplit ? sorted.filter((p) => p.finalTeam !== 3 && p.finalTeam !== 2) : [];

  const radarData =
    pA && pB
      ? [
          { metric: 'Combat', A: Number((pA.breakdown?.combatPts ?? 0).toFixed(2)), B: Number((pB.breakdown?.combatPts ?? 0).toFixed(2)) },
          { metric: 'Opening', A: Number((pA.breakdown?.openingPts ?? 0).toFixed(2)), B: Number((pB.breakdown?.openingPts ?? 0).toFixed(2)) },
          { metric: 'Counter-Strafe', A: Number((pA.breakdown?.counterStrafePts ?? 0).toFixed(2)), B: Number((pB.breakdown?.counterStrafePts ?? 0).toFixed(2)) },
          { metric: 'Aim', A: Number((pA.breakdown?.aimPts ?? 0).toFixed(2)), B: Number((pB.breakdown?.aimPts ?? 0).toFixed(2)) },
          { metric: 'Composure', A: Number((pA.breakdown?.composurePts ?? 0).toFixed(2)), B: Number((pB.breakdown?.composurePts ?? 0).toFixed(2)) }
        ]
      : [];

  const exportCsv = () => {
    const header = 'Player,Role,Score,Grade,Kills,Assists,Deaths,ADR,KAST%,KD,HS%,EntryW,EntryL,Trades,CounterStrafe%,Overflick%\n';
    const body = sorted
      .map((p) => `"${p.playerName}",${p.roleBadge},${p.score.toFixed(2)},${p.grade},${p.kills},${p.assists},${p.deaths},${p.adr.toFixed(2)},${p.kastPct.toFixed(2)},${p.kdRatio.toFixed(2)},${p.headshotPct.toFixed(2)},${p.openingWins},${p.openingLosses},${p.tradeKills},${p.counterStrafePct.toFixed(2)},${p.overflickPct.toFixed(2)}`)
      .join('\n');
    const blob = new Blob([header + body], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `strafelab_squad_stats.csv`;
    a.click();
  };

  const renderTable = (list: PlayerDetailedStats[], title?: string, accentCls?: string) => (
    <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/60">
      {title && (
        <div className={`border-b border-slate-800 px-4 py-2 text-xs font-bold uppercase tracking-wider ${accentCls}`}>
          {title} ({list.length})
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[780px] text-left text-xs">
          <thead className="border-b border-slate-800 bg-slate-900/90 text-[11px] text-slate-400">
            <tr>
              <th className="sticky left-0 z-10 bg-slate-900/95 px-3.5 py-2.5">Player (tap for report)</th>
              <th className="px-2.5 py-2.5">Rating</th>
              <th className="px-2.5 py-2.5">K / A / D</th>
              <th className="px-2.5 py-2.5">ADR</th>
              <th className="px-2.5 py-2.5">KAST</th>
              <th className="px-2.5 py-2.5">HS%</th>
              <th className="px-2.5 py-2.5">Entry</th>
              <th className="px-2.5 py-2.5">Counter-Strafe</th>
              <th className="px-2.5 py-2.5">Insights</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {list.map((p) => {
              const active = selectedSteamId === p.steamId;
              return (
                <tr
                  key={p.steamId}
                  onClick={() => setSelectedSteamId(active ? null : p.steamId)}
                  className={`cursor-pointer transition ${active ? 'bg-sky-500/15' : 'hover:bg-slate-800/40'}`}
                >
                  <td className="sticky left-0 z-10 bg-slate-900/95 px-3.5 py-2.5 font-semibold text-white">
                    <div className="flex items-center gap-2">
                      {p.isMvp && <Trophy className="h-3.5 w-3.5 shrink-0 text-amber-400" />}
                      <span className="max-w-32 truncate">{p.playerName}</span>
                      <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium text-slate-300">
                        {p.roleBadge}
                      </span>
                      {p.mvpCount > 0 && !matchId && (
                        <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] text-amber-300">
                          {p.mvpCount}★
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-2.5 py-2.5">
                    <div className="flex items-center gap-1.5">
                      <span className="rounded bg-sky-500/20 px-2 py-0.5 font-mono font-bold text-sky-300">
                        {(p.score ?? 0).toFixed(2)} {p.grade}
                      </span>
                      {p.hltvRating !== undefined && (
                        <span
                          title="HLTV 2.0-style Rating"
                          className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                            p.hltvRating >= 1.15
                              ? 'bg-emerald-500/15 text-emerald-300'
                              : p.hltvRating >= 0.95
                                ? 'bg-slate-800 text-slate-300'
                                : 'bg-red-500/15 text-red-300'
                          }`}
                        >
                          {p.hltvRating.toFixed(2)}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-2.5 py-2.5 font-mono text-slate-200">
                    {p.kills} / {p.assists}
                    {p.flashAssists > 0 && <span className="text-[10px] text-sky-300">({p.flashAssists}F)</span>} / {p.deaths}
                  </td>
                  <td className={`px-2.5 py-2.5 font-mono font-bold ${p.adr >= 85 ? 'text-emerald-400' : p.adr >= 70 ? 'text-slate-200' : 'text-amber-300'}`}>
                    {p.adr.toFixed(2)}
                  </td>
                  <td className="px-2.5 py-2.5 font-mono text-cyan-300">{p.kastPct.toFixed(2)}%</td>
                  <td className="px-2.5 py-2.5 font-mono text-slate-300">{(p.headshotPct ?? 0).toFixed(2)}%</td>
                  <td className="px-2.5 py-2.5 font-mono">
                    <span className="text-emerald-400">{p.openingWins}</span>
                    <span className="text-slate-500">-</span>
                    <span className="text-red-400">{p.openingLosses}</span>
                  </td>
                  <td className="px-2.5 py-2.5 font-mono font-semibold text-emerald-400">{(p.counterStrafePct ?? 0).toFixed(2)}%</td>
                  <td className="px-2.5 py-2.5">
                    <div className="flex flex-wrap gap-1">
                      {p.strengths[0] && (
                        <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-300">
                          {p.strengths[0]}
                        </span>
                      )}
                      {p.leaks[0] && (
                        <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-300">
                          {p.leaks[0]}
                        </span>
                      )}
                      {!p.strengths[0] && !p.leaks[0] && <span className="text-[10px] text-slate-500">Balanced</span>}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={matchId ?? ''}
            onChange={(e) => setMatchId(e.target.value ? Number(e.target.value) : undefined)}
            className="max-w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-100 sm:max-w-xs"
          >
            <option value="">All Matches (Squad Career)</option>
            {matches.map((m) => (
              <option key={m.id} value={m.id}>{m.dropdownLabel}</option>
            ))}
          </select>

          <select
            value={String(sortBy)}
            onChange={(e) => setSortBy(e.target.value as keyof PlayerDetailedStats)}
            className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100"
          >
            <option value="score">Sort: Rating</option>
            <option value="adr">Sort: ADR</option>
            <option value="kastPct">Sort: KAST %</option>
            <option value="kills">Sort: Kills</option>
            <option value="kdRatio">Sort: K/D</option>
            <option value="counterStrafePct">Sort: Counter-Strafe %</option>
            <option value="openingDuelWinPct">Sort: Entry WR %</option>
          </select>

          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-500" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search teammate..."
              className="w-36 rounded-lg border border-slate-700 bg-slate-900 py-1.5 pl-8 pr-2.5 text-xs text-slate-100 sm:w-44"
            />
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={exportCsv}
            className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
          >
            <Download className="h-3.5 w-3.5" /> CSV
          </button>
          <button
            onClick={() => setShowGlossary((s) => !s)}
            className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-sky-300 hover:bg-slate-700"
          >
            <HelpCircle className="h-3.5 w-3.5" />
            {showGlossary ? 'Hide Guide' : 'Stat Guide'}
          </button>
        </div>
      </div>

      {showGlossary && (
        <div className="grid grid-cols-1 gap-3 rounded-xl border border-sky-500/30 bg-slate-900/90 p-4 md:grid-cols-2">
          {glossary.map((g) => (
            <div key={g.key} className="rounded-lg bg-slate-950/70 p-3 text-xs">
              <div className="font-semibold text-sky-300">{g.title}</div>
              <div className="mt-1 text-slate-300">{g.whatItRepresents}</div>
              <div className="mt-1 text-[11px] text-slate-500">Measured: {g.howItIsMeasured}</div>
            </div>
          ))}
        </div>
      )}

      {/* Selected Player Coaching & 5-Pillar Breakdown Card */}
      {selectedPlayer && (
        <div className="space-y-3 rounded-xl border border-sky-500/40 bg-slate-900/85 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-bold text-white">{selectedPlayer.playerName}</span>
                <span className="rounded bg-slate-800 px-2 py-0.5 text-[11px] font-semibold text-slate-200">
                  {selectedPlayer.roleBadge}
                </span>
                <span className="rounded bg-sky-500/20 px-2 py-0.5 font-mono text-xs font-bold text-sky-300">
                  {(selectedPlayer.score ?? 0).toFixed(2)} ({selectedPlayer.grade})
                </span>
              </div>
              <div className="mt-1 flex flex-wrap gap-1.5 text-[11px]">
                {selectedPlayer.strengths.map((s, i) => (
                  <span key={`s_${i}`} className="rounded bg-emerald-500/15 px-2 py-0.5 text-emerald-300">✓ {s}</span>
                ))}
                {selectedPlayer.leaks.map((l, i) => (
                  <span key={`l_${i}`} className="rounded bg-amber-500/15 px-2 py-0.5 text-amber-300">⚠ {l}</span>
                ))}
              </div>
            </div>
            <div className="flex items-center gap-2">
              {onSelectPlayer && (
                <button
                  onClick={() => onSelectPlayer(selectedPlayer.steamId)}
                  className="flex items-center gap-1.5 rounded-lg bg-sky-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400"
                >
                  <Filter className="h-3.5 w-3.5" /> Focus Dashboard on Player
                </button>
              )}
              <button
                onClick={() => setSelectedSteamId(null)}
                className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs text-slate-300 hover:bg-slate-700"
              >
                Close
              </button>
            </div>
          </div>

          {/* Teamplay & Impact Mini Strip */}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-6">
            <MiniStat label="ADR" value={selectedPlayer.adr.toFixed(2)} />
            <MiniStat label="KAST %" value={`${selectedPlayer.kastPct.toFixed(2)}%`} />
            <MiniStat label="Trade Kills" value={`${selectedPlayer.tradeKills} (${selectedPlayer.untradedDeaths} untraded)`} />
            <MiniStat label="Flash Assists" value={`${selectedPlayer.flashAssists} (${selectedPlayer.enemiesBlinded} blinded)`} />
            <MiniStat label="Unused Util/Rnd" value={`$${selectedPlayer.avgUnusedUtil.toFixed(2)}`} />
            <MiniStat label="Clutches / 2K+" value={`${selectedPlayer.clutchesWon} / ${selectedPlayer.multiKills}`} />
          </div>

          {selectedPlayer.breakdown && (
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
              <PillarBar label="Combat" pts={selectedPlayer.breakdown.combatPts} max={30} color="bg-sky-500" />
              <PillarBar label="Opening" pts={selectedPlayer.breakdown.openingPts} max={20} color="bg-violet-500" />
              <PillarBar label="Counter-Strafe" pts={selectedPlayer.breakdown.counterStrafePts} max={20} color="bg-emerald-500" />
              <PillarBar label="Aim" pts={selectedPlayer.breakdown.aimPts} max={15} color="bg-amber-500" />
              <PillarBar label="Composure" pts={selectedPlayer.breakdown.composurePts} max={15} color="bg-rose-500" />
            </div>
          )}
        </div>
      )}

      {/* Scoreboard: Split by Team CT vs Team T on Single Match, or Unified Squad Leaderboard */}
      {hasTeamSplit ? (
        <div className="space-y-4">
          {renderTable(teamCt, 'Team A — Counter-Terrorists (Final Side)', 'bg-sky-500/10 text-sky-300')}
          {renderTable(teamT, 'Team B — Terrorists (Final Side)', 'bg-amber-500/10 text-amber-300')}
          {teamOther.length > 0 && renderTable(teamOther, 'Other Players', 'text-slate-400')}
        </div>
      ) : (
        renderTable(sorted)
      )}

      {/* Teammate Head-to-Head Compare + 5-Pillar Radar */}
      {sorted.length >= 2 && pA && pB && (
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-white">Teammate Head-to-Head Comparison</h2>
            <div className="flex items-center gap-2 text-xs">
              <select value={safeIdxA} onChange={(e) => setCmpA(Number(e.target.value))} className="rounded border border-sky-500/40 bg-slate-950 px-2 py-1 text-sky-300">
                {sorted.map((p, i) => <option key={p.steamId} value={i}>{p.playerName}</option>)}
              </select>
              <span className="text-slate-500">vs</span>
              <select value={safeIdxB} onChange={(e) => setCmpB(Number(e.target.value))} className="rounded border border-amber-500/40 bg-slate-950 px-2 py-1 text-amber-300">
                {sorted.map((p, i) => <option key={p.steamId} value={i}>{p.playerName}</option>)}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 items-center gap-4 lg:grid-cols-3">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:col-span-2">
              <CmpCard label="Rating" a={pA.score.toFixed(2)} b={pB.score.toFixed(2)} winA={pA.score >= pB.score} />
              <CmpCard label="ADR" a={pA.adr.toFixed(2)} b={pB.adr.toFixed(2)} winA={pA.adr >= pB.adr} />
              <CmpCard label="KAST %" a={`${pA.kastPct.toFixed(2)}%`} b={`${pB.kastPct.toFixed(2)}%`} winA={pA.kastPct >= pB.kastPct} />
              <CmpCard label="K/D" a={pA.kdRatio.toFixed(2)} b={pB.kdRatio.toFixed(2)} winA={pA.kdRatio >= pB.kdRatio} />
              <CmpCard label="HS %" a={`${pA.headshotPct.toFixed(2)}%`} b={`${pB.headshotPct.toFixed(2)}%`} winA={pA.headshotPct >= pB.headshotPct} />
              <CmpCard label="Entry WR" a={`${pA.openingDuelWinPct.toFixed(2)}%`} b={`${pB.openingDuelWinPct.toFixed(2)}%`} winA={pA.openingDuelWinPct >= pB.openingDuelWinPct} />
              <CmpCard label="Counter-Strafe" a={`${pA.counterStrafePct.toFixed(2)}%`} b={`${pB.counterStrafePct.toFixed(2)}%`} winA={pA.counterStrafePct >= pB.counterStrafePct} />
              <CmpCard label="Overflick (Low)" a={`${pA.overflickPct.toFixed(2)}%`} b={`${pB.overflickPct.toFixed(2)}%`} winA={pA.overflickPct <= pB.overflickPct} />
            </div>

            <div className="h-52">
              <ResponsiveContainer width="100%" height="100%">
                <RadarChart data={radarData}>
                  <PolarGrid stroke="#334155" />
                  <PolarAngleAxis dataKey="metric" tick={{ fill: '#94a3b8', fontSize: 10 }} />
                  <PolarRadiusAxis tick={false} axisLine={false} domain={[0, 30]} />
                  <Tooltip {...CHART_TOOLTIP_PROPS} />
                  <Radar name={pA.playerName} dataKey="A" stroke="#38bdf8" fill="#38bdf8" fillOpacity={0.28} />
                  <Radar name={pB.playerName} dataKey="B" stroke="#f59e0b" fill="#f59e0b" fillOpacity={0.25} />
                </RadarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {/* Squad Chemistry: Trade Pairs & Flash-Assist Duos */}
      {(chemistry.tradeDuos.length > 0 || chemistry.flashDuos.length > 0) && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
            <h2 className="text-sm font-semibold text-white">Top Trade Pairs</h2>
            <p className="mb-3 text-[11px] text-slate-400">Teammates who consistently trade each other within 4 seconds</p>
            <div className="space-y-1.5 text-xs">
              {chemistry.tradeDuos.map((pair, idx) => (
                <div key={idx} className="flex items-center justify-between rounded-lg bg-slate-950/70 px-3 py-2">
                  <span className="text-slate-200">{pair.label}</span>
                  <span className="rounded bg-emerald-500/20 px-2 py-0.5 font-mono font-bold text-emerald-300">
                    {pair.count}×
                  </span>
                </div>
              ))}
              {chemistry.tradeDuos.length === 0 && <div className="text-slate-500">No trade pairs recorded yet.</div>}
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
            <h2 className="text-sm font-semibold text-white">Top Flash-Assist Duos</h2>
            <p className="mb-3 text-[11px] text-slate-400">Who sets up blinded kills for teammates most often</p>
            <div className="space-y-1.5 text-xs">
              {chemistry.flashDuos.map((pair, idx) => (
                <div key={idx} className="flex items-center justify-between rounded-lg bg-slate-950/70 px-3 py-2">
                  <span className="text-slate-200">{pair.label}</span>
                  <span className="rounded bg-sky-500/20 px-2 py-0.5 font-mono font-bold text-sky-300">
                    {pair.count}×
                  </span>
                </div>
              ))}
              {chemistry.flashDuos.length === 0 && <div className="text-slate-500">No flash-assist duos recorded yet.</div>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function MiniStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-slate-950/70 px-2.5 py-2 text-xs">
      <div className="text-[10px] text-slate-400">{label}</div>
      <div className="mt-0.5 truncate font-mono font-semibold text-slate-100">{value}</div>
    </div>
  );
}

function PillarBar({ label, pts, max, color }: { label: string; pts: number; max: number; color: string }) {
  const pct = Math.min(100, Math.max(0, (pts / max) * 100));
  return (
    <div className="rounded-lg bg-slate-950/70 p-2.5 text-xs">
      <div className="flex items-center justify-between">
        <span className="text-slate-400">{label}</span>
        <span className="font-mono font-bold text-white">{pts.toFixed(2)}/{max}</span>
      </div>
      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-800">
        <div className={`h-full ${color}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function CmpCard({ label, a, b, winA }: { label: string; a: string; b: string; winA: boolean }) {
  return (
    <div className="rounded-lg bg-slate-950/70 p-2.5 text-center text-xs">
      <div className="text-[11px] text-slate-400">{label}</div>
      <div className="mt-1 flex items-center justify-center gap-2 font-mono text-xs sm:text-sm">
        <span className={winA ? 'font-bold text-sky-400' : 'text-slate-400'}>{a}</span>
        <span className="text-slate-600">|</span>
        <span className={!winA ? 'font-bold text-amber-400' : 'text-slate-400'}>{b}</span>
      </div>
    </div>
  );
}
