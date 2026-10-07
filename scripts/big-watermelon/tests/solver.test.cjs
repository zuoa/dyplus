'use strict';

/* 求解器纯函数测试：从真实源码 brace-matching 抽取声明，在干净 vm 里执行。
   不引入浏览器/jsdom/npm 依赖，跑法：node --test scripts/big-watermelon/tests/solver.test.cjs */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const source = fs.readFileSync(path.join(__dirname, '../big-watermelon.user.js'), 'utf8');

function extractBlock(src, startToken) {
  const start = src.indexOf(startToken);
  if (start < 0) throw new Error('missing ' + startToken);
  const ob = src.indexOf('{', start);
  const br = src.indexOf('[', start);
  const open = (ob < 0 ? br : (br < 0 ? ob : Math.min(ob, br))); // 对象/数组字面量都支持
  if (open < 0) throw new Error('no bracket after ' + startToken);
  const openCh = src[open];
  const closeCh = openCh === '{' ? '}' : ']';
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    const ch = src[i];
    if (ch === openCh) depth++;
    else if (ch === closeCh) {
      depth--;
      if (depth === 0) return src.slice(start, i + 1);
    }
  }
  throw new Error('unclosed ' + startToken);
}

/* 单行数值常量没有花括号，用正则取整行 */
function extractConst(src, name) {
  const re = new RegExp('const ' + name + ' = ([^;\\n]+);');
  const m = src.match(re);
  if (!m) throw new Error('missing const ' + name);
  return 'const ' + name + ' = ' + m[1] + ';';
}

const SNIPPET = [
  extractConst(source, 'MAX_LEVEL'),
  extractConst(source, 'MERGE_GAP'),
  extractConst(source, 'SAFE_MARGIN'),
  extractConst(source, 'SETTLE_STEP0'),
  extractConst(source, 'SETTLE_STEPS'),
  extractConst(source, 'CASCADE_LIMIT'),
  extractConst(source, 'AUDIT_DELAY_MS'),
  extractConst(source, 'SETTLE_TIMEOUT_MS'),
  'const state = { settle: null };',
  extractBlock(source, 'const FRUIT_BASE = {'),
  extractBlock(source, 'const WEIGHTS = {'),
  extractBlock(source, 'const DEFAULTS = {'),
  extractBlock(source, 'function clampNum('),
  extractBlock(source, 'function sanitizeCfg('),
  extractBlock(source, 'function hexToRgba('),
  extractBlock(source, 'function fruitName('),
  extractBlock(source, 'function fruitColor('),
  extractBlock(source, 'function surfaceY('),
  extractBlock(source, 'function clampX('),
  extractBlock(source, 'function settleX('),
  extractBlock(source, 'function clampFruitPosition('),
  extractBlock(source, 'function mergeDistOK('),
  extractBlock(source, 'function simulateCascade('),
  extractBlock(source, 'function surfaceFruits('),
  extractBlock(source, 'function ladderInversions('),
  extractBlock(source, 'function ladderInsertX('),
  extractBlock(source, 'function genCandidates('),
  extractBlock(source, 'function boardMaxTop('),
  extractBlock(source, 'function evaluateBoard('),
  extractBlock(source, 'function firstMergeOnFall('),
  extractBlock(source, 'function solveDrop('),
  extractBlock(source, 'function rankNeededFruits('),
  extractBlock(source, 'function chooseNeededFruit('),
  extractBlock(source, 'function mapGameToCss('),
  extractBlock(source, 'function autoDropBlock('),
  extractBlock(source, 'function canAutoDrop('),
  extractBlock(source, 'function queueLevels('),
  extractBlock(source, 'function auditPlan('),
  'globalThis.S = { MAX_LEVEL, MERGE_GAP, SAFE_MARGIN, FRUIT_BASE, WEIGHTS, DEFAULTS, clampNum, sanitizeCfg, hexToRgba, fruitName, fruitColor, surfaceY, clampX, settleX, clampFruitPosition, mergeDistOK, simulateCascade, surfaceFruits, ladderInversions, ladderInsertX, genCandidates, boardMaxTop, evaluateBoard, firstMergeOnFall, solveDrop, rankNeededFruits, chooseNeededFruit, mapGameToCss, canAutoDrop, queueLevels, auditPlan };'
].join('\n');

const box = {};
vm.createContext(box);
vm.runInContext(SNIPPET, box);
const S = box.S;

/* vm 跨 realm 的数组/对象过 JSON 归一后再 deepEqual，避免原型比较误报 */
const J = (x) => JSON.parse(JSON.stringify(x));

