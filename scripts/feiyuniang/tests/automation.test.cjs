const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const source = fs.readFileSync(path.join(__dirname, '../feiyuniang.user.js'), 'utf8');

function fixture({ config = null, diagnostic = null, random = null } = {}) {
  let now = 10000;
  const saved = [];
  const sandbox = {
    window: {}, URL, URLSearchParams,
    ...(random ? { Math: Object.assign(Object.create(Math), { random }) } : {}),
    localStorage: {
      getItem(k) { const value = k.endsWith('.last-diagnostic') ? diagnostic : k === 'dyplus.feiyuniang.v1' ? config : null;
        return value ? JSON.stringify(value) : null; },
      setItem(k, v) { saved.push(JSON.parse(v)); }
    },
    console: { warn() {} },
    Date: class extends Date { static now() { return now; } }
  };
  const boot = source.indexOf('  // Browser startup.');
  assert.ok(boot > 0);
  vm.runInNewContext(source.slice(0, boot) + `
    globalThis.api = { state, SELECTORS, inspectGame, attachBattleLifecycle, detachBattleLifecycle,
      runAutomation, beginRequest, endRequest, observeRequests, findGameWindow, normalizeConfig,
      setEnabled, queueStartupMessage, tryStartupMessage, flushBattleEnd, requestFacts, tick,
      captureDiagnostic, syncGameState, finishStateSync, stageFacts, recoverGame, processRecovery, cancelRecovery,
      chooseBestSkill, syncUnlockedSpeed, auditBundle, gameApiPath, hasActiveBoost, readThunderLrConfig };
  })();`, sandbox);
  const api = sandbox.api;
  api.state.cfg.enabled = true;
  const elements = new Map();
  const doc = {
    querySelectorAll(selector) { return elements.get(selector) || []; },
    getElementById() { return null; }
  };
  const panel = { status: 0, battleInfo: { battleId: 'round1' }, userInfo: { freeNum: 3 }, boxList: [] };
  const snapshot = {
    context: { isGameActive: false, showResult: false }, modals: [],
    data: { game: { panelInfo: panel }, mine: { equipCardList: Array.from({ length: 9 }, () => ({})) } }
  };
  const w = { document: doc, location: { hostname: 'www.douyu.com', pathname: '/pages/vibe-lab-act202606-game/mine' } };
  function element(selector, within = doc) {
    const el = {
      clicks: 0, disabled: false, textContent: '', hidden: false,
      getClientRects() { return this.hidden ? [] : [{}]; },
      closest(selector) { return selector === 'button' ? this : null; },
      querySelectorAll(selector) { return this.children?.get(selector) || []; },
      click() { this.clicks++; }
    };
    if (within === doc) elements.set(selector, [el]);
    else { within.children ??= new Map(); within.children.set(selector, [el]); }
    return el;
  }
  return { api, doc, w, panel, snapshot, saved, element, elements, sandbox,
    advance(ms = 2000) { now += ms; }, run() { api.runAutomation(w, snapshot); } };
}

function manager(hp = 10, attack = 100) {
  return {
    getReconciledReport() {},
    loop: {
      coreHp: hp, cards: [{ attack }],
      _computeBaseDamage(card) { return card.attack * 1.2; }, _dealDamage() {}
    }
  };
}

test('attached battles keep official attack, core HP and card fields writable', () => {
  const f = fixture(), m = manager();
  for (let i = 0; i < 100; i++) f.api.attachBattleLifecycle(m);
  assert.equal(m.loop.cards[0].attack, 100);
  assert.equal(m.loop._computeBaseDamage(m.loop.cards[0]), 120);
  m.loop.cards[0].attack = 140;
  assert.equal(m.loop.cards[0].attack, 140);
  m.loop.coreHp--;
  assert.equal(m.loop.coreHp, 9);
  f.api.detachBattleLifecycle();
  assert.equal(m.loop.cards[0].attack, 140);
  assert.equal(Object.getOwnPropertyDescriptor(m.loop.cards[0], 'attack').writable, true);
});

test('new stage restores the old loop and attaches to the new loop', () => {
  const f = fixture(), old = manager(), next = manager(8, 200);
  f.api.attachBattleLifecycle(old);
  f.api.attachBattleLifecycle(next);
  assert.equal(old.loop.cards[0].attack, 100);
  old.loop.coreHp--;
  assert.equal(old.loop.coreHp, 9);
  assert.equal(next.loop.cards[0].attack, 200);
  next.loop.coreHp--;
  assert.equal(next.loop.coreHp, 7);
});

test('React discovery reads the committed tree and finds refs without function names', () => {
  const f = fixture(), m = manager();
  const store = { getState: () => f.snapshot.data };
  const context = { canvasRef: {}, handleSkillChosen() {}, dismissResult() {} };
  const current = {
    memoizedProps: { store },
    child: { memoizedProps: { value: context }, child: {
      type: function anonymous() {}, memoizedState: { memoizedState: {}, next: { memoizedState: { current: m } } }
    } }
  };
  const root = { '__reactContainer$test': { stateNode: { current } } };
  f.doc.getElementById = () => root;
  const result = f.api.inspectGame(f.doc);
  assert.equal(result.manager, m);
  assert.equal(result.context, context);
  assert.equal(result.data, f.snapshot.data);
});

test('only the target activity can be selected, including nested room iframes', () => {
  const f = fixture();
  const frame = { contentWindow: f.w };
  const host = { location: { hostname: 'www.douyu.com', pathname: '/9046690' }, document: { querySelectorAll: () => [frame] } };
  assert.equal(f.api.findGameWindow(host), f.w);
  f.w.location.pathname = '/pages/vibe-lab-act202608-game/home';
  assert.equal(f.api.findGameWindow(host), null);
});

test('free-only start requires free quota, nine cards and complete state', () => {
  const f = fixture(), start = f.element(f.api.SELECTORS.start);
  f.panel.userInfo.freeNum = 0;
  f.run();
  assert.equal(start.clicks, 0);
  f.panel.userInfo.freeNum = 3;
  f.snapshot.data.mine.equipCardList.pop();
  f.run();
  assert.equal(start.clicks, 0);
  f.snapshot.data.mine.equipCardList.push({});
  f.panel.status = 10; // battleStart succeeded; stageStart is still being prepared.
  f.run();
  assert.equal(start.clicks, 0);
  f.panel.status = 0;
  f.run();
  assert.equal(start.clicks, 1);
  for (let i = 0; i < 15; i++) { f.advance(); f.run(); }
  assert.equal(start.clicks, 1);
});

test('an unanswered start stops after 45 seconds and persists the stop', () => {
  const f = fixture(), start = f.element(f.api.SELECTORS.start);
  f.run(); f.advance(46000); f.run();
  assert.equal(start.clicks, 1);
  assert.equal(f.api.state.cfg.enabled, false);
  assert.match(f.api.state.detail, /超时/);
  assert.equal(f.saved.at(-1).enabled, false);
});

test('result claim waits for the official response, closes reward and allows the next battle', () => {
  const f = fixture(), start = f.element(f.api.SELECTORS.start);
  f.snapshot.context.showResult = true;
  f.panel.status = 20;
  f.panel.boxList = [{ num: 2 }];
  f.element(f.api.SELECTORS.result);
  const claim = f.element(f.api.SELECTORS.resultButton);
  f.run();
  assert.equal(claim.clicks, 1);
  assert.equal(start.clicks, 0);
  assert.equal(f.api.state.completed, 1);
  const token = f.api.beginRequest('receiveBox');
  f.advance(2000); f.run();
  assert.equal(claim.clicks, 1);
  f.api.endRequest(token, { error: 0 }, 200);
  const reward = f.element(f.api.SELECTORS.reward);
  const close = f.element(f.api.SELECTORS.rewardClose, reward);
  f.run();
  assert.equal(close.clicks, 0); // Wait for the response to commit to the page.
  f.advance(); f.run();
  assert.equal(close.clicks, 1);
  assert.equal(claim.clicks, 1);
  f.elements.delete(f.api.SELECTORS.reward);
  f.elements.delete(f.api.SELECTORS.result);
  f.snapshot.context.showResult = false;
  f.panel.status = 0;
  f.panel.boxList = [];
  f.advance(); f.run();
  assert.equal(start.clicks, 1);
  assert.equal(f.api.state.completed, 1);
});

function thunderFixture() {
  const f = fixture(), m = manager();
  m.loop.cards = Array.from({ length: 9 }, (_, i) => ({
    cardInstanceId: 'card' + i, slotIndex: i, camp: i % 5 + 1, level: 2,
    attack: 100, attackSpeed: 6000, attrVal: 0.08,
    campVal1: 0.1, campVal2: 0.3, campVal3: 0.05
  }));
  m.towers = m.loop.cards.map(card => ({ camp: card.camp, level: card.level }));
  f.snapshot.manager = m;
  // Official public config fields; Redux and permanent cards stay frozen.
  const card = Object.freeze({ id: 31, clv: 7, cardCamp: 1, cardName: 'LR极光雷龙',
    attMin: 17000, attMax: 23000, attSpeedMin: 2.2, attSpeedMax: 3.8,
    campMin: 30, campMax: 42, sPic: 'https://example.test/lr.png' });
  f.snapshot.data.http = { gameConfig: Object.freeze({ game_card: Object.freeze([card]),
    game_camp: Object.freeze({ thunderAttackPercent: 50, thunderBondInitial: 20, thunderBondExtra: 10 }),
    game_config: Object.freeze({ baseConfig: Object.freeze({ bondNum: 3 }) }),
    game_base: Object.freeze({ cardLevelList: Object.freeze([{ clv: 10 }, { clv: 30 }, { clv: 50 }]) }) }) };
  f.snapshot.data.game.panelInfo.cardList = Object.freeze(m.loop.cards.map(card => Object.freeze({
    cid: card.cardInstanceId, ccid: 1, camp: card.camp, attack: 1000, level: 5, cate: 1
  })));
  return { ...f, m };
}

test('owned heroes and enemy spawn templates stay on official values by default', () => {
  const f = thunderFixture();
  const parsed = f.api.normalizeConfig({ attackMul: 5, attackSpeedMul: 2, hpScale: 10, thunderLR: true });
  assert.equal(parsed.attackMul, 5);
  assert.equal(parsed.attackSpeedMul, 2);
  assert.equal(parsed.hpScale, undefined);
  assert.equal(parsed.thunderLR, undefined);
  assert.equal(parsed.thunderConvert, false);
  assert.equal(f.api.hasActiveBoost(), false);
  const original = f.m.loop.cards.map(c => ({ ...c }));
  const seen = [];
  f.m.loop._totalSpawnedHp = 0;
  f.m.loop._enqueueEnemy = function (cfg) {
    seen.push(cfg.baseMaxHp);
    this._totalSpawnedHp += cfg.baseMaxHp;
  };
  f.api.attachBattleLifecycle(f.m);
  for (let i = 0; i < 9; i++) for (const [key, value] of Object.entries(original[i])) {
    assert.equal(f.m.loop.cards[i][key], value);
  }
  f.m.loop._enqueueEnemy({ enemyTypeId: 'mob-a', baseMaxHp: 10001, tier: 'mob' });
  assert.deepEqual(seen, [10001]);
  assert.equal(f.m.loop._totalSpawnedHp, 10001);
  f.api.detachBattleLifecycle();
  for (let i = 0; i < 9; i++) for (const [key, value] of Object.entries(original[i])) {
    assert.equal(f.m.loop.cards[i][key], value);
  }
});

