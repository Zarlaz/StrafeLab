import { AlertTriangle, Database, FolderSearch, RefreshCw, Upload } from 'lucide-react';

export function LoadingSkeleton({ cards = 4 }: { cards?: number }) {
  return (
    <div className="space-y-5 animate-pulse">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: cards }).map((_, i) => (
          <div key={i} className="h-24 rounded-xl border border-slate-800/80 bg-slate-900/60 p-4">
            <div className="h-3 w-24 rounded bg-slate-800" />
            <div className="mt-3 h-7 w-20 rounded bg-slate-800" />
            <div className="mt-2 h-2.5 w-32 rounded bg-slate-800/70" />
          </div>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="h-64 rounded-xl border border-slate-800/80 bg-slate-900/60" />
        <div className="h-64 rounded-xl border border-slate-800/80 bg-slate-900/60" />
      </div>
    </div>
  );
}

export function ErrorBanner({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-xs text-red-200">
      <div className="flex items-center gap-2.5">
        <AlertTriangle className="h-4 w-4 shrink-0 text-red-400" />
        <span>{message}</span>
      </div>
      {onRetry && (
        <button
          onClick={onRetry}
          className="flex items-center gap-1.5 rounded-lg border border-red-500/40 bg-red-500/15 px-3 py-1 font-semibold text-red-200 hover:bg-red-500/25"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Retry
        </button>
      )}
    </div>
  );
}

export function EmptyOnboarding({
  onImportClick,
  onLoadSample,
  onOpenSettings
}: {
  onImportClick?: () => void;
  onLoadSample?: () => void;
  onOpenSettings?: () => void;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-700/80 bg-slate-900/50 px-6 py-14 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-sky-500/15 text-sky-400 ring-1 ring-sky-500/30">
        <Upload className="h-6 w-6" />
      </div>
      <h2 className="mt-4 text-base font-bold text-white">No CS2 Demos Analyzed Yet</h2>
      <p className="mt-1.5 max-w-md text-xs leading-relaxed text-slate-400">
        Import one or more <code className="rounded bg-slate-800 px-1 py-0.5 text-sky-300">.dem</code> or Faceit{' '}
        <code className="rounded bg-slate-800 px-1 py-0.5 text-sky-300">.dem.zst</code> files locally in your browser (100% private, zero uploads),
        scan your local CS2 replays folder, or load synthetic sample matches to explore StrafeLab.
      </p>
      <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
        {onImportClick && (
          <button
            onClick={onImportClick}
            className="flex items-center gap-2 rounded-lg bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400"
          >
            <Upload className="h-3.5 w-3.5" /> Import .dem Files
          </button>
        )}
        {onOpenSettings && (
          <button
            onClick={onOpenSettings}
            className="flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700"
          >
            <FolderSearch className="h-3.5 w-3.5" /> Scan Replays Folder
          </button>
        )}
        {onLoadSample && (
          <button
            onClick={onLoadSample}
            className="flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700"
          >
            <Database className="h-3.5 w-3.5" /> Load Sample Data
          </button>
        )}
      </div>
    </div>
  );
}
