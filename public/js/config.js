// Kingdom Wars — Shared Game Configuration & Balance Constants
export const APP_VERSION = '20261229-5';

export const MAP_DEFAULT_SIZE = 32;
export const MAX_ROOM_PLAYERS = 100;
export const MAX_BUILDING_LEVEL = 5;
export const MAX_CONCURRENT_BUILDS = 2;

export const PLAYER_COLORS = [
  '#a63a30', '#2f5d8f', '#2f7250', '#a67428', '#6f4287',
  '#a35430', '#2b7078', '#8a375c', '#5e7830', '#4d598a',
  '#b06040', '#3d786c', '#7d5036', '#706c2c', '#914141',
  '#336075', '#5e4d85', '#8a6030', '#417044', '#783b52',
];

export const AI_LORD_NAMES = [
  '獅心領主・阿爾文', '鐵壁伯爵・羅蘭', '紅隼公爵・卡斯帕', '金麥男爵・奧托',
  '北境守護・赫克托', '黑鷹騎士・瓦倫丁', '銀盾侯爵・加文', '烈焰將軍・馬庫斯',
  '灰狼領主・西格蒙', '聖城執政・路德維希', '長弓統帥・艾德蒙', '石堡領主・布魯諾',
  '霜原公爵・阿斯特', '金獅大公・費迪南', '寒鐵騎士・康拉德', '翡翠女爵・伊莎貝拉',
  '赤矛督軍・達里奧', '古銅侯爵・塞巴斯', '風谷領主・雷納德', '王冠護衛・巴爾杜因',
  '橡木男爵・戈弗雷', '海灣伯爵・洛倫佐', '晨星女爵・克萊兒', '蒼穹騎士・特里斯坦',
  '鐵砧領主・烏爾里希', '荊棘女爵・瑪蒂爾達', '高地統帥・鄧肯', '黑石伯爵・莫德雷德',
  '金穗領主・亨利克', '雷霆騎士・齊格飛', '白塔學者・阿貝拉爾', '山岳領主・托爾金',
];

export const BUILDINGS = {
  keep: {
    id: 'keep',
    name: '主堡',
    hallTitle: '皇家王座大殿',
    hallBg: 'assets/bg/hall_throne.webp',
    desc: '王國核心，決定其他建築等級上限、出征佇列與基礎稅收。',
    img: 'assets/buildings/keep.webp',
    baseCost: 140,
    costScale: 1.75,
    baseTime: 10,
    timeScale: 1.55,
    goldPerSec: [0, 6, 11, 18, 28, 42],
    marchSlots: [1, 1, 2, 2, 3, 3],
    maxHp: [100, 100, 120, 145, 175, 210],
  },
  market: {
    id: 'market',
    name: '市集',
    hallTitle: '皇家商會與糧市',
    hallBg: 'assets/bg/hall_guild.webp',
    desc: '繁榮商貿持續產出金幣，並提供以金幣緊急購糧的糧市管道。',
    img: 'assets/buildings/market.webp',
    baseCost: 70,
    costScale: 1.65,
    baseTime: 7,
    timeScale: 1.5,
    goldPerSec: [0, 7, 13, 21, 32, 46],
  },
  farm: {
    id: 'farm',
    name: '農田',
    hallTitle: '王國農政與糧倉署',
    hallBg: 'assets/bg/hall_guild.webp',
    desc: '耕作小麥持續產出糧食並擴充糧倉上限，避免大軍缺糧饑荒。',
    img: 'assets/buildings/farm.webp',
    baseCost: 65,
    costScale: 1.62,
    baseTime: 7,
    timeScale: 1.48,
    foodPerSec: [0, 9, 17, 27, 41, 60],
    foodCap: [0, 500, 900, 1450, 2200, 3200],
  },
  barracks: {
    id: 'barracks',
    name: '兵營',
    hallTitle: '皇家校場與軍械庫',
    hallBg: 'assets/bg/hall_armory.webp',
    desc: '訓練步兵、騎兵、弓兵與攻城衝車。3 級解鎖精銳兵階，5 級解鎖皇家近衛。',
    img: 'assets/buildings/barracks.webp',
    baseCost: 95,
    costScale: 1.7,
    baseTime: 8,
    timeScale: 1.52,
    trainSpeedBonus: [1, 1.0, 1.18, 1.38, 1.6, 1.85],
    tierMult: [1, 1.0, 1.08, 1.28, 1.4, 1.62],
    tierLabel: ['未建', 'T1 民兵', 'T1 熟練', 'T2 精銳', 'T2 百戰', 'T3 皇家近衛'],
  },
  wall: {
    id: 'wall',
    name: '城牆與箭塔',
    hallTitle: '城防司令部與箭樓',
    hallBg: 'assets/bg/hall_armory.webp',
    desc: '大幅強化守城防禦並向來犯敵軍施放箭雨；受損後可耗費金幣修繕。',
    img: 'assets/buildings/wall.webp',
    baseCost: 90,
    costScale: 1.68,
    baseTime: 8,
    timeScale: 1.5,
    wallHp: [0, 260, 520, 920, 1480, 2250],
    defenseBonus: [0, 0.14, 0.26, 0.40, 0.56, 0.75],
    towerVolley: [0, 45, 95, 170, 275, 420],
  },
  hospital: {
    id: 'hospital',
    name: '醫療帳篷',
    hallTitle: '戰地皇家醫館',
    hallBg: 'assets/bg/hall_guild.webp',
    desc: '將戰敗陣亡士兵轉為可低價救治的傷兵，迅速重組軍團再戰。',
    img: 'assets/buildings/hospital.webp',
    baseCost: 85,
    costScale: 1.65,
    baseTime: 8,
    timeScale: 1.48,
    capacity: [0, 35, 75, 130, 210, 320],
    saveRate: [0, 0.35, 0.45, 0.55, 0.65, 0.75],
  },
  academy: {
    id: 'academy',
    name: '戰爭學院',
    hallTitle: '皇家戰爭學院與星象塔',
    hallBg: 'assets/bg/hall_library.webp',
    desc: '研發內政、軍事與兵法科技，單局內塑造專屬戰略流派。',
    img: 'assets/buildings/academy.webp',
    baseCost: 110,
    costScale: 1.72,
    baseTime: 9,
    timeScale: 1.52,
    researchSpeed: [1, 1.0, 1.2, 1.45, 1.75, 2.1],
  },
  watchtower: {
    id: 'watchtower',
    name: '瞭望塔',
    hallTitle: '北境烽火台與諜報閣',
    hallBg: 'assets/bg/hall_throne.webp',
    desc: '提前預警敵軍來襲並看穿來襲規模，同時提升我方斥候偵察深度。',
    img: 'assets/buildings/watchtower.webp',
    baseCost: 80,
    costScale: 1.62,
    baseTime: 7,
    timeScale: 1.45,
    scoutLevel: [0, 1, 2, 3, 4, 5],
  },
};

