// Kingdom Wars — Main Client Controller (Lobby, Ready Room, Solo Engine, Multiplayer WS, Castle & World UI)

import {
  APP_VERSION,
  BUILDINGS,
  CASTLE_SLOTS,
  TROOPS,
  TROOP_IDS,
  TECHS,
  TECH_IDS,
  MAX_BUILDING_LEVEL,
  DEFAULT_ROOM_SETTINGS,
  PLAYER_COLORS,
  AI_LORD_NAMES,
  getBuildingUpgradeCost,
  getBuildingUpgradeTime,
  getDefaultAllyLimit,
} from './config.js?v=20261229-2';
import {
  createMatchState,
  tickMatch,
  applyAction,
  buildPlayerView,
  canAttackPlayer,
} from './gameCore.js?v=20261229-2';
import { audio } from './audio.js?v=20261229-2';
import { WorldMapRenderer } from './worldMap.js?v=20261229-2';

// ==================== STATE & STORAGE ====================
function getOrCreatePlayerId() {
  let id = localStorage.getItem('kw_player_id');
  if (!id) {
    id = 'u_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
    localStorage.setItem('kw_player_id', id);
  }
  return id;
}

const client = {
  playerId: getOrCreatePlayerId(),
  playerName: localStorage.getItem('kw_player_name') || '',
  lowPower: localStorage.getItem('kw_low_power') === '1',

  // Session state
  sessionType: null, // 'solo' | 'quick' | 'private'
  roomCode: null,
  ws: null,
  reconnectTimer: null,
  pingTimer: null,
  roomState: null,

  // Solo local runner
  soloSettings: null,
  soloMatch: null,
  soloTimer: null,

  // Active match view snapshot
  matchView: null,
  activeView: 'castle', // 'castle' | 'world' (default castle!)
  selectedSlotId: null,
  selectedTile: null, // { x, y }
  seenEventIds: new Set(),
  shownEndgame: false,

  // Chat / diplomacy state
  activeChatTab: 'world', // 'world' | 'ally' | 'pm' | 'allies'
  activePmPeerId: null,
  unreadPmCount: 0,
  lastPmTotal: 0,

  // Renderer
  worldMap: null,
  rafId: null,
};

// ==================== DOM HELPERS ====================
const $ = (id) => document.getElementById(id);

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtClock(sec) {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function showToast(msg, isError = false) {
  const stack = $('toast-stack');
  const el = document.createElement('div');
  el.className = `toast-item${isError ? ' error' : ''}`;
  el.textContent = msg;
  stack.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity 0.3s ease';
    setTimeout(() => el.remove(), 320);
  }, 2900);
}

function showScreen(name) {
  for (const id of ['screen-lobby', 'screen-room', 'screen-game']) {
    $(id).classList.toggle('active', id === `screen-${name}`);
  }
  if (name === 'lobby') audio.setScene('lobby');
  else if (name === 'game') audio.setScene(client.activeView === 'world' ? 'world' : 'castle');
}

// ==================== MODAL SYSTEM ====================
let modalClosable = true;
function openModal(title, htmlContent, opts = {}) {
  modalClosable = opts.closable !== false;
  $('modal-title').textContent = title;
  $('modal-body').innerHTML = htmlContent;
  $('btn-modal-close').classList.toggle('hidden', !modalClosable);
  $('modal-overlay').classList.remove('hidden');
}

function closeModal() {
  if (!modalClosable) return;
  $('modal-overlay').classList.add('hidden');
  $('modal-body').innerHTML = '';
}

$('btn-modal-close').addEventListener('click', () => {
  audio.play('ui_click');
  closeModal();
});
$('modal-overlay').addEventListener('click', (e) => {
  if (e.target === $('modal-overlay') && modalClosable) {
    audio.play('ui_click');
    closeModal();
  }
});

// ==================== FIRST-TIME NICKNAME & LOBBY ====================
function promptNickname(forced = false) {
  openModal(
    forced ? '領主冊封・首次踏入大陸' : '修改領主暱稱',
    `
      <p style="margin:0;font-size:14px;color:var(--ink-muted);line-height:1.5;">
        請為你的王國刻下尊號，此名將顯示於大廳準備間、32×32 世界地圖城池與外交戰報之中。
      </p>
      <input id="inp-nickname" class="text-input" maxlength="14" placeholder="例如：獅心阿爾文" value="${esc(client.playerName)}" />
      <button id="btn-save-nick" class="action-btn action-btn-gold" style="width:100%;">印璽確認・進入大廳</button>
    `,
    { closable: !forced }
  );

  const inp = $('inp-nickname');
  setTimeout(() => inp?.focus(), 60);
  const submit = () => {
    const val = (inp.value || '').trim().slice(0, 14);
    if (val.length < 1) {
      showToast('請輸入至少 1 個字的領主暱稱', true);
      return;
    }
    client.playerName = val;
    localStorage.setItem('kw_player_name', val);
    $('lobby-player-name').textContent = val;
    modalClosable = true;
    closeModal();
    audio.play('seal');
    showToast(`歡迎蒞臨大陸，${val}！`);
  };
  $('btn-save-nick').addEventListener('click', submit);
  inp.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') submit();
  });
}

function updateAudioIcons() {
  const src = audio.muted ? 'assets/icons/mute.svg' : 'assets/icons/sound.svg';
  const ico1 = $('lobby-audio-ico');
  if (ico1) ico1.src = src;
  const btn2 = $('btn-game-settings')?.querySelector('img');
  if (btn2) btn2.src = src;
}

function openSettingsModal() {
  audio.play('ui_click');
  openModal(
    '音效與低性能設定',
    `
      <div class="setting-row">
        <div>
          <div class="setting-label">靜音開關</div>
          <div class="setting-sub">關閉所有多層次音效與環境音</div>
        </div>
        <button id="set-mute-btn" class="wood-btn">${audio.muted ? '目前靜音（點擊開啟）' : '音效開啟（點擊靜音）'}</button>
      </div>
      <div class="march-slider-row">
        <div class="march-slider-top"><span>總音量</span><span id="lbl-vol-master">${Math.round(audio.masterVol * 100)}%</span></div>
        <input id="rng-vol-master" type="range" min="0" max="100" value="${Math.round(audio.masterVol * 100)}" />
      </div>
      <div class="march-slider-row">
        <div class="march-slider-top"><span>號角／戰鬥／建造音效</span><span id="lbl-vol-sfx">${Math.round(audio.sfxVol * 100)}%</span></div>
        <input id="rng-vol-sfx" type="range" min="0" max="100" value="${Math.round(audio.sfxVol * 100)}" />
      </div>
      <div class="march-slider-row">
        <div class="march-slider-top"><span>城內與原野環境音</span><span id="lbl-vol-amb">${Math.round(audio.ambVol * 100)}%</span></div>
        <input id="rng-vol-amb" type="range" min="0" max="100" value="${Math.round(audio.ambVol * 100)}" />
      </div>
      <div class="setting-row">
        <div>
          <div class="setting-label">低性能／弱網節電模式</div>
          <div class="setting-sub">降低地圖重繪頻率與解析度倍率，老舊手機更順暢</div>
        </div>
        <label style="display:flex;align-items:center;gap:6px;font-weight:700;">
          <input id="chk-low-power" type="checkbox" ${client.lowPower ? 'checked' : ''} /> 啟用
        </label>
      </div>
      ${
        client.matchView
          ? `<button id="btn-quit-match" class="action-btn action-btn-crimson" style="width:100%;margin-top:6px;">退出本場戰局・返回大廳</button>`
          : ''
      }
    `
  );

  $('set-mute-btn').addEventListener('click', () => {
    audio.setMuted(!audio.muted);
    updateAudioIcons();
    $('set-mute-btn').textContent = audio.muted ? '目前靜音（點擊開啟）' : '音效開啟（點擊靜音）';
    if (!audio.muted) audio.play('coins');
  });
  $('rng-vol-master').addEventListener('input', (e) => {
    const v = Number(e.target.value) / 100;
    $('lbl-vol-master').textContent = `${e.target.value}%`;
    audio.setVolumes({ master: v });
  });
  $('rng-vol-sfx').addEventListener('input', (e) => {
    const v = Number(e.target.value) / 100;
    $('lbl-vol-sfx').textContent = `${e.target.value}%`;
    audio.setVolumes({ sfx: v });
  });
  $('rng-vol-amb').addEventListener('input', (e) => {
    const v = Number(e.target.value) / 100;
    $('lbl-vol-amb').textContent = `${e.target.value}%`;
    audio.setVolumes({ amb: v });
  });
  $('chk-low-power').addEventListener('change', (e) => {
    client.lowPower = e.target.checked;
    localStorage.setItem('kw_low_power', client.lowPower ? '1' : '0');
    client.worldMap?.setLowPower(client.lowPower);
    showToast(client.lowPower ? '已啟用低性能節電模式' : '已切換為標準畫質');
  });
  $('btn-quit-match')?.addEventListener('click', () => {
    closeModal();
    leaveEverythingToLobby();
  });
}

// Lobby live server stats polling
async function refreshLobbyStats() {
  try {
    const res = await fetch('/api/stats', { cache: 'no-store' });
    if (!res.ok) return;
    const data = await res.json();
    if (data.ok) {
      $('lobby-live-stats').textContent = `戰局進行中 ${data.activeMatches} ｜ 配對中 ${data.waitingQuick}`;
    }
  } catch {
    $('lobby-live-stats').textContent = '單人離線模式可用';
  }
}

// ==================== LOBBY FLOW MODALS ====================
function openSizePickerModal(mode) {
  audio.play('ui_click');
  const title = mode === 'quick' ? '快速匹配・選擇場次規模' : '單人戰役・選擇場次規模';
  openModal(
    title,
    `
      <p style="margin:0;font-size:13px;color:var(--ink-muted);">
        ${
          mode === 'quick'
            ? '進入對應人數的準備間，若準備間已滿將自動分配至全新獨立準備間。'
            : '與多位智慧 AI 諸侯同場競逐王座，完全於本機運算，弱網離線皆可流暢開戰。'
        }
      </p>
      <div class="choice-grid">
        <button class="choice-tile" data-size="2">
          <img src="assets/icons/swords.svg" class="ico-md" alt="" />
          <strong>2人場</strong>
          <span>雙雄對決・無同盟</span>
        </button>
        <button class="choice-tile" data-size="10">
          <img src="assets/icons/castle.svg" class="ico-md" alt="" />
          <strong>10人場</strong>
          <span>諸侯混戰・雙人盟</span>
        </button>
        <button class="choice-tile" data-size="20">
          <img src="assets/icons/crown.svg" class="ico-md" alt="" />
          <strong>20人場</strong>
          <span>大陸史詩・三人盟</span>
        </button>
      </div>
    `
  );
  $('modal-body').querySelectorAll('.choice-tile').forEach((btn) => {
    btn.addEventListener('click', () => {
      const size = Number(btn.dataset.size);
      closeModal();
      audio.play('seal');
      if (mode === 'quick') startQuickMatch(size);
      else enterSoloReadyRoom(size);
    });
  });
}

function openRoomModeModal() {
  audio.play('ui_click');
  openModal(
    '房間對戰・選擇方式',
    `
      <div class="choice-grid-2">
        <button id="btn-pick-create" class="choice-tile">
          <img src="assets/icons/crown.svg" class="ico-md" alt="" />
          <strong>創建房間</strong>
          <span>成為房主・最高可設 100 人場與自訂房規</span>
        </button>
        <button id="btn-pick-join" class="choice-tile">
          <img src="assets/icons/scroll.svg" class="ico-md" alt="" />
          <strong>加入房間</strong>
          <span>輸入 6 位房間碼・以房員身分參戰</span>
        </button>
      </div>
    `
  );
  $('btn-pick-create').addEventListener('click', () => {
    closeModal();
    createPrivateRoom();
  });
  $('btn-pick-join').addEventListener('click', () => {
    openJoinCodeModal();
  });
}