/* ------- 测试脚手架：布局 / 水果 / 快照 ---- */

const RADII = [0];
for (let L = 1; L <= 11; L++) RADII.push(S.FRUIT_BASE[L].radius);

function mkLayout(over) {
  return Object.assign({
    halfW: 336,      // playWidth = 672
    floorY: 0,
    dangerY: 900,
    playTop: 950,
    dropY: 980,
    visW: 750,
    visH: 1000
  }, over || {});
}

function fruit(level, x, y, r) {
  return { level: level, x: x, y: y, r: r === undefined ? RADII[level] : r };
}

function mkSnap(over) {
  return Object.assign({
    layout: mkLayout(),
    radii: RADII.slice(),
    fruits: [],
    level: 2,
    queue: [3, 2]
  }, over || {});
}

/* =================== surfaceY =================== */

test('surfaceY：空盘返回地板支撑高度', () => {
  assert.equal(S.surfaceY([], 0, 26, 100), 26);
  assert.equal(S.surfaceY([], -40, 41, -300), 1);
});

test('surfaceY：正落在已有水果上方时取圆面高度', () => {
  const fruits = [fruit(1, 0, 26)]; // r=26 落在地板
  // 同半径 26 骑上去：圆心距 52，正上方 y = 26 + 52 = 78
  assert.equal(S.surfaceY(fruits, 0, 26, 0), 78);
  // 半径 41 压在 26 上：sum=67，正上方 y = 26+67 = 93
  assert.equal(S.surfaceY(fruits, 0, 41, 0), 93);
});

test('surfaceY：水平距离超出两圆相切范围时不计入', () => {
  const fruits = [fruit(1, 0, 26)];
  assert.equal(S.surfaceY(fruits, 0, 26, 53), 26);   // 53 > 26+26
  assert.equal(S.surfaceY(fruits, 0, 26, 52), 26);   // 恰好相切 = 边界，按游戏逻辑取地板
});

/* =================== settleX =================== */

test('settleX：空地上投放不滚动，落回原地上方', () => {
  const layout = mkLayout();
  const rest = S.settleX([], layout, 26, 100);
  assert.equal(rest.x, 100);
  assert.equal(rest.y, 26);
});

test('settleX：落在斜坡上会滚到与地上水果相切的谷底', () => {
  const layout = mkLayout();
  const fruits = [fruit(1, 0, 26)]; // 地板上一颗 r=26
  // 从土坡上（x=30 在 (0,26) 半径 26+26 影响圈内）投放 → 沿坡滚到相切处 x≈52。
  // 离散滚动的停点误差以步长为界（平地上无坡无信号回拉），合成判定有 8px 宽容值兜底。
  const rest = S.settleX(fruits, layout, 26, 30);
  assert.ok(Math.abs(rest.x - 52) <= 3, 'x=' + rest.x);
  assert.ok(Math.abs(rest.y - 26) <= 1.5, 'y=' + rest.y);
});

test('settleX：平地上投放不横向滚动（物理上无坡可下）', () => {
  const layout = mkLayout();
  const fruits = [fruit(1, 0, 26)];
  const rest = S.settleX(fruits, layout, 26, 200);
  assert.equal(rest.x, 200);
  assert.equal(rest.y, 26);
});

test('settleX：完全确定（两次调用结果逐位相等）', () => {
  const layout = mkLayout();
  const fruits = [fruit(2, -100, 41), fruit(4, 80, 60), fruit(6, 0, 260)];
  const a = S.settleX(fruits, layout, 30, 150);
  const b = S.settleX(fruits, layout, 30, 150);
  assert.deepEqual(a, b);
});

test('settleX：贴墙投放被 clamp 在墙内', () => {
  const layout = mkLayout();
  const rest = S.settleX([], layout, 26, 999);
  assert.equal(rest.x, layout.halfW - 26);
});

/* ============== clampFruitPosition / mergeDistOK ============== */

test('clampFruitPosition：x/y 都收进界内', () => {
  const p = S.clampFruitPosition(mkLayout(), 9999, -9999, 50);
  assert.equal(p.x, 336 - 50);
  assert.equal(p.y, 50);
  const q = S.clampFruitPosition(mkLayout(), -9999, 9999, 50);
  assert.equal(q.x, -(336 - 50));
  assert.equal(q.y, 950 - 50);
});

test('mergeDistOK：镜像游戏 8px 宽容值', () => {
  const a = { x: 0, y: 0, r: 54 };
  const b = { x: 116, y: 0, r: 54 };   // 108 + 8 = 116 → 合
  const c = { x: 117, y: 0, r: 54 };   // 超出 → 不合
  assert.equal(S.mergeDistOK(a, b), true);
  assert.equal(S.mergeDistOK(a, c), false);
});

