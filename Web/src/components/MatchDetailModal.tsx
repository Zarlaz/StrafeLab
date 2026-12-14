import { useEffect, useState } from 'react';
import { Bookmark, Flame, Play, Trophy, X } from 'lucide-react';
import { api, MatchSummaryResponse, shortWeaponTag } from '../api/client';
import { ErrorBanner, LoadingSkeleton } from './PageFeedback';

interface Props {
  matchId: number;
  onClose: () => void;
  onOpenReplay: (matchId: number, round?: number, tick?: number) => void;
}

export default function MatchDetailModal({ matchId, onClose, onOpenReplay }: Props) {
  const [data, setData] = useState<MatchSummaryResponse | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    setError('');
    api.matchSummary(matchId)
      .then(setData)
      .catch((e) => setError(e?.message || 'Failed to load match summary'));
  }, [matchId]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-700/80 bg-slate-900 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <div>
            {data ? (
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="text-base font-bold text-white">{data.match.mapDisplayName}</span>
                <span className="rounded bg-sky-500/20 px-2 py-0.5 font-mono text-xs font-bold text-sky-300">
                  CT {data.match.scoreCt} - {data.match.scoreT} T
                </span>
                <span className="text-xs text-slate-400">
                  {data.match.source} • {data.match.playedAtLocalText}
                </span>
              </div>
            ) : (
              <span className="text-sm font-semibold text-white">Match Report</span>
            )}
          </div>
          <div className="flex items-center gap-2">
            {data && (
              <button
                onClick={() => {
                  onClose();
                  onOpenReplay(matchId);
                }}
                className="flex items-center gap-1.5 rounded-lg bg-sky-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400"
              >
                <Play className="h-3.5 w-3.5" /> Open 2D Replay
              </button>
            )}
            <button onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {error && <ErrorBanner message={error} />}
          {!data && !error && <LoadingSkeleton cards={2} />}

          {data && (
            <>
              {/* Round-by-Round Clickable Timeline */}
              <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
                <div className="mb-2.5 flex items-center justify-between text-xs">
                  <span className="font-semibold text-white">Round-by-Round Timeline</span>
                  <span className="text-[11px] text-slate-400">Click any round to jump straight into 2D Replay</span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {data.rounds.map((r, i) => {
                    const win = data.winners[String(r)] ?? 0;
                    return (
                      <div key={r} className="flex items-center gap-1.5">
                        {r === 13 && i > 0 && <div className="mx-1 h-6 w-0.5 rounded bg-slate-600" />}
                        <button
                          onClick={() => {
                            onClose();
                            onOpenReplay(matchId, r);
                          }}
                          title={`Round ${r} (${win === 3 ? 'CT Win' : win === 2 ? 'T Win' : 'Unknown'}) — Click to watch`}
                          className={`flex h-8 w-8 flex-col items-center justify-center rounded-lg border text-[11px] font-bold transition hover:scale-105 ${
                            win === 3
                              ? 'border-sky-500/40 bg-sky-500/20 text-sky-200 hover:bg-sky-500/35'
                              : win === 2
                                ? 'border-amber-500/40 bg-amber-500/20 text-amber-200 hover:bg-amber-500/35'
                                : 'border-slate-700 bg-slate-800 text-slate-300'
                          }`}
                        >
                          <span>{r}</span>
                          <span className="text-[8px] font-normal opacity-75">{win === 3 ? 'CT' : win === 2 ? 'T' : '-'}</span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Match Scoreboard */}
              <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-950/60">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800 bg-slate-900/80 text-slate-400">
                    <tr>
                      <th className="px-4 py-2.5">Player</th>
                      <th className="px-3 py-2.5">Rating</th>
                      <th className="px-3 py-2.5">K / D</th>
                      <th className="px-3 py-2.5">HS%</th>
                      <th className="px-3 py-2.5">Counter-Strafe</th>
                      <th className="px-3 py-2.5">Opening WR</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {data.scoreboard.map((p) => (
                      <tr key={p.steamId} className="hover:bg-slate-800/40">
                        <td className="px-4 py-2 font-semibold text-white">
                          <div className="flex items-center gap-1.5">
                            {p.isMvp && <Trophy className="h-3.5 w-3.5 text-amber-400" />}
                            {p.playerName}
                          </div>
                        </td>
                        <td className="px-3 py-2 font-mono font-bold text-sky-300">
                          {(p.score ?? 0).toFixed(1)} ({p.grade})
                        </td>
                        <td className="px-3 py-2 font-mono text-slate-200">{p.kills} / {p.deaths}</td>
                        <td className="px-3 py-2 font-mono text-slate-300">{(p.headshotPct ?? 0).toFixed(0)}%</td>
                        <td className="px-3 py-2 font-mono text-emerald-400">{(p.counterStrafePct ?? 0).toFixed(1)}%</td>
                        <td className="px-3 py-2 font-mono text-violet-300">{(p.openingDuelWinPct ?? 0).toFixed(1)}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Highlights + Opening Kills + Bookmarks */}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
                  <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-white">
                    <Flame className="h-3.5 w-3.5 text-orange-400" />
                    Highlights &amp; Opening Kills ({data.highlights.length + data.openingKills.length})
                  </div>
                  <div className="max-h-48 space-y-1.5 overflow-y-auto pr-1 text-xs">
                    {data.highlights.map((h, i) => (
                      <div key={`h_${i}`} className="flex items-center justify-between rounded bg-slate-900 px-2.5 py-1.5">
                        <div className="flex items-center gap-2">
                          <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">{h.tag}</span>
                          <span className="font-semibold text-white">{h.playerName}</span>
                          <span className="text-slate-400">R{h.round}</span>
                        </div>
                        <button
                          onClick={() => {
                            onClose();
                            onOpenReplay(matchId, h.round, Math.max(0, h.firstKillTick - 96));
                          }}
                          className="text-sky-400 hover:underline"
                        >
                          Watch
                        </button>
                      </div>
                    ))}
                    {data.openingKills.slice(0, 12).map((ok) => (
                      <div key={`ok_${ok.id}`} className="flex items-center justify-between rounded bg-slate-900/70 px-2.5 py-1.5">
                        <div className="truncate pr-2 text-slate-300">
                          <span className="mr-1.5 font-mono text-slate-500">R{ok.round}</span>
                          <span className="font-medium text-white">{ok.actorName}</span>
                          <span className="mx-1 text-slate-500">[{shortWeaponTag(ok.weapon)}]</span>
                          <span>{ok.targetName}</span>
                        </div>
                        <button
                          onClick={() => {
                            onClose();
                            onOpenReplay(matchId, ok.round, Math.max(0, ok.tick - 96));
                          }}
                          className="shrink-0 text-sky-400 hover:underline"
                        >
                          Watch
                        </button>
                      </div>
                    ))}
                    {data.highlights.length === 0 && data.openingKills.length === 0 && (
                      <div className="text-slate-500">No highlights recorded for this match.</div>
                    )}
                  </div>
                </div>

                <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
                  <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-white">
                    <Bookmark className="h-3.5 w-3.5 text-amber-400" />
                    VOD Bookmarks ({data.bookmarks.length})
                  </div>
                  <div className="max-h-48 space-y-1.5 overflow-y-auto pr-1 text-xs">
                    {data.bookmarks.map((bm) => (
                      <div key={bm.id} className="flex items-center justify-between rounded bg-slate-900 px-2.5 py-1.5">
                        <div>
                          <span className="font-mono text-amber-300">R{bm.round}</span>
                          <span className="ml-2 text-slate-200">{bm.note}</span>
                        </div>
                        <button
                          onClick={() => {
                            onClose();
                            onOpenReplay(matchId, bm.round, bm.tick);
                          }}
                          className="text-sky-400 hover:underline"
                        >
                          Jump
                        </button>
                      </div>
                    ))}
                    {data.bookmarks.length === 0 && (
                      <div className="text-slate-500">No VOD bookmarks yet. Press B inside 2D Replay to add one.</div>
                    )}
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
