# 工单候选环境的接口验收

工单统一使用[现有文档索引](production/collaboration-document-index.json)中的来源 ID。私有版本映射留在候选环境。公开 Git 资料按索引的路径和 blob SHA 校对。

## 资料接口核对

| 接口 | 本次观察 | 仍待核对 |
| --- | --- | --- |
| GitHub | GitHub API 返回仓库为 `public`，默认分支为 `master`。候选 Git 文件在工作树基线存在。 [公开仓库](https://github.com/iridescent1208234593-debug/Gate-of-All-Beings) | 候选文件的内容时效随委托审核复核。 |
| WPS AirScript | 官方支持以脚本令牌和脚本 Webhook 在服务端执行。现有 `read-collaboration.js` 按工作表白名单分批读取，重复读取验证一致性。其两个本地测试通过。 [WPS 能力体系](https://open.wps.cn/documents/app-integration-dev/guide/dbsheet/dbsheet-standard) · [脚本令牌](https://open.wps.cn/documents/app-integration-dev/guide/dbsheet/AirScript/script-token/AirScript-apitoken-instro) · [仓库中的只读脚本](../apps/art-orders/supabase/airscript/read-collaboration.js) | 真实工作簿绑定、读取权限和版本待确认。本次使用本地模拟数据验证脚本。 |
| 飞书 | 官方 CLI `1.0.100` 提供文档读取、任务与多维表格接口。专用应用身份完成隔离测试仓库、任务清单和 Base 表结构的只读预检。 [官方 CLI](https://github.com/larksuite/cli) | 候选飞书文档的范围、读取权限和修订号待确认。 |

## Agent 接口核对

以下记录来自 2026-12-11 的本机版本、帮助、安装痕迹及产品文档。接口发现后，另以纯合成输入独立运行了 Codex 和 Copilot，两者均返回预期的结构化结果。

| Agent | 本机观察 | 可评估的正式入口 |
| --- | --- | --- |
| Codex | `0.174.0-alpha.17`，`codex exec --help` 显示 JSONL、最终响应 Schema 和沙盒参数。 | 非交互 `codex exec`。 [OpenAI 非交互模式](https://learn.chatgpt.com/docs/non-interactive-mode) |
| GitHub Copilot | 官方平台包在独立目录安装后，CLI 1.0.124 成功返回合成任务的 JSON 结果。 | 正式 CLI 文档提供非交互提示和 JSONL 输出，正式工单领取和回报仍待独立身份接入。 [GitHub Copilot CLI](https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-command-reference) |
| Claude Code | `2.1.337`，本机帮助显示 `--print`、`--output-format` 和工具权限选项。 | `claude -p` 与结构化输出。 [Claude Code CLI](https://code.claude.com/docs/en/cli-reference) |
| OpenClaw | `2026.10.2`，`agent --help` 显示本地模式、显式会话、JSON 输出和单独的投递参数。 | `openclaw agent`。本次只读帮助。 [OpenClaw CLI](https://docs.openclaw.ai/cli/agent) |
| 腾讯 Marvis | 本机可见 Codex Bridge 安装痕迹，PATH 未发现独立 `marvis` 命令。 | 已核对桌面产品入口，公开的后台 CLI 契约与本机桥接的授权测试待确认。 [腾讯 Marvis](https://marvis.qq.com/) |