/* =================== simulateCascade =================== */

test('simulateCascade：同级相切合并、+9px 不合并', () => {
  const layout = mkLayout();
  const far = S.simulateCascade([], layout, RADII, fruit(3, 117, 54));
  // 放下的水果没有同伴 → 不合并
  assert.deepEqual(J(far.merges), []);
  assert.equal(far.board.length, 1);
});

test('simulateCascade：3+3 合成 4，新果在较低者位置（clamp 会抬高）', () => {
  const layout = mkLayout();
  const placed = fruit(3, 108, 54);                  // 与 (0,40) 的 3 级在阈值内
  const board = [fruit(3, 0, 40)];                   // 较低者 y=40
  const out = S.simulateCascade(board, layout, RADII, placed);
  assert.deepEqual(J(out.merges), [4]);
  assert.equal(out.board.length, 1);                 // 2 进 1 出
  assert.equal(out.board[0].level, 4);
  assert.equal(out.board[0].x, 0);                   // 取较低者 x
  // 游戏的 clampFruitPosition 会把 y 抬到 floorY + 新半径（40 + 60）
  assert.equal(out.board[0].y, 60);
  assert.equal(out.board[0].r, RADII[4]);
});

test('simulateCascade：级联 3+3 旁边再合 4 → 出 5，净减 2', () => {
  const layout = mkLayout();
  const placed = fruit(3, 108, 54);
  const board = [
    fruit(3, 0, 54),
    // 新 4 级生成于较低者 (0,54)、clamp 后 (0,60)，与这颗 4 级相距 30 < 60+60+8 → 连消
    fruit(4, 30, 60)
  ];
  const out = S.simulateCascade(board, layout, RADII, placed);
  assert.deepEqual(J(out.merges), [4, 5]);
  assert.equal(out.board.length, 1);                 // 2 颗 + 1 投放 - 2 = 1
});

test('simulateCascade：11 级封顶不再合并', () => {
  const layout = mkLayout();
  const placed = fruit(11, 170, 170);
  const board = [fruit(11, 0, 170)];
  const out = S.simulateCascade(board, layout, RADII, placed);
  assert.deepEqual(J(out.merges), []);
  assert.equal(out.board.length, 2);
});

/* =================== 梯次 =================== */

test('ladderInsertX：落在正确等级区间中点', () => {
  const fruits = [fruit(1, -200, 26), fruit(3, 0, 54), fruit(5, 200, 76)];
  const x = S.ladderInsertX(fruits, RADII[4], 4, 336);
  assert.ok(x > 0 && x < 200, 'x=' + x);
  // 投 1 级应落在最左侧
  const x1 = S.ladderInsertX(fruits, RADII[1], 1, 336);
  assert.ok(x1 < -200, 'x1=' + x1);
});

test('ladderInsertX：空盘回中心', () => {
  assert.equal(S.ladderInsertX([], RADII[2], 2, 336), 0);
});

test('ladderInversions：左小右大为 0，逆序计数正确', () => {
  const sorted = [fruit(1, -200, 26), fruit(3, 0, 54), fruit(5, 200, 76)];
  assert.equal(S.ladderInversions(sorted).inv, 0);
  const mixed = [fruit(5, -200, 76), fruit(1, 0, 26), fruit(3, 200, 54)];
  assert.equal(S.ladderInversions(mixed).inv, 2);    // (5,1) (5,3)
});

/* =================== 候选生成 =================== */

test('genCandidates：包含表面水果正上方与左右切点，且确定', () => {
  const layout = mkLayout();
  const fruits = [fruit(2, -100, 41), fruit(2, 100, 41)];
  const a = S.genCandidates(fruits, layout, RADII[2], 2);
  const b = S.genCandidates(fruits, layout, RADII[2], 2);
  assert.deepEqual(a, b);
  assert.ok(a.indexOf(-100) >= 0, '含正上方 -100');
  assert.ok(a.indexOf(100) >= 0, '含正上方 100');
  // 左切点：-100 - (41+41) + 2 = -180
  assert.ok(a.indexOf(-180) >= 0, '含左切点 -180');
  // 全部落在墙内
  for (const x of a) assert.ok(x >= -(layout.halfW - RADII[2]) - 0.01 && x <= layout.halfW - RADII[2] + 0.01);
});

/* =================== solveDrop =================== */

