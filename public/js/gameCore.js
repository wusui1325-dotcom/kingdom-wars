// Kingdom Wars — Authoritative Shared Game Engine & AI Lords
// Used identically by Cloudflare Durable Object (Multiplayer) and Browser Local Runner (Solo)

import {
  BUILDINGS,
  CASTLE_SLOTS,
  TROOPS,
  TROOP_IDS,
  TECHS,
  TECH_IDS,
  MAX_BUILDING_LEVEL,
  MAX_CONCURRENT_BUILDS,
  DEFAULT_ROOM_SETTINGS,
  PLAYER_COLORS,
  getBuildingUpgradeCost,
  getBuildingUpgradeTime,
  getMaxBuildingLevel,
  calcPower,
} from './config.js';

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Deterministic terrain map from seed so clients need zero terrain network traffic
// 0 = plains, 1 = meadow, 2 = forest, 3 = hills, 4 = shallow river
export function generateTerrainGrid(seed, mapSize) {
  const rng = mulberry32((seed ^ 0x9e3779b9) >>> 0);
  const grid = new Uint8Array(mapSize * mapSize);
  const cx = Math.floor(mapSize / 2);
  const cy = Math.floor(mapSize / 2);

  // Soft value noise via control points
  const pts = [];
  for (let i = 0; i < 18; i++) {
    pts.push({
      x: rng() * mapSize,
      y: rng() * mapSize,
      r: 3 + rng() * 5,
      type: i < 9 ? 2 : 3, // forest or hills
    });
  }

  for (let y = 0; y < mapSize; y++) {
    for (let x = 0; x < mapSize; x++) {
      let tile = (x + y) % 2 === 0 ? 0 : 1;
      for (const p of pts) {
        const d = Math.hypot(x - p.x, y - p.y);
        if (d < p.r * 0.72) {
          tile = p.type;
          break;
        }
      }
      // Subtle diagonal winding stream far from center wonder
      const streamDist = Math.abs((x - y * 0.75) - (mapSize * 0.25) + Math.sin(y * 0.35) * 1.8);
      if (streamDist < 0.75 && Math.hypot(x - cx, y - cy) > 4) {
        tile = 4;
      }
      // Keep central wonder area clear plains
      if (Math.hypot(x - cx, y - cy) <= 2.3) {
        tile = 0;
      }
      grid[y * mapSize + x] = tile;
    }
  }
  return grid;
}

function emptyTroops() {
  return { infantry: 0, cavalry: 0, archer: 0, siege: 0 };
}

function sumTroops(t) {
  return (t.infantry || 0) + (t.cavalry || 0) + (t.archer || 0) + (t.siege || 0);
}

function cloneTroops(t) {
  return {
    infantry: Math.max(0, Math.floor(t.infantry || 0)),
    cavalry: Math.max(0, Math.floor(t.cavalry || 0)),
    archer: Math.max(0, Math.floor(t.archer || 0)),
    siege: Math.max(0, Math.floor(t.siege || 0)),
  };
}

export function createMatchState(playersInput, rawSettings = {}, seed = Date.now() & 0x7fffffff) {
  const settings = { ...DEFAULT_ROOM_SETTINGS, ...rawSettings };
  const mapSize = Math.max(32, Math.min(48, Number(settings.mapSize) || 32));
  settings.mapSize = mapSize;
  const rng = mulberry32(seed);
  const cx = Math.floor(mapSize / 2);
  const cy = Math.floor(mapSize / 2);
  const occupied = new Set();
  occupied.add(`${cx},${cy}`);

  // Spread players evenly with max-min distance sampling
  const placements = [];
  const totalP = playersInput.length;
  for (let i = 0; i < totalP; i++) {
    let best = null;
    let bestScore = -1;
    const tries = totalP > 40 ? 28 : 48;
    for (let t = 0; t < tries; t++) {
      const x = 1 + Math.floor(rng() * (mapSize - 2));
      const y = 1 + Math.floor(rng() * (mapSize - 2));
      const key = `${x},${y}`;
      if (occupied.has(key)) continue;
      // Avoid immediate wonder neighbors
      if (Math.hypot(x - cx, y - cy) < 2.2) continue;
      let minD = 999;
      for (const pl of placements) {
        const d = Math.hypot(x - pl.x, y - pl.y);
        if (d < minD) minD = d;
      }
      // Prefer balanced distance from center too
      const centerBonus = Math.min(4, Math.abs(Math.hypot(x - cx, y - cy) - mapSize * 0.32)) * -0.1;
      const score = (placements.length === 0 ? rng() * 10 : minD) + centerBonus;
      if (score > bestScore) {
        bestScore = score;
        best = { x, y };
      }
    }
    if (!best) {
      // Fallback scan for very high player counts (up to 100)
      outer: for (let y = 0; y < mapSize; y++) {
        for (let x = 0; x < mapSize; x++) {
          if (!occupied.has(`${x},${y}`)) {
            best = { x, y };
            break outer;
          }
        }
      }
    }
    occupied.add(`${best.x},${best.y}`);
    placements.push(best);
  }

  const players = {};
  const playerOrder = [];
  const personalities = ['builder', 'raider', 'balanced', 'diplomat'];

  playersInput.forEach((pIn, idx) => {
    const pos = placements[idx];
    const id = pIn.id;
    playerOrder.push(id);
    const slots = CASTLE_SLOTS.map((s) => ({
      slotId: s.slotId,
      type: s.type,
      label: s.label,
      level: s.startLevel,
    }));
    const startWallHp = BUILDINGS.wall.wallHp[1];
    players[id] = {
      id,
      name: pIn.name,
      isAi: Boolean(pIn.isAi),
      aiPersonality: personalities[idx % personalities.length],
      aiNextThink: 3 + rng() * 4,
      color: pIn.color || PLAYER_COLORS[idx % PLAYER_COLORS.length],
      x: pos.x,
      y: pos.y,
      alive: true,
      eliminatedAt: null,
      gold: 460,
      food: 420,
      famineSec: 0,
      starveAccum: 0,
      slots,
      buildQueue: [], // [{ slotId, type, targetLevel, endsAt, startedAt }]
      trainQueue: [], // [{ troopId, count, remaining, secPerUnit, progressSec }]
      researchQueue: null, // { techId, targetLevel, endsAt, startedAt }
      techs: {
        taxation: 0,
        granary: 0,
        metallurgy: 0,
        fortification: 0,
        logistics: 0,
        espionage: 0,
      },
      troops: { infantry: 16, cavalry: 8, archer: 12, siege: 0 },
      wounded: emptyTroops(),
      garrisons: [], // allied reinforcements stationed here: [{ ownerId, ownerName, troops }]
      wallHp: startWallHp,
      castleHp: 100,
      castleMaxHp: 100,
      shieldUntil: settings.shieldSec, // match elapsed seconds
      allies: [],
      allyRequestsIn: [],  // [fromPlayerId]
      allyRequestsOut: [], // [toPlayerId]
      allyCooldowns: {},   // { otherId: matchSecUntilCanAttack }
      scoutCooldownUntil: 0,
      reports: [],
      unreadReports: 0,
      stats: {
        kills: 0,
        losses: 0,
        plunderGold: 0,
        plunderFood: 0,
        castlesConquered: 0,
        battlesWon: 0,
        outpostsTaken: 0,
      },
    };
  });

  // Scatter neutral Goldmines & Farmsteads
  const outposts = [];
  const outpostCount = Math.max(18, Math.min(34, Math.floor((mapSize * mapSize) / 48)));
  for (let i = 0; i < outpostCount; i++) {
    for (let t = 0; t < 40; t++) {
      const x = 1 + Math.floor(rng() * (mapSize - 2));
      const y = 1 + Math.floor(rng() * (mapSize - 2));
      const key = `${x},${y}`;
      if (occupied.has(key)) continue;
      if (Math.hypot(x - cx, y - cy) < 2.2) continue;
      occupied.add(key);
      const kind = i % 2 === 0 ? 'goldmine' : 'farmstead';
      const tier = rng() < 0.35 ? 2 : 1;
      outposts.push({
        id: `op_${i}`,
        kind,
        name: kind === 'goldmine' ? (tier === 2 ? '富饒金礦商站' : '古金礦據點') : (tier === 2 ? '皇家豐饒農莊' : '肥沃農莊'),
        tier,
        x,
        y,
        yieldPerSec: kind === 'goldmine' ? (tier === 2 ? 22 : 14) : (tier === 2 ? 28 : 18),
        ownerId: null,
        garrison: {
          infantry: tier === 2 ? 18 : 10,
          cavalry: tier === 2 ? 8 : 4,
          archer: tier === 2 ? 14 : 8,
          siege: 0,
        },
      });
      break;
    }
  }

  const wonderUnlockSec = Math.round((settings.wonderUnlockSec || 360) / settings.speedMult);
  const wonderHoldSec = Math.round((settings.wonderHoldSec || 150) / settings.speedMult);

  return {
    seed,
    mapSize,
    settings,
    status: 'playing', // playing | finished
    elapsedSec: 0,
    nextId: 1,
    players,
    playerOrder,
    outposts,
    wonder: {
      enabled: Boolean(settings.wonderEnabled),
      x: cx,
      y: cy,
      name: '中央王座奇觀',
      unlockAt: wonderUnlockSec,
      unlocked: wonderUnlockSec <= 0,
      ownerId: null,
      holdSec: 0,
      holdTargetSec: wonderHoldSec,
      garrison: { infantry: 48, cavalry: 26, archer: 40, siege: 6 },
    },
    marches: [],
    worldChat: [
      {
        id: 'sys_0',
        ts: 0,
        fromId: 'system',
        fromName: '王國史官',
        text: `戰局已啟！開局和平護盾 ${settings.shieldSec} 秒${settings.wonderEnabled ? `，中央王座奇觀將於 ${Math.ceil(wonderUnlockSec / 60)} 分鐘後解封` : ''}。`,
      },
    ],
    privateChats: {}, // key: sorted "idA|idB" -> [{ id, ts, fromId, fromName, text }]
    allyChats: {},    // key: playerId -> recent ally messages
    eventsLog: [],    // recent transient sound/banner hints [{ id, ts, scope, targetId, kind, text }]
    winner: null,     // { reason, winnerIds, winnerNames, standings }
  };
}

