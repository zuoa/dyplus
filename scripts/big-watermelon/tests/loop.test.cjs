'use strict';

/* 自动投放循环测试：整份 userscript 进 vm（跳过 boot），用假游戏对象驱动 api.tick()。
   跑法：node --test scripts/big-watermelon/tests/loop.test.cjs */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const source = fs.readFileSync(path.join(__dirname, '../big-watermelon.user.js'), 'utf8');

/* 在启动判断前截断，注入 api 导出后收口 IIFE（与 aman-bepao 的 lifecycle 测试同法） */
const CUT = "  if (document.readyState === 'loading') {";
const cutAt = source.indexOf(CUT);
if (cutAt < 0) throw new Error('boot guard not found');
const HEAD = source.slice(0, cutAt);
const TAIL = [
  '  globalThis.api = {',
  '    state: state,',
  '    tick: tick,',
  '    syncMergeAssist: syncMergeAssist,',
  '    syncDangerAssist: syncDangerAssist,',
  '    syncRogueMode: syncRogueMode,',
  '    executeDrop: executeDrop,',
  '    canAutoDrop: canAutoDrop,',
  '    auditPlan: auditPlan,',
  '    solveCurrent: solveCurrent,',
  '    replaceSolver: function (fn) { solveDrop = fn; },',
  '    replaceCascade: function (fn) { simulateCascade = fn; },',
  '    readSnapshot: readSnapshot,',
  '    workerHandle: workerHandle,',
  '    onBus: onBus,',
  '    snapshot: snapshot,',
  '    pushStatus: pushStatus,',
  '    emitCfg: emitCfg,',
  '    toggleAuto: toggleAuto,',
  '    localSnap: localSnap,',
  '    mountPanelNow: mountPanel,',
  '    saveCfg: saveCfg',
  '  };',
  '})();'
].join('\n');

/* ------- 最小 DOM 桩 ------- */

function fakeNode(tag) {
  return {
    tagName: (tag || 'div').toUpperCase(),
    id: '',
    className: '',
    style: {},
    children: [],
    checked: false,
    value: '',
    min: '', max: '', step: '', type: '',
    title: '',
    listeners: {},
    get textContent() { return this._text || ''; },
    set textContent(v) { this._text = v; this.children = []; },   // 真实 DOM：置文本会清掉子节点
    appendChild: function (c) { this.children.push(c); return c; },
    attachShadow: function () { return this; },
    addEventListener: function (type, handler) { this.listeners[type] = handler; },
    getBoundingClientRect: function () { return { left: 0, top: 0, width: 0, height: 0 }; }
  };
}

function makeSandbox() {
  const intervals = [];
  const documentStub = {
    readyState: 'complete',
    body: fakeNode('body'),
    head: fakeNode('head'),
    documentElement: fakeNode('html'),
    getElementById: function () { return null; },
    querySelector: function () { return null; },
    querySelectorAll: function () { return []; },
    createElement: function (tag) { return fakeNode(tag); },
    createTextNode: function (t) { return { text: t }; },
    addEventListener: function () {}
  };
  const posted = [];   // sendUp 发到 window.parent 的消息
  const sandbox = {
    console: console,
    Date: Date,
    Math: Math,
    JSON: JSON,
    Promise: Promise,
    setInterval: function (fn, ms) { intervals.push(fn); return intervals.length; },
    clearInterval: function () {},
    setTimeout: function (fn) { if (typeof fn === 'function') fn(); return 0; },
    clearTimeout: function () {},
    document: documentStub,
    window: {
      System: { import: function () { return Promise.resolve({ cclegacy: { director: {} } }); } },
      addEventListener: function () {},
      postMessage: function (msg) { posted.push(msg); },
      __BIGWM_BOOTED__: false
    },
    localStorage: {
      store: {},
      getItem: function (k) { return k in this.store ? this.store[k] : null; },
      setItem: function (k, v) { this.store[k] = String(v); }
    },
    location: { pathname: '/pages/vibe-lab-act202607-game/home' }
  };
  sandbox.window.parent = { postMessage: sandbox.window.postMessage };  // 模拟被 iframe 加载
  sandbox.globalThis = sandbox;
  sandbox.window.localStorage = sandbox.localStorage;
  vm.createContext(sandbox);
  vm.runInContext(HEAD + '\n' + TAIL, sandbox);
  sandbox.__intervals = intervals;
  sandbox.__posted = posted;
  return sandbox;
}

/* ------- 假游戏对象 ------- */

const RADII = [0, 26, 41, 54, 60, 76, 92, 97, 129, 154, 164, 170];

function mkCurrent(id, level) {
  return {
    id: id,
    level: level,
    dropped: false,
    radius: RADII[level],
    node: {
      isValid: true,
      position: { x: 0, y: 0 },
      setPosition: function (x, y) { this.position.x = x; this.position.y = y; }
    }
  };
}

function fakeGame(over) {
  const g = {
    isLotteryMode: function () { return false; },
    spawnNextFruit: function () {},
    isPlaying: true,
    gameOver: false,
    toolMode: 'none',
    toolUseInProgress: false,
    pendingDrop: false,
    hasDroppedFruitInDangerZone: function () { return false; },
    hasFruitAboveDangerLine: function () { return false; },
    droppingFruitId: null,
    nextDropAllowedAt: 0,
    lastDropAt: 0,
    playWidth: 672,
    dangerY: 900,
    playTop: 950,
    dropY: 980,
    visibleWidth: 750,
    visibleHeight: 1000,
    getFruitRadius: function (L) { return RADII[L]; },
    getFruitFloorY: function () { return 0; },
    fruits: new Map(),
    serverDropFruits: [
      { stage: 1, level: 3 }, { stage: 2, level: 2 }, { stage: 3, level: 4 },
      { stage: 4, level: 2 }, { stage: 5, level: 5 }
    ],
    score: 0,
    highestLevel: 0,
    dropCount: 0,
    watermelonMergeTotal: 0,
    toolInventory: {
      getSnapshot: function () { return { currencies: { watermelonCoins: 3, fishFins: 0 }, tools: { bomb: 1, hammer: 0 } }; }
    },
    currentFruit: mkCurrent(1, 2),
    droppedX: null,
    dropCount_: 0,
    dropCurrentFruitAt: function (x) { g.droppedX = x; g.dropCount_ += 1; g.pendingDrop = true; },
    node: { isValid: true }
  };
  // 真实游戏里 currentFruit 也挂在 fruits Map 里（createFruit 时 set）
  g.fruits.set(g.currentFruit.node, g.currentFruit);
  return Object.assign(g, over || {});
}

function withGame(game, fn) {
  const box = makeSandbox();
  box.window.__cc = null;
  box.api.state.cc = { director: {} };       // 直接注入引擎桩，绕过 System.import 异步
  box.api.state.game = game;
  return fn(box.api, box);
}

/* =================== 用例 =================== */

test('tick：自动开启时调用游戏自身的 setPosition + dropCurrentFruitAt', () => {
  withGame(fakeGame(), function (api) {
    api.state.cfg.auto = true;
    const cur = api.state.game.currentFruit;
    api.tick();
    assert.equal(api.state.game.dropCount_, 1, '投放一次');
    assert.equal(cur.node.position.x, api.state.decision.x, '先瞬移到落点（=onTouchMove）');
    assert.equal(cur.node.position.y, api.state.game.dropY, 'y 用游戏自己的 dropY');
    assert.equal(api.state.drops, 1);
    assert.ok(api.state.plan, '记录审计计划');
    assert.equal(api.state.phase, '挂机中');
  });
});

test('tick：busy 锁 + pendingDrop 防止连投', () => {
  withGame(fakeGame(), function (api) {
    api.state.cfg.auto = true;
    api.tick();
    assert.equal(api.state.game.dropCount_, 1);
    api.state.game.pendingDrop = false;      // 游戏侧补间结束
    api.tick();                              // 距上次投放极近：busy('drop',700) 拦截
    assert.equal(api.state.game.dropCount_, 1, '700ms 内不重投');
  });
});

test('tick：间隔不足不投', () => {
  withGame(fakeGame({ lastDropAt: Date.now() / 1000 - 0.5 }), function (api) {
    api.state.cfg.auto = true;
    api.state.cfg.interval = 1.2;
    api.tick();
    assert.equal(api.state.game.dropCount_, 0);
    assert.equal(api.state.phase, '等待投放间隔');
  });
});

