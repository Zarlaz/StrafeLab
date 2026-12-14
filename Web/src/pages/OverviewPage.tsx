import { useEffect, useState } from 'react';
import { Play, Users, Flame, AlertTriangle, Trash2, Edit3, Check, FileText } from 'lucide-react';
import { LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts';
import { api, MapPoolStat, MatchHighlight, MatchRecord, MatchTrendPoint, OverviewMetrics } from '../api/client';
import { EmptyOnboarding, ErrorBanner, LoadingSkeleton } from '../components/PageFeedback';
import MatchDetailModal from '../components/MatchDetailModal';

interface Props {
  steamId: string;
  timeframe: string;
  refreshKey: number;
  onOpenReplay: (matchId: number, round?: number, tick?: number) => void;
  onOpenScoreboard: (matchId: number) => void;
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
    matches: MatchRecord[];
  } | null>(null);
  const [error, setError] = useState('');
  const [reloadTick, setReloadTick] = useState(0);
  const [editingNoteId, setEditingNoteId] = useState<number | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [detailMatchId, setDetailMatchId] = useState<number | null>(null);

  useEffect(() => {
    setError('');
    api.overview(steamId, timeframe)
      .then(setData)
      .catch((e) => setError(e?.message || 'Failed to load overview analytics'));
  }, [steamId, timeframe, refreshKey, reloadTick]);

  if (error) {
    return <ErrorBanner message={error} onRetry={() => setReloadTick((n) => n + 1)} />;
  }

  if (!data) {
    return <LoadingSkeleton cards={4} />;
  }

  const { metrics: m, trends, mapPool, highlights, matches } = data;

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

  return (
    <div className="space-y-6">
      {/* KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard title="Matches Analyzed" value={String(m.totalMatches ?? 0)} sub={`${m.totalFirstShots ?? 0} first-shot duels`} accent="text-sky-400" />
        <KpiCard title="Counter-Strafe Acc" value={`${(m.counterStrafeAccuracyPct ?? 0).toFixed(1)}%`} sub="<= 34% weapon max speed" accent="text-emerald-400" />
        <KpiCard title="Overflick Rate" value={`${(m.overflickPct ?? 0).toFixed(1)}%`} sub={`Avg overshoot ${(m.avgOvershootDeg ?? 0).toFixed(2)}°`} accent="text-amber-400" />
        <KpiCard title="Opening Duel WR" value={`${(m.openingDuelWinratePct ?? 0).toFixed(1)}%`} sub={`${m.openingDuelsTotal ?? 0} opening duels`} accent="text-violet-400" />
      </div>

      {/* Trend Chart + Tilt Detector */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 lg:col-span-2">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white">Mechanics Trend (Recent Matches)</h2>
            <span className="text-xs text-slate-400">Counter-Strafe % vs Opening WR %</span>
          </div>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={trends}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="label" tick={{ fill: '#94a3b8', fontSize: 11 }} />
                <YAxis domain={[0, 100]} tick={{ fill: '#94a3b8', fontSize: 11 }} />
                <Tooltip contentStyle={{ backgroundColor: '#0f172a', border: '1px solid #334155', borderRadius: 8 }} />
                <Line type="monotone" dataKey="counterStrafePct" name="Counter-Strafe %" stroke="#38bdf8" strokeWidth={2.5} dot={{ r: 3 }} />
                <Line type="monotone" dataKey="openingWinPct" name="Opening WR %" stroke="#a855f7" strokeWidth={2} dot={{ r: 3 }} />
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
              Compares your mechanics during normal rounds vs tilted rounds after losing 3+ straight.
            </p>
            <div className="mt-4 space-y-3">
              <TiltRow label="Counter-Strafe" normal={tilt.normalCounterStrafePct} tilted={tilt.tiltedCounterStrafePct} />
              <TiltRow label="Overflick Rate" normal={tilt.normalOverflickPct} tilted={tilt.tiltedOverflickPct} invert />
              <TiltRow label="Opening Winrate" normal={tilt.normalOpeningWinPct} tilted={tilt.tiltedOpeningWinPct} />
            </div>
          </div>
          <div className={`mt-4 rounded-lg px-3 py-2 text-xs font-medium ${tiltDrop > 6 ? 'bg-red-500/15 text-red-300' : 'bg-emerald-500/15 text-emerald-300'}`}>
            {tiltDrop > 6
              ? `Counter-strafe drops ${tiltDrop.toFixed(1)}% when tilted — slow down your peeks.`
              : 'Composure looks solid under loss-streak pressure.'}
          </div>
        </div>
      </div>

      {/* Map Pool + Highlights */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
          <h2 className="mb-3 text-sm font-semibold text-white">Map Pool (Premier Ban Helper)</h2>
          <div className="space-y-2">
            {mapPool.map((mp) => (
              <div key={mp.mapName} className="flex items-center justify-between rounded-lg bg-slate-950/60 px-3 py-2 text-xs">
                <div>
                  <span className="font-semibold text-white">{mp.displayName}</span>
                  <span className="ml-2 text-slate-400">{mp.wins}W-{mp.losses}L ({mp.matches}g)</span>
                </div>
                <div className="flex items-center gap-4">
                  <span className="text-sky-400">CS {(mp.counterStrafePct ?? 0).toFixed(0)}%</span>
                  <span className="text-violet-300">Open {(mp.openingWinPct ?? 0).toFixed(0)}%</span>
                  <span className={`font-bold ${mp.winratePct >= 55 ? 'text-emerald-400' : mp.winratePct < 45 ? 'text-red-400' : 'text-amber-300'}`}>
                    {(mp.winratePct ?? 0).toFixed(0)}% WR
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
              <div key={i} className="flex items-center justify-between rounded-lg bg-slate-950/60 px-3 py-2 text-xs">
                <div className="flex items-center gap-2.5">
                  <span className="rounded bg-amber-500/20 px-1.5 py-0.5 font-bold text-amber-300">{h.tag}</span>
                  <div>
                    <div className="font-semibold text-white">{h.playerName}</div>
                    <div className="text-[11px] text-slate-400">{h.mapDisplayName} • Round {h.round} • {h.playedAtText}</div>
                  </div>
                </div>
                <button
                  onClick={() => onOpenReplay(h.matchId, h.round, Math.max(0, h.firstKillTick - 96))}
                  className="flex items-center gap-1 rounded-md bg-sky-500/15 px-2.5 py-1 font-medium text-sky-300 hover:bg-sky-500/25"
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
              <div key={mt.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-950/60 px-3.5 py-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-3">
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
                <div className="flex items-center gap-1.5">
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
                    <Users className="h-3 w-3" /> Scoreboard
                  </button>
                  <button
                    onClick={() => onOpenReplay(mt.id)}
                    className="flex items-center gap-1 rounded-md bg-sky-500 px-2.5 py-1 font-semibold text-slate-950 hover:bg-sky-400"
                  >
                    <Play className="h-3 w-3" /> 2D Replay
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

function KpiCard({ title, value, sub, accent }: { title: string; value: string; sub: string; accent: string }) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
      <div className="text-xs font-medium text-slate-400">{title}</div>
      <div className={`mt-1 text-2xl font-bold ${accent}`}>{value}</div>
      <div className="mt-1 text-[11px] text-slate-500">{sub}</div>
    </div>
  );
}

function TiltRow({ label, normal, tilted, invert = false }: { label: string; normal: number; tilted: number; invert?: boolean }) {
  const worse = invert ? tilted > normal + 2 : tilted < normal - 2;
  return (
    <div className="flex items-center justify-between text-xs">
      <span className="text-slate-300">{label}</span>
      <div className="font-mono">
        <span className="text-slate-400">{normal.toFixed(1)}%</span>
        <span className="mx-1.5 text-slate-600">→</span>
        <span className={worse ? 'font-bold text-red-400' : 'font-bold text-emerald-400'}>{tilted.toFixed(1)}%</span>
      </div>
    </div>
  );
}
