// LobbyHub Durable Object — manages Quick Match buckets & Private Room directory

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function genRoomCode(existing) {
  for (let tries = 0; tries < 50; tries++) {
    let code = '';
    for (let i = 0; i < 6; i++) {
      code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
    }
    if (!existing.has(code)) return code;
  }
  return String(Date.now()).slice(-6);
}

export class LobbyHub {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    this.rooms = new Map(); // code -> { code, mode, maxPlayers, playerCount, status, updatedAt }
  }

  pruneStale() {
    const now = Date.now();
    for (const [code, info] of this.rooms.entries()) {
      // Remove empty or stale rooms older than 45 min
      if (now - info.updatedAt > 45 * 60 * 1000) {
        this.rooms.delete(code);
      } else if (info.status === 'finished' && now - info.updatedAt > 3 * 60 * 1000) {
        this.rooms.delete(code);
      }
    }
  }

  async fetch(request) {
    this.pruneStale();
    const url = new URL(request.url);
    const path = url.pathname;

    if (request.method === 'POST' && path === '/quickmatch') {
      const body = await request.json();
      const size = [2, 10, 20].includes(Number(body.size)) ? Number(body.size) : 10;

      // Find an open waiting quick-match ready room with space
      let chosen = null;
      for (const info of this.rooms.values()) {
        if (info.mode === 'quick' && info.maxPlayers === size && info.status === 'waiting' && info.playerCount < size) {
          chosen = info;
          break;
        }
      }

      if (!chosen) {
        const code = genRoomCode(this.rooms);
        const roomStub = this.env.MATCH_ROOM.get(this.env.MATCH_ROOM.idFromName(code));
        await roomStub.fetch('https://internal/init', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            code,
            mode: 'quick',
            maxPlayers: size,
            hostId: null,
          }),
        });
        chosen = {
          code,
          mode: 'quick',
          maxPlayers: size,
          playerCount: 0,
          status: 'waiting',
          updatedAt: Date.now(),
        };
        this.rooms.set(code, chosen);
      }

      // Optimistically reserve a slot until room updates us
      chosen.playerCount = Math.min(chosen.maxPlayers, chosen.playerCount + 1);
      chosen.updatedAt = Date.now();
      return Response.json({ ok: true, roomCode: chosen.code, maxPlayers: size });
    }

    if (request.method === 'POST' && path === '/create') {
      const body = await request.json();
      const code = genRoomCode(this.rooms);
      const maxPlayers = Math.max(2, Math.min(100, Number(body.settings?.maxPlayers) || 10));
      const roomStub = this.env.MATCH_ROOM.get(this.env.MATCH_ROOM.idFromName(code));
      await roomStub.fetch('https://internal/init', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code,
          mode: 'private',
          maxPlayers,
          hostId: body.playerId,
          settings: body.settings || {},
        }),
      });
      this.rooms.set(code, {
        code,
        mode: 'private',
        maxPlayers,
        playerCount: 1,
        status: 'waiting',
        updatedAt: Date.now(),
      });
      return Response.json({ ok: true, roomCode: code });
    }

    if (request.method === 'GET' && path.startsWith('/check/')) {
      const code = path.slice('/check/'.length).toUpperCase();
      const info = this.rooms.get(code);
      if (!info) {
        return Response.json({ ok: false, err: '找不到此 6 位房間碼，請確認輸入是否正確' }, { status: 404 });
      }
      if (info.status !== 'waiting') {
        return Response.json({ ok: false, err: '該房間戰局已經開始，無法加入' }, { status: 409 });
      }
      if (info.playerCount >= info.maxPlayers) {
        return Response.json({ ok: false, err: '該房間人數已滿' }, { status: 409 });
      }
      return Response.json({ ok: true, room: info });
    }

    if (request.method === 'POST' && path === '/sync') {
      const body = await request.json();
      if (body.remove) {
        this.rooms.delete(body.code);
      } else if (body.code) {
        this.rooms.set(body.code, {
          code: body.code,
          mode: body.mode,
          maxPlayers: body.maxPlayers,
          playerCount: body.playerCount,
          status: body.status,
          updatedAt: Date.now(),
        });
      }
      return Response.json({ ok: true });
    }

    if (request.method === 'GET' && path === '/stats') {
      let waitingQuick = 0;
      let activeMatches = 0;
      for (const r of this.rooms.values()) {
        if (r.status === 'waiting' && r.mode === 'quick') waitingQuick += r.playerCount;
        if (r.status === 'playing') activeMatches += 1;
      }
      return Response.json({ ok: true, waitingQuick, activeMatches, totalRooms: this.rooms.size });
    }

    return new Response('Not found', { status: 404 });
  }
}