test('tick：auto 关闭时不投，相位为手动建议', () => {
  withGame(fakeGame(), function (api) {
    api.state.cfg.auto = false;
    api.tick();
    assert.equal(api.state.game.dropCount_, 0);
    assert.equal(api.state.phase, '手动建议');
    assert.ok(api.state.decision && api.state.decision.ok, '手动建议仍要给出落点');
  });
});

test('tick：抽奖模式不干预', () => {
  withGame(fakeGame({ isLotteryMode: function () { return true; } }), function (api) {
    api.state.cfg.auto = true;
    api.tick();
    assert.equal(api.state.game.dropCount_, 0);
    assert.equal(api.state.phase, '抽奖模式（不干预）');
  });
});

test('tick：道具使用中暂停', () => {
  withGame(fakeGame({ toolMode: 'bomb' }), function (api) {
    api.state.cfg.auto = true;
    api.tick();
    assert.equal(api.state.game.dropCount_, 0);
    assert.equal(api.state.phase, '道具使用中');
  });
});

test('tick：游戏结束后不投', () => {
  withGame(fakeGame({ gameOver: true }), function (api) {
    api.state.cfg.auto = true;
    api.tick();
    assert.equal(api.state.game.dropCount_, 0);
    assert.equal(api.state.phase, '已结束');
  });
});

test('tick：盘面已越线时沿边投放，调用后立即恢复游戏危险判定', () => {
  const game = fakeGame({ hasDroppedFruitInDangerZone: function () { return true; } });
  const original = Object.getOwnPropertyDescriptor(game, 'hasDroppedFruitInDangerZone');
  game.dropCurrentFruitAt = function (x) {
    if (this.hasDroppedFruitInDangerZone()) return;
    assert.equal(this.gameOver, false);
    this.droppedX = x;
    this.dropCount_ += 1;
    this.pendingDrop = true;
  };
  withGame(game, function (api) {
    api.state.cfg.auto = true;
    api.tick();
    assert.equal(game.dropCount_, 1);
    assert.equal(api.state.phase, '边缘投放');
    assert.equal(Math.abs(game.droppedX), game.playWidth / 2 - game.currentFruit.radius);
    assert.deepEqual(Object.getOwnPropertyDescriptor(game, 'hasDroppedFruitInDangerZone'), original);
    assert.equal(game.hasDroppedFruitInDangerZone(), true);
    api.tick();
    assert.equal(game.dropCount_, 1, 'pendingDrop 防止重复投放');
  });
});

test('tick：所有落点预测越线时沿边投放，不危险暂停', () => {
  withGame(fakeGame({ dangerY: 45 }), function (api) {
    api.state.cfg.auto = true;
    api.tick();
    assert.equal(api.state.game.dropCount_, 1);
    assert.equal(api.state.phase, '边缘投放');
    assert.equal(api.state.decision.danger, true);
    assert.equal(api.state.decision.ok, true);
    assert.equal(api.state.game.droppedX, api.state.decision.x);
    assert.equal(Math.abs(api.state.decision.x), 336 - 41);
  });
});

test('tick：无建议、无效坐标或求解异常时仍可沿边投放', () => {
  const solvers = [
    () => null,
    () => ({ ok: false, reason: '暂无有效落点' }),
    () => ({ ok: true, x: NaN }),
    () => { throw new Error('solver failed'); }
  ];
  for (const solver of solvers) {
    withGame(fakeGame(), function (api) {
      api.replaceSolver(solver);
      api.state.cfg.auto = true;
      api.tick();
      assert.equal(api.state.game.dropCount_, 1);
      assert.equal(api.state.phase, '边缘投放');
      assert.equal(Math.abs(api.state.game.droppedX), 336 - 41);
      assert.equal(api.state.lastErr, '');
    });
  }
});

test('tick：级联模型本身异常时仍沿边投放，不把未知合成记入命中审计', () => {
  withGame(fakeGame(), function (api) {
    api.replaceCascade(() => { throw new Error('cascade failed'); });
    api.state.cfg.auto = true;
    api.tick();
    assert.equal(api.state.game.dropCount_, 1);
    assert.equal(api.state.phase, '边缘投放');
    assert.equal(Math.abs(api.state.game.droppedX), 336 - 41);
    assert.equal(api.state.plan, null);
    assert.equal(api.state.lastErr, '');
  });
});

test('tick：边缘兜底选较低一侧，危险状态变化立即使缓存失效', () => {
  const game = fakeGame();
  let dangerous = false;
  game.hasDroppedFruitInDangerZone = () => dangerous;
  const tower = mkCurrent(9, 1);
  tower.dropped = true;
  tower.node.position = { x: -295, y: 500 };
  game.fruits.set(tower.node, tower);
  withGame(game, function (api) {
    api.tick();
    assert.equal(api.state.decision.edgeFallback, undefined);
    dangerous = true;
    api.state.cfg.auto = true;
    api.tick();
    assert.equal(api.state.phase, '边缘投放');
    assert.equal(game.droppedX, 295, '左侧有塔，沿右边落下');
  });
});

test('tick：边缘投放失败时恢复继承的危险判定，下拍仍可重试', () => {
  const game = fakeGame();
  delete game.hasDroppedFruitInDangerZone;
  const original = () => true;
  Object.setPrototypeOf(game, { hasDroppedFruitInDangerZone: original });
  game.dropCurrentFruitAt = function () { throw new Error('drop failed'); };
  withGame(game, function (api, box) {
    let now = Date.now();
    box.Date = { now: () => now };
    api.state.cfg.auto = true;
    api.tick();
    assert.equal(api.state.phase, '投放未完成');
    assert.equal(api.state.drops, 0);
    assert.equal(Object.hasOwn(game, 'hasDroppedFruitInDangerZone'), false);
    assert.equal(game.hasDroppedFruitInDangerZone, original);
    game.dropCurrentFruitAt = function (x) {
      if (this.hasDroppedFruitInDangerZone()) return;
      this.droppedX = x;
      this.pendingDrop = true;
    };
    now += 1000;
    api.tick();
    assert.equal(api.state.drops, 1);
    assert.equal(Object.hasOwn(game, 'hasDroppedFruitInDangerZone'), false);
    assert.equal(game.hasDroppedFruitInDangerZone, original);
  });
});

test('tick：等待落稳（droppingFruitId 非空时不投）', () => {
  withGame(fakeGame({ droppingFruitId: 9 }), function (api) {
    api.state.cfg.auto = true;
    api.state.cfg.settleWait = true;
    api.tick();
    assert.equal(api.state.game.dropCount_, 0);
    api.state.cfg.settleWait = false;
    api.tick();
    assert.equal(api.state.game.dropCount_, 1, '关掉等待立即投');
  });
});

test('tick：currentFruit 缺失时不投不炸', () => {
  withGame(fakeGame({ currentFruit: null }), function (api) {
    api.state.cfg.auto = true;
    api.tick();
    assert.equal(api.state.game.dropCount_, 0);
    assert.equal(api.state.phase, '等待下一颗');
  });
});

test('tick：审计在下一颗生成且落稳后结算', () => {
  withGame(fakeGame(), function (api) {
    api.state.cfg.auto = true;
    api.tick();
    const game = api.state.game;
    const plan = api.state.plan;
    assert.ok(plan, '有审计计划');
    // 模拟游戏流程：上一颗已落（dropped=true 仍在 Map）、下一颗生成并注册进 Map；
    // 把计划时间拨回 5s 前满足审计延迟。期望 = before(1) + 1(新当前) - 0(无合并) = 2
    game.pendingDrop = false;
    game.droppingFruitId = null;
    const oldCur = game.currentFruit;
    oldCur.dropped = true;
    oldCur.node.position.y = 26;
    game.currentFruit = mkCurrent(2, 3);
    game.fruits.set(game.currentFruit.node, game.currentFruit);
    plan.at = Date.now() - 5000;
    api.tick();
    assert.equal(api.state.planStats.total, 1, '审计只结算一次');
    assert.equal(api.state.plan, null);
    assert.equal(api.state.planStats.hit, 1, '空盘无合并场景预测应命中');
  });
});

test('executeDrop：投放异常时记错误且不抛', () => {
  withGame(fakeGame({ dropCurrentFruitAt: function () { throw new Error('boom'); } }), function (api) {
    const ok = api.executeDrop(api.state.game, { x: 10, merges: [] }, api.state);
    assert.equal(ok, false);
    assert.ok(/boom/.test(api.state.lastErr), api.state.lastErr);
  });
});