export const CASTLE_SLOTS = [
  { slotId: 0, type: 'keep', label: '中央主堡', x: 61.5, y: 20.5, startLevel: 1, builtInArt: true },
  { slotId: 1, type: 'wall', label: '南門城牆', x: 28.0, y: 77.5, startLevel: 1, builtInArt: true },
  { slotId: 2, type: 'barracks', label: '西側兵營', x: 36.8, y: 44.5, startLevel: 1, builtInArt: false },
  { slotId: 3, type: 'watchtower', label: '北瞭望塔', x: 43.2, y: 27.5, startLevel: 1, builtInArt: false },
  { slotId: 4, type: 'academy', label: '戰爭學院', x: 77.2, y: 36.2, startLevel: 0, builtInArt: false },
  { slotId: 5, type: 'hospital', label: '醫療帳篷', x: 68.5, y: 51.2, startLevel: 0, builtInArt: false },
  { slotId: 6, type: 'market', label: '東區市集', x: 49.5, y: 60.0, startLevel: 1, builtInArt: false },
  { slotId: 7, type: 'market', label: '西市商坊', x: 59.8, y: 59.6, startLevel: 0, builtInArt: false },
  { slotId: 8, type: 'market', label: '皇家稅坊', x: 23.2, y: 51.5, startLevel: 0, builtInArt: false },
  { slotId: 9, type: 'farm', label: '南郊農田', x: 43.2, y: 74.5, startLevel: 1, builtInArt: false },
  { slotId: 10, type: 'farm', label: '溪畔麥田', x: 55.2, y: 76.2, startLevel: 0, builtInArt: false },
  { slotId: 11, type: 'farm', label: '北坡良田', x: 67.8, y: 74.0, startLevel: 0, builtInArt: false },
];

export const TROOPS = {
  infantry: {
    id: 'infantry',
    name: '重盾步兵',
    short: '步兵',
    icon: 'assets/icons/infantry.webp',
    costGold: 12,
    trainSec: 1.8,
    upkeepFood: 0.16,
    atk: 11,
    def: 15,
    hp: 26,
    speed: 1.25,
    load: 18,
    counters: 'archer',
    counterMult: 1.38,
    roleDesc: '克制弓兵・堅實前排與攻防平衡',
  },
  cavalry: {
    id: 'cavalry',
    name: '重甲騎士',
    short: '騎兵',
    icon: 'assets/icons/cavalry.webp',
    costGold: 18,
    trainSec: 2.3,
    upkeepFood: 0.24,
    atk: 16,
    def: 11,
    hp: 24,
    speed: 2.05,
    load: 26,
    counters: 'infantry',
    counterMult: 1.38,
    roleDesc: '克制步兵・極速奔襲與高額掠奪',
  },
  archer: {
    id: 'archer',
    name: '長弓手',
    short: '弓兵',
    icon: 'assets/icons/archer.webp',
    costGold: 14,
    trainSec: 2.0,
    upkeepFood: 0.14,
    atk: 15,
    def: 9,
    hp: 19,
    speed: 1.35,
    load: 14,
    counters: 'cavalry',
    counterMult: 1.38,
    defendCastleBonus: 1.22,
    roleDesc: '克制騎兵・守城輸出加成 +22%',
  },
  siege: {
    id: 'siege',
    name: '攻城衝車',
    short: '衝車',
    icon: 'assets/icons/siege.webp',
    costGold: 34,
    trainSec: 3.8,
    upkeepFood: 0.28,
    atk: 19,
    def: 9,
    hp: 34,
    speed: 0.88,
    load: 36,
    counters: null,
    wallDmgMult: 2.8,
    roleDesc: '專精破牆與重創敵方主城耐久',
  },
};

