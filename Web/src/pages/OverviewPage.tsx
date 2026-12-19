import { useEffect, useState } from 'react';
import { Play, Users, Flame, AlertTriangle, Trash2, Edit3, Check, FileText, Trophy } from 'lucide-react';
import { LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts';
import { api, MapPoolStat, MatchHighlight, MatchRecord, MatchTrendPoint, OverviewMetrics, PersonalRecordsSummary, PlayerDetailedStats } from '../api/client';
import { EmptyOnboarding, ErrorBanner, LoadingSkeleton } from '../components/PageFeedback';
import MatchDetailModal from '../components/MatchDetailModal';
import { CHART_TOOLTIP_PROPS } from '../components/chartTheme';

interface Props {
  steamId: string;
  timeframe: string;
  refreshKey: number;
  onOpenReplay: (matchId: number, round?: number, tick?: number) => void;
  onOpenScoreboard: (matchId: number) => void;
  onSelectPlayer?: (steamId: string) => void;
  onDataChanged: () => void;
  onImportClick?: () => void;
  onLoadSample?: () => void;
  onOpenSettings?: () => void;
}

export default function OverviewPage({
  steamId,
  timeframe,
  refreshKey,
  onOpenReplay,
  onOpenScoreboard,
  onSelectPlayer,
  onDataChanged,
  onImportClick,
  onLoadSample,
  onOpenSettings
}: Props) {
  const [data, setData] = useState<{
    metrics: OverviewMetrics;
    trends: MatchTrendPoint[];
    mapPool: MapPoolStat[];
    highlights: MatchHighlight[];
    personalRecords?: PersonalRecordsSummary;
    matches: MatchRecord[];
  } | null>(null);
  const [squad, setSquad] = useState<PlayerDetailedStats[]>([]);
  const [error, setError] = useState('');
  const [reloadTick, setReloadTick] = useState(0);
  const [editingNoteId, setEditingNoteId] = useState<number | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [detailMatchId, setDetailMatchId] = useState<number | null>(null);

  useEffect(() => {
    setError('');
    Promise.all([api.overview(steamId, timeframe), api.players()])
      .then(([ov, pl]) => {
        setData(ov);
        setSquad(pl.scoreboard.slice(0, 5));
      })
      .catch((e) => setError(e?.message || 'Failed to load overview analytics'));
  }, [steamId, timeframe, refreshKey, reloadTick]);

  if (error) {
    return <ErrorBanner message={error} onRetry={() => setReloadTick((n) => n + 1)} />;
  }

  if (!data) {
    return <LoadingSkeleton cards={4} />;
  }

  const { metrics: m, trends, mapPool, highlights, personalRecords, matches } = data;

  if (matches.length === 0) {
    return (
      <EmptyOnboarding
        onImportClick={onImportClick}
        onLoadSample={onLoadSample}
        onOpenSettings={onOpenSettings}
      />
    );
  }

  const tilt = m.tilt ?? {
    normalCounterStrafePct: 0,
    tiltedCounterStrafePct: 0,
    normalOverflickPct: 0,
    tiltedOverflickPct: 0,
    normalOpeningWinPct: 0,
    tiltedOpeningWinPct: 0
  };
  const tiltDrop = tilt.normalCounterStrafePct - tilt.tiltedCounterStrafePct;

  const adrVal = m.adr ?? 0;
  const kastVal = m.kastPct ?? 0;
  const csVal = m.counterStrafeAccuracyPct ?? 0;
  const openVal = m.openingDuelWinratePct ?? 0;
  const overVal = m.overflickPct ?? 0;

  return (
    <div className="space-y-5">
      {/* 6-Card Pro CS2 KPI Grid with Benchmark Tiers */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        <KpiCard
          title="ADR"
          tooltip="Average Damage per Round across all rounds played. 85+ is elite impact."
          value={adrVal.toFixed(2)}
          sub={`${(m.kdRatio ?? 0).toFixed(2)} KD (${m.totalKills ?? 0}/${m.totalDeaths ?? 0}) • ${(m.headshotPct ?? 0).toFixed(1)}% HS (${m.headshotHits ?? 0}/${m.totalHits ?? 0})`}
          accent="text-sky-400"
          badge={adrVal >= 85 ? ['Elite', 'emerald'] : adrVal >= 72 ? ['Solid', 'sky'] : ['Low', 'amber']}
        />
        <KpiCard
          title="KAST %"
          tooltip="Percentage of rounds where you got a Kill, Assist, Survived, or were Traded."
          value={`${kastVal.toFixed(2)}%`}
          sub={`${m.kastRounds ?? 0}/${m.totalRounds ?? 0} rounds`}
          accent="text-cyan-300"
          badge={kastVal >= 74 ? ['Strong', 'emerald'] : kastVal >= 66 ? ['Avg', 'sky'] : ['Isolated', 'amber']}
        />
        <KpiCard
          title="Counter-Strafe"
          tooltip="First-bullet duels fired at <= 34% of weapon max movement speed (fully accurate)."
          value={`${csVal.toFixed(2)}%`}
          sub={`${m.accurateFirstShots ?? 0}/${m.totalFirstShots ?? 0} first shots`}
          accent="text-emerald-400"
          badge={csVal >= 82 ? ['Crisp', 'emerald'] : csVal >= 70 ? ['Solid', 'sky'] : ['Moving', 'amber']}
        />
        <KpiCard
          title="Entry Winrate"
          tooltip="Win percentage in the first kill/death duel of a round (opening duel)."
          value={`${openVal.toFixed(2)}%`}
          sub={`${m.openingDuelWins ?? 0}/${m.openingDuelsTotal ?? 0} opening duels`}
          accent="text-violet-400"
          badge={openVal >= 55 ? ['Impact', 'emerald'] : openVal >= 47 ? ['Even', 'sky'] : ['Leak', 'amber']}
        />
        <KpiCard
          title="Overflick Rate"
          tooltip="Share of flicks where your crosshair overshot the target past optimal angle."
          value={`${overVal.toFixed(2)}%`}
          sub={`${m.overflickCount ?? 0}/${m.flickTotal ?? 0} flicks • ${(m.avgOvershootDeg ?? 0).toFixed(1)}° avg`}
          accent="text-amber-400"
          badge={overVal <= 22 ? ['Locked', 'emerald'] : overVal <= 33 ? ['Normal', 'sky'] : ['High', 'amber']}
        />
        <KpiCard
          title="Impact & Matches"
          tooltip="Total matches analyzed, 3K+/ACE multikill rounds, and 1vX clutches won."
          value={`${m.totalMatches ?? 0}g`}
          sub={`${m.multiKills ?? 0} 3K+ • ${m.clutchesWon ?? 0} Clutches`}
          accent="text-rose-400"
        />
      </div>

      {/* CT vs T Side Split */}
      {m.sideSplit && (m.sideSplit.ctDuels > 0 || m.sideSplit.tDuels > 0) && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="flex items-center justify-between rounded-xl border border-sky-500/25 bg-sky-500/5 px-4 py-3">
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-sky-300">CT Side Duels</div>
              <div className="mt-0.5 text-lg font-bold text-white">
                {m.sideSplit.ctWinPct.toFixed(2)}%{' '}
                <span className="text-xs font-normal text-slate-400">
                  ({m.sideSplit.ctWins}W / {m.sideSplit.ctDuels - m.sideSplit.ctWins}L)
                </span>
              </div>
            </div>
            <div className="text-right">
              <div className="text-[10.5px] text-slate-400">Opening WR</div>
              <div className="font-mono text-sm font-bold text-sky-300">
                {m.sideSplit.ctOpenWinPct.toFixed(2)}%{' '}
                <span className="text-[10px] font-normal text-slate-500">({m.sideSplit.ctOpenDuels})</span>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between rounded-xl border border-amber-500/25 bg-amber-500/5 px-4 py-3">
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-amber-300">T Side Duels</div>
              <div className="mt-0.5 text-lg font-bold text-white">
                {m.sideSplit.tWinPct.toFixed(2)}%{' '}
                <span className="text-xs font-normal text-slate-400">
                  ({m.sideSplit.tWins}W / {m.sideSplit.tDuels - m.sideSplit.tWins}L)
                </span>
              </div>
            </div>
            <div className="text-right">
              <div className="text-[10.5px] text-slate-400">Opening WR</div>
              <div className="font-mono text-sm font-bold text-amber-300">
                {m.sideSplit.tOpenWinPct.toFixed(2)}%{' '}
                <span className="text-[10px] font-normal text-slate-500">({m.sideSplit.tOpenDuels})</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Squad & Teammates Quick Cards */}
      {squad.length > 0 && (
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-white">Squad &amp; Top Players</h2>
              <p className="text-[11px] text-slate-400">Tap any player to focus dashboard stats on them</p>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
            {squad.map((p) => {
              const active = steamId === p.steamId;
              return (
                <button
                  key={p.steamId}
                  onClick={() => onSelectPlayer?.(active ? '' : p.steamId)}
                  className={`flex flex-col justify-between rounded-xl border p-3 text-left transition ${
                    active
                      ? 'border-sky-500 bg-sky-500/15 ring-1 ring-sky-500/30'
                      : 'border-slate-800 bg-slate-950/70 hover:border-slate-700 hover:bg-slate-900'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5">
                      {p.isMvp && <Trophy className="h-3.5 w-3.5 shrink-0 text-amber-400" />}
                      <span className="truncate text-xs font-bold text-white">{p.playerName}</span>
                    </div>
                    <span className="shrink-0 rounded bg-sky-500/20 px-1.5 py-0.5 font-mono text-[10.5px] font-bold text-sky-300">
                      {p.score.toFixed(2)} {p.grade}
                    </span>
                  </div>
                  <div className="mt-2 flex items-center justify-between text-[10.5px] text-slate-400">
                    <span className="rounded bg-slate-800 px-1.5 py-0.5 font-medium text-slate-300">{p.roleBadge}</span>
                    <span className="font-mono text-slate-300">
                      {p.adr.toFixed(2)} ADR • {p.kastPct.toFixed(2)}% KAST
                    </span>
                  </div>
                  {(p.strengths[0] || p.leaks[0]) && (
                    <div className="mt-1.5 truncate text-[10px]">
                      {p.strengths[0] ? (
                        <span className="text-emerald-400">✓ {p.strengths[0]}</span>
                      ) : (
                        <span className="text-amber-400">⚠ {p.leaks[0]}</span>
                      )}
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Trend Chart + Tilt Detector */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 lg:col-span-2">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-1">
            <h2 className="text-sm font-semibold text-white">Mechanics Trend (Recent Matches)</h2>
            <span className="text-xs text-slate-400">Counter-Strafe % vs Entry WR %</span>
          </div>
          <div className="h-52 sm:h-56">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={trends}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="label" tick={{ fill: '#94a3b8', fontSize: 10 }} />
                <YAxis domain={[0, 100]} tick={{ fill: '#94a3b8', fontSize: 11 }} width={30} />
                <Tooltip {...CHART_TOOLTIP_PROPS} />
                <Line type="monotone" dataKey="counterStrafePct" name="Counter-Strafe %" stroke="#38bdf8" strokeWidth={2.5} dot={{ r: 3 }} />
                <Line type="monotone" dataKey="openingWinPct" name="Entry WR %" stroke="#a855f7" strokeWidth={2} dot={{ r: 3 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-xl border border-slate-800 bg-slate-900/60 p-4">
          <div>
            <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-white">
              <AlertTriangle className="h-4 w-4 text-amber-400" />
              Tilt Detector (3+ Loss Streak)
            </div>
            <p className="text-xs text-slate-400">
              Compares mechanics during normal rounds vs tilted rounds after losing 3+ straight.
            </p>
            <div className="mt-4 space-y-3">
              <TiltRow
                label="Counter-Strafe"
                normal={tilt.normalCounterStrafePct}
                tilted={tilt.tiltedCounterStrafePct}
                sampleNormal={tilt.normalRoundsShots > 0 ? `${tilt.normalAccurateShots ?? 0}/${tilt.normalRoundsShots}` : undefined}
                sampleTilted={tilt.tiltedRoundsShots > 0 ? `${tilt.tiltedAccurateShots ?? 0}/${tilt.tiltedRoundsShots}` : undefined}
              />
              <TiltRow label="Overflick Rate" normal={tilt.normalOverflickPct} tilted={tilt.tiltedOverflickPct} invert />
              <TiltRow
                label="Entry Winrate"
                normal={tilt.normalOpeningWinPct}
                tilted={tilt.tiltedOpeningWinPct}
                sampleNormal={tilt.normalOpenTotal ? `${tilt.normalOpenWins ?? 0}/${tilt.normalOpenTotal}` : undefined}
                sampleTilted={tilt.tiltedOpenTotal ? `${tilt.tiltedOpenWins ?? 0}/${tilt.tiltedOpenTotal}` : undefined}
              />
            </div>
          </div>
          <div className={`mt-4 rounded-lg px-3 py-2 text-xs font-medium ${tiltDrop > 6 ? 'bg-red-500/15 text-red-300' : 'bg-emerald-500/15 text-emerald-300'}`}>
            {tiltDrop > 6
              ? `Counter-strafe drops ${tiltDrop.toFixed(2)}% when tilted — slow down your peeks.`
              : 'Composure looks solid under loss-streak pressure.'}
          </div>
        </div>
      </div>

      {/* Buy-Tier Splits + Personal Records ("Trophy Case") */}
      {(m.buyTierStats?.length || personalRecords?.bestAdr) && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {personalRecords?.bestAdr && (
            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
              <div className="mb-2.5 flex items-center justify-between">
                <h2 className="flex items-center gap-1.5 text-sm font-semibold text-white">
                  <Trophy className="h-4 w-4 text-amber-400" /> Personal Records &amp; Progress
                </h2>
                {personalRecords.first5VsLast5 && (
                  <span className="font-mono text-[11px] text-slate-400">
                    CS Δ:{' '}
                    <b className={personalRecords.first5VsLast5.recentCs >= personalRecords.first5VsLast5.earlyCs ? 'text-emerald-400' : 'text-amber-300'}>
                      {personalRecords.first5VsLast5.recentCs >= personalRecords.first5VsLast5.earlyCs ? '+' : ''}
                      {(personalRecords.first5VsLast5.recentCs - personalRecords.first5VsLast5.earlyCs).toFixed(1)}%
                    </b>{' '}
                    (Early → Recent)
                  </span>
                )}
              </div>
              <div className="grid grid-cols-3 gap-2 text-xs">
                {personalRecords.bestAdr && (
                  <button
                    onClick={() => setDetailMatchId(personalRecords.bestAdr!.matchId)}
                    className="rounded-lg bg-slate-950/70 p-2.5 text-left hover:bg-slate-800/80"
                  >
                    <div className="text-[10px] text-slate-400">Best ADR</div>
                    <div className="mt-0.5 font-mono text-base font-bold text-sky-400">{personalRecords.bestAdr.value.toFixed(1)}</div>
                    <div className="truncate text-[10px] text-slate-500">{personalRecords.bestAdr.map}</div>
                  </button>
                )}
                {personalRecords.bestCs && (
                  <button
                    onClick={() => setDetailMatchId(personalRecords.bestCs!.matchId)}
                    className="rounded-lg bg-slate-950/70 p-2.5 text-left hover:bg-slate-800/80"
                  >
                    <div className="text-[10px] text-slate-400">Best Counter-Strafe</div>
                    <div className="mt-0.5 font-mono text-base font-bold text-emerald-400">{personalRecords.bestCs.value.toFixed(1)}%</div>
                    <div className="truncate text-[10px] text-slate-500">{personalRecords.bestCs.map}</div>
                  </button>
                )}
                {personalRecords.mostKills && (
                  <button
                    onClick={() => setDetailMatchId(personalRecords.mostKills!.matchId)}
                    className="rounded-lg bg-slate-950/70 p-2.5 text-left hover:bg-slate-800/80"
                  >
                    <div className="text-[10px] text-slate-400">Most Kills</div>
                    <div className="mt-0.5 font-mono text-base font-bold text-amber-300">{personalRecords.mostKills.value}K</div>
                    <div className="truncate text-[10px] text-slate-500">{personalRecords.mostKills.map}</div>
                  </button>
                )}
              </div>
            </div>
          )}

          {m.buyTierStats && m.buyTierStats.length > 0 && (
            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
              <h2 className="mb-2.5 text-sm font-semibold text-white">Performance by Buy Tier</h2>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {m.buyTierStats.map((bt) => (
                  <div key={bt.tier} className="rounded-lg bg-slate-950/70 p-2.5 text-xs">
                    <div className="text-[10.5px] font-semibold text-slate-300">{bt.tier}</div>
                    <div className="mt-1 font-mono text-sm font-bold text-emerald-400">
                      {bt.duelWinPct.toFixed(1)}% WR{' '}
                      <span className="text-[10px] font-normal text-slate-400">({bt.wins ?? 0}/{bt.duels})</span>
                    </div>
                    <div className="text-[10px] text-slate-400">
                      CS {bt.counterStrafePct.toFixed(0)}% ({bt.accurateShots ?? 0}/{bt.shots ?? 0})
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Map Pool + Highlights */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
          <h2 className="mb-3 text-sm font-semibold text-white">Map Pool (Premier Veto Helper)</h2>
          <div className="space-y-2">
            {mapPool.map((mp) => (
              <div key={mp.mapName} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-950/60 px-3 py-2 text-xs">
                <div>
                  <span className="font-semibold text-white">{mp.displayName}</span>
                  <span className="ml-2 text-slate-400">{mp.wins}W-{mp.losses}L ({mp.matches}g)</span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-sky-400">CS {(mp.counterStrafePct ?? 0).toFixed(2)}%</span>
                  <span className="text-violet-300">Entry {(mp.openingWinPct ?? 0).toFixed(2)}%</span>
                  <span className={`font-bold ${mp.winratePct >= 55 ? 'text-emerald-400' : mp.winratePct < 45 ? 'text-red-400' : 'text-amber-300'}`}>
                    {(mp.winratePct ?? 0).toFixed(2)}% WR
                  </span>
                </div>
              </div>
            ))}
            {mapPool.length === 0 && <div className="text-xs text-slate-500">No map data yet.</div>}
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
          <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-white">
            <Flame className="h-4 w-4 text-orange-400" />
            Multikill Highlights (3K / 4K / ACE)
          </div>
          <div className="max-h-60 space-y-2 overflow-y-auto pr-1">
            {highlights.map((h, i) => (
              <div key={i} className="flex items-center justify-between gap-2 rounded-lg bg-slate-950/60 px-3 py-2 text-xs">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="shrink-0 rounded bg-amber-500/20 px-1.5 py-0.5 font-bold text-amber-300">{h.tag}</span>
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-white">{h.playerName}</div>
                    <div className="truncate text-[11px] text-slate-400">{h.mapDisplayName} • R{h.round} • {h.playedAtText}</div>
                  </div>
                </div>
                <button
                  onClick={() => onOpenReplay(h.matchId, h.round, Math.max(0, h.firstKillTick - 96))}
                  className="flex shrink-0 items-center gap-1 rounded-md bg-sky-500/15 px-2.5 py-1 font-medium text-sky-300 hover:bg-sky-500/25"
                >
                  <Play className="h-3 w-3" /> Watch
                </button>
              </div>
            ))}
            {highlights.length === 0 && <div className="text-xs text-slate-500">No 3K+ rounds recorded yet.</div>}
          </div>
        </div>
      </div>

      {/* Recent Matches */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
        <h2 className="mb-3 text-sm font-semibold text-white">Recent Matches</h2>
        <div className="space-y-2">
          {matches.map((mt) => {
            const res = mt.matchResult || 'Unknown';
            const isEditing = editingNoteId === mt.id;
            return (
              <div key={mt.id} className="flex flex-col justify-between gap-2.5 rounded-lg bg-slate-950/60 px-3.5 py-2.5 text-xs sm:flex-row sm:items-center">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className={`rounded px-2 py-0.5 font-bold ${
                    res === 'Win' ? 'bg-emerald-500/20 text-emerald-300' :
                    res === 'Loss' ? 'bg-red-500/20 text-red-300' : 'bg-slate-700 text-slate-300'
                  }`}>
                    {res}
                  </span>
                  <button
                    onClick={() => setDetailMatchId(mt.id)}
                    className="text-left hover:underline"
                    title="Open Match Report"
                  >
                    <span className="font-semibold text-white">{mt.mapDisplayName}</span>
                    <span className="ml-2 font-mono text-sky-300">{mt.scoreCt} - {mt.scoreT}</span>
                    <span className="ml-2 text-slate-400">{mt.source} • {mt.playedAtLocalText}</span>
                    {!isEditing && mt.customNote && (
                      <span className="ml-2 rounded bg-slate-800 px-1.5 py-0.5 text-[11px] text-amber-300">
                        {mt.customNote}
                      </span>
                    )}
                  </button>
                  {isEditing && (
                    <div className="flex items-center gap-1">
                      <input
                        value={noteDraft}
                        onChange={(e) => setNoteDraft(e.target.value)}
                        placeholder="Match note..."
                        className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-xs text-white"
                      />
                      <button
                        onClick={async () => {
                          await api.updateMatchNote(mt.id, noteDraft);
                          setEditingNoteId(null);
                          onDataChanged();
                        }}
                        className="rounded bg-emerald-500/20 p-1 text-emerald-300 hover:bg-emerald-500/35"
                        title="Save note"
                      >
                        <Check className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    onClick={() => setDetailMatchId(mt.id)}
                    className="flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 text-slate-200 hover:bg-slate-700"
                    title="View Round-by-Round Report"
                  >
                    <FileText className="h-3 w-3 text-sky-400" /> Report
                  </button>
                  <button
                    onClick={() => { setEditingNoteId(isEditing ? null : mt.id); setNoteDraft(mt.customNote || ''); }}
                    className="rounded-md border border-slate-700 bg-slate-800 p-1.5 text-slate-300 hover:bg-slate-700"
                    title="Edit match note"
                  >
                    <Edit3 className="h-3 w-3" />
                  </button>
                  <button
                    onClick={() => onOpenScoreboard(mt.id)}
                    className="flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 text-slate-200 hover:bg-slate-700"
                  >
                    <Users className="h-3 w-3" /> Squads
                  </button>
                  <button
                    onClick={() => onOpenReplay(mt.id)}
                    className="flex items-center gap-1 rounded-md bg-sky-500 px-2.5 py-1 font-semibold text-slate-950 hover:bg-sky-400"
                  >
                    <Play className="h-3 w-3" /> Replay
                  </button>
                  <button
                    onClick={async () => {
                      if (!confirm(`Delete ${mt.mapDisplayName} (${mt.scoreCt}-${mt.scoreT})?`)) return;
                      await api.deleteMatch(mt.id);
                      onDataChanged();
                    }}
                    className="rounded-md border border-red-500/30 bg-red-500/10 p-1.5 text-red-400 hover:bg-red-500/25"
                    title="Delete match"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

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

function KpiCard({
  title,
  tooltip,
  value,
  sub,
  accent,
  badge
}: {
  title: string;
  tooltip?: string;
  value: string;
  sub: string;
  accent: string;
  badge?: [string, 'emerald' | 'sky' | 'amber'];
}) {
  const badgeCls =
    badge?.[1] === 'emerald'
      ? 'bg-emerald-500/15 text-emerald-300'
      : badge?.[1] === 'sky'
        ? 'bg-sky-500/15 text-sky-300'
        : 'bg-amber-500/15 text-amber-300';

  return (
    <div title={tooltip} className="rounded-xl border border-slate-800 bg-slate-900/60 p-3.5 transition hover:border-slate-700">
      <div className="flex items-center justify-between gap-1">
        <span className="flex items-center gap-1 truncate text-[11px] font-medium text-slate-400">
          {title}
          {tooltip && <span className="cursor-help text-[9.5px] text-slate-500">ⓘ</span>}
        </span>
        {badge && <span className={`shrink-0 rounded px-1.5 py-0.5 text-[9.5px] font-bold ${badgeCls}`}>{badge[0]}</span>}
      </div>
      <div className={`mt-1 text-xl font-bold sm:text-2xl ${accent}`}>{value}</div>
      <div className="mt-0.5 truncate text-[10.5px] text-slate-400">{sub}</div>
    </div>
  );
}

function TiltRow({
  label,
  normal,
  tilted,
  invert = false,
  sampleNormal,
  sampleTilted
}: {
  label: string;
  normal: number;
  tilted: number;
  invert?: boolean;
  sampleNormal?: string;
  sampleTilted?: string;
}) {
  const worse = invert ? tilted > normal + 2 : tilted < normal - 2;
  return (
    <div className="flex items-center justify-between text-xs">
      <span className="text-slate-300">{label}</span>
      <div className="font-mono">
        <span className="text-slate-400">
          {normal.toFixed(1)}%{sampleNormal ? <span className="ml-0.5 text-[10px] text-slate-500">({sampleNormal})</span> : null}
        </span>
        <span className="mx-1.5 text-slate-600">→</span>
        <span className={worse ? 'font-bold text-red-400' : 'font-bold text-emerald-400'}>
          {tilted.toFixed(1)}%{sampleTilted ? <span className="ml-0.5 text-[10px] opacity-75">({sampleTilted})</span> : null}
        </span>
      </div>
    </div>
  );
}