test('面板可挂载且相位文本进入面板（不阻塞主循环）', () => {
  withGame(fakeGame(), function (api, box) {
    api.mountPanelNow();
    assert.ok(api.state.shadowRoot, 'Shadow DOM 已建立');
    assert.equal(api.state.refs.mergeSlide.max, '800');
    assert.equal(api.state.refs.mergeSlide.value, '200');
    assert.equal(api.state.refs.mergeVal.textContent, '+200px');
    api.state.cfg.auto = true;
    api.tick();
    assert.equal(api.state.refs.phase.textContent, '挂机中');
    assert.equal(api.state.refs.run.textContent, '停止');
    // 队列点位已渲染（当前 + 后 4 手）
    assert.equal(api.state.refs.queueDots.children.length, 5);
    // 配置写入 localStorage
    api.saveCfg();
    assert.ok(JSON.parse(box.localStorage.store['dyplus.big-watermelon.v1']));
  });
});

test('配置持久化：saveCfg 写入 sanitize 后的结果', () => {
  withGame(fakeGame(), function (api, box) {
    api.state.cfg.auto = true;
    api.state.cfg.interval = 2.5;
    api.saveCfg();
    const saved = JSON.parse(box.localStorage.store['dyplus.big-watermelon.v1']);
    assert.equal(saved.auto, true);
    assert.equal(saved.interval, 2.5);
  });
});

/* =================== 跨 frame 消息总线 =================== */

test('workerHandle：ping 回 hello（900ms 内节流）', () => {
  withGame(fakeGame(), function (api, box) {
    api.tick();   // 先跑一拍让相位就绪（tick 自身会发一条 status）
    const hellos = () => box.__posted.filter(function (m) { return m.type === 'hello'; });
    api.workerHandle({ ns: 'dyplus.big-watermelon', type: 'ping' });
    assert.equal(hellos().length, 1);
    assert.ok(['挂机中', '手动建议'].includes(hellos()[0].payload.phase), hellos()[0].payload.phase);
    // 节流：紧跟着的第二次 ping 不再回
    api.workerHandle({ ns: 'dyplus.big-watermelon', type: 'ping' });
    assert.equal(hellos().length, 1);
  });
});

test('workerHandle：set-cfg 合并、钳位并持久化', () => {
  withGame(fakeGame(), function (api, box) {
    api.workerHandle({ ns: 'dyplus.big-watermelon', type: 'set-cfg', cfg: { auto: true, interval: 99, hint: false } });
    assert.equal(api.state.cfg.auto, true);
    assert.equal(api.state.cfg.interval, 3.0);
    assert.equal(api.state.cfg.hint, false);
    const saved = JSON.parse(box.localStorage.store['dyplus.big-watermelon.v1']);
    assert.equal(saved.interval, 3.0);
  });
});

test('snapshot：包含面板渲染所需的全部字段', () => {
  withGame(fakeGame(), function (api) {
    api.state.cfg.auto = true;
    api.tick();
    const snap = api.snapshot();
    assert.equal(snap.hasGame, true);
    assert.equal(snap.auto, true);
    assert.deepEqual(JSON.parse(JSON.stringify(snap.queue)), [2, 3, 2, 4, 2]);
    assert.equal(snap.stats.coins, 3);
    assert.equal(snap.stats.hammer, 0);
    assert.ok(snap.stats.score === 0);
    assert.ok(typeof snap.advice === 'string');
    assert.ok(snap.cfg && typeof s0(snap.cfg.interval) === 'number');
    function s0(v) { return v; }
  });
});

test('toggleAuto：翻转后经 panelSend 本地生效（独立打开游戏页路径）', () => {
  withGame(fakeGame(), function (api) {
    api.mountPanelNow();
    assert.equal(api.state.cfg.auto, false);
    api.toggleAuto();
    assert.equal(api.state.cfg.auto, true);          // workerHandle 本地直达
    assert.equal(api.state.refs.run.textContent, '停止');
    api.toggleAuto();
    assert.equal(api.state.cfg.auto, false);
    assert.equal(api.state.refs.run.textContent, '挂机');
  });
});

test('pushStatus：状态变化时向上发送且本地面板同步', () => {
  withGame(fakeGame(), function (api, box) {
    api.mountPanelNow();
    api.pushStatus();
    const n0 = box.__posted.length;
    assert.ok(n0 >= 1, '初始状态至少发一次');
    assert.equal(api.state.refs.phase.textContent, api.state.phase);
    // 无变化不重发
    api.pushStatus();
    assert.equal(box.__posted.length, n0);
    // 状态变化（开自动）后再发
    api.state.cfg.auto = true;
    api.tick();
    assert.ok(box.__posted.length > n0);
  });
});

/* 从发现引擎到首页/对局，再到嵌套 iframe 的完整握手。 */
test('首页已连接时显示等待开局，场景切换后自动发现游戏并投放', async () => {
  const box = makeSandbox();
  const game = fakeGame();
  let scene = { name: 'home', components: [], children: [] };
  box.window.System.import = async () => ({ cclegacy: { director: { getScene: () => scene } } });
  box.api.mountPanelNow();
  box.api.state.cfg.auto = true;
  box.api.tick();
  await box.api.state.ccPromise;
  box.api.tick();
  assert.equal(box.api.state.phase, '等待开局按钮');
  assert.equal(game.dropCount_, 0);
  scene = { name: 'game', components: [], children: [{ components: [game], children: [] }] };
  box.api.tick();
  assert.equal(box.api.state.game, game);
  assert.equal(box.api.state.phase, '挂机中');
  assert.equal(game.dropCount_, 1);
});

test('嵌套 iframe：ping/hello、配置和后续状态可穿过中间页', () => {
  const room = makeSandbox();
  const middle = makeSandbox();
  const worker = makeSandbox();
  const ns = 'dyplus.big-watermelon';
  room.location.pathname = '/12345';
  room.location.hostname = 'www.douyu.com';
  middle.location.pathname = '/wrapper';
  room.window.top = room.window;
  room.window.parent = room.window;
  middle.window.top = room.window;
  worker.window.top = room.window;
  const toRoom = { postMessage: data => room.api.onBus({ data, source: toMiddle }) };
  const toMiddle = { postMessage: data => middle.api.onBus({ data, source: toRoom }) };
  const toWorker = { postMessage: data => worker.api.onBus({ data, source: fromWorker }) };
  const fromWorker = { postMessage: data => middle.api.onBus({ data, source: toWorker }) };
  middle.window.parent = toRoom;
  worker.window.parent = fromWorker;
  room.document.querySelectorAll = () => [{ contentWindow: toMiddle }];
  middle.document.querySelectorAll = () => [{ contentWindow: toWorker }];
  worker.api.state.cc = { director: {} };
  worker.api.state.game = fakeGame();
  worker.api.tick();
  room.api.state.lastSnap = null;
  toMiddle.postMessage({ ns, type: 'ping', hops: 0 });
  assert.equal(room.api.state.lastSnap.hasGame, true);
  assert.equal(room.api.state.lastSnap.phase, '手动建议');
  room.api.toggleAuto();
  assert.equal(worker.api.state.cfg.auto, true);
  worker.api.tick();
  assert.equal(worker.api.state.game.dropCount_, 1);
  assert.equal(room.api.state.lastSnap.phase, '挂机中');
  assert.equal(room.api.state.refs.phase.textContent, '挂机中');
});

test('消息转发限制跳数，忽略非法跳数和其他命名空间，不反射给来源', () => {
  const box = makeSandbox();
  box.location.pathname = '/wrapper';
  const sent = [];
  const child = { postMessage: msg => sent.push(msg) };
  box.document.querySelectorAll = () => [{ contentWindow: child }];
  const ns = 'dyplus.big-watermelon';
  for (const hops of [5, -1, '0', Infinity]) {
    box.api.onBus({ data: { ns, type: 'ping', hops } });
  }
  box.api.onBus({ data: { ns: 'other', type: 'ping' } });
  box.api.onBus({ source: child, data: { ns, type: 'ping' } });
  assert.equal(sent.length, 0);
  box.api.onBus({ data: { ns, type: 'ping', hops: 4 } });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].hops, 5);
  box.api.onBus({ source: box.window.parent, data: { ns, type: 'status' } });
  assert.equal(box.__posted.length, 0);
});


