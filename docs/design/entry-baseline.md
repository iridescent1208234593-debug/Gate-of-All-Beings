# 入口交互与截图基线（#293）

新网页在自己的样式表之前加载 `entry.css`，它依次引入 `tokens.css` 和灵息色板 `lingxi.css`。入口层只提供主操作、键盘焦点和内容状态。站点原有美术、游戏 HUD 和玩法颜色各自保留。[已停用的 UI 1.0](ui-optimization-1.0/README.md) 没有重新注入。

## 最小接入

```html
<link rel="stylesheet" href="/shared/shared-ui/entry.css">
<!-- 以下三个片段在同一内容区域按实际状态互换 -->
<p class="entry-state" role="status" aria-busy="true">正在读取列表…</p>
<p class="entry-state" role="status">没有符合条件的记录。<button type="button" class="entry-action">清空筛选</button></p>
<p class="entry-state" role="alert">暂时无法读取列表。<button type="button" class="entry-action">重试</button></p>
```

- Vite 的 `apps/<模块>/index.html` 使用 `../../packages/shared-ui/entry.css`，让构建器打包实际依赖。LAB 使用 `/static/entry.css`，公开网关和本机管理端都只增加指定样式文件。其他静态入口由门户的 `/shared/` 提供。
- 主操作使用 `.entry-action`。沿用现有控件时映射 `--page-action`、`--page-on-action`、`--page-radius`、`--page-tap`。输入和反馈沿用 [共享组件](../../packages/shared-ui/README.md)。优先使用 `--ling-*` 或 `--page-*`；美术、数据专色可在同一 CSS 行用 `/* ui-color: 说明 */` 标出来源。
- 内容到达后移除忙碌状态。重试只重新读取当前内容，切换页签后丢弃旧请求结果。把用户内容写进 `textContent`，不要拼入 HTML。
- PR 检查固定入口、门户新增模块、`apps/` 与 `packages/shared-ui/` 中的新增 HTML、样式文件中每个六位 HEX 色值的新增次数。独立于站点的模板可写 `<!-- ui-standalone: 原因 -->`。该检查不覆盖历史内联样式或游戏绘制代码。

## 浏览器验收范围

使用 Playwright Chromium 在 1440×850 和 390×850 两种视口开启减少动态效果，所有外部请求均拦截。Shell 使用实际页面、门户清单和恢复组件，模块请求停在加载中后模拟 503。下表的「入口」指进入游戏时的 Shell 控件。游戏内部另跑正常路径，具体见后文。

| 页面 | 键盘与焦点 | 窄屏 | 失败提示或恢复 | 空内容 |
| --- | --- | --- | --- | --- |
| 卡牌、经营、生态、聚灵、重生之门 | 入口 Tab 到门庭，焦点环可见 | 无页面横向溢出 | 资源不可用，提供重新加载 | 单个玩法，无列表 |
| 软乎乎、AEON、世界地图 | 同上 | 同上 | 入口不可用，提供重新加载 | 单个玩法，无列表 |
| 海滩射击、冬冬拯救 | 同上 | 同上 | 入口不可用，提供重新加载 | 单个玩法，无列表 |
| 排行榜 | Tab、方向键切榜、Enter 重试并回到页签 | 通过 | 模拟失败再恢复 | 未上榜提示与访客说明 |
| LAB 登录、排队、管理台 | Tab 主操作，检查焦点环 | 通过 | 模拟验证不可用、管理员登录失败，排队测就绪态 | 非列表 |
| LAB 素材 | Enter 重试 | 通过 | 读取失败可重试 | 上传或绘制引导 |
| LAB 监控 | 只读，无按钮 | 通过 | 读取失败显示重试时间 | 无列表操作 |
| 共创工单、项目工作台 | 目录预览，工作台 Enter 刷新 | 通过 | 模拟 GitHub 不可用 | 刷新得到空记录，保留完整列表入口 |

真实构建候选在测试存储中另跑了卡牌、重生之门、聚灵、经营、生态、软乎乎、AEON 和世界地图的返回导航测试。卡牌、经营、软乎乎在 Shell 内往返 20 轮后无残留动画、定时器、音频、Worker 或 WebGL 资源。没有逐个检查游戏内部全部弹层、真实账号、生产数据、物理手机或 WebGPU 性能。

## 复查

```sh
python tools/checks/ui-baseline.py --base origin/master
node packages/shared-ui/tests/entry.smoke.cjs .cache/entry
node packages/shared-ui/tests/feedback.smoke.cjs
# 在临时 test 环境中构建后，验证打包和静态模块实际引用
npm run build:modules
python tools/checks/ui-baseline.py --modules "$IRIDESCENTLY_STORAGE_ROOT/test/releases/candidate/modules"
```

检查 `.cache/entry` 与下表同名图片。截图为本地测试数据下的真实页面，未加载用户作品和游戏原画。跨平台字体有差别，CI 断言行为、布局和焦点，像素差异留给评审对照。

| 场景 | 1440 视口 | 390 视口 |
| --- | --- | --- |
| 聚灵入口等待 | [桌面](shell-1440.png) | [手机](shell-390.png) |
| 排行榜错误与重试焦点 | [桌面](leaderboard-error-1440.png) | [手机](leaderboard-error-390.png) |
| 排行榜空列表与选中项 | [桌面](leaderboard-empty-1440.png) | [手机](leaderboard-empty-390.png) |