function openJoinCodeModal() {
  audio.play('ui_click');
  openModal(
    '加入房間・輸入 6 位房間碼',
    `
      <p style="margin:0;font-size:13px;color:var(--ink-muted);">請輸入房主提供的 6 位英數房間碼：</p>
      <input id="inp-room-code" class="text-input code-input" maxlength="6" placeholder="A7K9M2" autocomplete="off" />
      <button id="btn-confirm-join" class="action-btn action-btn-gold" style="width:100%;">前往準備間</button>
    `
  );
  const inp = $('inp-room-code');
  setTimeout(() => inp?.focus(), 60);
  const go = async () => {
    const code = (inp.value || '').trim().toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(code)) {
      showToast('房間碼必須為 6 位英數字', true);
      return;
    }
    try {
      const res = await fetch(`/api/rooms/check/${code}`, { cache: 'no-store' });
      const data = await res.json();
      if (!data.ok) {
        showToast(data.err || '無法加入該房間', true);
        return;
      }
      closeModal();
      audio.play('seal');
      connectMultiplayerRoom(code, 'private');
    } catch {
      showToast('連線大廳失敗，請檢查網路狀態', true);
    }
  };
  $('btn-confirm-join').addEventListener('click', go);
  inp.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') go();
  });
}

// ==================== MULTIPLAYER NETWORKING ====================
async function startQuickMatch(size) {
  try {
    showToast(`正在配對 ${size} 人場準備間...`);
    const res = await fetch('/api/quickmatch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ size, playerId: client.playerId, name: client.playerName }),
    });
    const data = await res.json();
    if (!data.ok) {
      showToast(data.err || '配對失敗', true);
      return;
    }
    connectMultiplayerRoom(data.roomCode, 'quick');
  } catch {
    showToast('無法連線至配對伺服器，可先嘗試單人戰役', true);
  }
}

async function createPrivateRoom() {
  try {
    showToast('正在開闢私人王國房間...');
    const res = await fetch('/api/rooms/create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        playerId: client.playerId,
        name: client.playerName,
        settings: { ...DEFAULT_ROOM_SETTINGS, maxPlayers: 10 },
      }),
    });
    const data = await res.json();
    if (!data.ok) {
      showToast(data.err || '創建房間失敗', true);
      return;
    }
    audio.play('seal');
    connectMultiplayerRoom(data.roomCode, 'private');
  } catch {
    showToast('無法連線至房間伺服器', true);
  }
}

function connectMultiplayerRoom(code, sessionType) {
  cleanupConnections();
  client.sessionType = sessionType;
  client.roomCode = code;
  client.seenEventIds.clear();
  client.shownEndgame = false;

  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const qs = new URLSearchParams({ playerId: client.playerId, name: client.playerName });
  const wsUrl = `${proto}//${location.host}/ws/room/${code}?${qs.toString()}`;

  const ws = new WebSocket(wsUrl);
  client.ws = ws;

  ws.addEventListener('open', () => {
    if (client.pingTimer) clearInterval(client.pingTimer);
    client.pingTimer = setInterval(() => {
      if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'ping' }));
    }, 20000);
  });

  ws.addEventListener('message', (evt) => {
    let msg;
    try {
      msg = JSON.parse(evt.data);
    } catch {
      return;
    }
    if (msg.type === 'room_state') {
      client.roomState = msg;
      if (msg.phase === 'waiting' || msg.phase === 'countdown') {
        showScreen('room');
        renderRoomScreen();
      }
    } else if (msg.type === 'match_state') {
      const entering = !client.matchView;
      client.matchView = msg.state;
      if (entering) {
        enterMatchUi();
      } else {
        onMatchStateUpdated();
      }
    } else if (msg.type === 'action_result') {
      if (!msg.ok && msg.err) showToast(msg.err, true);
      if (msg.ok && msg.sfx) audio.play(msg.sfx);
    } else if (msg.type === 'error') {
      showToast(msg.err || '操作失敗', true);
    } else if (msg.type === 'kicked') {
      showToast(msg.err || '已被移出房間', true);
      leaveEverythingToLobby();
    }
  });

  ws.addEventListener('close', (ev) => {
    if (client.ws !== ws) return;
    if (ev.code === 4001 || ev.code === 4000) return;
    // Auto-reconnect on weak mobile networks if still in match or room
    if (client.roomCode && client.sessionType !== 'solo') {
      showToast('連線中斷，正在嘗試自動重連...', true);
      client.reconnectTimer = setTimeout(() => {
        if (client.roomCode) connectMultiplayerRoom(client.roomCode, client.sessionType);
      }, 2200);
    }
  });
}

function sendWs(obj) {
  if (client.ws && client.ws.readyState === 1) {
    client.ws.send(JSON.stringify(obj));
  }
}

// ==================== SOLO MODE READY ROOM & LOCAL ENGINE ====================
function enterSoloReadyRoom(size) {
  cleanupConnections();
  client.sessionType = 'solo';
  client.roomCode = 'SOLO';
  client.seenEventIds.clear();
  client.shownEndgame = false;

  client.soloSettings = {
    ...DEFAULT_ROOM_SETTINGS,
    maxPlayers: size,
    mapSize: 32,
    maxAllySize: getDefaultAllyLimit(size),
    fillAi: true,
    aiDifficulty: 'normal',
  };

  client.roomState = {
    code: '單人模式',
    mode: 'solo',
    phase: 'waiting',
    countdownSec: 0,
    hostId: client.playerId,
    settings: client.soloSettings,
    members: [
      {
        id: client.playerId,
        name: client.playerName,
        color: PLAYER_COLORS[0],
        ready: true,
        isHost: true,
        connected: true,
      },
    ],
  };

  showScreen('room');
  renderRoomScreen();
}

function launchSoloMatch() {
  const s = client.soloSettings;
  const players = [
    { id: client.playerId, name: client.playerName, color: PLAYER_COLORS[0], isAi: false },
  ];
  for (let i = 1; i < s.maxPlayers; i++) {
    const base = AI_LORD_NAMES[(i - 1) % AI_LORD_NAMES.length];
    const suf = i - 1 >= AI_LORD_NAMES.length ? ` ${Math.floor((i - 1) / AI_LORD_NAMES.length) + 1}` : '';
    players.push({
      id: `ai_${i}`,
      name: `${base}${suf}`,
      color: PLAYER_COLORS[i % PLAYER_COLORS.length],
      isAi: true,
    });
  }
  client.soloMatch = createMatchState(players, s, Date.now() & 0x7fffffff);
  client.matchView = buildPlayerView(client.soloMatch, client.playerId);
  enterMatchUi();

  if (client.soloTimer) clearInterval(client.soloTimer);
  client.soloTimer = setInterval(() => {
    if (!client.soloMatch) return;
    tickMatch(client.soloMatch, 1);
    client.matchView = buildPlayerView(client.soloMatch, client.playerId);
    onMatchStateUpdated();
    if (client.soloMatch.status === 'finished') {
      clearInterval(client.soloTimer);
      client.soloTimer = null;
    }
  }, 1000);
}

// Unified Action Dispatch (works seamlessly for Solo and Multiplayer!)
function dispatchGameAction(action) {
  if (client.sessionType === 'solo') {
    if (!client.soloMatch) return;
    const res = applyAction(client.soloMatch, client.playerId, action);
    if (!res.ok && res.err) showToast(res.err, true);
    if (res.ok && res.sfx) audio.play(res.sfx);
    client.matchView = buildPlayerView(client.soloMatch, client.playerId);
    onMatchStateUpdated();
  } else {
    sendWs({ type: 'action', action });
  }
}

// ==================== READY / PRIVATE ROOM UI ====================
function renderRoomScreen() {
  const rs = client.roomState;
  if (!rs) return;
  const isHost = rs.mode === 'private' ? rs.hostId === client.playerId : rs.mode === 'solo';
  const meMember = rs.members.find((m) => m.id === client.playerId);

  $('room-title').textContent =
    rs.mode === 'quick'
      ? `快速匹配準備間（${rs.settings.maxPlayers}人場）`
      : rs.mode === 'solo'
      ? `單人戰役準備間（${rs.settings.maxPlayers}人場）`
      : '私人王國房間';

  $('room-subtitle').textContent =
    rs.mode === 'quick'
      ? '預設為未準備狀態・全員準備後自動開戰（滿房溢出者將自動分入新準備間）'
      : rs.mode === 'solo'
      ? '單機本地運算・可自由調整 AI 難度與節奏後立即開戰'
      : isHost
      ? '你是房主・可調整人數上限（最高100人）與戰局規則，點擊右下角開戰'
      : '你是房員・點擊右下角準備，等待房主號令開戰';

  // Top-right 6-digit Room Code
  const codeBox = $('room-code-box');
  if (rs.mode === 'private') {
    codeBox.classList.remove('hidden');
    $('room-code-value').textContent = rs.code;
    $('btn-copy-code').classList.remove('hidden');
  } else if (rs.mode === 'quick') {
    codeBox.classList.remove('hidden');
    $('room-code-value').textContent = rs.code;
    $('btn-copy-code').classList.remove('hidden');
  } else {
    codeBox.classList.add('hidden');
  }

  // Countdown bar
  if (rs.phase === 'countdown') {
    $('room-countdown-bar').classList.remove('hidden');
    $('room-countdown-num').textContent = rs.countdownSec;
  } else {
    $('room-countdown-bar').classList.add('hidden');
  }

  // Roster grid
  const maxP = rs.settings.maxPlayers;
  $('room-seat-counter').textContent = `${rs.members.length} / ${maxP}`;
  $('room-role-badge').textContent = rs.mode === 'solo' ? '單人領主' : rs.mode === 'quick' ? '匹配玩家' : isHost ? '房主' : '房員';

  const listEl = $('room-members-list');
  let html = '';
  for (const m of rs.members) {
    const tag = m.isHost
      ? `<span class="seat-tag tag-host">房主</span>`
      : m.ready
      ? `<span class="seat-tag tag-ready">已準備</span>`
      : `<span class="seat-tag tag-wait">未準備</span>`;
    const kickBtn =
      rs.mode === 'private' && isHost && !m.isHost
        ? `<button class="mini-train-btn" data-kick="${esc(m.id)}" style="background:var(--crimson);">移出</button>`
        : '';
    html += `
      <div class="seat-item ${m.ready || m.isHost ? 'is-ready' : ''}">
        <div class="seat-left">
          <span class="seat-crest" style="background:${esc(m.color)}"></span>
          <span class="seat-name">${esc(m.name)}${m.id === client.playerId ? '（我）' : ''}</span>
        </div>
        <div style="display:flex;align-items:center;gap:4px;">${tag}${kickBtn}</div>
      </div>
    `;
  }

  // Show empty slots (cap visible placeholders at 18 so 100-player rooms stay ultra clean)
  const emptyCnt = Math.max(0, maxP - rs.members.length);
  const showEmpty = Math.min(emptyCnt, rs.mode === 'solo' ? 9 : 14);
  for (let i = 0; i < showEmpty; i++) {
    html += `
      <div class="seat-item is-empty">
        <div class="seat-left">
          <span class="seat-crest" style="background:#8a765c"></span>
          <span class="seat-name">${rs.settings.fillAi || rs.mode === 'solo' ? 'AI 諸侯補位席' : '等待領主加入...'}</span>
        </div>
        <span class="seat-tag tag-wait">空席</span>
      </div>
    `;
  }
  if (emptyCnt > showEmpty) {
    html += `
      <div class="seat-item is-empty" style="grid-column:1 / -1;justify-content:center;">
        <span class="seat-name">其餘 ${emptyCnt - showEmpty} 個席位（${rs.settings.fillAi || rs.mode === 'solo' ? '開戰時自動以 AI 補滿' : '開放 6 位碼加入'}）</span>
      </div>
    `;
  }
  listEl.innerHTML = html;

  listEl.querySelectorAll('[data-kick]').forEach((b) => {
    b.addEventListener('click', () => {
      audio.play('ui_click');
      sendWs({ type: 'kick_player', targetId: b.dataset.kick });
    });
  });

  // Settings form
  renderRoomSettings(rs, isHost);

  // Bottom-right controls
  const btnReady = $('btn-room-ready');
  const btnStart = $('btn-room-start');
  const earlyWrap = $('quick-early-ai-wrap');

  if (rs.mode === 'solo') {
    btnReady.classList.add('hidden');
    btnStart.classList.remove('hidden');
    btnStart.textContent = '開始戰役';
    btnStart.disabled = false;
    earlyWrap.classList.add('hidden');
    $('room-status-hint').textContent = `將與 ${maxP - 1} 位 AI 諸侯展開對決`;
  } else if (rs.mode === 'private' && isHost) {
    btnReady.classList.add('hidden');
    btnStart.classList.remove('hidden');
    btnStart.textContent = rs.phase === 'countdown' ? `開戰倒數 ${rs.countdownSec}` : '開始遊戲';
    const othersNotReady = rs.members.some((m) => !m.isHost && !m.ready);
    const needMore = rs.members.length < 2 && !rs.settings.fillAi;
    btnStart.disabled = othersNotReady || needMore || rs.phase === 'countdown';
    earlyWrap.classList.add('hidden');
    $('room-status-hint').textContent = othersNotReady
      ? '等待所有房員點擊準備...'
      : needMore
      ? '至少需要 2 人，或在右側開啟「空位補 AI」'
      : '全員就緒！點擊「開始遊戲」吹響戰角';
  } else {
    btnStart.classList.add('hidden');
    btnReady.classList.remove('hidden');
    const amReady = Boolean(meMember?.ready);
    btnReady.textContent = amReady ? '取消準備' : '準備';
    btnReady.className = `action-btn ${amReady ? 'action-btn-muted' : 'action-btn-gold'}`;

    if (rs.mode === 'quick') {
      earlyWrap.classList.remove('hidden');
      $('chk-early-ai').checked = Boolean(meMember?.voteEarlyAi);
      const readyCount = rs.members.filter((m) => m.ready).length;
      const aiVoteCount = rs.members.filter((m) => m.voteEarlyAi).length;
      $('room-status-hint').textContent = `已準備 ${readyCount}/${rs.members.length} ｜ 同意提前補 AI：${aiVoteCount}/${rs.members.length}`;
    } else {
      earlyWrap.classList.add('hidden');
      $('room-status-hint').textContent = amReady ? '你已準備就緒，等待房主開局' : '請點擊右下角「準備」按鈕';
    }
  }
}