export const TROOP_IDS = ['infantry', 'cavalry', 'archer', 'siege'];

export const TECHS = {
  taxation: {
    id: 'taxation',
    branch: '內政',
    name: '王室稅法',
    desc: '所有金幣稅收與資源點產出每級 +18%',
    maxLevel: 3,
    costs: [120, 260, 480],
    times: [12, 20, 30],
    reqAcademy: [1, 2, 4],
  },
  granary: {
    id: 'granary',
    branch: '內政',
    name: '精耕糧儲',
    desc: '農田產糧每級 +18%，軍隊耗糧每級 -10%',
    maxLevel: 3,
    costs: [110, 240, 440],
    times: [12, 20, 30],
    reqAcademy: [1, 2, 4],
  },
  metallurgy: {
    id: 'metallurgy',
    branch: '軍事',
    name: '鍛鐵軍械',
    desc: '全兵種攻擊力每級 +14%',
    maxLevel: 3,
    costs: [140, 300, 540],
    times: [14, 22, 32],
    reqAcademy: [1, 3, 4],
  },
  fortification: {
    id: 'fortification',
    branch: '軍事',
    name: '堅壁築城',
    desc: '全兵種防禦與城牆強度每級 +14%',
    maxLevel: 3,
    costs: [135, 290, 520],
    times: [14, 22, 32],
    reqAcademy: [1, 3, 4],
  },
  logistics: {
    id: 'logistics',
    branch: '兵法',
    name: '疾行輜重',
    desc: '部隊行軍速度每級 +16%，掠奪負重 +20%',
    maxLevel: 3,
    costs: [125, 265, 490],
    times: [12, 20, 28],
    reqAcademy: [1, 2, 4],
  },
  espionage: {
    id: 'espionage',
    branch: '兵法',
    name: '暗影諜報',
    desc: '偵察情報層級 +1，並反制敵方窺探我城兵力',
    maxLevel: 3,
    costs: [115, 245, 450],
    times: [11, 18, 26],
    reqAcademy: [1, 2, 3],
  },
};

export const TECH_IDS = Object.keys(TECHS);

export const DEFAULT_ROOM_SETTINGS = {
  maxPlayers: 10,
  mapSize: 32,
  speedMult: 1.5,        // Brisk session pace by default
  durationMin: 25,       // 0 = unlimited until annihilation / wonder
  shieldSec: 120,        // Opening peace shield
  maxAllySize: 2,        // Max members in an alliance (1 = no allies)
  wonderEnabled: true,
  wonderUnlockSec: 360,  // Scaled by speedMult in engine
  wonderHoldSec: 150,    // Scaled by speedMult in engine
  fillAi: true,
  aiDifficulty: 'normal', // easy | normal | brutal
};

export function getBuildingUpgradeCost(type, nextLevel) {
  const b = BUILDINGS[type];
  return Math.round(b.baseCost * Math.pow(b.costScale, nextLevel - 1));
}

export function getBuildingUpgradeTime(type, nextLevel, speedMult = 1) {
  const b = BUILDINGS[type];
  return Math.max(3, Math.round((b.baseTime * Math.pow(b.timeScale, nextLevel - 1)) / speedMult));
}

export function getDefaultAllyLimit(maxPlayers) {
  if (maxPlayers <= 2) return 1;
  if (maxPlayers <= 10) return 2;
  if (maxPlayers <= 25) return 3;
  return 5;
}

export function calcPower(player) {
  let p = 0;
  for (const s of player.slots) p += s.level * 120;
  for (const tid of TECH_IDS) p += (player.techs[tid] || 0) * 260;
  const tier = BUILDINGS.barracks.tierMult[getMaxBuildingLevel(player, 'barracks')] || 1;
  for (const tr of TROOP_IDS) {
    const cnt = (player.troops[tr] || 0);
    p += Math.round(cnt * (TROOPS[tr].atk + TROOPS[tr].def) * 0.8 * tier);
  }
  return Math.round(p);
}

export function getMaxBuildingLevel(player, type) {
  let m = 0;
  for (const s of player.slots) {
    if (s.type === type && s.level > m) m = s.level;
  }
  return m;
}
