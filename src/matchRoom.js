// MatchRoom Durable Object — Ready Room + Authoritative Multiplayer Game Loop

import {
  DEFAULT_ROOM_SETTINGS,
  PLAYER_COLORS,
  AI_LORD_NAMES,
  getDefaultAllyLimit,
} from '../public/js/config.js';
import {
  createMatchState,
  tickMatch,
  applyAction,
  buildPlayerView,
} from '../public/js/gameCore.js';

export class MatchRoom {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    this.initialized = false;
    this.code = '';
    this.mode = 'private'; // 'quick' | 'private'
    this.hostId = null;
    this.phase = 'waiting'; // 'waiting' | 'countdown' | 'playing' | 'finished'
    this.countdownSec = 0;
    this.settings = { ...DEFAULT_ROOM_SETTINGS };
    this.members = new Map(); // playerId -> { id, name, color, ready, voteEarlyAi, connected }
    this.sockets = new Map(); // ws -> playerId
    this.playerSockets = new Map(); // playerId -> ws
    this.match = null;
  }

  async syncHub(remove = false) {
    if (!this.code) return;
    try {
      const hub = this.env.LOBBY_HUB.get(this.env.LOBBY_HUB.idFromName('global'));
      await hub.fetch('https://internal/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: this.code,
          mode: this.mode,
          maxPlayers: this.settings.maxPlayers,
          playerCount: this.members.size,
          status: this.phase === 'countdown' ? 'playing' : this.phase,
          remove,
        }),
      });
    } catch {
      // Non-fatal hub sync error
    }
  }

  sanitizeSettings(raw = {}) {
    const maxPlayers = Math.max(2, Math.min(100, Number(raw.maxPlayers ?? this.settings.maxPlayers) || 10));
    let mapSize = Number(raw.mapSize ?? this.settings.mapSize) || 32;
    if (maxPlayers < 50) mapSize = 32;
    else mapSize = [32, 40, 48].includes(mapSize) ? mapSize : 32;

    const speedMult = [1, 1.5, 2, 3].includes(Number(raw.speedMult)) ? Number(raw.speedMult) : this.settings.speedMult;
    const durationMin = [0, 15, 25, 40].includes(Number(raw.durationMin)) ? Number(raw.durationMin) : this.settings.durationMin;
    const shieldSec = [0, 60, 120, 300].includes(Number(raw.shieldSec)) ? Number(raw.shieldSec) : this.settings.shieldSec;
    const maxAllySize = [1, 2, 3, 5].includes(Number(raw.maxAllySize)) ? Number(raw.maxAllySize) : getDefaultAllyLimit(maxPlayers);
    const wonderEnabled = raw.wonderEnabled !== undefined ? Boolean(raw.wonderEnabled) : this.settings.wonderEnabled;
    const fillAi = raw.fillAi !== undefined ? Boolean(raw.fillAi) : this.settings.fillAi;
    const aiDifficulty = ['easy', 'normal', 'brutal'].includes(raw.aiDifficulty) ? raw.aiDifficulty : this.settings.aiDifficulty;

    return {
      ...DEFAULT_ROOM_SETTINGS,
      maxPlayers,
      mapSize,
      speedMult,
      durationMin,
      shieldSec,
      maxAllySize: maxPlayers <= 2 ? 1 : maxAllySize,
      wonderEnabled,
      fillAi,
      aiDifficulty,
    };
  }

  getRoomPayload() {
    const memberList = [...this.members.values()].map((m) => ({
      id: m.id,
      name: m.name,
      color: m.color,
      ready: m.ready,
      voteEarlyAi: m.voteEarlyAi,
      connected: m.connected,
      isHost: m.id === this.hostId,
    }));
    const allReady = memberList.length > 0 && memberList.every((m) => m.ready);
    const allEarlyAi = memberList.length > 0 && memberList.every((m) => m.ready && m.voteEarlyAi);
    return {
      type: 'room_state',
      code: this.code,
      mode: this.mode,
      phase: this.phase,
      countdownSec: this.countdownSec,
      hostId: this.hostId,
      settings: this.settings,
      members: memberList,
      allReady,
      allEarlyAi,
    };
  }

  sendJson(ws, obj) {
    try {
      if (ws.readyState === 1) ws.send(JSON.stringify(obj));
    } catch {
      // Ignore broken socket
    }
  }

  broadcastRoom() {
    const payload = JSON.stringify(this.getRoomPayload());
    for (const ws of this.sockets.keys()) {
      try {
        if (ws.readyState === 1) ws.send(payload);
      } catch {}
    }
  }

  broadcastMatchViews() {
    if (!this.match) return;
    for (const [ws, pid] of this.sockets.entries()) {
      const view = buildPlayerView(this.match, pid);
      this.sendJson(ws, { type: 'match_state', state: view });
    }
  }

  checkQuickMatchAutoStart() {
    if (this.mode !== 'quick' || this.phase !== 'waiting') return;
    const list = [...this.members.values()];
    if (list.length === 0) return;

    const fullAndReady = list.length >= this.settings.maxPlayers && list.every((m) => m.ready);
    const earlyAiAgreed = list.length >= 1 && list.every((m) => m.ready && m.voteEarlyAi);

    if (fullAndReady || earlyAiAgreed) {
      this.beginCountdown();
    }
  }

  beginCountdown() {
    if (this.phase !== 'waiting') return;
    this.phase = 'countdown';
    this.countdownSec = 3;
    this.broadcastRoom();
    this.syncHub();
    this.state.storage.setAlarm(Date.now() + 1000);
  }

  launchMatch() {
    const humans = [...this.members.values()].map((m) => ({
      id: m.id,
      name: m.name,
      color: m.color,
      isAi: false,
    }));

    const playersInput = [...humans];
    const shouldFillAi = this.mode === 'quick' || this.settings.fillAi;
    if (shouldFillAi && playersInput.length < this.settings.maxPlayers) {
      const needed = this.settings.maxPlayers - playersInput.length;
      for (let i = 0; i < needed; i++) {
        const baseName = AI_LORD_NAMES[i % AI_LORD_NAMES.length];
        const suffix = i >= AI_LORD_NAMES.length ? ` ${Math.floor(i / AI_LORD_NAMES.length) + 1}` : '';
        playersInput.push({
          id: `ai_${i + 1}`,
          name: `${baseName}${suffix}`,
          color: PLAYER_COLORS[(humans.length + i) % PLAYER_COLORS.length],
          isAi: true,
        });
      }
    }

    const seed = (Date.now() ^ (this.code.charCodeAt(0) * 9973)) & 0x7fffffff;
    this.match = createMatchState(playersInput, this.settings, seed);
    this.phase = 'playing';
    this.broadcastRoom();
    this.broadcastMatchViews();
    this.syncHub();
    this.state.storage.setAlarm(Date.now() + 1000);
  }

  async alarm() {
    if (this.phase === 'countdown') {
      this.countdownSec -= 1;
      if (this.countdownSec <= 0) {
        this.launchMatch();
      } else {
        this.broadcastRoom();
        await this.state.storage.setAlarm(Date.now() + 1000);
      }
      return;
    }

    if (this.phase === 'playing' && this.match) {
      tickMatch(this.match, 1);
      if (this.match.status === 'finished') {
        this.phase = 'finished';
        this.broadcastMatchViews();
        await this.syncHub();
        return;
      }
      this.broadcastMatchViews();
      // Continue ticking as long as match is playing and at least 1 socket connected (or within 2 min grace)
      if (this.sockets.size > 0) {
        this.lastConnectedAt = Date.now();
      }
      if (!this.lastConnectedAt || Date.now() - this.lastConnectedAt < 120000) {
        await this.state.storage.setAlarm(Date.now() + 1000);
      } else {
        this.phase = 'finished';
        await this.syncHub(true);
      }
    }
  }

  handleClientMessage(ws, playerId, msg) {
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'ping') {
      this.sendJson(ws, { type: 'pong', ts: Date.now() });
      return;
    }

    if (this.phase === 'waiting') {
      const member = this.members.get(playerId);
      if (!member) return;

      if (msg.type === 'toggle_ready') {
        member.ready = !member.ready;
        if (!member.ready) member.voteEarlyAi = false;
        this.broadcastRoom();
        this.checkQuickMatchAutoStart();
        return;
      }

      if (msg.type === 'toggle_early_ai' && this.mode === 'quick') {
        member.voteEarlyAi = !member.voteEarlyAi;
        if (member.voteEarlyAi) member.ready = true;
        this.broadcastRoom();
        this.checkQuickMatchAutoStart();
        return;
      }

      if (msg.type === 'update_settings' && this.mode === 'private' && playerId === this.hostId) {
        this.settings = this.sanitizeSettings(msg.settings);
        this.broadcastRoom();
        this.syncHub();
        return;
      }

      if (msg.type === 'start_game' && this.mode === 'private' && playerId === this.hostId) {
        const others = [...this.members.values()].filter((m) => m.id !== this.hostId);
        if (others.some((m) => !m.ready)) {
          this.sendJson(ws, { type: 'error', err: '仍有房員尚未準備' });
          return;
        }
        if (this.members.size < 2 && !this.settings.fillAi) {
          this.sendJson(ws, { type: 'error', err: '至少需要 2 名玩家，或開啟「空位補 AI」' });
          return;
        }
        this.beginCountdown();
        return;
      }

      if (msg.type === 'kick_player' && this.mode === 'private' && playerId === this.hostId) {
        const targetId = msg.targetId;
        if (targetId && targetId !== this.hostId && this.members.has(targetId)) {
          const targetWs = this.playerSockets.get(targetId);
          if (targetWs) {
            this.sendJson(targetWs, { type: 'kicked', err: '你已被房主移出房間' });
            try { targetWs.close(4001, 'Kicked'); } catch {}
          }
          this.members.delete(targetId);
          this.playerSockets.delete(targetId);
          this.broadcastRoom();
          this.syncHub();
        }
        return;
      }
      return;
    }

    if (this.phase === 'countdown' && msg.type === 'toggle_ready') {
      // Allow cancelling during 3s countdown
      const member = this.members.get(playerId);
      if (member) {
        member.ready = false;
        member.voteEarlyAi = false;
        this.phase = 'waiting';
        this.countdownSec = 0;
        this.broadcastRoom();
        this.syncHub();
      }
      return;
    }

    if (this.phase === 'playing' && this.match && msg.type === 'action') {
      const res = applyAction(this.match, playerId, msg.action || {});
      this.sendJson(ws, { type: 'action_result', reqId: msg.reqId || null, ...res });
      if (res.ok) {
        // Immediately sync viewer (and all if chat/alliance/march)
        const wideActions = ['send_chat', 'march_attack', 'march_scout', 'march_reinforce', 'march_aid', 'ally_request', 'ally_respond', 'ally_break'];
        if (wideActions.includes(msg.action?.type)) {
          this.broadcastMatchViews();
        } else {
          this.sendJson(ws, { type: 'match_state', state: buildPlayerView(this.match, playerId) });
        }
      }
    }
  }

  handleDisconnect(ws) {
    const pid = this.sockets.get(ws);
    this.sockets.delete(ws);
    if (!pid) return;
    if (this.playerSockets.get(pid) === ws) {
      this.playerSockets.delete(pid);
    }

    if (this.phase === 'waiting' || this.phase === 'countdown') {
      this.members.delete(pid);
      if (this.phase === 'countdown') {
        this.phase = 'waiting';
        this.countdownSec = 0;
      }
      // Transfer host if needed
      if (this.mode === 'private' && this.hostId === pid) {
        const nextHost = this.members.keys().next().value || null;
        this.hostId = nextHost;
      }
      if (this.members.size === 0) {
        this.syncHub(true);
      } else {
        this.broadcastRoom();
        this.syncHub();
      }
    } else if (this.phase === 'playing') {
      const m = this.members.get(pid);
      if (m) m.connected = false;
    }
  }

  async fetch(request) {
    const url = new URL(request.url);

    // Internal initialization from LobbyHub
    if (request.method === 'POST' && url.pathname === '/init') {
      const body = await request.json();
      this.initialized = true;
      this.code = body.code;
      this.mode = body.mode || 'private';
      this.hostId = body.hostId || null;
      this.phase = 'waiting';
      this.settings = this.sanitizeSettings({
        ...(body.settings || {}),
        maxPlayers: body.maxPlayers || body.settings?.maxPlayers || 10,
        maxAllySize: body.settings?.maxAllySize ?? getDefaultAllyLimit(body.maxPlayers || 10),
      });
      this.members.clear();
      this.match = null;
      return Response.json({ ok: true });
    }

    // WebSocket upgrade
    if (request.headers.get('Upgrade') === 'websocket') {
      if (!this.initialized) {
        return new Response('Room not initialized', { status: 404 });
      }
      const playerId = (url.searchParams.get('playerId') || '').trim().slice(0, 48);
      const name = (url.searchParams.get('name') || '無名領主').trim().slice(0, 18);
      if (!playerId) return new Response('Missing playerId', { status: 400 });

      const isExistingMember = this.members.has(playerId);
      if (this.phase === 'waiting') {
        if (!isExistingMember && this.members.size >= this.settings.maxPlayers) {
          return new Response('Room full', { status: 409 });
        }
      } else if (!isExistingMember) {
        return new Response('Match already in progress', { status: 409 });
      }

      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      server.accept();

      // Close previous duplicate socket for same player
      const oldWs = this.playerSockets.get(playerId);
      if (oldWs && oldWs !== server) {
        this.sockets.delete(oldWs);
        try { oldWs.close(4000, 'Reconnected'); } catch {}
      }

      this.sockets.set(server, playerId);
      this.playerSockets.set(playerId, server);
      this.lastConnectedAt = Date.now();

      if (!isExistingMember) {
        const color = PLAYER_COLORS[this.members.size % PLAYER_COLORS.length];
        this.members.set(playerId, {
          id: playerId,
          name,
          color,
          ready: false, // Default NOT ready as specified
          voteEarlyAi: false,
          connected: true,
        });
        if (this.mode === 'private' && !this.hostId) {
          this.hostId = playerId;
        }
      } else {
        const mem = this.members.get(playerId);
        mem.connected = true;
        if (name) mem.name = name;
      }

      server.addEventListener('message', (evt) => {
        try {
          const data = JSON.parse(evt.data);
          this.handleClientMessage(server, playerId, data);
        } catch {
          // Ignore invalid JSON
        }
      });
      server.addEventListener('close', () => this.handleDisconnect(server));
      server.addEventListener('error', () => this.handleDisconnect(server));

      // Send immediate state
      if (this.phase === 'playing' || this.phase === 'finished') {
        this.sendJson(server, this.getRoomPayload());
        if (this.match) {
          this.sendJson(server, { type: 'match_state', state: buildPlayerView(this.match, playerId) });
        }
      } else {
        this.broadcastRoom();
        await this.syncHub();
      }

      return new Response(null, { status: 101, webSocket: client });
    }

    return new Response('Not found', { status: 404 });
  }
}