function renderRoomSettings(rs, canEdit) {
  const s = rs.settings;
  const form = $('room-settings-form');
  const editable = canEdit && rs.mode !== 'quick';

  const commit = (patch) => {
    const merged = { ...s, ...patch };
    if (merged.maxPlayers < 50) merged.mapSize = 32;
    if (merged.maxPlayers <= 2) merged.maxAllySize = 1;
    if (rs.mode === 'solo') {
      client.soloSettings = merged;
      client.roomState.settings = merged;
      renderRoomScreen();
    } else {
      sendWs({ type: 'update_settings', settings: merged });
    }
  };

  if (!editable) {
    form.innerHTML = `
      <div class="setting-row"><span class="setting-label">場次人數上限</span><strong>${s.maxPlayers} 人</strong></div>
      <div class="setting-row"><span class="setting-label">世界地圖尺寸</span><strong>${s.mapSize} × ${s.mapSize}</strong></div>
      <div class="setting-row"><span class="setting-label">戰局節奏倍率</span><strong>${s.speedMult}x</strong></div>
      <div class="setting-row"><span class="setting-label">場次時間上限</span><strong>${s.durationMin === 0 ? '無限殲滅' : s.durationMin + ' 分鐘'}</strong></div>
      <div class="setting-row"><span class="setting-label">開局和平護盾</span><strong>${s.shieldSec} 秒</strong></div>
      <div class="setting-row"><span class="setting-label">同盟人數上限</span><strong>${s.maxAllySize <= 1 ? '禁止結盟' : s.maxAllySize + ' 人同盟'}</strong></div>
      <div class="setting-row"><span class="setting-label">中央王座奇觀勝利</span><strong>${s.wonderEnabled ? '開啟' : '關閉'}</strong></div>
      <div class="setting-row"><span class="setting-label">空位 AI 補位</span><strong>${s.fillAi ? `開啟（${s.aiDifficulty === 'brutal' ? '殘酷' : s.aiDifficulty === 'easy' ? '新手' : '標準'}）` : '關閉'}</strong></div>
    `;
    return;
  }

  const maxPlayerControls =
    rs.mode === 'private'
      ? `
      <div class="setting-row" style="flex-direction:column;align-items:stretch;">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <span class="setting-label">場次人數上限（2 ~ 100）</span>
          <input id="set-max-p" type="number" min="2" max="100" value="${s.maxPlayers}" style="width:74px;" />
        </div>
        <div class="chip-row" style="margin-top:6px;">
          ${[2, 10, 20, 50, 100].map((n) => `<button class="chip-btn ${s.maxPlayers === n ? 'active' : ''}" data-maxp="${n}">${n}人</button>`).join('')}
        </div>
      </div>`
      : `<div class="setting-row"><span class="setting-label">場次規模</span><strong>${s.maxPlayers} 人場</strong></div>`;

  const mapSizeRow =
    s.maxPlayers >= 50
      ? `
      <div class="setting-row">
        <div>
          <div class="setting-label">世界地圖尺寸</div>
          <div class="setting-sub">50 人以上可選放大大陸</div>
        </div>
        <div class="setting-control">
          <select id="set-map-size">
            <option value="32" ${s.mapSize === 32 ? 'selected' : ''}>32 × 32（緊湊）</option>
            <option value="40" ${s.mapSize === 40 ? 'selected' : ''}>40 × 40（寬廣）</option>
            <option value="48" ${s.mapSize === 48 ? 'selected' : ''}>48 × 48（史詩）</option>
          </select>
        </div>
      </div>`
      : `<div class="setting-row"><span class="setting-label">世界地圖尺寸</span><strong>32 × 32</strong></div>`;

  form.innerHTML = `
    ${maxPlayerControls}
    ${mapSizeRow}
    <div class="setting-row">
      <span class="setting-label">遊戲節奏倍率</span>
      <div class="setting-control">
        <select id="set-speed">
          <option value="1" ${s.speedMult === 1 ? 'selected' : ''}>1.0x 標準</option>
          <option value="1.5" ${s.speedMult === 1.5 ? 'selected' : ''}>1.5x 輕快（推薦）</option>
          <option value="2" ${s.speedMult === 2 ? 'selected' : ''}>2.0x 疾速</option>
          <option value="3" ${s.speedMult === 3 ? 'selected' : ''}>3.0x 閃電</option>
        </select>
      </div>
    </div>
    <div class="setting-row">
      <span class="setting-label">場次時長上限</span>
      <div class="setting-control">
        <select id="set-duration">
          <option value="15" ${s.durationMin === 15 ? 'selected' : ''}>15 分鐘</option>
          <option value="25" ${s.durationMin === 25 ? 'selected' : ''}>25 分鐘</option>
          <option value="40" ${s.durationMin === 40 ? 'selected' : ''}>40 分鐘</option>
          <option value="0" ${s.durationMin === 0 ? 'selected' : ''}>無限直到稱王</option>
        </select>
      </div>
    </div>
    <div class="setting-row">
      <span class="setting-label">開局和平護盾</span>
      <div class="setting-control">
        <select id="set-shield">
          <option value="0" ${s.shieldSec === 0 ? 'selected' : ''}>0 秒（無護盾）</option>
          <option value="60" ${s.shieldSec === 60 ? 'selected' : ''}>60 秒</option>
          <option value="120" ${s.shieldSec === 120 ? 'selected' : ''}>120 秒</option>
          <option value="300" ${s.shieldSec === 300 ? 'selected' : ''}>300 秒</option>
        </select>
      </div>
    </div>
    <div class="setting-row">
      <span class="setting-label">同盟人數上限</span>
      <div class="setting-control">
        <select id="set-ally" ${s.maxPlayers <= 2 ? 'disabled' : ''}>
          <option value="1" ${s.maxAllySize <= 1 ? 'selected' : ''}>禁止結盟</option>
          <option value="2" ${s.maxAllySize === 2 ? 'selected' : ''}>2 人同盟</option>
          <option value="3" ${s.maxAllySize === 3 ? 'selected' : ''}>3 人同盟</option>
          <option value="5" ${s.maxAllySize === 5 ? 'selected' : ''}>5 人同盟</option>
        </select>
      </div>
    </div>
    <div class="setting-row">
      <span class="setting-label">中央王座奇觀勝利</span>
      <label style="font-weight:700;font-size:13px;">
        <input id="set-wonder" type="checkbox" ${s.wonderEnabled ? 'checked' : ''} /> 開啟
      </label>
    </div>
    ${
      rs.mode === 'private'
        ? `<div class="setting-row">
            <span class="setting-label">空位自動補 AI 諸侯</span>
            <label style="font-weight:700;font-size:13px;">
              <input id="set-fill-ai" type="checkbox" ${s.fillAi ? 'checked' : ''} /> 開啟
            </label>
          </div>`
        : ''
    }
    <div class="setting-row">
      <span class="setting-label">AI 諸侯難度</span>
      <div class="setting-control">
        <select id="set-ai-diff">
          <option value="easy" ${s.aiDifficulty === 'easy' ? 'selected' : ''}>新手領主</option>
          <option value="normal" ${s.aiDifficulty === 'normal' ? 'selected' : ''}>標準諸侯</option>
          <option value="brutal" ${s.aiDifficulty === 'brutal' ? 'selected' : ''}>殘酷霸主</option>
        </select>
      </div>
    </div>
  `;

  form.querySelectorAll('[data-maxp]').forEach((b) => {
    b.addEventListener('click', () => {
      audio.play('ui_click');
      const mp = Number(b.dataset.maxp);
      commit({ maxPlayers: mp, maxAllySize: getDefaultAllyLimit(mp) });
    });
  });
  $('set-max-p')?.addEventListener('change', (e) => {
    const mp = Math.max(2, Math.min(100, Number(e.target.value) || 10));
    commit({ maxPlayers: mp, maxAllySize: getDefaultAllyLimit(mp) });
  });
  $('set-map-size')?.addEventListener('change', (e) => commit({ mapSize: Number(e.target.value) }));
  $('set-speed')?.addEventListener('change', (e) => commit({ speedMult: Number(e.target.value) }));
  $('set-duration')?.addEventListener('change', (e) => commit({ durationMin: Number(e.target.value) }));
  $('set-shield')?.addEventListener('change', (e) => commit({ shieldSec: Number(e.target.value) }));
  $('set-ally')?.addEventListener('change', (e) => commit({ maxAllySize: Number(e.target.value) }));
  $('set-wonder')?.addEventListener('change', (e) => commit({ wonderEnabled: e.target.checked }));
  $('set-fill-ai')?.addEventListener('change', (e) => commit({ fillAi: e.target.checked }));
  $('set-ai-diff')?.addEventListener('change', (e) => commit({ aiDifficulty: e.target.value }));
}

// ==================== IN-GAME INITIALIZATION & LOOP ====================
function enterMatchUi() {
  client.activeView = 'castle'; // Default view: Castle Management!
  client.selectedSlotId = null;
  client.selectedTile = null;
  client.shownEndgame = false;
  closeInspector();
  showScreen('game');
  updateAudioIcons();
  audio.play('fanfare');

  if (!client.worldMap) {
    client.worldMap = new WorldMapRenderer($('world-canvas'), $('world-minimap'), onWorldTileSelected);
    client.worldMap.setLowPower(client.lowPower);
    window.addEventListener('resize', () => client.worldMap?.resize());
  }

  buildCastleBoardDom();
  setGameView('castle');
  onMatchStateUpdated();

  if (!client.rafId) {
    const loop = (now) => {
      if (client.activeView === 'world' && client.worldMap) {
        client.worldMap.render(now);
      }
      client.rafId = requestAnimationFrame(loop);
    };
    client.rafId = requestAnimationFrame(loop);
  }
}

