// Kingdom Wars — High-Performance 2D Canvas World Map (32x32+ Viewport Culled)
// Supports smooth mobile pinch-zoom, drag-pan, offscreen terrain cache, low-power mode, and live minimap.

import { generateTerrainGrid } from './gameCore.js?v=20261229-2';
import { APP_VERSION } from './config.js?v=20261229-2';

const TILE_PX = 64; // Base tile size in world pixels

export class WorldMapRenderer {
  constructor(canvas, minimapCanvas, onTileSelect) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.miniCanvas = minimapCanvas;
    this.miniCtx = minimapCanvas ? minimapCanvas.getContext('2d') : null;
    this.onTileSelect = onTileSelect;

    this.mapSize = 32;
    this.seed = null;
    this.terrainGrid = null;
    this.terrainCache = null;

    this.camX = 16 * TILE_PX;
    this.camY = 16 * TILE_PX;
    this.zoom = 0.85;
    this.minZoom = 0.36;
    this.maxZoom = 1.65;
    this.lowPower = false;

    this.state = null;
    this.viewerId = null;
    this.selectedTile = null; // { x, y }
    this.sprites = {};
    this.lastRenderTime = 0;
    this.lastStateAt = performance.now();

    // Pointer / touch gesture state
    this.pointers = new Map();
    this.dragging = false;
    this.dragMoved = false;
    this.dragStart = null;
    this.pinchDist0 = 0;
    this.pinchZoom0 = 1;

