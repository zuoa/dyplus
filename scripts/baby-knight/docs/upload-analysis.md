# 斗鱼「魔法骑士 / act202608-game」上传信息分析

- 分析对象：https://www.douyu.com/pages/vibe-lab-act202608-game/home?rid=73965&isAnchorSide=0
- 活动前端：`vibe-lab-act202608-game`（Vite 壳）
- 游戏本体：Cocos 3.8.6 包 `magic-brother`（`https://shark2.douyucdn.cn/front-publish/magic-brother-master/web-mobile/`）
- 分析方式：下载并反读当前线上 JS（活动壳 `index-B_3sW5Lw.js` + 游戏包 `app/index.06da3.js`），**不是**抓包实测。登录态、Cookie、Native Token 会随环境变化。
- 分析日期：2026-09-07

---

## 1. 一句话结论

这个页面**不会上传录像、麦克风、精确 GPS 或完整移动轨迹**。  
真正会上报的是三层信息：

1. **登录身份 + 房间身份**（Cookie / JWT / CSRF，几乎每个请求都带）
2. **对局过程数据**（加密 POST 到 `/acthero/game/*`，这是“服务端打标”的核心）
3. **活动经营数据**（换英雄、抽装备、做任务、送礼、领奖）

对局上报走 WASM 会话加密（`hero_crypto`）。明文兜底时会带 `sign=dy`。服务端能看到的是**击杀聚合、道具拾取、升级、选技能、暂停/复活、结束类型**，不是每一帧的坐标。

---

## 2. 页面结构：壳 + 游戏引擎

```
浏览器
 ├─ 活动壳（React）  /pages/vibe-lab-act202608-game
 │    ├─ 读 rid / isAnchorSide
 │    ├─ 拉活动配置、面板、英雄、排行、任务
 │    └─ 注入 bootstrap，启动 Cocos
 └─ 游戏包 magic-brother
      ├─ GameApi  → POST /japi/revenuenc/{web|app}/acthero/game/{action}
      └─ WASM 加密  hero_crypto_bg.wasm
```

URL 查询参数：

| 参数 | 含义 | 是否上传 |
|---|---|---|
| `rid` | 房间号，本例 `73965` | 是。几乎所有活动/对局接口都带 |
| `isAnchorSide` | `1` 主播侧，`0` 观众侧 | 只影响前端展示/能力，不单独当字段上报 |

壳注入给游戏的 bootstrap：

```js
{
  uid: Number(rid) || 1,   // 注意：这里把房间号塞进了 uid 字段
  rid, stage,
  config: createGameConfigSnapshot(gameConfig),
  apiPrefix: "/acthero/game",
  capabilities: { request, getApiPrefix, getGiftBizExt, openCoinExchange },
  activityContext: { isSkillRefreshActivityActive },
  errorPolicyRules: []
}
```

`uid: Number(rid)` 是给游戏运行时的占位；真正识别玩家靠 Cookie / JWT，不靠这个字段。

---

## 3. 每个请求都会带上的身份信息

活动请求基址：

- Web / PC：`/japi/revenuenc/web`
- App：`/japi/revenuenc/app`

对局完整路径形如：

```
POST /japi/revenuenc/web/acthero/game/battleStart
POST /japi/revenuenc/app/acthero/game/battleReport
```

### 3.1 Cookie / 登录态

页面用 `acf_` 前缀读 Cookie，登录判断依赖：

| 键 | 用途 |
|---|---|
| `acf_uid` | 斗鱼用户 ID |
| `acf_nickname` / `acf_avatar` | 昵称、头像 |
| `acf_ltkid` + `acf_stk` | Web 登录票据 |
| `dmjwt_token` | JWT |
| `did` | 设备 ID（埋点也会用） |
| `acf_ccn` | CSRF，POST 时作为 `ctn` 附带 |
| `cvl_csrf_token` | 嘉年华 CSRF，CPA 任务接口用 |

Web POST 默认 `application/x-www-form-urlencoded`，并自动插入 CSRF。浏览器还会带上同域 Cookie（`withCredentials` 风格的站点请求）。

App / PC 还会走 Native Bridge，额外上传：

- `token`（用户 Token）
- PC：`Jwt-Token`
- App 伴侣端：`token` + `Jwt-Token`

### 3.2 用户资料（Bridge 注入，本地状态）

进入页面后，客户端会把用户信息写进 Redux：

- `userId`、`userName`、`avatar`、`isLogin`
- 主播侧：`roomId`、`anchorId`、`cateId`、是否语音房

这些本身不是一次“上传”，但后续接口都会用 `rid` / `uid` / `activityId` 把它们送回服务端。

### 3.3 设备信息

App 端会调 `getDeviceInfo()`，只读 `totalMem`：