function setGameView(view) {
  client.activeView = view;
  $('view-castle').classList.toggle('active', view === 'castle');
  $('view-world').classList.toggle('active', view === 'world');
  closeInspector();

  const lbl = $('view-switch-label');
  const ico = $('view-switch-ico');
  if (view === 'castle') {
    lbl.textContent = '世界地圖';
    ico.src = 'assets/icons/map.svg';
    audio.setScene('castle');
    requestAnimationFrame(() => {
      const wrap = document.querySelector('.castle-scroll-wrap');
      if (wrap && wrap.scrollWidth > wrap.clientWidth) {
        wrap.scrollLeft = (wrap.scrollWidth - wrap.clientWidth) / 2;
      }
    });
  } else {
    lbl.textContent = '城池管理';
    ico.src = 'assets/icons/castle.svg';
    audio.setScene('world');
    requestAnimationFrame(() => {
      client.worldMap?.resize();
      if (client.matchView?.me) {
        client.worldMap?.updateState(client.matchView, client.playerId);
      }
    });
  }
}

function buildCastleBoardDom() {
  const board = $('castle-board');
  board.innerHTML = '';
  for (const s of CASTLE_SLOTS) {
    const b = BUILDINGS[s.type];
    const btn = document.createElement('button');
    btn.className = 'bldg-slot';
    btn.dataset.slotId = s.slotId;
    btn.style.left = `${s.x}%`;
    btn.style.top = `${s.y}%`;
    btn.innerHTML = `
      <div class="bldg-sprite-wrap">
        <img src="${b.img}?v=${APP_VERSION}" alt="${b.name}" loading="eager" />
      </div>
      <div class="bldg-plaque">
        <span>${s.label}</span>
        <span class="bldg-lv" data-lv>Lv.${s.startLevel}</span>
      </div>
      <div class="bldg-build-bar hidden" data-bar>
        <div class="bldg-build-fill" data-fill style="width:0%"></div>
      </div>
    `;
    btn.addEventListener('click', () => {
      audio.play('ui_click');
      openBuildingInspector(s.slotId);
    });
    board.appendChild(btn);
  }

  // Right-side quick jump shortcuts
  const nav = $('castle-quick-nav');
  const shortcuts = [
    { slotId: 0, label: '主堡總覽' },
    { slotId: 2, label: '兵營募兵' },
    { slotId: 4, label: '戰爭學院' },
    { slotId: 5, label: '醫療帳篷' },
    { slotId: 1, label: '城牆修繕' },
    { slotId: 3, label: '瞭望預警' },
  ];
  nav.innerHTML = shortcuts.map((x) => `<button class="quick-nav-btn" data-qslot="${x.slotId}">${x.label}</button>`).join('');
  nav.querySelectorAll('[data-qslot]').forEach((el) => {
    el.addEventListener('click', () => {
      audio.play('ui_click');
      openBuildingInspector(Number(el.dataset.qslot));
    });
  });
}

function onMatchStateUpdated() {
  const st = client.matchView;
  if (!st || !st.me) return;
  const me = st.me;
  const rates = me.rates;

  // 1. Process transient events for multi-layered audio & toasts
  for (const ev of st.recentEvents || []) {
    if (client.seenEventIds.has(ev.id)) continue;
    client.seenEventIds.add(ev.id);
    if (client.seenEventIds.size > 120) {
      const first = client.seenEventIds.values().next().value;
      client.seenEventIds.delete(first);
    }
    const isUrgent = ['incoming_attack', 'famine_starve', 'famine_warn', 'battle_lose', 'scout_alert', 'castle_fell'].includes(ev.kind);
    showToast(ev.text, isUrgent);

    if (ev.kind === 'build_done') audio.play('build_done');
    else if (ev.kind === 'train_done') audio.play('train_done');
    else if (ev.kind === 'research_done') audio.play('research');
    else if (ev.kind === 'battle_win') audio.play('battle_win');
    else if (ev.kind === 'battle_lose' || ev.kind === 'castle_fell') audio.play('battle_lose');
    else if (ev.kind === 'incoming_attack' || ev.kind === 'famine_starve' || ev.kind === 'famine_warn' || ev.kind === 'scout_alert') audio.play('alarm');
    else if (ev.kind === 'wonder_unlock' || ev.kind === 'wonder_capture' || ev.kind === 'ally_ok') audio.play('fanfare');
    else if (ev.kind === 'pm_in' || ev.kind === 'ally_req') audio.play('seal');
  }

  // Track unread PM count
  const pmTotal = Object.values(st.pmThreads || {}).reduce((acc, arr) => acc + arr.length, 0);
  if (pmTotal > client.lastPmTotal && client.lastPmTotal > 0) {
    client.unreadPmCount += pmTotal - client.lastPmTotal;
  }
  client.lastPmTotal = pmTotal;

  // 2. Top HUD update
  $('hud-gold').textContent = Math.floor(me.gold).toLocaleString();
  $('hud-gold-rate').textContent = `+${rates.goldProd.toFixed(1)}/s`;
  $('hud-food').textContent = `${Math.floor(me.food).toLocaleString()}/${rates.foodCap}`;
  const netF = rates.netFood;
  const fRateEl = $('hud-food-rate');
  fRateEl.textContent = `${netF >= 0 ? '+' : ''}${netF.toFixed(1)}/s`;
  fRateEl.className = netF >= 0 ? 'rate-pos' : 'rate-neg';
  $('hud-food-box').classList.toggle('danger', rates.famineStage > 0 || me.food < 30);

  $('hud-troops').textContent = rates.totalTroopsCount.toLocaleString();
  const meMapObj = st.players.find((p) => p.id === me.id);
  $('hud-power').textContent = `戰力 ${(meMapObj?.power || 0).toLocaleString()}`;

  // Clock & Wonder pill
  const limitSec = (st.settings.durationMin || 0) * 60;
  $('hud-clock').textContent = limitSec > 0 ? fmtClock(Math.max(0, limitSec - st.elapsedSec)) : fmtClock(st.elapsedSec);

  const w = st.wonder;
  if (!w.enabled) {
    $('hud-wonder-text').textContent = `存活 ${st.players.filter((p) => p.alive).length}/${st.players.length}`;
  } else if (!w.unlocked) {
    $('hud-wonder-text').textContent = `王座封印 ${fmtClock(w.unlockLeft)}`;
  } else if (w.ownerId) {
    const holder = st.players.find((p) => p.id === w.ownerId);
    const leftHold = Math.max(0, w.holdTargetSec - w.holdSec);
    $('hud-wonder-text').textContent = `${holder?.name || '領主'} 守王座 ${fmtClock(leftHold)}`;
  } else {
    $('hud-wonder-text').textContent = '中央王座已解封・速去爭奪！';
  }

  // Notification badges
  const repBadge = $('badge-reports');
  repBadge.textContent = me.unreadReports || 0;
  repBadge.classList.toggle('hidden', !me.unreadReports);

  const dipCount = (me.allyRequestsIn?.length || 0) + client.unreadPmCount;
  const dipBadge = $('badge-diplomacy');
  dipBadge.textContent = dipCount;
  dipBadge.classList.toggle('hidden', dipCount <= 0);

  // Bottom-right quick status
  const shieldLeft = Math.max(0, Math.ceil(me.shieldUntil - st.elapsedSec));
  const shieldTag = $('hud-shield-tag');
  if (shieldLeft > 0) {
    shieldTag.textContent = `和平護盾 ${shieldLeft}s`;
    shieldTag.classList.remove('hidden');
  } else {
    shieldTag.classList.add('hidden');
  }
  $('hud-hp-tag').textContent = me.alive ? `耐久 ${me.castleHp}/${me.castleMaxHp}` : '王國已淪陷';
  $('btn-quick-buy-food').textContent = `急購糧 (${rates.grainExchangeCost}金)`;

  // Alert Strip (Incoming attacks or Famine)
  const incoming = st.marches.filter((m) => m.kind === 'attack' && m.targetType === 'castle' && m.targetId === me.id);
  const alertEl = $('hud-alert-strip');
  if (!me.alive) {
    alertEl.textContent = '你的王城已淪為廢墟，目前為觀戰模式，可繼續觀看大陸爭霸或點擊右上設定返回大廳。';
    alertEl.classList.remove('hidden');
  } else if (incoming.length > 0) {
    const soon = incoming.sort((a, b) => a.arriveAt - b.arriveAt)[0];
    const eta = Math.max(1, Math.ceil(soon.arriveAt - st.elapsedSec));
    const cntStr = soon.troopCount ? `（約 ${soon.troopCount} 兵）` : '（升級瞭望塔以探明兵力）';
    alertEl.textContent = `緊急軍情！${soon.ownerName} 率軍來襲${cntStr}，預計 ${eta} 秒後抵達城下！`;
    alertEl.classList.remove('hidden');
  } else if (rates.famineStage === 2) {
    alertEl.textContent = '嚴重饑荒！軍隊戰力 -35% 且正緩慢餓死！請點擊右下「急購糧」或升級農田！';
    alertEl.classList.remove('hidden');
  } else if (rates.famineStage === 1) {
    alertEl.textContent = '糧草告罄！軍隊士氣受挫（攻防 -15%），超過 30 秒將進入餓死階段！';
    alertEl.classList.remove('hidden');
  } else {
    alertEl.classList.add('hidden');
  }

  // 3. Update Castle Board slots & queues
  updateCastleSlotsDom(st);

  // 4. Update World Map & Active Marches strip
  client.worldMap?.updateState(st, client.playerId);
  renderMarchesStrip(st);

  // 5. Refresh Open Inspector Live (preserving scroll position and skipping during active tap/press)
  const drawerEl = $('inspector-drawer');
  if (!drawerEl.classList.contains('hidden') && !client.drawerPointerDown) {
    const bodyEl = $('inspector-body');
    const prevScroll = bodyEl ? bodyEl.scrollTop : 0;
    if (client.activeView === 'castle' && client.selectedSlotId !== null) {
      renderBuildingInspectorContent(client.selectedSlotId);
    } else if (client.activeView === 'world' && client.selectedTile) {
      renderWorldTileInspector(client.selectedTile.x, client.selectedTile.y);
    }
    if (bodyEl) bodyEl.scrollTop = prevScroll;
  }

  // 6. Match Finished Settlement Modal
  if (st.status === 'finished' && st.winner && !client.shownEndgame) {
    client.shownEndgame = true;
    openEndgameModal(st.winner);
  }
}

function updateCastleSlotsDom(st) {
  const me = st.me;
  const board = $('castle-board');
  for (const slot of me.slots) {
    const el = board.querySelector(`[data-slot-id="${slot.slotId}"]`);
    if (!el) continue;
    el.classList.toggle('empty-plot', slot.level === 0);
    el.classList.toggle('selected', client.selectedSlotId === slot.slotId);
    const lvEl = el.querySelector('[data-lv]');
    lvEl.textContent = slot.level === 0 ? '空地' : `Lv.${slot.level}`;

    const q = me.buildQueue.find((b) => b.slotId === slot.slotId);
    const bar = el.querySelector('[data-bar]');
    if (q) {
      bar.classList.remove('hidden');
      const pct = Math.max(4, Math.min(100, ((st.elapsedSec - q.startedAt) / Math.max(0.5, q.endsAt - q.startedAt)) * 100));
      el.querySelector('[data-fill]').style.width = `${pct}%`;
    } else {
      bar.classList.add('hidden');
    }
  }

  // Queue strip
  const qEl = $('castle-queue-bar');
  const chips = [];
  for (const bq of me.buildQueue) {
    const left = Math.max(1, Math.ceil(bq.endsAt - st.elapsedSec));
    chips.push(`<div class="queue-chip"><span>建造 ${BUILDINGS[bq.type].name} Lv.${bq.targetLevel}</span><strong>${left}s</strong></div>`);
  }
  if (me.trainQueue.length > 0) {
    const tq = me.trainQueue[0];
    chips.push(`<div class="queue-chip"><span>訓練 ${TROOPS[tq.troopId].short}（剩 ${tq.remaining}）</span><strong>進行中</strong></div>`);
  }
  if (me.researchQueue) {
    const rq = me.researchQueue;
    const left = Math.max(1, Math.ceil(rq.endsAt - st.elapsedSec));
    chips.push(`<div class="queue-chip"><span>研發 ${TECHS[rq.techId].name} Lv.${rq.targetLevel}</span><strong>${left}s</strong></div>`);
  }
  qEl.innerHTML = chips.join('');
}