test('enemy movement and core HP stay on the official path while attached', () => {
  const f = fixture(), m = manager(), enemy = { pathProgress: 0.94, currentHp: 9000 };
  m.loop.enemies = [enemy];
  const move = m.loop._updateEnemyMovement = function (delta) { enemy.pathProgress += delta; return 'moved'; };
  const check = m.loop._checkEnemiesReachedCore = function () { return 'checked'; };
  f.api.attachBattleLifecycle(m);
  assert.equal(m.loop._updateEnemyMovement(0.2), 'moved');
  assert.equal(enemy.pathProgress, 1.14);
  assert.equal(enemy.currentHp, 9000);
  assert.equal(m.loop._checkEnemiesReachedCore('native'), 'checked');
  m.loop.coreHp = 0;
  assert.equal(m.loop.coreHp, 0);
  f.api.setEnabled(false);
  assert.equal(m.loop._updateEnemyMovement, move);
  assert.equal(m.loop._checkEnemiesReachedCore, check);
});

test('the reported stageEnd error 1042100 retains diagnostics and restores the owned lineup without retrying', () => {
  const f = thunderFixture();
  f.panel.stageInfo = { curStage: 54 };
  f.api.state.snapshot = f.snapshot;
  f.api.attachBattleLifecycle(f.m);
  f.api.endRequest(f.api.beginRequest('stageEnd'), { error: 1042100, message: '游戏参与异常，请稍后再试' }, 200);
  assert.equal(f.api.state.cfg.enabled, false);
  assert.match(f.api.state.detail, /stageEnd.*54.*游戏参与异常.*1042100/);
  assert.equal(f.m.loop.cards[1].camp, 2);
  assert.equal(f.m.loop.cards[1].attack, 100);
  assert.equal(f.m.loop.cards[1].level, 2);
  assert.equal(f.saved.at(-1).enabled, false);
  const start = f.element(f.api.SELECTORS.start);
  f.advance(); f.run();
  assert.equal(start.clicks, 0);
});

test('a new engine waits for stage entry acceptance, resets elapsed time and restores native ticking', () => {
  const f = fixture(), m = manager(), calls = [];
  const tick = m.loop.tick = function (...args) { calls.push({ receiver: this, args }); return 'ticked'; };
  f.api.attachBattleLifecycle(m);
  for (const action of ['stageStart', 'nextStage']) {
    const token = f.api.beginRequest(action);
    assert.equal(m.loop.tick(10000), undefined);
    assert.equal(calls.length, action === 'stageStart' ? 0 : 1);
    assert.equal(m.loop.needsTimeReset, true);
    f.api.endRequest(token, { error: 0 }, 200);
    assert.equal(m.loop.tick(15000), 'ticked');
  }
  const box = f.api.beginRequest('receiveBox');
  assert.equal(m.loop.tick(16000), 'ticked');
  assert.equal(calls.length, 3);
  assert.equal(calls[2].receiver, m.loop);
  assert.deepEqual(calls[2].args, [16000]);
  f.api.endRequest(box, { error: 0 }, 200);
  f.api.setEnabled(false);
  assert.equal(m.loop.tick, tick);
});

test('first attachment preserves requests already observed at document-start', async () => {
  const f = fixture();
  let resolve;
  Object.assign(f.sandbox.window, f.w, { fetch: () => new Promise(r => { resolve = r; }) });
  f.sandbox.window.location.href = 'https://www.douyu.com/pages/vibe-lab-act202606-game/mine';
  f.sandbox.window.top = f.sandbox.window;
  f.sandbox.document = f.doc; // body is not mounted yet; tick must keep the early observer state.
  f.api.observeRequests(f.sandbox.window);
  const fetching = f.sandbox.window.fetch('/actgame/game/stageStart', { body: 'stage=1' });
  f.api.tick();
  assert.equal(f.api.state.pending.size, 1);
  assert.equal(f.api.state.trace[0].stage, 1);
  resolve({ status: 200, clone: () => ({ json: async () => ({ error: 0 }) }) });
  await fetching;
  await Promise.resolve();
  assert.equal(f.api.state.pending.size, 0);
  assert.equal(f.api.state.trace[0].code, 0);
});

test('diagnostics capture actual stageEnd stats before restoration, pause the game and exclude credentials', () => {
  const f = thunderFixture();
  let pauses = 0;
  f.panel.stageInfo = { curStage: 54, curHp: 10 };
  f.snapshot.context.handlePause = () => { pauses++; };
  f.api.state.snapshot = f.snapshot;
  f.m.loop.enemies = [];
  f.m.loop.pendingSpawnQueue = [];
  f.m.loop.totalSpawnedHp = 5000;
  f.m.getReconciledReport = () => ({ totalDamage: 5000, cardTotalDmg: { privateCid: 5000 }, skillDmg: 0, invalidDmg: 0 });
  f.api.attachBattleLifecycle(f.m);
  const body = new URLSearchParams({ stage: '54', curHp: '10', result: '1', logIdList: '[82,83,84]',
    stat: JSON.stringify({ totalDmg: 5000, cardDmg: { privateCid: 5000 }, skillDmg: 0, invalidDmg: 0 }),
    battleId: 'private-battle', battleToken: 'private-token', sign: 'private-sign', uid: 'private-uid' });
  const token = f.api.beginRequest('stageEnd', body.toString());
  f.advance(300);
  f.api.endRequest(token, { error: 1042100, message: '游戏参与异常，请稍后再试' }, 200);
  const diag = f.api.state.diagnostic;
  assert.equal(pauses, 1);
  assert.equal(diag.settings.compatibility, undefined);
  assert.equal(diag.settings.autoRecover, true);
  assert.equal(diag.settings.autoDowngradeOnReject, true);
  assert.equal(diag.settings.skillStrategy, 'smart');
  assert.equal(diag.settings.autoUnlockedSpeed, true);
  assert.equal(diag.settings.attackMul, 1);
  assert.equal(diag.settings.attackSpeedMul, 1);
  assert.equal(diag.settings.enemySlowMul, 1);
  assert.equal(diag.settings.randomFreeze, false);
  assert.equal(diag.settings.thunderConvert, false);
  assert.equal(diag.engine.cards[1].camp, 2);
  assert.equal(diag.engine.cards[1].forkDamageMul, 0.1);
  assert.equal(diag.engine.cards[1].extraForkRate, 0.05);
  assert.equal(diag.stage, 54);
  assert.equal(diag.engine.coreHp, 10);
  assert.equal(diag.engine.remainingEnemies, 0);
  assert.equal(diag.engine.report.cardDmg, 5000);
  assert.equal(diag.requests[0].elapsedMs, 300);
  assert.equal(diag.requests[0].stat.invalidDmg, 0);
  assert.equal(diag.requests[0].code, 1042100);
  assert.deepEqual(Array.from(diag.requests[0].logIdList), [82, 83, 84]);
  assert.doesNotMatch(JSON.stringify(diag), /private-|privateCid|battleToken|sign|\buid\b/);
  assert.ok(f.saved.some(value => value.stage === 54 && value.reason === diag.reason));
  assert.equal(f.saved.at(-1).enabled, false);
});

test('request diagnostics handle JSON, form bodies and malformed stats with a bounded history', () => {
  const f = fixture();
  const facts = f.api.requestFacts(JSON.stringify({ stage: 54, logId: 82, eventType: '2', logIdList: '[82,"bad",83]',
    stat: { totalDmg: 30, skillDmg: 0, invalidDmg: 0, cardDmg: { first: 10, second: 20 } }, sign: 'secret' }));
  assert.equal(facts.stage, 54);
  assert.equal(facts.eventType, 2);
  assert.equal(facts.stat.cardDmg, 30);
  assert.equal(facts.stat.cardCount, 2);
  assert.deepEqual(Array.from(facts.logIdList), [82, 83]);
  assert.deepEqual(Object.keys(f.api.requestFacts('stat=broken&stage=54')), ['stage']);
  const params = new URLSearchParams('stage=55&logId=90&battleToken=secret');
  assert.equal(f.api.requestFacts(params).logId, 90);
  for (let i = 0; i < 120; i++) {
    const token = f.api.beginRequest('stageEventReport', { stage: 54, logId: i });
    f.api.endRequest(token, { error: 0, data: { logId: i + 1 } }, 200);
  }
  assert.equal(f.api.state.trace.length, 100);
  assert.equal(f.api.state.trace[0].logId, 20);
  assert.equal(f.api.state.trace.at(-1).serverLogId, 120);
});

test('the recorded stage-100 rejection remains an error after 23 accepted logs and triggers only a read-only sync', () => {
  const recorded = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/stage-100-rejection.json'), 'utf8'));
  const f = thunderFixture(), m = f.m;
  const tokens = [];
  let endings = 0;
  let settlementToken;
  const settlement = recorded.requests.at(-1);
  f.panel.stageInfo = { curStage: 100, curHp: 20 };
  f.api.state.snapshot = f.snapshot;
  f.snapshot.context.refreshBattleInfo = () => tokens.push(f.api.beginRequest('battleInfo'));
  m.loop.coreHp = 20;
  m.loop.enemies = [];
  m.loop.pendingSpawnQueue = [];
  m.loop.totalSpawnedHp = recorded.engine.totalSpawnedHp;
  m.getReconciledReport = () => ({ totalDamage: recorded.engine.report.totalDmg,
    skillDmg: 0, invalidDmg: 0, cardTotalDmg: {} });
  m.loop.callbacks = { onBattleEnded() {
    endings++;
    settlementToken = f.api.beginRequest('stageEnd');
    Object.assign(f.api.state.pending.get(settlementToken), settlement);
  } };
  f.api.attachBattleLifecycle(m);
  let elapsed = 0;
  for (const request of recorded.requests) {
    if (request.action === 'stageEnd') {
      f.advance(request.atMs - elapsed - 1000);
      m.loop.callbacks.onBattleEnded(true, 0);
      f.advance(1000); f.api.flushBattleEnd(m);
      f.advance(request.elapsedMs);
      f.api.endRequest(settlementToken, { error: request.code, message: '游戏参与异常，请稍后再试~' }, request.httpStatus);
    } else {
      f.advance(request.atMs - elapsed);
      const token = f.api.beginRequest(request.action);
      // The old diagnostic contains request summaries, rather than authenticated request bodies.
      Object.assign(f.api.state.pending.get(token), request);
      f.advance(request.elapsedMs);
      f.api.endRequest(token, { error: request.code, data: { logId: request.serverLogId } }, request.httpStatus);
    }
    elapsed = request.atMs + request.elapsedMs;
  }
  f.advance(); f.api.flushBattleEnd(m);
  assert.equal(endings, 1);
  assert.equal(tokens.length, 1);
  assert.equal(f.api.state.cfg.enabled, false);
  assert.equal(f.api.state.completed, 0);
  const diag = f.api.state.diagnostic;
  assert.match(diag.reason, /stageEnd.*100.*1042100/);
  assert.equal(diag.requests.filter(r => r.action === 'stageEnd').length, 1);
  const events = diag.requests.filter(r => r.action === 'stageEventReport');
  assert.equal(events.length, 23);
  assert.ok(events.every(r => r.code === 0));
  assert.deepEqual(Array.from(diag.requests.find(r => r.action === 'stageEnd').logIdList), Array.from(events, r => r.logId));
  f.api.endRequest(tokens[0], { error: 0, data: { status: 11, stageInfo: { curStage: 100, curHp: 20 },
    userInfo: { maxStage: 99 }, battleInfo: { battleToken: 'private-token', salt: 'private-salt' } } }, 200);
  assert.equal(diag.recovery.state, 'confirmed');
  assert.equal(diag.recovery.server.stage, 100);
  assert.equal(diag.recovery.server.maxStage, 99);
  assert.equal(f.api.state.cfg.enabled, false);
  assert.equal(f.api.state.completed, 0);
  assert.equal(diag.requests.filter(r => r.action === 'stageEnd').length, 1);
  assert.doesNotMatch(JSON.stringify(diag), /private-token|private-salt|battleToken|salt/);
});

