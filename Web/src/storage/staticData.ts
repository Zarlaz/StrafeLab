import type { MapMetadata, StatDefinition } from '../api/client';

export const CS2_MAPS: MapMetadata[] = [
  {
    mapName: 'de_ancient',
    displayName: 'Ancient',
    posX: -2953,
    posY: 2164,
    scale: 5.0,
    callouts: [
      { name: 'A Site', worldX: -1450, worldY: 750 },
      { name: 'B Site', worldX: 1050, worldY: 500 },
      { name: 'Mid', worldX: -250, worldY: -50 },
      { name: 'Donut', worldX: -800, worldY: 250 },
      { name: 'Cave', worldX: 650, worldY: -250 },
      { name: 'CT Spawn', worldX: -300, worldY: 1650 },
      { name: 'T Spawn', worldX: -400, worldY: -2250 }
    ]
  },
  {
    mapName: 'de_anubis',
    displayName: 'Anubis',
    posX: -2796,
    posY: 3328,
    scale: 5.22,
    callouts: [
      { name: 'A Site', worldX: 1300, worldY: 1450 },
      { name: 'B Site', worldX: -950, worldY: 1250 },
      { name: 'Mid', worldX: 100, worldY: 600 },
      { name: 'Water', worldX: -450, worldY: -50 },
      { name: 'CT Spawn', worldX: 250, worldY: 2400 },
      { name: 'T Spawn', worldX: -200, worldY: -1450 }
    ]
  },
  {
    mapName: 'de_dust2',
    displayName: 'Dust II',
    posX: -2476,
    posY: 3239,
    scale: 4.4,
    callouts: [
      { name: 'A Site', worldX: 1100, worldY: 2500 },
      { name: 'B Site', worldX: -1550, worldY: 2500 },
      { name: 'Long A', worldX: 1250, worldY: 750 },
      { name: 'Mid', worldX: -400, worldY: 1100 },
      { name: 'Short', worldX: 350, worldY: 1650 },
      { name: 'Tunnels', worldX: -1650, worldY: 950 },
      { name: 'CT Spawn', worldX: 250, worldY: 2150 },
      { name: 'T Spawn', worldX: -500, worldY: -750 }
    ]
  },
  {
    mapName: 'de_inferno',
    displayName: 'Inferno',
    posX: -2087,
    posY: 3870,
    scale: 4.9,
    callouts: [
      { name: 'A Site', worldX: 2050, worldY: 450 },
      { name: 'B Site', worldX: 500, worldY: 2900 },
      { name: 'Banana', worldX: 450, worldY: 1750 },
      { name: 'Mid', worldX: 600, worldY: 400 },
      { name: 'Apps', worldX: 1400, worldY: -400 },
      { name: 'CT Spawn', worldX: 2400, worldY: 2100 },
      { name: 'T Spawn', worldX: -1550, worldY: 450 }
    ]
  },
  {
    mapName: 'de_mirage',
    displayName: 'Mirage',
    posX: -3230,
    posY: 1713,
    scale: 5.0,
    callouts: [
      { name: 'A Site', worldX: -500, worldY: -1700 },
      { name: 'B Site', worldX: -2050, worldY: 350 },
      { name: 'Mid', worldX: -450, worldY: -350 },
      { name: 'Palace', worldX: 450, worldY: -2100 },
      { name: 'Ramp', worldX: 500, worldY: -1300 },
      { name: 'Window', worldX: -1050, worldY: -400 },
      { name: 'Apps', worldX: -1300, worldY: 650 },
      { name: 'CT Spawn', worldX: -1650, worldY: -1900 },
      { name: 'T Spawn', worldX: 1250, worldY: -150 }
    ]
  },
  {
    mapName: 'de_nuke',
    displayName: 'Nuke',
    posX: -3453,
    posY: 2887,
    scale: 7.0,
    lowerZThreshold: -495,
    callouts: [
      { name: 'A Site', worldX: 650, worldY: -950 },
      { name: 'B Site', worldX: 650, worldY: -950 },
      { name: 'Outside', worldX: 400, worldY: -1850 },
      { name: 'Ramp', worldX: 1250, worldY: -350 },
      { name: 'Lobby', worldX: -250, worldY: -850 },
      { name: 'CT Spawn', worldX: 2450, worldY: -450 },
      { name: 'T Spawn', worldX: -1850, worldY: -1050 }
    ]
  },
  {
    mapName: 'de_overpass',
    displayName: 'Overpass',
    posX: -4831,
    posY: 1781,
    scale: 5.2,
    callouts: [
      { name: 'A Site', worldX: -2250, worldY: 650 },
      { name: 'B Site', worldX: -1150, worldY: 150 },
      { name: 'Monster', worldX: -700, worldY: -800 },
      { name: 'Long A', worldX: -3750, worldY: -500 },
      { name: 'Connector', worldX: -1950, worldY: -1050 }
    ]
  },
  {
    mapName: 'de_train',
    displayName: 'Train',
    posX: -2308,
    posY: 2078,
    scale: 4.082,
    callouts: [
      { name: 'A Site', worldX: 500, worldY: 100 },
      { name: 'B Site', worldX: 350, worldY: -1350 },
      { name: 'Ivy', worldX: 900, worldY: 1150 },
      { name: 'Popdog', worldX: -350, worldY: -650 },
      { name: 'CT Spawn', worldX: 1500, worldY: -450 },
      { name: 'T Spawn', worldX: -1650, worldY: 1150 }
    ]
  },
  {
    mapName: 'de_vertigo',
    displayName: 'Vertigo',
    posX: -3168,
    posY: 1762,
    scale: 4.0,
    lowerZThreshold: 11700,
    callouts: [
      { name: 'A Site', worldX: -650, worldY: -1050 },
      { name: 'B Site', worldX: -2050, worldY: 400 },
      { name: 'Mid', worldX: -1350, worldY: -250 },
      { name: 'A Ramp', worldX: -600, worldY: -1450 }
    ]
  }
];