export function computeRates(state, p) {
  const spd = state.settings.speedMult || 1;
  const keepLv = getMaxBuildingLevel(p, 'keep');
  const taxBonus = 1 + (p.techs.taxation || 0) * 0.18;
  const granaryProdBonus = 1 + (p.techs.granary || 0) * 0.18;
  const granaryUpkeepMult = Math.max(0.55, 1 - (p.techs.granary || 0) * 0.10);

  let goldProd = BUILDINGS.keep.goldPerSec[keepLv] || 4;
  let foodProd = 4; // small base keep granary
  let foodCap = 650 + keepLv * 250;
  let maxMarketLv = 0;

  for (const s of p.slots) {
    if (s.type === 'market' && s.level > 0) {
      goldProd += BUILDINGS.market.goldPerSec[s.level];
      if (s.level > maxMarketLv) maxMarketLv = s.level;
    } else if (s.type === 'farm' && s.level > 0) {
      foodProd += BUILDINGS.farm.foodPerSec[s.level];
      foodCap += BUILDINGS.farm.foodCap[s.level];
    }
  }

  // Add held outposts
  for (const op of state.outposts) {
    if (op.ownerId === p.id) {
      if (op.kind === 'goldmine') goldProd += op.yieldPerSec;
      else foodProd += op.yieldPerSec;
    }
  }
  if (state.wonder.enabled && state.wonder.ownerId === p.id) {
    goldProd += 25;
    foodProd += 25;
  }

  goldProd = goldProd * taxBonus * spd;
  foodProd = foodProd * granaryProdBonus * spd;

  // Compute total troops belonging to player (home + marching + garrisoned in outposts/wonder/allies)
  const ownedTroops = cloneTroops(p.troops);
  for (const m of state.marches) {
    if (m.ownerId === p.id && m.troops) {
      for (const tr of TROOP_IDS) ownedTroops[tr] += m.troops[tr] || 0;
    }
  }
  for (const op of state.outposts) {
    if (op.ownerId === p.id) {
      for (const tr of TROOP_IDS) ownedTroops[tr] += op.garrison[tr] || 0;
    }
  }
  if (state.wonder.ownerId === p.id) {
    for (const tr of TROOP_IDS) ownedTroops[tr] += state.wonder.garrison[tr] || 0;
  }
  for (const pid of state.playerOrder) {
    const other = state.players[pid];
    if (!other || !other.alive) continue;
    for (const g of other.garrisons) {
      if (g.ownerId === p.id) {
        for (const tr of TROOP_IDS) ownedTroops[tr] += g.troops[tr] || 0;
      }
    }
  }

  let upkeep = 0;
  for (const tr of TROOP_IDS) {
    upkeep += (ownedTroops[tr] || 0) * TROOPS[tr].upkeepFood;
  }
  upkeep = upkeep * granaryUpkeepMult * spd;

  const wallLv = getMaxBuildingLevel(p, 'wall');
  const fortMult = 1 + (p.techs.fortification || 0) * 0.14;
  const wallMaxHp = Math.round((BUILDINGS.wall.wallHp[wallLv] || 150) * fortMult);
  const hospLv = getMaxBuildingLevel(p, 'hospital');
  const watchLv = getMaxBuildingLevel(p, 'watchtower');
  const barracksLv = getMaxBuildingLevel(p, 'barracks');
  const academyLv = getMaxBuildingLevel(p, 'academy');

  let famineStage = 0;
  let moraleMult = 1.0;
  if (p.famineSec > 30) {
    famineStage = 2;
    moraleMult = 0.65;
  } else if (p.famineSec > 0) {
    famineStage = 1;
    moraleMult = 0.85;
  }

  // Emergency market exchange rate (gold per 200 food)
  const grainExchangeCost = maxMarketLv >= 3 ? 130 : maxMarketLv >= 2 ? 155 : 185;

  return {
    goldProd,
    foodProd,
    upkeep,
    netFood: foodProd - upkeep,
    foodCap,
    totalTroopsCount: sumTroops(ownedTroops),
    ownedTroops,
    marchSlots: BUILDINGS.keep.marchSlots[keepLv] || 1,
    wallMaxHp,
    wallLv,
    hospCap: BUILDINGS.hospital.capacity[hospLv] || 0,
    hospSaveRate: BUILDINGS.hospital.saveRate[hospLv] || 0,
    scoutPower: watchLv + (p.techs.espionage || 0),
    barracksLv,
    academyLv,
    keepLv,
    famineStage,
    moraleMult,
    grainExchangeCost,
  };
}

function pushEvent(state, scope, targetId, kind, text) {
  const id = `ev_${state.nextId++}`;
  state.eventsLog.push({ id, ts: Math.floor(state.elapsedSec), scope, targetId, kind, text });
  if (state.eventsLog.length > 60) state.eventsLog.shift();
}

function pushReport(player, report) {
  player.reports.unshift(report);
  if (player.reports.length > 25) player.reports.pop();
  player.unreadReports = Math.min(25, (player.unreadReports || 0) + 1);
}

