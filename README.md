<div align="center">

<h1>众生之门 · 西木会馆</h1>

<strong>GATE OF ALL BEINGS</strong>

**你笔下的角色住在哪里？**

在西木会馆写下第一份角色档案，沿着地图寻找落脚之处，在众生之门与馆友相遇。

基于《罗小黑战记》世界观的非官方、非商业同人共创企划

An unofficial, non-commercial fan project inspired by <i>The Legend of Hei</i>. Create a character, explore the map and meet other creators.

[**西木会馆**](https://huiguan.iridescently.cn/)　·　[**罗小黑世界地图**](https://huiguan.iridescently.cn/map/)　·　[**众生之门**](https://zszm.iridescently.cn/)　·　[**安装到手机**](https://zszm.iridescently.cn/install.html)　·　[**联机 LAB**](https://pc-lab.iridescently.cn/)

[图文介绍](https://huiguan.iridescently.cn/project.html)　/　[项目总览](#项目总览)　/　[参与共创](#参与共创)　/　[开发入口](#开发入口)　/　[未来路线](docs/project-roadmap.md)　/　[全部文档](docs/README.md)

</div>

---

## 项目总览

西木会馆收藏原创角色（OC）的故事，众生之门把一部分故事做成可以一起玩的游戏。你可以从一张人设表、一幅画，或一次试玩开始。

| 西木会馆 · 创作与社区 | 众生之门 · 游戏与体验 |
| :--- | :--- |
| OC 设表、角色档案、同人画廊 | 牌录历练、会馆经营、文字玩法、地图与模拟 |
| 同人创作、作品展示、社区互动 | LAB 联机世界与多端角色扮演 |
| [进入会馆](https://huiguan.iridescently.cn/) · [同人画廊](https://huiguan.iridescently.cn/fan.html) | [网页玩法](https://zszm.iridescently.cn/) · [浏览器 LAB](https://pc-lab.iridescently.cn/) |

想为世界添一点新内容？在[讨论区][discussions]分享奇遇点子，在[共创指南](#参与共创)找到适合自己的小组。

> **项目仍在持续开发。** 本仓库是公开主源码仓库，不是生产工作区。源码存在、候选验收、PR 合并、线上部署与客户端发包是不同状态；实际可用性以对应入口及发布记录为准。

> **源码公开，不是统一开源授权（source-available）。** 本仓库默认不授予复用许可，仅经权利人明确标记的原创代码适用 [PolyForm Noncommercial 1.0.0](LICENSES/PolyForm-Noncommercial-1.0.0.txt)；上游代码与创作素材另有权利边界。[完整许可说明](docs/LEGAL.md)。未经另行书面许可，不得将 iridescently 保留权利的原创内容用于直接或间接获利，详见[作品使用声明](LICENSE.md)。

## 立即体验

| 我想…… | 从这里开始 |
| --- | --- |
| 创建角色、整理 OC 设定 | [西木会馆](https://huiguan.iridescently.cn/) |
| 了解企划与共创方式 | [项目介绍](https://huiguan.iridescently.cn/project.html) |
| 探索各地会馆 | [罗小黑世界地图](https://huiguan.iridescently.cn/map/) |
| 欣赏同人作品 | [同人画廊](https://huiguan.iridescently.cn/fan.html) |
| 进入众生之门的网页玩法 | [众生之门](https://zszm.iridescently.cn/) |
| 与馆友联机探索 | [LAB 浏览器版](https://pc-lab.iridescently.cn/) |
| 下载 LAB 客户端 | [Windows EXE][lab-windows] · [Android APK][lab-android] · [发布记录][lab-release] |
| 查看项目动态或提出想法 | [Issues][issues] · [Discussions][discussions] · [Pull Requests][pulls] |

客户端安装包在独立发布仓库；请以其实际发布版本及平台说明为准。

## 参与共创

共创不只意味着写代码，也不只意味着画画。每个专业组拥有自己的交付标准与任务视图，共同决定世界规则、体验、内容与质量。

| 方向 | 参与内容与入口 |
| --- | --- |
| 策划与数值 | 玩法设计、系统规则、关卡及平衡 · [策划标准](docs/production/design.md) |
| 二维美术与三维资产 | 角色、场景、道具、模型及素材规范 · [美术标准](docs/production/art.md) |
| UI / UX | 交互、跨端布局、组件与可用性 · [UI 标准](docs/production/ui.md) · [设计系统](docs/design/README.md) |
| 动画、特效 | 骨骼、角色动作、交互表现 · [动画标准](docs/production/animation.md) |
| 音乐、音效与配音 | 场景声音、配音与声音资源 · [音频标准](docs/production/audio.md) |
| 文案与世界观 | 设定、叙事、角色与术语 · [文案标准](docs/production/writing.md) |
| 程序与技术 | 网页、客户端、后端、工具与安全 · [工程标准](docs/production/engineering.md) |
| QA、运营、资产与项目管理 | 测试、审核、组织协作、权利与署名 · [支持标准](docs/production/support.md) |

**全组协作入口：** [各组制作标准](docs/production/README.md) · [协作与文档索引](docs/production/collaboration-readable-intake.md) · [工单接口验收](docs/guild-work-orders-sources.md) · [素材登记](docs/asset-registry.md) · [项目鸣谢](docs/项目鸣谢/README.md)。

全组工单与主仓中文动态入口 [#324][pr324]、分组目录与工作台 [#325][pr325] 均已合入源码。历史美术工单与新全组流程须保持兼容，正式成员、权限、数据连接和部署需独立验收。现有制作标准包含历史决策，执行时以所属组和负责人最新确认的制度为准；人工共创与 AI 实验不混淆。

**反馈流程：** 先查 [现有 Issue][issues]，再提交[问题或提案][new-issue]；交付前明确范围、验收标准、素材来源与授权。未经授权的私有作品、成员资料和生产数据不得进入公开仓库。

## 源码地图

以下是维护入口，不是上线功能清单。各模块应能独立理解、测试和维护。

### 社区、入口与共享能力

| 模块 | 职责 |
| --- | --- |
| [`apps/www`](apps/www/README.md) | 主站首页与 Gallery |
| [`apps/huiguan`](apps/huiguan/README.md) | 西木会馆、账号、OC、画廊 |
| `apps/oc` | 人设站与馆长设定，由统一入口按 Host 提供 |
| `apps/shell` | 统一壳、导航与模块挂载；入口以 `portal.json` 为准 |
| [`services/platform`](services/platform/README.md) | 统一入口、账户、会话、存储契约和平台测试 |
| [`packages/`](packages/README.md) | shared-ui、shared-types、shared-data、shared-session 与域名映射 |

### 游戏与模拟

| 模块 | 职责 |
| --- | --- |
| [`apps/huiguan-lab`](apps/huiguan-lab/README.md) | Godot 联机 LAB：OC、聊天、2D／3D 视图与「虹之间」；独立客户端运行和发布 |
| [`apps/cards`](apps/cards/README.md) | 门庭、牌录历练、[六系试炼与共创](apps/cards/README.md#六系试炼与共创) |
| [`apps/management`](apps/management/README.md) | 灵境会馆经营 |
| [`apps/ecology`](apps/ecology/README.md) | 生态模拟 |
| [`apps/aeon`](apps/aeon/README.md) | AEON 文明模拟与神经网络演化实验 |
| [`apps/juling`](apps/juling/README.md) | 聚灵 · 文字修仙 |
| [`apps/slay`](apps/slay/README.md) | Slay the Web 卡牌引擎 |
| [`apps/softie`](apps/softie/README.md) | 软乎乎 · 灵体互动 |
| [`apps/world-map`](apps/world-map/README.md) | Three.js 环形世界地图 |

### 协作、分发与工程

| 模块 | 职责 |
| --- | --- |
| [`apps/art-orders`](apps/art-orders/README.md) | 历史美术工单及全组共创协作候选入口；目录名暂保留 |
| [`apps/activation-core`](apps/activation-core/README.md) | 独立 Next.js 应用，模块文档标注重构中 |
| [`apps/bilibili-toy`](apps/bilibili-toy/README.md) | B 站 Toy 独立分发页，仅使用会馆匿名只读接口 |
| `tools/` · `infra/` | 构建、运行、发布、检查、运维与探针 |
| [`docs/`](docs/README.md) | 架构、开发、制作标准、设计、存储与运维文档 |

完整模块清单、构建与挂载：[apps/README.md](apps/README.md) · [仓库布局](docs/repository-layout.md)。

## 架构与未来路线

我们优先建设稳定的共享契约与可替换的体验模块，而不是把所有功能绑定在一个客户端或单一引擎上。

```mermaid
flowchart TB
    W["西木会馆 / 众生之门网页"] --> P["统一门户与模块壳"]
    P --> A["站点、牌录、经营、生态等网页模块"]
    P --> S["平台服务 · 身份 / 会话 / 存储"]
    A --> K["共享包 · UI / 类型 / 数据 / 会话"]
    L["Godot 联机 LAB"] --> R["独立客户端运行与发布"]
    G["共创工单模块"] --> C["历史流程与全组候选接入"]
```

上图是**当前源码的职责关系示意**，不代表生产环境拓扑或所有数据已经贯通。详见[现行架构](docs/architecture.md)与[存档归属](docs/game-save-ownership.md)。

| 未来建设方向（规划） | 目标 |
| --- | --- |
| 01 · 稳定基础 | 统一身份、权限、设计系统、数据与发布治理 |
| 02 · 全组共创 | 独立组目录、跨组工单、资产与署名、可追溯交付 |
| 03 · 丰富可玩内容 | 联机生活、角色扮演、历练、经营与生态背包沙盒 |
| 04 · 连续世界 | 多物种生态、自然值与灵力规则、不同精度世界之间的状态映射 |
| 05 · 可扩展生态 | 可插拔玩法、跨引擎实验、创作工具与受控协作接口 |

**[阅读完整路线图与目标架构 →](docs/project-roadmap.md)**（包含阶段依赖、退出条件、生态研究与跨项目边界；不代表已经实现或承诺上线日期）。

## 开发入口

<details>
<summary><strong>环境要求与三分钟上手</strong></summary>

### 环境要求

| 依赖 | 版本 / 用途 |
| --- | --- |
| Node.js | 22（见 `.nvmrc`；npm lockfile v3） |
| Python | 3.12（见 `.python-version`；不要用 3.10／3.11 代替） |
| Git | ≥ 2.30 |
| Playwright | 随根依赖，仅浏览器测试需要 |
| FFmpeg | PATH 或 `FFMPEG_PATH`，首页／Gallery 预览构建需要 |

Windows 用 PowerShell；CI 同时运行 Linux，脚本不要写死盘符或反斜杠路径。

### 三分钟上手

```powershell
git clone https://github.com/iridescent1208234593-debug/Gate-of-All-Beings.git
cd Gate-of-All-Beings

npm ci
npm ci --prefix apps/cards  # 示例：只安装需要的模块
$env:IRIDESCENTLY_STORAGE_ROOT = Join-Path $env:TEMP 'iridescently-dev'
$env:IRIDESCENTLY_ENVIRONMENT = 'development'
```

apps/slay 未跟踪 lockfile，使用 `npm install --prefix apps/slay`。单模块技术栈不同，按其 README 启动；Godot 客户端按 [LAB 指南](apps/huiguan-lab/README.md) 操作。

**只允许 development 或 test 数据；存储根必须位于检出目录之外。** 不复制真实数据库、上传、备份、密钥，不设置 production。完整安装和启动矩阵见[本地开发指引](docs/development/local-onboarding.md)。

</details>

<details>
<summary><strong>运行完整站点与本地检查</strong></summary>

### 运行完整站点

不能直接从源码树启动。配置隔离环境后，先构建候选、封存不可变 Release，再由本机 runtime 起服务。

```powershell
npm run build:site
npm run build:release
python tools/runtime/backup-storage.py snapshot
npm run release:seal
python tools/runtime/local-runtime.py start
python tools/checks/local-smoke.py
python tools/runtime/local-runtime.py status
```

本机入口为 127.0.0.1:8080；停止用 `python tools/runtime/local-runtime.py stop`。回滚使用 `npm run release:rollback -- <release-id>`，只移动 channel，不重写 Release。[运行与排障](docs/operations.md) · [发布流程](docs/release-workflow.md)。

### 常用检查

| 命令 | 用途 |
| --- | --- |
| `npm run build:modules` / `build:site` / `build:homepage` | 分别构建模块、站点、首页候选 |
| `python services/platform/tests/verify_portal.py` | 门户路由、Host 与 Origin 策略 |
| `python tools/checks/regression.py --full` | 全量回归，使用临时 test 存储；可加 `--report <path>` |
| `npm run check:world-map` | 世界地图模块检查 |
| `python tools/checks/local-smoke.py` | runtime 启动后的只读冒烟 |

详见[模块测试基线](docs/development/module-test-baseline.md)。未运行的检查不算通过。

</details>

### 贡献要点

从最新 `master` 建立 `feat/`、`fix/`、`refactor/`、`docs/`、`test/`、`infra/` 或 `chore/` 分支，一分支一 PR；不直推 master、不强推、不改写共享历史、不越权合并协作者分支。提交遵循 Conventional Commits，例：`feat(cards): 出行归来展示三项变化`。附上变更范围和实际验收证据。

AI 协作者先读 [AGENTS.md](AGENTS.md)，跨模块命名和新契约遵循[术语表](docs/development/GLOSSARY.md)与[命名规则](docs/development/NAMING_AND_CONTRACTS.md)。[完整贡献指南](CONTRIBUTING.md) · [分支策略](docs/development/BRANCH_STRATEGY.md)。

### 文档导航

| 查什么 | 阅读 |
| --- | --- |
| 架构与工作区 | [架构](docs/architecture.md) · [布局](docs/repository-layout.md) · [工程工作区](docs/workspace.md) |
| 账户与数据 | [数据库](docs/database.md) · [认证](docs/auth.md) · [API](docs/api.md) · [钩子](docs/hooks.md) |
| 玩法现状与性能 | [牌录现状](docs/zszm-current-state.md) · [牌录性能](docs/zszm-performance.md) |
| 开发与发布 | [本地启动](docs/development/local-onboarding.md) · [发布流程](docs/release-workflow.md) · [恢复手册](docs/recovery.md) |
| 安全与授权 | [安全规则](docs/security/README.md) · [权利边界](docs/LEGAL.md) · [素材登记](docs/asset-registry.md) |
| 规划与全部资料 | [路线图](docs/project-roadmap.md) · [文档总索引](docs/README.md) |

## 权利、运行边界与鸣谢

本企划与《罗小黑战记》官方无隶属关系，不主张或转授原作权利。站内不收费、不卖作品、不做广告；自愿赞赏仅用于维护，不换取站内权益。

源码公开不等于可任意复用。原创代码仅在明确标记并具备授权时适用非商业许可；上游代码按各自原许可处理，包括 `apps/slay`、`apps/softie`、`apps/aeon`、`apps/activation-core`、`apps/www/gallery-engine` 等。OC、绘画、模型、音乐、字体及共创内容的权利各自独立。详细规则见 [LEGAL.md](docs/LEGAL.md)，本页不新增任何授权。

生产（香港数据、上传、nginx、systemd、发布）、Cloudflare、DNS、Tunnel、OAuth 登记只在负责人明确授权下变更；本机不承载生产流量。运行数据、数据库、密钥、未授权素材、原件、证据和协作者私有作品不进公开仓库，也不作为清理对象删除。默认分支不代表生产状态。

感谢每一位参与创作、开发、测试、维护和提供支持的馆友。

<div align="center">

[**项目鸣谢与贡献者**](docs/项目鸣谢/README.md)　·　[官方项目站点（非原作官方）](https://iridescently.cn/)

</div>

[lab-release]: https://github.com/iridescent1208234593-debug/Gate-of-All-Beings-Public-public/releases/latest
[lab-windows]: https://github.com/iridescent1208234593-debug/Gate-of-All-Beings-Public-public/releases/latest/download/Huiguan-LAB-Windows-x86_64.exe
[lab-android]: https://github.com/iridescent1208234593-debug/Gate-of-All-Beings-Public-public/releases/latest/download/Huiguan-LAB-Android.apk
[discussions]: https://github.com/iridescent1208234593-debug/Gate-of-All-Beings/discussions
[issues]: https://github.com/iridescent1208234593-debug/Gate-of-All-Beings/issues
[new-issue]: https://github.com/iridescent1208234593-debug/Gate-of-All-Beings/issues/new/choose
[pulls]: https://github.com/iridescent1208234593-debug/Gate-of-All-Beings/pulls
[pr324]: https://github.com/iridescent1208234593-debug/Gate-of-All-Beings/pull/324
[pr325]: https://github.com/iridescent1208234593-debug/Gate-of-All-Beings/pull/325
