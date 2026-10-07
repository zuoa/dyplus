# 合成大西瓜 · 源码分析

- 分析目标：`https://www.douyu.com/pages/vibe-lab-act202607-game/home?rid=9046690&isAnchorSide=0`
- 游戏名称：合成大西瓜（斗鱼 vibe-lab 2026-07 活动页内嵌小游戏）
- 引擎：Cocos Creator 3.8.6（web-mobile，SystemJS 加载），物理 Box2D 2D
- 分析方法：抓取页面宿主 bundle 与 Cocos 游戏包（资源配置 → 主包脚本），美化后静态阅读；规则 WASM 用 Node 直接实例化逐函数实测。分析过程未登录、未携带任何 Cookie/Token，本文不含任何凭据。
- 分析日期：2026-09-22
- 附：游戏更新后 hash 与结构可能变化，结论以分析时点的线上资源为准。

## 1. 一句话结论

Cocos 3.8.6 单页活动游戏，游戏组件类名与属性**未混淆**，可通过 `System.import('cc')` + 场景树鸭子类型定位 `WatermelonGame` 组件；服务器会**预先下发未来 5 手水果等级队列**（`serverDropFruits`），且投放/合成全部有游戏自身方法可用——辅助脚本只复用这些方法即可做到「预知队列 + 精确落点」，无需碰任何网络与加密层。

## 2. 页面结构

- 活动页为 SPA：`douyu.com/pages/vibe-lab-act202607-game/home`。**直播间内以同源 iframe 加载该活动页**（与宝宝骑士的 act202608 活动同款嵌入方式）；直接打开该地址则为顶层页面。游戏画面是活动页内的 `<canvas id="GameCanvas">`。
- **脚本架构（v0.2.0 起，与阿瞒别跑/宝宝骑士同款）**：单脚本匹配 `*.douyu.com/*`，按宿主分角色——
  - **游戏页（worker）**：跑引擎接入、求解、自动投放、审计与建议标记覆盖层；不画面板（除非是直接打开的顶层页面，就地面板）。
  - **直播间（面板）**：优先停靠弹幕栏（`.layout-Player-aside` 等），找不到浮在右上角；每 1.5s 向 iframe 广播 `ping`，worker 节流 900ms 回 `hello`；配置经 `set-cfg` 下发、状态经 `status` 上送（信封 `{ns, hops}`，hops>5 防转发环路）；MutationObserver 防抖 600ms 把被挤掉的面板挂回去。
- 宿主 bundle（`shark2.douyucdn.cn/front-publish/vibe-lab-master/act202607-game/assets/index-*.js`）：
  - 渲染 React 壳（TopBar、兑换弹窗、抽奖记录等）；
  - 从 `webconf.douyucdn.cn/package/front-publish/sharkci-micro-acitvity-resource-{master,gray}.json`（线上为 `webconflive.dz11.com/.../-live.json`）读取游戏资源配置；
  - 创建持久 canvas，打补丁 Cocos 资源加载器，`window.System.import(游戏入口)` 启动 Cocos；
  - 暴露宿主桥 `window.__MAKE_WATERMELON_HOST__`（request / getApiPrefix / updateGameInfo / refreshPanelInfo / openCoinExchange …）。
- Cocos 游戏包：`shark2.douyucdn.cn/front-publish/make-watermelon-master/web-mobile/`
  - 引擎：import map 里的 `cc`（`cocos-js/cc.*.js`，**window.cc 未设全局**，只能 SystemJS 拿）；
  - 游戏逻辑：`assets/main/index.*.js`（SystemJS 模块集合，属性名未压缩）；
  - 规则 WASM：`wasm/watermelon-rules.wasm`（游戏规则）+ `wasm/watermelon_crypto_bg.wasm`（加密会话，见 §5）。
- 场景：`loading → home → game`（+ 独立 `lottery` 抽奖场景）。game 场景结构 `game → Canvas → (GameScene 组件)`；`GameScene extends WatermelonGame`（controller.ts 注册，ccclass 名 `GameScene`/`WatermelonGame`）。

