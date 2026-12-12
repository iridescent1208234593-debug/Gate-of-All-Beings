# CI 回归入口与失败定位

## 两个检查名

- `regression`：push 到 `master`、定时审计或手动触发时运行（功能分支由 PR 的 `merge-gate` 覆盖，避免与同 head 的 push 重复执行）。
- `merge-gate`：Pull Request 事件运行，在 GitHub 生成的合并结果上运行。

两者使用同一个 `.github/workflows/regression.yml`：`regression` job 按改动范围跑依赖审计、构建与回归，`lab-regression` / `lab-merge-gate` job 并行跑 LAB 的 Godot 客户端与 gateway 测试（不依赖构建产物，所以不在关键路径上）。两个事件差别只有触发事件、合并检出和检查显示名。不要为了定位失败重复运行整套回归，先看失败步骤与 `regression-report` artifact。

## 按改动范围选择检查

workflow 故意不用 `paths` 过滤：`regression` / `merge-gate` 是 required check，被 path filtering 跳过的 workflow 会让它们永远停在 "Expected" 并阻塞合并。job 因此在每个事件上都会运行，第一步调用 `tools/checks/change-scope.sh` 把改动路径映射到检查组，后续步骤再按输出选择。**job 本身照常运行并报绿。**

| 改动路径 | 组 | 实际运行 |
| --- | --- | --- |
| `docs/**` 等纯 `.md` | `docs` | 只运行文档索引与资产检查 |
| `apps/www/**` | `www` | gallery-engine 安装、首页候选构建、gallery engine 测试、首页 manifest 与域名扫描 |
| `apps/cards/**` | `cards` | Cards 依赖、构建、Python/前端/后端/类型/浏览器测试；真实挂载与 Cards/Slay 导航 |
| `apps/aeon/**` | `aeon` | AEON 候选构建和域名扫描，主 gate 运行一次单测与 6000 tick 无头模拟 |
| `apps/slay/**` | `slay` | 构建 Cards、Slay、Management，运行三者的真实导航浏览器测试 |
| `apps/juling/**` | `juling` | 只构建 Juling，运行 Shell 真实导航与隔离 SQLite 存档测试 |
| `apps/huiguan/**` | `huiguan` | 会馆依赖、Pillow、注册/导航浏览器、Python 与会馆浏览器测试 |
| `apps/management/**`、`apps/ecology/**`、`apps/softie/**` | 同名组 | 该模块依赖、构建与单测；Cards/Management/Softie 另有真实挂载检查，四个组都跑真实保存/导航 |
| `apps/world-map/**` | `world-map` | 根依赖安装、世界地图类型检查、构建；真实保存/导航 |
| `apps/activation-core/**` | `activation-core` | pnpm 安装与该应用测试 |
| `apps/shell/**` | `shell` | 根依赖、全部模块构建、portal 路由、三个 shell 浏览器检查 |
| `apps/huiguan-lab/**` | `lab` | LAB 测试在并行 job 执行；主 job 保留通用工具契约检查 |
| `apps/art-orders/**` | `guild` | 通用工具契约及独立工单候选工作流，不构建其他游戏 |
| `apps/bilibili-toy/**` | `toy` | 通用工具契约（含 Toy 包安全测试），不构建其他游戏 |
| 共享包、`services/**`、`tools/**`、根配置、workflow、未知路径 | 全部 | 与原来的全量回归一致 |

`apps/activation-core/README.md` 被 `server-credentials.test.mjs` 断言，所以不按文档处理，映射到 `activation-core`。

PR 回归比较实际检出的合并提交和它的第一父提交。主检查与 LAB 都用相同规则和深度 2 的检出，先检查基线对象是否已在本地，再按需拉取。PR 检出与触发 SHA 不一致，或者检出的提交没有两个父提交时，检查失败，防止对错误的快照给出结果。Push 使用事件的 `before`，手动触发跑全量。基线缺失、diff 不可用、diff 为空、共享路径或未知路径均退回全量。跨组重命名会检查原路径和新路径。

模块级改动不会重新构建全部候选，但两个真实构建浏览器检查各自需要多个模块，选择器会补齐它们但不补测：Cards 组构建 Cards、Slay、Management（`navigation-real-cards-slay.cjs`）和 Softie；Management/Softie/Ecology/World Map 组构建 Management、Softie、Ecology、AEON、World Map（`navigation-real-save-smoke.cjs`）。只有 Cards、Management、Softie 跑真实挂载检查（`apps/shell/tests/module-lifecycle-real.mjs` 只认得这三个内嵌视图），且该脚本固定以 Softie 作为挂载锚点。Slay 单独改动复用 Cards/Slay 导航，不启用只面向 Cards、Management、Softie 的真实挂载检查。Juling 单独改动运行自己的浏览器流程，Shell 或全量范围也会继续运行该流程。AEON 自动验证由主 Regression gate 独占：直接改动与全量兜底均运行一次，旧 `aeon regression suite` 检查名仅转述主 gate 的结果，不重复模拟；独立 AEON 工作流保留手动诊断。此行为由 `tools/checks/test_change_scope.py` 与 `tools/checks/test_regression.py` 覆盖。

