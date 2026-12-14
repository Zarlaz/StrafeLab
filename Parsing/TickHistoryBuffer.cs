using System;
using System.Collections.Generic;
using cs2Analyzer.Models;

namespace cs2Analyzer.Parsing;

public readonly record struct PlayerTickSample(
    int Tick,
    float PosX,
    float PosY,
    float PosZ,
    float VelX,
    float VelY,
    float VelZ,
    float Pitch,
    float Yaw,
    bool IsCrouched,
    bool IsAirborne);

/// <summary>
/// Rolling per-player circular buffer (~32 ticks = 500ms at 64-tick) used to compare
/// crosshair angles 100ms before firing vs. the fire tick and 100ms after firing.
/// </summary>
public sealed class TickHistoryBuffer
{
    private const int Capacity = 32;
    private readonly Dictionary<ulong, PlayerTickSample[]> _buffers = new();
    private readonly Dictionary<ulong, int> _heads = new();
    private readonly Dictionary<ulong, int> _counts = new();

    public void Clear()
    {
        _buffers.Clear();
        _heads.Clear();
        _counts.Clear();
    }

    public void Record(ulong steamId, in PlayerTickSample sample)
    {
        if (!_buffers.TryGetValue(steamId, out var buf))
        {
            buf = new PlayerTickSample[Capacity];
            _buffers[steamId] = buf;
            _heads[steamId] = 0;
            _counts[steamId] = 0;
        }

        int head = _heads[steamId];
        buf[head] = sample;
        _heads[steamId] = (head + 1) % Capacity;
        if (_counts[steamId] < Capacity)
            _counts[steamId]++;
    }

    /// <summary>
    /// Finds the sample closest to targetTick (within maxTickDelta).
    /// </summary>
    public bool TryGetClosestSample(ulong steamId, int targetTick, int maxTickDelta, out PlayerTickSample best)
    {
        best = default;
        if (!_buffers.TryGetValue(steamId, out var buf))
            return false;

        int count = _counts[steamId];
        if (count == 0)
            return false;

        int bestDelta = int.MaxValue;
        bool found = false;

        for (int i = 0; i < count; i++)
        {
            var s = buf[i];
            int delta = Math.Abs(s.Tick - targetTick);
            if (delta < bestDelta && delta <= maxTickDelta)
            {
                bestDelta = delta;
                best = s;
                found = true;
            }
        }

        return found;
    }

    public static double NormalizeAngleDeg(double deg)
    {
        while (deg > 180.0) deg -= 360.0;
        while (deg < -180.0) deg += 360.0;
        return deg;
    }

    /// <summary>
    /// Computes the ideal (Pitch, Yaw) angles in CS2 Source coordinates from shooter eye position to target head/chest.
    /// </summary>
    public static (double Pitch, double Yaw) ComputeIdealAngles(
        float shooterX, float shooterY, float shooterZ,
        float targetX, float targetY, float targetZ)
    {
        double dx = targetX - shooterX;
        double dy = targetY - shooterY;
        double dz = targetZ - shooterZ;
        double horiz = Math.Sqrt(dx * dx + dy * dy);

        double yaw = Math.Atan2(dy, dx) * (180.0 / Math.PI);
        double pitch = -Math.Atan2(dz, Math.Max(horiz, 0.001)) * (180.0 / Math.PI);
        return (pitch, yaw);
    }

    /// <summary>
    /// Computes signed overshoot in degrees by projecting the player's 100ms flick vector
    /// onto the ideal vector toward the enemy target.
    /// Positive = Overflick (crossed past target), Negative = Underflick (stopped short).
    /// </summary>
    public static (double OvershootDeg, FlickClassification Classification, double YawDelta, double PitchDelta)
        EvaluateFlick(
            double prePitch, double preYaw,
            double firePitch, double fireYaw,
            double targetPitch, double targetYaw)
    {
        double yawDelta = NormalizeAngleDeg(fireYaw - preYaw);
        double pitchDelta = NormalizeAngleDeg(firePitch - prePitch);

        double idealYaw = NormalizeAngleDeg(targetYaw - preYaw);
        double idealPitch = NormalizeAngleDeg(targetPitch - prePitch);

        double idealMag = Math.Sqrt(idealYaw * idealYaw + idealPitch * idealPitch);
        double errYaw = NormalizeAngleDeg(fireYaw - targetYaw);
        double errPitch = NormalizeAngleDeg(firePitch - targetPitch);
        double errMag = Math.Sqrt(errYaw * errYaw + errPitch * errPitch);

        double overshootDeg;
        if (idealMag < 0.75)
        {
            // Target was already near crosshair; sign based on movement past target
            overshootDeg = errMag <= 0.5 ? 0.0 : errMag;
        }
        else
        {
            // Project actual flick onto ideal direction:
            // projection > idealMag => crossed past target (Overflick)
            // projection < idealMag => stopped short (Underflick)
            double dot = (yawDelta * idealYaw + pitchDelta * idealPitch) / idealMag;
            overshootDeg = dot - idealMag;
        }

        var cls = overshootDeg > 0.5
            ? FlickClassification.Overflick
            : overshootDeg < -0.5
                ? FlickClassification.Underflick
                : FlickClassification.OnTarget;

        return (Math.Round(overshootDeg, 2), cls, Math.Round(yawDelta, 2), Math.Round(pitchDelta, 2));
    }
}
