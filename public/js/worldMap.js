// Kingdom Wars — Single Continuous Hand-Painted 2K Continent World Map Renderer
// Zero cloned terrain stamps, zero seams — renders world_continent.webp cleanly at 60fps.

import { APP_VERSION } from './config.js?v=20261229-5';

const TILE_PX = 72;

export class WorldMapRenderer {
  constructor(canvas, minimapCanvas, onTileSelect) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.miniCanvas = minimapCanvas;
    this.miniCtx = minimapCanvas ? minimapCanvas.getContext('2d') : null;
    this.onTileSelect = onTileSelect;

    this.mapSize = 32;
    this.seed = null;

    this.camX = 16 * TILE_PX;
    this.camY = 16 * TILE_PX;
    this.zoom = 0.86;
    this.minZoom = 0.34;
    this.maxZoom = 1.65;
    this.lowPower = false;

    this.state = null;
    this.viewerId = null;
    this.selectedTile = null;
    this.sprites = {};
    this.continentImg = null;
    this.lastRenderTime = 0;
    this.lastStateAt = performance.now();

    this.pointers = new Map();
    this.dragging = false;
    this.dragMoved = false;
    this.dragStart = null;
    this.pinchDist0 = 0;
    this.pinchZoom0 = 1;

    this._loadArt();
    this._bindEvents();
  }

  _loadArt() {
    this.continentImg = new Image();
    this.continentImg.decoding = 'async';
    this.continentImg.src = `assets/terrain/world_continent.webp?v=${APP_VERSION}`;

    const mapSprites = [
      'castle_t1', 'castle_t2', 'castle_t3', 'ruins',
      'wonder', 'goldmine', 'farmstead',
    ];
    for (const nm of mapSprites) {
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
      if (state.me) {
        this.centerOn(state.me.x, state.me.y, 0.92);
      }
    }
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
        this.zoom = Math.max(this.minZoom, Math.min(this.maxZoom, this.pinchZoom0 * (dist / this.pinchDist0)));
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

    if (this.miniCanvas) {
      this.miniCanvas.addEventListener('pointerdown', (e) => {
        const r = this.miniCanvas.getBoundingClientRect();
        const fx = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
        const fy = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
        this.camX = fx * this.mapSize * TILE_PX;
        this.camY = fy * this.mapSize * TILE_PX;
        this._clampCamera();
      });
    }
  }

  render(nowMs) {
    if (!this.state || !this.viewW) return;
    if (this.lowPower && nowMs - this.lastRenderTime < 48) return;
    this.lastRenderTime = nowMs;

    const ctx = this.ctx;
    const dpr = this.dpr || 1;
    const w = this.viewW;
    const h = this.viewH;
    const worldPx = this.mapSize * TILE_PX;

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#1b1611';
    ctx.fillRect(0, 0, w, h);

    ctx.translate(w / 2, h / 2);
    ctx.scale(this.zoom, this.zoom);
    ctx.translate(-this.camX, -this.camY);

    const halfW = w / 2 / this.zoom;
    const halfH = h / 2 / this.zoom;
    const minWX = Math.max(0, this.camX - halfW - TILE_PX);
    const minWY = Math.max(0, this.camY - halfH - TILE_PX);
    const maxWX = Math.min(worldPx, this.camX + halfW + TILE_PX);
    const maxWY = Math.min(worldPx, this.camY + halfH + TILE_PX);

    // 1. Continuous 2K Hand-Painted Medieval Continent (1 ultra-fast drawImage call!)
    const cont = this.continentImg;
    if (cont && cont.complete && cont.naturalWidth > 0) {
      ctx.drawImage(cont, 0, 0, worldPx, worldPx);
    } else {
      ctx.fillStyle = '#7c9354';
      ctx.fillRect(0, 0, worldPx, worldPx);
    }

    // 2. Whisper-subtle antique cartographer grid only within visible viewport
    const startX = Math.max(1, Math.floor(minWX / TILE_PX));
    const endX = Math.min(this.mapSize - 1, Math.ceil(maxWX / TILE_PX));
    const startY = Math.max(1, Math.floor(minWY / TILE_PX));
    const endY = Math.min(this.mapSize - 1, Math.ceil(maxWY / TILE_PX));

    ctx.strokeStyle = 'rgba(255, 248, 228, 0.11)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = startX; x <= endX; x++) {
      const px = x * TILE_PX + 0.5;
      ctx.moveTo(px, minWY);
      ctx.lineTo(px, maxWY);
    }
    for (let y = startY; y <= endY; y++) {
      const py = y * TILE_PX + 0.5;
      ctx.moveTo(minWX, py);
      ctx.lineTo(maxWX, py);
    }
    ctx.stroke();

    // Subtle map frontier frame
    ctx.strokeStyle = 'rgba(42, 30, 18, 0.85)';
    ctx.lineWidth = 12;
    ctx.strokeRect(6, 6, worldPx - 12, worldPx - 12);
    ctx.strokeStyle = 'rgba(232, 206, 152, 0.55)';
    ctx.lineWidth = 2;
    ctx.strokeRect(14, 14, worldPx - 28, worldPx - 28);

    const me = this.state.me;
    const myAllies = me ? me.allies : [];
    const subSec = Math.min(1.2, (nowMs - this.lastStateAt) / 1000);
    const simSec = this.state.elapsedSec + subSec;

    const drawShadow = (cx, cy, rx, ry) => {
      ctx.fillStyle = 'rgba(22, 16, 8, 0.28)';
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
    };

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

    // 3. Neutral & Captured Resource Outposts
    for (const op of this.state.outposts) {
      if (!inView(op.x, op.y)) continue;
      const cx = (op.x + 0.5) * TILE_PX;
      const cy = (op.y + 0.5) * TILE_PX;
      drawShadow(cx, cy + 16, 26, 11);
      drawSprite(op.kind === 'goldmine' ? 'goldmine' : 'farmstead', cx, cy - 2, TILE_PX * 0.98);

      if (op.ownerId) {
        const owner = this.state.players.find((pl) => pl.id === op.ownerId);
        ctx.fillStyle = owner ? owner.color : '#c99635';
        ctx.strokeStyle = '#fbf3e0';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(cx + 22, cy - 22, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }

    // 4. Central Royal Wonder Citadel (positioned cleanly on the painted central sanctuary!)
    const wonder = this.state.wonder;
    if (wonder && wonder.enabled && inView(wonder.x, wonder.y)) {
      const cx = (wonder.x + 0.5) * TILE_PX;
      const cy = (wonder.y + 0.5) * TILE_PX;
      drawShadow(cx, cy + 20, 44, 18);
      if (!this.lowPower && wonder.unlocked) {
        const pulse = 0.5 + 0.5 * Math.sin(nowMs * 0.0035);
        ctx.strokeStyle = `rgba(244, 212, 130, ${0.38 + pulse * 0.42})`;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.ellipse(cx, cy + 12, 48, 28, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      drawSprite('wonder', cx, cy - 10, TILE_PX * 1.46);
      const wOwner = wonder.ownerId ? this.state.players.find((p) => p.id === wonder.ownerId) : null;
      const label = wonder.unlocked
        ? wOwner
          ? `王座・${wOwner.name} (${Math.floor((wonder.holdSec / wonder.holdTargetSec) * 100)}%)`
          : '中央王座奇觀（可爭奪）'
        : `中央王座（${wonder.unlockLeft}s 後解封）`;
      this._drawBanner(ctx, cx, cy + 38, label, wOwner ? wOwner.color : 'rgba(62, 42, 18, 0.92)', '#fbf0d2');
    }

    // 5. Player Castles
    for (const pl of this.state.players) {
      if (!inView(pl.x, pl.y)) continue;
      const cx = (pl.x + 0.5) * TILE_PX;
      const cy = (pl.y + 0.5) * TILE_PX;

      if (!pl.alive) {
        drawShadow(cx, cy + 14, 24, 10);
        drawSprite('ruins', cx, cy, TILE_PX * 0.92);
        this._drawBanner(ctx, cx, cy + 30, `${pl.name}（廢墟）`, 'rgba(46, 40, 34, 0.88)', '#c4b8a6');
        continue;
      }

      const isMe = pl.id === this.viewerId;
      const isAlly = myAllies.includes(pl.id);

      drawShadow(cx, cy + 16, 30, 13);
      ctx.strokeStyle = isMe ? '#f2d07a' : isAlly ? '#5ec98a' : pl.color;
      ctx.lineWidth = isMe ? 3 : 2;
      ctx.beginPath();
      ctx.ellipse(cx, cy + 15, 31, 15, 0, 0, Math.PI * 2);
      ctx.stroke();

      const spr = pl.keepLv >= 5 ? 'castle_t3' : pl.keepLv >= 3 ? 'castle_t2' : 'castle_t1';
      drawSprite(spr, cx, cy - 6, TILE_PX * 1.12);

      if (pl.shieldLeft > 0) {
        const g = ctx.createRadialGradient(cx, cy - 6, 8, cx, cy, 35);
        g.addColorStop(0, 'rgba(255, 244, 205, 0.04)');
        g.addColorStop(1, 'rgba(244, 214, 138, 0.25)');
        ctx.fillStyle = g;
        ctx.strokeStyle = 'rgba(248, 226, 160, 0.78)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(cx, cy - 2, 34, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      if (pl.castleHp < pl.castleMaxHp) {
        const bw = 50;
        const ratio = Math.max(0, pl.castleHp / pl.castleMaxHp);
        ctx.fillStyle = 'rgba(28, 19, 12, 0.88)';
        ctx.fillRect(cx - bw / 2, cy - 40, bw, 5);
        ctx.fillStyle = ratio > 0.5 ? '#c99c42' : '#b83c32';
        ctx.fillRect(cx - bw / 2 + 1, cy - 39, (bw - 2) * ratio, 3);
      }

      const bg = isMe ? 'rgba(128, 86, 22, 0.94)' : isAlly ? 'rgba(38, 94, 64, 0.92)' : 'rgba(34, 24, 17, 0.88)';
      this._drawBanner(ctx, cx, cy + 32, `Lv.${pl.keepLv} ${pl.name}`, bg, isMe ? '#fff6db' : '#f4ead4', pl.color);
    }

    // 6. Active Marches
    for (const m of this.state.marches) {
      const fx = (m.fromX + 0.5) * TILE_PX;
      const fy = (m.fromY + 0.5) * TILE_PX;
      const tx = (m.toX + 0.5) * TILE_PX;
      const ty = (m.toY + 0.5) * TILE_PX;

      const isMine = m.ownerId === this.viewerId;
      const isAllyM = myAllies.includes(m.ownerId);
      const isHostileToMe = m.kind === 'attack' && m.targetId === this.viewerId;
      const lineColor = isHostileToMe ? '#d14338' : isMine ? '#f2cf78' : isAllyM ? '#62ca8c' : '#d6824b';

      ctx.save();
      ctx.strokeStyle = 'rgba(20, 14, 8, 0.42)';
      ctx.lineWidth = 4.2;
      ctx.setLineDash(m.kind === 'scout' ? [5, 5] : [10, 7]);
      ctx.beginPath();
      ctx.moveTo(fx, fy);
      ctx.lineTo(tx, ty);
      ctx.stroke();

      ctx.strokeStyle = lineColor;
      ctx.lineWidth = isHostileToMe || isMine ? 2.5 : 1.7;
      ctx.stroke();
      ctx.restore();

      const dur = Math.max(0.1, m.arriveAt - m.startedAt);
      const prog = Math.max(0, Math.min(1, (simSec - m.startedAt) / dur));
      const mx = fx + (tx - fx) * prog;
      const my = fy + (ty - fy) * prog;

      ctx.fillStyle = '#24180f';
      ctx.strokeStyle = lineColor;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(mx, my, m.kind === 'scout' ? 8 : 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      const ang = Math.atan2(ty - fy, tx - fx);
      ctx.fillStyle = '#fbf2db';
      ctx.beginPath();
      ctx.moveTo(mx + Math.cos(ang) * 6.5, my + Math.sin(ang) * 6.5);
      ctx.lineTo(mx + Math.cos(ang + 2.4) * 5, my + Math.sin(ang + 2.4) * 5);
      ctx.lineTo(mx + Math.cos(ang - 2.4) * 5, my + Math.sin(ang - 2.4) * 5);
      ctx.closePath();
      ctx.fill();
    }

    // 7. Selected Tile Highlight
    if (this.selectedTile) {
      const sx = this.selectedTile.x * TILE_PX;
      const sy = this.selectedTile.y * TILE_PX;
      ctx.strokeStyle = 'rgba(248, 226, 160, 0.92)';
      ctx.lineWidth = 2.6;
      ctx.strokeRect(sx + 3, sy + 3, TILE_PX - 6, TILE_PX - 6);
    }

    ctx.restore();
    this._renderMinimap();
  }

  _drawBanner(ctx, cx, cy, text, bgColor, textColor, dotColor = null) {
    ctx.font = '600 11.5px "Noto Serif TC", Georgia, serif';
    const tw = ctx.measureText(text).width;
    const padX = dotColor ? 16 : 11;
    const bw = tw + padX + 10;
    const bh = 21;
    ctx.fillStyle = bgColor;
    ctx.beginPath();
    ctx.roundRect(cx - bw / 2, cy - bh / 2, bw, bh, 6);
    ctx.fill();
    ctx.strokeStyle = 'rgba(232, 206, 152, 0.48)';
    ctx.lineWidth = 1;
    ctx.stroke();

    if (dotColor) {
      ctx.fillStyle = dotColor;
      ctx.beginPath();
      ctx.arc(cx - bw / 2 + 10, cy, 3.6, 0, Math.PI * 2);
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

    const cont = this.continentImg;
    if (cont && cont.complete && cont.naturalWidth > 0) {
      mc.drawImage(cont, 0, 0, mw, mh);
    } else {
      mc.fillStyle = '#5e7340';
      mc.fillRect(0, 0, mw, mh);
    }

    for (const op of this.state.outposts) {
      mc.fillStyle = op.kind === 'goldmine' ? '#f2c752' : '#aee070';
      mc.fillRect(op.x * scale, op.y * scale, Math.max(2.2, scale * 0.85), Math.max(2.2, scale * 0.85));
    }

    if (this.state.wonder?.enabled) {
      mc.fillStyle = '#fff7c2';
      mc.fillRect(this.state.wonder.x * scale - 2.5, this.state.wonder.y * scale - 2.5, 6.5, 6.5);
    }

    const myAllies = this.state.me ? this.state.me.allies : [];
    for (const pl of this.state.players) {
      if (!pl.alive) continue;
      const isMe = pl.id === this.viewerId;
      mc.fillStyle = isMe ? '#ffffff' : myAllies.includes(pl.id) ? '#5de094' : '#e04c40';
      const sz = isMe ? 5.2 : 3.6;
      mc.fillRect(pl.x * scale - sz / 2 + 1, pl.y * scale - sz / 2 + 1, sz, sz);
    }

    const halfW = this.viewW / 2 / this.zoom / TILE_PX;
    const halfH = this.viewH / 2 / this.zoom / TILE_PX;
    const vx = (this.camX / TILE_PX - halfW) * scale;
    const vy = (this.camY / TILE_PX - halfH) * scale;
    const vw = halfW * 2 * scale;
    const vh = halfH * 2 * scale;
    mc.strokeStyle = 'rgba(252, 236, 184, 0.92)';
    mc.lineWidth = 1.4;
    mc.strokeRect(vx, vy, vw, vh);
  }
}
