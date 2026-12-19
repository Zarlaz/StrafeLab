import { useEffect, useMemo, useState } from 'react';
import { Play } from 'lucide-react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
  Cell,
  ReferenceLine
} from 'recharts';
import { api, FlickEvent, OverviewMetrics, shortWeaponTag, ShotEvent, WeaponStatSummary } from '../api/client';
import { ErrorBanner, LoadingSkeleton } from '../components/PageFeedback';
import { CHART_TOOLTIP_PROPS } from '../components/chartTheme';

interface Props {
  steamId: string;
  timeframe: string;
  refreshKey: number;
  onOpenReplay: (matchId: number, round?: number, tick?: number) => void;
}

export default function MechanicsPage({ steamId, timeframe, refreshKey, onOpenReplay }: Props) {
  const [csData, setCsData] = useState<{ metrics: OverviewMetrics; weapons: WeaponStatSummary[]; shots: ShotEvent[] } | null>(null);
  const [flicks, setFlicks] = useState<FlickEvent[]>([]);
  const [error, setError] = useState('');
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    setError('');
    Promise.all([
      api.counterStrafe(steamId, timeframe),
      api.flicks(steamId, timeframe)
    ])
      .then(([cs, fl]) => {
        setCsData({ metrics: cs.metrics, weapons: cs.weapons, shots: cs.shots ?? [] });
        setFlicks(fl.flicks ?? []);
      })
      .catch((e) => setError(e?.message || 'Failed to load mechanics analytics'));
  }, [steamId, timeframe, refreshKey, reloadTick]);

  const velocityHistogram = useMemo(() => {
    const shots = csData?.shots ?? [];
    const buckets = [
      { label: '0-10%', min: 0, max: 0.1, count: 0, accurate: true },
      { label: '10-20%', min: 0.1, max: 0.2, count: 0, accurate: true },
      { label: '20-34%', min: 0.2, max: 0.34, count: 0, accurate: true },
      { label: '34-50%', min: 0.34, max: 0.5, count: 0, accurate: false },
      { label: '50-75%', min: 0.5, max: 0.75, count: 0, accurate: false },
      { label: '75-100%+', min: 0.75, max: 99, count: 0, accurate: false }
    ];
    for (const s of shots) {
      const r = Math.max(0, s.speedRatio ?? 0);
      const b = buckets.find((x) => r >= x.min && r < x.max) ?? buckets[buckets.length - 1];
      b.count++;
    }
    return buckets;
  }, [csData?.shots]);

  if (error) return <ErrorBanner message={error} onRetry={() => setReloadTick((n) => n + 1)} />;
  if (!csData) return <LoadingSkeleton cards={2} />;

  const { metrics: m, weapons, shots } = csData;
  const roundedWeapons = weapons.map((w) => ({
    ...w,
    counterStrafePct: Number((w.counterStrafePct ?? 0).toFixed(2))
  }));
  const flickDist = [
    { name: 'On Target', value: Number((m.onTargetPct ?? 0).toFixed(2)), color: '#22c55e' },
    { name: 'Overflick', value: Number((m.overflickPct ?? 0).toFixed(2)), color: '#f97316' },
    { name: 'Underflick', value: Number((m.underflickPct ?? 0).toFixed(2)), color: '#38bdf8' }
  ];

  return (
    <div className="space-y-6">
      {/* Row 1: Counter-Strafe by Weapon + Velocity Histogram */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-white">Counter-Strafe Accuracy by Weapon</h2>
              <p className="text-xs text-slate-400">First-bullet velocity &lt;= 34% weapon max speed threshold</p>
            </div>
            <span className="rounded-lg bg-emerald-500/15 px-3 py-1 font-mono text-sm font-bold text-emerald-300">
              {(m.counterStrafeAccuracyPct ?? 0).toFixed(2)}%
            </span>
          </div>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={roundedWeapons}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="weapon" tickFormatter={(w) => shortWeaponTag(w)} tick={{ fill: '#94a3b8', fontSize: 11 }} />
                <YAxis domain={[0, 100]} tick={{ fill: '#94a3b8', fontSize: 11 }} />
                <Tooltip {...CHART_TOOLTIP_PROPS} />
                <Bar dataKey="counterStrafePct" name="Accurate %" fill="#38bdf8" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-white">First-Shot Velocity Distribution</h2>
              <p className="text-xs text-slate-400">
                {shots.length} sampled duel shots • Green &lt;= 34% (accurate) vs Orange &gt; 34% (moving)
              </p>
            </div>
          </div>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={velocityHistogram}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="label" tick={{ fill: '#94a3b8', fontSize: 11 }} />
                <YAxis tick={{ fill: '#94a3b8', fontSize: 11 }} />
                <Tooltip {...CHART_TOOLTIP_PROPS} />
                <ReferenceLine x="20-34%" stroke="#22c55e" strokeDasharray="4 4" />
                <Bar dataKey="count" name="Shots" radius={[6, 6, 0, 0]}>
                  {velocityHistogram.map((b, idx) => (
                    <Cell key={idx} fill={b.accurate ? '#22c55e' : '#f97316'} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Weapon Breakdown Table */}
      {weapons.length > 0 && (
        <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-900/60">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 bg-slate-900/90 text-slate-400">
              <tr>
                <th className="px-4 py-2.5">Weapon</th>
                <th className="px-3 py-2.5">First Shots</th>
                <th className="px-3 py-2.5">Accurate</th>
                <th className="px-3 py-2.5">Counter-Strafe %</th>
                <th className="px-3 py-2.5">Avg Speed Ratio</th>
                <th className="px-3 py-2.5">Hit % (Stopped)</th>
                <th className="px-3 py-2.5">Hit % (Moving)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {weapons.map((w) => (
                <tr key={w.weapon} className="hover:bg-slate-800/40">
                  <td className="px-4 py-2 font-semibold text-white">{shortWeaponTag(w.weapon)}</td>
                  <td className="px-3 py-2 font-mono text-slate-300">{w.totalFirstShots}</td>
                  <td className="px-3 py-2 font-mono text-slate-300">{w.accurateShots}</td>
                  <td className="px-3 py-2 font-mono font-bold text-emerald-400">{(w.counterStrafePct ?? 0).toFixed(2)}%</td>
                  <td className="px-3 py-2 font-mono text-slate-300">{((w.avgSpeedRatio ?? 0) * 100).toFixed(2)}%</td>
                  <td className="px-3 py-2 font-mono text-sky-300">{(w.hitRateAccuratePct ?? 0).toFixed(2)}%</td>
                  <td className="px-3 py-2 font-mono text-amber-300">{(w.hitRateMovingPct ?? 0).toFixed(2)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Overflick / Underflick Breakdown */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
          <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-white">Flick Correction &amp; Pre-Aim Profile</h2>
            <span
              className={`rounded-md px-2 py-0.5 font-mono text-[11px] font-bold ${
                (m.avgPreAimErrorDeg ?? 0) <= 5
                  ? 'bg-emerald-500/15 text-emerald-300'
                  : (m.avgPreAimErrorDeg ?? 0) <= 9
                    ? 'bg-sky-500/15 text-sky-300'
                    : 'bg-amber-500/15 text-amber-300'
              }`}
              title="Average crosshair angular adjustment in the 100ms before firing"
            >
              Pre-Aim: {(m.avgPreAimErrorDeg ?? 0).toFixed(2)}°
            </span>
          </div>
          <p className="mb-3 text-xs text-slate-400">
            Crosshair angle 100ms before shot vs shot tick • Avg overshoot: {(m.avgOvershootDeg ?? 0).toFixed(2)}°
          </p>
          <div className="h-52">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={flickDist}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="name" tick={{ fill: '#94a3b8', fontSize: 12 }} />
                <YAxis domain={[0, 100]} tick={{ fill: '#94a3b8', fontSize: 11 }} />
                <Tooltip {...CHART_TOOLTIP_PROPS} />
                <Bar dataKey="value" name="Share %" radius={[6, 6, 0, 0]}>
                  {flickDist.map((d, i) => <Cell key={i} fill={d.color} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white">Recent Flick Samples</h2>
            <span className="text-[11px] text-slate-400">Click any row to watch in 2D Replay</span>
          </div>
          <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1 text-xs">
            {flicks.slice(0, 40).map((f, i) => (
              <button
                key={i}
                onClick={() => {
                  if (f.matchId > 0) onOpenReplay(f.matchId, f.round, Math.max(0, f.tick - 96));
                }}
                className="flex w-full items-center justify-between rounded bg-slate-950/60 px-3 py-1.5 text-left font-mono transition hover:bg-slate-800/80"
              >
                <span className="text-slate-300">R{f.round} • {shortWeaponTag(f.weapon)}</span>
                <div className="flex items-center gap-2.5">
                  <span className={f.classification === 'Overflick' ? 'text-orange-400' : f.classification === 'Underflick' ? 'text-sky-400' : 'text-emerald-400'}>
                    {f.classification} ({f.overshootDeg >= 0 ? '+' : ''}{f.overshootDeg.toFixed(2)}°)
                  </span>
                  {f.matchId > 0 && <Play className="h-3 w-3 text-sky-400" />}
                </div>
              </button>
            ))}
            {flicks.length === 0 && <div className="text-slate-500">No flick samples yet.</div>}
          </div>
        </div>
      </div>
    </div>
  );
}
