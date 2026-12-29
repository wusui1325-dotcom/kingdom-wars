// Kingdom Wars — Full-Screen Bespoke Building Halls Renderer (v20261229-5)
// Uses dedicated AI-painted architectural scenes, framed oil troop portraits, and spacious editorial UI.

import {
  APP_VERSION,
  BUILDINGS,
  TROOPS,
  TROOP_IDS,
  TECHS,
  TECH_IDS,
  MAX_BUILDING_LEVEL,
  getBuildingUpgradeCost,
  getBuildingUpgradeTime,
} from './config.js?v=20261229-5';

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

function getNextLevelComparison(type, lv) {
  const b = BUILDINGS[type];
  const next = Math.min(MAX_BUILDING_LEVEL, lv + 1);
  const isMax = lv >= MAX_BUILDING_LEVEL;
  const rows = [];

  if (type === 'keep') {
    rows.push(['基礎稅收', `+${b.goldPerSec[lv]}/s`, isMax ? null : `+${b.goldPerSec[next]}/s`]);
    rows.push(['出征佇列上限', `${b.marchSlots[lv]} 隊`, isMax ? null : `${b.marchSlots[next]} 隊`]);
    rows.push(['主城核心耐久', `${b.maxHp[lv]}`, isMax ? null : `${b.maxHp[next]}`]);
    rows.push(['其他建築等級上限', `Lv.${lv}`, isMax ? null : `Lv.${next}`]);
  } else if (type === 'market') {
    rows.push(['本市集金幣產量', `+${b.goldPerSec[lv]}/s`, isMax ? null : `+${b.goldPerSec[next]}/s`]);
    rows.push(['每分鐘稅收', `+${b.goldPerSec[lv] * 60}`, isMax ? null : `+${b.goldPerSec[next] * 60}`]);
  } else if (type === 'farm') {
    rows.push(['本農田糧食產量', `+${b.foodPerSec[lv]}/s`, isMax ? null : `+${b.foodPerSec[next]}/s`]);
    rows.push(['糧倉儲量上限', `+${b.foodCap[lv]}`, isMax ? null : `+${b.foodCap[next]}`]);
  } else if (type === 'barracks') {
    rows.push(['部隊兵階', b.tierLabel[lv], isMax ? null : b.tierLabel[next]]);
    rows.push(['訓練速度倍率', `${b.trainSpeedBonus[lv]}x`, isMax ? null : `${b.trainSpeedBonus[next]}x`]);
    rows.push(['全兵種戰力倍率', `${b.tierMult[lv]}x`, isMax ? null : `${b.tierMult[next]}x`]);
  } else if (type === 'wall') {
    rows.push(['城牆基礎耐久', `${b.wallHp[lv]}`, isMax ? null : `${b.wallHp[next]}`]);
    rows.push(['守軍防禦加成', `+${Math.round(b.defenseBonus[lv] * 100)}%`, isMax ? null : `+${Math.round(b.defenseBonus[next] * 100)}%`]);
    rows.push(['箭塔戰前齊射', `${b.towerVolley[lv]}`, isMax ? null : `${b.towerVolley[next]}`]);
  } else if (type === 'hospital') {
    rows.push(['傷兵收容上限', `${b.capacity[lv]} 人`, isMax ? null : `${b.capacity[next]} 人`]);
    rows.push(['陣亡轉傷兵率', `${Math.round(b.saveRate[lv] * 100)}%`, isMax ? null : `${Math.round(b.saveRate[next] * 100)}%`]);
  } else if (type === 'academy') {
    rows.push(['科技研發速度', `${b.researchSpeed[lv]}x`, isMax ? null : `${b.researchSpeed[next]}x`]);
    rows.push(['可解鎖科技門檻', `學院 Lv.${lv}`, isMax ? null : `學院 Lv.${next}`]);
  } else if (type === 'watchtower') {
    rows.push(['偵察情報深度', `${b.scoutLevel[lv]} 階`, isMax ? null : `${b.scoutLevel[next]} 階`]);
    rows.push(['來襲敵軍探查', lv >= 3 ? '詳見兵種' : lv >= 2 ? '估算人數' : lv >= 1 ? '抵達預警' : '無預警', isMax ? null : next >= 3 ? '詳見兵種' : next >= 2 ? '估算人數' : '抵達預警']);
  }
  return rows;
}

