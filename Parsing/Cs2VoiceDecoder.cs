using System;
using System.Collections.Generic;
using System.IO;
using Concentus;

namespace cs2Analyzer.Parsing;

/// <summary>
/// Decodes CS2 Source 2 SvcVoiceData packets (Steam Opus PLC or raw Opus frames)
/// into standard 16-bit mono PCM .wav files using Concentus.
/// </summary>
public static class Cs2VoiceDecoder
{
    public const int DefaultSampleRate = 48000;

    public static byte[]? DecodeToWavBytes(
        IReadOnlyList<byte[]> packets,
        int sampleRate = DefaultSampleRate)
    {
        if (packets is null || packets.Count == 0)
            return null;

        try
        {
            var decoder = OpusCodecFactory.CreateDecoder(sampleRate, 1);
            var pcmOut = new List<short>(sampleRate * 2);
            var frameBuf = new short[5760]; // Max 120ms @ 48kHz

            foreach (var pkt in packets)
            {
                if (pkt is null || pkt.Length < 4) continue;
                DecodePacketFrames(decoder, pkt, frameBuf, pcmOut);
            }

            if (pcmOut.Count < 400)
                return null;

            return WriteWavBytes(pcmOut, sampleRate);
        }
        catch
        {
            return null;
        }
    }

    public static string? DecodeAndWriteWav(
        IReadOnlyList<byte[]> packets,
        string outputPath,
        int sampleRate = DefaultSampleRate)
    {
        if (packets is null || packets.Count == 0)
            return null;

        try
        {
            var decoder = OpusCodecFactory.CreateDecoder(sampleRate, 1);
            var pcmOut = new List<short>(sampleRate * 2);
            var frameBuf = new short[5760]; // Max 120ms @ 48kHz

            foreach (var pkt in packets)
            {
                if (pkt is null || pkt.Length < 4) continue;
                DecodePacketFrames(decoder, pkt, frameBuf, pcmOut);
            }

            if (pcmOut.Count < 400)
                return null;

            WriteWavFile(outputPath, pcmOut, sampleRate);
            return outputPath;
        }
        catch
        {
            return null;
        }
    }

    private static void DecodePacketFrames(
        IOpusDecoder decoder,
        byte[] pkt,
        short[] frameBuf,
        List<short> pcmOut)
    {
        // Try Steam Voice Opus PLC framing first:
        // Header: 8-byte SteamID64, followed by chunks: [byte type][payload...]
        // Type 0x0B = sample rate (uint16), Type 0x06 = Opus PLC data ([uint16 len][opus bytes]..., ending with len==0 or 0xFFFF)
        bool decodedAny = false;
        if (pkt.Length > 12)
        {
            int pos = 8;
            while (pos < pkt.Length - 2)
            {
                byte chunkType = pkt[pos++];
                if (chunkType == 0x0B && pos + 2 <= pkt.Length)
                {
                    pos += 2; // Sample rate uint16
                }
                else if (chunkType == 0x06)
                {
                    // Opus PLC sub-frames
                    while (pos + 2 <= pkt.Length)
                    {
                        ushort len = BitConverter.ToUInt16(pkt, pos);
                        pos += 2;
                        if (len == 0 || len == 0xFFFF || pos + len > pkt.Length)
                            break;

                        // Skip 2-byte sequence number if present inside Steam Opus PLC frame
                        int opusOffset = pos;
                        int opusLen = len;
                        if (TryDecodeSingleFrame(decoder, pkt.AsSpan(opusOffset, opusLen), frameBuf, pcmOut))
                            decodedAny = true;
                        else if (opusLen > 2 && TryDecodeSingleFrame(decoder, pkt.AsSpan(opusOffset + 2, opusLen - 2), frameBuf, pcmOut))
                            decodedAny = true;

                        pos += len;
                    }
                    break;
                }
                else
                {
                    break;
                }
            }
        }

        // Fallback: raw Opus packet (newer CS2 protobuf VoicedataFormatOpus packets)
        if (!decodedAny)
        {
            TryDecodeSingleFrame(decoder, pkt.AsSpan(), frameBuf, pcmOut);
        }
    }