test('tick：落稳标记卡住时最多等待六秒，再通过游戏自身方法投放', () => {
  withGame(fakeGame({ droppingFruitId: 9 }), function (api, box) {
    let now = Date.now();
    box.Date = { now: () => now };
    api.state.cfg.auto = true;
    api.tick();
    assert.equal(api.state.phase, '等待落稳');
    now += 5999;
    api.tick();
    assert.equal(api.state.game.dropCount_, 0);
    now += 1;
    api.tick();
    assert.equal(api.state.game.dropCount_, 1);
    assert.equal(api.state.game.droppingFruitId, 9, '不修改游戏的落稳标记');
  });
});

test('tick：危险区边缘兜底及落稳超时仍遵守冷却、间隔、道具和结束门控', () => {
  for (const patch of [
    { nextDropAllowedAt: Date.now() / 1000 + 60 },
    { lastDropAt: Date.now() / 1000 + 60 },
    { toolMode: 'bomb' },
    { toolUseInProgress: true },
    { gameOver: true },
    { isLotteryMode: () => true }
  ]) {
    withGame(fakeGame({ droppingFruitId: 9, hasDroppedFruitInDangerZone: () => true }), function (api, box) {
      let now = Date.now();
      box.Date = { now: () => now };
      api.state.cfg.auto = true;
      api.tick();
      now += 7000;
      Object.assign(api.state.game, patch);
      api.tick();
      assert.equal(api.state.game.dropCount_, 0);
    });
  }
});

test('tick：新待投果必须重新等待，停挂机也会清除旧等待', () => {
  withGame(fakeGame({ droppingFruitId: 9 }), function (api, box) {
    let now = Date.now();
    box.Date = { now: () => now };
    api.state.cfg.auto = true;
    api.tick();
    now += 7000;
    api.state.game.currentFruit = mkCurrent(2, 3);
    api.tick();
    assert.equal(api.state.phase, '等待落稳');
    assert.equal(api.state.game.dropCount_, 0);
    api.state.cfg.auto = false;
    api.tick();
    assert.equal(api.state.settle, null);
    api.state.cfg.auto = true;
    now += 7000;
    api.tick();
    assert.equal(api.state.phase, '等待落稳');
    assert.equal(api.state.game.dropCount_, 0);
  });
});

test('tick：同颗水果、相同水果数，下沉后立即解除旧危险预测', () => {
  const game = fakeGame({ playWidth: 100, dangerY: 200 });
  const support = mkCurrent(9, 1);
  support.dropped = true;
  support.node.position.y = 170;
  game.fruits.set(support.node, support);
  withGame(game, function (api) {
    api.state.cfg.auto = false;
    api.tick();
    assert.equal(api.state.phase, '边缘建议');
    assert.equal(game.dropCount_, 0);
    support.node.position.y = 26;
    api.state.cfg.auto = true;
    api.tick();
    assert.equal(api.state.decision.danger, false);
    assert.equal(game.dropCount_, 1, '无需等缓存过期或下一颗出现');
  });
});

test('tick：游戏静默拒绝投放时不记成功，下次可重试', () => {
  withGame(fakeGame(), function (api, box) {
    let now = Date.now();
    box.Date = { now: () => now };
    const game = api.state.game;
    const accept = game.dropCurrentFruitAt;
    game.dropCurrentFruitAt = function () {};
    api.state.cfg.auto = true;
    api.tick();
    assert.equal(api.state.drops, 0);
    assert.equal(api.state.plan, null);
    assert.equal(api.state.phase, '投放未完成');
    assert.match(api.state.lastErr, /未接受/);
    game.dropCurrentFruitAt = accept;
    now += 1000;
    api.tick();
    assert.equal(api.state.drops, 1);
    assert.equal(api.state.lastErr, '');
  });
});


function mergeGame() {
  const game = fakeGame();
  const core = {
    isWithinMergeDistance(dx, dy, r1, r2, gap) {
      return dx * dx + dy * dy <= (r1 + r2 + gap) ** 2;
    }
  };
  game.getCore = () => core;
  game.isWithinMergeProximity = function (a, b) {
    return this.getCore().isWithinMergeDistance(
      a.node.position.x - b.node.position.x, a.node.position.y - b.node.position.y,
      a.colliderRadius, b.colliderRadius, 8);
  };
  return game;
}

function mergePair(distance) {
  const a = mkCurrent(10, 2);
  const b = mkCurrent(11, 2);
  for (const f of [a, b]) { f.dropped = true; f.colliderRadius = 41; }
  b.node.position.x = distance;
  return [a, b];
}

test('扩大距离：真实判定入口放宽到 r1+r2+8+额外距离，关闭恢复原函数', () => {
  withGame(mergeGame(), function (api) {
    const game = api.state.game;
    const original = game.isWithinMergeProximity;
    const pair = mergePair(114);
    assert.equal(original.apply(game, pair), false);
    api.state.cfg.mergeExtra = 24;
    api.tick();
    assert.equal(game.isWithinMergeProximity(...pair), true);
    assert.equal(game.isWithinMergeProximity(...mergePair(115)), false);
    assert.equal(api.state.cfg.auto, false, '合并实验独立于挂机开关');
    api.state.cfg.mergeExtra = 0;
    api.tick();
    assert.equal(game.isWithinMergeProximity, original);
    assert.equal(game.isWithinMergeProximity(...pair), false);
  });
});

test('扩大距离：不拓宽异级、封顶、未投放、合并中和失效水果的判定', () => {
  withGame(mergeGame(), function (api) {
    api.state.cfg.mergeExtra = 24;
    api.tick();
    for (const alter of [
      (a, b) => { b.level = 3; },
      (a, b) => { a.level = b.level = 11; },
      (a) => { a.dropped = false; },
      (a) => { a.merging = true; },
      (a) => { a.node.isValid = false; }
    ]) {
      const pair = mergePair(110);
      alter(...pair);
      assert.equal(api.state.game.isWithinMergeProximity(...pair), false);
    }
  });
});

test('扩大距离：模式变化立即回退，下一拍卸载，正常对局可重新启用', () => {
  for (const patch of [
    { isLotteryMode: () => true }, { gameOver: true }, { isPlaying: false },
    { toolMode: 'bomb' }, { toolUseInProgress: true }
  ]) {
    withGame(mergeGame(), function (api) {
      const game = api.state.game;
      const original = game.isWithinMergeProximity;
      api.state.cfg.mergeExtra = 24;
      api.tick();
      const previous = {};
      for (const k of Object.keys(patch)) previous[k] = game[k];
      Object.assign(game, patch);
      assert.equal(game.isWithinMergeProximity(...mergePair(110)), false);
      api.tick();
      assert.equal(game.isWithinMergeProximity, original);
      Object.assign(game, previous);
      api.tick();
      assert.equal(game.isWithinMergeProximity(...mergePair(110)), true);
    });
  }
});

test('扩大距离：场景切换还原旧实例，继承方法还原后不留自有属性', () => {
  withGame(mergeGame(), function (api) {
    const old = api.state.game;
    const original = old.isWithinMergeProximity;
    delete old.isWithinMergeProximity;
    Object.setPrototypeOf(old, { isWithinMergeProximity: original });
    api.state.cfg.mergeExtra = 24;
    api.tick();
    assert.equal(Object.hasOwn(old, 'isWithinMergeProximity'), true);
    api.state.game = mergeGame();
    api.tick();
    assert.equal(Object.hasOwn(old, 'isWithinMergeProximity'), false);
    assert.equal(old.isWithinMergeProximity, original);
    assert.equal(api.state.game.isWithinMergeProximity(...mergePair(110)), true);
  });
});