test('manual state sync supports saved older diagnostics, prevents duplicate queries and preserves a rejected result', () => {
  const f = fixture();
  f.api.state.cfg.enabled = false;
  const diag = f.api.state.diagnostic = { version: '1.1.0', reason: 'stageEnd 失败：1042100', stage: 100 };
  f.api.state.snapshot = f.snapshot;
  const tokens = [];
  f.snapshot.context.refreshBattleInfo = () => tokens.push(f.api.beginRequest('battleInfo'));
  f.api.syncGameState(); f.api.syncGameState();
  assert.equal(tokens.length, 1);
  f.api.endRequest(tokens[0], { error: 1042002, message: '登录失效' }, 200);
  assert.equal(diag.recovery.state, 'failed');
  assert.equal(diag.reason, 'stageEnd 失败：1042100');
  f.api.syncGameState();
  assert.equal(tokens.length, 2);
  f.api.endRequest(tokens[1], { error: 0, data: { status: 20, userInfo: { maxStage: 100 } } }, 200);
  assert.equal(diag.recovery.server.status, 20);
  assert.equal(diag.recovery.server.maxStage, 100);
  assert.equal(f.api.state.completed, 0); // A highest-stage value does not prove this battle passed.
  assert.equal(f.api.state.cfg.enabled, false);
});

test('state sync failures and timeouts allow another query without overwriting the original diagnostic', () => {
  const f = fixture();
  f.api.state.snapshot = f.snapshot;
  const diag = f.api.state.diagnostic = { reason: 'original failure', stage: 100 };
  f.snapshot.context.refreshBattleInfo = () => { throw Error('not available'); };
  f.api.syncGameState();
  assert.equal(diag.recovery.state, 'failed');
  assert.equal(f.api.state.resync, null);
  f.snapshot.context.refreshBattleInfo = () => {};
  f.api.syncGameState();
  f.advance(46000);
  f.api.finishStateSync(null, null, true);
  assert.equal(diag.recovery.state, 'timeout');
  assert.equal(diag.reason, 'original failure');
  assert.equal(f.api.state.resync, null);
  f.api.syncGameState();
  const replacement = f.api.state.diagnostic = { reason: 'new failure' };
  f.api.finishStateSync({ error: 0, data: { status: 20 } }, 200);
  assert.equal(replacement.recovery, undefined);
});

function recoveryFixture() {
  const f = thunderFixture(), queries = [];
  f.panel.status = 11;
  f.panel.stageInfo = { curStage: 126, curHp: 20 };
  f.snapshot.context.isGameActive = true;
  f.api.state.snapshot = f.snapshot;
  f.api.state.gameDocument = f.doc;
  let dismissals = 0;
  f.snapshot.context.refreshBattleInfo = () => queries.push(f.api.beginRequest('battleInfo'));
  f.snapshot.context.dismissResult = () => {
    dismissals++;
    f.panel.status = 0;
    f.panel.stageInfo = null;
    f.snapshot.context.isGameActive = false;
    f.snapshot.context.showResult = false;
    queries.push(f.api.beginRequest('battleInfo'));
  };
  const response = (status = 0) => ({ error: 0, data: {
    status, stageInfo: status ? { curStage: 126, curHp: 20 } : null, userInfo: { maxStage: 126 }
  } });
  function modal() {
    const error = f.element(f.api.SELECTORS.error);
    const close = f.element('button', error);
    close.click = () => {
      close.clicks++;
      f.elements.delete(f.api.SELECTORS.error);
      f.snapshot.context.dismissResult();
    };
    return close;
  }
  function reject() {
    f.api.endRequest(f.api.beginRequest('stageEnd', { stage: 126 }),
      { error: 1042100, message: '游戏参与异常，请稍后再试~' }, 200);
  }
  function completeSync(status = 0) { f.api.endRequest(queries.shift(), response(status), 200); }
  function process() { f.api.processRecovery(f.w, f.snapshot); }
  return { ...f, queries, modal, reject, completeSync, process,
    get dismissals() { return dismissals; } };
}

test('attached lifecycle preserves all owned attributes and native HP/movement while retaining event-drain protection', () => {
  const f = thunderFixture(), m = f.m, original = m.loop.cards.map(card => ({ ...card }));
  let endings = 0;
  m.loop.callbacks = { onBattleEnded() { endings++; } };
  m.loop.enemies = [{ pathProgress: 0.99 }];
  m.loop._updateEnemyMovement = function () { this.enemies[0].pathProgress += 0.1; };
  f.api.attachBattleLifecycle(m);
  assert.equal(m.loop.cards[1].attack, 100);
  for (let i = 0; i < 9; i++) for (const [key, value] of Object.entries(original[i])) {
    assert.equal(m.loop.cards[i][key], value, key);
  }
  m.loop.coreHp--;
  assert.equal(m.loop.coreHp, 9);
  m.loop._updateEnemyMovement();
  assert.equal(m.loop.enemies[0].pathProgress, 1.09);
  m.loop.cards[1].attack = 150;
  m.loop.cards[1].attackSpeed = 3000;
  assert.equal(m.loop.cards[1].attack, 150);
  assert.equal(m.loop.cards[1].attackSpeed, 3000);
  const pending = f.api.beginRequest('stageEventReport');
  m.loop.callbacks.onBattleEnded(true, {});
  f.advance(); f.api.flushBattleEnd(m);
  assert.equal(endings, 0);
  f.api.endRequest(pending, { error: 0 }, 200);
  f.advance(); f.api.flushBattleEnd(m);
  assert.equal(endings, 1);
  f.api.detachBattleLifecycle();
  assert.equal(m.loop.cards[1].attack, 150);
});

test('legacy stored config with compatibility or removed fields normalizes cleanly to v1.4 defaults', () => {
  const diagnostic = { version: '1.2.0', reason: 'stageEnd 失败：1042100', stage: 126 };
  const legacy = fixture({
    config: { attackMul: 2, attackSpeedMul: 5, enemySlowMul: 4, randomFreeze: true, hpScale: 10, thunderLR: true, lockHp: true, compatibility: true, migratedCompatibility: true, autoStart: false },
    diagnostic
  }).api.state.cfg;
  assert.equal('compatibility' in legacy, false);
  assert.equal('migratedCompatibility' in legacy, false);
  assert.equal('hpScale' in legacy, false);
  assert.equal('thunderLR' in legacy, false);
  assert.equal('lockHp' in legacy, false);
  assert.equal(legacy.attackMul, 1);
  assert.equal(legacy.attackSpeedMul, 1);
  assert.equal(legacy.enemySlowMul, 1);
  assert.equal(legacy.randomFreeze, false);
  assert.equal(legacy.thunderConvert, false);
  assert.equal(legacy.autoDowngradeOnReject, true);
  assert.equal(legacy.autoStart, false);
  assert.equal(legacy.skillStrategy, 'smart');
  assert.equal(legacy.autoUnlockedSpeed, true);
  const custom = fixture({ config: { attackMul: 99, attackSpeedMul: 0, enemySlowMul: 5, randomFreeze: true, thunderConvert: true, autoDowngradeOnReject: false } }).api.state.cfg;
  assert.equal(custom.attackMul, 20);
  assert.equal(custom.attackSpeedMul, 1);
  assert.equal(custom.enemySlowMul, 5);
  assert.equal(custom.randomFreeze, true);
  assert.equal(custom.thunderConvert, true);
  assert.equal(custom.autoDowngradeOnReject, false);
  assert.equal(fixture({ config: { skillStrategy: 'official', autoUnlockedSpeed: false } }).api.state.cfg.skillStrategy, 'official');
  assert.equal(fixture({ config: { skillStrategy: 'invalid' } }).api.state.cfg.skillStrategy, 'smart');
});

test('the recorded stage-126 rejection recovers through the official close flow before a single free restart', () => {
  const recorded = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/stage-126-rejection.json'), 'utf8'));
  const f = recoveryFixture(), start = f.element(f.api.SELECTORS.start);
  const end = recorded.requests.find(r => r.action === 'stageEnd');
  f.m.loop.coreHp = 20;
  f.m.loop.totalSpawnedHp = recorded.engine.totalSpawnedHp;
  f.m.loop.enemies = []; f.m.loop.pendingSpawnQueue = []; f.m.loop.pendingHits = new Map();
  f.m.getReconciledReport = () => ({ totalDamage: end.stat.totalDmg, skillDmg: 0, invalidDmg: 0,
    cardTotalDmg: Object.fromEntries(end.stat.cardDmgValues.map((value, index) => ['private' + index, value])) });
  f.api.attachBattleLifecycle(f.m);
  let atMs = 0;
  for (const request of recorded.requests.filter(r => r.stage === 126)) {
    f.advance(request.atMs - atMs);
    const token = f.api.beginRequest(request.action);
    Object.assign(f.api.state.pending.get(token), request);
    f.advance(request.elapsedMs);
    f.api.endRequest(token, { error: request.code, message: '游戏参与异常，请稍后再试~',
      data: request.serverLogId != null ? { logId: request.serverLogId } : undefined }, request.httpStatus);
    atMs = request.atMs + request.elapsedMs;
  }
  const diag = f.api.state.diagnostic, close = f.modal();
  assert.equal(diag.settings.compatibility, undefined);
  assert.equal(diag.settings.skillStrategy, 'smart');
  assert.equal(diag.engine.report.totalDmg, 11947315);
  assert.equal(diag.requests.filter(r => r.action === 'stageEventReport' && r.code === 0).length, 33);
  assert.deepEqual(Array.from(diag.requests.find(r => r.action === 'stageEnd').logIdList), Array.from({ length: 33 }, (_, i) => i + 1));
  f.run(); f.process();
  assert.equal(start.clicks, 0);
  assert.equal(close.clicks, 0);
  f.completeSync(); f.advance(); f.process(); f.process();
  assert.equal(close.clicks, 1);
  assert.equal(f.dismissals, 1);
  assert.equal(f.api.state.cfg.enabled, false);
  assert.equal(start.clicks, 0);
  f.completeSync(); f.advance(); f.process();
  assert.equal(diag.clientRecovery.state, 'resumed');
  assert.equal(f.api.state.cfg.enabled, true);
  assert.equal(f.api.state.completed, 0);
  assert.equal(f.api.state.autoRecoveryCount, 1);
  f.api.attachBattleLifecycle(f.m);
  assert.equal(f.api.state.hook, null); // The rejected old engine is never reused.
  f.advance(); f.run(); f.advance(); f.run();
  assert.equal(start.clicks, 1);
  assert.equal(diag.requests.filter(r => r.action === 'stageEnd').length, 1);
  assert.doesNotMatch(JSON.stringify(diag), /private|battleToken|sign/);
  const next = manager();
  f.api.attachBattleLifecycle(next);
  assert.equal(next.loop.cards[0].attack, 100);
  assert.equal(f.m.loop.cards[1].attack, 100);
});

test('a second rejection returns home and stops instead of repeatedly spending challenges', () => {
  const f = recoveryFixture(), start = f.element(f.api.SELECTORS.start);
  f.api.state.autoRecoveryCount = 1;
  f.reject(); const close = f.modal();
  f.completeSync(); f.advance(); f.process(); f.completeSync(); f.advance(); f.process();
  assert.equal(close.clicks, 1);
  assert.equal(f.api.state.diagnostic.clientRecovery.state, 'home');
  assert.equal(f.api.state.cfg.enabled, false);
  f.advance(); f.run();
  assert.equal(start.clicks, 0);
  assert.match(f.api.state.detail, /恢复主页并暂停/);
});