    private static bool TryDecodeSingleFrame(
        IOpusDecoder decoder,
        ReadOnlySpan<byte> frame,
        short[] frameBuf,
        List<short> pcmOut)
    {
        if (frame.Length == 0) return false;
        try
        {
            int samples = decoder.Decode(frame, frameBuf.AsSpan(), frameBuf.Length, false);
            if (samples > 0)
            {
                for (int i = 0; i < samples; i++)
                    pcmOut.Add(frameBuf[i]);
                return true;
            }
        }
        catch
        {
            // Ignore malformed/non-Opus frames safely
        }
        return false;
    }

    public static void WriteWavFile(string path, IReadOnlyList<short> samples, int sampleRate = DefaultSampleRate)
    {
        var dir = Path.GetDirectoryName(path);
        if (!string.IsNullOrEmpty(dir))
            Directory.CreateDirectory(dir);

        int dataBytes = samples.Count * 2;
        using var fs = new FileStream(path, FileMode.Create, FileAccess.Write);
        using var bw = new BinaryWriter(fs);

        bw.Write("RIFF"u8);
        bw.Write(36 + dataBytes);
        bw.Write("WAVE"u8);
        bw.Write("fmt "u8);
        bw.Write(16);                // PCM chunk size
        bw.Write((short)1);          // AudioFormat = PCM
        bw.Write((short)1);          // Mono
        bw.Write(sampleRate);
        bw.Write(sampleRate * 2);    // ByteRate
        bw.Write((short)2);          // BlockAlign
        bw.Write((short)16);         // BitsPerSample
        bw.Write("data"u8);
        bw.Write(dataBytes);

        for (int i = 0; i < samples.Count; i++)
            bw.Write(samples[i]);
    }

    public static byte[] WriteWavBytes(IReadOnlyList<short> samples, int sampleRate = DefaultSampleRate)
    {
        int dataBytes = samples.Count * 2;
        using var ms = new MemoryStream(44 + dataBytes);
        using var bw = new BinaryWriter(ms);

        bw.Write("RIFF"u8);
        bw.Write(36 + dataBytes);
        bw.Write("WAVE"u8);
        bw.Write("fmt "u8);
        bw.Write(16);
        bw.Write((short)1);
        bw.Write((short)1);
        bw.Write(sampleRate);
        bw.Write(sampleRate * 2);
        bw.Write((short)2);
        bw.Write((short)16);
        bw.Write("data"u8);
        bw.Write(dataBytes);

        for (int i = 0; i < samples.Count; i++)
            bw.Write(samples[i]);

        return ms.ToArray();
    }

    /// <summary>
    /// Mixes multiple 16-bit mono 48kHz PCM WAV clips into a single timeline-aligned WAV byte array.
    /// </summary>
    public static byte[]? MixVoiceClipsToWav(
        IReadOnlyList<(string WavPath, double OffsetSeconds)> clips,
        int sampleRate = DefaultSampleRate)
    {
        if (clips is null || clips.Count == 0) return null;

        var loaded = new List<(short[] Samples, int StartSample)>();
        int totalSamples = 0;

        foreach (var (path, offsetSec) in clips)
        {
            if (string.IsNullOrEmpty(path) || !File.Exists(path)) continue;
            byte[] bytes = File.ReadAllBytes(path);
            if (bytes.Length <= 44) continue;

            int pcmCount = (bytes.Length - 44) / 2;
            var pcm = new short[pcmCount];
            Buffer.BlockCopy(bytes, 44, pcm, 0, pcmCount * 2);

            int startSample = Math.Max(0, (int)Math.Round(offsetSec * sampleRate));
            loaded.Add((pcm, startSample));
            totalSamples = Math.Max(totalSamples, startSample + pcmCount);
        }

        if (loaded.Count == 0 || totalSamples == 0) return null;

        // Cap at 3 minutes to prevent accidental huge allocations
        totalSamples = Math.Min(totalSamples, sampleRate * 180);
        var mix = new int[totalSamples];

        foreach (var (pcm, start) in loaded)
        {
            int len = Math.Min(pcm.Length, totalSamples - start);
            for (int i = 0; i < len; i++)
                mix[start + i] += pcm[i];
        }

        var output = new short[totalSamples];
        for (int i = 0; i < totalSamples; i++)
            output[i] = (short)Math.Clamp(mix[i], short.MinValue, short.MaxValue);

        return WriteWavBytes(output, sampleRate);
    }
}
