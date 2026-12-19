import type { MatchSummaryResponse, PlayerDetailedStats } from '../api/client';

export function downloadMatchCardPng(summary: MatchSummaryResponse) {
  const W = 1200;
  const H = 675;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // Background gradient
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#020617');
  bg.addColorStop(0.5, '#0f172a');
  bg.addColorStop(1, '#020617');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Subtle top accent bar
  const bar = ctx.createLinearGradient(0, 0, W, 0);
  bar.addColorStop(0, '#38bdf8');
  bar.addColorStop(0.5, '#6366f1');
  bar.addColorStop(1, '#f59e0b');
  ctx.fillStyle = bar;
  ctx.fillRect(0, 0, W, 6);

  // Header: Brand + Map + Score
  ctx.fillStyle = '#38bdf8';
  ctx.font = 'bold 16px sans-serif';
  ctx.fillText('STRAFELAB • CS2 MATCH REPORT', 40, 48);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 38px sans-serif';
  ctx.fillText(summary.match.mapDisplayName.toUpperCase(), 40, 96);

  ctx.fillStyle = '#94a3b8';
  ctx.font = '15px sans-serif';
  ctx.fillText(`${summary.match.source} • ${summary.match.playedAtLocalText} • ${summary.rounds.length} Rounds`, 40, 122);

  // Score Box (center-right)
  const scoreBoxX = W - 340;
  ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(scoreBoxX, 30, 300, 94, 14);
  ctx.fill();
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.font = 'bold 13px sans-serif';
  ctx.fillStyle = '#38bdf8';
  ctx.fillText('CT', scoreBoxX + 75, 56);
  ctx.fillStyle = '#f59e0b';
  ctx.fillText('T', scoreBoxX + 225, 56);

  ctx.font = 'bold 44px monospace';
  ctx.fillStyle = '#e0f2fe';
  ctx.fillText(String(summary.match.scoreCt), scoreBoxX + 75, 105);
  ctx.fillStyle = '#64748b';
  ctx.fillText('-', scoreBoxX + 150, 102);
  ctx.fillStyle = '#fef3c7';
  ctx.fillText(String(summary.match.scoreT), scoreBoxX + 225, 105);
  ctx.textAlign = 'left';

  // MVP Banner
  const mvp = summary.scoreboard.find((p) => p.isMvp) ?? summary.scoreboard[0];
  if (mvp) {
    ctx.fillStyle = 'rgba(245, 158, 11, 0.14)';
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.45)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(40, 142, W - 80, 46, 10);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#fbbf24';
    ctx.font = 'bold 15px sans-serif';
    ctx.fillText(`★ MATCH MVP: ${mvp.playerName}`, 58, 170);

    ctx.fillStyle = '#e2e8f0';
    ctx.font = 'bold 14px monospace';
    ctx.textAlign = 'right';
    ctx.fillText(
      `Rating ${mvp.score.toFixed(1)} (${mvp.grade})  •  ${mvp.kills}/${mvp.assists}/${mvp.deaths}  •  ${mvp.adr.toFixed(1)} ADR  •  ${mvp.kastPct.toFixed(1)}% KAST  •  ${mvp.counterStrafePct.toFixed(1)}% CS`,
      W - 58,
      170
    );
    ctx.textAlign = 'left';
  }

  // Team tables
  const hasTeams =
    summary.scoreboard.some((p) => p.finalTeam === 3) &&
    summary.scoreboard.some((p) => p.finalTeam === 2);

  const ctRows = hasTeams
    ? summary.scoreboard.filter((p) => p.finalTeam === 3).slice(0, 5)
    : summary.scoreboard.slice(0, 5);
  const tRows = hasTeams
    ? summary.scoreboard.filter((p) => p.finalTeam === 2).slice(0, 5)
    : summary.scoreboard.slice(5, 10);

  const drawTable = (rows: PlayerDetailedStats[], x: number, y: number, w: number, title: string, accent: string) => {
    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.strokeStyle = 'rgba(51, 65, 85, 0.8)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(x, y, w, 410, 12);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = accent;
    ctx.font = 'bold 14px sans-serif';
    ctx.fillText(title, x + 18, y + 30);

    // Column headers
    const hy = y + 58;
    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 11.5px sans-serif';
    ctx.fillText('PLAYER', x + 18, hy);
    ctx.fillText('RATING', x + 225, hy);
    ctx.fillText('K/A/D', x + 315, hy);
    ctx.fillText('ADR', x + 400, hy);
    ctx.fillText('KAST', x + 465, hy);

    ctx.strokeStyle = 'rgba(51, 65, 85, 0.7)';
    ctx.beginPath();
    ctx.moveTo(x + 12, hy + 10);
    ctx.lineTo(x + w - 12, hy + 10);
    ctx.stroke();

    rows.forEach((p, idx) => {
      const ry = y + 102 + idx * 62;
      if (idx % 2 === 0) {
        ctx.fillStyle = 'rgba(30, 41, 59, 0.35)';
        ctx.fillRect(x + 10, ry - 26, w - 20, 52);
      }
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 14px sans-serif';
      const name = p.playerName.length > 16 ? `${p.playerName.slice(0, 15)}…` : p.playerName;
      ctx.fillText(name, x + 18, ry);
      ctx.fillStyle = '#94a3b8';
      ctx.font = '11px sans-serif';
      ctx.fillText(`${p.roleBadge} • CS ${p.counterStrafePct.toFixed(0)}%`, x + 18, ry + 17);

      ctx.fillStyle = '#38bdf8';
      ctx.font = 'bold 14px monospace';
      ctx.fillText(`${p.score.toFixed(1)} ${p.grade}`, x + 225, ry + 6);

      ctx.fillStyle = '#e2e8f0';
      ctx.fillText(`${p.kills}/${p.assists}/${p.deaths}`, x + 315, ry + 6);

      ctx.fillStyle = p.adr >= 85 ? '#34d399' : p.adr >= 70 ? '#e2e8f0' : '#fbbf24';
      ctx.fillText(p.adr.toFixed(1), x + 400, ry + 6);

      ctx.fillStyle = '#67e8f9';
      ctx.fillText(`${p.kastPct.toFixed(0)}%`, x + 465, ry + 6);
    });
  };

  const colW = (W - 100) / 2;
  drawTable(ctRows, 40, 206, colW, hasTeams ? 'COUNTER-TERRORISTS' : 'TOP PLAYERS', '#38bdf8');
  drawTable(tRows, 60 + colW, 206, colW, hasTeams ? 'TERRORISTS' : 'SQUAD & OPPONENTS', '#f59e0b');

  // Footer
  ctx.fillStyle = '#64748b';
  ctx.font = '12px sans-serif';
  ctx.fillText('Generated locally in browser by StrafeLab • zarlaz.github.io/StrafeLab', 40, H - 22);

  const a = document.createElement('a');
  a.href = canvas.toDataURL('image/png');
  a.download = `strafelab_${summary.match.mapName}_${summary.match.scoreCt}-${summary.match.scoreT}.png`;
  a.click();
}
