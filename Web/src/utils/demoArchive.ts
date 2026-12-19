import { decompress as zstdDecompress } from 'fzstd';

export const DEMO_FILE_ACCEPT = '.dem,.zst,.gz,application/zstd,application/x-zstd,application/gzip,application/octet-stream';

export function isSupportedDemoFileName(name: string): boolean {
  const lower = name.toLowerCase();
  return (
    lower.endsWith('.dem') ||
    lower.endsWith('.dem.zst') ||
    lower.endsWith('.zst') ||
    lower.endsWith('.dem.gz') ||
    lower.endsWith('.gz')
  );
}

export function normalizeDemoFileName(name: string): string {
  const lower = name.toLowerCase();
  if (lower.endsWith('.dem.zst')) return name.slice(0, -4);
  if (lower.endsWith('.dem.gz')) return name.slice(0, -3);
  if (lower.endsWith('.zst')) return `${name.slice(0, -4)}.dem`;
  if (lower.endsWith('.gz')) return `${name.slice(0, -3)}.dem`;
  return name;
}

function isZstdMagic(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x28 &&
    bytes[1] === 0xb5 &&
    bytes[2] === 0x2f &&
    bytes[3] === 0xfd
  );
}

function isGzipMagic(bytes: Uint8Array): boolean {
  return bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
}

async function decompressGzip(raw: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('This browser does not support native gzip decompression.');
  }
  const stream = new Blob([raw.buffer as ArrayBuffer]).stream().pipeThrough(new DecompressionStream('gzip'));
  const buf = await new Response(stream).arrayBuffer();
  return new Uint8Array(buf);
}

export async function extractDemoBytes(
  file: File,
  onStage?: (stage: string) => void
): Promise<{ bytes: Uint8Array; demoFileName: string }> {
  const demoFileName = normalizeDemoFileName(file.name);
  const lower = file.name.toLowerCase();

  onStage?.(lower.endsWith('.zst') || lower.endsWith('.gz') ? 'Reading compressed archive...' : 'Reading .dem file...');
  const raw = new Uint8Array(await file.arrayBuffer());

  if (isZstdMagic(raw) || lower.endsWith('.zst')) {
    onStage?.('Extracting .dem.zst archive...');
    try {
      const extracted = zstdDecompress(raw);
      return { bytes: extracted, demoFileName };
    } catch (e: any) {
      throw new Error(`Failed to extract .zst archive: ${e?.message || e}`);
    }
  }

  if (isGzipMagic(raw) || lower.endsWith('.gz')) {
    onStage?.('Extracting .dem.gz archive...');
    try {
      const extracted = await decompressGzip(raw);
      return { bytes: extracted, demoFileName };
    } catch (e: any) {
      throw new Error(`Failed to extract .gz archive: ${e?.message || e}`);
    }
  }

  return { bytes: raw, demoFileName };
}
