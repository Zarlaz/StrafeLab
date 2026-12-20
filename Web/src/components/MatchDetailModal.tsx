import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowUpDown,
  Bookmark,
  Check,
  Clock,
  Coins,
  Crosshair,
  Download,
  Flame,
  PauseCircle,
  Play,
  Share2,
  Shield,
  Skull,
  Sparkles,
  Swords,
  Terminal,
  Trophy,
  X
} from 'lucide-react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts';
import { api, MatchSummaryResponse, PlayerDetailedStats, RoundEconomyInfo, shortWeaponTag } from '../api/client';
import { CHART_TOOLTIP_PROPS } from './chartTheme';
import { downloadMatchCardPng } from '../utils/matchCardCanvas';
import { ErrorBanner, LoadingSkeleton } from './PageFeedback';

interface Props {
  matchId: number;
  onClose: () => void;
  onOpenReplay: (matchId: number, round?: number, tick?: number) => void;
}

type ModalTab = 'scoreboard' | 'h2h' | 'economy' | 'highlights';
type SortKey =
  | 'score'
  | 'kills'
  | 'assists'
  | 'deaths'
  | 'kdRatio'
  | 'killsPerRound'
  | 'headshotPct'
  | 'adr'
  | 'kastPct'
  | 'openingWins'
  | 'counterStrafePct';

function shortBuyTag(buy?: string): string {
  switch (buy) {
    case 'Pistol':
      return 'P';
    case 'Eco':
      return 'E';
    case 'Force':
      return 'F';
    case 'Full-Buy':
      return 'FB';
    default:
      return '-';
  }
}

function renderWinReasonIcon(reason?: string) {
  switch (reason) {
    case 'BombExploded':
      return <Flame className="h-2.5 w-2.5 text-orange-400" />;
    case 'BombDefused':
      return <Shield className="h-2.5 w-2.5 text-sky-300" />;
    case 'Time':
      return <Clock className="h-2.5 w-2.5 text-emerald-300" />;
    default:
      return <Skull className="h-2.5 w-2.5 opacity-80" />;
  }
}

function gradeBadgeClass(grade: string): string {
  if (grade === 'S+' || grade === 'S') return 'bg-amber-500/20 text-amber-300 border-amber-500/40';
  if (grade === 'A') return 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40';
  if (grade === 'B') return 'bg-sky-500/20 text-sky-300 border-sky-500/40';
  if (grade === 'C') return 'bg-slate-700/60 text-slate-200 border-slate-600/60';
  return 'bg-rose-500/20 text-rose-300 border-rose-500/40';
}

