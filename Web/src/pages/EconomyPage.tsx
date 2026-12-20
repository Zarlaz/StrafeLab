import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Coins,
  Info,
  Shield,
  Skull,
  TrendingUp,
  Zap
} from 'lucide-react';
import { api, EconomyAnalyticsResponse } from '../api/client';
import { ErrorBanner, LoadingSkeleton } from '../components/PageFeedback';

interface Props {
  steamId: string;
  timeframe: string;
  refreshKey: number;
  onOpenReplay: (matchId: number, round?: number, tick?: number) => void;
}

const BUY_TIERS = ['Pistol', 'Eco', 'Force', 'Full-Buy'] as const;

function heatCellClass(winPct: number, rounds: number): string {
  if (rounds === 0) return 'border-slate-800/70 bg-slate-950/40 text-slate-600';
  if (winPct >= 65) return 'border-emerald-500/40 bg-emerald-500/20 text-emerald-200';
  if (winPct >= 50) return 'border-sky-500/35 bg-sky-500/15 text-sky-200';
  if (winPct >= 35) return 'border-amber-500/35 bg-amber-500/15 text-amber-200';
  return 'border-rose-500/40 bg-rose-500/20 text-rose-200';
}

function flagLabel(type: 'eco_breaker' | 'under_buy' | 'zero_impact_death'): { text: string; badge: string } {
  if (type === 'eco_breaker') {
    return { text: 'Eco-Breaker', badge: 'border-rose-500/40 bg-rose-500/15 text-rose-300' };
  }
  if (type === 'under_buy') {
    return { text: 'Under-Buy', badge: 'border-amber-500/40 bg-amber-500/15 text-amber-300' };
  }
  return { text: '$4k+ 0-Dmg Death', badge: 'border-orange-500/40 bg-orange-500/15 text-orange-300' };
}