function renderMarchesStrip(st) {
  const el = $('world-marches-strip');
  const me = st.me;
  const relevant = st.marches.filter((m) => m.ownerId === me.id || (m.kind === 'attack' && m.targetId === me.id));
  if (relevant.length === 0) {
    el.innerHTML = '';
    return;
  }
  el.innerHTML = relevant
    .map((m) => {
      const eta = Math.max(1, Math.ceil(m.arriveAt - st.elapsedSec));
      const hostile = m.ownerId !== me.id;
      const kindMap = { attack: '進攻', scout: '偵察', return: '返城', reinforce: '增援', aid: '輸送' };
      const label = hostile ? `${m.ownerName} 來襲！` : `${kindMap[m.kind] || '行軍'} ${m.targetName}`;
      const canRecall = !hostile && (m.kind === 'attack' || m.kind === 'reinforce');
      return `
        <div class="march-chip ${hostile ? 'hostile' : ''}">
          <span>${esc(label)} ・ <strong>${eta}s</strong></span>
          ${canRecall ? `<button class="recall-btn" data-recall="${esc(m.id)}">召回</button>` : ''}
        </div>
      `;
    })
    .join('');

  el.querySelectorAll('[data-recall]').forEach((b) => {
    b.addEventListener('click', () => {
      dispatchGameAction({ type: 'march_recall', marchId: b.dataset.recall });
    });
  });
}

// ==================== INSPECTOR DRAWER (CASTLE BUILDINGS) ====================
function closeInspector() {
  $('inspector-drawer').classList.add('hidden');
  client.selectedSlotId = null;
  client.selectedTile = null;
  document.querySelectorAll('.bldg-slot.selected').forEach((el) => el.classList.remove('selected'));
}
$('btn-close-inspector').addEventListener('click', () => {
  audio.play('ui_click');
  closeInspector();
});
$('inspector-drawer').addEventListener('pointerdown', () => {
  client.drawerPointerDown = true;
});
window.addEventListener('pointerup', () => {
  client.drawerPointerDown = false;
});
window.addEventListener('pointercancel', () => {
  client.drawerPointerDown = false;
});

function openBuildingInspector(slotId) {
  client.selectedSlotId = slotId;
  client.selectedTile = null;
  $('inspector-drawer').classList.remove('hidden');
  renderBuildingInspectorContent(slotId);
  if (client.matchView) updateCastleSlotsDom(client.matchView);
}

function renderBuildingInspectorContent(slotId) {
  const st = client.matchView;
  if (!st || !st.me) return;
  const me = st.me;
  const rates = me.rates;
  const slot = me.slots.find((s) => s.slotId === slotId);
  if (!slot) return;
  const b = BUILDINGS[slot.type];
  const buildingQ = me.buildQueue.find((q) => q.slotId === slotId);

  $('inspector-title').textContent = `${slot.label}（${b.name}）`;
  $('inspector-subtitle').textContent = slot.level === 0 ? '尚未興建' : `目前等級 Lv.${slot.level} / ${MAX_BUILDING_LEVEL}`;

  const nextLv = slot.level + 1;
  const isMax = slot.level >= MAX_BUILDING_LEVEL;
  const cost = isMax ? 0 : getBuildingUpgradeCost(slot.type, nextLv);
  const dur = isMax ? 0 : getBuildingUpgradeTime(slot.type, nextLv, st.settings.speedMult);
  const needKeep = slot.type !== 'keep' && nextLv > rates.keepLv;

  let upgradeBlock = '';
  if (buildingQ) {
    const left = Math.max(1, Math.ceil(buildingQ.endsAt - st.elapsedSec));
    upgradeBlock = `<button class="action-btn action-btn-muted" style="width:100%;" disabled>施工中・升至 Lv.${buildingQ.targetLevel}（剩 ${left}s）</button>`;
  } else if (isMax) {
    upgradeBlock = `<div class="stat-mini" style="text-align:center;"><strong>已達最高等級 Lv.${MAX_BUILDING_LEVEL}</strong></div>`;
  } else {
    const canAfford = me.gold >= cost && !needKeep && me.buildQueue.length < 2;
    const reason = needKeep ? `需先將主堡升至 Lv.${nextLv}` : me.buildQueue.length >= 2 ? '施工佇列已滿（上限2）' : '';
    upgradeBlock = `
      <button id="btn-do-upgrade" class="action-btn action-btn-gold" style="width:100%;" ${canAfford ? '' : 'disabled'}>
        ${slot.level === 0 ? '興建' : `升級至 Lv.${nextLv}`} ・ ${cost} 金幣（${dur}s）
      </button>
      ${reason ? `<div style="font-size:12px;color:var(--crimson);text-align:center;font-weight:700;">${reason}</div>` : ''}
    `;
  }

  let specialHtml = '';
  if (slot.type === 'keep') {
    specialHtml = `
      <div class="stat-grid-2">
        <div class="stat-mini"><span>主城核心耐久</span><strong>${me.castleHp} / ${me.castleMaxHp}</strong></div>
        <div class="stat-mini"><span>同時出征佇列</span><strong>${rates.marchSlots} 隊</strong></div>
        <div class="stat-mini"><span>主城基礎稅收</span><strong>+${b.goldPerSec[slot.level]}/s</strong></div>
        <div class="stat-mini"><span>世界地圖座標</span><strong>(${me.x}, ${me.y})</strong></div>
      </div>
      <div class="section-divider">駐守軍力總覽</div>
      <div class="stat-grid-2">
        ${TROOP_IDS.map((tr) => `<div class="stat-mini"><span>${TROOPS[tr].name}</span><strong>${me.troops[tr] || 0}</strong></div>`).join('')}
      </div>
    `;
  } else if (slot.type === 'market') {
    specialHtml = `
      <div class="stat-grid-2">
        <div class="stat-mini"><span>本市集產金</span><strong>+${b.goldPerSec[slot.level]}/s</strong></div>
        <div class="stat-mini"><span>緊急糧市匯率</span><strong>${rates.grainExchangeCost} 金 → 200 糧</strong></div>
      </div>
      <button id="btn-market-buy-food" class="action-btn action-btn-emerald" style="width:100%;" ${me.gold >= rates.grainExchangeCost ? '' : 'disabled'}>
        市集急購 200 糧食（耗 ${rates.grainExchangeCost} 金幣）
      </button>
    `;
  } else if (slot.type === 'farm') {
    specialHtml = `
      <div class="stat-grid-2">
        <div class="stat-mini"><span>本農田產糧</span><strong>+${b.foodPerSec[slot.level]}/s</strong></div>
        <div class="stat-mini"><span>糧倉容量加成</span><strong>+${b.foodCap[slot.level]}</strong></div>
        <div class="stat-mini"><span>全軍糧草消耗</span><strong>-${rates.upkeep.toFixed(1)}/s</strong></div>
        <div class="stat-mini"><span>淨糧食盈虧</span><strong style="color:${rates.netFood >= 0 ? 'var(--emerald)' : 'var(--crimson)'}">${rates.netFood >= 0 ? '+' : ''}${rates.netFood.toFixed(1)}/s</strong></div>
      </div>
    `;
  } else if (slot.type === 'barracks') {
    const tierLabel = b.tierLabel[rates.barracksLv] || '未建';
    specialHtml = `
      <div class="stat-grid-2">
        <div class="stat-mini"><span>目前兵階</span><strong>${tierLabel}</strong></div>
        <div class="stat-mini"><span>訓練佇列</span><strong>${me.trainQueue.length} / 4</strong></div>
      </div>
      <div class="section-divider">徵召軍隊（步克弓・弓克騎・騎克步）</div>
      ${TROOP_IDS.map((tid) => {
        const tr = TROOPS[tid];
        const locked = tid === 'siege' && rates.barracksLv < 2;
        return `
          <div class="troop-row">
            <img src="${tr.icon}" alt="${tr.name}" />
            <div class="troop-meta">
              <strong>${tr.name}（現有 ${me.troops[tid] || 0}）</strong>
              <small>${tr.costGold} 金/人 ・ 耗糧 ${tr.upkeepFood}/s ・ ${tr.roleDesc}</small>
              <div class="troop-btns">
                ${
                  locked
                    ? `<span style="font-size:11px;color:var(--crimson);font-weight:700;">需兵營 Lv.2 解鎖</span>`
                    : [1, 5, 10, 25]
                        .map(
                          (cnt) =>
                            `<button class="mini-train-btn" data-train="${tid}" data-cnt="${cnt}" ${me.gold < tr.costGold * cnt ? 'disabled' : ''}>+${cnt}</button>`
                        )
                        .join('')
                }
              </div>
            </div>
          </div>
        `;
      }).join('')}
    `;
  } else if (slot.type === 'wall') {
    const missing = Math.max(0, Math.round(rates.wallMaxHp - me.wallHp));
    const repCost = Math.max(15, Math.ceil(missing * 0.16));
    specialHtml = `
      <div class="stat-grid-2">
        <div class="stat-mini"><span>城牆耐久</span><strong>${me.wallHp} / ${rates.wallMaxHp}</strong></div>
        <div class="stat-mini"><span>守軍防禦加成</span><strong>+${Math.round((b.defenseBonus[slot.level] || 0) * 100)}%</strong></div>
      </div>
      <button id="btn-repair-wall" class="action-btn action-btn-emerald" style="width:100%;" ${missing > 0 && me.gold >= repCost ? '' : 'disabled'}>
        ${missing > 0 ? `修繕城牆（耗 ${repCost} 金幣）` : '城牆完好無損'}
      </button>
    `;
  } else if (slot.type === 'hospital') {
    const wTot = TROOP_IDS.reduce((acc, tr) => acc + (me.wounded[tr] || 0), 0);
    const healCost = TROOP_IDS.reduce((acc, tr) => acc + Math.ceil((me.wounded[tr] || 0) * TROOPS[tr].costGold * 0.35), 0);
    specialHtml = `
      <div class="stat-grid-2">
        <div class="stat-mini"><span>目前傷兵 / 容量</span><strong>${wTot} / ${rates.hospCap}</strong></div>
        <div class="stat-mini"><span>戰損救治轉化率</span><strong>${Math.round(rates.hospSaveRate * 100)}%</strong></div>
      </div>
      <button id="btn-heal-all" class="action-btn action-btn-emerald" style="width:100%;" ${wTot > 0 && me.gold >= healCost ? '' : 'disabled'}>
        ${wTot > 0 ? `全數治癒 ${wTot} 名傷兵（耗 ${healCost} 金幣）` : '目前沒有傷兵'}
      </button>
    `;
  } else if (slot.type === 'academy') {
    specialHtml = `
      <div class="section-divider">單局王國科技樹</div>
      ${TECH_IDS.map((tid) => {
        const t = TECHS[tid];
        const lv = me.techs[tid] || 0;
        const max = lv >= t.maxLevel;
        const costT = max ? 0 : t.costs[lv];
        const reqA = max ? 0 : t.reqAcademy[lv];
        const canDo = !max && !me.researchQueue && rates.academyLv >= reqA && me.gold >= costT;
        const active = me.researchQueue?.techId === tid;
        return `
          <div class="troop-row">
            <div class="troop-meta">
              <strong>[${t.branch}] ${t.name}（Lv.${lv}/${t.maxLevel}）</strong>
              <small>${t.desc}</small>
            </div>
            ${
              active
                ? `<span class="badge-gold">研發中</span>`
                : max
                ? `<span class="badge-wood" style="color:var(--emerald);background:transparent;">滿級</span>`
                : `<button class="mini-train-btn" data-tech="${tid}" ${canDo ? '' : 'disabled'}>${
                    rates.academyLv < reqA ? `需學院Lv.${reqA}` : `${costT}金`
                  }</button>`
            }
          </div>
        `;
      }).join('')}
    `;
  } else if (slot.type === 'watchtower') {
    const incoming = st.marches.filter((m) => m.kind === 'attack' && m.targetType === 'castle' && m.targetId === me.id);
    specialHtml = `
      <div class="stat-grid-2">
        <div class="stat-mini"><span>偵察情報層級</span><strong>${rates.scoutPower} 階</strong></div>
        <div class="stat-mini"><span>來襲敵軍數量</span><strong>${incoming.length} 支</strong></div>
      </div>
      <div class="section-divider">來襲預警雷達</div>
      ${
        incoming.length === 0
          ? `<p style="font-size:12px;color:var(--ink-muted);margin:0;">四境安寧，目前無敵軍朝我城進犯。</p>`
          : incoming
              .map((m) => {
                const eta = Math.max(1, Math.ceil(m.arriveAt - st.elapsedSec));
                return `<div class="report-card alert"><h4>${esc(m.ownerName)} 來襲（剩 ${eta} 秒）</h4><p>${
                  m.troopCount ? `偵測兵力：約 ${m.troopCount} 人` : '升至瞭望塔 Lv.2 可估計敵軍兵力'
                }</p></div>`;
              })
              .join('')
      }
    `;
  }

  $('inspector-body').innerHTML = `
    <div class="hero-card-row">
      <img src="${b.img}?v=${APP_VERSION}" alt="${b.name}" class="hero-thumb" />
      <div class="hero-info">
        <strong>${b.name} ${slot.level > 0 ? `Lv.${slot.level}` : '（未建）'}</strong>
        <p>${b.desc}</p>
      </div>
    </div>
    ${upgradeBlock}
    ${specialHtml}
  `;

  $('btn-do-upgrade')?.addEventListener('click', () => {
    dispatchGameAction({ type: 'build_upgrade', slotId });
  });
  $('btn-market-buy-food')?.addEventListener('click', () => {
    dispatchGameAction({ type: 'buy_food' });
  });
  $('btn-repair-wall')?.addEventListener('click', () => {
    dispatchGameAction({ type: 'repair_wall' });
  });
  $('btn-heal-all')?.addEventListener('click', () => {
    dispatchGameAction({ type: 'heal_wounded' });
  });
  $('inspector-body').querySelectorAll('[data-train]').forEach((btn) => {
    btn.addEventListener('click', () => {
      dispatchGameAction({ type: 'train_troops', troopId: btn.dataset.train, count: Number(btn.dataset.cnt) });
    });
  });
  $('inspector-body').querySelectorAll('[data-tech]').forEach((btn) => {
    btn.addEventListener('click', () => {
      dispatchGameAction({ type: 'start_research', techId: btn.dataset.tech });
    });
  });
}

