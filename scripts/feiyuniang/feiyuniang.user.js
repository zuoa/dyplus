// ==UserScript==
// @name         肥渔娘（FP特供）
// @namespace    dyplus.feiyuniang
// @version      1.5.0
// @author       dyplus
// @description  斗鱼「保卫鱼娘」辅助：原属性自动挑战、按阵容智能选技能、已解锁倍速切换、可选战力增强与 1042100 自动降级恢复、启动弹幕；支持嵌入 douyupro 面板。
// @match        *://*.douyu.com/*
// @match        *://douyu.com/*
// @run-at       document-start
// @grant        none
// ==/UserScript==

(function () {
  'use strict';

  // ==================== 1. Constants & Config ====================

  const VERSION = '1.5.0';
  // 宿主（dyplus-hub / douyupro）只提供挂载槽、状态上报和卸载；没有宿主时使用独立浮动面板。
  const DYPLUS_HOST = (typeof __DYPLUS_HOST__ !== 'undefined' && __DYPLUS_HOST__ && __DYPLUS_HOST__.version === 1)
    ? __DYPLUS_HOST__
    : null;
  let unmounted = false;
  let observerActive = true;
  let tickInterval = 0;
  let domReadyBound = false;
  let resizeBound = false;
  let lastHostSignalKey = '';
  let lastHostSignalAt = 0;
  let lastHostHeartbeatAt = 0;
  const observedRestores = [];

  function safe(fn, fallback = null) {
    try { return fn(); } catch (_) { return fallback; }
  }

  function hostSlot() {
    const node = safe(() => DYPLUS_HOST && typeof DYPLUS_HOST.slot === 'function' ? DYPLUS_HOST.slot() : null);
    return node && node.nodeType === 1 ? node : null;
  }

  // 宿主只让脚本跑自动化、不给面板时（活动页 worker），不建浮动面板也不发启动弹幕。
  function isHeadless() {
    return !!(DYPLUS_HOST && DYPLUS_HOST.headless);
  }

  function reportHost(type, reason, extra) {
    if (unmounted || !DYPLUS_HOST || typeof DYPLUS_HOST.report !== 'function') return;
    const now = Date.now();
    if (type === 'heartbeat') {
      if (now - lastHostHeartbeatAt < 4000) return;
      lastHostHeartbeatAt = now;
    } else {
      const key = type + '|' + (reason || '');
      if (key === lastHostSignalKey && now - lastHostSignalAt < 3000) return;
      lastHostSignalKey = key;
      lastHostSignalAt = now;
    }
    try {
      DYPLUS_HOST.report(Object.assign({ type, reason: reason || '' }, extra || {}));
    } catch (_) {}
  }
  const RECOVERY_RESET_STAGES = 10;
  const RECOVERY_RESET_MS = 5 * 60 * 1000;
  const REQUEST_TIMEOUT_MS = 45000;
  const TICK_MS = 500;
  const RETRY_NOTE = '脚本异常，正在重试：';
  const ACTIVITY = '/pages/vibe-lab-act202606-game';
  const CHAT_TEXT = '保卫鱼娘';
  const STORE_KEY = 'dyplus.feiyuniang.v1';
  const INSTANCE_KEY = '__dyplusFeiyuniang';
  const PANEL_POSITION_KEY = STORE_KEY + '.panel.position';
  const DIAGNOSTIC_KEY = STORE_KEY + '.last-diagnostic';
  const EXPECTED_BUNDLE = 'index-BAyY9UvZ.js';
  const SKILL_STRATEGIES = new Set(['smart', 'official']);
  const DEFAULTS = {
    enabled: false,
    autoRecover: true,
    autoDowngradeOnReject: true,
    autoStart: true,
    autoClaim: true,
    autoSkill: true,
    skillStrategy: 'smart',
    autoUnlockedSpeed: true,
    attackMul: 1,
    attackSpeedMul: 1,
    enemySlowMul: 1,
    randomFreeze: false,
    thunderConvert: false,
    startupMessage: true,
    freeOnly: true,
    maxBattles: 0,
    stopAtStage: 0
  };
  // 战力增强：全部默认关闭，只作用于本局引擎。kind 决定配置归一化、面板控件和状态标签。
  const BOOSTS = [
    { key: 'attackMul', kind: 'mul', label: '攻击倍率', tag: '攻', native: '原值', options: [1, 2, 3, 5, 10, 20] },
    { key: 'attackSpeedMul', kind: 'mul', label: '攻速倍率', tag: '速', native: '原值', options: [1, 2, 3, 5, 10, 20] },
    { key: 'enemySlowMul', kind: 'mul', label: '怪物减速倍率', tag: '减', native: '原速', options: [1, 2, 3, 5, 10] },
    { key: 'randomFreeze', kind: 'flag', label: '随机冰冻怪物', tag: '冰冻' },
    { key: 'thunderConvert', kind: 'flag', label: '九雷 LR 局内转换', tag: '九雷' }
  ];
  const NATIVE_BOOSTS = Object.freeze({
    attackMul: 1, attackSpeedMul: 1, enemySlowMul: 1, randomFreeze: false, thunderConvert: false
  });
  const SELECTORS = {
    error: '[class*="Error-module_modal-"]',
    reward: '[class*="TreasureResult-module_modal-"]',
    rewardClose: '[class*="TreasureResult-module_close-"]',
    result: '[class*="Result-module_modal-"]',
    resultButton: 'button[class*="Result-module_btn-"]',
    firstSkills: '[class*="Starter-module_skillsPanel-"]',
    firstSkillList: '[class*="Starter-module_skills-"]',
    firstSkillItem: '[class*="Starter-module_skill-"]',
    firstAuto: 'button[class*="Starter-module_auto-"]',
    finalSkills: '[class*="Starter-module_skillList-"]',
    finalStart: '[class*="Starter-module_footer-"] button',
    stageSkills: '[class*="SkillPanel-module_panel-"]',
    start: '[class*="ActionBar-module_challengeButton-"]',
    box: '#js-target-treasure button',
    week: 'button[data-claimable="true"]'
  };

  function clampMul(value) {
    const num = Number(value);
    return Number.isFinite(num) && num >= 1 ? Math.max(1, Math.min(20, Math.round(num))) : 1;
  }

  function clampCount(value) {
    return Math.max(0, Math.min(10000, Math.floor(Number(value) || 0)));
  }

  const isBoostOn = (boost, cfg) => boost.kind === 'mul' ? cfg[boost.key] > 1 : cfg[boost.key] === true;

  function hasActiveBoost(cfg = state.cfg) {
    return !!cfg && BOOSTS.some(boost => isBoostOn(boost, cfg));
  }

  function boostSettings(cfg = state.cfg) {
    return Object.fromEntries(BOOSTS.map(boost => [boost.key, cfg[boost.key]]));
  }

  function normalizeConfig(raw) {
    const cfg = { ...DEFAULTS };
    for (const key of Object.keys(DEFAULTS)) {
      if (typeof DEFAULTS[key] === 'boolean' && typeof raw?.[key] === 'boolean') cfg[key] = raw[key];
    }
    if (typeof raw?.skillStrategy === 'string' && SKILL_STRATEGIES.has(raw.skillStrategy)) {
      cfg.skillStrategy = raw.skillStrategy;
    }
    // 旧版兼容模式：强制回到原属性，不再保留任何增强。
    const native = raw?.compatibility === true;
    for (const boost of BOOSTS) {
      if (native) cfg[boost.key] = NATIVE_BOOSTS[boost.key];
      else if (boost.kind === 'mul') cfg[boost.key] = clampMul(raw?.[boost.key]);
      else if (raw?.[boost.key] === true) cfg[boost.key] = true;
    }
    cfg.maxBattles = clampCount(raw?.maxBattles);
    cfg.stopAtStage = clampCount(raw?.stopAtStage);
    return cfg;
  }

  const storedConfig = safe(() => JSON.parse(localStorage.getItem(STORE_KEY)));
  const state = {
    cfg: normalizeConfig(storedConfig),
    phase: '等待游戏', detail: '', completed: 0, lastCompletedId: null,
    // 本次运行统计：过关数、单局最高关卡、启动时间、异常次数和最近操作记录。
    stages: 0, reachedStage: 0, stageBattleId: '', startedAt: 0, tickErrors: 0, log: [],
    gameWindow: null, gameDocument: null, snapshot: null, hook: null, battleBaseline: null, pending: new Map(),
    gates: new Map(), readyAt: 0, lastAction: '', panel: null, changedBundle: false,
    battleEnd: null, lastLifecycleAt: 0,
    trace: [], diagnostic: safe(() => JSON.parse(localStorage.getItem(DIAGNOSTIC_KEY))),
    resync: null, recoveryJob: null, rejectedLoop: null,
    autoRecoveryCount: 0, lastAutoRecoveryAt: 0, recoveryStableStages: 0,
    chat: { queued: false, since: 0, status: '' },
    panelPosition: loadPanelPosition(), settingsOpen: false
  };

  function saveConfig() {
    safe(() => localStorage.setItem(STORE_KEY, JSON.stringify(state.cfg)));
  }

  function logEvent(text) {
    const now = new Date();
    const stamp = [now.getHours(), now.getMinutes(), now.getSeconds()].map(n => String(n).padStart(2, '0')).join(':');
    if (state.log.at(-1)?.text === text) return;
    state.log.push({ at: stamp, text });
    if (state.log.length > 40) state.log.shift();
  }

  function resetAutoRecoveryQuota() {
    state.autoRecoveryCount = 0;
    state.lastAutoRecoveryAt = 0;
    state.recoveryStableStages = 0;
  }

  function resetStats() {
    state.completed = 0;
    state.stages = 0;
    state.reachedStage = 0;
    state.startedAt = state.cfg.enabled ? Date.now() : 0;
    state.log = [];
  }

  function setEnabled(enabled, { startup = true } = {}) {
    const starting = enabled && !state.cfg.enabled;
    const panel = state.snapshot?.data?.game?.panelInfo;
    const doc = state.gameDocument;
    if (starting && (state.recoveryJob || (doc && one(doc, SELECTORS.error)) ||
        (state.rejectedLoop && Number(panel?.status) > 0))) {
      recoverGame();
      return;
    }
    state.cfg.enabled = !!enabled;
    state.gates.clear();
    state.readyAt = Date.now() + 1200;
    if (!enabled) detachBattleLifecycle();
    else if (!state.startedAt) state.startedAt = Date.now();
    if (starting && startup) {
      resetAutoRecoveryQuota();
      state.detail = '';
      queueStartupMessage();
    }
    if (!enabled) state.chat.queued = false;
    saveConfig();
    renderPanel();
  }

  function stop(reason) {
    safe(() => captureDiagnostic(reason));
    // 接口已拒绝时也暂停官方战斗，避免原引擎继续发送后续事件或结算。
    safe(() => state.snapshot?.context?.handlePause?.());
    state.rejectedLoop = state.snapshot?.manager?.loop || null;
    state.recoveryJob = null;
    state.phase = '已停止';
    state.detail = reason;
    state.battleEnd = null;
    logEvent('停止：' + reason);
    setEnabled(false);
    console.warn('[肥渔娘]', reason);
  }

  // ==================== 2. Window Discovery & Startup Chat ====================

  function isActivity(w) {
    return safe(() => /(^|\.)douyu\.com$/i.test(w.location.hostname) &&
      (w.location.pathname === ACTIVITY || w.location.pathname.startsWith(ACTIVITY + '/')), false);
  }

  function findGameWindow(w = window, depth = 0) {
    if (isActivity(w)) return w;
    if (depth >= 2) return null;
    for (const frame of safe(() => Array.from(w.document.querySelectorAll('iframe')), []).slice(0, 24)) {
      const found = safe(() => findGameWindow(frame.contentWindow, depth + 1));
      if (found) return found;
    }
    return null;
  }

  function queueStartupMessage() {
    state.chat = { queued: state.cfg.startupMessage, since: Date.now(),
      status: state.cfg.startupMessage ? '等待发送“' + CHAT_TEXT + '”' : '启动弹幕已关闭' };
  }

  function chatWindow(w) {
    const queue = [w, safe(() => w.top), safe(() => w.parent), safe(() => w.opener)];
    const seen = new Set();
    // 聊天区域也可能被放在同源子窗口，不能只检查活动页和 top。
    for (let i = 0; i < queue.length && i < 48; i++) {
      const candidate = queue[i];
      if (!candidate || seen.has(candidate)) continue;
      seen.add(candidate);
      if (safe(() => !!candidate.document.querySelector('.ChatSend'))) return candidate;
      for (const frame of safe(() => Array.from(candidate.document.querySelectorAll('iframe')), [])) {
        const child = safe(() => frame.contentWindow);
        if (child) queue.push(child);
      }
    }
    return null;
  }

  function chatControl(scope, selectors) {
    for (const selector of selectors) {
      const matches = Array.from(scope.querySelectorAll(selector));
      const shown = matches.filter(visible);
      if (shown.length === 1) return shown[0];
      // 活动遮住聊天栏时也可以通过已有节点发送，不要求聊天栏有布局尺寸。
      if (!shown.length && matches.length === 1) return matches[0];
    }
    return null;
  }

  function chatControls(doc) {
    const areas = Array.from(doc.querySelectorAll('.ChatSend'));
    const shown = areas.filter(visible);
    const area = shown.length === 1 ? shown[0] : areas.length === 1 ? areas[0] : null;
    if (!area) return null;
    const input = chatControl(area, [
      '.ChatSend-txt textarea, textarea.ChatSend-txt',
      'textarea',
      '.ChatSend-txt input',
      '.ChatSend-txt[contenteditable]:not([contenteditable="false"])',
      '.ChatSend-txt [contenteditable]:not([contenteditable="false"])'
    ]);
    const send = chatControl(area, ['.ChatSend-button', 'button[type="submit"], input[type="submit"]']);
    return input && send ? { input, send } : null;
  }

  function chatDisabled(el) {
    return !!el?.disabled || !!el?.readOnly || el?.getAttribute?.('aria-disabled') === 'true' ||
      /(?:^|[\s-])(?:disabled|disable)(?:[\s-]|$)/i.test(el?.className || '');
  }

  function chatReady(send) {
    // 直播间的旧 React 使用 EventHandlers，新版使用 Props；初始占位按钮还没有事件。
    return typeof send?.onclick === 'function' || Object.keys(send || {}).some(key =>
      (key.startsWith('__reactProps$') || key.startsWith('__reactEventHandlers$')) &&
      typeof send[key]?.onClick === 'function');
  }

  function tryStartupMessage(w = window) {
    if (!state.cfg.enabled || !state.chat.queued) return;
    if (!state.cfg.startupMessage) { state.chat.queued = false; state.chat.status = '启动弹幕已关闭'; return; }
    if (state.chat.prepared) {
      const { input, send } = state.chat.prepared;
      state.chat.queued = false;
      const current = input.matches('textarea,input') ? input.value : input.textContent;
      if (current !== CHAT_TEXT || input.isConnected === false || send.isConnected === false ||
          chatDisabled(input) || chatDisabled(send) || !chatReady(send)) {
        state.chat.status = '弹幕框状态已变化，未发送';
        return;
      }
      try { send.click(); state.chat.status = '已提交弹幕：' + CHAT_TEXT; }
      catch (_) { state.chat.status = '弹幕提交失败，请手动发送'; }
      return;
    }
    const room = chatWindow(w);
    const controls = room && chatControls(room.document);
    if (!controls || room.document.readyState === 'loading' || chatDisabled(controls.input) ||
        chatDisabled(controls.send) || !chatReady(controls.send)) {
      if (Date.now() - state.chat.since > 30000) {
        state.chat.queued = false;
        state.chat.status = room ? '弹幕输入尚不可用，请检查登录或发送限制' : '独立活动页没有弹幕框，请在直播间启动';
      }
      return;
    }
    const { input, send } = controls;
    const current = input.matches('textarea,input') ? input.value : input.textContent;
    if (current?.trim()) {
      state.chat.queued = false;
      state.chat.status = '弹幕框已有草稿，未覆盖或发送';
      return;
    }
    // 使用直播间现有输入框与发送按钮，沿用登录态、限速和游戏触发逻辑。
    try {
      if (input.matches('textarea,input')) {
        const proto = input.tagName === 'TEXTAREA' ? room.HTMLTextAreaElement.prototype : room.HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(proto, 'value').set.call(input, CHAT_TEXT);
      } else input.textContent = CHAT_TEXT;
      const InputEvent = room.InputEvent || room.Event;
      input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: CHAT_TEXT }));
      // 下一拍再点发送，让 React 的输入状态先提交。
      state.chat.prepared = { input, send };
      state.chat.status = '准备发送弹幕：' + CHAT_TEXT;
    } catch (_) {
      state.chat.queued = false;
      state.chat.status = '弹幕提交失败，请手动发送';
    }
  }

  // ==================== 3. React Fiber & Game Inspection ====================

  // Root.current 指向已提交的 React 树；不要用缓存的旧 fiber 或改写应用源码。
  function getReactRoot(doc) {
    const root = doc.getElementById('root');
    if (!root) return null;
    const key = Object.keys(root).find(k => k.startsWith('__reactContainer$'));
    if (key) return root[key]?.stateNode?.current || root[key];
    const node = doc.getElementById('js-game-root') || root.firstElementChild;
    const fiberKey = node && Object.keys(node).find(k => k.startsWith('__reactFiber$'));
    let fiber = fiberKey ? node[fiberKey] : null;
    for (let i = 0; fiber?.return && i < 100; i++) fiber = fiber.return;
    return fiber?.stateNode?.current || fiber;
  }

  function isBattleManager(value) {
    const loop = value?.loop;
    return !!loop && typeof value.getReconciledReport === 'function' &&
      Array.isArray(loop.cards) && typeof loop.coreHp === 'number' &&
      typeof loop._computeBaseDamage === 'function' && typeof loop._dealDamage === 'function';
  }

  function inspectGame(doc) {
    const result = { context: null, manager: null, store: null, data: null, modals: [] };
    const root = getReactRoot(doc);
    const stack = root ? [root] : [];
    const visited = new Set();
    while (stack.length && visited.size < 6000) {
      const fiber = stack.pop();
      if (!fiber || visited.has(fiber)) continue;
      visited.add(fiber);
      const props = fiber.memoizedProps;
      const value = props?.value;
      if (value?.canvasRef && typeof value.handleSkillChosen === 'function' &&
          typeof value.dismissResult === 'function') result.context = value;
      if (props?.store && typeof props.store.getState === 'function') result.store = props.store;
      if (props?.visible === true && typeof props.className === 'string') result.modals.push(props.className);
      // useBattleEngine 的 managerRef 属于 GameEngineProvider 的 hooks 链。
      if (typeof fiber.type === 'function') {
        let hook = fiber.memoizedState;
        for (let i = 0; hook && i < 350; i++, hook = hook.next) {
          if (isBattleManager(hook.memoizedState?.current)) result.manager = hook.memoizedState.current;
        }
      }
      if (fiber.sibling) stack.push(fiber.sibling);
      if (fiber.child) stack.push(fiber.child);
    }
    result.data = safe(() => result.store?.getState());
    return result;
  }

  // ==================== 4. Battle Lifecycle & Optional Boost Hooks ====================

  function readThunderLrConfig(snapshot) {
    const gc = snapshot?.data?.http?.gameConfig;
    if (!gc) return null;
    const list = Array.isArray(gc.game_card) ? gc.game_card :
      (gc.game_card_map && typeof gc.game_card_map === 'object' ? Object.values(gc.game_card_map) : []);
    const lr = list.find(c => Number(c?.cardCamp) === 1 && Number(c?.clv) === 7);
    if (!lr) return null;
    const attMax = Number(lr.attMax);
    const attSpeedMin = Number(lr.attSpeedMin);
    const campMax = Number(lr.campMax);
    if (!(attMax > 0) || !(attSpeedMin > 0)) return null;
    const campCfg = gc.game_camp || {};
    const baseCfg = gc.game_config?.baseConfig || {};
    return {
      id: Number(lr.id) || 31,
      attMax,
      attSpeedMin,
      forkRate: Number.isFinite(campMax) && campMax > 0 ? campMax / 100 : 0.42,
      thunderAttackPercent: Number(campCfg.thunderAttackPercent) || 50,
      bondNum: Number(baseCfg.bondNum) || 3,
      bondInitial: Number(campCfg.thunderBondInitial) || 20,
      bondExtra: Number(campCfg.thunderBondExtra) || 10
    };
  }

  function getBattleBaseline(snapshot) {
    const battleId = snapshot?.data?.game?.panelInfo?.battleInfo?.battleId ?? '';
    if (!state.battleBaseline || state.battleBaseline.battleId !== battleId) {
      state.battleBaseline = { battleId, cards: new Map() };
    }
    return state.battleBaseline.cards;
  }

  const ENEMY_TARGETABLE_PROGRESS_MIN = 0.5;
  const FREEZE_RATE_PER_SEC = 0.25;
  const FREEZE_MIN_MS = 1800;
  const FREEZE_MAX_MS = 3000;
  const FREEZE_COOLDOWN_MS = 2500;

  // 包装实例方法并登记还原；还原时只在仍是包装函数时写回，避免覆盖官方之后的替换。
  function wrapMethod(owner, key, makeWrapper, restores) {
    const original = owner?.[key];
    if (typeof original !== 'function') return false;
    const wrapped = makeWrapper(original);
    owner[key] = wrapped;
    restores.push(() => { if (owner[key] === wrapped) owner[key] = original; });
    return true;
  }

  // 包装数值属性：读取时按 compute 换算，写入时只保存官方原值；还原后仍是可写数据属性。
  function wrapNumber(owner, key, compute, restores) {
    const value = Number(owner[key]);
    if (!Number.isFinite(value)) return;
    const desc = Object.getOwnPropertyDescriptor(owner, key);
    let raw = value;
    Object.defineProperty(owner, key, {
      configurable: true,
      enumerable: desc?.enumerable ?? true,
      get() { return compute(raw); },
      set(next) { const num = Number(next); if (Number.isFinite(num)) raw = num; }
    });
    restores.push(() => {
      delete owner[key];
      if (desc && 'value' in desc) Object.defineProperty(owner, key, { ...desc, value: raw });
      else owner[key] = raw;
    });
  }

  function wrapEnemyControl(manager, loop, metrics, restores) {
    if (!(state.cfg.enemySlowMul > 1 || state.cfg.randomFreeze)) return;
    if (typeof loop._updateEnemyMovement !== 'function') return;
    const origMove = loop._updateEnemyMovement;
    let elapsedMs = 0;
    const freezeImmuneUntil = new WeakMap();
    const frozenByScript = new Set();

    const wrappedMove = function (dtSec, ...rest) {
      const dt = Number.isFinite(Number(dtSec)) && Number(dtSec) > 0 ? Number(dtSec) : 0;
      elapsedMs += dt * 1000;
      const enemies = Array.isArray(this.enemies) ? this.enemies : null;

      // 随机冰冻：仅对已进入可攻击区、未冻结且不在解冻冷却内的怪物触发，走官方 freezeRemainingMs / controlState.freeze 路径。
      if (state.cfg.enabled && state.cfg.randomFreeze && enemies && dt > 0) {
        const prob = 1 - Math.exp(-FREEZE_RATE_PER_SEC * dt);
        for (const enemy of enemies) {
          if (!enemy) continue;
          const isFrozen = !!(enemy.controlState?.freeze || Number(enemy.freezeRemainingMs) > 0);
          if (frozenByScript.has(enemy) && !isFrozen) {
            frozenByScript.delete(enemy);
            freezeImmuneUntil.set(enemy, elapsedMs + FREEZE_COOLDOWN_MS);
          }
          if (isFrozen) continue;
          const progress = Number(enemy.pathProgress);
          if (!(progress >= ENEMY_TARGETABLE_PROGRESS_MIN) || progress >= 1) continue;
          if (elapsedMs < (freezeImmuneUntil.get(enemy) || 0)) continue;
          if (Math.random() < prob) {
            const durationMs = FREEZE_MIN_MS + Math.random() * (FREEZE_MAX_MS - FREEZE_MIN_MS);
            enemy.freezeRemainingMs = Math.max(Number(enemy.freezeRemainingMs) || 0, durationMs);
            enemy.controlState = { ...(enemy.controlState || {}), freeze: true, slow: undefined };
            enemy.slowRemainingMs = 0;
            frozenByScript.add(enemy);
            if (metrics) metrics.frozenCount = (metrics.frozenCount || 0) + 1;
            if (enemy.id != null) safe(() => manager?._spawnSkillEffect?.(4, enemy.id));
          }
        }
      }

      const slowDiv = state.cfg.enabled && state.cfg.enemySlowMul > 1 ? state.cfg.enemySlowMul : 1;
      const before = slowDiv > 1 && enemies ? new Map() : null;
      if (before) {
        for (const enemy of enemies) {
          if (enemy && Number.isFinite(Number(enemy.pathProgress))) before.set(enemy, Number(enemy.pathProgress));
        }
      }

      const ret = origMove.apply(this, [dtSec, ...rest]);

      // 怪物减速：进场动画（< 0.5）保持原速，进入可攻击区后按倍率降低移动增量，与官方土系减速自然叠加。
      if (before && enemies) {
        for (const enemy of enemies) {
          if (!enemy || enemy.controlState?.freeze) continue;
          const prev = before.get(enemy);
          const after = Number(enemy.pathProgress);
          if (!Number.isFinite(prev) || !Number.isFinite(after) || after <= prev) continue;
          if (prev >= ENEMY_TARGETABLE_PROGRESS_MIN) {
            enemy.pathProgress = Math.min(1, prev + (after - prev) / slowDiv);
          } else if (after > ENEMY_TARGETABLE_PROGRESS_MIN) {
            enemy.pathProgress = Math.min(1, ENEMY_TARGETABLE_PROGRESS_MIN +
              (after - ENEMY_TARGETABLE_PROGRESS_MIN) / slowDiv);
          }
        }
      }
      return ret;
    };

    loop._updateEnemyMovement = wrappedMove;
    restores.push(() => {
      if (loop._updateEnemyMovement === wrappedMove) loop._updateEnemyMovement = origMove;
      for (const enemy of frozenByScript) {
        if (enemy?.controlState?.freeze) {
          enemy.freezeRemainingMs = 0;
          enemy.controlState = { ...(enemy.controlState || {}), freeze: false };
        }
      }
      frozenByScript.clear();
    });
  }

  function wrapCardBoosts(manager, loop, lrConfig, snapshot, restores) {
    const useThunder = state.cfg.thunderConvert && !!lrConfig;
    const needAttack = state.cfg.attackMul > 1 || useThunder;
    const needSpeed = state.cfg.attackSpeedMul > 1 || useThunder;
    if (!needAttack && !needSpeed && !useThunder) return;

    const count = loop.cards.length;
    const bondBonusPct = useThunder && count >= lrConfig.bondNum ?
      lrConfig.bondInitial + Math.max(0, count - lrConfig.bondNum) * lrConfig.bondExtra : 0;
    const forkDamageMul = useThunder ? (lrConfig.thunderAttackPercent / 100) * (1 + bondBonusPct / 100) : 0;
    const floorAttack = useThunder ? Math.floor(lrConfig.attMax / 10) * 10 : 0;
    const lrFastMs = useThunder ? Math.round(lrConfig.attSpeedMin * 1000) : 0;
    const baseline = getBattleBaseline(snapshot);

    for (let i = 0; i < loop.cards.length; i++) {
      const card = loop.cards[i];
      if (!card) continue;
      const key = card.cardInstanceId != null ? String(card.cardInstanceId) : 'slot:' + (card.slotIndex ?? i);
      if (!baseline.has(key)) {
        baseline.set(key, {
          attack: Number.isFinite(Number(card.attack)) ? Number(card.attack) : 0,
          attackSpeed: Number.isFinite(Number(card.attackSpeed)) ? Number(card.attackSpeed) : 0
        });
      }
      const base = baseline.get(key);

      if (useThunder) {
        const fields = ['camp', 'level', 'attrVal', 'campVal1', 'campVal2', 'campVal3'];
        const saved = fields.map(f => [f, Object.hasOwn(card, f), card[f]]);
        const isNativeThunder = Number(card.camp) === 1;
        card.camp = 1;
        card.level = Math.max(3, Number(card.level) || 1);
        card.attrVal = isNativeThunder ? Math.max(Number(card.attrVal) || 0, lrConfig.forkRate) : lrConfig.forkRate;
        card.campVal1 = isNativeThunder ? Math.max(Number(card.campVal1) || 0, forkDamageMul) : forkDamageMul;
        card.campVal2 = isNativeThunder ? Math.max(1, Math.round(Number(card.campVal2) || 1)) : 1;
        card.campVal3 = isNativeThunder ? Math.max(0, Number(card.campVal3) || 0) : 0;
        restores.push(() => {
          for (const [f, existed, val] of saved) {
            if (existed) card[f] = val;
            else delete card[f];
          }
        });
        const tower = Array.isArray(manager.towers) ? manager.towers[i] : null;
        if (tower) {
          const origCamp = tower.camp, origLevel = tower.level;
          tower.camp = 1;
          tower.level = Math.max(3, Number(origLevel) || 1);
          restores.push(() => { tower.camp = origCamp; tower.level = origLevel; });
        }
      }

      if (needAttack) wrapNumber(card, 'attack', raw => {
        if (!state.cfg.enabled) return raw;
        const boosted = useThunder ? Math.max(raw, floorAttack + Math.max(0, raw - base.attack)) : raw;
        return boosted * state.cfg.attackMul;
      }, restores);

      if (needSpeed) wrapNumber(card, 'attackSpeed', raw => {
        if (!state.cfg.enabled) return raw;
        const ratio = base.attackSpeed > 0 ? raw / base.attackSpeed : 1;
        return (useThunder ? Math.min(raw, lrFastMs * ratio) : raw) / state.cfg.attackSpeedMul;
      }, restores);
    }

    if (needSpeed && Array.isArray(loop.cardCooldowns)) {
      for (let i = 0; i < loop.cards.length; i++) {
        const intervalSec = Math.max(0.2, (Number(loop.cards[i]?.attackSpeed) || 0) / 1000);
        if (Number.isFinite(loop.cardCooldowns[i]) && loop.cardCooldowns[i] > intervalSec) {
          loop.cardCooldowns[i] = intervalSec;
        }
      }
    }

    // 原阵容无雷卡时可能缺少雷系分叉贴图，用官方备用弹道保证 pendingHit 正常到达确认。
    wrapMethod(manager, '_spawnForkProjectile', original => function (camp, level, fromX, fromY, targetId, projectileId) {
      const beforeEffects = Array.isArray(this.skillEffects) ? this.skillEffects.length : 0;
      const beforeProjs = Array.isArray(this.projectiles) ? this.projectiles.length : 0;
      const ret = original.apply(this, arguments);
      const afterEffects = Array.isArray(this.skillEffects) ? this.skillEffects.length : 0;
      const afterProjs = Array.isArray(this.projectiles) ? this.projectiles.length : 0;
      if (afterEffects === beforeEffects && afterProjs === beforeProjs &&
          this.enemies?.get?.(targetId) && this.loop?.pendingHits?.has?.(projectileId) &&
          typeof this._spawnProjectile === 'function') {
        this._spawnProjectile({ camp, level, container: { x: fromX, y: fromY } }, targetId, projectileId);
        const spawned = Array.isArray(this.projectiles) && this.projectiles.length > afterProjs ?
          this.projectiles[this.projectiles.length - 1] : null;
        if (spawned) { spawned.style = 'thunder-fork'; spawned.isFork = true; }
      }
      return ret;
    }, restores);
  }

  function detachBattleBoosts() {
    if (!state.hook?.boostRestores?.length) return;
    for (const restore of state.hook.boostRestores.reverse()) safe(restore);
    state.hook.boostRestores = [];
    state.hook.boostSig = '';
  }

  function boostSignature(cfg, lrConfig) {
    return BOOSTS.map(boost => {
      if (boost.key === 'thunderConvert') return lrConfig ? lrConfig.id : 0;
      return boost.kind === 'mul' ? cfg[boost.key] : Number(cfg[boost.key]);
    }).join(':');
  }

  function syncBattleBoosts(manager, snapshot) {
    if (!state.hook) return;
    const lrConfig = state.cfg.thunderConvert ? readThunderLrConfig(snapshot) : null;
    const sig = boostSignature(state.cfg, lrConfig);
    if (state.hook.boostSig === sig) return;
    detachBattleBoosts();
    state.hook.boostSig = sig;
    if (sig === boostSignature(NATIVE_BOOSTS, null)) return;
    const restores = [];
    wrapEnemyControl(manager, manager.loop, state.hook.metrics, restores);
    wrapCardBoosts(manager, manager.loop, lrConfig, snapshot, restores);
    state.hook.boostRestores = restores;
  }

  function wrapBattleEnd(loop) {
    wrapMethod(loop.callbacks, 'onBattleEnded', original => {
      let queued = false;
      return function (...args) {
        if (!state.cfg.enabled) return original.apply(this, args);
        if (queued) return;
        queued = true;
        // 官方结束回调会清空尚未发送的事件队列，等队列排完再交还回调。
        state.battleEnd = { loop, original, receiver: this, args, since: Date.now(), quietAt: Date.now() };
      };
    }, state.hook.restores);
  }

  function waitForStageEntry(loop) {
    wrapMethod(loop, 'tick', original => function (...args) {
      if (state.cfg.enabled && Array.from(state.pending.values()).some(request =>
        request.action === 'stageStart' || request.action === 'nextStage')) {
        // 选技能会先清空技能面板；canStart 此时已成立，但服务端还没确认进入关卡。
        this.needsTimeReset = true;
        return;
      }
      return original.apply(this, args);
    }, state.hook.restores);
  }

  function trackBattleEvents(loop) {
    const metrics = state.hook.metrics;
    const wrap = (key, track) => wrapMethod(loop.callbacks, key, original =>
      function (...args) { track(...args); return original.apply(this, args); }, state.hook.restores);
    wrap('onEnemyDamaged', (_, damage) => {
      if (Number.isFinite(damage)) metrics.damage += damage;
    });
    wrap('onEnemyDefeated', (id, phase) => {
      if (!Object.hasOwn(metrics.defeated, phase) || metrics.defeatedIds.has(id)) return;
      metrics.defeatedIds.add(id);
      metrics.defeated[phase]++;
      if (phase === 'boss') metrics.bossDefeatedAt = Date.now();
    });
  }

  function flushBattleEnd(manager) {
    const end = state.battleEnd;
    if (!end) return;
    if (!manager || manager.loop !== end.loop) { state.battleEnd = null; return; }
    if (state.pending.size) {
      end.quietAt = Date.now();
      return;
    }
    // 给官方队列留一拍发送后续事件，也避开官方 3 秒切关节流。
    if (Date.now() - end.quietAt < 1000 || Date.now() - state.lastLifecycleAt < 3500) return;
    state.battleEnd = null;
    state.readyAt = Date.now() + 1500;
    end.original.apply(end.receiver, end.args);
  }

  function detachBattleLifecycle() {
    if (!state.hook) return;
    detachBattleBoosts();
    for (const restore of state.hook.restores.reverse()) safe(restore);
    state.hook = null;
  }

  function attachBattleLifecycle(manager, snapshot = state.snapshot) {
    if (!state.cfg.enabled || !manager) { detachBattleLifecycle(); return; }
    const loop = manager.loop;
    // 被拒绝的旧引擎不能重新接入或再次结算；等官方开局建立新引擎。
    if (loop === state.rejectedLoop) { detachBattleLifecycle(); return; }
    if (state.hook?.loop !== loop) {
      detachBattleLifecycle();
      state.hook = { loop, restores: [], boostRestores: [], boostSig: '',
        metrics: { since: Date.now(), initialDamage: safe(() => manager.getTotalDamage()), damage: 0,
          defeated: { mob: 0, 'mini-boss': 0, boss: 0 }, defeatedIds: new Set(), frozenCount: 0 } };
      waitForStageEntry(loop);
      trackBattleEvents(loop);
      wrapBattleEnd(loop);
    }
    syncBattleBoosts(manager, snapshot);
  }

  // ==================== 5. Network Observer, Diagnostics & Recovery ====================

  function gameApiPath(w, input) {
    const url = safe(() => new URL(typeof input === 'string' ? input : input?.url, w.location.href));
    const game = url?.pathname.match(/\/actgame\/game\/([A-Za-z]+)$/)?.[1];
    if (game) return game;
    const task = url?.pathname.match(/\/actgame\/userTask\/(receiveBox|receiveAward)$/)?.[1];
    return task ? 'userTask:' + task : '';
  }

  function requestFacts(body) {
    const parsed = safe(() => {
      if (typeof body === 'string') {
        const json = safe(() => JSON.parse(body));
        return json && typeof json === 'object' ? json : Object.fromEntries(new URLSearchParams(body));
      }
      if (typeof body?.entries === 'function') return Object.fromEntries(body.entries());
      return body || {};
    }, {});
    const facts = {};
    for (const key of ['stage', 'logId', 'eventType', 'result', 'curHp', 'timestamp']) {
      const value = parsed[key];
      if (value !== undefined && value !== null && value !== '' && Number.isFinite(Number(value))) facts[key] = Number(value);
    }
    const logs = safe(() => typeof parsed.logIdList === 'string' ? JSON.parse(parsed.logIdList) : parsed.logIdList);
    if (Array.isArray(logs)) facts.logIdList = logs.filter(id => Number.isFinite(Number(id))).map(Number).slice(0, 1000);
    const stat = safe(() => typeof parsed.stat === 'string' ? JSON.parse(parsed.stat) : parsed.stat);
    if (stat && typeof stat === 'object') {
      facts.stat = {};
      for (const key of ['totalDmg', 'skillDmg', 'invalidDmg']) {
        if (Number.isFinite(Number(stat[key]))) facts.stat[key] = Number(stat[key]);
      }
      if (stat.cardDmg && typeof stat.cardDmg === 'object') {
        const values = Object.values(stat.cardDmg).filter(v => Number.isFinite(Number(v))).map(Number);
        facts.stat.cardCount = values.length;
        facts.stat.cardDmg = values.reduce((sum, value) => sum + value, 0);
        facts.stat.cardDmgValues = values.slice(0, 100);
      }
    }
    // 只保留数值白名单，不记录请求原文、用户 ID、battleToken、sign 或请求头。
    return facts;
  }

  function stageFacts(stage) {
    if (!stage) return null;
    const result = { stage: stage.curStage, startTime: stage.startTime, curHp: stage.curHp, totalHp: 0 };
    for (const [key, source] of [['mob', 'monsterList'], ['miniBoss', 'mbossList'], ['boss', 'bossList']]) {
      const entries = (Array.isArray(stage[source]) ? stage[source] : []).map(item => ({
        hp: Number(item.hp), num: Number(item.num)
      })).filter(item => Number.isFinite(item.hp) && Number.isFinite(item.num));
      const count = entries.reduce((sum, item) => sum + item.num, 0);
      const hp = entries.reduce((sum, item) => sum + Math.round(item.hp) * item.num, 0);
      result[key] = { count, hp, entries };
      result.totalHp += hp;
    }
    return result;
  }

  function saveDiagnostic() {
    safe(() => localStorage.setItem(DIAGNOSTIC_KEY, JSON.stringify(state.diagnostic)));
  }

  function captureDiagnostic(reason) {
    const manager = state.snapshot?.manager;
    const loop = manager?.loop;
    const report = safe(() => manager?.getReconciledReport());
    const panel = state.snapshot?.data?.game?.panelInfo;
    const cardDamage = safe(() => manager?.getCardTotalDmg(), {});
    const metrics = state.hook?.loop === loop ? state.hook.metrics : null;
    state.diagnostic = {
      version: VERSION, capturedAt: Date.now(), reason,
      settings: {
        autoRecover: state.cfg.autoRecover,
        autoDowngradeOnReject: state.cfg.autoDowngradeOnReject,
        skillStrategy: state.cfg.skillStrategy,
        autoUnlockedSpeed: state.cfg.autoUnlockedSpeed,
        ...boostSettings()
      },
      stage: panel?.stageInfo?.curStage ?? null,
      serverStage: stageFacts(panel?.stageInfo),
      engine: loop ? { coreHp: loop.coreHp, serverHp: panel?.stageInfo?.curHp,
        totalSpawnedHp: loop.totalSpawnedHp, remainingEnemies: loop.enemies?.length,
        pendingSpawns: loop.pendingSpawnQueue?.length,
        pendingHits: loop.pendingHits?.size, rawTotalDmg: safe(() => manager?.getTotalDamage()),
        speedMultiplier: state.snapshot?.context?.state?.speedMultiplier,
        observed: metrics ? {
          since: metrics.since, initialDamage: metrics.initialDamage,
          damage: metrics.damage, defeated: { ...metrics.defeated }, bossDefeatedAt: metrics.bossDefeatedAt,
          ...(state.cfg.randomFreeze || metrics.frozenCount ? { randomFrozen: metrics.frozenCount } : {})
        } : null,
        cards: loop.cards.map(card => {
          const source = panel?.cardList?.find(item => String(item.cid) === card.cardInstanceId);
          return { slot: card.slotIndex, camp: card.camp, attack: card.attack, interval: card.attackSpeed,
            bulletLevel: card.level, attrVal: card.attrVal,
            forkDamageMul: card.campVal1, forkCount: card.campVal2, extraForkRate: card.campVal3,
            damage: cardDamage?.[card.cardInstanceId],
            sourceCamp: source?.camp, sourceAttack: source?.attack, sourceInterval: source?.interval };
        }),
        report: report ? requestFacts({ stat: { totalDmg: report.totalDamage, cardDmg: report.cardTotalDmg,
          skillDmg: report.skillDmg, invalidDmg: report.invalidDmg } }).stat : null } : null,
      requests: state.trace.map(entry => ({ ...entry }))
    };
    state.resync = null;
    saveDiagnostic();
  }

  function syncGameState() {
    const ctx = state.snapshot?.context;
    if (!state.diagnostic || state.resync || typeof ctx?.refreshBattleInfo !== 'function') return;
    state.resync = { diagnostic: state.diagnostic, since: Date.now(), token: null };
    state.diagnostic.recovery = { state: 'pending', since: Date.now() };
    saveDiagnostic();
    renderPanel();
    try { ctx.refreshBattleInfo(); }
    catch (_) { finishStateSync(null, null); }
  }

  function finishStateSync(response, status, timeout = false) {
    const sync = state.resync;
    if (!sync) return;
    if (timeout && sync.token) state.pending.delete(sync.token);
    state.resync = null;
    if (state.diagnostic !== sync.diagnostic) return;
    const code = response?.error ?? response?.code;
    const ok = status >= 200 && status < 300 && code != null && String(code) === '0' && response?.data;
    const data = ok ? response.data : null;
    state.diagnostic.recovery = { state: timeout ? 'timeout' : ok ? 'confirmed' : 'failed',
      since: sync.since, elapsedMs: Date.now() - sync.since, httpStatus: status, code: code ?? null,
      server: data ? { status: data.status, stage: data.stageInfo?.curStage,
        curHp: data.stageInfo?.curHp, maxStage: data.userInfo?.maxStage,
        stageInfo: stageFacts(data.stageInfo) } : null };
    state.diagnostic.requests = state.trace.map(entry => ({ ...entry }));
    const job = state.recoveryJob;
    if (job?.diagnostic === state.diagnostic) {
      if (!ok || Number(data.status) !== 0 || data.status == null) {
        failRecovery(ok ? '服务端仍有对局，已保留现场，未重开' :
          timeout ? '状态查询超时，未重开，可点击恢复重试' : '状态查询失败，未重开，可点击恢复重试');
      } else {
        job.phase = job.phase === 'home' ? 'ready' : 'dismiss';
        state.readyAt = Date.now() + 1000;
        recordClientRecovery(job.phase === 'ready' ? 'waiting-home' : 'closing-error');
      }
    }
    saveDiagnostic();
    renderPanel();
  }

  function recordClientRecovery(status, message = '') {
    if (!state.recoveryJob || state.recoveryJob.diagnostic !== state.diagnostic) return;
    state.diagnostic.clientRecovery = { state: status, since: state.recoveryJob.since, message };
    saveDiagnostic();
  }

  function failRecovery(message) {
    recordClientRecovery('stopped', message);
    state.recoveryJob = null;
    state.phase = '已停止';
    state.detail = (state.diagnostic?.reason || '游戏异常') + '；' + message;
  }

  function cancelRecovery() {
    recordClientRecovery('cancelled', '用户取消恢复');
    state.recoveryJob = null;
    setEnabled(false);
    state.phase = '已暂停';
    state.detail = '已取消恢复，可点击“恢复游戏”重试';
    renderPanel();
  }

  function recoverGame({ resume = true, automatic = false } = {}) {
    if (state.recoveryJob || !state.diagnostic) return;
    const ctx = state.snapshot?.context;
    if (typeof ctx?.refreshBattleInfo !== 'function' || typeof ctx?.dismissResult !== 'function') {
      state.detail = '等待游戏接入后再恢复';
      renderPanel();
      return;
    }
    setEnabled(false);
    state.recoveryJob = { diagnostic: state.diagnostic, since: Date.now(), phase: 'sync', resume, automatic };
    state.phase = '正在恢复';
    const downgradedNote = state.diagnostic.downgradedFrom ? '已自动降级为原属性，' : '';
    state.detail = (state.diagnostic.reason || '游戏异常') + '；' + downgradedNote + '正在确认服务端状态并恢复主页';
    recordClientRecovery('querying');
    if (!state.resync) syncGameState();
    renderPanel();
  }

  function processRecovery(w, snapshot) {
    const job = state.recoveryJob;
    if (!job) return;
    if (job.diagnostic !== state.diagnostic) { state.recoveryJob = null; return; }
    if (Date.now() - job.since > REQUEST_TIMEOUT_MS) { failRecovery('等待主页恢复超时，可点击恢复重试'); return; }
    if (state.pending.size || Date.now() < state.readyAt) return;
    if (job.phase === 'dismiss') {
      const modal = one(w.document, SELECTORS.error);
      const close = modal && one(modal, 'button');
      if (modal && (!close || close.disabled)) {
        failRecovery('未识别到官方错误关闭按钮，请先关闭错误弹窗');
        return;
      }
      // 官方关闭流程销毁错误弹窗、清理待结算状态并查询主页，不能仅删除 DOM。
      job.phase = 'home';
      state.resync = { diagnostic: state.diagnostic, since: Date.now(), token: null };
      state.diagnostic.recovery = { state: 'pending', since: state.resync.since };
      recordClientRecovery('returning-home');
      try { close ? close.click() : snapshot.context.dismissResult(); }
      catch (_) { state.resync = null; failRecovery('官方返回主页失败，可点击恢复重试'); }
      return;
    }
    if (job.phase !== 'ready') return;
    const panel = snapshot.data?.game?.panelInfo;
    if (Number(panel?.status) !== 0 || panel?.status == null || snapshot.context?.isGameActive ||
        snapshot.context?.showResult || snapshot.context?.stageSkillInfo || one(w.document, SELECTORS.error)) return;
    recordClientRecovery(job.resume ? 'resumed' : 'home', job.resume ? '已恢复主页，继续自动挑战' :
      '连续发生异常，已恢复主页并暂停');
    state.recoveryJob = null;
    state.gates.clear();
    state.battleEnd = null;
    state.lastAction = '';
    state.phase = job.resume ? '主页' : '已停止';
    state.detail = job.resume ? '已恢复主页，继续自动挑战' :
      '连续发生异常，已恢复主页并暂停，可导出诊断';
    if (job.resume) {
      if (job.automatic) {
        state.autoRecoveryCount++;
        state.lastAutoRecoveryAt = Date.now();
        state.recoveryStableStages = 0;
      } else {
        resetAutoRecoveryQuota();
      }
      setEnabled(true, { startup: false });
    }
  }

  function exportDiagnostic() {
    if (!state.diagnostic) return;
    const blob = new Blob([JSON.stringify(state.diagnostic, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'feiyuniang-diagnostic-' + state.diagnostic.capturedAt + '.json';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function beginRequest(action, body) {
    if (!action) return null;
    const token = {};
    const entry = { action, since: Date.now(), ...requestFacts(body) };
    state.trace.push(entry);
    if (state.trace.length > 100) state.trace.shift();
    state.pending.set(token, entry);
    if (action === 'battleInfo' && state.resync && !state.resync.token) state.resync.token = token;
    if (state.battleEnd) state.battleEnd.quietAt = Date.now();
    return token;
  }

  function endRequest(token, response, status) {
    const request = state.pending.get(token);
    state.pending.delete(token);
    if (request) {
      request.elapsedMs = Date.now() - request.since;
      request.httpStatus = status;
      request.code = response?.error ?? response?.code ?? null;
      const logId = response?.data?.logId;
      if (logId !== undefined && Number.isFinite(Number(logId))) request.serverLogId = Number(logId);
      if (response?.data && ['stageStart', 'nextStage', 'stageEnd', 'battleInfo'].includes(request.action)) {
        request.server = { status: response.data.status, stage: response.data.stageInfo?.curStage,
          curHp: response.data.stageInfo?.curHp, maxStage: response.data.userInfo?.maxStage };
      }
    }
    if (token && state.resync?.token === token) finishStateSync(response, status);
    if (request && state.battleEnd) state.battleEnd.quietAt = Date.now();
    if (request && ['stageStart', 'nextStage', 'stageEnd'].includes(request.action)) state.lastLifecycleAt = Date.now();
    if (!request || !state.cfg.enabled) return;
    const error = response?.error ?? response?.code;
    if ((status !== undefined && (status < 200 || status >= 300)) ||
        (error !== undefined && error !== null && String(error) !== '0')) {
      const panel = state.snapshot?.data?.game?.panelInfo;
      const stage = panel?.stageInfo?.curStage;
      const code = error !== undefined && error !== null ? '，错误码 ' + error : '';
      const wasBoosted = hasActiveBoost(state.cfg);
      stop(request.action + ' 失败' + (stage != null ? '（第 ' + stage + ' 关）' : '') +
        '：' + (response?.message || response?.msg || 'HTTP ' + status) + code);
      if (request.action === 'stageEnd' && String(error) === '1042100') {
        if (state.cfg.autoDowngradeOnReject && wasBoosted) {
          const downgradedFrom = boostSettings();
          state.cfg = normalizeConfig({ ...state.cfg, ...NATIVE_BOOSTS });
          saveConfig();
          if (state.diagnostic) {
            state.diagnostic.downgradedFrom = downgradedFrom;
            saveDiagnostic();
          }
          state.detail += '；已自动降级为原属性';
          renderPanel();
        }
        if (state.cfg.autoRecover && typeof state.snapshot?.context?.dismissResult === 'function') {
          recoverGame({ resume: state.autoRecoveryCount < 1, automatic: true });
        } else syncGameState();
      }
    } else {
      if (request.action === 'stageEnd') {
        const cleared = Number.isFinite(request.result) && request.result !== 0;
        if (cleared) state.stages++;
        logEvent('第 ' + (request.stage ?? '?') + ' 关' + (cleared ? '通过' : '失败'));
      }
      // 恢复后连续稳定推进（同时满足过关数与时长）时重置自动恢复配额，避免隔数小时再次报错时误判为死循环。
      if (state.autoRecoveryCount > 0 && request.action === 'stageEnd' && request.result !== 0) {
        state.recoveryStableStages++;
        if (state.recoveryStableStages >= RECOVERY_RESET_STAGES &&
            state.lastAutoRecoveryAt > 0 && Date.now() - state.lastAutoRecoveryAt >= RECOVERY_RESET_MS) {
          resetAutoRecoveryQuota();
        }
      }
      // 网络响应到达后等待 React/Redux 提交，避免用旧页面触发下一步。
      state.readyAt = Math.max(state.readyAt, Date.now() + 1000);
    }
  }

  const observedWindows = new WeakMap();
  function observeRequests(w) {
    if (!observerActive) return;
    if (observedWindows.has(w) && observedWindows.get(w) === w.document) return;
    observedWindows.set(w, w.document);
    if (typeof w.fetch === 'function') {
      const original = w.fetch;
      const wrappedFetch = function (input, init) {
        if (!observerActive) return original.apply(this, arguments);
        const token = beginRequest(gameApiPath(w, input), init?.body);
        if (token && init?.body === undefined && typeof input?.clone === 'function') {
          safe(() => input.clone().text().then(body => {
            const request = state.pending.get(token);
            if (request) Object.assign(request, requestFacts(body));
          }, () => {}));
        }
        let promise;
        try { promise = original.apply(this, arguments); }
        catch (error) { endRequest(token, { error: -1, message: '网络请求失败' }); throw error; }
        return promise.then(response => {
          if (observerActive && token) {
            if (response.status < 200 || response.status >= 300) endRequest(token, null, response.status);
            else response.clone().json().then(body => endRequest(token, body, response.status),
              () => endRequest(token, { error: -1, message: '接口响应无法解析' }, response.status));
          }
          return response;
        }, error => {
          if (observerActive) endRequest(token, { error: -1, message: '网络请求失败' });
          throw error;
        });
      };
      w.fetch = wrappedFetch;
      observedRestores.push(() => {
        safe(() => { if (w.fetch === wrappedFetch) w.fetch = original; });
      });
    }
    const proto = w.XMLHttpRequest?.prototype;
    if (proto) {
      const open = proto.open;
      const send = proto.send;
      const actions = new WeakMap();
      const wrappedOpen = function (method, url) {
        if (observerActive) actions.set(this, gameApiPath(w, String(url)));
        return open.apply(this, arguments);
      };
      const wrappedSend = function () {
        if (!observerActive) return send.apply(this, arguments);
        const token = beginRequest(actions.get(this), arguments[0]);
        if (token) this.addEventListener('loadend', () => {
          if (!observerActive) return;
          const body = safe(() => this.responseType === 'json' ? this.response : JSON.parse(this.responseText));
          endRequest(token, body || { error: -1, message: '接口响应无法解析' }, this.status || 0);
        }, { once: true });
        try { return send.apply(this, arguments); }
        catch (error) { endRequest(token, { error: -1, message: '网络请求失败' }); throw error; }
      };
      proto.open = wrappedOpen;
      proto.send = wrappedSend;
      observedRestores.push(() => {
        safe(() => {
          if (proto.open === wrappedOpen) proto.open = open;
          if (proto.send === wrappedSend) proto.send = send;
        });
      });
    }
  }

  // ==================== 6. Lineup-Aware Skill Strategist ====================

  function summarizeLineup(snapshot) {
    const panel = snapshot?.data?.game?.panelInfo;
    const raw = (Array.isArray(panel?.cardList) && panel.cardList.length ? panel.cardList : null) ||
      (Array.isArray(snapshot?.data?.mine?.equipCardList) && snapshot.data.mine.equipCardList.length ?
        snapshot.data.mine.equipCardList : null) ||
      (Array.isArray(snapshot?.manager?.loop?.cards) ? snapshot.manager.loop.cards : []);
    const camps = new Map();
    let totalCards = 0;
    let totalAtk = 0;
    for (const card of raw) {
      const camp = state.cfg.thunderConvert ? 1 : Number(card?.camp ?? card?.cardCamp ?? 0);
      if (!camp) continue;
      const atk = Math.max(1, Number(card?.attack) || 1);
      totalCards++;
      totalAtk += atk;
      const bucket = camps.get(camp) || { count: 0, atk: 0 };
      bucket.count++;
      bucket.atk += atk;
      camps.set(camp, bucket);
    }
    return {
      totalCards,
      countOf(camp) { return camps.get(camp)?.count || 0; },
      shareOf(camp) {
        if (!camp) return 0;
        if (!totalCards) return 0.2;
        const bucket = camps.get(camp);
        return bucket ? bucket.atk / totalAtk : 0;
      }
    };
  }

  // 技能权重表：weight × 官方取值 × 阵容攻击占比 × 层数衰减。
  // camp 缺省为全卡技能；'target' 表示按候选自带的 targetCard 阵营；缺席阵营记 0 分。
  const SKILL_RULES = {
    1: { weight: 1.35 },                         // 全卡伤害提升
    2: { weight: 1.25, camp: 'target' },         // X 系卡伤害提升
    3: { weight: 10.5 },                         // 全卡攻速提升
    4: { weight: 10, camp: 'target' },           // X 系卡攻速提升
    5: { weight: 2.8, camp: 2 },                 // 土系眩晕时间
    6: { weight: 115, fewWeight: 80, camp: 1, minCount: 3 }, // 雷系传导数量 +1
    7: { weight: 3.8, camp: 1 },                 // 雷系传导攻击
    8: { weight: 3.4, camp: 1 },                 // 雷系传导概率
    9: { weight: 3.0, camp: 4 },                 // 冰系冰冻时间
    10: { weight: 3.2, camp: 4 },                // 冰系冰冻概率
    11: { weight: 3.5, camp: 3 },                // 火系暴击概率
    12: { weight: 3.2, camp: 3 },                // 火系暴击伤害
    13: { weight: 3.4, camp: 5 },                // 风系横扫概率
    14: { weight: 2.8, camp: 5 },                // 风系横扫 CD
    15: { flat: 5 },                             // 绝技次数 +1（需送礼触发，挂机低权重）
    16: { heal: true }                           // 基地血量恢复 +1
  };

  function healScore(snapshot) {
    const panel = snapshot?.data?.game?.panelInfo;
    const hp = snapshot?.manager?.loop?.coreHp ?? snapshot?.context?.state?.coreHp ?? panel?.stageInfo?.curHp;
    const maxHp = snapshot?.context?.state?.coreMaxHp ?? panel?.battleInfo?.baseHp ??
      snapshot?.data?.http?.gameConfig?.game_config?.baseConfig?.baseHpPoints ?? 20;
    if (!Number.isFinite(Number(hp)) || !(Number(maxHp) > 0) || Number(hp) >= Number(maxHp)) return 1;
    const missingRatio = (Number(maxHp) - Number(hp)) / Number(maxHp);
    // 血量 ≤ 50% 时优先保命。
    return (Number(hp) <= Number(maxHp) * 0.5 ? 160 : 60) + missingRatio * 80;
  }

  function scoreSkillCandidate(skill, snapshot, lineup, skillConfigMap, stackMap) {
    const id = Number(skill?.skillId);
    const targetCamp = Number(skill?.targetCard) || 0;
    const cfg = skillConfigMap.get(id);
    const rawVal = Number(skill?.effectValue);
    const val = Number.isFinite(rawVal) && rawVal > 0 ? rawVal :
      cfg ? (((Number(cfg.min) || 0) + (Number(cfg.max) || 0)) / 2 || 1) : 1;
    const stack = stackMap.get(id + ':' + targetCamp) || stackMap.get(id + ':0') || 0;
    let decay = 1;
    if (cfg?.decayLayerStack > 0 && stack >= cfg.decayLayerStack && cfg.decayLayerPercent > 0) {
      decay = Math.max(0.25, 1 - (stack - cfg.decayLayerStack + 1) * (Number(cfg.decayLayerPercent) / 100));
    }
    const rule = SKILL_RULES[id];
    if (!rule) return 20 + (Number.isFinite(rawVal) && rawVal > 0 ? rawVal * 0.5 : 0);
    if (rule.flat) return rule.flat;
    if (rule.heal) return healScore(snapshot);
    if (!rule.camp) return val * rule.weight * decay;
    const camp = rule.camp === 'target' ? targetCamp : rule.camp;
    const share = lineup.shareOf(camp);
    if (share <= 0) return 0;
    const enough = lineup.totalCards && lineup.countOf(camp) >= rule.minCount;
    const amount = rule.minCount ? Math.max(1, val) : val;
    return (enough || !rule.fewWeight ? rule.weight : rule.fewWeight) * share * amount * decay;
  }

  function chooseBestSkill(skillList, snapshot) {
    if (!Array.isArray(skillList) || !skillList.length) return null;
    if (state.cfg.skillStrategy !== 'smart') return { skill: skillList[0], index: 0, score: 0 };
    const lineup = summarizeLineup(snapshot);
    const skillConfigMap = new Map();
    for (const item of snapshot?.data?.http?.gameConfig?.game_skill || []) {
      if (item?.skillId != null) skillConfigMap.set(Number(item.skillId), item);
    }
    const stackMap = new Map();
    for (const item of snapshot?.data?.game?.panelInfo?.battleSkill?.skillListed || []) {
      const key = Number(item?.skillId) + ':' + (Number(item?.targetCard) || 0);
      stackMap.set(key, (stackMap.get(key) || 0) + Math.max(1, Number(item?.num) || 1));
    }
    let best = null;
    for (let index = 0; index < skillList.length; index++) {
      const skill = skillList[index];
      const score = scoreSkillCandidate(skill, snapshot, lineup, skillConfigMap, stackMap);
      const effectVal = Number(skill?.effectValue) || 0;
      if (!best || score > best.score || (score === best.score && effectVal > best.effectVal)) {
        best = { skill, index, score, effectVal };
      }
    }
    return best ? { skill: best.skill, index: best.index, score: best.score } : null;
  }

  // ==================== 7. Automation Loop & Unlocked Speed Sync ====================

  function visible(el) {
    return !!el && !!el.getClientRects().length && !el.closest('[hidden], [aria-hidden="true"]');
  }

  function one(doc, selector) {
    const matches = Array.from(doc.querySelectorAll(selector)).filter(visible);
    return matches.length === 1 ? matches[0] : null;
  }

  function boxCount(panel) {
    return (panel?.boxList || []).reduce((n, box) => n + Math.max(0, Number(box.num) || 0), 0);
  }

  function unlockedSpeedTarget(panel) {
    const skill = panel?.battleSkill;
    if (skill?.speedUp4) return 4;
    if (skill?.speedUp2) return 2;
    return 1;
  }

  function syncUnlockedSpeed(snapshot) {
    if (!state.cfg.autoUnlockedSpeed) return false;
    const ctx = snapshot?.context;
    if (typeof ctx?.handleSetSpeed !== 'function') return false;
    const target = unlockedSpeedTarget(snapshot?.data?.game?.panelInfo);
    if (target <= 1) return false;
    const current = Number(ctx.state?.speedMultiplier) || 1;
    if (current === target) return false;
    safe(() => ctx.handleSetSpeed(target));
    state.lastAction = '切换已解锁 ' + target + '× 倍速';
    logEvent(state.lastAction);
    return true;
  }

  function pageToken(snapshot, key) {
    const panel = snapshot.data?.game?.panelInfo;
    const battle = panel?.battleInfo?.battleId ?? '';
    if (key === '自动选择开局技能' || key === '选择开局技能') {
      return [battle, panel?.battleInfo?.firstBattleSkill?.remainNum].join(':');
    }
    if (key === '选择关卡技能' || key === '领取战斗宝箱' || key === '领取周闯关奖励') {
      return [battle, panel?.stageInfo?.curStage ?? ''].join(':');
    }
    return String(battle);
  }

  function perform(key, el, snapshot, fn, note = '') {
    if (!el || el.disabled || !visible(el)) return false;
    const token = pageToken(snapshot, key);
    const previous = state.gates.get(key);
    if (previous?.token === token) {
      if (Date.now() - previous.since > REQUEST_TIMEOUT_MS) stop('等待页面响应超时：' + key);
      return false;
    }
    state.gates.set(key, { el, token, since: Date.now() });
    state.readyAt = Date.now() + 1500;
    state.lastAction = key;
    logEvent(note ? key + ' ' + note : key);
    fn ? fn() : el.click();
    return true;
  }

  function runAutomation(w, snapshot) {
    if (!state.cfg.enabled) return;
    const doc = w.document;
    const ctx = snapshot.context;
    const panel = snapshot.data?.game?.panelInfo;
    const error = one(doc, SELECTORS.error);
    if (error) { stop((error.textContent || '游戏异常').trim().slice(0, 180)); return; }
    const battleId = panel?.battleInfo?.battleId ?? '';
    if (battleId !== state.stageBattleId) {
      state.stageBattleId = battleId;
      state.reachedStage = 0;
    }
    const stage = Number(panel?.stageInfo?.curStage);
    if (Number.isFinite(stage) && stage > state.reachedStage) state.reachedStage = stage;
    if (ctx?.showResult && battleId && state.lastCompletedId !== battleId) {
      state.completed++;
      state.lastCompletedId = battleId;
      resetAutoRecoveryQuota();
      logEvent('完成第 ' + state.completed + ' 局（最高第 ' + (state.reachedStage || '?') + ' 关）');
    }
    for (const request of state.pending.values()) {
      if (Date.now() - request.since > REQUEST_TIMEOUT_MS) { stop('接口响应超时：' + request.action); return; }
    }
    if (state.battleEnd) { state.phase = '等待战斗事件上报'; return; }
    if (state.pending.size) { state.phase = '等待接口'; return; }
    if (Date.now() < state.readyAt) return;

    const reward = one(doc, SELECTORS.reward);
    if (!reward) state.gates.delete('收下奖励');
    if (boxCount(panel) === 0) state.gates.delete('领取战斗宝箱');
    if (!one(doc, SELECTORS.week)) state.gates.delete('领取周闯关奖励');
    if (reward) {
      state.phase = '领取结果';
      if (state.cfg.autoClaim) perform('收下奖励', one(reward, SELECTORS.rewardClose), snapshot);
      return;
    }
    const result = one(doc, SELECTORS.result);
    if (result || ctx?.showResult) {
      state.phase = '结算';
      if (boxCount(panel) > 0 ? state.cfg.autoClaim : state.cfg.autoStart) {
        perform(boxCount(panel) > 0 ? '领取结算宝箱' : '返回主页', one(doc, SELECTORS.resultButton), snapshot);
      }
      return;
    }
    const firstSkills = one(doc, SELECTORS.firstSkills);
    if (firstSkills) {
      state.phase = '开局选技能';
      if (state.cfg.autoSkill) {
        const list = panel?.battleInfo?.firstBattleSkill?.skillList;
        const container = one(firstSkills, SELECTORS.firstSkillList);
        const cards = container ? Array.from(container.querySelectorAll(SELECTORS.firstSkillItem)).filter(visible) : [];
        if (state.cfg.skillStrategy === 'smart' && Array.isArray(list) && list.length > 0 && cards.length === list.length) {
          const best = chooseBestSkill(list, snapshot);
          if (best && cards[best.index]) {
            perform('选择开局技能', cards[best.index], snapshot);
            return;
          }
        }
        perform('自动选择开局技能', one(firstSkills, SELECTORS.firstAuto), snapshot);
      }
      return;
    }
    const finalSkills = one(doc, SELECTORS.finalSkills);
    if (finalSkills) {
      state.phase = '确认技能';
      if (state.cfg.autoStart) perform('确认开始挑战', one(finalSkills, SELECTORS.finalStart), snapshot);
      return;
    }
    const stageSkills = one(doc, SELECTORS.stageSkills);
    if (stageSkills || ctx?.stageSkillInfo) {
      state.phase = '关卡选技能';
      const options = ctx?.stageSkillInfo?.skillList;
      if (state.cfg.autoSkill && stageSkills && options?.length) {
        const picked = chooseBestSkill(options, snapshot)?.skill || options[0];
        // 走官方下一关回调；唯一的按钮是付费刷新，不能点击它。
        perform('选择关卡技能', stageSkills, snapshot, () => ctx.handleSkillChosen(picked.skillId), '#' + picked.skillId);
      }
      return;
    }
    if (snapshot.modals.length || snapshot.data?.appGuild?.showGuild) {
      state.phase = '等待处理弹窗或新手引导';
      return;
    }
    // 官方 dismissResult 不清除此标记；服务端已回主页时不能被旧切关状态卡住。
    if (ctx?.isStageTransitioning && Number(panel?.status) > 0) { state.phase = '切换关卡'; return; }
    if (ctx?.isGameActive) {
      state.phase = snapshot.manager ? '战斗中' : '加载战斗引擎';
      syncUnlockedSpeed(snapshot);
      if (state.cfg.autoClaim) {
        const box = one(doc, SELECTORS.box);
        if (box && boxCount(panel) > 0) { perform('领取战斗宝箱', box, snapshot); return; }
        perform('领取周闯关奖励', one(doc, SELECTORS.week), snapshot);
      }
      return;
    }
    if (Number(panel?.status) > 0) { state.phase = '等待开局或结算完成'; return; }
    state.phase = '主页';
    if (!state.cfg.autoStart) return;
    if (state.cfg.maxBattles > 0 && state.completed >= state.cfg.maxBattles) {
      state.phase = '已达局数上限'; return;
    }
    if (state.cfg.stopAtStage > 0 && state.reachedStage >= state.cfg.stopAtStage) {
      state.phase = '已达止步关卡'; return;
    }
    if (!panel || !snapshot.data?.mine?.equipCardList) { state.phase = '等待面板数据'; return; }
    if (snapshot.data.mine.equipCardList.length < 9) { state.phase = '请先设置 9 张出战卡牌'; return; }
    if (state.cfg.freeOnly && !(Number(panel.userInfo?.freeNum) > 0)) {
      state.phase = '等待免费次数'; return;
    }
    if (!/\/mine\/?$/.test(w.location.pathname)) { state.phase = '请返回挑战主页'; return; }
    const start = one(doc, SELECTORS.start)?.closest('button');
    if (perform('开启挑战', start, snapshot)) state.phase = '开始挑战';
  }

  function auditBundle(w) {
    const src = Array.from(w.document.scripts).map(s => s.src).find(s =>
      /act202606-game\/assets\/index-[^/]+\.js/.test(s));
    const bundle = src?.split('/').pop()?.split('?')[0];
    state.changedBundle = !!bundle && bundle !== EXPECTED_BUNDLE;
  }

  function reportTickHost(hasGame) {
    if (state.phase === '已达局数上限' || state.phase === '已达止步关卡') {
      reportHost('completed', state.phase === '已达局数上限' ? 'max-battles-reached' : 'stop-at-stage',
        { phase: state.phase, active: false });
    } else if (state.phase === '等待免费次数') {
      reportHost('stamina-exhausted', 'no-free-quota', { phase: state.phase, active: false });
    } else if (state.phase === '已停止' || (!state.cfg.enabled && !state.recoveryJob)) {
      reportHost('stopped', state.phase === '已停止' ? 'rejected-or-stopped' : 'paused', { phase: state.phase, active: false });
    } else if (!hasGame || state.phase === '等待游戏' || state.phase === '等待游戏接入') {
      reportHost('idle', 'game-absent', { phase: state.phase, active: false });
    } else {
      reportHost('heartbeat', 'running', { phase: state.phase, active: true });
    }
  }

  function tickOnce() {
    // 同源直播间实例接管子页面。跨域时子页面自行运行，不跨域读游戏对象。
    if (window !== window.top && safe(() => window.top[INSTANCE_KEY])) return;
    tryStartupMessage();
    const w = findGameWindow();
    if (w !== state.gameWindow || w?.document !== state.gameDocument) {
      const alreadyObserving = !state.gameWindow && w && observedWindows.get(w) === w.document;
      detachBattleLifecycle();
      if (!alreadyObserving) state.pending.clear();
      state.gates.clear();
      state.snapshot = null;
      state.battleBaseline = null;
      state.battleEnd = null;
      state.resync = null;
      state.recoveryJob = null;
      state.rejectedLoop = null;
      if (!alreadyObserving) { state.lastLifecycleAt = 0; state.trace = []; }
      state.gameWindow = w;
      state.gameDocument = w?.document;
      state.readyAt = Date.now() + 3000;
      if (w) { observeRequests(w); auditBundle(w); }
    }
    if (!w) {
      state.phase = state.cfg.enabled ? '等待游戏' : '已暂停';
      // 嵌入宿主槽位时始终显示；独立浮动面板只在找得到直播间弹幕框时显示。
      showPanel(!!hostSlot() || !!chatWindow(window));
      reportTickHost(false);
      return;
    }
    showPanel(true);
    if (!isHeadless() && !state.panel) return;
    const snapshot = state.snapshot = inspectGame(w.document);
    if (state.resync && Date.now() - state.resync.since > REQUEST_TIMEOUT_MS) finishStateSync(null, null, true);
    processRecovery(w, snapshot);
    flushBattleEnd(snapshot.manager);
    if (state.cfg.enabled) {
      if (!snapshot.context || !snapshot.store) {
        detachBattleLifecycle();
        state.phase = '等待游戏接入';
      } else {
        attachBattleLifecycle(snapshot.manager, snapshot);
        runAutomation(w, snapshot);
      }
    } else {
      detachBattleLifecycle();
      if (!state.recoveryJob && state.phase !== '已停止') state.phase = '已暂停';
    }
    renderPanel();
    reportTickHost(true);
  }

  function tick() {
    if (unmounted) return;
    try {
      tickOnce();
      state.tickErrors = 0;
      if (state.detail.startsWith(RETRY_NOTE)) state.detail = '';
    } catch (error) {
      // 单拍异常（页面跳转、节点重建等）先重试，连续失败才停机。
      if (++state.tickErrors < 3) {
        state.detail = RETRY_NOTE + error.message;
        return;
      }
      stop('脚本接入异常：' + error.message);
      reportHost('stopped', 'error', { phase: state.phase, active: false, detail: error.message });
    }
  }

  // ==================== 8. Floating Panel UI ====================

  function loadPanelPosition() {
    const pos = safe(() => JSON.parse(localStorage.getItem(PANEL_POSITION_KEY)));
    return Number.isFinite(pos?.left) && Number.isFinite(pos?.top) ? { left: pos.left, top: pos.top } : null;
  }

  function layoutPanel() {
    const host = state.panel?.host;
    if (!host || host.classList.contains('embedded')) return;
    if (!state.panelPosition) {
      host.style.left = 'auto';
      host.style.right = '16px';
      host.style.top = Math.max(8, Math.min(88, window.innerHeight - host.getBoundingClientRect().height - 8)) + 'px';
      return;
    }
    const rect = host.getBoundingClientRect();
    const left = Math.max(8, Math.min(state.panelPosition.left, window.innerWidth - rect.width - 8));
    const top = Math.max(8, Math.min(state.panelPosition.top, window.innerHeight - rect.height - 8));
    host.style.left = Math.round(left) + 'px';
    host.style.top = Math.round(top) + 'px';
    host.style.right = 'auto';
  }

  function savePanelPosition() {
    const rect = state.panel.host.getBoundingClientRect();
    state.panelPosition = { left: rect.left, top: rect.top };
    safe(() => localStorage.setItem(PANEL_POSITION_KEY, JSON.stringify(state.panelPosition)));
  }

  function bindPanelDrag(host, handle) {
    let drag = null;
    function move(event) {
      if (!drag || event.pointerId !== drag.id) return;
      event.preventDefault();
      event.stopPropagation();
      const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) < 3) return;
      drag.moved = true;
      state.panelPosition = { left: drag.left + dx, top: drag.top + dy };
      layoutPanel();
      handle.style.cursor = 'grabbing';
    }
    function finish(event) {
      if (!drag || (event.pointerId !== undefined && event.pointerId !== drag.id)) return;
      const ended = drag;
      drag = null;
      for (const type of ['pointerup', 'pointercancel', 'blur']) window.removeEventListener(type, finish);
      window.removeEventListener('pointermove', move);
      safe(() => handle.releasePointerCapture(ended.id));
      handle.style.cursor = '';
      if (ended.moved) savePanelPosition();
    }
    handle.addEventListener('pointerdown', event => {
      if (event.button !== 0 || event.isPrimary === false || drag) return;
      event.preventDefault();
      event.stopPropagation();
      const rect = host.getBoundingClientRect();
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY, left: rect.left, top: rect.top, moved: false };
      handle.focus();
      safe(() => handle.setPointerCapture(event.pointerId));
      window.addEventListener('pointermove', move);
      for (const type of ['pointerup', 'pointercancel', 'blur']) window.addEventListener(type, finish);
    });
    handle.addEventListener('click', event => { event.preventDefault(); event.stopPropagation(); });
    handle.addEventListener('keydown', event => {
      const delta = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, -10], ArrowDown: [0, 10] }[event.key];
      if (!delta || drag) return;
      event.preventDefault();
      event.stopPropagation();
      const rect = host.getBoundingClientRect();
      state.panelPosition = { left: rect.left + delta[0], top: rect.top + delta[1] };
      layoutPanel();
      savePanelPosition();
    });
    handle.addEventListener('dblclick', event => {
      event.preventDefault();
      state.panelPosition = null;
      safe(() => localStorage.removeItem(PANEL_POSITION_KEY));
      layoutPanel();
    });
  }

  function showPanel(visible) {
    if (isHeadless()) return;
    const mounted = buildPanel();
    if (!state.panel) return;
    state.panel.host.hidden = !visible || !mounted;
    if (!state.panel.host.hidden) renderPanel();
  }

  // 宿主给出槽位时把面板嵌进去（静态布局、隐藏拖动与收起）；没有宿主时挂在页面上浮动；
  // 宿主面板收起时先摘下来，不弹到页面上。
  function mountPanel() {
    const host = state.panel.host;
    const slot = hostSlot();
    host.classList.toggle('embedded', !!slot);
    if (slot) {
      host.classList.remove('collapsed');
      if (host.parentNode !== slot) slot.appendChild(host);
      host.style.left = host.style.top = host.style.right = '';
      return true;
    }
    if (!(DYPLUS_HOST && DYPLUS_HOST.managed)) {
      if (!host.isConnected) document.body.appendChild(host);
      return true;
    }
    if (host.isConnected) host.remove();
    return false;
  }

  const TOGGLE_ROWS = [
    ['autoRecover', '异常后自动恢复'],
    ['autoStart', '自动开始 / 循环'],
    ['autoClaim', '自动领取宝箱 / 周奖励'],
    ['autoSkill', '自动选技能'],
    ['autoUnlockedSpeed', '自动切已解锁倍速'],
    ['startupMessage', '启动发送“' + CHAT_TEXT + '”'],
    ['freeOnly', '仅免费次数开局']
  ];
  const NUMBER_ROWS = [
    ['maxBattles', '最多完成局数', '0 为不限'],
    ['stopAtStage', '止步关卡', '单局达到该关后不再开新局，0 为不限']
  ];
  const toggleRow = ([key, label]) => `<label class="row">${label}<input data-key="${key}" type="checkbox"></label>`;
  const numberRow = ([key, label, hint]) =>
    `<label class="row">${label}<input data-key="${key}" type="number" min="0" max="10000" step="1" aria-label="${label}，${hint}"></label>`;
  const boostRow = boost => boost.kind === 'mul'
    ? `<label class="row">${boost.label}<select data-key="${boost.key}" aria-label="${boost.label}">${boost.options.map(n =>
      `<option value="${n}">${n === 1 ? '1×（' + boost.native + '）' : n + '×'}</option>`).join('')}</select></label>`
    : `<label class="row">${boost.label}<input data-key="${boost.key}" type="checkbox"></label>`;

  function panelHtml() {
    const stat = (id, label) => `<div class="stat"><span>${label}</span><b id="${id}">—</b></div>`;
    const settings = [
      ...TOGGLE_ROWS.map(toggleRow),
      '<label class="row">选技能策略<select data-key="skillStrategy" aria-label="选技能策略"><option value="smart">智能按阵容</option><option value="official">官方自动</option></select></label>',
      ...NUMBER_ROWS.map(numberRow),
      '<div class="groupTitle">战力增强（默认关闭 · 高关有 1042100 风险）</div>',
      ...BOOSTS.map(boostRow),
      toggleRow(['autoDowngradeOnReject', '1042100 自动降级原属性']),
      '<small>默认全原属性挂机；所有增强仅作用于本局引擎且关闭即还原，不写入永久卡包。开启“自动降级”后，若触发 1042100 会自动关闭增强并以原属性恢复。关闭“仅免费”后，开局会消耗银币。</small>',
      `<div class="settingsFoot"><small>${CHAT_TEXT} · act202606</small><button id="reset" type="button">清零统计</button></div>`
    ].join('');
    return `
      <style>
        :host{position:fixed;right:16px;top:88px;z-index:2147483646;color-scheme:dark;width:min(340px,calc(100vw - 32px));font:13px/1.6 -apple-system,"PingFang SC","Microsoft YaHei",sans-serif;color:#edf5ed}*{box-sizing:border-box}[hidden]{display:none!important}
        button,input,select{font:inherit}button{cursor:pointer;border:1px solid rgba(179,215,180,.4);border-radius:8px;background:rgba(148,180,154,.16);color:#f4fff4;padding:6px 12px;min-height:34px}
        button:hover{background:rgba(148,180,154,.3)}button:focus-visible,input:focus-visible,select:focus-visible{outline:2px solid #d5ebaf;outline-offset:3px}
        .panel{display:flex;flex-direction:column;max-height:calc(100dvh - 104px);background:rgba(20,40,32,.72);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);border:1px solid rgba(179,215,180,.3);border-radius:14px;box-shadow:0 8px 28px rgba(0,0,0,.2);overflow:hidden}
        header{display:flex;align-items:center;gap:8px;padding:10px 12px 6px;flex-shrink:0}#title{flex:1;min-width:0;font-size:16px;font-weight:700;line-height:1.5;color:#e5f8c8;white-space:nowrap;text-shadow:0 1px 2px #0006}
        #drag{display:flex;align-items:center;justify-content:center;flex:0 0 26px;width:26px;height:26px;min-height:26px;padding:0;cursor:grab;touch-action:none;user-select:none;-webkit-user-select:none}
        #drag::before{content:"";width:10px;height:15px;background:radial-gradient(circle,#d9e8da 1.5px,transparent 1.7px) 0 0/5px 5px}
        #collapse{padding:3px 8px;min-height:28px;font-size:12px}.meta{display:flex;justify-content:space-between;gap:10px;padding:0 16px 8px;color:#edf5ed}#phase{font-weight:600}#version{font:11px/1.8 ui-monospace,monospace;color:#d1e1d3}
        .summary{padding:0 16px 10px;flex-shrink:1;min-height:0;max-height:50dvh;overflow:auto;scrollbar-width:thin}#stats{display:grid;grid-template-columns:1fr 1fr;gap:6px 14px}.stat{display:flex;align-items:center;justify-content:space-between;gap:10px}.stat span{color:#d9e8da}.stat b{font-variant-numeric:tabular-nums;color:#f5fff0;font-size:15px}
        #chat,#detail{margin-top:6px;overflow-wrap:anywhere;font-size:12px;line-height:1.65;color:#eff7e5;text-shadow:0 1px 2px #0005}#detail{color:#ffe1b5}.diagnosticActions{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}#recovery{margin-top:6px;color:#ffe1b5;font-size:12px;overflow-wrap:anywhere}
        #log{margin:8px 0 0;padding:6px 8px;max-height:92px;overflow:auto;scrollbar-width:thin;border-radius:8px;background:rgba(0,0,0,.18);font:11px/1.6 ui-monospace,Menlo,monospace;color:#d9e8da;white-space:pre-wrap;overflow-wrap:anywhere}
        .settings{padding:10px 16px 12px;min-height:0;overflow:auto;border-top:1px solid rgba(179,215,180,.2);scrollbar-width:thin}.row{display:flex;justify-content:space-between;align-items:center;margin:8px 0;gap:12px;font-weight:500;color:#f1f9ef}.groupTitle{margin:10px 0 4px;padding-top:8px;border-top:1px solid rgba(179,215,180,.18);font-size:12px;font-weight:600;color:#ffe1b5}
        input[type=checkbox]{accent-color:#abc78f;width:16px;height:16px}select,input[type=number]{width:108px;background:rgba(20,40,32,.55);color:#f4fff4;border:1px solid rgba(179,215,180,.4);border-radius:5px;padding:3px 5px}
        small{color:#d3e1d4;font-size:12px}.settingsFoot{display:flex;align-items:center;justify-content:space-between;margin-top:12px}.actions{display:flex;justify-content:flex-end;gap:8px;padding:12px 16px;border-top:1px solid rgba(179,215,180,.2);background:rgba(20,40,32,.18);flex-shrink:0}
        #toggle{background:rgba(155,198,122,.92);color:#183121;font-weight:650}#toggle.on{background:rgba(45,94,63,.8);color:#f4fff4}
        #mini{display:none;background:rgba(20,40,32,.8);backdrop-filter:blur(14px);color:#e5f8c8}:host(.collapsed){width:auto}:host(.collapsed) .panel{display:none}:host(.collapsed) #mini{display:block}
        @media(max-width:380px){#title{font-size:14px}}@media(max-height:480px){.panel{max-height:calc(100dvh - 32px)}}
        :host(.embedded){position:static;display:block;width:100%;z-index:auto}
        :host(.embedded) .panel{max-height:none;background:transparent;border:0;border-radius:0;box-shadow:none;backdrop-filter:none;-webkit-backdrop-filter:none}
        :host(.embedded) header,:host(.embedded) #toggle,:host(.embedded) #mini{display:none}
        :host(.embedded) .meta{padding:0 0 6px}
        :host(.embedded) .summary{padding-bottom:0;max-height:none}
        :host(.embedded) .actions{padding:8px 0 0;border-top:0;justify-content:flex-start}
        :host(.embedded) .settings{padding:10px 0 12px;background:transparent;border-color:#2a4a52}
        :host(.embedded) button{border:1px solid #2f555c;border-radius:0;background:#17343c;color:#e7f0ea;box-shadow:none;font:560 13px/1 "Familjen Grotesk","PingFang SC",sans-serif}
        :host(.embedded) button:hover{background:#234852}
        :host(.embedded) #toggle{background:#ffb020;border-color:#ffb020;color:#10242b}
        :host(.embedded) #toggle.on{background:#17343c;border-color:#ffb020;color:#ffb020}
        :host(.embedded) button:focus-visible,:host(.embedded) input:focus-visible,:host(.embedded) select:focus-visible{outline-color:#ffb020}
        :host(.embedded) .stat span,:host(.embedded) small,:host(.embedded) #version{color:#d7c4a1}
        :host(.embedded) .stat b{color:#f3f6f2}
        :host(.embedded) #chat,:host(.embedded) #log{color:#e7f0ea;text-shadow:none}
        :host(.embedded) #log{background:transparent;border:1px solid #2a4a52;border-radius:0}
        :host(.embedded) select,:host(.embedded) input[type=number]{background:#17343c;border-color:#2f555c;border-radius:0;color:#f3f6f2}
        :host(.embedded) input[type=checkbox]{accent-color:#ffb020}
      </style>
      <button id="mini" aria-label="打开肥渔娘面板">肥渔娘</button>
      <section class="panel" aria-label="肥渔娘配置">
        <header><button id="drag" type="button" aria-label="移动窗口" title="按住拖动，松开记住位置；方向键移动，双击恢复位置"></button><strong id="title">肥渔娘（FP特供）</strong><button id="collapse" aria-label="收起面板">收起</button></header>
        <div class="meta"><span id="phase" role="status" aria-live="polite"></span><span id="version">v${VERSION}</span></div>
        <div class="summary"><div id="stats">${stat('statCompleted', '完成局数')}${stat('statStages', '本次过关')}${stat('statStage', '当前关卡')}${stat('statHp', '当前血量')}${stat('statFree', '免费次数')}${stat('statWave', '当前波次')}${stat('statUptime', '运行时长')}${stat('statBattle', '模式/技能')}</div><div id="chat"></div><div id="detail"></div><div id="log" hidden></div><div id="recovery" hidden></div><div class="diagnosticActions" id="diagnosticActions" hidden><button id="recoverGame" type="button">恢复游戏</button><button id="diagnostic" type="button">导出报错诊断</button><button id="syncState" type="button">同步游戏状态</button></div></div>
        <div class="settings" id="settings" hidden>${settings}</div>
        <div class="actions"><button id="settingsToggle" aria-controls="settings" aria-expanded="false">设置</button><button id="toggle">启动辅助</button></div>
      </section>`;
  }

  function buildPanel() {
    if (!document.body) return false;
    if (!state.panel) createPanel();
    return mountPanel();
  }

  function createPanel() {
    const host = document.createElement('div');
    host.id = 'dyplus-feiyuniang-panel';
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = panelHtml();
    state.panel = { host, root, cache: {} };
    bindPanelDrag(host, root.getElementById('drag'));
    if (!resizeBound) {
      resizeBound = true;
      window.addEventListener('resize', layoutPanel);
    }
    for (const input of root.querySelectorAll('[data-key]')) {
      const key = input.dataset.key;
      input.addEventListener('change', () => {
        const value = input.type === 'checkbox' ? input.checked :
          typeof DEFAULTS[key] === 'number' ? Number(input.value) : input.value;
        state.cfg = normalizeConfig({ ...state.cfg, [key]: value });
        saveConfig();
        if (state.cfg.enabled && state.snapshot?.manager) attachBattleLifecycle(state.snapshot.manager, state.snapshot);
        renderPanel();
      });
    }
    root.getElementById('toggle').addEventListener('click', () => {
      if (state.recoveryJob) { cancelRecovery(); return; }
      state.detail = '';
      setEnabled(!state.cfg.enabled);
    });
    root.getElementById('collapse').addEventListener('click', () => { host.classList.add('collapsed'); layoutPanel(); });
    root.getElementById('mini').addEventListener('click', () => { host.classList.remove('collapsed'); layoutPanel(); });
    root.getElementById('settingsToggle').addEventListener('click', () => {
      state.settingsOpen = !state.settingsOpen;
      root.getElementById('settings').hidden = !state.settingsOpen;
      root.getElementById('settingsToggle').setAttribute('aria-expanded', String(state.settingsOpen));
      layoutPanel();
    });
    root.getElementById('reset').addEventListener('click', () => { resetStats(); renderPanel(); });
    root.getElementById('diagnostic').addEventListener('click', exportDiagnostic);
    root.getElementById('syncState').addEventListener('click', syncGameState);
    root.getElementById('recoverGame').addEventListener('click', () => recoverGame());
  }

  // 只在值变化时写 DOM，避免每拍触发样式重算和布局。
  function paint(id, prop, value) {
    const cache = state.panel.cache;
    const key = id + '.' + prop;
    if (cache[key] === value) return false;
    cache[key] = value;
    const el = state.panel.root.getElementById(id);
    if (prop === 'text') el.textContent = value;
    else if (prop === 'hidden') el.hidden = value;
    else if (prop === 'disabled') el.disabled = value;
    else if (prop === 'on') el.classList.toggle('on', value);
    return true;
  }

  function formatDuration(ms) {
    const total = Math.max(0, Math.floor(ms / 1000));
    const pad = n => String(n).padStart(2, '0');
    const hours = Math.floor(total / 3600);
    return (hours ? hours + ':' + pad(Math.floor(total % 3600 / 60)) : Math.floor(total / 60)) + ':' + pad(total % 60);
  }

  function renderPanel() {
    const panel = state.panel;
    if (!panel || panel.host.hidden) return;
    const ctx = state.snapshot?.context;
    const info = state.snapshot?.data?.game?.panelInfo;
    const active = !!ctx?.isGameActive;
    const hp = state.snapshot?.manager?.loop.coreHp ?? ctx?.state?.coreHp;
    const wave = active && ctx.state.wave != null ? ctx.state.wave + '/' + (ctx.state.totalWaves ?? '?') : '—';
    const skillCount = info?.battleSkill?.skillListed?.length || 0;
    const boosts = BOOSTS.filter(boost => isBoostOn(boost, state.cfg))
      .map(boost => boost.tag + (boost.kind === 'mul' ? state.cfg[boost.key] + '×' : '')).join(' ');
    const mode = [active ? (Number(ctx.state?.speedMultiplier) || 1) + '×' : '',
      boosts || (skillCount ? skillCount + '技' : (active ? '' : '原属性'))].filter(Boolean).join(' · ');
    const recovery = state.diagnostic?.recovery;
    const recoveryText = recovery?.state === 'confirmed' ?
      '服务端状态：' + ({ 0: '空闲', 10: '准备中', 11: '进行中', 20: '已结束' }[recovery.server?.status] ?? recovery.server?.status ?? '未知') +
        '；当前第 ' + (recovery.server?.stage ?? '—') + ' 关；历史最高 ' + (recovery.server?.maxStage ?? '—') + ' 关' :
      recovery?.state === 'pending' ? (state.resync ? '正在查询服务端状态' : '上次状态查询未完成，请重新同步') :
      recovery ? '状态查询未完成，请重新同步或导出诊断' : '';
    let changed = false;
    const set = (id, prop, value) => { if (paint(id, prop, value)) changed = true; };
    set('toggle', 'text', state.recoveryJob ? '取消恢复' : state.cfg.enabled ? '暂停辅助' : '启动辅助');
    set('toggle', 'on', !!state.cfg.enabled);
    set('phase', 'text', state.phase);
    set('chat', 'text', state.chat.status);
    set('statCompleted', 'text', String(state.completed));
    set('statStages', 'text', String(state.stages));
    set('statStage', 'text', String(info?.stageInfo?.curStage ?? '—'));
    set('statHp', 'text', String(hp ?? '—'));
    set('statFree', 'text', String(info?.userInfo?.freeNum ?? '—'));
    set('statWave', 'text', wave);
    set('statUptime', 'text', formatDuration(state.startedAt ? Date.now() - state.startedAt : 0));
    set('statBattle', 'text', mode);
    set('detail', 'text', state.detail ||
      (state.changedBundle ? '线上资源已更新，当前按对象结构检查兼容性。' : state.lastAction));
    set('log', 'text', state.log.slice(-8).map(entry => entry.at + ' ' + entry.text).join('\n'));
    set('log', 'hidden', state.log.length === 0);
    set('diagnosticActions', 'hidden', !state.diagnostic);
    set('syncState', 'disabled', !!state.resync || typeof ctx?.refreshBattleInfo !== 'function');
    set('syncState', 'text', state.resync ? '正在同步…' : '同步游戏状态');
    set('recoverGame', 'disabled', !!state.recoveryJob || state.cfg.enabled ||
      typeof ctx?.refreshBattleInfo !== 'function' || typeof ctx?.dismissResult !== 'function');
    set('recovery', 'text', recoveryText);
    set('recovery', 'hidden', !recoveryText);
    for (const input of panel.root.querySelectorAll('[data-key]')) {
      const key = input.dataset.key;
      if (input.type === 'checkbox') {
        if (input.checked !== !!state.cfg[key]) input.checked = !!state.cfg[key];
      } else if (input.type !== 'number' || panel.root.activeElement !== input) {
        if (input.value !== String(state.cfg[key])) input.value = String(state.cfg[key]);
      }
    }
    panel.root.querySelector('[data-key="skillStrategy"]').disabled = !state.cfg.autoSkill;
    if (changed) layoutPanel();
  }

  // Browser startup. Tests load the real functions above without starting timers.
  if (window[INSTANCE_KEY]) return;
  const instanceToken = { version: VERSION, managed: !!DYPLUS_HOST };
  window[INSTANCE_KEY] = instanceToken;

  function unmount() {
    if (unmounted) return;
    unmounted = true;
    observerActive = false;
    if (tickInterval) { clearInterval(tickInterval); tickInterval = 0; }
    safe(() => detachBattleLifecycle());
    while (observedRestores.length) {
      const restore = observedRestores.pop();
      safe(restore);
    }
    safe(() => window.removeEventListener('pagehide', detachBattleLifecycle));
    if (resizeBound) {
      resizeBound = false;
      safe(() => window.removeEventListener('resize', layoutPanel));
    }
    if (domReadyBound) {
      domReadyBound = false;
      safe(() => document.removeEventListener('DOMContentLoaded', tick));
    }
    if (state.panel?.host) {
      safe(() => state.panel.host.remove());
      state.panel = null;
    }
    safe(() => {
      if (window[INSTANCE_KEY] === instanceToken) delete window[INSTANCE_KEY];
    });
  }

  if (isActivity(window)) observeRequests(window);
  if (state.cfg.enabled && !isHeadless()) queueStartupMessage();
  window.addEventListener('pagehide', detachBattleLifecycle);
  tickInterval = setInterval(tick, TICK_MS);
  if (document.readyState === 'loading') {
    domReadyBound = true;
    document.addEventListener('DOMContentLoaded', tick, { once: true });
  } else {
    tick();
  }
  if (DYPLUS_HOST && typeof DYPLUS_HOST.register === 'function') {
    DYPLUS_HOST.register({
      version: VERSION,
      unmount,
      getStatus: () => ({ phase: state.phase, enabled: !!state.cfg.enabled, completed: state.completed, stages: state.stages }),
      // 宿主面板的启动 / 停止按钮：恢复中只允许取消，不重新开局。
      setRun(on) {
        if (state.recoveryJob) {
          if (!on) cancelRecovery();
          return false;
        }
        state.detail = '';
        setEnabled(!!on);
        return !!state.cfg.enabled;
      }
    });
  }
})();
