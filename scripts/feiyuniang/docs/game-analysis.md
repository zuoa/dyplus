# 「保卫鱼娘」源码分析

- 分析日期：2026-10-07；2026-10-08 复核公开入口，2026-10-10 复核雷系 LR、羁绊配置与异常恢复流程，2026-10-23 复核哪些局内字段会进入上报，2026-11-26 复核线上 `index-BAyY9UvZ.js` 构建差异、技能体系、已解锁倍速与周闯关接口观测。
- 页面：`https://www.douyu.com/pages/vibe-lab-act202606-game/mine?rid=9046690&isAnchorSide=0`。
- 脚本名按用户要求使用“肥渔娘”；线上路由标题为“保卫鱼娘”。
- 分析方式：读取公开页面和 JS 资源，未使用登录凭据或真实账号抓包。

## 线上资源

| 资源 | 用途 |
| --- | --- |
| [index-BAyY9UvZ.js](https://shark2.douyucdn.cn/front-publish/vibe-lab-master/act202606-game/assets/index-BAyY9UvZ.js) | 2026-11-23 构建的当前现代入口；引擎、界面与流程结构与旧版兼容 |
| [store-C_fI5_1A.js](https://shark2.douyucdn.cn/front-publish/vibe-lab-master/act202606-game/assets/store-C_fI5_1A.js) | Redux：`game.panelInfo`、`mine.equipCardList`、`appGuild`（含未导出的 `antiCheat` slice） |
| [constants-CkIDNgAU.js](https://shark2.douyucdn.cn/front-publish/vibe-lab-master/act202606-game/assets/constants-CkIDNgAU.js) | 配置资源和接口地址 |
| [enums-DfjCwgHF.js](https://shark2.douyucdn.cn/front-publish/vibe-lab-master/act202606-game/assets/enums-DfjCwgHF.js) | 阵营（1=雷、2=土、3=火、4=冰、5=风）与品质枚举（LR `clv: 7`） |
| [shared-BDSw1UBP.js](https://shark2.douyucdn.cn/front-publish/vibe-lab-master/act202606-game/assets/shared-BDSw1UBP.js) | 网络、弹幕桥接、弹窗等公共能力 |
| [actgame_w.json](https://wconf.douyucdn.cn/resource/common/activity/actgame_w.json) | 官方卡牌、16 项技能（`game_skill`）、雷系传导与阵容羁绊配置 |
| [index-vxCytoh3.js](https://shark2.douyucdn.cn/front-publish/vibe-lab-master/act202606-game/assets/index-vxCytoh3.js) | 2026-10-10 至 2026-10-23 复核时的历史现代入口 |
| [index-B4siiQBu.js](https://shark2.douyucdn.cn/front-publish/vibe-lab-master/act202606-game/assets/index-B4siiQBu.js) | 2026-10-07 首次分析时的历史入口 |
| [live-next-player-aside_90964cf.js](https://shark2.douyucdn.cn/front-publish/live-next-player-aside-master/js/live-next-player-aside_90964cf.js) | 直播间实际聊天输入和发送处理器 |

资源 hash 只代表此次分析时点。脚本检测到入口 bundle 更新后会提示；接入仍按对象结构核验，缺少预期属性时停止。

## 与魔法骑士的区别

游戏使用 React + Pixi 的网页引擎，主战斗类为 `BattleLoop` 和 `BattleManager`。没有使用魔法骑士的 Cocos `cc.director`、`M('fight')` 或 `playerRole`。

`GameEngineProvider` 调用 `useBattleEngine`。其中的 `managerRef.current` 指向 `BattleManager`，`manager.loop` 指向本关 `BattleLoop`。每次换关会销毁旧引擎并重建。

油猴脚本从 `#root` 的 React container 找到 `FiberRoot.current`，读取已提交的 React 树，从 context 取得官方状态与回调，从 hook 链取得 managerRef，从 Redux Provider 取得只读 store。没有硬编码 hook 序号、改写 React 状态或重写线上 JS 文件。

## 哪些字段只留在本地（2026-10-23，v1.2.2）

对照当前入口 `index-vxCytoh3.js`：

| 字段 | 是否进入请求 |
| --- | --- |
| 卡牌 `camp`、`ccid`、`clv`、`cate`、`level`、`cardLevel`、`attrVal`、`campVal1/2/3`、`attack`、`attackSpeed` | 局内对象，请求里没有这些字段 |
| 怪物 `baseMaxHp`、`maxHp`、`currentHp`、`totalSpawnedHp` | 请求里没有血量字段 |
| 卡面 DOM、99 阶标记、悬停说明 | 只在页面上 |
| `stageEventReport` | `battleId`、`battleToken`、`stage`、`logId`、`eventType`、空的 `eventJson`、`timestamp`、`sign` |
| `stageEnd` | `battleId`、`stage`、`battleToken`、`result`、`curHp`、`logIdList`、`stat`、`timestamp`、`sign` |
| `stat` | `totalDmg`、`cardDmg`（按卡牌实例 ID）、`skillDmg`、`invalidDmg` |

`getReconciledReport()` 用 `totalSpawnedHp` 对齐 `totalDmg` 和 `cardDmg`。所以怪物血量本身不上报，缩小之后上报的总伤害和逐卡伤害会变小。卡牌攻击、攻速、阵营同样不上报，但会改变击杀产生的 `cardDmg`。基地 `coreHp` 直接作为 `curHp` 上传；把怪物拦在基地前会少记 `invalidDmg`，并让 `curHp` 保持更高。

v1.2.2 因此不再改写卡牌、攻击、攻速、怪物血量或基地血量。保留的是按钮与回调层面的自动开局、选技能、领奖，以及等事件队列排完再结算。这些操作使用官方原请求，不改请求体。

## 2026-11-26 线上版本复核与重构依据（v1.3.0）

### 1. 构建差异与 `antiCheat` 现状

- 线上页面当前引用的入口构建时间为 `2026-11-23 12:54:51`，入口文件从 `index-vxCytoh3.js` 更新为 `index-BAyY9UvZ.js`（配套 `store-C_fI5_1A.js`、`constants-CkIDNgAU.js`、`shared-BDSw1UBP.js`；`enums-DfjCwgHF.js` 未变）。
- 完整比对 `index-vxCytoh3.js` 与 `index-BAyY9UvZ.js`，89 处源码差异全部属于 Vite/Rolldown 重建时的等价压缩变换；核心类与流程（`BattleLoop`、`BattleManager`、`useBattleEngine`、`GameEngineProvider`、`BattleEventReporter`）、Redux 路径（`game.panelInfo`、`mine.equipCardList`、`http.gameConfig`、`appGuild`）、接口路径与 CSS Module 前缀均保持一致。
- `store-C_fI5_1A.js` 中存在内部 `antiCheat` slice 定义，但未在模块导出列表中暴露，也未被任何 chunk 接入或消费。

### 2. 技能体系与智能选技依据

官方配置 `actgame_w.json` 的 `data.game_skill` 共定义 16 项局内技能：

| `skillId` | 名称 | 官方取值区间 (`min`–`max`) | 衰减配置 (`decayLayerStack` / `decayLayerPercent`) | 策略权重说明 |
| --- | --- | --- | --- | --- |
| `1` | 全卡伤害提升 | `30`–`100` | `6` / `5` | 覆盖全部 9 张卡，基础分 `val × 1.35 × decay` |
| `2` | X系卡伤害提升 | `40`–`120` | `6` / `5` | 按 `targetCard` 对应阵营攻击占比加权；阵容无该阵营时为 `0` |
| `3` | 全卡攻速提升 | `2`–`10` | `6` / `5` | 覆盖全部 9 张卡，基础分 `val × 10.5 × decay` |
| `4` | X系卡攻速提升 | `3`–`12` | `6` / `5` | 按 `targetCard` 对应阵营攻击占比加权；无该阵营时为 `0` |
| `6` | 雷系传导数量+1 | `1`–`1` | `6` / `0` | 雷卡 ≥ 3 时高权（`115 × 占比`），无雷卡时为 `0` |
| `7` / `8` | 雷系传导攻击 / 概率提升 | `5`–`23` / `8`–`20` | `6` / `10` | 按雷系攻击占比加权；无雷卡时为 `0` |
| `5` | 土系眩晕时间提升 | `8`–`18` | `6` / `20` | 按土系攻击占比加权；无土卡时为 `0` |
| `9` / `10` | 冰系冰冻时间 / 概率提升 | `8`–`18` / `8`–`20` | `6` / `20` / `10` | 按冰系攻击占比加权；无冰卡时为 `0` |
| `11` / `12` | 火系暴击概率 / 伤害提升 | `8`–`20` / `8`–`23` | `6` / `10` | 按火系攻击占比加权；无火卡时为 `0` |
| `13` / `14` | 风系横扫概率 / CD缩短 | `8`–`20` / `10`–`25` | `6` / `10` | 按风系攻击占比加权；无风卡时为 `0` |
| `15` | 绝技可用次数+1 | `1`–`1` | `0` / `0` | 绝技需送礼触发，挂机固定低分 `5` |
| `16` | 基地血量恢复+1 | `1`–`1` | `0` / `0` | 满血时为 `1`；残血按缺血比例加权，血量 ≤ 50% 高优先保命 |

- **开局选技（`Starter`）**：面板容器 `Starter-module_skillsPanel-`，技能列表 `Starter-module_skills-`，单卡节点 `Starter-module_skill-`，自动按钮 `Starter-module_auto-`，数据来自 `panelInfo.battleInfo.firstBattleSkill`（含 `remainNum` 与 `skillList`）。`smart` 模式下仅当可见卡片数量与 `skillList.length` 严格相等时点击最优卡片，否则自动回退官方自动按钮。
- **关卡三选一（`SkillPanel`）**：候选数据来自 `ctx.stageSkillInfo.skillList`，确认后直接调用官方 `ctx.handleSkillChosen(skillId)`，永不点击付费刷新按钮。

### 3. 已解锁官方倍速与接口观测补全

- **已解锁倍速**：Redux `panelInfo.battleSkill` 提供 `speedUp2`、`speedUp4` 布尔标记，当前速度保存在 `ctx.state.speedMultiplier`。仅在对应倍速已解锁且与当前速度不一致时调用官方 `ctx.handleSetSpeed(2 | 4)`；未解锁时保持 `1×`，绝不点击 HUD 加速弹窗或触发 `/actgame/game/stageUseSkill`。
- **周闯关领奖观测**：除 `/actgame/game/*` 外，周闯关领奖走 `/actgame/userTask/receiveBox`（及 `/actgame/userTask/receiveAward`）。v1.3.0 将两者纳入 `gameApiPath` 观测队列（记为 `userTask:receiveBox` / `userTask:receiveAward`），统一受 45 秒超时保护、请求排重、异常停机与诊断轨迹记录。

## 锁血与攻击（v1.2.1 及更早）

`BattleLoop.coreHp` 是本关血量。敌人到达基地时，`_checkEnemiesReachedCore()` 扣 1 点血，记录漏怪的剩余血量到 `_invalidDamage`，然后发出扣血、血量刷新和结束检查。血量为 0 时判败。

旧的 `coreHp` getter/setter 只拒绝减小赋值，但越界怪物仍会进入 `_invalidDamage`，形成“漏怪却未扣血”的结算矛盾。新版在 `_updateEnemyMovement` 后及 `_checkEnemiesReachedCore` 前，把越界进度限制到 `0.95`；怪物仍处于官方可攻击区（`0.5 ≤ pathProgress < 1`），继续由卡牌真实攻击、击杀和归账。该位置也避开战斗塔碰撞范围。不直接删除怪物或填入伤害数值。

`coreHp` 包装作为后备保护，仍允许官方回血；不增加血量上限，不复活已死亡的对局。停止、取消锁血或换关后恢复正常推进与扣血。

`toBattleCards()` 为战斗建立独立对象，把服务端攻击换算为 `floor(attack / 10)`。普通攻击在 `_computeBaseDamage()` 中结合全局、阵营倍率；雷系分叉也读取 `card.attack`。

脚本包装 **loop.cards 内的 attack**，getter 返回最近一次官方原值乘设置倍率，setter 保存官方更新的原值。因此普通攻击、暴击、雷系分叉和风系伤害仍走原流程，不会重复乘倍率或污染 Redux 的永久卡牌数据。

停止或换关时，还原包装前的属性描述符，并保留最近的官方攻击原值和当前血量。

## 99 阶增强与攻速（v1.2.0）

本场所有出战卡牌的 `cardLevel` 统一为 99，品质为 LR，战斗卡面同步显示“99阶”；引擎的 `level` 仍为 3 档子弹等级。公开 `game_base.cardLevelList` 只配置了 10、30、50 阶外观，没有官方 99 阶成长公式，因此等级标记为“本场增强”，实际攻击采用明确的本场预设。

攻击下限为 `floor(LR.attMax / 10) × 10`，本次复核为 23000。转换后的攻击为 `max(官方当前攻击, 增强下限 + max(0, 官方当前攻击 - 首次接入攻击)) × 用户攻击倍率`。原卡更高攻击保留，官方后续正向增量继续叠加；沿用同一对局跨关基线，新对局重置。默认 5 倍攻击下，低于增强下限的卡牌实际攻击为 115000。

羁绊的官方文案 `CAMP_BOND_META[1].effect` 为“传导伤害”，`getCampBondText` 明确是每张卡传导伤害提升。3 张起激活，初始 20%，之后每张 10%，九雷为 80%。v1.1.x 错误地把羁绊放进 `campVal3`；官方 `_applyProjectileHit` 把 `attrVal + campVal3` 当作触发率，使九雷的 42% 基础概率错误增加到 122%。v1.2.0 用 `campVal1 = thunderAttackPercent / 100 × (1 + 羁绊加成)` 应用本场传导伤害增益，九雷时为 0.9；原雷卡更高系数、目标数及额外触发率保留，非雷卡的 `campVal3` 清零。九雷默认攻击下普通伤害 115000、传导伤害 103500，真实命中继续走官方弹道到达回调。

新增 `attackSpeedMul`（1/2/3/5/10/20，默认 2），旧配置缺失时自动补默认值。换牌模式先取 LR 最快档及原卡更快间隔，并保留接入后官方间隔的相对变化，再除以攻速倍率；原英雄模式则直接对官方原间隔应用倍率。实际冷却继续由原引擎 `_resolveAttackSpeedMul` 叠加技能加速，保留最短 0.2 秒。默认转换的基础间隔为 1100ms；在 0.1 秒离散步长测试中，浮点减法使实际射击落在 0.1、1.3、2.5、3.7、4.9 秒，符合原引擎按帧冷却的行为。20 倍攻速同条件下为 0.1、0.3、0.5、0.7、0.9 秒，确认 0.2 秒下限生效。设置切换只缩短过长的剩余冷却，不重置已有更短冷却。

面板新增攻速设置及雷系羁绊状态；卡面悬停显示增强等级、羁绊、独立攻速倍率、实际普通/传导伤害和含官方增益的间隔。诊断新增攻速倍率、阶数、传导系数/目标数/额外概率，以便复核真实增强参数。取消换牌保留独立攻击与攻速设置，暂停、报错或切关恢复官方最新原值。

## 雷系 LR 局内转换（v1.1.0–v1.1.2，历史实现）

Redux 的 `http.gameConfig.game_card`（或 `game_card_map`）中，`cardCamp: 1`、`clv: 7` 的配置当前为 ID 31“LR极光雷龙”。本次复核的攻击范围为 17000–23000，攻击间隔为 2.2–3.8 秒，传导概率为 30–42%。脚本每拍读取页面已加载的配置，不另行请求卡牌接口。

只修改 `loop.cards` 的局内属性：`camp = 1`、`ccid = 官方 LR 配置 ID`、`clv = cate = 7`。v1.1.0/1.1.1 仅把原卡攻击补到 LR 下界，攻速取较慢间隔；v1.1.2 改为按官方 LR 攻击上限 `/10`（当前 2300）建立新的基础，再应用用户倍率。原卡的接入时攻击作为基线，后续官方正向攻击增量加到 LR 基础上，同一对局跨关保留，新的对局重置。间隔取官方最快档（当前 2.2 秒），按官方后续间隔与接入时原间隔的比例继续变化，并保留原卡更快的间隔。公开客户端的攻击加成说明是增加攻击数值，不能误当百分比倍数；接入前已合并在原卡数值里的增长无法可靠拆分，未另行推算。

官方卡牌 `level` 是成长阶数，但 `toBattleCards` 会把它替换为 `computeBulletLevel` 的 1–3 档子弹等级。源码没有独立星级字段；品质最高为第 7 档 LR。本版本把战斗卡牌与战斗塔的 `level` 提升至 3，仍使用合法子弹素材索引；不能把稀有度 7 或成长阶数 50 塞进这个字段。原成长阶数在本地额外保存为 `cardLevel`，取官方 `game_base.cardLevelList[].clv` 的最高外观档与原阶数的较大值，本次配置最高外观档为 50。该值仅用于战斗卡面的阶数标记与悬停说明，未确认它是服务端成长上限，也不据此猜测额外强化伤害公式。

雷系 `attrVal` 是传导概率，`campVal1` 是传导伤害系数，`campVal2` 是整数传导目标数，`campVal3` 是额外概率。其他阵营的同名字段含义不同，转换时不能直接复用。传导伤害读取 `game_camp.thunderAttackPercent`，旧版把 `bondNum`、`thunderBondInitial` 和 `thunderBondExtra` 算出的羁绊错误用作概率加成，v1.2.0 已修正。原本雷卡已有更高数值时保留；非雷卡默认传导一个目标，不把原来的减速比例或技能秒数当作目标数。

`manager.towers[].camp` 同步雷系，`level` 同步 3 档以匹配弹道。仅战斗 `CardLanes` 中的卡面与类型属性展示 LR 雷龙，添加可恢复的阶数标记，记录并恢复 React 最近一次提供的原属性。卡牌实例 ID、Redux 对局卡牌、背包和永久配置均不写入。

官方 `initEngine` 只预加载原阵容的 `cards[].camp` 素材；原阵容没有雷卡时，转换后的雷系素材可能不在缓存。普通攻击的 `_spawnProjectile` 有备用弹道，但 `_spawnForkProjectile` 没有，缺素材时直接返回，留下永不确认的 `pendingHit`。脚本先调用原分叉函数；仅在没有生成任何弹道且目标和待命中记录仍存在时，使用官方 `_spawnProjectile` 从分叉起点发射备用弹道。真实到达回调仍调用 `confirmProjectileHit`，不即时填入伤害或重复生成已有的分叉。

v1.1.2 的传导概率也取 LR 配置上限，当前为 42%；原本雷卡更高的参数继续保留。原阵容缺雷系素材时，普通弹道降级会生成 `TDProjectile` 的 `thunder` 光球，而不是分叉闪电。新版仅把此次新生成的备用雷系弹道切换为官方已实现的 `thunder-fork` 形态，使用其闪电折线、分叉飞行及命中闪光，保留原 `onArrive` 和 `confirmProjectileHit`。不改现有普通弹道或已生成的原生分叉，也不添加虚假的命中或伤害。雷传导使用的是 `campVal1 × card.attack`，普通攻击使用 `_computeBaseDamage(card)`；两者读取同一份已转换的真实攻击，而非牌面数字。场上没有第二只可攻击敌人时，官方 `_applyThunderFork` 不会生成分叉。

接入时遗留的长冷却会被限制到新的实际间隔，保留已有更短的剩余冷却，不逐拍重置或强制立即攻击。悬停卡牌会显示本场普通攻击、传导伤害、间隔，并把阶数标为“外观”；未推算公开配置缺失的 50 阶 LR 完整强化公式。

关闭该选项后立即恢复原字段读取，下一拍恢复战斗卡面；暂停、切关、报错时移除属性包装。官方配置尚未就绪时不启用转换。

## 官方循环与接口

接口通过活动自身的网络层调用；脚本操作官方按钮或回调，不自行构造认证、签名和对局上报。

| 接口 | 官方行为 |
| --- | --- |
| `/actgame/game/battleInfo` | 获取当前对局和恢复状态 |
| `/actgame/game/battleStart` | 开始挑战 |
| `/actgame/game/battleSkillChoice` | 开局技能；官方自动选择传 `skillId: 0` |
| `/actgame/game/stageStart` | 确认初始关卡，进入战斗 |
| `/actgame/game/stageEventReport` | 波次、击杀等事件 |
| `/actgame/game/stageEnd` | 上报关卡结果、血量和伤害归账 |
| `/actgame/game/nextStage` | 选关卡技能后进入下一关 |
| `/actgame/game/receiveBox` | 领取战斗或结算宝箱 |
| `/actgame/userTask/receiveBox` | 周闯关奖励 |

主要状态：`status: 10` 是开局技能准备，`status > 10` 表示游戏活动中，`status: 20` 对应结束结算；`dismissResult()` 返回主页并刷新对局信息。

页面中若存在待领取宝箱，结算按钮先调用 `receiveBox`，随后展示 `TreasureResult`，关闭奖励弹窗后通过官方回调返回主页。没有宝箱时，结算按钮直接返回。脚本不会在有未领取宝箱且自动领取关闭时强行返回。

关卡 `SkillPanel` 的按钮是付费刷新，不能把它当作确认按钮。自动选择调用 context 的 `handleSkillChosen`，使用服务端已有候选中的第一张。开局 `SkillsPanel` 使用其官方自动选择按钮。

主页开局按钮的“免费”判断来自 `game.panelInfo.userInfo.freeNum`，不是按钮文本。免费次数用尽后的同一按钮会消耗银币。脚本默认检查免费次数和 `mine.equipCardList.length >= 9`。

自动操作在每拍最多执行一项，并等待页面或接口状态变化；同一按钮及同一对局状态不会反复点击。已知游戏接口的响应观察仅用于等待和停机，原始请求与响应保持交给应用使用。

## 游戏状态异常的客户端修正（v1.1.0）

旧版动作门闩同时依赖 DOM 节点身份、免费次数、宝箱数量和候选技能。页面重建按钮或这些无关字段变化后，旧的同一步骤可能再次执行。新版按动作的对局 ID 与关卡去重，开局技能另按剩余次数区分；战斗宝箱要先观察到上一批可领取状态消失，才领取下一批。接口成功后保留一秒等待页面提交，避免使用旧页面触发下一步。

官方 `GameEngineProvider.processEventQueue` 串行发送 `stageEventReport`，但 `handleStageEnd` 会直接清空待发送队列并发出 `stageEnd`。攻击增强或 LR 转换导致的快速过关，有机会让结算请求先于上一条事件请求完成，尚未发出的事件也可能被丢弃。该请求顺序风险可以从公开客户端代码确认；是否对应用户所见的服务端错误，尚无真实账号响应可证实。

脚本包装 `loop.callbacks.onBattleEnded`，等待已观察到的游戏请求全部完成，并保留一秒无新请求窗口，让官方事件队列继续排出后续请求，再调用原回调；在最近一次 `stageStart`、`nextStage` 或 `stageEnd` 响应后至少等待 3.5 秒，避开官方 3 秒节流。回调参数、接收对象、事件日志和结算数据均交给官方处理。暂停辅助时已排队的本关结算仍可完成；引擎已被替换或接口返回错误时取消旧引擎排队的结束回调。

`handleSkillChosen` 会先 `setStageSkillInfo(null)` 再发送 `nextStage`，而 `canStart` 只检查技能面板是否为空，不等待接口完成。因此新引擎可能在服务端尚未确认入关时推进。脚本在 `stageStart` 或 `nextStage` 请求待完成期间暂缓 `loop.tick`，设置 `needsTimeReset`，确认后恢复官方推进；等待时间不会累计为一段突然跳过的战斗时间。领取宝箱等请求不会暂停战斗推进。

iframe 导航可能复用 WindowProxy，新版以 document 身份重新安装网络观察并清空旧页面等待状态。独立活动页在 `document-start` 即安装观察，首次接入保留此前已开始的请求。失败提示保留接口名、关卡和业务错误码；异常时调用官方 `handlePause`，避免停止辅助后原引擎继续提交被拒绝的对局。

用户报错为第 54 关 `stageEnd` 返回 `1042100`，消息为“游戏参与异常，请稍后再试”；锁血和英雄改写均开启，但用户明确表示没有怪物抵达基地。该次错误不能归因于锁血漏怪矛盾。公开资源没有该错误码的校验实现，不能据此认定服务端判定的是日志缺失、伤害不符或其他参与规则。

新增报错诊断记录最近 100 条游戏请求的接口名、起止耗时、HTTP/业务码及数值白名单中的 stage、logId、eventType、result、curHp、timestamp、logIdList、伤害总和。报错前保存当前设置、血量、存活及待生成怪物数和原版 `getReconciledReport` 返回的伤害摘要，再暂停战斗并恢复属性。JSON/Form 表单及 fetch Request 均可读取，但不保留原请求体、请求头、卡牌实例 ID、用户 ID、battleToken 或 sign。诊断在本地持久保存并由用户点击导出。

## 第 100 关实际诊断与 v1.1.1

用户提供 v1.1.0 的实际诊断并说明没有手动操作。第 98、99 关的 `stageEnd` 成功，第 100 关的请求失败；记录里没有在第 100 关成功后再次结算或调用第 101 关的情况。

| 关卡 | 事件成功数 | 结算距最后事件响应 | 结算总伤害 | 结算业务码 |
| --- | ---: | ---: | ---: | ---: |
| 98 | 24 | 1.883 秒 | 6354835 | 0 |
| 99 | 23 | 3.414 秒 | 6441105 | 0 |
| 100 | 23 | 7.274 秒 | 6883355 | 1042100 |

第 100 关日志序号 1–23 连续且逐一成功，`curHp` 与客户端/服务器面板血量均为 20，怪物及待生成队列均为空，`invalidDmg = 0`，`totalDmg = cardDmg = totalSpawnedHp = 6883355`。现有证据不支持重复结算、尾部事件未上传或结算抢跑。但伤害总和一致不能排除单卡负数、不同卡牌分配错误、服务器期望血量不同，亦不能证明所有怪物都未被基地前保护拦截。

公开客户端对 `boss` 的击杀没有生成独立事件：`onEnemyDefeated` 只对 `mini-boss` 发类型 3，对 `mob` 按比例发类型 2。第 100 关出现 12 条类型 3，之前第 98/99 关各 13 条，不能单凭这个差异推定缺少 Boss 日志；也没有服务端证据表明应把 `boss` 改报为 `mini-boss` 或自行增加类型 4。v1.1.1 保留原协议及原始拒绝，没有猜测补发事件或修改结算数值。

v1.1.1 在 `stageEnd` 返回 `1042100` 后，关闭辅助、暂停官方战斗并保存原始诊断，再调用 context 中的官方 `refreshBattleInfo` 查询一次当前状态。查询结果的 `status`、`curStage`、`curHp`、`maxStage` 和怪物分组摘要追加到原诊断，显示在面板中，不清除错误、不计算为完成一局。手动“同步游戏状态”也适用于本地已保存的 v1.1.0 报错；它查询的是当前状态，若已换对局不能代表旧对局。

查询通过已有网络观察绑定 `battleInfo` 请求，防止重复并行查询；失败和 45 秒超时保留原始 `stageEnd` 拒绝。查询不自行构造请求或使用新的凭据，不重发 `stageEnd`。诊断不保存服务器响应中的 `battleInfo` 或其他原始响应对象。

新增诊断细节包括请求中的逐卡伤害值数组、按出战槽位保存的原卡与局内攻击/攻速及原始伤害、未经 `getReconciledReport` 对齐的总量、服务器怪物分组数量与血量。可恢复地观察原版伤害与击杀回调，记录 `mob`/`mini-boss`/`boss` 数量和 Boss 击杀时间，记录基地前保护实际拦截过的怪物类型与血量。只保存摘要，不导出卡牌或怪物实例 ID；从脚本接入之前发生的击杀无法补录，记录的起始时间及当时原始伤害也一并保存。

真实记录的去身份化摘要加入 `tests/fixtures/stage-100-rejection.json`，移除绝对时间。回归验证 23 条成功事件之后仍准确保留拒绝，状态查询只读且不把历史最高关卡视为该次胜利。

## 第 108 关实际诊断复核

2026-10-08 复核用户提供的 `feiyuniang-diagnostic-1791438435500.json`，脚本版本为 v1.1.1，设置为锁血、雷系 LR 转换及 5 倍攻击。该文件记录的是第 108 关失败；前面的第 105、106、107 关结算均成功。

| 检查项 | 第 108 关实测 |
| --- | --- |
| 服务器下发怪物 | 32 只普通怪、14 只小 Boss、大 Boss 0 只 |
| 实际击杀 | 普通怪 32、小 Boss 14，与下发数量一致 |
| 残留状态 | 存活怪物、待生成怪物、待命中弹道均为 0 |
| 血量 / 漏怪伤害 | 客户端和服务器面板均为 20；`invalidDmg = 0` |
| 基地前保护 | `heldBeforeCore = []`，本关没有拦截过怪物 |
| 伤害 | 下发怪物血量、引擎生成血量、原始伤害、实际观察伤害、九张卡伤害总和、结算伤害均为 8073355 |
| 逐卡伤害 | 九项均为正数，逐槽位数值与结算数组排序后相同 |
| 事件 | 1–26 连续且全部成功：9 条波次、3 条抽样普通怪击杀、14 条小 Boss 击杀 |
| 结算时序 | 最后事件响应完成后 1.804 秒发送 `stageEnd`，没有重复结算 |
| 结算响应 | HTTP 200，业务码 `1042100`；没有返回具体校验项 |
| 即时状态查询 | 结算错误后 7 毫秒发起 `battleInfo`，120 毫秒后成功返回 `status = 0`、`maxStage = 108`，没有进行中的关卡 |

普通怪的击杀事件由官方抽样上报，因此 32 只实际击杀对应 3 条事件不是漏报证据；14 条小 Boss 事件则与实际击杀完全对应。第 107 关也在最后事件完成后 1.077 秒成功结算，不能据此把第 108 关的 1.804 秒认定为等待不足。

这份记录补足了之前诊断缺少的实际击杀、逐卡数值和锁血拦截情况。它不支持锁血漏怪归账矛盾、尾部事件缺失、重复结算、伤害总量对齐填补或大 Boss 专属问题。服务器在查询时已没有进行中的对局；`maxStage = 108` 是历史进度字段，不能替代第 108 关成功结算响应。后续手动查询仍得到相同状态，原始请求轨迹中的即时查询足以排除“仅因几小时后再查询才变成空闲”的解释。

原阵容为六张土系、两张风系、一张冰系，局内九张均被转换为雷系。诊断中的局内攻击也确实是 `5 × floor(原卡服务端攻击 / 10)`，没有发现倍率重复累乘；例如槽位 0 的原卡攻击为 199455，原引擎攻击为 19945，增强后为 99725。服务器保留原卡信息，而真实上报伤害来自增强后的阵容：这种差异是需要优先对照验证的候选原因，但既往关卡也曾接受增强结果，现有诊断不能证明服务器本次究竟校验了阵营、单卡伤害、参与会话或其他规则。

当天再次读取公开入口和配置，现代及旧版 bundle hash 未变化，公开配置没有给出该业务码或关卡超时规则。第 108 关从服务器 `startTime` 到结算请求约 60.467 秒，单个样本不能证明存在 60 秒限制；此前第 100 关失败的前后结算间隔约 56 秒，也不能支持把 60 秒限制作为统一根因。

进一步区分增强数据校验与对局会话失效，需要在单一游戏页面中对照：取消改写出场英雄、攻击倍率设为 1、关闭锁血，保留自动选技能与领取流程。通过或失败均只提供新的对照证据，不能凭配置变化就宣称服务器拒绝已修复。当前不依据通用错误码改写结算数值或补发事件。

## 第 126 关诊断与恢复（v1.2.1）

2026-10-10 复核用户提供的 `feiyuniang-diagnostic-1791623721813.json`，版本为 v1.2.0，锁血与雷系转换开启，攻击和攻速均为 2 倍。第 124、125 关结算成功，第 126 关 `stageEnd` 返回 `1042100`。

| 检查项 | 第 126 关实测 |
| --- | --- |
| 怪物 / 击杀 | 普通怪 36、小 Boss 16、大 Boss 0；实际击杀与下发一致 |
| 残留 / 基地保护 | 存活怪物、待生成、待命中均为 0；`heldBeforeCore = []` |
| 血量 / 漏怪 | 客户端及服务器面板均为 20；`invalidDmg = 0` |
| 伤害 | 总血量、引擎伤害、观察伤害、逐卡总和与结算总伤害均为 11947315；逐卡数值均为正数 |
| 事件 | 日志 1–33 连续成功：波次 10、抽样普通怪击杀 7、小 Boss 击杀 16 |
| 时序 | 最后事件响应完成 1.489 秒后发送结算；本关从服务器开始时间到结算请求为 62.557 秒 |
| 拒绝后即时查询 | `battleInfo` 成功，`status = 0`、`stageInfo = null`、历史最高关卡 126 |

与之前诊断一致，本次没有证明重复结算、漏怪或尾部事件丢失。62.557 秒这一单样本也不能证明存在 60 秒限制。局内九张卡的攻击均为 46000，间隔均为 1100ms，且阵营都被转换成雷系；原卡的攻击换算后约为 4352–20135，间隔为 2451–3269ms，存在明显局内参数差异。这仍是兼容策略需要规避的候选原因，公开代码没有提供业务码的服务端校验条件。

旧版报错后只调用 `refreshBattleInfo`：虽然 Redux 可以更新为空闲，但该调用不会销毁 `showError` 创建的错误弹窗，也不会清空 `pendingResultRef`。与此同时，脚本暂停了官方引擎；恢复属性或重新打开辅助不足以清理旧现场。

本次读取的当前公开入口为 `index-vxCytoh3.js`。`showError` 的按钮和 `onCancel` 均调用 `handleClose`，先 `instance.destroy()`，再调用结算传入的 `dismissResult`。`dismissResult` 清空结果展示和待结算引用，调用官方暂停，将面板状态设为 0，再查询 `battleInfo`。v1.2.1 走这一官方关闭流程；没有弹窗时才直接调用 `dismissResult`，不直接删除错误 DOM 或改写 React/Redux 状态。

恢复先查询服务器，只接受明确的 `status = 0`。确认空闲后关闭错误、等待返回主页触发的第二次查询以及 React 的非战斗状态，再启用原卡兼容模式。服务器仍有对局、查询失败、超时或关闭按钮缺失时保持暂停。查询超时会释放脚本内部的请求等待记录，允许手动重试；旧响应不会驱动脚本恢复。被拒绝的旧引擎不会重新接入增强或排队结算，等待官方重新开局生成新引擎。

兼容模式统一关闭本场英雄转换、锁血、攻击与攻速增强，但保留用户设置和自动操作；不会修改上报的数值、签名或日志。已有 `1042100` 诊断且旧配置未指定兼容模式时默认启用。一次手动启动最多自动恢复继续一次；再次报错只清理到主页并暂停，避免无限重开。恢复也遵守免费次数、自动开始和局数限制，且不重复发送启动弹幕。

脱敏摘要加入 `tests/fixtures/stage-126-rejection.json`，去掉绝对时间，仅保留数值和相对耗时。测试保留该次拒绝，不把历史最高关卡或页面恢复视作关卡结算成功。尚未在真实账号中验证兼容模式是否能避免后续拒绝。

## 上报与实现边界

`stageEnd` 包含当前 `curHp`、结果、事件日志 ID，以及 `totalDmg`、`cardDmg`、`skillDmg`、`invalidDmg`。增强后游戏仍生成并上传这些数据。

`BattleManager.getReconciledReport()` 还会将伤害总量对齐已生成怪物的总血量。脚本没有修改此函数，也没有伪造 `battleToken`、`salt`、时间戳或日志序列。

所以“局内可以改”不等于“服务端一定接受”。此次无法确认服务端的校验和限制规则，亦没有真实对局、奖励到账验证。

## 启动弹幕

从公开直播间 HTML 和浏览器中确认发送区域为 `.ChatSend`、可编辑输入框 `.ChatSend-txt`、发送入口 `.ChatSend-button`。实际加载的 live-next 聊天界面使用旧版 React 的 `__reactEventHandlers$`，而不是新版 `__reactProps$`；v1.0.0 仅识别后者，因此误报没有可用弹幕框。v1.0.1 兼容这两种属性以及原生 `onclick`，等待发送处理器就绪后才操作，避开初始占位页面。

公开聊天源码中，编辑器绑定 `onInput: handleInput`，发送按钮调用 `chatSendServices.sendMsg()`，消息内容读取实际编辑器。脚本操作原生输入事件和点击，不直接调用内部发送服务。

每次辅助由关闭变为启动，以及刷新后恢复开启状态时，排队提交一次“保卫鱼娘”。填入文字并派发原生 `input` 事件，下一拍点发送，让 React 先更新输入状态。已有草稿或准备过程中用户改字时取消发送，不重试点击。面板只报告“已提交”，没有宣称服务端成功。

独立活动页的公共 `sendMsg` 在网页通道中通过 `postMessage` 委托父直播间，并没有独立发送 API。因此此版本直接使用可访问的当前、父级、顶层、同源子窗口或 opener 直播间发送框；没有这些窗口时提示在直播间启动。

## 验证

仓库测试使用实际用户脚本函数与模拟的官方对象、React 树、DOM 入口、fetch/XHR 响应，覆盖切关、属性恢复、领取时序、重复点击、技能选择、免费开局和弹幕启动。另以此次下载的实际 `BattleLoop` 在隔离 VM 中验证攻击换算及扣血流程。

v1.0.1 使用独立浏览器检查公开直播间的实际 DOM 与事件处理器，未提交真实弹幕。本地浏览器页面验证了明亮文字、半透明背景、拖动手柄、位置持久化、收起展开、小窗口边界及单次弹幕原生事件流程。

v1.1.0 的 42 项回归测试增加 LR 转换、成长阶数与子弹等级分离、更高阶数保留、数据恢复、卡面更新、缺失雷系素材时的传导命中、事件上报与结束回调顺序、快速切关节流、入关等待、按钮重建、宝箱批次、锁血漏怪归账、`1042100` 停机、诊断数值白名单及 iframe 导航。隔离 VM 使用官方实际 `BattleLoop` 验证普通伤害 8500、传导伤害 4250、官方更新后的攻击数值、事件完成后只触发一次结束回调以及原值恢复，并用实际 `_spawnForkProjectile` 和 `_spawnProjectile` 验证缺素材后仍通过弹道到达回调命中；旧锁血模拟会留下 60000 漏怪伤害且不扣血，修正后同批怪物由官方攻击击杀，真实伤害 60000、漏怪伤害 0、血量不变。这些数值来自模拟卡牌与本次官方配置，并非真实账号战斗记录。

本地独立浏览器验证了九张出战卡转换、设置开关、属性更新、阶数标记、卡面恢复、暂停恢复、配置保存，以及 `1042100` 后暂停游戏和下载脱敏诊断；所有游戏接口和图片请求使用本地替身，没有操作真实账号。

v1.1.1 共 46 项回归测试通过；独立浏览器验证了拒绝后自动查询、手动同步、服务器状态显示、诊断下载及保留停止状态。以上不构成真实账号第 100 关通过验证。

v1.1.2 共 53 项回归测试通过。隔离 VM 再使用官方实际 `BattleLoop`、`TDProjectile`、`_spawnProjectile` 和 `_spawnForkProjectile` 核验：1 倍攻击/传导参数为 2300/1150，5 倍实际普通命中伤害 11500、分叉弹道到达后真实伤害 5750；分叉走官方闪电折线绘制及到达流程。官方实际射击代码在未加速时的发射时刻为 0.1、2.3、4.5 秒，对应 2.2 秒间隔。还验证了官方卡牌更新、事件等待、原卡恢复和漏怪归账。这些验证未使用真实账号接口，也不能证明服务端会接受增强结果。

v1.2.0 共 58 项回归测试通过，新增统一 99 阶、增强攻击下限、更高原攻击保留、羁绊人数阈值、传导伤害与触发概率分离、攻速配置迁移及独立倍率恢复。隔离 VM 使用官方实际引擎确认普通命中 115000、闪电到达后传导命中 103500，以及 20 倍攻速下 0.2 秒冷却下限；把随机数设为 0.5 时，42% 基础传导率不会因羁绊而触发。独立本地浏览器验证九张卡均显示 99 阶、羁绊 +80%、攻速设置实时生效及刷新持久化、暂停恢复，以及 320×400 小窗口内设置与暂停按钮可用，无页面异常。

v1.3.0 通过语法检查与 **57 项模拟回归测试**（移除历史死配置后新增 6 项专项测试），覆盖：`attachBattleLifecycle`/`detachBattleLifecycle` 生命周期隔离、旧版含 `compatibility`/`attackMul` 配置平滑规范化、`chooseBestSkill` 阵容阵营加权 / 0 卡规避 / 雷系传导加权 / 层数衰减 / 残血保命与满血规避 / `official` 回退、开局智能点卡与结构不匹配安全回退、已解锁官方 `2×/4×` 倍速切换与未解锁隔离、`/actgame/userTask/receiveBox` & `receiveAward` 请求观测与失败停机、`index-BAyY9UvZ.js` bundle 检测，以及全部历史核心回归（含第 100 关、第 126 关脱敏诊断回放、事件排空、切关节流、官方关闭恢复与启动弹幕）。

v1.4.0 在保持默认纯原属性的基础上，将战力增强重构为分层可选开关（`attackMul`、`attackSpeedMul`、`enemySlowMul`、`randomFreeze`、`thunderConvert`，全部默认关闭）并新增 `autoDowngradeOnReject`（默认开启，触发 `stageEnd` `1042100` 时先保存增强诊断与 `downgradedFrom` 再自动归零降级原属性并走官方关闭恢复流程），通过脚本语法检查与 **62 项模拟回归测试**。其中控场改由 `_updateEnemyMovement` 的入场后移速倍率缩放（进场 `< 0.5` 保持原速）及官方 `controlState.freeze` / `freezeRemainingMs` 随机冰冻实现，不再硬拦 `0.95` 或锁定 `coreHp`。

v1.4.1 复核用户提供的 v1.4.0 第 128 关 `1042100` 诊断（`attackMul: 1`、`attackSpeedMul: 3`、`enemySlowMul: 10`、`randomFreeze: true`、`thunderConvert: false`、`autoDowngradeOnReject: false`）：客户端血量（20）、伤害归账（12871055）、击杀数（37 普通怪 + 17 小 Boss）与 1–29 连续事件上报均一致，但单关在 1× 倍速与高控场（560 次随机冰冻 + 10× 减速）下拉长至 `238.7` 秒（第 126/127 关约 `225` 秒通过），且事件最大间隔达 `33.7` 秒；此外原脚本 `autoRecoveryCount` 仅在手动启动时清零，导致前一次自动恢复后即使已稳定推进上百关，再次遇到高关 `1042100` 仍被判为“再次发生异常”而停机。v1.4.1 将自动恢复配额改为“正常完局”或“恢复后连续成功过关 ≥ 10 关且满 5 分钟”时重置，既避免短时间连续报错死循环消耗次数，又防止长时间挂机在高关再次异常时直接暂停，通过语法检查与 **63 项模拟回归测试**。

v1.5.0 在不改动任何战斗与上报逻辑的前提下整理代码结构：增强开关、设置项与面板行改为表驱动（`BOOSTS`、`TOGGLE_ROWS`、`NUMBER_ROWS`），引擎包装统一走 `wrapMethod` / `wrapNumber` 并保留还原栈，技能评分改为 `SKILL_RULES` 规则表，聊天窗口查找改为带上限的广度优先队列，面板改为按差异写入 DOM。新增功能为：单局止步关卡（`stopAtStage`）、本次过关数与运行时长统计、运行记录、单拍异常重试（连续 3 拍失败才停机）、宿主嵌入（`__DYPLUS_HOST__` 槽位 / 句柄 / `headless` worker）。通过语法检查与 **69 项模拟回归测试**；嵌入路径另在本地浏览器用 douyupro 预览页验证。

真实浏览器中的完整挂机流程仍需安装后验证。