test('an active, ended, or unspecified server status preserves the battle and cannot restart', () => {
  for (const status of [10, 11, 12, 20, null]) {
    const f = recoveryFixture(), start = f.element(f.api.SELECTORS.start);
    f.reject(); const close = f.modal(); f.completeSync(status); f.advance(); f.process(); f.run();
    assert.equal(close.clicks, 0);
    assert.equal(f.dismissals, 0);
    assert.equal(start.clicks, 0);
    assert.equal(f.api.state.recoveryJob, null);
    assert.equal(f.api.state.diagnostic.clientRecovery.state, 'stopped');
    assert.match(f.api.state.diagnostic.reason, /1042100/);
  }
});

test('manual recovery handles saved errors after reattachment without relying on the old engine', () => {
  const f = recoveryFixture();
  f.api.state.cfg.enabled = false;
  f.api.state.diagnostic = { version: '1.2.0', reason: 'stageEnd 失败：1042100', stage: 126 };
  const close = f.modal();
  f.api.setEnabled(true); f.api.recoverGame();
  assert.equal(f.queries.length, 1);
  f.completeSync(); f.advance(); f.process(); f.completeSync();
  // Even a server-confirmed home must wait for the React context to commit.
  f.snapshot.context.isGameActive = true;
  f.advance(); f.process();
  assert.equal(f.api.state.cfg.enabled, false);
  f.snapshot.context.isGameActive = false;
  f.process();
  assert.equal(close.clicks, 1);
  assert.equal(f.api.state.cfg.enabled, true);
  assert.equal(f.api.state.diagnostic.version, '1.2.0');
});

test('recovery without an error modal calls the official return-home callback', () => {
  const f = recoveryFixture();
  f.reject(); f.completeSync(); f.advance(); f.process();
  assert.equal(f.dismissals, 1);
  f.completeSync(); f.advance(); f.process();
  assert.equal(f.api.state.cfg.enabled, true);
});

test('disabling automatic recovery still queries status and permits an explicit recovery', () => {
  const f = recoveryFixture();
  f.api.state.cfg.autoRecover = false;
  f.reject(); const close = f.modal(); f.completeSync(); f.advance(); f.process();
  assert.equal(f.api.state.recoveryJob, null);
  assert.equal(close.clicks, 0);
  assert.equal(f.api.state.cfg.enabled, false);
  f.api.recoverGame(); f.completeSync(); f.advance(); f.process(); f.completeSync(); f.advance(); f.process();
  assert.equal(close.clicks, 1);
  assert.equal(f.api.state.cfg.enabled, true);
});

test('recovery failure and query timeout remain retryable without stale pending requests', () => {
  for (const timeout of [false, true]) {
    const f = recoveryFixture();
    f.reject(); const close = f.modal(), original = f.api.state.diagnostic;
    const expired = f.queries.shift();
    if (timeout) { f.advance(46000); f.api.finishStateSync(null, null, true); }
    else f.api.endRequest(expired, { error: 1042002 }, 200);
    assert.equal(f.api.state.pending.size, 0);
    assert.equal(f.api.state.cfg.enabled, false);
    f.api.recoverGame(); f.completeSync(); f.advance(); f.process(); f.completeSync(); f.advance(); f.process();
    assert.equal(close.clicks, 1);
    assert.equal(f.api.state.diagnostic, original);
    assert.equal(f.api.state.cfg.enabled, true);
    if (timeout) f.api.endRequest(expired, { error: 1042100 }, 200);
    assert.equal(f.api.state.cfg.enabled, true); // Late obsolete observer callbacks do not stop a new run.
  }
});

test('cancelling recovery never resumes when a pending state query completes', () => {
  const f = recoveryFixture();
  f.reject(); const close = f.modal();
  f.api.cancelRecovery(); f.completeSync(); f.advance(); f.process(); f.run();
  assert.equal(f.api.state.recoveryJob, null);
  assert.equal(f.api.state.cfg.enabled, false);
  assert.equal(f.api.state.diagnostic.clientRecovery.state, 'cancelled');
  assert.equal(close.clicks, 0);
});

test('an unrecognized error close button cannot trigger a return-home or a restart', () => {
  const f = recoveryFixture();
  f.reject(); f.element(f.api.SELECTORS.error); f.completeSync(); f.advance(); f.process();
  assert.equal(f.dismissals, 0);
  assert.equal(f.api.state.cfg.enabled, false);
  assert.equal(f.api.state.recoveryJob, null);
  assert.match(f.api.state.detail, /关闭按钮/);
});

test('recovery respects the free-only quota instead of clicking a paid start', () => {
  const f = recoveryFixture(), start = f.element(f.api.SELECTORS.start);
  f.panel.userInfo.freeNum = 0;
  f.reject(); f.modal(); f.completeSync(); f.advance(); f.process(); f.completeSync(); f.advance(); f.process();
  f.advance(); f.run();
  assert.equal(f.api.state.cfg.enabled, true);
  assert.equal(start.clicks, 0);
  assert.equal(f.api.state.phase, '等待免费次数');
});

test('Boss diagnostics retain phase counts, core holds and per-card damage values without storing instance IDs', () => {
  const f = thunderFixture(), m = f.m, calls = [];
  f.api.state.snapshot = f.snapshot;
  f.panel.stageInfo = { curStage: 100, curHp: 20, startTime: 9000,
    monsterList: [{ cid: 10, hp: 1000, num: 2 }], mbossList: [{ cid: 104, hp: 2000, num: 1 }],
    bossList: [{ cid: 1002, hp: 10000, num: 1 }] };
  m.getTotalDamage = () => 14000;
  m.getCardTotalDmg = () => ({ card0: -10, card1: 14010 });
  m.getReconciledReport = () => ({ totalDamage: 14000, cardTotalDmg: { card0: -10, card1: 14010 },
    skillDmg: 0, invalidDmg: 0 });
  m.loop.totalSpawnedHp = 14000;
  m.loop.enemies = [{ id: 'private-enemy-id', phaseType: 'boss', pathProgress: 0.98, currentHp: 500 }];
  m.loop._checkEnemiesReachedCore = () => {};
  const damage = function (...args) { calls.push({ receiver: this, args }); return 'damaged'; };
  const defeated = function (...args) { calls.push({ receiver: this, args }); return 'defeated'; };
  m.loop.callbacks = { onEnemyDamaged: damage, onEnemyDefeated: defeated };
  f.api.attachBattleLifecycle(m);
  m.loop._checkEnemiesReachedCore();
  assert.equal(m.loop.callbacks.onEnemyDamaged('private-enemy-id', 500, 0, 'card1'), 'damaged');
  assert.equal(m.loop.callbacks.onEnemyDefeated('private-enemy-id', 'boss'), 'defeated');
  m.loop.callbacks.onEnemyDefeated('private-enemy-id', 'boss');
  assert.equal(calls[0].receiver, m.loop.callbacks);
  assert.deepEqual(calls[0].args, ['private-enemy-id', 500, 0, 'card1']);
  f.api.captureDiagnostic('test error');
  const diag = f.api.state.diagnostic;
  assert.equal(diag.serverStage.totalHp, 14000);
  assert.equal(diag.serverStage.boss.count, 1);
  assert.equal(diag.serverStage.miniBoss.count, 1);
  assert.equal(diag.engine.observed.defeated.boss, 1);
  assert.equal(diag.engine.observed.damage, 500);
  assert.equal(diag.engine.observed.heldBeforeCore, undefined);
  assert.equal('cardLevel' in diag.engine.cards[0], false);
  assert.equal(m.loop.enemies[0].pathProgress, 0.98);
  assert.deepEqual(Array.from(diag.engine.report.cardDmgValues), [-10, 14010]);
  assert.equal(diag.engine.cards[0].damage, -10);
  assert.equal(diag.engine.cards[1].sourceCamp, 2);
  assert.equal(diag.engine.cards[1].camp, 2);
  assert.doesNotMatch(JSON.stringify(diag), /private-enemy-id|cardInstanceId|"card0"|"card1"/);
  f.api.detachBattleLifecycle();
  assert.equal(m.loop.callbacks.onEnemyDamaged, damage);
  assert.equal(m.loop.callbacks.onEnemyDefeated, defeated);
});

test('owned heroes keep their native thunder skills and permanent card data', () => {
  const f = thunderFixture(), { m } = f, card = m.loop.cards[0];
  card.campVal1 = 1.4;
  card.campVal2 = 3;
  card.campVal3 = 0.25;
  const permanent = JSON.stringify(f.snapshot.data.game.panelInfo.cardList);
  f.api.attachBattleLifecycle(m);
  assert.equal(card.camp, 1);
  assert.equal(card.campVal1, 1.4);
  assert.equal(card.campVal2, 3);
  assert.equal(card.campVal3, 0.25);
  assert.equal(card.level, 2);
  assert.equal(card.attack, 100);
  assert.equal(m.towers[0].camp, 1);
  assert.equal(JSON.stringify(f.snapshot.data.game.panelInfo.cardList), permanent);
  f.api.detachBattleLifecycle();
  assert.equal(card.campVal1, 1.4);
  assert.equal('ccid' in card, false);
  assert.equal('cardLevel' in card, false);
});

test('stage ending drains consecutive event reports before invoking the original callback once', () => {
  const f = fixture(), m = manager(), calls = [];
  m.loop.callbacks = { onBattleEnded(...args) { calls.push({ receiver: this, args }); } };
  const original = m.loop.callbacks.onBattleEnded;
  f.api.attachBattleLifecycle(m);
  const first = f.api.beginRequest('stageEventReport');
  m.loop.callbacks.onBattleEnded(true, 4);
  m.loop.callbacks.onBattleEnded(true, 4);
  f.advance(); f.api.flushBattleEnd(m);
  assert.equal(calls.length, 0);
  f.api.endRequest(first, { error: 0 }, 200);
  f.advance(500);
  const second = f.api.beginRequest('stageEventReport');
  f.api.flushBattleEnd(m);
  f.api.endRequest(second, { error: 0 }, 200);
  f.advance(500); f.api.flushBattleEnd(m);
  assert.equal(calls.length, 0);
  f.advance(500); f.api.flushBattleEnd(m);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].args, [true, 4]);
  assert.equal(calls[0].receiver, m.loop.callbacks);
  f.api.flushBattleEnd(m);
  assert.equal(calls.length, 1);
  f.api.detachBattleLifecycle();
  assert.equal(m.loop.callbacks.onBattleEnded, original);
});

test('fast stages respect official lifecycle throttling and block automation while finishing', () => {
  const f = fixture(), m = manager(), start = f.element(f.api.SELECTORS.start);
  let calls = 0;
  m.loop.callbacks = { onBattleEnded() { calls++; } };
  f.api.attachBattleLifecycle(m);
  f.api.endRequest(f.api.beginRequest('nextStage'), { error: 0 }, 200);
  m.loop.callbacks.onBattleEnded(true, 0);
  f.advance(1500); f.api.flushBattleEnd(m); f.run();
  assert.equal(calls, 0);
  assert.equal(start.clicks, 0);
  assert.equal(f.api.state.phase, '等待战斗事件上报');
  f.advance(2000); f.api.flushBattleEnd(m);
  assert.equal(calls, 1);
});

test('pausing still lets an already finished stage settle, while a destroyed loop is discarded', () => {
  const f = fixture(), m = manager();
  let calls = 0;
  m.loop.callbacks = { onBattleEnded() { calls++; } };
  f.api.attachBattleLifecycle(m);
  m.loop.callbacks.onBattleEnded(true, 0);
  f.api.setEnabled(false);
  f.advance(); f.api.flushBattleEnd(m);
  assert.equal(calls, 1);
  f.api.setEnabled(true);
  f.api.attachBattleLifecycle(m);
  m.loop.callbacks.onBattleEnded(true, 0);
  f.advance(); f.api.flushBattleEnd(manager());
  assert.equal(calls, 1);
  assert.equal(f.api.state.battleEnd, null);
});