### 接入修复（v0.2.1）

- 中间 iframe 转发 `ping` / `set-cfg` / `cmd` 到子页，转发 `hello` / `status` 到父页；跳数递增且不回传给消息来源，修复只支持直接父子页面的连接缺口。
- `home` 场景尚无 `WatermelonGame` 组件时等待开局；v0.2.5 起可按挂机配置自动点击首页普通游戏按钮。进入 `game` 场景后自动发现组件并按挂机设置投放。
- 已连接但引擎或场景尚未就绪，与未收到游戏页面消息的「等待游戏」分开显示。

## 3. 玩法循环与物理（WatermelonGame.ts，节选自 main 包）

### 3.1 水果表（11 级，源码 `oe` 常量）

| 级 | 名称 | 基础半径 | 分数（客户端） | 颜色 |
| --- | --- | --- | --- | --- |
| 1 | 蓝莓 Blueberry | 26 | 2 | #3E62B1 |
| 2 | 橘子 Orange | 41 | 4 | #FAA618 |
| 3 | 青柠 Lime | 54 | 8 | #A0CD58 |
| 4 | 火龙果 DragonFruit | 60 | 16 | #E4183F |
| 5 | 猕猴桃 Kiwi | 76 | 32 | #ADC547 |
| 6 | 苹果 Apple | 92 | 64 | #C5202B |
| 7 | 桃子 Peach | 97 | 128 | #F98D73 |
| 8 | 菠萝 Pineapple | 129 | 256 | #F8C430 |
| 9 | 椰子 Coconut | 154 | 512 | #7B442B |
| 10 | 半个西瓜 HalfWatermelon | 164 | 1024 | #EA5C3B |
| 11 | 大西瓜 Watermelon | 170 | 2048 | #518935 |

实际半径 = `floor(基础半径 × stageScale)`，实例方法 `getFruitRadius(L)` 活读。

### 3.2 布局（normal/stage 模式）

- 设计分辨率 750×1334，`FIXED_WIDTH` ⇒ **visibleWidth 恒 750**，visibleHeight 随画布比例（`view.getVisibleSize()`）。
- 舞台（`getStageFrame`）：`n = min(976, visibleHeight−90)`，`stageWidth = n×702/976`，`topY = visibleHeight/2 − 80`，`bottomY = topY − n`。
- `stageScale = floor(100×n/976)/100`。
- 游玩区：`playWidth = stageWidth − 18`；`playTop = topY`；`playBottom = bottomY − 8`；地面碰撞盒高 34 圆心在 playBottom ⇒ **地板面 floorY = playBottom + 17 = getFruitFloorY()**。
- 墙：`±(playWidth/2 + 17)`、厚 34 ⇒ 水果圆心被限制在 `±(playWidth/2 − r)`。
- **dangerY（警戒线）= playTop − floor(28×stageScale)**。
- 生成高度 dropY = playTop + 当前水果半径。

### 3.3 投放链路

- 触摸：`onTouchMove → currentFruit.node.setPosition(x, dropY, 0)`（瞬移，投放前可无限次）；`onTouchEnd → dropCurrentFruitAt(x)`，x 换算 `getDropXFromTouch: gameX = UIx − visibleWidth/2`（原点=画布中心）。
- `dropCurrentFruitAt(x)` 六重门控：非 lottery、`isPlaying`、`currentFruit` 存在且未 dropped、非 `pendingDrop`、`!hasDroppedFruitInDangerZone()`、`now ≥ nextDropAllowedAt`（生成+0.18s）且 `now − lastDropAt ≥ 0.45s`；x clamp 后补间 `min(.22, max(.12, 距离/1200))` 秒 → `finishCurrentFruitDrop`：`syncSceneToPhysics` + `setDropped`（Static→Dynamic、sensor→实心），0.2s 后 `spawnNextFruit`。
- **辅助脚本复用点：`setPosition(x, dropY, 0)` + `dropCurrentFruitAt(x)` 与手动操作在游戏代码路径上完全一致。**

### 3.4 合成规则（rules.wasm 实测 + JS 侧镜像）

