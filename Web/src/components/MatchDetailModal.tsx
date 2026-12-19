import { useEffect, useState } from 'react';
import { Bookmark, Check, Download, Flame, Play, Share2, Terminal, Trophy, X } from 'lucide-react';
import { Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis, CartesianGrid } from 'recharts';
import { api, MatchSummaryResponse, PlayerDetailedStats, shortWeaponTag } from '../api/client';
import { CHART_TOOLTIP_PROPS } from './chartTheme';
import { downloadMatchCardPng } from '../utils/matchCardCanvas';
import { ErrorBanner, LoadingSkeleton } from './PageFeedback';

interface Props {
  matchId: number;
  onClose: () => void;
  onOpenReplay: (matchId: number, round?: number, tick?: number) => void;
}

export default function MatchDetailModal({ matchId, onClose, onOpenReplay }: Props) {
  const [data, setData] = useState<MatchSummaryResponse | null>(null);
  const [error, setError] = useState('');
  const [copiedTick, setCopiedTick] = useState<number | null>(null);

  const copyConsoleTick = (tick: number) => {
    const t = Math.max(0, Math.round(tick));
    navigator.clipboard?.writeText(`demo_gototick ${t}`).catch(() => {});
    setCopiedTick(t);
    setTimeout(() => setCopiedTick((cur) => (cur === t ? null : cur)), 1800);
  };

  useEffect(() => {
    setError('');
    api.matchSummary(matchId)
      .then(setData)
      .catch((e) => setError(e?.message || 'Failed to load match summary'));
  }, [matchId]);

  const renderTeamBlock = (rows: PlayerDetailedStats[], title?: string, accent?: string) => (
    <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-950/60">
      {title && <div className={`border-b border-slate-800 px-3.5 py-2 text-[11px] font-bold uppercase ${accent}`}>{title}</div>}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-left text-xs">
          <thead className="border-b border-slate-800 bg-slate-900/80 text-[11px] text-slate-400">
            <tr>
              <th className="px-3.5 py-2">Player</th>
              <th className="px-2.5 py-2">Rating</th>
              <th className="px-2.5 py-2">K / A / D</th>
              <th className="px-2.5 py-2">ADR</th>
              <th className="px-2.5 py-2">KAST</th>
              <th className="px-2.5 py-2">Entry</th>
              <th className="px-2.5 py-2">Counter-Strafe</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {rows.map((p) => (
              <tr key={p.steamId} className="hover:bg-slate-800/40">
                <td className="px-3.5 py-2 font-semibold text-white">
                  <div className="flex items-center gap-1.5">
                    {p.isMvp && <Trophy className="h-3.5 w-3.5 text-amber-400" />}
                    <span>{p.playerName}</span>
                    <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[9.5px] font-normal text-slate-300">{p.roleBadge}</span>
                  </div>
                </td>
                <td className="px-2.5 py-2 font-mono font-bold text-sky-300">
                  {(p.score ?? 0).toFixed(2)} ({p.grade})
                </td>
                <td className="px-2.5 py-2 font-mono text-slate-200">{p.kills} / {p.assists} / {p.deaths}</td>
                <td className="px-2.5 py-2 font-mono font-semibold text-slate-100">{p.adr.toFixed(2)}</td>
                <td className="px-2.5 py-2 font-mono text-cyan-300">{p.kastPct.toFixed(2)}%</td>
                <td className="px-2.5 py-2 font-mono text-slate-300">{p.openingWins}-{p.openingLosses}</td>
                <td className="px-2.5 py-2 font-mono text-emerald-400">{(p.counterStrafePct ?? 0).toFixed(2)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );

  const hasTeams =
    data &&
    data.scoreboard.some((p) => p.finalTeam === 3) &&
    data.scoreboard.some((p) => p.finalTeam === 2);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-2 sm:p-4 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[92dvh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-700/80 bg-slate-900 shadow-2xl">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-4 py-3 sm:px-5">
          <div>
            {data ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-bold text-white sm:text-base">{data.match.mapDisplayName}</span>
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
              <>
                <button
                  onClick={() => api.exportMatchShare(matchId, data.match.mapName)}
                  className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700"
                  title="Export single match (.strafelab.json) to share with teammates"
                >
                  <Share2 className="h-3.5 w-3.5 text-emerald-400" /> Share
                </button>
                <button
                  onClick={() => downloadMatchCardPng(data)}
                  className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700"
                  title="Download shareable Discord Match Card PNG"
                >
                  <Download className="h-3.5 w-3.5 text-amber-400" /> Match Card
                </button>
                <button
                  onClick={() => {
                    onClose();
                    onOpenReplay(matchId);
                  }}
                  className="flex items-center gap-1.5 rounded-lg bg-sky-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400"
                >
                  <Play className="h-3.5 w-3.5" /> 2D Replay
                </button>
              </>
            )}
            <button onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-3.5 sm:p-5">
          {error && <ErrorBanner message={error} />}
          {!data && !error && <LoadingSkeleton cards={2} />}

          {data && (
            <>
              {/* Round-by-Round Clickable Timeline */}
              <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-1 text-xs">
                  <span className="font-semibold text-white">Round-by-Round Timeline</span>
                  <span className="text-[11px] text-slate-400">Tap any round to jump into 2D Replay</span>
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

              {/* Auto Post-Match Coaching Debrief */}
              {data.debrief && data.debrief.length > 0 && (
                <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
                  <div className="mb-2 text-xs font-semibold text-white">Post-Match Coaching Debrief</div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    {data.debrief.map((item, idx) => (
                      <div
                        key={idx}
                        className={`flex flex-col justify-between rounded-lg border p-2.5 text-xs ${
                          item.severity === 'strength'
                            ? 'border-emerald-500/30 bg-emerald-500/10'
                            : 'border-amber-500/30 bg-amber-500/10'
                        }`}
                      >
                        <div>
                          <div className={`font-bold ${item.severity === 'strength' ? 'text-emerald-300' : 'text-amber-300'}`}>
                            {item.title}
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-300">{item.detail}</div>
                        </div>
                        {item.round && (
                          <button
                            onClick={() => {
                              onClose();
                              onOpenReplay(matchId, item.round, item.tick);
                            }}
                            className="mt-2 self-start rounded bg-slate-900/90 px-2 py-0.5 text-[10.5px] font-semibold text-sky-300 hover:bg-slate-800"
                          >
                            Review R{item.round} →
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Team Economy & Buy-Type Graph */}
              {data.economies && data.economies.length > 0 && (
                <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-1 text-xs">
                    <span className="font-semibold text-white">Team Equipment Value by Round</span>
                    <span className="text-[11px] text-slate-400">CT (Blue) vs T (Amber) • Pistol / Eco / Force / Full-Buy</span>
                  </div>
                  <div className="h-40">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={data.economies}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                        <XAxis dataKey="round" tickFormatter={(r) => `R${r}`} tick={{ fill: '#94a3b8', fontSize: 10 }} />
                        <YAxis tickFormatter={(v) => `$${Math.round(v / 1000)}k`} tick={{ fill: '#94a3b8', fontSize: 10 }} width={38} />
                        <Tooltip
                          {...CHART_TOOLTIP_PROPS}
                          formatter={(value: any, name: any, props: any) => {
                            const buy = name === 'CT Equip' ? props?.payload?.ctBuyType : props?.payload?.tBuyType;
                            return [`$${Number(value).toLocaleString()} (${buy ?? ''})`, name];
                          }}
                          labelFormatter={(r) => `Round ${r}`}
                        />
                        <Line type="monotone" dataKey="ctEquipValue" name="CT Equip" stroke="#38bdf8" strokeWidth={2.2} dot={{ r: 2.5 }} />
                        <Line type="monotone" dataKey="tEquipValue" name="T Equip" stroke="#f59e0b" strokeWidth={2.2} dot={{ r: 2.5 }} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              )}

              {/* Match Scoreboard (Split by Team when available) */}
              {hasTeams ? (
                <div className="space-y-3">
                  {renderTeamBlock(data.scoreboard.filter((p) => p.finalTeam === 3), 'Team A — Counter-Terrorists', 'bg-sky-500/10 text-sky-300')}
                  {renderTeamBlock(data.scoreboard.filter((p) => p.finalTeam === 2), 'Team B — Terrorists', 'bg-amber-500/10 text-amber-300')}
                </div>
              ) : (
                renderTeamBlock(data.scoreboard)
              )}

              {/* Highlights + Opening Kills + Bookmarks */}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
                  <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-white">
                    <Flame className="h-3.5 w-3.5 text-orange-400" />
                    Highlights &amp; Entry Kills ({data.highlights.length + data.openingKills.length})
                  </div>
                  <div className="max-h-48 space-y-1.5 overflow-y-auto pr-1 text-xs">
                    {data.highlights.map((h, i) => (
                      <div key={`h_${i}`} className="flex items-center justify-between rounded bg-slate-900 px-2.5 py-1.5">
                        <div className="flex items-center gap-2">
                          <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">{h.tag}</span>
                          <span className="font-semibold text-white">{h.playerName}</span>
                          <span className="text-slate-400">R{h.round}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            onClick={() => copyConsoleTick(Math.max(0, h.firstKillTick - 96))}
                            title={`Copy CS2 console: demo_gototick ${Math.max(0, h.firstKillTick - 96)}`}
                            className="text-slate-400 hover:text-emerald-300"
                          >
                            {copiedTick === Math.max(0, h.firstKillTick - 96) ? (
                              <Check className="h-3.5 w-3.5 text-emerald-400" />
                            ) : (
                              <Terminal className="h-3.5 w-3.5" />
                            )}
                          </button>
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