- `totalMem <= 3145728` → 拦截进游戏（文案「设备内存过低」）
- 该值**只做本地判断，不会作为对局字段上报**
- User-Agent、端类型（Web / App / PC / Mate）会随 HTTP 头和请求通道带出

---

## 4. 对局上传（核心）

游戏网络层：`GameApi.ts` + `GameNetwork.ts`。  
所有对局写接口都是 **POST**，先做密钥交换，再加密业务包。

### 4.1 密钥交换 `generateSessionKey`

```
POST /acthero/game/generateSessionKey
```

明文发送：

| 字段 | 含义 |
|---|---|
| `rid` | 房间号 |
| `timestamp` | 客户端时间（会与服务端 `time` 对齐偏移） |
| `clientPubKey` | WASM 生成的客户端公钥（32 字节安全随机） |

服务端回 `encryptedSessionKey` + `time`。之后业务请求用 AES-GCM 风格结构：

```
{ iv, encData, tag }
```

加密输入包含 `rid`、`battleId` 和业务 JSON。  
若服务端不给 session key，会降级明文，并额外带 `sign: "dy"`。

### 4.2 每条对局请求的公共字段

加密前的明文 payload 总会拼上：

| 字段 | 含义 |
|---|---|
| `timestamp` | 校准后的毫秒时间戳 |
| `stage` | 当前关卡 |
| `logId` | 本局递增日志号（开局由服务端给 `initialLogId`，之后每次 dispatch +1） |
| `rid` | 房间号（明文模式显式带；加密模式由 WASM 绑进密文） |
| `battleId` | 本局 ID（开局后才有） |

也就是说：**服务端能把每次操作串成一条带时间、关卡、序号的对局时间线。**

### 4.3 接口清单与业务字段

#### A. 开局 `battleStart`

```
POST /acthero/game/battleStart
业务体：{}   // 只有公共字段
```

服务端返回（解密后）至少包括：

| 字段 | 含义 |
|---|---|
| `battleInfo.battleId` | 对局 ID |
| `battleInfo.stage` | 关卡 |
| `battleInfo.battleStartTime` | 开局时间 |
| `battleInfo.logId` | 起始 logId |
| `heroInfo` | `hid / hcid / level / hp / attack / criticalRatio / doubleDamageRatio / skillDamageBuff / skillType` |
| `monsterList[]` | `cid, ctype(1~5), hp, attack, bulletAttack, num` |
| `asList[]` | 已有主动技能 |
| `psList[]` | 被动技能 |
| `csList[]` | 当前三选一候选（`skillType, num`） |
| `dropPropList[]` | 服务端掉落：`pid, cid, index, propType(1~8 或 203), awardValue` |
| `leftReviveNum` | 剩余复活次数 |
| `leftClearSkillNum` | 剩余大招次数 |

客户端用这些数据生成 8 分钟刷怪计划。**怪物数值、掉落、英雄面板都是服务端权威。**

#### B. 击杀/经验聚合 `battleReport`  ← 最关键的“打标”数据

```
POST /acthero/game/battleReport
业务体：{ json: "{\"123+1\":4,\"123+2\":1}" }
```

本地 `BattleReportBuffer` 每 **10 秒** flush 一次；结束前 `sealAndFlush` 再送剩余。

`json` 是聚合对象，key 规则：

```
{cid}+{exp}  →  count
```

- `cid`：怪物服务端 ID（`serviceCid`），必须是 ≥1 的安全整数
- `exp`：经验珠档位，只允许 `1 | 2 | 3`
- `count`：该组合本批次次数，≥1

触发点：打出经验掉落时 `append({ cid, exp })`。  
**不上传坐标、伤害数字、技能释放记录、移动路径。**  
服务端能推断的是：谁在什么时间段打了多少只、拿了哪档经验。拾取半径被改得过大时，经验事件密度会异常，这就是脚本注释里「服务端对局数据打标」的来源。

#### C. 高级道具拾取 `pickProp`

```
POST /acthero/game/pickProp
业务体：{ pid, propType }
```

本地队列还会记下但不一定全部上送：

- `pickupEventId` = `generation:seq:pid:propType`（去重用）
- `serviceCid`、`dropPosition`、`awardValue`（结算本地表现，**请求体只有 pid / propType**）

经验珠走 `battleReport`，箱子/技能碎片等“高级道具”走这条。

#### D. 选技能 / 刷新技能

```
POST /acthero/game/skillChoose
{ skillType, giftBizExt }

POST /acthero/game/skillChooseRefresh
{ giftBizExt }
```

`giftBizExt` 是送礼扩展（JSON 字符串，含 `isMainGift:1` 以及主持/主播信息）。花钱刷新或选技能时会带。

#### E. 升级 `userUpgrade`