test('server rejection cancels delayed ending and shows the failing API, stage and code', () => {
  const f = fixture(), m = manager();
  let calls = 0;
  f.api.state.snapshot = f.snapshot;
  f.panel.stageInfo = { curStage: 12 };
  m.loop.callbacks = { onBattleEnded() { calls++; } };
  f.api.attachBattleLifecycle(m);
  m.loop.callbacks.onBattleEnded(true, 0);
  f.api.endRequest(f.api.beginRequest('stageEventReport'), { error: 1042003, message: '游戏状态异常' }, 200);
  f.advance(); f.api.flushBattleEnd(m);
  assert.equal(calls, 0);
  assert.equal(f.api.state.cfg.enabled, false);
  assert.match(f.api.state.detail, /stageEventReport.*12.*游戏状态异常.*1042003/);
});

test('button recreation and unrelated quota or box changes cannot repeat a lifecycle action', () => {
  const f = fixture(), first = f.element(f.api.SELECTORS.start);
  f.run();
  const recreated = f.element(f.api.SELECTORS.start);
  f.panel.userInfo.freeNum--;
  f.panel.boxList = [{ num: 3 }];
  f.advance(); f.run();
  assert.equal(first.clicks, 1);
  assert.equal(recreated.clicks, 0);
  f.panel.battleInfo.battleId = 'round2';
  f.advance(); f.run();
  assert.equal(recreated.clicks, 1);
});

test('stage choices cannot repeat when candidates change or the skill panel is rebuilt', () => {
  const f = fixture(), choices = [];
  f.element(f.api.SELECTORS.stageSkills);
  f.panel.stageInfo = { curStage: 1 };
  f.snapshot.context.stageSkillInfo = { skillList: [{ skillId: 17 }] };
  f.snapshot.context.handleSkillChosen = id => choices.push(id);
  f.run();
  f.element(f.api.SELECTORS.stageSkills);
  f.snapshot.context.stageSkillInfo.skillList = [{ skillId: 18 }];
  f.advance(); f.run();
  assert.deepEqual(choices, [17]);
  f.panel.stageInfo.curStage++;
  f.advance(); f.run();
  assert.deepEqual(choices, [17, 18]);
});

test('battle boxes can be claimed again only after the previous claimable batch disappears', () => {
  const f = fixture();
  f.snapshot.context.isGameActive = true;
  const box = f.element(f.api.SELECTORS.box);
  f.panel.boxList = [{ num: 3 }];
  f.run();
  f.panel.boxList[0].num++;
  f.advance(); f.run();
  assert.equal(box.clicks, 1);
  f.panel.boxList = [];
  f.advance(); f.run();
  f.panel.boxList = [{ num: 2 }];
  f.advance(); f.run();
  assert.equal(box.clicks, 2);
});

test('the request observer reattaches after an iframe navigation reuses the same window', async () => {
  const f = fixture();
  const response = { status: 200, clone: () => ({ json: async () => ({ error: 0 }) }) };
  const w = { document: {}, location: { href: 'https://www.douyu.com/' }, fetch: async () => response };
  f.api.observeRequests(w);
  const wrapped = w.fetch;
  f.api.observeRequests(w);
  assert.equal(w.fetch, wrapped);
  w.document = {};
  w.fetch = async () => response;
  f.api.observeRequests(w);
  const pending = w.fetch('/japi/revenuenc/web/actgame/game/stageEnd');
  assert.equal(f.api.state.pending.size, 1);
  await pending;
  await Promise.resolve();
  assert.equal(f.api.state.pending.size, 0);
});

test('auto-claim off keeps unclaimed result boxes and an unknown modal blocks start', () => {
  const f = fixture(), start = f.element(f.api.SELECTORS.start);
  f.api.state.cfg.autoClaim = false;
  f.element(f.api.SELECTORS.result);
  const claim = f.element(f.api.SELECTORS.resultButton);
  f.panel.boxList = [{ num: 1 }];
  f.run();
  assert.equal(claim.clicks, 0);
  assert.equal(start.clicks, 0);
  f.elements.delete(f.api.SELECTORS.result);
  f.snapshot.modals = ['Payment-module_modal-123'];
  f.run();
  assert.equal(start.clicks, 0);
});

test('stage skill uses the official callback and never clicks the paid refresh button', () => {
  const f = fixture(), skillPanel = f.element(f.api.SELECTORS.stageSkills);
  const refresh = f.element('button', skillPanel);
  const choices = [];
  f.snapshot.context.stageSkillInfo = { skillList: [{ skillId: 17 }, { skillId: 18 }] };
  f.snapshot.context.handleSkillChosen = id => choices.push(id);
  f.run(); f.advance(); f.run();
  assert.deepEqual(choices, [17]);
  assert.equal(refresh.clicks, 0);
});

test('battle quota limits new starts after result collection', () => {
  const f = fixture(), start = f.element(f.api.SELECTORS.start);
  f.api.state.completed = f.api.state.cfg.maxBattles = 2;
  f.run();
  assert.equal(start.clicks, 0);
  assert.equal(f.api.state.phase, '已达局数上限');
});

test('nonzero API business code and transport errors stop and detach battle lifecycle', () => {
  for (const [body, status] of [[{ error: 1042002, message: '登录失效' }, 200], [{ error: 0 }, 503], [{ error: 0 }, 0]]) {
    const f = fixture(), m = manager();
    f.api.attachBattleLifecycle(m);
    f.api.endRequest(f.api.beginRequest('stageEnd'), body, status);
    assert.equal(f.api.state.cfg.enabled, false);
    assert.equal(m.loop.cards[0].attack, 100);
    assert.equal(f.saved.at(-1).enabled, false);
  }
});

test('fetch observer returns the original response and leaves unrelated requests alone', async () => {
  const f = fixture();
  const response = { status: 200, clone: () => ({ json: async () => ({ error: 0 }) }) };
  const w = { location: { href: 'https://www.douyu.com/pages/vibe-lab-act202606-game/mine' }, fetch: async () => response };
  f.api.observeRequests(w);
  const pending = w.fetch('/japi/revenuenc/web/actgame/game/stageEnd');
  assert.equal(f.api.state.pending.size, 1);
  assert.equal(await pending, response);
  await Promise.resolve();
  assert.equal(f.api.state.pending.size, 0);
  const unrelated = w.fetch('/unrelated');
  assert.equal(f.api.state.pending.size, 0);
  assert.equal(await unrelated, response);
});

test('XHR observer tracks the actual request and stops on a failed official response', () => {
  const f = fixture();
  class XHR {
    open() {} send() {} addEventListener(event, fn) { this.done = fn; }
  }
  const w = { location: { href: 'https://www.douyu.com/' }, XMLHttpRequest: XHR };
  f.api.observeRequests(w);
  const xhr = new XHR();
  xhr.open('POST', '/japi/revenuenc/web/actgame/game/battleStart');
  xhr.send();
  assert.equal(f.api.state.pending.size, 1);
  xhr.status = 200;
  xhr.responseText = JSON.stringify({ error: 1042003, message: '挑战异常' });
  xhr.done();
  assert.equal(f.api.state.pending.size, 0);
  assert.equal(f.api.state.cfg.enabled, false);
});

function chatFixture(draft = '', propsKey = '__reactEventHandlers$test') {
  const f = fixture();
  const area = f.element('.ChatSend');
  const input = f.element('.ChatSend-txt[contenteditable]:not([contenteditable="false"])', area);
  input.textContent = draft;
  input.matches = () => false;
  input.events = [];
  input.dispatchEvent = event => input.events.push(event.type);
  const send = f.element('.ChatSend-button', area);
  send[propsKey] = { onClick() {} };
  send.className = 'ChatSend-button';
  f.doc.querySelector = selector => selector === '.ChatSend' ? area : null;
  f.doc.readyState = 'complete';
  f.w.Event = class { constructor(type) { this.type = type; } };
  f.w.top = f.w;
  f.api.queueStartupMessage();
  return { ...f, area, input, send };
}

test('startup sends exactly the requested chat text once, after input state updates', () => {
  const f = chatFixture();
  f.api.tryStartupMessage(f.w);
  assert.equal(f.input.textContent, '保卫鱼娘');
  assert.deepEqual(f.input.events, ['input']);
  assert.equal(f.send.clicks, 0);
  f.advance(500);
  for (let i = 0; i < 20; i++) f.api.tryStartupMessage(f.w);
  assert.equal(f.send.clicks, 1);
  assert.equal(f.api.state.chat.queued, false);
});

test('startup chat preserves drafts and does not send after the user changes the prepared text', () => {
  const draft = chatFixture('已经写好的弹幕');
  draft.api.tryStartupMessage(draft.w);
  assert.equal(draft.input.textContent, '已经写好的弹幕');
  assert.equal(draft.send.clicks, 0);
  const changed = chatFixture();
  changed.api.tryStartupMessage(changed.w);
  changed.input.textContent = '用户输入';
  changed.api.tryStartupMessage(changed.w);
  assert.equal(changed.send.clicks, 0);
});

test('startup chat waits for hydration and reports missing room input without retrying sends', () => {
  const f = chatFixture();
  delete f.send.__reactEventHandlers$test;
  f.api.tryStartupMessage(f.w);
  assert.equal(f.input.textContent, '');
  assert.equal(f.send.clicks, 0);
  f.advance(31000);
  f.api.tryStartupMessage(f.w);
  assert.equal(f.api.state.chat.queued, false);
  assert.match(f.api.state.chat.status, /尚不可用/);
});

test('startup chat supports modern React and waits for delayed legacy React handlers', () => {
  const modern = chatFixture('', '__reactProps$test');
  modern.api.tryStartupMessage(modern.w);
  modern.api.tryStartupMessage(modern.w);
  assert.equal(modern.send.clicks, 1);
  const legacy = chatFixture();
  delete legacy.send.__reactEventHandlers$test;
  legacy.api.tryStartupMessage(legacy.w);
  assert.equal(legacy.input.textContent, '');
  legacy.send.__reactEventHandlers$test = { onClick() {} };
  legacy.api.tryStartupMessage(legacy.w);
  legacy.api.tryStartupMessage(legacy.w);
  assert.equal(legacy.send.clicks, 1);
});

test('startup chat can reach a same-origin nested chat window even when the activity hides it', () => {
  const f = chatFixture();
  f.area.hidden = f.input.hidden = f.send.hidden = true;
  const host = { document: { querySelector() { return null; }, querySelectorAll() { return [{ contentWindow: f.w }]; } } };
  f.api.tryStartupMessage(host);
  f.api.tryStartupMessage(host);
  assert.equal(f.send.clicks, 1);
});

test('startup chat waits for enabled controls and reports standalone pages correctly', () => {
  const f = chatFixture();
  f.send.className = 'ChatSend-button disabled';
  f.api.tryStartupMessage(f.w);
  assert.equal(f.input.textContent, '');
  f.send.className = 'ChatSend-button';
  f.doc.readyState = 'loading';
  f.api.tryStartupMessage(f.w);
  assert.equal(f.input.textContent, '');
  f.doc.readyState = 'complete';
  f.api.tryStartupMessage(f.w);
  f.send.disabled = true;
  f.api.tryStartupMessage(f.w);
  assert.equal(f.send.clicks, 0);
  const standalone = fixture();
  standalone.doc.querySelector = () => null;
  standalone.api.queueStartupMessage();
  standalone.advance(31000);
  standalone.api.tryStartupMessage(standalone.w);
  assert.match(standalone.api.state.chat.status, /独立活动页/);
  assert.equal(standalone.api.state.chat.queued, false);
});

