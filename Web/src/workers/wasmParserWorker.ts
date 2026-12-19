/// <reference lib="webworker" />

import { extractDemoBytes } from '../utils/demoArchive';

// Tell .NET 10's dotnet.js that this is a standalone Web Worker ("sidecar"),
// NOT an Emscripten pthread worker waiting on __mono_message__ preload from main thread.
(globalThis as any).dotnetSidecar = true;

interface ParseRequest {
  type: 'parse';
  id: number;
  dotnetUrl: string;
  file: File;
  displayFileName: string;
  lastModified: number;
  preferredSteamId: string;
  decodeVoiceAudio: boolean;
}

let bridgePromise: Promise<any> | null = null;
let activeJobId = 0;
let activeDisplayFileName = '';
let activeDemoBytes: Uint8Array | null = null;

async function ensureBridge(dotnetUrl: string) {
  if (bridgePromise) return bridgePromise;

  bridgePromise = (async () => {
    const mod = await import(/* @vite-ignore */ dotnetUrl);
    const { dotnet } = mod;
    const { setModuleImports, getAssemblyExports, getConfig } = await dotnet
      .withDiagnosticTracing(false)
      .create();

    setModuleImports('workerBridge', {
      reportProgress: (_fileName: string, pct: number) => {
        self.postMessage({ type: 'progress', id: activeJobId, fileName: activeDisplayFileName, pct });
      },
      // Already running off the main thread in a Web Worker — no UI yield needed
      yieldToBrowser: () => Promise.resolve(),
      // Streams 1MB slices from JS heap to C# JsChunkedStream so 300MB+ demos never
      // need a contiguous allocation inside 32-bit WASM linear memory
      readDemoChunk: (offset: number, length: number) => {
        if (!activeDemoBytes || offset >= activeDemoBytes.length) return new Uint8Array(0);
        const end = Math.min(activeDemoBytes.length, offset + length);
        return activeDemoBytes.subarray(offset, end);
      }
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
  activeDisplayFileName = msg.displayFileName;
  try {
    self.postMessage({
      type: 'stage',
      id: msg.id,
      fileName: msg.displayFileName,
      pct: 5,
      stage: 'Loading .NET WASM worker...'
    });
    const bridge = await ensureBridge(msg.dotnetUrl);

    const { bytes, demoFileName } = await extractDemoBytes(msg.file, (stage) => {
      self.postMessage({
        type: 'stage',
        id: msg.id,
        fileName: msg.displayFileName,
        pct: 8,
        stage
      });
    });

    self.postMessage({
      type: 'stage',
      id: msg.id,
      fileName: msg.displayFileName,
      pct: 10,
      stage: 'Parsing CS2 demo in background worker...'
    });

    let json: string;
    activeDemoBytes = bytes;
    try {
      if (typeof bridge.ParseDemoChunkedAsync === 'function') {
        json = await bridge.ParseDemoChunkedAsync(
          bytes.length,
          demoFileName,
          msg.lastModified,
          msg.preferredSteamId,
          msg.decodeVoiceAudio
        );
      } else {
        json = await bridge.ParseDemoAsync(
          bytes,
          demoFileName,
          msg.lastModified,
          msg.preferredSteamId,
          msg.decodeVoiceAudio
        );
      }
    } finally {
      activeDemoBytes = null;
    }

    self.postMessage({ type: 'result', id: msg.id, json });
  } catch (e: any) {
    activeDemoBytes = null;
    self.postMessage({
      type: 'error',
      id: msg.id,
      message: e?.message || String(e) || 'WASM worker parse failed'
    });
  }
});
