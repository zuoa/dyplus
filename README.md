# DyPlus

DyPlus 是一个面向斗鱼网页端的油猴脚本集合。仓库中的每个脚本都是独立模块，拥有自己的安装入口、使用说明和相关资料。

## 脚本导航

| 脚本 | 简介 | 文档 | 安装入口 |
| --- | --- | --- | --- |
| 宝宝骑士 | 为斗鱼「魔法骑士」活动提供自动循环、走位、选卡和角色切换等辅助功能 | [查看说明](./scripts/baby-knight/README.md) | [打开用户脚本](./scripts/baby-knight/baby-knight.user.js) |
| 合成大西瓜 | 为斗鱼「合成大西瓜」提供未来队列展示、落点建议与自动投放（西瓜优先策略） | [查看说明](./scripts/big-watermelon/README.md) | [打开用户脚本](./scripts/big-watermelon/big-watermelon.user.js) |

> 使用前请阅读各脚本的说明。网页结构或活动接口更新后，脚本可能失效；自动化功能也可能带来账号风险，请自行判断并谨慎使用。

## 目录结构

```text
dyplus/
├── README.md
├── .gitignore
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
5. 在本文件的“脚本导航”中补充入口。

## 开发提示

- 修改用户脚本后同步更新元数据中的 `@version`。
- 安装测试时确认 `@match`、`@grant` 和实际使用的权限一致。
- 不要在仓库中提交 Cookie、Token、抓包凭据或其他个人数据。