- `canMergeFruits(a,0,b,0,11)`：**同级且 level<11**（两个 11 级不再合）。
- 触发：Box2D 接触事件 + 每 50ms 近距扫描 `isWithinMergeDistance(dx,dy,r1,r2,8)`（中心距 ≤ r1+r2+**8**）。
- `mergeFruits`：新果 level+1 生成于**较低者**位置（`clampFruitPosition`：x∈±(playWidth/2−r)、y∈[floorY+r, playTop−r]，会把新果抬到地板之上）；零线速度、0.2×角速度；随后 `triggerMergeExplosion` 以 `240+42·power+0.45r` 半径径向冲量扰动周围（power=explosionLevelPower(lv,4)，1..8）——堆体会被推挤，是落点预测的主要不确定源。
- 分数：`recordNormalMergeCredit` → `ct.recordNormalMerge(level)` → 加密会话权威分 `getAuthoritativeScore()`；合成 11 级时 `watermelonMergeTotal += 1`。

### 3.5 胜负与危险线

- `hasFruitAboveDangerLine()`：已落稳（出生≥0.8s、速度严格 0、非 merging/豁免）水果顶端 > dangerY 持续 0.8s → `finishGame` → `overBattle(2)` → 复活弹窗（WAITING_REVIVE）或结算。
- `hasDroppedFruitInDangerZone()`：任意已落水果顶端 > dangerY 即为真（不看速度）→ **游戏直接拒绝投放**。炸弹爆炸后有 3s 抑制窗口（`dangerLineSuppressionRemaining`）。
- 落稳信号：`droppingFruitId` 在投放果速度连续 0.5s 为零后清空。

### 3.6 物理参数

`gravity (0,−1300)`；`fixedTimeStep 1/120`、`maxSubSteps 2`、velocityIterations 18、positionIterations 24；水果刚体 density 1、friction 0.2、restitution 0.1、linearDamping 0.12、angularDamping 0.22、bullet 开。

### 3.7 道具与抽奖

- 道具：消除锤（line-clear，删 1 果）、炸弹（范围清除），各 10 西瓜币；`toolMode≠'none'` 时游戏隐藏 currentFruit。
- lottery 场景是独立的大炮抽奖玩法（`createLotteryWallShotAngle` 等），`sceneMode==='lottery'`，辅助脚本应整体不干预。
- `toolInventory.getSnapshot()` → `{currencies:{watermelonCoins,fishFins}, tools:{bomb,hammer}}`（只读展示用）。

## 4. 未来水果队列（本脚本策略核心）

- 开局 `battleStart` 返回 `stageFruitList`；每当队列少于 5 个自动请求 `battleStageFruitList` 补充。
- 队列存于实例数组 **`serverDropFruits`（元素 `{stage, level}`）**；`spawnNextFruit → randomStartLevel()` 每次 `shift()` 消费一个。
- 因此任意时刻：当前水果等级（`currentFruit.level`）+ 后 4 手（`serverDropFruits[0..3].level`）**完全可知**。服务器下发的水果通常为 6–10 级（mock 生成 `6+floor(5·rand)`）；本地兜底随机仅 1–5 级（`normalStartUpperExclusive(dropCount)`：0→2、4→3、12→4、20→5）。

## 5. 服务端接口与反作弊（脚本绝不触碰）

- API 前缀：`__MAKE_WATERMELON_HOST__.getApiPrefix() || '/japi/revenuenc/web/actfruit'`；端点：`/game/battleStart|battleMergeReport|battleStageFruitList|battleUseProp|battleOver|battleRevive|lotteryStart|lotteryOver`、`/game/generateSessionKey`。
- 全部请求体/响应经 **WASM 加密会话**（ECDH 换 key + 对称加密），`GameApi`（实例名 `gameApi`）封装；分数、合成数、剩余水果全部服务器权威（`getAuthoritativeScore`、合并批量上报 `closeNormalMergeBatch`）。
- 结论：客户端改分数/伪造合并无意义；默认自动投放使用游戏自身方法，上报由游戏自己完成。v0.2.3 的实验选项会扩大客户端近距合并判定，服务器是否接受其结果尚未实测。