```
POST /acthero/game/userUpgrade
{ level }     // ≥1 的安全整数
```

每次升级都会上报当前等级。结合 `logId` + `timestamp`，服务端能看到升级节奏。

#### F. 大招 `useClearSkill`

```
POST /acthero/game/useClearSkill
{ giftBizExt }
```

#### G. 暂停 / 恢复 `statusSwitch`

```
POST /acthero/game/statusSwitch
{ status }
```

| status | 时机 |
|---|---|
| `1` | 打开暂停界面（`openFightPause("pause")`） |
| `2` | 从暂停恢复 |

死亡弹窗也会走暂停界面，但 `status=1` 只在 `t === "pause"` 时上报。

#### H. 复活 `battleRevive`

```
POST /acthero/game/battleRevive
{ giftBizExt }
```

#### I. 结束 `battleOver`

```
POST /acthero/game/battleOver
{ overType }
```

结束前会先停掉 report 定时器、冲掉剩余 `battleReport`、取消未完成的 `pickProp`。

| overType | 客户端时机 |
|---|---|
| `1` | 失败 / 死亡后放弃（`endAsFailure`，`result=lose`） |
| `2` | 默认非胜利结束（`end()` 无参且不是 win） |
| `3` | 通关胜利（`result=win`） |
| `4` | 超时（终局 Boss 挑战超时，`result=timeout`） |

成功时服务端回 `awardList[]`（奖励名、数量、图标）。

### 4.4 对局里**不会**上传的东西

- 玩家坐标、摇杆方向、躲避路径
- 每发子弹 / 每段伤害
- 本地改过的 `propRadius`、移速、攻速（只影响本地表现，间接改变 report/pick 密度）
- 游戏画面、音频
- 完整技能树快照（只有选中的 `skillType` 和升级 `level`）

---

## 5. 活动壳上传（游戏外）

这些走活动 HTTP，不走 WASM 加密。POST 同样带 CSRF + Cookie。

### 5.1 面板 / 房间

| 接口 | 方法 | 上传字段 | 用途 |
|---|---|---|---|
| `/acthero/basics/panelInfo` | POST | `activityId, rid` | 骑士币、关卡、礼包、兑换次数 |
| `/acthero/game/joinRidList` | GET | — | 最近玩过的房间 |
| `/acthero/game/joinRidClean` | POST | （空/默认） | 清空房间记录 |
| `/acthero/game/battleRecord` | GET | `rid` | **拉历史战绩，不是上传** |
| `/acthero/basics/coinConvert` | POST | `activityId, rid, cfgId, giftBizExt` | 鱼翅兑骑士币 |
| `/acthero/timeLimit/convert` | POST | `activityId, rid, giftBizExt` | 限时宝箱 |

### 5.2 英雄

| 接口 | 上传字段 |
|---|---|
| GET `/acthero/hero/list` | `activityId, rid, hcid` |
| POST `/acthero/hero/switchMain` | `activityId, rid, hid` |
| POST `/acthero/hero/upgrade` | `activityId, rid, hid` |
| POST `/acthero/hero/unlock` | `activityId, rid, hcid, type, giftBizExt?` |
| POST `/acthero/hero/sendLightUpgradeAward` | `activityId, rid, hid` |
| POST `/acthero/basics/chipConvert` | `activityId, rid, hcid, num` |

### 5.3 装备 / 抽奖

| 接口 | 上传字段 |
|---|---|
| POST `/acthero/equip/upgrade` | `activityId, rid, eid` |
| POST `/acthero/equip/switchEquip` | `activityId, rid, lotteryId, eidStr` |
| POST `/acthero/basics/lottery/lottery` | `activityId, rid` + 连抽档位 |
| GET `/acthero/basics/lottery/panelInfo` | `activityId, rid` |
| GET `/acthero/basics/lottery/record` | `activityId, rid` |

### 5.4 任务 / 成就

| 接口 | 上传字段 |
|---|---|
| GET `/acthero/userTask/panelInfo` | `rid, uid` |
| POST `/acthero/userTask/receiveAward` | `rid, uid, taskId` |
| GET `/acthero/userTask/taskRecord` | `page, pageSize` |
| `/acthero/collect/userList` 等 | `rid, uid` + 领奖相关 |
| `/actqzs/userTask/panelInfo` | `activity_id, rid, compereUid` |
| POST `/japi/carnival/common/share` | `actAlias, token?`（CPA 任务） |

### 5.5 送礼

送礼走斗鱼礼物通道，不是游戏服。会带：

| 字段 | 含义 |
|---|---|
| `roomId` | 房间 |
| `giftId / giftCount / giftValue` | 礼物 |
| `actQzsBiz` | 活动业务键 |
| `isMainGift` | 是否活动主礼物 |
| `userIdArray` / `audioAnchorInfo` / `audio.receive_uid` | 收礼对象 UID、昵称 |
| `anchorId` | 主播 UID |

