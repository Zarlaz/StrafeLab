/// <reference lib="webworker" />

// Tell .NET 10's dotnet.js that this is a standalone Web Worker ("sidecar"),
// NOT an Emscripten pthread worker waiting on __mono_message__ preload from main thread.
(globalThis as any).dotnetSidecar = true;

interface ParseRequest {
  type: 'parse';
  id: number;
  dotnetUrl: string;
  buffer: ArrayBuffer;
  fileName: string;
  lastModified: number;
  preferredSteamId: string;
  decodeVoiceAudio: boolean;
}

let bridgePromise: Promise<any> | null = null;
let activeJobId = 0;

async function ensureBridge(dotnetUrl: string) {
  if (bridgePromise) return bridgePromise;

  bridgePromise = (async () => {
    const mod = await import(/* @vite-ignore */ dotnetUrl);
    const { dotnet } = mod;
    const { setModuleImports, getAssemblyExports, getConfig } = await dotnet
      .withDiagnosticTracing(false)
      .create();

    setModuleImports('workerBridge', {
      reportProgress: (fileName: string, pct: number) => {
        self.postMessage({ type: 'progress', id: activeJobId, fileName, pct });
      },
      // Already running off the main thread in a Web Worker — no UI yield needed
      yieldToBrowser: () => Promise.resolve()
    });

    const config = getConfig();
    const assemblyExports = await getAssemblyExports(config.mainAssemblyName);
    return assemblyExports.cs2Analyzer.Wasm.DemoWasmBridge;
  })().catch((err) => {
    bridgePromise = null;
    throw err;
  });

  return bridgePromise;
}

self.addEventListener('message', async (ev: MessageEvent<ParseRequest>) => {
  const msg = ev.data;
  if (!msg || msg.type !== 'parse') return;

  activeJobId = msg.id;
  try {
    self.postMessage({ type: 'stage', id: msg.id, fileName: msg.fileName, pct: 6, stage: 'Loading .NET WASM worker...' });
    const bridge = await ensureBridge(msg.dotnetUrl);
    self.postMessage({ type: 'stage', id: msg.id, fileName: msg.fileName, pct: 10, stage: 'Parsing CS2 demo in background worker...' });

    const bytes = new Uint8Array(msg.buffer);
    const json: string = await bridge.ParseDemoAsync(
      bytes,
      msg.fileName,
      msg.lastModified,
      msg.preferredSteamId,
      msg.decodeVoiceAudio
    );

    self.postMessage({ type: 'result', id: msg.id, json });
  } catch (e: any) {
    self.postMessage({
      type: 'error',
      id: msg.id,
      message: e?.message || String(e) || 'WASM worker parse failed'
    });
  }
});