    this._loadSprites();
    this._bindEvents();
  }

  _loadSprites() {
    const names = [
      'castle_t1', 'castle_t2', 'castle_t3', 'ruins',
      'wonder', 'goldmine', 'farmstead',
    ];
    for (const nm of names) {
      const img = new Image();
      img.decoding = 'async';
      img.src = `assets/map/${nm}.webp?v=${APP_VERSION}`;
      this.sprites[nm] = img;
    }
  }

  setLowPower(flag) {
    this.lowPower = Boolean(flag);
    this.resize();
  }

  resize() {
    const rect = this.canvas.parentElement?.getBoundingClientRect();
    if (!rect || rect.width < 10 || rect.height < 10) return;
    const dpr = this.lowPower ? 1 : Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.floor(rect.width * dpr);
    this.canvas.height = Math.floor(rect.height * dpr);
    this.dpr = dpr;
    this.viewW = rect.width;
    this.viewH = rect.height;
  }

  centerOn(tx, ty, targetZoom = null) {
    this.camX = (tx + 0.5) * TILE_PX;
    this.camY = (ty + 0.5) * TILE_PX;
    if (targetZoom) this.zoom = Math.max(this.minZoom, Math.min(this.maxZoom, targetZoom));
    this._clampCamera();
  }

  _clampCamera() {
    const worldPx = this.mapSize * TILE_PX;
    this.camX = Math.max(0, Math.min(worldPx, this.camX));
    this.camY = Math.max(0, Math.min(worldPx, this.camY));
  }

  updateState(state, viewerId) {
    this.state = state;
    this.viewerId = viewerId;
    this.lastStateAt = performance.now();
    if (state && (state.seed !== this.seed || state.mapSize !== this.mapSize)) {
      this.seed = state.seed;
      this.mapSize = state.mapSize;
      this.terrainGrid = generateTerrainGrid(state.seed, state.mapSize);
      this._buildTerrainCache();
      if (state.me) {
        this.centerOn(state.me.x, state.me.y, 0.92);
      }
    }
  }

  // Pre-render the entire static medieval parchment-painted map once!
  _buildTerrainCache() {
    const size = this.mapSize;
    const px = size * TILE_PX;
    const off = document.createElement('canvas');
    off.width = px;
    off.height = px;
    const c = off.getContext('2d');

    const baseColors = [
      '#7f9458', // 0 plains
      '#768b51', // 1 meadow
      '#587042', // 2 forest
      '#8d8364', // 3 hills
      '#5d7e82', // 4 river
    ];

    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const t = this.terrainGrid[y * size + x];
        const wx = x * TILE_PX;
        const wy = y * TILE_PX;
        c.fillStyle = baseColors[t] || baseColors[0];
        c.fillRect(wx, wy, TILE_PX, TILE_PX);

        // Organic painterly subtle detail per tile
        const hash = ((x * 73856093) ^ (y * 19349663) ^ this.seed) >>> 0;
        if (t === 2) {
          // Small stylized medieval pine/oak clusters
          c.fillStyle = '#3f5630';
          for (let k = 0; k < 3; k++) {
            const ox = wx + 14 + ((hash >> (k * 4)) % 36);
            const oy = wy + 16 + ((hash >> (k * 4 + 2)) % 34);
            c.beginPath();
            c.arc(ox, oy, 8 + (k % 2) * 3, 0, Math.PI * 2);
            c.fill();
            c.fillStyle = '#4e693b';
            c.beginPath();
            c.arc(ox - 2, oy - 2, 5 + (k % 2) * 2, 0, Math.PI * 2);
            c.fill();
            c.fillStyle = '#3f5630';
          }
        } else if (t === 3) {
          // Gentle parchment hill arcs
          c.strokeStyle = 'rgba(68, 56, 38, 0.35)';
          c.lineWidth = 2;
          c.beginPath();
          c.arc(wx + 32, wy + 44, 18, Math.PI * 1.1, Math.PI * 1.9);
          c.stroke();
        } else if (t === 4) {
          // River shimmer highlight
          c.strokeStyle = 'rgba(205, 224, 222, 0.32)';
          c.lineWidth = 2;
          c.beginPath();
          c.moveTo(wx + 10, wy + 24);
          c.quadraticCurveTo(wx + 32, wy + 18, wx + 54, wy + 34);
          c.stroke();
        } else if (hash % 5 === 0) {
          // Subtle warm grass tuft
          c.fillStyle = 'rgba(176, 188, 118, 0.25)';
          c.fillRect(wx + (hash % 40) + 10, wy + ((hash >> 5) % 40) + 10, 8, 3);
        }

        // Subtle cartographic grid line
        c.strokeStyle = 'rgba(42, 32, 18, 0.14)';
        c.lineWidth = 1;
        c.strokeRect(wx + 0.5, wy + 0.5, TILE_PX - 1, TILE_PX - 1);
      }
    }

    // Royal central wonder sanctuary border
    const cx = Math.floor(size / 2) * TILE_PX;
    const cy = Math.floor(size / 2) * TILE_PX;
    c.fillStyle = 'rgba(206, 168, 92, 0.24)';
    c.fillRect(cx - TILE_PX * 0.5, cy - TILE_PX * 0.5, TILE_PX * 2, TILE_PX * 2);
    c.strokeStyle = 'rgba(218, 175, 80, 0.65)';
    c.lineWidth = 2.5;
    c.strokeRect(cx - 2, cy - 2, TILE_PX + 4, TILE_PX + 4);

    // Map border parchment frame
    c.strokeStyle = '#3a2714';
    c.lineWidth = 8;
    c.strokeRect(4, 4, px - 8, px - 8);

    this.terrainCache = off;
  }

  screenToWorld(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const wx = (sx - rect.width / 2) / this.zoom + this.camX;
    const wy = (sy - rect.height / 2) / this.zoom + this.camY;
    return { wx, wy, tx: Math.floor(wx / TILE_PX), ty: Math.floor(wy / TILE_PX) };
  }

  _bindEvents() {
    const el = this.canvas;
    el.style.touchAction = 'none';

    el.addEventListener('pointerdown', (e) => {
      el.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.pointers.size === 1) {
        this.dragging = true;
        this.dragMoved = false;
        this.dragStart = { x: e.clientX, y: e.clientY, camX: this.camX, camY: this.camY };
      } else if (this.pointers.size === 2) {
        this.dragging = false;
        this.dragMoved = true;
        const pts = [...this.pointers.values()];
        this.pinchDist0 = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        this.pinchZoom0 = this.zoom;
      }
    });

    el.addEventListener('pointermove', (e) => {
      if (!this.pointers.has(e.pointerId)) return;
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (this.pointers.size === 2 && this.pinchDist0 > 10) {
        const pts = [...this.pointers.values()];
        const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        const factor = dist / this.pinchDist0;
        this.zoom = Math.max(this.minZoom, Math.min(this.maxZoom, this.pinchZoom0 * factor));
        this._clampCamera();
        return;
      }

      if (this.dragging && this.dragStart) {
        const dx = e.clientX - this.dragStart.x;
        const dy = e.clientY - this.dragStart.y;
        if (Math.hypot(dx, dy) > 8) this.dragMoved = true;
        this.camX = this.dragStart.camX - dx / this.zoom;
        this.camY = this.dragStart.camY - dy / this.zoom;
        this._clampCamera();
      }
    });

    const endPtr = (e) => {
      const wasTap = this.pointers.size === 1 && this.dragging && !this.dragMoved;
      this.pointers.delete(e.pointerId);
      if (this.pointers.size === 0) {
        this.dragging = false;
        this.dragStart = null;
      }
      if (wasTap) {
        const { tx, ty } = this.screenToWorld(e.clientX, e.clientY);
        if (tx >= 0 && tx < this.mapSize && ty >= 0 && ty < this.mapSize) {
          this.selectedTile = { x: tx, y: ty };
          if (this.onTileSelect) this.onTileSelect(tx, ty);
        }
      }
    };

    el.addEventListener('pointerup', endPtr);
    el.addEventListener('pointercancel', endPtr);

    el.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const factor = e.deltaY < 0 ? 1.12 : 0.89;
        this.zoom = Math.max(this.minZoom, Math.min(this.maxZoom, this.zoom * factor));
        this._clampCamera();
      },
      { passive: false }
    );

    // Minimap click/tap to jump camera
    if (this.miniCanvas) {
      const jumpMini = (e) => {
        const r = this.miniCanvas.getBoundingClientRect();
        const fx = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
        const fy = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
        this.camX = fx * this.mapSize * TILE_PX;
        this.camY = fy * this.mapSize * TILE_PX;
        this._clampCamera();
      };
      this.miniCanvas.addEventListener('pointerdown', jumpMini);
    }
  }

  render(nowMs) {
    if (!this.state || !this.terrainCache || !this.viewW) return;
    // Throttle FPS slightly in low-power mode (~20fps instead of 60fps)
    if (this.lowPower && nowMs - this.lastRenderTime < 48) return;
    this.lastRenderTime = nowMs;

    const ctx = this.ctx;
    const dpr = this.dpr || 1;
    const w = this.viewW;
    const h = this.viewH;

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#241b12';
    ctx.fillRect(0, 0, w, h);

    // Camera transform
    ctx.translate(w / 2, h / 2);
    ctx.scale(this.zoom, this.zoom);
    ctx.translate(-this.camX, -this.camY);

    // Viewport world bounds for culling
    const halfW = w / 2 / this.zoom;
    const halfH = h / 2 / this.zoom;
    const minWX = Math.max(0, this.camX - halfW - TILE_PX);
    const minWY = Math.max(0, this.camY - halfH - TILE_PX);
    const maxWX = Math.min(this.mapSize * TILE_PX, this.camX + halfW + TILE_PX);
    const maxWY = Math.min(this.mapSize * TILE_PX, this.camY + halfH + TILE_PX);

    // 1. Blit visible slice of pre-rendered static terrain cache (1 draw call!)
    const sw = maxWX - minWX;
    const sh = maxWY - minWY;
    if (sw > 0 && sh > 0) {
      ctx.drawImage(this.terrainCache, minWX, minWY, sw, sh, minWX, minWY, sw, sh);
    }

    const me = this.state.me;
    const myAllies = me ? me.allies : [];
    const subSec = Math.min(1.2, (nowMs - this.lastStateAt) / 1000);
    const simSec = this.state.elapsedSec + subSec;

    const drawSprite = (name, cx, cy, sz) => {
      const im = this.sprites[name];
      if (im && im.complete && im.naturalWidth > 0) {
        ctx.drawImage(im, cx - sz / 2, cy - sz / 2, sz, sz);
      }
    };

    const inView = (tx, ty) => {
      const px = (tx + 0.5) * TILE_PX;
      const py = (ty + 0.5) * TILE_PX;
      return px >= minWX - TILE_PX && px <= maxWX + TILE_PX && py >= minWY - TILE_PX && py <= maxWY + TILE_PX;
    };

    // 2. Neutral & Captured Resource Outposts
    for (const op of this.state.outposts) {
      if (!inView(op.x, op.y)) continue;
      const cx = (op.x + 0.5) * TILE_PX;
      const cy = (op.y + 0.5) * TILE_PX;
      drawSprite(op.kind === 'goldmine' ? 'goldmine' : 'farmstead', cx, cy - 2, TILE_PX * 0.92);

      // Owner pennant dot if occupied
      if (op.ownerId) {
        const owner = this.state.players.find((pl) => pl.id === op.ownerId);
        ctx.fillStyle = owner ? owner.color : '#c99635';
        ctx.strokeStyle = '#f8ecd0';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(cx + 20, cy - 20, 6.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }

    // 3. Central Royal Wonder Citadel
    const wonder = this.state.wonder;
    if (wonder && wonder.enabled && inView(wonder.x, wonder.y)) {
      const cx = (wonder.x + 0.5) * TILE_PX;
      const cy = (wonder.y + 0.5) * TILE_PX;
      if (!this.lowPower && wonder.unlocked) {
        const pulse = 0.5 + 0.5 * Math.sin(nowMs * 0.004);
        ctx.strokeStyle = `rgba(235, 190, 82, ${0.35 + pulse * 0.45})`;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(cx, cy, TILE_PX * 0.62, 0, Math.PI * 2);
        ctx.stroke();
      }
      drawSprite('wonder', cx, cy - 4, TILE_PX * 1.24);
      // Label banner
      const wOwner = wonder.ownerId ? this.state.players.find((p) => p.id === wonder.ownerId) : null;
      const label = wonder.unlocked
        ? wOwner
          ? `王座・${wOwner.name} (${Math.floor((wonder.holdSec / wonder.holdTargetSec) * 100)}%)`
          : '中央王座奇觀（可爭奪）'
        : `王座封印 (${wonder.unlockLeft}s)`;
      this._drawBanner(ctx, cx, cy + 34, label, wOwner ? wOwner.color : '#7b5314', '#fff2cb');
    }

    // 4. Player Castles
    for (const pl of this.state.players) {
      if (!inView(pl.x, pl.y)) continue;
      const cx = (pl.x + 0.5) * TILE_PX;
      const cy = (pl.y + 0.5) * TILE_PX;

      if (!pl.alive) {
        drawSprite('ruins', cx, cy, TILE_PX * 0.88);
        this._drawBanner(ctx, cx, cy + 28, `${pl.name}（廢墟）`, '#3a332c', '#b7aa99');
        continue;
      }

      const isMe = pl.id === this.viewerId;
      const isAlly = myAllies.includes(pl.id);

      // Base ownership ring
      ctx.strokeStyle = isMe ? '#f2c85b' : isAlly ? '#4fb377' : pl.color;
      ctx.lineWidth = isMe ? 3.2 : 2.2;
      ctx.beginPath();
      ctx.ellipse(cx, cy + 12, 26, 15, 0, 0, Math.PI * 2);
      ctx.stroke();

      // Castle sprite scaled by Keep level
      const spr = pl.keepLv >= 5 ? 'castle_t3' : pl.keepLv >= 3 ? 'castle_t2' : 'castle_t1';
      drawSprite(spr, cx, cy - 4, TILE_PX * 1.04);

      // Peace shield golden dome
      if (pl.shieldLeft > 0) {
        ctx.fillStyle = 'rgba(242, 214, 134, 0.16)';
        ctx.strokeStyle = 'rgba(242, 214, 134, 0.78)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(cx, cy, 30, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      // Damaged Castle HP bar
      if (pl.castleHp < pl.castleMaxHp) {
        const bw = 46;
        const ratio = Math.max(0, pl.castleHp / pl.castleMaxHp);
        ctx.fillStyle = '#25170f';
        ctx.fillRect(cx - bw / 2, cy - 34, bw, 5);
        ctx.fillStyle = ratio > 0.5 ? '#c99635' : '#b83227';
        ctx.fillRect(cx - bw / 2 + 1, cy - 33, (bw - 2) * ratio, 3);
      }

      // Nameplate
      const bg = isMe ? '#8c5d12' : isAlly ? '#246644' : '#322217';
      const tag = `Lv.${pl.keepLv} ${pl.name}`;
      this._drawBanner(ctx, cx, cy + 28, tag, bg, isMe ? '#fff4cf' : '#f2e4c7', pl.color);
    }

    // 5. Active Marches (smooth client-side interpolation!)
    for (const m of this.state.marches) {
      const fx = (m.fromX + 0.5) * TILE_PX;
      const fy = (m.fromY + 0.5) * TILE_PX;
      const tx = (m.toX + 0.5) * TILE_PX;
      const ty = (m.toY + 0.5) * TILE_PX;

      const isMine = m.ownerId === this.viewerId;
      const isAllyM = myAllies.includes(m.ownerId);
      const isHostileToMe = m.kind === 'attack' && m.targetId === this.viewerId;

      const lineColor = isHostileToMe
        ? '#cf382c'
        : isMine
        ? '#f2c85b'
        : isAllyM
        ? '#58c484'
        : '#d97a45';

      // March route line
      ctx.save();
      ctx.strokeStyle = lineColor;
      ctx.lineWidth = isHostileToMe || isMine ? 2.8 : 1.8;
      ctx.setLineDash(m.kind === 'scout' ? [5, 5] : [10, 6]);
      ctx.beginPath();
      ctx.moveTo(fx, fy);
      ctx.lineTo(tx, ty);
      ctx.stroke();
      ctx.restore();

      // Interpolated army token
      const dur = Math.max(0.1, m.arriveAt - m.startedAt);
      const prog = Math.max(0, Math.min(1, (simSec - m.startedAt) / dur));
      const mx = fx + (tx - fx) * prog;
      const my = fy + (ty - fy) * prog;

      ctx.fillStyle = '#25170e';
      ctx.strokeStyle = lineColor;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(mx, my, m.kind === 'scout' ? 7 : 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Direction arrow pip inside token
      const ang = Math.atan2(ty - fy, tx - fx);
      ctx.fillStyle = '#f8ecd0';
      ctx.beginPath();
      ctx.moveTo(mx + Math.cos(ang) * 6, my + Math.sin(ang) * 6);
      ctx.lineTo(mx + Math.cos(ang + 2.4) * 5, my + Math.sin(ang + 2.4) * 5);
      ctx.lineTo(mx + Math.cos(ang - 2.4) * 5, my + Math.sin(ang - 2.4) * 5);
      ctx.closePath();
      ctx.fill();
    }

    // 6. Selected Tile Highlight
    if (this.selectedTile) {
      const sx = this.selectedTile.x * TILE_PX;
      const sy = this.selectedTile.y * TILE_PX;
      ctx.strokeStyle = '#f6dc8a';
      ctx.lineWidth = 3;
      ctx.strokeRect(sx + 2, sy + 2, TILE_PX - 4, TILE_PX - 4);
    }

    ctx.restore();

    // 7. Render Mini-map
    this._renderMinimap();
  }

  _drawBanner(ctx, cx, cy, text, bgColor, textColor, dotColor = null) {
    ctx.font = 'bold 11px "Noto Serif TC", Georgia, serif';
    const tw = ctx.measureText(text).width;
    const padX = dotColor ? 14 : 8;
    const bw = tw + padX + 8;
    const bh = 18;
    ctx.fillStyle = bgColor;
    ctx.globalAlpha = 0.9;
    ctx.beginPath();
    ctx.roundRect(cx - bw / 2, cy - bh / 2, bw, bh, 4);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = 'rgba(218, 178, 92, 0.72)';
    ctx.lineWidth = 1;
    ctx.stroke();

    if (dotColor) {
      ctx.fillStyle = dotColor;
      ctx.beginPath();
      ctx.arc(cx - bw / 2 + 8, cy, 3.6, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = textColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, cx + (dotColor ? 5 : 0), cy + 0.5);
  }

  _renderMinimap() {
    if (!this.miniCtx || !this.state) return;
    const mc = this.miniCtx;
    const mw = this.miniCanvas.width;
    const mh = this.miniCanvas.height;
    const scale = mw / this.mapSize;

    mc.fillStyle = '#53643b';
    mc.fillRect(0, 0, mw, mh);

    // Outposts
    for (const op of this.state.outposts) {
      mc.fillStyle = op.kind === 'goldmine' ? '#d4a63a' : '#96c45a';
      mc.fillRect(op.x * scale, op.y * scale, Math.max(2, scale * 0.9), Math.max(2, scale * 0.9));
    }

    // Wonder
    if (this.state.wonder?.enabled) {
      mc.fillStyle = '#fff0a8';
      mc.fillRect(this.state.wonder.x * scale - 2, this.state.wonder.y * scale - 2, 6, 6);
    }

    // Players
    const myAllies = this.state.me ? this.state.me.allies : [];
    for (const pl of this.state.players) {
      if (!pl.alive) continue;
      const isMe = pl.id === this.viewerId;
      mc.fillStyle = isMe ? '#ffffff' : myAllies.includes(pl.id) ? '#55d48a' : '#d14338';
      const sz = isMe ? 5 : 3.5;
      mc.fillRect(pl.x * scale - sz / 2 + 1, pl.y * scale - sz / 2 + 1, sz, sz);
    }

    // Viewport rectangle
    const halfW = this.viewW / 2 / this.zoom / TILE_PX;
    const halfH = this.viewH / 2 / this.zoom / TILE_PX;
    const vx = (this.camX / TILE_PX - halfW) * scale;
    const vy = (this.camY / TILE_PX - halfH) * scale;
    const vw = halfW * 2 * scale;
    const vh = halfH * 2 * scale;
    mc.strokeStyle = '#f6dc8a';
    mc.lineWidth = 1.3;
    mc.strokeRect(vx, vy, vw, vh);
  }
}