语音房还会请求：

- `https://www.douyu.com/audiosocial/emotion/v1.0/guestList`
- `/anchorGroup/giftMemberList`
- POST `/actqzs/actVoice/bindCompere`：`activityId, rid, compereUid`

### 5.6 排行榜

排行接口基本是 **GET**，带 `rid` / 活动 ID，用于展示全站/房间榜，不上传对局明细。例如：

- `/acthero/rank/siteMaxLevel`
- `/acthero/rank/roomMaxHeroAttack`
- `/acthero/rank/anchorLadder`
- 以及 `actqzs` 语音榜

---

## 6. 埋点 / 统计

页面加载完成后：

```js
sharksub2({
  action_code: "990901J",
  event_id: 3,
  type: 1,
  ext: { _b_name: "act202608-game" }
})
```

埋点通道：`https://dotserver.douyucdn.cn/fish3/1.gif?ic=0`  
Cookie 前缀 `acf_`，因此会带上 **uid / did** 等站点标识。这是曝光统计，不是对局数据。

---

## 7. 静态配置拉取（下载，不是上传）

| URL | 内容 |
|---|---|
| `https://wconf.douyucdn.cn/resource/common/activity/acthero_w.json` | 游戏数值、礼物、任务 |
| `.../actcard202608_w.json` | 活动卡片 |
| `.../actqzs202608_w.json` | 语音活动 |
| `.../property_info_41.json` | 属性文案 |
| `https://webconf.douyucdn.cn/package/front-publish/sharkci-micro-acitvity-resource-master.json` | 游戏包地址 |

游戏包当前入口：

```
baseUrl: https://shark2.douyucdn.cn/front-publish/magic-brother-master/web-mobile/
index: index.4082f.js
scripts: src/chunks/bundle.7f8ae.js + assets/app/index.06da3.js
```

---

## 8. 数据流总图

```
打开页面
  → Cookie(uid/did/ltkid/stk) + CSRF
  → 埋点 990901J
  → POST panelInfo(activityId, rid)
  → 拉 acthero_w.json

点「开始」
  → App 读 totalMem（本地拦截）
  → POST generateSessionKey(rid, timestamp, clientPubKey)
  → POST battleStart  → 拿到 battleId / hero / monster / drop
  → 每 10s POST battleReport({ "cid+exp": n })
  → 捡高级道具 POST pickProp(pid, propType)
  → 升级 POST userUpgrade(level)
  → 选技能 POST skillChoose(skillType)
  → 暂停 POST statusSwitch(1/2)

死亡/通关/超时
  → flush 剩余 battleReport
  → POST battleOver(overType=1|2|3|4)
  → 展示 awardList
```

---

## 9. 和「改本地数值」的关系

客户端权威只在表现层：移速、拾取半径、技能特效都可以被本地脚本改。  
服务端权威在：

1. **开局快照**（怪量、血攻、掉落表）
2. **10 秒一次的击杀/经验聚合**
3. **道具拾取次数与种类**
4. **升级节奏、选技能、结束类型、时间戳、logId**

所以：把 `propRadius` 拉到全图，不会直接上传这个半径数字，但会让 `battleReport` / `pickProp` 的密度、时间分布和正常对局差很远。服务端用这些聚合做打标，不需要看你的坐标。

---

## 10. 字段速查（对局加密体）

公共：`timestamp, stage, logId, rid, battleId`

| action | 业务字段 |
|---|---|
| `generateSessionKey` | `clientPubKey`（明文） |
| `battleStart` | 无 |
| `battleReport` | `json` = `{"{cid}+{1\|2\|3}": count}` |
| `pickProp` | `pid, propType` |
| `skillChoose` | `skillType, giftBizExt` |
| `skillChooseRefresh` | `giftBizExt` |
| `userUpgrade` | `level` |
| `useClearSkill` | `giftBizExt` |
| `statusSwitch` | `status`（1 暂停 / 2 恢复） |
| `battleRevive` | `giftBizExt` |
| `battleOver` | `overType`（1 失败 / 2 默认结束 / 3 胜利 / 4 超时） |

加密线上形态：`{ iv, encData, tag }`。  
明文兜底形态：业务字段 + `rid` + `battleId` + `sign=dy`。

---

## 11. 未直接验证的部分

- 没有登录态抓包，无法贴真实密文样例。
- Native App 的 `token` / `did` 具体头名以客户端为准。
- `errorPolicyRules` 可由活动配置下发，错误码处理可能随运营调整。
- 服务端如何用 `battleReport` 打标（阈值、模型）在前端不可见。
