import { useEffect, useState } from 'react';
import { Dumbbell, Flame } from 'lucide-react';
import { LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts';
import { api, HabitLabMetrics, SessionFatiguePoint, WarmupDrill } from '../api/client';
import { ErrorBanner, LoadingSkeleton } from '../components/PageFeedback';

interface Props {
  steamId: string;
  timeframe: string;
  refreshKey: number;
}

export default function HabitLabPage({ steamId, timeframe, refreshKey }: Props) {
  const [data, setData] = useState<{
    summary: HabitLabMetrics;
    fatigue: SessionFatiguePoint[];
    warmup: WarmupDrill[];
  } | null>(null);
  const [error, setError] = useState('');
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    setError('');
    api.habits(steamId, timeframe)
      .then(setData)
      .catch((e) => setError(e?.message || 'Failed to load Habit Lab'));
  }, [steamId, timeframe, refreshKey, reloadTick]);

  if (error) return <ErrorBanner message={error} onRetry={() => setReloadTick((n) => n + 1)} />;
  if (!data) return <LoadingSkeleton cards={4} />;

  const { summary: s, fatigue, warmup } = data;
  const totalEng = Math.max(1, (s.tapCount ?? 0) + (s.burstCount ?? 0) + (s.sprayCount ?? 0));
  const tapPct = ((s.tapCount ?? 0) / totalEng) * 100;
  const burstPct = ((s.burstCount ?? 0) / totalEng) * 100;
  const sprayPct = ((s.sprayCount ?? 0) / totalEng) * 100;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Unused Utility on Death" value={`$${(s.avgUnusedUtilityDollars ?? 0).toFixed(0)}`} sub="Avg wasted value per death" color="text-amber-400" />
        <StatCard label="Avg Time to Damage" value={`${(s.avgTtdMs ?? 0).toFixed(0)} ms`} sub="First sight to damage dealt" color="text-sky-400" />
        <StatCard label="Trade Efficiency" value={`${(s.tradeEfficiencyPct ?? 0).toFixed(1)}%`} sub={`${s.tradeKills ?? 0} trade kills / ${s.untradedDeaths ?? 0} untraded`} color="text-emerald-400" />
        <StatCard label="Flash Impact" value={`${s.enemiesBlinded ?? 0} blinded`} sub={`Avg ${(s.avgEnemyBlindSec ?? 0).toFixed(1)}s • ${s.teamFlashes ?? 0} team`} color="text-violet-400" />
      </div>

      {/* Tap / Burst / Spray Split */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
        <div className="mb-2 flex items-center justify-between text-xs">
          <span className="font-semibold text-white">Engagement Style (Tap / Burst / Spray)</span>
          <span className="font-mono text-slate-300">
            Tap {tapPct.toFixed(0)}% • Burst {burstPct.toFixed(0)}% • Spray {sprayPct.toFixed(0)}%
          </span>
        </div>
        <div className="flex h-3 overflow-hidden rounded-full bg-slate-800">
          <div style={{ width: `${tapPct}%` }} className="bg-emerald-500" />
          <div style={{ width: `${burstPct}%` }} className="bg-sky-500" />
          <div style={{ width: `${sprayPct}%` }} className="bg-amber-500" />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Session Fatigue Curve */}
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
          <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-white">
            <Flame className="h-4 w-4 text-orange-400" />
            Session Fatigue Curve (Game #1 → #5+)
          </div>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={fatigue}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="gameNumberInSession" tickFormatter={(v) => `Game #${v}`} tick={{ fill: '#94a3b8', fontSize: 11 }} />
                <YAxis domain={[0, 100]} tick={{ fill: '#94a3b8', fontSize: 11 }} />
                <Tooltip contentStyle={{ backgroundColor: '#0f172a', border: '1px solid #334155', borderRadius: 8 }} />
                <Line type="monotone" dataKey="avgCounterStrafePct" name="Counter-Strafe %" stroke="#38bdf8" strokeWidth={2.5} />
                <Line type="monotone" dataKey="avgOverflickPct" name="Overflick %" stroke="#f97316" strokeWidth={2} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Personalized Warmup Coach */}
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
          <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-white">
            <Dumbbell className="h-4 w-4 text-emerald-400" />
            Personalized Warmup Coach
          </div>
          <div className="space-y-2.5">
            {warmup.map((w, i) => (
              <div key={i} className="rounded-lg bg-slate-950/70 p-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-white">{w.title}</span>
                  <span className="rounded bg-sky-500/20 px-2 py-0.5 font-mono text-[11px] text-sky-300">{w.duration}</span>
                </div>
                <div className="mt-0.5 text-[11px] font-medium text-amber-300">Targets: {w.targetLeak}</div>
                <div className="mt-1 text-slate-400">{w.instructions}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function StatCard({ label, value, sub, color }: { label: string; value: string; sub: string; color: string }) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
      <div className="text-xs text-slate-400">{label}</div>
      <div className={`mt-1 text-2xl font-bold ${color}`}>{value}</div>
      <div className="mt-1 text-[11px] text-slate-500">{sub}</div>
    </div>
  );
}