test('chooseBestSkill weights lineup camps, avoids absent camps, values thunder chain and respects decay and HP', () => {
  const f = fixture();
  // 6 thunder cards (high attack) + 3 fire cards, no ice/earth/wind.
  f.panel.cardList = [
    ...Array.from({ length: 6 }, (_, i) => ({ cid: 't' + i, camp: 1, attack: 2000 })),
    ...Array.from({ length: 3 }, (_, i) => ({ cid: 'f' + i, camp: 3, attack: 1000 }))
  ];
  f.panel.stageInfo = { curStage: 10, curHp: 20 };
  f.panel.battleInfo = { battleId: 'round1', baseHp: 20 };
  f.snapshot.data.http = {
    gameConfig: {
      game_skill: [
        { skillId: 1, min: 30, max: 100, decayLayerStack: 6, decayLayerPercent: 5 },
        { skillId: 2, min: 40, max: 120, decayLayerStack: 6, decayLayerPercent: 5 },
        { skillId: 3, min: 2, max: 10, decayLayerStack: 6, decayLayerPercent: 5 },
        { skillId: 4, min: 3, max: 12, decayLayerStack: 6, decayLayerPercent: 5 },
        { skillId: 6, min: 1, max: 1, decayLayerStack: 6, decayLayerPercent: 0 },
        { skillId: 7, min: 5, max: 23, decayLayerStack: 6, decayLayerPercent: 10 },
        { skillId: 15, min: 1, max: 1, decayLayerStack: 0, decayLayerPercent: 0 },
        { skillId: 16, min: 1, max: 1, decayLayerStack: 0, decayLayerPercent: 0 }
      ]
    }
  };

  // Absent camp (ice = 4) scores 0; all-card damage wins over absent camp and gift ultimate.
  const pick1 = f.api.chooseBestSkill([
    { skillId: 2, targetCard: 4, effectValue: 120 },
    { skillId: 15, effectValue: 1 },
    { skillId: 1, effectValue: 50 }
  ], f.snapshot);
  assert.equal(pick1.index, 2);
  assert.equal(pick1.skill.skillId, 1);

  // With 6 thunder cards (80% attack share), thunder chain +1 beats weak all-card damage and full-HP heal.
  const pick2 = f.api.chooseBestSkill([
    { skillId: 16, effectValue: 1 },
    { skillId: 1, effectValue: 35 },
    { skillId: 6, effectValue: 1 }
  ], f.snapshot);
  assert.equal(pick2.index, 2);
  assert.equal(pick2.skill.skillId, 6);

  // Layer decay penalizes an over-stacked camp damage buff so an unstacked all-card damage buff wins.
  f.panel.battleSkill = { skillListed: [{ skillId: 2, targetCard: 1, num: 12 }] };
  const pick3 = f.api.chooseBestSkill([
    { skillId: 2, targetCard: 1, effectValue: 90 },
    { skillId: 1, effectValue: 65 }
  ], f.snapshot);
  assert.equal(pick3.index, 1);
  assert.equal(pick3.skill.skillId, 1);

  // Critical core HP (<= 50%) prioritizes base HP restore over offensive buffs.
  f.panel.stageInfo.curHp = 8;
  const pick4 = f.api.chooseBestSkill([
    { skillId: 1, effectValue: 80 },
    { skillId: 16, effectValue: 1 },
    { skillId: 6, effectValue: 1 }
  ], f.snapshot);
  assert.equal(pick4.index, 1);
  assert.equal(pick4.skill.skillId, 16);

  // Official strategy always selects index 0.
  f.api.state.cfg.skillStrategy = 'official';
  const pick5 = f.api.chooseBestSkill([
    { skillId: 2, targetCard: 4, effectValue: 120 },
    { skillId: 1, effectValue: 100 }
  ], f.snapshot);
  assert.equal(pick5.index, 0);
  assert.equal(pick5.skill.skillId, 2);
});

test('stage skill panel picks best skill in smart mode and first option in official mode without clicking refresh', () => {
  const f = fixture(), skillPanel = f.element(f.api.SELECTORS.stageSkills);
  const refresh = f.element('button', skillPanel);
  const choices = [];
  f.panel.cardList = Array.from({ length: 9 }, (_, i) => ({ cid: 'c' + i, camp: 1, attack: 1000 }));
  f.panel.stageInfo = { curStage: 3, curHp: 20 };
  f.snapshot.context.stageSkillInfo = {
    skillList: [
      { skillId: 2, targetCard: 4, effectValue: 100 }, // ice (0 cards)
      { skillId: 6, effectValue: 1 },                  // thunder chain +1 (9 thunder cards)
      { skillId: 15, effectValue: 1 }                  // paid ultimate
    ]
  };
  f.snapshot.context.handleSkillChosen = id => choices.push(id);
  f.run();
  assert.deepEqual(choices, [6]);
  assert.equal(refresh.clicks, 0);

  f.api.state.cfg.skillStrategy = 'official';
  f.panel.stageInfo.curStage = 4;
  f.advance();
  f.run();
  assert.deepEqual(choices, [6, 2]);
  assert.equal(refresh.clicks, 0);
});

test('starter skill selection clicks best card in smart mode and falls back to official auto on mismatch or official mode', () => {
  const f = fixture();
  f.panel.cardList = Array.from({ length: 9 }, (_, i) => ({ cid: 'c' + i, camp: 1, attack: 1000 }));
  f.panel.battleInfo = {
    battleId: 'round1', baseHp: 20,
    firstBattleSkill: {
      remainNum: 2,
      skillList: [
        { skillId: 2, targetCard: 4, effectValue: 100 },
        { skillId: 6, effectValue: 1 },
        { skillId: 15, effectValue: 1 }
      ]
    }
  };
  const starter = f.element(f.api.SELECTORS.firstSkills);
  const autoBtn = f.element(f.api.SELECTORS.firstAuto, starter);
  const listEl = f.element(f.api.SELECTORS.firstSkillList, starter);
  const cards = Array.from({ length: 3 }, () => ({
    clicks: 0, disabled: false, hidden: false,
    getClientRects() { return this.hidden ? [] : [{}]; },
    closest() { return null; },
    click() { this.clicks++; }
  }));
  listEl.children = new Map([[f.api.SELECTORS.firstSkillItem, cards]]);

  // Smart mode clicks card[1] (thunder chain +1), not autoBtn, and deduplicates while remainNum is unchanged.
  f.run();
  f.advance();
  f.run();
  assert.equal(cards[0].clicks, 0);
  assert.equal(cards[1].clicks, 1);
  assert.equal(cards[2].clicks, 0);
  assert.equal(autoBtn.clicks, 0);

  // Decrementing remainNum permits the next pick; mismatching card count safely falls back to official auto.
  f.panel.battleInfo.firstBattleSkill.remainNum = 1;
  listEl.children.set(f.api.SELECTORS.firstSkillItem, cards.slice(0, 2));
  f.advance();
  f.run();
  assert.equal(autoBtn.clicks, 1);

  // Official strategy always uses official auto even when cards match.
  f.api.state.cfg.skillStrategy = 'official';
  f.panel.battleInfo.battleId = 'round2';
  f.panel.battleInfo.firstBattleSkill.remainNum = 2;
  listEl.children.set(f.api.SELECTORS.firstSkillItem, cards);
  f.advance();
  f.run();
  assert.equal(autoBtn.clicks, 2);
  assert.equal(cards[1].clicks, 1);
});

test('syncUnlockedSpeed only switches to already-unlocked official speeds and respects toggle', () => {
  const f = fixture(), speeds = [];
  f.snapshot.context.isGameActive = true;
  f.snapshot.context.state = { speedMultiplier: 1 };
  f.snapshot.context.handleSetSpeed = s => { speeds.push(s); f.snapshot.context.state.speedMultiplier = s; };

  // Locked speeds never call handleSetSpeed.
  f.panel.battleSkill = { speedUp2: false, speedUp4: false, skillListed: [] };
  f.run();
  assert.deepEqual(speeds, []);

  // Unlocked 2x switches once and does not repeat once already at 2x.
  f.panel.battleSkill.speedUp2 = true;
  f.run();
  f.run();
  assert.deepEqual(speeds, [2]);

  // Unlocked 4x upgrades from 2x to 4x once.
  f.panel.battleSkill.speedUp4 = true;
  f.run();
  f.run();
  assert.deepEqual(speeds, [2, 4]);

  // Disabling autoUnlockedSpeed stops switching.
  f.api.state.cfg.autoUnlockedSpeed = false;
  f.snapshot.context.state.speedMultiplier = 1;
  f.run();
  assert.deepEqual(speeds, [2, 4]);
});

test('network observer tracks /actgame/userTask/receiveBox and receiveAward and stops on failure', async () => {
  const f = fixture();
  let resolve;
  const w = {
    document: {},
    location: { href: 'https://www.douyu.com/pages/vibe-lab-act202606-game/mine' },
    fetch: () => new Promise(r => { resolve = r; })
  };
  assert.equal(f.api.gameApiPath(w, '/japi/revenuenc/web/actgame/userTask/receiveBox'), 'userTask:receiveBox');
  assert.equal(f.api.gameApiPath(w, '/japi/revenuenc/web/actgame/userTask/receiveAward'), 'userTask:receiveAward');
  assert.equal(f.api.gameApiPath(w, '/japi/revenuenc/web/actgame/userTask/other'), '');

  f.api.observeRequests(w);
  const req = w.fetch('/japi/revenuenc/web/actgame/userTask/receiveBox', { method: 'POST' });
  assert.equal(f.api.state.pending.size, 1);
  assert.equal(Array.from(f.api.state.pending.values())[0].action, 'userTask:receiveBox');
  f.run();
  assert.equal(f.api.state.phase, '等待接口');
  resolve({ status: 200, clone: () => ({ json: async () => ({ error: 1042009, message: '宝箱领取失败' }) }) });
  await req;
  await Promise.resolve();
  assert.equal(f.api.state.pending.size, 0);
  assert.equal(f.api.state.cfg.enabled, false);
  assert.match(f.api.state.detail, /userTask:receiveBox.*宝箱领取失败.*1042009/);
});

test('auditBundle matches expected index-BAyY9UvZ.js and flags changed bundles', () => {
  const f = fixture();
  f.api.auditBundle({
    document: { scripts: [{ src: 'https://shark2.douyucdn.cn/front-publish/vibe-lab-master/act202606-game/assets/index-BAyY9UvZ.js' }] }
  });
  assert.equal(f.api.state.changedBundle, false);

  f.api.auditBundle({
    document: { scripts: [{ src: 'https://shark2.douyucdn.cn/front-publish/vibe-lab-master/act202606-game/assets/index-NewHash1.js?t=1' }] }
  });
  assert.equal(f.api.state.changedBundle, true);
});

test('optional attackMul and attackSpeedMul scale official values cleanly and restore writable descriptors', () => {
  const f = thunderFixture(), { m } = f;
  m.loop.cardCooldowns = [5, 0.3, 4, 4, 4, 4, 4, 4, 4];
  f.api.state.cfg.attackMul = 5;
  f.api.state.cfg.attackSpeedMul = 3;
  f.api.attachBattleLifecycle(m, f.snapshot);

  // Native camps remain unchanged; attack scales 5x and attackSpeed divides by 3.
  assert.equal(m.loop.cards[1].camp, 2);
  assert.equal(m.loop.cards[1].attack, 500);
  assert.equal(m.loop.cards[1].attackSpeed, 2000);
  // Overly long cooldowns shorten to new interval; shorter remaining cooldown is preserved.
  assert.equal(m.loop.cardCooldowns[0], 2);
  assert.equal(m.loop.cardCooldowns[1], 0.3);

  // Official updates store new raw values without compounding multipliers.
  m.loop.cards[1].attack = 150;
  m.loop.cards[1].attackSpeed = 3000;
  assert.equal(m.loop.cards[1].attack, 750);
  assert.equal(m.loop.cards[1].attackSpeed, 1000);

  // Switching back to 1x mid-battle restores native writable properties with latest official raw values.
  f.api.state.cfg.attackMul = 1;
  f.api.state.cfg.attackSpeedMul = 1;
  f.api.attachBattleLifecycle(m, f.snapshot);
  assert.equal(m.loop.cards[1].attack, 150);
  assert.equal(m.loop.cards[1].attackSpeed, 3000);
  assert.equal(Object.getOwnPropertyDescriptor(m.loop.cards[1], 'attack').writable, true);
  assert.equal(Object.getOwnPropertyDescriptor(m.loop.cards[1], 'attackSpeed').writable, true);
});