test('扩大距离：配置经消息立即生效、持久化并上报；不重复包装', () => {
  withGame(mergeGame(), function (api, box) {
    api.workerHandle({ type: 'set-cfg', cfg: { mergeExtra: 24 } });
    const wrapped = api.state.game.isWithinMergeProximity;
    api.tick();
    assert.equal(api.state.game.isWithinMergeProximity, wrapped);
    assert.equal(api.state.game.isWithinMergeProximity(...mergePair(110)), true);
    assert.equal(JSON.parse(box.localStorage.store['dyplus.big-watermelon.v1']).mergeExtra, 24);
    assert.match(api.snapshot().mergeStatus, /已启用/);
    api.workerHandle({ type: 'set-cfg', cfg: { mergeExtra: 40 } });
    assert.equal(api.state.game.isWithinMergeProximity(...mergePair(130)), true);
    api.workerHandle({ type: 'set-cfg', cfg: { mergeExtra: 800 } });
    assert.equal(api.state.game.isWithinMergeProximity(...mergePair(890)), true);
    assert.equal(api.state.game.isWithinMergeProximity(...mergePair(891)), false);
    assert.equal(JSON.parse(box.localStorage.store['dyplus.big-watermelon.v1']).mergeExtra, 800);
    api.workerHandle({ type: 'set-cfg', cfg: { mergeExtra: 0 } });
    assert.equal(api.state.game.isWithinMergeProximity(...mergePair(110)), false);
  });
});

test('扩大距离：不兼容的游戏给出提示，自动投放仍可用', () => {
  withGame(fakeGame(), function (api) {
    api.state.cfg.auto = true;
    api.state.cfg.mergeExtra = 24;
    api.tick();
    assert.match(api.snapshot().mergeStatus, /不可用/);
    assert.equal(api.state.game.dropCount_, 1);
  });
});


function sceneNode(name, children = [], components = []) {
  return { name, children, components, isValid: true, active: true, activeInHierarchy: true };
}

function homeScene(price = '免费', onStart = () => {}) {
  const start = sceneNode('HomeGameButton', [sceneNode('HomeGameButtonSubtitle', [], [{ string: price }])]);
  let calls = 0;
  start.emit = (type, event) => {
    assert.equal(type, 'touch-end');
    event.propagationStopped = true;
    calls++;
    onStart();
  };
  return { scene: sceneNode('home', [start]), start, calls: () => calls };
}

test('自动开局：挂机从免费首页进入对局，随后自动投放', () => {
  const box = makeSandbox();
  const game = fakeGame();
  let scene;
  const home = homeScene('免费', () => {
    scene = sceneNode('game', [], [game]);
  });
  scene = home.scene;
  box.api.state.cc = { director: { getScene: () => scene } };
  box.api.state.cfg.auto = true;
  box.api.tick();
  assert.equal(home.calls(), 1);
  assert.equal(box.api.state.phase, '正在开局');
  box.api.tick();
  assert.equal(game.dropCount_, 1);
});

test('自动开局：付费默认不点，允许后开局；空白和未知价格不点', () => {
  for (const price of ['10', '', '加载中', '-1']) {
    const box = makeSandbox();
    const home = homeScene(price);
    box.api.state.cc = { director: { getScene: () => home.scene } };
    box.api.state.cfg.auto = true;
    box.api.tick();
    assert.equal(home.calls(), 0);
    if (price === '10') {
      assert.equal(box.api.state.phase, '等待免费次数');
      box.api.workerHandle({ type: 'set-cfg', cfg: { auto: true, paidRounds: true } });
      box.api.tick();
      assert.equal(home.calls(), 1);
    } else {
      box.api.state.cfg.paidRounds = true;
      box.api.tick();
      assert.equal(home.calls(), 0);
    }
  }
});

test('自动开局：请求未完成不重复点击，超时提示，重新开挂机才重试', () => {
  const box = makeSandbox();
  let now = Date.now();
  box.Date = { now: () => now };
  const home = homeScene();
  box.api.state.cc = { director: { getScene: () => home.scene } };
  box.api.state.cfg.auto = true;
  box.api.tick();
  now += 20000;
  box.api.tick();
  assert.equal(home.calls(), 1);
  assert.equal(box.api.state.phase, '等待手动处理');
  box.api.workerHandle({ type: 'set-cfg', cfg: { auto: false } });
  box.api.workerHandle({ type: 'set-cfg', cfg: { auto: true } });
  box.api.tick();
  assert.equal(home.calls(), 2);
});

test('自动续局：只在复活弹窗出现后放弃，等待结算奖励，返回首页再开局', () => {
  const box = makeSandbox();
  const game = fakeGame({ gameOver: true, isPlaying: false });
  const abandon = sceneNode('ReviveAbandonButton');
  const reviveLayer = sceneNode('ReviveDialogLayer', [abandon]);
  const accept = sceneNode('ResultDialogAcceptButton');
  const resultLayer = sceneNode('ResultDialogLayer', [accept]);
  reviveLayer.active = false;
  resultLayer.active = false;
  let abandoned = 0, accepted = 0;
  abandon.emit = () => { abandoned++; reviveLayer.active = false; };
  const home = homeScene();
  let scene = sceneNode('game', [reviveLayer, resultLayer], [game]);
  accept.emit = () => { accepted++; game.node.isValid = false; scene = home.scene; };
  box.api.state.cc = { director: { getScene: () => scene } };
  box.api.state.cfg.auto = true;
  box.api.tick();
  assert.equal(box.api.state.phase, '等待结算');
  assert.equal(abandoned, 0);
  reviveLayer.active = true;
  box.api.tick();
  assert.equal(abandoned, 1);
  box.api.tick();
  assert.equal(accepted, 0, '服务端结算尚未完成，不提前返回首页');
  resultLayer.active = true;
  box.api.tick();
  assert.equal(accepted, 1);
  box.api.tick();
  assert.equal(home.calls(), 1);
});

test('自动开局：停挂机、禁用续局、隐藏按钮、错误弹窗、抽奖均不操作', () => {
  for (const mode of ['off', 'rounds-off', 'hidden', 'error', 'lottery']) {
    const box = makeSandbox();
    const home = homeScene();
    box.api.state.cc = { director: { getScene: () => home.scene } };
    box.api.state.cfg.auto = mode !== 'off';
    box.api.state.cfg.autoRounds = mode !== 'rounds-off';
    if (mode === 'hidden') home.start.active = false;
    if (mode === 'error') home.scene.children.push(sceneNode('GameErrorDialogLayer'));
    if (mode === 'lottery') home.scene.name = 'lottery';
    box.api.tick();
    assert.equal(home.calls(), 0, mode);
  }
});

test('自动续局：不主动结束进行中的游戏，不在道具期间处理弹窗', () => {
  for (const patch of [{}, { gameOver: true, toolUseInProgress: true }, { gameOver: true, toolMode: 'bomb' }]) {
    const box = makeSandbox();
    const game = fakeGame(patch);
    const abandon = sceneNode('ReviveAbandonButton');
    let calls = 0;
    abandon.emit = () => calls++;
    const scene = sceneNode('game', [abandon], [game]);
    box.api.state.cc = { director: { getScene: () => scene } };
    box.api.state.cfg.auto = true;
    box.api.tick();
    assert.equal(calls, 0);
  }
});

test('自动开局：按钮异常只记一次，错误不会阻断后续状态上报', () => {
  const box = makeSandbox();
  const home = homeScene('免费', () => { throw new Error('start failed'); });
  box.api.state.cc = { director: { getScene: () => home.scene } };
  box.api.state.cfg.auto = true;
  box.api.tick();
  box.api.tick();
  assert.equal(home.calls(), 1);
  assert.equal(box.api.state.phase, '自动操作失败');
  assert.match(box.api.snapshot().err, /start failed/);
});


/* 镜像已抓取游戏的选果/生成顺序，记录原队列消费、阶段更新与补队列调用。 */
function spawningGame() {
  const game = fakeGame({ currentFruit: null, normalGameGeneration: 1 });
  game.fruits.clear();
  game.stageUpdates = [];
  game.refills = 0;
  game.requestMoreStageFruitsIfNeeded = () => game.refills++;
  game.randomStartLevel = function () {
    const next = this.serverDropFruits.shift();
    if (next && Number.isFinite(next.level)) {
      this.battleStage = next.stage;
      this.stageUpdates.push(next.stage);
      this.requestMoreStageFruitsIfNeeded();
      return Math.max(1, Math.min(11, next.level));
    }
    return 1;
  };
  game.spawnNextFruit = function () {
    if (!this.isPlaying || this.gameOver || this.isLotteryMode() || this.currentFruit || this.pendingDrop) return;
    if (!this.serverDropFruits.length) return this.requestMoreStageFruitsIfNeeded();
    const level = this.randomStartLevel();
    this.dropY = this.playTop + this.getFruitRadius(level);
    this.currentFruit = mkCurrent(100, level);
    this.currentFruit.node.position.y = this.dropY;
    this.fruits.set(this.currentFruit.node, this.currentFruit);
  };
  return game;
}

