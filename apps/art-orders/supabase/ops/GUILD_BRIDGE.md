# 候选工单标题对账

候选网站可与已经验证的 GitHub Issue、飞书任务和飞书多维表格各一条测试记录对账。脚本默认展示差异，需要操作员指定标题来源，再用预览中的摘要批准整个写入计划。网站侧使用数据库行版本检查，旧版本和重复提交会被拒绝。范围限于标题。

## 一次性候选配置

1. 在独立、本机回环的 Supabase 候选环境按顺序应用至迁移 029。
2. 在云沙盒完成探针并保留对应 UUID 的完整回执。回执必须有绑定摘要、三条记录的创建确认和最终读回。
3. 在候选库为这个 UUID 准备一行合成草稿。将 `source_key` 设置为 `collab-bridge-canary:<UUID>`，标题设置为回执最后验证的标题。保持发单组、接单组为空，验收、交付及退回说明使用默认空值。
4. 在候选 Supabase Auth 建立专用账号，使用已启用的普通 `artist` 工单档案。由候选库维护者在 `guild_bridge_private.work_order_bindings` 登记一行 `(run_id, order_id, operator_id)`，三者分别是回执 UUID、合成工单的数值 ID、候选 Auth 账号 UUID。桥接命令使用该账号的短效普通会话令牌。
5. 本机 GitHub CLI 和飞书 CLI 继续使用云沙盒的既有专用配置。候选工单允许通过网站现有管理员草稿入口编辑标题。保持其他草稿字段为空，以继续符合绑定条件。

## 预览和审批

设置 `IRIDESCENTLY_ENVIRONMENT=candidate`，并将 `IRIDESCENTLY_STORAGE_ROOT` 指向存在的候选运行数据目录。运行时仅接受明确的 `http://127.0.0.1:<port>`。使用候选 Supabase 的公开密钥，运行时在无回显输入框输入普通账号 access token。

```powershell
python -B apps/art-orders/supabase/ops/guild_bridge_reconcile.py --bridge $bridgePath --manifest $sandboxManifest --run-id $canaryRun --order-id $candidateOrder --candidate-url http://127.0.0.1:54321 --publishable-key $candidatePublicKey --source website
```

`--source` 对应 `website`、`issue`、`task` 或 `record`。核对来源、四端旧值及目标后，用相同参数追加 `--approve <预览摘要>` 执行。四端出现不同的新标题时，命令返回 `conflict`，保留各端当前值，供操作员在测试界面处理后重新预览。

写入中断后，保留候选运行目录的 `guild-work-order-bridge/reconcile.sqlite3`。去掉 `--source` 和 `--approve`，添加 `--recover`，只读取各端并判断先前批准标题是否已在四端一致。若写入是否完成仍无法确认，先核对云端和候选端的记录，再手动完成已审批标题或由维护者检查日志。脚本会阻止后续写入，直到完成读回恢复。启用四端对账后，同一探针 UUID 应由这一命令独占处理，避免三端脚本或其他操作员同时写入。

网站采用 PostgreSQL 原子版本检查。GitHub 和飞书的现有测试接口仍存在最后一次读取与写入之间被人工修改的窗口，四端没有共享事务。使用单一操作员，并在批准写入的几秒内暂停对这四条合成记录的编辑。这组迁移未部署到线上。

## 2026-12-12 实测

在本机独立的 PostgreSQL 15.18 和 PostgREST 16.8 候选实例中使用合成身份和签名 JWT。已验证未绑定的普通账号不能读取测试工单。通过网站现有工单编辑 RPC 改标题后，将结果写入 GitHub Issue、飞书任务和飞书多维表格的专用测试记录，并从四端读回。随后单独修改飞书任务标题，经预览、批准和同步后，再次从四端读回一致标题。另一条本机测试工单未被修改。真实云端调用仅使用专用 GitHub 和飞书沙盒。