export function renderFullScreenBuildingHall(st, slotId, handlers) {
  const me = st?.me;
  if (!me) return;
  const rates = me.rates;
  const slot = me.slots.find((s) => s.slotId === slotId);
  if (!slot) return;
  const b = BUILDINGS[slot.type];
  const buildingQ = me.buildQueue.find((q) => q.slotId === slotId);
  const hallBgUrl = `${b.hallBg || 'assets/bg/hall_throne.webp'}?v=${APP_VERSION}`;

  // Apply building-specific painted architectural scene behind the hall!
  const bgEl = document.getElementById('hall-backdrop');
  if (bgEl) bgEl.style.backgroundImage = `url('${hallBgUrl}')`;

  document.getElementById('hall-title').textContent = b.hallTitle || b.name;
  document.getElementById('hall-subtitle').textContent = `${slot.label} ・ ${
    slot.level === 0 ? '待建空地' : `等級 Lv.${slot.level} / ${MAX_BUILDING_LEVEL}`
  }`;
  document.getElementById('hall-gold').textContent = Math.floor(me.gold).toLocaleString();
  document.getElementById('hall-food').textContent = `${Math.floor(me.food).toLocaleString()}/${rates.foodCap}`;
  document.getElementById('hall-food-pill').classList.toggle('danger', rates.famineStage > 0 || me.food < 30);

  const nextLv = slot.level + 1;
  const isMax = slot.level >= MAX_BUILDING_LEVEL;
  const cost = isMax ? 0 : getBuildingUpgradeCost(slot.type, nextLv);
  const dur = isMax ? 0 : getBuildingUpgradeTime(slot.type, nextLv, st.settings.speedMult);
  const needKeep = slot.type !== 'keep' && nextLv > rates.keepLv;

  const compareRows = getNextLevelComparison(slot.type, slot.level)
    .map(
      ([lbl, cur, nxt]) => `
      <div class="upg-row">
        <span>${lbl}</span>
        <span><strong>${cur}</strong>${nxt ? ` <span class="upg-delta">▸ ${nxt}</span>` : ''}</span>
      </div>
    `
    )
    .join('');

  let upgradeActionHtml = '';
  if (buildingQ) {
    const left = Math.max(1, Math.ceil(buildingQ.endsAt - st.elapsedSec));
    const pct = Math.max(5, Math.min(100, ((st.elapsedSec - buildingQ.startedAt) / Math.max(0.5, buildingQ.endsAt - buildingQ.startedAt)) * 100));
    upgradeActionHtml = `
      <div style="display:flex;flex-direction:column;gap:8px;">
        <div style="display:flex;justify-content:space-between;font-size:13px;font-weight:600;">
          <span>正在施工：升至 Lv.${buildingQ.targetLevel}</span>
          <span style="color:var(--burgundy);">剩餘 ${left} 秒</span>
        </div>
        <div class="meter-bar"><div class="meter-fill meter-gold" style="width:${pct}%"></div></div>
      </div>
    `;
  } else if (isMax) {
    upgradeActionHtml = `<div class="stat-mini" style="text-align:center;"><strong>已臻至最高等級 Lv.${MAX_BUILDING_LEVEL}</strong></div>`;
  } else {
    const canAfford = me.gold >= cost && !needKeep && me.buildQueue.length < 2;
    const reason = needKeep
      ? `需先將中央主堡升至 Lv.${nextLv}`
      : me.buildQueue.length >= 2
      ? '工程佇列已滿（最多同時施工 2 項）'
      : me.gold < cost
      ? `尚缺 ${Math.ceil(cost - me.gold)} 金幣`
      : '';
    upgradeActionHtml = `
      <button id="hall-btn-upgrade" class="action-btn action-btn-gold" style="width:100%;" ${canAfford ? '' : 'disabled'}>
        ${slot.level === 0 ? '動工興建' : `升級至 Lv.${nextLv}`} ・ ${cost} 金（${dur}s）
      </button>
      ${reason ? `<div style="font-size:12.5px;color:var(--burgundy);text-align:center;font-weight:600;">${reason}</div>` : ''}
    `;
  }

  let mainPanelHtml = '';

  if (slot.type === 'keep') {
    const meMap = st.players.find((p) => p.id === me.id);
    const activeMarches = st.marches.filter((m) => m.ownerId === me.id && m.kind !== 'scout').length;
    const myOutposts = st.outposts.filter((o) => o.ownerId === me.id).length;
    const shieldLeft = Math.max(0, Math.ceil(me.shieldUntil - st.elapsedSec));
    const hpPct = Math.round((me.castleHp / Math.max(1, me.castleMaxHp)) * 100);

    mainPanelHtml = `
      <div class="hall-section-head">
        <h3>王國政務與軍力總覽</h3>
        <span class="hall-section-sub">世界座標 (${me.x}, ${me.y}) ・ 總國力 ${(meMap?.power || 0).toLocaleString()}</span>
      </div>

      <div class="kpi-grid-4">
        <div class="kpi-card">
          <span>金幣稅收</span>
          <strong>+${Math.round(rates.goldProd * 60)}/分</strong>
          <small>+${rates.goldProd.toFixed(1)} 金/秒</small>
        </div>
        <div class="kpi-card">
          <span>淨糧食盈虧</span>
          <strong style="color:${rates.netFood >= 0 ? 'var(--sage)' : 'var(--burgundy)'}">${rates.netFood >= 0 ? '+' : ''}${Math.round(rates.netFood * 60)}/分</strong>
          <small style="color:var(--ink-secondary)">產 ${rates.foodProd.toFixed(1)} / 耗 ${rates.upkeep.toFixed(1)}</small>
        </div>
        <div class="kpi-card">
          <span>出征佇列</span>
          <strong>${activeMarches} / ${rates.marchSlots} 隊</strong>
          <small>佔領據點 ${myOutposts} 處</small>
        </div>
        <div class="kpi-card">
          <span>軍隊士氣</span>
          <strong style="color:${rates.famineStage === 0 ? 'var(--sage)' : 'var(--burgundy)'}">${Math.round(rates.moraleMult * 100)}%</strong>
          <small style="color:var(--ink-secondary)">${shieldLeft > 0 ? `和平護盾 ${shieldLeft}s` : '已進入自由征戰期'}</small>
        </div>
      </div>

      <div>
        <div style="display:flex;justify-content:space-between;font-size:13.5px;font-weight:600;margin-bottom:7px;">
          <span>主城核心耐久（歸零即王國淪陷）</span>
          <span>${me.castleHp} / ${me.castleMaxHp} (${hpPct}%)</span>
        </div>
        <div class="meter-bar"><div class="meter-fill ${hpPct > 50 ? 'meter-emerald' : 'meter-crimson'}" style="width:${hpPct}%"></div></div>
      </div>

      <div class="hall-section-head" style="margin-top:4px;">
        <h3>常備軍團編制</h3>
        <span class="hall-section-sub">全軍總兵力 ${rates.totalTroopsCount} 人（城內 + 行軍 + 駐點）</span>
      </div>
      <div class="kpi-grid-4">
        ${TROOP_IDS.map((tid) => {
          const tr = TROOPS[tid];
          return `
            <div class="kpi-card" style="display:flex;align-items:center;gap:11px;">
              <img src="${tr.icon}?v=${APP_VERSION}" alt="" class="portrait-frame" style="width:48px;height:48px;" />
              <div>
                <span>${tr.short}</span>
                <strong>${me.troops[tid] || 0}</strong>
              </div>
            </div>
          `;
        }).join('')}
      </div>

      <div class="world-action-grid" style="margin-top:4px;">
        <button id="hall-go-world" class="world-act-btn act-attack"><img src="assets/icons/map.webp?v=${APP_VERSION}" alt="" />前往 32×32 世界地圖</button>
        <button id="hall-go-dip" class="world-act-btn act-pm"><img src="assets/icons/mail.webp?v=${APP_VERSION}" alt="" />開啟外交與同盟 (${me.allies.length})</button>
      </div>
    `;
  } else if (slot.type === 'barracks') {
    const tierLabel = b.tierLabel[rates.barracksLv] || '未建';
    const queueHtml =
      me.trainQueue.length === 0
        ? `<div class="stat-mini" style="text-align:center;color:var(--ink-secondary);">校場目前空閒，請於上方選擇兵種進行徵召。</div>`
        : me.trainQueue
            .map((tq, idx) => {
              const tr = TROOPS[tq.troopId];
              const pct = idx === 0 ? Math.min(100, Math.round(((tq.count - tq.remaining + tq.progressSec / tq.secPerUnit) / tq.count) * 100)) : 0;
              return `
                <div class="troop-row">
                  <img src="${tr.icon}?v=${APP_VERSION}" alt="" class="portrait-frame" />
                  <div class="troop-meta">
                    <strong>${idx === 0 ? '正在訓練' : `佇列 #${idx + 1}`}：${tr.name}（剩餘 ${tq.remaining} / ${tq.count}）</strong>
                    <div class="meter-bar" style="height:7px;margin-top:6px;"><div class="meter-fill meter-gold" style="width:${pct}%"></div></div>
                  </div>
                </div>
              `;
            })
            .join('');

    mainPanelHtml = `
      <div class="hall-section-head">
        <h3>徵兵與兵種克制總覽</h3>
        <span class="hall-section-sub">目前兵階：${tierLabel} ・ 佇列 ${me.trainQueue.length} / 4</span>
      </div>

      <div class="counter-banner">
        <div><strong>克制鐵律（+38% 傷害）：</strong>重盾步兵 ▸ 克制 ▸ 長弓手 ▸ 克制 ▸ 重甲騎士 ▸ 克制 ▸ 重盾步兵</div>
        <div><strong>攻城特化：</strong>衝車對城牆與主城耐久造成 2.8 倍破壞</div>
      </div>

      <div class="troop-hall-grid">
        ${TROOP_IDS.map((tid) => {
          const tr = TROOPS[tid];
          const locked = tid === 'siege' && rates.barracksLv < 2;
          const tierM = b.tierMult[rates.barracksLv] || 1;
          const maxBuy = Math.min(200, Math.floor(me.gold / tr.costGold));
          return `
            <div class="troop-hall-card">
              <div class="troop-hall-top">
                <img src="${tr.icon}?v=${APP_VERSION}" alt="${tr.name}" class="portrait-frame" />
                <div>
                  <div class="troop-hall-name">${tr.name}</div>
                  <div class="troop-hall-role">${tr.roleDesc}</div>
                  <span class="troop-hall-owned">城內駐守：${me.troops[tid] || 0} 人 ・ 耗糧 ${tr.upkeepFood}/s</span>
                </div>
              </div>
              <div class="troop-stats-bars">
                <div class="tstat-box"><span>攻擊</span><strong>${Math.round(tr.atk * tierM)}</strong></div>
                <div class="tstat-box"><span>防禦</span><strong>${Math.round(tr.def * tierM)}</strong></div>
                <div class="tstat-box"><span>生命</span><strong>${Math.round(tr.hp * tierM)}</strong></div>
                <div class="tstat-box"><span>造價</span><strong>${tr.costGold}金</strong></div>
              </div>
              ${
                locked
                  ? `<div style="padding:9px;text-align:center;background:rgba(142,50,42,0.08);border-radius:8px;color:var(--burgundy);font-size:12.5px;font-weight:600;">需將兵營升級至 Lv.2 解鎖攻城衝車</div>`
                  : `
                  <div class="troop-btns" style="flex-wrap:nowrap;">
                    ${[1, 5, 10, 25]
                      .map(
                        (cnt) =>
                          `<button class="mini-train-btn" style="flex:1;white-space:nowrap;padding:7px 4px;" title="花費 ${tr.costGold * cnt} 金幣" data-hall-train="${tid}" data-cnt="${cnt}" ${
                            me.gold < tr.costGold * cnt || me.trainQueue.length >= 4 ? 'disabled' : ''
                          }>+${cnt}</button>`
                      )
                      .join('')}
                    <button class="mini-train-btn" style="flex:1.25;white-space:nowrap;padding:7px 4px;background:var(--burgundy);" title="徵召最大可負擔數量 (${maxBuy})" data-hall-train="${tid}" data-cnt="${Math.max(1, maxBuy)}" ${
                      maxBuy < 1 || me.trainQueue.length >= 4 ? 'disabled' : ''
                    }>最大(${maxBuy})</button>
                  </div>
                  `
              }
            </div>
          `;
        }).join('')}
      </div>

      <div class="hall-section-head">
        <h3>校場訓練佇列</h3>
        <span class="hall-section-sub">升級兵營可顯著提升徵召速度</span>
      </div>
      ${queueHtml}
    `;
  } else if (slot.type === 'academy') {
    const branches = ['內政', '軍事', '兵法'];
    const activeRq = me.researchQueue;
    let rqBanner = '';
    if (activeRq) {
      const left = Math.max(1, Math.ceil(activeRq.endsAt - st.elapsedSec));
      const pct = Math.max(5, Math.min(100, ((st.elapsedSec - activeRq.startedAt) / Math.max(0.5, activeRq.endsAt - activeRq.startedAt)) * 100));
      rqBanner = `
        <div class="upgrade-compare-box">
          <div class="upg-row">
            <strong>正在星象塔研發：${TECHS[activeRq.techId].name} Lv.${activeRq.targetLevel}</strong>
            <strong style="color:var(--burgundy);">剩餘 ${left} 秒</strong>
          </div>
          <div class="meter-bar"><div class="meter-fill meter-gold" style="width:${pct}%"></div></div>
        </div>
      `;
    }

    mainPanelHtml = `
      <div class="hall-section-head">
        <h3>皇家科技樹・三系典籍</h3>
        <span class="hall-section-sub">學院 Lv.${rates.academyLv} ・ 研發提速 ${b.researchSpeed[rates.academyLv] || 1}x</span>
      </div>
      ${rqBanner}
      ${
        rates.academyLv < 1
          ? `<div class="report-card alert"><h4>戰爭學院尚未落成</h4><p>請先於左側點擊「動工興建」落成學院 Lv.1，即可開啟六大王國科技研發。</p></div>`
          : ''
      }
      <div class="tech-branch-grid">
        ${branches
          .map((br) => {
            const list = TECH_IDS.filter((id) => TECHS[id].branch === br);
            return `
              <div class="tech-branch-col">
                <div class="branch-title">${br}典籍</div>
                ${list
                  .map((tid) => {
                    const t = TECHS[tid];
                    const lv = me.techs[tid] || 0;
                    const max = lv >= t.maxLevel;
                    const costT = max ? 0 : t.costs[lv];
                    const reqA = max ? 0 : t.reqAcademy[lv];
                    const canDo = !max && !activeRq && rates.academyLv >= reqA && me.gold >= costT;
                    const isCur = activeRq?.techId === tid;
                    return `
                      <div class="tech-card">
                        <div style="display:flex;justify-content:space-between;align-items:center;">
                          <strong style="font-family:var(--font-serif);font-size:15.5px;">${t.name}</strong>
                          <span style="font-size:12px;font-weight:700;color:#855e22;">Lv.${lv}/${t.maxLevel}</span>
                        </div>
                        <div class="tech-pips">
                          ${Array.from({ length: t.maxLevel }, (_, i) => `<div class="tech-pip ${i < lv ? 'filled' : ''}"></div>`).join('')}
                        </div>
                        <p style="margin:0;font-size:12.5px;color:var(--ink-secondary);line-height:1.5;">${t.desc}</p>
                        ${
                          isCur
                            ? `<button class="action-btn action-btn-muted" style="width:100%;padding:8px;font-size:13px;" disabled>正在研發中...</button>`
                            : max
                            ? `<div style="text-align:center;font-size:12.5px;font-weight:700;color:var(--sage);padding:6px;">已研習至滿級</div>`
                            : `<button class="action-btn action-btn-gold" style="width:100%;padding:8px;font-size:13px;" data-hall-tech="${tid}" ${
                                canDo ? '' : 'disabled'
                              }>${rates.academyLv < reqA ? `需學院 Lv.${reqA}` : `研發 Lv.${lv + 1} ・ ${costT} 金`}</button>`
                        }
                      </div>
                    `;
                  })
                  .join('')}
              </div>
            `;
          })
          .join('')}
      </div>
    `;
  } else if (slot.type === 'market') {
    const allMarkets = me.slots.filter((s) => s.type === 'market');
    const maxMLv = Math.max(...allMarkets.map((m) => m.level));
    const exCost = rates.grainExchangeCost;

    mainPanelHtml = `
      <div class="hall-section-head">
        <h3>全城商坊切換</h3>
        <span class="hall-section-sub">總金幣產量：+${rates.goldProd.toFixed(1)}/s（+${Math.round(rates.goldProd * 60)}/分）</span>
      </div>
      <div class="slot-switch-strip">
        ${allMarkets
          .map(
            (ms) =>
              `<button class="slot-pill-btn ${ms.slotId === slotId ? 'active' : ''}" data-hall-switch="${ms.slotId}">${ms.label}（${
                ms.level === 0 ? '空地' : `Lv.${ms.level}`
              }）</button>`
          )
          .join('')}
      </div>

      <div class="hall-section-head" style="margin-top:4px;">
        <h3>皇家緊急糧市（以金換糧・化解饑荒）</h3>
        <span class="hall-section-sub">${
          maxMLv >= 3 ? '已享 Lv.3 皇家平準最惠價' : maxMLv >= 2 ? '已享 Lv.2 商會優惠價' : '市集升至 Lv.2 / Lv.3 可降換糧成本'
        }</span>
      </div>

      <div class="kpi-grid-4">
        <div class="kpi-card"><span>當前匯率</span><strong>${exCost} 金 / 200糧</strong><small>即時入倉</small></div>
        <div class="kpi-card"><span>當前糧倉</span><strong>${Math.floor(me.food)}</strong><small>上限 ${rates.foodCap}</small></div>
        <div class="kpi-card"><span>王室稅法科技</span><strong>+${(me.techs.taxation || 0) * 18}%</strong><small>學院內政加成</small></div>
        <div class="kpi-card"><span>主堡基礎稅</span><strong>+${BUILDINGS.keep.goldPerSec[rates.keepLv]}/s</strong><small>隨主堡成長</small></div>
      </div>

      <div class="world-action-grid">
        <button id="hall-buy-food-1" class="action-btn action-btn-emerald" style="width:100%;" ${me.gold >= exCost ? '' : 'disabled'}>
          急購 200 糧食（耗 ${exCost} 金幣）
        </button>
        <button id="hall-buy-food-3" class="action-btn action-btn-gold" style="width:100%;" ${me.gold >= exCost * 3 ? '' : 'disabled'}>
          大宗採購 600 糧食（耗 ${exCost * 3} 金幣）
        </button>
      </div>
    `;
  } else if (slot.type === 'farm') {
    const allFarms = me.slots.filter((s) => s.type === 'farm');
    const fillPct = Math.min(100, Math.round((me.food / Math.max(1, rates.foodCap)) * 100));
    const ratioPct = Math.min(100, Math.round((rates.upkeep / Math.max(0.1, rates.foodProd)) * 100));

    mainPanelHtml = `
      <div class="hall-section-head">
        <h3>全城農田切換</h3>
        <span class="hall-section-sub">總產糧 +${rates.foodProd.toFixed(1)}/s ｜ 軍隊耗糧 -${rates.upkeep.toFixed(1)}/s</span>
      </div>
      <div class="slot-switch-strip">
        ${allFarms
          .map(
            (fs) =>
              `<button class="slot-pill-btn ${fs.slotId === slotId ? 'active' : ''}" data-hall-switch="${fs.slotId}">${fs.label}（${
                fs.level === 0 ? '空地' : `Lv.${fs.level}`
              }）</button>`
          )
          .join('')}
      </div>

      <div class="upgrade-compare-box">
        <div class="upg-row">
          <strong>糧倉儲量現況</strong>
          <strong>${Math.floor(me.food)} / ${rates.foodCap}（${fillPct}%）</strong>
        </div>
        <div class="meter-bar"><div class="meter-fill ${fillPct < 15 ? 'meter-crimson' : 'meter-emerald'}" style="width:${fillPct}%"></div></div>
        <div class="upg-row" style="margin-top:6px;">
          <span>軍糧消耗佔總產糧比例</span>
          <strong style="color:${ratioPct > 100 ? 'var(--burgundy)' : 'var(--sage)'}">${ratioPct}%（淨值 ${rates.netFood >= 0 ? '+' : ''}${rates.netFood.toFixed(1)}/s）</strong>
        </div>
      </div>

      <div class="hall-section-head">
        <h3>軍糧與饑荒法典</h3>
        <span class="hall-section-sub">精耕糧儲科技 Lv.${me.techs.granary || 0}（減耗 ${(me.techs.granary || 0) * 10}%）</span>
      </div>
      <div class="tech-branch-grid">
        <div class="tech-card" style="border-color:${rates.famineStage === 0 ? 'var(--sage)' : ''}">
          <strong style="color:var(--sage)">糧草充盈（正常）</strong>
          <p style="margin:0;font-size:12.5px;color:var(--ink-secondary);line-height:1.5;">糧食大於 0 時全軍士氣 100%，發揮完整攻防戰力。</p>
        </div>
        <div class="tech-card" style="border-color:${rates.famineStage === 1 ? 'var(--gold-muted)' : ''}">
          <strong style="color:#855e22">缺糧警戒（0–30秒）</strong>
          <p style="margin:0;font-size:12.5px;color:var(--ink-secondary);line-height:1.5;">糧食歸零後士氣動搖，全軍攻防下降 15%，請立即補糧。</p>
        </div>
        <div class="tech-card" style="border-color:${rates.famineStage === 2 ? 'var(--burgundy)' : ''}">
          <strong style="color:var(--burgundy)">嚴重饑荒（超過30秒）</strong>
          <p style="margin:0;font-size:12.5px;color:var(--ink-secondary);line-height:1.5;">全軍攻防暴跌 35%，且每 10 秒按 3% 緩慢餓死駐軍！</p>
        </div>
      </div>
    `;
  } else if (slot.type === 'wall') {
    const missing = Math.max(0, Math.round(rates.wallMaxHp - me.wallHp));
    const repCost = Math.max(15, Math.ceil(missing * 0.16));
    const wallPct = Math.round((me.wallHp / Math.max(1, rates.wallMaxHp)) * 100);
    const castlePct = Math.round((me.castleHp / Math.max(1, me.castleMaxHp)) * 100);

    mainPanelHtml = `
      <div class="hall-section-head">
        <h3>城防工事與箭塔火力</h3>
        <span class="hall-section-sub">堅壁築城科技 Lv.${me.techs.fortification || 0}（+${(me.techs.fortification || 0) * 14}%）</span>
      </div>

      <div class="kpi-grid-4">
        <div class="kpi-card"><span>城牆耐久</span><strong>${me.wallHp}</strong><small>上限 ${rates.wallMaxHp}</small></div>
        <div class="kpi-card"><span>守軍防禦加成</span><strong>+${Math.round((b.defenseBonus[slot.level] || 0) * 100)}%</strong><small>城牆未破全額生效</small></div>
        <div class="kpi-card"><span>箭塔戰前齊射</span><strong>${b.towerVolley[slot.level] || 0}</strong><small>開戰先手打擊</small></div>
        <div class="kpi-card"><span>長弓手守城加成</span><strong>+22%</strong><small>城頭遠程優勢</small></div>
      </div>

      <div class="upgrade-compare-box">
        <div class="upg-row"><strong>城牆耐久度</strong><strong>${me.wallHp} / ${rates.wallMaxHp}（${wallPct}%）</strong></div>
        <div class="meter-bar"><div class="meter-fill ${wallPct > 50 ? 'meter-gold' : 'meter-crimson'}" style="width:${wallPct}%"></div></div>
        <div class="upg-row" style="margin-top:6px;"><strong>主城核心耐久</strong><strong>${me.castleHp} / ${me.castleMaxHp}（${castlePct}%）</strong></div>
        <div class="meter-bar"><div class="meter-fill ${castlePct > 50 ? 'meter-emerald' : 'meter-crimson'}" style="width:${castlePct}%"></div></div>
      </div>

      <button id="hall-btn-repair" class="action-btn action-btn-emerald" style="width:100%;" ${missing > 0 && me.gold >= repCost ? '' : 'disabled'}>
        ${missing > 0 ? `緊急修繕城牆（恢復 ${missing} 耐久 ・ 耗 ${repCost} 金幣）` : '城牆固若金湯，無須修繕'}
      </button>

      <div class="hall-section-head">
        <h3>盟友協防駐軍（${me.garrisons.length} 支）</h3>
        <span class="hall-section-sub">盟友可從世界地圖派遣軍隊協助守城</span>
      </div>
      ${
        me.garrisons.length === 0
          ? `<div class="stat-mini" style="text-align:center;color:var(--ink-secondary);">目前無盟友駐防軍團。</div>`
          : me.garrisons
              .map(
                (g) =>
                  `<div class="troop-row"><div class="troop-meta"><strong>盟友 ${esc(g.ownerName)} 的協防部隊</strong><small>步 ${g.troops.infantry} ・ 騎 ${g.troops.cavalry} ・ 弓 ${g.troops.archer} ・ 衝車 ${g.troops.siege}</small></div></div>`
              )
              .join('')
      }
    `;
  } else if (slot.type === 'hospital') {
    const wTot = TROOP_IDS.reduce((acc, tr) => acc + (me.wounded[tr] || 0), 0);
    const healCost = TROOP_IDS.reduce((acc, tr) => acc + Math.ceil((me.wounded[tr] || 0) * TROOPS[tr].costGold * 0.35), 0);
    const capPct = rates.hospCap > 0 ? Math.min(100, Math.round((wTot / rates.hospCap) * 100)) : 0;

    mainPanelHtml = `
      <div class="hall-section-head">
        <h3>戰地醫館與傷兵救治</h3>
        <span class="hall-section-sub">僅需原造價 35% 金幣即可即時治癒重返戰場</span>
      </div>

      ${
        slot.level === 0
          ? `<div class="report-card alert"><h4>醫療帳篷尚未興建</h4><p>興建後於交戰敗北時，可依救治率將陣亡士兵轉為傷兵保命，大幅降低戰損。</p></div>`
          : ''
      }

      <div class="upgrade-compare-box">
        <div class="upg-row">
          <strong>床位佔用（傷兵 / 上限）</strong>
          <strong>${wTot} / ${rates.hospCap} 人（救治轉化率 ${Math.round(rates.hospSaveRate * 100)}%）</strong>
        </div>
        <div class="meter-bar"><div class="meter-fill ${capPct > 80 ? 'meter-crimson' : 'meter-emerald'}" style="width:${capPct}%"></div></div>
      </div>

      <div class="kpi-grid-4">
        ${TROOP_IDS.map((tid) => {
          const tr = TROOPS[tid];
          const wCnt = me.wounded[tid] || 0;
          return `
            <div class="kpi-card" style="display:flex;align-items:center;gap:11px;">
              <img src="${tr.icon}?v=${APP_VERSION}" alt="" class="portrait-frame" style="width:48px;height:48px;" />
              <div>
                <span>${tr.short}傷兵</span>
                <strong style="color:${wCnt > 0 ? 'var(--burgundy)' : 'var(--ink-primary)'}">${wCnt}</strong>
              </div>
            </div>
          `;
        }).join('')}
      </div>

      <button id="hall-btn-heal" class="action-btn action-btn-emerald" style="width:100%;" ${wTot > 0 && me.gold >= healCost ? '' : 'disabled'}>
        ${wTot > 0 ? `即時全數治癒 ${wTot} 名傷兵（耗 ${healCost} 金幣）` : '醫館安寧，目前沒有傷兵'}
      </button>
    `;
  } else if (slot.type === 'watchtower') {
    const incoming = st.marches.filter((m) => m.kind === 'attack' && m.targetType === 'castle' && m.targetId === me.id);
    const scoutReps = (me.reports || []).filter((r) => r.type === 'scout' || r.type === 'alert').slice(0, 5);

    mainPanelHtml = `
      <div class="hall-section-head">
        <h3>即時敵情雷達</h3>
        <span class="hall-section-sub">總偵察情報層級：${rates.scoutPower} 階（瞭望塔 Lv.${slot.level} + 諜報科技 Lv.${me.techs.espionage || 0}）</span>
      </div>

      ${
        incoming.length === 0
          ? `<div class="stat-mini" style="text-align:center;color:var(--sage);font-weight:600;padding:16px;">四境平安，目前未觀測到任何敵軍向我城進軍。</div>`
          : incoming
              .map((m) => {
                const eta = Math.max(1, Math.ceil(m.arriveAt - st.elapsedSec));
                const detail = m.troops
                  ? `步 ${m.troops.infantry} ・ 騎 ${m.troops.cavalry} ・ 弓 ${m.troops.archer} ・ 衝車 ${m.troops.siege}`
                  : m.troopCount
                  ? `估算總兵力約 ${m.troopCount} 人（升至 Lv.3 可看穿各兵種明細）`
                  : '升至瞭望塔 Lv.2 即可估算敵軍規模';
                return `<div class="report-card alert"><h4>緊急警報！${esc(m.ownerName)} 正率軍來襲（預計 ${eta} 秒抵達）</h4><p>${detail}</p></div>`;
              })
              .join('')
      }

      <div class="hall-section-head">
        <h3>情報解鎖階級對照</h3>
        <span class="hall-section-sub">升級瞭望塔可同時反制敵方窺探</span>
      </div>
      <div class="tech-branch-grid">
        <div class="tech-card"><strong>Lv.1 烽火示警</strong><p style="margin:0;font-size:12.5px;color:var(--ink-secondary);line-height:1.5;">敵軍出兵與敵方斥候偵察時立刻敲響警鐘並顯示抵達倒數。</p></div>
        <div class="tech-card"><strong>Lv.2 兵力估算</strong><p style="margin:0;font-size:12.5px;color:var(--ink-secondary);line-height:1.5;">預估來犯敵軍的兵力總數，並在偵察敵城時回報概略各兵種。</p></div>
        <div class="tech-card"><strong>Lv.3+ 全景諜報</strong><p style="margin:0;font-size:12.5px;color:var(--ink-secondary);line-height:1.5;">看穿來襲敵軍精確兵種配比，斥候可取得對方完整資源與駐軍明細。</p></div>
      </div>

      <div class="hall-section-head">
        <h3>近期偵察與警示卷宗</h3>
        <span class="hall-section-sub">最近 5 筆</span>
      </div>
      ${
        scoutReps.length === 0
          ? `<div class="stat-mini" style="text-align:center;color:var(--ink-secondary);">尚無偵察卷宗，可至世界地圖點擊他國城池派遣斥候。</div>`
          : scoutReps
              .map(
                (r) => `
                <div class="report-card ${esc(r.type)}">
                  <h4>[${fmtClock(r.ts)}] ${esc(r.title)}</h4>
                  <p style="font-weight:600;color:var(--ink-primary);">${esc(r.summary)}</p>
                  ${(r.detail || []).map((d) => `<p>${esc(d)}</p>`).join('')}
                </div>
              `
              )
              .join('')
      }
    `;
  }

  const container = document.getElementById('hall-content');
  container.innerHTML = `
    <div class="hall-shell">
      <aside class="hall-sidebar-card parchment-surface">
        <div class="hall-hero-stage" style="background-image:url('${hallBgUrl}')">
          <img src="${b.img}?v=${APP_VERSION}" alt="${b.name}" class="hall-hero-img" />
          <div>
            <div class="hall-lv-ribbon">${slot.level === 0 ? '待建空地' : `${b.name} Lv.${slot.level}`}</div>
          </div>
        </div>
        <div class="hall-side-body">
          <p class="hall-desc">${b.desc}</p>
          <div class="upgrade-compare-box">${compareRows}</div>
          ${upgradeActionHtml}
        </div>
      </aside>

      <main class="hall-main-panel parchment-surface">
        ${mainPanelHtml}
      </main>
    </div>
  `;

  document.getElementById('hall-btn-upgrade')?.addEventListener('click', () => {
    handlers.dispatch({ type: 'build_upgrade', slotId });
  });
  document.getElementById('hall-go-world')?.addEventListener('click', () => {
    handlers.closeHall();
    handlers.setView('world');
  });
  document.getElementById('hall-go-dip')?.addEventListener('click', () => {
    handlers.closeHall();
    handlers.openDiplomacy('allies');
  });
  document.getElementById('hall-buy-food-1')?.addEventListener('click', () => {
    handlers.dispatch({ type: 'buy_food' });
  });
  document.getElementById('hall-buy-food-3')?.addEventListener('click', () => {
    for (let i = 0; i < 3; i++) handlers.dispatch({ type: 'buy_food' });
  });
  document.getElementById('hall-btn-repair')?.addEventListener('click', () => {
    handlers.dispatch({ type: 'repair_wall' });
  });
  document.getElementById('hall-btn-heal')?.addEventListener('click', () => {
    handlers.dispatch({ type: 'heal_wounded' });
  });

  container.querySelectorAll('[data-hall-train]').forEach((btn) => {
    btn.addEventListener('click', () => {
      handlers.dispatch({ type: 'train_troops', troopId: btn.dataset.hallTrain, count: Number(btn.dataset.cnt) });
    });
  });
  container.querySelectorAll('[data-hall-tech]').forEach((btn) => {
    btn.addEventListener('click', () => {
      handlers.dispatch({ type: 'start_research', techId: btn.dataset.hallTech });
    });
  });
  container.querySelectorAll('[data-hall-switch]').forEach((btn) => {
    btn.addEventListener('click', () => {
      handlers.switchSlot(Number(btn.dataset.hallSwitch));
    });
  });
}