test('optional enemySlowMul slows enemies in targetable lane without slowing entry animation or touching coreHp', () => {
  const f = fixture(), m = manager(10, 100);
  const entering = { id: 'e-enter', pathProgress: 0.2, controlState: {} };
  const inLane = { id: 'e-lane', pathProgress: 0.6, controlState: {} };
  const crossing = { id: 'e-cross', pathProgress: 0.45, controlState: {} };
  m.loop.enemies = [entering, inLane, crossing];
  const origMove = m.loop._updateEnemyMovement = function (dtSec) {
    entering.pathProgress += dtSec;          // 0.2 -> 0.4 (entry stays < 0.5)
    inLane.pathProgress += 0.2 * dtSec;      // 0.6 -> 0.64 -> slowed /4 -> 0.61
    crossing.pathProgress += 0.75 * dtSec;   // 0.45 -> 0.6 -> entry to 0.5 full speed, 0.1 / 4 = 0.025 -> 0.525
    return 'moved';
  };
  const origCheck = m.loop._checkEnemiesReachedCore = () => 'checked';
  f.snapshot.manager = m;
  f.api.state.snapshot = f.snapshot;
  f.api.state.cfg.enemySlowMul = 4;
  f.api.attachBattleLifecycle(m, f.snapshot);

  assert.equal(m.loop._updateEnemyMovement(0.2), 'moved');
  assert.ok(Math.abs(entering.pathProgress - 0.4) < 1e-9);
  assert.ok(Math.abs(inLane.pathProgress - 0.61) < 1e-9);
  assert.ok(Math.abs(crossing.pathProgress - 0.525) < 1e-9);
  // coreHp and _checkEnemiesReachedCore remain untouched on the official path.
  assert.equal(m.loop._checkEnemiesReachedCore, origCheck);
  assert.equal(Object.getOwnPropertyDescriptor(m.loop, 'coreHp').writable, true);
  m.loop.coreHp = 8;
  assert.equal(m.loop.coreHp, 8);

  // Returning enemySlowMul to 1 restores original _updateEnemyMovement cleanly.
  f.api.state.cfg.enemySlowMul = 1;
  f.api.attachBattleLifecycle(m, f.snapshot);
  assert.equal(m.loop._updateEnemyMovement, origMove);
  f.api.detachBattleLifecycle();
});

test('optional randomFreeze freezes in-lane enemies via official controlState with cooldown, visual hook, diagnostics and clean thaw', () => {
  const f = fixture({ random: () => 0 }), m = manager(10, 100);
  const entering = { id: 'secret-enter', pathProgress: 0.3, controlState: {}, freezeRemainingMs: 0, slowRemainingMs: 0 };
  const inLane = { id: 'secret-boss', pathProgress: 0.6, controlState: { slow: 0.7 }, freezeRemainingMs: 0, slowRemainingMs: 1200 };
  m.loop.enemies = [entering, inLane];
  const effects = [];
  m._spawnSkillEffect = (camp, id) => { effects.push({ camp, id }); };
  const origMove = m.loop._updateEnemyMovement = function (dtSec) {
    for (const e of this.enemies) {
      if (!e.controlState.freeze) e.pathProgress += 0.1 * dtSec;
    }
  };
  f.snapshot.manager = m;
  f.api.state.snapshot = f.snapshot;
  f.api.state.cfg.randomFreeze = true;
  f.api.attachBattleLifecycle(m, f.snapshot);

  m.loop._updateEnemyMovement(0.5);
  // Entering enemy (< 0.5) is never frozen; in-lane enemy freezes via official fields and does not advance.
  assert.equal(entering.controlState.freeze, undefined);
  assert.ok(entering.pathProgress > 0.3);
  assert.equal(inLane.controlState.freeze, true);
  assert.equal(inLane.controlState.slow, undefined);
  assert.equal(inLane.slowRemainingMs, 0);
  assert.equal(inLane.freezeRemainingMs, 1800);
  assert.equal(inLane.pathProgress, 0.6);
  assert.deepEqual(effects, [{ camp: 4, id: 'secret-boss' }]);

  // Simulate official _updateControlTimers thawing the enemy -> enters 2.5s cooldown before next freeze.
  inLane.freezeRemainingMs = 0;
  inLane.controlState = { freeze: false };
  m.loop._updateEnemyMovement(1.0); // thaw detected -> starts 2.5s immunity, stays unfrozen and walks
  assert.equal(inLane.controlState.freeze, false);
  assert.ok(inLane.pathProgress > 0.6);

  m.loop._updateEnemyMovement(1.5); // 1.5s < 2.5s cooldown -> still immune
  assert.equal(inLane.controlState.freeze, false);

  m.loop._updateEnemyMovement(1.0); // cumulative 2.5s after thaw -> both inLane and now-entered enemy freeze
  assert.equal(inLane.controlState.freeze, true);
  assert.equal(entering.controlState.freeze, true);
  assert.equal(effects.length, 3);

  f.api.captureDiagnostic('freeze check');
  const diag = f.api.state.diagnostic;
  assert.equal(diag.engine.observed.randomFrozen, 3);
  assert.doesNotMatch(JSON.stringify(diag), /secret-boss|secret-enter/);

  // Toggling randomFreeze off cleanly thaws script-frozen enemies and restores original movement.
  f.api.state.cfg.randomFreeze = false;
  f.api.attachBattleLifecycle(m, f.snapshot);
  assert.equal(inLane.controlState.freeze, false);
  assert.equal(inLane.freezeRemainingMs, 0);
  assert.equal(entering.controlState.freeze, false);
  assert.equal(entering.freezeRemainingMs, 0);
  assert.equal(m.loop._updateEnemyMovement, origMove);
  f.api.detachBattleLifecycle();
});

test('optional thunderConvert upgrades 9 cards to Thunder LR with bond, sprite fallback, smart skill synergy and clean restore', () => {
  const f = thunderFixture(), { m } = f;
  // Give card 0 (native thunder) higher campVal1/2/3 and card 2 higher raw attack than LR floor.
  m.loop.cards[0].campVal1 = 1.4;
  m.loop.cards[0].campVal2 = 3;
  m.loop.cards[0].campVal3 = 0.25;
  m.loop.cards[2].attack = 50000;
  const permanentBefore = JSON.stringify(f.snapshot.data.game.panelInfo.cardList);

  // Simulate missing thunder sprite in _spawnForkProjectile and fallback to _spawnProjectile.
  m.enemies = new Map([['e1', { targetX: 100, centerY: 50 }]]);
  m.loop.pendingHits = new Map([['p1', { targetId: 'e1' }]]);
  m.skillEffects = [];
  m.projectiles = [];
  const origFork = m._spawnForkProjectile = function () { /* missing sprite -> does nothing */ };
  m._spawnProjectile = function (tower, targetId, projectileId) {
    this.projectiles.push({ tower, targetId, projectileId, style: 'thunder', isFork: false });
  };

  f.api.state.cfg.thunderConvert = true;
  f.api.state.cfg.attackMul = 5;
  f.api.state.cfg.attackSpeedMul = 2;
  f.api.attachBattleLifecycle(m, f.snapshot);

  // LR floor = 23000 * 5 = 115000; card 2 keeps higher native 50000 * 5 = 250000.
  assert.equal(m.loop.cards[1].camp, 1);
  assert.equal(m.loop.cards[1].level, 3);
  assert.equal(m.loop.cards[1].attack, 115000);
  assert.equal(m.loop.cards[1].attackSpeed, 1100);
  assert.equal(m.loop.cards[1].attrVal, 0.42);
  assert.equal(m.loop.cards[1].campVal1, 0.9);
  assert.equal(m.loop.cards[1].campVal2, 1);
  assert.equal(m.loop.cards[1].campVal3, 0);
  assert.equal(m.towers[1].camp, 1);
  assert.equal(m.towers[1].level, 3);
  // Native thunder higher stats and higher raw attack preserved.
  assert.equal(m.loop.cards[0].campVal1, 1.4);
  assert.equal(m.loop.cards[0].campVal2, 3);
  assert.equal(m.loop.cards[0].campVal3, 0.25);
  assert.equal(m.loop.cards[2].attack, 250000);
  // Redux permanent cards stay untouched.
  assert.equal(JSON.stringify(f.snapshot.data.game.panelInfo.cardList), permanentBefore);

  // Fork fallback upgrades spawned TDProjectile to thunder-fork.
  m._spawnForkProjectile(1, 3, 10, 20, 'e1', 'p1');
  assert.equal(m.projectiles.length, 1);
  assert.equal(m.projectiles[0].style, 'thunder-fork');
  assert.equal(m.projectiles[0].isFork, true);

  // Smart skill selection recognizes all-thunder lineup when thunderConvert is on.
  f.panel.cardList = Array.from({ length: 9 }, (_, i) => ({ cid: 'e' + i, camp: 2, attack: 1000 }));
  const pick = f.api.chooseBestSkill([
    { skillId: 2, targetCard: 2, effectValue: 120 }, // earth (no longer active in battle)
    { skillId: 6, effectValue: 1 }                   // thunder chain +1
  ], f.snapshot);
  assert.equal(pick.skill.skillId, 6);

  // Detaching restores every original card, tower and _spawnForkProjectile cleanly.
  f.api.detachBattleLifecycle();
  assert.equal(m.loop.cards[1].camp, 2);
  assert.equal(m.loop.cards[1].level, 2);
  assert.equal(m.loop.cards[1].attack, 100);
  assert.equal(m.loop.cards[1].attackSpeed, 6000);
  assert.equal(m.loop.cards[1].campVal1, 0.1);
  assert.equal(m.towers[1].camp, 2);
  assert.equal(m.towers[1].level, 2);
  assert.equal(m._spawnForkProjectile, origFork);
});

