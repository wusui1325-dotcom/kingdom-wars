// Kingdom Wars — Cloudflare Worker Entry Point
import { LobbyHub } from './lobbyHub.js';
import { MatchRoom } from './matchRoom.js';
import { APP_VERSION } from '../public/js/config.js';

export { LobbyHub, MatchRoom };

function withNoCacheHeaders(resp) {
  const h = new Headers(resp.headers);
  h.set('Cache-Control', 'no-store');
  return new Response(resp.body, { status: resp.status, headers: h });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    // Health & version endpoint
    if (path === '/api/health') {
      return withNoCacheHeaders(Response.json({ ok: true, version: APP_VERSION }));
    }

    // Lobby Hub REST routes
    if (path === '/api/quickmatch' && request.method === 'POST') {
      const hub = env.LOBBY_HUB.get(env.LOBBY_HUB.idFromName('global'));
      const res = await hub.fetch('https://internal/quickmatch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: await request.text(),
      });
      return withNoCacheHeaders(res);
    }

    if (path === '/api/rooms/create' && request.method === 'POST') {
      const hub = env.LOBBY_HUB.get(env.LOBBY_HUB.idFromName('global'));
      const res = await hub.fetch('https://internal/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: await request.text(),
      });
      return withNoCacheHeaders(res);
    }

    if (path.startsWith('/api/rooms/check/') && request.method === 'GET') {
      const code = path.slice('/api/rooms/check/'.length).trim().toUpperCase();
      if (!/^[A-Z0-9]{6}$/.test(code)) {
        return withNoCacheHeaders(Response.json({ ok: false, err: '房間碼必須為 6 位英數字' }, { status: 400 }));
      }
      const hub = env.LOBBY_HUB.get(env.LOBBY_HUB.idFromName('global'));
      const res = await hub.fetch(`https://internal/check/${code}`);
      return withNoCacheHeaders(res);
    }

    if (path === '/api/stats' && request.method === 'GET') {
      const hub = env.LOBBY_HUB.get(env.LOBBY_HUB.idFromName('global'));
      const res = await hub.fetch('https://internal/stats');
      return withNoCacheHeaders(res);
    }

    // WebSocket connection to specific MatchRoom DO
    if (path.startsWith('/ws/room/')) {
      const code = path.slice('/ws/room/'.length).trim().toUpperCase();
      if (!/^[A-Z0-9]{6}$/.test(code)) {
        return new Response('Invalid room code', { status: 400 });
      }
      const room = env.MATCH_ROOM.get(env.MATCH_ROOM.idFromName(code));
      return room.fetch(request);
    }

    // Static assets served from Cloudflare Assets binding
    if (env.ASSETS) {
      const assetRes = await env.ASSETS.fetch(request);
      if (path === '/' || path.endsWith('.html')) {
        const h = new Headers(assetRes.headers);
        h.set('Cache-Control', 'no-cache, must-revalidate');
        return new Response(assetRes.body, { status: assetRes.status, headers: h });
      }
      return assetRes;
    }

    return new Response('Not found', { status: 404 });
  },
};