test('solveDrop：空盘直接合并双胞胎优先于空位', () => {
  const layout = mkLayout();
  // 盘上 5 级一个，投 5 级 → 合并出 6
  const snap = mkSnap({ layout: layout, level: 5, fruits: [fruit(5, -100, 76)] });
  const d = S.solveDrop(snap, S.WEIGHTS);
  assert.equal(d.ok, true);
  assert.equal(d.danger, false);
  assert.deepEqual(J(d.merges), [6]);
  assert.ok(/合并→苹果/.test(d.reason), d.reason);
  // 落点需与同伴处于合成距离内（切点谷底 ± 宽容值 8）
  assert.ok(Math.abs(d.x + 100) <= 76 + 76 + 8, 'x=' + d.x);
});

test('solveDrop：能直接出西瓜时 watermelon 标记置位', () => {
  const layout = mkLayout();
  const snap = mkSnap({ layout: layout, level: 10, fruits: [fruit(10, 0, 164)] });
  const d = S.solveDrop(snap, S.WEIGHTS);
  assert.equal(d.ok, true);
  assert.deepEqual(J(d.merges), [11]);
  assert.equal(d.watermelon, true);
  assert.ok(d.terms.watermelon > 0);
});

test('solveDrop：所有落点都越线 → 仍返回最低风险的有效落点', () => {
  // 警戒线只离地 45：半径 41 的落位顶端 = 41 > 45-12 = 33，任何位置都不安全
  const layout = mkLayout({ dangerY: 45 });
  const snap = mkSnap({ layout: layout, level: 2, fruits: [] });
  const d = S.solveDrop(snap, S.WEIGHTS);
  assert.equal(d.ok, true);
  assert.equal(d.danger, true);
  assert.equal(d.fallback, true);
  assert.ok(Number.isFinite(d.x));
});

test('solveDrop：有高塔时不往塔顶堆，落到地面高度', () => {
  // 左边一颗高塔（顶端 312，警戒线 400），投 2 级应落在塔侧平地而不是塔顶
  const layout = mkLayout({ dangerY: 400 });
  const tower = [];
  let y = 26;
  for (let i = 0; i < 6; i++) { tower.push(fruit(1, -250, y)); y += 52; }
  const snap = mkSnap({ layout: layout, level: 2, fruits: tower });
  const d = S.solveDrop(snap, S.WEIGHTS);
  assert.equal(d.ok, true);
  assert.equal(d.danger, false);
  // 落定高度应在地面层（r=41），而不是骑在 312 高的塔顶（≈353）
  assert.ok(d.rest.y < 100, '塔顶高度 y=' + d.rest.y);
  // 无双胞胎时平地候选同分，任意平地位置都可接受，但不许贴塔左侧陡坡
  assert.ok(d.x > -250, 'x=' + d.x);
});

test('solveDrop：右侧有同级双胞胎时贴着合并', () => {
  const layout = mkLayout({ dangerY: 400 });
  const tower = [];
  let y = 26;
  for (let i = 0; i < 6; i++) { tower.push(fruit(1, -250, y)); y += 52; }
  tower.push(fruit(2, 100, 41));   // 右侧平地一颗 2 级
  const snap = mkSnap({ layout: layout, level: 2, fruits: tower });
  const d = S.solveDrop(snap, S.WEIGHTS);
  assert.equal(d.ok, true);
  assert.deepEqual(J(d.merges), [3]);
  assert.ok(Math.abs(d.x - 100) <= 41 + 41 + 8, '贴双胞胎，x=' + d.x);
});

/* =================== mapGameToCss =================== */

test('mapGameToCss：与游戏 getDropXFromTouch 互逆', () => {
  const rect = { width: 900, height: 1200, left: 0, top: 0 };
  const p1 = S.mapGameToCss(rect, 750, 1000, 375, 0);
  assert.equal(p1.k, 1.2);
  assert.equal(Math.round(p1.x), 900);           // 右边缘
  assert.equal(Math.round(p1.y), 600);           // 垂直中心
  const p2 = S.mapGameToCss(rect, 750, 1000, -375, 500);
  assert.equal(Math.round(p2.x), 0);
  assert.equal(Math.round(p2.y), 0);             // 顶端
  const p3 = S.mapGameToCss(rect, 750, 1000, 0, -500);
  assert.equal(Math.round(p3.y), 1200);          // 底部
});

/* =================== sanitizeCfg =================== */

