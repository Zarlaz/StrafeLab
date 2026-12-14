import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Download, Flame, MapPin, Play, Sparkles, Target, Terminal } from 'lucide-react';
import {
  api,
  CalloutZoneStat,
  DuelEvent,
  MapMetadata,
  radarImageUrl,
  ReplayBlindEvent,
  ReplayUtilityEvent,
  shortWeaponTag,
  worldToRadar
} from '../api/client';
import { ErrorBanner } from '../components/PageFeedback';

interface Props {
  steamId: string;
  refreshKey: number;
  onOpenReplay: (matchId: number, round?: number, tick?: number) => void;
}

type ViewMode = 'duels' | 'heatmap' | 'utility';
type OutcomeFilter = 'all' | 'won' | 'lost';
type UtilFilter = 'all' | 'Smoke' | 'Flashbang' | 'Molotov' | 'HeGrenade';

export default function RadarPage({ steamId, refreshKey, onOpenReplay }: Props) {
  const [maps, setMaps] = useState<MapMetadata[]>([]);
  const [selectedMap, setSelectedMap] = useState('de_mirage');
  const [side, setSide] = useState('');
  const [openingOnly, setOpeningOnly] = useState(false);
  const [viewMode, setViewMode] = useState<ViewMode>('duels');
  const [outcomeFilter, setOutcomeFilter] = useState<OutcomeFilter>('all');
  const [weaponFilter, setWeaponFilter] = useState('');
  const [utilFilter, setUtilFilter] = useState<UtilFilter>('all');
  const [showCallouts, setShowCallouts] = useState(true);
  const [mapMeta, setMapMeta] = useState<MapMetadata | null>(null);
  const [duels, setDuels] = useState<DuelEvent[]>([]);
  const [zones, setZones] = useState<CalloutZoneStat[]>([]);
  const [utilities, setUtilities] = useState<ReplayUtilityEvent[]>([]);
  const [blinds, setBlinds] = useState<ReplayBlindEvent[]>([]);
  const [selectedDuel, setSelectedDuel] = useState<DuelEvent | null>(null);
  const [copiedTick, setCopiedTick] = useState(false);
  const [error, setError] = useState('');
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    api.maps().then(setMaps).catch(() => {});
  }, []);

  useEffect(() => {
    setError('');
    setSelectedDuel(null);
    api.radar(selectedMap, side, openingOnly, steamId)
      .then((d) => {
        setMapMeta(d.map);
        setDuels(d.duels);
        setZones(d.zones ?? []);
        setUtilities(d.utilities ?? []);
        setBlinds(d.blinds ?? []);
      })
      .catch((e) => setError(e?.message || 'Failed to load radar duels'));
  }, [selectedMap, side, openingOnly, steamId, refreshKey]);

  const filteredUtilities = useMemo(() => {
    return utilities.filter((u) => {
      if (u.utilityType === 'Bomb') return false;
      if (utilFilter !== 'all' && u.utilityType !== utilFilter) return false;
      return true;
    });
  }, [utilities, utilFilter]);

  const weapons = useMemo(() => {
    const set = new Set<string>();
    for (const d of duels) {
      if (d.weapon) set.add(d.weapon);
    }
    return Array.from(set).sort();
  }, [duels]);

  const filteredDuels = useMemo(() => {
    return duels.filter((d) => {
      if (outcomeFilter === 'won' && !d.won) return false;
      if (outcomeFilter === 'lost' && d.won) return false;
      if (weaponFilter && d.weapon !== weaponFilter) return false;
      return true;
    });
  }, [duels, outcomeFilter, weaponFilter]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !mapMeta) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const img = new Image();
    img.src = radarImageUrl(mapMeta.mapName);

    const draw = () => {
      ctx.clearRect(0, 0, 1024, 1024);
      ctx.fillStyle = '#090e1a';
      ctx.fillRect(0, 0, 1024, 1024);
      if (img.complete && img.naturalWidth > 0) {
        ctx.drawImage(img, 0, 0, 1024, 1024);
      }

      if (viewMode === 'utility') {
        for (const u of filteredUtilities) {
          const [tx, ty] = worldToRadar(mapMeta, u.throwX, u.throwY, 1024);
          const [lx, ly] = worldToRadar(mapMeta, u.landX, u.landY, 1024);
          const style =
            u.utilityType === 'Smoke'
              ? { line: 'rgba(148, 163, 184, 0.55)', fill: 'rgba(203, 213, 225, 0.28)', stroke: 'rgba(226, 232, 240, 0.85)', r: 22 }
              : u.utilityType === 'Molotov'
                ? { line: 'rgba(249, 115, 22, 0.55)', fill: 'rgba(249, 115, 22, 0.28)', stroke: 'rgba(251, 146, 60, 0.9)', r: 19 }
                : u.utilityType === 'Flashbang'
                  ? { line: 'rgba(250, 204, 21, 0.5)', fill: 'rgba(253, 224, 71, 0.32)', stroke: 'rgba(254, 240, 138, 0.95)', r: 12 }
                  : { line: 'rgba(239, 68, 68, 0.55)', fill: 'rgba(239, 68, 68, 0.28)', stroke: 'rgba(248, 113, 113, 0.9)', r: 16 };

          ctx.save();
          ctx.setLineDash([6, 5]);
          ctx.strokeStyle = style.line;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(tx, ty);
          ctx.lineTo(lx, ly);
          ctx.stroke();
          ctx.setLineDash([]);

          // Throw origin dot
          ctx.fillStyle = u.side === 3 ? '#38bdf8' : '#f59e0b';
          ctx.beginPath();
          ctx.arc(tx, ty, 4, 0, Math.PI * 2);
          ctx.fill();

          // Landing impact zone
          ctx.fillStyle = style.fill;
          ctx.strokeStyle = style.stroke;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(lx, ly, style.r, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }
      } else if (viewMode === 'heatmap') {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        for (const d of filteredDuels) {
          const [px, py] = worldToRadar(mapMeta, d.playerX, d.playerY, 1024);
          const radius = d.isOpeningDuel ? 42 : 32;
          const grad = ctx.createRadialGradient(px, py, 2, px, py, radius);
          if (d.won) {
            grad.addColorStop(0, 'rgba(34, 197, 94, 0.34)');
            grad.addColorStop(0.5, 'rgba(16, 185, 129, 0.14)');
            grad.addColorStop(1, 'rgba(16, 185, 129, 0)');
          } else {
            grad.addColorStop(0, 'rgba(239, 68, 68, 0.36)');
            grad.addColorStop(0.5, 'rgba(249, 115, 22, 0.15)');
            grad.addColorStop(1, 'rgba(239, 68, 68, 0)');
          }
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(px, py, radius, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      } else {
        for (const d of filteredDuels) {
          const [px, py] = worldToRadar(mapMeta, d.playerX, d.playerY, 1024);
          const [ex, ey] = worldToRadar(mapMeta, d.enemyX, d.enemyY, 1024);
          const isSel = selectedDuel === d;

          ctx.strokeStyle = isSel
            ? 'rgba(56, 189, 248, 0.95)'
            : d.won
              ? 'rgba(34, 197, 94, 0.32)'
              : 'rgba(239, 68, 68, 0.32)';
          ctx.lineWidth = isSel ? 3.5 : 2;
          ctx.beginPath();
          ctx.moveTo(px, py);
          ctx.lineTo(ex, ey);
          ctx.stroke();

          ctx.fillStyle = d.won ? 'rgba(34, 197, 94, 0.88)' : 'rgba(239, 68, 68, 0.88)';
          ctx.beginPath();
          ctx.arc(px, py, isSel ? 10 : d.isOpeningDuel ? 7 : 5, 0, Math.PI * 2);
          ctx.fill();

          if (isSel) {
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 2.5;
            ctx.stroke();
          }
        }
      }

      if (showCallouts && mapMeta.callouts?.length) {
        ctx.font = 'bold 15px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        for (const c of mapMeta.callouts) {
          const [cx, cy] = worldToRadar(mapMeta, c.worldX, c.worldY, 1024);
          const tw = ctx.measureText(c.name).width;
          ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
          ctx.beginPath();
          ctx.roundRect(cx - tw / 2 - 8, cy - 11, tw + 16, 22, 6);
          ctx.fill();
          ctx.fillStyle = 'rgba(226, 232, 240, 0.92)';
          ctx.fillText(c.name, cx, cy);
        }
      }
    };

    img.onload = draw;
    draw();
  }, [mapMeta, filteredDuels, filteredUtilities, viewMode, showCallouts, selectedDuel]);

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!canvasRef.current || !mapMeta) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const rx = ((e.clientX - rect.left) / rect.width) * 1024;
    const ry = ((e.clientY - rect.top) / rect.height) * 1024;

    let best: DuelEvent | null = null;
    let bestDist2 = 24 * 24;
    for (const d of filteredDuels) {
      const [px, py] = worldToRadar(mapMeta, d.playerX, d.playerY, 1024);
      const dist2 = (px - rx) ** 2 + (py - ry) ** 2;
      if (dist2 < bestDist2) {
        bestDist2 = dist2;
        best = d;
      }
    }
    setSelectedDuel(best);
  };

  const wins = filteredDuels.filter((d) => d.won).length;
  const wr = filteredDuels.length > 0 ? (wins / filteredDuels.length) * 100 : 0;

  const exportPng = () => {
    const c = canvasRef.current;
    if (!c) return;
    const a = document.createElement('a');
    a.href = c.toDataURL('image/png');
    a.download = `${selectedMap}_${viewMode}.png`;
    a.click();
  };

  return (
    <div className="space-y-4">
      {error && <ErrorBanner message={error} />}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={selectedMap}
            onChange={(e) => setSelectedMap(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-100"
          >
            {maps.map((m) => (
              <option key={m.mapName} value={m.mapName}>{m.displayName}</option>
            ))}
          </select>

          <div className="flex rounded-lg border border-slate-700 bg-slate-900 p-0.5 text-xs">
            <button
              onClick={() => setViewMode('duels')}
              className={`flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition ${
                viewMode === 'duels' ? 'bg-sky-500 text-slate-950' : 'text-slate-300 hover:text-white'
              }`}
            >
              <Target className="h-3.5 w-3.5" /> Duels
            </button>
            <button
              onClick={() => setViewMode('heatmap')}
              className={`flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition ${
                viewMode === 'heatmap' ? 'bg-amber-500 text-slate-950' : 'text-slate-300 hover:text-white'
              }`}
            >
              <Flame className="h-3.5 w-3.5" /> Heatmap
            </button>
            <button
              onClick={() => setViewMode('utility')}
              className={`flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition ${
                viewMode === 'utility' ? 'bg-emerald-500 text-slate-950' : 'text-slate-300 hover:text-white'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" /> Utility
            </button>
          </div>

          <select
            value={side}
            onChange={(e) => setSide(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100"
          >
            <option value="">Both Sides</option>
            <option value="CT">CT Side</option>
            <option value="T">T Side</option>
          </select>

          {viewMode === 'utility' ? (
            <select
              value={utilFilter}
              onChange={(e) => setUtilFilter(e.target.value as UtilFilter)}
              className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100"
            >
              <option value="all">All Utility ({utilities.filter((u) => u.utilityType !== 'Bomb').length})</option>
              <option value="Smoke">Smokes</option>
              <option value="Flashbang">Flashbangs</option>
              <option value="Molotov">Molotovs / Incendiary</option>
              <option value="HeGrenade">HE Grenades</option>
            </select>
          ) : (
            <>
              <select
                value={outcomeFilter}
                onChange={(e) => setOutcomeFilter(e.target.value as OutcomeFilter)}
                className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100"
              >
                <option value="all">All Outcomes</option>
                <option value="won">Won Duels Only</option>
                <option value="lost">Lost Duels Only</option>
              </select>

              <select
                value={weaponFilter}
                onChange={(e) => setWeaponFilter(e.target.value)}
                className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100"
              >
                <option value="">All Weapons</option>
                {weapons.map((w) => (
                  <option key={w} value={w}>{shortWeaponTag(w)}</option>
                ))}
              </select>

              <label className="flex cursor-pointer items-center gap-1.5 text-xs text-slate-300">
                <input type="checkbox" checked={openingOnly} onChange={(e) => setOpeningOnly(e.target.checked)} />
                Opening Only
              </label>
            </>
          )}

          <button
            onClick={() => setShowCallouts((s) => !s)}
            className={`flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium ${
              showCallouts
                ? 'border-sky-500/40 bg-sky-500/15 text-sky-300'
                : 'border-slate-700 bg-slate-900 text-slate-400'
            }`}
          >
            <MapPin className="h-3.5 w-3.5" /> Callouts
          </button>
        </div>

        <div className="flex items-center gap-3 text-xs">
          {viewMode === 'utility' ? (
            <span className="font-mono text-slate-300">
              {filteredUtilities.length} utility throws • <b className="text-amber-300">{blinds.length} blinds</b>
            </span>
          ) : (
            <span className="font-mono text-slate-300">
              {filteredDuels.length} duels • <b className="text-emerald-400">{wr.toFixed(2)}% WR</b>
            </span>
          )}
          <button
            onClick={exportPng}
            className="flex items-center gap-1.5 rounded-lg bg-slate-800 px-3 py-1.5 text-slate-200 hover:bg-slate-700"
          >
            <Download className="h-3.5 w-3.5" /> Export PNG
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1fr_290px]">
        <div className="relative flex justify-center rounded-xl border border-slate-800 bg-slate-950 p-3">
          <canvas
            ref={canvasRef}
            width={1024}
            height={1024}
            onClick={viewMode === 'utility' ? undefined : handleCanvasClick}
            className="aspect-square max-h-[72vh] w-auto max-w-full cursor-crosshair rounded-lg"
          />

          {selectedDuel && viewMode !== 'utility' && (
            <div className="absolute bottom-3 left-3 right-3 rounded-xl border border-sky-500/40 bg-slate-900/95 p-3.5 text-xs shadow-2xl backdrop-blur sm:bottom-5 sm:left-auto sm:right-5 sm:w-64">
              <div className="flex items-center justify-between">
                <span className={`rounded px-1.5 py-0.5 font-bold ${selectedDuel.won ? 'bg-emerald-500/20 text-emerald-300' : 'bg-red-500/20 text-red-300'}`}>
                  {selectedDuel.won ? 'WON DUEL' : 'LOST DUEL'}
                </span>
                <button onClick={() => setSelectedDuel(null)} className="text-slate-400 hover:text-white">✕</button>
              </div>
              <div className="mt-2 space-y-1 text-slate-300">
                <div>Round <b className="text-white">{selectedDuel.round}</b> • Side <b className="text-white">{selectedDuel.side}</b></div>
                <div>Weapon: <b className="font-mono text-sky-300">{shortWeaponTag(selectedDuel.weapon)}</b></div>
                {selectedDuel.isOpeningDuel && (
                  <div className="inline-block rounded bg-violet-500/20 px-1.5 py-0.5 text-[10px] font-bold text-violet-300">
                    Opening Duel
                  </div>
                )}
              </div>
              {selectedDuel.matchId > 0 && (
                <div className="mt-3 flex gap-1.5">
                  <button
                    onClick={() => onOpenReplay(selectedDuel.matchId, selectedDuel.round, Math.max(0, selectedDuel.tick - 96))}
                    className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-sky-500 py-1.5 font-semibold text-slate-950 hover:bg-sky-400"
                  >
                    <Play className="h-3.5 w-3.5" /> 2D Replay
                  </button>
                  <button
                    onClick={() => {
                      const t = Math.max(0, Math.round(selectedDuel.tick - 96));
                      navigator.clipboard?.writeText(`demo_gototick ${t}`).catch(() => {});
                      setCopiedTick(true);
                      setTimeout(() => setCopiedTick(false), 1800);
                    }}
                    title="Copy CS2 console command (demo_gototick)"
                    className="flex items-center justify-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-slate-200 hover:bg-slate-700"
                  >
                    {copiedTick ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Terminal className="h-3.5 w-3.5" />}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Side Panel: Callout Zone Performance or Utility Summary */}
        <div className="flex flex-col rounded-xl border border-slate-800 bg-slate-900/60 p-4">
          {viewMode === 'utility' ? (
            <>
              <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-300">Utility Lineup Summary</h3>
              <p className="mt-0.5 text-[11px] text-slate-400">
                Dashed lines show throw-to-land trajectory (blue = CT, amber = T).
              </p>
              <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                {(['Smoke', 'Flashbang', 'Molotov', 'HeGrenade'] as const).map((t) => {
                  const cnt = utilities.filter((u) => u.utilityType === t).length;
                  const label = t === 'Flashbang' ? 'Flashes' : t === 'HeGrenade' ? 'HE Nades' : `${t}s`;
                  return (
                    <button
                      key={t}
                      onClick={() => setUtilFilter(utilFilter === t ? 'all' : t)}
                      className={`rounded-lg border p-2.5 text-left transition ${
                        utilFilter === t
                          ? 'border-emerald-500/60 bg-emerald-500/15'
                          : 'border-slate-800 bg-slate-950/70 hover:border-slate-700'
                      }`}
                    >
                      <div className="text-[10.5px] text-slate-400">{label}</div>
                      <div className="mt-0.5 font-mono text-base font-bold text-white">{cnt}</div>
                    </button>
                  );
                })}
              </div>
              <div className="mt-3 rounded-lg border border-slate-800 bg-slate-950/70 p-3 text-xs">
                <div className="text-[11px] text-slate-400">Flash Impact on {mapMeta?.displayName}</div>
                <div className="mt-1 font-mono text-sm font-bold text-amber-300">
                  {blinds.length} blinds •{' '}
                  {blinds.length > 0
                    ? `${(blinds.reduce((a, b) => a + b.durationSec, 0) / blinds.length).toFixed(2)}s avg`
                    : '0.00s avg'}
                </div>
              </div>
            </>
          ) : (
            <>
              <h3 className="text-xs font-bold uppercase tracking-wider text-sky-300">Callout Zone Performance</h3>
              <p className="mt-0.5 text-[11px] text-slate-400">
                Duel winrate grouped by nearest map callout.
              </p>
              <div className="mt-3 max-h-[60vh] space-y-1.5 overflow-y-auto pr-1 text-xs">
                {zones.map((z) => (
                  <div
                    key={z.callout}
                    className="flex items-center justify-between rounded-lg bg-slate-950/70 px-2.5 py-2"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-white">{z.callout}</div>
                      <div className="text-[10.5px] text-slate-400">
                        {z.wins}W-{z.losses}L ({z.duels})
                        {z.openingDuels > 0 && ` • ${z.openingDuels} open`}
                      </div>
                    </div>
                    <span
                      className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[11px] font-bold ${
                        z.winratePct >= 55
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : z.winratePct < 45
                            ? 'bg-red-500/15 text-red-300'
                            : 'bg-amber-500/15 text-amber-300'
                      }`}
                    >
                      {z.winratePct.toFixed(1)}%
                    </span>
                  </div>
                ))}
                {zones.length === 0 && (
                  <div className="py-4 text-center text-[11px] text-slate-500">No duels recorded on this map yet.</div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