export default function MatchDetailModal({ matchId, onClose, onOpenReplay }: Props) {
  const [data, setData] = useState<MatchSummaryResponse | null>(null);
  const [error, setError] = useState('');
  const [copiedTick, setCopiedTick] = useState<number | null>(null);
  const [activeTab, setActiveTab] = useState<ModalTab>('scoreboard');
  const [sortKey, setSortKey] = useState<SortKey>('score');
  const [sortAsc, setSortAsc] = useState(false);
  const [selectedRound, setSelectedRound] = useState<number | null>(null);
  const [compareLeftSid, setCompareLeftSid] = useState<string>('');
  const [compareRightSid, setCompareRightSid] = useState<string>('');

  const copyConsoleTick = (tick: number) => {
    const t = Math.max(0, Math.round(tick));
    navigator.clipboard?.writeText(`demo_gototick ${t}`).catch(() => {});
    setCopiedTick(t);
    setTimeout(() => setCopiedTick((cur) => (cur === t ? null : cur)), 1800);
  };

  useEffect(() => {
    setError('');
    setActiveTab('scoreboard');
    setSelectedRound(null);
    setCompareLeftSid('');
    setCompareRightSid('');
    api
      .matchSummary(matchId)
      .then((res) => {
        setData(res);
        if (res.scoreboard.length > 0) {
          const left =
            res.scoreboard.find((p) => p.steamId === res.match.targetSteamId) ?? res.scoreboard[0];
          const right =
            res.scoreboard.find((p) => p.steamId !== left.steamId && p.finalTeam !== left.finalTeam) ??
            res.scoreboard.find((p) => p.steamId !== left.steamId) ??
            left;
          setCompareLeftSid(left.steamId);
          setCompareRightSid(right.steamId);
        }
      })
      .catch((e) => setError(e?.message || 'Failed to load match summary'));
  }, [matchId]);

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortAsc((v) => !v);
    } else {
      setSortKey(key);
      setSortAsc(key === 'deaths');
    }
  };

  const econByRound = useMemo(() => {
    const map = new Map<number, RoundEconomyInfo>();
    for (const ec of data?.economies ?? []) map.set(ec.round, ec);
    return map;
  }, [data]);

  const ecoBreakerSet = useMemo(() => new Set(data?.matchEconomy?.ecoBreakerRounds ?? []), [data]);
  const zeroImpactSet = useMemo(() => new Set(data?.matchEconomy?.zeroImpactExpensiveDeathRounds ?? []), [data]);
  const pauseRoundsSet = useMemo(() => new Set((data?.pauseSegments ?? []).map((p) => p.round)), [data]);

  const playerTeamBySid = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of data?.scoreboard ?? []) m.set(p.steamId, p.finalTeam ?? 0);
    return m;
  }, [data]);

  const killMatrixMap = useMemo(() => {
    const m = new Map<string, { kills: number; headshots: number }>();
    for (const entry of data?.killMatrix ?? []) {
      m.set(`${entry.attackerSteamId}__${entry.victimSteamId}`, {
        kills: entry.kills,
        headshots: entry.headshots
      });
    }
    return m;
  }, [data]);

  const dmgPer1kBySid = useMemo(() => {
    const acc = new Map<string, { dmg: number; spent: number }>();
    for (const pe of data?.playerRoundEconomies ?? []) {
      const cur = acc.get(pe.steamId) ?? { dmg: 0, spent: 0 };
      cur.dmg += pe.damageDealt;
      cur.spent += pe.cashSpent;
      acc.set(pe.steamId, cur);
    }
    const res = new Map<string, number>();
    for (const [sid, v] of acc.entries()) {
      res.set(sid, v.spent > 0 ? Math.round((v.dmg / v.spent) * 10000) / 10 : 0);
    }
    return res;
  }, [data]);

  // Compute match leaders for the FACEIT MVP & Leaders strip
  const leaders = useMemo(() => {
    if (!data || data.scoreboard.length === 0) return null;
    const board = data.scoreboard;
    const mvp = board.find((p) => p.isMvp) ?? board[0];
    const topFragger = [...board].sort((a, b) => b.kills - a.kills || b.adr - a.adr)[0];
    const topAdr = [...board].sort((a, b) => b.adr - a.adr)[0];
    const topEntry = [...board].sort((a, b) => b.openingWins - a.openingWins || b.openingDuelWinPct - a.openingDuelWinPct)[0];

    let topEfficiency: { name: string; dmgPer1k: number } | null = null;
    if (data.playerRoundEconomies && data.playerRoundEconomies.length > 0) {
      const spendBySid = new Map<string, { dmg: number; spent: number }>();
      for (const pe of data.playerRoundEconomies) {
        const cur = spendBySid.get(pe.steamId) ?? { dmg: 0, spent: 0 };
        cur.dmg += pe.damageDealt;
        cur.spent += pe.cashSpent;
        spendBySid.set(pe.steamId, cur);
      }
      for (const p of board) {
        const s = spendBySid.get(p.steamId);
        if (s && s.spent >= 5000) {
          const val = (s.dmg / s.spent) * 1000;
          if (!topEfficiency || val > topEfficiency.dmgPer1k) {
            topEfficiency = { name: p.playerName, dmgPer1k: val };
          }
        }
      }
    }
    return { mvp, topFragger, topAdr, topEntry, topEfficiency };
  }, [data]);

  const sortRows = (rows: PlayerDetailedStats[]) => {
    return [...rows].sort((a, b) => {
      const av = Number(a[sortKey] ?? 0);
      const bv = Number(b[sortKey] ?? 0);
      return sortAsc ? av - bv : bv - av;
    });
  };

  const renderTeamBlock = (
    rawRows: PlayerDetailedStats[],
    teamTitle: string,
    teamAccent: 'ct' | 't' | 'neutral',
    isWinner?: boolean,
    teamScore?: number
  ) => {
    const rows = sortRows(rawRows);
    const totalK = rows.reduce((s, r) => s + r.kills, 0);
    const totalA = rows.reduce((s, r) => s + r.assists, 0);
    const totalD = rows.reduce((s, r) => s + r.deaths, 0);
    const avgAdr = rows.length ? rows.reduce((s, r) => s + r.adr, 0) / rows.length : 0;
    const avgKast = rows.length ? rows.reduce((s, r) => s + r.kastPct, 0) / rows.length : 0;
    const avgHs = rows.length ? rows.reduce((s, r) => s + r.headshotPct, 0) / rows.length : 0;
    const avgCs = rows.length ? rows.reduce((s, r) => s + r.counterStrafePct, 0) / rows.length : 0;
    const avgRating = rows.length ? rows.reduce((s, r) => s + (r.hltvRating ?? 0), 0) / rows.length : 0;
    const targetSid = data?.match.targetSteamId;

    const headerBg =
      teamAccent === 'ct'
        ? 'bg-gradient-to-r from-sky-500/15 via-slate-900 to-slate-900 border-sky-500/30'
        : teamAccent === 't'
          ? 'bg-gradient-to-r from-amber-500/15 via-slate-900 to-slate-900 border-amber-500/30'
          : 'bg-slate-900 border-slate-800';

    const cols: { key: SortKey; label: string }[] = [
      { key: 'kills', label: 'K' },
      { key: 'assists', label: 'A' },
      { key: 'deaths', label: 'D' },
      { key: 'kdRatio', label: 'K/D' },
      { key: 'killsPerRound', label: 'K/R' },
      { key: 'headshotPct', label: 'HS%' },
      { key: 'adr', label: 'ADR' },
      { key: 'kastPct', label: 'KAST' },
      { key: 'openingWins', label: 'Entry' },
      { key: 'counterStrafePct', label: 'CS%' },
      { key: 'score', label: 'Rating' }
    ];

    return (
      <div className="overflow-hidden rounded-xl border border-slate-800/90 bg-[#0d1117]">
        <div className={`flex items-center justify-between border-b px-4 py-2.5 ${headerBg}`}>
          <div className="flex items-center gap-2.5">
            <span
              className={`h-2.5 w-2.5 rounded-full ${
                teamAccent === 'ct' ? 'bg-sky-400' : teamAccent === 't' ? 'bg-amber-400' : 'bg-slate-400'
              }`}
            />
            <span className="text-xs font-bold uppercase tracking-wider text-white">{teamTitle}</span>
            {isWinner && (
              <span className="rounded bg-orange-500/20 px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-orange-300 ring-1 ring-orange-500/40">
                Winner
              </span>
            )}
          </div>
          {teamScore !== undefined && (
            <span className="font-mono text-sm font-black text-white">{teamScore}</span>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[780px] text-left text-xs tabular-nums">
            <thead className="border-b border-slate-800/80 bg-slate-900/90 text-[10.5px] uppercase tracking-wider text-slate-400">
              <tr>
                <th className="px-4 py-2 font-semibold">Player</th>
                {cols.map((c) => (
                  <th key={c.key} className="px-2 py-2 text-right font-semibold">
                    <button
                      onClick={() => handleSort(c.key)}
                      className={`inline-flex items-center gap-0.5 transition hover:text-white ${
                        sortKey === c.key ? 'text-orange-400' : ''
                      }`}
                    >
                      {c.label}
                      <ArrowUpDown className="h-2.5 w-2.5 opacity-60" />
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {rows.map((p, idx) => {
                const isTarget = Boolean(targetSid && p.steamId === targetSid);
                return (
                  <tr
                    key={p.steamId}
                    className={`transition hover:bg-slate-800/45 ${
                      isTarget ? 'bg-orange-500/[0.07]' : ''
                    }`}
                  >
                    <td className="px-4 py-2.5">
                      <div className="flex items-center gap-2">
                        {p.isMvp ? (
                          <Trophy className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                        ) : (
                          <span className="inline-block h-3.5 w-3.5 shrink-0 text-center font-mono text-[10px] text-slate-500">
                            #{idx + 1}
                          </span>
                        )}
                        <span className={`font-semibold ${isTarget ? 'text-orange-300' : 'text-white'}`}>
                          {p.playerName}
                        </span>
                        {isTarget && (
                          <span className="rounded bg-orange-500/20 px-1 py-0.5 text-[9px] font-bold uppercase text-orange-300">
                            You
                          </span>
                        )}
                        <span className="rounded bg-slate-800/90 px-1.5 py-0.5 text-[9.5px] text-slate-300">
                          {p.roleBadge}
                        </span>
                      </div>
                    </td>
                    <td className="px-2 py-2.5 text-right font-mono font-bold text-white">{p.kills}</td>
                    <td className="px-2 py-2.5 text-right font-mono text-slate-300">{p.assists}</td>
                    <td className="px-2 py-2.5 text-right font-mono text-slate-300">{p.deaths}</td>
                    <td
                      className={`px-2 py-2.5 text-right font-mono font-semibold ${
                        p.kdRatio >= 1.15 ? 'text-emerald-400' : p.kdRatio < 0.85 ? 'text-rose-400' : 'text-slate-200'
                      }`}
                    >
                      {p.kdRatio.toFixed(2)}
                    </td>
                    <td className="px-2 py-2.5 text-right font-mono text-slate-300">
                      {(p.killsPerRound ?? 0).toFixed(2)}
                    </td>
                    <td className="px-2 py-2.5 text-right font-mono text-slate-300">{p.headshotPct.toFixed(0)}%</td>
                    <td className="px-2 py-2.5 text-right font-mono font-semibold text-white">{p.adr.toFixed(1)}</td>
                    <td className="px-2 py-2.5 text-right font-mono text-cyan-300">{p.kastPct.toFixed(0)}%</td>
                    <td className="px-2 py-2.5 text-right font-mono text-slate-300">
                      {p.openingWins}-{p.openingLosses}
                    </td>
                    <td className="px-2 py-2.5 text-right font-mono text-emerald-400">
                      {(p.counterStrafePct ?? 0).toFixed(0)}%
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <span
                        className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[11px] font-bold ${gradeBadgeClass(
                          p.grade
                        )}`}
                      >
                        {(p.hltvRating ?? 0).toFixed(2)}
                        <span className="text-[9.5px] opacity-85">{p.grade}</span>
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
            {rows.length > 0 && (
              <tfoot className="border-t border-slate-700/80 bg-slate-900/70 font-mono text-[11px] text-slate-400">
                <tr>
                  <td className="px-4 py-2 font-sans text-[10.5px] font-semibold uppercase tracking-wide text-slate-400">
                    Team Totals / Avg
                  </td>
                  <td className="px-2 py-2 text-right font-semibold text-slate-200">{totalK}</td>
                  <td className="px-2 py-2 text-right">{totalA}</td>
                  <td className="px-2 py-2 text-right">{totalD}</td>
                  <td className="px-2 py-2 text-right">{(totalK / Math.max(1, totalD)).toFixed(2)}</td>
                  <td className="px-2 py-2 text-right">—</td>
                  <td className="px-2 py-2 text-right">{avgHs.toFixed(0)}%</td>
                  <td className="px-2 py-2 text-right font-semibold text-slate-200">{avgAdr.toFixed(1)}</td>
                  <td className="px-2 py-2 text-right">{avgKast.toFixed(0)}%</td>
                  <td className="px-2 py-2 text-right">—</td>
                  <td className="px-2 py-2 text-right">{avgCs.toFixed(0)}%</td>
                  <td className="px-3 py-2 text-right font-semibold text-slate-200">{avgRating.toFixed(2)}</td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>
    );
  };

  const ctPlayers = data ? data.scoreboard.filter((p) => p.finalTeam === 3) : [];
  const tPlayers = data ? data.scoreboard.filter((p) => p.finalTeam === 2) : [];
  const hasTeams = ctPlayers.length > 0 && tPlayers.length > 0;
  const ctWonMatch = Boolean(data && data.match.scoreCt > data.match.scoreT);
  const tWonMatch = Boolean(data && data.match.scoreT > data.match.scoreCt);

  const teamCtName = ctPlayers[0] ? `TEAM ${ctPlayers[0].playerName.toUpperCase()}` : 'TEAM CT';
  const teamTName = tPlayers[0] ? `TEAM ${tPlayers[0].playerName.toUpperCase()}` : 'TEAM T';

  const resultLabel = data?.match.matchResult?.toUpperCase() || '';
  const resultStyle =
    resultLabel === 'WIN'
      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
      : resultLabel === 'LOSS'
        ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
        : 'bg-slate-700/60 text-slate-200 border-slate-600';

  const chartData = useMemo(() => {
    return (data?.economies ?? []).map((ec) => ({
      ...ec,
      winnerSide: ec.winnerSide || (data?.winners[String(ec.round)] === 3 ? 'CT' : data?.winners[String(ec.round)] === 2 ? 'T' : '')
    }));
  }, [data]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-2 backdrop-blur-sm sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[94dvh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-slate-700/80 bg-[#0b0e14] shadow-2xl">
        {/* FACEIT-Style Hero Match Banner */}
        <div className="relative border-b border-slate-800 bg-gradient-to-b from-[#161b26] via-[#11151e] to-[#0b0e14] px-4 py-4 sm:px-6">
          {/* Top Action Bar */}
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs">
              <span className="rounded bg-orange-500/20 px-2 py-0.5 font-extrabold uppercase tracking-wider text-orange-400 ring-1 ring-orange-500/30">
                {data?.match.source || 'Match Room'}
              </span>
              {data && (
                <>
                  <span className="font-bold text-white">{data.match.mapDisplayName}</span>
                  <span className="text-slate-500">•</span>
                  <span className="text-slate-400">{data.match.playedAtLocalText}</span>
                  {resultLabel && resultLabel !== 'UNKNOWN' && (
                    <span className={`rounded border px-2 py-0.5 text-[10px] font-extrabold tracking-wider ${resultStyle}`}>
                      {resultLabel === 'WIN' ? 'VICTORY' : resultLabel === 'LOSS' ? 'DEFEAT' : resultLabel}
                    </span>
                  )}
                  {(data.pauseSegments?.length ?? 0) > 0 && (
                    <span
                      className="inline-flex items-center gap-1 rounded border border-violet-500/35 bg-violet-500/15 px-2 py-0.5 text-[10px] font-bold text-violet-300"
                      title={`${data.pauseSegments!.length} tactical/technical pause(s) detected and compressed`}
                    >
                      <PauseCircle className="h-3 w-3" />
                      {data.pauseSegments!.length} Pause{data.pauseSegments!.length === 1 ? '' : 's'}
                    </span>
                  )}
                </>
              )}
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2">
              {data && (
                <>
                  <button
                    onClick={() => api.exportMatchShare(matchId, data.match.mapName)}
                    className="flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-800/80 px-2.5 py-1.5 text-xs font-semibold text-slate-200 transition hover:bg-slate-700"
                    title="Export single match (.strafelab.json) to share with teammates"
                  >
                    <Share2 className="h-3.5 w-3.5 text-emerald-400" />
                    <span className="hidden sm:inline">Share</span>
                  </button>
                  <button
                    onClick={() => downloadMatchCardPng(data)}
                    className="flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-800/80 px-2.5 py-1.5 text-xs font-semibold text-slate-200 transition hover:bg-slate-700"
                    title="Download shareable Discord Match Card PNG"
                  >
                    <Download className="h-3.5 w-3.5 text-amber-400" />
                    <span className="hidden sm:inline">Match Card</span>
                  </button>
                  <button
                    onClick={() => {
                      onClose();
                      onOpenReplay(matchId);
                    }}
                    className="flex items-center gap-1.5 rounded-lg bg-orange-500 px-3 py-1.5 text-xs font-bold text-slate-950 transition hover:bg-orange-400"
                  >
                    <Play className="h-3.5 w-3.5 fill-current" /> 2D Replay
                  </button>
                </>
              )}
              <button
                onClick={onClose}
                className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Centered FACEIT Scoreline */}
          {data && (
            <div className="flex flex-col items-center gap-2 py-1">
              <div className="grid w-full max-w-2xl grid-cols-3 items-center gap-2">
                <div className="text-right">
                  <div className="truncate text-xs font-extrabold tracking-wider text-sky-300 sm:text-sm">
                    {teamCtName}
                  </div>
                  <div className="text-[10px] font-medium text-slate-400">Counter-Terrorists</div>
                </div>

                <div className="flex items-center justify-center gap-3 font-mono">
                  <span
                    className={`text-3xl font-black sm:text-4xl ${
                      ctWonMatch ? 'text-white' : 'text-slate-400'
                    }`}
                  >
                    {data.match.scoreCt}
                  </span>
                  <span className="text-lg font-bold text-slate-600">:</span>
                  <span
                    className={`text-3xl font-black sm:text-4xl ${
                      tWonMatch ? 'text-white' : 'text-slate-400'
                    }`}
                  >
                    {data.match.scoreT}
                  </span>
                </div>

                <div className="text-left">
                  <div className="truncate text-xs font-extrabold tracking-wider text-amber-300 sm:text-sm">
                    {teamTName}
                  </div>
                  <div className="text-[10px] font-medium text-slate-400">Terrorists</div>
                </div>
              </div>

              {/* Half-by-Half Score Splits */}
              {data.halfScores && (
                <div className="flex flex-wrap items-center justify-center gap-2 font-mono text-[11px] text-slate-400">
                  <span className="rounded bg-slate-900/90 px-2 py-0.5 ring-1 ring-slate-800">
                    1st Half{' '}
                    <span className="font-bold text-sky-300">{data.halfScores.firstHalfCt}</span>-
                    <span className="font-bold text-amber-300">{data.halfScores.firstHalfT}</span>
                  </span>
                  <span className="rounded bg-slate-900/90 px-2 py-0.5 ring-1 ring-slate-800">
                    2nd Half{' '}
                    <span className="font-bold text-sky-300">{data.halfScores.secondHalfCt}</span>-
                    <span className="font-bold text-amber-300">{data.halfScores.secondHalfT}</span>
                  </span>
                  {data.halfScores.hasOvertime && (
                    <span className="rounded bg-orange-500/15 px-2 py-0.5 text-orange-300 ring-1 ring-orange-500/30">
                      OT {data.halfScores.overtimeCt}-{data.halfScores.overtimeT}
                    </span>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Sub-Tabs Navigation */}
          <div className="mt-3 flex flex-wrap items-center gap-1 border-t border-slate-800/80 pt-3">
            {[
              { id: 'scoreboard' as const, label: 'Scoreboard', icon: Trophy },
              { id: 'h2h' as const, label: 'Head-to-Head', icon: Swords },
              { id: 'economy' as const, label: 'Economy & Buys', icon: Coins },
              {
                id: 'highlights' as const,
                label: `Highlights & Coaching${data ? ` (${(data.debrief?.length ?? 0) + data.highlights.length})` : ''}`,
                icon: Sparkles
              }
            ].map((t) => {
              const Icon = t.icon;
              const active = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  onClick={() => setActiveTab(t.id)}
                  className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                    active
                      ? 'bg-orange-500/15 text-orange-300 ring-1 ring-orange-500/40'
                      : 'text-slate-400 hover:bg-slate-800/70 hover:text-slate-200'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {t.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
          {error && <ErrorBanner message={error} />}
          {!data && !error && <LoadingSkeleton cards={3} />}

          {/* TAB 1: SCOREBOARD (FACEIT-STYLE) */}
          {data && activeTab === 'scoreboard' && (
            <>
              {/* MVP & Match Leaders Strip */}
              {leaders && (
                <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
                  <div className="rounded-xl border border-amber-500/35 bg-gradient-to-br from-amber-500/15 to-[#0d1117] p-3">
                    <div className="flex items-center justify-between text-[10.5px] font-bold uppercase tracking-wider text-amber-300">
                      <span>Match MVP</span>
                      <Trophy className="h-3.5 w-3.5" />
                    </div>
                    <div className="mt-1 truncate text-sm font-extrabold text-white">{leaders.mvp.playerName}</div>
                    <div className="mt-0.5 font-mono text-[11px] text-amber-200/90">
                      {(leaders.mvp.hltvRating ?? 0).toFixed(2)} Rating • {leaders.mvp.kills}/{leaders.mvp.assists}/
                      {leaders.mvp.deaths} • {leaders.mvp.adr.toFixed(0)} ADR
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-800 bg-[#0d1117] p-3">
                    <div className="flex items-center justify-between text-[10.5px] font-bold uppercase tracking-wider text-slate-400">
                      <span>Top Fragger</span>
                      <Crosshair className="h-3.5 w-3.5 text-sky-400" />
                    </div>
                    <div className="mt-1 truncate text-sm font-bold text-white">{leaders.topFragger.playerName}</div>
                    <div className="mt-0.5 font-mono text-[11px] text-slate-300">
                      {leaders.topFragger.kills} Kills • {leaders.topFragger.headshotPct.toFixed(0)}% HS
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-800 bg-[#0d1117] p-3">
                    <div className="flex items-center justify-between text-[10.5px] font-bold uppercase tracking-wider text-slate-400">
                      <span>Damage Leader</span>
                      <Flame className="h-3.5 w-3.5 text-orange-400" />
                    </div>
                    <div className="mt-1 truncate text-sm font-bold text-white">{leaders.topAdr.playerName}</div>
                    <div className="mt-0.5 font-mono text-[11px] text-slate-300">
                      {leaders.topAdr.adr.toFixed(1)} ADR • {leaders.topAdr.kastPct.toFixed(0)}% KAST
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-800 bg-[#0d1117] p-3">
                    <div className="flex items-center justify-between text-[10.5px] font-bold uppercase tracking-wider text-slate-400">
                      <span>{leaders.topEfficiency ? 'Best Cost Efficiency' : 'Entry Leader'}</span>
                      <Coins className="h-3.5 w-3.5 text-emerald-400" />
                    </div>
                    {leaders.topEfficiency ? (
                      <>
                        <div className="mt-1 truncate text-sm font-bold text-white">{leaders.topEfficiency.name}</div>
                        <div className="mt-0.5 font-mono text-[11px] text-emerald-300">
                          {leaders.topEfficiency.dmgPer1k.toFixed(1)} DMG / $1k spent
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="mt-1 truncate text-sm font-bold text-white">{leaders.topEntry.playerName}</div>
                        <div className="mt-0.5 font-mono text-[11px] text-slate-300">
                          {leaders.topEntry.openingWins}-{leaders.topEntry.openingLosses} Opening Duels
                        </div>
                      </>
                    )}
                  </div>
                </div>
              )}

              {/* FACEIT Round-by-Round Timeline with Win-Reason Icons & Killfeed Drawer */}
              <div className="rounded-xl border border-slate-800 bg-[#0d1117] p-3.5">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-white">Round History</span>
                  <span className="text-[11px] text-slate-400">
                    Click any round to inspect its killfeed &amp; jump into 2D Replay
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {data.rounds.map((r, i) => {
                    const win = data.winners[String(r)] ?? 0;
                    const ec = econByRound.get(r);
                    const isSelected = selectedRound === r;
                    const hasPause = pauseRoundsSet.has(r);
                    return (
                      <div key={r} className="flex items-center gap-1.5">
                        {(r === 13 || r === 25) && i > 0 && (
                          <div className="mx-1 flex flex-col items-center">
                            <span className="text-[8px] font-bold uppercase text-slate-500">
                              {r === 13 ? 'HT' : 'OT'}
                            </span>
                            <div className="h-6 w-0.5 rounded bg-slate-600" />
                          </div>
                        )}
                        <button
                          onClick={() => setSelectedRound((cur) => (cur === r ? null : r))}
                          title={`Round ${r} • ${win === 3 ? 'CT Win' : win === 2 ? 'T Win' : 'Unknown'}${
                            ec?.winReason && ec.winReason !== 'Unknown' ? ` (${ec.winReason})` : ''
                          }${ec ? ` • CT ${ec.ctBuyType} vs T ${ec.tBuyType}` : ''}${
                            hasPause ? ' • Timeout / Pause' : ''
                          } — Click for killfeed`}
                          className={`relative flex h-10 w-8 flex-col items-center justify-center gap-0.5 rounded-lg border text-[10px] font-bold transition hover:scale-105 ${
                            isSelected
                              ? 'border-orange-400 bg-orange-500/25 text-white ring-2 ring-orange-500/40'
                              : win === 3
                                ? 'border-sky-500/40 bg-sky-500/15 text-sky-200 hover:bg-sky-500/30'
                                : win === 2
                                  ? 'border-amber-500/40 bg-amber-500/15 text-amber-200 hover:bg-amber-500/30'
                                  : 'border-slate-700 bg-slate-800 text-slate-300'
                          }`}
                        >
                          {hasPause && (
                            <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-violet-400 ring-1 ring-slate-950" />
                          )}
                          <span className="font-mono leading-none">{r}</span>
                          {renderWinReasonIcon(ec?.winReason)}
                        </button>
                      </div>
                    );
                  })}
                </div>

                {/* Inline Round Killfeed Drawer */}
                {selectedRound !== null && (() => {
                  const rWin = data.winners[String(selectedRound)] ?? 0;
                  const rEc = econByRound.get(selectedRound);
                  const feed = data.roundFeed?.[String(selectedRound)] ?? [];
                  return (
                    <div className="mt-3 rounded-xl border border-slate-700/80 bg-slate-950/90 p-3">
                      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2 text-xs">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-extrabold text-white">Round {selectedRound}</span>
                          <span
                            className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-bold ${
                              rWin === 3
                                ? 'bg-sky-500/20 text-sky-300'
                                : rWin === 2
                                  ? 'bg-amber-500/20 text-amber-300'
                                  : 'bg-slate-800 text-slate-300'
                            }`}
                          >
                            {renderWinReasonIcon(rEc?.winReason)}
                            {rWin === 3 ? 'CT Win' : rWin === 2 ? 'T Win' : 'Unknown'}
                            {rEc?.winReason && rEc.winReason !== 'Unknown' ? ` • ${rEc.winReason}` : ''}
                          </span>
                          {rEc && (
                            <span className="font-mono text-[11px] text-slate-400">
                              CT ${(rEc.ctEquipValue / 1000).toFixed(1)}k ({rEc.ctBuyType}) vs T $
                              {(rEc.tEquipValue / 1000).toFixed(1)}k ({rEc.tBuyType})
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            onClick={() => {
                              onClose();
                              onOpenReplay(matchId, selectedRound);
                            }}
                            className="flex items-center gap-1 rounded-md bg-orange-500 px-2.5 py-1 text-[11px] font-bold text-slate-950 hover:bg-orange-400"
                          >
                            <Play className="h-3 w-3 fill-current" /> Watch R{selectedRound} in 2D Replay
                          </button>
                          <button
                            onClick={() => setSelectedRound(null)}
                            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      {feed.length > 0 ? (
                        <div className="max-h-52 space-y-1.5 overflow-y-auto pr-1 text-xs">
                          {feed.map((ev) => {
                            const actorTeam = playerTeamBySid.get(ev.actorSteamId) ?? 0;
                            const targetTeam = playerTeamBySid.get(ev.targetSteamId) ?? 0;
                            const jumpTick = Math.max(0, ev.tick - 96);
                            if (ev.eventType === 'Pause') {
                              return (
                                <div
                                  key={`rf_${ev.id}_${ev.tick}`}
                                  className="flex items-center justify-between rounded-lg border border-violet-500/30 bg-violet-500/10 px-3 py-1.5"
                                >
                                  <div className="flex items-center gap-2">
                                    <PauseCircle className="h-3.5 w-3.5 text-violet-300" />
                                    <span className="font-semibold text-violet-200">{ev.summary}</span>
                                  </div>
                                  <span className="font-mono text-[10px] text-violet-300/80">Auto-skipped in Replay</span>
                                </div>
                              );
                            }
                            if (ev.eventType === 'BombPlant' || ev.eventType === 'BombDefuse') {
                              return (
                                <div
                                  key={`rf_${ev.id}_${ev.tick}`}
                                  className="flex items-center justify-between rounded-lg border border-slate-800/80 bg-slate-900/70 px-3 py-1.5"
                                >
                                  <div className="flex items-center gap-2">
                                    {ev.eventType === 'BombPlant' ? (
                                      <Flame className="h-3.5 w-3.5 text-orange-400" />
                                    ) : (
                                      <Shield className="h-3.5 w-3.5 text-sky-400" />
                                    )}
                                    <span className="font-semibold text-slate-200">{ev.summary}</span>
                                  </div>
                                  <button
                                    onClick={() => {
                                      onClose();
                                      onOpenReplay(matchId, selectedRound, jumpTick);
                                    }}
                                    className="font-semibold text-sky-400 hover:underline"
                                  >
                                    Watch
                                  </button>
                                </div>
                              );
                            }
                            return (
                              <div
                                key={`rf_${ev.id}_${ev.tick}`}
                                className="flex items-center justify-between rounded-lg bg-slate-900/80 px-3 py-1.5"
                              >
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span
                                    className={`font-semibold ${
                                      actorTeam === 3
                                        ? 'text-sky-300'
                                        : actorTeam === 2
                                          ? 'text-amber-300'
                                          : 'text-white'
                                    }`}
                                  >
                                    {ev.actorName || 'Player'}
                                  </span>
                                  <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                                    {shortWeaponTag(ev.weapon)}
                                  </span>
                                  {ev.wasHeadshot && (
                                    <span className="rounded bg-rose-500/20 px-1 py-0.5 font-mono text-[9.5px] font-bold text-rose-300">
                                      HS
                                    </span>
                                  )}
                                  {ev.isOpeningDuel && (
                                    <span className="rounded bg-amber-500/20 px-1 py-0.5 font-mono text-[9.5px] font-bold text-amber-300">
                                      OPENING
                                    </span>
                                  )}
                                  <span className="text-slate-500">→</span>
                                  <span
                                    className={`font-semibold ${
                                      targetTeam === 3
                                        ? 'text-sky-300'
                                        : targetTeam === 2
                                          ? 'text-amber-300'
                                          : 'text-slate-200'
                                    }`}
                                  >
                                    {ev.targetName || 'Enemy'}
                                  </span>
                                </div>
                                <div className="flex shrink-0 items-center gap-2">
                                  <button
                                    onClick={() => copyConsoleTick(jumpTick)}
                                    title={`Copy CS2 console: demo_gototick ${jumpTick}`}
                                    className="text-slate-400 hover:text-emerald-300"
                                  >
                                    {copiedTick === jumpTick ? (
                                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                                    ) : (
                                      <Terminal className="h-3.5 w-3.5" />
                                    )}
                                  </button>
                                  <button
                                    onClick={() => {
                                      onClose();
                                      onOpenReplay(matchId, selectedRound, jumpTick);
                                    }}
                                    className="font-semibold text-orange-400 hover:underline"
                                  >
                                    Watch
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <div className="py-2 text-center text-xs text-slate-500">
                          No kill or bomb events recorded for Round {selectedRound}.
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>

              {/* Dual Team Scoreboards (Winner on Top) */}
              {hasTeams ? (
                <div className="space-y-3">
                  {tWonMatch && !ctWonMatch ? (
                    <>
                      {renderTeamBlock(tPlayers, `${teamTName} — Terrorists`, 't', true, data.match.scoreT)}
                      {renderTeamBlock(ctPlayers, `${teamCtName} — Counter-Terrorists`, 'ct', false, data.match.scoreCt)}
                    </>
                  ) : (
                    <>
                      {renderTeamBlock(ctPlayers, `${teamCtName} — Counter-Terrorists`, 'ct', ctWonMatch, data.match.scoreCt)}
                      {renderTeamBlock(tPlayers, `${teamTName} — Terrorists`, 't', tWonMatch, data.match.scoreT)}
                    </>
                  )}
                </div>
              ) : (
                renderTeamBlock(data.scoreboard, 'Match Scoreboard', 'neutral')
              )}
            </>
          )}

          {/* TAB 2: HEAD-TO-HEAD (SIDE-BY-SIDE COMPARISON + 5x5 KILL MATRIX) */}
          {data && activeTab === 'h2h' && (() => {
            const leftP = data.scoreboard.find((p) => p.steamId === compareLeftSid) ?? data.scoreboard[0];
            const rightP =
              data.scoreboard.find((p) => p.steamId === compareRightSid) ??
              data.scoreboard[1] ??
              data.scoreboard[0];

            const leftKillsRight =
              leftP && rightP ? killMatrixMap.get(`${leftP.steamId}__${rightP.steamId}`) ?? { kills: 0, headshots: 0 } : { kills: 0, headshots: 0 };
            const rightKillsLeft =
              leftP && rightP ? killMatrixMap.get(`${rightP.steamId}__${leftP.steamId}`) ?? { kills: 0, headshots: 0 } : { kills: 0, headshots: 0 };

            // Nemesis & Favorite Target for Left Player
            let nemesis: { name: string; killed: number; diedTo: number } | null = null;
            let favTarget: { name: string; killed: number; diedTo: number } | null = null;
            if (leftP) {
              for (const opp of data.scoreboard) {
                if (opp.steamId === leftP.steamId) continue;
                if (hasTeams && opp.finalTeam === leftP.finalTeam) continue;
                const k = killMatrixMap.get(`${leftP.steamId}__${opp.steamId}`)?.kills ?? 0;
                const d = killMatrixMap.get(`${opp.steamId}__${leftP.steamId}`)?.kills ?? 0;
                if (k === 0 && d === 0) continue;
                const diff = k - d;
                if (d > k && (!nemesis || diff < nemesis.killed - nemesis.diedTo || (diff === nemesis.killed - nemesis.diedTo && d > nemesis.diedTo))) {
                  nemesis = { name: opp.playerName, killed: k, diedTo: d };
                }
                if (k > d && (!favTarget || diff > favTarget.killed - favTarget.diedTo || (diff === favTarget.killed - favTarget.diedTo && k > favTarget.killed))) {
                  favTarget = { name: opp.playerName, killed: k, diedTo: d };
                }
              }
            }

            const compareRows =
              leftP && rightP
                ? [
                    { label: 'Rating', a: leftP.hltvRating ?? 0, b: rightP.hltvRating ?? 0, fmt: (v: number) => v.toFixed(2) },
                    { label: 'ADR', a: leftP.adr, b: rightP.adr, fmt: (v: number) => v.toFixed(1) },
                    { label: 'KAST %', a: leftP.kastPct, b: rightP.kastPct, fmt: (v: number) => `${v.toFixed(0)}%` },
                    { label: 'K/D Ratio', a: leftP.kdRatio, b: rightP.kdRatio, fmt: (v: number) => v.toFixed(2) },
                    { label: 'Headshot %', a: leftP.headshotPct, b: rightP.headshotPct, fmt: (v: number) => `${v.toFixed(0)}%` },
                    { label: 'Opening Win %', a: leftP.openingDuelWinPct, b: rightP.openingDuelWinPct, fmt: (v: number) => `${v.toFixed(0)}%` },
                    { label: 'Counter-Strafe %', a: leftP.counterStrafePct ?? 0, b: rightP.counterStrafePct ?? 0, fmt: (v: number) => `${v.toFixed(0)}%` },
                    ...(dmgPer1kBySid.size > 0
                      ? [
                          {
                            label: 'DMG / $1k Spent',
                            a: dmgPer1kBySid.get(leftP.steamId) ?? 0,
                            b: dmgPer1kBySid.get(rightP.steamId) ?? 0,
                            fmt: (v: number) => v.toFixed(1)
                          }
                        ]
                      : [])
                  ]
                : [];

            const rowPlayers = hasTeams ? ctPlayers : data.scoreboard;
            const colPlayers = hasTeams ? tPlayers : data.scoreboard;

            return (
              <div className="space-y-4">
                {/* Side-by-Side Player Comparison */}
                {leftP && rightP && (
                  <div className="rounded-xl border border-slate-800 bg-[#0d1117] p-4">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-bold text-white">Side-by-Side Player Comparison</h3>
                        <p className="text-[11px] text-slate-400">
                          Pick any two players — or click any cell in the Kill Matrix below
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <select
                          value={leftP.steamId}
                          onChange={(e) => setCompareLeftSid(e.target.value)}
                          className="rounded-lg border border-sky-500/40 bg-slate-900 px-2.5 py-1.5 font-semibold text-sky-200 focus:outline-none"
                        >
                          {data.scoreboard.map((p) => (
                            <option key={`l_${p.steamId}`} value={p.steamId}>
                              {p.playerName} ({p.finalTeam === 3 ? 'CT' : p.finalTeam === 2 ? 'T' : '-'})
                            </option>
                          ))}
                        </select>
                        <button
                          onClick={() => {
                            setCompareLeftSid(rightP.steamId);
                            setCompareRightSid(leftP.steamId);
                          }}
                          title="Swap players"
                          className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-300 hover:bg-slate-700 hover:text-white"
                        >
                          <ArrowLeftRight className="h-3.5 w-3.5" />
                        </button>
                        <select
                          value={rightP.steamId}
                          onChange={(e) => setCompareRightSid(e.target.value)}
                          className="rounded-lg border border-amber-500/40 bg-slate-900 px-2.5 py-1.5 font-semibold text-amber-200 focus:outline-none"
                        >
                          {data.scoreboard.map((p) => (
                            <option key={`r_${p.steamId}`} value={p.steamId}>
                              {p.playerName} ({p.finalTeam === 3 ? 'CT' : p.finalTeam === 2 ? 'T' : '-'})
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    {/* Direct 1v1 Head-to-Head Banner */}
                    <div className="mb-4 flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/80 px-4 py-3">
                      <div className="text-left">
                        <div className="text-xs font-extrabold text-sky-300">{leftP.playerName}</div>
                        <div className="font-mono text-[11px] text-slate-400">
                          {leftP.kills}/{leftP.assists}/{leftP.deaths} • {leftP.roleBadge}
                        </div>
                      </div>
                      <div className="text-center">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                          Direct 1v1 Duels
                        </div>
                        <div className="mt-0.5 flex items-center justify-center gap-2 font-mono text-2xl font-black">
                          <span className={leftKillsRight.kills > rightKillsLeft.kills ? 'text-emerald-400' : 'text-white'}>
                            {leftKillsRight.kills}
                          </span>
                          <span className="text-sm text-slate-600">:</span>
                          <span className={rightKillsLeft.kills > leftKillsRight.kills ? 'text-amber-400' : 'text-white'}>
                            {rightKillsLeft.kills}
                          </span>
                        </div>
                        <div className="font-mono text-[10px] text-slate-500">
                          {leftKillsRight.headshots} HS — {rightKillsLeft.headshots} HS
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-xs font-extrabold text-amber-300">{rightP.playerName}</div>
                        <div className="font-mono text-[11px] text-slate-400">
                          {rightP.kills}/{rightP.assists}/{rightP.deaths} • {rightP.roleBadge}
                        </div>
                      </div>
                    </div>

                    {/* Mirrored Horizontal Stat Bars */}
                    <div className="space-y-2.5">
                      {compareRows.map((row) => {
                        const maxVal = Math.max(row.a, row.b, 0.001);
                        const aPct = Math.round((row.a / maxVal) * 100);
                        const bPct = Math.round((row.b / maxVal) * 100);
                        const aWins = row.a > row.b;
                        const bWins = row.b > row.a;
                        return (
                          <div key={row.label} className="grid grid-cols-[1fr_110px_1fr] items-center gap-2 text-xs">
                            <div className="flex items-center justify-end gap-2">
                              <span className={`font-mono font-bold ${aWins ? 'text-sky-300' : 'text-slate-400'}`}>
                                {row.fmt(row.a)}
                              </span>
                              <div className="flex h-2 w-full max-w-[180px] justify-end overflow-hidden rounded-full bg-slate-800">
                                <div
                                  className={`h-full rounded-full ${aWins ? 'bg-sky-400' : 'bg-slate-600'}`}
                                  style={{ width: `${aPct}%` }}
                                />
                              </div>
                            </div>
                            <div className="text-center text-[10.5px] font-semibold uppercase tracking-wide text-slate-400">
                              {row.label}
                            </div>
                            <div className="flex items-center gap-2">
                              <div className="flex h-2 w-full max-w-[180px] overflow-hidden rounded-full bg-slate-800">
                                <div
                                  className={`h-full rounded-full ${bWins ? 'bg-amber-400' : 'bg-slate-600'}`}
                                  style={{ width: `${bPct}%` }}
                                />
                              </div>
                              <span className={`font-mono font-bold ${bWins ? 'text-amber-300' : 'text-slate-400'}`}>
                                {row.fmt(row.b)}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Nemesis & Favorite Target Callouts + 5x5 Kill Matrix */}
                <div className="rounded-xl border border-slate-800 bg-[#0d1117] p-4">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold text-white">Match Kill Matrix (Who Killed Whom)</h3>
                      <p className="text-[11px] text-slate-400">
                        Cell shows <span className="font-mono text-slate-300">Row Kills : Col Kills</span> • Click any
                        cell to compare those two players
                      </p>
                    </div>
                    {leftP && (
                      <div className="flex flex-wrap gap-2 text-[11px]">
                        {favTarget && (
                          <span className="rounded-md border border-emerald-500/35 bg-emerald-500/15 px-2.5 py-1 font-semibold text-emerald-300">
                            {leftP.playerName}&apos;s Target: {favTarget.name} ({favTarget.killed}-{favTarget.diedTo})
                          </span>
                        )}
                        {nemesis && (
                          <span className="rounded-md border border-rose-500/35 bg-rose-500/15 px-2.5 py-1 font-semibold text-rose-300">
                            {leftP.playerName}&apos;s Nemesis: {nemesis.name} ({nemesis.killed}-{nemesis.diedTo})
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[560px] border-separate border-spacing-1 text-center text-xs tabular-nums">
                      <thead>
                        <tr className="text-[11px] text-slate-400">
                          <th className="px-2 py-1.5 text-left font-semibold">
                            {hasTeams ? 'CT \\ T' : 'Player'}
                          </th>
                          {colPlayers.map((cp) => (
                            <th key={`km_h_${cp.steamId}`} className="px-2 py-1.5 font-bold text-amber-300">
                              <div className="truncate max-w-[96px] mx-auto">{cp.playerName}</div>
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {rowPlayers.map((rp) => (
                          <tr key={`km_r_${rp.steamId}`}>
                            <td className="px-2 py-2 text-left font-bold text-sky-300">
                              <div className="truncate max-w-[110px]">{rp.playerName}</div>
                            </td>
                            {colPlayers.map((cp) => {
                              if (rp.steamId === cp.steamId) {
                                return (
                                  <td
                                    key={`km_c_${rp.steamId}_${cp.steamId}`}
                                    className="rounded-lg border border-slate-800/50 bg-slate-950/40 px-2 py-2 font-mono text-slate-600"
                                  >
                                    —
                                  </td>
                                );
                              }
                              const rk = killMatrixMap.get(`${rp.steamId}__${cp.steamId}`) ?? { kills: 0, headshots: 0 };
                              const ck = killMatrixMap.get(`${cp.steamId}__${rp.steamId}`) ?? { kills: 0, headshots: 0 };
                              const diff = rk.kills - ck.kills;
                              const isActivePair =
                                (leftP?.steamId === rp.steamId && rightP?.steamId === cp.steamId) ||
                                (leftP?.steamId === cp.steamId && rightP?.steamId === rp.steamId);
                              const cellClass =
                                rk.kills === 0 && ck.kills === 0
                                  ? 'border-slate-800/60 bg-slate-950/50 text-slate-600'
                                  : diff > 0
                                    ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                                    : diff < 0
                                      ? 'border-rose-500/35 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25'
                                      : 'border-slate-700 bg-slate-800/60 text-slate-200 hover:bg-slate-800';

                              return (
                                <td key={`km_c_${rp.steamId}_${cp.steamId}`} className="p-0">
                                  <button
                                    onClick={() => {
                                      setCompareLeftSid(rp.steamId);
                                      setCompareRightSid(cp.steamId);
                                    }}
                                    title={`${rp.playerName} ${rk.kills} (${rk.headshots} HS) vs ${cp.playerName} ${ck.kills} (${ck.headshots} HS) — Click to compare`}
                                    className={`w-full rounded-lg border px-2 py-2 font-mono text-xs font-bold transition ${cellClass} ${
                                      isActivePair ? 'ring-2 ring-orange-400' : ''
                                    }`}
                                  >
                                    {rk.kills === 0 && ck.kills === 0 ? '0 : 0' : `${rk.kills} : ${ck.kills}`}
                                  </button>
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            );
          })()}

          {/* TAB 3: ECONOMY & BUYS */}
          {data && activeTab === 'economy' && (
            <>
              {data.matchEconomy && (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded-xl border border-slate-800 bg-[#0d1117] p-3">
                    <div className="text-[10.5px] font-semibold uppercase text-slate-400">Pistol Rounds</div>
                    <div className="mt-1 font-mono text-lg font-bold text-white">
                      <span className="text-sky-300">CT {data.matchEconomy.pistolWinsCt}</span>
                      <span className="mx-1.5 text-slate-600">-</span>
                      <span className="text-amber-300">{data.matchEconomy.pistolWinsT} T</span>
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-800 bg-[#0d1117] p-3">
                    <div className="text-[10.5px] font-semibold uppercase text-slate-400">Eco / Force Upsets</div>
                    <div className="mt-1 font-mono text-lg font-bold text-amber-300">
                      {data.matchEconomy.ecoForceUpsets}
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-800 bg-[#0d1117] p-3">
                    <div className="text-[10.5px] font-semibold uppercase text-slate-400">Total Saved Gear</div>
                    <div className="mt-1 font-mono text-sm font-bold text-emerald-300">
                      CT ${(data.matchEconomy.ctSavedEquipValue / 1000).toFixed(1)}k • T $
                      {(data.matchEconomy.tSavedEquipValue / 1000).toFixed(1)}k
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-800 bg-[#0d1117] p-3">
                    <div className="text-[10.5px] font-semibold uppercase text-slate-400">Personal Econ Flags</div>
                    <div className="mt-1 font-mono text-sm font-bold text-white">
                      {data.matchEconomy.hasDetailedEconomy ? (
                        <>
                          <span className="text-rose-300">{data.matchEconomy.ecoBreakerRounds.length} eco-break</span>
                          <span className="mx-1 text-slate-600">•</span>
                          <span className="text-orange-300">
                            {data.matchEconomy.zeroImpactExpensiveDeathRounds.length} $4k 0-dmg
                          </span>
                        </>
                      ) : (
                        <span className="text-slate-500">Re-parse demo</span>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Winner-Annotated Equipment Value Chart */}
              {chartData.length > 0 ? (
                <div className="rounded-xl border border-slate-800 bg-[#0d1117] p-4">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-white">Team Equipment Value by Round</span>
                    <span className="text-[11px] text-slate-400">
                      CT (Blue) vs T (Amber) • Dashed lines mark Halftime (R13) &amp; OT (R25)
                    </span>
                  </div>
                  <div className="h-56">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={chartData}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                        <XAxis dataKey="round" tickFormatter={(r) => `R${r}`} tick={{ fill: '#94a3b8', fontSize: 10 }} />
                        <YAxis
                          tickFormatter={(v) => `$${Math.round(v / 1000)}k`}
                          tick={{ fill: '#94a3b8', fontSize: 10 }}
                          width={40}
                        />
                        {chartData.some((d) => d.round === 13) && (
                          <ReferenceLine
                            x={13}
                            stroke="#64748b"
                            strokeDasharray="4 4"
                            label={{ value: 'HT', fill: '#94a3b8', fontSize: 10, position: 'top' }}
                          />
                        )}
                        {chartData.some((d) => d.round === 25) && (
                          <ReferenceLine
                            x={25}
                            stroke="#f97316"
                            strokeDasharray="4 4"
                            label={{ value: 'OT', fill: '#fb923c', fontSize: 10, position: 'top' }}
                          />
                        )}
                        <Tooltip
                          {...CHART_TOOLTIP_PROPS}
                          formatter={(value: any, name: any, props: any) => {
                            const p = props?.payload as RoundEconomyInfo | undefined;
                            const isCt = name === 'CT Equip';
                            const buy = isCt ? p?.ctBuyType : p?.tBuyType;
                            const saved = isCt ? p?.ctSavedEquipValue : p?.tSavedEquipValue;
                            const extra = saved && saved > 0 ? ` • Saved $${saved.toLocaleString()}` : '';
                            return [`$${Number(value).toLocaleString()} (${buy ?? ''})${extra}`, name];
                          }}
                          labelFormatter={(r) => {
                            const ec = econByRound.get(Number(r));
                            const w = ec?.winnerSide ? ` • ${ec.winnerSide} Win` : '';
                            const reason = ec?.winReason && ec.winReason !== 'Unknown' ? ` (${ec.winReason})` : '';
                            return `Round ${r}${w}${reason}`;
                          }}
                        />
                        <Line
                          type="monotone"
                          dataKey="ctEquipValue"
                          name="CT Equip"
                          stroke="#38bdf8"
                          strokeWidth={2.4}
                          dot={(dotProps: any) => {
                            const { cx, cy, payload } = dotProps;
                            const ctWon = payload?.winnerSide === 'CT';
                            return (
                              <circle
                                key={`ct_${payload?.round}`}
                                cx={cx}
                                cy={cy}
                                r={ctWon ? 4 : 2.2}
                                fill={ctWon ? '#38bdf8' : '#0f172a'}
                                stroke="#38bdf8"
                                strokeWidth={1.5}
                              />
                            );
                          }}
                        />
                        <Line
                          type="monotone"
                          dataKey="tEquipValue"
                          name="T Equip"
                          stroke="#f59e0b"
                          strokeWidth={2.4}
                          dot={(dotProps: any) => {
                            const { cx, cy, payload } = dotProps;
                            const tWon = payload?.winnerSide === 'T';
                            return (
                              <circle
                                key={`t_${payload?.round}`}
                                cx={cx}
                                cy={cy}
                                r={tWon ? 4 : 2.2}
                                fill={tWon ? '#f59e0b' : '#0f172a'}
                                stroke="#f59e0b"
                                strokeWidth={1.5}
                              />
                            );
                          }}
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-slate-800 bg-[#0d1117] p-6 text-center text-xs text-slate-400">
                  No round economy data recorded for this match.
                </div>
              )}

              {/* Clickable Round-by-Round Economy Strip */}
              {chartData.length > 0 && (
                <div className="rounded-xl border border-slate-800 bg-[#0d1117] p-4">
                  <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-white">Round-by-Round Buy &amp; Save Breakdown</span>
                    <span className="text-[11px] text-slate-400">
                      P = Pistol • E = Eco • F = Force • FB = Full-Buy • Click any round to open 2D Replay
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 sm:grid-cols-6 md:grid-cols-8 lg:grid-cols-12">
                    {chartData.map((ec) => {
                      const ctWon = ec.winnerSide === 'CT';
                      const tWon = ec.winnerSide === 'T';
                      const hasSave = (ec.ctSavedPlayers ?? 0) > 0 || (ec.tSavedPlayers ?? 0) > 0;
                      const isEcoBreak = ecoBreakerSet.has(ec.round);
                      const isZeroImp = zeroImpactSet.has(ec.round);
                      return (
                        <button
                          key={ec.round}
                          onClick={() => {
                            onClose();
                            onOpenReplay(matchId, ec.round);
                          }}
                          title={`Round ${ec.round} • CT $${ec.ctEquipValue.toLocaleString()} (${ec.ctBuyType}) vs T $${ec.tEquipValue.toLocaleString()} (${ec.tBuyType})${
                            hasSave ? ' • Save occurred' : ''
                          }${isEcoBreak ? ' • Eco-Breaker flagged' : ''}${
                            isZeroImp ? ' • $4k+ 0-Dmg Death' : ''
                          }`}
                          className={`flex flex-col items-center rounded-lg border p-2 text-[10px] transition hover:scale-[1.03] ${
                            ctWon
                              ? 'border-sky-500/40 bg-sky-500/10 hover:bg-sky-500/20'
                              : tWon
                                ? 'border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20'
                                : 'border-slate-800 bg-slate-900/70 hover:bg-slate-800'
                          }`}
                        >
                          <div className="flex w-full items-center justify-between font-mono font-bold text-white">
                            <span>R{ec.round}</span>
                            <div className="flex items-center gap-0.5">
                              {hasSave && <Shield className="h-2.5 w-2.5 text-emerald-400" />}
                              {(isEcoBreak || isZeroImp) && <AlertTriangle className="h-2.5 w-2.5 text-rose-400" />}
                            </div>
                          </div>
                          <div className="mt-1 flex w-full items-center justify-between font-mono text-[9.5px]">
                            <span className="text-sky-300">{shortBuyTag(ec.ctBuyType)}</span>
                            <span className="text-slate-600">v</span>
                            <span className="text-amber-300">{shortBuyTag(ec.tBuyType)}</span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          )}

          {/* TAB 3: HIGHLIGHTS & COACHING */}
          {data && activeTab === 'highlights' && (
            <>
              {data.debrief && data.debrief.length > 0 && (
                <div className="rounded-xl border border-slate-800 bg-[#0d1117] p-4">
                  <div className="mb-2.5 text-xs font-bold uppercase tracking-wider text-white">
                    Post-Match Coaching Debrief
                  </div>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                    {data.debrief.map((item, idx) => (
                      <div
                        key={idx}
                        className={`flex flex-col justify-between rounded-lg border p-3 text-xs ${
                          item.severity === 'strength'
                            ? 'border-emerald-500/30 bg-emerald-500/10'
                            : 'border-amber-500/30 bg-amber-500/10'
                        }`}
                      >
                        <div>
                          <div
                            className={`font-bold ${
                              item.severity === 'strength' ? 'text-emerald-300' : 'text-amber-300'
                            }`}
                          >
                            {item.title}
                          </div>
                          <div className="mt-1 text-[11px] leading-relaxed text-slate-300">{item.detail}</div>
                        </div>
                        {item.round && (
                          <button
                            onClick={() => {
                              onClose();
                              onOpenReplay(matchId, item.round, item.tick);
                            }}
                            className="mt-2.5 self-start rounded bg-slate-900/90 px-2 py-1 text-[10.5px] font-semibold text-sky-300 hover:bg-slate-800"
                          >
                            Review R{item.round} →
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="rounded-xl border border-slate-800 bg-[#0d1117] p-4">
                  <div className="mb-2.5 flex items-center gap-1.5 text-xs font-bold text-white">
                    <Flame className="h-3.5 w-3.5 text-orange-400" />
                    Highlights &amp; Entry Kills ({data.highlights.length + data.openingKills.length})
                  </div>
                  <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1 text-xs">
                    {data.highlights.map((h, i) => (
                      <div key={`h_${i}`} className="flex items-center justify-between rounded-lg bg-slate-900 px-3 py-2">
                        <div className="flex items-center gap-2">
                          <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                            {h.tag}
                          </span>
                          <span className="font-semibold text-white">{h.playerName}</span>
                          <span className="font-mono text-slate-400">R{h.round}</span>
                        </div>
                        <div className="flex items-center gap-2.5">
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
                            className="font-semibold text-orange-400 hover:underline"
                          >
                            Watch
                          </button>
                        </div>
                      </div>
                    ))}
                    {data.openingKills.slice(0, 15).map((ok) => (
                      <div
                        key={`ok_${ok.id}`}
                        className="flex items-center justify-between rounded-lg bg-slate-900/60 px-3 py-1.5"
                      >
                        <div className="truncate pr-2 text-slate-300">
                          <span className="mr-1.5 font-mono text-slate-500">R{ok.round}</span>
                          <span className="font-semibold text-white">{ok.actorName}</span>
                          <span className="mx-1 font-mono text-[10.5px] text-slate-500">
                            [{shortWeaponTag(ok.weapon)}]
                          </span>
                          <span>{ok.targetName}</span>
                        </div>
                        <button
                          onClick={() => {
                            onClose();
                            onOpenReplay(matchId, ok.round, Math.max(0, ok.tick - 96));
                          }}
                          className="shrink-0 font-semibold text-sky-400 hover:underline"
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

                <div className="rounded-xl border border-slate-800 bg-[#0d1117] p-4">
                  <div className="mb-2.5 flex items-center gap-1.5 text-xs font-bold text-white">
                    <Bookmark className="h-3.5 w-3.5 text-amber-400" />
                    VOD Bookmarks ({data.bookmarks.length})
                  </div>
                  <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1 text-xs">
                    {data.bookmarks.map((bm) => (
                      <div key={bm.id} className="flex items-center justify-between rounded-lg bg-slate-900 px-3 py-2">
                        <div>
                          <span className="font-mono font-bold text-amber-300">R{bm.round}</span>
                          <span className="ml-2 text-slate-200">{bm.note}</span>
                        </div>
                        <button
                          onClick={() => {
                            onClose();
                            onOpenReplay(matchId, bm.round, bm.tick);
                          }}
                          className="font-semibold text-orange-400 hover:underline"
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