export function getMapMeta(mapName?: string): MapMetadata {
  const key = (mapName || 'de_mirage').trim().toLowerCase();
  const found = CS2_MAPS.find((m) => m.mapName.toLowerCase() === key);
  if (found) return found;
  return {
    mapName: mapName || 'unknown',
    displayName: (mapName || 'Unknown').replace(/^de_/i, ''),
    posX: -3000,
    posY: 2500,
    scale: 5.5,
    callouts: []
  };
}

export const STAT_GLOSSARY: StatDefinition[] = [
  {
    key: 'score',
    title: 'StrafeLab Rating (0–100)',
    category: 'Overall',
    whatItRepresents: 'Composite CS2 rating combining Combat (30), Opening Duels (20), Counter-Strafe (20), Aim (15), and Composure (15).',
    howItIsMeasured: 'Weighted sum of ADR/KAST/K-D/HS%, entry duel winrate, first-shot velocity accuracy, flick precision, and tilt resistance.'
  },
  {
    key: 'adr_kast',
    title: 'ADR & KAST %',
    category: 'Impact',
    whatItRepresents: 'ADR is Average Damage per Round (health-clamped 0–100 per hit). KAST % is the share of rounds where you contributed or survived.',
    howItIsMeasured: 'KAST counts every round with a Kill, Assist, Survival, or Traded death (teammate avenges you within 3.5s).'
  },
  {
    key: 'counter_strafe',
    title: 'Counter-Strafe Accuracy %',
    category: 'Mechanics',
    whatItRepresents: 'Percentage of duel-opening first shots fired while fully stopped (<= 34% of weapon max movement speed).',
    howItIsMeasured: 'Horizontal velocity magnitude divided by the active weapon max speed on the exact first-shot tick of each engagement.'
  },
  {
    key: 'overflick',
    title: 'Overflick / Underflick Rate',
    category: 'Aim',
    whatItRepresents: 'Measures whether your crosshair passes beyond the enemy (Overflick) or stops short (Underflick) on initial flicks.',
    howItIsMeasured: 'Compares crosshair angle 100ms before the shot against the angle at shot tick relative to the target hitbox.'
  },
  {
    key: 'opening_duel',
    title: 'Opening Duel Winrate',
    category: 'Impact',
    whatItRepresents: 'How often you win the first kill engagement of a round.',
    howItIsMeasured: 'Percentage of first-kill duels in each round where the player is the killer rather than the victim.'
  },
  {
    key: 'tilt_delta',
    title: 'Tilt Detector (3+ Loss Streak)',
    category: 'Mental',
    whatItRepresents: 'Drop in counter-strafe accuracy and aim composure after losing 3 or more consecutive rounds.',
    howItIsMeasured: 'Compares mechanics in rounds with lossStreak >= 3 against normal rounds.'
  },
  {
    key: 'trade_eff',
    title: 'Trade Efficiency',
    category: 'Teamplay',
    whatItRepresents: 'How reliably your deaths are traded or you trade teammates within 5 seconds.',
    howItIsMeasured: 'Trade kills divided by (trade kills + untraded deaths) across tracked rounds.'
  },
  {
    key: 'buy_sync',
    title: 'Buy-Sync Discipline',
    category: 'Economy',
    whatItRepresents: 'Measures how well you coordinate buys with your team—avoiding eco-breaking or under-buying on full-buy rounds.',
    howItIsMeasured: 'Flags eco-breakers who spend >$1,500 and drop below $2,000 cash on a team Eco (ignoring carried-over guns), and under-buyers who hold >=$4,000 cash on a Full-Buy but finish with <$2,500 equipment.'
  },
  {
    key: 'dmg_per_1k',
    title: 'Damage per $1k Spent',
    category: 'Economy',
    whatItRepresents: 'Combat return on investment—enemy damage generated per $1,000 spent on loadouts.',
    howItIsMeasured: 'Total enemy damage dealt divided by total cash spent across tracked rounds, multiplied by 1,000.'
  },
  {
    key: 'pistol_conversion',
    title: '2nd-Round Conversion %',
    category: 'Economy',
    whatItRepresents: 'How reliably your team converts a pistol round victory into a Round 2 / Round 14 win.',
    howItIsMeasured: 'Percentage of rounds immediately following a pistol win (R2 and R14) won by your team.'
  },
  {
    key: 'anti_eco',
    title: 'Anti-Eco Win Rate',
    category: 'Economy',
    whatItRepresents: 'How consistently your team wins Force or Full-Buy rounds against an enemy Eco.',
    howItIsMeasured: 'Win rate in rounds where your team buy tier is Force or Full-Buy and the enemy team is on Eco.'
  },
  {
    key: 'save_impact',
    title: 'Save Impact',
    category: 'Economy',
    whatItRepresents: 'How much equipment value your team preserves on lost rounds and how often saving leads to winning the next round.',
    howItIsMeasured: 'Tracks losing-team survivors and surviving equipment value at RoundEnd, comparing next-round win rate after a save vs. a full wipe.'
  }
];
