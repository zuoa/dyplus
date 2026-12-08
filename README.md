# DyPlus

DyPlus 是一个面向斗鱼网页端的油猴脚本集合。仓库中的每个脚本都是独立模块，拥有自己的安装入口、使用说明和相关资料。

## 推荐安装：DyPlus Hub 统一入口

如果你希望**只安装 1 个脚本**来统一管理全部斗鱼插件，支持自由多选、互斥单选、定时 + 完成条件提前轮换、自定义远程插件以及远程后台自动更新与一键热更新，推荐直接安装 **DyPlus Hub**：

- 使用说明：[查看 DyPlus Hub 文档](./scripts/dyplus-hub/README.md)
- jsDelivr 安装入口：`https://cdn.jsdelivr.net/gh/zuoa/dyplus@main/scripts/dyplus-hub/dyplus-hub.user.js`
- GitHub Raw 安装入口：`https://raw.githubusercontent.com/zuoa/dyplus/main/scripts/dyplus-hub/dyplus-hub.user.js`

> 现有 4 个脚本保持**双模式兼容**：既可由 DyPlus Hub 动态加载，也可单独安装使用。启用 DyPlus Hub 时，建议在油猴管理器中关闭同名的旧独立脚本以免重复运行。

## 脚本导航

| 脚本 | 简介 | 文档 | 安装入口 |
| --- | --- | --- | --- |
| DyPlus Hub（推荐） | 斗鱼助手统一入口：动态加载与自动更新内置/自定义插件，支持多选、互斥、定时/完成条件轮换与一键热更新 | [查看说明](./scripts/dyplus-hub/README.md) | [打开用户脚本](./scripts/dyplus-hub/dyplus-hub.user.js) |
| 宝宝骑士 | 为斗鱼「魔法骑士」活动提供自动循环、走位、选卡和角色切换等辅助功能 | [查看说明](./scripts/baby-knight/README.md) | [打开用户脚本](./scripts/baby-knight/baby-knight.user.js) |
| 肥渔娘 | 为斗鱼「保卫鱼娘」提供原属性自动挑战、按阵容智能选技能、已解锁倍速切换、可选战力增强与 1042100 自动降级恢复、自动领取和启动弹幕；v1.5.0 起可嵌入 douyupro 面板，新增止步关卡、过关统计与运行记录 | [查看说明](./scripts/feiyuniang/README.md) | [打开用户脚本](./scripts/feiyuniang/feiyuniang.user.js) |
| 阿瞒别跑 | 为斗鱼「阿瞒别跑」塔防提供自动布阵、开打、升级、组合技和循环闯关 | [查看说明](./scripts/aman-bepao/README.md) | [打开用户脚本](./scripts/aman-bepao/aman-bepao.user.js) |
| 合成大西瓜 | 为斗鱼「合成大西瓜」提供未来队列展示、落点建议与自动投放（西瓜优先策略） | [查看说明](./scripts/big-watermelon/README.md) | [打开用户脚本](./scripts/big-watermelon/big-watermelon.user.js) |
| 斗鱼宝箱雷达 | 全站/本房弹幕宝箱雷达：服务器时间校准、已领奖励汇总与明细 Tab、高未中/失败诊断与防早枪退避 | [查看说明](./scripts/box-radar/README.md) | [打开用户脚本](./scripts/box-radar/box-radar.user.js) |

> 使用前请阅读各脚本的说明。网页结构或活动接口更新后，脚本可能失效；自动化功能也可能带来账号风险，请自行判断并谨慎使用。

## 目录结构

```text
dyplus/
├── README.md
├── plugins.json                  # DyPlus Hub 远程插件清单（由 tools/sync-manifest.cjs 生成）
├── .gitignore
├── tools/
│   └── sync-manifest.cjs         # 清单同步与 SHA-256 校验脚本
└── scripts/
    └── <script-name>/
        ├── README.md
        ├── <script-name>.user.js
        ├── docs/                 # 可选：分析和设计文档
        ├── assets/               # 可选：图片等静态资源
        └── tests/                # 可选：测试文件
```

## 安装脚本

1. 在浏览器中安装 Tampermonkey、Violentmonkey 等用户脚本管理器。
2. 从上方导航进入目标脚本的说明页。
3. 打开对应的 `.user.js` 文件，并通过 Raw/原始文件地址触发脚本管理器安装。
4. 根据脚本说明访问对应的斗鱼页面。

## 新增脚本约定

新增脚本时，请遵循以下约定：

1. 在 `scripts/` 下创建独立目录，目录名使用简短的 kebab-case 英文标识。
2. 用户脚本入口命名为 `<script-name>.user.js`。
3. 必须提供同目录 `README.md`，至少说明用途、安装方法、使用方式和适用页面。
4. 分析文档放入 `docs/`，图片等资源放入 `assets/`，避免堆放在仓库根目录。
5. 控制界面必须支持**拖拽位置**（带视口边界约束、窗口缩放重排、本地持久化位置、双击恢复默认位置）与**最小化**（收起为精简条或悬浮入口并本地记忆状态），可参考 `big-watermelon`、`feiyuniang`、`aman-bepao` 或 `baby-knight` 的实现。
6. 在本文件的“脚本导航”中补充入口。

## 开发提示

- 修改用户脚本后同步更新元数据中的 `@version`，并运行 `node tools/sync-manifest.cjs --write` 更新 `plugins.json`。
- 提交前可运行 `node tools/sync-manifest.cjs --check && node --test tools/tests/*.test.cjs scripts/*/tests/*.test.cjs` 校验清单与全部单元测试。
- 安装测试时确认 `@match`、`@grant` 和实际使用的权限一致。
- 不要在仓库中提交 Cookie、Token、抓包凭据或其他个人数据。