test('sanitizeCfg：间隔钳位 0.8–3.0，未知字段丢弃', () => {
  const cfg = S.sanitizeCfg({ interval: 99, auto: 'yes', hint: false, settleWait: 1, hack: 1 });
  assert.equal(cfg.interval, 3.0);
  assert.equal(cfg.auto, false);        // 只有 === true 才开
  assert.equal(cfg.hint, false);
  assert.equal(cfg.settleWait, true);
  assert.deepEqual(Object.keys(cfg).sort(), ['auto', 'autoRounds', 'dangerLift', 'hint', 'interval', 'melonGoalMode', 'melonTarget', 'mergeExtra', 'paidRounds', 'rogueMode', 'rogueNoise', 'settleWait']);
  assert.equal(S.sanitizeCfg({ interval: 'abc' }).interval, 1.2);
  assert.equal(S.sanitizeCfg(null).auto, false);
});

test('sanitizeCfg：合法值原样保留', () => {
  const cfg = S.sanitizeCfg({ interval: 2.0, auto: true });
  assert.equal(cfg.interval, 2.0);
  assert.equal(cfg.auto, true);
});

/* =================== canAutoDrop =================== */

function fakeGame(over) {
  const base = {
    isLotteryMode: function () { return false; },
    isPlaying: true,
    gameOver: false,
    toolMode: 'none',
    toolUseInProgress: false,
    pendingDrop: false,
    hasDroppedFruitInDangerZone: function () { return false; },
    droppingFruitId: null,
    nextDropAllowedAt: 0,
    lastDropAt: 0,
    currentFruit: { id: 1, level: 2, dropped: false, node: { isValid: true, position: { x: 0, y: 0 } } }
  };
  return Object.assign(base, over || {});
}

const CFG = { auto: true, hint: true, settleWait: true, interval: 1.2 };

test('canAutoDrop：正常路径放行', () => {
  assert.equal(S.canAutoDrop(fakeGame(), CFG, 1e9), true);
});

test('canAutoDrop：抽奖/道具/结束/未开局/悬空果 全部拦截', () => {
  assert.equal(S.canAutoDrop(fakeGame({ isLotteryMode: function () { return true; } }), CFG, 1e9), false);
  assert.equal(S.canAutoDrop(fakeGame({ toolMode: 'bomb' }), CFG, 1e9), false);
  assert.equal(S.canAutoDrop(fakeGame({ toolUseInProgress: true }), CFG, 1e9), false);
  assert.equal(S.canAutoDrop(fakeGame({ gameOver: true }), CFG, 1e9), false);
  assert.equal(S.canAutoDrop(fakeGame({ isPlaying: false }), CFG, 1e9), false);
  assert.equal(S.canAutoDrop(fakeGame({ pendingDrop: true }), CFG, 1e9), false);
  assert.equal(S.canAutoDrop(fakeGame({ currentFruit: null }), CFG, 1e9), false);
  assert.equal(S.canAutoDrop(fakeGame({ currentFruit: { id: 1, dropped: true, node: { isValid: true } } }), CFG, 1e9), false);
});

test('canAutoDrop：危险区交给边缘兜底投放，不单独阻塞循环', () => {
  assert.equal(S.canAutoDrop(fakeGame({ hasDroppedFruitInDangerZone: () => true }), CFG, 1e9), true);
});

test('canAutoDrop：等落稳 + 游戏自身冷却 + 自定义间隔', () => {
  assert.equal(S.canAutoDrop(fakeGame({ droppingFruitId: 7 }), CFG, 1e9), false);
  assert.equal(S.canAutoDrop(fakeGame({ droppingFruitId: 7 }), { auto: true, settleWait: false, interval: 1.2 }, 1e9), true);
  // nowSec < nextDropAllowedAt + 0.05
  assert.equal(S.canAutoDrop(fakeGame({ nextDropAllowedAt: 100 }), CFG, 100.02), false);
  assert.equal(S.canAutoDrop(fakeGame({ nextDropAllowedAt: 100 }), CFG, 100.06), true);
  // 距上次投放不足间隔
  assert.equal(S.canAutoDrop(fakeGame({ lastDropAt: 100 }), CFG, 101), false);
  assert.equal(S.canAutoDrop(fakeGame({ lastDropAt: 100 }), CFG, 101.3), true);
  // 间隔可低于 0.45 但不低于游戏硬下限
  assert.equal(S.canAutoDrop(fakeGame({ lastDropAt: 100 }), { auto: true, settleWait: true, interval: 0.3 }, 100.4), false);
  assert.equal(S.canAutoDrop(fakeGame({ lastDropAt: 100 }), { auto: true, settleWait: true, interval: 0.3 }, 100.46), true);
  assert.equal(S.canAutoDrop(fakeGame(), { auto: false, settleWait: true, interval: 1.2 }, 1e9), false);
});

/* =================== queueLevels / auditPlan =================== */