// ==================== WORLD MAP TILE INTERACTION ====================
function onWorldTileSelected(tx, ty) {
  audio.play('ui_click');
  client.selectedTile = { x: tx, y: ty };
  client.selectedSlotId = null;
  $('inspector-drawer').classList.remove('hidden');
  renderWorldTileInspector(tx, ty);
}

function renderWorldTileInspector(tx, ty) {
  const st = client.matchView;
  if (!st || !st.me) return;
  const me = st.me;

  const targetPlayer = st.players.find((p) => p.x === tx && p.y === ty);
  const outpost = st.outposts.find((o) => o.x === tx && o.y === ty);
  const isWonder = st.wonder?.enabled && st.wonder.x === tx && st.wonder.y === ty;

  // 1. Player Castle Tile
  if (targetPlayer) {
    const isMe = targetPlayer.id === me.id;
    const isAlly = me.allies.includes(targetPlayer.id);
    const hasPendingIn = (me.allyRequestsIn || []).includes(targetPlayer.id);
    const hasPendingOut = (me.allyRequestsOut || []).includes(targetPlayer.id);
    const dist = Math.hypot(tx - me.x, ty - me.y).toFixed(1);

    $('inspector-title').textContent = targetPlayer.name;
    $('inspector-subtitle').textContent = `座標 (${tx}, ${ty}) ・ 距離 ${dist} 格 ・ ${
      !targetPlayer.alive ? '已淪陷廢墟' : isMe ? '我方王城' : isAlly ? '同盟城池' : '諸侯城池'
    }`;

    if (!targetPlayer.alive) {
      $('inspector-body').innerHTML = `
        <div class="hero-card-row">
          <img src="assets/map/ruins.webp?v=${APP_VERSION}" class="hero-thumb" alt="廢墟" />
          <div class="hero-info">
            <strong>王城廢墟</strong>
            <p>${esc(targetPlayer.name)} 的城池已在戰火中傾覆。</p>
          </div>
        </div>
      `;
      return;
    }

    if (isMe) {
      $('inspector-body').innerHTML = `
        <div class="hero-card-row">
          <img src="assets/buildings/keep.webp?v=${APP_VERSION}" class="hero-thumb" alt="我城" />
          <div class="hero-info">
            <strong>我的王城（主堡 Lv.${targetPlayer.keepLv}）</strong>
            <p>城池耐久 ${targetPlayer.castleHp}/${targetPlayer.castleMaxHp} ・ 國力 ${targetPlayer.power.toLocaleString()}</p>
          </div>
        </div>
        <button id="btn-back-castle" class="action-btn action-btn-gold" style="width:100%;">進入城池管理</button>
      `;
      $('btn-back-castle').addEventListener('click', () => {
        audio.play('ui_click');
        setGameView('castle');
      });
      return;
    }

    // Other player's castle: Attack / Scout / PM / Ally Request (+ Ally Reinforce & Aid)
    const allyBtnLabel = isAlly
      ? '解除同盟'
      : hasPendingIn
      ? '同意結盟'
      : hasPendingOut
      ? '已寄盟書'
      : '盟友申請';

    $('inspector-body').innerHTML = `
      <div class="hero-card-row">
        <img src="assets/buildings/keep.webp?v=${APP_VERSION}" class="hero-thumb" alt="城池" />
        <div class="hero-info">
          <strong>${esc(targetPlayer.name)}（主堡 Lv.${targetPlayer.keepLv}）</strong>
          <p>
            國力 ${targetPlayer.power.toLocaleString()} ・ 耐久 ${targetPlayer.castleHp}/${targetPlayer.castleMaxHp}
            ${targetPlayer.shieldLeft > 0 ? `<br><span style="color:var(--bronze-dark);font-weight:700;">和平護盾剩餘 ${targetPlayer.shieldLeft} 秒</span>` : ''}
          </p>
        </div>
      </div>

      <div class="world-action-grid">
        <button id="wact-attack" class="world-act-btn act-attack" ${isAlly ? 'disabled style="opacity:0.45;"' : ''}>
          <img src="assets/icons/swords.svg" alt="" />攻擊
        </button>
        <button id="wact-scout" class="world-act-btn act-scout">
          <img src="assets/icons/scout.svg" alt="" />偵察 (25金)
        </button>
        <button id="wact-pm" class="world-act-btn act-pm">
          <img src="assets/icons/mail.svg" alt="" />私信
        </button>
        <button id="wact-ally" class="world-act-btn ${isAlly ? 'act-neutral' : 'act-ally'}" ${hasPendingOut ? 'disabled style="opacity:0.6;"' : ''}>
          <img src="assets/icons/ally.svg" alt="" />${allyBtnLabel}
        </button>
      </div>

      ${
        isAlly
          ? `
          <div class="section-divider">同盟專屬協防</div>
          <div class="world-action-grid">
            <button id="wact-reinforce" class="world-act-btn act-ally">增援駐防</button>
            <button id="wact-aid" class="world-act-btn act-scout">輸送物資</button>
          </div>
          `
          : ''
      }
    `;

    $('wact-attack').addEventListener('click', () => {
      openDeployModal('attack', { x: tx, y: ty, name: targetPlayer.name, targetId: targetPlayer.id });
    });
    $('wact-scout').addEventListener('click', () => {
      dispatchGameAction({ type: 'march_scout', targetPlayerId: targetPlayer.id });
    });
    $('wact-pm').addEventListener('click', () => {
      openDiplomacyModal('pm', targetPlayer.id);
    });
    $('wact-ally').addEventListener('click', () => {
      if (isAlly) {
        dispatchGameAction({ type: 'ally_break', targetPlayerId: targetPlayer.id });
      } else if (hasPendingIn) {
        dispatchGameAction({ type: 'ally_respond', fromPlayerId: targetPlayer.id, accept: true });
      } else {
        dispatchGameAction({ type: 'ally_request', targetPlayerId: targetPlayer.id });
      }
    });
    $('wact-reinforce')?.addEventListener('click', () => {
      openDeployModal('reinforce', { x: tx, y: ty, name: targetPlayer.name, targetId: targetPlayer.id });
    });
    $('wact-aid')?.addEventListener('click', () => {
      openAidModal(targetPlayer);
    });
    return;
  }

  // 2. Central Wonder Tile
  if (isWonder) {
    const w = st.wonder;
    const holder = w.ownerId ? st.players.find((p) => p.id === w.ownerId) : null;
    $('inspector-title').textContent = w.name;
    $('inspector-subtitle').textContent = `世界中心 (${tx}, ${ty}) ・ 稱王關鍵地標`;
    $('inspector-body').innerHTML = `
      <div class="hero-card-row">
        <img src="assets/buildings/wonder.webp?v=${APP_VERSION}" class="hero-thumb" alt="奇觀" />
        <div class="hero-info">
          <strong>${w.unlocked ? (holder ? `佔領者：${esc(holder.name)}` : '無主奇觀・守衛駐紮') : `封印倒數 ${fmtClock(w.unlockLeft)}`}</strong>
          <p>連續佔領滿 ${w.holdTargetSec} 秒直接贏得全場勝利！目前守軍規模約 ${w.garrisonCount} 人。</p>
        </div>
      </div>
      ${
        holder
          ? `<div class="stat-mini"><span>當前堅守進度</span><strong>${w.holdSec}s / ${w.holdTargetSec}s（${Math.min(100, Math.floor((w.holdSec / w.holdTargetSec) * 100))}%）</strong></div>`
          : ''
      }
      <button id="wact-wonder" class="action-btn action-btn-crimson" style="width:100%;" ${w.unlocked ? '' : 'disabled'}>
        ${w.ownerId === me.id ? '增援中央王座' : '派軍爭奪王座奇觀'}
      </button>
    `;
    $('wact-wonder').addEventListener('click', () => {
      openDeployModal('attack', { x: tx, y: ty, name: w.name, targetId: 'wonder' });
    });
    return;
  }

  // 3. Resource Outpost Tile
  if (outpost) {
    const owner = outpost.ownerId ? st.players.find((p) => p.id === outpost.ownerId) : null;
    const isMine = outpost.ownerId === me.id;
    const img = outpost.kind === 'goldmine' ? 'assets/buildings/goldmine.webp' : 'assets/buildings/farm.webp';
    $('inspector-title').textContent = outpost.name;
    $('inspector-subtitle').textContent = `座標 (${tx}, ${ty}) ・ ${outpost.kind === 'goldmine' ? '金幣據點' : '糧食據點'}`;
    $('inspector-body').innerHTML = `
      <div class="hero-card-row">
        <img src="${img}?v=${APP_VERSION}" class="hero-thumb" alt="據點" />
        <div class="hero-info">
          <strong>${owner ? `歸屬：${esc(owner.name)}` : '無主野外據點'}</strong>
          <p>佔領後持續產出 ${outpost.kind === 'goldmine' ? '金幣' : '糧食'} +${outpost.yieldPerSec}/s ・ 現有駐軍 ${outpost.garrisonCount} 人</p>
        </div>
      </div>
      <div class="world-action-grid">
        <button id="wact-op-go" class="world-act-btn ${isMine ? 'act-ally' : 'act-attack'}" style="grid-column:${isMine ? 'auto' : '1 / -1'};">
          ${isMine ? '增援據點' : '出兵佔領'}
        </button>
        ${isMine ? `<button id="wact-op-back" class="world-act-btn act-neutral">撤回駐軍</button>` : ''}
      </div>
    `;
    $('wact-op-go').addEventListener('click', () => {
      openDeployModal('attack', { x: tx, y: ty, name: outpost.name, targetId: outpost.id });
    });
    $('wact-op-back')?.addEventListener('click', () => {
      dispatchGameAction({ type: 'withdraw_outpost', outpostId: outpost.id });
    });
    return;
  }

  // 4. Empty Terrain Tile
  $('inspector-title').textContent = `荒野地格 (${tx}, ${ty})`;
  $('inspector-subtitle').textContent = '無城池與資源據點';
  $('inspector-body').innerHTML = `
    <p style="margin:0;font-size:13px;color:var(--ink-muted);line-height:1.5;">
      這是一片開闊的大陸疆域。點擊其他領主城池可發起「攻擊／偵察／私信／盟友申請」，或點擊野外金礦、農莊與中央王座奇觀進行爭奪。
    </p>
  `;
}