## 6. 脚本可挂钩点

游戏自动化全部在 **worker 角色（游戏页内）** 进行；直播间面板只经消息总线收发，不直接触碰游戏对象。

| 需求 | 调用 |
| --- | --- |
| 拿引擎 | `await window.System.import('cc')` → `mod.cclegacy`（import map 由页面提供，勿硬编码 URL） |
| 找游戏实例 | 遍历 `cclegacy.director.getScene()` 子树，组件鸭子校验：有 `dropCurrentFruitAt`/`spawnNextFruit`/`serverDropFruits`/`playWidth`/`dropY`/`dangerY`/`hasDroppedFruitInDangerZone`/`getFruitRadius` |
| 读盘面 | `game.fruits`（Map node→Fruit：`level/x/y/radius/dropped/merging`）、`game.currentFruit` |
| 读布局 | `playWidth/playTop/playBottom/dropY/dangerY/visibleWidth/visibleHeight/getFruitRadius(L)/getFruitFloorY()`（resize 后活读即最新） |
| 读队列 | `game.currentFruit.level` + `game.serverDropFruits[0..3].level` |
| 移动待投果 | `game.currentFruit.node.setPosition(x, game.dropY, 0)`（= onTouchMove） |
| 投放 | `game.dropCurrentFruitAt(x)`（= onTouchEnd，自带全部门控与 clamp） |
| 读统计 | `game.score` / `game.highestLevel` / `game.watermelonMergeTotal` / `game.dropCount` / `game.toolInventory.getSnapshot()` |
| 落稳信号 | `game.droppingFruitId === null` |
| 直播间 ↔ 游戏页 | postMessage 信封 `{ns:'dyplus.big-watermelon', hops}`：`ping`→`hello`（节流 900ms）、`set-cfg` 下发、`status` 上送；直播间停靠 `.layout-Player-aside` 等容器 |

坐标换算（覆盖层）：`k = canvasRect.width / visibleWidth`；`px = (gameX + visW/2)·k`、`py = (visH/2 − gameY)·k`。

## 7. 明确不要做的事

- 不直接调用任何 `/japi/...` 接口、不碰 `gameApi`/加密会话/WASM 导入——上报与结算全由游戏自身完成。
- 不直接改写 `score`/`fruits`/刚体/物理参数。v0.2.6 的流氓模式会重选生成等级，但水果对象仍由游戏自身生成流程创建。
- 不自动使用消除锤/炸弹/复活（花西瓜币）；无有效建议、预测越线或危险区拦投时沿边兜底。未启用冲瓜模式时，仅自动边缘投放调用临时跳过危险区检查，败局判定照常。冲瓜模式见下文。
- 不进 lottery 场景操作（另一套玩法）。
- 不在 Cookie/Token 上做任何事；本分析也不含凭据。

## 附：rules.wasm 导出实测（2026-09-22）

| 导出 | 实测结果 |
| --- | --- |
| `canMergeFruits(lvA,0,lvB,0,11)` | 同级 1..10 → 1；11+11 → 0；跨级 → 0 |
| `nextNormalFruitLevel(lv)` | lv+1（11→12 但 canMerge 已封顶） |
| `normalStartUpperExclusive(dropCount)` | 0→2、4→3、12→4、20→5（上限 5） |
| `scoreForFruitLevel(lv)` | 2^(lv+1)（4..4096；实际以服务器配置+加密会话为准） |
| `explosionLevelPower(lv,4)` | lv1-4→1、5→2、…、11→8 |
| `isWithinMergeDistance(0,dy,26,26,8)` | dy=0/8/20/44 均为 1（阈值=r1+r2+slack） |

> 以上结论来自静态源码 + WASM 实例化实测 + 模拟对象测试，未做长时间真机挂机回归；游戏更新后请以 `docs/` 内补充记录为准。


## v0.2.3 实验性合并距离