function getPmKey(a, b) {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

export function isAllied(pA, pB) {
  return pA && pB && pA.allies.includes(pB.id);
}

export function canAttackPlayer(state, attacker, defender) {
  if (!attacker.alive || !defender.alive) return { ok: false, err: '目標已淪陷' };
  if (attacker.id === defender.id) return { ok: false, err: '不能攻擊自己' };
  if (isAllied(attacker, defender)) return { ok: false, err: '同盟成員無法互相攻擊，請先解除同盟' };
  if ((attacker.allyCooldowns[defender.id] || 0) > state.elapsedSec) {
    const left = Math.ceil(attacker.allyCooldowns[defender.id] - state.elapsedSec);
    return { ok: false, err: `解除同盟冷卻中（剩餘 ${left} 秒）` };
  }
  if (defender.shieldUntil > state.elapsedSec) {
    const left = Math.ceil(defender.shieldUntil - state.elapsedSec);
    return { ok: false, err: `對方處於和平護盾期（剩餘 ${left} 秒）` };
  }
  return { ok: true };
}

function getArmySpeed(player, troops, isScout = false) {
  const logMult = 1 + (player.techs.logistics || 0) * 0.16;
  if (isScout) return 4.2 * logMult;
  let slowest = 99;
  for (const tr of TROOP_IDS) {
    if ((troops[tr] || 0) > 0) {
      slowest = Math.min(slowest, TROOPS[tr].speed);
    }
  }
  if (slowest === 99) slowest = 1.4;
  return slowest * logMult;
}

function getArmyLoad(player, troops) {
  const logMult = 1 + (player.techs.logistics || 0) * 0.20;
  let load = 0;
  for (const tr of TROOP_IDS) {
    load += (troops[tr] || 0) * TROOPS[tr].load;
  }
  return Math.round(load * logMult);
}

function getActiveMarches(state, playerId) {
  return state.marches.filter((m) => m.ownerId === playerId && m.kind !== 'scout');
}

// ============================================================
// COMBAT RESOLUTION ENGINE
// ============================================================
function resolveBattle(state, attPlayer, attTroopsInput, defContext) {
  // defContext: { kind: 'castle'|'outpost'|'wonder', player, troops, wallHp, wallLv, castleDefBonus }
  const attRates = computeRates(state, attPlayer);
  const attTier = BUILDINGS.barracks.tierMult[attRates.barracksLv] || 1;
  const attAtkMult = (1 + (attPlayer.techs.metallurgy || 0) * 0.14) * attTier * attRates.moraleMult;
  const attDefMult = (1 + (attPlayer.techs.fortification || 0) * 0.14) * attTier * attRates.moraleMult;

  let defAtkMult = 1.0;
  let defDefMult = 1.0;
  let defMorale = 1.0;
  if (defContext.player) {
    const defRates = computeRates(state, defContext.player);
    const defTier = BUILDINGS.barracks.tierMult[defRates.barracksLv] || 1;
    defMorale = defRates.moraleMult;
    defAtkMult = (1 + (defContext.player.techs.metallurgy || 0) * 0.14) * defTier * defMorale;
    defDefMult = (1 + (defContext.player.techs.fortification || 0) * 0.14) * defTier * defMorale;
  }

  const att = cloneTroops(attTroopsInput);
  const def = cloneTroops(defContext.troops);
  const attInit = cloneTroops(att);
  const defInit = cloneTroops(def);

  let wallDamageDealt = 0;
  let wallBroken = false;
  let towerDamage = 0;

  // Step 1: Castle Wall & Arrow Tower Volley (castle battles only)
  if (defContext.kind === 'castle' && defContext.wallHp > 0 && defContext.wallLv > 0) {
    const fortMult = defContext.player ? 1 + (defContext.player.techs.fortification || 0) * 0.14 : 1;
    towerDamage = Math.round(BUILDINGS.wall.towerVolley[defContext.wallLv] * fortMult * 0.75);
    // Siege & infantry batter wall
    const wallAttackPower =
      att.siege * TROOPS.siege.atk * TROOPS.siege.wallDmgMult * attAtkMult +
      att.infantry * TROOPS.infantry.atk * 0.45 * attAtkMult +
      att.cavalry * TROOPS.cavalry.atk * 0.30 * attAtkMult +
      att.archer * TROOPS.archer.atk * 0.25 * attAtkMult;
    wallDamageDealt = Math.min(defContext.wallHp, Math.round(wallAttackPower * 0.75));
    if (wallDamageDealt >= defContext.wallHp) wallBroken = true;
    defDefMult *= 1 + (BUILDINGS.wall.defenseBonus[defContext.wallLv] || 0) * (wallBroken ? 0.35 : 1.0);
  }

  // Step 2: Calculate effective army scores with RPS counter bonuses
  function sideStats(mine, enemy, atkM, defM, isCastleDef) {
    const enemyTotal = Math.max(1, sumTroops(enemy));
    let totalAtk = 0;
    let totalHp = 0;
    for (const tr of TROOP_IDS) {
      const cnt = mine[tr] || 0;
      if (cnt <= 0) continue;
      const spec = TROOPS[tr];
      let counterBonus = 1.0;
      if (spec.counters && enemy[spec.counters] > 0) {
        const ratio = enemy[spec.counters] / enemyTotal;
        counterBonus += (spec.counterMult - 1.0) * Math.min(1, ratio * 1.4);
      }
      const castleArcherBonus = isCastleDef && tr === 'archer' ? spec.defendCastleBonus : 1.0;
      totalAtk += cnt * spec.atk * atkM * counterBonus * castleArcherBonus;
      totalHp += cnt * (spec.hp + spec.def * 0.85) * defM;
    }
    return { totalAtk, totalHp };
  }

  const aS = sideStats(att, def, attAtkMult, attDefMult, false);
  const dS = sideStats(def, att, defAtkMult, defDefMult, defContext.kind === 'castle');
  dS.totalAtk += towerDamage;

  const attPower = aS.totalAtk * Math.sqrt(Math.max(1, aS.totalHp));
  const defPower = dS.totalAtk * Math.sqrt(Math.max(1, dS.totalHp));
  const attWon = sumTroops(def) === 0 ? true : attPower > defPower;

  // Realistic Lanchester-inspired casualty ratios
  let attLossRatio = 0;
  let defLossRatio = 0;
  if (sumTroops(def) === 0) {
    attLossRatio = towerDamage > 0 ? Math.min(0.18, towerDamage / Math.max(1, aS.totalHp)) : 0;
    defLossRatio = 0;
  } else if (attWon) {
    const ratio = defPower / Math.max(1, attPower);
    attLossRatio = Math.min(0.84, Math.max(0.06, Math.pow(ratio, 1.35) * 0.78));
    defLossRatio = Math.min(1.0, Math.max(0.55, 0.72 + (1 - ratio) * 0.28));
  } else {
    const ratio = attPower / Math.max(1, defPower);
    defLossRatio = Math.min(0.82, Math.max(0.05, Math.pow(ratio, 1.35) * 0.75));
    attLossRatio = Math.min(1.0, Math.max(0.58, 0.74 + (1 - ratio) * 0.26));
  }

  const attLosses = emptyTroops();
  const defLosses = emptyTroops();
  const attSurvivors = emptyTroops();
  const defSurvivors = emptyTroops();

  for (const tr of TROOP_IDS) {
    // Siege takes slightly less frontline damage when shielded by infantry
    const attWeight = tr === 'siege' && att.infantry > 5 ? 0.65 : 1.0;
    const al = Math.min(att[tr], Math.round(att[tr] * Math.min(1, attLossRatio * attWeight)));
    attLosses[tr] = al;
    attSurvivors[tr] = att[tr] - al;

    const dl = Math.min(def[tr], Math.round(def[tr] * defLossRatio));
    defLosses[tr] = dl;
    defSurvivors[tr] = def[tr] - dl;
  }

  // Ensure winning attacker keeps at least 1 survivor if attInit > 0
  if (attWon && sumTroops(attSurvivors) === 0 && sumTroops(attInit) > 0) {
    for (const tr of TROOP_IDS) {
      if (attInit[tr] > 0) {
        attSurvivors[tr] = 1;
        attLosses[tr] = Math.max(0, attLosses[tr] - 1);
        break;
      }
    }
  }

  // Hospital conversion helper
  function sendToHospital(player, losses) {
    const saved = emptyTroops();
    if (!player) return saved;
    const rates = computeRates(state, player);
    if (rates.hospCap <= 0 || rates.hospSaveRate <= 0) return saved;
    let free = Math.max(0, rates.hospCap - sumTroops(player.wounded));
    for (const tr of TROOP_IDS) {
      if (free <= 0) break;
      const want = Math.floor((losses[tr] || 0) * rates.hospSaveRate);
      const take = Math.min(free, want);
      saved[tr] = take;
      player.wounded[tr] = (player.wounded[tr] || 0) + take;
      free -= take;
    }
    return saved;
  }

  const attWounded = sendToHospital(attPlayer, attLosses);
  const defWounded = sendToHospital(defContext.player, defLosses);

  // Stats update
  const attDeadCount = sumTroops(attLosses) - sumTroops(attWounded);
  const defDeadCount = sumTroops(defLosses) - sumTroops(defWounded);
  attPlayer.stats.kills += sumTroops(defLosses);
  attPlayer.stats.losses += attDeadCount;
  if (attWon) attPlayer.stats.battlesWon += 1;

  if (defContext.player) {
    defContext.player.stats.kills += sumTroops(attLosses);
    defContext.player.stats.losses += defDeadCount;
    if (!attWon) defContext.player.stats.battlesWon += 1;
  }

  return {
    attWon,
    attInit,
    defInit,
    attLosses,
    defLosses,
    attSurvivors,
    defSurvivors,
    attWounded,
    defWounded,
    wallDamageDealt,
    wallBroken,
    attMorale: attRates.moraleMult,
    defMorale,
  };
}

// ============================================================
// MAIN TICK LOOP (called every 1s or sub-second)
// ============================================================
export function tickMatch(state, dtSec) {
  if (state.status !== 'playing') return;
  const spd = state.settings.speedMult || 1;
  state.elapsedSec += dtSec;

  // 1. Wonder unlock & hold check
  if (state.wonder.enabled && !state.wonder.unlocked && state.elapsedSec >= state.wonder.unlockAt) {
    state.wonder.unlocked = true;
    state.worldChat.push({
      id: `sys_${state.nextId++}`,
      ts: Math.floor(state.elapsedSec),
      fromId: 'system',
      fromName: '王國史官',
      text: `中央王座奇觀（${state.wonder.x}, ${state.wonder.y}）封印已解！佔領並堅守 ${state.wonder.holdTargetSec} 秒即可稱王！`,
    });
    pushEvent(state, 'all', null, 'wonder_unlock', '中央王座奇觀已解除封印！');
  }
  if (state.wonder.enabled && state.wonder.unlocked && state.wonder.ownerId) {
    const holder = state.players[state.wonder.ownerId];
    if (holder && holder.alive) {
      state.wonder.holdSec += dtSec;
      if (state.wonder.holdSec >= state.wonder.holdTargetSec) {
        finishMatch(state, 'wonder', holder.id);
        return;
      }
    } else {
      state.wonder.ownerId = null;
      state.wonder.holdSec = 0;
    }
  }

  // 2. Per-player economy, famine, queues, AI
  for (const pid of state.playerOrder) {
    const p = state.players[pid];
    if (!p.alive) continue;

    const rates = computeRates(state, p);
    p.gold += rates.goldProd * dtSec;
    p.food += rates.netFood * dtSec;
    if (p.food > rates.foodCap) p.food = rates.foodCap;

    // Famine check
    if (p.food <= 0) {
      p.food = 0;
      const prevStage = p.famineSec > 30 ? 2 : p.famineSec > 0 ? 1 : 0;
      p.famineSec += dtSec;
      const newStage = p.famineSec > 30 ? 2 : 1;
      if (prevStage === 0 && newStage === 1) {
        pushEvent(state, 'player', p.id, 'famine_warn', '糧倉告罄！士兵士氣下降，請儘速產糧或購糧。');
      } else if (prevStage < 2 && newStage === 2) {
        pushEvent(state, 'player', p.id, 'famine_starve', '嚴重饑荒蔓延！駐軍開始緩慢餓死且戰力大減！');
      }
      if (p.famineSec > 30) {
        p.starveAccum += dtSec;
        if (p.starveAccum >= 10) {
          p.starveAccum -= 10;
          const homeTotal = sumTroops(p.troops);
          if (homeTotal > 0) {
            let toStarve = Math.max(1, Math.floor(homeTotal * 0.03));
            for (const tr of ['infantry', 'archer', 'cavalry', 'siege']) {
              if (toStarve <= 0) break;
              const take = Math.min(p.troops[tr], toStarve);
              p.troops[tr] -= take;
              toStarve -= take;
            }
          }
        }
      }
    } else if (p.food >= 8) {
      p.famineSec = 0;
      p.starveAccum = 0;
    }

    // Build queue completion
    for (let i = p.buildQueue.length - 1; i >= 0; i--) {
      const q = p.buildQueue[i];
      if (state.elapsedSec >= q.endsAt) {
        const slot = p.slots.find((s) => s.slotId === q.slotId);
        if (slot) {
          slot.level = q.targetLevel;
          if (slot.type === 'keep') {
            const newMax = BUILDINGS.keep.maxHp[slot.level] || 100;
            const gain = newMax - p.castleMaxHp;
            p.castleMaxHp = newMax;
            p.castleHp = Math.min(newMax, p.castleHp + Math.max(0, gain));
          }
          if (slot.type === 'wall') {
            const nr = computeRates(state, p);
            p.wallHp = nr.wallMaxHp;
          }
        }
        p.buildQueue.splice(i, 1);
        pushEvent(state, 'player', p.id, 'build_done', `${BUILDINGS[q.type].name} 升至 Lv.${q.targetLevel}`);
      }
    }

    // Train queue progression
    if (p.trainQueue.length > 0) {
      const tq = p.trainQueue[0];
      const trainSpeed = (BUILDINGS.barracks.trainSpeedBonus[rates.barracksLv] || 1) * spd;
      tq.progressSec += dtSec * trainSpeed;
      while (tq.progressSec >= tq.secPerUnit && tq.remaining > 0) {
        tq.progressSec -= tq.secPerUnit;
        tq.remaining -= 1;
        p.troops[tq.troopId] = (p.troops[tq.troopId] || 0) + 1;
      }
      if (tq.remaining <= 0) {
        const finishedName = TROOPS[tq.troopId].name;
        const finishedCnt = tq.count;
        p.trainQueue.shift();
        pushEvent(state, 'player', p.id, 'train_done', `訓練完成：${finishedName} ×${finishedCnt}`);
      }
    }

    // Research queue completion
    if (p.researchQueue && state.elapsedSec >= p.researchQueue.endsAt) {
      const rq = p.researchQueue;
      p.techs[rq.techId] = rq.targetLevel;
      p.researchQueue = null;
      if (rq.techId === 'fortification') {
        const nr = computeRates(state, p);
        p.wallHp = Math.min(nr.wallMaxHp, p.wallHp + 80);
      }
      pushEvent(state, 'player', p.id, 'research_done', `科技完成：${TECHS[rq.techId].name} Lv.${rq.targetLevel}`);
    }

    // AI Lord thinking
    if (p.isAi) {
      p.aiNextThink -= dtSec;
      if (p.aiNextThink <= 0) {
        tickAiLord(state, p);
        const baseInterval =
          state.settings.aiDifficulty === 'brutal' ? 3.2 :
          state.settings.aiDifficulty === 'easy' ? 7.5 : 4.8;
        p.aiNextThink = baseInterval + ((p.x * 7 + p.y * 13 + Math.floor(state.elapsedSec)) % 5) * 0.4;
      }
    }
  }

  // 3. Process Marches
  for (let i = state.marches.length - 1; i >= 0; i--) {
    const m = state.marches[i];
    if (state.elapsedSec < m.arriveAt) continue;

    state.marches.splice(i, 1);
    const owner = state.players[m.ownerId];
    if (!owner) continue;

    // Returning march arrives home
    if (m.kind === 'return') {
      if (owner.alive) {
        for (const tr of TROOP_IDS) owner.troops[tr] += m.troops[tr] || 0;
        if (m.lootGold) owner.gold += m.lootGold;
        if (m.lootFood) owner.food += m.lootFood;
        pushEvent(state, 'player', owner.id, 'march_return', '部隊已凱旋返城');
      }
      continue;
    }

    // Scout arrival
    if (m.kind === 'scout') {
      const target = state.players[m.targetId];
      if (target && target.alive && owner.alive) {
        resolveScout(state, owner, target);
      }
      continue;
    }

    // Ally resource aid arrival
    if (m.kind === 'aid') {
      const target = state.players[m.targetId];
      if (target && target.alive) {
        target.gold += m.aidGold || 0;
        target.food += m.aidFood || 0;
        pushEvent(state, 'player', target.id, 'aid_received', `收到盟友 ${owner.name} 支援：金幣 ${m.aidGold || 0}、糧食 ${m.aidFood || 0}`);
      } else if (owner.alive) {
        owner.gold += m.aidGold || 0;
        owner.food += m.aidFood || 0;
      }
      continue;
    }

    // Ally reinforcement arrival
    if (m.kind === 'reinforce') {
      const target = state.players[m.targetId];
      if (target && target.alive && isAllied(owner, target)) {
        const existing = target.garrisons.find((g) => g.ownerId === owner.id);
        if (existing) {
          for (const tr of TROOP_IDS) existing.troops[tr] += m.troops[tr] || 0;
        } else {
          target.garrisons.push({ ownerId: owner.id, ownerName: owner.name, troops: cloneTroops(m.troops) });
        }
        pushEvent(state, 'player', target.id, 'reinforce', `盟友 ${owner.name} 的增援部隊已進駐城池`);
      } else {
        launchReturnMarch(state, owner, m.toX, m.toY, m.troops, 0, 0);
      }
      continue;
    }

    // Attack / Occupy resolution
    if (m.kind === 'attack') {
      if (!owner.alive) continue;
      if (m.targetType === 'castle') {
        resolveCastleAttack(state, owner, m);
      } else if (m.targetType === 'outpost') {
        resolveOutpostAttack(state, owner, m);
      } else if (m.targetType === 'wonder') {
        resolveWonderAttack(state, owner, m);
      }
    }
  }

  // 4. Victory check: Last standing or last alliance
  const alivePlayers = state.playerOrder.map((id) => state.players[id]).filter((p) => p.alive);
  if (alivePlayers.length <= 1) {
    finishMatch(state, 'annihilation', alivePlayers[0]?.id || null);
    return;
  }
  // Check if all alive players are mutually allied into a single bloc
  if (alivePlayers.length <= (state.settings.maxAllySize || 1) && alivePlayers.length >= 2) {
    const allAllied = alivePlayers.every((a) =>
      alivePlayers.every((b) => a.id === b.id || a.allies.includes(b.id))
    );
    if (allAllied) {
      finishMatch(state, 'alliance', alivePlayers[0].id, alivePlayers.map((p) => p.id));
      return;
    }
  }

  // 5. Time limit check
  if (state.settings.durationMin > 0 && state.elapsedSec >= state.settings.durationMin * 60) {
    finishMatch(state, 'time', null);
  }
}

function launchReturnMarch(state, owner, fromX, fromY, troops, lootGold = 0, lootFood = 0) {
  if (!owner.alive || sumTroops(troops) <= 0) return;
  const dist = Math.max(1, Math.hypot(owner.x - fromX, owner.y - fromY));
  const speed = getArmySpeed(owner, troops, false) * (state.settings.speedMult || 1);
  const dur = Math.max(2, dist / speed);
  state.marches.push({
    id: `m_${state.nextId++}`,
    ownerId: owner.id,
    ownerName: owner.name,
    ownerColor: owner.color,
    kind: 'return',
    targetType: 'home',
    targetId: owner.id,
    targetName: owner.name,
    fromX,
    fromY,
    toX: owner.x,
    toY: owner.y,
    startedAt: state.elapsedSec,
    arriveAt: state.elapsedSec + dur,
    troops: cloneTroops(troops),
    lootGold,
    lootFood,
  });
}

function resolveScout(state, scoutOwner, target) {
  const myRates = computeRates(state, scoutOwner);
  const enemyRates = computeRates(state, target);
  const diff = myRates.scoutPower - enemyRates.scoutPower;
  const tier = diff >= 2 ? 3 : diff >= 0 ? 2 : 1;

  const totalDef = sumTroops(target.troops);
  let troopsSummary;
  if (tier === 3) {
    troopsSummary = `精確駐軍：步兵 ${target.troops.infantry}、騎兵 ${target.troops.cavalry}、弓兵 ${target.troops.archer}、衝車 ${target.troops.siege}`;
  } else if (tier === 2) {
    const approx = (n) => (n === 0 ? '0' : `約 ${Math.max(1, Math.round(n / 5) * 5)}`);
    troopsSummary = `估算駐軍：步兵 ${approx(target.troops.infantry)}、騎兵 ${approx(target.troops.cavalry)}、弓兵 ${approx(target.troops.archer)}、衝車 ${approx(target.troops.siege)}`;
  } else {
    troopsSummary = totalDef < 20 ? '守軍規模：薄弱（不足 20 兵）' : totalDef < 65 ? '守軍規模：中等（約 20~65 兵）' : '守軍規模：龐大（超過 65 兵）';
  }

  const report = {
    id: `rep_${state.nextId++}`,
    ts: Math.floor(state.elapsedSec),
    type: 'scout',
    title: `偵察情報：${target.name}（${target.x}, ${target.y}）`,
    summary: `主堡 Lv.${enemyRates.keepLv} ｜ 城池耐久 ${Math.round(target.castleHp)}/${target.castleMaxHp} ｜ 城牆 ${Math.round(target.wallHp)}/${enemyRates.wallMaxHp}`,
    detail: [
      `資源儲量：金幣約 ${Math.floor(target.gold)}、糧食約 ${Math.floor(target.food)}${enemyRates.famineStage > 0 ? '（對方正處於缺糧狀態！）' : ''}`,
      troopsSummary,
      target.garrisons.length > 0 ? `偵測到 ${target.garrisons.length} 支盟友駐防部隊` : '無盟友駐防部隊',
    ],
  };
  pushReport(scoutOwner, report);
  pushEvent(state, 'player', scoutOwner.id, 'scout_done', `斥候已回報 ${target.name} 的城池情報`);

  // Notify defender if watchtower >= 1
  if (getMaxBuildingLevel(target, 'watchtower') >= 1) {
    pushReport(target, {
      id: `rep_${state.nextId++}`,
      ts: Math.floor(state.elapsedSec),
      type: 'alert',
      title: `瞭望塔警報：遭到 ${scoutOwner.name} 偵察`,
      summary: `敵方斥候自（${scoutOwner.x}, ${scoutOwner.y}）潛入窺探我城防務。`,
      detail: ['建議檢視城牆耐久與駐軍配置，提防敵軍來襲。'],
    });
    pushEvent(state, 'player', target.id, 'scout_alert', `警戒！${scoutOwner.name} 派斥候偵察了我方城池`);
  }
}

function resolveCastleAttack(state, attacker, march) {
  const defender = state.players[march.targetId];
  if (!defender || !defender.alive || isAllied(attacker, defender)) {
    launchReturnMarch(state, attacker, march.toX, march.toY, march.troops, 0, 0);
    return;
  }

  // Merge defender home troops + allied garrison troops for defense
  const combinedDef = cloneTroops(defender.troops);
  for (const g of defender.garrisons) {
    for (const tr of TROOP_IDS) combinedDef[tr] += g.troops[tr] || 0;
  }

  const wallLv = getMaxBuildingLevel(defender, 'wall');
  const res = resolveBattle(state, attacker, march.troops, {
    kind: 'castle',
    player: defender,
    troops: combinedDef,
    wallHp: defender.wallHp,
    wallLv,
  });

  // Apply defender casualties proportionally between home troops & allied garrisons
  for (const tr of TROOP_IDS) {
    const totalInit = combinedDef[tr] || 0;
    const totalLost = res.defLosses[tr] || 0;
    if (totalInit <= 0 || totalLost <= 0) continue;
    const homeShare = defender.troops[tr] / totalInit;
    const homeLost = Math.min(defender.troops[tr], Math.round(totalLost * homeShare));
    defender.troops[tr] -= homeLost;
    let remLost = totalLost - homeLost;
    for (const g of defender.garrisons) {
      if (remLost <= 0) break;
      const gl = Math.min(g.troops[tr], remLost);
      g.troops[tr] -= gl;
      remLost -= gl;
    }
  }
  defender.garrisons = defender.garrisons.filter((g) => sumTroops(g.troops) > 0);
  defender.wallHp = Math.max(0, defender.wallHp - res.wallDamageDealt);

  let lootGold = 0;
  let lootFood = 0;
  let castleDmg = 0;
  let fell = false;

  if (res.attWon) {
    const carry = getArmyLoad(attacker, res.attSurvivors);
    const stealableGold = Math.floor(defender.gold * 0.42);
    const stealableFood = Math.floor(defender.food * 0.42);
    const halfCarry = Math.floor(carry * 0.55);
    lootGold = Math.min(stealableGold, halfCarry);
    lootFood = Math.min(stealableFood, carry - lootGold);
    if (lootGold < stealableGold && lootGold + lootFood < carry) {
      lootGold = Math.min(stealableGold, carry - lootFood);
    }
    defender.gold = Math.max(0, defender.gold - lootGold);
    defender.food = Math.max(0, defender.food - lootFood);
    attacker.stats.plunderGold += lootGold;
    attacker.stats.plunderFood += lootFood;

    // Castle Core Durability Damage
    const siegeFactor = res.attSurvivors.siege * 4.2 + sumTroops(res.attSurvivors) * 0.45;
    castleDmg = Math.min(60, Math.max(24, Math.round(22 + siegeFactor)));
    defender.castleHp = Math.max(0, defender.castleHp - castleDmg);

    if (defender.castleHp <= 0) {
      fell = true;
      eliminatePlayer(state, defender, attacker);
    }
  }

  // Build Battle Reports
  const fmtTroops = (t) => `步${t.infantry} 騎${t.cavalry} 弓${t.archer} 車${t.siege}`;
  const attRep = {
    id: `rep_${state.nextId++}`,
    ts: Math.floor(state.elapsedSec),
    type: res.attWon ? 'victory' : 'defeat',
    title: `${res.attWon ? '攻城大捷' : '攻城受挫'}：${defender.name}${fell ? '（敵城淪陷！）' : ''}`,
    summary: `掠奪金幣 ${lootGold}、糧食 ${lootFood} ｜ 敵城耐久 -${castleDmg} ｜ 破牆 ${res.wallDamageDealt}`,
    detail: [
      `我軍出征：${fmtTroops(res.attInit)} ｜ 戰損：${fmtTroops(res.attLosses)}（傷兵救回 ${sumTroops(res.attWounded)}）`,
      `敵軍守備：${fmtTroops(res.defInit)} ｜ 殲敵：${fmtTroops(res.defLosses)}`,
      res.attMorale < 1 ? '警告：我軍因缺糧士氣低落，戰力受損！' : '軍隊士氣飽滿。',
    ],
  };
  const defRep = {
    id: `rep_${state.nextId++}`,
    ts: Math.floor(state.elapsedSec),
    type: res.attWon ? 'defeat' : 'victory',
    title: `${res.attWon ? '守城失利' : '成功擊退'}：${attacker.name} 來襲${fell ? '（王國淪陷）' : ''}`,
    summary: `被掠金幣 ${lootGold}、糧食 ${lootFood} ｜ 主城耐久 -${castleDmg}（剩 ${Math.round(defender.castleHp)}）`,
    detail: [
      `來犯敵軍：${fmtTroops(res.attInit)} ｜ 敵方戰損：${fmtTroops(res.attLosses)}`,
      `我方守軍：${fmtTroops(res.defInit)} ｜ 我方戰損：${fmtTroops(res.defLosses)}（入醫院 ${sumTroops(res.defWounded)}）`,
    ],
  };
  pushReport(attacker, attRep);
  pushReport(defender, defRep);

  pushEvent(state, 'player', attacker.id, res.attWon ? 'battle_win' : 'battle_lose', attRep.title);
  pushEvent(state, 'player', defender.id, res.attWon ? 'battle_lose' : 'battle_win', defRep.title);

  if (sumTroops(res.attSurvivors) > 0) {
    launchReturnMarch(state, attacker, defender.x, defender.y, res.attSurvivors, lootGold, lootFood);
  }
}

function resolveOutpostAttack(state, attacker, march) {
  const op = state.outposts.find((o) => o.id === march.targetId);
  if (!op) {
    launchReturnMarch(state, attacker, march.toX, march.toY, march.troops, 0, 0);
    return;
  }
  // If already owned by attacker, reinforce it
  if (op.ownerId === attacker.id) {
    for (const tr of TROOP_IDS) op.garrison[tr] += march.troops[tr] || 0;
    pushEvent(state, 'player', attacker.id, 'reinforce', `部隊已增援進駐 ${op.name}`);
    return;
  }
  const prevOwner = op.ownerId ? state.players[op.ownerId] : null;
  if (prevOwner && isAllied(attacker, prevOwner)) {
    launchReturnMarch(state, attacker, op.x, op.y, march.troops, 0, 0);
    return;
  }

  const res = resolveBattle(state, attacker, march.troops, {
    kind: 'outpost',
    player: prevOwner,
    troops: op.garrison,
    wallHp: 0,
    wallLv: 0,
  });

  if (res.attWon) {
    op.ownerId = attacker.id;
    op.garrison = cloneTroops(res.attSurvivors);
    attacker.stats.outpostsTaken += 1;
    pushReport(attacker, {
      id: `rep_${state.nextId++}`,
      ts: Math.floor(state.elapsedSec),
      type: 'victory',
      title: `佔領據點：${op.name}（${op.x}, ${op.y}）`,
      summary: `每分鐘持續貢獻 ${op.kind === 'goldmine' ? '金幣' : '糧食'} +${Math.round(op.yieldPerSec * 60)}`,
      detail: [`剩餘駐軍共 ${sumTroops(op.garrison)} 人，請防範他國搶奪。`],
    });
    pushEvent(state, 'player', attacker.id, 'battle_win', `成功奪取 ${op.name}！`);
    if (prevOwner) {
      pushReport(prevOwner, {
        id: `rep_${state.nextId++}`,
        ts: Math.floor(state.elapsedSec),
        type: 'defeat',
        title: `據點失守：${op.name}`,
        summary: `遭 ${attacker.name} 攻佔，駐軍全數擊潰。`,
        detail: ['可派軍反攻奪回該資源點。'],
      });
      pushEvent(state, 'player', prevOwner.id, 'battle_lose', `${op.name} 遭 ${attacker.name} 奪走！`);
    }
  } else {
    op.garrison = cloneTroops(res.defSurvivors);
    pushReport(attacker, {
      id: `rep_${state.nextId++}`,
      ts: Math.floor(state.elapsedSec),
      type: 'defeat',
      title: `進攻 ${op.name} 失利`,
      summary: `敵方守軍殘餘約 ${sumTroops(op.garrison)} 人。`,
      detail: ['建議整頓兵力後再度進攻。'],
    });
    pushEvent(state, 'player', attacker.id, 'battle_lose', `進攻 ${op.name} 失敗`);
    if (sumTroops(res.attSurvivors) > 0) {
      launchReturnMarch(state, attacker, op.x, op.y, res.attSurvivors, 0, 0);
    }
  }
}

function resolveWonderAttack(state, attacker, march) {
  const w = state.wonder;
  if (!w.enabled || !w.unlocked) {
    launchReturnMarch(state, attacker, w.x, w.y, march.troops, 0, 0);
    return;
  }
  if (w.ownerId === attacker.id) {
    for (const tr of TROOP_IDS) w.garrison[tr] += march.troops[tr] || 0;
    pushEvent(state, 'player', attacker.id, 'reinforce', '增援部隊已進駐中央王座奇觀');
    return;
  }
  const prevOwner = w.ownerId ? state.players[w.ownerId] : null;
  if (prevOwner && isAllied(attacker, prevOwner)) {
    // Allies can reinforce the wonder holder
    for (const tr of TROOP_IDS) w.garrison[tr] += march.troops[tr] || 0;
    pushEvent(state, 'player', attacker.id, 'reinforce', `協助盟友 ${prevOwner.name} 增援奇觀`);
    return;
  }

  const res = resolveBattle(state, attacker, march.troops, {
    kind: 'wonder',
    player: prevOwner,
    troops: w.garrison,
    wallHp: 0,
    wallLv: 0,
  });

  if (res.attWon) {
    w.ownerId = attacker.id;
    w.holdSec = 0;
    w.garrison = cloneTroops(res.attSurvivors);
    state.worldChat.push({
      id: `sys_${state.nextId++}`,
      ts: Math.floor(state.elapsedSec),
      fromId: 'system',
      fromName: '王國史官',
      text: `${attacker.name} 攻佔了中央王座奇觀！若堅守 ${w.holdTargetSec} 秒將統一大陸！`,
    });
    pushEvent(state, 'all', attacker.id, 'wonder_capture', `${attacker.name} 奪下中央王座奇觀！`);
    pushReport(attacker, {
      id: `rep_${state.nextId++}`,
      ts: Math.floor(state.elapsedSec),
      type: 'victory',
      title: '奪下中央王座奇觀！',
      summary: `現有駐軍 ${sumTroops(w.garrison)} 人，堅守 ${w.holdTargetSec} 秒即獲勝！`,
      detail: ['全場領主皆已收到通報，請及時增援守城。'],
    });
  } else {
    w.garrison = cloneTroops(res.defSurvivors);
    pushReport(attacker, {
      id: `rep_${state.nextId++}`,
      ts: Math.floor(state.elapsedSec),
      type: 'defeat',
      title: '奇觀強攻受挫',
      summary: `奇觀守軍剩餘 ${sumTroops(w.garrison)} 人。`,
      detail: ['重整主力後再圖王座！'],
    });
    pushEvent(state, 'player', attacker.id, 'battle_lose', '奇觀進攻受挫');
    if (sumTroops(res.attSurvivors) > 0) {
      launchReturnMarch(state, attacker, w.x, w.y, res.attSurvivors, 0, 0);
    }
  }
}

function eliminatePlayer(state, victim, conqueror) {
  victim.alive = false;
  victim.eliminatedAt = Math.floor(state.elapsedSec);
  victim.troops = emptyTroops();
  victim.buildQueue = [];
  victim.trainQueue = [];
  victim.researchQueue = null;
  if (conqueror) conqueror.stats.castlesConquered += 1;

  // Release outposts & wonder held by victim
  for (const op of state.outposts) {
    if (op.ownerId === victim.id) {
      op.ownerId = null;
      op.garrison = { infantry: 8, cavalry: 3, archer: 6, siege: 0 };
    }
  }
  if (state.wonder.ownerId === victim.id) {
    state.wonder.ownerId = null;
    state.wonder.holdSec = 0;
  }
  // Remove from alliances
  for (const allyId of victim.allies) {
    const a = state.players[allyId];
    if (a) a.allies = a.allies.filter((id) => id !== victim.id);
  }
  victim.allies = [];

  state.worldChat.push({
    id: `sys_${state.nextId++}`,
    ts: Math.floor(state.elapsedSec),
    fromId: 'system',
    fromName: '王國史官',
    text: `${victim.name} 的王城遭 ${conqueror ? conqueror.name : '戰火'} 攻陷淪為廢墟！`,
  });
  pushEvent(state, 'all', victim.id, 'castle_fell', `${victim.name} 王國淪陷！`);
}

function finishMatch(state, reason, mainWinnerId, sharedWinnerIds = null) {
  if (state.status === 'finished') return;
  state.status = 'finished';

  const standings = state.playerOrder.map((pid) => {
    const p = state.players[pid];
    const power = calcPower(p);
    const outpostsHeld = state.outposts.filter((o) => o.ownerId === pid).length;
    const score =
      (p.alive ? 5000 : 0) +
      power +
      p.stats.kills * 18 +
      p.stats.castlesConquered * 1500 +
      outpostsHeld * 600 +
      (state.wonder.ownerId === pid ? 4000 : 0);
    return {
      id: p.id,
      name: p.name,
      color: p.color,
      isAi: p.isAi,
      alive: p.alive,
      power,
      kills: p.stats.kills,
      plunderGold: p.stats.plunderGold,
      castlesConquered: p.stats.castlesConquered,
      outpostsHeld,
      score: Math.round(score),
      title: '',
    };
  });

  standings.sort((a, b) => {
    if (mainWinnerId && a.id === mainWinnerId) return -1;
    if (mainWinnerId && b.id === mainWinnerId) return 1;
    return b.score - a.score;
  });

  // Assign fun medieval titles
  if (standings[0]) standings[0].title = reason === 'wonder' ? '聖城大帝' : '大陸霸主';
  const topKiller = [...standings].sort((a, b) => b.kills - a.kills)[0];
  if (topKiller && topKiller.kills > 0 && !topKiller.title) topKiller.title = '鐵血戰神';
  const topPlunder = [...standings].sort((a, b) => b.plunderGold - a.plunderGold)[0];
  if (topPlunder && topPlunder.plunderGold > 0 && !topPlunder.title) topPlunder.title = '黃金掠奪者';

  const winnerIds = sharedWinnerIds || (mainWinnerId ? [mainWinnerId] : standings[0] ? [standings[0].id] : []);
  const winnerNames = winnerIds.map((id) => state.players[id]?.name || '');

  state.winner = {
    reason, // 'wonder' | 'annihilation' | 'alliance' | 'time'
    winnerIds,
    winnerNames,
    durationSec: Math.floor(state.elapsedSec),
    standings,
  };
  pushEvent(state, 'all', null, 'match_end', `戰局結束！勝者：${winnerNames.join('、')}`);
}

// ============================================================
// PLAYER COMMAND DISPATCHER
// ============================================================
export function applyAction(state, playerId, action) {
  if (state.status !== 'playing') return { ok: false, err: '戰局已結束' };
  const p = state.players[playerId];
  if (!p) return { ok: false, err: '找不到領主' };

  // Chat allowed even when spectating
  if (action.type === 'send_chat') {
    const text = String(action.text || '').trim().slice(0, 140);
    if (!text) return { ok: false, err: '訊息不可為空' };
    const msg = {
      id: `msg_${state.nextId++}`,
      ts: Math.floor(state.elapsedSec),
      fromId: p.id,
      fromName: p.name,
      fromColor: p.color,
      text,
    };
    if (action.channel === 'pm' && action.toPlayerId && state.players[action.toPlayerId]) {
      const key = getPmKey(p.id, action.toPlayerId);
      if (!state.privateChats[key]) state.privateChats[key] = [];
      state.privateChats[key].push(msg);
      if (state.privateChats[key].length > 40) state.privateChats[key].shift();
      pushEvent(state, 'player', action.toPlayerId, 'pm_in', `收到 ${p.name} 的私信`);

      // AI diplomat reply!
      const target = state.players[action.toPlayerId];
      if (target.isAi && target.alive) {
        const aiReplies = isAllied(p, target)
          ? ['盟友放心，我軍隨時支援前線。', '共禦外敵，糧草若缺儘管開口！']
          : ['哼，戰場上見真章吧！', '若有意結盟共圖奇觀，不妨遞交盟書。', '我的城牆已築高，來犯者必付出代價。'];
        const replyText = aiReplies[(state.nextId + target.x) % aiReplies.length];
        state.privateChats[key].push({
          id: `msg_${state.nextId++}`,
          ts: Math.floor(state.elapsedSec),
          fromId: target.id,
          fromName: target.name,
          fromColor: target.color,
          text: replyText,
        });
      }
      return { ok: true };
    }
    if (action.channel === 'ally') {
      const recipients = [p.id, ...p.allies];
      for (const rid of recipients) {
        if (!state.allyChats[rid]) state.allyChats[rid] = [];
        state.allyChats[rid].push(msg);
        if (state.allyChats[rid].length > 40) state.allyChats[rid].shift();
      }
      return { ok: true };
    }
    state.worldChat.push(msg);
    if (state.worldChat.length > 50) state.worldChat.shift();
    return { ok: true };
  }

  if (!p.alive) return { ok: false, err: '你的王國已淪陷，目前處於觀戰狀態' };
  const rates = computeRates(state, p);

  switch (action.type) {
    case 'build_upgrade': {
      const slot = p.slots.find((s) => s.slotId === Number(action.slotId));
      if (!slot) return { ok: false, err: '無效的建築地塊' };
      if (slot.level >= MAX_BUILDING_LEVEL) return { ok: false, err: '已達最高等級 Lv.5' };
      if (p.buildQueue.some((q) => q.slotId === slot.slotId)) return { ok: false, err: '該建築正在施工中' };
      if (p.buildQueue.length >= MAX_CONCURRENT_BUILDS) return { ok: false, err: `最多同時建造 ${MAX_CONCURRENT_BUILDS} 項工程` };
      const nextLv = slot.level + 1;
      if (slot.type !== 'keep' && nextLv > rates.keepLv) {
        return { ok: false, err: `需先將主堡升至 Lv.${nextLv}` };
      }
      const cost = getBuildingUpgradeCost(slot.type, nextLv);
      if (p.gold < cost) return { ok: false, err: `金幣不足（需要 ${cost}）` };
      p.gold -= cost;
      const dur = getBuildingUpgradeTime(slot.type, nextLv, state.settings.speedMult);
      p.buildQueue.push({
        slotId: slot.slotId,
        type: slot.type,
        targetLevel: nextLv,
        startedAt: state.elapsedSec,
        endsAt: state.elapsedSec + dur,
      });
      return { ok: true, sfx: 'build_start' };
    }

    case 'train_troops': {
      const tid = action.troopId;
      const count = Math.max(1, Math.min(200, Math.floor(Number(action.count) || 0)));
      if (!TROOPS[tid]) return { ok: false, err: '未知兵種' };
      if (rates.barracksLv < 1) return { ok: false, err: '請先建造兵營' };
      if (tid === 'siege' && rates.barracksLv < 2) return { ok: false, err: '兵營 Lv.2 才可製造攻城衝車' };
      const cost = TROOPS[tid].costGold * count;
      if (p.gold < cost) return { ok: false, err: `金幣不足（需要 ${cost}）` };
      if (p.trainQueue.length >= 4) return { ok: false, err: '訓練佇列已滿（最多 4 批）' };
      p.gold -= cost;
      p.trainQueue.push({
        troopId: tid,
        count,
        remaining: count,
        secPerUnit: TROOPS[tid].trainSec,
        progressSec: 0,
      });
      return { ok: true, sfx: 'train_start' };
    }

    case 'heal_wounded': {
      const totalW = sumTroops(p.wounded);
      if (totalW <= 0) return { ok: false, err: '目前沒有傷兵' };
      let cost = 0;
      for (const tr of TROOP_IDS) cost += Math.ceil((p.wounded[tr] || 0) * TROOPS[tr].costGold * 0.35);
      if (p.gold < cost) return { ok: false, err: `治療需要 ${cost} 金幣` };
      p.gold -= cost;
      for (const tr of TROOP_IDS) {
        p.troops[tr] += p.wounded[tr] || 0;
        p.wounded[tr] = 0;
      }
      return { ok: true, sfx: 'heal' };
    }

    case 'repair_wall': {
      const missing = Math.max(0, Math.round(rates.wallMaxHp - p.wallHp));
      if (missing <= 0) return { ok: false, err: '城牆完好無損' };
      const cost = Math.max(15, Math.ceil(missing * 0.16));
      if (p.gold < cost) return { ok: false, err: `修繕城牆需要 ${cost} 金幣` };
      p.gold -= cost;
      p.wallHp = rates.wallMaxHp;
      return { ok: true, sfx: 'build_start' };
    }

    case 'buy_food': {
      const cost = rates.grainExchangeCost;
      if (p.gold < cost) return { ok: false, err: `急購 200 糧食需要 ${cost} 金幣` };
      p.gold -= cost;
      p.food = Math.min(rates.foodCap, p.food + 200);
      if (p.food >= 8) {
        p.famineSec = 0;
        p.starveAccum = 0;
      }
      return { ok: true, sfx: 'coins' };
    }

    case 'start_research': {
      const tech = TECHS[action.techId];
      if (!tech) return { ok: false, err: '未知科技' };
      if (p.researchQueue) return { ok: false, err: '學院正在研發其他項目' };
      const curLv = p.techs[tech.id] || 0;
      if (curLv >= tech.maxLevel) return { ok: false, err: '該科技已達滿級' };
      const reqAcad = tech.reqAcademy[curLv];
      if (rates.academyLv < reqAcad) return { ok: false, err: `需要戰爭學院 Lv.${reqAcad}` };
      const cost = tech.costs[curLv];
      if (p.gold < cost) return { ok: false, err: `金幣不足（需要 ${cost}）` };
      p.gold -= cost;
      const spdBonus = (BUILDINGS.academy.researchSpeed[rates.academyLv] || 1) * (state.settings.speedMult || 1);
      const dur = Math.max(4, Math.round(tech.times[curLv] / spdBonus));
      p.researchQueue = {
        techId: tech.id,
        targetLevel: curLv + 1,
        startedAt: state.elapsedSec,
        endsAt: state.elapsedSec + dur,
      };
      return { ok: true, sfx: 'research' };
    }

    case 'march_attack': {
      if (getActiveMarches(state, p.id).length >= rates.marchSlots) {
        return { ok: false, err: `行軍佇列已滿（上限 ${rates.marchSlots} 隊，升級主堡可解鎖）` };
      }
      const send = cloneTroops(action.troops || {});
      if (sumTroops(send) <= 0) return { ok: false, err: '請至少派遣 1 名士兵' };
      for (const tr of TROOP_IDS) {
        if (send[tr] > p.troops[tr]) return { ok: false, err: `${TROOPS[tr].name} 數量不足` };
      }

      const tx = Number(action.targetX);
      const ty = Number(action.targetY);
      let targetType = null;
      let targetId = null;
      let targetName = '';

      // Check player castle
      const targetPlayer = state.playerOrder.map((id) => state.players[id]).find((pl) => pl.alive && pl.x === tx && pl.y === ty);
      if (targetPlayer) {
        const chk = canAttackPlayer(state, p, targetPlayer);
        if (!chk.ok) return chk;
        targetType = 'castle';
        targetId = targetPlayer.id;
        targetName = targetPlayer.name;
        // Attacking another player drops your own opening shield
        if (p.shieldUntil > state.elapsedSec) {
          p.shieldUntil = state.elapsedSec;
        }
      } else if (state.wonder.enabled && state.wonder.x === tx && state.wonder.y === ty) {
        if (!state.wonder.unlocked) {
          return { ok: false, err: `王座奇觀尚在封印中（剩餘 ${Math.ceil(state.wonder.unlockAt - state.elapsedSec)} 秒）` };
        }
        targetType = 'wonder';
        targetId = 'wonder';
        targetName = state.wonder.name;
        if (p.shieldUntil > state.elapsedSec) p.shieldUntil = state.elapsedSec;
      } else {
        const op = state.outposts.find((o) => o.x === tx && o.y === ty);
        if (!op) return { ok: false, err: '該座標沒有可進攻的目標' };
        if (op.ownerId && op.ownerId !== p.id && state.players[op.ownerId]) {
          const opOwner = state.players[op.ownerId];
          if (isAllied(p, opOwner)) return { ok: false, err: '不可搶奪盟友的資源據點' };
        }
        targetType = 'outpost';
        targetId = op.id;
        targetName = op.name;
      }

      // Deduct troops
      for (const tr of TROOP_IDS) p.troops[tr] -= send[tr];
      const dist = Math.max(1, Math.hypot(tx - p.x, ty - p.y));
      const speed = getArmySpeed(p, send, false) * (state.settings.speedMult || 1);
      const dur = Math.max(2.5, dist / speed);

      state.marches.push({
        id: `m_${state.nextId++}`,
        ownerId: p.id,
        ownerName: p.name,
        ownerColor: p.color,
        kind: 'attack',
        targetType,
        targetId,
        targetName,
        fromX: p.x,
        fromY: p.y,
        toX: tx,
        toY: ty,
        startedAt: state.elapsedSec,
        arriveAt: state.elapsedSec + dur,
        troops: send,
      });

      // Notify defender if castle attack
      if (targetType === 'castle') {
        const def = state.players[targetId];
        pushEvent(state, 'player', def.id, 'incoming_attack', `警鐘長鳴！${p.name} 正率軍進犯我城！`);
        for (const allyId of def.allies) {
          pushEvent(state, 'player', allyId, 'incoming_attack', `盟友警報：${def.name} 正遭 ${p.name} 進攻！`);
        }
      }
      return { ok: true, sfx: 'march_horn' };
    }

    case 'march_scout': {
      if (state.elapsedSec < p.scoutCooldownUntil) {
        return { ok: false, err: `斥候整裝冷卻中（剩 ${Math.ceil(p.scoutCooldownUntil - state.elapsedSec)} 秒）` };
      }
      const target = state.players[action.targetPlayerId];
      if (!target || !target.alive || target.id === p.id) return { ok: false, err: '無效的偵察目標' };
      const cost = 25;
      if (p.gold < cost) return { ok: false, err: `派遣斥候需要 ${cost} 金幣` };
      p.gold -= cost;
      p.scoutCooldownUntil = state.elapsedSec + Math.max(4, 8 / (state.settings.speedMult || 1));

      const dist = Math.max(1, Math.hypot(target.x - p.x, target.y - p.y));
      const dur = Math.max(1.8, dist / (getArmySpeed(p, null, true) * (state.settings.speedMult || 1)));
      state.marches.push({
        id: `m_${state.nextId++}`,
        ownerId: p.id,
        ownerName: p.name,
        ownerColor: p.color,
        kind: 'scout',
        targetType: 'castle',
        targetId: target.id,
        targetName: target.name,
        fromX: p.x,
        fromY: p.y,
        toX: target.x,
        toY: target.y,
        startedAt: state.elapsedSec,
        arriveAt: state.elapsedSec + dur,
        troops: null,
      });
      return { ok: true, sfx: 'scout' };
    }

    case 'march_recall': {
      const idx = state.marches.findIndex((m) => m.id === action.marchId && m.ownerId === p.id);
      if (idx === -1) return { ok: false, err: '找不到可召回的行軍' };
      const m = state.marches[idx];
      if (m.kind === 'return' || m.kind === 'scout' || m.kind === 'aid') {
        return { ok: false, err: '此隊伍無法召回' };
      }
      const prog = Math.max(0.05, Math.min(0.98, (state.elapsedSec - m.startedAt) / Math.max(0.1, m.arriveAt - m.startedAt)));
      const curX = m.fromX + (m.toX - m.fromX) * prog;
      const curY = m.fromY + (m.toY - m.fromY) * prog;
      state.marches.splice(idx, 1);
      launchReturnMarch(state, p, curX, curY, m.troops, 0, 0);
      return { ok: true, sfx: 'ui_click' };
    }

    case 'march_reinforce': {
      const target = state.players[action.targetPlayerId];
      if (!target || !target.alive || !isAllied(p, target)) return { ok: false, err: '只能增援同盟成員' };
      if (getActiveMarches(state, p.id).length >= rates.marchSlots) return { ok: false, err: '行軍佇列已滿' };
      const send = cloneTroops(action.troops || {});
      if (sumTroops(send) <= 0) return { ok: false, err: '請選擇增援兵力' };
      for (const tr of TROOP_IDS) {
        if (send[tr] > p.troops[tr]) return { ok: false, err: `${TROOPS[tr].name} 數量不足` };
      }
      for (const tr of TROOP_IDS) p.troops[tr] -= send[tr];
      const dist = Math.max(1, Math.hypot(target.x - p.x, target.y - p.y));
      const dur = Math.max(2, dist / (getArmySpeed(p, send, false) * (state.settings.speedMult || 1)));
      state.marches.push({
        id: `m_${state.nextId++}`,
        ownerId: p.id,
        ownerName: p.name,
        ownerColor: p.color,
        kind: 'reinforce',
        targetType: 'castle',
        targetId: target.id,
        targetName: target.name,
        fromX: p.x,
        fromY: p.y,
        toX: target.x,
        toY: target.y,
        startedAt: state.elapsedSec,
        arriveAt: state.elapsedSec + dur,
        troops: send,
      });
      return { ok: true, sfx: 'march_horn' };
    }

    case 'march_aid': {
      const target = state.players[action.targetPlayerId];
      if (!target || !target.alive || !isAllied(p, target)) return { ok: false, err: '只能向同盟輸送物資' };
      const gold = Math.max(0, Math.floor(Number(action.gold) || 0));
      const food = Math.max(0, Math.floor(Number(action.food) || 0));
      if (gold + food <= 0) return { ok: false, err: '請輸入輸送數量' };
      if (gold > p.gold || food > p.food) return { ok: false, err: '資源不足' };
      p.gold -= gold;
      p.food -= food;
      const dist = Math.max(1, Math.hypot(target.x - p.x, target.y - p.y));
      const dur = Math.max(2, dist / (2.4 * (state.settings.speedMult || 1)));
      state.marches.push({
        id: `m_${state.nextId++}`,
        ownerId: p.id,
        ownerName: p.name,
        ownerColor: p.color,
        kind: 'aid',
        targetType: 'castle',
        targetId: target.id,
        targetName: target.name,
        fromX: p.x,
        fromY: p.y,
        toX: target.x,
        toY: target.y,
        startedAt: state.elapsedSec,
        arriveAt: state.elapsedSec + dur,
        troops: null,
        aidGold: gold,
        aidFood: food,
      });
      return { ok: true, sfx: 'coins' };
    }

    case 'ally_request': {
      const maxAlly = state.settings.maxAllySize || 1;
      if (maxAlly <= 1) return { ok: false, err: '本場次禁止結盟' };
      const target = state.players[action.targetPlayerId];
      if (!target || !target.alive || target.id === p.id) return { ok: false, err: '無效的對象' };
      if (isAllied(p, target)) return { ok: false, err: '已是盟友' };
      if (p.allies.length + 1 >= maxAlly) return { ok: false, err: `我方同盟人數已達上限（${maxAlly} 人）` };
      if (target.allies.length + 1 >= maxAlly) return { ok: false, err: '對方同盟人數已達上限' };
      if (p.allyRequestsOut.includes(target.id)) return { ok: false, err: '已發送過盟友申請' };

      // If target already requested us, auto-accept!
      if (p.allyRequestsIn.includes(target.id)) {
        return applyAction(state, p.id, { type: 'ally_respond', fromPlayerId: target.id, accept: true });
      }

      p.allyRequestsOut.push(target.id);
      target.allyRequestsIn.push(p.id);
      pushEvent(state, 'player', target.id, 'ally_req', `${p.name} 向你遞交了同盟國書`);

      // AI responds quickly based on personality & power
      if (target.isAi) {
        const accept = target.aiPersonality === 'diplomat' || target.aiPersonality === 'builder' || (calcPower(p) >= calcPower(target) * 0.75);
        applyAction(state, target.id, { type: 'ally_respond', fromPlayerId: p.id, accept });
      }
      return { ok: true, sfx: 'seal' };
    }

    case 'ally_respond': {
      const from = state.players[action.fromPlayerId];
      p.allyRequestsIn = p.allyRequestsIn.filter((id) => id !== action.fromPlayerId);
      if (from) from.allyRequestsOut = from.allyRequestsOut.filter((id) => id !== p.id);
      if (!from || !from.alive) return { ok: false, err: '申請者已不在場上' };
      if (!action.accept) {
        pushEvent(state, 'player', from.id, 'ally_deny', `${p.name} 婉拒了你的結盟請求`);
        return { ok: true };
      }
      const maxAlly = state.settings.maxAllySize || 1;
      if (p.allies.length + 1 >= maxAlly || from.allies.length + 1 >= maxAlly) {
        return { ok: false, err: '同盟人數已達上限' };
      }
      if (!p.allies.includes(from.id)) p.allies.push(from.id);
      if (!from.allies.includes(p.id)) from.allies.push(p.id);
      pushEvent(state, 'player', from.id, 'ally_ok', `結盟成功！你與 ${p.name} 正式締結王國同盟`);
      pushEvent(state, 'player', p.id, 'ally_ok', `結盟成功！你與 ${from.name} 正式締結王國同盟`);
      state.worldChat.push({
        id: `sys_${state.nextId++}`,
        ts: Math.floor(state.elapsedSec),
        fromId: 'system',
        fromName: '王國史官',
        text: `${p.name} 與 ${from.name} 締結同盟！`,
      });
      return { ok: true, sfx: 'fanfare' };
    }

    case 'ally_break': {
      const target = state.players[action.targetPlayerId];
      if (!target || !isAllied(p, target)) return { ok: false, err: '雙方並非盟友' };
      p.allies = p.allies.filter((id) => id !== target.id);
      target.allies = target.allies.filter((id) => id !== p.id);
      const cd = state.elapsedSec + 60;
      p.allyCooldowns[target.id] = cd;
      target.allyCooldowns[p.id] = cd;
      // Return any stationed reinforcements home
      for (const side of [[p, target], [target, p]]) {
        const host = side[0];
        const guest = side[1];
        const gi = host.garrisons.findIndex((g) => g.ownerId === guest.id);
        if (gi !== -1) {
          const g = host.garrisons.splice(gi, 1)[0];
          launchReturnMarch(state, guest, host.x, host.y, g.troops, 0, 0);
        }
      }
      pushEvent(state, 'player', target.id, 'ally_break', `${p.name} 單方面撕毀同盟！（60 秒後雙方可開戰）`);
      return { ok: true, sfx: 'ui_click' };
    }

    case 'mark_reports_read': {
      p.unreadReports = 0;
      return { ok: true };
    }

    case 'withdraw_outpost': {
      const op = state.outposts.find((o) => o.id === action.outpostId && o.ownerId === p.id);
      if (!op) return { ok: false, err: '你未佔領該據點' };
      const returning = cloneTroops(op.garrison);
      op.ownerId = null;
      op.garrison = { infantry: 6, cavalry: 2, archer: 5, siege: 0 };
      launchReturnMarch(state, p, op.x, op.y, returning, 0, 0);
      return { ok: true, sfx: 'ui_click' };
    }

    default:
      return { ok: false, err: '未知指令' };
  }
}

// ============================================================
// AI LORD BRAIN
// ============================================================
function tickAiLord(state, p) {
  const rates = computeRates(state, p);
  const diff = state.settings.aiDifficulty || 'normal';

  // 1. Emergency anti-starvation (buy food or build farm)
  if ((p.food < 80 || rates.netFood < -2) && p.gold >= rates.grainExchangeCost) {
    applyAction(state, p.id, { type: 'buy_food' });
  }

  // 2. Heal wounded & repair damaged wall
  if (sumTroops(p.wounded) >= 8) {
    applyAction(state, p.id, { type: 'heal_wounded' });
  }
  if (p.wallHp < rates.wallMaxHp * 0.7) {
    applyAction(state, p.id, { type: 'repair_wall' });
  }

  // 3. Smart Building Priority
  if (p.buildQueue.length < (diff === 'easy' ? 1 : 2)) {
    const wantOrder = [];
    // Prioritize farm if netFood low
    if (rates.netFood < 8) {
      wantOrder.push('farm', 'farm', 'market', 'keep');
    } else if (p.aiPersonality === 'raider') {
      wantOrder.push('barracks', 'keep', 'market', 'farm', 'academy', 'hospital', 'wall', 'watchtower');
    } else if (p.aiPersonality === 'builder') {
      wantOrder.push('market', 'farm', 'keep', 'academy', 'wall', 'barracks', 'hospital', 'watchtower');
    } else {
      wantOrder.push('keep', 'market', 'farm', 'barracks', 'wall', 'hospital', 'academy', 'watchtower');
    }

    let built = false;
    for (const bType of wantOrder) {
      const candidates = p.slots
        .filter((s) => s.type === bType && s.level < MAX_BUILDING_LEVEL && !p.buildQueue.some((q) => q.slotId === s.slotId))
        .sort((a, b) => a.level - b.level);
      for (const slot of candidates) {
        if (slot.type !== 'keep' && slot.level + 1 > rates.keepLv) continue;
        const cost = getBuildingUpgradeCost(slot.type, slot.level + 1);
        if (p.gold >= cost) {
          const r = applyAction(state, p.id, { type: 'build_upgrade', slotId: slot.slotId });
          if (r.ok) {
            built = true;
            break;
          }
        }
      }
      if (built) break;
    }
  }

  // 4. Academy Research
  if (!p.researchQueue && rates.academyLv >= 1 && p.gold >= 160) {
    const techOrder = ['granary', 'taxation', 'metallurgy', 'fortification', 'logistics', 'espionage'];
    for (const tid of techOrder) {
      const cur = p.techs[tid] || 0;
      if (cur < TECHS[tid].maxLevel && rates.academyLv >= TECHS[tid].reqAcademy[cur] && p.gold >= TECHS[tid].costs[cur]) {
        applyAction(state, p.id, { type: 'start_research', techId: tid });
        break;
      }
    }
  }

  // 5. Train balanced army (only when food economy can support it)
  if (p.trainQueue.length < 2 && rates.netFood > -1 && p.gold >= 110) {
    const batch = diff === 'brutal' ? 12 : diff === 'easy' ? 5 : 8;
    const minType = ['infantry', 'archer', 'cavalry'].sort((a, b) => p.troops[a] - p.troops[b])[0];
    if (rates.barracksLv >= 2 && p.troops.siege < 5 && p.gold >= 180) {
      applyAction(state, p.id, { type: 'train_troops', troopId: 'siege', count: 2 });
    } else {
      applyAction(state, p.id, { type: 'train_troops', troopId: minType, count: batch });
    }
  }

  // 6. Military & Map Actions (capture outposts, contest wonder, raid neighbors)
  const homeTotal = sumTroops(p.troops);
  const minArmy = diff === 'brutal' ? 28 : diff === 'easy' ? 46 : 36;
  if (homeTotal < minArmy || getActiveMarches(state, p.id).length >= rates.marchSlots) return;

  const sendPortion = (ratio) => ({
    infantry: Math.floor(p.troops.infantry * ratio),
    cavalry: Math.floor(p.troops.cavalry * ratio),
    archer: Math.floor(p.troops.archer * ratio),
    siege: Math.floor(p.troops.siege * ratio),
  });

  // 6a. Contest unlocked Central Wonder if strong enough
  if (state.wonder.enabled && state.wonder.unlocked && state.wonder.ownerId !== p.id && homeTotal >= 75) {
    const holder = state.wonder.ownerId ? state.players[state.wonder.ownerId] : null;
    if (!holder || !isAllied(p, holder)) {
      const wonderDef = sumTroops(state.wonder.garrison);
      if (homeTotal * 0.78 > wonderDef * 0.92) {
        applyAction(state, p.id, {
          type: 'march_attack',
          targetX: state.wonder.x,
          targetY: state.wonder.y,
          troops: sendPortion(0.76),
        });
        return;
      }
    }
  }

  // 6b. Capture nearest neutral or weak resource outpost (cap 3 per AI)
  const myOutposts = state.outposts.filter((o) => o.ownerId === p.id).length;
  if (myOutposts < 3) {
    const nearOp = state.outposts
      .filter((o) => o.ownerId === null)
      .sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0];
    if (nearOp && Math.hypot(nearOp.x - p.x, nearOp.y - p.y) < 12 && homeTotal > sumTroops(nearOp.garrison) * 1.35) {
      applyAction(state, p.id, {
        type: 'march_attack',
        targetX: nearOp.x,
        targetY: nearOp.y,
        troops: sendPortion(0.55),
      });
      return;
    }
  }

  // 6c. Raid a nearby unshielded enemy castle
  if (state.elapsedSec > state.settings.shieldSec + 15) {
    const myPow = calcPower(p);
    const enemies = state.playerOrder
      .map((id) => state.players[id])
      .filter((e) => e.alive && e.id !== p.id && !isAllied(p, e) && e.shieldUntil <= state.elapsedSec && (p.allyCooldowns[e.id] || 0) <= state.elapsedSec)
      .sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y));

    const target = enemies.find((e) => {
      const ePow = calcPower(e);
      const mult = diff === 'brutal' ? 1.05 : 1.22;
      return myPow >= ePow * mult || (p.aiPersonality === 'raider' && myPow >= ePow * 0.95);
    });
    if (target && homeTotal >= (diff === 'brutal' ? 42 : 55)) {
      applyAction(state, p.id, {
        type: 'march_attack',
        targetX: target.x,
        targetY: target.y,
        troops: sendPortion(0.68),
      });
    }
  }
}