// ==================== DEPLOY TROOPS & AID MODALS ====================
function openDeployModal(mode, target) {
  const st = client.matchView;
  if (!st?.me) return;
  const me = st.me;
  const dist = Math.max(1, Math.hypot(target.x - me.x, target.y - me.y));
  const title = mode === 'reinforce' ? `增援盟友：${target.name}` : `點兵出征：${target.name}`;

  openModal(
    title,
    `
      <div style="display:flex;justify-content:space-between;align-items:center;font-size:13px;">
        <span>目標座標 (${target.x}, ${target.y}) ・ 距離 ${dist.toFixed(1)} 格</span>
        <div style="display:flex;gap:6px;">
          <button id="btn-half-army" class="mini-train-btn">半軍</button>
          <button id="btn-full-army" class="mini-train-btn">全軍出擊</button>
        </div>
      </div>
      ${TROOP_IDS.map((tid) => {
        const have = me.troops[tid] || 0;
        const tr = TROOPS[tid];
        return `
          <div class="march-slider-row">
            <div class="march-slider-top">
              <span>${tr.name}（現有 ${have}）</span>
              <strong id="dep-val-${tid}">0</strong>
            </div>
            <input type="range" id="dep-rng-${tid}" min="0" max="${have}" value="${Math.floor(have * 0.6)}" ${have === 0 ? 'disabled' : ''} />
          </div>
        `;
      }).join('')}
      <div class="stat-grid-2">
        <div class="stat-mini"><span>出征總兵力</span><strong id="dep-total">0</strong></div>
        <div class="stat-mini"><span>預計行軍時間</span><strong id="dep-eta">--</strong></div>
      </div>
      <button id="btn-launch-march" class="action-btn action-btn-crimson" style="width:100%;">
        ${mode === 'reinforce' ? '派出增援軍團' : '吹響戰角・立即出兵'}
      </button>
    `
  );

  const recalc = () => {
    let tot = 0;
    let slowest = 99;
    for (const tid of TROOP_IDS) {
      const v = Number($(`dep-rng-${tid}`).value) || 0;
      $(`dep-val-${tid}`).textContent = v;
      tot += v;
      if (v > 0) slowest = Math.min(slowest, TROOPS[tid].speed);
    }
    $('dep-total').textContent = `${tot} 人`;
    if (tot > 0) {
      const logMult = 1 + (me.techs.logistics || 0) * 0.16;
      const spd = slowest * logMult * (st.settings.speedMult || 1);
      $('dep-eta').textContent = `${Math.max(2.5, dist / spd).toFixed(1)} 秒`;
    } else {
      $('dep-eta').textContent = '--';
    }
    $('btn-launch-march').disabled = tot <= 0;
  };

  for (const tid of TROOP_IDS) {
    $(`dep-rng-${tid}`).addEventListener('input', recalc);
  }
  $('btn-half-army').addEventListener('click', () => {
    for (const tid of TROOP_IDS) $(`dep-rng-${tid}`).value = Math.floor((me.troops[tid] || 0) * 0.5);
    recalc();
  });
  $('btn-full-army').addEventListener('click', () => {
    for (const tid of TROOP_IDS) $(`dep-rng-${tid}`).value = me.troops[tid] || 0;
    recalc();
  });
  recalc();

  $('btn-launch-march').addEventListener('click', () => {
    const troops = {};
    for (const tid of TROOP_IDS) troops[tid] = Number($(`dep-rng-${tid}`).value) || 0;
    closeModal();
    closeInspector();
    if (mode === 'reinforce') {
      dispatchGameAction({ type: 'march_reinforce', targetPlayerId: target.targetId, troops });
    } else {
      dispatchGameAction({ type: 'march_attack', targetX: target.x, targetY: target.y, troops });
    }
  });
}

function openAidModal(targetPlayer) {
  const me = client.matchView?.me;
  if (!me) return;
  openModal(
    `輸送物資予盟友：${targetPlayer.name}`,
    `
      <div class="march-slider-row">
        <div class="march-slider-top"><span>輸送金幣（擁有 ${me.gold}）</span><strong id="aid-g-val">0</strong></div>
        <input id="aid-g-rng" type="range" min="0" max="${Math.floor(me.gold)}" step="10" value="0" />
      </div>
      <div class="march-slider-row">
        <div class="march-slider-top"><span>輸送糧食（擁有 ${me.food}）</span><strong id="aid-f-val">0</strong></div>
        <input id="aid-f-rng" type="range" min="0" max="${Math.floor(me.food)}" step="10" value="0" />
      </div>
      <button id="btn-send-aid" class="action-btn action-btn-gold" style="width:100%;">派出商隊輸送</button>
    `
  );
  $('aid-g-rng').addEventListener('input', (e) => ($('aid-g-val').textContent = e.target.value));
  $('aid-f-rng').addEventListener('input', (e) => ($('aid-f-val').textContent = e.target.value));
  $('btn-send-aid').addEventListener('click', () => {
    const gold = Number($('aid-g-rng').value) || 0;
    const food = Number($('aid-f-rng').value) || 0;
    if (gold + food <= 0) return showToast('請選擇欲輸送的金幣或糧食', true);
    closeModal();
    dispatchGameAction({ type: 'march_aid', targetPlayerId: targetPlayer.id, gold, food });
  });
}

// ==================== REPORTS, DIPLOMACY/CHAT & RANKINGS ====================
function openReportsModal() {
  audio.play('ui_click');
  const me = client.matchView?.me;
  if (!me) return;
  if (me.unreadReports > 0) dispatchGameAction({ type: 'mark_reports_read' });

  const reps = me.reports || [];
  openModal(
    '軍情戰報與偵察卷宗',
    reps.length === 0
      ? `<p style="text-align:center;color:var(--ink-muted);padding:24px 0;">目前尚無戰報或偵察情報。</p>`
      : reps
          .map(
            (r) => `
        <div class="report-card ${esc(r.type)}">
          <h4>[${fmtClock(r.ts)}] ${esc(r.title)}</h4>
          <p style="font-weight:700;color:var(--ink-dark);">${esc(r.summary)}</p>
          ${(r.detail || []).map((d) => `<p>${esc(d)}</p>`).join('')}
        </div>
      `
          )
          .join('')
  );
}

function openDiplomacyModal(tab = 'world', pmPeerId = null) {
  audio.play('ui_click');
  client.activeChatTab = tab;
  if (pmPeerId) client.activePmPeerId = pmPeerId;
  if (tab === 'pm') client.unreadPmCount = 0;

  const renderDip = () => {
    const st = client.matchView;
    if (!st?.me) return;
    const me = st.me;
    const others = st.players.filter((p) => p.id !== me.id && p.alive);
    if (!client.activePmPeerId && others[0]) client.activePmPeerId = others[0].id;

    let bodyHtml = '';
    if (client.activeChatTab === 'allies') {
      const reqIn = me.allyRequestsIn || [];
      const allies = me.allies || [];
      bodyHtml = `
        <div class="section-divider">收到的盟友申請（${reqIn.length}）</div>
        ${
          reqIn.length === 0
            ? `<p style="font-size:12px;color:var(--ink-muted);margin:0;">目前無待處理的結盟國書。</p>`
            : reqIn
                .map((fid) => {
                  const fp = st.players.find((p) => p.id === fid);
                  return `
                    <div class="troop-row">
                      <div class="troop-meta"><strong>${esc(fp?.name || fid)}</strong><small>請求與你締結同盟</small></div>
                      <div style="display:flex;gap:5px;">
                        <button class="mini-train-btn" style="background:var(--emerald);" data-ally-acc="${esc(fid)}">同意</button>
                        <button class="mini-train-btn" style="background:var(--crimson);" data-ally-rej="${esc(fid)}">拒絕</button>
                      </div>
                    </div>
                  `;
                })
                .join('')
        }
        <div class="section-divider">我的同盟成員（${allies.length} / ${Math.max(0, (st.settings.maxAllySize || 1) - 1)}）</div>
        ${
          allies.length === 0
            ? `<p style="font-size:12px;color:var(--ink-muted);margin:0;">尚無盟友。可在世界地圖點擊其他城池發起「盟友申請」。</p>`
            : allies
                .map((aid) => {
                  const ap = st.players.find((p) => p.id === aid);
                  return `
                    <div class="troop-row">
                      <div class="troop-meta"><strong>${esc(ap?.name || aid)}</strong><small>座標 (${ap?.x}, ${ap?.y}) ・ 國力 ${ap?.power || 0}</small></div>
                      <div style="display:flex;gap:5px;">
                        <button class="mini-train-btn" data-jump-ally="${esc(aid)}">定位</button>
                        <button class="mini-train-btn" style="background:var(--crimson);" data-break-ally="${esc(aid)}">解除</button>
                      </div>
                    </div>
                  `;
                })
                .join('')
        }
      `;
    } else {
      let msgs = [];
      let peerSelect = '';
      if (client.activeChatTab === 'world') msgs = st.worldChat || [];
      else if (client.activeChatTab === 'ally') msgs = st.allyChat || [];
      else {
        msgs = (st.pmThreads && st.pmThreads[client.activePmPeerId]) || [];
        peerSelect = `
          <div style="display:flex;align-items:center;gap:8px;">
            <span style="font-size:12px;font-weight:700;">密談對象：</span>
            <select id="sel-pm-peer" class="text-input" style="padding:6px 8px;font-size:13px;flex:1;">
              ${others
                .map(
                  (o) =>
                    `<option value="${esc(o.id)}" ${o.id === client.activePmPeerId ? 'selected' : ''}>${esc(o.name)} (${o.x},${o.y})${
                      me.allies.includes(o.id) ? ' [盟友]' : ''
                    }</option>`
                )
                .join('')}
            </select>
          </div>
        `;
      }

      bodyHtml = `
        ${peerSelect}
        <div id="dip-chat-box" class="chat-box">
          ${
            msgs.length === 0
              ? `<div style="color:var(--ink-muted);font-size:12px;text-align:center;margin:auto;">尚無對話紀錄</div>`
              : msgs
                  .map(
                    (m) => `
                  <div class="chat-msg ${m.fromId === 'system' ? 'sys' : ''}">
                    <strong style="color:${esc(m.fromColor || 'var(--wood-mid)')}">[${fmtClock(m.ts)}] ${esc(m.fromName)}：</strong>
                    <span>${esc(m.text)}</span>
                  </div>
                `
                  )
                  .join('')
          }
        </div>
        <div class="chat-send-row">
          <input id="inp-chat-text" class="text-input" style="padding:8px 10px;font-size:14px;" maxlength="140" placeholder="輸入外交密信或宣言..." />
          <button id="btn-chat-send" class="wood-btn">傳遞</button>
        </div>
      `;
    }

    openModal(
      '王國外交與書信',
      `
        <div class="tabs-bar">
          <button class="tab-btn ${client.activeChatTab === 'world' ? 'active' : ''}" data-ctab="world">世界頻道</button>
          <button class="tab-btn ${client.activeChatTab === 'ally' ? 'active' : ''}" data-ctab="ally">同盟頻道</button>
          <button class="tab-btn ${client.activeChatTab === 'pm' ? 'active' : ''}" data-ctab="pm">私信密談</button>
          <button class="tab-btn ${client.activeChatTab === 'allies' ? 'active' : ''}" data-ctab="allies">盟書 (${me.allyRequestsIn?.length || 0})</button>
        </div>
        ${bodyHtml}
      `
    );

    $('modal-body').querySelectorAll('[data-ctab]').forEach((b) => {
      b.addEventListener('click', () => {
        client.activeChatTab = b.dataset.ctab;
        if (client.activeChatTab === 'pm') client.unreadPmCount = 0;
        renderDip();
      });
    });
    $('sel-pm-peer')?.addEventListener('change', (e) => {
      client.activePmPeerId = e.target.value;
      renderDip();
    });
    const sendChat = () => {
      const text = ($('inp-chat-text')?.value || '').trim();
      if (!text) return;
      dispatchGameAction({
        type: 'send_chat',
        channel: client.activeChatTab,
        toPlayerId: client.activeChatTab === 'pm' ? client.activePmPeerId : null,
        text,
      });
      setTimeout(renderDip, 120);
    };
    $('btn-chat-send')?.addEventListener('click', sendChat);
    $('inp-chat-text')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') sendChat();
    });

    $('modal-body').querySelectorAll('[data-ally-acc]').forEach((b) => {
      b.addEventListener('click', () => {
        dispatchGameAction({ type: 'ally_respond', fromPlayerId: b.dataset.allyAcc, accept: true });
        setTimeout(renderDip, 120);
      });
    });
    $('modal-body').querySelectorAll('[data-ally-rej]').forEach((b) => {
      b.addEventListener('click', () => {
        dispatchGameAction({ type: 'ally_respond', fromPlayerId: b.dataset.allyRej, accept: false });
        setTimeout(renderDip, 120);
      });
    });
    $('modal-body').querySelectorAll('[data-break-ally]').forEach((b) => {
      b.addEventListener('click', () => {
        dispatchGameAction({ type: 'ally_break', targetPlayerId: b.dataset.breakAlly });
        setTimeout(renderDip, 120);
      });
    });
    $('modal-body').querySelectorAll('[data-jump-ally]').forEach((b) => {
      b.addEventListener('click', () => {
        const ap = client.matchView?.players.find((p) => p.id === b.dataset.jumpAlly);
        if (ap) {
          closeModal();
          setGameView('world');
          client.worldMap?.centerOn(ap.x, ap.y, 1.0);
        }
      });
    });

    const box = $('dip-chat-box');
    if (box) box.scrollTop = box.scrollHeight;
  };
  renderDip();
}

