# 小黑授权模型的离线密文备份

这份 `model.aesgcm` 是作者奕潞提供的「小黑轻量.zip」原样字节的 AES-256-GCM 封包，沿用 [CoG 图标](../cog-artwork/README.md) 的做法：独立随机密钥、验证后才使用，公开 Git 仅保存密文。未包含外层授权压缩包、GIF 示例、Cubism Core 或 SDK。作品按原授权署名使用，不作为开源模型配布。

- 运维工具离线运行；网站构建和浏览器均不读取此目录，也不接收解密密钥。
- 维护时从仓库外受限的密钥存储通过标准输入读入 64 个十六进制字符；不要把密钥写入命令参数、终端日志、聊天、Git、公开发布包或 CDN。
- `node tools/ops/xiaohei-model/bundle.mjs verify model.aesgcm /private/小黑轻量.zip` 可逐字节核对原压缩包。将 `verify` 换为 `open` 可写到仓库外一个全新文件。调用前由运营方确认父目录不可由 Web 访问且仅授权账户可读。工具不覆盖旧文件。
- 当前双站候选的加载、离线美术密文及完整核查表见 [WEB-PET.md](WEB-PET.md)。
