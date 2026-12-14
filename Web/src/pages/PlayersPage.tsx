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
import { api, MatchRecord, PlayerDetailedStats, StatDefinition } from '../api/client';
import { ErrorBanner, LoadingSkeleton } from '../components/PageFeedback';

interface Props {
  refreshKey: number;
  initialMatchId?: number;
  onSelectPlayer?: (steamId: string) => void;
}

export default function PlayersPage({ refreshKey, initialMatchId, onSelectPlayer }: Props) {
  const [matches, setMatches] = useState<MatchRecord[]>([]);
  const [matchId, setMatchId] = useState<number | undefined>(initialMatchId);
  const [rows, setRows] = useState<PlayerDetailedStats[] | null>(null);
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

  const radarData =
    pA && pB
      ? [
          { metric: 'Combat', A: Number((pA.breakdown?.combatPts ?? 0).toFixed(1)), B: Number((pB.breakdown?.combatPts ?? 0).toFixed(1)) },
          { metric: 'Opening', A: Number((pA.breakdown?.openingPts ?? 0).toFixed(1)), B: Number((pB.breakdown?.openingPts ?? 0).toFixed(1)) },
          { metric: 'Counter-Strafe', A: Number((pA.breakdown?.counterStrafePts ?? 0).toFixed(1)), B: Number((pB.breakdown?.counterStrafePts ?? 0).toFixed(1)) },
          { metric: 'Aim', A: Number((pA.breakdown?.aimPts ?? 0).toFixed(1)), B: Number((pB.breakdown?.aimPts ?? 0).toFixed(1)) },
          { metric: 'Composure', A: Number((pA.breakdown?.composurePts ?? 0).toFixed(1)), B: Number((pB.breakdown?.composurePts ?? 0).toFixed(1)) }
        ]
      : [];

  const exportCsv = () => {
    const header = 'Player,Score,Grade,Kills,Deaths,KD,HS%,CounterStrafe%,Overflick%,OpeningWR%\n';
    const body = sorted
      .map((p) => `"${p.playerName}",${p.score.toFixed(1)},${p.grade},${p.kills},${p.deaths},${p.kdRatio.toFixed(2)},${p.headshotPct.toFixed(1)},${p.counterStrafePct.toFixed(1)},${p.overflickPct.toFixed(1)},${p.openingDuelWinPct.toFixed(1)}`)
      .join('\n');
    const blob = new Blob([header + body], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `cs2analyzer_scoreboard.csv`;
    a.click();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <select
            value={matchId ?? ''}
            onChange={(e) => setMatchId(e.target.value ? Number(e.target.value) : undefined)}
            className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-100"
          >
            <option value="">Career (All Matches)</option>
            {matches.map((m) => (
              <option key={m.id} value={m.id}>{m.dropdownLabel}</option>
            ))}
          </select>

          <select
            value={String(sortBy)}
            onChange={(e) => setSortBy(e.target.value as keyof PlayerDetailedStats)}
            className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-100"
          >
            <option value="score">Sort: Rating (0-100)</option>
            <option value="kills">Sort: Kills</option>
            <option value="kdRatio">Sort: K/D Ratio</option>
            <option value="counterStrafePct">Sort: Counter-Strafe %</option>
            <option value="openingDuelWinPct">Sort: Opening WR %</option>
          </select>
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-500" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter player..."
              className="w-40 rounded-lg border border-slate-700 bg-slate-900 py-1.5 pl-8 pr-2.5 text-xs text-slate-100"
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
            {showGlossary ? 'Hide Stat Guide' : 'Stat Guide'}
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

      {/* Selected Player 5-Pillar Score Breakdown */}
      {selectedPlayer && (
        <div className="rounded-xl border border-sky-500/40 bg-slate-900/80 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold text-white">{selectedPlayer.playerName}</span>
                <span className="rounded bg-sky-500/20 px-2 py-0.5 font-mono text-xs font-bold text-sky-300">
                  {(selectedPlayer.score ?? 0).toFixed(1)} ({selectedPlayer.grade})
                </span>
              </div>
              <div className="text-[11px] text-slate-400">5-Pillar Rating Breakdown • SteamID {selectedPlayer.steamId}</div>
            </div>
            <div className="flex items-center gap-2">
              {onSelectPlayer && (
                <button
                  onClick={() => onSelectPlayer(selectedPlayer.steamId)}
                  className="flex items-center gap-1.5 rounded-lg bg-sky-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400"
                >
                  <Filter className="h-3.5 w-3.5" /> Filter App to Player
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
          {selectedPlayer.breakdown && (
            <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-5">
              <PillarBar label="Combat" pts={selectedPlayer.breakdown.combatPts} max={30} color="bg-sky-500" />
              <PillarBar label="Opening" pts={selectedPlayer.breakdown.openingPts} max={20} color="bg-violet-500" />
              <PillarBar label="Counter-Strafe" pts={selectedPlayer.breakdown.counterStrafePts} max={20} color="bg-emerald-500" />
              <PillarBar label="Aim" pts={selectedPlayer.breakdown.aimPts} max={15} color="bg-amber-500" />
              <PillarBar label="Composure" pts={selectedPlayer.breakdown.composurePts} max={15} color="bg-rose-500" />
            </div>
          )}
        </div>
      )}

      {/* Scoreboard Table */}
      <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-900/60">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-800 bg-slate-900/90 text-slate-400">
            <tr>
              <th className="px-4 py-3">Player (click for breakdown)</th>
              <th className="px-3 py-3">Score</th>
              <th className="px-3 py-3">K / D</th>
              <th className="px-3 py-3">K/D</th>
              <th className="px-3 py-3">HS%</th>
              <th className="px-3 py-3">Counter-Strafe</th>
              <th className="px-3 py-3">Overflick</th>
              <th className="px-3 py-3">Opening WR</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {sorted.map((p) => {
              const active = selectedSteamId === p.steamId;
              return (
                <tr
                  key={p.steamId}
                  onClick={() => setSelectedSteamId(active ? null : p.steamId)}
                  className={`cursor-pointer transition ${active ? 'bg-sky-500/15' : 'hover:bg-slate-800/40'}`}
                >
                  <td className="px-4 py-2.5 font-semibold text-white">
                    <div className="flex items-center gap-2">
                      {p.isMvp && <Trophy className="h-3.5 w-3.5 text-amber-400" />}
                      {p.playerName}
                      {p.mvpCount > 0 && !matchId && (
                        <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] text-amber-300">
                          {p.mvpCount} MVP
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-3 py-2.5">
                    <span className="rounded bg-sky-500/20 px-2 py-0.5 font-mono font-bold text-sky-300">
                      {(p.score ?? 0).toFixed(1)} ({p.grade})
                    </span>
                  </td>
                  <td className="px-3 py-2.5 font-mono text-slate-200">{p.kills} / {p.deaths}</td>
                  <td className="px-3 py-2.5 font-mono text-slate-200">{(p.kdRatio ?? 0).toFixed(2)}</td>
                  <td className="px-3 py-2.5 font-mono text-slate-300">{(p.headshotPct ?? 0).toFixed(0)}%</td>
                  <td className="px-3 py-2.5 font-mono text-emerald-400">{(p.counterStrafePct ?? 0).toFixed(1)}%</td>
                  <td className="px-3 py-2.5 font-mono text-amber-300">{(p.overflickPct ?? 0).toFixed(1)}%</td>
                  <td className="px-3 py-2.5 font-mono text-violet-300">{(p.openingDuelWinPct ?? 0).toFixed(1)}%</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Head-to-Head Compare + 5-Pillar Radar */}
      {sorted.length >= 2 && pA && pB && (
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-white">Head-to-Head Comparison</h2>
            <div className="flex items-center gap-2 text-xs">
              <select value={cmpA} onChange={(e) => setCmpA(Number(e.target.value))} className="rounded border border-sky-500/40 bg-slate-950 px-2 py-1 text-sky-300">
                {sorted.map((p, i) => <option key={p.steamId} value={i}>{p.playerName}</option>)}
              </select>
              <span className="text-slate-500">vs</span>
              <select value={cmpB} onChange={(e) => setCmpB(Number(e.target.value))} className="rounded border border-amber-500/40 bg-slate-950 px-2 py-1 text-amber-300">
                {sorted.map((p, i) => <option key={p.steamId} value={i}>{p.playerName}</option>)}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 items-center gap-4 lg:grid-cols-3">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:col-span-2">
              <CmpCard label="Score" a={`${(pA.score ?? 0).toFixed(1)}`} b={`${(pB.score ?? 0).toFixed(1)}`} winA={pA.score >= pB.score} />
              <CmpCard label="K/D" a={(pA.kdRatio ?? 0).toFixed(2)} b={(pB.kdRatio ?? 0).toFixed(2)} winA={pA.kdRatio >= pB.kdRatio} />
              <CmpCard label="HS%" a={`${(pA.headshotPct ?? 0).toFixed(0)}%`} b={`${(pB.headshotPct ?? 0).toFixed(0)}%`} winA={pA.headshotPct >= pB.headshotPct} />
              <CmpCard label="Counter-Strafe" a={`${(pA.counterStrafePct ?? 0).toFixed(1)}%`} b={`${(pB.counterStrafePct ?? 0).toFixed(1)}%`} winA={pA.counterStrafePct >= pB.counterStrafePct} />
              <CmpCard label="Overflick (Lower)" a={`${(pA.overflickPct ?? 0).toFixed(1)}%`} b={`${(pB.overflickPct ?? 0).toFixed(1)}%`} winA={pA.overflickPct <= pB.overflickPct} />
              <CmpCard label="Opening WR" a={`${(pA.openingDuelWinPct ?? 0).toFixed(1)}%`} b={`${(pB.openingDuelWinPct ?? 0).toFixed(1)}%`} winA={pA.openingDuelWinPct >= pB.openingDuelWinPct} />
            </div>

            <div className="h-52">
              <ResponsiveContainer width="100%" height="100%">
                <RadarChart data={radarData}>
                  <PolarGrid stroke="#334155" />
                  <PolarAngleAxis dataKey="metric" tick={{ fill: '#94a3b8', fontSize: 10 }} />
                  <PolarRadiusAxis tick={false} axisLine={false} domain={[0, 30]} />
                  <Tooltip contentStyle={{ backgroundColor: '#0f172a', border: '1px solid #334155', borderRadius: 8, fontSize: 11 }} />
                  <Radar name={pA.playerName} dataKey="A" stroke="#38bdf8" fill="#38bdf8" fillOpacity={0.28} />
                  <Radar name={pB.playerName} dataKey="B" stroke="#f59e0b" fill="#f59e0b" fillOpacity={0.25} />
                </RadarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function PillarBar({ label, pts, max, color }: { label: string; pts: number; max: number; color: string }) {
  const pct = Math.min(100, Math.max(0, (pts / max) * 100));
  return (
    <div className="rounded-lg bg-slate-950/70 p-2.5 text-xs">
      <div className="flex items-center justify-between">
        <span className="text-slate-400">{label}</span>
        <span className="font-mono font-bold text-white">{pts.toFixed(1)}/{max}</span>
      </div>
      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-800">
        <div className={`h-full ${color}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function CmpCard({ label, a, b, winA }: { label: string; a: string; b: string; winA: boolean }) {
  return (
    <div className="rounded-lg bg-slate-950/70 p-3 text-center text-xs">
      <div className="text-slate-400">{label}</div>
      <div className="mt-1 flex items-center justify-center gap-3 font-mono text-sm">
        <span className={winA ? 'font-bold text-sky-400' : 'text-slate-400'}>{a}</span>
        <span className="text-slate-600">|</span>
        <span className={!winA ? 'font-bold text-amber-400' : 'text-slate-400'}>{b}</span>
      </div>
    </div>
  );
}