test('queueLevels：当前 + 后 4 手', () => {
  const game = {
    currentFruit: { level: 6 },
    serverDropFruits: [
      { stage: 1, level: 7 }, { stage: 2, level: 3 }, { stage: 3, level: 2 },
      { stage: 4, level: 5 }, { stage: 5, level: 9 }
    ]
  };
  assert.deepEqual(J(S.queueLevels(game)), [6, 7, 3, 2, 5]);
  assert.deepEqual(J(S.queueLevels({ currentFruit: null, serverDropFruits: [] })), []);
});

test('auditPlan：条件满足时对账，命中/未命中都计数', () => {
  const st = { plan: { id: 1, merges: 2, before: 10, at: Date.now() - 5000 }, planStats: { hit: 0, total: 0 } };
  const game = { currentFruit: { id: 2 }, droppingFruitId: null, fruits: { size: 9 } };
  // 期望 = 10 + 1 - 2 = 9 → 命中
  const r1 = S.auditPlan(st, game, Date.now());
  assert.deepEqual(J(r1), { hit: true, expected: 9, actual: 9 });
  assert.equal(st.planStats.hit, 1);
  assert.equal(st.planStats.total, 1);
  assert.equal(st.plan, null);

  // 未命中的情形
  const st2 = { plan: { id: 1, merges: 0, before: 10, at: Date.now() - 5000 }, planStats: { hit: 0, total: 0 } };
  const r2 = S.auditPlan(st2, { currentFruit: { id: 2 }, droppingFruitId: null, fruits: { size: 8 } }, Date.now());
  assert.equal(r2.hit, false);
  assert.equal(st2.planStats.total, 1);
  assert.equal(st2.planStats.hit, 0);
});

test('auditPlan：下一颗未生成/未落稳/时间未到 时不审计', () => {
  const now = Date.now();
  const base = { plan: { id: 1, merges: 0, before: 5, at: now - 3000 }, planStats: { hit: 0, total: 0 } };
  assert.equal(S.auditPlan({ plan: null, planStats: base.planStats }, { currentFruit: null, droppingFruitId: null, fruits: { size: 5 } }, now), null);
  const sameFruit = JSON.parse(JSON.stringify(base));
  assert.equal(S.auditPlan(sameFruit, { currentFruit: { id: 1 }, droppingFruitId: null, fruits: { size: 5 } }, now), null);
  const moving = JSON.parse(JSON.stringify(base));
  assert.equal(S.auditPlan(moving, { currentFruit: { id: 2 }, droppingFruitId: 1, fruits: { size: 5 } }, now), null);
  const early = { plan: { id: 1, merges: 0, before: 5, at: now }, planStats: { hit: 0, total: 0 } };
  assert.equal(S.auditPlan(early, { currentFruit: { id: 2 }, droppingFruitId: null, fruits: { size: 5 } }, now), null);
  // 上面这些都不该动 plan
  assert.ok(early.plan);
});

/* =================== 展示辅助 =================== */

test('hexToRgba / fruitName / fruitColor', () => {
  assert.equal(S.hexToRgba('#3E62B1', 0.25), 'rgba(62,98,177,0.25)');
  assert.equal(S.fruitName(11), '大西瓜');
  assert.equal(S.fruitName(99), '99');
  assert.equal(S.fruitColor(11), '#518935');
});


test('sanitizeCfg：实验合并距离默认 200px，限于 0–800px，保留已保存的设置', () => {
  assert.equal(S.DEFAULTS.mergeExtra, 200);
  assert.equal(S.sanitizeCfg({}).mergeExtra, 200);
  assert.equal(S.sanitizeCfg(null).mergeExtra, 200);
  assert.equal(S.sanitizeCfg({ mergeExtra: 'bad' }).mergeExtra, 200);
  assert.equal(S.sanitizeCfg({ mergeExtra: 0 }).mergeExtra, 0);
  assert.equal(S.sanitizeCfg({ mergeExtra: -1 }).mergeExtra, 0);
  assert.equal(S.sanitizeCfg({ mergeExtra: 900 }).mergeExtra, 800);
  assert.equal(S.sanitizeCfg({ mergeExtra: 800 }).mergeExtra, 800);
  assert.equal(S.sanitizeCfg({ mergeExtra: 200 }).mergeExtra, 200);
  assert.equal(S.sanitizeCfg({ mergeExtra: 24 }).mergeExtra, 24);
});