function addDropped(game, level) {
  const f = mkCurrent(40 + game.fruits.size, level);
  f.dropped = true;
  f.node.position.y = f.radius;
  game.fruits.set(f.node, f);
  return f;
}

test('流氓模式：生成真实所需等级、半径和高度，原队列只消费一次，保留阶段和补队列', () => {
  withGame(spawningGame(), function (api) {
    const game = api.state.game;
    addDropped(game, 10);
    api.state.cfg.rogueMode = true;
    api.state.cfg.rogueNoise = 0;
    api.tick();
    const originalNext = game.serverDropFruits[0];
    const remaining = JSON.stringify(game.serverDropFruits.slice(1));
    game.spawnNextFruit();
    assert.equal(game.currentFruit.level, 10);
    assert.equal(game.currentFruit.radius, RADII[10]);
    assert.equal(game.currentFruit.node.position.y, game.playTop + RADII[10]);
    assert.equal(game.refills, 1);
    assert.deepEqual(game.stageUpdates, [originalNext.stage]);
    assert.equal(JSON.stringify(game.serverDropFruits), remaining);
    assert.equal(originalNext.level, 3, '不改写服务器队列内容');
    assert.equal(api.state.rogueChoice.originalLevel, 3);
    assert.match(api.snapshot().rogueStatus, /半个西瓜/);
    assert.equal(api.readSnapshot(game).queue.length, 0, '不把未来原果当作确定的下一手');
    api.tick();
    assert.equal(api.state.decision.watermelon, true);
  });
});

test('流氓模式：生成前重读盘面，不沿用开启时的选择；没有安全候选则回退', () => {
  withGame(spawningGame(), function (api) {
    const game = api.state.game;
    api.state.cfg.rogueMode = true;
    api.state.cfg.rogueNoise = 0;
    api.tick();
    addDropped(game, 3);
    game.spawnNextFruit();
    assert.equal(game.currentFruit.level, 3);
    game.currentFruit = null;
    game.fruits.clear();
    addDropped(game, 10);
    game.spawnNextFruit();
    assert.equal(game.currentFruit.level, 10);
    game.currentFruit = null;
    game.fruits.clear();
    game.dangerY = 45;
    const next = game.serverDropFruits[0].level;
    game.spawnNextFruit();
    assert.equal(game.currentFruit.level, next);
    assert.match(api.state.rogueChoice.reason, /无安全候选/);
  });
});

test('流氓模式：选果异常仍生成原果，不再次消费队列', () => {
  withGame(spawningGame(), function (api) {
    const game = api.state.game;
    api.state.cfg.rogueMode = true;
    api.tick();
    const getFloor = game.getFruitFloorY;
    game.getFruitFloorY = () => { throw new Error('snapshot failed'); };
    game.spawnNextFruit();
    game.getFruitFloorY = getFloor;
    assert.equal(game.currentFruit.level, 3);
    assert.equal(game.refills, 1);
    assert.match(api.snapshot().rogueStatus, /失败，沿用原果/);
  });
});

test('流氓模式：配置立即生效、停用还原方法，不改变已经生成的水果', () => {
  withGame(spawningGame(), function (api, box) {
    const game = api.state.game;
    game.spawnNextFruit();
    const cur = game.currentFruit;
    const original = game.randomStartLevel;
    api.workerHandle({ type: 'set-cfg', cfg: { rogueMode: true, rogueNoise: 0 } });
    const wrapped = game.randomStartLevel;
    api.tick();
    assert.equal(game.randomStartLevel, wrapped, '不重复包装');
    assert.equal(game.currentFruit, cur);
    assert.equal(cur.level, 3);
    assert.equal(JSON.parse(box.localStorage.store['dyplus.big-watermelon.v1']).rogueMode, true);
    api.mountPanelNow();
    api.pushStatus();
    assert.equal(api.state.refs.chkRogue.checked, true);
    assert.equal(api.state.refs.noiseVal.textContent, '0%');
    assert.equal(api.state.refs.queueLabel.textContent, '当前 / 原队列');
    api.workerHandle({ type: 'set-cfg', cfg: { rogueMode: false } });
    assert.equal(game.randomStartLevel, original);
    assert.ok(api.readSnapshot(game).queue.length > 0);
  });
});

test('流氓模式：抽奖、道具、未开始、结束时实时回退原选果', () => {
  for (const patch of [
    { isLotteryMode: () => true }, { toolMode: 'bomb' }, { toolUseInProgress: true },
    { isPlaying: false }, { gameOver: true }
  ]) {
    withGame(spawningGame(), function (api) {
      const game = api.state.game;
      addDropped(game, 10);
      const original = game.randomStartLevel;
      api.state.cfg.rogueMode = true;
      api.tick();
      Object.assign(game, patch);
      assert.equal(game.randomStartLevel(), 3);
      api.tick();
      if (patch.isPlaying !== false) assert.equal(game.randomStartLevel, original);
    });
  }
});

test('流氓模式：换局卸载旧实例，支持继承方法还原；不兼容时提示', () => {
  withGame(spawningGame(), function (api) {
    const old = api.state.game;
    const original = old.randomStartLevel;
    delete old.randomStartLevel;
    Object.setPrototypeOf(old, { randomStartLevel: original });
    api.state.cfg.rogueMode = true;
    api.tick();
    assert.equal(Object.hasOwn(old, 'randomStartLevel'), true);
    api.state.game = spawningGame();
    api.tick();
    assert.equal(Object.hasOwn(old, 'randomStartLevel'), false);
    assert.equal(old.randomStartLevel, original);
    assert.equal(api.snapshot().rogueActive, true);
    api.state.game = fakeGame();
    api.tick();
    assert.equal(api.snapshot().rogueActive, false);
    assert.match(api.snapshot().rogueStatus, /不可用/);
  });
});


test('流氓模式：生成路径按噪声设置选次优，停用后下一颗恢复原队列', () => {
  withGame(spawningGame(), function (api, box) {
    const game = api.state.game;
    addDropped(game, 10);
    box.Math = Object.create(Math);
    const randomValues = [0.1, 0];
    box.Math.random = () => randomValues.shift();
    api.state.cfg.rogueMode = true;
    api.state.cfg.rogueNoise = 15;
    api.tick();
    game.spawnNextFruit();
    assert.equal(api.state.rogueChoice.noise, true);
    assert.notEqual(game.currentFruit.level, 10);
    assert.equal(game.currentFruit.level, api.state.rogueChoice.level);
    assert.equal(randomValues.length, 0);
    const next = game.serverDropFruits[0].level;
    api.workerHandle({ type: 'set-cfg', cfg: { rogueMode: false } });
    game.currentFruit = null;
    game.spawnNextFruit();
    assert.equal(game.currentFruit.level, next);
  });
});


/* 死亡线检查保持游戏的两条入口，包含补间完成后的再次拦投。 */
function dangerGame(top = 980) {
  const line = { isValid: true, active: true, position: { x: 0, y: 900, z: 0 },
    setPosition: function (x, y, z) { this.position = { x, y, z }; } };
  const flash = { ...line, active: false, position: { x: 0, y: 900, z: 0 } };
  return fakeGame({
    dangerTop: top, failingTime: 0.7,
    playArea: { getChildByName: name => name === 'DangerLine' ? line : null },
    dangerLineDeathFlashNode: flash,
    hasStableFruitAboveLine: function (y, suppression, strict) {
      assert.equal(suppression, true);
      assert.equal(strict, true);
      return this.dangerTop > y;
    },
    hasFruitAboveDangerLine: function () { return this.hasStableFruitAboveLine(this.dangerY, true, true); },
    hasDroppedFruitInDangerZone: function () { return this.dangerTop > this.dangerY; }
  });
}

