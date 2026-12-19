import { useEffect, useRef, useState } from 'react';
import { Download, FolderOpen, HardDrive, Save, ShieldCheck, Trash2, Upload } from 'lucide-react';
import { api, ParsedPlayerInfo } from '../api/client';
import { isSupportedDemoFileName, normalizeDemoFileName } from '../utils/demoArchive';

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val.toFixed(idx >= 2 ? 2 : 0)} ${units[idx]}`;
}

export default function SettingsPage({
  players,
  onDataChanged,
  onPrimarySteamIdChanged,
  onImportDemos
}: {
  players: ParsedPlayerInfo[];
  onDataChanged: () => void;
  onPrimarySteamIdChanged?: (steamId: string) => void;
  onImportDemos?: (files: File[]) => void;
}) {
  const [steamId, setSteamId] = useState('');
  const [skipExisting, setSkipExisting] = useState(true);
  const [storage, setStorage] = useState<{ usageBytes: number; quotaBytes: number; matchCount: number } | null>(null);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const backupInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);

  const refreshStorage = () => {
    api.storageEstimate().then(setStorage).catch(() => {});
  };

  useEffect(() => {
    api.settings()
      .then((s) => setSteamId(s.steamId))
      .catch((e) => setErr(e?.message || 'Failed to load settings'));
    refreshStorage();
  }, [players.length]);

  const save = async () => {
    setErr('');
    try {
      await api.saveSettings({ steamId });
      setMsg('Settings saved locally in your browser!');
      onPrimarySteamIdChanged?.(steamId.trim());
    } catch (e: any) {
      setErr(e?.message || 'Failed to save settings');
    }
  };

  const dispatchFolderDemos = async (demFiles: File[]) => {
    if (demFiles.length === 0) {
      setMsg('No .dem, .dem.zst, or .dem.gz files found in the selected folder.');
      return;
    }
    if (skipExisting) {
      const existing = await api.existingFileNames();
      const fresh = demFiles.filter(
        (f) => !existing.has(f.name.toLowerCase()) && !existing.has(normalizeDemoFileName(f.name).toLowerCase())
      );
      const skipped = demFiles.length - fresh.length;
      if (fresh.length === 0) {
        setMsg(`All ${demFiles.length} demo file(s) in that folder are already imported!`);
        return;
      }
      setMsg(
        skipped > 0
          ? `Found ${demFiles.length} demo file(s) — skipped ${skipped} already imported, parsing ${fresh.length} new in worker...`
          : `Found ${fresh.length} new demo file(s) — parsing in background worker...`
      );
      onImportDemos?.(fresh);
      return;
    }
    setMsg(`Found ${demFiles.length} demo file(s) — parsing in background worker...`);
    onImportDemos?.(demFiles);
  };

  const scanLocalFolder = async () => {
    setErr('');
    const w = window as any;
    if (typeof w.showDirectoryPicker === 'function') {
      try {
        const dirHandle = await w.showDirectoryPicker({ mode: 'read' });
        const demFiles: File[] = [];
        for await (const entry of dirHandle.values()) {
          if (entry.kind === 'file' && isSupportedDemoFileName(entry.name)) {
            demFiles.push(await entry.getFile());
          }
        }
        await dispatchFolderDemos(demFiles);
        return;
      } catch (e: any) {
        if (e?.name === 'AbortError') return;
      }
    }
    // Fallback for Firefox/Safari
    folderInputRef.current?.click();
  };

  const handleImportBackup = async (file: File) => {
    setErr('');
    try {
      const res = await api.importBackup(file);
      setMsg(`Restored ${res.matches} matches, ${res.strats} strats, and ${res.bookmarks} bookmarks!`);
      onDataChanged();
    } catch (e: any) {
      setErr(e?.message || 'Invalid backup file');
    }
  };

  const clearAll = async () => {
    if (!confirm('Clear all parsed matches, voice clips, and bookmarks from this browser?')) return;
    await api.clearAllData();
    setMsg('All local browser data cleared.');
    onDataChanged();
  };

  return (
    <div className="max-w-2xl space-y-5">
      {/* Privacy / Stateless Banner */}
      <div className="flex items-start gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-xs text-emerald-200">
        <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
        <div>
          <div className="font-semibold text-white">100% Stateless &amp; Private (Runs Locally in Your Browser)</div>
          <div className="mt-0.5 text-emerald-200/80">
            Demos are parsed locally using WebAssembly and stored in your browser&apos;s IndexedDB. Nothing is ever uploaded to a server.
          </div>
        </div>
      </div>

      {/* Profile Settings */}
      <div className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/60 p-5">
        <h2 className="text-sm font-semibold text-white">Player Profile</h2>

        <div className="space-y-2">
          <label className="block text-xs text-slate-400">Primary SteamID64 (auto-selected on startup)</label>
          <div className="flex flex-wrap gap-2">
            <input
              value={steamId}
              onChange={(e) => setSteamId(e.target.value)}
              placeholder="76561198000000001"
              className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white focus:border-sky-500 focus:outline-none"
            />
            {players.length > 0 && (
              <select
                value=""
                onChange={(e) => {
                  if (e.target.value) setSteamId(e.target.value);
                }}
                className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-slate-300"
              >
                <option value="">Pick from parsed players...</option>
                {players.map((p) => (
                  <option key={p.steamId} value={p.steamId}>
                    {p.name} ({p.steamId})
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>

        <button
          onClick={save}
          className="flex items-center gap-1.5 rounded-lg bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400"
        >
          <Save className="h-3.5 w-3.5" /> Save Profile
        </button>
      </div>

      {/* Folder Scanner & Workspace Backup */}
      <div className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/60 p-5">
        <h2 className="text-sm font-semibold text-white">Local Replays &amp; Workspace Backup</h2>

        <input
          ref={folderInputRef}
          type="file"
          multiple
          // @ts-ignore webkitdirectory is supported by Chromium/Firefox/Safari
          webkitdirectory=""
          className="hidden"
          onChange={(e) => {
            if (e.target.files?.length) {
              const dems = Array.from(e.target.files).filter((f) => isSupportedDemoFileName(f.name));
              void dispatchFolderDemos(dems);
            }
            e.target.value = '';
          }}
        />

        <input
          ref={backupInputRef}
          type="file"
          accept=".json"
          className="hidden"
          onChange={(e) => {
            if (e.target.files?.[0]) handleImportBackup(e.target.files[0]);
            e.target.value = '';
          }}
        />

        <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-300">
          <input
            type="checkbox"
            checked={skipExisting}
            onChange={(e) => setSkipExisting(e.target.checked)}
            className="accent-emerald-500"
          />
          Skip already-imported demos when scanning a folder (incremental sync)
        </label>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={scanLocalFolder}
            className="flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-4 py-2 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25"
          >
            <FolderOpen className="h-3.5 w-3.5" /> Scan Local CS2 Replays Folder
          </button>

          <button
            onClick={() => api.exportBackup().then(() => setMsg('Backup JSON downloaded!'))}
            className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700"
          >
            <Download className="h-3.5 w-3.5 text-sky-400" /> Export Backup (.json)
          </button>

          <button
            onClick={() => backupInputRef.current?.click()}
            className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700"
          >
            <Upload className="h-3.5 w-3.5 text-amber-400" /> Import Backup
          </button>

          <button
            onClick={clearAll}
            className="flex items-center gap-1.5 rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-2 text-xs font-semibold text-red-300 hover:bg-red-500/20"
          >
            <Trash2 className="h-3.5 w-3.5" /> Clear Browser Data
          </button>
        </div>

        {msg && <div className="rounded-lg bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300">{msg}</div>}
        {err && <div className="rounded-lg bg-red-500/10 px-3 py-2 text-xs text-red-300">{err}</div>}
      </div>

      {/* Browser Storage Meter */}
      {storage && (
        <div className="space-y-2.5 rounded-xl border border-slate-800 bg-slate-900/60 p-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <HardDrive className="h-4 w-4 text-sky-400" />
              Local Browser Storage (IndexedDB)
            </div>
            <span className="font-mono text-xs text-slate-300">
              {storage.matchCount} {storage.matchCount === 1 ? 'match' : 'matches'}
            </span>
          </div>
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Used: <strong className="text-slate-200">{formatBytes(storage.usageBytes)}</strong></span>
            <span>Quota: <strong className="text-slate-200">{storage.quotaBytes > 0 ? formatBytes(storage.quotaBytes) : 'Dynamic'}</strong></span>
          </div>
          {storage.quotaBytes > 0 && (
            <div className="h-2 overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full bg-sky-500 transition-all"
                style={{ width: `${Math.min(100, Math.max(1, (storage.usageBytes / storage.quotaBytes) * 100))}%` }}
              />
            </div>
          )}
          <div className="text-[11px] text-slate-500">
            Replay frames are stored lazily in a separate object store so analytics stay fast even with large match libraries.
          </div>
        </div>
      )}
    </div>
  );
}
