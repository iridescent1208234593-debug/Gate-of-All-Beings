# 候选共创工单的飞书群入口

在获准的飞书测试群和本机候选网站之间使用。数据库应用 026、027、028 迁移。只在候选库配置合成成员、组别、模板和【测试工单】。飞书机器人需要接收 `im.message.receive_v1`，其本机 CLI 配置使用沙盒的 `collab-sandbox` profile。只有启用 `--reply` 时才需要机器人发送消息的权限。

## 配置

将下列 JSON 另存到 Git 工作树之外，把示例群、应用、飞书用户及 Supabase Auth 用户 UUID 替换为已经核对的候选绑定。每人使用不同的普通候选账号及短效 Supabase Auth access token。

```json
{
  "chat_id": "oc_example",
  "app_id": "cli_example",
  "endpoint": "http://127.0.0.1:54321",
  "candidate_sessions": {
    "ou_example_lead": {
      "guild_user_id": "00000000-0000-4000-8000-000000000001",
      "token_env": "IRIDESCENTLY_GUILD_CHAT_SESSION_LEAD"
    },
    "ou_example_member": {
      "guild_user_id": "00000000-0000-4000-8000-000000000002",
      "token_env": "IRIDESCENTLY_GUILD_CHAT_SESSION_MEMBER"
    }
  }
}
```

`chat_id` 是绑定测试群的飞书 ID，`app_id` 对应 CLI `whoami --as bot` 返回的沙盒应用。飞书用户 ID 使用该应用可见的 `open_id`，共创工单账号在配置中使用 `guild_user_id`。启动时，网关通过本机候选 Supabase Auth 核对每枚令牌的实际用户 UUID。飞书账号与候选账号一一对应，同一账号签发的不同令牌也只能绑定一个飞书操作者。账号所属小组和负责人资格由网站数据库决定。

在 PowerShell 7 中，从项目根目录运行。下例的 `$privateChatConfig` 指向上述私有 JSON，`$sandboxBridgePath` 指向已经装好飞书 CLI 的可信沙盒目录。

```powershell
$env:IRIDESCENTLY_ENVIRONMENT = 'candidate'
$env:GUILD_CANDIDATE_PUBLISHABLE_KEY = Read-Host '候选 publishable 或 anon key'
$env:IRIDESCENTLY_GUILD_CHAT_SESSION_LEAD = Read-Host '负责人候选 access token' -MaskInput
$env:IRIDESCENTLY_GUILD_CHAT_SESSION_MEMBER = Read-Host '成员候选 access token' -MaskInput
python -B apps/art-orders/supabase/ops/guild_chat_commands.py $privateChatConfig --bridge-dir $sandboxBridgePath
```

确认本机输出之后，可以带 `--reply` 重启。成功回执会在原消息的线程内公布工单编号和版本。回执不含标题、说明、账号绑定或凭据。同一条飞书消息使用固定的数据库请求号，线程回执另用固定的飞书去重键。若本机输出 `"receipt":"unconfirmed"`，网站动作已确认，回执结果待查。先核对网站的版本和线程，避免把陈旧版本用于新消息。令牌失效时，重新取得短效会话后重启网关。

## 群内输入

组名和模板 ID 使用候选数据库的登记值。发起组成员可以建立自己的草稿，只有发起组负责人可以发布。普通承接组成员可以认领，认领人汇报进度并交付，由发起组的其他负责人验收或退回。

```text
工单 新建
标题：【测试工单】台词校对
需求组：文案组
制作组：配音组
截止日期：2026-12-20
验收标准：核对所有台词，列出需要重录的位置
```

```text
工单 进度
编号：51
版本：3
完成比例：40%
说明：第一段已录制
```

`工单 发布`、`工单 认领`、`工单 交付`、`工单 验收`、`工单 退回`都使用编号和当前版本。交付和退回还需填写说明。网关在每次提交变更前按当前操作者权限读取工单，要求标题带【测试工单】前缀且使用 028 的工作流。候选范围依赖本机隔离部署。候选账号过期、目标不可见、版本冲突或无权限时，网站 RPC 拒绝变更。

本机回归使用模拟 Feishu CLI 与 Supabase Auth/API。真实群投递、回复权限及候选 Supabase 的端到端连接需在获准环境验收。
