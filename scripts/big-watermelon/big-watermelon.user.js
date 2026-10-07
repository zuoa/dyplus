// ==UserScript==
// @name         合成大西瓜助手
// @namespace    dyplus.big-watermelon
// @version      0.2.13
// @author       dyplus
// @description  斗鱼「合成大西瓜」活动游戏辅助：读取未来水果队列，策略求解最佳落点，自动/手动精确投放。支持冲瓜模式达标后恢复死亡线、判定线上移、扩大合并距离和智能选果。
// @match        *://*.douyu.com/*
// @run-at       document-end
// @grant        none
// ==/UserScript==

(function () {
  'use strict';

  /* ================================================================== */
  /* 一、常量与配置                                                      */
  /* ================================================================== */

  const SCRIPT_VERSION = '0.2.13';
  const STORE_KEY = 'dyplus.big-watermelon.v1';
  const PANEL_POSITION_KEY = 'dyplus.big-watermelon.panel-position.v1';
  const NS = 'dyplus.big-watermelon';
  const TICK_MS = 250;
  const PING_MS = 1500;          // 直播间侧轮询 worker
  const HELLO_THROTTLE_MS = 900; // worker 应答 ping 的最小间隔
  const STALE_MS = 6000;         // 直播间侧多久没收到 hello 视为游戏已关
  const MAX_LEVEL = 11;          // 11 级 = 大西瓜（两个 11 级不再合并，rules.wasm canMergeFruits）
  const MERGE_GAP = 8;           // 游戏近距合成判定的宽容值（isWithinMergeDistance 第 5 参）
  const SAFE_MARGIN = 12;        // 预测顶端离警戒线的安全边距（px，游戏坐标系）
  const SETTLE_STEP0 = 6;        // 下坡滚动初始步长
  const SETTLE_STEPS = 60;       // 最多滚动步数
  const CASCADE_LIMIT = 12;      // 级联最多层数
  const SOLVE_TTL_MS = 2000;     // 同一盘面快照的求解缓存有效期
  const SETTLE_TIMEOUT_MS = 6000; // 落稳标记迟迟不清时，交回游戏自身门控决定能否投放
  const AUDIT_DELAY_MS = 1500;   // 投放后多久做预测命中审计
  const OVERLAY_Z = 900;
  const PANEL_Z = 2147483646;

  /* 水果表：等级 → 名称 / 基础半径 / 颜色（取自游戏源码 WatermelonGame.ts 的 oe 表）。
     实际半径 = floor(基础半径 × stageScale)，运行时用 game.getFruitRadius(L) 活读，
     这里的 radius 只作展示与文档参考。 */
  const FRUIT_BASE = {
    1: { name: '蓝莓', radius: 26, color: '#3E62B1' },
    2: { name: '橘子', radius: 41, color: '#FAA618' },
    3: { name: '青柠', radius: 54, color: '#A0CD58' },
    4: { name: '火龙果', radius: 60, color: '#E4183F' },
    5: { name: '猕猴桃', radius: 76, color: '#ADC547' },
    6: { name: '苹果', radius: 92, color: '#C5202B' },
    7: { name: '桃子', radius: 97, color: '#F98D73' },
    8: { name: '菠萝', radius: 129, color: '#F8C430' },
    9: { name: '椰子', radius: 154, color: '#7B442B' },
    10: { name: '半个西瓜', radius: 164, color: '#EA5C3B' },
    11: { name: '大西瓜', radius: 170, color: '#518935' }
  };

  /* 局面评估权重（西瓜优先）。只有 WEIGHTS 里的键会被 solveDrop 使用，
     想调策略改这里即可，其余流程不感知具体数值。 */
  const WEIGHTS = {
    merge: 10,       // 每次合成 Σ L²（高级链占优）
    watermelon: 5000,// 合成出 11 级一票定音
    danger: 300,     // (dangerY - 顶端) / (dangerY - floorY)，空盘为 1
    height: 80,      // 高但未越线也扣分（危险项的软补充）
    ladder: 60,      // 表面等级逆序对惩罚（维持左小右大梯次）
    next: 40,        // 后 1/2 手队列有可落的同级暴露面
    twin: 25,        // 无合并可用时贴着同级水果放
    stable: 20       // 落点坡度惩罚（优先坑不选坡）
  };

  const DEFAULTS = {
    auto: false,        // 自动投放（默认关，手动开）
    autoRounds: true,   // 挂机时自动开局、放弃复活并结算续局
    paidRounds: false,  // 默认仅使用免费开局
    hint: true,         // 显示建议标记（引导线 + 幽灵圆）
    settleWait: true,   // 等上一颗落稳再投（droppingFruitId 为空）
    rogueMode: false,   // 流氓模式：按生成时盘面选择后续水果
    rogueNoise: 15,     // 百分比：从其余安全候选中随机选择
    mergeExtra: 200,    // 实验：额外合并距离，默认 200，最大 800；0 恢复原规则（游戏坐标 px）
    dangerLift: 0,      // 死亡判定线上移（游戏坐标 px，0–800）
    melonGoalMode: false, // 冲瓜模式：达到本局目标前禁用越线死亡与拦投
    melonTarget: 5,     // 本局累计合成目标（1–999 个），达到后恢复原始死亡线
    interval: 1.2       // 投放间隔（秒），游戏自身硬下限约 0.83s
  };

  function clampNum(v, lo, hi, fallback) {
    const n = Number(v);
    if (!isFinite(n)) return fallback;
    return Math.min(hi, Math.max(lo, n));
  }

  function sanitizeCfg(cfg) {
    // 只保留已知字段并钳位，坏值回落默认
    return {
      auto: !!cfg && cfg.auto === true,
      autoRounds: !cfg || cfg.autoRounds !== false,
      paidRounds: !!cfg && cfg.paidRounds === true,
      hint: !cfg || cfg.hint !== false,
      settleWait: !cfg || cfg.settleWait !== false,
      rogueMode: !!cfg && cfg.rogueMode === true,
      rogueNoise: Math.round(clampNum(cfg && cfg.rogueNoise !== undefined ? cfg.rogueNoise : 15, 0, 50, 15)),
      mergeExtra: Math.round(clampNum(cfg && cfg.mergeExtra !== undefined ? cfg.mergeExtra : DEFAULTS.mergeExtra, 0, 800, DEFAULTS.mergeExtra)),
      dangerLift: Math.round(clampNum(cfg && cfg.dangerLift !== undefined ? cfg.dangerLift : DEFAULTS.dangerLift, 0, 800, DEFAULTS.dangerLift)),
      melonGoalMode: !!cfg && cfg.melonGoalMode === true,
      melonTarget: Math.round(clampNum(cfg && cfg.melonTarget !== undefined ? cfg.melonTarget : DEFAULTS.melonTarget, 1, 999, DEFAULTS.melonTarget)),
      interval: Math.round(clampNum(cfg && cfg.interval, 0.8, 3.0, DEFAULTS.interval) * 10) / 10
    };
  }

  function loadCfg() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (!raw) return Object.assign({}, DEFAULTS);
      return sanitizeCfg(JSON.parse(raw));
    } catch (e) {
      return Object.assign({}, DEFAULTS);
    }
  }

  function saveCfg(cfg) {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(cfg || state.cfg));
    } catch (e) {}
  }

  function hexToRgba(hex, alpha) {
    const h = String(hex || '').replace('#', '');
    if (h.length !== 6) return 'rgba(255,255,255,' + alpha + ')';
    const r = parseInt(h.slice(0, 2), 16);
    const g = parseInt(h.slice(2, 4), 16);
    const b = parseInt(h.slice(4, 6), 16);
    return 'rgba(' + r + ',' + g + ',' + b + ',' + alpha + ')';
  }

  function fruitName(level) {
    const f = FRUIT_BASE[level];
    return f ? f.name : String(level);
  }

  function fruitColor(level) {
    const f = FRUIT_BASE[level];
    return f ? f.color : '#FFFFFF';
  }

  /* ================================================================== */
  /* 二、纯求解器（零 DOM / 零游戏对象，全部确定性函数，供 tests 抽取）   */
  /* ================================================================== */

  /* 支撑面：把已有水果当不可移圆，新圆（半径 r）圆心落在 x 处的高度 */
  function surfaceY(fruits, floorY, r, x) {
    let top = floorY + r;
    for (let i = 0; i < fruits.length; i++) {
      const f = fruits[i];
      const sum = r + f.r;
      const dx = x - f.x;
      if (dx >= sum || dx <= -sum) continue;
      const y = f.y + Math.sqrt(sum * sum - dx * dx);
      if (y > top) top = y;
    }
    return top;
  }

  function clampX(layout, r, x) {
    const lim = Math.max(0, layout.halfW - r);
    return Math.max(-lim, Math.min(lim, x));
  }

  /* 从投放 x 沿支撑面下坡滚动到局部极小盆（复刻水果「滚进坑里」），
     墙即 clamp 到 ±(halfW - r)，与游戏 dropCurrentFruitAt 的 clamp 一致。 */
  function settleX(fruits, layout, r, x0) {
    let x = clampX(layout, r, x0);
    let step = SETTLE_STEP0;
    for (let iter = 0; iter < SETTLE_STEPS; iter++) {
      const yC = surfaceY(fruits, layout.floorY, r, x);
      const xL = clampX(layout, r, x - step);
      const xR = clampX(layout, r, x + step);
      const canL = xL !== x;   // 被墙挡住则该方向不可滚
      const canR = xR !== x;
      if (!canL && !canR) break;
      const yL = canL ? surfaceY(fruits, layout.floorY, r, xL) : yC;
      const yR = canR ? surfaceY(fruits, layout.floorY, r, xR) : yC;
      if ((!canL || yL >= yC) && (!canR || yR >= yC)) {
        if (step <= 0.5) break;   // 当前粒度已是局部最小 → 细化或结束
        step *= 0.5;
        continue;
      }
      if (canL && yL < yC) x = xL;
      else x = xR;
    }
    return { x: x, y: surfaceY(fruits, layout.floorY, r, x) };
  }

  /* 镜像游戏 clampFruitPosition：合成新果位置收进界内 */
  function clampFruitPosition(layout, x, y, r) {
    const lim = Math.max(0, layout.halfW - r);
    return {
      x: Math.max(-lim, Math.min(lim, x)),
      y: Math.max(layout.floorY + r, Math.min(layout.playTop - r, y))
    };
  }

  /* 游戏合成距离判定：中心距 ≤ r1 + r2 + MERGE_GAP */
  function mergeDistOK(a, b, gap) {
    const dx = a.x - b.x;
    const dy = a.y - b.y;
    return Math.sqrt(dx * dx + dy * dy) <= (a.cr === undefined ? a.r : a.cr) + (b.cr === undefined ? b.r : b.cr) + (gap === undefined ? MERGE_GAP : gap);
  }

  /* 合成级联：盘面默认已稳定（游戏每 50ms 近距扫描），链只从新落果发起。
     每跳镜像 mergeFruits：取 y 较低者位置（clamp）生成 level+1，零初速。 */
  function simulateCascade(fruits, layout, radii, placed, gap) {
    const board = [];
    for (let i = 0; i < fruits.length; i++) {
      board.push({ level: fruits[i].level, x: fruits[i].x, y: fruits[i].y, r: fruits[i].r, cr: fruits[i].cr });
    }
    let frontier = { level: placed.level, x: placed.x, y: placed.y, r: placed.r, cr: placed.cr };
    board.push(frontier);
    const merges = [];
    for (let hop = 0; hop < CASCADE_LIMIT; hop++) {
      if (frontier.level >= MAX_LEVEL) break;   // 11 级封顶不再合
      let partner = -1;
      for (let i = 0; i < board.length; i++) {
        const f = board[i];
        if (f === frontier || f.level !== frontier.level) continue;
        if (mergeDistOK(f, frontier, gap)) { partner = i; break; }
      }
      if (partner < 0) break;
      const other = board[partner];
      const lower = frontier.y <= other.y ? frontier : other;
      const nl = frontier.level + 1;
      const pos = clampFruitPosition(layout, lower.x, lower.y, radii[nl]);
      board.splice(partner, 1);
      const fi = board.indexOf(frontier);
      if (fi >= 0) board.splice(fi, 1);
      frontier = { level: nl, x: pos.x, y: pos.y, r: radii[nl] };
      board.push(frontier);
      merges.push(nl);
    }
    return { board: board, merges: merges };
  }

  /* 表面水果：其上没有别的圆压着（近似），用于梯次与下一手判定 */
  function surfaceFruits(fruits) {
    const out = [];
    for (let i = 0; i < fruits.length; i++) {
      const f = fruits[i];
      let covered = false;
      for (let j = 0; j < fruits.length; j++) {
        if (j === i) continue;
        const g = fruits[j];
        if (g.y <= f.y) continue;
        const rr = g.r + f.r + 4;
        if (Math.abs(g.x - f.x) < rr && g.y - f.y < rr) { covered = true; break; }
      }
      if (!covered) out.push(f);
    }
    return out;
  }

  /* 表面水果按 x 排序后的等级逆序对数（左小右大 = 0） */
  function ladderInversions(fruits) {
    const surf = surfaceFruits(fruits).slice().sort(function (a, b) { return a.x - b.x; });
    let inv = 0;
    for (let i = 0; i < surf.length; i++) {
      for (let j = i + 1; j < surf.length; j++) {
        if (surf[i].level > surf[j].level) inv++;
      }
    }
    return { inv: inv, n: surf.length };
  }

  /* 梯次插入点：按等级落在表面序列的正确区间中点（空盘自然回中心） */
  function ladderInsertX(fruits, r, level, halfW) {
    const surf = surfaceFruits(fruits);
    let xL = -Infinity;   // 比我小的最右一个
    let xR = Infinity;    // 不比我小的最左一个
    for (let i = 0; i < surf.length; i++) {
      const f = surf[i];
      if (f.level < level && f.x > xL) xL = f.x;
      if (f.level >= level && f.x < xR) xR = f.x;
    }
    const lo = xL === -Infinity ? -halfW + r : xL;
    const hi = xR === Infinity ? halfW - r : xR;
    const mid = (lo + hi) / 2;
    const lim = Math.max(0, halfW - r);
    return Math.max(-lim, Math.min(lim, mid));
  }

  /* 候选生成：均匀网格 ∪ 表面水果正上方/左右切点 ∪ 梯次插入点 */
  function genCandidates(fruits, layout, r, level) {
    const lim = Math.max(0, layout.halfW - r);
    const raw = [];
    const push = function (x) { raw.push(clampX(layout, r, x)); };
    for (let i = 0; i <= 32; i++) push(-lim + 2 * lim * i / 32);
    const surf = surfaceFruits(fruits);
    for (let i = 0; i < surf.length; i++) {
      const f = surf[i];
      push(f.x);                          // 正上方：直接骑上去
      push(f.x - (f.r + r) + 2);          // 左切点：落旁边贴住
      push(f.x + (f.r + r) - 2);          // 右切点
    }
    push(ladderInsertX(fruits, r, level, layout.halfW));
    raw.sort(function (a, b) { return a - b; });
    const out = [];
    for (let i = 0; i < raw.length; i++) {
      if (!out.length || raw[i] - out[out.length - 1] >= 2) out.push(raw[i]);
    }
    return out;
  }

  function boardMaxTop(board) {
    let top = -Infinity;
    for (let i = 0; i < board.length; i++) {
      const t = board[i].y + board[i].r;
      if (t > top) top = t;
    }
    return top === -Infinity ? 0 : top;
  }

  /* 局面评估：西瓜优先，各项归一化后加权求和。
     pre = 投放前盘面（算落点坡度用），after = 级联后盘面，
     placed = 落定位置，queue = 后两手等级 [q1, q2]。 */
  function evaluateBoard(pre, after, merges, layout, queue, placed, weights) {
    const w = weights || WEIGHTS;
    const span = Math.max(1, layout.dangerY - layout.floorY);
    const maxTop = boardMaxTop(after);
    const terms = {};

    let mergeSum = 0;
    for (let i = 0; i < merges.length; i++) mergeSum += merges[i] * merges[i];
    terms.merge = w.merge * mergeSum;
    terms.watermelon = merges.indexOf(MAX_LEVEL) >= 0 ? w.watermelon : 0;

    terms.danger = layout.dangerDisabled ? 0 : w.danger * clampNum((layout.dangerY - maxTop) / span, -2, 1, 0);
    terms.height = -w.height * clampNum((maxTop - layout.floorY) / span, 0, 2, 0);

    const ladder = ladderInversions(after);
    const maxInv = ladder.n > 1 ? ladder.n * (ladder.n - 1) / 2 : 1;
    terms.ladder = -w.ladder * Math.min(1, ladder.inv / maxInv);

    // 下一手准备：队列里的等级在级联后盘面上有暴露面即可接着合
    terms.next = 0;
    const surfAfter = surfaceFruits(after);
    const nextWeights = [1, 0.5];
    for (let qi = 0; qi < queue.length && qi < 2; qi++) {
      const q = queue[qi];
      for (let i = 0; i < surfAfter.length; i++) {
        if (surfAfter[i].level === q) { terms.next += w.next * nextWeights[qi]; break; }
      }
    }

    // 贴双胞胎：本拍已合并则不计（merge 项已主导）
    terms.twin = 0;
    let twinNear = false;
    if (!merges.length) {
      let d = Infinity;
      for (let i = 0; i < pre.length; i++) {
        if (pre[i].level !== placed.level) continue;
        const dd = Math.hypot(pre[i].x - placed.x, pre[i].y - placed.y);
        if (dd < d) d = dd;
      }
      if (isFinite(d)) {
        terms.twin = w.twin * Math.exp(-d / (4 * placed.r));
        twinNear = terms.twin > w.twin * 0.5;
      }
    }

    // 落点坡度（投放前盘面）：落进坑里物理可预测，陡坡会乱滚
    const slope = Math.abs(
      surfaceY(pre, layout.floorY, placed.r, placed.x + 8) -
      surfaceY(pre, layout.floorY, placed.r, placed.x - 8)
    ) / 16;
    terms.stable = -w.stable * Math.min(1, slope);

    let score = 0;
    for (const k in terms) score += terms[k];
    return { score: score, terms: terms, twinNear: twinNear };
  }

  /* 沿实际投放 x 的下落段寻找最早进入的同级合并范围。
     不检查视线遮挡：游戏近距扫描本身只看中心距；实体支撑面仍限制下落终点。 */
  function firstMergeOnFall(fruits, level, r, cr, x, bottomY, dropY, gap) {
    if (level >= MAX_LEVEL || dropY < bottomY) return null;
    let first = null;
    for (let i = 0; i < fruits.length; i++) {
      const f = fruits[i];
      if (f.level !== level) continue;
      const reach = cr + (f.cr === undefined ? f.r : f.cr) + gap;
      const dx = x - f.x;
      if (Math.abs(dx) > reach) continue;
      const dy = Math.sqrt(Math.max(0, reach * reach - dx * dx));
      const entryY = Math.min(dropY, f.y + dy);
      if (entryY < bottomY || entryY < f.y - dy) continue;
      if (!first || entryY > first.y) {
        // 略进入范围内部，避免浮点误差把相切点判到范围外。
        first = { level: level, x: x, y: Math.max(bottomY, entryY - 0.001), r: r, cr: cr };
      }
    }
    return first;
  }

  /* 主入口：给定盘面快照求最佳投放。
     返回 { ok, danger, x, rest, merges, watermelon, score, terms, reason }。
     danger = true 表示只能给出风险最低的兜底点，仍继续尝试投放。 */
  function solveDrop(snap, weights) {
    const layout = snap.layout;
    const level = snap.level;
    const r = snap.radii[level];
    const safeLimit = layout.dangerDisabled ? Infinity : layout.dangerY - SAFE_MARGIN;
    const gap = snap.mergeGap === undefined ? MERGE_GAP : snap.mergeGap;
    const cr = snap.currentColliderRadius === undefined ? r : snap.currentColliderRadius;
    const cands = genCandidates(snap.fruits, layout, r, level);
    if (gap > MERGE_GAP) {
      // 埋在下层的同级果也能隔果合并，不能只取表面果的候选点。
      snap.fruits.forEach(function (f) {
        if (f.level !== level) return;
        cands.push(clampX(layout, r, f.x));
        const reach = cr + (f.cr === undefined ? f.r : f.cr) + gap;
        cands.push(clampX(layout, r, f.x - reach / 2), clampX(layout, r, f.x + reach / 2));
      });
    }
    let best = null;
    let fallback = null;
    for (let i = 0; i < cands.length; i++) {
      const rest = settleX(snap.fruits, layout, r, cands[i]);
      // 直接投到盆底（rest.x）：免滚动、物理最确定
      const contact = gap > MERGE_GAP
        ? firstMergeOnFall(snap.fruits, level, r, cr, rest.x, rest.y, layout.dropY, gap) : null;
      const placed = contact || { level: level, x: rest.x, y: rest.y, r: r, cr: cr };
      const casc = simulateCascade(snap.fruits, layout, snap.radii, placed, gap);
      const ev = evaluateBoard(snap.fruits, casc.board, casc.merges, layout, snap.queue, placed, weights);
      const maxTop = boardMaxTop(casc.board);
      const overflow = layout.dangerDisabled ? 0 : casc.board.reduce(function (total, f) {
        return total + Math.max(0, f.y + f.r - layout.dangerY);
      }, 0);
      const candidate = {
        ok: true, danger: !layout.dangerDisabled && maxTop > layout.dangerY, fallback: maxTop > safeLimit,
        x: rest.x, rest: contact || rest, merges: casc.merges,
        mergeGap: gap, expandedMerge: gap > MERGE_GAP && casc.merges.length > 0,
        watermelon: casc.merges.indexOf(MAX_LEVEL) >= 0,
        score: ev.score, terms: ev.terms, twinNear: ev.twinNear, reason: '',
        maxTop: maxTop, overflow: overflow
      };
      if (maxTop <= safeLimit) {
        if (!best || ev.score > best.score) best = candidate;
      } else if (!fallback || overflow < fallback.overflow
        || (overflow === fallback.overflow && maxTop < fallback.maxTop)
        || (overflow === fallback.overflow && maxTop === fallback.maxTop && rest.y < fallback.rest.y)
        || (overflow === fallback.overflow && maxTop === fallback.maxTop && rest.y === fallback.rest.y
          && ev.score > fallback.score)) {
        fallback = candidate;
      }
    }
    best = best || fallback;
    if (!best) return { ok: false, danger: false, reason: '暂无有效落点' };
    if (best.merges.length) {
      const last = best.merges[best.merges.length - 1];
      best.reason = (best.merges.length > 1 ? '连消' : '合并') + '→' + fruitName(last);
    } else {
      best.reason = best.twinNear ? '贴同级待合' : '梯次落位';
    }
    if (best.expandedMerge) best.reason = '范围合并 · ' + best.reason;
    if (best.fallback) best.reason = (best.danger ? '最低风险落点 · ' : '贴线落位 · ') + best.reason;
    return best;
  }

  /* 对 1–10 级逐个求最佳落点；比较合成、出瓜、空间和堆高，不直接生成成品西瓜。
     原始未来队列会被重新选择，不能作为确定的下一手参与评分。 */
  function rankNeededFruits(snap) {
    const ranked = [];
    for (let level = 1; level < MAX_LEVEL; level++) {
      const r = snap.radii[level];
      if (!Number.isFinite(r) || r <= 0 || r > snap.layout.halfW) continue;
      const candidate = Object.assign({}, snap, {
        level: level, queue: [], currentColliderRadius: r,
        layout: Object.assign({}, snap.layout, { dropY: snap.layout.playTop + r })
      });
      const decision = solveDrop(candidate, WEIGHTS);
      if (decision && decision.ok && !decision.danger && Number.isFinite(decision.score)) {
        ranked.push({ level: level, decision: decision });
      }
    }
    ranked.sort(function (a, b) { return b.decision.score - a.decision.score || a.level - b.level; });
    return ranked;
  }

  function chooseNeededFruit(ranked, originalLevel, noisePercent, random) {
    if (!ranked.length) return { level: originalLevel, noise: false, reason: '无安全候选，沿用原果' };
    let index = 0;
    const count = Math.min(3, ranked.length - 1);
    if (count > 0 && noisePercent > 0 && random() < noisePercent / 100) {
      // 前三名次优选择按 3:2:1（不足三项时相应缩短）加权，噪声也不选危险落点。
      let ticket = random() * count * (count + 1) / 2;
      for (let i = 1; i <= count; i++) {
        ticket -= count - i + 1;
        if (ticket < 0) { index = i; break; }
      }
    }
    const chosen = ranked[index];
    return { level: chosen.level, noise: index > 0, reason: chosen.decision.reason };
  }

  /* 游戏坐标 → 覆盖层 CSS px（FIXED_WIDTH ⇒ k = rect.width / visibleWidth，
     与游戏 getDropXFromTouch 的 gameX = UIx - visibleWidth/2 互逆） */
  function mapGameToCss(rect, visW, visH, gx, gy) {
    const k = rect.width / visW;
    return { x: (gx + visW / 2) * k, y: (visH / 2 - gy) * k, k: k };
  }

  /* ================================================================== */
  /* 三、游戏接入层（worker 侧：SystemJS → cclegacy → 场景树鸭子定位）     */
  /* ================================================================== */

  const state = {
    cfg: loadCfg(),
    phase: '等待引擎',
    lastErr: '',
    locks: {},
    cc: null,
    ccPromise: null,
    game: null,
    rogueHook: null,
    rogueStatus: '流氓模式未开启',
    rogueChoice: null,
    mergeHook: null,
    mergeStatus: '原始合并距离',
    dangerHook: null,
    dangerStatus: '原始死亡判定线',
    melonGoal: null,    // 每局达到目标后锁定恢复；下一局或调整目标时重新评估
    roundPhase: '',
    roundActions: new WeakMap(),
    snap: null,
    decision: null,
    solveKey: '',
    solveAt: 0,
    settle: null,       // 当前等待的游戏、待投果与落稳标记，使用本地观察时间计时
    drops: 0,
    plan: null,          // 投放审计 { id, merges, before, at }
    planStats: { hit: 0, total: 0 },
    panelOpen: false,
    overlay: null,
    shadowRoot: null,
    refs: {},
    statusKey: '',
    lastSnap: null,      // 直播间侧最近一次 worker 快照
    lastHelloAt: 0,
    lastHelloSentAt: 0
  };

  function isTopWindow() {
    try {
      return window === window.top;
    } catch (e) {
      return true;
    }
  }

  /* 游戏页：斗鱼 vibe-lab 活动路由（直播间内以 iframe 加载，或直接打开） */
  function isGameHost() {
    return /\/pages\/vibe-lab-act202607-game\//.test(location.pathname);
  }

  function isRoomHost() {
    return /(^|\.)douyu\.com$/i.test(location.hostname);
  }

  function ensureCC() {
    if (state.cc) return state.cc;
    if (!state.ccPromise && typeof window.System === 'object' && window.System && typeof window.System.import === 'function') {
      // 引擎走页面自带 import map 的 'cc'，不硬编码资源 URL（线上版本换 hash 也能找到）
      state.ccPromise = window.System.import('cc').then(function (mod) {
        state.cc = (mod && mod.cclegacy) || mod;
        state.ccPromise = null;
      }, function () {
        state.ccPromise = null;   // 失败下拍重试
      });
    }
    return null;
  }

  /* 鸭子校验：游戏类名/属性未被混淆，靠方法与数据形状定位最稳 */
  function isWatermelonGame(c) {
    return !!c
      && typeof c.dropCurrentFruitAt === 'function'
      && typeof c.spawnNextFruit === 'function'
      && Array.isArray(c.serverDropFruits)
      && typeof c.playWidth === 'number' && c.playWidth > 0
      && typeof c.dropY === 'number'
      && typeof c.dangerY === 'number'
      && typeof c.getFruitRadius === 'function'
      && typeof c.getFruitFloorY === 'function'
      && typeof c.hasDroppedFruitInDangerZone === 'function'
      && typeof c.isLotteryMode === 'function'
      && c.node && c.node.isValid !== false;
  }

  function findGame(cc) {
    const scene = cc && cc.director && cc.director.getScene && cc.director.getScene();
    if (!scene) return null;
    const queue = [scene];
    while (queue.length) {
      const node = queue.shift();
      const comps = node.components;
      if (comps && comps.length) {
        for (let i = 0; i < comps.length; i++) {
          if (isWatermelonGame(comps[i])) return comps[i];
        }
      }
      const kids = node.children;
      if (kids && kids.length) {
        for (let i = 0; i < kids.length; i++) queue.push(kids[i]);
      }
    }
    return null;
  }

  function resolveGame() {
    if (state.game && !isWatermelonGame(state.game)) state.game = null;
    if (!state.game && state.cc) state.game = findGame(state.cc);
    return state.game;
  }

  /* 自动开局/续局只触发已经显示的游戏按钮，不跳过服务器结算。 */
  function visibleSceneNode(root, name) {
    if (!root || root.isValid === false || root.active === false || root.activeInHierarchy === false) return null;
    if (root.name === name) return root;
    const children = root.children || [];
    for (let i = 0; i < children.length; i++) {
      const found = visibleSceneNode(children[i], name);
      if (found) return found;
    }
    return null;
  }

  function pressRoundButton(button, phase) {
    const previous = state.roundActions.get(button);
    if (previous) {
      if (previous.failed) return '自动操作失败';
      return Date.now() - previous.at < 15000 ? phase : '等待手动处理';
    }
    if (typeof button.emit !== 'function') return '等待游戏按钮';
    // 同一个按钮只尝试一次，避免网络慢或开局失败后重复扣费。
    const attempt = { at: Date.now(), failed: false };
    state.roundActions.set(button, attempt);
    try {
      button.emit('touch-end', { propagationStopped: false });
      return phase;
    } catch (e) {
      attempt.failed = true;
      state.lastErr = '自动开局/续局失败：' + (e && e.message ? e.message : e);
      return '自动操作失败';
    }
  }

  function autoRoundPhase(game) {
    if (!state.cfg.auto || !state.cfg.autoRounds) {
      state.roundActions = new WeakMap();
      return '';
    }
    const scene = safeRead(function () { return state.cc.director.getScene(); }, null);
    if (!scene || scene.name === 'lottery' || (game && game.isLotteryMode())) return '';
    if (visibleSceneNode(scene, 'GameErrorDialogLayer')) return '等待处理错误';
    if (scene.name === 'home') {
      const start = visibleSceneNode(scene, 'HomeGameButton');
      if (!start) return '等待开局按钮';
      if (state.roundActions.has(start)) return pressRoundButton(start, '正在开局');
      const subtitle = visibleSceneNode(start, 'HomeGameButtonSubtitle');
      const label = subtitle && (subtitle.components || []).find(function (c) { return typeof c.string === 'string'; });
      const price = label ? label.string.trim() : '';
      if (!price) return '等待开局价格';
      const free = price === '免费' || /^0(?:\.0+)?$/.test(price);
      if (!free && !/^\d+(?:\.\d+)?$/.test(price)) return '等待开局价格';
      if (!free && !state.cfg.paidRounds) return '等待免费次数';
      return pressRoundButton(start, '正在开局');
    }
    if (!game || !game.gameOver || game.toolUseInProgress || game.toolMode !== 'none') return '';
    const abandon = visibleSceneNode(scene, 'ReviveAbandonButton');
    if (abandon) return pressRoundButton(abandon, '正在结算');
    const accept = visibleSceneNode(scene, 'ResultDialogAcceptButton');
    if (accept) return pressRoundButton(accept, '准备下一局');
    return '等待结算';
  }

  function melonGoalRound(game) {
    return Number.isFinite(game.normalGameGeneration) ? game.normalGameGeneration : game.battleId;
  }

  function melonGoalReached(game) {
    if (!game || !state.cfg.melonGoalMode) return false;
    const goal = state.melonGoal;
    return !!((goal && goal.game === game && goal.round === melonGoalRound(game)
      && goal.target === state.cfg.melonTarget && goal.reached)
      || (Number.isFinite(game.watermelonMergeTotal) && game.watermelonMergeTotal >= state.cfg.melonTarget));
  }

  function syncMelonGoal(game) {
    if (!game || !state.cfg.melonGoalMode || game.isLotteryMode() || game.node.isValid === false) {
      state.melonGoal = null;
      return;
    }
    const goal = state.melonGoal;
    if (!goal || goal.game !== game || goal.round !== melonGoalRound(game) || goal.target !== state.cfg.melonTarget) {
      state.melonGoal = { game: game, round: melonGoalRound(game), target: state.cfg.melonTarget, reached: false };
    }
    if (melonGoalReached(game)) state.melonGoal.reached = true;
  }

  function dangerRuleEnabled(game) {
    return !!(game && !melonGoalReached(game) && (state.cfg.melonGoalMode || state.cfg.dangerLift > 0)
      && game.node && game.node.isValid !== false && game.isPlaying && !game.gameOver && !game.isLotteryMode());
  }

  function dangerAssistActive(game) {
    const hook = state.dangerHook;
    return !!(dangerRuleEnabled(game) && hook && hook.game === game
      && hook.methods.every(function (method) { return game[method.name] === method.wrapped; }));
  }

  /* 只在两个越线检查中临时使用新阈值，布局、生成高度仍保留原值。 */
  function restoreDangerAssist(hook) {
    hook.methods.forEach(function (method) {
      if (hook.game[method.name] !== method.wrapped) return;
      if (method.descriptor) Object.defineProperty(hook.game, method.name, method.descriptor);
      else delete hook.game[method.name];
    });
    hook.visuals.forEach(function (saved) {
      const node = saved.node;
      if (node.isValid === false) return;
      if (node.position.y === saved.appliedY) node.setPosition(node.position.x, saved.y, node.position.z);
      if (saved.hidden && node.active === false) node.active = saved.active;
    });
    if (Number.isFinite(hook.game.failingTime)) hook.game.failingTime = 0;
    state.dangerHook = null;
    state.solveKey = '';
  }

  function syncDangerVisuals(hook) {
    const game = hook.game;
    const line = game.playArea && typeof game.playArea.getChildByName === 'function'
      ? game.playArea.getChildByName('DangerLine') : null;
    const nodes = [line, game.dangerLineDeathFlashNode];
    hook.visuals = hook.visuals.filter(function (saved) { return saved.node.isValid !== false; });
    nodes.forEach(function (node) {
      if (!node || node.isValid === false || !node.position || typeof node.setPosition !== 'function') return;
      let saved = hook.visuals.find(function (item) { return item.node === node; });
      if (!saved) {
        saved = { node: node, y: node.position.y, active: node.active, hidden: false, appliedY: null };
        hook.visuals.push(saved);
      } else if (node.position.y !== saved.appliedY) {
        saved.y = node.position.y; // 游戏重建/调整布局后记录新的原位置。
      }
      if (state.cfg.melonGoalMode) {
        if (!saved.hidden) saved.active = node.active;
        node.active = false;
        saved.hidden = true;
      } else {
        if (saved.hidden) node.active = saved.active;
        saved.hidden = false;
      }
      saved.appliedY = game.dangerY + state.cfg.dangerLift;
      node.setPosition(node.position.x, saved.appliedY, node.position.z);
    });
  }

  function syncDangerAssist(game) {
    syncMelonGoal(game);
    const old = state.dangerHook;
    const enabled = dangerRuleEnabled(game);
    try {
      if (old && (old.game !== game || !enabled
        || old.methods.some(function (method) { return old.game[method.name] !== method.wrapped; }))) {
        restoreDangerAssist(old);
      }
      if (!enabled) {
        state.dangerStatus = melonGoalReached(game)
          ? '冲瓜目标已达成：瓜×' + game.watermelonMergeTotal + '/' + state.cfg.melonTarget + '，已恢复原始死亡判定线'
          : state.cfg.melonGoalMode || state.cfg.dangerLift > 0
            ? '死亡判定调整：等待普通对局' : '原始死亡判定线';
        return;
      }
      if (!state.dangerHook) {
        if (state.cfg.melonGoalMode && !Number.isFinite(game.watermelonMergeTotal)) {
          throw new Error('未找到本局西瓜计数');
        }
        const names = ['hasFruitAboveDangerLine', 'hasDroppedFruitInDangerZone'];
        const methods = names.map(function (name) {
          const original = game[name];
          const descriptor = Object.getOwnPropertyDescriptor(game, name);
          if (typeof original !== 'function' || (descriptor && !descriptor.configurable)) {
            throw new Error('判定方法不可用：' + name);
          }
          const wrapped = function () {
            if (this !== game || !dangerAssistActive(game)) return original.apply(this, arguments);
            if (state.cfg.melonGoalMode) return false;
            const baseY = this.dangerY;
            try {
              this.dangerY = baseY + state.cfg.dangerLift;
              return original.apply(this, arguments);
            } finally {
              this.dangerY = baseY;
            }
          };
          return { name: name, descriptor: descriptor, wrapped: wrapped };
        });
        state.dangerHook = { game: game, methods: methods, visuals: [], cfgKey: '' };
        methods.forEach(function (method) {
          Object.defineProperty(game, method.name, { configurable: true, writable: true, value: method.wrapped });
        });
        state.solveKey = '';
      }
      const hook = state.dangerHook;
      const cfgKey = state.cfg.melonGoalMode + '|' + state.cfg.dangerLift;
      if (hook.cfgKey !== cfgKey) {
        hook.cfgKey = cfgKey;
        if (Number.isFinite(game.failingTime)) game.failingTime = 0;
        state.solveKey = '';
      }
      syncDangerVisuals(hook);
      state.dangerStatus = state.cfg.melonGoalMode
        ? '冲瓜模式：瓜×' + game.watermelonMergeTotal + '/' + state.cfg.melonTarget + '，越线死亡与拦投判定已禁用'
        : '死亡判定线已上移 +' + state.cfg.dangerLift + 'px';
    } catch (e) {
      if (state.dangerHook) restoreDangerAssist(state.dangerHook);
      state.dangerStatus = '死亡判定调整失败：' + (e && e.message ? e.message : e);
    }
  }

  /* 仅替换实例上的近距判定；仍由游戏扫描、校验等级并排队合成。 */
  function syncMergeAssist(game) {
    const old = state.mergeHook;
    const enabled = game && state.cfg.mergeExtra > 0 && game.isPlaying && !game.gameOver
      && !game.isLotteryMode() && game.toolMode === 'none' && !game.toolUseInProgress;
    try {
      if (old && (old.game !== game || !enabled || old.game.isWithinMergeProximity !== old.wrapped)) {
        // 不覆盖其他脚本后来装上的方法。
        if (old.game.isWithinMergeProximity === old.wrapped) {
          if (old.descriptor) Object.defineProperty(old.game, 'isWithinMergeProximity', old.descriptor);
          else delete old.game.isWithinMergeProximity;
        }
        state.mergeHook = null;
        state.solveKey = '';
      }
      if (!enabled) {
        state.mergeStatus = state.cfg.mergeExtra > 0 ? '扩大合并距离：等待普通对局' : '原始合并距离';
        return;
      }
      if (!state.mergeHook) {
        const original = game.isWithinMergeProximity;
        if (typeof original !== 'function' || typeof game.getCore !== 'function'
          || typeof game.getCore().isWithinMergeDistance !== 'function') {
          state.mergeStatus = '扩大合并距离不可用：未找到游戏判定方法';
          return;
        }
        const descriptor = Object.getOwnPropertyDescriptor(game, 'isWithinMergeProximity');
        const wrapped = function (a, b) {
          if (this !== game || state.cfg.mergeExtra <= 0 || !this.isPlaying || this.gameOver
            || this.isLotteryMode() || this.toolMode !== 'none' || this.toolUseInProgress) {
            return original.apply(this, arguments);
          }
          if (original.apply(this, arguments)) return true;
          if (!a || !b || !a.node || !b.node || !a.node.isValid || !b.node.isValid
            || !a.dropped || !b.dropped || a.merging || b.merging
            || a.level !== b.level || a.level >= MAX_LEVEL
            || !Number.isFinite(a.colliderRadius) || !Number.isFinite(b.colliderRadius)) return false;
          return this.getCore().isWithinMergeDistance(
            a.node.position.x - b.node.position.x, a.node.position.y - b.node.position.y,
            a.colliderRadius, b.colliderRadius, MERGE_GAP + state.cfg.mergeExtra);
        };
        game.isWithinMergeProximity = wrapped;
        state.mergeHook = { game: game, descriptor: descriptor, wrapped: wrapped };
        state.solveKey = '';
      }
      state.mergeStatus = '扩大合并距离已启用：额外 +' + state.cfg.mergeExtra + 'px';
    } catch (e) {
      state.mergeStatus = '扩大合并距离失败：' + (e && e.message ? e.message : e);
    }
  }

  function rogueActive(game) {
    const hook = state.rogueHook;
    return !!(game && hook && hook.game === game && game.randomStartLevel === hook.wrapped
      && state.cfg.rogueMode && game.isPlaying && !game.gameOver && !game.isLotteryMode()
      && game.toolMode === 'none' && !game.toolUseInProgress);
  }

  function syncRogueMode(game) {
    const old = state.rogueHook;
    // 初始化阶段也先装上，尽量赶在首颗生成前接入；执行时仍检查对局状态。
    const enabled = !!(game && state.cfg.rogueMode && !game.isLotteryMode() && !game.gameOver
      && game.toolMode === 'none' && !game.toolUseInProgress);
    try {
      if (old && (old.game !== game || !enabled || old.game.randomStartLevel !== old.wrapped)) {
        if (old.game.randomStartLevel === old.wrapped) {
          if (old.descriptor) Object.defineProperty(old.game, 'randomStartLevel', old.descriptor);
          else delete old.game.randomStartLevel;
        }
        state.rogueHook = null;
        state.rogueChoice = null;
        state.solveKey = '';
      }
      if (!enabled) {
        state.rogueStatus = state.cfg.rogueMode ? '流氓模式：等待普通对局' : '流氓模式未开启';
        return;
      }
      if (!state.rogueHook) {
        const original = game.randomStartLevel;
        if (typeof original !== 'function') {
          state.rogueStatus = '流氓模式不可用：未找到选果方法';
          return;
        }
        const descriptor = Object.getOwnPropertyDescriptor(game, 'randomStartLevel');
        const wrapped = function () {
          // 必须只消费一次原队列，保留 stage 更新和游戏自身补队列流程。
          const originalLevel = original.apply(this, arguments);
          if (this !== game || !rogueActive(game)) return originalLevel;
          try {
            const ranked = rankNeededFruits(readSnapshot(game));
            const choice = chooseNeededFruit(ranked, originalLevel, state.cfg.rogueNoise, Math.random);
            state.rogueChoice = Object.assign({ originalLevel: originalLevel }, choice);
            state.solveKey = '';
            state.rogueStatus = '流氓模式：' + (choice.noise ? '噪声选果 ' : '盘面选果 ')
              + fruitName(choice.level) + ' · ' + choice.reason;
            return choice.level;
          } catch (e) {
            state.rogueChoice = null;
            state.rogueStatus = '流氓模式选果失败，沿用原果：' + (e && e.message ? e.message : e);
            return originalLevel;
          }
        };
        game.randomStartLevel = wrapped;
        state.rogueHook = { game: game, descriptor: descriptor, wrapped: wrapped };
        state.rogueChoice = null;
        state.solveKey = '';
        state.rogueStatus = '流氓模式已开启：从下一颗生成时选果';
      }
    } catch (e) {
      state.rogueStatus = '流氓模式接入失败：' + (e && e.message ? e.message : e);
    }
  }

  /* 组装求解器快照：布局/半径全部活读实例，resize 后自然更新 */
  function readSnapshot(game) {
    const dangerActive = dangerAssistActive(game);
    const layout = {
      halfW: game.playWidth / 2,
      floorY: game.getFruitFloorY(),
      dangerY: game.dangerY + (dangerActive && !state.cfg.melonGoalMode ? state.cfg.dangerLift : 0),
      dangerDisabled: dangerActive && state.cfg.melonGoalMode,
      playTop: game.playTop,
      dropY: game.dropY,
      visW: game.visibleWidth,
      visH: game.visibleHeight
    };
    const radii = [0];
    for (let L = 1; L <= MAX_LEVEL; L++) radii.push(game.getFruitRadius(L));
    const cur = game.currentFruit;
    const curNode = cur && cur.node;
    const fruits = [];
    game.fruits.forEach(function (f) {
      if (!f || !f.node || !f.node.isValid) return;
      if (!f.dropped || f.merging) return;
      if (curNode && f.node === curNode) return;
      fruits.push({ level: f.level, x: f.node.position.x, y: f.node.position.y, r: f.radius, cr: Number.isFinite(f.colliderRadius) ? f.colliderRadius : f.radius });
    });
    const queue = [];
    for (let i = 0; i < 2 && i < game.serverDropFruits.length; i++) {
      queue.push(game.serverDropFruits[i].level);
    }
    return {
      layout: layout,
      radii: radii,
      fruits: fruits,
      level: cur ? cur.level : 0,
      currentColliderRadius: cur && Number.isFinite(cur.colliderRadius) ? cur.colliderRadius : undefined,
      mergeGap: state.mergeHook && state.mergeHook.game === game
        && game.isWithinMergeProximity === state.mergeHook.wrapped
        && game.isPlaying && !game.gameOver && !game.isLotteryMode()
        && game.toolMode === 'none' && !game.toolUseInProgress
        ? MERGE_GAP + state.cfg.mergeExtra : MERGE_GAP,
      queue: rogueActive(game) ? [] : queue
    };
  }

  /* ================================================================== */
  /* 四、worker 循环（运行在游戏页：自动投放 + 状态上报）                  */
  /* ================================================================== */

  function busy(name, ms) {
    const now = Date.now();
    if (state.locks[name] && now < state.locks[name]) return false;
    state.locks[name] = now + ms;
    return true;
  }

  /* 无有效建议或已进入危险区时，从两侧选支撑面较低的一边直接投放。 */
  function edgeDrop(snap) {
    const layout = snap.layout;
    const r = snap.radii[snap.level];
    if (!Number.isFinite(layout.halfW) || layout.halfW <= 0 || !Number.isFinite(r) || r <= 0) {
      return { ok: false, reason: '等待有效场地尺寸' };
    }
    const left = clampX(layout, r, -layout.halfW);
    const right = clampX(layout, r, layout.halfW);
    const leftY = surfaceY(snap.fruits, layout.floorY, r, left);
    const rightY = surfaceY(snap.fruits, layout.floorY, r, right);
    const x = leftY <= rightY ? left : right;
    const rest = { x: x, y: Math.min(leftY, rightY) };
    const gap = snap.mergeGap === undefined ? MERGE_GAP : snap.mergeGap;
    const cr = snap.currentColliderRadius === undefined ? r : snap.currentColliderRadius;
    const decision = {
      ok: true, fallback: true, edgeFallback: true,
      danger: !layout.dangerDisabled && Math.max(boardMaxTop(snap.fruits), rest.y + r) > layout.dangerY,
      x: x, rest: rest, merges: [], watermelon: false, predictionFailed: true,
      reason: '边缘兜底 · ' + (x <= 0 ? '左侧' : '右侧')
    };
    // 级联预测只是补充展示/审计，预测失败仍保留可执行的边缘落点。
    try {
      const contact = gap > MERGE_GAP
        ? firstMergeOnFall(snap.fruits, snap.level, r, cr, x, rest.y, layout.dropY, gap) : null;
      const placed = contact || { level: snap.level, x: x, y: rest.y, r: r, cr: cr };
      const casc = simulateCascade(snap.fruits, layout, snap.radii, placed, gap);
      decision.rest = contact || rest;
      decision.merges = casc.merges;
      decision.watermelon = casc.merges.indexOf(MAX_LEVEL) >= 0;
      decision.danger = !layout.dangerDisabled && boardMaxTop(casc.board) > layout.dangerY;
      decision.predictionFailed = false;
    } catch (e) { /* 沿边投放不依赖级联求解成功 */ }
    return decision;
  }

  /* 求解缓存包含真实坐标、等级、队列和布局，沉降/道具/resize 后立即失效。 */
  function solveCurrent(game, snap, force) {
    const cur = game.currentFruit;
    const inDanger = game.hasDroppedFruitInDangerZone();
    const key = (cur ? cur.id : 0) + '|' + inDanger + '|' + JSON.stringify(snap);
    const fresh = Date.now() - state.solveAt < SOLVE_TTL_MS;
    if (!force && key === state.solveKey && fresh) return state.decision;
    let decision = null;
    try {
      decision = solveDrop(snap, WEIGHTS);
    } catch (e) {
      state.lastErr = '求解失败：' + (e && e.message ? e.message : e);
    }
    if (inDanger || !decision || !decision.ok || decision.danger || !Number.isFinite(decision.x)) {
      decision = edgeDrop(snap);
    }
    if (decision.ok && state.lastErr.indexOf('求解失败：') === 0) state.lastErr = '';
    state.solveKey = key;
    state.solveAt = Date.now();
    state.decision = decision;
    return decision;
  }

  function updateSettleWait(game, nowMs) {
    const cur = game && game.currentFruit;
    const id = game && game.droppingFruitId;
    if (!game || !state.cfg.auto || !state.cfg.settleWait || !game.isPlaying || game.gameOver
      || game.isLotteryMode() || game.toolMode !== 'none' || game.toolUseInProgress
      || !cur || cur.dropped || game.pendingDrop || id === null || id === undefined) {
      state.settle = null;
      return;
    }
    const wait = state.settle;
    if (!wait || wait.game !== game || wait.cur !== cur || wait.id !== id) {
      state.settle = { game: game, cur: cur, id: id, at: nowMs };
    }
  }

  /* 面板与执行共用门控原因，避免正在等待却显示“挂机中”。 */
  function autoDropBlock(game, cfg, nowSec) {
    if (!game || !cfg.auto) return '已暂停';
    if (game.isLotteryMode()) return '抽奖模式（不干预）';
    if (game.gameOver) return '已结束';
    if (!game.isPlaying) return '等待开局';
    if (game.toolMode !== 'none' || game.toolUseInProgress) return '道具使用中';
    if (game.pendingDrop) return '投放中';
    const cur = game.currentFruit;
    if (!cur || !cur.node || cur.node.isValid === false || cur.dropped) return '等待下一颗';
    if (cfg.settleWait && game.droppingFruitId !== null && game.droppingFruitId !== undefined) {
      const wait = state.settle;
      if (!wait || wait.game !== game || wait.cur !== cur || wait.id !== game.droppingFruitId
        || nowSec * 1000 - wait.at < SETTLE_TIMEOUT_MS) return '等待落稳';
    }
    if (nowSec < game.nextDropAllowedAt + 0.05) return '等待冷却';
    const interval = Math.max(0.45, Number(cfg.interval) || DEFAULTS.interval);
    if (nowSec - game.lastDropAt < interval) return '等待投放间隔';
    return '';
  }

  function canAutoDrop(game, cfg, nowSec) {
    return autoDropBlock(game, cfg, nowSec) === '';
  }

  /* 执行投放（与手动操作同构：setPosition = onTouchMove，drop = onTouchEnd） */
  function executeDrop(game, decision, st) {
    const cur = game.currentFruit;
    if (!cur || cur.dropped) return false;
    try {
      cur.node.setPosition(decision.x, game.dropY, 0);
      // 仅自动边缘兜底这一调用跳过危险区拦投；冷却、道具、结束和败局判定照常。
      const bypassDanger = decision.edgeFallback && st.cfg.auto && game.hasDroppedFruitInDangerZone();
      const ownDanger = Object.getOwnPropertyDescriptor(game, 'hasDroppedFruitInDangerZone');
      let patched = false;
      try {
        if (bypassDanger) {
          Object.defineProperty(game, 'hasDroppedFruitInDangerZone', {
            configurable: true, writable: true, value: function () { return false; }
          });
          patched = true;
        }
        game.dropCurrentFruitAt(decision.x);
      } finally {
        if (patched) {
          if (ownDanger) Object.defineProperty(game, 'hasDroppedFruitInDangerZone', ownDanger);
          else delete game.hasDroppedFruitInDangerZone;
        }
      }
    } catch (e) {
      st.lastErr = '投放异常：' + (e && e.message ? e.message : e);
      return false;
    }
    if (!game.pendingDrop && !cur.dropped && game.currentFruit === cur) {
      st.lastErr = '游戏未接受投放，等待重试';
      return false;
    }
    st.lastErr = '';
    st.plan = decision.predictionFailed ? null
      : { id: cur.id, merges: (decision.merges || []).length, before: game.fruits.size, at: Date.now() };
    st.drops += 1;
    return true;
  }

  /* 预测命中审计：下一颗已生成且上一颗已落稳时对账。
     期望水果数 = 投放前 + 新当前果 - 每次合并净减 1。只记录不纠错。 */
  function auditPlan(st, game, nowMs) {
    const plan = st.plan;
    if (!plan) return null;
    const cur = game.currentFruit;
    const settled = game.droppingFruitId === null || game.droppingFruitId === undefined;
    if (!cur || !cur.id || cur.id === plan.id || !settled || nowMs - plan.at < AUDIT_DELAY_MS) return null;
    st.plan = null;
    const expected = plan.before + 1 - plan.merges;
    const actual = game.fruits.size;
    const hit = actual === expected;
    if (hit) st.planStats.hit += 1;
    st.planStats.total += 1;
    return { hit: hit, expected: expected, actual: actual };
  }

  /* 相位机：顺序即优先级 */
  function computePhase(game) {
    if (!state.cc) return '等待引擎';
    if (state.roundPhase) return state.roundPhase;
    if (!game) {
      const scene = safeRead(function () { return state.cc.director.getScene(); }, null);
      if (scene && scene.name === 'home') return '等待开局';
      if (scene && scene.name === 'lottery') return '抽奖模式（不干预）';
      return '等待游戏场景';
    }
    if (game.isLotteryMode()) return '抽奖模式（不干预）';
    if (game.toolMode !== 'none' || game.toolUseInProgress) return '道具使用中';
    if (game.gameOver) return '已结束';
    if (!game.isPlaying) return '等待开局';
    if (state.cfg.auto) {
      const blocked = autoDropBlock(game, state.cfg, Date.now() / 1000);
      if (blocked) return blocked;
    }
    if (state.decision && state.decision.edgeFallback) return state.cfg.auto ? '边缘投放' : '边缘建议';
    if (state.decision && state.decision.fallback) return state.cfg.auto ? '尽力投放' : '低风险建议';
    if (state.cfg.auto) return state.decision && state.decision.ok ? '挂机中' : '等待求解';
    return '手动建议';
  }

  function safeRead(fn, fallback) {
    try {
      const v = fn();
      return v === undefined || v === null ? fallback : v;
    } catch (e) {
      return fallback;
    }
  }

  function queueLevels(game) {
    const out = [];
    const cur = game && game.currentFruit;
    if (cur) out.push(cur.level);
    if (game) {
      for (let i = 0; i < 4 && i < game.serverDropFruits.length; i++) {
        out.push(game.serverDropFruits[i].level);
      }
    }
    return out;
  }

  /* worker 快照：直播间面板与本地面板都按这个结构渲染 */
  function snapshot() {
    const game = state.game;
    const inv = game ? safeRead(function () { return game.toolInventory && game.toolInventory.getSnapshot(); }, null) : null;
    return {
      rogueStatus: state.rogueStatus,
      rogueActive: rogueActive(state.game),
      mergeStatus: state.mergeStatus,
      dangerStatus: state.dangerStatus,
      melonGoalReached: melonGoalReached(game),
      script: SCRIPT_VERSION,
      phase: state.phase,
      auto: !!state.cfg.auto,
      cfg: state.cfg,
      err: state.lastErr,
      hasGame: !!game,
      stats: {
        score: game ? safeRead(function () { return game.score; }, 0) : 0,
        highest: game ? safeRead(function () { return game.highestLevel; }, 0) : 0,
        melons: game ? safeRead(function () { return game.watermelonMergeTotal; }, 0) : 0,
        drops: game ? safeRead(function () { return game.dropCount; }, 0) : 0,
        hit: state.planStats.hit,
        total: state.planStats.total,
        coins: inv && inv.currencies ? inv.currencies.watermelonCoins : null,
        hammer: inv && inv.tools ? inv.tools.hammer : null,
        bomb: inv && inv.tools ? inv.tools.bomb : null
      },
      queue: game ? queueLevels(game) : [],
      advice: state.decision && state.decision.ok ? state.decision.reason : ''
    };
  }

  /* 状态变化才上报/渲染（直播间面板经消息总线收，独立打开时本地面板直接收） */
  function pushStatus() {
    const snap = snapshot();
    const key = [snap.phase, snap.auto, snap.err, snap.hasGame, snap.advice, snap.mergeStatus, snap.dangerStatus, snap.rogueStatus, snap.rogueActive,
      snap.stats.score, snap.stats.highest, snap.stats.melons, snap.stats.drops,
      snap.stats.hit, snap.stats.total, snap.stats.coins,
      snap.queue.join(','), JSON.stringify(snap.cfg)].join('');
    if (key === state.statusKey) return;
    state.statusKey = key;
    if (!isTopWindow()) sendUp({ type: 'status', payload: snap });
    if (state.shadowRoot) renderPanel(snap);
  }

  function tick() {
    try {
      ensureCC();
    } catch (e) { /* 忽略：下拍重试 */ }
    const game = resolveGame();
    state.roundPhase = autoRoundPhase(game);
    syncDangerAssist(game);
    syncMergeAssist(game);
    syncRogueMode(game);
    updateSettleWait(game, Date.now());
    const solvable = game && !game.isLotteryMode() && game.isPlaying && !game.gameOver
      && game.currentFruit && !game.currentFruit.dropped;
    if (solvable) {
      state.snap = readSnapshot(game);
      state.decision = solveCurrent(game, state.snap, false);
    } else {
      state.snap = null;
      state.decision = null;
      state.solveKey = '';
    }

    if (game) auditPlan(state, game, Date.now());

    state.phase = computePhase(game);

    if (game && state.cfg.auto && !state.roundPhase
      && state.decision && state.decision.ok
      && canAutoDrop(game, state.cfg, Date.now() / 1000)
      && busy('drop', 700)) {
      if (!executeDrop(game, state.decision, state)) state.phase = '投放未完成';
      // 投放后盘面已变，强制下拍重算
      state.solveKey = '';
    }

    try { updateOverlay(game); } catch (e) { /* UI 异常不影响投放 */ }
    pushStatus();
  }

  /* ================================================================== */
  /* 五、建议覆盖层（worker 侧，画在游戏页内的 canvas 上）                 */
  /* ================================================================== */

  function getCanvasRect() {
    const canvas = document.getElementById('GameCanvas');
    if (!canvas || !canvas.getBoundingClientRect) return null;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    return rect;
  }

  function ensureOverlay() {
    if (state.overlay || !document.body) return state.overlay;
    const host = document.createElement('div');
    host.id = 'bigwm-overlay';
    const line = document.createElement('div');
    line.id = 'bigwm-line';
    const ghost = document.createElement('div');
    ghost.id = 'bigwm-ghost';
    const label = document.createElement('div');
    label.id = 'bigwm-label';
    host.appendChild(line);
    host.appendChild(ghost);
    host.appendChild(label);
    document.body.appendChild(host);
    state.overlay = { host: host, line: line, ghost: ghost, label: label };
    return state.overlay;
  }

  function overlayCss() {
    return [
      '#bigwm-overlay{position:fixed;pointer-events:none;z-index:' + OVERLAY_Z + ';display:none;overflow:hidden;}',
      '#bigwm-line{position:absolute;width:0;border-left:1px dashed rgba(255,255,255,.75);top:0;}',
      '#bigwm-ghost{position:absolute;border-radius:50%;border:2px dashed rgba(255,255,255,.85);box-sizing:border-box;}',
      '#bigwm-label{position:absolute;font:12px/1.4 -apple-system,"PingFang SC","Microsoft YaHei",sans-serif;color:#fff;background:rgba(0,0,0,.55);padding:2px 6px;border-radius:6px;white-space:nowrap;}'
    ].join('\n');
  }

  function injectStyle() {
    if (document.getElementById('bigwm-style')) return;
    const style = document.createElement('style');
    style.id = 'bigwm-style';
    style.textContent = overlayCss() + '\n' + panelCss();
    (document.head || document.documentElement || document).appendChild(style);
  }

  function updateOverlay(game) {
    const ov = ensureOverlay();
    if (!ov) return;
    const show = state.cfg.hint
      && game && !game.isLotteryMode() && game.isPlaying && !game.gameOver
      && game.toolMode === 'none'
      && state.snap && state.decision && state.decision.ok;
    if (!show) {
      ov.host.style.display = 'none';
      return;
    }
    const rect = getCanvasRect();
    if (!rect) {
      ov.host.style.display = 'none';
      return;
    }
    const snap = state.snap;
    const d = state.decision;
    const p = mapGameToCss(rect, snap.layout.visW, snap.layout.visH, d.x, d.rest.y);
    const size = 2 * snap.radii[snap.level] * p.k;
    const dropP = mapGameToCss(rect, snap.layout.visW, snap.layout.visH, d.x, snap.layout.dropY);

    ov.host.style.display = 'block';
    ov.host.style.left = rect.left + 'px';
    ov.host.style.top = rect.top + 'px';
    ov.host.style.width = rect.width + 'px';
    ov.host.style.height = rect.height + 'px';

    ov.line.style.display = 'block';
    ov.line.style.left = Math.round(p.x) + 'px';
    ov.line.style.height = Math.max(0, Math.round(dropP.y)) + 'px';

    ov.ghost.style.display = 'block';
    ov.ghost.style.width = Math.round(size) + 'px';
    ov.ghost.style.height = Math.round(size) + 'px';
    ov.ghost.style.left = Math.round(p.x - size / 2) + 'px';
    ov.ghost.style.top = Math.round(p.y - size / 2) + 'px';
    const showLevel = d.merges.length ? d.merges[d.merges.length - 1] : snap.level;
    ov.ghost.style.borderColor = hexToRgba(fruitColor(showLevel), 0.95);
    ov.ghost.style.background = hexToRgba(fruitColor(showLevel), 0.22);

    ov.label.style.display = 'block';
    ov.label.textContent = d.reason;
    ov.label.style.left = Math.round(Math.min(rect.width - 90, Math.max(0, p.x - 30))) + 'px';
    ov.label.style.top = Math.round(Math.max(0, p.y - size / 2 - 24)) + 'px';
  }

  /* ================================================================== */
  /* 六、跨 frame 消息总线：命令往下传，状态往上送（aman 同款信封）        */
  /* ================================================================== */

  function envelope(partial) {
    return Object.assign({ ns: NS, hops: 0 }, partial);
  }

  function postWin(w, msg) {
    try {
      if (w) w.postMessage(msg, '*');
    } catch (e) {}
  }

  function sendDown(msg) {
    const payload = envelope(msg);
    document.querySelectorAll('iframe').forEach(function (frame) {
      postWin(frame.contentWindow, payload);
    });
  }

  function sendUp(msg) {
    const payload = envelope(msg);
    if (window.parent && window.parent !== window) postWin(window.parent, payload);
  }

  let lastHelloAt = 0;

  /* worker 侧：响应直播间的 ping / set-cfg / cmd */
  function workerHandle(data) {
    if (!isGameHost()) return;
    if (data.type === 'ping') {
      const now = Date.now();
      if (now - lastHelloAt < HELLO_THROTTLE_MS) return;
      lastHelloAt = now;
      sendUp({ type: 'hello', payload: snapshot() });
      return;
    }
    if (data.type === 'set-cfg' && data.cfg) {
      if (!data.cfg.auto || data.cfg.autoRounds === false) {
        state.roundActions = new WeakMap();
        state.roundPhase = '';
      }
      state.cfg = sanitizeCfg(Object.assign({}, DEFAULTS, data.cfg));
      saveCfg(state.cfg);
      const game = resolveGame();
      syncDangerAssist(game);
      syncMergeAssist(game);
      syncRogueMode(game);
      pushStatus();
      return;
    }
    if (data.type === 'cmd' && data.cmd === 'toggle-auto') {
      state.cfg.auto = !state.cfg.auto;
      if (!state.cfg.auto) { state.roundActions = new WeakMap(); state.roundPhase = ''; }
      saveCfg(state.cfg);
      pushStatus();
    }
  }

  /* 直播间侧：收 worker 的 hello / status */
  function panelHandle(data) {
    if (data.type !== 'hello' && data.type !== 'status') return;
    const snap = data.payload;
    if (!snap || snap.script !== SCRIPT_VERSION) return;
    state.lastSnap = snap;
    state.lastHelloAt = Date.now();
    if (snap.cfg) state.cfg = sanitizeCfg(Object.assign({}, DEFAULTS, snap.cfg, { auto: snap.auto }));
    if (isRoomHost() && isTopWindow()) {
      mountPanel();
      renderPanel(snap);
    }
  }

  function onBus(ev) {
    const data = ev && ev.data;
    if (!data || data.ns !== NS) return;
    if (data.hops !== undefined && (!Number.isInteger(data.hops) || data.hops < 0)) return;
    const hops = (data.hops || 0) + 1;
    if (hops > 5) return;
    const fwd = Object.assign({}, data, { hops: hops });

    if (data.type === 'set-cfg' || data.type === 'cmd' || data.type === 'ping') {
      workerHandle(data);
      document.querySelectorAll('iframe').forEach(function (frame) {
        if (frame.contentWindow !== ev.source) postWin(frame.contentWindow, fwd);
      });
    }
    if (data.type === 'hello' || data.type === 'status') {
      panelHandle(data);
      if (window.parent && window.parent !== window && window.parent !== ev.source) {
        postWin(window.parent, fwd);
      }
    }
  }

  /* ================================================================== */
  /* 七、面板（直播间侧挂载；直接打开游戏页时就地挂载）                    */
  /* ================================================================== */

  function panelCss() {
    return [
      '#bigwm-host{position:fixed;top:88px;right:16px;width:min(340px,calc(100vw - 32px));z-index:' + PANEL_Z + ';font:12px/1.6 -apple-system,"PingFang SC","Microsoft YaHei",sans-serif;color:#edf5ed;box-sizing:border-box;}',
      '*{box-sizing:border-box;}',
      '[hidden]{display:none!important;}',
      '#bigwm-wrap{display:flex;flex-direction:column;max-height:calc(100dvh - 110px);background:rgba(20,40,32,.72);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);border:1px solid rgba(179,215,180,.3);border-radius:14px;box-shadow:0 8px 28px rgba(0,0,0,.2);overflow:hidden;}',
      '#bigwm-bar{display:flex;align-items:center;gap:8px;height:46px;padding:10px 12px 6px;flex-shrink:0;}',
      '#bigwm-title{flex:1;min-width:0;font:700 16px/1.5 "PingFang SC","Microsoft YaHei",sans-serif;color:#d5ebaf;letter-spacing:.3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
      '#bigwm-drag{display:flex;align-items:center;justify-content:center;flex:0 0 26px;width:26px;min-height:26px;height:26px;padding:0;cursor:grab;touch-action:none;user-select:none;-webkit-user-select:none;}',
      '#bigwm-drag::before{content:"";width:10px;height:15px;background:radial-gradient(circle,#b5c6b7 1.5px,transparent 1.7px) 0 0/5px 5px;}',
      '#bigwm-meta{display:flex;align-items:center;justify-content:space-between;gap:10px;height:28px;padding:0 16px 8px;flex-shrink:0;}',
      '#bigwm-version{font:11px/1.6 ui-monospace,monospace;color:#b5c6b7;flex-shrink:0;}',
      '#bigwm-phase{color:#d5ebaf;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
      '#bigwm-phase.danger{color:#ffd393;}',
      '#bigwm-summary{display:grid;grid-template-rows:48px 30px 48px;gap:6px;height:148px;padding:0 16px 10px;flex-shrink:0;}',
      '#bigwm-actions{display:flex;justify-content:flex-end;gap:8px;height:59px;padding:12px 16px;margin-top:auto;flex-shrink:0;border-top:1px solid rgba(179,215,180,.18);background:rgba(20,40,32,.18);}',
      'button{cursor:pointer;border:1px solid rgba(179,215,180,.32);background:rgba(148,180,154,.12);color:#edf5ed;border-radius:8px;padding:6px 14px;min-height:34px;font:inherit;}',
      'button:hover{background:rgba(148,180,154,.26);}',
      '#bigwm-run{background:rgba(155,198,122,.85);color:#183121;font-weight:650;min-width:70px;}',
      '#bigwm-run.on{background:rgba(45,94,63,.8);color:#edf5ed;}',
      'button:focus-visible,input:focus-visible{outline:2px solid #d5ebaf;outline-offset:3px;}',
      '#bigwm-detail{display:none;flex:0 1 350px;height:350px;padding:10px 16px 12px;min-height:0;overflow-y:auto;border-top:1px solid rgba(179,215,180,.18);scrollbar-width:thin;}',
      '#bigwm-detail.open{display:block;}',
      '.bigwm-row{display:flex;align-items:center;gap:8px;margin:6px 0;flex-wrap:wrap;}',
      '#bigwm-summary>.bigwm-row{margin:0;min-height:0;flex-wrap:nowrap;}',
      '#bigwm-score-row{align-items:flex-start;}',
      '#bigwm-score-row>span:first-child{flex:0 0 34px;}',
      '#bigwm-v-score{min-width:0;height:100%;overflow-y:auto;overflow-wrap:anywhere;line-height:20px;font-variant-numeric:tabular-nums;scrollbar-width:thin;}',
      '#bigwm-queue-label{flex:0 0 76px;white-space:nowrap;}',
      '.bigwm-k{color:#b5c6b7;min-width:34px;}',
      '.bigwm-dots{display:flex;gap:6px;align-items:center;min-width:0;height:30px;padding:3px;overflow-x:auto;scrollbar-width:thin;}',
      '.bigwm-dot{flex:0 0 20px;width:20px;height:20px;border-radius:50%;border:1px solid rgba(255,255,255,.5);display:flex;align-items:center;justify-content:center;font-size:10px;color:#fff;text-shadow:0 1px 2px rgba(0,0,0,.8);}',
      '.bigwm-dot.cur{outline:2px solid #d5ebaf;outline-offset:1px;}',
      '.bigwm-alert{min-height:0;height:100%;padding:4px 8px;line-height:19px;overflow-y:auto;overflow-wrap:anywhere;border-radius:8px;color:#d5ebaf;border:1px solid transparent;scrollbar-width:thin;}',
      '.bigwm-alert.show{background:rgba(117,77,33,.35);color:#ffe1b5;border-color:rgba(243,191,117,.3);}',
      '.bigwm-warn{margin-top:8px;color:#b5c6b7;font-size:11px;}',
      '#bigwm-merge-status,#bigwm-rogue-status,#bigwm-danger-status{height:60px;line-height:20px;color:#d5ebaf;overflow-y:auto;overflow-wrap:anywhere;scrollbar-width:thin;}',
      '.bigwm-value{flex:0 0 54px;text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums;}',
      'input[type="range"]{flex:1;min-width:60px;width:100px;accent-color:#abc78f;}',
      'input[type="number"]{width:64px;padding:3px 5px;border:1px solid rgba(179,215,180,.32);border-radius:5px;background:rgba(20,40,32,.4);color:inherit;font:inherit;}',
      'input:disabled{opacity:.5;cursor:default;}',
      'label{display:flex;align-items:center;gap:6px;cursor:pointer;min-width:0;}',
      'input[type="checkbox"]{accent-color:#abc78f;}',
      '@media(max-height:480px){#bigwm-wrap{max-height:calc(100dvh - 100px);}#bigwm-summary{height:118px;grid-template-rows:32px 28px 40px;gap:4px;}.bigwm-dots{height:28px;}}'
    ].join('\n');
  }

  function el(tag, id, text) {
    const node = document.createElement(tag);
    if (id === 'bigwm-row' || id === 'bigwm-warn' || id === 'bigwm-dots') node.className = id;
    else if (id) node.id = id;
    if (text) node.textContent = text;
    return node;
  }

  function bindTap(node, handler) {
    node.addEventListener('click', function (ev) { ev.stopPropagation(); handler(); });
  }

  function roomAside() {
    return document.querySelector(
      '.layout-Player-aside, #js-player-aside, .Player-aside, .layout-Player-asidetoggleShow'
    );
  }

  let panelLayoutMode = '';
  let resizeBound = false;
  let panelPosition = loadPanelPosition();

  function loadPanelPosition() {
    try {
      const pos = JSON.parse(localStorage.getItem(PANEL_POSITION_KEY));
      if (pos && Number.isFinite(pos.left) && Number.isFinite(pos.top)) {
        return { left: pos.left, top: pos.top };
      }
    } catch (e) {}
    return null;
  }

  function savePanelPosition(host) {
    const rect = host.getBoundingClientRect();
    panelPosition = { left: rect.left, top: rect.top };
    try {
      localStorage.setItem(PANEL_POSITION_KEY, JSON.stringify(panelPosition));
    } catch (e) {}
  }

  /* 未拖动时优先停靠弹幕栏；手动位置独立保存，不被布局轮询或 worker 配置覆盖。 */
  function layoutPanel() {
    const host = state.refs.host || document.getElementById('bigwm-host');
    if (!host) return;
    const aside = panelPosition ? null : roomAside();
    const mode = panelPosition ? 'manual' : aside ? 'aside' : 'float';
    if (aside) {
      if (host.parentNode !== aside) aside.insertBefore(host, aside.firstChild);
    } else if (document.body && host.parentNode !== document.body) {
      document.body.appendChild(host);
    }
    if (panelLayoutMode !== mode) {
      panelLayoutMode = mode;
      host.style.pointerEvents = 'auto';
      host.style.display = 'block';
      host.style.zIndex = PANEL_Z;
      host.style.bottom = 'auto';
      if (aside) {
        host.style.position = 'relative';
        host.style.left = 'auto';
        host.style.right = 'auto';
        host.style.top = '0';
        host.style.width = 'auto';
        host.style.margin = '8px 8px 0';
      } else {
        host.style.position = 'fixed';
        host.style.right = panelPosition ? 'auto' : '16px';
        host.style.left = 'auto';
        host.style.top = '88px';
        host.style.width = 'min(340px, calc(100vw - 32px))';
        host.style.margin = '0';
      }
      state.refs.wrap.style.maxHeight = panelPosition ? 'calc(100dvh - 16px)' : '';
    }
    if (panelPosition) {
      const rect = host.getBoundingClientRect();
      const viewWidth = window.innerWidth || document.documentElement.clientWidth;
      const viewHeight = window.innerHeight || document.documentElement.clientHeight;
      host.style.left = Math.round(Math.max(8, Math.min(panelPosition.left, viewWidth - rect.width - 8))) + 'px';
      host.style.top = Math.round(Math.max(8, Math.min(panelPosition.top, viewHeight - rect.height - 8))) + 'px';
    }
  }

  function bindPanelDrag(host, handle) {
    let drag = null;
    function capture(pointerId) {
      try { handle.setPointerCapture(pointerId); } catch (e) {}
    }
    function move(ev) {
      if (!drag || ev.pointerId !== drag.pointerId) return;
      ev.preventDefault();
      ev.stopPropagation();
      const dx = ev.clientX - drag.x;
      const dy = ev.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) < 3) return;
      const firstMove = !drag.moved;
      drag.moved = true;
      panelPosition = { left: drag.left + dx, top: drag.top + dy };
      layoutPanel();
      // 从弹幕栏移到 body 后重新捕获，跨过游戏 iframe 仍能继续拖动。
      if (firstMove) capture(drag.pointerId);
      handle.style.cursor = 'grabbing';
    }
    function finish(ev) {
      if (!drag || (ev.pointerId !== undefined && ev.pointerId !== drag.pointerId)) return;
      if (ev.pointerId !== undefined) ev.stopPropagation();
      const ended = drag;
      drag = null;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', finish);
      window.removeEventListener('blur', finish);
      try { handle.releasePointerCapture(ended.pointerId); } catch (e) {}
      handle.style.cursor = '';
      if (ended.moved) savePanelPosition(host);
    }
    handle.addEventListener('pointerdown', function (ev) {
      if (ev.button !== 0 || ev.isPrimary === false || drag) return;
      ev.preventDefault();
      ev.stopPropagation();
      const rect = host.getBoundingClientRect();
      drag = { pointerId: ev.pointerId, x: ev.clientX, y: ev.clientY, left: rect.left, top: rect.top, moved: false };
      handle.focus();
      capture(ev.pointerId);
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', finish);
      window.addEventListener('pointercancel', finish);
      window.addEventListener('blur', finish);
    });
    handle.addEventListener('click', function (ev) { ev.preventDefault(); ev.stopPropagation(); });
    handle.addEventListener('keydown', function (ev) {
      const delta = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, -10], ArrowDown: [0, 10] }[ev.key];
      if (!delta || drag) return;
      ev.preventDefault();
      ev.stopPropagation();
      const rect = host.getBoundingClientRect();
      panelPosition = { left: rect.left + delta[0], top: rect.top + delta[1] };
      layoutPanel();
      savePanelPosition(host);
    });
  }

  /* 面板控制指令：worker 侧本地直达，直播间侧广播进游戏 iframe */
  function panelSend(msg) {
    if (isGameHost()) {
      workerHandle(envelope(msg));
    } else {
      sendDown(msg);
    }
  }

  function emitCfg() {
    state.cfg = sanitizeCfg(state.cfg);
    saveCfg(state.cfg);
    panelSend({ type: 'set-cfg', cfg: state.cfg });
    renderPanel(localSnap());
  }

  function toggleAuto() {
    state.cfg.auto = !state.cfg.auto;
    state.cfg = sanitizeCfg(state.cfg);
    saveCfg(state.cfg);
    panelSend({ type: 'set-cfg', cfg: state.cfg });
    renderPanel(localSnap());
  }

  /* 面板渲染用的本地快照：游戏页（worker/独立打开）直接取实时状态；
     直播间侧用最近一次 worker 快照的镜像，未上线时按空盘渲染 */
  function localSnap() {
    if (isGameHost()) return snapshot();
    if (state.lastSnap && Date.now() - state.lastHelloAt < STALE_MS) {
      return Object.assign({}, state.lastSnap, { cfg: state.cfg, auto: state.cfg.auto });
    }
    return {
      rogueStatus: state.rogueStatus,
      rogueActive: rogueActive(state.game),
      mergeStatus: state.mergeStatus,
      dangerStatus: state.dangerStatus,
      melonGoalReached: false,
      script: SCRIPT_VERSION,
      phase: '等待游戏',
      auto: state.cfg.auto,
      cfg: state.cfg,
      err: '',
      hasGame: false,
      stats: { score: 0, highest: 0, melons: 0, drops: 0, hit: 0, total: 0, coins: null, hammer: null, bomb: null },
      queue: [],
      advice: ''
    };
  }

  function mountPanel() {
    if (state.shadowRoot || !document.body) return;
    panelLayoutMode = '';
    injectStyle();

    const host = el('div', 'bigwm-host');
    const shadow = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = panelCss();
    shadow.appendChild(style);

    const wrap = el('div', 'bigwm-wrap');
    const bar = el('div', 'bigwm-bar');
    const drag = el('button', 'bigwm-drag');
    drag.type = 'button';
    drag.title = '按住拖动窗口，松开后记住位置；也可用方向键移动';
    if (drag.setAttribute) drag.setAttribute('aria-label', '移动窗口');
    bindPanelDrag(host, drag);
    const title = el('div', 'bigwm-title', '合成大西瓜助手（FP 特供）');
    const meta = el('div', 'bigwm-meta');
    const version = el('span', 'bigwm-version', 'v' + SCRIPT_VERSION);
    const actions = el('div', 'bigwm-actions');
    const phase = el('div', 'bigwm-phase', '等待游戏');
    const run = el('button', 'bigwm-run', '挂机');
    run.type = 'button';
    bindTap(run, toggleAuto);
    const more = el('button', 'bigwm-more', '设置');
    more.type = 'button';
    bindTap(more, function () {
      state.panelOpen = !state.panelOpen;
      renderPanel(localSnap());
    });
    bar.appendChild(drag);
    bar.appendChild(title);
    meta.appendChild(phase);
    meta.appendChild(version);
    actions.appendChild(more);
    actions.appendChild(run);

    const summary = el('div', 'bigwm-summary');
    const detail = el('div', 'bigwm-detail');
    const alert = el('div', 'bigwm-alert');

    const scoreRow = el('div', 'bigwm-row');
    scoreRow.id = 'bigwm-score-row';
    scoreRow.appendChild(el('span', '', '状态'));
    const scoreVal = el('span', 'bigwm-v-score', '--');
    scoreRow.appendChild(scoreVal);
    summary.appendChild(scoreRow);

    const queueRow = el('div', 'bigwm-row');
    const queueLabel = el('span', 'bigwm-queue-label', '队列');
    queueRow.appendChild(queueLabel);
    const queueDots = el('div', 'bigwm-dots');
    queueRow.appendChild(queueDots);
    summary.appendChild(queueRow);
    summary.appendChild(alert);

    const chkHint = el('input');
    chkHint.type = 'checkbox';
    const lblHint = el('label');
    lblHint.appendChild(chkHint);
    lblHint.appendChild(document.createTextNode('显示建议标记'));
    chkHint.addEventListener('change', function () {
      state.cfg.hint = chkHint.checked;
      emitCfg();
    });

    const chkSettle = el('input');
    chkSettle.type = 'checkbox';
    const lblSettle = el('label');
    lblSettle.appendChild(chkSettle);
    lblSettle.appendChild(document.createTextNode('等落稳再投'));
    chkSettle.addEventListener('change', function () {
      state.cfg.settleWait = chkSettle.checked;
      emitCfg();
    });

    const chkRow = el('div', 'bigwm-row');
    chkRow.appendChild(lblHint);
    chkRow.appendChild(lblSettle);
    detail.appendChild(chkRow);

    const roundRow = el('div', 'bigwm-row');
    const chkRounds = el('input');
    chkRounds.type = 'checkbox';
    const roundsLabel = el('label');
    roundsLabel.appendChild(chkRounds);
    roundsLabel.appendChild(document.createTextNode('自动开局/续局'));
    chkRounds.addEventListener('change', function () {
      state.cfg.autoRounds = chkRounds.checked;
      emitCfg();
    });
    const chkPaid = el('input');
    chkPaid.type = 'checkbox';
    const paidLabel = el('label');
    paidLabel.appendChild(chkPaid);
    paidLabel.appendChild(document.createTextNode('允许花西瓜币开局'));
    chkPaid.addEventListener('change', function () {
      state.cfg.paidRounds = chkPaid.checked;
      emitCfg();
    });
    roundRow.appendChild(roundsLabel);
    roundRow.appendChild(paidLabel);
    detail.appendChild(roundRow);

    const slideRow = el('div', 'bigwm-row');
    slideRow.appendChild(el('span', '', '间隔'));
    const slide = el('input');
    slide.type = 'range';
    slide.min = '0.8';
    slide.max = '3.0';
    slide.step = '0.1';
    const slideVal = el('span', 'bigwm-v-interval', '1.2s');
    slideVal.className = 'bigwm-value';
    slide.addEventListener('input', function () {
      state.cfg.interval = Math.round(Number(slide.value) * 10) / 10;
      slideVal.textContent = state.cfg.interval.toFixed(1) + 's';
      emitCfg();
    });
    slideRow.appendChild(slide);
    slideRow.appendChild(slideVal);
    detail.appendChild(slideRow);

    const dangerRow = el('div', 'bigwm-row');
    const dangerLabel = el('label', '', '死亡判定线上移');
    const dangerSlide = el('input');
    dangerSlide.type = 'range';
    dangerSlide.min = '0';
    dangerSlide.max = '800';
    dangerSlide.step = '1';
    dangerSlide.setAttribute && dangerSlide.setAttribute('aria-label', '死亡判定线上移');
    const dangerVal = el('span', '', '原位');
    dangerVal.className = 'bigwm-value';
    dangerSlide.addEventListener('input', function () {
      state.cfg.dangerLift = Number(dangerSlide.value);
      emitCfg();
    });
    dangerLabel.appendChild(dangerSlide);
    dangerRow.appendChild(dangerLabel);
    dangerRow.appendChild(dangerVal);
    detail.appendChild(dangerRow);
    const melonGoalModeRow = el('div', 'bigwm-row');
    const melonGoalModeLabel = el('label');
    const chkMelonGoal = el('input');
    chkMelonGoal.type = 'checkbox';
    chkMelonGoal.addEventListener('change', function () {
      state.cfg.melonGoalMode = chkMelonGoal.checked;
      emitCfg();
    });
    melonGoalModeLabel.appendChild(chkMelonGoal);
    melonGoalModeLabel.appendChild(document.createTextNode('冲瓜模式（暂时禁用死亡线）'));
    melonGoalModeRow.appendChild(melonGoalModeLabel);
    detail.appendChild(melonGoalModeRow);
    const targetRow = el('div', 'bigwm-row');
    const targetLabel = el('label', '', '目标西瓜数量');
    const targetInput = el('input');
    targetInput.type = 'number';
    targetInput.min = '1';
    targetInput.max = '999';
    targetInput.step = '1';
    targetInput.setAttribute && targetInput.setAttribute('aria-label', '目标西瓜数量');
    targetInput.addEventListener('change', function () {
      state.cfg.melonTarget = targetInput.value === '' ? DEFAULTS.melonTarget : Number(targetInput.value);
      emitCfg();
      targetInput.value = String(state.cfg.melonTarget);
    });
    targetLabel.appendChild(targetInput);
    targetRow.appendChild(targetLabel);
    targetRow.appendChild(el('span', '', '个 / 本局'));
    detail.appendChild(targetRow);
    const dangerStatus = el('div', 'bigwm-danger-status', '原始死亡判定线');
    detail.appendChild(dangerStatus);
    detail.appendChild(el('div', 'bigwm-warn', '冲瓜模式开启后隐藏死亡线，达到本局目标自动恢复原始死亡线；下一局重新生效。手动/挂机均适用，已结束的对局不能恢复。'));

    const mergeRow = el('div', 'bigwm-row');
    const mergeLabel = el('label', '', '额外合并距离');
    const mergeSlide = el('input');
    mergeSlide.type = 'range';
    mergeSlide.min = '0';
    mergeSlide.max = '800';
    mergeSlide.step = '1';
    mergeSlide.setAttribute && mergeSlide.setAttribute('aria-label', '额外合并距离');
    const mergeVal = el('span', '', '关闭');
    mergeVal.className = 'bigwm-value';
    mergeSlide.addEventListener('input', function () {
      state.cfg.mergeExtra = Number(mergeSlide.value);
      emitCfg();
    });
    mergeLabel.appendChild(mergeSlide);
    mergeRow.appendChild(mergeLabel);
    mergeRow.appendChild(mergeVal);
    detail.appendChild(mergeRow);
    const mergeStatus = el('div', 'bigwm-merge-status', '原始合并距离');
    detail.appendChild(mergeStatus);
    detail.appendChild(el('div', 'bigwm-warn', '实验选项：默认 +200px，最大 +800px；0 恢复原距离。'));

    const rogueRow = el('div', 'bigwm-row');
    const rogueLabel = el('label');
    const chkRogue = el('input');
    chkRogue.type = 'checkbox';
    rogueLabel.appendChild(chkRogue);
    rogueLabel.appendChild(document.createTextNode('流氓模式（智能选果）'));
    chkRogue.addEventListener('change', function () {
      state.cfg.rogueMode = chkRogue.checked;
      emitCfg();
    });
    rogueRow.appendChild(rogueLabel);
    detail.appendChild(rogueRow);
    const noiseRow = el('div', 'bigwm-row');
    const noiseLabel = el('label', '', '选果噪声');
    const noiseSlide = el('input');
    noiseSlide.type = 'range';
    noiseSlide.min = '0';
    noiseSlide.max = '50';
    noiseSlide.step = '1';
    const noiseVal = el('span', '', '15%');
    noiseVal.className = 'bigwm-value';
    noiseLabel.appendChild(noiseSlide);
    noiseRow.appendChild(noiseLabel);
    noiseRow.appendChild(noiseVal);
    noiseSlide.addEventListener('input', function () {
      state.cfg.rogueNoise = Number(noiseSlide.value);
      emitCfg();
    });
    detail.appendChild(noiseRow);
    const rogueStatus = el('div', 'bigwm-rogue-status', '流氓模式未开启');
    detail.appendChild(rogueStatus);
    detail.appendChild(el('div', 'bigwm-warn', '生成时按盘面选果；当前已生成水果不变。噪声只混入安全次优选择。'));

    detail.appendChild(el('div', 'bigwm-warn',
      '无有效建议或危险区拦投时沿边兜底；不动网络、不直接改分数、不自动用道具。'));

    wrap.appendChild(bar);
    wrap.appendChild(meta);
    wrap.appendChild(summary);
    wrap.appendChild(detail);
    wrap.appendChild(actions);
    shadow.appendChild(wrap);
    document.body.appendChild(host);
    state.shadowRoot = shadow;
    state.refs = {
      host: host, wrap: wrap, drag: drag, more: more, phase: phase, run: run, detail: detail, alert: alert,
      scoreVal: scoreVal, queueDots: queueDots, queueLabel: queueLabel,
      chkRogue: chkRogue, noiseSlide: noiseSlide, noiseVal: noiseVal, rogueStatus: rogueStatus,
      chkRounds: chkRounds, chkPaid: chkPaid,
      mergeSlide: mergeSlide, mergeVal: mergeVal, mergeStatus: mergeStatus,
      dangerSlide: dangerSlide, dangerVal: dangerVal, chkMelonGoal: chkMelonGoal, targetRow: targetRow, targetInput: targetInput, dangerStatus: dangerStatus,
      chkHint: chkHint, chkSettle: chkSettle, slide: slide, slideVal: slideVal
    };
    if (!resizeBound) {
      resizeBound = true;
      window.addEventListener('resize', layoutPanel);
    }
    layoutPanel();
    renderPanel(localSnap());
  }

  function renderPanel(snap) {
    if (!state.shadowRoot || !state.refs.run) return;
    if (!snap) snap = localSnap();
    const r = state.refs;
    const cfg = snap.cfg || state.cfg;

    r.phase.textContent = snap.phase;
    r.phase.title = snap.phase;
    const dangerPhase = snap.phase === '尽力投放' || snap.phase === '边缘投放' || snap.phase === '边缘建议';
    r.phase.className = dangerPhase ? 'danger' : '';

    r.run.textContent = snap.auto ? '停止' : '挂机';
    r.run.className = snap.auto ? 'on' : '';
    r.detail.className = state.panelOpen ? 'open' : '';
    r.more.textContent = state.panelOpen ? '收起设置' : '设置';
    if (r.more.setAttribute) r.more.setAttribute('aria-expanded', String(state.panelOpen));

    if (dangerPhase) {
      r.alert.textContent = snap.phase === '尽力投放'
        ? '安全空间不足，正在选择最低风险落点继续投放。'
        : (snap.advice || '边缘兜底') + '；沿边继续投放。';
      r.alert.className = 'bigwm-alert show';
    } else {
      r.alert.textContent = snap.advice || (snap.hasGame ? '等待投放建议' : '连接游戏后显示投放建议');
      r.alert.className = 'bigwm-alert';
    }

    const s = snap.stats;
    let text;
    if (snap.phase === '等待开局') {
      text = '已连接游戏；开启挂机可自动开局，或在游戏画面点击开始';
    } else if (!snap.hasGame && snap.phase !== '等待游戏') {
      text = '已连接游戏页面，' + snap.phase;
    } else if (!snap.hasGame) {
      text = '从直播间打开「合成大西瓜」后自动连接';
    } else if (snap.phase === '等待免费次数') {
      text = '免费次数已用完；可等免费次数恢复，或在设置中允许花西瓜币开局';
    } else if (snap.phase === '等待手动处理') {
      text = '操作后 15 秒仍未切换；请检查游戏，处理后关闭再开启挂机以重试';
    } else {
      const melonCount = s.melons + (cfg.melonGoalMode ? '/' + cfg.melonTarget : '');
      text = '分 ' + s.score + ' · 最高 ' + fruitName(s.highest) + ' · 瓜×' + melonCount + ' · 投 ' + s.drops;
      if (cfg.melonGoalMode && snap.melonGoalReached) text += ' · 死亡线已恢复';
      if (s.total > 0) text += ' · 命中 ' + Math.round(100 * s.hit / s.total) + '%';
      if (s.coins !== null && s.coins !== undefined) text += ' · 币 ' + s.coins;
    }
    r.scoreVal.textContent = text;
    r.scoreVal.title = text;

    // 队列：当前 + 后 4 手（服务器预先下发，当前生成时已 shift 消费）
    r.queueLabel.textContent = snap.rogueActive ? '当前 / 原队列' : '队列';
    r.queueDots.textContent = '';
    for (let i = 0; i < snap.queue.length; i++) {
      const dot = el('div');
      dot.className = 'bigwm-dot' + (i === 0 ? ' cur' : '');
      dot.style.background = fruitColor(snap.queue[i]);
      dot.textContent = String(snap.queue[i]);
      dot.title = fruitName(snap.queue[i]) + (snap.rogueActive && i > 0 ? '（服务器原果，生成时重新选择）' : '');
      r.queueDots.appendChild(dot);
    }

    r.chkRogue.checked = cfg.rogueMode === true;
    r.noiseSlide.value = String(cfg.rogueNoise === undefined ? 15 : cfg.rogueNoise);
    r.noiseVal.textContent = r.noiseSlide.value + '%';
    r.rogueStatus.textContent = snap.rogueStatus || '等待游戏确认';
    r.mergeSlide.value = String(cfg.mergeExtra || 0);
    r.mergeVal.textContent = cfg.mergeExtra > 0 ? '+' + cfg.mergeExtra + 'px' : '关闭';
    r.mergeStatus.textContent = snap.mergeStatus || '等待游戏确认';
    r.dangerSlide.value = String(cfg.dangerLift || 0);
    r.dangerSlide.disabled = cfg.melonGoalMode === true;
    r.dangerVal.textContent = cfg.melonGoalMode ? '目标模式' : cfg.dangerLift > 0 ? '+' + cfg.dangerLift + 'px' : '原位';
    r.chkMelonGoal.checked = cfg.melonGoalMode === true;
    r.targetRow.hidden = cfg.melonGoalMode !== true;
    r.targetInput.disabled = cfg.melonGoalMode !== true;
    if (state.shadowRoot.activeElement !== r.targetInput) {
      r.targetInput.value = String(cfg.melonTarget === undefined ? DEFAULTS.melonTarget : cfg.melonTarget);
    }
    r.dangerStatus.textContent = snap.dangerStatus || '等待游戏确认';
    r.chkRounds.checked = cfg.autoRounds !== false;
    r.chkPaid.checked = cfg.paidRounds === true;
    r.chkHint.checked = cfg.hint !== false;
    r.chkSettle.checked = cfg.settleWait !== false;
    r.slide.value = String(cfg.interval);
    r.slideVal.textContent = Number(cfg.interval).toFixed(1) + 's';
    if (snap.err) {
      r.alert.textContent = snap.err;
      r.alert.className = 'bigwm-alert show';
    }
    r.alert.title = r.alert.textContent;
    r.mergeStatus.title = r.mergeStatus.textContent;
    r.dangerStatus.title = r.dangerStatus.textContent;
    r.rogueStatus.title = r.rogueStatus.textContent;
    if (panelPosition) layoutPanel();
  }

  /* ================================================================== */
  /* 八、启动：游戏页 = worker（独立打开时兼面板），直播间 = 面板           */
  /* ================================================================== */

  function bootWorker() {
    setInterval(tick, TICK_MS);
    // 直接打开活动页（顶层窗口）时没有直播间可挂面板，就地显示
    if (isTopWindow()) mountPanel();
    tick();
  }

  function bootRoom() {
    const start = function () {
      if (!document.body && !document.documentElement) return;
      mountPanel();
    };
    start();
    setInterval(function () {
      sendDown({ type: 'ping' });
      layoutPanel();
      // worker 长时间无应答：面板回落到等待游戏（游戏被关闭/刷新）
      if (state.shadowRoot && state.lastSnap && Date.now() - state.lastHelloAt >= STALE_MS) {
        renderPanel(localSnap());
      }
    }, PING_MS);
    sendDown({ type: 'ping' });
    // 弹幕/礼物会让页面每秒变更几十次 DOM，观察器只负责把被挤掉的面板挂回去，
    // 必须防抖且不做其他事，避免打满主线程（aman 同款处理）。
    let remountTimer = 0;
    const obs = new MutationObserver(function () {
      if (remountTimer) return;
      remountTimer = setTimeout(function () {
        remountTimer = 0;
        if (state.refs.host && !document.getElementById('bigwm-host')) {
          state.shadowRoot = null;
          state.refs = {};
          panelLayoutMode = '';
          mountPanel();
        }
      }, 600);
    });
    if (document.documentElement) {
      obs.observe(document.documentElement, { childList: true, subtree: true });
    }
  }

  function boot() {
    if (window.__BIGWM_BOOTED__) return;
    window.__BIGWM_BOOTED__ = true;
    window.addEventListener('message', onBus);
    if (isGameHost()) {
      bootWorker();
      return;
    }
    if (isRoomHost() && isTopWindow()) {
      bootRoom();
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