export default function EconomyPage({ steamId, timeframe, refreshKey, onOpenReplay }: Props) {
  const [sideFilter, setSideFilter] = useState<'ALL' | 'CT' | 'T'>('ALL');
  const [data, setData] = useState<EconomyAnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    api
      .economyAnalytics(steamId || undefined, timeframe, sideFilter)
      .then((res) => {
        if (active) setData(res);
      })
      .catch((e) => {
        if (active) setError(e?.message || 'Failed to compute economy analytics.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [steamId, timeframe, sideFilter, refreshKey]);

  if (loading && !data) return <LoadingSkeleton cards={5} />;
  if (error) return <ErrorBanner message={error} />;
  if (!data || data.matchesAnalyzed === 0 || data.totalRounds === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-700/80 bg-slate-900/50 px-6 py-14 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-amber-500/15 text-amber-400 ring-1 ring-amber-500/30">
          <Coins className="h-6 w-6" />
        </div>
        <h2 className="mt-4 text-base font-bold text-white">No Economy Data Yet</h2>
        <p className="mt-1.5 max-w-md text-xs leading-relaxed text-slate-400">
          Import a CS2 .dem / .dem.zst file or click Load Sample Data to unlock Buy-vs-Buy matchup matrices, pistol
          conversion funnels, save impact, and personal buy discipline.
        </p>
      </div>
    );
  }

  const matrixLookup = new Map(data.matchupMatrix.map((c) => [`${c.yourBuy}__${c.enemyBuy}`, c]));
  const { pistolConversion: pc, saveImpact: si, discipline: disc } = data;
  const saveDelta = si.nextRoundAfterSaveWinPct - si.nextRoundAfterWipeWinPct;

  return (
    <div className="space-y-5">
      {/* Top Bar: Perspective + Side Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800/90 bg-slate-900/60 px-4 py-3">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 rounded-md bg-sky-500/15 px-2.5 py-1 font-semibold text-sky-300 ring-1 ring-sky-500/30">
            <Coins className="h-3.5 w-3.5" />
            Perspective: {data.resolvedTargetLabel}
          </span>
          <span className="text-slate-400">
            {data.matchesAnalyzed} match{data.matchesAnalyzed === 1 ? '' : 'es'} • {data.totalRounds} rounds •{' '}
            <span className="font-mono text-slate-200">{data.overallWinPct.toFixed(1)}%</span> round WR
          </span>
        </div>

        <div className="flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-950 p-1 text-xs">
          {(['ALL', 'CT', 'T'] as const).map((s) => (
            <button
              key={s}
              onClick={() => setSideFilter(s)}
              className={`rounded-md px-3 py-1 font-semibold transition ${
                sideFilter === s
                  ? s === 'CT'
                    ? 'bg-sky-500/25 text-sky-200 ring-1 ring-sky-500/40'
                    : s === 'T'
                      ? 'bg-amber-500/25 text-amber-200 ring-1 ring-amber-500/40'
                      : 'bg-slate-800 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {s === 'ALL' ? 'All Sides' : `${s} Side`}
            </button>
          ))}
        </div>
      </div>

      {/* Legacy Demo Notice */}
      {data.legacyMatchesCount > 0 && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <div>
            <span className="font-semibold">
              {data.legacyMatchesCount} of {data.matchesAnalyzed} match{data.legacyMatchesCount === 1 ? '' : 'es'}
            </span>{' '}
            were parsed with an older schema. Basic buy-vs-buy matchup win rates are backfilled automatically; re-import
            those demos to unlock cash spent, save impact, and personal buy-sync discipline for them.
          </div>
        </div>
      )}

      {/* Hero KPI Row */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5">
          <div className="text-[11px] font-medium uppercase tracking-wide text-slate-400">Full-Buy Win %</div>
          <div className="mt-1 font-mono text-2xl font-bold text-white">{data.fullBuyWinPct.toFixed(1)}%</div>
          <div className="mt-0.5 text-[11px] text-slate-400">{data.fullBuyRounds} full-buy rounds</div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5">
          <div className="text-[11px] font-medium uppercase tracking-wide text-slate-400">Pistol Win %</div>
          <div className="mt-1 font-mono text-2xl font-bold text-sky-300">{pc.pistolWinPct.toFixed(1)}%</div>
          <div className="mt-0.5 text-[11px] text-slate-400">
            {pc.pistolWins}/{pc.pistolRounds} pistols won
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5">
          <div className="text-[11px] font-medium uppercase tracking-wide text-slate-400">2nd-Rd Conversion</div>
          <div className="mt-1 font-mono text-2xl font-bold text-emerald-300">{pc.conversionPct.toFixed(1)}%</div>
          <div className="mt-0.5 text-[11px] text-slate-400">
            {pc.conversionWins}/{pc.conversionOpportunities} after pistol win
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5">
          <div className="text-[11px] font-medium uppercase tracking-wide text-slate-400">DMG / $1k Spent</div>
          <div className="mt-1 font-mono text-2xl font-bold text-amber-300">
            {data.hasDetailedEconomy ? disc.damagePer1kSpent.toFixed(1) : '—'}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-400">
            {data.hasDetailedEconomy ? `${disc.killsPer1kSpent.toFixed(2)} kills / $1k` : 'Re-parse demo'}
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5">
          <div className="text-[11px] font-medium uppercase tracking-wide text-slate-400">Buy-Sync Score</div>
          <div
            className={`mt-1 font-mono text-2xl font-bold ${
              !data.hasDetailedEconomy
                ? 'text-slate-500'
                : disc.buySyncPct >= 90
                  ? 'text-emerald-300'
                  : disc.buySyncPct >= 75
                    ? 'text-amber-300'
                    : 'text-rose-300'
            }`}
          >
            {data.hasDetailedEconomy ? `${disc.buySyncPct.toFixed(1)}%` : '—'}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-400">
            {data.hasDetailedEconomy
              ? `${disc.ecoBreakerCount} eco-breaks • ${disc.underBuyCount} under-buys`
              : 'Re-parse demo'}
          </div>
        </div>
      </div>

      {/* Macro Economy: Matchup Matrix + Funnel & Save Impact */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        {/* Buy-vs-Buy Matchup Matrix */}
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 xl:col-span-7">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-white">Buy-vs-Buy Matchup Matrix</h2>
              <p className="text-[11px] text-slate-400">Rows = Your Team Buy • Columns = Enemy Team Buy</p>
            </div>
            <div className="flex flex-wrap gap-2 text-[11px]">
              <span className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-mono text-emerald-300">
                Anti-Eco: {data.antiEcoWinPct.toFixed(0)}% ({data.antiEcoRounds}r)
              </span>
              <span className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 font-mono text-amber-300">
                Eco/Force Upsets: {data.ecoForceUpsetPct.toFixed(0)}% ({data.ecoForceUpsetRounds}r)
              </span>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[420px] border-separate border-spacing-1.5 text-center text-xs">
              <thead>
                <tr className="text-[11px] text-slate-400">
                  <th className="px-2 py-1 text-left font-medium">Your \ Enemy</th>
                  {BUY_TIERS.map((eb) => (
                    <th key={eb} className="px-2 py-1 font-semibold text-slate-300">
                      {eb}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {BUY_TIERS.map((yb) => (
                  <tr key={yb}>
                    <td className="px-2 py-2 text-left font-semibold text-slate-200">{yb}</td>
                    {BUY_TIERS.map((eb) => {
                      const cell = matrixLookup.get(`${yb}__${eb}`);
                      const rounds = cell?.rounds ?? 0;
                      const wins = cell?.wins ?? 0;
                      const winPct = cell?.winPct ?? 0;
                      return (
                        <td
                          key={eb}
                          className={`rounded-lg border px-2 py-2.5 transition ${heatCellClass(winPct, rounds)}`}
                        >
                          {rounds > 0 ? (
                            <>
                              <div className="font-mono text-sm font-bold">{winPct.toFixed(0)}%</div>
                              <div className="font-mono text-[10px] opacity-80">
                                {wins}W-{rounds - wins}L
                              </div>
                            </>
                          ) : (
                            <span className="font-mono text-xs">—</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Pistol Conversion Funnel + Save Impact */}
        <div className="space-y-4 xl:col-span-5">
          {/* Pistol & Conversion Funnel */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <div className="mb-3 flex items-center gap-2">
              <Zap className="h-4 w-4 text-sky-400" />
              <h2 className="text-sm font-bold text-white">Pistol &amp; Conversion Funnel</h2>
            </div>
            <div className="space-y-2.5 text-xs">
              {[
                {
                  label: 'Pistol Rounds (R1 & R13)',
                  pct: pc.pistolWinPct,
                  sub: `${pc.pistolWins}/${pc.pistolRounds} won`,
                  bar: 'bg-sky-500'
                },
                {
                  label: '2nd-Round Conversion (after pistol win)',
                  pct: pc.conversionPct,
                  sub: `${pc.conversionWins}/${pc.conversionOpportunities} converted`,
                  bar: 'bg-emerald-500'
                },
                {
                  label: '3rd-Round Bonus (after 2-0 start)',
                  pct: pc.bonusRoundPct,
                  sub: `${pc.bonusRoundWins}/${pc.bonusRoundOpportunities} won`,
                  bar: 'bg-indigo-500'
                },
                {
                  label: '2nd-Round Force Steal (after pistol loss)',
                  pct: pc.forceStealPct,
                  sub: `${pc.forceStealWins}/${pc.forceStealOpportunities} stolen`,
                  bar: 'bg-amber-500'
                }
              ].map((row) => (
                <div key={row.label}>
                  <div className="mb-1 flex items-center justify-between">
                    <span className="text-slate-300">{row.label}</span>
                    <span className="font-mono font-semibold text-white">
                      {row.pct.toFixed(0)}% <span className="font-normal text-slate-400">({row.sub})</span>
                    </span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-slate-800">
                    <div className={`h-full rounded-full ${row.bar}`} style={{ width: `${Math.min(100, row.pct)}%` }} />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Save Impact */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Shield className="h-4 w-4 text-emerald-400" />
                <h2 className="text-sm font-bold text-white">Save Impact</h2>
              </div>
              {data.hasDetailedEconomy && si.nextRoundAfterSaveTotal > 0 && si.nextRoundAfterWipeTotal > 0 && (
                <span
                  className={`rounded-md px-2 py-0.5 font-mono text-[11px] font-bold ${
                    saveDelta >= 0 ? 'bg-emerald-500/15 text-emerald-300' : 'bg-rose-500/15 text-rose-300'
                  }`}
                >
                  {saveDelta >= 0 ? '+' : ''}
                  {saveDelta.toFixed(1)}% next-rd WR
                </span>
              )}
            </div>

            {data.hasDetailedEconomy ? (
              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5">
                  <div className="text-[10.5px] text-slate-400">Save Rate on Losses</div>
                  <div className="mt-0.5 font-mono text-lg font-bold text-white">{si.saveRatePct.toFixed(1)}%</div>
                  <div className="text-[10.5px] text-slate-400">
                    {si.roundsWithSave}/{si.lostRounds} lost rounds
                  </div>
                </div>
                <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5">
                  <div className="text-[10.5px] text-slate-400">Avg Saved Gear / Loss</div>
                  <div className="mt-0.5 font-mono text-lg font-bold text-emerald-300">
                    ${si.avgSavedEquipPerLostRound.toLocaleString()}
                  </div>
                  <div className="text-[10.5px] text-slate-400">
                    ${si.totalSavedEquipValue.toLocaleString()} total ({si.totalSavedPlayers} survivors)
                  </div>
                </div>
                <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5">
                  <div className="text-[10.5px] text-slate-400">Next Rd WR After Save</div>
                  <div className="mt-0.5 font-mono text-lg font-bold text-sky-300">
                    {si.nextRoundAfterSaveWinPct.toFixed(1)}%
                  </div>
                  <div className="text-[10.5px] text-slate-400">
                    {si.nextRoundAfterSaveWins}/{si.nextRoundAfterSaveTotal} rounds
                  </div>
                </div>
                <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5">
                  <div className="text-[10.5px] text-slate-400">Next Rd WR After Wipe</div>
                  <div className="mt-0.5 font-mono text-lg font-bold text-slate-300">
                    {si.nextRoundAfterWipeWinPct.toFixed(1)}%
                  </div>
                  <div className="text-[10.5px] text-slate-400">
                    {si.nextRoundAfterWipeWins}/{si.nextRoundAfterWipeTotal} rounds
                  </div>
                </div>
              </div>
            ) : (
              <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3 text-xs text-slate-400">
                Re-import your demos to track losing-round survivors, saved equipment value, and next-round conversion
                after saves.
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Personal Buy Discipline Section */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <TrendingUp className="h-4 w-4 text-amber-400" />
            <div>
              <h2 className="text-sm font-bold text-white">Personal Buy Discipline &amp; Cost Efficiency</h2>
              <p className="text-[11px] text-slate-400">
                Tracks team buy-sync (excluding carried-over rifles), cash return on investment, and $4k+ zero-damage
                deaths
              </p>
            </div>
          </div>
          {data.hasDetailedEconomy && (
            <span className="font-mono text-xs text-slate-400">
              Total Spent: <span className="text-slate-200">${disc.totalCashSpent.toLocaleString()}</span> •{' '}
              {disc.roundsTracked} rounds tracked
            </span>
          )}
        </div>

        {data.hasDetailedEconomy ? (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-rose-300">Eco-Breakers</span>
                  <AlertTriangle className="h-3.5 w-3.5 text-rose-400" />
                </div>
                <div className="mt-1 font-mono text-2xl font-bold text-white">{disc.ecoBreakerCount}</div>
                <div className="mt-0.5 text-[11px] text-slate-400">
                  Spent &gt;$1.5k &amp; dropped &lt;$2k cash on {disc.ecoRounds} team Eco rounds
                </div>
              </div>

              <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-amber-300">Under-Buys on Full-Buy</span>
                  <Coins className="h-3.5 w-3.5 text-amber-400" />
                </div>
                <div className="mt-1 font-mono text-2xl font-bold text-white">{disc.underBuyCount}</div>
                <div className="mt-0.5 text-[11px] text-slate-400">
                  Held ≥$4k cash but ended freeze time &lt;$2.5k gear ({disc.fullBuyRounds} full-buys)
                </div>
              </div>

              <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-orange-300">Zero-Impact $4k+ Deaths</span>
                  <Skull className="h-3.5 w-3.5 text-orange-400" />
                </div>
                <div className="mt-1 font-mono text-2xl font-bold text-white">
                  {disc.zeroImpactExpensiveDeaths}{' '}
                  <span className="text-sm font-normal text-slate-400">
                    ({disc.zeroImpactExpensiveDeathPct.toFixed(1)}%)
                  </span>
                </div>
                <div className="mt-0.5 text-[11px] text-slate-400">
                  Died dealing 0 damage across {disc.expensiveRounds} expensive ($4k+) rounds
                </div>
              </div>
            </div>

            {disc.recentFlags.length > 0 && (
              <div>
                <div className="mb-2 text-xs font-semibold text-slate-300">
                  Flagged Economy Rounds ({disc.recentFlags.length}) — Click to Review in 2D Replay
                </div>
                <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                  {disc.recentFlags.map((ev, i) => {
                    const meta = flagLabel(ev.type);
                    return (
                      <button
                        key={`${ev.matchId}_${ev.round}_${ev.type}_${i}`}
                        onClick={() => onOpenReplay(ev.matchId, ev.round)}
                        className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-2 text-left text-xs transition hover:border-sky-500/40 hover:bg-slate-900"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${meta.badge}`}>
                            {meta.text}
                          </span>
                          <span className="font-semibold text-white">{ev.mapDisplayName}</span>
                          <span className="font-mono text-slate-400">
                            R{ev.round} ({ev.side})
                          </span>
                          <span className="font-mono text-[11px] text-slate-400">
                            Spent ${ev.cashSpent.toLocaleString()} • Equip ${ev.equipValue.toLocaleString()}
                          </span>
                        </div>
                        <ArrowRight className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3 text-xs text-slate-400">
            Personal buy-sync discipline and cost efficiency require per-player round economy data. Re-import your demos
            or click Load Sample Data to explore these metrics.
          </div>
        )}
      </div>
    </div>
  );
}