根据已抓取 main 包的 `scanProximityMergeCandidates`：循环遍历已投放、非 merging、有效且非当前待投的水果，依次调用 `canMerge`、`isWithinMergeProximity`、`tryQueueMerge`。后者沿用游戏的状态与同级校验，然后加入原合并队列。

助手只在普通对局的实例上包装 `isWithinMergeProximity`，将传给 `getCore().isWithinMergeDistance` 的第五参从 8 改为 `8 + mergeExtra`（原判定通过时保持结果）。关闭时还原方法，退出对局或使用道具时卸载；不修改 WASM、物理碰撞体或 `canMerge`。预测器继续按原始距离保守求解。此为代码与模拟测试验证，未完成真实对局或服务器结算验证。


## v0.2.5 自动开局与结算续局

- 首页 `HomeGameButton` 的 `touch-end` 回调调用 `HomeScene.startGame()`，由游戏执行准备开局和场景切换。子节点 `HomeGameButtonSubtitle` 的 Label 为「免费」或西瓜币价格；自动开局在价格明确后才触发，默认仅免费/0 价格。
- 对局失败等待服务器返回后才显示 `ReviveDialogLayer`。`ReviveAbandonButton` 的原回调隐藏弹窗并调用 `abandonRevive()` → `submitActiveEnd()`，由游戏上报合成、提交结束并处理奖励。
- 奖励结果的 `ResultDialogAcceptButton` 原回调返回首页。没有奖励时游戏自身延迟返回首页，助手不跳过结算或强制切场景。
- 仅遍历有效且活动的场景节点；抽奖、进行中的对局和道具期间不触发结束按钮。`GameErrorDialogLayer` 显示时停止自动操作。同个按钮只点击一次，超时需手动处理后重新开启挂机重试。
- 本版本通过模拟状态流转回归，未实测真实对局的连续开局及扣费。


## v0.2.6 流氓模式智能选果

包装普通游戏实例的 `randomStartLevel`：先调用原函数一次，保留 `serverDropFruits.shift()`、`battleStage`/游戏阶段同步、补队列等副作用，再按即时盘面选择返回等级。后续 `spawnNextFruit` 使用所选等级计算半径和生成高度，并通过原 `createFruit` 创建水果，不直接改当前对象等级或队列内容。

`rankNeededFruits` 对 1–10 级逐一复用落点求解器，排除装不进场地和无安全落点的等级，按局面评分排序；不考虑原未来队列准备项。`chooseNeededFruit` 默认 15% 概率在排名第 2–4 的候选间按 3:2:1 加权抽样（不足三项时缩短权重序列），否则取第一名。无安全候选或选果异常时返回原等级。

关闭时还原实例属性描述符（原方法来自原型时删除覆盖属性），换实例时清理旧包装；执行入口再次检查模式、对局和道具状态。面板区分实际当前水果与服务器原队列，显示最近选果理由。智能选择沿用原始距离模型，不对额外合并和物理混沌作完整预测。模拟测试验证了选择、噪声、生成、队列/阶段及生命周期，不代表服务器认可改变后的水果序列。


## v0.2.7 最低风险投放与 FP 特供面板

求解结果保留 `danger` 表示预测会越线，但此标记不再阻止自动投放。优先选择满足安全边距的高分落点；没有时比较合成后盘面的越线总量、最高点、落点高度和评分，返回可执行兜底点。智能选果仍排除 `danger` 候选，噪声不刻意选择越线等级。游戏自身危险区门控保持生效。

面板使用 RGBA 半透明背景、独立全宽标题行和底部右对齐操作区；收起设置时仍显示统计与队列，展开区可滚动，操作区不随设置内容滚出视野。


## v0.2.8 合并距离预测

快照记录实际安装的合并包装及其生效状态，只有功能确实生效时 `mergeGap` 才为 `8 + mergeExtra`。盘面记录碰撞半径 `cr`（无此字段时回退显示半径），距离与级联预测使用该半径和 gap；实体支撑仍使用原半径。