看选中了什么：`Select the checks this change can reach` 步骤会打印 `checkout SHA`、`base SHA (<base_source>)`、`changed files` 及逐文件列表、`selected groups`、`skipped groups`、`reason`、`installs`、`builds`、`checks`；其后未选中的步骤显示 skipped。`base_source` 取值为 `fixture` / `push_before` / `merge_first_parent` / `none`。通过 `--report` 生成的 `change-scope.json` 也可传入 `regression.py --scope-report`，写入 `regression-report.json` 的 `change_scope` 字段，并在 `regression-report` 与 `lab-change-scope` artifact 中保留供下载；`regression-report.json` 里的 `groups` 字段记录传给 `regression.py` 的组。

## 本地验证

选择器可以直接用文件列表驱动，不需要 Git 历史：

```bash
CHANGE_SCOPE_FILES=$'apps/www/index.html\napps/cards/src/game.ts' bash tools/checks/change-scope.sh
python -X utf8 tools/checks/test_change_scope.py
```

使用普通提交与基线验证。指定完整 SHA，本地对象缺失时脚本才执行 fetch：

```bash
BASE_SHA=$(git rev-parse origin/master) bash tools/checks/change-scope.sh
```

注意区分**选择器组名**与 `regression.py --groups` 接受的组名（`CHECK_GROUPS`）：`docs`、`slay`、`juling`、`lab`、`guild`、`toy`、`audit` 是选择器专用组名，会被 `regression.py` 拒绝；其中 `juling` / `slay` 在 `regression.py` 侧对应 `--groups tools`（并由 workflow 各自运行导航/存档步骤），`docs` 只跑文档索引与资产检查，`lab` 只唤醒并行的 `lab-*` job。省略 `--groups` 等价于 `--groups all`；`huiguan` 组支持 `--workers N`（CI 默认 `--workers 3`）为独立单测与浏览器检查分配隔离存储并发执行：

```powershell
# 只跑选中组；仍使用脚本创建的临时 test 存储
python -X utf8 tools/checks/regression.py --full --groups cards,huiguan --workers 3

# 完整回归（与 CI 全量路径一致）
python -X utf8 tools/checks/regression.py --full --report $env:TEMP\regression-report.json

# 已有构建候选时，额外检查所有批准根域的门户路由（仅 shell/platform/all 组）
python -X utf8 tools/checks/regression.py --full --modules <candidate>\modules `
  --report $env:TEMP\regression-report.json

# LAB Godot 客户端测试：apps/huiguan-lab/client/tests/ 下所有 `extends SceneTree` 的脚本
python -X utf8 tools/checks/lab-godot-client.py --godot E:\Iridescently\labs\Godot\Godot_v4.7.2-stable_win64.exe
```

LAB 客户端测试在 CI 中下载固定的 Godot 4.7.2（校验 SHA512），先 headless 导入工程再逐个运行。退出码非 0，或输出 `SCRIPT ERROR` / `Parse Error`，都算失败。新测试只要放进 `client/tests/`、首行写 `extends SceneTree`，就会自动纳入；只被 preload 的辅助脚本不用这样写。

## 失败定位

每个检查项会先打印模块名、完整 argv 和工作目录，失败时打印退出码。JSON 摘要中的失败项还包括 `command`、`command_text`、`cwd`、`exit_code` 和不含凭据的诊断提示；不会记录子进程环境变量或输出内容。

常见路径问题会在回归开始前直接指出：`--modules` 必须存在且为目录。Node/npm 缺失时保留可读的工具名运行，让失败项明确显示缺失的可执行文件，而不是把 `None` 传入子进程。

依赖审计只读 lockfile，排在安装之前。相关清单改变时运行对应的根、Gallery 或 Cards 审计；手动触发与无法安全确定范围的全量路径仍运行三项，另每周一 UTC 03:23 自动运行完整依赖审计，不构建应用。普通文档改动不访问 npm 审计。工单候选工作流仅 PR 与 master push 自动触发，同一引用的新运行取消过时运行。安装也按组进行：选了哪个组才安装根 workspace、对应模块、activation-core 的 pnpm 依赖、Playwright Chromium、ffmpeg 或 Pillow，构建和回归复用同一工作区。npm、pnpm store、pip、Playwright 与 Godot 二进制都按 lockfile 或版本号缓存，依赖不变时不再下载。