test('死亡线：默认保留原判定，开启只隐藏判定线，关闭完整还原且布局不变', () => {
  withGame(dangerGame(), function (api) {
    const game = api.state.game;
    const deathDescriptor = Object.getOwnPropertyDescriptor(game, 'hasFruitAboveDangerLine');
    const dropDescriptor = Object.getOwnPropertyDescriptor(game, 'hasDroppedFruitInDangerZone');
    const line = game.playArea.getChildByName('DangerLine');
    api.tick();
    assert.equal(game.hasFruitAboveDangerLine(), true);
    assert.equal(api.state.dangerHook, null);
    api.workerHandle({ type: 'set-cfg', cfg: { melonGoalMode: true } });
    const wrapper = game.hasFruitAboveDangerLine;
    api.tick();
    assert.equal(game.hasFruitAboveDangerLine, wrapper, '不重复包装');
    assert.equal(game.hasFruitAboveDangerLine(), false);
    assert.equal(game.hasDroppedFruitInDangerZone(), false);
    assert.equal(game.dangerY, 900, '原布局阈值保持不变');
    assert.equal(api.state.snap.layout.dangerY, 900);
    assert.equal(line.position.y, 900);
    assert.equal(line.active, false);
    assert.equal(game.dangerLineDeathFlashNode.position.y, 900);
    assert.equal(game.failingTime, 0, '新判定不继承旧倒计时');
    // resize 活读新基准，模式不改变游戏布局。
    game.dangerY = 800;
    line.position.y = 800;
    api.tick();
    assert.equal(api.state.snap.layout.dangerY, 800);
    assert.equal(line.position.y, 800);
    api.workerHandle({ type: 'set-cfg', cfg: { melonGoalMode: false } });
    assert.deepEqual(Object.getOwnPropertyDescriptor(game, 'hasFruitAboveDangerLine'), deathDescriptor);
    assert.deepEqual(Object.getOwnPropertyDescriptor(game, 'hasDroppedFruitInDangerZone'), dropDescriptor);
    assert.equal(line.position.y, 800);
    assert.equal(line.active, true);
  });
});

test('禁用死亡线：手动与动画结束后的拦投都放行，游戏仍可正常结束', async () => {
  const game = dangerGame(2000);
  const box = makeSandbox();
  box.api.state.cc = { director: {} };
  box.api.state.game = game;
  const api = box.api;
  api.workerHandle({ type: 'set-cfg', cfg: { melonGoalMode: true } });
  assert.equal(api.state.cfg.auto, false, '手动模式也生效');
  assert.equal(game.hasFruitAboveDangerLine(), false);
  assert.equal(game.hasDroppedFruitInDangerZone(), false);
  assert.equal(game.playArea.getChildByName('DangerLine').active, false);
  let finished = false;
  game.dropCurrentFruitAt = function () {
    if (this.gameOver || !this.isPlaying || this.hasDroppedFruitInDangerZone()) return;
    this.pendingDrop = true;
    // 模拟游戏补间结束后再次调用危险区检查。
    Promise.resolve().then(() => {
      this.pendingDrop = false;
      if (this.gameOver || this.hasDroppedFruitInDangerZone()) return;
      this.currentFruit.dropped = true;
      finished = true;
    });
  };
  game.dropCurrentFruitAt(0);
  assert.equal(game.pendingDrop, true);
  await Promise.resolve();
  assert.equal(finished, true);
  assert.equal(game.hasDroppedFruitInDangerZone(), false, '同步调用结束后仍保持禁用');
  game.gameOver = true;
  game.isPlaying = false;
  assert.equal(game.hasFruitAboveDangerLine(), true, '其他结束路径仍能改变游戏状态');
  api.tick();
  assert.equal(game.gameOver, true, '不复活已结束的对局');
  assert.equal(api.state.dangerHook, null);
  assert.equal(game.playArea.getChildByName('DangerLine').active, true);
});

test('禁用死亡线：预测和智能选果忽略旧线，保留有限数堆高评分', () => {
  withGame(dangerGame(), function (api) {
    const game = api.state.game;
    game.dangerY = 60;
    const node = { isValid: true, position: { x: 0, y: 170 } };
    game.fruits.set(node, { id: 3, level: 11, radius: 170, dropped: true, node });
    api.workerHandle({ type: 'set-cfg', cfg: { melonGoalMode: true } });
    api.tick();
    assert.equal(api.state.snap.layout.dangerDisabled, true);
    assert.equal(api.state.decision.danger, false);
    assert.equal(api.state.decision.edgeFallback, undefined, '不会被旧线赶到边缘兜底');
    assert.ok(Number.isFinite(api.state.decision.score));
    const key = api.state.solveKey;
    api.workerHandle({ type: 'set-cfg', cfg: { melonGoalMode: false } });
    api.tick();
    assert.notEqual(api.state.solveKey, key);
    assert.equal(api.state.snap.layout.dangerDisabled, false);
    assert.equal(api.state.decision.edgeFallback, true);
  });
});

test('冲瓜面板：先开启开关再显示数量输入，关闭后隐藏且配置立即同步', () => {
  withGame(dangerGame(), function (api, box) {
    api.mountPanelNow();
    const refs = api.state.refs;
    assert.equal(refs.dangerSlide.value, '0');
    assert.equal(refs.chkMelonGoal.checked, false);
    assert.equal(refs.targetRow.hidden, true);
    assert.equal(refs.targetInput.disabled, true);
    assert.equal(api.state.game.hasFruitAboveDangerLine(), true);
    refs.chkMelonGoal.checked = true;
    refs.chkMelonGoal.listeners.change();
    assert.equal(refs.targetRow.hidden, false);
    assert.equal(refs.targetInput.disabled, false);
    refs.targetInput.value = '8';
    refs.targetInput.listeners.change();
    assert.equal(api.state.game.hasFruitAboveDangerLine(), false);
    assert.match(refs.dangerStatus.textContent, /已禁用/);
    const cfg = JSON.parse(box.localStorage.store['dyplus.big-watermelon.v1']);
    assert.equal(cfg.melonTarget, 8);
    assert.equal(cfg.melonGoalMode, true);
    assert.match(api.snapshot().dangerStatus, /已禁用/);
    refs.chkMelonGoal.checked = false;
    refs.chkMelonGoal.listeners.change();
    assert.equal(refs.targetRow.hidden, true);
    assert.equal(refs.targetInput.disabled, true);
    assert.equal(refs.targetInput.value, '8', '保留已设置数量');
    assert.equal(api.state.game.hasFruitAboveDangerLine(), true);
    const line = api.state.game.playArea.getChildByName('DangerLine');
    assert.equal(line.active, true);
    assert.equal(line.position.y, 900);
  });
});

test('死亡线：退出普通对局实时回退并卸载，道具期间保持保护', () => {
  for (const patch of [{ isLotteryMode: () => true }, { isPlaying: false }, { gameOver: true }, { node: { isValid: false } }]) {
    withGame(dangerGame(), function (api) {
      const game = api.state.game;
      const original = game.hasFruitAboveDangerLine;
      api.workerHandle({ type: 'set-cfg', cfg: { melonGoalMode: true } });
      Object.assign(game, patch);
      assert.equal(game.hasFruitAboveDangerLine(), true, '下拍前也回退');
      api.syncDangerAssist(game);
      assert.equal(game.hasFruitAboveDangerLine, original);
      assert.equal(api.state.dangerHook, null);
    });
  }
  withGame(dangerGame(), function (api) {
    api.workerHandle({ type: 'set-cfg', cfg: { melonGoalMode: true } });
    api.state.game.toolMode = 'bomb';
    api.state.game.toolUseInProgress = true;
    api.tick();
    assert.equal(api.state.game.hasFruitAboveDangerLine(), false);
    assert.equal(api.state.phase, '道具使用中');
    assert.equal(api.state.game.dropCount_, 0);
  });
});

test('死亡线：换局、继承方法、第三方方法替换和不兼容时正确还原', () => {
  withGame(dangerGame(), function (api) {
    const old = api.state.game;
    const proto = { hasFruitAboveDangerLine: old.hasFruitAboveDangerLine };
    delete old.hasFruitAboveDangerLine;
    Object.setPrototypeOf(old, proto);
    api.workerHandle({ type: 'set-cfg', cfg: { melonGoalMode: true } });
    const next = dangerGame();
    api.state.game = next;
    api.tick();
    assert.equal(Object.hasOwn(old, 'hasFruitAboveDangerLine'), false);
    assert.equal(old.hasFruitAboveDangerLine(), true);
    assert.equal(old.playArea.getChildByName('DangerLine').active, true);
    assert.equal(next.hasFruitAboveDangerLine(), false);
    const other = () => 'third-party';
    next.hasFruitAboveDangerLine = other;
    api.workerHandle({ type: 'set-cfg', cfg: { melonGoalMode: false } });
    assert.equal(next.hasFruitAboveDangerLine, other, '不覆盖其他脚本后来装的方法');
    assert.equal(next.hasDroppedFruitInDangerZone(), true);
  });
  for (const patch of [{ hasFruitAboveDangerLine: null }, {}]) {
    withGame(dangerGame(), function (api) {
      const game = api.state.game;
      Object.assign(game, patch);
      if (!Object.keys(patch).length) {
        Object.defineProperty(game, 'hasDroppedFruitInDangerZone', { configurable: false });
      }
      const original = game.hasDroppedFruitInDangerZone;
      api.workerHandle({ type: 'set-cfg', cfg: { melonGoalMode: true } });
      assert.equal(api.state.dangerHook, null);
      assert.equal(game.hasDroppedFruitInDangerZone, original, '不留部分包装');
      assert.equal(api.readSnapshot(game).layout.dangerDisabled, false, '接入失败沿用真实规则');
      assert.match(api.snapshot().dangerStatus, /失败/);
    });
  }
});