function openRankingsModal() {
  audio.play('ui_click');
  const st = client.matchView;
  if (!st) return;
  const sorted = [...st.players].sort((a, b) => (b.alive - a.alive) || (b.power - a.power));
  openModal(
    '大陸諸侯國力榜',
    `
      <table class="rank-table">
        <thead><tr><th>#</th><th>領主</th><th>主堡</th><th>國力</th><th>位置</th></tr></thead>
        <tbody>
          ${sorted
            .slice(0, 30)
            .map(
              (p, i) => `
            <tr style="${p.id === client.playerId ? 'background:rgba(201,150,53,0.22);font-weight:700;' : ''}${!p.alive ? 'opacity:0.5;' : ''}">
              <td>${i + 1}</td>
              <td><span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${esc(p.color)};margin-right:5px;"></span>${esc(p.name)}</td>
              <td>${p.alive ? `Lv.${p.keepLv}` : '淪陷'}</td>
              <td>${p.power.toLocaleString()}</td>
              <td><button class="mini-train-btn" data-loc="${p.x},${p.y}">(${p.x},${p.y})</button></td>
            </tr>
          `
            )
            .join('')}
        </tbody>
      </table>
    `
  );
  $('modal-body').querySelectorAll('[data-loc]').forEach((b) => {
    b.addEventListener('click', () => {
      const [x, y] = b.dataset.loc.split(',').map(Number);
      closeModal();
      setGameView('world');
      client.worldMap?.centerOn(x, y, 1.05);
    });
  });
}

function openEndgameModal(winner) {
  const iWon = winner.winnerIds.includes(client.playerId);
  audio.play(iWon ? 'fanfare' : 'battle_lose');
  const reasonMap = {
    wonder: '登基稱帝・成功堅守中央王座奇觀',
    annihilation: '大陸一統・成為最後屹立的霸主',
    alliance: '同盟共治・攜手稱霸諸侯大陸',
    time: '戰局期滿・綜合統治力稱雄',
  };
  const bg = iWon ? `assets/bg/victory.webp?v=${APP_VERSION}` : `assets/bg/defeat.webp?v=${APP_VERSION}`;
  openModal(
    '戰局終幕・史官冊錄',
    `
      <div class="endgame-hero" style="background-image:linear-gradient(rgba(18,12,7,0.35),rgba(18,12,7,0.72)),url('${bg}')">
        <h2>${iWon ? '霸業既成' : '戰局已定'}</h2>
        <div style="font-size:13px;margin-top:4px;">${esc(reasonMap[winner.reason] || '戰局結束')}</div>
      </div>
      <div style="text-align:center;font-weight:700;font-size:14px;">
        本場勝者：${esc(winner.winnerNames.join('、'))} ・ 歷時 ${fmtClock(winner.durationSec)}
      </div>
      <table class="rank-table">
        <thead><tr><th>名次</th><th>領主</th><th>稱號</th><th>殲敵</th><th>總分</th></tr></thead>
        <tbody>
          ${winner.standings
            .slice(0, 15)
            .map(
              (s, i) => `
            <tr style="${s.id === client.playerId ? 'background:rgba(201,150,53,0.25);font-weight:700;' : ''}">
              <td>#${i + 1}</td>
              <td>${esc(s.name)}</td>
              <td style="color:var(--crimson);font-weight:700;">${esc(s.title || '-')}</td>
              <td>${s.kills}</td>
              <td>${s.score.toLocaleString()}</td>
            </tr>
          `
            )
            .join('')}
        </tbody>
      </table>
      <div class="choice-grid-2">
        <button id="btn-end-lobby" class="action-btn action-btn-muted" style="width:100%;">返回大廳</button>
        <button id="btn-end-again" class="action-btn action-btn-gold" style="width:100%;">再來一局</button>
      </div>
    `,
    { closable: true }
  );

  $('btn-end-lobby').addEventListener('click', () => {
    closeModal();
    leaveEverythingToLobby();
  });
  $('btn-end-again').addEventListener('click', () => {
    const prevType = client.sessionType;
    const prevSize = client.matchView?.settings?.maxPlayers || 10;
    closeModal();
    leaveEverythingToLobby();
    if (prevType === 'solo') enterSoloReadyRoom(prevSize);
    else if (prevType === 'quick') startQuickMatch([2, 10, 20].includes(prevSize) ? prevSize : 10);
    else createPrivateRoom();
  });
}

// ==================== CLEANUP & NAVIGATION ====================
function cleanupConnections() {
  if (client.reconnectTimer) {
    clearTimeout(client.reconnectTimer);
    client.reconnectTimer = null;
  }
  if (client.pingTimer) {
    clearInterval(client.pingTimer);
    client.pingTimer = null;
  }
  if (client.ws) {
    const old = client.ws;
    client.ws = null;
    try { old.close(4000, 'Leave'); } catch {}
  }
  if (client.soloTimer) {
    clearInterval(client.soloTimer);
    client.soloTimer = null;
  }
  client.soloMatch = null;
}

function leaveEverythingToLobby() {
  cleanupConnections();
  client.roomCode = null;
  client.roomState = null;
  client.matchView = null;
  client.sessionType = null;
  closeInspector();
  showScreen('lobby');
  refreshLobbyStats();
}

// ==================== BIND STATIC CONTROLS ====================
function init() {
  $('version-tag').textContent = `v${APP_VERSION}`;
  updateAudioIcons();

  // First interaction unlocks multi-layered Web Audio engine cleanly on iOS/Android/Desktop
  const unlockOnce = () => {
    audio.unlock();
    audio.setScene(client.matchView ? (client.activeView === 'world' ? 'world' : 'castle') : 'lobby');
    window.removeEventListener('pointerdown', unlockOnce);
  };
  window.addEventListener('pointerdown', unlockOnce, { passive: true });

  if (!client.playerName) {
    $('lobby-player-name').textContent = '未命名領主';
    promptNickname(true);
  } else {
    $('lobby-player-name').textContent = client.playerName;
  }

  // Lobby buttons
  $('btn-edit-name').addEventListener('click', () => {
    audio.play('ui_click');
    promptNickname(false);
  });
  $('btn-lobby-audio').addEventListener('click', () => {
    audio.setMuted(!audio.muted);
    updateAudioIcons();
    if (!audio.muted) audio.play('coins');
  });
  $('btn-lobby-settings').addEventListener('click', openSettingsModal);

  $('btn-quick-match').addEventListener('click', () => openSizePickerModal('quick'));
  $('btn-rooms').addEventListener('click', openRoomModeModal);
  $('btn-solo').addEventListener('click', () => openSizePickerModal('solo'));

  // Room screen buttons
  $('btn-leave-room').addEventListener('click', () => {
    audio.play('ui_click');
    leaveEverythingToLobby();
  });
  $('btn-copy-code').addEventListener('click', async () => {
    const code = $('room-code-value').textContent;
    try {
      await navigator.clipboard.writeText(code);
      audio.play('coins');
      showToast(`已複製 6 位房間碼：${code}`);
    } catch {
      showToast(`房間碼：${code}`);
    }
  });
  $('btn-room-ready').addEventListener('click', () => {
    audio.play('seal');
    sendWs({ type: 'toggle_ready' });
  });
  $('chk-early-ai').addEventListener('change', () => {
    audio.play('ui_click');
    sendWs({ type: 'toggle_early_ai' });
  });
  $('btn-room-start').addEventListener('click', () => {
    audio.play('march_horn');
    if (client.sessionType === 'solo') launchSoloMatch();
    else sendWs({ type: 'start_game' });
  });

  // In-game buttons
  $('btn-toggle-view').addEventListener('click', () => {
    audio.play('ui_click');
    setGameView(client.activeView === 'castle' ? 'world' : 'castle');
  });
  $('btn-jump-home').addEventListener('click', () => {
    audio.play('ui_click');
    if (client.matchView?.me) client.worldMap?.centerOn(client.matchView.me.x, client.matchView.me.y, 1.0);
  });
  $('btn-jump-wonder').addEventListener('click', () => {
    audio.play('ui_click');
    if (client.matchView?.wonder) client.worldMap?.centerOn(client.matchView.wonder.x, client.matchView.wonder.y, 1.05);
  });
  $('btn-wonder-status').addEventListener('click', () => {
    audio.play('ui_click');
    if (client.activeView !== 'world') setGameView('world');
    if (client.matchView?.wonder) {
      client.worldMap?.centerOn(client.matchView.wonder.x, client.matchView.wonder.y, 1.05);
    }
  });
  $('btn-quick-buy-food').addEventListener('click', () => {
    dispatchGameAction({ type: 'buy_food' });
  });
  $('btn-open-reports').addEventListener('click', openReportsModal);
  $('btn-open-diplomacy').addEventListener('click', () => openDiplomacyModal('world'));
  $('btn-open-ranks').addEventListener('click', openRankingsModal);
  $('btn-game-settings').addEventListener('click', openSettingsModal);

  refreshLobbyStats();
  setInterval(() => {
    if ($('screen-lobby').classList.contains('active')) refreshLobbyStats();
  }, 15000);
}

init();