test('sanitizeCfg：自动续局默认开启，付费开局必须明确开启', () => {
  assert.equal(S.sanitizeCfg({ auto: true }).autoRounds, true);
  assert.equal(S.sanitizeCfg({ auto: true }).paidRounds, false);
  assert.equal(S.sanitizeCfg({ paidRounds: 'true' }).paidRounds, false);
  assert.equal(S.sanitizeCfg({ autoRounds: false, paidRounds: true }).autoRounds, false);
  assert.equal(S.sanitizeCfg({ paidRounds: true }).paidRounds, true);
});


test('流氓模式：默认关闭、噪声默认 15%，配置钳位到 0–50%', () => {
  assert.equal(S.sanitizeCfg({}).rogueMode, false);
  assert.equal(S.sanitizeCfg({ rogueMode: 'true' }).rogueMode, false);
  assert.equal(S.sanitizeCfg({ rogueMode: true }).rogueMode, true);
  assert.equal(S.sanitizeCfg({}).rogueNoise, 15);
  assert.equal(S.sanitizeCfg({ rogueNoise: 0 }).rogueNoise, 0);
  assert.equal(S.sanitizeCfg({ rogueNoise: 99 }).rogueNoise, 50);
  assert.equal(S.sanitizeCfg({ rogueNoise: -1 }).rogueNoise, 0);
  assert.equal(S.sanitizeCfg({ rogueNoise: 'bad' }).rogueNoise, 15);
});

function neededSnap(fruits, layout) {
  return { fruits, layout: layout || mkLayout(), radii: RADII, queue: [9, 8], level: 0 };
}

test('智能选果：盘面有半个西瓜时优先选 10 级配对出瓜，不生成 11 级', () => {
  const ranked = S.rankNeededFruits(neededSnap([fruit(10, 0, 164)]));
  assert.equal(ranked[0].level, 10);
  assert.equal(ranked[0].decision.watermelon, true);
  assert.ok(ranked.every(c => c.level >= 1 && c.level <= 10));
});

test('智能选果：按实际缺口配对，空盘优先小果，忽略将被重选的未来队列', () => {
  const snap = neededSnap([fruit(3, 0, 54)]);
  const ranked = S.rankNeededFruits(snap);
  assert.equal(ranked[0].level, 3);
  assert.equal(S.rankNeededFruits(neededSnap([]))[0].level, 1);
  assert.deepEqual(J(S.rankNeededFruits({ ...snap, queue: [1, 2] })), J(ranked));
});

test('智能选果：危险和装不进场地的候选排除，求解不改变原快照', () => {
  const snap = neededSnap([], mkLayout({ halfW: 30 }));
  const before = JSON.stringify(snap);
  const ranked = S.rankNeededFruits(snap);
  assert.deepEqual(J(ranked.map(c => c.level)), [1]);
  assert.equal(JSON.stringify(snap), before);
  assert.equal(S.rankNeededFruits(neededSnap([], mkLayout({ dangerY: 45 }))).length, 0);
});

test('选果噪声：0% 必选最优，15% 按阈值触发且只在前三个次优中选', () => {
  const ranked = [1, 2, 3, 4, 5].map(level => ({ level, decision: { reason: 'test' } }));
  const noRandom = () => { throw new Error('不应取随机数'); };
  assert.equal(S.chooseNeededFruit(ranked, 9, 0, noRandom).level, 1);
  assert.equal(S.chooseNeededFruit(ranked, 9, 15, () => 0.15).level, 1);
  for (const [ticket, expected] of [[0, 2], [0.5, 3], [0.99, 4]]) {
    const draws = [0.149, ticket];
    const choice = S.chooseNeededFruit(ranked, 9, 15, () => draws.shift());
    assert.equal(choice.level, expected);
    assert.equal(choice.noise, true);
  }
  assert.equal(S.chooseNeededFruit(ranked.slice(0, 1), 9, 50, noRandom).level, 1);
  assert.equal(S.chooseNeededFruit([], 9, 50, noRandom).level, 9);
});


test('智能选果：选择能够连续补齐 3→4→5 的水果', () => {
  const ranked = S.rankNeededFruits(neededSnap([fruit(3, 0, 54), fruit(4, 110, 60)]));
  assert.equal(ranked[0].level, 3);
  assert.deepEqual(J(ranked[0].decision.merges), [4, 5]);
});


test('solveDrop：不足安全边距但仍未越线时给出贴线落点', () => {
  const d = S.solveDrop({ fruits: [], layout: mkLayout({ dangerY: 90 }), radii: RADII, level: 2, queue: [] });
  assert.equal(d.ok, true);
  assert.equal(d.danger, false);
  assert.equal(d.fallback, true);
  assert.ok(d.maxTop <= 90);
});