test('冲瓜判定：达标后保留原检查的参数、调用者、返回值与异常', () => {
  withGame(dangerGame(), function (api) {
    const game = api.state.game;
    game.hasFruitAboveDangerLine = function (value) {
      if (value === 'fail') throw new Error('check failed');
      return this.dangerY;
    };
    api.workerHandle({ type: 'set-cfg', cfg: { melonGoalMode: true, melonTarget: 1 } });
    assert.equal(game.hasFruitAboveDangerLine('ok'), false);
    game.watermelonMergeTotal = 1;
    assert.equal(game.hasFruitAboveDangerLine('ok'), 900);
    assert.equal(game.dangerY, 900);
    assert.throws(() => game.hasFruitAboveDangerLine('fail'), /check failed/);
    assert.equal(game.dangerY, 900);
    const other = dangerGame();
    assert.equal(game.hasFruitAboveDangerLine.call(other, 'ok'), 900);
  });
});

test('冲瓜目标：达到本局累计数量立即恢复原检查，下拍还原画面与方法，下一局重新禁用', () => {
  withGame(dangerGame(), function (api, box) {
    const game = api.state.game;
    const original = game.hasFruitAboveDangerLine;
    game.watermelonMergeTotal = 2;
    api.workerHandle({ type: 'set-cfg', cfg: { melonGoalMode: true, melonTarget: 3 } });
    assert.equal(game.hasFruitAboveDangerLine(), false);
    assert.equal(game.hasDroppedFruitInDangerZone(), false);
    game.watermelonMergeTotal = 3;
    // 达标后无需等待下一拍即使用原始死亡线。
    assert.equal(game.hasFruitAboveDangerLine(), true);
    assert.equal(game.hasDroppedFruitInDangerZone(), true);
    assert.equal(api.readSnapshot(game).layout.dangerY, 900);
    assert.equal(api.readSnapshot(game).layout.dangerDisabled, false);
    api.tick();
    assert.equal(game.hasFruitAboveDangerLine, original);
    assert.equal(game.playArea.getChildByName('DangerLine').active, true);
    assert.equal(game.playArea.getChildByName('DangerLine').position.y, 900);
    assert.equal(api.state.cfg.melonGoalMode, true, '模式设置保留给下一局');
    assert.match(api.snapshot().dangerStatus, /目标已达成.*已恢复原始/);
    assert.equal(api.snapshot().melonGoalReached, true);
    assert.equal(api.state.game.gameOver, false, '恢复判定，等待游戏自身越线结算');
    game.watermelonMergeTotal = 2;
    api.tick();
    assert.equal(api.state.dangerHook, null, '计数回调短暂回落也不会重新禁用本局死亡线');
    const next = dangerGame();
    api.state.game = next;
    api.tick();
    assert.equal(next.hasFruitAboveDangerLine(), false);
    assert.equal(next.playArea.getChildByName('DangerLine').active, false);
    const saved = JSON.parse(box.localStorage.store['dyplus.big-watermelon.v1']);
    assert.equal(saved.melonTarget, 3);
    assert.equal(saved.melonGoalMode, true);
  });
});

test('冲瓜目标：面板调节立即生效，已达目标时开启不禁用，增加目标可继续尝试', () => {
  withGame(dangerGame(), function (api) {
    api.mountPanelNow();
    const game = api.state.game;
    const input = api.state.refs.targetInput;
    game.watermelonMergeTotal = 4;
    api.workerHandle({ type: 'set-cfg', cfg: { melonGoalMode: true, melonTarget: 3 } });
    assert.equal(game.hasFruitAboveDangerLine(), true);
    assert.equal(api.state.dangerHook, null);
    input.value = '6';
    input.listeners.change();
    assert.equal(api.state.cfg.melonTarget, 6);
    assert.equal(game.hasFruitAboveDangerLine(), false);
    input.value = '4';
    input.listeners.change();
    assert.equal(game.hasFruitAboveDangerLine(), true, '目标包含开启模式前本局已经合成的瓜');
    assert.equal(api.state.dangerHook, null);
    input.value = '0';
    input.listeners.change();
    assert.equal(input.value, '1');
    input.value = '';
    input.listeners.change();
    assert.equal(input.value, '5');
    assert.equal(game.hasFruitAboveDangerLine(), false);
  });
});

test('冲瓜目标：同一实例重新开局也重置达标锁定，停止挂机不影响模式', () => {
  withGame(dangerGame(), function (api) {
    const game = api.state.game;
    game.normalGameGeneration = 1;
    api.workerHandle({ type: 'set-cfg', cfg: { melonGoalMode: true, melonTarget: 1 } });
    game.watermelonMergeTotal = 1;
    api.tick();
    assert.equal(api.state.dangerHook, null);
    game.normalGameGeneration = 2;
    game.watermelonMergeTotal = 0;
    api.tick();
    assert.equal(game.hasFruitAboveDangerLine(), false);
    api.state.cfg.auto = false;
    api.tick();
    assert.equal(game.hasFruitAboveDangerLine(), false);
    api.workerHandle({ type: 'set-cfg', cfg: { melonGoalMode: false, melonTarget: 1 } });
    assert.equal(game.hasFruitAboveDangerLine(), true);
    assert.equal(api.state.melonGoal, null);
  });
});

test('冲瓜面板：输入目标时状态刷新保留编辑值，达标后收起设置也能看到恢复状态', () => {
  withGame(dangerGame(), function (api) {
    api.mountPanelNow();
    const game = api.state.game;
    const refs = api.state.refs;
    api.workerHandle({ type: 'set-cfg', cfg: { melonGoalMode: true, melonTarget: 5 } });
    refs.targetInput.value = '';
    api.state.shadowRoot.activeElement = refs.targetInput;
    game.watermelonMergeTotal = 1;
    api.tick();
    assert.equal(refs.targetInput.value, '', '状态更新不会填回已删除的目标数字');
    assert.match(refs.scoreVal.textContent, /瓜×1\/5/);
    refs.targetInput.value = '2';
    refs.targetInput.listeners.change();
    assert.equal(api.state.cfg.melonTarget, 2);
    api.state.shadowRoot.activeElement = null;
    game.watermelonMergeTotal = 2;
    api.tick();
    assert.equal(refs.targetInput.value, '2');
    assert.match(refs.scoreVal.textContent, /瓜×2\/2.*死亡线已恢复/);
    assert.equal(api.state.panelOpen, false);
  });
});

test('额外距离：只在游戏实际接入时用于预测；调节/关闭立即使缓存失效', () => {
  withGame(mergeGame(), function (api) {
    api.state.cfg.auto = false;
    api.state.cfg.mergeExtra = 24;
    api.tick();
    assert.equal(api.state.snap.mergeGap, 32);
    const key = api.state.solveKey;
    api.workerHandle({ type: 'set-cfg', cfg: { mergeExtra: 800 } });
    api.tick();
    assert.equal(api.state.snap.mergeGap, 808);
    assert.notEqual(api.state.solveKey, key);
    api.workerHandle({ type: 'set-cfg', cfg: { mergeExtra: 0 } });
    api.tick();
    assert.equal(api.state.snap.mergeGap, 8);
  });
  withGame(fakeGame(), function (api) {
    api.state.cfg.mergeExtra = 200;
    api.tick();
    assert.equal(api.state.snap.mergeGap, 8, '未接入时不虚报扩大距离');
  });
});
