// ==UserScript==
// @name         宝宝骑士
// @namespace    px.room.util
// @version      1.5.0
// @author       zuoaj
// @description  Room page helper
// @match        *://*.douyu.com/*
// @match        *://*.douyucdn.cn/*
// @match        *://*.douyucdn.com/*
// @run-at       document-start
// @grant        none
// ==/UserScript==

/* room helper */

(function () {
  'use strict';

  const SCRIPT_VERSION = '1.5.0';
  const ROOM_LINK = 'https://www.douyu.com/9046690';

  /* ==================================================================
   * 配置（v4.0 统一版：移除版本切换与全部移动范围限制）
   * ================================================================== */
  const CONFIG = {
    HISTORY_KEY: 'px.battle.history.v1',
    BOSS_MODE_KEY: 'px.boss.mode.v1',
    HISTORY_MAX: 20,
    ONLINE_CONFIG_URL: 'https://wconf.douyucdn.cn/resource/common/activity/acthero_w.json',
    EXPECTED_FRONT_BUNDLE: 'index-B_3sW5Lw.js',
    EXPECTED_GAME_BUNDLE: 'app/index.06da3.js',
    LOOP_MS: 1500,                 // 战斗内主循环间隔（毫秒）
    IDLE_LOOP_MS: 2000,            // 非战斗（结算/主页）轮询间隔
    VERIFY_DELAY_MS: 1200,         // 选卡后验证弹窗是否关闭的等待
    SELECT_TIMEOUT_MS: 6000,       // 选卡异步等待上限
    START_DELAY_MS: 4000,          // 页面加载后启动延迟
    START_LOCK_MS: 9000,           // 点开始后冷却，避免引擎初始化时被连点重开
    // ---------- v8.5：平稳模式（按服务端打标面，不是按走位观感） ----------
    // 对局请求看不到坐标/摇杆/propRadius 数字。真正打标看的是：
    //   battleReport 每 10s 的 {cid}+{exp} 密度、pickProp 次数、userUpgrade 节奏、
    //   skillChoose 的 skillType、statusSwitch、battleOver.overType、timestamp/logId。
    // 全图吸、改攻击、变速不会上传这些数字，但会把聚合密度和时间线拉得不像正常对局。
    STEALTH_PICKUP_MAX: 100,       // 不超过游戏默认拾取半径（默认 100）
    STEALTH_EXP_SEEK_R: 260,       // 只走去近处经验；780 全图吸会让 10s 聚合过密
    STEALTH_CHEST_SEEK_R: 460,     // 只捡视野内宝箱，避免 pickProp 次数异常
    STEALTH_LOOT_SKIP_P: 0.03,     // 偶发进入「先打怪后捡」窗口
    STEALTH_LOOT_SKIP_MS: [800, 2600],
    STEALTH_CARD_SUBOPT: 0.12,     // 偶尔选次优卡，打散 skillType 序列
    STEALTH_DODGE_MS: 100,         // 躲避间隔；走位本身不上报，只为手感略抖
    STEALTH_START_WAIT: [1400, 4200],   // 回主页后点开始前的思考时间
    STEALTH_SETTLE_WAIT: [800, 2600],   // 点结算领取前的停留
    STEALTH_DEATH_WAIT: [500, 1600],    // 死亡后点结束前的停留
    STEALTH_PAUSE_WAIT: [700, 2400],    // 暂停恢复前停留（避免 statusSwitch 1→2 连发）
    STEALTH_CARD_THINK: [800, 2600],    // 选卡前的看牌时间
    // ---------- v1.3.14：按升级进度动态属性 ----------
    // 普通 HP 自然掉到 2/3 后锁定；攻击/拾取每次升级向设置目标推进一段。
    NORMAL_HP_LOCK_RATIO: 2 / 3,         // 普通怪/小 Boss：自然掉到本局初始化血量的 2/3 后锁住
    STAT_LEVELS_TO_TARGET: 20,           // 攻击/拾取约经过 20 次升级选卡到达面板最终目标
    // ---------- v7.0：拾取范围（唯一配置项，见 applyStats；不再有两处写入） ----------
    PICKUP_BOOST_RADIUS: 1200,     // 默认拾取半径 px（游戏默认 100；1200 ≈ 全图吸道具）
    PICKUP_RADIUS_MIN: 50,         // 面板可调下限
    PICKUP_RADIUS_MAX: 20000,      // 面板可调上限
    // 开始/重开按钮的文本关键词（HTML button）
    START_BTN_PATTERNS: [/免费|开始|再来一局|再来|继续|重新挑战/],
    // 技能卡中优先的特定技能（v4.2：已移除 TOP_SKILL_PATTERNS 硬编码优先——技能卡优先统一由「技能卡优先」文字决定）
    // 属性卡中优先攻击力（不含攻击速度）
    ATK_PATTERNS: [/atk|attack|攻击力|^攻击$/i],
    ASPD_PATTERNS: [/攻速|攻击速度|attackspeed|atkspeed|aspd|attack.?speed/i],
    PICKUP_NAME: 'propRadius',     // 拾取范围（属性卡）
    // ---------- 技能卡片选取优先度 ----------
    // 默认顺序（逗号分隔中文名）：升级弹窗选卡时按此顺序优先选取对应技能卡（越靠前越优先）
    DEFAULT_SKILL_PRIORITY: '立场,陨石,闪电,冲击波,炸弹,剑',
    // 技能名匹配表（匹配技能组件 skillName 英文名 或 presentation 中文名；未列出的技能排在已匹配技能之后，保持原相对顺序）
    SKILL_ALIASES: [
      { label: '立场',   pattern: /立场|力场|hole/i },
      { label: '陨石',   pattern: /陨石|流星|meteor|stony/i },
      { label: '闪电',   pattern: /闪电|雷电|电弧|lightning|thunder|chain/i },
      { label: '冲击波', pattern: /冲击|龙卷风|风暴|shock|wave|tornado/i },
      { label: '炸弹',   pattern: /炸弹|爆弹|bomb/i },
      { label: '剑',     pattern: /剑|sword|blade|jian/i },
      { label: '月光斩', pattern: /月光斩|knive|knife/i },
      { label: '飞镖',   pattern: /飞镖|dart/i },
      { label: '火球',   pattern: /火球|fire.?ball/i },
      { label: '胡萝卜', pattern: /胡萝卜|boomerang/i },
      { label: '寒冰箭', pattern: /寒冰箭|ice/i },
      { label: '毒液',   pattern: /毒液|drug|poison/i },
      { label: '魔法球', pattern: /魔法球|magic.?ball/i },
      { label: '反射粒子', pattern: /反射粒子|gem/i },
      { label: '激光',   pattern: /激光|laser/i },
    ],
    // ---------- v3.1 新增：变速齿轮 ----------
    SPEED_MAX: 10,                 // 速度上限（防误设爆表）
    // v7.0.3：原 SPEED_RAF_CLAMP_MS 已移除 —— tick 钩子的 dt 由引擎侧 clamp，无需脚本再夹
    // ---------- v7.1 新增：自动换英雄 ----------
    // 来源（两部分拼起来，2026-08-30 用 CDP 探针在游戏内实测校准）：
    //   ① asset ↔ 英文技能名：游戏包中的绑定表；当前公开配置为 13 个英雄、15 个主动技能。
    //   ② asset ↔ 英雄中文名：进游戏主页 → 点「英雄」按钮 → 逐个点列表项，
    //      从跳转 URL 的 ?hid=N 取出 asset，从详情面板取出英雄名/属性/伴生技能。
    //      实测结果见同目录 _hero_map.json（13 个可见英雄）。
    // 重要：英雄名 ≠ 伴生技能名。火球/炸弹/剑这些是「伴生技能」，不是英雄名。
    //       英雄名是 杰克船长/小丑皇/小王子/安娜 这种。
    // 注意：英雄界面列表顺序 ≠ asset 顺序（列表第 1 个是 hid=4 杰克船长）。
    //       skillType 14、15 是「立场 / 陨石」技能编号，不是英雄 asset。
    //       本表只是显示 + 名单解析用的兜底常量；真正生效的永远是 asset 字符串。
    HERO_ROSTER: [
      { asset: '1',  name: '小丑皇',   skill: 'sword',     skillCn: '剑' },
      { asset: '2',  name: '小王子',   skill: 'knive',     skillCn: '月光斩' },
      { asset: '3',  name: '安娜',     skill: 'dart',      skillCn: '飞镖' },
      { asset: '4',  name: '杰克船长', skill: 'fireBall',  skillCn: '火球' },
      { asset: '5',  name: '小恶魔',   skill: 'bomb',      skillCn: '炸弹' },
      { asset: '6',  name: '兔子精',   skill: 'boomerang', skillCn: '胡萝卜' },
      { asset: '7',  name: '鲨鱼娘',   skill: 'ice',       skillCn: '寒冰箭' },
      { asset: '8',  name: '外星人',   skill: 'drug',      skillCn: '毒液' },
      { asset: '9',  name: '白幽灵',   skill: 'lightning', skillCn: '闪电' },
      { asset: '10', name: '九尾狐',   skill: 'magicBall', skillCn: '魔法球' },
      { asset: '11', name: '小红帽',   skill: 'gem',       skillCn: '反射粒子' },
      { asset: '12', name: '祖国人',   skill: 'laser',     skillCn: '激光' },
      { asset: '13', name: '魔法师',   skill: 'tornado',   skillCn: '龙卷风' },
    ],
    HERO_SETTLE_MS: 1500,          // 换英雄后等待资源/事件落定的时间，之后再点开始（防资产未就绪）
    // ---------- v3.2 新增：Boss/弹幕威胁感知与规避（v3.5 增强参数） ----------
    EMERGENCY_S: 0.45,             // v3.5：命中时间低于该值（游戏秒）视为紧急弹 → 无论伤害强制规避
    DODGE_DIST: 280,               // 单次规避位移距离（px）
    DODGE_URGENT_MULT: 1.5,        // v3.5：紧急威胁时躲避距离放大倍数
    DODGE_FRAME_MS: 80,            // v3.4：高频躲避循环间隔（全权接管战斗内移动，快速响应弹道/碰撞）
    DODGE_DIR_SMOOTH: 0.55,        // v3.5：躲避方向平滑混合系数（0~1，越大越平滑，防高频抖动）
    DODGE_HOLD_MS: 450,            // v3.6：进入躲避后方向锁定时长（ms），期间沿用记忆方向防微抖（紧急弹可提前打破）
    FLEE_COOLDOWN_MS: 2200,        // v3.5：逃离后主动接近的冷却时长（防「刚躲开又回头」反复横跳）
    HURT_WINDOW_MS: 3000,          // v3.6：受击后的保守窗口（ms）：期间安全距离扩大、暂不主动接近
    BULLET_CORRIDOR_W: 0.75,       // v4.4：命中走廊弹保底权重——需 ≥0.7 使单颗走廊弹方向向量模长(0.71)×权重 ≥ 触发阈值(0.5)
    BULLET_BACK_MIX: 0.15,         // v4.8：弹幕后退分量大幅减小（0.45→0.15）——技能多为角色中心 AoE，
                                    //       后退会把角色越推越远、AoE 打不到精英/Boss；改为以侧闪为主（垂直0.85），贴住目标输出
    BOSS_THREAT_MULT: 2.5,         // v3.7：Boss 威胁权重放大（Boss 碰撞 / Boss 弹幕优先规避）
    MINION_THREAT_DECAY: 0.3,      // v3.7：Boss 优先模式下小怪威胁权重压制系数（避免稀释 Boss 贡献）
    BOSS_BULLET_PATH_MULT: 2,      // v3.7：路径采样中 Boss 弹幕的挡路惩罚放大倍数
    PATH_CHECK_LEN: 360,           // v3.5：候选躲避方向的前瞻距离（px，检查路径上是否有弹道/敌人挡路）
    PATH_CHECK_LAT: 60,            // v3.5：路径挡路判定横向距离（px）
    // ---------- v3.8 新增：危险场（danger-field）弹幕避让 ----------
    BULLET_SCAN_RADIUS: 760,        // v3.8：子弹采集扫描半径（px）——采集玩家周围该范围内的所有子弹供危险场评估（根治放射/扇形弹幕漏检）
    DANGER_MARGIN: 52,              // v5.0：危险场安全裕度（保守 52，不卡窄缝）——径向弹组间净缝 88px 虽可穿过，
                                    //       但卡缝余量仅 ~7px、擦弹风险高（R4 实测 MARGIN=42 规避率 97%→91%）；
                                    //       正确策略是「爆发时远离、弹幕过后拉回输出」，而非激进卡缝
    DENSE_BULLET_N: 3,              // v5.3：密集弹幕阈值（5→3）——完善仿真揭示：远程怪+精英的「交叉瞄准弹」是主要致死
                                    //       （S8 死因 9 颗 aimed、S3 10 颗 aimed）；多方向瞄准弹交叉时近距子弹常 <5，
                                    //       危险场选位不触发 → 只靠向量规避叠加，互相抵消/撞弹。降到 3 让交叉弹幕也找安全落点
    DANGER_FIELD_DIRS: 36,          // v5.0：危险场候选方向数（24→36）——更密采样找安全方向（无害改进）
    DANGER_FIELD_RADII: [110, 190, 270], // v3.8：危险场候选落点距离（多重半径，兼顾贴身闪与大幅脱离）
    DANGER_FIELD_BLEND: 0.8,        // v4.1-R2：危险场方向与向量规避方向的混合权重（0.6→0.8，密集弹幕下更信任安全落点）
    DANGER_STAY_BIAS: 0.8,          // v3.8：当前位置作为候选时的轻微偏好系数（<1 表示更倾向微动而非静止，防卡死）
    BOSS_NO_MELEE: 300,            // 有 Boss 时绝对禁止进入的近身圈（撞 Boss 秒死，最高优先级）
    BOSS_KEEP_DIST: 340,           // 有 Boss 时的环绕输出距离，只许绕不许贴
    FINAL_BOSS_MAX_DIST: 430,      // 最终 Boss 输出环外沿；超过后强制贴回，防一路逃跑导致超时
    CROWD_RADIUS: 105,             // v5.0 实测：软排斥半径 130 会把玩家从 AoE 清怪区(~110-140)推开 → 敌人数 63→164 爆炸堆积、
                                    //       Boss 出现时残血 112 被围殴死；105 ≈ 碰撞安全距离 95，软排斥只处理贴脸敌人，
                                    //       让玩家待在敌人堆里让 hole/fireJet AoE 持续清怪（VS 核心：边躲边清）
    CROWD_TRIGGER_N: 5,            // 贴近敌人数达到该值才触发质心避让（防过度走位）
    // ---------- v4.0：VS 式自由走位（无任何移动边界/范围约束） ----------
    EXP_SEEK_R: 780,               // 扫描地上经验宝石/磁铁的半径
    EXP_CLUSTER_R: 170,            // 宝石聚团半径：优先走向堆得最密的一簇
    EXP_ARRIVE: 46,                // 进入该距离后交给游戏自身 propRadius 吸取
    CHEST_SEEK_R: 1400,            // 小 Boss 宝箱扫描半径（风筝时尸体可能较远）
    CHEST_ARRIVE: 40,              // 走进该距离后交给游戏吸取/开箱
    CHEST_PRIORITY_MS: 9000,       // 小 Boss 死后优先去尸体/宝箱的时长
    FIREJET_HOLD_MS: 240,          // 喷火每个方向按住时长（游戏读 isUse+dir，转太快等于没按住）
    ROAM_RATIO: 0.6,               // 无威胁漫游移动强度（VS 式持续走位，绝不站桩）
    ROAM_TURN_RATE: 0.2,           // v4.4：漫游转向幅度（0.5→0.2，实测 0.5 会绕小圈重回刚脱离的怪堆；VS 式走更直的大弧线）
    ROAM_SOFT_W: 0.6,              // v5.0：漫游软排斥权重（0.9→0.6）——0.9 排斥过强把玩家推离怪堆清不到怪；0.6 保持贴脸清怪的同时仍避让贴脸
    // ---------- v3.3：碰撞规避 ↔ 攻击距离平衡 ----------
    // 实测碰撞盒：玩家 50×50（offset y+35），敌人 40×25 → 中心距碰撞临界 ≈ 45px
    COLLISION_SAFE_DIST: 95,       // v4.1-R1：实测仍有擦碰掉血，略放大（85→95）
    BOSS_COLLISION_SAFE: 200,      // 与 Boss 的碰撞逃离距离（贴身即死，必须远大于小怪）
    LOW_HP_SAFE_MULT: 1.5,         // v4.4：低血时碰撞安全距离放大（1.3→1.5，低血更早拉开）
    ATK_HOVER_DIST: 150,           // v4.8：攻击停留距离（210→150，技能多为角色中心 AoE ~110-170，太远打不到）
    ATK_STOP_DIST: 90,             // v4.8：接近距离（80→90，停在 AoE 内、碰撞区外）
    LOW_HP: 80,                    // v4.4：低血阈值（45→80，玩家满血 200，40% 血即进入保守模式，实测曾掉到 36 濒死）
    LOW_HP_WEIGHT: 1.7,            // 低血时的碰撞威胁权重系数（必死风险优先规避）
    PREDICT_CHARGE_MULT: 1.6,      // 朝玩家冲脸的敌人提前逃离的距离系数（safeD×该值内即躲）
    FLEE_COOLDOWN_MS: 1200,        // v4.1-R1：逃离冷却缩短（2200→1200）更快恢复接近攻击

    // ================= v6.0：威胁场评估与撤离走位（可独立调参） =================
    // —— ① 威胁评估（距离 / 密度 / 移动速度 / 预警范围 四维加权）——
    PREDICT_WINDOW_S: 1.4,          // 预测时间窗（游戏秒）：命中时间超过该值的子弹不参与本拍决策
                                    //   （子弹 speed≈200，1.4s ≈ 280px 预警圈；调大=更早躲但更保守）
    BULLET_NEAR_ALWAYS: 240,        // 该半径内的子弹无视时间窗强制参与（贴脸弹保底，防漏判）
    DECISION_RADIUS: 380,           // 参与走位决策的敌人半径（超出者只用于「最近敌人」统计）
    MAX_DECISION_ENEMIES: 28,       // 决策近邻敌人数上限（性能护栏：只取最近的 K 个）
    THREAT_SPEED_W: 0.9,            // 敌人逼近速度对「威胁半径」的放大权重（冲脸越快，预警圈越大）
    THREAT_DENSITY_W: 0.35,         // 局部密度对威胁的加成权重（同扇区敌人越多，该方向越封死）
    // —— ② 包围检测与撤离空隙（避免被逼入死角）——
    THREAT_SECTORS: 16,             // 角向威胁分区数（22.5°/区）：包围判定 + 最大空隙搜索
    GAP_REL_THRESH: 0.22,           // 空隙判定：扇区威胁 < 峰值×该比例 → 视为「可通行扇区」
    SURROUND_COVERAGE: 0.62,        // 被包围判定：被封锁扇区占比 ≥ 该值 → 进入「突破模式」
    SURROUND_BREAK_W: 6.5,          // 突破模式下「最大空隙」方向的权重（足以压过其他走位分量）
    ESCAPE_ROUTE_W: 0.55,           // 撤离路线权重：候选方向前方封锁度的惩罚系数（防钻死角）
    // —— ③ 转向平滑与状态迟滞（防原地抖动 / 反复横跳）——
    DODGE_ENTER_MAG: 0.5,           // 进入「规避态」的威胁强度阈值（原硬编码 0.5）
    DODGE_EXIT_MAG: 0.3,            // 退出「规避态」的阈值（< 进入值形成迟滞，防临界每拍翻转）
    MAX_TURN_RAD: 1.0,              // 单次决策最大转向角（弧度 ≈57°）——连续两拍才允许掉头
    MAX_TURN_RAD_URGENT: Math.PI,   // 紧急威胁（命中在即）时不限制转向，保命优先
    ORBIT_RECHECK_MS: 1200,         // 环绕方向复核间隔：切向被堵时按最大空隙方向自动翻转
    CFG_KEY: 'px.ui.prefs.v2',  // v7.0：统一配置键（顶层 UI 写、游戏 frame 读）

    // ================= v7.0：属性增强（原「game·属性增强」脚本） =================
    BOOST_INTERVAL_MS: 400,        // 属性重写间隔（持续锁定时）
    BOOST_GLOBAL_MS: 1000,         // 全局项（变速/拾取）同步间隔
    ATK_DEFAULT: 20,               // 游戏原始攻击力（快照兜底）
    HP_DEFAULT: 200,               // 游戏原始血量上限（快照兜底）
    PICKUP_DEFAULT: 100,           // 游戏原始拾取半径
    NATIVE_PICKUP_SNAPSHOT_MAX: 140, // 初始拾取快照护栏；旧脚本残留的 190/210 等值不能成为新原值
    ATK_MIN: 1, ATK_MAX: 1000000,
    HP_MIN: 1, HP_MAX: 10000000,
    BOSS_HP_TARGET: 99999,         // 仅最终挑战 Boss（isChallengeBoss）抬当前 HP；小 Boss 不触发
    FINAL_BOSS_ATK_TARGET: 200,    // 最终 Boss 期间当前攻击至少提升到 200；高于 200 时不反向降低
    NATIVE_HP_SNAPSHOT_MAX: 20000, // 原始 HP 初始化护栏；Boss 临时值/重算值不得成为下一次倍率基数
    // 攻击/血量只乘原值倍率，不写成固定数字（固定 200/5000 太好认）
    MUL_MIN: 1,
    MUL_MAX: 5,
    STEALTH_MUL_MAX: 2,            // 平稳模式下即便误开增强也不超过 2 倍
    MUL_PRESETS: [1, 1.2, 1.5, 2, 3],
    // 循环次数快捷档位（0 = 不限）
    ROUND_PRESETS: [0, 5, 10, 20, 50],
    // 变速快捷档位
    SPEED_PRESETS: [1, 1.5, 2, 3, 5],
  };

  /* ================= 工具 ================= */
  const LOG = (...a) => {
    try {
      const c = (typeof state !== 'undefined' && state && state.cfg) ? state.cfg : null;
      if (c && c.stealth !== false && c.quietLog !== false) return;
    } catch (e) {}
    console.debug(...a);
  };
  const WARN = (...a) => {};
  const safe = (fn, def) => { try { return fn(); } catch (e) { return def; } };
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));

  function stealthOn() {
    const c = (typeof state !== 'undefined' && state && state.cfg) ? state.cfg : defaultCfg();
    return c.stealth !== false;
  }
  /** 平稳模式下的地面物扫描半径。服务端用 battleReport / pickProp 密度打标，不能全图吸。 */
  function stealthSeekR() {
    if (!stealthOn()) return { exp: CONFIG.EXP_SEEK_R, chest: CONFIG.CHEST_SEEK_R };
    return {
      exp: CONFIG.STEALTH_EXP_SEEK_R || 260,
      chest: CONFIG.STEALTH_CHEST_SEEK_R || 460,
    };
  }
  function randBetween(a, b) {
    const lo = Math.min(a, b), hi = Math.max(a, b);
    return lo + Math.random() * (hi - lo);
  }
  function jitter(ms, ratio) {
    const r = (ratio == null) ? 0.35 : ratio;
    return Math.max(40, Math.round(ms + (Math.random() * 2 - 1) * ms * r));
  }
  function nextLoopDelay(kind) {
    const idle = kind === 'idle';
    const base = idle ? CONFIG.IDLE_LOOP_MS : (kind === 'dormant' ? CONFIG.LOOP_MS * 5 : CONFIG.LOOP_MS);
    return stealthOn() ? jitter(base, idle ? 0.55 : 0.4) : jitter(base, 0.12);
  }
  /** 只发一次原生 click。不要再派发 pointer/mouse 序列：会冒泡进 React，把 Cocos 整引擎重开，WebGL 直接丢掉。 */
  function humanClick(el) {
    return safe(() => {
      if (!el) return false;
      if (typeof el.click === 'function') el.click();
      else {
        const view = (el.ownerDocument || document).defaultView || window;
        el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: view, button: 0 }));
      }
      return true;
    }, false);
  }
  /** 记录 /acthero/game/{action} 次数。密文看不了，次数/间隔够用来核对上报密度。 */
  const UPLOAD_LABELS = {
    battleStart: '开局', battleReport: '击杀聚合', pickProp: '拾取',
    userUpgrade: '升级', skillChoose: '选技能', skillChooseRefresh: '刷新技能',
    useClearSkill: '大招', statusSwitch: '暂停', battleRevive: '复活',
    battleOver: '结束', generateSessionKey: '会话密钥',
  };
  function uploadStore() {
    try {
      const s = (window.top && window.top._pxStore) || SHARED;
      if (s && typeof s === 'object') return s;
    } catch (e) {}
    return state;
  }
  function noteGameUpload(url) {
    const m = String(url || '').match(/\/acthero\/game\/([A-Za-z]+)/);
    if (!m) return;
    const action = m[1];
    const store = uploadStore();
    store.uploadCounts = store.uploadCounts || {};
    store.uploadCounts[action] = (store.uploadCounts[action] || 0) + 1;
    if (action === 'battleStart') store.uploadRound = {};
    store.uploadRound = store.uploadRound || {};
    store.uploadRound[action] = (store.uploadRound[action] || 0) + 1;
    store.uploadLast = { action: action, at: Date.now() };
    state.uploadCounts = store.uploadCounts;
    state.uploadRound = store.uploadRound;
    state.uploadLast = store.uploadLast;
  }
  function noteGameUploadResult(url, status, elapsed, error) {
    const m = String(url || '').match(/\/acthero\/game\/([A-Za-z]+)/);
    if (!m) return;
    const store = uploadStore();
    const net = store.network || {
      total: 0, success: 0, fail: 0, consecutiveFailures: 0,
      lastAction: '', lastStatus: 0, lastLatencyMs: 0, maxLatencyMs: 0,
      lastError: '', lastAt: 0,
    };
    const ok = Number(status) >= 200 && Number(status) < 400 && !error;
    net.total++;
    if (ok) { net.success++; net.consecutiveFailures = 0; net.lastError = ''; }
    else { net.fail++; net.consecutiveFailures++; net.lastError = String((error && error.message) || error || ('HTTP ' + status)); }
    net.lastAction = m[1];
    net.lastStatus = Number(status) || 0;
    net.lastLatencyMs = Math.max(0, Math.round(Number(elapsed) || 0));
    net.maxLatencyMs = Math.max(net.maxLatencyMs || 0, net.lastLatencyMs);
    net.lastAt = Date.now();
    store.network = net;
    state.network = net;
  }
  function formatUploadCounts(map) {
    if (!map) return '';
    const order = ['battleReport', 'pickProp', 'userUpgrade', 'skillChoose', 'statusSwitch', 'battleOver', 'battleRevive', 'useClearSkill'];
    const parts = [];
    for (let i = 0; i < order.length; i++) {
      const k = order[i];
      const n = map[k];
      if (n) parts.push((UPLOAD_LABELS[k] || k) + ' ' + n);
    }
    return parts.join('　');
  }
  function readUploadMaps(s) {
    let round = s && s.uploadRound;
    let all = s && s.uploadCounts;
    try {
      const sh = window.top && window.top._pxStore;
      if (sh) {
        if (sh.uploadRound) round = sh.uploadRound;
        if (sh.uploadCounts) all = sh.uploadCounts;
      }
    } catch (e) {}
    return { round: round, all: all };
  }
  function installUploadProbe(w) {
    return safe(() => {
      if (!w || w._pxUploadProbe) return false;
      w._pxUploadProbe = true;
      const origFetch = w.fetch;
      if (typeof origFetch === 'function') {
        const wrapped = function (input, init) {
          let uploadUrl = null;
          let startedAt = 0;
          try {
            const u = (input && typeof input === 'object' && input.url) ? input.url : input;
            const method = (init && init.method) || (input && input.method) || 'GET';
            if (String(method).toUpperCase() === 'POST' && /\/acthero\/game\//.test(String(u || ''))) {
              uploadUrl = u;
              startedAt = Date.now();
              noteGameUpload(u);
            }
          } catch (e) {}
          const req = origFetch.apply(this, arguments);
          if (!uploadUrl || !req || typeof req.then !== 'function') return req;
          return req.then(res => {
            noteGameUploadResult(uploadUrl, res && res.status, Date.now() - startedAt, null);
            return res;
          }, err => {
            noteGameUploadResult(uploadUrl, 0, Date.now() - startedAt, err);
            throw err;
          });
        };
        try { wrapped._pxHooked = true; } catch (e) {}
        w.fetch = wrapped;
      }
      const XO = w.XMLHttpRequest;
      if (XO && XO.prototype && !XO.prototype._pxOpenHooked) {
        const open = XO.prototype.open;
        XO.prototype.open = function (method, url) {
          try { this._pxUrl = url; this._pxMethod = method; } catch (e) {}
          return open.apply(this, arguments);
        };
        const send = XO.prototype.send;
        XO.prototype.send = function () {
          try {
            if (String(this._pxMethod || 'GET').toUpperCase() === 'POST' && /\/acthero\/game\//.test(String(this._pxUrl || ''))) {
              noteGameUpload(this._pxUrl);
              const xhr = this;
              const url = this._pxUrl;
              const startedAt = Date.now();
              xhr.addEventListener('loadend', function () {
                noteGameUploadResult(url, xhr.status, Date.now() - startedAt, xhr.status === 0 ? 'network error' : null);
              }, { once: true });
            }
          } catch (e) {}
          return send.apply(this, arguments);
        };
        try { XO.prototype._pxOpenHooked = true; } catch (e) {}
      }
      return true;
    }, false);
  }

  /** 在游戏窗口里按可见文本点击元素（exact=true 时全等，否则包含）；找不到返回 false */
  function clickElByText(w, text, exact) {
    return safe(() => {
      const doc = w && w.document; if (!doc) return false;
      const els = Array.from(doc.querySelectorAll('button, div, span, a, li'));
      const hit = els.find(e => {
        if (e.offsetParent === null && !e.getClientRects().length) return false; // 不可见跳过
        const tx = (e.textContent || '').replace(/\s+/g, '');
        return exact ? tx === text : tx.indexOf(text) >= 0;
      });
      if (!hit) return false;
      return humanClick(hit);
    }, false);
  }

  /* ================= 配置读写（localStorage，跨 frame 共享） =================
   * v7.0：按功能分区组织，每一项都可独立开关。
   *
   *   ── 循环 ──   autoIdle / maxRounds
   *   ── 走位 ──   autoMove / dodge
   *   ── 选卡 ──   autoCard / cardAutoStrategy / skillPriority / skillPriorityOrder
   *   ── 增强 ──   boost / heal / lock / atkMul / hpMul / criticalRatio / doubleDamageRatio / skillDamageBuff
   *   ── 拾取 ──   autoPickup / pickupRadius
   *   ── 变速 ──   speedEnabled / speed
   *   ── 换英雄 ── heroSwitch / heroRoundsPer / heroAssets / heroLoop   （v7.1，默认关）
   */
  function defaultCfg() {
    return {
      // ── 低风险（v7.3.2）──
      stealth: true,               // 平稳总开关：攻击/拾取渐进；普通 HP 低于 2/3 后锁住；按上报密度约束捡物
      quietLog: true,              // 平稳开启时不往控制台打日志
      restEvery: 4,                // 每打几局歇一次（0 = 不歇）
      restMinMs: 22000,            // 休息下限
      restMaxMs: 70000,            // 休息上限
      // ── 循环 ──
      autoIdle: true,              // 自动循环总开关：开局 / 结算关闭 / 自动重开
      maxRounds: 0,                // 循环次数上限（0 = 不限）
      // ── 走位 ──
      autoMove: true,              // 自动走位总开关：移动 / 躲避 / 漫游
      dodge: true,                 // 威胁规避：碰撞 / 弹幕 / Boss
      seekGems: true,              // 无紧急威胁时主动去捡地上经验宝石（升级用）
      expMode: true,               // 经验模式：少逃、打完朝死人方向捡经验
      // ── 选卡 ──
      autoCard: true,              // 自动选卡
      cardAutoStrategy: true,      // true=交给内置四层评分策略；false=严格按下方手动顺序
      skillPriority: CONFIG.DEFAULT_SKILL_PRIORITY,   // 逗号分隔，兼容旧配置
      // 手动优先顺序（技能 key，数组顺序即优先级；cardAutoStrategy=false 时严格生效）
      skillPriorityOrder: CONFIG.SKILL_ALIASES.map(a => a.label),
      // ── 增强（平稳开启时不瞬间写满，改为动态接近同一配置目标）──
      boost: false,                // 属性增强总开关（按原值乘倍率，不写死攻击/血量）
      heal: true,                  // 固定策略：普通阶段锁 2/3；最终 Boss 锁 99999（保留字段兼容旧配置）
      lock: false,                 // 持续锁定（周期重写，防被游戏逻辑重置）
      atkMul: 1,                   // 攻击倍率（相对进战快照的原攻击）
      hpMul: 1,                    // 血量倍率（相对进战快照的原血上限）
      atk: CONFIG.ATK_DEFAULT,     // 旧字段，仅兼容迁移
      hp: CONFIG.HP_DEFAULT,
      criticalRatio: 0,            // 暴击率 0~1（0 = 不改动）
      doubleDamageRatio: 0,        // 双倍伤害率 0~1（0 = 不改动）
      skillDamageBuff: 0,          // 技能伤害加成（0 = 不改动）
      // ── 拾取 ──
      autoPickup: false,           // 全图拾取
      pickupRadius: CONFIG.PICKUP_DEFAULT,
      // ── 变速 ──
      speedEnabled: false,         // 变速齿轮总开关
      speed: 1,
      // ── 换英雄（v7.1）──
      heroSwitch: false,           // 自动换英雄总开关（默认关）
      heroRoundsPer: 3,            // 每个英雄打几局后换下一个
      heroAssets: '',              // 英雄名单（逗号分隔 asset；留空 = 当前全部 13 个按顺序）
      heroLoop: true,              // 名单走完后回到第一个继续（关 = 停在最后一个）
      heroSwitchImmediate: true,  // 启用自动换英雄时，立即在主页切一次（让主页英雄第一时间反映选择）
    };
  }

  // 旧脚本配置迁移：v4.0 helper + v1.0 属性增强 → v7.0 统一配置
  // 只在没有 v7.0 配置时执行一次；两边字段语义一致的可直接搬，语义不同的按下面规则换算。
  function migrateLegacyCfg() {
    return safe(() => {
      if (localStorage.getItem(CONFIG.CFG_KEY)) return null;   // 已有新配置，不迁移
      const out = {};
      let found = false;
      // ① helper v4.0
      let idle = null;
      try { idle = JSON.parse(localStorage.getItem(['douyu','idle','v3','cfg'].join('_')) || 'null'); } catch (e) { idle = null; }
      if (idle && typeof idle === 'object') {
        found = true;
        if (typeof idle.maxRounds === 'number') out.maxRounds = idle.maxRounds;
        if (typeof idle.speed === 'number') out.speed = idle.speed;
        if (typeof idle.skillPriority === 'string') out.skillPriority = idle.skillPriority;
        if (typeof idle.dodge === 'boolean') out.dodge = idle.dodge;
        if (typeof idle.autoMove === 'boolean') out.autoMove = idle.autoMove;
        // v4.0 没有循环/选卡开关，默认全开
      }
      // ② 属性增强 v1.0
      let boost = null;
      try { boost = JSON.parse(localStorage.getItem(['mk','boost','cfg','v1'].join('_')) || 'null'); } catch (e) { boost = null; }
      if (boost && typeof boost === 'object') {
        found = true;
        if (typeof boost.enabled === 'boolean') out.boost = boost.enabled;
        if (typeof boost.atk === 'number') out.atk = boost.atk;
        if (typeof boost.hp === 'number') out.hp = boost.hp;
        // 原「拾取范围」并入统一的 pickupRadius
        if (typeof boost.radius === 'number') out.pickupRadius = boost.radius;
        if (typeof boost.heal === 'boolean') out.heal = boost.heal;
        if (typeof boost.lock === 'boolean') out.lock = boost.lock;
        if (typeof boost.criticalRatio === 'number') out.criticalRatio = boost.criticalRatio;
        if (typeof boost.doubleDamageRatio === 'number') out.doubleDamageRatio = boost.doubleDamageRatio;
        if (typeof boost.skillDamageBuff === 'number') out.skillDamageBuff = boost.skillDamageBuff;
        // 原倍速：>1 表示用户确实在用变速 → 迁移倍率并打开开关；=1 则保持关闭（避免无谓改写 rAF）
        if (typeof boost.speed === 'number' && boost.speed > 1) { out.speed = boost.speed; out.speedEnabled = true; }
      }
      if (!found) return null;
      const merged = Object.assign(defaultCfg(), out);
      saveCfg(merged);
      LOG('已从旧脚本配置迁移: ' + JSON.stringify(out));
      return merged;
    }, null);
  }

  function loadCfg() {
    return safe(() => {
      let raw = localStorage.getItem(CONFIG.CFG_KEY);
      if (!raw) {
        try { raw = localStorage.getItem(['mk','all','in','one','cfg','v7'].join('_')); } catch (e) { raw = null; }
      }
      if (!raw) {
        const migrated = migrateLegacyCfg();
        if (!migrated) return defaultCfg();
        migrated.atkMul = normalizeStatMul(absToMul(migrated.atk, CONFIG.ATK_DEFAULT));
        migrated.hpMul = normalizeStatMul(absToMul(migrated.hp, CONFIG.HP_DEFAULT));
        migrated.atk = Math.round(CONFIG.ATK_DEFAULT * migrated.atkMul);
        migrated.hp = Math.round(CONFIG.HP_DEFAULT * migrated.hpMul);
        saveCfg(migrated);
        return migrated;
      }
      const c = JSON.parse(raw);
      const cfg = Object.assign(defaultCfg(), c);
      // v7.3.3：变速已从脚本移除，旧配置里开着的倍速一律关掉
      cfg.speedEnabled = false;
      cfg.speed = 1;
      // v8.4：攻击/血量改为原值倍率。旧配置里的绝对攻击/血量按游戏原值换算一次。
      cfg.atkMul = normalizeStatMul(typeof c.atkMul === 'number' ? c.atkMul : absToMul(c.atk, CONFIG.ATK_DEFAULT));
      cfg.hpMul = normalizeStatMul(typeof c.hpMul === 'number' ? c.hpMul : absToMul(c.hp, CONFIG.HP_DEFAULT));
      cfg.atk = Math.round(CONFIG.ATK_DEFAULT * cfg.atkMul);
      cfg.hp = Math.round(CONFIG.HP_DEFAULT * cfg.hpMul);
      // v7.0.1：手动顺序数组是优先数据源，顺手把逗号字符串同步成一致，
      // 保证回退路径（数组缺失时）与面板显示拿到的仍是同一套顺序。
      if (Array.isArray(cfg.skillPriorityOrder) && cfg.skillPriorityOrder.length) {
        cfg.skillPriority = cfg.skillPriorityOrder.join(',');
      }
      return cfg;
    }, defaultCfg());
  }
  function saveCfg(cfg) {
    return safe(() => { localStorage.setItem(CONFIG.CFG_KEY, JSON.stringify(cfg)); return true; }, false);
  }

  /** 倍率夹紧（不读 stealth，给读配置用） */
  function normalizeStatMul(v) {
    let n = Number(v);
    if (!isFinite(n) || n < CONFIG.MUL_MIN) n = CONFIG.MUL_MIN;
    n = Math.round(n * 100) / 100;
    return Math.max(CONFIG.MUL_MIN, Math.min(CONFIG.MUL_MAX, n));
  }
  /** 运行时倍率：平稳模式下额外封顶，避免写成离谱数字 */
  function clampStatMul(v) {
    const n = normalizeStatMul(v);
    const cap = stealthOn() ? CONFIG.STEALTH_MUL_MAX : CONFIG.MUL_MAX;
    return Math.max(CONFIG.MUL_MIN, Math.min(cap, n));
  }
  /** 旧绝对数值 → 倍率。≤ MUL_MAX 的当作已经是倍率；更大的按游戏原值换算。 */
  function absToMul(abs, nativeDefault) {
    const n = Number(abs);
    if (!isFinite(n) || n <= 0) return 1;
    if (n <= CONFIG.MUL_MAX) return n;
    const base = nativeDefault > 0 ? nativeDefault : 1;
    return normalizeStatMul(n / base);
  }

  function historyStorage() {
    return safe(() => (window.top && window.top.localStorage) || localStorage, localStorage);
  }
  function loadBattleHistory() {
    return safe(() => {
      const arr = JSON.parse(historyStorage().getItem(CONFIG.HISTORY_KEY) || '[]');
      return Array.isArray(arr) ? arr.slice(0, CONFIG.HISTORY_MAX) : [];
    }, []);
  }
  function saveBattleHistory(list) {
    const trimmed = (Array.isArray(list) ? list : []).slice(0, CONFIG.HISTORY_MAX);
    safe(() => historyStorage().setItem(CONFIG.HISTORY_KEY, JSON.stringify(trimmed)), null);
    state.battleHistory = trimmed;
    safe(() => { SHARED.battleHistory = trimmed; }, null);
    return trimmed;
  }
  function firstFinite(values, fallback) {
    for (let i = 0; i < values.length; i++) {
      const n = Number(values[i]);
      if (isFinite(n)) return n;
    }
    return fallback;
  }
  function compactSkillList(items) {
    if (!Array.isArray(items)) return [];
    return items.filter(Boolean).slice(0, 8).map(x => ({
      skillType: firstFinite([x.skillType, x.id, x.type], null),
      level: firstFinite([x.level, x.lv], 0),
      name: String(x.name || (x.presentation && x.presentation.name) || ''),
    }));
  }

  /** 读取只读局内模型；不依赖 UI 文案，也不修改游戏状态。 */
  function readFightTelemetry(w, fightS) {
    return safe(() => {
      if (!w || typeof w.M !== 'function') return null;
      const fm = w.M('fight');
      if (!fm) return null;
      const player = fm.player || {};
      const pd = player.data || player;
      const second = Math.max(0, firstFinite([fm.second, fm.time, fightS && fightS.second], 0));
      const maxSecond = Math.max(1, firstFinite([fm.maxSecond], 480));
      const boss = second >= maxSecond || !!state.finalBossActive;
      const left = boss ? Math.max(0, 300 - (second - maxSecond)) : Math.max(0, maxSecond - second);
      const hp = firstFinite([pd.HP, pd.hp, player.HP, state.playerHP], null);
      const maxHP = firstFinite([pd.default && pd.default.HP, pd.maxHP, boostStats && boostStats.curMaxHP], null);
      const exp = Math.max(0, firstFinite([player.exp, pd.exp, fm.exp], 0));
      const nextExp = Math.max(0, firstFinite([player.nextExp, pd.nextExp, fm.nextExp], 0));
      const stats = {
        second: second,
        maxSecond: maxSecond,
        phase: boss ? 'boss' : 'waves',
        phaseLabel: boss ? 'Boss讨伐' : 'Boss来袭',
        phaseLeft: left,
        level: Math.max(1, firstFinite([player.level, pd.level, fm.level], 1)),
        exp: exp,
        nextExp: nextExp,
        expPct: nextExp > 0 ? Math.max(0, Math.min(100, Math.round(exp / nextExp * 100))) : 0,
        kills: Math.max(0, firstFinite([fm.kill, fm.kills, fm.killCount], 0)),
        gold: Math.max(0, firstFinite([fm.reward && fm.reward.prop && fm.reward.prop.gold, fm.gold], 0)),
        hp: hp,
        maxHP: maxHP,
        result: fm.result == null ? null : fm.result,
        leftClearSkillNum: firstFinite([fightS && fightS.leftClearSkillNum], null),
        leftReviveNum: firstFinite([fightS && fightS.leftReviveNum], null),
        skills: compactSkillList(safe(() => fm.getSkills(true), [])),
        at: Date.now(),
      };
      state.battleStats = stats;
      if (state.currentBattle && !state.currentBattle.finalized && hp !== null) {
        state.currentBattle.minHP = state.currentBattle.minHP == null ? hp : Math.min(state.currentBattle.minHP, hp);
      }
      return stats;
    }, null);
  }

  function beginBattleHistory(w, fightS) {
    const t = readFightTelemetry(w, fightS) || {};
    state.currentBattle = {
      id: Date.now() + ':' + (state.rounds || 0),
      round: state.rounds || 0,
      stage: normalizeStage(state.currentStage),
      heroAsset: state.heroAsset || currentHeroAsset(w) || null,
      hero: heroLabelOf(state.heroAsset || currentHeroAsset(w) || ''),
      heroLevel: normalizeHeroLevel(state.heroLevel),
      startedAt: Date.now(),
      dodgeBase: state.dodges || 0,
      pickBase: state.picks ? state.picks.length : 0,
      minHP: t.hp == null ? null : t.hp,
      finalized: false,
    };
  }

  function summarizeRewards(fm) {
    const raw = safe(() => fm.serverAwardList || (fm.reward && fm.reward.serverItems) || [], []);
    if (!Array.isArray(raw)) return [];
    return raw.filter(Boolean).slice(0, 10).map(x => ({
      id: x.id == null ? (x.propType == null ? null : x.propType) : x.id,
      count: firstFinite([x.count, x.num, x.amount], 1),
      name: String(x.name || x.propName || ''),
    }));
  }

  function finalizeBattleHistory(w, reason) {
    return safe(() => {
      const cur = state.currentBattle;
      if (!cur || cur.finalized) return false;
      const fightS = getFightS(w);
      const t = readFightTelemetry(w, fightS) || state.battleStats || {};
      const fm = (w && typeof w.M === 'function') ? w.M('fight') : null;
      cur.finalized = true;
      const row = {
        id: cur.id, round: cur.round, stage: cur.stage,
        heroAsset: cur.heroAsset, hero: cur.hero, heroLevel: cur.heroLevel,
        startedAt: cur.startedAt, endedAt: Date.now(), reason: reason || '结束',
        duration: Math.round(firstFinite([t.second, (Date.now() - cur.startedAt) / 1000], 0)),
        result: t.result == null ? null : ((typeof t.result === 'string' || typeof t.result === 'number' || typeof t.result === 'boolean')
          ? t.result : String(t.result.code == null ? (t.result.result == null ? '已结束' : t.result.result) : t.result.code)),
        battleLevel: t.level || 1, expPct: t.expPct || 0,
        kills: t.kills || 0, gold: t.gold || 0, minHP: cur.minHP,
        dodges: Math.max(0, (state.dodges || 0) - (cur.dodgeBase || 0)),
        picks: Math.max(0, (state.picks ? state.picks.length : 0) - (cur.pickBase || 0)),
        skills: t.skills || [], rewards: summarizeRewards(fm || {}),
        uploads: Object.assign({}, state.uploadRound || {}),
      };
      const list = [row].concat(state.battleHistory || loadBattleHistory()).filter((x, i, a) =>
        x && a.findIndex(y => y && y.id === x.id) === i
      );
      saveBattleHistory(list);
      return true;
    }, false);
  }

  /** 常用开关读取（各处逻辑统一走这里，避免直接读 cfg 时漏判 undefined） */
  const flagOn = (key, def) => {
    const cfg = state.cfg || defaultCfg();
    // 平稳模式：这些开关不走「瞬间写满」分支；applyDriftStats / 高频 HP 守卫
    // 仍会读取原始配置，并动态接近用户设置的最终目标。
    if (cfg.stealth !== false) {
      if (key === 'boost' || key === 'heal' || key === 'lock' || key === 'speedEnabled' || key === 'autoPickup') return false;
    }
    const v = cfg[key];
    return (typeof v === 'boolean') ? v : def !== false;   // 未定义时按默认「开」
  };

  /* ================= 运行时状态（window._pxState 可查） ================= */
  const state = {
    startedAt: Date.now(),
    contextUrl: location.href,
    isGameFrame: false,
    gameWindowVia: null,
    active: false,                 // 本实例是否已接管
    phase: 'init',                 // init | starting | battle | ending | home | stopped
    _noBattleTicks: 0,             // 连续非战斗拍数（战斗退出需 ≥2 拍确认，防瞬时熄灭误计局）
    rounds: 0,                     // 累计开局轮数（重开计数）
    iframeFound: false,
    fightFound: false,
    pickupBoosts: 0,
    pickupRadius: null,
    popupSeen: 0,
    lastPickAt: 0,
    picks: [],
    skippedPopups: 0,
    lockedRecovers: 0,
    pausedResumes: 0,
    deathExits: 0,                 // 死亡时点击"结束游戏"次数
    stopCloses: 0,                 // 关闭结算弹窗次数
    moves: 0,                      // 战斗内移动驱动次数（规避/接近/漫游合计）
    roams: 0,                      // v4.0：无威胁持续漫游次数（VS 式走位，绝不站桩）
    maxRounds: 0,                  // 当前循环次数上限（0=无限）
    stoppedByLimit: false,         // 是否因达到循环次数上限而停止
    // ── v7.1：自动换英雄运行时状态 ──
    heroIdx: null,                 // 当前英雄在名单中的下标（null = 还未对齐过）
    heroAsset: null,               // 当前英雄 asset（脚本侧记忆，用于检测游戏侧被改动）
    currentStage: null,            // 开局前主页显示的当前闯关关卡（不是单局战斗等级）
    heroLevel: null,               // 当前出战英雄的养成等级（不是单局战斗等级）
    heroLevelAsset: null,          // heroLevel 对应的 asset，切英雄时防止短暂显示旧等级
    heroRoundBase: 0,              // 本英雄的起始轮数基准（已打轮数 = rounds - heroRoundBase）
    heroSwitches: 0,               // 累计换英雄次数
    heroLastAt: 0,                 // 最近一次换英雄时间戳
    heroLastMsg: '',               // 最近一次换英雄结果说明（面板/调试用）
    heroSwitchWasOn: false,        // 上一拍「自动换英雄」开关状态（用于检测启用瞬间）
    heroSwitchPending: false,      // 启用瞬间标记：下一拍主页无视局数立即切一次
    speed: 1,                      // v3.1：当前游戏速度（倍，1=正常）
    speedGearAt: null,             // v3.1：变速齿轮安装时间戳
    dodges: 0,                     // v3.2：规避动作启动次数（威胁出现→开始闪避）
    dodgeTurns: 0,                 // v3.2：处于规避状态的循环周期数
    threatBullets: 0,              // v3.2：最近一次检测到的威胁子弹数
    bossDist: null,                // v3.2：最近一次检测到的 Boss 距离（null=无 Boss）
    finalBossActive: false,        // 仅 isChallengeBoss；专供 99999 HP 护盾，不能包含小 Boss
    threatScannedAt: 0,            // 最近一次完整敌人/Boss 扫描时间，供 HP 守卫复用，避免重复遍历
    bossDash: false,               // v3.2：Boss 是否正在冲刺
    dodging: false,                // v3.2：当前是否处于规避状态
    dodgeOrbitDir: 0,              // v3.2：Boss 环绕走位的旋转方向（+1/-1，随机初始化）
    dodgeDir: null,                // v3.5：当前躲避方向记忆（{x,y}，用于平滑防抖）
    dodgeHoldUntil: 0,             // v3.6：躲避方向锁定截止时刻（期间沿用记忆方向）
    lastFleeAt: 0,                 // v3.5：最近一次进入逃离状态的时刻（接近冷却用）
    lastHP: null,                  // v3.6：最近一次采集的玩家 HP（受击检测快照）
    hurtAt: 0,                     // v3.6：最近一次受击时刻（HP 下降即记录）
    collisionEvades: 0,            // v3.3：碰撞规避次数（贴近敌人/ Boss 触发逃离）
    atkApproaches: 0,              // v3.3：主动接近攻击次数（向射程外敌人靠拢输出）
    nearEnemyD: null,              // v3.3：最近敌人距离（px，含 Boss）
    playerHP: null,                // v3.3：最近一次采集的玩家 HP
    fireJet: false,                // v4.9：是否持有「火焰喷射」临时拾取武器（需摇杆瞄准）
    lastError: null,
    restingUntil: 0,               // v7.3.2：局间休息截止时刻
    roundsSinceRest: 0,
    rests: 0,
    restCountedRound: -1,          // 已经计入休息的局号，防 ending↔home 来回把休息重开
    _startReadyAt: 0,              // 回主页后允许点开始的时刻
    _startLockUntil: 0,            // 点开始后的冷却截止
    _settleReadyAt: 0,
    _deathReadyAt: 0,
    _pauseReadyAt: 0,
    _lootSkipUntil: 0,
    uploadCounts: {},              // 对局接口累计次数（自动化测试观察用）
    uploadRound: {},               // 本局次数
    uploadLast: null,
    network: null,                 // 对局接口成功率、延迟和连续失败次数
    onlineCatalog: null,           // 官方 acthero_w.json 解析后的英雄/技能/卡片表
    catalogStatus: 'idle',
    catalogError: '',
    catalogLoadedAt: 0,
    battleStats: null,             // 当前局内等级/经验/击杀/计时等只读数据
    currentBattle: null,
    battleHistory: loadBattleHistory(),
    lastCardDecision: null,
    compatibility: null,
    compatibilityCheckedAt: 0,
    // 调试/测试暴露
    getSkillPriorityList: getSkillPriorityList,
    // v7.1：换英雄调试入口（都是函数声明，可提升，此处引用没问题）
    //   控制台执行 _pxState.heroProbe()      → 接口可用性 / 当前英雄 / 名单 / 下一个是谁
    //   控制台执行 _pxState.heroSwitchNow()  → 立刻切到名单里的下一个（不管配置开关）
    heroProbe: function () { return heroProbe(getGameWindow()); },
    heroSwitchNow: function () {
      const w = getGameWindow();
      const cfg = Object.assign(defaultCfg(), state.cfg || {}, { heroSwitch: true });
      return switchToNextHero(w, cfg, '控制台手动调用').then(r => { LOG('[换英雄] 手动切换结果: ' + r); return r; });
    },
  };
  window._pxState = state;

  /* ================= 跨实例 / 跨 iframe 重载的持久计数（v7.1.x 修复） =================
   * 问题：@match 命中 *.douyu.com/*，顶层直播间页面与游戏子 iframe 各跑一份实例，各自有
   *       独立 state。换英雄时 uiSwitchHeroTo 用 w.location.href 只重载游戏 iframe（顶层不重载），
   *       但活跃实例可能在重载后的新 iframe 抢到接管标志 → 翻转成「游戏 iframe 实例」，其 state
   *       是全新初始化（rounds=0）→ 局数 / 换英雄基准在每次换英雄后归零或跳变（"局数记录不对"）。
   * 修复：计数类关键状态放到 window.top._pxStore（同域，顶层不随 iframe 重载而消失），每个活跃
   *       实例每拍拉取最新值、结束时写回，保证换英雄重载 / 实例翻转后计数连续。顶层整页刷新时
   *       window.top 一并重建 → 计数自然归零（符合"手动刷新=重新开始"预期）。跨域兜底：取不到则
   *       退回每实例独立 state（即旧行为），不报错。 */
  const SHARED = (function () {
    try { return (window.top._pxStore = window.top._pxStore || {}); } catch (e) { return {}; }
  })();
  const SHARED_KEYS = ['rounds', 'maxRounds', 'stoppedByLimit', 'phase',
    'heroRoundBase', 'heroIdx', 'heroAsset', 'currentStage', 'heroLevel', 'heroLevelAsset', 'heroSwitches', 'heroLastAt',
    'heroLastMsg', 'heroSwitchWasOn', 'heroSwitchPending',
    'restingUntil', 'roundsSinceRest', 'rests', 'restCountedRound',
    'battleStats', 'battleHistory', 'lastCardDecision', 'network', 'compatibility'];
  function pullShared() { try { for (const k of SHARED_KEYS) if (SHARED[k] !== undefined) state[k] = SHARED[k]; } catch (e) {} }
  function pushShared() { try { for (const k of SHARED_KEYS) SHARED[k] = state[k]; } catch (e) {} }

  let catalogPromise = null;
  let catalogRetryAt = 0;
  function ensureOnlineCatalog(w) {
    if (state.onlineCatalog) return Promise.resolve(state.onlineCatalog);
    if (safe(() => SHARED.onlineCatalog, null)) {
      state.onlineCatalog = SHARED.onlineCatalog;
      state.catalogStatus = 'ok';
      return Promise.resolve(state.onlineCatalog);
    }
    if (catalogPromise) return catalogPromise;
    if (Date.now() < catalogRetryAt) return Promise.resolve(null);
    state.catalogStatus = 'loading';
    const fetcher = (w && typeof w.fetch === 'function') ? w.fetch.bind(w) : window.fetch.bind(window);
    catalogPromise = fetcher(CONFIG.ONLINE_CONFIG_URL, { cache: 'no-cache', credentials: 'omit' })
      .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(payload => {
        const d = payload && payload.data;
        if (!d || !Array.isArray(d.hero_config_list) || !Array.isArray(d.hero_skill_list)) throw new Error('配置结构不兼容');
        const skills = d.hero_skill_list.filter(Boolean).map(x => ({
          skillType: Number(x.skillType), name: String(x.name || ''),
          finalFormName: String(x.finalFormName || ''), description: String(x.des || ''),
          maxLevel: Array.isArray(x.skillUpgradeList) ? x.skillUpgradeList.length + 1 : 6,
        }));
        const skillMap = {};
        skills.forEach(x => { skillMap[x.skillType] = x; });
        const heroes = d.hero_config_list.filter(Boolean).map(x => {
          const t = Number(x.heroSkillType);
          const fallback = CONFIG.HERO_ROSTER.find(h => h.asset === String(x.id)) || {};
          return {
            asset: String(x.id), name: String(x.name || fallback.name || x.id),
            skillType: t, skill: fallback.skill || '', skillCn: (skillMap[t] && skillMap[t].name) || fallback.skillCn || '',
          };
        }).filter(x => x.asset && x.asset !== 'undefined');
        const choices = {};
        (d.hero_choose_skill_list || []).filter(Boolean).forEach(x => {
          choices[Number(x.skillType)] = {
            skillType: Number(x.skillType), name: String(x.skillName || ''),
            maxLevel: Array.isArray(x.skillUpgradeList) ? x.skillUpgradeList.length : Number(x.limit) || 5,
          };
        });
        const catalog = { heroes: heroes, skills: skills, skillMap: skillMap, choices: choices, loadedAt: Date.now() };
        state.onlineCatalog = catalog;
        state.catalogStatus = 'ok';
        state.catalogLoadedAt = catalog.loadedAt;
        state.catalogError = '';
        safe(() => { SHARED.onlineCatalog = catalog; }, null);
        return catalog;
      })
      .catch(err => {
        state.catalogStatus = 'fallback';
        state.catalogError = String((err && err.message) || err || '加载失败');
        catalogRetryAt = Date.now() + 5 * 60 * 1000;
        catalogPromise = null;
        return null;
      });
    return catalogPromise;
  }

  function resourceUrls(w) {
    const urls = [];
    const add = u => { u = String(u || ''); if (u && urls.indexOf(u) < 0) urls.push(u); };
    [window, w].filter(Boolean).forEach(v => {
      safe(() => Array.from(v.document.scripts || []).forEach(s => add(s.src)), null);
      safe(() => v.performance.getEntriesByType('resource').forEach(e => add(e.name)), null);
    });
    return urls;
  }
  function auditCompatibility(w, force) {
    const now = Date.now();
    if (!force && state.compatibilityCheckedAt && now - state.compatibilityCheckedAt < 30000) return state.compatibility;
    const urls = resourceUrls(w);
    const frontUrl = urls.find(u => /\/assets\/index-[^/]+\.js(?:\?|$)/.test(u) && /vibe-lab/.test(u)) || '';
    const gameUrl = urls.find(u => /\/assets\/app\/index\.[^/]+\.js(?:\?|$)/.test(u)) || '';
    const frontBundle = (frontUrl.match(/\/assets\/(index-[^/?]+\.js)/) || [])[1] || '';
    const gameBundle = (gameUrl.match(/\/assets\/(app\/index\.[^/?]+\.js)/) || [])[1] || '';
    const missing = [];
    if (!safe(() => w.cc && w.cc.director && typeof w.cc.director.getScene === 'function', false)) missing.push('cc.director');
    if (!safe(() => typeof w.M === 'function', false)) missing.push('M(fight)');
    if (!safe(() => w.app && typeof w.app === 'object', false)) missing.push('app');
    const changed = !!((frontBundle && frontBundle !== CONFIG.EXPECTED_FRONT_BUNDLE) ||
      (gameBundle && gameBundle !== CONFIG.EXPECTED_GAME_BUNDLE));
    const compatibility = {
      status: missing.length ? 'warn' : (changed ? 'updated' : 'ok'),
      frontBundle: frontBundle || '未捕获', gameBundle: gameBundle || '未捕获',
      missing: missing, changed: changed, checkedAt: now,
    };
    state.compatibility = compatibility;
    state.compatibilityCheckedAt = now;
    return compatibility;
  }

  /* ================= 游戏窗口定位（v2.0 原逻辑） ================= */
  function isGameWindow(w) {
    return safe(() => !!(w && w.cc && w.cc.director && typeof w.cc.director.getScene === 'function'), false);
  }
  function getGameWindow() {
    if (isGameWindow(window)) return window;
    const frames = Array.from(document.querySelectorAll('iframe'));
    for (const f of frames) {
      const w = safe(() => f.contentWindow, null);
      if (w && isGameWindow(w)) return w;
    }
    return null;
  }

  /**
   * 只重载直播间里的游戏容器，不刷新顶层网页。
   * 配置与累计局数保存在顶层实例中，因此游戏重载后仍会保留；当前未完成对局会被中断。
   */
  function restartGameInterface() {
    return safe(() => {
      if (!isTopWindow()) return false;
      const frame = document.querySelector('iframe[src*="vibe-lab-act202608-game"]') ||
        document.querySelector('iframe[src*="magic-brother"]');
      if (!frame) return false;

      const w = safe(() => frame.contentWindow, null);
      if (w && activated) {
        // 顶层实例正在接管时先释放旧游戏窗口；新 iframe 就绪后由主循环重新竞争接管权。
        safe(() => { if (w._pxLock) w._pxLock = false; }, null);
        releaseGameResources(w);
        activated = false;
        state.active = false;
      }

      everInBattle = false;
      state.phase = 'init';
      state.battleStats = null;
      state.currentBattle = null;
      state._noBattleTicks = 0;
      state._startReadyAt = 0;
      state._startLockUntil = 0;
      state._settleReadyAt = 0;
      state._deathReadyAt = 0;
      state._pauseReadyAt = 0;
      state._lootSkipUntil = 0;
      safe(() => {
        SHARED.phase = 'init';
        SHARED.battleStats = null;
      }, null);

      // 同源时直接 reload；跨域或浏览器限制时，重设 iframe src 也只会导航该子页面。
      try {
        if (!w) throw new Error('missing game window');
        w.location.reload();
      } catch (e) {
        const src = frame.getAttribute('src') || frame.src;
        if (!src) return false;
        frame.setAttribute('src', src);
      }
      return true;
    }, false);
  }

  /* ================= 战斗/弹窗/玩家定位（v2.4 原逻辑） ================= */
  function getFightNode(w) {
    return safe(() => {
      const scene = w.cc.director.getScene();
      const cnv = scene && scene.getChildByName('Canvas');
      const par = cnv && cnv.getChildByName('parent');
      return (par && par.getChildByName('fight')) || null;
    }, null);
  }

  function getFightS(w) {
    return safe(() => {
      const fight = getFightNode(w);
      if (!fight) return null;
      return (fight._components || []).filter(Boolean)
        .find(x => x && typeof x.getServerSkillChoiceOptions === 'function') || null;
    }, null);
  }

  // 暂停/死亡弹窗 fightPause（v2.4：两个挂载位置都查，实测在 popupParent 下）
  function getPauseNode(w) {
    return safe(() => {
      const scene = w.cc.director.getScene();
      if (!scene) return null;
      const cnv = scene.getChildByName('Canvas');
      const candidates = [];
      const pp = cnv && cnv.getChildByName('popupParent');
      if (pp) candidates.push(pp.getChildByName('fightPause'));
      const par = cnv && cnv.getChildByName('parent');
      if (par) candidates.push(par.getChildByName('fightPause'));
      for (const n of candidates) {
        if (n && n.active) return n;
      }
      return null;
    }, null);
  }

  function getPopupNode(w) {
    const byPath = safe(() => {
      const scene = w.cc.director.getScene();
      const canvas = scene && scene.getChildByName('Canvas');
      const pp = canvas && canvas.getChildByName('popupParent');
      if (!pp || !pp.children) return null;
      return (pp.children || []).filter(Boolean).find(n => n.name === 'fightUpLevel' && n.active) || null;
    }, null);
    if (byPath) return byPath;
    return safe(() => {
      const scene = w.cc.director.getScene();
      if (!scene) return null;
      let found = null;
      const walk = (n) => {
        if (found || !n) return;
        if (n.name === 'fightUpLevel' && n.active) { found = n; return; }
        const cs = n.children;
        if (cs) for (let i = 0; i < cs.length; i++) walk(cs[i]);
      };
      walk(scene);
      return found;
    }, null);
  }

  function getPopupComp(node) {
    return safe(() => (node._components || []).filter(Boolean)
      .find(c => c && Array.isArray(c.cardItems) && typeof c.selectCard === 'function'), null);
  }

  function findPlayerCtl(w) {
    const byPath = safe(() => {
      const fight = getFightNode(w);
      const fp = fight && fight.getChildByName('parent');
      const rp = fp && fp.getChildByName('roleParent');
      const player = rp && rp.getChildByName('playerRole');
      const comp = player && (player._components || []).filter(Boolean)
        .find(c => c && typeof c.propRadius === 'number');
      return comp || null;
    }, null);
    if (byPath) return byPath;
    return safe(() => {
      const scene = w.cc.director.getScene();
      if (!scene) return null;
      let found = null;
      const walk = (n) => {
        if (found || !n) return;
        const comps = n._components || [];
        for (let i = 0; i < comps.length; i++) {
          const c = comps[i];
          if (c && typeof c.propRadius === 'number') { found = c; return; }
        }
        const cs = n.children;
        if (cs) for (let i = 0; i < cs.length; i++) walk(cs[i]);
      };
      walk(scene);
      return found;
    }, null);
  }

  /* ================= 拾取范围 / 全图拾取 ================= */
  /* ================= v7.0：属性增强引擎（原「属性增强」脚本内化） =================
   * 设计要点：
   *   1. 只有一个写入点 applyStats() —— 拾取半径不再由 boostPickup 与增强脚本各写一次。
   *   2. 使用「目标值 vs 实装值」比对，只在不一致时写入，避免每拍无谓赋值。
   *   3. 所有写操作由对应开关控制，关闭后不再改写，立即交还游戏自身数值管理。
   *
   * 【两个关键坑】（继承自增强脚本的实测结论）
   *   · 血条按 HP / default.HP 算比例，只改 HP 不改 default.HP 会让血条溢出失真
   *     → 两者同步修改。
   *   · 官方 setPropRadius(v) 内部有换算 propRadius = v*30+70（v 是格数，30px/格，
   *     70 是角色半径），setPropRadius(100) 得到的是 3070 而非 100
   *     → 本脚本直接写 propRadius 像素值，所见即所得。
   */
  const boostStats = {
    inFight: false, uid: '',
    curATK: null, curHP: null, curMaxHP: null, curRadius: null,
    nativeATK: null, nativeHP: null, nativeRadius: null,
    lastWantATK: null, lastWantHP: null, lastWantRadius: null,
    playerRef: null, playerKey: '',
    bossHpActive: false, bossHpTouched: false, bossHpWrites: 0,
    bossAtkActive: false, bossAtkWrites: 0,
    hpInitRound: -1,
    pickupInitialized: false,
    atkWrites: 0, hpWrites: 0, heals: 0, radiusWrites: 0,
    critWrites: 0, lastApplyAt: 0, lastError: null,
  };
  // 挂到 state 上，供 UI 面板（顶层页面）通过 iframe.contentWindow._pxState 读取
  try { state.boostStats = boostStats; } catch (e) {}

  /* 平稳模式的本局漂移状态。每局重置，不写入 localStorage。 */
  const drift = {
    fightKey: '',
    startedAt: 0,
    atk: null,
    radius: null,
    atkStart: null,
    radiusStart: null,
    atkTarget: null,
    radiusTarget: null,
    pickBase: 0,
    nativeRadius: null,
  };
  try { state.drift = drift; } catch (e) {}

  function resetDrift() {
    drift.fightKey = '';
    drift.startedAt = 0;
    drift.atk = null;
    drift.radius = null;
    drift.atkStart = null;
    drift.radiusStart = null;
    drift.atkTarget = null;
    drift.radiusTarget = null;
    drift.pickBase = 0;
    drift.nativeRadius = null;
  }

  function normalLockedHP(maxHP) {
    const max = (typeof maxHP === 'number' && maxHP > 0) ? maxHP : CONFIG.HP_DEFAULT;
    return Math.max(CONFIG.HP_MIN, Math.min(max, Math.round(max * CONFIG.NORMAL_HP_LOCK_RATIO)));
  }

  /** 当前配置对应的普通血量上限（最终 Boss 的 99999 临时护盾不参与原值快照）。 */
  function isPlausibleNativeHP(v) {
    return typeof v === 'number' && isFinite(v) && v > 0 &&
      v <= CONFIG.NATIVE_HP_SNAPSHOT_MAX && v !== CONFIG.BOSS_HP_TARGET;
  }

  function isPlausibleNativeRadius(v) {
    return typeof v === 'number' && isFinite(v) && v >= CONFIG.PICKUP_RADIUS_MIN &&
      v <= CONFIG.NATIVE_PICKUP_SNAPSHOT_MAX;
  }

  function configuredMaxHP(d) {
    const cfg = state.cfg || defaultCfg();
    const base = (typeof boostStats.nativeHP === 'number' && boostStats.nativeHP > 0)
      ? boostStats.nativeHP
      : ((d.default && isPlausibleNativeHP(d.default.HP))
        ? d.default.HP : CONFIG.HP_DEFAULT);
    const mul = cfg.boost === true ? normalizeStatMul(cfg.hpMul) : 1;
    return Math.max(CONFIG.HP_MIN, Math.min(CONFIG.HP_MAX, Math.round(base * mul)));
  }

  /** 最终 Boss 护盾结束后应恢复的正常攻击过程值。 */
  function configuredCurrentATK(d) {
    if (stealthOn() && typeof drift.atk === 'number' && isFinite(drift.atk)) {
      return Math.max(CONFIG.ATK_MIN, Math.min(CONFIG.ATK_MAX, Math.round(drift.atk)));
    }
    const cfg = state.cfg || defaultCfg();
    const base = (typeof boostStats.nativeATK === 'number' && boostStats.nativeATK > 0)
      ? boostStats.nativeATK
      : ((d.default && typeof d.default.ATK === 'number' && d.default.ATK > 0)
        ? d.default.ATK : CONFIG.ATK_DEFAULT);
    const mul = cfg.boost === true ? normalizeStatMul(cfg.atkMul) : 1;
    return Math.max(CONFIG.ATK_MIN, Math.min(CONFIG.ATK_MAX, Math.round(base * mul)));
  }

  /**
   * 轻量最终 Boss 探测，不依赖自动走位开关。
   * bossLevel > 0 也会命中小 Boss；HP 护盾只认 isChallengeBoss，不能复用通用 Boss 判定。
   */
  function hasActiveFinalBoss(w) {
    return safe(() => {
      const fight = getFightNode(w);
      const fp = fight && fight.getChildByName('parent');
      if (!fight || !fight.active || !fp) return false;
      const names = ['roleParent', 'roleParent2'];
      for (let ni = 0; ni < names.length; ni++) {
        const rp = fp.getChildByName(names[ni]);
        const children = (rp && rp.children) || [];
        for (let i = 0; i < children.length; i++) {
          const n = children[i];
          if (!n || !n.active || n.name !== 'enemyRole') continue;
          const comps = n._components || [];
          for (let j = 0; j < comps.length; j++) {
            const c = comps[j];
            if (!c || !c.data) continue;
            if (!!c.isChallengeBoss &&
                (typeof c.data.HP !== 'number' || c.data.HP > 0)) return true;
          }
        }
      }
      return false;
    }, false);
  }

  /**
   * 高频 HP 守卫：
   *   1. 普通阶段从初始化满血开始，让游戏自然扣血；低于上限 2/3 才补回 2/3；
   *   2. 小 Boss 仍走普通 2/3 规则；
   *   3. 最终 Boss 存活期间当前 HP 持续锁定 99999，default.HP 保持普通上限；
   *   4. 最终 Boss 消失后恢复到普通 2/3 锁血线。
   */
  function guardPlayerHP(w, p) {
    if (!p || !p.data) return false;
    const d = p.data;
    if (typeof d.HP !== 'number') return false;
    const boss = Date.now() - (state.threatScannedAt || 0) < 50
      ? state.finalBossActive === true
      : hasActiveFinalBoss(w);
    if (boss) {
      const hpTarget = Math.min(CONFIG.HP_MAX, CONFIG.BOSS_HP_TARGET);
      const normalMax = configuredMaxHP(d);
      const atkTarget = Math.max(configuredCurrentATK(d), CONFIG.FINAL_BOSS_ATK_TARGET);
      boostStats.bossHpActive = true;
      boostStats.bossAtkActive = true;
      boostStats.bossHpTouched = true;
      // default.HP 是游戏升级/被动成长的基准。写成 99999 会被游戏重算成 69984 一类值，
      // 随后又可能被脚本误当原值乘倍率，形成截图中的 209952。这里只改当前血量。
      if (d.default && d.default.HP !== normalMax) d.default.HP = normalMax;
      if (d.HP !== hpTarget) { d.HP = hpTarget; boostStats.heals++; boostStats.bossHpWrites++; }
      if (d.ATK !== atkTarget) { d.ATK = atkTarget; boostStats.bossAtkWrites++; }
      boostStats.curHP = d.HP;
      boostStats.curMaxHP = normalMax;
      boostStats.curATK = d.ATK;
      return true;
    }

    const maxHP = configuredMaxHP(d);
    const lockedHP = normalLockedHP(maxHP);
    if (boostStats.bossHpActive || boostStats.bossAtkActive) {
      const restoreATK = configuredCurrentATK(d);
      boostStats.bossHpActive = false;
      boostStats.bossAtkActive = false;
      if (d.default) d.default.HP = maxHP;
      d.HP = lockedHP;
      d.ATK = restoreATK;
      boostStats.heals++;
      boostStats.curHP = d.HP;
      boostStats.curMaxHP = maxHP;
      boostStats.curATK = d.ATK;
      return true;
    }

    if (boostStats.hpInitRound !== (state.rounds || 0)) {
      boostStats.hpInitRound = state.rounds || 0;
      if (d.default && d.default.HP !== maxHP) d.default.HP = maxHP;
      if (d.HP !== maxHP) { d.HP = maxHP; boostStats.heals++; }
      boostStats.curHP = d.HP;
      boostStats.curMaxHP = maxHP;
      return true;
    }
    if (d.HP < lockedHP) {
      d.HP = lockedHP;
      boostStats.heals++;
      boostStats.curHP = d.HP;
      boostStats.curMaxHP = maxHP;
      return true;
    }
    return false;
  }

  function publishBoostView(p, d) {
    boostStats.curATK = d.ATK;
    boostStats.curHP = d.HP;
    boostStats.curMaxHP = (d.default && d.default.HP) || null;
    boostStats.curRadius = p.propRadius;
    state.pickupRadius = p.propRadius;
  }

  /**
   * 平稳模式的动态数值：
   *   HP  —— 普通场景由游戏自然扣血，低于初始化上限的 2/3 后由高频守卫锁住
   *   ATK —— 一段一段接近目标；开启增强时最终值 = 进战原值 × 面板倍率
   *   拾取—— 未开启时保持游戏初始范围；开启后分段接近面板拾取范围
   * 未开启对应增强时不回写，完整保留游戏自身的属性卡成长。
   */
  function applyDriftStats(p, d) {
    const now = Date.now();
    const cfg = state.cfg || defaultCfg();
    const key = String(p.uid || boostStats.uid || '') + ':' + (state.rounds || 0);
    if (drift.fightKey !== key) {
      resetDrift();
      drift.fightKey = key;
      drift.startedAt = now;
      captureNativeStats(d, false);
      if (boostStats.nativeRadius == null && p.propRadius !== boostStats.lastWantRadius) {
        boostStats.nativeRadius = isPlausibleNativeRadius(p.propRadius)
          ? p.propRadius : CONFIG.PICKUP_DEFAULT;
      }
      const r = boostStats.nativeRadius || CONFIG.PICKUP_DEFAULT;
      drift.nativeRadius = r;
      drift.atk = (typeof boostStats.nativeATK === 'number') ? boostStats.nativeATK : d.ATK;
      drift.radius = r;
      drift.atkStart = drift.atk;
      drift.radiusStart = drift.radius;
      drift.pickBase = (state.picks && state.picks.length) || 0;
    }

    const maxHP = configuredMaxHP(d);
    if (!boostStats.bossHpActive && d.default && d.default.HP !== maxHP) {
      d.default.HP = maxHP;
      boostStats.hpWrites++;
      boostStats.lastWantHP = maxHP;
    }
    if (typeof d.HP === 'number') {
      if (d.HP > maxHP) d.HP = maxHP;
    }

    const picked = (state.picks && state.picks.length) || 0;
    const gainedLevels = Math.max(0, picked - (drift.pickBase || 0));
    const progress = Math.max(0, Math.min(1, gainedLevels / CONFIG.STAT_LEVELS_TO_TARGET));

    // 攻击：开启增强才按升级进度写入；关闭时完全交还游戏自身攻击卡成长。
    const baseATK = boostStats.nativeATK;
    if (typeof baseATK === 'number' && baseATK > 0) {
      if (cfg.boost === true) {
        const targetATK = Math.max(CONFIG.ATK_MIN,
          Math.min(CONFIG.ATK_MAX, Math.round(baseATK * normalizeStatMul(cfg.atkMul))));
        const wantATK = Math.round(baseATK + (targetATK - baseATK) * progress);
        drift.atk = wantATK;
        drift.atkTarget = targetATK;
        if (d.ATK !== wantATK) {
          d.ATK = wantATK;
          if (d.default) d.default.ATK = wantATK;
          boostStats.atkWrites++;
        }
        boostStats.lastWantATK = wantATK;
      } else {
        if (boostStats.lastWantATK != null && d.ATK === boostStats.lastWantATK) d.ATK = baseATK;
        if (d.default && boostStats.lastWantATK != null && d.default.ATK === boostStats.lastWantATK) {
          d.default.ATK = baseATK;
        }
        boostStats.lastWantATK = null;
        drift.atk = (typeof d.ATK === 'number' && d.ATK > 0) ? d.ATK : baseATK;
        drift.atkTarget = null;
      }
    }

    // 普通拾取：不依赖「全图拾取」开关，始终随升级从本局原值走向面板目标。
    // 「全图拾取」是独立强制模式，会在 applyStats() 的非漂移分支直接写最大范围。
    const baseR = (typeof drift.nativeRadius === 'number' && drift.nativeRadius > 0)
      ? drift.nativeRadius : CONFIG.PICKUP_DEFAULT;
    const configuredR = Number(cfg.pickupRadius);
    const targetR = isFinite(configuredR) && configuredR > 0
      ? Math.max(CONFIG.PICKUP_RADIUS_MIN, Math.min(CONFIG.PICKUP_RADIUS_MAX, Math.round(configuredR)))
      : baseR;
    let wantR = Math.round(baseR + (targetR - baseR) * progress);
    // 游戏自己的范围卡刚改变数值时保留其收益，但仍不超过面板最终目标。
    if (p.propRadius !== boostStats.lastWantRadius && typeof p.propRadius === 'number') {
      wantR = Math.max(wantR, Math.min(targetR, p.propRadius));
    }
    drift.radius = wantR;
    drift.radiusTarget = targetR;
    if (p.propRadius !== wantR) {
      p.propRadius = wantR;
      boostStats.radiusWrites++;
      state.pickupBoosts++;
    }
    boostStats.lastWantRadius = wantR;

    publishBoostView(p, d);
    return true;
  }

  /**
   * 取得「玩家数据对象」——需同时具备 data（ATK/HP）与 propRadius（拾取范围）。
   * 两个来源在不同注入位置下可用性不同，这里做多级兜底：
   *   ① findPlayerCtl 找到的 playerRole 组件（走位逻辑用的就是它，优先）
   *   ② fight 组件的 .player（属性增强脚本原本用这个）
   *   ③ 场景栈遍历，找同时有 data.ATK 与 propRadius 的组件
   */
  function getPlayerObj(w) {
    const ok = (o) => !!(o && o.data && typeof o.propRadius === 'number');
    const c1 = safe(() => findPlayerCtl(w), null);
    if (ok(c1)) return c1;
    const c2 = safe(() => getFightS(w) && getFightS(w).player, null);
    if (ok(c2)) return c2;
    return safe(() => {
      const scene = w.cc.director.getScene();
      if (!scene) return null;
      let found = null;
      const stack = [scene];
      let guard = 0;
      while (stack.length && guard++ < 30000) {
        const n = stack.pop();
        if (!n) continue;
        const comps = n._components || [];
        for (let i = 0; i < comps.length; i++) { if (ok(comps[i])) { found = comps[i]; break; } }
        if (found) break;
        const cs = n.children;
        if (cs) for (let i = 0; i < cs.length; i++) stack.push(cs[i]);
      }
      return found;
    }, null);
  }

  function getPickupRadius() {
    // 只供「全图拾取」强制模式使用；普通目标值由 applyDriftStats() 渐进处理。
    return CONFIG.PICKUP_RADIUS_MAX;
  }

  /** 记下进战当时的原攻击/原血上限。只在还没快照、或强制刷新时取游戏当前值。 */
  function captureNativeStats(d, force) {
    if (force || boostStats.nativeATK == null) {
      const a = (d.default && typeof d.default.ATK === 'number' && d.default.ATK > 0) ? d.default.ATK : d.ATK;
      // 跳过脚本自己写上去的值，避免下一局把漂移后的攻击当成原值再叠一层
      if (typeof a === 'number' && a > 0 && a !== boostStats.lastWantATK) boostStats.nativeATK = a;
    }
    if (force || boostStats.nativeHP == null) {
      const h = (d.default && typeof d.default.HP === 'number' && d.default.HP > 0) ? d.default.HP : d.HP;
      // Boss 护盾写过本局后，游戏可能把 99999 重算成 69984 一类中间值；这些值都不能回灌为原始 HP。
      if (!boostStats.bossHpTouched && isPlausibleNativeHP(h) && h !== boostStats.lastWantHP) {
        boostStats.nativeHP = h;
      } else if (boostStats.nativeHP == null) {
        boostStats.nativeHP = CONFIG.HP_DEFAULT;
      }
    }
  }

  /**
   * 锁技能出手间隔。游戏没有独立「攻速」被动卡；出手变快是因为主动技能升级会改 defCd
   *（火球 3→0.5，陨石最终 cd=0）。第一次见到某个技能时记下间隔，之后只许跟、不许缩短。
   */
  function lockSkillCadence(p) {
    return safe(() => {
      if (!p) return 0;
      const seen = [];
      if (Array.isArray(p.skills)) {
        for (let i = 0; i < p.skills.length; i++) {
          if (p.skills[i]) seen.push(p.skills[i]);
        }
      }
      const comps = p.node && p.node._components;
      if (comps) {
        for (let i = 0; i < comps.length; i++) {
          const c = comps[i];
          if (!c || seen.indexOf(c) >= 0) continue;
          if (typeof c.defCd === 'number' || typeof c.hurtCd === 'number') seen.push(c);
        }
      }
      let n = 0;
      for (let i = 0; i < seen.length; i++) {
        const s = seen[i];
        if (typeof s.defCd === 'number') {
          if (s.defCd > 0 && (s._pxBaseCd == null || s.defCd > s._pxBaseCd)) s._pxBaseCd = s.defCd;
          if (s._pxBaseCd != null && s.defCd < s._pxBaseCd) { s.defCd = s._pxBaseCd; n++; }
        }
        if (typeof s.hurtCd === 'number') {
          if (s.hurtCd > 0 && (s._pxBaseHurtCd == null || s.hurtCd > s._pxBaseHurtCd)) s._pxBaseHurtCd = s.hurtCd;
          if (s._pxBaseHurtCd != null && s.hurtCd < s._pxBaseHurtCd) { s.hurtCd = s._pxBaseHurtCd; n++; }
        }
      }
      return n;
    }, 0);
  }

  /** 战斗内属性重写。攻击/血量只按原值乘倍率，不写成固定数字。 */
  function applyStats(w) {
    return safe(() => {
      // v7.0.2：休眠实例不得改写游戏数据（详见 ownsGame 注释）
      if (!ownsGame()) return false;
      const p = getPlayerObj(w);
      if (!p || !p.data) { boostStats.inFight = false; return false; }
      boostStats.inFight = true;
      boostStats.lastApplyAt = Date.now();
      const d = p.data;

      // getPlayerObj 的来源可能在 playerRole / fight.player 之间切换，组件引用变化不代表换了玩家。
      // 只按稳定身份字段重置快照，避免在 Boss 护盾期间把临时 HP 重新初始化成倍率基数。
      const playerKey = String(p.uid || d.uid || d.hid || d.hcid || state.heroAsset || 'unknown');
      const playerChanged = !boostStats.playerRef ||
        (playerKey !== 'unknown' && boostStats.playerKey && playerKey !== boostStats.playerKey);
      if (playerChanged) {
        boostStats.playerRef = p;
        boostStats.playerKey = playerKey;
        boostStats.uid = p.uid || '';
        boostStats.nativeATK = null;
        boostStats.nativeHP = null;
        boostStats.nativeRadius = null;
        boostStats.lastWantATK = null;
        boostStats.lastWantHP = null;
        boostStats.lastWantRadius = null;
        boostStats.bossHpActive = false;
        boostStats.bossAtkActive = false;
        boostStats.bossHpTouched = false;
        boostStats.hpInitRound = -1;
        boostStats.pickupInitialized = false;
        resetDrift();
        LOG('[增强] 新战斗玩家 uid=' + (p.uid || '-') + '，原值已清空待快照');
      } else {
        boostStats.playerRef = p;
      }

      const cfg = state.cfg || defaultCfg();
      const boosting = flagOn('boost');
      const drifting = stealthOn() && !boosting && !flagOn('heal') && !flagOn('autoPickup');
      if (!boostStats.pickupInitialized) {
        boostStats.nativeRadius = isPlausibleNativeRadius(p.propRadius)
          ? p.propRadius : CONFIG.PICKUP_DEFAULT;
        // 只在本局初始化时清理旧脚本遗留的 190/210；后续游戏合法升级不再被当成异常。
        if (!isPlausibleNativeRadius(p.propRadius)) p.propRadius = boostStats.nativeRadius;
        boostStats.pickupInitialized = true;
      }

      // 增强关闭：把上次乘上去的值还原成快照，再跟游戏原值走。
      // 否则关掉后客户端仍留着 1.5 倍，再开就会叠乘。
      // 平稳漂移自己管 ATK/HP，这里不能每拍强制还原，否则涨上去的攻击会被打回原值。
      if (!boosting && !drifting) {
        if (boostStats.lastWantATK != null && boostStats.nativeATK != null) {
          if (d.ATK === boostStats.lastWantATK) d.ATK = boostStats.nativeATK;
          if (d.default && d.default.ATK === boostStats.lastWantATK) d.default.ATK = boostStats.nativeATK;
        }
        if (boostStats.lastWantHP != null && boostStats.nativeHP != null) {
          if (d.default && d.default.HP === boostStats.lastWantHP) d.default.HP = boostStats.nativeHP;
          if (typeof d.HP === 'number' && d.HP > boostStats.nativeHP) d.HP = boostStats.nativeHP;
        }
        captureNativeStats(d, true);
        boostStats.lastWantATK = null;
        boostStats.lastWantHP = null;
      } else {
        captureNativeStats(d, false);
      }

      if (!drifting && !flagOn('autoPickup') && boostStats.lastWantRadius != null &&
          boostStats.nativeRadius != null) {
        if (p.propRadius === boostStats.lastWantRadius) p.propRadius = boostStats.nativeRadius;
        boostStats.lastWantRadius = null;
      }

      // 平稳：攻击和拾取分段接近目标；HP 由统一高频守卫执行普通 2/3 / 最终 Boss 99999。
      if (drifting) {
        const ok = applyDriftStats(p, d);
        guardPlayerHP(w, p);
        publishBoostView(p, d);
        lockSkillCadence(p);
        return ok;
      }

      // ── 攻击力：原值 × 倍率。1 倍不写，避免无谓改字段。 ──
      if (boosting) {
        const atkMul = clampStatMul(cfg.atkMul);
        const baseATK = boostStats.nativeATK;
        if (atkMul > 1.001 && typeof baseATK === 'number' && baseATK > 0) {
          const wantATK = Math.max(CONFIG.ATK_MIN, Math.min(CONFIG.ATK_MAX, Math.round(baseATK * atkMul)));
          if (d.ATK !== wantATK) { d.ATK = wantATK; boostStats.atkWrites++; }
          if (d.default && d.default.ATK !== wantATK) d.default.ATK = wantATK;
          boostStats.lastWantATK = wantATK;
        } else if (boostStats.lastWantATK != null && boostStats.nativeATK != null) {
          if (d.ATK === boostStats.lastWantATK) d.ATK = boostStats.nativeATK;
          if (d.default && d.default.ATK === boostStats.lastWantATK) d.default.ATK = boostStats.nativeATK;
          boostStats.lastWantATK = null;
        }
        // 进阶属性（0 = 不改动，保留游戏自身设定）。攻速相关字段一律不写。
        if (cfg.criticalRatio > 0 && d.criticalRatio !== cfg.criticalRatio) { d.criticalRatio = cfg.criticalRatio; boostStats.critWrites++; }
        if (cfg.doubleDamageRatio > 0 && d.doubleDamageRatio !== cfg.doubleDamageRatio) d.doubleDamageRatio = cfg.doubleDamageRatio;
        if (cfg.skillDamageBuff > 0 && d.skillDamageBuff !== cfg.skillDamageBuff) d.skillDamageBuff = cfg.skillDamageBuff;
      }

      // ── 血量上限 / 当前血量：同样按原上限 × 倍率 ──
      // v7.0.2：heal 独立生效，不与 boost 绑定；仅在 boost 关闭时把当前血量补到「游戏原 HP 上限」。
      let wantHP = null;
      if (boosting) {
        const hpMul = clampStatMul(cfg.hpMul);
        const baseHP = boostStats.nativeHP;
        if (hpMul > 1.001 && typeof baseHP === 'number' && baseHP > 0) {
          wantHP = Math.max(CONFIG.HP_MIN, Math.min(CONFIG.HP_MAX, Math.round(baseHP * hpMul)));
          if (d.default && d.default.HP !== wantHP) { d.default.HP = wantHP; boostStats.hpWrites++; }
          boostStats.lastWantHP = wantHP;
        } else if (boostStats.lastWantHP != null && boostStats.nativeHP != null) {
          if (d.default && d.default.HP === boostStats.lastWantHP) d.default.HP = boostStats.nativeHP;
          if (typeof d.HP === 'number' && d.HP > boostStats.nativeHP) d.HP = boostStats.nativeHP;
          boostStats.lastWantHP = null;
        }
      }
      if (wantHP !== null && d.HP > wantHP) {
        // boost 开且 heal 关：避免血条超过改写后的上限
        d.HP = wantHP;
      }

      // ── 拾取范围（唯一的 propRadius 写入点） ──
      if (flagOn('autoPickup')) {
        const wantR = getPickupRadius();
        if (p.propRadius !== wantR) { p.propRadius = wantR; boostStats.radiusWrites++; state.pickupBoosts++; }
        boostStats.lastWantRadius = wantR;
      }

      guardPlayerHP(w, p);
      publishBoostView(p, d);
      lockSkillCadence(p);
      return true;
    }, false);
  }

  /* 资源归属判定（v7.0.2）
   * 顶层面板实例常驻，但游戏很可能由 iframe 内的实例接管。若不加这层判定，
   * 休眠实例的定时器 / 即时同步会把「上一份配置」反复写回游戏对象，
   * 表现为：关掉增强后 ATK/HP 仍停留在旧值，或数值在两个实例之间抖动。
   * 规则：只有拿到 _pxLock 的实例（state.active=true）才允许改写游戏数据。 */
  function ownsGame() { return state.active === true; }

  /* 释放本实例安装在游戏 window 上的全部资源。
   * 按代际（_pxSyncGen）/ 归属（gear.ownerGen）判定，绝不误伤他人实例的资源。 */
  function releaseGameResources(w) {
    return safe(() => {
      if (!w) return false;
      if (w._pxSyncGen === MY_GEN) {
        try { if (w._pxSync) w.clearInterval(w._pxSync); } catch (e) {}
        w._pxSync = null;
        w._pxSyncGen = null;
        LOG('属性锁定定时器已释放（本实例让位）');
      }
      if (w._pxTick && w._pxTick.ownerGen === MY_GEN) {
        try { w._pxTick.setSpeed(1); } catch (e) { w._pxTick.speed = 1; }
      }
      return true;
    }, false);
  }

  /* 属性锁定定时器：按 lock 开关决定是否周期性重写。
   * 幂等安装 + 代际绑定，重复注入只保留一个定时器。 */
  function updateStatsTimer(w) {
    return safe(() => {
      if (!w) return false;
      // v7.0.2：休眠实例不得安装/持有定时器；若残留本代际的则主动清掉
      if (!ownsGame()) {
        if (w._pxSyncGen === MY_GEN) {
          try { if (w._pxSync) w.clearInterval(w._pxSync); } catch (e) {}
          w._pxSync = null;
          w._pxSyncGen = null;
        }
        return false;
      }
      if (w._pxSyncGen !== MY_GEN) {
        try { if (w._pxSync) w.clearInterval(w._pxSync); } catch (e) {}
        w._pxSync = null;
        w._pxSyncGen = MY_GEN;
      }
      // v7.0.2：heal 独立开关，计时器也要为 heal 单独启动
      // v1.3.5：平稳模式也要跑定时器，给动态血量/攻击/拾取用
      const wantLock = flagOn('boost') || flagOn('autoPickup') || flagOn('heal') || stealthOn();
      if (wantLock && !w._pxSync) {
        w._pxSync = w.setInterval(() => { safe(() => applyStats(w), false); }, CONFIG.BOOST_INTERVAL_MS);
        LOG('属性锁定已启动（每 ' + CONFIG.BOOST_INTERVAL_MS + 'ms 重写）');
      } else if (!wantLock && w._pxSync) {
        try { w.clearInterval(w._pxSync); } catch (e) {}
        w._pxSync = null;
        LOG('属性锁定已停止（开关关闭）');
      }
      return true;
    }, false);
  }

  /* ================= 摇杆驱动说明（v4.0：移动全部由威胁/漫游决策接管） =================
   * 原理：玩家每帧 update 执行 this.move.dir = this.getDir(true)；
   * getDir(true) 遍历 inputs，优先取 getLerpDir() = isUse ? v3(stickNode.x/maxR, stickNode.y/maxR, 0)；
   * 因此设置 joystick inputs[1].isUse=true 并调整 stickNode.position（±maxR 内）即可驱动移动。
   * 前置条件：战斗未暂停（fightStop=false，无弹窗）、未死亡、未被 repel/attract 控制。
   * v4.0：无固定巡逻范围——移动方向完全由「敌人位置/密度/威胁距离」实时计算，
   *      无威胁时持续漫游（VS 式走位），角色可在整张地图自由移动。
   */

  // 停止移动：复位摇杆（战斗结束/异常时调用）
  function stopMove(ctl) {
    return safe(() => {
      const stick = ctl && ctl.inputs && ctl.inputs[1];
      if (stick) {
        stick.isUse = false;
        if (stick.stickNode) { stick.stickNode.position.x = 0; stick.stickNode.position.y = 0; stick.stickNode.position.z = 0; }
      }
      return true;
    }, false);
  }

  function isRestingNow() {
    return !!(state.restingUntil && Date.now() < state.restingUntil);
  }

  /** 每局只计一次。ending↔home 来回切时不得重新抽休息时长。 */
  function maybeScheduleRest() {
    if (!stealthOn()) return;
    const cfg = state.cfg || defaultCfg();
    const every = Math.max(0, Number(cfg.restEvery) || 0);
    if (every <= 0) return;
    if (isRestingNow()) return;
    const round = Number(state.rounds) || 0;
    if (round <= 0 || state.restCountedRound === round) return;
    state.restCountedRound = round;
    state.roundsSinceRest = (state.roundsSinceRest || 0) + 1;
    if (state.roundsSinceRest < every) return;
    const lo = Number(cfg.restMinMs) || 22000;
    const hi = Number(cfg.restMaxMs) || 70000;
    const wait = randBetween(lo, hi);
    state.restingUntil = Date.now() + wait;
    state.roundsSinceRest = 0;
    state.rests = (state.rests || 0) + 1;
    LOG('休息 ' + Math.round(wait / 1000) + 's（第 ' + state.rests + ' 次）');
  }

  /* ================= 自动重开（v2.2 原函数 + maxRounds 循环次数限制） ================= */
  function tryStartGame(w) {
    return safe(() => {
      const doc = w.document;
      if (!doc) return false;
      // 循环次数限制：达到上限后不再自动重开
      const cfg = state.cfg || defaultCfg();
      if (cfg.maxRounds > 0 && state.rounds >= cfg.maxRounds) {
        if (!state.stoppedByLimit) {
          state.stoppedByLimit = true;
          state.phase = 'stopped';
          LOG('已达循环次数上限 ' + cfg.maxRounds + ' 轮，停止自动重开（可到 UI 调整）');
        }
        return false;
      }
      if (state._startLockUntil && Date.now() < state._startLockUntil) return false;
      if (stealthOn()) {
        if (state.restingUntil && Date.now() < state.restingUntil) return false;
        if (!state._startReadyAt) {
          const w0 = CONFIG.STEALTH_START_WAIT;
          state._startReadyAt = Date.now() + randBetween(w0[0], w0[1]);
        }
        if (Date.now() < state._startReadyAt) return false;
      }
      const markClicked = () => {
        state._startReadyAt = 0;
        state._startLockUntil = Date.now() + (CONFIG.START_LOCK_MS || 9000);
      };
      // 优先：data-type="game" 的开始按钮（免费阶段文字"免费"，次数用尽后显示银币消耗如"100"，文字匹配不到）
      const gameBtn = doc.querySelector('button[data-type="game"]');
      if (gameBtn) {
        const gt = (gameBtn.textContent || '').trim();
        if (!(gameBtn.offsetParent === null && !gameBtn.getClientRects().length)) { // 不可见跳过
          humanClick(gameBtn);
          markClicked();
          LOG('点击开始按钮[data-type=game]:', JSON.stringify(gt.slice(0, 20)));
          return true;
        }
      }
      const btns = Array.from(doc.querySelectorAll('button'));
      for (const b of btns) {
        const t = (b.textContent || '').trim();
        if (!t) continue;
        if (!CONFIG.START_BTN_PATTERNS.some(p => p.test(t))) continue;
        if (b.offsetParent === null && !b.getClientRects().length) continue; // 不可见跳过
        humanClick(b);
        markClicked();
        LOG('点击开始/重开按钮:', JSON.stringify(t.slice(0, 20)));
        return true;
      }
      return false;
    }, false);
  }

  // 当前是否处于战斗中（fight 节点 active 且未死亡）
  function inBattle(w) {
    const fight = getFightNode(w);
    if (!fight || !fight.active) return false;
    const ctl = findPlayerCtl(w);
    if (ctl && ctl.state && ctl.state.lose) return false;
    return true;
  }

  /* ================= 死亡/暂停处理（v2.4 原函数） ================= */
  function handlePauseOrDeath(w, fightS) {
    return safe(() => {
      const node = getPauseNode(w);
      if (!node) return false;
      const r = (node._components || []).filter(Boolean)
        .find(c => c && typeof c.exitGame === 'function' && typeof c.mode === 'string');
      if (r && r.mode === 'death') {
        if (stealthOn()) {
          if (!state._deathReadyAt) {
            const w0 = CONFIG.STEALTH_DEATH_WAIT;
            state._deathReadyAt = Date.now() + randBetween(w0[0], w0[1]);
          }
          if (Date.now() < state._deathReadyAt) return false;
        }
        finalizeBattleHistory(w, '死亡');
        r.exitGame();
        state.deathExits++;
        state._deathReadyAt = 0;
        state._pauseReadyAt = 0;
        LOG('检测到死亡结算，点击"结束游戏" (#' + state.deathExits + ')');
        return true;
      }
      if (fightS && typeof fightS.resumeFromPause === 'function') {
        if (stealthOn()) {
          if (!state._pauseReadyAt) {
            const w0 = CONFIG.STEALTH_PAUSE_WAIT || [700, 2400];
            state._pauseReadyAt = Date.now() + randBetween(w0[0], w0[1]);
          }
          if (Date.now() < state._pauseReadyAt) return false;
        }
        fightS.resumeFromPause();
        state.pausedResumes++;
        state._pauseReadyAt = 0;
        LOG('检测到后台暂停，已恢复 (#' + state.pausedResumes + ')');
        return true;
      }
      return false;
    }, false);
  }

  /* ================= 结算弹窗处理（v2.4 原函数） ================= */
  function handleFightStop(w) {
    return safe(() => {
      const scene = w.cc.director.getScene();
      if (!scene) return false;
      const cnv = scene.getChildByName('Canvas');
      const pp = cnv && cnv.getChildByName('popupParent');
      const stop = pp && pp.getChildByName('fightStop');
      if (!stop || !stop.active) { state._settleReadyAt = 0; return false; }
      const c = (stop._components || []).filter(Boolean)
        .find(x => x && typeof x.collectBtnEvent === 'function');
      if (!c) return false;
      if (c.isActionLocked) return false;
      if (stealthOn()) {
        if (!state._settleReadyAt) {
          const w0 = CONFIG.STEALTH_SETTLE_WAIT;
          state._settleReadyAt = Date.now() + randBetween(w0[0], w0[1]);
        }
        if (Date.now() < state._settleReadyAt) return false;
      }
      finalizeBattleHistory(w, '结算');
      c.collectBtnEvent();
      state.stopCloses++;
      state._settleReadyAt = 0;
      LOG('关闭战斗结算弹窗，返回主页 (#' + state.stopCloses + ')');
      return true;
    }, false);
  }

  /* ================= 自动换英雄（v7.1，已按真机复核修正） =================
   * ⚠️ 重要修正（2026-08-30 真机复核）：
   *   早期版本用 roleModel.setSelect(asset) 切英雄 —— 这是错的。
   *   真机实测：data.roles 在战斗前后只有 1~2 个英雄（默认英雄 + 当前出战英雄），
   *   13 个英雄花名册在「英雄页」里（DOM .Hero-module_item，含 img.alt=英雄名），
   *   根本不在 data.roles 里。setSelect 只能在已载入的 1~2 个里切，切不到花名册其它英雄。
   *   且游戏必须作为直播间子 iframe 运行（点直播间内「game」入口打开），
   *   独立打开游戏 URL 会脱离直播间 → 游客态，data.roles 永远只有默认英雄。
   *
   * 正确机制（已真机 UI 闭环验证通过）：
   *   点「英雄」tab → 点目标英雄 item（按 alt 名匹配）→ 点「出战」按钮
   *   → 写入服务端 mainHero → 下一局 data.roles.find(selected).asset 即新英雄。
   *   实测：兔子精(asset6)→切小恶魔(asset5)→开新局，data.roles selected 变 asset5 ✅。
   *
   * 因此 switchToNextHero 改为调用 uiSwitchHeroTo() 走英雄页 UI 流程，
   * 不再依赖 setSelect / data.roles 的客户端标记。currentHeroAsset 仍可用于对齐下标
   * （data.roles 的 selected 能反映当前出战英雄），但切英雄本身走 UI。
   */

  /** 取游戏的 role/data 访问器；拿不到返回 null（未进游戏 / 接口改名） */
  function heroApi(w) {
    return safe(() => {
      const M = w && w.M;
      if (typeof M !== 'function') return null;
      const role = M('role');
      const data = M('data');
      if (!role) return null;
      if (!data || !Array.isArray(data.roles)) return null;
      return { role: role, data: data };
    }, null);
  }

  /** 当前选中的英雄 asset（"1".."15"），读不到返回 null */
  function currentHeroAsset(w) {
    return safe(() => {
      const api = heroApi(w);
      if (!api) return null;
      const sel = api.data.roles.filter(r => r && r.selected)[0];
      return sel ? String(sel.asset) : null;
    }, null);
  }

  /** 只接受有效的闯关关卡数。 */
  function normalizeStage(v) {
    const n = Number(v);
    return Number.isSafeInteger(n) && n >= 1 ? n : null;
  }

  /**
   * 开局前主页显示的当前闯关关卡。
   * 优先读面板数据中的 curGameInfo.stage；再读主页“第 x 关 / 当前关卡”文案。
   * 刻意不读 player.data.level / userUpgrade / 选卡次数，避免混入单局临时等级。
   */
  function currentChallengeStage(w) {
    return safe(() => {
      const api = heroApi(w);
      const data = api && api.data;
      const values = data ? [
        data.curGameInfo && data.curGameInfo.stage,
        data.currentGameInfo && data.currentGameInfo.stage,
        data.currentStage,
        data.stage,
      ] : [];
      for (let i = 0; i < values.length; i++) {
        const stage = normalizeStage(values[i]);
        if (stage !== null) return stage;
      }

      // 当前主页 Overview 组件直接由 curGameInfo.stage 渲染。只认“当前关卡”区域，
      // 不扫描闯关记录或战斗画布，避免取到历史关卡 / 单局临时等级。
      const nodes = Array.from(w.document.querySelectorAll(
        '[class*="Overview-module_stageText"] strong'
      ));
      for (let i = 0; i < nodes.length; i++) {
        const m = String(nodes[i].textContent || '').trim().match(/^第\s*(\d+)\s*关$/);
        const stage = m ? normalizeStage(m[1]) : null;
        if (stage !== null) return stage;
      }
      return null;
    }, null);
  }

  /** 轮询同步开局前的当前关卡；过关后主页刷新时会自动跟进。 */
  function syncCurrentChallengeStage(w) {
    const stage = currentChallengeStage(w);
    if (stage !== null) state.currentStage = stage;
    return state.currentStage;
  }

  /** 只接受有效的英雄养成等级。 */
  function normalizeHeroLevel(v) {
    const n = Number(v);
    return Number.isSafeInteger(n) && n >= 1 ? n : null;
  }

  /**
   * 当前出战英雄的养成等级。
   * 主页 Hero 组件由 mainHero.level 渲染；role 数据只作为主页暂时不可见时的兜底。
   * 不读取 player.data.level / userUpgrade，避免混入本局临时等级。
   */
  function currentHeroLevel(w) {
    return safe(() => {
      const nodes = Array.from(w.document.querySelectorAll(
        '[class*="Hero-module_container"] [class*="Hero-module_name"] span'
      ));
      for (let i = 0; i < nodes.length; i++) {
        const m = String(nodes[i].textContent || '').trim().match(/^LV\.?\s*(\d+)$/i);
        const level = m ? normalizeHeroLevel(m[1]) : null;
        if (level !== null) return level;
      }

      const api = heroApi(w);
      const selected = api && api.data.roles.find(r => r && r.selected);
      const values = selected ? [
        selected.level,
        selected.heroLevel,
        selected.hero && selected.hero.level,
        selected.heroInfo && selected.heroInfo.level,
      ] : [];
      for (let i = 0; i < values.length; i++) {
        const level = normalizeHeroLevel(values[i]);
        if (level !== null) return level;
      }
      return null;
    }, null);
  }

  /** 轮询同步出战英雄等级；切英雄时先清掉上一位英雄的旧等级。 */
  function syncCurrentHeroLevel(w) {
    const asset = currentHeroAsset(w);
    if (asset && state.heroLevelAsset && asset !== state.heroLevelAsset) {
      state.heroLevel = null;
      state.heroLevelAsset = null;
    }
    const level = currentHeroLevel(w);
    if (level !== null) {
      state.heroLevel = level;
      state.heroLevelAsset = asset || state.heroAsset || state.heroLevelAsset;
    }
    return state.heroLevel;
  }

  /** 英雄中文名（asset 为准，中文名只是显示 + 名单解析用；取不到就退回 asset 本身） */
  function heroLabelOf(asset) {
    const a = String(asset);
    const online = state.onlineCatalog && state.onlineCatalog.heroes;
    const hit = (online && online.find(h => h.asset === a)) || CONFIG.HERO_ROSTER.find(h => h.asset === a);
    if (!hit) return a;
    return hit.name || hit.label || a;
  }

  /** 伴生技能的中文名（火球/炸弹这类；与英雄名是两回事） */
  function heroSkillCnOf(asset) {
    const a = String(asset);
    const online = state.onlineCatalog && state.onlineCatalog.heroes;
    const hit = (online && online.find(h => h.asset === a)) || CONFIG.HERO_ROSTER.find(h => h.asset === a);
    return hit ? (hit.skillCn || '') : '';
  }

  /** 英雄名册：优先用游戏自己的 getPlayerBaseDatas()，拿不到才退回内置常量表 */
  function heroRoster(w) {
    const online = state.onlineCatalog && state.onlineCatalog.heroes;
    if (online && online.length) return online.map(h => Object.assign({}, h));
    const allowed = new Set(CONFIG.HERO_ROSTER.map(h => h.asset));
    const fromGame = safe(() => {
      const api = heroApi(w);
      if (!api || typeof api.role.getPlayerBaseDatas !== 'function') return null;
      const base = api.role.getPlayerBaseDatas();
      if (!Array.isArray(base) || !base.length) return null;
      const out = base.map(b => ({
        asset: String(b.asset),
        skill: String(b.skillName || ''),
        name: String(b.name || b.roleName || '') || null,   // 万一游戏侧直接给了中文名
      })).filter(b => b.asset && b.asset !== 'undefined' && allowed.has(b.asset));
      return out.length ? out : null;
    }, null);
    const list = fromGame || CONFIG.HERO_ROSTER.map(h => ({ asset: h.asset, skill: h.skill, name: h.name }));
    return list.map(h => ({
      asset: h.asset,
      skill: h.skill,
      name: h.name || heroLabelOf(h.asset),
      skillCn: heroSkillCnOf(h.asset),
    }));
  }

  /**
   * 解析名单配置 → asset 数组。
   * 支持四种写法：
   *   asset 数字（4）、英文技能名（fireBall）、英雄中文名（杰克船长）、
   *   伴生技能中文名（火球 —— 老配置兼容，早期版本错把技能名当英雄名）。
   * 留空 → 全部英雄按 asset 顺序。自动去重保序。
   * 优先级：asset > 英雄名 > 技能英文名 > 技能中文名（英雄名优先，避免「闪电」撞车）。
   */
  function parseHeroAssets(str, roster) {
    const all = roster.map(h => h.asset);
    const toks = String(str || '').split(/[,，、\s]+/).map(t => t.trim()).filter(Boolean);
    if (!toks.length) return all.slice();
    const eq = (a, b) => String(a || '').toLowerCase() === String(b || '').toLowerCase();
    const has = (a, b) => {
      const A = String(a || ''), B = String(b || '');
      return !!A && !!B && (A.indexOf(B) >= 0 || B.indexOf(A) >= 0);
    };
    const out = [];
    toks.forEach(t => {
      let hit = null;
      if (all.indexOf(t) >= 0) hit = t;                                                  // ① asset
      if (!hit) {                                                                        // ② 英雄中文名
        const byName = roster.filter(h => eq(h.name, t) || has(h.name, t))[0];
        if (byName) hit = byName.asset;
      }
      if (!hit) {                                                                        // ③ 技能英文名
        const bySkill = roster.filter(h => eq(h.skill, t))[0];
        if (bySkill) hit = bySkill.asset;
      }
      if (!hit) {                                                                        // ④ 技能中文名
        const bySkillCn = roster.filter(h => eq(h.skillCn, t) || has(h.skillCn, t))[0];
        if (bySkillCn) hit = bySkillCn.asset;
      }
      if (hit && out.indexOf(hit) < 0) out.push(hit);
    });
    return out;
  }

  /** 当前英雄已打局数（用累积轮数作差，不另开计数器，避免与 state.rounds 脱节） */
  function heroRoundsDone() {
    return Math.max(0, (state.rounds || 0) - (state.heroRoundBase || 0));
  }

  function shouldSwitchHero(cfg) {
    const per = Math.max(1, Number(cfg && cfg.heroRoundsPer) || 1);
    return heroRoundsDone() >= per;
  }

  /**
   * 通过「英雄页 UI」把出战英雄切成 target（asset 字符串）。
   * 流程（真机验证过的唯一可靠路径）：
   *   点「英雄」tab → 点目标英雄 item（按 img.alt 名匹配）→ 点「出战」→ 回到主页。
   * 注意：data.roles 战斗前后只有 1~2 个英雄，13 个花名册在英雄页，
   *       setSelect 切不到花名册其它英雄，必须走 UI。
   * 回到主页用「重载游戏子 frame 到 home」实现（顶部窗口仍在直播间，不脱离直播间上下文）。
   * @returns {Promise<boolean>}
   */
  async function uiSwitchHeroTo(w, target) {
    const name = heroLabelOf(target);
    if (!name || name === String(target)) {
      WARN('[换英雄] 解析不到英雄名，无法 UI 切换: ' + target);
      return false;
    }
    // 1) 打开英雄页（点「英雄」tab）
    if (!clickElByText(w, '英雄', true)) { WARN('[换英雄] 找不到「英雄」tab'); return false; }
    // 等待英雄页 items 渲染（避免列表尚未就绪导致点不中 / 选不中）
    let items = [];
    for (let i = 0; i < 12; i++) {
      await sleep(400);
      items = safe(() => Array.from(w.document.querySelectorAll('[class*="Hero-module_item"]')), []);
      if (items.length) break;
    }
    if (!items.length) { WARN('[换英雄] 英雄页 items 未渲染'); return false; }
    // 2) 点击目标英雄 item，并校验「英雄详情(Hero-module_hero)」已切换到该英雄
    //    （早期仅 sleep 固定时长，列表未就绪时点击不生效，会误部署“当前默认英雄”）
    let selected = false;
    for (let attempt = 0; attempt < 4 && !selected; attempt++) {
      const it = items.find(it => {
        const img = it.querySelector('img');
        const a = img ? (img.alt || '').trim() : '';
        return a === name || (it.textContent || '').replace(/\s+/g, '') === name;
      }) || null;
      if (!it) { await sleep(stealthOn() ? jitter(300, 0.4) : 300); items = safe(() => Array.from(w.document.querySelectorAll('[class*="Hero-module_item"]')), []); continue; }
      humanClick(it);
      await sleep(stealthOn() ? jitter(900, 0.35) : 900);
      selected = safe(() => {
        // 英雄详情面板(Hero-module_hero)在 DOM 中有多个匹配（含一个空的占位面板），
        // 必须遍历所有面板、取其中 name 含目标英雄的那个，不能直接 querySelector 取第一个。
        const panels = Array.from(w.document.querySelectorAll('[class*="Hero-module_hero"]'));
        for (const hero of panels) {
          const nm = hero.querySelector('[class*="Hero-module_name"]');
          const t = nm ? (nm.textContent || '').replace(/\s+/g, '') : '';
          if (t.indexOf(name) >= 0) return true;
        }
        return false;
      }, false);
      if (!selected) { await sleep(300); items = safe(() => Array.from(w.document.querySelectorAll('[class*="Hero-module_item"]')), []); }
    }
    if (!selected) { WARN('[换英雄] 点击「' + name + '」后详情未切换，放弃本次切换'); return false; }
    // 3) 点「出战 / 升级出战」—— 按 Hero-module_action 容器定位，兼容两种文案，
    //    不再用精确文本 "出战" 匹配（按钮实为“升级出战”时会匹配失败或误点已部署英雄的按钮）
    const action = safe(() => {
      // 取“含目标英雄名的详情面板”，从中找「出战/升级出战」按钮；找不到再退回全局 Hero-module_action
      const panels = Array.from(w.document.querySelectorAll('[class*="Hero-module_hero"]'));
      let hero = null;
      for (const h of panels) {
        const nm = h.querySelector('[class*="Hero-module_name"]');
        if (nm && (nm.textContent || '').indexOf(name) >= 0) { hero = h; break; }
      }
      if (!hero) hero = w.document.querySelector('[class*="Hero-module_hero"]');
      const a = hero ? hero.querySelector('[class*="action"]') : null;
      return a || w.document.querySelector('[class*="Hero-module_action"]') || null;
    }, null);
    if (!action) { WARN('[换英雄] 找不到出战按钮(Hero-module_action)'); return false; }
    // 出战/部署按钮文案可能是「出战」或「升级出战」；同一区内往往还并列一个「升级」按钮，
    // 必须按文案选中含“出战”的按钮——点「升级」只会升级、不会切换部署英雄。
    const clickTarget = safe(() => {
      if (!action) return null;
      const btns = Array.from(action.querySelectorAll('button, [role="button"]'));
      return btns.find(b => (b.textContent || '').indexOf('出战') >= 0) || btns[0] || action;
    }, action) || action;
    humanClick(clickTarget);
    await sleep(stealthOn() ? jitter(CONFIG.HERO_SETTLE_MS || 1500, 0.3) : (CONFIG.HERO_SETTLE_MS || 1500));
    // 4) best-effort 校验：已部署英雄(Hero-module_container 的 name)是否已变目标
    const deployed = safe(() => {
      const c = w.document.querySelector('[class*="Hero-module_container"]');
      if (!c) return null;
      const nm = c.querySelector('[class*="Hero-module_name"]');
      return nm ? (nm.textContent || '').replace(/\s+/g, '') : null;
    }, null);
    if (deployed && deployed.indexOf(name) >= 0) {
      LOG('[换英雄] 容器已显示部署英雄: ' + deployed);
    } else if (deployed) {
      LOG('[换英雄] 出战后容器仍显示「' + deployed + '」（服务端可能尚未回写，进入战斗后以 data.roles 为准）');
    }
    // 5) 回到主页（重载游戏子 frame 到 home，仍在直播间内）
    try { w.location.href = 'https://www.douyu.com/pages/vibe-lab-act202608-game/home?rid=9046690&isAnchorSide=0'; } catch (e) {}
    await sleep(1200);
    return true;
  }

  /**
   * 切到名单里的下一个英雄（异步：内部走英雄页 UI 流程）。
   * 索引对齐规则（防止名单被用户改乱后错位）：
   *   ① 游戏里当前选中的英雄在名单内 → 以它为准定位下标
   *   ② 脚本记忆的 asset 与游戏实际不一致 → 重新按游戏实际对齐
   *   ③ 都不在名单内 → 从第一个开始
   * @returns {Promise<boolean>}
   */
  async function switchToNextHero(w, cfg, reason) {
    try {
      if (!w || !w.document) { state.heroLastMsg = '游戏窗口不可用'; return false; }
      const roster = heroRoster(w);
      const list = parseHeroAssets(cfg.heroAssets, roster);
      if (!list.length) { state.heroLastMsg = '名单为空，请检查「英雄名单」配置'; return false; }
      const cur = currentHeroAsset(w);

      // ── 下标对齐 ──
      let idx = state.heroIdx;
      const needAlign =
        idx == null || idx < 0 || idx >= list.length ||
        list[idx] !== state.heroAsset ||
        (cur && cur !== state.heroAsset);
      if (needAlign) {
        const found = cur ? list.indexOf(cur) : -1;
        idx = found;
        if (cur && found < 0) {
          LOG('[换英雄] 当前英雄 ' + cur + ' 不在名单内，切到名单第一个 ' + heroLabelOf(list[0]));
        }
      }

      // 名单只有一个英雄：只做对齐，不做切换
      if (list.length === 1) {
        state.heroIdx = 0;
        state.heroAsset = list[0];
        state.heroLastMsg = '名单只有 1 个英雄，无需切换';
        return false;
      }

      let next = idx + 1;
      if (next >= list.length) {
        if (cfg.heroLoop === false) {
          state.heroIdx = idx;
          state.heroAsset = list[idx];
          state.heroLastMsg = '名单已走完（未开启循环，停在 ' + heroLabelOf(list[idx]) + '）';
          return false;
        }
        next = 0;
      }

      const target = list[next];
      // 关键修正：data.roles 只有 1~2 个英雄，setSelect 切不到花名册 → 走英雄页 UI
      const ok = await uiSwitchHeroTo(w, target);
      if (!ok) { state.heroLastMsg = '英雄页切换失败（' + heroLabelOf(target) + '）'; return false; }

      state.heroIdx = next;
      state.heroAsset = target;
      state.heroRoundBase = state.rounds;    // 重置本英雄的计局基准
      state.heroSwitches = (state.heroSwitches || 0) + 1;
      state.heroLastAt = Date.now();
      state.heroLastMsg = '切到 ' + heroLabelOf(target) + '（' + reason + '）';
      LOG('[换英雄] ' + state.heroLastMsg + '　第 ' + (next + 1) + '/' + list.length + ' 个' +
        '（asset=' + target + (cur ? '，原 ' + heroLabelOf(cur) : '') + '）');
      return true;
    } catch (e) {
      WARN('[换英雄] 异常:', e && e.message);
      return false;
    }
  }

  /**
   * 自检：控制台执行 _pxState.heroProbe() 可一次性看清接口是否可用、当前英雄是谁、
   * 名单解析结果、以及按当前配置「下一个会切到谁」。换英雄没反应时先看这个。
   */
  function heroProbe(w) {
    return safe(() => {
      const api = heroApi(w);
      const roster = heroRoster(w);
      const cfg = state.cfg || defaultCfg();
      const list = parseHeroAssets(cfg.heroAssets, roster);
      const cur = currentHeroAsset(w);
      const at = cur ? list.indexOf(cur) : -1;
      const nextAt = at + 1 >= list.length ? (cfg.heroLoop === false ? at : 0) : at + 1;
      return {
        ok: !!api,
        windowFound: !!w,
        hasM: typeof (w && w.M) === 'function',
        hasRole: !!(api && api.role),
        hasRosterFn: !!(api && typeof api.role.getPlayerBaseDatas === 'function'),
        rosterSize: roster.length,
        roster: roster.map(h => h.asset + ' ' + h.name + '（' + (h.skillCn || h.skill) + '）'),
        current: cur,
        currentLabel: cur ? heroLabelOf(cur) : null,
        currentSkillCn: cur ? heroSkillCnOf(cur) : null,
        list: list,
        listLabels: list.map(a => a + ' ' + heroLabelOf(a) + (heroSkillCnOf(a) ? '·' + heroSkillCnOf(a) : '')),
        idxInList: at,
        nextWillBe: list.length ? list[nextAt] : null,
        nextLabel: list.length ? heroLabelOf(list[nextAt]) : null,
        cfg: {
          heroSwitch: cfg.heroSwitch, heroRoundsPer: cfg.heroRoundsPer,
          heroAssets: cfg.heroAssets, heroLoop: cfg.heroLoop, autoIdle: cfg.autoIdle,
        },
        runtime: {
          rounds: state.rounds, heroRoundBase: state.heroRoundBase,
          heroRoundsDone: heroRoundsDone(), heroIdx: state.heroIdx,
          heroAsset: state.heroAsset, heroSwitches: state.heroSwitches,
          heroLastMsg: state.heroLastMsg, stoppedByLimit: state.stoppedByLimit,
        },
      };
    }, { ok: false, error: 'probe 自身异常' });
  }

  /**
   * 主循环钩子：判断这一刻该不该换英雄。
   * 前置条件：自动循环开着 + 换英雄开着 + 没被循环次数上限停住 + 本英雄已打够局数。
   * 计局用 heroRoundBase 作差，换完即重置，因此不会连续触发；
   * 「换完先别点开始」由主循环侧处理（见 mainLoop 的 heroBusy）。
   */
  async function maybeSwitchHero(w) {
    try {
      const cfg = state.cfg || defaultCfg();
      const on = flagOn('heroSwitch', false);
      // 检测「自动换英雄」启用瞬间：重置计局基准（从启用时刻重新数），并按需标记立即切一次。
      // 否则 heroRoundBase 默认 0，会拿「本会话累计轮数」当已打局数，导致启用后迟迟不切或立刻乱切。
      if (on && !state.heroSwitchWasOn) {
        state.heroRoundBase = state.rounds;
        if (cfg.heroSwitchImmediate !== false) {
          state.heroSwitchPending = true;
          LOG('[换英雄] 自动换英雄已启用，主页将立即切换一次');
        }
      }
      if (!on) state.heroSwitchPending = false;
      state.heroSwitchWasOn = on;

      if (!flagOn('autoIdle') || !on) return false;
      if (state.stoppedByLimit) return false;
      // 启用瞬间：无视局数立即切一次，让主页英雄第一时间反映所选名单
      if (state.heroSwitchPending) {
        state.heroSwitchPending = false;
        return await switchToNextHero(w, cfg, '启用即切换');
      }
      if (!shouldSwitchHero(cfg)) return false;
      return await switchToNextHero(w, cfg, '已打 ' + heroRoundsDone() + ' 局');
    } catch (e) { return false; }
  }

  /* ================= 技能优先级配置解析（v3.3：技能卡片选取优先度） =================
   * 游戏技能为自动释放（各组件独立 cd 到 0 自动施放，无主动释放顺序概念），
   * 因此本配置仅用于「升级弹窗选卡时优先选取哪些技能卡」（见 skillPrioBonus）。
   */
  function parseSkillPriority(str) {
    const out = [];
    safe(() => {
      String(str || '').split(/[,，>→\s]+/).map(t => t.trim()).filter(Boolean).forEach(tok => {
        const alias = CONFIG.SKILL_ALIASES.find(a => a.label === tok);
        if (alias) out.push({ label: tok, pattern: alias.pattern });
        else {
          const esc = tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          out.push({ label: tok, pattern: new RegExp(esc, 'i') });
        }
      });
    }, null);
    return out;
  }

  /* ---- v7.0：技能卡优先顺序（两种模式） ----
   *   自动策略（cardAutoStrategy=true，默认）
   *       交给内置四层评分（升级 > 优先技能 > 属性卡 > 其他），
   *       手动顺序只作为「同层级内的加分项」，不推翻整体策略。
   *   手动优先（cardAutoStrategy=false）
   *       严格按面板里的顺序选：先匹配到第几顺位就直接选中，
   *       同一顺位内按技能等级高者优先；都没命中才退回四层评分。
   *
   * 顺序来源优先级：cfg.skillPriorityOrder（数组，面板排序/文本输入产生）
   *               → cfg.skillPriority（逗号分隔字符串，兼容旧配置与手动输入）
   * 每个 token 既可以是 SKILL_ALIASES 的 label，也可以是任意关键词（文本匹配）。
   */
  function tokenToMatcher(label) {
    if (!label) return null;
    const alias = CONFIG.SKILL_ALIASES.find(a => a.label === label);
    if (alias) return { label: alias.label, pattern: alias.pattern };
    // 未知 token：按关键词子串匹配（转义正则元字符，避免恶意输入）
    const esc = String(label).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return { label: label, pattern: new RegExp(esc, 'i') };
  }
  function getSkillPriorityList() {
    const cfg = state.cfg || defaultCfg();
    let tokens = [];
    if (Array.isArray(cfg.skillPriorityOrder) && cfg.skillPriorityOrder.length) {
      tokens = cfg.skillPriorityOrder.slice();
    } else if (cfg.skillPriority) {
      tokens = parseSkillPriority(cfg.skillPriority).map(x => x.label);
    }
    if (!tokens.length) tokens = CONFIG.SKILL_ALIASES.map(a => a.label);
    return tokens.map(tokenToMatcher).filter(Boolean);
  }

  /** 该选项在手动优先顺序中的位次（0 = 第一顺位）；未命中返回 -1 */
  function manualPrioRank(opt) {
    const list = getSkillPriorityList();
    if (!list.length) return -1;
    const names = [opt.name || '', dispName(opt) || '', String(opt.skillType === undefined ? '' : opt.skillType)];
    for (let i = 0; i < list.length; i++) {
      if (names.some(n => list[i].pattern.test(n))) return i;
    }
    return -1;
  }

  /* ================= v7.0.3：变速齿轮（director.tick 钩子，整体加速） =================
   * 实测结论（v7.0.3 前的 rAF 方案为何失效）：
   *  旧版劫持 window.requestAnimationFrame 的回调时间戳，但实测（CDP 探针 2 秒 0 次调用）
   *  该游戏引擎在启动时就捕获了原生 rAF 引用，之后从不读 window.requestAnimationFrame，
   *  包装是死代码；同理 cc.director.mainLoop 也被捕获（探针 0 次）。
   *  唯一可被运行时拦截的帧入口是 director.tick —— 引擎 mainLoop 内部以 this.tick(dt)
   *  动态调用它（实测探针 ~60 次/秒）。
   * 原理：tick(dt) 是引擎一帧内所有逻辑时间（组件 update、调度器、动画、弹幕、移动）
   *  的唯一 dt 来源。把 dt 乘以 speed 再传给原 tick → 游戏逻辑整体加速。
   *  服务器驱动的结算按真实时间，不受影响（倒计时标签等墙钟显示不会被等比拉快）。
   * 防护：① 幂等安装（游戏 window._pxTick 标志，重复注入不叠加）；
   *      ② 真实 dt 已被引擎 clamp（后台休眠恢复不会一帧跳几分钟），放大倍数 ≤ SPEED_MAX；
   *      ③ 速度实时可调（gear.setSpeed，改速无需重装）；④ 回调异常兜底用原始 dt；
   *      ⑤ speed=1 时直接透传，零开销零残留。
   * 注意：不覆写 director._deltaTime —— 发布版构建里私有字段名可能被压缩，不可靠；
   *      也不使用 cc.director.getScheduler().setTimeScale()（旧「属性增强」脚本用过，
   *      只影响调度器路径，且历史上与齿轮叠加曾把 3x 变成约 9x）。
   */
  function getSpeed() { return 1; }

  /** v7.3.3：变速已移除。若旧脚本留下了 tick 钩子 / timeScale，只强制退回 1x，不再新装齿轮。 */
  function installSpeedGear(w) {
    return safe(() => {
      if (!w) return false;
      try {
        const sch = w.cc && w.cc.director && w.cc.director.getScheduler && w.cc.director.getScheduler();
        if (sch && typeof sch.setTimeScale === 'function') sch.setTimeScale(1);
      } catch (e) {}
      if (w._pxTick) {
        try { w._pxTick.setSpeed(1); } catch (e) { w._pxTick.speed = 1; }
        state.speed = 1;
        return 'disarmed';
      }
      return false;
    }, false);
  }

  /* ================= v3.2：Boss/弹幕威胁感知与自动规避 =================
   * 实测结构（真实环境探查结论）：
   *  - 敌方子弹：fight/parent/skillParent2 下的节点（如 enemyBullet1），
   *    其逻辑组件含 isBullet=true、dir{x,y}（单位向量）、speed、hurtPercent（伤害百分比）；
   *  - 敌人/Boss：fight/parent/roleParent 下的 enemyRole 节点，逻辑组件含
   *    data.{HP,ATK,bulletATK,bossLevel}、isChallengeBoss、finalBossDash（冲刺时非空）；
   *  - roleParent 与 skillParent2 均在原点 → 各节点本地坐标可直接比较。
   * 规避策略：
   *  ① 子弹威胁：把玩家投影到弹道上（along/lat），along>0 且 |lat|<半宽 且 tHit<预测时长
   *     → 沿弹道垂直方向、远离弹道线闪避（权重 ∝ 紧急度 1/tHit × 伤害）；
   *  ② Boss 贴近：距离 < BOSS_KEEP_DIST+DODGE_DIST 时向远离 Boss 方向拉开；
   *  ③ Boss 冲刺（finalBossDash 非空）：强制撤离、拉开距离；
   *  ④ 无威胁时进入「持续漫游 + 主动接近」（v4.0：VS 式走位，绝不站桩）。
   */
  // 采集威胁：敌方子弹（弹道+速度+伤害）、全部近距敌人（含单个小怪，用于碰撞规避）、
  // 最近 Boss（位置+距离+冲刺态）、敌群密度、玩家 HP
  function collectThreats(w, ctl) {
    return safe(() => {
      const fight = getFightNode(w);
      const fp = fight && fight.getChildByName('parent');
      if (!fp) return null;
      const px = ctl.node.position.x, py = ctl.node.position.y;
      const out = { bullets: [], boss: null, finalBoss: false, crowd: { n: 0, sx: 0, sy: 0 }, enemies: [], near: null, nearD: null, playerHP: null, fireJet: false };
      // v3.5：玩家移动速度（用于命中时间修正：朝子弹走会更快命中）
      const pSpeed = (ctl.move && ctl.move.speed) ? ctl.move.speed : 300;
      const pDir = ctl.move && ctl.move.dir ? ctl.move.dir : null;

      // v3.7：Boss 弹幕识别——先扫 roleParent 收集 Boss 角色 uid（子弹 roleUid 匹配）；
      //        同时记录玩家 uid（用于排除玩家自己的技能节点，避免误把己方弹幕当威胁）
      const bossUids = new Set();
      let playerUid = '';
      const rp0 = fp.getChildByName('roleParent');
      if (rp0) {
        const ch0 = rp0.children || [];
        for (let i = 0; i < ch0.length; i++) {
          const n = ch0[i];
          if (!n || !n.active) continue;
          const comps = n._components || [];
          for (let j = 0; j < comps.length; j++) {
            const c = comps[j];
            if (!c || !c.data) continue;
            if (n.name === 'playerRole' && c.uid) { playerUid = c.uid; break; }
            if (n.name === 'enemyRole' && ((c.data.bossLevel > 0) || !!c.isChallengeBoss) && c.uid) {
              bossUids.add(c.uid);
            }
            break;
          }
        }
      }

      // 1) 敌方子弹（v3.8 重写：扫描战斗内全部容器，根治放射/扇形弹幕漏检）
      //    - 不再只扫 skillParent2；Boss 弹幕可能在别的容器
      //    - 排除己方弹幕（roleUid === 玩家 uid）
      //    - 按 BULLET_SCAN_RADIUS 采集玩家周围所有子弹（不要求恰好在弹道 lane 内），供危险场评估
      const pUid = playerUid || '';
      const containers = fp.children || [];
      for (let ci = 0; ci < containers.length; ci++) {
        const cont = containers[ci];
        if (!cont || !cont.children) continue;
        const ch = cont.children;
        for (let i = 0; i < ch.length; i++) {
          const n = ch[i];
          if (!n || !n.active) continue;
          const comps = n._components || [];
          for (let j = 0; j < comps.length; j++) {
            const c = comps[j];
            if (!c || c.isBullet !== true) continue;
            if (pUid && c.roleUid === pUid) break;        // v3.7：己方弹幕不是威胁
            let dx = c.dir ? c.dir.x : 0, dy = c.dir ? c.dir.y : 0;
            const dl = Math.sqrt(dx * dx + dy * dy);
            if (dl < 0.001) break;                        // 方向无效，跳过该节点
            dx /= dl; dy /= dl;
            const rx = px - n.position.x, ry = py - n.position.y;   // 玩家相对子弹
            const dist = Math.sqrt(rx * rx + ry * ry);
            if (dist > CONFIG.BULLET_SCAN_RADIUS) break;  // v3.8：超出扫描半径忽略
            const speed = c.speed > 0 ? c.speed : 200;
            const along = rx * dx + ry * dy;              // 弹道前方投影（<0 表示子弹在玩家身后、远离中）
            const lat = rx * dy - ry * dx;                // 横向偏移（叉积）
            // v3.5：相对命中时间（玩家速度修正）
            let vAlong = 0;
            if (pDir && pDir.x !== undefined) vAlong = pSpeed * (pDir.x * dx + pDir.y * dy);
            const effSpeed = Math.max(speed - vAlong, 50);
            const tHit = along > 0 ? along / effSpeed : 999;
            const hurt = (c.hurtPercent === undefined || c.hurtPercent === null) ? 100 : c.hurtPercent;
            const fromBoss = !!(c.roleUid && bossUids.has(c.roleUid));   // v3.7：Boss 弹幕
            const urgent = tHit < CONFIG.EMERGENCY_S * Math.max(getSpeed(), 1);
            // v4.0-R1：命中走廊标记——子弹朝玩家而来且横向偏差小（将命中/擦过），
            //        用于规避保底权重（防低伤/远距弹权重不足导致迟迟不进入规避态）
            const corridor = along > 0 && Math.abs(lat) < 45 && dist < 600;
            // v3.8 诊断：首次发现 Boss 弹幕，记录其所在容器（验证来源识别是否生效）
            if (fromBoss && !state.bossBulletLogged) {
              state.bossBulletLogged = true;
              LOG('[诊断] 检测到 Boss 弹幕：容器=' + cont.name + ' roleUid=' + c.roleUid +
                ' speed=' + speed + ' hurt=' + hurt + ' 紧急=' + urgent);
            }
            out.bullets.push({ x: n.position.x, y: n.position.y, dx, dy, speed, hurt, tHit, lat, urgent, fromBoss, dist, corridor });
            break;
          }
        }
      }

      // v4.9：检测玩家是否持有「火焰喷射」道具（临时拾取武器，需摇杆瞄准方向）
      //       特征：任一容器内出现 name/skillName = "fireJet" 且 roleUid = 玩家 uid 的节点
      let hasFireJet = false;
      for (let ci = 0; ci < containers.length && !hasFireJet; ci++) {
        const cont = containers[ci];
        if (!cont || !cont.children) continue;
        for (let i = 0; i < cont.children.length && !hasFireJet; i++) {
          const n = cont.children[i];
          if (!n || !n.active) continue;
          const comps = n._components || [];
          for (let j = 0; j < comps.length; j++) {
            const c = comps[j];
            if (c && (n.name === 'fireJet' || c.skillName === 'fireJet') && c.roleUid === pUid) {
              hasFireJet = true;
              break;
            }
          }
        }
      }
      out.fireJet = hasFireJet;

      // 2) 敌人全量（范围内）、Boss（最近一只）、敌群密度、玩家 HP
      // v4.1 修正：必须同时扫 roleParent + roleParent2（layer 1+2 全部 enemyRole）
      //    ——roleParent2 是游戏的第二层敌人数组（v3.x 遗漏该容器导致威胁评估偏弱、碰撞规避不足）
      let best = null, bestD = Infinity;
      const enemyContainers = ['roleParent', 'roleParent2'];
      for (let ci = 0; ci < enemyContainers.length; ci++) {
        const rp = fp.getChildByName(enemyContainers[ci]);
        if (!rp) continue;
        const ch = rp.children || [];
        for (let i = 0; i < ch.length; i++) {
          const n = ch[i];
          if (!n || !n.active || n.name !== 'enemyRole') continue;
          const comps = n._components || [];
          for (let j = 0; j < comps.length; j++) {
            const c = comps[j];
            if (!c || !c.data) continue;
            const isBoss = (c.data.bossLevel > 0) || !!c.isChallengeBoss;
            const isFinalBoss = !!c.isChallengeBoss;
            if (isFinalBoss && (typeof c.data.HP !== 'number' || c.data.HP > 0)) out.finalBoss = true;
            const dx = n.position.x - px, dy = n.position.y - py;
            const d = Math.sqrt(dx * dx + dy * dy);
            if (d < 700) {   // 近距敌人纳入碰撞/接近决策（覆盖碰撞区+攻击区+接近判定）
              // v3.5：预测敌人是否朝玩家冲脸（toward>0.5 视为冲脸，用于提前逃离）
              let toward = 0;
              if (c.move && c.move.dir && c.move.dir.x !== undefined && c.speed) {
                const eSpd = Math.abs(c.speed) || 1;
                toward = (c.move.dir.x * (-dx / (d || 1)) + c.move.dir.y * (-dy / (d || 1))) * Math.sign(eSpd);
              }
              out.enemies.push({ x: n.position.x, y: n.position.y, d, isBoss, hp: c.data.HP, toward, layer: c.layer | 0, uid: c.uid || n.uuid || '' });
            }
            if (isBoss) {
              // 最终 Boss 与小 Boss 同场时，输出环必须锁定最终 Boss，不能被更近的小 Boss 抢走目标。
              const prefer = isFinalBoss
                ? (!best || !best.isFinalBoss || d < bestD)
                : (!best || (!best.isFinalBoss && d < bestD));
              if (prefer) {
                bestD = d;
                // v4.2 修复：finalBossDash 在最终 Boss 上「常驻非空」（表示具备冲刺能力，而非正在冲刺），
                //       旧判断 `!!finalBossDash` 恒为 true → 玩家被误判为「Boss 正在冲刺」而永久逃离，Boss 无法被击杀。
                //       真正的冲刺动作以 Boss 当前速度显著高于基础速度（~90）为准（阈值 220）。
                const dashSpd = Math.abs(c.speed) || 0;
                best = {
                  x: n.position.x, y: n.position.y, d,
                  isFinalBoss: isFinalBoss,
                  dash: (c.finalBossDash !== null && c.finalBossDash !== undefined && c.finalBossDash !== false) && dashSpd > 220,
                  speed: dashSpd,
                };
              }
            } else if (d < CONFIG.CROWD_RADIUS) {
              // 普通敌人贴近统计（用于敌群避让）
              out.crowd.n++;
              out.crowd.sx += dx;
              out.crowd.sy += dy;
            }
            break;
          }
        }
      }
      out.boss = best;
      // 最近敌人（碰撞/接近决策的基准目标）
      out.enemies.sort((a, b) => a.d - b.d);
      out.near = out.enemies.length ? out.enemies[0] : null;
      out.nearD = out.near ? out.near.d : null;
      // 玩家 HP（v3.3：低血时碰撞威胁加权）
      out.playerHP = (ctl.data && typeof ctl.data.HP === 'number') ? ctl.data.HP : null;
      return out;
    }, null);
  }

  // 摇杆直驱（方向由威胁/漫游计算得出；ratio 可指定移动强度，躲避用满速）
  function applyStick(ctl, vx, vy, ratio) {
    return safe(() => {
      const stick = ctl.inputs && ctl.inputs[1];
      if (!stick || !stick.stickNode) return false;
      const maxR = stick.maxR || 46.25;
      const l = Math.sqrt(vx * vx + vy * vy);
      if (l < 0.001) return false;
      const r = (ratio === undefined) ? 1 : ratio;   // v4.0：默认满速（调用方按场景指定强度）
      const nx = vx / l, ny = vy / l;
      stick.isUse = true;
      stick.stickNode.position.x = nx * maxR * r;
      stick.stickNode.position.y = ny * maxR * r;
      stick.stickNode.position.z = 0;
      // 游戏 getDir() 读的是 stick.dir（只在触摸 moveStick 时更新），只改 stickNode 喷火不会转向
      if (stick.dir) { stick.dir.x = nx; stick.dir.y = ny; if (stick.dir.z !== undefined) stick.dir.z = 0; }
      if (ctl.move && ctl.move.dir) { ctl.move.dir.x = nx; ctl.move.dir.y = ny; if (ctl.move.dir.z !== undefined) ctl.move.dir.z = 0; }
      state.lastMoveDX = nx;
      state.lastMoveDY = ny;
      return true;
    }, false);
  }

  /** 喷火：八方向按住扫射。喷射跟 isUse+dir，每个方向要按住一小段，转太快等于没瞄准。 */
  function fireJetHoldDir(px, py, th) {
    const now = Date.now();
    const step = Math.PI / 4;
    const hold = CONFIG.FIREJET_HOLD_MS || 240;
    if (!state.fireJetHoldUntil) {
      state.fireJetAngle = Math.atan2(state.lastMoveDY || 0, state.lastMoveDX || 1);
      state.fireJetHoldUntil = now + hold;
    }
    if (now >= state.fireJetHoldUntil) {
      const cur = state.fireJetAngle || 0;
      const cw = cur + step, ccw = cur - step;
      let ox = 0, oy = 0;
      if (th.crowd && th.crowd.n > 0) {
        const cl = Math.sqrt(th.crowd.sx * th.crowd.sx + th.crowd.sy * th.crowd.sy) || 1;
        ox = -th.crowd.sx / cl;
        oy = -th.crowd.sy / cl;
      } else if (th.near && th.near.d > 1) {
        ox = (px - th.near.x) / th.near.d;
        oy = (py - th.near.y) / th.near.d;
      }
      const score = (ang) => Math.cos(ang) * ox + Math.sin(ang) * oy;
      state.fireJetAngle = score(cw) >= score(ccw) ? cw : ccw;
      state.fireJetHoldUntil = now + hold;
    }
    const a = Math.round((state.fireJetAngle || 0) / step) * step;
    return { dx: Math.cos(a), dy: Math.sin(a) };
  }

  /** 有 Boss 时禁止任何朝 Boss 近身的方向。贴进 BOSS_NO_MELEE 则强制远离。 */
  function clampDirAwayFromBoss(dirx, diry, px, py, th) {
    if (!th || !th.boss) return { dx: dirx, dy: diry };
    const d = th.boss.d || 1;
    const minD = CONFIG.BOSS_NO_MELEE || 300;
    const keep = CONFIG.BOSS_KEEP_DIST || 340;
    const tx = (th.boss.x - px) / d;
    const ty = (th.boss.y - py) / d;
    if (!state.dodgeOrbitDir) state.dodgeOrbitDir = Math.random() < 0.5 ? 1 : -1;
    const o = state.dodgeOrbitDir;
    const closing = dirx * tx + diry * ty;
    // 最终 Boss 已有 99999 HP 兜底：距离过远时不再允许继续向外逃，
    // 保留切向闪避分量，同时强制加入朝 Boss 的回拉分量，维持持续输出。
    if (th.boss.isFinalBoss && d > CONFIG.FINAL_BOSS_MAX_DIST && closing < 0.45) {
      dirx -= tx * closing;
      diry -= ty * closing;
      dirx += tx * 0.65;
      diry += ty * 0.65;
      const l = Math.sqrt(dirx * dirx + diry * diry) || 1;
      return { dx: dirx / l, dy: diry / l };
    }
    if (d < minD) {
      const panic = Math.min(1.25, (minD - d) / 70 + 0.75);
      let dx = -tx * panic - ty * o * 0.32;
      let dy = -ty * panic + tx * o * 0.32;
      const l = Math.sqrt(dx * dx + dy * dy) || 1;
      return { dx: dx / l, dy: dy / l };
    }
    if (d < keep && closing > 0) {
      dirx -= tx * closing;
      diry -= ty * closing;
      dirx += -tx * 0.4 - ty * o * 0.55;
      diry += -ty * 0.4 + tx * o * 0.55;
      const l = Math.sqrt(dirx * dirx + diry * diry) || 1;
      return { dx: dirx / l, dy: diry / l };
    }
    if (closing > 0.08 && d < keep + 50) {
      dirx -= tx * closing * 0.95;
      diry -= ty * closing * 0.95;
      const l = Math.sqrt(dirx * dirx + diry * diry) || 1;
      return { dx: dirx / l, dy: diry / l };
    }
    return { dx: dirx, dy: diry };
  }

  const clampNum = (v, lo, hi) => (v < lo ? lo : (v > hi ? hi : v));

  /* ================= v3.5：路径规划辅助 ================= */

  // 两线段间最短距离（用于候选躲避方向 vs 子弹路径/敌人 的挡路检测）
  function segSegDist(ax, ay, bx, by, cx, cy, dx2, dy2) {
    const d1x = bx - ax, d1y = by - ay, d2x = dx2 - cx, d2y = dy2 - cy;
    const r = (cx - ax) * d1x + (cy - ay) * d1y;
    const s = (cx - ax) * d2x + (cy - ay) * d2y;
    const d1l = d1x * d1x + d1y * d1y;
    const d2l = d2x * d2x + d2y * d2y;
    let t = d1l > 0 ? r / d1l : 0, u = d2l > 0 ? s / d2l : 0;
    t = clampNum(t, 0, 1); u = clampNum(u, 0, 1);
    const px = ax + d1x * t, py = ay + d1y * t;
    const qx = cx + d2x * u, qy = cy + d2y * u;
    return Math.sqrt((px - qx) * (px - qx) + (py - qy) * (py - qy));
  }

  // 8 方向候选采样：选「最接近理想方向 且 路径安全、终点不被包围」的方向
  // v3.6：新增终点敌群密度惩罚（避免逃进包围圈）
  // v3.8：危险场——候选点 (x,y) 的弹幕危险度
  // 对每颗近距子弹，计算其在未来沿弹道运动过程中与候选点的最近接近距离：
  //   子弹在点身后(along<=0)→ 远离中，仅当前极近才计险；
  //   否则 若垂距 perp < 安全裕度 → 危险 = (裕度-perp) × 紧迫度(1/(到达时间+0.2))；
  // Boss 弹幕权重 ×BOSS_THREAT_MULT，紧急弹额外 ×2。返回总危险度（越小越安全）。
  function bulletDangerAt(x, y, th, bossBias) {
    let danger = 0;
    const M = CONFIG.DANGER_MARGIN;
    const bias = bossBias || 1;
    const bullets = th.bullets || [];
    for (let i = 0; i < bullets.length; i++) {
      const b = bullets[i];
      const rx = x - b.x, ry = y - b.y;
      const along = rx * b.dx + ry * b.dy;        // 候选点相对弹道方向的投影
      const perp = Math.abs(rx * b.dy - ry * b.dx); // 垂距
      let pen = 0;
      if (along <= 0) {
        // 子弹在候选点身后、正远离：仅当当前距离极小才危险
        const cur = Math.sqrt(rx * rx + ry * ry);
        if (cur < M) pen = (M - cur) * 0.6;
      } else if (perp < M) {
        const t = along / Math.max(b.speed, 1);    // 子弹到达该垂足处的时间
        const imminence = 1 / (t + 0.2);            // 越近越危险
        pen = (M - perp) * imminence;
      }
      if (pen <= 0) continue;
      let w = (b.fromBoss ? CONFIG.BOSS_THREAT_MULT : 1) * bias;
      if (b.urgent) w *= 2;
      danger += pen * w;
    }
    return danger;
  }

  // v3.8：危险场选位——在玩家周围环采样多个候选落点（含「原地」），
  //       综合弹幕危险度 + 敌人碰撞危险，选取最安全落点（v4.0：无任何边界约束）。
  // 返回 {x, y, stay}；stay=true 表示原地最安全（无需移动）。
  function pickSafeTarget(px, py, th, boss, field) {
    const dirs = CONFIG.DANGER_FIELD_DIRS, radii = CONFIG.DANGER_FIELD_RADII;
    const cands = [{ x: px, y: py, stay: true }];   // 原地候选
    for (let r = 0; r < radii.length; r++) {
      const D = radii[r];
      for (let i = 0; i < dirs; i++) {
        const a = (i / dirs) * Math.PI * 2;
        let cx = px + Math.cos(a) * D, cy = py + Math.sin(a) * D;
        cands.push({ x: cx, y: cy, stay: false });
      }
    }
    // v6.0：候选落点评估改用预筛集合（近邻敌人 / 窗内子弹），
    //       把 O(候选 × 全场敌人) 降到 O(候选 × K)，K = MAX_DECISION_ENEMIES。
    const candBullets = (field && field.relBullets) || th.bullets || [];
    const candEnemies = (field && field.nearList) || th.enemies || [];
    // 若 Boss 在场：追加「沿 Boss 径向远离」与「绕 Boss 切向」两个有意方向候选
    if (boss) {
      const bx = px - boss.x, by = py - boss.y;
      const bl = Math.sqrt(bx * bx + by * by) || 1;
      const ux = bx / bl, uy = by / bl;
      [CONFIG.DODGE_DIST, CONFIG.DODGE_DIST * 1.6].forEach(D => {
        cands.push({ x: px + ux * D, y: py + uy * D, stay: false });       // 远离 Boss
        cands.push({ x: px - uy * D, y: py + ux * D, stay: false });       // 绕 Boss（顺时针切向）
        cands.push({ x: px + uy * D, y: py - ux * D, stay: false });       // 绕 Boss（逆时针切向）
      });
    }
    let best = null, bestScore = Infinity;
    for (let k = 0; k < cands.length; k++) {
      const c = cands[k];
      let score = bulletDangerAt(c.x, c.y, { bullets: candBullets }, 1);
      // 敌人碰撞危险
      const enemies = candEnemies;
      for (let i = 0; i < enemies.length; i++) {
        const e = enemies[i];
        const safeD = e.isBoss ? CONFIG.BOSS_COLLISION_SAFE : CONFIG.COLLISION_SAFE_DIST;
        const dd = Math.sqrt((c.x - e.x) * (c.x - e.x) + (c.y - e.y) * (c.y - e.y));
        if (dd < safeD) score += (safeD - dd) * (e.isBoss ? 3 : 2);
      }
      // v5.0-R3：Boss 距离约束——径向弹从 Boss 发出，远处弹幕密度低故危险场选位会「更安全」，
      //       但把玩家推向远离 Boss 的点 → 中断 AoE 输出、Boss 打不死（R2 实测 bossMaxDist 596、
      //       S3 120s 只掉 1205 血）；候选点距 Boss 超过 BOSS_KEEP_DIST×1.5 时惩罚，
      //       让安全落点优先保持在 Boss 攻击距离附近，实现「边躲弹缝边贴脸输出」
      if (boss) {
        const bd = Math.sqrt((c.x - boss.x) * (c.x - boss.x) + (c.y - boss.y) * (c.y - boss.y));
        const maxBd = boss.isFinalBoss ? CONFIG.FINAL_BOSS_MAX_DIST : CONFIG.BOSS_KEEP_DIST * 1.5;
        if (bd > maxBd) score += (bd - maxBd) * (boss.isFinalBoss ? 2.2 : 0.6);
      }
      // v4.0：无边界惩罚——角色可自由移动到地图任意位置（VS 式），
      //       安全性完全由弹幕危险度 + 敌人碰撞危险决定
      // 原地轻微偏好（防微抖卡死，但不压倒安全）
      if (c.stay) score *= CONFIG.DANGER_STAY_BIAS;
      if (score < bestScore) { bestScore = score; best = c; }
    }
    return best;
  }

  // v6.0：field 为可选威胁场上下文——提供时改用预筛集合（近邻敌人/窗内子弹），
  //       并加上「撤离路线」惩罚：候选方向前方封锁度越高越不选（防钻死角）。
  //       不传 field 时行为与旧版一致（保持向后兼容）。
  function pickSafeDir(px, py, idealX, idealY, th, field) {
    let best = null, bestScore = -Infinity;
    const C = 16;   // v4.4：8→16 方向采样，密集弹幕下更易找到安全缝隙（弹幕地狱实测漏响应）
    const bullets = (field && field.relBullets) || th.bullets || [];
    const enemies = (field && field.nearList) || th.enemies || [];
    const escW = field ? CONFIG.ESCAPE_ROUTE_W : 0;
    for (let i = 0; i < C; i++) {
      const ang = (i / C) * Math.PI * 2;
      const dx = Math.cos(ang), dy = Math.sin(ang);
      const align = dx * idealX + dy * idealY;          // 与理想方向的一致性
      let penalty = 0;
      // 路径上是否有威胁子弹穿过（前瞻线段 vs 子弹行进线段）；v3.7：Boss 弹幕惩罚放大
      const L = CONFIG.PATH_CHECK_LEN;
      for (let bi = 0; bi < bullets.length; bi++) {
        const b = bullets[bi];
        const seg = segSegDist(px, py, px + dx * L, py + dy * L,
          b.x, b.y, b.x + b.dx * (L + 200), b.y + b.dy * (L + 200));
        if (seg < CONFIG.PATH_CHECK_LAT) {
          penalty += (CONFIG.PATH_CHECK_LAT - seg) * 4 * (b.fromBoss ? CONFIG.BOSS_BULLET_PATH_MULT : 1);
        }
      }
      // 路径前方是否有敌人挡路 + 终点（L 处）附近敌群密度惩罚
      const ex2 = px + dx * L, ey2 = py + dy * L;
      for (let ei = 0; ei < enemies.length; ei++) {
        const e = enemies[ei];
        const ex = e.x - px, ey = e.y - py;
        const alongE = ex * dx + ey * dy;
        if (alongE > 0 && alongE < L * 0.5) {
          const latE = Math.abs(ex * dy - ey * dx);
          if (latE < CONFIG.PATH_CHECK_LAT) penalty += (CONFIG.PATH_CHECK_LAT - latE) * 1.5;
        }
        // 终点附近敌人密度（150px 内，越近惩罚越大）→ 避免逃进包围圈
        const dex = e.x - ex2, dey = e.y - ey2;
        const dd = Math.sqrt(dex * dex + dey * dey);
        if (dd < 150) penalty += (150 - dd) * 1.2;
      }
      // v6.0：撤离路线惩罚（O(1) 查表）——终点方向若正对封锁区，说明这条路走下去会被堵死
      if (escW > 0) {
        penalty += sectorThreat(field, dx, dy) * escW;
        penalty += sectorThreat(field, ex2 - px, ey2 - py) * escW * 0.5;
      }
      const score = align - penalty;
      if (score > bestScore) { bestScore = score; best = { dx, dy }; }
    }
    return best;
  }

  /* ================= v6.0：威胁场（角向分区 + 最大撤离空隙） =================
   * 为什么要替换「质心反方向」：
   *   被围时敌人在四周均匀分布 → 质心≈玩家自身 → 排斥向量模长趋零 → 原地抖动等死。
   *   改用「角向威胁直方图 + 最大连续空隙」，无论包围多密都能找到真实的突破口。
   *
   * 一次 O(N) 扫描同时产出：
   *   sec[]      角向威胁直方图（供包围判定 / 空隙搜索 / 候选方向封锁度评估，O(1) 复用）
   *   nearList   决策近邻敌人（已按距离取最近 K 个，供下游采样复用，避免每次全量遍历）
   *   relBullets 时间窗内 + 贴脸保底的子弹（同理预筛）
   * 下游 pickSafeDir / pickSafeTarget 全部改用预筛集合 —— 性能从 O(候选×全量) 降到 O(候选×K)。
   */
  function buildThreatField(px, py, th, opt) {
    const N = CONFIG.THREAT_SECTORS;
    const sec = new Float32Array(N);
    const bw = (Math.PI * 2) / N;
    const cautious = !!(opt && opt.cautious);
    const bossFocus = !!(opt && opt.bossFocus);
    const speedScale = Math.max(getSpeed(), 1);

    // ① 预筛决策近邻敌人（th.enemies 已按距离升序，直接取前 K 个且在决策半径内）
    const nearList = [];
    const src = th.enemies || [];
    const maxN = CONFIG.MAX_DECISION_ENEMIES;
    for (let i = 0; i < src.length; i++) {
      const e = src[i];
      if (e.d > CONFIG.DECISION_RADIUS) break;      // 已按距离排序，可提前终止
      nearList.push(e);
      if (nearList.length >= maxN) break;
    }

    // ② 敌人威胁 → 角向直方图
    //    威胁 = 距离衰减 × 逼近速度加成 × 类型权重；半径随逼近速度放大（冲脸的怪预警圈更大）
    let peak = 0, crowdN = 0;
    for (let i = 0; i < nearList.length; i++) {
      const e = nearList[i];
      let safeD = e.isBoss ? CONFIG.BOSS_COLLISION_SAFE : CONFIG.COLLISION_SAFE_DIST;
      if (cautious) safeD *= CONFIG.LOW_HP_SAFE_MULT;
      const closing = Math.max(e.toward || 0, 0);                    // 0~1 逼近程度
      if (closing > 0.5 && !e.isBoss) safeD *= CONFIG.PREDICT_CHARGE_MULT;
      const reach = safeD * (1 + closing * CONFIG.THREAT_SPEED_W);   // 速度放大预警圈
      // 密度统计不受 reach 门控：敌人多到把 28 个近邻名额占满时，crowdN 会低估，
      // 因此敌群密度判据统一用 collectThreats 的全量统计 th.crowd.n（见 dodgeStep 分支④）
      if (e.d < CONFIG.CROWD_RADIUS) crowdN++;
      if (e.d >= reach) continue;
      let w = Math.pow(1 - e.d / reach, 1.5);
      w *= e.isBoss ? 2.2 : 1;
      w *= 1 + closing * 0.5;
      if (bossFocus && e.d >= safeD * 0.7) w *= e.isBoss ? CONFIG.BOSS_THREAT_MULT : CONFIG.MINION_THREAT_DECAY;
      if (w <= 0) continue;
      const ax = (e.x - px) / (e.d || 1), ay = (e.y - py) / (e.d || 1);
      let a = Math.atan2(ay, ax); if (a < 0) a += Math.PI * 2;
      const si = Math.min(N - 1, (a / bw) | 0);
      sec[si] += w;
      if (sec[si] > peak) peak = sec[si];
    }

    // ③ 子弹威胁 → 同一张直方图（只取预测时间窗内 + 贴脸保底）
    const relBullets = [];
    const bl = th.bullets || [];
    const win = CONFIG.PREDICT_WINDOW_S * speedScale;
    for (let i = 0; i < bl.length; i++) {
      const b = bl[i];
      if (b.tHit > win && b.dist > CONFIG.BULLET_NEAR_ALWAYS) continue;
      relBullets.push(b);
      // 子弹只威胁「它正朝着的那一侧」：躲避方向应垂直于弹道，
      // 故把威胁记在「子弹当前方位」与「弹道前方延长线」两个扇区，权重按紧急度
      const bw8 = (b.urgent ? 3 : 1.5);
      let a = Math.atan2(py - b.y, px - b.x); if (a < 0) a += Math.PI * 2;
      const si = Math.min(N - 1, (a / bw) | 0);
      sec[si] += bw8;
      if (sec[si] > peak) peak = sec[si];
    }

    // ④ 局部密度加成：相邻扇区互相渗透，抹平单扇区噪声（同侧敌人越多越封死）
    if (CONFIG.THREAT_DENSITY_W > 0) {
      const smooth = new Float32Array(N);
      for (let i = 0; i < N; i++) {
        const lo = sec[(i - 1 + N) % N], hi = sec[(i + 1) % N];
        smooth[i] = sec[i] + CONFIG.THREAT_DENSITY_W * (lo + hi) * 0.5;
      }
      for (let i = 0; i < N; i++) sec[i] = smooth[i];
    }

    return { sec, N, bw, nearList, relBullets, peak, crowdN, bossFocus, cautious };
  }

  // 最大连续空隙搜索：在被威胁的角向直方图里找最宽、最干净的撤离走廊。
  // 返回 { dirX, dirY, coverage, gapWidth, peak }；coverage = 被封锁扇区占比（0~1）。
  function findEscapeGap(field) {
    const sec = field.sec, N = field.N, bw = field.bw;
    const peak = field.peak;
    if (peak <= 0) return { dirX: 0, dirY: 0, coverage: 0, gapWidth: 1, peak: 0 };
    const blocked = peak * CONFIG.GAP_REL_THRESH;

    let covered = 0;
    for (let i = 0; i < N; i++) if (sec[i] > blocked) covered++;

    let bestLen = 0, bestScore = Infinity, bestMid = 0;
    for (let s = 0; s < N; s++) {
      if (sec[s] > blocked) continue;               // 只从「可通行」扇区起步
      let len = 0, cost = 0;
      for (let k = 0; k < N; k++) {
        const idx = (s + k) % N;
        if (sec[idx] > blocked) break;              // 撞上封锁扇区，走廊结束
        len++; cost += sec[idx];
      }
      if (len === 0) continue;
      // 评分：走廊越宽越好（主序），同宽时累计威胁越低越好
      const score = cost - len * 1000;
      if (bestLen === 0 || score < bestScore) {
        bestLen = len; bestScore = score; bestMid = s + len / 2;
      }
    }
    if (bestLen === 0) {
      // 全部方向都被封锁：退而求其次，取威胁最小的扇区作为突破方向
      let mi = 0;
      for (let i = 1; i < N; i++) if (sec[i] < sec[mi]) mi = i;
      bestMid = mi + 0.5;
      bestLen = 1;
    }
    const ang = bestMid * bw;
    return {
      dirX: Math.cos(ang), dirY: Math.sin(ang),
      coverage: covered / N, gapWidth: bestLen / N, peak,
    };
  }

  // 扇区封锁度查询（O(1)）：给定方向，返回该方向前方的威胁强度（用于「撤离路线」惩罚）
  function sectorThreat(field, dx, dy) {
    if (!field) return 0;
    let a = Math.atan2(dy, dx); if (a < 0) a += Math.PI * 2;
    const si = Math.min(field.N - 1, (a / field.bw) | 0);
    return field.sec[si];
  }

  // 转向限速：把 (pxv,pyv) 朝 (dxv,dyv) 旋转，单拍转角不超过 maxRad。
  // 作用：杜绝「上一拍向东、这一拍向西」的原地反复横跳（摇杆每拍写一次，突变=角色抖）。
  function rotateToward(pxv, pyv, dxv, dyv, maxRad) {
    const dot = pxv * dxv + pyv * dyv;
    const cross = pxv * dyv - pyv * dxv;
    let a = Math.atan2(cross, dot);
    if (a > maxRad) a = maxRad; else if (a < -maxRad) a = -maxRad;
    const c = Math.cos(a), s = Math.sin(a);
    return { dx: pxv * c - pyv * s, dy: pxv * s + pyv * c };
  }

  function collectGroundDrops(w, ctl, px, py) {
    return safe(() => {
      const fight = getFightNode(w);
      if (!fight) return { gems: [], magnets: [], chests: [], best: null };
      const seekR = stealthSeekR();
      const gems = [];
      const magnets = [];
      const chests = [];
      const seen = typeof Set === 'function' ? new Set() : null;
      const parents = [];
      const addP = (n) => { if (n && parents.indexOf(n) < 0) parents.push(n); };
      addP(fight.getChildByName('dropParent'));
      addP(fight.getChildByName('dropParent2'));
      const fp = fight.getChildByName('parent');
      if (fp) {
        addP(fp.getChildByName('dropParent'));
        addP(fp.getChildByName('dropParent2'));
        const chp = fp.children || [];
        for (let i = 0; i < chp.length; i++) {
          const n = chp[i];
          if (!n) continue;
          const nm = String(n.name || '');
          if (/skill|bullet|role|enemy|player|ui|hud|hp|bar/i.test(nm)) continue;
          if (/drop|box|chest|prop|item|award|gift|treasure|loot|reward/i.test(nm)) addP(n);
        }
      }
      const chestRe = /box|chest|treasure|crate|gift|award|宝箱/i;
      const scanNode = (n) => {
        if (!n || n.active === false) return;
        if (seen) {
          if (seen.has(n)) return;
          seen.add(n);
        }
        const nm = String(n.name || '');
        if (/skill|bullet|enemyRole|playerRole/i.test(nm)) return;
        const comps = n._components || [];
        let type = null, val = 0, chestFlag = false, isBullet = false;
        for (let i = 0; i < comps.length; i++) {
          const c = comps[i];
          if (!c) continue;
          if (c.isBullet === true) { isBullet = true; break; }
          if (c.isBox || c.isChest || c.boxType || c.chestType) chestFlag = true;
          if (typeof c.type === 'string' && !type) {
            type = c.type;
            val = Number(c.experienceValue) || 0;
          }
        }
        if (isBullet) return;
        if (!type) {
          const m = /exp([1-3])/i.exec(nm);
          if (m) type = 'exp' + m[1];
        }
        const isChest = chestFlag || chestRe.test(type || '') || chestRe.test(nm);
        if (!type && !isChest) return;
        const nx = n.position.x, ny = n.position.y;
        const dx = nx - px, dy = ny - py;
        const d = Math.sqrt(dx * dx + dy * dy);
        const maxR = isChest ? seekR.chest : seekR.exp;
        if (d > maxR) return;
        if (isChest) {
          chests.push({ x: nx, y: ny, d: d, dx: dx, dy: dy, tier: 40, isMagnet: false, isChest: true });
        } else if (/^exp[1-3]$/.test(type)) {
          gems.push({ x: nx, y: ny, d: d, dx: dx, dy: dy, tier: val > 0 ? val : (Number(type.charAt(3)) || 1), isMagnet: false });
        } else if (type === 'pickup' || /magnet|pickup/i.test(type) || /magnet|pickup/i.test(nm)) {
          magnets.push({ x: nx, y: ny, d: d, dx: dx, dy: dy, tier: 8, isMagnet: true });
        } else if (type) {
          // 开箱后的金币/道具等地面物，也值得走过去
          chests.push({ x: nx, y: ny, d: d, dx: dx, dy: dy, tier: 20, isMagnet: false, isChest: true });
        }
      };
      for (let p = 0; p < parents.length; p++) {
        const ch = parents[p].children || [];
        for (let i = 0; i < ch.length; i++) scanNode(ch[i]);
      }
      if (!gems.length && !magnets.length && !chests.length) {
        const roots = [];
        if (fp) roots.push(fp);
        roots.push(fight);
        for (let r = 0; r < roots.length; r++) {
          const ch = roots[r].children || [];
          for (let i = 0; i < ch.length; i++) {
            const n = ch[i];
            if (n && /drop|box|chest|treasure|loot/i.test(n.name || '')) {
              const kids = n.children || [];
              for (let j = 0; j < kids.length; j++) scanNode(kids[j]);
            }
          }
        }
      }
      let best = null, bestScore = -1;
      if (chests.length) {
        chests.sort((a, b) => a.d - b.d);
        best = chests[0];
        bestScore = 8000 / (best.d + 24);
      }
      if (magnets.length) {
        magnets.sort((a, b) => a.d - b.d);
        const mscore = 1200 / (magnets[0].d + 36);
        if (mscore > bestScore) { bestScore = mscore; best = magnets[0]; }
      }
      const R = CONFIG.EXP_CLUSTER_R;
      const R2 = R * R;
      for (let i = 0; i < gems.length; i++) {
        const g = gems[i];
        let cluster = 0;
        for (let j = 0; j < gems.length; j++) {
          if (i === j) continue;
          const ddx = gems[j].x - g.x, ddy = gems[j].y - g.y;
          if (ddx * ddx + ddy * ddy <= R2) cluster += gems[j].tier;
        }
        const score = (g.tier * 18 + cluster * 8) / (g.d + 50);
        if (score > bestScore) { bestScore = score; best = g; }
      }
      const bossLoot = state.lastBossLoot;
      if (bossLoot && Date.now() - bossLoot.at < CONFIG.CHEST_PRIORITY_MS) {
        const ddx = bossLoot.x - px, ddy = bossLoot.y - py;
        const d = Math.sqrt(ddx * ddx + ddy * ddy);
        if (d <= (CONFIG.CHEST_ARRIVE || 40) && !chests.length) {
          state.lastBossLoot = null;
        } else if (d > (CONFIG.CHEST_ARRIVE || 40) && d < seekR.chest) {
          const mark = { x: bossLoot.x, y: bossLoot.y, d: d, dx: ddx, dy: ddy, tier: 30, isMagnet: false, isChest: true, isKill: true };
          const score = 5000 / (d + 24);
          if (score > bestScore) { bestScore = score; best = mark; }
        }
      }
      const marks = state.killMarks || [];
      if (!best && marks.length) {
        let km = null;
        for (let i = 0; i < marks.length; i++) {
          const k = marks[i];
          const ddx = k.x - px, ddy = k.y - py;
          const d = Math.sqrt(ddx * ddx + ddy * ddy);
          if (d < 28 || d > seekR.exp) continue;
          if (!km || d < km.d) km = { x: k.x, y: k.y, d: d, dx: ddx, dy: ddy, tier: 2, isMagnet: false, isKill: true };
        }
        if (km) best = km;
      }
      return { gems: gems, magnets: magnets, chests: chests, best: best };
    }, { gems: [], magnets: [], chests: [], best: null });
  }

  /** 平稳模式：宝箱照捡；经验/击杀点偶发停一拍，避免 10s battleReport 像吸尘器。 */
  function pickLootTarget(loot) {
    const best = loot && loot.best;
    if (!best) return null;
    if (best.isChest) return best;
    if (!stealthOn()) return best;
    const now = Date.now();
    if (state._lootSkipUntil && now < state._lootSkipUntil) {
      return (best.isMagnet && best.d < 180) ? best : null;
    }
    const p = CONFIG.STEALTH_LOOT_SKIP_P;
    if (p > 0 && Math.random() < p) {
      const win = CONFIG.STEALTH_LOOT_SKIP_MS || [800, 2600];
      state._lootSkipUntil = now + randBetween(win[0], win[1]);
      return best.isMagnet ? best : null;
    }
    return best;
  }

  function rememberKills(th) {
    const now = Date.now();
    const cur = {};
    const list = (th && th.enemies) || [];
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      const id = e.uid || (Math.round(e.x) + ':' + Math.round(e.y));
      cur[id] = e;
    }
    const prev = state._enemySnap || {};
    const marks = state.killMarks || [];
    for (const id in prev) {
      if (!Object.prototype.hasOwnProperty.call(cur, id)) {
        marks.push({ x: prev[id].x, y: prev[id].y, at: now });
        if (prev[id].isBoss) {
          state.lastBossLoot = { x: prev[id].x, y: prev[id].y, at: now };
        }
      }
    }
    state.killMarks = marks.filter(k => now - k.at < 3800).slice(-16);
    state._enemySnap = cur;
  }

  // 战术移动主入口（v4.0 重写：VS 式自由动态走位）：每 80ms 决策一次，返回 true 表示已驱动移动
  // 动态决策（全部基于敌人位置/密度/威胁距离实时计算，无任何固定移动边界/范围约束）：
  //  ① 碰撞威胁（任何敌人贴近，低血/受击加权、Boss 更高、冲脸提前）→ 优先逃离；
  //  ② 弹道预测威胁 → 垂直 0.7 + 后退 0.3 混合、8 方向安全采样躲避；
  //  ③ Boss 非碰撞贴近 → 环绕走位；④ 敌群密度避让（质心反方向）；
  //  ⑤ 无威胁时 → 主动接近攻击（带冷却）+ 持续漫游（随机转向 + 敌群软排斥，绝不站桩）
  function dodgeStep(w, ctl) {
    if (!ctl) return false;
    const cfg = state.cfg || defaultCfg();
    // 「自动走位」开关：autoMove 明确控制角色是否自动移动/躲避/漫游。
    // 保留 dodge 字段作为兼容别名；当 autoMove 未定义时回退到 dodge。
    if (cfg.autoMove === false || (cfg.autoMove === undefined && cfg.dodge === false)) {
      // 立即刹车：摇杆是「持续驱动」的，仅停止下发指令不够，
      // 必须复位 isUse 与 stickNode 偏移，否则角色会沿最后一次方向一直滑行。
      // 同时清掉走位相关的中间状态，重新开启时从干净状态恢复，避免残留方向干扰。
      if (state.dodging || state.atkApproaching || !state.autoMoveBraked) {
        stopMove(ctl);
        state.dodging = false;
        state.atkApproaching = false;
        state.autoMoveBraked = true;
      }
      return false;
    }
    state.autoMoveBraked = false;   // 重新开启：允许下一帧恢复走位

    const th = collectThreats(w, ctl);
    if (!th) return false;
    state.threatScannedAt = Date.now();
    state.threatBullets = (th.bullets || []).length;
    state.bossDist = th.boss ? Math.round(th.boss.d) : null;
    state.finalBossActive = th.finalBoss === true;
    state.bossDash = !!(th.boss && th.boss.dash);
    state.playerHP = th.playerHP;
    state.fireJet = !!th.fireJet;   // v4.9：是否持有火焰喷射道具
    state.nearEnemyD = th.nearD === null || th.nearD === undefined ? null : Math.round(th.nearD);

    // v3.6：受击反馈——HP 比上次采样下降即记录受击时刻（自适应保守）
    if (th.playerHP !== null && state.lastHP !== null && th.playerHP < state.lastHP - 1) {
      state.hurtAt = Date.now();
    }
    state.lastHP = th.playerHP;
    const hurtWindow = (Date.now() - state.hurtAt) < CONFIG.HURT_WINDOW_MS;
    rememberKills(th);

    const px = ctl.node.position.x, py = ctl.node.position.y;
    const expMode = cfg.expMode !== false;
    // 只有活着的 Boss 才切保命走位。死后残留弹幕若紧急仍走 hardHit，不挡捡宝箱。
    const bossFocus = !!th.boss;
    const farmMode = expMode && !bossFocus;
    const loot = (cfg.seekGems !== false || expMode)
      ? collectGroundDrops(w, ctl, px, py)
      : { gems: [], magnets: [], chests: [], best: null };
    state.gemsNear = (loot.gems || []).length;
    state.chestsNear = (loot.chests || []).length;
    const lootT = pickLootTarget(loot);
    const lowHp = th.playerHP !== null && th.playerHP !== undefined && th.playerHP < CONFIG.LOW_HP;
    const cautious = lowHp || hurtWindow;   // v3.6：低血 或 刚受击 → 保守模式
    const cautiousUse = farmMode ? (th.playerHP !== null && th.playerHP < 48) : cautious;
    // ===== v6.0：构建威胁场（角向直方图 + 预筛集合），一次 O(N) 供全部分支复用 =====
    // 注意：必须在危险场选位之前构建 —— pickSafeTarget 也要消费这套预筛集合。
    const field = buildThreatField(px, py, th, { cautious, bossFocus });
    const gap = findEscapeGap(field);

    // v3.8：密集弹幕（近距子弹多）或 Boss 弹 → 启用危险场选位（即使 Boss 弹来源识别失败也兜底生效）
    // v6.0：判定改用「窗内子弹数」（远弹不参与），避免屏幕上飘着一堆无关远弹时白白跑危险场
    const useField = bossFocus || (field.relBullets || []).length >= CONFIG.DENSE_BULLET_N;
    // v3.8：预计算危险场最安全落点（仅 Boss 弹幕/密集弹幕场景使用，开销可控）
    let safeTarget = null;
    if (useField && (field.relBullets || []).length > 0) {
      safeTarget = pickSafeTarget(px, py, th, th.boss, field);
    }
    // 被包围判定：封锁扇区占比超阈值 → 进入「突破模式」，走最大撤离空隙
    const surrounded = gap.coverage >= CONFIG.SURROUND_COVERAGE && gap.peak > 0;
    const stick = (vx, vy, ratio) => {
      const l = Math.sqrt(vx * vx + vy * vy) || 1;
      const c = clampDirAwayFromBoss(vx / l, vy / l, px, py, th);
      return applyStick(ctl, c.dx, c.dy, ratio);
    };
    // 最高优先级：有 Boss 且已经进近身圈 → 立刻拉开，禁止喷火/捡经验/接近把它当目标冲进去
    if (th.boss && th.boss.d < (CONFIG.BOSS_NO_MELEE || 300)) {
      const c = clampDirAwayFromBoss(0, 1, px, py, th);
      let dirx = c.dx, diry = c.dy;
      const safe = pickSafeDir(px, py, dirx, diry, th, field);
      if (safe) {
        const f = clampDirAwayFromBoss(safe.dx, safe.dy, px, py, th);
        dirx = f.dx; diry = f.dy;
      }
      const ok = applyStick(ctl, dirx, diry, 1);
      if (ok) {
        state.moves++;
        state.dodging = true;
        state.lastFleeAt = Date.now();
        return true;
      }
    }
    state.surroundCoverage = Math.round(gap.coverage * 100);   // 诊断用（面板可显示）
    state.surrounded = surrounded;
    state.effBullets = (field.relBullets || []).length;        // v6.0：窗内有效弹（真正参与决策）
    state.rawBullets = (th.bullets || []).length;              // v6.0：全场弹总数（对照用）
    state.nearEnemies = (field.nearList || []).length;         // v6.0：决策近邻数（性能对照）
    // 环绕方向复核：定期按最大空隙方向校正环绕旋转方向，避免一直往被堵死的一侧绕
    const nowMs = Date.now();
    if (gap.peak > 0 && nowMs - (state.orbitRecheckAt || 0) > CONFIG.ORBIT_RECHECK_MS) {
      state.orbitRecheckAt = nowMs;
      if (!state.dodgeOrbitDir) state.dodgeOrbitDir = Math.random() < 0.5 ? 1 : -1;
      // 切向方向 = 空隙方向逆时针/顺时针旋转 90°；取与空隙同侧的那个
      if (!th.near || th.near.d < 1) { /* 无参考目标时保持原方向 */ }
      else {
        const nx = (th.near.x - px) / (th.near.d || 1), ny = (th.near.y - py) / (th.near.d || 1);
        const tangX = -ny * state.dodgeOrbitDir, tangY = nx * state.dodgeOrbitDir;
        if (tangX * gap.dirX + tangY * gap.dirY < 0) state.dodgeOrbitDir = -state.dodgeOrbitDir;
      }
    }

    let vx = 0, vy = 0, danger = 0, collided = false, urgent = false;

    // ① 碰撞威胁（最高优先级）：任何敌人（含单个小怪）进入碰撞安全距离即逃离
    //    v3.5：低血时安全距离放大；冲脸敌人提前逃离
    //    v3.6：刚受击同样放大安全距离（自适应）
    //    v3.7：Boss 优先模式下 Boss 碰撞权重 ×BOSS_THREAT_MULT、小怪 ×MINION_THREAT_DECAY
    // v6.0：只遍历「决策近邻」（已按距离取最近 K 个），不再遍历全场 300+ 敌人
    (field.nearList || []).forEach(e => {
      let safeD = e.isBoss
        ? (farmMode ? 90 : CONFIG.BOSS_COLLISION_SAFE)
        : (farmMode ? 56 : CONFIG.COLLISION_SAFE_DIST);
      if (cautiousUse) safeD *= CONFIG.LOW_HP_SAFE_MULT;
      const charge = e.toward && e.toward > 0.5 && !e.isBoss;   // 普通敌人冲脸预判
      if (charge && !farmMode) safeD *= CONFIG.PREDICT_CHARGE_MULT;
      // v6.0：威胁半径随「逼近速度」连续放大（旧版只有二值冲脸判定）
      const closing = Math.max(e.toward || 0, 0);
      if (!farmMode) safeD *= 1 + closing * CONFIG.THREAT_SPEED_W;
      if (e.d >= safeD) return;
      const k = Math.pow(1 - e.d / safeD, 1.5);
      let w = k * (e.isBoss ? 2.2 : 1) * (cautiousUse ? CONFIG.LOW_HP_WEIGHT : 1) * (charge && !farmMode ? 1.4 : 1);
      // v4.0-R1：硬碰撞区（d < safeD×0.7，马上要掉血）不衰减小怪权重——
      //        MINION_THREAT_DECAY 只应影响软决策（环绕/避让优先级），碰撞掉血是硬威胁
      if (bossFocus && e.d >= safeD * 0.7) w *= e.isBoss ? CONFIG.BOSS_THREAT_MULT : CONFIG.MINION_THREAT_DECAY;
      if (w < 0.04) return;
      const ax = (px - e.x) / (e.d || 1), ay = (py - e.y) / (e.d || 1);
      // v4.6：碰撞规避加入切向环绕——直线逃离会越离越远、自动攻击够不到、怪物堆积；
      //       改为绕最近怪风筝走位（远离 0.7 + 切向 0.6），保持在攻击距离内让自动攻击持续清怪
      // v5.2：被围时切向环绕会让玩家在包围圈里打转、持续被围殴掉血——改为以「远离」为主突破
      // v6.0：突破方向不用质心反方向（被围时质心≈自身、向量趋零），改用「最大撤离空隙」方向
      if (!state.dodgeOrbitDir) state.dodgeOrbitDir = Math.random() < 0.5 ? 1 : -1;
      const o = state.dodgeOrbitDir;
      const awayK = surrounded ? 0.95 : 0.7;
      const tangK = surrounded ? 0.2 : 0.6;
      const fw = w * 8;
      vx += (ax * awayK - ay * o * tangK) * fw;
      vy += (ay * awayK + ax * o * tangK) * fw;
      danger += w;
      collided = true;
    });

    // ② 子弹规避：垂直弹道 0.7 + 沿弹道后退 0.3（v3.6 混合——后退能更快脱离弹幕扇面）
    //    v3.5：紧急弹（命中在即）权重显著放大
    //    v3.7：Boss 弹幕权重 ×BOSS_THREAT_MULT（优先规避）
    // v6.0：只遍历预测时间窗内 + 贴脸保底的子弹（3 秒后才可能命中的远弹不参与本拍决策）
    (field.relBullets || []).forEach(b => {
      if (farmMode && !b.urgent && b.tHit > 0.4 && !b.fromBoss) return;
      const s = b.lat >= 0 ? 1 : -1;
      const baseW = (1 / Math.max(b.tHit, 0.12)) * Math.max(b.hurt, 20) / 100;
      let wgt = (b.urgent ? baseW * 3 : baseW) * (b.fromBoss ? CONFIG.BOSS_THREAT_MULT : 1);
      // v4.0-R1：命中走廊保底权重——朝玩家而来的弹即使远/低伤，也保证足以触发规避启动
      //        （修复：远距弹权重过小 → 威胁向量幅度 < 0.5 → 规避迟迟不启动）
      // v4.4：保底从 0.4 提到 0.75——方向向量模长 0.71，0.4×0.71=0.28 永远到不了触发阈值 0.5，
      //        单颗走廊弹因此漏响应（实测 respMiss）；0.75×0.71≈0.53 保证单颗即触发
      if (b.corridor) wgt = Math.max(wgt, CONFIG.BULLET_CORRIDOR_W);
      const back = CONFIG.BULLET_BACK_MIX, tang = 1 - back;
      vx += (s * b.dy * tang - b.dx * back) * wgt;
      vy += (-s * b.dx * tang - b.dy * back) * wgt;
      danger += wgt;
      if (b.urgent) urgent = true;
    });

    // ③ Boss 走位（v4.2 重写：以「击杀 Boss」为目标，v5.0 再校准：Boss 发弹幕时不靠近）——
    //    碰撞区外不再一味逃离，而是保持在攻击距离内环绕输出，让自动攻击持续削 Boss 血量；
    //    只有真冲刺（高速逼近）才侧闪，太远则主动靠近到攻击距离。
    //    v5.0：实测敌弹 hurtPercent=100（一发 100，玩家 200 HP 只能扛 2 发），
    //          Boss 发弹幕时若仍「主动靠近」→ 撞弹 3s 死（R0_real 实测规避率 0%）；
    //          故 Boss 弹幕在场时改为侧闪保命，弹幕间隙才靠近输出。
    if (th.boss) {
      const bx = px - th.boss.x, by = py - th.boss.y;
      const bl = Math.sqrt(bx * bx + by * by) || 1;
      const ux = bx / bl, uy = by / bl;
      let wgt = 0, awayK = 0, tangK = 0.9;
      if (th.boss.dash || th.boss.d < CONFIG.BOSS_KEEP_DIST) {
        wgt = th.boss.dash ? 8 : 6;
        awayK = 0.92;
        tangK = 0.38;
      } else if (th.boss.isFinalBoss) {
        // 最终 Boss 在输出环外：径向分量必须朝内（ux 是 Boss→玩家，负值才是贴回）。
        // 同时保留切向环绕，做到边躲边打，而不是直线冲脸或继续外逃。
        wgt = th.boss.d > CONFIG.FINAL_BOSS_MAX_DIST ? 7 : 4.5;
        awayK = th.boss.d > CONFIG.FINAL_BOSS_MAX_DIST ? -0.9 : -0.55;
        tangK = 0.65;
      } else {
        wgt = 2.2;
        awayK = 0.2;
        tangK = 0.95;
      }
      if (bossFocus) wgt *= CONFIG.BOSS_THREAT_MULT;
      if (!state.dodgeOrbitDir) state.dodgeOrbitDir = Math.random() < 0.5 ? 1 : -1;
      const o = state.dodgeOrbitDir;
      vx += (ux * awayK - uy * o * tangK) * wgt;
      vy += (uy * awayK + ux * o * tangK) * wgt;
      danger += wgt;
    }

    // ④ 敌群密度避让（轻权重）：贴近敌人过多时向人堆质心反方向偏移
    //    v3.7：Boss 优先模式下敌群避让权重压制（Boss 威胁优先）
    // v6.0：包围程度越高，越信任「最大撤离空隙」而非质心——被围时质心≈自身，
    //       质心反方向向量模长趋零（原地抖动）；空隙方向在任何密度下都指向真实出口。
    // 判据用 th.crowd.n（collectThreats 全量统计）：包围严重时近邻名额(28)会被占满，
    // field.crowdN 会低估 → 用全量值才不会漏判「其实已经被围了」
    const crowdN = Math.max(th.crowd ? th.crowd.n : 0, field.crowdN || 0);
    const crowdTrig = farmMode ? 14 : CONFIG.CROWD_TRIGGER_N;
    if (crowdN >= crowdTrig && !(farmMode && !cautiousUse && !surrounded)) {
      const densityW = Math.min(1 + (crowdN - crowdTrig) * 0.4, 3)
        * (bossFocus ? CONFIG.MINION_THREAT_DECAY : 1)
        * (farmMode ? 0.35 : 1);
      if (surrounded && !(farmMode && !cautiousUse)) {
        // 突破模式：全力走最大空隙（该分量足够大到压过切向环绕等次要分量）
        const wgt = CONFIG.SURROUND_BREAK_W;
        vx += gap.dirX * wgt;
        vy += gap.dirY * wgt;
        danger += wgt * 0.5;
      } else {
        // 常规密度避让：质心反方向（未形成合围时质心仍是有效信号）+ 空隙方向轻度引导
        const cl = Math.sqrt(th.crowd.sx * th.crowd.sx + th.crowd.sy * th.crowd.sy) || 1;
        vx += (-th.crowd.sx / cl) * densityW + gap.dirX * densityW * 0.35;
        vy += (-th.crowd.sy / cl) * densityW + gap.dirY * densityW * 0.35;
        danger += densityW * 0.5;
      }
    }

    // v4.0：已移除「边界回拉」（CENTER_PULL_DIST）——不再约束角色离出生点的距离，
    //       走位完全由威胁场决定，角色可在整张地图自由移动（VS 式）

    const mag = Math.sqrt(vx * vx + vy * vy);
    // v6.0：状态迟滞——进入阈值 0.5、退出阈值 0.3。
    // 旧版单一阈值：威胁在 0.5 附近波动时，每拍在「规避 ↔ 接近/漫游」间翻转，
    // 摇杆方向随之突变 → 原地抖动、反复横跳。双阈值形成回差，状态稳定后才切换。
    const magThresh = state.dodging
      ? (farmMode ? 0.9 : CONFIG.DODGE_EXIT_MAG)
      : (farmMode ? 1.25 : CONFIG.DODGE_ENTER_MAG);
    // 清怪经验模式：只有「马上要挨打」才全图逃。Boss 战时不走这套，照常躲弹。
    const hardHit = urgent || !!(th.boss && th.boss.dash) ||
      (field.nearList || []).some(e => e.d < (e.isBoss ? 84 : 54));
    // 小 Boss 宝箱：保命之后最高优先，躲开紧急弹就去开箱，不跟小怪、不喷火绕圈。
    const chestT = (loot.best && loot.best.isChest) ? loot.best
      : ((loot.chests && loot.chests[0]) || null);
    if (chestT && chestT.d > (CONFIG.CHEST_ARRIVE || 40) && !hardHit &&
        !(th.boss && th.boss.d < (CONFIG.BOSS_NO_MELEE || 300))) {
      const towardBossMelee = !!(th.boss && th.boss.d < (CONFIG.BOSS_KEEP_DIST || 340) &&
        (((chestT.x - px) * (th.boss.x - px) + (chestT.y - py) * (th.boss.y - py)) > 0));
      if (!towardBossMelee) {
        let dirx = (chestT.x - px) / (chestT.d || 1);
        let diry = (chestT.y - py) / (chestT.d || 1);
        const safe = pickSafeDir(px, py, dirx, diry, th, field);
        if (safe) { dirx = safe.dx; diry = safe.dy; }
        const ok = stick(dirx, diry, 1);
        if (ok) {
          state.moves++;
          state.chestSeeks = (state.chestSeeks || 0) + 1;
          return true;
        }
      }
    }
    // v7.0：「威胁规避」独立开关。关闭后不进入规避态，但自动走位（接近/漫游）照常 ——
    //       角色照样动、照样输出，只是不再主动躲弹躲碰撞（交给玩家自己把握）。
    const dodgeOn = flagOn('dodge');
    // 喷火：按住八方向扫射（必须写 stick.dir + isUse，游戏不看瞬时乱转）。
    if (th.fireJet && !urgent && !(th.boss && th.boss.dash)) {
      const hold = fireJetHoldDir(px, py, th);
      let dirx = hold.dx, diry = hold.dy;
      if (th.boss && th.boss.d < (CONFIG.BOSS_KEEP_DIST || 340)) {
        const f = clampDirAwayFromBoss(dirx, diry, px, py, th);
        dirx = f.dx; diry = f.dy;
      }
      const ok = applyStick(ctl, dirx, diry, 1);
      if (ok) {
        state.moves++;
        state.fireJetAims = (state.fireJetAims || 0) + 1;
        return true;
      }
    }
    if (!th.fireJet) { state.fireJetHoldUntil = 0; }

    if (dodgeOn && mag >= magThresh && (!farmMode || hardHit)) {
      // —— 威胁接管移动：规避 ——
      if (!state.dodging) {
        state.dodging = true;
        state.dodges++;
        if (collided) state.collisionEvades++;   // v3.3：碰撞规避单独计数
        if (state.atkApproaching) state.atkApproaching = false;
        state.lastFleeAt = Date.now();           // v3.5：记录逃离时刻（接近冷却用）
        LOG('威胁规避启动 #' + state.dodges + '（碰撞' + (collided ? '√' : '×') + '，子弹 ' + state.threatBullets +
          ' 颗' + (urgent ? '，紧急!' : '') + '，Boss ' + (th.boss ? ('距离 ' + state.bossDist + (th.boss.dash ? '，冲刺中！' : '')) : '无') + '）');
      }
      state.dodgeTurns++;
      // v3.6：方向锁定——进入躲避后 DODGE_HOLD_MS 内沿用记忆方向（防高频微抖）；
      //          锁定到期后重新 8 方向安全采样
      let dir = null;
      // v4.4：紧急弹（命中在即）提前打破方向锁定——锁定期间从新角度逼近的紧急弹必须立即响应
      const holding = !urgent && Date.now() < state.dodgeHoldUntil;
      if (holding && state.dodgeDir) {
        dir = { dx: state.dodgeDir.x, dy: state.dodgeDir.y };
      } else {
        // v4.0 修正（v3.8 遗留缺陷）：危险场选位结果此前只算未用——现在真正接入：
        //        Boss/密集弹幕场景下，向量规避方向与「最安全落点」方向混合，
        //        等效于人工在弹幕夹缝中找缝走位
        let idealX = vx / mag, idealY = vy / mag;
        if (safeTarget && !safeTarget.stay) {
          const fx = safeTarget.x - px, fy = safeTarget.y - py;
          const fl = Math.sqrt(fx * fx + fy * fy) || 1;
          const blend = CONFIG.DANGER_FIELD_BLEND;
          idealX = idealX * (1 - blend) + (fx / fl) * blend;
          idealY = idealY * (1 - blend) + (fy / fl) * blend;
          const il = Math.sqrt(idealX * idealX + idealY * idealY) || 1;
          idealX /= il; idealY /= il;
        }
        // v4.8：攻击牵引（增强）——技能多为角色中心 AoE，必须贴住精英/Boss 持续输出；
        //       子弹规避已改侧闪（后退分量降到 0.15），故有子弹时也保持较强牵引，避免被弹幕逼走导致输出不足
        // v5.0-R2：弹幕威胁下牵引适度（有 Boss 弹 0.5 / 普通弹 0.6）——v5.0 初版砍到 0.25 太狠，
        //          Boss 战玩家被弹幕逼到攻击距离外、Boss 血量不降（R1d 实测）；切向环绕已躲弹，牵引可恢复
        if (th.near) {
          const nx = (th.near.x - px) / (th.near.d || 1);
          const ny = (th.near.y - py) / (th.near.d || 1);
          const over = th.near.d - CONFIG.ATK_HOVER_DIST;
          // v5.1：火喷时无条件朝敌人移动——fireJet 喷射方向 = 摇杆(移动)方向，必须持续把敌人置于移动方向内
          //       （否则敌人在攻击距离内时攻击牵引不触发、移动方向=漫游/躲弹，火喷乱喷"不会动"）；
          //       非火喷保持原逻辑（距离 > hover 才牵引）
          if (over > 0 || th.fireJet) {
            const bossFire = (th.bullets || []).some(b => b.fromBoss);
            const bulletPenalty = (th.bullets || []).length > 0 ? (th.fireJet ? 0.7 : (bossFire ? 0.5 : 0.6)) : 1;
            // 火喷：朝敌人；但敌人贴脸(进入碰撞区)时反向拉开安全距离，避免边喷边撞
            let ax = nx, ay = ny;
            if (th.fireJet && th.near.d < CONFIG.COLLISION_SAFE_DIST) { ax = -nx; ay = -ny; }
            const cap = th.fireJet ? 0.8 : 0.55;
            const w2 = th.fireJet ? (cap * bulletPenalty) : (Math.min(over / 220, cap) * bulletPenalty);
            idealX = idealX * (1 - w2) + ax * w2;
            idealY = idealY * (1 - w2) + ay * w2;
            const il2 = Math.sqrt(idealX * idealX + idealY * idealY) || 1;
            idealX /= il2; idealY /= il2;
          }
        }
        // v3.5：8 方向安全采样——选「最接近理想方向且路径无挡路」的方向（无安全候选则退回理想方向）
        // v6.0：传入威胁场 → 采样改用预筛集合 + 撤离路线惩罚
        dir = pickSafeDir(px, py, idealX, idealY, th, field);
        if (!dir) dir = { dx: idealX, dy: idealY };
        // v3.5：方向记忆 + 平滑混合（威胁持续时保持大致方向，消除高频抖动/来回横跳）
        if (state.dodgeDir && !holding) {
          const dot = state.dodgeDir.x * dir.dx + state.dodgeDir.y * dir.dy;
          if (dot > 0.3) {
            const m = CONFIG.DODGE_DIR_SMOOTH;
            const sx = state.dodgeDir.x * m + dir.dx * (1 - m);
            const sy = state.dodgeDir.y * m + dir.dy * (1 - m);
            const sl = Math.sqrt(sx * sx + sy * sy) || 1;
            dir = { dx: sx / sl, dy: sy / sl };
          }
        }
        state.dodgeHoldUntil = Date.now() + CONFIG.DODGE_HOLD_MS;   // v3.6：刷新锁定
      }
      // v6.0：转向限速——单拍转角不超过 MAX_TURN_RAD（约 57°），需要掉头时至少两拍完成。
      //       摇杆每拍写一次，方向突变会直接表现为角色原地折返（"反复横跳"）。
      //       紧急威胁（命中在即）时解除限速，保命优先。
      if (state.dodgeDir && !urgent) {
        const lim = rotateToward(state.dodgeDir.x, state.dodgeDir.y, dir.dx, dir.dy, CONFIG.MAX_TURN_RAD);
        dir = { dx: lim.dx, dy: lim.dy };
      }
      state.dodgeDir = { x: dir.dx, y: dir.dy };
      {
        const f = clampDirAwayFromBoss(dir.dx, dir.dy, px, py, th);
        dir = { dx: f.dx, dy: f.dy };
        state.dodgeDir = { x: dir.dx, y: dir.dy };
      }
      // v3.5：紧急威胁时躲避距离放大（更快脱离危险区）
      const dist = CONFIG.DODGE_DIST * (urgent ? CONFIG.DODGE_URGENT_MULT : 1);
      // v4.0：无任何边界钳制（原 DODGE_BOUND ±1200 与版本A范围钳制已移除）——朝安全方向自由规避
      const tx = px + dir.dx * dist;
      const ty = py + dir.dy * dist;
      const ok = stick(tx - px, ty - py, 1);   // v3.4：躲避满速
      if (ok) state.moves++;
      return ok;
    }
    // 威胁解除：清空方向记忆，结束规避（接近/漫游立即接管，无需停摇杆）
    state.dodgeDir = null;
    state.dodging = false;

    // 最近可达敌人：在攻击距离外 → 主动接近到 ATK_STOP_DIST（保持输出距离，不贴脸）
    // v3.5：刚逃离后进入接近冷却（防「刚躲开又回头」反复横跳）
    // v3.6：刚受击同样进入接近冷却；接近方向走 8 方向安全采样（绕开弹道弧线接近）
    const near = th.near;
    const fleeCool = farmMode
      ? (hardHit && (Date.now() - (state.lastFleeAt || 0) < 400))
      : ((Date.now() - (state.lastFleeAt || 0) < CONFIG.FLEE_COOLDOWN_MS) || hurtWindow);
    if (farmMode && state.dodging && !hardHit) state.dodging = false;

    // 捡地上经验宝石（升级用）。磁铁优先；无紧急躲避时才去捡，不改拾取半径。
    // 平稳模式由 pickLootTarget 限制扫描半径并偶发停捡，避免 battleReport 过密。
    const hoverDist = farmMode ? 128 : CONFIG.ATK_HOVER_DIST;
    const stopDist = farmMode ? 76 : CONFIG.ATK_STOP_DIST;
    if (lootT && !lootT.isChest && !fleeCool && lootT.d > (CONFIG.EXP_ARRIVE || 46) && !(surrounded && !farmMode)) {
      const enemyFar = !near || near.d > hoverDist;
      const gemsUrgent = lootT.isMagnet || lootT.isKill || lootT.d < 320 || (loot.gems || []).length >= 2;
      const lootTowardBoss = !!(th.boss && th.boss.d < CONFIG.BOSS_KEEP_DIST &&
        (((lootT.x - px) * (th.boss.x - px) + (lootT.y - py) * (th.boss.y - py)) > 0));
      if ((farmMode || enemyFar || gemsUrgent) && !lootTowardBoss) {
        let dirx = (lootT.x - px) / (lootT.d || 1);
        let diry = (lootT.y - py) / (lootT.d || 1);
        const safe = pickSafeDir(px, py, dirx, diry, th, field);
        if (safe) { dirx = safe.dx; diry = safe.dy; }
        const ok = stick(dirx, diry, lootT.isMagnet ? 1 : 0.9);
        if (ok) {
          state.moves++;
          state.gemSeeks = (state.gemSeeks || 0) + 1;
          return true;
        }
      }
    }

    if (near && near.d > hoverDist && !fleeCool && !near.isBoss && !(th.boss && th.boss.d < CONFIG.BOSS_KEEP_DIST)) {
      let dirx = (near.x - px) / (near.d || 1), diry = (near.y - py) / (near.d || 1);
      const safe = pickSafeDir(px, py, dirx, diry, th, field);   // v3.6：接近也走安全采样（避弹道）
      if (safe) { dirx = safe.dx; diry = safe.dy; }
      const step = Math.min(near.d - stopDist, CONFIG.DODGE_DIST);
      // v4.0：无任何边界钳制——自由接近（方向已过安全采样）
      const tx = px + dirx * step;
      const ty = py + diry * step;
      const ok = stick(tx - px, ty - py, 0.9); // v3.4：接近用较快速度
      if (ok) {
        if (!state.atkApproaching) {
          state.atkApproaching = true;
          state.atkApproaches++;
          LOG('主动接近攻击目标（' + (near.isBoss ? 'Boss' : '小怪') + ' 距离 ' + Math.round(near.d) + 'px）#' + state.atkApproaches);
        }
        state.moves++;
        return true;
      }
      return false;
    }
    if (state.atkApproaching) state.atkApproaching = false;

    // ⑥ 无威胁持续漫游（v4.0 核心：VS 式走位，绝不站桩）
    //    敌潮持续生成 → 站桩必被包围；保持自由移动 + 敌群软排斥梯度，
    //    自动规避密集敌群与逼近危险的同时，让自动攻击持续输出
    if (!state.roamDir) {
      const a0 = Math.random() * Math.PI * 2;
      state.roamDir = { x: Math.cos(a0), y: Math.sin(a0) };
    }
    // 缓慢随机转向（随机游走，模拟人工走位节奏）
    const ra = Math.atan2(state.roamDir.y, state.roamDir.x) + (Math.random() - 0.5) * CONFIG.ROAM_TURN_RATE;
    let rx = Math.cos(ra), ry = Math.sin(ra);
    // v5.1：风筝走位——有敌人在攻击距离内时，绕最近敌人切向移动（保持敌人在 AoE 边缘持续清怪），
    //       替代纯随机漫游；否则随机漫游走偏 + 站桩被围，敌人堆积（实测 15→131）
    if (th.near && th.near.d < hoverDist) {
      if (!state.dodgeOrbitDir) state.dodgeOrbitDir = Math.random() < 0.5 ? 1 : -1;
      const o = state.dodgeOrbitDir;
      const nx = (th.near.x - px) / (th.near.d || 1);
      const ny = (th.near.y - py) / (th.near.d || 1);
      const tx = -ny * o, ty = nx * o;   // 切向（绕最近敌人）
      rx = tx * 0.7 + rx * 0.3;
      ry = ty * 0.7 + ry * 0.3;
    }
    // 风筝时顺路吸近处宝石：绕怪的同时往最近一簇经验偏一点
    if (lootT && lootT.d < 260) {
      const gx = (lootT.x - px) / (lootT.d || 1);
      const gy = (lootT.y - py) / (lootT.d || 1);
      rx = rx * 0.5 + gx * 0.5;
      ry = ry * 0.5 + gy * 0.5;
    }
    // 敌群软排斥：CROWD_RADIUS 内的敌人按贴近程度产生连续远离分量（梯度式，非二元触发）
    // v6.0：改用预筛近邻（性能）；并在接近合围时提前引入空隙引导，
    //       让漫游也保持「可撤离路线」，而不是等被围死了才切换突破模式。
    let repX = 0, repY = 0, repAny = false;
    (field.nearList || []).forEach(e => {
      if (e.d >= CONFIG.CROWD_RADIUS) return;
      const k = 1 - e.d / CONFIG.CROWD_RADIUS;
      const wgt = k * k * (e.isBoss ? 3 : 1);
      repX += ((px - e.x) / (e.d || 1)) * wgt;
      repY += ((py - e.y) / (e.d || 1)) * wgt;
      repAny = true;
    });
    if (repAny) {
      rx += repX * CONFIG.ROAM_SOFT_W;
      ry += repY * CONFIG.ROAM_SOFT_W;
      // 空隙预引导：coverage 越高越倾向往空隙走（0.45 起渐进介入，避免打断正常风筝）
      if (gap.peak > 0 && gap.coverage > 0.45) {
        const gw = (gap.coverage - 0.45) / 0.55 * CONFIG.ROAM_SOFT_W;
        rx += gap.dirX * gw;
        ry += gap.dirY * gw;
      }
      const rl = Math.sqrt(rx * rx + ry * ry) || 1;
      rx /= rl; ry /= rl;
    }
    state.roamDir = { x: rx, y: ry };
    // 8 方向安全采样：漫游也避开弹道与挡路敌人
    const safeRoam = pickSafeDir(px, py, rx, ry, th, field);
    let rdx = safeRoam ? safeRoam.dx : rx, rdy = safeRoam ? safeRoam.dy : ry;
    // v6.0：漫游转向限速——随机游走 + 采样切换容易产生逐拍抖动，
    //       对漫游方向同样做限速（无紧急威胁时），保持连贯的大弧线走位。
    if (state.roamLastDir) {
      const lim = rotateToward(state.roamLastDir.x, state.roamLastDir.y, rdx, rdy, CONFIG.MAX_TURN_RAD * 0.5);
      rdx = lim.dx; rdy = lim.dy;
    }
    state.roamLastDir = { x: rdx, y: rdy };
    const okRoam = stick(rdx, rdy, CONFIG.ROAM_RATIO);
    if (okRoam) { state.moves++; state.roams++; }
    return okRoam;
  }

  /* v6.0：决策耗时探针（性能回归基线）
   * 包裹 dodgeStep，把单次决策耗时写进 state（面板/脚本可读）：
   *   lastDodgeMs 最近一次（ms） / dodgeMsAvg 累计均值（ms） / dodgeMsMax 峰值（ms）
   * 判据：80ms 决策周期下，均值应 < 3ms、峰值 < 15ms；超阈值说明敌人/子弹规模已压过预筛护栏，
   *       需要下调 MAX_DECISION_ENEMIES 或缩短 PREDICT_WINDOW_S。
   */
  function dodgeStepTimed(w, ctl) {
    const now = (w && w.performance && w.performance.now) ? (() => w.performance.now()) : (() => Date.now());
    const t0 = now();
    try {
      return dodgeStep(w, ctl);
    } finally {
      const ms = now() - t0;
      state.lastDodgeMs = Math.round(ms * 100) / 100;
      state.dodgeMsSum = (state.dodgeMsSum || 0) + ms;
      state.dodgeMsN = (state.dodgeMsN || 0) + 1;
      if (!(state.dodgeMsMax > ms)) state.dodgeMsMax = Math.round(ms * 100) / 100;
    }
  }

  /* ================= v3.4：高频躲避循环 =================
   * 问题：v3.3 的躲避决策挂在主循环上（威胁期 300ms/次），对速度 200+ 的子弹、
   *      5x 变速（有效弹速上千）反应太慢；且高倍速下预测时长未按变速换算。
   * 方案：在游戏 window 上安装独立 setInterval（DODGE_FRAME_MS=80ms），
   *      全权接管战斗内移动（躲避/接近/漫游走位），主循环只负责选卡/拾取/重开。
   * 幂等安装（w._pxLoop 标志）；非战斗自动释放摇杆；异常静默（防刷屏）。
   */
  function installDodgeLoop(w) {
    return safe(() => {
      if (!w) return false;
      // v4.7 修复：移除 `if (w !== window) return false`——该限制要求脚本必须被注入「游戏 iframe 内」才能安装移动循环，
      //       而油猴可能只把脚本注入顶层页面（游戏 iframe 是动态创建的，油猴未必注入进去）→ 移动循环永不安装 → 角色无法移动。
      //       现改为：无论顶层还是 iframe 实例，都用「游戏 window 自身的定时器」(w.setInterval/w.clearInterval) 安装循环，
      //       跨 frame 也能正确清理；配合同代际检测，全局只有一个循环（主循环的 _pxLock 互斥已保证只有一个活跃实例）。
      // 已有循环：本实例（同代）装的则复用；旧实例残留（代际不符）则清除重装
      if (w._pxLoop) {
        if (w._pxLoopGen === MY_GEN) return 'existing';
        try { w.clearInterval(w._pxLoop); } catch (e) { }
        w._pxLoop = null;
      }
      const dodgeMs = stealthOn() ? jitter(CONFIG.STEALTH_DODGE_MS, 0.12) : CONFIG.DODGE_FRAME_MS;
      const loop = w.setInterval(() => {
        try {
          // 代际检查：更新版本注入后，旧循环立即自杀（防止多个循环互相覆盖摇杆）
          if (MY_GEN !== window._pxGen) {
            try { w.clearInterval(loop); } catch (e) { }
            if (w._pxLoop === loop) w._pxLoop = null;
            return;
          }
          if (!state.active) return;
          const fight = getFightNode(w);
          if (!fight || !fight.active) {
            // 非战斗：确保释放摇杆并复位状态
            const ctl = findPlayerCtl(w);
            if (ctl && (state.dodging || state.atkApproaching)) stopMove(ctl);
            state.dodging = false;
            state.atkApproaching = false;
            return;
          }
          const ctl = findPlayerCtl(w);
          if (!ctl || !ctl.node) return;
          dodgeStepTimed(w, ctl);   // v6.0：带耗时探针的完整战术决策（碰撞/子弹/Boss/敌群/接近/漫游走位）
          guardPlayerHP(w, ctl);    // 复用本拍 Boss 结果；关闭自动走位时会自行做轻量 Boss 扫描
        } catch (e) { /* 静默：高频循环不允许刷屏 */ }
      }, dodgeMs);
      w._pxLoop = loop;
      w._pxLoopGen = MY_GEN;
      LOG('高频躲避循环已启动（每 ' + Math.round(dodgeMs) + 'ms 决策，全权接管战斗内移动）');
      return 'installed';
    }, false);
  }

  /* ================= 选卡策略 ================= */

  function popupFingerprint(opts) {
    return opts.map(o => (o.name || '') + ':' + o.skillType + ':' + (o.isPassive ? 1 : 0) + ':' + (o.level || 0)).join('|');
  }
  function dispName(opt) {
    return safe(() => opt.presentation && opt.presentation.name, null) || opt.name || '';
  }
  function isAtkCard(opt) {
    const name = opt.name || '';
    const disp = dispName(opt);
    if (isAspdCard(opt)) return false;
    return CONFIG.ATK_PATTERNS.some(p => p.test(name) || p.test(disp));
  }
  function isAspdCard(opt) {
    if (!opt) return false;
    const name = opt.name || '';
    const disp = dispName(opt);
    return CONFIG.ASPD_PATTERNS.some(p => p.test(name) || p.test(disp));
  }

  /* ---- v3.3：技能卡片选取优先度 ----
   * 游戏技能为自动释放（各组件独立 cd 到 0 自动施放），无"主动释放顺序"概念，
   * 因此该配置只用于升级弹窗选卡：候选技能卡按配置顺序给分，越靠前越优先被选中。
   * 通过 skillType / name / presentation.name 匹配（复用 SKILL_ALIASES 别名表）。
   */
  function skillPrioBonus(opt) {
    return safe(() => {
      if (!opt) return 0;
      const list = getSkillPriorityList();
      if (!list.length) return 0;
      const rank = manualPrioRank(opt);
      return rank < 0 ? 0 : (list.length - rank) * 500;   // 第1位加分最高
    }, 0);
  }

  /* ---- v7.0：手动优先模式评分 ----
   * 严格按面板顺序：命中第 i 顺位 → 60000 - i*1000 + 等级*10。
   * 基准分 60000 高于四层评分的最高档（升级卡 40000 + level*100），
   * 因此只要命中手动列表就一定被选中，实现「玩家说了算」。
   * 未命中 → 返回 null，由调用方退回四层评分。
   */
  function manualPrioScore(opt) {
    if (!opt) return null;
    const rank = manualPrioRank(opt);
    if (rank < 0) return null;
    const level = Math.max(0, Number(opt.level) || 0);
    return 60000 - rank * 1000 + level * 10;
  }

  /* ---- v4.3 选卡评分（四层优先级） ----
   * ① 现有技能卡（升级）—— 已拥有的技能升级，等级最高优先
   * ② 玩家选择的优先技能卡 —— 命中「技能卡优先」文字列表的新技能
   * ③ 属性卡 —— 被动/属性卡（攻击力、拾取范围等）
   * ④ 其他技能卡 —— 其余新技能
   * 层级间用大间隔保证严格有序（①>②>③>④）。
   */
  function ownedSkillTypes() {
    return safe(() => {
      const w = getGameWindow() || window;
      const fight = getFightNode(w);
      if (!fight) return null;
      const ctl = (fight._components || []).filter(Boolean).find(c => c && (c.launchData || c.serverActiveSkills));
      if (!ctl) return null;
      const arr = (ctl.serverActiveSkills && ctl.serverActiveSkills.length)
        ? ctl.serverActiveSkills
        : ((ctl.launchData && ctl.launchData.activeSkills) || []);
      const s = new Set();
      for (const x of arr) {
        if (!x) continue;
        const t = (x.skillType !== undefined) ? x.skillType : x.id;
        if (t !== undefined && t !== null && t !== '') s.add(Number(t));
      }
      return s;
    }, null);
  }

  function skillMetaOf(skillType) {
    const t = Number(skillType);
    return (state.onlineCatalog && state.onlineCatalog.skillMap && state.onlineCatalog.skillMap[t]) || null;
  }
  function battleCardContext() {
    const t = state.battleStats || {};
    const b = state.boostStats || {};
    const hp = firstFinite([t.hp, b.curHP, state.playerHP], null);
    const maxHP = firstFinite([t.maxHP, b.curMaxHP], null);
    const owned = ownedSkillTypes();
    return {
      boss: t.phase === 'boss' || !!state.finalBossActive,
      late: t.phase === 'boss' || Number(t.second) >= Math.max(0, Number(t.maxSecond || 480) - 90),
      hpRatio: hp !== null && maxHP > 0 ? hp / maxHP : 1,
      crowded: Number(state.nearEnemyN || state.gemsNear || 0) >= 8,
      bullets: Math.max(Number(state.effBullets || 0), Number(state.rawBullets || 0)),
      owned: owned,
      ownedCount: owned ? owned.size : 0,
    };
  }
  function smartSkillUtility(opt, ctx) {
    const t = Number(opt && opt.skillType);
    const aoe = [5, 8, 9, 13, 14, 15];
    const bossDamage = [2, 4, 6, 10, 11, 12];
    const defensive = [1, 2, 15];
    let bonus = 0;
    if ((ctx.crowded || !ctx.late) && aoe.indexOf(t) >= 0) bonus += 700;
    if (ctx.boss && bossDamage.indexOf(t) >= 0) bonus += 900;
    if ((ctx.bullets >= 3 || ctx.hpRatio < 0.45) && defensive.indexOf(t) >= 0) bonus += 1100;
    if (t === 7 && (ctx.crowded || ctx.boss)) bonus += 550; // 寒冰控制
    return bonus;
  }
  function explainScoreOption(opt) {
    const ctx = battleCardContext();
    const t = Number(opt && opt.skillType);
    const isSkill = opt && opt.isPassive === false;
    const owned = isSkill && (Number(opt.level) > 0 || (ctx.owned && ctx.owned.has(t)));
    if (owned && Number(opt.level) >= 5) return '优先升至终极形态';
    if (owned) return '已持有技能升级';
    if (t === 202) return ctx.hpRatio < 0.55 ? '低血量优先治疗' : '治疗储备';
    if (t === 103 || isAtkCard(opt)) return ctx.boss ? 'Boss阶段补攻击' : '提升稳定输出';
    if (t === 104 || opt.name === CONFIG.PICKUP_NAME) return '前期提升经验获取';
    if (isSkill && ctx.ownedCount >= 5) return '技能栏已满，降低新技能权重';
    if (isSkill && ctx.boss) return '按Boss单体收益评分';
    if (isSkill && (ctx.crowded || !ctx.late)) return '按清怪/控场收益评分';
    return '综合收益最高';
  }

  function scoreOption(opt) {
    if (!opt) return -1;
    const isSkill = opt.isPassive === false;
    const level = Math.max(0, Number(opt.level) || 0);
    const ctx = battleCardContext();
    const ownedTypes = ctx.owned;
    const st = Number(opt.skillType);
    // 现有技能卡 = 技能卡 且（等级>0 或 已在当前技能列表）→ 升级
    const owned = isSkill && (level > 0 || (ownedTypes && ownedTypes.has(st)));

    if (owned) {
      // 已有技能升级始终优先；Lv.5→6 的终极形态额外加权。
      const meta = skillMetaOf(st);
      const evo = level >= Math.max(5, Number(meta && meta.maxLevel) - 1) ? 5000 : 0;
      return 40000 + level * 180 + evo + smartSkillUtility(opt, ctx);
    }
    if (isSkill) {
      const prio = skillPrioBonus(opt);
      // 游戏最多持有 5 个主动技能；栏位已满时不要浪费选择在新技能上。
      const slotPenalty = ctx.ownedCount >= 5 ? -26000 : 0;
      if (prio > 0) {
        // ② 玩家选择的优先技能卡
        return 30000 + prio + slotPenalty + smartSkillUtility(opt, ctx);
      }
      // ④ 其他技能卡
      return 10000 + level * 10 + slotPenalty + smartSkillUtility(opt, ctx);
    }
    // 属性/补给卡：根据血量和战斗阶段动态估值。
    if (st === 202) return 17000 + (ctx.hpRatio < 0.35 ? 9000 : (ctx.hpRatio < 0.6 ? 4500 : 0));
    if (st === 201) return 12500; // 金币不压过战斗成长
    if (st === 104 || opt.name === CONFIG.PICKUP_NAME) {
      if (flagOn('autoPickup')) return 0;
      return (!ctx.late && level < 3) ? 21400 + level * 30 : 15500;
    }
    if (st === 103 || isAtkCard(opt)) return 20300 + (ctx.boss ? 1800 : 0) + level * 20;
    if (st === 101) return 19600 + (ctx.bullets >= 3 ? 500 : 0) + level * 15;
    // 默认不点攻击速度，维持游戏原出手节奏
    if (isAspdCard(opt)) return 0;
    return 20100 + level * 10;
  }

  /**
   * 选卡入口（v7.0）：按 cardAutoStrategy 在两种模式间切换
   *   true  → 四层评分（手动顺序仅作同层加分）
   *   false → 严格手动顺序，未命中全部候选时才退回四层评分
   */
  function pickCardIdx(opts) {
    const cfg = state.cfg || defaultCfg();
    if (cfg.cardAutoStrategy !== false) return pickTargetIdx(opts, scoreOption);
    const idx = pickTargetIdx(opts, (o) => {
      const s = manualPrioScore(o);
      return s === null ? -1 : s;      // 未命中 → -1，不参与手动模式竞争
    });
    if (idx >= 0) return idx;
    LOG('手动优先顺序未命中任何候选，本轮退回自动策略');
    return pickTargetIdx(opts, scoreOption);
  }

  function pickTargetIdx(opts, scoreFn) {
    let best = -1, bestScore = -1;
    for (let i = 0; i < opts.length; i++) {
      const sc = scoreFn(opts[i]);
      if (sc > bestScore) { bestScore = sc; best = i; }
    }
    return best;
  }

  /* ================= 选卡执行 ================= */
  async function trySelectCard(w, fightS, scoreFn, tag) {
    const node = getPopupNode(w);
    if (!node) return false;

    const popupComp = getPopupComp(node);
    if (!popupComp) { WARN('弹窗已开但找不到选卡控制器'); return false; }
    state.popupSeen++;

    const opts = safe(() => fightS.getServerSkillChoiceOptions() || [], []);
    if (!opts.length) return false;

    const fp = popupFingerprint(opts);
    if (state.lastFp === fp && Date.now() - state.lastPickAt < 8000) {
      state.skippedPopups++;
      WARN('同一弹窗已尝试过且未关闭，跳过（指纹去重 #' + state.skippedPopups + '）:', fp);
      return false;
    }

    // v7.0：统一经 pickCardIdx 决策（内部按 cardAutoStrategy 选手动顺序或四层评分）
    let idx = pickCardIdx(opts);
    // 平稳：偶尔选次优卡。服务端只看到 skillType，一直拿同一套技能序列太整齐。
    if (stealthOn() && opts.length >= 2 && Math.random() < (CONFIG.STEALTH_CARD_SUBOPT || 0)) {
      const scored = [];
      for (let i = 0; i < opts.length; i++) {
        const o = opts[i];
        if (!o || o.name === CONFIG.PICKUP_NAME || isAspdCard(o)) continue;
        const s = scoreOption(o);
        if (s > 0) scored.push({ i: i, s: s });
      }
      scored.sort((a, b) => b.s - a.s);
      if (scored.length >= 2) idx = scored[1].i;
    }
    if (idx < 0 || idx >= popupComp.cardItems.length) return false;

    if (popupComp.isSelectionLocked) {
      try { popupComp.lockActions(false); } catch (e) { popupComp.isSelectionLocked = false; }
      state.lockedRecovers++;
      LOG('检测到选择锁，已恢复 (#' + state.lockedRecovers + ')');
    }

    const item = popupComp.cardItems[idx];
    const name = safe(() => (item.data && item.data.name) || opts[idx].name, '?');
    const skillType = safe(() => opts[idx].skillType, -1);
    const score = scoreFn(opts[idx]);
    const reason = explainScoreOption(opts[idx]);

    if (stealthOn()) {
      const think = CONFIG.STEALTH_CARD_THINK;
      await sleep(randBetween(think[0], think[1]));
    }

    const r = popupComp.selectCard(item);
    if (r && typeof r.then === 'function') {
      await Promise.race([r, new Promise(rs => setTimeout(rs, CONFIG.SELECT_TIMEOUT_MS))]);
    }
    const mode = (state.cfg && state.cfg.cardAutoStrategy === false) ? '手动优先' : '自动策略';
    state.lastPickAt = Date.now();
    state.lastFp = fp;
    state.picks.push({ t: Date.now(), name, skillType, level: Number(opts[idx].level) || 0, score, mode });
    state.lastCardDecision = { t: Date.now(), name: dispName(opts[idx]) || name, skillType: skillType, score: score, reason: reason, mode: mode };
    if (state.picks.length > 50) state.picks.shift();
    LOG('[' + tag + '/' + mode + '] 自动选卡 →', name, '(skillType=' + skillType + ', Lv=' + (Number(opts[idx].level) || 0) + ', 分=' + score + ')');

    await new Promise(rs => setTimeout(rs, stealthOn() ? jitter(CONFIG.VERIFY_DELAY_MS, 0.4) : CONFIG.VERIFY_DELAY_MS));
    const stillOpen = safe(() => {
      const n = getPopupNode(w);
      return n ? n.active : false;
    }, true);
    if (stillOpen) {
      WARN('选卡后弹窗未关闭（可能该卡不可用），本轮指纹已记录，稍后跳过');
    } else {
      LOG('弹窗已关闭，选卡成功');
    }
    lockSkillCadence(getPlayerObj(w));
    return true;
  }

  /* ================= UI（只挂直播间顶层，不进游戏 iframe） =================
   * v9.0：默认只有工具栏图标（礼物栏 / 鱼丸鱼翅左侧，和 DouyuEX 同一排）。
   * 点击图标弹出最简面板（运行 / 局数 / 平稳）；专业配置单独打开，保存后沿用。
   * 图标用 body fixed，避免插进礼物栏被游戏层盖住；游戏 iframe 里不再画一份。
   */
  function fmtClock(seconds) {
    const n = Math.max(0, Math.round(Number(seconds) || 0));
    return Math.floor(n / 60) + ':' + String(n % 60).padStart(2, '0');
  }
  function escHtml(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, c => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    })[c]);
  }
  function isTopWindow() {
    return safe(() => window === window.top, false);
  }

  /* ================= 老板模式（视觉遮罩，不暂停游戏） =================
   * 顶层窗口持久化开关并向游戏 iframe 广播；iframe 也挂遮罩，以覆盖 Fullscreen API
   * 只显示通用任务字段，不直接出现直播 / 游戏词汇。不要隐藏 iframe 或 canvas：否则浏览器
   * 可能暂停 rAF、改变 Cocos 尺寸或让自动操作失效。
   */
  const bossMode = {
    active: false,
    root: null,
    style: null,
    timer: null,
    chromeObserver: null,
    chromeObservedNode: null,
  };

  function readBossMode() {
    return safe(() => localStorage.getItem(CONFIG.BOSS_MODE_KEY) === '1', false);
  }

  function writeBossMode(on) {
    return safe(() => {
      localStorage.setItem(CONFIG.BOSS_MODE_KEY, on ? '1' : '0');
      return true;
    }, false);
  }

  function allowedBossOrigin(origin) {
    return safe(() => {
      const host = new URL(origin).hostname;
      return /(^|\.)(douyu\.com|douyucdn\.cn|douyucdn\.com)$/i.test(host);
    }, false);
  }

  function bossLiveState() {
    const cands = [];
    safe(() => {
      const frames = Array.from(document.querySelectorAll('iframe'));
      frames.forEach(f => {
        const s = f.contentWindow && f.contentWindow._pxState;
        if (s) cands.push(s);
      });
    }, null);
    if (window._pxState) cands.push(window._pxState);
    return cands.find(s => s && s.active) || cands[0] || state;
  }

  function bossCss() {
    return `
      html.px-boss-active{background:#0a0e13 !important}
      html.px-boss-active #px-icon,
      html.px-boss-active #px-hud,
      html.px-boss-active #px-simple,
      html.px-boss-active #px-dock,
      html.px-boss-active #px-mask{visibility:hidden !important;pointer-events:none !important}
      #px-boss-mode[hidden]{display:none !important}
      #px-boss-mode{position:fixed !important;inset:0 !important;z-index:2147483647 !important;
        display:flex !important;align-items:center;justify-content:center;box-sizing:border-box;
        overflow:auto;padding:clamp(18px,4vw,64px);background:#0a0e13;color:#aeb9b3;
        font:13px/1.55 ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,"Liberation Mono",monospace;
        letter-spacing:.01em;text-align:left;user-select:none;isolation:isolate;contain:strict}
      #px-boss-mode .px-boss-shell{width:min(860px,100%);border:1px solid #26323d;background:#0e141b;
        box-shadow:0 24px 80px rgba(0,0,0,.42)}
      #px-boss-mode .px-boss-bar{height:38px;display:flex;align-items:center;gap:7px;padding:0 13px;
        border-bottom:1px solid #26323d;background:#111923;color:#71808b;font-size:11px}
      #px-boss-mode .px-boss-lamp{width:7px;height:7px;border-radius:50%;background:#34414b}
      #px-boss-mode .px-boss-path{margin-left:7px;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      #px-boss-mode .px-boss-detach{border:0;background:transparent;color:#71808b;padding:4px 2px;
        font:inherit;cursor:pointer}
      #px-boss-mode .px-boss-detach:hover{color:#d6dfda}
      #px-boss-mode .px-boss-detach:focus-visible{outline:1px solid #6fd39a;outline-offset:3px}
      #px-boss-mode .px-boss-main{padding:clamp(20px,4vw,42px)}
      #px-boss-mode .px-boss-command{margin:0 0 24px;color:#d6dfda;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      #px-boss-mode .px-boss-prompt{color:#6fd39a}
      #px-boss-mode .px-boss-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));
        border-top:1px solid #26323d;border-left:1px solid #26323d}
      #px-boss-mode .px-boss-cell{min-width:0;padding:15px 17px;border-right:1px solid #26323d;
        border-bottom:1px solid #26323d}
      #px-boss-mode .px-boss-label{display:block;margin-bottom:4px;color:#65737e;font-size:10px;
        letter-spacing:.16em}
      #px-boss-mode .px-boss-value{display:block;color:#c6d0cb;font-size:14px;overflow:hidden;
        text-overflow:ellipsis;white-space:nowrap}
      #px-boss-mode .px-boss-value.ok{color:#6fd39a}
      #px-boss-mode .px-boss-meter{height:2px;margin-top:10px;background:#1d2831;overflow:hidden}
      #px-boss-mode .px-boss-meter i{display:block;width:0;height:100%;background:#7aa2d6;transition:width .2s linear}
      #px-boss-mode .px-boss-foot{display:flex;justify-content:space-between;gap:16px;margin-top:22px;
        color:#596671;font-size:10px}
      #px-boss-mode .px-boss-pulse{display:inline-block;width:6px;height:6px;margin-right:7px;
        border-radius:50%;background:#6fd39a}
      @media (max-width:560px){
        #px-boss-mode{padding:12px;align-items:flex-start}
        #px-boss-mode .px-boss-shell{margin-top:8px}
        #px-boss-mode .px-boss-grid{grid-template-columns:1fr}
      }
      @media (prefers-reduced-motion:reduce){#px-boss-mode .px-boss-meter i{transition:none}}
    `;
  }

  function ensureBossUI() {
    let style = document.getElementById('px-boss-css');
    if (!style) {
      const parent = document.head || document.documentElement;
      if (!parent) return null;
      style = document.createElement('style');
      style.id = 'px-boss-css';
      parent.appendChild(style);
    }
    style.textContent = bossCss();
    bossMode.style = style;

    let root = document.getElementById('px-boss-mode');
    if (!root) {
      root = document.createElement('div');
      root.id = 'px-boss-mode';
      root.hidden = true;
      root.setAttribute('role', 'application');
      root.setAttribute('aria-label', 'Local process monitor');
      root.innerHTML = `
        <section class="px-boss-shell">
          <header class="px-boss-bar">
            <i class="px-boss-lamp"></i><i class="px-boss-lamp"></i><i class="px-boss-lamp"></i>
            <span class="px-boss-path">ops@local-node: ~/workspace</span>
            <button type="button" class="px-boss-detach" title="Alt+Shift+B">detach</button>
          </header>
          <main class="px-boss-main">
            <p class="px-boss-command"><span class="px-boss-prompt">$</span> watch -n 2 taskctl status --compact</p>
            <div class="px-boss-grid">
              <div class="px-boss-cell"><span class="px-boss-label">SERVICE</span><b class="px-boss-value ok" data-boss="service">INITIALIZING</b></div>
              <div class="px-boss-cell"><span class="px-boss-label">JOB</span><b class="px-boss-value" data-boss="job">queue--- </b></div>
              <div class="px-boss-cell"><span class="px-boss-label">RUN</span><b class="px-boss-value" data-boss="run">000 / ∞</b></div>
              <div class="px-boss-cell"><span class="px-boss-label">STEP</span><b class="px-boss-value" data-boss="step">node---</b></div>
              <div class="px-boss-cell"><span class="px-boss-label">PROGRESS</span><b class="px-boss-value" data-boss="progress">0%</b><div class="px-boss-meter"><i data-boss-meter></i></div></div>
              <div class="px-boss-cell"><span class="px-boss-label">HEALTH</span><b class="px-boss-value" data-boss="health">-- / --</b></div>
              <div class="px-boss-cell"><span class="px-boss-label">EVENTS</span><b class="px-boss-value" data-boss="events">0 processed</b></div>
              <div class="px-boss-cell"><span class="px-boss-label">LATENCY</span><b class="px-boss-value" data-boss="latency">awaiting sample</b></div>
            </div>
            <footer class="px-boss-foot"><span><i class="px-boss-pulse"></i>local session attached</span><time data-boss="clock">----</time></footer>
          </main>
        </section>`;
      (document.body || document.documentElement).appendChild(root);
    }
    bossMode.root = root;
    const detach = root.querySelector('.px-boss-detach');
    if (detach) detach.onclick = () => requestBossToggle(false);
    return root;
  }

  function setBossText(name, value) {
    const el = bossMode.root && bossMode.root.querySelector('[data-boss="' + name + '"]');
    if (el) el.textContent = value;
  }

  function updateBossStatus() {
    if (MY_GEN !== window._pxGen) {
      if (bossMode.timer) clearInterval(bossMode.timer);
      bossMode.timer = null;
      return;
    }
    if (!bossMode.active) return;
    const s = bossLiveState() || {};
    const cfg = s.cfg || {};
    const bt = s.battleStats || {};
    const b = s.boostStats || {};
    const phase = cfg.autoIdle === false ? 'PAUSED' : ({
      battle: 'RUNNING', starting: 'WARMING', ending: 'FLUSHING', home: 'IDLE',
      stopped: 'HALTED', resting: 'COOLDOWN', init: 'INITIALIZING',
    })[s.phase] || 'STANDBY';
    const stage = normalizeStage(s.currentStage);
    const done = Math.max(0, Number(s.rounds) || 0);
    const limit = Math.max(0, Number(cfg.maxRounds) || 0);
    const step = Math.max(0, Number(bt.level) || 0);
    const progress = Math.max(0, Math.min(100, Number(bt.expPct) || 0));
    const hp = b.curHP == null ? (s.playerHP == null ? '--' : s.playerHP) : b.curHP;
    const maxHP = b.curMaxHP == null ? '--' : b.curMaxHP;
    const events = Math.max(0, Number(bt.kills) || 0);
    const latency = s.network && s.network.total
      ? (Math.max(0, Number(s.network.lastLatencyMs) || 0) + ' ms') : 'awaiting sample';
    setBossText('service', phase);
    setBossText('job', stage === null ? 'queue---' : 'queue-' + String(stage).padStart(3, '0'));
    setBossText('run', String(done).padStart(3, '0') + ' / ' + (limit ? String(limit).padStart(3, '0') : '∞'));
    setBossText('step', step ? 'node-' + String(step).padStart(3, '0') : 'node---');
    setBossText('progress', progress + '%');
    setBossText('health', hp + ' / ' + maxHP);
    setBossText('events', events + ' processed');
    setBossText('latency', latency);
    setBossText('clock', new Date().toLocaleString('sv-SE', { hour12: false }));
    const meter = bossMode.root && bossMode.root.querySelector('[data-boss-meter]');
    if (meter) meter.style.width = progress + '%';
  }

  function maskBossBrowserChrome() {
    if (!isTopWindow() || !bossMode.active) return;
    const shared = window._pxBossChrome || (window._pxBossChrome = {
      masked: false, originalTitle: '', icons: [],
    });
    if (!shared.masked) {
      shared.originalTitle = document.title || '';
      shared.masked = true;
    }
    if (document.title !== 'Terminal — local') {
      // document-start 时站点标题可能尚未解析；记住之后出现的最新真实标题，退出时再还原。
      if (document.title) shared.originalTitle = document.title;
      document.title = 'Terminal — local';
    }
    Array.from(document.querySelectorAll('link[rel~="icon"]')).forEach(link => {
      if (link.id === 'px-boss-favicon') return;
      if (!shared.icons.some(x => x.node === link)) {
        shared.icons.push({ node: link, rel: link.getAttribute('rel') });
      }
      if (link.getAttribute('rel') !== 'px-disabled-icon') link.setAttribute('rel', 'px-disabled-icon');
    });
    let icon = document.getElementById('px-boss-favicon');
    if (!icon) {
      icon = document.createElement('link');
      icon.id = 'px-boss-favicon';
      icon.rel = 'icon';
      icon.href = 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 64 64%22%3E%3Crect width=%2264%22 height=%2264%22 rx=%2210%22 fill=%22%230a0e13%22/%3E%3Cpath d=%22M16 20l12 12-12 12M32 44h16%22 fill=%22none%22 stroke=%22%236fd39a%22 stroke-width=%226%22/%3E%3C/svg%3E';
      (document.head || document.documentElement).appendChild(icon);
    }
  }

  function restoreBossBrowserChrome() {
    if (!isTopWindow()) return;
    const shared = window._pxBossChrome;
    if (!shared || !shared.masked) return;
    shared.masked = false;
    document.title = shared.originalTitle;
    shared.icons.forEach(x => {
      if (!x.node || !x.node.isConnected) return;
      if (x.rel == null) x.node.removeAttribute('rel');
      else x.node.setAttribute('rel', x.rel);
    });
    shared.icons = [];
    const icon = document.getElementById('px-boss-favicon');
    if (icon) icon.remove();
  }

  function watchBossBrowserChrome() {
    if (!isTopWindow() || bossMode.chromeObserver || typeof MutationObserver !== 'function') return;
    const observer = new MutationObserver(() => {
      if (MY_GEN !== window._pxGen) {
        observer.disconnect();
        bossMode.chromeObserver = null;
        bossMode.chromeObservedNode = null;
        return;
      }
      maskBossBrowserChrome();
      // document-start 极早阶段可能还没有 head；出现后缩小监听范围，避免观察直播 DOM 更新。
      if (document.head && bossMode.chromeObservedNode !== document.head) {
        observer.disconnect();
        bossMode.chromeObservedNode = document.head;
        observer.observe(document.head, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['rel'] });
      }
    });
    const target = document.head || document.documentElement;
    if (!target) return;
    bossMode.chromeObserver = observer;
    bossMode.chromeObservedNode = target;
    observer.observe(target, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['rel'] });
  }

  function broadcastBossMode(on) {
    if (!isTopWindow()) return;
    Array.from(document.querySelectorAll('iframe')).forEach(frame => {
      safe(() => frame.contentWindow.postMessage({ type: 'px-boss-sync', on: !!on }, '*'), null);
    });
  }

  function setBossMode(on, persist, broadcast) {
    bossMode.active = !!on;
    window._pxBossActive = bossMode.active;
    const root = ensureBossUI();
    if (!root) {
      if (persist && isTopWindow()) writeBossMode(bossMode.active);
      if (broadcast && isTopWindow()) broadcastBossMode(bossMode.active);
      return;
    }
    root.hidden = !bossMode.active;
    document.documentElement.classList.toggle('px-boss-active', bossMode.active);
    if (document.body) document.body.classList.toggle('px-boss-active', bossMode.active);
    if (bossMode.active) {
      updateBossStatus();
      if (!bossMode.timer) bossMode.timer = setInterval(updateBossStatus, 2000);
      if (isTopWindow()) {
        maskBossBrowserChrome();
        watchBossBrowserChrome();
      }
    } else {
      if (bossMode.timer) clearInterval(bossMode.timer);
      bossMode.timer = null;
      if (bossMode.chromeObserver) bossMode.chromeObserver.disconnect();
      bossMode.chromeObserver = null;
      bossMode.chromeObservedNode = null;
      restoreBossBrowserChrome();
    }
    if (persist && isTopWindow()) writeBossMode(bossMode.active);
    if (broadcast && isTopWindow()) broadcastBossMode(bossMode.active);
  }

  function requestBossToggle(force) {
    if (isTopWindow()) {
      setBossMode(typeof force === 'boolean' ? force : !bossMode.active, true, true);
    } else {
      safe(() => window.top.postMessage({ type: 'px-boss-toggle', force: typeof force === 'boolean' ? force : null }, '*'), null);
    }
  }

  function initBossMode(initial) {
    ensureBossUI();
    setBossMode(!!initial, false, false);
    document.addEventListener('keydown', e => {
      if (MY_GEN !== window._pxGen || e.repeat || !e.altKey || !e.shiftKey || (e.code !== 'KeyB' && String(e.key).toLowerCase() !== 'b')) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      requestBossToggle();
    }, true);
    window.addEventListener('message', ev => {
      if (MY_GEN !== window._pxGen || !ev.data || !allowedBossOrigin(ev.origin)) return;
      if (ev.data.type === 'px-boss-ready' && isTopWindow()) {
        safe(() => ev.source.postMessage({ type: 'px-boss-sync', on: bossMode.active }, '*'), null);
      } else if (ev.data.type === 'px-boss-toggle' && isTopWindow()) {
        const force = typeof ev.data.force === 'boolean' ? ev.data.force : !bossMode.active;
        setBossMode(force, true, true);
      } else if (ev.data.type === 'px-boss-sync' && !isTopWindow()) {
        setBossMode(!!ev.data.on, false, false);
      }
    });
    if (!isTopWindow()) {
      safe(() => window.top.postMessage({ type: 'px-boss-ready' }, '*'), null);
    }
    document.addEventListener('DOMContentLoaded', () => {
      ensureBossUI();
      setBossMode(bossMode.active, false, false);
      if (isTopWindow()) broadcastBossMode(bossMode.active);
    }, { once: true });
  }

  function removeInjectedUI() {
    ['px-ui', 'px-dock', 'px-icon', 'px-simple', 'px-mask', 'px-hud', 'px-dock-css'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.remove();
    });
    Array.from(document.querySelectorAll('[id*="idle-v3"], [id$="-v3-style"]')).forEach(el => el.remove());
  }
  function setupUI() {
    /* 游戏 iframe 与直播间都会命中 @match。iframe 里再画一次会在游戏画面左下角多一个图标。 */
    if (!isTopWindow()) {
      removeInjectedUI();
      return;
    }
    /* v7.0.1：旧版（v4.x）面板只会在顶层页面刷新时消失，而用户通常只重载游戏 iframe，
     * 导致升级后仍停留在旧界面。这里用 data-ui-v 标记做版本化重建：
     * 标记不符 -> 移除旧面板再建，保证升级后一定能拿到新分区 UI。 */
    // 当前版本统一由 SCRIPT_VERSION 提供；UI 缓存标记不再维护独立版本号。
    const UI_VER = SCRIPT_VERSION;
    const oldUi = document.getElementById('px-ui');
    if (oldUi && oldUi.dataset.uiV === UI_VER && document.getElementById('px-icon')) return;
    removeInjectedUI();
    const css = `
      /* 图标永远 fixed 挂在 body，不插进礼物栏（礼物栏会被游戏全屏层盖住） */
      #px-icon{display:flex !important;align-items:center;justify-content:center;
        position:fixed !important;left:12px;bottom:16px;top:auto;right:auto;
        z-index:2147483647 !important;width:36px !important;height:36px !important;margin:0 !important;
        padding:0 !important;overflow:hidden;border-radius:50%;cursor:pointer;
        background:#f3d7c4 !important;box-shadow:0 2px 10px rgba(0,0,0,.35),inset 0 0 0 1px rgba(255,255,255,.55);
        user-select:none;opacity:1 !important;visibility:visible !important;
        pointer-events:auto !important;transform:translateZ(0)}
      #px-icon img{width:100%;height:100%;object-fit:cover;border-radius:50%;display:block;pointer-events:none}
      #px-icon:hover{filter:brightness(1.08)}
      #px-icon.on{box-shadow:0 2px 10px rgba(0,0,0,.35),inset 0 0 0 2px #3ddc84}
      #px-hud{position:fixed;z-index:2147483647;left:54px;bottom:16px;top:auto;right:auto;
        padding:4px 8px;border-radius:8px;background:rgba(16,18,22,.82);color:#ddd;
        font:11px/1.45 "Microsoft YaHei",sans-serif;pointer-events:none;user-select:none;
        box-shadow:0 2px 10px rgba(0,0,0,.28)}
      #px-hud div{white-space:nowrap}
      #px-hud span{display:inline-block;width:28px;color:#8a8f98}
      #px-hud b{color:#eee;font-weight:700}
      #px-hud b.lo{color:#ff6b6b}
      #px-hud .px-hud-ver{margin-left:6px;color:#737985;font-size:9px;font-weight:400;text-decoration:none;pointer-events:auto;cursor:pointer}
      #px-hud .px-hud-ver:hover{color:#e8c36a;text-decoration:underline}
      #px-simple{display:none;position:fixed;z-index:2147483647;width:232px;padding:10px 12px 12px;
        background:#1b1e24;color:#eee;border:1px solid #333;border-radius:10px;
        box-shadow:0 10px 28px rgba(0,0,0,.4);font:12px/1.55 "Microsoft YaHei",sans-serif;user-select:none}
      #px-simple.px-open{display:block}
      #px-simple .px-sh{display:flex;justify-content:space-between;align-items:center;margin-bottom:8px}
      #px-simple .px-sh b{font-size:13px;color:#e8c36a}
      #px-simple .px-x{background:none;border:none;color:#999;font-size:16px;cursor:pointer;padding:0 2px;line-height:1}
      #px-simple .px-sw{display:flex;align-items:center;gap:6px;cursor:pointer;color:#ddd;margin:6px 0}
      #px-simple .px-sw input{margin:0;accent-color:#e8c36a}
      #px-simple .px-row{display:flex;align-items:center;gap:6px;margin:8px 0 4px}
      #px-simple .px-row label{width:36px;flex:none;color:#aaa}
      #px-simple .px-row input[type=number]{width:64px;border:1px solid #444;background:#111;color:#eee;
        border-radius:6px;padding:3px 6px;text-align:center;font:12px/1.4 inherit}
      #px-simple .px-unit{color:#777;font-size:11px}
      #px-simple .px-chips{display:flex;flex-wrap:wrap;gap:4px;margin:4px 0 2px}
      #px-simple .px-chip{border:1px solid #444;background:#111;color:#bbb;border-radius:20px;
        padding:2px 8px;cursor:pointer;font:11px inherit}
      #px-simple .px-chip.on{background:#e8c36a;border-color:#e8c36a;color:#1a2744;font-weight:700}
      #px-simple-st{margin-top:8px;padding-top:8px;border-top:1px solid #333;color:#9aa;font-size:11px;line-height:1.6}
      #px-simple-st b{color:#e8c36a}
      #px-simple .px-sprogress{display:flex;justify-content:space-between;gap:8px;margin-top:8px;
        padding:5px 7px;background:#12151a;border-radius:8px;color:#888;font-size:10px}
      #px-simple .px-sprogress b{margin-left:4px;color:#e8c36a;font-size:12px}
      #px-simple .px-sstats{display:flex;gap:6px;margin-top:8px;padding:6px 4px;background:#12151a;border-radius:8px}
      #px-simple .px-sstats div{flex:1;text-align:center;min-width:0}
      #px-simple .px-sstats span{display:block;color:#888;font-size:10px}
      #px-simple .px-sstats b{display:block;color:#eee;font-size:13px;margin-top:1px;word-break:break-all}
      #px-simple .px-sstats b.lo{color:#ff6b6b}
      #px-simple .px-battleline{margin-top:7px;padding:5px 7px;border-radius:7px;background:#12151a;
        color:#9aa;font-size:10px;line-height:1.55}
      #px-simple .px-battleline b{color:#eee}
      #px-game-restart{display:block;width:100%;margin-top:10px;border:1px solid #69493b;background:#2a211e;
        color:#f0b08e;border-radius:6px;padding:6px 0;cursor:pointer;font:12px inherit}
      #px-game-restart:hover{border-color:#e58d63;color:#ffd0b8}
      #px-game-restart:disabled{opacity:.6;cursor:wait}
      #px-boss-open{display:block;width:100%;margin-top:10px;border:1px solid #355166;background:#15232e;
        color:#9bc6df;border-radius:6px;padding:6px 0;cursor:pointer;font:12px inherit}
      #px-boss-open:hover{border-color:#6fa7c7;color:#d2ebfa}
      #px-boss-open:focus-visible{outline:2px solid #6fa7c7;outline-offset:2px}
      #px-pro-open{display:block;width:100%;margin-top:10px;border:1px solid #3a3f4a;background:#252830;
        color:#ddd;border-radius:6px;padding:6px 0;cursor:pointer;font:12px inherit}
      #px-pro-open:hover{border-color:#e8c36a;color:#e8c36a}
      #px-mask{display:none}
      #px-dock{display:none;position:fixed;z-index:2147483647;width:232px;max-height:72vh;
        flex-direction:column;padding:10px 12px 12px;box-sizing:border-box;
        background:#1b1e24;color:#eee;border:1px solid #333;border-radius:10px;
        box-shadow:0 10px 28px rgba(0,0,0,.4);font:12px/1.55 "Microsoft YaHei",sans-serif;user-select:none}
      #px-dock.px-open{display:flex}
      #px-dock .px-head{display:flex;justify-content:space-between;align-items:center;
        padding:0 0 8px;background:none;color:#e8c36a;flex:none;cursor:default}
      #px-dock .px-head b{font-size:13px;color:#e8c36a}
      #px-dock .px-min{background:none;border:none;color:#999;font-size:16px;cursor:pointer;padding:0 2px;line-height:1}
      #px-dock .px-tabs{display:grid;grid-template-columns:1fr 1fr;gap:3px;padding:3px;
        border:1px solid #333;border-radius:8px;background:#111318;flex:none}
      #px-dock .px-tab{display:flex;align-items:center;justify-content:center;gap:6px;border:0;border-radius:5px;
        padding:5px 8px;background:transparent;color:#858b95;cursor:pointer;font:12px/1.4 "Microsoft YaHei",sans-serif}
      #px-dock .px-tab:hover{color:#ddd;background:#1d2026}
      #px-dock .px-tab.on{background:#2c2922;color:#e8c36a;font-weight:700;box-shadow:inset 0 -1px 0 #e8c36a}
      #px-dock .px-tab:focus-visible{outline:2px solid #e8c36a;outline-offset:1px}
      #px-dock .px-tab .px-dot{width:6px;height:6px;border-radius:50%;background:#3ddc84}
      #px-dock .px-tab .px-dot.off{background:#ff6b6b}
      #px-dock .px-tab-pane{display:none;flex:1;min-height:0;flex-direction:column}
      #px-dock .px-tab-pane.on{display:flex}
      #px-dock .px-scroll{overflow-y:auto;overflow-x:hidden;padding:0;flex:1;min-height:0}
      #px-dock .px-scroll::-webkit-scrollbar{width:6px}
      #px-dock .px-scroll::-webkit-scrollbar-thumb{background:#3a3f4a;border-radius:3px}

      /* ── 分区 ── */
      #px-dock .px-sec{border:1px solid #333;border-radius:8px;margin-top:8px;overflow:hidden;background:#16181d}
      #px-dock .px-sec-h{display:flex;align-items:center;gap:6px;padding:6px 8px;
        background:#12151a;cursor:pointer;font-weight:700;color:#e8c36a;font-size:12px}
      #px-dock .px-sec-h .px-caret{font-size:9px;color:#8a8f98;transition:transform .15s}
      #px-dock .px-sec.fold .px-caret{transform:rotate(-90deg)}
      #px-dock .px-sec.fold .px-sec-b{display:none}
      #px-dock .px-sec-h .px-dot{width:6px;height:6px;border-radius:50%;background:#3ddc84;margin-left:auto}
      #px-dock .px-sec-h .px-dot.off{background:#555}
      #px-dock .px-sec-b{padding:8px}

      /* ── 行与控件 ── */
      #px-dock .px-row{margin-bottom:7px;display:flex;align-items:center;gap:6px}
      #px-dock .px-row:last-child{margin-bottom:0}
      #px-dock .px-row label{width:52px;flex:none;color:#aaa}
      #px-dock .px-row select,#px-dock .px-row input[type=text]{
        flex:1;min-width:0;border:1px solid #444;background:#111;color:#eee;
        border-radius:6px;padding:4px 6px;font-size:12px;font-family:inherit}
      #px-dock .px-row input[type=number]{width:58px;flex:none;text-align:center;
        border:1px solid #444;background:#111;color:#eee;border-radius:6px;padding:4px 6px;font-size:12px;font-family:inherit}
      #px-dock .px-unit{color:#777;font-size:11px;flex:none}

      /* ── 数值步进器 ── */
      #px-dock .px-num{display:flex;align-items:center;gap:4px;flex:1}
      #px-dock .px-num button{width:24px;height:24px;flex:none;border:1px solid #444;
        background:#252830;border-radius:6px;cursor:pointer;font-size:14px;line-height:1;color:#ddd;padding:0}
      #px-dock .px-num button:hover{border-color:#e8c36a;color:#e8c36a}
      #px-dock .px-num input{flex:1;min-width:0;text-align:center;border:1px solid #444;background:#111;color:#eee;
        border-radius:6px;padding:3px 4px;font-size:12px;font-family:inherit;font-weight:700}

      /* ── 快捷档位 ── */
      #px-dock .px-chips{display:flex;gap:4px;flex-wrap:wrap;margin:2px 0 0}
      #px-dock .px-chip{border:1px solid #444;background:#111;color:#bbb;
        border-radius:20px;padding:2px 8px;cursor:pointer;font-size:11px;font-family:inherit}
      #px-dock .px-chip:hover{border-color:#e8c36a;color:#e8c36a}
      #px-dock .px-chip.on{background:#e8c36a;border-color:#e8c36a;color:#1a2744;font-weight:700}

      /* ── 开关 ── */
      #px-dock .px-sw{display:flex;align-items:center;gap:6px;cursor:pointer;color:#ddd}
      #px-dock .px-sw input{margin:0;cursor:pointer;accent-color:#e8c36a;width:14px;height:14px}
      #px-dock .px-swrow{display:flex;flex-wrap:wrap;gap:10px 14px;margin-bottom:6px}
      #px-dock .px-hint{color:#777;font-size:11px;margin:3px 0 0;line-height:1.5}

      /* ── 技能优先顺序列表 ── */
      #px-dock .px-plist{border:1px solid #333;border-radius:7px;overflow:hidden;margin-top:4px}
      #px-dock .px-pitem{display:flex;align-items:center;gap:6px;padding:4px 8px;
        border-bottom:1px solid #2a2d33;font-size:11.5px;color:#ddd}
      #px-dock .px-pitem:last-child{border-bottom:0}
      #px-dock .px-pitem:nth-child(odd){background:#12151a}
      #px-dock .px-pno{width:16px;color:#e8c36a;font-weight:700;flex:none}
      #px-dock .px-pname{flex:1;color:#ddd}
      #px-dock .px-pmove{display:flex;gap:3px;flex:none}
      #px-dock .px-pmove button{width:20px;height:20px;border:1px solid #444;background:#252830;
        border-radius:4px;cursor:pointer;font-size:9px;line-height:1;color:#bbb;padding:0}
      #px-dock .px-pmove button:hover:not(:disabled){border-color:#e8c36a;color:#e8c36a}
      #px-dock .px-pmove button:disabled{opacity:.3;cursor:default}

      /* ── 状态与按钮 ── */
      #px-dock .px-st{background:#12151a;border-radius:8px;padding:8px;margin-top:8px;
        font-size:11px;color:#9aa;word-break:break-all;line-height:1.75;flex:none}
      #px-dock .px-st b{color:#e8c36a}
      #px-dock .px-btns{display:flex;gap:6px;margin-top:8px;flex:none}
      #px-dock button.px-btn{flex:1;border:none;border-radius:6px;padding:6px 0;
        cursor:pointer;font-size:12px;font-family:inherit}
      #px-dock button.px-save{background:#e8c36a;color:#1a2744;font-weight:700}
      #px-dock button.px-refresh{background:#252830;color:#ddd;border:1px solid #3a3f4a}
      #px-dock button.px-reset{background:#1b1e24;color:#ff6b6b;border:1px solid #5a3030}
      #px-dock .px-history{display:flex;flex-direction:column;gap:5px}
      #px-dock .px-hitem{padding:6px 7px;border-radius:6px;background:#111318;color:#9aa;font-size:10.5px;line-height:1.55}
      #px-dock .px-hitem b{color:#e8c36a;font-weight:700}
      #px-dock .px-hmeta{color:#707680}
      #px-dock .px-health{padding:6px 7px;margin-bottom:7px;border-radius:6px;background:#111318;color:#9aa;font-size:10.5px}
      #px-dock .px-health.ok{border-left:2px solid #3ddc84}
      #px-dock .px-health.updated{border-left:2px solid #e8c36a}
      #px-dock .px-health.warn{border-left:2px solid #ff6b6b}
    `;
    const style = document.createElement('style');
    style.id = 'px-dock-css';
    style.textContent = css;
    document.head.appendChild(style);

    const root = document.createElement('div');
    root.id = 'px-ui';
    root.dataset.uiV = UI_VER;

    const PX_LOGO = 'data:image/webp;base64,UklGRhAHAABXRUJQVlA4IAQHAABwHwCdASpgAGAAPp0+mUkloyIhMBHPGLATiWIAxCIfWX6R0nfmeNtQDDe29N3Tb0BXsh+yqLz79nsqx9V5tfYzXozx3+x5Xkm2QCxIt3UDYqGMljZ1IOVRDBin/SK0DLUkGHksMrbkGVcNUa8yWasMAUepCPJgCEt6EHbvTH/xLbE/g9/Bd85yg3857PS88SwRR0sK7YTFP/lDX3S3ARhRJeseqUmh1vPuMfaH8PhFGBKhwrJuy7+mq5lCxE9XcsN6BYcLb/lROJwN8a8dlMv/AYjENeqtMyNFSoDo8A3FwyTQaC3+9Z2mLSH7zFImqnwmaTgBmJFFf/UcXlKtRhhepioI0AD+/BOF2A1KmHFKkMs8aXOXz6pz8vrYx9iEU6Fc5F1THhfyYRi1MdfnOKVZH4vd2ZG8mb8tRso2ZYjlw++jxz0BTbFSiblLc4UXpNjofJBVmsxPMA7eEKT7ZVgoC+CKvtgRxUJihE5P/WZ+6ViUzbygpLYJpcSiOEKVHBIamJQSiE+s67PuVXPlEpOFvoYil64C5O6DqwPqAnkyNCtfrSmSOZdfc/G8CESElsJV2AVzqhm0ixRZ6c4lQrcyDy9iU+7ENvg3uvfNMHaYj7lKJcEyhn31hCH4ZAtKRbDtky6Jkwj/RLcctgmXeXIC4diUenFHvKfhssRYdSZHpjdKT1rMmGAOZGJYyL4nx5DGvOUtQvTOoNbiMf/3M/oMMxb5U7J7t90Q6WPPgd/OF3bbPWlM+OZoS7X0erqYuo/njFfma898KqljFlBGRiTRHAebJY+gGy6fKAeRujke1XwbXJfltV0Dul86si1Wx9Ooa+k0PD7xRwxjHS8XSyVeR22tJrbMPzUBCRdnf63w4u0OrB0krrGZQ54ArkQX93WFl0FfQKjvknSdK5gaIDdTNxdItd8tcznbsrUuyB+/qy8uccF37OOufC6FwY4NPk3MxtuAaHJGkpYwhRiuiT/s8gkXtnU5sDwwiy22mDGpSfydm81UMSij2ZKKhUNhHSI6YEy239Zx7TlO/RPNxKgW8dDa56GYjby40TYlCtLLfgTqkzIL3CsofWZixbLeBJM62JvtHkIhw2AqB7OS4GBdBASJNLj8ABqfGzr8jVM8dLrjFzH0fSLdJmJBJWyJoePEvnHTWLK3nhwmrD/aszn/84SQwUwkG0CpZxpW7SHQRMBx6/s5hFbZgc3BFXaA4xBU5STDumZVPeIg5LCvihWs/D3Ywdm2PqCOoUSgTwz2R0TJdKjtueckK8eXgrfSZwc4+Xe1kYFiRmL2BF58zomCe0kfenJhEO7y+Y34VPyiF0vXsZxfETsaukUknbEvRzmY917blApDcjopwRHWDMKyCD1G4Lp5J/CqDaN9iwa3QMoCgOuLQHlXF81vlzMgMo3JqBx5a/5QV9+i5Dg8qvQ5O1hxv3YcK19pSF51RInkUP7YtmsHyRXQpO/4qkHhW07ZFGTm08caR7ATP+7n7Wj7paV1IC4YR0xDc3jl5a+lL3L0scOhJwb8mZovrM7VYpN8HqCp7LHEI+gOmS0AxrL0M3Di30NIWcPOr6t4ngplvF7sX8S8AHAWMANiE917xJc0caJB7VQ8ikkbxkv1Axr1stcizxyoXN7ZJqQiNMRH7Sl6PmWDubPWamD/W6OqifHiZ44xe5TM6lqWu//Z0gkGNMjauoS4LWaiu6hsExGaLLERgXOWTBLhhxMKglZznd3yKwHw2bJLg3fn9u/87cLL3WpvtefJSRY3NG3zvuaa+Os/23S13AtRttDbJxs5lXA9kXJK/NwGUyzx9c4qUs3xHz7CqoDg6saVNeyKICZFKaS/lErKP+dcJ+iUJRGYmuleLWuuYrqYEJMS2U7A4niJIUR8x6FTO58rqSauJtWyPpxa/udpab4YR87o78sZhzcoElnt+ZQAzTw5RAQVJQyDTdyPuE+su3ad6BgvGQjrh32p4MQfrLWcvcO8756MXEBrEZQWLvMrZkSdRxl0aUtCc+WyMQsl8lmRs09xbtuYc28CebnuHLn9XOINCYDwabUeTsHQF1xo/tM8RGodHCwq5TcviJyfKbw4NU/MqUUVPlD6vo8mtd8u4y5utllhv9/5Npm2APamjMzWDylM+Rmv3PK/CwLzo1b3VUOi7x2RMTnf4x02iaIOPL3pVo6TW9zNsegI2qqDOXCJvfqxdH6g7r5DSNed4Z5tZGchNIwD8ft4rXn3kZxXgesiPYrsIo/ue/qVoLI1+rtJecRQ4fBOXQLORhVBWOwxmc+/HwbMQQlr6cR2316R6Sf9Bw9/Nn0sjg4bAJ+df5uj8D52WoC+4OZFdwfMuQNsKAgQ4kEn6d7U4FubmhXm+gFqka+rt0LAKdgXrKHUe+RW2qxoAU5O4DAAAA==';
    const icon = document.createElement('div');
    icon.id = 'px-icon';
    icon.setAttribute('role', 'button');
    icon.title = '战斗';
    const img = document.createElement('img');
    img.alt = '';
    img.src = PX_LOGO;
    icon.appendChild(img);

    const hud = document.createElement('div');
    hud.id = 'px-hud';
    hud.innerHTML = '<div><span>关卡</span> <b id="px-hud-stage">--</b>' +
      '<a class="px-hud-ver" href="' + ROOM_LINK + '" target="_blank" rel="noopener noreferrer">v' + SCRIPT_VERSION + '</a></div>' +
      '<div><span>英雄</span> <b id="px-hud-hero-level">--</b></div>' +
      '<div><span>局内</span> <b id="px-hud-battle-level">--</b></div>' +
      '<div><span>战况</span> <b id="px-hud-battle-state">--</b></div>' +
      '<div><span>攻击</span> <b id="px-hud-atk">--</b></div>' +
      '<div><span>HP</span> <b id="px-hud-hp">--</b></div>' +
      '<div><span>拾取</span> <b id="px-hud-r">--</b></div>';

    const simple = document.createElement('div');
    simple.id = 'px-simple';
    simple.innerHTML = `
      <div class="px-sh"><b>战斗</b><button type="button" class="px-x" id="px-simple-x">×</button></div>
      <label class="px-sw"><input type="checkbox" id="px-s-run">运行</label>
      <div class="px-row">
        <label>局数</label>
        <input type="number" id="px-s-rounds" min="0" step="1">
        <span class="px-unit">0=不限</span>
      </div>
      <div class="px-chips" id="px-s-round-chips"></div>
      <label class="px-sw"><input type="checkbox" id="px-s-stealth">平稳</label>
      <div class="px-sprogress">
        <span>当前关卡<b id="px-s-stage">--</b></span>
        <span>英雄等级<b id="px-s-hero-level">--</b></span>
      </div>
      <div class="px-sstats">
        <div><span>攻击</span><b id="px-s-atk">--</b></div>
        <div><span>HP</span><b id="px-s-hp">--</b></div>
        <div><span>拾取</span><b id="px-s-radius">--</b></div>
      </div>
      <div class="px-battleline" id="px-s-battle">未进入战斗</div>
      <div id="px-simple-st">—</div>
      <button type="button" id="px-boss-open" title="快捷键 Alt+Shift+B">老板模式</button>
      <button type="button" id="px-game-restart">卡住了？重启游戏</button>
      <button type="button" id="px-pro-open">专业配置</button>`;

    const mask = document.createElement('div');
    mask.id = 'px-mask';

    const panel = document.createElement('div');
    panel.id = 'px-dock';
    panel.innerHTML = `
      <div class="px-head"><b>专业配置</b><button class="px-min" type="button" title="关闭">×</button></div>
      <div class="px-tabs" role="tablist" aria-label="专业面板">
        <button type="button" class="px-tab on" id="px-tab-config-btn" role="tab" aria-selected="true" aria-controls="px-tab-config" data-tab="config">配置</button>
        <button type="button" class="px-tab" id="px-tab-status-btn" role="tab" aria-selected="false" aria-controls="px-tab-status" data-tab="status">状态<span class="px-dot" data-dot="health"></span></button>
      </div>
      <div class="px-tab-pane on" id="px-tab-config" role="tabpanel" aria-labelledby="px-tab-config-btn">
        <div class="px-scroll">

        <div class="px-sec" data-sec="stealth">
          <div class="px-sec-h"><span class="px-caret">▼</span>平稳<span class="px-dot" data-dot="stealth"></span></div>
          <div class="px-sec-b">
            <div class="px-swrow">
              <label class="px-sw"><input type="checkbox" id="px-stealth">平稳运行</label>
              <label class="px-sw"><input type="checkbox" id="px-quiet">少输出</label>
            </div>
            <div class="px-row">
              <label>间隔休息</label>
              <input type="number" id="px-restevery" min="0" step="1" title="0 = off">
              <span class="px-unit">局</span>
            </div>
            <div class="px-hint" style="margin-left:0">
              服务端打标看 10 秒击杀/经验聚合、道具拾取和升级节奏，不看走位坐标。
              攻击与拾取每次升级向面板目标推进一段，约 20 次升级达到最终目标。
              未开启拾取增强时保持游戏初始范围。普通阶段从满血自然下降，低于 2/3 后锁在 2/3；最终 Boss 锁 99999、攻击至少 200，并保持输出距离。休息填 0 表示不歇。
            </div>
          </div>
        </div>

        <div class="px-sec" data-sec="battle">
          <div class="px-sec-h"><span class="px-caret">▼</span>循环<span class="px-dot" data-dot="autoIdle"></span></div>
          <div class="px-sec-b">
            <div class="px-swrow">
              <label class="px-sw"><input type="checkbox" id="px-autoidle">自动循环</label>
            </div>
            <div class="px-row">
              <label>次数</label>
              <input type="number" id="px-rounds" min="0" step="1" title="0 = 不限次数">
              <span class="px-unit">次</span>
            </div>
            <div class="px-chips" id="px-round-chips"></div>
            <div class="px-hint" style="margin-left:84px" id="px-round-info">—</div>
          </div>
        </div>

        <div class="px-sec" data-sec="move">
          <div class="px-sec-h"><span class="px-caret">▼</span>移动<span class="px-dot" data-dot="autoMove"></span></div>
          <div class="px-sec-b">
            <div class="px-swrow">
              <label class="px-sw"><input type="checkbox" id="px-automove">自动移动</label>
              <label class="px-sw"><input type="checkbox" id="px-dodge">自动躲避</label>
              <label class="px-sw"><input type="checkbox" id="px-seekgems">捡宝石</label>
              <label class="px-sw"><input type="checkbox" id="px-expmode">经验模式</label>
            </div>
            <div class="px-hint" style="margin-left:0">
              经验模式：清小怪时少逃、打死就去捡。遇到 Boss 自动改回保命躲弹。
            </div>
          </div>
        </div>

        <div class="px-sec" data-sec="card">
          <div class="px-sec-h"><span class="px-caret">▼</span>卡片<span class="px-dot" data-dot="autoCard"></span></div>
          <div class="px-sec-b">
            <div class="px-swrow">
              <label class="px-sw"><input type="checkbox" id="px-autocard">自动选卡</label>
            </div>
            <div class="px-row">
              <label>选卡策略</label>
              <label class="px-sw"><input type="radio" name="px-cardmode" id="px-card-auto" value="auto">自动策略</label>
              <label class="px-sw"><input type="radio" name="px-cardmode" id="px-card-manual" value="manual">手动优先</label>
            </div>
            <div class="px-row" style="align-items:flex-start">
              <label style="padding-top:3px">优先顺序</label>
              <div style="flex:1;min-width:0">
                <div class="px-plist" id="px-plist"></div>
                <div class="px-row" style="margin-top:6px;margin-bottom:0">
                  <label>文本匹配</label>
                  <input type="text" id="px-prio-text" style="flex:1;min-width:0" placeholder="逗号分隔，如：立场,陨石,范围,攻击">
                </div>
                <div class="px-hint" style="margin:4px 0 0" id="px-card-hint"></div>
              </div>
            </div>
          </div>
        </div>

        <div class="px-sec fold" data-sec="boost">
          <div class="px-sec-h"><span class="px-caret">▼</span>数值<span class="px-dot" data-dot="boost"></span></div>
          <div class="px-sec-b">
            <div class="px-swrow">
              <label class="px-sw"><input type="checkbox" id="px-boost">按原值倍率</label>
            </div>
            <div class="px-row">
              <label>攻击倍率</label>
              <div class="px-num"><button data-step="-atkmul">−</button><input type="number" id="px-atkmul" min="1" max="5" step="0.1"><button data-step="+atkmul">+</button></div>
              <span class="px-unit">×</span>
            </div>
            <div class="px-chips" id="px-atkmul-chips" style="margin-left:0"></div>
            <div class="px-row">
              <label>血量倍率</label>
              <div class="px-num"><button data-step="-hpmul">−</button><input type="number" id="px-hpmul" min="1" max="5" step="0.1"><button data-step="+hpmul">+</button></div>
              <span class="px-unit">×</span>
            </div>
            <div class="px-chips" id="px-hpmul-chips" style="margin-left:0"></div>
            <div class="px-row">
              <label>拾取范围</label>
              <div class="px-num"><button data-step="-radius">−</button><input type="number" id="px-radius"><button data-step="+radius">+</button></div>
              <span class="px-unit">px</span>
            </div>
            <div class="px-swrow" style="margin-top:6px">
              <label class="px-sw"><input type="checkbox" id="px-autopickup">全图拾取</label>
              <label class="px-sw"><input type="checkbox" id="px-heal" checked disabled>普通血量锁 2/3</label>
              <label class="px-sw"><input type="checkbox" id="px-lock">持续锁定</label>
            </div>
            <div class="px-hint" style="margin-left:0">关闭“全图拾取”时，攻击和拾取从游戏初始值开始，每次升级向面板目标推进 1/20；开启“全图拾取”则直接使用最大范围。普通 HP 自然下降，低于 2/3 后高频锁住；最终 Boss 锁 HP 99999、攻击至少 200。</div>
          </div>
        </div>

        <div class="px-sec fold" data-sec="hero">
          <div class="px-sec-h"><span class="px-caret">▼</span>角色<span class="px-dot" data-dot="heroSwitch"></span></div>
          <div class="px-sec-b">
            <div class="px-swrow">
              <label class="px-sw"><input type="checkbox" id="px-heroon">自动换角色</label>
              <label class="px-sw"><input type="checkbox" id="px-heroloop">循环名单</label>
              <label class="px-sw"><input type="checkbox" id="px-heroimm">启用即切换</label>
            </div>
            <div class="px-row">
              <label>每个英雄</label>
              <div class="px-num"><button data-step="-herorounds">−</button><input type="number" id="px-herorounds" min="1" step="1"><button data-step="+herorounds">+</button></div>
              <span class="px-unit">局</span>
            </div>
            <div class="px-row">
              <label>英雄名单</label>
              <input type="text" id="px-heroassets" style="flex:1;min-width:0" placeholder="留空 = 全部，如：杰克船长,鲨鱼娘,白幽灵">
            </div>
            <div class="px-chips" id="px-hero-chips" style="margin-left:0"></div>
            <div class="px-hint" style="margin-left:0" id="px-hero-hint">—</div>
          </div>
        </div>

        </div>
        <div class="px-btns">
          <button class="px-btn px-save" id="px-save">保存并应用</button>
          <button class="px-btn px-refresh" id="px-refresh">刷新</button>
          <button class="px-btn px-reset" id="px-reset">恢复默认</button>
        </div>
      </div>
      <div class="px-tab-pane" id="px-tab-status" role="tabpanel" aria-labelledby="px-tab-status-btn" hidden>
        <div class="px-scroll">
          <div class="px-st" id="px-st">状态加载中…</div>
          <div class="px-sec" data-sec="history">
            <div class="px-sec-h"><span class="px-caret">▼</span>对局记录与自检</div>
            <div class="px-sec-b">
              <div class="px-health" id="px-health">正在检查…</div>
              <div class="px-history" id="px-history-list"><div class="px-hitem">暂无对局记录</div></div>
            </div>
          </div>
        </div>
      </div>`;
    root.appendChild(simple);
    root.appendChild(mask);
    root.appendChild(panel);
    document.body.appendChild(root);
    document.body.appendChild(hud);
    document.body.appendChild(icon);

    const $ = (sel) => panel.querySelector(sel);
    const $s = (sel) => simple.querySelector(sel);

    const visibleRect = (el) => {
      if (!el || !el.getBoundingClientRect) return null;
      const r = el.getBoundingClientRect();
      if (r.width < 8 || r.height < 8) return null;
      if (r.bottom < 0 || r.top > window.innerHeight || r.right < 0 || r.left > window.innerWidth) return null;
      const st = safe(() => window.getComputedStyle(el), null);
      if (st && (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0)) return null;
      return r;
    };
    const placeIcon = () => {
      if (!document.body) return;
      if (hud.parentElement !== document.body) document.body.appendChild(hud);
      if (icon.parentElement !== document.body || document.body.lastElementChild !== icon) {
        document.body.appendChild(icon);
      }
      const overlay = document.querySelector('iframe[src*="vibe-lab-act202608-game"], iframe[src*="magic-brother"]');
      const overR = overlay ? overlay.getBoundingClientRect() : null;
      const overlayOn = !!(overR && overR.width > 240 && overR.height > 180);
      let r = null;
      if (!overlayOn) {
        const cands = [
          document.querySelector('.ex-panel__icon'),
          document.querySelector('#js-player-toolbar .PlayerToolbar-ywInfo'),
          document.querySelector('.PlayerToolbar-Wealth, .PlayerToolbar-ywInfo, [class*="PlayerToolbar-ywInfo"]'),
        ];
        for (let i = 0; i < cands.length; i++) {
          r = visibleRect(cands[i]);
          if (r) break;
        }
      }
      if (r) {
        icon.style.left = Math.max(8, Math.round(r.left - 42)) + 'px';
        icon.style.top = Math.round(r.top + (r.height - 36) / 2) + 'px';
        icon.style.bottom = 'auto';
      } else {
        icon.style.left = '12px';
        icon.style.bottom = '16px';
        icon.style.top = 'auto';
      }
      const ir = icon.getBoundingClientRect();
      hud.style.left = Math.round(ir.right + 6) + 'px';
      if (icon.style.bottom && icon.style.bottom !== 'auto' && !icon.style.top) {
        hud.style.bottom = icon.style.bottom;
        hud.style.top = 'auto';
      } else {
        hud.style.top = Math.round(ir.top) + 'px';
        hud.style.bottom = 'auto';
      }
    };
    placeIcon();
    const mountTimer = setInterval(() => {
      if (!document.getElementById('px-ui')) { clearInterval(mountTimer); return; }
      placeIcon();
    }, 1500);

    const placePop = (el) => {
      const r = icon.getBoundingClientRect();
      const w = 232;
      let left = r.left;
      if (left + w > window.innerWidth - 8) left = window.innerWidth - w - 8;
      if (left < 8) left = 8;
      el.style.left = left + 'px';
      el.style.right = 'auto';
      el.style.bottom = Math.max(8, window.innerHeight - r.top + 8) + 'px';
      el.style.top = 'auto';
    };
    const placeSimple = () => placePop(simple);
    const placePro = () => placePop(panel);
    const setSimpleOpen = (on) => {
      simple.classList.toggle('px-open', !!on);
      if (on) { panel.classList.remove('px-open'); mask.classList.remove('px-open'); placeSimple(); }
    };
    const setProOpen = (on) => {
      panel.classList.toggle('px-open', !!on);
      mask.classList.remove('px-open');
      if (on) { simple.classList.remove('px-open'); placePro(); }
    };
    const setProTab = (name) => {
      const next = name === 'status' ? 'status' : 'config';
      panel.querySelectorAll('.px-tab').forEach(btn => {
        const active = btn.dataset.tab === next;
        btn.classList.toggle('on', active);
        btn.setAttribute('aria-selected', active ? 'true' : 'false');
        btn.tabIndex = active ? 0 : -1;
      });
      panel.querySelectorAll('.px-tab-pane').forEach(pane => {
        const active = pane.id === 'px-tab-' + next;
        pane.classList.toggle('on', active);
        pane.hidden = !active;
      });
      if (next === 'status') setTimeout(() => refreshSt(), 0);
    };
    const tabButtons = Array.from(panel.querySelectorAll('.px-tab'));
    tabButtons.forEach((btn, idx) => {
      btn.onclick = () => setProTab(btn.dataset.tab);
      btn.onkeydown = (e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        const step = e.key === 'ArrowRight' ? 1 : -1;
        const next = tabButtons[(idx + step + tabButtons.length) % tabButtons.length];
        setProTab(next.dataset.tab);
        next.focus();
      };
    });
    icon.addEventListener('mousedown', (e) => e.stopPropagation());
    icon.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (panel.classList.contains('px-open')) setProOpen(false);
      else setSimpleOpen(!simple.classList.contains('px-open'));
    });
    window.addEventListener('resize', () => {
      if (simple.classList.contains('px-open')) placeSimple();
      if (panel.classList.contains('px-open')) placePro();
    });
    $s('#px-simple-x').onclick = () => setSimpleOpen(false);
    mask.onclick = () => setProOpen(false);
    document.addEventListener('mousedown', (e) => {
      if (icon.contains(e.target)) return;
      if (simple.classList.contains('px-open') && !simple.contains(e.target)) setSimpleOpen(false);
      if (panel.classList.contains('px-open') && !panel.contains(e.target)) setProOpen(false);
    });

    // ── 分区折叠 ──
    $('.px-min').onclick = () => { setProOpen(false); setSimpleOpen(true); };
    panel.querySelectorAll('.px-sec-h').forEach(h => {
      h.onclick = () => h.parentNode.classList.toggle('fold');
    });

    /* ─────────── 控件构建 ─────────── */

    // 快捷档位（循环次数 / 变速 / 增强预设）
    const buildChips = (host, items, getVal, setVal, fmt) => {
      host.innerHTML = '';
      const sync = () => {
        const cur = getVal();
        host.querySelectorAll('.px-chip').forEach(b => {
          b.classList.toggle('on', String(b.dataset.v) === String(cur));
        });
      };
      items.forEach(v => {
        const b = document.createElement('button');
        b.className = 'px-chip';
        b.dataset.v = String(v);
        b.textContent = fmt(v);
        b.onclick = () => { setVal(v); sync(); };
        host.appendChild(b);
      });
      host._sync = sync;
      sync();
    };

    const cfgRef = { cur: loadCfg() };   // 面板内的“待保存”配置快照
    const $id = (id) => document.getElementById(id);

    const applySimple = () => {
      const cfg = Object.assign(defaultCfg(), loadCfg());
      const run = $id('px-s-run');
      const rounds = $id('px-s-rounds');
      const stealth = $id('px-s-stealth');
      if (run) cfg.autoIdle = run.checked;
      if (rounds) cfg.maxRounds = Math.max(0, parseInt(rounds.value, 10) || 0);
      if (stealth) cfg.stealth = stealth.checked;
      cfgRef.cur = cfg;
      pushCfg(cfg);
      fillCfg();
      refreshSt();
    };

    buildChips($('#px-round-chips'), CONFIG.ROUND_PRESETS,
      () => cfgRef.cur.maxRounds,
      (v) => { cfgRef.cur.maxRounds = v; $('#px-rounds').value = v; },
      (v) => (v === 0 ? '不限' : v + ' 局'));

    buildChips($s('#px-s-round-chips'), CONFIG.ROUND_PRESETS,
      () => cfgRef.cur.maxRounds,
      (v) => {
        cfgRef.cur.maxRounds = v;
        const a = $('#px-rounds'); if (a) a.value = v;
        const b = $s('#px-s-rounds'); if (b) b.value = v;
        applySimple();
      },
      (v) => (v === 0 ? '不限' : v + ' 局'));

    const fmtMul = (v) => (Number(v) === 1 ? '1× 原值' : Number(v) + '×');
    buildChips($('#px-atkmul-chips'), CONFIG.MUL_PRESETS,
      () => normalizeStatMul($('#px-atkmul').value),
      (v) => { $('#px-atkmul').value = v; cfgRef.cur.atkMul = v; },
      fmtMul);
    buildChips($('#px-hpmul-chips'), CONFIG.MUL_PRESETS,
      () => normalizeStatMul($('#px-hpmul').value),
      (v) => { $('#px-hpmul').value = v; cfgRef.cur.hpMul = v; },
      fmtMul);

    /* ── v7.1：英雄名单快捷选择（点一下加进名单，再点一下移出） ──
     * 名册优先取官方在线配置，拿不到时用游戏数据/内置 13 条常量表；
     * 无论哪种，写进配置的都是 asset 字符串，中文名只用来显示。
     */
    let heroRosterUI = safe(() => heroRoster(getGameWindow()), null) ||
      CONFIG.HERO_ROSTER.map(h => ({ asset: h.asset, skill: h.skill, name: h.name, skillCn: h.skillCn }));
    let heroRosterSig = heroRosterUI.map(h => h.asset + ':' + h.name + ':' + h.skillCn).join('|');

    const heroChipsHost = $('#px-hero-chips');
    const syncHeroChips = () => {
      const cur = String($('#px-heroassets').value || '');
      let list = [];
      // 留空表示「全部」，此时所有 chip 都点亮
      if (!cur.trim()) {
        list = heroRosterUI.map(h => h.asset);
      } else {
        list = parseHeroAssets(cur, heroRosterUI);
      }
      heroChipsHost.querySelectorAll('.px-chip').forEach(b => {
        b.classList.toggle('on', list.indexOf(b.dataset.v) >= 0);
      });
      const n = list.length;
      const per = Math.max(1, parseInt($('#px-herorounds').value, 10) || 1);
      $('#px-hero-hint').innerHTML =
        '当前名单 <b>' + n + '</b> 个' + (cur.trim() ? '' : '（留空 = 全部）') +
        '　每 ' + per + ' 局换一个' +
        (n > 1 ? '　一轮 ' + (n * per) + ' 局' : '') +
        '<br><span style="opacity:.85">切换发生在「结算回主页、点开始之前」，下一局生效；' +
        '循环开启后才会切换。chip 上写的是编号和名称。' +
        '名单里填 asset、英雄名（杰克船长）或伴生技能名（火球）都可以。</span>';
    };
    const renderHeroChips = () => {
      heroChipsHost.innerHTML = '';
      heroRosterUI.forEach(h => {
        const b = document.createElement('button');
        b.className = 'px-chip';
        b.dataset.v = h.asset;
        b.textContent = h.asset + ' ' + (h.name || h.asset) +
          (h.skillCn ? '·' + h.skillCn : '');
        b.title = '英雄：' + (h.name || '?') +
          (h.skillCn ? '　伴生技能：' + h.skillCn : '') +
          (h.skill ? '（' + h.skill + '）' : '') + '　asset=' + h.asset;
        b.onclick = () => {
          const txt = $('#px-heroassets');
          let list = String(txt.value || '').trim()
            ? parseHeroAssets(txt.value, heroRosterUI)
            : heroRosterUI.map(x => x.asset);
          const at = list.indexOf(h.asset);
          if (at >= 0) list.splice(at, 1); else list.push(h.asset);
          txt.value = list.join(',');
          syncHeroChips();
        };
        heroChipsHost.appendChild(b);
      });
      syncHeroChips();
    };
    renderHeroChips();
    heroChipsHost._sync = syncHeroChips;

    // 数值步进器（± 按钮）
    const STEPS = { atkmul: 0.1, hpmul: 0.1, radius: 100, speed: 0.5, herorounds: 1 };
    panel.querySelectorAll('.px-num button[data-step]').forEach(btn => {
      btn.onclick = () => {
        const s = btn.dataset.step;
        const sign = s[0] === '+' ? 1 : -1;
        const key = s.slice(1);
        const input = $('#px-' + (key === 'radius' ? 'radius' : key));
        if (!input) return;
        const step = STEPS[key] || 1;
        let v = Number(input.value) + sign * step;
        if (key === 'speed' || key === 'atkmul' || key === 'hpmul') {
          const cap = key === 'speed' ? CONFIG.SPEED_MAX : CONFIG.MUL_MAX;
          v = Math.max(1, Math.min(cap, Math.round(v * 10) / 10));
        } else {
          v = Math.max(1, Math.round(v));
          if (key === 'radius') v = Math.max(CONFIG.PICKUP_RADIUS_MIN, Math.min(CONFIG.PICKUP_RADIUS_MAX, v));
        }
        input.value = v;
        if (key === 'atkmul' || key === 'hpmul') {
          const host = $('#px-' + key + '-chips');
          if (host && host._sync) host._sync();
        }
      };
    });
    ['atkmul', 'hpmul'].forEach(key => {
      const input = $('#px-' + key);
      if (!input) return;
      input.addEventListener('change', () => {
        input.value = normalizeStatMul(input.value);
        const host = $('#px-' + key + '-chips');
        if (host && host._sync) host._sync();
      });
    });

    /* ── 技能优先顺序列表（上移/下移） ── */
    let prioOrder = [];
    const parsePrioText = (s) => {
      const raw = String(s || '').split(/[,，\s]+/).map(t => t.trim()).filter(Boolean);
      return raw.filter((v, i, a) => a.indexOf(v) === i);   // 去重保序
    };
    const renderPlist = () => {
      const host = $('#px-plist');
      host.innerHTML = '';
      prioOrder.forEach((label, i) => {
        const row = document.createElement('div');
        row.className = 'px-pitem';
        row.innerHTML = '<span class="px-pno">' + (i + 1) + '</span><span class="px-pname"></span>' +
          '<span class="px-pmove">' +
          '<button data-i="' + i + '" data-d="-1"' + (i === 0 ? ' disabled' : '') + '>▲</button>' +
          '<button data-i="' + i + '" data-d="1"' + (i === prioOrder.length - 1 ? ' disabled' : '') + '>▼</button>' +
          '</span>';
        row.querySelector('.px-pname').textContent = label;
        host.appendChild(row);
      });
      host.querySelectorAll('.px-pmove button').forEach(b => {
        b.onclick = () => {
          const i = Number(b.dataset.i), d = Number(b.dataset.d), j = i + d;
          if (j < 0 || j >= prioOrder.length) return;
          const t = prioOrder[i]; prioOrder[i] = prioOrder[j]; prioOrder[j] = t;
          renderPlist();
        };
      });
      // 同步文本框：拖拽排序后立即反映
      const txt = $('#px-prio-text');
      if (txt) txt.value = prioOrder.join(',');
      $('#px-card-hint').innerHTML = buildStrategyHint();
    };
    // 文本框编辑 -> 实时解析回 prioOrder 并重绘列表
    const bindPrioText = () => {
      const txt = $('#px-prio-text');
      if (!txt || txt._bound) return;
      txt._bound = true;
      txt.addEventListener('input', () => {
        prioOrder = parsePrioText(txt.value);
        renderPlist();
      });
    };

    const buildStrategyHint = () => {
      const manual = $('#px-card-manual').checked;
      // 文本匹配说明：除了内置别名，用户可以直接写卡片上的任意字样
      const known = CONFIG.SKILL_ALIASES.map(a => a.label).join('、');
      const tip = '<br><span style="opacity:.85">文本框支持任意关键词（如 范围、攻击、冷却、弹射），' +
        '按子串匹配卡片名，大小写不敏感；内置别名：' + known + '。</span>';
      if (manual) {
        return '手动优先：严格按上面顺序选，命中即选；都没命中才退回自动策略。' + tip;
      }
      return '自动策略：升级已有技能 &gt; 手动优先的新技能 &gt; 属性卡 &gt; 其他技能。' +
        '上面的顺序只作为同层级内的加分。' + tip;
    };

    /* ─────────── 配置填充 / 收集 ─────────── */
    const fillCfg = () => {
      const cfg = loadCfg();
      cfgRef.cur = cfg;
      $('#px-rounds').value = cfg.maxRounds;
      const sRun = $s('#px-s-run'); if (sRun) sRun.checked = cfg.autoIdle !== false;
      const sRounds = $s('#px-s-rounds'); if (sRounds) sRounds.value = cfg.maxRounds;
      const sStealth = $s('#px-s-stealth'); if (sStealth) sStealth.checked = cfg.stealth !== false;
      const sChips = $s('#px-s-round-chips'); if (sChips && sChips._sync) sChips._sync();
      icon.classList.toggle('on', cfg.autoIdle !== false);
      $('#px-atkmul').value = cfg.atkMul;
      $('#px-hpmul').value = cfg.hpMul;
      $('#px-radius').value = cfg.pickupRadius;
      $('#px-stealth').checked = cfg.stealth !== false;
      $('#px-quiet').checked = cfg.quietLog !== false;
      $('#px-restevery').value = Math.max(0, Number(cfg.restEvery) || 0);
      $('#px-autoidle').checked = cfg.autoIdle !== false;
      $('#px-automove').checked = cfg.autoMove !== false;
      $('#px-dodge').checked = cfg.dodge !== false;
      $('#px-seekgems').checked = cfg.seekGems !== false;
      $('#px-expmode').checked = cfg.expMode !== false;
      $('#px-autocard').checked = cfg.autoCard !== false;
      $('#px-boost').checked = cfg.boost !== false;
      $('#px-autopickup').checked = cfg.autoPickup !== false;
      $('#px-heal').checked = true;
      $('#px-lock').checked = cfg.lock !== false;
      // v7.1：换英雄
      $('#px-heroon').checked = cfg.heroSwitch === true;
      $('#px-heroloop').checked = cfg.heroLoop !== false;
      $('#px-heroimm').checked = cfg.heroSwitchImmediate !== false;
      $('#px-herorounds').value = Math.max(1, Number(cfg.heroRoundsPer) || 1);
      $('#px-heroassets').value = cfg.heroAssets || '';
      const manual = cfg.cardAutoStrategy === false;
      $('#px-card-manual').checked = manual;
      $('#px-card-auto').checked = !manual;
      // 顺序：优先用数组配置；缺失时从逗号字符串还原。保留未知关键词（文本匹配用）。
      // 仅在用户完全未配置顺序时，才把内置别名作为默认全列表补齐，避免强行把用户删掉的技能加回来。
      const ord = Array.isArray(cfg.skillPriorityOrder) && cfg.skillPriorityOrder.length
        ? cfg.skillPriorityOrder.slice()
        : parseSkillPriority(cfg.skillPriority).map(x => x.label);
      prioOrder = ord.filter((v, i, a) => a.indexOf(v) === i);   // 去重保序
      if (prioOrder.length === 0) {
        const known = CONFIG.SKILL_ALIASES.map(a => a.label);
        known.forEach(l => { if (prioOrder.indexOf(l) < 0) prioOrder.push(l); });
      }
      renderPlist();
      bindPrioText();
      $('#px-round-chips')._sync && $('#px-round-chips')._sync();
      $s('#px-s-round-chips') && $s('#px-s-round-chips')._sync && $s('#px-s-round-chips')._sync();
      $('#px-atkmul-chips')._sync && $('#px-atkmul-chips')._sync();
      $('#px-hpmul-chips')._sync && $('#px-hpmul-chips')._sync();
      $('#px-hero-chips')._sync && $('#px-hero-chips')._sync();
      // 分区标题的状态点
      ['stealth', 'autoIdle', 'autoMove', 'autoCard', 'boost', 'heroSwitch'].forEach(k => {
        const dot = panel.querySelector('.px-dot[data-dot="' + k + '"]');
        if (dot) dot.classList.toggle('off', cfg[k] === false);
      });
    };

    const collectCfg = () => {
      const cfg = defaultCfg();
      const numOf = (sel, min, max, fb) => {
        let v = Number($(sel).value);
        if (!isFinite(v)) v = fb;
        return Math.max(min, Math.min(max, v));
      };
      cfg.maxRounds = Math.max(0, parseInt($('#px-rounds').value, 10) || 0);
      cfg.speed = 1;
      cfg.speedEnabled = false;
      cfg.atkMul = normalizeStatMul(numOf('#px-atkmul', CONFIG.MUL_MIN, CONFIG.MUL_MAX, 1));
      cfg.hpMul = normalizeStatMul(numOf('#px-hpmul', CONFIG.MUL_MIN, CONFIG.MUL_MAX, 1));
      cfg.atk = Math.round(CONFIG.ATK_DEFAULT * cfg.atkMul);
      cfg.hp = Math.round(CONFIG.HP_DEFAULT * cfg.hpMul);
      cfg.pickupRadius = Math.round(numOf('#px-radius', CONFIG.PICKUP_RADIUS_MIN, CONFIG.PICKUP_RADIUS_MAX, CONFIG.PICKUP_BOOST_RADIUS));
      cfg.stealth = $('#px-stealth').checked;
      cfg.quietLog = $('#px-quiet').checked;
      cfg.restEvery = Math.max(0, parseInt($('#px-restevery').value, 10) || 0);
      cfg.restMinMs = Number(cfgRef.cur.restMinMs) || 22000;
      cfg.restMaxMs = Number(cfgRef.cur.restMaxMs) || 70000;
      cfg.autoIdle = $('#px-autoidle').checked;
      cfg.autoMove = $('#px-automove').checked;
      cfg.dodge = $('#px-dodge').checked;
      cfg.seekGems = $('#px-seekgems').checked;
      cfg.expMode = $('#px-expmode').checked;
      cfg.autoCard = $('#px-autocard').checked;
      cfg.boost = $('#px-boost').checked;
      cfg.autoPickup = $('#px-autopickup').checked;
      cfg.heal = true;
      cfg.lock = $('#px-lock').checked;
      // v7.1：换英雄
      cfg.heroSwitch = $('#px-heroon').checked;
      cfg.heroLoop = $('#px-heroloop').checked;
      cfg.heroRoundsPer = Math.max(1, parseInt($('#px-herorounds').value, 10) || 1);
      cfg.heroAssets = String($('#px-heroassets').value || '').trim();
      cfg.heroSwitchImmediate = $('#px-heroimm').checked;
      cfg.cardAutoStrategy = !$('#px-card-manual').checked;
      // 技能优先级：文本框是最终数据源（支持拖拽排序和关键词文本匹配）
      cfg.skillPriority = $('#px-prio-text').value;
      cfg.skillPriorityOrder = parsePrioText(cfg.skillPriority);
      prioOrder = cfg.skillPriorityOrder.slice();
      return cfg;
    };

    /* v7.0.1：保存必须同时落到「三个地方」，否则会出现「点了保存没反应」。
     *   ① 本窗口 localStorage      —— 面板自己下次启动读它
     *   ② 面板所在实例的 state.cfg —— 顶层实例与游戏 frame 实例各有一份，
     *      谁先抢到 _pxLock 谁就是接管游戏的那个；早年只更新了 ③，
     *      一旦顶层实例是接管方，保存就完全不生效。
     *   ③ 游戏 frame（跨文档 postMessage），由对方再落盘到它自己的 localStorage。
     */
    const pushCfg = (cfg) => {
      saveCfg(cfg);
      state.cfg = Object.assign(defaultCfg(), cfg);
      state.maxRounds = state.cfg.maxRounds;
      const ifr = document.querySelector('iframe[src*="vibe-lab-act202608-game"]');
      if (ifr && ifr.contentWindow) {
        safe(() => { ifr.contentWindow.postMessage({ type: 'px-prefs-sync', cfg: cfg }, '*'); }, null);
      }
      // 若本实例就是接管方，这里立刻重算一遍，不等下一个主循环周期
      safe(() => {
        const gw = getGameWindow();
        if (gw) { updateStatsTimer(gw); applyStats(gw); installSpeedGear(gw); }
      }, null);
      LOG('配置已保存并应用：', JSON.stringify(cfg));
    };

    fillCfg();

    $('#px-save').onclick = () => {
      const cfg = collectCfg();
      cfgRef.cur = cfg;
      pushCfg(cfg);
      fillCfg();
      refreshSt();
    };
    // 刷新：把 localStorage 里的配置重新灌回本实例（外部改动 / 排障时可用）
    $('#px-refresh').onclick = () => {
      state.cfg = loadCfg();
      state.maxRounds = state.cfg.maxRounds;
      cfgRef.cur = state.cfg;
      fillCfg();
      refreshSt();
    };
    $('#px-reset').onclick = () => {
      if (!window.confirm('恢复全部设置为默认值？')) return;
      safe(() => localStorage.removeItem(CONFIG.CFG_KEY), null);
      fillCfg();
      pushCfg(collectCfg());
      refreshSt();
      LOG('已恢复默认配置');
    };
    // 策略切换时刷新提示文案
    $('#px-card-auto').onchange = $('#px-card-manual').onchange = () => {
      $('#px-card-hint').innerHTML = buildStrategyHint();
    };
    // 循环次数输入框变化时同步档位高亮
    $('#px-rounds').oninput = () => {
      cfgRef.cur.maxRounds = Math.max(0, parseInt($('#px-rounds').value, 10) || 0);
      $('#px-round-chips')._sync && $('#px-round-chips')._sync();
      $s('#px-s-round-chips') && $s('#px-s-round-chips')._sync && $s('#px-s-round-chips')._sync();
      const sr = $s('#px-s-rounds'); if (sr) sr.value = cfgRef.cur.maxRounds;
    };
    // v7.1：换英雄 —— 局数/名单改动实时刷新提示文案与 chip 高亮
    $('#px-herorounds').oninput = () => {
      cfgRef.cur.heroRoundsPer = Math.max(1, parseInt($('#px-herorounds').value, 10) || 1);
      $('#px-hero-chips')._sync && $('#px-hero-chips')._sync();
    };
    $('#px-heroassets').addEventListener('input', () => {
      cfgRef.cur.heroAssets = String($('#px-heroassets').value || '').trim();
      $('#px-hero-chips')._sync && $('#px-hero-chips')._sync();
    });
    $('#px-heroloop').onchange = () => {
      cfgRef.cur.heroLoop = $('#px-heroloop').checked;
    };
    $('#px-heroon').onchange = () => {
      cfgRef.cur.heroSwitch = $('#px-heroon').checked;
      const dot = panel.querySelector('.px-dot[data-dot="heroSwitch"]');
      if (dot) dot.classList.toggle('off', !$('#px-heroon').checked);
    };
    $('#px-heroimm').onchange = () => {
      cfgRef.cur.heroSwitchImmediate = $('#px-heroimm').checked;
    };
    $('#px-stealth').onchange = () => {
      cfgRef.cur.stealth = $('#px-stealth').checked;
      const dot = panel.querySelector('.px-dot[data-dot="stealth"]');
      if (dot) dot.classList.toggle('off', !$('#px-stealth').checked);
    };
    $('#px-quiet').onchange = () => {
      cfgRef.cur.quietLog = $('#px-quiet').checked;
    };
    $s('#px-s-run').onchange = () => applySimple();
    $s('#px-s-stealth').onchange = () => applySimple();
    $s('#px-s-rounds').onchange = () => applySimple();
    $s('#px-s-rounds').oninput = () => {
      cfgRef.cur.maxRounds = Math.max(0, parseInt($s('#px-s-rounds').value, 10) || 0);
      $s('#px-s-round-chips')._sync && $s('#px-s-round-chips')._sync();
    };
    $id('px-game-restart').onclick = () => {
      if (!window.confirm('只重启游戏界面？当前未完成的对局会中断，直播间网页、脚本配置和累计局数会保留。')) return;
      const btn = $id('px-game-restart');
      const ok = restartGameInterface();
      if (btn) {
        btn.disabled = !!ok;
        btn.textContent = ok ? '游戏正在重启…' : '未找到游戏界面';
        setTimeout(() => {
          if (!btn) return;
          btn.disabled = false;
          btn.textContent = '卡住了？重启游戏';
        }, ok ? 5000 : 2200);
      }
    };
    $id('px-boss-open').onclick = () => requestBossToggle(true);
    $id('px-pro-open').onclick = () => { fillCfg(); setProTab('config'); setProOpen(true); };

    /* ─────────── 状态区 ─────────── */
    const refreshSt = () => {
      const st = document.getElementById('px-st');
      if (!st) return;

      /* v7.0.1：状态源必须选「实际接管游戏的那一个实例」。
       * 顶层面板与游戏 frame 各有一个实例，但同一时刻只有一个拿到 _pxLock；
       * 早先版本固定读游戏 frame 的实例，当顶层实例接管时进度会一直显示 0。
       * 这里把两边都列出来，优先取 active 的，其次回退到任意一个。 */
      const ifr = document.querySelector('iframe[src*="vibe-lab-act202608-game"]');
      const cands = [];
      if (ifr && ifr.contentWindow && ifr.contentWindow._pxState) cands.push(ifr.contentWindow._pxState);
      if (window._pxState) cands.push(window._pxState);
      const live = cands.find(s => s && s.active) || cands[0] || null;
      // 上限值同样以「活跃实例」的配置为准，避免顶层与 frame 配置短暂不一致时显示错误
      const liveCfg = (live && live.cfg) ? live.cfg : null;
      const cfg = liveCfg || cfgRef.cur || loadCfg();
      const onlineHeroes = live && live.onlineCatalog && live.onlineCatalog.heroes;
      if (Array.isArray(onlineHeroes) && onlineHeroes.length) {
        const nextSig = onlineHeroes.map(h => h.asset + ':' + h.name + ':' + h.skillCn).join('|');
        if (nextSig !== heroRosterSig) {
          heroRosterUI = onlineHeroes.map(h => Object.assign({}, h));
          heroRosterSig = nextSig;
          renderHeroChips();
        }
      }
      const done = live ? (live.rounds || 0) : (state.rounds || 0);
      const limit = Number(cfg.maxRounds) || 0;
      let roundTxt;
      if (limit <= 0) {
        roundTxt = '已完成 <b>' + done + '</b> 局 <span style="color:#999">（不限次数）</span>';
      } else {
        const left = Math.max(0, limit - done);
        const doneTxt = done >= limit
          ? '<b style="color:#c0392b">' + done + '</b>'
          : '<b>' + done + '</b>';
        roundTxt = doneTxt + ' / ' + limit + ' 局' +
          (left > 0 ? '　剩余 <b>' + left + '</b> 局' : '　<b style="color:#c0392b">已完成</b>') +
          '　<span style="color:#999">' + Math.round(done / limit * 100) + '%</span>';
      }
      $('#px-round-info').innerHTML = roundTxt;
      icon.classList.toggle('on', cfg.autoIdle !== false);
      const b = (live && live.boostStats) || {};
      const atkTxt = (b.curATK == null ? '--' : String(b.curATK));
      let hpTxt = '--';
      let hpLo = false;
      if (b.curHP != null) {
        hpTxt = (b.curMaxHP != null) ? (b.curHP + '/' + b.curMaxHP) : String(b.curHP);
        if (b.curMaxHP > 0 && b.curHP / b.curMaxHP < 0.4) hpLo = true;
      } else if (live && live.playerHP != null) {
        hpTxt = String(live.playerHP);
      }
      const rTxt = (b.curRadius == null ? '--' : (b.curRadius + 'px'));
      const stageTxt = (live && normalizeStage(live.currentStage) !== null)
        ? ('第' + live.currentStage + '关') : '--';
      const heroLevelTxt = (live && normalizeHeroLevel(live.heroLevel) !== null)
        ? ('Lv.' + live.heroLevel) : '--';
      const bt = (live && live.battleStats) || null;
      const battleLevelTxt = bt ? ('Lv.' + (bt.level || 1) + ' · ' + (bt.expPct || 0) + '%') : '--';
      const battleStateTxt = bt
        ? ((bt.kills || 0) + '杀 · ' + (bt.phase === 'boss' ? 'Boss ' : '') + fmtClock(bt.phaseLeft))
        : '--';
      const setTxt = (id, txt, lo) => {
        const el = $id(id);
        if (!el) return;
        el.textContent = txt;
        el.classList.toggle('lo', !!lo);
      };
      setTxt('px-hud-stage', stageTxt, false);
      setTxt('px-hud-hero-level', heroLevelTxt, false);
      setTxt('px-hud-battle-level', battleLevelTxt, false);
      setTxt('px-hud-battle-state', battleStateTxt, false);
      setTxt('px-hud-atk', atkTxt, false);
      setTxt('px-hud-hp', hpTxt, hpLo);
      setTxt('px-hud-r', rTxt, false);
      setTxt('px-s-stage', stageTxt, false);
      setTxt('px-s-hero-level', heroLevelTxt, false);
      setTxt('px-s-atk', atkTxt, false);
      setTxt('px-s-hp', hpTxt, hpLo);
      setTxt('px-s-radius', rTxt, false);
      const simpleBattle = $id('px-s-battle');
      if (simpleBattle) {
        simpleBattle.innerHTML = bt
          ? '<b>局内 Lv.' + (bt.level || 1) + '</b>　经验 ' + (bt.expPct || 0) + '%　击杀 <b>' + (bt.kills || 0) +
            '</b><br>' + escHtml(bt.phaseLabel || '') + ' ' + fmtClock(bt.phaseLeft) +
            ((live && live.lastCardDecision) ? '　上次选卡：' + escHtml(live.lastCardDecision.name) : '')
          : '未进入战斗';
      }

      const compat = (live && live.compatibility) || null;
      const net = (live && live.network) || null;
      const health = $id('px-health');
      if (health) {
        const hs = compat ? compat.status : 'warn';
        health.className = 'px-health ' + hs;
        const statusName = hs === 'ok' ? '兼容正常' : (hs === 'updated' ? '检测到资源更新，核心接口仍可用' : '兼容性警告');
        const netText = net
          ? ('请求 ' + net.success + '/' + net.total + ' 成功　最近 ' + net.lastLatencyMs + 'ms' +
            (net.consecutiveFailures ? '　连续失败 ' + net.consecutiveFailures : ''))
          : '尚无对局网络样本';
        health.innerHTML = '<b>' + statusName + '</b><br>' + escHtml(netText) +
          (compat ? '<br><span class="px-hmeta">前端 ' + escHtml(compat.frontBundle) + ' · 游戏 ' + escHtml(compat.gameBundle) + '</span>' : '') +
          ((live && live.catalogStatus) ? '<br><span class="px-hmeta">在线配置：' + escHtml(live.catalogStatus) + '</span>' : '');
        const dot = panel.querySelector('.px-dot[data-dot="health"]');
        if (dot) dot.classList.toggle('off', hs === 'warn');
      }
      const historyHost = $id('px-history-list');
      if (historyHost) {
        const history = (live && live.battleHistory) || loadBattleHistory();
        historyHost.innerHTML = history && history.length ? history.slice(0, 8).map(x => {
          const title = (x.stage ? '第' + x.stage + '关' : '未知关卡') + ' · ' + (x.hero || ('英雄' + (x.heroAsset || '--')));
          return '<div class="px-hitem"><b>' + escHtml(title) + '</b>　' + escHtml(x.reason || '结束') +
            '<br>局内 Lv.' + (x.battleLevel || 1) + '　击杀 ' + (x.kills || 0) + '　用时 ' + fmtClock(x.duration) +
            '　最低HP ' + (x.minHP == null ? '--' : escHtml(x.minHP)) +
            '<br><span class="px-hmeta">英雄 ' + (x.heroLevel ? 'Lv.' + x.heroLevel : '--') +
            ' · 选卡 ' + (x.picks || 0) + ' · 规避 ' + (x.dodges || 0) + '</span></div>';
        }).join('') : '<div class="px-hitem">暂无对局记录</div>';
      }
      const simpleSt = $id('px-simple-st');
      if (simpleSt) {
        const restLeft = (live && live.restingUntil && live.restingUntil > Date.now())
          ? Math.ceil((live.restingUntil - Date.now()) / 1000) : 0;
        simpleSt.innerHTML =
          (cfg.autoIdle !== false ? '<b>运行中</b>' : '已暂停') +
          '　第 <b>' + done + '</b> 局' +
          (limit > 0 ? ' / ' + limit : '') +
          (cfg.stealth !== false ? '　平稳' : '') +
          (live && live.phase ? '　' + live.phase : '') +
          (restLeft > 0 ? '　休息 ' + restLeft + 's' : '') +
          (b.inFight ? '' : '　<span style="opacity:.75">未进战</span>');
      }

      const readSt = () => {
        if (live) {
          const s = live;
          const b = s.boostStats || {};
          const restLeft = (s.restingUntil && s.restingUntil > Date.now())
            ? Math.ceil((s.restingUntil - Date.now()) / 1000) : 0;
          return '<b>平稳</b> ' + (cfg.stealth !== false
              ? '<b style="color:#2e7d32">开</b>'
              : '<b style="color:#c0392b">关</b>') +
            (restLeft > 0 ? '　<b style="color:#c0392b">休息 ' + restLeft + 's</b>' : '') +
            '<br><b>循环</b> ' + (s.phase || 'init') +
            (s.stoppedByLimit ? ' <b style="color:#c0392b">(已达上限停止)</b>' : '') +
            '　第 ' + (s.rounds || 0) + ' 局' +
            '<br><b>当前关卡</b> <b>' +
            (normalizeStage(s.currentStage) === null ? '--' : '第' + s.currentStage + '关') + '</b>' +
            '　<b>英雄等级</b> <b>' +
            (normalizeHeroLevel(s.heroLevel) === null ? '--' : 'Lv.' + s.heroLevel) + '</b>' +
            (s.battleStats
              ? '<br><b>局内</b> Lv.' + (s.battleStats.level || 1) + '（经验 ' + (s.battleStats.expPct || 0) + '%）' +
                '　击杀 <b>' + (s.battleStats.kills || 0) + '</b>　' + escHtml(s.battleStats.phaseLabel || '') + ' ' + fmtClock(s.battleStats.phaseLeft)
              : '') +
            '<br><b>选卡</b> ' + (s.picks ? s.picks.length : 0) + ' 次' +
            (s.lastCardDecision ? '　<span style="color:#999">' + escHtml(s.lastCardDecision.name) + '：' + escHtml(s.lastCardDecision.reason) + '</span>' : '') +
            '　<b>移动</b> ' + (s.moves || 0) + ' 拍' +
            (s.dodges ? '（规避 ' + s.dodges + '）' : '') +
            (s.gemsNear ? '　<b>宝石</b> ' + s.gemsNear + (s.gemSeeks ? ' 捡' + s.gemSeeks : '') : '') +
            (s.chestsNear || s.chestSeeks ? '　<b>宝箱</b> ' + (s.chestsNear || 0) + (s.chestSeeks ? ' 捡' + s.chestSeeks : '') : '') +
            '<br><b>数值</b> ATK <b style="color:#c0392b">' + (b.curATK === null ? '--' : b.curATK) + '</b>' +
            (b.nativeATK ? '<span style="color:#999">/' + b.nativeATK + '×' + (cfg.atkMul || 1) + '</span>' : '') +
            '　HP <b style="color:#2e7d32">' + (b.curHP === null ? '--' : b.curHP) + '</b>' +
            (b.nativeHP ? '<span style="color:#999">/' + b.nativeHP + '×' + (cfg.hpMul || 1) + '</span>' : '') +
            '　拾取 <b>' + (b.curRadius === null ? '--' : b.curRadius) + '</b>px' +
            (!b.inFight ? ' <span style="color:#999">(不在战斗中)</span>' : '') +
            (cfg.heroSwitch === true
              ? '<br><b>角色</b> ' +
                (s.heroAsset ? '<b>' + s.heroAsset + ' ' + heroLabelOf(s.heroAsset) + '</b>' : '--') +
                '　已切 <b>' + (s.heroSwitches || 0) + '</b> 次' +
                '　本英雄 <b>' + Math.max(0, (s.rounds || 0) - (s.heroRoundBase || 0)) + '</b>/' +
                (Math.max(1, Number(cfg.heroRoundsPer) || 1)) + ' 局' +
                (s.heroLastMsg ? '　<span style="color:#999">' + s.heroLastMsg + '</span>' : '')
              : '') +
            '<br><b>走位</b> ' + (cfg.autoMove === false ? '<span style="color:#c0392b">关</span>' : '开') +
            '　<b>包围度</b> ' + (s.surroundCoverage === null || s.surroundCoverage === undefined ? '--' : s.surroundCoverage + '%') +
            (s.surrounded ? ' <b style="color:#c0392b">突破中</b>' : '') +
            '<br><span style="color:#999">决策 ' + (s.lastDodgeMs === null || s.lastDodgeMs === undefined ? '--' : s.lastDodgeMs + 'ms') +
            '（峰 ' + (s.dodgeMsMax === null || s.dodgeMsMax === undefined ? '--' : s.dodgeMsMax) + '）' +
            '　有效弹 ' + (s.effBullets === null || s.effBullets === undefined ? '--' : s.effBullets) +
            '/' + (s.rawBullets === null || s.rawBullets === undefined ? '--' : s.rawBullets) + '</span>' +
            (function () {
              const maps = readUploadMaps(s);
              const roundTxt = formatUploadCounts(maps.round);
              const allTxt = formatUploadCounts(maps.all);
              if (!roundTxt && !allTxt) return '';
              return '<br><b>上报</b> ' + (roundTxt ? '本局 ' + roundTxt : '—') +
                (allTxt && allTxt !== roundTxt ? '<br><span style="color:#999">累计 ' + allTxt + '</span>' : '');
            })() +
            (s.network
              ? '<br><b>网络</b> ' + s.network.success + '/' + s.network.total + ' 成功　' + s.network.lastLatencyMs + 'ms' +
                (s.network.consecutiveFailures ? '　<b style="color:#c0392b">连续失败 ' + s.network.consecutiveFailures + '</b>' : '')
              : '') +
            (s.compatibility
              ? '<br><b>兼容</b> ' + (s.compatibility.status === 'ok' ? '正常' : (s.compatibility.status === 'updated' ? '资源已更新 / 接口可用' : '警告')) +
                (s.compatibility.missing && s.compatibility.missing.length ? '　<span style="color:#c0392b">缺少 ' + escHtml(s.compatibility.missing.join(', ')) + '</span>' : '')
              : '') +
            (s.lastError ? '<br><span style="color:#c0392b">错误: ' + s.lastError + '</span>' : '');
        }
        if (window._pxState && window._pxState.active) {
          const s = window._pxState;
          return '<b>统一版</b> phase: ' + (s.phase || 'init') + '　轮数: ' + (s.rounds || 0) + '　选卡: ' + (s.picks ? s.picks.length : 0);
        }
        return '未检测到运行实例<br><span style="color:#999">当前配置：循环 ' + (cfg.maxRounds > 0 ? cfg.maxRounds + ' 局' : '不限') + '</span>';
      };
      st.innerHTML = readSt();
    };
    refreshSt();
    setInterval(refreshSt, 2000);

    LOG('ui ready');
  }

  /* ================= 主循环（状态机：battle / ending / home / stopped） ================= */
  let activated = false;
  let dormant = false;
  let everInBattle = false;

  async function mainLoop() {
    try {
      // 代际检查：若有更新版本注入，本实例立即让位（清理游戏 window 接管标志后退出）
      if (MY_GEN !== window._pxGen) {
        const gw = getGameWindow();
        if (gw) safe(() => {
          // v7.0.2：只释放「本实例拥有」的接管权与资源。
          // _pxLock 只有领取者才能释放（activated），否则会误伤
          // 另一个 frame 里正在工作的实例；定时器/齿轮按代际与 ownerGen 判定。
          if (activated) {
            try { if (gw._pxLock) gw._pxLock = false; } catch (e) {}
            LOG('检测到新版本实例，本实例已让位');
          }
          releaseGameResources(gw);
        }, null);
        state.active = false;
        return;
      }
      const w = getGameWindow();
      if (!w) {
        state.iframeFound = false;
        setTimeout(mainLoop, nextLoopDelay('battle'));
        return;
      }

      state.iframeFound = true;
      state.isGameFrame = (w === window);
      state.gameWindowVia = (w === window) ? 'self' : 'iframe';
      installUploadProbe(w);
      if (w !== window) installUploadProbe(window);

      if (!activated) {
        const ok = safe(() => {
          if (w._pxLock) return 'taken';
          w._pxLock = true;
          return 'claim';
        }, 'error');
        if (ok === 'taken' || ok === 'error') {
          if (!dormant) { dormant = true; LOG('游戏 window 已有活动实例，本实例进入休眠'); }
          // v7.0.2：进入休眠即交出一切。releaseGameResources 按代际 / ownerGen 判定，
          // 只回收本实例装的东西，不会误停接管方的定时器或齿轮。
          releaseGameResources(w);
          state.active = false;
          setTimeout(mainLoop, nextLoopDelay('dormant'));
          return;
        }
        activated = true;
        state.active = true;
        LOG('接管成功，工作方式: ' + (w === window ? '游戏 frame 内（推荐）' : '顶层跨 frame（兜底）'));
      }

      // 每轮读取配置（UI 修改后下一轮生效；localStorage 同域共享）
      state.cfg = loadCfg();
      state.maxRounds = state.cfg.maxRounds;

      // 跨实例 / 跨 iframe 重载：拉取最新共享计数（换英雄重载或实例翻转后计数连续）
      pullShared();

      // 与单局升级无关：同步开局前主页“当前关卡”的闯关进度。
      syncCurrentChallengeStage(w);
      // 与单局升级无关：同步当前出战英雄的养成等级。
      syncCurrentHeroLevel(w);
      // 官方在线名册与兼容性检查均为只读、异步，不阻塞主循环。
      ensureOnlineCatalog(w);
      auditCompatibility(w, false);

      // 恢复检查：已因达到上限停止，但次数被调大或改为无限 → 解除停止，恢复自动运行
      if (state.stoppedByLimit && (state.cfg.maxRounds <= 0 || state.rounds < state.cfg.maxRounds)) {
        state.stoppedByLimit = false;
        state.phase = 'home';
        LOG('循环次数已调整为 ' + state.cfg.maxRounds + '，解除停止状态，恢复自动运行');
      }

      // ── v7.0：属性增强 / 拾取锁定定时器（按开关自动启停，幂等） ──
      updateStatsTimer(w);

      // 死亡/暂停处理优先（两个分支前执行，保证任何状态下都能结束游戏）
      const fightS = getFightS(w);
      // v7.0：autoIdle 关闭时不再代玩家「结束游戏 / 关结算」，但战斗内的
      //       走位、选卡、增强等仍按各自开关运行（用户可单独关）
      if (flagOn('autoIdle')) {
        handlePauseOrDeath(w, fightS);
        // 结算弹窗处理：exitGame 后/自然通关后都会出现 fightStop，直接关闭回主页
        handleFightStop(w);
      }

      const fightingRaw = inBattle(w);
      // 战斗退出需连续 2 拍确认，避免 fight 节点瞬时熄灭（过场 / 选卡暂停 / 波次加载）造成
      // 「假退出 → 再入场」的重复计局 / 漏计。入场保持即时（走位 / 选卡尽早介入）。
      if (!fightingRaw) state._noBattleTicks = (state._noBattleTicks || 0) + 1;
      else state._noBattleTicks = 0;
      const fighting = fightingRaw || (state._noBattleTicks < 2);

      if (fighting) {
        everInBattle = true;
        if (state.phase !== 'battle') {
          if (state.phase === 'starting' || state.phase === 'home' || state.phase === 'stopped') { state.rounds++; }
          state.phase = 'battle';
          // 新一轮重置规避状态（上轮的规避中标记不跨轮保留）
          state.dodging = false;
          state.bossDash = false;
          state.bossDist = null;
          state.finalBossActive = false;
          boostStats.hpInitRound = -1;
          boostStats.nativeRadius = null;
          boostStats.lastWantRadius = null;
          boostStats.pickupInitialized = false;
          state.threatBullets = 0;
          LOG('进入战斗（第 ' + state.rounds + ' 轮，VS 式自由走位）');
          state._startReadyAt = 0;
          state._startLockUntil = 0;
          state._settleReadyAt = 0;
          state._deathReadyAt = 0;
          state._pauseReadyAt = 0;
          state._lootSkipUntil = 0;
          resetDrift();
          beginBattleHistory(w, fightS);
        }
        readFightTelemetry(w, fightS);
        // 变速齿轮（幂等安装 + 实时同步速度；speedEnabled 关闭时齿轮自动退回 1x）
        installSpeedGear(w);
        // 高频躲避循环（幂等安装，80ms 全权接管战斗内移动：规避/接近/漫游走位）
        installDodgeLoop(w);
        // v7.0：属性/拾取立即同步一次（定时器兜底，这里保证进战斗即刻生效）
        applyStats(w);
        if (fightS) {
          // v7.0：选卡由 autoCard 独立控制
          if (flagOn('autoCard')) {
            await trySelectCard(w, fightS, scoreOption, 'auto');
          }
        }
        pushShared();
        setTimeout(mainLoop, nextLoopDelay('battle'));
        return;
      }

      // 非战斗：停止摇杆（避免残留驱动）
      {
        const ctl = findPlayerCtl(w);
        if (ctl) stopMove(ctl);
        state.dodging = false;
      }

      // 非战斗：结算 or 主页 → 尝试自动重开（不刷新页面）
      if (everInBattle && (state.phase === 'battle' || state.phase === 'starting')) {
        finalizeBattleHistory(w, '战斗结束');
        state.battleStats = null;
        state.phase = 'ending';
        maybeScheduleRest();
        LOG('战斗结束（第 ' + state.rounds + ' 轮），等待结算/主页，准备自动重开');
      }
      const resting = isRestingNow();
      if (!resting && state.restingUntil) state.restingUntil = 0;

      // v7.1：自动换英雄 —— 必须在点开始之前执行（startFight 读的是 roles 里的 selected）。
      //       换完这一拍不点开始，再等 HERO_SETTLE_MS 让引擎把英雄资产加载完。
      const heroSwitched = !resting ? await maybeSwitchHero(w) : false;
      const heroBusy = heroSwitched ||
        (state.heroLastAt && (Date.now() - state.heroLastAt) < CONFIG.HERO_SETTLE_MS);

      // v7.0：autoIdle 关闭 → 不再自动开局/重开（循环停机，其余功能照旧）
      const started = flagOn('autoIdle') && !heroBusy && !resting ? tryStartGame(w) : false;
      if (started) {
        state.phase = 'starting';
        LOG('已点击开始，等待进入战斗…');
      } else if (resting) {
        state.phase = 'resting';
      } else {
        if (state.stoppedByLimit) {
          if (state.phase !== 'stopped') { state.phase = 'stopped'; LOG('循环已完成 ' + state.maxRounds + ' 轮，等待用户操作（UI 可调整或继续）'); }
        } else if (state.phase !== 'home') {
          state.phase = 'home';
          LOG(everInBattle ? '已回到主页，等待开始按钮…' : '主页待机，等待开始按钮…');
        }
      }
      pushShared();
      setTimeout(mainLoop, nextLoopDelay('idle'));
    } catch (e) {
      state.lastError = e && e.message;
      WARN('主循环异常:', e && e.message);
      pushShared();
      setTimeout(mainLoop, nextLoopDelay('battle'));
    }
  }

  /* ================= 启动 =================
   * 顺序设计（重要）：
   * 1. gen 递增放最前 —— 重复注入时使旧实例下一轮自动让位（代际机制）
   * 2. 顶层 UI 重建幂等前置 —— 重复注入也确保面板存在
   * 3. 新实例总是启动运行 —— 由 gen + _pxLock 互斥保证同一时刻只有一个实例操作游戏；
   *    （旧版此处有 _pxBoot 早退：重复注入时新旧实例同时退出导致"假死"，已移除）
   */
  const MY_GEN = (window._pxGen = (window._pxGen || 0) + 1);

  // 只在直播间顶层挂图标；游戏 iframe 里若有上次留下的，顺手清掉
  const isTop = isTopWindow();
  // document-start 阶段优先恢复老板模式；顶层负责持久化，子 frame 等待同步。
  initBossMode(isTop ? readBossMode() : false);
  const bootUI = () => {
    try { setupUI(); } catch (e) { try { console.warn('[px] ui', e && e.message); } catch (x) {} }
  };
  if (document.body) bootUI();
  else document.addEventListener('DOMContentLoaded', bootUI);
  setTimeout(bootUI, 2500);

  window._pxBoot = true;
  window._pxState = state;

  /* v7.0.1：顶层面板启动后，主动把当前配置推给游戏 frame 一次。
   * 场景：面板配置存在顶层 localStorage，游戏 frame 是跨域 iframe、读的是自己的
   * localStorage。若用户改过设置但只重载了 iframe（游戏重连 / 换房间），
   * 游戏 frame 会拿到自己的旧值。这里补推一次，把两边拉回一致并由 frame 落盘。 */
  if (isTop) {
    setTimeout(() => safe(() => {
      const ifr = document.querySelector('iframe[src*="vibe-lab-act202608-game"]');
      if (ifr && ifr.contentWindow) {
        ifr.contentWindow.postMessage({ type: 'px-prefs-sync', cfg: state.cfg }, '*');
        LOG('已向游戏 frame 推送当前配置（跨重载同步）');
      }
    }, null), 3000);
  }

  // 监听配置刷新消息（UI 保存时触发）
  window.addEventListener('message', (ev) => {
    if (ev.data && ev.data.type === 'px-prefs-sync') {
      // v4.2：优先用消息携带的完整配置（跨域 localStorage 不共享时也能同步）；
      //       无配置时才回退读 localStorage
      state.cfg = (ev.data.cfg && typeof ev.data.cfg === 'object')
        ? Object.assign(defaultCfg(), ev.data.cfg)
        : loadCfg();
      state.maxRounds = state.cfg.maxRounds;
      // v7.0.1：把收到的配置落盘到「游戏 frame 自己」的 localStorage。
      // 顶层面板与游戏 iframe 通常跨域，localStorage 不共享；不落盘的话
      // iframe 一旦重载就会回退到它自己的旧配置，用户在面板里改的设置会丢。
      saveCfg(state.cfg);
      const c = state.cfg;
      LOG('收到配置刷新消息，配置已生效（' +
        'loop=' + c.autoIdle + '/' + state.maxRounds + '局' +
        '，走位=' + c.autoMove + '，规避=' + c.dodge +
        '，选卡=' + c.autoCard + '(' + (c.cardAutoStrategy === false ? '手动' : '自动') + ')' +
        '，增强=' + c.boost + '，拾取=' + c.autoPickup + '/' + c.pickupRadius + '）');
      // 立即同步一次：开关状态变化后不必等下一个主循环周期
      safe(() => {
        const gw = getGameWindow();
        if (gw) { updateStatsTimer(gw); applyStats(gw); installSpeedGear(gw); }
      }, null);
    }
  });

  // v7.0：快捷键 B = 快速开关「属性增强」
  document.addEventListener('keydown', (e) => {
    if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
    if (e.key === 'b' || e.key === 'B') {
      const cfg = loadCfg();
      cfg.boost = !cfg.boost;
      saveCfg(cfg);
      state.cfg = cfg;
      LOG('[增强] 快捷键切换为 ' + (cfg.boost ? '开' : '关') + '（UI 面板保存会覆盖此临时状态）');
    }
  });

  LOG('boot ' + location.href);
  LOG('本实例是否在游戏窗口内: ' + (isGameWindow(window) ? '是' : '否') + '，' + CONFIG.START_DELAY_MS + 'ms 后开始工作');
  installUploadProbe(window);
  safe(() => { if (window.top && window.top !== window) installUploadProbe(window.top); }, null);
  setTimeout(mainLoop, stealthOn() ? jitter(CONFIG.START_DELAY_MS, 0.45) : CONFIG.START_DELAY_MS);
})();