test('solveDrop：无安全点时远离高塔，选择最低堆高', () => {
  const layout = mkLayout({ dangerY: 45 });
  const d = S.solveDrop({ fruits: [fruit(4, 0, 60)], layout, radii: RADII, level: 2, queue: [] });
  assert.equal(d.ok, true);
  assert.equal(d.rest.y, 41);
  assert.ok(Math.abs(d.x) >= 101, '不往高塔上继续堆');
});


test('范围合并：使用碰撞半径及配置距离，阈值内合并、阈值外不合并', () => {
  const a = { level: 2, x: 0, y: 0, r: 41, cr: 30 };
  const b = { level: 2, x: 100, y: 0, r: 41, cr: 30 };
  assert.equal(S.mergeDistOK(a, b, 40), true);
  assert.equal(S.mergeDistOK(a, b, 39), false);
  assert.equal(S.mergeDistOK(a, b), false);
});

test('范围合并：中间有异级水果不阻挡近距合并，级联继续使用额外距离', () => {
  const board = [fruit(3, 0, 54), fruit(1, 90, 26), fruit(4, -180, 60)];
  const placed = fruit(3, 180, 55);
  assert.equal(S.simulateCascade(board, mkLayout(), RADII, placed).merges.length, 0);
  assert.deepEqual(J(S.simulateCascade(board, mkLayout(), RADII, placed, 88).merges), [4, 5]);
});

test('下落范围：距离够时提前相遇，不穿过实体支撑终点，不合异级或封顶果', () => {
  const fruits = [fruit(3, 0, 54)];
  const hit = S.firstMergeOnFall(fruits, 3, 54, 54, 0, 150, 980, 108);
  assert.ok(hit && hit.y > 150 && hit.y < 271);
  assert.equal(S.firstMergeOnFall(fruits, 3, 54, 54, 0, 300, 980, 108), null);
  assert.equal(S.firstMergeOnFall(fruits, 3, 54, 54, 217, 54, 980, 108), null);
  assert.equal(S.firstMergeOnFall(fruits, 2, 41, 41, 0, 41, 980, 108), null);
  assert.equal(S.firstMergeOnFall([fruit(11, 0, 170)], 11, 170, 170, 0, 170, 980, 208), null);
});

test('冲瓜模式配置：默认关闭、目标默认 5 个，目标钳位且模式必须明确开启', () => {
  const cfg = S.sanitizeCfg({});
  assert.equal(cfg.melonGoalMode, false);
  assert.equal(cfg.melonTarget, 5);
  assert.equal(S.sanitizeCfg({ melonGoalMode: 'true' }).melonGoalMode, false);
  assert.equal(S.sanitizeCfg({ melonGoalMode: true }).melonGoalMode, true);
  for (const [value, expected] of [[0, 1], [1000, 999], ['8', 8], [4.6, 5], ['oops', 5], [Infinity, 5]]) {
    assert.equal(S.sanitizeCfg({ melonTarget: value }).melonTarget, expected);
  }
  assert.equal(cfg.dangerLift, 0);
  assert.equal(S.sanitizeCfg({ dangerLift: -20 }).dangerLift, 0);
  assert.equal(S.sanitizeCfg({ dangerLift: 1000 }).dangerLift, 800);
});

test('禁用死亡线：求解与智能选果继续考虑旧线之上的合成，堆高仍影响评分', () => {
  const snap = { fruits: [fruit(11, 0, 170)], layout: mkLayout({ dangerY: 60 }), radii: RADII, level: 3, queue: [] };
  assert.equal(S.solveDrop(snap).danger, true);
  assert.equal(S.rankNeededFruits(snap).length, 0);
  const free = { ...snap, layout: { ...snap.layout, dangerDisabled: true } };
  const decision = S.solveDrop(free);
  assert.equal(decision.danger, false);
  assert.equal(decision.fallback, false);
  assert.equal(decision.terms.danger, 0);
  assert.ok(decision.terms.height < 0);
  assert.ok(Number.isFinite(decision.score));
  assert.ok(S.rankNeededFruits(free).length > 0);
});

test('落点预测：窄场地内隔着异级水果可提前合并下层同级果', () => {
  const snap = { fruits: [fruit(3, 0, 54), fruit(4, 0, 168)], layout: mkLayout({ halfW: 60 }), radii: RADII, level: 3, queue: [] };
  const normal = S.solveDrop(snap);
  const expanded = S.solveDrop({ ...snap, mergeGap: 208 });
  assert.equal(normal.merges.length, 0);
  assert.ok(expanded.merges.length > 0);
  assert.equal(expanded.expandedMerge, true);
  assert.match(expanded.reason, /范围合并/);
});
