/// <reference lib="webworker" />

interface ParseRequest {
  id: string;
  type: 'parse';
  bytes: ArrayBuffer;
  fileName: string;
  lastModified: number;
  preferredSteamId: string;
  dotnetUrl: string;
}

interface SampleRequest {
  id: string;
  type: 'sample';
  dotnetUrl: string;
}

type WorkerRequest = ParseRequest | SampleRequest;

let exportsPromise: Promise<any> | null = null;

async function getDotnetExports(dotnetUrl: string) {
  if (exportsPromise) return exportsPromise;

  exportsPromise = (async () => {
    let mod: any;
    try {
      mod = await import(/* @vite-ignore */ dotnetUrl);
    } catch (e: any) {
      exportsPromise = null;
      throw new Error(
        `WASM demo parser runtime not found at ${dotnetUrl}. Run the GitHub Pages / WASM build first so Web/public/wasm/_framework exists. (${e?.message || e})`
      );
    }

    const { dotnet } = mod;
    const { setModuleImports, getAssemblyExports, getConfig } = await dotnet
      .withDiagnosticTracing(false)
      .create();

    setModuleImports('workerBridge', {
      reportProgress: (fileName: string, pct: number) => {
        self.postMessage({ type: 'progress', fileName, pct });
      }
    });

    const config = getConfig();
    const assemblyExports = await getAssemblyExports(config.mainAssemblyName);
    return assemblyExports.cs2Analyzer.Wasm.DemoWasmBridge;
  })();

  return exportsPromise;
}

self.onmessage = async (ev: MessageEvent<WorkerRequest>) => {
  const msg = ev.data;
  try {
    if (msg.type === 'parse') {
      self.postMessage({ type: 'progress', fileName: msg.fileName, pct: 3, stage: 'Loading .NET WASM runtime...' });
    }
    const bridge = await getDotnetExports(msg.dotnetUrl);
    if (msg.type === 'parse') {
      self.postMessage({ type: 'progress', fileName: msg.fileName, pct: 6, stage: 'Starting CS2 demo parser...' });
      const bytes = new Uint8Array(msg.bytes);
      const json: string = await bridge.ParseDemoAsync(
        bytes,
        msg.fileName,
        msg.lastModified,
        msg.preferredSteamId || ''
      );
      self.postMessage({ type: 'progress', fileName: msg.fileName, pct: 98, stage: 'Saving match to IndexedDB...' });
      self.postMessage({ id: msg.id, ok: true, json });
    } else if (msg.type === 'sample') {
      const json: string = bridge.GenerateSampleMatches();
      self.postMessage({ id: msg.id, ok: true, json });
    }
  } catch (err: any) {
    self.postMessage({
      id: msg.id,
      ok: false,
      error: err?.stack || err?.message || String(err)
    });
  }
};