扩大距离时增加被覆盖同级水果的候选 x，并检查实际投放 x 从 dropY 到支撑面的垂直下落段与各同级水果合并圆的最早交点。合并不做视线遮挡检测，但不允许下落到实体支撑面以下。命中位置参与级联合并预测并用于覆盖层标记。生成后的物理运动、50ms 扫描离散时序、多目标竞争及爆炸冲量仍为预测误差来源。此前章节关于预测固定 8px 的描述仅适用于旧版本。


## v0.2.9 边缘投放与固定区域高度

worker 的 `solveCurrent` 将游戏危险区状态纳入缓存键。求解失败、无有效建议、坐标非有限数、预测越线或游戏已进入危险区时，使用 `edgeDrop` 比较左右墙内合法投放位置的支撑高度，取较低一侧。级联预测失败也保留几何落点，但不创建该次投放的审计计划。

自动循环不再以危险区为暂停原因。执行边缘兜底时，若游戏危险区检查为真，仅在同步调用 `dropCurrentFruitAt` 期间将 `hasDroppedFruitInDangerZone` 临时设为返回 false，并在 `finally` 中恢复原属性描述符或删除覆盖属性、恢复继承方法。游戏危险线、败局检测、冷却、间隔、落稳超时、抽奖、道具及结束门控均保留。其他投放不覆盖危险区判定，手动模式只显示边缘建议。

面板将统计、队列和建议/错误拆成固定行，标题、状态、按钮栏固定高度；设置区展开时固定为 350px，受视口高度限制时可缩小并滚动。合并距离与选果状态各固定 60px，长内容在本区域滚动并提供 title 全文。动态提示切换只改变文本和颜色，不增减区域高度。

## v0.2.12 冲瓜模式与目标数量

2026-10-07 再次读取公开游戏资源配置和 `assets/main/index.c3dcd.js`，核对普通游戏的两条检查入口：`hasFruitAboveDangerLine()` 调用 `hasStableFruitAboveLine(dangerY, true, true)`；`hasDroppedFruitInDangerZone()` 用已投放水果最高顶端比较 `dangerY`。`dropCurrentFruitAt` 和补间后的 `finishCurrentFruitDrop` 都检查危险区，故单次同步调用的临时绕过不能提供持续冲瓜保护。

普通对局实例上成对包装两个检查方法。`melonGoalMode` 默认 false，`melonTarget` 默认 5，限制 1–999。开启且本局 `watermelonMergeTotal` 尚未达到目标时，两个检查均返回 false；求解快照设置 `dangerDisabled`，危险惩罚与危险筛选停用，仍保留有限数的堆高评分、支撑面及合成预测。不开挂机也能生效，普通对局使用道具期间仍保留保护。

每次实际检查都实时比较累计数量，达标即回退原检查，无需等待助手下一拍。下一拍恢复方法属性描述符（继承方法删除实例覆盖）与画面节点，并清空旧越线倒计时，从原始死亡线重新计时。每局达标后锁定恢复；按实例和 `normalGameGeneration`（缺少时回退 `battleId`）识别新局，目标变更重新评估。模式开关与目标继续保存，下一局自动重新保护。达标只恢复检查，不调用 `finishGame` 或任何结算接口。

面板先显示冲瓜开关，开启后才显示目标数量输入，关闭后隐藏但保存已填数量；正常模式不执行目标恢复逻辑。

独立的 `dangerLift` 默认 0，限制 0–800px。冲瓜模式关闭时，包装在原检查执行期间临时把 `dangerY` 改为实时基准加偏移，`finally` 恢复基准，保留原方法的稳定、豁免与抑制逻辑。画面上的 `playArea.getChildByName('DangerLine')` 和 `dangerLineDeathFlashNode` 同步移动；冲瓜期间隐藏，达标后恢复原位置。冲瓜模式优先于保存的上移量，达标时始终恢复原始死亡线，关闭冲瓜模式后才重新使用上移量。

抽奖、未开局、结束及失效实例实时回退并卸载；兼容性检查失败时不留下部分包装，预测沿用真实规则，面板显示失败原因。恢复时不覆盖其他脚本后来替换的方法，不修改场地大小、生成高度、水果刚体或已有水果。已通过模拟回归，尚未完成真实对局及服务器结算验证。