test('1042100 auto-downgrades active boosts to native attributes before recovery and respects autoDowngradeOnReject toggle', () => {
  const f = recoveryFixture();
  const tf = thunderFixture();
  f.snapshot.manager = tf.m;
  f.snapshot.data.http = tf.snapshot.data.http;
  f.panel.cardList = tf.snapshot.data.game.panelInfo.cardList;
  f.api.state.cfg.attackMul = 5;
  f.api.state.cfg.attackSpeedMul = 2;
  f.api.state.cfg.enemySlowMul = 3;
  f.api.state.cfg.randomFreeze = true;
  f.api.state.cfg.thunderConvert = true;
  f.api.state.cfg.autoDowngradeOnReject = true;
  f.api.attachBattleLifecycle(tf.m, f.snapshot);
  assert.equal(tf.m.loop.cards[1].attack, 115000);

  // Trigger 1042100 stageEnd rejection.
  f.reject();
  // Diagnostic captured boosted stats before restoration + recorded downgradedFrom.
  assert.equal(f.api.state.diagnostic.engine.cards[1].attack, 115000);
  assert.deepEqual(JSON.parse(JSON.stringify(f.api.state.diagnostic.downgradedFrom)), {
    attackMul: 5, attackSpeedMul: 2, enemySlowMul: 3, randomFreeze: true, thunderConvert: true
  });
  // Active boosts were auto-downgraded to pure native defaults and persisted.
  assert.equal(f.api.state.cfg.attackMul, 1);
  assert.equal(f.api.state.cfg.attackSpeedMul, 1);
  assert.equal(f.api.state.cfg.enemySlowMul, 1);
  assert.equal(f.api.state.cfg.randomFreeze, false);
  assert.equal(f.api.state.cfg.thunderConvert, false);
  assert.equal(f.api.hasActiveBoost(), false);
  assert.equal(tf.m.loop.cards[1].attack, 100);
  assert.equal(tf.m.loop.cards[1].camp, 2);
  assert.match(f.api.state.detail, /已自动降级为原属性/);

  // Complete recovery into home -> resumed run stays on pure native attributes.
  const close = f.modal();
  f.completeSync(0);
  f.advance(); f.process();
  assert.equal(close.clicks, 1);
  f.completeSync(0);
  f.advance(); f.snapshot.context.isGameActive = false;
  f.process();
  assert.equal(f.api.state.cfg.enabled, true);
  assert.equal(f.api.hasActiveBoost(), false);

  // When autoDowngradeOnReject is false, boosts remain configured after 1042100 (while rejected loop is still detached).
  const f2 = thunderFixture();
  f2.api.state.snapshot = f2.snapshot;
  f2.api.state.cfg.attackMul = 5;
  f2.api.state.cfg.enemySlowMul = 3;
  f2.api.state.cfg.randomFreeze = true;
  f2.api.state.cfg.autoDowngradeOnReject = false;
  f2.api.attachBattleLifecycle(f2.m, f2.snapshot);
  f2.api.endRequest(f2.api.beginRequest('stageEnd'), { error: 1042100, message: '游戏参与异常' }, 200);
  assert.equal(f2.api.state.cfg.enabled, false);
  assert.equal(f2.api.state.cfg.attackMul, 5);
  assert.equal(f2.api.state.cfg.enemySlowMul, 3);
  assert.equal(f2.api.state.cfg.randomFreeze, true);
  assert.equal(f2.api.state.diagnostic.downgradedFrom, undefined);
  assert.equal(f2.m.loop.cards[1].attack, 100);
});

test('autoRecoveryCount resets after sustained stage progress or normal battle completion, but not on quick re-rejections', () => {
  // Case 1: 10+ fast stages under 5 minutes does NOT reset quota -> second rejection pauses.
  const f1 = recoveryFixture();
  f1.reject();
  const close1 = f1.modal();
  f1.completeSync(0); f1.advance(); f1.process();
  f1.completeSync(0); f1.advance(); f1.process();
  assert.equal(f1.api.state.cfg.enabled, true);
  assert.equal(f1.api.state.autoRecoveryCount, 1);
  assert.ok(f1.api.state.lastAutoRecoveryAt > 0);
  for (let s = 1; s <= 12; s++) {
    f1.advance(10000); // 120s total < 5 min
    const tok = f1.api.beginRequest('stageEnd', JSON.stringify({ stage: s, result: 1 }));
    f1.api.endRequest(tok, { code: 0, data: { status: 12 } }, 200);
  }
  assert.equal(f1.api.state.autoRecoveryCount, 1);
  f1.panel.status = 11;
  f1.snapshot.context.isGameActive = true;
  f1.reject();
  const close2 = f1.modal();
  f1.completeSync(0); f1.advance(); f1.process();
  f1.completeSync(0); f1.advance(); f1.process();
  assert.equal(close2.clicks, 1);
  assert.equal(f1.api.state.diagnostic.clientRecovery.state, 'home');
  assert.equal(f1.api.state.cfg.enabled, false);
  assert.match(f1.api.state.detail, /恢复主页并暂停/);

  // Case 2: 10+ successful stageEnds AND >= 5 minutes elapsed -> resets quota so late-stage rejection auto-resumes.
  const f2 = recoveryFixture();
  f2.reject();
  f2.modal();
  f2.completeSync(0); f2.advance(); f2.process();
  f2.completeSync(0); f2.advance(); f2.process();
  assert.equal(f2.api.state.autoRecoveryCount, 1);
  for (let s = 1; s <= 10; s++) {
    f2.advance(35000); // 350s >= 300s
    const tok = f2.api.beginRequest('stageEnd', JSON.stringify({ stage: s, result: 1 }));
    f2.api.endRequest(tok, { code: 0, data: { status: 12 } }, 200);
  }
  assert.equal(f2.api.state.autoRecoveryCount, 0);
  assert.equal(f2.api.state.recoveryStableStages, 0);
  f2.panel.status = 11;
  f2.snapshot.context.isGameActive = true;
  f2.reject();
  f2.modal();
  f2.completeSync(0); f2.advance(); f2.process();
  f2.completeSync(0); f2.advance(); f2.process();
  assert.equal(f2.api.state.diagnostic.clientRecovery.state, 'resumed');
  assert.equal(f2.api.state.cfg.enabled, true);
  assert.equal(f2.api.state.autoRecoveryCount, 1);

  // Case 3: Normal battle completion (showResult) resets autoRecoveryCount immediately.
  const f3 = recoveryFixture();
  f3.reject();
  f3.modal();
  f3.completeSync(0); f3.advance(); f3.process();
  f3.completeSync(0); f3.advance(); f3.process();
  assert.equal(f3.api.state.autoRecoveryCount, 1);
  f3.panel.battleInfo = { battleId: 'round-after-recovery' };
  f3.snapshot.context.showResult = true;
  f3.advance();
  f3.run();
  assert.equal(f3.api.state.completed, 1);
  assert.equal(f3.api.state.autoRecoveryCount, 0);
});



test('stop-at-stage prevents a new battle once the finished one reached the cap', () => {
  const f = fixture(), start = f.element(f.api.SELECTORS.start);
  f.api.state.cfg.stopAtStage = 30;
  f.panel.stageInfo = { curStage: 30 };
  f.snapshot.context.isGameActive = true;
  f.run();
  assert.equal(f.api.state.reachedStage, 30);
  f.snapshot.context.isGameActive = false;
  f.panel.stageInfo = null;
  f.panel.status = 0;
  f.advance(); f.run();
  assert.equal(start.clicks, 0);
  assert.equal(f.api.state.phase, '已达止步关卡');
  // A different battle starts counting from zero again.
  f.panel.battleInfo.battleId = 'round2';
  f.advance(); f.run();
  assert.equal(start.clicks, 1);
  assert.equal(f.api.normalizeConfig({ stopAtStage: -5 }).stopAtStage, 0);
  assert.equal(f.api.normalizeConfig({ stopAtStage: 12.9 }).stopAtStage, 12);
});

test('stage settlements feed the session stats and the action log', () => {
  const f = fixture();
  f.api.endRequest(f.api.beginRequest('stageEnd', JSON.stringify({ stage: 7, result: 1 })), { error: 0 }, 200);
  f.api.endRequest(f.api.beginRequest('stageEnd', JSON.stringify({ stage: 8, result: 0 })), { error: 0 }, 200);
  assert.equal(f.api.state.stages, 1);
  assert.deepEqual(Array.from(f.api.state.log, entry => entry.text), ['第 7 关通过', '第 8 关失败']);
});

test('a transient tick failure retries twice before stopping the assist', () => {
  const f = fixture();
  Object.assign(f.sandbox.window, f.w, { top: f.sandbox.window });
  f.sandbox.document = f.doc;
  // 弹幕框查找每拍都会执行；模拟页面重建期间节点查询抛错。
  f.api.queueStartupMessage();
  f.doc.querySelector = () => ({});
  f.doc.querySelectorAll = () => { throw new Error('boom'); };
  f.api.tick();
  f.api.tick();
  assert.equal(f.api.state.cfg.enabled, true);
  assert.match(f.api.state.detail, /重试/);
  f.api.tick();
  assert.equal(f.api.state.cfg.enabled, false);
  assert.match(f.api.state.detail, /脚本接入异常：boom/);
});

function fakeNode(tag) {
  const classes = new Set();
  return {
    tagName: tag, nodeType: 1, style: {}, dataset: {}, children: [], hidden: false, isConnected: false, parentNode: null,
    classList: {
      add(name) { classes.add(name); },
      remove(name) { classes.delete(name); },
      toggle(name, on) { if (on) classes.add(name); else classes.delete(name); },
      contains(name) { return classes.has(name); }
    },
    appendChild(child) { child.parentNode = this; child.isConnected = true; this.children.push(child); return child; },
    remove() { this.isConnected = false; if (this.parentNode) this.parentNode.children = this.parentNode.children.filter(c => c !== this); this.parentNode = null; },
    attachShadow() { return fakeNode('#shadow'); },
    addEventListener() {},
    getBoundingClientRect() { return { left: 0, top: 0, width: 320, height: 200 }; },
    getElementById() { return this.byId ??= fakeNode('div'); },
    querySelector() { return fakeNode('select'); },
    querySelectorAll() { return []; }
  };
}

// 完整启动一次脚本（含宿主注册与面板挂载），用来验证 douyupro 这类宿主的嵌入路径。
function bootWithHost({ headless = false, config = null, slot = headless ? null : fakeNode('div') } = {}) {
  const body = fakeNode('body');
  const doc = { body, readyState: 'complete', createElement: tag => fakeNode(tag), addEventListener() {},
    querySelector() { return null; }, querySelectorAll() { return []; } };
  const win = { document: doc, location: { hostname: 'www.douyu.com', pathname: '/9046690' },
    addEventListener() {}, setInterval() { return 1; }, clearInterval() {} };
  win.top = win;
  const registered = [];
  const saved = [];
  const sandbox = {
    window: win, document: doc, URL, URLSearchParams, console: { warn() {} },
    __DYPLUS_HOST__: { version: 1, managed: true, pluginId: 'feiyuniang', headless,
      slot: () => slot, register: handle => registered.push(handle), report() {} },
    localStorage: { getItem(k) { return k === 'dyplus.feiyuniang.v1' && config ? JSON.stringify(config) : null; },
      setItem(k, v) { saved.push(JSON.parse(v)); } },
    setInterval() { return 1; }, clearInterval() {},
    Date: class extends Date { static now() { return 10000; } }
  };
  vm.runInNewContext(source, sandbox);
  return { slot, body, registered, saved, handle: registered[0] };
}

test('a host slot embeds the panel and the host handle starts and stops the assist', () => {
  const host = bootWithHost();
  assert.equal(host.registered.length, 1);
  assert.equal(host.slot.children.length, 1);
  assert.equal(host.slot.children[0].classList.contains('embedded'), true);
  assert.equal(host.body.children.length, 0);
  assert.equal(host.handle.version, '1.5.0');
  assert.equal(host.handle.getStatus().enabled, false);
  assert.equal(host.handle.setRun(true), true);
  assert.equal(host.handle.getStatus().enabled, true);
  assert.equal(host.saved.at(-1).enabled, true);
  assert.equal(host.handle.setRun(false), false);
  assert.equal(host.handle.getStatus().enabled, false);
  assert.equal(typeof host.handle.unmount, 'function');
});

test('a headless host worker runs automation without building a panel or queuing chat', () => {
  const host = bootWithHost({ headless: true, config: { enabled: true, startupMessage: true } });
  assert.equal(host.body.children.length, 0);
  assert.equal(host.handle.getStatus().enabled, true);
  // 已开启的旧配置在 worker 里不重复排队启动弹幕。
  assert.equal(host.saved.some(value => value.enabled === true), false);
});

test('a managed host without a slot keeps the panel off the page while automation keeps running', () => {
  const host = bootWithHost({ slot: null });
  assert.equal(host.body.children.length, 0);
  assert.equal(host.handle.getStatus().enabled, false);
  assert.equal(host.handle.setRun(true), true);
  assert.equal(host.body.children.length, 0);
});