// ============================================================
// FOG-OF-WAR & COMPACT CLIENT SNAPSHOT BUILDER
// ============================================================
export function buildPlayerView(state, viewerId) {
  const me = state.players[viewerId];
  const myRates = me ? computeRates(state, me) : null;
  const myWatchLv = me ? getMaxBuildingLevel(me, 'watchtower') : 0;

  const mapPlayers = state.playerOrder.map((pid) => {
    const p = state.players[pid];
    const keepLv = getMaxBuildingLevel(p, 'keep');
    return {
      id: p.id,
      name: p.name,
      isAi: p.isAi,
      color: p.color,
      x: p.x,
      y: p.y,
      alive: p.alive,
      keepLv,
      castleHp: Math.round(p.castleHp),
      castleMaxHp: p.castleMaxHp,
      shieldLeft: Math.max(0, Math.ceil(p.shieldUntil - state.elapsedSec)),
      power: calcPower(p),
      allies: p.allies,
    };
  });

  // Marches visible on world map (hide exact enemy troop counts unless watchtower >= 3)
  const marches = state.marches.map((m) => {
    const isMine = m.ownerId === viewerId;
    const isAllyMarch = me && me.allies.includes(m.ownerId);
    const isTargetingMe = m.targetType === 'castle' && m.targetId === viewerId;
    const canSeeDetails = isMine || isAllyMarch || (isTargetingMe && myWatchLv >= 3);
    const canSeeCount = canSeeDetails || (isTargetingMe && myWatchLv >= 2);
    return {
      id: m.id,
      ownerId: m.ownerId,
      ownerName: m.ownerName,
      ownerColor: m.ownerColor,
      kind: m.kind,
      targetType: m.targetType,
      targetId: m.targetId,
      targetName: m.targetName,
      fromX: m.fromX,
      fromY: m.fromY,
      toX: m.toX,
      toY: m.toY,
      startedAt: m.startedAt,
      arriveAt: m.arriveAt,
      troops: canSeeDetails ? m.troops : null,
      troopCount: canSeeCount && m.troops ? sumTroops(m.troops) : null,
    };
  });

  // Filter private chats relevant to viewerId
  const pmThreads = {};
  for (const [key, msgs] of Object.entries(state.privateChats)) {
    const [a, b] = key.split('|');
    if (a === viewerId || b === viewerId) {
      const peerId = a === viewerId ? b : a;
      pmThreads[peerId] = msgs.slice(-25);
    }
  }

  // Filter events for viewer
  const recentEvents = state.eventsLog
    .filter((ev) => ev.scope === 'all' || ev.targetId === viewerId)
    .slice(-12);

  return {
    seed: state.seed,
    mapSize: state.mapSize,
    status: state.status,
    elapsedSec: state.elapsedSec,
    settings: state.settings,
    me: me
      ? {
          ...me,
          gold: Math.floor(me.gold),
          food: Math.floor(me.food),
          wallHp: Math.round(me.wallHp),
          castleHp: Math.round(me.castleHp),
          rates: myRates,
        }
      : null,
    players: mapPlayers,
    outposts: state.outposts.map((o) => ({
      id: o.id,
      kind: o.kind,
      name: o.name,
      tier: o.tier,
      x: o.x,
      y: o.y,
      yieldPerSec: o.yieldPerSec,
      ownerId: o.ownerId,
      garrisonCount: sumTroops(o.garrison),
      garrison: o.ownerId === viewerId ? o.garrison : null,
    })),
    wonder: {
      enabled: state.wonder.enabled,
      x: state.wonder.x,
      y: state.wonder.y,
      name: state.wonder.name,
      unlocked: state.wonder.unlocked,
      unlockLeft: Math.max(0, Math.ceil(state.wonder.unlockAt - state.elapsedSec)),
      ownerId: state.wonder.ownerId,
      holdSec: Math.floor(state.wonder.holdSec),
      holdTargetSec: state.wonder.holdTargetSec,
      garrisonCount: sumTroops(state.wonder.garrison),
    },
    marches,
    worldChat: state.worldChat.slice(-30),
    allyChat: (state.allyChats[viewerId] || []).slice(-30),
    pmThreads,
    recentEvents,
    winner: state.winner,
  };
}
