// Kingdom Wars — Full Hand-Painted 2D Canvas World Map (32x32+ Viewport Culled)
// Renders genuine painted oil-texture terrain (meadows, forests, rocky hills, sparkling rivers,
// stone wonder plaza) cached offscreen for 60fps low-CPU performance on mobile & tablets.

import { generateTerrainGrid } from './gameCore.js?v=20261229-3';
import { APP_VERSION } from './config.js?v=20261229-3';

const TILE_PX = 68; // Slightly richer world tile size for crisp painted landmarks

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
    this.terrainReady = false;
    this.occupiedKeySet = new Set();

    this.camX = 16 * TILE_PX;
    this.camY = 16 * TILE_PX;
    this.zoom = 0.88;
    this.minZoom = 0.36;
    this.maxZoom = 1.65;
    this.lowPower = false;

    this.state = null;
    this.viewerId = null;
    this.selectedTile = null;
    this.sprites = {};
    this.terrainTex = {};
    this.lastRenderTime = 0;
    this.lastStateAt = performance.now();

    // Pointer / touch gesture state
    this.pointers = new Map();
    this.dragging = false;
    this.dragMoved = false;
    this.dragStart = null;
    this.pinchDist0 = 0;
    this.pinchZoom0 = 1;

    this._loadAllArt();
    this._bindEvents();
  }

  _loadAllArt() {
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

    const terrainNames = [
      'grass_tile', 'meadow_patch', 'forest_1', 'forest_2', 'forest_3',
      'hill_1', 'hill_2', 'river_tex', 'wonder_plaza',
    ];
    let loadedCount = 0;
    const onTexLoad = () => {
      loadedCount += 1;
      if (loadedCount >= terrainNames.length) {
        this.terrainReady = true;
        if (this.terrainGrid) this._buildTerrainCache();
      }
    };
    for (const tn of terrainNames) {
      const img = new Image();
      img.decoding = 'async';
      img.onload = onTexLoad;
      img.onerror = onTexLoad;
      img.src = `assets/terrain/${tn}.webp?v=${APP_VERSION}`;
      this.terrainTex[tn] = img;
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
      // Record occupied landmarks so forest/hill stamps never clash underneath castles or outposts
      this.occupiedKeySet = new Set();
      for (const pl of state.players) this.occupiedKeySet.add(`${pl.x},${pl.y}`);
      for (const op of state.outposts) this.occupiedKeySet.add(`${op.x},${op.y}`);
      if (state.wonder) {
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            this.occupiedKeySet.add(`${state.wonder.x + dx},${state.wonder.y + dy}`);
          }
        }
      }
      this._buildTerrainCache();
      if (state.me) {
        this.centerOn(state.me.x, state.me.y, 0.94);
      }
    }
  }

  _buildTerrainCache() {
    const size = this.mapSize;
    const px = size * TILE_PX;
    const off = document.createElement('canvas');
    off.width = px;
    off.height = px;
    const c = off.getContext('2d');

    const grassImg = this.terrainTex.grass_tile;
    const meadowImg = this.terrainTex.meadow_patch;
    const rivImg = this.terrainTex.river_tex;
    const plazaImg = this.terrainTex.wonder_plaza;
    const forests = [this.terrainTex.forest_1, this.terrainTex.forest_2, this.terrainTex.forest_3];
    const hills = [this.terrainTex.hill_1, this.terrainTex.hill_2];

    const isImgOk = (im) => im && im.complete && im.naturalWidth > 0;

    // 1. Base painted rolling emerald meadow (tiled seamlessly)
    if (isImgOk(grassImg)) {
      const pat = c.createPattern(grassImg, 'repeat');
      c.fillStyle = pat;
      c.fillRect(0, 0, px, px);
    } else {
      c.fillStyle = '#6f874c';
      c.fillRect(0, 0, px, px);
    }

    // 2. Soft golden sunlit meadow patches for organic scale variety
    if (isImgOk(meadowImg)) {
      for (let y = 0; y < size; y += 2) {
        for (let x = 0; x < size; x += 2) {
          const h = ((x * 374761393) ^ (y * 668265263) ^ this.seed) >>> 0;
          if (h % 3 === 0) {
            const sz = TILE_PX * (2.2 + (h % 10) * 0.12);
            c.globalAlpha = 0.42;
            c.drawImage(meadowImg, x * TILE_PX - sz * 0.25, y * TILE_PX - sz * 0.25, sz, sz);
          }
        }
      }
      c.globalAlpha = 1;
    }

    // 3. Organic Painted River Ribbon (instead of blocky squares)
    const cx = Math.floor(size / 2);
    const cy = Math.floor(size / 2);
    const riverPts = [];
    for (let y = -1; y <= size + 1; y++) {
      const rx = y * 0.75 + size * 0.25 - Math.sin(y * 0.35) * 1.8;
      if (Math.hypot(rx - cx, y - cy) > 3.6) {
        riverPts.push({ x: (rx + 0.5) * TILE_PX, y: (y + 0.5) * TILE_PX });
      }
    }
    if (riverPts.length > 2) {
      const traceRiver = () => {
        c.beginPath();
        c.moveTo(riverPts[0].x, riverPts[0].y);
        for (let i = 1; i < riverPts.length - 1; i++) {
          const xc = (riverPts[i].x + riverPts[i + 1].x) / 2;
          const yc = (riverPts[i].y + riverPts[i + 1].y) / 2;
          c.quadraticCurveTo(riverPts[i].x, riverPts[i].y, xc, yc);
        }
      };
      c.save();
      c.lineCap = 'round';
      c.lineJoin = 'round';
      // Outer mossy-sand riverbank shadow
      traceRiver();
      c.strokeStyle = 'rgba(72, 62, 38, 0.48)';
      c.lineWidth = TILE_PX * 1.02;
      c.stroke();
      // Warm earthen bank
      traceRiver();
      c.strokeStyle = 'rgba(156, 138, 94, 0.62)';
      c.lineWidth = TILE_PX * 0.84;
      c.stroke();
      // Shimmering painted water texture fill
      traceRiver();
      c.strokeStyle = isImgOk(rivImg) ? c.createPattern(rivImg, 'repeat') : '#5d848b';
      c.lineWidth = TILE_PX * 0.64;
      c.stroke();
      c.restore();
    }

    // 4. Genuine Hand-Painted Forest Groves & Rocky Mountain Crags (only on unoccupied terrain tiles)
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        if (this.occupiedKeySet.has(`${x},${y}`)) continue;
        const t = this.terrainGrid[y * size + x];
        if (t !== 2 && t !== 3) continue;
        const hash = ((x * 73856093) ^ (y * 19349663) ^ this.seed) >>> 0;
        const wx = (x + 0.5) * TILE_PX + ((hash % 13) - 6);
        const wy = (y + 0.5) * TILE_PX + (((hash >> 4) % 13) - 6);

        if (t === 2) {
          const fImg = forests[hash % forests.length];
          if (isImgOk(fImg)) {
            const sz = TILE_PX * (1.28 + ((hash >> 8) % 24) * 0.012);
            c.drawImage(fImg, wx - sz / 2, wy - sz / 2, sz, sz);
          }
        } else if (t === 3) {
          const hImg = hills[hash % hills.length];
          if (isImgOk(hImg)) {
            const sz = TILE_PX * (1.22 + ((hash >> 8) % 20) * 0.012);
            c.drawImage(hImg, wx - sz / 2, wy - sz / 2, sz, sz);
          }
        }
      }
    }

    // 5. Whisper-soft cartographer grid overlay (barely visible, keeps coordinate sense without harsh boxes)
    c.strokeStyle = 'rgba(42, 30, 14, 0.085)';
    c.lineWidth = 1;
    c.beginPath();
    for (let i = 1; i < size; i++) {
      const p = i * TILE_PX + 0.5;
      c.moveTo(p, 0);
      c.lineTo(p, px);
      c.moveTo(0, p);
      c.lineTo(px, p);
    }
    c.stroke();

    // 6. Central Royal Wonder Stone Sanctuary Plaza (painted octagonal stone court)
    const wcx = (cx + 0.5) * TILE_PX;
    const wcy = (cy + 0.5) * TILE_PX;
    if (isImgOk(plazaImg)) {
      const psz = TILE_PX * 2.55;
      c.drawImage(plazaImg, wcx - psz / 2, wcy - psz / 2 + 4, psz, psz);
    }

    // 7. Ornate Map Frontier Frame
    c.strokeStyle = '#382413';
    c.lineWidth = 14;
    c.strokeRect(7, 7, px - 14, px - 14);
    c.strokeStyle = 'rgba(218, 178, 92, 0.65)';
    c.lineWidth = 2;
    c.strokeRect(16, 16, px - 32, px - 32);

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
    if (this.lowPower && nowMs - this.lastRenderTime < 48) return;
    this.lastRenderTime = nowMs;

    const ctx = this.ctx;
    const dpr = this.dpr || 1;
    const w = this.viewW;
    const h = this.viewH;

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#1f170f';
    ctx.fillRect(0, 0, w, h);

    ctx.translate(w / 2, h / 2);
    ctx.scale(this.zoom, this.zoom);
    ctx.translate(-this.camX, -this.camY);

    const halfW = w / 2 / this.zoom;
    const halfH = h / 2 / this.zoom;
    const minWX = Math.max(0, this.camX - halfW - TILE_PX);
    const minWY = Math.max(0, this.camY - halfH - TILE_PX);
    const maxWX = Math.min(this.mapSize * TILE_PX, this.camX + halfW + TILE_PX);
    const maxWY = Math.min(this.mapSize * TILE_PX, this.camY + halfH + TILE_PX);

    // 1. Blit visible viewport slice of full hand-painted terrain cache
    const sw = maxWX - minWX;
    const sh = maxWY - minWY;
    if (sw > 0 && sh > 0) {
      ctx.drawImage(this.terrainCache, minWX, minWY, sw, sh, minWX, minWY, sw, sh);
    }

    const me = this.state.me;
    const myAllies = me ? me.allies : [];
    const subSec = Math.min(1.2, (nowMs - this.lastStateAt) / 1000);
    const simSec = this.state.elapsedSec + subSec;

    const drawGroundedShadow = (cx, cy, rx, ry) => {
      ctx.fillStyle = 'rgba(20, 14, 7, 0.34)';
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

    // 2. Resource Outposts (Goldmines & Farmsteads)
    for (const op of this.state.outposts) {
      if (!inView(op.x, op.y)) continue;
      const cx = (op.x + 0.5) * TILE_PX;
      const cy = (op.y + 0.5) * TILE_PX;
      drawGroundedShadow(cx, cy + 16, 26, 12);
      drawSprite(op.kind === 'goldmine' ? 'goldmine' : 'farmstead', cx, cy - 2, TILE_PX * 1.02);

      if (op.ownerId) {
        const owner = this.state.players.find((pl) => pl.id === op.ownerId);
        ctx.fillStyle = owner ? owner.color : '#c99635';
        ctx.strokeStyle = '#f8ecd0';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(cx + 22, cy - 22, 6.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }

    // 3. Central Royal Wonder Citadel
    const wonder = this.state.wonder;
    if (wonder && wonder.enabled && inView(wonder.x, wonder.y)) {
      const cx = (wonder.x + 0.5) * TILE_PX;
      const cy = (wonder.y + 0.5) * TILE_PX;
      drawGroundedShadow(cx, cy + 20, 42, 18);
      if (!this.lowPower && wonder.unlocked) {
        const pulse = 0.5 + 0.5 * Math.sin(nowMs * 0.004);
        ctx.strokeStyle = `rgba(242, 200, 91, ${0.42 + pulse * 0.45})`;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.ellipse(cx, cy + 12, 46, 26, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      drawSprite('wonder', cx, cy - 8, TILE_PX * 1.48);
      const wOwner = wonder.ownerId ? this.state.players.find((p) => p.id === wonder.ownerId) : null;
      const label = wonder.unlocked
        ? wOwner
          ? `王座・${wOwner.name} (${Math.floor((wonder.holdSec / wonder.holdTargetSec) * 100)}%)`
          : '中央王座奇觀（可爭奪）'
        : `王座封印 (${wonder.unlockLeft}s)`;
      this._drawBanner(ctx, cx, cy + 38, label, wOwner ? wOwner.color : '#7b5314', '#fff2cb');
    }

    // 4. Player Castles
    for (const pl of this.state.players) {
      if (!inView(pl.x, pl.y)) continue;
      const cx = (pl.x + 0.5) * TILE_PX;
      const cy = (pl.y + 0.5) * TILE_PX;

      if (!pl.alive) {
        drawGroundedShadow(cx, cy + 14, 24, 11);
        drawSprite('ruins', cx, cy, TILE_PX * 0.94);
        this._drawBanner(ctx, cx, cy + 30, `${pl.name}（廢墟）`, '#3a332c', '#b7aa99');
        continue;
      }

      const isMe = pl.id === this.viewerId;
      const isAlly = myAllies.includes(pl.id);

      drawGroundedShadow(cx, cy + 15, 30, 14);
      // Heraldic territory ring
      ctx.strokeStyle = isMe ? '#f2c85b' : isAlly ? '#55c984' : pl.color;
      ctx.lineWidth = isMe ? 3.2 : 2.2;
      ctx.beginPath();
      ctx.ellipse(cx, cy + 15, 31, 16, 0, 0, Math.PI * 2);
      ctx.stroke();

      const spr = pl.keepLv >= 5 ? 'castle_t3' : pl.keepLv >= 3 ? 'castle_t2' : 'castle_t1';
      drawSprite(spr, cx, cy - 5, TILE_PX * 1.14);

      // Peace shield golden dome
      if (pl.shieldLeft > 0) {
        const g = ctx.createRadialGradient(cx, cy - 6, 8, cx, cy, 34);
        g.addColorStop(0, 'rgba(255, 236, 175, 0.04)');
        g.addColorStop(1, 'rgba(242, 206, 112, 0.28)');
        ctx.fillStyle = g;
        ctx.strokeStyle = 'rgba(246, 220, 138, 0.82)';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(cx, cy - 2, 33, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      if (pl.castleHp < pl.castleMaxHp) {
        const bw = 48;
        const ratio = Math.max(0, pl.castleHp / pl.castleMaxHp);
        ctx.fillStyle = '#25170f';
        ctx.fillRect(cx - bw / 2, cy - 38, bw, 5);
        ctx.fillStyle = ratio > 0.5 ? '#c99635' : '#b83227';
        ctx.fillRect(cx - bw / 2 + 1, cy - 37, (bw - 2) * ratio, 3);
      }

      const bg = isMe ? '#8c5d12' : isAlly ? '#246644' : '#302015';
      const tag = `Lv.${pl.keepLv} ${pl.name}`;
      this._drawBanner(ctx, cx, cy + 31, tag, bg, isMe ? '#fff4cf' : '#f2e4c7', pl.color);
    }

    // 5. Active Marches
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

      ctx.save();
      ctx.strokeStyle = 'rgba(20, 12, 6, 0.45)';
      ctx.lineWidth = 4.5;
      ctx.setLineDash(m.kind === 'scout' ? [5, 5] : [11, 7]);
      ctx.beginPath();
      ctx.moveTo(fx, fy);
      ctx.lineTo(tx, ty);
      ctx.stroke();

      ctx.strokeStyle = lineColor;
      ctx.lineWidth = isHostileToMe || isMine ? 2.6 : 1.8;
      ctx.stroke();
      ctx.restore();

      const dur = Math.max(0.1, m.arriveAt - m.startedAt);
      const prog = Math.max(0, Math.min(1, (simSec - m.startedAt) / dur));
      const mx = fx + (tx - fx) * prog;
      const my = fy + (ty - fy) * prog;

      ctx.fillStyle = '#25170e';
      ctx.strokeStyle = lineColor;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(mx, my, m.kind === 'scout' ? 8 : 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      const ang = Math.atan2(ty - fy, tx - fx);
      ctx.fillStyle = '#f8ecd0';
      ctx.beginPath();
      ctx.moveTo(mx + Math.cos(ang) * 6.5, my + Math.sin(ang) * 6.5);
      ctx.lineTo(mx + Math.cos(ang + 2.4) * 5.2, my + Math.sin(ang + 2.4) * 5.2);
      ctx.lineTo(mx + Math.cos(ang - 2.4) * 5.2, my + Math.sin(ang - 2.4) * 5.2);
      ctx.closePath();
      ctx.fill();
    }

    // 6. Selected Tile Selection Bracket
    if (this.selectedTile) {
      const sx = this.selectedTile.x * TILE_PX;
      const sy = this.selectedTile.y * TILE_PX;
      ctx.strokeStyle = '#f8e096';
      ctx.lineWidth = 3;
      ctx.strokeRect(sx + 3, sy + 3, TILE_PX - 6, TILE_PX - 6);
    }

    ctx.restore();
    this._renderMinimap();
  }

  _drawBanner(ctx, cx, cy, text, bgColor, textColor, dotColor = null) {
    ctx.font = 'bold 11.5px "Noto Serif TC", Georgia, serif';
    const tw = ctx.measureText(text).width;
    const padX = dotColor ? 15 : 10;
    const bw = tw + padX + 8;
    const bh = 20;
    ctx.fillStyle = bgColor;
    ctx.globalAlpha = 0.94;
    ctx.beginPath();
    ctx.roundRect(cx - bw / 2, cy - bh / 2, bw, bh, 5);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = 'rgba(226, 188, 102, 0.8)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    if (dotColor) {
      ctx.fillStyle = dotColor;
      ctx.beginPath();
      ctx.arc(cx - bw / 2 + 9, cy, 3.8, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = textColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, cx + (dotColor ? 5 : 0), cy + 0.5);
  }

  _renderMinimap() {
    if (!this.miniCtx || !this.state || !this.terrainCache) return;
    const mc = this.miniCtx;
    const mw = this.miniCanvas.width;
    const mh = this.miniCanvas.height;
    const scale = mw / this.mapSize;

    // Draw scaled painted world terrain directly into minimap!
    mc.drawImage(this.terrainCache, 0, 0, mw, mh);

    for (const op of this.state.outposts) {
      mc.fillStyle = op.kind === 'goldmine' ? '#f0c44d' : '#a8de68';
      mc.fillRect(op.x * scale, op.y * scale, Math.max(2.2, scale * 0.9), Math.max(2.2, scale * 0.9));
    }

    if (this.state.wonder?.enabled) {
      mc.fillStyle = '#fff5b8';
      mc.fillRect(this.state.wonder.x * scale - 2.5, this.state.wonder.y * scale - 2.5, 7, 7);
    }

    const myAllies = this.state.me ? this.state.me.allies : [];
    for (const pl of this.state.players) {
      if (!pl.alive) continue;
      const isMe = pl.id === this.viewerId;
      mc.fillStyle = isMe ? '#ffffff' : myAllies.includes(pl.id) ? '#55e08e' : '#df463b';
      const sz = isMe ? 5.5 : 3.8;
      mc.fillRect(pl.x * scale - sz / 2 + 1, pl.y * scale - sz / 2 + 1, sz, sz);
    }

    const halfW = this.viewW / 2 / this.zoom / TILE_PX;
    const halfH = this.viewH / 2 / this.zoom / TILE_PX;
    const vx = (this.camX / TILE_PX - halfW) * scale;
    const vy = (this.camY / TILE_PX - halfH) * scale;
    const vw = halfW * 2 * scale;
    const vh = halfH * 2 * scale;
    mc.strokeStyle = '#f8e096';
    mc.lineWidth = 1.5;
    mc.strokeRect(vx, vy, vw, vh);
  }
}
